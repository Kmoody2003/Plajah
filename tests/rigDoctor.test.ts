import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {examineRig,relaxRig} from '../services/characterRigger/rigDoctor';
import {preservesLikeness,firstPassLabel} from '../services/characterRigger/identityGuard';
import type {CharacterAccuracyReport} from '../services/characterRigger/accuracyGate';
test('first pass needs evidence and preserves head and profile measurements',()=>{
  const base={faceIdentityPct:98,overallPct:97,viewsVerified:['front','profile','headFront','headProfile'],
    perView:[{role:'headProfile',compositePct:97,profileAccuracy:98,silhouetteIoU:98,maskedSsim:97}]} as CharacterAccuracyReport;
  assert.equal(preservesLikeness(base,base),true);
  assert.equal(preservesLikeness(base,{...base,perView:[]}),false);
  assert.equal(preservesLikeness(base,{...base,faceIdentityPct:null}),false);
  assert.equal(preservesLikeness(base,{...base,perView:[{...base.perView[0],profileAccuracy:96}]}),false);
  assert.match(firstPassLabel({...base,viewsVerified:['front']}),/Incomplete/);
  base.perView=base.viewsVerified.map(role=>({...base.perView[0],role}));
  assert.match(firstPassLabel({...base,faceIdentityPct:null}),/unverified/);
  assert.match(firstPassLabel(base),/exceed/);
});

function fixture(){
  const m=new T.SkinnedMesh(new T.BufferGeometry());
  const root=new T.Bone(), arm=new T.Bone();
  arm.name='leftLowerArm';root.add(arm);m.add(root);
  m.bind(new T.Skeleton([root,arm]));
  m.geometry.setAttribute('position',new T.Float32BufferAttribute([1,0,0,1.01,0,0,1,1,0],3));
  m.geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute([1,99,0,0,0,0,0,0,0,0,0,0],4));
  m.geometry.setAttribute('skinWeight',new T.Float32BufferAttribute([.3,.2,-1,NaN,1,0,0,0,1,0,0,0],4));
  return m;
}
test('scan is non-destructive and repair isolates shared geometry',()=>{
  const m=fixture(),g=m.geometry;
  assert.equal(examineRig(m).invalid,1);
  assert.equal(m.geometry,g);
  const r=examineRig(m,true);
  assert.equal(r.repaired,1);
  assert.equal(examineRig(m).invalid,0);
  assert.equal(r.findings[0].flagged,1);
  assert.equal(m.geometry.getAttribute('skinWeight').getX(0),1);
  r.undo();assert.equal(m.geometry,g);
});
test('no arbitrary bone assignment for missing weights',()=>{
  const m=fixture();
  m.geometry.getAttribute('skinWeight').setX(0,0);
  const r=examineRig(m,true);
  assert.equal(r.unbound,1);assert.equal(r.repaired,0);
});
test('native body GLB coverage',async()=>{
  const bytes=readFileSync('public/games/apex/avatar/body.glb');
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  const r=examineRig(scene);
  for(const item of r.findings){
  const trial=relaxRig(scene,item.joint);
  if(item.joint==='rightUpperLeg')assert.ok(trial.saved>0);
  trial.undo();
  }
  assert.deepEqual(examineRig(scene).findings,r.findings);
  assert.equal(r.vertices,18136);
  assert.equal(r.poses.length,10);
  assert.equal(r.invalid,0);
});
