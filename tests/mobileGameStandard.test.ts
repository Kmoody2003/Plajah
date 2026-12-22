import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyMobilePerfMode,
  classifySiliconProfile,
  computeBudgetedPixelRatio,
  detectXboxBrowser,
  getMobilePerfMode,
  isGameFullscreen,
  ThermalFrameGovernor,
  thermalLevelToPressure,
} from '../playkit/platform/mobileStandard';
import { PlaykitNpuRuntime } from '../playkit/platform/npuRuntime';
import { PlaykitEngine } from '../playkit/core/engine';
import { pickTier } from '../services/gamePackages/tiers';

test('Qualcomm Snapdragon Adreno 8xx / 7xx / 6xx & Snapdragon X silicon classification', () => {
  const elite = classifySiliconProfile({
    gpuString: 'Qualcomm Adreno (TM) 830',
    isMobile: true,
    isAndroidApp: true,
    hasWebGpu: true,
    webGpuFeatures: ['shader-f16', 'texture-compression-astc', 'subgroups'],
    androidHw: { platform: 'android', socManufacturer: 'QTI', socModel: 'SM8750', cpuCores: 8, bigCoreCount: 6, primeCoreCount: 2, totalMemMb: 12288, hasHexagonNpu: true, nnapiAvailable: true },
  });
  assert.equal(elite.siliconClass, 'mobile-adreno-8xx');
  assert.equal(elite.isQualcomm, true);
  assert.equal(elite.isAdreno, true);
  assert.equal(elite.isTbdr, true);
  assert.equal(elite.thermal.targetFps, 60);
  assert.equal(elite.gpu.tbdrPostMode, 'single-pass-lut');
  assert.equal(elite.gpu.preferredTextureFormat, 'astc');
  assert.equal(elite.gpu.allowNormalMaps, true);
  assert.equal(elite.gpu.allowV4Buildings, true);
  assert.equal(elite.cpu.ktxWorkers, 2);
  assert.equal(elite.memory.lazySkyPanoramas, true);
  assert.equal(elite.memory.flushThreeCacheAfterWaves, true);
  assert.equal(elite.npu.hexagonDetected, true);

  // Even when WebGPU hides the Adreno model string, Android Build.SOC_MODEL identifies SM8650 (Snapdragon 8 Gen 3)
  const sd8g3 = classifySiliconProfile({
    gpuString: 'qualcomm adreno',
    isMobile: true,
    isAndroidApp: true,
    hasWebGpu: true,
    androidHw: { platform: 'android', socManufacturer: 'QTI', socModel: 'SM8650', totalMemMb: 8192 },
  });
  assert.equal(sd8g3.siliconClass, 'mobile-adreno-7xx-flagship');
  assert.equal(sd8g3.perfTier, 'mid');
  assert.equal(sd8g3.thermal.targetFps, 60);
  assert.ok(sd8g3.thermal.sustainedGpuBudgetMs <= 13.5);

  const sd7 = classifySiliconProfile({
    gpuString: 'Adreno (TM) 725',
    isMobile: true,
    hasWebGpu: true,
    deviceMemoryGb: 8,
  });
  assert.equal(sd7.siliconClass, 'mobile-adreno-7xx-mid');
  assert.equal(sd7.thermal.targetFps, 60);
  assert.equal(sd7.gpu.tbdrPostMode, 'direct');

  const sd6 = classifySiliconProfile({
    gpuString: 'Adreno (TM) 650',
    isMobile: true,
    hasWebGpu: false,
    deviceMemoryGb: 6,
  });
  assert.equal(sd6.siliconClass, 'mobile-adreno-6xx');
  assert.equal(sd6.perfTier, 'low');
  assert.equal(sd6.thermal.targetFps, 60);

  const winArm = classifySiliconProfile({
    gpuString: 'Qualcomm Adreno X1-85 GPU',
    isMobile: false,
    hasWebGpu: true,
  });
  assert.equal(winArm.siliconClass, 'windows-arm-adreno');
  assert.equal(winArm.perfTier, 'mid');
});

