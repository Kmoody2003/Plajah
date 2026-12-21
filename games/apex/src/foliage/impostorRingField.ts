// games/apex/src/foliage/impostorRingField.ts
//
// ?impostorRing=1 only. The far tree ring for one EzTreeField: every tree point between the 3D hand-over envelope and the
// ring's outer radius drawn as a Neon 8x8 hemi-octahedral impostor (impostorRing.ts), one instanced draw per variant.
//   WebGPU  createImpostorRingNodeMaterial (MeshStandardNodeMaterial: scene lights, fog, Playkit post)
//   WebGL2  createImpostorRingBatch (GLSL; sun direction + FogExp2 synced from the scene, colours from its sun preset)
// Fades (all IGN screen-door, exact complements, so there are no holes and no double trees):
//   inner  fades IN across [uNear-12, uNear+14] while EzTreeField's 3D/atlas trees fade out (uNear = envelope - 14)
//   outer  fades OUT across [uFar-12, uFar+14] while the photographic cards fade in (their uNearR is moved to uFar)

import * as THREE from 'three';
import { uniform as tslUniform } from 'three/tsl';
import { createImpostorRingBatch, createImpostorRingNodeMaterial, type ImpostorRingBatch } from './impostorRing';
import { validateFoliageManifest } from './adapter';
import type { FoliageManifest, FoliageVariantManifest } from './types';

export interface RingMaps { albedo: THREE.Texture; normal: THREE.Texture }
export interface RingAssets { variants: Map<string, FoliageVariantManifest>; maps: Map<string, RingMaps> }

const MANIFEST_URL = new URL('./generated/foliage-manifest.json', import.meta.url);
const ATLAS: Record<string, URL> = {
  'impostors/conifer_douglas_fir_impostor_col.png': new URL('./generated/impostors/conifer_douglas_fir_impostor_col.png', import.meta.url),
  'impostors/conifer_douglas_fir_impostor_nrm.png': new URL('./generated/impostors/conifer_douglas_fir_impostor_nrm.png', import.meta.url),
  'impostors/conifer_douglas_fir_b_impostor_col.png': new URL('./generated/impostors/conifer_douglas_fir_b_impostor_col.png', import.meta.url),
  'impostors/conifer_douglas_fir_b_impostor_nrm.png': new URL('./generated/impostors/conifer_douglas_fir_b_impostor_nrm.png', import.meta.url),
  'impostors/deciduous_white_oak_impostor_col.png': new URL('./generated/impostors/deciduous_white_oak_impostor_col.png', import.meta.url),
  'impostors/deciduous_white_oak_impostor_nrm.png': new URL('./generated/impostors/deciduous_white_oak_impostor_nrm.png', import.meta.url),
  'impostors/deciduous_white_oak_b_impostor_col.png': new URL('./generated/impostors/deciduous_white_oak_b_impostor_col.png', import.meta.url),
  'impostors/deciduous_white_oak_b_impostor_nrm.png': new URL('./generated/impostors/deciduous_white_oak_b_impostor_nrm.png', import.meta.url),
};

let assets: RingAssets | null = null;
let pending: Promise<RingAssets | null> | undefined;

/** Tests inject decoded assets here (no Image/fetch in node). */
export function setImpostorRingAssets(a: RingAssets | null): void {
  assets = a;
  pending = Promise.resolve(a);
}
export function impostorRingAssets(): RingAssets | null { return assets; }

