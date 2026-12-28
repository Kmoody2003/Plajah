/**
 * faceRig.ts — the Plajah face rig: what a face is asked to do, and what the head then does.
 *
 * Three things live here, all plain numbers (no three.js):
 *
 *  1. FACS. The muscles' action units, each as a mix of the rig's channels, so an expression can be written the way
 *     an animator or a study writes it ("AU6 + AU12") as well as channel by channel.
 *  2. The rig's rules (`rigPose`). Channels are not independent on a real face: the upper lids ride the eyes when
 *     they look down or up, a closed lid cannot also be wide, a smile and a frown pull the same corner, lips cannot
 *     press shut while the jaw hangs open. Every driver (an expression chip, a performance, later a camera) goes
 *     through the same rules, so the face stays a face whatever asks.
 *  3. Performances. A person's expression clip, solved against THEIR head (`solveExpressionTrack`): for every frame
 *     the head's pose and the channel weights whose landmark movement best explains what the 2D tracks did, measured
 *     from the clip's own neutral so a difference between the clip and the fitted head is not read as expression.
 *     What the channels cannot explain is reported in millimetres: that remainder is what corrective shapes are for.
 */

import { applyComboCorrectives } from './rigCorrectives';

// ── 1. FACS ─────────────────────────────────────────────────────────────────────────────────────────────────

const both = (name: string, v = 1): Record<string, number> => ({ [`${name}Left`]: v, [`${name}Right`]: v });

/** Action units → rig channels (the channels the kit head carries; a unit with no channel yet is left out). */
export const FACS: Record<string, Record<string, number>> = {
  AU1: { browInnerUp: 1 },                                   // inner brow raiser
  AU2: both('browOuterUp'),                                  // outer brow raiser
  AU4: both('browDown'),                                     // brow lowerer
  AU5: both('eyeWide'),                                      // upper lid raiser
  AU6: both('cheekSquint'),                                  // cheek raiser
  AU7: both('eyeSquint'),                                    // lid tightener
  AU9: both('noseSneer'),                                    // nose wrinkler
  AU10: both('mouthUpperUp'),                                // upper lip raiser
  AU12: both('mouthSmile'),                                  // lip corner puller
  AU14: both('mouthDimple'),                                 // dimpler
  AU15: both('mouthFrown'),                                  // lip corner depressor
  AU16: both('mouthLowerDown'),                              // lower lip depressor
  AU17: { mouthShrugLower: 1 },                              // chin raiser
  AU18: { mouthPucker: 1 },                                  // lip pucker
  AU20: both('mouthStretch'),                                // lip stretcher
  AU22: { mouthFunnel: 1 },                                  // lip funneler
  AU23: { mouthRollUpper: 0.4, mouthRollLower: 0.4, ...both('mouthPress', 0.4) },   // lip tightener
  AU24: both('mouthPress'),                                  // lip pressor
  AU25: { ...both('mouthLowerDown', 0.35), ...both('mouthUpperUp', 0.2) },          // lips part
  AU26: { jawOpen: 0.45 },                                   // jaw drop
  AU27: { jawOpen: 1 },                                      // mouth stretch
  AU28: { mouthRollUpper: 1, mouthRollLower: 1 },            // lip suck
  AU43: both('eyeBlink'),                                    // eyes closed
  AU46L: { eyeBlinkLeft: 1 }, AU46R: { eyeBlinkRight: 1 },   // wink
};

/** Channel weights for a set of action units at intensities 0…1, e.g. { AU6: 0.8, AU12: 1 }. */
export function fromFacs(units: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [au, k] of Object.entries(units)) for (const [ch, v] of Object.entries(FACS[au] ?? {})) out[ch] = Math.min(1, (out[ch] ?? 0) + v * k);
  return out;
}

/** The emotions as the studies describe them, in action units. */
export const EMOTIONS: Record<string, Record<string, number>> = {
  joy: { AU6: 0.8, AU12: 1, AU25: 0.5 },
  sadness: { AU1: 0.9, AU4: 0.4, AU15: 0.8, AU17: 0.4 },
  surprise: { AU1: 1, AU2: 0.9, AU5: 0.9, AU26: 0.8 },
  fear: { AU1: 1, AU2: 0.6, AU4: 0.6, AU5: 1, AU20: 0.8, AU26: 0.5 },
  anger: { AU4: 1, AU5: 0.4, AU7: 0.7, AU23: 0.8, AU9: 0.3 },
  disgust: { AU9: 1, AU10: 0.7, AU15: 0.3, AU17: 0.5, AU7: 0.4 },
  contempt: { AU14: 0.9, AU12: 0.15 },
};

// ── 2. the rig's rules ──────────────────────────────────────────────────────────────────────────────────────

export interface Gaze { yaw: number; pitch: number }          // radians; yaw + = to the person's left, pitch + = up
export const GAZE_LIMIT = { yaw: 0.6, up: 0.4, down: 0.5 };

const c01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * What the head does for what was asked. `want` is not changed; the answer is written into `out` (cleared first).
 * The gaze is clamped to what an eye can do and returned.
 */
