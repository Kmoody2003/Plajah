/**
 * exportCharacter.ts — Holistic Character Rigger Export Pipeline (Pure TypeScript, zero DOM/Three.js).
 *
 * Produces all unified shipping artifacts from one `PlajahCharacterDoc` (`plajah.character/2`):
 *   1. Export Readiness Gates (`evaluateExportReadiness`): checks contract, wardrobe, 2D parity, voice, and AI honesty.
 *   2. VRM 1.0 Humanoid + 52 ARKit Expression metadata (`buildVrmHumanoidExtension`) for `.glb` / `.vrm` bundles.
 *   3. Character Forge runtime extras (`buildForgeExtrasPayload`) embedding `extras.forge.cloth` (`ClothSimSpec[]`),
 *      SDF muscle flags, DQS flag, and bearing directly into exported GLBs for Era Clash 3D / Apex / Ravencrest.
 *   4. Standalone 2D Layered Mesh Rig Bundle (`build2DRigBundle`, schema `plajah.rig2d/1`) consumable by
 *      Fabula Anima FK/IK, VTuber Puppet2D, and 2D games with synchronized voice + foley metadata.
 */

import { BONE_BY_NAME } from '../../playkit/avatar/bodyContract';
import {
  buildHolisticSystemPrompt,
  validateHolisticCharacter,
  type PlajahCharacterDoc,
  type Rig2DLayerSpec,
} from '../../playkit/character/holisticRig';
import type { ClothSimSpec } from '../../playkit/character/clothSim';
import { fabricById } from '../soft/drape/fabrics';

export interface ExportGateCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface ExportReadinessReport {
  ready: boolean;
  score: number;
  checks: ExportGateCheck[];
}

export interface VrmHumanoidMetadata {
  specVersion: '1.0';
  meta: {
    name: string;
    authors: string[];
    licenseUrl: string;
    avatarPermission: 'onlyAuthor' | 'everyone';
  };
  humanBones: Record<string, { node: string }>;
  expressions: Record<string, { arkitChannel: string; weight: number }[]>;
}

export interface ForgeExtrasPayload {
  schema: 'plajah.forge.extras/2';
  /** Compatible with `playkit/character/forgeRig.ts` (`ForgeExtras`). */
  version: number;
  height: number;
  springs: Array<{ bones: string[]; stiffness: number; drag: number; gravity: number; radius: number; maxAngle?: number }>;
  capsules: Array<{ bone: string; a: [number, number, number]; b: [number, number, number]; r: number }>;
  drivers: Array<Record<string, unknown>>;
  twists: Array<Record<string, unknown>>;
  grips: Record<string, Record<string, [number, number, number, number]>>;
  hold: Record<string, string>;
  contract: PlajahCharacterDoc['anatomy']['contract'];
  tune: PlajahCharacterDoc['anatomy']['tune'];
  bearing?: PlajahCharacterDoc['anatomy']['bearing'];
  muscleCorrectives: boolean;
  dualQuaternionSkinning: boolean;
  softTissue: PlajahCharacterDoc['anatomy']['softTissue'];
  livingSkin: PlajahCharacterDoc['face']['livingSkin'];
  cloth: ClothSimSpec[];
  wardrobeSummary: Array<{
    id: string;
    name: string;
    origin: string;
    templateId?: string;
    fabricId: string;
    colour?: string;
    sim: string;
  }>;
}

export interface Rig2DBoneNode {
  name: string;
  parent: string | null;
  anchor: [number, number];
  length: number;
}

export interface Holistic2DRigBundle {
  schema: 'plajah.rig2d/1';
  characterId: string;
  name: string;
  exportedAt: string;
  sourceSchema: PlajahCharacterDoc['schema'];
  canvas: { width: number; height: number };
  skeleton2d: Rig2DBoneNode[];
  layers: Rig2DLayerSpec[];
  arkitTo2D: {
    jawOpen: { target: 'mouth'; property: 'scaleY'; gain: number };
    mouthSmile: { target: 'mouth'; property: 'curve'; gain: number };
    eyeBlinkLeft: { target: 'eye_l'; property: 'squashY'; gain: number };
    eyeBlinkRight: { target: 'eye_r'; property: 'squashY'; gain: number };
    headYaw: { target: 'head'; property: 'parallaxX'; gain: number };
  };
  palette: { skin: string; hair: string; primaryCloth: string };
  voice: {
    engine: string;
    ttsProvider: string;
    kokoroFallbackId: string;
    rate: number;
    pitch: number;
    bargeInMs: number;
    foley: PlajahCharacterDoc['voice']['foley'];
  };
  personaPrompt: string;
}

