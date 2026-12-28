import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWebglFrameGuard, healNodeMaterials, keepSkinsFresh, plainTwin } from '../../../playkit/render/webglMaterialGuard';

/** what a node material looks like to the WebGL renderer, without loading three's WebGPU build */
function nodeMat(type: string, over: Record<string, unknown> = {}): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ color: 0x336699, roughness: 0.3 });
  return Object.assign(m, { isNodeMaterial: true, type }, over);
}

test('a node material becomes a plain one with the same plain look; plain ones are left alone', () => {
  const map = new THREE.Texture();
  const t = plainTwin(nodeMat('MeshStandardNodeMaterial', { map })) as THREE.MeshStandardMaterial;
  assert.equal(t.type, 'MeshStandardMaterial'); assert.equal(t.color.getHex(), 0x336699); assert.equal(t.roughness, 0.3); assert.equal(t.map, map);
  const plain = new THREE.MeshBasicMaterial(); assert.equal(plainTwin(plain), plain);
});

test('shared materials stay shared, arrays are handled, and shapeless glows are hidden', () => {
  const root = new THREE.Group(), shared = nodeMat('MeshPhysicalNodeMaterial'), g = new THREE.BoxGeometry(), plain = new THREE.MeshBasicMaterial();
  const a = new THREE.Mesh(g, shared), b = new THREE.Mesh(g, [shared, plain]); root.add(a, b);
  assert.equal(healNodeMaterials(root).length > 0, true);
  assert.equal(a.material, (b.material as THREE.Material[])[0]); assert.equal((b.material as THREE.Material[])[1], plain);
  assert.equal(healNodeMaterials(root).length, 0);
  assert.equal(plainTwin(nodeMat('MeshBasicNodeMaterial', { transparent: true, opacityNode: {} })).visible, false);
});

test('a frame that throws does not stop the loop, and the next one draws', () => {
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), nodeMat('MeshBasicNodeMaterial')); scene.add(mesh);
  const said: string[] = [], guard = createWebglFrameGuard(scene, (m) => said.push(m));
  const draw = (): void => { if ((mesh.material as { isNodeMaterial?: boolean }).isNodeMaterial) throw new TypeError("Cannot read properties of undefined (reading 'replace')"); };
  assert.equal(guard(draw), false); assert.equal(guard(draw), true);
  const bad = (): void => { throw new Error('other'); };
  guard(bad); guard(bad); assert.equal(said.length, 2);                       // each problem is said once
});

test('a figure refreshed for the shadows is refreshed again on the next frame without shadows', () => {
  // three r184's order: refresh for the view, raise the number, refresh for the shadows
  let seen = -1, refreshed = 0; const refresh = (n: number): void => { if (seen !== n) { seen = n; refreshed++; } };
  const make = (): { r: THREE.WebGLRenderer; frame: (shadows: boolean) => number } => {
    const o = { isWebGLRenderer: true, info: { render: { frame: 0 } }, shadows: false, render() { refresh(o.info.render.frame); const n = refreshed; o.info.render.frame++; if (o.shadows) refresh(o.info.render.frame); o.first = n; }, first: 0 };
    return { r: o as unknown as THREE.WebGLRenderer, frame: (shadows) => { o.shadows = shadows; const before = refreshed; o.render(); return refreshed - before; } };
  };
  const plain = make(); plain.frame(true); assert.equal(plain.frame(false), 0);          // the fault, as three has it
  seen = -1; const kept = make(); keepSkinsFresh(kept.r); keepSkinsFresh(kept.r); kept.frame(true); assert.equal(kept.frame(false), 1);
});
