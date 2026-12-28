import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three'; import { seatTongue } from './mouthSeat';
test('the tongue rests behind the lower teeth and drops with them, least at its root', () => {
  const p: number[] = [], r: number[] = [], ix: number[] = [], jaw: number[] = [], a = 0.25;
  const strip = (y: number, z0: number, z1: number, reg: number, moves: boolean) => { const s = p.length / 3; for (let k = 0; k < 12; k++) { const z = z0 + (z1 - z0) * (k >> 1) / 5, yy = y + (k & 1) * 0.004; p.push((k & 1) * 0.004, yy, z); r.push(reg); jaw.push(0, ...(moves ? [-a * z - 0.002, a * yy] : [0, 0])); if (k > 1) ix.push(s + k - 2, s + k - 1, s + k); } };
  strip(0.01, 0, 0.04, 12, false); strip(-0.01, 0, 0.04, 12, true); strip(0, -0.02, 0.04, 13, false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('_region', new THREE.Float32BufferAttribute(r, 1)); g.setIndex(ix);
  const still = new THREE.Float32BufferAttribute(new Array(p.length).fill(0), 3), M = new THREE.Float32BufferAttribute(jaw, 3); g.morphAttributes.position = [still, M]; g.morphTargetsRelative = true;
  assert.equal(seatTongue(g, 12, 13), 1); assert.equal(seatTongue(g, 12, 13), 0, 'only once');
  const P = g.getAttribute('position'); assert.ok(Math.abs(P.getZ(34) - 0.028) < 1e-6 && Math.abs(P.getY(34) + 0.006) < 1e-6);
  assert.ok(Math.abs(M.getY(34) - (-a * 0.028 - 0.002)) < 1e-4, `the tip goes as the jaw does: ${M.getY(34)}`); assert.ok(Math.abs(M.getY(24)) < 0.0015, 'the root stays'); assert.equal(still.getY(34), 0); assert.equal(M.getY(0), 0, 'the upper teeth stay');
});
