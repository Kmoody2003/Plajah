import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { AUTO_QUAD_BONES, autoRigQuadrupedGlb, poseAutoRiggedAnimal } from '../playkit/avatar/animalAutoRig';
import { AnimalMocapPlayer, setAnimalMocapBundle, getAnimalActionsForSpecies, type AnimalMocapBundle } from '../playkit/avatar/animalMocap';
import { buildAnimalFurAndHair, ANIMAL_FUR_PROFILES } from '../playkit/avatar/animalFurHair';

import { BONE_BY_NAME } from '../playkit/avatar/bodyContract';
import {
  RIG_MAPS,
  contractToForge58,
  detectRigFamily,
  findContractAwareBone,
  forge58ToContract,
  fromContractBone,
  isBodyContractSkeleton,
  toContractBone,
} from '../playkit/avatar/rigMaps';
import {
  CMU_TO_BODY_CONTRACT,
  CMU_TO_CONTRACT,
  autoRetargetSpec,
  retarget,
} from '../services/mocap/retarget';
import {
  HOLISTIC_CHARACTER_SCHEMA,
  buildHolisticSystemPrompt,
  createDefaultHolisticCharacter,
  deriveFoleyProfile,
  fromAvatarConfig,
  humanTuneToSliders,
  planHardwareExecution,
  slidersToHumanTune,
  toAvatarConfig,
  validateHolisticCharacter,
} from '../playkit/character/holisticRig';
import {
  BUILD_APPAREL_TEMPLATES,
  BUILD_FABRICS,
  bodyMeasuresFromTune,
  clothModelToMetreMesh,
  exportClothSimGrid,
  fabricToRuntimeClothParams,
  setupCharacterBuildWardrobe,
  transferBodySkinWeightsToCloth,
} from '../services/soft/drape/characterBridge';
import { fabricById } from '../services/soft/drape/fabrics';
import { contextFromUrl, tabsForRole } from '../components/avatar/designer/context';
import {
  analyzePhotoPixelsToCharacter,
  extractHolisticCharacterFromPhoto,
  type RgbaImageData,
} from '../services/characterRigger/extractCharacter';
import {
  packRgbaToRgbBytes,
  resampleFloat32Field,
  resampleUint8Mask,
} from '../services/characterRigger/pipelineClient';
import {
  classifyHairStyleFromMetrics,
  selectCanonicalVideoFrames,
  splitCharacterSheet,
} from '../services/characterRigger/sheetAnalyzer';
import {
  ACCURACY_TARGET_PCT,
  calibrateArcFaceToPct,
  evaluateCharacterAccuracy,
} from '../services/characterRigger/accuracyGate';
import {
  HolisticVoiceSession,
  audioEnergyToArkitChannels,
  normalizeAudio2FaceFrame,
} from '../services/characterRigger/voiceSession';
import { CharacterFoleyRig } from '../services/characterRigger/foleyRig';
import {
  build2DRigBundle,
  buildForgeExtrasPayload,
  buildVrmHumanoidExtension,
  evaluateExportReadiness,
} from '../services/characterRigger/exportCharacter';
import {
  parseGaussianPlyBuffer,
  sampleSceneToGaussianSplats,
} from '../components/avatar/designer/splatPreview';
import { holisticDocToAnimaImport } from '../services/anima/importHolisticRig';
import {
  extractHolisticGlbMetadata,
  hydrateHolisticCharacter,
} from '../playkit/character/loadHolisticGlb';
import { normaliseAvatar } from '../playkit/avatar/bodyKit';
import {
  buildCurvedHairCardsGeometry,
  createAaaHairMaterial,
  generateAaaHairGuides,
  getAaaHairAtlas,
  resolveGroomMode,
} from '../playkit/avatar/wardrobe/hairEngine';
import { argillaHandles } from '../playkit/avatar/wardrobe/argillaHair';
import { BROW_STYLES, HAIR_STYLES, findEyeLidLoops } from '../playkit/avatar/wardrobe/hair';
import { driveSpeechVisemes, rigPose } from '../playkit/head/faceRig';
import { ContractPoser, computeBodyPosture, fitSeatTargets } from '../playkit/avatar/avatarPoser';
import { BODY_PRESETS, BODY_PRESET_BY_ID } from '../playkit/avatar/presets';
import { SCULPT_BY_ID, sculptWeights } from '../playkit/avatar/sculpt';
import {
  ANATOMICAL_BODY_PROFILES,
  BRA_TYPES,
  BRA_TYPE_BY_ID,
  CUP_SIZES,
  computeHumanBodyComposition,
  createInitialHumanPhysiology,
  resolveEffectiveAnatomicalShapes,
  stepHumanPhysiology,
} from '../playkit/character/humanPhysiology';
import {
  ANIMAL_BASE_LIBRARY,
  ANIMAL_BY_ID,
  createInitialAnimalPhysiology,
  matchAnimalFromPrompt,
  stepAnimalPhysiology,
} from '../playkit/character/animalLibrary';
import { buildAnimalAnatomy } from '../services/argilla/creature/animalAnatomy';
import {
  buildVertebrateAnimal,
  poseVertebrateAnimal,
  QUAD_JOINTS,
} from '../services/argilla/creature/vertebrateQuadruped';
import { finishCreature } from '../services/argilla/creature/finish';
import { InternalAnatomyRig } from '../playkit/avatar/internalAnatomy';
import { SOFT_REGIONS } from '../playkit/avatar/softBody';
import { fabricSuppleness } from '../playkit/avatar/garmentWind';
import { sculptBoneDelta } from '../playkit/avatar/skeletonFit';
import { BONES } from '../playkit/avatar/bodyContract';
import {
  computeCompensatedAlbedoHex,
  inspectRigComprehensively,
  runRecursiveAgenticRigLoop,
  synthesizeRepairsFromDefects,
  type AgenticRigLoopState,
  type Rig3DGeometryTelemetry,
} from '../services/characterRigger/agenticInspector';
import {
  createSeedLessonStore,
  findMatchingLessons,
  recordLessonOutcome,
} from '../services/characterRigger/rigLessonMemory';
import {
  applyMidFaceSurfaceRelief,
  buildLandmarkWeights,
  buildProfileOutlineFrame,
  computeRenderResidualCorrections,
  encodeCageLikeness,
  fitHeadGeometryFromMultiView,
  solveWeakPerspective,
} from '../services/characterRigger/headGeometryFit';
import { buildHeadLevels, type HeadCage } from '../playkit/head/headMesh';
import {
  detectHairSheetGrid,
  extractHairFromReferenceCrop,
} from '../services/characterRigger/hairSheetExtractor';
import {
  WOMAN_CHARACTER_TEMPLATES,
  WOMAN_TEMPLATE_BY_ID,
  WOMAN_TEMPLATE_LOOKS,
  anthropometricsToRigShape,
} from '../playkit/avatar/wardrobe/womanTemplates';
import {
  EMOTION_LIST,
  EMOTION_PRESETS,
  PERFORMANCE_TIMELINES,
  blendEmotions,
  evaluatePerformanceTimeline,
  inferEmotionFromActingCues,
} from '../playkit/character/emotionEngine';
import {
  STUDIO_REFERENCE_VIDEOS,
  createEmptyPerformanceDataset,
  upsertCapturedClip,
} from '../playkit/character/performanceDataset';
import {
  analyzeGaitSeries,
  analyzeVoicePcmToProsody,
  samplesToPerformanceBeats,
} from '../services/characterRigger/videoMotionActingCapture';
import {
  PROMPT_CHARACTER_PRESETS,
  buildCharacterFromPrompt,
} from '../services/characterRigger/promptToCharacter';
import { computeMuscleFlexActivations } from '../playkit/avatar/poseMuscleFlex';
import { updateLivingSkinPhysiology } from '../playkit/avatar/skinMaterial';
import {
  computeBodyProjectionBounds,
  projectGarmentAtlasPixels,
} from '../services/characterRigger/garmentTextureProjector';
import { buildAnatomy } from '../services/argilla/creature/anatomy';
import { bakeAnatomyToField } from '../components/avatar/designer/creaturePreview';

// ── 1. Unified Skeleton Contract & Retargeting ────────────────────────────────────────────────────────────────

test('forge58 and MHR rig maps cover all joints and resolve bidirectionally to bodyContract', () => {
  assert.equal(Object.keys(RIG_MAPS.forge58).length, 58, 'all 58 Character Forge joints mapped');
  for (const [src, dst] of Object.entries(RIG_MAPS.forge58)) {
    assert.ok(BONE_BY_NAME.has(dst), `forge58 ${src} -> ${dst} must exist in bodyContract`);
  }
  for (const [src, dst] of Object.entries(RIG_MAPS.mhr)) {
    assert.ok(BONE_BY_NAME.has(dst), `mhr ${src} -> ${dst} must exist in bodyContract`);
  }

  assert.equal(forge58ToContract('Spine2'), 'upperChest');
  assert.equal(forge58ToContract('LeftForeArmTwist'), 'leftLowerArmTwist');
  assert.equal(forge58ToContract('LeftHandPinky2'), 'leftLittleIntermediate');
  assert.equal(contractToForge58('rightUpperLeg'), 'RightUpLeg');
  assert.equal(toContractBone('mhr', 'l_uparm'), 'leftUpperArm');
  assert.equal(fromContractBone('mhr', 'hips'), 'c_root');

  // Disambiguation between 22-bone CMU subset and 58-bone Forge superset
  assert.equal(detectRigFamily(Object.keys(RIG_MAPS.cmu)), 'cmu');
  assert.equal(detectRigFamily(Object.keys(RIG_MAPS.forge58)), 'forge58');
  assert.equal(detectRigFamily(Object.keys(RIG_MAPS.mhr)), 'mhr');
  assert.equal(isBodyContractSkeleton([...BONE_BY_NAME.keys()]), true);

  // Cross-contract bone resolution
  const vrmMap = new Map<string, string>([['hips', 'B_HIPS'], ['upperChest', 'B_UCHEST'], ['leftLowerArmTwist', 'B_LTWIST']]);
  assert.equal(findContractAwareBone(vrmMap, 'Hips'), 'B_HIPS');
  assert.equal(findContractAwareBone(vrmMap, 'Spine2'), 'B_UCHEST');
  assert.equal(findContractAwareBone(vrmMap, 'LeftForeArmTwist'), 'B_LTWIST');

  const forgeMap = new Map<string, string>([['Hips', 'F_HIPS'], ['LeftUpLeg', 'F_LULEG']]);
  assert.equal(findContractAwareBone(forgeMap, 'hips'), 'F_HIPS');
  assert.equal(findContractAwareBone(forgeMap, 'leftUpperLeg'), 'F_LULEG');
});

function buildMinimalSkeleton(names: { hips: string; spine: string; chest: string; lLeg: string; rLeg: string; lShin: string; rShin: string }): THREE.Group {
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = names.hips; hips.position.set(0, 0.98, 0);
  const spine = new THREE.Bone(); spine.name = names.spine; spine.position.set(0, 0.12, 0);
  const chest = new THREE.Bone(); chest.name = names.chest; chest.position.set(0, 0.22, 0);
  const lLeg = new THREE.Bone(); lLeg.name = names.lLeg; lLeg.position.set(0.1, -0.05, 0);
  const lShin = new THREE.Bone(); lShin.name = names.lShin; lShin.position.set(0, -0.42, 0);
  const rLeg = new THREE.Bone(); rLeg.name = names.rLeg; rLeg.position.set(-0.1, -0.05, 0);
  const rShin = new THREE.Bone(); rShin.name = names.rShin; rShin.position.set(0, -0.42, 0);
  root.add(hips);
  hips.add(spine); spine.add(chest);
  hips.add(lLeg); lLeg.add(lShin);
  hips.add(rLeg); rLeg.add(rShin);
  // Add extra bodyContract markers if using lowercase hips so isBodyContractSkeleton detects it
  if (names.hips === 'hips') {
    for (const extra of ['neck', 'head', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftFoot', 'rightFoot']) {
      const b = new THREE.Bone(); b.name = extra; chest.add(b);
    }
  }
  root.updateMatrixWorld(true);
  return root;
}

test('autoRetargetSpec detects VRM bodyContract vs forge58 and retargets CMU clips onto bodyContract', () => {
  const dstVrm = buildMinimalSkeleton({ hips: 'hips', spine: 'spine', chest: 'upperChest', lLeg: 'leftUpperLeg', rLeg: 'rightUpperLeg', lShin: 'leftLowerLeg', rShin: 'rightLowerLeg' });
  const dstForge = buildMinimalSkeleton({ hips: 'Hips', spine: 'Spine', chest: 'Spine2', lLeg: 'LeftUpLeg', rLeg: 'RightUpLeg', lShin: 'LeftLeg', rShin: 'RightLeg' });

  assert.equal(autoRetargetSpec(dstVrm), CMU_TO_BODY_CONTRACT);
  assert.equal(autoRetargetSpec(dstForge), CMU_TO_CONTRACT);

  const srcCmu = buildMinimalSkeleton({ hips: 'hip', spine: 'abdomen', chest: 'chest', lLeg: 'lThigh', rLeg: 'rThigh', lShin: 'lShin', rShin: 'rShin' });
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.35);
  const clip = new THREE.AnimationClip('walk', 0.5, [
    new THREE.QuaternionKeyframeTrack('lThigh.quaternion', [0, 0.5], [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w]),
  ]);

  const baked = retarget(dstVrm, srcCmu, clip, 'walk_vrm', autoRetargetSpec(dstVrm), { fps: 10 });
  assert.ok(baked.tracks.some((t) => t.name === 'hips.position'), 'hips position track emitted');
  assert.ok(baked.tracks.some((t) => t.name === 'leftUpperLeg.quaternion'), 'VRM leftUpperLeg track emitted');
});

// ── 2. Holistic Character Schema, Voice/Personality & Multi-Chip Hardware Planner ─────────────────────────────

test('holistic character document validates, round-trips AvatarConfig & HumanTune, and compiles persona prompt', () => {
  const doc = createDefaultHolisticCharacter('hero-1', 'Kael');
  assert.equal(doc.schema, HOLISTIC_CHARACTER_SCHEMA);
  assert.deepEqual(validateHolisticCharacter(doc), []);

  const tune = slidersToHumanTune({ height: 0.75, mass: 0.3, muscle: 0.85, sex: 0.8, age: 34 });
  assert.ok(tune.height > 1.8 && tune.height < 1.9);
  assert.equal(tune.sex, 0.2, 'sex polarity inverted for Forge HumanTune');
  const back = humanTuneToSliders(tune);
  assert.ok(Math.abs(back.height - 0.75) < 0.01);
  assert.ok(Math.abs(back.sex - 0.8) < 0.02);

  const cfg = toAvatarConfig(doc);
  const restored = fromAvatarConfig(cfg, doc.id);
  assert.equal(restored.name, 'Kael');
  assert.equal(restored.hair.styleId, doc.hair.styleId);

  doc.personality.bio = 'A coastal navigator who maps uncharted storms.';
  doc.personality.speechStyle.catchphrases = ['Watch the barometer.'];
  const prompt = buildHolisticSystemPrompt(doc);
  assert.ok(prompt.includes('Kael'));
  assert.ok(prompt.includes('Watch the barometer.'));
  assert.ok(prompt.includes('fictional AI character'));

  // Foley auto-derivation from Plajah Build fabrics & Forge kits
  assert.equal(deriveFoleyProfile(doc.wardrobe.garments).clothRustleProfile, 'linen_light');
  assert.equal(deriveFoleyProfile(doc.wardrobe.garments, 'tosei-gusoku').clothRustleProfile, 'plate_clink');
  assert.equal(deriveFoleyProfile([{ ...doc.wardrobe.garments[0], fabricId: 'silk' }]).clothRustleProfile, 'silk_swish');
});

test('multi-chip hardware planner schedules 8 GB RTX 4070 + Arc/NPU without VRAM thrashing and respects 86C thermal guard', () => {
  const baseline = planHardwareExecution({ rtxVramGb: 8, hasArcIgpu: true, hasNpu: true, gpuTempC: 72 });
  assert.equal(baseline.tier, 'rtx_8gb_baseline');
  assert.equal(baseline.thermalPaused, false);
  assert.equal(baseline.perceptionLane.matting.device, 'ARC_OPENVINO');
  assert.equal(baseline.perceptionLane.segmentation.device, 'ARC_OPENVINO');
  assert.ok(baseline.reconstructionBursts.every((b) => b.unloadAfter), '8GB baseline unloads every burst sequentially');
  assert.equal(baseline.liveStageBudget.fullDuplexMode, 'split_chip_cascade');
  assert.ok(baseline.liveStageBudget.fitsBudget && baseline.liveStageBudget.estimatedRtxVramGb <= 6.8);

  const hot = planHardwareExecution({ rtxVramGb: 8, hasArcIgpu: true, hasNpu: true, gpuTempC: 86 });
  assert.equal(hot.thermalPaused, true, 'pauses RTX bursts at 86C thermal ceiling');

  const highEnd = planHardwareExecution({ rtxVramGb: 24, hasArcIgpu: false, hasNpu: false, gpuTempC: 60 });
  assert.equal(highEnd.liveStageBudget.fullDuplexMode, 'native_personaplex');

  const arcOnly = planHardwareExecution({ rtxVramGb: 0, hasArcIgpu: true, hasNpu: true });
  assert.equal(arcOnly.tier, 'arc_igpu_npu');
  assert.equal(arcOnly.liveStageBudget.estimatedRtxVramGb, 0);
  assert.equal(arcOnly.liveStageBudget.fitsBudget, true);
});

// ── 3. Plajah Build Fashion & Cloth Bridge ────────────────────────────────────────────────────────────────────

test('Plajah Build fashion fabrics and patterns draft & drape cleanly for a holistic character', () => {
  for (const id of ['linen', 'silk', 'wool', 'leather', 'denim', 'jersey', 'poplin', 'satin']) {
    const f = fabricById(id);
    assert.ok(f, `Plajah Build fabric ${id} exists`);
    assert.ok(f!.bend > 0 && f!.gsm > 0);
  }
  assert.ok(BUILD_FABRICS.length >= 13);
  assert.ok(BUILD_APPAREL_TEMPLATES.some((t) => t.id === 'tee'));
  assert.ok(BUILD_APPAREL_TEMPLATES.some((t) => t.id === 'trousers'));

  const doc = createDefaultHolisticCharacter('fashion-1', 'Lina');
  const measures = bodyMeasuresFromTune(doc.anatomy.tune, doc.anatomy.sliders);
  assert.ok(measures.height >= 1500 && measures.height <= 2000);
  assert.ok(measures.chest > measures.waist);

  const outfit = setupCharacterBuildWardrobe(doc, { pose: 'a-pose', spacingMm: 30 });
  assert.ok(outfit, 'drape setup generated from Plajah Build apparel patterns');
  assert.equal(outfit!.patterns.length, 2, 'drafted tee + trousers');
  assert.ok(outfit!.setup.model.n > 100, 'cloth model contains particles');
  assert.ok(outfit!.setup.model.tris.length > 300, 'cloth model contains triangles');

  const mesh = clothModelToMetreMesh(outfit!.setup.model);
  assert.equal(mesh.positions.length, outfit!.setup.model.n * 3);
  assert.equal(mesh.uvs.length, outfit!.setup.model.n * 2);
  // Sanity-check metre scale (not millimetres!)
  let maxY = -Infinity;
  for (let i = 1; i < mesh.positions.length; i += 3) maxY = Math.max(maxY, mesh.positions[i]);
  assert.ok(maxY > 0.8 && maxY < 2.3, `converted cloth Y height in metres (${maxY})`);

  // Verify fabric physics mapping distinguishes silk vs leather
  const silkP = fabricToRuntimeClothParams(fabricById('silk')!);
  const leatherP = fabricToRuntimeClothParams(fabricById('leather')!);
  assert.ok(silkP.bend > leatherP.bend, 'silk has higher bend compliance (softer) than leather');
});

// ── 4. Context & Simple/Pro Tab Gating ────────────────────────────────────────────────────────────────────────

test('Character Rigger context exposes Simple tabs to players and Pro Forge/Rig/Export tabs to creators', () => {
  const apex = contextFromUrl('?context=apex');
  assert.equal(apex.role, 'player');
  assert.ok(apex.tabs.includes('capture') && apex.tabs.includes('voice'));
  assert.ok(!apex.tabs.includes('rig'));

  const forge = contextFromUrl('?context=forge');
  assert.equal(forge.role, 'creator');
  assert.ok(forge.tabs.includes('rig') && forge.tabs.includes('export') && forge.tabs.includes('capture') && forge.tabs.includes('voice'));
  assert.deepEqual(tabsForRole('dev'), forge.tabs);
});

// ── 5. Plajah Build Cloth Skin-Weight Transfer & Runtime ClothSim Export ──────────────────────────────────────

