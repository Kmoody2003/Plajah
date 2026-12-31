import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySiliconProfile,
  detectFireOsDevice,
  detectMetaQuestDevice,
  detectPlayStationBrowser,
  detectSmartTvDevice,
} from '../playkit/platform/mobileStandard';
import { detectNpuVendor, PlaykitNpuRuntime } from '../playkit/platform/npuRuntime';
import {
  computeBackdropReprojection,
  decodeHybridLightProbe,
  encodeHybridPosePacket,
  evaluateHybridCloudEligibility,
} from '../playkit/render/hybridCloudStage';
import { WorkPace, MENU_PACE } from '../playkit/render/workPace';
import {
  NetworkAdaptiveMonitor,
  quantizeAngle,
  quantizeCoord,
  quantizeVel,
} from '../playkit/net/networkAdaptive';
import { RemoteMotion } from '../playkit/net/remoteMotion';
import { NET_PROFILES } from '../services/realtime/profiles';
import { pickTier } from '../services/gamePackages/tiers';
import { groundTierFor } from '../playkit/world/ground/recipes';

test('Amazon Fire OS & Fire TV detection and auto-scaling (Cube vs 4K Max vs Stick Lite vs Silk)', () => {
  assert.equal(detectFireOsDevice('Mozilla/5.0 (Linux; Android 11; AFTGAZL) AppleWebKit/537.36 Silk/120.0', ''), 'cube');
  assert.equal(detectFireOsDevice('Mozilla/5.0 (Linux; Android 11; AFTKRT) AppleWebKit/537.36', ''), 'stick-4k-max');
  assert.equal(detectFireOsDevice('Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36', ''), 'stick-4k');
  assert.equal(detectFireOsDevice('Mozilla/5.0 (Linux; Android 9; AFTSSS) AppleWebKit/537.36', ''), 'stick-lite');
  assert.equal(detectFireOsDevice('Mozilla/5.0 (Linux; Android 11; KFKAWI) AppleWebKit/537.36 Silk/116.0', ''), 'tablet');
  assert.equal(detectFireOsDevice('Mozilla/5.0', '?firetv=stick-4k-max'), 'stick-4k-max');
  assert.equal(detectFireOsDevice('Mozilla/5.0 (AFTGAZL)', '?firetv=0'), null);

  const cube = classifySiliconProfile({ fireOs: 'cube', hasWebGpu: false });
  assert.equal(cube.siliconClass, 'tv-fire-cube');
  assert.equal(cube.isTv, true);
  assert.equal(cube.thermal.targetFps, 60);
  assert.equal(cube.gpu.tbdrPostMode, 'direct');

  const stick = classifySiliconProfile({ fireOs: 'stick-4k', hasWebGpu: false, deviceMemoryGb: 2 });
  assert.equal(stick.siliconClass, 'tv-fire-stick');
  assert.equal(stick.thermal.targetFps, 30);
  assert.equal(stick.gpu.shadowMapSize, 0);
  assert.equal(stick.cpu.ktxWorkers, 1);
  assert.equal(stick.autoScale.executionMode, 'local-ultra-low');
  assert.equal(stick.autoScale.minPlayableFps, 24);
  assert.equal(stick.autoScale.shadowsEnabled, false);
  assert.equal(stick.autoScale.grassEnabled, false);
  assert.equal(stick.autoScale.hybridCloudEligible, true);
  assert.equal(groundTierFor(stick.siliconClass).key, 'low');
});

test('TCL, Android TV & Google TV ultra-low auto-scaling (24-30 FPS target, zero shadows/grass)', () => {
  assert.equal(detectSmartTvDevice('Mozilla/5.0 (Linux; Android 11; TCL BeyondTV6) AppleWebKit/537.36', ''), 'tcl');
  assert.equal(detectSmartTvDevice('Mozilla/5.0 (Linux; Android 12; GoogleTV Sabrina)', ''), 'google-tv');
  assert.equal(detectSmartTvDevice('Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2)', ''), 'android-tv');
  assert.equal(detectSmartTvDevice('Mozilla/5.0', '?tv=tcl'), 'tcl');
  assert.equal(detectSmartTvDevice('Mozilla/5.0 TCL', '?tv=0'), null);

  const tcl = classifySiliconProfile({ smartTv: 'tcl', gpuString: 'ARM Mali-G31 MP2', deviceMemoryGb: 2 });
  assert.equal(tcl.siliconClass, 'tv-android-ultra-low');
  assert.equal(tcl.isTv, true);
  assert.equal(tcl.perfTier, 'low');
  assert.equal(tcl.thermal.targetFps, 30);
  assert.equal(tcl.gpu.shadowMapSize, 0);
  assert.ok(tcl.gpu.maxRenderPixels <= 480_000);
  assert.equal(tcl.gpu.tbdrPostMode, 'direct');
  assert.equal(tcl.cpu.ktxWorkers, 1);
  assert.equal(tcl.cpu.assetFetchConcurrency, 2);
  assert.equal(tcl.autoScale.executionMode, 'local-ultra-low');
  assert.equal(tcl.autoScale.minPlayableFps, 24);
  assert.equal(tcl.autoScale.hybridCloudEligible, true);
});

