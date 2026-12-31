// Generic realtime relay room — transport-agnostic so tests drive it with fake peers and a fake clock.
//
//   lobby ──(everyone connected is ready, ≥ min players)──▶ countdown ──(goAt)──▶ running ──(referee done)──▶ finished
//     ▲                                   │ someone unreadies / leaves below min
//     └───────────────────────────────────┘
//
// The room relays each player's latest state to the others at the game's tick rate (only states that
// changed since the last tick, plus a full snapshot once a second), keeps seats for a reconnect grace
// window, and hands the referee's standings to `onResult` exactly once. It never trusts a client result.

import type { RealtimeGameDef, RoomMeta } from './games';
import type { PlayerState, Referee, Standing } from './referee';
import type { TicketPayload } from './ticket';
import { encodeServerTick, encodeServerTick2, encodeStateMap, SEAT_FULL, SEAT_GONE, TICK2_SEAT_BYTES, type TickEntry } from './binaryCodec';
import { PositionHistory } from './lagComp';
import { Guard, type Suspicion } from './guard';
/** An update may claim to be this old at most; older ones are treated as taken this long ago. */
const MAX_AGE_MS = 1000;
/** Largest relayed peer message (an SDP offer with candidates, or a batch of fighting-game inputs). */
const MAX_RELAY_BYTES = 12_000;
const MAX_CARD_CHARS = 6000;

export interface Peer {
  send(msg: unknown): void;
  /** Optional packed binary transport for hot-path ticks (negotiated via hello { bin: true }). */
  sendBinary?(buf: Uint8Array): void;
  close(code?: number, reason?: string): void;
  /** This client speaks second-generation frames (timed, changes only). Set with sendBinary. */
  v2?: boolean;
}

export type Phase = 'lobby' | 'countdown' | 'running' | 'finished' | 'closed';

export interface RoomResult {
  matchId: string;
  game: string;
  rated: boolean;
  startedAt: number;
  endedAt: number;
  standings: Array<Standing & { uid: string; name: string }>;
}

export type CoBuildRole = 'host' | 'builder' | 'player';

export interface StudioOpEnvelope {
  seq: number;
  clientOpId?: string;
  authorSeat: number;
  authorUid: string;
  authorName: string;
  at: number;
  op: unknown;
}

const MAX_STUDIO_SNAPSHOT_BYTES = 400_000;
const MAX_STUDIO_OP_BYTES = 64_000;
const MAX_STUDIO_LOG_OPS = 500;

interface Seat {
  seat: number; uid: string; name: string;
  peer: Peer | null; ready: boolean; leftAt: number;
  state: PlayerState | null; dirty: boolean; racing: boolean;
  winStart: number; winCount: number; floods: number;
  /** When `state` was taken (server time), and which version each field last changed in. */
  at: number; ver: number; fieldVer: Map<string, number>;
  /** What this player's client has: seat -> version and tick last sent. */
  sent: Map<number, { ver: number; tick: number; at: number }>;
  bytes: number;
  /** Newest tick the client confirmed, and the smallest delay seen between sending a tick and hearing back. */
  ack: number; ackLag: number; bestLag: number;
  hp: number; downAt: number; fire: Map<string, { tokens: number; at: number }>;
  role?: CoBuildRole;
  /** What this player looks like (outfit, colours…): any short string the game understands. */
  card?: string; cardAt: number;
}

export interface RoomOpts {
  id: string;
  def: RealtimeGameDef;
  min: number;
  rated: boolean;
  /** Optional flat room metadata (e.g. circuitId, region), broadcast in welcome & lobby. */
  meta?: RoomMeta;
  now: () => number;
  onResult(r: RoomResult): void;
  /** Mint a resume ticket for a seat (server wires ticket.resumeTicket). */
  resume?(t: TicketPayload): string;
  /** Close the room after this long with nobody connected (lobby) / after the result is out. */
  idleMs?: number;
  lingerMs?: number;
  /** Fair-play signals for review (guard.ts). */
  onSuspicion?(s: Suspicion & { uid: string }): void;
}

export type JoinOut = { ok: true } | { ok: false; code: 'started' | 'full' | 'seat' | 'game' | 'closed'; msg: string };

const MAX_KEYS = 24;

