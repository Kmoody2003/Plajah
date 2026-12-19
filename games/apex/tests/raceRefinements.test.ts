import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {refineGtr} from '../src/gtrRefinement';
import {fitSovereignMirrors} from '../src/sovereignMirrors';

for(const file of ['lod0','lod1','lod2']){
  test(file+' GTR lamps have outward normals, finite UVs and independent damage buffers',()=>{
    const a:Record<string,T.BufferGeometry>={},b:Record<string,T.BufferGeometry>={};
    refineGtr(a,file);refineGtr(b,file);
    for(const [name,g] of Object.entries(a)){
      assert.ok(g.index);
      assert.notEqual(g.attributes.position.array,b[name].attributes.position.array);
      for(const attr of Object.values(g.attributes))assert.ok(attr.array.every(Number.isFinite));
      if(name==='optic_head'||name==='optic_tail'){
        const sign=name==='optic_head'?1:-1;
        for(let i=0;i<g.attributes.normal.count;i++){
          assert.ok(sign*g.attributes.normal.getZ(i)>0);
          assert.ok(sign*g.attributes.position.getZ(i)>2.08);
        }
      }
    }
  });
  test(file+' Sovereign mirrors follow the door and have symmetric spans',()=>{
    const parts:Record<string,T.BufferGeometry>={};
    fitSovereignMirrors(parts,file);
    for(const [k,g] of Object.entries(parts)){
      assert.ok(g.index && g.attributes.uv && g.attributes.normal);
      g.computeBoundingBox();
      const bb=g.boundingBox!;
      assert.ok(bb.min.z>0.4 && bb.max.z<0.72,k);
      assert.ok(bb.min.y>0.84 && bb.max.y<1.09);
    }
    const left=parts['doorL_paint#cap'].boundingBox!,right=parts['doorR_paint#cap'].boundingBox!;
    assert.ok(Math.abs(left.max.x+right.min.x)<0.001);
  });
}
