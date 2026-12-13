// ?assetblock=1 (WebGPU): one stretch of the Ironport Grand Circuit rebuilt with the home-grown asset pipeline
// (docs/plajah-3d-asset-pipeline.md §6) — the generic textured-box buildings along it become building-family parts
// read off the Ironport design sheets (playkit/parts/sheets/ironport.ts), with tiled PBR materials at real scale
// (~400–500 px/m instead of the old whole-facade images at ~10–13 px/m), a baked facade impostor for distance, and
// street trees grown by services/vegetation (urban species, generated bark + leaves).
//
// Same footprints as the buildings it replaces (so collision, the map skyline and the city layout are unchanged): each
// generic item near the stretch keeps its x/z/w/d/h, turns its front to the circuit, and is drawn from a recipe picked
// by its size. Region.ts only calls pickProceduralItems() (to skip drawing those items) and buildProceduralBlock().
import * as THREE from 'three/webgpu';
import { buildCityBlock, type CityBlock, type Lot } from '../../../playkit/parts/block';
import { IRONPORT_SHEETS } from '../../../playkit/parts/sheets/ironport';
import { layStreetFurniture, type SidewalkLine } from '../../../playkit/parts/street';
import { bakeProbes, type ProbeBox } from '../../../playkit/lighting/probeBake';
import type { PartRecipe } from '../../../playkit/parts/types';
import { Forest, type TreeSpot } from '../../../services/vegetation/trees/forest';
import { syncLeafLight } from '../../../services/vegetation/trees/material';
import { setGlassSky } from '../../../playkit/parts/architecture';
import { URBAN_TREES, prepareUrbanTrees } from '../../../services/vegetation/catalog/urban';

export interface BlockItem { kind: 'hero' | 'generic'; slug: string; x: number; z: number; rotY: number; w: number; d: number; h: number; bx?: number; bz?: number }
type P = { x: number; y: number; z: number };

export const ASSET_BLOCK = typeof location !== 'undefined' && /[?&]assetblock=1/.test(location.search);
/** The stretch of the Grand Circuit path (indices into the ~6 m dense path) that is rebuilt; `assetblockfrom/to` override. */
const range = (): [number, number] => {
  const q = new URLSearchParams(location.search);
  return [Number(q.get('assetblockfrom') ?? 420), Number(q.get('assetblockto') ?? 590)];
};
/** Metres from the centreline a footprint's centre may be: the street front and the rows behind it (`?assetreach=` overrides). */
const REACH = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('assetreach') ?? 110) : 110;
/** Tallest generic building rebuilt; landmarks (`hero` items) always keep their own models. */
const MAX_H = 300;

/**
 * Districts along the stretch, so the circuit runs from an old town into downtown instead of one wall of towers:
 * - old town (first 40%): rows of narrow 2–5-floor brick and stucco shops with shared walls, gables and mansards;
 * - midtown (next 15%): 5–9-floor mixed use;
 * - downtown (the rest): the towers, on shops.
 * `?assetdistrict=downtown|midtown|oldtown` makes the whole stretch one district.
 */
type District = 'oldtown' | 'midtown' | 'downtown';
function districtAt(i: number, a: number, b: number): District {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('assetdistrict') : null;
  if (q === 'oldtown' || q === 'midtown' || q === 'downtown') return q;
  const t = (i - a) / Math.max(1, b - a);
  return t < 0.4 ? 'oldtown' : t < 0.55 ? 'midtown' : 'downtown';
}
const FLOOR_CAP: Record<District, [number, number]> = { oldtown: [2, 5], midtown: [5, 9], downtown: [2, 72] };

