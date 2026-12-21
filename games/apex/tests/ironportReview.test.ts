import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {layoutRail} from '../src/sim/rail';
import {planRailStructures} from '../src/structures/railStructures';
import {metroCar} from '../src/metroCar';
import {closedBody} from '../src/seriesCar';

for(const mode of ['viaduct','subway'] as const)test('river respects authored '+mode,()=>{
  const net=layoutRail([{id:'cross',kind:'double',city:true,service:'passenger',pts:[[0,0],[2400,0]],
    sections:[{mode,a:[500,0],b:[1900,0]}]}],[],x=>Math.abs(x-1200)<200?-4:3);
  const p=net.lines[0].profile;
  assert.ok(p.g.some(h=>h<0));
  p.g.forEach((h,i)=>{
    if(h<0)assert.ok(mode==='viaduct'?p.y[i]>=8:p.y[i]<=-13);
    if(i)assert.ok(Math.abs(p.y[i]-p.y[i-1])<=.40001);
  });
  if(mode==='viaduct'){
    const plan=planRailStructures(net);
    assert.ok(plan.bridges.some(b=>b.type==='city'));
    assert.ok(plan.beams.some(b=>b.t===.32));
    assert.ok(plan.piers.some(b=>b.steel));
  }
});
test('metro clones share bodies and use outward-facing end markers',()=>{
  const front=metroCar(23.4,'front').children[0] as T.Mesh;
  assert.equal(front.geometry,(metroCar(23.4,'front').children[0] as T.Mesh).geometry);
  for(const end of ['front','middle','rear'] as const){
    const box=new T.Box3().setFromObject(metroCar(23.4,end));
    assert.ok(box.min.z>=-12&&box.max.z<=12&&box.max.x<1.6);
    if(end==='rear')assert.ok(-box.min.z>box.max.z);
    if(end==='front')assert.ok(box.max.z>-box.min.z);
  }
});
for(const axle of [1.4,1.54])for(const lean of [false,true])test('continuous fender '+axle+' lean '+lean,()=>{
  const mesh=new T.Mesh(closedBody(axle,lean),new T.MeshBasicMaterial({side:T.DoubleSide}));
  for(const side of [-1,1])for(const end of [-1,1])for(let j=-7;j<=7;j++){
    const dz=j*.05;
    const hits=new T.Raycaster(new T.Vector3(.87*side,0,end*axle+dz),new T.Vector3(0,1,0)).intersectObject(mesh);
    assert.ok(hits.length>=2);
    assert.ok(hits[0].point.y>.358+Math.sqrt(.355**2-dz**2));
  }
});