export function rigPose(want: Record<string, number>, gaze: Gaze, out: Record<string, number>): Gaze {
  for (const k of Object.keys(out)) delete out[k];
  for (const [k, v] of Object.entries(want)) if (v > 0.001) out[k] = c01(v);
  const g = { yaw: Math.max(-GAZE_LIMIT.yaw, Math.min(GAZE_LIMIT.yaw, gaze.yaw)), pitch: Math.max(-GAZE_LIMIT.down, Math.min(GAZE_LIMIT.up, gaze.pitch)) };
  // the lids ride the eyes: looking down the upper lid comes with them, looking up it lifts and the brows follow a little
  const down = c01(-g.pitch / GAZE_LIMIT.down), up = c01(g.pitch / GAZE_LIMIT.up);
  for (const s of ['Left', 'Right']) {
    let blink = c01((out[`eyeBlink${s}`] ?? 0) + down * 0.42);
    const squint = out[`eyeSquint${s}`] ?? 0;
    // a lid that is closing cannot be held wide, and a tightened lid has less far to close
    const wide = c01((out[`eyeWide${s}`] ?? 0) + up * 0.45) * (1 - blink);
    const sq = squint * (1 - 0.6 * blink);
    set(out, `eyeBlink${s}`, blink); set(out, `eyeWide${s}`, wide); set(out, `eyeSquint${s}`, sq);
    if (up > 0) set(out, `browOuterUp${s}`, c01((out[`browOuterUp${s}`] ?? 0) + up * 0.15));
    // a genuine Duchenne smile lifts the cheek into the lower lid and softens the outer orbicularis into a natural squint
    const smile = out[`mouthSmile${s}`] ?? 0;
    if (smile > 0.35) {
      const duchenne = (smile - 0.35) / 0.65;
      set(out, `cheekSquint${s}`, Math.max(out[`cheekSquint${s}`] ?? 0, duchenne * 0.62));
      set(out, `eyeSquint${s}`, Math.max(out[`eyeSquint${s}`] ?? 0, duchenne * 0.24 * (1 - blink)));
    }
    // subtle horizontal gaze socket coupling so lateral glances pull the lid corners slightly
    if (Math.abs(g.yaw) > 0.08) {
      const lookMag = c01((Math.abs(g.yaw) - 0.08) / (GAZE_LIMIT.yaw - 0.08)) * 0.16 * (1 - blink);
      const lookingLeft = g.yaw > 0;
      const key = (s === 'Left') === lookingLeft ? `eyeLookOut${s}` : `eyeLookIn${s}`;
      set(out, key, Math.max(out[key] ?? 0, lookMag));
    }
    // one corner, two muscles: the stronger wins by the difference
    const frown = out[`mouthFrown${s}`] ?? 0;
    if (smile > 0 && frown > 0) { set(out, `mouthSmile${s}`, Math.max(0, smile - frown)); set(out, `mouthFrown${s}`, Math.max(0, frown - smile)); }
    // lips cannot press together across an open jaw
    const jaw = out.jawOpen ?? 0;
    if (jaw > 0.15 && out[`mouthPress${s}`]) set(out, `mouthPress${s}`, out[`mouthPress${s}`] * c01(1 - (jaw - 0.15) * 2.5));
  }
  // brows: raised and lowered at once is the worried brow — keep both, but neither at full
  for (const s of ['Left', 'Right']) {
    const dn = out[`browDown${s}`] ?? 0, upb = out[`browOuterUp${s}`] ?? 0;
    if (dn > 0 && upb > 0) { set(out, `browDown${s}`, dn * (1 - 0.5 * upb)); set(out, `browOuterUp${s}`, upb * (1 - 0.5 * dn)); }
  }
  // the lips stay sealed over a part-open jaw only as far as the jaw is open
  if (out.mouthClose) set(out, 'mouthClose', Math.min(out.mouthClose, out.jawOpen ?? 0));
  // the kit's funnel bares both rows of teeth; a spoken O is a small round hole: mostly pucker, a little funnel
  if (out.mouthFunnel) { const f = out.mouthFunnel; set(out, 'mouthPucker', Math.max(out.mouthPucker ?? 0, Math.min(1, f * 1.25))); set(out, 'mouthFunnel', f * 0.35); }
  // a pucker and a wide smile fight: the pucker narrows what the corners can do
  const pucker = out.mouthPucker ?? 0;
  if (pucker > 0) for (const s of ['Left', 'Right']) for (const ch of ['mouthSmile', 'mouthStretch', 'mouthDimple']) if (out[ch + s]) set(out, ch + s, out[ch + s] * (1 - 0.7 * pucker));
  // Couple the upper lip to the nose and support open smiles with the lower lip.
  // Preserve stronger authored channels and keep the two sides independent.
  for (const side of ['Left','Right']) {
    const sneer = out['noseSneer'+side] ?? 0;
    const smile = out['mouthSmile'+side] ?? 0;
    const open = c01((out.jawOpen ?? 0)-(out.mouthClose ?? 0));
    const lift = sneer * (0.19 + 0.12 * smile) * (1-pucker);
    const lower = smile * open * (1-pucker) * 0.22;
    if (lift>0.001) set(out,'mouthUpperUp'+side,Math.max(out['mouthUpperUp'+side] ?? 0,lift));
    if (lower>0.001) set(out,'mouthLowerDown'+side,Math.max(out['mouthLowerDown'+side] ?? 0,lower));
  }
  // apply non-linear anatomical combo correctives (smile×jaw, funnel×jaw, blink×down-gaze, concerned brow)
  applyComboCorrectives(out, g.pitch);
  return g;
}
function set(o: Record<string, number>, k: string, v: number): void { if (v > 0.001) o[k] = v; else delete o[k]; }

