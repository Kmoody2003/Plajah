// Paths and tracks (plan phase G): trails, roads, rivers and race tracks drawn in the World view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { curve, dedupe, distanceToPath, insertPoint, movePoint, newPath, pathLength, pathSummary, removePoint, reversePath, ribbonEdges, clampWidth, PATH_DEFAULTS } from '../services/gamestudio/paths';
import { applyOp, describeOp } from '../services/gamestudio/ops';
import { validateProject } from '../services/gamestudio/validate';
import type { GameProject, LevelPath, Vec3 } from '../services/gamestudio/schema';

const project = (): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'racer', runtime: { game: 'rift-realm' }, startLevel: 'shrine',
  levels: [{ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [] }], assets: [], rules: [] } as unknown as GameProject);
const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;

test('a new path drops double-clicks and needs two points', () => {
  const p = newPath('road', [[0, 0, 0], [0.1, 0, 0.1], [10, 0, 0], [10.2, 0, 0], [10, 0, 10]], [])!;
  assert.equal(p.id, 'road-1');
  assert.equal(p.points.length, 3);
  assert.equal(p.width, PATH_DEFAULTS.road.width);
  assert.equal(newPath('road', [[0, 0, 0], [0.2, 0, 0]], []), null);
  assert.equal(newPath('track', [[0, 0, 0], [5, 0, 0], [5, 0, 5]], ['track-1'], true)!.id, 'track-2');
  assert.equal(newPath('track', [[0, 0, 0], [5, 0, 0]], [], true)!.closed, false, 'two points cannot loop');
  assert.equal(dedupe([[0, 0, 0], [0, 5, 0.3]]).length, 1, 'gaps are measured on the ground');
});

test('the curve passes through every point, and a loop comes back round', () => {
  const pts: Vec3[] = [[0, 0, 0], [20, 0, 0], [20, 0, 20], [0, 2, 20]];
  const open = curve({ points: pts, closed: false }, 1);
  for (const p of pts) assert.ok(open.some(c => near(c, p)), `passes ${p}`);
  assert.ok(near(open[0], pts[0]) && near(open[open.length - 1], pts[3]));
  const loop = curve({ points: pts, closed: true }, 1);
  assert.ok(near(loop[0], pts[0]) && !near(loop[loop.length - 1], pts[0]), 'start not repeated');
  for (let i = 1; i < loop.length; i++) assert.ok(Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][2] - loop[i - 1][2]) < 2.5, 'samples about a metre apart');
  assert.ok(Math.abs(pathLength({ points: pts, closed: true }) - 80) < 8, 'a 20 m square loop is about 80 m round');
  assert.ok(Math.abs(pathLength({ points: [[0, 0, 0], [30, 0, 0]], closed: false }) - 30) < 0.01);
});

test('a straight strip is as wide as asked, left and right of travel', () => {
  const { left, right } = ribbonEdges([[0, 0, 0], [10, 0, 0], [20, 0, 0]], 6, false);
  assert.ok(left.every(p => Math.abs(p[2] + 3) < 1e-9) && right.every(p => Math.abs(p[2] - 3) < 1e-9));
});

test('points can be added where the line runs, moved and taken out', () => {
  const p = newPath('trail', [[0, 0, 0], [10, 0, 0], [10, 0, 10]], [])!;
  const ins = insertPoint(p, [5, 0, 1]);
  assert.deepEqual(ins.points[1], [5, 0, 1], 'goes between the two points it falls between');
  assert.deepEqual(movePoint(ins, 1, [5, 1, 2]).points[1], [5, 1, 2]);
  const loop = { ...p, closed: true };
  const out = removePoint(loop, 0);
  assert.equal(out.points.length, 2); assert.equal(out.closed, false, 'a loop of two opens up');
  assert.equal(removePoint(out, 0).points.length, 2, 'a path keeps two points');
  assert.deepEqual(reversePath(p).points[0], [10, 0, 10]);
  assert.ok(distanceToPath(p, 5, 0) < 1 && distanceToPath(p, 5, 6) > 3);
  assert.equal(clampWidth(999), 60); assert.equal(clampWidth(0), 0.5);
  assert.match(pathSummary(p), /^Trail · \d+ m · 2.5 m wide$/);
});

test('drawing, editing and removing a path are undoable steps, and the project stays valid', () => {
  let p = project();
  const road = newPath('road', [[0, 0, 0], [30, 0, 0], [30, 0, 30]], [])!;
  const add = applyOp(p, { op: 'putPath', levelId: 'shrine', path: road });
  assert.equal(describeOp(p, { op: 'putPath', levelId: 'shrine', path: road }), 'Drew a road in Shrine (3 points)');
  p = add.project;
  assert.ok(validateProject(p).ok, JSON.stringify(validateProject(p).errors));
  const wide: LevelPath = { ...road, width: 10, closed: true };
  assert.equal(describeOp(p, { op: 'putPath', levelId: 'shrine', path: wide }), 'Road in Shrine: 10 m wide, made a loop');
  const ed = applyOp(p, { op: 'putPath', levelId: 'shrine', path: wide });
  assert.equal(applyOp(ed.project, ed.inverse).project.levels[0].paths![0].width, 6);
  const rm = applyOp(p, { op: 'removePath', levelId: 'shrine', pathId: road.id });
  assert.equal(rm.project.levels[0].paths!.length, 0);
  assert.equal(applyOp(rm.project, rm.inverse).project.levels[0].paths!.length, 1);
  assert.equal(applyOp(p, add.inverse).project.levels[0].paths!.length, 0);
});

test('bad paths are caught when a project opens; projects without paths are fine', () => {
  assert.ok(validateProject(project()).ok);
  const bad = project();
  (bad.levels[0] as any).paths = [{ id: 'x', kind: 'lava', points: [[0, 0, 0]], width: 0, closed: 'no' }];
  const v = validateProject(bad);
  assert.ok(!v.ok);
  const paths = v.errors.map(e => e.path).join(' ');
  for (const k of ['kind', 'points', 'width', 'closed']) assert.ok(paths.includes(`paths[0].${k}`), k);
});

test('each kind has its own surface, a picked one wins, a river is always water', async () => {
  const { surfaceOf } = await import('../services/gamestudio/paths');
  assert.equal(surfaceOf({ kind: 'trail' }), 'dirt');
  assert.equal(surfaceOf({ kind: 'road' }), 'paving');
  assert.equal(surfaceOf({ kind: 'track' }), 'asphalt');
  assert.equal(surfaceOf({ kind: 'road', surface: 'planks' }), 'planks');
  assert.equal(surfaceOf({ kind: 'river', surface: 'gravel' }), null);
  let p = project();
  const road = newPath('road', [[0, 0, 0], [30, 0, 0]], [])!;
  p = applyOp(p, { op: 'putPath', levelId: 'shrine', path: road }).project;
  assert.equal(describeOp(p, { op: 'putPath', levelId: 'shrine', path: { ...road, surface: 'gravel' } }), 'Road in Shrine: made of gravel');
  const bad = project();
  (bad.levels[0] as any).paths = [{ ...road, surface: 'lava' }];
  assert.ok(validateProject(bad).errors.some(e => e.path.endsWith('paths[0].surface')));
});
