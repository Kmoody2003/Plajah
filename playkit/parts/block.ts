// A city block from building recipes (docs/plajah-3d-asset-pipeline.md §3.6) — the unit a game places.
//
// Lots along a frontage line, each a building recipe; the block merges every building's LOD0 geometry per material
// (one draw per material for the whole block, whatever its building count), bakes each distinct recipe's facade
// impostor once and merges those too, and swaps the whole block between the two by camera distance. Identical recipes
// reuse one build (same recipe → same hash). Streets, sidewalks and trees are the game's (or the lab's) to lay.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPart, type BuiltPart } from './build';
import { primGeometry } from './three';
import type { PartRecipe } from './types';
import { archMaterialMaker, bakeFacadeImpostor, partTextureSets, type ArchMaterialOpts } from './architecture';
import { materialSet, type MaterialTier } from '../materials/library';

export interface Lot {
  recipe: PartRecipe;
  /** Front-centre of the footprint on the ground (world), and the direction the front faces (radians about +Y; 0 = +Z). */
  x: number; y: number; z: number; yaw: number;
  /** Which LOD the near block draws for this lot (0 default; 1 for buildings set back from where the camera goes). */
  lod?: number;
  /** 'centre': (x, z) is the part's own origin (street furniture); default 'front', the building's street front. */
  anchor?: 'front' | 'centre';
  /** false: near only, no facade impostor (street furniture just drops out at range). */
  impostor?: boolean;
}

export interface BlockStats { buildings: number; unique: number; draws: number; trianglesNear: number; trianglesFar: number; buildMs: number; bakeMs: number }

export interface CityBlock {
  group: THREE.Group;
  near: THREE.Group;
  far: THREE.Group;
  parts: BuiltPart[];
  stats: BlockStats;
  /** Show near or far by distance from the block's centre; `farFrom` metres (default 320). */
  update(cam: THREE.Vector3): void;
  dispose(): void;
}

/** Place a building so its street front sits on (x, z) facing `yaw`. */
function lotMatrix(l: Lot, part: BuiltPart): THREE.Matrix4 {
  const hd = l.anchor === 'centre' ? 0 : part.bounds.max[2]; // front face z in part space
  const m = new THREE.Matrix4().makeRotationY(l.yaw);
  const off = new THREE.Vector3(0, 0, -hd).applyMatrix4(m);
  m.setPosition(l.x + off.x, l.y, l.z + off.z);
  return m;
}

export async function buildCityBlock(renderer: THREE.WebGPURenderer, lots: Lot[], o: { tier?: MaterialTier; farFrom?: number; materials?: ArchMaterialOpts; shadows?: boolean; impostors?: boolean } = {}): Promise<CityBlock> {
  const t0 = performance.now();
  const byHash = new Map<string, BuiltPart>();
  const built: { lot: Lot; part: BuiltPart }[] = [];
  const recipeKey = (r: PartRecipe) => JSON.stringify(r);
  const byRecipe = new Map<string, BuiltPart>();
  let slice = performance.now();
  for (const lot of lots) {
    const k = recipeKey(lot.recipe);
    let part = byRecipe.get(k);
    if (!part) { part = buildPart(lot.recipe, { tier: o.tier === 'low' ? 'low' : 'high' }); byRecipe.set(k, part); byHash.set(part.hash, part); }
    built.push({ lot, part });
    // a game builds blocks while it runs: hand the frame back every ~30 ms
    if (performance.now() - slice > 30) { await new Promise((r) => setTimeout(r, 0)); slice = performance.now(); }
  }
  const parts = [...byHash.values()];
  const maps = await materialSet(partTextureSets(parts), o.tier ?? 'high');
  const make = archMaterialMaker(maps, o.materials);
  const matCache = new Map<string, THREE.Material>();
  const matFor = (id: string) => { let m = matCache.get(id); if (!m) { const pm = parts.flatMap((p) => p.materials).find((x) => x.id === id)!; m = make(pm); matCache.set(id, m); } return m; };

  // near: LOD0 of every building, merged per material
  const geoms = new Map<string, THREE.BufferGeometry[]>();
  for (const { lot, part } of built) {
    const M = lotMatrix(lot, part);
    for (const prim of part.lods[Math.min(lot.lod ?? 0, part.lods.length - 1)].prims) {
      // clone: primGeometry wraps the part's own arrays, and a recipe shared by several lots must not move twice
      const g = (primGeometry(prim, THREE) as THREE.BufferGeometry).clone();
      g.applyMatrix4(M);
      (geoms.get(prim.mat) ?? geoms.set(prim.mat, []).get(prim.mat)!).push(g);
    }
  }
  const near = new THREE.Group(); near.name = 'block-near';
  let trianglesNear = 0;
  for (const [mat, list] of geoms) {
    const g = mergeGeometries(list, false)!;
    for (const x of list) x.dispose();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, matFor(mat));
    mesh.name = `block-${mat}`; mesh.castShadow = o.shadows !== false; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    near.add(mesh);
    trianglesNear += g.index!.count / 3;
  }
  const buildMs = performance.now() - t0;

  // far: one baked facade box per distinct recipe, merged into one draw per distinct impostor atlas (≈ per recipe)
  const t1 = performance.now();
  const far = new THREE.Group(); far.name = 'block-far';
  let trianglesFar = 0;
  if (o.impostors !== false) {
    const bakes = new Map<string, Awaited<ReturnType<typeof bakeFacadeImpostor>>>();
    const baked = parts.filter((part) => built.some((b) => b.part === part && b.lot.impostor !== false));
    for (const part of baked) {
      const tmp = new THREE.Group();
      for (const prim of part.lods[0].prims) tmp.add(new THREE.Mesh(primGeometry(prim, THREE), matFor(prim.mat)));
      bakes.set(part.hash, await bakeFacadeImpostor(renderer, tmp, part.bounds));
      await new Promise((r) => setTimeout(r, 0));
      tmp.traverse((ob) => (ob as THREE.Mesh).geometry?.dispose());
    }
    for (const part of baked) {
      const list = built.filter((b) => b.part === part && b.lot.impostor !== false).map(({ lot }) => bakes.get(part.hash)!.geometry.clone().applyMatrix4(lotMatrix(lot, part)));
      const g = mergeGeometries(list, false)!;
      const mesh = new THREE.Mesh(g, bakes.get(part.hash)!.material);
      mesh.castShadow = o.shadows !== false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      far.add(mesh);
      trianglesFar += g.index!.count / 3;
    }
  }
  const bakeMs = performance.now() - t1;

  const group = new THREE.Group(); group.name = 'city-block';
  group.add(near, far);
  far.visible = false;
  const box = new THREE.Box3();
  near.children.forEach((c) => box.expandByObject(c));
  const centre = box.getCenter(new THREE.Vector3()), farFrom = o.farFrom ?? 320;
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  return {
    group, near, far, parts,
    stats: { buildings: built.length, unique: parts.length, draws: near.children.length, trianglesNear, trianglesFar, buildMs: Math.round(buildMs), bakeMs: Math.round(bakeMs) },
    update(cam) {
      if (!far.children.length) return;
      const isFar = cam.distanceTo(centre) - radius > farFrom;
      near.visible = !isFar; far.visible = isFar;
    },
    dispose() {
      group.traverse((ob) => (ob as THREE.Mesh).geometry?.dispose());
      for (const m of matCache.values()) m.dispose();
    },
  };
}