// ── 3. performances ─────────────────────────────────────────────────────────────────────────────────────────

/** A solved clip as it is stored: weights 0…255, head turn in quarter degrees, gaze in half degrees (base64). */
export interface Performance { look?: string; clip?: string; fps: number; n: number; channels: string[]; w: string; head: string; gaze: string; residualMm?: number; explained?: number }
export interface PerformanceData { fps: number; n: number; channels: string[]; w: Uint8Array; head: Int8Array; gaze: Int8Array }
export interface FaceSample { channels: Record<string, number>; head: [number, number, number]; gaze: Gaze }

// Node's Buffer where there is no atob/btoa (tools); read off globalThis so a browser-only build types without @types/node
const NodeBuffer = (globalThis as unknown as { Buffer?: { from(a: unknown, enc?: string): Uint8Array & { toString(enc: string): string } } }).Buffer;
const b64 = (s: string): Uint8Array => {
  if (typeof atob === 'function') { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  return Uint8Array.from(NodeBuffer!.from(s, 'base64'));
};
const toB64 = (u: Uint8Array): string => (typeof btoa === 'function' && !NodeBuffer ? btoa(String.fromCharCode(...u)) : NodeBuffer!.from(u).toString('base64'));

export function decodePerformance(p: Performance): PerformanceData {
  const head = b64(p.head), gaze = b64(p.gaze);
  return { fps: p.fps, n: p.n, channels: p.channels, w: b64(p.w), head: new Int8Array(head.buffer, head.byteOffset, head.length), gaze: new Int8Array(gaze.buffer, gaze.byteOffset, gaze.length) };
}

export function encodePerformance(fps: number, channels: string[], w: Float32Array[], head: number[][], gaze: number[][], extra: Partial<Performance> = {}): Performance {
  const n = w.length, K = channels.length, W = new Uint8Array(n * K), H = new Int8Array(n * 3), G = new Int8Array(n * 2), deg = 180 / Math.PI;
  const q = (x: number) => Math.max(-127, Math.min(127, Math.round(x)));
  for (let f = 0; f < n; f++) {
    for (let k = 0; k < K; k++) W[f * K + k] = Math.round(c01(w[f][k]) * 255);
    for (let c = 0; c < 3; c++) H[f * 3 + c] = q(head[f][c] * deg * 4);
    for (let c = 0; c < 2; c++) G[f * 2 + c] = q(gaze[f][c] * deg * 2);
  }
  return { ...extra, fps, n, channels, w: toB64(W), head: toB64(new Uint8Array(H.buffer)), gaze: toB64(new Uint8Array(G.buffer)) };
}

/** The face at `t` seconds (between frames: a straight blend). `loop` wraps; otherwise the last frame holds. */
export function samplePerformance(p: PerformanceData, t: number, out: FaceSample, loop = true): FaceSample {
  const K = p.channels.length, len = p.n / p.fps;
  let x = loop ? ((t % len) + len) % len * p.fps : Math.max(0, Math.min(p.n - 1, t * p.fps));
  if (x > p.n - 1) x = p.n - 1;
  const a = Math.floor(x), b = Math.min(p.n - 1, a + 1), u = x - a, rad = Math.PI / 180;
  for (let k = 0; k < K; k++) { const v = (p.w[a * K + k] * (1 - u) + p.w[b * K + k] * u) / 255; if (v > 0.004) out.channels[p.channels[k]] = v; else delete out.channels[p.channels[k]]; }
  for (let c = 0; c < 3; c++) out.head[c] = (p.head[a * 3 + c] * (1 - u) + p.head[b * 3 + c] * u) * rad / 4;
  out.gaze.yaw = (p.gaze[a * 2] * (1 - u) + p.gaze[b * 2] * u) * rad / 2;
  out.gaze.pitch = (p.gaze[a * 2 + 1] * (1 - u) + p.gaze[b * 2 + 1] * u) * rad / 2;
  return out;
}

// ── the solver ──────────────────────────────────────────────────────────────────────────────────────────────

type M3 = number[][];

export interface ExpressionBasis {
  /** P points on the look's own head at rest (head space, metres: x to the person's left, y up, z out of the face) */
  rest: Float32Array;
  /** per channel, how each of the P points moves at weight 1 */
  channels: string[];
  deltas: Float32Array[];
  /** the points the head's pose is read from (they do not move with expression: nose bridge, eye corners, temples) */
  stable: number[];
  /** how much each point counts in the expression solve (0 leaves it out) */
  weight: Float32Array;
}

/** A scaled-orthographic view of the head: screen = s · (first two rows of R) · X + t. Screen y is UP. */
export interface Pose2D { s: number; R: M3; t: [number, number] }

/** Best pose of `rest` onto the screen points `xy` (P × 2), from the points in `idx`. */
export function fitPose2D(rest: ArrayLike<number>, xy: ArrayLike<number>, idx: number[]): Pose2D {
  // affine first: each screen axis is a plane through the points (4 unknowns), then the nearest turn-and-scale
  const n = idx.length, cX = [0, 0, 0], cx = [0, 0];
  for (const i of idx) { for (let c = 0; c < 3; c++) cX[c] += rest[i * 3 + c] / n; for (let c = 0; c < 2; c++) cx[c] += xy[i * 2 + c] / n; }
  const A: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [[0, 0, 0], [0, 0, 0]];
  for (const i of idx) {
    const X = [rest[i * 3] - cX[0], rest[i * 3 + 1] - cX[1], rest[i * 3 + 2] - cX[2]];
    for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) A[a][b] += X[a] * X[b]; for (let r = 0; r < 2; r++) B[r][a] += X[a] * (xy[i * 2 + r] - cx[r]); }
  }
  const tr = A[0][0] + A[1][1] + A[2][2]; for (let a = 0; a < 3; a++) A[a][a] += tr * 1e-6;
  const inv = inv3(A), rows = B.map((b) => [0, 1, 2].map((a) => inv[a][0] * b[0] + inv[a][1] * b[1] + inv[a][2] * b[2]));
  const len = (v: number[]) => Math.hypot(v[0], v[1], v[2]), nrm = (v: number[]) => { const l = len(v) || 1; return v.map((x) => x / l); };
  const a = nrm(rows[0]), b = nrm(rows[1]);
  const m = nrm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), d = nrm([a[0] - b[0], a[1] - b[1], a[2] - b[2]]), h = Math.SQRT1_2;
  const r0 = [0, 1, 2].map((c) => (m[c] + d[c]) * h), r1 = [0, 1, 2].map((c) => (m[c] - d[c]) * h);
  const r2 = [r0[1] * r1[2] - r0[2] * r1[1], r0[2] * r1[0] - r0[0] * r1[2], r0[0] * r1[1] - r0[1] * r1[0]];
  const R = [r0, r1, r2];
  let num = 0, den = 0;
  for (const i of idx) {
    const X = [rest[i * 3] - cX[0], rest[i * 3 + 1] - cX[1], rest[i * 3 + 2] - cX[2]];
    for (let r = 0; r < 2; r++) { const p = R[r][0] * X[0] + R[r][1] * X[1] + R[r][2] * X[2]; num += p * (xy[i * 2 + r] - cx[r]); den += p * p; }
  }
  const s = num / (den || 1);
  return { s, R, t: [cx[0] - s * (R[0][0] * cX[0] + R[0][1] * cX[1] + R[0][2] * cX[2]), cx[1] - s * (R[1][0] * cX[0] + R[1][1] * cX[1] + R[1][2] * cX[2])] };
}

