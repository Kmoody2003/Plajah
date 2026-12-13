// Fabula per-clip / per-track audio DSP graph.
//
// Timeline audio (audio-track clips + the linked audio of `av` video clips) plays through a
// <audio> element. This routes that element through a Web Audio chain so the editor can apply
// real-time gain, pan, a 5-band EQ, and a compressor — at BOTH the clip and the track stage,
// exactly like a Resolve/Premiere channel strip:
//
//   MediaElement → [clip EQ ×5] → [clip comp] → clip makeup
//                → [track EQ ×5] → [track comp] → track makeup → pan → gain → destination
//
// Only one clip is live per audio track at a time (see renderMonitor), so a single strip per
// track element is sufficient. Graphs are keyed by element (WeakMap) so we never build the
// MediaElementSource twice (which throws) and dead elements get collected.

export const EQ_BANDS: { f: number; type: BiquadFilterType; q?: number }[] = [
  { f: 80, type: 'lowshelf' },
  { f: 250, type: 'peaking', q: 1 },
  { f: 1000, type: 'peaking', q: 1 },
  { f: 4000, type: 'peaking', q: 1 },
  { f: 12000, type: 'highshelf' },
];

export const EQ_LABELS = ['80', '250', '1k', '4k', '12k'];

export interface CompSettings { on: boolean; threshold: number; ratio: number; attack: number; release: number; knee: number; makeup: number; }
// Non-destructive cleanup from the AudioEditor (Sound Forge-style). All parameters, never baked into
// the media — applied live (HPF/LPF/hum/trim via biquads) and at render (plus spectral gate `denoise`).
export interface CleanSettings { hpf: number; lpf: number; hum: 0 | 50 | 60; trim: number; denoise: number; normalize: boolean; }
export interface ClipAudio { vol: number; eq: number[]; comp: CompSettings; clean?: CleanSettings; }
export interface TrackAudio { vol?: number; pan?: number; mute?: boolean; eq?: number[]; comp?: Partial<CompSettings>; sendReverb?: number; sendDelay?: number; inserts?: FxInstance[]; }
export const REVERB_PRESETS = ['room', 'chamber', 'hall', 'plate', 'cathedral'] as const;
export type ReverbPreset = typeof REVERB_PRESETS[number];

export const COMP_DEFAULT: CompSettings = { on: false, threshold: -24, ratio: 3, attack: 0.003, release: 0.25, knee: 30, makeup: 0 };
// hpf/lpf 0 = bypass (nyquist); hum 0 = off; trim in dB; denoise 0..1; normalize is a render-only peak lift.
export const CLEAN_DEFAULT: CleanSettings = { hpf: 0, lpf: 0, hum: 0, trim: 0, denoise: 0, normalize: false };
export const CLIP_AUDIO_DEFAULT: ClipAudio = { vol: 1, eq: [0, 0, 0, 0, 0], comp: { ...COMP_DEFAULT } };

import { platformAudio } from '../mediaEngine/audioRuntime';
import { isWindowsApp, listWindowsAudioDevices, selectWindowsAudioDevice } from '../windowsBridgeService';
import { FxChainHost, softClipCurve, SpectraEQ, MasteringChain, type FxInstance, type SpectraState, type MasteringState } from './audioFx';
import { ConvolverSlot } from '../melos/gpu/ConvolverSlot';
import { ImmersiveBus, SpatialSource, spatialFromTrack, IMMERSIVE_DEFAULTS, type ImmersiveSettings } from '../audio/immersive/ImmersiveBus';
let _ctx: AudioContext | null = null;
export function getAudioCtx(): AudioContext | null {
  if (_ctx) return _ctx;
  try {
    // DAW-grade context: 48kHz pro rate + interactive latency hint (smallest safe buffer the
    // browser will give us → lowest round-trip). Falls back to defaults if the UA rejects them.
    _ctx = platformAudio.getContext();
    installResumeOnGesture(_ctx);
    return _ctx;
  } catch { return null; }
}

