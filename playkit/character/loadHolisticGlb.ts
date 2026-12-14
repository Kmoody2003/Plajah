/**
 * loadHolisticGlb.ts — Unified game-runtime hydration helper for exported Holistic Character GLB/VRM assets.
 *
 * Any Plajah game (Era Clash 3D, Apex, Ravencrest, Rift Realm, VTuber stage) loads a GLB exported by
 * the Holistic Character Rigger and passes its root `THREE.Object3D` to `hydrateHolisticCharacter(root)`:
 *   • Recovers embedded `extras.plajahCharacter` (`plajah.character/2`), `extras.forge`, and `extras.vrmHumanoid`.
 *   • Detects skeleton family (`bodyContract` vs `forge58` vs `mhr` vs `mixamo`/`cmu`).
 *   • Hydrates `CharacterFoleyRig` bound to the character's Plajah Build fabrics & footwear.
 *   • Pre-compiles `personaPrompt` for full-duplex voice / NPC brain dialogue.
 *   • Optionally activates runtime `ClothSim` when cloth specs & matching skinned garment meshes are present.
 */

import type * as THREE from 'three';
import { detectRigFamily, isBodyContractSkeleton, type RigFamily } from '../avatar/rigMaps';
import {
  HOLISTIC_CHARACTER_SCHEMA,
  buildHolisticSystemPrompt,
  type PlajahCharacterDoc,
} from './holisticRig';
import { ClothSim } from './clothSim';
import type { ForgeExtrasPayload, VrmHumanoidMetadata } from '../../services/characterRigger/exportCharacter';
import { CharacterFoleyRig, type FoleyEvent, type MotionFoleyInput } from '../../services/characterRigger/foleyRig';

export interface ExtractedGlbMetadata {
  doc: PlajahCharacterDoc | null;
  forgeExtras: ForgeExtrasPayload | null;
  vrmHumanoid: VrmHumanoidMetadata | null;
  boneNames: string[];
  rigFamily: RigFamily | 'bodyContract' | null;
}

export interface HydratedHolisticCharacter {
  root: THREE.Object3D;
  doc: PlajahCharacterDoc | null;
  forgeExtras: ForgeExtrasPayload | null;
  vrmHumanoid: VrmHumanoidMetadata | null;
  rigFamily: RigFamily | 'bodyContract' | null;
  cloth: ClothSim | null;
  foley: CharacterFoleyRig;
  personaPrompt: string;
  /** Tick cloth simulation & motion-triggered wardrobe/footstep foley in one per-frame call. */
  update(dt: number, motion?: MotionFoleyInput): FoleyEvent[];
}

/** Traverse a loaded glTF/GLB hierarchy and extract embedded Plajah Holistic Character extras. */
export function extractHolisticGlbMetadata(root: THREE.Object3D): ExtractedGlbMetadata {
  let doc: PlajahCharacterDoc | null = null;
  let forgeExtras: ForgeExtrasPayload | null = null;
  let vrmHumanoid: VrmHumanoidMetadata | null = null;
  const boneNames: string[] = [];

  root.traverse((o) => {
    const ud = o.userData as Record<string, any> | undefined;
    if (ud) {
      if (!doc && ud.plajahCharacter?.schema === HOLISTIC_CHARACTER_SCHEMA) {
        doc = ud.plajahCharacter as PlajahCharacterDoc;
      }
      if (!forgeExtras && ud.forge && (ud.forge.schema === 'plajah.forge.extras/2' || Array.isArray(ud.forge.springs))) {
        forgeExtras = ud.forge as ForgeExtrasPayload;
      }
      if (!vrmHumanoid && ud.vrmHumanoid?.specVersion === '1.0') {
        vrmHumanoid = ud.vrmHumanoid as VrmHumanoidMetadata;
      }
    }
    if ((o as THREE.Bone).isBone) boneNames.push(o.name);
  });

  const rigFamily: RigFamily | 'bodyContract' | null =
    boneNames.length === 0
      ? null
      : isBodyContractSkeleton(boneNames)
        ? 'bodyContract'
        : detectRigFamily(boneNames);

  return { doc, forgeExtras, vrmHumanoid, boneNames, rigFamily };
}

/**
 * Hydrate an exported Holistic Character GLB/VRM scene root into a playable runtime rig
 * with cloth physics, wardrobe foley, skeleton family detection, and compiled persona prompt.
 */
export function hydrateHolisticCharacter(
  root: THREE.Object3D,
  opts: { enableCloth?: boolean; enableFoleyAudio?: boolean } = {},
): HydratedHolisticCharacter {
  const meta = extractHolisticGlbMetadata(root);
  const foley = new CharacterFoleyRig();
  foley.enabled = opts.enableFoleyAudio ?? true;

  let cloth: ClothSim | null = null;
  if (opts.enableCloth !== false && meta.forgeExtras?.cloth?.length) {
    try {
      cloth = new ClothSim(root as any, meta.forgeExtras.cloth, meta.forgeExtras.capsules ?? []);
      if (cloth.bound.length === 0) cloth = null;
    } catch {
      cloth = null;
    }
  }

  const personaPrompt = meta.doc ? buildHolisticSystemPrompt(meta.doc) : '';
  const defaultFoley = { footstepMaterial: 'soft_shoe' as const, clothRustleProfile: 'cotton_mid' as const };

  return {
    root,
    doc: meta.doc,
    forgeExtras: meta.forgeExtras,
    vrmHumanoid: meta.vrmHumanoid,
    rigFamily: meta.rigFamily,
    cloth,
    foley,
    personaPrompt,
    update(dt: number, motion?: MotionFoleyInput): FoleyEvent[] {
      cloth?.update(dt);
      if (motion) {
        return foley.step(dt, motion, meta.doc?.voice.foley ?? defaultFoley);
      }
      return [];
    },
  };
}
