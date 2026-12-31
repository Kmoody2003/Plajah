// playkit/platform/mobileStandard.ts
//
// Plajah First-Class Mobile-Browser & Qualcomm Snapdragon / Adreno Runtime Standard.
//
// Every Plajah game (Apex, Era Clash 3D, Ravencrest, Vesselbound / Rift Realm, Lexicon, and future
// Playkit titles) builds on this shared contract so mobile browsers & the Android APK run at a
// locked 60 FPS with first-class visual parity alongside desktop — never treated as an afterthought.
//
// Covers all four Qualcomm Snapdragon silicon pillars + cross-vendor mobile/desktop silicon:
//   1. GPU (Adreno 8xx/7xx/6xx/X1-X2 TBDR, Mali/Immortalis, Exynos Xclipse, Apple, Arc, RTX/GB10):
//      - TBDR tile-binning pass ceilings (zero MRT storms, single-pass graded floor or direct GMEM)
//      - WebGPU feature detection (`shader-f16`, `texture-compression-astc`, `timestamp-query`, `subgroups`)
//      - Pixel-count & DPR caps (`maxRenderPixels`) so 3x phone displays never burn fill-rate
//   2. CPU (Snapdragon Oryon/Kryo big.LITTLE):
//      - Worker pool caps (KTX2 Basis transcoders, asset fetch concurrency, main-thread slice budgets)
//      - Android ADPF `PerformanceHintManager` + `GameManager` loading/gameplay state hooks
//   3. NPU (Qualcomm Hexagon HTP / Android NNAPI / W3C WebNN):
//      - Seamless bridge to `PlaykitNpuRuntime` for thermal/frame-drift prediction & AI batching
//   4. Memory & Thermals (Unified LPDDR5/5X + Android LMK / Thermal Headroom):
//      - Proactive 13.2–14.5 ms sustained GPU frame budgets so 60 FPS holds for 30+ min without throttling
//      - Real-time Android thermal + `onTrimMemory` eviction hooks (`onMemoryPressure`, `onThermalChange`)

import { PlaykitNpuRuntime, detectNpuVendor, type NpuCapabilities } from './npuRuntime';
import { requestWindowsGamePriority } from './workerBudget';

export type SiliconClass =
  | 'desktop-discrete'
  | 'desktop-spark-gb10'
  | 'desktop-igpu'
  | 'windows-arm-adreno'
  | 'apple-silicon'
  | 'mobile-adreno-8xx'
  | 'mobile-adreno-7xx-flagship'
  | 'mobile-adreno-7xx-mid'
  | 'mobile-adreno-6xx'
  | 'mobile-immortalis-mali-high'
  | 'mobile-xclipse'
  | 'mobile-apple'
  | 'mobile-mid'
  | 'mobile-low'
  | 'mobile-powervr-low'
  | 'xr-quest-xr2g2'
  | 'xr-quest-xr2g1'
  | 'console-xbox-series'
  | 'console-xbox-one'
  | 'console-playstation-5'
  | 'console-playstation-4'
  | 'tv-fire-cube'
  | 'tv-fire-stick'
  | 'tv-android-ultra-low'
  | 'software';

/** Which Xbox the Edge browser is running on. `unknown` = the UA says Xbox but not which one. */
export type XboxModel = 'series-x' | 'series-s' | 'one' | 'unknown';

/** Which PlayStation browser is hosting the page (`?ps=ps5|ps4|0` supported for play-testing). */
export type PlayStationModel = 'ps5' | 'ps4' | 'unknown';

/** Amazon Fire OS / Fire TV hardware class (`?firetv=cube|stick-4k-max|stick-4k|stick-lite|tablet|silk|0`). */
export type FireOsModel = 'cube' | 'stick-4k-max' | 'stick-4k' | 'stick-lite' | 'tablet' | 'silk' | 'unknown';

/** Meta Quest Horizon Browser or standalone Quest APK model (`?quest=quest-3|quest-3s|quest-pro|quest-2|0`). */
export type QuestModel = 'quest-3' | 'quest-3s' | 'quest-pro' | 'quest-2' | 'unknown';

/** Smart TV / Android TV / TCL TV set class (`?tv=tcl|android-tv|google-tv|smart-tv|1|0`). */
export type SmartTvModel = 'tcl' | 'android-tv' | 'google-tv' | 'tizen' | 'webos' | 'smart-tv';

/** How Playkit executes rendering on this hardware: full local, lean local, ultra-low 24-30 FPS local, or hybrid cloud-world + local-hero. */
export type RenderExecutionMode = 'local-full' | 'local-lean' | 'local-ultra-low' | 'hybrid-cloud-world';

/**
 * Automatic Hardware Auto-Scaling Plan computed deterministically from silicon & RAM telemetry.
 * Every Playkit game can read this at boot to immediately scale from $199 TCL/Android TV sets
 * and Fire TV Sticks (24-30 FPS or hybrid cloud-world) all the way up to RTX / Spark GB10 desktops.
 */
export interface AutoScalePlan {
  executionMode: RenderExecutionMode;
  minPlayableFps: 24 | 30 | 60;
  targetFps: 30 | 60;
  shadowsEnabled: boolean;
  postProcessing: TbdrPostMode;
  volumetricClouds: boolean;
  volumetricFog: boolean;
  reflections: 'full' | 'sky-only' | 'off';
  ambientOcclusion: boolean;
  grassEnabled: boolean;
  particleBudgetScale: number;
  worldLodScale: number;
  remoteVehicleBudget: number;
  /** True ONLY on ultra-low devices (TCL/Android TV, Fire TV Stick, <=2.5 GB RAM, software) eligible for optional Hybrid Cloud-World + Local-Hero split rendering. */
  hybridCloudEligible: boolean;
  /** True when the local device should prioritize input + local player/vehicle rendering while culling heavy world geometry. */
  preferLocalHeroOnlyWhenOnline: boolean;
}

/**
 * Microsoft Edge (Chromium) on Xbox Series X|S and Xbox One.
 * The UA carries "Xbox; Xbox Series X" / "Xbox; Xbox One". `?xbox=series-x|series-s|one` forces it
 * (play-test the console profile from a PC), `?xbox=0` turns detection off.
 */
export function detectXboxBrowser(ua?: string, search?: string): XboxModel | null {
  let q: string | null = null;
  try {
    const s = search ?? (typeof location !== 'undefined' ? location.search : '');
    q = new URLSearchParams(s).get('xbox');
  } catch { /* ignore */ }
  if (q === '0') return null;
  if (q === 'series-x' || q === 'series-s' || q === 'one' || q === 'unknown') return q;
  if (q === '1') return 'unknown';
  const u = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (/Xbox Series S/i.test(u)) return 'series-s';
  if (/Xbox Series X/i.test(u)) return 'series-x';
  if (/Xbox One/i.test(u)) return 'one';
  if (/\bXbox\b/i.test(u)) return 'unknown';
  return null;
}

/**
 * Couch setup for Edge on Xbox: the `tv` + `xbox` classes on <html> (10-foot UI rules key off `html.tv`)
 * and the controller delivered to the Gamepad API rather than driving Edge's mouse cursor.
 * Safe to call more than once; does nothing off Xbox.
 */
export function installXboxBrowserStandard(model: XboxModel | null = detectXboxBrowser()): XboxModel | null {
  if (!model || typeof document === 'undefined') return model;
  const root = document.documentElement;
  root.classList.add('tv', 'xbox', `xbox-${model}`);
  try {
    // Edge on Xbox: 'gamepad' hands the controller to the page instead of the mouse-cursor emulation.
    (navigator as Navigator & { gamepadInputEmulation?: string }).gamepadInputEmulation = 'gamepad';
  } catch { /* read-only or absent */ }
  return model;
}

/**
 * PlayStation 5 / PlayStation 4 browser detection (`PlayStation 5`, `PLAYSTATION 4`, etc.).
 * `?ps=ps5|ps4|unknown` allows PC play-testing of the console profile; `?ps=0` disables detection.
 */
export function detectPlayStationBrowser(ua?: string, search?: string): PlayStationModel | null {
  let q: string | null = null;
  try {
    const s = search ?? (typeof location !== 'undefined' ? location.search : '');
    q = new URLSearchParams(s).get('ps');
  } catch { /* ignore */ }
  if (q === '0') return null;
  if (q === 'ps5' || q === 'ps4' || q === 'unknown') return q;
  if (q === '1') return 'ps5';
  const u = ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (/PlayStation\s*5|\bPS5\b/i.test(u)) return 'ps5';
  if (/PlayStation\s*4|\bPS4\b/i.test(u)) return 'ps4';
  if (/PlayStation/i.test(u)) return 'unknown';
  return null;
}

export function installPlayStationBrowserStandard(model: PlayStationModel | null = detectPlayStationBrowser()): PlayStationModel | null {
  if (!model || typeof document === 'undefined') return model;
  document.documentElement.classList.add('tv', 'playstation', `ps-${model}`);
  return model;
}

/**
 * Amazon Fire OS / Fire TV detection covering Fire TV Cube (`AFTGAZL`, `AFTR`), Fire TV Stick 4K Max (`AFTKRT`, `AFTKA`, `AFTKM`),
 * Fire TV Stick 4K (`AFTMM`), Fire TV Stick Lite/HD (`AFTSS`, `AFTSSS`, `AFTM`, `AFTB`, `AFTS`, `AFTT`, `AFTN`), Fire Tablets (`KF*`),
 * and Amazon Silk browser (`Silk/`). `?firetv=cube|stick-4k-max|stick-4k|stick-lite|tablet|silk|0` overrides for testing.
 */
export function detectFireOsDevice(ua?: string, search?: string, deviceModel?: string): FireOsModel | null {
  let q: string | null = null;
  try {
    const s = search ?? (typeof location !== 'undefined' ? location.search : '');
    q = new URLSearchParams(s).get('firetv');
  } catch { /* ignore */ }
  if (q === '0') return null;
  if (q === 'cube' || q === 'stick-4k-max' || q === 'stick-4k' || q === 'stick-lite' || q === 'tablet' || q === 'silk' || q === 'unknown') return q;
  if (q === '1') return 'stick-4k';
  const u = `${ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')} ${deviceModel ?? ''}`;
  // Fire TV Cube 2nd/3rd gen
  if (/\b(AFTGAZL|AFTR|AFTB)\b|Fire\s*TV\s*Cube/i.test(u)) return 'cube';
  // Fire TV Stick 4K Max 1st/2nd gen
  if (/\b(AFTKRT|AFTKA|AFTKM)\b|Fire\s*TV\s*Stick\s*4K\s*Max/i.test(u)) return 'stick-4k-max';
  // Fire TV Stick 4K / Omni / 4-Series TV
  if (/\b(AFTMM|AFTEU|AFTTI|AFTJM|AFTN)\b|Fire\s*TV\s*Stick\s*4K/i.test(u)) return 'stick-4k';
  // Fire TV Stick Lite / HD / older Fire TV
  if (/\b(AFTSSS|AFTSS|AFTM|AFTS|AFTT|AFT[A-Z0-9]{2,})\b|FireTV|Fire\s*TV/i.test(u)) return 'stick-lite';
  // Amazon Fire Tablet (Fire HD 8 / 10 / Max 11)
  if (/\bKF[A-Z0-9]{4,}\b/i.test(u)) return 'tablet';
  // Amazon Silk browser on generic Fire OS
  if (/\bSilk\/[\d.]+/i.test(u)) return 'silk';
  return null;
}

export function installFireTvBrowserStandard(model: FireOsModel | null = detectFireOsDevice()): FireOsModel | null {
  if (!model || typeof document === 'undefined') return model;
  if (model === 'cube' || model === 'stick-4k-max' || model === 'stick-4k' || model === 'stick-lite' || model === 'unknown') {
    document.documentElement.classList.add('tv', 'fire-tv', `fire-${model}`);
  } else {
    document.documentElement.classList.add('fire-os', `fire-${model}`);
  }
  return model;
}

/**
 * Meta Quest headset detection across BOTH Horizon Browser (`OculusBrowser`, `Quest 3/3S/2/Pro`)
 * and standalone Quest Android APKs (`Eureka`, `Panther`, `Seacliff`, `Hollywood`, `SXR2230`, `SXR2130`).
 * `?quest=quest-3|quest-3s|quest-pro|quest-2|0` allows deterministic desktop testing.
 */
export function detectMetaQuestDevice(ua?: string, search?: string, androidHw?: AndroidHardwareSnapshot | null): QuestModel | null {
  let q: string | null = null;
  try {
    const s = search ?? (typeof location !== 'undefined' ? location.search : '');
    q = new URLSearchParams(s).get('quest');
  } catch { /* ignore */ }
  if (q === '0') return null;
  if (q === 'quest-3' || q === 'quest-3s' || q === 'quest-pro' || q === 'quest-2' || q === 'unknown') return q;
  if (q === '1') return 'quest-3';
  const u = `${ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')} ${androidHw?.deviceModel ?? ''} ${androidHw?.socModel ?? ''} ${androidHw?.board ?? ''}`;
  if (/Quest\s*3S|\bPanther\b/i.test(u)) return 'quest-3s';
  if (/Quest\s*3|\bEureka\b|\bSXR2230\b|\bSXR2250\b/i.test(u)) return 'quest-3';
  if (/Quest\s*Pro|\bSeacliff\b/i.test(u)) return 'quest-pro';
  if (/Quest\s*2|\bHollywood\b|\bSXR2130\b/i.test(u)) return 'quest-2';
  if (/OculusBrowser|Meta\s*Quest|\bQuest\b.*VR/i.test(u)) return 'unknown';
  return null;
}