function inv3(m: M3): M3 {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1e-30;
  return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
}

/** Turn of `R` away from `R0` as yaw, pitch, roll (radians; the order a head bone takes them: Y, then X, then Z;
 *  pitch + is a nod down, as a rotation about +x is). */
export function headAngles(R: M3, R0: M3): [number, number, number] {
  const r = (i: number, j: number) => R[i][0] * R0[j][0] + R[i][1] * R0[j][1] + R[i][2] * R0[j][2];     // R · R0ᵀ… rows are camera axes
  // rows of R are the camera's axes in head space, so the head's turn as the camera sees it is Rrel = R · R0ᵀ
  return [Math.atan2(r(0, 2), r(2, 2)), -Math.asin(Math.max(-1, Math.min(1, r(1, 2)))), Math.atan2(r(1, 0), r(1, 1))];
}

export interface TrackOptions {
  /** frames that are the neutral face (default: the first 6) */
  neutral?: number[];
  /** a channel only comes on for movement the tracks really show: this much along the channel's own direction is
   *  taken as tracking noise (metres, default 5e-4), whatever the size of the channel's shape */
  sparse?: number;
  /** keeps a frame near the one before (default 0.6 of the data's own pull) */
  smooth?: number;
  /** landmark ids (rows of the basis) of each iris centre and its eye's two corners: [iris, cornerA, cornerB] × 2 */
  eyes?: Array<[number, number, number]>;
  /** channels left out of this solve (1 = off), by index into the basis' channels */
  off?: ArrayLike<number>;
  /** also return every frame's point movement from neutral (for learning correctives) */
  keep?: boolean;
}

export interface TrackResult {
  w: Float32Array[];
  head: Array<[number, number, number]>;
  gaze: Array<[number, number]>;
  /** per frame: how far the points moved from neutral, and how far they still are from the solved face (mm, rms) */
  movedMm: Float32Array;
  residualMm: Float32Array;
  poses: Pose2D[];
  /** per point, over the whole clip: how far it moved from neutral and how far the solved face left it (mm, rms) */
  pointMovedMm: Float32Array;
  pointResidualMm: Float32Array;
  /** with `keep`: per frame, P × 2 metres on that frame's screen, measured from the neutral face */
  moved?: Float32Array[];
}

/**
 * Solve a clip. `frames`: per frame P × 2 screen points (pixels, y UP), the same P points as the basis.
 */
