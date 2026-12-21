import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadGraph, type RoadInput } from '../src/sim/network';
import { planUtilityGrid, type UGBuilding } from '../src/utilityGrid';

/**
 * A small world: a town with a tall core and houses round it west of a 300 m river, a village east of it, a lake to the south, the thermal plant
 * out in the country to the west. Everything a real utility would do should come out of the plan.
 */
function world() {
  const roads: RoadInput[] = [{ id: 'county', cls: 'avenue', pts: [[-3900, 0], [3900, 0]] }, { id: 'plant-lane', cls: 'street', pts: [[-3500, -1150], [-3500, 0]] }];
  const B: UGBuilding[] = [];
  // town A: a 100 m grid from x -1600..-400, z -600..600; the blocks east of x -900 are the tall core
  for (let x = -1600; x <= -400; x += 100) roads.push({ id: 'ax' + x, cls: 'street', pts: [[x, -600], [x, 600]] });
  for (let z = -600; z <= 600; z += 100) if (z !== 0) roads.push({ id: 'az' + z, cls: 'street', pts: [[-1600, z], [-400, z]] });
  for (let x = -1550; x < -400; x += 100) for (let z = -550; z < 600; z += 100) {
    const core = x > -900 && Math.abs(z) < 300;
    for (const [dx, dz] of core ? [[0, 0]] : [[-22, -22], [22, -22], [-22, 22], [22, 22]]) B.push({ x: x + dx, z: z + dz, w: core ? 50 : 12, d: core ? 50 : 10, h: core ? 90 : 7 });
  }
  // village B east of the river
  for (let x = 2000; x <= 2400; x += 100) roads.push({ id: 'bx' + x, cls: 'street', pts: [[x, -200], [x, 200]] });
  for (let z = -200; z <= 200; z += 100) if (z !== 0) roads.push({ id: 'bz' + z, cls: 'street', pts: [[2000, z], [2400, z]] });
  for (let x = 2050; x < 2400; x += 100) for (let z = -150; z < 200; z += 100) for (const [dx, dz] of [[-22, -22], [22, -22], [-22, 22], [22, 22]]) B.push({ x: x + dx, z: z + dz, w: 24, d: 18, h: 12 });   // a market town: three-storey blocks
  const graph = buildRoadGraph(roads);
  const water = (x: number, z: number): boolean => (x > 900 && x < 1200) || z > 1700;
  const ground = (x: number, z: number): number => 20 + x * 0.002 - z * 0.004;
  const inBuilding = (x: number, z: number, m: number): boolean => B.some((b) => Math.abs(b.x - x) < b.w / 2 + m && Math.abs(b.z - z) < b.d / 2 + m);
  const onRoad = (x: number, z: number, m: number): boolean => { const e = graph.nearestEdge(x, z, 40); return !!e && e.d < e.edge.half + m; };
  return {
    B, graph, water, ground,
    plan: () => planUtilityGrid({
      graph, buildings: B, ground, water,
      siteFree: (x, z, r) => !water(x, z) && !onRoad(x, z, r * 0.6) && !inBuilding(x, z, r * 0.8),
      standFree: (x, z) => !onRoad(x, z, 0.4) && !inBuilding(x, z, 0.5),
      plants: [{ id: 'plant', kind: 'thermal', x: -3500, z: -1250, mw: 1200 }],
      windHint: [-2600, 1100],
      bounds: { x0: -4000, z0: -2000, x1: 4000, z1: 2000 },
    }),
  };
}

test('power: plant → substations by open-country lines, underground into the core, poles only where they belong', () => {
  const w = world(), g = w.plan(), P = g.power;
  console.log(JSON.stringify(g.stats));
  assert.ok(P.substations.filter((s) => s.kind === 'bulk').length >= 1, 'the main town has a substation');
  assert.ok(P.substations.some((s) => s.x > 1300), 'the town across the river has its own substation');
  assert.ok(P.poles.filter((p) => p.x > 1950 && p.x < 2450 && Math.abs(p.z) < 250).length >= 10, 'the town across the river has its poles');
  for (const s of P.substations) assert.ok(s.mw <= 60, `${s.id} carries ${s.mw} MW`);
  // no lattice tower in the built-up area: none with two buildings within 70 m
  for (const t of P.towers) assert.ok(w.B.filter((b) => Math.hypot(b.x - t.x, b.z - t.z) < 70).length < 2, `tower at ${t.x | 0},${t.z | 0} stands in town`);
  for (const t of P.towers) assert.ok(!w.water(t.x, t.z), 'no tower in the water');
  // every tower carries wires
  const wired = new Set(P.spans.flat());
  assert.ok(P.towers.every((_, i) => wired.has(i)), 'a tower with no wires');
  assert.ok(P.lines.some((l) => l.kind === 'overhead'), 'overhead in the country');
  for (const l of P.lines) if (l.kind === 'overhead') for (const q of l.pts) assert.ok(w.B.filter((b) => Math.hypot(b.x - q[0], b.z - q[1]) < 60).length < 2, 'an overhead line through town');
  assert.ok(P.towers.some((t) => t.kind === 'river'), 'the 300 m river is crossed by tall towers on its banks');
  // spans: none longer than a river crossing, none across the town
  for (const [a, b] of P.spans) assert.ok(Math.hypot(P.towers[a].x - P.towers[b].x, P.towers[a].z - P.towers[b].z) < 720);
  // distribution: poles in the suburbs and the village, none in the tall core (it is underground, with vault lids)
  assert.ok(P.poles.length > 40);
  for (const p of P.poles) assert.ok(!w.B.some((b) => b.h > 60 && Math.hypot(b.x - p.x, b.z - p.z) < 40), 'pole in the core');
  assert.ok(g.covers.some((c) => c.kind === 'electric'), 'vault lids in the core');
  assert.ok(P.wires.length > P.poles.length * 0.7, 'poles are wired together');
  assert.ok(P.turbines.length >= 4, 'a wind farm on the open land');
});

test('water and sewer: treatment works on the shore, mains, hydrants, gravity sewers with manholes and inlets', () => {
  const w = world(), g = w.plan();
  assert.ok(g.water.plant && g.sewer.plant, 'both treatment works are sited');
  assert.ok(g.water.intake && w.water(...g.water.intake), 'the intake is in the water');
  assert.ok(Math.hypot(g.water.plant!.x - g.sewer.plant!.x, g.water.plant!.z - g.sewer.plant!.z) >= 1800, 'the sewage works is well away from the intake');
  assert.ok(g.water.hydrants.length > 30 && g.water.mainKm > 5);
  const mh = g.covers.filter((c) => c.kind === 'sewer');
  assert.ok(mh.length > 60, 'manholes');
  // along every town street there is a manhole at most ~100 m from any point of it
  for (let x = -1600; x <= -400; x += 100) for (let z = -600; z <= 600; z += 25) assert.ok(mh.some((m) => Math.hypot(m.x - x, m.z - z) < 60), `no manhole near ${x},${z}`);
  assert.ok(g.inlets.length > 100, 'kerb inlets');
  assert.ok(g.sewer.outfalls.length >= 1, 'storm water reaches the water');
});