/**
 * Smart TV / TCL / Android TV / Google TV set detection for 24-30 FPS ultra-low auto-scaling.
 * Recognizes TCL Google TV / Android TV (`TCL`, `BeyondTV`, `PerceeTV`, `RT2851`, `MT9615`, `MT9653`, `MT5867`),
 * Sony BRAVIA, Hisense, Philips, MiBox, Onn, Chromecast, Tizen, webOS, and `?tv=tcl|android-tv|google-tv|smart-tv|1`.
 */
export function detectSmartTvDevice(ua?: string, search?: string, deviceModel?: string): SmartTvModel | null {
  let q: string | null = null;
  try {
    const s = search ?? (typeof location !== 'undefined' ? location.search : '');
    q = new URLSearchParams(s).get('tv');
  } catch { /* ignore */ }
  if (q === '0') return null;
  if (q === 'tcl' || q === 'android-tv' || q === 'google-tv' || q === 'tizen' || q === 'webos' || q === 'smart-tv') return q;
  if (q === 'ultra-low') return 'tcl';
  const u = `${ua ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')} ${deviceModel ?? ''}`;
  if (/\bTCL\b|BeyondTV|PerceeTV|\bRT285[01]\b|\bMT96(?:1[25]|53)\b|\bMT586[27]\b/i.test(u)) return 'tcl';
  if (/GoogleTV|Google\s*TV|Chromecast|Sabrina|Boreal/i.test(u)) return 'google-tv';
  if (/Android\s*TV|PlajahTV|BRAVIA|MIBOX|SHIELD|Hisense|Skyworth|Onn\s*4K|Philips.*TV|Amlogic/i.test(u)) return 'android-tv';
  if (/Tizen/i.test(u)) return 'tizen';
  if (/Web0S|webOS/i.test(u)) return 'webos';
  if (/SmartTV|Smart-TV|HbbTV|VIZIO|Roku|NETTV/i.test(u)) return 'smart-tv';
  return null;
}

export function installSmartTvBrowserStandard(model: SmartTvModel | null = detectSmartTvDevice()): SmartTvModel | null {
  if (!model || typeof document === 'undefined') return model;
  document.documentElement.classList.add('tv', 'smart-tv', `tv-${model}`);
  return model;
}

export type ThermalLevel = 'none' | 'light' | 'moderate' | 'severe' | 'critical';
export type TbdrPostMode = 'full' | 'single-pass-lut' | 'direct';
export type GpuTexFormat = 'astc' | 'bc7' | 'etc2' | 'rgba';

export interface AndroidHardwareSnapshot {
  platform?: 'android';
  sdkInt?: number;
  socManufacturer?: string;
  socModel?: string;
  hardware?: string;
  board?: string;
  deviceModel?: string;
  gpuRenderer?: string;
  gpuVendor?: string;
  vulkanLevel?: number;
  vulkanVersion?: number;
  cpuCores?: number;
  bigCoreCount?: number;
  primeCoreCount?: number;
  littleCoreCount?: number;
  maxCpuKhz?: number;
  totalMemMb?: number;
  availMemMb?: number;
  lowMemory?: boolean;
  thermalStatus?: ThermalLevel;
  thermalHeadroom?: number;
  hasHexagonNpu?: boolean;
  nnapiAvailable?: boolean;
  adpfSupported?: boolean;
  gameModeApiAvailable?: boolean;
}

export interface SiliconProbeInput {
  gpuString?: string;
  vendor?: string;
  architecture?: string;
  isMobile?: boolean;
  isTv?: boolean;
  isAndroidApp?: boolean;
  hasWebGpu?: boolean;
  webGpuFeatures?: Iterable<string>;
  logicalCores?: number;
  deviceMemoryGb?: number;
  androidHw?: AndroidHardwareSnapshot | null;
  /** Edge on Xbox. Omitted = read from the UA / `?xbox=`; `null` = not an Xbox. */
  xbox?: XboxModel | null;
  /** PlayStation Browser. Omitted = read from the UA / `?ps=`; `null` = not a PlayStation. */
  playStation?: PlayStationModel | null;
  /** Amazon Fire OS / Fire TV. Omitted = read from the UA / `?firetv=`; `null` = not Fire OS. */
  fireOs?: FireOsModel | null;
  /** Meta Quest Horizon Browser / APK. Omitted = read from UA / `?quest=`; `null` = not Quest. */
  quest?: QuestModel | null;
  /** TCL / Android TV / Google TV / Smart TV set. Omitted = read from UA / `?tv=`; `null` = not a smart TV. */
  smartTv?: SmartTvModel | null;
}

export interface MobileFirstProfile {
  siliconClass: SiliconClass;
  label: string;
  isMobile: boolean;
  isTv: boolean;
  xbox: XboxModel | null;
  playStation: PlayStationModel | null;
  fireOs: FireOsModel | null;
  quest: QuestModel | null;
  smartTv: SmartTvModel | null;
  isAndroidApp: boolean;
  isQualcomm: boolean;
  isAdreno: boolean;
  isTbdr: boolean;
  /** Coarse 3-tier engine mapping (`low` | `mid` | `high`) compatible with Apex & Playkit. */
  perfTier: 'low' | 'mid' | 'high';
  /** Coarse 4-tier quality mapping (`low` | `medium` | `high` | `ultra`) compatible with gamePackages/Playkit. */
  qualityTier: 'low' | 'medium' | 'high' | 'ultra';
  /** Instant auto-scaling blueprint so any Playkit game knows how to scale from TCL TV sets to RTX/GB10 desktops. */
  autoScale: AutoScalePlan;
  gpu: {
    rawString: string;
    hasWebGpu: boolean;
    hasShaderF16: boolean;
    hasAstc: boolean;
    hasEtc2: boolean;
    hasBc: boolean;
    hasTimestampQuery: boolean;
    hasSubgroups: boolean;
    preferredTextureFormat: GpuTexFormat;
    maxPixelRatio: number;
    maxRenderPixels: number;
    internalScaleStart: number;
    internalScaleMin: number;
    internalScaleMax: number;
    shadowMapSize: number;
    shadowCascades: number;
    shadowStride: number;
    maxAnisotropy: number;
    maxDrawCalls: number;
    maxTriangles: number;
    tbdrPostMode: TbdrPostMode;
    leanShaders: boolean;
    /** Desktop-parity normal maps & KTX2/ASTC building PBR on capable mobile GPUs! */
    allowNormalMaps: boolean;
    allowV4Buildings: boolean;
  };
  cpu: {
    logicalCores: number;
    bigCores: number;
    ktxWorkers: number;
    assetFetchConcurrency: number;
    bootSliceMs: number;
    liveSliceMs: number;
    physicsSubstepsMax: number;
    aiTickHz: 30 | 60;
  };
  memory: {
    totalRamGb: number;
    vramBudgetMb: number;
    lazySkyPanoramas: boolean;
    flushThreeCacheAfterWaves: boolean;
    cityCellMaxVerts: number;
    cityCellSizeM: number;
    maxParkedCars: number;
    maxTrafficCars: number;
    vegetationQuality: number;
    treeQuality: number;
    grassQuality: number;
  };
  thermal: {
    targetFps: 60 | 30;
    targetFrameMs: number;
    /** Sustained GPU frame time goal (<= 13.5 ms on mobile prevents 10s-to-throttle collapse). */
    sustainedGpuBudgetMs: number;
    initialStatus: ThermalLevel;
    initialHeadroom: number;
  };
  npu: NpuCapabilities;
}

const THERMAL_PRESSURE_MAP: Record<ThermalLevel, number> = {
  none: 0.0,
  light: 0.22,
  moderate: 0.55,
  severe: 0.82,
  critical: 1.0,
};

export function thermalLevelToPressure(level: ThermalLevel, headroom = -1): number {
  const base = THERMAL_PRESSURE_MAP[level] ?? 0;
  if (headroom >= 0 && Number.isFinite(headroom)) {
    // Android getThermalHeadroom returns ~0.0 (cool) .. 1.0 (throttling threshold) .. >1.0 (throttling)
    return Math.max(base, Math.max(0, Math.min(1, headroom)));
  }
  return base;
}

export function detectMobileBrowserClient(): {
  isMobile: boolean;
  isTv: boolean;
  isAndroidApp: boolean;
  xbox: XboxModel | null;
  playStation: PlayStationModel | null;
  fireOs: FireOsModel | null;
  quest: QuestModel | null;
  smartTv: SmartTvModel | null;
} {
  if (typeof navigator === 'undefined') {
    return { isMobile: false, isTv: false, isAndroidApp: false, xbox: null, playStation: null, fireOs: null, quest: null, smartTv: null };
  }
  const ua = navigator.userAgent || '';
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : {};
  const androidHw = readInjectedAndroidHardware();
  const isAndroidApp = Boolean(win.Capacitor) || Boolean(androidHw) || /Plajah\/[\d.]+\s+Android|;\s*wv\)/i.test(ua);
  const xbox = detectXboxBrowser(ua);
  const playStation = detectPlayStationBrowser(ua);
  const fireOs = detectFireOsDevice(ua, undefined, androidHw?.deviceModel);
  const quest = detectMetaQuestDevice(ua, undefined, androidHw);
  const smartTv = detectSmartTvDevice(ua, undefined, androidHw?.deviceModel);
  const isFireTv = fireOs === 'cube' || fireOs === 'stick-4k-max' || fireOs === 'stick-4k' || fireOs === 'stick-lite' || fireOs === 'unknown';
  // Consoles, Fire TV, TCL/Android TV/Google TV/Smart TVs are couch devices: controller/remote first, 10-foot UI
  const isTv = Boolean(xbox) || Boolean(playStation) || isFireTv || Boolean(smartTv)
    || /PlajahTV|Android TV|AFT[A-Z0-9]+|BRAVIA|SmartTV|Smart-TV|Tizen|CrKey|GoogleTV|HbbTV|TCL/i.test(ua);
  let forcedPhone: boolean | null = null;
  try {
    if (typeof location !== 'undefined') {
      const p = new URLSearchParams(location.search).get('phone');
      if (p === '1') forcedPhone = true;
      else if (p === '0') forcedPhone = false;
    }
  } catch { /* ignore */ }
  const touchOnly = typeof matchMedia === 'function'
    && matchMedia('(pointer: coarse)').matches
    && !matchMedia('(any-pointer: fine)').matches;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const isMobile = forcedPhone !== null ? forcedPhone : (Boolean(quest) || (!isTv && (isAndroidApp || uaMobile || touchOnly)));
  return { isMobile, isTv, isAndroidApp, xbox, playStation, fireOs, quest, smartTv };
}

export function readInjectedAndroidHardware(): AndroidHardwareSnapshot | null {
  if (typeof window === 'undefined') return null;
  for (const w of [window, window.parent, window.top]) {
    try {
      const hw = (w as unknown as { __plajahAndroidHardware?: AndroidHardwareSnapshot })?.__plajahAndroidHardware;
      if (hw && typeof hw === 'object') return hw;
    } catch { /* cross-origin parent */ }
  }
  return null;
}

/**
 * Compute DPR capped by BOTH maximum DPR and total shaded pixel ceiling so 3x–4x mobile OLEDs
 * render sharp 720p–1080p frames at 60 FPS instead of wasting 4x fill-rate at 1440p+!
 */
export function computeBudgetedPixelRatio(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatioVal: number,
  maxRenderPixels: number,
  maxPixelRatio: number,
  minPixelRatio = 0.65,
): number {
  const safeDpr = Math.min(Math.max(0.5, devicePixelRatioVal || 1), maxPixelRatio);
  const area = Math.max(1, cssWidth * cssHeight);
  const byPixels = Math.sqrt(Math.max(160_000, maxRenderPixels) / area);
  const clamped = Math.max(minPixelRatio, Math.min(safeDpr, byPixels));
  return Math.round(clamped * 20) / 20;
}

function classifyQualcommTier(combined: string, socModel: string, ramGb: number): SiliconClass {
  const s = `${combined} ${socModel}`.toLowerCase();
  // Meta Quest / Snapdragon XR2 Gen 2 / XR2+ Gen 2 / XR2 Gen 1
  if (/\bsxr22[35]0\w*|xr2\+?\s*gen\s*2/.test(s)) return 'xr-quest-xr2g2';
  if (/\bsxr2130\w*|xr2\s*gen\s*1/.test(s)) return 'xr-quest-xr2g1';
  // Windows on ARM Snapdragon X Elite / X Plus / X2 (Adreno X1 / X2)
  if (/adreno\s*x[12]|snapdragon\s*x2?\s*(elite|plus)?|x[12][ep]-/.test(s)) {
    return 'windows-arm-adreno';
  }
  // Snapdragon 8 Elite / 8 Elite Gen 2 / 8s Gen 4 / Adreno 8xx (825, 830, 840...)
  if (/adreno\s*\(tm\)\s*8\d\d|adreno[- ]?8\d\d|\bsm8[789]\d\d\b|snapdragon\s*8s?\s*(elite|gen\s*[45])/.test(s)) {
    return 'mobile-adreno-8xx';
  }
  // Snapdragon 8 Gen 2 / 8 Gen 3 / 8s Gen 3 (Adreno 735, 740, 750)
  if (/adreno\s*\(tm\)\s*7(3[5-9]|[4-9]\d)|adreno[- ]?7(3[5-9]|[4-9]\d)|\bsm8[56]\d\d\b|snapdragon\s*8s?\s*gen\s*[23]/.test(s)) {
    return 'mobile-adreno-7xx-flagship';
  }
  // Snapdragon 8 Gen 1 / 7+ Gen 2/3 / 7 Gen 3 / Adreno 710-732
  if (/adreno\s*\(tm\)\s*7[0-3]\d|adreno[- ]?7[0-3]\d|\bsm84\d\d\b|\bsm7[456]\d\d\b|snapdragon\s*7\+?\s*gen\s*[234]/.test(s)) {
    return 'mobile-adreno-7xx-mid';
  }
  // Adreno 6xx (Snapdragon 888, 865, 778G, 6 Gen 1/3, 4 Gen 2, etc.)
  if (/adreno\s*\(tm\)\s*6\d\d|adreno[- ]?6\d\d|\bsm8[23]\d\d\b|\bsm7[123]\d\d\b|\bsm[46]\d\d\d\b/.test(s)) {
    return 'mobile-adreno-6xx';
  }
  // Generic Qualcomm / Adreno WebGPU adapter where model number is anonymized: infer from RAM
  if (ramGb >= 10) return 'mobile-adreno-7xx-flagship';
  if (ramGb >= 6) return 'mobile-adreno-7xx-mid';
  return 'mobile-adreno-6xx';
}

