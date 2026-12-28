import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { Fn, If, attribute, color, cos, float, mix, normalWorld, positionWorld, struct, texture, uniform, uv, vec3 } from 'three/tsl';
import { childrenOf, installFastNodes } from './fastNodes';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('a node\'s children and a type\'s length come out as three gives them', () => {
  const P = THREE.Node.prototype as any, B = THREE.NodeBuilder.prototype as any, kids = P._getChildren, gen = P.getChildren, len = B.getTypeLength;
  const wave = Fn(([a]: any) => { const v = vec3(a).toVar(); If(v.x.greaterThan(0.5), () => { v.assign(cos(v)); }); return v; });
  const S = struct({ a: 'vec3', b: 'float' }) as any;
  const m = new THREE.MeshStandardNodeMaterial(); m.colorNode = mix(color(0xff0000), texture(new THREE.Texture(), uv()).rgb, float(0.4)) as any; m.positionNode = wave(positionWorld.add(normalWorld.mul(uniform(2)))) as any; m.roughnessNode = attribute('r', 'float') as any;
  const roots: any[] = [m.colorNode, m.positionNode, m.roughnessNode, S(vec3(1, 2, 3), float(1))], all = new Set<any>();
  for (const r of roots) r.traverse((n: any) => all.add(n));
  assert.ok(all.size > 20, String(all.size));
  const before = new Map([...all].map((n) => [n, { kids: kids.call(n), gen: [...gen.call(n)], key: n.getCacheKey(true) }]));
  for (const n of all) assert.deepEqual(childrenOf(n).map((c) => [c.property, c.index, c.childNode.id]), (kids.call(n) as any[]).map((c) => [c.property, c.index, c.childNode.id]));
  const types = ['float', 'vec2', 'vec3', 'ivec4', 'mat2', 'mat3', 'mat4', 'color', 'texture', 'bool', 'uint', 'void', 'OutputType'], was = types.map((t) => len.call(B, t));
  installFastNodes(); installFastNodes();
  for (const [n, w] of before) { assert.deepEqual([...n.getChildren()], w.gen); assert.equal(n.getCacheKey(true), w.key); }
  for (let i = 0; i < 2; i++) assert.deepEqual(types.map((t) => B.getTypeLength(t)), was);
});
