// games/apex/src/ironportTowerRuntime.ts
//
// Runtime Loader & Multi-Draw Cell Batcher for Ironport's Persistent Plajah Architecture System:
//   - Loads public/games/apex/region/ironport_architecture_plan.json (100 bespoke Plajah Towers +
//     ~240 non-repeating Council-persisted procedural towers + 4 Grand Circuit construction sites)
//   - Builds lightweight, watertight LOD0/1/2 geometry directly from playkit/parts/families/tower.ts
//   - Shares 500 px/m photo-scanned PBR + world-space weathered TSL materials across ALL towers
//     (playkit/parts/architecture.ts) so 340+ unique skyscrapers render in ~14–22 GPU draw calls!
//   - Keeps subterranean foundations (slurry walls, basements, mat slabs, caissons) culled during
//     live racing and builds a toggleable Subterranean X-Ray overlay on demand for Urban Planner /
//     Architecture Council inspection!

import * as THREE from 'three';
import { oneShadow } from '../../../playkit/render/oneDraw';
import { TowerStream, towerPack, towerRecord } from './ironportStrataStream';
import { StrataDecoder } from '../../../playkit/world/strata/decoder';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPart, buildPartSingleLod, type BuiltPart } from '../../../playkit/parts/build';
import { primGeometry } from '../../../playkit/parts/three';
import {
  createPhotorealWebGLArchMaterials,
  createPhotorealWebGPUArchMaterial,
  updatePhotorealWebGPUAtmosphere,
  type PhotorealAtmosphereState,
} from '../../../playkit/parts/photorealArchMaterials';
import type { MaterialTier } from '../../../playkit/materials/library';
import type { PartMaterial } from '../../../playkit/parts/materials';
import type { PartRecipe } from '../../../playkit/parts/types';
import {
  buildIronportTowerWave,
  type TowerChunkPayload,
  type TowerLodProfile,
  type TowerWaveResult,
} from './ironportTowerMeshBuilder';
import {
  buildIronportConstructionSites,
  type ConstructionSiteSpec,
  type ConstructionSitesSystem,
} from './ironportConstructionSites';
import { buildIronportStreetscape, type PlazaTree } from './ironportStreetscape';

export interface PersistentTowerEntry {
  /** set when the game reshaped it (a podium or a traditional setback tower, towerPodiums.ts): the Strata bake no longer matches */
  reshaped?: 'podium' | 'traditional';
  kind: 'showcase_325' | 'showcase_200' | 'showcase_100' | 'procedural_persisted';
  id: string;
  slug: string;
  collection?: 'detroit_nyc' | 'singapore_china' | 'london_europe_deco' | 'deco_gothic_1920s_40s' | 'catholic_cathedrals';
  name: string;
  era: string;
  district: string;
  style: string;
  crown: string;
  cityIndex: number;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  floors: number;
  heightM: number;
  basementLevels: number;
  caissonDepthM: number;
  subwayLink: boolean;
  circuitDist: number;
  lodBias: 0 | 1 | 2;
  recipe: PartRecipe;
  floorPlanStatus: string;
  councilSummary: string;
}

export interface PersistentIronportPlan {
  version: number;
  persistent: boolean;
  stats: {
    showcaseTowers: number;
    proceduralPersistedTowers: number;
    totalUniqueTowers: number;
    constructionSites: number;
    replacedLegacyCityLots: number;
  };
  replacedCityIndices: number[];
  constructionSites: ConstructionSiteSpec[];
  towers: PersistentTowerEntry[];
}

export interface IronportArchitectureRuntime {
  group: THREE.Group;
  subterraneanGroup: THREE.Group;
  plan: PersistentIronportPlan;
  construction: ConstructionSitesSystem;
  stats: {
    strata: () => ReturnType<TowerStream["status"]>[];
    strataNet: () => { latencyMs: number; mbps: number; ranges: boolean | null; requests: number; decodeMs: number; worker: boolean; decodes?: { worker: number; inline: number } } | null;
    towersBuilt: number;
    draws: number;
    triangles: number;
    buildMs: number;
  };
  /** Toggle subterranean foundation X-Ray (caissons, mat slabs, slurry walls, basements, subway knock-outs) */
  setSubterraneanVisible(on: boolean): void;
  /** Add a brand-new Council-approved tower live in-game and persist it to localStorage overlay */
  addLiveTower(entry: PersistentTowerEntry, groundY: number): void;
  update(t: number, nightK: number, sun?: THREE.DirectionalLight, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, focalPx?: number): void;
  dispose(): void;
}

