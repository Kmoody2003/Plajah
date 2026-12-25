import test from 'node:test';
import assert from 'node:assert/strict';
import { dirtRelief, dirtWander, DirtStones, layDirt, RUT_T, type DirtStation } from '../src/dirtRoad';

const road = (flip = 1): DirtStation[] => Array.from({ length: 21 }, (_, i) => ({ l: [-2.6 * flip, 10, i * 7], m: [0, 10.1, i * 7], r: [2.6 * flip, 10, i * 7], s: i * 7, k: 1 }));

test('the ruts are real hollows between raised soil, flush at the edges, never under the bed', () => {
  let deepest = 0;
  for (let s = 0; s < 900; s += 1.7) {
    const w = dirtWander(s), rut = dirtRelief(w + RUT_T, s), crown = dirtRelief(w, s);
    deepest = Math.max(deepest, crown - rut);
    assert.ok(crown - rut > 0.03, `flat at ${s}`);
    assert.ok(Math.abs(dirtRelief(1, s)) < 0.004 && Math.abs(dirtRelief(-1, s)) < 0.004);
    for (let t = -1; t <= 1; t += 0.05) { const h = dirtRelief(t, s); assert.ok(h >= -0.02 && h < 0.14); }
  }
  assert.ok(deepest > 0.07);
});

test('the mesh faces up either way round, stays on its stations at the edges, and lies flat in a mouth', () => {
  for (const f of [1, -1]) {
    const m = layDirt(road(f)); let up = 0;
    for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.idx[i + k] * 3), P = m.pos; const ny = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]); if (ny > 0) up++; }
    assert.equal(up, m.idx.length / 3);
    assert.ok(m.pos.every(Number.isFinite));
  }
  const flat = layDirt(road().map((q) => ({ ...q, k: 0 })));
  for (let i = 1; i < flat.pos.length; i += 3) assert.ok(flat.pos[i] >= 10 - 1e-9 && flat.pos[i] <= 10.1 + 1e-9);
});

test('stones lie on the road near the camera, and the same ones come back', () => {
  const d = new DirtStones(); d.add(road()); d.update(0, 11, 70, 0); const n = d.mesh.count; assert.ok(n > 200, `${n}`);
  const y = Array.from({ length: n }, (_, i) => d.mesh.instanceMatrix.array[i * 16 + 13]); assert.ok(y.every((v) => v > 9.97 && v < 10.3));
  d.update(5000, 11, 5000, 0); assert.equal(d.mesh.count, 0);
  d.update(0, 11, 70, 0); assert.equal(d.mesh.count, n);
});
