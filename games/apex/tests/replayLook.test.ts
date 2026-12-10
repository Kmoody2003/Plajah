// replay look: hero LOD pinning, wheel travel amplitude through the 60 Hz track, spin blur, tree / grass sight lines
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { forceHeroLod, installScreenSizeLod } from '../src/carLodShare';
import { ReplayTrack, type ReplayRecordFrame } from '../src/replayTrack';
import { spinBlurAmount } from '../src/wheelBlur';
import { TreeOcclusion, grassBlocks, treeHeight } from '../src/treeOcclusion';
import { isSegmentClear3D, type DirectorWorld } from '../src/replayDirector';

test('a pinned car shows its hero level through any lens, and goes back to screen size when released', () => {
  const lod = installScreenSizeLod(new THREE.LOD());
  const hero = new THREE.Group(), mid = new THREE.Group(), far = new THREE.Group();
  lod.addLevel(hero, 0); lod.addLevel(mid, 14); lod.addLevel(far, 45);
  const root = new THREE.Group(); root.add(lod);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  cam.position.set(0, 0, 200); cam.updateMatrixWorld(); root.updateMatrixWorld();
  lod.update(cam);
  assert.equal(far.visible, true); assert.equal(hero.visible, false);
  forceHeroLod(root, true);
  lod.update(cam);
  assert.deepEqual([hero.visible, mid.visible, far.visible], [true, false, false]);
  assert.equal(lod.getCurrentLevel(), 0);
  forceHeroLod(root, false);
  lod.update(cam);
  assert.equal(far.visible, true); assert.equal(hero.visible, false);
});

function frame(t: number, comp: number[]): ReplayRecordFrame {
  return { t, x: 25 * t, y: 0.4, z: 0, yaw: Math.PI / 2, pitch: 0, roll: 0, speed: 25, steerAngle: 0, brake: 0, wetNight: 0, latSpeed: 0, wheelComp: comp };
}

test('wheel travel keeps its amplitude through the track: a kerb strike at 6 Hz is not damped away', () => {
  const tr = new ReplayTrack();
  const amp = 0.06, hz = 6;
  let t = 0, i = 0;
  while (t < 3) {
    const c = amp * Math.sin(2 * Math.PI * hz * t);
    tr.record(frame(t, [c, -c, c * 0.5, -c * 0.5]));
    t += i++ % 3 === 0 ? 0.021 : 0.014;                     // 50-70 fps
  }
  let peak = 0, peakNeg = 0;
  for (let p = 0.2; p < 2.8; p += 1 / 240) {
    const s = tr.sampleAt(p);
    const c = s.wheelComp![0];
    peak = Math.max(peak, c); peakNeg = Math.min(peakNeg, c);
    assert.ok(Math.abs(s.wheelComp![1] + c) < 1e-6, 'left and right stay mirrored');
  }
  assert.ok(peak > amp * 0.92 && peak <= amp * 1.001, `peak ${peak}`);
  assert.ok(peakNeg < -amp * 0.92, `trough ${peakNeg}`);
});

test('spin blur: none at parking speed, full at racing speed, monotone between', () => {
  assert.equal(spinBlurAmount(0), 0);
  assert.equal(spinBlurAmount(15), 0);
  assert.ok(spinBlurAmount(-90) > 0.75);
  let prev = 0;
  for (let w = 0; w < 100; w += 2) { const a = spinBlurAmount(w); assert.ok(a >= prev - 1e-12); prev = a; }
});

const flat = (): number => 0;
test('a tree trunk or crown between camera and car blocks the sight line; a clear line and a tree beside it do not', () => {
  const occ = new TreeOcclusion();
  // a deciduous tree at (20, 0) ~ 12 m tall, another well off the line at (20, 30)
  occ.add([[20, 0, 0, 0.5, 0.92], [20, 30, 0, 0.5, 0.92]]);
  const h = treeHeight(false, 0.5, 0.92);
  assert.ok(h > 11 && h < 13);
  assert.equal(occ.blocks(0, 1.5, 0, 40, 0.8, 0, flat), true, 'through the trunk');
  assert.equal(occ.blocks(0, 8, 0, 40, 8, 0, flat), true, 'through the crown');
  assert.equal(occ.blocks(0, 1.5, 6, 40, 0.8, 6, flat), false, 'beside the tree');
  assert.equal(occ.blocks(0, 30, 0, 40, 30, 0, flat), false, 'over the tree');
});

test('the director rejects a trackside line through a tree', () => {
  const occ = new TreeOcclusion();
  occ.add([[10, 0, 1, 0.5, 1]]);
  const world: DirectorWorld = {
    groundY: flat, blocked2D: () => false,
    foliageBlocks: (ax, ay, az, bx, by, bz) => occ.blocks(ax, ay, az, bx, by, bz, flat),
  };
  assert.equal(isSegmentClear3D(world, 0, 2, 0, 30, 0.7, 0), false);
  assert.equal(isSegmentClear3D(world, 0, 2, 8, 30, 0.7, 8), true);
});

test('tall grass at the lens: a low camera over grass is blocked, the same camera over tarmac or raised above the blades is not', () => {
  const grassyWhenZPos = (_x: number, z: number): boolean => z > 0;
  assert.equal(grassBlocks(0, 0.5, 5, 30, 0.6, 5, flat, grassyWhenZPos), true);
  assert.equal(grassBlocks(0, 0.5, -5, 30, 0.6, -5, flat, grassyWhenZPos), false);
  assert.equal(grassBlocks(0, 1.6, 5, 30, 0.6, 5, flat, grassyWhenZPos), false);
});

import { MatrixFreezer } from '../src/matrixFreeze';
test('matrix freezer: still objects stop auto-updating, a mover is unfrozen and moves, new children are picked up', () => {
  const root = new THREE.Group(), still = new THREE.Mesh(), mover = new THREE.Mesh();
  still.position.set(1.1, 2.2, 3.3); mover.position.set(5, 0, 0);
  root.add(still, mover);
  const fz = new MatrixFreezer(root, { slice: 100, stableMs: 1000, rescanMs: 500 });
  fz.step(0); fz.step(600);
  assert.equal(still.matrixAutoUpdate, true, 'not before stableMs');
  fz.step(1200);
  assert.equal(still.matrixAutoUpdate, false); assert.equal(mover.matrixAutoUpdate, false); assert.equal(root.matrixAutoUpdate, false);
  root.updateMatrixWorld();
  assert.ok(Math.abs(still.matrixWorld.elements[12] - 1.1) < 1e-12);
  mover.position.x = 9;                                 // code moves it later
  fz.step(1300);
  assert.equal(mover.matrixAutoUpdate, true);
  root.updateMatrixWorld();
  assert.equal(mover.matrixWorld.elements[12], 9);
  const late = new THREE.Mesh(); root.add(late);
  fz.step(2000);                                        // rescan picks it up
  fz.step(3100);
  assert.equal(late.matrixAutoUpdate, false);
  fz.release();
  assert.equal(still.matrixAutoUpdate, true);
});
