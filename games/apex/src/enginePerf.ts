/**
 * enginePerf.ts — High-Performance 60 FPS Browser Engine Suite for Apex Elohim:
 *
 * 1. DynamicResScaler:
 *    Maintains a locked 60 FPS (16.67 ms budget) by scaling WebGL pixelRatio
 *    between 0.85x and 1.5x with hysteresis so GPU fill-rate never bottlenecks
 *    full-screen postprocessing (AO, Bloom, Grading) on high-DPI displays.
 *
 * 2. SpatialCuller & ShadowBudget:
 *    - Frustum + distance-culls non-instanced static groups (furniture, streetscape,
 *      zones, rural/city expansion) using precomputed world bounding spheres.
 *    - Enforces a strict 240 m foreground shadow-caster budget (distant objects
 *      still render and receive shadows, but stop wasting shadow-map vertices).
 *    - Throttles shadowMap updates (every 2nd frame while driving, or when camera/sun
 *      moves > 2 m) to cut shadow-pass GPU cost in half.
 *
 * 3. Time-Sliced Async Streaming Helpers:
 *    - `runWithConcurrency`: bounds simultaneous GLB/texture network fetches.
 *    - `yieldIfOverBudget`: yields to requestAnimationFrame during heavy setup.
 */

import * as THREE from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import {
  classifySiliconProfile,
  detectFireOsDevice,
  detectMetaQuestDevice,
  detectMobileBrowserClient,
  detectPlayStationBrowser,
  detectSmartTvDevice,
  detectXboxBrowser,
  probeMobileRuntimeAsync,
  readInjectedAndroidHardware,
  type MobileFirstProfile,
} from '../../../playkit/platform/mobileStandard';
import { PlaykitNpuRuntime } from '../../../playkit/platform/npuRuntime';

export type PerfTier = 'low' | 'mid' | 'high';

export interface TierConfig {
  tier: PerfTier;
  cityViewDist: number;
  cityShadowDist: number;
  cullViewDist: number;
  cullShadowDist: number;
  shadowStride: number;
  aoEnabled: boolean;
  aoStrength: number;
}

export const TIER_CONFIGS: Record<PerfTier, TierConfig> = {
  high: {
    tier: 'high',
    cityViewDist: 3200,
    cityShadowDist: 190,
    cullViewDist: 2200,
    cullShadowDist: 180,
    shadowStride: 1,
    aoEnabled: true,
    aoStrength: 0.85,
  },
  mid: {
    tier: 'mid',
    cityViewDist: 680,
    cityShadowDist: 105,
    cullViewDist: 540,
    cullShadowDist: 75,
    shadowStride: 2,
    aoEnabled: true,
    aoStrength: 0.72,
  },
  low: {
    tier: 'low',
    cityViewDist: 580,
    cityShadowDist: 80,
    cullViewDist: 450,
    cullShadowDist: 60,
    shadowStride: 2,
    aoEnabled: false,
    aoStrength: 0,
  },
};

