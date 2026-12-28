// Clothes are cut out of the body triangle by triangle, so a neckline or a jacket's front starts as a saw's edge. These make it a tailor's: every open edge
// is smoothed along itself (straight runs straighten, the curve and its length stay), and scraps too small to be cloth are thrown away.

/** points at the same place are one point (a texture seam splits a body's vertices, and a split is not an edge of the cloth) */
export function weld(pos: ArrayLike<number>, n: number): Int32Array {
  const at = new Map<string, number>(), id = new Int32Array(n);
  for (let j = 0; j < n; j++) { const k = `${Math.round(pos[j * 3] * 2e4)},${Math.round(pos[j * 3 + 1] * 2e4)},${Math.round(pos[j * 3 + 2] * 2e4)}`, h = at.get(k); if (h === undefined) { at.set(k, j); id[j] = j; } else id[j] = h; }
  return id;
}
/** for every point on an open edge, the two beside it along that edge; null elsewhere, and where edges meet */
export type Edge = readonly [number, number] | null;
export function openEdges(tris: ArrayLike<number>, id: Int32Array): Edge[] {
  const seen = new Map<number, number>(), M = id.length, beside: number[][] = Array.from({ length: M }, () => []);
  for (let k = 0; k < tris.length; k += 3) for (let q = 0; q < 3; q++) { const a = id[tris[k + q]], b = id[tris[k + (q + 1) % 3]]; if (a === b) continue; const e = Math.min(a, b) * M + Math.max(a, b); seen.set(e, (seen.get(e) ?? 0) + 1); }
  for (const [e, c] of seen) if (c === 1) { const a = Math.floor(e / M), b = e % M; beside[a].push(b); beside[b].push(a); }
  return beside.map((l) => (l.length === 2 ? [l[0], l[1]] as const : null));
}
/** smooth `f` (three numbers a point) along the open edges. Out and back a little further each pass, so a loop keeps its size */
export function smoothAlong(f: Float32Array, edges: (readonly [number, number] | null)[], id: Int32Array, passes = 40): void {
  const on: number[] = []; edges.forEach((e, j) => { if (e) on.push(j); }); const next = new Float32Array(on.length * 3);
  for (let p = 0; p < passes; p++) {
    const s = p % 2 ? -0.53 : 0.5;
    on.forEach((j, i) => { const [a, b] = edges[j]!; for (let c = 0; c < 3; c++) next[i * 3 + c] = f[j * 3 + c] + ((f[a * 3 + c] + f[b * 3 + c]) / 2 - f[j * 3 + c]) * s; });
    on.forEach((j, i) => { for (let c = 0; c < 3; c++) f[j * 3 + c] = next[i * 3 + c]; });
  }
  for (let j = 0; j < id.length; j++) if (id[j] !== j && edges[id[j]]) for (let c = 0; c < 3; c++) f[j * 3 + c] = f[id[j] * 3 + c];
}
/** true for each triangle in a piece of fewer than `least` triangles */
export function scraps(tris: ArrayLike<number>, id: Int32Array, least = 24): Uint8Array {
  const up = Int32Array.from(id, (_, j) => j), top = (j: number): number => { while (up[j] !== j) { up[j] = up[up[j]]; j = up[j]; } return j; }, T = tris.length / 3, size = new Map<number, number>(), out = new Uint8Array(T);
  for (let t = 0; t < T; t++) { const a = top(id[tris[t * 3]]); up[top(id[tris[t * 3 + 1]])] = a; up[top(id[tris[t * 3 + 2]])] = a; }
  for (let t = 0; t < T; t++) { const a = top(id[tris[t * 3]]); size.set(a, (size.get(a) ?? 0) + 1); }
  for (let t = 0; t < T; t++) out[t] = size.get(top(id[tris[t * 3]]))! < least ? 1 : 0;
  return out;
}
/** `out`: how far each point must move out. Every point keeps at least its own, and the rest rise to meet them in an even slope */
/** `small`: what is no wider than this many points across is the body's own detail (a nipple, a navel, the notch of a collarbone), which cloth spans */
export function letOut(out: Float32Array, tris: ArrayLike<number>, id: Int32Array, passes = 8, small = 0): void {
  const M = id.length, near: Set<number>[] = Array.from({ length: M }, () => new Set()), need = new Float32Array(M);
  for (let k = 0; k < tris.length; k += 3) for (let q = 0; q < 3; q++) { const a = id[tris[k + q]], b = id[tris[k + (q + 1) % 3]]; if (a !== b) { near[a].add(b); near[b].add(a); } }
  for (let j = 0; j < M; j++) need[id[j]] = Math.max(need[id[j]], out[j]);
  if (small) {                                                              // shrink each patch by that many points, then grow what is left back
    const turn = (pick: (a: number, b: number) => number): void => { const was = need.slice(); for (let j = 0; j < M; j++) for (const q of near[j]) need[j] = pick(need[j], was[q]); };
    for (let p = 0; p < small; p++) turn(Math.min); for (let p = 0; p < small; p++) turn(Math.max);
  }
  let now = need.slice(); if (!need.some((v) => v > 0)) { out.fill(0); return; }
  for (let p = 0; p < passes; p++) { const next = now.slice(); for (let j = 0; j < M; j++) { if (!near[j].size) continue; let s = 0; for (const q of near[j]) s += now[q]; next[j] = Math.max(need[j], now[j] * 0.4 + s / near[j].size * 0.6); } now = next; }
  for (let j = 0; j < M; j++) out[j] = now[id[j]];
}