/**
 * Pure deterministic silicon & hardware profile classifier shared across every Plajah game.
 * Safe in Node tests, Desktop, Mobile Web, Android APK, Meta Quest, Fire TV, TCL/Android TV, Xbox & PlayStation.
 */
function armHost(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return /\b(aarch64|arm64)\b/i.test(ua);
}

/** Compute an automatic hardware scaling & hybrid-cloud eligibility plan from a classified profile. */
export function computeAutoScalePlan(p: {
  siliconClass: SiliconClass;
  perfTier: 'low' | 'mid' | 'high';
  targetFps: 30 | 60;
  tbdrPostMode: TbdrPostMode;
  shadowMapSize: number;
  allowNormalMaps: boolean;
  grassQuality: number;
  totalRamGb: number;
  isMobile: boolean;
  isTv: boolean;
}): AutoScalePlan {
  const ultraLowClass =
    p.siliconClass === 'tv-android-ultra-low' ||
    p.siliconClass === 'tv-fire-stick' ||
    p.siliconClass === 'mobile-powervr-low' ||
    p.siliconClass === 'software' ||
    (p.isTv && p.totalRamGb <= 2.5);
  const leanClass =
    ultraLowClass ||
    p.perfTier === 'low' ||
    p.siliconClass === 'tv-fire-cube' ||
    p.siliconClass === 'console-xbox-one' ||
    p.siliconClass === 'console-playstation-4' ||
    p.siliconClass === 'xr-quest-xr2g1' ||
    p.siliconClass === 'xr-quest-xr2g2' ||
    p.isMobile;
  const executionMode: RenderExecutionMode = ultraLowClass
    ? 'local-ultra-low'
    : leanClass
      ? 'local-lean'
      : 'local-full';
  return {
    executionMode,
    minPlayableFps: ultraLowClass ? 24 : p.targetFps,
    targetFps: p.targetFps,
    shadowsEnabled: p.shadowMapSize > 0 && !ultraLowClass,
    postProcessing: ultraLowClass ? 'direct' : p.tbdrPostMode,
    volumetricClouds: !leanClass && p.perfTier !== 'low',
    volumetricFog: !leanClass && p.perfTier !== 'low',
    reflections: ultraLowClass ? 'off' : leanClass ? 'sky-only' : 'full',
    ambientOcclusion: p.perfTier === 'high' && !leanClass,
    grassEnabled: !ultraLowClass && p.grassQuality > 0.05,
    particleBudgetScale: ultraLowClass ? 0.15 : p.perfTier === 'low' ? 0.35 : p.perfTier === 'mid' ? 0.65 : 1.0,
    worldLodScale: ultraLowClass ? 0.45 : p.perfTier === 'low' ? 0.65 : p.perfTier === 'mid' ? 0.85 : 1.0,
    remoteVehicleBudget: ultraLowClass ? 4 : p.perfTier === 'low' ? 8 : 12,
    hybridCloudEligible: ultraLowClass,
    preferLocalHeroOnlyWhenOnline: ultraLowClass,
  };
}

