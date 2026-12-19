import test from 'node:test';
import assert from 'node:assert/strict';
import {describeForm,fitOutline,traceOutline,sampleFinish,refineContour} from '../services/argilla/poly/guidedModeling';
import {makeBox,toTriangles} from '../services/argilla/poly/polyMesh';
import {topologyReport} from '../services/argilla/poly/production';
import {mateParts,suggestMate} from '../services/cad/assembly';
import {emptyModel} from '../services/cad/model';
test('command gives editable values and rejects unsupported instructions',()=>{
 const a=describeForm('twist 90 Y, taper 30%, ring of 6');
 assert.deepEqual(a.map(s=>s.kind),['twist','taper','ring']);
 assert.equal(a[0].axis,1);assert.equal(a[2].copies,6);
 assert.throws(()=>describeForm('row of 1000'));
 assert.throws(()=>describeForm('rotate all selected faces'));
});
test('outline modifies only chosen dimension, strength zero preserves input',()=>{
 const mask=new Uint8Array(100);
 for(let y=0;y<10;y++)mask.fill(1,y*10+2,y*10+8);
 const guide=traceOutline(mask,10,10),box=makeBox();
 assert.deepEqual(fitOutline(box,guide,2,0),box);
 const fit=fitOutline(box,guide,2,1);
 assert.equal(Math.max(...fit.verts.map(p=>p[2])),0.3);
 assert.equal(Math.max(...fit.verts.map(p=>p[0])),0.5);
 assert.throws(()=>traceOutline(new Uint8Array(100),10,10));
});
test('view refinement adds shared vertices without opening the surface',()=>{
 const box=makeBox(),result=refineContour(box,[1,1,1]);
 assert.equal(box.faces.length,6);
 assert.ok(result.verts.length>box.verts.length);
 assert.deepEqual(topologyReport(result),{open:0,nonManifold:0,flipped:0});
});
test('finish ignores transparent background',()=>{
 const f=sampleFinish(new Uint8ClampedArray([100,50,0,255,255,255,255,0]));
 assert.equal(f.color,'#643200');assert.equal(f.metalness,0);
});
test('nearest fit works on either side, skips cycles, preserves model until apply',()=>{
 const model=emptyModel('test','obj','test');
 model.meshes=[0,1.2,5].map((x,i)=>{
  const {positions,indices}=toTriangles(makeBox());
  for(let k=0;k<positions.length;k+=3)positions[k]+=x;
  return {positions,indices,id:String(i),elementId:String(i),name:String(i)};
 });
 const fit=suggestMate(model,'0')!;
 assert.equal(fit.fixed,'1');assert.equal(fit.mode,'before');
 assert.equal(suggestMate(model,'1')?.mode,'after');
 const next=mateParts(model,fit);
 assert.equal(model.meshes[0].positions[0],-0.5);
 assert.ok(Math.abs(next.meshes[0].positions[0]+0.3)<1e-5);
 assert.equal(suggestMate(next,'1')?.fixed,'2');
});