test('transferBodySkinWeightsToCloth normalizes 4-bone weights and exportClothSimGrid builds valid ClothSimSpec', () => {
  // Synthetic body with 3 vertices at chest (bone 5), waist (bone 3), left hip (bone 10)
  const bodyPos = new Float32Array([
    0, 1.35, 0.1,
    0, 1.05, 0.1,
    0.12, 0.88, 0.1,
  ]);
  const bodyIdx = new Uint16Array([
    5, 3, 0, 0,
    3, 5, 0, 0,
    10, 3, 0, 0,
  ]);
  const bodyW = new Float32Array([
    0.85, 0.15, 0, 0,
    0.75, 0.25, 0, 0,
    0.9, 0.1, 0, 0,
  ]);

  const clothPos = new Float32Array([
    0.01, 1.34, 0.12,   // near chest -> bone 5 dominant
    0.11, 0.89, 0.12,   // near left hip -> bone 10 dominant
  ]);

  const res = transferBodySkinWeightsToCloth(clothPos, bodyPos, bodyIdx, bodyW, { kNearest: 2 });
  assert.equal(res.skinIndex.length, 8);
  assert.equal(res.skinWeight.length, 8);
  assert.equal(res.skinIndex[0], 5, 'chest cloth vertex inherits chest bone as primary');
  assert.equal(res.skinIndex[4], 10, 'hip cloth vertex inherits hip bone as primary');
  for (let v = 0; v < 2; v++) {
    const sum = res.skinWeight[v * 4] + res.skinWeight[v * 4 + 1] + res.skinWeight[v * 4 + 2] + res.skinWeight[v * 4 + 3];
    assert.ok(Math.abs(sum - 1) < 1e-4, `vertex ${v} skin weights sum to 1 (got ${sum})`);
  }

  const doc = createDefaultHolisticCharacter('cloth-grid-1', 'Sora');
  const outfit = setupCharacterBuildWardrobe(doc, { pose: 'a-pose', spacingMm: 34 })!;
  const linen = fabricById('linen')!;
  const spec = exportClothSimGrid(outfit.setup.model, linen, { cols: 8, rows: 6, pinnedTopRows: 2 });
  assert.equal(spec.points.length, 8 * 6 * 3);
  assert.equal(spec.pin.length, 8 * 6);
  assert.equal(spec.pin[0], 1, 'top collar/waist row is pinned');
  assert.equal(spec.pin[8 * 5], 0, 'bottom hem row simulates freely');
  assert.ok(spec.maxDist[8 * 5] > spec.maxDist[0], 'hem allows wider tether swing than pinned top');
  assert.ok(spec.bend > 0 && spec.stretch > 0);
});

// ── 6. Photo-to-Rig Perception & Plajah Build Wardrobe Inference ──────────────────────────────────────────────

function paintRect(
  img: RgbaImageData,
  x0: number, y0: number, x1: number, y1: number,
  rgba: [number, number, number, number],
  stripeNoise = 0,
) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
      const o = (y * img.width + x) * 4;
      const d = stripeNoise ? (((x + y) % 2 === 0 ? 1 : -1) * stripeNoise) : 0;
      img.data[o] = Math.max(0, Math.min(255, rgba[0] + d));
      img.data[o + 1] = Math.max(0, Math.min(255, rgba[1] + d));
      img.data[o + 2] = Math.max(0, Math.min(255, rgba[2] + d));
      img.data[o + 3] = rgba[3];
    }
  }
}

test('extractHolisticCharacterFromPhoto infers linen+denim trousers vs silk dress, body proportions, 2D layers, and foley', async () => {
  const base = createDefaultHolisticCharacter('photo-1', 'TestHero');

  // Case A: Broad-shouldered character in natural linen tee + indigo denim trousers (split legs)
  const imgA: RgbaImageData = { width: 80, height: 160, data: new Uint8ClampedArray(80 * 160 * 4) };
  paintRect(imgA, 32, 10, 48, 20, [48, 32, 24, 255]);    // hair
  paintRect(imgA, 33, 20, 47, 34, [206, 152, 120, 255]); // face skin
  paintRect(imgA, 16, 36, 64, 72, [218, 212, 198, 255]); // broad natural linen shoulders/torso
  paintRect(imgA, 25, 72, 55, 92, [218, 212, 198, 255]); // narrower waist
  paintRect(imgA, 23, 92, 37, 150, [48, 76, 124, 255]);  // left indigo denim leg
  paintRect(imgA, 43, 92, 57, 150, [48, 76, 124, 255]);  // right indigo denim leg

  const resA = await extractHolisticCharacterFromPhoto({ rgba: imgA }, base, { skipNetwork: true });
  assert.equal(resA.analysis.hasLegSplit, true, 'detected split legs');
  assert.equal(resA.analysis.topFabricId, 'linen', 'inferred natural linen top fabric');
  assert.equal(resA.analysis.bottomFabricId, 'denim', 'inferred indigo denim bottom fabric');
  assert.equal(resA.analysis.bottomTemplateId, 'trousers', 'mapped split legs to Plajah Build trousers');
  assert.equal(resA.doc.wardrobe.garments.length, 2);
  assert.equal(resA.doc.rig2d.layers.length, 7);
  assert.equal(resA.doc.voice.foley.clothRustleProfile, 'linen_light');

  // Case B: Continuous ruby silk dress (no leg split, matching top & skirt colour with specular variance)
  const imgB: RgbaImageData = { width: 80, height: 160, data: new Uint8ClampedArray(80 * 160 * 4) };
  paintRect(imgB, 31, 10, 49, 22, [34, 26, 22, 255]);          // hair
  paintRect(imgB, 34, 22, 46, 34, [196, 146, 118, 255]);       // face
  paintRect(imgB, 25, 36, 55, 72, [196, 46, 82, 255], 28);     // glossy crimson silk bodice
  paintRect(imgB, 28, 72, 52, 86, [196, 46, 82, 255], 28);     // waist
  paintRect(imgB, 18, 86, 62, 150, [192, 44, 80, 255], 28);    // continuous flowing skirt (no split)

  const analysisB = analyzePhotoPixelsToCharacter(imgB, base);
  assert.equal(analysisB.hasLegSplit, false, 'detected continuous gown silhouette');
  assert.equal(analysisB.topTemplateId, 'dress', 'mapped continuous silhouette to Plajah Build dress');
  assert.equal(analysisB.topFabricId, 'silk', 'inferred high-sheen silk fabric');
  const resB = await extractHolisticCharacterFromPhoto({ rgba: imgB }, base, { skipNetwork: true });
  assert.equal(resB.doc.voice.foley.clothRustleProfile, 'silk_swish');
  assert.deepEqual(validateHolisticCharacter(resB.doc), []);
});

// ── 7. Full-Duplex Voice Session, Audio2Face FACS Clamping & Physical Foley Rig ───────────────────────────────

test('HolisticVoiceSession handles full-duplex barge-in VAD, Audio2Face FACS clamping, and CharacterFoleyRig triggers', async () => {
  const doc = createDefaultHolisticCharacter('voice-1', 'Aria');
  doc.voice.bargeInMs = 150;
  doc.personality.archetype = 'Tactical Pilot';

  // Formant/energy -> anatomically valid ARKit channels
  const openCh = audioEnergyToArkitChannels({ rms: 0.75, low: 0.85, mid: 0.5, high: 0.4, tSec: 0.2 }, doc);
  assert.ok((openCh.jawOpen ?? 0) > 0.3, 'loud vocal energy opens jaw');
  const clamped = normalizeAudio2FaceFrame({ mouthSmileLeft: 1, mouthFrownLeft: 1, jawOpen: 1.5 });
  assert.ok((clamped.jawOpen ?? 0) <= 1, 'rigPose clamps jawOpen <= 1');
  assert.ok((clamped.mouthSmileLeft ?? 0) + (clamped.mouthFrownLeft ?? 0) <= 1.05, 'rigPose prevents opposing smile+frown collapse');

  // Full-duplex session state machine + VAD barge-in interrupt
  const states: string[] = [];
  let faceFrames = 0;
  const session = new HolisticVoiceSession(
    () => doc,
    {
      onState: (s) => states.push(s),
      onFaceFrame: () => { faceFrames++; },
    },
    { vadThreshold: 0.1 },
  );

  await session.start({ skipHardwareRelease: true, openMic: false });
  assert.equal(session.state, 'listening');

  const reply = await session.submitUserUtterance('Check systems and report!', { simulateSpeechMs: 4000 });
  assert.ok(reply.includes('Aria'));
  assert.equal(session.state, 'speaking');
  assert.ok(faceFrames >= 1, 'speaking pumps ARKit face frames immediately');

  // Feed mic VAD below threshold -> no interrupt
  assert.equal(session.feedMicVad(0.02, 200), false);
  assert.equal(session.state, 'speaking');

  // Feed mic VAD above threshold for 100 ms (< 150 ms) then 80 ms (>= 150 ms) -> triggers barge-in!
  assert.equal(session.feedMicVad(0.25, 100), false);
  assert.equal(session.feedMicVad(0.25, 80), true, 'barge-in fires once sustained mic speech crosses bargeInMs');
  assert.equal(session.bargeInCount, 1);
  assert.equal(session.state, 'listening', 'returns immediately to listening after barge-in');
  assert.ok(states.includes('interrupted'));
  assert.equal(session.history[session.history.length - 1].interrupted, true);
  session.stop();
  assert.equal(session.state, 'idle');

  // Physical Foley Rig tied to wardrobe materials
  const foley = new CharacterFoleyRig();
  foley.enabled = false; // headless test (no Web Audio needed)
  const walkEvs = foley.step(0.05, { phase: Math.PI + 0.1, speed: 1.8 }, doc.voice.foley);
  assert.ok(walkEvs.some((e) => e.kind === 'footstep'), 'foot plant fires footstep foley');
  assert.ok(walkEvs.some((e) => e.kind === 'cloth_rustle' && e.material === 'linen_light'), 'cloth speed fires linen rustle foley');

  const armorFoley = deriveFoleyProfile(doc.wardrobe.garments, 'plate-harness');
  const landEvs = foley.step(0.05, { phase: 0, speed: 0, landed: true }, armorFoley);
  assert.ok(landEvs.some((e) => e.kind === 'landing' && e.material === 'armoured_sabaton'));
  assert.ok(landEvs.some((e) => e.kind === 'cloth_rustle' && e.material === 'plate_clink'));
});

// ── 8. Holistic Export Pipeline (GLB/VRM Metadata, 2D Rig Bundle & Quality Gates) ─────────────────────────────

test('export pipeline validates readiness gates, builds VRM 1.0 + Forge cloth metadata, and compiles plajah.rig2d/1 bundle', () => {
  const doc = createDefaultHolisticCharacter('ship-1', 'Vesper');
  const outfit = setupCharacterBuildWardrobe(doc, { pose: 'a-pose', spacingMm: 34 })!;
  const clothSpec = exportClothSimGrid(outfit.setup.model, fabricById('linen')!, { cols: 6, rows: 4 });

  const report = evaluateExportReadiness(doc, { mountedClothSpecs: [clothSpec] });
  assert.equal(report.ready, true);
  assert.equal(report.score, 100);
  assert.equal(report.checks.every((c) => c.status === 'pass'), true);

  // Unknown fabric fails the wardrobe gate cleanly
  const broken = structuredClone(doc);
  broken.wardrobe.garments[0].fabricId = 'nonexistent_unobtanium';
  const badReport = evaluateExportReadiness(broken);
  assert.equal(badReport.ready, false);
  assert.equal(badReport.checks.find((c) => c.id === 'wardrobe_cloth')?.status, 'fail');

  // VRM 1.0 humanoid table excludes twist leaves and carries core ARKit expression presets
  const vrm = buildVrmHumanoidExtension(doc);
  assert.equal(vrm.specVersion, '1.0');
  assert.ok(vrm.humanBones.hips && vrm.humanBones.head && vrm.humanBones.leftHand);
  assert.equal(Object.keys(vrm.humanBones).some((k) => /Twist$/.test(k)), false);
  assert.ok(vrm.expressions.aa.length > 0 && vrm.expressions.blink.length > 0);

  // Forge extras embeds runtime ClothSimSpec + wardrobe summary
  const forgeExtras = buildForgeExtrasPayload(doc, [clothSpec]);
  assert.equal(forgeExtras.schema, 'plajah.forge.extras/2');
  assert.equal(forgeExtras.cloth.length, 1);
  assert.equal(forgeExtras.wardrobeSummary.length, doc.wardrobe.garments.length);

  // 2D Layered Mesh Rig bundle
  const rig2d = build2DRigBundle(doc);
  assert.equal(rig2d.schema, 'plajah.rig2d/1');
  assert.equal(rig2d.layers.length, doc.rig2d.layers.length);
  assert.ok(rig2d.skeleton2d.some((b) => b.name === 'hips' && b.parent === null));
  assert.ok(rig2d.personaPrompt.includes('Vesper'));
});

// ── 9. 3DGS Gaussian Splat PLY Parser (ASCII & Binary) + Scene Splat Sampler ──────────────────────────────────

test('parseGaussianPlyBuffer parses ASCII SH-DC and binary_little_endian 3DGS PLY files and samples Three.js scenes', () => {
  // 1) ASCII 3DGS PLY with SH DC + logit opacity + log scale
  const asciiPly = [
    'ply',
    'format ascii 1.0',
    'element vertex 2',
    'property float x',
    'property float y',
    'property float z',
    'property float f_dc_0',
    'property float f_dc_1',
    'property float f_dc_2',
    'property float opacity',
    'property float scale_0',
    'property float scale_1',
    'property float scale_2',
    'end_header',
    '0.1 1.5 0.2 1.0 -0.5 0.0 2.0 -4.5 -4.5 -4.5',
    '-0.2 0.8 -0.1 0.0 0.0 1.2 0.0 -5.0 -5.0 -5.0',
  ].join('\n');
  const asciiBuf = new TextEncoder().encode(asciiPly).buffer;
  const parsedAscii = parseGaussianPlyBuffer(asciiBuf);
  assert.equal(parsedAscii.count, 2);
  assert.ok(Math.abs(parsedAscii.positions[1] - 1.5) < 1e-4);
  assert.ok(parsedAscii.colors[0] > 0.7 && parsedAscii.colors[1] < 0.4, 'SH DC decoded into RGB');
  assert.ok(parsedAscii.opacities[0] > 0.85 && Math.abs(parsedAscii.opacities[1] - 0.5) < 0.02, 'sigmoid opacity decoded');
  assert.ok(parsedAscii.sizes[0] > parsedAscii.sizes[1], 'exp log-scale decoded');

  // 2) binary_little_endian PLY with float XYZ + uchar RGB
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    'element vertex 1',
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header\n',
  ].join('\n');
  const hBytes = new TextEncoder().encode(header);
  const binBuf = new ArrayBuffer(hBytes.byteLength + 15);
  new Uint8Array(binBuf).set(hBytes, 0);
  const dv = new DataView(binBuf, hBytes.byteLength);
  dv.setFloat32(0, 0.25, true);
  dv.setFloat32(4, 1.2, true);
  dv.setFloat32(8, -0.15, true);
  dv.setUint8(12, 255);
  dv.setUint8(13, 128);
  dv.setUint8(14, 0);

  const parsedBin = parseGaussianPlyBuffer(binBuf);
  assert.equal(parsedBin.count, 1);
  assert.ok(Math.abs(parsedBin.positions[0] - 0.25) < 1e-5);
  assert.ok(Math.abs(parsedBin.colors[0] - 1.0) < 1e-3);
  assert.ok(Math.abs(parsedBin.colors[1] - 128 / 255) < 1e-2);
  assert.equal(parsedBin.colors[2], 0);

  // 3) Synthetic Three.js character group sampling
  const root = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.6, 0.3, 4, 8, 4),
    new THREE.MeshStandardMaterial({ color: '#d4a373' }),
  );
  box.name = 'build_cloth:front';
  root.add(box);
  const sampled = sampleSceneToGaussianSplats(root, 500);
  assert.ok(sampled.count > 20, `sampled ${sampled.count} splats from mesh`);
  assert.equal(sampled.positions.length, sampled.count * 3);
  assert.equal(sampled.colors.length, sampled.count * 3);
});

// ── 10. Fabula Anima Direct 2D Rig Importer & Game-Runtime GLB Hydration ──────────────────────────────────────

test('holisticDocToAnimaImport converts PlajahCharacterDoc into hierarchical Anima bones, cel drawings, and spring channels', () => {
  const doc = createDefaultHolisticCharacter('anima-1', 'Nyx');
  const imp = holisticDocToAnimaImport(doc, { width: 1920, height: 1080 }, { idPrefix: 'test_nyx' });

  assert.equal(imp.bundle.schema, 'plajah.rig2d/1');
  assert.equal(imp.layers[0].id, imp.rootLayerId);
  assert.equal(imp.layers[0].type, 'group');

  const boneLayer = imp.layers.find((l) => l.id === imp.boneLayerId);
  assert.ok(boneLayer && boneLayer.type === 'bone' && boneLayer.bones);
  assert.equal(boneLayer!.bones!.length, 5, '5 canonical 2D FK/IK bones generated');
  const boneIds = new Set(boneLayer!.bones!.map((b) => b.id));
  for (const b of boneLayer!.bones!) {
    if (b.parentId) assert.ok(boneIds.has(b.parentId), `bone ${b.name} parent exists`);
  }

  const celLayers = imp.layers.filter((l) => l.type === 'cel');
  assert.equal(celLayers.length, doc.rig2d.layers.length);
  assert.equal(Object.keys(imp.drawings).length, doc.rig2d.layers.length);

  // Hair layers carry spring physics secondary-motion channels automatically
  const springLayers = celLayers.filter((l) => l.channels['transform.rotationZ']?.behavior?.kind === 'spring');
  assert.ok(springLayers.length >= 2, 'front/back hair layers carry spring physics behaviors');
});

test('hydrateHolisticCharacter recovers embedded GLB metadata, detects skeleton, and drives per-frame foley', () => {
  const doc = createDefaultHolisticCharacter('game-1', 'Kaito');
  const vrmRoot = buildMinimalSkeleton({
    hips: 'hips', spine: 'spine', chest: 'upperChest',
    lLeg: 'leftUpperLeg', rLeg: 'rightUpperLeg', lShin: 'leftLowerLeg', rShin: 'rightLowerLeg',
  });
  vrmRoot.userData.plajahCharacter = doc;
  vrmRoot.userData.forge = buildForgeExtrasPayload(doc, []);
  vrmRoot.userData.vrmHumanoid = buildVrmHumanoidExtension(doc);

  const meta = extractHolisticGlbMetadata(vrmRoot);
  assert.equal(meta.doc?.name, 'Kaito');
  assert.equal(meta.forgeExtras?.version, 2);
  assert.ok(Array.isArray(meta.forgeExtras?.springs), 'compatible with ForgeRig findForgeExtras');
  assert.equal(meta.vrmHumanoid?.specVersion, '1.0');
  assert.equal(meta.rigFamily, 'bodyContract');

  const runtime = hydrateHolisticCharacter(vrmRoot, { enableCloth: false, enableFoleyAudio: false });
  assert.ok(runtime.personaPrompt.includes('Kaito'));
  const events = runtime.update(0.05, { phase: Math.PI + 0.15, speed: 2.0 });
  assert.ok(events.some((e) => e.kind === 'footstep'));
  assert.ok(events.some((e) => e.kind === 'cloth_rustle' && e.material === 'linen_light'));
});

// ── 11. OpenVINO Binary Protocol, Multi-View Sheet Splitter, Video Keyframes & ≥98% Accuracy Gate ────────────

test('OpenVINO binary RGB packing and mask/depth resampling match argilla_npu.py wire protocol', () => {
  const src: RgbaImageData = { width: 64, height: 128, data: new Uint8ClampedArray(64 * 128 * 4) };
  paintRect(src, 0, 0, 64, 128, [120, 140, 160, 255]);
  paintRect(src, 16, 16, 48, 112, [210, 90, 40, 255]);

  const rgb320 = packRgbaToRgbBytes(src, 320);
  assert.equal(rgb320.byteLength, 320 * 320 * 3, 'U2Net cutout payload is exact 320x320x3 RGB bytes');
  const rgb518 = packRgbaToRgbBytes(src, 518);
  assert.equal(rgb518.byteLength, 518 * 518 * 3, 'MoGe-2/Depth payload is exact 518x518x3 RGB bytes');

  const maskSmall = new Uint8Array(16 * 16).fill(0);
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) maskSmall[y * 16 + x] = 255;
  const maskBig = resampleUint8Mask(maskSmall, 16, 16, 64, 128);
  assert.equal(maskBig.length, 64 * 128);
  assert.equal(maskBig[64 * 64 + 32], 255, 'center of resampled alpha matte stays opaque');
  assert.equal(maskBig[0], 0, 'corner stays transparent');

  const depthSmall = new Float32Array(8 * 8).fill(0.5);
  depthSmall[4 * 8 + 4] = 1.0;
  const depthBig = resampleFloat32Field(depthSmall, 8, 8, 32, 32);
  assert.equal(depthBig.length, 32 * 32);
  assert.ok(depthBig[17 * 32 + 17] > 0.75, 'resampled depth preserves near peak');
});

