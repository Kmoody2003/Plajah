export type XrChipClass =
  | 'qualcomm-xr2p-gen2'
  | 'qualcomm-xr2-gen2'
  | 'qualcomm-xr2-gen1'
  | 'qualcomm-ar-xr-lite'
  | 'qualcomm-adreno-8xx'
  | 'qualcomm-adreno-7xx'
  | 'qualcomm-adreno-6xx'
  | 'qualcomm-adreno-x'
  | 'arm-mali-immortalis'
  | 'samsung-xclipse'
  | 'apple-silicon'
  | 'desktop-igpu'
  | 'desktop-dgpu'
  | 'software';

export type XrTextureFormat = 'astc' | 'bc7' | 'etc2' | 'rgba';

export interface XrHardwareProbeInput {
  gpuRenderer?: string;
  gpuVendor?: string;
  gpuArchitecture?: string;
  socModel?: string;
  deviceModel?: string;
  hasWebGpu?: boolean;
  hasGpuBinding?: boolean;
  hasXrVr?: boolean;
  hasXrAr?: boolean;
  webGpuFeatures?: Iterable<string>;
  webglExtensions?: Iterable<string>;
  maxSamples?: number;
  maxAnisotropy?: number;
  logicalCores?: number;
  deviceMemoryGb?: number;
  isMobileFormFactor?: boolean;
  /** Explicit chip class override (e.g. from `?xrchip=qualcomm-xr2-gen2`). */
  chipOverride?: XrChipClass | null;
}

export interface XrHardwareProfile {
  chipClass: XrChipClass;
  label: string;
  isQualcomm: boolean;
  isQualcommXr: boolean;
  isAdreno: boolean;
  /** Tile-Based Deferred Renderer (Adreno, Mali/Immortalis, Apple): avoid extra full-size targets & resolves. */
  isTbdr: boolean;
  isStandaloneHeadset: boolean;
  gpuRaw: string;
  /** Coarse engine tier compatible with Apex/Playkit `window.perfTier`. */
  perfTier: 'low' | 'mid' | 'high';
  /** Graphics pipeline & Qualcomm TBDR tuning directives. */
  tbdr: {
    /** Apply tone mapping + Linear->sRGB inside material output so zero extra full-size target is allocated. */
    inlineOutputTransform: boolean;
    /** 4x MSAA stays inside on-chip GMEM tile memory when there is no extra post-processing resolve. */
    msaaSamples: 0 | 2 | 4;
    /** Prefer OVR_multiview2 on WebGL2 to halve draw-call and vertex submission cost. */
    preferMultiview: boolean;
    /** Use shader-f16 where supported (2x ALU throughput on Adreno 7xx/8xx/XR2 Gen 2). */
    preferShaderF16: boolean;
    /** Never enable multi-pass screen-space post-processing in XR on this chip. */
    zeroPostProcessingInXr: boolean;
    preferredTextureFormat: XrTextureFormat;
    maxAnisotropy: number;
    maxShadowMapSize: number;
  };
  /** Frame & geometry budgets (both eyes counted in XR). */
  budget: {
    targetHz: 60 | 72 | 90 | 120;
    xrTargetHz: 60 | 72 | 90;
    cpuBudgetMs: number;
    maxDrawCalls: number;
    maxTriangles: number;
    textureMemoryMb: number;
    /** Base framebuffer scale factor (chosen before entering session; minimum floor 0.80). */
    defaultRenderScale: number;
    minRenderScale: number;
    /** Default fixed foveation on WebGL2 and WebGPU (WebGPU foveation starts conservative). */
    defaultFoveationWebGL: number;
    defaultFoveationWebGPU: number;
    /** Flat-screen DPR and pixel caps so regular Snapdragon / mobile chips never thermal-throttle. */
    maxFlatPixelRatio: number;
    maxFlatRenderPixels: number;
    /** Recommended worker concurrency cap so Snapdragon big.LITTLE doesn't starve the render thread. */
    workerPoolCap: number;
  };
  /** Cinema / 180 / 360 / 3D-movie view-mode capture budgets. */
  cinema: {
    /** Per-eye width for stereo-2D (3D movie) and 180° curved cinema render targets. */
    stereoEyeWidth: number;
    stereoEyeHeight: number;
    /** Per-face cube resolution for live 360° capture. */
    cube360FaceSize: number;
    /** Cube faces updated per frame in live 360° mode (2 on TBDR XR/mobile, 6 on dGPU). */
    cube360FacesPerFrame: 2 | 3 | 6;
    /** Default stereoscopic depth strength in [0, 1] for 3D-movie mode. */
    defaultDepthStrength: number;
  };
  capabilities: {
    hasWebGpu: boolean;
    hasShaderF16: boolean;
    hasAstc: boolean;
    hasBc: boolean;
    hasEtc2: boolean;
    hasMultiview: boolean;
    hasMsaaRtt: boolean;
  };
}

