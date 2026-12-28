// renderBudget — keeps Stage at frame rate on GPUs that can't afford the procedural looks at
// full rate (entry Quadro/NVS cards, laptop iGPUs, a bus driving several 4K outputs), while
// keeping capable NVIDIA Quadro / RTX Workstation & AMD Ryzen desktops locked at silky 60+ fps.
//
// Two levers, cheapest-looking first:
//   1. Heavy procedural layers (lyric/scripture looks, generators, shaders, templates) render at
//      half rate while Program keeps compositing every vsync — calm motion reads the same at 30.
//   2. Below that, lyric looks render their scene at reduced resolution while the words stay on a
//      full-resolution layer (LyricSource split mode), so type never goes soft.
// Operator monitors (Preview, multiview, editors) always run their heavy layers slower than
// Program, so the projector gets the GPU first.
//
// Anti-jitter VSync estimator:
//   On Windows DWM (especially multi-monitor NVIDIA Quadro + AMD Ryzen desktops), a single late
//   22 ms frame is often followed by an 11 ms catch-up wakeup (average still 16.67 ms = 60 Hz).
//   Using raw `Math.min(vsyncMs, dt)` used to snap `vsyncMs` to 11 ms, tricking the governor into
//   thinking a healthy 60 fps Quadro workstation was drowning and throttling it to 20 fps!
//   We instead snap learned frame intervals to standard display refresh buckets using the warmup
//   median and ignore sub-refresh catch-up frames and transient shader-compile spikes.

export type RenderQualityMode = 'auto' | 'full' | 'balanced' | 'performance';
export type RenderRole = 'program' | 'monitor';

export interface RenderTier {
  /** Scene resolution for split-capable procedural looks (1 = full). */
  scale: number;
  /** Heavy layers render a new frame every Nth Program frame. */
  every: number;
}

/**
 * Best first. Every tier renders EVERY frame: skipping frames is what made lyric type, scripture
 * entrances and slide dissolves judder (a look redrawn at 30 or 20 fps over a 60 fps composite reads
 * as stutter, not as "calm"). Under load the looks' scenes render smaller instead; the words stay on
 * their own full-resolution layer, so motion stays fluid and type stays sharp.
 */
export const RENDER_TIERS: readonly RenderTier[] = [
  { scale: 1, every: 1 },
  { scale: 0.85, every: 1 },
  { scale: 0.72, every: 1 },
  { scale: 0.6, every: 1 },
  { scale: 0.5, every: 1 },
];

/** Standard display refresh intervals (ms) used to prevent DWM catch-up jitter from corrupting vsyncMs. */
const STANDARD_VSYNC_MS = [
  1000 / 240,
  1000 / 165,
  1000 / 144,
  1000 / 120,
  1000 / 90,
  1000 / 75,
  1000 / 60,
  1000 / 50,
  1000 / 30,
];

function snapVsyncMs(measuredMs: number): number {
  let best = STANDARD_VSYNC_MS[6]; // 16.667 ms (60 Hz)
  let bestDiff = Infinity;
  for (const cand of STANDARD_VSYNC_MS) {
    const diff = Math.abs(measuredMs - cand);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cand;
    }
  }
  // If within 12% of a standard display rate, snap cleanly; otherwise clamp sensibly.
  return bestDiff <= best * 0.12 ? best : Math.max(4, Math.min(40, measuredMs));
}

const MODE_KEY = 'plajah.stage.renderQuality';
const FIXED: Record<Exclude<RenderQualityMode, 'auto'>, number> = { full: 0, balanced: 2, performance: 3 };

let gpuName: string | null = null;
let mode: RenderQualityMode = readMode();
let tier = initialTier();
let vsyncMs = 1000 / 60;
let ema = vsyncMs;
let lastAt = 0;
/** First 45 frames learn the display's real refresh rate using the median (immune to single-frame DWM jitter). */
let warmFrames = 0;
let warmSamples: number[] = [];
let overSince = 0;
let underSince = 0;
/** Transient pause window (e.g. shader compile or slide load) so one hitch never demotes the whole show. */
let ignoreSpikesUntil = 0;
/** How long headroom must last before climbing a tier; doubles when a climb fails straight away. */
let climbWaitMs = 8000;
let lastClimbAt = 0;
const listeners = new Set<() => void>();

