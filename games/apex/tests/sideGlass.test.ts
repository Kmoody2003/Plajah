import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {cutSideGlass} from '../src/sideGlass';

for(const id of ['corsair','solstice','voltstrike'])test(id+' window cut conserves surface, UVs and winding on both sides',()=>{
  for(const side of [-1,1]){
    const g=new T.PlaneGeometry(2.4,1,6,4).rotateY(side*Math.PI/2).translate(.65*side,1,0);
    const cls=cutSideGlass(g,id,null)!;
    assert.ok(cls.includes(0)&&cls.includes(1));
    assert.equal(g.index!.count,cls.length*3);
    const p=g.attributes.position,uv=g.attributes.uv,n=g.attributes.normal;
    let total=0;
    for(let i=0;i<cls.length;i++){
      const [a,b,c]=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(p,g.index!.getX(i*3+j)));
      const area=b.sub(a).cross(c.sub(a)).x*side*.5;
      assert.ok(area>=-1e-8);
      total+=area;
    }
    assert.ok(Math.abs(total-2.4)<1e-5);
    for(let i=0;i<p.count;i++){
      assert.ok(Math.abs(uv.getX(i)-(.5-side*p.getZ(i)/2.4))<1e-5);
      assert.ok(Math.abs(n.getX(i)-side)<1e-5);
    }
  }
});
