/**
 * Rollback netcode for Kith Party: two to four players, each on their own device, play the same deterministic game.
 *
 * Every Kith engine (race, crystals, rhythm, Kart Kombat, tennis) is a pure function of its state, its inputs and the seed kept in the
 * state, so each device can run the whole match. Every 1/60 s frame each player samples their own controls and sends them, with the
 * frames the others haven't acknowledged yet, so a lost packet costs nothing. Inputs apply `delay` frames late. When another
 * player's input for a frame hasn't arrived, the engine predicts it (they keep doing what they did); when it arrives and differs,
 * the state is restored from that frame's snapshot and re-simulated to now within one display frame. Effects events produced while
 * re-simulating are dropped, so sounds don't play twice.
 *
 * Every 30 confirmed frames each player sends a checksum. If one disagrees with the host's (seat order 0: two browsers doing float
 * maths differently), the host sends its state in pieces and everyone adopts it.
 *
 * Transport is anything that can broadcast a string to the other players: Plajah Realtime's room relay (net/kithOnline.ts).
 */

export interface RollbackGame<S, I> {
  /** Players in game order; `local` is this device's index. */
  players: number;
  local: number;
  /** Frames of input delay (1–4). */
  delay: number;
  state: S;
  /** Advance one 1/60 s frame with one input per player (game order). */
  frame(s: S, inputs: I[]): void;
  /** Input as a small JSON value, and back. Two inputs are the same when their encodings stringify the same. */
  encode(i: I): unknown;
  decode(v: unknown): I;
  neutral(): I;
  /** Deep copy (structuredClone by default). */
  clone?(s: S): S;
  /** A number both devices compute alike from the parts of the state that matter. */
  hash(s: S): number;
  /** After a restore: refresh anything kept outside the state (course morphs). */
  afterRestore?(s: S): void;
  /** After a re-simulated frame: drop effects events (sound, particles) so they don't repeat. */
  quiet?(s: S): void;
  /** True once the match is over in this state. */
  over?(s: S): boolean;
  send(packet: string): void;
}

export interface RollbackStats { rtt: number; rolled: number; stalls: number; frame: number; desyncs: number }

const TICK = 1 / 60;
const MAX_ROLLBACK = 12;
const SUM_EVERY = 30;
const CHUNK = 5500;

type Sum = [number, number];
interface InputPacket { t: 'i'; s: number; f: number; b: unknown[]; a: number[]; n: number; c?: Sum[] }

export class Rollback<S, I> {
  readonly g: RollbackGame<S, I>;
  frame = 0;
  private acc = 0;
  private local: string[] = [];
  private remote: (string | undefined)[][];
  private pred: (string | undefined)[][];
  private lastConf: number[];
  /** acks[k] = the newest frame of OUR inputs that player k has confirmed */
  private acks: number[];
  private remoteFrame: number[];
  private remoteAt: number[];
  private snaps = new Map<number, S>();
  private rollTo = Infinity;
  private sums = new Map<number, number>();
  private theirSums: Map<number, number>[];
  private sentSums: Sum[] = [];
  private skip = 0;
  private sendTick = 0;
  private resync: { at: number; parts: string[]; got: number } | null = null;
  private resyncSentAt = -1;
  private decodeCache = new Map<string, I>();
  stats: RollbackStats = { rtt: 80, rolled: 0, stalls: 0, frame: 0, desyncs: 0 };
  private doneFired = false;
  onConfirmedOver: ((s: S) => void) | null = null;

  constructor(game: RollbackGame<S, I>) {
    this.g = game;
    /* the live match, for the net readout and lab checks */
    if (typeof window !== "undefined") (window as unknown as { __kithRb?: unknown }).__kithRb = this;
    const n = game.players;
    this.remote = Array.from({ length: n }, () => []);
    this.pred = Array.from({ length: n }, () => []);
    this.lastConf = Array(n).fill(game.delay - 1);
    this.acks = Array(n).fill(-1);
    this.remoteFrame = Array(n).fill(0);
    this.remoteAt = Array(n).fill(0);
    this.theirSums = Array.from({ length: n }, () => new Map());
    const neutral = JSON.stringify(game.encode(game.neutral()));
    for (let f = 0; f < game.delay; f++) { this.local[f] = neutral; for (let k = 0; k < n; k++) this.remote[k][f] = neutral; }
    this.lastConf[game.local] = Infinity;
  }

