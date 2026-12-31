// games/apex/src/industrialArchRuntime.ts
//
// Runtime Loader & Multi-Draw Indexed Batcher for Apex's 200 Industrial, Warehouse, Logistics, Port & Rail buildings
// around Ironworks Industrial Circuit (`ind`) and Harbor District Street Circuit (`harb`).
// Shares `playkit/parts/photorealArchMaterials.ts` (zero duplicate GPU pipelines for existing stone/brick/steel/concrete!)
// and adds grounded weathered concrete yard aprons, yellow dock bollards, perimeter chain-link/curb plinths,
// and industrial floodlight masts in only ~4 extra instanced draw calls.

import * as THREE from 'three';
import {
  createPhotorealWebGLArchMaterials,
  createPhotorealWebGPUArchMaterial,
  type PhotorealAtmosphereState,
} from '../../../playkit/parts/photorealArchMaterials';
import type { MaterialTier } from '../../../playkit/materials/library';
import type { PartMaterial } from '../../../playkit/parts/materials';
import {
  buildIndustrialBatch,
  type IndustrialBuildResult,
  type IndustrialChunkPayload,
  type IndustrialLodProfile,
  type PersistentIndustrialEntry,
  type PersistentIndustrialPlan,
} from './industrialArchMeshBuilder';

export type { PersistentIndustrialEntry, PersistentIndustrialPlan };

export interface IndustrialArchitectureRuntime {
  group: THREE.Group;
  plan: PersistentIndustrialPlan;
  stats: {
    buildingsBuilt: number;
    draws: number;
    triangles: number;
    buildMs: number;
  };
  update(t: number, nightK: number, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, overview?: boolean): void;
  dispose(): void;
}

export async function fetchPersistentIndustrialPlan(base = '/games/apex/region/'): Promise<PersistentIndustrialPlan | null> {
  try {
    const res = await fetch(`${base}industrial_architecture_plan.json`);
    if (!res.ok) return null;
    return (await res.json()) as PersistentIndustrialPlan;
  } catch {
    return null;
  }
}

function makeIndexedGeo(c: IndustrialChunkPayload): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(c.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(c.indices, 1));
  g.computeBoundingSphere();
  return g;
}

function createApronTexture(aniso: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = aniso <= 1 ? 256 : 512, H = W;
  const S = W / 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  // Fast ImageData concrete aggregate fill (replaces 6,000 ctx.fillRect calls)
  let s = 8821;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const img = ctx.createImageData(W, H);
  const px = img.data;
  for (let i = 0, p = 0; i < W * H; i++, p += 4) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const v = 84 + ((s >>> 27) - 12);
    px[p] = v; px[p + 1] = v - 2; px[p + 2] = v - 6; px[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 20; i++) {
    const ox = rnd() * W, oy = rnd() * H, rr = (14 + rnd() * 38) * S;
    const gr = ctx.createRadialGradient(ox, oy, 2 * S, ox, oy, rr);
    gr.addColorStop(0, 'rgba(26,24,20,0.28)');
    gr.addColorStop(1, 'rgba(26,24,20,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(ox - rr, oy - rr, rr * 2, rr * 2);
  }
  ctx.strokeStyle = 'rgba(28,27,25,0.48)';
  ctx.lineWidth = Math.max(1.5, 3 * S);
  const step = Math.max(64, Math.round(128 * S));
  for (let p = 0; p < W; p += step) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(W, p); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Grounded concrete industrial yard pads, dock bollards & yard floodlight poles (4 instanced draws total). */
function buildIndustrialYardProps(
  entries: Array<{ entry: PersistentIndustrialEntry; groundY: number }>,
  aniso: number,
): { group: THREE.Group; draws: number; lampMat: THREE.MeshStandardMaterial; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'industrial-yard-aprons';
  const apronTex = createApronTexture(aniso);
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0xb6b0a6,
    map: apronTex ?? undefined,
    roughness: 0.92,
    metalness: 0.03,
  });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd4a428, roughness: 0.56, metalness: 0.25 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x454c54, roughness: 0.52, metalness: 0.72 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xffb858,
    emissiveIntensity: 0.15,
    roughness: 0.30,
    metalness: 0.10,
  });

  const apronGeo = new THREE.BoxGeometry(1, 1, 1);
  const bollardGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.05, 6);
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.20, 11.5, 6);
  const lampGeo = new THREE.BoxGeometry(1.6, 0.38, 0.7);

  const n = entries.length;
  const apronIM = new THREE.InstancedMesh(apronGeo, apronMat, n);
  const bollardIM = new THREE.InstancedMesh(bollardGeo, bollardMat, n * 4);
  const poleIM = new THREE.InstancedMesh(poleGeo, poleMat, n);
  const lampIM = new THREE.InstancedMesh(lampGeo, lampMat, n);

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();

  let bi = 0, pi = 0;
  for (let i = 0; i < n; i++) {
    const { entry: e, groundY: gy } = entries[i];
    q.setFromAxisAngle(up, e.rotY);
    const fx = Math.sin(e.rotY), fz = Math.cos(e.rotY);
    const lx = Math.cos(e.rotY), lz = -Math.sin(e.rotY);

    // Concrete loading apron slab extending past building front (+Z) and sides, sunk 2.4 m into terrain
    const padW = e.w + 9.0;
    const padD = e.d + 11.0;
    const padH = 2.6;
    pos.set(e.x + fx * 1.4, gy - 1.18, e.z + fz * 1.4);
    sc.set(padW, padH, padD);
    apronIM.setMatrixAt(i, m4.compose(pos, q, sc));

    // Corner yellow protection bollards along front yard approach
    for (const sx of [-e.w * 0.48, -e.w * 0.16, e.w * 0.16, e.w * 0.48]) {
      pos.set(e.x + fx * (e.d * 0.5 + 5.0) + lx * sx, gy + 0.52, e.z + fz * (e.d * 0.5 + 5.0) + lz * sx);
      sc.set(1, 1, 1);
      bollardIM.setMatrixAt(bi++, m4.compose(pos, q, sc));
    }

    // Perimeter high-bay security floodlight mast on front-right corner of yard
    if (e.w >= 16) {
      const mx = e.x + fx * (e.d * 0.5 + 5.2) + lx * (e.w * 0.5 + 2.6);
      const mz = e.z + fz * (e.d * 0.5 + 5.2) + lz * (e.w * 0.5 + 2.6);
      pos.set(mx, gy + 5.75, mz);
      sc.set(1, 1, 1);
      poleIM.setMatrixAt(pi, m4.compose(pos, q, sc));
      pos.set(mx - fx * 0.5, gy + 11.55, mz - fz * 0.5);
      lampIM.setMatrixAt(pi, m4.compose(pos, q, sc));
      pi++;
    }
  }
  apronIM.count = n;
  bollardIM.count = bi;
  poleIM.count = pi;
  lampIM.count = pi;
  apronIM.receiveShadow = true;
  bollardIM.castShadow = false; bollardIM.receiveShadow = true;
  poleIM.castShadow = true; poleIM.receiveShadow = true;
  lampIM.castShadow = false;
  apronIM.instanceMatrix.needsUpdate = true;
  bollardIM.instanceMatrix.needsUpdate = true;
  poleIM.instanceMatrix.needsUpdate = true;
  lampIM.instanceMatrix.needsUpdate = true;
  group.add(apronIM, bollardIM, poleIM, lampIM);

  return {
    group,
    draws: 4,
    lampMat,
    dispose() {
      apronTex?.dispose();
      apronMat.dispose();
      bollardMat.dispose();
      poleMat.dispose();
      lampMat.dispose();
      apronGeo.dispose();
      bollardGeo.dispose();
      poleGeo.dispose();
      lampGeo.dispose();
    },
  };
}