/** Compute silicon-tuned Apex culling & shadow config across mobile TBDR, Quest, consoles, Fire TV & TCL/Android TV sets. */
export function tierConfigForProfile(tier: PerfTier, profile?: MobileFirstProfile | null): TierConfig {
  const base = TIER_CONFIGS[tier];
  if (!profile) return base;
  // Ultra-low TV sets (TCL / Android TV / Fire TV Stick / PowerVR): strip shadows & tighten draw radius for locked 24-30 FPS
  if (profile.autoScale?.executionMode === 'local-ultra-low') {
    return {
      tier: 'low',
      cityViewDist: 320,
      cityShadowDist: 0,
      cullViewDist: 260,
      cullShadowDist: 0,
      shadowStride: 4,
      aoEnabled: false,
      aoStrength: 0,
    };
  }
  // Fire TV Cube / Xbox One / PS4 / Quest XR2 Gen 1: lean low-tier culling with tight shadow stride
  if (profile.siliconClass === 'tv-fire-cube' || profile.siliconClass === 'console-xbox-one' || profile.siliconClass === 'console-playstation-4' || profile.siliconClass === 'xr-quest-xr2g1') {
    return {
      tier: 'low',
      cityViewDist: 440,
      cityShadowDist: 56,
      cullViewDist: 360,
      cullShadowDist: 44,
      shadowStride: Math.max(2, profile.gpu.shadowStride),
      aoEnabled: false,
      aoStrength: 0,
    };
  }
  if (!profile.isMobile) return base;
  if (tier === 'mid') {
    const flagship =
      profile.siliconClass === 'mobile-adreno-8xx' ||
      profile.siliconClass === 'mobile-adreno-7xx-flagship' ||
      profile.siliconClass === 'mobile-immortalis-mali-high' ||
      profile.siliconClass === 'mobile-xclipse' ||
      profile.siliconClass === 'mobile-apple';
    return {
      tier: 'mid',
      cityViewDist: flagship ? 600 : 520,
      cityShadowDist: flagship ? 90 : 72,
      cullViewDist: flagship ? 460 : 400,
      cullShadowDist: flagship ? 64 : 54,
      shadowStride: Math.max(profile.gpu.shadowStride, profile.siliconClass === 'mobile-immortalis-mali-high' ? 2 : 1),
      aoEnabled: false,
      aoStrength: 0,
    };
  }
  if (tier === 'low') {
    return {
      tier: 'low',
      cityViewDist: 480,
      cityShadowDist: 64,
      cullViewDist: 380,
      cullShadowDist: 48,
      shadowStride: Math.max(2, profile.gpu.shadowStride),
      aoEnabled: false,
      aoStrength: 0,
    };
  }
  return base;
}

function classifyGpuTierString(rStr: string, isMobile = false): PerfTier | null {
  const s = rStr.trim().toLowerCase();
  if (!s) return null;
  const profile = classifySiliconProfile({
    gpuString: s,
    isMobile,
    hasWebGpu: true,
    androidHw: readInjectedAndroidHardware(),
  });
  return profile.perfTier;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readWebGpuAdapterString(renderer: any): string {
  const info = (renderer?.backend?.device?.adapterInfo ?? renderer?.backend?.adapter?.info) as
    | { description?: string; vendor?: string; architecture?: string; device?: string }
    | undefined;
  if (!info) return '';
  return `${info.description ?? ''} ${info.vendor ?? ''} ${info.architecture ?? ''} ${info.device ?? ''}`.trim();
}

/**
 * Reliable async WebGPU + Android Snapdragon hardware tier probe.
 * Returns the unified `MobileFirstProfile` (CPU/GPU/NPU/Memory/Thermal) plus initialized `PlaykitNpuRuntime`.
 * Defaults safely to `'mid'` when adapter info is unavailable instead of assuming a discrete RTX GPU.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function detectWebGpuTierAsync(renderer: any, tvMode: boolean): Promise<{
  tier: PerfTier;
  gpu: string;
  mobileProfile: MobileFirstProfile;
  npu: PlaykitNpuRuntime;
}> {
  const { profile: mobileProfile, npu } = await probeMobileRuntimeAsync({ renderer, tvMode, initNpu: true });
  try {
    const q = new URLSearchParams(location.search).get('tier') ?? localStorage.getItem('apex.tier');
    if (q === 'low' || q === 'mid' || q === 'high') {
      return { tier: q, gpu: `override:${q} (${mobileProfile.gpu.rawString})`, mobileProfile, npu };
    }
  } catch { /* ignore storage restrictions */ }
  if (tvMode) return { tier: 'low', gpu: 'tv-mode', mobileProfile, npu };

  const tier = mobileProfile.perfTier;
  return {
    tier,
    gpu: mobileProfile.gpu.rawString || `${mobileProfile.label} (default ${tier})`,
    mobileProfile,
    npu,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function detectInitialTier(renderer: THREE.WebGLRenderer | any, tvMode: boolean): PerfTier {
  try {
    const q = new URLSearchParams(location.search).get('tier') ?? localStorage.getItem('apex.tier');
    if (q === 'low' || q === 'mid' || q === 'high') return q;
  } catch { /* ignore storage restrictions */ }
  if (tvMode) return 'low';
  // Dedicated console, Fire TV, Meta Quest, and TCL/Smart TV profiles override generic GPU heuristics immediately
  const xbox = detectXboxBrowser();
  const playStation = detectPlayStationBrowser();
  const fireOs = detectFireOsDevice();
  const quest = detectMetaQuestDevice();
  const smartTv = detectSmartTvDevice();
  if (xbox || playStation || fireOs || quest || smartTv) {
    return classifySiliconProfile({
      xbox,
      playStation,
      fireOs,
      quest,
      smartTv,
      hasWebGpu: Boolean(renderer?.isWebGPURenderer),
    }).perfTier;
  }
  const client = detectMobileBrowserClient();
  const androidHw = readInjectedAndroidHardware();
  if (renderer?.isWebGPURenderer) {
    try {
      const classified = classifyGpuTierString(readWebGpuAdapterString(renderer), client.isMobile);
      if (classified) return classified;
    } catch { /* ignore */ }
    if (androidHw) {
      return classifySiliconProfile({ isMobile: client.isMobile, isAndroidApp: true, hasWebGpu: true, androidHw }).perfTier;
    }
    // Safe default before async adapterInfo probe finishes: never blind-enable RTX-class MRT+SSR+GTAO+Bloom on iGPUs/mobile!
    return 'mid';
  }
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const rStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase();
      const classified = classifyGpuTierString(rStr, client.isMobile);
      if (classified) return classified;
    }
  } catch { /* ignore gl probe failure */ }
  if (client.isMobile) {
    return classifySiliconProfile({
      isMobile: true,
      isAndroidApp: client.isAndroidApp,
      hasWebGpu: false,
      deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      logicalCores: navigator.hardwareConcurrency,
      androidHw,
    }).perfTier;
  }
  return (navigator.hardwareConcurrency || 4) <= 4 ? 'mid' : 'high';
}

