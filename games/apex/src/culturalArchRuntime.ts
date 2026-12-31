// games/apex/src/culturalArchRuntime.ts
//
// Runtime Loader & Multi-Draw Indexed Batcher for Apex's 80 Arts, Culture, Entertainment & Waterfront buildings
// + Mediterranean limestone terrace plazas, boardwalk timber decks, benches, glowing step bollards, ornamental
// grass beds & cypress/planter landscaping along the Civic Riverfront (only 6 extra instanced draw calls!).

import * as THREE from 'three';
import {
  createPhotorealWebGLArchMaterials,
  createPhotorealWebGPUArchMaterial,
  type PhotorealAtmosphereState,
} from '../../../playkit/parts/photorealArchMaterials';
import type { MaterialTier } from '../../../playkit/materials/library';
import type { PartMaterial } from '../../../playkit/parts/materials';
import {
  buildCulturalBatchSliced,
  type CulturalChunkPayload,
  type PersistentCulturalEntry,
  type PersistentCulturalPlan,
} from './culturalArchMeshBuilder';

export type { PersistentCulturalEntry, PersistentCulturalPlan };

export interface CulturalArchitectureRuntime {
  group: THREE.Group;
  plan: PersistentCulturalPlan;
  stats: { buildingsBuilt: number; draws: number; triangles: number; buildMs: number };
  update(t: number, nightK: number, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, overview?: boolean): void;
  dispose(): void;
}

export async function fetchPersistentCulturalPlan(base = '/games/apex/region/'): Promise<PersistentCulturalPlan | null> {
  try {
    const res = await fetch(`${base}cultural_architecture_plan.json`);
    if (!res.ok) return null;
    return (await res.json()) as PersistentCulturalPlan;
  } catch {
    return null;
  }
}

function makeIndexedGeo(c: CulturalChunkPayload): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(c.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(c.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(c.indices, 1));
  g.computeBoundingSphere();
  return g;
}

function loadLimestonePaver(aniso: number): THREE.Texture | null {
  if (typeof THREE === 'undefined') return null;
  const tx = new THREE.TextureLoader().load('/games/apex/tex/bld/tex-shared-04-limestone_base.jpg');
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.repeat.set(3, 3);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = aniso;
  return tx;
}