test('splitCharacterSheet splits 2x2 turnaround & 3x2 head+expression sheets and detects two-layer tailored suit', async () => {
  // Build a synthetic 2x2 turnaround sheet on studio grey (like rhea-turnaround-sheet.jpg)
  const W = 200, H = 300;
  const sheet: RgbaImageData = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  paintRect(sheet, 0, 0, W, H, [118, 118, 120, 255]);       // studio grey backdrop
  paintRect(sheet, 98, 0, 102, H, [8, 8, 8, 255]);          // vertical black divider
  paintRect(sheet, 0, 148, W, 152, [8, 8, 8, 255]);         // horizontal black divider

  const drawSuitFigure = (ox: number, oy: number, narrow: boolean, isBack: boolean) => {
    const cx = ox + 49;
    const hw = narrow ? 10 : 18;
    // tailored dark charcoal blazer
    paintRect(sheet, cx - hw, oy + 34, cx + hw, oy + 80, [56, 58, 64, 255]);
    // dark brown hair crown + shoulder-length back waves (drawn over back blazer just like real hair!)
    paintRect(sheet, cx - 9, oy + 12, cx + 9, oy + (isBack ? 48 : 22), [52, 36, 26, 255]);
    if (!isBack) paintRect(sheet, cx - 7, oy + 20, cx + 7, oy + 32, [198, 142, 112, 255]); // warm skin face
    if (!isBack && !narrow) {
      // cream knit shell inside open blazer + thin red lapel piping
      paintRect(sheet, cx - 5, oy + 35, cx + 5, oy + 62, [232, 220, 194, 255]);
      paintRect(sheet, cx - 7, oy + 35, cx - 5, oy + 62, [186, 36, 48, 255]);
      paintRect(sheet, cx + 5, oy + 35, cx + 7, oy + 62, [186, 36, 48, 255]);
    }
    // slim charcoal trousers (split legs in front/back)
    if (narrow) {
      paintRect(sheet, cx - 7, oy + 80, cx + 7, oy + 132, [48, 50, 56, 255]);
    } else {
      paintRect(sheet, cx - 12, oy + 80, cx - 2, oy + 132, [48, 50, 56, 255]);
      paintRect(sheet, cx + 2, oy + 80, cx + 12, oy + 132, [48, 50, 56, 255]);
    }
    // black pumps
    paintRect(sheet, cx - 11, oy + 132, cx - 3, oy + 140, [22, 22, 26, 255]);
    paintRect(sheet, cx + 3, oy + 132, cx + 11, oy + 140, [22, 22, 26, 255]);
  };

  drawSuitFigure(0, 0, false, false);      // top-left: front
  drawSuitFigure(102, 0, false, false);    // top-right: threeQuarter
  drawSuitFigure(0, 152, true, false);     // bottom-left: profile
  drawSuitFigure(102, 152, false, true);   // bottom-right: back

  const split = splitCharacterSheet(sheet, 'turnaround');
  assert.equal(split.layout, 'grid_2x2');
  assert.deepEqual(split.panels.map((p) => p.role), ['front', 'threeQuarter', 'profile', 'back']);

  const base = createDefaultHolisticCharacter('rhea-test', 'Rhea');
  const res = await extractHolisticCharacterFromPhoto(
    { turnaroundRgba: sheet },
    base,
    { skipNetwork: true },
  );
  assert.equal(res.analysis.viewsUsed.length, 4, 'used all 4 turnaround views');
  assert.equal(res.analysis.hasOuterLayer, true, 'detected outer blazer over contrasting cream inner shell');
  assert.ok(res.analysis.trimAccentHex, 'detected red lapel piping accent trim');
  assert.ok(res.analysis.measurement.depthProfile32 !== null, 'measured 32-slice profile depth curve');
  assert.equal(res.doc.wardrobe.garments.length, 3, 'extracted inner top + outer blazer + trousers');
  assert.ok(res.analysis.measurement.hairBackLengthRatio >= 0.22, 'measured shoulder-length waves from back panel');

  // Parametric-only run without rendered viewport comparison MUST NOT falsely claim 98%
  assert.equal(res.accuracy.passesGate, false, 'unverified parametric extraction cannot falsely pass 98% gate');
  assert.ok(res.accuracy.overallPct <= 82, `honesty cap keeps unverified score <= 82% (got ${res.accuracy.overallPct}%)`);

  // Also test 3x2 head + expression sheet splitting
  const headSheet: RgbaImageData = { width: 240, height: 160, data: new Uint8ClampedArray(240 * 160 * 4) };
  paintRect(headSheet, 0, 0, 240, 160, [122, 122, 124, 255]);
  paintRect(headSheet, 79, 0, 82, 160, [6, 6, 6, 255]);
  paintRect(headSheet, 159, 0, 162, 160, [6, 6, 6, 255]);
  paintRect(headSheet, 0, 79, 240, 82, [6, 6, 6, 255]);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      paintRect(headSheet, c * 80 + 20, r * 80 + 16, c * 80 + 60, r * 80 + 70, [196, 140, 110, 255]);
    }
  }
  const headFit = await extractHolisticCharacterFromPhoto({ headSheetRgba: headSheet }, res.doc, {
    production: true, skipNetwork: true,
  });
  assert.deepEqual(headFit.doc.anatomy.sculpt, res.doc.anatomy.sculpt);
  assert.deepEqual(headFit.doc.anatomy.sliders, res.doc.anatomy.sliders);
  assert.deepEqual(headFit.doc.wardrobe, res.doc.wardrobe);
  const hSplit = splitCharacterSheet(headSheet, 'head_sheet');
  assert.equal(hSplit.layout, 'grid_3x2');
  assert.deepEqual(
    hSplit.panels.map((p) => p.role),
    ['headFront', 'headThreeQuarter', 'headProfile', 'exprSmile', 'exprFrown', 'exprSurprise'],
  );
});

test('selectCanonicalVideoFrames extracts front, profile, back and expression frames; accuracy gate enforces >=98% threshold', async () => {
  const mkFrame = (timeSec: number, width: number, skin: boolean, mouthDark: boolean): { timeSec: number; rgba: RgbaImageData } => {
    const img: RgbaImageData = { width: 80, height: 140, data: new Uint8ClampedArray(80 * 140 * 4) };
    paintRect(img, 0, 0, 80, 140, [115, 115, 118, 255]);
    const hw = Math.floor(width / 2);
    paintRect(img, 40 - hw, 12, 40 + hw, 34, skin ? [204, 150, 118, 255] : [45, 32, 24, 255]);
    if (skin && mouthDark) paintRect(img, 36, 26, 44, 31, [40, 18, 20, 255]);
    paintRect(img, 40 - hw - 4, 34, 40 + hw + 4, 128, [52, 58, 72, 255]);
    return { timeSec, rgba: img };
  };

  const frames = [
    mkFrame(0.0, 28, true, false),   // neutral front
    mkFrame(0.5, 22, true, false),   // 3/4
    mkFrame(1.0, 14, true, false),   // narrow profile
    mkFrame(1.5, 28, false, false),  // back (hair only)
    mkFrame(2.0, 28, true, true),    // peak open-mouth expression
  ];
  const sel = selectCanonicalVideoFrames(frames);
  assert.equal(sel.front?.timeSec, 0.0, 'picked neutral front frame');
  assert.equal(sel.back?.timeSec, 1.5, 'picked faceless back frame');
  assert.equal(sel.profile?.timeSec, 1.0, 'picked narrowest profile frame');
  assert.ok(sel.expressionFrames.length >= 1, 'captured expression peak frame');

  // Accuracy gate: exact match against reference views + strong ArcFace + video expression tracking PASSES 98%
  const base = createDefaultHolisticCharacter('acc-1', 'VerifiedHero');
  const res = await extractHolisticCharacterFromPhoto(
    { rgba: frames[0].rgba },
    base,
    { skipNetwork: true },
  );
  const frontPanel = res.panels[0];
  const passReport = evaluateCharacterAccuracy({
    doc: res.doc,
    referencePanels: [frontPanel],
    measurement: res.analysis.measurement,
    renderedViews: { [frontPanel.role]: frontPanel.rgba },
    arcFaceCosine: 0.72,
    videoExpressionExplained: 0.99,
    hasProjectedHeadTexture: true,
    hasProjectedGarmentTexture: true,
    targetPct: ACCURACY_TARGET_PCT,
  });
  assert.equal(passReport.passesGate, true, `identical verified render passes >=98% gate (got ${passReport.overallPct}%)`);
  assert.ok(passReport.overallPct >= 98.0);
  assert.ok(calibrateArcFaceToPct(0.22) < 30, 'Rhea current ArcFace 0.22 scores honestly low (<30%)');
  assert.ok(calibrateArcFaceToPct(0.68) >= 98, 'same-person ArcFace 0.68 passes 98% identity threshold');

  // Low ArcFace (0.20) or mismatched render FAILS 98% gate and flags export readiness
  const failReport = evaluateCharacterAccuracy({
    doc: res.doc,
    referencePanels: [frontPanel],
    measurement: res.analysis.measurement,
    renderedViews: { [frontPanel.role]: frames[2].rgba }, // narrow profile vs wide front -> poor IoU
    arcFaceCosine: 0.20,
    targetPct: ACCURACY_TARGET_PCT,
  });
  assert.equal(failReport.passesGate, false, 'poor silhouette + 0.20 ArcFace must fail 98% gate');
  assert.ok(failReport.diagnostics.some((d) => d.area === 'face_identity' && d.severity === 'blocker'));
  assert.ok(failReport.diagnostics.some((d) => d.area === 'silhouette'));

  const gatedDoc = structuredClone(res.doc);
  gatedDoc.accuracy = { ...failReport };
  const exportCheck = evaluateExportReadiness(gatedDoc);
  assert.equal(exportCheck.ready, false, 'export readiness blocks ship when accuracy gate fails');
  assert.equal(exportCheck.checks.find((c) => c.id === 'sheet_accuracy_gate')?.status, 'fail');
});

// ── 12. AAA Multi-Tier Hair Engine, Sheet Grooming Profile & Apex Production Config Persistence ───────────────

test('AAA Hair Engine generates synchronized 4-tier atlas with dilated non-black gutters and curved 3-vertex cards', () => {
  const atlas = getAaaHairAtlas(256);
  assert.equal(atlas.size, 256);
  assert.equal(atlas.columns, 8);

  const albedo = atlas.albedoMap.image.data as Uint8Array;
  const normal = atlas.normalMap.image.data as Uint8Array;
  const prop = atlas.propMap.image.data as Uint8Array;
  assert.equal(albedo.length, 256 * 256 * 4);
  assert.equal(normal.length, 256 * 256 * 4);
  assert.equal(prop.length, 256 * 256 * 4);

  // Verify non-black dilated gutters (prevents grey/black mipmap fringes!) and Tier 1 > Tier 3 alpha coverage
  const colW = 256 / 8;
  let tier1Alpha = 0, tier1Cnt = 0;
  let tier3Alpha = 0, tier3Cnt = 0;
  let gutterChecked = 0;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const o = (y * 256 + x) * 4;
      const a = albedo[o + 3];
      if (a === 0) {
        assert.ok(albedo[o] > 40 && albedo[o + 1] > 40 && albedo[o + 2] > 40, 'transparent gutter pixels carry non-black RGB dilation');
        gutterChecked++;
      }
      if (x < colW * 2) { tier1Alpha += a; tier1Cnt++; }
      else if (x >= colW * 5 && x < colW * 7) { tier3Alpha += a; tier3Cnt++; }
    }
  }
  assert.ok(gutterChecked > 100, 'verified transparent gutter dilation pixels');
  const tier1Mean = tier1Alpha / (tier1Cnt * 255);
  const tier3Mean = tier3Alpha / (tier3Cnt * 255);
  assert.ok(tier1Mean > tier3Mean * 1.4, `Tier 1 dense core (${tier1Mean.toFixed(2)}) > Tier 3 wispy breakup (${tier3Mean.toFixed(2)})`);

  // Verify 3-vertex arched cross-section geometry with unit normals & root-to-tip melanin gradient
  const geo = buildCurvedHairCardsGeometry(
    [{
      points: [[0, 1.7, 0], [0.02, 1.55, 0.01], [0.03, 1.4, 0.02]],
      facing: [[0, 0, 1], [0, 0, 1], [0, 0, 1]],
      width: 0.04,
      arch: 0.24,
      column: 1,
    }],
    { root: new THREE.Color('#1c1512'), mid: new THREE.Color('#3b2c25'), tip: new THREE.Color('#5a4236') },
  );
  const posAttr = geo.getAttribute('position');
  const norAttr = geo.getAttribute('normal');
  const colAttr = geo.getAttribute('color');
  assert.equal(posAttr.count, 9, '3 guide points x 3 cross-section vertices = 9 vertices');
  assert.equal(geo.index?.count, 24, '2 quads x 2 triangles x 2 segments = 24 indices');
  // Center ridge bulges outward (+Z) relative to left/right edges
  assert.ok(posAttr.getZ(1) > posAttr.getZ(0) && posAttr.getZ(1) > posAttr.getZ(2), 'curved card center ridge arches outward');
  // Normals and per-vertex 3D curve tangents (`aHairTangent`) are unit-length
  const tanAttr = geo.getAttribute('aHairTangent');
  assert.ok(tanAttr && tanAttr.count === posAttr.count, 'every hair card vertex carries a true 3D curve tangent');
  for (let i = 0; i < norAttr.count; i++) {
    const len = Math.hypot(norAttr.getX(i), norAttr.getY(i), norAttr.getZ(i));
    assert.ok(Math.abs(len - 1) < 1e-3, `normal ${i} is unit-length (got ${len})`);
    const tlen = Math.hypot(tanAttr.getX(i), tanAttr.getY(i), tanAttr.getZ(i));
    assert.ok(Math.abs(tlen - 1) < 1e-3, `aHairTangent ${i} is unit-length (got ${tlen})`);
  }
  // Tip ridge is brighter than root ridge
  assert.ok(colAttr.getX(7) > colAttr.getX(1), 'root-to-tip melanin + AO gradient darkens roots relative to tips');
});

test('normaliseAvatar preserves projected HeadSkin, tailored garmentOverrides, and sheet-driven hairProfile for Apex production', async () => {
  const base = createDefaultHolisticCharacter('apex-persist', 'Rhea');
  const img: RgbaImageData = { width: 80, height: 160, data: new Uint8ClampedArray(80 * 160 * 4) };
  paintRect(img, 0, 0, 80, 160, [120, 120, 122, 255]);
  paintRect(img, 28, 10, 52, 24, [42, 30, 24, 255]);
  paintRect(img, 32, 20, 48, 34, [196, 144, 114, 255]);
  paintRect(img, 22, 36, 58, 78, [44, 46, 52, 255]);
  paintRect(img, 35, 37, 45, 60, [230, 218, 194, 255]);
  paintRect(img, 26, 78, 37, 144, [42, 44, 50, 255]);
  paintRect(img, 43, 78, 54, 144, [42, 44, 50, 255]);

  const res = await extractHolisticCharacterFromPhoto({ rgba: img }, base, { skipNetwork: true });
  const hp = res.doc.hair.sheetProfile;
  assert.ok(hp, 'extraction attaches continuous HairSheetProfile');
  assert.ok(hp!.crownLiftM >= 0.009 && hp!.crownLiftM <= 0.045);
  assert.ok(hp!.templeVolumeM >= 0.008 && hp!.templeVolumeM <= 0.040);
  assert.ok(hp!.rootHex.startsWith('#') && hp!.midHex.startsWith('#') && hp!.tipHex.startsWith('#'));

  const cfg = normaliseAvatar({
    name: 'Rhea',
    skin: res.analysis.skinHex,
    head: { tex: 'player-head.png', rect: [0.32, 0.24, 0.68, 0.62], sclera: '#d8cdc4' },
    outfit: {
      top: 'shell-cream',
      outer: 'blazer-anchor',
      bottom: 'trousers-anchor',
      feet: 'heel-black',
      hair: res.analysis.hairStyleId,
      hairColor: res.analysis.hairHex,
      garmentOverrides: {
        outer: { color: '#272425', pattern: 'plain' },
        top: { color: '#cec0ab', pattern: 'knit' },
      },
      hairProfile: hp,
    },
  });
  assert.equal(cfg.head?.tex, 'player-head.png', 'HeadSkin texture URL preserved');
  assert.deepEqual(cfg.head?.rect, [0.32, 0.24, 0.68, 0.62], 'HeadSkin rect preserved');
  assert.equal(cfg.head?.sclera, '#d8cdc4', 'HeadSkin sclera preserved');
  assert.equal(cfg.outfit?.garmentOverrides?.outer?.color, '#272425', 'garmentOverrides preserved');
  assert.equal(cfg.outfit?.hairProfile?.midHex, hp!.midHex, 'hairProfile preserved across normaliseAvatar');
});

// ── 13. Multi-View 3D Head Geometry Resculpter (Front + 3/4 Triangulation + 90° Profile Carving) ──────────────

test('fitHeadGeometryFromMultiView triangulates 3D depth, carves 90-deg profile & narrows wide base head cage', () => {
  // Build a small spherical head cage (~122 verts) and synthesize a narrower, more prominent-nose target face!
  const sphere = new THREE.SphereGeometry(0.10, 12, 10);
  const posAttr = sphere.getAttribute('position');
  const uvAttr = sphere.getAttribute('uv');
  const idxAttr = sphere.getIndex()!;
  const nv = posAttr.count;
  const position = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const pinned = new Uint8Array(nv);
  const region = new Uint8Array(nv).fill(1);
  const skinIndex = new Uint16Array(nv * 4);
  const skinWeight = new Float32Array(nv * 4);
  const bodyVertex = new Uint32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = posAttr.getX(i), y = posAttr.getY(i) + 1.65, z = posAttr.getZ(i);
    position[i * 3] = x; position[i * 3 + 1] = y; position[i * 3 + 2] = z;
    uv[i * 2] = uvAttr.getX(i); uv[i * 2 + 1] = uvAttr.getY(i);
    if (y < 1.565) pinned[i] = 1; // pin neck base
    skinWeight[i * 4] = 1;
    bodyVertex[i] = i;
  }
  const cage: HeadCage = {
    position,
    index: Uint32Array.from(idxAttr.array as ArrayLike<number>),
    uv,
    region,
    skinIndex,
    skinWeight,
    pinned,
    bodyVertex,
  };
  const levels = buildHeadLevels(cage, 1);
  const L1 = levels[1];
  const nL1 = L1.position.length / 3;

  // Bind 478 synthetic landmarks onto front-facing level-1 vertices (z > 0.01)
  const frontVerts: number[] = [];
  for (let i = 0; i < nL1; i++) {
    if (L1.position[i * 3 + 2] > 0.015 && !L1.pinned[i]) frontVerts.push(i);
  }
  const vertexMap = new Array<number>(478).fill(-1);
  for (let k = 0; k < 468; k++) vertexMap[k] = frontVerts[k % frontVerts.length];
  // Put landmark 1 (nose tip) at max +Z, landmark 152 (chin) at min Y front, landmark 9 (brow) at upper front
  let noseV = frontVerts[0], chinV = frontVerts[0], browV = frontVerts[0];
  for (const v of frontVerts) {
    if (L1.position[v * 3 + 2] > L1.position[noseV * 3 + 2]) noseV = v;
    if (L1.position[v * 3 + 1] < L1.position[chinV * 3 + 1]) chinV = v;
    if (L1.position[v * 3 + 1] > L1.position[browV * 3 + 1] && Math.abs(L1.position[v * 3]) < 0.03) browV = v;
  }
  vertexMap[1] = noseV;
  vertexMap[152] = chinV;
  vertexMap[9] = browV;
  const binding = { level: 1, vertices: nL1, vertex: vertexMap };

  // Target face: 14% narrower X cheeks/jaw AND +12 mm deeper nose bridge in Z!
  const W = 256, H = 256, scale = 900;
  const target3D = (v: number): [number, number, number] => {
    const x = L1.position[v * 3] * 0.86;
    const y = L1.position[v * 3 + 1];
    const zBoost = Math.exp(-((L1.position[v * 3]) ** 2 + (y - 1.65) ** 2) / (2 * 0.035 ** 2)) * 0.012;
    const z = L1.position[v * 3 + 2] + zBoost;
    return [x, y, z];
  };
  const yaw = 0.65; // ~37° 3/4 view!
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const frontLm = Array.from({ length: 478 }, (_, k) => {
    const v = vertexMap[k] >= 0 ? vertexMap[k] : noseV;
    const [x, y, z] = target3D(v);
    return {
      x: 0.5 + (x * scale) / W,
      y: 0.5 - ((y - 1.65) * scale) / H,
      z: -(z * scale) / W,
    };
  });
  const qLm = Array.from({ length: 478 }, (_, k) => {
    const v = vertexMap[k] >= 0 ? vertexMap[k] : noseV;
    const [x, y, z] = target3D(v);
    const xr = x * cy + z * sy;
    const zr = -x * sy + z * cy;
    return {
      x: 0.5 + (xr * scale) / W,
      y: 0.5 - ((y - 1.65) * scale) / H,
      z: -(zr * scale) / W,
    };
  });

  // Synthetic 90° right-facing profile panel with warm skin front edge + dark hair back edge
  const profRgba: RgbaImageData = { width: 200, height: 240, data: new Uint8ClampedArray(200 * 240 * 4) };
  const profMask = new Uint8Array(200 * 240);
  paintRect(profRgba, 0, 0, 200, 240, [118, 118, 120, 255]);
  for (let y = 30; y <= 210; y++) {
    const yWorld = 1.65 - (y - 120) / scale;
    const rel = (y - 120) / 85;
    if (Math.abs(rel) > 1) continue;
    const half = Math.sqrt(Math.max(0, 1 - rel * rel)) * 0.10 * scale;
    const noseBump = Math.exp(-((yWorld - 1.65) ** 2) / (2 * 0.018 ** 2)) * 0.015 * scale;
    const lx = Math.max(4, Math.round(100 - half));
    const rx = Math.min(195, Math.round(100 + half + noseBump));
    for (let x = lx; x <= rx; x++) {
      const idx = y * 200 + x;
      profMask[idx] = 1;
      const o = idx * 4;
      const isFront = x > 100;
      profRgba.data[o] = isFront ? 202 : 42;
      profRgba.data[o + 1] = isFront ? 148 : 32;
      profRgba.data[o + 2] = isFront ? 118 : 26;
      profRgba.data[o + 3] = 255;
    }
  }

  const report = fitHeadGeometryFromMultiView(
    cage,
    { lm: frontLm, width: W, height: H },
    { lm: qLm, width: W, height: H },
    { rgba: profRgba, mask: profMask },
    {
      binding,
      levels,
      stiffness: 16,
      eyeRef: { L: [0.032, 1.67, 0.075], R: [-0.032, 1.67, 0.075], radius: 0.012 },
      skinRgb: [202, 148, 118],
      hairRgb: [42, 32, 26],
    },
  );
  assert.equal(report.triangulated3Q, true, 'detected 37° parallax and triangulated 3D depth across Front + 3/4');
  assert.equal(report.profileFacing, 1, 'auto-detected right-facing 90° profile from front skin edge');
  assert.ok(report.viewsUsed.includes('headFront') && report.viewsUsed.includes('headThreeQuarter') && report.viewsUsed.includes('headProfile'), 'fused all 3 views');
  assert.ok(report.afterMm < report.beforeMm * 0.5, `Laplacian cage fit cut 3D RMS error >50% (${report.beforeMm}mm -> ${report.afterMm}mm)`);
  assert.ok(report.cageMoveMaxMm > 5.0, `actually resculpted 3D cage vertices in XYZ (max ${report.cageMoveMaxMm}mm)`);
  assert.ok(report.likeness.v.length > 20 && report.likeness.eye?.L && report.likeness.eye?.R, 'emitted cage likeness with fitted eyeball offsets');

  // Verify normaliseAvatar preserves faceShape.eye for Apex production persistence
  const norm = normaliseAvatar({ name: 'Rhea', faceShape: report.likeness });
  assert.deepEqual(norm.faceShape?.eye?.L, report.likeness.eye?.L, 'normaliseAvatar preserves fitted left eyeball offset');
  assert.deepEqual(norm.faceShape?.eye?.R, report.likeness.eye?.R, 'normaliseAvatar preserves fitted right eyeball offset');
  assert.ok(buildLandmarkWeights(478)[1] > buildLandmarkWeights(478)[200], 'structural nose landmark weighted higher than generic mid-cheek');
  assert.ok(solveWeakPerspective(L1.position, frontLm.slice(0, nL1).map((p) => ({ x: p.x * W, y: p.y * H })), [0, 1, 2, 3, 4, 5, 6, 7], new Float32Array(nL1).fill(1)) !== null);
  assert.ok(encodeCageLikeness(cage, report.cageDelta).v.length > 0);
  const profOnly = buildProfileOutlineFrame(
    0,
    { rgba: profRgba, mask: profMask },
    { noseY: 1.65, noseZ: 0.11, chinY: 1.57, chinZ: 0.08, browY: 1.71, crownY: 1.75 },
    scale,
    [65, 16, 20],
    [15, 4, 4],
  );
  assert.equal(profOnly.facing, 1);
  assert.ok(profOnly.frame && profOnly.frame.rows.length >= 20, 'extracted dense 90° profile outline rows');
});

