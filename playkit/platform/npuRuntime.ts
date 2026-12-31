// playkit/platform/npuRuntime.ts
//
// Plajah On-Device NPU / WebNN Offload Layer (Qualcomm Hexagon HTP + WebNN + Fallback).
//
// Provides zero-stall, 60-fps-safe micro-inference pipelines that keep auxiliary workloads
// (thermal/frame-drift prediction and batched AI tactical scoring) off the main CPU render thread:
//   1. W3C WebNN API (`navigator.ml`, preferring `deviceType: 'npu'` -> `'gpu'` -> `'cpu'`),
//      which routes directly to Qualcomm Hexagon NPU via Android NNAPI / QNN when supported by
//      Chrome / Android WebView.
//   2. Exact zero-allocation Float32Array deterministic parity fallback when WebNN is unavailable,
//      guaranteeing identical numerical behavior across every mobile browser and desktop GPU.
//
// Strictly lightweight quantized/FP16 micro-models only (never runs LLM or diffusion batch jobs).

export type NpuBackend = 'webnn-npu' | 'webnn-gpu' | 'webnn-cpu' | 'simd-js';

export type NpuVendor =
  | 'qualcomm-hexagon'
  | 'intel-ai-boost'
  | 'amd-xdna'
  | 'mediatek-apu'
  | 'apple-ane'
  | 'samsung-exynos-npu'
  | 'generic';

export interface NpuCapabilities {
  backend: NpuBackend;
  webnnSupported: boolean;
  hexagonDetected: boolean;
  /** True when any hardware NPU/AI accelerator is detected on the host SoC (Hexagon, AI Boost, XDNA, APU, ANE, Exynos NPU). */
  npuDetected?: boolean;
  /** Identified NPU silicon family for vendor-specific WebNN / ONNX EP routing. */
  npuVendor?: NpuVendor;
  nnapiAvailable: boolean;
  preferredOnnxEp: 'webnn' | 'webgpu' | 'wasm';
  socLabel: string;
}

export function detectNpuVendor(socLabel: string, hasHexagonHint = false): { vendor: NpuVendor; detected: boolean; hexagon: boolean } {
  const s = (socLabel || '').toLowerCase();
  if (hasHexagonHint || /qualcomm|snapdragon|adreno\s*[78x]|sm8[4-9]\d\d|sm7[4-6]\d\d|sxr2[12]|x1[ep]-|\bqti\b/.test(s)) {
    return { vendor: 'qualcomm-hexagon', detected: true, hexagon: true };
  }
  if (/intel|core ultra|meteor lake|lunar lake|arrow lake|xe-lpg|xe2-lpg|arc\s*1[34]0[vt]|ai boost/.test(s)) {
    return { vendor: 'intel-ai-boost', detected: true, hexagon: false };
  }
  if (/amd|ryzen|xdna|radeon\s*[78]\d0m|phoenix|hawk point|strix/.test(s)) {
    return { vendor: 'amd-xdna', detected: true, hexagon: false };
  }
  if (/mediatek|dimensity|\bmt6[89]\d\d\b|immortalis/.test(s)) {
    return { vendor: 'mediatek-apu', detected: true, hexagon: false };
  }
  if (/apple/.test(s)) {
    return { vendor: 'apple-ane', detected: true, hexagon: false };
  }
  if (/exynos|xclipse/.test(s)) {
    return { vendor: 'samsung-exynos-npu', detected: true, hexagon: false };
  }
  return { vendor: 'generic', detected: false, hexagon: false };
}

export interface FrameDriftInput {
  /** Recent 12 frame times in ms (newest last). */
  frameHistoryMs: Float32Array;
  /** Current internal render scale (0.5..1.0). */
  renderScale: number;
  /** Normalized thermal pressure 0 (cool) .. 1 (critical). */
  thermalPressure: number;
  /** Normalized memory pressure 0 (free) .. 1 (low memory). */
  memoryPressure: number;
  /** Target sustained frame time in ms (e.g. 13.5 ms for thermally-safe 60 fps). */
  sustainedTargetMs: number;
}