/** Mediterranean limestone plazas, timber boardwalk aprons, benches, planter hedges, cypresses & warm linear step bollards (6 draws!). */
function buildCulturalLandscape(
  entries: Array<{ entry: PersistentCulturalEntry; groundY: number }>,
  aniso: number,
): { group: THREE.Group; draws: number; bollardMat: THREE.MeshStandardMaterial; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'cultural-riverfront-landscaping';
  const paverTex = loadLimestonePaver(aniso);
  const plazaMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc8, map: paverTex ?? undefined, roughness: 0.84, metalness: 0.02 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x9b7048, roughness: 0.78, metalness: 0.02 });
  const planterMat = new THREE.MeshStandardMaterial({ color: 0xd9cfbc, roughness: 0.86, metalness: 0.02 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x3b6633, roughness: 0.90 });
  const cypressMat = new THREE.MeshStandardMaterial({ color: 0x2c4f28, roughness: 0.92 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xffe6bd, emissive: 0xffc66e, emissiveIntensity: 0.25, roughness: 0.25 });

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const cylGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.95, 6);
  const cypGeo = new THREE.ConeGeometry(0.95, 5.4, 7);

  const n = entries.length;
  const plazaIM = new THREE.InstancedMesh(boxGeo, plazaMat, n);
  const benchIM = new THREE.InstancedMesh(boxGeo, timberMat, n * 2);
  const planterIM = new THREE.InstancedMesh(boxGeo, planterMat, n * 2);
  const hedgeIM = new THREE.InstancedMesh(boxGeo, hedgeMat, n * 2);
  const cypressIM = new THREE.InstancedMesh(cypGeo, cypressMat, n * 2);
  const bollardIM = new THREE.InstancedMesh(cylGeo, bollardMat, n * 4);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  let bi = 0, pi = 0, li = 0, ci = 0;

  for (let i = 0; i < n; i++) {
    const { entry: e, groundY: gy } = entries[i];
    q.setFromAxisAngle(up, e.rotY);
    const fx = Math.sin(e.rotY), fz = Math.cos(e.rotY);
    const lx = Math.cos(e.rotY), lz = -Math.sin(e.rotY);

    // Wide stone promenade plaza apron extending forward toward waterfront (+Z)
    const [aF, aS, aB] = e.apron ?? [8.9, 5.5, 4.1];
    pos.set(e.x + fx * (aF - aB) / 2, gy - 1.25, e.z + fz * (aF - aB) / 2);
    sc.set(e.w + aS * 2, 2.75, e.d + aF + aB);
    plazaIM.setMatrixAt(i, m4.compose(pos, q, sc));

    if (aF < 3) continue;                                                              // straight onto the footway: no room for planters and benches
    // Flanking stone planters with clipped Mediterranean hedges, cypress trees & stone/timber benches
    const pF = Math.min(3.8, aF - 1.3), wide = aF >= 6.2;                              // on a street front the planters stand by the wall and the bench beside them, not in front
    for (const side of [-1, 1]) {
      const px = e.x + fx * (e.d * 0.5 + pF) + lx * side * (e.w * 0.34);
      const pz = e.z + fz * (e.d * 0.5 + pF) + lz * side * (e.w * 0.34);
      pos.set(px, gy + 0.34, pz); sc.set(3.8, 0.68, 2.0);
      planterIM.setMatrixAt(pi, m4.compose(pos, q, sc));
      pos.set(px, gy + 0.90, pz); sc.set(3.3, 0.55, 1.55);
      hedgeIM.setMatrixAt(pi, m4.compose(pos, q, sc));
      pi++;

      // Cypress tree framing entrance promenade corners
      pos.set(px + lx * side * 2.8, gy + 2.8, pz + lz * side * 2.8);
      sc.set(1, 0.88 + (i % 3) * 0.14, 1);
      cypressIM.setMatrixAt(ci++, m4.compose(pos, q, sc));

      // Timber bench facing waterfront walk
      if (wide) pos.set(px + fx * 1.8, gy + 0.34, pz + fz * 1.8); else pos.set(px - lx * side * 3.4, gy + 0.34, pz - lz * side * 3.4);
      sc.set(2.2, 0.45, 0.58);
      benchIM.setMatrixAt(bi++, m4.compose(pos, q, sc));
    }

    // Glowing architectural limestone step bollards along front plaza edge
    for (const sx of [-e.w * 0.46, -e.w * 0.16, e.w * 0.16, e.w * 0.46]) {
      pos.set(e.x + fx * (e.d * 0.5 + Math.min(5.8, aF - 0.3)) + lx * sx, gy + 0.52, e.z + fz * (e.d * 0.5 + Math.min(5.8, aF - 0.3)) + lz * sx);
      sc.set(1, 1, 1);
      bollardIM.setMatrixAt(li++, m4.compose(pos, q, sc));
    }
  }
  plazaIM.count = n; benchIM.count = bi; planterIM.count = pi; hedgeIM.count = pi; cypressIM.count = ci; bollardIM.count = li;
  for (const im of [plazaIM, benchIM, planterIM, hedgeIM, cypressIM, bollardIM]) {
    im.receiveShadow = true;
    im.castShadow = im === cypressIM;
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  }

  return {
    group,
    draws: 6,
    bollardMat,
    dispose() {
      paverTex?.dispose();
      for (const m of [plazaMat, timberMat, planterMat, hedgeMat, cypressMat, bollardMat]) m.dispose();
      boxGeo.dispose(); cylGeo.dispose(); cypGeo.dispose();
    },
  };
}

