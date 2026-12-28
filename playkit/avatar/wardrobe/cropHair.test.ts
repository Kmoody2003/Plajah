import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three'; import { cropField } from './cropHair'; import { REGION, type BodyMap } from './bodyMap';

/** a ball for a head, its top half scalp, cut open down the back as a skin's picture is */
function ball(): BodyMap {
  const g = new THREE.SphereGeometry(0.1, 48, 32); g.translate(0, 1.6, 0); const p = g.attributes.position.array as Float32Array, count = p.length / 3;
  return { count, pos: p, normal: g.attributes.normal.array, index: g.index!.array, region: Uint8Array.from({ length: count }, (_, i) => (p[i * 3 + 1] > 1.55 ? REGION.scalp : REGION.skin)), head: { eyeL: new THREE.Vector3(0.03, 1.6, 0.09), centre: new THREE.Vector3(0, 1.6, 0), chinY: 1.5, crown: 1.7 } } as unknown as BodyMap;
}
test('a fade is shorter and sparser below, whole on top, and gone past the hairline; no seam down the back', () => {
  const m = ball(), f = cropField(m, { top: 0.016, fade: 0.85, coil: true }), at = (lo: number, hi: number, a: Float32Array) => { const l = f.verts.map((v, j) => [m.pos[v * 3 + 1], a[j]]).filter(([y]) => y >= lo && y < hi); return l.reduce((s, [, x]) => s + x, 0) / l.length; };
  assert.ok(at(1.68, 1.71, f.long) > 0.0155); assert.ok(at(1.57, 1.59, f.long) < 0.006); assert.ok(at(1.57, 1.59, f.dense) < 0.5); assert.ok(at(1.68, 1.71, f.dense) > 0.98);
  assert.ok(f.verts.every((v) => m.pos[v * 3 + 1] > 1.5)); const seen = new Set(f.verts.map((v) => [0, 1, 2].map((q) => m.pos[v * 3 + q].toFixed(4)).join())); assert.equal(seen.size, f.verts.length);
});
