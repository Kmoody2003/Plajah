/**
 * headMesh.ts — the Plajah head: one cage, four detail levels.
 *
 * The head and neck are lifted off a contract body as a CAGE: the mesh that carries the rig (skin weights), the face
 * channels, the sculpt channels and the likeness fit. Detail levels are that cage refined by Loop subdivision
 * (subdiv.ts), each reached from the cage by one stencil:
 *
 *     level 0  crowd   the cage itself          NPCs, far shots
 *     level 1  game    4× the triangles          the player's character in a game
 *     level 2  high    16×                       Character Designer, meetings camera, portraits
 *     level 3  hero    64×                       close-ups and stills; fine geometry (wrinkles, pores) lives here
 *
 * Shapes and fits are stored once, on the cage; `upsample` brings any of them to a level. Fine surface detail is a
 * displacement along the normal at the top level (HeadDetail). `detailPyramid` hands each lower level the part of it
 * that level's vertices can hold; what a level cannot hold is that level's normal-map content.
 *
 * The neck cut is pinned: at every level it lies exactly on the body's own edges.
 *
 * Pure typed arrays, no three.js.
 */
import { applyStencil, composeStencils, loopSubdivide, smoothNormals, type Stencil } from './subdiv';

export const HEAD_TIERS = { crowd: 0, game: 1, high: 2, hero: 3 } as const;
export type HeadTier = keyof typeof HEAD_TIERS;

/** What the head needs from a contract body (a glTF primitive's attributes, plus the skin's joint names). */
export interface BodySource {
  position: Float32Array;
  index: Uint32Array;
  uv: Float32Array;
  region: Uint8Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  boneNames: string[];
}

export interface HeadCage {
  position: Float32Array;
  index: Uint32Array;
  uv: Float32Array;
  region: Uint8Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** 1 on the neck cut */
  pinned: Uint8Array;
  /** cage vertex → the body vertex it came from (to pull shape deltas off the body) */
  bodyVertex: Uint32Array;
}

export interface HeadLevel {
  level: number;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
  region: Uint8Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  pinned: Uint8Array;
  /** cage → this level, for positions and shape deltas (null on level 0) */
  fromCage: Stencil | null;
  /** the level below → this level, smooth; and which two vertices of the level below each vertex sits between */
  fromBelow: Stencil | null;
  parents: Uint32Array | null;
}

const HEAD_BONES = ['neck', 'head', 'jaw', 'leftEye', 'rightEye'];

/** Lift the head and neck off a body: every triangle whose three corners move mostly with the neck and head bones. */
export function extractHeadCage(body: BodySource, minWeight = 0.5): HeadCage {
  const nv = body.position.length / 3;
  const bones = new Set(HEAD_BONES.map((n) => body.boneNames.indexOf(n)).filter((i) => i >= 0));
  if (!bones.size) throw new Error('extractHeadCage: the body has no neck or head bone');
  const inHead = new Uint8Array(nv);
  for (let i = 0; i < nv; i++) {
    let w = 0, total = 0;
    for (let k = 0; k < 4; k++) { const wk = body.skinWeight[i * 4 + k]; total += wk; if (bones.has(body.skinIndex[i * 4 + k])) w += wk; }
    inHead[i] = total > 0 && w / total > minWeight ? 1 : 0;
  }
  const map = new Int32Array(nv).fill(-1), bodyVertex: number[] = [], index: number[] = [];
  const touched = new Uint8Array(nv);                         // head-side vertices that also sit on a body triangle
  for (let t = 0; t < body.index.length; t += 3) {
    const a = body.index[t], b = body.index[t + 1], c = body.index[t + 2];
    const all = inHead[a] && inHead[b] && inHead[c];
    if (!all) { touched[a] = touched[b] = touched[c] = 1; continue; }
    for (const v of [a, b, c]) { if (map[v] < 0) { map[v] = bodyVertex.length; bodyVertex.push(v); } index.push(map[v]); }
  }
  const n = bodyVertex.length;
  const cage: HeadCage = {
    position: new Float32Array(n * 3), index: Uint32Array.from(index), uv: new Float32Array(n * 2), region: new Uint8Array(n),
    skinIndex: new Uint16Array(n * 4), skinWeight: new Float32Array(n * 4), pinned: new Uint8Array(n), bodyVertex: Uint32Array.from(bodyVertex),
  };
  for (let i = 0; i < n; i++) {
    const v = bodyVertex[i];
    cage.position.set(body.position.subarray(v * 3, v * 3 + 3), i * 3);
    cage.uv.set(body.uv.subarray(v * 2, v * 2 + 2), i * 2);
    cage.region[i] = body.region[v];
    cage.skinIndex.set(body.skinIndex.subarray(v * 4, v * 4 + 4), i * 4);
    let total = 0; for (let k = 0; k < 4; k++) total += body.skinWeight[v * 4 + k];
    for (let k = 0; k < 4; k++) cage.skinWeight[i * 4 + k] = body.skinWeight[v * 4 + k] / (total || 1);
    cage.pinned[i] = touched[v];
  }
  // a seam twin of a cut vertex (same place, other UV island) is on the cut as well
  const at = new Map<string, number[]>();
  for (let i = 0; i < n; i++) { const k = `${Math.round(cage.position[i * 3] * 1e5)},${Math.round(cage.position[i * 3 + 1] * 1e5)},${Math.round(cage.position[i * 3 + 2] * 1e5)}`; (at.get(k) ?? at.set(k, []).get(k)!).push(i); }
  for (const g of at.values()) if (g.some((i) => cage.pinned[i])) for (const i of g) cage.pinned[i] = 1;
  return cage;
}

