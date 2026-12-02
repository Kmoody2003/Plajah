// Road grading (plan phase G): trails, roads and tracks graded to civil-engineering code with the shared civil
// grading service, the same rules Plajah Motorsport Apex builds its roads with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_RULES, designProfile, earthworkAt, steepest } from '../services/civil/grade';
import { cutLookup, gradeLevel, gradeSummary, levelGrades, mergeGround, pathGraded, roadClassOf } from '../services/gamestudio/grading';
import { curve } from '../services/gamestudio/paths';
import { applyOp, describeOp } from '../services/gamestudio/ops';
import { validateProject } from '../services/gamestudio/validate';
import type { GameProject, LevelPath } from '../services/gamestudio/schema';
import { apexGradeHash } from './civilGradeApexFixture';

const project = (): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'racer', runtime: { game: 'rift-realm' }, startLevel: 'shrine',
  levels: [{ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [] }], assets: [], rules: [] } as unknown as GameProject);
const road = (id: string, kind: LevelPath['kind'], points: Array<[number, number]>, extra: Partial<LevelPath> = {}): LevelPath =>
  ({ id, kind, points: points.map(([x, z]) => [x, 0, z]), width: kind === 'trail' ? 2.5 : 6, closed: false, ...extra });

test('Apex grades its roads exactly as before (it now uses the shared service)', () => {
  assert.deepEqual(apexGradeHash(), { hash: '12ce88e6', cells: 13211 });
});

test('a profile never climbs faster than its class allows, and never dips under its floor', () => {
  const ground = Array.from({ length: 60 }, (_, i) => (i >= 30 ? 4 : 0) + Math.sin(i) * 0.3);
  const rule = ROAD_RULES.rural;
  const { y } = designProfile({ ground, step: 1, rule, cut: 0, floor: ground, smooth: 3 });
  assert.ok(steepest(y, 1) <= rule.g + 1e-9, `steepest ${steepest(y, 1)}`);
  y.forEach((v, i) => assert.ok(v >= ground[i] - 1e-9, `sample ${i} under the ground`));
  // a loop wraps: its seam obeys the grade too
  const loop = designProfile({ ground: Array.from({ length: 40 }, (_, i) => (i < 5 ? 3 : 0)), step: 1, rule: ROAD_RULES.circuit, cut: 0, closed: true, smooth: 1 }).y;
  assert.ok(steepest(loop, 1, true) <= ROAD_RULES.circuit.g + 1e-9);
});

test('earthworks: the carriageway takes the road height, the side slope eases out, fill stops at the limit', () => {
  const r = ROAD_RULES.lane;
  assert.equal(earthworkAt(0, 2, -1, r), 2);
  assert.ok(earthworkAt(0, 2, 4, r) > 0 && earthworkAt(0, 2, 4, r) < 2);
  assert.equal(earthworkAt(0, 2, 50, r), 0);
  assert.equal(earthworkAt(0, 20, -1, r), r.fill);
});

test('fill only: a road over a sharp rise climbs it gently on built-up ground, never below the ground', () => {
  // flat at 0, a 3 m step at x = 20
  const baseAt = (i: number) => (i >= 20 ? 3 : 0);
  const p = road('road-1', 'road', [[0, 0], [40, 0]]);
  const g = gradeLevel({ paths: [p], on: true, cell: 1, baseAt, cut: false });
  const gp = g.paths.get('road-1')!;
  assert.equal(gp.rcls, 'rural');
  assert.ok(gp.steepBefore > 1, `ground was a cliff (${gp.steepBefore})`);
  assert.ok(gp.steepAfter <= ROAD_RULES.rural.g + 0.02, `steepest ${gp.steepAfter}`);
  const S = curve(p, 1);
  S.forEach((q, i) => assert.ok(gp.y[i] >= baseAt(Math.round(q[0])) - 0.05, `under the ground at x ${q[0]}`));
  assert.ok(g.surface.size > 50 && gp.maxFill > 1, 'built up before the step');
  assert.ok([...g.surface.values()].every(v => v <= 3.01), 'never higher than the top of the rise');
  assert.equal(g.cuts.size, 0);
  assert.match(gradeSummary(gp, 'rural'), /climbs at most \d+% \(ground \d+%\), up to [\d.]+ m of fill/);
});

test('with cuts: the road digs into the rise and builds up before it, meeting in the middle', () => {
  const baseAt = (i: number) => (i >= 20 ? 3 : 0);
  const p = road('road-1', 'road', [[0, 0], [40, 0]]);
  const g = gradeLevel({ paths: [p], on: true, cell: 1, baseAt });
  const gp = g.paths.get('road-1')!;
  assert.ok(gp.steepAfter <= ROAD_RULES.rural.g + 0.02, `steepest ${gp.steepAfter}`);
  assert.ok(gp.maxCut > 0.5 && gp.maxFill > 0.2, `cut ${gp.maxCut}, fill ${gp.maxFill}`);
  assert.ok(gp.maxCut <= ROAD_RULES.rural.cut + 1e-9);
  // the road at the top of the step is below the old ground: a cutting
  const S = curve(p, 1), at = S.findIndex(q => q[0] >= 21);
  assert.ok(gp.y[at] < 3 - 0.3, `in the cutting (${gp.y[at]})`);
  const c = g.cuts.get('21,0')!;
  assert.ok(c && c.ground === 3 && c.top < 2.8, JSON.stringify(c));
  assert.ok([...g.cuts.values()].every(v => v.top < v.ground));
  const look = cutLookup(g.cuts, 1)!;
  assert.deepEqual(look(21.2, 0.3), c);
  assert.equal(look(5, 0), null);
  assert.match(gradeSummary(gp, 'rural'), /cuts up to [\d.]+ m deep/);
});

