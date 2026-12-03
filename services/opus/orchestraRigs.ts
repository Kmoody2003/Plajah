// Opus 8.4 — Acoustic Orchestra & Chamber Instrument Rigs.
//
// Every single voice is performed by Plajah's real physical-modeling Rust/WASM DSP core
// (`plajah_audio.wasm`):
//   • ARCO  — Concert & chamber bowed strings (soloists, quartet, full section, spiccato, pizzicato)
//   • AULOS — Physical-modeled orchestral woodwinds (flute, oboe, clarinet, bassoon)
//   • CORNU — Physical-modeled orchestral brass (French horn, trumpet, trombone)
//   • LYRA  — 1926 Steinway Concert Grand, Classical Fortepiano, 1715 Cremonese Stradivari Violin,
//             1734 Guarneri Cello, Salzedo Grand Pedal Harp, 1888 Torres Classical Guitar
//   • TONOS — Renaissance/Baroque Lute & plucked clavier continuo
//   • SOMA  — 1890 Leipzig Calfskin Timpani tuned to every movement's tonic & dominant
//
// Internal per-instrument reverbs are strictly disabled (`RV.MIX = 0`) so every chair breathes
// inside ONE shared physical 3D concert hall (`ChamberAcousticsEngine`), positioned at realistic
// European symphonic stage coordinates `(stageX, stageDepth)`!

import { lyraEngineParams, lyraPatchFor } from '../melos/instruments/lyra/patch';
import { LY, RV as LYRA_RV } from '../melos/instruments/lyra/params';
import { orchestraEngineParams, newOrchestraPatch } from '../melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../melos/instruments/orchestra/presets';
import { AR, AU, CN, RV as ORC_RV, type OrchestraFamily } from '../melos/instruments/orchestra/params';
import { somaEngineParams, newSomaPatch } from '../melos/instruments/soma/patch';
import { SOMA_PRESETS } from '../melos/instruments/soma/presets';
import { SM, RV as SOMA_RV } from '../melos/instruments/soma/params';
import { tonosEngineParams, newTonosPatch } from '../melos/instruments/tonos/patch';
import { TONOS_PRESETS } from '../melos/instruments/tonos/presets';
import { TN, RV as TONOS_RV } from '../melos/instruments/tonos/params';
import type { OpusArticulation, OpusRigId } from './types';

export interface OpusRigSpec {
  id: OpusRigId;
  name: string;
  section: 'Strings' | 'Woodwinds' | 'Brass' | 'Keyboards & Plucked' | 'Percussion';
  engine: 'arco' | 'aulos' | 'cornu' | 'lyra' | 'tonos' | 'soma';
  /** Matching instrument id in `data/instrumentPrimers.ts` for live Conservatory cards. */
  primerId: string;
  /** Physical stage lateral position (-1 = stage left / audience left, +1 = stage right). */
  stageX: number;
  /** Physical stage depth from conductor/microphones (0.15 = front soloist, 0.92 = rear percussion). */
  stageDepth: number;
  /** Acoustic sounding compass floor (MIDI). */
  floor: number;
  /** Acoustic sounding compass ceiling (MIDI). */
  ceiling: number;
  /** Calibrated studio orchestral gain multiplier. */
  gain: number;
  /** Tail release duration in seconds before idle WASM rendering can pause cleanly. */
  tailSec: number;
  /** Build flat `[paramId, value]` pairs for `plajah_audio.wasm`. */
  buildParams: (opts?: { chamber?: boolean; articulation?: OpusArticulation }) => Array<[number, number]>;
}