function nearest(path: P[], a: number, b: number, x: number, z: number): { i: number; d: number } {
  let bi = a, bd = Infinity;
  for (let i = a; i <= b && i < path.length; i++) { const d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  return { i: bi, d: Math.sqrt(bd) };
}

/** The generic buildings this stretch replaces (heroes stay). */
export function pickProceduralItems<T extends BlockItem>(items: T[], path: P[]): Set<T> {
  const out = new Set<T>();
  if (!ASSET_BLOCK || path.length < 20) return out;
  const [a, b] = range();
  const kept: Record<string, number> = {};
  for (const it of items) {
    const { d } = nearest(path, a, b, it.bx ?? it.x, it.bz ?? it.z);
    if (!(d < REACH + Math.max(it.w, it.d) / 2 && d > 6)) continue;
    const why = it.kind !== 'generic' ? 'landmark' : it.h < 6 ? 'under 6 m' : it.h > MAX_H ? `over ${MAX_H} m` : '';
    if (why) kept[why] = (kept[why] ?? 0) + 1; else out.add(it);
  }
  console.log('[assetblock] rebuilding', out.size, 'buildings within', REACH, 'm; kept original:', JSON.stringify(kept));
  return out;
}

/** A sheet recipe sized to a footprint: low-rise rows, mid-rise mixed use, offices, glass towers. */
function recipeFor(width: number, depth: number, h: number, seed: number, cap: [number, number] = [2, 28]): PartRecipe {
  const S = Object.fromEntries(IRONPORT_SHEETS.map((s) => [s.id, s.recipe]));
  const r = (n: number) => { const x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  const pick = <V>(list: V[], n: number) => list[Math.floor(r(n) * list.length) % list.length];
  let base: PartRecipe, over: Record<string, unknown>;
  const groundH = 4.8, floorH = 3.6;
  const floors = Math.max(cap[0], Math.min(cap[1], Math.round((h - groundH) / floorH) + 1));
  if (floors <= 5) {
    base = S['b35-woodward-row'];
    over = { wall: pick(['brick_red', 'brick_buff', 'brick_brown', 'brick_red', 'stucco'], 1), awning: pick(['stripe_green', 'navy', 'red', 'charcoal', 'tan', 'green'], 2), cornice: pick(['bracketed', 'classic', 'simple'], 3) };
  } else if (floors <= 9) {
    base = r(4) < 0.5 ? S['g07-mixed-use'] : S['g10-corner-office'];
    over = r(5) < 0.5 ? {} : { wall: pick(['brick_buff', 'limestone', 'brick_red'], 6) };
  } else if (floors > 30) {
    // skyscrapers: glass curtain wall or art-deco setbacks (a 70-floor brick office is twice the building triangle budget)
    base = r(7) < 0.55 ? S['g07-mixed-use'] : S['g10-corner-office'];
    over = base === S['g07-mixed-use'] ? { wall: 'curtain', balconies: 'none', base: 'lobby' } : { wall: pick(['limestone', 'brick_buff', 'concrete'], 6) };
  } else if (r(7) < 0.35) {
    base = S['g07-mixed-use'];
    over = { wall: 'curtain', balconies: 'none', base: 'lobby' };
  } else {
    base = S['g02-brick-office'];
    over = { wall: pick(['brick_red', 'brick_brown', 'limestone', 'brick_buff'], 8), window: pick(['paired', 'triple', 'tall'], 9) };
  }
  over.rooftop = floors <= 5 ? pick(['water_tank', 'chimneys', 'flat', 'water_tank', 'chimneys'], 11)
    : floors <= 12 ? pick(['water_tank', 'penthouse', 'flat'], 12) : pick(['penthouse', 'flat', 'water_tank'], 13);
  // roofs: low rows get gables (street gable on narrow lots) and mansards; mid-rises sometimes a mansard
  over.roof = floors <= 5 ? pick(['flat', 'mansard', width <= 14 ? 'gable_front' : 'gable', 'flat', 'gable'], 14)
    : floors <= 9 ? pick(['flat', 'mansard', 'flat'], 15) : 'flat';
  if (over.roof === 'gable' || over.roof === 'gable_front') { over.pitch = 30 + Math.floor(r(16) * 4) * 4; if (over.rooftop !== 'chimneys') over.rooftop = 'chimneys'; }
  // wide mid- and high-rises sometimes turn the corner with a chamfer or a rounded (Moderne) corner
  // (one seed variant in three: the seed has only six values, so a random roll could miss a whole stretch)
  if (floors >= 6 && width >= 16 && ((seed % 3) + 3) % 3 === 1) { over.corner = pick(['chamfer', 'round'], 18); over.cornerSize = pick([3, 4, 5], 19); }
  // downtown towers sit on shops: most mid- and high-rises get a storefront ground floor (signs from the signage
  // atlas, awnings), the rest keep a stone plinth or a glass lobby so the street still varies
  if (floors >= 6 && r(20) < (over.wall === 'curtain' ? 0.5 : 0.75)) {
    over.base = 'storefront';
    over.shopBays = pick([1, 2, 2, 3], 21);
    // two dark awning colours (or none): every colour is its own draw across the whole block
    over.awning = pick(['none', 'navy', 'charcoal', 'charcoal'], 22);
  }
  // sizes snap to whole metres and floors so buildings of the same size share one build
  return { family: base.family, seed: Math.floor(r(10) * 4) + 1, params: { ...base.params, ...over, width: Math.max(8, Math.round(width)), depth: Math.max(8, Math.round(depth)), floors, party: 'none' } as PartRecipe['params'] };
}

export interface ProceduralBlock { block: CityBlock; forest: Forest | null; update(camera: THREE.Camera, dt: number, sun?: THREE.DirectionalLight): void; dispose(): void }

export async function buildProceduralBlock(o: {
  renderer: THREE.WebGPURenderer; scene: THREE.Scene; items: Iterable<BlockItem>; path: P[];
  groundAt: (it: BlockItem) => number; heightAt: (x: number, z: number) => number;
  /** Street-tree spots are kept off the course and out of buildings. */
  onCourse: (x: number, z: number, pad: number) => boolean;
  envIntensity?: number;
}): Promise<ProceduralBlock> {
  const t0 = performance.now();
  const lots: Lot[] = [];
  const [a, b] = range();
  for (const it of o.items) {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
    const { i } = nearest(o.path, a, b, cx, cz);
    const toPath = Math.atan2(o.path[i].x - cx, o.path[i].z - cz);     // yaw that faces the circuit
    // which of the footprint's four sides faces the circuit: 0 = +z (local front), 1 = +x, 2 = -z, 3 = -x
    let rel = toPath - it.rotY; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const side = ((Math.round(rel / (Math.PI / 2)) % 4) + 4) % 4;
    const yaw = it.rotY + side * (Math.PI / 2);
    const sideways = side % 2 === 1;
    const width = sideways ? it.d : it.w, depth = sideways ? it.w : it.d;
    // sizes snap down to 2 m (width) and 4 m (depth) so neighbours of a similar size share one build and stay inside
    // the footprint the collision was made for
    const district = districtAt(i, a, b), cap = FLOOR_CAP[district];
    const seed = Math.round(cx * 7 + cz * 13) % 6;
    // lot point = middle of the front face
    const fx = cx + Math.sin(yaw) * depth / 2, fz = cz + Math.cos(yaw) * depth / 2;
    // set back from the course (a second row): LOD1 is enough from the car
    const front = nearest(o.path, a, b, fx, fz).d;
    const lod = front > 30 ? 1 : 0;
    const w = Math.floor(width * 0.98 / 2) * 2, dep = Math.max(8, Math.floor(depth * 0.98 / 4) * 4);
    if (district === 'oldtown' && w >= 18) {
      // an old-town frontage is a row of narrow buildings sharing party walls, each its own height and facade
      const n = Math.max(2, Math.round(w / 11)), each = Math.floor(w / n / 2) * 2;
      const ux = Math.cos(yaw), uz = -Math.sin(yaw);                      // the part's local +x in the world
      for (let k = 0; k < n; k++) {
        const off = (k - (n - 1) / 2) * each;
        // per-unit height: the footprint's height is a tower's, so each unit draws its own 2–5 floors
        const unitH = 4.8 + 3.6 * (1 + ((seed + k * 3 + Math.round(cx)) % 4));
        const r = recipeFor(each, dep - (k % 2) * 4, unitH, (seed + k * 5) % 6 + k * 7, cap);
        r.params.party = n === 1 ? 'none' : k === 0 ? 'right' : k === n - 1 ? 'left' : 'both';
        lots.push({ recipe: r, x: fx + ux * off, y: o.groundAt(it), z: fz + uz * off, yaw, lod });
      }
      continue;
    }
    const unitH = district === 'oldtown' ? 4.8 + 3.6 * (1 + (seed % 4)) : it.h;
    lots.push({ recipe: recipeFor(w, dep, unitH, seed, cap), x: fx, y: o.groundAt(it), z: fz, yaw, lod });
  }
  // street trees: every ~11 m along both kerbs of the stretch, off the course and clear of the new buildings
  const spots: TreeSpot[] = [];
  const fronts = lots.map((l) => ({ x: l.x, z: l.z }));
  for (let i = a; i < b && i + 1 < o.path.length; i += 2) {
    const p = o.path[i], q = o.path[i + 1];
    const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len;
    if (i % 4 !== 0) continue;
    for (const s of [1, -1]) {
      for (const off of [10.5, 12, 13.5]) {
        const x = p.x + nx * off * s, z = p.z + nz * off * s;
        if (o.onCourse(x, z, 2.2)) continue;
        if (fronts.some((f) => Math.hypot(f.x - x, f.z - z) < 2.5)) break;
        const k = spots.length;
        spots.push({ x, y: o.heightAt(x, z), z, yaw: k * 2.39, species: k % 5 === 4 ? 2 : 0, scale: 0.85 + (k % 4) * 0.06 });
        break;
      }
    }
  }
  // street furniture along both sides of the stretch: meters, hydrants, bins, news boxes, benches, bike racks, bus
  // shelters (playkit/parts/street.ts), kept off the course, out of tree pits and clear of the building fronts
  const sides: SidewalkLine[] = [];
  for (const s of [1, -1] as const) {
    const pts: [number, number][] = [];
    for (let i = a; i < b && i + 1 < o.path.length; i++) {
      const p = o.path[i], q = o.path[i + 1];
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1;
      pts.push([p.x + (-dz / len) * 9.6 * s, p.z + (dx / len) * 9.6 * s]);
    }
    sides.push({ pts, side: s, walk: 4.2 });
  }
  const furniture = layStreetFurniture(sides, {
    y: (x, z) => o.heightAt(x, z),
    clear: (x, z, r) => !o.onCourse(x, z, r + 0.6) && spots.every((t) => Math.hypot(t.x - x, t.z - z) > 1 + r) && fronts.every((f) => Math.hypot(f.x - x, f.z - z) > 3 + r),
    busEvery: 160,
  });
  // seen from the car behind the fences: LOD1 (fewer segments, no minor pieces) is plenty
  for (const f of furniture) f.lod = 1;
  lots.push(...furniture);
  const block = await buildCityBlock(o.renderer, lots, { tier: 'high', farFrom: 900, materials: { envMapIntensity: o.envIntensity ?? 1 } });
  block.group.name = 'apex-asset-block';
  o.scene.add(block.group);
  block.near.traverse((m) => { m.matrixWorldAutoUpdate = true; });

  // ?bakeprobes=1: bake the block's irradiance probes (playkit/lighting/probeBake.ts) for the look session's probe
  // grid; scripts/apex-bake-probes.mjs saves the result to games/apex/probes/
  if (typeof location !== 'undefined' && /[?&]bakeprobes=1/.test(location.search)) {
    void bakeBlockProbes(o.scene, lots.filter((l) => l.impostor !== false), o.heightAt, `gc-${a}-${b}`);
  }

  await prepareUrbanTrees('high');
  let forest: Forest | null = null;
  if (spots.length) {
    forest = new Forest(URBAN_TREES, spots, { shadows: true, variants: 3, nearRange: 70, midRange: 160 });
    forest.group.name = 'apex-asset-block-trees';
    o.scene.add(forest.group);
    await forest.bake(o.renderer, { environment: o.scene.environment, envIntensity: o.envIntensity ?? 1 });
  }
  const mix: Record<string, number> = {};
  for (const l of lots) { if (l.impostor === false) continue; const k = `${l.recipe.params.floors}f/${l.recipe.params.party}/${l.recipe.params.width}w/${l.recipe.params.roof ?? 'flat'}/${l.recipe.params.corner ?? 'square'}/${l.recipe.params.base}`; mix[k] = (mix[k] ?? 0) + 1; }
  console.log('[assetblock] mix', JSON.stringify(mix));
  console.log('[assetblock]', lots.length - furniture.length, 'buildings +', furniture.length, 'street furniture', block.stats, spots.length, 'street trees', Math.round(performance.now() - t0), 'ms');
  return {
    block, forest,
    update(camera, dt, sun) {
      block.update(camera.position);
      forest?.update(camera, dt);
      if (sun) { syncLeafLight(sun); setGlassSky(0.65 * Math.min(1, Math.max(0.04, sun.intensity / 4.25))); }      // glass stops mirroring a noon sky at dusk
    },
    dispose() { block.dispose(); forest?.group.removeFromParent(); },
  };
}

/** Linear wall albedo per facade material, for the probe bake's bounce light. */
const WALL_ALBEDO: Record<string, [number, number, number]> = {
  brick_red: [0.28, 0.12, 0.08], brick_buff: [0.45, 0.38, 0.28], brick_brown: [0.22, 0.13, 0.09], limestone: [0.55, 0.52, 0.46],
  stucco: [0.6, 0.56, 0.5], concrete: [0.4, 0.4, 0.38], curtain: [0.12, 0.14, 0.16], metal_panel: [0.35, 0.36, 0.38],
};

/** The buildings as boxes (footprint × height from their recipes), the live sun, then the probe bake. */
async function bakeBlockProbes(scene: THREE.Scene, lots: Lot[], heightAt: (x: number, z: number) => number, name: string) {
  const boxes: ProbeBox[] = lots.map((l) => {
    const p = l.recipe.params as Record<string, number | string>;
    const w = Number(p.width), d = Number(p.depth), h = Number(p.groundH ?? 4.6) + (Number(p.floors) - 1) * Number(p.floorH ?? 3.5) + 1;
    return { x: l.x - Math.sin(l.yaw) * d / 2, y: l.y, z: l.z - Math.cos(l.yaw) * d / 2, hw: w / 2, hd: d / 2, h, yaw: l.yaw, albedo: WALL_ALBEDO[String(p.wall)] ?? [0.35, 0.3, 0.26] };
  });
  let sun: [number, number, number] = [-0.5, 0.7, -0.4];
  scene.traverse((o) => {
    const dl = o as THREE.DirectionalLight;
    if (dl.isDirectionalLight && dl.castShadow) {
      const v = dl.getWorldPosition(new THREE.Vector3()).sub(dl.target.getWorldPosition(new THREE.Vector3())).normalize();
      sun = [v.x, v.y, v.z];
    }
  });
  const xs = boxes.map((b) => b.x), zs = boxes.map((b) => b.z);
  const min: [number, number] = [Math.floor(Math.min(...xs) - 24), Math.floor(Math.min(...zs) - 24)];
  const max: [number, number] = [Math.ceil(Math.max(...xs) + 24), Math.ceil(Math.max(...zs) + 24)];
  const n = Math.hypot(sun[0], sun[1], sun[2]) || 1;
  const res = await bakeProbes({ boxes, ground: heightAt, sunDir: [sun[0] / n, sun[1] / n, sun[2] / n], min, max, yieldFn: () => new Promise((r) => setTimeout(r, 0)) });
  const bytes = new Uint8Array(res.bin);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  (window as unknown as { __apexProbeBake?: unknown }).__apexProbeBake = { name, json: res.json, b64: btoa(bin), stats: res.stats };
  console.log('[assetblock] probes baked', name, JSON.stringify(res.stats), JSON.stringify(res.json.dims));
}
