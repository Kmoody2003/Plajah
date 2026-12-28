import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  CharacterPhysicsBridge,
  FLESH_REGION_NAMES,
  derivePoseFleshFeatures,
} from '../playkit/character/characterPhysicsBridge';
import {
  CharacterQualityGovernor,
  syncWebGpuFaceLightUniforms,
} from '../playkit/character/characterQualityTier';
import {
  DRAMATIC_ACTING_SCENES,
  GAZE_BEHAVIORS,
  MetaHumanActingDirector,
} from '../playkit/character/actingDirector';
import { computeHumanBodyComposition, DEFAULT_ANATOMICAL_SHAPES } from '../playkit/character/humanPhysiology';
import {
  applyFacialMicroDetail,
  computeDynamicWrinkleWeights,
  neutralizeProjectedMouthSmile,
} from '../playkit/character/facialMicroDetail';
import {
  createApexBroadcastDirector,
  createEraClashCombatDirector,
  runMultiCharacterBenchmark,
} from '../playkit/character/gameCharacterDirector';
import { RealtimeAudioActingEngine } from '../playkit/character/realtimeAudioActing';
import { ContractPoser, type EmotionalGestureStyle } from '../playkit/avatar/avatarPoser';
import * as THREE from 'three';

const WASM_PATH = path.resolve(process.cwd(), 'playkit/physics/core/plajah_physics.wasm');

