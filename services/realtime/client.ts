// Browser client for Plajah Realtime rooms. Game-agnostic: matchmaking and tickets through /api/gamer/rt,
// then one WebSocket to the room's realtime shard. Clock sync by ping/pong (the lowest-RTT sample wins),
// automatic reconnect inside the grace window using the room's resume ticket.
//
//   const rt = new RealtimeClient({ apiBase: '', getToken, game: 'apex-race', onEvent });
//   const matchId = await rt.quickMatch();            // or createPrivate() / joinCode(code)
//   await rt.connect(matchId);
//   rt.setReady(true); rt.sendState({ x, z, yaw, lap, splineT, ... });   // 20 Hz
//   rt.serverNow()  → align countdowns to the server's GO

import { decodeBinaryFrame, encodeClientState, encodeClientState2, SEAT_FULL, SEAT_GONE } from './binaryCodec';

export type RtPhase = 'idle' | 'queue' | 'connecting' | 'lobby' | 'countdown' | 'running' | 'finished' | 'closed';
export type RtCoBuildRole = 'host' | 'builder' | 'player';
export interface RtStudioOpEnvelope {
  seq: number;
  clientOpId?: string;
  authorSeat: number;
  authorUid: string;
  authorName: string;
  at: number;
  op: unknown;
}
export interface RtPlayer { seat: number; uid: string; name: string; ready: boolean; connected: boolean; role?: RtCoBuildRole }
export interface RtStanding { seat: number; uid: string; name: string; place: number; timeMs: number | null; dnf: boolean; progress: number; why?: string }
/** `at` = server time (ms) this state was true; feed it to playkit/net RemoteMotion. */
export type RtState = Record<string, number | boolean | string> & { seat: number };

export type RtMeta = Record<string, string | number | boolean>;

export type RtEvent =
  | { type: 'phase'; phase: RtPhase }
  | { type: 'lobby'; players: RtPlayer[]; min: number; meta?: RtMeta }
  | { type: 'countdown'; goAt: number }
  | { type: 'go'; at: number }
  | { type: 'states'; states: RtState[] }
  | { type: 'left'; seat: number }
  /** Too far away to be sent any more (big worlds). They come back as a full state. */
  | { type: 'gone'; seat: number }
  /** The server refused an impossible move: put the player back here. */
  | { type: 'correct'; x: number; y: number; z: number }
  | { type: 'shot'; seat: number; weapon: string; from: number[]; dir: number[]; length?: number }
  | { type: 'hit'; by: number; seat: number; hp: number; head: boolean; id?: number }
  | { type: 'down'; seat: number; by: number; backAt: number }
  | { type: 'up'; seat: number; hp: number }
  /** What a player looks like, as their game described it with setCard(). */
  | { type: 'card'; seat: number; card: string }
  | { type: 'finish'; seat: number; place: number; timeMs: number }
  | { type: 'result'; standings: RtStanding[] }
  | { type: 'recorded'; ok: boolean }
  | { type: 'code'; code: string }
  | { type: 'studioSnap'; seq: number; project: unknown; ops: RtStudioOpEnvelope[]; role: RtCoBuildRole }
  | { type: 'studioOp'; entry: RtStudioOpEnvelope }
  | { type: 'studioRole'; seat: number; role: RtCoBuildRole }
  | { type: 'studioDenied'; reason: string }
  | { type: 'relay'; from: number; d: string }
  | { type: 'error'; message: string };

export interface RealtimeClientOpts {
  apiBase: string;
  getToken(): Promise<string | null>;
  game: string;
  onEvent(e: RtEvent): void;
  WebSocketImpl?: typeof WebSocket;
  /** Use packed binary ArrayBuffer framing on hot-path state/tick messages (default true; falls back to JSON). */
  binary?: boolean;
}