function readMode(): RenderQualityMode {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(MODE_KEY) : null;
    if (v === 'full' || v === 'balanced' || v === 'performance' || v === 'auto') return v;
  } catch { /* storage blocked */ }
  return 'auto';
}

/** The GPU's name from the native WinUI hardware profile (zero GL probe) or WebGL renderer string. */
export function gpuRendererName(): string {
  if (gpuName !== null) return gpuName;
  gpuName = '';
  if (typeof window !== 'undefined') {
    const hw = (window as any).__PLAJAH_HW_PROFILE__;
    if (hw && typeof hw.gpuName === 'string' && hw.gpuName.trim()) {
      gpuName = hw.gpuName.trim();
      return gpuName;
    }
  }
  if (typeof document === 'undefined') return gpuName;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return gpuName;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpuName = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* */ }
  return gpuName;
}

/**
 * Entry workstation cards have the driver stack of a big Quadro and the throughput of a small
 * one — start them a tier down so the first song does not open with a stutter.
 * Mid/high NVIDIA Quadro / RTX Workstation cards (P2000+, RTX 3000–8000, RTX A2000–A6000, Ada, PRO)
 * and ≥ 4 GB discrete GPUs always start at Tier 0 (full 60+ fps, full resolution).
 */
export function isLowFillGpu(name: string): boolean {
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|microsoft basic render|software/.test(n)) return true;
  if (/\bnvs\b/.test(n)) return true;
  // Capable workstation cards explicitly never treated as low-fill:
  if (/(?:quadro\s*rtx|rtx\s*a[2-9]000|rtx\s*[2-9]000\s*ada|rtx\s*pro)/.test(n)) return false;
  // Quadro K/M/P/T entry and mobile parts (K620, M1200, P400, P620, P1000, T1000…).
  const q = n.match(/quadro\s*[kmpt](\d{3,4})/);
  if (q) return Number(q[1]) <= 1000;
  // The unbranded T/A-series entry cards (T400, T500, T600, T1000, A400, A500, A1000).
  if (/nvidia/.test(n) && /\b[ta](400|500|600|1000)\b/.test(n)) return true;
  if (/intel.*(uhd|hd graphics|iris)/.test(n)) return true;
  return false;
}

/** Tell the governor to ignore frame-time spikes during a known one-shot load (e.g. visualizer compile). */
export function markTransientSpike(durationMs = 800): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  ignoreSpikesUntil = Math.max(ignoreSpikesUntil, now + Math.max(100, durationMs));
  overSince = 0;
}

function autoStartTier(): number { return isLowFillGpu(gpuRendererName()) ? 1 : 0; }
function initialTier(): number { return mode === 'auto' ? autoStartTier() : FIXED[mode]; }

function setTier(next: number) {
  next = Math.max(0, Math.min(RENDER_TIERS.length - 1, next));
  if (next === tier) return;
  tier = next;
  for (const fn of listeners) { try { fn(); } catch { /* */ } }
}

export function currentRenderTier(): RenderTier { return RENDER_TIERS[tier]; }

/**
 * Visualizers and shaders (GL generators) are fill-bound — their cost is pixels shaded, which is
 * exactly what entry Quadro / NVS cards lack — so they drop RESOLUTION first and frame rate last.
 * Program keeps compositing every vsync; only the look's own scene renders smaller / less often,
 * and the compositor scales it up (soft motion reads fine; the words above it stay full-res).
 */
export const VISUALIZER_TIERS: readonly RenderTier[] = [
  { scale: 1, every: 1 },
  { scale: 0.8, every: 1 },
  { scale: 0.66, every: 1 },
  { scale: 0.55, every: 1 },
  { scale: 0.45, every: 1 },
];
export function visualizerTier(): RenderTier { return VISUALIZER_TIERS[tier]; }

/**
 * How many pixels wide (or high) a look may render at its best. Everything was held to 1280, which is soft on a
 * video wall. An output window on a strong card goes further, never more than the output has.
 * A look that cannot hold the frame rate comes down one step and stays there (sharedVisualSource remembers it),
 * instead of climbing again and stuttering on air to find out.
 */
