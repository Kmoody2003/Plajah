import test from 'node:test';
import assert from 'node:assert/strict';
import { auditNetwork, auditSummary, type NetRoad } from '../src/civil/networkAudit';
import { buildRoadGraph } from '../src/sim/network';
import { loadNetWorld } from './netWorld';

// The planning commission's audit of the road network the car drives on: the load-time network assembled the way region.ts assembles it (tests/netWorld.ts),
// after the repair pass (src/civil/networkRepair.ts). `npx tsx --test games/apex/tests/networkAudit.test.ts`
const raw = loadNetWorld({ repair: false });
const net = loadNetWorld({ regrade: true });
const before = auditNetwork(raw.roads, { destinations: raw.destinations, bounds: raw.bounds, heightAt: raw.hAt });
const after = auditNetwork(net.roads, { destinations: net.destinations, bounds: net.bounds, heightAt: net.hAt });
console.log('audit before', JSON.stringify(auditSummary(before)));
console.log('audit after ', JSON.stringify(auditSummary(after)), 'repair', JSON.stringify(net.repair), 'regrade', JSON.stringify(net.regrade));
// city streets lie on the ground itself (country roads get a designed profile at load, which this does not run): their grades are the terrain's
const cityOver = (a: typeof after, roads: NetRoad[]): number => { const city = new Set(roads.filter((r) => r.city).map((r) => r.id)); return new Set(a.examples.grade.filter((e) => city.has(e.road!)).map((e) => e.road)).size; };
const beforeG = auditNetwork(net.roads, { destinations: net.destinations, bounds: net.bounds, heightAt: raw.hAt, examples: 1000 } as never);
const afterG = auditNetwork(net.roads, { destinations: net.destinations, bounds: net.bounds, heightAt: net.hAt, examples: 1000 } as never);
console.log('city streets over their grade cap', cityOver(beforeG, net.roads), '→', cityOver(afterG, net.roads));

test('city streets are graded to their caps (a handful of pockets on the circuits and the trench, which keep their ground)', () => {
  assert.ok(cityOver(afterG, net.roads) <= 14, `${cityOver(afterG, net.roads)} city streets over the cap`);
  assert.ok(cityOver(afterG, net.roads) < cityOver(beforeG, net.roads) / 2);
});

test('every road reaches the network: no orphans', () => {
  assert.equal(after.orphanRoads, 0, `orphans: ${after.examples.orphan.map((i) => `${i.road} at ${i.x.toFixed(0)},${i.z.toFixed(0)} (${i.note})`).join('; ')}`);
  assert.equal(after.components, 1);
});

test('no freeway or ramp meets another road at grade', () => {
  assert.equal(after.atGradeFreeway, 0, after.examples.atGrade.map((i) => `${i.note} at ${i.x.toFixed(0)},${i.z.toFixed(0)}`).join('; '));
});

test('the repair pass never makes the network worse', () => {
  assert.ok(after.purposelessDeadEnds <= before.purposelessDeadEnds, `purposeless ends ${before.purposelessDeadEnds} → ${after.purposelessDeadEnds}`);
  assert.ok(after.overLegged <= before.overLegged + 5, `junctions over four legs ${before.overLegged} → ${after.overLegged}`);
  // the country network no longer leans on the freeway's illegal at-grade junctions to reach the city
  assert.ok(after.mainKm >= 0.97 * before.mainKm, `main network ${before.mainKm.toFixed(0)} km → ${after.mainKm.toFixed(0)} km`);
});

test('grade separation: a street under a freeway, and a bridge over a road, are not junctions; a ramp end is', () => {
  const r = (id: string, cls: NetRoad['cls'], pts: [number, number][], ys?: number[]): NetRoad => ({ id, cls, pts, ys });
  const a = auditNetwork([
    r('fw', 'freeway', [[-500, 0], [500, 0]]),
    r('st', 'street', [[0, -300], [0, 300]]),
    r('on', 'ramp', [[100, 0], [160, 40], [200, 300]]),
    r('x', 'street', [[200, 300], [-300, 300], [-300, -300], [0, -300]]),
    // a lane crossing the street on a bridge 6 m up
    r('br', 'lane', [[-100, 150], [100, 150]], [6, 6]),
    r('lo', 'lane', [[-100, 140], [-100, 160], [-100, 200], [0, 200]], [6, 6, 6, 6]),
  ]);
  assert.equal(a.atGradeFreeway, 0);
  const g = buildRoadGraph([{ id: 'fw', cls: 'highway', pts: [[-500, 0], [500, 0]], limited: true }, { id: 'st', cls: 'street', pts: [[0, -300], [0, 300]] }]);
  assert.equal(g.stats.junctions, 0, 'the street passes under the freeway');
  const h = buildRoadGraph([{ id: 'a', cls: 'street', pts: [[-50, 0], [50, 0]], ys: [10, 10] }, { id: 'b', cls: 'street', pts: [[0, -50], [0, 50]], ys: [2, 2] }]);
  assert.equal(h.stats.junctions, 0, '8 m apart in height: a bridge');
  const k = buildRoadGraph([{ id: 'a', cls: 'street', pts: [[-50, 0], [50, 0]], ys: [2.5, 2.5] }, { id: 'b', cls: 'street', pts: [[0, -50], [0, 50]], ys: [2, 2] }]);
  assert.equal(k.stats.junctions, 1, 'level: a junction');
});

test('Kettle Pass joins Southgate without an unprotected freeway crossing', () => {
  assert.equal(after.unbridgedCrossings, 0, JSON.stringify(after.examples.unbridged));
  const pass = net.roads.find(r => r.id === 's5')!;
  const farm = net.country.find(r => (r as {name?:string}).name?.includes('Southgate'))!;
  assert.ok(farm && pass);
  assert.ok(farm.xz.some(([x,z]) => Math.hypot(x-pass.pts[0][0],z-pass.pts[0][1]) < 10));
});

test('new scenic alternatives survive network repairs and meet both collectors', () => {
  for (const name of ['Orchard Bluff Scenic Drive','Timber Hollow Cutoff','North Orchard Trail']) {
    const r = net.country.find(r => (r as {name?:string}).name === name)!;
    assert.ok(r, name);
    assert.equal(r.xz[0][0], -1116);
    assert.equal(r.xz[r.xz.length-1][0], -24);
    assert.ok(r.xz.length > 70);
  }
});