/** Live engine telemetry for the mixing-console readout. */
export function audioEngineInfo(): { sampleRate: number; baseLatencyMs: number; outputLatencyMs: number; maxChannels: number; state: string } {
  const c = _ctx;
  if (!c) return { sampleRate: 0, baseLatencyMs: 0, outputLatencyMs: 0, maxChannels: 0, state: 'none' };
  return {
    sampleRate: c.sampleRate,
    baseLatencyMs: Math.round(((c as any).baseLatency || 0) * 100000) / 100,
    outputLatencyMs: Math.round(((c as any).outputLatency || 0) * 100000) / 100,
    maxChannels: c.destination.maxChannelCount || 2,
    state: c.state,
  };
}

/** Output devices (audiooutput). Supports Chromium devices + Windows native ASIO and WASAPI Exclusive. */
export async function listOutputDevices(): Promise<{ deviceId: string; label: string }[]> {
  const result: { deviceId: string; label: string }[] = [];

  if (isWindowsApp()) {
    try {
      const nativeDevs = await listWindowsAudioDevices();
      for (const nd of nativeDevs) {
        const tag = nd.driverType === 'ASIO' ? '[ASIO]' : nd.driverType === 'WASAPI_EXCLUSIVE' ? '[WASAPI Exclusive]' : '[Windows Audio]';
        result.push({
          deviceId: nd.id,
          label: `${tag} ${nd.name}${nd.minBufferFrames ? ` (${nd.minBufferFrames} spls)` : ''}`,
        });
      }
    } catch { }
  }

  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    for (const d of devs) {
      if (d.kind === 'audiooutput') {
        result.push({ deviceId: d.deviceId, label: d.label || `Output ${d.deviceId.slice(0, 6)}` });
      }
    }
  } catch { }

  return result;
}

/** Route the whole engine to a specific hardware output (ASIO / WASAPI / AudioContext.setSinkId). */
export async function setOutputDevice(sinkId: string): Promise<boolean> {
  if (isWindowsApp() && (sinkId.startsWith('asio:') || sinkId.startsWith('wasapi:'))) {
    const driverType = sinkId.startsWith('asio:') ? 'ASIO' : 'WASAPI_EXCLUSIVE';
    return await selectWindowsAudioDevice(sinkId, driverType);
  }
  try {
    if (_ctx && typeof (_ctx as any).setSinkId === 'function') { await (_ctx as any).setSinkId(sinkId); return true; }
    return false;
  } catch (e) { console.warn('[audioGraph] setSinkId failed', e); return false; }
}

/** Request N-channel output when the hardware supports it (surround interfaces). */
export function setOutputChannels(n: number): number {
  if (!_ctx) return 0;
  const max = _ctx.destination.maxChannelCount || 2;
  const want = Math.max(1, Math.min(n, max));
  try { _ctx.destination.channelCount = want; _ctx.destination.channelInterpretation = 'discrete'; } catch { /* */ }
  return want;
}