/** Keep only flat number/boolean/short-string fields; reject anything bigger than the game allows. */
export function cleanState(raw: unknown, maxBytes: number): PlayerState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: PlayerState = {};
  let n = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (++n > MAX_KEYS || k.length > 24) return null;
    if (typeof v === 'number') { if (!Number.isFinite(v)) return null; out[k] = Math.round(v * 1000) / 1000; }
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && v.length <= 48) out[k] = v;
    else return null;
  }
  return JSON.stringify(out).length <= maxBytes ? out : null;
}

export class RelayRoom {
  readonly id: string;
  readonly def: RealtimeGameDef;
  readonly meta?: RoomMeta;
  phase: Phase = 'lobby';
  goAt = 0;
  startedAt = 0;
  private seats = new Map<number, Seat>();
  private referee: Referee;
  private tickN = 0;
  private emptySince: number;
  private finishedAt = 0;
  private result: RoomResult | null = null;
  private readonly hz: number;
  private hostUid = '';
  private studioSeq = 0;
  private studioBaseProject: unknown | null = null;
  private studioOps: StudioOpEnvelope[] = [];
  private history = new PositionHistory();
  private guard: Guard;
  private tickAt: number[] = [];
  private encoded = new Map<number, Uint8Array>();

  constructor(private opts: RoomOpts) {
    this.id = opts.id; this.def = opts.def; this.meta = opts.meta;
    this.referee = opts.def.referee(opts.meta);
    this.hz = Math.max(5, Math.min(60, opts.def.tickHz));
    this.emptySince = opts.now();
    this.guard = new Guard(opts.def.guard ?? null, s => opts.onSuspicion?.({ ...s, uid: this.seats.get(s.seat)?.uid ?? '' }));
  }

  get tickMs(): number { return 1000 / this.hz; }
  get connected(): number { let n = 0; for (const s of this.seats.values()) if (s.peer) n++; return n; }

  private roster() {
    return [...this.seats.values()].sort((a, b) => a.seat - b.seat)
      .map(s => ({
        seat: s.seat, uid: s.uid, name: s.name, ready: s.ready, connected: !!s.peer,
        ...(this.def.coBuild && s.role ? { role: s.role } : {}),
      }));
  }
  private broadcast(msg: unknown, except?: number): void {
    for (const s of this.seats.values()) if (s.peer && s.seat !== except) s.peer.send(msg);
  }
  private lobbyUpdate(): void {
    this.broadcast({ t: 'lobby', phase: this.phase, players: this.roster(), min: this.opts.min, goAt: this.goAt || undefined, ...(this.meta ? { meta: this.meta } : {}) });
  }

