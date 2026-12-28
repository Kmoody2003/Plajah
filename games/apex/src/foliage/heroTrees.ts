import * as THREE from 'three';
import {decodeFoliageGeometry, validateFoliageManifest} from './adapter';
import type {FoliageManifest, FoliageVariantManifest} from './types';
import {neonFoliageEnabled} from './flags';

export type HeroLevel = { bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry };
/** neon: set only under ?neonfoliage=1 — the geometry then keeps Neon's aPivot (normalized like the positions), aWind and aLeafThick */
export type HeroTree = { atlas?: FoliageVariantManifest["impostor"]; height: number; levels: HeroLevel[]; near: number; mid: number; id?: string; neon?: FoliageVariantManifest };
export type HeroLibrary = Map<number, HeroTree>;

export function heroLevel(tree: HeroTree, distance: number, previous?: number) {
  const near = tree.near * (previous === undefined ? 1 : previous === 0 ? 1.1 : .9);
  const mid = tree.mid * (previous === undefined ? 1 : previous === 2 ? .9 : 1.1);
  return distance < near ? 0 : distance < mid ? 1 : 2;
}

// Authored normals point outward. Match bark winding to them before single-sided rendering.
function orientBark(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position'), normal = g.getAttribute('normal'), idx = g.index!.array;
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), n = a.clone();
  for (let i=0; i<idx.length; i+=3) {
    a.fromBufferAttribute(pos,idx[i]);
    b.fromBufferAttribute(pos,idx[i+1]).sub(a);
    c.fromBufferAttribute(pos,idx[i+2]).sub(a);
    if (b.cross(c).dot(n.fromBufferAttribute(normal,idx[i])) < 0) {
      const t=idx[i+1]; idx[i+1]=idx[i+2]; idx[i+2]=t;
    }
  }
}

export function unpackHero(v: FoliageVariantManifest, bin: ArrayBuffer, neon = false): HeroTree {
  if (bin.byteLength !== v.totalBytes || v.lods.length !== 3 || !(v.bounds.heightM > 0)) throw Error('Invalid hero tree '+v.id);
  const scale = 1/v.bounds.heightM;
  const levels = v.lods.map(lod=>{
    const bark = decodeFoliageGeometry(bin,lod.bark), leaves = decodeFoliageGeometry(bin,lod.leaves);
    for (const g of [bark,leaves]) {
      g.scale(scale,scale,scale);
      if (neon) {
        // Neon's own wind keeps its pivots, in the same normalized tree space as the positions.
        const pivot = g.getAttribute('aPivot') as THREE.BufferAttribute;
        for (let i=0;i<pivot.array.length;i++) (pivot.array as Float32Array)[i]*=scale;
      } else {
        // Apex's wind shader operates in normalized tree space.
        for (const key of ['aPivot','aWind','aLeafThick']) g.deleteAttribute(key);
      }
      if (!Number.isFinite(g.boundingSphere?.radius)) throw Error('Nonfinite tree geometry');
    }
    orientBark(bark);
    const ao = leaves.getAttribute('aCrownAo'), color = new Float32Array(ao.count*3);
    for (let i=0;i<ao.count;i++) color.fill(ao.getX(i),3*i,3*i+3);
    leaves.setAttribute('color',new THREE.BufferAttribute(color,3));
    return {bark,leaves};
  });
  return {levels, atlas:v.impostor, height:v.bounds.heightM, near:v.lods[0].maxDistanceM, mid:v.lods[1].maxDistanceM, id:v.id, neon:neon?v:undefined};
}

/**
 * Default: the two hero variants, keyed to the EzTreeField seeds 107 (fir) / 409 (oak).
 * neon (?neonfoliage=1): all four variants keyed by their own manifest seed — 107/211 fir A/B, 409/521 oak A/B, which are the
 * seeds EzTreeField already plants as pnw-douglas-fir / nordic-spruce / great-lakes-oak / silver-birch.
 */
export async function fetchHeroes(manifest: FoliageManifest, load: (name:string)=>Promise<ArrayBuffer>, neon = false) {
  validateFoliageManifest(manifest);
  const trees: HeroLibrary = new Map();
  await Promise.all(manifest.variants.filter(v=>neon || v.isHero).map(async v=>{
    try {
      const tree=unpackHero(v,await load(v.binaryFile),neon);
      trees.set(neon ? v.seed : v.species==='conifer'?107:409,tree);
    } catch(error) { console.warn('[Apex] Keeping procedural tree',v.id,error); }
  }));
  return trees;
}

let pending: Promise<HeroLibrary> | undefined;
export function loadHeroes() {
  return pending ??= (async()=>{
    const neon=neonFoliageEnabled();
    // The limit is for a connection that has died, not for a busy start-up: at 3.5 s a slow machine lost its detailed trees for the whole session.
    // (While they are on their way the painted tree cards stand in.)
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),45000);
    try {
      const fetchAsset=async(url:URL)=>{
        const res=await fetch(url,{signal:controller.signal}).catch(async(error)=>{ if(controller.signal.aborted) throw error; await new Promise(r=>setTimeout(r,1200)); return fetch(url,{signal:controller.signal}); });
        if(!res.ok) throw Error('Tree asset HTTP '+res.status);
        return res;
      };
      const files: Record<string,URL> = {
        'conifer_douglas_fir.bin':new URL('./generated/conifer_douglas_fir.bin',import.meta.url),
        'deciduous_white_oak.bin':new URL('./generated/deciduous_white_oak.bin',import.meta.url),
      };
      if (neon) {
        files['conifer_douglas_fir_b.bin']=new URL('./generated/conifer_douglas_fir_b.bin',import.meta.url);
        files['deciduous_white_oak_b.bin']=new URL('./generated/deciduous_white_oak_b.bin',import.meta.url);
      }
      const manifest=await (await fetchAsset(new URL('./generated/foliage-manifest.json',import.meta.url))).json();
      return await fetchHeroes(manifest,async name=>{
        if (!Object.hasOwn(files,name)) throw Error('Unknown tree asset');
        return (await fetchAsset(files[name])).arrayBuffer();
      },neon);
    } catch(error) {
      console.warn('[Apex] Using procedural forest',error);
      return new Map<number,HeroTree>();
    } finally { clearTimeout(timer); }
  })();
}