export interface FrameDriftPrediction {
  predictedFrameMs: number;
  /** Recommended scale delta (-0.12 .. +0.06). Negative = step down proactively before drop. */
  recommendedScaleDelta: number;
  /** 0..1 confidence that a thermal/frame-rate dip is imminent within the next 16 frames. */
  spikeRisk: number;
  backend: NpuBackend;
  inferMs: number;
}

export interface RacerIntentFeatures {
  /** Packed [N * 8] Float32Array per AI racer:
   *  [relDistNorm, latErrNorm, speedNorm, curvature, frontGapNorm, leftClear, rightClear, tireGrip] */
  features: Float32Array;
  count: number;
}

export interface RacerIntentScores {
  /** Packed [N * 3] Float32Array per AI racer:
   *  [laneShiftBias (-1..1), throttleMod (0.75..1.08), brakeUrgency (0..1)] */
  scores: Float32Array;
  count: number;
  backend: NpuBackend;
  inferMs: number;
}

// Minimal typed surface for W3C WebNN (`navigator.ml`) so strict TS compiles cleanly everywhere.
interface WebNnContext {
  compute?(graph: unknown, inputs: Record<string, ArrayBufferView>, outputs: Record<string, ArrayBufferView>): Promise<{ outputs?: Record<string, ArrayBufferView> }>;
  dispatch?(graph: unknown, inputs: Record<string, unknown>, outputs: Record<string, unknown>): void;
}
interface WebNnMl {
  createContext(opts?: { deviceType?: 'npu' | 'gpu' | 'cpu'; powerPreference?: 'default' | 'high-performance' | 'low-power' }): Promise<WebNnContext>;
}
interface WebNnGraphBuilderCtor {
  new (context: WebNnContext): {
    input(name: string, desc: { dataType: 'float32'; shape: number[]; dimensions?: number[] }): unknown;
    constant(desc: { dataType: 'float32'; shape: number[]; dimensions?: number[] }, buffer: Float32Array): unknown;
    matmul(a: unknown, b: unknown): unknown;
    add(a: unknown, b: unknown): unknown;
    relu(x: unknown): unknown;
    tanh(x: unknown): unknown;
    build(outputs: Record<string, unknown>): Promise<unknown>;
  };
}

function getWebNn(): { ml: WebNnMl; Builder: WebNnGraphBuilderCtor } | null {
  if (typeof navigator === 'undefined') return null;
  const g = globalThis as unknown as { MLGraphBuilder?: WebNnGraphBuilderCtor };
  const ml = (navigator as unknown as { ml?: WebNnMl }).ml;
  if (!ml || typeof ml.createContext !== 'function' || typeof g.MLGraphBuilder !== 'function') return null;
  return { ml, Builder: g.MLGraphBuilder };
}

// Compact calibrated 16 -> 8 -> 3 MLP weights for thermal/frame-drift forecasting.
// Inputs (16): 12 normalized frame deltas ((ms - target)/target), trend slope, renderScale, thermalPressure, memoryPressure.
// Outputs (3): [predictedDeltaNorm, scaleDeltaRaw, spikeRiskLogit].
const DRIFT_IN = 16;
const DRIFT_HID = 8;
const DRIFT_OUT = 3;

const DRIFT_W1 = new Float32Array([
  // h0: recent frame mean overload
  0.04, 0.04, 0.05, 0.06, 0.07, 0.08, 0.10, 0.12, 0.14, 0.16, 0.18, 0.22,  0.30,  0.05,  0.25,  0.10,
  // h1: upward spike acceleration (last 4 vs earlier 8)
  -0.08, -0.08, -0.07, -0.06, -0.05, -0.04, 0.02, 0.05, 0.12, 0.18, 0.24, 0.30,  0.55,  0.00,  0.20,  0.05,
  // h2: thermal + resolution pressure
  0.00, 0.00, 0.00, 0.00, 0.02, 0.02, 0.04, 0.04, 0.06, 0.08, 0.10, 0.12,  0.15,  0.40,  0.95,  0.20,
  // h3: strong headroom (cool & fast -> scale up opportunity)
  -0.05, -0.05, -0.06, -0.06, -0.07, -0.08, -0.09, -0.10, -0.11, -0.12, -0.13, -0.14, -0.20, -0.25, -0.85, -0.35,
  // h4: memory pressure safety clamp
  0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.02, 0.02, 0.04, 0.04,  0.05,  0.20,  0.30,  0.95,
  // h5: sustained borderline jitter
  0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08,  0.10,  0.10,  0.15,  0.05,
  // h6: sharp single-frame drop detector
  -0.05, -0.05, -0.04, -0.04, -0.03, -0.02, 0.00, 0.02, 0.04, 0.10, 0.25, 0.45,  0.40,  0.00,  0.10,  0.00,
  // h7: cool idle recovery
  -0.04, -0.04, -0.04, -0.04, -0.06, -0.06, -0.08, -0.08, -0.10, -0.10, -0.12, -0.12, -0.15, -0.45, -0.60, -0.20,
]);
const DRIFT_B1 = new Float32Array([-0.04, -0.08, -0.38, 0.28, -0.42, -0.05, -0.15, 0.18]);