export const VIZ_EDGES = [1280, 1920, 2560] as const;
let sharpWindow = false;
/** Output windows only: the operator's screen must leave the card to the wall. */
export function allowSharpVisuals(on: boolean): void { sharpWindow = on; }
/** The best step this window may use: 0 = 1280. */
export function sharpestVizStep(): number {
  if (!sharpWindow || mode === 'balanced' || mode === 'performance') return 0;
  return vizStepForGpu(gpuRendererName());
}
/** Known strong cards only. An unknown one keeps 1280, as before. */
export function vizStepForGpu(name: string): number {
  const n = name.toLowerCase();
  if (isLowFillGpu(name)) return 0;
  if (/rtx\s*a[4-6]\d00\b|quadro\s*rtx\s*[4-8]000|rtx\s*[4-6]\d00\s*(sff\s*)?ada|rtx\s*pro\s*[4-6]\d00|rtx\s*(30[789]0|40[6789]0|50[6789]0)/.test(n)) return 2;
  if (/rtx\s*a[23]\d00\b|rtx\s*[23]\d00\s*ada|quadro\s*rtx\s*3000|quadro\s*p[4-6]000|rtx\s*(20[678]0|30[56]0|4050|5050)/.test(n)) return 1;
  return 0;
}
/** Asked first when frames are missed: true when a look came down a step, so the whole show need not. */
let shedSharpness: (() => boolean) | null = null;
export function onShedSharpness(fn: (() => boolean) | null): void { shedSharpness = fn; }

/** Scene resolution scale for split-capable procedural looks (1 = full). */
export function proceduralScale(): number { return RENDER_TIERS[tier].scale; }

/**
 * Heavy layers render a fresh frame every Nth frame. Always 1 now — monitors included: an operator
 * watching Preview judges the motion they are about to send, so it must move like Program does.
 */
export function heavyFrameDivisor(_role: RenderRole = 'program'): number {
  return RENDER_TIERS[tier].every;
}

/**
 * Composite pacing: on a high-refresh studio display (120/144/165/240 Hz) Stage composites on every
 * Nth vsync so it runs at an even ~60–82 fps instead of trying to push 144+ full composites a second
 * — the projector is 60 Hz anyway, and an even stride never judders the way an uneven cap would.
 */
export function compositeStride(): number {
  const hz = 1000 / Math.max(1, vsyncMs);
  return hz >= 100 ? Math.max(1, Math.floor(hz / 60)) : 1;
}

/** The frame interval the governor defends: the display's, but never faster than 60 fps. */
function targetMs(): number { return Math.max(vsyncMs, 1000 / 60) ; }

export function getRenderQualityMode(): RenderQualityMode { return mode; }

export function setRenderQualityMode(next: RenderQualityMode) {
  mode = next;
  try { localStorage.setItem(MODE_KEY, next); } catch { /* */ }
  overSince = underSince = lastClimbAt = 0; climbWaitMs = 8000;
  setTier(initialTier());
}

// Output windows are separate documents with their own governor: follow the operator's choice live.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  try {
    window.addEventListener('storage', e => {
      if (e.key !== MODE_KEY) return;
      const v = readMode();
      if (v === mode) return;
      mode = v; overSince = underSince = lastClimbAt = 0; climbWaitMs = 8000;
      setTier(initialTier());
    });
  } catch { /* */ }
}

