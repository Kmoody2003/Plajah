// services/argilla/archTowerModeler.ts
//
// Argilla 3D Modeler & Plajah Build Studio Bridge for Architectural Towers.
// Showcases Plajah's own 3D Modeler (Argilla PolyMesh), Parts Engine (playkit/parts),
// and Plajah Build Studio by converting any validated Ironport tower directly into:
//   1. Argilla PolyMesh (for interactive vertex/edge/face beveling, extruding & sculpting in ModelingRoom)
//   2. Deterministic glTF 2.0 binary (.glb) + PartManifest (playkit/parts/export.ts)
//   3. Plajah Build Studio 3D Project JSON (services/build/studio/project.ts)

import { buildPart, type BuiltPart } from '../../playkit/parts/build';
import { exportGlb, makeManifest, type PartManifest } from '../../playkit/parts/export';
import { validatePart, type Report } from '../../playkit/parts/validate';
import type { GpuTier, PartRecipe } from '../../playkit/parts/types';
import { compact, type PolyMesh, type V3 } from './poly/polyMesh';
import { blankProject, type StudioProject } from '../build/studio/project';

export interface ArgillaTowerBuildResult {
  part: BuiltPart;
  report: Report;
  manifest: PartManifest;
  aboveGradeTris: number;
  subterraneanTris: number;
  aboveGradeDraws: number;
  buildMs: number;
}

/**
 * Build and validate a tower through Plajah's native geometry pipeline, splitting telemetry
 * cleanly between above-grade architectural massing and engineered subterranean foundations.
 */
export function buildAndValidateTower(
  recipe: PartRecipe,
  tier: GpuTier = 'low',
): ArgillaTowerBuildResult {
  const t0 = performance.now();
  const part = buildPart(recipe, { tier });
  const report = validatePart(part);
  const manifest = makeManifest(part, report);
  const buildMs = Math.round(performance.now() - t0);

  let aboveGradeTris = 0;
  let subterraneanTris = 0;
  const aboveMats = new Set<string>();
  for (const prim of part.lods[0].prims) {
    const triCount = prim.indices.length / 3;
    if (prim.group === 'subterranean') {
      subterraneanTris += triCount;
    } else {
      aboveGradeTris += triCount;
      aboveMats.add(prim.mat);
    }
  }

  return {
    part,
    report,
    manifest,
    aboveGradeTris,
    subterraneanTris,
    aboveGradeDraws: aboveMats.size,
    buildMs,
  };
}

/**
 * Convert a built Plajah tower (optionally including or excluding subterranean foundation geometry)
 * into an editable Argilla PolyMesh for Argilla's Modeling Room.
 */
export function towerPartToArgillaPolyMesh(
  part: BuiltPart,
  opts: { lod?: number; includeSubterranean?: boolean } = {},
): PolyMesh {
  const lod = part.lods[Math.min(opts.lod ?? 0, part.lods.length - 1)];
  const verts: V3[] = [];
  const faces: number[][] = [];

  for (const prim of lod.prims) {
    if (opts.includeSubterranean === false && prim.group === 'subterranean') continue;
    const base = verts.length;
    for (let i = 0; i < prim.positions.length; i += 3) {
      verts.push([prim.positions[i], prim.positions[i + 1], prim.positions[i + 2]]);
    }
    for (let i = 0; i < prim.indices.length; i += 3) {
      faces.push([base + prim.indices[i], base + prim.indices[i + 1], base + prim.indices[i + 2]]);
    }
  }
  return compact({ verts, faces });
}

/** Export a Plajah-built tower to a deterministic binary glTF 2.0 (.glb) buffer + manifest. */
export function exportTowerToGlb(
  recipe: PartRecipe,
  tier: GpuTier = 'high',
): { glb: Uint8Array; manifest: PartManifest; report: Report } {
  const res = buildAndValidateTower(recipe, tier);
  const glb = exportGlb(res.part, res.manifest);
  return { glb, manifest: res.manifest, report: res.report };
}