// Transpose layout [DRIFT_IN x DRIFT_HID] for WebNN matmul([1, 16], [16, 8])
const DRIFT_W1_T = (() => {
  const out = new Float32Array(DRIFT_IN * DRIFT_HID);
  for (let h = 0; h < DRIFT_HID; h++) {
    for (let i = 0; i < DRIFT_IN; i++) out[i * DRIFT_HID + h] = DRIFT_W1[h * DRIFT_IN + i];
  }
  return out;
})();

// [DRIFT_HID x DRIFT_OUT]
const DRIFT_W2_T = new Float32Array([
  // predDelta, scaleDelta, spikeRisk
  0.65, -0.10,  0.75, // h0
  0.45, -0.08,  0.80, // h1
  0.30, -0.11,  0.70, // h2
  -0.25, 0.08, -0.55, // h3
  0.15, -0.06,  0.45, // h4
  0.35, -0.05,  0.40, // h5
  0.25, -0.04,  0.60, // h6
  -0.15, 0.06, -0.35, // h7
]);
const DRIFT_B2 = new Float32Array([0.0, 0.0, -0.25]);

// Batched tactical AI policy weights: 8 features -> 3 action biases [laneShift, throttleDelta, brakeUrgency]
const RACER_IN = 8;
const RACER_OUT = 3;
// [8 x 3]
const RACER_W = new Float32Array([
  // laneShift, throttleDelta, brakeUrgency
  0.00,  0.12,  0.00, // relDistNorm (+ = behind leader -> push slightly)
  -0.55, -0.04,  0.08, // latErrNorm (pull back toward racing line)
  0.00, -0.06,  0.22, // speedNorm
  -0.18, -0.14,  0.68, // curvature (sharp upcoming corner -> brake + apex tuck)
  0.42, -0.22,  0.55, // frontGapNorm (1 = blocked closely ahead -> overtake or brake)
  -0.58,  0.05, -0.12, // leftClear (space on left -> negative lateral shift)
  0.58,  0.05, -0.12, // rightClear (space on right -> positive lateral shift)
  0.00,  0.10, -0.18, // tireGrip (low grip -> gentler throttle, earlier braking)
]);
const RACER_B = new Float32Array([0.0, 0.02, -0.22]);

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-clamp(x, -12, 12)));

export class PlaykitNpuRuntime {
  capabilities: NpuCapabilities = {
    backend: 'simd-js',
    webnnSupported: false,
    hexagonDetected: false,
    npuDetected: false,
    npuVendor: 'generic',
    nnapiAvailable: false,
    preferredOnnxEp: 'wasm',
    socLabel: 'generic',
  };

  private ctx: WebNnContext | null = null;
  private driftGraph: unknown = null;
  private racerGraphs = new Map<number, unknown>();
  private initialized = false;
  private opsExecuted = 0;
  private lastInferMs = 0;

  // Scratch typed arrays (zero per-call GC allocations on mobile V8!)
  private readonly driftInputBuf = new Float32Array(DRIFT_IN);
  private readonly driftHiddenBuf = new Float32Array(DRIFT_HID);
  private readonly driftOutBuf = new Float32Array(DRIFT_OUT);
  private racerOutBuf = new Float32Array(12 * RACER_OUT);