/** Run comprehensive export readiness checks across 3D, Plajah Build Cloth, 2D, Voice, and Persona. */
export function evaluateExportReadiness(
  doc: PlajahCharacterDoc,
  opts: { mountedClothSpecs?: readonly ClothSimSpec[] } = {},
): ExportReadinessReport {
  const checks: ExportGateCheck[] = [];

  // 1. Schema validation
  const issues = validateHolisticCharacter(doc);
  checks.push({
    id: 'schema_contract',
    label: 'Holistic Schema (plajah.character/2)',
    status: issues.length === 0 ? 'pass' : 'fail',
    detail: issues.length === 0 ? 'Document structure and bounds valid.' : issues.join('; '),
  });

  // 2. Unified Skeleton Contract
  const knownContract = doc.anatomy.contract === 'bodyContract_v2' || doc.anatomy.contract === 'forge58';
  checks.push({
    id: 'skeleton_unity',
    label: 'Unified 62-Joint Skeleton Contract',
    status: knownContract ? 'pass' : 'warn',
    detail: knownContract
      ? `Mapped bidirectionally across ${doc.anatomy.contract} ↔ forge58 ↔ MHR.`
      : `Custom skeleton (${doc.anatomy.contract}); retargeting uses nearest-name fallback.`,
  });

  // 3. Plajah Build Wardrobe & Fabric calibration
  const validFabrics = doc.wardrobe.garments.every((g) => !g.fabricId || !!fabricById(g.fabricId));
  const hasWardrobe = doc.wardrobe.garments.length > 0 || !!doc.wardrobe.forgeKitPreset;
  const clothSpecsCount = opts.mountedClothSpecs?.length ?? 0;
  checks.push({
    id: 'wardrobe_cloth',
    label: 'Plajah Build Fashion & Cloth Physics',
    status: !validFabrics ? 'fail' : hasWardrobe ? 'pass' : 'warn',
    detail: !validFabrics
      ? 'One or more garments reference an unknown fabricId.'
      : hasWardrobe
        ? `${doc.wardrobe.garments.length} garment(s) calibrated (${clothSpecsCount} runtime ClothSim grid(s) ready).`
        : 'No Plajah Build pattern or Forge kit selected (naked base mesh export).',
  });

  // 4. 2D Medium Layer Parity
  if (doc.mediums.mode2d) {
    const validBones = doc.rig2d.layers.every((l) => BONE_BY_NAME.has(l.bone));
    const enoughLayers = doc.rig2d.layers.length >= 5;
    checks.push({
      id: 'rig2d_parity',
      label: '2D Layered Mesh Rig Parity',
      status: validBones && enoughLayers ? 'pass' : validBones ? 'warn' : 'fail',
      detail: validBones
        ? `${doc.rig2d.layers.length} depth-ordered layers bound to canonical bodyContract bones.`
        : 'One or more 2D layers reference a non-canonical bone name.',
    });
  } else {
    checks.push({
      id: 'rig2d_parity',
      label: '2D Layered Mesh Rig Parity',
      status: 'pass',
      detail: '2D medium disabled for this character (3D-only build).',
    });
  }

  // 5. Voice & Foley Readiness
  const bargeOk = doc.voice.bargeInMs >= 60 && doc.voice.bargeInMs <= 600;
  checks.push({
    id: 'voice_foley',
    label: 'Full-Duplex Voice & Physical Foley',
    status: bargeOk && !!doc.voice.kokoroFallbackId ? 'pass' : 'warn',
    detail: `${doc.voice.engine} (${doc.voice.ttsProvider} / fallback ${doc.voice.kokoroFallbackId}) · foley: ${doc.voice.foley.clothRustleProfile}.`,
  });

  // 6. Honest-AI Persona Guardrail
  const prompt = buildHolisticSystemPrompt(doc);
  const honest = prompt.toLowerCase().includes('fictional ai character');
  checks.push({
    id: 'honest_ai_persona',
    label: 'Living Personality & Honest-AI Disclosure',
    status: honest ? 'pass' : 'fail',
    detail: honest
      ? `Compiled prompt ready (${prompt.length} chars, archetype "${doc.personality.archetype}").`
      : 'System prompt missing honest-AI disclosure.',
  });

  // 7. Closed-Loop Character Sheet / Video Accuracy Gate (≥98% target when reference artwork is attached)
  const hasRefSource = Boolean(
    doc.sources.photo || doc.sources.portrait || doc.sources.turnaround || doc.sources.headSheet || doc.sources.video,
  );
  if (doc.accuracy) {
    const acc = doc.accuracy;
    const status = acc.passesGate ? 'pass' : acc.overallPct >= 88 ? 'warn' : 'fail';
    const topIssue = acc.diagnostics[0]?.message;
    checks.push({
      id: 'sheet_accuracy_gate',
      label: `Sheet & Video Fidelity Gate (${acc.targetPct}%)`,
      status,
      detail: acc.passesGate
        ? `${acc.overallPct.toFixed(1)}% verified across ${acc.viewsVerified.join(', ')} (sil ${acc.silhouettePct}%, color ${acc.colorPct}%).`
        : `${acc.overallPct.toFixed(1)}% vs ${acc.targetPct}% gate${topIssue ? ` — ${topIssue}` : ''}`,
    });
  } else if (hasRefSource) {
    checks.push({
      id: 'sheet_accuracy_gate',
      label: 'Sheet & Video Fidelity Gate (98%)',
      status: 'warn',
      detail: 'Reference artwork attached, but closed-loop multi-view verification has not run yet.',
    });
  }

  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  const score = Math.max(0, Math.round(((checks.length - failed - warned * 0.35) / checks.length) * 100));
  return { ready: failed === 0, score, checks };
}