export function solveExpressionTrack(basis: ExpressionBasis, frames: ArrayLike<number>[], opts: TrackOptions = {}): TrackResult {
  const P = basis.rest.length / 3, K = basis.channels.length, F = frames.length;
  const neutral = opts.neutral ?? [0, 1, 2, 3, 4, 5].filter((f) => f < F);
  // each frame: pose from the stable points, then where every point is in head-sized units on that frame's screen,
  // measured from where the rest head would be seen
  const poses: Pose2D[] = [], e: Float32Array[] = [];
  for (let f = 0; f < F; f++) {
    const p = fitPose2D(basis.rest, frames[f], basis.stable), ef = new Float32Array(P * 2);
    for (let i = 0; i < P; i++) for (let r = 0; r < 2; r++)
      ef[i * 2 + r] = (frames[f][i * 2 + r] - p.t[r]) / p.s - (p.R[r][0] * basis.rest[i * 3] + p.R[r][1] * basis.rest[i * 3 + 1] + p.R[r][2] * basis.rest[i * 3 + 2]);
    poses.push(p); e.push(ef);
  }
  const e0 = new Float32Array(P * 2);
  for (const f of neutral) for (let i = 0; i < P * 2; i++) e0[i] += e[f][i] / neutral.length;
  const R0 = poses[neutral[0]].R;
  let wsum = 0; for (let i = 0; i < P; i++) wsum += basis.weight[i];
  const sparse = opts.sparse ?? 5e-4, out: TrackResult = { w: [], head: [], gaze: [], movedMm: new Float32Array(F), residualMm: new Float32Array(F), poses, pointMovedMm: new Float32Array(P), pointResidualMm: new Float32Array(P) };
  const AtA = new Float64Array(K * K), Atb = new Float64Array(K), prev = new Float64Array(K), w = new Float64Array(K), proj = new Float32Array(K * P * 2), b = new Float32Array(P * 2);
  // gaze at neutral
  const eyeOff = (f: number, eye: [number, number, number]): [number, number] => {
    const p = poses[f], x = frames[f];
    return [0, 1].map((r) => (x[eye[0] * 2 + r] - (x[eye[1] * 2 + r] + x[eye[2] * 2 + r]) / 2) / p.s) as [number, number];
  };
  const eyes = opts.eyes ?? [], g0 = eyes.map((eye) => { const m: [number, number] = [0, 0]; for (const f of neutral) { const o = eyeOff(f, eye); m[0] += o[0] / neutral.length; m[1] += o[1] / neutral.length; } return m; });
  for (let f = 0; f < F; f++) {
    const p = poses[f];
    for (let k = 0; k < K; k++) { const d = basis.deltas[k]; for (let i = 0; i < P; i++) for (let r = 0; r < 2; r++) proj[(k * P + i) * 2 + r] = p.R[r][0] * d[i * 3] + p.R[r][1] * d[i * 3 + 1] + p.R[r][2] * d[i * 3 + 2]; }
    let moved = 0;
    for (let i = 0; i < P; i++) { if (!basis.weight[i]) continue; for (let r = 0; r < 2; r++) { b[i * 2 + r] = e[f][i * 2 + r] - e0[i * 2 + r]; moved += basis.weight[i] * b[i * 2 + r] ** 2; } }
    if (opts.keep) (out.moved ??= []).push(Float32Array.from(b));
    AtA.fill(0); Atb.fill(0);
    for (let k = 0; k < K; k++) {
      for (let i = 0; i < P; i++) { const wi = basis.weight[i]; if (!wi) continue; for (let r = 0; r < 2; r++) Atb[k] += wi * proj[(k * P + i) * 2 + r] * b[i * 2 + r]; }
      for (let j = k; j < K; j++) {
        let s = 0;
        for (let i = 0; i < P; i++) { const wi = basis.weight[i]; if (!wi) continue; s += wi * (proj[(k * P + i) * 2] * proj[(j * P + i) * 2] + proj[(k * P + i) * 2 + 1] * proj[(j * P + i) * 2 + 1]); }
        AtA[k * K + j] = s; AtA[j * K + k] = s;
      }
    }
    // each weight in turn, held to 0…1 (the others fixed), until they settle
    const mu = f ? (opts.smooth ?? 0.6) : 0;
    w.set(prev);
    for (let sweep = 0; sweep < 60; sweep++) {
      let change = 0;
      for (let k = 0; k < K; k++) {
        const diag = AtA[k * K + k]; if (diag < 1e-14 || opts.off?.[k]) { w[k] = 0; continue; }
        let s = Atb[k] - sparse * Math.sqrt(diag); for (let j = 0; j < K; j++) if (j !== k) s -= AtA[k * K + j] * w[j];
        const v = c01((s + mu * diag * prev[k]) / (diag * (1 + mu)));
        change = Math.max(change, Math.abs(v - w[k])); w[k] = v;
      }
      if (change < 1e-4) break;
    }
    prev.set(w);
    let res = 0;
    for (let i = 0; i < P; i++) { const wi = basis.weight[i]; if (!wi) continue; for (let r = 0; r < 2; r++) { let m = 0; for (let k = 0; k < K; k++) if (w[k]) m += w[k] * proj[(k * P + i) * 2 + r]; res += wi * (b[i * 2 + r] - m) ** 2; out.pointResidualMm[i] += (b[i * 2 + r] - m) ** 2; out.pointMovedMm[i] += b[i * 2 + r] ** 2; } }
    out.w.push(Float32Array.from(w)); out.head.push(headAngles(p.R, R0));
    out.movedMm[f] = Math.sqrt(moved / wsum) * 1000; out.residualMm[f] = Math.sqrt(res / wsum) * 1000;
    // the eyes: how far each iris has slid between its corners, as a turn of a 12 mm eyeball
    let gy = 0, gp = 0;
    eyes.forEach((eye, k) => { const o = eyeOff(f, eye); gy += Math.asin(Math.max(-1, Math.min(1, (o[0] - g0[k][0]) / 0.012))) / eyes.length; gp += Math.asin(Math.max(-1, Math.min(1, (o[1] - g0[k][1]) / 0.012))) / eyes.length; });
    out.gaze.push([gy, gp]);
  }
  for (let i = 0; i < P; i++) { out.pointMovedMm[i] = Math.sqrt(out.pointMovedMm[i] / F) * 1000; out.pointResidualMm[i] = Math.sqrt(out.pointResidualMm[i] / F) * 1000; }
  return out;
}

