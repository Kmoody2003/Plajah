// Apex wet-weather effects: the puddle wave sim (waterWake.ts) and the water on the lens / windscreen (lensRain.ts), run headless.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// a do-nothing 2D canvas: the drop physics is what is under test, not the drawing
const ctx2d = new Proxy({}, { get: (_t, k) => (k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
(globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }) };

const { WaterWake } = await import('../games/apex/src/waterWake');
const { LensRain } = await import('../games/apex/src/lensRain');

const sky = { horizon: new THREE.Color(0.7, 0.7, 0.7), top: new THREE.Color(0.4, 0.5, 0.6), sunDir: new THREE.Vector3(0, 1, 0), sunCol: new THREE.Color(1, 1, 1) };

test('a tyre through a puddle leaves a wake that spreads, stays bounded and stops at the puddle edge', () => {
  const scene = new THREE.Scene();
  // a puddle: x in [-6, 6], everything else dry
  const wake = new WaterWake(scene, { ground: () => 0, water: (x) => (Math.abs(x) < 6 ? 0.8 : 0) });
  const car = new THREE.Vector3(0, 0, 0);
  for (let f = 0; f < 60; f++) {
    car.z = -8 + f * 0.4;                                             // 24 m/s
    wake.tyre('fl', -0.8, car.z, 0.8, 24);
    wake.tyre('fr', 0.8, car.z, 0.8, 24);
    wake.update(1 / 60, car, 0, 0.9, sky);
  }
  assert.equal(wake.mesh.visible, true);
  const w = wake as unknown as { h: Float32Array; mask: Float32Array };
  let peak = 0, dry = 0, finite = true;
  for (let i = 0; i < w.h.length; i++) {
    if (!Number.isFinite(w.h[i])) finite = false;
    peak = Math.max(peak, Math.abs(w.h[i]));
    if (w.mask[i] < 0.02) dry = Math.max(dry, Math.abs(w.h[i]));
  }
  assert.ok(finite, 'no NaN / Infinity in the wave field');
  assert.ok(peak > 0.005, `the tyres disturbed the water (peak ${peak})`);
  assert.ok(peak < 1, `the waves stay bounded (peak ${peak})`);
  assert.equal(dry, 0, 'no waves on dry road');
});

test('no standing water: the wake overlay is hidden', () => {
  const wake = new WaterWake(new THREE.Scene(), { ground: () => 0, water: () => 0 });
  wake.update(1 / 60, new THREE.Vector3(), 1, 0.9, sky);
  assert.equal(wake.mesh.visible, false);
});

const step = (lr: InstanceType<typeof LensRain>, secs: number, o: Partial<Parameters<InstanceType<typeof LensRain>['update']>[0]>) => {
  for (let t = 0; t < secs; t += 1 / 30) lr.update({ dt: 1 / 30, rain: 1, speed: 0, crossWind: 0, headWind: 0, gust: 0, exposed: true, mode: 'lens', aspect: 16 / 9, ...o });
};
const drops = (lr: unknown) => (lr as { drops: { x: number; y: number; r: number; vy: number }[] }).drops;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('rain collects on the lens, and nothing lands under cover', () => {
  const lr = new LensRain(rnd, 'mid');
  step(lr, 6, {});
  assert.ok(drops(lr).length > 10, `drops gathered (${drops(lr).length})`);
  const dry = new LensRain(rnd, 'mid');
  step(dry, 6, { exposed: false });
  assert.equal(drops(dry).length, 0);
});

test('on a windscreen at speed the airflow drives the big drops UP the glass; at rest they run down', () => {
  const fast = new LensRain(rnd, 'mid');
  step(fast, 1, { mode: 'windscreen', speed: 40 });
  (fast as unknown as { drops: unknown[] }).drops = [{ x: 0.5, y: 0.6, r: 0.012, vx: 0, vy: 0, age: 1, life: 1e9, trail: 0, stretch: 1 }];
  step(fast, 0.5, { mode: 'windscreen', speed: 40, rain: 0 });
  const up = drops(fast).find((d) => d.r > 0.008);
  assert.ok(!up || up.y < 0.6, 'the big drop moved up (or ran off the top)');
  const slow = new LensRain(rnd, 'mid');
  step(slow, 1, { mode: 'windscreen', speed: 0, rain: 0 });
  (slow as unknown as { drops: unknown[] }).drops = [{ x: 0.5, y: 0.4, r: 0.012, vx: 0, vy: 0, age: 1, life: 1e9, trail: 0, stretch: 1 }];
  step(slow, 0.5, { mode: 'windscreen', speed: 0, rain: 0 });
  const down = drops(slow).find((d) => d.r > 0.008);
  assert.ok(down && down.y > 0.4, 'the big drop ran down');
});

test('a puddle splash throws a burst of water over the glass', () => {
  const lr = new LensRain(rnd, 'mid');
  step(lr, 0.2, { rain: 0 });
  assert.equal(drops(lr).length, 0);
  lr.splash(1, 1);
  step(lr, 0.1, { rain: 0 });
  assert.ok(drops(lr).length > 30, `splash drops (${drops(lr).length})`);
  assert.equal(lr.amount, 1);
});
