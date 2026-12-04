// Spectra — the EQ + dynamics device.
//
// Native Web Audio, on purpose: the whole Beats graph is native nodes (graph.ts), and a mixing EQ
// is a chain of biquads with an analyser on each end — exactly what BiquadFilterNode + AnalyserNode
// give us, sample-accurate and cheap. (The ZDF argument that justified Rust for the SYNTH filter is
// about fast audio-rate cutoff modulation; a mix EQ is static or slowly automated, so biquads are
// the right, standard tool — it's what Bitwig and Pro-Q use too.)
//
// A band can be DYNAMIC: a parallel band-pass detector watches that frequency, and when it crosses
// the threshold the band's gain moves by `range` — an EQ and a multiband compressor in one curve.
//
// The minimum-phase EQ runs on Rust (rust/plajah-fx/src/master.rs, kind "spectra"): the dynamic
// bands follow sample-accurately inside the device, so they print in bounces too; tickDynamics()
// only reads their meters. The Web Audio chain (biquads + an rAF-driven follower) is the stand-in
// while the worklet loads and the fallback where it can't. Linear-phase mode stays a ConvolverNode.

import { designLinearPhaseFir } from './firEq';
import type { FxDescriptor, FxNode } from './devices';
import { createRustNode, RustFxNode } from './rustFx';

export type BandType = 'bell' | 'lowshelf' | 'highshelf' | 'highpass' | 'lowpass' | 'notch';

export interface SpectraBand {
  id: string;
  freq: number;      // Hz
  gain: number;      // dB (peaking/shelf)
  q: number;
  type: BandType;
  on: boolean;
  dynamic?: { on: boolean; threshold: number /* dB */; range: number /* dB, +boost / -cut */; };
}

export interface SpectraState {
  on: boolean;
  mode: 5 | 30;
  bands: SpectraBand[];
  /** Band-SOLO: when set to a band id, the EQ becomes a band-pass "listen" at that band's freq/Q so you
   *  can hear the resonance you're about to notch. Transient — cleared when you stop listening. */
  solo?: string;
  /** LINEAR-PHASE: process through a linear-phase FIR (firEq) instead of the minimum-phase biquads —
   *  zero phase distortion for mastering, at the cost of latency ((taps-1)/2 samples). Off = real-time. */
  linearPhase?: boolean;
}

const BQ: Record<BandType, BiquadFilterType> = {
  bell: 'peaking', lowshelf: 'lowshelf', highshelf: 'highshelf',
  highpass: 'highpass', lowpass: 'lowpass', notch: 'notch',
};

