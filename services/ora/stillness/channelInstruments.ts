// Channel 8.1 Instruments — ear-verified, custom-voiced Plajah Chora instruments for The Endless Hour.
//
// Every single sound comes from Plajah's own Rust DSP core (`plajah_audio.wasm`), individually
// auditioned and gain-staged so every ensemble combination sounds lush, organic, and transcendent:
//   • AURA      — Aether Gated Pad (tempo-synced rhythmic VCA/LPF gate), Sunset '77 Velvet Pad,
//                 and 1974 Solina Analog String Ensemble
//   • ONDA      — Crystal Arp Pluck (velvet analog arpeggiator with silk echo)
//   • VOLTA     — Bloom Hybrid Sequence (BJT ladder + Cytomic SVF resonant shimmer)
//   • LYRA      — Reykjavik Felt Piano, 1926 Steinway Concert Grand, Salzedo Grand Pedal Harp,
//                 1888 Torres Classical Nylon Guitar, Mellow Tine Electric Piano
//   • ARCO      — Expressive Solo Violin, Warm Solo Cello, Acoustic Chamber String Quartet
//   • BAJO      — Bowed Contrabass & Deep Round Warm Sub
//   • SOMA      — Soft Brushed Ocean Frame Drum (gentle heartbeat, never harsh)
//
// All internal engine reverbs are disabled (RV.MIX = 0) so every instrument shares our unified
// 8-channel Hadamard FDN AetherHall concert space cleanly. Strict pitch ceilings (<= E5) prevent
// any piercing high-frequency artifacts.

import { A, P, O, F, E, osc, flt, env, SP, RV as AURA_RV } from '../../melos/instruments/aura/params';
import { AURA_PRESETS, expandAuraMacros } from '../../melos/instruments/aura/presets';
import { VOLTA, voltaDefaults } from '../../melos/instruments/volta/params';
import { lyraEngineParams, lyraPatchFor } from '../../melos/instruments/lyra/patch';
import { LY, RV as LYRA_RV } from '../../melos/instruments/lyra/params';
import { orchestraEngineParams, newOrchestraPatch } from '../../melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../../melos/instruments/orchestra/presets';
import { AR, RV as ORC_RV } from '../../melos/instruments/orchestra/params';
import { bajoEngineParams, newBajoPatch } from '../../melos/instruments/bajo/patch';
import { findBajoPreset } from '../../melos/instruments/bajo/presets';
import { RV as BAJO_RV } from '../../melos/instruments/bajo/params';
import { somaEngineParams, newSomaPatch } from '../../melos/instruments/soma/patch';
import { SOMA_PRESETS } from '../../melos/instruments/soma/presets';
import { SM, RV as SOMA_RV } from '../../melos/instruments/soma/params';
import { meditationPluck } from './meditationSynths';
import { findSuitePreset } from '../../melos/instruments/vela/suite';
import { M as VM, V as VV } from '../../melos/instruments/vela/params';
import type { SoundTuning } from './soundTuning';

export type ChannelRigId =
  | 'crystalBowl'
  | 'tibetanBowl'
  | 'breathDrone'
  | 'softPulse'
  | 'gatedPad'
  | 'velvetPad'
  | 'solinaStrings'
  | 'crystalArp'
  | 'voltaSeq'
  | 'feltPiano'
  | 'grandPiano'
  | 'tineRhodes'
  | 'harp'
  | 'nylonGuitar'
  | 'electricGlaze'
  | 'violin'
  | 'cello'
  | 'quartet'
  | 'contrabass'
  | 'warmSub'
  | 'somaHeartbeat'
  | 'somaUdu'
  | 'frameDrum'
  | 'velvetSax'
  | 'fretlessBass'
  | 'monkChant'
  | 'overtoneChant'
  | 'vocalStem';