  join(t: TicketPayload, peer: Peer): JoinOut {
    const now = this.opts.now();
    if (this.phase === 'closed') return { ok: false, code: 'closed', msg: 'This room has closed' };
    if (t.game !== this.def.id) return { ok: false, code: 'game', msg: 'Ticket is for another game' };
    let s = this.seats.get(t.seat);
    if (s && s.uid !== t.uid) return { ok: false, code: 'seat', msg: 'That seat belongs to another player' };
    for (const o of this.seats.values()) if (o.uid === t.uid && o.seat !== t.seat) return { ok: false, code: 'seat', msg: 'You already hold another seat' };
    if (!s) {
      const canDropIn = !!this.def.dropIn && (this.phase === 'running' || this.phase === 'countdown');
      if (this.phase !== 'lobby' && !canDropIn) return { ok: false, code: 'started', msg: 'This race already started' };
      if (this.seats.size >= this.def.maxPlayers || t.seat >= this.def.maxPlayers) return { ok: false, code: 'full', msg: 'This room is full' };
      const liveNow = !!this.def.dropIn && this.phase === 'running';
      let role: CoBuildRole | undefined;
      if (this.def.coBuild) {
        if (!this.hostUid || t.seat === 0) {
          this.hostUid = t.uid;
          role = 'host';
        } else if (t.uid === this.hostUid) {
          role = 'host';
        } else {
          role = this.meta?.defaultRole === 'player' ? 'player' : 'builder';
        }
      }
      s = { seat: t.seat, uid: t.uid, name: t.name.slice(0, 40) || 'Player', peer: null, ready: !!this.def.dropIn, leftAt: 0, state: null, dirty: false, racing: liveNow, cardAt: 0, winStart: now, winCount: 0, floods: 0, role,
        at: 0, ver: 0, fieldVer: new Map(), sent: new Map(), bytes: 0, ack: 0, ackLag: 0, bestLag: Infinity, hp: this.def.combat?.maxHp ?? 0, downAt: 0, fire: new Map() };
      this.seats.set(t.seat, s);
      if (liveNow) this.referee.start([s.seat], now);
    }
    // A second connection for the same seat (new tab, reconnect) replaces the old one.
    if (s.peer && s.peer !== peer) { try { s.peer.send({ t: 'kicked', reason: 'joined elsewhere' }); s.peer.close(4001, 'replaced'); } catch { /* gone */ } }
    s.peer = peer; s.leftAt = 0; s.sent.clear(); s.ack = 0; s.ackLag = 0; s.bestLag = Infinity;
    // Drop-in shards with zero countdown launch immediately on the first player so no one sits in a lobby.
    if (this.def.dropIn && this.phase === 'lobby' && this.def.countdownMs === 0 && this.connected >= Math.max(1, this.def.minPlayers)) {
      this.phase = 'running';
      this.startedAt = now;
      s.ready = true;
      s.racing = true;
      this.referee.start([s.seat], now);
    }
    // Newer clients get everyone in the next tick instead, so the server always knows what they were sent and can say when
    // someone has gone out of range (otherwise a far player stays frozen on their map).
    peer.send({
      t: 'welcome', room: this.id, game: this.def.id, seat: s.seat, uid: s.uid, phase: this.phase, tickHz: this.hz, serverNow: now,
      bin: !!peer.sendBinary, ...(peer.v2 ? { v: 2 } : {}),
      ...(this.def.combat ? { hp: this.health() } : {}),
      cards: [...this.seats.values()].filter(o => o !== s && o.card).map(o => [o.seat, o.card]),
      goAt: this.goAt || undefined, players: this.roster(), min: this.opts.min,
      ...(this.meta ? { meta: this.meta } : {}),
      ...(this.def.coBuild ? { studio: { seq: this.studioSeq, project: this.studioBaseProject, ops: this.studioOps, role: s.role ?? 'player' } } : {}),
      resume: this.opts.resume?.(t), states: peer.v2 ? [] : this.snapshot(s.seat), result: this.result ?? undefined,
    });
    this.lobbyUpdate();
    return { ok: true };
  }

  /** The socket for `seat` closed. Only the current peer counts (a replaced socket closing is ignored). */
  leave(seat: number, peer: Peer, explicit = false): void {
    const s = this.seats.get(seat);
    if (!s || s.peer !== peer) return;
    s.peer = null; s.ready = false; s.leftAt = this.opts.now();
    // In the lobby or a drop-in shard, a seat that leaves on purpose is freed immediately.
    if ((this.phase === 'lobby' || this.def.dropIn) && explicit) this.freeSeat(seat);
    if (this.phase === 'running' && explicit) this.referee.dnf(seat, 'left');
    if (this.phase === 'countdown') { this.phase = 'lobby'; this.goAt = 0; }
    this.broadcast({ t: 'left', seat, explicit });
    this.lobbyUpdate();
  }

