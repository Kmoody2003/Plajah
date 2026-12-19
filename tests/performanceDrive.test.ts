
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wordPose,PreviewScale,sampleFace,acceleration} from '../playkit/character/performanceDrive';
test('lip closure, pause, rounding and widening',()=>{
  assert.equal(wordPose('map',0).mouthClose,.9);
  assert.equal(wordPose('a b',1).jawOpen,0);
  assert.ok(wordPose('o',0).mouthPucker>0);
  assert.ok(wordPose('e',0).mouthStretchLeft>0);
});
test('clip interpolation respects time and endpoints',()=>{
  const frames=[0,1].map(t=>({t,jawOpen:t,smile:t,browLift:t,browFurrow:0,rms:0,motionEnergy:0,headTilt:0,headNod:0,emotion:'confident' as const}));
  assert.equal(sampleFace(frames,.25).jawOpen,.25);
  assert.equal(sampleFace(frames,2).mouthSmileLeft,1);
});
test('constant velocity does not create false impulses on dropped frames',()=>{
  assert.ok(Math.abs(acceleration(.05,.01,0,.04,.01))<1e-8);
});
test('preview responds to sustained load and recovers gradually',()=>{
  const p=new PreviewScale();
  for(let i=0;i<120;i++)p.update(.04);
  assert.equal(p.scale,.65);
  for(let i=0;i<1800;i++)p.update(1/60);
  assert.equal(p.scale,1);
});
