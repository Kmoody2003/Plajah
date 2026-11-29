// Props from a kit: the Studio's procedural pipelines (vegetation, hard surface) as pick-and-make pieces for
// the Props room. Pure: returns a mesh with normals, ready to preview and to write as a GLB.

import { compileVegetationSpecies, VEGETATION_SPECIES_CATALOG } from '../pipelines/vegetationPipeline';
import { compileHardSurfaceAssembly, type HardSurfaceBrief } from '../pipelines/architecturePipeline';
import { computeSmoothNormals } from '../compiler/retopoLod';
import type { IndexedTriMesh } from '../compiler/schema';

export interface KitPiece { id: string; name: string; group: 'Trees and plants' | 'Hard surface'; blurb: string }

const TITLE = (id: string) => id.replace(/^cf-/, 'Cyber forest ').replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());

const HARD: (HardSurfaceBrief & { blurb: string })[] = [
  { id: 'hs-cart', name: 'Hand cart', kind: 'vehicle', material: 'wood', accentMaterial: 'iron', dimensionsM: [1.6, 1.1, 1.0], blurb: 'A wooden cart with iron fittings and turning wheels.' },
  { id: 'hs-pump', name: 'Water pump', kind: 'machine', material: 'iron', accentMaterial: 'brass', dimensionsM: [0.6, 1.4, 0.6], blurb: 'A cast-iron pump with a moving handle.' },
  { id: 'hs-bench', name: 'Bench', kind: 'furniture', material: 'wood', dimensionsM: [1.8, 0.5, 0.45], blurb: 'A simple wooden bench.' },
  { id: 'hs-lantern', name: 'Hand lantern', kind: 'tool', material: 'brass', accentMaterial: 'glass', dimensionsM: [0.25, 0.4, 0.25], blurb: 'A brass lantern with a glass chimney.' },
];

/**
 * What the Props room offers. Hard-surface pieces are NOT listed yet: compileHardSurfaceAssembly makes a single
 * lathe-turned shape (a 'cart' is a grey capsule), far below the current-gen bar (memory feedback_rift_current_gen).
 * They come back when that pipeline builds real parts. Trees are untextured block-out shapes for now.
 */
export const KIT_PIECES: KitPiece[] = [
  ...Object.keys(VEGETATION_SPECIES_CATALOG).map(id => ({ id, name: TITLE(id), group: 'Trees and plants' as const, blurb: `A ${VEGETATION_SPECIES_CATALOG[id].biome.replace(/-/g, ' ')} tree, grown from its species rules. Each seed grows a different one. Untextured, for blocking out a level.` })),
];

/** Hard-surface briefs, kept for when the pipeline is good enough to list (see above). */
export const HARD_SURFACE_PENDING = HARD.map(h => h.id);

/** Grow or build one piece. `seed` varies trees; hard surface ignores it. */
export function buildKitPiece(id: string, seed = 1): { name: string; mesh: IndexedTriMesh & { normals: Float32Array } } {
  const hard = HARD.find(h => h.id === id);
  const raw: IndexedTriMesh = hard ? compileHardSurfaceAssembly(hard).mesh : compileVegetationSpecies(id, seed).lod0Mesh;
  const normals = raw.normals && raw.normals.length === raw.positions.length ? raw.normals : computeSmoothNormals(raw);
  return { name: hard ? hard.name : `${TITLE(id)} (seed ${seed})`, mesh: { ...raw, normals } };
}