  message(seat: number, peer: Peer, msg: any): void {
    const s = this.seats.get(seat);
    if (!s || s.peer !== peer || !msg || typeof msg !== 'object') return;
    const now = this.opts.now();
    // Rate limit: about two messages per tick; a client that keeps flooding is dropped.
    if (now - s.winStart >= 1000) { if (s.winCount > this.hz * 6) s.floods++; s.winStart = now; s.winCount = 0; }
    if (++s.winCount > this.hz * 2 + 10) { if (s.floods >= 3) peer.close(4008, 'flood'); return; }
    switch (msg.t) {
      case 'ping': peer.send({ t: 'pong', c: Number(msg.c) || 0, s: now }); return;
      case 'ready':
        if (this.phase !== 'lobby' && this.phase !== 'countdown') return;
        s.ready = !!msg.ready;
        if (!s.ready && this.phase === 'countdown') { this.phase = 'lobby'; this.goAt = 0; }
        this.lobbyUpdate();
        return;
      case 'state': {
        if (this.phase === 'finished' || this.phase === 'closed') return;
        const st = cleanState(msg.s, this.def.maxStateBytes);
        if (!st) return;
        const at = Math.max(s.at + 1, Math.min(now, typeof msg.at === 'number' && Number.isFinite(msg.at) ? Math.max(now - MAX_AGE_MS, msg.at) : now));
        if (typeof msg.ack === 'number' && msg.ack > s.ack && msg.ack <= this.tickN) {
          s.ack = msg.ack;
          const sentAt = this.tickAt[msg.ack % 256];
          if (sentAt) { s.ackLag = now - sentAt; s.bestLag = Math.min(s.bestLag + 0.2, s.ackLag); }
        }
        if (this.def.combat) { delete st.hp; if (s.downAt) return; }
        if (typeof st.x === 'number' && typeof st.z === 'number') {
          const y = typeof st.y === 'number' ? st.y : 0;
          const back = this.guard.move(seat, st.x, y, st.z, now, st.by ?? s.state?.by);
          if (back) { peer.send({ t: 'correct', ...back }); return; }
          if (this.def.combat) this.history.record(seat, { at, x: st.x, y, z: st.z });
        }
        s.ver++;
        for (const k in st) if (s.state?.[k] !== st[k]) s.fieldVer.set(k, s.ver);
        // Fields a client stops sending keep their last value, so what changed is always enough to rebuild the state.
        s.state = s.state ? { ...s.state, ...st } : st;
        s.at = at; s.dirty = true;
        if (this.phase === 'running' && s.racing) this.referee.onState(seat, st, now);
        return;
      }
      case 'card': {
        // Kept for late joiners, so a game sends its look once instead of with every position.
        if (typeof msg.d !== 'string' || msg.d.length > MAX_CARD_CHARS || msg.d === s.card || now - s.cardAt < 500) return;
        s.card = msg.d; s.cardAt = now;
        this.broadcast({ t: 'card', seat, d: s.card }, seat);
        return;
      }
      case 'shot': this.shot(s, msg, now); return;
      case 'studioInit': {
        if (!this.def.coBuild || this.phase === 'closed') return;
        if (s.role !== 'host') {
          peer.send({ t: 'studioDenied', reason: 'Only the room host can initialize or reset the live world snapshot.' });
          return;
        }
        if (!msg.project || typeof msg.project !== 'object') return;
        const size = JSON.stringify(msg.project).length;
        if (size > MAX_STUDIO_SNAPSHOT_BYTES) {
          peer.send({ t: 'studioDenied', reason: `Project snapshot exceeds ${Math.round(MAX_STUDIO_SNAPSHOT_BYTES / 1000)} KB limit.` });
          return;
        }
        this.studioSeq++;
        this.studioBaseProject = msg.project;
        this.studioOps = [];
        this.broadcast({ t: 'studioSnap', seq: this.studioSeq, project: this.studioBaseProject, ops: [], bySeat: s.seat, byName: s.name }, s.seat);
        return;
      }
      case 'studioOp': {
        if (!this.def.coBuild || this.phase === 'closed') return;
        if (s.role !== 'host' && s.role !== 'builder') {
          peer.send({ t: 'studioDenied', reason: 'Only hosts and co-builders can edit this world.' });
          return;
        }
        if (!msg.op || typeof msg.op !== 'object' || typeof msg.op.op !== 'string') return;
        const size = JSON.stringify(msg.op).length;
        if (size > MAX_STUDIO_OP_BYTES) {
          peer.send({ t: 'studioDenied', reason: 'Edit payload is too large for live sync.' });
          return;
        }
        const entry: StudioOpEnvelope = {
          seq: ++this.studioSeq,
          ...(typeof msg.clientOpId === 'string' && msg.clientOpId.length <= 64 ? { clientOpId: msg.clientOpId } : {}),
          authorSeat: s.seat,
          authorUid: s.uid,
          authorName: s.name,
          at: now,
          op: msg.op,
        };
        this.studioOps.push(entry);
        if (this.studioOps.length > MAX_STUDIO_LOG_OPS) {
          this.studioOps.splice(0, this.studioOps.length - MAX_STUDIO_LOG_OPS);
        }
        this.broadcast({ t: 'studioOp', entry });
        return;
      }
      case 'studioRole': {
        if (!this.def.coBuild || this.phase === 'closed') return;
        if (s.role !== 'host') {
          peer.send({ t: 'studioDenied', reason: 'Only the room host can change builder permissions.' });
          return;
        }
        const targetSeat = Number(msg.seat);
        const nextRole = msg.role === 'builder' ? 'builder' : msg.role === 'player' ? 'player' : null;
        if (!nextRole || targetSeat === s.seat) return;
        const target = this.seats.get(targetSeat);
        if (!target) return;
        target.role = nextRole;
        this.broadcast({ t: 'studioRole', seat: target.seat, role: nextRole });
        this.lobbyUpdate();
        return;
      }
      case 'relay': {
        if (!this.def.relay || this.phase === 'closed') return;
        const d = typeof msg.d === 'string' ? msg.d : '';
        if (!d || d.length > MAX_RELAY_BYTES) return;
        this.broadcast({ t: 'relay', from: seat, d }, seat);
        return;
      }
      case 'leave': this.leave(seat, peer, true); peer.close(1000, 'left'); return;
      default: return;
    }
  }