// A MediaElementSource routes the element's audio THROUGH the context, so if the context is
// suspended (browsers start it suspended until a user gesture) nothing is audible — that made all
// timeline audio go silent once the DSP graph was introduced. Resume on any interaction so audio
// always plays. Kept until the context is running, then the listeners self-remove.
export function resumeAudioCtx() { if (_ctx && _ctx.state === 'suspended') _ctx.resume().catch(() => {}); }
function installResumeOnGesture(ctx: AudioContext) {
  const evs = ['pointerdown', 'mousedown', 'keydown', 'touchstart'];
  const resume = () => {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (ctx.state === 'running') evs.forEach((e) => window.removeEventListener(e, resume, true));
  };
  evs.forEach((e) => window.addEventListener(e, resume, { capture: true, passive: true }));
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const dbToGain = (db: number) => Math.pow(10, (db || 0) / 20);

/** Wrap a raw peak sampler with a time-based peak-hold decay (mirrors Melos): a
 *  transient drum hit lasts a few ms and, sampled once per animation frame, flickers
 *  so briefly the meter looks dead. Hold the peak and fall it on a time constant so
 *  it reads correctly no matter how often the meter is polled. */
export function makeHeldMeter(read: () => number, tau = 0.2): () => number {
  let held = 0, last = 0;
  return () => {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    if (last) held *= Math.exp(-Math.max(0, now - last) / tau);
    last = now;
    const p = read();
    if (p > held) held = p;
    return held;
  };
}

interface Graph {
  ctx: AudioContext;
  hpf: BiquadFilterNode; lpf: BiquadFilterNode; hum: BiquadFilterNode; trim: GainNode; // cleanup pre-stage
  clipEq: BiquadFilterNode[]; trackEq: BiquadFilterNode[];
  clipComp: DynamicsCompressorNode; clipMk: GainNode;
  trackComp: DynamicsCompressorNode; trackMk: GainNode;
  insertHost: FxChainHost;  // Melos-shared FX insert chain (empty = passthrough)
  pan: StereoPannerNode | null; gain: GainNode; analyser: AnalyserNode;
  sendR: GainNode; sendD: GainNode; // post-fader aux sends → reverb / delay buses
  resume(): void;
  apply(clip: ClipAudio | undefined, track: TrackAudio | undefined): void;
  level(): number; // instantaneous peak 0..1 (post-fader)
}

// trackId → live peak sampler, so the timeline's per-track meters can read the audible level
// without re-plumbing the graph up into React. Populated by AudioLayer while a clip is live.
// 'master' is always the master-bus meter once the engine is running.
export const meterRegistry = new Map<string, () => number>();

// ---- master bus: every channel strip sums here, then one path to the hardware ----
//   strip → masterGain → [brickwall limiter] → masterAnalyser → ctx.destination
interface GroupBus { input: GainNode; insert: FxChainHost; gain: GainNode; analyser: AnalyserNode; meterBuf: Float32Array; }
export const GROUP_LABELS = ['A', 'B', 'C', 'D'] as const;
let _master: { input: GainNode; eq: SpectraEQ; mastering: MasteringChain; suite: FxChainHost; gain: GainNode; limiter: WaveShaperNode; makeup: GainNode; analyser: AnalyserNode; limiterOn: boolean; groups: GroupBus[] } | null = null;
function getMasterBus(ctx: AudioContext) {
  if (_master) return (_master as any); // strips connect to .input
  const input = ctx.createGain();       // sum point — strips connect here
  // Master processing chain (mirrors Melos): Spectra EQ → Mastering "Pressing"
  // (Era/Engineer) → FX suite → fader → soft-clip. Each starts as a passthrough.
  const eq = new SpectraEQ(ctx);
  const mastering = new MasteringChain(ctx);
  const suite = new FxChainHost(ctx);
  const gain = ctx.createGain();        // master fader
  // Master brickwall = memoryless soft-clip (mirrors Melos). A DynamicsCompressor
  // limiter (ratio 20) crushed the whole sum and DUCKED layers when tracks stacked —
  // one loud track pumped everything down. The soft-clip leaves the body linear
  // (to ~-4.4 dB) with a tanh knee into a -1 dBFS ceiling, so layers stay full.
  const limiter = ctx.createWaveShaper(); limiter.curve = softClipCurve(-1); limiter.oversample = '4x';
  const makeup = ctx.createGain(); makeup.gain.value = 1;
  const analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.2;
  input.connect(eq.input); eq.output.connect(mastering.input); mastering.output.connect(suite.input); suite.output.connect(gain);
  gain.connect(limiter); limiter.connect(makeup); makeup.connect(analyser); analyser.connect(platformAudio.output('fabula'));
  const buf = new Float32Array(analyser.fftSize);
  meterRegistry.set('master', makeHeldMeter(() => {
    try { analyser.getFloatTimeDomainData(buf); let p = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > p) p = a; } return p; } catch { return 0; }
  }));
  // Four group submix buses (A–D). A track can route to a group instead of straight
  // to the master; the group has its own insert FX + fader, then feeds the master
  // sum point — so you can process a whole stem (all drums, all vocals) at once.
  const groups: GroupBus[] = GROUP_LABELS.map(() => {
    const gin = ctx.createGain();
    const gInsert = new FxChainHost(ctx);
    const ggain = ctx.createGain();
    const gan = ctx.createAnalyser(); gan.fftSize = 256; gan.smoothingTimeConstant = 0.2;
    gin.connect(gInsert.input); gInsert.output.connect(ggain); ggain.connect(gan); gan.connect(input);
    return { input: gin, insert: gInsert, gain: ggain, analyser: gan, meterBuf: new Float32Array(gan.fftSize) };
  });
  groups.forEach((g, i) => meterRegistry.set(`group:${GROUP_LABELS[i]}`, makeHeldMeter(() => {
    try { g.analyser.getFloatTimeDomainData(g.meterBuf); let p = 0; for (let k = 0; k < g.meterBuf.length; k++) { const a = Math.abs(g.meterBuf[k]); if (a > p) p = a; } return p; } catch { return 0; }
  })));
  _master = { input, eq, mastering, suite, gain, limiter, makeup, analyser, limiterOn: true, groups };
  return (_master as any);
}
/** A group submix bus input (0..3 → A..D) for a track to route into, or null. */
export function getGroupInput(idx: number): GainNode | null {
  const m = _master; return m && idx >= 0 && idx < m.groups.length ? m.groups[idx].input : null;
}
/** Group index (0..3) for a label 'A'..'D', or -1. */
export function groupIndex(label: string | number | undefined | null): number {
  if (typeof label === 'number') return label >= 0 && label < 4 ? label : -1;
  return label ? GROUP_LABELS.indexOf(label as any) : -1;
}
/** Insert FX chain on a group bus (Melos devices; empty = passthrough). */
export function setGroupInserts(idx: number, instances: FxInstance[]) {
  const m = _master; if (m && m.groups[idx]) m.groups[idx].insert.setChain(Array.isArray(instances) ? instances : []);
}
/** Group bus fader (0..1.5). */
export function setGroupGain(idx: number, v: number) {
  const m = _master; if (m && m.groups[idx]) m.groups[idx].gain.gain.value = Math.max(0, v);
}
/** Master FX suite — Melos devices on the whole mix (empty = passthrough). */
export function setMasterInserts(instances: FxInstance[]) {
  if (_master) _master.suite.setChain(Array.isArray(instances) ? instances : []);
}
/** Master surgical/dynamic EQ (Melos SpectraEQ). */
export function setMasterEq(state: SpectraState) { if (_master) _master.eq.setState(state); }
/** Master "Pressing" mastering chain (Era × Engineer, tilt/drive/width/glue). */
export function setMasterMastering(state: MasteringState) { if (_master) _master.mastering.setState(state); }
/** The master-bus node + context for the shared Meter Bridge to tap (post-limiter,
 *  full stereo). Null until the mixer is built by the first audio clip. */
