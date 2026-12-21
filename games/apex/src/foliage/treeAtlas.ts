import * as THREE from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {attribute,cameraViewMatrix,dot,float,fract,length,normalize,positionWorld,screenCoordinate,smoothstep,texture,uv,vec2,vec3,vec4} from 'three/tsl';
import type {HeroTree} from './heroTrees';

// Inverse of bakeEntry.hemiOctDecode in the yaw-rotated tree's local space.
export function treeFrame(x:number,y:number,z:number,yaw:number,frames:number) {
  const c=Math.cos(yaw), s=Math.sin(yaw);
  const u=c*x-s*z, v=s*x+c*z;
  const d=Math.max(1e-8,Math.abs(u)+Math.max(0,y)+Math.abs(v));
  const cell=(a:number)=>Math.max(0,Math.min(frames-1,Math.round((a/d+1)*.5*(frames-1))));
  return [cell(u+v),cell(u-v),c,s] as const;
}

export function useAtlas(distance:number,zoom:number,start:number,previous:boolean) {
  return distance > Math.max(105,start*zoom*(previous ? .92 : 1.06));
}

export type AtlasMaps = { albedo:THREE.Texture; normal:THREE.Texture; ready:boolean };
const loaded = new Map<string,AtlasMaps>();
// The B variants' own atlases, used only when ?neonfoliage=1 plants them as heroes (static URLs so Vite emits each file).
const VARIANT_ATLAS: Record<string,readonly [URL,URL]> = {
  conifer_douglas_fir_b:[
    new URL('./generated/impostors/conifer_douglas_fir_b_impostor_col.png',import.meta.url),
    new URL('./generated/impostors/conifer_douglas_fir_b_impostor_nrm.png',import.meta.url)],
  deciduous_white_oak_b:[
    new URL('./generated/impostors/deciduous_white_oak_b_impostor_col.png',import.meta.url),
    new URL('./generated/impostors/deciduous_white_oak_b_impostor_nrm.png',import.meta.url)],
};
export function atlasMaps(oak:boolean,variantId?:string) {
  const urls=variantId && Object.hasOwn(VARIANT_ATLAS,variantId) ? VARIANT_ATLAS[variantId] : oak ? [
    new URL('./generated/impostors/deciduous_white_oak_impostor_col.png',import.meta.url),
    new URL('./generated/impostors/deciduous_white_oak_impostor_nrm.png',import.meta.url)
  ] : [
    new URL('./generated/impostors/conifer_douglas_fir_impostor_col.png',import.meta.url),
    new URL('./generated/impostors/conifer_douglas_fir_impostor_nrm.png',import.meta.url)
  ];
  const cached=loaded.get(urls[0].href);
  if(cached)return cached;
  const loader=new THREE.TextureLoader();
  let complete=0;
  const load=(url:URL)=>loader.load(url.href,()=>{ if(++complete===2) maps.ready=true; },undefined,
    ()=>console.warn('[Apex] Atlas unavailable, keeping tree meshes',url.href));
  const maps:AtlasMaps={albedo:load(urls[0]),normal:load(urls[1]),ready:false};
  maps.albedo.colorSpace=THREE.SRGBColorSpace;
  loaded.set(urls[0].href,maps);
  return maps;
}

type Fade = {uCam:{value:THREE.Vector3};uFadeStart:{value:number};uFadeEnd:{value:number}};
type NodeFade = {uCam:any;uFadeStart:any;uFadeEnd:any};

