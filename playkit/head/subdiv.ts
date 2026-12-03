/**
 * subdiv.ts — Loop subdivision for the Plajah head, kept as STENCILS.
 *
 * The head is authored, rigged and shaped on a light cage. Every denser detail level is that cage refined by Loop
 * subdivision. Each refinement is linear, so it is kept as a sparse matrix (a stencil): dense = S · cage. That one
 * matrix carries everything the cage has up to any level — the rest shape, every face shape and sculpt channel, a
 * likeness fit, a posed frame — without storing any of them at the dense level.
 *
 * Meshes come in as render vertices (a glTF body has several vertices at one place along UV seams). Topology is
 * worked out on welded POINTS, so both sides of a seam get the same position and the surface stays closed; UVs and
 * other per-vertex data refine linearly along the render edges, so seams stay seams.
 *
 * Pinned vertices do not move and pinned boundary edges refine to their midpoints: the head's neck cut stays exactly
 * on the body's own edges at every level, so a dense head sits on a light body with no gap.
 *
 * Pure typed arrays, no three.js: runs in Node tests, build scripts, workers and the browser.
 */

export interface SubdivMesh {
  /** xyz per render vertex */
  position: Float32Array;
  /** triangles, render-vertex indices */
  index: Uint32Array;
  /** 1 = this vertex never moves (a cut edge shared with another mesh) */
  pinned?: Uint8Array;
}

/** A sparse matrix in row form: row r is Σ w[k] · source[col[k]] for k in ptr[r] … ptr[r+1]. */
export interface Stencil {
  rows: number;
  cols: number;
  ptr: Uint32Array;
  col: Uint32Array;
  w: Float32Array;
}

export interface SubdivStep {
  mesh: SubdivMesh;
  /** Loop rules: positions and anything that should be as smooth as the surface (shape deltas, displacements) */
  smooth: Stencil;
  /** midpoints: UVs, skin weights, colours — data that must not creep across seams or shrink */
  linear: Stencil;
  /** the two render vertices each new edge vertex sits between (old vertices: themselves twice) */
  parents: Uint32Array;
}

