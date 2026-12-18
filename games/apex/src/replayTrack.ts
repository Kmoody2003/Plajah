// Replay recording + sampling, kept free of the DOM so it can be unit tested (tests/replayTrack.test.ts).
//
// Recording: the drive loop calls record() once per rendered frame, at whatever the frame time was (15-144 fps). Those raw frames
// are resampled onto a fixed 60 Hz grid, so playback never inherits the frame-rate hitches of the run it shows.
// Playback: position by time-weighted monotone cubic Hermite (C1, no overshoot), rotation by quaternion slerp, everything else linear.
// No extra filtering on top: the samples are already smooth, and a filter only makes the car lag its own road.
//
// The environment (weather, time of day, wind, road water) is recorded separately as keyframes about once a second
// (ReplayEnvTrack), with the first keyframe taken at the green light so a rewind restores the race's starting conditions.
import * as THREE from 'three';
import { REPLAY_FLAG_DISCONTINUITY, type ReplayOppSample, type ReplaySample } from './replayDirector';

export const REPLAY_HZ = 60;
const GRID_DT = 1 / REPLAY_HZ;

// Player frame layout (21 floats):
// 0:t, 1:x, 2:y, 3:z, 4:yaw, 5:pitch, 6:roll, 7:speed, 8:steerAngle,
// 9:brake, 10:wetNight, 11:latSpeed, 12:rpm, 13:gear, 14:hit, 15:flags, 16-19: wheel compression FL FR RL RR, 20: throttle,
// 21-24: tyre rolling speed FL FR RL RR (m/s; a frame recorded without it holds the car's speed), 25-28: brake rotor heat 0..1 (0 when not recorded)
export const STRIDE = 29;
// Opponent frame layout (14 floats per slot), NaN in slot 0 = no car in that slot this frame:
// 0:x, 1:y, 2:z, 3:yaw, 4:pitch, 5:roll, 6:speed, 7:steer, 8:brake, 9:wetNight, 10-13: wheel compression (NaN = not recorded)
export const OPP_STRIDE = 14;

const MAX_FRAMES = REPLAY_HZ * 60 * 15; // 15 minutes

export const DISCONTINUITY_JUMP_M = 12.0;
/** a raw step longer than this (a stall, a hidden tab) is not filled with made-up frames: the next raw frame is stored as it is */
const MAX_FILL_GAP_S = 0.25;

export type WheelComp = [number, number, number, number];

export interface ReplayRecordFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  brake: number;
  wetNight: number;
  latSpeed: number;
  throttle?: number;
  rpm?: number;
  gear?: number;
  hit?: number;
  flags?: number;
  /** the four wheels' suspension compression (m), FL FR RL RR, as the drive loop passes it to the car rig */
  wheelComp?: readonly number[];
  /** each tyre's rolling speed at the tread (m/s), FL FR RL RR; missing = rolling at the car's speed */
  wheelSpeed?: readonly number[];
  /** brake rotor heat 0..1, FL FR RL RR */
  brakeHeat?: readonly number[];
}

export interface ReplayOppRecord {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed?: number;
  steer?: number;
  brake?: number;
  wetNight?: number;
  wheelComp?: readonly number[];
}

