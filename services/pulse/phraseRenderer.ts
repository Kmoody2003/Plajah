// Pulse 8.3 — High-End Multi-Instrument Plajah Studio Phrase Renderer (spec §4.2).
//
// Prints each 8-bar phrase of a `PulseTrack` inside an `OfflineAudioContext` on Plajah's REAL
// instrument & mastering stack, then hands a plain stereo `AudioBuffer` to the live player so
// playback NEVER overruns or crackles on the real-time audio thread:
//   • All 6 Plajah Rust/WASM instruments: BAJO, ONDA, AURA, VOLTA, LYRA, VELA
//   • Frame-accurate filter cutoff, resonance & acid accent automation (`inst.paramsAt`)
//   • 13-voice key-tuned MEKA Drum Synth kit (cached oneShots + Berghain/Afterlife kick rumble)
//   • Per-seat studio HP cleanup (clears sub mud) + BPM-locked sample-accurate sidechain pumping
//   • Festival FX: dual-layer risers, tuned drop sub-impacts, white-noise downlifters, reverse crashes
//   • Master DJ HP filter sweeps + stereo hall reverb + tempo-synced ping-pong delay throws
//   • Plajah Airwindows WASM bus saturation/console (`Console7Buss`, `Mojo`/`ToTape6`/`PurestDrive`, `Wider`)
//   • Plajah "The Pressing" MasteringChain (M/S width + mono-sub fold below 90 Hz + 4x tanh drive)

import { Instrument } from '../melos/beats/engine/InstrumentHost';
import { playDrumSynthHit } from '../melos/beats/engine/drumSynthVoice';
import type { DrumSynthPatch } from '../melos/beats/drumSynth';
import {
  AIRWINDOWS,
  AirwindowsNode,
  airwindowsSettled,
} from '../melos/beats/fx/airwindows';
import { FxChainHost, type FxInstance } from '../melos/beats/fx/devices';
import {
  MasteringChain,
  applyEra,
  defaultMastering,
  eraById,
} from '../melos/beats/fx/mastering';
import { findPreset as findOndaPreset } from '../melos/instruments/onda/presets';
import { applyPatch as applyOndaPatch } from '../melos/instruments/onda/patch';
import { F, P as ONDA_P, flt } from '../melos/instruments/onda/params';
import { findBajoPreset } from '../melos/instruments/bajo/presets';
import { applyBajoPatch, newBajoPatch } from '../melos/instruments/bajo/patch';
import {
  G as BAJO_G,
  MONO_BELOW,
  SC as BAJO_SC,
  scorch as bajoScorch,
  T as BAJO_T,
  W as BAJO_W,
} from '../melos/instruments/bajo/params';
import { AURA_PRESETS, DEFAULT_AURA_PRESET } from '../melos/instruments/aura/presets';
import { applyAuraPatch, newAuraPatch } from '../melos/instruments/aura/patch';
import { A as AURA_A } from '../melos/instruments/aura/params';
import { lyraPresetById, DEFAULT_LYRA_PRESET } from '../melos/instruments/lyra/presets';
import { applyLyraPatch, newLyraPatch } from '../melos/instruments/lyra/patch';
import { LY } from '../melos/instruments/lyra/params';
import { velaPreset, DEFAULT_VELA_PRESET } from '../melos/instruments/vela/presets';
import { applyVelaPatch, newVelaPatch } from '../melos/instruments/vela/patch';
import { M as VELA_M, X as VELA_X } from '../melos/instruments/vela/params';
import { VOLTA_PRESETS, DEFAULT_VOLTA_PRESET, expandVoltaMacros } from '../melos/instruments/volta/presets';
import { VOLTA, voltaDefaults } from '../melos/instruments/volta/params';
import type { PulseSeatId } from './algorithms';
import { AUDIO_TIER_SPECS, type PulseAudioTier } from './audioBudget';
import type { SeatRecipe } from './styles';
import { autoValueAt, type PulseTrack } from './trackGenerator';
import { scheduleNativeTvSeat } from './tvSynth';

export const PHRASE_BEATS = 16; // 4-bar render slice (~6.5–8s): fast seek & faster-than-realtime printing
const TAIL_SEC = 2.4;           // reverb/delay/pad release rings seamlessly into the next slice
const SR = 44100;

export interface PhraseRenderStats {
  ms: number;
  /** Time spent cold-caching MEKA drum one-shots (excluded from steady-state tier budgeting). */
  drumWarmupMs: number;
  audioSec: number;
  /** Audio tier actually used to render this slice. */
  tier: PulseAudioTier;
  /** True sample peak across stereo channels in dBFS (0 dBFS = digital full scale). */
  peakDb: number;
  /** Integrated RMS loudness over the musical slice (excluding tail) in dBFS. */
  rmsDb: number;
  enginesUsed: string[];
  /** Real Plajah FX Rack devices active on seats, drums & master during this phrase. */
  fxUsed: string[];
  airwindowsActive: boolean;
  masteringLabel: string;
  note: string;
}

export interface RenderedPhrase {
  buffer: AudioBuffer;
  stats: PhraseRenderStats;
}

// ── Patch Application Across All 6 Plajah Instruments ────────────────────────

function configureInstrumentSeat(inst: Instrument, recipe: SeatRecipe, bpm: number): void {
  inst.setTempo(bpm / 60);

  switch (recipe.engine) {
    case 'bajo': {
      const preset = findBajoPreset(recipe.preset) ?? findBajoPreset('deep-round');
      const patch = newBajoPatch(preset);
      applyBajoPatch(inst, patch);
      // Force sub-bass mono fold (~105 Hz) and silence any analog hiss/noise generator floor!
      inst.setParams([
        [MONO_BELOW, 0.52],
        [ONDA_P.NOISE_LEVEL, 0],
      ]);
      break;
    }
    case 'onda': {
      const preset = findOndaPreset(recipe.preset) ?? findOndaPreset('House Stab');
      if (preset) applyOndaPatch(inst, structuredClone(preset));
      // Silence built-in vinyl/white-noise oscillator layer so synth tops stay glassy & hiss-free!
      inst.setParam(ONDA_P.NOISE_LEVEL, 0);
      break;
    }
    case 'aura': {
      const preset = AURA_PRESETS.find((p) => p.id === recipe.preset) ?? DEFAULT_AURA_PRESET;
      applyAuraPatch(inst, newAuraPatch(preset));
      // Silence 60 Hz mains hum & transistor noise floor across stacked polyphonic synth seats!
      inst.setParams([
        [ONDA_P.NOISE_LEVEL, 0],
        [AURA_A.HUM, 0],
      ]);
      break;
    }
    case 'lyra': {
      const preset = lyraPresetById(recipe.preset) ?? DEFAULT_LYRA_PRESET;
      applyLyraPatch(inst, newLyraPatch(preset));
      break;
    }
    case 'vela': {
      const preset = velaPreset(recipe.preset) ?? DEFAULT_VELA_PRESET;
      applyVelaPatch(inst, newVelaPatch(preset));
      // 32 modal partials (vs 64) keeps VELA lush in a dense EDM mix while 2x faster to print!
      inst.setParam(VELA_M.PARTIALS, 0.5);
      break;
    }
    case 'volta': {
      const preset = VOLTA_PRESETS.find((p) => p.id === recipe.preset) ?? DEFAULT_VOLTA_PRESET;
      // Disable conflicting specialized instrument engines, then push VOLTA params as [id, val][]
      const offEntries: Array<[number, number]> = [1000, 1800, 1900, 2000, 2100, 2200, 2300].map((id) => [id, 0]);
      inst.setParams(offEntries);
      const baseParams = { ...voltaDefaults(), ...preset.params };
      const expanded = expandVoltaMacros(baseParams, preset.macros);
      expanded[VOLTA.ENABLE] = 1;
      // Silence VOLTA's default 0.03 shot-noise floor so leads & pads have zero background hiss!
      expanded[VOLTA.NOISE_LVL] = 0;
      const entries: Array<[number, number]> = Object.entries(expanded)
        .map(([k, v]) => [Number(k), v] as [number, number])
        .filter(([k, v]) => Number.isFinite(k) && Number.isFinite(v));
      inst.setParams(entries);
      break;
    }
  }
}