export async function buildCulturalArchitectureRuntime(opts: {
  plan: PersistentCulturalPlan;
  useWebGpu: boolean;
  tier: MaterialTier;
  perfTier?: 'high' | 'mid' | 'low';
  maxTexSize?: number;
  anisotropy?: number;
  groundAt: (x: number, z: number) => number;
  onCollisionBox?: (x: number, z: number, hw: number, hd: number, rotY: number) => void;
  onReady?: () => void;
}): Promise<CulturalArchitectureRuntime> {
  const t0 = performance.now();
  const group = new THREE.Group();
  group.name = 'apex-cultural-riverfront-80';
  const lodProfile = opts.perfTier ?? (opts.tier === 'high' ? 'high' : 'mid');
  const maxTexSize = opts.maxTexSize ?? (lodProfile === 'high' ? 2048 : lodProfile === 'mid' ? 1024 : 512);
  const anisotropy = opts.anisotropy ?? (lodProfile === 'high' ? 4 : lodProfile === 'mid' ? 2 : 1);
  const partTier: 'low' | 'high' = opts.tier === 'high' ? 'high' : 'low';

  const entries = opts.plan.buildings;
  const groundYs: number[] = [];
  const paired: Array<{ entry: PersistentCulturalEntry; groundY: number }> = [];
  for (const e of entries) {
    const gy = opts.groundAt(e.x, e.z);
    groundYs.push(gy);
    paired.push({ entry: e, groundY: gy });
    if (opts.onCollisionBox) opts.onCollisionBox(e.x, e.z, e.w * 0.5, e.d * 0.5, e.rotY);
  }

  const landscape = buildCulturalLandscape(paired, anisotropy);
  group.add(landscape.group);

  const matCache = new Map<string, THREE.Material>();
  const pmById = new Map<string, PartMaterial>();
  let webglMatSet: ReturnType<typeof createPhotorealWebGLArchMaterials> | null = null;
  const makeMat = opts.useWebGpu
    ? (id: string) => {
        let m = matCache.get(id);
        if (!m) {
          m = createPhotorealWebGPUArchMaterial(id, pmById.get(id), { texBase: '/games/apex/tex/bld/', maxTexSize, anisotropy, disableCrownLed: true });
          matCache.set(id, m);
        }
        return m;
      }
    : ((webglMatSet = createPhotorealWebGLArchMaterials({ texBase: '/games/apex/tex/bld/', maxTexSize, anisotropy })),
       (id: string) => webglMatSet!.getMaterial(id, pmById.get(id)));

  const res = await buildCulturalBatchSliced({ entries, groundYs, partTier, lodProfile }, lodProfile === 'low' ? 6 : 10);
  for (const pm of res.materials) if (!pmById.has(pm.id)) pmById.set(pm.id, pm);

  const meshes: THREE.Mesh[] = [];
  const shadowMeshes: Array<{ mesh: THREE.Mesh; cx: number; cz: number; r: number }> = [];
  let draws = landscape.draws;
  for (const c of res.chunks) {
    const geo = makeIndexedGeo(c);
    const mesh = new THREE.Mesh(geo, makeMat(c.matId));
    mesh.name = `cultural-${c.key}`;
    const isCaster = !c.matId.includes('beacon') && !c.matId.includes('shop_interior');
    mesh.castShadow = isCaster;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    meshes.push(mesh);
    const bs = geo.boundingSphere;
    if (isCaster && bs) shadowMeshes.push({ mesh, cx: bs.center.x, cz: bs.center.z, r: bs.radius });
    draws++;
  }

  let distCx = 0, distCz = 0, distRadius = 1200;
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
  let lastShadowCheck = -1;
  const shadowCutoff = lodProfile === 'high' ? 420 : lodProfile === 'mid' ? 280 : 180;

  const buildMs = Math.round(performance.now() - t0);
  console.log(`[Cultural Riverfront Architecture] READY [${lodProfile}]: ${entries.length} unique buildings -> ${draws} draws, ${res.triangles.toLocaleString()} tris in ${buildMs} ms`);
  opts.onReady?.();

  return {
    group,
    plan: opts.plan,
    stats: { buildingsBuilt: entries.length, draws, triangles: res.triangles, buildMs },
    update(t: number, nightK: number, camPos?: THREE.Vector3, atm?: PhotorealAtmosphereState, overview = false) {
      if (camPos && !overview) {
        const wantVis = Math.hypot(camPos.x - distCx, camPos.z - distCz) < distRadius + 2400;
        if (group.visible !== wantVis) group.visible = wantVis;
        if (!wantVis) return;
      } else if (overview && !group.visible) {
        group.visible = true;
      }
      landscape.bollardMat.emissiveIntensity = 0.14 + nightK * 2.1;
      if (!opts.useWebGpu) {
        webglMatSet?.setNight(nightK);
        webglMatSet?.setAtmosphere?.(nightK, atm?.wet ?? 0, atm?.overcast ?? 0);
      }
      if (camPos && t - lastShadowCheck > 0.35) {
        lastShadowCheck = t;
        for (let i = 0; i < shadowMeshes.length; i++) {
          const sm = shadowMeshes[i];
          const d = Math.hypot(camPos.x - sm.cx, camPos.z - sm.cz);
          const want = d < sm.r + shadowCutoff;
          if (sm.mesh.castShadow !== want) sm.mesh.castShadow = want;
        }
      }
    },
    dispose() {
      landscape.dispose();
      for (const m of meshes) m.geometry.dispose();
      for (const m of matCache.values()) m.dispose();
      webglMatSet?.dispose();
      group.clear();
    },
  };
}