  private freeSeat(seat: number): void {
    this.seats.delete(seat); this.history.forget(seat); this.guard.forget(seat);
    for (const s of this.seats.values()) s.sent.delete(seat);
  }

  private health(): Record<number, number> { const o: Record<number, number> = {}; for (const s of this.seats.values()) o[s.seat] = s.hp; return o; }

  /** A player asks to fire. The server decides what it hit, looking at the world as that player saw it. */
  private shot(s: Seat, m: any, now: number): void {
    const c = this.def.combat;
    if (!c || this.phase !== 'running' || s.downAt || !s.state) return;
    const w = typeof m.w === 'string' && Object.prototype.hasOwnProperty.call(c.weapons, m.w) ? c.weapons[m.w] : null;
    const n = [m.ox, m.oy, m.oz, m.dx, m.dy, m.dz].map(Number);
    if (!w || n.some(v => !Number.isFinite(v))) return;
    // Fire rate, with room for three shots that lag delivered together.
    let f = s.fire.get(m.w);
    if (!f) s.fire.set(m.w, f = { tokens: 1, at: now });
    f.tokens = Math.min(3, f.tokens + (now - f.at) / w.cooldownMs); f.at = now;
    if (f.tokens < 0.9) { this.guard.flag(s.seat, 'fire-rate', String(m.w)); return; }
    f.tokens -= 1;
    const len = Math.hypot(n[3], n[4], n[5]);
    if (len < 1e-6) return;
    const seen = Math.max(now - c.maxRewindMs, Math.min(now, Number.isFinite(Number(m.at)) ? Number(m.at) : now));
    const me = this.history.at(s.seat, now);
    // The muzzle must be on the shooter's body: about an arm's length plus what they can run in a moment.
    if (!me || Math.hypot(n[0] - me.x, n[2] - me.z) > 2.5 || n[1] < me.y - 1 || n[1] > me.y + c.height + 1) { this.guard.flag(s.seat, 'shot-origin'); return; }
    const ray = { ox: n[0], oy: n[1], oz: n[2], dx: n[3] / len, dy: n[4] / len, dz: n[5] / len };
    const alive: number[] = [];
    for (const o of this.seats.values()) if (o !== s && !o.downAt && o.state && (!s.state.team || o.state.team !== s.state.team)) alive.push(o.seat);
    let hit = this.history.cast(ray, seen, w.range, c, alive);
    if (hit && this.def.shotBlocked) {
      const d = hit.dist;
      if (this.def.shotBlocked({ x: ray.ox, y: ray.oy, z: ray.oz }, { x: ray.ox + ray.dx * d, y: ray.oy + ray.dy * d, z: ray.oz + ray.dz * d }, this.meta)) hit = null;
    }
    this.guard.shot(s.seat, !!hit, !!hit?.head);
    // Sent at once, not on the next tick: hearing a shot late is what makes a shooter feel slow.
    this.broadcast({ t: 'shot', seat: s.seat, w: m.w, o: [ray.ox, ray.oy, ray.oz], d: [ray.dx, ray.dy, ray.dz], ...(hit ? { len: Math.round(hit.dist * 100) / 100 } : {}) }, s.seat);
    if (!hit) return;
    const v = this.seats.get(hit.seat)!;
    v.hp = Math.max(0, v.hp - (hit.head ? w.headshot : w.damage));
    this.broadcast({ t: 'hit', by: s.seat, seat: v.seat, hp: v.hp, head: hit.head, ...(typeof m.id === 'number' ? { id: m.id } : {}) });
    if (v.hp === 0) { v.downAt = now; this.broadcast({ t: 'down', seat: v.seat, by: s.seat, back: now + c.respawnMs }); }
  }