/**
 * Convert a tower blueprint into a Plajah Build Studio 3D project (massing tiers + podium +
 * subterranean mat & caissons scaled to printable architectural model millimetres at 1:500 scale!).
 */
export function exportTowerToBuildStudioProject(
  title: string,
  recipe: PartRecipe,
  scaleRatio = 500,
): StudioProject {
  const proj = blankProject('3d', `${title} (1:${scaleRatio} Scale Model)`);
  proj.audience = 'adults';
  proj.scene.units = 'mm';
  proj.scene.grid = 2;

  const mm = (metres: number) => +((metres * 1000) / scaleRatio).toFixed(2);
  const p = recipe.params;
  const W = typeof p.width === 'number' ? p.width : 32;
  const D = typeof p.depth === 'number' ? p.depth : 28;
  const floors = typeof p.floors === 'number' ? p.floors : 30;
  const floorH = typeof p.floorH === 'number' ? p.floorH : 3.7;
  const podiumFloors = typeof p.podiumFloors === 'number' ? p.podiumFloors : 2;
  const podiumH = typeof p.podiumH === 'number' ? p.podiumH : 5.6;
  const tiers = typeof p.tiers === 'number' ? p.tiers : 3;
  const setback = typeof p.setbackRatio === 'number' ? p.setbackRatio : 0.78;
  const basementLevels = typeof p.basementLevels === 'number' ? p.basementLevels : 3;
  const spireH = typeof p.spireH === 'number' ? p.spireH : 0;

  let seq = 1;
  const shapes: StudioProject['scene']['shapes'] = [];
  const subH = basementLevels * 3.4 + 2.0;

  // Subterranean foundation plinth (sits on build plate z=0 in mm)
  shapes.push({
    id: `sh_${seq++}`,
    name: 'Foundation Mat & Basements',
    kind: 'box',
    hole: false,
    color: '#64748b',
    pos: [0, 0, mm(subH * 0.5)],
    rot: [0, 0, 0],
    size: [mm(W), mm(D), mm(subH)],
  });

  // Podium
  const podH = podiumH + Math.max(0, podiumFloors - 1) * floorH;
  let zCur = subH;
  shapes.push({
    id: `sh_${seq++}`,
    name: 'Street Podium',
    kind: 'box',
    hole: false,
    color: '#c8b99e',
    pos: [0, 0, mm(zCur + podH * 0.5)],
    rot: [0, 0, 0],
    size: [mm(W), mm(D), mm(podH)],
  });
  zCur += podH;

  // Stepped tower shaft tiers
  const shaftH = Math.max(12, (floors - podiumFloors) * floorH);
  const tierH = shaftH / Math.max(1, tiers);
  let tw = W * 0.9;
  let td = D * 0.9;
  for (let t = 0; t < tiers; t++) {
    shapes.push({
      id: `sh_${seq++}`,
      name: `Tower Tier ${t + 1}`,
      kind: 'box',
      hole: false,
      color: t % 2 === 0 ? '#60a5fa' : '#93c5fd',
      pos: [0, 0, mm(zCur + tierH * 0.5)],
      rot: [0, 0, 0],
      size: [mm(tw), mm(td), mm(tierH)],
    });
    zCur += tierH;
    tw *= setback;
    td *= setback;
  }

  // Optional spire cone
  if (spireH >= 5) {
    shapes.push({
      id: `sh_${seq++}`,
      name: 'Crown Spire',
      kind: 'cone',
      hole: false,
      sides: 16,
      color: '#d8dee6',
      pos: [0, 0, mm(zCur + spireH * 0.5)],
      rot: [0, 0, 0],
      size: [mm(Math.max(2, Math.min(tw, td) * 0.2)), mm(Math.max(2, Math.min(tw, td) * 0.2)), mm(spireH)],
    });
  }

  proj.scene.shapes = shapes;
  return proj;
}