/** Manifest + all baked atlases. Resolves null (and the cards stay) on any fetch/decode failure or missing metadata. */
export function loadImpostorRingAssets(): Promise<RingAssets | null> {
  return pending ??= (async () => {
    try {
      if (typeof fetch === 'undefined' || typeof Image === 'undefined') return null;
      const res = await fetch(MANIFEST_URL);
      if (!res.ok) throw Error('manifest HTTP ' + res.status);
      const manifest = await res.json() as FoliageManifest;
      validateFoliageManifest(manifest);
      const loader = new THREE.TextureLoader();
      const load = (rel: string) => new Promise<THREE.Texture>((ok, fail) => {
        if (!Object.hasOwn(ATLAS, rel)) { fail(Error('unknown atlas ' + rel)); return; }
        loader.load(ATLAS[rel].href, ok, undefined, fail);
      });
      const variants = new Map<string, FoliageVariantManifest>(), maps = new Map<string, RingMaps>();
      await Promise.all(manifest.variants.filter((v) => v.impostor).map(async (v) => {
        const [albedo, normal] = await Promise.all([load(v.impostor!.albedoFile), load(v.impostor!.normalFile)]);
        albedo.colorSpace = THREE.SRGBColorSpace;
        variants.set(v.id, v);
        maps.set(v.id, { albedo, normal });
      }));
      if (!variants.size) throw Error('no baked impostors');
      assets = { variants, maps };
      return assets;
    } catch (error) {
      console.warn('[Apex] Impostor ring unavailable, keeping sprite cards', error);
      return null;
    }
  })();
}

/** Which baked variant stands in for a tree of EzTreeField set `seed` (matches the ?neonfoliage hero keys; others by species). */
export function ringVariantId(seed: number | undefined, conifer: boolean, hash01: number, have: (id: string) => boolean): string | undefined {
  const bySeed: Record<number, string> = { 107: 'conifer_douglas_fir', 211: 'conifer_douglas_fir_b', 409: 'deciduous_white_oak', 521: 'deciduous_white_oak_b' };
  const exact = seed !== undefined ? bySeed[seed] : undefined;
  if (exact && have(exact)) return exact;
  const pair = conifer ? ['conifer_douglas_fir', 'conifer_douglas_fir_b'] : ['deciduous_white_oak', 'deciduous_white_oak_b'];
  const pick = pair[hash01 < 0.5 ? 0 : 1];
  return have(pick) ? pick : have(pair[0]) ? pair[0] : have(pair[1]) ? pair[1] : undefined;
}

