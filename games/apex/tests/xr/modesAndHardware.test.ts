import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Vector3 } from 'three';

import {
  classifyXrHardware,
  parseChipOverride,
} from '../../../../playkit/xr/hardware';
import {
  XrPerformanceTuner,
  computeFlatPixelRatio,
} from '../../../../playkit/xr/tuner';
import {
  detectHeadsetExperience,
  parseViewModeQuery,
} from '../../../../playkit/xr/detect';
import {
  MAX_SAFE_STEREO_IPD_M,
  computeOffAxisStereoCameras,
} from '../../../../playkit/xr/viewModes';

// ── Qualcomm XR & regular chip classification ─────────────────────────────────

test('classifyXrHardware detects Qualcomm XR2+ Gen 2, XR2 Gen 2, XR2 Gen 1, and AR Lite with TBDR budgets', () => {
  const xr2p = classifyXrHardware({
    gpuRenderer: 'Adreno (TM) 740',
    socModel: 'SXR2250',
    hasXrVr: true,
    hasXrAr: true,
    isMobileFormFactor: true,
  });
  assert.equal(xr2p.chipClass, 'qualcomm-xr2p-gen2');
  assert.equal(xr2p.isQualcommXr, true);
  assert.equal(xr2p.isTbdr, true);
  assert.equal(xr2p.tbdr.preferredTextureFormat, 'astc');
  assert.equal(xr2p.tbdr.inlineOutputTransform, true);
  assert.equal(xr2p.tbdr.msaaSamples, 4);

  const xr2g2 = classifyXrHardware({
    gpuRenderer: 'Qualcomm Adreno (TM) 740',
    hasXrVr: true,
    hasXrAr: true,
    isMobileFormFactor: true,
  });
  assert.equal(xr2g2.chipClass, 'qualcomm-xr2-gen2');
  assert.equal(xr2g2.isQualcommXr, true);
  assert.equal(xr2g2.isStandaloneHeadset, true);
  assert.equal(xr2g2.budget.xrTargetHz, 72);
  assert.equal(xr2g2.budget.maxDrawCalls, 200);
  assert.equal(xr2g2.budget.maxTriangles, 750_000);
  assert.equal(xr2g2.cinema.cube360FacesPerFrame, 2);

  const xr2g1 = classifyXrHardware({
    gpuRenderer: 'Adreno (TM) 650',
    hasXrVr: true,
    isMobileFormFactor: true,
  });
  assert.equal(xr2g1.chipClass, 'qualcomm-xr2-gen1');
  assert.equal(xr2g1.budget.defaultRenderScale, 0.9);
  assert.equal(xr2g1.budget.maxDrawCalls, 140);

  const arLite = classifyXrHardware({
    socModel: 'AR2 Gen 1',
    hasXrAr: true,
    isMobileFormFactor: true,
  });
  assert.equal(arLite.chipClass, 'qualcomm-ar-xr-lite');
  assert.equal(arLite.tbdr.msaaSamples, 2);
});

test('classifyXrHardware detects regular Qualcomm Snapdragon chips and cross-vendor silicon', () => {
  const s8Elite = classifyXrHardware({
    gpuRenderer: 'Adreno (TM) 830',
    isMobileFormFactor: true,
  });
  assert.equal(s8Elite.chipClass, 'qualcomm-adreno-8xx');
  assert.equal(s8Elite.isQualcomm, true);
  assert.equal(s8Elite.isQualcommXr, false);
  assert.equal(s8Elite.tbdr.preferredTextureFormat, 'astc');

  const s8Gen3 = classifyXrHardware({
    gpuRenderer: 'Adreno (TM) 750',
    isMobileFormFactor: true,
  });
  assert.equal(s8Gen3.chipClass, 'qualcomm-adreno-7xx');
  assert.equal(s8Gen3.isTbdr, true);

  const sSnapX = classifyXrHardware({
    gpuRenderer: 'Qualcomm Adreno X1-85 GPU',
    isMobileFormFactor: false,
  });
  assert.equal(sSnapX.chipClass, 'qualcomm-adreno-x');
  assert.equal(sSnapX.tbdr.preferredTextureFormat, 'astc');

  const mali = classifyXrHardware({
    gpuRenderer: 'ARM Immortalis-G720 MC12',
    hasXrVr: true,
    isMobileFormFactor: true,
  });
  assert.equal(mali.chipClass, 'arm-mali-immortalis');
  assert.equal(mali.isTbdr, true);
  assert.equal(mali.isStandaloneHeadset, true);

  const dgpu = classifyXrHardware({
    gpuRenderer: 'NVIDIA GeForce RTX 4070 Laptop GPU',
    hasWebGpu: true,
  });
  assert.equal(dgpu.chipClass, 'desktop-dgpu');
  assert.equal(dgpu.isTbdr, false);
  assert.equal(dgpu.tbdr.preferredTextureFormat, 'bc7');
  assert.equal(dgpu.cinema.cube360FacesPerFrame, 6);

  assert.equal(parseChipOverride('?xrchip=qualcomm-xr2-gen2'), 'qualcomm-xr2-gen2');
  assert.equal(parseChipOverride('?xrchip=invalid'), null);
});

