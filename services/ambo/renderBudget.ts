// renderBudget — keeps Stage at frame rate on GPUs that can't afford the procedural looks at
// full rate (entry Quadro/NVS cards, laptop iGPUs, a bus driving several 4K outputs).
//
// Measured on the worship visualizers (labs/worship-viz-bench): CPU submit is 1–2 ms a frame;
// the cost is GPU work — dozens of fresh gradients, screen-blended fills, hundreds of strokes
// and a film/optical pass — about 5–12 ms per look at 1080p pipelined on an Arc iGPU, and every
// extra Stage monitor (Preview, multiview) that shows the same look pays it again.
//
// Two levers, cheapest-looking first:
//   1. Heavy procedural layers (lyric/scripture looks, generators, shaders, templates) render at
//      half rate while Program keeps compositing every vsync — calm motion reads the same at 30.
//   2. Below that, lyric looks render their scene at reduced resolution while the words stay on a
//      full-resolution layer (LyricSource split mode), so type never goes soft.
// Operator monitors (Preview, multiview, editors) always run their heavy layers slower than
// Program, so the projector gets the GPU first.
//
// The governor watches the real frame interval: when the GPU falls behind, Chrome stretches
// rAF, so a sustained rise over the display's own vsync interval means "drop a tier". It climbs
// back only after a long run of frames with headroom, so it never oscillates mid-song.

export type RenderQualityMode = 'auto' | 'full' | 'balanced' | 'performance';
export type RenderRole = 'program' | 'monitor';

export interface RenderTier {
  /** Scene resolution for split-capable procedural looks (1 = full). */
  scale: number;
  /** Heavy layers render a new frame every Nth Program frame. */
  every: number;
}

/** Best first. */
export const RENDER_TIERS: readonly RenderTier[] = [
  { scale: 1, every: 1 },
  { scale: 1, every: 2 },
  { scale: 0.75, every: 2 },
  { scale: 0.62, every: 2 },
  { scale: 0.5, every: 3 },
];

const MODE_KEY = 'plajah.stage.renderQuality';
const FIXED: Record<Exclude<RenderQualityMode, 'auto'>, number> = { full: 0, balanced: 2, performance: 3 };

let gpuName: string | null = null;
let mode: RenderQualityMode = readMode();
let tier = initialTier();
let vsyncMs = 1000 / 60;
let ema = vsyncMs;
let lastAt = 0;
/** First second of frames only learns the display's refresh (a 30 Hz 4K TV is not a slow GPU). */
let warmFrames = 0;
let warmMin = Infinity;
let overSince = 0;
let underSince = 0;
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

/** The GPU's name as WebGL reports it ('' when unknown). */
export function gpuRendererName(): string {
  if (gpuName !== null) return gpuName;
  gpuName = '';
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
 */
export function isLowFillGpu(name: string): boolean {
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|microsoft basic render|software/.test(n)) return true;
  if (/\bnvs\b/.test(n)) return true;
  // Quadro K/M/P/T entry and mobile parts (K620, M1200, P400, P620, P1000, T1000…).
  const q = n.match(/quadro\s*[kmpt](\d{3,4})/);
  if (q) return Number(q[1]) <= 1000;
  // The unbranded T/A-series entry cards (T400, T600, T1000, A400, A500, A1000).
  if (/nvidia/.test(n) && /\b[ta](400|500|600|1000)\b/.test(n)) return true;
  if (/intel.*(uhd|hd graphics|iris)/.test(n)) return true;
  return false;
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
  { scale: 0.75, every: 1 },
  { scale: 0.6, every: 1 },
  { scale: 0.5, every: 2 },
  { scale: 0.5, every: 3 },
];
export function visualizerTier(): RenderTier { return VISUALIZER_TIERS[tier]; }

/** Scene resolution scale for split-capable procedural looks (1 = full). */
export function proceduralScale(): number { return RENDER_TIERS[tier].scale; }

/**
 * Heavy layers render a fresh frame every Nth frame for this role. Monitors always run at
 * least at half rate — an operator preview does not need 60 fps, the projector does.
 */
export function heavyFrameDivisor(role: RenderRole = 'program'): number {
  const every = RENDER_TIERS[tier].every;
  return role === 'monitor' ? Math.max(2, every * 2) : every;
}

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

/**
 * Call once per animation frame from the loop that drives Program (several loops may call it —
 * frames closer together than 2 ms are the same vsync and are ignored).
 */
export function reportFrame(now = performance.now()) {
  const dt = now - lastAt;
  if (lastAt === 0) { lastAt = now; return; }
  if (dt < 2) return;
  lastAt = now;
  // A tab switch or a stall is not a GPU verdict.
  if (dt > 250) { overSince = underSince = 0; return; }
  // The display's own interval: the fastest frames we see (30, 50, 60, 120 Hz all work).
  // Learned over a warm-up, then tracked as a minimum that relaxes upward slowly, so one lucky
  // short frame does not set an impossible bar.
  if (warmFrames < 45) {
    warmFrames++;
    warmMin = Math.min(warmMin, Math.max(4, dt));
    if (warmFrames === 45) { vsyncMs = warmMin; ema = dt; }
    return;
  }
  vsyncMs = Math.min(vsyncMs * 1.001, Math.max(4, dt));
  ema += (dt - ema) * 0.08;
  if (mode !== 'auto') return;

  const struggling = ema > vsyncMs * 1.3;
  const headroom = ema < vsyncMs * 1.08;
  if (struggling) {
    underSince = 0;
    if (!overSince) overSince = now;
    if (now - overSince > 900 && tier < RENDER_TIERS.length - 1) {
      // Fell straight back after climbing: that tier is out of reach for now — wait longer next time.
      if (lastClimbAt && now - lastClimbAt < 5000) climbWaitMs = Math.min(120000, climbWaitMs * 2);
      setTier(tier + 1); overSince = now; ema = vsyncMs * 1.15;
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
  tier = t; ema = vsyncMs = 1000 / 60; lastAt = overSince = underSince = lastClimbAt = warmFrames = 0; warmMin = Infinity;
  climbWaitMs = 8000; mode = 'auto';
}