/** Take the frame-to-frame jitter out of a solved track (a short weighted mean each way; blinks stay sharp enough). */
export function smoothTrack<T extends ArrayLike<number>>(rows: T[], taps = [0.2, 0.6, 0.2]): Float32Array[] {
  const h = (taps.length - 1) / 2, n = rows.length;
  return rows.map((row, f) => Float32Array.from(row as ArrayLike<number>, (_, k) => { let s = 0; for (let j = 0; j < taps.length; j++) s += taps[j] * rows[Math.max(0, Math.min(n - 1, f + j - h))][k]; return s; }));
}

// ── 4. coarticulated MetaHuman speech visemes (shared across Avatar Lab, Apex Anchor, and NPCs) ─────────────

export interface SpeechVisemeOpts {
  /** Base conversational smile / warmth blended gently underneath articulation (0..0.45). */
  baseSmile?: number;
  /** Conversational engagement / speaking energy (0..1) that drives brow prosody accents. */
  energy?: number;
  /** Optional explicit phoneme/viseme phase seed so multiple speakers don't sync identically. */
  seed?: number;
}

/**
 * Synthesize coarticulated ARKit facial speech channels from real-time vocal loudness (`level` 0..1) and
 * time (`t` seconds). Produces natural bilabial closures (M/B/P on soft attack valleys), rounded vowels
 * (O/U funnel + pucker), spread vowels (E/I stretch), open vowels (A/Ah jaw + lip part), labiodental
 * consonant cues (F/V roll), and subtle prosodic brow lifts on stressed peaks.
 * Writes directly into `out` (returns `out`). Pure math — works identically in Node, WebGL, and WebGPU.
 */
export function driveSpeechVisemes(
  t: number,
  level: number,
  opts: SpeechVisemeOpts = {},
  out: Record<string, number> = {},
): Record<string, number> {
  const lvl = c01(level);
  const energy = c01(opts.energy ?? (lvl > 0.04 ? Math.min(1, lvl * 1.4) : 0));
  const ph = t + (opts.seed ?? 0);
  const baseSmile = c01(opts.baseSmile ?? 0);

  if (lvl < 0.015 && energy < 0.015) {
    if (baseSmile > 0.001) {
      out.mouthSmileLeft = Math.max(out.mouthSmileLeft ?? 0, baseSmile);
      out.mouthSmileRight = Math.max(out.mouthSmileRight ?? 0, baseSmile);
    }
    return out;
  }

  // Multi-harmonic syllable envelope (4–7 Hz conversational English cadence) cleanly separates vowels & consonants
  const syl = 0.5 + 0.5 * Math.sin(ph * 11.4 + Math.sin(ph * 3.1) * 1.3);
  const vowelSel = Math.sin(ph * 4.7 + Math.cos(ph * 1.9) * 0.9);       // -1 (rounded O/U) .. 0 (open A) .. +1 (spread E/I)
  const fric = Math.max(0, Math.sin(ph * 16.3 + 0.7)) * Math.max(0, 1 - lvl * 1.35);

  // Bilabial closure dips (M/B/P): brief lip press when voice energy is active during a syllable dip
  const bilabial = energy * c01((0.28 - lvl) / 0.24) * smoothstep01(0.18, 0.72, 1 - syl);
  const open = c01(lvl * (0.68 + 0.42 * syl) * (1 - bilabial * 0.85));

  const roundW = c01(-vowelSel) * open;
  const spreadW = c01(vowelSel) * open;
  const wideOpenW = c01(1 - Math.abs(vowelSel)) * open;

  const mergeMax = (k: string, v: number) => {
    const cv = c01(v);
    if (cv > 0.002) out[k] = Math.max(out[k] ?? 0, cv);
  };

  // Jaw & lip opening
  mergeMax('jawOpen', 0.02 * energy + open * 0.44 + wideOpenW * 0.14);
  mergeMax('mouthClose', bilabial * 0.42);
  mergeMax('mouthPressLeft', bilabial * 0.45);
  mergeMax('mouthPressRight', bilabial * 0.45);
  mergeMax('mouthRollUpper', bilabial * 0.18);
  mergeMax('mouthRollLower', bilabial * 0.22 + fric * 0.26 * energy);

  // Rounded vowels (O / U / W)
  mergeMax('mouthFunnel', roundW * 0.42 + open * 0.08);
  mergeMax('mouthPucker', roundW * 0.34);

  // Spread & open vowels (E / I / A) — slight natural upper-lip reveal of upper incisors
  const smile = baseSmile + 0.07 * energy + spreadW * 0.18;
  mergeMax('mouthSmileLeft', smile);
  mergeMax('mouthSmileRight', smile);
  mergeMax('mouthStretchLeft', spreadW * 0.24 + open * 0.05);
  mergeMax('mouthStretchRight', spreadW * 0.24 + open * 0.05);
  mergeMax('mouthUpperUpLeft', 0.06 * energy + open * 0.24 + fric * 0.14);
  mergeMax('mouthUpperUpRight', 0.06 * energy + open * 0.24 + fric * 0.14);
  mergeMax('mouthLowerDownLeft', wideOpenW * 0.26 + open * 0.08);
  mergeMax('mouthLowerDownRight', wideOpenW * 0.26 + open * 0.08);
  mergeMax('mouthDimpleLeft', (bilabial * 0.16 + fric * 0.12) * energy);
  mergeMax('mouthDimpleRight', (bilabial * 0.16 + fric * 0.12) * energy);

  // Subtle stressed-syllable brow & nostril prosody accents (gives genuine human expressiveness!)
  const stress = c01((lvl - 0.42) / 0.50);
  const phraseWave = 0.5 + 0.5 * Math.sin(ph * 1.85 + 0.4);
  mergeMax('browInnerUp', 0.05 * energy + stress * 0.24);
  mergeMax('browOuterUpLeft', (0.08 * energy + stress * 0.18) * phraseWave);
  mergeMax('browOuterUpRight', (0.08 * energy + stress * 0.18) * phraseWave);
  mergeMax('cheekSquintLeft', smile * 0.38);
  mergeMax('cheekSquintRight', smile * 0.38);

  return out;
}

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = c01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}

