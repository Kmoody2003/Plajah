// playkit/world/pjworld/strata.ts
//
// Strata for the Plajah world renderer: detail chosen cluster by cluster on the graphics card, without cracks and without the game thread.
//
// A mesh is cut into clusters; neighbouring clusters are taken in groups, each group is simplified to about half with its rim held still, and the result
// is cut into clusters again; and so on up. Any mix of levels fits together as long as a whole group switches at once. So the unit that switches is the
// group, and a group is written as an entry of the object table (a ball and an error in metres):
//     a cluster is drawn when the group it is IN is too coarse for this view, and the group it came OUT of is good enough.
// Every cluster of a group asks the same question of the same numbers, so they always agree. Balls and errors only grow on the way up, so exactly one
// level is drawn everywhere. No three.js here.
import { MeshoptClusterizer, MeshoptSimplifier } from 'meshoptimizer';
import { buildPJWorld, pjWorldReady, MAX_CLUSTER_TRIANGLES, MAX_CLUSTER_VERTICES, type PJMaterial, type PJWorld, type PJWorldPart } from './format';

export const strataReady: Promise<void> = Promise.all([pjWorldReady, MeshoptSimplifier.ready]).then(() => undefined);
/** the error of the group nothing was made from: always too coarse, so the last level is drawn however far away it is */
export const TOP_ERROR = 1e30;

export interface PJStrataOptions {
  /** clusters simplified together (8) */
  group?: number;
  /** how much a normal turning by one unit counts, in metres of a metre-sized part (0.35) */
  normalWeight?: number;
  /** the same for the uv (0.05) */
  uvWeight?: number;
}
interface Node { idx: Uint32Array; from: number }
interface Ball { x: number; y: number; z: number; r: number }

function around(a: Ball, b: Ball): Ball {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); if (d + b.r <= a.r) return a; if (d + a.r <= b.r) return b;
  const r = (d + a.r + b.r) / 2, u = (r - a.r) / d; return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u, r: r * (1 + 1e-6) };
}

/** put clusters that lie near each other next to each other (along a space-filling curve) */
function nearest(sets: number[][], now: Node[], pos: Float32Array): void {
  const at = sets.map(([i]) => { const v = now[i].idx[0] * 3; return [pos[v], pos[v + 1], pos[v + 2]]; }), lo = [0, 1, 2].map((k) => at.reduce((m, p) => Math.min(m, p[k]), Infinity)), hi = [0, 1, 2].map((k) => at.reduce((m, p) => Math.max(m, p[k]), -Infinity));
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, key = at.map((p) => { const q = p.map((v, k) => Math.min(1023, Math.floor((v - lo[k]) / span * 1024))); let c = 0; for (let b = 9; b >= 0; b--) c = c * 8 + (((q[0] >> b) & 1) << 2 | ((q[1] >> b) & 1) << 1 | ((q[2] >> b) & 1)); return c; });
  const order = sets.map((_, i) => i).sort((a, b) => key[a] - key[b]), copy = order.map((i) => sets[i]); copy.forEach((s, i) => { sets[i] = s; });
}

/** Loose pieces (a window sill, a vent: nothing outside this group touches them) go, smallest first, until the goal is met. `size` = the widest one that
 *  went, in metres: the error, so a piece only disappears once it is smaller than the limit on screen. */
function dropLoose(idx: Uint32Array, same: Uint32Array, lock: Uint8Array, pos: Float32Array, goal: number): { idx: Uint32Array; size: number } | null {
  const up = new Map<number, number>(), root = (v: number): number => { let r = v; while (up.get(r) !== r) r = up.get(r)!; while (up.get(v) !== r) { const n = up.get(v)!; up.set(v, r); v = n; } return r; };
  for (const v of idx) if (!up.has(same[v])) up.set(same[v], same[v]);
  for (let t = 0; t < idx.length; t += 3) { const a = root(same[idx[t]]); up.set(root(same[idx[t + 1]]), a); up.set(root(same[idx[t + 2]]), root(a)); }
  const piece = new Map<number, { n: number; held: boolean; b: number[] }>();
  for (const v of idx) { const r = root(same[v]); let p = piece.get(r); if (!p) piece.set(r, p = { n: 0, held: false, b: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }); p.n++; if (lock[v]) p.held = true; for (let k = 0; k < 3; k++) { const x = pos[v * 3 + k]; if (x < p.b[k]) p.b[k] = x; if (x > p.b[k + 3]) p.b[k + 3] = x; } }
  const free = [...piece].filter(([, p]) => !p.held).map(([r, p]) => ({ r, n: p.n, size: Math.hypot(p.b[3] - p.b[0], p.b[4] - p.b[1], p.b[5] - p.b[2]) })).sort((a, b) => a.size - b.size);
  const gone = new Set<number>(); let left = idx.length, size = 0;
  for (const f of free) { if (left <= goal || left - f.n < 3) break; gone.add(f.r); left -= f.n; size = f.size; }
  return gone.size ? { idx: idx.filter((_, i) => !gone.has(root(same[idx[i - i % 3]]))), size } : null;
}