export class DynamicResScaler {
  private currentDpr: number;
  private readonly minDpr = 0.85;
  private readonly maxDpr: number;
  private readonly targetMs = 16.67;
  private samples: number[] = [];
  private cooldownFrames = 0;
  enabled = true;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private getComposer: () => EffectComposer | null
  ) {
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.currentDpr = this.maxDpr;
    this.apply(this.currentDpr);
  }

  get pixelRatio(): number {
    return this.currentDpr;
  }

  private apply(dpr: number): void {
    this.currentDpr = Math.max(this.minDpr, Math.min(this.maxDpr, Math.round(dpr * 20) / 20));
    this.renderer.setPixelRatio(this.currentDpr);
    const comp = this.getComposer();
    if (comp) {
      comp.setPixelRatio(this.currentDpr);
      comp.setSize(window.innerWidth, window.innerHeight);
    }
  }

  recordFrame(frameMs: number): void {
    if (!this.enabled || frameMs <= 0 || frameMs > 120) return;
    this.samples.push(frameMs);
    if (this.samples.length > 36) this.samples.shift();

    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }
    if (this.samples.length < 24) return;

    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length * 0.5)];

    if (median > this.targetMs * 1.09 && this.currentDpr > this.minDpr + 0.01) {
      this.apply(this.currentDpr - 0.12);
      this.samples.length = 0;
      this.cooldownFrames = 30;
    } else if (median < this.targetMs * 0.80 && this.currentDpr < this.maxDpr - 0.01) {
      this.apply(this.currentDpr + 0.08);
      this.samples.length = 0;
      this.cooldownFrames = 55;
    }
  }
}

interface CullEntry {
  obj: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  baseCastShadow: boolean;
  maxDist: number;
}

interface ChunkBucket {
  cx: number;
  cz: number;
  list: CullEntry[];
  active: boolean;
}