export class RealtimeClient {
  phase: RtPhase = 'idle';
  seat = -1;
  uid = '';
  matchId = '';
  goAt = 0;
  meta: RtMeta | undefined = undefined;
  players: RtPlayer[] = [];
  standings: RtStanding[] = [];
  private isShard = false;
  private ws: WebSocket | null = null;
  private url = '';
  private resume = '';
  private offset = 0;
  private bestRtt = Infinity;
  private lastRtt = 0;
  private ewmaJitter = 0;
  private want = 0;
  private settleUntil = 0;
  private slewAt = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retries = 0;
  private closedByUs = false;
  private queueAbort = false;
  private binaryActive = false;
  private v2 = false;
  private ack = 0;
  private known = new Map<number, RtState>();
  /** Server-owned health by seat (games with combat rules). */
  readonly hp = new Map<number, number>();

  /** Looks by seat. */
  readonly cards = new Map<number, string>();
  private myCard = '';

  constructor(private o: RealtimeClientOpts) {}

  private setPhase(p: RtPhase): void { if (this.phase !== p) { this.phase = p; this.o.onEvent({ type: 'phase', phase: p }); } }

  private async api(method: string, path: string, body?: unknown): Promise<any> {
    const token = await this.o.getToken();
    if (!token) throw new Error('Sign in to race online');
    const res = await fetch(`${this.o.apiBase}/api/gamer/rt${path}`, {
      method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }

  /** Is realtime switched on for this API? */
  static async enabled(apiBase: string): Promise<boolean> {
    try { const r = await fetch(`${apiBase}/api/gamer/rt/config`); return r.ok && (await r.json()).enabled === true; } catch { return false; }
  }

  /** Rated 1v1 queue; resolves with the match id once paired (polls every 1.5 s). */
  async quickMatch(): Promise<string> {
    this.queueAbort = false;
    this.setPhase('queue');
    let r = await this.api('POST', '/queue', { game: this.o.game });
    while (r.status !== 'matched') {
      if (this.queueAbort) throw new Error('Left the queue');
      await new Promise(res => setTimeout(res, 1500));
      r = await this.api('GET', `/queue?game=${encodeURIComponent(this.o.game)}`);
      if (r.status === 'idle') throw new Error('Left the queue');
    }
    return r.matchId;
  }
  async leaveQueue(): Promise<void> { this.queueAbort = true; await this.api('DELETE', `/queue?game=${encodeURIComponent(this.o.game)}`).catch(() => null); this.setPhase('idle'); }

  /** Drop-in persistent open-world shard (e.g. apex-world): joins an active shared shard or starts one. */
  async joinShard(meta?: RtMeta): Promise<string> {
    this.isShard = true;
    const r = await this.api('POST', '/shard', { game: this.o.game, ...(meta ? { meta } : {}) });
    if (r.meta) this.meta = r.meta;
    return r.matchId;
  }

  async createPrivate(meta?: RtMeta): Promise<{ matchId: string; code: string; meta?: RtMeta }> {
    const r = await this.api('POST', '/private', { game: this.o.game, ...(meta ? { meta } : {}) });
    if (r.meta) this.meta = r.meta;
    this.o.onEvent({ type: 'code', code: r.code });
    return r;
  }
  async joinCode(code: string): Promise<string> {
    const r = await this.api('POST', '/join', { code });
    if (r.meta) this.meta = r.meta;
    return r.matchId;
  }

  /** The live room beside a refereed match (LIVE_TABLES): same socket, seat taken from that match. */
  connectTable(matchId: string): Promise<void> { return this.connect(matchId, '/table'); }
  /** Get a ticket for the match and open the room socket. */
  async connect(matchId: string, path: '/ticket' | '/table' = '/ticket'): Promise<void> {
    this.matchId = matchId;
    this.setPhase('connecting');
    const t = await this.api('POST', path, { matchId });
    if (!t.url) throw new Error('No realtime server configured');
    if (t.meta) this.meta = t.meta;
    this.url = t.url;
    this.closedByUs = false;
    this.retries = 0;
    this.open(t.ticket);
  }

  private open(ticket: string): void {
    const WS = this.o.WebSocketImpl ?? WebSocket;
    const ws = new WS(this.url);
    try { (ws as any).binaryType = 'arraybuffer'; } catch { /* custom WS */ }
    this.ws = ws;
    const wantBinary = this.o.binary !== false;
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', ticket, ...(wantBinary ? { bin: true, v: 2 } : {}) })); this.settle(); };
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') {
        const frame = decodeBinaryFrame(ev.data);
        if (frame?.kind === 'tick2') {
          this.ack = frame.n;
          const states: RtState[] = [];
          for (const e of frame.seats) {
            if (e.flags & SEAT_GONE) { this.known.delete(e.seat); this.o.onEvent({ type: 'gone', seat: e.seat }); continue; }
            const st = { ...(e.flags & SEAT_FULL ? null : this.known.get(e.seat)), ...e.state, seat: e.seat, at: e.at } as RtState;
            this.known.set(e.seat, st);
            states.push(st);
          }
          if (states.length) this.o.onEvent({ type: 'states', states });
        } else if (frame?.kind === 'tick') this.o.onEvent({ type: 'states', states: frame.states.map(st => ({ ...st, at: frame.at })) });
        return;
      }
      try { this.handle(JSON.parse(ev.data)); } catch { /* bad frame */ }
    };
    ws.onclose = ev => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      const fatal = ev.code === 4003 || ev.code === 4004 || ev.code === 4009 || ev.code === 4001;
      if (this.closedByUs || fatal || this.phase === 'finished' || this.phase === 'closed' || !this.resume || this.retries >= 8) {
        if (this.phase !== 'finished') this.setPhase('closed');
        return;
      }
      // Dropped: come back with the resume ticket before the room's grace window runs out.
      const wait = Math.min(4000, 300 * 2 ** this.retries++);
      setTimeout(() => { if (!this.closedByUs) this.open(this.resume); }, wait);
    };
    if (!this.pingTimer) this.pingTimer = setInterval(() => this.ping(), 2000);
  }

  /** Several quick clock readings on joining: one that hit a stall would put every other player metres off. */
  private settle(): void {
    this.bestRtt = Infinity; this.settleUntil = performance.now() + 1500;
    for (const ms of [0, 70, 150, 260, 420, 700, 1000]) setTimeout(() => this.ping(), ms);
  }
  private ping(): void { this.send({ t: 'ping', c: performance.now() }); }
  private send(m: unknown): void { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }

  private handle(m: any): void {
    switch (m.t) {
      case 'welcome':
        this.retries = 0;
        this.binaryActive = m.bin === true && this.o.binary !== false;
        this.v2 = this.binaryActive && m.v === 2;
        this.ack = 0; this.known.clear();
        for (const [k, d] of (Array.isArray(m.cards) ? m.cards : [])) { this.cards.set(Number(k), String(d)); this.o.onEvent({ type: 'card', seat: Number(k), card: String(d) }); }
        if (this.myCard) this.send({ t: 'card', d: this.myCard });
        if (m.hp) for (const [k, v] of Object.entries(m.hp)) this.hp.set(Number(k), Number(v));
        this.seat = m.seat; this.uid = m.uid; this.resume = m.resume || this.resume;
        this.players = m.players ?? [];
        if (m.meta) this.meta = m.meta;
        if (typeof m.serverNow === 'number' && this.bestRtt === Infinity) this.offset = m.serverNow - Date.now();
        this.goAt = m.goAt ?? 0;
        this.setPhase(m.phase);
        this.o.onEvent({ type: 'lobby', players: this.players, min: m.min, meta: this.meta });
        if (m.goAt && m.phase === 'countdown') this.o.onEvent({ type: 'countdown', goAt: m.goAt });
        if (m.states?.length) this.o.onEvent({ type: 'states', states: m.states.map((st: RtState) => ({ ...st, at: m.serverNow })) });
        if (m.studio) {
          this.o.onEvent({
            type: 'studioSnap',
            seq: Number(m.studio.seq) || 0,
            project: m.studio.project ?? null,
            ops: Array.isArray(m.studio.ops) ? m.studio.ops : [],
            role: m.studio.role === 'host' || m.studio.role === 'builder' ? m.studio.role : 'player',
          });
        }
        if (m.result) { this.standings = m.result.standings; this.o.onEvent({ type: 'result', standings: this.standings }); }
        return;
      case 'pong': {
        const rtt = performance.now() - Number(m.c);
        if (rtt >= 0 && Number.isFinite(rtt)) {
          if (this.lastRtt > 0) this.ewmaJitter = this.ewmaJitter * 0.75 + Math.abs(rtt - this.lastRtt) * 0.25;
          this.lastRtt = rtt;
        }
        // Keep the lowest-RTT sample: its half-RTT assumption is the least wrong.
        if (rtt >= 0 && rtt <= this.bestRtt * 1.2) {
          this.bestRtt = Math.min(this.bestRtt, rtt); this.want = m.s + rtt / 2 - Date.now();
          // Settling in: take the best reading at once. Later: serverNow() drifts to it, so nothing on screen jumps.
          if (performance.now() < this.settleUntil) { this.offset = this.want; }
        }
        else this.bestRtt *= 1.03;                              // the route may have changed for good: slowly accept slower samples
        return;
      }
      case 'lobby':
        this.players = m.players ?? [];
        if (m.meta) this.meta = m.meta;
        if (m.phase === 'lobby' && this.phase === 'countdown') { this.goAt = 0; this.setPhase('lobby'); }
        this.o.onEvent({ type: 'lobby', players: this.players, min: m.min, meta: this.meta });
        return;
      case 'countdown': this.goAt = m.goAt; this.setPhase('countdown'); this.o.onEvent({ type: 'countdown', goAt: m.goAt }); return;
      case 'go': this.setPhase('running'); this.o.onEvent({ type: 'go', at: m.at }); return;
      case 'tick': this.o.onEvent({ type: 'states', states: (m.s ?? []).map((st: RtState) => ({ ...st, at: m.at })) }); return;
      case 'card': this.cards.set(m.seat, String(m.d)); this.o.onEvent({ type: 'card', seat: m.seat, card: String(m.d) }); return;
      case 'correct': this.o.onEvent({ type: 'correct', x: Number(m.x), y: Number(m.y), z: Number(m.z) }); return;
      case 'shot': this.o.onEvent({ type: 'shot', seat: m.seat, weapon: String(m.w), from: m.o, dir: m.d, ...(typeof m.len === 'number' ? { length: m.len } : {}) }); return;
      case 'hit': this.hp.set(m.seat, m.hp); this.o.onEvent({ type: 'hit', by: m.by, seat: m.seat, hp: m.hp, head: !!m.head, ...(typeof m.id === 'number' ? { id: m.id } : {}) }); return;
      case 'down': this.o.onEvent({ type: 'down', seat: m.seat, by: m.by, backAt: m.back }); return;
      case 'up': this.hp.set(m.seat, m.hp); this.o.onEvent({ type: 'up', seat: m.seat, hp: m.hp }); return;
      case 'left': this.known.delete(m.seat); this.o.onEvent({ type: 'left', seat: m.seat }); return;
      case 'finish': this.o.onEvent({ type: 'finish', seat: m.seat, place: m.place, timeMs: m.timeMs }); return;
      case 'result': this.standings = m.result?.standings ?? []; this.setPhase('finished'); this.o.onEvent({ type: 'result', standings: this.standings }); return;
      case 'recorded': this.o.onEvent({ type: 'recorded', ok: !!m.ok }); return;
      case 'studioSnap':
        this.o.onEvent({
          type: 'studioSnap',
          seq: Number(m.seq) || 0,
          project: m.project ?? null,
          ops: Array.isArray(m.ops) ? m.ops : [],
          role: this.players.find(p => p.seat === this.seat)?.role ?? 'builder',
        });
        return;
      case 'studioOp':
        if (m.entry) this.o.onEvent({ type: 'studioOp', entry: m.entry });
        return;
      case 'studioRole':
        this.o.onEvent({ type: 'studioRole', seat: Number(m.seat), role: m.role });
        return;
      case 'studioDenied':
        this.o.onEvent({ type: 'studioDenied', reason: String(m.reason || 'Permission denied') });
        return;
      case 'relay': if (typeof m.d === 'string') this.o.onEvent({ type: 'relay', from: Number(m.from), d: m.d }); return;
      case 'error': this.o.onEvent({ type: 'error', message: String(m.msg || m.code) }); return;
      case 'closed': if (this.phase !== 'finished') this.setPhase('closed'); return;
      default: return;
    }
  }

  serverNow(): number {
    const n = performance.now();
    if (this.bestRtt < Infinity && n > this.settleUntil) {
      const room = Math.min(250, n - this.slewAt) * 0.03;          // at most 3% faster or slower than real time
      this.offset += Math.max(-room, Math.min(room, this.want - this.offset));
    }
    this.slewAt = n;
    return Date.now() + this.offset;
  }
  /** Best round trip seen lately (ms), for a connection badge. */
  get pingMs(): number { return this.bestRtt === Infinity ? 0 : Math.round(this.bestRtt); }
  /** Most recent measured RTT (ms), useful for adaptive send-rate & cloud-assist checks. */
  get rttMs(): number { return this.lastRtt > 0 ? Math.round(this.lastRtt) : this.pingMs; }
  /** Exponentially smoothed RTT jitter (ms) for adaptive prediction/interpolation tuning. */
  get jitterMs(): number { return Math.round(this.ewmaJitter); }
  /** Fire. `seenAt` = the moment on this player's screen: serverNow() minus the target's RemoteMotion.delayMs. */
  shoot(weapon: string, from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, seenAt: number, id?: number): void {
    this.send({ t: 'shot', w: weapon, ox: from.x, oy: from.y, oz: from.z, dx: dir.x, dy: dir.y, dz: dir.z, at: seenAt, ...(id !== undefined ? { id } : {}) });
  }
  /** Tell the room what this player looks like (up to 6000 characters). Newcomers get it too. */
  setCard(card: string): void { if (card.length > 6000) return; this.myCard = card; if (this.seat >= 0) this.send({ t: 'card', d: card }); }
  setReady(ready: boolean): void { this.send({ t: 'ready', ready }); }
  sendState(s: Record<string, number | boolean | string>): void {
    // Drop stale intermediate state ticks if WebSocket uplink buffer is congested (> 4 KB) to prevent TCP bufferbloat on mobile/TV Wi-Fi
    const queued = (this.ws as (WebSocket & { bufferedAmount?: number }) | null)?.bufferedAmount;
    if (typeof queued === 'number' && queued > 4096) return;
    if (this.binaryActive && this.ws && this.ws.readyState === 1) {
      this.ws.send(this.v2 ? encodeClientState2(s, this.serverNow(), this.ack) : encodeClientState(s));
      return;
    }
    this.send({ t: 'state', s });
  }
  /** Forward a short string to the other seats at once (games whose room has `relay`: WebRTC signalling, fallback inputs). */
  relay(d: string): void { this.send({ t: 'relay', d }); }
  sendStudioInit(project: unknown): void { this.send({ t: 'studioInit', project }); }
  sendStudioOp(op: unknown, clientOpId?: string): void { this.send({ t: 'studioOp', op, ...(clientOpId ? { clientOpId } : {}) }); }
  setStudioRole(seat: number, role: 'builder' | 'player'): void { this.send({ t: 'studioRole', seat, role }); }
  nameOf(seat: number): string { return this.players.find(p => p.seat === seat)?.name ?? `Seat ${seat + 1}`; }

  leave(): void {
    this.closedByUs = true;
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.ws) { this.send({ t: 'leave' }); try { this.ws.close(1000, 'left'); } catch { /* closed */ } this.ws = null; }
    if (this.isShard && this.matchId) {
      const id = this.matchId;
      this.isShard = false;
      void this.api('POST', '/leave', { matchId: id }).catch(() => null);
    }
    this.setPhase('idle');
  }
}
