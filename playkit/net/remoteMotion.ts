// Remote players' motion for every Playkit game — pure, no three.js, no DOM.
//
// A server update says where a player WAS. This turns those updates into where to draw them now, two ways:
//   'predict'  racers: draw the car where it really is at this moment (curve + acceleration carried forward from the
//              update's own timestamp), and fade out any correction so nothing pops. Contact racing needs this.
//   'interp'   shooters, MMOs: draw a moment in the past that both surrounding updates have already arrived for.
//              Always a place the player truly was, so aiming at it is fair; the server rewinds by the same amount
//              when it checks a shot (services/realtime/lagComp.ts). The delay adapts to the connection.
//
// All times are server milliseconds (RealtimeClient.serverNow()).

export interface MotionSample { at: number; x: number; y: number; z: number; vx: number; vz: number; yaw: number }
export interface MotionPose { x: number; y: number; z: number; vx: number; vz: number; yaw: number }
export interface MotionTuning {
  mode: 'predict' | 'interp';
  /** Interp: smallest and largest delay behind the server (ms). */
  minDelayMs: number; maxDelayMs: number;
  /** Interp: share of updates the delay must cover (0..1). The rest are rare stalls: motion is carried through them
   *  instead of making every moment of the game later. */
  cover: number;
  /** How far past the newest update motion may be carried before the player coasts to a stop (ms). */
  maxExtrapolateMs: number;
  /** Time constant for fading out a correction (ms). */
  correctionMs: number;
  /** A jump longer than this is a respawn or teleport: show it at once (metres). */
  snapDistance: number;
}

const wrap = (a: number) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const KEEP = 32;