describe('CharacterPhysicsBridge (Plajah Physics Core WASM SIMD + TS Parity + NPU Flesh MLP)', () => {
  it('initializes Rust WASM SIMD from plajah_physics.wasm, steps flesh/hair/cloth, and runs NPU gain gate', () => {
    const bio = computeHumanBodyComposition({ sex: 0.2, mass: 0.52, muscle: 0.58 }, {}, DEFAULT_ANATOMICAL_SHAPES, {
      cupSize: 'D',
      braType: 'everyday',
    }).softTissue;

    const bridge = new CharacterPhysicsBridge({ biomechanics: bio, enableHair: true, enableCloth: true });
    assert.equal(fs.existsSync(WASM_PATH), true, 'plajah_physics.wasm must exist');
    const wasmBytes = fs.readFileSync(WASM_PATH);
    const wasmLive = bridge.initSyncWithWasmBytes(wasmBytes);
    assert.equal(wasmLive, true, 'CharacterPhysicsBridge must activate Rust WASM SIMD backend');
    assert.equal(bridge.backend, 'wasm');

    // Step baseline settle
    let tel = bridge.step({
      dt: 1 / 60,
      bodyPos: [0, 0.96, 0],
      headPos: [0, 1.62, 0],
      headRot: [0, 0, 0, 1],
      camPos: [0, 1.4, 2.2],
      wind: [2.5, 0, 1.2],
      forcedLod: 'full',
      poseFeatures: derivePoseFleshFeatures({
        motion: 'run',
        phase: 0.9,
        gaitForce: 1.2,
        muscleTone: 0.75,
        exertion: 0.65,
      }),
      gaitPhase: 0.9,
      locomotionAmp: 0.9,
    });
    assert.equal(tel.backend, 'wasm');
    assert.equal(tel.fleshLod, 'full');
    assert.equal(tel.hairLod, 'full');
    assert.equal(tel.clothLod, 'full');
    assert.equal(tel.npuFleshEnabled, true, 'Calibrated biomechanical flesh MLP must pass honest RMSE gain gate');
    assert.equal(tel.fleshDisplacements.length, FLESH_REGION_NAMES.length * 3);
    assert.ok(tel.predictedMuscles.quadBulge > 0.35, 'Sprint pose must predict strong quad bulge');
    assert.ok(tel.predictedMuscles.calfTension > 0.35, 'Sprint pose must predict strong calf tension');

    // Inject heel-strike shockwave and confirm measurable viscoelastic flesh response
    bridge.injectFootStrike('both', 1.8);
    for (let i = 0; i < 6; i++) {
      tel = bridge.step({
        dt: 1 / 60,
        bodyPos: [0, 0.96, 0],
        headPos: [0, 1.62, 0],
        headRot: [0, 0, 0, 1],
        camPos: [0, 1.4, 2.2],
        wind: [4.0, 0.2, 2.0],
        forcedLod: 'full',
        gaitPhase: 0.9 + i * 0.18,
        locomotionAmp: 0.9,
      });
    }
    assert.ok(tel.peakFleshMm > 0.4, `Shockwave must excite flesh oscillators (got ${tel.peakFleshMm.toFixed(2)}mm)`);
    assert.ok(tel.peakHairSwingMm > 0.1, `Wind + gravity must swing articulated hair strands (got ${tel.peakHairSwingMm.toFixed(2)}mm)`);
    assert.ok(tel.peakClothSwingMm > 0.1, `Wind must displace XPBD garment cloth (got ${tel.peakClothSwingMm.toFixed(2)}mm)`);

    // Verify camera-distance LOD transitions (full -> reduced -> frozen)
    const reducedTel = bridge.step({
      dt: 1 / 60,
      bodyPos: [0, 0.96, 0],
      headPos: [0, 1.62, 0],
      headRot: [0, 0, 0, 1],
      camPos: [0, 1.4, 15.0],
      wind: [0, 0, 0],
    });
    assert.equal(reducedTel.fleshLod, 'reduced');
    assert.equal(reducedTel.hairLod, 'reduced');
    assert.equal(reducedTel.clothLod, 'reduced');

    const frozenTel = bridge.step({
      dt: 1 / 60,
      bodyPos: [0, 0.96, 0],
      headPos: [0, 1.62, 0],
      headRot: [0, 0, 0, 1],
      camPos: [0, 1.4, 42.0],
      wind: [0, 0, 0],
    });
    assert.equal(frozenTel.fleshLod, 'frozen');
    assert.equal(frozenTel.hairLod, 'frozen');
    assert.equal(frozenTel.clothLod, 'frozen');
    assert.equal(frozenTel.peakFleshMm, 0, 'Frozen flesh LOD must cleanly zero displacements');

    bridge.dispose();
  });

  it('maintains deterministic TypeScript parity fallback when forced to ts backend', () => {
    const tsBridge = new CharacterPhysicsBridge({ forceBackend: 'ts', enableHair: true, enableCloth: true });
    assert.equal(tsBridge.backend, 'ts');
    tsBridge.step({
      dt: 1 / 60,
      bodyPos: [0, 0.96, 0],
      headPos: [0, 1.62, 0],
      headRot: [0, 0, 0, 1],
      camPos: [0, 1.4, 2.0],
      wind: [3.0, 0, 0],
      forcedLod: 'full',
    });
    tsBridge.injectFootStrike('left', 1.6);
    const tel = tsBridge.step({
      dt: 1 / 60,
      bodyPos: [0, 0.96, 0],
      headPos: [0, 1.62, 0],
      headRot: [0, 0, 0, 1],
      camPos: [0, 1.4, 2.0],
      wind: [3.0, 0, 0],
      forcedLod: 'full',
    });
    assert.equal(tel.backend, 'ts');
    assert.ok(Number.isFinite(tel.peakFleshMm) && tel.peakFleshMm > 0);
    tsBridge.dispose();
  });
});

