import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Mesh,Raycaster,Vector3} from 'three';

for(const id of ['ironhide','sidewinder','corsair','aurelia']){
  const spec=JSON.parse(fs.readFileSync(new URL('../car/'+id+'/spec.json',import.meta.url),'utf8')).textured;
  for(const [,lod] of spec.lods)test(id+' '+lod+' refit keeps valid hinged panels',async()=>{
    assert.equal(spec.panelDir,'refit/');
    const read=async(dir:string)=>{
      const bytes=fs.readFileSync(new URL('../../../public'+spec.dir+dir+lod+'.glb',import.meta.url));
      const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
      return new Map((scene.children as Mesh[]).map(m=>[m.name,m.geometry]));
    };
    const initial=await read('panels/'),parts=await read(spec.panelDir);
    assert.deepEqual([...parts.keys()].sort(),[...initial.keys()].sort());
    if(id==='sidewinder'){
      const shell=[...parts.values()].map(g=>new Mesh(g));
      for(const side of [-1,1])for(let i=0;i<=8;i++){
        const angle=Math.PI*i/8;
        const hit=(r:number)=>new Raycaster(new Vector3(2*side,.335+r*Math.sin(angle),-1.32+r*Math.cos(angle)),new Vector3(-side,0,0),0,1.18).intersectObjects(shell);
        assert.equal(hit(.344).length,0,'tyre clearance '+i);
        assert.ok(hit(.399).length,'outer lip '+i);
      }
    }
    let delta=0;
    for(const [name,g] of parts){
      const n=g.attributes.position.count;
      for(const key of ['position','normal','uv']){
        assert.equal(g.attributes[key].count,n);
        assert.ok(g.attributes[key].array.every(Number.isFinite));
      }
      assert.ok(g.index && g.index.count>0 && g.index.count%3===0);
      assert.ok(g.index.array.every(i=>i<n));
      delta+=g.index.count-initial.get(name)!.index!.count;
    }
    if(id==='ironhide'){
      const left=parts.get('doorL_paint')!.attributes.position.array;
      const right=parts.get('doorR_paint')!.attributes.position.array;
      assert.equal(left.length,right.length);
      assert.ok(left.every((v,i)=>v===(i%3===0?-right[i]:right[i])));
    }else assert.equal(delta,0);
    if(id==='sidewinder'||id==='aurelia'){
      const key=id==='sidewinder'?'paint':'glass';
      assert.ok(parts.get(key)!.index!.count>initial.get(key)!.index!.count);
    }
  });
}