function orchestraWithOverrides(
  family: OrchestraFamily,
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const list = presetsForOrchestra(family);
  const preset = list.find((p) => p.id === presetId) ?? list[0]!;
  const patch = newOrchestraPatch(family, preset);
  const base = orchestraEngineParams(patch);
  const map = new Map<number, number>(base);
  map.set(ORC_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function lyraWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const base = lyraEngineParams(lyraPatchFor(presetId));
  const map = new Map<number, number>(base);
  map.set(LYRA_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function somaWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const preset = SOMA_PRESETS.find((p) => p.id === presetId)
    ?? SOMA_PRESETS.find((p) => p.id === 'timpani-29-dresden')
    ?? SOMA_PRESETS[0]!;
  const base = somaEngineParams(newSomaPatch(preset));
  const map = new Map<number, number>(base);
  map.set(SOMA_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function tonosWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const preset = TONOS_PRESETS.find((p) => p.id === presetId)
    ?? TONOS_PRESETS.find((p) => p.id.startsWith('lute'))
    ?? TONOS_PRESETS[0]!;
  const base = tonosEngineParams(newTonosPatch(preset));
  const map = new Map<number, number>(base);
  map.set(TONOS_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

/**
 * Complete European Classical & Symphonic Stage Roster.
 * Seating follows classic Viennese/American concert hall geometry so stereo imaging has natural
 * left-to-right width AND front-to-back acoustic depth.
 */
export const OPUS_RIGS: Record<OpusRigId, OpusRigSpec> = {
  // ── Strings (Front Semi-Circle — Velvety Lush Plajah ARCO Philharmonic & Chamber Sections) ──
  violin1: {
    id: 'violin1',
    name: '1st Violins (Cremonese ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: -0.62,
    stageDepth: 0.22,
    floor: 55, // G3
    ceiling: 93, // A6
    gain: 4.8,
    tailSec: 2.2,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-solo-violin', {
      [AR.INSTRUMENT]: 0,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: 0,
      [AR.ARTIC]: opts?.articulation === 'spiccato' ? 2 : opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.78,      // rich Cremonese spruce/maple wood resonance
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.42,  // keeps dyn_ strictly inside sweet Helmholtz window (zero bow crunch!)
      [AR.MOD_DYN]: 1,      // live Schelleng-window bow hairpins via evaluatePhraseCC1 (zero wheel vibrato!)
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.34,   // arco.rs: LOWER = toward fingerboard -> velvety Cremonese silk, ZERO bridge grit!
      [AR.BOW_FORCE]: 0.34,
      [AR.ROSIN]: 0.20,     // clean, silky rosin without scratchy overdrive
      [AR.VIB_DEPTH]: 0.34,
      [AR.VIB_RATE]: 0.48,
      [AR.INTONATION]: 0.04,
      [AR.TIGHTNESS]: 0.06,
      [AR.LEGATO]: 1,
      [AR.PORTAMENTO]: 0.14,
      [AR.RELEASE]: 0.22,
      [AR.STRING_SET]: 1,   // warm gut-core sweetness
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: opts?.chamber ? 0.32 : 0.46,
    }),
  },
  violin2: {
    id: 'violin2',
    name: '2nd Violins (Chamber Inner / ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: -0.32,
    stageDepth: 0.32,
    floor: 55, // G3
    ceiling: 88, // E6
    gain: 4.5,
    tailSec: 2.2,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-solo-violin', {
      [AR.INSTRUMENT]: 0,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: 0,
      [AR.ARTIC]: opts?.articulation === 'spiccato' ? 2 : opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.76,
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.38,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.30,   // soft sul-tasto warmth for inner strings
      [AR.BOW_FORCE]: 0.32,
      [AR.ROSIN]: 0.19,
      [AR.VIB_DEPTH]: 0.28,
      [AR.INTONATION]: 0.05,
      [AR.TIGHTNESS]: 0.07,
      [AR.LEGATO]: 1,
      [AR.PORTAMENTO]: 0.12,
      [AR.RELEASE]: 0.22,
      [AR.STRING_SET]: 1,
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: 0.42,
    }),
  },
  viola: {
    id: 'viola',
    name: 'Violas (Warm Alto Voice / ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'viola',
    stageX: 0.18,
    stageDepth: 0.34,
    floor: 48, // C3
    ceiling: 79, // G5
    gain: 4.6,
    tailSec: 2.2,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-viola-melancholy', {
      [AR.INSTRUMENT]: 1,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: 0,
      [AR.ARTIC]: opts?.articulation === 'spiccato' ? 2 : opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.78,
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.40,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.30,
      [AR.BOW_FORCE]: 0.34,
      [AR.ROSIN]: 0.19,
      [AR.INTONATION]: 0.05,
      [AR.TIGHTNESS]: 0.07,
      [AR.LEGATO]: 1,
      [AR.PORTAMENTO]: 0.12,
      [AR.RELEASE]: 0.22,
      [AR.STRING_SET]: 1,
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: 0.44,
    }),
  },
  cello: {
    id: 'cello',
    name: 'Cellos (Expressive Cremonese / ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'cello',
    stageX: 0.54,
    stageDepth: 0.26,
    floor: 36, // C2
    ceiling: 74, // D5
    gain: 4.6,
    tailSec: 2.4,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-solo-cello-expressive', {
      [AR.INSTRUMENT]: 2,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: 0,
      [AR.ARTIC]: opts?.articulation === 'spiccato' ? 2 : opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.80,
      [AR.BODY]: 0.66,
      [AR.DYNAMICS]: 0.42,
      [AR.MOD_DYN]: 1,      // expressive live solo cello breathing hairpins!
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.34,
      [AR.BOW_FORCE]: 0.36,
      [AR.ROSIN]: 0.20,
      [AR.INTONATION]: 0.04,
      [AR.TIGHTNESS]: 0.06,
      [AR.LEGATO]: 1,
      [AR.PORTAMENTO]: 0.16,
      [AR.RELEASE]: 0.24,
      [AR.STRING_SET]: 1,
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: 0.46,
    }),
  },
  contrabass: {
    id: 'contrabass',
    name: 'Double Basses (Orchestral Floor / ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'double-bass',
    stageX: 0.72,
    stageDepth: 0.58,
    floor: 28, // E1
    ceiling: 55, // G3
    gain: 4.4,
    tailSec: 2.4,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-contrabass-dark', {
      [AR.INSTRUMENT]: 3,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: 0,
      [AR.ARTIC]: opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.76,
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.40,
      [AR.MOD_DYN]: 0,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.34,
      [AR.BOW_FORCE]: 0.36,
      [AR.ROSIN]: 0.20,
      [AR.INTONATION]: 0.05,
      [AR.TIGHTNESS]: 0.07,
      [AR.LEGATO]: 1,
      [AR.RELEASE]: 0.24,
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: 0.40,
    }),
  },
  stringQuartet: {
    id: 'stringQuartet',
    name: 'Chamber String Quartet (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: 0.0,
    stageDepth: 0.26,
    floor: 36,
    ceiling: 88,
    gain: 3.3,
    tailSec: 2.4,
    buildParams: () => orchestraWithOverrides('arco', 'arco-string-quartet', {
      [AR.ENSEMBLE]: 1,
      [AR.DEEP]: 0.78,
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.42,  // silky dynamic range preserving per-voice melody/harmony balance!
      [AR.MOD_DYN]: 0,
      [AR.VEL_SENS]: 0.86,
      [AR.BOW_POS]: 0.32,   // warm fingerboard-side cantabile (zero bridge scratch!)
      [AR.BOW_FORCE]: 0.33,
      [AR.ROSIN]: 0.19,
      [AR.VIB_DEPTH]: 0.34,
      [AR.VIB_SPREAD]: 0.48,
      [AR.INTONATION]: 0.06,
      [AR.TIGHTNESS]: 0.08,
      [AR.STRING_SET]: 1,
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.22,
      [AR.QUALITY]: 0.35,
      [AR.WIDTH]: 0.80,
    }),
  },
  stringOrchestra: {
    id: 'stringOrchestra',
    name: 'Philharmonic String Orchestra (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: 0.0,
    stageDepth: 0.34,
    floor: 28,
    ceiling: 90,
    gain: 2.65,
    tailSec: 2.6,
    buildParams: () => orchestraWithOverrides('arco', 'arco-full-strings', {
      [AR.ENSEMBLE]: 4,     // TRUE Full Philharmonic String Orchestra (16-14-12-10-8 multi-player sections!)
      [AR.DEEP]: 0.78,      // lush Cremonese 4-bus wooden body convolution
      [AR.BODY]: 0.64,
      [AR.DYNAMICS]: 0.42,  // sweet Helmholtz window — lush & silky, preserving melody/inner voice balance!
      [AR.MOD_DYN]: 0,
      [AR.VEL_SENS]: 0.86,
      [AR.BOW_POS]: 0.32,   // warm fingerboard-side Cremonese velvet (arco.rs: lower = smoother!)
      [AR.BOW_FORCE]: 0.33,
      [AR.ROSIN]: 0.19,
      [AR.VIB_DEPTH]: 0.34,
      [AR.VIB_SPREAD]: 0.54,
      [AR.INTONATION]: 0.08,
      [AR.TIGHTNESS]: 0.10,
      [AR.STRING_SET]: 1,   // warm gut/synthetic core — removes metallic steel harshness!
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.20,
      [AR.QUALITY]: 0.22,
      [AR.WIDTH]: 0.90,
    }),
  },
  pizzicato: {
    id: 'pizzicato',
    name: 'Pizzicato Philharmonic Strings (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'cello',
    stageX: 0.12,
    stageDepth: 0.28,
    floor: 36,
    ceiling: 84,
    gain: 3.1,
    tailSec: 1.8,
    buildParams: () => orchestraWithOverrides('arco', 'arco-pizzicato-chamber', {
      [AR.ENSEMBLE]: 3,
      [AR.DEEP]: 0.64,
      [AR.DYNAMICS]: 0.45,
      [AR.INTONATION]: 0.07,
      [AR.TIGHTNESS]: 0.09,
      [AR.RELEASE]: 0.20,
      [AR.QUALITY]: 0.30,
      [AR.WIDTH]: 0.72,
    }),
  },
  spiccato: {
    id: 'spiccato',
    name: 'Spiccato Philharmonic Strings (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: -0.18,
    stageDepth: 0.32,
    floor: 43,
    ceiling: 88,
    gain: 2.9,
    tailSec: 1.6,
    buildParams: () => orchestraWithOverrides('arco', 'arco-spiccato-strings', {
      [AR.QUALITY]: 0.30,
      [AR.ENSEMBLE]: 3,
      [AR.DEEP]: 0.64,
      [AR.DYNAMICS]: 0.44,
      [AR.MOD_DYN]: 0,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_FORCE]: 0.40,
      [AR.BOW_SPEED]: 0.52,
      [AR.ROSIN]: 0.24,
      [AR.INTONATION]: 0.08,
      [AR.TIGHTNESS]: 0.08,
      [AR.VIB_DEPTH]: 0.10,
      [AR.RELEASE]: 0.16,
      [AR.WIDTH]: 0.72,
    }),
  },

  // ── Woodwinds (Mid-Stage Center Risers — Silky Plajah AULOS Principal Woodwinds) ──
  flute: {
    id: 'flute',
    name: 'Principal Silver Flute (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'flute',
    stageX: -0.22,
    stageDepth: 0.46,
    floor: 60, // C4
    ceiling: 91, // G6
    gain: 1.85,
    tailSec: 2.0,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-concert-flute', {
      [AU.DYNAMICS]: 0.42, // clean airy silver tone without overblown chiff distortion
      [AU.MOD_DYN]: 0,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.04,
      [AU.TIGHTNESS]: 0.06,
      [AU.VIB_DEPTH]: 0.26,
      [AU.EMBOUCHURE]: 0.50,
      [AU.TONGUE]: 0.30,
      [AU.PORTAMENTO]: 0.08,
      [AU.LEGATO]: 1,
    }),
  },
  oboe: {
    id: 'oboe',
    name: 'Principal Orchestral Oboe (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'oboe',
    stageX: -0.06,
    stageDepth: 0.48,
    floor: 58, // Bb3
    ceiling: 84, // C6
    gain: 2.4,
    tailSec: 2.0,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-oboe-solo', {
      [AU.DYNAMICS]: 0.40,
      [AU.MOD_DYN]: 0,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.04,
      [AU.TIGHTNESS]: 0.06,
      [AU.REED]: 0.44,
      [AU.EMBOUCHURE]: 0.50,
      [AU.TONGUE]: 0.30,
      [AU.VIB_DEPTH]: 0.22,
      [AU.PORTAMENTO]: 0.08,
      [AU.LEGATO]: 1,
    }),
  },
  clarinet: {
    id: 'clarinet',
    name: 'Principal Clarinet in B♭ (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'clarinet',
    stageX: 0.10,
    stageDepth: 0.50,
    floor: 50, // D3
    ceiling: 84, // C6
    gain: 2.0,
    tailSec: 2.2,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-clarinet-solo', {
      [AU.DYNAMICS]: 0.40,
      [AU.MOD_DYN]: 0,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.04,
      [AU.TIGHTNESS]: 0.06,
      [AU.REED]: 0.40,
      [AU.TONGUE]: 0.28,
      [AU.VIB_DEPTH]: 0.05,
      [AU.PORTAMENTO]: 0.08,
      [AU.LEGATO]: 1,
    }),
  },
  bassoon: {
    id: 'bassoon',
    name: 'Principal Concert Bassoon (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'bassoon',
    stageX: 0.26,
    stageDepth: 0.52,
    floor: 36, // C2
    ceiling: 67, // G4
    gain: 2.0,
    tailSec: 2.2,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-bassoon', {
      [AU.DYNAMICS]: 0.42,
      [AU.MOD_DYN]: 0,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.04,
      [AU.TIGHTNESS]: 0.06,
      [AU.REED]: 0.42,
      [AU.LATTICE]: 0.46,
      [AU.TONGUE]: 0.30,
      [AU.VIB_DEPTH]: 0.12,
      [AU.PORTAMENTO]: 0.08,
      [AU.LEGATO]: 1,
    }),
  },

  // ── Brass (Rear Acoustic Terrace — Clean, Warm, Zero-Wavefold Philharmonic CORNU Sections) ──
  frenchHorn: {
    id: 'frenchHorn',
    name: 'Philharmonic 4-Horn Section in F (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'french-horn',
    stageX: -0.38,
    stageDepth: 0.64,
    floor: 46, // Bb2
    ceiling: 70, // Bb4
    gain: 1.65,
    tailSec: 2.6,
    buildParams: () => orchestraWithOverrides('cornu', 'cornu-solo-horn', {
      [CN.INSTRUMENT]: 5, // French Horn in F
      [CN.ENSEMBLE]: 0,
      [CN.SECTION]: 3,    // 4-Horn Philharmonic section
      [CN.ARTIC]: 1,      // ART_LEGATO -> pl.scoop = 0.0 (zero flat beginner scoop!)
      [CN.DYNAMICS]: 0.36, // sweet orchestral mouth pressure — zero lip-reed overdrive!
      [CN.MOD_DYN]: 0,
      [CN.VEL_SENS]: 0.74,
      [CN.INTONATION]: 0.04,
      [CN.TIGHTNESS]: 0.07,
      [CN.PORTAMENTO]: 0.06,
      [CN.TONGUE]: 0.24,
      [CN.HAND]: 0.54,    // warm velvety golden French horn bell rounding
      [CN.BRASSINESS]: 0.07, // strictly below shockwave wave-folding threshold (zero buzz!)
      [CN.BELL]: 0.38,
      [CN.VIB_DEPTH]: 0.03, // pure straight Vienna/Berlin Philharmonic horn tone
      [CN.QUALITY]: 0.50,
      [CN.WIDTH]: 0.54,
      [CN.LEGATO]: 1,
    }),
  },
  trumpet: {
    id: 'trumpet',
    name: 'Philharmonic Rotary C-Trumpets (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trumpet',
    stageX: 0.16,
    stageDepth: 0.68,
    floor: 58, // Bb3
    ceiling: 80, // G#5
    gain: 2.35,
    tailSec: 2.2,
    buildParams: () => orchestraWithOverrides('cornu', 'cornu-concert-trumpet', {
      [CN.INSTRUMENT]: 3, // Half-conical orchestral cornet/rotary-trumpet bore: far rounder, richer & less buzzy than raw cylindrical sawtooth!
      [CN.ENSEMBLE]: 0,
      [CN.SECTION]: 1,    // 2 Orchestral Trumpets
      [CN.ARTIC]: 1,      // ART_LEGATO -> zero pitch scoop on attack!
      [CN.DYNAMICS]: 0.36, // prevents nl_k shockwave clamping & harsh buzz distortion!
      [CN.MOD_DYN]: 0,
      [CN.VEL_SENS]: 0.74,
      [CN.INTONATION]: 0.04,
      [CN.TIGHTNESS]: 0.06,
      [CN.PORTAMENTO]: 0.05,
      [CN.TONGUE]: 0.24,
      [CN.BRASSINESS]: 0.10, // golden symphonic brass gleam — zero aliased wave-fold buzz!
      [CN.BELL]: 0.40,
      [CN.VIB_DEPTH]: 0.05,
      [CN.QUALITY]: 0.45,
      [CN.WIDTH]: 0.42,
      [CN.LEGATO]: 1,
    }),
  },
  trombone: {
    id: 'trombone',
    name: 'Philharmonic 3-Trombone Section (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trombone',
    stageX: 0.44,
    stageDepth: 0.70,
    floor: 45, // A2
    ceiling: 69, // A4
    gain: 2.35,
    tailSec: 2.4,
    buildParams: () => orchestraWithOverrides('cornu', 'cornu-solo-horn', {
      [CN.INSTRUMENT]: 6, // Tenor trombone
      [CN.ENSEMBLE]: 0,
      [CN.SECTION]: 2,    // 3 Orchestral Trombones
      [CN.ARTIC]: 1,
      [CN.DYNAMICS]: 0.36,
      [CN.MOD_DYN]: 0,
      [CN.VEL_SENS]: 0.74,
      [CN.INTONATION]: 0.04,
      [CN.TIGHTNESS]: 0.07,
      [CN.PORTAMENTO]: 0.05,
      [CN.TONGUE]: 0.24,
      [CN.BRASSINESS]: 0.10,
      [CN.BELL]: 0.38,
      [CN.VIB_DEPTH]: 0.03,
      [CN.QUALITY]: 0.45,
      [CN.WIDTH]: 0.44,
      [CN.LEGATO]: 1,
    }),
  },

  // ── Keyboards & Plucked (LYRA 1926 Steinway & Salzedo Harp + TONOS 1590 Archlute) ──
  concertGrand: {
    id: 'concertGrand',
    name: '1926 Golden-Era Concert Grand (LYRA)',
    section: 'Keyboards & Plucked',
    engine: 'lyra',
    primerId: 'piano',
    stageX: -0.14,
    stageDepth: 0.22,
    floor: 28,
    ceiling: 96,
    gain: 0.76,
    tailSec: 4.5,
    buildParams: () => lyraWithOverrides('lyra-1926-steinway-hall', {
      [LY.BRIGHTNESS]: 0.44,
      [LY.EXCITE_HARD]: 0.38,
      [LY.DECAY]: 0.74,
      [LY.SYMPATHETIC]: 0.68,
      [LY.PEDAL]: 1,
      [LY.WIDTH]: 0.62,
    }),
  },
  fortepiano: {
    id: 'fortepiano',
    name: 'Viennese Fortepiano (LYRA)',
    section: 'Keyboards & Plucked',
    engine: 'lyra',
    primerId: 'piano',
    stageX: -0.12,
    stageDepth: 0.20,
    floor: 36,
    ceiling: 92,
    gain: 0.64,
    tailSec: 3.4,
    buildParams: () => lyraWithOverrides('lyra-studio-grand', {
      [LY.BRIGHTNESS]: 0.54,
      [LY.EXCITE_HARD]: 0.44,
      [LY.DECAY]: 0.54, // faster wooden-frame classical clarity
      [LY.BODY]: 0.68,
      [LY.HERITAGE_AGE]: 0.88,
      [LY.SYMPATHETIC]: 0.48,
      [LY.PEDAL]: 0,
      [LY.WIDTH]: 0.50,
    }),
  },
  harpsichord: {
    id: 'harpsichord',
    name: 'Baroque Plucked Continuo (TONOS)',
    section: 'Keyboards & Plucked',
    engine: 'tonos',
    primerId: 'harpsichord',
    stageX: 0.04,
    stageDepth: 0.36,
    floor: 36,
    ceiling: 89,
    gain: 1.9,
    tailSec: 2.2,
    buildParams: () => tonosWithOverrides('tonos-lute-tastiera-bright', {
      [TN.POSITION]: 0.20,
      [TN.HARDNESS]: 0.56,
      [TN.BODY]: 0.68,
      [TN.DAMPING]: 0.52,
      [TN.HERITAGE_AGE]: 0.90,
    }),
  },
  pedalHarp: {
    id: 'pedalHarp',
    name: 'Salzedo Grand Pedal Harp (LYRA)',
    section: 'Keyboards & Plucked',
    engine: 'lyra',
    primerId: 'harp',
    stageX: -0.68,
    stageDepth: 0.46,
    floor: 36,
    ceiling: 91,
    gain: 0.74,
    tailSec: 4.2,
    buildParams: () => lyraWithOverrides('lyra-orchestral-pedal-harp', {
      [LY.BRIGHTNESS]: 0.48,
      [LY.EXCITE_HARD]: 0.34,
      [LY.DECAY]: 0.78,
      [LY.SYMPATHETIC]: 0.72,
      [LY.WIDTH]: 0.68,
    }),
  },
  lute: {
    id: 'lute',
    name: '1590 Venetian Gut Archlute (TONOS)',
    section: 'Keyboards & Plucked',
    engine: 'tonos',
    primerId: 'guitar',
    stageX: -0.08,
    stageDepth: 0.22,
    floor: 40,
    ceiling: 82,
    gain: 2.1,
    tailSec: 2.6,
    buildParams: () => tonosWithOverrides('tonos-venice-1590-archlute', {
      [TN.POSITION]: 0.54,
      [TN.HARDNESS]: 0.32,
      [TN.BODY]: 0.70,
      [TN.DAMPING]: 0.54,
      [TN.HERITAGE_AGE]: 0.88,
    }),
  },

  // ── Orchestral Percussion (Rear Center-Left Terrace — Real Plajah SOMA Timpani) ──
  timpani: {
    id: 'timpani',
    name: '1890 Leipzig Calfskin Timpani (SOMA)',
    section: 'Percussion',
    engine: 'soma',
    primerId: 'timpani',
    stageX: -0.10,
    stageDepth: 0.88,
    floor: 36, // C2
    ceiling: 55, // G3
    gain: 0.72,
    tailSec: 3.4,
    buildParams: () => somaWithOverrides('timpani-1890-leipzig-calf', {
      [SM.STRIKER_TYPE]: 0, // wool felt mallets
      [SM.STRIKER_HARDNESS]: 0.36,
      [SM.MEMBRANE_DAMP_HF]: 0.52,
      [SM.HERITAGE_AGE]: 0.84,
    }),
  },
};

export const ALL_OPUS_RIG_IDS = Object.keys(OPUS_RIGS) as OpusRigId[];

/** Fold any pitch cleanly into the acoustic instrument's playable compass without leaving pitch class. */
export function fitPitchToRig(midi: number, rigId: OpusRigId): number {
  const { floor, ceiling } = OPUS_RIGS[rigId];
  let n = Math.round(midi);
  while (n < floor) n += 12;
  while (n > ceiling) n -= 12;
  return Math.max(floor, Math.min(ceiling, n));
}