describe('CharacterQualityGovernor (In-Game High-FPS vs Cutscene MetaHuman Ultra)', () => {
  it('unlocks full MetaHuman fidelity in Cutscene mode and scales LOD cleanly in In-Game mode', () => {
    const gov = new CharacterQualityGovernor('cutscene');
    const cut = gov.evaluate(12.0, { isHero: true });
    assert.equal(cut.band, 'cutscene_ultra');
    assert.equal(cut.physicsLod, 'full');
    assert.equal(cut.physicsTickStride, 1);
    assert.equal(cut.faceUpdateStride, 1);
    assert.equal(cut.skinSssWeight, 1.0);
    assert.equal(cut.eyeOpticsWeight, 1.0);
    assert.equal(cut.hairScatterWeight, 1.0);
    assert.equal(cut.cinematicLightWeight, 1.0);
    assert.equal(cut.shadowMapSize, 2048);
    assert.equal(cut.pupilDilationEnabled, true);
    assert.equal(cut.microExpressionsEnabled, true);

    // Sync WebGPU TSL face-light uniforms seamlessly
    const mockUniforms = {
      skinLightAmount: { value: 0 },
      eyeOpticsAmount: { value: 0 },
      hairLightAmount: { value: 0 },
    };
    syncWebGpuFaceLightUniforms(cut, mockUniforms);
    assert.equal(mockUniforms.skinLightAmount.value, 1.0);
    assert.equal(mockUniforms.eyeOpticsAmount.value, 1.0);
    assert.equal(mockUniforms.hairLightAmount.value, 1.0);

    // Switch to In-Game High-FPS mode
    gov.setMode('in_game');
    const near = gov.evaluate(2.2, { isHero: true });
    assert.equal(near.band, 'ingame_hero');
    assert.equal(near.maxPixelRatio, 1.0, 'In-game mode caps DPR <= 1.0 for high FPS');
    assert.equal(near.cinematicLightWeight, 0.0);

    const mid = gov.evaluate(11.0, { isHero: false });
    assert.equal(mid.band, 'ingame_mid');
    assert.equal(mid.physicsLod, 'reduced');
    assert.equal(mid.physicsTickStride, 2);
    assert.equal(mid.microExpressionsEnabled, false);

    const crowd = gov.evaluate(22.0, { isHero: false });
    assert.equal(crowd.band, 'ingame_crowd');
    assert.equal(crowd.physicsLod, 'frozen');
    assert.equal(crowd.skinSssWeight, 0.0);
    assert.equal(crowd.eyeOpticsWeight, 0.0);
    assert.equal(crowd.hairScatterWeight, 0.0);

    // Auto mode adapts cleanly under simulated slow GPU frames (28ms / 35 FPS)
    gov.setMode('auto');
    for (let i = 0; i < 40; i++) gov.recordFrame(0.028, 1.4);
    const stressed = gov.getMetrics();
    assert.ok(stressed.autoScale < 0.92, `Auto governor should scale down under heavy frame time (got ${stressed.autoScale})`);
  });
});