function material(maps:AtlasMaps,frames:number,fade:Fade,nodes?:NodeFade) {
  if(nodes) {
    const m=new MeshStandardNodeMaterial({alphaTest:.36,roughness:.94});
    const cell=attribute('aFrame','vec4');
    const coord=uv().mul(.976).add(.012).add(cell.xy).div(frames);
    const color=texture(maps.albedo,coord);
    const n=texture(maps.normal,coord).xyz.mul(2).sub(1);
    const world=vec3(n.x.mul(cell.z).add(n.z.mul(cell.w)),n.y,n.z.mul(cell.z).sub(n.x.mul(cell.w)));
    m.normalNode=normalize(cameraViewMatrix.mul(vec4(world,0)).xyz);
    const d=length(positionWorld.xz.sub(nodes.uCam.xz));
    const fadeOut=smoothstep(nodes.uFadeStart,nodes.uFadeEnd,d);
    const ign=fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy,vec2(.06711056,.00583715)))));
    m.colorNode=color.rgb;
    m.opacityNode=ign.lessThan(float(1).sub(fadeOut)).select(color.a,float(0));
    return m as unknown as THREE.Material;
  }
  const m=new THREE.MeshStandardMaterial({map:maps.albedo,alphaTest:.36,roughness:.94});
  m.customProgramCacheKey=()=> 'hero-atlas-v1-'+frames;
  m.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,fade,{uTreeNormal:{value:maps.normal}});
    sh.vertexShader='attribute vec4 aFrame; varying vec2 vYaw; varying float vDist; uniform vec3 uCam;\n'+sh.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      vMapUv=(aFrame.xy+uv*.976+.012)/${frames}.0;
      vYaw=aFrame.zw;
      vDist=length(instanceMatrix[3].xz-uCam.xz);
    `);
    sh.fragmentShader='varying vec2 vYaw; varying float vDist; uniform sampler2D uTreeNormal; uniform float uFadeStart,uFadeEnd;\n'+sh.fragmentShader
      .replace('#include <alphatest_fragment>',`
        #include <alphatest_fragment>
        float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        if(ign>=1.-smoothstep(uFadeStart,uFadeEnd,vDist)) discard;
      `).replace('#include <normal_fragment_maps>',`
        vec3 nAtlas=texture2D(uTreeNormal,vMapUv).xyz*2.-1.;
        vec3 nWorld=vec3(nAtlas.x*vYaw.x+nAtlas.z*vYaw.y,nAtlas.y,nAtlas.z*vYaw.x-nAtlas.x*vYaw.y);
        normal=normalize(mat3(viewMatrix)*nWorld);
      `);
  };
  return m;
}

export class TreeAtlasBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly frames: THREE.InstancedBufferAttribute;
  private readonly center=new THREE.Vector3();
  private readonly matrix=new THREE.Matrix4();
  private readonly scale=new THREE.Vector3();
  private readonly up=new THREE.Vector3(0,1,0);
  constructor(private readonly tree:HeroTree,readonly maps:AtlasMaps,cap:number,fade:Fade,nodes?:NodeFade) {
    const geo=new THREE.PlaneGeometry(1,1);
    this.frames=new THREE.InstancedBufferAttribute(new Float32Array(cap*4),4);
    geo.setAttribute('aFrame',this.frames);
    this.mesh=new THREE.InstancedMesh(geo,material(maps,tree.atlas!.frames,fade,nodes),cap);
    this.mesh.userData.dynamicInstanced=true;
    this.mesh.count=0;
    this.mesh.visible=false;
    this.mesh.frustumCulled=false;
    this.mesh.receiveShadow=true;
  }
  add(root:THREE.Vector3,height:number,yaw:number,cam:THREE.Vector3,tint:THREE.Color) {
    const a=this.tree.atlas!, scale=height/this.tree.height;
    const p=this.center.copy(root);
    p.y+=a.centerY*scale;
    const frame=treeFrame(cam.x-p.x,cam.y-p.y,cam.z-p.z,yaw,a.frames);
    const i=this.mesh.count++;
    this.frames.setXYZW(i,...frame);
    this.matrix.identity().lookAt(cam,p,this.up).scale(this.scale.setScalar(2*a.radius*scale)).setPosition(p);
    this.mesh.setMatrixAt(i,this.matrix);
    this.mesh.setColorAt(i,tint);
  }
  finish(){
    this.mesh.visible=this.mesh.count>0;
    if(!this.mesh.visible)return;
    this.frames.needsUpdate=true;
    this.mesh.instanceMatrix.needsUpdate=true;
    if(this.mesh.instanceColor)this.mesh.instanceColor.needsUpdate=true;
  }
}
