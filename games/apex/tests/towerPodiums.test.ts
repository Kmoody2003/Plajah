import test from 'node:test';
import assert from 'node:assert/strict';
import { growTowerBases, boxesOverlap, type TowerLot, type PodiumCityLot } from '../src/towerPodiums';

const tower = (id: string, x: number, z: number, w = 16, d = 14, h = 160, style = 'nyc_midtown_curtain'): TowerLot =>
  ({ id, x, z, rotY: 0, w, d, heightM: h, style, recipe: { params: { width: w, depth: d, floors: 42, baseStyle: 'marquee_lobby' } } });

test('separating-axis overlap', () => {
  assert.ok(boxesOverlap({ x: 0, z: 0, rotY: 0, hw: 5, hd: 5 }, { x: 9, z: 0, rotY: 0, hw: 5, hd: 5 }));
  assert.ok(!boxesOverlap({ x: 0, z: 0, rotY: 0, hw: 5, hd: 5 }, { x: 11, z: 0, rotY: 0, hw: 5, hd: 5 }));
  assert.ok(!boxesOverlap({ x: 0, z: 0, rotY: Math.PI / 4, hw: 5, hd: 5 }, { x: 13, z: 0, rotY: 0, hw: 5, hd: 5 }));
});

test('slender towers get a broad podium, the shaft keeps its size; never onto the road or a neighbour', () => {
  // a row of slender towers 70 m apart along a road at z = -30; one squeezed 22 m from a neighbour; one already stout
  const towers = [tower('A', 0, 0), tower('B', 70, 0), tower('C', 92, 0), tower('D', 160, 0, 40, 40, 90), tower('E', 230, 0, 18, 18, 200, 'cn_twisting_supertall')];
  for (let k = 0; k < 6; k++) towers.push(tower('T' + k, 300 + k * 80, 0));
  const items: PodiumCityLot[] = [];
  for (let x = -40; x <= 800; x += 12) for (let z = -20; z <= 40; z += 12) items.push({ kind: 'generic', x, z, rotY: 0, w: 8, d: 8 });
  const replaced = new Set<number>();
  const r = growTowerBases(towers, items, replaced, { blocked: (_x, z, rr) => Math.abs(z + 30) < 5 + rr });
  console.log('podiums', r.podiums.join(' '), '| traditional', r.traditional.join(' '), '| cleared', r.cleared.length);
  const A = towers[0];
  assert.ok(A.reshaped, 'A grew');
  if (A.reshaped === 'podium') {
    const p = A.recipe!.params as Record<string, number>;
    assert.ok(p.width > 16 && p.shaftScale < 1);
    assert.ok(Math.abs(p.width * p.shaftScale - 16) < 0.6 || Math.abs(p.depth * p.shaftScale - 14) < 0.6, 'shaft stays its own size');
    assert.ok(p.podiumFloors >= 3 && p.podiumFloors <= 5);
  }
  assert.ok(!towers[3].reshaped, 'D is already stout');
  assert.ok(!towers[4].reshaped, 'a twisting supertall keeps its designed base');
  // no grown base reaches the road band (z from -35 to -25, 3 m margin) and none overlaps another
  for (const t of towers) assert.ok(t.z - t.d / 2 > -25 + 2.9, t.id + ' reaches the road');
  for (let i = 0; i < towers.length; i++) for (let j = i + 1; j < towers.length; j++)
    assert.ok(!boxesOverlap({ x: towers[i].x, z: towers[i].z, rotY: 0, hw: towers[i].w / 2, hd: towers[i].d / 2 }, { x: towers[j].x, z: towers[j].z, rotY: 0, hw: towers[j].w / 2, hd: towers[j].d / 2 }), towers[i].id + ' overlaps ' + towers[j].id);
  assert.ok(r.cleared.length > 0);
  assert.ok(r.podiums.length + r.traditional.length >= 6);
});

test('traditional towers are wider and shorter, stepped', () => {
  const towers: TowerLot[] = []; for (let k = 0; k < 40; k++) towers.push(tower('W' + k, k * 120, 0));
  growTowerBases(towers, [], new Set(), { blocked: () => false });
  const trad = towers.filter((t) => t.reshaped === 'traditional');
  console.log('traditional', trad.length, 'of 40');
  assert.ok(trad.length >= 4 && trad.length <= 18);
  for (const t of trad) { const p = t.recipe!.params as Record<string, unknown>; assert.equal(p.shaftScale, 1); assert.equal(p.tiers, 4); assert.ok((p.floors as number) < 42 && t.w > 20); assert.ok(t.heightM <= 4 * Math.min(t.w, t.d) + 1e-6, `${t.id} ${t.heightM} m on ${t.w} m`); }
});
