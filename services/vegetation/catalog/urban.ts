// Urban and park trees for city worlds (Apex's Ironport first) — docs/plajah-3d-asset-pipeline.md §5.
//
// Same grower, mesher, materials, LODs and impostors as every other Plajah species; what's new is that the bark and the
// leaf-cluster atlas come from the material library (playkit/materials: `bark`, `leaf`) rather than cut from art. Both are
// CC0 photographs with the code-made maps as fallback: the bark a Poly Haven scan (bark_brown_02), the leaf atlas 16
// twig sprays composed from ambientCG's photographed leaves (LeafSet024, LeafSet001) by
// scripts/materials-ingest-leaves.mjs. Crowns are the classic street-tree forms: a tall ovate linden for sidewalk pits, a
// broad rounded park tree, and a narrow columnar one for tight streets. Shapes are generic (no reference art yet), so
// provenance.scores stays empty until a species sheet exists to fit them to.
import type { TreeSpecies } from '../species';
import { generateMaterial } from '../../../playkit/materials/texgen';
import { materialMaps } from '../../../playkit/materials/library';
import { mapTextures } from '../../../playkit/materials/tsl';
import { provideTexture } from '../trees/material';

const LEAF = 'gen:leaf', BARK = 'gen:bark', BARK_N = 'gen:bark-n';
const common = {
  branches: { pipe: 2.35, tipRadius: 0.012 },
  wind: { trunk: 0.14, branch: 0.5, flutter: 0.75 },
  provenance: { art: [], textures: [{ file: 'gen:leaf', source: 'https://ambientcg.com/view?id=LeafSet024 + LeafSet001 (texgen.ts fallback)', licence: 'CC0' }, { file: 'gen:bark', source: 'https://polyhaven.com/a/bark_brown_02 (texgen.ts fallback)', licence: 'CC0' }] },
};

export const URBAN_LINDEN: TreeSpecies = {
  kind: 'tree', id: 'urban-linden', name: 'Street linden', height: 12,
  trunk: { crownBase: 0.3, radius: 0.2, flare: 1.4, lean: 0.015, wobble: 0.25, twist: 0, roots: 0, rootReach: 1, furrow: 0.04, gnarl: 0.03 },
  crown: {
    profile: [{ y: 0.28, r: 0.08 }, { y: 0.38, r: 0.22 }, { y: 0.5, r: 0.3 }, { y: 0.62, r: 0.32 }, { y: 0.74, r: 0.29 }, { y: 0.85, r: 0.22 }, { y: 0.94, r: 0.12 }, { y: 1, r: 0.03 }],
    depthScale: 1, attractors: 1300, kill: 0.55, influence: 2.8, step: 0.42, gravitropism: 0.18, limbs: 4,
  },
  leaves: { atlas: LEAF, cells: [4, 4], perTip: 4, inner: 0.55, size: 1.0, sizeJitter: 0.3, tint: 0xffffff, transmission: 0x82955a },
  bark: { map: BARK, normal: BARK_N, tint: 0xf2ece2 },
  ...common,
};

export const PARK_ROUND: TreeSpecies = {
  kind: 'tree', id: 'park-round', name: 'Park shade tree (rounded)', height: 15,
  trunk: { crownBase: 0.26, radius: 0.32, flare: 1.6, lean: 0.03, wobble: 0.4, twist: 0.1, roots: 0, rootReach: 1, furrow: 0.06, gnarl: 0.06 },
  crown: {
    profile: [{ y: 0.24, r: 0.1 }, { y: 0.34, r: 0.3 }, { y: 0.46, r: 0.4 }, { y: 0.6, r: 0.43 }, { y: 0.74, r: 0.39 }, { y: 0.86, r: 0.29 }, { y: 0.95, r: 0.15 }, { y: 1, r: 0.04 }],
    depthScale: 0.95, attractors: 1700, kill: 0.6, influence: 3.1, step: 0.48, gravitropism: 0.12, limbs: 5,
  },
  leaves: { atlas: LEAF, cells: [4, 4], perTip: 4, inner: 0.6, size: 1.1, sizeJitter: 0.32, tint: 0xf2f6ea, transmission: 0x7c934c },
  bark: { map: BARK, normal: BARK_N, tint: 0xf2ece2 },
  ...common,
};

export const STREET_COLUMNAR: TreeSpecies = {
  kind: 'tree', id: 'street-columnar', name: 'Columnar street tree', height: 11,
  trunk: { crownBase: 0.22, radius: 0.16, flare: 1.3, lean: 0, wobble: 0.15, twist: 0, roots: 0, rootReach: 1, furrow: 0.03, gnarl: 0.02 },
  crown: {
    profile: [{ y: 0.2, r: 0.06 }, { y: 0.3, r: 0.15 }, { y: 0.45, r: 0.19 }, { y: 0.62, r: 0.2 }, { y: 0.78, r: 0.17 }, { y: 0.9, r: 0.11 }, { y: 1, r: 0.03 }],
    depthScale: 1, attractors: 900, kill: 0.5, influence: 2.4, step: 0.38, gravitropism: 0.35, limbs: 3,
  },
  leaves: { atlas: LEAF, cells: [4, 4], perTip: 4, inner: 0.5, size: 0.9, sizeJitter: 0.25, tint: 0xe8f0dc, transmission: 0x80925a },
  bark: { map: BARK, normal: BARK_N, tint: 0xf2ece2 },
  ...common,
};

export const URBAN_TREES = [URBAN_LINDEN, PARK_ROUND, STREET_COLUMNAR];

/**
 * Generate (or read from the cache) the bark and leaf maps and hand them to the tree materials. Await before building a
 * Forest of these species. `sync` generates on this thread (node, or when there are no workers).
 */
export async function prepareUrbanTrees(tier: 'low' | 'high' = 'high', sync = false): Promise<void> {
  const [leaf, bark] = sync ? [generateMaterial('leaf'), generateMaterial('bark')] : await Promise.all([materialMaps('leaf', tier), materialMaps('bark', tier)]);
  const lt = mapTextures(leaf), bt = mapTextures(bark);
  provideTexture(LEAF, lt.map);
  provideTexture(BARK, bt.map);
  provideTexture(BARK_N, bt.nrm);
}