export function masterMeterTap(): { ctx: BaseAudioContext; node: AudioNode } | null {
  const ctx = getAudioCtx();
  return _master && ctx ? { ctx, node: _master.makeup } : null;
}
/** The master bus analyser (post-limiter) — drives audio-reactive effects in the monitor.
 *  Null until the mixer has been built by the first audio clip. */
export function masterAnalyser(): AnalyserNode | null { return _master ? _master.analyser : null; }

/** Master fader (0..1.5). */
export function setMasterGain(v: number) { if (_master) _master.gain.gain.value = Math.max(0, v); }
/** Bypass/engage the brickwall limiter (re-patch gain → limiter or gain → makeup). */
export function setMasterLimiter(on: boolean) {
  if (!_master) return; if (_master.limiterOn === on) return;
  const m = _master; m.limiterOn = on;
  try { m.gain.disconnect(); m.limiter.disconnect(); } catch { /* */ }
  if (on) { m.gain.connect(m.limiter); m.limiter.connect(m.makeup); }
  else { m.gain.connect(m.makeup); }
}
/** Master GR meter. The soft-clip brickwall is memoryless (no time-varying gain
 *  reduction), so it reports 0 — layers stay full instead of being ducked. */
export function masterReduction(): number { return 0; }

// ---- FX aux buses: convolution REVERB + feedback DELAY, fed by per-track sends ----
//   channel post-fader → sendReverb → reverbConvolver → reverbWet → master.input
//                      → sendDelay  → delay(+feedback) → delayWet  → master.input
export const REVERB_SPECS: Record<ReverbPreset, { seconds: number; decay: number; bright: number }> = {
  room: { seconds: 0.8, decay: 3.0, bright: 0.5 },
  chamber: { seconds: 1.6, decay: 2.6, bright: 0.6 },
  hall: { seconds: 2.8, decay: 2.2, bright: 0.45 },
  plate: { seconds: 1.8, decay: 2.4, bright: 0.9 },
  cathedral: { seconds: 4.5, decay: 1.8, bright: 0.4 },
};
/** Procedural impulse response — exponentially-decaying filtered noise (no IR files needed).
 *  Exported so the OFFLINE render can build the identical reverb (export parity). */