// ── 14. Automatic Recursive Self-Learning Agentic Rig Inspector & Lesson Memory ─────────────────────────────

test('runRecursiveAgenticRigLoop catches floating hair, ear occlusion & recessed eyes, repairs them recursively, and learns verified priors', async () => {
  const base = createDefaultHolisticCharacter('agentic-1', 'Rhea');
  const img: RgbaImageData = { width: 80, height: 160, data: new Uint8ClampedArray(80 * 160 * 4) };
  paintRect(img, 0, 0, 80, 160, [120, 120, 122, 255]);
  paintRect(img, 28, 10, 52, 24, [42, 30, 24, 255]);
  paintRect(img, 32, 20, 48, 34, [196, 144, 114, 255]);
  paintRect(img, 22, 36, 58, 78, [44, 46, 52, 255]);
  paintRect(img, 35, 37, 45, 60, [230, 218, 194, 255]);
  paintRect(img, 26, 78, 37, 144, [42, 44, 50, 255]);
  paintRect(img, 43, 78, 54, 144, [42, 44, 50, 255]);
  const res = await extractHolisticCharacterFromPhoto({ rgba: img }, base, { skipNetwork: true });

  // Simulate a live 3D rig with 3 real obvious defects at start:
  //   1. Floating crown (36 mm tall vs 13 mm reference)
  //   2. Hair occluding exposed ears (42 ear-box vertices)
  //   3. Sunken eyeballs (-2.1 mm behind central eyelid margin)
  let state: AgenticRigLoopState = {
    hairProfile: {
      ...res.analysis.measurement.hairProfile,
      crownLiftM: 0.036,
      crownProfileMm: [9, 36, 28, 18],
      earExposed: false,
      halfUpGather: true,
    },
    eyeZOffsetM: -0.0021,
    sliders: { ...res.doc.anatomy.sliders },
    sculpt: { ...res.doc.anatomy.sculpt },
  };
  const store = createSeedLessonStore();
  // Start with a fresh empty store to verify true learning from scratch!
  store.lessons = [];
  store.totalRuns = 0;

  const telemetryFromState = (s: AgenticRigLoopState): Rig3DGeometryTelemetry => ({
    hairCardCount: 180,
    hairRootMeanGapMm: s.hairProfile.crownLiftM > 0.024 ? 5.2 : 0.4,
    hairRootMaxGapMm: s.hairProfile.crownLiftM > 0.024 ? 11.4 : 1.8,
    hairCrownMaxLiftMm: Math.round(s.hairProfile.crownLiftM * 1000),
    hairEarIntrusionCount: s.hairProfile.earExposed ? 2 : 42,
    eyeCorneaVsCentralLidMm: Math.round((0.9 + s.eyeZOffsetM * 1000) * 100) / 100,
    eyeBilateralZDiffMm: 0.2,
    foreheadProfileBumpMm: 1.1,
  });

  // Verify standalone inspection catches all 3 blockers before repair!
  const beforeCheck = inspectRigComprehensively({
    doc: res.doc,
    referencePanels: res.panels,
    renderedViews: { [res.panels[0].role]: res.panels[0].rgba },
    measurement: res.analysis.measurement,
    telemetry: telemetryFromState(state),
    hasProjectedHeadTexture: true,
    hairProfile: { ...state.hairProfile, earExposed: true },
  });
  assert.ok(beforeCheck.defects.some((d) => d.code === 'hair_scalp_gap' && d.severity === 'blocker'), 'flagged floating scalp gap');
  assert.ok(beforeCheck.defects.some((d) => d.code === 'hair_crown_too_tall' && d.severity === 'blocker'), 'flagged beehive crown height');
  assert.ok(beforeCheck.defects.some((d) => d.code === 'eye_recessed' && d.severity === 'blocker'), 'flagged recessed side-profile eyes');

  const loopRes = await runRecursiveAgenticRigLoop({
    adapter: {
      getDoc: () => res.doc,
      getState: () => state,
      applyState: (next) => { state = next; },
      captureViews: async () => ({ [res.panels[0].role]: res.panels[0].rgba }),
      collectTelemetry: () => telemetryFromState(state),
    },
    referencePanels: res.panels,
    measurement: res.analysis.measurement,
    hasProjectedHeadTexture: true,
    lessonStore: store,
    maxIterations: 4,
  });

  assert.ok(loopRes.finalQualityPct > loopRes.initialQualityPct + 10, `recursive loop lifted rig quality (${loopRes.initialQualityPct}% -> ${loopRes.finalQualityPct}%)`);
  assert.equal(loopRes.finalDefects.filter((d) => d.severity === 'blocker').length, 0, 'cleared all 3D geometry blockers');
  assert.ok(state.hairProfile.crownLiftM <= 0.018, `fixed crown height (${state.hairProfile.crownLiftM}m)`);
  assert.ok(state.eyeZOffsetM > -0.001, `fixed recessed eyeball seating (${state.eyeZOffsetM}m)`);
  assert.ok(store.lessons.length >= 2 && store.totalRuns === 1, 'recorded verified lessons into self-learning memory');

  // Verify rollback confidence decay when a bad heuristic regresses score
  const badLesson = recordLessonOutcome(store, {
    defectCode: 'body_waist_mismatch',
    contextTags: ['outer_blazer'],
    actionKey: 'body.waistDelta',
    deltaValue: 0.2,
    scoreGain: -3.0,
    blockersReduced: 0,
    rolledBack: true,
    note: 'regressive step',
  });
  assert.ok(badLesson.confidence < 0.50 && badLesson.rollbacks === 1, 'rollback decays lesson confidence below prior auto-apply threshold');
  assert.equal(findMatchingLessons(store, ['outer_blazer'], 0.65).some((l) => l.id === badLesson.id), false, 'low-confidence lesson is excluded from Pass 0 auto-priors');
});

// ── 15. MetaHuman Universal Hair Standard, Coarticulated Speech Visemes & Biomechanical Body Poser ───────────

test('Universal AAA Hair Standard automatically handles every non-bald hairstyle across all 5 groom archetypes', () => {
  for (const st of HAIR_STYLES) {
    if (st.id === 'bald' || st.crop) {
      assert.equal(argillaHandles(st), null, 'bald has none, and a crop is single hairs on the scalp (cropHair.ts), not cards');
    } else {
      assert.ok(argillaHandles(st) !== null, `every non-bald style (${st.id}) automatically routes through AAA groom engine`);
    }
  }
  const fakeMap = {
    head: {
      centre: new THREE.Vector3(0, 1.65, 0),
      crown: 1.77,
      chinY: 1.51,
      mouthY: 1.56,
      radius: 0.095,
      eyeL: new THREE.Vector3(0.032, 1.64, 0.082),
      eyeR: new THREE.Vector3(-0.032, 1.64, 0.082),
    },
  } as any;
  const snap = (p: [number, number, number], lift: number) => {
    const dx = p[0], dy = p[1] - 1.65, dz = p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / l, ny = dy / l, nz = dz / l;
    const r = 0.095 + lift;
    return { p: [nx * r, 1.65 + ny * r, nz * r] as [number, number, number], n: [nx, ny, nz] as [number, number, number] };
  };
  const fakeScalp = { centre: [0, 1.65, 0] as [number, number, number], radii: [0.09, 0.11, 0.10] as [number, number, number], crown: 1.77, brow: 1.66 };
  const samples = ['quiff', 'afro', 'bun', 'ponytail', 'halfUpWaves'];
  const modes = new Set<string>();
  for (const id of samples) {
    const st = HAIR_STYLES.find((h) => h.id === id)!;
    modes.add(resolveGroomMode(st));
    const res = generateAaaHairGuides(fakeMap, st, '#2c1e16', fakeScalp, snap);
    assert.ok(res.coreGuides.length >= 35, `${id} generates dense curved AAA guides (got ${res.coreGuides.length})`);
    if (id === 'bun' || id === 'ponytail') assert.ok(res.tieAt, `${id} includes sculpted hair-tie attachment`);
    const geo = buildCurvedHairCardsGeometry(res.coreGuides.slice(0, 6), res.palette);
    assert.ok(geo.getAttribute('aHairTangent').count === geo.getAttribute('position').count, `${id} carries per-vertex 3D tangents`);
  }
  assert.equal(modes.size, 5, 'covered all 5 universal groom modes (short, curly, bun, ponytail, hanging)');

  const mat = createAaaHairMaterial({ color: '#2b1e17' });
  assert.equal(mat.userData.isAaaHair, true, 'exports WebGPU TSL parity flag');
  assert.ok(mat.userData.hairTrtColor?.value instanceof THREE.Color, 'carries warm TRT melanin bounce tint');
  assert.ok(mat.userData.hairTtColor?.value instanceof THREE.Color, 'carries backlit TT transmission halo tint');
});

test('MetaHuman facial coupling: Duchenne smile engages orbicularis squint & driveSpeechVisemes produces coarticulated visemes', () => {
  const out: Record<string, number> = {};
  rigPose({ mouthSmileLeft: 0.85, mouthSmileRight: 0.85 }, { yaw: 0.35, pitch: 0 }, out);
  assert.ok((out.cheekSquintLeft ?? 0) > 0.35, 'Duchenne smile raises cheek');
  assert.ok((out.eyeSquintLeft ?? 0) > 0.12, 'Duchenne smile gently engages outer orbicularis squint');
  assert.ok((out.eyeLookOutLeft ?? 0) > 0.05 && (out.eyeLookInRight ?? 0) > 0.05, 'horizontal gaze couples lid corners');

  // Sweep speech over 2 seconds at variable loudness: verify jaw, bilabial closures, rounded vowels, spread vowels, and brow accents all trigger!
  let maxJaw = 0, maxFunnel = 0, maxBilabial = 0, maxSpread = 0, maxBrow = 0;
  for (let i = 0; i < 60; i++) {
    const t = i * 0.04;
    const lvl = 0.08 + 0.72 * Math.abs(Math.sin(t * 3.8));
    const ch = driveSpeechVisemes(t, lvl, { energy: 1, baseSmile: 0.2 });
    maxJaw = Math.max(maxJaw, ch.jawOpen ?? 0);
    maxFunnel = Math.max(maxFunnel, ch.mouthFunnel ?? 0);
    maxBilabial = Math.max(maxBilabial, ch.mouthPressLeft ?? 0);
    maxSpread = Math.max(maxSpread, ch.mouthStretchLeft ?? 0);
    maxBrow = Math.max(maxBrow, ch.browInnerUp ?? 0);
    for (const v of Object.values(ch)) assert.ok(v >= 0 && v <= 1, 'all speech visemes stay bounded in [0, 1]');
  }
  assert.ok(maxJaw > 0.30 && maxFunnel > 0.15 && maxBilabial > 0.10 && maxSpread > 0.10 && maxBrow > 0.15,
    `coarticulated speech exercises full viseme range (jaw=${maxJaw.toFixed(2)}, funnel=${maxFunnel.toFixed(2)}, bilabial=${maxBilabial.toFixed(2)}, spread=${maxSpread.toFixed(2)}, brow=${maxBrow.toFixed(2)})`);
});

test('ContractPoser living idle and biomechanical walk animate spine, clavicles, pelvis, ankles, and cascading fingers', () => {
  // Build a real contract skeleton hierarchy from BONES
  const root = new THREE.Group();
  const byName = new Map<string, THREE.Bone>();
  for (const spec of BONES) {
    const b = new THREE.Bone();
    b.name = spec.name;
    byName.set(spec.name, b);
  }
  for (const spec of BONES) {
    const b = byName.get(spec.name)!;
    if (spec.parent && byName.has(spec.parent)) {
      const pSpec = BONE_BY_NAME.get(spec.parent)!;
      b.position.set(spec.ref[0] - pSpec.ref[0], spec.ref[1] - pSpec.ref[1], spec.ref[2] - pSpec.ref[2]);
      byName.get(spec.parent)!.add(b);
    } else {
      b.position.set(...spec.ref);
      root.add(b);
    }
  }
  root.updateMatrixWorld(true);
  const poser = new ContractPoser(root);

  // Idle at two phases: verify breathing ribcage, clavicle lift, hip weight shift, and cascading finger curl (little > index)
  poser.idle(1.1);
  const hips1 = byName.get('hips')!.quaternion.clone();
  const clav1 = byName.get('leftShoulder')!.quaternion.clone();
  const idxCurl = byName.get('leftIndexIntermediate')!.quaternion.angleTo(new THREE.Quaternion());
  const litCurl = byName.get('leftLittleIntermediate')!.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(litCurl > idxCurl * 1.3, `anatomical finger cascade curls pinky (${litCurl.toFixed(3)}) more than index (${idxCurl.toFixed(3)})`);

  // Compare across half a contra-posto cycle (1.1s -> 8.5s) where hip sway crosses from +side to -side
  poser.idle(8.5);
  assert.ok(hips1.angleTo(byName.get('hips')!.quaternion) > 0.018, 'living idle smoothly shifts pelvic weight over time');
  assert.ok(clav1.angleTo(byName.get('leftShoulder')!.quaternion) > 0.008, 'living idle breathes through clavicles');

  // Walk cycle: verify pelvic yaw/list, toe-off foot articulation, clavicle swing, and forearm elbow lag
  poser.walk({ phase: 0.7, amp: 0.65, run: false, air: 0, speed: 1.6, t: 0.5 });
  const hipsWalk = byName.get('hips')!.quaternion.angleTo(new THREE.Quaternion());
  const footWalk = byName.get('leftFoot')!.quaternion.angleTo(new THREE.Quaternion());
  const toesWalk = byName.get('rightToes')!.quaternion.angleTo(new THREE.Quaternion());
  const clavWalk = byName.get('leftShoulder')!.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(hipsWalk > 0.04, `biomechanical walk drives pelvic yaw/list (${hipsWalk.toFixed(3)} rad)`);
  assert.ok(footWalk > 0.04 && toesWalk > 0.05, `walk drives heel-strike & toe-off roll (foot=${footWalk.toFixed(3)}, toes=${toesWalk.toFixed(3)})`);
  assert.ok(clavWalk > 0.02, `walk drives clavicle follow-through (${clavWalk.toFixed(3)} rad)`);
});

test('C2 Chaikin hair spline smoothing eliminates hard angles and feathers tips cleanly', () => {
  const fakeMap = {
    head: {
      centre: new THREE.Vector3(0, 1.65, 0),
      crown: 1.77,
      chinY: 1.51,
      mouthY: 1.56,
      radius: 0.095,
      eyeL: new THREE.Vector3(0.032, 1.64, 0.082),
      eyeR: new THREE.Vector3(-0.032, 1.64, 0.082),
    },
  } as any;
  const snap = (p: [number, number, number], lift: number) => {
    const dx = p[0], dy = p[1] - 1.65, dz = p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / l, ny = dy / l, nz = dz / l;
    const r = 0.095 + lift;
    return { p: [nx * r, 1.65 + ny * r, nz * r] as [number, number, number], n: [nx, ny, nz] as [number, number, number] };
  };
  const fakeScalp = { centre: [0, 1.65, 0] as [number, number, number], radii: [0.09, 0.11, 0.10] as [number, number, number], crown: 1.77, brow: 1.66 };
  const style = HAIR_STYLES.find((h) => h.id === 'halfUpWaves')!;
  const res = generateAaaHairGuides(fakeMap, style, '#261c17', fakeScalp, snap);

  // Build individual card geometries for sample hanging wave guides and verify smooth turning angles + feathery tips
  let checked = 0;
  for (const g of res.coreGuides.filter((x) => x.points.length >= 20).slice(0, 20)) {
    const geo = buildCurvedHairCardsGeometry([g], res.palette);
    const pos = geo.getAttribute('position');
    const rows = pos.count / 3;
    assert.ok(rows > g.points.length, 'Chaikin C2 subdivision increases spline smoothness beyond raw guide points');
    let maxDeg = 0;
    for (let r = 1; r < rows - 1; r++) {
      // Measure centerline tangent change along hanging portion (rows after skull root)
      const i0 = (r - 1) * 3 + 1, i1 = r * 3 + 1, i2 = (r + 1) * 3 + 1;
      const v1 = new THREE.Vector3(pos.getX(i1) - pos.getX(i0), pos.getY(i1) - pos.getY(i0), pos.getZ(i1) - pos.getZ(i0));
      const v2 = new THREE.Vector3(pos.getX(i2) - pos.getX(i1), pos.getY(i2) - pos.getY(i1), pos.getZ(i2) - pos.getZ(i1));
      if (v1.length() < 1e-4 || v2.length() < 1e-4) continue;
      const deg = (v1.angleTo(v2) * 180) / Math.PI;
      if (deg > maxDeg) maxDeg = deg;
    }
    assert.ok(maxDeg < 26, `smoothed wave lock stays free of sharp hard bends (max turn ${maxDeg.toFixed(1)}°)`);
    // Verify feathery tip taper: tip width is <= 25% of mid-shaft width
    const midRow = Math.floor(rows * 0.45), tipRow = rows - 1;
    const widthAt = (row: number) => Math.hypot(
      pos.getX(row * 3 + 2) - pos.getX(row * 3),
      pos.getY(row * 3 + 2) - pos.getY(row * 3),
      pos.getZ(row * 3 + 2) - pos.getZ(row * 3),
    );
    assert.ok(widthAt(tipRow) <= widthAt(midRow) * 0.25, 'hanging hair cards taper cleanly to feathery tips');
    checked++;
  }
  assert.ok(checked >= 10, `inspected ${checked} hanging wave locks`);
});

test('Diverse fully-rigged body archetypes span Feminine/Masculine/Neutral builds with sculpt skeleton fit & posture clearance', () => {
  assert.ok(BODY_PRESETS.length >= 20, `at least 20 diverse body archetypes (got ${BODY_PRESETS.length})`);
  const groups = new Set(BODY_PRESETS.map((p) => p.group));
  assert.deepEqual([...groups].sort(), ['Feminine', 'Masculine', 'Neutral']);
  // Legacy preset IDs remain intact
  for (const id of ['f-adult', 'm-adult', 'f-athletic', 'm-athletic', 'f-full', 'm-full', 'f-elder', 'm-elder']) {
    assert.ok(BODY_PRESET_BY_ID.has(id), `legacy preset ${id} preserved`);
  }
  // Every sculpt key in every archetype is a real non-face SCULPT channel in [-1, 1]
  for (const p of BODY_PRESETS) {
    for (const [k, v] of Object.entries(p.sculpt ?? {})) {
      const ch = SCULPT_BY_ID.get(k);
      assert.ok(ch && !ch.face, `preset ${p.id} sculpt ${k} is a valid body sculpt channel`);
      assert.ok(v >= -1 && v <= 1, `preset ${p.id} sculpt ${k}=${v} in [-1, 1]`);
    }
  }
  // Sculpt-aware skeleton fitting moves shoulder, hip & neck pivots anatomically
  const bb = BODY_PRESET_BY_ID.get('m-bodybuilder')!;
  const pear = BODY_PRESET_BY_ID.get('f-pear')!;
  const petite = BODY_PRESET_BY_ID.get('f-petite')!;
  const heavy = BODY_PRESET_BY_ID.get('f-heavy')!;
  const slim = BODY_PRESET_BY_ID.get('m-slim')!;
  assert.ok(sculptBoneDelta('leftUpperArm', bb.sculpt)[0] > 0.015, 'bodybuilder widens left shoulder/arm joint pivot');
  assert.ok(sculptBoneDelta('rightUpperArm', bb.sculpt)[0] < -0.015, 'bodybuilder mirrors right shoulder/arm joint pivot');
  assert.ok(sculptBoneDelta('leftUpperLeg', pear.sculpt)[0] > 0.012, 'pear/curvy widens hip/upper-leg joint pivot');
  assert.ok(sculptBoneDelta('leftUpperArm', petite.sculpt)[0] < -0.006, 'petite narrows shoulder joint pivot');

  // Posture clearance scales smoothly so wider/heavier/muscular builds clear hips & thighs
  const pPetite = computeBodyPosture(petite.sliders, petite.sculpt);
  const pSlim = computeBodyPosture(slim.sliders, slim.sculpt);
  const pPear = computeBodyPosture(pear.sliders, pear.sculpt);
  const pHeavy = computeBodyPosture(heavy.sliders, heavy.sculpt);
  const pBb = computeBodyPosture(bb.sliders, bb.sculpt);
  assert.ok(pHeavy.armAbduct > pPetite.armAbduct + 0.12, `heavyweight arm clearance (${pHeavy.armAbduct.toFixed(3)}) >> petite (${pPetite.armAbduct.toFixed(3)})`);
  assert.ok(pHeavy.legStance > pPetite.legStance + 0.03, `heavyweight thigh clearance (${pHeavy.legStance.toFixed(3)}) >> petite (${pPetite.legStance.toFixed(3)})`);
  assert.ok(pPear.armAbduct > pPetite.armAbduct + 0.08, 'pear/curvy arm clearance clears wide hips');
  assert.ok(pBb.armAbduct > pSlim.armAbduct + 0.12, 'bodybuilder arm clearance clears lats & upper arms');
});