const VALID_CHIP_CLASSES: ReadonlySet<XrChipClass> = new Set<XrChipClass>([
  'qualcomm-xr2p-gen2',
  'qualcomm-xr2-gen2',
  'qualcomm-xr2-gen1',
  'qualcomm-ar-xr-lite',
  'qualcomm-adreno-8xx',
  'qualcomm-adreno-7xx',
  'qualcomm-adreno-6xx',
  'qualcomm-adreno-x',
  'arm-mali-immortalis',
  'samsung-xclipse',
  'apple-silicon',
  'desktop-igpu',
  'desktop-dgpu',
  'software',
]);

export function parseChipOverride(search?: string): XrChipClass | null {
  const raw =
    search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!raw) return null;
  const val = (new URLSearchParams(raw).get('xrchip') ?? '')
    .trim()
    .toLowerCase() as XrChipClass;
  return VALID_CHIP_CLASSES.has(val) ? val : null;
}

interface ChipPreset {
  label: string;
  isQualcomm: boolean;
  isQualcommXr: boolean;
  isAdreno: boolean;
  isTbdr: boolean;
  isStandaloneHeadset: boolean;
  perfTier: 'low' | 'mid' | 'high';
  msaaSamples: 0 | 2 | 4;
  maxAnisotropy: number;
  maxShadowMapSize: number;
  targetHz: 60 | 72 | 90 | 120;
  xrTargetHz: 60 | 72 | 90;
  cpuBudgetMs: number;
  maxDrawCalls: number;
  maxTriangles: number;
  textureMemoryMb: number;
  defaultRenderScale: number;
  defaultFoveationWebGL: number;
  defaultFoveationWebGPU: number;
  maxFlatPixelRatio: number;
  maxFlatRenderPixels: number;
  workerPoolCap: number;
  stereoEyeWidth: number;
  stereoEyeHeight: number;
  cube360FaceSize: number;
  cube360FacesPerFrame: 2 | 3 | 6;
}