test('PlayStation 5 / PS4 Browser & Meta Quest Horizon Browser / APK profiles', () => {
  assert.equal(detectPlayStationBrowser('Mozilla/5.0 (PlayStation; PlayStation 5/9.00) AppleWebKit/605.1.15', ''), 'ps5');
  assert.equal(detectPlayStationBrowser('Mozilla/5.0 (PlayStation 4 11.50) AppleWebKit/605.1.15', ''), 'ps4');
  assert.equal(detectPlayStationBrowser('Mozilla/5.0', '?ps=ps5'), 'ps5');
  assert.equal(detectPlayStationBrowser('PlayStation 5', '?ps=0'), null);

  const ps5 = classifySiliconProfile({ playStation: 'ps5', hasWebGpu: false });
  assert.equal(ps5.siliconClass, 'console-playstation-5');
  assert.equal(ps5.isTv, true);
  assert.equal(ps5.perfTier, 'mid');
  assert.equal(ps5.thermal.targetFps, 60);
  assert.equal(ps5.autoScale.hybridCloudEligible, false);
  assert.equal(pickTier({ isMobile: false, isTv: true, integrated: false, inDesktopApp: false, playStation: 'ps5' }).frameTargetMs, 16.7);

  const ps4 = classifySiliconProfile({ playStation: 'ps4', hasWebGpu: false });
  assert.equal(ps4.siliconClass, 'console-playstation-4');
  assert.equal(ps4.perfTier, 'low');
  assert.equal(ps4.thermal.targetFps, 30);

  assert.equal(detectMetaQuestDevice('Mozilla/5.0 (X11; Linux x86_64; Quest 3S) AppleWebKit/537.36 OculusBrowser/35.0', ''), 'quest-3s');
  assert.equal(detectMetaQuestDevice('Mozilla/5.0 (Linux; Android 12; Quest 2) OculusBrowser/32.0', ''), 'quest-2');
  assert.equal(detectMetaQuestDevice('Mozilla/5.0', '?quest=quest-3'), 'quest-3');

  const q3s = classifySiliconProfile({ quest: 'quest-3s', hasWebGpu: false });
  assert.equal(q3s.siliconClass, 'xr-quest-xr2g2');
  assert.equal(q3s.isQualcomm, true);
  assert.equal(q3s.isTbdr, true);
  assert.equal(q3s.gpu.tbdrPostMode, 'direct');
  assert.ok(q3s.memory.vramBudgetMb <= 420);
  assert.equal(q3s.gpu.hasShaderF16, true);

  const q2 = classifySiliconProfile({ quest: 'quest-2', hasWebGpu: false });
  assert.equal(q2.siliconClass, 'xr-quest-xr2g1');
  assert.equal(q2.perfTier, 'low');
  assert.ok(q2.memory.vramBudgetMb <= 280);
});