/** Blend 4-bone skin weights by the linear stencil, keep the four strongest, renormalise. */
function refineSkin(L: Stencil, skinIndex: Uint16Array, skinWeight: Float32Array): { skinIndex: Uint16Array; skinWeight: Float32Array } {
  const oi = new Uint16Array(L.rows * 4), ow = new Float32Array(L.rows * 4), acc = new Map<number, number>();
  for (let r = 0; r < L.rows; r++) {
    acc.clear();
    for (let k = L.ptr[r]; k < L.ptr[r + 1]; k++) {
      const s = L.col[k] * 4;
      for (let j = 0; j < 4; j++) if (skinWeight[s + j] > 0) acc.set(skinIndex[s + j], (acc.get(skinIndex[s + j]) ?? 0) + L.w[k] * skinWeight[s + j]);
    }
    const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, [, v]) => a + v, 0) || 1;
    top.forEach(([b, v], j) => { oi[r * 4 + j] = b; ow[r * 4 + j] = v / sum; });
  }
  return { skinIndex: oi, skinWeight: ow };
}

/** The cage and its refinements, level 0 … maxLevel. */
export function buildHeadLevels(cage: HeadCage, maxLevel: number = HEAD_TIERS.hero): HeadLevel[] {
  const levels: HeadLevel[] = [{
    level: 0, position: cage.position, normal: smoothNormals(cage.position, cage.index), uv: cage.uv, index: cage.index, region: cage.region,
    skinIndex: cage.skinIndex, skinWeight: cage.skinWeight, pinned: cage.pinned, fromCage: null, fromBelow: null, parents: null,
  }];
  for (let l = 1; l <= maxLevel; l++) {
    const below = levels[l - 1];
    const step = loopSubdivide({ position: below.position, index: below.index, pinned: below.pinned });
    const n = step.smooth.rows, region = new Uint8Array(n);
    for (let i = 0; i < n; i++) region[i] = below.region[step.parents[i * 2]];
    levels.push({
      level: l, position: step.mesh.position, normal: smoothNormals(step.mesh.position, step.mesh.index), uv: applyStencil(step.linear, below.uv, 2),
      index: step.mesh.index, region, ...refineSkin(step.linear, below.skinIndex, below.skinWeight), pinned: step.mesh.pinned!,
      fromCage: below.fromCage ? composeStencils(below.fromCage, step.smooth) : step.smooth, fromBelow: step.smooth, parents: step.parents,
    });
  }
  return levels;
}

/** Bring cage data (positions, or a shape's deltas) to a level. `size` numbers per vertex. */
export function upsample(level: HeadLevel, cageData: ArrayLike<number>, size = 3, out?: Float32Array): Float32Array {
  if (!level.fromCage) { const o = out ?? new Float32Array(cageData.length); o.set(cageData as ArrayLike<number>); return o; }
  return applyStencil(level.fromCage, cageData, size, out);
}

