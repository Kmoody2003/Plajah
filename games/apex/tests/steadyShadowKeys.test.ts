import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { ShadowNode } from 'three/webgpu';
import { installSteadyShadowKeys, steadyShadowKeys } from '../../../playkit/render/steadyShadowKeys';

/** the shared shadow material as three makes it, steadied the way a shadow pass would */
function shadowMaterial(): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial() as THREE.NodeMaterial & { isShadowPassMaterial: boolean };
  m.isShadowPassMaterial = true;
  const proto = ShadowNode.prototype as unknown as { renderShadow: (f: unknown) => void };
  assert.equal(installSteadyShadowKeys(), true);
  // run the patched method against a stand-in for `this` whose own draw does nothing
  const patched = proto.renderShadow;
  try { patched.call({ shadow: { updateMatrices() {}, mapSize: {} }, shadowMap: { setSize() {} }, light: {} }, { scene: { overrideMaterial: m, name: '' }, renderer: { render() {} } }); } catch { /* three's own body may want more than the stand-in has */ }
  return m;
}

test('a caster sees the same version every frame, whatever the casters before it were', () => {
  steadyShadowKeys.enabled = true;
  const m = shadowMaterial(), seen = { solid: new Set<number>(), cut: new Set<number>() };
  for (let frame = 0; frame < 5; frame++) for (const a of [0, 0.5, 0, 0, 0.3, 0.5, 0]) { m.alphaTest = a; (a > 0 ? seen.cut : seen.solid).add(m.version); }
  assert.equal(seen.solid.size, 1);
  assert.equal(seen.cut.size, 1);
  assert.notDeepEqual([...seen.solid], [...seen.cut]);          // a caster that changes kind still sees a new number and is rebuilt
  assert.equal(m.alphaTest, 0);
});

test('a real change to the shadow material still moves every caster', () => {
  steadyShadowKeys.enabled = true;
  const m = shadowMaterial();
  m.alphaTest = 0; const solid = m.version; m.alphaTest = 0.5; const cut = m.version;
  m.needsUpdate = true;
  assert.notEqual(m.version, cut); assert.notEqual(m.version, solid);
  m.alphaTest = 0; assert.notEqual(m.version, solid); assert.notEqual(m.version, cut);
});

test('switched off, it behaves as three does', () => {
  const m = shadowMaterial();
  steadyShadowKeys.enabled = false;
  m.alphaTest = 0; const v = m.version;
  m.alphaTest = 0.5; assert.notEqual(m.version, v);
  const w = m.version; m.alphaTest = 0.2; assert.equal(m.version, w);
  steadyShadowKeys.enabled = true;
});

test('other materials are left alone', () => {
  const m = new THREE.MeshStandardNodeMaterial(), d = Object.getOwnPropertyDescriptor(m, 'version')!;
  assert.equal('value' in d, true);
});
