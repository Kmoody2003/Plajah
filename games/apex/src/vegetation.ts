import { terrainPixels } from './terrainPixels';
import * as THREE from 'three';
import { GRID } from './grid';
import { buildCurvedBladeClusterGeo, STRAND_WIND_TRAMPLE_GLSL } from '../../../services/realtimeSim/strandFurEngine';
import { createApexGrassStrandTslMaterial, createApexVegClusterTslMaterial, liveFadeVec } from './tsl/worldTsl';
import { getRegionTslContext } from './tsl/webgpuRuntime';
import { getDerivedLeafPbrMaps, getMeadowWildflowerPbr, getWoodlandFernPbr } from './botanicalTextures';
import { nearRuralTown } from './ruralTownPlan';
import { PlantField, SEED } from '../../../playkit/render/plantField';
import type { Skyline } from '../../../playkit/render/hiddenBehind';

/**
 * Vegetation for the whole map: grass, shrubs and rocks that cost the same wherever the camera is.
 *
 * How it stays cheap (the same ideas big open-world games use, sized for a browser):
 *  - Nothing is stored per plant. A plant exists because a hash of its cell says so: every 32 m cell regenerates the same plants from its address, the land class under each
 *    candidate point (sand / forest / field, baked in region/landclass.png), the slope and the road checks. Cells are made a few at a time, nearest first, inside a time budget.
 *  - Only the cells around the camera exist. Each species has its own radius; cells leaving it are dropped, cells entering it are queued.
 *  - One draw call per species. The instance data (position, rotation, scale, tint) is a single packed buffer per species, refilled from the live cells a few times a second.
 *    The vertex shader builds the transform, bends the plant in the wind and shrinks it to nothing across its fade band, so plants never pop and no JavaScript touches a plant per frame.
 *  - On WebGPU the graphics card does the rest (playkit/render/plantField.ts): a cell is sent to it once, and every frame it picks which plants are in the
 *    picture, not behind a building or hill, how many stand in each place (CARD below) and in how much detail. No sorting, no packing, no cap to spend here.
 *  - Levels of detail by species: fine tufts near the camera, bigger sparser clumps further out (they overlap through a cross-fade), then nothing: beyond that the ground texture
 *    carries the grass. Shrubs and rocks reach further because they are few and read from far.
 */
export interface VegetationOpts {
  rw: number; rh: number;                                  // map size in metres, centred on the origin
  classUrl: string;                                        // landclass.png: R sand, G forest, B field
  albedoUrl: string;                                       // the map texture, for the colour of the ground a plant stands on
  ground: (x: number, z: number) => number;                // the drawn terrain surface
  ok: (x: number, z: number) => boolean;                   // not a road, pavement, building or water
  /** the same answer in two parts: `spot` for each plant, and `room`, true when nothing of the rest is within its distance and `r` metres more (one question for a patch) */
  spot?: (x: number, z: number) => boolean; room?: (x: number, z: number, r: number) => boolean;
  /** true where the terrain draws paving for this ground colour (0..1 sRGB) */
  paved?: (x: number, z: number, r: number, g: number, b: number) => boolean;
  /** a road verge's say over a plant (showcaseStretch.ts): grow or not, and how straw-dry (0..1); null = leave it alone */
  verge?: (x: number, z: number, rand: number) => { grow: boolean; dry: number } | null;
  /** the WebGPU renderer, already begun: its graphics card picks the plants. Left out, or a card that cannot: the packed buffers below */
  renderer?: unknown;
  maxDim?: number;                                         // optional max pixel edge for decoded landclass/albedo on mobile
}

export interface VegetationStats { cells: number; instances: Record<string, number>; genMs: number; drawCalls: number }

const CELL = 32;

