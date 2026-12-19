import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {raceLoft} from '../src/raceLoft';

for(const id of 'vanguard solstice veloce voltstrike kuronuma sidewinder apex_tcr zephyr_emotion ironhide terracorsa continental'.split(' ')) test(id+' uses separate indexed paint and trim at every race LOD',()=>{
  const spec=JSON.parse(fs.readFileSync(new URL('../car/'+id+'/spec.json',import.meta.url),'utf8'));
  const t=spec.textured;
  assert.equal(t.lods.length,3);
  for(const [,name] of t.lods){
    const raw=fs.readFileSync(new URL('../../../public'+t.dir+t.racePaint+name+'.glb',import.meta.url));
    assert.equal(raw.readUInt32LE(8),raw.length);
    const end=20+raw.readUInt32LE(12);
    const doc=JSON.parse(raw.subarray(20,end).toString());
    assert.deepEqual(doc.nodes.map((node:{name:string})=>node.name),['paint','trim']);
    for(const mesh of doc.meshes){
      const prim=mesh.primitives[0],attr=prim.attributes;
      const count=doc.accessors[attr.POSITION].count;
      assert.equal(doc.accessors[attr.NORMAL].count,count);
      assert.equal(doc.accessors[attr.TEXCOORD_0].count,count);
      const indices=doc.accessors[prim.indices],view=doc.bufferViews[indices.bufferView];
      assert.ok(indices.count>0 && indices.count%3===0);
      for(let i=0;i<indices.count;i++)assert.ok(raw.readUInt32LE(end+8+view.byteOffset+i*4)<count);
    }
  }
});

test('race lofts stay within authored width and height and have outward caps',()=>{
  for(const lean of [true,false]){
    const g=raceLoft([[-2,0.4,0.2,0.6],[-1.9,0.8,0.12,0.9],[1.4,0.65,0.15,0.7]],0,lean);
    g.computeBoundingBox();
    assert.ok(g.boundingBox!.max.x<=0.801 && g.boundingBox!.max.y<=0.901);
    const n=g.attributes.normal;
    assert.ok(n.array.every(Number.isFinite));
    // The first station flares 40 cm over just 10 cm, so its side normal points mostly aft.
    assert.ok(n.getX(0)>0 && n.getZ(0)<-0.9);
    const rings=lean?32:56;
    assert.ok(n.getZ(n.count-2*rings)<-0.99 && n.getZ(n.count-1)>0.99);
  }
});

