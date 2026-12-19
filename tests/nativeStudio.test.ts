import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {unzipSync,strFromU8} from 'fflate';
import {freezePose,posedUsd,reviewCamera,studioImage} from '../services/characterRigger/nativeStudio';

test('static snapshot freezes joint motion and expressions without changing the live mesh',()=>{
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));
  geo.morphAttributes.position=[new T.Float32BufferAttribute([0,0,1,0,0,0,0,0,0],3)];
  geo.morphTargetsRelative=true;
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(new Uint16Array(12),4));
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1,0,0,0],4));
  const mesh=new T.SkinnedMesh(geo,new T.MeshStandardMaterial());
  const bone=new T.Bone(); mesh.add(bone); mesh.bind(new T.Skeleton([bone]));
  bone.position.y=2; mesh.morphTargetInfluences![0]=0.5;
  const frozen=freezePose(mesh).children[0] as T.Mesh;
  assert.equal(frozen.geometry.attributes.position.getY(0),2);
  assert.equal(frozen.geometry.attributes.position.getZ(0),0.5);
  assert.equal(geo.attributes.position.getY(0),0);
  assert.equal(mesh.morphTargetInfluences![0],0.5);
});

test('USDZ archive carries posed geometry, material groups and instances',async()=>{
  const root=new T.Group();
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial(),2);
  mesh.setMatrixAt(1,new T.Matrix4().makeTranslation(1,2,3)); root.add(mesh);
  const pane=new T.Mesh(new T.BoxGeometry(),Array.from({length:6},()=>new T.MeshStandardMaterial()));
  root.add(pane);
  assert.equal(freezePose(root).children.length,8);
  const blob=await posedUsd(root);
  const entries=unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const main=Object.keys(entries).find(k=>!k.includes('/')&&k.endsWith('.usda'))!;
  assert.match(strFromU8(entries[main]),/#usda/);
  assert.ok(Object.keys(entries).some(k=>k.startsWith('geometries/')));
});

test('all four views frame the outer corners of a wide character',()=>{
  const size=new T.Vector3(3,2,1), center=new T.Vector3(2,3,4);
  for(const yaw of [0,Math.PI/4,Math.PI/2,Math.PI]){
    const c=reviewCamera(center,size,yaw);c.updateMatrixWorld();
    for(const x of [-1.5,1.5]) for(const y of [-1,1]) for(const z of [-0.5,0.5]){
      const p=new T.Vector3(x,y,z).add(center).project(c);
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<=1);
    }
  }
});

test('capture restores viewport and hidden objects even when rendering fails',async()=>{
  const scene=new T.Scene(), root=new T.Group(), floor=new T.Mesh();
  scene.add(root,floor);
  const old=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>({})})}});
  let ratio=2,w=500,h=400;
  const renderer={getSize:()=>new T.Vector2(w,h),getPixelRatio:()=>ratio,setSize:(x:number,y:number)=>{w=x;h=y;},
    setPixelRatio:(r:number)=>{ratio=r;},getContext:()=>({getParameter:()=>8192,drawingBufferWidth:3840,drawingBufferHeight:2160}),
    render:()=>{if(w===3840)throw Error('interrupted');}};
  try {
    await assert.rejects(studioImage(renderer as unknown as T.WebGLRenderer,scene,root,new T.PerspectiveCamera(),false),/interrupted/);
    assert.deepEqual([w,h,ratio,floor.visible],[500,400,2,true]);
  } finally { if(old)Object.defineProperty(globalThis,'document',old);else Reflect.deleteProperty(globalThis,'document'); }
});

import {texturePixels} from '../services/characterRigger/nativeStudio';
test('raw texture conversion preserves alpha and handles float maps',()=>{
  const rgba=new Uint8Array([12,34,56,78]);
  assert.deepEqual([...texturePixels(new T.DataTexture(rgba,1,1))],[...rgba]);
  const f=new T.DataTexture(new Float32Array([0.5,0.25,0,1]),1,1,T.RGBAFormat,T.FloatType);
  assert.deepEqual([...texturePixels(f)],[128,64,0,255]);
});
