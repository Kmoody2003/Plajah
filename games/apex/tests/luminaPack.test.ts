import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildIronportTowerWave, castsShadow } from '../src/ironportTowerMeshBuilder';

const T = (JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/lumina_city.json', import.meta.url), 'utf8')) as { towers: { x: number; y: number; z: number }[] }).towers;
const key = (t: { x: number; z: number }): string => `${Math.floor(t.x / 320)},${Math.floor(t.z / 320)}`;
const some = [...new Set(T.map(key))].slice(0, 3), list = T.filter((t) => some.includes(key(t)));
const build = (pack: boolean) => buildIronportTowerWave({ entries: list as never, groundYs: list.map((t) => t.y), partTier: 'low', lodProfile: 'high', cellSize: 320, suffix: 't', lod: 2, numbers: list.map((_, i) => i), pack });

/** every corner of every triangle as one number, whatever order the triangles come in */
const sum = (pos: Float32Array, ids: Float32Array, ix: Uint32Array, from = 0, n = ix.length): number => { let s = 0; for (let i = from; i < from + n; i++) { const v = ix[i]; s += pos[v * 3] * 1.7 + pos[v * 3 + 1] * 3.1 + pos[v * 3 + 2] * 0.9 + ids[v] * 13; } return s; };

test("a packed wave holds the same triangles as its separate chunks, per material and block, casters first", () => {
  const a = build(false), p = build(true).pack!;
  assert.equal(p.ranges.length, a.chunks.length);
  assert.equal(p.indices.length, a.chunks.reduce((n, c) => n + c.indices.length, 0));
  let at = 0;
  for (const r of p.ranges) {
    const c = a.chunks.find((q) => q.key === `${r.cell}|${r.matId}`)!;
    assert.equal(r.start, at); assert.equal(r.count, c.indices.length); at += r.count;
    const x = sum(p.positions, p.ids!, p.indices, r.start, r.count), y = sum(c.positions, c.ids!, c.indices);
    assert.ok(Math.abs(x - y) <= Math.abs(y) * 1e-9, `${c.key}: ${x} vs ${y}`);
    assert.equal(r.start < p.casters, castsShadow(r.matId), r.matId);
    // its sphere holds every vertex
    for (let i = r.start; i < r.start + r.count; i += 7) { const v = p.indices[i] * 3, [sx, sy, sz, sr] = r.sphere; assert.ok(Math.hypot(p.positions[v] - sx, p.positions[v + 1] - sy, p.positions[v + 2] - sz) <= sr + 0.01); }
  }
  // a block's ranges are whole: blanking them blanks the block and nothing else
  assert.deepEqual(new Set(p.ranges.map((r) => r.cell)), new Set(some));
});
