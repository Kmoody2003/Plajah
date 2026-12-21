import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {CarProbe,type CarProbeGpuKit} from '../src/carProbe';

function fixture(){
  const scene=new T.Scene(),car=new T.Group(),positions:number[]=[];
  let target:unknown='main',fail=false;
  const renderer={
    xr:{enabled:true},shadowMap:{autoUpdate:true},
    getRenderTarget:()=>target,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    setRenderTarget(t:unknown){target=t},
    render(_scene:T.Scene,c:T.Camera){
      assert.equal(car.visible,false);
      positions.push(c.getWorldPosition(new T.Vector3()).x);
      if(fail)throw Error('interrupted');
    },
  };
  const kit={CubeRenderTarget:T.WebGLCubeRenderTarget,PMREMGenerator:class {
    fromCubemap(){return {texture:new T.Texture()}}
  }} as unknown as CarProbeGpuKit;
  const r=renderer as unknown as T.WebGLRenderer;
  const probe=new CarProbe(r,16,kit);
  const step=(x:number,n=1)=>probe.step(r,scene,new T.Vector3(x,0,0),[car],n);
  return {renderer,probe,step,positions,car,interrupt:()=>{fail=true}};
}
test('a moving car publishes only complete, single-origin cubes',()=>{
  const {probe,step,positions}=fixture();
  for(let i=0;i<5;i++){assert.equal(step(i*12),false);assert.equal(probe.texture,null)}
  assert.equal(step(60),true);
  assert.deepEqual(positions,[0,0,0,0,0,0]);
  assert.ok(probe.texture);
  step(62,2);probe.active=false;probe.active=true;
  assert.equal(probe.texture,null);
  assert.equal(step(65,4),false);
  assert.equal(step(500,2),false);
  assert.equal(step(501,4),true);
  assert.deepEqual(positions.slice(-6),Array(6).fill(500));
});
test('failed face restores car, renderer target, shadows and XR',()=>{
  const f=fixture();f.interrupt();
  assert.throws(()=>f.step(1),/interrupted/);
  assert.equal(f.car.visible,true);
  assert.equal(f.renderer.getRenderTarget(),'main');
  assert.equal(f.renderer.shadowMap.autoUpdate,true);
  assert.equal(f.renderer.xr.enabled,true);
});
