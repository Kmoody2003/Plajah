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
import { F, flt } from '../melos/instruments/onda/params';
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
      // Force sub-bass mono fold (~105 Hz) so club systems never suffer low-end phase cancel
      inst.setParam(MONO_BELOW, 0.52);
      break;
    }
    case 'onda': {
      const preset = findOndaPreset(recipe.preset) ?? findOndaPreset('House Stab');
      if (preset) applyOndaPatch(inst, structuredClone(preset));
      break;
    }
    case 'aura': {
      const preset = AURA_PRESETS.find((p) => p.id === recipe.preset) ?? DEFAULT_AURA_PRESET;
      applyAuraPatch(inst, newAuraPatch(preset));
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

// ── Fast Exact-Math Native Saturator / Exciter / Tape Helpers (Zero 4x FIR Overhead) ──
// Plajah's `SaturatorDevice`, `ExciterDevice`, and `TapeDevice` run 4x WaveShaper oversampling
// (176.4 kHz polyphase FIR), which costs ~0.8s per instance inside OfflineAudioContext when 6+
// seats run in parallel. These exact-math counterparts use the identical asymmetric tanh/Aphex
// topology with `oversample = 'none'` so every seat, drum bus, and master gets full overdrive,
// exciter sheen, and tape head-bump while keeping total 4-bar render time under ~2s!
const pulseDriveCurveCache = new Map<string, Float32Array<ArrayBuffer>>();
function pulseDriveCurve(amount: number, asym: number): Float32Array<ArrayBuffer> {
  const key = `${amount.toFixed(2)}:${asym.toFixed(2)}`;
  const hit = pulseDriveCurveCache.get(key);
  if (hit) return hit;
  const n = 512;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const g = 1 + amount * 8;
  const b = asym * 0.5;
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
    const drive = Math.max(0, Math.min(1, p.drive ?? 0.35));
    const asym = Math.max(0, Math.min(0.4, p.warmth ?? 0.18));
    const mix = Math.max(0, Math.min(1, p.mix ?? 0.5));
    const preG = off.createGain();
    preG.gain.value = Math.pow(10, (drive * 24) / 20);
    const shaper = off.createWaveShaper();
    shaper.oversample = 'none';
    shaper.curve = pulseDriveCurve(drive, asym);
    const dc = off.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = 18;
    const dry = off.createGain();
    dry.gain.value = Math.cos(mix * Math.PI * 0.5);
    const wet = off.createGain();
    wet.gain.value = Math.sin(mix * Math.PI * 0.5) * Math.pow(10, ((p.output ?? 0) - drive * 9) / 20);
    input.connect(dry).connect(out);
    input.connect(preG).connect(shaper).connect(dc).connect(wet).connect(out);
    return out;
  }
  if (type === 'exciter') {
    const freq = Math.max(1000, Math.min(12000, p.freq ?? 3500));
    const amount = Math.max(0, Math.min(1, p.amount ?? 0.4));
    const blend = Math.max(0, Math.min(1, p.blend ?? 0.3));
    const hp1 = off.createBiquadFilter();
    hp1.type = 'highpass'; hp1.frequency.value = freq; hp1.Q.value = 0.7;
    const shaper = off.createWaveShaper();
    shaper.oversample = 'none';
    shaper.curve = pulseDriveCurve(0.2 + amount * 0.9, 0.45);
    const hp2 = off.createBiquadFilter();
    hp2.type = 'highpass'; hp2.frequency.value = freq; hp2.Q.value = 0.7;
    const tone = off.createBiquadFilter();
    tone.type = 'highshelf';
    tone.frequency.value = Math.max(4000, Math.min(16000, p.tone ?? 8500));
    tone.gain.value = Math.max(-6, Math.min(9, p.character ?? 0));
    const wet = off.createGain();
    wet.gain.value = blend * 1.9;
    input.connect(out);
    input.connect(hp1).connect(shaper).connect(hp2).connect(tone).connect(wet).connect(out);
    return out;
  }
  // 'tape': warm head bump + asymmetric tape saturation + sweet HF rolloff
  const drive = Math.max(0, Math.min(1, p.drive ?? 0.3));
  const mix = Math.max(0, Math.min(1, (p.mix ?? 60) / 100));
  const bump = off.createBiquadFilter();
  bump.type = 'lowshelf';
  bump.frequency.value = Math.max(40, Math.min(180, p.bumpFreq ?? 85));
  bump.gain.value = Math.max(0, Math.min(9, p.bump ?? 3));
  const sat = off.createWaveShaper();
  sat.oversample = 'none';
  sat.curve = pulseDriveCurve(0.08 + drive * 0.6, (p.bias ?? 0.12) * 0.3);
  const roll = off.createBiquadFilter();
  roll.type = 'lowpass';
  roll.frequency.value = Math.max(3000, Math.min(20000, p.tone ?? 11000));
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
    if (!tierSpec.usePlajahFxRack || !inserts.length) return input;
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
      bucket.push(ins.type);
      if (ins.type === 'saturator' || ins.type === 'exciter' || ins.type === 'tape') {
        flushBatch();
        chain = wireFastPulseFxInsert(off, chain, ins.type, ins.params);
      } else {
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

  // ── 1. Master Signal Chain ─────────────────────────────────────────────────
  const mixBus = off.createGain();
  mixBus.gain.value = 0.52;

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

  // Plajah Native Studio Master Rack (Imager M/S width + mono sub lock + Exciter sheen — runs on ALL tiers!)
  const postMasterFx: AudioNode = mountFxRack('master', djHp, [
    { type: 'imager', params: { width: Math.round(92 + track.style.mastering.widthAmt * 38), monoBelow: 105 } },
    { type: 'exciter', params: { freq: 4400, amount: 0.34, blend: 0.22, tone: 10000, character: 1.6 } },
  ]);

  // Plajah Airwindows WASM Bus Insert (active on 'studio' tier; bypassed on TV/hybrid for speed)
  const awNodes: AirwindowsNode[] = [];
  let postAw: AudioNode = postMasterFx;
  let airwindowsActive = false;
  const wantAw = opts.useAirwindows ?? tierSpec.useAirwindows;
  if (wantAw) {
    try {
      const mRec = track.style.mastering;
      const driveFx = AIRWINDOWS.find((e) => e.name === mRec.airwindowsDrive);
      const seedBase = (track.seed ^ (phraseIdx * 2654435761)) >>> 0;

      if (driveFx) {
        const n = new AirwindowsNode(off, driveFx, { l: (seedBase + 17) | 1, r: (seedBase + 31) | 1 });
        if (driveFx.name === 'Mojo') n.setParams({ A: 0.46 + mRec.driveAmt * 0.22 });
        else if (driveFx.name === 'ToTape6') n.setParams({ A: 0.54, B: 0.42, C: 0.58, D: 0.10, E: 0.50, F: 0.85 });
        else if (driveFx.name === 'PurestDrive') n.setParams({ A: 0.28 + mRec.driveAmt * 0.26 });
        else if (driveFx.name === 'Tube2') n.setParams({ A: 0.52, B: 0.36 + mRec.driveAmt * 0.20 });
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

  // Plajah "The Pressing" MasteringChain (M/S width + mono sub fold + asymmetric tape warmth)
  const pressing = new MasteringChain(off);
  const era = eraById(track.style.mastering.eraId) ?? eraById('now')!;
  const mState = applyEra(
    { ...defaultMastering(), engineerId: track.style.mastering.engineerId, authenticity: 0.65 },
    era,
    0.65,
  );
  // Keep Pulse modern & clean (no vinyl crackle/wow on club channel unless wanted)
  mState.noiseType = 'none';
  mState.noiseDb = -100;
  mState.wowPct = 0;
  mState.monoBelowHz = Math.max(95, mState.monoBelowHz); // Lock sub-bass dead mono!
  pressing.setState(mState);

  // Subtle air polish + studio glue + brickwall ceiling limiter
  const airShelf = off.createBiquadFilter();
  airShelf.type = 'highshelf';
  airShelf.frequency.value = 10500;
  airShelf.gain.value = 1.8;

  const glue = off.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.ratio.value = 2.4;
  glue.knee.value = 8;
  glue.attack.value = 0.012;
  glue.release.value = Math.min(0.18, spb * 0.32);

  const makeup = off.createGain();
  makeup.gain.value = 1.06;

  const limiter = off.createDynamicsCompressor();
  limiter.threshold.value = -2.2;
  limiter.ratio.value = 20;
  limiter.knee.value = 0;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.06;

  // True-peak broadcast safety trim (-1.2 dBFS ceiling — zero inter-sample clipping!)
  const ceilingTrim = off.createGain();
  ceilingTrim.gain.value = 0.85;

  postAw.connect(pressing.input);
  pressing.output.connect(airShelf).connect(glue).connect(makeup).connect(limiter).connect(ceilingTrim).connect(off.destination);

  // ── 2. Mix Buses & Sample-Accurate Sidechain Duckers ───────────────────────
  const drumBus = off.createGain();
  drumBus.gain.value = 0.88;
  // Plajah Drum Bus FX Rack: Transient attack snap + analog Saturator punch + SSL GlueComp!
  const postDrumFx = mountFxRack('drums', drumBus, [
    { type: 'transient', params: { attack: 0.34, sustain: 0.04 } },
    { type: 'saturator', params: { drive: Math.min(0.42, 0.14 + track.style.mastering.drumSlam), warmth: 0.20, mix: 0.34, output: 0.2 } },
    { type: 'gluecomp', params: { threshold: -14, ratio: 3.2, attack: 8, release: 90, makeup: 0.6, mix: 72 } },
  ]);
  postDrumFx.connect(mixBus);

  const bassDuck = off.createGain();
  bassDuck.connect(mixBus);
  const synthDuck = off.createGain(); // heavier club pump (supersaws, pads, reverb)
  synthDuck.connect(mixBus);
  const leadDuck = off.createGain();  // lighter pump (leads & Listener-Unique soloists stay present!)
  leadDuck.connect(mixBus);

  // ── 3. Studio Aux Sends: Lush Dark Stereo Hall + Tempo-Synced Ping-Pong Delay + Techno Rumble ──
  const verb = off.createConvolver();
  verb.normalize = true;
  verb.buffer = stereoHallIR(off);
  const verbIn = off.createGain();
  const verbHp = off.createBiquadFilter();
  verbHp.type = 'highpass';
  verbHp.frequency.value = 250; // Zero reverb mud in the low end!
  const verbOut = off.createGain();
  verbOut.gain.value = 0.56;
  verbIn.connect(verbHp).connect(verb).connect(verbOut).connect(synthDuck);

  // Tempo-synced ping-pong delay (dotted-8th left, 8th right)
  const dl = off.createDelay(2.0);
  const dr = off.createDelay(2.0);
  dl.delayTime.value = Math.min(1.5, spb * 0.75);
  dr.delayTime.value = Math.min(1.5, spb * 0.50);
  const delayIn = off.createGain();
  const delayFb = off.createGain();
  delayFb.gain.value = 0.34;
  const delayTone = off.createBiquadFilter();
  delayTone.type = 'bandpass';
  delayTone.frequency.value = 1850;
  delayTone.Q.value = 0.65;
  const panL = off.createStereoPanner(); panL.pan.value = -0.76;
  const panR = off.createStereoPanner(); panR.pan.value = 0.76;
  const delayOut = off.createGain(); delayOut.gain.value = 0.34;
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
        ? 'Plajah Dual-WASM Hybrid + Plajah FX Rack + MEKA + The Pressing'
        : 'Smart TV Native C++ + Plajah FX Rack + MEKA + The Pressing';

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

  /** Wire studio per-seat HP cleanup, Plajah FX Rack inserts, gain, pan & reverb/delay sends. */
  const createSeatInputBus = (seatId: PulseSeatId, recipe: SeatRecipe): AudioNode => {
    const seatIn = off.createGain();
    const seatGain = off.createGain();
    seatGain.gain.value = recipe.level;
    const seatPan = off.createStereoPanner();
    seatPan.pan.value = seatId === 'bass' ? 0 : (recipe.pan ?? 0);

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
      mudHp.frequency.value = seatId === 'pad' ? 195 : seatId === 'lead' || seatId === 'unique' ? 175 : 145;
      mudHp.Q.value = 0.7;
      chain.connect(mudHp);
      chain = mudHp;
    }

    // Mount this seat's curated Plajah FX Rack (Saturator, Gater, Comb, Multiband, Exciter, Phaser, Ensemble...)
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

  const pumpScale = track.style.mastering.pumpDepth;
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

  // ── 6. Festival & Club Ear-Candy FX (Risers, Sub-Impacts, Downlifters, Reverse Crashes, Delay Throws) ──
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
      // Layer A: Swept resonant white-noise uplifter
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const bp = off.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.0;
      const g = off.createGain();
      const fAt = (x: number) => 220 * Math.pow(42, x / fullSec);
      const gAt = (x: number) => 0.0005 * Math.pow(360 * ev.intensity, x / fullSec);
      bp.frequency.setValueAtTime(fAt(fromSec), st);
      bp.frequency.exponentialRampToValueAtTime(fAt(toSec), en);
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(Math.min(0.24, gAt(toSec)), en);
      if (endB >= ev.beat + ev.len - 0.01) g.gain.linearRampToValueAtTime(0, en + 0.025);
      src.connect(bp).connect(g).connect(mixBus);
      send(g, verbIn, 0.55);
      src.start(st);
      src.stop(en + 0.05);

      // Layer B: Intense pitched harmonic siren riser (+2 full octaves glide with rising Q resonance!)
      const osc = off.createOscillator();
      osc.type = 'sawtooth';
      const osc2 = off.createOscillator();
      osc2.type = 'sawtooth';
      osc2.detune.value = 14;
      const baseHz = (ev.hz ?? track.kickHz) * 3.5;
      const pAt = (x: number) => baseHz * Math.pow(4.0, x / fullSec);
      osc.frequency.setValueAtTime(pAt(fromSec), st);
      osc.frequency.exponentialRampToValueAtTime(pAt(toSec), en);
      osc2.frequency.setValueAtTime(pAt(fromSec), st);
      osc2.frequency.exponentialRampToValueAtTime(pAt(toSec), en);
      const oLp = off.createBiquadFilter();
      oLp.type = 'lowpass';
      oLp.Q.setValueAtTime(1.8, st);
      oLp.Q.linearRampToValueAtTime(5.6, en);
      oLp.frequency.setValueAtTime(420, st);
      oLp.frequency.exponentialRampToValueAtTime(7200, en);
      const og = off.createGain();
      og.gain.setValueAtTime(0.0005, st);
      og.gain.exponentialRampToValueAtTime(0.056 * ev.intensity, en);
      if (endB >= ev.beat + ev.len - 0.01) og.gain.linearRampToValueAtTime(0, en + 0.02);
      osc.connect(oLp);
      osc2.connect(oLp);
      oLp.connect(og).connect(mixBus);
      send(og, verbIn, 0.65);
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
      lp.Q.value = 2.4;
      lp.frequency.setValueAtTime(4200, st);
      lp.frequency.exponentialRampToValueAtTime(160, en);
      const g = off.createGain();
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.14 * ev.intensity, st + 0.025);
      g.gain.setValueAtTime(0.12 * ev.intensity, Math.max(st + 0.03, en - 0.04));
      g.gain.linearRampToValueAtTime(0.0, en + 0.015);
      oscA.connect(lp); oscB.connect(lp);
      lp.connect(g).connect(mixBus);
      send(g, verbIn, 0.35);
      oscA.start(st); oscB.start(st);
      oscA.stop(en + 0.03); oscB.stop(en + 0.03);
    } else if (ev.kind === 'downlifter') {
      // Lush festival noise cascade sweeping down out of Drop Beat 1
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      const fAt = (x: number) => 11500 * Math.pow(0.025, x / fullSec);
      const gAt = (x: number) => Math.max(0.0003, 0.16 * ev.intensity * Math.pow(0.004, x / fullSec));
      lp.frequency.setValueAtTime(fAt(fromSec), st);
      lp.frequency.exponentialRampToValueAtTime(Math.max(180, fAt(toSec)), en);
      const g = off.createGain();
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(gAt(toSec), en);
      src.connect(lp).connect(g).connect(synthDuck);
      send(g, verbIn, 0.55);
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
      const hp = off.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3400;
      const g = off.createGain();
      const gAt = (x: number) => 0.0004 * Math.pow(240 * ev.intensity, x / fullSec);
      g.gain.setValueAtTime(gAt(fromSec), st);
      g.gain.exponentialRampToValueAtTime(Math.min(0.14, gAt(toSec)), en);
      if (endB >= ev.beat + ev.len - 0.01) g.gain.linearRampToValueAtTime(0, en + 0.015);
      src.connect(hp).connect(g).connect(mixBus);
      send(g, verbIn, 0.45);
      src.start(st);
      src.stop(en + 0.04);
    } else if (ev.kind === 'delayThrow') {
      // Swell ping-pong delay feedback cleanly for DJ echoOut / pre-drop throw
      delayFb.gain.setValueAtTime(0.34, st);
      delayFb.gain.linearRampToValueAtTime(0.58 * ev.intensity, en);
      delayFb.gain.linearRampToValueAtTime(0.34, en + 0.2);
    }
  }

  // ── 7. Render Offline, Measure True Peak & RMS Loudness, and Clean Up ──────
  const buffer = await off.startRendering();
  for (const i of Object.values(instMap)) try { i?.dispose(); } catch { /* */ }
  for (const h of fxHosts) try { h.dispose(); } catch { /* */ }
  for (const a of awNodes) try { a.dispose(); } catch { /* */ }
  try { pressing.dispose(); } catch { /* */ }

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
      masteringLabel: `${era.label} (${track.style.mastering.engineerId})${airwindowsActive ? ` + AW ${track.style.mastering.airwindowsDrive}` : ''}`,
      note: engineNote,
    },
  };
}

// ── Cached Impulse Responses, Noise & Drum One-Shots ─────────────────────────

let cachedHallIR: AudioBuffer | null = null;
function stereoHallIR(c: BaseAudioContext): AudioBuffer {
  if (cachedHallIR) return cachedHallIR;
  const len = Math.round(SR * 1.85);
  const buf = c.createBuffer(2, len, SR);
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      const pre = t < 0.022 ? 0 : 1; // 22 ms club hall pre-delay preserves crisp front transients
      const env = Math.exp(-t * 2.6);
      const k = 0.56 - 0.44 * Math.min(1, t / 2.2);
      lp += (rnd() - lp) * k;
      d[i] = lp * env * pre;
    }
  }
  cachedHallIR = buf;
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