export class SpatialCuller {
  private entries: CullEntry[] = [];
  private buckets: ChunkBucket[] = [];
  private big: CullEntry[] = [];
  private readonly chunkSize = 420;
  private frustum = new THREE.Frustum();
  private projScreenMatrix = new THREE.Matrix4();
  private tmpSphere = new THREE.Sphere();
  private lastShadowCamPos = new THREE.Vector3(1e9, 1e9, 1e9);
  private shadowFrameToggle = 0;

  /** where each instanced mesh was found last time: indexing runs again whenever a district lands, and measuring 100,000 instances anew held a frame 0.3 s */
  private found = new WeakMap<THREE.Object3D, { version: number; count: number; x: number; z: number; at: THREE.Sphere }>();

  private readonly mine = new WeakSet<THREE.Object3D>();
  /** this culler shows and hides it */
  has(o: THREE.Object3D): boolean { return this.mine.has(o); }

  indexGroups(groups: THREE.Object3D[]): void {
    this.entries.length = 0;
    this.buckets.length = 0;
    this.big.length = 0;
    const map = new Map<string, ChunkBucket>();
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere();

    const m4 = new THREE.Matrix4();
    const instSphere = new THREE.Sphere();
    const isDynamicTree = (node: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = node;
      while (cur) {
        if (cur.userData?.dynamicInstanced) return true;
        cur = cur.parent;
      }
      return false;
    };

    for (const root of groups) {
      root.updateMatrixWorld(true);
      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        const batch = (m as unknown as { isBatchedMesh?: boolean }).isBatchedMesh ? m as unknown as THREE.BatchedMesh : null;
        if (!m.isMesh || !m.geometry || (batch && typeof m.userData?.maxDist !== 'number')) return;      // a batch that says how far it shows is held to it; others look after themselves
        if (m.userData?.noCull) return;                                       // large flat surfaces (a venue's track, a marsh's water) that must stay drawn at any distance
        const isInst = (m as unknown as THREE.InstancedMesh).isInstancedMesh === true;
        if (batch) {
          if (!batch.boundingSphere) batch.computeBoundingSphere();
          sphere.copy(batch.boundingSphere!).applyMatrix4(batch.matrixWorld);      // its geometry is a shelf of shapes, not where they stand
        } else if (isInst) {
          if (isDynamicTree(m)) return;
          const im = m as unknown as THREE.InstancedMesh;
          if (!im.count) return;
          if (!im.geometry.boundingSphere) im.geometry.computeBoundingSphere();
          const baseBs = im.geometry.boundingSphere;
          if (!baseBs) return;
          const e = im.matrixWorld.elements, had = this.found.get(im);
          if (had && had.version === im.instanceMatrix.version && had.count === im.count && had.x === e[12] && had.z === e[14]) sphere.copy(had.at);
          else {
          box.makeEmpty();
          // Sample up to 512 instances evenly to bound static InstancedMeshes in O(1) without blocking boot
          const stride = Math.max(1, Math.floor(im.count / 512));
          for (let i = 0; i < im.count; i += stride) {
            im.getMatrixAt(i, m4);
            m4.premultiply(im.matrixWorld);
            instSphere.copy(baseBs).applyMatrix4(m4);
            box.expandByPoint(instSphere.center);
          }
          if (box.isEmpty()) return;
          box.getBoundingSphere(sphere);
          sphere.radius += baseBs.radius + 4;
          this.found.set(im, { version: im.instanceMatrix.version, count: im.count, x: e[12], z: e[14], at: sphere.clone() });
          }
        } else {
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          const bs = m.geometry.boundingSphere;
          if (!bs) {
            box.setFromObject(m);
            box.getBoundingSphere(sphere);
          } else {
            sphere.copy(bs).applyMatrix4(m.matrixWorld);
          }
        }
        const entry: CullEntry = {
          obj: m,
          center: sphere.center.clone(),
          radius: Math.max(2, sphere.radius),
          baseCastShadow: m.castShadow,
          maxDist: typeof m.userData?.maxDist === 'number' ? m.userData.maxDist : Infinity,
        };
        this.entries.push(entry); this.mine.add(m);
        // an object much bigger than a chunk (a 13 km scenic road, a long bridge) is not bucketed by its centre: from 2.6 km off its centre the whole
        // chunk went dark, so the road vanished under the car. Big objects get the per-object distance + frustum test every frame instead.
        if (entry.radius > this.chunkSize * 2) { this.big.push(entry); return; }
        const cx = Math.floor(entry.center.x / this.chunkSize);
        const cz = Math.floor(entry.center.z / this.chunkSize);
        const key = `${cx},${cz}`;
        let bucket = map.get(key);
        if (!bucket) {
          bucket = { cx, cz, list: [], active: true };
          map.set(key, bucket);
          this.buckets.push(bucket);
        }
        bucket.list.push(entry);
      });
    }
  }

  update(
    camera: THREE.Camera,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    renderer: THREE.WebGLRenderer | any,
    isMapMode: boolean,
    maxViewDist = 2600,
    maxShadowDist = 240,
    shadowStride = 2,
    shadowLight?: THREE.DirectionalLight | null
  ): void {
    // 1. O(1) Spatial-Chunk Frustum + Distance culling with active-chunk state tracking
    if (this.entries.length > 0) {
      this.projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);
      const camPos = camera.position;
      const maxD2 = isMapMode ? 1e12 : maxViewDist * maxViewDist;
      const shadD2 = maxShadowDist * maxShadowDist;

      if (isMapMode) {
        // 60 FPS Map Overview Mode: at 1–5 km map altitude, hide all sub-pixel street/curb/fence/yard/house micro-meshes (<38 m radius)
        // and frustum-cull macro landmarks (bridges, piers, runways, major highways) so draw calls stay lean (<150 draws instead of 5,300!).
        for (let b = 0; b < this.buckets.length; b++) this.buckets[b].active = true;
        for (let i = 0; i < this.entries.length; i++) {
          const e = this.entries[i];
          if (e.radius < 38) {
            e.obj.visible = false;
          } else {
            this.tmpSphere.center.copy(e.center);
            this.tmpSphere.radius = e.radius;
            e.obj.visible = this.frustum.intersectsSphere(this.tmpSphere);
          }
          if (e.baseCastShadow) e.obj.castShadow = false;
        }
      } else {
        for (let i = 0; i < this.big.length; i++) {
          const e = this.big[i], dx = e.center.x - camPos.x, dy = e.center.y - camPos.y, dz = e.center.z - camPos.z;
          const reach = Math.sqrt(maxD2) + e.radius;
          if (dx * dx + dy * dy + dz * dz > reach * reach) { e.obj.visible = false; continue; }
          this.tmpSphere.center.copy(e.center); this.tmpSphere.radius = e.radius;
          const inFrustum = this.frustum.intersectsSphere(this.tmpSphere);
          e.obj.visible = inFrustum;
          // Multi-km region-wide meshes (scenic roads, rail bridges) only cast shadows when close to the player
          if (e.baseCastShadow) e.obj.castShadow = inFrustum && e.radius <= 600 && dx * dx + dz * dz <= (e.radius + maxShadowDist) * (e.radius + maxShadowDist);
        }
        const camCx = Math.floor(camPos.x / this.chunkSize);
        const camCz = Math.floor(camPos.z / this.chunkSize);
        const span = Math.ceil(maxViewDist / this.chunkSize) + 1;

        for (let b = 0; b < this.buckets.length; b++) {
          const bucket = this.buckets[b];
          const farChunk = Math.abs(bucket.cx - camCx) > span || Math.abs(bucket.cz - camCz) > span;
          if (farChunk) {
            if (!bucket.active) continue;
            bucket.active = false;
            const list = bucket.list;
            for (let i = 0; i < list.length; i++) list[i].obj.visible = false;
            continue;
          }
          bucket.active = true;
          const list = bucket.list;
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const dx = e.center.x - camPos.x;
            const dy = e.center.y - camPos.y;
            const dz = e.center.z - camPos.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            const maxR = e.radius;
            const effMaxD = e.maxDist < maxViewDist ? e.maxDist : maxViewDist;
            // by the NEAREST EDGE (centre distance less the radius): the old d^2 > D^2 + r^2 hid a 500-800 m merged cell while its near side was
            // only 116-165 m from a low-tier camera, so whole blocks of scenery popped out in plain view
            const reach = effMaxD + maxR;
            if (d2 > reach * reach) {
              e.obj.visible = false;
              continue;
            }
            this.tmpSphere.center.copy(e.center);
            this.tmpSphere.radius = maxR;
            const inFrustum = this.frustum.intersectsSphere(this.tmpSphere);
            // a caster just off-screen still throws its shadow into the frame: keep it drawn (three's own frustum test keeps it out of the main
            // pass; the shadow pass uses the light's) and casting while it is inside the shadow range
            const shadowReach = Math.sqrt(shadD2) + maxR;
            const inShadowRange = e.baseCastShadow && d2 < shadowReach * shadowReach;
            e.obj.visible = inFrustum || inShadowRange;
            if (e.baseCastShadow) e.obj.castShadow = inShadowRange;
          }
        }
      }
    }

    // 2. Throttled Shadow Map refresh (never re-render shadow maps during 60 FPS Map Overview mode!)
    //    Three.js r184 WebGPURenderer checks `light.shadow.autoUpdate / needsUpdate` (not `renderer.shadowMap`), so update BOTH!
    if (!isMapMode) {
      this.shadowFrameToggle = (this.shadowFrameToggle + 1) % Math.max(1, shadowStride);
      const camMovedSq = this.lastShadowCamPos.distanceToSquared(camera.position);
      if (this.shadowFrameToggle === 0 || (shadowStride <= 2 && camMovedSq > 25.0)) {
        renderer.shadowMap.needsUpdate = true;
        if (shadowLight?.shadow) shadowLight.shadow.needsUpdate = true;
        this.lastShadowCamPos.copy(camera.position);
      }
    }
  }
}

