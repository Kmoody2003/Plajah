// Browser client for Plajah Realtime rooms. Game-agnostic: matchmaking and tickets through /api/gamer/rt,
// then one WebSocket to the room's realtime shard. Clock sync by ping/pong (the lowest-RTT sample wins),
// automatic reconnect inside the grace window using the room's resume ticket.
//
//   const rt = new RealtimeClient({ apiBase: '', getToken, game: 'apex-race', onEvent });
//   const matchId = await rt.quickMatch();            // or createPrivate() / joinCode(code)
//   await rt.connect(matchId);
//   rt.setReady(true); rt.sendState({ x, z, yaw, lap, splineT, ... });   // 20 Hz
//   rt.serverNow()  → align countdowns to the server's GO

import { decodeBinaryFrame, encodeClientState } from './binaryCodec';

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
export type RtState = Record<string, number | boolean | string> & { seat: number };

export type RtMeta = Record<string, string | number | boolean>;

export type RtEvent =
  | { type: 'phase'; phase: RtPhase }
  | { type: 'lobby'; players: RtPlayer[]; min: number; meta?: RtMeta }
  | { type: 'countdown'; goAt: number }
  | { type: 'go'; at: number }
  | { type: 'states'; states: RtState[] }
  | { type: 'left'; seat: number }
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
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retries = 0;
  private closedByUs = false;
  private queueAbort = false;
  private binaryActive = false;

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
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', ticket, ...(wantBinary ? { bin: true } : {}) })); this.ping(); };
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') {
        const frame = decodeBinaryFrame(ev.data);
        if (frame?.kind === 'tick') this.o.onEvent({ type: 'states', states: frame.states });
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

  private ping(): void { this.send({ t: 'ping', c: performance.now() }); }
  private send(m: unknown): void { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }

  private handle(m: any): void {
    switch (m.t) {
      case 'welcome':
        this.retries = 0;
        this.binaryActive = m.bin === true && this.o.binary !== false;
        this.seat = m.seat; this.uid = m.uid; this.resume = m.resume || this.resume;
        this.players = m.players ?? [];
        if (m.meta) this.meta = m.meta;
        if (typeof m.serverNow === 'number' && this.bestRtt === Infinity) this.offset = m.serverNow - Date.now();
        this.goAt = m.goAt ?? 0;
        this.setPhase(m.phase);
        this.o.onEvent({ type: 'lobby', players: this.players, min: m.min, meta: this.meta });
        if (m.goAt && m.phase === 'countdown') this.o.onEvent({ type: 'countdown', goAt: m.goAt });
        if (m.states?.length) this.o.onEvent({ type: 'states', states: m.states });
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
        // Keep the lowest-RTT sample: its half-RTT assumption is the least wrong.
        if (rtt >= 0 && rtt <= this.bestRtt * 1.2) { this.bestRtt = Math.min(this.bestRtt, rtt); this.offset = m.s + rtt / 2 - Date.now(); }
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
      case 'tick': this.o.onEvent({ type: 'states', states: m.s ?? [] }); return;
      case 'left': this.o.onEvent({ type: 'left', seat: m.seat }); return;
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

  serverNow(): number { return Date.now() + this.offset; }
  setReady(ready: boolean): void { this.send({ t: 'ready', ready }); }
  sendState(s: Record<string, number | boolean | string>): void {
    if (this.binaryActive && this.ws && this.ws.readyState === 1) {
      this.ws.send(encodeClientState(s));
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
