/**
 * bodyMeasure.ts — measures any base body against the Plajah body contract (bodyContract.ts) and says whether it passes.
 *
 * Input is a plain "body sample": rest-pose vertex positions, the bone each vertex is skinned to most, and the bone
 * heads. The export pipeline writes one next to every body it makes; a runtime loader can build one from a skinned
 * mesh. No three.js, so it runs in Node.
 */
import {
  BONES, BONE_BY_NAME, BODY_CONTRACT_VERSION, FACE_CHANNELS, FACE_CHANNELS_OPTIONAL_AS_MORPH, LANDMARKS, LANDMARK_BY_ID,
  REQUIRED_BONES, REST_TOLERANCE_DEG, TORSO_BONES,
  type LandmarkSpec, type MeasurementId, type PlajahBodyExtras, type SliderValues, type Vec3,
} from './bodyContract';

export interface BodySample {
  /** Rest-pose vertex positions, x y z flattened, in contract axes (metres, +Y up, facing +Z). */
  positions: ArrayLike<number>;
  /** Per vertex: index into `boneNames` of the bone with the largest skin weight. */
  vertexBone: ArrayLike<number>;
  boneNames: string[];
  /** Rest-pose head position of each bone. */
  boneHeads: Record<string, Vec3>;
  /** Each bone's parent in the body's own skeleton (may include bones the contract doesn't name). */
  boneParents: Record<string, string | null>;
  /** Morph target names on the face mesh, when the body has them. */
  faceChannels?: string[];
}

export interface Measured {
  landmarks: Record<string, Vec3>;
  /** Landmarks that could not be found (no skin on their bones, or a missing bone). */
  missing: string[];
  measurements: Partial<Record<MeasurementId, number>>;
}

export interface ContractReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  measured: Measured;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const dist = (a: Vec3, b: Vec3) => len(sub(a, b));
const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const deg = (rad: number) => (rad * 180) / Math.PI;
const round = (v: number) => Math.round(v * 10000) / 10000;

/** Vertex indices skinned mostly to one of `bones`. */
function verticesOf(s: BodySample, bones: readonly string[]): number[] {
  const want = new Set<number>();
  bones.forEach((b) => { const i = s.boneNames.indexOf(b); if (i >= 0) want.add(i); });
  const out: number[] = [];
  for (let v = 0; v < s.vertexBone.length; v++) if (want.has(s.vertexBone[v])) out.push(v);
  return out;
}

const vtx = (s: BodySample, v: number): Vec3 => [s.positions[v * 3], s.positions[v * 3 + 1], s.positions[v * 3 + 2]];

function findLandmark(s: BodySample, l: LandmarkSpec, found: Record<string, Vec3>, cache: Map<string, number[]>): Vec3 | null {
  if (l.kind === 'joint') {
    const h = s.boneHeads[l.bone];
    if (!h) return null;
    if (!l.toward) return [...h] as Vec3;
    const t = s.boneHeads[l.toward];
    return t ? lerp(h, t, l.t ?? 0.5) : null;
  }
  const key = l.bones.join('|');
  let verts = cache.get(key);
  if (!verts) { verts = verticesOf(s, l.bones); cache.set(key, verts); }
  const dir = norm(l.dir);
  const axis = l.band?.axis ?? 1;
  const bandC = l.band ? found[l.band.at]?.[axis] : undefined;
  if (l.band && bandC === undefined) return null;
  let best = -Infinity, bestV = -1;
  for (const v of verts) {
    if (bandC !== undefined && Math.abs(s.positions[v * 3 + axis] - bandC) > l.band!.half) continue;
    // Side landmarks only look at their own half of the body, so a band across the torso can't pick the other side.
    const x = s.positions[v * 3];
    if ((l.side === 'L' && x < 0) || (l.side === 'R' && x > 0)) continue;
    const d = dot(vtx(s, v), dir);
    if (d > best) { best = d; bestV = v; }
  }
  return bestV >= 0 ? vtx(s, bestV) : null;
}

/** Perimeter of the convex hull of torso (or `bones`) skin in a thin horizontal slice at height y. */
export function girthAt(s: BodySample, y: number, bones: readonly string[] = TORSO_BONES, verts?: number[]): number {
  const vs = verts ?? verticesOf(s, bones);
  for (const half of [0.008, 0.015, 0.03]) {
    const pts: Array<[number, number]> = [];
    for (const v of vs) if (Math.abs(s.positions[v * 3 + 1] - y) <= half) pts.push([s.positions[v * 3], s.positions[v * 3 + 2]]);
    if (pts.length >= 8) return hullPerimeter(pts);
  }
  return 0;
}