test('Agentic Inspector v2 diagnoses & repairs garment/skin Lab color mismatches and preserves lapel trimColor', async () => {
  // Lighting-compensated albedo shift pushes overly bright rendered charcoal blazer darker toward reference
  const compensated = computeCompensatedAlbedoHex('#555860', [48, 50, 56], [115, 118, 125], 0.55);
  const compR = parseInt(compensated.slice(1, 3), 16);
  assert.ok(compR < 0x55, `albedo shifted darker from 0x55 -> 0x${compR.toString(16)} to close studio brightening`);

  // Build synthetic front reference (dark charcoal blazer + cream inner + dark trousers) vs overly bright blue render
  const makeFigure = (outerRgb: [number, number, number], legRgb: [number, number, number]): RgbaImageData => {
    const img: RgbaImageData = { width: 80, height: 160, data: new Uint8ClampedArray(80 * 160 * 4) };
    paintRect(img, 0, 0, 80, 160, [120, 120, 122, 255]);
    paintRect(img, 28, 10, 52, 24, [38, 28, 24, 255]);
    paintRect(img, 32, 20, 48, 34, [196, 146, 118, 255]);
    paintRect(img, 20, 36, 60, 80, [...outerRgb, 255]);
    paintRect(img, 35, 37, 45, 58, [230, 218, 194, 255]);
    paintRect(img, 24, 80, 38, 148, [...legRgb, 255]);
    paintRect(img, 42, 80, 56, 148, [...legRgb, 255]);
    return img;
  };
  const refImg = makeFigure([44, 46, 52], [38, 40, 46]);
  const badRen = makeFigure([155, 160, 178], [138, 142, 160]);
  const base = createDefaultHolisticCharacter('insp-v2', 'Rhea');
  const extracted = await extractHolisticCharacterFromPhoto({ rgba: refImg }, base, { skipNetwork: true });
  const insp = inspectRigComprehensively({
    doc: extracted.doc,
    referencePanels: extracted.panels,
    renderedViews: { front: badRen },
    measurement: extracted.analysis.measurement,
    telemetry: null,
    hasProjectedHeadTexture: true,
  });
  const outerDef = insp.defects.find((d) => d.code === 'garment_outer_color_mismatch');
  const botDef = insp.defects.find((d) => d.code === 'garment_bottom_color_mismatch');
  assert.ok(outerDef && outerDef.targetHex, 'Inspector v2 diagnosed outer garment Lab mismatch with targetHex');
  assert.ok(botDef && botDef.targetHex, 'Inspector v2 diagnosed bottom garment Lab mismatch with targetHex');

  const patch = synthesizeRepairsFromDefects(insp.defects, {
    hairProfile: extracted.analysis.measurement.hairProfile,
    eyeZOffsetM: 0,
    sliders: extracted.doc.anatomy.sliders,
    sculpt: extracted.doc.anatomy.sculpt,
  });
  assert.ok(patch?.garmentColors?.outer && patch?.garmentColors?.bottom, 'Inspector v2 synthesized garment color overrides');

  // Verify trimColor survives normaliseAvatar serialization cleanly
  const cfg = normaliseAvatar({
    name: 'Rhea',
    outfit: {
      outer: 'blazer-anchor',
      garmentOverrides: { outer: { color: '#363840', trimColor: '#8e222a', pattern: 'plain' } },
    },
  });
  assert.equal(cfg.outfit.garmentOverrides?.outer?.trimColor, '#8e222a', 'garmentOverrides.outer.trimColor preserved');
});

test('ContractPoser smooth pose cross-fade blending, foot grounding, and cockpit seat auto-fit across archetypes', () => {
  // Build minimal hierarchical bodyContract skeleton
  const root = new THREE.Group();
  const makeBone = (name: string, parent: THREE.Object3D, y: number, x = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  };
  const hips = makeBone('hips', root, 0.92);
  const spine = makeBone('spine', hips, 0.14);
  const chest = makeBone('chest', spine, 0.16);
  const upperChest = makeBone('upperChest', chest, 0.14);
  const neck = makeBone('neck', upperChest, 0.12);
  makeBone('head', neck, 0.10);
  for (const [side, sx] of [['left', 1], ['right', -1]] as const) {
    const sh = makeBone(`${side}Shoulder`, upperChest, 0.06, sx * 0.08);
    const ua = makeBone(`${side}UpperArm`, sh, 0, sx * 0.10);
    const la = makeBone(`${side}LowerArm`, ua, 0, sx * 0.26);
    makeBone(`${side}Hand`, la, 0, sx * 0.24);
    const ul = makeBone(`${side}UpperLeg`, hips, -0.04, sx * 0.10);
    const ll = makeBone(`${side}LowerLeg`, ul, -0.42, 0);
    const ft = makeBone(`${side}Foot`, ll, -0.40, 0);
    makeBone(`${side}Toes`, ft, -0.06, 0);
  }
  root.updateMatrixWorld(true);

  const poser = new ContractPoser(root);
  poser.idle(0.5);
  const idleLegQ = poser.bones.get('leftUpperLeg')!.quaternion.clone();

  // Start cross-fade transition from Idle -> Run
  poser.startTransition(0.20);
  poser.walk({ phase: 1.2, amp: 0.9, run: true, air: 0, speed: 5.5, t: 0.6 });
  const rawRunLegQ = poser.bones.get('leftUpperLeg')!.quaternion.clone();
  assert.ok(idleLegQ.angleTo(rawRunLegQ) > 0.25, 'raw run leg angle differs clearly from idle');

  // Halfway through transition (dt = 0.10s of 0.20s): pose sits smoothly between idle and run!
  const blending = poser.applyTransition(0.10);
  assert.equal(blending, true, 'transition active at midpoint');
  const midLegQ = poser.bones.get('leftUpperLeg')!.quaternion.clone();
  assert.ok(midLegQ.angleTo(idleLegQ) > 0.05 && midLegQ.angleTo(rawRunLegQ) > 0.05, 'midpoint quaternion smoothly interpolates between idle and run');

  // Grounded foot compensation returns a finite small elevation offset
  const gy = poser.groundOffsetY();
  assert.ok(Number.isFinite(gy) && gy >= -0.08 && gy <= 0.14, `groundOffsetY=${gy.toFixed(4)} bounded`);

  // Seat auto-fit slides forward/up for Petite and back/down for Tall, and spreads feet for Heavyweight
  const baseSeat = {
    pelvis: new THREE.Vector3(0.4, 0.53, -0.22),
    handL: new THREE.Vector3(0.55, 0.90, 0.30),
    handR: new THREE.Vector3(0.25, 0.90, 0.30),
    footL: new THREE.Vector3(0.50, 0.30, 0.46),
    footR: new THREE.Vector3(0.30, 0.30, 0.46),
    recline: 0.30,
  };
  const sPetite = fitSeatTargets(baseSeat, BODY_PRESET_BY_ID.get('f-petite')!.sliders, BODY_PRESET_BY_ID.get('f-petite')!.sculpt);
  const sTall = fitSeatTargets(baseSeat, BODY_PRESET_BY_ID.get('m-tall')!.sliders, BODY_PRESET_BY_ID.get('m-tall')!.sculpt);
  const sHeavy = fitSeatTargets(baseSeat, BODY_PRESET_BY_ID.get('f-heavy')!.sliders, BODY_PRESET_BY_ID.get('f-heavy')!.sculpt);
  assert.ok(sPetite.pelvis.z > baseSeat.pelvis.z && sTall.pelvis.z < baseSeat.pelvis.z, 'seat rail slides forward for petite and back for tall');
  assert.ok(sTall.pelvis.y < baseSeat.pelvis.y, 'tall driver pelvis drops to clear cabin roof');
  assert.ok(sHeavy.footL.x > sPetite.footL.x + 0.015, 'heavyweight archetype widens pedal/knee stance automatically');
});

test('Feathered hairline wisps, soft sculpted 3D brows, and layered upper-body speech gestures preserve lower-body locomotion', () => {
  // 1. Soft sculpted 3D brow style exists for photo-projected heads
  const softBrow = BROW_STYLES.find((b) => b.id === 'soft');
  assert.ok(softBrow && softBrow.thick > 0 && (softBrow.opacity ?? 1) < 0.85, 'soft sculpted 3D brow preset present with subtle opacity');

  // 2. Half-up hair generates feathered forehead baby-hair transition wisps + outer silhouette flyaways
  const fakeMap = {
    head: {
      centre: new THREE.Vector3(0, 1.65, 0),
      crown: 1.77,
      chinY: 1.51,
      mouthY: 1.56,
      radius: 0.095,
      eyeL: new THREE.Vector3(0.032, 1.64, 0.082),
      eyeR: new THREE.Vector3(-0.032, 1.64, 0.082),
    },
  } as any;
  const snap = (p: [number, number, number], lift: number) => {
    const dx = p[0], dy = p[1] - 1.65, dz = p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / l, ny = dy / l, nz = dz / l;
    const r = 0.095 + lift;
    return { p: [nx * r, 1.65 + ny * r, nz * r] as [number, number, number], n: [nx, ny, nz] as [number, number, number] };
  };
  const fakeScalp = { centre: [0, 1.65, 0] as [number, number, number], radii: [0.09, 0.11, 0.10] as [number, number, number], crown: 1.77, brow: 1.66 };
  const halfUp = HAIR_STYLES.find((h) => h.id === 'halfUpWaves')!;
  const groom = generateAaaHairGuides(fakeMap, halfUp, '#281d18', fakeScalp, snap);
  assert.ok(groom.softGuides.length >= 60, `generates abundant feathered forehead/temple wisps + flyaways (got ${groom.softGuides.length})`);

  // 3. Layered upper-body speech gestures animate arms/chest/head while keeping lower-body walk legs 100% untouched!
  const root = new THREE.Group();
  const makeBone = (name: string, parent: THREE.Object3D, y: number, x = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  };
  const hips = makeBone('hips', root, 0.92);
  const spine = makeBone('spine', hips, 0.14);
  const chest = makeBone('chest', spine, 0.16);
  const upperChest = makeBone('upperChest', chest, 0.14);
  const neck = makeBone('neck', upperChest, 0.12);
  makeBone('head', neck, 0.10);
  for (const [side, sx] of [['left', 1], ['right', -1]] as const) {
    const sh = makeBone(`${side}Shoulder`, upperChest, 0.06, sx * 0.08);
    const ua = makeBone(`${side}UpperArm`, sh, 0, sx * 0.10);
    const la = makeBone(`${side}LowerArm`, ua, 0, sx * 0.26);
    const hd = makeBone(`${side}Hand`, la, 0, sx * 0.24);
    makeBone(`${side}MiddleProximal`, hd, 0, sx * 0.08);
    const ul = makeBone(`${side}UpperLeg`, hips, -0.04, sx * 0.10);
    const ll = makeBone(`${side}LowerLeg`, ul, -0.42, 0);
    makeBone(`${side}Foot`, ll, -0.40, 0);
  }
  root.updateMatrixWorld(true);

  const poser = new ContractPoser(root);
  poser.walk({ phase: 0.9, amp: 0.55, run: false, air: 0, speed: 1.6, t: 1.2 });
  const legBefore = poser.bones.get('leftUpperLeg')!.quaternion.clone();
  const armBefore = poser.bones.get('leftUpperArm')!.quaternion.clone();

  poser.blendUpperBody(0.85, () => {
    poser.speechGesture({ t: 1.2, level: 0.85, talk: 1.0, side: 'left', intensity: 1.0 });
  });
  const legAfter = poser.bones.get('leftUpperLeg')!.quaternion.clone();
  const armAfter = poser.bones.get('leftUpperArm')!.quaternion.clone();
  assert.ok(legBefore.angleTo(legAfter) < 1e-6, 'upper-body gesture layer leaves lower-body walking leg pose untouched');
  assert.ok(armBefore.angleTo(armAfter) > 0.25, 'speechGesture raises & articulates left arm on vocal emphasis');
});

test('Anatomical eyelash loop welding, clinical walk/run gait kinematics, and closed-loop 3D face feedback', () => {
  // 1. Deduplicated UV-seam eyelid loop welding + anterior front-margin neighbor selection
  const eyeL = new THREE.Vector3(0.03, 1.56, 0.105);
  const eyeR = new THREE.Vector3(-0.03, 1.56, 0.105);
  const N = 16; // 16 unique ring positions duplicated twice (front skin ring + back socket twin!)
  const posArr: number[] = [];
  const idxArr: number[] = [];
  const pushV = (x: number, y: number, z: number) => { const id = posArr.length / 3; posArr.push(x, y, z); return id; };
  for (const eye of [eyeL, eyeR]) {
    const frontRim: number[] = [], backRim: number[] = [], frontOuter: number[] = [], backInner: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const rx = eye.x + Math.cos(a) * 0.011;
      const ry = eye.y + Math.sin(a) * 0.0045;
      const rz = eye.z + 0.010;
      frontRim.push(pushV(rx, ry, rz));
      backRim.push(pushV(rx, ry, rz)); // UV-seam twin at identical XYZ!
      frontOuter.push(pushV(rx + Math.cos(a) * 0.002, ry + Math.sin(a) * 0.002, rz + 0.0032)); // +3.2 mm anterior lid margin
      backInner.push(pushV(rx, ry, rz - 0.0025)); // -2.5 mm recessed orbital pocket
    }
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      idxArr.push(frontRim[i], frontRim[j], frontOuter[i], frontRim[j], frontOuter[j], frontOuter[i]);
      idxArr.push(backRim[i], backInner[i], backRim[j], backRim[j], backInner[i], backInner[j]);
    }
  }
  const fakeLidMap = { pos: new Float32Array(posArr), index: idxArr, head: { eyeL, eyeR } } as any;
  const loops = findEyeLidLoops(fakeLidMap);
  assert.equal(loops.length, 2, 'extracted both left and right deduplicated eyelid loops');
  for (const lp of loops) {
    assert.ok(lp.upper.length >= 7 && lp.lower.length >= 7, 'welded single closed ring split cleanly into upper & lower arcs');
    assert.equal(lp.upper[0].u, 0, 'upper arc starts at inner canthus u=0');
    assert.ok(Math.abs(lp.upper[lp.upper.length - 1].u - 1) < 1e-6, 'upper arc ends at outer canthus u=1');
    // Every anterior margin neighbor sits strictly FORWARD (+Z) of the waterline rim vertex!
    const mid = lp.upper[Math.floor(lp.upper.length / 2)];
    assert.ok(posArr[mid.frontNb * 3 + 2] > posArr[mid.v * 3 + 2] + 0.002, 'anterior lid neighbor selected forward of waterline');
  }

  // 2. Clinical walk & run gait kinematics (correct knee phase, pelvic yaw sign, and relaxed arm hang)
  const root = new THREE.Group();
  const byName = new Map<string, THREE.Bone>();
  for (const spec of BONES) {
    const b = new THREE.Bone();
    b.name = spec.name;
    byName.set(spec.name, b);
  }
  for (const spec of BONES) {
    const b = byName.get(spec.name)!;
    if (spec.parent && byName.has(spec.parent)) {
      const pSpec = BONE_BY_NAME.get(spec.parent)!;
      b.position.set(spec.ref[0] - pSpec.ref[0], spec.ref[1] - pSpec.ref[1], spec.ref[2] - pSpec.ref[2]);
      byName.get(spec.parent)!.add(b);
    } else {
      b.position.set(...spec.ref);
      root.add(b);
    }
  }
  root.updateMatrixWorld(true);
  const poser = new ContractPoser(root);

  // At left heel-strike (u = 0 -> phase = 0): knee nearly straight (<0.18 rad), hip yaw negative (left hip leads forward!)
  poser.walk({ phase: Math.PI * 0.5, amp: 0.80, run: false, air: 0, speed: 1.4, t: 0.2 });
  const strikeKnee = byName.get('leftLowerLeg')!.quaternion.angleTo(new THREE.Quaternion());
  const strikeHipYaw = new THREE.Euler().setFromQuaternion(byName.get('hips')!.quaternion, 'YXZ').y;
  const strikeChestYaw = new THREE.Euler().setFromQuaternion(byName.get('chest')!.quaternion, 'YXZ').y;
  assert.ok(strikeKnee < 0.20, `heel-strike knee is nearly straight (${strikeKnee.toFixed(3)} rad)`);
  assert.ok(strikeHipYaw < -0.04, `left hip leads forward (Ry < 0) at left heel strike (${strikeHipYaw.toFixed(3)} rad)`);
  assert.ok(strikeChestYaw > 0.02, `thorax counter-rotates opposite pelvis (${strikeChestYaw.toFixed(3)} rad)`);

  // At left loading response (u = 0.14): knee cushions weight smoothly (> strikeKnee)
  poser.walk({ phase: Math.PI * 0.5 + 0.14 * Math.PI * 2, amp: 0.80, run: false, air: 0, speed: 1.4, t: 0.35 });
  const loadKnee = byName.get('leftLowerLeg')!.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(loadKnee > strikeKnee + 0.08, `loading-response knee cushions landing (${loadKnee.toFixed(3)} > ${strikeKnee.toFixed(3)})`);

  // At left mid-swing (u = 0.73): knee peaks cleanly for ground clearance (> 0.85 rad walk, > 1.35 rad run!)
  poser.walk({ phase: Math.PI * 0.5 + 0.73 * Math.PI * 2, amp: 0.80, run: false, air: 0, speed: 1.4, t: 0.8 });
  const swingKneeWalk = byName.get('leftLowerLeg')!.quaternion.angleTo(new THREE.Quaternion());
  poser.walk({ phase: Math.PI * 0.5 + 0.66 * Math.PI * 2, amp: 0.94, run: true, air: 0, speed: 4.4, t: 0.8 });
  const swingKneeRun = byName.get('leftLowerLeg')!.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(swingKneeWalk > 0.85, `walk mid-swing knee clears ground (${swingKneeWalk.toFixed(3)} rad)`);
  assert.ok(swingKneeRun > 1.35, `run mid-swing tucks athletic heel recovery (${swingKneeRun.toFixed(3)} rad)`);

  // 3. Closed-loop 3D render-vs-reference residual calculator
  const refLm = Array.from({ length: 478 }, (_, i) => ({
    x: i === 33 ? 180 : i === 263 ? 332 : 256 + ((i % 19) - 9) * 8,
    y: i === 33 || i === 263 ? 220 : 256 + (Math.floor(i / 25) - 9) * 10,
  }));
  const exact = computeRenderResidualCorrections(refLm, refLm, 0.095);
  assert.equal(exact.rmsMm, 0);
  assert.equal(exact.geometryPct, 100);
  // Shift jaw/chin landmarks down & outward by +6 px -> produces measurable residual & positive corrective deltas
  const shiftedRen = refLm.map((p, i) => (i === 152 || i === 148 || i === 377 ? { x: p.x + 4, y: p.y + 6 } : p));
  const fb = computeRenderResidualCorrections(shiftedRen, refLm, 0.095, { gain: 0.8 });
  assert.ok(fb.rmsMm > 0.1 && fb.geometryPct < 100, `detects rendered chin residual (${fb.rmsMm}mm, ${fb.geometryPct}%)`);
  assert.ok(fb.offsetsM[152 * 3 + 1] > 0.001, 'pulls low rendered chin upward (+Y in metres) to match reference');
});