export function classifySiliconProfile(input: SiliconProbeInput = {}): MobileFirstProfile {
  const hw = input.androidHw ?? null;
  const xbox = input.xbox === undefined ? detectXboxBrowser() : input.xbox;
  const playStation = input.playStation === undefined ? detectPlayStationBrowser() : input.playStation;
  const fireOs = input.fireOs === undefined ? detectFireOsDevice(undefined, undefined, hw?.deviceModel) : input.fireOs;
  const quest = input.quest === undefined ? detectMetaQuestDevice(undefined, undefined, hw) : input.quest;
  const smartTv = input.smartTv === undefined ? detectSmartTvDevice(undefined, undefined, hw?.deviceModel) : input.smartTv;
  const isFireTv = fireOs === 'cube' || fireOs === 'stick-4k-max' || fireOs === 'stick-4k' || fireOs === 'stick-lite' || fireOs === 'unknown';
  const isConsole = Boolean(xbox) || Boolean(playStation);
  const isTv = Boolean(input.isTv) || isConsole || isFireTv || Boolean(smartTv);
  // Generic TVs get the blanket low/30 FPS clamp; dedicated Xbox/PlayStation/FireTV/SmartTV profiles bring their own tuned presets.
  const hasDedicatedTvPreset = isConsole || isFireTv || Boolean(smartTv);
  const tvClamp = isTv && !hasDedicatedTvPreset;
  const isAndroidApp = Boolean(input.isAndroidApp || hw?.platform === 'android');
  const isMobile = !isConsole && !isFireTv && !smartTv && Boolean(input.isMobile || Boolean(quest) || (isAndroidApp && !isTv) || fireOs === 'tablet' || fireOs === 'silk');
  const hasWebGpu = Boolean(input.hasWebGpu);

  const feats = new Set<string>();
  if (input.webGpuFeatures) {
    for (const f of input.webGpuFeatures) feats.add(String(f).toLowerCase());
  }

  const rawGpu = [
    input.gpuString ?? '',
    input.vendor ?? '',
    input.architecture ?? '',
    hw?.gpuVendor ?? '',
    hw?.gpuRenderer ?? '',
    hw?.socManufacturer ?? '',
    hw?.socModel ?? '',
    hw?.hardware ?? '',
    hw?.deviceModel ?? '',
  ].filter(Boolean).join(' ').trim();
  const s = rawGpu.toLowerCase();

  const defaultRam = isFireTv ? (fireOs === 'cube' ? 2 : 1.5) : smartTv ? 2 : isMobile ? 8 : 16;
  const totalRamGb = hw?.totalMemMb
    ? Math.max(1, Math.round((hw.totalMemMb / 1024) * 10) / 10)
    : (input.deviceMemoryGb ?? defaultRam);
  const logicalCores = Math.max(2, hw?.cpuCores ?? input.logicalCores ?? (isFireTv || smartTv ? 4 : isMobile ? 8 : 12));
  const bigCores = hw?.bigCoreCount
    ? Math.max(1, hw.bigCoreCount + (hw.primeCoreCount ?? 0))
    : Math.max(2, Math.floor(logicalCores / 2));

  const isQualcomm = Boolean(quest) || /qualcomm|adreno|snapdragon|\bqti\b|\bsm[4678]\d{3}\b|\bsxr2\d{3}\b|\bqcm\d/.test(s);
  const isAdreno = Boolean(quest) || /adreno/.test(s) || (isQualcomm && isMobile);

  let siliconClass: SiliconClass;
  if (xbox) {
    siliconClass = xbox === 'one' ? 'console-xbox-one' : 'console-xbox-series';
  } else if (playStation) {
    siliconClass = playStation === 'ps4' ? 'console-playstation-4' : 'console-playstation-5';
  } else if (quest) {
    siliconClass = (quest === 'quest-2' || quest === 'quest-pro') ? 'xr-quest-xr2g1' : 'xr-quest-xr2g2';
  } else if (isFireTv) {
    siliconClass = fireOs === 'cube' ? 'tv-fire-cube' : 'tv-fire-stick';
  } else if (smartTv) {
    siliconClass = 'tv-android-ultra-low';
  } else if (/swiftshader|llvmpipe|softpipe|microsoft basic/.test(s)) {
    siliconClass = 'software';
  } else if (/\b(gb10|nvidia spark)\b/.test(s) || (/\bblackwell\b/.test(s) && armHost())) {
    // Chrome's WebGPU adapter often gives only vendor + architecture ("nvidia" "blackwell"): an RTX 50-series reads the
    // same as a Spark, so architecture alone means Spark only on an ARM host
    siliconClass = 'desktop-spark-gb10';
  } else if (isQualcomm && /adreno\s*x[12]|snapdragon\s*x2?\s*(elite|plus)?|x[12][ep]-/.test(s)) {
    siliconClass = 'windows-arm-adreno';
  } else if (isQualcomm) {
    siliconClass = classifyQualcommTier(s, hw?.socModel ?? '', totalRamGb);
  } else if (!isMobile && (/\b(rtx|gtx|radeon rx|arc a7[57]0|arc a580|arc b5[78]0|geforce|quadro|radeon pro)\b/.test(s)
    // WebGPU adapter info without a description: NVIDIA on a desktop is discrete (Tegra and Spark are caught above);
    // Intel's discrete Arc parts report gen-12hp / xe-hpg / xe-2hpg, its integrated ones gen-12lp / xe-lpg / xe-2lpg
    || (/\bnvidia\b/.test(s) && !/\btegra\b/.test(s))
    || /\b(gen-12hp|xe-hpg|xe-2hpg|xe2-hpg|rdna\s*[234]|navi\s*[234])\b/.test(s))) {
    siliconClass = 'desktop-discrete';
  } else if (/apple m[1-9]/.test(s) && !isMobile) {
    siliconClass = 'apple-silicon';
  } else if (/apple/.test(s) && isMobile) {
    siliconClass = 'mobile-apple';
  } else if (/xclipse|exynos\s*2[245]\d\d/.test(s)) {
    siliconClass = 'mobile-xclipse';
  } else if (/immortalis|mali-g7[12]\d|mali-g78|mali-g77|mali-g9|dimensity\s*9\d\d\d|\bmt69\d\d\b|exynos\s*2100/.test(s)) {
    siliconClass = 'mobile-immortalis-mali-high';
  } else if (/powervr|rogue|img\s*bxm|mali-g3[12]|mali-g5[12]|mali-4\d\d|helio\s*[gp]\d|\bmt67\d\d\b|\bmt81\d\d\b/.test(s)) {
    siliconClass = 'mobile-powervr-low';
  } else if (/mali-g61[05]|mali-g68|mali-g57|dimensity\s*[678]\d\d\d|\bmt68\d\d\b|mediatek|exynos/.test(s)) {
    siliconClass = 'mobile-mid';
  } else if (/\b(intel|arc|uhd|hd graphics|iris|xe-lpg|xe-2lpg|xe2-lpg|xe graphics|vega|radeon\s*[678]\d0m|amd radeon\(tm\) graphics)\b/.test(s) && !isMobile) {
    siliconClass = 'desktop-igpu';
  } else if (isMobile) {
    if (fireOs === 'tablet' || fireOs === 'silk') siliconClass = totalRamGb >= 4 ? 'mobile-low' : 'mobile-powervr-low';
    else if (totalRamGb >= 8 && hasWebGpu) siliconClass = 'mobile-mid';
    else if (totalRamGb <= 3) siliconClass = 'mobile-powervr-low';
    else if (totalRamGb <= 4) siliconClass = 'mobile-low';
    else siliconClass = 'mobile-mid';
  } else {
    siliconClass = 'desktop-igpu';
  }

  const isTbdr =
    siliconClass.startsWith('mobile-') ||
    siliconClass.startsWith('xr-quest-') ||
    siliconClass.startsWith('tv-') ||
    siliconClass === 'windows-arm-adreno' ||
    siliconClass === 'apple-silicon';

  const hasAstc = feats.has('texture-compression-astc') || ((isMobile || Boolean(quest) || isFireTv || Boolean(smartTv)) && (isAdreno || /mali|immortalis|apple|xclipse|powervr/.test(s)));
  const hasBc = feats.has('texture-compression-bc') || (!isMobile && !siliconClass.startsWith('mobile-') && !siliconClass.startsWith('xr-') && !siliconClass.startsWith('tv-'));
  const hasEtc2 = feats.has('texture-compression-etc2') || isMobile || Boolean(quest) || isFireTv || Boolean(smartTv);
  const hasShaderF16 =
    feats.has('shader-f16') ||
    siliconClass === 'mobile-adreno-8xx' ||
    siliconClass === 'mobile-adreno-7xx-flagship' ||
    siliconClass === 'xr-quest-xr2g2';
  const hasTimestampQuery = feats.has('timestamp-query');
  const hasSubgroups = feats.has('subgroups');

  const preferredTextureFormat: GpuTexFormat =
    hasAstc && (isMobile || Boolean(quest) || isFireTv || Boolean(smartTv)) ? 'astc'
      : hasBc && !isMobile && !quest && !isFireTv && !smartTv ? 'bc7'
        : hasAstc ? 'astc'
          : hasEtc2 ? 'etc2'
            : 'rgba';

  const thermalStatus: ThermalLevel = hw?.thermalStatus ?? 'none';
  const thermalHeadroom = hw?.thermalHeadroom ?? -1;
  const npuHint = detectNpuVendor(hw?.socModel || rawGpu, Boolean(hw?.hasHexagonNpu) || (isQualcomm && siliconClass !== 'mobile-adreno-6xx'));
  const hasHexagonNpu = npuHint.hexagon;
  const nnapiAvailable = Boolean(hw?.nnapiAvailable) || (isAndroidApp && (hw?.sdkInt ?? 33) >= 29);

  // Per-silicon budget profiles tuned directly to `gpu-budgets.md` + 60 FPS sustained thermal rules.
  const presets: Record<SiliconClass, {
    label: string;
    perfTier: 'low' | 'mid' | 'high';
    qualityTier: 'low' | 'medium' | 'high' | 'ultra';
    maxPixelRatio: number;
    maxRenderPixels: number;
    internalScaleStart: number;
    internalScaleMin: number;
    internalScaleMax: number;
    shadowMapSize: number;
    shadowCascades: number;
    shadowStride: number;
    maxAnisotropy: number;
    maxDrawCalls: number;
    maxTriangles: number;
    tbdrPostMode: TbdrPostMode;
    leanShaders: boolean;
    allowNormalMaps: boolean;
    allowV4Buildings: boolean;
    vramBudgetMb: number;
    targetFps: 60 | 30;
    sustainedGpuBudgetMs: number;
    cityCellMaxVerts: number;
    cityCellSizeM: number;
    maxParkedCars: number;
    maxTrafficCars: number;
    vegetationQuality: number;
    treeQuality: number;
    grassQuality: number;
  }> = {
    'desktop-discrete': {
      label: 'Desktop Discrete GPU',
      perfTier: 'high', qualityTier: 'high',
      maxPixelRatio: 1.5, maxRenderPixels: 4_800_000,
      internalScaleStart: 1.0, internalScaleMin: 0.72, internalScaleMax: 1.0,
      shadowMapSize: 2048, shadowCascades: 3, shadowStride: 1,
      maxAnisotropy: 8, maxDrawCalls: 450, maxTriangles: 1_500_000,
      tbdrPostMode: 'full', leanShaders: false, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 4096, targetFps: 60, sustainedGpuBudgetMs: 15.2,
      cityCellMaxVerts: 80_000, cityCellSizeM: 360, maxParkedCars: 120, maxTrafficCars: 32,
      vegetationQuality: 1.0, treeQuality: 1.0, grassQuality: 1.0,
    },
    'desktop-spark-gb10': {
      label: 'NVIDIA Spark / GB10',
      perfTier: 'high', qualityTier: 'ultra',
      maxPixelRatio: 1.5, maxRenderPixels: 4_800_000,
      internalScaleStart: 1.0, internalScaleMin: 0.75, internalScaleMax: 1.0,
      shadowMapSize: 4096, shadowCascades: 3, shadowStride: 1,
      maxAnisotropy: 8, maxDrawCalls: 480, maxTriangles: 2_000_000,
      tbdrPostMode: 'full', leanShaders: false, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 8192, targetFps: 60, sustainedGpuBudgetMs: 15.2,
      cityCellMaxVerts: 80_000, cityCellSizeM: 360, maxParkedCars: 120, maxTrafficCars: 32,
      vegetationQuality: 1.0, treeQuality: 1.0, grassQuality: 1.0,
    },
    'apple-silicon': {
      label: 'Apple Silicon Desktop',
      perfTier: 'high', qualityTier: 'high',
      maxPixelRatio: 1.5, maxRenderPixels: 3_686_400,
      internalScaleStart: 0.92, internalScaleMin: 0.68, internalScaleMax: 1.0,
      shadowMapSize: 2048, shadowCascades: 2, shadowStride: 1,
      maxAnisotropy: 8, maxDrawCalls: 360, maxTriangles: 1_200_000,
      tbdrPostMode: 'full', leanShaders: false, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 3072, targetFps: 60, sustainedGpuBudgetMs: 14.8,
      cityCellMaxVerts: 80_000, cityCellSizeM: 360, maxParkedCars: 100, maxTrafficCars: 28,
      vegetationQuality: 0.9, treeQuality: 0.95, grassQuality: 0.95,
    },
    'desktop-igpu': {
      label: 'Desktop Integrated GPU (Arc / Xe)',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: 2_200_000,
      internalScaleStart: 1.0, internalScaleMin: 1.0, internalScaleMax: 1.0,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 4, maxDrawCalls: 240, maxTriangles: 650_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 1536, targetFps: 60, sustainedGpuBudgetMs: 15.5,
      cityCellMaxVerts: 64_000, cityCellSizeM: 420, maxParkedCars: 64, maxTrafficCars: 18,
      vegetationQuality: 0.55, treeQuality: 0.76, grassQuality: 0.80,
    },
    'windows-arm-adreno': {
      label: 'Snapdragon X · Adreno X1/X2',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: 2_073_600,
      internalScaleStart: 0.80, internalScaleMin: 0.60, internalScaleMax: 0.95,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 220, maxTriangles: 550_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 1536, targetFps: 60, sustainedGpuBudgetMs: 14.5,
      cityCellMaxVerts: 56_000, cityCellSizeM: 420, maxParkedCars: 56, maxTrafficCars: 16,
      vegetationQuality: 0.52, treeQuality: 0.72, grassQuality: 0.75,
    },
    'mobile-adreno-8xx': {
      label: 'Qualcomm Snapdragon 8 Elite · Adreno 8xx',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.25, maxRenderPixels: 1_650_000,
      internalScaleStart: 0.85, internalScaleMin: 0.65, internalScaleMax: 1.0,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 165, maxTriangles: 480_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: totalRamGb >= 8,
      vramBudgetMb: 1024, targetFps: 60, sustainedGpuBudgetMs: 13.0,
      cityCellMaxVerts: 48_000, cityCellSizeM: 460, maxParkedCars: 42, maxTrafficCars: 14,
      vegetationQuality: 0.50, treeQuality: 0.72, grassQuality: 0.72,
    },
    'mobile-adreno-7xx-flagship': {
      label: 'Qualcomm Snapdragon 8 Gen 2/3 · Adreno 740/750',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.15, maxRenderPixels: 1_450_000,
      internalScaleStart: 0.80, internalScaleMin: 0.62, internalScaleMax: 0.94,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 150, maxTriangles: 420_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: totalRamGb >= 8,
      vramBudgetMb: 896, targetFps: 60, sustainedGpuBudgetMs: 13.0,
      cityCellMaxVerts: 44_000, cityCellSizeM: 480, maxParkedCars: 36, maxTrafficCars: 12,
      vegetationQuality: 0.45, treeQuality: 0.68, grassQuality: 0.68,
    },
    'mobile-adreno-7xx-mid': {
      label: 'Qualcomm Snapdragon 7+/7 · Adreno 7xx',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: 1_150_000,
      internalScaleStart: 0.74, internalScaleMin: 0.58, internalScaleMax: 0.88,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 4, maxDrawCalls: 135, maxTriangles: 340_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: totalRamGb >= 6, allowV4Buildings: false,
      vramBudgetMb: 640, targetFps: 60, sustainedGpuBudgetMs: 13.5,
      cityCellMaxVerts: 36_000, cityCellSizeM: 520, maxParkedCars: 24, maxTrafficCars: 10,
      vegetationQuality: 0.38, treeQuality: 0.60, grassQuality: 0.60,
    },
    'mobile-adreno-6xx': {
      label: 'Qualcomm Snapdragon · Adreno 6xx',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 900_000,
      internalScaleStart: 0.70, internalScaleMin: 0.55, internalScaleMax: 0.84,
      shadowMapSize: 768, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 2, maxDrawCalls: 115, maxTriangles: 260_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: totalRamGb >= 6 && hasAstc, allowV4Buildings: false,
      vramBudgetMb: 512, targetFps: 60, sustainedGpuBudgetMs: 14.0,
      cityCellMaxVerts: 28_000, cityCellSizeM: 540, maxParkedCars: 16, maxTrafficCars: 8,
      vegetationQuality: 0.30, treeQuality: 0.52, grassQuality: 0.50,
    },
    'mobile-immortalis-mali-high': {
      label: 'ARM Immortalis / Mali-G7xx',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.1, maxRenderPixels: 1_350_000,
      internalScaleStart: 0.76, internalScaleMin: 0.60, internalScaleMax: 0.90,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 4, maxDrawCalls: 140, maxTriangles: 380_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: totalRamGb >= 8,
      vramBudgetMb: 768, targetFps: 60, sustainedGpuBudgetMs: 13.0,
      cityCellMaxVerts: 40_000, cityCellSizeM: 500, maxParkedCars: 30, maxTrafficCars: 10,
      vegetationQuality: 0.42, treeQuality: 0.64, grassQuality: 0.62,
    },
    'mobile-xclipse': {
      label: 'Samsung Exynos Xclipse (RDNA)',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.1, maxRenderPixels: 1_350_000,
      internalScaleStart: 0.78, internalScaleMin: 0.60, internalScaleMax: 0.92,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 145, maxTriangles: 400_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: totalRamGb >= 8,
      vramBudgetMb: 768, targetFps: 60, sustainedGpuBudgetMs: 13.0,
      cityCellMaxVerts: 40_000, cityCellSizeM: 500, maxParkedCars: 30, maxTrafficCars: 10,
      vegetationQuality: 0.42, treeQuality: 0.64, grassQuality: 0.64,
    },
    'mobile-apple': {
      label: 'Apple Mobile GPU (iPhone / iPad)',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.2, maxRenderPixels: 1_500_000,
      internalScaleStart: 0.80, internalScaleMin: 0.62, internalScaleMax: 0.95,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 150, maxTriangles: 420_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: totalRamGb >= 6,
      vramBudgetMb: 768, targetFps: 60, sustainedGpuBudgetMs: 13.2,
      cityCellMaxVerts: 42_000, cityCellSizeM: 480, maxParkedCars: 32, maxTrafficCars: 12,
      vegetationQuality: 0.45, treeQuality: 0.66, grassQuality: 0.66,
    },
    'mobile-mid': {
      label: 'Mobile Web GPU (60 FPS Standard)',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: 1_100_000,
      internalScaleStart: 0.74, internalScaleMin: 0.58, internalScaleMax: 0.88,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 4, maxDrawCalls: 130, maxTriangles: 320_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: totalRamGb >= 6, allowV4Buildings: false,
      vramBudgetMb: 640, targetFps: 60, sustainedGpuBudgetMs: 13.5,
      cityCellMaxVerts: 34_000, cityCellSizeM: 520, maxParkedCars: 20, maxTrafficCars: 10,
      vegetationQuality: 0.36, treeQuality: 0.58, grassQuality: 0.56,
    },
    'mobile-low': {
      label: 'Mobile Low-Memory GPU',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 820_000,
      internalScaleStart: 0.66, internalScaleMin: 0.52, internalScaleMax: 0.80,
      shadowMapSize: 768, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 2, maxDrawCalls: 105, maxTriangles: 220_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 384, targetFps: 60, sustainedGpuBudgetMs: 14.2,
      cityCellMaxVerts: 24_000, cityCellSizeM: 560, maxParkedCars: 12, maxTrafficCars: 6,
      vegetationQuality: 0.28, treeQuality: 0.48, grassQuality: 0.45,
    },
    'mobile-powervr-low': {
      label: 'Ultra-Lean Mobile / PowerVR / Mali-G31-G52',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 560_000,
      internalScaleStart: 0.60, internalScaleMin: 0.45, internalScaleMax: 0.72,
      shadowMapSize: 0, shadowCascades: 1, shadowStride: 4,
      maxAnisotropy: 1, maxDrawCalls: 85, maxTriangles: 145_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 256, targetFps: 30, sustainedGpuBudgetMs: 28.0,
      cityCellMaxVerts: 16_000, cityCellSizeM: 600, maxParkedCars: 6, maxTrafficCars: 3,
      vegetationQuality: 0.16, treeQuality: 0.30, grassQuality: 0.0,
    },
    'xr-quest-xr2g2': {
      label: quest === 'quest-3s' ? 'Meta Quest 3S · Snapdragon XR2 Gen 2' : 'Meta Quest 3 · Snapdragon XR2 Gen 2',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.1, maxRenderPixels: 1_450_000,
      internalScaleStart: 0.80, internalScaleMin: 0.62, internalScaleMax: 0.92,
      shadowMapSize: 768, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 4, maxDrawCalls: 180, maxTriangles: 550_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 420, targetFps: 60, sustainedGpuBudgetMs: 12.2,
      cityCellMaxVerts: 36_000, cityCellSizeM: 520, maxParkedCars: 20, maxTrafficCars: 8,
      vegetationQuality: 0.25, treeQuality: 0.42, grassQuality: 0.35,
    },
    'xr-quest-xr2g1': {
      label: quest === 'quest-pro' ? 'Meta Quest Pro · Snapdragon XR2+' : 'Meta Quest 2 · Snapdragon XR2 Gen 1',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 920_000,
      internalScaleStart: 0.70, internalScaleMin: 0.54, internalScaleMax: 0.82,
      shadowMapSize: 512, shadowCascades: 1, shadowStride: 3,
      maxAnisotropy: 2, maxDrawCalls: 130, maxTriangles: 340_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 280, targetFps: 60, sustainedGpuBudgetMs: 12.4,
      cityCellMaxVerts: 24_000, cityCellSizeM: 560, maxParkedCars: 10, maxTrafficCars: 6,
      vegetationQuality: 0.18, treeQuality: 0.34, grassQuality: 0.20,
    },
    // Edge on Xbox runs as an app, not a game: it gets a slice of the console's GPU and memory,
    // so these sit well under what a native title gets. Dynamic resolution carries the rest.
    'console-xbox-series': {
      label: xbox === 'series-s' ? 'Xbox Series S · Edge' : xbox === 'series-x' ? 'Xbox Series X · Edge' : 'Xbox Series X|S · Edge',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: xbox === 'series-s' ? 1_296_000 : 2_073_600,
      internalScaleStart: xbox === 'series-s' ? 0.75 : 0.88, internalScaleMin: 0.58, internalScaleMax: 1.0,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: xbox === 'series-s' ? 2 : 1,
      maxAnisotropy: 4, maxDrawCalls: xbox === 'series-s' ? 190 : 250, maxTriangles: xbox === 'series-s' ? 480_000 : 680_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: xbox !== 'series-s',
      vramBudgetMb: xbox === 'series-s' ? 896 : 1280, targetFps: 60, sustainedGpuBudgetMs: 14.8,
      cityCellMaxVerts: 56_000, cityCellSizeM: 420, maxParkedCars: xbox === 'series-s' ? 36 : 56, maxTrafficCars: 14,
      vegetationQuality: xbox === 'series-s' ? 0.42 : 0.55, treeQuality: 0.7, grassQuality: xbox === 'series-s' ? 0.55 : 0.72,
    },
    'console-xbox-one': {
      label: 'Xbox One · Edge',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 921_600,
      internalScaleStart: 0.7, internalScaleMin: 0.5, internalScaleMax: 0.85,
      shadowMapSize: 512, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 2, maxDrawCalls: 110, maxTriangles: 220_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 512, targetFps: 30, sustainedGpuBudgetMs: 28.0,
      cityCellMaxVerts: 24_000, cityCellSizeM: 560, maxParkedCars: 12, maxTrafficCars: 6,
      vegetationQuality: 0.28, treeQuality: 0.48, grassQuality: 0.45,
    },
    'console-playstation-5': {
      label: 'PlayStation 5 · Browser',
      perfTier: 'mid', qualityTier: 'medium',
      maxPixelRatio: 1.0, maxRenderPixels: 2_073_600,
      internalScaleStart: 0.85, internalScaleMin: 0.60, internalScaleMax: 1.0,
      shadowMapSize: 1024, shadowCascades: 1, shadowStride: 1,
      maxAnisotropy: 4, maxDrawCalls: 230, maxTriangles: 620_000,
      tbdrPostMode: 'single-pass-lut', leanShaders: true, allowNormalMaps: true, allowV4Buildings: true,
      vramBudgetMb: 1024, targetFps: 60, sustainedGpuBudgetMs: 14.8,
      cityCellMaxVerts: 56_000, cityCellSizeM: 420, maxParkedCars: 48, maxTrafficCars: 14,
      vegetationQuality: 0.50, treeQuality: 0.70, grassQuality: 0.68,
    },
    'console-playstation-4': {
      label: 'PlayStation 4 · Browser',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 921_600,
      internalScaleStart: 0.68, internalScaleMin: 0.50, internalScaleMax: 0.82,
      shadowMapSize: 512, shadowCascades: 1, shadowStride: 2,
      maxAnisotropy: 2, maxDrawCalls: 110, maxTriangles: 220_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 512, targetFps: 30, sustainedGpuBudgetMs: 28.0,
      cityCellMaxVerts: 24_000, cityCellSizeM: 560, maxParkedCars: 12, maxTrafficCars: 6,
      vegetationQuality: 0.28, treeQuality: 0.48, grassQuality: 0.40,
    },
    'tv-fire-cube': {
      label: 'Amazon Fire TV Cube · Fire OS',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 921_600,
      internalScaleStart: 0.72, internalScaleMin: 0.50, internalScaleMax: 0.85,
      shadowMapSize: 512, shadowCascades: 1, shadowStride: 3,
      maxAnisotropy: 2, maxDrawCalls: 120, maxTriangles: 240_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 448, targetFps: 60, sustainedGpuBudgetMs: 15.2,
      cityCellMaxVerts: 22_000, cityCellSizeM: 560, maxParkedCars: 10, maxTrafficCars: 4,
      vegetationQuality: 0.22, treeQuality: 0.36, grassQuality: 0.15,
    },
    'tv-fire-stick': {
      label: fireOs === 'stick-4k-max' ? 'Amazon Fire TV Stick 4K Max · Fire OS' : fireOs === 'stick-4k' ? 'Amazon Fire TV Stick 4K · Fire OS' : 'Amazon Fire TV Stick · Fire OS',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: fireOs === 'stick-4k-max' ? 640_000 : 518_400,
      internalScaleStart: fireOs === 'stick-4k-max' ? 0.65 : 0.58, internalScaleMin: 0.45, internalScaleMax: 0.75,
      shadowMapSize: 0, shadowCascades: 1, shadowStride: 4,
      maxAnisotropy: 1, maxDrawCalls: 85, maxTriangles: 145_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 280, targetFps: 30, sustainedGpuBudgetMs: 30.0,
      cityCellMaxVerts: 14_000, cityCellSizeM: 640, maxParkedCars: 4, maxTrafficCars: 2,
      vegetationQuality: 0.14, treeQuality: 0.25, grassQuality: 0.0,
    },
    'tv-android-ultra-low': {
      label: smartTv === 'tcl' ? 'TCL Smart TV · Android/Google TV (24–30 FPS)' : smartTv === 'google-tv' ? 'Google TV · Ultra-Lean (24–30 FPS)' : 'Android / Smart TV · Ultra-Lean (24–30 FPS)',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 480_000,
      internalScaleStart: 0.56, internalScaleMin: 0.42, internalScaleMax: 0.72,
      shadowMapSize: 0, shadowCascades: 1, shadowStride: 4,
      maxAnisotropy: 1, maxDrawCalls: 75, maxTriangles: 120_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 256, targetFps: 30, sustainedGpuBudgetMs: 32.0,
      cityCellMaxVerts: 12_000, cityCellSizeM: 680, maxParkedCars: 4, maxTrafficCars: 2,
      vegetationQuality: 0.12, treeQuality: 0.22, grassQuality: 0.0,
    },
    software: {
      label: 'Software Rasterizer',
      perfTier: 'low', qualityTier: 'low',
      maxPixelRatio: 1.0, maxRenderPixels: 640_000,
      internalScaleStart: 0.65, internalScaleMin: 0.50, internalScaleMax: 0.75,
      shadowMapSize: 512, shadowCascades: 1, shadowStride: 3,
      maxAnisotropy: 1, maxDrawCalls: 90, maxTriangles: 150_000,
      tbdrPostMode: 'direct', leanShaders: true, allowNormalMaps: false, allowV4Buildings: false,
      vramBudgetMb: 256, targetFps: 30, sustainedGpuBudgetMs: 28.0,
      cityCellMaxVerts: 24_000, cityCellSizeM: 560, maxParkedCars: 8, maxTrafficCars: 4,
      vegetationQuality: 0.25, treeQuality: 0.45, grassQuality: 0.40,
    },
  };

  const p = presets[siliconClass];
  const targetFps: 60 | 30 = tvClamp ? 30 : p.targetFps;
  const targetFrameMs = targetFps === 60 ? 16.67 : 33.33;
  const resolvedPerfTier: 'low' | 'mid' | 'high' = tvClamp ? 'low' : p.perfTier;
  const resolvedQualityTier: 'low' | 'medium' | 'high' | 'ultra' = tvClamp ? 'low' : p.qualityTier;
  const resolvedPostMode: TbdrPostMode = tvClamp ? 'direct' : p.tbdrPostMode;
  const resolvedShadowSize = tvClamp ? 512 : p.shadowMapSize;
  const resolvedNormalMaps = tvClamp ? false : p.allowNormalMaps;
  const ultraLowHost =
    siliconClass === 'tv-fire-stick' ||
    siliconClass === 'tv-android-ultra-low' ||
    siliconClass === 'mobile-powervr-low' ||
    siliconClass === 'software';
  const autoScale = computeAutoScalePlan({
    siliconClass,
    perfTier: resolvedPerfTier,
    targetFps,
    tbdrPostMode: resolvedPostMode,
    shadowMapSize: resolvedShadowSize,
    allowNormalMaps: resolvedNormalMaps,
    grassQuality: p.grassQuality,
    totalRamGb,
    isMobile,
    isTv,
  });

  return {
    siliconClass,
    label: p.label,
    isMobile,
    isTv,
    xbox,
    playStation,
    fireOs,
    quest,
    smartTv,
    isAndroidApp,
    isQualcomm,
    isAdreno,
    isTbdr,
    perfTier: resolvedPerfTier,
    qualityTier: resolvedQualityTier,
    autoScale,
    gpu: {
      rawString: rawGpu || p.label,
      hasWebGpu,
      hasShaderF16,
      hasAstc,
      hasEtc2,
      hasBc,
      hasTimestampQuery,
      hasSubgroups,
      preferredTextureFormat,
      maxPixelRatio: tvClamp ? 1.0 : p.maxPixelRatio,
      maxRenderPixels: tvClamp ? 921_600 : p.maxRenderPixels,
      internalScaleStart: tvClamp ? 0.72 : p.internalScaleStart,
      internalScaleMin: p.internalScaleMin,
      internalScaleMax: p.internalScaleMax,
      shadowMapSize: resolvedShadowSize,
      shadowCascades: tvClamp ? 1 : p.shadowCascades,
      shadowStride: tvClamp ? 2 : p.shadowStride,
      maxAnisotropy: tvClamp ? 2 : p.maxAnisotropy,
      maxDrawCalls: tvClamp ? 110 : p.maxDrawCalls,
      maxTriangles: tvClamp ? 220_000 : p.maxTriangles,
      tbdrPostMode: resolvedPostMode,
      leanShaders: tvClamp ? true : p.leanShaders,
      allowNormalMaps: resolvedNormalMaps,
      allowV4Buildings: tvClamp ? false : p.allowV4Buildings,
    },
    cpu: {
      logicalCores,
      bigCores,
      // Strict 1-worker ceiling on ultra-low TVs / Fire TV Sticks; cap at 2 on mobile/Quest big.LITTLE so render thread keeps a prime core!
      ktxWorkers: ultraLowHost ? 1 : isMobile || isTv ? Math.min(2, Math.max(1, Math.floor(logicalCores / 4))) : Math.min(4, Math.max(2, Math.floor(logicalCores / 3))),
      assetFetchConcurrency: ultraLowHost ? 2 : isMobile || isTv ? 4 : 8,
      bootSliceMs: ultraLowHost ? 5 : isMobile || isTv ? 7 : 14,
      liveSliceMs: ultraLowHost ? 2.0 : isMobile || isTv ? 3.5 : 6.0,
      physicsSubstepsMax: ultraLowHost ? 2 : isMobile || isTv ? 3 : 5,
      aiTickHz: ultraLowHost || siliconClass === 'mobile-adreno-6xx' || siliconClass === 'mobile-low' || siliconClass === 'console-xbox-one' || siliconClass === 'console-playstation-4' ? 30 : 60,
    },
    memory: {
      totalRamGb,
      vramBudgetMb: p.vramBudgetMb,
      lazySkyPanoramas: isMobile || isTv || totalRamGb <= 8,
      flushThreeCacheAfterWaves: isMobile || isTv || totalRamGb <= 8,
      cityCellMaxVerts: p.cityCellMaxVerts,
      cityCellSizeM: p.cityCellSizeM,
      maxParkedCars: p.maxParkedCars,
      maxTrafficCars: p.maxTrafficCars,
      vegetationQuality: p.vegetationQuality,
      treeQuality: p.treeQuality,
      grassQuality: p.grassQuality,
    },
    thermal: {
      targetFps,
      targetFrameMs,
      sustainedGpuBudgetMs: tvClamp ? 28.0 : p.sustainedGpuBudgetMs,
      initialStatus: thermalStatus,
      initialHeadroom: thermalHeadroom,
    },
    npu: {
      backend: 'simd-js',
      webnnSupported: typeof navigator !== 'undefined' && 'ml' in navigator,
      hexagonDetected: hasHexagonNpu,
      npuDetected: npuHint.detected,
      npuVendor: npuHint.vendor,
      nnapiAvailable,
      preferredOnnxEp: hasWebGpu ? 'webgpu' : 'wasm',
      socLabel: hw?.socModel || rawGpu || p.label,
    },
  };
}

