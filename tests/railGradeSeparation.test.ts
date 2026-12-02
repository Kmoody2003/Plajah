// Apex railway grade separation (games/apex/src/sim/rail.ts layoutRail + railProfile forced sections): every road the railway meets is crossed at grade,
// on a rail bridge, on a road bridge or over a box, with the clearance kept; city lines take viaducts and subways and their stations stand on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX_CLEAR, layoutRail, overpassPatches, RAIL_OVER_CLEAR, railCorridors, ROAD_OVER_CLEAR } from '../games/apex/src/sim/rail';
import { profileModeAt, profileY } from '../games/apex/src/sim/railProfile';
import { buildRoadGraph } from '../games/apex/src/sim/network';

// flat ground at 10 m, with a 20 m high ridge across x 5000..6400 that the main line cuts through (and tunnels under at the crest)
const ground = (x: number, z: number): number => 10 + (z < 1500 && x > 5000 && x < 6400 ? 20 * Math.min(1, (x - 5000) / 300, (6400 - x) / 300) : 0);
const mainLine = { id: 'M', kind: 'double' as const, pts: [[0, 0], [4000, 0], [8000, 0]] as [number, number][], service: 'passenger' as const, name: 'Main' };
// where the line is in a 5-7 m cutting on its way into the ridge: the roads over the cutting go there
const bare = layoutRail([mainLine], [], ground, null).lines[0].profile;
const cutI = bare.y.findIndex((y, i) => bare.mode[i] === 'ground' && bare.g[i] - y > 5.2 && bare.g[i] - y < 6.8 && bare.pts[i][0] > 5000);
const CUT = bare.pts[cutI][0], CUT2 = bare.pts[bare.y.findLastIndex((y, i) => bare.mode[i] === 'ground' && bare.g[i] - y > 5.2 && bare.g[i] - y < 6.8 && bare.pts[i][0] < 6400)][0];
const road = (id: string, cls: 'street' | 'highway' | 'collector', x: number, z0 = -400, z1 = 400) => ({ id, cls, pts: [[x, z0], [x, z1]] as [number, number][] });
const roads = [
  road('c1', 'street', 1500), road('c2', 'highway', 3000), road('g0-1', 'highway', 4200),
  road('c3', 'street', CUT), road('g0-2', 'collector', CUT2),
  road('c4', 'street', 1500, 2600, 3400), road('c5', 'street', 2500, 2600, 3400), road('c6', 'street', 6000, 2600, 3400),
];

const net = () => layoutRail([
  mainLine,
  { id: 'C', kind: 'double', pts: [[0, 3000], [8000, 3000]], service: 'passenger', name: 'City', city: true,
    sections: [{ mode: 'subway', a: [800, 3000], b: [3000, 3000] }, { mode: 'viaduct', a: [5200, 3000], b: [7600, 3000] }] },
], [{ id: 'u', kind: 'station', x: 2000, z: 3000 }, { id: 'v', kind: 'station', x: 6000, z: 3000 }], ground, buildRoadGraph(roads));

test('each road is crossed the right way, with the clearance', () => {
  const N = net(), M = N.lines[0], kind = (x: number, line = 0) => N.crossings.find((c) => c.line === line && Math.abs(c.x - x) < 20)!;
  assert.equal(kind(1500).kind, 'level', 'a street over a line on the ground: at grade');
  assert.equal(kind(3000).kind, 'railOver', 'a downtown freeway: the railway bridges it');
  assert.equal(kind(4200).kind, 'roadOver', 'a country highway: lifted over the line');
  assert.ok(cutI > 0 && CUT2 > CUT, `cutting at ${CUT}, ${CUT2}`);
  assert.equal(kind(CUT).kind, 'railUnder', 'a street over the cutting: a cut-and-cover box');
  assert.equal(kind(CUT2).kind, 'roadOver', 'a country road over the cutting: a road bridge');
  for (const c of N.crossings) {
    const y = profileY(N.lines[c.line].profile, c.s);
    if (c.kind === 'railOver') { assert.ok(y - c.roadY >= RAIL_OVER_CLEAR - 0.15, `rail over #${c.id}: ${(y - c.roadY).toFixed(2)}`); assert.equal(profileModeAt(N.lines[c.line].profile, c.s), 'bridge'); }
    if (c.kind === 'railUnder') { assert.ok(c.roadY - y >= BOX_CLEAR - 0.15, `rail under #${c.id}: ${(c.roadY - y).toFixed(2)}`); assert.equal(profileModeAt(N.lines[c.line].profile, c.s), 'tunnel'); }
  }
  // the grade stays within the ruling grade everywhere (3 % on a double main line, 4 % on a city metro)
  for (const l of N.lines) for (let i = 1; i < l.profile.y.length; i++) assert.ok(Math.abs(l.profile.y[i] - l.profile.y[i - 1]) <= (l.city ? 0.4 : 0.3) + 1e-6, `${l.name} grade at ${i}`);
  // the road bridges: one deck per road-over, held clear of the rails and leaving the cutting alone; the box puts the street back at its height
  const P = overpassPatches(N), decks = P.filter((p) => p.deck);
  assert.equal(decks.length, N.crossings.filter((c) => c.kind === 'roadOver').length);
  for (const d of decks) { const c = N.crossings.find((q) => Math.hypot(q.x - d.x, q.z - d.z) < 1)!; assert.ok(d.y - profileY(M.profile, c.s) >= ROAD_OVER_CLEAR - 0.01); }
  assert.ok(P.some((p) => !p.deck && Math.abs(p.x - CUT) < 20), 'the street over the box');
  // the rail corridor the road grade pass keeps off: not at the level crossing (the street is graded through it)
  const runs = railCorridors(N);
  const near = (x: number, z: number) => runs.some((r) => r.xz.some((q) => Math.hypot(q[0] - x, q[1] - z) < 15));
  assert.ok(!near(1500, 0), 'level crossing left open');
  assert.ok(near(800, 0), 'the bed elsewhere');
});

test('a city line: no level crossings on its viaduct and subway, and its stations stand on them', () => {
  const N = net(), C = N.lines[1], xs = N.crossings.filter((c) => c.line === 1);
  assert.equal(xs.find((c) => Math.abs(c.x - 1500) < 20)?.kind, 'railUnder');
  assert.equal(xs.find((c) => Math.abs(c.x - 6000) < 20)?.kind, 'railOver');
  assert.equal(xs.filter((c) => c.kind === 'level').length, 0);
  const u = C.stops.find((s) => s.id === 'u')!, v = C.stops.find((s) => s.id === 'v')!;
  assert.ok(Math.abs(u.s - 2000) < 30, `underground station stays put (${u.s.toFixed(0)})`);
  assert.equal(profileModeAt(C.profile, u.s), 'tunnel');
  assert.ok(Math.abs(v.s - 6000) < 30, `elevated station stays put (${v.s.toFixed(0)})`);
  assert.equal(profileModeAt(C.profile, v.s), 'bridge');
  assert.ok(profileY(C.profile, 2000) <= 10 - 10.9, 'subway deep enough');
  assert.ok(profileY(C.profile, 6400) >= 10 + 7.4, 'viaduct high enough');
});