/** Map Pulse's normalized automation targets onto each Plajah engine's exact DSP parameter IDs. */
function mapSeatAutomationParams(
  recipe: SeatRecipe,
  cutoffNorm: number | null,
  resNorm: number | null,
): Array<[number, number]> {
  const entries: Array<[number, number]> = [];
  const clamp = (v: number, lo = 0.05, hi = 0.98) => Math.max(lo, Math.min(hi, v));

  if (recipe.engine === 'onda' || recipe.engine === 'bajo' || recipe.engine === 'aura') {
    if (cutoffNorm !== null) {
      // Keep bass filter warm and focused, let leads/stabs sweep wide
      const scaled = recipe.engine === 'bajo' ? 0.24 + cutoffNorm * 0.52 : 0.22 + cutoffNorm * 0.72;
      entries.push([flt(0, F.CUTOFF), clamp(scaled)]);
    }
    if (resNorm !== null) {
      entries.push([flt(0, F.RES), clamp(resNorm * 0.78, 0.08, 0.76)]);
    }
  } else if (recipe.engine === 'volta') {
    if (cutoffNorm !== null) {
      const scaled = 0.24 + cutoffNorm * 0.70;
      entries.push([VOLTA.LADDER_CUTOFF, clamp(scaled)]);
      entries.push([VOLTA.SVF_CUTOFF, clamp(scaled + 0.06)]);
    }
    if (resNorm !== null) {
      entries.push([VOLTA.LADDER_RES, clamp(resNorm * 0.72, 0.1, 0.74)]);
    }
  } else if (recipe.engine === 'lyra') {
    if (cutoffNorm !== null) {
      entries.push([LY.BRIGHTNESS, clamp(0.32 + cutoffNorm * 0.56)]);
    }
  } else if (recipe.engine === 'vela') {
    if (cutoffNorm !== null) {
      entries.push([VELA_X.TONE, clamp(0.28 + cutoffNorm * 0.60)]);
    }
  }
  return entries;
}

// ── Band-Limited Native Analog Saturator / Silk Presence / Tape Helpers ──────
// Pre-shaper anti-alias lowpass (5.2–6.4 kHz) + smooth post-shaper velvet cap (11 kHz) ensures
// creamy, warm analog overdrive with ZERO Nyquist aliasing hash ("whiteish noise") on bright synths!
const pulseDriveCurveCache = new Map<string, Float32Array<ArrayBuffer>>();
function pulseDriveCurve(amount: number, asym: number): Float32Array<ArrayBuffer> {
  const key = `${amount.toFixed(2)}:${asym.toFixed(2)}`;
  const hit = pulseDriveCurveCache.get(key);
  if (hit) return hit;
  const n = 512;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  // Subtle audiophile soft-knee warmth (ZERO harsh clipping or AM-radio crunch!)
  const g = 1 + amount * 2.0;
  const b = asym * 0.22;
  const norm = Math.max(1e-6, Math.tanh(g * (1 + b)) - Math.tanh(g * b));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = (Math.tanh(g * (x + b)) - Math.tanh(g * b)) / norm;
  }
  pulseDriveCurveCache.set(key, c);
  return c;
}

function wireFastPulseFxInsert(
  off: BaseAudioContext,
  input: AudioNode,
  type: 'saturator' | 'exciter' | 'tape',
  p: Record<string, number>,
): AudioNode {
  const out = off.createGain();
  if (type === 'saturator') {
    // Transparent studio warmth — full hi-fi highs preserved (no 5.6 kHz AM-radio choke!), gentle parallel sheen!
    const drive = Math.max(0, Math.min(0.45, (p.drive ?? 0.24) * 0.55));
    const asym = Math.max(0, Math.min(0.24, (p.warmth ?? 0.14) * 0.6));
    const mix = Math.max(0, Math.min(0.36, (p.mix ?? 0.30) * 0.55));
    const preLp = off.createBiquadFilter();
    preLp.type = 'lowpass';
    preLp.frequency.value = 14800;
    preLp.Q.value = 0.6;
    const preG = off.createGain();
    preG.gain.value = Math.pow(10, (drive * 4.5) / 20);
    const shaper = off.createWaveShaper();
    shaper.oversample = 'none';
    shaper.curve = pulseDriveCurve(drive, asym);
    const dc = off.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = 22;
    const dry = off.createGain();
    dry.gain.value = Math.cos(mix * Math.PI * 0.5);
    const wet = off.createGain();
    wet.gain.value = Math.sin(mix * Math.PI * 0.5) * Math.pow(10, -drive * 2.2 / 20);
    input.connect(dry).connect(out);
    input.connect(preLp).connect(preG).connect(shaper).connect(dc).connect(wet).connect(out);
    return out;
  }
  if (type === 'exciter') {
    // Pure linear studio presence & open hi-fi air EQ (zero waveshaper distortion!)
    const presence = off.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = Math.max(2400, Math.min(5800, p.freq ?? 3400));
    presence.Q.value = 0.85;
    presence.gain.value = Math.min(1.8, (p.blend ?? 0.3) * 3.8);
    const silk = off.createBiquadFilter();
    silk.type = 'highshelf';
    silk.frequency.value = Math.max(10500, Math.min(14500, p.tone ?? 12000));
    silk.gain.value = Math.min(1.5, Math.max(-1, (p.character ?? 1.0) * 0.55));
    input.connect(presence).connect(silk).connect(out);
    return out;
  }
  // 'tape': subtle low-end head bump + open hi-fi warmth (zero muffled HF choke!)
  const drive = Math.max(0, Math.min(0.35, (p.drive ?? 0.22) * 0.55));
  const mix = Math.max(0, Math.min(0.40, ((p.mix ?? 45) / 100) * 0.6));
  const bump = off.createBiquadFilter();
  bump.type = 'lowshelf';
  bump.frequency.value = Math.max(45, Math.min(140, p.bumpFreq ?? 75));
  bump.gain.value = Math.max(0, Math.min(3.0, (p.bump ?? 2.0) * 0.65));
  const sat = off.createWaveShaper();
  sat.oversample = 'none';
  sat.curve = pulseDriveCurve(0.05 + drive * 0.35, (p.bias ?? 0.10) * 0.25);
  const roll = off.createBiquadFilter();
  roll.type = 'lowpass';
  roll.frequency.value = Math.max(14500, Math.min(19000, p.tone ?? 16800));
  const dry = off.createGain();
  dry.gain.value = Math.cos(mix * Math.PI * 0.5);
  const wet = off.createGain();
  wet.gain.value = Math.sin(mix * Math.PI * 0.5);
  input.connect(dry).connect(out);
  input.connect(bump).connect(sat).connect(roll).connect(wet).connect(out);
  return out;
}