// ── Dynamic frame governor & regular-chip pixel budget ───────────────────────

test('XrPerformanceTuner escalates foveation, cinema scale, draw distance, and next-session scale cleanly', () => {
  const profile = classifyXrHardware({ chipOverride: 'qualcomm-xr2-gen2', hasXrVr: true });
  const tuner = new XrPerformanceTuner({
    profile,
    backend: 'webgl',
    escalateFrames: 10,
    recoverFrames: 30,
    cooldownMs: 300,
  });

  // Locked 72 Hz VSync frames (13.89 ms) must NOT falsely escalate!
  let t = 1000;
  for (let i = 0; i < 60; i++) {
    t += 40;
    tuner.step({ nowMs: t, frameMs: 1000 / 72, targetHz: 72, isPresenting: true });
  }
  assert.equal(tuner.state().level, 0, 'locked 72 Hz VSync frames must remain at level 0');

  // Push sustained 17.5 ms frames (genuinely missing 13.89 ms @ 72 Hz budget) -> escalate 0 -> 1 -> 2 -> 3
  for (let i = 0; i < 80; i++) {
    t += 40;
    tuner.step({ nowMs: t, frameMs: 17.5, targetHz: 72, isPresenting: true });
  }
  const stressed = tuner.state();
  assert.equal(stressed.level, 3);
  assert.equal(stressed.foveation, 1.0);
  assert.equal(stressed.cinemaScale, 0.8);
  assert.equal(stressed.drawDistanceScale, 0.75);
  assert.equal(stressed.recommendedNextSessionScale, 0.8);
  assert.ok(stressed.history.length >= 3, 'all escalations must be explicitly recorded');

  // Sustained steady 72 Hz VSync frames (13.89 ms) -> should recover back down to 0
  for (let i = 0; i < 200; i++) {
    t += 40;
    tuner.step({ nowMs: t, frameMs: 13.89, targetHz: 72, isPresenting: true });
  }
  const recovered = tuner.state();
  assert.equal(recovered.level, 0);
  assert.equal(recovered.cinemaScale, 1.0);
  assert.equal(recovered.recommendedNextSessionScale, 1.0);
});

test('computeFlatPixelRatio caps fill-rate on 3x Qualcomm mobile screens', () => {
  const s7 = classifyXrHardware({ chipOverride: 'qualcomm-adreno-7xx' });
  const dpr = computeFlatPixelRatio(900, 1950, 3.0, s7, 0);
  // 900*1950 = 1.755M CSS px; maxFlatRenderPixels = 1.658M => dpr must stay <= ~1.0
  assert.ok(dpr <= 1.05 && dpr >= 0.65, `expected budgeted mobile DPR, got ${dpr}`);
});

// ── Headset auto-detection & 4 viewing modes ─────────────────────────────────