function hullPerimeter(pts: Array<[number, number]>): number {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [], upper: Array<[number, number]> = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  let per = 0;
  for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; per += Math.hypot(a[0] - b[0], a[1] - b[1]); }
  return per;
}

export function measureBody(s: BodySample): Measured {
  const landmarks: Record<string, Vec3> = {};
  const missing: string[] = [];
  const cache = new Map<string, number[]>();
  for (const l of LANDMARKS) {
    const p = findLandmark(s, l, landmarks, cache);
    if (p) landmarks[l.id] = p.map(round) as Vec3; else missing.push(l.id);
  }
  const L = landmarks;
  const m: Partial<Record<MeasurementId, number>> = {};
  const has = (...ids: string[]) => ids.every((id) => L[id]);
  const soleY = Math.min(L.soleL?.[1] ?? Infinity, L.soleR?.[1] ?? Infinity);
  if (has('crown') && Number.isFinite(soleY)) m.height = L.crown[1] - soleY;
  if (has('acromionL', 'acromionR')) m.shoulderWidth = L.acromionL[0] - L.acromionR[0];
  if (has('crotch') && Number.isFinite(soleY)) m.inseam = L.crotch[1] - soleY;
  if (has('shoulderJointL', 'elbowL')) m.upperArmLength = dist(L.shoulderJointL, L.elbowL);
  if (has('elbowL', 'wristL')) m.forearmLength = dist(L.elbowL, L.wristL);
  if (has('shoulderJointL', 'elbowL', 'wristL', 'handTipL')) m.armLength = m.upperArmLength! + m.forearmLength! + dist(L.wristL, L.handTipL);
  if (has('hipJointL', 'kneeL')) m.thighLength = dist(L.hipJointL, L.kneeL);
  if (has('kneeL', 'ankleL')) m.shinLength = dist(L.kneeL, L.ankleL);
  if (has('toeTipL', 'heelL')) m.footLength = L.toeTipL[2] - L.heelL[2];
  if (has('crown', 'chin')) m.headHeight = L.crown[1] - L.chin[1];
  if (has('earL', 'earR')) m.headWidth = L.earL[0] - L.earR[0];
  if (has('noseTip', 'headBack')) m.headDepth = L.noseTip[2] - L.headBack[2];
  if (has('eyeL')) m.eyeHeight = L.eyeL[1] - (Number.isFinite(soleY) ? soleY : 0);
  // Seated buttock-to-knee length: what a car seat cushion has to hold.
  if (has('hipJointL', 'kneeL', 'seatBack', 'kneeFrontL')) m.seatDepth = m.thighLength! + (L.hipJointL[2] - L.seatBack[2]) + (L.kneeFrontL[2] - L.kneeL[2]);

  const torso = verticesOf(s, TORSO_BONES);
  // Chest (bust) girth: the widest torso slice between just above the waist and just under the armpits — the way a
  // tailor measures, and independent of where a particular rig puts its upper-chest bone.
  if (has('waistCentre', 'shoulderJointL')) {
    const lo = L.waistCentre[1] + 0.08, hi = L.shoulderJointL[1] - 0.08;
    let g = 0;
    for (let k = 0; k <= 12; k++) g = Math.max(g, girthAt(s, lo + (hi - lo) * (k / 12), TORSO_BONES, torso));
    if (g > 0) m.chestGirth = g;
  }
  if (has('waistCentre')) {
    let g = Infinity;
    for (let k = -3; k <= 3; k++) { const v = girthAt(s, L.waistCentre[1] + k * 0.02, TORSO_BONES, torso); if (v > 0) g = Math.min(g, v); }
    if (Number.isFinite(g)) m.waistGirth = g;
  }
  if (has('crotch', 'waistCentre')) {
    // Hip girth includes the top of the thighs (the widest part of the seat is below the hip bones).
    const hipVerts = verticesOf(s, [...TORSO_BONES, 'leftUpperLeg', 'rightUpperLeg']);
    let g = 0;
    for (let k = 1; k <= 10; k++) g = Math.max(g, girthAt(s, L.crotch[1] + (L.waistCentre[1] - L.crotch[1]) * (k / 11), TORSO_BONES, hipVerts));
    if (g > 0) m.hipGirth = g;
  }
  if (has('neckFront')) m.neckGirth = girthAt(s, L.neckFront[1], ['neck']);
  for (const k of Object.keys(m) as MeasurementId[]) m[k] = round(m[k]!);
  return { landmarks, missing, measurements: m };
}