// ── 5. Real Spectral Formant Audio-to-Viseme Lip-Sync (Goertzel 4-band formant analyzer) ───────────────────

export interface FormantFrame {
  /** Overall voiced/speech RMS envelope (0..1). */
  level: number;
  /** F1 open-vowel energy (550–1150 Hz: AH / AA / AW). */
  open: number;
  /** Low-F1/F2 rounded-vowel energy (200–520 Hz: OO / OH / U). */
  round: number;
  /** High-F2 spread-vowel energy (1500–2700 Hz: EE / IH / AE). */
  spread: number;
  /** High-frequency unvoiced sibilant/fricative energy (3600–7200 Hz: S / SH / F / V / TH). */
  fric: number;
}

export interface FormantTrack {
  fps: number;
  frames: number;
  level: Float32Array;
  open: Float32Array;
  round: Float32Array;
  spread: Float32Array;
  fric: Float32Array;
}

/** Goertzel single-frequency spectral magnitude squared of a windowed audio slice. */
function goertzelPower(x: Float64Array, len: number, freqHz: number, sampleRate: number): number {
  const k = Math.max(1, Math.round((len * freqHz) / sampleRate));
  const coeff = 2 * Math.cos((2 * Math.PI * k) / len);
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < len; i++) { s0 = x[i] + coeff * s1 - s2; s2 = s1; s1 = s0; }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / (len * len + 1e-12);
}

/**
 * Analyze raw mono PCM samples into a 100 fps 4-band acoustic formant track (`level`, `open`, `round`,
 * `spread`, `fric`) for genuine audio-driven MetaHuman lip-sync (distinguishes real AH / OO / EE / S / F / M-B-P!).
 */
export function extractFormantTrack(samples: ArrayLike<number>, sampleRate: number, fps = 100): FormantTrack {
  const hop = Math.max(1, Math.round(sampleRate / fps));
  const win = Math.min(samples.length, Math.max(hop * 2, Math.round(sampleRate * 0.024))); // 24 ms analysis window
  const frames = Math.max(1, Math.ceil(samples.length / hop));
  const rms = new Float32Array(frames);
  const rawOpen = new Float32Array(frames);
  const rawRound = new Float32Array(frames);
  const rawSpread = new Float32Array(frames);
  const rawFric = new Float32Array(frames);

  const nyq = sampleRate * 0.48;
  // the Hann window is worked out once, not for every sample of all twelve bands of every frame (1.2 s for one line, 2026-12-26)
  let hann = new Float64Array(0); const slice = new Float64Array(win);
  const bandAvg = (len: number, freqs: readonly number[]) => {
    let sum = 0, cnt = 0;
    for (const f of freqs) {
      if (f >= nyq) continue;
      sum += Math.sqrt(goertzelPower(slice, len, f, sampleRate));
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  };

  for (let fi = 0; fi < frames; fi++) {
    const start = Math.min(Math.max(0, samples.length - win), fi * hop);
    const len = Math.min(win, samples.length - start);
    if (len < 16) continue;
    let e = 0;
    for (let i = 0; i < len; i++) { const v = samples[start + i]; e += v * v; }
    rms[fi] = Math.sqrt(e / len);
    if (hann.length !== len) hann = Float64Array.from({ length: len }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, len - 1)));
    for (let i = 0; i < len; i++) slice[i] = samples[start + i] * hann[i];
    rawRound[fi] = bandAvg(len, [240, 380, 490]);
    rawOpen[fi] = bandAvg(len, [680, 880, 1080]);
    rawSpread[fi] = bandAvg(len, [1750, 2200, 2650]);
    rawFric[fi] = bandAvg(len, [4000, 5200, 6400]);
  }

  const sorted = Array.from(rms).sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || 1e-4;
  const gate = p95 * 0.075;
  const level = new Float32Array(frames);
  const open = new Float32Array(frames);
  const round = new Float32Array(frames);
  const spread = new Float32Array(frames);
  const fric = new Float32Array(frames);

  for (let fi = 0; fi < frames; fi++) {
    const lv = rms[fi] < gate ? 0 : Math.min(1, Math.pow((rms[fi] - gate) / Math.max(1e-5, p95 - gate), 0.72));
    level[fi] = lv;
    if (lv <= 0.01) continue;
    // Normalize relative formant ratios per frame so vowel shapes read crisply at both soft & loud volume
    const total = rawRound[fi] + rawOpen[fi] + rawSpread[fi] + rawFric[fi] + 1e-6;
    round[fi] = c01((rawRound[fi] / total) * 2.1 * lv);
    open[fi] = c01((rawOpen[fi] / total) * 2.3 * lv);
    spread[fi] = c01((rawSpread[fi] / total) * 2.4 * lv);
    fric[fi] = c01((rawFric[fi] / total) * 2.6 * lv);
  }
  return { fps, frames, level, open, round, spread, fric };
}