test('detectHeadsetExperience auto-detects headset and exposes Immersive, 180°, 360°, 2D+3D Depth, and Regular', async () => {
  const hw = classifyXrHardware({ chipOverride: 'qualcomm-xr2-gen2', hasXrVr: true, hasXrAr: true });
  const detected6DoF = await detectHeadsetExperience({
    supportsNative6DoF: true,
    hardware: hw,
    supportEnv: {
      xr: { isSessionSupported: async () => true },
      hasGpuBinding: true,
      hasXrHand: true,
    },
    search: '',
  });
  assert.equal(detected6DoF.isHeadsetCapable, true);
  assert.equal(detected6DoF.isStandaloneHeadset, true);
  assert.equal(detected6DoF.recommendedMode, 'immersive');
  assert.deepEqual(
    detected6DoF.availableModes.filter((m) => m.available).map((m) => m.id),
    ['immersive', 'cinema-180', 'cinema-360', 'stereo-2d', 'regular'],
  );

  // For a flat/2D Playkit game on a headset, recommend 2D + 3D Depth (3D movie)
  const detected2DGame = await detectHeadsetExperience({
    supportsNative6DoF: false,
    hardware: hw,
    supportEnv: {
      xr: { isSessionSupported: async (m) => m === 'immersive-vr' },
      hasGpuBinding: false,
      hasXrHand: true,
    },
    search: '',
  });
  assert.equal(detected2DGame.recommendedMode, 'stereo-2d');
  assert.equal(
    detected2DGame.availableModes.find((m) => m.id === 'immersive')?.available,
    false,
  );
  assert.equal(
    detected2DGame.availableModes.find((m) => m.id === 'stereo-2d')?.available,
    true,
  );

  // Regular desktop browser without headset -> only Regular is available
  const detectedFlat = await detectHeadsetExperience({
    supportsNative6DoF: true,
    hardware: classifyXrHardware({ chipOverride: 'desktop-dgpu' }),
    supportEnv: { xr: null, hasGpuBinding: false, hasXrHand: false },
    search: '',
  });
  assert.equal(detectedFlat.isHeadsetCapable, false);
  assert.equal(detectedFlat.recommendedMode, 'regular');
  assert.deepEqual(
    detectedFlat.availableModes.filter((m) => m.available).map((m) => m.id),
    ['regular'],
  );

  assert.equal(parseViewModeQuery('?xrmode=180'), 'cinema-180');
  assert.equal(parseViewModeQuery('?xrmode=360'), 'cinema-360');
  assert.equal(parseViewModeQuery('?xrmode=3d-movie'), 'stereo-2d');
  assert.equal(parseViewModeQuery('?xrmode=immersive'), 'immersive');
  assert.equal(parseViewModeQuery('?xrmode=regular'), 'regular');
});

// ── Off-axis 3D-movie stereoscopic frustum math ──────────────────────────────

test('computeOffAxisStereoCameras gives exact zero parallax at screen plane, uncrossed behind, crossed pop-out in front', () => {
  const origin = new Vector3(0, 1.6, 0);
  const worldMat = new Matrix4().makeTranslation(origin.x, origin.y, origin.z);
  const convDist = 4.5;

  const { left, right, eyeSeparationM } = computeOffAxisStereoCameras({
    position: origin,
    matrixWorld: worldMat,
    fovDeg: 60,
    aspect: 16 / 9,
    near: 0.1,
    far: 200,
    depthStrength: 0.8,
    convergenceDistanceM: convDist,
    maxEyeSeparationM: 0.2, // must clamp to MAX_SAFE_STEREO_IPD_M
  });

  assert.ok(
    eyeSeparationM <= MAX_SAFE_STEREO_IPD_M + 1e-9,
    `IPD must stay capped at comfort ceiling (${eyeSeparationM})`,
  );

  const projectX = (cam: typeof left, worldPt: Vector3): number => {
    const p = worldPt.clone().project(cam);
    return p.x;
  };

  // 1. Point directly ON the screen convergence plane -> exact zero parallax in both eyes!
  const onScreen = new Vector3(0, 1.6, -convDist);
  const onL = projectX(left, onScreen);
  const onR = projectX(right, onScreen);
  assert.ok(Math.abs(onL) < 1e-5, `expected left NDC x ~= 0 on screen, got ${onL}`);
  assert.ok(Math.abs(onR) < 1e-5, `expected right NDC x ~= 0 on screen, got ${onR}`);

  // 2. Point FARTHER than screen (background) -> uncrossed positive parallax (leftX < rightX)
  const behindScreen = new Vector3(0, 1.6, -12.0);
  const farL = projectX(left, behindScreen);
  const farR = projectX(right, behindScreen);
  assert.ok(farL < 0 && farR > 0 && farL < farR, `expected uncrossed parallax behind screen, got L=${farL}, R=${farR}`);

  // 3. Point CLOSER than screen (foreground 3D pop-out) -> crossed negative parallax (leftX > rightX)
  const inFront = new Vector3(0, 1.6, -2.0);
  const nearL = projectX(left, inFront);
  const nearR = projectX(right, inFront);
  assert.ok(nearL > 0 && nearR < 0 && nearL > nearR, `expected crossed pop-out parallax in front of screen, got L=${nearL}, R=${nearR}`);
});
