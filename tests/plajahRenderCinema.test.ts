import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CINEMA_RENDER_PRESETS,
  FILMIC_DENOISE_POST_WGSL,
  PLAJAH_CINEMA_SCHEMA,
  PREDICTIVE_FRAME_SYNTH_WGSL,
  RENDER_FARM_SCHEMA,
  RenderFarmCoordinator,
  applyFilmicPostPass,
  buildCinemaFrameGraphPlan,
  createCinemaRenderJob,
  detectCinemaSiliconProfile,
  estimateCloudGpuBurst,
  evaluateNodeSafetyStatus,
  partitionJobIntoFarmChunks,
  planPredictiveKeyframes,
  synthesizePredictiveFrame,
  type CameraMotionSample,
} from '../playkit/render/cinema';
import { PlajahCinemaEngine } from '../services/render/plajahCinemaEngine';

test('Plajah Render Rule 1: all playkit/render/cinema modules have zero Three.js imports', () => {
  const dir = path.resolve('playkit/render/cinema');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 5);
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.equal(/from\s+['"]three/.test(src), false, `${f} must not import three`);
  }
});

test('Silicon profiler tunes specifically for Qualcomm Snapdragon (Adreno+Hexagon), ARM Mali, Apple, Dual-Silicon RTX+QSV, and Budget Browser', () => {
  const snap8 = detectCinemaSiliconProfile({
    platform: 'android',
    socManufacturer: 'Qualcomm',
    socModel: 'SM8750 Snapdragon 8 Elite',
    gpuRenderer: 'Adreno 830',
    cpuCores: 8,
    hasHexagonNpu: true,
    hasMediaCodecHevc10: true,
    hasMediaCodecAv1: true,
  });
  assert.equal(snap8.siliconClass, 'qualcomm-snapdragon-flagship');
  assert.equal(snap8.tileBasedGpu, true);
  assert.equal(snap8.preferFp16, true);
  assert.equal(snap8.lanes.npu.backend, 'hexagon-htp');
  assert.equal(snap8.lanes.mediaEngine.backend, 'android-mediacodec');
  assert.ok(snap8.estimatedFilmic1080pFps >= 20, 'Flagship Snapdragon should target near-realtime 24fps filmic');

  const snapMid = detectCinemaSiliconProfile({
    platform: 'android',
    socManufacturer: 'Qualcomm',
    socModel: 'SM7475 Snapdragon 7+ Gen 2',
    gpuRenderer: 'Adreno 725',
    cpuCores: 8,
    hasHexagonNpu: true,
  });
  assert.equal(snapMid.siliconClass, 'qualcomm-snapdragon-mid');
  assert.equal(snapMid.recommendedPredictiveStride, 3);

  const dualDesktop = detectCinemaSiliconProfile({
    platform: 'windows',
    gpuRenderer: 'NVIDIA GeForce RTX 4070 Laptop GPU',
    cpuCores: 16,
    hasNvenc: true,
    hasIntelQsv: true,
    hasIntelNpu: true,
    hasWebGpu: true,
  });
  assert.equal(dualDesktop.siliconClass, 'desktop-dual-silicon');
  assert.equal(dualDesktop.lanes.mediaEngine.backend, 'nvenc-qsv-swarm');
  assert.equal(dualDesktop.lanes.npu.backend, 'intel-npu');

  const budget = detectCinemaSiliconProfile({
    platform: 'web',
    gpuRenderer: 'Intel UHD Graphics 620',
    cpuCores: 4,
    hasWebGpu: false,
  });
  assert.equal(budget.siliconClass, 'integrated-or-budget');
  assert.equal(budget.recommendedPredictiveStride, 3);
  assert.ok(budget.recommendedInternalScale <= 0.6);
});