export function makeIR(ctx: BaseAudioContext, preset: ReverbPreset): AudioBuffer {
  const s = REVERB_SPECS[preset]; const sr = ctx.sampleRate; const len = Math.max(1, Math.floor(sr * s.seconds));
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0; const bright = 0.02 + s.bright * 0.5; // one-pole tone control
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, s.decay);
      const white = (Math.random() * 2 - 1) * env;
      lp += bright * (white - lp);
      d[i] = lp;
    }
  }
  return ir;
}
let _fx: { reverbSend: GainNode; conv: ConvolverSlot; reverbWet: GainNode; delaySend: GainNode; delay: DelayNode; fb: GainNode; delayWet: GainNode; preset: ReverbPreset } | null = null;
function getFxBuses(ctx: AudioContext) {
  if (_fx) return _fx;
  const master = getMasterBus(ctx);
  const reverbSend = ctx.createGain();
  // The long hall/cathedral tail moves to the GPU when it can (CPU fallback built in).
  const conv = new ConvolverSlot(ctx); conv.normalize = true; conv.buffer = makeIR(ctx, 'hall');
  const reverbWet = ctx.createGain(); reverbWet.gain.value = 0.9;
  reverbSend.connect(conv.input); conv.output.connect(reverbWet); reverbWet.connect(master.input);
  const delaySend = ctx.createGain();
  const delay = ctx.createDelay(2.0); delay.delayTime.value = 0.33;
  const fb = ctx.createGain(); fb.gain.value = 0.35;
  const delayWet = ctx.createGain(); delayWet.gain.value = 0.8;
  delaySend.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(delayWet); delayWet.connect(master.input);
  _fx = { reverbSend, conv, reverbWet, delaySend, delay, fb, delayWet, preset: 'hall' };
  return _fx;
}
/** Global reverb params (send bus is shared; per-track amount is the send). */
export function setReverb(p: { preset?: ReverbPreset; wet?: number }) {
  if (!_ctx) return; const fx = getFxBuses(_ctx);
  if (p.preset && p.preset !== fx.preset) { fx.conv.buffer = makeIR(_ctx, p.preset); fx.preset = p.preset; }
  if (p.wet != null) fx.reverbWet.gain.value = Math.max(0, p.wet);
}
/** Global delay params. */
export function setDelay(p: { time?: number; feedback?: number; wet?: number }) {
  if (!_ctx) return; const fx = getFxBuses(_ctx);
  if (p.time != null) fx.delay.delayTime.value = clamp(p.time, 0, 2);
  if (p.feedback != null) fx.fb.gain.value = clamp(p.feedback, 0, 0.95);
  if (p.wet != null) fx.delayWet.gain.value = Math.max(0, p.wet);
}