export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  let lastYield = performance.now();

  const next = async (): Promise<void> => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
      const now = performance.now();
      if (now - lastYield > 7) {
        lastYield = now;
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
}

/**
 * The distances a tile's levels start at, given how far its corners are from its centre. Distances are measured to the CENTRE, so a tile must keep its
 * full detail until the camera is well outside its corners: on Quest 3S the tiles are 2,880 m wide (corners 2,036 m out) and went coarse at 1,200 m, so on
 * two stretches of the Ironport lap the coarse ground stood through the road and buried the barriers (up to 1.27 m). `margin` keeps the join out of the near view.
 */
export function terrainLodDistances(wanted: readonly number[], cornerDist: number, margin = 300, hysteresis = 0.1): number[] {
  const out = [...wanted], floor = (cornerDist + margin) / (1 - hysteresis);       // three comes back to the finer level only at distance x (1 - hysteresis)
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], i === 1 ? floor : out[i - 1] + 600);
  return out;
}

/**
 * Terrain with level of detail: the height grid is cut into tiles of `tileVerts` cells; each tile keeps ONE vertex buffer (plus a skirt ring) and gets
 * one index buffer per level (every vertex, every 2nd, 4th, 8th), chosen by THREE.LOD from the camera distance. A skirt hangs `skirt` metres below every
 * tile edge, so where two neighbours sit at different levels the T-junction gaps show the skirt (terrain-coloured) instead of the sky. Distant terrain
 * drops to 1/16 and 1/64 of the triangles. The vertices near the camera are the full grid, so the surface under the car is unchanged.
 */