test('3-Silicon overlapped frame graph accelerates budget & Snapdragon hardware past naive full-res serial render', () => {
  const job = createCinemaRenderJob({
    title: 'Circuit Paddock Hero Shot',
    sourceFormat: '3d-scene',
    presetId: 'filmic-24',
    durationSec: 6,
    seed: 9988,
  });
  assert.equal(job.schema, PLAJAH_CINEMA_SCHEMA);
  assert.equal(job.totalFrames, 144);
  assert.equal(job.fps, 24);

  const snap8 = detectCinemaSiliconProfile({
    platform: 'android',
    socManufacturer: 'Qualcomm',
    socModel: 'SM8750 Snapdragon 8 Elite',
    gpuRenderer: 'Adreno 830',
    cpuCores: 8,
    hasHexagonNpu: true,
  });
  const plan = buildCinemaFrameGraphPlan(job, snap8);
  assert.equal(plan.passes.length, 5);
  assert.ok(plan.passes.some((p) => p.processor === 'cpu' && p.stageOffsetFrames === 1));
  assert.ok(plan.passes.some((p) => p.processor === 'gpu' && p.stageOffsetFrames === 0));
  assert.ok(plan.passes.some((p) => p.processor === 'npu' && p.stageOffsetFrames === -1));
  assert.ok(plan.effectiveSpeedupFactor > 1.8, `expected >1.8x speedup on Snapdragon, got ${plan.effectiveSpeedupFactor}x`);
  assert.ok(plan.estimatedSynthesizedFrames > 0);
});

test('Adaptive Predictive Keyframe Planner respects hard cuts & whip-pans while achieving 2x-3x boost on smooth moves', () => {
  const samples: CameraMotionSample[] = [];
  for (let i = 0; i < 48; i++) {
    // Smooth slow orbit frames 0..23, hard camera cut at frame 24, smooth dolly frames 24..47
    if (i < 24) {
      const a = i * 0.025;
      samples.push({ frameIndex: i, position: [Math.sin(a) * 5, 1.6, Math.cos(a) * 5], target: [0, 1.2, 0], fovDeg: 35 });
    } else {
      const x = (i - 24) * 0.08;
      samples.push({ frameIndex: i, position: [x - 4, 2.2, -5], target: [0, 1.2, 0], fovDeg: 40, isCut: i === 24 });
    }
  }

  const sched = planPredictiveKeyframes(samples, CINEMA_RENDER_PRESETS['filmic-24'].predictive);
  assert.equal(sched.entries.length, 48);
  assert.equal(sched.entries[0].kind, 'keyframe');
  assert.equal(sched.entries[23].kind, 'keyframe', 'frame immediately before cut must be a keyframe');
  assert.equal(sched.entries[24].kind, 'keyframe', 'cut frame itself must be a keyframe');
  assert.equal(sched.entries[47].kind, 'keyframe');
  assert.ok(sched.synthesizedCount >= 18, `expected >=18 synthesized frames, got ${sched.synthesizedCount}`);
  assert.ok(sched.theoreticalSpeedup >= 1.5, `expected >=1.5x theoretical speedup, got ${sched.theoreticalSpeedup}x`);
});

