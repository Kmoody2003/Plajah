// games/apex/src/pjWorldArch.ts
//
// Ironport's buildings as a PJWorld: what the Plajah world renderer (playkit/world/pjworld) needs from Apex's building materials and tower chunks.
// Used by the lab (worldLab.ts) and, behind ?pjworld=1, by the game (region.ts): one description of the materials for both, so they cannot drift.
import * as THREE from 'three/webgpu';
import { getArchWallTint, getPhotorealTexSpec, getWallSet, WALL_SETS } from '../../../playkit/parts/photorealArchMaterials';
import type { PartMaterial } from '../../../playkit/parts/materials';
import { buildPJWorld, pjWorldReady, type PJMaterial, type PJWorld, type PJWorldPart } from '../../../playkit/world/pjworld/format';
import { PJBuildPool } from '../../../playkit/world/pjworld/buildPool';
import { PJWorldRenderer, type PJTextureSet } from '../../../playkit/world/pjworld/renderer';
import { gpuDevice, hostPJWorld, type PJThreeHost } from '../../../playkit/world/pjworld/threeHost';
import type { TowerWaveResult } from './ironportTowerMeshBuilder';

const TEX = '/games/apex/tex/bld/';

/** the materials that cast no shadow in the game (ironportTowerRuntime.ts attachWave) */
export const archCastsShadow = (id: string): boolean => !/beacon|shop_interior|greenery|stained|gold_trim|copper_bright|timber_louver/.test(id);

export function toPJMaterial(id: string, pm?: PartMaterial): PJMaterial {
  const s = getPhotorealTexSpec(id), col = (h: number, k = 1): [number, number, number] => { const c = new THREE.Color(h).multiplyScalar(k); return [c.r, c.g, c.b]; };
  const em = s.emissive ?? pm?.emissive ?? 0, drawn = s.isGlass || s.isStainedGlass ? null : getWallSet(id), wall = getArchWallTint(id, drawn?.set);
  return { id, surface: s.isStainedGlass ? 'stained' : s.isGlass ? 'glass' : 'opaque', textureSet: drawn ? `wall/${drawn.key}` : s.file, tile: s.tileM, wall: drawn && { size: drawn.set.size, units: drawn.set.units, bond: drawn.set.bond }, tint: wall.tint.toArray() as [number, number, number], reflectTint: col(s.glassReflectTint ?? s.tint), emissive: col(em, em ? s.emissiveIntensity ?? pm?.emissiveIntensity ?? 0 : 0),
    roughness: drawn?.rough ?? s.roughness, metalness: s.metalness, normalScale: s.normalScale, weather: s.weatherStrength, patina: s.role === 'patina', roofBallast: !s.keepTopColor, heritageLight: s.role === 'heritage' || s.role === 'patina' ? 1 / wall.gain : 0, modernLight: s.role === 'modern_metal' };
}

const images = new Map<string, Promise<ImageBitmap>>();
/** the three pictures of a texture set at `size` px; pictures shared by several sets are fetched once. Close them once the renderer has them. */
export async function loadArchTextureSet(name: string, size: number): Promise<PJTextureSet> {
  const load = async (url: string): Promise<ImageBitmap> => {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const raw = await createImageBitmap(await r.blob());
    if (raw.width === size) return raw;
    const small = await createImageBitmap(raw, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' }); raw.close(); return small;
  };
  const one = (url: string): Promise<ImageBitmap> => { const k = `${size}|${url}`; let p = images.get(k); if (!p) images.set(k, p = load(url)); return p; };
  const drawn = name.startsWith('wall/') ? WALL_SETS[name.slice(5) as keyof typeof WALL_SETS] : null;
  const [base, normal, rough] = await Promise.all((drawn ? [drawn.a, drawn.n, 'grime'].map((n) => `/games/apex/tex/wall/${n}.webp`) : ['base', 'nrm', 'rgh'].map((k) => `${TEX}${name}_${k}.jpg`)).map(one)); return { base, normal, rough };
}

/** frees the pictures once every renderer that wanted them has them */
export function releaseArchImages(): void { for (const p of images.values()) void p.then((b) => b.close(), () => undefined); images.clear(); }

export interface HostedTowerWave { host: PJThreeHost; world: PJWorld; renderer: PJWorldRenderer; buildMs: number }

let towerPool: PJBuildPool | null = null;
let towerPoolRefs = 0;

/**
 * One wave of tower chunks (ironportTowerMeshBuilder.ts: one chunk per material per cell) drawn by the Plajah renderer inside three's frame instead of
 * as three meshes. Each chunk is one object; its clusters are culled one by one on the GPU.
 * Clustering runs off the main thread in a PJBuildPool worker in parallel with texture decoding, avoiding multi-second boot freezes.
 */
export async function hostTowerWave(renderer: THREE.WebGPURenderer, name: string, res: TowerWaveResult, allowShadow: boolean, lights: { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight },
  opts: { textureSize: number; anisotropy: number }): Promise<HostedTowerWave> {
  const t0 = performance.now(), pm = new Map(res.materials.map((m) => [m.id, m]));
  const parts: PJWorldPart[] = res.chunks.map((c) => ({ object: `${c.suffix}-${c.key}`, level: 0, material: c.matId, castShadow: allowShadow && archCastsShadow(c.matId), positions: c.positions, normals: c.normals, indices: c.indices }));
  const used = [...new Set(parts.map((p) => p.material))], mats = used.map((id) => toPJMaterial(id, pm.get(id)));
  const texPromise = Promise.all([...new Set(mats.map((m) => m.textureSet))].map(async (s) => [s, await loadArchTextureSet(s, opts.textureSize)] as const));
  let world: PJWorld;
  try {
    if (!towerPool) towerPool = new PJBuildPool(1);
    towerPoolRefs++;
    try {
      const [w, entries] = await Promise.all([towerPool.build(name, parts, mats), texPromise]);
      world = w;
      const sets = new Map(entries);
      const ours = await PJWorldRenderer.createAsync(gpuDevice(renderer), world, sets, opts, 2), host = hostPJWorld(renderer, ours, lights);
      host.object.name = `pjworld-${name}`;
      return { host, world, renderer: ours, buildMs: Math.round(performance.now() - t0) };
    } finally {
      towerPoolRefs--;
      if (towerPoolRefs === 0 && towerPool) { towerPool.dispose(); towerPool = null; }
    }
  } catch {
    await pjWorldReady;
    world = buildPJWorld(name, parts, mats);
    const sets = new Map(await texPromise);
    const ours = await PJWorldRenderer.createAsync(gpuDevice(renderer), world, sets, opts, 2), host = hostPJWorld(renderer, ours, lights);
    host.object.name = `pjworld-${name}`;
    return { host, world, renderer: ours, buildMs: Math.round(performance.now() - t0) };
  }
}