test('Cross-vendor mobile & desktop silicon classification (Immortalis, Xclipse, Apple, Arc, RTX, GB10)', () => {
  assert.equal(classifySiliconProfile({ gpuString: 'ARM Immortalis-G720', isMobile: true, hasWebGpu: true }).siliconClass, 'mobile-immortalis-mali-high');
  assert.equal(classifySiliconProfile({ gpuString: 'Samsung Xclipse 940', isMobile: true, hasWebGpu: true }).siliconClass, 'mobile-xclipse');
  assert.equal(classifySiliconProfile({ gpuString: 'Apple GPU', isMobile: true, hasWebGpu: true }).siliconClass, 'mobile-apple');
  assert.equal(classifySiliconProfile({ gpuString: 'Intel(R) Arc(TM) Graphics Xe-LPG', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-igpu');
  assert.equal(classifySiliconProfile({ gpuString: 'NVIDIA GeForce RTX 4070', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-discrete');
  assert.equal(classifySiliconProfile({ gpuString: 'NVIDIA GB10 Blackwell', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-spark-gb10');
  // WebGPU adapter info with no description: vendor + architecture only
  assert.equal(classifySiliconProfile({ vendor: 'nvidia', architecture: 'lovelace', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-discrete');
  assert.equal(classifySiliconProfile({ vendor: 'nvidia', architecture: 'blackwell', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-discrete');
  assert.equal(classifySiliconProfile({ vendor: 'intel', architecture: 'gen-12hp', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-discrete');
  assert.equal(classifySiliconProfile({ vendor: 'intel', architecture: 'xe-lpg', isMobile: false, hasWebGpu: true }).siliconClass, 'desktop-igpu');
});

test('Mobile-first 60 FPS tier parity in pickTier and PlaykitEngine', () => {
  const base = { isMobile: true, isTv: false, integrated: true, inDesktopApp: false };
  const sdFlagshipBrowser = pickTier({ ...base, gpu: 'Qualcomm Adreno 750', hasWebGpu: true, deviceMemoryGb: 8 });
  assert.equal(sdFlagshipBrowser.frameTargetMs, 16.7);
  assert.equal(sdFlagshipBrowser.quality, 'medium');

  const tv = pickTier({ ...base, isMobile: false, isTv: true });
  assert.equal(tv.frameTargetMs, 33.3);
  assert.equal(tv.quality, 'low');

  assert.equal(PlaykitEngine.detectQualityTier({ isMobile: true, hasWebGPU: true, gpu: 'Adreno 830', deviceMemoryGb: 12 }), 'medium');
  assert.equal(PlaykitEngine.detectQualityTier({ isMobile: false, isTv: true, hasWebGPU: true }), 'low');
});

test('computeBudgetedPixelRatio caps high-DPI 3x OLED mobile screens to pixel budget', () => {
  // 915x412 CSS phone with DPR 3.0 -> raw would be 3.39M pixels; 1.45M cap yields ~1.96 -> clamped to maxPixelRatio 1.15
  const pr = computeBudgetedPixelRatio(915, 412, 3.0, 1_450_000, 1.15);
  assert.ok(pr <= 1.15 && pr >= 0.65);
  // Larger tablet viewport 1280x800 (1.024M CSS px) with 900k pixel cap scales down cleanly below 1.0
  const tabPr = computeBudgetedPixelRatio(1280, 800, 2.0, 900_000, 1.0);
  assert.ok(tabPr < 1.0 && tabPr >= 0.85);
});

test('PlaykitNpuRuntime FrameDriftPredictor & RacerIntentScorer run cleanly with bounded outputs', async () => {
  const npu = new PlaykitNpuRuntime();
  const caps = await npu.init({ hasHexagonNpu: true, nnapiAvailable: true, hasWebGpu: true, socLabel: 'SM8750' });
  assert.equal(caps.hexagonDetected, true);
  assert.equal(caps.nnapiAvailable, true);

  const hotHist = new Float32Array(12).fill(21.5);
  const hotPred = await npu.predictFrameDrift({
    frameHistoryMs: hotHist,
    renderScale: 0.9,
    thermalPressure: thermalLevelToPressure('moderate', 0.78),
    memoryPressure: 0.2,
    sustainedTargetMs: 13.0,
  });
  assert.ok(Number.isFinite(hotPred.predictedFrameMs) && hotPred.predictedFrameMs > 13.0);
  assert.ok(hotPred.recommendedScaleDelta < 0, 'hot overloaded frames should advise stepping renderScale down');
  assert.ok(hotPred.spikeRisk > 0.5);

  const coolHist = new Float32Array(12).fill(8.5);
  const coolPred = npu.predictFrameDriftSync({
    frameHistoryMs: coolHist,
    renderScale: 0.65,
    thermalPressure: 0,
    memoryPressure: 0,
    sustainedTargetMs: 13.0,
  });
  assert.ok(coolPred.recommendedScaleDelta > 0, 'cool fast frames should allow scaling resolution back up');

  const feats = new Float32Array(4 * 8);
  // Car 0: blocked closely ahead with open right lane -> positive lane shift + braking urgency
  feats.set([0.4, 0.0, 0.85, 0.2, 0.95, 0.0, 1.0, 1.0], 0);
  // Car 1: clear straight -> high throttle modifier
  feats.set([0.6, 0.0, 0.5, 0.0, 0.0, 1.0, 1.0, 1.0], 8);
  const intent = npu.scoreRacerIntentsSync({ features: feats, count: 4 });
  assert.equal(intent.count, 4);
  assert.ok(intent.scores[0] > 0.2, 'blocked car with right lane clear shifts right');
  assert.ok(intent.scores[2] > 0.4, 'blocked car increases braking urgency');
  assert.ok(intent.scores[1 * 3 + 1] >= 0.95, 'clear straight car keeps strong throttle');
});

test('ThermalFrameGovernor proactively steps scale down under thermal load and triggers memory eviction', () => {
  const profile = classifySiliconProfile({ gpuString: 'Adreno 750', isMobile: true, hasWebGpu: true, deviceMemoryGb: 8 });
  const npu = new PlaykitNpuRuntime();
  const gov = new ThermalFrameGovernor(profile, npu);
  let evicted = 0;
  gov.onMemoryPressure(() => { evicted++; });

  gov.updateThermal('severe', 0.92);
  assert.equal(evicted, 1, 'severe thermal status should shed memory caches');

  let stepped: number | null = null;
  for (let i = 0; i < 30; i++) {
    const res = gov.recordFrame(19.5, 2000 + i * 20);
    if (res !== null) stepped = res;
  }
  assert.ok(stepped !== null && stepped < profile.gpu.internalScaleStart, 'governor steps internal scale down under sustained overload');
});

test('Apex Android mobile on-demand package config is structurally valid', () => {
  const cfgPath = path.resolve(process.cwd(), 'games/apex/package.mobile.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.equal(cfg.gameId, 'apex-elohim');
  assert.equal(cfg.platform, 'android-arm64');
  assert.equal(cfg.tier, 'native-mobile');
  assert.ok(cfg.groups.some((g: { id: string; required?: boolean }) => g.id === 'core' && g.required));
  assert.ok(cfg.groups.some((g: { id: string }) => g.id === 'region:ironport-astc'));
});

test('Edge on Xbox: detection from the UA and ?xbox=, console budgets instead of the TV clamp', () => {
  const edge = (dev: string) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; ${dev}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0`;
  assert.equal(detectXboxBrowser(edge('Xbox Series X'), ''), 'series-x');
  assert.equal(detectXboxBrowser(edge('Xbox Series S'), ''), 'series-s');
  assert.equal(detectXboxBrowser(edge('Xbox One'), ''), 'one');
  assert.equal(detectXboxBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox) Edg/130', ''), 'unknown');
  assert.equal(detectXboxBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Edg/130', ''), null);
  // a PC can play-test the console profile; ?xbox=0 turns it off on a console
  assert.equal(detectXboxBrowser('Mozilla/5.0 (Windows NT 10.0)', '?xbox=series-s'), 'series-s');
  assert.equal(detectXboxBrowser(edge('Xbox Series X'), '?xbox=0'), null);

  const sx = classifySiliconProfile({ xbox: 'series-x', gpuString: 'ANGLE (AMD, AMD Radeon Graphics Direct3D11)', hasWebGpu: false });
  assert.equal(sx.siliconClass, 'console-xbox-series');
  assert.equal(sx.perfTier, 'mid');
  assert.equal(sx.isTv, true);
  assert.equal(sx.isMobile, false);
  assert.equal(sx.thermal.targetFps, 60);
  assert.equal(sx.gpu.maxRenderPixels, 2_073_600);   // 1080p, not the 720p TV clamp

  const ss = classifySiliconProfile({ xbox: 'series-s' });
  assert.ok(ss.gpu.maxRenderPixels < sx.gpu.maxRenderPixels);

  const one = classifySiliconProfile({ xbox: 'one' });
  assert.equal(one.siliconClass, 'console-xbox-one');
  assert.equal(one.perfTier, 'low');
  assert.equal(one.thermal.targetFps, 30);

  // a real TV still gets the clamp; xbox: null is not a console
  const tv = classifySiliconProfile({ isTv: true, xbox: null, gpuString: 'NVIDIA GeForce RTX 4070' });
  assert.equal(tv.perfTier, 'low');
  assert.equal(tv.xbox, null);

  const base = { isMobile: false, isTv: true, integrated: false, inDesktopApp: false };
  assert.deepEqual([pickTier({ ...base, xbox: 'series-x' }).quality, pickTier({ ...base, xbox: 'series-x' }).frameTargetMs], ['medium', 16.7]);
  assert.deepEqual([pickTier({ ...base, xbox: 'one' }).quality, pickTier({ ...base, xbox: 'one' }).frameTargetMs], ['low', 33.3]);
  assert.equal(pickTier({ ...base, xbox: 'series-s', q: 'high' }).quality, 'high');
});

test('applyMobilePerfMode tunes mobile silicon profiles cleanly across auto / performance / balanced / quality', () => {
  const flagship = classifySiliconProfile({
    gpuString: 'Qualcomm Adreno (TM) 750',
    isMobile: true,
    isAndroidApp: true,
    hasWebGpu: true,
    deviceMemoryGb: 12,
  });

  // auto leaves profile untouched
  assert.equal(applyMobilePerfMode(flagship, 'auto'), flagship);

  // performance mode clamps pixels, DPR, shadow map, stride, vegetation, and sustained thermal budget
  const perf = applyMobilePerfMode(flagship, 'performance');
  assert.equal(perf.perfTier, 'low');
  assert.equal(perf.gpu.tbdrPostMode, 'direct');
  assert.equal(perf.gpu.leanShaders, true);
  assert.ok(perf.gpu.maxPixelRatio <= 1.0, 'performance caps DPR <= 1.0 on phone');
  assert.ok(perf.gpu.maxRenderPixels <= 860_000, 'performance caps pixel budget for cool 60 FPS');
  assert.ok(perf.gpu.shadowStride >= 3, 'performance throttles shadow updates');
  assert.ok(perf.thermal.sustainedGpuBudgetMs <= 11.8, 'performance tightens thermal budget');
  assert.ok(perf.memory.grassQuality <= 0.25, 'performance trims mobile grass density');

  // balanced mode holds crisp 60 FPS middle ground
  const bal = applyMobilePerfMode(flagship, 'balanced');
  assert.equal(bal.qualityTier, 'medium');
  assert.ok(bal.gpu.maxRenderPixels > perf.gpu.maxRenderPixels && bal.gpu.maxRenderPixels <= 1_250_000);
  assert.equal(bal.gpu.tbdrPostMode, 'single-pass-lut');

  // quality mode unlocks higher mobile resolution and full post while remaining thermal-governed
  const qual = applyMobilePerfMode(flagship, 'quality');
  assert.equal(qual.gpu.tbdrPostMode, 'full');
  assert.equal(qual.gpu.shadowStride, 1);
  assert.ok(qual.gpu.maxRenderPixels >= 2_100_000);
  assert.equal(qual.gpu.allowNormalMaps, true);

  // URL parameter parsing & governor hot-swap
  assert.equal(getMobilePerfMode('?mperf=performance'), 'performance');
  assert.equal(getMobilePerfMode('?mperf=battery'), 'performance');
  assert.equal(getMobilePerfMode('?mperf=balanced'), 'balanced');
  assert.equal(getMobilePerfMode('?mperf=quality'), 'quality');
  assert.equal(getMobilePerfMode(''), 'auto');

  const gov = new ThermalFrameGovernor(flagship);
  gov.setProfile(perf, true);
  assert.equal(gov.profile, perf);
  assert.equal(gov.scale, perf.gpu.internalScaleStart);

  // Fullscreen helper safely returns false in headless Node environment
  assert.equal(isGameFullscreen(), false);
});
