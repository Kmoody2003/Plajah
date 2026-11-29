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
  assert.ok(mid > 4.5 && mid <= 5.01, `mid ${mid}`);
  assert.ok(side > 2 && side < mid);
  assert.ok(!s.heights.has('4,0'), 'nothing at the rim');
  const set = s.changes();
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
  assert.deepEqual(low.changes(), { '0,0': null, '1,0': null });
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
  assert.equal(sculptOp(p.levels[0], {}, 'raise'), null);
  const bad = project();
  (bad.levels[0] as any).terrain = { cell: 1, heights: { 'x,y': 3 } };
  assert.ok(!validateProject(bad).ok);
});