export function populateTerrainLOD(
  target: THREE.Group, material: THREE.Material, nx: number, ny: number, pos: Float32Array, uv: Float32Array, nor: Float32Array,
  tileVerts = 144, lodDist: number[] = [0, 1700, 3200, 5800], skirt = 16,
): void {
  for (const lod of target.children) for (const lvl of (lod as THREE.LOD).levels ?? []) (lvl.object as THREE.Mesh).geometry?.dispose();
  target.clear();
  const topology = new Map<string, THREE.BufferAttribute>();
  const steps = [1, 2, 4, 8].slice(0, lodDist.length);
  const tilesX = Math.ceil((nx - 1) / tileVerts), tilesY = Math.ceil((ny - 1) / tileVerts);
  for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
    const x0 = tx * tileVerts, x1 = Math.min(nx - 1, x0 + tileVerts), y0 = ty * tileVerts, y1 = Math.min(ny - 1, y0 + tileVerts);
    const tw = x1 - x0 + 1, th = y1 - y0 + 1;
    // the perimeter, as a closed loop of (i, j)
    const ring: number[][] = [];
    for (let i = 0; i < tw; i++) ring.push([i, 0]);
    for (let j = 1; j < th; j++) ring.push([tw - 1, j]);
    for (let i = tw - 2; i >= 0; i--) ring.push([i, th - 1]);
    for (let j = th - 2; j >= 1; j--) ring.push([0, j]);
    const vCount = tw * th + ring.length;
    const tPos = new Float32Array(vCount * 3), tNor = new Float32Array(vCount * 3), tUv = new Float32Array(vCount * 2);
    // tile centre (including median elevation cy): keeps high mountain tiles (Escarpment Crest at y ~ 350 m) at full LOD 0 whenever the car is anywhere on or near them!
    const cs = ((y0 + (th >> 1)) * nx + x0 + (tw >> 1)) * 3, cx = pos[cs], cy = pos[cs + 1], cz = pos[cs + 2];
    const put = (dst: number, src: number, drop: number): void => {
      const s3 = src * 3, d3 = dst * 3, s2 = src * 2, d2 = dst * 2;
      tPos[d3] = pos[s3] - cx; tPos[d3 + 1] = pos[s3 + 1] - cy - drop; tPos[d3 + 2] = pos[s3 + 2] - cz;
      tNor[d3] = nor[s3]; tNor[d3 + 1] = nor[s3 + 1]; tNor[d3 + 2] = nor[s3 + 2]; tUv[d2] = uv[s2]; tUv[d2 + 1] = uv[s2 + 1];
    };
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) put(j * tw + i, (y0 + j) * nx + x0 + i, 0);
    const skirtOf = new Map<number, number>();
    ring.forEach(([i, j], r) => { const dst = tw * th + r; put(dst, (y0 + j) * nx + x0 + i, skirt); skirtOf.set(j * tw + i, dst); });
    const aPos = new THREE.BufferAttribute(tPos, 3), aNor = new THREE.BufferAttribute(tNor, 3), aUv = new THREE.BufferAttribute(tUv, 2);
    const lod = new THREE.LOD(); lod.position.set(cx, cy, cz); lod.updateMatrix(); lod.matrixAutoUpdate = false;
    const dist = terrainLodDistances(lodDist, Math.hypot(pos[(y0 * nx + x1) * 3] - pos[(y0 * nx + x0) * 3], pos[(y1 * nx + x0) * 3 + 2] - pos[(y0 * nx + x0) * 3 + 2]) / 2);
    // Topology only depends on tile dimensions and stride. All levels share the same vertices.
    let bounds: THREE.Box3 | undefined, sphere: THREE.Sphere | undefined;
    steps.forEach((s, li) => {
      const key = tw + ':' + th + ':' + s;
      let index = topology.get(key);
      if (!index) {
        const is: number[] = []; for (let i = 0; i < tw - 1; i += s) is.push(i); is.push(tw - 1);
        const js: number[] = []; for (let j = 0; j < th - 1; j += s) js.push(j); js.push(th - 1);
        const idx: number[] = [];
        for (let b = 0; b < js.length - 1; b++) for (let a = 0; a < is.length - 1; a++) {
          const p = js[b] * tw + is[a], q = js[b] * tw + is[a + 1], r = js[b + 1] * tw + is[a], t = js[b + 1] * tw + is[a + 1];
          idx.push(p, r, q, q, r, t);
        }
        // skirts along the four edges at this level's spacing (both windings: they are seen from either side)
        const edge = (pts: number[]): void => {
          for (let k = 0; k < pts.length - 1; k++) {
            const p = pts[k], q = pts[k + 1], sp = skirtOf.get(p)!, sq = skirtOf.get(q)!;
            idx.push(p, sp, q, q, sp, sq, p, q, sp, q, sq, sp);
          }
        };
        edge(is.map((i) => i)); edge(is.map((i) => (th - 1) * tw + i)); edge(js.map((j) => j * tw)); edge(js.map((j) => j * tw + tw - 1));
        index = vCount <= 65535 ? new THREE.Uint16BufferAttribute(idx, 1) : new THREE.Uint32BufferAttribute(idx, 1);
        topology.set(key, index);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', aPos); geo.setAttribute('normal', aNor); geo.setAttribute('uv', aUv);
      geo.setIndex(index);
      if (bounds && sphere) {
        geo.boundingBox = bounds.clone();
        geo.boundingSphere = sphere.clone();
      } else {
        geo.computeBoundingBox(); geo.computeBoundingSphere();
        bounds = geo.boundingBox!;
        sphere = geo.boundingSphere!;
      }
      const mesh = new THREE.Mesh(geo, material); mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false;
      lod.addLevel(mesh, dist[li], 0.1);
    });
    target.add(lod);
  }
}

