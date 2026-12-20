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

import { Instrument, getModule } from '../melos/beats/engine/InstrumentHost';
import { renderStemInWorker, stemWorkersAvailable } from './stemPool';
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
import { P as ONDA_P } from '../melos/instruments/onda/params';
import { applyPatch as applyOndaPatch } from '../melos/instruments/onda/patch';
import { findBajoPreset } from '../melos/instruments/bajo/presets';
import { applyBajoPatch, newBajoPatch } from '../melos/instruments/bajo/patch';
import {
  G as BAJO_G,
  SC as BAJO_SC,
  scorch as bajoScorch,
  T as BAJO_T,
  W as BAJO_W,
} from '../melos/instruments/bajo/params';
import { AURA_PRESETS, DEFAULT_AURA_PRESET } from '../melos/instruments/aura/presets';
import { applyAuraPatch, newAuraPatch } from '../melos/instruments/aura/patch';
import { lyraPresetById, DEFAULT_LYRA_PRESET } from '../melos/instruments/lyra/presets';
import { applyLyraPatch, newLyraPatch } from '../melos/instruments/lyra/patch';
import { velaPreset, DEFAULT_VELA_PRESET } from '../melos/instruments/vela/presets';
import { applyVelaPatch, newVelaPatch } from '../melos/instruments/vela/patch';
import { VOLTA_PRESETS, DEFAULT_VOLTA_PRESET, expandVoltaMacros } from '../melos/instruments/volta/presets';
import { VOLTA, voltaDefaults } from '../melos/instruments/volta/params';
import { applyModularPatch, newModularPatch } from '../melos/instruments/modular/host';
import { scheduleSamples } from './samplePlayback';
import { applyClavisPatch, newClavisPatch } from '../melos/instruments/clavis/patch';
import { applyElektraPatch, newElektraPatch } from '../melos/instruments/elektra/patch';
import { applyTonosPatch, tonosPatchFor } from '../melos/instruments/tonos/patch';
import { applyOrchestraPatch, newOrchestraPatch } from '../melos/instruments/orchestra/patch';
import { defaultOrchestraPreset, orchestraPresetById } from '../melos/instruments/orchestra/presets';
import type { PulseFxEvent, PulseSeatId } from './algorithms';
import { AUDIO_TIER_SPECS, type PulseAudioTier } from './audioBudget';
import { renderClubDrumOneShot } from './clubDrums';
import { MEKA_VOICES, matchPeakGain, renderMekaOneShot } from './mekaShots';
import { designedFxBuffer } from './designedFx';
import { limitInPlace } from './masterLimiter';
import { snareCharacterFor } from './snareDesigns';
import { UNMASK_BLOCK_SEC, leadActivity, satCurve, wireBassChain } from './mixChains';
import { PressingKit } from './pressingKit';
import { getPressingEngine, setPressingEngine } from '../melos/beats/fx/rustFx';
import type { SeatRecipe, PulseStyleId } from './styles';
import { tuneInstrumentForGenre } from './synthSoundDesigner';
import { EXPRESSION_BEND_SEMIS, mpeAt, planSeatMotion, wireSynthMpeRoutes } from './playerExpression';
import { LY } from '../melos/instruments/lyra/params';
import { laneLevelLoss, scheduleInstrumentLanes } from './instrumentLanes';
import { autoValueAt, type PulseTrack } from './trackGenerator';
import { channelBassPlayable, configureChannelBass } from './channelBassEngines';
import { scheduleNativeTvSeat } from './tvSynth';

/** Phase 4 mix parts (each switchable back to the Phase 3 behaviour for A/B). */
export type MixPart = 'saturation' | 'bass' | 'drumCrush' | 'master' | 'unmask' | 'space' | 'snares';

export const PHRASE_BEATS = 16; // 4-bar render slice (~6.5–8s): fast seek & faster-than-realtime printing
/** Live play caps the ONDA pad at this many unison copies (opts.lightPad). */
export const LIVE_PAD_UNISON = 4;
const TAIL_SEC = 1.8;           // reverb/delay/pad release rings seamlessly into the next slice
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
  /** Wall time per Rust/WASM stem render, and the final mix render (ms), for finding slow parts. */
  timings?: Record<string, number>;
  /** Seats whose cutoff lane rode the engine's own filter this phrase (Phase 3). */
  engineLaneSeats: PulseSeatId[];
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