/** Sample a `FormantTrack` at `timeSec` with linear frame interpolation. */
export function sampleFormantTrack(track: FormantTrack, timeSec: number): FormantFrame {
  const x = timeSec * track.fps;
  if (x < 0 || x >= track.frames) return { level: 0, open: 0, round: 0, spread: 0, fric: 0 };
  const a = Math.floor(x), b = Math.min(track.frames - 1, a + 1), u = x - a;
  const lerp = (arr: Float32Array) => arr[a] * (1 - u) + arr[b] * u;
  return {
    level: lerp(track.level),
    open: lerp(track.open),
    round: lerp(track.round),
    spread: lerp(track.spread),
    fric: lerp(track.fric),
  };
}

/**
 * Drive ARKit lip/jaw/brow facial channels directly from a real acoustic `FormantFrame` (`extractFormantTrack`).
 * Distinguishes AH (open jaw), OO/OH (funnel+pucker), EE/IH (horizontal stretch), F/V/S (labiodental roll + teeth),
 * and M/B/P bilabial pauses with zero canned sine patterns!
 */
export function driveFormantVisemes(
  f: FormantFrame,
  t: number,
  opts: SpeechVisemeOpts = {},
  out: Record<string, number> = {},
): Record<string, number> {
  const lv = c01(f.level);
  const energy = c01(opts.energy ?? (lv > 0.04 ? Math.min(1, lv * 1.4) : 0));
  const baseSmile = c01(opts.baseSmile ?? 0);
  if (lv < 0.015 && energy < 0.015) {
    if (baseSmile > 0.001) {
      out.mouthSmileLeft = Math.max(out.mouthSmileLeft ?? 0, baseSmile);
      out.mouthSmileRight = Math.max(out.mouthSmileRight ?? 0, baseSmile);
    }
    return out;
  }
  const mergeMax = (k: string, v: number) => { const c = c01(v); if (c > 0.002) out[k] = Math.max(out[k] ?? 0, c); };

  // Bilabial closure cue when voiced energy dips sharply between loud syllables with low fricative hiss
  const bilabial = energy * c01((0.20 - lv) / 0.16) * (1 - c01(f.fric * 2.0));
  const jawOpen = c01(0.02 * energy + (f.open * 0.48 + lv * 0.22 - f.fric * 0.12) * (1 - bilabial * 0.9));

  mergeMax('jawOpen', jawOpen);
  mergeMax('mouthClose', bilabial * 0.44);
  mergeMax('mouthPressLeft', bilabial * 0.48);
  mergeMax('mouthPressRight', bilabial * 0.48);
  mergeMax('mouthRollUpper', bilabial * 0.20);
  mergeMax('mouthRollLower', bilabial * 0.22 + f.fric * 0.34);

  // Rounded vowels (OO / OH / W) directly from low-frequency F1/F2 band
  mergeMax('mouthFunnel', f.round * 0.56 * (1 - bilabial));
  mergeMax('mouthPucker', f.round * 0.44 * (1 - bilabial));

  // Spread vowels (EE / IH) & upper-lip teeth reveal directly from F2/sibilant bands
  const smile = baseSmile + 0.06 * energy + f.spread * 0.22;
  mergeMax('mouthSmileLeft', smile);
  mergeMax('mouthSmileRight', smile);
  mergeMax('mouthStretchLeft', f.spread * 0.34 + f.fric * 0.10);
  mergeMax('mouthStretchRight', f.spread * 0.34 + f.fric * 0.10);
  mergeMax('mouthUpperUpLeft', 0.06 * energy + f.open * 0.28 + f.fric * 0.20);
  mergeMax('mouthUpperUpRight', 0.06 * energy + f.open * 0.28 + f.fric * 0.20);
  mergeMax('mouthLowerDownLeft', f.open * 0.32);
  mergeMax('mouthLowerDownRight', f.open * 0.32);
  mergeMax('mouthDimpleLeft', f.fric * 0.18 + bilabial * 0.14);
  mergeMax('mouthDimpleRight', f.fric * 0.18 + bilabial * 0.14);

  // Prosodic stressed-peak brow emphasis
  const stress = c01((lv - 0.45) / 0.48);
  const phraseWave = 0.5 + 0.5 * Math.sin(t * 1.7 + (opts.seed ?? 0));
  mergeMax('browInnerUp', 0.05 * energy + stress * 0.24);
  mergeMax('browOuterUpLeft', (0.08 * energy + stress * 0.18) * phraseWave);
  mergeMax('browOuterUpRight', (0.08 * energy + stress * 0.18) * phraseWave);
  mergeMax('cheekSquintLeft', smile * 0.36);
  mergeMax('cheekSquintRight', smile * 0.36);
  return out;
}
