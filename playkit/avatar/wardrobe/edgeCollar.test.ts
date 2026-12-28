import test from 'node:test'; import assert from 'node:assert/strict'; import { BAND_ROWS, neckEdge, neckRing, sewBand, sewCollar, ROWS } from './edgeCollar'; import type { Edge } from './edgeTrim';
/** a jacket's neck edge: a ring round a neck at (0, 1.42, 0), its front running down and away */
const N = 48, pos: number[] = [], nor: number[] = []; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, z = -Math.cos(a) * 0.08; pos.push(Math.sin(a) * 0.1, 1.41 - Math.max(0, z) * 1.2, z); nor.push(0, 1, 0); }
const id = Int32Array.from({ length: N }, (_, i) => i), edges: Edge[] = Array.from({ length: N }, (_, i) => [(i + N - 1) % N, (i + 1) % N] as const), neck = { x: 0, y: 1.45, z: 0 };
test('the edge is found from one collarbone round the nape to the other, in order and even on both sides', () => {
  const l = neckEdge(pos, edges, id, neck)!; assert.ok(l.length > 25 && l.length < N); for (let i = 1; i < l.length; i++) assert.equal(Math.abs(l[i] - l[i - 1]) % (N - 2), 1);
  assert.ok(Math.abs(pos[l[0] * 3] + pos[l[l.length - 1] * 3]) < 0.02); assert.equal(neckEdge(pos, edges.map(() => null), id, neck), null);
});
test('the collar is sewn to the edge, stands at the nape, folds outward, stays clear of the neck and shrinks to the lapels', () => {
  const l = neckEdge(pos, edges, id, neck)!, c = sewCollar(pos, nor, l, neck), P = (i: number, r: number): number[] => [0, 1, 2].map((k) => c.pos[(i * ROWS + r) * 3 + k]), mid = l.length >> 1;
  for (let i = 0; i < l.length; i++) { const p = P(i, 0), e = [0, 1, 2].map((k) => pos[l[i] * 3 + k]); assert.ok(Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2]) < 0.004); assert.equal(c.from[i * ROWS + 3], l[i]); for (let r = 0; r < ROWS; r++) { const q = P(i, r); assert.ok(q.every(Number.isFinite) && Math.hypot(q[0], q[2]) > 0.06); } }
  assert.ok(P(mid, 2)[1] - P(mid, 0)[1] > 0.024 && P(0, 2)[1] - P(0, 0)[1] < 0.012); assert.ok(Math.hypot(P(mid, 4)[0], P(mid, 4)[2]) > Math.hypot(P(mid, 0)[0], P(mid, 0)[2]) + 0.02);
});
test('a standing band goes once round a closed neck, covers a ragged cut and is level on top; an open front has none', () => {
  const M = 40, at: number[] = []; for (let i = 0; i < M; i++) { const a = i / M * Math.PI * 2; at.push(Math.sin(a) * 0.06, 1.47 + (i % 2 ? 0.003 : -0.003), -Math.cos(a) * 0.06); }
  const own = Int32Array.from({ length: M }, (_, i) => i), ring: Edge[] = Array.from({ length: M }, (_, i) => [(i + M - 1) % M, (i + 1) % M] as const), l = neckRing(at, ring, own, neck)!; assert.equal(l.length, M);
  const c = sewBand(at, l, neck), y = (i: number, r: number): number => c.pos[(i * BAND_ROWS + r) * 3 + 1], tops = l.map((_, i) => y(i, 2)); assert.ok(Math.max(...tops) - Math.min(...tops) < 0.001);
  l.forEach((j, i) => { assert.ok(y(i, 0) < at[j * 3 + 1] && y(i, 2) > at[j * 3 + 1] + 0.015); assert.equal(c.from[i * BAND_ROWS], j); });
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(c.pos[k] - c.pos[M * BAND_ROWS * 3 + k]) < 1e-6);                  // the ends meet
  assert.equal(neckRing(at, ring.map((e, i) => (i === M / 2 ? null : e)), own, neck), null);
});
