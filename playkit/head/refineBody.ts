/**
 * refineBody.ts — wear a denser head ON the body mesh.
 *
 * The contract body carries the head at cage density. For a game or the Character Designer the head is shown one or
 * more detail levels up (headMesh.ts), without splitting it off the body: the head's triangles in the body are
 * replaced by the level's triangles, the level's new vertices are appended after the body's own, and nothing is
 * renumbered. Every body vertex id stays what it was — a likeness fit, a face tint, a hair volume, a garment's pick
 * of skin all still point at the same places — and the neck cut is pinned, so the dense head meets the light body on
 * the body's own edges.
 *
 * Data kept per cage vertex (a blend shape's deltas, a likeness) is brought up with `upsampleOnBody`: the old head
 * vertices take the level's smoothed value and the new ones their own, exactly what the head fitter solves against.
 * Teeth and tongue are held as they are (small closed pieces shrink under smoothing).
 *
 * Pure typed arrays, no three.js.
 */
import { applyStencil, type Stencil } from './subdiv';
import { buildHeadLevels, extractHeadCage, type BodySource, type HeadCage, type HeadLevel } from './headMesh';

export interface HeadRefinePlan {
  level: number;
  /** vertices of the body before / after */
  bodyCount: number;
  count: number;
  /** the body's triangles with the head's replaced by the level's */
  index: Uint32Array;
  /** level vertex → body vertex id (the cage's vertices first: their old ids; then the appended ones) */
  bodyId: Uint32Array;
  /** for each appended vertex (count − bodyCount of them): the two body vertices it sits between */
  parents: Uint32Array;
  cage: HeadCage;
  head: HeadLevel;
  /** cage → level, for positions and deltas */
  fromCage: Stencil;
}

/** Regions whose pieces keep their shape (bodyMap REGION ids: teeth, tongue). */
export interface RefineOptions { level?: number; hold?: number[] }

export function planHeadRefine(body: BodySource, opts: RefineOptions = {}): HeadRefinePlan {
  const level = opts.level ?? 1, hold = new Set(opts.hold ?? []);
  const cage = extractHeadCage(body);
  const pinned = Uint8Array.from(cage.pinned);
  if (hold.size) for (let i = 0; i < pinned.length; i++) if (hold.has(cage.region[i])) pinned[i] = 1;
  const levels = buildHeadLevels({ ...cage, pinned }, level), head = levels[level];
  const bodyCount = body.position.length / 3, nCage = cage.bodyVertex.length, nHead = head.position.length / 3;
  const bodyId = new Uint32Array(nHead);
  for (let i = 0; i < nHead; i++) bodyId[i] = i < nCage ? cage.bodyVertex[i] : bodyCount + (i - nCage);
  // the two parents of every appended vertex, as body ids (each level's parents are in the level below's numbering,
  // which is a prefix of this level's)
  const parents = new Uint32Array((nHead - nCage) * 2);
  let at = nCage;
  for (let l = 1; l <= level; l++) {
    const L = levels[l], n = L.position.length / 3;
    for (let i = at; i < n; i++) { parents[(i - nCage) * 2] = bodyId[L.parents![i * 2]]; parents[(i - nCage) * 2 + 1] = bodyId[L.parents![i * 2 + 1]]; }
    at = n;
  }
  // the body's triangles: all that are not the head's, then the level's
  // (the test extractHeadCage lifts a triangle by: all three corners move mostly with the neck and head bones)
  const bones = new Set(['neck', 'head', 'jaw', 'leftEye', 'rightEye'].map((n) => body.boneNames.indexOf(n)).filter((i) => i >= 0));
  const inHead = new Uint8Array(bodyCount);
  for (let v = 0; v < bodyCount; v++) {
    let w = 0, total = 0;
    for (let k = 0; k < 4; k++) { const wk = body.skinWeight[v * 4 + k]; total += wk; if (bones.has(body.skinIndex[v * 4 + k])) w += wk; }
    inHead[v] = total > 0 && w / total > 0.5 ? 1 : 0;
  }
  // a body triangle that lies along the cut is split at the head's new vertices on that edge, so the two sides share
  // every vertex there (no T-joints for the rasteriser to crack)
  const N = bodyCount + nHead - nCage, midOf = new Map<number, number>();
  const ek = (i: number, j: number) => (i < j ? i * N + j : j * N + i);
  for (let k = 0; k < parents.length / 2; k++) midOf.set(ek(parents[k * 2], parents[k * 2 + 1]), bodyCount + k);
  const keep: number[] = [];
  const emit = (a: number, b: number, c: number): void => {
    let m = midOf.get(ek(a, b)); if (m !== undefined) { emit(a, m, c); emit(m, b, c); return; }
    m = midOf.get(ek(b, c)); if (m !== undefined) { emit(a, b, m); emit(a, m, c); return; }
    m = midOf.get(ek(c, a)); if (m !== undefined) { emit(a, b, m); emit(m, b, c); return; }
    keep.push(a, b, c);
  };
  for (let t = 0; t < body.index.length; t += 3) {
    const a = body.index[t], b = body.index[t + 1], c = body.index[t + 2];
    if (!(inHead[a] && inHead[b] && inHead[c])) emit(a, b, c);
  }
  const index = new Uint32Array(keep.length + head.index.length);
  index.set(keep);
  for (let k = 0; k < head.index.length; k++) index[keep.length + k] = bodyId[head.index[k]];
  return { level, bodyCount, count: N, index, bodyId, parents, cage, head, fromCage: head.fromCage! };
}

/**
 * Bring per-vertex data that is smooth like the surface (positions, a blend shape's or a likeness' deltas) up to the
 * refined body. `data` has plan.count × size numbers; the head's old vertices are read, then all its vertices written.
 */
export function upsampleOnBody(plan: HeadRefinePlan, data: Float32Array, size = 3): void {
  const nCage = plan.cage.bodyVertex.length, cageData = new Float32Array(nCage * size);
  for (let i = 0; i < nCage; i++) { const v = plan.cage.bodyVertex[i] * size; for (let c = 0; c < size; c++) cageData[i * size + c] = data[v + c]; }
  const up = applyStencil(plan.fromCage, cageData, size);
  for (let i = 0; i < plan.bodyId.length; i++) { const v = plan.bodyId[i] * size; for (let c = 0; c < size; c++) data[v + c] = up[i * size + c]; }
}

/** Per-vertex data that must not be smoothed (a tint, a thickness): each appended vertex takes its parents' mean. */
export function spreadToAppended<T>(plan: HeadRefinePlan, get: (v: number) => T | undefined, mix: (a: T, b: T) => T, set: (v: number, x: T) => void): void {
  for (let k = 0; k < plan.parents.length / 2; k++) {
    const a = get(plan.parents[k * 2]), b = get(plan.parents[k * 2 + 1]);
    if (a !== undefined && b !== undefined) set(plan.bodyCount + k, mix(a, b));
    else if (a !== undefined || b !== undefined) set(plan.bodyCount + k, (a ?? b) as T);
  }
}