export function configureInstrumentSeat(
  inst: Instrument,
  recipe: SeatRecipe,
  styleId: PulseStyleId,
  seatId: PulseSeatId,
  bpm: number,
): void {
  inst.setTempo(bpm / 60);

  // The channel basses & electric guitars (physical upright, GRAVIS, KLASMA, FULGUR): load the engine
  // patch first, then run through the studio sound-designer & MPE pass (upright stays on OPUS_RIGS).
  if (configureChannelBass(inst, recipe)) {
    if (recipe.engine !== 'upright') {
      tuneInstrumentForGenre(inst, recipe, styleId, seatId, bpm);
      if (recipe.engineParams?.length) inst.setParams(recipe.engineParams);
    }
    return;
  }

  switch (recipe.engine) {
    case 'clavis':
      applyClavisPatch(inst, newClavisPatch(recipe.preset));
      break;
    case 'elektra':
      applyElektraPatch(inst, newElektraPatch(recipe.preset));
      break;
    case 'modular':
      // A Chora Modular ensemble: the compiled graph replaces the engine (instruments/modular/host.ts).
      applyModularPatch(inst, newModularPatch(recipe.preset));
      return;
    case 'tonos': {
      applyTonosPatch(inst, tonosPatchFor(recipe.preset));
      break;
    }
    case 'arco':
    case 'cornu':
    case 'aulos': {
      const preset = orchestraPresetById(recipe.preset) ?? defaultOrchestraPreset(recipe.engine);
      applyOrchestraPatch(inst, newOrchestraPatch(recipe.engine, preset));
      break;
    }
    case 'bajo': {
      const preset = findBajoPreset(recipe.preset) ?? findBajoPreset('deep-round');
      const patch = newBajoPatch(preset);
      applyBajoPatch(inst, patch);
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

  // Apply genre-calibrated Chora Synth Sound-Designer DSP tuning (zero-hiss hygiene, Small Stone
  // phasers, Juno/Solina BBD chorus, 303 diode ladder, ribbon-mic sax realism, mono-sub discipline!)
  tuneInstrumentForGenre(inst, recipe, styleId, seatId, bpm);
  // Wire full 3-axis MPE / MIDI 2.0 per-voice modulation routes on synth engines (`pressure` & `timbre`)!
  wireSynthMpeRoutes(inst, recipe, seatId);
  // A designed voice (moments/discoveries.ts): its own parameters over the preset and the genre tune.
  if (recipe.engineParams?.length) inst.setParams(recipe.engineParams);
}

/**
 * Automatic Studio Channel Trim (Utility gain-staging): measures a rendered stereo WASM stem's
 * active RMS (above -48 dBFS) and returns a safe linear trim multiplier locking the stem to its
 * exact modern club EDM mix hierarchy target so NO random synth preset can overpower the drums!
 */
function computeStemAutoTrim(
  buf: AudioBuffer,
  activeFrames: number,
  seatId: PulseSeatId,
  engine?: SeatRecipe['engine'],
): number {
  const n = Math.min(buf.length, activeFrames);
  if (n <= 64) return 1.0;
  let sumSq = 0;
  let activeCount = 0;
  let peak = 0;
  const chs = buf.numberOfChannels;
  const isAcousticHeadroom =
    engine === 'arco' ||
    engine === 'cornu' ||
    engine === 'aulos' ||
    engine === 'tonos' ||
    engine === 'modular' ||
    engine === 'vela' ||
    engine === 'clavis' ||
    engine === 'elektra' ||
    engine === 'fulgur' ||
    engine === 'lyra';
  const gate = isAcousticHeadroom ? 0.0005 : 0.004;
  for (let ch = 0; ch < chs; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i += 2) {
      const s = d[i];
      const a = Math.abs(s);
      if (a > peak) peak = a;
      if (a > gate) {
        sumSq += s * s;
        activeCount++;
      }
    }
  }
  if (activeCount < 64) return 1.0;
  const rms = Math.sqrt(sumSq / activeCount);
  if (rms < 1e-4) return 1.0;

  // Commercial Record Mix Hierarchy Targets (Music & melodies front-and-center, drums/bass locked tight!):
  //   • bass    (-15.2 dBFS RMS): deep clean sub foundation leaving room for chords & melodies
  //   • unique  (-14.6 dBFS RMS): commanding Private Room soloist right up front
  //   • lead    (-15.8 dBFS RMS): bold, singing hook riding cleanly on top of the beat
  //   • keys    (-16.2 dBFS RMS): CLAVIS Grand / Hammond B3 / Rhodes with real presence
  //   • guest   (-16.6 dBFS RMS): Session Band horns, strings & guitars clearly audible
  //   • harmony (-17.2 dBFS RMS): full-bodied chord bed carrying the song's emotion
  //   • pad     (-20.6 dBFS RMS): warm enveloping glue underneath without vanishing
  const targetDb =
    seatId === 'bass' ? -15.2
      : seatId === 'unique' ? -14.6
        : seatId === 'lead' ? -15.8
          : seatId === 'keys' ? -16.2
            : seatId === 'guest' ? -16.6
              : seatId === 'harmony' ? -17.2
                : -20.6;
  const targetLin = Math.pow(10, targetDb / 20);
  // Physical orchestral / world-string / modal / keyboard engines render with studio-mic headroom;
  // allow clean preamp makeup up to +21.5 dB while guarding against clipping on sharp transient plucks!
  const maxBoost = isAcousticHeadroom ? 12.0 : 3.6;
  const peakSafeMax = peak > 0.01 ? 0.92 / peak : maxBoost;
  return Math.max(0.14, Math.min(maxBoost, peakSafeMax, targetLin / rms));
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
  osMode: OverSampleType = 'none',
  kit?: PressingKit,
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
    // Modern path: a tube curve, and only above ~220 Hz — saturating the low-mids is what turns a
    // synth's body into fog (every low partial intermodulates with every other one). With the Rust
    // Pressing the same curve runs oversampled + anti-aliased in plajah-fx.
    const rustSh = kit && osMode !== 'none' ? kit.shaper('tube', drive * 0.8) : null;
    const shaper = off.createWaveShaper();
    shaper.oversample = osMode;
    shaper.curve = osMode !== 'none' ? satCurve('tube', drive * 0.8) : pulseDriveCurve(drive, asym);
    const shIn: AudioNode = rustSh ? rustSh.input : shaper;
    const shOut: AudioNode = rustSh ? rustSh.output : shaper;
    const dc = off.createBiquadFilter();
    dc.type = 'highpass';
    dc.frequency.value = osMode !== 'none' ? 220 : 22;
    const dry = off.createGain();
    dry.gain.value = Math.cos(mix * Math.PI * 0.5);
    const wet = off.createGain();
    wet.gain.value = Math.sin(mix * Math.PI * 0.5) * Math.pow(10, -drive * 2.2 / 20);
    (rustSh ? kit!.delay(input) : input).connect(dry).connect(out);
    if (osMode !== 'none') {
      const preHp = off.createBiquadFilter(); preHp.type = 'highpass'; preHp.frequency.value = 220; preHp.Q.value = 0.7;
      input.connect(preHp).connect(preG).connect(shIn); shOut.connect(dc).connect(wet).connect(out);
    } else {
      input.connect(preLp).connect(preG).connect(shaper).connect(dc).connect(wet).connect(out);
    }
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
  const rustTape = kit && osMode !== 'none' ? kit.shaper('tape', 0.05 + drive * 0.35) : null;
  const sat = off.createWaveShaper();
  sat.oversample = osMode;
  sat.curve = osMode !== 'none' ? satCurve('tape', 0.05 + drive * 0.35) : pulseDriveCurve(0.05 + drive * 0.35, (p.bias ?? 0.10) * 0.25);
  const roll = off.createBiquadFilter();
  roll.type = 'lowpass';
  roll.frequency.value = Math.max(14500, Math.min(19000, p.tone ?? 16800));
  const dry = off.createGain();
  dry.gain.value = Math.cos(mix * Math.PI * 0.5);
  const wet = off.createGain();
  wet.gain.value = Math.sin(mix * Math.PI * 0.5);
  if (rustTape) {
    kit!.delay(input).connect(dry).connect(out);
    input.connect(bump).connect(rustTape.input);
    rustTape.output.connect(roll).connect(wet).connect(out);
  } else {
    input.connect(dry).connect(out);
    input.connect(bump).connect(sat).connect(roll).connect(wet).connect(out);
  }
  return out;
}

/**
 * Master air on the Rust Pressing exciter. The classic drive curve has a small-signal gain of
 * ~5× at this amount, so a 2 % blend is already ≈ +2 dB of synthesised top octave.
 */
export const PULSE_AIR = { freq: 7200, amount: 0.15, blend: 0.02, tone: 12000, character: 0 };
/** Extra drive into the lookahead limiter on the Rust path (see the makeup note in the master). */
export const PULSE_RUST_DRIVE_DB = 1.5;

// ── Main Offline Phrase Renderer ─────────────────────────────────────────────

/**
 * Render 8-bar phrase `phraseIdx` of `track` into a broadcast-mastered stereo `AudioBuffer`.
 * Overlap-add tail (`TAIL_SEC = 3.6 s`) preserves lush reverb/delay/pad tails across phrase joins.
 */
export async function renderPulsePhrase(
  track: PulseTrack,
  phraseIdx: number,
  opts: {
    tier?: PulseAudioTier;
    useAirwindows?: boolean;
    /** 'full' (default): Phase 3 instrument depth — lanes ride the engines' own filters, MEKA drums,
     *  designed FX presets. 'basic': the Phase 2 render path, kept for A/B listening. */
    instrumentDepth?: 'full' | 'basic';
    /** Switch single Phase 3 parts off for A/B diagnosis (all on by default at 'full'). */
    depthParts?: Partial<Record<'lanes' | 'meka' | 'fx' | 'wobble', boolean>>;
    /** 'modern' (default at full depth): Phase 4 mix — typed oversampled saturation, multiband bass,
     *  unmasking, lookahead limiter, snare designs. 'legacy': the Phase 3 mix, kept for A/B. */
    mix?: 'modern' | 'legacy';
    /** Diagnosis: switch single modern-mix parts back to legacy. */
    mixParts?: Partial<Record<MixPart, boolean>>;
    /** 'rust' (default with the modern mix, above tv-fast): colour, dynamics and air run on the
     *  Rust Pressing (plajah-fx). 'webaudio': the same mix on browser nodes, kept for A/B. */
    fxEngine?: 'rust' | 'webaudio';
    /** Diagnosis: switch single Rust Pressing stages off (shapers fall back to WaveShapers). */
    pressingParts?: Partial<Record<'shapers' | 'air' | 'width' | 'glue', boolean>>;
    /** Diagnosis only: bypass single colour stages to measure what each adds. */
    bypass?: Partial<Record<'seatSat' | 'bassDrive' | 'drumCrush' | 'airwindows' | 'pressing' | 'limiter' | 'fxRack', boolean>>;
    /** 'worker' (default where available): instrument stems render in Web Workers, one core each.
     *  'worklet': the OfflineAudioContext bounce, kept for A/B and as the fallback. */
    stemEngine?: 'worker' | 'worklet';
    /** Live play: the ONDA pad renders with at most LIVE_PAD_UNISON unison copies (much faster). */
    lightPad?: boolean;
    /** Diagnosis only: receives each rendered instrument stem before the mix. */
    onStem?: (seatId: PulseSeatId, stem: AudioBuffer) => void;
    /** Diagnosis only: raw engine params set on a seat after its patch (e.g. to find a slow setting). */
    seatParams?: Partial<Record<PulseSeatId, Array<[number, number]>>>;
  } = {},
): Promise<RenderedPhrase> {
  const t0 = performance.now();
  const timings: Record<string, number> = {};
  // A channel-bass seat this build can't play (no GRAVIS/KLASMA here) falls back to the style's seat.
  // Same for a FULGUR guitar seat in a build without FULGUR.
  for (const [seatId, seat] of Object.entries(track.seats) as Array<[PulseSeatId, SeatRecipe]>) {
    if (seat?.fallback && !(await channelBassPlayable(seat))) {
      track = { ...track, seats: { ...track.seats, [seatId]: seat.fallback } };
    }
  }
  const fullDepth = (opts.instrumentDepth ?? 'full') === 'full';
  const modernMix = fullDepth && opts.mix !== 'legacy';
  const mp = (k: MixPart) => modernMix && opts.mixParts?.[k] !== false;
  const byp = (k: keyof NonNullable<typeof opts.bypass>) => !!opts.bypass?.[k];
  const part = (k: 'lanes' | 'meka' | 'fx' | 'wobble' | 'motion') => fullDepth && opts.depthParts?.[k] !== false;
  const tier: PulseAudioTier = opts.tier ?? 'tv-hybrid';
  const tierSpec = AUDIO_TIER_SPECS[tier];
  const osMode: OverSampleType = mp('saturation') && tier !== 'tv-fast' ? '4x' : 'none';
  const spb = 60 / track.bpm;
  const b0 = phraseIdx * PHRASE_BEATS;
  const b1 = Math.min(b0 + PHRASE_BEATS, track.bars * 4);
  const audioSec = Math.max(0.5, (b1 - b0) * spb);

  const off = new OfflineAudioContext(2, Math.ceil((audioSec + TAIL_SEC) * SR), SR);
  // The Rust Pressing: shapers, master dynamics and air in plajah-fx; FX racks follow the engine.
  const kit = modernMix && opts.fxEngine !== 'webaudio' && tier !== 'tv-fast' ? new PressingKit(off) : undefined;
  const kp = (k: 'shapers' | 'air' | 'width' | 'glue') => !!kit && opts.pressingParts?.[k] !== false;
  const shapeKit = kp('shapers') ? kit : undefined;
  const prevFxEngine = getPressingEngine();
  setPressingEngine(kit ? 'rust' : 'webaudio');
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
        if (byp('seatSat') && ins.type !== 'exciter') continue;
        bucket.push(ins.type);
        flushBatch();
        chain = wireFastPulseFxInsert(off, chain, ins.type, ins.params, osMode, shapeKit);
      } else if (tierSpec.usePlajahFxRack && !byp('fxRack')) {
        // On tv-hybrid, keep fast SIMD rhythmic FX (gater/bitcrush) and skip short-feedback/multi-comp
        // racks (comb/multiband/ensemble/chorus/phaser) — Comb's <128-sample feedback loop drops Blink
        // into 1-sample scalar processing! Our native SIMD Stereo Chorus & Feed-Forward Flanger replace them!
        // Keep heavy Worklet-hosted Rig Rack & Modular FX strictly on 'studio' tier so desktop
        // 'tv-hybrid' offline mix stays < 350ms (zero late slices, zero tv-fast demotion!).
        if ((ins.type === 'rigrack' || ins.type === 'modular') && tier !== 'studio') continue;
        if (
          tier === 'tv-hybrid' &&
          (ins.type === 'comb' ||
            ins.type === 'multiband' ||
            ins.type === 'ensemble' ||
            ins.type === 'chorus' ||
            ins.type === 'phaser')
        ) {
          continue;
        }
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

  // Master High-Pass with Pre-Drop Build Physics (Volume 1 §4.5):
  // Drops, grooves, and breakdowns sit rock-solid at 24 Hz (ZERO low-end thinning!).
  // ONLY during club builds/outros where `masterHp > 0.06` does it creep smoothly up to ~200 Hz,
  // then snap cleanly back to 24 Hz on Drop Beat 1 so the sub hits with +6 dB perceived impact!
  const djHp = off.createBiquadFilter();
  djHp.type = 'highpass';
  djHp.Q.value = 0.72;
  djHp.frequency.setValueAtTime(24, 0);
  if ((track.style.mix ?? 'club') !== 'band') {
    for (let b = b0; b <= b1; b += 0.5) {
      const hpNorm = autoValueAt(track, 'master', 'masterHp', b, 0);
      const hz = hpNorm > 0.06 ? 24 * Math.pow(8.5, Math.min(1, hpNorm)) : 24;
      djHp.frequency.linearRampToValueAtTime(Math.min(210, hz), at(b));
    }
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
    // Morph stereo width dynamically across sections (tight focused pre-drop build -> EXPLOSIVE panoramic drop!)
    for (let b = b0; b <= b1; b += 0.5) {
      const wNorm = autoValueAt(track, 'master', 'width', b, 0.72);
      const scale = 0.60 + wNorm * 0.66; // 0.60x (tight pre-drop build) -> 1.26x (panoramic drop!)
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
  const wantAw = (opts.useAirwindows ?? tierSpec.useAirwindows) && !byp('airwindows');
  if (wantAw) {
    try {
      const driveFx = AIRWINDOWS.find((e) => e.name === eng.airwindowsDrive);
      const seedBase = (track.seed ^ (phraseIdx * 2654435761)) >>> 0;

      if (driveFx) {
        const n = new AirwindowsNode(off, driveFx, { l: (seedBase + 17) | 1, r: (seedBase + 31) | 1 });
        // Full depth: a console touch, not a drive — the bus carries already-distorted synths.
        const k = mp('master') ? 0.55 : 1;
        if (driveFx.name === 'Mojo') n.setParams({ A: (0.44 + eng.airwindowsAmt * 0.20) * (mp('master') ? 0.75 : 1) });
        else if (driveFx.name === 'ToTape6') n.setParams({ A: mp('master') ? 0.46 : 0.52, B: 0.44, C: 0.56, D: 0.08, E: 0.50, F: 0.85 });
        else if (driveFx.name === 'PurestDrive') n.setParams({ A: (0.26 + eng.airwindowsAmt * 0.24) * k });
        else if (driveFx.name === 'Tube2') n.setParams({ A: 0.50, B: (0.34 + eng.airwindowsAmt * 0.18) * k });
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
  if (tier === 'studio' && !byp('pressing')) {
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
    // Full depth: no tape drive across the finished mix. The synths carry their own designed
    // distortion; saturating the sum intermodulates all of it into one grey midrange.
    if (mp('master')) mState.drive = Math.min(0.03, mState.drive * 0.2);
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
  presenceEq.gain.value = eng.presenceDb + (mp('master') ? 1.2 : 0);

  const silkAir = off.createBiquadFilter();
  silkAir.type = 'highshelf';
  silkAir.frequency.value = eng.silkAirHz;
  // Modern mix: the "air" that aliasing and drive used to fake comes back as clean EQ.
  silkAir.gain.value = eng.silkAirDb + (mp('master') ? 4 : 0);

  const topCap = off.createBiquadFilter();
  topCap.type = 'lowpass';
  // The 15–16.6 kHz cap hid aliasing hiss; with oversampled shapers there is none to hide.
  topCap.frequency.value = mp('master') ? 19500 : eng.topCapHz;
  topCap.Q.value = 0.55;

  const glue = off.createDynamicsCompressor();
  glue.threshold.value = eng.glueThresholdDb;
  glue.ratio.value = eng.glueRatio;
  glue.knee.value = 10;
  glue.attack.value = eng.glueAttackMs / 1000;
  glue.release.value = Math.min(0.18, spb * 0.30);

  const makeup = off.createGain();
  // Modern mix: the old limiter and the tape drive both added level; the clean lookahead limiter
  // takes the same loudness without the fog, so drive into it by the same ~2 dB.
  makeup.gain.value = mp('master') ? 1.03 * Math.pow(10, 2.2 / 20) : 1.03;
  // Rust glues have no hidden 6 ms pre-delay: kick and snare transients come through instead of
  // being squashed before they land, so the mix arrives with more crest. The clean lookahead
  // limiter takes those peaks; drive it by the difference to stay loudness-matched.
  if (kp('glue')) makeup.gain.value *= Math.pow(10, PULSE_RUST_DRIVE_DB / 20);

  const limiter = off.createDynamicsCompressor();
  // Full depth: the transparent lookahead limiter (masterLimiter.ts) runs on the finished buffer;
  // this node only stays in the 'basic' (Phase 2) path for A/B.
  const jsLimiter = mp('master') && !byp('limiter');
  limiter.threshold.value = byp('limiter') || jsLimiter ? 0 : -2.8;
  limiter.ratio.value = byp('limiter') || jsLimiter ? 1 : 18;
  limiter.knee.value = 2;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.07;

  // True-peak broadcast safety trim (-1.2 dBFS ceiling — crisp breathable transients!)
  const ceilingTrim = off.createGain();
  ceilingTrim.gain.value = 0.76;

  if (kit) {
    // Rust master: the glue is a plajah-fx compressor (log-domain detector, real soft knee), and
    // the air and width the old drive and crush used to fake come back clean — an aural exciter
    // (oversampled, synthesises the top octave instead of boosting hiss) and M/S width above 140 Hz.
    let node: AudioNode = postPressing.connect(subPunch).connect(mudCarve).connect(presenceEq).connect(silkAir).connect(topCap);
    const stage = (type: string, params: Record<string, number>) => { const d = kit.device(type, params); node.connect(d.input); node = d.output; };
    if (kp('air')) stage('exciter', PULSE_AIR);
    if (kp('width')) stage('imager', { width: 120, monoBelow: 140 });
    if (kp('glue')) {
      stage('comp', {
        threshold: eng.glueThresholdDb, ratio: eng.glueRatio, attack: eng.glueAttackMs,
        // +0.8 dB: Chromium's compressor reduces a little less on dense bass-heavy mixes; this
        // keeps the A/B loudness-matched into the limiter.
        release: Math.min(0.18, spb * 0.30) * 1000, knee: 10, makeup: 0.8, character: 0,
      });
    } else node = node.connect(glue);
    node.connect(makeup).connect(limiter).connect(ceilingTrim).connect(off.destination);
  } else {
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
  }

  // ── 2. Mix Buses: Aggressive Club Drum Bus + Parallel Punch + SSL Synth Group + FX Arsenal ──
  // Modern EDM Mixing Law: Kick, Snare & Hats are the uncontested physical anchors of the mix!
  const drumBus = off.createGain();
  drumBus.gain.value = 1.24;
  const drumSnap = off.createBiquadFilter();
  drumSnap.type = 'peaking';
  drumSnap.frequency.value = 3400;
  drumSnap.Q.value = 0.85;
  drumSnap.gain.value = Math.max(1.2, Math.min(2.8, eng.drumTransientAtk * 5.8));
  const drumAir = off.createBiquadFilter();
  drumAir.type = 'highshelf';
  drumAir.frequency.value = 9200;
  drumAir.gain.value = 1.6; // crisp aggressive hat/snare wire sizzle!
  drumBus.connect(drumSnap).connect(drumAir);

  // Sub-safe Parallel Drum Crush Bus (> 95 Hz soft-clipped parallel slam -> explosive club punch!)
  const drumSum = off.createGain();
  // The Rust crush is 40 samples late: the dry drums wait for it.
  const rustCrush = shapeKit && mp('drumCrush') ? shapeKit.shaper('tape', 0.55) : null;
  (rustCrush ? shapeKit!.delay(drumAir) : drumAir).connect(drumSum);
  const drumCrushHp = off.createBiquadFilter();
  drumCrushHp.type = 'highpass'; drumCrushHp.frequency.value = 95; drumCrushHp.Q.value = 0.7;
  const drumCrushPre = off.createGain(); drumCrushPre.gain.value = 2.0;
  const drumCrushShaper = off.createWaveShaper();
  drumCrushShaper.curve = mp('drumCrush') ? satCurve('tape', 0.55) : pulseDriveCurve(0.60, 0.16);
  drumCrushShaper.oversample = osMode;
  const drumCrushWet = off.createGain(); drumCrushWet.gain.value = byp('drumCrush') ? 0 : 0.20;
  if (mp('drumCrush')) {
    // Crush the punch, not the cymbals: hats and snare wires through a parallel clipper are grit.
    const crushLp = off.createBiquadFilter(); crushLp.type = 'lowpass'; crushLp.frequency.value = 2500; crushLp.Q.value = 0.6;
    const crushPostLp = off.createBiquadFilter(); crushPostLp.type = 'lowpass'; crushPostLp.frequency.value = 6000; crushPostLp.Q.value = 0.6;
    if (rustCrush) {
      drumAir.connect(drumCrushHp).connect(crushLp).connect(drumCrushPre).connect(rustCrush.input);
      rustCrush.output.connect(crushPostLp).connect(drumCrushWet).connect(drumSum);
    } else {
      drumAir.connect(drumCrushHp).connect(crushLp).connect(drumCrushPre).connect(drumCrushShaper).connect(crushPostLp).connect(drumCrushWet).connect(drumSum);
    }
  } else {
    drumAir.connect(drumCrushHp).connect(drumCrushPre).connect(drumCrushShaper).connect(drumCrushWet).connect(drumSum);
  }

  let postDrumFx: AudioNode = drumSum;
  if (tier !== 'tv-fast') {
    if (kp('glue')) {
      const g = kit!.device('comp', { threshold: -10.5, ratio: 2.8, attack: 18, release: 80, knee: 6, makeup: 0, character: 0 });
      postDrumFx.connect(g.input);
      postDrumFx = g.output;
    } else {
      const drumGlue = off.createDynamicsCompressor();
      drumGlue.threshold.value = -10.5;
      drumGlue.ratio.value = 2.8;
      drumGlue.knee.value = 6;
      drumGlue.attack.value = 0.018; // preserves full kick/snare transient crack!
      drumGlue.release.value = 0.080;
      postDrumFx.connect(drumGlue);
      postDrumFx = drumGlue;
    }
    busFxUsed.push('gluecomp');
  }
  postDrumFx.connect(mixBus);

  const bassDuck = off.createGain();
  bassDuck.connect(mixBus);

  // Dedicated SSL Synth Group Bus + Slick Stutter-Fade Gate + Zero-Cycle SIMD Stereo Jet Flanger!
  const synthGroup = off.createGain();
  synthGroup.gain.value = 1.12;

  // Tempo-synced Stutter-Fade Gate & Stereo Bouncing Panner (transparent 1.0 / 0.0 during normal bars!)
  const stutterGate = off.createGain();
  stutterGate.gain.setValueAtTime(1.0, 0);
  const stutterPan = off.createStereoPanner();
  stutterPan.pan.setValueAtTime(0, 0);
  synthGroup.connect(stutterGate).connect(stutterPan);

  // Zero-Interpolation 4-Stage Stereo Allpass Jet Flanger-Phaser (ZERO time-varying DelayNodes ->
  // 70x faster than modulated DelayNodes in Blink Web Audio, rich metallic stereo jet sweep!)
  const phraseHasFlanger = track.fx.some((ev) => ev.kind === 'flangerSweep' && ev.beat + ev.len > b0 && ev.beat < b1);
  const flangDry = off.createGain();
  flangDry.gain.setValueAtTime(1.0, 0);
  const flangWet = off.createGain();
  flangWet.gain.setValueAtTime(0.0, 0);
  const flangSum = off.createGain();
  stutterPan.connect(flangDry).connect(flangSum);

  if (phraseHasFlanger) {
    const flangHp = off.createBiquadFilter();
    flangHp.type = 'highpass'; flangHp.frequency.value = 240;
    const flangLp = off.createBiquadFilter();
    flangLp.type = 'lowpass'; flangLp.frequency.value = 9800;

    // 4 cascaded stereo Allpass notch stages + fixed 3.6ms comb tap swept smoothly at control rate!
    const buildJetBranch = (panVal: number, phaseInvert: boolean, combSec: number) => {
      let node: AudioNode = flangHp;
      const baseFreqs = [360, 820, 1750, 3400];
      for (let stg = 0; stg < baseFreqs.length; stg++) {
        const ap = off.createBiquadFilter();
        ap.type = 'allpass';
        ap.Q.value = 2.8;
        const f0 = baseFreqs[stg];
        ap.frequency.setValueAtTime(phaseInvert ? f0 * 1.9 : f0 * 0.55, 0);
        // Smooth stereo sweeping jet notches across the slice (pure SIMD Biquad!)
        const stepBeats = 2.0;
        for (let b = b0 + stepBeats; b <= b1 + 2; b += stepBeats) {
          const tSec = Math.min(audioSec + TAIL_SEC - 0.02, at(b));
          const wave = Math.sin(((b - b0) / 8) * Math.PI * 2 + (phaseInvert ? Math.PI : 0));
          const targetHz = Math.max(180, Math.min(8200, f0 * Math.pow(2.2, wave)));
          ap.frequency.linearRampToValueAtTime(targetHz, tSec);
        }
        node.connect(ap);
        node = ap;
      }
      // Static-delay metallic comb tap (constant delayTime = fast ring-buffer memcpy, 0 interpolation cost!)
      const combD = off.createDelay(0.02);
      combD.delayTime.value = combSec;
      const combG = off.createGain();
      combG.gain.value = phaseInvert ? -0.62 : 0.62;
      const branchSum = off.createGain();
      node.connect(branchSum);
      node.connect(combD).connect(combG).connect(branchSum);
      const p = off.createStereoPanner();
      p.pan.value = panVal;
      branchSum.connect(p).connect(flangLp);
    };
    buildJetBranch(-0.92, false, 0.0034);
    buildJetBranch(0.92, true, 0.0046);
    flangLp.connect(flangWet).connect(flangSum);
  }

  const synthGlue = off.createDynamicsCompressor();
  synthGlue.threshold.value = -18;
  synthGlue.ratio.value = 1.8;
  synthGlue.knee.value = 8;
  synthGlue.attack.value = 0.030;
  synthGlue.release.value = 0.11;
  if (kp('glue')) {
    const g = kit!.device('comp', { threshold: -18, ratio: 1.8, attack: 30, release: 110, knee: 8, makeup: 0, character: 0 });
    flangSum.connect(g.input);
    g.output.connect(mixBus);
  } else {
    flangSum.connect(synthGlue).connect(mixBus);
  }

  const synthDuck = off.createGain(); // heavier club pump (chords, pads, reverb, chorus)
  synthDuck.connect(synthGroup);
  const leadDuck = off.createGain();  // balanced presence (leads & Listener-Unique soloists!)
  leadDuck.connect(synthGroup);

  // ── 3. Automated Morphing Studio Aux Sends: SIMD Stereo Chorus + Velvet Hall + Ping-Pong Dub Delay ──
  // Zero-Interpolation Dimension-D / Juno Stereo Chorus (constant ring-buffer L/R micro-delays +
  // anti-phase sweeping Allpass shimmer -> lush panoramic 3D width in ~15 ms!)
  const chorusIn = off.createGain();
  const chorusHp = off.createBiquadFilter();
  chorusHp.type = 'highpass'; chorusHp.frequency.value = 220;
  const chorusLp = off.createBiquadFilter();
  chorusLp.type = 'lowpass'; chorusLp.frequency.value = 10800;
  const chDL = off.createDelay(0.04); chDL.delayTime.value = 0.015;
  const chDR = off.createDelay(0.04); chDR.delayTime.value = 0.023;
  const chApL = off.createBiquadFilter(); chApL.type = 'allpass'; chApL.Q.value = 1.2; chApL.frequency.setValueAtTime(900, 0);
  const chApR = off.createBiquadFilter(); chApR.type = 'allpass'; chApR.Q.value = 1.2; chApR.frequency.setValueAtTime(2200, 0);
  for (let b = b0 + 2; b <= b1 + 2; b += 2) {
    const tSec = Math.min(audioSec + TAIL_SEC - 0.02, at(b));
    const w = Math.sin(((b - b0) / 8) * Math.PI * 2);
    chApL.frequency.linearRampToValueAtTime(1450 + w * 750, tSec);
    chApR.frequency.linearRampToValueAtTime(1450 - w * 750, tSec);
  }
  const chPanL = off.createStereoPanner(); chPanL.pan.value = -0.94;
  const chPanR = off.createStereoPanner(); chPanR.pan.value = 0.94;
  const chorusOut = off.createGain();
  chorusOut.gain.value = 0.44;
  chorusIn.connect(chorusHp).connect(chorusLp);
  chorusLp.connect(chDL).connect(chApL).connect(chPanL).connect(chorusOut);
  chorusLp.connect(chDR).connect(chApR).connect(chPanR).connect(chorusOut);
  chorusOut.connect(synthDuck);
  busFxUsed.push('chorus');

  const verb = off.createConvolver();
  verb.normalize = true;
  verb.buffer = stereoHallIR(off, tier === 'tv-fast');
  const verbIn = off.createGain();
  const verbHp = off.createBiquadFilter();
  verbHp.type = 'highpass';
  verbHp.frequency.value = 240; // Zero reverb mud in the low end!
  const verbLp = off.createBiquadFilter();
  verbLp.type = 'lowpass';
  verbLp.frequency.value = eng.reverbDampHz; // Dark velvet Lexicon studio silk!
  verbLp.Q.value = 0.55;
  const verbOut = off.createGain();
  verbOut.gain.setValueAtTime(eng.reverbLevel, 0);
  // Morph reverb intensity organically across the track (tight dry drops -> lush blooming builds/breaks!)
  for (let b = b0; b <= b1; b += 1.0) {
    const vNorm = autoValueAt(track, 'master', 'verbSend', b, 0.55);
    verbOut.gain.linearRampToValueAtTime(eng.reverbLevel * (0.45 + vNorm * 1.15), at(b));
  }
  verbIn.connect(verbHp).connect(verbLp).connect(verb).connect(verbOut).connect(synthDuck);

  // Glossy Wide Tempo-Synced Stereo Ping-Pong Dub Delay (dotted-8th L / 8th R, +/-0.94 panorama!)
  const dl = off.createDelay(2.0);
  const dr = off.createDelay(2.0);
  dl.delayTime.value = Math.min(1.5, spb * 0.75);
  dr.delayTime.value = Math.min(1.5, spb * 0.50);
  const delayIn = off.createGain();
  const delayFb = off.createGain();
  delayFb.gain.setValueAtTime(0.38, 0);
  const delayHp = off.createBiquadFilter();
  delayHp.type = 'highpass'; delayHp.frequency.value = 380;
  const delayLp = off.createBiquadFilter();
  delayLp.type = 'lowpass'; delayLp.frequency.value = 6800;
  const panL = off.createStereoPanner(); panL.pan.value = -0.94;
  const panR = off.createStereoPanner(); panR.pan.value = 0.94;
  const delayOut = off.createGain();
  delayOut.gain.setValueAtTime(eng.delayLevel * 1.18, 0);
  for (let b = b0; b <= b1; b += 1.0) {
    const dNorm = autoValueAt(track, 'master', 'delaySend', b, 0.45);
    delayOut.gain.linearRampToValueAtTime(eng.delayLevel * (0.50 + dNorm * 1.38), at(b));
  }
  delayIn.connect(delayHp).connect(delayLp);
  delayLp.connect(dl); dl.connect(panL).connect(delayOut);
  dl.connect(dr); dr.connect(panR).connect(delayOut);
  dr.connect(delayFb).connect(delayHp);
  delayOut.connect(leadDuck);
  delayOut.connect(verbIn);

  // Automated DJ Delay-Throw Grab Gate (opens on Bar-4/8/Pre-drop throws!) + Dedicated Stutter-Throw Send
  const throwIn = off.createGain();
  throwIn.gain.setValueAtTime(0.0, 0);
  throwIn.connect(delayIn);
  send(leadDuck, throwIn, 0.95);
  send(synthDuck, throwIn, 0.52);

  const stutterSend = off.createGain();
  stutterSend.gain.setValueAtTime(0.0, 0);
  stutterPan.connect(stutterSend).connect(delayIn);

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
  const engineLaneSeats: PulseSeatId[] = [];
  let engineNote =
    tier === 'studio'
      ? 'Plajah Rust/WASM Studio DSP + Plajah FX Rack + MEKA + The Pressing'
      : tier === 'tv-hybrid'
        ? 'Plajah Dual-WASM Hybrid + Plajah FX Rack + MEKA + Hi-Fi Console'
        : 'Smart TV Native C++ + MEKA + Hi-Fi Console';

  // Consistent engine assignment across the entire track (NEVER flips mid-song!):
  //   • 'studio'    -> ALL seats (including pad, keys, orchestra, TONOS, MODULAR) on real Chora WASM
  //   • 'tv-hybrid' -> ALL seats (including lush AURA/VELA/ARCO/MODULAR/ONDA pads!) on real Chora WASM
  //                    when parallel Web Workers are available (`stemWorkersAvailable()`), falling back
  //                    to native pad ONLY on single-threaded environments without workers!
  //   • 'tv-fast'   -> pure C++ Web Audio native engine for Smart TVs / mobile WebViews
  const viaWorkersAvail = opts.stemEngine !== 'worklet' && stemWorkersAvailable();
  const shouldUseWasm = (seatId: PulseSeatId): boolean => {
    if (tierSpec.wasmSeats === 'none') return false;
    // Live Hybrid (lightPad) plays the pad on the native engine: an AURA/ARCO/ONDA pad stem takes
    // 7-12 s per 8 s phrase on its own (measured 2026-12-19), so Hybrid ran 1.2-2.6x real time and
    // 8.3 played in stops and starts. Studio and offline prints keep the full WASM pad.
    if (tier === 'tv-hybrid') return viaWorkersAvail ? !(opts.lightPad && seatId === 'pad') : seatId !== 'pad';
    if (tierSpec.wasmSeats === 'hero') return seatId === 'bass' || seatId === 'lead' || seatId === 'unique';
    return true;
  };

  /** Wire studio per-seat HP cleanup, Sub-Safe Bass Drive, Frequency-Lane Carving & sends. */
  /** Lead activity per UNMASK_BLOCK_SEC block (0..1), from the rendered lead stem (full depth). */
  let leadEnv: Float32Array | null = null;
  const createSeatInputBus = (seatId: PulseSeatId, recipe: SeatRecipe, gainOverride?: number, engineSwept = false): AudioNode => {
    const seatIn = off.createGain();
    const seatGain = off.createGain();
    const nativeScale =
      seatId === 'bass' ? 0.78
        : seatId === 'unique' ? 0.86
          : seatId === 'lead' ? 0.82
            : seatId === 'keys' ? 0.80
              : seatId === 'guest' ? 0.78
                : seatId === 'harmony' ? 0.72
                  : 0.56;
    seatGain.gain.value = gainOverride ?? (recipe.level * nativeScale);
    const seatPan = off.createStereoPanner();
    const defaultPan =
      seatId === 'bass' ? 0
        : seatId === 'harmony' ? -0.14
          : seatId === 'lead' ? 0.08
            : seatId === 'unique' ? 0.06
              : 0;
    seatPan.pan.value = seatId === 'bass' ? 0 : (recipe.pan ?? defaultPan);

    let chain: AudioNode = seatIn;
    if (seatId === 'bass' && mp('bass')) {
      chain = wireBassChain(off, seatIn, track.style.id, osMode, !byp('bassDrive'), shapeKit);
    } else if (seatId === 'bass') {
      const subHp = off.createBiquadFilter();
      subHp.type = 'highpass';
      subHp.frequency.value = 28;
      subHp.Q.value = 0.7;
      chain.connect(subHp);

      // Effective Sub-Safe Bass Distortion: dead-clean mono sub (< 135 Hz) untouched, while
      // mid harmonics (135–3400 Hz) get focused parallel analog crunch so bass punches on every speaker!
      const bassOut = off.createGain();
      const subCleanLp = off.createBiquadFilter();
      subCleanLp.type = 'lowpass'; subCleanLp.frequency.value = 135; subCleanLp.Q.value = 0.7;
      const midCleanHp = off.createBiquadFilter();
      midCleanHp.type = 'highpass'; midCleanHp.frequency.value = 135; midCleanHp.Q.value = 0.7;
      const midDrivePre = off.createGain();
      midDrivePre.gain.value = 1.65;
      const midShaper = off.createWaveShaper();
      midShaper.curve = pulseDriveCurve(0.42, 0.18);
      midShaper.oversample = osMode;
      const midPostLp = off.createBiquadFilter();
      midPostLp.type = 'lowpass'; midPostLp.frequency.value = 3400; midPostLp.Q.value = 0.7;
      const midWet = off.createGain();
      midWet.gain.value = byp('bassDrive') ? 0 : 0.26;
      const midDry = off.createGain();
      midDry.gain.value = 0.88;

      subHp.connect(subCleanLp).connect(bassOut);
      subHp.connect(midCleanHp);
      midCleanHp.connect(midDry).connect(bassOut);
      midCleanHp.connect(midDrivePre).connect(midShaper).connect(midPostLp).connect(midWet).connect(bassOut);
      chain = bassOut;
    } else {
      const lowerTag = `${recipe.preset} ${recipe.credit}`.toLowerCase();
      const isLowAcousticSolo =
        recipe.engine === 'gravis' ||
        recipe.engine === 'upright' ||
        recipe.engine === 'bajo' ||
        (recipe.engine === 'klasma' && /reese|growl|sub|bass/.test(lowerTag)) ||
        /cello|bari|baritone|trombone|tuba|braam|contrabass|upright|bass-clarinet|bassoon|french-horn|solo-horn/.test(lowerTag);
      const isWarmAcoustic =
        recipe.engine === 'arco' ||
        recipe.engine === 'cornu' ||
        recipe.engine === 'aulos' ||
        recipe.engine === 'tonos' ||
        recipe.engine === 'clavis' ||
        recipe.engine === 'elektra' ||
        recipe.engine === 'fulgur' ||
        recipe.engine === 'lyra';
      const mudHp = off.createBiquadFilter();
      mudHp.type = 'highpass';
      // Preserve real chest fundamental on cellos, upright bass solos, baritone saxes, trombones & horns!
      mudHp.frequency.value = isLowAcousticSolo
        ? 58
        : isWarmAcoustic && (seatId === 'unique' || seatId === 'keys' || seatId === 'guest' || seatId === 'lead')
          ? 105
          : seatId === 'pad'
            ? 210
            : seatId === 'lead' || seatId === 'unique'
              ? 185
              : 155;
      mudHp.Q.value = 0.7;
      chain.connect(mudHp);
      chain = mudHp;

      // Studio Mix-Engineer Lane Carving + Automated Analog Lowpass Filter Breathing!
      // Instead of static raw wide-open 14 kHz MIDI oscillators (which sound cartoonish/arcade-like),
      // every harmony, lead & pad stem breathes organically through a genre-calibrated analog filter
      // driven cleanly by `track.automation` (`cutoff`, ramped 1x/beat = pure C++ SIMD, <1 ms)!
      const stId = track.style.id;
      const isWarmDeep =
        stId === 'deep-house' ||
        stId === 'organic-house' ||
        stId === 'afro-house' ||
        stId === 'tokyo-deep' ||
        stId === 'sa-3step' ||
        stId === 'amapiano' ||
        stId === 'uk-garage' ||
        stId === 'liquid-dnb';
      const isFrenchFilter = stId === 'french-house';
      const isAcidRes = stId === 'chicago-acid' || stId === 'peak-techno' || stId === 'tech-house' || stId === 'brazilian-bass';

      if (seatId === 'harmony' || seatId === 'pad') {
        const pocketCut = off.createBiquadFilter();
        pocketCut.type = 'peaking';
        pocketCut.frequency.value = 290;
        pocketCut.Q.value = 1.1;
        pocketCut.gain.value = seatId === 'pad' ? -2.8 : -2.2;
        const snarePocket = off.createBiquadFilter();
        snarePocket.type = 'peaking';
        snarePocket.frequency.value = 2600;
        snarePocket.Q.value = 0.9;
        snarePocket.gain.value = seatId === 'pad' ? -1.4 : -1.1;

        const dynLp = off.createBiquadFilter();
        dynLp.type = 'lowpass';
        dynLp.Q.value = isFrenchFilter ? 2.1 : isAcidRes ? 1.8 : 0.72;
        const minHz = isFrenchFilter ? 380 : isWarmDeep ? 560 : 720;
        const maxHz =
          seatId === 'pad'
            ? (isWarmDeep ? 4800 : 7400)
            : isWarmDeep
              ? 6600
              : isFrenchFilter
                ? 6800
                : isAcidRes
                  ? 7200
                  : 10200;
        const mapCut = (v: number) => minHz * Math.pow(maxHz / minHz, Math.max(0, Math.min(1, v)));
        // When the engine's own filter rides the lane, this stays a fixed tone ceiling.
        const laneAt = (b: number) => (engineSwept ? 0.86 : autoValueAt(track, seatId, 'cutoff', b, 0.72));
        dynLp.frequency.setValueAtTime(mapCut(laneAt(b0)), 0);
        for (let b = b0 + 1; b <= b1 && !engineSwept; b += 1.0) {
          dynLp.frequency.linearRampToValueAtTime(
            mapCut(laneAt(b)),
            at(b),
          );
        }
        chain.connect(pocketCut).connect(snarePocket).connect(dynLp);
        chain = dynLp;
      } else {
        // Lead & Unique Solo: warm natural vocal presence (NEVER harsh 3 kHz karaoke buzz!) + smooth filter arc
        const dynLp = off.createBiquadFilter();
        dynLp.type = 'lowpass';
        dynLp.Q.value = seatId === 'unique' ? 0.65 : isAcidRes ? 2.4 : isFrenchFilter ? 1.9 : 0.78;
        const minHz = seatId === 'unique' ? 2200 : isFrenchFilter ? 480 : isWarmDeep ? 820 : 1100;
        const maxHz =
          seatId === 'unique'
            ? 12800
            : isWarmDeep
              ? 8200
              : isFrenchFilter
                ? 8400
                : 11200;
        const mapCut = (v: number) => minHz * Math.pow(maxHz / minHz, Math.max(0, Math.min(1, v)));
        const laneAt = (b: number) => (engineSwept ? 0.88 : autoValueAt(track, seatId, 'cutoff', b, 0.78));
        dynLp.frequency.setValueAtTime(mapCut(laneAt(b0)), 0);
        for (let b = b0 + 1; b <= b1 && !engineSwept; b += 1.0) {
          dynLp.frequency.linearRampToValueAtTime(
            mapCut(laneAt(b)),
            at(b),
          );
        }
        chain.connect(dynLp);
        chain = dynLp;
      }

      // Studio Acoustic Microphone & Realism Sculpting (pure SIMD biquads, <1 ms):
      // Gives every acoustic engine authentic studio-recording chest warmth, singing upper-mid
      // projection, and velvety air — curing dull muffled raw physical-model outputs!
      const isSaxSeat =
        (recipe.engine === 'lyra' || recipe.engine === 'aulos') &&
        /sax|tenor|alto-smooth|alto-bebop|lyra-alto|bari|soprano/.test(lowerTag);
      const isBrassSeat =
        (recipe.engine === 'cornu' || (recipe.engine === 'lyra' && /trumpet|flugel|cornet|harmon|trombone|horn|brass|tuba|braam/.test(lowerTag))) &&
        !/english-horn/.test(lowerTag);
      const isBowedSeat =
        recipe.engine === 'arco' ||
        (recipe.engine === 'lyra' && /violin|viola|cello|quartet|string|cremona|guarneri|contrabass/.test(lowerTag)) ||
        (recipe.engine === 'tonos' && /erhu|sarangi|esraj|dilruba|kamancheh|rebab|haegeum|morin/.test(lowerTag));
      const isWoodwindSeat =
        (recipe.engine === 'aulos' || recipe.engine === 'lyra') &&
        !isSaxSeat &&
        /flute|piccolo|traverso|whistle|clarinet|oboe|english-horn|cor-anglais|bassoon/.test(lowerTag);
      const isWorldPluckSeat = recipe.engine === 'tonos' && !isBowedSeat;
      const isPianoOrEpSeat = recipe.engine === 'clavis' || recipe.engine === 'elektra';
      const isUprightSeat = (recipe.engine === 'gravis' || recipe.engine === 'lyra') && /upright/.test(lowerTag);

      if (isSaxSeat) {
        const saxBody = off.createBiquadFilter();
        saxBody.type = 'peaking'; saxBody.frequency.value = 460; saxBody.Q.value = 0.85; saxBody.gain.value = 1.6;
        const saxReedSmooth = off.createBiquadFilter();
        saxReedSmooth.type = 'peaking'; saxReedSmooth.frequency.value = 2400; saxReedSmooth.Q.value = 1.2; saxReedSmooth.gain.value = recipe.engine === 'aulos' ? 1.2 : -1.1;
        const saxAir = off.createBiquadFilter();
        saxAir.type = 'highshelf'; saxAir.frequency.value = 6800; saxAir.gain.value = 1.4;
        chain.connect(saxBody).connect(saxReedSmooth).connect(saxAir);
        chain = saxAir;
      } else if (isBrassSeat) {
        // Apex-calibrated flared-bell brass contour: golden chest warmth + blazing 2.75 kHz brass projection + bell air!
        const isSectionPunch = /stabs|braam|big-band|trap|epic|full-brass|fanfare|riser/.test(lowerTag);
        const brBody = off.createBiquadFilter();
        brBody.type = 'peaking'; brBody.frequency.value = 420; brBody.Q.value = 0.85; brBody.gain.value = isSectionPunch ? 1.6 : 1.2;
        const brRing = off.createBiquadFilter();
        brRing.type = 'peaking'; brRing.frequency.value = isSectionPunch ? 2800 : 2650; brRing.Q.value = 0.85; brRing.gain.value = isSectionPunch ? 3.2 : 2.6;
        const brAir = off.createBiquadFilter();
        brAir.type = 'highshelf'; brAir.frequency.value = 7600; brAir.gain.value = isSectionPunch ? 2.0 : 1.6;
        chain.connect(brBody).connect(brRing).connect(brAir);
        chain = brAir;
      } else if (isBowedSeat) {
        // Apex-calibrated Cremonese spruce chest + singing 2.5 kHz Bridge-Hill silk + studio condenser rosin air!
        const isCello = /cello|contrabass/.test(lowerTag);
        const stBody = off.createBiquadFilter();
        stBody.type = 'peaking'; stBody.frequency.value = isCello ? 240 : 420; stBody.Q.value = 0.85; stBody.gain.value = 1.6;
        const stBridge = off.createBiquadFilter();
        stBridge.type = 'peaking'; stBridge.frequency.value = isCello ? 1900 : 2550; stBridge.Q.value = 0.9; stBridge.gain.value = recipe.engine === 'arco' ? 2.6 : 1.4;
        const stRosin = off.createBiquadFilter();
        stRosin.type = 'highshelf'; stRosin.frequency.value = 8000; stRosin.gain.value = 2.0;
        chain.connect(stBody).connect(stBridge).connect(stRosin);
        chain = stRosin;
      } else if (isUprightSeat) {
        // Woody acoustic upright double bass: warm spruce body (220 Hz) + clean finger-pluck knock (1.8 kHz) - boxiness!
        const upChest = off.createBiquadFilter();
        upChest.type = 'peaking'; upChest.frequency.value = 220; upChest.Q.value = 0.85; upChest.gain.value = 2.2;
        const upBox = off.createBiquadFilter();
        upBox.type = 'peaking'; upBox.frequency.value = 480; upBox.Q.value = 1.2; upBox.gain.value = -1.8;
        const upPluck = off.createBiquadFilter();
        upPluck.type = 'peaking'; upPluck.frequency.value = 1850; upPluck.Q.value = 0.95; upPluck.gain.value = 2.0;
        chain.connect(upChest).connect(upBox).connect(upPluck);
        chain = upPluck;
      } else if (isWoodwindSeat) {
        const wwBody = off.createBiquadFilter();
        wwBody.type = 'peaking'; wwBody.frequency.value = 520; wwBody.Q.value = 0.9; wwBody.gain.value = 1.2;
        const wwBreath = off.createBiquadFilter();
        wwBreath.type = 'highshelf'; wwBreath.frequency.value = 5400; wwBreath.gain.value = 2.2;
        chain.connect(wwBody).connect(wwBreath);
        chain = wwBreath;
      } else if (isWorldPluckSeat) {
        // Warm wooden bowl/calabash chest + smooth bridge sting + sweet acoustic sparkle
        const wpBody = off.createBiquadFilter();
        wpBody.type = 'peaking'; wpBody.frequency.value = 310; wpBody.Q.value = 0.85; wpBody.gain.value = 2.2;
        const wpTame = off.createBiquadFilter();
        wpTame.type = 'peaking'; wpTame.frequency.value = 3600; wpTame.Q.value = 1.3; wpTame.gain.value = -1.2;
        const wpAir = off.createBiquadFilter();
        wpAir.type = 'highshelf'; wpAir.frequency.value = 8800; wpAir.gain.value = 1.2;
        chain.connect(wpBody).connect(wpTame).connect(wpAir);
        chain = wpAir;
      } else if (isPianoOrEpSeat) {
        const pkWarm = off.createBiquadFilter();
        pkWarm.type = 'peaking'; pkWarm.frequency.value = 230; pkWarm.Q.value = 0.85; pkWarm.gain.value = 1.1;
        const pkCrisp = off.createBiquadFilter();
        pkCrisp.type = 'peaking'; pkCrisp.frequency.value = 3100; pkCrisp.Q.value = 0.9; pkCrisp.gain.value = 1.4;
        chain.connect(pkWarm).connect(pkCrisp);
        chain = pkCrisp;
      }
    }

    // Mount curated seat FX Rack (only rhythmic/clean FX — skip redundant saturator on harmony/pad!)
    if (recipe.fx?.length) {
      const seatFx =
        seatId === 'harmony' || seatId === 'pad'
          ? recipe.fx.filter((f) => f.type !== 'saturator' && f.type !== 'tape')
          : recipe.fx;
      if (seatFx.length) {
        chain = mountFxRack(`seat-${seatId}`, chain, seatFx, true);
      }
    }

    const targetBus =
      seatId === 'bass'
        ? bassDuck
        : seatId === 'lead' || seatId === 'unique'
          ? leadDuck
          : synthDuck;

    // Unmasking (full depth): harmony and pad dip in the lead's band while the lead plays, the way
    // a mix engineer side-chains a dynamic EQ (Trackspacer / Neutron) — the hook stays in front
    // without turning it up.
    if (mp('unmask') && leadEnv && (seatId === 'harmony' || seatId === 'pad')) {
      const dip = off.createBiquadFilter();
      dip.type = 'peaking';
      dip.frequency.value = seatId === 'pad' ? 1900 : 2300;
      dip.Q.value = 0.8;
      const depthDb = seatId === 'pad' ? -5 : -4;
      dip.gain.setValueAtTime(0, 0);
      for (let i = 0; i < leadEnv.length; i++) {
        dip.gain.linearRampToValueAtTime(depthDb * leadEnv[i], (i + 1) * UNMASK_BLOCK_SEC);
      }
      chain.connect(dip);
      chain = dip;
    }

    chain.connect(seatGain).connect(seatPan).connect(targetBus);
    if (mp('space') && (seatId === 'lead' || seatId === 'unique') && (recipe.verbSend ?? 0) > 0.001) {
      // Depth: a 35 ms pre-delay keeps the lead's dry attack in front of its own reverb.
      const pre = off.createDelay(0.1); pre.delayTime.value = 0.035;
      seatPan.connect(pre);
      send(pre, verbIn, recipe.verbSend ?? 0);
    } else {
      send(seatPan, verbIn, recipe.verbSend ?? 0);
    }
    send(seatPan, delayIn, recipe.delaySend ?? 0);
    // Feed lush Juno/Serum stereo chorus on non-bass synth layers for wide 3D studio shimmer!
    // Keep pure acoustic solo horns/strings/winds focused in studio room reverb (never cheesy chorus-smeared!),
    // while giving synth/choir/keys/pad unique & harmony seats rich panoramic stereo dimension!
    if (seatId !== 'bass') {
      const isPureAcousticSolo =
        recipe.engine === 'aulos' ||
        recipe.engine === 'cornu' ||
        recipe.engine === 'arco' ||
        recipe.engine === 'tonos' ||
        (recipe.engine === 'lyra' && !/tine|rhodes|dyno|suitcase|chorus|shoegaze/.test(`${recipe.preset} ${recipe.credit}`.toLowerCase()));
      const chSend = mp('space')
        ? (seatId === 'pad' ? 0.44 : seatId === 'harmony' ? (isPureAcousticSolo ? 0.10 : 0.28) : seatId === 'unique' ? (isPureAcousticSolo ? 0.05 : 0.24) : seatId === 'keys' ? 0.14 : isPureAcousticSolo ? 0 : 0.12)
        : (seatId === 'pad' ? 0.42 : seatId === 'harmony' ? 0.34 : seatId === 'unique' ? 0.28 : 0.22);
      send(seatPan, chorusIn, chSend);
    }
    return seatIn;
  };

  const wasmSeats = usedSeats.filter((s) => shouldUseWasm(s));
  const nativeSeats = usedSeats.filter((s) => !shouldUseWasm(s));

  // Schedule Native C++ EDM seats (instant — used on TV Native / Smart TV tier!)
  for (const seatId of nativeSeats) {
    const recipe = track.seats[seatId].fallback ?? track.seats[seatId];
    const seatNotes = phraseNotes.filter((n) => n.seat === seatId);
    const seatIn = createSeatInputBus(seatId, recipe);
    scheduleNativeTvSeat({ ctx: off, dest: seatIn, track, seatId, recipe, notes: seatNotes, b0, b1, spb });
    enginesUsed.push(`${recipe.engine.toUpperCase()}·TV`);
  }

  // ── 4b. Pre-warm Unique Pro Club Drum One-Shots in Clean Batches of 4 ──────
  // Render base `semis: 0` buffers once per drum & velocity layer, then pitch-shift rolls/toms/hats
  // via `BufferSourceNode.playbackRate` at 0 ms cost (cuts drum warmup contexts by 70%+!).
  const kitVariant = ((track.seed >>> 4) % 6 + 6) % 6;
  // The song's own kit (composer/songIdentity.ts borrows hats/snare/clap from the genre's neighbours).
  const kitSpec = track.kitSpec ?? track.style.kit;
  const snareCharacter = mp('snares') ? snareCharacterFor(kitSpec.snare, track.seed) : undefined;
  const phraseHits = track.hits.filter((h) => h.beat >= b0 && h.beat < b1);
  const drumT0 = performance.now();
  const uniqueDrumSpecs = new Map<string, Parameters<typeof renderClubDrumOneShot>[0]>();
  for (const h of phraseHits) {
    const tv = h.vel >= 0.65 ? 1.0 : 0.58;
    const uk = `${h.drum}|${tv}`;
    if (!uniqueDrumSpecs.has(uk)) {
      uniqueDrumSpecs.set(uk, {
        drum: h.drum,
        kickHz: track.kickHz,
        kickArchetype: kitSpec.kick,
        snareArchetype: kitSpec.snare,
        clapArchetype: kitSpec.clap,
        hatStyle: kitSpec.hatStyle,
        percStyle: kitSpec.percStyle,
        vel: h.vel,
        semis: 0,
        kitVariant,
        snareCharacter,
      });
    }
  }
  const uniqueList = [...uniqueDrumSpecs.values()];
  for (let i = 0; i < uniqueList.length; i += 4) {
    await Promise.all(uniqueList.slice(i, i + 4).map((sp) => renderClubDrumOneShot(sp)));
  }
  const renderedShots = await Promise.all(
    phraseHits.map((h) =>
      renderClubDrumOneShot({
        drum: h.drum,
        kickHz: track.kickHz,
        kickArchetype: kitSpec.kick,
        snareArchetype: kitSpec.snare,
        clapArchetype: kitSpec.clap,
        hatStyle: kitSpec.hatStyle,
        percStyle: kitSpec.percStyle,
        vel: h.vel,
        semis: 0,
        kitVariant,
        snareCharacter,
      }),
    ),
  );
  // Phase 3: pitched / colour voices through the key-tuned MEKA kit (mekaShots.ts).
  const useMeka = part('meka') && tier !== 'tv-fast';
  const mekaShots: Array<AudioBuffer | null> = await Promise.all(
    phraseHits.map((h) => (useMeka && MEKA_VOICES.has(h.drum)
      ? renderMekaOneShot(track.kit[h.drum].patch, h.vel, SR).catch(() => null)
      : Promise.resolve(null))),
  );
  const mekaGain = mekaShots.map((b, i) => (b ? matchPeakGain(b, renderedShots[i]) : 1));
  if (mekaShots.some(Boolean)) enginesUsed.push('MEKA');
  const drumWarmupMs = performance.now() - drumT0;

  // ── Parallel Multi-Core Rust/WASM Stem Renderer ────────────────────────────
  // Pre-compile the shared WASM module ONCE, then render each active Rust/WASM seat in its own
  // dedicated OfflineAudioContext concurrently across OS CPU cores (`Promise.all`)!
  // Phase 3: the arrangement's cutoff lane rides each engine's own filter (instrumentLanes.ts).
  const totalFrames = Math.ceil((audioSec + TAIL_SEC) * SR);
  const activeMixFrames = Math.round(audioSec * SR);
  if (wasmSeats.length) {
    await getModule();
    // Stems render in Web Workers (stemWorker.ts), one core each. Chrome runs every offline
    // context's worklets on one thread, so the old Promise.all queued every stem behind the slowest.
    const viaWorkers = opts.stemEngine !== 'worklet' && stemWorkersAvailable();
    const renderSeat = async (seatId: PulseSeatId, inWorker: boolean) => {
        const stemT0 = performance.now();
        const recipe = track.seats[seatId];
        const seatNotes = phraseNotes.filter((n) => n.seat === seatId);
        let inst: Instrument | null = null;
        try {
          const onError = (msg: string) => console.warn(`[pulse] ${seatId}/${recipe.engine}:`, msg);
          const stemOff = inWorker ? null : new OfflineAudioContext(2, totalFrames, SR);
          const rec = inWorker ? Instrument.createRecorder(SR, { onError }) : null;
          inst = rec ? rec.inst : await Instrument.create(stemOff!, { onError });
          await inst.whenReady();
          configureInstrumentSeat(inst, recipe, track.style.id, seatId, track.bpm);
          if (opts.seatParams?.[seatId]?.length) inst.setParams(opts.seatParams[seatId]!);
          // Live play: the ONDA pad with at most LIVE_PAD_UNISON unison copies, its detune widened a
          // little to keep the spread. The pad is most of Studio's render cost (8 copies × 10–15
          // overlapping voices); saved songs render with the full patch.
          if (opts.lightPad && seatId === 'pad' && recipe.engine === 'onda') {
            const pp = findOndaPreset(recipe.preset)?.params ?? {};
            const uni = pp[ONDA_P.UNISON_COUNT] ?? 0;
            const liveUni = (LIVE_PAD_UNISON - 1) / 15;
            if (uni > liveUni) {
              const det = pp[ONDA_P.UNISON_DETUNE] ?? 0.2;
              inst.setParams([[ONDA_P.UNISON_COUNT, liveUni], [ONDA_P.UNISON_DETUNE, Math.min(1, det * 1.25)]]);
            }
          }
          if (stemOff) inst.output.connect(stemOff.destination);
          const engineSwept = part('lanes') && scheduleInstrumentLanes({
            inst, track, seatId, recipe, b0, b1, frameAt: (b) => Math.round(at(b) * SR),
          });

          // Phase 3: lock BAJO's wobble to the notes. The renderer runs the wobble in free-rate mode
          // (the rate is per note); left alone its phase drifts against the beat. Track the phase the
          // engine will have reached at each wobble note and offset it so the cycle restarts on the note.
          const isWobbleBass = part('wobble') && recipe.engine === 'bajo' && track.style.bassPattern === 'wobble-dubstep';
          const wob = { phase: 0, hz: 0.05 * Math.pow(800, 0.35), frame: 0 };
          if (isWobbleBass) inst.paramsAt(0, [[BAJO_W.FREE, 1], [BAJO_W.RATE, 0.35], [BAJO_W.PHASE, 0]]);

          // Full 3-axis MPE / MIDI 2.0 per-note expression across ALL active seats!
          const motion = part('motion') ? planSeatMotion(track.notes, seatId, recipe, track.style.id, track.bpm, track.seed) : null;
          const hasBassBend = seatId === 'bass' && seatNotes.some((n) => n.pitchBend !== undefined && !n.croak);
          if (hasBassBend) {
            // Elastic rubber-band portamento bend range (±12 semitones) for sliding sub melodies!
            inst.setParams([[3, 12 / 24]]);
          } else if (motion?.size) {
            inst.setParams([[3, EXPRESSION_BEND_SEMIS / 24]]);
            if (recipe.engine === 'lyra') inst.setParams([[LY.VIB_DEPTH, 0]]);
          }
          // Sparse, musical MPE / MIDI 2.0 scheduling:
          // `instrumentProcessor.worklet.js` sorts `exprQ` on every 128-frame quantum, so blasting
          // 12ms ticks on 60-note polyphonic chords creates 4,000+ events and stalls real-time playback.
          // Instead:
          //   • Polyphonic chord/pad beds (`harmony`, `pad`, `keys`): 3-point musical contour
          //     (onset -> swell peak -> taper) on sustained notes (>= 0.36s), single onset expression
          //     on shorter hits — 98% fewer queue events with full per-voice MPE timbre & pressure!
          //   • Expressive solo/melodic/sliding seats (`lead`, `unique`, `guest`, `bass`): 36ms
          //     smooth vibrato/scoop/glide contour on moving pitch lines, 3-point contour otherwise.
          const isPolyBed = seatId === 'harmony' || seatId === 'pad' || seatId === 'keys';
          const MOTION_STEP = Math.round(0.036 * SR);
          for (const n of seatNotes) {
            const onFrame = Math.round(at(n.beat) * SR);
            // Overlap legato slides slightly (+24 ms) so analog/FM portamento pitch glides smoothly!
            const slideOverlap = n.slide ? Math.round(0.024 * SR) : 0;
            const durFrames = Math.max(Math.round(0.03 * SR), Math.round(n.len * spb * SR) + slideOverlap);
            const durSec = durFrames / SR;
            const perNoteParams: Array<[number, number]> = [];
            if (recipe.engine === 'bajo') {
              if (n.wobbleRate !== undefined) {
                const wobHz = Math.max(0.5, Math.min(24, 1 / (spb * n.wobbleRate)));
                const rateNorm = Math.max(0.05, Math.min(0.96, Math.log(wobHz / 0.05) / Math.log(800)));
                perNoteParams.push(
                  [BAJO_W.ENABLE, 1],
                  [BAJO_W.FREE, 1],
                  [BAJO_W.RATE, rateNorm],
                  [BAJO_W.DEPTH1, n.accent ? 0.90 : 0.74],
                  [BAJO_W.DEPTH2, n.accent ? 0.64 : 0.46],
                );
                if (isWobbleBass && onFrame >= wob.frame) {
                  wob.phase += (wob.hz * (onFrame - wob.frame)) / SR;
                  wob.frame = onFrame;
                  wob.hz = 0.05 * Math.pow(800, rateNorm);
                  perNoteParams.push([BAJO_W.PHASE, (1 - (wob.phase % 1)) % 1]);
                }
              } else if (isWobbleBass) {
                // A held sub (breakdown pedal, intro tease without a rate) plays clean.
                perNoteParams.push([BAJO_W.ENABLE, 0]);
              }
              if (n.croak) {
                // Wet frog-like vocal formant bend on BAJO WASM (sweeps vowel closed -> open mid-note!)
                perNoteParams.push(
                  [BAJO_T.AMOUNT, 0.88],
                  [BAJO_T.VOWEL, Math.max(0.08, Math.min(0.45, n.vowel ?? 0.16))],
                  [BAJO_T.Q, 0.74],
                  [bajoScorch(0, BAJO_SC.DRIVE), 0.56],
                );
                const sweepFrame = onFrame + Math.min(Math.round(0.15 * SR), Math.round(durFrames * 0.45));
                inst.paramsAt(sweepFrame, [[BAJO_T.VOWEL, 0.88]]);
              } else if (n.vowel !== undefined) {
                perNoteParams.push(
                  [BAJO_T.AMOUNT, 0.70],
                  [BAJO_T.VOWEL, Math.max(0.04, Math.min(0.96, n.vowel))],
                  [BAJO_T.Q, n.accent ? 0.58 : 0.44],
                );
              }
              if (track.style.bassPattern === 'wobble-dubstep' || n.gateRate !== undefined) {
                if (n.gateRate !== undefined) {
                  const gateRateIdx = n.gateRate >= 0.45 ? 0 : n.gateRate >= 0.22 ? 1 : 2;
                  perNoteParams.push(
                    [BAJO_G.ENABLE, 1],
                    [BAJO_G.DEPTH, 0.90],
                    [BAJO_G.SLEW, 0.08],
                    [BAJO_G.SPILL, 0.28],
                    [BAJO_G.RATE, gateRateIdx],
                  );
                } else {
                  perNoteParams.push([BAJO_G.ENABLE, 0]);
                }
              }
              if (n.accent && !n.croak) {
                perNoteParams.push([bajoScorch(0, BAJO_SC.DRIVE), 0.42]);
              }
            }
            if (perNoteParams.length) {
              inst.paramsAt(onFrame, perNoteParams);
            }
            const voiceId = inst.scheduleNoteOn(n.midi, n.vel, onFrame);
            inst.scheduleNoteOff(voiceId, onFrame + durFrames);
            const shape = motion?.get(n);
            const isExplicitBassGlide = seatId === 'bass' && Boolean(n.pitchBend) && !n.croak;
            if (shape || isExplicitBassGlide) {
              const songSec0 = n.beat * spb;
              const glideFrames = Math.max(MOTION_STEP, Math.round(durFrames * 0.72));
              const targetNorm = isExplicitBassGlide ? Math.max(-1, Math.min(1, (n.pitchBend ?? 0) / 12)) : 0;
              const emitAt = (frame: number) => {
                const f = Math.max(0, Math.min(totalFrames - 1, frame));
                const expr = shape ? mpeAt(shape, songSec0 + (f - onFrame) / SR) : { bend: 0, pressure: 0.5, timbre: 0.5 };
                let bend = expr.bend;
                if (isExplicitBassGlide) {
                  const u = Math.max(0, Math.min(1, (f - onFrame) / glideFrames));
                  bend = targetNorm * (u * u * (3 - 2 * u));
                }
                inst.expressionAt(voiceId, f, bend, expr.pressure, expr.timbre);
              };
              const needsPitchCurve =
                isExplicitBassGlide ||
                (Boolean(shape) && !shape!.lockPitch && !isPolyBed && durSec >= 0.22);
              if (needsPitchCurve) {
                const tailPad = shape ? Math.round(0.08 * SR) : 0;
                const endFrame = Math.min(totalFrames - 1, onFrame + durFrames + tailPad);
                for (let f = onFrame; f <= endFrame; f += MOTION_STEP) emitAt(f);
              } else if (durSec >= (isPolyBed ? 0.36 : 0.22)) {
                const peakFrac = shape?.peakAt01 ?? 0.45;
                emitAt(onFrame);
                emitAt(onFrame + Math.round(durFrames * peakFrac));
                emitAt(onFrame + Math.round(durFrames * 0.88));
              } else if (!isPolyBed || n.accent) {
                emitAt(onFrame);
              }
            }
          }

          await inst.flush();
          let stemBuf: AudioBuffer;
          if (rec) {
            const { L, R } = await renderStemInWorker(rec.messages, totalFrames, SR);
            stemBuf = new AudioBuffer({ numberOfChannels: 2, length: totalFrames, sampleRate: SR });
            stemBuf.copyToChannel(L as Float32Array<ArrayBuffer>, 0);
            stemBuf.copyToChannel(R as Float32Array<ArrayBuffer>, 1);
          } else {
            stemBuf = await stemOff!.startRendering();
          }
          timings[`${seatId}:${recipe.engine}`] = Math.round(performance.now() - stemT0);
          opts.onStem?.(seatId, stemBuf);
          try { inst.dispose(); } catch { /* */ }
          return { seatId, recipe, stemBuf, engineSwept, ok: true as const };
        } catch (err) {
          try { inst?.dispose(); } catch { /* */ }
          console.warn(`[pulse] WASM stem fallback on ${seatId}/${recipe.engine}:`, err);
          return { seatId, recipe, stemBuf: null, engineSwept: false, ok: false as const };
        }
    };
    const stemResults = await Promise.all(
      // A worker failure falls back to the worklet bounce, then to the native synth as before.
      wasmSeats.map(async (seatId) => {
        const r = await renderSeat(seatId, viaWorkers);
        return r.ok || !viaWorkers ? r : renderSeat(seatId, false);
      }),
    );

    const leadStem = stemResults.find((r) => r.seatId === 'lead' && r.ok && r.stemBuf);
    if (mp('unmask') && leadStem?.stemBuf) leadEnv = leadActivity(leadStem.stemBuf, activeMixFrames, SR);
    for (const res of stemResults) {
      if (res.ok && res.stemBuf) {
        // Auto-level every Rust/WASM stem to exact commercial EDM club dB targets so synths NEVER
        // overpower the drums and every preset blends cleanly into the SSL Synth Bus!
        let autoTrim = computeStemAutoTrim(res.stemBuf, activeMixFrames, res.seatId, res.recipe.engine);
        // The auto-level measures the stem AFTER the engine's own filter, so it would lift a closed
        // build back to full level. Give back the level the lane took away (Phase 2 filtered after
        // the trim, so a filtered phrase was naturally quieter — keep that shape).
        if (res.engineSwept) {
          autoTrim *= laneLevelLoss(track, res.seatId, b0, b1);
          engineLaneSeats.push(res.seatId);
        }
        const seatIn = createSeatInputBus(res.seatId, res.recipe, autoTrim, res.engineSwept);
        const stemSrc = off.createBufferSource();
        stemSrc.buffer = res.stemBuf;
        stemSrc.connect(seatIn);
        stemSrc.start(0);
        enginesUsed.push(res.recipe.engine.toUpperCase());
      } else {
        engineNote = 'Native C++ EDM fallback (WASM unavailable)';
        const seatIn = createSeatInputBus(res.seatId, res.recipe);
        const seatNotes = phraseNotes.filter((n) => n.seat === res.seatId);
        scheduleNativeTvSeat({ ctx: off, dest: seatIn, track, seatId: res.seatId, recipe: res.recipe.fallback ?? res.recipe, notes: seatNotes, b0, b1, spb });
        enginesUsed.push(`${res.recipe.engine.toUpperCase()}·TV`);
      }
    }
  }

  // ── 5. Pro Multi-Layer Club Drums + Sample-Accurate Kick Sidechain ─────────

  // Club records pump hard on every kick (fixed minimum depth); pop lighter; a played band record
  // only as much as its own pumpDepth asks (none for jazz), and its lead never ducks.
  const mixKind = track.style.mix ?? 'club';
  const pumpFloor = mixKind === 'club' ? 0.55 : mixKind === 'pop' ? 0.25 : 0;
  const pumpScale = Math.max(pumpFloor, Math.min(1.0, track.style.mastering.pumpDepth * eng.sidechainScale));
  const scRelease = Math.max(0.055, Math.min(0.14, spb * 0.24));

  const drumBoostFor = (d: string): number =>
    d === 'kick' ? 1.28
      : d === 'subKick' ? 1.14
        : d === 'snare' || d === 'snareRoll' ? 1.32
          : d === 'clap' ? 1.26
            : d === 'hatC' ? 1.28
              : d === 'hatO' ? 1.24
                : d === 'ride' || d === 'crash' ? 1.18
                  : 1.22;

  let percToggle = 0;
  let hatToggle = 0;
  let clapToggle = 0;
  for (let i = 0; i < phraseHits.length; i++) {
    const h = phraseHits[i];
    const voice = track.kit[h.drum];
    const t = at(h.beat);

    const g = off.createGain();
    g.gain.value = h.vel * voice.level * drumBoostFor(h.drum) * mekaGain[i];
    const p = off.createStereoPanner();
    // Dynamic 3D Stereo Kit Movement (Apex 3-Plane Front-Dry Choreography):
    //   • Kick & Sub-Kick stay dead-center mono (0.0) for maximum club punch!
    //   • 32nd-note / triplet pitched hat rolls sweep dynamically L -> R across the stereo field!
    //   • Toms pan across the drum kit by pitch (-0.56 high tom -> +0.56 floor tom)!
    //   • Offbeat/fill handclaps bounce L <-> R while main beats 2 & 4 stay centered and punchy!
    //   • Shakers, perc & rims alternate L/R stereo sparkle!
    let panVal = voice.pan;
    if (h.drum === 'hatC') {
      if (h.semis !== undefined && h.semis !== 0) {
        panVal = Math.max(-0.62, Math.min(0.62, -h.semis * 0.11));
      } else {
        hatToggle++;
        panVal = voice.pan + (hatToggle % 2 === 0 ? 0.10 : -0.08);
      }
    } else if (h.drum === 'tom') {
      panVal = Math.max(-0.56, Math.min(0.56, -(h.semis ?? 0) * 0.08));
    } else if (h.drum === 'clap' && h.pan === undefined) {
      const inBarBeat = ((h.beat % 4) + 4) % 4;
      const isBackbeat = Math.abs(inBarBeat - 1) < 0.14 || Math.abs(inBarBeat - 3) < 0.14;
      if (!isBackbeat) {
        clapToggle++;
        panVal = (clapToggle % 2 === 0 ? 1 : -1) * 0.44;
      }
    } else if (h.drum === 'shaker' || h.drum === 'perc' || h.drum === 'rim') {
      percToggle++;
      panVal = (percToggle % 2 === 0 ? 1 : -1) * (h.drum === 'shaker' ? 0.44 : 0.38);
    }
    // Played rolls and fills carry their own stroke pan (left/right hands, grooveEngine.stroke).
    if (h.pan !== undefined) panVal += h.pan;
    p.pan.value = h.drum === 'kick' || h.drum === 'subKick' ? 0 : Math.max(-0.85, Math.min(0.85, panVal));

    const src = off.createBufferSource();
    src.buffer = mekaShots[i] ?? renderedShots[i];
    if (h.semis) {
      src.playbackRate.value = Math.max(0.5, Math.min(2.5, Math.pow(2, h.semis / 12)));
    }
    src.connect(g).connect(p).connect(drumBus);

    send(p, verbIn, voice.verbSend);
    send(p, delayIn, voice.delaySend);
    // Feed snare & clap into the automated DJ Delay-Throw gate so Bar-4/8/Pre-drop dub throws echo!
    if (h.drum === 'snare' || h.drum === 'clap') {
      send(p, throwIn, 0.72);
    }
    if (h.drum === 'kick' && (voice.rumbleSend ?? 0) > 0.01) {
      send(g, rumbleIn, 1.0);
    }
    src.start(t);

    // Sample-accurate kick-locked sidechain pumping across Synth, Bass, Lead & Techno Rumble!
    if (h.drum === 'kick') {
      const synthMin = Math.max(0.32, 1 - 0.58 * pumpScale);
      const bassMin = Math.max(0.18, 1 - 0.68 * (track.seats.bass.sidechain ?? 0.68));
      const leadMin = mixKind === 'band' ? 1 : Math.max(0.62, 1 - 0.28 * pumpScale);

      const duckCurve = (param: AudioParam, minVal: number) => {
        param.setValueAtTime(1.0, t);
        param.linearRampToValueAtTime(minVal, t + 0.006);
        param.setTargetAtTime(1.0, t + 0.024, scRelease);
      };
      duckCurve(synthDuck.gain, synthMin);
      duckCurve(bassDuck.gain, bassMin);
      duckCurve(leadDuck.gain, leadMin);
      if ((voice.rumbleSend ?? 0) > 0.01) {
        rumbleDuck.gain.setValueAtTime(0.05, t);
        rumbleDuck.gain.linearRampToValueAtTime(0.05, t + 0.055);
        rumbleDuck.gain.linearRampToValueAtTime(1.0, t + Math.min(0.18, spb * 0.42));
      }
    }
  }

  // ── 6. Festival & Club Ear-Candy FX (Polished Silk Sweeps — ZERO white-noise wash over synths!) ──
  // The song's samples (sung phrases, designed FX from the library): buffers, nearly free to render.
  if (track.samples?.length && part('fx')) {
    const kinds = await scheduleSamples({
      off, events: track.samples, b0, b1, spb, at,
      voxBus: leadDuck, fxBus: mixBus, verbIn, delayIn, send,
      endSec: audioSec + TAIL_SEC - 0.02,
    });
    if (kinds.length) enginesUsed.push('KERA·SAMPLES');
  }
  const noiseBuf = getNoiseBuffer(off);
  // Phase 3: risers, sub drops and downlifters from Chora's designed ONDA FX patches (designedFx.ts).
  const useDesignedFx = part('fx') && tier !== 'tv-fast';
  const designed = new Map<PulseFxEvent, AudioBuffer>();
  if (useDesignedFx) {
    const live = track.fx.filter((ev) => (ev.kind === 'subImpact'
      ? ev.beat >= b0 && ev.beat < b1
      : Math.min(ev.beat + ev.len, b1) > Math.max(ev.beat, b0)));
    const bufs = await Promise.all(live.map((ev) => designedFxBuffer(track, ev, SR)));
    live.forEach((ev, i) => { const b = bufs[i]; if (b) designed.set(ev, b); });
    if (designed.size) enginesUsed.push('ONDA·FX');
  }
  for (const ev of track.fx) {
    const startB = Math.max(ev.beat, b0);
    const endB = Math.min(ev.beat + ev.len, b1);
    if (endB <= startB) continue;

    const designedBuf = designed.get(ev);
    if (designedBuf) {
      // Play the slice of the whole-event render that falls in this phrase.
      const t0b = ev.kind === 'subImpact' ? ev.beat : startB;
      const st = at(t0b);
      const offsetSec = Math.max(0, (t0b - ev.beat) * spb);
      const endsHere = ev.kind === 'subImpact' || ev.beat + ev.len <= b1 + 1e-6;
      const src = off.createBufferSource();
      src.buffer = designedBuf;
      const g = off.createGain();
      g.gain.setValueAtTime(offsetSec > 0 ? 0 : 1, st);
      if (offsetSec > 0) g.gain.linearRampToValueAtTime(1, st + 0.02);
      src.connect(g);
      if (ev.kind === 'downlifter') { g.connect(synthDuck); send(g, verbIn, 0.24); }
      else if (ev.kind === 'riser') { g.connect(mixBus); send(g, verbIn, 0.3); }
      else g.connect(mixBus);
      if (endsHere && ev.kind === 'riser') {
        // Cut the climb on the drop (a riser's release smeared over beat 1 blunts the impact).
        const dropT = at(ev.beat + ev.len);
        g.gain.setValueAtTime(1, Math.max(st + 0.02, dropT - 0.01));
        g.gain.linearRampToValueAtTime(0, dropT + 0.05);
        src.start(st, offsetSec, Math.max(0.01, dropT + 0.06 - st));
      } else if (endsHere) {
        src.start(st, offsetSec);
      } else {
        const en = at(endB);
        g.gain.setValueAtTime(1, Math.max(st + 0.02, en - 0.02));
        g.gain.linearRampToValueAtTime(0, en);
        src.start(st, offsetSec, Math.max(0.01, en - st));
      }
      continue;
    }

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
      // Deep Sub Drop: pure dead-mono chest-pressure sine bomb right on Beat 1 / Bar-8 Drop!
      const t = at(ev.beat);
      const dur = Math.min(2.4, Math.max(1.2, fullSec));
      const osc = off.createOscillator();
      osc.type = 'sine';
      const rootHz = Math.max(36, Math.min(70, ev.hz ?? track.kickHz));
      osc.frequency.setValueAtTime(Math.max(88, rootHz * 2.6), t);
      osc.frequency.exponentialRampToValueAtTime(rootHz, t + 0.18);
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, rootHz * 0.62), t + dur);
      const g = off.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.36 * ev.intensity, t + 0.010);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      osc.connect(g).connect(mixBus);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } else if (ev.kind === 'reverseCroak') {
      // Sucking Reverse FM Frog Croak: backward exponential formant sweep pulling cleanly into Beat 1 / Bar 8!
      const dur = Math.max(0.12, en - st);
      const baseHz = Math.max(72, Math.min(220, ev.hz ?? track.kickHz * 2));
      const car = off.createOscillator();
      car.type = 'sawtooth';
      car.frequency.setValueAtTime(baseHz * 0.72, st);
      car.frequency.exponentialRampToValueAtTime(baseHz * 2.15, en);
      const mod = off.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(baseHz * 1.414, st);
      mod.frequency.exponentialRampToValueAtTime(baseHz * 2.828, en);
      const modG = off.createGain();
      modG.gain.setValueAtTime(baseHz * 0.6, st);
      modG.gain.exponentialRampToValueAtTime(baseHz * 3.8, en);
      mod.connect(modG).connect(car.frequency);

      const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140;
      const bp = off.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 4.6;
      bp.frequency.setValueAtTime(290, st);
      bp.frequency.exponentialRampToValueAtTime(1620, en);
      const shaper = off.createWaveShaper();
      shaper.curve = pulseDriveCurve(0.65, 0.20);
      shaper.oversample = osMode;
      const g = off.createGain();
      g.gain.setValueAtTime(0.0008, st);
      g.gain.exponentialRampToValueAtTime(0.24 * ev.intensity, Math.max(st + 0.04, en - 0.015));
      g.gain.linearRampToValueAtTime(0.0, en + 0.012);
      const p = off.createStereoPanner(); p.pan.value = ev.pan ?? 0;

      car.connect(hp).connect(bp).connect(shaper).connect(g).connect(p).connect(synthDuck);
      send(p, verbIn, 0.36);
      send(p, delayIn, 0.28);
      car.start(st); mod.start(st);
      car.stop(en + 0.03); mod.stop(en + 0.03);
      busFxUsed.push('rev-croak');
    } else if (ev.kind === 'tinyCroak' && ev.beat >= b0 && ev.beat < b1) {
      // Tiny Percussive FM Frog Croak: crisp 110ms playful micro-ribbit bouncing across the stereo field!
      const t = at(ev.beat);
      const dur = 0.115;
      const baseHz = Math.max(110, Math.min(340, ev.hz ?? track.kickHz * 2.5));
      const car = off.createOscillator();
      car.type = 'sawtooth';
      car.frequency.setValueAtTime(baseHz * 2.6, t);
      car.frequency.exponentialRampToValueAtTime(baseHz * 1.05, t + 0.035);
      car.frequency.exponentialRampToValueAtTime(baseHz * 1.45, t + dur);
      const mod = off.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = baseHz * 2.24; // non-integer wet amphibian FM ratio!
      const modG = off.createGain();
      modG.gain.setValueAtTime(baseHz * 4.2, t);
      modG.gain.exponentialRampToValueAtTime(baseHz * 0.6, t + dur);
      mod.connect(modG).connect(car.frequency);

      const bp = off.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 5.2;
      bp.frequency.setValueAtTime(640, t);
      bp.frequency.exponentialRampToValueAtTime(1920, t + 0.045);
      bp.frequency.exponentialRampToValueAtTime(820, t + dur);
      const shaper = off.createWaveShaper();
      shaper.curve = pulseDriveCurve(0.58, 0.18);
      shaper.oversample = osMode;
      const g = off.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22 * ev.intensity, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      const p = off.createStereoPanner(); p.pan.value = ev.pan ?? 0.55;

      car.connect(bp).connect(shaper).connect(g).connect(p).connect(leadDuck);
      send(p, delayIn, 0.42);
      send(p, verbIn, 0.24);
      car.start(t); mod.start(t);
      car.stop(t + dur + 0.02); mod.stop(t + dur + 0.02);
      busFxUsed.push('fm-croak');
    } else if (ev.kind === 'sparseMarimba' && ev.beat >= b0 && ev.beat < b1) {
      // Sparse Dark Rosewood Marimba Note: pure wooden fundamental + 3.98x marimba bar overtone +
      // rubber mallet knock floating cleanly across our wide stereo ping-pong dub delay & velvet hall!
      const t = at(ev.beat);
      const f0 = Math.max(220, Math.min(880, ev.hz ?? 349.23));
      const dur = 0.52;
      const body = off.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(f0 * 1.008, t);
      body.frequency.exponentialRampToValueAtTime(f0, t + 0.012);
      const bodyG = off.createGain();
      bodyG.gain.setValueAtTime(0.001, t);
      bodyG.gain.linearRampToValueAtTime(0.24 * ev.intensity, t + 0.003);
      bodyG.gain.exponentialRampToValueAtTime(0.0008, t + dur);

      const over = off.createOscillator();
      over.type = 'sine';
      over.frequency.value = f0 * 3.98; // classic marimba 2-octave rosewood bar overtone!
      const overG = off.createGain();
      overG.gain.setValueAtTime(0.001, t);
      overG.gain.linearRampToValueAtTime(0.095 * ev.intensity, t + 0.002);
      overG.gain.exponentialRampToValueAtTime(0.0008, t + 0.095);

      const mallet = off.createOscillator();
      mallet.type = 'triangle';
      mallet.frequency.setValueAtTime(f0 * 2.1, t);
      mallet.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 0.010);
      const malletG = off.createGain();
      malletG.gain.setValueAtTime(0.001, t);
      malletG.gain.linearRampToValueAtTime(0.11 * ev.intensity, t + 0.001);
      malletG.gain.exponentialRampToValueAtTime(0.0008, t + 0.014);

      const p = off.createStereoPanner(); p.pan.value = ev.pan ?? -0.55;
      body.connect(bodyG).connect(p);
      over.connect(overG).connect(p);
      mallet.connect(malletG).connect(p);
      p.connect(leadDuck);
      send(p, delayIn, 0.56);
      send(p, verbIn, 0.42);
      body.start(t); over.start(t); mallet.start(t);
      body.stop(t + dur + 0.02); over.stop(t + 0.11); mallet.stop(t + 0.02);
      busFxUsed.push('marimba');
    } else if (ev.kind === 'hornBraam' && ev.beat >= b0 && ev.beat < b1) {
      // Huge Underground Horns Braam Section: stacked low-brass sawtooth wall + clean sub-octave anchor
      // opening through a brass-bell lowpass bloom & warm asymmetric overdrive!
      const t = at(ev.beat);
      const dur = Math.min(2.6, Math.max(0.75, fullSec));
      const rootHz = Math.max(41, Math.min(82, ev.hz ?? track.kickHz));
      const brassSum = off.createGain();
      const detunes = [0.993, 1.0, 1.007, 1.996, 2.004];
      const oscs: OscillatorNode[] = [];
      for (const mult of detunes) {
        const osc = off.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(rootHz * mult * 0.985, t);
        osc.frequency.exponentialRampToValueAtTime(rootHz * mult, t + 0.055);
        const og = off.createGain();
        og.gain.value = mult > 1.5 ? 0.14 : 0.22;
        osc.connect(og).connect(brassSum);
        oscs.push(osc);
      }
      const sub = off.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = rootHz;
      const subG = off.createGain();
      subG.gain.value = 0.26;
      sub.connect(subG).connect(brassSum);
      oscs.push(sub);

      const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 36; hp.Q.value = 0.7;
      const lp = off.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(220, t);
      lp.frequency.exponentialRampToValueAtTime(2250, t + 0.085);
      lp.frequency.exponentialRampToValueAtTime(420, t + dur);
      const shaper = off.createWaveShaper();
      shaper.curve = pulseDriveCurve(0.56, 0.22);
      shaper.oversample = osMode;
      const g = off.createGain();
      g.gain.setValueAtTime(0.0008, t);
      g.gain.linearRampToValueAtTime(0.28 * ev.intensity, t + 0.032);
      g.gain.setValueAtTime(0.24 * ev.intensity, t + Math.min(dur * 0.45, 0.65));
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

      brassSum.connect(hp).connect(shaper).connect(lp).connect(g).connect(synthDuck);
      send(g, verbIn, 0.44);
      send(g, delayIn, 0.16);
      for (const osc of oscs) { osc.start(t); osc.stop(t + dur + 0.05); }
      busFxUsed.push('horn-braam');
    } else if (ev.kind === 'reverseMoan') {
      // Post-Grunge Deep Sultry Reversed Vocal Moan: backward exponential swell through dual dark
      // human vocal-tract formants (Oo -> Ah) cutting sharp into silence pockets and drop returns!
      const baseHz = Math.max(105, Math.min(240, ev.hz ?? track.kickHz * 3));
      const vA = off.createOscillator();
      vA.type = 'sawtooth';
      vA.frequency.setValueAtTime(baseHz * 0.86, st);
      vA.frequency.exponentialRampToValueAtTime(baseHz * 1.04, en);
      const vB = off.createOscillator();
      vB.type = 'triangle';
      vB.frequency.setValueAtTime(baseHz * 0.865, st);
      vB.frequency.exponentialRampToValueAtTime(baseHz * 1.046, en);
      const vib = off.createOscillator();
      vib.type = 'sine'; vib.frequency.value = 5.2;
      const vibG = off.createGain(); vibG.gain.value = baseHz * 0.018;
      vib.connect(vibG); vibG.connect(vA.frequency); vibG.connect(vB.frequency);

      const srcSum = off.createGain();
      vA.connect(srcSum); vB.connect(srcSum);
      const f1 = off.createBiquadFilter();
      f1.type = 'bandpass'; f1.Q.value = 4.2;
      f1.frequency.setValueAtTime(340, st);
      f1.frequency.exponentialRampToValueAtTime(680, en);
      const f2 = off.createBiquadFilter();
      f2.type = 'bandpass'; f2.Q.value = 5.4;
      f2.frequency.setValueAtTime(860, st);
      f2.frequency.exponentialRampToValueAtTime(1380, en);
      const f3 = off.createBiquadFilter();
      f3.type = 'bandpass'; f3.Q.value = 4.5;
      f3.frequency.value = 2350;
      const formSum = off.createGain();
      const g1 = off.createGain(); g1.gain.value = 0.72;
      const g2 = off.createGain(); g2.gain.value = 0.48;
      const g3 = off.createGain(); g3.gain.value = 0.16;
      srcSum.connect(f1).connect(g1).connect(formSum);
      srcSum.connect(f2).connect(g2).connect(formSum);
      srcSum.connect(f3).connect(g3).connect(formSum);

      const scar = off.createWaveShaper();
      scar.curve = pulseDriveCurve(0.40, 0.14);
      scar.oversample = osMode;
      const env = off.createGain();
      env.gain.setValueAtTime(0.0008, st);
      env.gain.exponentialRampToValueAtTime(0.24 * ev.intensity, Math.max(st + 0.04, en - 0.018));
      env.gain.linearRampToValueAtTime(0.0, en + 0.012);
      const pan = off.createStereoPanner(); pan.pan.value = ev.pan ?? 0;

      formSum.connect(scar).connect(env).connect(pan).connect(leadDuck);
      send(pan, verbIn, 0.48);
      send(pan, delayIn, 0.30);
      vA.start(st); vB.start(st); vib.start(st);
      vA.stop(en + 0.03); vB.stop(en + 0.03); vib.stop(en + 0.03);
      busFxUsed.push('rev-moan');
    } else if (ev.kind === 'throatDrone') {
      // Primal Scarred Vocal Sustain & Throat Singing (Kargyraa sub-harmonic + resonant Khoomei
      // overtone harmonic sweep across the phrase, zero background noise floor!).
      const f0 = Math.max(78, Math.min(148, ev.hz ?? track.kickHz * 2));
      const fund = off.createOscillator();
      fund.type = 'sawtooth';
      fund.frequency.value = f0;
      const kargyraa = off.createOscillator();
      kargyraa.type = 'sawtooth';
      kargyraa.frequency.value = f0 * 0.502; // scarred sub-octave vocal-fold rumble
      const fundSum = off.createGain();
      const fg = off.createGain(); fg.gain.value = 0.55;
      const kg = off.createGain(); kg.gain.value = 0.34;
      fund.connect(fg).connect(fundSum);
      kargyraa.connect(kg).connect(fundSum);

      // Low throat vowel body + narrow sweeping overtone-singing resonance (6th -> 8th -> 6th harmonic)
      const bodyBp = off.createBiquadFilter();
      bodyBp.type = 'bandpass'; bodyBp.Q.value = 3.2;
      bodyBp.frequency.value = Math.max(260, f0 * 3.0);
      const overBp = off.createBiquadFilter();
      overBp.type = 'bandpass'; overBp.Q.value = 11.0;
      const midT = st + (en - st) * 0.5;
      overBp.frequency.setValueAtTime(Math.min(1800, f0 * 6.0), st);
      overBp.frequency.exponentialRampToValueAtTime(Math.min(2400, f0 * 8.0), midT);
      overBp.frequency.exponentialRampToValueAtTime(Math.min(1800, f0 * 6.0), en);

      const mixSum = off.createGain();
      const bG = off.createGain(); bG.gain.value = 0.72;
      const oG = off.createGain(); oG.gain.value = 0.42;
      fundSum.connect(bodyBp).connect(bG).connect(mixSum);
      fundSum.connect(overBp).connect(oG).connect(mixSum);

      const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 115; hp.Q.value = 0.7;
      const scar = off.createWaveShaper();
      scar.curve = pulseDriveCurve(0.42, 0.16);
      scar.oversample = osMode;
      const atk = Math.min(0.45, Math.max(0.05, (en - st) * 0.25));
      const rel = Math.min(0.35, Math.max(0.05, (en - st) * 0.25));
      const env = off.createGain();
      env.gain.setValueAtTime(0.0008, st);
      env.gain.linearRampToValueAtTime(0.18 * ev.intensity, st + atk);
      env.gain.setValueAtTime(0.17 * ev.intensity, Math.max(st + atk, en - rel));
      env.gain.linearRampToValueAtTime(0.0, en + 0.02);
      const pan = off.createStereoPanner(); pan.pan.value = ev.pan ?? 0;

      mixSum.connect(hp).connect(scar).connect(env).connect(pan).connect(synthDuck);
      send(pan, verbIn, 0.46);
      fund.start(st); kargyraa.start(st);
      fund.stop(en + 0.04); kargyraa.stop(en + 0.04);
      busFxUsed.push('throat-drone');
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
      // Slick DJ Stereo Ping-Pong Dub Echo Throw: grabs the phrase-end Lead/Synth/Snare tail
      // and bounces it hard L (-0.94) -> R (+0.94) -> L fading smoothly into the velvet hall!
      const grabEnd = Math.min(en, st + Math.max(0.18, (en - st) * 0.62));
      throwIn.gain.setValueAtTime(0.0, st);
      throwIn.gain.linearRampToValueAtTime(0.88 * ev.intensity, st + 0.02);
      throwIn.gain.setValueAtTime(0.82 * ev.intensity, grabEnd);
      throwIn.gain.linearRampToValueAtTime(0.0, Math.min(audioSec + TAIL_SEC - 0.05, grabEnd + 0.08));

      delayFb.gain.setValueAtTime(0.38, st);
      delayFb.gain.linearRampToValueAtTime(Math.min(0.72, 0.48 + 0.24 * ev.intensity), en);
      delayFb.gain.linearRampToValueAtTime(0.38, Math.min(audioSec + TAIL_SEC - 0.05, en + 0.65));
      busFxUsed.push('delay-throw');
    } else if (ev.kind === 'stutterFade') {
      // Slick Fading Stereo Stutter / Beat-Repeat Chop (1/16th -> 1/32nd accelerating gate fade
      // bouncing wide L/R across the stereo field and trailing off into ping-pong dub echoes!)
      const durB = endB - startB;
      let curB = startB;
      let idx = 0;
      stutterSend.gain.setValueAtTime(0.0, st);
      stutterSend.gain.linearRampToValueAtTime(0.84 * ev.intensity, st + 0.02);
      while (curB < endB - 0.02) {
        const prog = Math.max(0, Math.min(1, (curB - startB) / Math.max(0.25, durB)));
        const stepB = prog < 0.5 ? 0.25 : 0.125; // 1/16th -> 1/32nd slick producer stutter!
        const tOn = at(curB);
        const tGateOff = at(Math.min(endB, curB + stepB * 0.56));
        const tNext = at(Math.min(endB, curB + stepB));
        const fadeAmp = Math.max(0.14, (1.0 - prog * 0.80) * (0.85 + 0.15 * ev.intensity));
        const bouncePan = (idx % 2 === 0 ? -1 : 1) * (0.48 + prog * 0.34);

        stutterGate.gain.setValueAtTime(fadeAmp, tOn);
        stutterGate.gain.linearRampToValueAtTime(fadeAmp * 0.88, Math.max(tOn + 0.004, tGateOff - 0.004));
        stutterGate.gain.linearRampToValueAtTime(0.05, tGateOff);
        stutterGate.gain.setValueAtTime(0.05, Math.max(tGateOff, tNext - 0.003));
        stutterPan.pan.setValueAtTime(bouncePan, tOn);

        curB += stepB;
        idx++;
      }
      // Snap back crisp & dead-center right at Drop / Bar-8 launch!
      stutterGate.gain.setValueAtTime(1.0, en);
      stutterPan.pan.setValueAtTime(0.0, en);
      stutterSend.gain.linearRampToValueAtTime(0.0, Math.min(audioSec + TAIL_SEC - 0.05, en + 0.06));
      busFxUsed.push('stutter');
    } else if (ev.kind === 'flangerSweep') {
      // Automated DJ Stereo Jet Flanger Sweep: blooms cleanly on Builds, Bar-7/8 lifts & Breakdowns,
      // then snaps dry (0.0) so steady grooves & drops stay razor tight!
      const peakSec = st + Math.max(0.05, (en - st) * 0.78);
      const peakWet = Math.min(0.58, 0.52 * ev.intensity);
      const dipDry = Math.max(0.68, 1.0 - peakWet * 0.48);
      flangWet.gain.setValueAtTime(0.0, st);
      flangWet.gain.linearRampToValueAtTime(peakWet, peakSec);
      flangWet.gain.linearRampToValueAtTime(0.0, en);
      flangDry.gain.setValueAtTime(1.0, st);
      flangDry.gain.linearRampToValueAtTime(dipDry, peakSec);
      flangDry.gain.linearRampToValueAtTime(1.0, en);
      busFxUsed.push('flanger');
    }
  }

  // ── 6b. Layered Sub-Safe FM Frog-Croak Formant Bends & Elastic Pitch Slides (> 145 Hz) ──
  // Pure C++ SIMD layer triggered on `croak: true` bass notes across BOTH Chora WASM and TV Native!
  // Keeps mono sub (< 145 Hz) 100% spotless while layering authentic wet amphibian FM clank,
  // elastic pitch snap/bend, dual resonant vocal-sac formant sweeps & diode slime grit!
  const croakNotes = phraseNotes.filter((n) => n.seat === 'bass' && n.croak);
  if (croakNotes.length) {
    const croakBus = off.createGain();
    const croakHp = off.createBiquadFilter();
    croakHp.type = 'highpass'; croakHp.frequency.value = 145; croakHp.Q.value = 0.7;
    const croakDrive = off.createWaveShaper();
    croakDrive.curve = pulseDriveCurve(0.76, 0.22);
    croakDrive.oversample = osMode;
    const croakLp = off.createBiquadFilter();
    croakLp.type = 'lowpass'; croakLp.frequency.value = 4600; croakLp.Q.value = 0.7;
    const croakOut = off.createGain();
    croakOut.gain.value = 0.34;
    croakBus.connect(croakHp).connect(croakDrive).connect(croakLp).connect(croakOut).connect(bassDuck);
    send(croakOut, delayIn, 0.14);
    busFxUsed.push('fm-croak');

    for (const n of croakNotes) {
      const tOn = at(n.beat);
      const dur = Math.max(0.08, Math.min(0.42, n.len * spb));
      const baseHz = Math.max(55, 440 * Math.pow(2, (n.midi - 69) / 12)) * 2; // +1 oct mid-croak carrier
      const bendSemi = n.pitchBend ?? 12;
      const startMul = bendSemi >= 0 ? Math.pow(2, Math.min(18, bendSemi) / 12) : 1.0;
      const endMul = bendSemi < 0 ? Math.pow(2, Math.max(-14, bendSemi) / 12) : 1.0;

      const car = off.createOscillator();
      car.type = 'sawtooth';
      car.frequency.setValueAtTime(Math.min(1800, baseHz * startMul), tOn);
      car.frequency.exponentialRampToValueAtTime(baseHz, tOn + Math.min(0.048, dur * 0.35));
      if (endMul !== 1.0) {
        car.frequency.exponentialRampToValueAtTime(Math.max(55, baseHz * endMul), tOn + dur);
      }

      // Non-integer FM ratio (1.414) creates authentic wet clanking amphibian sidebands!
      const mod = off.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(baseHz * 1.414, tOn);
      const modG = off.createGain();
      modG.gain.setValueAtTime(baseHz * 3.6, tOn);
      modG.gain.exponentialRampToValueAtTime(baseHz * 0.45, tOn + dur);
      mod.connect(modG).connect(car.frequency);

      // Dual vocal-tract formant sweep (E -> Ah -> Oo amphibian ribbit!)
      const f1 = off.createBiquadFilter();
      f1.type = 'bandpass'; f1.Q.value = 4.5;
      f1.frequency.setValueAtTime(340, tOn);
      f1.frequency.exponentialRampToValueAtTime(1480, tOn + Math.min(0.075, dur * 0.42));
      f1.frequency.exponentialRampToValueAtTime(460, tOn + dur);

      const f2 = off.createBiquadFilter();
      f2.type = 'bandpass'; f2.Q.value = 3.8;
      f2.frequency.setValueAtTime(920, tOn);
      f2.frequency.exponentialRampToValueAtTime(2650, tOn + Math.min(0.085, dur * 0.46));
      f2.frequency.exponentialRampToValueAtTime(1080, tOn + dur);

      const g = off.createGain();
      g.gain.setValueAtTime(0.001, tOn);
      g.gain.linearRampToValueAtTime(0.92 * n.vel, tOn + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, tOn + dur);

      car.connect(f1).connect(g);
      car.connect(f2).connect(g);
      g.connect(croakBus);
      car.start(tOn); mod.start(tOn);
      car.stop(tOn + dur + 0.02); mod.stop(tOn + dur + 0.02);
    }
  }

  // ── 7. Render Offline, Measure True Peak & RMS Loudness, and Clean Up ──────
  // Worklet-hosted devices (Rust Pressing, Airwindows) must be in the path before the bounce.
  await Promise.all([kit?.ready(), pressing?.ready(), ...fxHosts.map((h) => h.ready())]);
  setPressingEngine(prevFxEngine);
  const mixT0 = performance.now();
  const buffer = await off.startRendering();
  timings.mix = Math.round(performance.now() - mixT0);
  kit?.dispose();
  for (const i of Object.values(instMap)) try { i?.dispose(); } catch { /* */ }
  for (const h of fxHosts) try { h.dispose(); } catch { /* */ }
  for (const a of awNodes) try { a.dispose(); } catch { /* */ }
  try { pressing?.dispose(); } catch { /* */ }

  if (jsLimiter) {
    limitInPlace(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), SR, { ceilingDb: -1.0 });
  }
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
      timings,
      audioSec,
      tier,
      peakDb: toDb(peak),
      rmsDb: toDb(rms),
      enginesUsed: [...new Set(enginesUsed)],
      engineLaneSeats,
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
      const env = Math.exp(-t * (fast ? 4.0 : 3.0));
      // Silky dark Lexicon 480L studio hall: lush warm space with ZERO white-noise shimmer!
      const k = 0.24 - 0.17 * Math.min(1, t / durSec);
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
  // Silky pink-shaped noise (-3 dB/oct natural studio air — ZERO harsh white static on sweeps!)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = rnd();
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.16));
      b6 = w * 0.115926;
    }
  }
  cachedNoise = buf;
  return buf;
}
