import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as T from 'three/webgpu';
import { finishCastMesh, setCastQuality, wildlifeSurface } from '../../games/rift-realm/src/castSurface';
import { enableDualQuaternionSkinning } from '../../playkit/character/dqSkinning';

const root = 'public/games/rift-realm/assets/characters/';
function read(file: string) {
  const bytes = readFileSync(root + file);
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
}
const files = readdirSync(root).filter(f => f.endsWith('.glb'));
assert(files.length);
for (const file of files) {
  const original = read(file), packed = read('gpu/' + file);
  const forge = (g: any) => g.nodes.map((n: any) => n.extras?.forge).filter(Boolean);
  assert.deepEqual(forge(packed), forge(original), file);
  assert.deepEqual(packed.skins, original.skins, file);
  assert.deepEqual(packed.materials, original.materials, file);
}
for (const tier of ['low','intel','high'] as const) {
  setCastQuality(tier);
  const source = new T.MeshStandardMaterial({ aoMap: new T.Texture(), roughnessMap: new T.Texture(),
    normalMap: new T.Texture(), normalScale: new T.Vector2(1.15, -1.15), alphaTest: 0.5 });
  const animal = wildlifeSurface(source);
  assert.equal(animal.aoMap, source.aoMap);
  assert.equal(animal.alphaTest, 0.5);
  assert(animal.normalScale.equals(source.normalScale));
  assert.equal(!!animal.roughnessNode, tier === 'high');
  const mesh = new T.SkinnedMesh(new T.BufferGeometry(), source);
  finishCastMesh(mesh);
  enableDualQuaternionSkinning(mesh);
  assert.equal(!!(mesh.material as unknown as T.MeshStandardNodeMaterial).roughnessNode, tier === 'high');
  assert.equal(mesh.receiveShadow, tier !== 'low');
}
console.log(files.length, 'model pairs and all three graphics profiles passed');
import { fitReactor } from '../../games/rift-realm/src/reactor';
function testSockets() {
  for (const name of ['robot_paladin','robot_paladin_armed','seraph_9']) {
    const g = read(name+'.glb');
    const root = new T.Group();
    const nodes = g.nodes.map((n:any) => {
      const obj = new T.Group();
      obj.name = n.name;
      if(n.translation) obj.position.fromArray(n.translation);
      if(n.rotation) obj.quaternion.fromArray(n.rotation);
      return obj;
    });
    g.nodes.forEach((n:any,i:number)=>n.children?.forEach((j:number)=>nodes[i].add(nodes[j])));
    g.scenes[0].nodes.forEach((i:number)=>root.add(nodes[i]));
    fitReactor(root,name+'.glb');
    const core=root.getObjectByName('SoulCore')!;
    assert.equal(core?.parent?.name,'Spine2',name);
    assert.equal(core.children.length,2);
    const before=core.getWorldPosition(new T.Vector3());
    core.parent!.rotation.y+=0.4;
    const after=core.getWorldPosition(new T.Vector3());
    assert(after.distanceTo(before)>0.01);
    console.log(name,before.toArray(),after.distanceTo(before));
  }
}
testSockets();