test('Stage 2C mid-face relief, fast maxIterations=0 agentic pass, and multi-style hair scaling', async () => {
  // 1. Build a curved L1 front facial patch matching HeadLevel schema for Stage 2C harmonic surface relief
  const gx = 11, gy = 11;
  const nVerts = gx * gy;
  const position = new Float32Array(nVerts * 3);
  const normal = new Float32Array(nVerts * 3);
  const region = new Uint8Array(nVerts);
  const pinned = new Uint8Array(nVerts);
  const tris: number[] = [];
  for (let y = 0; y < gy; y++) {
    for (let x = 0; x < gx; x++) {
      const i = y * gx + x;
      const u = (x / (gx - 1) - 0.5) * 0.14; // -7..+7 cm
      const v = (y / (gy - 1) - 0.5) * 0.16; // -8..+8 cm
      position[i * 3] = u;
      position[i * 3 + 1] = 1.62 + v;
      position[i * 3 + 2] = 0.08 - (u * u + v * v) * 2.0;
      const nl = Math.hypot(u * 3.5, v * 2.5, 1);
      normal[i * 3] = (u * 3.5) / nl;
      normal[i * 3 + 1] = (v * 2.5) / nl;
      normal[i * 3 + 2] = 1 / nl;
    }
  }
  for (let y = 0; y < gy - 1; y++) {
    for (let x = 0; x < gx - 1; x++) {
      const a = y * gx + x, b = a + 1, c = a + gx, d = c + 1;
      tris.push(a, b, c, b, d, c);
    }
  }
  const L1 = {
    position,
    normal,
    index: new Uint32Array(tris),
    pinned,
    region,
    uv: new Float32Array(nVerts * 2),
  };
  const vertex = new Int32Array(478).fill(-1);
  // Anchor outer eyes (263, 33), inner eyes (362, 133), chin (152), forehead top (10), and nose center (1)
  vertex[263] = 7 * gx + 8;
  vertex[362] = 7 * gx + 6;
  vertex[33] = 7 * gx + 2;
  vertex[133] = 7 * gx + 4;
  vertex[152] = 1 * gx + 5;
  vertex[10] = 9 * gx + 5;
  const pinnedVert = 5 * gx + 5;
  vertex[1] = pinnedVert;
  const binding = { level: 1, vertex: Array.from(vertex) };
  const frontCam = {
    M: [[1500, 0, 0], [0, -1500, 0]] as [[number, number, number], [number, number, number]],
    t: [128, 128 + 1.62 * 1500] as [number, number],
    scale: 1500,
    yaw: 0,
    pitch: 0,
    roll: 0,
  };
  // Synthesize a neural depth map with raised cheek ridges on both sides
  const dw = 256, dh = 256;
  const depthData = new Float32Array(dw * dh);
  for (let py = 0; py < dh; py++) {
    for (let px = 0; px < dw; px++) {
      const dxL = (px - 178) / 18, dxR = (px - 78) / 18, dy = (py - 148) / 18;
      const bump = Math.exp(-(dxL * dxL + dy * dy)) + Math.exp(-(dxR * dxR + dy * dy));
      depthData[py * dw + px] = 1.0 - bump * 0.015;
    }
  }
  const l1Delta = new Float32Array(nVerts * 3);
  const movedPts = applyMidFaceSurfaceRelief(
    L1 as any,
    L1 as any,
    binding as any,
    frontCam as any,
    { lm: [], width: dw, height: dh, depth: { data: depthData, width: dw, height: dh } } as any,
    l1Delta,
    0.7,
  );
  assert.ok(movedPts >= 12, `Stage 2C sculpted ${movedPts} mid-face vertices`);
  let maxDeltaMm = 0;
  for (let i = 0; i < nVerts; i++) {
    const mm = Math.hypot(l1Delta[i * 3], l1Delta[i * 3 + 1], l1Delta[i * 3 + 2]) * 1000;
    if (mm > maxDeltaMm) maxDeltaMm = mm;
  }
  assert.ok(maxDeltaMm > 0.05 && maxDeltaMm <= 3.0, `Stage 2C relief stays realistic & bounded (${maxDeltaMm.toFixed(2)} mm)`);
  const pinnedShiftMm = Math.hypot(
    l1Delta[pinnedVert * 3],
    l1Delta[pinnedVert * 3 + 1],
    l1Delta[pinnedVert * 3 + 2],
  ) * 1000;
  assert.ok(pinnedShiftMm < 0.6, `harmonic landmark debiasing preserves pinned landmark (${pinnedShiftMm.toFixed(3)} mm)`);

  // 2. Fast maxIterations=0 agentic inspection runs single-pass verification without iterative redressing
  const baseDoc = createDefaultHolisticCharacter('FastCheck');
  const dummyPanel = {
    role: 'headFront' as const,
    row: 0,
    col: 0,
    rect: [0, 0, 64, 64] as [number, number, number, number],
    foregroundRatio: 0.6,
    subjectBbox: [0.2, 0.1, 0.6, 0.8] as [number, number, number, number],
    rgba: { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(180) },
    mask: new Uint8Array(64 * 64).fill(1),
    isHeadCloseUp: true,
  };
  let applyCalls = 0;
  const fakeMeasurement = analyzePhotoPixelsToCharacter(dummyPanel.rgba, baseDoc, { hint: 'single' }).measurement;
  const fastRep = await runRecursiveAgenticRigLoop({
    adapter: {
      getDoc: () => baseDoc,
      getState: () => ({
        hairProfile: { ...fakeMeasurement.hairProfile },
        eyeZOffsetM: 0,
        sliders: { ...baseDoc.anatomy.sliders },
        sculpt: {},
      }),
      applyState: async () => { applyCalls++; },
      collectTelemetry: () => ({
        hairCardCount: 120,
        hairRootMeanGapMm: 0.2,
        hairRootMaxGapMm: 0.8,
        hairCrownMaxLiftMm: 12,
        hairEarIntrusionCount: 0,
        eyeCorneaVsCentralLidMm: 0.8,
        eyeBilateralZDiffMm: 0.1,
        foreheadProfileBumpMm: 0.7,
      }),
      captureViews: async () => ({ headFront: dummyPanel.rgba }),
    },
    referencePanels: [dummyPanel],
    measurement: fakeMeasurement,
    hasProjectedHeadTexture: true,
    maxIterations: 0,
    lessonStore: createSeedLessonStore(),
  });
  assert.equal(fastRep.iterations.length, 1, 'maxIterations=0 runs single-pass verification snapshot');
  assert.equal(applyCalls, 0, 'maxIterations=0 avoids slow redress repair passes when no prior fires');

  // 3. Multi-style hair classifier scales cleanly across all AAA groom families
  const baseHair = {
    backLengthRatio: 0.10, crownLiftM: 0.012, templeVolumeM: 0.008, backVolumeM: 0.013,
    bangsCoverage: 0.05, earExposed: true, partPosition: 0.05, waveAmplitude: 0.35,
    sex: 0.8, neckHairWidthFrac: 0.22, neckHairMatchesCrown: false,
    crownWidthFrac: 0.26, crownNonSkinCount: 80, crownStdDev: 18,
  };
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.22, earExposed: true, bangsCoverage: 0.06, sex: 0.1 }), 'halfUpWaves');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.36, waveAmplitude: 0.18, sex: 0.1 }), 'longStraight');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.36, waveAmplitude: 0.42, sex: 0.1 }), 'longWavy');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.36, waveAmplitude: 0.72, sex: 0.1 }), 'longCurly');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.22, earExposed: false, bangsCoverage: 0.38, waveAmplitude: 0.45, sex: 0.1 }), 'shag');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, crownLiftM: 0.020, templeVolumeM: 0.019, waveAmplitude: 0.42 }), 'afro');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, backVolumeM: 0.021, crownLiftM: 0.016, earExposed: true, sex: 0.1 }), 'bun');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.10, crownLiftM: 0.007, crownNonSkinCount: 2 }), 'bald');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.10, crownLiftM: 0.008, templeVolumeM: 0.007 }), 'buzz');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, crownLiftM: 0.017, templeVolumeM: 0.008, crownStdDev: 20 }), 'quiff');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, crownLiftM: 0.017, templeVolumeM: 0.008, crownStdDev: 36 }), 'curlytop');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, partPosition: 0.32, templeVolumeM: 0.008 }), 'sidepart');
  assert.equal(classifyHairStyleFromMetrics({ ...baseHair, backLengthRatio: 0.11, crownWidthFrac: 0.38, sex: 0.1 }), 'bob');
});

test('Expanded 50-style AAA groom catalog, multi-tie geometries, and interactive hair reference sheet extractor', () => {
  assert.ok(HAIR_STYLES.length >= 50, `expected at least 50 hairstyles (got ${HAIR_STYLES.length})`);

  const fakeMap = {
    head: {
      centre: new THREE.Vector3(0, 1.65, 0),
      crown: 1.77,
      chinY: 1.51,
      mouthY: 1.56,
      radius: 0.095,
      eyeL: new THREE.Vector3(0.032, 1.64, 0.082),
      eyeR: new THREE.Vector3(-0.032, 1.64, 0.082),
    },
  } as any;
  const snap = (p: [number, number, number], lift: number) => {
    const dx = p[0], dy = p[1] - 1.65, dz = p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / l, ny = dy / l, nz = dz / l;
    const r = 0.095 + lift;
    return { p: [nx * r, 1.65 + ny * r, nz * r] as [number, number, number], n: [nx, ny, nz] as [number, number, number] };
  };
  const fakeScalp = { centre: [0, 1.65, 0] as [number, number, number], radii: [0.09, 0.11, 0.10] as [number, number, number], crown: 1.77, brow: 1.66 };

  // Every single non-bald style across all 49 entries builds non-empty, NaN-free curved hair cards
  const modesSeen = new Set<string>();
  for (const st of HAIR_STYLES) {
    if (st.id === 'bald') continue;
    const mode = resolveGroomMode(st);
    modesSeen.add(mode);
    const res = generateAaaHairGuides(fakeMap, st, '#3b261c', fakeScalp, snap);
    assert.ok(res.coreGuides.length >= 24, `${st.id} (${mode}) builds dense guides (got ${res.coreGuides.length})`);
    const geo = buildCurvedHairCardsGeometry(res.coreGuides.slice(0, 8), res.palette);
    const pos = geo.getAttribute('position');
    assert.ok(pos && pos.count > 0, `${st.id} generates non-empty card geometry`);
    for (let i = 0; i < Math.min(pos.count * 3, 180); i++) {
      assert.ok(Number.isFinite(pos.array[i]), `${st.id} card vertex ${i} is finite`);
    }
    if (st.id === 'spaceBuns' || st.id === 'twinPigtails' || st.id === 'twinBraids') {
      assert.equal(res.ties?.length, 2, `${st.id} emits dual hair ties`);
    }
    if (st.id === 'frenchBraid' || st.id === 'highPonyWaves' || st.id === 'locsTied' || st.id === 'cornrows') {
      assert.ok((res.ties?.length ?? 0) >= 1 || res.tieAt, `${st.id} emits sculpted tie`);
    }
    if (st.id === 'locsLong') {
      // Regression invariant: Long locs must part cleanly clear of the eyes/nose/mouth!
      let faceIntrusions = 0;
      for (const g of res.coreGuides) {
        for (const p of g.points) {
          if (p[2] > fakeMap.head.centre.z + 0.048 && Math.abs(p[0] - fakeMap.head.centre.x) < fakeMap.head.radius * 0.90 && p[1] < fakeMap.head.eyeL.y + 0.02) {
            faceIntrusions++;
          }
        }
      }
      assert.equal(faceIntrusions, 0, `locsLong keeps eyes/nose/mouth 100% clear (got ${faceIntrusions} face intrusions)`);
    }
  }
  for (const expectedMode of ['short', 'curly', 'bun', 'ponytail', 'hanging', 'twinBun', 'twinPony', 'braidCards', 'locsCards', 'cornrowsCards', 'mohawk', 'mullet']) {
    assert.ok(modesSeen.has(expectedMode), `groom mode '${expectedMode}' exercised across 50-style catalog`);
  }

  // Verify detectHairSheetGrid splits a clean 3x2 hairstyle sheet into 6 cells
  const sheetW = 180, sheetH = 120;
  const sheet: RgbaImageData = { width: sheetW, height: sheetH, data: new Uint8ClampedArray(sheetW * sheetH * 4) };
  paintRect(sheet, 0, 0, sheetW, sheetH, [242, 242, 244, 255]); // clean studio white background
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const cx = 10 + c * 58;
      const cy = 8 + r * 58;
      paintRect(sheet, cx, cy, cx + 42, cy + 20, [48, 32, 24, 255]); // hair silhouette
      paintRect(sheet, cx + 8, cy + 16, cx + 34, cy + 44, [202, 152, 124, 255]); // face silhouette
    }
  }
  const grid = detectHairSheetGrid(sheet);
  assert.equal(grid.rows, 2, `detected 2 rows on 3x2 sheet (got ${grid.rows})`);
  assert.equal(grid.cols, 3, `detected 3 cols on 3x2 sheet (got ${grid.cols})`);
  assert.equal(grid.cells.length, 6, 'emitted 6 normalized cells');

  // Verify extractHairFromReferenceCrop distinguishes Space Buns, Mohawk, and sheet-cued Braids/Locs/Ponytail
  const makePortrait = (paintHair: (img: RgbaImageData) => void): RgbaImageData => {
    const img: RgbaImageData = { width: 100, height: 120, data: new Uint8ClampedArray(100 * 120 * 4) };
    paintRect(img, 0, 0, 100, 120, [244, 244, 246, 255]); // white background
    paintRect(img, 34, 42, 66, 82, [204, 154, 126, 255]); // face skin (height 40px)
    paintHair(img);
    return img;
  };

  // Twin-peak Space Buns portrait (high left & right buns above lower central crown)
  const bunsImg = makePortrait((img) => {
    paintRect(img, 24, 14, 42, 34, [42, 28, 22, 255]); // left bun
    paintRect(img, 58, 14, 76, 34, [42, 28, 22, 255]); // right bun
    paintRect(img, 30, 30, 70, 44, [42, 28, 22, 255]); // crown band
  });
  const bunsRes = extractHairFromReferenceCrop(bunsImg);
  assert.equal(bunsRes.hairStyleId, 'spaceBuns', `twin-peak crop classified as spaceBuns (got ${bunsRes.hairStyleId})`);
  assert.equal(bunsRes.metrics.hasTwinPeaks, true);
  assert.match(bunsRes.hairColor, /^#[0-9a-f]{6}$/i);

  // Center-crest Mohawk portrait (tall narrow central spike, short/shaved sides)
  const mohawkImg = makePortrait((img) => {
    paintRect(img, 43, 10, 57, 43, [32, 24, 22, 255]); // central mohawk fin
  });
  const mohawkRes = extractHairFromReferenceCrop(mohawkImg);
  assert.equal(mohawkRes.hairStyleId, 'mohawk', `center-spike crop classified as mohawk (got ${mohawkRes.hairStyleId})`);

  // Long hanging hair crop with sheet filename cues
  const longImg = makePortrait((img) => {
    paintRect(img, 22, 24, 78, 44, [58, 36, 24, 255]); // crown
    paintRect(img, 18, 42, 34, 114, [58, 36, 24, 255]); // long left drape
    paintRect(img, 66, 42, 82, 114, [58, 36, 24, 255]); // long right drape
  });
  const locsRes = extractHairFromReferenceCrop(longImg, { sheetName: 'dreadlocks-reference.png' });
  assert.equal(locsRes.hairStyleId, 'locsLong', `long locs sheet cue classified as locsLong (got ${locsRes.hairStyleId})`);
  const braidRes = extractHairFromReferenceCrop(longImg, { sheetName: 'braids-sheet.png' });
  assert.ok(['twinBraids', 'boxbraids', 'frenchBraid'].includes(braidRes.hairStyleId), `braid sheet cue classified as braid family (got ${braidRes.hairStyleId})`);
  const plainLongRes = extractHairFromReferenceCrop(longImg);
  assert.ok(['longStraight', 'longWavy', 'longCurly'].includes(plainLongRes.hairStyleId), `long uncued crop classified as long family (got ${plainLongRes.hairStyleId})`);
  assert.ok(plainLongRes.hairProfile.backLengthRatio >= 0.25, `extracted long backLengthRatio (${plainLongRes.hairProfile.backLengthRatio})`);

  // Grayscale clay-bust 3D render sheet cell (dark studio BG, light-gray mannequin bust, warm brown high bun)
  const clayBunImg: RgbaImageData = { width: 100, height: 120, data: new Uint8ClampedArray(100 * 120 * 4) };
  paintRect(clayBunImg, 0, 0, 100, 120, [30, 32, 36, 255]); // dark studio BG
  paintRect(clayBunImg, 34, 48, 66, 88, [168, 168, 170, 255]); // neutral gray clay face
  paintRect(clayBunImg, 36, 16, 64, 38, [88, 56, 38, 255]); // high coiled brown bun
  paintRect(clayBunImg, 32, 34, 68, 50, [82, 52, 36, 255]); // sleek swept crown
  const clayRes = extractHairFromReferenceCrop(clayBunImg, { sheetName: "Women's ponytail and bun hairstyles" });
  assert.equal(clayRes.hairStyleId, 'bun', `clay-bust high bun classified as bun (got ${clayRes.hairStyleId})`);
  assert.ok(clayRes.metrics.bangsCoverage < 0.25, `clay-bust open forehead has low bangs (${clayRes.metrics.bangsCoverage})`);

  // Curated built-in multi-angle hair sheet rows map accurately to each style row
  const dreadGrid = detectHairSheetGrid(sheet, 'Women dreadlocks hairstyles asse');
  assert.equal(dreadGrid.rows, 3);
  assert.equal(dreadGrid.cols, 4);
  assert.equal(dreadGrid.cells[0].curatedStyleId, 'locsLong');
  assert.equal(dreadGrid.cells[4].curatedStyleId, 'braidedUpdo');
  assert.equal(dreadGrid.cells[8].curatedStyleId, 'locsShort');

  const afroGrid = detectHairSheetGrid(sheet, 'Women curly afro hair asset');
  assert.equal(afroGrid.rows, 4);
  assert.equal(afroGrid.cols, 8);
  assert.equal(afroGrid.cells[0].curatedStyleId, 'twa');
  assert.equal(afroGrid.cells[8].curatedStyleId, 'afro');
  assert.equal(afroGrid.cells[16].curatedStyleId, 'afropuff');
  assert.equal(afroGrid.cells[24].curatedStyleId, 'curlyBob');

  const ponyGrid = detectHairSheetGrid(sheet, "Women's ponytail and bun hairstyles");
  assert.equal(ponyGrid.rows, 2);
  assert.equal(ponyGrid.cells[0].curatedStyleId, 'highPonyWaves');
  assert.equal(ponyGrid.cells[4].curatedStyleId, 'bun');
});

// ── 18. Studio Woman Character Templates (24), H-01..H-06 Hair Sheets, Emotion Engine & 48-Video Dataset ───────