const CHIP_PRESETS: Record<XrChipClass, ChipPreset> = {
  'qualcomm-xr2p-gen2': {
    label: 'Qualcomm Snapdragon XR2+ Gen 2 (Adreno 740 XR+)',
    isQualcomm: true,
    isQualcommXr: true,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: true,
    perfTier: 'high',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 90,
    xrTargetHz: 72,
    cpuBudgetMs: 6.5,
    maxDrawCalls: 240,
    maxTriangles: 900_000,
    textureMemoryMb: 512,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.35,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 2.0,
    maxFlatRenderPixels: 2_304_000,
    workerPoolCap: 4,
    stereoEyeWidth: 1440,
    stereoEyeHeight: 810,
    cube360FaceSize: 512,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-xr2-gen2': {
    label: 'Qualcomm Snapdragon XR2 Gen 2 (Adreno 740 XR)',
    isQualcomm: true,
    isQualcommXr: true,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: true,
    perfTier: 'mid',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 72,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 200,
    maxTriangles: 750_000,
    textureMemoryMb: 400,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.5,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 1.75,
    maxFlatRenderPixels: 2_073_600,
    workerPoolCap: 4,
    stereoEyeWidth: 1280,
    stereoEyeHeight: 720,
    cube360FaceSize: 384,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-xr2-gen1': {
    label: 'Qualcomm Snapdragon XR2 Gen 1 (Adreno 650 XR)',
    isQualcomm: true,
    isQualcommXr: true,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: true,
    perfTier: 'low',
    msaaSamples: 4,
    maxAnisotropy: 2,
    maxShadowMapSize: 512,
    targetHz: 72,
    xrTargetHz: 72,
    cpuBudgetMs: 6.5,
    maxDrawCalls: 140,
    maxTriangles: 450_000,
    textureMemoryMb: 280,
    defaultRenderScale: 0.9,
    defaultFoveationWebGL: 0.75,
    defaultFoveationWebGPU: 0.5,
    maxFlatPixelRatio: 1.5,
    maxFlatRenderPixels: 1_296_000,
    workerPoolCap: 3,
    stereoEyeWidth: 960,
    stereoEyeHeight: 540,
    cube360FaceSize: 256,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-ar-xr-lite': {
    label: 'Qualcomm Snapdragon AR/XR Lite',
    isQualcomm: true,
    isQualcommXr: true,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: true,
    perfTier: 'low',
    msaaSamples: 2,
    maxAnisotropy: 2,
    maxShadowMapSize: 0,
    targetHz: 60,
    xrTargetHz: 60,
    cpuBudgetMs: 6.0,
    maxDrawCalls: 100,
    maxTriangles: 220_000,
    textureMemoryMb: 180,
    defaultRenderScale: 0.85,
    defaultFoveationWebGL: 0.75,
    defaultFoveationWebGPU: 0.5,
    maxFlatPixelRatio: 1.25,
    maxFlatRenderPixels: 921_600,
    workerPoolCap: 2,
    stereoEyeWidth: 854,
    stereoEyeHeight: 480,
    cube360FaceSize: 256,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-adreno-8xx': {
    label: 'Qualcomm Snapdragon 8 Elite (Adreno 8xx)',
    isQualcomm: true,
    isQualcommXr: false,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'high',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 320,
    maxTriangles: 1_200_000,
    textureMemoryMb: 512,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.35,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 2.0,
    maxFlatRenderPixels: 2_073_600,
    workerPoolCap: 4,
    stereoEyeWidth: 1440,
    stereoEyeHeight: 810,
    cube360FaceSize: 512,
    cube360FacesPerFrame: 3,
  },
  'qualcomm-adreno-7xx': {
    label: 'Qualcomm Snapdragon (Adreno 7xx)',
    isQualcomm: true,
    isQualcommXr: false,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'mid',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 240,
    maxTriangles: 750_000,
    textureMemoryMb: 400,
    defaultRenderScale: 0.95,
    defaultFoveationWebGL: 0.5,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 1.75,
    maxFlatRenderPixels: 1_658_880,
    workerPoolCap: 4,
    stereoEyeWidth: 1280,
    stereoEyeHeight: 720,
    cube360FaceSize: 384,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-adreno-6xx': {
    label: 'Qualcomm Snapdragon (Adreno 6xx)',
    isQualcomm: true,
    isQualcommXr: false,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'low',
    msaaSamples: 2,
    maxAnisotropy: 2,
    maxShadowMapSize: 512,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 6.5,
    maxDrawCalls: 160,
    maxTriangles: 380_000,
    textureMemoryMb: 280,
    defaultRenderScale: 0.85,
    defaultFoveationWebGL: 0.75,
    defaultFoveationWebGPU: 0.5,
    maxFlatPixelRatio: 1.35,
    maxFlatRenderPixels: 1_105_920,
    workerPoolCap: 3,
    stereoEyeWidth: 960,
    stereoEyeHeight: 540,
    cube360FaceSize: 256,
    cube360FacesPerFrame: 2,
  },
  'qualcomm-adreno-x': {
    label: 'Qualcomm Snapdragon X (Adreno X1/X2)',
    isQualcomm: true,
    isQualcommXr: false,
    isAdreno: true,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'high',
    msaaSamples: 4,
    maxAnisotropy: 8,
    maxShadowMapSize: 2048,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 400,
    maxTriangles: 1_500_000,
    textureMemoryMb: 640,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.25,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 2.0,
    maxFlatRenderPixels: 3_686_400,
    workerPoolCap: 6,
    stereoEyeWidth: 1440,
    stereoEyeHeight: 810,
    cube360FaceSize: 512,
    cube360FacesPerFrame: 3,
  },
  'arm-mali-immortalis': {
    label: 'ARM Mali / Immortalis (TBDR)',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'mid',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 190,
    maxTriangles: 650_000,
    textureMemoryMb: 380,
    defaultRenderScale: 0.95,
    defaultFoveationWebGL: 0.5,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 1.75,
    maxFlatRenderPixels: 1_658_880,
    workerPoolCap: 4,
    stereoEyeWidth: 1152,
    stereoEyeHeight: 648,
    cube360FaceSize: 384,
    cube360FacesPerFrame: 2,
  },
  'samsung-xclipse': {
    label: 'Samsung Exynos Xclipse',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: false,
    isStandaloneHeadset: false,
    perfTier: 'mid',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 200,
    maxTriangles: 700_000,
    textureMemoryMb: 400,
    defaultRenderScale: 0.95,
    defaultFoveationWebGL: 0.5,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 1.75,
    maxFlatRenderPixels: 1_658_880,
    workerPoolCap: 4,
    stereoEyeWidth: 1280,
    stereoEyeHeight: 720,
    cube360FaceSize: 384,
    cube360FacesPerFrame: 2,
  },
  'apple-silicon': {
    label: 'Apple Silicon (TBDR Unified)',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: true,
    isStandaloneHeadset: false,
    perfTier: 'high',
    msaaSamples: 4,
    maxAnisotropy: 8,
    maxShadowMapSize: 2048,
    targetHz: 60,
    xrTargetHz: 90,
    cpuBudgetMs: 6.5,
    maxDrawCalls: 420,
    maxTriangles: 1_600_000,
    textureMemoryMb: 768,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.25,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 2.0,
    maxFlatRenderPixels: 3_686_400,
    workerPoolCap: 6,
    stereoEyeWidth: 1600,
    stereoEyeHeight: 900,
    cube360FaceSize: 512,
    cube360FacesPerFrame: 3,
  },
  'desktop-igpu': {
    label: 'Desktop Integrated GPU (Arc / Iris / Radeon)',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: false,
    isStandaloneHeadset: false,
    perfTier: 'mid',
    msaaSamples: 4,
    maxAnisotropy: 4,
    maxShadowMapSize: 1024,
    targetHz: 60,
    xrTargetHz: 72,
    cpuBudgetMs: 7.0,
    maxDrawCalls: 300,
    maxTriangles: 1_000_000,
    textureMemoryMb: 512,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.25,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 1.75,
    maxFlatRenderPixels: 2_304_000,
    workerPoolCap: 4,
    stereoEyeWidth: 1280,
    stereoEyeHeight: 720,
    cube360FaceSize: 384,
    cube360FacesPerFrame: 3,
  },
  'desktop-dgpu': {
    label: 'Desktop Discrete GPU',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: false,
    isStandaloneHeadset: false,
    perfTier: 'high',
    msaaSamples: 4,
    maxAnisotropy: 8,
    maxShadowMapSize: 2048,
    targetHz: 120,
    xrTargetHz: 90,
    cpuBudgetMs: 6.0,
    maxDrawCalls: 600,
    maxTriangles: 2_500_000,
    textureMemoryMb: 1024,
    defaultRenderScale: 1.0,
    defaultFoveationWebGL: 0.0,
    defaultFoveationWebGPU: 0.0,
    maxFlatPixelRatio: 2.0,
    maxFlatRenderPixels: 8_294_400,
    workerPoolCap: 8,
    stereoEyeWidth: 1600,
    stereoEyeHeight: 900,
    cube360FaceSize: 512,
    cube360FacesPerFrame: 6,
  },
  software: {
    label: 'Software Rasterizer',
    isQualcomm: false,
    isQualcommXr: false,
    isAdreno: false,
    isTbdr: false,
    isStandaloneHeadset: false,
    perfTier: 'low',
    msaaSamples: 0,
    maxAnisotropy: 1,
    maxShadowMapSize: 0,
    targetHz: 60,
    xrTargetHz: 60,
    cpuBudgetMs: 12.0,
    maxDrawCalls: 80,
    maxTriangles: 120_000,
    textureMemoryMb: 128,
    defaultRenderScale: 0.8,
    defaultFoveationWebGL: 0.75,
    defaultFoveationWebGPU: 0.5,
    maxFlatPixelRatio: 1.0,
    maxFlatRenderPixels: 921_600,
    workerPoolCap: 2,
    stereoEyeWidth: 640,
    stereoEyeHeight: 360,
    cube360FaceSize: 192,
    cube360FacesPerFrame: 2,
  },
};