/** Build a world whose detail is chosen per cluster. `parts` are the finest meshes (level 0); each keeps its material, shadow flag and distance limit. */
export function buildStrataWorld(name: string, parts: PJWorldPart[], materials: PJMaterial[], o: PJStrataOptions = {}): PJWorld {
  const want = o.group ?? 8, out: PJWorldPart[] = [], groups = new Map<string, { sphere: [number, number, number, number]; error: number }>();
  parts.forEach((p, pi) => {
    if (!p.indices.length) return;
    const pos = p.positions, n = pos.length / 3, same = MeshoptSimplifier.generatePositionRemap(pos, 3), stride = p.uvs ? 5 : 3, attr = new Float32Array(n * stride);
    for (let v = 0; v < n; v++) { attr.set(p.normals.subarray(v * 3, v * 3 + 3), v * stride); if (p.uvs) { attr[v * 5 + 3] = p.uvs[v * 2]; attr[v * 5 + 4] = p.uvs[v * 2 + 1]; } }
    const wN = o.normalWeight ?? 0.35, wT = o.uvWeight ?? 0.05, weights = p.uvs ? [wN, wN, wN, wT, wT] : [wN, wN, wN], lock = new Uint8Array(n);
    const cut = (idx: Uint32Array, from: number): Node[] => { const m = MeshoptClusterizer.buildMeshlets(idx, pos, 3, MAX_CLUSTER_VERTICES, MAX_CLUSTER_TRIANGLES, 0.25), r: Node[] = [];
      for (let c = 0; c < m.meshletCount; c++) { const e = MeshoptClusterizer.extractMeshlet(m, c); r.push({ from, idx: Uint32Array.from(e.triangles, (t) => e.vertices[t]) }); } return r; };
    const made: { id: string; ball: Ball; error: number }[] = [], ballOf = (idx: Uint32Array): Ball => { const b = MeshoptClusterizer.computeClusterBounds(idx, pos, 3); return { x: b.centerX, y: b.centerY, z: b.centerZ, r: b.radius }; };
    const keep = (c: Node, into: number): void => { out.push({ ...p, level: 0, object: made[into].id, indices: c.idx, strata: c.from < 0 ? '' : made[c.from].id }); };
    const group = (ball: Ball, error: number): number => { const id = `${p.object}/${pi}/${made.length}`; made.push({ id, ball, error }); groups.set(id, { sphere: [ball.x, ball.y, ball.z, ball.r], error }); return made.length - 1; };
    let now = cut(p.indices, -1), top: Node[] = [];
    while (now.length > 1) {
      // neighbours: clusters that share an edge, by where its two ends are
      const edge = new Map<number, number[]>(), next: Map<number, number>[] = now.map(() => new Map());
      now.forEach((c, i) => { for (let t = 0; t < c.idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = same[c.idx[t + k]], b = same[c.idx[t + (k + 1) % 3]], key = a < b ? a * n + b : b * n + a, l = edge.get(key); if (!l) edge.set(key, [i]); else if (!l.includes(i)) l.push(i); } });
      for (const l of edge.values()) for (const a of l) for (const b of l) if (a !== b) next[a].set(b, (next[a].get(b) ?? 0) + 1);
      const mine = new Int32Array(now.length).fill(-1), sets: number[][] = [];
      for (let i = 0; i < now.length; i++) { if (mine[i] >= 0) continue; const g = [i], pull = new Map(next[i]); mine[i] = sets.length;
        while (g.length < want) { let best = -1, much = 0; for (const [c, w] of pull) if (mine[c] < 0 && w > much) { best = c; much = w; } if (best < 0) break; mine[best] = sets.length; g.push(best); for (const [c, w] of next[best]) pull.set(c, (pull.get(c) ?? 0) + w); }
        sets.push(g); }
      // clusters with no free neighbour left would never shrink: they join a group beside them, or one another
      const lone = sets.filter((g) => g.length === 1); if (lone.length > 1) { nearest(lone, now, pos); const rest = sets.filter((g) => g.length > 1); let bag: number[] = []; for (const [i] of lone) { bag.push(i); if (bag.length >= want) { rest.push(bag); bag = []; } } if (bag.length) rest.push(bag); sets.splice(0, sets.length, ...rest); }
      // a corner two groups meet at stays where it is
      const seen = new Int32Array(n).fill(-1), shared = new Uint8Array(n); sets.forEach((g, gi) => { for (const i of g) for (const v of now[i].idx) { const q = same[v]; if (seen[q] < 0) seen[q] = gi; else if (seen[q] !== gi) shared[q] = 1; } });
      for (let v = 0; v < n; v++) lock[v] = shared[same[v]];
      const after: Node[] = [];
      for (const g of sets) {
        const total = g.reduce((s, i) => s + now[i].idx.length, 0), all = new Uint32Array(total); let at = 0; for (const i of g) { all.set(now[i].idx, at); at += now[i].idx.length; }
        const goal = Math.floor(total / 6) * 3; let [less, err] = MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, attr, stride, weights, lock, goal, 1e10, ['Sparse', 'ErrorAbsolute']);
        if (less.length > goal * 1.15) { const d = dropLoose(less, same, lock, pos, goal); if (d) { less = d.idx; err = Math.max(err, d.size); } }
        if (less.length > total * 0.85 || !less.length) { for (const i of g) top.push(now[i]); continue; }      // no simpler without moving the rim: this is as coarse as it gets
        let ball: Ball | null = null, error = err; for (const i of g) { const c = now[i], b = c.from < 0 ? ballOf(c.idx) : made[c.from].ball; ball = ball ? around(ball, b) : b; if (c.from >= 0) error = Math.max(error, made[c.from].error * 1.0001); }
        const id = group(ball!, Math.max(error, 1e-5)); for (const i of g) keep(now[i], id); after.push(...cut(less, id));
      }
      now = after;
    }
    top.push(...now); if (top.length) { let ball: Ball | null = null; for (const c of top) { const b = c.from < 0 ? ballOf(c.idx) : made[c.from].ball; ball = ball ? around(ball, b) : b; } const id = group(ball!, TOP_ERROR); for (const c of top) keep(c, id); }
  });
  return buildPJWorld(name, out, materials, {}, groups);
}