/**
 * Full async hardware probe: reads injected Android Snapdragon SoC/NPU/thermal telemetry,
 * queries `navigator.gpu` adapter info + WebGPU hardware feature set (`shader-f16`, ASTC,
 * `timestamp-query`, `subgroups`), initializes `PlaykitNpuRuntime`, and returns a unified
 * `MobileFirstProfile` ready for renderer & asset pipeline configuration.
 */
export async function probeMobileRuntimeAsync(opts?: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderer?: any;
  tvMode?: boolean;
  initNpu?: boolean;
}): Promise<{ profile: MobileFirstProfile; npu: PlaykitNpuRuntime }> {
  const client = detectMobileBrowserClient();
  let androidHw = readInjectedAndroidHardware();

  // If inside Capacitor Android APK and snapshot wasn't injected yet, query PlajahGameRuntime plugin directly.
  if (!androidHw && client.isAndroidApp) {
    const capHw = await PlajahAndroidRuntimeBridge.getHardwareProfile();
    if (capHw) androidHw = capHw;
  }

  let gpuStr = '';
  let vendor = '';
  let architecture = '';
  let hasWebGpu = false;
  const webGpuFeatures = new Set<string>();

  // 1. Read from an already-initialized Three.js WebGPURenderer if provided
  const r = opts?.renderer;
  const rInfo = (r?.backend?.device?.adapterInfo ?? r?.backend?.adapter?.info) as
    | { description?: string; vendor?: string; architecture?: string; device?: string }
    | undefined;
  if (rInfo) {
    vendor = rInfo.vendor ?? '';
    architecture = rInfo.architecture ?? '';
    gpuStr = `${rInfo.description ?? ''} ${rInfo.vendor ?? ''} ${rInfo.architecture ?? ''} ${rInfo.device ?? ''}`.trim();
    hasWebGpu = Boolean(r?.backend?.isWebGPUBackend ?? r?.isWebGPURenderer);
  }
  const devFeatures = r?.backend?.device?.features as Iterable<string> | undefined;
  if (devFeatures) {
    for (const f of devFeatures) webGpuFeatures.add(String(f));
  }

  // 2. Probe `navigator.gpu.requestAdapter()` to get full adapter features (shader-f16, ASTC, subgroups, timestamps)
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const req = (navigator as any).gpu?.requestAdapter?.({ powerPreference: 'high-performance' });
      const ad = req
        ? await Promise.race([
            req,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
          ])
        : null;
      if (ad) {
        hasWebGpu = true;
        const info = ad.info as { description?: string; vendor?: string; architecture?: string; device?: string } | undefined;
        if (info && !gpuStr) {
          vendor = info.vendor ?? vendor;
          architecture = info.architecture ?? architecture;
          gpuStr = `${info.description ?? ''} ${info.vendor ?? ''} ${info.architecture ?? ''} ${info.device ?? ''}`.trim();
        }
        if (ad.features) {
          for (const f of ad.features as Iterable<string>) webGpuFeatures.add(String(f));
        }
      }
    } catch { /* WebGPU adapter unavailable */ }
  }

  // 3. Fallback to WebGL unmasked renderer if WebGPU info was empty
  if (!gpuStr && r && typeof r.getContext === 'function') {
    try {
      const gl = r.getContext();
      const ext = gl?.getExtension?.('WEBGL_debug_renderer_info');
      if (ext) {
        gpuStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
        vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? '');
      }
    } catch { /* ignore */ }
  }

  const navAny = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const baseProfile = classifySiliconProfile({
    gpuString: gpuStr,
    vendor,
    architecture,
    isMobile: client.isMobile,
    isTv: Boolean(opts?.tvMode || client.isTv),
    isAndroidApp: client.isAndroidApp,
    xbox: client.xbox,
    playStation: client.playStation,
    fireOs: client.fireOs,
    quest: client.quest,
    smartTv: client.smartTv,
    hasWebGpu,
    webGpuFeatures,
    logicalCores: navAny?.hardwareConcurrency,
    deviceMemoryGb: navAny?.deviceMemory,
    androidHw,
  });
  const profile = applyMobilePerfMode(baseProfile, getMobilePerfMode());

  const npu = new PlaykitNpuRuntime();
  if (opts?.initNpu !== false) {
    try {
      profile.npu = await Promise.race([
        npu.init({
          hasHexagonNpu: profile.npu.hexagonDetected,
          nnapiAvailable: profile.npu.nnapiAvailable,
          hasWebGpu: profile.gpu.hasWebGpu,
          socLabel: profile.npu.socLabel,
        }),
        new Promise<NpuCapabilities>((resolve) => setTimeout(() => resolve(profile.npu), 1500)),
      ]);
    } catch { /* keep deterministic SIMD fallback */ }
  }
  return { profile, npu };
}

