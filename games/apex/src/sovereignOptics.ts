import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';
import {projectLens,rolledOutlet,raisedPlate} from '../../../playkit/parts/vehicleDetails';

export function projectSovereignLights(parts:Record<string,T.BufferGeometry>){
  for(const [key,g] of Object.entries(parts)){
    const kind=key.split('#')[0].split('_').pop();
    if(kind==='head')projectLens(g,.456,.385,.145,x=>.627+.125*(x-.46));
    if(kind==='tail')projectLens(g,.319,.449,.105,x=>.867+.006*(x-.319)/.449);
  }
}

// Dark housing, twin projector rings, eyebrow and segmented rear light guides.
// Share UVs between the reflector and emission maps so the lens coat stays live.
export function sovereignOptics(mat:T.MeshPhysicalMaterial,rear:boolean){
  const w=512,h=128;
  const base=new Uint8Array(w*h*4),emit=new Uint8Array(base.length);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const u=(i+.5)/w,v=(j+.5)/h-.5,k=4*(j*w+i);
    const inside=u>.053&&u<.936;
    const r=Math.hypot((Math.abs(u-.436)-.115)*2.65,v+.022);
    const ring=r<.193&&r>.155;
    const led=inside&&(rear
      ? Math.abs(v-.032)<.046 || (Math.abs(v+.096)<.043 && (u*18)%1<.79)
      : Math.abs(v-.196+.32*(u-.55)**2)<.037 || ring || (u>.76&&u<.86&&Math.abs(v)<.104&&(u*45)%1<.52));
    const core=!rear&&r<.14;
    // Retain a dark projector aperture inside the illuminated guide.
    const reflector=core?Math.exp(-(((r-.119)/.017)**2)):0;
    const b=led?235:core?Math.round(21+109*reflector):rear?93:29;
    base.set(rear?[b,9,15,255]:[b,b+6,b+15,255],k);
    const e=led?255:core?Math.round(28*reflector):0;
    emit.set([e,e,e,255],k);
  }
  function texture(data:Uint8Array){
    const t=new T.DataTexture(data,w,h);
    t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;
    t.needsUpdate=true;return t;
  }
  mat.map=texture(base);mat.map.colorSpace=T.SRGBColorSpace;
  mat.emissiveMap=texture(emit);mat.color.setHex(0xffffff);
  if(rear){mat.roughness=.18;mat.clearcoat=.38;mat.envMapIntensity=.65;}
  mat.metalness=rear ? .08 : .32;
  mat.emissive.setHex(rear?0xff0702:0xd8ebff);
}

export function fitSovereignOutlets(parts:Record<string,T.BufferGeometry>,file:string){
  const segments=file==='lod0'?36:file==='lod1'?20:12;
  for(const side of [-1,1]){
    for(const [x,z] of [[.544,-2.309],[.673,-2.282]]){
      const {metal,bore}=rolledOutlet(.058,segments);
      const key=String(side*x);
      parts['chrome#tip'+key]=metal.translate(side*x,.31,z);
      parts['seal#bore'+key]=bore.translate(side*x,.31,z);
    }
  }
}


export function fitHeroPlate(parts:Record<string,T.BufferGeometry>,file:string){
  const {backing,strokes}=raisedPlate('IP-GTR',{
    I:['11111','00100','00100','00100','00100','00100','11111'],
    P:['11110','10001','10001','11110','10000','10000','10000'],
    '-':['00000','00000','00000','01110','00000','00000','00000'],
    G:['01111','10000','10000','10111','10001','10001','01111'],
    T:['11111','00100','00100','00100','00100','00100','00100'],
    R:['11110','10001','10001','11110','10100','10010','10001'],
  },file!=='lod0');
  const fit=(g:T.BufferGeometry)=>g.rotateX(.13).translate(0,.61,-2.344);
  parts['seal#plate']=fit(backing);
  parts['chrome#plate']=fit(mergeGeometries(strokes));
}