/** A shape's deltas for the cage, read off the body's own deltas (dense xyz per body vertex). */
export function cageDeltas(cage: HeadCage, bodyDeltas: ArrayLike<number>): Float32Array {
  const out = new Float32Array(cage.bodyVertex.length * 3);
  for (let i = 0; i < cage.bodyVertex.length; i++) { const v = cage.bodyVertex[i] * 3; out[i * 3] = bodyDeltas[v]; out[i * 3 + 1] = bodyDeltas[v + 1]; out[i * 3 + 2] = bodyDeltas[v + 2]; }
  return out;
}

// ── fine detail ─────────────────────────────────────────────────────────────────────────────────────────────

/** Metres along the normal, one number per vertex of `level`. */
export interface HeadDetail { level: number; disp: Float32Array }

/** Positions with detail applied (the level's own rest shape unless `base` is given, e.g. a posed frame). */
export function applyDetail(level: HeadLevel, detail: HeadDetail, base: Float32Array = level.position, normal: Float32Array = level.normal): Float32Array {
  if (detail.level !== level.level) throw new Error(`applyDetail: detail is for level ${detail.level}, not ${level.level}`);
  const out = new Float32Array(base.length);
  for (let i = 0; i < detail.disp.length; i++) {
    const d = level.pinned[i] ? 0 : detail.disp[i];
    out[i * 3] = base[i * 3] + normal[i * 3] * d; out[i * 3 + 1] = base[i * 3 + 1] + normal[i * 3 + 1] * d; out[i * 3 + 2] = base[i * 3 + 2] + normal[i * 3 + 2] * d;
  }
  return out;
}

/**
 * Split top-level detail across the levels. Each level gets the displacement its own vertices can carry (`disp`),
 * and `lost` — the detail from above that it cannot, per vertex of the level above (root-mean-square in `lostRms`).
 * `lost` is what a level's normal map has to show instead.
 */
export function detailPyramid(levels: HeadLevel[], top: HeadDetail): Array<{ level: number; disp: Float32Array; lost: Float32Array | null; lostRms: number }> {
  const out: Array<{ level: number; disp: Float32Array; lost: Float32Array | null; lostRms: number }> = [];
  let disp = top.disp;
  out[top.level] = { level: top.level, disp, lost: null, lostRms: 0 };
  for (let l = top.level; l > 0; l--) {
    const fine = levels[l], coarseN = levels[l - 1].position.length / 3;
    // a coarse vertex keeps its index in the finer level: take the fine values around it, weighted as the stencil
    // would spread it (the stencil's transpose, normalised), so the coarse level holds the local average
    const S = fine.fromBelow!, sum = new Float64Array(coarseN), wsum = new Float64Array(coarseN);
    for (let r = 0; r < S.rows; r++) for (let k = S.ptr[r]; k < S.ptr[r + 1]; k++) { sum[S.col[k]] += S.w[k] * disp[r]; wsum[S.col[k]] += S.w[k]; }
    const coarse = new Float32Array(coarseN);
    for (let i = 0; i < coarseN; i++) coarse[i] = wsum[i] > 0 ? sum[i] / wsum[i] : disp[i];
    // seam twins share one stencil column (their point's first vertex, the heaviest entry of their own row)
    for (let i = 0; i < coarseN; i++) if (wsum[i] === 0) {
      let best = S.ptr[i];
      for (let k = S.ptr[i]; k < S.ptr[i + 1]; k++) if (S.w[k] > S.w[best]) best = k;
      coarse[i] = coarse[S.col[best]];
    }
    const back = applyStencil(S, coarse, 1), lost = new Float32Array(S.rows);
    let sq = 0;
    for (let r = 0; r < S.rows; r++) { lost[r] = disp[r] - back[r]; sq += lost[r] * lost[r]; }
    out[l - 1] = { level: l - 1, disp: coarse, lost, lostRms: Math.sqrt(sq / S.rows) };
    disp = coarse;
  }
  return out;
}

/** Counts and edge lengths for a level: the numbers a budget is set from. */
export function levelStats(level: HeadLevel): { level: number; vertices: number; triangles: number; meanEdgeMm: number } {
  let sum = 0, n = 0;
  const p = level.position, ix = level.index;
  for (let t = 0; t < ix.length; t += 3) for (const [a, b] of [[ix[t], ix[t + 1]], [ix[t + 1], ix[t + 2]], [ix[t + 2], ix[t]]]) {
    sum += Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]); n++;
  }
  return { level: level.level, vertices: p.length / 3, triangles: ix.length / 3, meanEdgeMm: +(sum / n * 1000).toFixed(3) };
}
