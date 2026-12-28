import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as lighting from '../../../playkit/render/webglLighting';

const Rig = Object.values(lighting).find((v) => typeof v === 'function' && /setGiStrength/.test(String(v))) as unknown as new (parent: THREE.Object3D, o: object) => { setEnabled(on: boolean): void };
const lit = (s: THREE.Scene): number => s.children.filter((c) => (c as THREE.PointLight).isPointLight && c.visible).length;

test('a steady lamp pool never changes the number of lights; the usual one starts dark', () => {
  const a = new THREE.Scene(), rig = new Rig(a, { activePointLights: 4, steadyPool: true });
  assert.equal(lit(a), 4); rig.setEnabled(false); assert.equal(lit(a), 4); rig.setEnabled(true); assert.equal(lit(a), 4);
  const b = new THREE.Scene(); new Rig(b, { activePointLights: 4 }); assert.equal(lit(b), 0);
});