  get state(): S { return this.g.state; }
  private clone(s: S): S { return this.g.clone ? this.g.clone(s) : structuredClone(s); }
  private dec(key: string): I { let v = this.decodeCache.get(key); if (!v) { v = this.g.decode(JSON.parse(key)); if (this.decodeCache.size > 512) this.decodeCache.clear(); this.decodeCache.set(key, v); } return v; }
  private minConf(): number { let m = Infinity; for (let k = 0; k < this.g.players; k++) if (k !== this.g.local) m = Math.min(m, this.lastConf[k]); return m === Infinity ? this.frame : m; }

  private inputsFor(f: number): I[] {
    const out: I[] = [];
    for (let k = 0; k < this.g.players; k++) {
      if (k === this.g.local) { out.push(this.dec(this.local[f])); continue; }
      let key = this.remote[k][f];
      if (key === undefined) {
        key = this.remote[k][this.lastConf[k]] ?? this.local[0];
        this.pred[k][f] = key;
      }
      out.push(this.dec(key));
    }
    return out;
  }
  private simFrame(f: number, resim: boolean): void {
    this.g.frame(this.g.state, this.inputsFor(f));
    if (resim) this.g.quiet?.(this.g.state);
  }
  private tickOnce(sample: () => I): void {
    const f = this.frame;
    if (this.local[f + this.g.delay] === undefined) this.local[f + this.g.delay] = JSON.stringify(this.g.encode(sample()));
    this.snaps.set(f, this.clone(this.g.state));
    this.simFrame(f, false);
    this.frame++;
    this.snaps.delete(f - MAX_ROLLBACK - 8);
  }
  private restore(f: number): boolean {
    const s = this.snaps.get(f);
    if (!s) return false;
    (this.g as { state: S }).state = this.clone(s);
    this.g.afterRestore?.(this.g.state);
    return true;
  }
  private rollback(): void {
    const t = this.rollTo; this.rollTo = Infinity;
    if (t >= this.frame) return;
    if (!this.restore(t)) return;
    this.stats.rolled = Math.max(this.stats.rolled, this.frame - t);
    for (let f = t; f < this.frame; f++) {
      if (f > t) this.snaps.set(f, this.clone(this.g.state));
      this.simFrame(f, true);
    }
  }
  private estRemote(k: number): number { return this.remoteFrame[k] + ((performance.now() - this.remoteAt[k]) + this.stats.rtt / 2) / 1000 / TICK; }

  /** Call every display frame with the real time since the last one; `sample` reads this device's controls. */
  step(dt: number, sample: () => I): void {
    if (this.rollTo !== Infinity) this.rollback();
    this.acc = Math.min(this.acc + dt, 0.25);
    let n = 0, stalled = false;
    const over = this.g.over;
    while (this.acc >= TICK && n < 6) {
      if (over && over(this.g.state)) { this.acc = 0; break; }
      if (this.frame - this.minConf() > MAX_ROLLBACK + this.g.delay) { stalled = true; break; }
      let ahead = 0;
      for (let k = 0; k < this.g.players; k++) if (k !== this.g.local && this.remoteAt[k]) ahead = Math.max(ahead, this.frame - this.estRemote(k));
      if (ahead > 1.5 && (++this.skip % 4) === 0) { this.acc -= TICK; continue; }
      this.tickOnce(sample); this.acc -= TICK; n++;
    }
    if (stalled) { this.stats.stalls++; this.acc = Math.min(this.acc, TICK); }
    this.stats.frame = this.frame;
    this.checkSums();
    if ((++this.sendTick & 1) === 0 || n === 0) this.sendInputs();
    if (over && over(this.g.state) && !this.doneFired && this.minConf() >= this.frame - 1 && this.rollTo === Infinity) {
      this.doneFired = true; this.onConfirmedOver?.(this.g.state);
    }
  }
  /** Checksums of confirmed frames (frame → hash), for tests and the net readout. */
  checksums(): ReadonlyMap<number, number> { return this.sums; }
  /** Keep the others supplied after this device stopped stepping (result screen). */
  pump(): void { this.sendInputs(); }

  private sendInputs(): void {
    const hi = this.frame - 1 + this.g.delay;
    let minAck = Infinity;
    for (let k = 0; k < this.g.players; k++) if (k !== this.g.local) minAck = Math.min(minAck, this.acks[k]);
    const from = Math.max(minAck + 1, hi - 40, 0);
    const b: unknown[] = [];
    for (let f = from; f <= hi; f++) b.push(JSON.parse(this.local[f] ?? this.local[0]));
    const a: number[] = [];
    for (let k = 0; k < this.g.players; k++) a.push(k === this.g.local ? -1 : (this.lastConf[k] === Infinity ? -1 : this.lastConf[k]));
    const p: InputPacket = { t: 'i', s: this.g.local, f: from, b, a, n: this.frame };
    if (this.sentSums.length) p.c = this.sentSums.slice(-3);
    this.g.send(JSON.stringify(p));
  }