/** Build canonical VRM 1.0 humanoid bone map & expression presets for GLB/VRM export metadata. */
export function buildVrmHumanoidExtension(doc: PlajahCharacterDoc): VrmHumanoidMetadata {
  const humanBones: Record<string, { node: string }> = {};
  for (const name of BONE_BY_NAME.keys()) {
    // VRM 1.0 excludes twist helper leaves from the standard humanBones table.
    if (/Twist$/.test(name)) continue;
    humanBones[name] = { node: name };
  }

  return {
    specVersion: '1.0',
    meta: {
      name: doc.name || 'Plajah Character',
      authors: ['Plajah Holistic Character Rigger'],
      licenseUrl: 'https://vrm.dev/licenses/1.0/',
      avatarPermission: doc.personality.accountEnabled ? 'everyone' : 'onlyAuthor',
    },
    humanBones,
    expressions: {
      happy: [{ arkitChannel: 'mouthSmileLeft', weight: 1 }, { arkitChannel: 'mouthSmileRight', weight: 1 }],
      angry: [{ arkitChannel: 'browDownLeft', weight: 1 }, { arkitChannel: 'browDownRight', weight: 1 }],
      sad: [{ arkitChannel: 'browInnerUp', weight: 0.9 }, { arkitChannel: 'mouthFrownLeft', weight: 0.8 }, { arkitChannel: 'mouthFrownRight', weight: 0.8 }],
      surprised: [{ arkitChannel: 'eyeWideLeft', weight: 1 }, { arkitChannel: 'eyeWideRight', weight: 1 }, { arkitChannel: 'jawOpen', weight: 0.35 }],
      aa: [{ arkitChannel: 'jawOpen', weight: 0.85 }],
      ih: [{ arkitChannel: 'mouthStretchLeft', weight: 0.6 }, { arkitChannel: 'mouthStretchRight', weight: 0.6 }],
      ou: [{ arkitChannel: 'mouthPucker', weight: 0.85 }],
      ee: [{ arkitChannel: 'mouthSmileLeft', weight: 0.45 }, { arkitChannel: 'mouthSmileRight', weight: 0.45 }, { arkitChannel: 'jawOpen', weight: 0.25 }],
      oh: [{ arkitChannel: 'mouthFunnel', weight: 0.8 }, { arkitChannel: 'jawOpen', weight: 0.5 }],
      blink: [{ arkitChannel: 'eyeBlinkLeft', weight: 1 }, { arkitChannel: 'eyeBlinkRight', weight: 1 }],
      blinkLeft: [{ arkitChannel: 'eyeBlinkLeft', weight: 1 }],
      blinkRight: [{ arkitChannel: 'eyeBlinkRight', weight: 1 }],
    },
  };
}