// ── Main Offline Phrase Renderer ─────────────────────────────────────────────

/**
 * Render 8-bar phrase `phraseIdx` of `track` into a broadcast-mastered stereo `AudioBuffer`.
 * Overlap-add tail (`TAIL_SEC = 3.6 s`) preserves lush reverb/delay/pad tails across phrase joins.
 */
export async function renderPulsePhrase(
  track: PulseTrack,
  phraseIdx: number,
  opts: { tier?: PulseAudioTier; useAirwindows?: boolean } = {},
): Promise<RenderedPhrase> {
  const t0 = performance.now();
  const tier: PulseAudioTier = opts.tier ?? 'tv-hybrid';
  const tierSpec = AUDIO_TIER_SPECS[tier];
  const spb = 60 / track.bpm;
  const b0 = phraseIdx * PHRASE_BEATS;
  const b1 = Math.min(b0 + PHRASE_BEATS, track.bars * 4);
  const audioSec = Math.max(0.5, (b1 - b0) * spb);

  const off = new OfflineAudioContext(2, Math.ceil((audioSec + TAIL_SEC) * SR), SR);
  const fxHosts: FxChainHost[] = [];
  const seatFxUsed: string[] = [];
  const busFxUsed: string[] = [];
  const mountFxRack = (
    prefix: string,
    input: AudioNode,
    inserts: Array<{ type: string; params: Record<string, number> }>,
    isSeat = false,
  ): AudioNode => {
    if (!inserts.length) return input;
    const bucket = isSeat ? seatFxUsed : busFxUsed;
    let chain: AudioNode = input;
    let hostBatch: Array<{ type: string; params: Record<string, number> }> = [];
    let batchIdx = 0;

    const flushBatch = () => {
      if (!hostBatch.length) return;
      const host = new FxChainHost(off);
      host.setTempo(track.bpm);
      const instances: FxInstance[] = hostBatch.map((ins, i) => ({
        id: `${prefix}-${batchIdx}-${i}`,
        type: ins.type,
        on: true,
        params: ins.params,
      }));
      host.setChain(instances);
      chain.connect(host.input);
      chain = host.output;
      fxHosts.push(host);
      hostBatch = [];
      batchIdx++;
    };

    for (const ins of inserts) {
      if (ins.type === 'saturator' || ins.type === 'exciter' || ins.type === 'tape') {
        bucket.push(ins.type);
        flushBatch();
        chain = wireFastPulseFxInsert(off, chain, ins.type, ins.params);
      } else if (tierSpec.usePlajahFxRack) {
        // On tv-hybrid, skip ultra-heavy 3-compressor multiband rack (master bus already handles dynamics!)
        if (tier === 'tv-hybrid' && ins.type === 'multiband') continue;
        bucket.push(ins.type);
        hostBatch.push(ins);
      }
    }
    flushBatch();
    return chain;
  };
  const at = (beat: number) => Math.max(0, (beat - b0) * spb);
  const send = (from: AudioNode, to: AudioNode, amt: number) => {
    if (amt <= 0.001) return;
    const g = off.createGain();
    g.gain.value = amt;
    from.connect(g).connect(to);
  };

  // ── 1. Multi-Engineer Hi-Fi Master Console (Zero Master Distortion, Phase-Coherent 3D Stereo!) ──
  const eng = track.mixEngineer;
  const mixBus = off.createGain();
  // Breathable commercial headroom (~-10 dBFS RMS / -1.2 dBFS peak — ZERO limiter crunch!)
  mixBus.gain.value = 0.43;

  // Automated DJ High-Pass Filter (sweeps up during builds, slams open to 24 Hz on the Drop!)
  const djHp = off.createBiquadFilter();
  djHp.type = 'highpass';
  djHp.Q.value = 0.85;
  djHp.frequency.setValueAtTime(24, 0);
  for (let b = b0; b <= b1; b += 1.0) {
    const hpNorm = autoValueAt(track, 'master', 'masterHp', b, 0);
    const hz = 24 * Math.pow(24, hpNorm);
    djHp.frequency.linearRampToValueAtTime(hz, at(b));
  }
  mixBus.connect(djHp);

  // Phase-Coherent 3D M/S Stereo Imager with Automated Width Morphing!
  // Zero BiquadFilter phase mismatch between Mid & Side (bass/kick are already dead-center mono!),
  // so stereo separation stays wide, holographic, and phase-locked — NEVER collapses to mono!
  const wireFastMasterImager = (src: AudioNode, baseWidthPct: number): { output: AudioNode; sideGain: GainNode } => {
    const split = off.createChannelSplitter(2);
    const merge = off.createChannelMerger(2);
    const midL = off.createGain(); midL.gain.value = 0.5;
    const midR = off.createGain(); midR.gain.value = 0.5;
    const midSum = off.createGain();
    const sideL = off.createGain(); sideL.gain.value = 0.5;
    const sideR = off.createGain(); sideR.gain.value = -0.5;
    const sideSum = off.createGain();
    const sideGain = off.createGain();
    const baseGain = Math.max(0.85, Math.min(1.65, baseWidthPct / 100));
    sideGain.gain.setValueAtTime(baseGain, 0);
    // Morph stereo width dynamically across sections (intimate builds -> EXPLOSIVE wide drops!)
    for (let b = b0; b <= b1; b += 1.0) {
      const wNorm = autoValueAt(track, 'master', 'width', b, 0.72);
      const scale = 0.78 + wNorm * 0.48; // 0.78x (tight build/intro) -> 1.26x (panoramic drop!)
      sideGain.gain.linearRampToValueAtTime(Math.min(1.75, baseGain * scale), at(b));
    }
    const sideInv = off.createGain(); sideInv.gain.value = -1;

    src.connect(split);
    split.connect(midL, 0); split.connect(midR, 1);
    midL.connect(midSum); midR.connect(midSum);
    split.connect(sideL, 0); split.connect(sideR, 1);
    sideL.connect(sideSum); sideR.connect(sideSum);
    sideSum.connect(sideGain);
    midSum.connect(merge, 0, 0); midSum.connect(merge, 0, 1);
    sideGain.connect(merge, 0, 0);
    sideGain.connect(sideInv).connect(merge, 0, 1);
    return { output: merge, sideGain };
  };
  busFxUsed.push('imager');
  const postMasterFx: AudioNode = wireFastMasterImager(djHp, eng.stereoWidthPct).output;

  // Plajah Airwindows WASM Bus Insert (active on 'studio' tier; driven by track's Mix Engineer!)
  const awNodes: AirwindowsNode[] = [];
  let postAw: AudioNode = postMasterFx;
  let airwindowsActive = false;
  const wantAw = opts.useAirwindows ?? tierSpec.useAirwindows;
  if (wantAw) {
    try {
      const driveFx = AIRWINDOWS.find((e) => e.name === eng.airwindowsDrive);
      const seedBase = (track.seed ^ (phraseIdx * 2654435761)) >>> 0;

      if (driveFx) {
        const n = new AirwindowsNode(off, driveFx, { l: (seedBase + 17) | 1, r: (seedBase + 31) | 1 });
        if (driveFx.name === 'Mojo') n.setParams({ A: 0.44 + eng.airwindowsAmt * 0.20 });
        else if (driveFx.name === 'ToTape6') n.setParams({ A: 0.52, B: 0.44, C: 0.56, D: 0.08, E: 0.50, F: 0.85 });
        else if (driveFx.name === 'PurestDrive') n.setParams({ A: 0.26 + eng.airwindowsAmt * 0.24 });
        else if (driveFx.name === 'Tube2') n.setParams({ A: 0.50, B: 0.34 + eng.airwindowsAmt * 0.18 });
        postAw.connect(n.input);
        postAw = n.output;
        awNodes.push(n);
      }
      if (awNodes.length) {
        await airwindowsSettled(off);
        airwindowsActive = true;
      }
    } catch {
      postAw = postMasterFx;
      airwindowsActive = false;
    }
  }

  // Plajah "The Pressing" runs on 'studio' tier; on 'tv-hybrid' & 'tv-fast' keep the Master Bus
  // 100% pure, linear, distortion-free audiophile signal path (ZERO AM-radio master overdrive!).
  const era = eraById(eng.pressingEraId) ?? eraById('now')!;
  let pressing: MasteringChain | null = null;
  let postPressing: AudioNode = postAw;
  if (tier === 'studio') {
    pressing = new MasteringChain(off);
    const mState = applyEra(
      { ...defaultMastering(), engineerId: eng.pressingEngineerId, authenticity: 0.42 },
      era,
      0.42,
    );
    mState.noiseType = 'none';
    mState.noiseDb = -100;
    mState.wowPct = 0;
    mState.tiltDb = Math.min(0.6, mState.tiltDb);
    mState.monoBelowHz = Math.max(eng.monoBelowHz, mState.monoBelowHz);
    pressing.setState(mState);
    postAw.connect(pressing.input);
    postPressing = pressing.output;
  }

  // Engineer's 5-Band Surgical Mastering EQ (open hi-fi 20 Hz–19.8 kHz clarity!)
  const subPunch = off.createBiquadFilter();
  subPunch.type = 'peaking';
  subPunch.frequency.value = eng.subPunchHz;
  subPunch.Q.value = 0.9;
  subPunch.gain.value = eng.subPunchDb;

  const mudCarve = off.createBiquadFilter();
  mudCarve.type = 'peaking';
  mudCarve.frequency.value = eng.mudCarveHz;
  mudCarve.Q.value = 1.15;
  mudCarve.gain.value = eng.mudCarveDb;

  const presenceEq = off.createBiquadFilter();
  presenceEq.type = 'peaking';
  presenceEq.frequency.value = eng.presenceHz;
  presenceEq.Q.value = 0.85;
  presenceEq.gain.value = eng.presenceDb;

  const silkAir = off.createBiquadFilter();
  silkAir.type = 'highshelf';
  silkAir.frequency.value = eng.silkAirHz;
  silkAir.gain.value = eng.silkAirDb;

  const topCap = off.createBiquadFilter();
  topCap.type = 'lowpass';
  topCap.frequency.value = eng.topCapHz;
  topCap.Q.value = 0.55;

  const glue = off.createDynamicsCompressor();
  glue.threshold.value = eng.glueThresholdDb;
  glue.ratio.value = eng.glueRatio;
  glue.knee.value = 10;
  glue.attack.value = eng.glueAttackMs / 1000;
  glue.release.value = Math.min(0.18, spb * 0.30);

  const makeup = off.createGain();
  makeup.gain.value = 1.03;

  const limiter = off.createDynamicsCompressor();
  limiter.threshold.value = -2.4;
  limiter.ratio.value = 18;
  limiter.knee.value = 2;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.07;

  // True-peak broadcast safety trim (-1.2 dBFS ceiling — crisp breathable transients!)
  const ceilingTrim = off.createGain();
  ceilingTrim.gain.value = 0.88;

  postPressing
    .connect(subPunch)
    .connect(mudCarve)
    .connect(presenceEq)
    .connect(silkAir)
    .connect(topCap)
    .connect(glue)
    .connect(makeup)
    .connect(limiter)
    .connect(ceilingTrim)
    .connect(off.destination);

  // ── 2. Mix Buses & Sample-Accurate Sidechain Duckers ───────────────────────
  // Crisp, clean, punchy Drum Bus: transient-snap EQ + transparent SSL glue (ZERO fuzz distortion!)
  const drumBus = off.createGain();
  drumBus.gain.value = 0.88;
  const drumSnap = off.createBiquadFilter();
  drumSnap.type = 'peaking';
  drumSnap.frequency.value = 3200;
  drumSnap.Q.value = 0.85;
  drumSnap.gain.value = Math.max(0, Math.min(2.0, eng.drumTransientAtk * 4.5));
  drumBus.connect(drumSnap);
  let postDrumFx: AudioNode = drumSnap;
  if (tier !== 'tv-fast') {
    const drumGlue = off.createDynamicsCompressor();
    drumGlue.threshold.value = -16;
    drumGlue.ratio.value = 2.4;
    drumGlue.knee.value = 8;
    drumGlue.attack.value = 0.012;
    drumGlue.release.value = 0.09;
    postDrumFx.connect(drumGlue);
    postDrumFx = drumGlue;
    busFxUsed.push('gluecomp');
  }
  postDrumFx.connect(mixBus);

  const bassDuck = off.createGain();
  bassDuck.connect(mixBus);
  const synthDuck = off.createGain(); // heavier club pump (supersaws, pads, reverb)
  synthDuck.connect(mixBus);
  const leadDuck = off.createGain();  // lighter pump (leads & Listener-Unique soloists stay present!)
  leadDuck.connect(mixBus);

  // ── 3. Automated Morphing Studio Aux Sends: Airy Wide Stereo Hall + Ping-Pong Delay + Rumble ──
  const verb = off.createConvolver();
  verb.normalize = true;
  verb.buffer = stereoHallIR(off, tier === 'tv-fast');
  const verbIn = off.createGain();
  const verbHp = off.createBiquadFilter();
  verbHp.type = 'highpass';
  verbHp.frequency.value = 240; // Zero reverb mud in the low end!
  const verbLp = off.createBiquadFilter();
  verbLp.type = 'lowpass';
  verbLp.frequency.value = eng.reverbDampHz; // Airy Lexicon/Valhalla studio silk (7.2–9.2 kHz!)
  verbLp.Q.value = 0.55;
  const verbOut = off.createGain();
  verbOut.gain.setValueAtTime(eng.reverbLevel, 0);
  // Morph reverb intensity organically across the track (tight dry drops -> lush blooming builds/breaks!)
  for (let b = b0; b <= b1; b += 1.0) {
    const vNorm = autoValueAt(track, 'master', 'verbSend', b, 0.55);
    verbOut.gain.linearRampToValueAtTime(eng.reverbLevel * (0.45 + vNorm * 1.15), at(b));
  }
  verbIn.connect(verbHp).connect(verbLp).connect(verb).connect(verbOut).connect(synthDuck);

  // Tempo-synced wide stereo ping-pong delay (dotted-8th left, 8th right) with automated morphing!
  const dl = off.createDelay(2.0);
  const dr = off.createDelay(2.0);
  dl.delayTime.value = Math.min(1.5, spb * 0.75);
  dr.delayTime.value = Math.min(1.5, spb * 0.50);
  const delayIn = off.createGain();
  const delayFb = off.createGain();
  delayFb.gain.value = 0.34;
  const delayTone = off.createBiquadFilter();
  delayTone.type = 'bandpass';
  delayTone.frequency.value = 2400;
  delayTone.Q.value = 0.55;
  const panL = off.createStereoPanner(); panL.pan.value = -0.88;
  const panR = off.createStereoPanner(); panR.pan.value = 0.88;
  const delayOut = off.createGain();
  delayOut.gain.setValueAtTime(eng.delayLevel, 0);
  for (let b = b0; b <= b1; b += 1.0) {
    const dNorm = autoValueAt(track, 'master', 'delaySend', b, 0.45);
    delayOut.gain.linearRampToValueAtTime(eng.delayLevel * (0.42 + dNorm * 1.25), at(b));
  }
  delayIn.connect(delayTone);
  delayTone.connect(dl); dl.connect(panL).connect(delayOut);
  dl.connect(dr); dr.connect(panR).connect(delayOut);
  dr.connect(delayFb).connect(delayTone);
  delayOut.connect(leadDuck);
  delayOut.connect(verbIn);

  // Dedicated Berghain / Afterlife Techno Kick Rumble Bus (when rumbleSend > 0)
  const rumbleIn = off.createGain();
  const rumbleDuck = off.createGain();
  if ((track.kit.kick.rumbleSend ?? 0) > 0.01) {
    const rVerb = off.createConvolver();
    rVerb.normalize = true;
    rVerb.buffer = shortRumbleIR(off);
    const rLp = off.createBiquadFilter();
    rLp.type = 'lowpass';
    rLp.frequency.value = 128;
    rLp.Q.value = 1.2;
    const rHp = off.createBiquadFilter();
    rHp.type = 'highpass';
    rHp.frequency.value = 34;
    const rOut = off.createGain();
    rOut.gain.value = (track.kit.kick.rumbleSend ?? 0) * 0.72;
    rumbleIn.connect(rVerb).connect(rLp).connect(rHp).connect(rumbleDuck).connect(rOut).connect(mixBus);
  }

  // ── 4. Instrument Seats (Adaptive Tier: Plajah Rust/WASM + Plajah FX Rack + Native C++ DSP) ──
  const phraseNotes = track.notes.filter((n) => n.beat >= b0 && n.beat < b1);
  const usedSeats = [...new Set(phraseNotes.map((n) => n.seat))] as PulseSeatId[];
  const instMap: Partial<Record<PulseSeatId, Instrument>> = {};
  const enginesUsed: string[] = [];
  let engineNote =
    tier === 'studio'
      ? 'Plajah Rust/WASM Studio DSP + Plajah FX Rack + MEKA + The Pressing'
      : tier === 'tv-hybrid'
        ? 'Plajah Dual-WASM Hybrid + Plajah FX Rack + MEKA + Hi-Fi Console'
        : 'Smart TV Native C++ + MEKA + Hi-Fi Console';

  // On 'hero' (Plajah Hybrid), run BOTH real Plajah BAJO Rust/WASM AND the active featured upper
  // seat (unique -> lead -> harmony) on real Plajah Rust/WASM (ONDA/LYRA/VOLTA/AURA/VELA)!
  const heroUpperSeat: PulseSeatId | null =
    usedSeats.includes('unique')
      ? 'unique'
      : usedSeats.includes('lead')
        ? 'lead'
        : usedSeats.includes('harmony')
          ? 'harmony'
          : null;

  const shouldUseWasm = (seatId: PulseSeatId): boolean => {
    if (tierSpec.wasmSeats === 'none') return false;
    if (tierSpec.wasmSeats === 'hero') return seatId === 'bass' || seatId === heroUpperSeat;
    return true;
  };

  /** Zero-cost studio Stereo Dimension spread (wraps chords/pads/keys in lush 3D stereo!). */
  const wireStereoDimension = (src: AudioNode, wetAmt: number, dL = 0.0085, dR = 0.0145): AudioNode => {
    const out = off.createGain();
    const dry = off.createGain(); dry.gain.value = 1.0;
    const delL = off.createDelay(0.05); delL.delayTime.value = dL;
    const delR = off.createDelay(0.05); delR.delayTime.value = dR;
    const pL = off.createStereoPanner(); pL.pan.value = -0.92;
    const pR = off.createStereoPanner(); pR.pan.value = 0.92;
    const wL = off.createGain(); wL.gain.value = wetAmt;
    const wR = off.createGain(); wR.gain.value = wetAmt;
    src.connect(dry).connect(out);
    src.connect(delL).connect(pL).connect(wL).connect(out);
    src.connect(delR).connect(pR).connect(wR).connect(out);
    return out;
  };

  /** Wire studio per-seat HP cleanup, Music Council frequency-lane carving, 3D stereo dimension & sends. */
  const createSeatInputBus = (seatId: PulseSeatId, recipe: SeatRecipe): AudioNode => {
    const seatIn = off.createGain();
    const seatGain = off.createGain();
    seatGain.gain.value = recipe.level;
    const seatPan = off.createStereoPanner();
    // Subtle organic stereo seating so Harmony, Lead, Pad & Solo occupy distinct 3D positions!
    const defaultPan =
      seatId === 'bass' ? 0
        : seatId === 'harmony' ? -0.10
          : seatId === 'lead' ? 0.06
            : seatId === 'unique' ? 0.05
              : 0;
    seatPan.pan.value = seatId === 'bass' ? 0 : (recipe.pan ?? defaultPan);

    let chain: AudioNode = seatIn;
    if (seatId === 'bass') {
      const subHp = off.createBiquadFilter();
      subHp.type = 'highpass';
      subHp.frequency.value = 26;
      subHp.Q.value = 0.7;
      chain.connect(subHp);
      chain = subHp;
    } else {
      const mudHp = off.createBiquadFilter();
      mudHp.type = 'highpass';
      mudHp.frequency.value = seatId === 'pad' ? 200 : seatId === 'lead' || seatId === 'unique' ? 175 : 145;
      mudHp.Q.value = 0.7;
      chain.connect(mudHp);
      chain = mudHp;

      // Clean studio frequency-lane separation with FULL OPEN HI-FI HIGHS (17.5–19 kHz)!
      if (seatId === 'harmony' || seatId === 'pad') {
        const pocketCut = off.createBiquadFilter();
        pocketCut.type = 'peaking';
        pocketCut.frequency.value = 295;
        pocketCut.Q.value = 1.1;
        pocketCut.gain.value = seatId === 'pad' ? -2.4 : -1.8;
        chain.connect(pocketCut);
        // Wrap pads & chords in lush 3D stereo dimension so the soundstage feels huge & wide!
        chain = wireStereoDimension(pocketCut, seatId === 'pad' ? 0.34 : 0.24, 0.009, 0.0155);
      } else {
        const focusEq = off.createBiquadFilter();
        focusEq.type = 'peaking';
        focusEq.frequency.value = 2900;
        focusEq.Q.value = 0.9;
        focusEq.gain.value = 0.9;
        chain.connect(focusEq);
        // Delicate stereo dimension halo on leads & personal soloists (keeps center focus crisp!)
        chain = wireStereoDimension(focusEq, 0.14, 0.0065, 0.0115);
      }
    }

    // Mount this seat's curated Plajah FX Rack (Saturator, Gater, Comb, Multiband, Phaser, Ensemble...)
    if (recipe.fx?.length) {
      chain = mountFxRack(`seat-${seatId}`, chain, recipe.fx, true);
    }

    const targetBus =
      seatId === 'bass'
        ? bassDuck
        : seatId === 'lead' || seatId === 'unique'
          ? leadDuck
          : synthDuck;

    chain.connect(seatGain).connect(seatPan).connect(targetBus);
    send(seatPan, verbIn, recipe.verbSend ?? 0);
    send(seatPan, delayIn, recipe.delaySend ?? 0);
    return seatIn;
  };

  const wasmSeats = usedSeats.filter((s) => shouldUseWasm(s));
  const nativeSeats = usedSeats.filter((s) => !shouldUseWasm(s));

  // Schedule Native C++ EDM seats (instant, zero AudioWorklet overhead!)
  for (const seatId of nativeSeats) {
    const recipe = track.seats[seatId];
    const seatNotes = phraseNotes.filter((n) => n.seat === seatId);
    const seatIn = createSeatInputBus(seatId, recipe);
    scheduleNativeTvSeat({ ctx: off, dest: seatIn, track, seatId, recipe, notes: seatNotes, b0, b1, spb });
    enginesUsed.push(`${recipe.engine.toUpperCase()}·TV`);
  }

  // Schedule Plajah Rust/WASM seats (with seamless automatic fallback to native C++ if WebView blocks WASM)
  if (wasmSeats.length) {
    try {
      await Promise.all(
        wasmSeats.map(async (seatId) => {
          const recipe = track.seats[seatId];
          const inst = await Instrument.create(off, {
            onError: (msg) => console.warn(`[pulse] ${seatId}/${recipe.engine}:`, msg),
          });
          await inst.whenReady();
          configureInstrumentSeat(inst, recipe, track.bpm);

          const seatIn = createSeatInputBus(seatId, recipe);
          inst.output.connect(seatIn);

          const hasSeatAuto = track.automation.some((a) => a.seat === seatId);
          if (hasSeatAuto) {
            for (let b = b0; b < b1; b += 1.0) {
              const cut = autoValueAt(track, seatId, 'cutoff', b, -1);
              const res = autoValueAt(track, seatId, 'resonance', b, -1);
              const entries = mapSeatAutomationParams(
                recipe,
                cut >= 0 ? cut : null,
                res >= 0 ? res : null,
              );
              if (entries.length) {
                inst.paramsAt(Math.round(at(b) * SR), entries);
              }
            }
          }

          instMap[seatId] = inst;
          enginesUsed.push(recipe.engine.toUpperCase());
        }),
      );

      for (const n of phraseNotes) {
        const inst = instMap[n.seat];
        if (!inst) continue;
        const onFrame = Math.round(at(n.beat) * SR);
        const durFrames = Math.max(Math.round(0.03 * SR), Math.round(n.len * spb * SR));
        const seatEngine = track.seats[n.seat].engine;
        const perNoteParams: Array<[number, number]> = [];
        if (seatEngine === 'bajo') {
          if (n.wobbleRate !== undefined) {
            // Lock BAJO Rust/WASM wobble LFO to the exact BPM-synced rate (Hz = 0.05 * 800^v)
            const wobHz = Math.max(0.5, Math.min(24, 1 / (spb * n.wobbleRate)));
            const rateNorm = Math.max(0.05, Math.min(0.96, Math.log(wobHz / 0.05) / Math.log(800)));
            perNoteParams.push(
              [BAJO_W.ENABLE, 1],
              [BAJO_W.FREE, 1],
              [BAJO_W.RATE, rateNorm],
              [BAJO_W.DEPTH1, n.accent ? 0.92 : 0.76],
              [BAJO_W.DEPTH2, n.accent ? 0.68 : 0.48],
            );
          }
          if (n.vowel !== undefined) {
            // Drive BAJO's real Throat vocal formant bank (A-E-I-O-U talking growl!)
            perNoteParams.push(
              [BAJO_T.AMOUNT, 0.72],
              [BAJO_T.VOWEL, Math.max(0.04, Math.min(0.96, n.vowel))],
              [BAJO_T.Q, n.accent ? 0.62 : 0.48],
            );
          }
          if (track.style.bassPattern === 'wobble-dubstep' || n.gateRate !== undefined) {
            if (n.gateRate !== undefined) {
              // Engage BAJO's real 4-Band Ghost Gate (sub stays solid, mids/highs chop rhythmically!)
              const gateRateIdx = n.gateRate >= 0.45 ? 0 : n.gateRate >= 0.22 ? 1 : 2; // 1/8, 1/16, 1/32
              perNoteParams.push(
                [BAJO_G.ENABLE, 1],
                [BAJO_G.DEPTH, 0.92],
                [BAJO_G.SLEW, 0.08],
                [BAJO_G.SPILL, 0.28],
                [BAJO_G.RATE, gateRateIdx],
              );
            } else {
              perNoteParams.push([BAJO_G.ENABLE, 0]);
            }
          }
          if (n.accent) {
            perNoteParams.push([flt(0, F.RES), 0.66]);
            perNoteParams.push([bajoScorch(0, BAJO_SC.DRIVE), 0.56]);
          }
        } else if (n.accent && seatEngine === 'volta') {
          perNoteParams.push([VOLTA.LADDER_RES, 0.66]);
        }
        if (perNoteParams.length) {
          inst.paramsAt(onFrame, perNoteParams);
        }
        const voiceId = inst.scheduleNoteOn(n.midi, n.vel, onFrame);
        inst.scheduleNoteOff(voiceId, onFrame + durFrames);
      }

      await Promise.all(Object.values(instMap).map((i) => i!.flush()));
    } catch (err) {
      // Seamless failover: any seat that failed WASM prints on our native C++ EDM synth instead!
      engineNote = 'Native C++ EDM fallback (WASM unavailable)';
      console.warn('[pulse] WASM fallback to native C++ EDM:', err);
      for (const seatId of wasmSeats) {
        if (instMap[seatId]) continue;
        const recipe = track.seats[seatId];
        const seatNotes = phraseNotes.filter((n) => n.seat === seatId);
        const seatIn = createSeatInputBus(seatId, recipe);
        scheduleNativeTvSeat({ ctx: off, dest: seatIn, track, seatId, recipe, notes: seatNotes, b0, b1, spb });
        enginesUsed.push(`${recipe.engine.toUpperCase()}·TV`);
      }
    }
  }

  // ── 5. MEKA Pulse Kit Drums + Sample-Accurate Kick Sidechain ───────────────
  const phraseHits = track.hits.filter((h) => h.beat >= b0 && h.beat < b1);
  const drumT0 = performance.now();
  const renderedShots = await Promise.all(
    phraseHits.map((h) => renderDrumOneShot(track.kit[h.drum].patch, h.vel, h.semis ?? 0)),
  );
  const drumWarmupMs = performance.now() - drumT0;

  const pumpScale = Math.max(0.45, Math.min(1.0, track.style.mastering.pumpDepth * eng.sidechainScale));
  const scRelease = Math.max(0.055, Math.min(0.14, spb * 0.24));

  for (let i = 0; i < phraseHits.length; i++) {
    const h = phraseHits[i];
    const voice = track.kit[h.drum];
    const t = at(h.beat);

    const g = off.createGain();
    g.gain.value = h.vel * voice.level;
    const p = off.createStereoPanner();
    p.pan.value = voice.pan;

    const src = off.createBufferSource();
    src.buffer = renderedShots[i];
    src.connect(g).connect(p).connect(drumBus);

    send(p, verbIn, voice.verbSend);
    send(p, delayIn, voice.delaySend);
    if (h.drum === 'kick' && (voice.rumbleSend ?? 0) > 0.01) {
      send(g, rumbleIn, 1.0);
    }
    src.start(t);

    // Sample-accurate kick-locked sidechain pumping across Synth, Bass, Lead & Techno Rumble!
    if (h.drum === 'kick') {
      const synthMin = Math.max(0.16, 1 - 0.72 * pumpScale);
      const bassMin = Math.max(0.22, 1 - 0.62 * (track.seats.bass.sidechain ?? 0.65));
      const leadMin = Math.max(0.50, 1 - 0.36 * pumpScale);

      const duckCurve = (param: AudioParam, minVal: number) => {
        param.setValueAtTime(1.0, t);
        param.linearRampToValueAtTime(minVal, t + 0.007);
        param.setTargetAtTime(1.0, t + 0.025, scRelease);
      };
      duckCurve(synthDuck.gain, synthMin);
      duckCurve(bassDuck.gain, bassMin);
      duckCurve(leadDuck.gain, leadMin);
      if ((voice.rumbleSend ?? 0) > 0.01) {
        // Rumble blooms BETWEEN kicks (ducks sharply on transient, swells in the gap)
        rumbleDuck.gain.setValueAtTime(0.05, t);
        rumbleDuck.gain.linearRampToValueAtTime(0.05, t + 0.055);
        rumbleDuck.gain.linearRampToValueAtTime(1.0, t + Math.min(0.18, spb * 0.42));
      }
    }
  }

  // ── 6. Festival & Club Ear-Candy FX (Polished Silk Sweeps — ZERO white-noise wash over synths!) ──
  const noiseBuf = getNoiseBuffer(off);
  for (const ev of track.fx) {
    const startB = Math.max(ev.beat, b0);
    const endB = Math.min(ev.beat + ev.len, b1);
    if (endB <= startB) continue;

    const fullSec = ev.len * spb;
    const fromSec = (startB - ev.beat) * spb;
    const toSec = (endB - ev.beat) * spb;
    const st = at(startB);
    const en = at(endB);

    if (ev.kind === 'riser') {
      // Layer A: Controlled silky air sweep (capped at 5.8 kHz & 0.11 gain — builds tension cleanly!)
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const bp = off.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.5;
      const g = off.createGain();
      const fAt = (x: number) => 220 * Math.pow(26, x / fullSec);
      const gAt = (x: number) => 0.0004 * Math.pow(240 * ev.intensity, x / fullSec);
      bp.frequency.setValueAtTime(fAt(fromSec), st);
      bp.frequency.exponentialRampToValueAtTime(fAt(toSec), en);
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(Math.min(0.11, gAt(toSec)), en);
      if (endB >= ev.beat + ev.len - 0.01) g.gain.linearRampToValueAtTime(0, en + 0.025);
      src.connect(bp).connect(g).connect(mixBus);
      send(g, verbIn, 0.32);
      src.start(st);
      src.stop(en + 0.05);

      // Layer B: Musical pitched harmonic siren riser (+2 octaves glide with smooth resonant filter!)
      const osc = off.createOscillator();
      osc.type = 'sawtooth';
      const osc2 = off.createOscillator();
      osc2.type = 'sawtooth';
      osc2.detune.value = 12;
      const baseHz = (ev.hz ?? track.kickHz) * 3.5;
      const pAt = (x: number) => baseHz * Math.pow(4.0, x / fullSec);
      osc.frequency.setValueAtTime(pAt(fromSec), st);
      osc.frequency.exponentialRampToValueAtTime(pAt(toSec), en);
      osc2.frequency.setValueAtTime(pAt(fromSec), st);
      osc2.frequency.exponentialRampToValueAtTime(pAt(toSec), en);
      const oLp = off.createBiquadFilter();
      oLp.type = 'lowpass';
      oLp.Q.setValueAtTime(1.6, st);
      oLp.Q.linearRampToValueAtTime(4.6, en);
      oLp.frequency.setValueAtTime(380, st);
      oLp.frequency.exponentialRampToValueAtTime(5200, en);
      const og = off.createGain();
      og.gain.setValueAtTime(0.0005, st);
      og.gain.exponentialRampToValueAtTime(0.052 * ev.intensity, en);
      if (endB >= ev.beat + ev.len - 0.01) og.gain.linearRampToValueAtTime(0, en + 0.02);
      osc.connect(oLp);
      osc2.connect(oLp);
      oLp.connect(og).connect(mixBus);
      send(og, verbIn, 0.45);
      osc.start(st); osc2.start(st);
      osc.stop(en + 0.05); osc2.stop(en + 0.05);
    } else if (ev.kind === 'tapeStop') {
      // Dramatic DJ deck power-down / tape-brake pitch dive right before Drop Beat 1!
      const oscA = off.createOscillator();
      oscA.type = 'sawtooth';
      const oscB = off.createOscillator();
      oscB.type = 'sine';
      const startHz = Math.max(220, (ev.hz ?? track.kickHz) * 8);
      const endHz = 34;
      const fAt = (x: number) => startHz * Math.pow(endHz / startHz, Math.pow(x / fullSec, 1.35));
      oscA.frequency.setValueAtTime(fAt(fromSec), st);
      oscA.frequency.exponentialRampToValueAtTime(Math.max(28, fAt(toSec)), en);
      oscB.frequency.setValueAtTime(fAt(fromSec) * 0.5, st);
      oscB.frequency.exponentialRampToValueAtTime(Math.max(24, fAt(toSec) * 0.5), en);
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2.2;
      lp.frequency.setValueAtTime(3600, st);
      lp.frequency.exponentialRampToValueAtTime(160, en);
      const g = off.createGain();
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.13 * ev.intensity, st + 0.025);
      g.gain.setValueAtTime(0.11 * ev.intensity, Math.max(st + 0.03, en - 0.04));
      g.gain.linearRampToValueAtTime(0.0, en + 0.015);
      oscA.connect(lp); oscB.connect(lp);
      lp.connect(g).connect(mixBus);
      send(g, verbIn, 0.28);
      oscA.start(st); oscB.start(st);
      oscA.stop(en + 0.03); oscB.stop(en + 0.03);
    } else if (ev.kind === 'downlifter') {
      // Warm velvet drop exhale (tamed gain 0.075 & darker 5.4 kHz sweep so synths shine crystal-clean!)
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.2;
      const fAt = (x: number) => 5400 * Math.pow(0.03, x / fullSec);
      const gAt = (x: number) => Math.max(0.0003, 0.072 * ev.intensity * Math.pow(0.002, x / fullSec));
      lp.frequency.setValueAtTime(fAt(fromSec), st);
      lp.frequency.exponentialRampToValueAtTime(Math.max(150, fAt(toSec)), en);
      const g = off.createGain();
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(gAt(toSec), en);
      src.connect(lp).connect(g).connect(synthDuck);
      send(g, verbIn, 0.24);
      src.start(st);
      src.stop(en + 0.06);
    } else if (ev.kind === 'subImpact' && ev.beat >= b0 && ev.beat < b1) {
      // Tuned sub-drop cinema boom right on Beat 1 of the drop!
      const t = at(ev.beat);
      const dur = Math.min(2.2, fullSec);
      const osc = off.createOscillator();
      osc.type = 'sine';
      const rootHz = Math.max(36, Math.min(72, ev.hz ?? track.kickHz));
      osc.frequency.setValueAtTime(rootHz * 2.4, t);
      osc.frequency.exponentialRampToValueAtTime(rootHz, t + 0.22);
      osc.frequency.exponentialRampToValueAtTime(rootHz * 0.72, t + dur);
      const g = off.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.32 * ev.intensity, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc.connect(g).connect(mixBus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } else if (ev.kind === 'reverseCrash') {
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const bp = off.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 4600;
      bp.Q.value = 0.9;
      const g = off.createGain();
      const gAt = (x: number) => 0.0004 * Math.pow(170 * ev.intensity, x / fullSec);
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(Math.min(0.075, gAt(toSec)), en);
      if (endB >= ev.beat + ev.len - 0.01) g.gain.linearRampToValueAtTime(0, en + 0.015);
      src.connect(bp).connect(g).connect(mixBus);
      send(g, verbIn, 0.28);
      src.start(st);
      src.stop(en + 0.04);
    } else if (ev.kind === 'delayThrow') {
      // Swell ping-pong delay feedback cleanly for DJ echoOut / pre-drop throw
      delayFb.gain.setValueAtTime(0.32, st);
      delayFb.gain.linearRampToValueAtTime(0.54 * ev.intensity, en);
      delayFb.gain.linearRampToValueAtTime(0.32, en + 0.2);
    }
  }

  // ── 7. Render Offline, Measure True Peak & RMS Loudness, and Clean Up ──────
  const buffer = await off.startRendering();
  for (const i of Object.values(instMap)) try { i?.dispose(); } catch { /* */ }
  for (const h of fxHosts) try { h.dispose(); } catch { /* */ }
  for (const a of awNodes) try { a.dispose(); } catch { /* */ }
  try { pressing?.dispose(); } catch { /* */ }

  const activeFrames = Math.min(buffer.length, Math.round(audioSec * SR));
  let peak = 0;
  let sumSq = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < activeFrames; i++) {
      const s = data[i];
      const a = Math.abs(s);
      if (a > peak) peak = a;
      sumSq += s * s;
    }
  }
  const rms = Math.sqrt(sumSq / Math.max(1, activeFrames * buffer.numberOfChannels));
  const toDb = (x: number) => (x > 1e-6 ? Math.round(20 * Math.log10(x) * 10) / 10 : -96);

  return {
    buffer,
    stats: {
      ms: performance.now() - t0,
      drumWarmupMs,
      audioSec,
      tier,
      peakDb: toDb(peak),
      rmsDb: toDb(rms),
      enginesUsed: [...new Set(enginesUsed)],
      fxUsed: [...new Set([...seatFxUsed, ...busFxUsed])],
      airwindowsActive,
      masteringLabel: `${eng.name} (${eng.moniker}) · ${era.label}${airwindowsActive ? ` + AW ${eng.airwindowsDrive}` : ''}`,
      note: engineNote,
    },
  };
}