export function subscribeRenderBudget(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Live numbers for an operator readout. */
export function renderBudgetStats() {
  return { mode, tier, ...RENDER_TIERS[tier], frameMs: ema, fps: 1000 / Math.max(1, ema), vsyncMs, gpu: gpuRendererName() };
}

let gateTs = -1;
let gateCount = 0;
let gateDraw = true;

/**
 * One call per renderer per animation frame: says whether this vsync composites. Every renderer in
 * the window gets the same answer for the same frame (Program, Preview and the multiview tiles stay
 * in lockstep), and the governor is fed only the frames that really composite.
 */
export function beginVsync(frameTs: number): boolean {
  if (gateTs >= 0 && Math.abs(frameTs - gateTs) < 2) return gateDraw;
  gateTs = frameTs;
  // Until the display rate is learned, composite and measure every vsync.
  const stride = warmFrames < 45 ? 1 : compositeStride();
  gateDraw = (gateCount++ % stride) === 0;
  if (gateDraw) reportFrame(frameTs);
  return gateDraw;
}

/**
 * Call once per animation frame from the loop that drives Program (several loops may call it —
 * frames closer together than 2 ms are the same vsync and are ignored).
 */
let missRate = 0;
export function reportFrame(now = performance.now()) {
  const dt = now - lastAt;
  if (lastAt === 0) { lastAt = now; return; }
  if (dt < 2) return;
  lastAt = now;
  // A tab switch, stall, or declared shader-compile window is not a GPU verdict.
  if (dt > 250 || now < ignoreSpikesUntil) { overSince = underSince = 0; return; }
  // Learn the display's true vsync interval over a 45-frame warm-up using the median snapped
  // to standard refresh intervals (30, 50, 60, 75, 90, 120, 144, 165, 240 Hz).
  // Unlike raw `Math.min`, a single early DWM catch-up wakeup (e.g. 11 ms after a 22 ms frame)
  // can NEVER poison vsyncMs and falsely throttle a 60 Hz Quadro/Ryzen workstation!
  if (warmFrames < 45) {
    warmFrames++;
    if (dt >= 3.5 && dt <= 60) warmSamples.push(dt);
    if (warmFrames === 45) {
      if (warmSamples.length > 0) {
        warmSamples.sort((a, b) => a - b);
        // Low percentile, not the median: warm-up overlaps startup (shader compiles, first look
        // loads), and those slow frames once taught the governor a 60 Hz screen was 30 Hz.
        const median = warmSamples[Math.floor(warmSamples.length * 0.15)];
        vsyncMs = snapVsyncMs(median);
        ema = vsyncMs;
      } else {
        vsyncMs = 1000 / 60;
        ema = dt;
      }
      warmSamples = [];
    }
    return;
  }

  // Only allow vsyncMs to move to a faster standard refresh if sustained (not a single catch-up frame).
  if (dt >= 3.8 && dt < vsyncMs * 0.72) {
    // Sub-interval DWM catch-up frame after a slightly late frame: clamp contribution to ema
    // so paired 22ms + 11ms frames average cleanly at 16.67ms instead of triggering drops.
    ema += (vsyncMs - ema) * 0.08;
  } else {
    ema += (dt - ema) * 0.08;
  }
  if (mode !== 'auto') return;

  // Judge against the pacing target, not raw vsync: on a 144 Hz monitor missing 6.9 ms is no
  // stutter at all — Stage composites every other vsync there (compositeStride) — but it used to
  // drive the governor straight to its lowest tier on fast Quadro / RTX workstations.
  const target = targetMs() * compositeStride();
  // Missed-frame rate (~1 s window). The mean alone hides a periodic miss: a dropped frame every
  // ~12 frames averages 18 ms against a 16.7 ms target — "fine" by the mean, a visible stutter on
  // screen. Paired catch-up frames (22 + 11 ms) stay under 1.5× and are not misses.
  missRate += ((dt > target * 1.5 ? 1 : 0) - missRate) * 0.02;
  const struggling = ema > target * 1.3 || missRate > 0.04;
  const headroom = ema < target * 1.08 && missRate < 0.01;
  if (struggling) {
    underSince = 0;
    if (!overSince) overSince = now;
    if (now - overSince > 500 && shedSharpness?.()) { overSince = 0; ema = vsyncMs * 1.15; missRate = 0; return; }
    if (now - overSince > 900 && tier < RENDER_TIERS.length - 1) {
      // Fell straight back after climbing: that tier is out of reach for now — wait longer next time.
      if (lastClimbAt && now - lastClimbAt < 5000) climbWaitMs = Math.min(120000, climbWaitMs * 2);
      setTier(tier + 1); overSince = now; ema = vsyncMs * 1.15; missRate = 0.02;
    }
  } else {
    overSince = 0;
    if (headroom && tier > 0) {
      if (!underSince) underSince = now;
      if (now - underSince > climbWaitMs) { setTier(tier - 1); underSince = now; lastClimbAt = now; }
    } else underSince = 0;
  }
}

/** Test hook. */
export function __resetRenderBudget(t = 0) {
  gateTs = -1; gateCount = 0; gateDraw = true;
  tier = t; ema = vsyncMs = 1000 / 60; lastAt = overSince = underSince = lastClimbAt = warmFrames = ignoreSpikesUntil = 0;
  warmSamples = []; missRate = 0;
  climbWaitMs = 8000; mode = 'auto'; sharpWindow = false;
}