test('Cross-vendor silicon & NPU detection (MediaTek Dimensity/Helio, PowerVR, Intel AI Boost, AMD XDNA, Apple ANE, Exynos)', async () => {
  const dim9400 = classifySiliconProfile({ gpuString: 'ARM Immortalis-G925 MT6991', isMobile: true, hasWebGpu: true, deviceMemoryGb: 12 });
  assert.equal(dim9400.siliconClass, 'mobile-immortalis-mali-high');
  assert.equal(dim9400.npu.npuVendor, 'mediatek-apu');
  assert.equal(dim9400.npu.npuDetected, true);

  const powerVr = classifySiliconProfile({ gpuString: 'Imagination Technologies PowerVR Rogue GE8300', isMobile: true, hasWebGpu: false, deviceMemoryGb: 2 });
  assert.equal(powerVr.siliconClass, 'mobile-powervr-low');
  assert.equal(powerVr.autoScale.executionMode, 'local-ultra-low');
  assert.equal(powerVr.autoScale.hybridCloudEligible, true);

  const intelUltra = classifySiliconProfile({ gpuString: 'Intel(R) Arc(TM) 140V Graphics Xe2-LPG', isMobile: false, hasWebGpu: true });
  assert.equal(intelUltra.siliconClass, 'desktop-igpu');
  assert.equal(intelUltra.npu.npuVendor, 'intel-ai-boost');

  const amdApu = classifySiliconProfile({ gpuString: 'AMD Radeon 890M Graphics', isMobile: false, hasWebGpu: true });
  assert.equal(amdApu.siliconClass, 'desktop-igpu');
  assert.equal(amdApu.npu.npuVendor, 'amd-xdna');

  const amdDgpu = classifySiliconProfile({ gpuString: 'AMD Radeon RX 9070 XT', isMobile: false, hasWebGpu: true });
  assert.equal(amdDgpu.siliconClass, 'desktop-discrete');

  const appleM = classifySiliconProfile({ gpuString: 'Apple M4 Pro', isMobile: false, hasWebGpu: true });
  assert.equal(appleM.siliconClass, 'apple-silicon');
  assert.equal(appleM.npu.npuVendor, 'apple-ane');

  assert.equal(detectNpuVendor('Samsung Exynos Xclipse 940').vendor, 'samsung-exynos-npu');

  const npu = new PlaykitNpuRuntime();
  const caps = await npu.init({ socLabel: 'Intel Core Ultra Arc 140V', hasWebGpu: true });
  assert.equal(caps.npuVendor, 'intel-ai-boost');
  assert.equal(caps.npuDetected, true);
  assert.equal(caps.hexagonDetected, false);
});

test('Hybrid Cloud-World + Local-Hero eligibility strictly targets ultra-low online devices and computes bounded reprojection', () => {
  const rtx = classifySiliconProfile({ gpuString: 'NVIDIA GeForce RTX 4080', isMobile: false, hasWebGpu: true });
  const tcl = classifySiliconProfile({ smartTv: 'tcl', gpuString: 'ARM Mali-G31', deviceMemoryGb: 2 });
  const policy = {
    enabled: true,
    signalingUrl: 'https://edge.plajah.com/api/cloud-world/offer',
    streamProfile: '720p30' as const,
    billingTier: 'creator-cloud-assist-standard' as const,
    maxRttMs: 140,
  };

  // Capable desktop never wastes cloud GPU cost
  const rtxElig = evaluateHybridCloudEligibility({ profile: rtx, isOnlineSession: true, policy, rttMs: 25 });
  assert.equal(rtxElig.eligible, false);
  assert.equal(rtxElig.recommendedMode, 'local-full');

  // Ultra-low TCL TV online with policy & good RTT -> hybrid-cloud-world
  const tclOnline = evaluateHybridCloudEligibility({ profile: tcl, isOnlineSession: true, policy, rttMs: 42 });
  assert.equal(tclOnline.eligible, true);
  assert.equal(tclOnline.recommendedMode, 'hybrid-cloud-world');

  // Ultra-low TCL TV offline, high RTT, or Save-Data -> automatic local-ultra-low fallback
  assert.equal(evaluateHybridCloudEligibility({ profile: tcl, isOnlineSession: false, policy, rttMs: 42 }).recommendedMode, 'local-ultra-low');
  assert.equal(evaluateHybridCloudEligibility({ profile: tcl, isOnlineSession: true, policy, rttMs: 240 }).recommendedMode, 'local-ultra-low');
  assert.equal(evaluateHybridCloudEligibility({ profile: tcl, isOnlineSession: true, policy, rttMs: 42, saveData: true }).recommendedMode, 'local-ultra-low');

  // Reprojection warp & packet codec
  const warp = computeBackdropReprojection(0.12, 0.02, 60, 16 / 9, { renderedYaw: 0.04, renderedPitch: 0.0, renderedFovDeg: 60 });
  assert.ok(warp.shiftU > 0 && warp.shiftU < 0.25);
  assert.ok(warp.overscanScale > 1.0 && warp.overscanScale <= 1.24);
  assert.equal(warp.clamped, false);

  const poseStr = encodeHybridPosePacket({ seq: 42, clientTimeMs: 1234.5, x: 10.1234, y: 2.5, z: -40.9876, yaw: 1.23456, pitch: -0.05, roll: 0, fovDeg: 60, vx: 30, vy: 0, vz: 5 });
  assert.ok(poseStr.length < 120);

  const probe = decodeHybridLightProbe(JSON.stringify({ frameSeq: 42, renderedYaw: 1.2, renderedPitch: 0, renderedFovDeg: 60, sunDir: [0, 1, 0], sunColor: [1, 0.95, 0.9], wetness: 0.3 }));
  assert.ok(probe && probe.frameSeq === 42 && probe.wetness === 0.3);
});