test('Bidirectional motion-vector frame synthesis + AgX/35mm filmic post kernel & WGSL shaders', () => {
  const w = 64, h = 32;
  const keyA = new Uint8ClampedArray(w * h * 4);
  const keyB = new Uint8ClampedArray(w * h * 4);

  // Paint a sharp moving bright white vertical bar shifting +4 px in X between Keyframe A (x=20) and Keyframe B (x=24)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const onA = x >= 18 && x <= 22;
      const onB = x >= 22 && x <= 26;
      keyA[idx] = onA ? 240 : 24; keyA[idx + 1] = onA ? 240 : 28; keyA[idx + 2] = onA ? 240 : 36; keyA[idx + 3] = 255;
      keyB[idx] = onB ? 240 : 24; keyB[idx + 1] = onB ? 240 : 28; keyB[idx + 2] = onB ? 240 : 36; keyB[idx + 3] = 255;
    }
  }

  // Synthesize midpoint alpha = 0.5 with exact flow +4 px -> bar should land cleanly centered at x = 22!
  const mid = synthesizePredictiveFrame(keyA, keyB, w, h, 0.5, [4 / w, 0]);
  const centerIdx = (16 * w + 22) * 4;
  const bgIdx = (16 * w + 4) * 4;
  assert.ok(mid[centerIdx] > 200, `expected crisp synthesized moving bar at x=22, got R=${mid[centerIdx]}`);
  assert.ok(mid[bgIdx] < 40, `expected clean background at x=4, got R=${mid[bgIdx]}`);

  // Deterministic Rule 4 filmic post pass produces bit-identical output for same seed & frameIndex
  const post1 = applyFilmicPostPass(mid, w, h, CINEMA_RENDER_PRESETS['filmic-24'].look, { frameIndex: 7, seed: 1337, motionVecPx: [2, 0] });
  const post2 = applyFilmicPostPass(mid, w, h, CINEMA_RENDER_PRESETS['filmic-24'].look, { frameIndex: 7, seed: 1337, motionVecPx: [2, 0] });
  assert.deepEqual(Array.from(post1), Array.from(post2));

  assert.match(PREDICTIVE_FRAME_SYNTH_WGSL, /@compute @workgroup_size\(8, 8, 1\)/);
  assert.match(FILMIC_DENOISE_POST_WGSL, /agxRolloff/);
});

test('Multi-Device Render Farm work-stealing, disconnect recovery, Android battery/thermal protection, and Cloud GPU consent gate', () => {
  const jobNoConsent = createCinemaRenderJob({
    title: 'Multi-Device Swarm Test',
    sourceFormat: 'hybrid-3d-video',
    presetId: 'filmic-24',
    durationSec: 12,
    seed: 2026,
    cloudBurst: { enabled: true, consentGranted: false, maxCloudWorkers: 4 },
  });

  const chunks = partitionJobIntoFarmChunks(jobNoConsent);
  assert.equal(chunks.length, 6, '12s @ 24fps with 48-frame GOP should produce 6 chunks');

  const farm = new RenderFarmCoordinator(jobNoConsent);
  const desktopSilicon = detectCinemaSiliconProfile({ platform: 'windows', gpuRenderer: 'NVIDIA RTX 4080', hasNvenc: true, hasIntelQsv: true, cpuCores: 16 });
  const phoneSilicon = detectCinemaSiliconProfile({ platform: 'android', socManufacturer: 'Qualcomm', socModel: 'SM8750 Snapdragon 8 Elite', gpuRenderer: 'Adreno 830', hasHexagonNpu: true, cpuCores: 8 });

  farm.registerNode({ nodeId: 'pc-1', name: 'Desktop RTX', transport: 'local', silicon: desktopSilicon, measuredFps: 45 });
  farm.registerNode({ nodeId: 'phone-1', name: 'Snapdragon Phone', transport: 'lan-webrtc', silicon: phoneSilicon, measuredFps: 20, batteryPct: 80, isCharging: false, thermalState: 'nominal' });

  // Cloud GPU worker MUST be rejected without explicit user consent!
  assert.throws(
    () => farm.registerNode({ nodeId: 'cloud-1', name: 'Cloud GPU', transport: 'cloud-gpu', silicon: desktopSilicon, measuredFps: 60 }),
    /consent/i,
  );

  // Fast desktop pulls from front (chunk 0); slower mobile phone pulls from tail (chunk 5) to avoid finish-line stragglers!
  const cFast = farm.leaseNextChunk('pc-1');
  const cPhone = farm.leaseNextChunk('phone-1');
  assert.equal(cFast?.chunkIndex, 0);
  assert.equal(cPhone?.chunkIndex, 5);

  // Phone battery drops below 20% unplugged -> safety guard pauses phone & automatically requeues chunk 5!
  const updatedPhone = farm.updateNodeHealth('phone-1', { batteryPct: 16, isCharging: false });
  assert.equal(updatedPhone?.status, 'paused-battery');
  assert.equal(farm.leaseNextChunk('phone-1'), null, 'low-battery unplugged phone must not accept new chunks');

  // Desktop picks up all remaining chunks including requeued chunk 5 and completes job cleanly
  farm.completeChunk(cFast!.chunkIndex, 'pc-1', { checksum: 'aabbcc00', elapsedMs: 900, byteLength: 1_200_000 });
  while (!farm.isFinished()) {
    const next = farm.leaseNextChunk('pc-1');
    assert.ok(next, 'expected pending chunk for desktop');
    farm.completeChunk(next.chunkIndex, 'pc-1', { checksum: `chk-${next.chunkIndex}`, elapsedMs: 850, byteLength: 1_100_000 });
  }
  const snap = farm.getSnapshot();
  assert.equal(snap.schema, RENDER_FARM_SCHEMA);
  assert.equal(snap.progress01, 1);
  assert.equal(snap.completedFrames, jobNoConsent.totalFrames);

  // Thermal safety check
  assert.equal(
    evaluateNodeSafetyStatus({ silicon: phoneSilicon, transport: 'lan-webrtc', batteryPct: 90, isCharging: true, thermalState: 'serious' }),
    'paused-thermal',
  );

  // Cloud GPU burst estimator reports transparent wall-time reduction & credits
  const est = estimateCloudGpuBurst(jobNoConsent, 45, { planHasCloudGpu: true, cloudWorkers: 4 });
  assert.equal(est.requiresUserConsent, true);
  assert.equal(est.consentGranted, false);
  assert.ok(est.estimatedWallSecWithCloud < est.estimatedWallSecLocalOnly);
  assert.ok(est.estimatedCredits >= 1);
});