// A cross-origin media element WITHOUT CORS credentials is "tainted": routing it through
// createMediaElementSource plays SILENCE by spec (no error). Cloud-synced assets live on
// firebasestorage.googleapis.com, so every synced clip went mute through the mixer. Elements
// feeding the mixer must load with crossOrigin="anonymous"; this tells callers when that matters.
export const needsCors = (url: string | null | undefined): boolean =>
  !!url && /^https?:/i.test(url) && (() => { try { return new URL(url, window.location.href).origin !== window.location.origin; } catch { return false; } })();

export function engineStatus() {
  return { state: _ctx?.state || 'none', sampleRate: _ctx?.sampleRate || 0, master: !!_master };
}

const graphs = new WeakMap<HTMLMediaElement, Graph | null>();

function applyBand(nodes: BiquadFilterNode[], eq: number[] | undefined) {
  const g = eq || [];
  nodes.forEach((n, i) => { n.gain.value = clamp(g[i] || 0, -24, 24); });
}
// Non-destructive cleanup pre-stage. hpf/lpf 0 = bypass; hum 0 = off; trim in dB (denoise/normalize
// are render-only — a live biquad can't do spectral gating or look-ahead peak normalization).
function applyClean(hpf: BiquadFilterNode, lpf: BiquadFilterNode, hum: BiquadFilterNode, trim: GainNode, c: CleanSettings | undefined) {
  hpf.frequency.value = c && c.hpf > 0 ? clamp(c.hpf, 10, 2000) : 10;
  lpf.frequency.value = c && c.lpf > 0 ? clamp(c.lpf, 1000, 22000) : 22000;
  // Q approaching zero broadens a notch across the audible spectrum; it is
  // not a bypass. A zero-frequency notch has unity response above DC.
  hum.frequency.value = c?.hum || 0;
  hum.Q.value = 8;
  trim.gain.value = dbToGain(clamp(c?.trim || 0, -24, 24));
}
function applyComp(comp: DynamicsCompressorNode, makeup: GainNode, c: Partial<CompSettings> | undefined) {
  if (c && c.on) {
    comp.threshold.value = clamp(c.threshold ?? -24, -100, 0);
    comp.ratio.value = clamp(c.ratio ?? 3, 1, 20);
    comp.attack.value = clamp(c.attack ?? 0.003, 0, 1);
    comp.release.value = clamp(c.release ?? 0.25, 0, 1);
    comp.knee.value = clamp(c.knee ?? 30, 0, 40);
    makeup.gain.value = dbToGain(c.makeup ?? 0);
  } else {
    // Bypass: unity ratio = no gain reduction, no makeup.
    comp.threshold.value = 0; comp.ratio.value = 1; comp.knee.value = 0; makeup.gain.value = 1;
  }
}

/** Attach (or reuse) the DSP strip for a media element. Returns null if Web Audio is
 *  unavailable or the element is already sourced elsewhere — callers fall back to element.volume. */
/** The master-bus sum point — the playback ENGINE's track buses connect here so
 *  scheduled-buffer playback runs through the same fader/limiter/meter as everything else. */
export function getMasterInput(): GainNode | null {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  return getMasterBus(ctx).input as GainNode;
}
/** The shared FX aux buses (reverb / delay sends) for the playback engine's track strips. */
export function getFxSends(): { reverbSend: GainNode; delaySend: GainNode } | null {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  const fx = getFxBuses(ctx);
  return { reverbSend: fx.reverbSend, delaySend: fx.delaySend };
}

