import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { atlasMesh, topologyReport, pairQuads, reduceMesh } from '../services/argilla/poly/production';
import { makeBox, makePlane, toTriangles } from '../services/argilla/poly/polyMesh';
import { checkPair, mateParts, mates, type Mate } from '../services/cad/assembly';
import { emptyModel } from '../services/cad/model';
import { faceDetail, vfxArchive } from '../services/characterRigger/vfxArchive';

test('UV charts stay in their cells, preserve smooth normals and winding',()=>{
  const box=makeBox();
  const {uvs,positions}=atlasMesh(box,false);
  assert.equal(uvs.length*3,positions.length*2);
  assert.ok(uvs.every(v=>v>0 && v<1));
  assert.deepEqual(topologyReport(box),{open:0,nonManifold:0,flipped:0});
  box.faces[0].reverse();
  assert.equal(topologyReport(box).flipped,4);
});

test('planar retopology pairs and simplifies triangles without changing source',async()=>{
  const plane=makePlane(2,12);
  const {indices}=toTriangles(plane);
  const faces=Array.from({length:indices.length/3},(_,i)=>Array.from(indices.slice(3*i,3*i+3)));
  const result=pairQuads({verts:plane.verts,faces});
  assert.equal(result.faces.length,plane.faces.length);
  const smaller=await reduceMesh(plane,0.5);
  assert.ok(smaller.faces.length < indices.length/3);
  assert.equal(topologyReport(smaller).open,48);
});

function box(id:string,x:number,size=1) {
  const {positions,indices}=toTriangles(makeBox(size));
  for(let i=0;i<positions.length;i+=3) positions[i]+=x;
  return {id,name:id,elementId:id,positions,indices};
}
test('CAD narrow phase distinguishes surface intersections, gaps and enclosed parts',()=>{
  const outer=box('a',0,3), before=outer.indices.slice();
  assert.match(checkPair(outer,box('b',1.25)),/intersection/);
  assert.match(checkPair(outer,box('b',0)),/Probable containment/);
  assert.match(checkPair(outer,box('b',4)),/No crossing/);
  assert.deepEqual(outer.indices,before);
});
test('axis constraints propagate, release, reject cycles and preserve undo snapshots',()=>{
  const src=emptyModel('parts','obj','test');
  src.meshes=[box('a',0),box('b',5),box('c',10)];
  const rule:Mate={moving:'b',fixed:'a',axis:0,mode:'after',gap:0.5};
  const a=mateParts(src,rule);
  const b=mateParts(a,{...rule,moving:'c',fixed:'b'});
  const c=mateParts(b,{...rule,gap:2});
  assert.equal(c.bounds.max[0],5);
  assert.equal(src.meshes[1].positions[0],4.5);
  assert.equal(mates(mateParts(c,rule,true)).length,1);
  assert.throws(()=>mateParts(c,{...rule,moving:'a',fixed:'c'}),/Circular/);
});
test('VFX transfer keeps GLB bytes and face bounds intact',()=>{
  const bytes=new Uint8Array([1,4,8,16]);
  const files=unzipSync(vfxArchive(bytes,{tex:'data:image/png;base64,AQID',rect:[0,0,1,1]}));
  assert.deepEqual(files['character.glb'],bytes);
  assert.deepEqual(Array.from(files['face.1001.png']),[1,2,3]);
  assert.equal(JSON.parse(strFromU8(files['face.json'])).tile,1001);
  assert.match(strFromU8(files['convert.py']),/alembic_export/);
});

import { rigPose } from '../playkit/head/faceRig';
test('facial correctives preserve asymmetry and lip closure',()=>{
  const out: Record<string,number>={};
  rigPose({noseSneerLeft:1, mouthSmileLeft:0.8,jawOpen:0.7},{pitch:0,yaw:0},out);
  assert.ok(out.mouthUpperUpLeft>0 && out.mouthLowerDownLeft>0);
  assert.ok(!out.mouthUpperUpRight);
  rigPose({mouthSmileLeft:0.8,jawOpen:0.7,mouthClose:0.7},{pitch:0,yaw:0},out);
  assert.ok(!out.mouthLowerDownLeft);
});

test('detail maps stay neutral outside the face and respond to subtle contrast',()=>{
  const rgba=new Uint8ClampedArray(9*9*4).fill(150);
  for(let i=3;i<rgba.length;i+=4) rgba[i]=255;
  const p=40*4;
  rgba[p]+=15;
  const {map,normals}=faceDetail(rgba,9,9);
  assert.ok(map[p]>128);
  assert.deepEqual(Array.from(normals.slice(0,4)),[128,128,255,255]);
  rgba[p+3]=0;
  assert.equal(faceDetail(rgba,9,9).map[p],128);
});