/** Weld render vertices that share a place (to 0.01 mm). point[i] = the point of render vertex i. */
export function weld(position: Float32Array, eps = 1e-5): { point: Uint32Array; count: number; rep: Uint32Array } {
  const n = position.length / 3, point = new Uint32Array(n), seen = new Map<string, number>(), rep: number[] = [];
  const q = 1 / eps;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(position[i * 3] * q)},${Math.round(position[i * 3 + 1] * q)},${Math.round(position[i * 3 + 2] * q)}`;
    let p = seen.get(key);
    if (p === undefined) { p = rep.length; seen.set(key, p); rep.push(i); }
    point[i] = p;
  }
  return { point, count: rep.length, rep: Uint32Array.from(rep) };
}

class Rows {
  ptr: number[] = [0]; col: number[] = []; w: number[] = [];
  row(entries: Array<[number, number]>) { for (const [c, v] of entries) { this.col.push(c); this.w.push(v); } this.ptr.push(this.col.length); }
  done(cols: number): Stencil { return { rows: this.ptr.length - 1, cols, ptr: Uint32Array.from(this.ptr), col: Uint32Array.from(this.col), w: Float32Array.from(this.w) }; }
}

/** One round of Loop subdivision. Old vertices keep their indices; one new vertex per render edge follows them. */
export function loopSubdivide(mesh: SubdivMesh): SubdivStep {
  const { position, index } = mesh, nv = position.length / 3, nt = index.length / 3;
  const { point, count: np, rep } = weld(position);
  const pinnedPt = new Uint8Array(np);
  if (mesh.pinned) for (let i = 0; i < nv; i++) if (mesh.pinned[i]) pinnedPt[point[i]] = 1;

  // point edges: how many faces use each, and the points across from it
  const pe = new Map<number, { n: number; opp: number[] }>();
  const pkey = (a: number, b: number) => (a < b ? a * np + b : b * np + a);
  const seenFace = new Set<string>();
  for (let t = 0; t < nt; t++) {
    const a = point[index[t * 3]], b = point[index[t * 3 + 1]], c = point[index[t * 3 + 2]];
    if (a === b || b === c || c === a) continue;
    const fk = [a, b, c].sort((x, y) => x - y).join(',');
    if (seenFace.has(fk)) continue;                    // a doubled face would turn its edges into false creases
    seenFace.add(fk);
    for (const [u, v, o] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
      const k = pkey(u, v); let e = pe.get(k);
      if (!e) pe.set(k, (e = { n: 0, opp: [] }));
      e.n++; e.opp.push(o);
    }
  }
  // point neighbours; a sharp edge is one with any face count but two (an open border, or a fin)
  const nbr: number[][] = Array.from({ length: np }, () => []), sharpNbr: number[][] = Array.from({ length: np }, () => []);
  for (const [k, e] of pe) {
    const a = Math.floor(k / np), b = k % np;
    nbr[a].push(b); nbr[b].push(a);
    if (e.n !== 2) { sharpNbr[a].push(b); sharpNbr[b].push(a); }
  }

  const smooth = new Rows(), linear = new Rows();
  // old vertices
  for (let i = 0; i < nv; i++) {
    const p = point[i], sh = sharpNbr[p], nb = nbr[p];
    linear.row([[i, 1]]);
    if (pinnedPt[p] || nb.length < 2) smooth.row([[rep[p], 1]]);
    else if (sh.length === 2) smooth.row([[rep[p], 0.75], [rep[sh[0]], 0.125], [rep[sh[1]], 0.125]]);
    else if (sh.length > 0) smooth.row([[rep[p], 1]]);                                  // a corner: stays
    else {
      const n = nb.length, beta = n === 3 ? 3 / 16 : 3 / (8 * n);
      smooth.row([[rep[p], 1 - n * beta], ...nb.map((q): [number, number] => [rep[q], beta])]);
    }
  }
  // new vertices: one per render edge
  const parents: number[] = [];
  for (let i = 0; i < nv; i++) parents.push(i, i);
  const edgeVert = new Map<number, number>();
  const pinned: number[] = mesh.pinned ? Array.from(mesh.pinned) : new Array(nv).fill(0);
  let next = nv;
  const mid = (i: number, j: number): number => {
    const k = i < j ? i * nv + j : j * nv + i;
    let v = edgeVert.get(k);
    if (v !== undefined) return v;
    v = next++; edgeVert.set(k, v);
    const a = point[i], b = point[j], e = pe.get(pkey(a, b));
    linear.row([[i, 0.5], [j, 0.5]]);
    parents.push(i, j);
    const sharp = !e || e.n !== 2;
    if (sharp || (pinnedPt[a] && pinnedPt[b])) smooth.row([[rep[a], 0.5], [rep[b], 0.5]]);
    else smooth.row([[rep[a], 0.375], [rep[b], 0.375], [rep[e!.opp[0]], 0.125], [rep[e!.opp[1]], 0.125]]);
    pinned.push(sharp && pinnedPt[a] && pinnedPt[b] ? 1 : 0);
    return v;
  };
  const out = new Uint32Array(nt * 12);
  for (let t = 0; t < nt; t++) {
    const a = index[t * 3], b = index[t * 3 + 1], c = index[t * 3 + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    out.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], t * 12);
  }
  const S = smooth.done(nv), L = linear.done(nv);
  return {
    mesh: { position: applyStencil(S, position, 3), index: out, pinned: mesh.pinned ? Uint8Array.from(pinned) : undefined },
    smooth: S, linear: L, parents: Uint32Array.from(parents),
  };
}

/** out = S · src, for data with `size` numbers per vertex. */
export function applyStencil(S: Stencil, src: ArrayLike<number>, size: number, out: Float32Array = new Float32Array(S.rows * size)): Float32Array {
  const { ptr, col, w } = S;
  for (let r = 0; r < S.rows; r++) {
    const o = r * size;
    for (let c = 0; c < size; c++) out[o + c] = 0;
    for (let k = ptr[r]; k < ptr[r + 1]; k++) {
      const s = col[k] * size, wk = w[k];
      for (let c = 0; c < size; c++) out[o + c] += wk * src[s + c];
    }
  }
  return out;
}

/** The stencil that does `first` and then `then` in one go (then · first), with tiny weights dropped. */
export function composeStencils(first: Stencil, then: Stencil, drop = 1e-7): Stencil {
  const rows = new Rows(), acc = new Map<number, number>();
  for (let r = 0; r < then.rows; r++) {
    acc.clear();
    for (let k = then.ptr[r]; k < then.ptr[r + 1]; k++) {
      const m = then.col[k], wk = then.w[k];
      for (let j = first.ptr[m]; j < first.ptr[m + 1]; j++) acc.set(first.col[j], (acc.get(first.col[j]) ?? 0) + wk * first.w[j]);
    }
    const e = [...acc].filter(([, v]) => Math.abs(v) > drop);
    const sum = e.reduce((a, [, v]) => a + v, 0), all = [...acc.values()].reduce((a, v) => a + v, 0);
    rows.row(e.map(([c, v]): [number, number] => [c, v * (all / sum)]));           // keep each row's total
  }
  return rows.done(first.cols);
}

/** Smooth unit normals, worked out on welded points so UV seams don't show as shading seams. */
export function smoothNormals(position: Float32Array, index: Uint32Array): Float32Array {
  const nv = position.length / 3, { point, count } = weld(position), acc = new Float64Array(count * 3);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;   // length = 2 × area: area-weighted
    for (const i of [index[t], index[t + 1], index[t + 2]]) { const p = point[i] * 3; acc[p] += nx; acc[p + 1] += ny; acc[p + 2] += nz; }
  }
  const out = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const p = point[i] * 3, l = Math.hypot(acc[p], acc[p + 1], acc[p + 2]) || 1;
    out[i * 3] = acc[p] / l; out[i * 3 + 1] = acc[p + 1] / l; out[i * 3 + 2] = acc[p + 2] / l;
  }
  return out;
}
