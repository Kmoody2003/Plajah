import * as T from 'three';
import type { PlajahCharacterDoc } from '../../playkit/character/holisticRig';
import type { HeadSkin } from '../../playkit/avatar/skinMaterial';

export type NativeOutput = 'still'|'sheet'|'usdz';
export interface StudioTake {
  doc: PlajahCharacterDoc;
  head: HeadSkin | null;
  camera: number[];
  target: number[];
  fov: number;
  exposure: number;
}
const key = 'plajah.rigger.studioTake.v1';
export async function saveTake(take:StudioTake) {
  const snapshot = structuredClone(take);
  const {set}=await import('idb-keyval');
  await set(key,snapshot);
}
export async function loadTake() {
  const {get}=await import('idb-keyval');
  const take=await get<StudioTake>(key);
  if(!take) throw Error('No studio checkpoint is saved on this device.');
  return take;
}

// Freeze morphs, joint deformation, instances and transforms without modifying the live rig.
export function freezePose(root:T.Object3D) {
  root.updateWorldMatrix(true,true);
  const result=new T.Scene();
  root.traverseVisible(node=>{
    const mesh=node as T.Mesh;
    if(!mesh.isMesh || !mesh.geometry.attributes.position) return;
    const source=mesh.geometry, count=source.attributes.position.count;
    const points=new Float32Array(count*3), v=new T.Vector3();
    for(let i=0;i<count;i++) mesh.getVertexPosition(i,v).toArray(points,i*3);
    if(!points.every(Number.isFinite)) throw Error('Invalid pose in '+mesh.name);
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    const index=source.index;
    const length=index?.count ?? count;
    const groups=Array.isArray(mesh.material) && source.groups.length ? source.groups : [{start:0,count:length,materialIndex:0}];
    const pos=new T.BufferAttribute(points,3);
    for(const group of groups) {
      const m=materials[group.materialIndex ?? 0] as T.MeshStandardMaterial;
      if(!m?.visible) continue;
      const begin=Math.max(group.start,source.drawRange.start);
      const end=Math.min(length,group.start+group.count,source.drawRange.start+source.drawRange.count);
      if(end-begin<3) continue;
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',pos);
      const idx=new Uint32Array(end-begin);
      for(let i=begin;i<end;i++) idx[i-begin]=index?index.getX(i):i;
      geo.setIndex(new T.BufferAttribute(idx,1));
      if(source.attributes.uv) geo.setAttribute('uv',source.attributes.uv.clone());
      geo.computeVertexNormals();
      const mat=m.isMeshStandardMaterial ? m.clone() : new T.MeshStandardMaterial({
        color:m.color ?? 0xffffff, map:m.map ?? null, opacity:m.opacity, transparent:m.transparent, side:m.side
      });
      const inst=mesh as T.InstancedMesh;
      const local=new T.Matrix4();
      for(let i=0;i<(inst.isInstancedMesh?inst.count:1);i++){
        const part=new T.Mesh(geo,mat);
        part.name=mesh.name || 'Part';
        part.matrixAutoUpdate=false;
        part.matrix.copy(mesh.matrixWorld);
        if(inst.isInstancedMesh){ inst.getMatrixAt(i,local); part.matrix.multiply(local); }
        result.add(part);
      }
    }
  });
  if(!result.children.length) throw Error('Switch to the visible 3D model before exporting.');
  result.updateMatrixWorld(true);
  return result;
}

// USDZExporter accepts browser images but the live wardrobe also uses raw DataTextures.
export function texturePixels(tex:T.DataTexture) {
  const {data,width,height}=tex.image;
  const channels=data.length/(width*height);
  if(![1,2,3,4].includes(channels)) throw Error('Unsupported texture channel count');
  const pixels=new Uint8ClampedArray(width*height*4);
  const scale=tex.type===T.FloatType?255:tex.type===T.UnsignedShortType?1/257:1;
  const read=(i:number)=>tex.type===T.HalfFloatType?T.DataUtils.fromHalfFloat(data[i])*255:data[i]*scale;
  for(let i=0;i<width*height;i++){
    const p=i*channels;
    pixels[i*4]=read(p);
    pixels[i*4+1]=channels>1?read(p+1):0;
    pixels[i*4+2]=channels>2?read(p+2):0;
    pixels[i*4+3]=channels===4?read(p+3):255;
  }
  return pixels;
}