// ---- immersive (3D) mix: strips feed a SpatialSource → ImmersiveBus → master.input ----
// When the master's immersive switch is on, every strip that would go straight to the master
// goes into the sound field instead (its stereo pan becomes the azimuth); strips routed to a
// group bus stay stereo. The bus decodes to headphones with a computed head and runs its room
// tail on the GPU. Toggling or changing the order re-routes every live strip at once.
let _imm: { bus: ImmersiveBus; gen: number; order: number } | null = null;
let _immGen = 0;
interface StripRoute { out: AudioNode; pan: StereoPannerNode | null; ts: any; stereo: () => AudioNode | null; dest: AudioNode | null; spatial: SpatialSource | null; gen: number }
const _strips = new Map<object, StripRoute>();

function reroute(r: StripRoute) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const grouped = groupIndex(r.ts?.group) >= 0;
  let want: AudioNode | null;
  if (_imm && !grouped) {
    if (!r.spatial || r.gen !== _imm.gen) { r.spatial = new SpatialSource(ctx, _imm.bus, spatialFromTrack(r.ts)); r.gen = _imm.gen; }
    else r.spatial.set(spatialFromTrack(r.ts));
    want = r.spatial.input;
    if (r.pan) r.pan.pan.value = 0;
  } else {
    want = r.stereo();
    if (r.pan) r.pan.pan.value = clamp(r.ts?.pan || 0, -1, 1);
  }
  if (want && want !== r.dest) {
    const old = r.dest;
    try { r.out.connect(want); } catch { return; }
    if (old) { try { r.out.disconnect(old); } catch { /* */ } }
    r.dest = want;
  }
  if (r.spatial && r.dest !== r.spatial.input) { r.spatial.dispose(); r.spatial = null; }
}

/** Connect a strip's post-fader output to the stereo master/group or the 3D field, per `ts`. */
export function routeStrip(owner: object, out: AudioNode, pan: StereoPannerNode | null, ts: any, stereo: () => AudioNode | null) {
  let r = _strips.get(owner);
  if (!r) { r = { out, pan, ts, stereo, dest: null, spatial: null, gen: -1 }; _strips.set(owner, r); }
  r.ts = ts; r.stereo = stereo;
  reroute(r);
}
/** Tell the router a strip already feeds `dest` (its initial wiring). */
export function adoptStripDest(owner: object, out: AudioNode, pan: StereoPannerNode | null, dest: AudioNode, stereo: () => AudioNode | null) {
  if (!_strips.has(owner)) _strips.set(owner, { out, pan, ts: {}, stereo, dest, spatial: null, gen: -1 });
}

/** Master immersive switch, order and room. Live strips move in or out of the field at once. */
export function setImmersive(s: ImmersiveSettings | null | undefined) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const on = !!s?.on;
  const order = s?.order || IMMERSIVE_DEFAULTS.order;
  if (_imm && (!on || _imm.order !== order)) {
    const old = _imm.bus;
    _imm = null;
    _strips.forEach(reroute);
    try { old.output.disconnect(); } catch { /* */ }
    old.dispose();
  }
  if (on && !_imm) {
    const bus = new ImmersiveBus(ctx, order);
    bus.output.connect(getMasterBus(ctx).input);
    _imm = { bus, gen: ++_immGen, order };
    _strips.forEach(reroute);
  }
  if (_imm) void _imm.bus.setRoom(s?.room || IMMERSIVE_DEFAULTS.room, s?.wet ?? IMMERSIVE_DEFAULTS.wet);
}
/** Where the 3D room tail runs, for the console readout. */
export function immersiveInfo(): { on: boolean; roomPath: 'gpu' | 'cpu' | 'off' } {
  return { on: !!_imm, roomPath: _imm ? _imm.bus.roomPath : 'off' };
}