interface Four { getComponent(i: number, c: number): number; setComponent(i: number, c: number, v: number): unknown }
/** The body's skin follows its bones a little differently at every point, so an edge that is a line at rest is a saw again once an arm comes down.
 *  An edge follows the bones the way its neighbourhood does: each point's four strongest pulls, evened out along the edge */
export function followAlong(bone: Four, pull: Four, edges: (readonly [number, number] | null)[], id: Int32Array, passes = 14): void {
  const on: number[] = []; edges.forEach((e, j) => { if (e) on.push(j); });
  const read = (j: number): Map<number, number> => { const m = new Map<number, number>(); for (let c = 0; c < 4; c++) { const w = pull.getComponent(j, c); if (w > 0) m.set(bone.getComponent(j, c), (m.get(bone.getComponent(j, c)) ?? 0) + w); } return m; };
  let now = new Map<number, Map<number, number>>(); for (const j of on) for (const q of [j, ...edges[j]!]) if (!now.has(q)) now.set(q, read(q));
  for (let p = 0; p < passes; p++) { const next = new Map(now); for (const j of on) { const m = new Map<number, number>(); for (const [q, k] of [[j, 0.5], [edges[j]![0], 0.25], [edges[j]![1], 0.25]]) for (const [b, w] of now.get(q)!) m.set(b, (m.get(b) ?? 0) + w * k); next.set(j, m); } now = next; }
  for (let j = 0; j < id.length; j++) { if (!edges[id[j]]) continue; const top = [...now.get(id[j])!].sort((a, b) => b[1] - a[1]).slice(0, 4), all = top.reduce((s, t) => s + t[1], 0); for (let c = 0; c < 4; c++) { bone.setComponent(j, c, top[c]?.[0] ?? 0); pull.setComponent(j, c, top[c] ? top[c][1] / all : 0); } }
}

/**
 * Cloth pulled across a body: how far each point moves (x, y, z), in or out along the way its surroundings face, so that a swelling smaller than `reach` metres is spanned, not
 * copied, without going further in than `slack` allows. `worn`: where the cloth is; `move`: 1 where it may move at all. Measured in metres and by area,
 * (The way a point itself faces is no use: round a small thing the normals fan out, and moving along them only makes it fatter.) Counted not from point to point: a body's points stand 3 mm apart round a nipple and 15 mm apart beside it, and counted in points the small thing is the big one.
 */
export function spanAcross(worn: Float32Array, nor: ArrayLike<number>, slack: Float32Array, move: Uint8Array, tris: ArrayLike<number>, id: Int32Array, reach = 0.022, passes = 2): Float32Array {
  const M = id.length, area = new Float32Array(M), gone = new Float32Array(M), way = new Float32Array(M * 3), move3 = new Float32Array(M * 3), at = worn.slice(), far = reach * 2, cells = new Map<string, number[]>(), cell = (v: number): number => Math.floor(v / far);
  for (let k = 0; k < tris.length; k += 3) {
    const [a, b, c] = [tris[k] * 3, tris[k + 1] * 3, tris[k + 2] * 3], u = [0, 1, 2].map((q) => worn[b + q] - worn[a + q]), v = [0, 1, 2].map((q) => worn[c + q] - worn[a + q]);
    const s = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 6; for (let q = 0; q < 3; q++) area[id[tris[k + q]]] += s;
  }
  for (let j = 0; j < M; j++) if (area[j] > 0) { const key = `${cell(worn[j * 3])},${cell(worn[j * 3 + 1])},${cell(worn[j * 3 + 2])}`; let l = cells.get(key); if (!l) cells.set(key, l = []); l.push(j); }
  const about = new Map<number, number[]>();
  for (let j = 0; j < M; j++) {
    if (id[j] !== j || !move[j]) continue; const [x, y, z] = [cell(worn[j * 3]), cell(worn[j * 3 + 1]), cell(worn[j * 3 + 2])], l: number[] = [];
    for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (let m = -1; m < 2; m++) for (const q of cells.get(`${x + i},${y + k},${z + m}`) ?? []) {
      // (the same side of the body only)
      const r = (worn[q * 3] - worn[j * 3]) ** 2 + (worn[q * 3 + 1] - worn[j * 3 + 1]) ** 2 + (worn[q * 3 + 2] - worn[j * 3 + 2]) ** 2; if (r > far * far || nor[q * 3] * nor[j * 3] + nor[q * 3 + 1] * nor[j * 3 + 1] + nor[q * 3 + 2] * nor[j * 3 + 2] < 0.2) continue;
      l.push(q, area[q] * Math.exp(-r / (reach * reach)));
    }
    for (let k = 0; k < l.length; k += 2) for (let c = 0; c < 3; c++) way[j * 3 + c] += nor[l[k] * 3 + c] * l[k + 1];
    const n = Math.hypot(way[j * 3], way[j * 3 + 1], way[j * 3 + 2]) || 1; for (let c = 0; c < 3; c++) way[j * 3 + c] /= n;
    about.set(j, l);
  }
  for (let p = 0; p < passes; p++) {
    for (const [j, l] of about) { let s = 0, w = 0; for (let k = 0; k < l.length; k += 2) { const q = l[k] * 3; w += l[k + 1]; for (let c = 0; c < 3; c++) s += (at[q + c] - at[j * 3 + c]) * way[j * 3 + c] * l[k + 1]; } if (w) gone[j] = Math.max(-Math.max(0, slack[j]), gone[j] + s / w); }
    for (const j of about.keys()) for (let c = 0; c < 3; c++) at[j * 3 + c] = worn[j * 3 + c] + way[j * 3 + c] * gone[j];
  }
  for (let j = 0; j < M; j++) for (let c = 0; c < 3; c++) move3[j * 3 + c] = way[id[j] * 3 + c] * gone[id[j]];
  return move3;
}