test('Studio Woman Character Library (24 templates), H-01..H-06 hair grids, Emotion Performance Engine & 48-video motion/acting capture', () => {
  // 1. All 24 measured Woman Character Templates convert cleanly into valid looks with quantitative height/mass ordering
  assert.equal(WOMAN_CHARACTER_TEMPLATES.length, 24, 'all 24 Woman Character Rigging Templates cataloged');
  assert.equal(WOMAN_TEMPLATE_LOOKS.length, 24, 'every template compiles into a playable Look');
  const hairIds = new Set(HAIR_STYLES.map((h) => h.id));
  const seenIds = new Set<string>();
  for (const tpl of WOMAN_CHARACTER_TEMPLATES) {
    assert.ok(!seenIds.has(tpl.id), `unique template id ${tpl.id}`);
    seenIds.add(tpl.id);
    assert.ok(WOMAN_TEMPLATE_BY_ID.has(tpl.id), `template lookup ${tpl.id}`);
    assert.ok(hairIds.has(tpl.hairId), `${tpl.code} ${tpl.name} uses valid hair style '${tpl.hairId}'`);
    assert.match(tpl.skinHex, /^#[0-9a-f]{6}$/i, `${tpl.code} valid skin hex`);
    assert.match(tpl.irisHex, /^#[0-9a-f]{6}$/i, `${tpl.code} valid iris hex`);
    assert.ok(tpl.sheetFile.endsWith('.jpg'), `${tpl.code} links turnaround JPG`);
    assert.ok(tpl.voice.auditionClip.endsWith('.mp4'), `${tpl.code} links studio voice audition MP4`);
    const shape = anthropometricsToRigShape(tpl.metrics, tpl.blend, tpl.buildLabel);
    for (const [k, v] of Object.entries(shape.body)) {
      assert.ok(Number.isFinite(v), `${tpl.code} slider ${k} is finite`);
    }
    for (const [k, v] of Object.entries(shape.sculpt)) {
      assert.ok(Number.isFinite(v) && v >= -1 && v <= 1, `${tpl.code} sculpt ${k} bounded (${v})`);
    }
  }
  const linh = WOMAN_TEMPLATE_BY_ID.get('tpl-isa-02-linh')!;
  const clara = WOMAN_TEMPLATE_BY_ID.get('tpl-w-03-clara')!;
  const astridR = WOMAN_TEMPLATE_BY_ID.get('tpl-cv-04r-astrid')!;
  const sofiaR = WOMAN_TEMPLATE_BY_ID.get('tpl-cv-02r-sofia')!;
  const linhShape = anthropometricsToRigShape(linh.metrics, linh.blend, linh.buildLabel);
  const claraShape = anthropometricsToRigShape(clara.metrics, clara.blend, clara.buildLabel);
  const astridRShape = anthropometricsToRigShape(astridR.metrics, astridR.blend, astridR.buildLabel);
  const sofiaRShape = anthropometricsToRigShape(sofiaR.metrics, sofiaR.blend, sofiaR.buildLabel);
  assert.ok(linhShape.body.height < claraShape.body.height && claraShape.body.height < astridRShape.body.height,
    `height sliders preserve true measured ordering (Linh 152cm=${linhShape.body.height} < Clara 183cm=${claraShape.body.height} < Astrid-R 185cm=${astridRShape.body.height})`);
  assert.ok(linhShape.body.mass < sofiaRShape.body.mass - 0.4,
    `mass sliders preserve BMI span (Linh 47kg=${linhShape.body.mass} << Sofia-R 96kg=${sofiaRShape.body.mass})`);

  // 2. All 6 new H-01..H-06 modular 4-row × 3-angle Hair Groom Sheets match curated specs by hash
  const dummySheet: RgbaImageData = { width: 120, height: 120, data: new Uint8ClampedArray(120 * 120 * 4) };
  const hSheets: Array<[string, string, string]> = [
    ['H-01 3D_hairstyle_reference_sheet_4b81e9a5.jpg', 'bob', 'pixie'],
    ['H-02 3D_hairstyle_reference_sheet_d94ed17d.jpg', 'mediumWavy', 'halfUpWaves'],
    ['H-03 3D_curly_hairstyle_reference_sheet_b75396f1.jpg', 'curlyBob', 'afropuff'],
    ['H-04 3D_hairstyle_reference_sheet_6e3342f7.jpg', 'afro', 'spaceBuns'],
    ['H-05 3D_female_hairstyles_reference_442d59d8.jpg', 'boxbraids', 'locsLong'],
    ['H-06 3D_ponytail_and_bun_72f4ec11.jpg', 'lowbun', 'lowbun'],
  ];
  for (const [sheetName, row0Style, row3Style] of hSheets) {
    const g = detectHairSheetGrid(dummySheet, sheetName);
    assert.equal(g.rows, 4, `${sheetName} detected 4 curated rows`);
    assert.equal(g.cols, 3, `${sheetName} detected 3 angle columns`);
    assert.equal(g.cells[0].curatedStyleId, row0Style, `${sheetName} row 0 -> ${row0Style}`);
    assert.equal(g.cells[9].curatedStyleId, row3Style, `${sheetName} row 3 -> ${row3Style}`);
  }

  // 3. Plajah Emotional Performance Engine: 10 archetypes, multi-emotion VAD blending, 4 timelines & acting cue inference
  assert.equal(EMOTION_LIST.length, 10, '10 calibrated emotional archetypes');
  for (const e of EMOTION_LIST) {
    assert.ok(EMOTION_PRESETS[e.id], `preset exists for ${e.id}`);
    assert.ok(e.prosody.stylePrompt.length > 10, `${e.id} has TTS/voice-clone delivery stylePrompt`);
  }
  const blended = blendEmotions([{ emotion: 'joyful', weight: 0.7 }, { emotion: 'confident', weight: 0.3 }], { timeSec: 1.25, intensity: 1.0, voiceEnergy: 0.55 });
  assert.equal(blended.dominantEmotion, 'joyful');
  assert.ok(blended.vad.valence > 0.5 && blended.audioProsody.speakingRate > 1.0, 'joyful+confident raises valence and vocal speaking rate');
  for (const [ch, val] of Object.entries(blended.faceChannels)) {
    assert.ok(Number.isFinite(val) && val >= 0 && val <= 1, `blended faceChannel ${ch} bounded in [0,1]`);
  }
  assert.ok(PERFORMANCE_TIMELINES.length >= 4, 'at least 4 reusable performance timelines');
  for (const tl of PERFORMANCE_TIMELINES) {
    for (const t of [0, tl.durationSec * 0.35, tl.durationSec * 0.75, tl.durationSec * 1.15]) {
      const f = evaluatePerformanceTimeline(tl, t, { intensityScale: 1.0, voiceEnergy: 0.4 });
      assert.ok(Number.isFinite(f.headPose.yaw) && Number.isFinite(f.audioProsody.pitchShiftSemitones), `${tl.id}@${t.toFixed(1)}s finite pose & prosody`);
      for (const val of Object.values(f.faceChannels)) {
        assert.ok(val >= 0 && val <= 1, `${tl.id} ARKit channel bounded`);
      }
    }
  }
  assert.equal(inferEmotionFromActingCues({ smileScore: 0.75, browLiftScore: 0.2, browFurrowScore: 0.05, rmsEnergy: 0.6, pitchRatio: 1.12 })[0]?.emotion, 'joyful');
  assert.equal(inferEmotionFromActingCues({ smileScore: 0.05, browLiftScore: 0.1, browFurrowScore: 0.72, rmsEnergy: 0.78, pitchRatio: 1.05 })[0]?.emotion, 'angry_intense');

  // 4. Studio 48-Video Motion, Gait, Voice Prosody & Acting Dataset
  assert.equal(STUDIO_REFERENCE_VIDEOS.length, 48, 'all 48 studio MP4 videos indexed');
  assert.equal(STUDIO_REFERENCE_VIDEOS.filter((v) => v.category === 'acting_emotion').length, 24);
  assert.equal(STUDIO_REFERENCE_VIDEOS.filter((v) => v.category === 'walk_gait').length, 12);
  assert.equal(STUDIO_REFERENCE_VIDEOS.filter((v) => v.category === 'turntable_360').length, 12);

  // Synthetic voice PCM: 2 seconds of alternating voiced bursts & pauses at 8kHz
  const sr = 8000;
  const pcm = new Float32Array(sr * 2);
  for (let i = 0; i < pcm.length; i++) {
    const sec = i / sr;
    const voiced = (sec > 0.15 && sec < 0.75) || (sec > 1.05 && sec < 1.75);
    pcm[i] = voiced ? Math.sin(2 * Math.PI * 240 * sec) * 0.25 : 0;
  }
  const prosody = analyzeVoicePcmToProsody(pcm, sr, 20);
  assert.ok(prosody.summary.meanRms > 0.15 && prosody.summary.speechDutyCycle >= 0.45 && prosody.summary.speechDutyCycle <= 0.85,
    `PCM prosody analyzer detects active speech & pauses (rms=${prosody.summary.meanRms}, duty=${prosody.summary.speechDutyCycle})`);

  // Synthetic walk gait centroid series at 1.9 steps/s over 3 seconds
  const gaitPts = Array.from({ length: 30 }, (_, i) => {
    const t = i * 0.1;
    return { t, cx: 0.5 + Math.sin(t * Math.PI * 1.9) * 0.04, cy: 0.5 + Math.sin(t * Math.PI * 2 * 1.9) * 0.03, motion: 0.35 };
  });
  const gait = analyzeGaitSeries(gaitPts);
  assert.ok(gait.cadenceHz >= 1.5 && gait.cadenceHz <= 2.3, `gait analyzer extracts natural walk cadence (${gait.cadenceHz} Hz)`);

  // Beats condensing + dataset upsert persistence helper
  const beats = samplesToPerformanceBeats([
    { t: 0, rms: 0.4, motionEnergy: 0.3, headNod: 0.1, headTilt: 0.05, smile: 0.7, browLift: 0.2, browFurrow: 0.05, jawOpen: 0.3, emotion: 'joyful' },
    { t: 2.0, rms: 0.7, motionEnergy: 0.6, headNod: -0.1, headTilt: 0, smile: 0.05, browLift: 0.1, browFurrow: 0.7, jawOpen: 0.5, emotion: 'angry_intense' },
  ]);
  assert.equal(beats.length, 2, 'samples condense into distinct emotional beats');
  const ds = upsertCapturedClip(createEmptyPerformanceDataset(), {
    id: 'clip-test',
    sourceFile: STUDIO_REFERENCE_VIDEOS[0].file,
    title: STUDIO_REFERENCE_VIDEOS[0].title,
    category: 'acting_emotion',
    capturedAtIso: new Date().toISOString(),
    durationSec: 4.0,
    beats,
    voiceProsody: prosody.summary,
    samples: [],
  });
  assert.equal(ds.clips.length, 1, 'dataset upsert stores captured clip cleanly');
});

// ── 19. Fast Extraction (<6s), Prompt-to-Character (Human + Argilla Creatures), Pose-Space Muscles, Blood Flow & Multi-View Garment Projection ──

test('Sub-6s extraction, Prompt-to-Character (humans + Argilla creatures/hybrids), live pose-space muscles, blood flow & multi-view garment projection', async () => {
  // 1. Prompt-to-Character: Humans (including animal-named hair like "wolf cut" staying Human!)
  const anchor = buildCharacterFromPrompt(PROMPT_CHARACTER_PRESETS[0].prompt);
  assert.equal(anchor.kind, 'human', 'Broadcast Anchor builds as Human');
  assert.ok(anchor.doc.anatomy.sliders.sex < 0.2, 'feminine presentation parsed');
  assert.equal(anchor.doc.wardrobe.avatarOutfit?.outer, 'blazer-anchor', 'tailored blazer matched');

  const rider = buildCharacterFromPrompt('Tall Black woman with wolf cut hair and crimson leather biker jacket');
  assert.equal(rider.kind, 'human', '"wolf cut" hair phrase stays Human (never false-triggers Werewolf)');
  assert.equal(rider.doc.hair.styleId, 'wolfcut', 'wolf cut hairstyle parsed');
  assert.equal(rider.doc.wardrobe.avatarOutfit?.outer, 'jk-biker', 'leather biker jacket parsed');
  assert.equal(rider.doc.wardrobe.avatarOutfit?.garmentOverrides?.outer?.color, '#9e1f2d', 'crimson color override parsed');

  const smith = buildCharacterFromPrompt(PROMPT_CHARACTER_PRESETS[2].prompt);
  assert.equal(smith.kind, 'human');
  assert.ok(smith.doc.anatomy.sliders.sex > 0.8 && smith.doc.hair.beardId === 'full', 'bearded masculine blacksmith parsed');

  // 2. Prompt-to-Character: Argilla Creatures & Hybrids + Fast CPU SDF Baking
  const ww = buildCharacterFromPrompt(PROMPT_CHARACTER_PRESETS.find((p) => p.id === 'prompt-werewolf')!.prompt);
  assert.equal(ww.kind, 'creature', 'Werewolf Stalker routes to Argilla creature rig');
  assert.equal(ww.creature?.entry.id, 'werewolf');
  assert.equal(ww.creature?.lineageLabel, 'Towering stalker', 'film lineage matched from prompt');
  assert.ok((ww.creature?.heightMeters ?? 0) >= 2.0, 'towering stature preserved');

  const pantherHybrid = buildCharacterFromPrompt(PROMPT_CHARACTER_PRESETS.find((p) => p.id === 'prompt-panther-hybrid')!.prompt);
  assert.equal(pantherHybrid.kind, 'creature', 'Panther-Woman Hybrid routes to Argilla hybrid');
  assert.equal(pantherHybrid.creature?.entry.tune.quadruped, 0, 'panther-woman hybrid stands upright');
  assert.equal(pantherHybrid.creature?.entry.surface.colors.base, '#17171b', 'obsidian black coat parsed');

  const dragon = buildCharacterFromPrompt('Scaled emerald dragon warrior hybrid with long tail and claws');
  assert.equal(dragon.kind, 'creature');
  assert.equal(dragon.creature?.entry.surface.covering, 'scales');
  assert.ok((dragon.creature?.entry.tune.tail ?? 0) >= 0.85 && (dragon.creature?.entry.tune.claws ?? 0) >= 0.75);

  // Verify Argilla fast CPU sparse brick baker produces valid surface bricks cleanly in < 1500 ms
  const tBake0 = performance.now();
  const anat = buildAnatomy(ww.creature!.entry.tune);
  const field = bakeAnatomyToField(anat, 12);
  const bakeMs = performance.now() - tBake0;
  assert.ok(field.cells.length > 20, `Argilla SDF baker emitted ${field.cells.length} surface bricks`);
  assert.ok(bakeMs < 1500, `Argilla sparse brick bake stayed fast (${Math.round(bakeMs)} ms)`);

  // 3. Fast Extraction (< 6 s) reports elapsedMs
  const fastImg: RgbaImageData = { width: 120, height: 180, data: new Uint8ClampedArray(120 * 180 * 4) };
  paintRect(fastImg, 0, 0, 120, 180, [242, 242, 244, 255]);
  paintRect(fastImg, 44, 14, 76, 46, [196, 146, 118, 255]); // head
  paintRect(fastImg, 32, 48, 88, 108, [44, 52, 76, 255]);   // jacket
  paintRect(fastImg, 38, 108, 56, 168, [32, 36, 44, 255]);  // left leg
  paintRect(fastImg, 64, 108, 82, 168, [32, 36, 44, 255]);  // right leg
  const extRes = await extractHolisticCharacterFromPhoto(
    { rgba: fastImg },
    createDefaultHolisticCharacter('fast-test', 'Fast'),
    { skipNetwork: true },
  );
  assert.ok(Number.isFinite(extRes.elapsedMs) && extRes.elapsedMs < 6000, `extraction finished well under 6s (${extRes.elapsedMs} ms)`);

  // 4. Live Pose-Space Muscle Flexing + Full-Body Blood-Flow / Exertion Physiology
  const restMuscles = computeMuscleFlexActivations({
    elbowBendL: 0.1, elbowBendR: 0.1, shoulderLiftL: 0.05, shoulderLiftR: 0.05,
    kneeBendL: 0.04, kneeBendR: 0.04, anklePush: 0, exertion: 0, manualFlex: 0,
  });
  const flexMuscles = computeMuscleFlexActivations({
    elbowBendL: 1.65, elbowBendR: 0.2, shoulderLiftL: 1.0, shoulderLiftR: 0.1,
    kneeBendL: 1.1, kneeBendR: 0.2, anklePush: 0.85, exertion: 0.82, manualFlex: 0.6,
  });
  assert.ok(flexMuscles.bicepsL > restMuscles.bicepsL + 0.6, `flexed left elbow pumps bicepsL (${restMuscles.bicepsL.toFixed(2)} -> ${flexMuscles.bicepsL.toFixed(2)})`);
  assert.ok(flexMuscles.bicepsL > flexMuscles.bicepsR + 0.2, 'asymmetric elbow bend flexes left biceps more than right');
  assert.ok(flexMuscles.quadsL > flexMuscles.quadsR + 0.3, 'asymmetric knee drive flexes left quad more than right');
  assert.ok(flexMuscles.calves > 0.8 && flexMuscles.deltoids > 0.7 && flexMuscles.chestCore > 0.6, 'sprint exertion activates calves, delts & core');

  const testSkinMat = new THREE.MeshPhysicalMaterial();
  testSkinMat.userData = {
    blood: { value: 0 }, exertion: { value: 0 }, sweat: { value: 0 },
    veins: { value: 0 }, sss: { value: 1 }, pulse: { value: 0 },
  };
  updateLivingSkinPhysiology(testSkinMat, { flush: 0.85, exertion: 0.9, sweat: 0.75, veins: 0.65, sss: 1.35, pulsePhase: 1.5 });
  assert.equal(testSkinMat.userData.blood.value, 0.85);
  assert.equal(testSkinMat.userData.exertion.value, 0.9);
  assert.equal(testSkinMat.userData.sweat.value, 0.75);
  assert.equal(testSkinMat.userData.veins.value, 0.65);
  assert.equal(testSkinMat.userData.sss.value, 1.35);

  // 5. Multi-View Garment Texture Projection (Front crimson + Back emerald, skin rejection & gutter dilation)
  const makePanel = (role: 'front' | 'back', color: [number, number, number, number]): any => {
    const w = 80, h = 120;
    const rgba: RgbaImageData = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    paintRect(rgba, 0, 0, w, h, [245, 245, 245, 255]);
    paintRect(rgba, 16, 10, 64, 110, color);
    const mask = new Uint8Array(w * h);
    for (let y = 10; y < 110; y++) for (let x = 16; x < 64; x++) mask[y * w + x] = 1;
    return {
      role, rgba, mask,
      subjectBbox: [16 / w, 10 / h, 64 / w, 110 / h] as [number, number, number, number],
      foregroundRatio: 0.5, isHeadCloseUp: false,
    };
  };
  const frontPanel = makePanel('front', [190, 32, 48, 255]); // crimson front
  const backPanel = makePanel('back', [34, 156, 78, 255]);   // emerald back
  // Two triangles on a garment UV atlas: left half = front-facing (+Z), right half = back-facing (-Z)
  const gSnap = {
    positions: new Float32Array([
      -0.14, 1.30, 0.10,   0.14, 1.30, 0.10,   0.0, 0.95, 0.10, // front tri (+Z)
      -0.14, 1.30, -0.10,  0.14, 1.30, -0.10,  0.0, 0.95, -0.10, // back tri (-Z)
    ]),
    normals: new Float32Array([
      0, 0, 1,  0, 0, 1,  0, 0, 1,
      0, 0, -1, 0, 0, -1, 0, 0, -1,
    ]),
    uvs: new Float32Array([
      0.08, 0.15,  0.42, 0.15,  0.25, 0.85,
      0.58, 0.15,  0.92, 0.15,  0.75, 0.85,
    ]),
    indices: new Uint16Array([0, 1, 2, 3, 4, 5]),
  };
  const bounds = computeBodyProjectionBounds(
    new Float32Array([0, 0, 0, 0, 1.72, 0, -0.18, 1.0, -0.12, 0.18, 1.0, 0.12]),
    4,
  );
  const atlas = projectGarmentAtlasPixels('outer', gSnap, bounds, [frontPanel, backPanel], {
    size: 128,
    baseColorHex: '#33363c',
    skinHex: '#d8a686',
  });
  assert.ok(atlas.coveragePct > 85, `projected multi-view garment coverage > 85% (got ${atlas.coveragePct}%)`);
  assert.deepEqual(atlas.viewsUsed, ['front', 'back']);
  // Verify front UV center (0.25, 0.45) is crimson (R >> G), and back UV center (0.75, 0.45) is emerald (G >> R)!
  const fOff = (Math.round(0.45 * 128) * 128 + Math.round(0.25 * 128)) * 4;
  const bOff = (Math.round(0.45 * 128) * 128 + Math.round(0.75 * 128)) * 4;
  assert.ok(atlas.data[fOff] > 150 && atlas.data[fOff + 1] < 70, `front garment atlas picked up crimson (${atlas.data[fOff]},${atlas.data[fOff + 1]},${atlas.data[fOff + 2]})`);
  assert.ok(atlas.data[bOff + 1] > 125 && atlas.data[bOff] < 70, `back garment atlas picked up emerald (${atlas.data[bOff]},${atlas.data[bOff + 1]},${atlas.data[bOff + 2]})`);
});

test('Human Anatomy, Cup Size & Bra Support Biomechanics, Full-Body Flesh Tremors, Wind Suppleness & Live Organ Physiology', () => {
  assert.equal(ANATOMICAL_BODY_PROFILES.length, 12, '12 biological Female & Male body profiles');
  assert.equal(ANATOMICAL_BODY_PROFILES.filter((p) => p.group === 'Female').length, 6);
  assert.equal(ANATOMICAL_BODY_PROFILES.filter((p) => p.group === 'Male').length, 6);
  assert.equal(CUP_SIZES.length, 9, '9 definable cup sizes AA through G');
  assert.equal(BRA_TYPES.length, 6, '6 bra support types from Braless through Sports & Minimizer');

  // Compare Female Classic Hourglass (Cup D, Braless vs Sports Bra)
  const hg = ANATOMICAL_BODY_PROFILES.find((p) => p.id === 'fem-hourglass')!;
  const bralessShapes = resolveEffectiveAnatomicalShapes(hg.anatomy, hg.sliders.sex, 'DD', 'none');
  const pushupShapes = resolveEffectiveAnatomicalShapes(hg.anatomy, hg.sliders.sex, 'DD', 'pushup');
  const sportsShapes = resolveEffectiveAnatomicalShapes(hg.anatomy, hg.sliders.sex, 'DD', 'sports');
  assert.ok(pushupShapes.bustShape > bralessShapes.bustShape + 0.5, 'push-up bra lifts breast upper pole over braless');
  assert.ok(pushupShapes.bustSpacing < bralessShapes.bustSpacing - 0.3, 'push-up bra pulls breasts closer together');
  assert.ok(sportsShapes.cleavageBridge > bralessShapes.cleavageBridge + 0.6, 'sports bra bridges outer garment cleavage drape smoothly');

  const compBraless = computeHumanBodyComposition(hg.sliders, hg.sculpt, bralessShapes, { cupSize: 'DD', braType: 'none' });
  const compSports = computeHumanBodyComposition(hg.sliders, hg.sculpt, sportsShapes, { cupSize: 'DD', braType: 'sports' });
  assert.ok(compBraless.waistToHipRatio < 0.72, `hourglass WHR realistic (${compBraless.waistToHipRatio})`);
  assert.ok(compSports.softTissue.breastAmplitudeScale < compBraless.softTissue.breastAmplitudeScale * 0.25, 'high-impact sports bra drastically locks breast motion');
  assert.ok(compSports.softTissue.breastFreqHz > compBraless.softTissue.breastFreqHz * 1.4, 'sports bra increases effective chest spring frequency');
  assert.equal(compSports.softTissue.breastBounceReductionPct, BRA_TYPE_BY_ID.sports.bounceReductionPct);

  // Male Hypertrophy vs Tall Stringy Ectomorph vs Heavy Endomorph vs 72y Senior
  const bb = ANATOMICAL_BODY_PROFILES.find((p) => p.id === 'male-bodybuilder')!;
  const wiry = ANATOMICAL_BODY_PROFILES.find((p) => p.id === 'male-wiry')!;
  const endo = ANATOMICAL_BODY_PROFILES.find((p) => p.id === 'male-heavy-endo')!;
  const senior = ANATOMICAL_BODY_PROFILES.find((p) => p.id === 'male-senior')!;
  const compBb = computeHumanBodyComposition(bb.sliders, bb.sculpt, bb.anatomy);
  const compWiry = computeHumanBodyComposition(wiry.sliders, wiry.sculpt, wiry.anatomy);
  const compEndo = computeHumanBodyComposition(endo.sliders, endo.sculpt, endo.anatomy);
  const compSenior = computeHumanBodyComposition(senior.sliders, senior.sculpt, senior.anatomy);
  assert.equal(compBb.softTissue.chestMode, 'male_pectoral');
  assert.ok(compBb.softTissue.breastFreqHz > compEndo.softTissue.breastFreqHz + 1.0, 'muscular male pecs have firmer higher frequency than heavy soft chest');
  assert.ok(compEndo.softTissue.bellyAmplitudeScale > compWiry.softTissue.bellyAmplitudeScale * 2.0, 'heavy endomorph belly moves much more than lean stringy ectomorph');
  assert.ok(compSenior.maxHeartRateBpm < compBb.maxHeartRateBpm - 20, `72y senior Tanaka max HR (${compSenior.maxHeartRateBpm}) < 32y (${compBb.maxHeartRateBpm})`);
  assert.ok(compWiry.heightCm > 186 && compWiry.bmi < 21, `tall stringy ectomorph realistic (${compWiry.heightCm}cm, BMI ${compWiry.bmi})`);

  // SoftBody regions include independent chestL/R, gluteL/R, thighs, AND calves for foot-strike tremors!
  const regionNames = new Set(SOFT_REGIONS.map((r) => r.name));
  for (const req of ['chestL', 'chestR', 'gluteL', 'gluteR', 'leftThigh', 'rightThigh', 'leftCalf', 'rightCalf', 'belly', 'leftArm', 'rightArm']) {
    assert.ok(regionNames.has(req), `SoftBody inherently models ${req}`);
  }

  // Cloth wind suppleness orders silk > linen > knit > denim > leather
  assert.ok(fabricSuppleness('silk') > fabricSuppleness('linen'));
  assert.ok(fabricSuppleness('linen') > fabricSuppleness('knit'));
  assert.ok(fabricSuppleness('knit') > fabricSuppleness('denim'));
  assert.ok(fabricSuppleness('denim') > fabricSuppleness('leather'));

  // Face sculpt range supports responsive ±1.6 UI sculpting
  const wideFace = sculptWeights({ noseWidth: 1.5, lipUpper: -1.4 });
  assert.equal(wideFace.sculpt_noseWidth_max, 1.5);
  assert.equal(wideFace.sculpt_lipUpper_min, 1.4);

  // Live Human Physiology steps heart rate, cardiac output, lungs & core temperature under sprint!
  let phys = createInitialHumanPhysiology(compBb);
  const restBpm = phys.heartRateBpm;
  for (let i = 0; i < 90; i++) {
    phys = stepHumanPhysiology(phys, compBb, 0.05, { motion: 'run', emotionalArousal: 0.5, manualExertion: 0, autoSync: true });
  }
  assert.ok(phys.heartRateBpm > restBpm + 65, `sprint elevates HR cleanly (${restBpm} -> ${phys.heartRateBpm.toFixed(0)} BPM)`);
  assert.ok(phys.cardiacOutputLpm > 12, `cardiac output rises under sprint (${phys.cardiacOutputLpm} L/min)`);
  assert.ok(phys.coreTempC > 37.3 && phys.sweatRate > 0.4, `thermoregulation triggers sweat (${phys.coreTempC.toFixed(2)}°C)`);
});

test('12-Species Domestic & Farm Animal Base Library builds connected SDF anatomy, internal organs & veterinary physiology', () => {
  assert.equal(ANIMAL_BASE_LIBRARY.length, 12, '12 base animals (4 dogs, 3 cats, 5 farm)');
  assert.equal(ANIMAL_BASE_LIBRARY.filter((a) => a.category === 'dog').length, 4);
  assert.equal(ANIMAL_BASE_LIBRARY.filter((a) => a.category === 'cat').length, 3);
  assert.equal(ANIMAL_BASE_LIBRARY.filter((a) => a.category === 'farm').length, 5);

  // Prompt-to-Character matches dogs, cats & farm animals cleanly (while keeping human hair terms like "wolf cut" human!)
  assert.equal(buildCharacterFromPrompt('Powerful Quarter Horse stallion with flowing dark mane').animal?.id, 'farm-horse');
  assert.equal(buildCharacterFromPrompt('Friendly Golden Retriever with feathered coat').animal?.id, 'dog-retriever');
  assert.equal(buildCharacterFromPrompt('Hairless Sphynx cat with big ears').animal?.id, 'cat-sphynx');
  assert.equal(buildCharacterFromPrompt('Pink farm pig with curly tail').animal?.id, 'farm-pig');
  assert.equal(matchAnimalFromPrompt('Woman with wolf cut hair and ponytail'), null, 'hair phrases never hijack human prompts');

  // Bake representative Dog, Cat, Horse & Pig with species SDF features and verify solid high-detail connected meshes!
  for (const id of ['dog-shepherd', 'cat-sphynx', 'farm-horse', 'farm-pig']) {
    const spec = ANIMAL_BY_ID[id]!;
    const anat = buildAnimalAnatomy(spec);
    const field = bakeAnatomyToField(anat, 16);
    const model = finishCreature(field, anat, spec.entry.surface, { stride: 2, textureSize: 256, normalSize: 0 });
    assert.ok(model.stats.triangles > 3000, `${spec.name} produced rich mesh (${model.stats.triangles} tris)`);
    assert.equal(model.anatomy.bones.length, 33, `${spec.name} rigged on 33 Argilla bones`);
  }

  // Verify 3D internal organs mount on both Ruminant (Cow) & Non-Ruminant (Horse) skeletons
  const chest = new THREE.Bone(); chest.name = 'chest';
  const spine = new THREE.Bone(); spine.name = 'spine';
  const map = new Map<string, THREE.Bone>([['chest', chest], ['spine', spine]]);
  const cowOrgans = new InternalAnatomyRig();
  cowOrgans.buildForAnimal(map, 0.16, true);
  assert.ok(cowOrgans.organCount >= 6, `cow internal anatomy mounts ${cowOrgans.organCount} visceral organs & ribcage`);
  assert.ok(spine.children.some((c) => c.name === 'animalOrgan:rumen'), 'ruminant cow mounts dedicated multi-chamber rumen');
  cowOrgans.setVisible(true);
  cowOrgans.update({ heartBeatSpike: 0.9, lungInflation: 0.8, bloodPerfusion: 0.7 });
  cowOrgans.dispose();

  // Verify veterinary physiology spans (Horse 36->210 BPM vs Cat 138->220 BPM vs Cow 56->115 BPM)
  const horse = ANIMAL_BY_ID['farm-horse']!;
  let hp = createInitialAnimalPhysiology(horse);
  assert.equal(hp.heartRateBpm, 36);
  for (let i = 0; i < 80; i++) hp = stepAnimalPhysiology(hp, horse, 0.05, 'run', 0.4);
  assert.ok(hp.heartRateBpm > 165, `galloping Quarter Horse elevates HR cleanly (36 -> ${hp.heartRateBpm.toFixed(0)} BPM)`);

  const cat = ANIMAL_BY_ID['cat-shorthair']!;
  const cp = createInitialAnimalPhysiology(cat);
  assert.ok(cp.heartRateBpm > 130, `domestic cat resting HR realistic (${cp.heartRateBpm} BPM)`);
});

test('Comparative-Anatomy Vertebrate Quadruped Engine builds 31-bone Z-limb skeletons, smooth grounded meshes & 4-beat gaits', () => {
  for (const id of ['farm-horse', 'farm-cow', 'dog-shepherd', 'cat-shorthair', 'cat-sphynx', 'farm-sheep', 'farm-goat']) {
    const spec = ANIMAL_BY_ID[id]!;
    const built = buildVertebrateAnimal(spec, 64);
    assert.equal(built.boneList.length, QUAD_JOINTS.length, `${spec.name} uses 31 comparative-anatomy vertebrate bones`);
    assert.ok(built.triangles > 3500, `${spec.name} builds smooth Taubin-faired mesh (${built.triangles} tris)`);

    // Verify true Z-shaped vertebrate forelimb & hindlimb kinematics (elbow tucked back from shoulder; hock tucked back from stifle!)
    const P = built.layout.positions;
    assert.ok(P.elbowL[2] < P.shoulderL[2] && P.elbowL[1] < P.shoulderL[1], `${spec.name} forelimb humerus angles backward-down to elbow`);
    assert.ok(P.hockL[2] < P.stifleL[2] && P.hockL[1] < P.stifleL[1], `${spec.name} hindlimb tibia angles backward-down to hock`);

    // Pose 4-beat walk and verify hooves/paws stay grounded near y = 0 with zero NaN
    poseVertebrateAnimal(built, 0.4, 'walk', 0.35, new THREE.Vector3(2, 1, 2), new THREE.Vector3(2, 0, 0));
    built.bones.get('hips')!.updateMatrixWorld(true);
    built.skeleton.update();
    const pos = built.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i += 4) {
      built.mesh.getVertexPosition(i, v);
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z), `${spec.name} vertex ${i} finite`);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    assert.ok(minY > -0.15 && minY < 0.15, `${spec.name} stays grounded near floor (minY=${minY.toFixed(3)})`);
    assert.ok(maxY > built.blueprint.withersH * 0.9, `${spec.name} reaches full withers stature (${maxY.toFixed(2)}m)`);
  }
});