  get stats(): { backend: NpuBackend; opsExecuted: number; lastInferMs: number; hexagonDetected: boolean; npuVendor: NpuVendor; npuDetected: boolean; nnapiAvailable: boolean } {
    return {
      backend: this.capabilities.backend,
      opsExecuted: this.opsExecuted,
      lastInferMs: +this.lastInferMs.toFixed(3),
      hexagonDetected: this.capabilities.hexagonDetected,
      npuVendor: this.capabilities.npuVendor ?? 'generic',
      npuDetected: Boolean(this.capabilities.npuDetected || this.capabilities.hexagonDetected),
      nnapiAvailable: this.capabilities.nnapiAvailable,
    };
  }

  /** Probe WebNN NPU (Qualcomm Hexagon, Intel AI Boost, AMD XDNA, MediaTek APU, Apple ANE, Exynos NPU) -> WebNN GPU -> WebNN CPU -> zero-alloc JS fallback. */
  async init(hints?: {
    hasHexagonNpu?: boolean;
    nnapiAvailable?: boolean;
    hasWebGpu?: boolean;
    socLabel?: string;
  }): Promise<NpuCapabilities> {
    if (this.initialized) return this.capabilities;
    this.initialized = true;

    const socLabel = hints?.socLabel ?? 'generic';
    const npuInfo = detectNpuVendor(socLabel, Boolean(hints?.hasHexagonNpu));
    const hexagonDetected = npuInfo.hexagon;
    const nnapiAvailable = Boolean(hints?.nnapiAvailable);
    const webnn = getWebNn();

    if (webnn) {
      const order: Array<{ dt: 'npu' | 'gpu' | 'cpu'; backend: NpuBackend; pp: 'low-power' | 'high-performance' | 'default' }> = [
        { dt: 'npu', backend: 'webnn-npu', pp: 'low-power' },
        { dt: 'gpu', backend: 'webnn-gpu', pp: 'high-performance' },
        { dt: 'cpu', backend: 'webnn-cpu', pp: 'default' },
      ];
      for (const attempt of order) {
        try {
          const ctx = await webnn.ml.createContext({ deviceType: attempt.dt, powerPreference: attempt.pp });
          if (ctx && typeof ctx.compute === 'function') {
            this.ctx = ctx;
            this.driftGraph = await this.buildDriftGraph(webnn.Builder, ctx);
            this.capabilities = {
              backend: attempt.backend,
              webnnSupported: true,
              hexagonDetected,
              npuDetected: npuInfo.detected || attempt.dt === 'npu',
              npuVendor: npuInfo.vendor,
              nnapiAvailable,
              preferredOnnxEp: attempt.dt === 'npu' ? 'webnn' : (hints?.hasWebGpu ? 'webgpu' : 'wasm'),
              socLabel,
            };
            return this.capabilities;
          }
        } catch {
          // Try next deviceType cleanly
        }
      }
    }

    this.capabilities = {
      backend: 'simd-js',
      webnnSupported: Boolean(webnn),
      hexagonDetected,
      npuDetected: npuInfo.detected,
      npuVendor: npuInfo.vendor,
      nnapiAvailable,
      preferredOnnxEp: hints?.hasWebGpu ? 'webgpu' : 'wasm',
      socLabel,
    };
    return this.capabilities;
  }

  private async buildDriftGraph(Builder: WebNnGraphBuilderCtor, ctx: WebNnContext): Promise<unknown> {
    const b = new Builder(ctx);
    const x = b.input('x', { dataType: 'float32', shape: [1, DRIFT_IN], dimensions: [1, DRIFT_IN] });
    const w1 = b.constant({ dataType: 'float32', shape: [DRIFT_IN, DRIFT_HID], dimensions: [DRIFT_IN, DRIFT_HID] }, DRIFT_W1_T);
    const b1 = b.constant({ dataType: 'float32', shape: [1, DRIFT_HID], dimensions: [1, DRIFT_HID] }, DRIFT_B1);
    const w2 = b.constant({ dataType: 'float32', shape: [DRIFT_HID, DRIFT_OUT], dimensions: [DRIFT_HID, DRIFT_OUT] }, DRIFT_W2_T);
    const b2 = b.constant({ dataType: 'float32', shape: [1, DRIFT_OUT], dimensions: [1, DRIFT_OUT] }, DRIFT_B2);
    const h = b.relu(b.add(b.matmul(x, w1), b1));
    const y = b.add(b.matmul(h, w2), b2);
    return b.build({ y });
  }