function runWorker(
  worker: Worker,
  id: number,
  req: { entries: PersistentIndustrialEntry[]; groundYs: number[]; partTier: 'low' | 'high'; lodProfile: IndustrialLodProfile },
): Promise<IndustrialBuildResult> {
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent<{ id: number; ok: boolean; result?: IndustrialBuildResult; error?: string }>) => {
      if (ev.data?.id !== id) return;
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      if (ev.data.ok && ev.data.result) resolve(ev.data.result);
      else reject(new Error(ev.data?.error || 'Industrial arch worker failed'));
    };
    const onErr = (ev: ErrorEvent) => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
      reject(new Error(ev.message || 'Industrial arch worker crashed'));
    };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);
    worker.postMessage({ id, ...req });
  });
}

export async function buildIndustrialArchitectureRuntime(opts: {
  plan: PersistentIndustrialPlan;
  useWebGpu: boolean;
  tier: MaterialTier;
  perfTier?: IndustrialLodProfile;
  maxTexSize?: number;
  anisotropy?: number;
  groundAt: (x: number, z: number) => number;
  envIntensity?: number;
  onCollisionBox?: (x: number, z: number, hw: number, hd: number, rotY: number) => void;
  onReady?: () => void;
}): Promise<IndustrialArchitectureRuntime> {
  const t0 = performance.now();
  const group = new THREE.Group();
  group.name = 'apex-industrial-architecture-200';

  const lodProfile: IndustrialLodProfile = opts.perfTier ?? (opts.tier === 'high' ? 'high' : 'mid');
  const maxTexSize = opts.maxTexSize ?? (lodProfile === 'high' ? 2048 : lodProfile === 'mid' ? 1024 : 512);
  const anisotropy = opts.anisotropy ?? (lodProfile === 'high' ? 4 : lodProfile === 'mid' ? 2 : 1);
  const partTier: 'low' | 'high' = opts.tier === 'high' ? 'high' : 'low';

  const entries = opts.plan.buildings;
  const groundYs: number[] = [];
  const paired: Array<{ entry: PersistentIndustrialEntry; groundY: number }> = [];
  for (const e of entries) {
    const gy = opts.groundAt(e.x, e.z);
    groundYs.push(gy);
    paired.push({ entry: e, groundY: gy });
    if (opts.onCollisionBox) {
      opts.onCollisionBox(e.x, e.z, e.w * 0.5, e.d * 0.5, e.rotY);
    }
  }

  const yard = buildIndustrialYardProps(paired, anisotropy);
  group.add(yard.group);

  const matCache = new Map<string, THREE.Material>();
  const pmById = new Map<string, PartMaterial>();
  let webglMatSet: ReturnType<typeof createPhotorealWebGLArchMaterials> | null = null;
  let makeMat: (id: string) => THREE.Material;

  if (opts.useWebGpu) {
    makeMat = (id: string) => {
      let m = matCache.get(id);
      if (!m) {
        m = createPhotorealWebGPUArchMaterial(id, pmById.get(id), {
          texBase: '/games/apex/tex/bld/',
          envScale: opts.envIntensity ?? 1.0,
          maxTexSize,
          anisotropy,
          disableCrownLed: true,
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

  let worker: Worker | null = null;
  if (typeof Worker !== 'undefined') {
    try {
      worker = new Worker(new URL('./industrialArchWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
  }

  let res: IndustrialBuildResult;
  try {
    res = worker
      ? await runWorker(worker, 1, { entries, groundYs, partTier, lodProfile })
      : buildIndustrialBatch({ entries, groundYs, partTier, lodProfile });
  } catch (err) {
    console.warn('[Industrial Arch] Worker fallback to main thread:', err);
    res = buildIndustrialBatch({ entries, groundYs, partTier, lodProfile });
  } finally {
    worker?.terminate();
    worker = null;
  }

  for (const pm of res.materials) {
    if (!pmById.has(pm.id)) pmById.set(pm.id, pm);
  }

  const meshes: THREE.Mesh[] = [];
  const shadowMeshes: Array<{ mesh: THREE.Mesh; cx: number; cz: number; r: number }> = [];
  let draws = yard.draws;
  let triangles = res.triangles;

  for (const c of res.chunks) {
    const geo = makeIndexedGeo(c);
    const mesh = new THREE.Mesh(geo, makeMat(c.matId));
    mesh.name = `industrial-${c.key}`;
    const isCaster = !c.matId.includes('hazard_amber') && !c.matId.includes('skylight_glass');
    mesh.castShadow = isCaster;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    meshes.push(mesh);
    if (isCaster) shadowMeshes.push({ mesh, cx: c.cx, cz: c.cz, r: c.radius });
    draws++;
  }

  const buildMs = Math.round(performance.now() - t0);
  console.log(
    `[Industrial Plajah Architecture] READY [${lodProfile}, ${maxTexSize}px, ${anisotropy}x aniso]: ${entries.length} unique buildings (${opts.plan.stats.industrialCount} industrial + ${opts.plan.stats.warehousePortRailCount} warehouse/port/rail; ${opts.plan.stats.ironworksPlaced} Ironworks / ${opts.plan.stats.harborPlaced} Harbor) -> ${draws} draws, ${triangles.toLocaleString()} tris in ${buildMs} ms`,
  );
  opts.onReady?.();

  let lastCheck = -1;
  const shadowCutoff = lodProfile === 'high' ? 460 : lodProfile === 'mid' ? 320 : 200;
  // District bounding circle for ground-level distance culling (saves 54 draws + 112k tris when driving far away)
  let distCx = 0, distCz = 0, distRadius = 1500;
  if (entries.length) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const e of entries) {
      if (e.x < minX) minX = e.x; if (e.x > maxX) maxX = e.x;
      if (e.z < minZ) minZ = e.z; if (e.z > maxZ) maxZ = e.z;
    }
    distCx = (minX + maxX) * 0.5;
    distCz = (minZ + maxZ) * 0.5;
    distRadius = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5) + 120;
  }

  return {
    group,
    plan: opts.plan,
    stats: { buildingsBuilt: entries.length, draws, triangles, buildMs },
    update(t: number, nightK: number, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, overview = false) {
      if (camPos && !overview) {
        const wantVis = Math.hypot(camPos.x - distCx, camPos.z - distCz) < distRadius + 2400;
        if (group.visible !== wantVis) group.visible = wantVis;
        if (!wantVis) return;
      } else if (overview && !group.visible) {
        group.visible = true;
      }
      yard.lampMat.emissiveIntensity = 0.08 + nightK * 2.25;
      if (!opts.useWebGpu) {
        webglMatSet?.setNight(nightK);
        webglMatSet?.setAtmosphere?.(nightK, atm?.wet ?? 0, atm?.overcast ?? 0);
      }
      if (camPos && t - lastCheck > 0.35) {
        lastCheck = t;
        for (let i = 0; i < shadowMeshes.length; i++) {
          const sm = shadowMeshes[i];
          const d = Math.hypot(camPos.x - sm.cx, camPos.z - sm.cz);
          const want = d < sm.r + shadowCutoff;
          if (sm.mesh.castShadow !== want) sm.mesh.castShadow = want;
        }
      }
    },
    dispose() {
      yard.dispose();
      for (const m of meshes) m.geometry.dispose();
      for (const m of matCache.values()) m.dispose();
      webglMatSet?.dispose();
      group.clear();
    },
  };
}