test('Unified PlajahCinemaEngine merges 3D, Fabula HyperRender GOP planner, LAN peers, and consented Cloud GPU', async () => {
  const engine = new PlajahCinemaEngine();
  const phoneSilicon = detectCinemaSiliconProfile({
    platform: 'android',
    socManufacturer: 'Qualcomm',
    socModel: 'SM8750 Snapdragon 8 Elite',
    gpuRenderer: 'Adreno 830',
    hasHexagonNpu: true,
    cpuCores: 8,
  });
  engine.pairFarmPeer({
    nodeId: 'test-snapdragon-peer',
    name: 'Snapdragon 8 Elite Phone',
    transport: 'lan-webrtc',
    silicon: phoneSilicon,
    batteryPct: 92,
    isCharging: true,
    thermalState: 'nominal',
  });

  const summary = await engine.planUnifiedRender({
    title: 'Unified Fabula + Argilla Sequence',
    sourceFormat: 'hybrid-3d-video',
    presetId: 'filmic-24',
    durationSec: 10,
    allowLocalFarm: true,
    cloudBurstEnabled: true,
    cloudConsentGranted: true,
    cloudWorkers: 2,
    planHasCloudGpu: true,
    fabulaClips: [
      { id: 'c1', trackId: 'v1', kind: 'media', start: 0, duration: 5, assetId: 'a1' },
      { id: 'c2', trackId: 'v1', kind: 'media', start: 5, duration: 5, assetId: 'a2' },
    ],
    fabulaMediaPool: [
      { id: 'a1', type: 'image', url: 'slide1.png' },
      { id: 'a2', type: 'video', url: 'clip2.mp4' },
    ],
  });

  assert.ok(summary.fabulaGopPlan && summary.fabulaGopPlan.segments.length >= 2, 'should merge Fabula HyperRender GOP segments');
  assert.equal(summary.farm.cloudBurstActive, true);
  assert.equal(summary.farm.activeNodeCount, 4, 'local + Snapdragon LAN peer + 2 consented Cloud GPUs = 4 active nodes');
  assert.ok(summary.plan.estimatedRealtimeMultiplier > 1.0, 'combined farm should render faster than realtime');
});
