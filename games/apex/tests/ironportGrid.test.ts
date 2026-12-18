import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { gridShot, GridDirector } from '../src/gridDirector';
import { StreetBounce } from '../../../playkit/lighting/streetBounce';
import { bakeProbes, type ProbeBakeInput } from '../../../playkit/lighting/probeBake';

test('grid cuts stay on the countdown and restore the driving lens before GO', () => {
  assert.deepEqual([3,2,1,0.62,0].map(t=>gridShot(t,true)),['nose','driver','rear','race','race']);
  const dir = new GridDirector(), car = new THREE.Group(), camera = new THREE.PerspectiveCamera(61,16/9,1,400);
  const count = {style:{cssText:'',display:'block'}} as HTMLElement;
  for (const t of [3,2.2,2,1.4,1,0.7,0.59]) {
    dir.restore(camera);
    const shot = dir.choose(car,t,true);
    dir.frame(camera,car,shot,t,new THREE.Vector3(0.4,1.1,-0.2),count);
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
  }
  assert.equal(camera.fov,61);
  assert.equal(camera.near,1);
  assert.equal(dir.choose(car,2,false),'wheel');
  assert.equal(dir.choose(car,1.6,true),'wheel');
});

test('street bake is complete, varies with sunlight, and fades to neutral at its edge', () => {
  const root = new URL('../../../public/games/apex/region/',import.meta.url);
  const grid = new StreetBounce(JSON.parse(readFileSync(new URL('ironport-bounce.json',root),'utf8')),
    readFileSync(new URL('ironport-bounce.bin',root)));
  const out = new Float32Array(9);
  assert.equal(grid.sample(4800,1000,1,out),false);
  assert.ok(out.every(v=>v===1));
  let variation = 0;
  for(let x=5100;x<7900;x+=31) {
    assert.ok(grid.sample(x,1600,0,out));
    const sky = out.slice();
    grid.sample(x,1600,1,out);
    assert.ok(out.every(v=>Number.isFinite(v)&&v>0.5&&v<1.7));
    variation+=Math.abs(out[6]-sky[6]);
  }
  assert.ok(variation>0.5);
});

test('cell ray traversal agrees with exhaustive baking for rotated buildings',async()=>{
  const input:ProbeBakeInput={ground:()=>0,min:[-24,-24],max:[24,24],layers:[1.8,10],spacing:8,
    sunDir:[0.6,0.8,0],rays:64,boxes:[-22,6,35].map(x=>({x,y:0,z:4,hw:6,hd:12,h:21,yaw:0.4,albedo:[0.4,0.3,0.2]}))};
  const a=await bakeProbes(input),b=await bakeProbes({...input,traverseCells:true});
  assert.ok(Buffer.from(a.bin).equals(Buffer.from(b.bin)));
});