export class RemoteMotion {
  private s: MotionSample[] = [];
  private pose: MotionPose = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0 };
  private raw: MotionPose = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0 };
  private ox = 0; private oy = 0; private oz = 0; private oyaw = 0;
  private lastNow = 0;
  private need = 0;
  private delay: number;

  constructor(private t: MotionTuning) { this.delay = t.minDelayMs; }

  get latestAt(): number { return this.s.length ? this.s[this.s.length - 1].at : 0; }
  /** Interp delay in use now (ms). Send it with a shot so the server rewinds to what was on screen. */
  get delayMs(): number { return this.t.mode === 'interp' ? this.delay : 0; }

  push(m: MotionSample, now: number): void {
    const last = this.s[this.s.length - 1];
    if (last && m.at <= last.at) return;                       // repeat or out of order
    if (last) {
      // This update had to cover the gap since the previous one: that is the delay that would have hidden it.
      const want = now - last.at;
      this.need = this.need ? Math.max(0, this.need + (want > this.need ? this.t.cover : this.t.cover - 1) * 5) : want;
    }
    const shown = this.lastNow > 0 && !!last;
    this.s.push({ ...m });
    if (this.s.length > KEEP) this.s.shift();
    if (!shown || this.t.mode !== 'predict') {
      if (last && Math.hypot(m.x - last.x, m.z - last.z) > this.t.snapDistance) this.s.splice(0, this.s.length - 1);
      return;
    }
    // Keep what is on screen where it is; the difference to the new prediction fades out.
    this.predict(this.lastNow);
    const ex = this.pose.x - this.raw.x, ez = this.pose.z - this.raw.z;
    if (Math.hypot(ex, ez) > this.t.snapDistance) { this.ox = this.oy = this.oz = this.oyaw = 0; this.s.splice(0, this.s.length - 1); return; }
    this.ox = ex; this.oz = ez; this.oy = this.pose.y - this.raw.y; this.oyaw = wrap(this.pose.yaw - this.raw.yaw);
  }

  /** Where to draw this player at server time `now`. The returned object is reused every call. */
  sample(now: number): MotionPose {
    if (!this.s.length) return this.pose;
    const dt = this.lastNow ? clamp(now - this.lastNow, 0, 250) : 0;
    this.lastNow = now;
    if (this.t.mode === 'predict') {
      this.predict(now);
      const k = Math.exp(-dt / this.t.correctionMs);
      this.ox *= k; this.oy *= k; this.oz *= k; this.oyaw *= k;
    } else {
      const want = clamp(this.need + 4, this.t.minDelayMs, this.t.maxDelayMs);
      // Grow quickly when the connection worsens, shrink slowly when it recovers: neither is visible as a jump.
      this.delay += clamp(want - this.delay, -dt * 0.03, dt * 0.25);
      this.between(now - this.delay);
    }
    const p = this.pose, r = this.raw;
    p.x = r.x + this.ox; p.y = r.y + this.oy; p.z = r.z + this.oz; p.yaw = wrap(r.yaw + this.oyaw); p.vx = r.vx; p.vz = r.vz;
    return p;
  }

  private between(at: number): void {
    const s = this.s;
    let i = s.length - 1;
    while (i > 0 && s[i].at > at) i--;
    const a = s[i], b = s[i + 1];
    if (!b || at <= a.at) { this.carry(a, i > 0 ? s[i - 1] : null, Math.max(0, at - a.at), false); return; }
    const h = (b.at - a.at) / 1000, u = (at - a.at) / (b.at - a.at), u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
    const r = this.raw;
    r.x = h00 * a.x + h10 * h * a.vx + h01 * b.x + h11 * h * b.vx;
    r.z = h00 * a.z + h10 * h * a.vz + h01 * b.z + h11 * h * b.vz;
    r.y = a.y + (b.y - a.y) * u;
    r.yaw = wrap(a.yaw + wrap(b.yaw - a.yaw) * u);
    r.vx = a.vx + (b.vx - a.vx) * u; r.vz = a.vz + (b.vz - a.vz) * u;
  }

  private predict(now: number): void {
    const n = this.s.length;
    this.carry(this.s[n - 1], n > 1 ? this.s[n - 2] : null, Math.max(0, now - this.s[n - 1].at), true);
  }

  /** Carry one update forward: turning speed and change of speed continue, fading out over the allowed window. */
  private carry(a: MotionSample, prev: MotionSample | null, aheadMs: number, curve: boolean): void {
    const max = this.t.maxExtrapolateMs;
    // Past the window the effective time stops growing, so a player who dropped rolls to a halt instead of flying off.
    const e = (aheadMs <= max ? aheadMs : max + (1 - Math.exp(-(aheadMs - max) / max)) * max * 0.5) / 1000;
    const r = this.raw;
    let turn = 0, accel = 0, vy = 0, spin = 0;
    const speed = Math.hypot(a.vx, a.vz);
    if (prev) {
      const h = (a.at - prev.at) / 1000;
      if (h > 0.004 && h < 0.5) {
        const ps = Math.hypot(prev.vx, prev.vz);
        if (curve && speed > 2 && ps > 2) {
          turn = clamp(wrap(Math.atan2(a.vx, a.vz) - Math.atan2(prev.vx, prev.vz)) / h, -2.5, 2.5);
          accel = clamp((speed - ps) / h, -20, 14);
        }
        vy = clamp((a.y - prev.y) / h, -30, 30);
        spin = clamp(wrap(a.yaw - prev.yaw) / h, -4, 4);
      }
    }
    const te = Math.min(e, 0.25);                               // curvature is only trusted for a quarter second
    if (curve && speed > 0.01) {
      const hd = Math.atan2(a.vx, a.vz) + turn * te * 0.5;
      const sp = Math.max(0, speed + accel * te * 0.5);
      r.x = a.x + Math.sin(hd) * sp * e; r.z = a.z + Math.cos(hd) * sp * e;
      const hv = hd + turn * te * 0.5, sv = Math.max(0, speed + accel * te);
      r.vx = Math.sin(hv) * sv; r.vz = Math.cos(hv) * sv;
    } else { r.x = a.x + a.vx * e; r.z = a.z + a.vz * e; r.vx = a.vx; r.vz = a.vz; }
    r.y = a.y + vy * Math.min(e, 0.12);
    r.yaw = wrap(a.yaw + spin * te);
  }
}
