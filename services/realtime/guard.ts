// Plajah's own server-side fair-play checks, shared by every realtime game that sets `guard`. It runs where players
// can't touch it, so it works the same for browser, phone, desktop and VR, and needs nothing installed.
//
//   movement   a player may not cover more ground than their top speed allows; an impossible move is refused and the
//              client is told where it really is. A bucket of allowance absorbs lag bursts, so a bad connection is fine.
//   fire rate  shots faster than the weapon allows are ignored
//   aim        hits are decided by the server (lagComp.ts); accuracy and headshot rate over many shots are only ever a
//              signal for a person to review, never an automatic ban
//
// What this cannot see: a program that aims or shows positions the client already has. It limits what those gain.

export interface SpeedRule { maxSpeedMps: number; /** Vertical (falls, jumps, lifts). */ maxFallMps: number }
export interface GuardRules extends SpeedRule {
  /** Games where a player changes how they move (car, on foot, aircraft): rules by the state's `by` field. */
  modes?: Readonly<Record<string, SpeedRule>>;
  /** The game itself has fast travel, doors and respawns: one impossible move is allowed this often (ms). */
  jumpEveryMs?: number;
}
export interface Suspicion { seat: number; kind: 'speed' | 'fire-rate' | 'shot-origin' | 'aim'; count: number; detail?: string }

interface Track { x: number; y: number; z: number; at: number; flat: number; vert: number; refused: number; jumpAt: number }
interface Aim { shots: number; hits: number; heads: number; flagged: boolean }

/** Seconds of full-speed travel a player can bank: covers a 1 s stall followed by all its updates at once. */
const BANK_SEC = 1.2;
const REPORT_AT = [10, 50, 250];

export class Guard {
  private tracks = new Map<number, Track>();
  private aims = new Map<number, Aim>();
  private counts = new Map<string, number>();
  constructor(private rules: GuardRules | null, private report: (s: Suspicion) => void) {}

  flag(seat: number, kind: Suspicion['kind'], detail?: string): void {
    const k = `${seat}:${kind}`, n = (this.counts.get(k) ?? 0) + 1;
    this.counts.set(k, n);
    if (kind === 'aim' || REPORT_AT.includes(n)) this.report({ seat, kind, count: n, detail });
  }

  /** null = believable. Otherwise the last place this player really was. */
  move(seat: number, x: number, y: number, z: number, now: number, by?: unknown): { x: number; y: number; z: number } | null {
    const all = this.rules;
    if (!all) return null;
    const r = typeof by === 'string' && all.modes && Object.prototype.hasOwnProperty.call(all.modes, by) ? all.modes[by] : all;
    const t = this.tracks.get(seat);
    if (!t) { this.tracks.set(seat, { x, y, z, at: now, flat: r.maxSpeedMps * 0.3, vert: r.maxFallMps * 0.3, refused: 0, jumpAt: -Infinity }); return null; }
    const dt = Math.max(0, now - t.at) / 1000;
    t.at = now;
    t.flat = Math.min(r.maxSpeedMps * BANK_SEC, t.flat + r.maxSpeedMps * 1.08 * dt);
    t.vert = Math.min(r.maxFallMps * BANK_SEC, t.vert + r.maxFallMps * dt);
    const flat = Math.hypot(x - t.x, z - t.z), vert = Math.abs(y - t.y);
    if (flat > t.flat + 0.05 || vert > t.vert + 0.05) {
      if (all.jumpEveryMs && now - t.jumpAt >= all.jumpEveryMs) { t.jumpAt = now; t.x = x; t.y = y; t.z = z; t.flat = t.vert = 0; return null; }
      t.refused++; this.flag(seat, 'speed', `${flat.toFixed(1)} m`); return { x: t.x, y: t.y, z: t.z }; }
    t.flat -= flat; t.vert -= vert; t.x = x; t.y = y; t.z = z;
    return null;
  }

  /** The server itself moved this player (respawn, fast travel): the next position is taken as it comes. */
  allowJump(seat: number): void { this.tracks.delete(seat); }

  shot(seat: number, hit: boolean, head: boolean): void {
    let a = this.aims.get(seat);
    if (!a) this.aims.set(seat, a = { shots: 0, hits: 0, heads: 0, flagged: false });
    a.shots++; if (hit) a.hits++; if (head) a.heads++;
    if (!a.flagged && a.shots >= 80 && a.hits / a.shots > 0.85 && a.heads / a.hits > 0.6) {
      a.flagged = true;
      this.flag(seat, 'aim', `${a.hits}/${a.shots} hits, ${a.heads} headshots`);
    }
  }
  forget(seat: number): void { this.tracks.delete(seat); this.aims.delete(seat); }
}