export interface ReplayOppPose extends ReplayOppSample {
  /** the opponent slot (index into the opponents list at record time) */
  slot: number;
  pitch: number;
  roll: number;
  steer: number;
  brake: number;
  wetNight: number;
  wheelComp: WheelComp | null;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/**
 * Time-weighted monotone cubic Hermite (Fritsch-Carlson PCHIP) between p1 (t1) and p2 (t2), u in 0..1.
 * C1 across knots, and never overshoots the knots (no bounce over a crest, no surge in a straight).
 */
export function monotoneHermite(
  t0: number, p0: number,
  t1: number, p1: number,
  t2: number, p2: number,
  t3: number, p3: number,
  u: number,
): number {
  const h1 = t2 - t1;
  if (h1 <= 1e-6) return p1;
  const d1 = (p2 - p1) / h1;
  const h0 = t1 - t0;
  const h2 = t3 - t2;
  let m1 = d1;
  if (h0 > 1e-6) {
    const d0 = (p1 - p0) / h0;
    if (d0 * d1 > 0) {
      const w0 = 2 * h1 + h0;
      const w1 = h1 + 2 * h0;
      m1 = (w0 + w1) / (w0 / d0 + w1 / d1);
    } else m1 = 0;
  }
  let m2 = d1;
  if (h2 > 1e-6) {
    const d2 = (p3 - p2) / h2;
    if (d1 * d2 > 0) {
      const w1 = 2 * h2 + h1;
      const w2 = h2 + 2 * h1;
      m2 = (w1 + w2) / (w1 / d1 + w2 / d2);
    } else m2 = 0;
  }
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * h1 * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * h1 * m2;
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _ea = new THREE.Euler(0, 0, 0, 'YXZ');
/** slerp between two car poses given as YXZ Euler (pitch, yaw, roll); writes [pitch, yaw, roll] into out */
function slerpPose(pa: number, ya: number, ra: number, pb: number, yb: number, rb: number, u: number, out: number[]): void {
  _qa.setFromEuler(_ea.set(pa, ya, ra, 'YXZ'));
  _qb.setFromEuler(_ea.set(pb, yb, rb, 'YXZ'));
  _qa.slerp(_qb, u);
  _ea.setFromQuaternion(_qa, 'YXZ');
  // keep yaw on the recorded branch (the Euler extraction returns -PI..PI): the camera rigs use it unwrapped
  out[0] = _ea.x;
  out[1] = ya + (((_ea.y - ya + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  out[2] = _ea.z;
}
const _rot = [0, 0, 0];

export class ReplayTrack {
  data = new Float32Array(STRIDE * 4096);
  oppData = new Float32Array(0);
  oppCap = 0;
  n = 0;
  private gridDt = GRID_DT;
  private frameCap = 4096;
  private pendingDiscontinuity = false;
  // the last raw (unresampled) frame and its opponents, and the next 60 Hz grid time to fill
  private raw = new Float32Array(STRIDE);
  private rawOpp = new Float32Array(0);
  private hasRaw = false;
  private nextGridT = 0;
  private scratch = new Float32Array(STRIDE);
  private scratchOpp = new Float32Array(0);
  private vec = new Float32Array(STRIDE);
  private oppVec = new Float32Array(0);

  get startTime(): number { return this.n ? this.data[0] : 0; }
  get endTime(): number { return this.n ? this.data[(this.n - 1) * STRIDE] : 0; }
  get length(): number { return this.n > 1 ? Math.max(0, this.endTime - this.startTime) : 0; }

  markDiscontinuity(): void { this.pendingDiscontinuity = true; }

  clear(): void {
    this.gridDt = GRID_DT;
    this.n = 0;
    this.oppCap = 0;
    this.oppData = new Float32Array(0);
    this.rawOpp = new Float32Array(0);
    this.hasRaw = false;
    this.pendingDiscontinuity = false;
  }

  /** time of frame i (absolute, seconds of drive clock) */
  frameTime(i: number): number { return this.data[i * STRIDE]; }

  private growOpp(need: number): void {
    if (need <= this.oppCap) return;
    const old = this.oppCap;
    const next = new Float32Array(this.frameCap * need * OPP_STRIDE).fill(Number.NaN);
    for (let f = 0; f < this.n && old > 0; f++) next.set(this.oppData.subarray(f * old * OPP_STRIDE, (f + 1) * old * OPP_STRIDE), f * need * OPP_STRIDE);
    this.oppData = next;
    const rawNext = new Float32Array(need * OPP_STRIDE).fill(Number.NaN);
    rawNext.set(this.rawOpp.subarray(0, Math.min(this.rawOpp.length, rawNext.length)));
    this.rawOpp = rawNext;
    this.scratchOpp = new Float32Array(need * OPP_STRIDE);
    this.oppVec = new Float32Array(need * OPP_STRIDE);
    this.oppCap = need;
  }

  private ensureFrame(): void {
    if (this.n < this.frameCap) return;
    if (this.n >= MAX_FRAMES) {
      // Keep the green flag and finish together within the same memory budget.
      // Thin existing frames and future samples in sync, including every opponent.
      const width = this.oppCap * OPP_STRIDE;
      let keep = 0;
      for (let i = 0; i < this.n; i += 2) {
        this.data.copyWithin(keep * STRIDE, i * STRIDE, (i + 1) * STRIDE);
        if (width) this.oppData.copyWithin(keep * width, i * width, (i + 1) * width);
        keep++;
      }
      this.n = keep;
      this.gridDt *= 2;
      return;
    }
    const cap = this.frameCap * 2;
    const nd = new Float32Array(cap * STRIDE);
    nd.set(this.data);
    this.data = nd;
    if (this.oppCap > 0) {
      const no = new Float32Array(cap * this.oppCap * OPP_STRIDE).fill(Number.NaN);
      no.set(this.oppData);
      this.oppData = no;
    }
    this.frameCap = cap;
  }

  private push(v: Float32Array, ov: Float32Array): void {
    this.ensureFrame();
    this.data.set(v, this.n * STRIDE);
    if (this.oppCap > 0) this.oppData.set(ov.subarray(0, this.oppCap * OPP_STRIDE), this.n * this.oppCap * OPP_STRIDE);
    this.n++;
  }

  record(frame: ReplayRecordFrame, opps: readonly ReplayOppRecord[] = []): void {
    // reject non-monotonic timestamps (can happen after a race reset before clear)
    if (this.hasRaw && frame.t <= this.raw[0] + 1e-4) return;
    this.growOpp(opps.length);

    const v = this.vec;
    let flags = frame.flags ?? 0;
    if (this.pendingDiscontinuity) { flags |= REPLAY_FLAG_DISCONTINUITY; this.pendingDiscontinuity = false; }
    else if (this.hasRaw && Math.hypot(frame.x - this.raw[1], frame.z - this.raw[3]) > DISCONTINUITY_JUMP_M) flags |= REPLAY_FLAG_DISCONTINUITY;
    v[0] = frame.t; v[1] = frame.x; v[2] = frame.y; v[3] = frame.z;
    v[4] = frame.yaw; v[5] = frame.pitch; v[6] = frame.roll;
    v[7] = frame.speed; v[8] = frame.steerAngle; v[9] = frame.brake; v[10] = frame.wetNight; v[11] = frame.latSpeed;
    v[20] = frame.throttle ?? 0;
    v[12] = frame.rpm ?? 0; v[13] = frame.gear ?? 1; v[14] = frame.hit ?? 0; v[15] = flags;
    for (let k = 0; k < 4; k++) v[16 + k] = frame.wheelComp?.[k] ?? 0;
    for (let k = 0; k < 4; k++) { v[21 + k] = frame.wheelSpeed?.[k] ?? frame.speed; v[25 + k] = frame.brakeHeat?.[k] ?? 0; }

    const ov = this.oppVec;
    for (let i = 0; i < this.oppCap; i++) {
      const o = i * OPP_STRIDE, op = opps[i];
      if (!op) { ov.fill(Number.NaN, o, o + OPP_STRIDE); continue; }
      ov[o] = op.x; ov[o + 1] = op.y; ov[o + 2] = op.z; ov[o + 3] = op.yaw; ov[o + 4] = op.pitch; ov[o + 5] = op.roll;
      ov[o + 6] = op.speed ?? 0; ov[o + 7] = op.steer ?? 0; ov[o + 8] = op.brake ?? 0; ov[o + 9] = op.wetNight ?? 0;
      for (let k = 0; k < 4; k++) ov[o + 10 + k] = op.wheelComp ? (op.wheelComp[k] ?? 0) : Number.NaN;
    }

    if (!this.hasRaw || (flags & REPLAY_FLAG_DISCONTINUITY) !== 0 || frame.t - this.raw[0] > MAX_FILL_GAP_S) {
      // first frame, a teleport, or a stall: store the raw frame as it is and restart the grid from it
      this.push(v, ov);
      this.nextGridT = frame.t + this.gridDt;
    } else {
      const t0 = this.raw[0], span = frame.t - t0;
      while (this.nextGridT <= frame.t + 1e-6) {
        const u = (this.nextGridT - t0) / span;
        this.lerpFrame(this.raw, v, u, this.scratch);
        this.scratch[0] = this.nextGridT;
        this.lerpOpp(this.rawOpp, ov, u, this.scratchOpp);
        this.push(this.scratch, this.scratchOpp);
        this.nextGridT += this.gridDt;
      }
    }
    this.raw.set(v);
    this.rawOpp.set(ov.subarray(0, this.oppCap * OPP_STRIDE));
    this.hasRaw = true;
  }

  private lerpFrame(a: Float32Array, b: Float32Array, u: number, out: Float32Array): void {
    for (let k = 1; k < STRIDE; k++) out[k] = a[k] + (b[k] - a[k]) * u;
    out[4] = lerpAngle(a[4], b[4], u);
    out[13] = u < 0.5 ? a[13] : b[13];
    out[15] = u < 0.5 ? a[15] : b[15];
  }

  private lerpOpp(a: Float32Array, b: Float32Array, u: number, out: Float32Array): void {
    for (let i = 0; i < this.oppCap; i++) {
      const o = i * OPP_STRIDE;
      const fa = Number.isFinite(a[o]), fb = Number.isFinite(b[o]);
      if (!fa || !fb || Math.hypot(b[o] - a[o], b[o + 2] - a[o + 2]) > DISCONTINUITY_JUMP_M) {
        const src = fb && (!fa || u >= 0.5) ? b : a;
        for (let k = 0; k < OPP_STRIDE; k++) out[o + k] = src[o + k];
        continue;
      }
      for (let k = 0; k < OPP_STRIDE; k++) out[o + k] = a[o + k] + (b[o + k] - a[o + k]) * u;
      out[o + 3] = lerpAngle(a[o + 3], b[o + 3], u);
    }
  }

  /** frame bracket around relT (seconds from the first frame) */
  bracket(relT: number): { lo: number; hi: number; f: number } {
    const D = this.data, n = this.n;
    if (n < 2) return { lo: 0, hi: 0, f: 0 };
    const absT = this.startTime + Math.max(0, Math.min(this.length, relT));
    let lo = 0, hi = n - 1;
    while (lo < hi - 1) {
      const m = (lo + hi) >> 1;
      if (D[m * STRIDE] <= absT) lo = m;
      else hi = m;
    }
    const next = Math.min(n - 1, lo + 1);
    const span = D[next * STRIDE] - D[lo * STRIDE];
    const f = span > 1e-6 ? Math.min(1, Math.max(0, (absT - D[lo * STRIDE]) / span)) : 0;
    return { lo, hi: next, f };
  }

  private discPair(lo: number, hi: number): boolean {
    if (lo === hi) return false;
    const a = lo * STRIDE, b = hi * STRIDE;
    if ((this.data[b + 15] & REPLAY_FLAG_DISCONTINUITY) !== 0) return true;
    return Math.hypot(this.data[b + 1] - this.data[a + 1], this.data[b + 3] - this.data[a + 3]) > DISCONTINUITY_JUMP_M;
  }

  private frameSample(o: number, t: number): ReplaySample {
    const D = this.data;
    return {
      t, x: D[o + 1], y: D[o + 2], z: D[o + 3], yaw: D[o + 4], pitch: D[o + 5], roll: D[o + 6],
      speed: D[o + 7], steerAngle: D[o + 8], brake: D[o + 9], wetNight: D[o + 10], latSpeed: D[o + 11],
      throttle: D[o + 20], rpm: D[o + 12], gear: D[o + 13], hit: D[o + 14], flags: D[o + 15],
      wheelComp: [D[o + 16], D[o + 17], D[o + 18], D[o + 19]],
      wheelSpeed: [D[o + 21], D[o + 22], D[o + 23], D[o + 24]],
      brakeHeat: [D[o + 25], D[o + 26], D[o + 27], D[o + 28]],
    };
  }

  sampleAt(relT: number): ReplaySample {
    const D = this.data;
    const clamped = Math.max(0, Math.min(this.length, relT));
    if (this.n < 2) return this.frameSample(0, clamped);
    const { lo, hi, f } = this.bracket(clamped);
    const a = lo * STRIDE, b = hi * STRIDE;
    // never interpolate across a reset / water-respawn teleport
    if (this.discPair(lo, hi)) return this.frameSample(f < 0.5 ? a : b, clamped);
    const i0 = lo > 0 && !this.discPair(lo - 1, lo) ? lo - 1 : lo;
    const i3 = hi + 1 < this.n && !this.discPair(hi, hi + 1) ? hi + 1 : hi;
    const o0 = i0 * STRIDE, o3 = i3 * STRIDE;
    const t0 = D[o0], t1 = D[a], t2 = D[b], t3 = D[o3];
    const L = (k: number): number => D[a + k] + (D[b + k] - D[a + k]) * f;
    slerpPose(D[a + 5], D[a + 4], D[a + 6], D[b + 5], D[b + 4], D[b + 6], f, _rot);
    return {
      t: clamped,
      x: monotoneHermite(t0, D[o0 + 1], t1, D[a + 1], t2, D[b + 1], t3, D[o3 + 1], f),
      y: monotoneHermite(t0, D[o0 + 2], t1, D[a + 2], t2, D[b + 2], t3, D[o3 + 2], f),
      z: monotoneHermite(t0, D[o0 + 3], t1, D[a + 3], t2, D[b + 3], t3, D[o3 + 3], f),
      pitch: _rot[0], yaw: _rot[1], roll: _rot[2],
      speed: L(7), steerAngle: L(8), brake: L(9), wetNight: L(10), latSpeed: L(11), throttle: L(20), rpm: L(12),
      gear: Math.round(f < 0.5 ? D[a + 13] : D[b + 13]),
      hit: L(14),
      flags: f < 0.5 ? D[a + 15] : D[b + 15],
      wheelComp: [L(16), L(17), L(18), L(19)],
      wheelSpeed: [L(21), L(22), L(23), L(24)],
      brakeHeat: [L(25), L(26), L(27), L(28)],
    };
  }

  /** every opponent slot that has a car at relT, posed with the same Hermite + slerp as the player */
  sampleOpponents(relT: number): ReplayOppPose[] {
    const out: ReplayOppPose[] = [];
    if (this.oppCap <= 0 || this.n < 2) return out;
    const { lo, hi, f } = this.bracket(relT);
    const O = this.oppData, D = this.data, fs = this.oppCap * OPP_STRIDE;
    const t1 = D[lo * STRIDE], t2 = D[hi * STRIDE];
    for (let i = 0; i < this.oppCap; i++) {
      const oa = lo * fs + i * OPP_STRIDE, ob = hi * fs + i * OPP_STRIDE;
      const fa = Number.isFinite(O[oa]), fb = Number.isFinite(O[ob]);
      if (!fa && !fb) continue;
      const jump = (p: number, q: number): boolean => Math.hypot(O[q] - O[p], O[q + 2] - O[p + 2]) > DISCONTINUITY_JUMP_M;
      const snap = !fa || !fb || jump(oa, ob);
      if (snap) {
        const s = fb && (!fa || f >= 0.5) ? ob : oa;
        out.push(this.oppPose(i, s));
        continue;
      }
      // neighbours for the Hermite tangents: only when they hold the same car without a jump
      const op0 = lo > 0 ? (lo - 1) * fs + i * OPP_STRIDE : oa;
      const op3 = hi + 1 < this.n ? (hi + 1) * fs + i * OPP_STRIDE : ob;
      const ok0 = op0 !== oa && Number.isFinite(O[op0]) && !jump(op0, oa);
      const ok3 = op3 !== ob && Number.isFinite(O[op3]) && !jump(ob, op3);
      const p0 = ok0 ? op0 : oa, p3 = ok3 ? op3 : ob;
      const t0 = ok0 ? D[(lo - 1) * STRIDE] : t1, t3 = ok3 ? D[(hi + 1) * STRIDE] : t2;
      const H = (k: number): number => monotoneHermite(t0, O[p0 + k], t1, O[oa + k], t2, O[ob + k], t3, O[p3 + k], f);
      const L = (k: number): number => O[oa + k] + (O[ob + k] - O[oa + k]) * f;
      slerpPose(O[oa + 4], O[oa + 3], O[oa + 5], O[ob + 4], O[ob + 3], O[ob + 5], f, _rot);
      const hasComp = Number.isFinite(O[oa + 10]) && Number.isFinite(O[ob + 10]);
      out.push({
        slot: i, x: H(0), y: H(1), z: H(2), pitch: _rot[0], yaw: _rot[1], roll: _rot[2],
        speed: L(6), steer: L(7), brake: L(8), wetNight: L(9),
        wheelComp: hasComp ? [L(10), L(11), L(12), L(13)] : null,
      });
    }
    return out;
  }

  private oppPose(slot: number, o: number): ReplayOppPose {
    const O = this.oppData;
    return {
      slot, x: O[o], y: O[o + 1], z: O[o + 2], yaw: O[o + 3], pitch: O[o + 4], roll: O[o + 5],
      speed: O[o + 6], steer: O[o + 7], brake: O[o + 8], wetNight: O[o + 9],
      wheelComp: Number.isFinite(O[o + 10]) ? [O[o + 10], O[o + 11], O[o + 12], O[o + 13]] : null,
    };
  }
}

/**
 * Environment keyframes: a flat numeric vector per keyframe (the layout belongs to the caller), recorded at most once per `interval` s.
 * Sampling lerps between keyframes; `discrete` indices step (a weather name, a plan index), `wrap` indices lerp the short way round a period (the hour on a 24 h clock).
 */
export class ReplayEnvTrack {
  times: number[] = [];
  keys: Float32Array[] = [];
  private out: Float32Array | null = null;
  constructor(
    public interval = 1,
    private discrete: ReadonlySet<number> = new Set(),
    private wrap: ReadonlyMap<number, number> = new Map(),
  ) {}

  get size(): number { return this.times.length; }

  clear(): void { this.times = []; this.keys = []; }

  /** records a keyframe at absolute time t when the last one is `interval` old (or `force`) */
  record(t: number, capture: () => ArrayLike<number>, force = false): boolean {
    const last = this.times.length ? this.times[this.times.length - 1] : -Infinity;
    if (t <= last) return false;
    if (!force && t - last < this.interval) return false;
    this.times.push(t);
    this.keys.push(Float32Array.from(capture()));
    return true;
  }

  /** drops keyframes before t, keeping the last one at or before it (so the start of a rolled buffer still has its conditions) */
  trimBefore(t: number): void {
    let k = 0;
    while (k + 1 < this.times.length && this.times[k + 1] <= t) k++;
    if (k > 0) { this.times.splice(0, k); this.keys.splice(0, k); }
  }

  sampleAt(t: number): Float32Array | null {
    const n = this.times.length;
    if (!n) return null;
    const dim = this.keys[0].length;
    if (!this.out || this.out.length !== dim) this.out = new Float32Array(dim);
    const out = this.out;
    if (n === 1 || t <= this.times[0]) { out.set(this.keys[0]); return out; }
    if (t >= this.times[n - 1]) { out.set(this.keys[n - 1]); return out; }
    let lo = 0, hi = n - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (this.times[m] <= t) lo = m; else hi = m; }
    const a = this.keys[lo], b = this.keys[hi];
    const u = (t - this.times[lo]) / Math.max(1e-6, this.times[hi] - this.times[lo]);
    for (let k = 0; k < dim; k++) {
      if (this.discrete.has(k)) { out[k] = u < 1 ? a[k] : b[k]; continue; }
      const period = this.wrap.get(k);
      if (period) {
        let d = (b[k] - a[k]) % period;
        if (d > period / 2) d -= period; else if (d < -period / 2) d += period;
        out[k] = (((a[k] + d * u) % period) + period) % period;
      } else out[k] = a[k] + (b[k] - a[k]) * u;
    }
    return out;
  }
}
