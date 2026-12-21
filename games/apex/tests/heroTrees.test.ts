import test from 'node:test';
import assert from 'node:assert/strict';
const ctx2d: any = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const fakeEl = () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
(globalThis as any).document ??= { createElement: fakeEl, createElementNS: fakeEl };
(globalThis as any).location ??= { search: '' };
import {readFileSync} from 'node:fs';
import {fetchHeroes,heroLevel} from '../src/foliage/heroTrees';
const base='games/apex/src/foliage/generated/';
const manifest=JSON.parse(readFileSync(base+'foliage-manifest.json','utf8'));
async function load(name:string){return Uint8Array.from(readFileSync(base+name)).buffer;}

test('both species use all three normalized levels and restore detail on camera cuts',async()=>{
  const trees=await fetchHeroes(manifest,load);
  assert.equal(trees.size,2);
  for (const t of trees.values()){
    assert.equal(heroLevel(t,5,2),0);
    assert.equal(heroLevel(t,150,0),2);
    assert.equal(heroLevel(t,t.near,0),0);
    assert.equal(heroLevel(t,t.near,1),1);
    for(const {leaves,bark} of t.levels){
      assert.equal(leaves.getAttribute('color').count,leaves.getAttribute('position').count);
      assert.ok(Math.abs(Math.max(leaves.boundingBox!.max.y,bark.boundingBox!.max.y)-1)<.1);
    }
  }
});
test('truncated oak preserves fir and permits procedural oak fallback',async()=>{
  const trees=await fetchHeroes(manifest,n=>n.includes('oak')?Promise.resolve(new ArrayBuffer(8)):load(n));
  assert.deepEqual([...trees.keys()],[107]);
});
test('Apex tree field routes each trunk and crown exactly once across shadow and detail bands',async()=>{
  const {EzTreeField}=await import('../src/ezforest');
  const {Vector3}=await import('three');
  const trees=await fetchHeroes(manifest,load);
  const points=[5,40,120].flatMap(x=>[[x,0,1,.5,1],[x,1,0,.5,1]]);
  for(const library of [trees,undefined]){
    const field=new EzTreeField(points,()=>0,()=>1,true,undefined,undefined,library);
    for(const x of [0,110,0,500]){
      field.update(.5,new Vector3(x,2,0),new Vector3(1,0,0),1000);
      assert.equal(field.count,x===500?0:6);
      const instances=field.group.children.reduce((n,m)=>n+(m as import('three').InstancedMesh).count,0);
      assert.equal(instances,field.count*2);
      if(x===0)assert.deepEqual(field.group.userData.heroCounts,library?[2,2,2]:[0,0,0]);
    }
  }
});
(globalThis as any).Image ??= class { addEventListener() {} };

test('downtown street planting routes non-default broadleaf sites to hero oak',async()=>{
  const {EzTreeField}=await import('../src/ezforest');
  const {Vector3}=await import('three');
  const trees=await fetchHeroes(manifest,load);
  const field=new EzTreeField([[5.03,0,0,.21,1]],()=>0,()=>1,false,undefined,undefined,trees,true);
  field.setQuality(.58);
  field.update(.5,new Vector3(0,2,0),new Vector3(1,0,0),1000);
  assert.equal(field.count,1);
  assert.deepEqual(field.group.userData.heroCounts,[1,0,0]);
});