function ihash(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number, s: number): number {          // smooth value noise, 0..1
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = ihash(ix, iz, s), b = ihash(ix + 1, iz, s), c = ihash(ix, iz + 1, s), d = ihash(ix + 1, iz + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

interface Sample { sand: number; forest: number; field: number; r: number; g: number; b: number; y: number; slope: number }
type Rule = (x: number, z: number, i: number, j: number, s: Sample) => null | { scale: number; col: [number, number, number]; rot?: number };

interface Species {
  name: string;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
  spacing: number;                  // metres between candidate points
  radius: number;                   // cells within this distance of the camera exist
  fade: [number, number, number, number];   // fade in start/end, fade out start/end (m)
  cap: number;                      // most instances drawn
  rule: Rule;
  seed: number;
  mesh?: THREE.Mesh;
  buf?: THREE.InstancedInterleavedBuffer;
  geoI?: THREE.InstancedBufferGeometry;
  cells: Map<number, Float32Array>;
  total: number;
  fadeStart?: number; fadeEnd?: number;   // where the fade-out band should be now (rebuild), eased toward in update
  dirty?: boolean;
  sent?: Map<number, Float32Array>;       // the cells the graphics card has
}

/** close to the camera each place grows `many` plants on its own patch (half width, metres), thinning to one between the two distances; `room`: most in the picture.
 *  Shrubs stay one a place: the replay cameras' sight test (shrubBlocks) knows each of them. */
const CARD: Record<string, { many: number; thin: [number, number]; patch: number; room: number; tall: number; wide: number; blades?: [number, number, boolean, number][] }> = {
  grass: { many: 23, thin: [22, 60], patch: 0.52, room: 110000, tall: 1.25, wide: 2, blades: [[16, 3, false, 8], [9, 2, true, 24], [4, 1, true, 1e9]] },
  grassMid: { many: 13, thin: [55, 165], patch: 0.95, room: 110000, tall: 1.25, wide: 2.8, blades: [[4, 2, true, 66], [3, 1, true, 1e9]] },
  grassFar: { many: 5, thin: [140, 285], patch: 1.2, room: 60000, tall: 1.25, wide: 3.7, blades: [[3, 1, false, 1e9]] },
  vergeWild: { many: 17, thin: [25, 100], patch: 0.95, room: 50000, tall: 1.25, wide: 1.4, blades: [[9, 4, false, 14], [5, 2, false, 40], [4, 1, false, 1e9]] },
  farmCrops: { many: 7, thin: [35, 120], patch: 0.42, room: 50000, tall: 1.25, wide: 1.2, blades: [[5, 3, false, 45], [5, 1, false, 1e9]] },
  ferns: { many: 11, thin: [25, 85], patch: 1.2, room: 24000, tall: 1.2, wide: 0.9 },
  wildflowers: { many: 14, thin: [20, 78], patch: 1.2, room: 30000, tall: 1.2, wide: 0.9 },
  shrubs: { many: 1, thin: [1, 2], patch: 0, room: 8000, tall: 1.2, wide: 0.9 },
  rocks: { many: 1, thin: [1, 2], patch: 0, room: 5500, tall: 0.8, wide: 0.8 },
};
/** may something grow here? `clear`: nothing it would have to keep away from lies within ROUND metres either */
interface Ask { (x: number, z: number): boolean; clear(x: number, z: number): boolean }
const ROUND = 1.35;
interface Beside { taken: Uint8Array; rise: number[]; at: number[] }
/** beside each cell: the ground's rise along x and z, and how much of the place's patch is free, for each plant */
const beside = new WeakMap<Float32Array, number[]>();

/** another instanced layer that rides on this system's wind, time, camera and wake uniforms (cliffFoliage.ts): called from every update() */
export interface VegLayer { vegUpdate(veg: Vegetation, cam: THREE.Vector3, fwdX: number, fwdZ: number, quality: number): void }
export type VegLayerKind = 'strand' | 'flowers' | 'ferns' | 'shrubs';

export function buildLeafyShrubGeo(): THREE.BufferGeometry {
  // 6 arched organic foliage cards arranged radially in 3D with outward spherical normals -> lush leafy bushes (zero polyhedron blobs!)
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const planes: [number, number, number, number, number][] = [
    [0.0, 0.25, 0.96, 0.88, 0.0],
    [1.05, 0.28, 0.94, 0.84, 0.06],
    [2.10, 0.24, 0.92, 0.86, -0.05],
    [0.52, 0.52, 0.84, 0.72, 0.14],
    [1.57, 0.56, 0.82, 0.70, 0.16],
    [2.62, 0.50, 0.86, 0.74, 0.12],
  ];
  for (const [yaw, tilt, w, h, yOff] of planes) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const base = pos.length / 3;
    const corners: [number, number, number, number][] = [
      [-w * 0.5, 0, 0, 0],
      [w * 0.5, 0, 1, 0],
      [w * 0.5, h, 1, 1],
      [-w * 0.5, h, 0, 1],
    ];
    for (const [lx, ly, u, v] of corners) {
      const ty = ly * ct + yOff;
      const tz = ly * st;
      const wx = lx * cy + tz * sy;
      const wz = -lx * sy + tz * cy;
      pos.push(wx, ty, wz);
      const nx = wx, ny = ty - 0.18 + 0.35, nz = wz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / nl, ny / nl, nz / nl);
      uv.push(u, v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const vegTexLoader = new THREE.TextureLoader();
let cachedShrubLeafTex: THREE.Texture | null = null;
let cachedRockBaseTex: THREE.Texture | null = null;
let cachedRockNrmTex: THREE.Texture | null = null;
function getShrubLeafTex(): THREE.Texture {
  if (!cachedShrubLeafTex) {
    cachedShrubLeafTex = vegTexLoader.load('/games/ravencrest/assets/trees/oak_color.png');
    cachedShrubLeafTex.colorSpace = THREE.SRGBColorSpace;
    cachedShrubLeafTex.anisotropy = 4;
  }
  return cachedShrubLeafTex;
}
function getRockPbr(): { map: THREE.Texture; normalMap: THREE.Texture } {
  if (!cachedRockBaseTex) {
    cachedRockBaseTex = vegTexLoader.load('/games/apex/ironport/textures-v4/shared/tex-shared-24-stone-rubble_base.jpg');
    cachedRockBaseTex.colorSpace = THREE.SRGBColorSpace;
    cachedRockBaseTex.wrapS = cachedRockBaseTex.wrapT = THREE.RepeatWrapping;
    cachedRockBaseTex.repeat.set(2, 2);
  }
  if (!cachedRockNrmTex) {
    cachedRockNrmTex = vegTexLoader.load('/games/apex/ironport/textures-v4/shared/tex-shared-24-stone-rubble_nrm.jpg');
    cachedRockNrmTex.wrapS = cachedRockNrmTex.wrapT = THREE.RepeatWrapping;
    cachedRockNrmTex.repeat.set(2, 2);
  }
  return { map: cachedRockBaseTex, normalMap: cachedRockNrmTex };
}

export class Vegetation {
  /** layers updated with every Vegetation (they share its materials' uniforms) */
  static readonly layers: VegLayer[] = [];
  readonly group = new THREE.Group();
  readonly stats: VegetationStats = { cells: 0, instances: {}, genMs: 0, drawCalls: 0 };
  private species: Species[] = [];
  private uTime = { value: 0 };
  private uWind = { value: 0.35 };
  private uWet = { value: 0 };
  private uCam = { value: new THREE.Vector3() };
  private uTrails = {
    value: [
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
      new THREE.Vector4(0, 0, 0, 0),
    ],
  };
  private uCarVel = { value: new THREE.Vector3() };
  private trailIdx = 0;
  private lastTrailPos = new THREE.Vector3(1e9, 0, 1e9);
  private cls: { w: number; h: number; d: Uint8ClampedArray } | null = null;
  private alb: { w: number; h: number; d: Uint8ClampedArray } | null = null;
  private lastCam = new THREE.Vector2(1e9, 1e9);
  private fwdX = 0;
  private fwdZ = -1;
  private lastFwdX = 0;
  private lastFwdZ = -1;
  private dirty = true;
  private pending = true;
  private sinceRebuild = 0;
  private enabled = true;
  private quality = 1.0;
  /** the graphics card picks the plants; null: packed here */
  field: PlantField | null = null;

  /** for review scripts: each species' live fade-out band and drawn instance count */
  fadeReport(): { name: string; fadeOut: [number, number]; base: [number, number]; drawn: number; cap: number }[] {
    return this.species.map((sp) => { const v = liveFadeVec(sp.fade); return { name: sp.name, fadeOut: [Math.round(v.z), Math.round(v.w)], base: [sp.fade[2], sp.fade[3]], drawn: sp.total, cap: this.field ? CARD[sp.name].room : Math.round(sp.cap * this.quality) }; });
  }
  /** the ground's rules changed (the roads as built are known): drop every streamed cell so each grows again under the new rule */
  regrow(): void {
    for (const sp of this.species) { sp.cells.clear(); sp.total = 0; sp.dirty = true; }
    this.shrubCells.clear(); this.patches.clear(); this.half = null; this.field?.newGround();
    this.dirty = true; this.pending = true;
  }
  /** every plant in the streamed cells (x, z, species), for the road-footprint audit */
  eachPlant(cb: (x: number, z: number, species: string) => void): void {
    for (const sp of this.species) for (const c of sp.cells.values()) for (let i = 0; i + 7 < c.length + 1; i += 8) cb(c[i], c[i + 2], sp.name);
  }
  setQuality(q: number, allowGrassShadows = true): void {
    const next = Math.max(0.08, Math.min(1.0, q));
    if (Math.abs(next - this.quality) < 0.03) return;
    this.quality = next;
    const leanMode = next < 0.35;
    const skipFarGrass = next < 0.65;
    for (const sp of this.species) {
      if (sp.mesh && (sp.name === 'grass' || sp.name === 'grassMid')) {
        sp.mesh.receiveShadow = allowGrassShadows && sp.name === 'grass';
      } else if (sp.mesh && this.field && sp.name !== 'grassFar' && sp.name !== 'rocks') sp.mesh.receiveShadow = allowGrassShadows && next >= 0.65;   // (light comes through a leaf only where the sun reaches it)
      if ((leanMode && (sp.name === 'ferns' || sp.name === 'wildflowers' || sp.name === 'rocks')) || (skipFarGrass && sp.name === 'grassFar')) {
        sp.cells.clear();
        sp.total = 0;
        if (sp.geoI) sp.geoI.instanceCount = 0;
        if (sp.mesh) sp.mesh.visible = false;
      }
      sp.dirty = true;
    }
    this.dirty = true;
    this.pending = true;
  }

  constructor(private o: VegetationOpts) {
    this.group.name = 'vegetation';
    this.group.userData.veg = this;                                                    // review scripts read the live fade bands and stats
    const md = o.maxDim ?? 0;
    void Promise.all([terrainPixels(o.classUrl, md), terrainPixels(o.albedoUrl, md)]).then(([c, a]) => { this.cls = c; this.alb = a; this.dirty = true; }).catch((e) => console.warn('vegetation data failed', e));
    if (o.renderer && getRegionTslContext() && PlantField.can(o.renderer)) this.field = new PlantField(o.renderer, { square: CELL, ground: o.ground });
    this.build();
  }

  setWind(w: number): void {
    this.uWind.value = w;
    const tslCtx = getRegionTslContext();
    if (tslCtx) tslCtx.foliage.uWind.value = w;
  }
  setWet(w: number): void {
    this.uWet.value = w;
    const tslCtx = getRegionTslContext();
    if (tslCtx) tslCtx.foliage.uWet.value = w;
    for (const s of this.species) {
      if (s.name !== 'grass' && s.name !== 'grassMid' && s.name !== 'grassFar' && s.name !== 'vergeWild' && s.name !== 'farmCrops') s.mat.color?.setScalar(1 - 0.3 * w);
    }
  }
  /** Feed live vehicle position & velocity so nearby 3D grass blades physically part & flatten under tires + aero wake! */
  setCarWake(pos: THREE.Vector3 | null, vel?: THREE.Vector3 | null): void {
    const trails = this.uTrails.value;
    const tslCtx = getRegionTslContext();
    if (!pos) {
      for (let i = 0; i < 4; i++) {
        trails[i].w = 0;
        if (tslCtx) tslCtx.foliage.trailVecs[i].w = 0;
      }
      this.uCarVel.value.set(0, 0, 0);
      if (tslCtx) (tslCtx.foliage.uCarVel.value as THREE.Vector3).set(0, 0, 0);
      return;
    }
    if (vel) {
      this.uCarVel.value.copy(vel);
      if (tslCtx) (tslCtx.foliage.uCarVel.value as THREE.Vector3).copy(vel);
    }
    const spd = vel ? Math.hypot(vel.x, vel.z) : 0;
    trails[0].set(pos.x, pos.y, pos.z, 2.3 + Math.min(2.2, spd * 0.045));
    if (this.lastTrailPos.distanceToSquared(pos) > 2.4 * 2.4) {
      this.lastTrailPos.copy(pos);
      this.trailIdx = 1 + (this.trailIdx % 3);
      trails[this.trailIdx].set(pos.x, pos.y, pos.z, 1.9 + Math.min(1.6, spd * 0.03));
    }
    if (tslCtx) {
      for (let i = 0; i < 4; i++) tslCtx.foliage.trailVecs[i].copy(trails[i]);
    }
  }
  setEnabled(on: boolean): void { this.enabled = on; this.group.visible = on; }

  /** a material for a VegLayer's instances (aPos/aRS/aCol, + aBlade for strands), on this system's uniforms; `fade` must be the layer's own array (live band) */
  layerMaterial(kind: VegLayerKind, fade: [number, number, number, number], spread = 1): THREE.MeshStandardMaterial {
    if (kind === 'strand') return this.strandMaterial({ fade }, 'layer' + spread, spread);
    if (kind === 'flowers') { const p = getMeadowWildflowerPbr(); return this.material({ fade }, { map: p.map, normalMap: p.normalMap, roughnessMap: p.roughnessMap, alphaTest: 0.38, wind: 0.16, rough: 0.5, isFoliage: true }, true); }
    if (kind === 'ferns') { const p = getWoodlandFernPbr(); return this.material({ fade }, { map: p.map, normalMap: p.normalMap, roughnessMap: p.roughnessMap, alphaTest: 0.38, wind: 0.14, rough: 0.48, isFoliage: true }, true); }
    const lp = getDerivedLeafPbrMaps('/games/ravencrest/assets/trees/oak_color.png', 2.6);
    return this.material({ fade }, { map: getShrubLeafTex(), normalMap: lp.normalMap, roughnessMap: lp.roughnessMap, alphaTest: 0.34, wind: 0.08, rough: 0.54, isFoliage: true }, true);
  }

  // ---------- Series S/X curved 3D blade-strand material (Kajiya-Kay sheen + SSS + rolling wind waves + car wake + dithered LOD) ----------
  private strandMaterial(sp: Pick<Species, 'fade'>, keySuffix: string, xzSpread = 1.0, slimmest = 0.3): THREE.MeshStandardMaterial {
    const tslCtx = getRegionTslContext();
    if (tslCtx) {
      return createApexGrassStrandTslMaterial(sp.fade, tslCtx.foliage, tslCtx.gi, xzSpread, !!this.field && !keySuffix.startsWith('layer'), slimmest) as unknown as THREE.MeshStandardMaterial;
    }
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.68, metalness: 0 });
    const fade = sp.fade;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uWind = this.uWind;
      sh.uniforms.uWet = this.uWet;
      sh.uniforms.uCam = this.uCam;
      sh.uniforms.uFade = { value: liveFadeVec(fade) };
      sh.uniforms.uSpread = { value: xzSpread };
      sh.uniforms.uTrails = this.uTrails;
      sh.uniforms.uCarVel = this.uCarVel;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aPos; attribute vec2 aRS; attribute vec3 aCol; attribute vec4 aBlade;
          uniform vec3 uCam; uniform vec4 uFade; uniform float uSpread;
          varying vec3 vTint; varying float vGrassH; varying float vBladePhase; varying vec3 vGrassWorld; varying float vGrassFade; varying vec3 vGrassPatch;
          float gpHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
          float gpNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gpHash(i), gpHash(i + vec2(1.0, 0.0)), f.x), mix(gpHash(i + vec2(0.0, 1.0)), gpHash(i + vec2(1.0, 1.0)), f.x), f.y); }
          ${STRAND_WIND_TRAMPLE_GLSL}`)
        .replace('#include <beginnormal_vertex>', `
          float vr = aRS.x, vc = cos(vr), vs = sin(vr);
          vec3 objectNormal = vec3(normal.x * vc + normal.z * vs, normal.y, -normal.x * vs + normal.z * vc);
          #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
          #endif`)
        .replace('#include <begin_vertex>', `
          float vd = distance(aPos.xz, uCam.xz);
          float fadeIn = smoothstep(uFade.x, uFade.y, vd);
          float fadeOut = 1.0 - smoothstep(uFade.z, uFade.w, vd);
          float vfade = fadeIn * fadeOut;
          vec4 vClip = projectionMatrix * viewMatrix * vec4(aPos, 1.0);
          float onScreen = (vClip.z < -12.0 || abs(vClip.x) > vClip.w + 18.0) ? 0.0 : 1.0;
          // Keep grass 100% constant height across its ring (ZERO height sprouting/popping as you drive closer — pure smooth IGN dither crossfade!)
          float hScale = aRS.y * onScreen;
          float footprint = max(hScale, 0.20 * onScreen);
          vec3 vp = position * vec3(uSpread * footprint, hScale, uSpread * footprint);
          if (vfade <= 0.002) vp = vec3(0.0);
          vec3 rotP = vec3(vp.x * vc + vp.z * vs, vp.y, -vp.x * vs + vp.z * vc);
          if (vfade > 0.002 && onScreen > 0.5) {
            rotP = strandDisplace(rotP, aPos, aBlade.x, aBlade.y, aBlade.w);
          }
          vec3 transformed = rotP + aPos;
          vTint = aCol;
          vGrassH = aBlade.x;
          vBladePhase = aBlade.y;
          vGrassWorld = transformed;
          vGrassFade = vfade * onScreen;
          // world-position colour patches from the plant's root (per vertex, free per pixel): drier straw swathes, lusher hollows, clump contrast
          float gPatch = gpNoise(aPos.xz / 9.0) * 0.6 + gpNoise(aPos.xz / 31.0) * 0.4;
          vGrassPatch = mix(vec3(0.82, 1.0, 0.80), vec3(1.16, 1.03, 0.66), smoothstep(0.30, 0.78, gPatch)) * (0.84 + 0.30 * gpNoise(aPos.xz / 1.7));`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWet;\nvarying vec3 vTint; varying float vGrassH; varying float vBladePhase; varying vec3 vGrassWorld; varying float vGrassFade; varying vec3 vGrassPatch;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          // lean the blade normal toward the sky so the sward lights as one surface with the ground, not a field of random dark blades
          normal = normalize(normal + normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * 0.45);`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (vGrassFade <= 0.005) discard;
          if (vGrassFade < 0.995) {
            float gIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (gIgn > vGrassFade) discard;
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float h = clamp(vGrassH, 0.0, 1.0);
          float dryTint = smoothstep(0.68, 0.98, vBladePhase);
          vec3 rootTone = vTint * vec3(0.32, 0.36, 0.25);
          vec3 midTone  = vTint * mix(vec3(0.94, 1.15, 0.72), vec3(1.18, 1.06, 0.62), dryTint * 0.65);
          vec3 tipTone  = vTint * mix(vec3(1.26, 1.38, 0.86), vec3(1.42, 1.24, 0.76), dryTint);
          vec3 grad = mix(rootTone, midTone, smoothstep(0.0, 0.45, h));
          float dapple = 0.88 + 0.24 * sin(vGrassWorld.x * 0.055 + sin(vGrassWorld.z * 0.042) * 2.1);
          diffuseColor.rgb *= mix(grad, tipTone, smoothstep(0.45, 1.0, h)) * dapple * vGrassPatch * (1.0 - 0.26 * uWet);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.84, 0.42, vGrassH) * (1.0 - 0.45 * uWet);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float rootAO = 0.36 + 0.64 * smoothstep(0.0, 0.68, vGrassH);
          reflectedLight.indirectDiffuse *= rootAO;
          reflectedLight.directDiffuse *= (0.48 + 0.52 * smoothstep(0.0, 0.55, vGrassH));
          #if NUM_DIR_LIGHTS > 0
          {
            vec3 Vd = normalize(vViewPosition);
            vec3 Ld = directionalLights[0].direction;
            vec3 Hd = normalize(Ld + Vd);
            float backRaw = clamp(dot(Vd, -Ld), 0.0, 1.0);
            float back = backRaw * backRaw * backRaw;
            vec3 sssCol = diffuseColor.rgb * vec3(1.35, 1.22, 0.64);
            reflectedLight.directDiffuse += sssCol * directionalLights[0].color * (0.14 + 0.62 * back) * vGrassH * vGrassH;
            vec3 T = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            float tdh = clamp(dot(T, Hd), -1.0, 1.0);
            float sinTH = sqrt(max(0.0001, 1.0 - tdh * tdh));
            float sh2 = sinTH * sinTH; float sheen = sh2 * sh2 * sh2 * sh2;
            reflectedLight.directSpecular += directionalLights[0].color * sheen * (0.18 + 0.32 * uWet) * vGrassH;
          }
          #endif`);
    };
    mat.customProgramCacheKey = () => 'veg-strand-v5-' + keySuffix;
    return mat;
  }

  // ---------- species ----------
  private material(sp: Pick<Species, 'fade'>, opts: { map?: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture; alphaTest?: number; flat?: boolean; wind: number; rough: number; isFoliage?: boolean }, layer = false): THREE.MeshStandardMaterial {
    const tslCtx = getRegionTslContext();
    if (tslCtx) {
      return createApexVegClusterTslMaterial({
        fade: sp.fade,
        map: opts.map,
        normalMap: opts.normalMap,
        roughnessMap: opts.roughnessMap,
        alphaTest: opts.alphaTest ?? 0.44,
        wind: opts.wind,
        rough: opts.rough,
        isFoliage: opts.isFoliage,
        picked: !!this.field && !layer,
        fU: tslCtx.foliage,
        gi: tslCtx.gi,
      }) as unknown as THREE.MeshStandardMaterial;
    }
    const mat = new THREE.MeshStandardMaterial({
      map: opts.map ?? null,
      normalMap: opts.normalMap ?? null,
      normalScale: opts.normalMap ? new THREE.Vector2(1.35, 1.35) : undefined,
      roughnessMap: opts.roughnessMap ?? null,
      alphaTest: opts.alphaTest ?? 0,
      side: THREE.DoubleSide,
      roughness: opts.rough,
      metalness: 0,
      flatShading: !!opts.flat,
    });
    const fade = sp.fade, wind = opts.wind;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime; sh.uniforms.uWind = this.uWind; sh.uniforms.uCam = this.uCam;
      sh.uniforms.uFade = { value: liveFadeVec(fade) };
      sh.uniforms.uWindAmt = { value: wind };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aPos; attribute vec2 aRS; attribute vec3 aCol;
          uniform float uTime, uWind, uWindAmt; uniform vec3 uCam; uniform vec4 uFade;
          varying vec3 vTint; varying float vVegFade;`)
        .replace('#include <beginnormal_vertex>', `
          float vr = aRS.x, vc = cos(vr), vs = sin(vr);
          vec3 objectNormal = vec3(normal.x * vc + normal.z * vs, normal.y, -normal.x * vs + normal.z * vc);
          #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
          #endif`)
        .replace('#include <begin_vertex>', `
          float vd = distance(aPos.xz, uCam.xz);
          float vfade = smoothstep(uFade.x, uFade.y, vd) * (1.0 - smoothstep(uFade.z, uFade.w, vd));
          // Fast frustum rejection in vertex shader: collapse off-screen / behind-camera plants before wind trig & rasterization
          vec4 vClip = projectionMatrix * viewMatrix * vec4(aPos, 1.0);
          float onScreen = (vClip.z < -12.0 || abs(vClip.x) > vClip.w + 16.0) ? 0.0 : 1.0;
          // Shrubs & rocks NEVER shrink or spring up out of the ground: stay 100% full scale and dissolve via IGN dither!
          vec3 vp = position * aRS.y * (vfade > 0.002 && onScreen > 0.5 ? 1.0 : 0.0);
          float vh = position.y;
          if (vfade > 0.002 && onScreen > 0.5 && uWindAmt > 0.001) {
            float vsw = uWind * uWindAmt * vh * vh * aRS.y;
            vp.x += (sin(uTime * 2.1 + aPos.x * 0.9 + aPos.z * 0.6) + 0.25 * sin(uTime * 5.3 + aPos.x * 2.3)) * vsw;
            vp.z += cos(uTime * 1.7 + aPos.z * 0.8 + aPos.x * 0.4) * vsw * 0.6;
          }
          vec3 transformed = vec3(vp.x * vc + vp.z * vs, vp.y, -vp.x * vs + vp.z * vc) + aPos;
          vTint = aCol;
          vVegFade = vfade * onScreen;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying float vVegFade;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (vVegFade <= 0.005) discard;
          if (vVegFade < 0.995) {
            float vIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (vIgn > vVegFade) discard;
          }`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          {
            float backRaw = clamp(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0, 1.0);
            float back = backRaw * backRaw * backRaw;
            reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * 0.36;
          }
          #endif`);
    };
    mat.customProgramCacheKey = () => 'veg3' + opts.wind + (opts.flat ? 'f' : 's') + (opts.map ? 'm' : 'n');
    return mat;
  }

  private build(): void {
    // True curved 3D tapered multi-blade strand clusters (3 overlapping tiers reaching 265 m across the full camera frame!)
    const nearBladeGeo = buildCurvedBladeClusterGeo(9, 3, true);
    const midBladeGeo = buildCurvedBladeClusterGeo(4, 2, true);
    const farBladeGeo = buildCurvedBladeClusterGeo(3, 1);
    // Tall arching roadside meadow/fescue grass + growing corn/wheat crop stalks!
    const tallVergeGeo = buildCurvedBladeClusterGeo(5, 3);
    const cropStalkGeo = buildCurvedBladeClusterGeo(5, 3);
    const grassCol = (x: number, z: number, s: Sample, dry: number): [number, number, number] => {
      // Photographic Pacific-NW / Great-Lakes ground cover palette: muted woodland olive + sunlit dry straw/ochre patches + sandy dune fescue
      const m1 = vnoise(x / 68, z / 68, 41);
      const m2 = vnoise(x / 19, z / 19, 42);
      const dryPatch = Math.max(0, Math.min(1, (vnoise(x / 34, z / 34, 43) - 0.42) * 1.9));
      const coastSand = Math.min(1, s.sand * 1.4);
      const dTot = Math.min(1, dry + dryPatch * 0.42);
      // Carry local ground brightness and seasonal warmth through every turf LOD.
      const ground = 0.25 * s.r + 0.65 * s.g + 0.10 * s.b;
      const warmth = Math.max(-0.06, Math.min(0.09, (s.r - s.g) * 0.45));
      const k = (0.72 + m2 * 0.28) * Math.max(0.84, Math.min(1.12, 0.76 + ground * 0.56));
      const r = (0.15 + warmth + m1 * 0.10 + dTot * 0.26 + coastSand * 0.20) * k;
      const g = (0.27 + m1 * 0.11 + dTot * 0.14 + coastSand * 0.08) * k;
      const b = (0.07 + m2 * 0.04 + dTot * 0.04 + coastSand * 0.04) * k;
      return [Math.min(1, r), Math.min(1, g), Math.min(1, b)];
    };
    const isPopulatedZone = (x: number, z: number): boolean => {
      // Greater Ironport urban/suburban metro footprint + immediate town blocks of all 4 rural towns (exact RURAL_TOWNS coords!)
      if (x > 2150 && x < 8400 && z > -2450 && z < 3450) return true;
      // Kettle Crossing, Section Corners, Maple Ridge, Cedar Creek: their street grids and lots (ruralTownPlan.ts)
      if (nearRuralTown(x, z, 60)) return true;
      // Halcyon Airport terminal/apron vicinity
      if ((x + 4750) ** 2 + (z - 4150) ** 2 < 520 * 520) return true;
      return false;
    };
    const isTurfSample = (x: number, z: number, s: Sample): boolean => {
      // Grow lush 3D grass across ALL dry rural countryside, roadsides, parks, dunes & forest floors (skipping water & bare rock cliffs)
      if (s.y < 1.65 || s.slope > 0.86) return false;
      // Exclude dense downtown concrete plaza core (East Bank downtown) while keeping parks/yards/countryside lush!
      const inDowntownCore = x > 4950 && x < 6100 && z > 650 && z < 1650 && s.forest < 0.08 && s.field < 0.08 && (s.g - Math.max(s.r, s.b)) < 0.015;
      return !inDowntownCore;
    };
    // Tier 1 (Near hero low-grass carpet, 0–64 m): crisp mowed lawn in towns/populated zones (10–18 cm), natural low pasture grass in open countryside (16–28 cm)
    const grassNear: Species = {
      name: 'grass', geo: nearBladeGeo, spacing: 0.74, radius: 60, fade: [-1, 0, 42, 60], cap: 18500, seed: 1, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s)) return null;
        const pop = isPopulatedZone(x, z);
        const patch = vnoise(x / 11, z / 11, 11);
        const dens = Math.min(1.0, (pop ? 0.88 : 0.94) + s.field * 0.16 + patch * 0.14) * (1 - s.sand * 0.28);
        if (dens < ihash(i, j, 3)) return null;
        const dry = Math.max(s.sand * 0.65, s.field * ihash(i, j, 9) * 0.28);
        const baseH = pop
          ? (0.105 + ihash(i, j, 4) * 0.022 + patch * 0.018)
          : (0.17 + ihash(i, j, 4) * 0.11 + patch * 0.07) * (s.sand > 0.45 ? 1.2 : 1);
        return { scale: baseH, col: grassCol(x, z, s, pop ? dry * 0.30 : dry) };
      },
    };
    // Tier 2 (Mid-distance meadow, 28–168 m): seamless low turf overlap with near grass (constant height, zero popping!)
    const grassMid: Species = {
      name: 'grassMid', geo: midBladeGeo, spacing: 1.35, radius: 168, fade: [32, 48, 132, 168], cap: 22000, seed: 2, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s)) return null;
        const pop = isPopulatedZone(x, z);
        const patch = vnoise(x / 16, z / 16, 12);
        const dens = Math.min(1.0, (pop ? 0.86 : 0.92) + s.field * 0.16 + patch * 0.14) * (1 - s.sand * 0.28);
        if (dens < ihash(i, j, 3)) return null;
        const h = pop
          ? (0.105 + ihash(i, j, 4) * 0.022 + patch * 0.018)
          : (0.22 + ihash(i, j, 4) * 0.12 + patch * 0.08);
        return { scale: h, col: grassCol(x, z, s, pop ? 0.08 : Math.max(s.sand * 0.65, s.field * 0.20)) };
      },
    };
    // Tier 3 (Far horizon turf carpet, 115–288 m): wide low tufts blending cleanly into ground PBR
    const grassFar: Species = {
      name: 'grassFar', geo: farBladeGeo, spacing: 2.75, radius: 288, fade: [115, 146, 240, 288], cap: 18000, seed: 5, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s)) return null;
        const pop = isPopulatedZone(x, z);
        const patch = vnoise(x / 24, z / 24, 15);
        const dens = Math.min(1.0, (pop ? 0.82 : 0.90) + s.field * 0.16 + patch * 0.14) * (1 - s.sand * 0.28);
        if (dens < ihash(i, j, 3)) return null;
        const h = pop
          ? (0.17 + ihash(i, j, 4) * 0.07)
          : (0.28 + ihash(i, j, 4) * 0.14 + patch * 0.09);
        return { scale: h, col: grassCol(x, z, s, pop ? 0.08 : Math.max(s.sand * 0.65, s.field * 0.20)) };
      },
    };
    // Tier 4: Natural rural roadside verge fescue & goldenrod stalks (28–48 cm, strictly outside populated towns/lawns!)
    const vergeWild: Species = {
      name: 'vergeWild', geo: tallVergeGeo, spacing: 1.75, radius: 115, fade: [-1, 0, 84, 115], cap: 10000, seed: 7, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s) || s.slope > 0.78 || isPopulatedZone(x, z)) return null;
        const clump = vnoise(x / 14, z / 14, 71);
        const dens = (0.28 + clump * 0.36 + s.sand * 0.22) * (s.forest > 0.2 ? 1.15 : 1.0);
        if (dens < ihash(i, j, 3) + 0.24) return null;
        const sc = 0.26 + ihash(i, j, 4) * 0.20 + clump * 0.10;
        const flower = ihash(i, j, 8);
        const col: [number, number, number] = flower > 0.87
          ? [0.72, 0.58, 0.18]
          : flower > 0.78
          ? [0.70, 0.74, 0.62]
          : [0.20 + clump * 0.12, 0.39 + clump * 0.12, 0.10];
        return { scale: sc, col };
      },
    };
    // Tier 5: 3D Growing Farm Crops (structured rows of tall Michigan corn, golden wheat & emerald soybeans — strictly on open rural farmland, NEVER inside town streets!)
    const farmCrops: Species = {
      name: 'farmCrops', geo: cropStalkGeo, spacing: 1.40, radius: 135, fade: [-1, 0, 102, 135], cap: 16000, seed: 9, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (s.field < 0.30 || s.slope > 0.38 || s.y < 3.0 || isPopulatedZone(x, z)) return null;
        // Match the exact 260 m x 210 m rural farm parcel grid in region.ts so crops align with each field!
        const pidX = Math.floor(x / 260), pidZ = Math.floor(z / 210);
        const hField = ihash(pidX, pidZ, 97);
        // ~35% of rural parcels remain grazed grassy hay pastures (for hay bales, cows & horses); ~65% grow tall 3D crops!
        if (hField < 0.35) return null;
        // Stay clear of field headland borders (clean farm lanes between crop parcels)
        const lx = ((x % 260) + 260) % 260, lz = ((z % 210) + 210) % 210;
        if (Math.min(lx, 260 - lx, lz, 210 - lz) < 9.5) return null;
        // Distinct row furrow spacing (neat planted rows!)
        const rowDir = hField > 0.65 ? x : z;
        const rowMod = ((rowDir % 2.4) + 2.4) % 2.4;
        if (rowMod > 1.35) return null;
        if (ihash(i, j, 19) > 0.78) return null;
        const cropType = hField < 0.56 ? 'wheat' : hField < 0.78 ? 'corn' : 'soy';
        if (cropType === 'corn') {
          return { scale: 1.55 + ihash(i, j, 5) * 0.45, col: [0.18 + ihash(i, j, 6) * 0.08, 0.42 + ihash(i, j, 7) * 0.12, 0.10] };
        } else if (cropType === 'wheat') {
          return { scale: 1.05 + ihash(i, j, 5) * 0.32, col: [0.68 + ihash(i, j, 6) * 0.12, 0.54 + ihash(i, j, 7) * 0.10, 0.20] };
        }
        return { scale: 0.72 + ihash(i, j, 5) * 0.24, col: [0.22 + ihash(i, j, 6) * 0.08, 0.46 + ihash(i, j, 7) * 0.10, 0.12] };
      },
    };
    // Tier 6: 3D Arching Michigan Woodland Ferns (lush forest understory & shaded rural verge edges with SSS translucency!)
    const fernGeo = buildLeafyShrubGeo();
    const ferns: Species = {
      name: 'ferns', geo: fernGeo, spacing: 3.0, radius: 92, fade: [-1, 0, 68, 92], cap: 4500, seed: 11, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s) || s.slope > 0.72 || s.sand > 0.45) return null;
        const patch = vnoise(x / 18, z / 18, 83);
        const dens = s.forest * (0.34 + patch * 0.46) + (isPopulatedZone(x, z) ? 0.03 : 0.06) * (patch > 0.58 ? 2.2 : 0.4);
        if (dens < ihash(i, j, 3) + 0.18) return null;
        const sc = 0.44 + ihash(i, j, 4) * 0.42 + patch * 0.20;
        const g = 0.82 + ihash(i, j, 6) * 0.28;
        // the painted fern is 3.7 times as green as it is red; a real one about twice
        return { scale: sc, col: [1.34 * g, 0.80 * g, 1.15 * g] };
      },
    };
    // Tier 7: 3D Meadow Clover & Wildflower Clusters (Queen Anne's lace, goldenrod & blue chicory along country verges & yards!)
    const wildflowerGeo = buildLeafyShrubGeo();
    const wildflowers: Species = {
      name: 'wildflowers', geo: wildflowerGeo, spacing: 2.8, radius: 84, fade: [-1, 0, 60, 84], cap: 4500, seed: 13, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        if (!isTurfSample(x, z, s) || s.slope > 0.65 || s.sand > 0.55) return null;
        const patch = vnoise(x / 16, z / 16, 91);
        const pop = isPopulatedZone(x, z);
        const dens = (pop ? 0.10 : 0.24) + patch * (pop ? 0.18 : 0.34) + s.field * 0.10;
        if (dens < ihash(i, j, 3) + 0.26) return null;
        const sc = (pop ? 0.30 : 0.38) + ihash(i, j, 4) * 0.28 + patch * 0.14;
        const tint = 0.86 + ihash(i, j, 6) * 0.22;
        return { scale: sc, col: [tint, tint, tint * 0.96] };
      },
    };
    // shrubs: true 3D multi-layered leafy botanical bushes with painted oak foliage scan + derived vein normals & waxy cuticle roughness
    const shrubGeo = buildLeafyShrubGeo();
    const shrubs: Species = {
      name: 'shrubs', geo: shrubGeo, spacing: 5.6, radius: 215, fade: [-1, 0, 170, 215], cap: 8000, seed: 3, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        const patch = vnoise(x / 40, z / 40, 21);
        const edge = vnoise(x / 18, z / 18, 22);
        const dens = s.forest * (0.20 + patch * 0.44) + s.field * 0.020 * (edge > 0.68 ? 5 : 1) + s.sand * 0.05 * patch;
        if (dens < ihash(i, j, 3) || s.slope > 0.8 || s.y < 2.2) return null;
        const sc = 0.85 + ihash(i, j, 4) * 1.35 + patch * 0.50;
        const dry = s.sand > 0.4 ? 0.50 : 0;
        const g = 0.40 + ihash(i, j, 6) * 0.28;
        // near a plain grey: the leaf picture is green already, and a green tint over it made every wood glow neon (green 4.4 x red; a leaf is 1.8)
        return { scale: sc, col: [g * (1.12 + dry * 0.5) + ihash(i, j, 7) * 0.12, g * 1.02, g * (1.05 - dry * 0.3) + ihash(i, j, 8) * 0.08] };
      },
    };
    // rocks: 2K v4 PBR stone-rubble textured crags with mossy woodland caps on slopes, dunes and woods
    const rockGeo = new THREE.IcosahedronGeometry(0.5, 1);
    { const p = rockGeo.getAttribute('position'); for (let i = 0; i < p.count; i++) { const f = 0.80 + ihash(Math.round(p.getX(i) * 100), Math.round(p.getY(i) * 100), Math.round(p.getZ(i) * 100)) * 0.40; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.62, p.getZ(i) * f); } rockGeo.computeVertexNormals(); }
    const rocks: Species = {
      name: 'rocks', geo: rockGeo, spacing: 8.2, radius: 195, fade: [-1, 0, 150, 192], cap: 5500, seed: 4, cells: new Map(), total: 0,
      mat: null as unknown as THREE.MeshStandardMaterial,
      rule: (x, z, i, j, s) => {
        const patch = vnoise(x / 55, z / 55, 31);
        const dens = 0.012 + s.slope * 0.35 + s.sand * 0.05 * patch + s.forest * 0.03 * patch;
        if (dens < ihash(i, j, 3) || s.y < 2.4) return null;
        const big = ihash(i, j, 4);
        const sc = 0.35 + big * big * 2.2;
        const g = 0.62 + ihash(i, j, 5) * 0.28;
        return { scale: sc, col: [g * 1.03, g, g * 0.94] };
      },
    };
    this.species = [grassNear, vergeWild, grassMid, farmCrops, grassFar, ferns, wildflowers, shrubs, rocks];
    grassNear.mat = this.strandMaterial(grassNear, 'near', 2.45);
    grassMid.mat = this.strandMaterial(grassMid, 'mid', 3.40);
    grassFar.mat = this.strandMaterial(grassFar, 'far', 4.60);
    vergeWild.mat = this.strandMaterial(vergeWild, 'verge', 1.65);
    farmCrops.mat = this.strandMaterial(farmCrops, 'crops', 1.35, 0.5);
    const fernPbr = getWoodlandFernPbr();
    ferns.mat = this.material(ferns, { map: fernPbr.map, normalMap: fernPbr.normalMap, roughnessMap: fernPbr.roughnessMap, alphaTest: 0.38, wind: 0.14, rough: 0.48, flat: false, isFoliage: true });
    const wildPbr = getMeadowWildflowerPbr();
    wildflowers.mat = this.material(wildflowers, { map: wildPbr.map, normalMap: wildPbr.normalMap, roughnessMap: wildPbr.roughnessMap, alphaTest: 0.38, wind: 0.16, rough: 0.50, flat: false, isFoliage: true });
    const shrubLeafPbr = getDerivedLeafPbrMaps('/games/ravencrest/assets/trees/oak_color.png', 2.6);
    shrubs.mat = this.material(shrubs, { map: getShrubLeafTex(), normalMap: shrubLeafPbr.normalMap, roughnessMap: shrubLeafPbr.roughnessMap, alphaTest: 0.34, wind: 0.08, rough: 0.54, flat: false, isFoliage: true });
    const rockPbr = getRockPbr();
    rocks.mat = this.material(rocks, { map: rockPbr.map, normalMap: rockPbr.normalMap, wind: 0, rough: 0.90, flat: false, isFoliage: false });
    for (const sp of this.species) {
      if (this.field) {
        const c = CARD[sp.name], n = Math.max(1, Math.round(CELL / sp.spacing));
        const shapes = c.blades?.map(([blades, parts, cut, upTo]) => ({ geometry: buildCurvedBladeClusterGeo(blades, parts, cut), upTo })) ?? [{ geometry: sp.geo, upTo: 1e9 }];
        sp.mesh = this.field.add({ name: sp.name, material: sp.mat, shapes, many: c.many, thin: c.thin, patch: c.patch, tall: c.tall, wide: c.wide, fade: liveFadeVec(sp.fade), places: n * n, room: Math.round(c.room * (this.o.maxDim ? 0.4 : 1)), receiveShadow: sp.name !== 'grassFar' && sp.name !== 'rocks' });
        sp.sent = new Map(); this.group.add(sp.mesh); continue;
      }
      const g = new THREE.InstancedBufferGeometry();
      g.index = sp.geo.index;
      for (const k of Object.keys(sp.geo.attributes)) g.setAttribute(k, sp.geo.attributes[k]);
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      sp.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(sp.cap * 8), 8);
      sp.buf.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aPos', new THREE.InterleavedBufferAttribute(sp.buf, 3, 0));
      g.setAttribute('aRS', new THREE.InterleavedBufferAttribute(sp.buf, 2, 3));
      g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(sp.buf, 3, 5));
      g.instanceCount = 0;
      sp.geoI = g;
      const m = new THREE.Mesh(g, sp.mat);
      m.frustumCulled = false; m.castShadow = false; m.receiveShadow = sp.name === 'grass' || sp.name === 'grassMid'; m.name = 'veg-' + sp.name;
      sp.mesh = m;
      this.group.add(m);
    }
  }

  // ---------- data ----------
  private sample(x: number, z: number, out: Sample): boolean {
    const c = this.cls, a = this.alb;
    if (!c || !a) return false;
    const u = (x - GRID.ox) / this.o.rw + 0.5, v = (z - GRID.oz) / this.o.rh + 0.5;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    const ci = (Math.floor(v * c.h) * c.w + Math.floor(u * c.w)) * 4;
    out.sand = c.d[ci] / 255; out.forest = c.d[ci + 1] / 255; out.field = c.d[ci + 2] / 255;
    const ai = (Math.floor(v * a.h) * a.w + Math.floor(u * a.w)) * 4;
    out.r = a.d[ai] / 255; out.g = a.d[ai + 1] / 255; out.b = a.d[ai + 2] / 255;
    return true;
  }

  /** the cell being filled a few columns at a time (update): a dense one is 5-15 ms in one go */
  private half: { sp: Species; key: number; ci: number; cj: number; a: number; out: number[]; more?: Beside } | null = null;
  /** go on with it until the time is up; true when nothing is left half done */
  private finishHalf(until: number): boolean {
    const h = this.half; if (!h) return true;
    const cell = this.genCell(h.sp, h.ci, h.cj, h, until);
    if (!cell) return false;
    this.half = null;
    if (!h.sp.cells.has(h.key)) { h.sp.cells.set(h.key, cell); h.sp.dirty = true; this.dirty = true; }
    return true;
  }

  /** `ok` for the spots of one cell: each 8 m patch is asked about as a whole first, a patch with something near it by its 4 m and then 2 m quarters, and only
   *  what is left spot by spot. The answers are the same. The species of a cell share them for a moment (what is built later must still be seen) */
  private okIn(ci: number, cj: number): Ask {
    const { ok, spot, room } = this.o; if (!spot || !room || this.slow) return Object.assign((x: number, z: number) => ok(x, z), { clear: () => false });
    const key = this.shrubKey(ci, cj), now = performance.now(); let p = this.patches.get(key);
    if (!p || now - p.at > 3000) { if (this.patches.size > 600) this.patches.clear(); this.patches.set(key, p = { at: now, known: new Uint8Array(16 + 64 + 256) }); }
    const known = p.known, x0 = ci * CELL, z0 = cj * CELL;
    const clear = (x: number, z: number): boolean => {
      const u = x - x0, v = z - z0; if (!(u >= 0 && v >= 0 && u < CELL && v < CELL)) return false;
      for (let n = 4, from = 0; n <= 16; from += n * n, n *= 2) {
        const w = CELL / n, i = Math.floor(u / w), j = Math.floor(v / w), k = from + i * n + j; if (!known[k]) known[k] = room(x0 + (i + 0.5) * w, z0 + (j + 0.5) * w, w * 0.7072 + ROUND) ? 1 : 2;
        if (known[k] === 1) return true;
      }
      return false;
    };
    return Object.assign((x: number, z: number) => (clear(x, z) ? spot(x, z) : ok(x, z)), { clear });
  }
  private patches = new Map<number, { at: number; known: Uint8Array }>();
  /** review scripts: ask about every spot the long way */
  slow = false;
  private genCell(sp: Species, ci: number, cj: number): Float32Array;
  private genCell(sp: Species, ci: number, cj: number, job: { a: number; out: number[]; more?: Beside }, until: number): Float32Array | null;
  private genCell(sp: Species, ci: number, cj: number, job?: { a: number; out: number[]; more?: Beside }, until = Infinity): Float32Array | null {
    const out: number[] = job?.out ?? [];
    const s: Sample = { sand: 0, forest: 0, field: 0, r: 0, g: 0, b: 0, y: 0, slope: 0 };
    // Exact integer subdivision of CELL (32 m) so world coordinates ALWAYS stay locked to [ci*32, (ci+1)*32) with zero drift anywhere on the 150 km² map!
    const n = Math.max(1, Math.round(CELL / sp.spacing));
    const step = CELL / n;
    const i0 = ci * n, j0 = cj * n, ok = this.okIn(ci, cj);
    const more: Beside | null = this.field && CARD[sp.name].many > 1 ? (job?.more ?? { taken: new Uint8Array(n * n), rise: [], at: [] }) : null; if (job && more) job.more = more;
    for (let a = job?.a ?? 0; a < n; a++) { if (job && a > job.a && performance.now() > until) { job.a = a; return null; } for (let b = 0; b < n; b++) {
      const gi = i0 + a, gj = j0 + b;
      const x = ci * CELL + (a + ihash(gi, gj, sp.seed * 17 + 1)) * step;
      const z = cj * CELL + (b + ihash(gi, gj, sp.seed * 17 + 2)) * step;
      if (!this.sample(x, z, s)) continue;
      s.y = this.o.ground(x, z);
      if (s.y < 1.65) { if (more) more.taken[a * n + b] = 1; continue; }
      const rx = (this.o.ground(x + 1.2, z) - s.y) / 1.2, rz = (this.o.ground(x, z + 1.2) - s.y) / 1.2;
      s.slope = Math.max(Math.abs(rx), Math.abs(rz));
      // the species' own rule first (a density hash and the ground sample: cheap, and it turns most points down), and only then the
      // world's clearance test (roads, buildings, pits, ports: ~20 lookups, 80% of this function's time). Both are pure, so the field is unchanged.
      const r = sp.rule(x, z, gi, gj, s);
      if (!r) continue;
      // Keep shrubs/rocks further off asphalt than soft low grass blades
      const extraClear = (sp.name === 'shrubs' || sp.name === 'rocks' || sp.name === 'farmCrops') ? 1.8 : 0;
      if (this.o.paved?.(x, z, s.r, s.g, s.b) || !ok(x, z)) { if (more) more.taken[a * n + b] = 1; continue; }
      if (extraClear > 0 && (!ok(x + extraClear, z) || !ok(x - extraClear, z) || !ok(x, z + extraClear) || !ok(x, z - extraClear))) continue;
      const vg = this.o.verge?.(x, z, ihash(gi, gj, 23));
      if (vg) {
        if (!vg.grow) { if (more) more.taken[a * n + b] = 1; continue; }
        // toward straw at the same lightness, as the ground under it dries (cliffGroundLayer's verge)
        if (vg.dry > 0 && sp.name.startsWith('grass')) { const L = r.col[0] * 0.3 + r.col[1] * 0.59 + r.col[2] * 0.11, k = vg.dry * 0.7; r.col = [r.col[0] + (L * 1.3 - r.col[0]) * k, r.col[1] + (L * 1.08 - r.col[1]) * k, r.col[2] + (L * 0.58 - r.col[2]) * k]; }
      }
      out.push(x, s.y - 0.03, z, r.rot ?? ihash(gi, gj, 6) * 6.2832, r.scale, r.col[0], r.col[1], r.col[2]);
      if (more) { more.rise.push(rx, rz); more.at.push(a * n + b); }
    } }
    const cell = new Float32Array(out);                // 8 floats per plant: x y z, rotation, scale, r g b
    if (more) beside.set(cell, this.freeRound(sp, cell, more, n, step, ok));
    return cell;
  }

  /** for each plant the ground's rise and how much of its patch is free: beside a road, a building or water its neighbours stay close to it */
  private freeRound(sp: Species, cell: Float32Array, m: Beside, n: number, step: number, ok: Ask): number[] {
    const out: number[] = [], s: Sample = { sand: 0, forest: 0, field: 0, r: 0, g: 0, b: 0, y: 0, slope: 0 }, turf = sp.name.startsWith('grass'), w = CARD[sp.name].patch + 0.15, spot = this.o.spot ?? ok;
    const open = (x: number, z: number): boolean => (near && w <= ROUND ? spot(x, z) : ok(x, z)) && this.sample(x, z, s) && !this.o.paved?.(x, z, s.r, s.g, s.b) && !(this.o.verge?.(x, z, 0.5)?.grow === false);
    let near = false;                                                                                       // (nothing of the costly rest within reach: only the spot itself is asked)
    for (let i = 0; i < m.at.length; i++) {
      const a = Math.floor(m.at[i] / n), b = m.at[i] % n, x = cell[i * 8], z = cell[i * 8 + 2]; let free = true; near = ok.clear(x, z);
      if (!turf) free = open(x - w, z) && open(x + w, z) && open(x, z - w) && open(x, z + w);
      else for (let p = -1; p <= 1 && free; p++) for (let q = -1; q <= 1 && free; q++) {                        // thick turf: the places round it know already; past the cell's edge, ask
        if (!p && !q) continue; const u = a + p, v = b + q; free = u < 0 || v < 0 || u >= n || v >= n ? (p !== 0 && q !== 0) || open(x + p * w, z + q * w) : !m.taken[u * n + v];
      }
      out.push(m.rise[i * 2], m.rise[i * 2 + 1], free ? 1 : 0.12);
    }
    return out;
  }
  /** the graphics card gets the cells it has not, and forgets those that left */
  private send(sp: Species): void {
    const f = this.field!, had = sp.sent!; for (const [key, c] of had) if (sp.cells.get(key) !== c) { f.drop(sp.name, key); had.delete(key); }
    for (const [key, c] of sp.cells) {
      if (had.has(key)) continue; had.set(key, c); const n = c.length / 8, to = new Float32Array(n * SEED), b = beside.get(c), ci = Math.floor(key / 8192) - 4096, cj = (key - (ci + 4096) * 8192) - 4096;
      for (let i = 0; i < n; i++) { to.set(c.subarray(i * 8, i * 8 + 8), i * SEED); if (b) { to[i * SEED + 8] = b[i * 3]; to[i * SEED + 9] = b[i * 3 + 1]; to[i * SEED + 10] = b[i * 3 + 2]; } }
      f.put(sp.name, key, ci * CELL, cj * CELL, to);
    }
  }
  /** once a frame, when the camera has its place: the graphics card picks what is drawn. `sky`: the buildings round it (hiddenBehind.ts); `whole`: two eyes */
  pick(camera: THREE.Camera, sky: { ring: Skyline; looks: number } | null, whole = false): void {
    const f = this.field; if (!f) return;
    if (f.failed) { this.field = null; f.dispose(); this.group.clear(); this.build(); this.regrow(); return; }
    if (!this.enabled) return;
    f.amount = this.quality >= 0.95 ? 1 : this.quality * this.quality; f.plain = this.quality >= 0.95 ? 1 : Math.min(1, 0.45 + this.quality * 0.6); f.update(camera, sky, whole);
    let draws = 0; for (const sp of this.species) { this.stats.instances[sp.name] = sp.total = f.stats.plants[sp.name] ?? 0; if (sp.mesh?.visible) draws++; } this.stats.drawCalls = draws;
  }

  private cellPriority(cx: number, cz: number, cam: THREE.Vector3): number {
    const dx = cx - cam.x, dz = cz - cam.z;
    const d = Math.hypot(dx, dz);
    const dot = dx * this.fwdX + dz * this.fwdZ;
    // Nearest first inside the view cone (within ~55 deg of the camera's heading: the chase camera's frame); outside it a cell counts more the
    // further round it is (2.4x at the side, 4.6x behind), and the cells around the car itself always count as near. So the instance cap is spent
    // on what is in frame and always cuts at the FAR edge of it, where the live fade band (rebuild) dissolves the end. The old order (ahead x0.4,
    // behind +900, sides as ahead) spent the cap on the sides and cut 35-115 m away in full view, and dropped cells beside the car.
    if (d < CELL * 0.75) return d;                                                   // the ground right around the car: always
    const cos = dot / d;
    return cos > 0.57 ? d : d * (1 + (0.57 - cos) * 2.3);
  }

  /**
   * true when a shrub stands in the sight line a (camera) -> b (car): the replay director's foliage test (treeOcclusion.ts covers trees and
   * grass). Shrub cells are deterministic, so cells not streamed in yet are generated here (about 36 samples a cell). Each shrub is a sphere
   * of its drawn size, tested at 80% so a line over its thin top passes. The last 4% of the line (at the car) is not tested.
   */
  shrubBlocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const sp = this.species.find((x) => x.name === 'shrubs');
    if (!sp || !this.cls || !this.alb) return false;
    if (this.shrubH === 0) { sp.geo.computeBoundingBox(); const bb = sp.geo.boundingBox!; this.shrubH = Math.max(0.3, bb.max.y - Math.min(0, bb.min.y)); }
    const pad = 3;
    const i0 = Math.floor((Math.min(ax, bx) - pad) / CELL), i1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
    const j0 = Math.floor((Math.min(az, bz) - pad) / CELL), j1 = Math.floor((Math.max(az, bz) + pad) / CELL);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 120) return false;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz;
    if (L < 1) return false;
    for (let ci = i0; ci <= i1; ci++) for (let cj = j0; cj <= j1; cj++) {
      const key = this.shrubKey(ci, cj);
      let cell = this.shrubCells.get(key);
      if (!cell) { cell = this.genCell(sp, ci, cj); this.shrubCells.set(key, cell); if (this.shrubCells.size > 4000) this.shrubCells.clear(); }
      for (let k = 0; k < cell.length; k += 8) {
        const h = this.shrubH * cell[k + 4], r = h * 0.5 * 0.8;
        const cx = cell[k], cy = cell[k + 1] + h * 0.5, cz = cell[k + 2];
        const u = Math.max(0, Math.min(0.96, ((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / L));
        const ex = ax + dx * u - cx, ey = ay + dy * u - cy, ez = az + dz * u - cz;
        if (ex * ex + ey * ey + ez * ez < r * r) return true;
      }
    }
    return false;
  }
  private shrubH = 0;
  private shrubCells = new Map<number, Float32Array>();
  private shrubKey(ci: number, cj: number): number { return (ci + 32768) * 65536 + (cj + 32768); }

  /** Synchronously pre-populate vegetation around a drive spawn / fast-travel point so grass & crops are ALREADY carpeted before the camera arrives (zero popping!). */
  prewarmAt(pos: THREE.Vector3, fwd?: THREE.Vector3): void {
    this.setEnabled(true);
    if (!this.cls || !this.alb) return;
    this.lastCam.set(1e9, 1e9);
    const savedTime = this.sinceRebuild;
    // Run 3 fast warm passes (~45 ms total) to completely fill foreground + mid + far cells around spawn
    for (let k = 0; k < 14; k++) {
      this.sinceRebuild = 1;
      this.update(0.016, pos, fwd);
      if (!this.pending) break;
    }
    this.sinceRebuild = savedTime;
  }

  update(dt: number, cam: THREE.Vector3, camForward?: THREE.Vector3): void {
    this.uTime.value += dt;
    this.uCam.value.copy(cam);
    const tslCtx = getRegionTslContext();
    if (tslCtx) {
      tslCtx.foliage.uTime.value = this.uTime.value;
      (tslCtx.foliage.uCam.value as THREE.Vector3).copy(cam);
    }
    if (camForward) {
      const fl = Math.hypot(camForward.x, camForward.z);
      if (fl > 0.05) {
        this.fwdX = camForward.x / fl;
        this.fwdZ = camForward.z / fl;
      }
    }
    const trails = this.uTrails.value;
    for (let i = 1; i < 4; i++) {
      if (trails[i].w > 0) trails[i].w = Math.max(0, trails[i].w - dt * 0.85);
    }
    if (this.enabled) for (const l of Vegetation.layers) l.vegUpdate(this, cam, this.fwdX, this.fwdZ, this.quality);
    if (!this.enabled || !this.cls || !this.alb) return;
    for (const sp of this.species) {                                                  // a band that may grow back out eases there (more plants arrived)
      if (sp.fadeEnd === undefined) continue;
      const lv = liveFadeVec(sp.fade), k = Math.min(1, dt * 1.5);
      if (sp.fadeEnd > lv.w) { lv.w += (sp.fadeEnd - lv.w) * k; lv.z += (sp.fadeStart! - lv.z) * k; }
    }
    this.sinceRebuild += dt;
    const leanMode = this.quality < 0.35;
    // 12-17 perf: the low tier (0.38) takes the lean CPU pacing too (budget, burst, rebuild cadence, move threshold), not the lean species cut:
    // at race speed on an iGPU the full pacing generated 2-3 cells a frame and rebuilt every 0.22 s (20-40 ms spikes in the sim segment)
    const leanCpu = this.quality < 0.4;
    const moveThresh = leanCpu ? 11.0 : 4.5;
    const moved = Math.hypot(cam.x - this.lastCam.x, cam.z - this.lastCam.y);
    const turned = (this.fwdX * this.lastFwdX + this.fwdZ * this.lastFwdZ) < (leanCpu ? 0.84 : 0.94);   // ~33 / 20 deg: the cap follows the view cone (cellPriority)
    if (moved < moveThresh && !turned && !this.pending && !this.dirty) return;
    // which cells should exist, and make the nearest in-frustum missing ones inside a responsive time budget
    const t0 = performance.now();
    const bigJump = moved > 45;
    if (moved >= moveThresh || turned) {
      this.lastCam.set(cam.x, cam.z);
      this.lastFwdX = this.fwdX;
      this.lastFwdZ = this.fwdZ;
      this.dirty = true;
      this.pending = true;
    }
    // (long frames get a longer share, or a slow machine never sees its grass: 5% of the frame, 3% on the lean tiers)
    const budget = Math.max(bigJump ? 4.5 : (leanCpu ? 1.0 : 2.4), Math.min(9, dt * 1000 * (leanCpu ? 0.03 : 0.05)));
    let remaining = false;
    // Collect missing cells per species and generate ROUND-ROBIN across all tiers (grassNear/vergeWild/grassMid/farmCrops/shrubs)
    // so dense near-grass cells NEVER starve mid-horizon grass from carpeting the visible frame!
    const queues: Array<{ sp: Species; need: { key: number; ci: number; cj: number; prio: number }[]; idx: number }> = [];
    const skipFarGrass = this.quality < 0.65;
    for (const sp of this.species) {
      if ((leanMode && (sp.name === 'ferns' || sp.name === 'wildflowers' || sp.name === 'rocks')) || (skipFarGrass && sp.name === 'grassFar')) continue;
      const rScale = leanMode ? (0.42 + 0.58 * this.quality) : (this.quality >= 0.95 ? 1.0 : (0.62 + 0.38 * this.quality));
      const r = sp.radius * rScale + CELL * 0.65;
      const ci0 = Math.floor((cam.x - r) / CELL), ci1 = Math.floor((cam.x + r) / CELL), cj0 = Math.floor((cam.z - r) / CELL), cj1 = Math.floor((cam.z + r) / CELL);
      // drop cells that are too far
      for (const key of sp.cells.keys()) {
        const ci = Math.floor(key / 8192) - 4096, cj = (key - (ci + 4096) * 8192) - 4096;
        if (Math.hypot((ci + 0.5) * CELL - cam.x, (cj + 0.5) * CELL - cam.z) > r + CELL) { sp.cells.delete(key); sp.dirty = true; this.dirty = true; }
      }
      // missing cells, in-frustum nearest first
      const need: { key: number; ci: number; cj: number; prio: number }[] = [];
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) {
        const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL;
        const d = Math.hypot(cx - cam.x, cz - cam.z);
        if (d > r) continue;
        const key = (ci + 4096) * 8192 + (cj + 4096);
        if (!sp.cells.has(key)) need.push({ key, ci, cj, prio: this.cellPriority(cx, cz, cam) });
      }
      if (need.length) {
        need.sort((a, b) => a.prio - b.prio);
        queues.push({ sp, need, idx: 0 });
      }
    }
    // Round-robin pass in priority order (grassNear -> vergeWild -> grassMid -> farmCrops -> grassFar -> shrubs -> rocks)
    // so foreground roadside 3D grass around the player car ALWAYS populates first and NEVER gets starved by distant layers!
    let progressed = this.finishHalf(t0 + budget);
    if (!progressed) remaining = true;
    let round = 0;
    fill: while (progressed) {
      progressed = false;
      for (const q of queues) {
        if (q.idx >= q.need.length) continue;
        // Guarantee at least 1 nearest cell for grassNear & vergeWild on round 0 even when budget is tight
        const burst = leanCpu ? 1 : (q.sp.spacing >= 2.0 ? 3 : q.sp.spacing >= 1.1 ? 2 : 1);
        for (let b = 0; b < burst && q.idx < q.need.length; b++) {
          // the guaranteed near cell: on lean pacing the first always, a second only if the first was quick (two forced dense cells were the spikes)
          const isHeroNear = round === 0 && b === 0 && (q.sp.name === 'grass' || q.sp.name === 'vergeWild') && (!leanCpu || performance.now() - t0 < budget);
          if (!isHeroNear && performance.now() - t0 > budget) {
            remaining = true;
            break;
          }
          const n = q.need[q.idx++];
          if (q.sp.cells.has(n.key)) { progressed = true; continue; }                 // (the one finished above)
          this.half = { sp: q.sp, key: n.key, ci: n.ci, cj: n.cj, a: 0, out: [] };
          if (!this.finishHalf(t0 + budget)) { remaining = true; break fill; }
          progressed = true;
        }
        if (q.idx < q.need.length && performance.now() - t0 > budget) {
          remaining = true;
        }
      }
      round++;
      if (performance.now() - t0 > budget) {
        if (queues.some((q) => q.idx < q.need.length)) remaining = true;
        break;
      }
    }
    this.pending = remaining;
    this.stats.genMs = performance.now() - t0;
    const rebuildEvery = leanCpu ? 0.55 : 0.22;
    if (this.dirty && (bigJump || this.sinceRebuild > rebuildEvery)) { this.rebuild(cam, bigJump); this.dirty = false; this.sinceRebuild = 0; }
  }

  /** pack the live cells into each species' instance buffer (in-frustum nearest cells first so the visible frame is 100% carpeted!) */
  private rebuild(cam: THREE.Vector3, forceAll = false): void {
    let cells = 0, draws = 0;
    const leanMode = this.quality < 0.35;
    const skipFarGrass = this.quality < 0.65;
    for (const sp of this.species) {
      if ((leanMode && (sp.name === 'ferns' || sp.name === 'wildflowers' || sp.name === 'rocks')) || (skipFarGrass && sp.name === 'grassFar')) {
        sp.total = 0; this.field?.show(sp.name, false);
        if (sp.geoI) sp.geoI.instanceCount = 0;
        sp.mesh!.visible = false;
        this.stats.instances[sp.name] = 0;
        continue;
      }
      if (!forceAll && !sp.dirty) {
        cells += sp.cells.size;
        if (sp.total > 0) draws++;
        continue;
      }
      sp.dirty = false;
      const rScale = leanMode ? (0.42 + 0.58 * this.quality) : (this.quality >= 0.95 ? 1.0 : (0.62 + 0.38 * this.quality));
      if (this.field) { this.field.show(sp.name, true); this.send(sp); this.band(sp, Math.min(sp.fade[3], sp.radius * rScale)); cells += sp.cells.size; continue; }
      const arr = sp.buf!.array as Float32Array;
      const list = [...sp.cells.entries()].map(([key, data]) => {
        const ci = Math.floor(key / 8192) - 4096, cj = (key - (ci + 4096) * 8192) - 4096;
        return { data, prio: this.cellPriority((ci + 0.5) * CELL, (cj + 0.5) * CELL, cam) };
      }).sort((a, b) => a.prio - b.prio);
      const effCap = Math.max(180, Math.round(sp.cap * this.quality));
      let n = 0, cutD = Infinity;
      for (const c of list) {
        const m = c.data.length / 8;
        if (n + m > effCap && cutD === Infinity) cutD = c.prio;                         // the first cell not drawn in full: the species ends there
        const count = Math.min(m, effCap - n);
        if (!count && m) break;
        arr.set(count === m ? c.data : c.data.subarray(0, count * 8), n * 8);
        n += count;
        if (count < m) break;
      }
      // the species ends at the nearer of its quality-scaled radius and the cap's cut: move the fade-out band in to end there (less a cell's
      // half width), keeping the band's own width, so the edge dissolves; a band only ever shrinks at once and grows back eased (update)
      this.band(sp, Math.min(sp.fade[3], sp.radius * rScale, cutD - CELL * 0.6));
      sp.total = n;
      sp.geoI!.instanceCount = n;
      const buffer = sp.buf!;
      buffer.clearUpdateRanges();
      if (n) {
        buffer.addUpdateRange(0, n * 8);
        buffer.needsUpdate = true;
      }
      sp.mesh!.visible = n > 0;
      this.stats.instances[sp.name] = n;
      cells += sp.cells.size; if (n > 0) draws++;
    }
    this.stats.cells = cells; if (!this.field) this.stats.drawCalls = draws;
  }
  private band(sp: Species, endAt: number): void {
    const span = Math.max(8, sp.fade[3] - sp.fade[2]);
    sp.fadeEnd = Math.max(sp.fade[1] + 6, endAt);
    sp.fadeStart = Math.max(sp.fade[1] + 2, Math.min(sp.fade[2], sp.fadeEnd - span));
    const lv = liveFadeVec(sp.fade);
    if (sp.fadeEnd < lv.w) { lv.w = sp.fadeEnd; lv.z = sp.fadeStart; }
  }
}