export interface ChannelRigSpec {
  id: ChannelRigId;
  name: string;
  performer: string;
  /** `stem` = a sung sample from the vocal-stem library (vocalStems.ts), not a WASM engine. */
  engine: 'sanctuary' | 'aura' | 'onda' | 'volta' | 'lyra' | 'arco' | 'bajo' | 'soma' | 'vela' | 'stem';
  /** Highest allowed MIDI pitch (folded down by octaves if exceeded). Never > 76 (E5). */
  ceiling: number;
  /** Lowest comfortable MIDI pitch. */
  floor: number;
  /** Empirically auditioned linear gain so all rigs sit in studio-mastered balance. */
  gain: number;
  /** Stereo placement -1..1. */
  pan: number;
  /** Send to AetherHall cathedral reverb (0..1). */
  reverbSend: number;
  /** Send to AetherHall silk stereo tape echo (0..1). */
  echoSend: number;
  /** Tuning knob key that scales this rig live. */
  knob: keyof SoundTuning;
  /** Build flat [paramId, value] list for plajah_audio.wasm. */
  buildParams: (opts?: { brightness?: number; gateDepth?: number; gateRate?: number }) => Array<[number, number]>;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Custom AURA patch: hypnotic tempo-synced rhythmic analog gated pad with Juno II chorus. */
function buildGatedPadParams(opts?: { brightness?: number; gateDepth?: number; gateRate?: number }): Array<[number, number]> {
  const bright = clamp01(opts?.brightness ?? 0.48);
  const cutoff = 0.36 + bright * 0.24;
  const gateDepth = clamp01(opts?.gateDepth ?? 0.84); // clearly felt transcendent rhythmic pulse!
  const gateRate = clamp01(opts?.gateRate ?? 0.52);
  return [
    [P.MASTER_GAIN, 0.72],
    [P.VOICE_MODE, 0],
    [P.GLIDE, 0.0],
    [P.ANALOG_DRIFT, 0.18],
    [P.UNISON_COUNT, 0.08], [P.UNISON_DETUNE, 0.14], [P.UNISON_WIDTH, 0.80],
    [osc(0, O.ENABLE), 1], [osc(0, O.MODE), 1], [osc(0, O.ANALOG_SHAPE), 0], [osc(0, O.LEVEL), 0.56],
    [osc(1, O.ENABLE), 1], [osc(1, O.MODE), 1], [osc(1, O.ANALOG_SHAPE), 1], [osc(1, O.PULSE_WIDTH), 0.38],
    [osc(1, O.LEVEL), 0.44], [osc(1, O.FINE), 0.54],
    [P.SUB_LEVEL, 0.20], [P.SUB_SHAPE, 3],
    [flt(0, F.ENABLE), 1], [flt(0, F.TYPE), 0], [flt(0, F.CUTOFF), cutoff],
    [flt(0, F.RES), 0.15], [flt(0, F.DRIVE), 0.16], [flt(0, F.KEYTRACK), 0.35],
    [env(0, E.ATTACK), 0.22], [env(0, E.DECAY), 0.45], [env(0, E.SUSTAIN), 0.90], [env(0, E.RELEASE), 0.42],
    [A.WARMTH, 0.38], [A.AURA, 0.24], [A.TAPE_SAT, 0.20], [A.HUM, 0], [A.CRACKLE, 0],
    [A.ENS_ON, 1], [A.ENS_MODE, 2], [A.ENS_DEPTH, 0.54], [A.ENS_MIX, 0.46],
    [A.PH_ON, 0],
    [A.GATE_ON, 1], [A.GATE_RATE, gateRate], [A.GATE_DEPTH, gateDepth], [A.GATE_SHAPE, 1],
    [A.FLUX_ON, 0],
    [SP.CH_ON, 0], [SP.DL_ON, 0], [SP.EC_ON, 0],
    [AURA_RV.MIX, 0],
  ];
}

function auraPresetParams(presetId: string, brightness = 0.4): Array<[number, number]> {
  const preset = AURA_PRESETS.find((p) => p.id === presetId) ?? AURA_PRESETS[0]!;
  const expanded = expandAuraMacros(preset.params, {
    ...preset.macros,
    cutoff: Math.max(0.28, Math.min(0.62, preset.macros.cutoff + (brightness - 0.42) * 0.35)),
    space: 0,
  });
  expanded[AURA_RV.MIX] = 0;
  expanded[A.HUM] = 0;
  expanded[A.CRACKLE] = 0;
  expanded[P.GLIDE] = 0;
  expanded[SP.EC_ON] = 0;
  expanded[SP.DL_ON] = 0;
  return Object.entries(expanded).map(([k, v]) => [Number(k), v]);
}

function buildCrystalArpParams(opts?: { brightness?: number }): Array<[number, number]> {
  const bright = clamp01(opts?.brightness ?? 0.50);
  const base = meditationPluck().params;
  const entries = new Map<number, number>(Object.entries(base).map(([k, v]) => [Number(k), v]));
  entries.set(P.GLIDE, 0);
  entries.set(flt(0, F.CUTOFF), 0.44 + bright * 0.24);
  entries.set(flt(0, F.RES), 0.16);
  entries.set(env(0, E.ATTACK), 0.015);
  entries.set(env(0, E.DECAY), 0.34);
  entries.set(env(0, E.SUSTAIN), 0.14);
  entries.set(env(0, E.RELEASE), 0.36);
  entries.set(AURA_RV.MIX, 0);
  return [...entries.entries()];
}

function buildVoltaSeqParams(opts?: { brightness?: number }): Array<[number, number]> {
  const bright = clamp01(opts?.brightness ?? 0.48);
  const p: Record<number, number> = {
    ...voltaDefaults(),
    [VOLTA.ENABLE]: 1,
    [VOLTA.TOPOLOGY]: 2,
    [VOLTA.VINTAGE_MORPH]: 0.36,
    [VOLTA.OSC1_WAVE]: 1,
    [VOLTA.OSC1_PW]: 0.42,
    [VOLTA.OSC2_WAVE]: 2,
    [VOLTA.OSC2_SEMI]: 0.5,
    [VOLTA.OSC2_DETUNE]: 0.54,
    [VOLTA.OSC_MIX]: 0.46,
    [VOLTA.SUB_LVL]: 0.14,
    [VOLTA.NOISE_LVL]: 0.0,
    [VOLTA.FM_TZ]: 0.03,
    [VOLTA.WAVEFOLD]: 0.05,
    [VOLTA.LADDER_CUTOFF]: 0.40 + bright * 0.22,
    [VOLTA.LADDER_RES]: 0.16,
    [VOLTA.LADDER_DRIVE]: 0.14,
    [VOLTA.SVF_CUTOFF]: 0.46 + bright * 0.20,
    [VOLTA.SVF_RES]: 0.12,
    [VOLTA.DIODE_CLIP]: 0.12,
    [VOLTA.PSU_SAG]: 0.16,
    [VOLTA.FILT_ENV_AMT]: 0.32,
    [VOLTA.KEY_TRACK]: 0.45,
    [VOLTA.AMP_ATK]: 0.020,
    [VOLTA.AMP_DEC]: 0.36,
    [VOLTA.AMP_SUS]: 0.16,
    [VOLTA.AMP_REL]: 0.40,
    [VOLTA.FLT_ATK]: 0.015,
    [VOLTA.FLT_DEC]: 0.28,
    [VOLTA.FLT_SUS]: 0.12,
    [VOLTA.FLT_REL]: 0.30,
    [VOLTA.GLIDE]: 0.0,
    [VOLTA.CHORUS]: 0.44,
    [VOLTA.WIDTH]: 0.74,
    [VOLTA.UNISON]: 0.0,
    [VOLTA.VOICE_MODE]: 0,
    [AURA_RV.MIX]: 0,
  };
  return Object.entries(p).map(([k, v]) => [Number(k), v]);
}

function lyraWithOverrides(presetId: string, overrides: Record<number, number> = {}): Array<[number, number]> {
  const base = lyraEngineParams(lyraPatchFor(presetId));
  const map = new Map<number, number>(base);
  map.set(LYRA_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function arcoWithOverrides(presetId: string, overrides: Record<number, number> = {}): Array<[number, number]> {
  const preset = presetsForOrchestra('arco').find((p) => p.id === presetId) ?? presetsForOrchestra('arco')[0]!;
  const patch = newOrchestraPatch('arco', preset);
  const base = orchestraEngineParams(patch);
  const map = new Map<number, number>(base);
  map.set(ORC_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function bajoWithOverrides(presetId: string, overrides: Record<number, number> = {}): Array<[number, number]> {
  const preset = findBajoPreset(presetId) ?? findBajoPreset('bowed-contrabass')!;
  const base = bajoEngineParams(newBajoPatch(preset));
  const map = new Map<number, number>(base);
  map.set(BAJO_RV.MIX, 0);
  map.set(P.GLIDE, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

/** A CANTUS voice from the VELA suite: the preset's own vocal-tract params ONLY. Never layer the
 *  bowl/modal session setup on a voice — measured 2026-12-05: these render 95–100% harmonic, with
 *  zero strike transient and a slow bloom, i.e. a voice, not a bell. */
function cantusVoice(presetId: string): Array<[number, number]> {
  const found = findSuitePreset(presetId);
  const map = new Map<number, number>(found ? Object.entries(found.preset.params).map(([k, v]) => [Number(k), v as number]) : []);
  map.set(VM.SWELL, 0.5);   // bloom in, never speak like a strike
  map.set(VV.MIX, 0);       // the AetherHall is the room
  return [...map.entries()];
}

function somaWithOverrides(presetId: string, overrides: Record<number, number> = {}): Array<[number, number]> {
  const preset = SOMA_PRESETS.find((p) => p.id === presetId)
    ?? SOMA_PRESETS.find((p) => p.id === 'ocean-frame-brush')
    ?? SOMA_PRESETS[0]!;
  const base = somaEngineParams(newSomaPatch(preset));
  const map = new Map<number, number>(base);
  map.set(SOMA_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

export const CHANNEL_RIGS: Record<ChannelRigId, ChannelRigSpec> = {
  crystalBowl: {
    id: 'crystalBowl',
    name: 'Quartz Crystal Singing Bowl',
    performer: 'Sanctuary Bowls (Chora DSP)',
    engine: 'sanctuary',
    ceiling: 72, // C5 — luminous frosted quartz, never shrill
    floor: 48,   // C3
    gain: 0.92,
    pan: 0.10,
    reverbSend: 0.82,
    echoSend: 0.06,
    knob: 'solo',
    buildParams: () => [],
  },
  tibetanBowl: {
    id: 'tibetanBowl',
    name: 'Himalayan Bronze Singing Bowl',
    performer: 'Sanctuary Bowls (Chora DSP)',
    engine: 'sanctuary',
    ceiling: 65, // F4 — warm liquid bronze glow
    floor: 43,   // G2
    gain: 0.96,
    pan: -0.10,
    reverbSend: 0.80,
    echoSend: 0.04,
    knob: 'solo',
    buildParams: () => [],
  },
  breathDrone: {
    id: 'breathDrone',
    name: 'Breath-Paced Harmonic Drone',
    performer: 'Sanctuary Breath Bed (Chora DSP)',
    engine: 'sanctuary',
    ceiling: 60, // C4
    floor: 36,   // C2
    gain: 0.84,
    pan: 0.0,
    reverbSend: 0.68,
    echoSend: 0.0,
    knob: 'pad',
    buildParams: () => [],
  },
  softPulse: {
    id: 'softPulse',
    name: 'Organic Felt Heartbeat',
    performer: 'Sanctuary Pulse (Chora DSP)',
    engine: 'sanctuary',
    ceiling: 52,
    floor: 36,
    gain: 0.58, // warm felt low-end organic house / meditative trance pulse
    pan: 0.0,
    reverbSend: 0.14,
    echoSend: 0.0,
    knob: 'percussion',
    buildParams: () => [],
  },
  gatedPad: {
    id: 'gatedPad',
    name: 'Aether Gated Pad',
    performer: 'Nova (AURA)',
    engine: 'aura',
    ceiling: 72,
    floor: 48,
    gain: 0.42, // present, hypnotic pulsing bed
    pan: 0.0,
    reverbSend: 0.58,
    echoSend: 0.30,
    knob: 'leadLevel',
    buildParams: buildGatedPadParams,
  },
  velvetPad: {
    id: 'velvetPad',
    name: 'Sunset ’77 Analog Pad',
    performer: 'Nova (AURA)',
    engine: 'aura',
    ceiling: 71,
    floor: 45,
    gain: 0.34, // heavenly warm analog cushion
    pan: 0.0,
    reverbSend: 0.64,
    echoSend: 0.08,
    knob: 'leadLevel',
    buildParams: (opts) => auraPresetParams('aura-soft-77-pad', opts?.brightness ?? 0.38),
  },
  solinaStrings: {
    id: 'solinaStrings',
    name: 'Solina ’74 String Ensemble',
    performer: 'Nova (AURA)',
    engine: 'aura',
    ceiling: 72,
    floor: 48,
    gain: 0.28, // silky warm vintage string shimmer
    pan: -0.06,
    reverbSend: 0.68,
    echoSend: 0.06,
    knob: 'strings',
    buildParams: (opts) => auraPresetParams('aura-solina-74', opts?.brightness ?? 0.36),
  },
  crystalArp: {
    id: 'crystalArp',
    name: 'Crystal Arp Pluck',
    performer: 'Nova (ONDA)',
    engine: 'onda',
    ceiling: 76,
    floor: 50,
    gain: 0.96, // clearly heard shimmering arpeggiator!
    pan: -0.24,
    reverbSend: 0.58,
    echoSend: 0.44,
    knob: 'arp',
    buildParams: buildCrystalArpParams,
  },
  voltaSeq: {
    id: 'voltaSeq',
    name: 'Bloom Hybrid Seq',
    performer: 'Nova (VOLTA)',
    engine: 'volta',
    ceiling: 74,
    floor: 48,
    gain: 0.48, // lush resonant counter-arp!
    pan: 0.26,
    reverbSend: 0.56,
    echoSend: 0.40,
    knob: 'arp',
    buildParams: buildVoltaSeqParams,
  },
  feltPiano: {
    id: 'feltPiano',
    name: 'Midnight Felt Piano',
    performer: 'Theo (LYRA)',
    engine: 'lyra',
    ceiling: 76,
    floor: 43,
    gain: 1.08, // organic, warm, intimate Nils-Frahm piano
    pan: 0.12,
    reverbSend: 0.56,
    echoSend: 0.12,
    knob: 'ensemble',
    buildParams: (opts) => lyraWithOverrides('lyra-nordic-cinematic-felt', {
      [LY.BRIGHTNESS]: 0.24 + clamp01(opts?.brightness ?? 0.38) * 0.16,
      [LY.PEDAL]: 1,
    }),
  },
  grandPiano: {
    id: 'grandPiano',
    name: '1926 Concert Grand',
    performer: 'Theo (LYRA)',
    engine: 'lyra',
    ceiling: 76,
    floor: 41,
    gain: 1.02, // luminous acoustic grand
    pan: 0.10,
    reverbSend: 0.54,
    echoSend: 0.10,
    knob: 'ensemble',
    buildParams: (opts) => lyraWithOverrides('lyra-1926-steinway-hall', {
      [LY.BRIGHTNESS]: 0.36 + clamp01(opts?.brightness ?? 0.42) * 0.16,
      [LY.EXCITE_HARD]: 0.32,
      [LY.PEDAL]: 1,
    }),
  },
  tineRhodes: {
    id: 'tineRhodes',
    name: 'Velvet Tine Piano',
    performer: 'Theo (LYRA)',
    engine: 'lyra',
    ceiling: 74,
    floor: 48,
    gain: 0.86, // warm glowing Rhodes bell-cushion
    pan: -0.14,
    reverbSend: 0.58,
    echoSend: 0.22,
    knob: 'ensemble',
    buildParams: () => lyraWithOverrides('lyra-tine-mellow'),
  },
  harp: {
    id: 'harp',
    name: 'Salzedo Pedal Harp',
    performer: 'Elena (LYRA)',
    engine: 'lyra',
    ceiling: 76,
    floor: 45,
    gain: 0.86, // breathtaking acoustic harp arpeggios
    pan: 0.30,
    reverbSend: 0.64,
    echoSend: 0.24,
    knob: 'ensemble',
    buildParams: (opts) => lyraWithOverrides('lyra-orchestral-pedal-harp', {
      [LY.BRIGHTNESS]: 0.42 + clamp01(opts?.brightness ?? 0.42) * 0.14,
      [LY.EXCITE_HARD]: 0.30,
    }),
  },
  nylonGuitar: {
    id: 'nylonGuitar',
    name: '1888 Torres Classical Guitar',
    performer: 'Rosa (LYRA)',
    engine: 'lyra',
    ceiling: 74,
    floor: 45,
    gain: 1.45, // poetic fingerpicked Spanish cedar guitar
    pan: -0.26,
    reverbSend: 0.56,
    echoSend: 0.14,
    knob: 'ensemble',
    buildParams: () => lyraWithOverrides('lyra-torres-1888-cedar', { [LY.EXCITE_HARD]: 0.30 }),
  },
  electricGlaze: {
    id: 'electricGlaze',
    name: 'Contemplative Electric Glaze',
    performer: 'Soren (LYRA Electric)',
    engine: 'lyra',
    ceiling: 74, // D5 — glassy warm neck-pickup shimmer, never piercing
    floor: 45,   // A2
    gain: 0.96,  // lush warm volume-swelled electric wash
    pan: 0.22,
    reverbSend: 0.82, // deep cathedral haze (Hammock / Brian Eno / Anjunadeep ambient glaze)
    echoSend: 0.52,   // generous dotted-eighth silk stereo echo!
    knob: 'solo',
    buildParams: () => lyraWithOverrides('lyra-clean-chorus', {
      [LY.PICKUP]: 0,        // warm velvety neck single-coil
      [LY.AMP]: 0,           // clean American tube amp
      [LY.CAB]: 0,
      [LY.DRIVE]: 0.12,      // subtle warm tube sheen, zero grit
      [LY.TONE]: 0.44,       // rolled-back silky top end
      [LY.BRIGHTNESS]: 0.42,
      [LY.EXCITE_POS]: 0.58, // gentle pluck over fingerboard
      [LY.EXCITE_HARD]: 0.22,
      [LY.ATTACK]: 0.28,     // soft volume-pedal ambient bloom!
      [LY.DECAY]: 0.90,
      [LY.SYMPATHETIC]: 0.64,
      [LY.CHORUS]: 0.66,     // liquid stereo chorus glaze
      [LY.WIDTH]: 0.90,
      [LY.ECHO]: 0.28,
      [LY.ECHO_TIME]: 0.42,
    }),
  },
  violin: {
    id: 'violin',
    name: 'Solo Violin (Muted)',
    performer: 'Priya (ARCO)',
    engine: 'arco',
    ceiling: 72,
    floor: 55,
    gain: 0.95,
    pan: 0.16,
    reverbSend: 0.68,
    echoSend: 0.08,
    knob: 'solo',
    buildParams: () => arcoWithOverrides('arco-solo-violin', {
      [AR.DYNAMICS]: 0.42,
      [AR.BOW_POS]: 0.50,
      [AR.BOW_FORCE]: 0.30,
      [AR.VIB_DEPTH]: 0.10, // minimal gentle vibrato — never pitchy!
    }),
  },
  cello: {
    id: 'cello',
    name: 'Warm Sul Tasto Cello',
    performer: 'Ingrid (ARCO)',
    engine: 'arco',
    ceiling: 60, // C4 — deep contemplative baritone/tenor only, pure warm intonation!
    floor: 36,   // C2
    gain: 1.20,
    pan: -0.18,
    reverbSend: 0.68,
    echoSend: 0.04,
    knob: 'solo',
    buildParams: () => arcoWithOverrides('arco-solo-violin', {
      [AR.INSTRUMENT]: 2, // Cello
      [AR.ENSEMBLE]: 0,
      [AR.DYNAMICS]: 0.46,
      [AR.BOW_POS]: 0.52, // sul tasto velvet whisper!
      [AR.BOW_FORCE]: 0.34,
      [AR.VIB_DEPTH]: 0.10, // pure meditative intonation, zero wobbly pitch!
    }),
  },
  quartet: {
    id: 'quartet',
    name: 'Whispered String Quartet',
    performer: 'String Quartet (ARCO)',
    engine: 'arco',
    ceiling: 69, // A4 — warm low-mid string veil
    floor: 43,
    gain: 1.15,
    pan: -0.06,
    reverbSend: 0.74,
    echoSend: 0.02,
    knob: 'strings',
    buildParams: () => arcoWithOverrides('arco-string-quartet', {
      [AR.DYNAMICS]: 0.42,
      [AR.BOW_POS]: 0.50, // soft sul tasto
      [AR.BOW_FORCE]: 0.32,
      [AR.VIB_DEPTH]: 0.12, // calm pure intonation
    }),
  },
  contrabass: {
    id: 'contrabass',
    name: 'Bowed Contrabass',
    performer: 'Dwayne (BAJO)',
    engine: 'bajo',
    ceiling: 52,
    floor: 28,
    gain: 0.42,
    pan: 0.0,
    reverbSend: 0.14,
    echoSend: 0.0,
    knob: 'bass',
    buildParams: () => bajoWithOverrides('bowed-contrabass'),
  },
  warmSub: {
    id: 'warmSub',
    name: 'Deep Round Bass',
    performer: 'Dwayne (BAJO)',
    engine: 'bajo',
    ceiling: 50,
    floor: 31,
    gain: 0.40,
    pan: 0.0,
    reverbSend: 0.10,
    echoSend: 0.0,
    knob: 'bass',
    buildParams: () => bajoWithOverrides('deep-round', { [flt(0, F.CUTOFF)]: 0.32 }),
  },
  somaHeartbeat: {
    id: 'somaHeartbeat',
    name: 'Shamanic Cedar Pulse (SOMA)',
    performer: 'Amara (SOMA)',
    engine: 'soma',
    ceiling: 52,
    floor: 34,
    gain: 0.56, // warm physical-modeling buckskin & cedar membrane heartbeat
    pan: 0.0,
    reverbSend: 0.34,
    echoSend: 0.0,
    knob: 'percussion',
    buildParams: () => somaWithOverrides('shamanic-cedar-beater', {
      [SM.STRIKER_TYPE]: 0,      // soft wool felt mallet
      [SM.STRIKER_HARDNESS]: 0.14,
      [SM.STRIKE_POS]: 0.14,     // deep warm dead-center fundamental!
      [SM.MEMBRANE_DAMP_HF]: 0.74,
      [SM.BUZZ_AMOUNT]: 0.0,
    }),
  },
  somaUdu: {
    id: 'somaUdu',
    name: 'Igbo Clay Udu Vessel (SOMA)',
    performer: 'Amara (SOMA)',
    engine: 'soma',
    ceiling: 64,
    floor: 40,
    gain: 0.46, // watery organic clay Helmholtz resonance
    pan: 0.26,
    reverbSend: 0.54,
    echoSend: 0.20,
    knob: 'percussion',
    buildParams: () => somaWithOverrides('udu-igbo-clay', {
      [SM.STRIKER_HARDNESS]: 0.20,
      [SM.MEMBRANE_DAMP_HF]: 0.58,
    }),
  },
  frameDrum: {
    id: 'frameDrum',
    name: 'Brushed Ritual Frame (SOMA)',
    performer: 'Amara (SOMA)',
    engine: 'soma',
    ceiling: 64,
    floor: 42,
    gain: 0.40,
    pan: -0.22,
    reverbSend: 0.58,
    echoSend: 0.16,
    knob: 'percussion',
    buildParams: () => somaWithOverrides('ocean-frame-brush', {
      [SM.STRIKER_HARDNESS]: 0.16,
      [SM.MEMBRANE_DAMP_HF]: 0.62,
    }),
  },
  // ── Elevated sessions (2026-12-05): the Velvet Groove lifts and the Transcendence Session ──
  // The physical SaxCore tenor (LYRA MODEL_SAX): warm, full-blown chest tone with a little air on top,
  // slow bloomed vibrato, no growl. (The first voicing, NOISE 0.56 / soft attack / soft blow, read as a
  // player out of breath. 2026-12-06.)
  velvetSax: {
    id: 'velvetSax',
    name: 'Midnight Tenor Sax (SaxCore)',
    performer: 'Marcus (LYRA SaxCore)',
    engine: 'lyra',
    ceiling: 70, // A#4 sounding: warm tenor chest voice, never a squeal
    floor: 46,
    gain: 0.78,
    pan: 0.12,
    reverbSend: 0.95, // wetter, sits in the hall (was 0.6 and read dry)
    echoSend: 0.32,
    knob: 'solo',
    buildParams: (opts) => lyraWithOverrides('lyra-rnb-midnight-sax', {
      [LY.BRIGHTNESS]: 0.34 + clamp01(opts?.brightness ?? 0.4) * 0.12,
      [LY.NOISE]: 0.22,       // a touch of air, not a sigh
      [LY.DRIVE]: 0.06,       // no honk
      [LY.EXCITE_HARD]: 0.52, // a supported, centred reed
      [LY.ATTACK]: 0.12,      // a soft tongue, so the note speaks at once
      [LY.VIB_DEPTH]: 0.2,     // narrower vibrato reads as steadier pitch
      [LY.VIB_DELAY]: 0.3,    // straight, then the vibrato opens on long notes
      [LY.LEGATO]: 1,
    }),
  },
  // BAJO Fretless Glass: a singing, gliding line for the groove, not a sub drone.
  fretlessBass: {
    id: 'fretlessBass',
    name: 'Fretless Glass Bass',
    performer: 'Dwayne (BAJO)',
    engine: 'bajo',
    ceiling: 55,
    floor: 31,
    gain: 0.5,
    pan: 0.0,
    reverbSend: 0.12,
    echoSend: 0.0,
    knob: 'bass',
    buildParams: () => bajoWithOverrides('fretless-glass', { [P.GLIDE]: 0.07, [flt(0, F.CUTOFF)]: 0.36 }),
  },
  // Monk tones (2026-12-05): deep throat singing on the tonic, sung on the exhale. Only works low.
  monkChant: {
    id: 'monkChant',
    name: 'Kargyraa Monk Chant (CANTUS)',
    performer: 'The Schola (CANTUS)',
    engine: 'vela',
    ceiling: 52,
    floor: 31,
    gain: 0.5,
    pan: 0.0,
    reverbSend: 0.55,
    echoSend: 0.0,
    knob: 'voices',
    buildParams: () => cantusVoice('cantus-kargyraa'),
  },
  overtoneChant: {
    id: 'overtoneChant',
    name: 'Overtone Chant (CANTUS)',
    performer: 'The Schola (CANTUS)',
    engine: 'vela',
    ceiling: 52,
    floor: 31,
    gain: 0.44,
    pan: 0.0,
    reverbSend: 0.6,
    echoSend: 0.0,
    knob: 'voices',
    buildParams: () => cantusVoice('cantus-overtone'),
  },
  // Vocal stems (2026-12-05): wordless voices sung by the Plajah singer (SoulX-Singer) and played
  // back as samples: low monk om/hum/ah tones and slow pentatonic runs. docs/endless-hour/vocal-stems.md.
  // `note` on its events is the heard root; the renderer plays the stem named on the event and falls
  // back to the event's CANTUS rig when the stem isn't loaded.
  vocalStem: {
    id: 'vocalStem',
    name: 'Wordless Voices (Plajah Singer stems)',
    performer: 'The Schola & Vesper Hale',
    engine: 'stem',
    ceiling: 70, // runs top out at G#4 (root A#3 + b7)
    floor: 40,
    gain: 0.62,
    pan: 0.0,
    reverbSend: 0.5,
    echoSend: 0.0,
    knob: 'voices',
    buildParams: () => [],
  },
};

export const ALL_CHANNEL_RIG_IDS = Object.keys(CHANNEL_RIGS) as ChannelRigId[];