// ── Cached Impulse Responses, Noise & Drum One-Shots ─────────────────────────

let cachedHallIR: AudioBuffer | null = null;
let cachedFastHallIR: AudioBuffer | null = null;
function stereoHallIR(c: BaseAudioContext, fast = false): AudioBuffer {
  if (fast && cachedFastHallIR) return cachedFastHallIR;
  if (!fast && cachedHallIR) return cachedHallIR;
  const durSec = fast ? 0.85 : 1.35;
  const len = Math.round(SR * durSec);
  const buf = c.createBuffer(2, len, SR);
  let seed = fast ? 0x517cc1b7 : 0x9e3779b9;
  const rnd = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const pre = t < 0.022 ? 0 : 1; // 22 ms club hall pre-delay preserves crisp front transients
      const env = Math.exp(-t * (fast ? 3.8 : 2.8));
      // Airy Lexicon/Valhalla studio silk hall: spacious crystalline tail (NEVER boxed AM-radio!)
      const k = 0.44 - 0.26 * Math.min(1, t / durSec);
      lp1 += (rnd() - lp1) * k;
      lp2 += (lp1 - lp2) * k;
      d[i] = lp2 * env * pre;
    }
  }
  if (fast) cachedFastHallIR = buf;
  else cachedHallIR = buf;
  return buf;
}