// Ring radii shared by every field (one hand-over ring, like the cards' uNearR).
export const ringRadii = { uNear: { value: 246 }, uFar: { value: 626 } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ringNodes: { uNear: any; uFar: any } | null = null;
export function setRingRadii(near: number, far: number): void {
  ringRadii.uNear.value = near; ringRadii.uFar.value = far;
  if (ringNodes) { ringNodes.uNear.value = near; ringNodes.uFar.value = far; }
}

const nodeMats = new Map<string, ReturnType<typeof createImpostorRingNodeMaterial>>();

interface Batch { mesh: THREE.InstancedMesh; pos: THREE.InstancedBufferAttribute; yaw: THREE.InstancedBufferAttribute; heightM: number; webgl?: ImpostorRingBatch }

/* eslint-disable @typescript-eslint/no-explicit-any */
export class ImpostorRingField {
  readonly group = new THREE.Group();
  private batches = new Map<string, Batch>();
  private light?: THREE.DirectionalLight;
  private lookedForLight = false;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  count = 0;
  /** tsl: the region's shared foliage uniforms (WebGPU); omitted on WebGL2 */
  constructor(readonly cap: number, a: RingAssets, tsl?: { uTime: any; uWind: any; uWet: any }) {
    this.group.name = 'neon-impostor-ring';
    this.group.userData.dynamicInstanced = true;
    this.group.frustumCulled = false;
    if (tsl) ringNodes ??= { uNear: tslUniform(ringRadii.uNear.value), uFar: tslUniform(ringRadii.uFar.value) };
    for (const [id, v] of a.variants) {
      const maps = a.maps.get(id);
      if (!maps || !v.impostor) continue;
      let batch: Batch;
      if (tsl && ringNodes) {
        const geo = new THREE.PlaneGeometry(1, 1);
        const pos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
        const yaw = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aPosScale', pos); geo.setAttribute('aYawTint', yaw);
        // one node material per variant for every field (one pipeline each, compiled once), all driven by the shared ring + region uniforms
        let mat = nodeMats.get(id);
        if (!mat) nodeMats.set(id, mat = createImpostorRingNodeMaterial(v, maps, { nodes: { uNearR: ringNodes.uNear, uFarR: ringNodes.uFar, uTime: tsl.uTime, uWind: tsl.uWind, uWet: tsl.uWet } }));
        const mesh = new THREE.InstancedMesh(geo, mat as unknown as THREE.Material, cap);
        mesh.name = 'neon-impostor-ring:' + id;
        batch = { mesh, pos, yaw, heightM: v.bounds.heightM };
      } else {
        const webgl = createImpostorRingBatch(v, maps.albedo, maps.normal, [], { uNearR: ringRadii.uNear, uFarR: ringRadii.uFar, capacity: cap });
        const g = webgl.mesh.geometry;
        const pos = g.getAttribute('aPosScale') as THREE.InstancedBufferAttribute;
        const yaw = g.getAttribute('aYawTint') as THREE.InstancedBufferAttribute;
        pos.setUsage(THREE.DynamicDrawUsage); yaw.setUsage(THREE.DynamicDrawUsage);
        batch = { mesh: webgl.mesh, pos, yaw, heightM: v.bounds.heightM, webgl };
      }
      batch.mesh.count = 0;
      batch.mesh.visible = false;
      batch.mesh.frustumCulled = false;
      batch.mesh.castShadow = false;
      batch.mesh.receiveShadow = false;
      batch.mesh.userData.dynamicInstanced = true;
      this.group.add(batch.mesh);
      this.batches.set(id, batch);
    }
  }

  has = (id: string): boolean => this.batches.has(id);

  begin(): void {
    for (const b of this.batches.values()) b.mesh.count = 0;
    this.count = 0;
  }

  /** root = ground point of the tree, h = its planted height in metres (as EzTreeField scales the 3D tree). */
  add(id: string, x: number, y: number, z: number, h: number, yaw: number, tint: number): boolean {
    const b = this.batches.get(id);
    if (!b || b.mesh.count >= this.cap) return false;
    const i = b.mesh.count++;
    b.pos.setXYZW(i, x, y, z, h / b.heightM);
    b.yaw.setXY(i, yaw, tint);
    this.count++;
    return true;
  }

  finish(): void {
    for (const b of this.batches.values()) {
      b.mesh.visible = b.mesh.count > 0;
      if (!b.mesh.visible) continue;
      b.pos.clearUpdateRanges(); b.pos.addUpdateRange(0, b.mesh.count * 4); b.pos.needsUpdate = true;
      b.yaw.clearUpdateRanges(); b.yaw.addUpdateRange(0, b.mesh.count * 2); b.yaw.needsUpdate = true;
    }
  }

  /** WebGL2 only (the node materials read the shared TSL uniforms and the scene's own lights + fog). */
  tick(time: number, wind: number): void {
    let root: THREE.Object3D = this.group;
    while (root.parent) root = root.parent;
    const scene = (root as THREE.Scene).isScene ? root as THREE.Scene : null;
    if (scene && !this.lookedForLight) {
      this.lookedForLight = true;
      scene.traverse((o) => { if (!this.light && (o as THREE.DirectionalLight).isDirectionalLight) this.light = o as THREE.DirectionalLight; });
    }
    for (const b of this.batches.values()) {
      if (!b.webgl) continue;
      b.webgl.setTime(time);
      const u = b.webgl.material.uniforms;
      u.uWind.value = wind;
      if (this.light) u.uSunDir.value.copy(this.tmp.setFromMatrixPosition(this.light.matrixWorld).sub(this.light.target.getWorldPosition(this.tmp2)).normalize());
      const fog = scene?.fog as THREE.FogExp2 | null | undefined;
      if (fog && (fog as THREE.FogExp2).isFogExp2) { u.uFogColor.value.copy(fog.color); u.uFogDensity.value = fog.density; }
    }
  }

  dispose(): void {
    for (const b of this.batches.values()) {
      if (b.webgl) b.webgl.dispose();
      else b.mesh.geometry.dispose();       // node materials are shared by every field's ring
    }
    this.batches.clear();
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