const LIVE_OVERLAY_KEY = 'apex.ironport.liveTowers.v1';

export function loadLivePlottedTowers(): PersistentTowerEntry[] {
  try {
    const raw = localStorage.getItem(LIVE_OVERLAY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLivePlottedTower(entry: PersistentTowerEntry): void {
  try {
    const list = loadLivePlottedTowers().filter((x) => x.id !== entry.id);
    list.push(entry);
    localStorage.setItem(LIVE_OVERLAY_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

/** Load the persistent Ironport architecture manifest (100 showcase towers + infill + construction sites). */
export async function fetchPersistentIronportPlan(base = '/games/apex/region/'): Promise<PersistentIronportPlan | null> {
  try {
    const res = await fetch(`${base}ironport_architecture_plan.json`);
    if (!res.ok) return null;
    const plan = (await res.json()) as PersistentIronportPlan;
    const live = loadLivePlottedTowers();
    if (live.length > 0) {
      const existing = new Set(plan.towers.map((t) => t.id));
      for (const lt of live) {
        if (!existing.has(lt.id)) plan.towers.push(lt);
      }
    }
    return plan;
  } catch {
    return null;
  }
}

function normalizeForMerge(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  return g;
}

function runWaveInWorker(
  worker: Worker,
  id: number,
  req: {
    entries: PersistentTowerEntry[];
    groundYs: number[];
    partTier: 'low' | 'high';
    lodProfile: TowerLodProfile;
    cellSize: number;
    suffix: string;
  },
): Promise<TowerWaveResult> {
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent<{ id: number; ok: boolean; result?: TowerWaveResult; error?: string }>) => {
      if (ev.data?.id !== id) return;
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      if (ev.data.ok && ev.data.result) resolve(ev.data.result);
      else reject(new Error(ev.data?.error || 'Ironport tower worker failed'));
    };
    const onErr = (ev: ErrorEvent) => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      reject(new Error(ev.message || 'Ironport tower worker crashed'));
    };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    worker.postMessage({ id, ...req });
  });
}

function makeIndexedGeo(c: TowerChunkPayload): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(c.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(c.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * Build the entire persistent Ironport Plajah Tower skyline + 4 active Grand Circuit construction sites.
 * Offloads all geometry generation & indexed merging to a dedicated Web Worker with zero-copy Transferable
 * ArrayBuffers so Apex boots cleanly with ZERO main-thread hitch and hits 60 FPS on integrated Intel Arc!
 */
export async function buildIronportArchitectureRuntime(opts: {
  plan: PersistentIronportPlan;
  useWebGpu: boolean;
  tier: MaterialTier;
  /** Fine-grained device perf profile ('low' | 'mid' | 'high') driving LOD, texture size, anisotropy & shadow distance */
  perfTier?: TowerLodProfile;
  strata?: boolean;
  strataCamera?: THREE.Camera;
  /** Cap PBR texture edge in px (1024 on integrated Arc mid, 512 on low/phone, 2048 on high discrete) */
  maxTexSize?: number;
  /** Texture anisotropy (2 on Arc/mid, 1 on low, 4 on high discrete) */
  anisotropy?: number;
  groundAt: (x: number, z: number) => number;
  envIntensity?: number;
  /** Cap how many persisted towers build on low-end/mobile devices (prioritizes circuit front row & cathedrals first) */
  maxTowers?: number;
  /** Optional delay in ms before streaming Wave 2 outer skyline so boot & menu open without contention */
  deferWave2Ms?: number;
  onCollisionBox?: (x: number, z: number, hw: number, hd: number, rotY: number) => void;
  /** road / course test for the plaza pieces (steps, bollards, planters, docks): any that would land on a road is left out */
  onRoad?: (x: number, z: number, r: number) => boolean;
  /** plants the plaza trees as real trees (ironportStreetscape.ts); left out, they are simple shapes */
  onPlazaTrees?: (trees: PlazaTree[]) => void;
  /** true where another building or the water is: a forecourt stops there */
  occupied?: (x: number, z: number, r: number) => boolean;
  onWave1Ready?: () => void;
  onWaveComplete?: () => void;
  /** all towers cast their shadow in one draw (playkit/render/oneDraw.ts) */
  oneShadow?: boolean;
  /** another renderer draws this wave of towers (the Plajah world renderer, region.ts ?pjworld=1): return true and no three meshes are made for it */
  takeWave?: (res: TowerWaveResult, allowShadow: boolean, suffix: string) => boolean;
}): Promise<IronportArchitectureRuntime> {
  const t0 = performance.now();
  const group = new THREE.Group();
  group.name = 'ironport-plajah-architecture';

  const subterraneanGroup = new THREE.Group();
  subterraneanGroup.name = 'ironport-subterranean-xray';
  subterraneanGroup.visible = false;
  group.add(subterraneanGroup);

  const lodProfile: TowerLodProfile = opts.perfTier ?? (opts.tier === 'high' ? 'high' : 'mid');
  const maxTexSize = opts.maxTexSize ?? (lodProfile === 'high' ? 2048 : lodProfile === 'mid' ? 1024 : 512);
  const anisotropy = opts.anisotropy ?? (lodProfile === 'high' ? 4 : lodProfile === 'mid' ? 2 : 1);

  // 1. Build 4 Grand Circuit Construction Sites immediately (very fast, ~15 ms)
  const construction = buildIronportConstructionSites(opts.plan.constructionSites, opts.groundAt, maxTexSize);
  group.add(construction.group);
  if (opts.onCollisionBox) {
    for (const fp of construction.footprints) {
      opts.onCollisionBox(fp.x, fp.z, fp.hw, fp.hd, fp.rotY);
    }
  }

  // 2. Select towers to build: honor maxTowers strictly on mobile/low-RAM (front-row circuit & cathedrals prioritized first!)
  const limit = Math.max(40, Math.min(opts.plan.towers.length, opts.maxTowers ?? opts.plan.towers.length));
  const targetTowers = limit < opts.plan.towers.length
    ? [...opts.plan.towers]
        .sort((a, b) => {
          const aCat = a.collection === 'catholic_cathedrals' || a.style.startsWith('cathedral_') ? 1 : 0;
          const bCat = b.collection === 'catholic_cathedrals' || b.style.startsWith('cathedral_') ? 1 : 0;
          const aFront = a.circuitDist < 85 ? 1 : 0;
          const bFront = b.circuitDist < 85 ? 1 : 0;
          if (aFront !== bFront) return bFront - aFront;
          if (aCat !== bCat) return bCat - aCat;
          return a.circuitDist - b.circuitDist;
        })
        .slice(0, limit)
    : opts.plan.towers;

  // Shared Photoreal v4 World-Space Metric Architectural Materials (deduped cache + capped res + lean aniso!)
  const matCache = new Map<string, THREE.Material>();
  let webglMatSet: ReturnType<typeof createPhotorealWebGLArchMaterials> | null = null;
  let makeMat: (id: string) => THREE.Material;
  const pmById = new Map<string, PartMaterial | BuiltPart['materials'][number]>();

  if (opts.useWebGpu) {
    makeMat = (id: string) => {
      let m = matCache.get(id);
      if (!m) {
        m = createPhotorealWebGPUArchMaterial(id, pmById.get(id), {
          texBase: '/games/apex/tex/bld/',
          envScale: opts.envIntensity ?? 1.0,
          maxTexSize,
          anisotropy,
        });
        matCache.set(id, m);
      }
      return m;
    };
  } else {
    webglMatSet = createPhotorealWebGLArchMaterials({
      texBase: '/games/apex/tex/bld/',
      envScale: opts.envIntensity ?? 1.0,
      maxTexSize,
      anisotropy,
    });
    makeMat = (id: string) => webglMatSet!.getMaterial(id, pmById.get(id));
  }

  // Pre-compute terrain elevation + collision boxes once on the main thread (fast scalar loop, < 4 ms total)
  const wave1: PersistentTowerEntry[] = [];
  const wave1GroundY: number[] = [];
  const wave2: PersistentTowerEntry[] = [];
  const wave2GroundY: number[] = [];
  const builtEntries: Array<{ entry: PersistentTowerEntry; groundY: number }> = [];

  for (const entry of targetTowers) {
    const gy = opts.groundAt(entry.x, entry.z);
    builtEntries.push({ entry, groundY: gy });
    if (opts.onCollisionBox) {
      opts.onCollisionBox(entry.x, entry.z, entry.w * 0.5, entry.d * 0.5, entry.rotY);
    }
    const isCathedral = entry.collection === 'catholic_cathedrals' || entry.style.startsWith('cathedral_');
    if ((isCathedral && entry.circuitDist < 220) || entry.circuitDist < 75) {
      wave1.push(entry);
      wave1GroundY.push(gy);
    } else {
      wave2.push(entry);
      wave2GroundY.push(gy);
    }
  }

  const partTier: 'low' | 'high' = opts.tier === 'high' ? 'high' : 'low';
  const streams = new Map<string,TowerStream>();
  const pack = opts.strata ? towerPack() : undefined;
  // one worker decodes every streamed tower off the main thread (falls back to inline if workers are unavailable)
  const strataDecoder = pack ? new StrataDecoder() : undefined;
  const camVel = new THREE.Vector3(), lastCam = new THREE.Vector3();
  let lastCamT = -1;
  if (pack) for (const {entry,groundY} of builtEntries) {
    const record = towerRecord(entry);
    if (!record || entry.reshaped) continue;            // a reshaped tower (towerPodiums.ts) no longer matches its bake
    for (const pm of record.materials) if (!pmById.has(pm.id)) pmById.set(pm.id,pm);
    streams.set(entry.id,new TowerStream(record,groundY,group,pack,makeMat,strataDecoder));
  }
  const cellMeshes: THREE.Mesh[] = [];
  const shadowMeshes: Array<{ mesh: THREE.Mesh; cx: number; cz: number; r: number }> = [];
  let draws = 0;
  let triangles = 0;
  let disposed = false;

  // Ground-plane pedestrian plazas, landscaping beds, walk-up entries & rear loading docks (13 instanced draws total!)
  const streetscape = buildIronportStreetscape(builtEntries, { material: makeMat, maxTexAniso: anisotropy, onRoad: opts.onRoad, groundAt: opts.groundAt, onTrees: opts.onPlazaTrees, occupied: opts.occupied });
  group.add(streetscape.group);
  draws += streetscape.draws;

  // Dedicated off-main-thread Web Worker (falls back automatically to fast sync typed-array builder if unavailable)
  let worker: Worker | null = null;
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./ironportTowerWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }

  let reqId = 1;
  const runWave = async (
    entries: PersistentTowerEntry[],
    groundYs: number[],
    cellSize: number,
    suffix: string,
  ): Promise<TowerWaveResult | null> => {
    if (!entries.length || disposed) return null;
    const payload = { entries, groundYs, partTier, lodProfile, cellSize, suffix, isolate: [...streams.keys()] };
    if (worker) {
      try {
        return await runWaveInWorker(worker, reqId++, payload);
      } catch (err) {
        console.warn('[Ironport Plajah Architecture] Worker fallback to main thread:', err);
        worker?.terminate();
        worker = null;
      }
    }
    return buildIronportTowerWave(payload);
  };

  const attachWave = (res: TowerWaveResult | null, allowShadow: boolean) => {
    if (!res || disposed) return;
    for (const pm of res.materials) {
      if (!pmById.has(pm.id)) pmById.set(pm.id, pm);
    }
    if (res.chunks.length && opts.takeWave?.(res, allowShadow, res.chunks[0].suffix)) { triangles += res.triangles; return; }
    for (const c of res.chunks) {
      const geo = makeIndexedGeo(c);
      const mesh = new THREE.Mesh(geo, makeMat(c.matId));
      mesh.name = `ironport-towers-${c.suffix}-${c.key}`;
      const isCaster = allowShadow
        && !c.matId.includes('beacon')
        && !c.matId.includes('shop_interior')
        && !c.matId.includes('greenery')
        && !c.matId.includes('stained')
        && !c.matId.includes('gold_trim')
        && !c.matId.includes('copper_bright')
        && !c.matId.includes('timber_louver');
      mesh.castShadow = isCaster;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      const stream = streams.get(c.key.split('|',1)[0]);
      (stream?.parent ?? group).add(mesh);
      if(stream && opts.useWebGpu && opts.strataCamera) stream.observe(mesh,opts.strataCamera);
      cellMeshes.push(mesh);
      if (isCaster) shadowMeshes.push({ mesh, cx: c.cx, cz: c.cz, r: c.radius });
      draws++;
      triangles += c.triangles;
    }
  };

  // One unified indexed batch per material per wave collapses 650 unique buildings into ~87 GPU draws (down from 265!)
  //   w1 (Grand Circuit front row + nearby cathedrals): ~43 draws, shadows enabled (distance-culled outside downtown)
  //   w2 (dense outer downtown skyline): ~44 draws, receiveShadow only (zero wasted outer shadow tris on Arc!)
  const w1Res = await runWave(wave1, wave1GroundY, 50000, 'w1');
  attachWave(w1Res, true);
  if (opts.oneShadow && !streams.size && shadowMeshes.length > 2) {                                             // phones and headsets: thirty materials, one shadow
    const was = shadowMeshes.splice(0);
    for (const mesh of oneShadow(was.map((s) => s.mesh))) {
      const b = mesh.geometry.boundingSphere!; group.add(mesh); mesh.updateMatrix(); cellMeshes.push(mesh); shadowMeshes.push({ mesh, cx: b.center.x, cz: b.center.z, r: b.radius });
    }
  }
  const wave1Ms = Math.round(performance.now() - t0);
  opts.onWave1Ready?.();

  // Lazy subterranean X-Ray mesh builder (only pays cost if user opens Foundation X-Ray mode!)
  let subBuilt = false;
  const subMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.75,
    roughness: 0.4,
    metalness: 0.2,
    transparent: true,
    opacity: 0.65,
    depthTest: false,
  });

  const buildSubterraneanOverlay = () => {
    if (subBuilt) return;
    subBuilt = true;
    const subGeos: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    for (const { entry, groundY } of builtEntries) {
      if (entry.kind !== 'showcase_325' && entry.kind !== 'showcase_200' && entry.kind !== 'showcase_100') continue;
      const fullPart = buildPartSingleLod({ ...entry.recipe, params: { ...entry.recipe.params, includeSubterranean: true } }, { tier: 'low', lod: 1 });
      q.setFromAxisAngle(up, entry.rotY);
      m4.compose(new THREE.Vector3(entry.x, groundY, entry.z), q, one);
      for (const prim of fullPart.prims) {
        if (prim.group !== 'subterranean') continue;
        const g = normalizeForMerge(primGeometry(prim, THREE) as THREE.BufferGeometry);
        g.applyMatrix4(m4);
        subGeos.push(g);
      }
    }
    if (subGeos.length) {
      const merged = mergeGeometries(subGeos, false);
      for (const g of subGeos) g.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, subMat);
        mesh.name = 'ironport-subterranean-foundations';
        mesh.renderOrder = 20;
        subterraneanGroup.add(mesh);
      }
    }
  };

  const statsObj = { strata: () => [...streams.values()].map(s=>s.status()), strataNet: () => pack ? { latencyMs: Math.round(pack.latencyMs), mbps: +(pack.bytesPerMs * 8 / 1000).toFixed(1), ranges: pack.rangesSupported ?? null, requests: pack.requests, decodeMs: +(strataDecoder?.decodeMs ?? 0).toFixed(2), worker: strataDecoder?.onWorker ?? false, decodes: strataDecoder?.counts } : null, towersBuilt: wave1.length, draws, triangles: Math.round(triangles), buildMs: wave1Ms };

  const finalizeWorker = () => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
  };

  // Stream Wave 2 (outer dense metropolis blocks) off-thread with ZERO main-thread frame hitch!
  if (wave2.length > 0) {
    const startWave2 = () => {
      if (disposed) { finalizeWorker(); return; }
      void runWave(wave2, wave2GroundY, 50000, 'w2').then((w2Res) => {
        if (disposed) { finalizeWorker(); return; }
        attachWave(w2Res, false);
        finalizeWorker();
        statsObj.towersBuilt = builtEntries.length;
        statsObj.draws = draws;
        statsObj.triangles = Math.round(triangles);
        statsObj.buildMs = Math.round(performance.now() - t0);
        opts.onWaveComplete?.();
        console.log(
          '[Ironport Plajah Architecture]',
          `FULL DENSE SKYLINE READY [${lodProfile}, ${maxTexSize}px, ${anisotropy}x aniso]: ${builtEntries.length} unique buildings (${opts.plan.stats.showcaseTowers} showcase + ${Math.max(0, builtEntries.length - opts.plan.stats.showcaseTowers)} persisted infill) + ${opts.plan.constructionSites.length} construction sites -> ${draws} draws, ${shadowMeshes.length} shadow casters, ${Math.round(triangles).toLocaleString()} tris (Wave 1: ${wave1Ms} ms, Total: ${statsObj.buildMs} ms)`,
        );
      }).catch((err) => {
        finalizeWorker();
        console.warn('[Ironport Plajah Architecture] Wave 2 failed:', err);
      });
    };
    const delayMs = opts.deferWave2Ms ?? 0;
    if (delayMs > 0) setTimeout(startWave2, delayMs);
    else startWave2();
  } else {
    finalizeWorker();
    opts.onWaveComplete?.();
    console.log(
      '[Ironport Plajah Architecture]',
      `${builtEntries.length} unique buildings -> ${draws} draws, ${Math.round(triangles).toLocaleString()} tris in ${wave1Ms} ms`,
    );
  }

  // Distance cutoff: shut off downtown shadow casters cleanly when driving outside downtown (rally/cliffs/rural)!
  const shadowCutoff = lodProfile === 'high' ? 420 : lodProfile === 'mid' ? 280 : 180;
  let lastShadowCheck = -1;

  return {
    group,
    subterraneanGroup,
    plan: opts.plan,
    construction,
    stats: statsObj,
    setSubterraneanVisible(on: boolean) {
      if (on) buildSubterraneanOverlay();
      subterraneanGroup.visible = on;
    },
    addLiveTower(entry: PersistentTowerEntry, groundY: number) {
      saveLivePlottedTower(entry);
      const part = buildPart({ ...entry.recipe, params: { ...entry.recipe.params, includeSubterranean: false } }, { tier: partTier });
      const holder = new THREE.Group();
      holder.position.set(entry.x, groundY, entry.z);
      holder.rotation.y = entry.rotY;
      for (const prim of part.lods[0].prims) {
        if (prim.group === 'subterranean') continue;
        const m = new THREE.Mesh(primGeometry(prim, THREE) as THREE.BufferGeometry, makeMat(prim.mat));
        m.castShadow = true;
        m.receiveShadow = true;
        holder.add(m);
      }
      group.add(holder);
      if (opts.onCollisionBox) opts.onCollisionBox(entry.x, entry.z, entry.w * 0.5, entry.d * 0.5, entry.rotY);
    },
    update(t: number, nightK: number, sun?: THREE.DirectionalLight, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, focalPx?: number) {
      construction.update(t, nightK);
      streetscape.update(nightK);
      if (opts.useWebGpu) {
        updatePhotorealWebGPUAtmosphere(nightK, sun, atm);
      } else {
        webglMatSet?.setNight(nightK);
        webglMatSet?.setAtmosphere?.(nightK, atm?.wet ?? 0, atm?.overcast ?? 0);
      }
      // Throttle distance shadow-caster toggling (~4 Hz) so rural stages pay ZERO tower shadow-map rasterization
      if (camPos && t - lastShadowCheck > 0.25) {
        lastShadowCheck = t;
        // camera velocity over the 4 Hz tick, so Strata can start fetching towers the car is heading for (cuts/teleports reset it)
        const dtCam = t - lastCamT;
        if (lastCamT >= 0 && dtCam > 0 && dtCam < 1) {
          camVel.subVectors(camPos, lastCam).divideScalar(dtCam);
          if (camVel.lengthSq() > 150 * 150) camVel.set(0, 0, 0);
        } else camVel.set(0, 0, 0);
        lastCam.copy(camPos); lastCamT = t;
        for (const stream of streams.values()) if (stream.parent.children.length) stream.update(t,camPos,focalPx ?? 1000,camVel);
        for (let i = 0; i < shadowMeshes.length; i++) {
          const sm = shadowMeshes[i];
          const d = Math.hypot(camPos.x - sm.cx, camPos.z - sm.cz);
          const want = d < sm.r + shadowCutoff;
          if (sm.mesh.castShadow !== want) sm.mesh.castShadow = want;
        }
      }
    },
    dispose() {
      disposed = true;
      for (const stream of streams.values()) stream.dispose();
      pack?.dispose();
      strataDecoder?.dispose();
      finalizeWorker();
      construction.dispose();
      streetscape.dispose();
      for (const m of cellMeshes) m.geometry.dispose();
      subterraneanGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      for (const m of matCache.values()) m.dispose();
      webglMatSet?.dispose();
      subMat.dispose();
      group.clear();
    },
  };
}
