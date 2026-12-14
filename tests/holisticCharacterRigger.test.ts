import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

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