test('a road through a sculpted hill lowers the hill without counting it as a cutting', () => {
  const hill: Record<string, number> = {};
  for (let i = 10; i <= 30; i++) for (let j = -12; j <= 12; j++) hill[`${i},${j}`] = 4 * Math.max(0, 1 - Math.abs(i - 20) / 10);
  const g = gradeLevel({ paths: [road('road-1', 'road', [[0, 0], [40, 0]])], on: true, cell: 1, baseAt: () => 0, sculpt: hill });
  assert.ok(g.surface.get('20,0')! < 4 - 0.5, `hilltop dug (${g.surface.get('20,0')})`);
  assert.equal(g.cuts.size, 0, 'nothing below the level ground');
  const m = mergeGround(hill, g.surface);
  assert.equal(m.get('20,0'), g.surface.get('20,0'));
  assert.equal(m.get('20,12'), hill['20,12']);
});

test('grading is on by default; a level can turn it off and a path can override its level', () => {
  const lv = project().levels[0];
  assert.equal(levelGrades(lv), true);
  const t = road('trail-1', 'trail', [[0, 0], [10, 0]]);
  assert.equal(pathGraded(t, true), true);
  assert.equal(pathGraded(t, false), false);
  assert.equal(pathGraded({ ...t, grade: true }, false), true);
  assert.equal(pathGraded({ ...t, grade: false }, true), false);
  assert.equal(pathGraded(road('river-1', 'river', [[0, 0], [9, 0]]), true), false);
  assert.equal(roadClassOf(t), 'lane');
  assert.equal(roadClassOf({ kind: 'track' }), 'circuit');
  assert.equal(roadClassOf({ kind: 'road', roadClass: 'freeway' }), 'freeway');
  const off = gradeLevel({ paths: [t], on: false, cell: 1, baseAt: () => 0 });
  assert.equal(off.paths.size, 0);
  assert.equal(off.surface.size, 0);
});

test('a lane meets the busier road it crosses at the road height, and a road spans a river', () => {
  const baseAt = (i: number, j: number) => (j > 3 ? 2 : 0) + i * 0.02;
  const main = road('road-1', 'road', [[-20, 0], [20, 0]], { roadClass: 'highway' });
  const lane = road('trail-1', 'trail', [[0, -15], [0, 15]]);
  const g = gradeLevel({ paths: [lane, main], on: true, cell: 1, baseAt });
  const mainY = g.paths.get('road-1')!, laneY = g.paths.get('trail-1')!;
  const mi = curve(main, 1).findIndex(q => Math.abs(q[0]) < 0.6), li = curve(lane, 1).findIndex(q => Math.abs(q[2]) < 0.6);
  assert.ok(Math.abs(mainY.y[mi] - laneY.y[li]) < 0.05, `meet: ${mainY.y[mi]} vs ${laneY.y[li]}`);

  const river = road('river-1', 'river', [[10, -20], [10, 20]], { width: 6 });
  const dip = (i: number) => (Math.abs(i - 10) < 4 ? -3 : 0);
  const r = gradeLevel({ paths: [road('road-2', 'road', [[-10, 0], [30, 0]]), river], on: true, cell: 1, baseAt: dip });
  assert.ok(![...r.surface.keys()].some(k => k === '10,0' || k === '9,0' || k === '11,0'), 'no fill dumped in the river');
  const yr = r.paths.get('road-2')!.y, si = curve(road('x', 'road', [[-10, 0], [30, 0]]), 1).findIndex(q => Math.abs(q[0] - 10) < 0.6);
  assert.ok(yr[si] > -0.5, `the road spans the water (${yr[si]})`);
});

test('road earthworks and sculpted hills merge: where a road changed the ground, its height wins', () => {
  const m = mergeGround({ '0,0': 5, '1,0': 1 }, new Map([['0,0', 3], ['1,0', 2], ['2,0', -1]]));
  assert.deepEqual(Object.fromEntries(m), { '0,0': 3, '1,0': 2, '2,0': -1 });
});

test('the grading switch and road classes are undoable edits, and validated', () => {
  const p = project();
  const off = applyOp(p, { op: 'setGradeRoads', levelId: 'shrine', on: false });
  assert.equal(off.project.levels[0].gradeRoads, false);
  assert.match(describeOp(p, { op: 'setGradeRoads', levelId: 'shrine', on: false }), /grading off/);
  const back = applyOp(off.project, off.inverse);
  assert.equal(back.project.levels[0].gradeRoads, undefined);
  const withRoad = applyOp(p, { op: 'putPath', levelId: 'shrine', path: road('road-1', 'road', [[0, 0], [5, 0]]) }).project;
  assert.match(describeOp(withRoad, { op: 'putPath', levelId: 'shrine', path: road('road-1', 'road', [[0, 0], [5, 0]], { roadClass: 'street', grade: false }) }), /graded as a street.*grading off/);
  const bad = structuredClone(withRoad);
  (bad.levels[0].paths![0] as any).roadClass = 'autobahn';
  (bad.levels[0] as any).gradeRoads = 'yes';
  const v = validateProject(bad);
  assert.ok(v.errors.some(e => e.path.endsWith('.roadClass')));
  assert.ok(v.errors.some(e => e.path.endsWith('.gradeRoads')));
});
