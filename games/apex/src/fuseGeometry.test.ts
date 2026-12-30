import { describe, it } from 'node:test'; import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fuseSteps, runSteps } from './fuseGeometry';

describe('fuseSteps', () => {
  const place = (x: number, r: number, s: [number, number, number]): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(x, 2, -x * 3), new THREE.Quaternion().setFromEuler(new THREE.Euler(r, r * 2, 0.3)), new THREE.Vector3(...s));
  const bare = new THREE.SphereGeometry(1, 9, 7); bare.deleteAttribute('uv'); bare.deleteAttribute('normal');
  const pieces = [
    { geometry: new THREE.BoxGeometry(1, 2, 3) as THREE.BufferGeometry, matrix: place(0, 0.2, [1, 1, 1]) },
    { geometry: new THREE.CylinderGeometry(1, 2, 3, 11).toNonIndexed(), matrix: place(9, 1.1, [1, 4, 0.5]) },
    { geometry: new THREE.TorusGeometry(2, 0.4, 6, 14) as THREE.BufferGeometry, matrix: place(-40, 2.2, [-1, 1, 1]) },
  ];
  it('gives what copying, moving and merging gave, corner for corner', () => {
    const old = mergeGeometries(pieces.map((p) => { const g = p.geometry.clone().applyMatrix4(p.matrix); return g.index ? g.toNonIndexed() : g; }), false)!;
    old.computeBoundingSphere(); old.computeBoundingBox();
    const now = runSteps(fuseSteps(pieces))!;
    for (const n of ['position', 'normal', 'uv']) { const a = old.getAttribute(n).array, b = now.getAttribute(n).array; assert.equal(b.length, a.length); let worst = 0; for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i])); assert.ok(worst < 2e-5, `${n} ${worst}`); }
    assert.ok(Math.abs(now.boundingSphere!.radius - old.boundingSphere!.radius) < 1e-3); assert.ok(now.boundingBox!.min.distanceTo(old.boundingBox!.min) < 1e-3);
  });
  it('fills in what a piece lacks, and carries extra attributes', () => {
    const g = runSteps(fuseSteps([{ geometry: bare, matrix: place(1, 0, [1, 1, 1]) }]))!; assert.equal(g.getAttribute('normal').count, g.getAttribute('position').count); assert.ok(Math.hypot(g.getAttribute('normal').getX(0), g.getAttribute('normal').getY(0), g.getAttribute('normal').getZ(0)) > 0.5);
    const t = pieces[0].geometry.clone(); t.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(24).map((_, i) => i), 1));
    const f = runSteps(fuseSteps([{ geometry: t, matrix: new THREE.Matrix4() }, { geometry: t, matrix: new THREE.Matrix4() }], ['phase']))!; assert.equal(f.getAttribute('phase').getX(40), t.index!.getX(4));
  });
});