/**
 * Proactive Thermal + NPU-Assisted 60 FPS Governor.
 * Steps internal scale smoothly BEFORE Snapdragon / Adreno hits thermal throttling, and
 * emits memory-pressure shedding callbacks when Android `onTrimMemory` or thermal spikes fire.
 */
export class ThermalFrameGovernor {
  scale: number;
  thermalStatus: ThermalLevel;
  thermalHeadroom: number;
  memoryPressure = 0;
  lastPredictedMs = 0;
  lastSpikeRisk = 0;

  private readonly history = new Float32Array(12);
  private histCount = 0;
  private lastStepAt = 0;
  private framesSincePredict = 0;
  private readonly memListeners = new Set<(severity: 'moderate' | 'critical') => void>();
  private readonly thermalListeners = new Set<(level: ThermalLevel, headroom: number) => void>();

  constructor(
    public profile: MobileFirstProfile,
    private readonly npu?: PlaykitNpuRuntime,
  ) {
    this.scale = profile.gpu.internalScaleStart;
    this.thermalStatus = profile.thermal.initialStatus;
    this.thermalHeadroom = profile.thermal.initialHeadroom;
    this.history.fill(profile.thermal.sustainedGpuBudgetMs);
  }

  /** Hot-swap the active silicon/performance profile (e.g. when the user toggles Mobile Performance Tune). */
  setProfile(nextProfile: MobileFirstProfile, resetScale = true): void {
    this.profile = nextProfile;
    if (resetScale) {
      this.scale = nextProfile.gpu.internalScaleStart;
    } else {
      this.scale = Math.max(nextProfile.gpu.internalScaleMin, Math.min(nextProfile.gpu.internalScaleMax, this.scale));
    }
    this.history.fill(nextProfile.thermal.sustainedGpuBudgetMs);
  }

  onMemoryPressure(cb: (severity: 'moderate' | 'critical') => void): () => void {
    this.memListeners.add(cb);
    return () => this.memListeners.delete(cb);
  }

  onThermalChange(cb: (level: ThermalLevel, headroom: number) => void): () => void {
    this.thermalListeners.add(cb);
    return () => this.thermalListeners.delete(cb);
  }

  updateThermal(level: ThermalLevel, headroom = -1): void {
    this.thermalStatus = level;
    if (headroom >= 0) this.thermalHeadroom = headroom;
    for (const cb of this.thermalListeners) {
      try { cb(level, this.thermalHeadroom); } catch { /* ignore */ }
    }
    if (level === 'severe' || level === 'critical') {
      this.notifyMemoryPressure('moderate');
    }
  }

  notifyMemoryPressure(severity: 'moderate' | 'critical'): void {
    this.memoryPressure = severity === 'critical' ? 1.0 : Math.max(this.memoryPressure, 0.65);
    for (const cb of this.memListeners) {
      try { cb(severity); } catch { /* ignore */ }
    }
  }

  /**
   * Feed one frame duration in ms. Returns a new internal render scale if an adjustment is advised,
   * or `null` when the current scale should remain locked (zero swapchain thrash).
   */
  recordFrame(frameMs: number, nowMs: number): number | null {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 180) return null;
    for (let i = 0; i < 11; i++) this.history[i] = this.history[i + 1];
    this.history[11] = frameMs;
    if (this.histCount < 12) this.histCount++;

    // Decay transient memory pressure slowly when frames are healthy
    if (this.memoryPressure > 0 && frameMs < this.profile.thermal.targetFrameMs) {
      this.memoryPressure = Math.max(0, this.memoryPressure - 0.002);
    }

    this.framesSincePredict++;
    if (this.histCount < 12 || this.framesSincePredict < 24) return null;
    if (nowMs - this.lastStepAt < 700) return null;
    this.framesSincePredict = 0;

    const thermalP = thermalLevelToPressure(this.thermalStatus, this.thermalHeadroom);
    const sustainedTarget = this.profile.thermal.sustainedGpuBudgetMs;
    const minS = this.profile.gpu.internalScaleMin;
    const maxS = this.profile.gpu.internalScaleMax;

    let delta = 0;
    if (this.npu) {
      const pred = this.npu.predictFrameDriftSync({
        frameHistoryMs: this.history,
        renderScale: this.scale,
        thermalPressure: thermalP,
        memoryPressure: this.memoryPressure,
        sustainedTargetMs: sustainedTarget,
      });
      this.lastPredictedMs = pred.predictedFrameMs;
      this.lastSpikeRisk = pred.spikeRisk;
      if (pred.predictedFrameMs > sustainedTarget * 1.12 || pred.spikeRisk > 0.68 || thermalP >= 0.55) {
        delta = Math.min(-0.04, pred.recommendedScaleDelta);
      } else if (pred.predictedFrameMs < sustainedTarget * 0.80 && pred.spikeRisk < 0.30 && thermalP < 0.25) {
        delta = Math.max(0.03, Math.min(0.05, pred.recommendedScaleDelta));
      }
    } else {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += this.history[i];
      const avg = sum / 12;
      this.lastPredictedMs = avg;
      if (avg > sustainedTarget * 1.12 || thermalP >= 0.55) delta = -0.06;
      else if (avg < sustainedTarget * 0.80 && thermalP < 0.25) delta = 0.04;
    }

    if (Math.abs(delta) < 0.025) return null;
    const next = Math.round(Math.max(minS, Math.min(maxS, this.scale + delta)) * 20) / 20;
    if (Math.abs(next - this.scale) < 0.02) return null;
    this.scale = next;
    this.lastStepAt = nowMs;
    return next;
  }
}

/**
 * Safe typed Capacitor bridge wrapper for Plajah's native Android `PlajahGameRuntime` and
 * `PlajahGamePackages` plugins. Gracefully no-ops in standard desktop & mobile browsers.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getCapacitorPlugin(name: string): any | null {
  if (typeof window === 'undefined') return null;
  for (const w of [window, window.parent, window.top]) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cap = (w as unknown as { Capacitor?: { Plugins?: Record<string, any> } })?.Capacitor;
      if (cap?.Plugins?.[name]) return cap.Plugins[name];
    } catch { /* cross-origin parent */ }
  }
  return null;
}

export interface InstalledGameBundleInfo {
  gameId: string;
  bundledInApk: boolean;
  bundledVersion?: string;
  bundledBuild?: number;
  installedUpdate: boolean;
  installedVersion?: string;
  installedBuild?: number;
  installedGroups: string[];
  diskBytes: number;
  activeSource: 'update' | 'apk' | 'web';
}

export interface GameUpdateCheckResult {
  gameId: string;
  updateAvailable: boolean;
  currentBuild: number;
  remoteBuild: number;
  remoteVersion: string;
  downloadBytes: number;
  reuseChunks: number;
  fetchChunks: number;
}

export const PlajahAndroidRuntimeBridge = {
  async getHardwareProfile(): Promise<AndroidHardwareSnapshot | null> {
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.getHardwareProfile) return readInjectedAndroidHardware();
    try {
      return (await plugin.getHardwareProfile()) as AndroidHardwareSnapshot;
    } catch {
      return readInjectedAndroidHardware();
    }
  },

  async enterGameSession(opts: { gameId: string; targetFps?: 60 | 120 | 30; lockLandscape?: boolean; immersive?: boolean }): Promise<void> {
    requestWindowsGamePriority(true, opts.gameId);
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.enterGameSession) return;
    try {
      await plugin.enterGameSession({
        gameId: opts.gameId,
        targetFps: opts.targetFps ?? 60,
        lockLandscape: opts.lockLandscape ?? false,
        immersive: opts.immersive ?? true,
      });
    } catch { /* ignore outside Android */ }
  },

  async setLoadingState(loading: boolean, gameplayActive = false): Promise<void> {
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.setLoadingState) return;
    try {
      await plugin.setLoadingState({ loading, gameplayActive });
    } catch { /* ignore */ }
  },

  reportFrameDurationNs(actualWorkNs: number): void {
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.reportFrameDuration) return;
    try {
      void plugin.reportFrameDuration({ durationNs: Math.max(100_000, Math.round(actualWorkNs)) });
    } catch { /* ignore */ }
  },

  async leaveGameSession(): Promise<void> {
    requestWindowsGamePriority(false);
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.leaveGameSession) return;
    try { await plugin.leaveGameSession(); } catch { /* ignore */ }
  },

  async setImmersive(immersive: boolean, lockLandscape?: boolean): Promise<boolean> {
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (!plugin?.setImmersive) return false;
    try {
      const payload: { immersive: boolean; lockLandscape?: boolean } = { immersive };
      if (typeof lockLandscape === 'boolean') payload.lockLandscape = lockLandscape;
      await plugin.setImmersive(payload);
      return true;
    } catch {
      return false;
    }
  },

  hapticPulse(kind: 'light' | 'medium' | 'heavy' | 'impact' = 'light'): void {
    const plugin = getCapacitorPlugin('PlajahGameRuntime');
    if (plugin?.hapticPulse) {
      try { void plugin.hapticPulse({ kind }); return; } catch { /* fallback to vibrate */ }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ms = kind === 'impact' ? 28 : kind === 'heavy' ? 18 : kind === 'medium' ? 10 : 6;
      try { navigator.vibrate(ms); } catch { /* ignore */ }
    }
  },

  async getInstalledBundle(gameId: string): Promise<InstalledGameBundleInfo | null> {
    const plugin = getCapacitorPlugin('PlajahGamePackages');
    if (!plugin?.getInstalledBundle) return null;
    try {
      return (await plugin.getInstalledBundle({ gameId })) as InstalledGameBundleInfo;
    } catch {
      return null;
    }
  },

  async checkForUpdate(gameId: string, manifestUrl: string): Promise<GameUpdateCheckResult | null> {
    const plugin = getCapacitorPlugin('PlajahGamePackages');
    if (!plugin?.checkForUpdate) return null;
    try {
      return (await plugin.checkForUpdate({ gameId, manifestUrl })) as GameUpdateCheckResult;
    } catch {
      return null;
    }
  },

  async installUpdate(opts: {
    gameId: string;
    manifestUrl: string;
    chunkBaseUrl: string;
    groups?: string[];
    wifiOnly?: boolean;
  }): Promise<{ ok: boolean; build?: number; version?: string; error?: string }> {
    const plugin = getCapacitorPlugin('PlajahGamePackages');
    if (!plugin?.installUpdate) return { ok: false, error: 'Android package manager unavailable' };
    try {
      return (await plugin.installUpdate(opts)) as { ok: boolean; build?: number; version?: string; error?: string };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Shared Mobile Performance Tune (Auto / Performance / Balanced / Quality)
// ─────────────────────────────────────────────────────────────────────────────

export type MobilePerfMode = 'auto' | 'performance' | 'balanced' | 'quality';

export const MOBILE_PERF_MODES: readonly MobilePerfMode[] = ['auto', 'performance', 'balanced', 'quality'];

export const MOBILE_PERF_LABELS: Record<MobilePerfMode, string> = {
  auto: 'Auto (Silicon)',
  performance: 'Performance (Max FPS & Cool)',
  balanced: 'Balanced (60 FPS)',
  quality: 'Quality (High Detail)',
};

const MOBILE_PERF_STORAGE_KEY = 'plajah.mobilePerf';

function parseMobilePerfMode(raw: string | null | undefined): MobilePerfMode | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'auto' || v === 'performance' || v === 'balanced' || v === 'quality') return v;
  if (v === 'perf' || v === 'battery' || v === 'low' || v === 'fast') return 'performance';
  if (v === 'med' || v === 'medium') return 'balanced';
  if (v === 'high' || v === 'ultra') return 'quality';
  return null;
}

export function getMobilePerfMode(search?: string): MobilePerfMode {
  try {
    const qs = new URLSearchParams(search ?? (typeof location !== 'undefined' ? location.search : ''));
    const fromUrl = parseMobilePerfMode(qs.get('mperf'));
    if (fromUrl) return fromUrl;
  } catch { /* ignore */ }
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = parseMobilePerfMode(localStorage.getItem(MOBILE_PERF_STORAGE_KEY));
      if (saved) return saved;
    }
  } catch { /* private mode */ }
  return 'auto';
}