/** Build the `extras.forge` payload embedded inside exported 3D GLBs for Era Clash 3D / Apex / Ravencrest. */
export function buildForgeExtrasPayload(
  doc: PlajahCharacterDoc,
  clothSpecs: readonly ClothSimSpec[] = [],
): ForgeExtrasPayload {
  return {
    schema: 'plajah.forge.extras/2',
    version: 2,
    height: doc.anatomy.tune.height,
    springs: [],
    capsules: [],
    drivers: [],
    twists: [],
    grips: {},
    hold: {},
    contract: doc.anatomy.contract,
    tune: { ...doc.anatomy.tune },
    bearing: doc.anatomy.bearing ? { ...doc.anatomy.bearing } : undefined,
    muscleCorrectives: doc.anatomy.muscleCorrectives,
    dualQuaternionSkinning: doc.anatomy.dualQuaternionSkinning,
    softTissue: { ...doc.anatomy.softTissue },
    livingSkin: { ...doc.face.livingSkin },
    cloth: clothSpecs.map((s) => ({ ...s })),
    wardrobeSummary: doc.wardrobe.garments.map((g) => ({
      id: g.id,
      name: g.name,
      origin: g.origin,
      templateId: g.buildTemplateId,
      fabricId: g.fabricId,
      colour: g.colour,
      sim: g.sim,
    })),
  };
}

/** Build a standalone `plajah.rig2d/1` bundle for Fabula Anima, Puppet2D, and 2D games. */
export function build2DRigBundle(doc: PlajahCharacterDoc): Holistic2DRigBundle {
  const sorted = [...doc.rig2d.layers].sort((a, b) => a.zOrder - b.zOrder);
  const byRole = new Map(sorted.map((l) => [l.role, l]));

  const anchorOf = (role: Rig2DLayerSpec['role'], fallback: [number, number]): [number, number] =>
    byRole.get(role)?.anchor ?? fallback;

  const hips = anchorOf('legs', [0.5, 0.52]);
  const chest = anchorOf('torso', [0.5, 0.34]);
  const head = anchorOf('head', [0.5, 0.16]);
  const leftArm = anchorOf('front_arm', [0.72, 0.24]);
  const rightArm = anchorOf('back_arm', [0.28, 0.24]);

  const dist = (a: [number, number], b: [number, number]) =>
    Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) * 1000) / 1000;

  const skeleton2d: Rig2DBoneNode[] = [
    { name: 'hips', parent: null, anchor: hips, length: dist(hips, chest) },
    { name: 'chest', parent: 'hips', anchor: chest, length: dist(chest, head) },
    { name: 'head', parent: 'chest', anchor: head, length: 0.14 },
    { name: 'leftUpperArm', parent: 'chest', anchor: leftArm, length: 0.22 },
    { name: 'rightUpperArm', parent: 'chest', anchor: rightArm, length: 0.22 },
  ];

  return {
    schema: 'plajah.rig2d/1',
    characterId: doc.id,
    name: doc.name,
    exportedAt: new Date().toISOString(),
    sourceSchema: doc.schema,
    canvas: { width: 1024, height: 1408 },
    skeleton2d,
    layers: sorted,
    arkitTo2D: {
      jawOpen: { target: 'mouth', property: 'scaleY', gain: 0.9 },
      mouthSmile: { target: 'mouth', property: 'curve', gain: 0.75 },
      eyeBlinkLeft: { target: 'eye_l', property: 'squashY', gain: 1.0 },
      eyeBlinkRight: { target: 'eye_r', property: 'squashY', gain: 1.0 },
      headYaw: { target: 'head', property: 'parallaxX', gain: 0.06 },
    },
    palette: {
      skin: doc.anatomy.skin,
      hair: doc.hair.color,
      primaryCloth: doc.wardrobe.garments[0]?.colour ?? '#b8a99a',
    },
    voice: {
      engine: doc.voice.engine,
      ttsProvider: doc.voice.ttsProvider,
      kokoroFallbackId: doc.voice.kokoroFallbackId,
      rate: doc.voice.rate,
      pitch: doc.voice.pitch,
      bargeInMs: doc.voice.bargeInMs,
      foley: { ...doc.voice.foley },
    },
    personaPrompt: buildHolisticSystemPrompt(doc),
  };
}