/** The contract bone a body bone belongs under: walk up its parents past bones the contract doesn't name. */
function contractParentOf(s: BodySample, bone: string): string | null {
  let p = s.boneParents[bone] ?? null;
  while (p && !BONE_BY_NAME.has(p)) p = s.boneParents[p] ?? null;
  return p;
}

export interface ValidateOptions {
  /** Fail (not just warn) when face channels are missing. Base bodies get faces from the rig builder later. */
  requireFace?: boolean;
}

export function validateBody(s: BodySample, opts: ValidateOptions = {}): ContractReport {
  const errors: string[] = [], warnings: string[] = [];
  const H = s.boneHeads;

  const missingBones = REQUIRED_BONES.filter((b) => !H[b]);
  if (missingBones.length) errors.push(`missing required bones: ${missingBones.join(', ')}`);

  for (const b of BONES) {
    if (!H[b.name] || !b.parent || !H[b.parent]) continue;
    const p = contractParentOf(s, b.name);
    if (p !== b.parent) errors.push(`${b.name} hangs under ${p ?? 'nothing'}, the contract puts it under ${b.parent}`);
  }

  const within = (from: string, to: string, want: Vec3, what: string) => {
    if (!H[from] || !H[to]) return;
    const a = deg(Math.acos(Math.max(-1, Math.min(1, dot(norm(sub(H[to], H[from])), want)))));
    if (a > REST_TOLERANCE_DEG) errors.push(`${what} is ${a.toFixed(0)}° off the T-pose (limit ${REST_TOLERANCE_DEG}°)`);
  };
  within('leftUpperArm', 'leftHand', [1, 0, 0], 'left arm');
  within('rightUpperArm', 'rightHand', [-1, 0, 0], 'right arm');
  within('leftUpperLeg', 'leftFoot', [0, -1, 0], 'left leg');
  within('rightUpperLeg', 'rightFoot', [0, -1, 0], 'right leg');
  within('hips', 'head', [0, 1, 0], 'spine');
  if (H.leftUpperArm && H.leftUpperArm[0] <= 0) errors.push('left arm is on the −X side: the body is mirrored or facing −Z');

  const measured = measureBody(s);
  const L = measured.landmarks;
  if (measured.missing.length) errors.push(`landmarks not found: ${measured.missing.join(', ')}`);

  if (L.noseTip && L.headBase && L.noseTip[2] < L.headBase[2] + 0.03) errors.push('the face does not point +Z');
  if (L.toeTipL && L.ankleL && L.toeTipL[2] < L.ankleL[2]) errors.push('the feet point backwards');
  const soleY = Math.min(L.soleL?.[1] ?? 0, L.soleR?.[1] ?? 0);
  if (Math.abs(soleY) > 0.02) errors.push(`soles are at y = ${soleY.toFixed(3)}, they should touch y = 0`);
  if (H.hips && (Math.abs(H.hips[0]) > 0.02 || Math.abs(H.hips[2]) > 0.08)) warnings.push('hips are not centred over the origin');

  for (const l of LANDMARKS) {
    if (l.side !== 'L') continue;
    const r = LANDMARK_BY_ID.get(l.id.replace(/L$/, 'R'));
    const a = L[l.id], b = r && L[r.id];
    if (!a || !b) continue;
    const off = Math.max(Math.abs(a[0] + b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    if (off > 0.05) errors.push(`${l.id}/${r!.id} are ${(off * 100).toFixed(1)} cm out of mirror`);
    else if (off > 0.02) warnings.push(`${l.id}/${r!.id} are ${(off * 100).toFixed(1)} cm out of mirror`);
  }

  const h = measured.measurements.height;
  if (h !== undefined && (h < 1.2 || h > 2.3)) warnings.push(`height ${h.toFixed(2)} m is outside the adult range 1.2–2.3 m`);

  const face = new Set(s.faceChannels ?? []);
  const missingFace = FACE_CHANNELS.filter((c) => !face.has(c) && !FACE_CHANNELS_OPTIONAL_AS_MORPH.includes(c));
  if (missingFace.length) (opts.requireFace ? errors : warnings).push(`${missingFace.length} face channels missing (the rig builder adds them)`);

  return { ok: errors.length === 0, errors, warnings, measured };
}

/** The `extras.plajahBody` block for a body that passed. */
export function bodyExtras(s: BodySample, measured: Measured, sliders: SliderValues, source: string): PlajahBodyExtras {
  return {
    contract: BODY_CONTRACT_VERSION, source, sliders,
    landmarks: measured.landmarks, measurements: measured.measurements,
    faceChannels: (s.faceChannels ?? []).filter((c) => (FACE_CHANNELS as readonly string[]).includes(c)),
  };
}