export function setMobilePerfMode(mode: MobilePerfMode): MobilePerfMode {
  const valid = parseMobilePerfMode(mode) ?? 'auto';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MOBILE_PERF_STORAGE_KEY, valid);
    }
  } catch { /* private mode */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('plajah:mobile-perf-change', { detail: { mode: valid } }));
  }
  return valid;
}

export function cycleMobilePerfMode(current: MobilePerfMode = getMobilePerfMode()): MobilePerfMode {
  const idx = MOBILE_PERF_MODES.indexOf(current);
  const next = MOBILE_PERF_MODES[(idx + 1) % MOBILE_PERF_MODES.length];
  return setMobilePerfMode(next);
}

/**
 * Applies the player's Mobile / Phone Performance Tune preset on top of a silicon-detected
 * `MobileFirstProfile` without mutating the base profile.
 *
 * - `auto`: leaves the silicon-detected budgets untouched.
 * - `performance`: locks phones & mobile browsers to cool 60 FPS (lower pixel cap, direct TBDR post,
 *   lean shaders, stride-3 shadows, lighter vegetation/traffic, tighter sustained GPU budget).
 * - `balanced`: mobile 60 FPS sweet spot (crisp dynamic res, single-pass post, shadow stride 2).
 * - `quality`: raises flagship mobile resolution, shadow clarity, and detail while preserving thermal safety.
 */
export function applyMobilePerfMode(profile: MobileFirstProfile, mode: MobilePerfMode = 'auto'): MobileFirstProfile {
  if (mode === 'auto') return profile;
  const mobile = profile.isMobile;

  if (mode === 'performance') {
    return {
      ...profile,
      perfTier: mobile ? 'low' : profile.perfTier === 'high' ? 'mid' : 'low',
      qualityTier: 'low',
      gpu: {
        ...profile.gpu,
        maxPixelRatio: Math.min(profile.gpu.maxPixelRatio, mobile ? 1.0 : 1.25),
        maxRenderPixels: Math.min(profile.gpu.maxRenderPixels, mobile ? 860_000 : 1_650_000),
        internalScaleMin: Math.min(profile.gpu.internalScaleMin, 0.50),
        internalScaleStart: Math.min(profile.gpu.internalScaleStart, mobile ? 0.68 : 0.78),
        internalScaleMax: Math.min(profile.gpu.internalScaleMax, mobile ? 0.84 : 0.94),
        shadowMapSize: Math.min(profile.gpu.shadowMapSize || 512, mobile ? 512 : 1024),
        shadowCascades: 1,
        shadowStride: Math.max(profile.gpu.shadowStride, mobile ? 3 : 2),
        maxAnisotropy: Math.min(profile.gpu.maxAnisotropy, 2),
        tbdrPostMode: 'direct',
        leanShaders: true,
        allowNormalMaps: !mobile && profile.gpu.allowNormalMaps,
      },
      memory: {
        ...profile.memory,
        maxParkedCars: Math.max(6, Math.round(profile.memory.maxParkedCars * 0.55)),
        maxTrafficCars: Math.max(4, Math.round(profile.memory.maxTrafficCars * 0.6)),
        vegetationQuality: Math.min(profile.memory.vegetationQuality, mobile ? 0.45 : 0.65),
        treeQuality: Math.min(profile.memory.treeQuality, mobile ? 0.45 : 0.65),
        grassQuality: Math.min(profile.memory.grassQuality, mobile ? 0.25 : 0.5),
      },
      thermal: {
        ...profile.thermal,
        targetFps: 60,
        targetFrameMs: 16.7,
        sustainedGpuBudgetMs: Math.min(profile.thermal.sustainedGpuBudgetMs, 11.8),
      },
    };
  }

  if (mode === 'balanced') {
    return {
      ...profile,
      perfTier: mobile ? (profile.perfTier === 'low' ? 'low' : 'mid') : profile.perfTier === 'high' ? 'mid' : profile.perfTier,
      qualityTier: 'medium',
      gpu: {
        ...profile.gpu,
        maxPixelRatio: Math.min(profile.gpu.maxPixelRatio, mobile ? 1.25 : 1.5),
        maxRenderPixels: Math.min(profile.gpu.maxRenderPixels, mobile ? 1_250_000 : 2_400_000),
        internalScaleMin: Math.min(profile.gpu.internalScaleMin, 0.56),
        internalScaleStart: Math.min(profile.gpu.internalScaleStart, mobile ? 0.78 : 0.88),
        internalScaleMax: Math.min(profile.gpu.internalScaleMax, mobile ? 0.95 : 1.0),
        shadowMapSize: mobile ? Math.min(Math.max(profile.gpu.shadowMapSize, 768), 1024) : Math.min(profile.gpu.shadowMapSize, 2048),
        shadowCascades: mobile ? 1 : Math.min(profile.gpu.shadowCascades, 2),
        shadowStride: Math.max(profile.gpu.shadowStride, mobile ? 2 : 1),
        maxAnisotropy: Math.min(profile.gpu.maxAnisotropy, 4),
        tbdrPostMode: mobile ? 'single-pass-lut' : profile.gpu.tbdrPostMode,
        leanShaders: mobile ? profile.perfTier === 'low' : false,
      },
      memory: {
        ...profile.memory,
        vegetationQuality: Math.min(profile.memory.vegetationQuality, mobile ? 0.72 : 0.85),
        treeQuality: Math.min(profile.memory.treeQuality, mobile ? 0.75 : 0.85),
        grassQuality: Math.min(profile.memory.grassQuality, mobile ? 0.55 : 0.75),
      },
      thermal: {
        ...profile.thermal,
        targetFps: 60,
        targetFrameMs: 16.7,
        sustainedGpuBudgetMs: Math.min(profile.thermal.sustainedGpuBudgetMs, 13.4),
      },
    };
  }

  // mode === 'quality'
  return {
    ...profile,
    perfTier: mobile ? (profile.perfTier === 'low' ? 'mid' : profile.perfTier) : 'high',
    qualityTier: mobile ? 'high' : profile.qualityTier === 'ultra' ? 'ultra' : 'high',
    gpu: {
      ...profile.gpu,
      maxPixelRatio: Math.max(profile.gpu.maxPixelRatio, mobile ? 1.65 : 2.0),
      maxRenderPixels: Math.max(profile.gpu.maxRenderPixels, mobile ? 2_100_000 : 4_200_000),
      internalScaleMin: Math.max(profile.gpu.internalScaleMin, mobile ? 0.68 : 0.78),
      internalScaleStart: Math.max(profile.gpu.internalScaleStart, mobile ? 0.90 : 1.0),
      internalScaleMax: 1.0,
      shadowMapSize: Math.max(profile.gpu.shadowMapSize, mobile ? 1536 : 2048),
      shadowCascades: Math.max(profile.gpu.shadowCascades, mobile ? 2 : 3),
      shadowStride: 1,
      maxAnisotropy: Math.max(profile.gpu.maxAnisotropy, 8),
      tbdrPostMode: 'full',
      leanShaders: false,
      allowNormalMaps: true,
      allowV4Buildings: true,
    },
    memory: {
      ...profile.memory,
      vegetationQuality: Math.max(profile.memory.vegetationQuality, mobile ? 0.9 : 1.0),
      treeQuality: Math.max(profile.memory.treeQuality, mobile ? 0.9 : 1.0),
      grassQuality: Math.max(profile.memory.grassQuality, mobile ? 0.8 : 1.0),
    },
    thermal: {
      ...profile.thermal,
      sustainedGpuBudgetMs: Math.max(profile.thermal.sustainedGpuBudgetMs, 14.4),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Unified Game Fullscreen & Android Immersive Controller (Browser + Iframe + APK)
// ─────────────────────────────────────────────────────────────────────────────

let _virtualFullscreen = false;
let _parentFullscreen: boolean | null = null;
let _fsListenersWired = false;
const _fsCallbacks = new Set<(active: boolean) => void>();

function nativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

function notifyFullscreenListeners(): void {
  const active = isGameFullscreen();
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('plajah-fullscreen', active);
    document.documentElement.dataset.plajahFullscreen = active ? '1' : '0';
  }
  for (const cb of _fsCallbacks) {
    try { cb(active); } catch { /* ignore */ }
  }
}

function ensureFullscreenListeners(): void {
  if (_fsListenersWired || typeof window === 'undefined' || typeof document === 'undefined') return;
  _fsListenersWired = true;
  document.addEventListener('fullscreenchange', notifyFullscreenListeners);
  document.addEventListener('webkitfullscreenchange', notifyFullscreenListeners);
  window.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { type?: string; active?: boolean } | null;
    if (d?.type === 'plajah.fullscreen.state' && typeof d.active === 'boolean') {
      _parentFullscreen = d.active;
      notifyFullscreenListeners();
    }
  });
}

/** True when the game is in native browser fullscreen, host-frame fullscreen, Android immersive, or mobile fallback fullscreen. */
export function isGameFullscreen(): boolean {
  if (nativeFullscreenElement()) return true;
  if (_parentFullscreen !== null) return _parentFullscreen;
  return _virtualFullscreen;
}

export function onGameFullscreenChange(cb: (active: boolean) => void): () => void {
  ensureFullscreenListeners();
  _fsCallbacks.add(cb);
  return () => _fsCallbacks.delete(cb);
}

/**
 * Enters or exits fullscreen cleanly across:
 *   1. Native Android Capacitor app (`PlajahGameRuntime.setImmersive`)
 *   2. Standard & Mobile Browsers (`requestFullscreen({ navigationUI: 'hide' })` + webkit fallback)
 *   3. Plajah host iframes (`plajah.fullscreen.toggle` parent bridge so the whole host frame goes fullscreen)
 *   4. iOS Safari fallback (hides browser chrome via scroll + `html.plajah-fullscreen` class)
 */
export async function setGameFullscreen(want: boolean, opts?: { lockLandscape?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  ensureFullscreenListeners();
  const client = detectMobileBrowserClient();

  // 1. Android Capacitor native immersive mode
  if (client.isAndroidApp) {
    const ok = await PlajahAndroidRuntimeBridge.setImmersive(want, opts?.lockLandscape);
    if (ok) {
      _virtualFullscreen = want;
      notifyFullscreenListeners();
      return want;
    }
  }

  // 2. Embedded inside a same-origin Plajah host frame: ask the parent frame to fullscreen the whole game container
  if (window.parent !== window) {
    try {
      window.parent.postMessage({ type: 'plajah.fullscreen.set', want, lockLandscape: Boolean(opts?.lockLandscape) }, window.location.origin);
    } catch { /* cross-origin parent */ }
  }

  // 3. Native Fullscreen API (desktop & Android Chrome / Edge / Firefox / Samsung Internet)
  const doc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    webkitFullscreenEnabled?: boolean;
  };
  const root = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };

  try {
    if (want) {
      if (typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen({ navigationUI: 'hide' });
        if (opts?.lockLandscape) {
          try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape'); } catch { /* optional */ }
        }
        _virtualFullscreen = true;
        notifyFullscreenListeners();
        return true;
      }
      if (typeof root.webkitRequestFullscreen === 'function') {
        await Promise.resolve(root.webkitRequestFullscreen());
        _virtualFullscreen = true;
        notifyFullscreenListeners();
        return true;
      }
    } else {
      if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (nativeFullscreenElement() && typeof doc.webkitExitFullscreen === 'function') {
        await Promise.resolve(doc.webkitExitFullscreen());
      }
      try { (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.(); } catch { /* optional */ }
      _virtualFullscreen = false;
      notifyFullscreenListeners();
      return false;
    }
  } catch {
    // Fall through to parent-frame or iOS Safari mobile chrome-hide fallback
  }

  // 4. iOS Safari / restricted iframe fallback: collapse mobile address bar and toggle fullscreen state cleanly
  _virtualFullscreen = want;
  if (want) {
    try { window.scrollTo(0, 1); } catch { /* ignore */ }
  }
  notifyFullscreenListeners();
  return isGameFullscreen();
}

export async function toggleGameFullscreen(opts?: { lockLandscape?: boolean }): Promise<boolean> {
  return setGameFullscreen(!isGameFullscreen(), opts);
}

/**
 * Wires any menu/HUD button to toggle fullscreen and stay synced with fullscreen state changes.
 * Returns a cleanup function.
 */
export function bindFullscreenButton(
  btn: HTMLElement | null,
  opts?: { enterLabel?: string; exitLabel?: string; lockLandscape?: boolean; onAfterToggle?: (active: boolean) => void },
): () => void {
  if (!btn) return () => undefined;
  const enterLabel = opts?.enterLabel ?? '⛶ FULL SCREEN';
  const exitLabel = opts?.exitLabel ?? '✕ EXIT FULL SCREEN';
  const sync = (active = isGameFullscreen()): void => {
    btn.textContent = active ? exitLabel : enterLabel;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('is-fullscreen', active);
  };
  const onClick = (e: Event): void => {
    e.preventDefault();
    PlajahAndroidRuntimeBridge.hapticPulse('light');
    void toggleGameFullscreen({ lockLandscape: opts?.lockLandscape }).then((active) => {
      sync(active);
      opts?.onAfterToggle?.(active);
    });
  };
  btn.addEventListener('click', onClick);
  const off = onGameFullscreenChange((active) => sync(active));
  sync();
  return () => {
    btn.removeEventListener('click', onClick);
    off();
  };
}

// ============================================================================
// UNIFIED INPUT-MODE DETECTOR (Touch ↔ Keyboard/Mouse ↔ Gamepad) & PORTRAIT FOV
// ============================================================================

export type PlajahInputMode = 'touch' | 'kbm' | 'gamepad';