  /** What one player gets this tick: newest changes only, near players first, within their byte budget. */
  private tickFor(s: Seat, now: number): TickEntry[] {
    // A connection that is falling behind gets fewer, fresher updates instead of a growing queue of old ones.
    if (s.ack && s.ackLag > s.bestLag + 250 && this.tickN % 6 !== 0) return [];
    const net = this.def.net, bands = net?.bands ?? [];
    const far = bands.length ? bands[bands.length - 1].within : this.def.interestRadius;
    const mx = Number(s.state?.x), mz = Number(s.state?.z ?? 0), placed = Number.isFinite(mx);
    const due: Array<{ o: Seat; rank: number; had: { ver: number; tick: number; at: number } | undefined }> = [];
    const out: TickEntry[] = [];
    for (const o of this.seats.values()) {
      if (o === s || !o.state) continue;
      const had = s.sent.get(o.seat);
      let every = 1;
      if (far > 0 && placed && typeof o.state.x === 'number') {
        const d = Math.hypot(o.state.x - mx, Number(o.state.z ?? 0) - mz);
        // Leaving view takes 10% more distance than entering it, so nobody flickers at the edge.
        if (d > far * (had ? 1.1 : 1)) { if (had) { s.sent.delete(o.seat); out.push({ seat: o.seat, flags: SEAT_GONE, ageMs: 0, body: null }); } continue; }
        every = bands.find(b => d <= b.within)?.every ?? bands[bands.length - 1]?.every ?? 1;
      }
      const waited = had ? this.tickN - had.tick : 1e6;
      if (had && (waited < every || (had.at === o.at && waited < this.hz))) continue;
      due.push({ o, rank: waited / every, had });
    }
    const budget = net?.bytesPerSec ?? 0;
    if (budget > 0) { s.bytes = Math.min(budget / 4, s.bytes + budget / this.hz); due.sort((a, b) => b.rank - a.rank); }
    for (const { o, had } of due) {
      if (budget > 0 && s.bytes <= 0) break;
      const since = had?.ver ?? -1, key = (since + 1) * 256 + o.seat;
      let body = this.encoded.get(key);
      if (!body) {
        const map: PlayerState = {};
        for (const k in o.state!) if ((o.fieldVer.get(k) ?? 0) > since) map[k] = o.state![k];
        this.encoded.set(key, body = encodeStateMap(map));
      }
      s.bytes -= body.length + TICK2_SEAT_BYTES;
      s.sent.set(o.seat, { ver: o.ver, tick: this.tickN, at: o.at });
      out.push({ seat: o.seat, flags: had ? 0 : SEAT_FULL, ageMs: now - o.at, body });
    }
    return out;
  }

  private snapshot(forSeat: number, onlyDirty = false): Array<PlayerState & { seat: number }> {
    const me = this.seats.get(forSeat);
    const r = this.def.interestRadius;
    const out: Array<PlayerState & { seat: number }> = [];
    for (const s of this.seats.values()) {
      if (s.seat === forSeat || !s.state || (onlyDirty && !s.dirty)) continue;
      if (r > 0 && me?.state && typeof s.state.x === 'number' && typeof me.state.x === 'number'
        && Math.hypot(Number(s.state.x) - Number(me.state.x), Number(s.state.z ?? 0) - Number(me.state.z ?? 0)) > r) continue;
      out.push({ ...s.state, seat: s.seat });
    }
    return out;
  }

