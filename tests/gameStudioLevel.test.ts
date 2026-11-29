// Level editor (plan phase G): library pieces placed in a level, scaled, duplicated, undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clampScale, isLibraryPrefab, libraryAssetId, libraryAssetsIn, libraryInstance, libraryName, libraryPrefab } from '../services/gamestudio/libraryPieces';
import { applyOp } from '../services/gamestudio/ops';
import { validateProject } from '../services/gamestudio/validate';
import type { GameProject } from '../services/gamestudio/schema';

const project = (): GameProject => ({ kind: 'plajah.game', version: 1, id: 'g', name: 'Test', template: 'arena-shooter', runtime: { game: 'rift-realm' }, startLevel: 'shrine',
  levels: [{ id: 'shrine', name: 'Shrine', module: { id: 'rift-realm.shrine', params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [] }], assets: [], rules: [] } as unknown as GameProject);

test('a library piece is an instance of library:<assetId>, named for people', () => {
  const inst = libraryInstance('stone-lantern-a1b2c3', 'Stone Lantern', [3, 0, -2], []);
  assert.equal(inst.prefab, 'library:stone-lantern-a1b2c3');
  assert.equal(inst.id, 'stone-lantern-1');
  assert.deepEqual(inst.scale, [1, 1, 1]);
  assert.equal(libraryName(inst), 'Stone Lantern');
  assert.ok(isLibraryPrefab(inst.prefab) && !isLibraryPrefab('wall'));
  assert.equal(libraryAssetId(libraryPrefab('x-1')), 'x-1');
  assert.equal(libraryInstance('a', 'Stone Lantern', [0, 0, 0], ['stone-lantern-1', 'stone-lantern-2']).id, 'stone-lantern-3');
});

test('scale stays within what a level can hold', () => {
  assert.equal(clampScale(0), 0.05);
  assert.equal(clampScale(1.234), 1.23);
  assert.equal(clampScale(999), 20);
});

test('placing, scaling and removing a library piece are undoable ops, and the project stays valid', () => {
  let p = project();
  const inst = libraryInstance('lantern', 'Lantern', [1, 0, 1], []);
  const add = applyOp(p, { op: 'putInstance', levelId: 'shrine', instance: inst });
  p = add.project;
  const v = validateProject(p);
  assert.ok(v.ok, JSON.stringify(v.errors));
  const big = applyOp(p, { op: 'putInstance', levelId: 'shrine', instance: { ...inst, scale: [2.5, 2.5, 2.5], rot: [0, 90, 0] } });
  assert.deepEqual(big.project.levels[0].instances[0].scale, [2.5, 2.5, 2.5]);
  const back = applyOp(big.project, big.inverse);
  assert.deepEqual(back.project.levels[0].instances[0].scale, [1, 1, 1]);
  assert.equal(applyOp(p, add.inverse).project.levels[0].instances.length, 0);
});

test('each library model a level uses is listed once (sent to the game page once)', () => {
  const a = libraryInstance('lantern', 'Lantern', [0, 0, 0], []);
  const b = libraryInstance('lantern', 'Lantern', [2, 0, 0], [a.id]);
  const c = libraryInstance('oak', 'Oak', [5, 0, 0], [a.id, b.id]);
  assert.deepEqual(libraryAssetsIn([a, b, c, { id: 'w', prefab: 'wall', pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }]), ['lantern', 'oak']);
});

test('play from here: the start faces the way the camera looks and sits just above the ground', async () => {
  const { yawFacing, startAbove, isPlayFrom } = await import('../services/gamestudio/playFrom');
  // Vesselbound's forward is (-sin yaw, 0, -cos yaw): looking along -Z is yaw 0, along +X is -90°
  assert.equal(yawFacing(0, -1), 0);
  assert.ok(Math.abs(yawFacing(1, 0) + Math.PI / 2) < 1e-9);
  const yaw = yawFacing(0.6, 0.8);
  assert.ok(Math.abs(-Math.sin(yaw) - 0.6) < 1e-9 && Math.abs(-Math.cos(yaw) - 0.8) < 1e-9, 'forward from the yaw is the camera direction');
  assert.deepEqual(startAbove([1.234, 2, -3]), [1.23, 2.3, -3]);
  assert.ok(isPlayFrom({ pos: [1, 2, 3], yaw: 0.5 }));
  assert.ok(!isPlayFrom({ pos: [1, 2], yaw: 0 }) && !isPlayFrom({ pos: [1, 2, NaN], yaw: 0 }) && !isPlayFrom(null));
});
