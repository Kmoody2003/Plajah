import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { bakeArchitectureLight } from '../../games/era-clash-3d/src/core/architectureLight';
import { collide, CollisionWorld } from '../../games/era-clash-3d/src/core/collision';
import { CharacterLod } from '../../games/era-clash-3d/src/core/perfKit';
import { tileTerrain } from '../../games/era-clash-3d/src/ground';

const group = new T.Group(), mat = new T.MeshStandardNodeMaterial();
const wall = new T.Mesh(new T.BoxGeometry(4, 3, .2).translate(0, 1.5, 0), mat);
const roof = new T.Mesh(new T.BoxGeometry(7, .2, 5).translate(0, 3.3, 0), mat);
group.add(wall, roof);
bakeArchitectureLight([group], [mat]);
const light = wall.geometry.attributes.color;
assert.equal(light.itemSize, 4, 'WebGPU requires four components for packed RGBA8');
assert.equal(light.getW(16), 1);
assert.ok(light.getX(16) < .95 && light.getX(16) > 0);
assert.ok(light.getX(16) > light.getZ(16));
assert.equal(roof.geometry.attributes.color.getX(8), 1);

const scene = new T.Scene();
const floor = new T.Mesh(new T.PlaneGeometry(20, 20, 8, 8).rotateX(-Math.PI/2));
floor.position.y = -1;
const step = new T.Mesh(new T.BoxGeometry(2, 1, 2).toNonIndexed());
step.position.set(2, 0, 3);
scene.add(collide(floor), collide(step));
const world = new CollisionWorld(scene);
world.rebuild();
assert.equal(world.groundAt(2, 3, 4), .5);
assert.equal(world.groundAt(0, 0, 4), -1);
assert.equal(world.debugMesh.geometry.attributes.position.count, 81+36);
assert.equal(world.debugMesh.geometry.index!.count, 384+36);

const terrain = new T.Mesh(new T.PlaneGeometry(175, 121, 175, 121).rotateX(-Math.PI/2), mat);
const parent = new T.Group();
tileTerrain(parent, terrain);
assert.equal(terrain.visible, false);
const original = terrain.geometry.index!.array;
const seen = new Set<number>();
for (const child of parent.children) {
  const geo = (child as T.Mesh).geometry;
  assert.equal(geo.attributes.position, terrain.geometry.attributes.position);
  const idx = geo.index!.array;
  for (let i = 0; i < idx.length; i += 6) {
    const v = idx[i], offset = (v - Math.floor(v / 176)) * 6;
    assert.ok(!seen.has(v));
    seen.add(v);
    for (let j = 0; j < 6; j++) assert.equal(idx[i+j], original[offset+j]);
  }
}
assert.equal(seen.size, 175*121);

const camera = new T.PerspectiveCamera(55, 1.6, .1, 100);
const actor = new T.SkinnedMesh(new T.BoxGeometry());
scene.add(actor);
const lod = new CharacterLod(scene, camera, { mid: 40, far: 60, shadow: 10, hide: 80 });
actor.position.z = 30;
scene.updateMatrixWorld();
lod.tick(.016);
assert.equal(actor.layers.mask, 0);
actor.position.z = -30;
scene.updateMatrixWorld();
lod.tick(.016);
assert.equal(actor.layers.mask, 1);
console.log('PASS facade occlusion and bounce, mixed terrain collision, character culling and restoration');
