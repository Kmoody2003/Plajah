/**
 * characterBridge.ts — bridges Plajah Build's Fashion & Cloth system (`services/soft/*`, `services/soft/drape/*`)
 * directly into the Plajah Holistic Character Rigger, Avatar Designer (`bodyContract`), and Character Forge (`forge58`).
 *
 * One source of truth for fabrics, sewing patterns, and XPBD cloth:
 *   1. Converts a character's `Measured` contract body or `HumanTune`/sliders (metres) → `BodyMeasures` (mm).
 *   2. Drafts every `plajah_build_pattern` / `sewformer_drape` garment in `PlajahCharacterDoc` via `SOFT_TEMPLATES`
 *      and `FABRICS` (linen, denim, jersey, poplin, satin, silk, wool, fleece, leather, etc.).
 *   3. Sets up multi-layer draping (`setupOutfit`) for CPU or WebGPU (`services/soft/drape/gpu.ts`) XPBD simulation.
 *   4. Converts settled `ClothModel` geometry (mm) back to character-space metres with distortion-free 2D pattern UVs
 *      and optional runtime `ClothSimSpec` export for `playkit/character/clothSim.ts`.
 */

import { SOFT_TEMPLATES, softDefaults, softTemplateById, type ParamValue, type Pattern } from '../patterns';
import { buildBody, measuresForSize, poseFor, type Body, type BodyMeasures, type Pose, type PoseName } from './avatar';
import { drapeSync, setupOutfit, simFor, type DrapeSetup } from './drape';
import { createGpuCloth } from './gpu';
import { FABRICS, defaultFabric, fabricById, type Fabric } from './fabrics';
import type { ClothModel } from './cloth';
import type { Measured } from '../../../playkit/avatar/bodyMeasure';
import type { ClothSimSpec } from '../../../playkit/character/clothSim';
import type { HolisticGarmentPiece, HumanTuneParams, PlajahCharacterDoc } from '../../../playkit/character/holisticRig';

/** All apparel templates provided by Plajah Build (`services/soft/patterns.ts`). */
export const BUILD_APPAREL_TEMPLATES = SOFT_TEMPLATES.filter((t) => t.kind === 'apparel');

/** All physical fabrics provided by Plajah Build (`services/soft/drape/fabrics.ts`). */
export const BUILD_FABRICS = FABRICS;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Choose the closest Plajah Build size chart code from chest girth (mm). */
export function closestSizeForChestMm(chestMm: number): string {
  const table: Array<[string, number]> = [
    ['XS', 840], ['S', 900], ['M', 980], ['L', 1060], ['XL', 1140], ['2XL', 1240], ['3XL', 1340],
  ];
  let best = 'M', bd = Infinity;
  for (const [size, c] of table) {
    const d = Math.abs(c - chestMm);
    if (d < bd) { bd = d; best = size; }
  }
  return best;
}

/**
 * Convert Plajah Body Contract measurements (`playkit/avatar/bodyMeasure.ts`, metres) into
 * Plajah Build `BodyMeasures` (millimetres) so sewing patterns and XPBD draping fit the exact avatar.
 */
export function bodyMeasuresFromContract(
  measured: Measured,
  sliders: Record<string, number> = {},
): BodyMeasures {
  const m = measured.measurements;
  const H = clamp((m.height ?? 1.72) * 1000, 950, 2250);
  const chest = clamp((m.chestGirth ?? 0.96) * 1000, 560, 1650);
  const waist = clamp((m.waistGirth ?? 0.80) * 1000, 480, 1550);
  const hip = clamp((m.hipGirth ?? 0.99) * 1000, 580, 1750);
  const shoulder = clamp((m.shoulderWidth ?? 0.42) * 1000, 240, 660);
  const neck = clamp((m.neckGirth ?? 0.37) * 1000, 220, 560);
  const head = clamp(((m.headHeight ?? 0.225) * 2.52) * 1000, 440, 660);
  const arm = clamp((m.armLength ?? 0.61) * 1000, 320, 900);
  const inseam = clamp((m.inseam ?? H * 0.00045) * 1000, 360, 1120);

  const fem = clamp(1 - (sliders.sex ?? 0.5), 0, 1);
  const mass = clamp(sliders.mass ?? 0.5, 0, 1);
  const muscle = clamp(sliders.muscle ?? 0.5, 0, 1);

  return {
    band: H < 1480 ? 'child' : 'adult',
    height: Math.round(H),
    chest: Math.round(chest),
    waist: Math.round(waist),
    hip: Math.round(hip),
    shoulder: Math.round(shoulder),
    neck: Math.round(neck),
    head: Math.round(head),
    arm: Math.round(arm),
    inseam: Math.round(inseam),
    shape: {
      bust: Math.round(fem * (18 + mass * 20)),
      belly: Math.round(Math.max(0, mass - 0.42) * 48 - muscle * 10),
      seat: Math.round((fem * 14 + mass * 16)),
      shoulderSlope: Math.round(20 - (muscle - 0.5) * 6),
    },
  };
}