describe('MetaHumanActingDirector (Real-Time Subtext, <180ms Micro-Leaks, Gaze & Pupil Dilation)', () => {
  it('smooths VAD momentum, masks subtext emotions, fires <180ms micro-leaks, and dilates pupils', () => {
    const dir = new MetaHumanActingDirector();
    dir.setTarget({
      surfaceEmotion: 'warm_empathy',
      subtextEmotion: 'angry_intense',
      suppression: 0.85,
      gazeBehavior: 'conversational',
      asymmetryBias: 0.12,
    });

    // Step initial warm polite mask
    let f = dir.step(1 / 60);
    for (let i = 0; i < 45; i++) f = dir.step(1 / 60);
    assert.equal(f.subtextEmotion, 'angry_intense');
    assert.ok(f.arkit.mouthPressLeft > 0.15, 'Suppressed negative subtext behind smile adds subtle lip press tension');

    // Trigger involuntary <180ms micro-expression flash
    dir.triggerMicroExpression('angry_intense', 0.16, 0.92);
    const peakFlash = dir.step(0.055); // near attack peak (~55ms)
    assert.equal(peakFlash.microLeakActive, true);
    assert.equal(peakFlash.microLeakEmotion, 'angry_intense');
    assert.ok((peakFlash.arkit.browDownLeft ?? 0) > 0.35, 'Micro-expression flash must spike upper-face brow corrugators');
    assert.ok((peakFlash.arkit.noseSneerLeft ?? 0) > 0.18, 'Micro-expression flash must spike nostril sneer');

    // Confirm flash decays swiftly past 200ms
    let afterFlash = peakFlash;
    for (let i = 0; i < 12; i++) afterFlash = dir.step(0.02);
    assert.equal(afterFlash.microLeakActive, false, 'Micro-expression must re-suppress cleanly within ~200ms');

    // Verify autonomic pupillary dilation contrast: calm neutral vs wide-eyed surprised awe
    dir.setTarget({ surfaceEmotion: 'neutral', subtextEmotion: null, suppression: 0 });
    let calmFrame = dir.step(0.1);
    for (let i = 0; i < 30; i++) calmFrame = dir.step(0.1);

    dir.setTarget({ surfaceEmotion: 'surprised_awe', subtextEmotion: null, suppression: 0 });
    let aweFrame = dir.step(0.1);
    for (let i = 0; i < 30; i++) aweFrame = dir.step(0.1);

    assert.ok(
      aweFrame.pupilScale > calmFrame.pupilScale + 0.16,
      `Awe/high-arousal must visibly dilate pupils (${aweFrame.pupilScale} vs calm ${calmFrame.pupilScale})`,
    );
    assert.ok(aweFrame.pupilScale <= 1.38 && calmFrame.pupilScale >= 0.74);

    // Verify all 6 dramatic acting scenes and 5 gaze behaviors produce finite clamped ARKit outputs
    assert.equal(DRAMATIC_ACTING_SCENES.length, 6);
    assert.equal(GAZE_BEHAVIORS.length, 5);
    for (const sc of DRAMATIC_ACTING_SCENES) {
      dir.startScene(sc.id);
      for (let t = 0; t < 20; t++) {
        const sf = dir.step(0.25, { voiceEnergy: t % 3 === 0 ? 0.65 : 0.1 });
        assert.equal(sf.activeSceneId, sc.id);
        for (const [ch, val] of Object.entries(sf.arkit)) {
          assert.ok(Number.isFinite(val) && val >= 0 && val <= 1, `Channel ${ch} out of [0,1] in ${sc.id}: ${val}`);
        }
      }
    }
  });
});

describe('Pillar 1: Dynamic Expression Wrinkles & Projected Mouth Expression Neutralizer', () => {
  it('computes 6-zone dynamic wrinkles scaled by age & quality tier and neutralizes baked smile teeth', () => {
    const young = computeDynamicWrinkleWeights(
      { browInnerUp: 0.85, browDownLeft: 0.7, browDownRight: 0.7, cheekSquintLeft: 0.6, mouthSmileLeft: 0.8 },
      { age: 25, qualityWeight: 1.0 },
    );
    const elder = computeDynamicWrinkleWeights({}, { age: 72, qualityWeight: 1.0 });
    const crowd = computeDynamicWrinkleWeights({ browInnerUp: 1.0, mouthSmileLeft: 1.0 }, { age: 40, qualityWeight: 0.0 });
    assert.ok(young[0] > 0.45, 'Brow raise drives forehead wrinkles');
    assert.ok(young[1] > 0.60, 'Brow down drives glabella frown folds');
    assert.ok(young[2] > 0.35 && young[4] > 0.45, 'Smile/squint drive crow feet & nasolabial folds');
    assert.ok(elder[0] > 0.15 && elder[4] > 0.20, 'Mature age baseline adds natural resting creases');
    assert.deepEqual(crowd, [0, 0, 0, 0, 0, 0], 'Distant crowd zeroes wrinkle cost cleanly');

    const mockMat = { userData: { wrinkle: { value: [0, 0, 0, 0, 0, 0] } }, clearcoat: 0, clearcoatRoughness: 0.5 } as unknown as THREE.MeshPhysicalMaterial;
    applyFacialMicroDetail(mockMat, { browInnerUp: 0.9 }, { qualityWeight: 1.0, cutsceneOpticsWeight: 1.0, moisture: 0.4 });
    assert.ok((mockMat.userData.wrinkle.value as number[])[0] > 0.5);
    assert.ok(mockMat.clearcoat > 0.15, 'Cutscene optics boosts dermal moisture clearcoat');

    // Synthetic 64x64 face patch with a bright white baked teeth strip inside mouth box
    const W = 64, H = 64;
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = 178; buf[i * 4 + 1] = 132; buf[i * 4 + 2] = 110; buf[i * 4 + 3] = 255;
    }
    // Draw reddish lip rim + bright white baked teeth center
    for (let y = 26; y <= 38; y++) {
      for (let x = 18; x <= 46; x++) {
        const o = (y * W + x) * 4;
        const isTeeth = y >= 30 && y <= 34 && x >= 24 && x <= 40;
        buf[o] = isTeeth ? 245 : 168;
        buf[o + 1] = isTeeth ? 244 : 102;
        buf[o + 2] = isTeeth ? 242 : 98;
      }
    }
    const res = neutralizeProjectedMouthSmile(buf, W, H, { x0: 18, y0: 26, x1: 46, y1: 38 }, [178, 132, 110], 0.85);
    assert.ok(res.detectedTeethPixels >= 40, 'Must detect baked white smile teeth');
    assert.ok(res.modifiedPixels >= 40, 'Must harmonize baked white teeth pixels into natural lip tones');
    const centerO = (32 * W + 32) * 4;
    assert.ok(buf[centerO] < 195, `Baked bright teeth pixel should soften to closed-lip tone (got R=${buf[centerO]})`);

    // Closed neutral mouth without white teeth must stay untouched
    const closedBuf = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      closedBuf[i * 4] = 172; closedBuf[i * 4 + 1] = 112; closedBuf[i * 4 + 2] = 104; closedBuf[i * 4 + 3] = 255;
    }
    const closedRes = neutralizeProjectedMouthSmile(closedBuf, W, H, { x0: 18, y0: 26, x1: 46, y1: 38 }, [178, 132, 110], 0.85);
    assert.equal(closedRes.modifiedPixels, 0, 'Closed neutral lips must remain completely untouched');
  });
});

