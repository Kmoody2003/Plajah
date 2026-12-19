import test from 'node:test';
import assert from 'node:assert/strict';
import {step,buildForm} from '../services/argilla/poly/formStack';
import {makeBox,makePlane} from '../services/argilla/poly/polyMesh';
import {outlineDifference} from '../services/characterRigger/outlineDifference';
test('effects are repeatable, order-sensitive, and leave the input intact',()=>{
 const box=makeBox(),copy=structuredClone(box);
 const bend=step('bend'),twist=step('twist');
 const a=buildForm(box,1,[bend,twist]);
 assert.deepEqual(box,copy);
 assert.notDeepEqual(a,buildForm(box,1,[twist,bend]));
 assert.deepEqual(a,buildForm(box,1,[bend,twist]));
 assert.equal(buildForm(box,0,[{...twist,enabled:false}]),box);
 assert.deepEqual(buildForm(box,0,[{...bend,amount:0}]),box);
});
test('ring and row rebuild indices and keep copies centered',()=>{
 const box=makeBox();
 for(const kind of ['ring','row'] as const){
   const s=step(kind);
   const m=buildForm(box,0,[s]);
   assert.equal(m.faces.length,s.copies*6);
   assert.equal(new Set(m.faces.flat()).size,s.copies*8);
   assert.ok(m.faces.flat().every(i=>i>=0&&i<m.verts.length));
   for(const axis of [0,1,2])assert.ok(Math.abs(m.verts.reduce((t,p)=>t+p[axis],0))<1e-6);
 }
});
test('large stacks and flat axes stop before expanding geometry',()=>{
 assert.throws(()=>buildForm(makePlane(1,100),0,[{...step('ring'),copies:32}]),/Reduce/);
 assert.throws(()=>buildForm(makePlane(),0,[step('bend')]),/axis/);
});
test('aligned outline marks excess, missing, shared pixels and the worst strip',()=>{
 const ref=new Uint8Array(96*192),ren=ref.slice();
 assert.equal(outlineDifference(ref,ren).worstBand,-1);
 ref[0]=ren[0]=1; ref[95]=1; ren.fill(1,96*100,96*100+4);
 const o=outlineDifference(ref,ren);
 assert.equal(o.worstBand,4);
 assert.equal(o.missingCount,1); assert.equal(o.excessCount,4);
 assert.match(o.overlap,/M0 0h1/);assert.match(o.missing,/M95 0h1/);assert.match(o.excess,/M0 100h4/);
});