test('CC0 sculpted 3D animal GLB library + automatic quadruped landmark rigger produces grounded 24-bone rigs across all 12 species', () => {
  const dir = path.resolve(process.cwd(), 'public/games/apex/avatar/animals');
  assert.ok(fs.existsSync(path.join(dir, 'LICENSES.md')), 'CC0 LICENSES.md provenance record exists');

  for (const spec of ANIMAL_BASE_LIBRARY) {
    const glbPath = path.join(dir, `${spec.id}.glb`);
    assert.ok(fs.existsSync(glbPath), `CC0 base GLB exists for ${spec.id}`);
    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', `${spec.id}.glb has valid glTF binary magic`);
  }

  // Parse and auto-rig representative Horse, Cow, Dog, Cat & Pig directly from their real CC0 GLBs
  for (const id of ['farm-horse', 'farm-cow', 'dog-shepherd', 'cat-shorthair', 'farm-pig']) {
    const spec = ANIMAL_BY_ID[id]!;
    const buf = fs.readFileSync(path.join(dir, `${id}.glb`));
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const bin = buf.subarray(20 + jsonLen + 8);
    const prim = json.meshes[0].primitives[0];
    const posAcc = json.accessors[prim.attributes.POSITION];
    const bv = json.bufferViews[posAcc.bufferView];
    const off = (bv.byteOffset || 0) + (posAcc.byteOffset || 0);
    const arr = new Float32Array(posAcc.count * 3);
    for (let i = 0; i < arr.length; i++) arr[i] = bin.readFloatLE(off + i * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    if (prim.indices !== undefined) {
      const iAcc = json.accessors[prim.indices];
      const ibv = json.bufferViews[iAcc.bufferView];
      const ioff = (ibv.byteOffset || 0) + (iAcc.byteOffset || 0);
      const iArr = iAcc.componentType === 5123 ? new Uint16Array(iAcc.count) : new Uint32Array(iAcc.count);
      for (let i = 0; i < iAcc.count; i++) {
        iArr[i] = iAcc.componentType === 5123 ? bin.readUInt16LE(ioff + i * 2) : bin.readUInt32LE(ioff + i * 4);
      }
      geo.setIndex(new THREE.BufferAttribute(iArr, 1));
    }
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));

    const rig = autoRigQuadrupedGlb(grp, spec);
    assert.equal(rig.skeleton.bones.length, AUTO_QUAD_BONES.length, `${spec.name} uses 24 anatomical quadruped bones`);
    assert.ok(Math.abs(rig.landmarks.height - spec.physiology.heightMeters) < 0.02, `${spec.name} normalized to real veterinary stature`);
    assert.ok(rig.landmarks.organUnit > 0.03, `${spec.name} measures valid internal ribcage organ cavity`);

    // Verify normalized branch-isolated skin weights & ZERO UV-seam twin weight divergence!
    const posOut = rig.geometry.getAttribute('position') as THREE.BufferAttribute;
    const si = rig.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
    const sw = rig.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
    const seenSeam = new Map<string, number>();
    let seamTwinsChecked = 0;
    for (let i = 0; i < sw.count; i++) {
      if (i % 25 === 0) {
        const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
        assert.ok(Math.abs(sum - 1) < 1e-3, `${spec.name} vertex ${i} skin weights sum to 1`);
      }
      const k = `${Math.round(posOut.getX(i) * 10000)},${Math.round(posOut.getY(i) * 10000)},${Math.round(posOut.getZ(i) * 10000)}`;
      const prev = seenSeam.get(k);
      if (prev !== undefined) {
        seamTwinsChecked++;
        assert.equal(si.getX(i), si.getX(prev), `${spec.name} UV-seam twins share identical bone index 0`);
        assert.ok(Math.abs(sw.getX(i) - sw.getX(prev)) < 1e-6, `${spec.name} UV-seam twins share identical weight 0 (zero cracks!)`);
      } else {
        seenSeam.set(k, i);
      }
    }
    assert.ok(seamTwinsChecked > 50, `${spec.name} verified ${seamTwinsChecked} UV-seam vertex pairs`);
    poseAutoRiggedAnimal(rig, 0.35, 'walk', 0.4, 0.65);
    rig.bones.get('hips')!.updateMatrixWorld(true);
    rig.skeleton.update();
    const fp = new THREE.Vector3();
    for (const f of ['foot_L', 'foot_R', 'hindfoot_L', 'hindfoot_R'] as const) {
      rig.bones.get(f)!.getWorldPosition(fp);
      assert.ok(Number.isFinite(fp.y) && fp.y >= rig.restFootY - 0.002, `${spec.name} ${f} stays grounded above floor`);
    }
  }
});

test('CC0 quadruped mocap player (19 clips) + Plajah shell fur & AAA hair cards (hairEngine.ts) run cleanly across species', () => {
  const mocapPath = path.resolve(process.cwd(), 'public/games/apex/avatar/animals/mocap/quadruped_mocap_cc0.json');
  assert.ok(fs.existsSync(mocapPath), 'CC0 quadruped_mocap_cc0.json exists');
  const bundle = JSON.parse(fs.readFileSync(mocapPath, 'utf8')) as AnimalMocapBundle;
  assert.equal(bundle.schema, 'plajah.animal-mocap/1');
  assert.ok(Object.keys(bundle.families.horse).length >= 8, 'horse mocap family has 8+ clips');
  assert.ok(Object.keys(bundle.families.fox).length >= 11, 'fox/canine/feline mocap family has 11+ clips');
  setAnimalMocapBundle(bundle);

  const dir = path.resolve(process.cwd(), 'public/games/apex/avatar/animals');
  const testIds = ['farm-horse', 'farm-cow', 'farm-sheep', 'farm-goat', 'dog-shepherd', 'dog-retriever', 'cat-mainecoon', 'cat-sphynx'];
  for (const id of testIds) {
    const spec = ANIMAL_BY_ID[id]!;
    const buf = fs.readFileSync(path.join(dir, `${id}.glb`));
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const bin = buf.subarray(20 + jsonLen + 8);
    const prim = json.meshes[0].primitives[0];
    const readF32 = (accIdx: number, comp: number) => {
      const acc = json.accessors[accIdx];
      const bv = json.bufferViews[acc.bufferView];
      const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const out = new Float32Array(acc.count * comp);
      for (let i = 0; i < out.length; i++) out[i] = bin.readFloatLE(off + i * 4);
      return out;
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(readF32(prim.attributes.POSITION, 3), 3));
    if (prim.attributes.TEXCOORD_0 !== undefined) {
      geo.setAttribute('uv', new THREE.BufferAttribute(readF32(prim.attributes.TEXCOORD_0, 2), 2));
    }
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial()));
    const rig = autoRigQuadrupedGlb(grp, spec);

    // 1. Test CC0 Mocap Player across species actions + smooth cross-fade + floor clamping
    const player = new AnimalMocapPlayer();
    const actions = getAnimalActionsForSpecies(id);
    assert.ok(actions.length >= 6, `${spec.name} exposes ${actions.length} real mocap actions`);
    for (const act of actions.slice(0, 5)) {
      const ok = player.update(rig, 0.12, act.id, 0.4, 0.65, new THREE.Vector3(1.5, 1.0, 2.5), new THREE.Vector3(4, 0, 0));
      assert.equal(ok, true, `${spec.name} plays CC0 mocap action "${act.id}"`);
      rig.bones.get('hips')!.updateMatrixWorld(true);
      rig.skeleton.update();
      const fp = new THREE.Vector3();
      for (const f of ['foot_L', 'foot_R', 'hindfoot_L', 'hindfoot_R'] as const) {
        rig.bones.get(f)!.getWorldPosition(fp);
        assert.ok(Number.isFinite(fp.y) && fp.y >= rig.restFootY - 0.004, `${spec.name} ${act.id} ${f} grounded above floor (${fp.y.toFixed(3)})`);
      }
    }

    // 2. Test Plajah Shell Fur + AAA Curved Hair Cards (hairEngine.ts)
    const furRig = buildAnimalFurAndHair(rig);
    const prof = ANIMAL_FUR_PROFILES[id]!;
    assert.equal(furRig.shellCount, prof.shellCount, `${spec.name} builds ${prof.shellCount} volumetric fur shells`);
    if (prof.groomKind !== 'none') {
      assert.ok(furRig.groomMesh && furRig.groomCardCount >= 12, `${spec.name} mounts ${furRig.groomCardCount} AAA hairEngine cards`);
      assert.equal(furRig.groomMaterial?.userData.isAaaHair, true, `${spec.name} groom uses real hairEngine.ts Marschner material`);
    } else {
      assert.equal(furRig.groomMesh, null, `${spec.name} has no extra long-hair card groom`);
    }
    furRig.update(0.016, new THREE.Vector3(6, 0, 1), 0.85, 0.5);
    furRig.setXRayAmount(0.75);
    furRig.setXRayAmount(0);
    furRig.dispose();
  }
});


test('Plajah Studio IP supervision gate isolates Era Clash & host characters, and anatomical eye/teeth clamping prevents face protrusion', async () => {
  const {
    isPlajahStudioIpLook,
    partitionLibraryLooks,
    canLoadLookId,
    sanitizeCatalogLookSculpt,
    lookHasVerifiedFaceFit,
  } = await import('../components/avatar/designer/ipAccessPolicy');
  const { contextFromUrl } = await import('../components/avatar/designer/context');
  const { LOOKS } = await import('../playkit/avatar/wardrobe/catalog');
  const { SCULPT_BY_ID } = await import('../playkit/avatar/sculpt');
  const { AvatarDresser } = await import('../playkit/avatar/wardrobe/dress');
  const { refineHead } = await import('../playkit/avatar/headRefine');
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const fs = await import('node:fs');
  const path = await import('node:path');

  // 1. Default platform user sees ZERO Era Clash or first-party studio IP characters
  const platformCtx = contextFromUrl('?context=platform&role=creator');
  assert.equal(platformCtx.plajahStudio, false, 'default platform creator is NOT a Plajah-only studio account');
  assert.equal(platformCtx.supervisedLookId, null);
  const pubPart = partitionLibraryLooks(LOOKS, platformCtx);
  assert.equal(pubPart.studioVaultLooks.length, 0, 'studio vault hidden for regular platform accounts');
  assert.ok(pubPart.publicLooks.length >= 30, 'public platform library keeps generic city cast templates');
  assert.equal(pubPart.publicLooks.some((l) => isPlajahStudioIpLook(l)), false, 'zero Era Clash or Rhea studio IP in public library');
  assert.equal(canLoadLookId('sayo', platformCtx), false, 'Lady Sayo blocked for normal platform account');
  assert.equal(canLoadLookId('era-daimyo', platformCtx), false, 'Era Clash Lord Takamine blocked for normal platform account');
  assert.equal(canLoadLookId('era-knight', platformCtx), false, 'Era Clash Sir Roland blocked for normal platform account');
  assert.equal(canLoadLookId('rhea', platformCtx), false, 'Apex broadcast anchor Rhea blocked from generic library');
  assert.equal(canLoadLookId('race-day', platformCtx), true, 'generic platform look allowed');

  // 2. Explicit supervised single-character open allows ONLY that character
  const supCtx = contextFromUrl('?context=eraclash&openLook=sayo&supervision=1');
  assert.equal(supCtx.plajahStudio, false);
  assert.equal(supCtx.supervisedLookId, 'sayo');
  assert.equal(canLoadLookId('sayo', supCtx), true, 'explicitly opened supervised character is allowed');
  assert.equal(canLoadLookId('era-daimyo', supCtx), false, 'other Era Clash characters remain locked');
  assert.equal(partitionLibraryLooks(LOOKS, supCtx).studioVaultLooks.length, 0, 'vault stays hidden in single-character supervision');

  // 3. Verified Plajah-only studio account unlocks the separate Studio IP Vault
  const studioCtx = contextFromUrl('?context=platform&account=plajah&role=dev');
  assert.equal(studioCtx.plajahStudio, true);
  const studioPart = partitionLibraryLooks(LOOKS, studioCtx);
  assert.ok(studioPart.studioVaultLooks.length >= 16, `Plajah-only account sees ${studioPart.studioVaultLooks.length} studio IP characters in separate vault`);
  assert.equal(canLoadLookId('era-daimyo', studioCtx), true);

  // 4. Legacy single-photo lookFits looks are sanitized cleanly
  const execLook = LOOKS.find((l) => l.id === 'executive')!;
  const cityLook = LOOKS.find((l) => l.id === 'city-woman')!;
  assert.equal(lookHasVerifiedFaceFit(execLook), false, 'legacy lookFits look has no verified turnaround head');
  assert.equal(lookHasVerifiedFaceFit(cityLook), true, 'turntable head look has verified face fit');
  const clamped = sanitizeCatalogLookSculpt({ eyeSize: 1.0, foreheadSlope: -1.0, hips: 0.8 }, false, (k) => Boolean(SCULPT_BY_ID.get(k)?.face));
  assert.ok(Math.abs(clamped.eyeSize) <= 0.45 && Math.abs(clamped.foreheadSlope) <= 0.45, 'legacy face sculpts moderated to anatomical bounds');
  assert.equal(clamped.hips, 0.8, 'body sculpt channels preserved');

  // 5. Anatomical eyeball & teeth clamping on real body.glb prevents eyeball bulge & forward teeth poke
  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const eyes: THREE.Mesh[] = [];
  gltf.scene.traverse((o: any) => {
    if (!o.isMesh) return;
    if (/^Eye/.test(o.name)) eyes.push(o);
    else if (o.isSkinnedMesh && (o.geometry.getAttribute('_region') || o.geometry.getAttribute('_REGION'))) refineHead(o, 1);
  });
  const dresser = new AvatarDresser(gltf.scene);
  for (const id of ['city-woman', 'elder-gent', 'trainer', 'counsel', 'grandmother', 'biker']) {
    const l = LOOKS.find((x) => x.id === id)!;
    dresser.setLikeness(l.likeness ?? null);
    for (const em of eyes) {
      const mv = em.userData.eyeMove as [number, number, number];
      const sc = em.userData.eyeScale as number;
      assert.ok(mv && Number.isFinite(mv[2]), `${id} ${em.name} has finite eyeMove`);
      // Scaled eyeball front must NOT protrude forward past neutral 15.85mm globe
      const netFrontDeltaMm = (mv[2] - 0.01585 * (1 - sc)) * 1000;
      assert.ok(netFrontDeltaMm <= 0.2, `${id} ${em.name} cornea stays nested inside eyelids (netFrontDelta=${netFrontDeltaMm.toFixed(2)}mm)`);
    }
    const ts = dresser.body.userData.teethSeat as { dz: number; dy: number } | undefined;
    if (ts) {
      assert.ok(ts.dz <= 0.0016 && ts.dz >= -0.0101, `${id} teeth Z offset clamped (${(ts.dz * 1000).toFixed(2)}mm)`);
    }
  }
});