describe('Pillar 2 & 5: GameCharacterDirector (Apex & Era Clash) + Multi-NPC Stress Benchmark', () => {
  it('orchestrates Apex broadcast Cutscene Ultra, Era Clash 12-NPC crowd LODs, WebGPU optics sync & 1/10/25/40 benchmark', () => {
    const apex = createApexBroadcastDirector();
    apex.onBroadcastClipStart('hero-b');
    const webgpuUniforms = { skinLightAmount: { value: 0 }, eyeOpticsAmount: { value: 0 }, hairLightAmount: { value: 0 } };
    const aSum = apex.director.stepAll(1 / 60, [0, 1.6, 1.4], { webgpuUniforms });
    assert.equal(aSum.mode, 'cutscene');
    assert.equal(aSum.cutsceneHeroId, 'rhea');
    assert.equal(webgpuUniforms.skinLightAmount.value, 1.0);
    assert.equal(webgpuUniforms.eyeOpticsAmount.value, 1.0);
    assert.equal(webgpuUniforms.hairLightAmount.value, 1.0);
    assert.ok(apex.rhea.lastActing && apex.rhea.lastActing.preBreathAmount > 0, 'Broadcast clip cue triggers pre-phonation breath');
    apex.director.dispose();

    const era = createEraClashCombatDirector(12);
    const eSum = era.director.stepAll(1 / 60, [0, 1.6, 3.0], { webgpuUniforms });
    assert.equal(eSum.totalCharacters, 13);
    assert.equal(eSum.mode, 'in_game');
    assert.ok(eSum.physicsLodCounts.reduced + eSum.physicsLodCounts.frozen > 0, 'Distant battle NPCs must shed physics LOD');
    era.director.enterCutscene('hero-fighter');
    const cSum = era.director.stepAll(1 / 60, [0, 1.6, 2.0], { webgpuUniforms });
    assert.equal(cSum.cutsceneHeroId, 'hero-fighter');
    assert.equal(cSum.lodCounts.cutscene_ultra, 1, 'Only promoted cutscene hero runs Cutscene Ultra while background NPCs stay throttled');
    era.director.exitCutscene();
    assert.equal(era.director.governor.getMode(), 'in_game');
    era.director.dispose();

    const bench = runMultiCharacterBenchmark({ counts: [10, 25, 40], framesPerScenario: 10 });
    assert.equal(bench.rows.length, 4);
    for (const row of bench.rows) {
      assert.ok(Number.isFinite(row.avgFrameCpuMs) && row.avgFrameCpuMs < 16.0, `Row ${row.characterCount} must fit 60 FPS frame budget (got ${row.avgFrameCpuMs}ms)`);
    }
  });
});