/**
 * Pure deterministic hardware classifier for Qualcomm XR chips, regular Qualcomm Snapdragon chips,
 * ARM Mali/Immortalis, Exynos Xclipse, Apple Silicon, and desktop GPUs.
 * Uses GPU/SoC hardware strings and capability flags only (never navigator.userAgent).
 */
export function classifyXrHardware(
  input: XrHardwareProbeInput = {},
): XrHardwareProfile {
  const gpuRaw = [
    input.gpuRenderer ?? '',
    input.gpuVendor ?? '',
    input.gpuArchitecture ?? '',
    input.socModel ?? '',
    input.deviceModel ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const s = gpuRaw.toLowerCase();
  const hasXrCapable = Boolean(input.hasXrVr || input.hasXrAr);
  const ramGb = input.deviceMemoryGb ?? (input.isMobileFormFactor ? 8 : 16);

  const feats = new Set<string>();
  if (input.webGpuFeatures) {
    for (const f of input.webGpuFeatures) feats.add(String(f).toLowerCase());
  }
  const exts = new Set<string>();
  if (input.webglExtensions) {
    for (const e of input.webglExtensions) exts.add(String(e).toLowerCase());
  }

  let chipClass: XrChipClass;
  if (input.chipOverride && VALID_CHIP_CLASSES.has(input.chipOverride)) {
    chipClass = input.chipOverride;
  } else if (/swiftshader|llvmpipe|softpipe|microsoft basic/.test(s)) {
    chipClass = 'software';
  } else if (
    /\b(sxr2250\w*|xr2\+\s*gen\s*2|xr2p\s*gen\s*2)\b/.test(s) ||
    (/qualcomm|adreno/.test(s) && /moohan|project\s*moohan|xr2\+/.test(s))
  ) {
    chipClass = 'qualcomm-xr2p-gen2';
  } else if (
    /\b(sxr2230\w*|xr2\s*gen\s*2)\b/.test(s) ||
    (/adreno\s*(\(tm\))?\s*740/.test(s) && hasXrCapable) ||
    (/quest\s*3/.test(s) && hasXrCapable)
  ) {
    chipClass = 'qualcomm-xr2-gen2';
  } else if (
    /\b(sxr2130\w*|xr2\s*gen\s*1)\b/.test(s) ||
    (/adreno\s*(\(tm\))?\s*650/.test(s) && hasXrCapable) ||
    (/quest\s*(2|pro)/.test(s) && hasXrCapable)
  ) {
    chipClass = 'qualcomm-xr2-gen1';
  } else if (/\b(sxr1|ar1|ar2|xr1|qcs405)\b/.test(s)) {
    chipClass = 'qualcomm-ar-xr-lite';
  } else if (/adreno\s*x[12]|snapdragon\s*x\s*(elite|plus)|x1[ep]-/.test(s)) {
    chipClass = 'qualcomm-adreno-x';
  } else if (
    /adreno\s*(\(tm\))?\s*8\d\d|\bsm8[789]\d\d\b|snapdragon\s*8\s*elite/.test(s)
  ) {
    chipClass = 'qualcomm-adreno-8xx';
  } else if (
    /adreno\s*(\(tm\))?\s*7\d\d|\bsm8[456]\d\d\b|\bsm7[456]\d\d\b|snapdragon\s*[78]\+?\s*gen\s*[123]/.test(
      s,
    )
  ) {
    chipClass = hasXrCapable && input.isMobileFormFactor !== false
      ? 'qualcomm-xr2-gen2'
      : 'qualcomm-adreno-7xx';
  } else if (
    /adreno\s*(\(tm\))?\s*6\d\d|\bsm8[123]\d\d\b|\bsm7[123]\d\d\b|\bsm6\d\d\d\b/.test(
      s,
    )
  ) {
    chipClass = hasXrCapable && input.isMobileFormFactor !== false
      ? 'qualcomm-xr2-gen1'
      : 'qualcomm-adreno-6xx';
  } else if (/qualcomm|adreno|snapdragon|\bqti\b/.test(s)) {
    // Anonymized Qualcomm WebGPU adapter on an XR headset vs phone
    if (hasXrCapable && input.isMobileFormFactor !== false) {
      chipClass = ramGb >= 8 ? 'qualcomm-xr2-gen2' : 'qualcomm-xr2-gen1';
    } else {
      chipClass = ramGb >= 10 ? 'qualcomm-adreno-8xx' : ramGb >= 6 ? 'qualcomm-adreno-7xx' : 'qualcomm-adreno-6xx';
    }
  } else if (/xclipse|exynos\s*2[245]\d\d/.test(s)) {
    chipClass = 'samsung-xclipse';
  } else if (/immortalis|mali|dimensity|\bmt6[89]\d\d\b/.test(s)) {
    chipClass = 'arm-mali-immortalis';
  } else if (/apple/.test(s)) {
    chipClass = 'apple-silicon';
  } else if (
    /\b(rtx|gtx|geforce|quadro|radeon rx|radeon pro|arc a7[57]0|arc b5[78]0|nvidia|xe-hpg|xe2-hpg|gen-12hp)\b/.test(
      s,
    ) &&
    !/tegra/.test(s)
  ) {
    chipClass = 'desktop-dgpu';
  } else if (
    /\b(intel|arc|iris|uhd|hd graphics|xe-lpg|xe2-lpg|radeon\(tm\) graphics|vega)\b/.test(
      s,
    )
  ) {
    chipClass = 'desktop-igpu';
  } else if (hasXrCapable && input.isMobileFormFactor) {
    chipClass = 'qualcomm-xr2-gen2';
  } else if (input.isMobileFormFactor) {
    chipClass = 'qualcomm-adreno-7xx';
  } else {
    chipClass = 'desktop-igpu';
  }

  const preset = CHIP_PRESETS[chipClass];
  const hasAstc =
    feats.has('texture-compression-astc') ||
    exts.has('webgl_compressed_texture_astc') ||
    preset.isTbdr;
  const hasBc =
    feats.has('texture-compression-bc') ||
    exts.has('ext_texture_compression_bptc') ||
    exts.has('webgl_compressed_texture_s3tc') ||
    (!preset.isTbdr && chipClass !== 'software');
  const hasEtc2 =
    feats.has('texture-compression-etc2') ||
    exts.has('webgl_compressed_texture_etc') ||
    preset.isTbdr;
  const hasShaderF16 =
    feats.has('shader-f16') ||
    chipClass === 'qualcomm-xr2p-gen2' ||
    chipClass === 'qualcomm-xr2-gen2' ||
    chipClass === 'qualcomm-adreno-8xx' ||
    chipClass === 'qualcomm-adreno-7xx';
  const hasMultiview =
    exts.has('ovr_multiview2') ||
    exts.has('oculus_multiview') ||
    preset.isQualcommXr;
  const hasMsaaRtt =
    exts.has('webgl_multisampled_render_to_texture') || preset.isTbdr;

  const preferredTextureFormat: XrTextureFormat =
    hasAstc && preset.isTbdr
      ? 'astc'
      : hasBc && !preset.isTbdr
        ? 'bc7'
        : hasAstc
          ? 'astc'
          : hasEtc2
            ? 'etc2'
            : 'rgba';

  const maxSamplesAllowed =
    typeof input.maxSamples === 'number' && input.maxSamples >= 0
      ? Math.min(preset.msaaSamples, input.maxSamples)
      : preset.msaaSamples;
  const msaaSamples: 0 | 2 | 4 =
    maxSamplesAllowed >= 4 ? 4 : maxSamplesAllowed >= 2 ? 2 : 0;

  const maxAnisotropy =
    typeof input.maxAnisotropy === 'number' && input.maxAnisotropy >= 1
      ? Math.min(preset.maxAnisotropy, input.maxAnisotropy)
      : preset.maxAnisotropy;

  const logicalCores = Math.max(2, input.logicalCores ?? 8);
  const workerPoolCap = Math.max(
    1,
    Math.min(preset.workerPoolCap, Math.floor(logicalCores / 2)),
  );

  // If a non-Qualcomm TBDR device (e.g. Mali Android XR) reports immersive VR/AR, treat as standalone headset.
  const isStandaloneHeadset =
    preset.isStandaloneHeadset ||
    (hasXrCapable &&
      Boolean(input.isMobileFormFactor) &&
      (preset.isTbdr || chipClass === 'samsung-xclipse'));

  return {
    chipClass,
    label: preset.label,
    isQualcomm: preset.isQualcomm,
    isQualcommXr: preset.isQualcommXr,
    isAdreno: preset.isAdreno,
    isTbdr: preset.isTbdr,
    isStandaloneHeadset,
    gpuRaw: gpuRaw || 'unknown',
    perfTier: preset.perfTier,
    tbdr: {
      inlineOutputTransform: true,
      msaaSamples,
      preferMultiview: true,
      preferShaderF16: hasShaderF16,
      zeroPostProcessingInXr: true,
      preferredTextureFormat,
      maxAnisotropy,
      maxShadowMapSize: preset.maxShadowMapSize,
    },
    budget: {
      targetHz: preset.targetHz,
      xrTargetHz: preset.xrTargetHz,
      cpuBudgetMs: preset.cpuBudgetMs,
      maxDrawCalls: preset.maxDrawCalls,
      maxTriangles: preset.maxTriangles,
      textureMemoryMb: preset.textureMemoryMb,
      defaultRenderScale: preset.defaultRenderScale,
      minRenderScale: 0.8,
      defaultFoveationWebGL: preset.defaultFoveationWebGL,
      defaultFoveationWebGPU: preset.defaultFoveationWebGPU,
      maxFlatPixelRatio: preset.maxFlatPixelRatio,
      maxFlatRenderPixels: preset.maxFlatRenderPixels,
      workerPoolCap,
    },
    cinema: {
      stereoEyeWidth: preset.stereoEyeWidth,
      stereoEyeHeight: preset.stereoEyeHeight,
      cube360FaceSize: preset.cube360FaceSize,
      cube360FacesPerFrame: preset.cube360FacesPerFrame,
      defaultDepthStrength: 0.65,
    },
    capabilities: {
      hasWebGpu: Boolean(input.hasWebGpu),
      hasShaderF16,
      hasAstc,
      hasBc,
      hasEtc2,
      hasMultiview,
      hasMsaaRtt,
    },
  };
}

interface InjectedAndroidHw {
  socModel?: string;
  deviceModel?: string;
  gpuRenderer?: string;
  gpuVendor?: string;
  cpuCores?: number;
  totalMemMb?: number;
}

function readInjectedHw(): InjectedAndroidHw | null {
  if (typeof window === 'undefined') return null;
  try {
    const hw = (
      window as unknown as { __plajahAndroidHardware?: InjectedAndroidHw }
    ).__plajahAndroidHardware;
    return hw && typeof hw === 'object' ? hw : null;
  } catch {
    return null;
  }
}

/**
 * Probes the running browser's WebGPU adapter / WebGL2 renderer strings & extensions
 * to produce a tuned Qualcomm XR / regular-chip hardware profile.
 */
export async function detectXrHardware(options?: {
  hasXrVr?: boolean;
  hasXrAr?: boolean;
  hasGpuBinding?: boolean;
  search?: string;
}): Promise<XrHardwareProfile> {
  const chipOverride = parseChipOverride(options?.search);
  const hw = readInjectedHw();

  let gpuRenderer = hw?.gpuRenderer ?? '';
  let gpuVendor = hw?.gpuVendor ?? '';
  let gpuArchitecture = '';
  let hasWebGpu = false;
  const webGpuFeatures: string[] = [];
  const webglExtensions: string[] = [];
  let maxSamples: number | undefined;
  let maxAnisotropy: number | undefined;

  // 1. Probe WebGPU adapter info if available
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          gpu?: { requestAdapter: (opts?: unknown) => Promise<GPUAdapter | null> };
          deviceMemory?: number;
        })
      : undefined;

  if (nav?.gpu && typeof nav.gpu.requestAdapter === 'function') {
    try {
      const adapter = await nav.gpu.requestAdapter({
        powerPreference: 'high-performance',
      });
      if (adapter) {
        hasWebGpu = true;
        const info = (
          adapter as GPUAdapter & {
            info?: {
              vendor?: string;
              architecture?: string;
              device?: string;
              description?: string;
            };
          }
        ).info;
        if (info) {
          if (info.description || info.device) {
            gpuRenderer = [gpuRenderer, info.description, info.device]
              .filter(Boolean)
              .join(' ');
          }
          if (info.vendor) gpuVendor = gpuVendor || info.vendor;
          if (info.architecture) gpuArchitecture = info.architecture;
        }
        if (adapter.features) {
          for (const f of adapter.features) webGpuFeatures.push(f);
        }
      }
    } catch {
      // ignore WebGPU probe failure; fall through to WebGL2 probe
    }
  }

  // 2. Probe WebGL2 unmasked renderer & XR extensions via a lightweight throwaway canvas
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const gl = canvas.getContext('webgl2', {
        powerPreference: 'high-performance',
        antialias: false,
        depth: false,
      }) as WebGL2RenderingContext | null;
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          const r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
          const v = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? '');
          if (r && !gpuRenderer.toLowerCase().includes(r.toLowerCase())) {
            gpuRenderer = [gpuRenderer, r].filter(Boolean).join(' ');
          }
          if (v && !gpuVendor) gpuVendor = v;
        }
        const extList = gl.getSupportedExtensions() ?? [];
        for (const ext of extList) webglExtensions.push(ext);
        const samplesParam = gl.getParameter(gl.MAX_SAMPLES);
        if (typeof samplesParam === 'number' && Number.isFinite(samplesParam)) {
          maxSamples = samplesParam;
        }
        const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
        if (anisoExt) {
          const maxA = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
          if (typeof maxA === 'number' && Number.isFinite(maxA)) {
            maxAnisotropy = maxA;
          }
        }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      // ignore WebGL2 probe errors
    }
  }

  const isMobileFormFactor =
    typeof matchMedia === 'function'
      ? matchMedia('(pointer: coarse)').matches &&
        !matchMedia('(any-pointer: fine)').matches
      : Boolean(hw);

  const deviceMemoryGb = hw?.totalMemMb
    ? Math.max(2, Math.round((hw.totalMemMb / 1024) * 10) / 10)
    : nav?.deviceMemory;

  return classifyXrHardware({
    gpuRenderer,
    gpuVendor,
    gpuArchitecture,
    socModel: hw?.socModel,
    deviceModel: hw?.deviceModel,
    hasWebGpu,
    hasGpuBinding:
      options?.hasGpuBinding ??
      typeof (globalThis as Record<string, unknown>).XRGPUBinding !== 'undefined',
    hasXrVr: options?.hasXrVr,
    hasXrAr: options?.hasXrAr,
    webGpuFeatures,
    webglExtensions,
    maxSamples,
    maxAnisotropy,
    logicalCores: hw?.cpuCores ?? nav?.hardwareConcurrency,
    deviceMemoryGb,
    isMobileFormFactor: isMobileFormFactor || Boolean(hw),
    chipOverride,
  });
}
