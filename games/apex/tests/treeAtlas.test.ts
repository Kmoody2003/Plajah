import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import {uniform} from 'three/tsl';
import {treeFrame,TreeAtlasBatch,useAtlas} from '../src/foliage/treeAtlas';
import type {HeroTree} from '../src/foliage/heroTrees';

test('all 64 baked directions round trip after tree yaw rotation',()=>{
  for(const yaw of [0,1.4,-2.7])for(let i=0;i<8;i++)for(let j=0;j<8;j++){
    const x=(i+j)/7-1,z=(i-j)/7,y=Math.max(0,1-Math.abs(x)-Math.abs(z));
    const c=Math.cos(yaw),s=Math.sin(yaw);
    assert.deepEqual(treeFrame(c*x+s*z,y,c*z-s*x,yaw,8).slice(0,2),[i,j]);
  }
});
test('atlas selection protects the close range, zoom, and transition band',()=>{
  assert.ok(!useAtlas(104,.65,145,true));
  assert.ok(useAtlas(170,1,145,false));
  assert.ok(!useAtlas(170,2,145,true));
  assert.ok(useAtlas(145,1,145,true));
  assert.ok(!useAtlas(145,1,145,false));
});
test('atlas instance batch generates a WebGPU shader with both texture samples',()=>{
  const cam=new T.Vector3(0,4,175);
  const batch=new TreeAtlasBatch({atlas:{frames:8,radius:13,centerY:11},height:22} as HeroTree,
    {albedo:new T.Texture(),normal:new T.Texture(),ready:true},8,
    {uCam:{value:cam},uFadeStart:{value:200},uFadeEnd:{value:226}},
    {uCam:uniform(cam),uFadeStart:uniform(200),uFadeEnd:uniform(226)});
  batch.add(new T.Vector3(),22,1,cam,new T.Color());
  batch.finish();
  const canvas={width:256,height:256,style:{},addEventListener(){},getContext(){return null}};
  const renderer=new T.WebGPURenderer({canvas:canvas as unknown as HTMLCanvasElement});
  renderer.hasFeature=()=>false;
  const b=renderer.backend.createNodeBuilder(batch.mesh,renderer);
  b.scene=new T.Scene();
  b.camera=new T.PerspectiveCamera();
  b.lightsNode=renderer.lighting.createNode([new T.DirectionalLight()]);
  Object.assign(b,{getUniformBufferLimit:()=>65536}); b.build();
  assert.match(b.fragmentShader!,/@fragment/);
  assert.ok((b.fragmentShader!.match(/textureSample/g)?.length??0)>=2);
  assert.doesNotMatch(b.fragmentShader!,/\b(?:NaN|undefined|Infinity)\b/);
});