  /** Feed every packet another player broadcast. */
  receive(raw: string): void {
    let m: any; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'i') this.onInputs(m as InputPacket);
    else if (m.t === 'p') this.g.send(JSON.stringify({ t: 'q', s: this.g.local, to: m.s, c: m.c }));
    else if (m.t === 'q' && m.to === this.g.local) { const r = performance.now() - m.c; this.stats.rtt = this.stats.rtt * 0.7 + r * 0.3; }
    else if (m.t === 'r') this.onResync(m);
  }
  ping(): void { this.g.send(JSON.stringify({ t: 'p', s: this.g.local, c: performance.now() })); }

  private onInputs(m: InputPacket): void {
    const k = m.s;
    if (!(k >= 0 && k < this.g.players) || k === this.g.local) return;
    for (let i = 0; i < m.b.length; i++) {
      const f = m.f + i;
      if (this.remote[k][f] !== undefined) continue;
      const key = JSON.stringify(m.b[i]);
      this.remote[k][f] = key;
      const p = this.pred[k][f];
      if (p !== undefined) { if (p !== key) this.rollTo = Math.min(this.rollTo, f); this.pred[k][f] = undefined; }
    }
    while (this.remote[k][this.lastConf[k] + 1] !== undefined) this.lastConf[k]++;
    const ack = m.a?.[this.g.local];
    if (typeof ack === 'number' && ack > this.acks[k]) this.acks[k] = ack;
    if (m.n > this.remoteFrame[k]) { this.remoteFrame[k] = m.n; this.remoteAt[k] = performance.now(); }
    for (const c of m.c ?? []) this.theirSums[k].set(c[0], c[1]);
  }

  private checkSums(): void {
    const upTo = Math.min(this.minConf(), this.frame - 2);
    const g = Math.floor(upTo / SUM_EVERY) * SUM_EVERY;
    const snap = this.snaps.get(g + 1);
    if (g > 0 && !this.sums.has(g) && snap && this.rollTo === Infinity) {
      const h = this.g.hash(snap) >>> 0;
      this.sums.set(g, h);
      this.sentSums.push([g, h]); if (this.sentSums.length > 6) this.sentSums.shift();
      if (this.sums.size > 40) this.sums.delete(Math.min(...this.sums.keys()));
    }
    if (this.g.local !== 0) return;
    for (let k = 1; k < this.g.players; k++) {
      for (const [frame, sum] of this.theirSums[k]) {
        const mine = this.sums.get(frame);
        if (mine === undefined) continue;
        this.theirSums[k].delete(frame);
        if (mine !== sum && this.resyncSentAt < this.frame - 120) {
          const s = this.snaps.get(frame + 1);
          if (!s) continue;
          this.stats.desyncs++;
          this.resyncSentAt = this.frame;
          const body = JSON.stringify(s);
          const parts = Math.ceil(body.length / CHUNK);
          for (let i = 0; i < parts; i++) this.g.send(JSON.stringify({ t: 'r', at: frame + 1, i, n: parts, d: body.slice(i * CHUNK, (i + 1) * CHUNK) }));
        }
      }
    }
  }
  private onResync(m: { at: number; i: number; n: number; d: string }): void {
    if (this.g.local === 0) return;
    if (!this.resync || this.resync.at !== m.at) this.resync = { at: m.at, parts: Array(m.n), got: 0 };
    if (this.resync.parts[m.i] === undefined) { this.resync.parts[m.i] = m.d; this.resync.got++; }
    if (this.resync.got < m.n) return;
    const at = this.resync.at, body = this.resync.parts.join('');
    this.resync = null;
    if (at >= this.frame || !this.snaps.has(at)) return;
    try { this.snaps.set(at, JSON.parse(body) as S); } catch { return; }
    this.stats.desyncs++;
    this.rollTo = Math.min(this.rollTo, at);
    this.sums.delete(at - 1);
  }
}

/** FNV-1a over numbers (rounded to a fixed grid, so harmless last-bit float noise doesn't count) and strings. */
export function hasher() {
  let h = 2166136261;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619); };
  return {
    num(v: number, scale = 64) { mix(Number.isFinite(v) ? Math.round(v * scale) : -7); },
    str(t: string | null | undefined) { const x = String(t ?? ''); for (let i = 0; i < x.length; i++) mix(x.charCodeAt(i)); },
    bool(b: unknown) { mix(b ? 1 : 0); },
    get value() { return h >>> 0; },
  };
}
