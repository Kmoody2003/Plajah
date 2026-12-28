import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStrataWorld, strataReady, TOP_ERROR } from '../../../playkit/world/pjworld/strata';
import { CLUSTER_STRATA, readVertices, decodePJWorld, encodePJWorld, NO_GROUP, type PJMaterial, type PJWorld, type PJWorldPart } from '../../../playkit/world/pjworld/format';
import { visibleClusters, type PJView } from '../../../playkit/world/pjworld/cull';

const mat = { id: 'm', surface: 'plain' } as unknown as PJMaterial;
/** a closed lumpy ball: any crack between levels shows as an edge with one side */
function ball(n: number, at: [number, number, number], r = 10): PJWorldPart {
  const P: number[] = [], N: number[] = [], I: number[] = [], id = new Map<string, number>();
  const v = (x: number, y: number, z: number): number => { const k = `${x},${y},${z}`; let i = id.get(k); if (i !== undefined) return i; const l = Math.hypot(x, y, z), a = x / l, b = y / l, c = z / l, h = r * (1 + 0.06 * Math.sin(a * 9) * Math.cos(b * 7) + 0.02 * Math.sin(c * 31)); id.set(k, i = P.length / 3); P.push(at[0] + a * h, at[1] + b * h, at[2] + c * h); N.push(a, b, c); return i; };
  for (let f = 0; f < 6; f++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = (a: number, b: number): number => { const u = a * 2 - n, w = b * 2 - n, s = f & 1 ? n : -n, ax = f >> 1; return ax === 0 ? v(s, u, w) : ax === 1 ? v(w, s, u) : v(u, w, s); };
    const a = q(i, j), b = q(i + 1, j), c = q(i + 1, j + 1), d = q(i, j + 1); if (f & 1) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c); }
  return { object: 'ball', level: 0, material: 'm', castShadow: true, positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(I) };
}
/** everything in view, seen from `d` metres away */
const from = (c: [number, number, number], px = 1): PJView => ({ viewProj: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 1], camera: c, shadow: true, pixelScale: 1000, maxErrorPx: px });
function drawn(w: PJWorld, v: PJView): { tris: number; open: number } {
  const u = new Uint32Array(w.clusters), f = readVertices(w).f, e = new Map<string, number>(); let tris = 0;
  for (const c of visibleClusters(w, v)) { const o = c * 16; tris += u[o + 10]; for (let t = 0; t < u[o + 10]; t++) { const k = w.triangles[u[o + 9] + t], p = [k & 255, (k >> 8) & 255, (k >> 16) & 255].map((i) => { const q = (u[o + 8] + i) * 8; return `${f[q]},${f[q + 1]},${f[q + 2]}`; });
    for (let i = 0; i < 3; i++) { const a = p[i], b = p[(i + 1) % 3]; if (a === b) continue; const key = a < b ? a + '|' + b : b + '|' + a; e.set(key, (e.get(key) ?? 0) + (a < b ? 1 : -1)); } } }
  return { tris, open: [...e.values()].filter((x) => x !== 0).length };
}

test('detail falls with distance, and no mix of levels ever leaves a crack', async () => {
  await strataReady; const w = buildStrataWorld('t', [ball(48, [0, 0, 0])], [mat]); let last = Infinity; const seen: number[] = [];
  for (const d of [12, 14, 18, 25, 40, 80, 160, 400, 1500, 6000]) { const r = drawn(w, from([d, d * 0.2, 0])); assert.equal(r.open, 0, `cracks at ${d} m`); assert.ok(r.tris <= last * 1.02, `${r.tris} after ${last} at ${d} m`); last = r.tris; seen.push(r.tris); }
  assert.ok(seen[0] > 5000, String(seen)); assert.ok(seen.at(-1)! < 600, String(seen));
  for (let i = 0; i < 40; i++) { const a = i * 2.4, d = 10.5 + (i % 9) * 3, r = drawn(w, from([Math.cos(a) * d, Math.sin(a * 1.7) * 6, Math.sin(a) * d], 0.4 + (i % 5))); assert.equal(r.open, 0); }
});
test('groups only get bigger and coarser on the way up; the file keeps them', async () => {
  await strataReady; const w = decodePJWorld(encodePJWorld(buildStrataWorld('t', [ball(24, [5, 0, 0]), { ...ball(12, [60, 0, 0]), object: 'other' }], [mat]))), u = new Uint32Array(w.clusters); let finest = 0, tops = 0;
  for (let c = 0; c < w.clusterCount; c++) { const o = c * 16; assert.ok(u[o + 14] & CLUSTER_STRATA); const up = w.objects[u[o + 12]]; if (up.errors[0] >= TOP_ERROR * 0.99) tops++; if (u[o + 13] === NO_GROUP) { finest += u[o + 10]; continue; }
    const me = w.objects[u[o + 13]]; assert.ok(up.errors[0] >= me.errors[0]); const d = Math.hypot(...[0, 1, 2].map((k) => up.sphere[k] - me.sphere[k])); assert.ok(d + me.sphere[3] <= up.sphere[3] * 1.0001, 'the ball above holds the ball below'); }
  assert.equal(finest, 24 * 24 * 12 + 12 * 12 * 12); assert.ok(tops > 0);
});
test('a tower of separate boxes thins out too: small pieces go first, and the walls stay', async () => {
  await strataReady; const P: number[] = [], N: number[] = [], I: number[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number): void => { for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, half = [w / 2, h / 2, d / 2], at = [x, y, z], o = P.length / 3; for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = [0, 0, 0]; v[a] = at[a] + s * half[a]; v[b] = at[b] + p * half[b]; v[c] = at[c] + q * half[c]; const n = [0, 0, 0]; n[a] = s; P.push(...v); N.push(...n); } if (s > 0) I.push(o, o + 1, o + 2, o, o + 2, o + 3); else I.push(o, o + 2, o + 1, o, o + 3, o + 2); } };
  box(0, 40, 0, 20, 80, 20); for (let f = 0; f < 24; f++) for (let i = 0; i < 12; i++) { box(-9 + i * 1.6, 2 + f * 3.2, 10.1, 1, 0.15, 0.3); box(-9 + i * 1.6, 2 + f * 3.2, -10.1, 1, 0.15, 0.3); }
  const w = buildStrataWorld('t', [{ object: 'b', level: 0, material: 'm', castShadow: true, positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(I) }], [mat]);
  const near = drawn(w, from([0, 40, 14])).tris, mid = drawn(w, from([0, 40, 1200])).tris, far = drawn(w, from([0, 40, 6000])), all = I.length / 3;
  assert.ok(near > all * 0.95, `${near} of ${all}`); assert.ok(mid < all * 0.55, `${mid}`); assert.ok(far.tris < 400, `${far.tris}`); assert.ok(far.tris >= 12);
});