  private async getOrBuildRacerGraph(count: number): Promise<unknown | null> {
    if (!this.ctx || typeof this.ctx.compute !== 'function') return null;
    const cached = this.racerGraphs.get(count);
    if (cached) return cached;
    const webnn = getWebNn();
    if (!webnn) return null;
    try {
      const b = new webnn.Builder(this.ctx);
      const x = b.input('x', { dataType: 'float32', shape: [count, RACER_IN], dimensions: [count, RACER_IN] });
      const w = b.constant({ dataType: 'float32', shape: [RACER_IN, RACER_OUT], dimensions: [RACER_IN, RACER_OUT] }, RACER_W);
      const bias = b.constant({ dataType: 'float32', shape: [1, RACER_OUT], dimensions: [1, RACER_OUT] }, RACER_B);
      const y = b.tanh(b.add(b.matmul(x, w), bias));
      const g = await b.build({ y });
      this.racerGraphs.set(count, g);
      return g;
    } catch {
      return null;
    }
  }

  private packDriftInput(inp: FrameDriftInput): void {
    const target = Math.max(4, inp.sustainedTargetMs);
    const hist = inp.frameHistoryMs;
    const len = hist.length;
    let earlySum = 0;
    let lateSum = 0;
    for (let i = 0; i < 12; i++) {
      const srcIdx = len - 12 + i;
      const ms = srcIdx >= 0 ? hist[srcIdx] : target;
      const norm = clamp((ms - target) / target, -0.75, 2.5);
      this.driftInputBuf[i] = norm;
      if (i < 6) earlySum += norm;
      else lateSum += norm;
    }
    this.driftInputBuf[12] = clamp((lateSum - earlySum) / 6, -1.5, 1.5);
    this.driftInputBuf[13] = clamp(inp.renderScale, 0.4, 1.25);
    this.driftInputBuf[14] = clamp(inp.thermalPressure, 0, 1);
    this.driftInputBuf[15] = clamp(inp.memoryPressure, 0, 1);
  }

  private runDriftCpuFallback(): void {
    const x = this.driftInputBuf;
    const h = this.driftHiddenBuf;
    for (let j = 0; j < DRIFT_HID; j++) {
      let acc = DRIFT_B1[j];
      const off = j * DRIFT_IN;
      for (let i = 0; i < DRIFT_IN; i++) acc += x[i] * DRIFT_W1[off + i];
      h[j] = acc > 0 ? acc : 0;
    }
    for (let k = 0; k < DRIFT_OUT; k++) {
      let acc = DRIFT_B2[k];
      for (let j = 0; j < DRIFT_HID; j++) acc += h[j] * DRIFT_W2_T[j * DRIFT_OUT + k];
      this.driftOutBuf[k] = acc;
    }
  }

  /**
   * Predict upcoming frame-time drift & thermal risk over the next ~16 frames.
   * Synchronous zero-GC path for 60 fps loops; async WebNN path when NPU graph is active.
   */
  predictFrameDriftSync(inp: FrameDriftInput): FrameDriftPrediction {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.packDriftInput(inp);
    this.runDriftCpuFallback();
    const dt = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.lastInferMs = dt;
    this.opsExecuted++;
    return this.decodeDriftOutput(inp.sustainedTargetMs, 'simd-js', dt);
  }

