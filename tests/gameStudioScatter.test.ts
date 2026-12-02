// Scatter brush (plan phase G): paint copies of a piece by dragging; rub them out; one undo step per stroke.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LEVEL_PIECES, MAX_STROKE, clampBrush, dab, eraseIn, eraseOp, scatterOp, seeded, spotsOf, DEFAULT_BRUSH } from '../services/gamestudio/scatter';
import { applyOp } from '../services/gamestudio/ops';
import { validateProject } from '../services/gamestudio/validate';
import { RIFT_KIT } from '../services/gamestudio/prefabs';
import type { GameProject, Instance } from '../services/gamestudio/schema';

const project = (instances: Instance[] = []): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'arena-shooter', runtime: { game: 'rift-realm' }, startLevel: 'shrine',
  levels: [{ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [], instances, look: {}, rules: [] }], assets: [], rules: [] } as unknown as GameProject);

test('a dab keeps every copy inside the brush and apart from the others', () => {
  const b = clampBrush({ radius: 5, spacing: 1.5 });
  const pts = dab(10, -4, b, [], seeded(7));
  assert.ok(pts.length >= 4, `only ${pts.length} spots`);
  for (const p of pts) assert.ok(Math.hypot(p.x - 10, p.z + 4) <= 5 + 1e-9);
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z) >= 1.5);
  for (const p of pts) assert.ok(p.yaw >= -180 && p.yaw <= 180 && p.scale >= b.sizeMin && p.scale <= b.sizeMax);
});

test('dabbing over the same spot again adds nothing: copies already there are kept clear of', () => {
  const b = clampBrush({ radius: 3, spacing: 2 });
  const rand = seeded(3);
  const first = dab(0, 0, b, [], rand);
  const taken = first.map(p => [p.x, p.z] as [number, number]);
  for (let i = 0; i < 6; i++) { const more = dab(0, 0, b, taken, rand); taken.push(...more.map(p => [p.x, p.z] as [number, number])); }
  for (let i = 0; i < taken.length; i++) for (let j = i + 1; j < taken.length; j++) assert.ok(Math.hypot(taken[i][0] - taken[j][0], taken[i][1] - taken[j][1]) >= 2);
  assert.ok(taken.length < 12, 'the circle fills up instead of piling copies');
});

test('the same seed gives the same stroke; no turn means no turn', () => {
  const b = clampBrush({ turn: false });
  assert.deepEqual(dab(0, 0, b, [], seeded(42)), dab(0, 0, b, [], seeded(42)));
  assert.ok(dab(0, 0, b, [], seeded(1)).every(p => p.yaw === 0));
});

test('brush settings are kept within sensible bounds', () => {
  const b = clampBrush({ radius: 999, spacing: -1, sizeMin: 2, sizeMax: 0.5, turn: false });
  assert.equal(b.radius, 30); assert.equal(b.spacing, 0.3);
  assert.equal(b.sizeMin, 0.5); assert.equal(b.sizeMax, 2);
  assert.deepEqual(clampBrush({}), { ...DEFAULT_BRUSH, erase: false });
});

test('a stroke of library pieces is one undo step, with each copy turned and sized', () => {
  let p = project();
  const points = [{ pos: [0, 0, 0] as [number, number, number], yaw: 30, scale: 1.1 }, { pos: [3, 0.5, 1] as [number, number, number], yaw: -90, scale: 0.9 }];
  const r = scatterOp(p.levels[0], 'library:oak-a1', points, [], 'Old Oak')!;
  assert.equal(r.added, 2);
  const done = applyOp(p, r.op);
  const inst = done.project.levels[0].instances;
  assert.deepEqual(inst.map(i => i.id), ['old-oak-1', 'old-oak-2']);
  assert.deepEqual(inst[1].rot, [0, -90, 0]); assert.deepEqual(inst[1].scale, [0.9, 0.9, 0.9]);
  assert.ok(validateProject(done.project).ok);
  assert.equal(applyOp(done.project, done.inverse).project.levels[0].instances.length, 0, 'one undo removes the whole stroke');
  assert.match((r.op as { label: string }).label, /Scattered 2 × Old Oak/);
  p = done.project;
  assert.deepEqual(spotsOf(p.levels[0].instances, 'library:oak-a1'), [[0, 0], [3, 1]]);
});

test('built-in pieces scatter at size 1 with their own ids', () => {
  const d = RIFT_KIT[0];
  const r = scatterOp(project().levels[0], d.id, [{ pos: [1, 0, 1], yaw: 45, scale: 1.7 }, { pos: [5, 0, 1], yaw: 0, scale: 0.5 }], [])!;
  const done = applyOp(project(), r.op).project.levels[0].instances;
  assert.equal(done.length, 2);
  assert.notEqual(done[0].id, done[1].id);
  assert.ok(done.every(i => i.scale.every(s => s === 1)));
  assert.equal(done[0].rot[1], 45);
});

test('a stroke and a level both have a ceiling', () => {
  const pts = Array.from({ length: MAX_STROKE + 40 }, (_, i) => ({ pos: [i, 0, 0] as [number, number, number], yaw: 0, scale: 1 }));
  assert.equal(scatterOp(project().levels[0], 'library:x', pts, [])!.added, MAX_STROKE);
  const full = Array.from({ length: MAX_LEVEL_PIECES - 3 }, (_, i) => ({ id: `p${i}`, prefab: 'library:x', pos: [i, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }) as Instance);
  assert.equal(scatterOp(project(full).levels[0], 'library:x', pts, [])!.added, 3);
  assert.equal(scatterOp(project().levels[0], 'not-a-piece', pts, []), null);
});

test('rubbing out takes only what is inside the brush, of the armed kind when there is one, as one step', () => {
  const inst = (id: string, prefab: string, x: number): Instance => ({ id, prefab, pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] });
  const all = [inst('a', 'library:oak', 0), inst('b', 'library:rock', 1), inst('c', 'library:oak', 9)];
  assert.deepEqual(eraseIn(all, 0, 0, 2), ['a', 'b']);
  assert.deepEqual(eraseIn(all, 0, 0, 2, 'library:oak'), ['a']);
  const p = project(all);
  const op = eraseOp(p.levels[0], ['a', 'b', 'a', 'gone'])!;
  const done = applyOp(p, op);
  assert.deepEqual(done.project.levels[0].instances.map(i => i.id), ['c']);
  assert.equal(applyOp(done.project, done.inverse).project.levels[0].instances.length, 3);
  assert.equal(eraseOp(p.levels[0], ['gone']), null);
});