export interface InputModeHandle {
  readonly mode: PlajahInputMode;
  setMode(mode: PlajahInputMode): void;
  onChange(cb: (mode: PlajahInputMode) => void): () => void;
  dispose(): void;
}

const INPUT_MODE_IGNORE_CODES = new Set([
  '',
  'Unidentified',
  'AudioVolumeUp',
  'AudioVolumeDown',
  'AudioVolumeMute',
  'BrightnessUp',
  'BrightnessDown',
  'BrowserBack',
  'GoBack',
  'MediaPlayPause',
  'MediaTrackNext',
  'MediaTrackPrevious',
]);

let _activeInputMode: PlajahInputMode = 'kbm';
let _singletonInputDetector: InputModeHandle | null = null;
const _inputModeListeners = new Set<(mode: PlajahInputMode) => void>();

/** Returns the live active input paradigm across the page ('touch' | 'kbm' | 'gamepad'). */
export function getActiveInputMode(): PlajahInputMode {
  return _activeInputMode;
}

/**
 * Computes a comfortable vertical FOV (degrees) when a 3D viewport rotates into portrait (`aspect < 1`),
 * keeping side-lane and flanking visibility readable without extreme fisheye distortion.
 * In landscape (`aspect >= 1`), returns `baseFovDeg` unchanged.
 */
export function computeAdaptiveFov(baseFovDeg: number, aspect: number, maxPortraitFovDeg = 78): number {
  if (!Number.isFinite(aspect) || aspect >= 1.0) return baseFovDeg;
  const clampedAspect = Math.max(0.42, aspect);
  const halfBaseRad = (baseFovDeg * Math.PI) / 360;
  const fullHorizontalMatch = (2 * Math.atan(Math.tan(halfBaseRad) / clampedAspect) * 180) / Math.PI;
  const blended = baseFovDeg + (fullHorizontalMatch - baseFovDeg) * 0.65;
  return Math.min(maxPortraitFovDeg, Math.max(baseFovDeg, blended));
}

function detectInitialInputMode(): PlajahInputMode {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'kbm';
  const client = detectMobileBrowserClient();
  if (client.isTv) return 'gamepad';
  try {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (p && p.connected) return 'gamepad';
    }
  } catch { /* ignore */ }
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const anyFine = typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches;
  if (client.isMobile || (coarse && !anyFine)) return 'touch';
  return 'kbm';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function applyInputModeClasses(mode: PlajahInputMode): void {
  if (typeof document === 'undefined') return;
  const rootEl = document.documentElement;
  rootEl.dataset.plajahInputMode = mode;
  rootEl.classList.toggle('plajah-input-touch', mode === 'touch');
  rootEl.classList.toggle('plajah-input-kbm', mode === 'kbm');
  rootEl.classList.toggle('plajah-input-pad', mode === 'gamepad');
  // Keep legacy classes synchronized so all Plajah games hide keyboard hints cleanly on touch mobile
  rootEl.classList.toggle('plajah-touch', mode === 'touch');
  rootEl.classList.toggle('touch', mode === 'touch');
  rootEl.classList.toggle('pad', mode === 'gamepad');
}

/**
 * Installs Plajah's unified live input-mode detector across Touch Mobile, Physical Keyboard/Mouse,
 * and Hardware Gamepad. On touch mobile devices, PC/keyboard UI hints stay hidden (`html.plajah-input-touch`)
 * until a real physical keyboard or mouse is connected and used.
 */
export function installInputModeDetector(opts?: { initialMode?: PlajahInputMode }): InputModeHandle {
  if (_singletonInputDetector) {
    if (opts?.initialMode) _singletonInputDetector.setMode(opts.initialMode);
    return _singletonInputDetector;
  }

  _activeInputMode = opts?.initialMode ?? detectInitialInputMode();

  if (typeof document !== 'undefined' && !document.getElementById('plajah-input-mode-css')) {
    const st = document.createElement('style');
    st.id = 'plajah-input-mode-css';
    st.textContent = `
      html.plajah-input-touch .plajah-kbm-only,
      html.plajah-input-touch .keyonly,
      html.plajah-input-touch .ma-hint-desktop {
        display: none !important;
      }
      html.plajah-input-pad .plajah-kbm-only,
      html.plajah-input-pad .keyonly {
        display: none !important;
      }
      html.plajah-input-kbm .plajah-touch-only,
      html.plajah-input-pad .plajah-touch-only {
        display: none !important;
      }
      html.plajah-input-kbm .plajah-pad-only,
      html.plajah-input-touch .plajah-pad-only {
        display: none !important;
      }
    `;
    document.head.appendChild(st);
  }
  applyInputModeClasses(_activeInputMode);

  const setMode = (next: PlajahInputMode): void => {
    if (next === _activeInputMode) {
      applyInputModeClasses(next);
      return;
    }
    _activeInputMode = next;
    applyInputModeClasses(next);
    for (const cb of _inputModeListeners) {
      try { cb(next); } catch { /* ignore subscriber error */ }
    }
  };

  let lastMouseX = -1;
  let lastMouseY = -1;
  let padTimer = 0;

  const onPointerDown = (e: PointerEvent): void => {
    if (!e.isTrusted) return;
    if (e.pointerType === 'touch') {
      setMode('touch');
    } else if (e.pointerType === 'mouse') {
      setMode('kbm');
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!e.isTrusted || e.pointerType !== 'mouse') return;
    if (lastMouseX < 0) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      return;
    }
    const dist = Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY);
    if (dist >= 4) {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      setMode('kbm');
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    // Only a trusted physical keyboard press outside text inputs (ignoring mobile soft keyboards) switches to KBM
    if (!e.isTrusted) return;
    if (isEditableTarget(e.target)) return;
    if (!e.code || INPUT_MODE_IGNORE_CODES.has(e.code) || e.key === 'Unidentified') return;
    setMode('kbm');
  };

  const onGamepadConnected = (): void => {
    setMode('gamepad');
  };

  const onGamepadDisconnected = (): void => {
    try {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      for (const p of pads) {
        if (p && p.connected) return;
      }
    } catch { /* ignore */ }
    const client = detectMobileBrowserClient();
    setMode(client.isMobile ? 'touch' : 'kbm');
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
    window.addEventListener('gamepadconnected', onGamepadConnected);
    window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
    // Lightweight poll to detect active hardware gamepad buttons/sticks even if already paired pre-boot
    padTimer = window.setInterval(() => {
      if (_activeInputMode === 'gamepad') return;
      try {
        const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
        for (const p of pads) {
          if (!p || !p.connected) continue;
          const active = p.buttons.some((b) => b.pressed || b.value > 0.45) || p.axes.some((a) => Math.abs(a) > 0.45);
          if (active) {
            setMode('gamepad');
            return;
          }
        }
      } catch { /* ignore */ }
    }, 250);
  }

  const handle: InputModeHandle = {
    get mode() { return _activeInputMode; },
    setMode,
    onChange(cb: (mode: PlajahInputMode) => void) {
      _inputModeListeners.add(cb);
      return () => { _inputModeListeners.delete(cb); };
    },
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('gamepadconnected', onGamepadConnected);
        window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
        if (padTimer) window.clearInterval(padTimer);
      }
      _inputModeListeners.clear();
      _singletonInputDetector = null;
    },
  };
  _singletonInputDetector = handle;
  return handle;
}

/**
 * Installs Plajah's unified Mobile Viewport, Safe-Area, Touch Ergonomics,
 * Portrait/Landscape Orientation Classes, Input-Mode Paradigm Detector,
 * Fullscreen Sync, Thermal & Memory Lifecycle hooks.
 * Call once at boot in every Plajah game (browser and APK alike).
 */
export function installMobileViewportStandard(opts?: {
  governor?: ThermalFrameGovernor | null;
  gameId?: string;
  lockLandscapeInApp?: boolean;
}): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => undefined;
  ensureFullscreenListeners();

  // 1. Ensure edge-to-edge safe-area viewport without accidental double-tap / pinch zoom
  let vp = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!vp) {
    vp = document.createElement('meta');
    vp.name = 'viewport';
    document.head.appendChild(vp);
  }
  if (!vp.content.includes('viewport-fit=cover')) {
    vp.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  }

  // 2. Inject non-intrusive mobile-first & touch-menu CSS hygiene once
  if (!document.getElementById('plajah-mobile-standard-css')) {
    const st = document.createElement('style');
    st.id = 'plajah-mobile-standard-css';
    st.textContent = `
      :root {
        --pj-safe-top: env(safe-area-inset-top, 0px);
        --pj-safe-right: env(safe-area-inset-right, 0px);
        --pj-safe-bottom: env(safe-area-inset-bottom, 0px);
        --pj-safe-left: env(safe-area-inset-left, 0px);
      }
      html, body {
        overscroll-behavior: none;
        -webkit-tap-highlight-color: transparent;
        height: 100%;
      }
      canvas {
        touch-action: none;
        -webkit-user-select: none;
        user-select: none;
      }
      button, a, select, input, summary, [role="button"] {
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
      }
      html.plajah-touch button,
      html.plajah-touch select,
      html.plajah-touch [role="button"] {
        min-height: 40px;
      }
      html.plajah-touch input[type="range"] {
        min-height: 36px;
        touch-action: pan-x;
      }
      html.plajah-touch input[type="checkbox"] {
        min-width: 22px;
        min-height: 22px;
      }
    `;
    document.head.appendChild(st);
  }

  const client = detectMobileBrowserClient();
  const rootEl = document.documentElement;
  rootEl.dataset.plajahMobile = client.isMobile ? '1' : '0';
  rootEl.dataset.plajahAndroidApp = client.isAndroidApp ? '1' : '0';
  rootEl.classList.toggle('plajah-mobile', client.isMobile);
  rootEl.classList.toggle('plajah-android-app', client.isAndroidApp);

  // Live Touch ↔ KBM ↔ Gamepad detector (hides PC/keyboard UI on touch mobile until physical KBM connects)
  installInputModeDetector();

  const syncViewportClass = (): void => {
    const portrait = window.innerHeight > window.innerWidth;
    const landscapePhone = !portrait && window.innerHeight <= 520;
    rootEl.classList.toggle('plajah-portrait', portrait);
    rootEl.classList.toggle('plajah-landscape', !portrait);
    rootEl.classList.toggle('plajah-landscape-phone', landscapePhone);
  };
  syncViewportClass();
  window.addEventListener('resize', syncViewportClass, { passive: true });
  window.addEventListener('orientationchange', syncViewportClass, { passive: true });

  if (client.xbox) {
    installXboxBrowserStandard(client.xbox);
    rootEl.dataset.plajahXbox = client.xbox;
  }
  if (client.playStation) {
    installPlayStationBrowserStandard(client.playStation);
    rootEl.dataset.plajahPlaystation = client.playStation;
  }
  if (client.fireOs) {
    installFireTvBrowserStandard(client.fireOs);
    rootEl.dataset.plajahFireOs = client.fireOs;
  }
  if (client.smartTv) {
    installSmartTvBrowserStandard(client.smartTv);
    rootEl.dataset.plajahSmartTv = client.smartTv;
  }
  if (client.quest) {
    rootEl.classList.add('plajah-quest', `quest-${client.quest}`);
    rootEl.dataset.plajahQuest = client.quest;
  }

  // 3. Wire Android native thermal & memory-pressure events into the shared governor
  const onThermal = (ev: Event): void => {
    const detail = (ev as CustomEvent<{ status?: ThermalLevel; headroom?: number }>).detail;
    if (detail?.status) opts?.governor?.updateThermal(detail.status, detail.headroom ?? -1);
  };
  const onMem = (ev: Event): void => {
    const detail = (ev as CustomEvent<{ severity?: 'moderate' | 'critical' }>).detail;
    opts?.governor?.notifyMemoryPressure(detail?.severity === 'critical' ? 'critical' : 'moderate');
  };
  const onVis = (): void => {
    if (document.visibilityState === 'hidden' && client.isMobile) {
      opts?.governor?.notifyMemoryPressure('moderate');
    }
  };
  const onHostRuntimeMsg = (e: MessageEvent): void => {
    if (e.origin !== window.location.origin) return;
    const d = e.data as { type?: string; eventName?: string; detail?: Record<string, unknown> } | null;
    if (d?.type !== 'plajah.runtime.event' || !d.eventName) return;
    if (d.eventName === 'plajah:thermal-change') {
      const status = d.detail?.status as ThermalLevel | undefined;
      const headroom = typeof d.detail?.headroom === 'number' ? d.detail.headroom : -1;
      if (status) opts?.governor?.updateThermal(status, headroom);
    } else if (d.eventName === 'plajah:memory-pressure') {
      const sev = d.detail?.severity === 'critical' ? 'critical' : 'moderate';
      opts?.governor?.notifyMemoryPressure(sev);
    }
  };
  window.addEventListener('plajah:thermal-change', onThermal);
  window.addEventListener('plajah:memory-pressure', onMem);
  window.addEventListener('message', onHostRuntimeMsg);
  document.addEventListener('visibilitychange', onVis);

  if (client.isAndroidApp && opts?.gameId) {
    _virtualFullscreen = true;
    notifyFullscreenListeners();
    void PlajahAndroidRuntimeBridge.enterGameSession({
      gameId: opts.gameId,
      targetFps: 60,
      lockLandscape: Boolean(opts.lockLandscapeInApp),
      immersive: true,
    });
  }

  return () => {
    window.removeEventListener('resize', syncViewportClass);
    window.removeEventListener('orientationchange', syncViewportClass);
    window.removeEventListener('plajah:thermal-change', onThermal);
    window.removeEventListener('plajah:memory-pressure', onMem);
    window.removeEventListener('message', onHostRuntimeMsg);
    document.removeEventListener('visibilitychange', onVis);
    if (client.isAndroidApp && opts?.gameId) {
      void PlajahAndroidRuntimeBridge.leaveGameSession();
    }
  };
}