/**
 * Derive Plajah Build `BodyMeasures` (mm) directly from Character Forge `HumanTune` + optional sliders
 * when draping before a full body mesh is measured.
 */
export function bodyMeasuresFromTune(
  tune: HumanTuneParams,
  sliders: Record<string, number> = {},
): BodyMeasures {
  const H = clamp(tune.height * 1000, 950, 2250);
  const scale = H / 1720;
  const fem = clamp(tune.sex, 0, 1);
  const w = clamp(tune.weight, 0, 1);
  const mus = clamp(tune.musculature, 0, 1);
  const build = clamp(tune.build, 0.75, 1.35);

  const chest = Math.round((890 + build * 70 + w * 220 + mus * 85 - fem * 35) * scale);
  const waist = Math.round((710 + w * 260 - fem * 75 - mus * 25) * scale);
  const hip = Math.round((900 + w * 230 + fem * 75 + mus * 20) * scale);
  const shoulder = Math.round((395 * build + mus * 28 - fem * 26) * scale);
  const neck = Math.round(chest * (0.37 - fem * 0.02 + mus * 0.02));
  const head = Math.round(565 + (H - 1700) * 0.05);
  const arm = Math.round(H * 0.355);
  const inseam = Math.round(H * (0.455 + (sliders.proportions ?? 0.5 - 0.5) * 0.02));

  return {
    band: H < 1480 ? 'child' : 'adult',
    height: Math.round(H),
    chest,
    waist,
    hip,
    shoulder,
    neck,
    head,
    arm,
    inseam,
    shape: {
      bust: Math.round(fem * (20 + w * 22)),
      belly: Math.round(Math.max(0, w - 0.4) * 52 - mus * 12),
      seat: Math.round(fem * 16 + w * 18),
      shoulderSlope: Math.round(20 - (mus - 0.5) * 6),
    },
  };
}

export interface CharacterOutfitDrape {
  measures: BodyMeasures;
  size: string;
  body: Body;
  garments: HolisticGarmentPiece[];
  patterns: Pattern[];
  fabrics: Fabric[];
  setup: DrapeSetup;
}

/**
 * Draft and prepare Plajah Build sewing patterns + multi-layer XPBD `DrapeSetup` for a holistic character.
 * Garments are sorted innermost-first (`layerOrder`) so base tees/leggings drape cleanly under hoodies/coats/skirts.
 */
