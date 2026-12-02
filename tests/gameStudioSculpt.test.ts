// Terrain sculpt (plan phase G): raise, lower, smooth and flatten the ground in the World view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SculptStroke, clampSculpt, clearSculptOp, falloff, key, parseKey, sculptOp, terrainSummary, MAX_RAISE } from '../services/gamestudio/sculpt';
import { applyOp, describeOp } from '../services/gamestudio/ops';
import { validateProject } from '../services/gamestudio/validate';
import type { GameProject } from '../services/gamestudio/schema';

const project = (): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'racer', runtime: { game: 'rift-realm' }, startLevel: 'shrine',
  levels: [{ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [] }], assets: [], rules: [] } as unknown as GameProject);
const flat = () => 2; // the level's ground: flat at 2 m
const raise = { tool: 'raise' as const, radius: 4, strength: 1 };

test('the brush is soft: full at the centre, nothing at the rim', () => {
  assert.equal(falloff(0, 4), 1);
  assert.equal(falloff(4, 4), 0);
  assert.ok(falloff(2, 4) > 0.4 && falloff(2, 4) < 0.7);
  assert.deepEqual(parseKey(key(-3, 12)), [-3, 12]);
  assert.deepEqual(clampSculpt({ tool: 'dig' as any, radius: 900, strength: 0 }), { tool: 'raise', radius: 40, strength: 0.05 });
});

test('raising builds a mound above the ground, highest in the middle', () => {
  const s = new SculptStroke(undefined, raise, flat);
  for (let n = 0; n < 5; n++) s.dab(0, 0, 2);
  const mid = s.heights.get('0,0')!, side = s.heights.get('2,0')!;
  assert.ok(mid > 3.2 && mid < 3.3, `mid ${mid}`);
  assert.ok(side > 2 && side < mid);
  assert.ok(!s.heights.has('4,0'), 'nothing at the rim');
  const { set, ground } = s.changes();
  assert.ok(Object.keys(ground).length > Object.keys(set).length, 'the ground under the hill and round its edge is kept');
  assert.ok(Object.keys(set).length > 20 && Object.values(set).every(v => typeof v === 'number'));
});

test('a hill never rises past the limit, and lowering stops at the level ground', () => {
  const s = new SculptStroke(undefined, raise, flat);
  for (let n = 0; n < 200; n++) s.dab(0, 0, 2);
  assert.equal(s.heights.get('0,0'), 2 + MAX_RAISE);
  const t = { cell: 1, heights: { '0,0': 3, '1,0': 2.5 } };
  const low = new SculptStroke(t, { tool: 'lower', radius: 3, strength: 1 }, flat);
  for (let n = 0; n < 10; n++) low.dab(0, 0, 3);
  assert.equal(low.heights.size, 0, 'all back to the ground');
  assert.deepEqual(low.changes().set, { '0,0': null, '1,0': null });
});

test('flatten levels to where the stroke started; smooth softens a spike', () => {
  const t = { cell: 1, heights: { '0,0': 6 } };
  const f = new SculptStroke(t, { tool: 'flatten', radius: 3, strength: 1 }, flat);
  for (let n = 0; n < 6; n++) { f.dab(0, 0, 6); f.dab(1, 0, 6); }
  assert.equal(f.flatTo, 6);
  assert.ok(f.heights.get('1,0')! > 5, 'neighbours pulled up to the start height');
  const sm = new SculptStroke(t, { tool: 'smooth', radius: 2, strength: 1 }, flat);
  sm.dab(0, 0, 6);
  assert.ok(sm.heights.get('0,0')! < 6 && sm.heights.get('0,0')! > 2);
});

test('nowhere to stand means no sculpt (off the edge of the level)', () => {
  const s = new SculptStroke(undefined, raise, (i) => (i > 0 ? null : 0));
  s.dab(0, 0, 0);
  assert.ok([...s.heights.keys()].every(k => parseKey(k)[0] <= 0));
});

test('a stroke is one undoable step, clearing is another, and the project stays valid', () => {
  let p = project();
  const s = new SculptStroke(undefined, raise, flat);
  s.dab(0, 0, 2);
  const op = sculptOp(p.levels[0], s.changes(), 'raise')!;
  assert.match(describeOp(p, op), /^Raised ground \(\d+ m²\) in Shrine$/);
  const r = applyOp(p, op);
  p = r.project;
  assert.ok(validateProject(p).ok, JSON.stringify(validateProject(p).errors));
  assert.match(terrainSummary(p.levels[0].terrain), /^Sculpted ground · \d+ m²$/);
  assert.equal(applyOp(p, r.inverse).project.levels[0].terrain, undefined, 'undo takes it all away');
  const clear = clearSculptOp(p.levels[0])!;
  assert.equal(applyOp(p, clear).project.levels[0].terrain, undefined);
  assert.equal(sculptOp(p.levels[0], { set: {}, ground: {} }, 'raise'), null);
  assert.ok(p.levels[0].terrain!.ground!['0,0'] === 2, 'ground saved with the level');
  const bad = project();
  (bad.levels[0] as any).terrain = { cell: 1, heights: { 'x,y': 3 } };
  assert.ok(!validateProject(bad).ok);
});

test('ground is searched for from the ground under the brush, not the hilltop (no treetop spires)', () => {
  // ground at 0, a tree canopy at 12 m over x >= 3: searching from above 12 m would land on the canopy
  const levelGround = (i: number, _j: number, fromY: number) => (i >= 3 && fromY > 12 ? 12 : 0);
  const s = new SculptStroke(undefined, { tool: 'raise', radius: 6, strength: 1 }, levelGround);
  for (let n = 0; n < 60; n++) s.dab(0, 0, 0); // a tall hill in the middle
  assert.ok(s.heights.get('0,0')! > 12);
  for (let n = 0; n < 3; n++) s.dab(3, 0, s.heights.get('3,0')!); // the cursor now sits on the hill
  assert.ok(s.heights.get('5,0')! < s.heights.get('0,0')!, 'the far side still slopes down');
  assert.equal(s.knownGround('5,0'), 0, 'ground under the canopy is the floor');
});

test('a hill next to a wall finds the floor beside it, not the top of the wall', () => {
  // floor at 0; a wall 7 m tall along x = 3 (searching from inside it finds the floor under it)
  const s = new SculptStroke(undefined, { tool: 'raise', radius: 5, strength: 1 }, (i, _j, fromY) => (i === 3 && fromY > 7 ? 7 : 0));
  s.dab(0, 0, 0);
  assert.equal(s.knownGround('3,0'), 0);
  assert.ok(s.heights.get('3,0')! < 1, 'no spike up the wall');
  // a slope is followed: ground rising 1 m per metre
  const slope = new SculptStroke(undefined, { tool: 'raise', radius: 6, strength: 1 }, (i, _j, fromY) => (i <= fromY ? i : null));
  slope.dab(0, 0, 0);
  assert.equal(slope.knownGround('5,0'), 5);
});