let cachedRumbleIR: AudioBuffer | null = null;
function shortRumbleIR(c: BaseAudioContext): AudioBuffer {
  if (cachedRumbleIR) return cachedRumbleIR;
  const len = Math.round(SR * 0.55);
  const buf = c.createBuffer(2, len, SR);
  let seed = 0x517cc1b7;
  const rnd = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      d[i] = rnd() * Math.exp(-t * 5.2);
    }
  }
  cachedRumbleIR = buf;
  return buf;
}

let cachedNoise: AudioBuffer | null = null;
function getNoiseBuffer(c: BaseAudioContext): AudioBuffer {
  if (cachedNoise) return cachedNoise;
  const buf = c.createBuffer(2, SR * 2, SR);
  let seed = 0x1337beef;
  const rnd = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = rnd();
  }
  cachedNoise = buf;
  return buf;
}

const shotCache = new Map<string, Promise<AudioBuffer>>();
const MAX_SHOT_CACHE = 220;

function renderDrumOneShot(
  patch: DrumSynthPatch,
  vel: number,
  semis: number,
): Promise<AudioBuffer> {
  // Exact hit gain is applied at playback (`g.gain.value = h.vel * voice.level`), so 2 timbre
  // buckets (soft vs accented) preserve dynamic tone while halving cold OfflineAudioContext work.
  const tv = vel >= 0.65 ? 1.0 : 0.5;
  const key = `${patch.engine}|${patch.model}|${JSON.stringify(patch.params)}|${semis}|${tv}`;
  let p = shotCache.get(key);
  if (!p) {
    const decayParam = typeof patch.params.decay === 'number' ? patch.params.decay : 0;
    const len =
      patch.engine === 'kick'
        ? Math.max(0.95, Math.min(1.65, decayParam + 0.24))
        : patch.engine === 'hat'
          ? Math.max(0.65, Math.min(1.65, decayParam + 0.25))
          : 0.72;
    const c = new OfflineAudioContext(2, Math.ceil(len * SR), SR);
    playDrumSynthHit(c, c.destination, patch, 0.002, tv, semis);
    p = c.startRendering();
    shotCache.set(key, p);
    if (shotCache.size > MAX_SHOT_CACHE) {
      shotCache.delete(shotCache.keys().next().value as string);
    }
  }
  return p;
}