function prepareTextures(snapshot:T.Scene) {
  const copies=new Map<T.Texture,T.Texture>();
  for(const obj of snapshot.children){
    const mat=(obj as T.Mesh).material as T.MeshPhysicalMaterial;
    for(const slot of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','clearcoatMap','clearcoatRoughnessMap','clearcoatNormalMap','specularColorMap','specularIntensityMap','transmissionMap','thicknessMap'] as const){
      const src=mat[slot];
      if(!src)continue;
      if(!src.image) throw Error('Wait for the '+slot+' texture to load before exporting.');
      const raw=src as T.DataTexture;
      if(!raw.image.data)continue;
      let copy=copies.get(src);
      if(!copy){
        const canvas=document.createElement('canvas');
        canvas.width=raw.image.width; canvas.height=raw.image.height;
        const ctx=canvas.getContext('2d');
        if(!ctx)throw Error('Unable to allocate a texture for USDZ.');
        const image=ctx.createImageData(canvas.width,canvas.height);
        image.data.set(texturePixels(raw));
        ctx.putImageData(image,0,0);
        copy=new T.CanvasTexture(canvas);
        copy.colorSpace=src.colorSpace; copy.flipY=src.flipY;
        copy.offset.copy(src.offset); copy.repeat.copy(src.repeat); copy.center.copy(src.center);
        copy.rotation=src.rotation; copy.wrapS=src.wrapS; copy.wrapT=src.wrapT;
        copies.set(src,copy);
      }
      mat[slot]=copy;
    }
  }
  return copies;
}

export async function posedUsd(root:T.Object3D) {
  const snapshot=freezePose(root);
  let copies:Map<T.Texture,T.Texture>|undefined;
  try {
    copies=prepareTextures(snapshot);
    const {USDZExporter}=await import('three/examples/jsm/exporters/USDZExporter.js');
    const bytes=await new USDZExporter().parseAsync(snapshot,{includeAnchoringProperties:false,maxTextureSize:4096});
    return new Blob([bytes],{type:'model/vnd.usdz+zip'});
  } finally {
    copies?.forEach(t=>t.dispose());
    for(const obj of snapshot.children){
      const mesh=obj as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
      mesh.geometry.dispose(); mesh.material.dispose();
    }
  }
}

export function reviewCamera(center:T.Vector3,size:T.Vector3,yaw:number) {
  const cam=new T.PerspectiveCamera(28,1,0.001,1000);
  const radius=Math.hypot(size.x,size.z)*0.5;
  const dist=radius+Math.max(size.y/2,radius,0.001)*1.10/Math.tan(T.MathUtils.degToRad(cam.fov/2));
  cam.near=Math.max(0.0001,(dist-radius)*0.25);
  cam.far=dist+radius+Math.max(size.y,1);
  cam.position.set(Math.sin(yaw)*dist,0,Math.cos(yaw)*dist).add(center);
  cam.lookAt(center); cam.updateProjectionMatrix();
  return cam;
}

// Render synchronously into the existing context so all angles show the same simulation frame.
export async function studioImage(renderer:T.WebGLRenderer,scene:T.Scene,root:T.Object3D,camera:T.PerspectiveCamera,sheet:boolean) {
  if(!root.visible) throw Error('Switch to the 3D character first.');
  const canvas=document.createElement('canvas');
  canvas.width=sheet?4096:3840; canvas.height=sheet?4096:2160;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw Error('Cannot allocate the studio image.');
  const old=renderer.getSize(new T.Vector2()), ratio=renderer.getPixelRatio();
  const hidden:T.Object3D[]=[];
  const w=sheet?2048:3840,h=sheet?2048:2160;
  const gl=renderer.getContext();
  if(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)<Math.max(w,h)) throw Error('This GPU cannot render the requested image size.');
  try {
    scene.children.forEach(o=>{
      if(o!==root && !o.getObjectById(root.id) && !(o as T.Light).isLight && o.visible && !o.getObjectByProperty('isLight',true)){
        hidden.push(o);o.visible=false;
      }
    });
    renderer.setPixelRatio(1);
    renderer.setSize(w,h,false);
    if(gl.drawingBufferWidth!==w || gl.drawingBufferHeight!==h) throw Error('GPU could not allocate the full image.');
    const shot=camera.clone(); shot.clearViewOffset(); shot.aspect=w/h; shot.updateProjectionMatrix();
    const cameras=[shot];
    if(sheet){
      root.updateWorldMatrix(true,true);
      const box=new T.Box3();
      root.traverseVisible(o=>{
        if((o as T.Mesh).isMesh) {
          const mesh=o as T.Mesh, p=new T.Vector3();
          if((mesh as T.InstancedMesh).isInstancedMesh) {
            box.expandByObject(mesh); return;
          }
          for(let i=0;i<mesh.geometry.attributes.position.count;i++)
            box.expandByPoint(mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld));
        }
      });
      if(box.isEmpty()) throw Error('No visible geometry.');
      const c=box.getCenter(new T.Vector3()),s=box.getSize(new T.Vector3());
      cameras.length=0;
      for(const yaw of [0,Math.PI/4,Math.PI/2,Math.PI]) cameras.push(reviewCamera(c,s,yaw));
    }
    cameras.forEach((cam,i)=>{
      renderer.render(scene,cam);
      ctx.drawImage(renderer.domElement,(i%2)*w,Math.floor(i/2)*h);
    });
  } finally {
    hidden.forEach(o=>{o.visible=true;});
    renderer.setSize(old.x,old.y,false);
    renderer.setPixelRatio(ratio);
    renderer.render(scene,camera);
  }
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed')),'image/png'));
}