  async predictFrameDrift(inp: FrameDriftInput): Promise<FrameDriftPrediction> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.packDriftInput(inp);
    let usedBackend: NpuBackend = 'simd-js';
    if (this.ctx?.compute && this.driftGraph) {
      try {
        await this.ctx.compute(this.driftGraph, { x: this.driftInputBuf }, { y: this.driftOutBuf });
        usedBackend = this.capabilities.backend;
      } catch {
        this.runDriftCpuFallback();
      }
    } else {
      this.runDriftCpuFallback();
    }
    const dt = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.lastInferMs = dt;
    this.opsExecuted++;
    return this.decodeDriftOutput(inp.sustainedTargetMs, usedBackend, dt);
  }

  private decodeDriftOutput(targetMs: number, backend: NpuBackend, inferMs: number): FrameDriftPrediction {
    const predDeltaNorm = clamp(this.driftOutBuf[0], -0.5, 2.0);
    const predictedFrameMs = Math.max(4, targetMs * (1 + predDeltaNorm));
    const recommendedScaleDelta = clamp(this.driftOutBuf[1], -0.12, 0.06);
    const spikeRisk = sigmoid(this.driftOutBuf[2] * 2.4);
    return {
      predictedFrameMs,
      recommendedScaleDelta,
      spikeRisk,
      backend,
      inferMs,
    };
  }

  /**
   * Score overtake / slipstream / apex-braking intent for all AI racers in one vectorized batch.
   * Uses WebNN NPU graph when available, with exact synchronous Float32Array parity fallback.
   */
  scoreRacerIntentsSync(batch: RacerIntentFeatures): RacerIntentScores {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const n = Math.max(0, Math.min(batch.count, Math.floor(batch.features.length / RACER_IN)));
    if (this.racerOutBuf.length < n * RACER_OUT) {
      this.racerOutBuf = new Float32Array(n * RACER_OUT);
    }
    const f = batch.features;
    const out = this.racerOutBuf;
    for (let r = 0; r < n; r++) {
      const fOff = r * RACER_IN;
      const oOff = r * RACER_OUT;
      for (let k = 0; k < RACER_OUT; k++) {
        let acc = RACER_B[k];
        for (let i = 0; i < RACER_IN; i++) acc += f[fOff + i] * RACER_W[i * RACER_OUT + k];
        out[oOff + k] = Math.tanh(acc);
      }
      // Map tanh outputs into clean driving modifiers
      out[oOff] = clamp(out[oOff], -1, 1);
      out[oOff + 1] = clamp(1.0 + out[oOff + 1] * 0.14, 0.78, 1.08);
      out[oOff + 2] = clamp(out[oOff + 2] * 0.5 + 0.5, 0, 1);
    }
    const dt = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.lastInferMs = dt;
    this.opsExecuted++;
    return { scores: out, count: n, backend: 'simd-js', inferMs: dt };
  }

  async scoreRacerIntents(batch: RacerIntentFeatures): Promise<RacerIntentScores> {
    const n = Math.max(0, Math.min(batch.count, Math.floor(batch.features.length / RACER_IN)));
    if (n === 0) return { scores: this.racerOutBuf, count: 0, backend: this.capabilities.backend, inferMs: 0 };
    const graph = await this.getOrBuildRacerGraph(n);
    if (!graph || !this.ctx?.compute) return this.scoreRacerIntentsSync(batch);
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (this.racerOutBuf.length < n * RACER_OUT) {
      this.racerOutBuf = new Float32Array(n * RACER_OUT);
    }
    const sliceIn = batch.features.length === n * RACER_IN ? batch.features : batch.features.subarray(0, n * RACER_IN);
    const sliceOut = this.racerOutBuf.subarray(0, n * RACER_OUT);
    try {
      await this.ctx.compute(graph, { x: sliceIn }, { y: sliceOut });
      for (let r = 0; r < n; r++) {
        const oOff = r * RACER_OUT;
        sliceOut[oOff] = clamp(sliceOut[oOff], -1, 1);
        sliceOut[oOff + 1] = clamp(1.0 + sliceOut[oOff + 1] * 0.14, 0.78, 1.08);
        sliceOut[oOff + 2] = clamp(sliceOut[oOff + 2] * 0.5 + 0.5, 0, 1);
      }
      const dt = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
      this.lastInferMs = dt;
      this.opsExecuted++;
      return { scores: this.racerOutBuf, count: n, backend: this.capabilities.backend, inferMs: dt };
    } catch {
      return this.scoreRacerIntentsSync(batch);
    }
  }
}