describe('Pillar 3 & 4: Full-Body Emotional Posture/Hands & Real-Time Audio Formant Acting', () => {
  it('applies emotional posture and expressive hand poses on a skeleton and drives formant + sticky mouthClose lip sync', () => {
    const root = new THREE.Group();
    const boneNames = [
      'hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
      'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
      'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
      'leftThumbProximal', 'rightThumbProximal',
      'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
      'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
      'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
      'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
      'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
      'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
      'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
    ];
    for (const n of boneNames) {
      const b = new THREE.Bone();
      b.name = n;
      root.add(b);
    }
    const poser = new ContractPoser(root);
    const styles: EmotionalGestureStyle[] = ['calm_poised', 'open_expansive', 'emphatic_drive', 'guarded_inward', 'playful_rhythmic', 'sharp_command'];
    for (const st of styles) {
      poser.begin();
      poser.applyEmotionalPosture({
        gestureStyle: st, valence: st === 'guarded_inward' ? -0.6 : 0.6, arousal: 0.7, dominance: st === 'sharp_command' ? 0.9 : 0.4,
        shoulderTension: 0.6, leanForwardRad: 0.05, gestureIntensity: 0.85, breathDepth: 0.6, preBreathAmount: 0.4,
      }, 1.2, 1.0);
      poser.expressiveHandPose(st, 0.9, 1.2);
      const chest = root.getObjectByName('chest')!;
      assert.ok(Number.isFinite(chest.quaternion.x) && Number.isFinite(chest.quaternion.w));
    }

    // Real-time 4-band formant & bilabial closure acting test
    const audioEng = new RealtimeAudioActingEngine();
    const director = new MetaHumanActingDirector();
    // Simulate 0.5s silence then strong vowel onset
    audioEng.fromFormants({ level: 0, open: 0, round: 0, spread: 0, fric: 0 }, 0.5, director);
    const onset = audioEng.fromFormants({ level: 0.72, open: 0.85, round: 0.2, spread: 0.35, fric: 0.15 }, 0.03, director);
    assert.equal(onset.triggeredPreBreath, true, 'Fresh phrase onset after >= 0.4s silence must trigger pre-phonation breath');
    assert.ok((onset.arkit.jawOpen ?? 0) > 0.25, 'Strong F1 open vowel must open jaw');

    // Simulate sharp bilabial closure dip (high round energy vs low open on rapid transition)
    const bilab = audioEng.fromFormants({ level: 0.14, open: 0.06, round: 0.62, spread: 0.05, fric: 0.02 }, 0.03, director);
    assert.ok(bilab.bilabialClosure > 0.35, `Bilabial dip must trigger sticky lip closure (got ${bilab.bilabialClosure})`);
    assert.ok((bilab.arkit.mouthClose ?? 0) > 0.25, 'Bilabial dip must drive mouthClose for FaceMuscles');

    // Frequency-bin path (Web Audio AnalyserNode parity)
    const bins = new Uint8Array(256);
    for (let i = 6; i < 16; i++) bins[i] = 220; // F1 vowel peak around 600–1100 Hz
    const binFrame = audioEng.processFrequencyBins(bins, 48000, 1 / 60, director);
    assert.ok(binFrame.voiceEnergy > 0.15 && (binFrame.arkit.jawOpen ?? 0) > 0.1);
  });
});