  /** Advance timers and relay states. The server calls this every tickMs; tests call it with a fake clock. */
  tick(): void {
    const now = this.opts.now();
    if (this.phase === 'closed') return;
    this.tickN++;

    if (this.connected === 0) { if (!this.emptySince) this.emptySince = now; } else this.emptySince = 0;

    if (this.phase === 'lobby') {
      const here = [...this.seats.values()].filter(s => s.peer);
      if (here.length >= Math.max(this.opts.min, this.def.minPlayers) && here.every(s => s.ready)) {
        this.phase = 'countdown';
        this.goAt = now + this.def.countdownMs;
        this.broadcast({ t: 'countdown', goAt: this.goAt, serverNow: now });
        this.lobbyUpdate();
      }
      // Drop seats that dropped out of the lobby past the grace window.
      for (const s of [...this.seats.values()]) if (!s.peer && s.leftAt && now - s.leftAt > this.def.reconnectGraceMs) this.freeSeat(s.seat);
      if (this.emptySince && now - this.emptySince > (this.opts.idleMs ?? 5 * 60_000)) this.close('idle');
    } else if (this.phase === 'countdown') {
      if (now >= this.goAt) {
        this.phase = 'running';
        this.startedAt = now;
        const racing = [...this.seats.values()].filter(s => s.peer && s.ready);
        for (const s of racing) s.racing = true;
        // Anyone in the room who wasn't on the grid is out of this race.
        for (const s of this.seats.values()) if (!s.racing) this.freeSeat(s.seat);
        this.referee.start(racing.map(s => s.seat), now);
        this.broadcast({ t: 'go', at: now, seats: racing.map(s => s.seat) });
      }
    } else if (this.phase === 'running') {
      for (const s of [...this.seats.values()]) {
        if (!s.peer && s.leftAt && now - s.leftAt > this.def.reconnectGraceMs) {
          this.referee.dnf(s.seat, 'left');
          if (this.def.dropIn) { this.freeSeat(s.seat); this.lobbyUpdate(); }
        }
      }
      if (this.def.combat) for (const s of this.seats.values()) if (s.downAt && now - s.downAt >= this.def.combat.respawnMs) {
        s.downAt = 0; s.hp = this.def.combat.maxHp; this.guard.allowJump(s.seat); this.history.forget(s.seat);
        this.broadcast({ t: 'up', seat: s.seat, hp: s.hp });
      }
      for (const f of this.referee.drainFinishes()) this.broadcast({ t: 'finish', ...f });
      if (this.referee.done(now)) this.finish(now);
      else if (this.def.dropIn && this.emptySince && now - this.emptySince > (this.opts.idleMs ?? 5 * 60_000)) this.close('idle');
    } else if (this.phase === 'finished') {
      if (now - this.finishedAt > (this.opts.lingerMs ?? 15_000) || this.connected === 0) this.close('finished');
      return;
    }

    // Relay: changed states every tick, everything once a second (covers a lost frame or a late joiner).
    const full = this.tickN % this.hz === 0;
    this.tickAt[this.tickN % 256] = now;
    this.encoded.clear();
    let any = false;
    for (const s of this.seats.values()) {
      if (!s.peer) continue;
      if (s.peer.v2 && s.peer.sendBinary) {
        const entries = this.tickFor(s, now);
        if (entries.length) s.peer.sendBinary(encodeServerTick2(this.tickN, now, entries));
        any = true;
        continue;
      }
      const states = this.snapshot(s.seat, !full);
      if (states.length) {
        if (s.peer.sendBinary) s.peer.sendBinary(encodeServerTick(this.tickN, now, states));
        else s.peer.send({ t: 'tick', n: this.tickN, at: now, s: states });
        any = true;
      }
    }
    if (any || full) for (const s of this.seats.values()) s.dirty = false;
  }

  private finish(now: number): void {
    this.phase = 'finished';
    this.finishedAt = now;
    for (const f of this.referee.drainFinishes()) this.broadcast({ t: 'finish', ...f });
    const standings = this.referee.standings().map(st => {
      const s = this.seats.get(st.seat)!;
      return { ...st, uid: s.uid, name: s.name };
    });
    this.result = { matchId: this.id, game: this.def.id, rated: this.opts.rated, startedAt: this.startedAt, endedAt: now, standings };
    this.broadcast({ t: 'result', result: this.result });
    this.opts.onResult(this.result);
  }

  /** Tell everyone the API recorded (or failed to record) the result. */
  recorded(ok: boolean): void { this.broadcast({ t: 'recorded', ok }); }

  close(reason: string): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    for (const s of this.seats.values()) if (s.peer) { try { s.peer.send({ t: 'closed', reason }); s.peer.close(1000, reason); } catch { /* gone */ } s.peer = null; }
  }
}