let bandSeq = 0;
export const bandId = () => `b${(bandSeq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The everyday 5-band starting point: HP, low bell, mid bell, presence bell, air shelf. */
export function defaultBands5(): SpectraBand[] {
  return [
    { id: bandId(), freq: 40, gain: 0, q: 0.7, type: 'highpass', on: true },
    { id: bandId(), freq: 180, gain: 0, q: 1.0, type: 'bell', on: true },
    { id: bandId(), freq: 900, gain: 0, q: 1.2, type: 'bell', on: true },
    { id: bandId(), freq: 3500, gain: 0, q: 1.0, type: 'bell', on: true },
    { id: bandId(), freq: 12000, gain: 0, q: 0.7, type: 'highshelf', on: true },
  ];
}

/** Surgical mode fills in to ~30 bands on a log grid; the 5 musical bands stay, the rest are flat
 *  bells you reach for when you need them. */
export function expandTo30(bands5: SpectraBand[]): SpectraBand[] {
  const out = [...bands5];
  const have = new Set(bands5.map((b) => Math.round(b.freq)));
  for (let i = 0; i < 30; i++) {
    const f = Math.round(30 * Math.pow(20000 / 30, i / 29));
    if ([...have].some((h) => Math.abs(Math.log2(h / f)) < 0.18)) continue; // skip near an existing band
    out.push({ id: bandId(), freq: f, gain: 0, q: 3.0, type: 'bell', on: true });
  }
  return out.sort((a, b) => a.freq - b.freq);
}

export function defaultSpectra(): SpectraState {
  return { on: true, mode: 5, bands: defaultBands5() };
}

/** The Web Audio device: a chain of biquads with pre/post analysers, plus per-dynamic-band detectors. */
class WebAudioSpectraEQ {
  readonly input: GainNode;
  readonly output: GainNode;
  private ctx: BaseAudioContext;
  private pre: AnalyserNode;
  private post: AnalyserNode;
  private filters = new Map<string, BiquadFilterNode>();
  private detectors = new Map<string, { bp: BiquadFilterNode; an: AnalyserNode; buf: Float32Array; smoothedGain: number }>();
  private order: string[] = [];
  private bandsById = new Map<string, SpectraBand>();
  private freqScratch = new Float32Array(0);
  private soloBP: BiquadFilterNode | null = null;
  private conv: ConvolverNode | null = null;
  private readonly linTaps = 8192;
  /** FIR latency in samples while linear-phase is engaged (0 in the minimum-phase default). */
  latencySamples = 0;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.pre = ctx.createAnalyser(); this.pre.fftSize = 2048; this.pre.smoothingTimeConstant = 0.6;
    this.post = ctx.createAnalyser(); this.post.fftSize = 2048; this.post.smoothingTimeConstant = 0.6;
    this.input.connect(this.pre);
    // start as a passthrough until setState wires the chain
    this.input.connect(this.output);
    this.output.connect(this.post);
  }

  /** (Re)build the biquad chain from state. Idempotent — filters are reused by band id. */
  setState(state: SpectraState): void {
    // disconnect current chain from input
    try { this.input.disconnect(); } catch { /* */ }
    this.input.connect(this.pre);

    // Band-SOLO listen: route input through a single band-pass at the soloed band and stop — you hear
    // only that region. Overrides the normal chain until solo is cleared.
    const soloBand = state.solo ? state.bands.find((b) => b.id === state.solo) : undefined;
    if (soloBand) {
      if (!this.soloBP) this.soloBP = this.ctx.createBiquadFilter();
      this.soloBP.type = 'bandpass';
      this.soloBP.frequency.value = Math.max(20, Math.min(20000, soloBand.freq));
      this.soloBP.Q.value = Math.max(2, Math.min(18, (soloBand.q || 1) * 4));
      try { this.soloBP.disconnect(); } catch { /* */ }
      this.input.connect(this.soloBP);
      this.soloBP.connect(this.output);
      // tear down the normal chain's filters so nothing else passes
      for (const id of [...this.filters.keys()]) { try { this.filters.get(id)!.disconnect(); } catch { /* */ } this.filters.delete(id); }
      for (const id of [...this.detectors.keys()]) this.dropDetector(id);
      this.order = []; this.bandsById = new Map();
      return;
    }
    if (this.soloBP) { try { this.soloBP.disconnect(); } catch { /* */ } }

    // LINEAR-PHASE: route through a FIR convolver built from the band curve (firEq) — zero phase
    // distortion, at the cost of (taps-1)/2 samples of latency. Overrides the biquad chain.
    const lpBands = state.on ? state.bands.filter((b) => b.on) : [];
    if (state.on && state.linearPhase && lpBands.length) {
      const kernel = designLinearPhaseFir(lpBands, this.ctx.sampleRate, this.linTaps);
      if (!this.conv) this.conv = this.ctx.createConvolver();
      const ir = this.ctx.createBuffer(2, kernel.length, this.ctx.sampleRate);
      ir.getChannelData(0).set(kernel); ir.getChannelData(1).set(kernel);
      this.conv.normalize = false; this.conv.buffer = ir;
      for (const id of [...this.filters.keys()]) { try { this.filters.get(id)!.disconnect(); } catch { /* */ } this.filters.delete(id); }
      for (const id of [...this.detectors.keys()]) this.dropDetector(id);
      this.order = []; this.bandsById = new Map();
      try { this.conv.disconnect(); } catch { /* */ }
      this.input.connect(this.conv); this.conv.connect(this.output);
      this.latencySamples = (this.linTaps - 1) / 2;
      return;
    }
    if (this.conv) { try { this.conv.disconnect(); } catch { /* */ } }
    this.latencySamples = 0;

    const active = state.on ? state.bands.filter((b) => b.on) : [];
    this.order = active.map((b) => b.id);
    this.bandsById = new Map(active.map((b) => [b.id, b]));

    // ensure a BiquadFilter per active band
    for (const b of active) {
      let f = this.filters.get(b.id);
      if (!f) { f = this.ctx.createBiquadFilter(); this.filters.set(b.id, f); }
      f.type = BQ[b.type];
      f.frequency.value = Math.max(20, Math.min(20000, b.freq));
      f.Q.value = Math.max(0.1, Math.min(18, b.q));
      f.gain.value = b.gain;
      this.ensureDetector(b);
    }
    // drop filters/detectors for bands no longer present
    for (const id of [...this.filters.keys()]) if (!this.bandsById.has(id)) { try { this.filters.get(id)!.disconnect(); } catch { /* */ } this.filters.delete(id); }
    for (const id of [...this.detectors.keys()]) if (!this.bandsById.has(id) || !this.bandsById.get(id)!.dynamic?.on) this.dropDetector(id);

    // wire input → f0 → f1 → ... → output
    let node: AudioNode = this.input;
    for (const id of this.order) {
      const f = this.filters.get(id)!;
      try { f.disconnect(); } catch { /* */ }
      node.connect(f);
      node = f;
    }
    node.connect(this.output);
  }

  private ensureDetector(b: SpectraBand): void {
    if (!b.dynamic?.on) { this.dropDetector(b.id); return; }
    let d = this.detectors.get(b.id);
    if (!d) {
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = Math.max(1, b.q);
      const an = this.ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.5;
      this.input.connect(bp); bp.connect(an);
      d = { bp, an, buf: new Float32Array(an.fftSize), smoothedGain: b.gain };
      this.detectors.set(b.id, d);
    }
    d.bp.frequency.value = Math.max(20, Math.min(20000, b.freq));
  }
  private dropDetector(id: string): void {
    const d = this.detectors.get(id);
    if (d) { try { d.bp.disconnect(); } catch { /* */ } this.detectors.delete(id); }
  }

  /** Call each animation frame while live: move dynamic bands toward gain±range across the
   *  threshold. Returns per-band reduction (dB) for the meter, keyed by band id. */
  tickDynamics(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, d] of this.detectors) {
      const band = this.bandsById.get(id); const f = this.filters.get(id);
      if (!band?.dynamic?.on || !f) continue;
      d.an.getFloatTimeDomainData(d.buf);
      let rms = 0; for (let i = 0; i < d.buf.length; i++) rms += d.buf[i] * d.buf[i];
      rms = Math.sqrt(rms / d.buf.length);
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
      // over threshold → apply range; below → return to static gain. Smooth for a musical attack.
      const target = db > band.dynamic.threshold ? band.gain + band.dynamic.range : band.gain;
      d.smoothedGain += (target - d.smoothedGain) * 0.25;
      f.gain.setTargetAtTime(d.smoothedGain, this.ctx.currentTime, 0.02);
      out[id] = +(d.smoothedGain - band.gain).toFixed(2);
    }
    return out;
  }

  /** Frequency magnitude (dB) for drawing the spectrum. `post` = after the EQ, else the input. */
  spectrum(which: 'pre' | 'post'): Float32Array {
    const a = which === 'post' ? this.post : this.pre;
    if (this.freqScratch.length !== a.frequencyBinCount) this.freqScratch = new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(this.freqScratch);
    return this.freqScratch;
  }
  get sampleRate(): number { return this.ctx.sampleRate; }
  get binCount(): number { return this.pre.frequencyBinCount; }

  dispose(): void {
    try { this.input.disconnect(); this.output.disconnect(); this.pre.disconnect(); this.post.disconnect(); } catch { /* */ }
    for (const f of this.filters.values()) { try { f.disconnect(); } catch { /* */ } }
    for (const id of [...this.detectors.keys()]) this.dropDetector(id);
    try { this.soloBP?.disconnect(); } catch { /* */ }
    try { this.conv?.disconnect(); } catch { /* */ }
    this.filters.clear();
  }
}

/**
 * Analytic magnitude of the EQ curve at a frequency (dB) — for drawing the curve line without
 * reading the graph. Sums each band's biquad response (RBJ cookbook transfer magnitudes).
 */
export function curveMagnitudeDb(bands: SpectraBand[], freq: number, sampleRate = 48000): number {
  let db = 0;
  for (const b of bands) {
    if (!b.on) continue;
    db += bandMagnitudeDb(b, freq, sampleRate);
  }
  return db;
}

/** The linear Q the filter really runs at: Web Audio's (and the Rust device's) highpass/lowpass Q
 *  is a resonance in dB, and its shelves ignore Q (slope S = 1, i.e. Q = 1/√2). */
function effectiveQ(b: SpectraBand): number {
  const q = Math.max(0.1, Math.min(18, b.q));
  if (b.type === 'highpass' || b.type === 'lowpass') return Math.pow(10, q / 20);
  if (b.type === 'lowshelf' || b.type === 'highshelf') return Math.SQRT1_2;
  return q;
}

function bandMagnitudeDb(b: SpectraBand, f: number, sr: number): number {
  const w = (2 * Math.PI * f) / sr;
  const cw = Math.cos(w), sw = Math.sin(w);
  const A = Math.pow(10, b.gain / 40);
  const w0 = (2 * Math.PI * Math.max(20, Math.min(20000, b.freq))) / sr;
  const alpha = Math.sin(w0) / (2 * effectiveQ(b));
  const c0 = Math.cos(w0);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  switch (b.type) {
    case 'bell':
      b0 = 1 + alpha * A; b1 = -2 * c0; b2 = 1 - alpha * A;
      a0 = 1 + alpha / A; a1 = -2 * c0; a2 = 1 - alpha / A; break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) - (A - 1) * c0 + s); b1 = 2 * A * ((A - 1) - (A + 1) * c0); b2 = A * ((A + 1) - (A - 1) * c0 - s);
      a0 = (A + 1) + (A - 1) * c0 + s; a1 = -2 * ((A - 1) + (A + 1) * c0); a2 = (A + 1) + (A - 1) * c0 - s; break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * ((A + 1) + (A - 1) * c0 + s); b1 = -2 * A * ((A - 1) + (A + 1) * c0); b2 = A * ((A + 1) + (A - 1) * c0 - s);
      a0 = (A + 1) - (A - 1) * c0 + s; a1 = 2 * ((A - 1) - (A + 1) * c0); a2 = (A + 1) - (A - 1) * c0 - s; break;
    }
    case 'highpass':
      b0 = (1 + c0) / 2; b1 = -(1 + c0); b2 = (1 + c0) / 2; a0 = 1 + alpha; a1 = -2 * c0; a2 = 1 - alpha; break;
    case 'lowpass':
      b0 = (1 - c0) / 2; b1 = 1 - c0; b2 = (1 - c0) / 2; a0 = 1 + alpha; a1 = -2 * c0; a2 = 1 - alpha; break;
    case 'notch':
      b0 = 1; b1 = -2 * c0; b2 = 1; a0 = 1 + alpha; a1 = -2 * c0; a2 = 1 - alpha; break;
  }
  // |H(e^jw)| = |B(e^jw)| / |A(e^jw)|
  const numRe = b0 + b1 * cw + b2 * Math.cos(2 * w), numIm = -(b1 * sw + b2 * Math.sin(2 * w));
  const denRe = a0 + a1 * cw + a2 * Math.cos(2 * w), denIm = -(a1 * sw + a2 * Math.sin(2 * w));
  const mag = Math.hypot(numRe, numIm) / Math.max(1e-9, Math.hypot(denRe, denIm));
  return 20 * Math.log10(Math.max(1e-6, mag));
}

// ── The Rust-backed device ───────────────────────────────────────────────────────

/** Band slots of the Rust "spectra" kind (master.rs SPECTRA_BANDS); bands past this are ignored. */
export const SPECTRA_MAX_BANDS = 48;
const TYPE_INDEX: Record<BandType, number> = { bell: 0, lowshelf: 1, highshelf: 2, highpass: 3, lowpass: 4, notch: 5 };
const BAND_FIELDS = [['on', 0], ['type', 0], ['freq', 1000], ['gain', 0], ['q', 1], ['dyn', 0], ['thr', -24], ['range', -6]] as const;

const SPECTRA_DESC: FxDescriptor = {
  type: 'spectra', label: 'Spectra', category: 'eq', color: '#00DAF3', blurb: 'Master EQ',
  params: [
    { key: 'on', label: 'on', min: 0, max: 1, default: 1 },
    { key: 'solo', label: 'solo', min: -1, max: SPECTRA_MAX_BANDS - 1, default: -1 },
    ...Array.from({ length: SPECTRA_MAX_BANDS }, (_, k) => BAND_FIELDS.map(([f, def]) => ({ key: `b${k}${f}`, label: `b${k}${f}`, min: -1e9, max: 1e9, default: def }))).flat(),
  ],
  create: (ctx) => new WebAudioSpectraFx(ctx),
};

function spectraParams(s: SpectraState): Record<string, number> {
  const bands = s.bands.slice(0, SPECTRA_MAX_BANDS);
  const solo = s.solo ? bands.findIndex((b) => b.id === s.solo) : -1;
  // Solo listens even with the EQ off (as the Web Audio device did).
  const p: Record<string, number> = { on: s.on || solo >= 0 ? 1 : 0, solo };
  bands.forEach((b, k) => {
    p[`b${k}on`] = b.on ? 1 : 0;
    p[`b${k}type`] = TYPE_INDEX[b.type] ?? 0;
    p[`b${k}freq`] = b.freq; p[`b${k}gain`] = b.gain; p[`b${k}q`] = b.q;
    p[`b${k}dyn`] = b.dynamic?.on ? 1 : 0;
    p[`b${k}thr`] = b.dynamic?.threshold ?? -24; p[`b${k}range`] = b.dynamic?.range ?? 0;
  });
  return p;
}

/** The Web Audio device as an FxNode stand-in; SpectraEQ hands it the state directly. */
class WebAudioSpectraFx implements FxNode {
  readonly eq: WebAudioSpectraEQ;
  constructor(ctx: BaseAudioContext) { this.eq = new WebAudioSpectraEQ(ctx); }
  get input(): AudioNode { return this.eq.input; }
  get output(): AudioNode { return this.eq.output; }
  setParams(): void { /* driven through setState by SpectraEQ */ }
  dispose(): void { this.eq.dispose(); }
}

/** The live device: Rust minimum-phase EQ (or its Web Audio stand-in), or the linear-phase FIR. */
export class SpectraEQ {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly pre: AnalyserNode;
  private readonly post: AnalyserNode;
  private readonly fx: FxNode;
  private stand: WebAudioSpectraFx | null = null;
  private lin: WebAudioSpectraEQ | null = null;
  private route: 'fx' | 'lin' | null = null;
  private state: SpectraState | null = null;
  private freqScratch = new Float32Array(0);
  /** FIR latency in samples while linear-phase is engaged (0 in the minimum-phase default). */
  latencySamples = 0;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.pre = ctx.createAnalyser(); this.pre.fftSize = 2048; this.pre.smoothingTimeConstant = 0.6;
    this.post = ctx.createAnalyser(); this.post.fftSize = 2048; this.post.smoothingTimeConstant = 0.6;
    this.input.connect(this.pre);
    this.output.connect(this.post);
    this.fx = createRustNode(ctx, SPECTRA_DESC, () => (this.stand = new WebAudioSpectraFx(ctx)), { meters: SPECTRA_MAX_BANDS });
    this.fx.output.connect(this.output);
    this.setRoute('fx');
  }

  private setRoute(r: 'fx' | 'lin'): void {
    if (r === this.route) return;
    try { this.input.disconnect(); } catch { /* */ }
    this.input.connect(this.pre);
    if (r === 'lin') {
      if (!this.lin) { this.lin = new WebAudioSpectraEQ(this.ctx); this.lin.output.connect(this.output); }
      this.input.connect(this.lin.input);
    } else {
      this.input.connect(this.fx.input);
    }
    this.route = r;
  }

  private get rustLive(): boolean { return this.fx instanceof RustFxNode && this.fx.live; }

  setState(state: SpectraState): void {
    this.state = state;
    const linear = !state.solo && state.on && !!state.linearPhase && state.bands.some((b) => b.on);
    if (linear) {
      this.setRoute('lin');
      this.lin!.setState(state);
      this.latencySamples = this.lin!.latencySamples;
      this.fx.setParams({ on: 0, solo: -1 });
      return;
    }
    this.setRoute('fx');
    this.latencySamples = 0;
    this.fx.setParams(spectraParams(state));
    if (!this.rustLive) this.stand?.eq.setState(state);
  }

  /** Resolves once the Rust device is in the path (or it has settled on the Web Audio fallback). */
  ready(): Promise<void> { return this.fx.ready?.() ?? Promise.resolve(); }

  /** Per-band dynamic gain offset (dB) for the meter, keyed by band id. Call each animation frame
   *  while live; on the Web Audio stand-in this also drives its follower. */
  tickDynamics(): Record<string, number> {
    const s = this.state;
    if (!s || this.route === 'lin') return {};
    if (!this.rustLive) return this.stand?.eq.tickDynamics() ?? {};
    const m = (this.fx as RustFxNode).meters();
    const out: Record<string, number> = {};
    s.bands.slice(0, SPECTRA_MAX_BANDS).forEach((b, k) => {
      if (b.on && b.dynamic?.on) out[b.id] = +(m?.[k] ?? 0).toFixed(2);
    });
    return out;
  }

  /** Frequency magnitude (dB) for drawing the spectrum. `post` = after the EQ, else the input. */
  spectrum(which: 'pre' | 'post'): Float32Array {
    const a = which === 'post' ? this.post : this.pre;
    if (this.freqScratch.length !== a.frequencyBinCount) this.freqScratch = new Float32Array(a.frequencyBinCount);
    a.getFloatFrequencyData(this.freqScratch);
    return this.freqScratch;
  }
  get sampleRate(): number { return this.ctx.sampleRate; }
  get binCount(): number { return this.pre.frequencyBinCount; }

  dispose(): void {
    this.fx.dispose();
    this.lin?.dispose();
    for (const n of [this.input, this.output, this.pre, this.post]) { try { n.disconnect(); } catch { /* */ } }
  }
}
