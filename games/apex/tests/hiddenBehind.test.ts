import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { boxesOf, HiddenBehind, Skyline, type Solid } from '../../../playkit/render/hiddenBehind';

let seed = 7; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** does the straight line from a to b go through the box? (the box stands on the ground, however deep) */
function blocks(s: Solid, a: number[], b: number[]): boolean {
  const c = Math.cos(s.rot), n = Math.sin(s.rot), loc = (p: number[]): number[] => { const dx = p[0] - s.x, dz = p[2] - s.z; return [dx * c - dz * n, p[1], dx * n + dz * c]; }, p = loc(a), q = loc(b); let t0 = 0, t1 = 1;
  for (const [i, h] of [[0, s.hw], [2, s.hd]]) { const d = q[i] - p[i]; if (Math.abs(d) < 1e-9) { if (Math.abs(p[i]) > h) return false; continue; } const u = (-h - p[i]) / d, v = (h - p[i]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
  const d = q[1] - p[1]; if (Math.abs(d) < 1e-9) return t0 <= t1 && p[1] <= s.top; const u = (s.top - p[1]) / d; if (d > 0) t1 = Math.min(t1, u); else t0 = Math.max(t0, u); return t0 <= t1;
}

test('never hides anything a straight line can reach, from any place within the slack', () => {
  const sky = new Skyline(), slack = 2.5; let hidden = 0, asked = 0;
  for (let town = 0; town < 12; town++) {
    const solids: Solid[] = Array.from({ length: 70 }, () => ({ x: rnd() * 600 - 300, z: rnd() * 600 - 300, hw: 6 + rnd() * 25, hd: 6 + rnd() * 25, rot: rnd() * 7, top: 4 + rnd() * 25 }));
    const eye = [rnd() * 100 - 50, 1 + rnd() * 14, rnd() * 100 - 50]; sky.look(solids, eye[0], eye[1], eye[2], slack, 700);
    for (let i = 0; i < 1500; i++) {
      const x = rnd() * 700 - 350, z = rnd() * 700 - 350, w = 1 + rnd() * 12, d = 1 + rnd() * 12, top = rnd() * 16; asked++; if (!sky.hides(x, z, x + w, z + d, top)) continue; hidden++;
      for (let k = 0; k < 8; k++) { const a = rnd() * 7, r = rnd() * slack, from = [eye[0] + Math.cos(a) * r, eye[1] + (rnd() * 2 - 1) * slack, eye[2] + Math.sin(a) * r], to = [x + (k & 1) * w, top - (k > 5 ? rnd() * 3 : 0), z + (k >> 1 & 1) * d]; assert.ok(solids.some((s) => blocks(s, from, to)), `seen from ${from} at ${to}`); }
    }
  }
  assert.ok(hidden > asked * 0.2, `a town should hide a good part of what is in it: ${hidden} of ${asked}`);
});

test('a building hides what stands behind it, not what stands before it, beside it or above it', () => {
  const sky = new Skyline(); sky.look([{ x: 40, z: 0, hw: 10, hd: 30, rot: 0, top: 20 }], 0, 3, 0, 1, 700);
  assert.equal(sky.hides(100, -5, 110, 5, 10), true); assert.equal(sky.hides(15, -5, 20, 5, 2), false); assert.equal(sky.hides(100, 120, 110, 130, 5), false); assert.equal(sky.hides(100, -5, 110, 5, 90), false);
  sky.look([{ x: 40, z: 0, hw: 10, hd: 30, rot: 0, top: 20 }], 0, 60, 0, 1, 700); assert.equal(sky.hides(300, -5, 310, 5, 5), false, 'seen from above the roof');
});

test('a merged mesh is asked box by box, and one of many pieces is too', () => {
  const a = new THREE.BoxGeometry(2, 4, 2).translate(0, 2, 0), m = new THREE.InstancedMesh(a, new THREE.MeshBasicMaterial(), 2); m.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 0, 5)); m.setMatrixAt(1, new THREE.Matrix4().makeTranslation(306, 0, 5)); m.updateMatrixWorld();
  const b = boxesOf(m, 12, 0)!; assert.equal(b.length, 10); assert.deepEqual([...b.slice(0, 5)], [4, 4, 6, 6, 4]); assert.equal(boxesOf(new THREE.Mesh(new THREE.BufferGeometry())), null);
});

test('only the given camera skips things; what moves or changes is drawn again; off means off', () => {
  const root = new THREE.Group(), cam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000), other = cam.clone(), mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()); mesh.position.set(100, 2, 0); root.add(mesh); root.updateMatrixWorld(true);
  cam.position.set(0, 3, 0); cam.lookAt(100, 2, 0); cam.updateMatrixWorld(); const solids: Solid[] = [{ x: 40, z: 0, hw: 10, hd: 30, rot: 0, top: 20 }]; let on = true;
  const h = new HiddenBehind({ roots: () => [root], solids: () => solids, camera: cam, on: () => on, budget: 50 }), f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)) as unknown as { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean };
  h.update(); assert.equal(f.intersectsObject(mesh, cam), false); assert.equal(f.intersectsObject(mesh, other), true); assert.equal(f.intersectsObject(mesh), true); h.update(); assert.equal(h.stats.hidden, 1);
  on = false; h.update(); assert.equal(f.intersectsObject(mesh, cam), true); on = true; h.update(); assert.equal(f.intersectsObject(mesh, cam), false);
  const free = mesh.clone(); free.position.x = 102; free.updateMatrixWorld(true); assert.equal(f.intersectsObject(free, cam), true, 'not under the roots');
  mesh.position.x = 101; root.updateMatrixWorld(true); assert.equal(f.intersectsObject(mesh, cam), true, 'it moved: never hidden again'); cam.position.z = 4; h.update(); assert.equal(f.intersectsObject(mesh, cam), true);
});