export function attachAudioGraph(el: HTMLMediaElement): Graph | null {
  if (graphs.has(el)) return graphs.get(el) || null;
  const ctx = getAudioCtx();
  if (!ctx) { graphs.set(el, null); return null; }
  let source: MediaElementAudioSourceNode;
  try { source = ctx.createMediaElementSource(el); }
  catch { graphs.set(el, null); return null; } // already connected — leave the element's own output intact
  const mkEq = () => EQ_BANDS.map((b) => { const f = ctx.createBiquadFilter(); f.type = b.type; f.frequency.value = b.f; f.Q.value = b.q || 1; f.gain.value = 0; return f; });
  // Non-destructive cleanup pre-stage (AudioEditor). Start bypassed (extreme corners / notch off).
  const hpf = ctx.createBiquadFilter(); hpf.type = 'highpass'; hpf.frequency.value = 10; hpf.Q.value = 0.707;
  const lpf = ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = 22000; lpf.Q.value = 0.707;
  const hum = ctx.createBiquadFilter(); hum.type = 'notch'; hum.frequency.value = 0; hum.Q.value = 8;
  const trim = ctx.createGain(); trim.gain.value = 1;
  const clipEq = mkEq(), trackEq = mkEq();
  const clipComp = ctx.createDynamicsCompressor(), clipMk = ctx.createGain();
  const trackComp = ctx.createDynamicsCompressor(), trackMk = ctx.createGain();
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const gain = ctx.createGain();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.2;
  const master = getMasterBus(ctx);
  const fx = getFxBuses(ctx);
  // Per-track FX insert chain (Melos's shared devices), post-EQ/comp, pre-fader.
  // Empty → internal passthrough, so this is a no-op until inserts are set.
  const insertHost = new FxChainHost(ctx);
  const chain: AudioNode[] = [source, hpf, hum, lpf, trim, ...clipEq, clipComp, clipMk, ...trackEq, trackComp, trackMk, insertHost.input];
  const tail: AudioNode[] = [insertHost.output, ...(pan ? [pan] : []), gain, analyser, master.input];
  try { for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]); for (let i = 0; i < tail.length - 1; i++) tail[i].connect(tail[i + 1]); }
  catch { try { source.connect(master.input); } catch { /* last resort — still audible */ } }
  adoptStripDest(el, analyser, pan, master.input, () => master.input);
  // Post-fader aux sends (tapped after the fader `gain`, before the analyser) → shared FX buses.
  const sendR = ctx.createGain(); sendR.gain.value = 0; gain.connect(sendR); sendR.connect(fx.reverbSend);
  const sendD = ctx.createGain(); sendD.gain.value = 0; gain.connect(sendD); sendD.connect(fx.delaySend);
  const buf = new Float32Array(analyser.fftSize);
  const g: Graph = {
    ctx, hpf, lpf, hum, trim, clipEq, trackEq, clipComp, clipMk, trackComp, trackMk, insertHost, pan, gain, analyser, sendR, sendD,
    resume() { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    level: makeHeldMeter(() => { try { analyser.getFloatTimeDomainData(buf); let peak = 0; for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; } return peak; } catch { return 0; } }),
    apply(clip, track) {
      applyClean(hpf, lpf, hum, trim, clip?.clean);
      applyBand(clipEq, clip?.eq); applyComp(clipComp, clipMk, clip?.comp);
      applyBand(trackEq, track?.eq); applyComp(trackComp, trackMk, track?.comp);
      insertHost.setChain(Array.isArray(track?.inserts) ? track.inserts : []);
      // Media strips always went to the master (no group routing): keep that, minus the group.
      routeStrip(el, analyser, pan, { ...(track || {}), group: undefined }, () => master.input);
      const cv = clip?.vol == null ? 1 : clip.vol;
      const tv = track?.vol == null ? 1 : track.vol;
      const muted = !!track?.mute;
      gain.gain.value = muted ? 0 : Math.max(0, cv) * Math.max(0, tv);
      sendR.gain.value = muted ? 0 : clamp(track?.sendReverb || 0, 0, 1);
      sendD.gain.value = muted ? 0 : clamp(track?.sendDelay || 0, 0, 1);
    },
  };
  graphs.set(el, g);
  return g;
}