test('WorkPace responsiveness-first priority slashes background work budget under frame pressure and urgent input', () => {
  const pace = new WorkPace();
  // Normal healthy frames -> full active/idle MENU_PACE budget
  for (let i = 0; i < 15; i++) pace.noteFrameTime(14.0, 16.67);
  assert.equal(pace.underPressure, false);
  assert.equal(pace.frame(1000, false, MENU_PACE), MENU_PACE.idle);

  // Sustained slow frames + urgent steering/braking input during live gameplay (enforcePressure=true) -> slash allowance to <= 0.8 ms
  for (let i = 0; i < 25; i++) pace.noteFrameTime(26.0, 16.67);
  assert.equal(pace.underPressure, true);
  pace.noteInput(2000, 'high');
  assert.equal(pace.isInputUrgent(2050), true);
  const tightLimit = pace.frame(2050, false, { active: 6, idle: 9, holdMs: 250 }, true);
  assert.ok(tightLimit <= 0.8, `expected <= 0.8 ms under pressure + urgent input, got ${tightLimit}`);
  // Menus (enforcePressure=false) keep their normal MENU_PACE active/idle budget so city loading never starves
  assert.equal(pace.frame(2055, false, MENU_PACE, false), MENU_PACE.active);

  // When covered by loading curtain, work runs uncapped regardless of pressure
  assert.equal(pace.frame(2060, true, MENU_PACE, true), Infinity);
});

test('NetworkAdaptiveMonitor & RemoteMotion adapt smoothly to RTT/jitter/Save-Data and quantize cleanly', () => {
  const fastMon = new NetworkAdaptiveMonitor(() => ({ effectiveType: '4g', rtt: 0, downlink: 0, saveData: false }));
  assert.equal(fastMon.snapshot().quality, 'excellent');
  fastMon.recordRtt(28, 3);
  fastMon.recordRtt(31, 3);
  assert.equal(fastMon.snapshot().quality, 'excellent');
  assert.equal(fastMon.recommendedSendHz(30, 'race'), 30);
  assert.equal(fastMon.recommendedAssetConcurrency(6, false), 6);
  // Active online race caps background asset fetches to protect live telemetry packets
  assert.equal(fastMon.recommendedAssetConcurrency(6, true), 2);

  const slowMon = new NetworkAdaptiveMonitor(() => ({ effectiveType: '3g', rtt: 260, downlink: 1.1, saveData: false }));
  slowMon.recordRtt(240, 65);
  assert.equal(slowMon.snapshot().quality, 'constrained');
  assert.equal(slowMon.recommendedSendHz(30, 'race'), 15);
  assert.equal(slowMon.recommendedSendHz(30, 'open-world'), 10);
  assert.equal(slowMon.recommendedAssetConcurrency(6, true), 1);

  assert.equal(quantizeCoord(123.456789), 123.457);
  assert.equal(quantizeAngle(-1.570796), -1.571);
  assert.equal(quantizeVel(42.3456), 42.35);

  // RemoteMotion sample pooling + jitter-adaptive smoothing over 50 pushes (exceeds KEEP=32)
  const rm = new RemoteMotion(NET_PROFILES.racer.motion);
  rm.setJitterMs(35);
  for (let i = 0; i < 50; i++) {
    rm.push({ at: 1000 + i * 33, x: i * 1.2, y: 0, z: i * 0.5, vx: 36, vz: 15, yaw: 0.4 }, 1020 + i * 33);
    const pose = rm.sample(1020 + i * 33);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z) && Number.isFinite(pose.yaw));
  }
});