export function setupCharacterBuildWardrobe(
  doc: PlajahCharacterDoc,
  opts: { measured?: Measured; pose?: Pose | PoseName; spacingMm?: number } = {},
): CharacterOutfitDrape | null {
  const buildGarments = doc.wardrobe.garments
    .filter((g) => (g.origin === 'plajah_build_pattern' || g.origin === 'sewformer_drape') && !!g.buildTemplateId)
    .slice()
    .sort((a, b) => (a.layerOrder ?? 1) - (b.layerOrder ?? 1));

  if (!buildGarments.length) return null;

  const measures = opts.measured
    ? bodyMeasuresFromContract(opts.measured, doc.anatomy.sliders)
    : bodyMeasuresFromTune(doc.anatomy.tune, doc.anatomy.sliders);
  const size = closestSizeForChestMm(measures.chest);
  const pose = typeof opts.pose === 'string' ? poseFor(opts.pose) : (opts.pose ?? poseFor('a-pose'));
  const body = buildBody(measures, pose);

  const patterns: Pattern[] = [];
  const fabrics: Fabric[] = [];
  const kept: HolisticGarmentPiece[] = [];

  for (const g of buildGarments) {
    const tpl = softTemplateById(g.buildTemplateId!);
    if (!tpl) continue;
    const defaults = softDefaults(tpl);
    // Use fitted darted fly-front waist for trousers unless explicitly overridden so slim waists stay anchored
    const fitDefaults: Record<string, ParamValue> = tpl.id === 'trousers'
      ? { waist: 'fly', fit: 'snug' }
      : {};
    const params: Record<string, ParamValue> = {
      ...defaults,
      ...fitDefaults,
      ...(g.buildParams ?? {}),
      size: (g.buildParams?.size as string | undefined) ?? size,
    };
    const pat = tpl.build(params);
    const baseFab = fabricById(g.fabricId) ?? defaultFabric('main', pat.kind);
    const fab: Fabric = g.colour ? { ...baseFab, colour: g.colour } : baseFab;
    patterns.push(pat);
    fabrics.push(fab);
    kept.push(g);
  }

  if (!patterns.length) return null;

  const setup = setupOutfit(patterns, {
    measures,
    pose,
    body,
    spacing: opts.spacingMm ?? 22,
    fabricFor: (gi) => (role) => (role === 'rib' ? (fabricById('rib') ?? fabrics[gi]) : fabrics[gi]),
  });

  // Pin waistband vertices on bottom garments (trousers / skirt / leggings) so gravity during initial
  // XPBD settling drapes legs cleanly without sliding waistbands off the hips into ankle piles.
  const model = setup.model;
  for (let gi = 0; gi < kept.length; gi++) {
    const g = kept[gi];
    if (g.slot !== 'bottom') continue;
    let maxY = -Infinity;
    for (let i = 0; i < model.n; i++) {
      if (model.garment[i] === gi) {
        const y = model.pos[i * 3 + 1];
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(maxY)) continue;
    const pinCutY = maxY - 26; // top 26 mm waistband belt line stays seated on waist
    for (let i = 0; i < model.n; i++) {
      if (model.garment[i] !== gi) continue;
      const pieceName = model.pieces[model.vPiece[i]]?.name ?? '';
      if (/waistband/i.test(pieceName) || model.pos[i * 3 + 1] >= pinCutY) {
        model.invMass[i] = 0;
      }
    }
  }

  return { measures, size, body, garments: kept, patterns, fabrics, setup };
}

export interface DrapedMeshBuffers {
  /** Vertex positions in metres (+Y up, +Z forward, matching `bodyContract` & `forge58`). */
  positions: Float32Array;
  /** Planar sewing-pattern UVs in metres (zero texture distortion; ideal for fabric weave & OmniFabric maps). */
  uvs: Float32Array;
  /** Triangle indices. */
  indices: Uint32Array;
  /** Per-piece submesh ranges so each garment/panel can carry its own Plajah Build fabric material. */
  pieces: Array<{
    id: string;
    name: string;
    fabricId: string;
    finish: Fabric['finish'];
    colour: string;
    v0: number;
    vn: number;
    triStart: number;
    triCount: number;
  }>;
}

/**
 * Convert a settled Plajah Build XPBD `ClothModel` (millimetres) into metre-space mesh buffers
 * ready to mount onto a Three.js character rig or export to glTF/VRM.
 */
export function clothModelToMetreMesh(model: ClothModel): DrapedMeshBuffers {
  const positions = new Float32Array(model.n * 3);
  for (let i = 0; i < model.n * 3; i++) positions[i] = model.pos[i] * 0.001; // mm -> metres

  const uvs = new Float32Array(model.n * 2);
  for (let i = 0; i < model.n * 2; i++) uvs[i] = model.rest2[i] * 0.001; // 1 UV unit = 1 metre of fabric

  const indices = new Uint32Array(model.tris);
  const pieces = model.pieces.map((p) => ({
    id: p.id,
    name: p.name,
    fabricId: p.fabric.id,
    finish: p.fabric.finish,
    colour: p.fabric.colour,
    v0: p.v0,
    vn: p.vn,
    triStart: p.t0 * 3,
    triCount: p.tn * 3,
  }));

  return { positions, uvs, indices, pieces };
}

export interface SettledWardrobeResult {
  buffers: DrapedMeshBuffers;
  backend: 'webgpu' | 'cpu';
  settledSeconds: number;
  simMs: number;
}

/**
 * Settle a prepared Plajah Build `CharacterOutfitDrape` onto the character body.
 * Prefers the WebGPU XPBD compute solver (`services/soft/drape/gpu.ts`) when WebGPU is present
 * and falls back to chunked non-blocking CPU XPBD steps so interactive UI stays responsive.
 */
export async function settleCharacterBuildWardrobe(
  draped: CharacterOutfitDrape,
  opts: {
    seconds?: number;
    preferWebGpu?: boolean;
    chunkFrames?: number;
    onProgress?: (pct: number) => void;
  } = {},
): Promise<SettledWardrobeResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const seconds = clamp(opts.seconds ?? 0.9, 0.15, 4.0);
  const frames = Math.max(6, Math.round(seconds * 60));
  const sim = simFor(draped.setup, { selfCollision: true });
  let backend: 'webgpu' | 'cpu' = 'cpu';

  if (opts.preferWebGpu !== false) {
    try {
      const gpu = await createGpuCloth(draped.setup.model, draped.setup.sdf, sim.o);
      if (gpu) {
        backend = 'webgpu';
        try {
          for (let f = 0; f < frames; f++) {
            await gpu.frame(1 / 60, f === frames - 1);
            if ((f & 7) === 0) opts.onProgress?.((f + 1) / frames);
          }
          gpu.syncTo(sim);
        } finally {
          gpu.destroy();
        }
      }
    } catch {
      backend = 'cpu';
    }
  }

  if (backend === 'cpu') {
    const chunk = Math.max(1, opts.chunkFrames ?? 6);
    for (let f = 0; f < frames; f++) {
      sim.frame(1 / 60);
      if ((f + 1) % chunk === 0 && f + 1 < frames) {
        opts.onProgress?.((f + 1) / frames);
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  }

  opts.onProgress?.(1);
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return {
    buffers: clothModelToMetreMesh(draped.setup.model),
    backend,
    settledSeconds: seconds,
    simMs: Math.round(elapsed),
  };
}

/** Synchronous settle helper for deterministic CLI / Node tests. */
export function settleCharacterBuildWardrobeSync(
  draped: CharacterOutfitDrape,
  seconds = 0.5,
): DrapedMeshBuffers {
  drapeSync(draped.setup, seconds);
  return clothModelToMetreMesh(draped.setup.model);
}

export interface TransferredSkinWeights {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

/**
 * Spatial-hash k-NN skinning weight transfer from the character's skinned body mesh (in bind pose, metres)
 * onto settled Plajah Build cloth vertices so draped sewing-pattern garments animate cleanly with
 * `bodyContract` and `forge58` skeletons during Walk/Run/Jump and export as rigged SkinnedMeshes.
 */
export function transferBodySkinWeightsToCloth(
  clothPositions: Float32Array,
  bodyPositions: Float32Array,
  bodySkinIndices: ArrayLike<number>,
  bodySkinWeights: ArrayLike<number>,
  opts: { cellSizeM?: number; kNearest?: number } = {},
): TransferredSkinWeights {
  const clothCount = Math.floor(clothPositions.length / 3);
  const bodyCount = Math.floor(bodyPositions.length / 3);
  const skinIndex = new Uint16Array(clothCount * 4);
  const skinWeight = new Float32Array(clothCount * 4);

  if (clothCount === 0 || bodyCount === 0) {
    for (let i = 0; i < clothCount; i++) skinWeight[i * 4] = 1;
    return { skinIndex, skinWeight };
  }

  const cell = Math.max(0.02, opts.cellSizeM ?? 0.08);
  const invCell = 1 / cell;
  const k = Math.max(1, Math.min(6, opts.kNearest ?? 3));

  const grid = new Map<string, number[]>();
  for (let b = 0; b < bodyCount; b++) {
    const cx = Math.floor(bodyPositions[b * 3] * invCell);
    const cy = Math.floor(bodyPositions[b * 3 + 1] * invCell);
    const cz = Math.floor(bodyPositions[b * 3 + 2] * invCell);
    const key = `${cx},${cy},${cz}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(b);
    else grid.set(key, [b]);
  }

  const bestIdx = new Int32Array(k);
  const bestDist2 = new Float32Array(k);
  const boneAcc = new Map<number, number>();

  for (let i = 0; i < clothCount; i++) {
    const px = clothPositions[i * 3];
    const py = clothPositions[i * 3 + 1];
    const pz = clothPositions[i * 3 + 2];
    const cx = Math.floor(px * invCell);
    const cy = Math.floor(py * invCell);
    const cz = Math.floor(pz * invCell);

    bestIdx.fill(-1);
    bestDist2.fill(Infinity);

    // Expanding shell search (1 -> 2 -> 4 cells), then exact fallback if garment floats far away.
    let found = 0;
    for (const r of [1, 2, 4]) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
            if (!bucket) continue;
            for (let bi = 0; bi < bucket.length; bi++) {
              const b = bucket[bi];
              const ddx = bodyPositions[b * 3] - px;
              const ddy = bodyPositions[b * 3 + 1] - py;
              const ddz = bodyPositions[b * 3 + 2] - pz;
              const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d2 >= bestDist2[k - 1]) continue;
              // Insert sorted
              let slot = k - 1;
              while (slot > 0 && d2 < bestDist2[slot - 1]) {
                bestDist2[slot] = bestDist2[slot - 1];
                bestIdx[slot] = bestIdx[slot - 1];
                slot--;
              }
              bestDist2[slot] = d2;
              bestIdx[slot] = b;
              if (found < k) found++;
            }
          }
        }
      }
      if (found >= k) break;
    }

    if (found === 0) {
      // Exact scan fallback for outlier verts
      for (let b = 0; b < bodyCount; b++) {
        const ddx = bodyPositions[b * 3] - px;
        const ddy = bodyPositions[b * 3 + 1] - py;
        const ddz = bodyPositions[b * 3 + 2] - pz;
        const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 < bestDist2[0]) {
          bestDist2[0] = d2;
          bestIdx[0] = b;
          found = 1;
        }
      }
    }

    boneAcc.clear();
    for (let s = 0; s < found; s++) {
      const b = bestIdx[s];
      if (b < 0) continue;
      const wDist = 1 / (Math.sqrt(bestDist2[s]) + 0.004);
      const base = b * 4;
      for (let c = 0; c < 4; c++) {
        const bw = Number(bodySkinWeights[base + c]) || 0;
        if (bw <= 1e-5) continue;
        const bone = Number(bodySkinIndices[base + c]) || 0;
        boneAcc.set(bone, (boneAcc.get(bone) ?? 0) + bw * wDist);
      }
    }

    const sorted = [...boneAcc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0;
    for (const [, w] of sorted) sum += w;
    const outBase = i * 4;
    if (sum <= 1e-8) {
      skinIndex[outBase] = 0;
      skinWeight[outBase] = 1;
    } else {
      for (let c = 0; c < sorted.length; c++) {
        skinIndex[outBase + c] = sorted[c][0];
        skinWeight[outBase + c] = sorted[c][1] / sum;
      }
    }
  }

  return { skinIndex, skinWeight };
}

/**
 * Sample a settled Plajah Build garment (`ClothModel`) into a compact runtime `ClothSimSpec` grid
 * for `playkit/character/clothSim.ts` (Era Clash 3D / Apex / Ravencrest <1 ms real-time cloth).
 */
export function exportClothSimGrid(
  model: ClothModel,
  fabric: Fabric,
  opts: {
    name?: string;
    material?: string;
    cols?: number;
    rows?: number;
    wrapU?: boolean;
    pinnedTopRows?: number;
  } = {},
): ClothSimSpec {
  const cols = Math.max(4, opts.cols ?? 12);
  const rows = Math.max(3, opts.rows ?? 8);
  const wrapU = opts.wrapU ?? true;
  const pinnedTopRows = Math.max(1, Math.min(rows - 1, opts.pinnedTopRows ?? 2));

  // Find bounding box & torso axis in metres
  let minY = Infinity, maxY = -Infinity, sumX = 0, sumZ = 0;
  for (let i = 0; i < model.n; i++) {
    const x = model.pos[i * 3] * 0.001;
    const y = model.pos[i * 3 + 1] * 0.001;
    const z = model.pos[i * 3 + 2] * 0.001;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumX += x;
    sumZ += z;
  }
  const cx = model.n ? sumX / model.n : 0;
  const cz = model.n ? sumZ / model.n : 0;
  const spanY = Math.max(0.05, maxY - minY);

  const points: number[] = new Array(cols * rows * 3).fill(0);
  const pin: number[] = new Array(cols * rows).fill(0);
  const maxDist: number[] = new Array(cols * rows).fill(0.08);

  // Sample nearest cloth vertex at each (angle, height) grid coordinate so hem & waist folds transfer faithfully
  for (let r = 0; r < rows; r++) {
    const vNorm = r / Math.max(1, rows - 1); // 0 = top (shoulders/waist), 1 = bottom hem
    const targetY = maxY - vNorm * spanY;
    for (let c = 0; c < cols; c++) {
      const theta = (c / cols) * Math.PI * 2;
      const dirX = Math.cos(theta);
      const dirZ = Math.sin(theta);

      let bestI = 0;
      let bestScore = Infinity;
      for (let i = 0; i < model.n; i++) {
        const vx = model.pos[i * 3] * 0.001;
        const vy = model.pos[i * 3 + 1] * 0.001;
        const vz = model.pos[i * 3 + 2] * 0.001;
        const dy = vy - targetY;
        const rx = vx - cx;
        const rz = vz - cz;
        const len = Math.hypot(rx, rz) || 1;
        const angPenalty = 1 - (rx * dirX + rz * dirZ) / len; // 0 when aligned, 2 when opposite
        const score = dy * dy * 16 + angPenalty * 0.08;
        if (score < bestScore) {
          bestScore = score;
          bestI = i;
        }
      }

      const idx = r * cols + c;
      points[idx * 3] = model.pos[bestI * 3] * 0.001;
      points[idx * 3 + 1] = model.pos[bestI * 3 + 1] * 0.001;
      points[idx * 3 + 2] = model.pos[bestI * 3 + 2] * 0.001;
      pin[idx] = r < pinnedTopRows ? 1 : 0;
      // Tether allows natural hem swing while preventing fast animation tear-away
      maxDist[idx] = r < pinnedTopRows ? 0.005 : Math.round((0.025 + vNorm * 0.11) * 1000) / 1000;
    }
  }

  const phys = fabricToRuntimeClothParams(fabric);
  return {
    name: opts.name ?? `plajah_build_${fabric.id}`,
    material: opts.material ?? `plajah_build_${fabric.id}`,
    cols,
    rows,
    wrapU,
    points,
    pin,
    maxDist,
    drive: phys.drive,
    stretch: phys.stretch,
    bend: phys.bend,
    damping: phys.damping,
    radius: phys.radius,
  };
}

/** Map a Plajah Build `Fabric` into `playkit/character/clothSim.ts` XPBD stiffness/damping compliance values. */
export function fabricToRuntimeClothParams(fabric: Fabric): {
  stretch: number;
  bend: number;
  damping: number;
  drive: number;
  radius: number;
} {
  // Higher stretch% or lower bending rigidity -> higher XPBD compliance (softer cloth)
  const avgStretch = (fabric.stretchWarp + fabric.stretchWeft) * 0.5;
  const stretch = Math.round(clamp(1e-7 + avgStretch * 1.2e-6, 1e-7, 1.5e-4) * 1e7) / 1e7;
  const bend = Math.round(clamp(0.002 / Math.max(0.02, fabric.bend), 0.0004, 0.08) * 1e5) / 1e5;
  const damping = Math.round(clamp(0.03 + fabric.friction * 0.09, 0.02, 0.14) * 1000) / 1000;
  const drive = Math.round(clamp(0.08 + Math.min(1, fabric.bend) * 0.18, 0.06, 0.32) * 1000) / 1000;
  const radius = Math.round(clamp((fabric.thickness * 0.001) + 0.004, 0.004, 0.015) * 10000) / 10000;
  return { stretch, bend, damping, drive, radius };
}

/** Convenience: draft a single Plajah Build garment for a standard size string (used in quick previews & tests). */
export function quickBuildGarment(
  templateId: string,
  fabricId: string,
  size = 'M',
  colour?: string,
): { pattern: Pattern; fabric: Fabric; measures: BodyMeasures } | null {
  const tpl = softTemplateById(templateId);
  if (!tpl) return null;
  const params = { ...softDefaults(tpl), size };
  const pattern = tpl.build(params);
  const base = fabricById(fabricId) ?? defaultFabric('main', pattern.kind);
  return { pattern, fabric: colour ? { ...base, colour } : base, measures: measuresForSize(size) };
}
