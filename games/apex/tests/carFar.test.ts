import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAR_FAR, CAR_GONE, FarCars, type WheelSpots } from '../src/carFar';

const WHEELS: WheelSpots = { x: [0.8, -0.8, 0.8, -0.8], y: [0.35, 0.35, 0.35, 0.35], z: [1.4, 1.4, -1.4, -1.4], r: [0.35, 0.35, 0.35, 0.35] };
const named = (m: THREE.Material, name: string): THREE.Material => Object.assign(m, { name });
function body(): THREE.Group {
  const g = new THREE.Group(), lod = new THREE.LOD(), level = (seg: number): THREE.Group => {
    const l = new THREE.Group();
    l.add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 4.4, seg, seg, seg).translate(0, 0.7, 0), named(new THREE.MeshPhysicalMaterial(), 'x-paint')));
    l.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2).translate(0, 1.2, 0), named(new THREE.MeshPhysicalMaterial({ transparent: true }), 'x-glass')));
    return l;
  };
  lod.addLevel(level(8), 0); lod.addLevel(level(1), 40); g.add(lod);
  for (let i = 0; i < 30; i++) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()));
  return g;
}
const draws = (o: THREE.Object3D): number => { let n = 0; o.traverseVisible((x) => { if ((x as THREE.Mesh).isMesh) n++; }); return n; };
const rig = () => { const car = new THREE.Group(), real = body(); car.add(real); const cam = new THREE.PerspectiveCamera(50, 16 / 9), fc = Object.assign(new FarCars(), { budgetMs: Infinity });
  return { car, real, cam, fc, at(d: number, lit = false, keep = false) { car.position.set(d * 0.6, 3, d * 0.8); cam.position.set(0, 3, 0); fc.begin(); fc.step(car, cam, 0xcc2200, () => WHEELS, lit, keep); } }; };

test('one draw far away, the real car up close, nothing past the horizon', () => {
  const r = rig(), full = draws(r.car);
  r.at(10); assert.equal(draws(r.car), full);
  r.at(CAR_FAR * 3); assert.equal(draws(r.car), 1);
  r.at(CAR_FAR * 3, true); assert.equal(draws(r.car), 2, 'lamps after dark');
  r.at(CAR_GONE * 4); assert.equal(draws(r.car), 0);
  r.at(10); assert.equal(draws(r.car), full);
  r.at(CAR_FAR * 3, false, true); assert.equal(draws(r.car), full, 'a replay keeps the real car');
});

test('the stand-in is the car: same size, its paint, wheels on the ground, whatever the car pose', () => {
  const r = rig(); r.car.rotation.set(0.1, 2, 0); r.at(CAR_FAR * 3);
  const m = r.car.children.find((c) => c.name === 'far-car') as THREE.Mesh, b = m.geometry.boundingBox!;
  assert.ok(Math.abs(b.max.z - 2.2) < 1e-3 && Math.abs(b.max.y - 1.4) < 1e-3 && Math.abs(b.min.y) < 1e-3, JSON.stringify(b));
  const c = m.geometry.getAttribute('color'), paint = new THREE.Color(0xcc2200);
  assert.ok(Math.abs(c.getX(0) - paint.r) < 1e-3 && Math.abs(c.getY(0) - paint.g) < 1e-3);
});

test('a stand-in is made over several frames, and the real car shows until it is done', () => {
  const r = rig(); r.fc.budgetMs = 0.05; const full = draws(r.car); let frames = 0;
  while (draws(r.car) === full && frames < 100) { r.at(CAR_FAR * 3); frames++; }
  assert.equal(draws(r.car), 1); assert.ok(frames > 2 && frames < 100, String(frames));
});

test('a body that arrives while the car is far replaces the old stand-in', () => {
  const r = rig(); r.at(CAR_FAR * 3);
  const old = r.car.children.find((c) => c.name === 'far-car');
  while (r.car.children.length) r.car.remove(r.car.children[0]);
  const next = body(); r.car.add(next);
  r.at(CAR_FAR * 3);
  const now = r.car.children.filter((c) => c.name === 'far-car');
  assert.equal(now.length, 1); assert.notEqual(now[0], old); assert.equal(draws(r.car), 1);
  r.at(10); assert.equal(next.visible, true); assert.equal(draws(r.car), draws(next));
});