/** Split the full-map height grid into frustum-culled tiles sharing exact border vertices/normals. */
export function populateTiledTerrain(
  target: THREE.Group,
  material: THREE.Material,
  nx: number,
  ny: number,
  pos: Float32Array,
  uv: Float32Array,
  nor: Float32Array,
  tilesX = 8,
  tilesY = 6
): void {
  for (let i = 0; i < target.children.length; i++) {
    const ch = target.children[i] as THREE.Mesh;
    ch.geometry?.dispose();
  }
  target.clear();

  for (let ty = 0; ty < tilesY; ty++) {
    const y0 = Math.floor((ty * (ny - 1)) / tilesY);
    const y1 = Math.floor(((ty + 1) * (ny - 1)) / tilesY);
    const th = y1 - y0 + 1;
    for (let tx = 0; tx < tilesX; tx++) {
      const x0 = Math.floor((tx * (nx - 1)) / tilesX);
      const x1 = Math.floor(((tx + 1) * (nx - 1)) / tilesX);
      const tw = x1 - x0 + 1;
      const vCount = tw * th;

      const tPos = new Float32Array(vCount * 3);
      const tNor = new Float32Array(vCount * 3);
      const tUv = new Float32Array(vCount * 2);
      for (let j = 0; j < th; j++) {
        const sy = y0 + j;
        for (let i = 0; i < tw; i++) {
          const sx = x0 + i;
          const src = sy * nx + sx;
          const dst = j * tw + i;
          const s3 = src * 3, d3 = dst * 3;
          tPos[d3] = pos[s3]; tPos[d3 + 1] = pos[s3 + 1]; tPos[d3 + 2] = pos[s3 + 2];
          tNor[d3] = nor[s3]; tNor[d3 + 1] = nor[s3 + 1]; tNor[d3 + 2] = nor[s3 + 2];
          const s2 = src * 2, d2 = dst * 2;
          tUv[d2] = uv[s2]; tUv[d2 + 1] = uv[s2 + 1];
        }
      }

      const cells = (tw - 1) * (th - 1);
      const tIdx = vCount <= 65535 ? new Uint16Array(cells * 6) : new Uint32Array(cells * 6);
      let k = 0;
      for (let j = 0; j < th - 1; j++) {
        for (let i = 0; i < tw - 1; i++) {
          const a = j * tw + i, b = a + 1, c = a + tw, d = c + 1;
          tIdx[k++] = a; tIdx[k++] = c; tIdx[k++] = b;
          tIdx[k++] = b; tIdx[k++] = c; tIdx[k++] = d;
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(tNor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(tUv, 2));
      geo.setIndex(new THREE.BufferAttribute(tIdx, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.matrixAutoUpdate = false;
      target.add(mesh);
    }
  }
}
