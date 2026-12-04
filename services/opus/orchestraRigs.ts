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
import { clavisEngineParams, newClavisPatch } from '../melos/instruments/clavis/patch';
import { CL, RV as CLAVIS_RV } from '../melos/instruments/clavis/params';
import { orchestraEngineParams, newOrchestraPatch } from '../melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../melos/instruments/orchestra/presets';
import { AR, AU, CN, MT, CH, RV as ORC_RV, type OrchestraFamily } from '../melos/instruments/orchestra/params';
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
  section: 'Strings' | 'Woodwinds' | 'Brass' | 'Keyboards & Plucked' | 'Percussion' | 'Chorus';
  engine: 'arco' | 'aulos' | 'cornu' | 'clavis' | 'lyra' | 'tonos' | 'soma' | 'metallon' | 'chorus';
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

function clavisWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const base = clavisEngineParams(newClavisPatch(presetId));
  const map = new Map<number, number>(base);
  map.set(CLAVIS_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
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
  // ── Strings (Front Semi-Circle — 3D-CT Cremonese Stradivari/Guarneri LYRA + Un-Chorused Physical ARCO) ──
  violin1: {
    id: 'violin1',
    name: '1st Violins · 1715 Cremonese Stradivari (LYRA)',
    section: 'Strings',
    engine: 'lyra',
    primerId: 'violin',
    stageX: -0.62,
    stageDepth: 0.22,
    floor: 55, // G3
    ceiling: 93, // A6
    gain: 0.62,
    tailSec: 2.4,
    buildParams: (opts) => lyraWithOverrides('lyra-1715-cremona-titian', {
      [LY.BODY]: 0.86,
      [LY.BRIGHTNESS]: opts?.articulation === 'sul-tasto' ? 0.34 : 0.46,
      [LY.TONE]: 0.46,
      [LY.ATTACK]: opts?.articulation === 'spiccato' ? 0.14 : 0.34,
      [LY.NOISE]: 0.32,      // real horsehair rosin whisper
      [LY.VIB_DEPTH]: opts?.chamber ? 0.32 : 0.36,
      [LY.VIB_DELAY]: 0.38,
      [LY.HERITAGE_AGE]: 0.72,
      [LY.CRAFT_CHARACTER]: 0.76,
      [LY.SYMPATHETIC]: 0.42,
      [LY.LEGATO]: 1,
      [LY.WIDTH]: opts?.chamber ? 0.36 : 0.56,
    }),
  },
  violin2: {
    id: 'violin2',
    name: '2nd Violins · Abbey Scoring Ensemble (LYRA)',
    section: 'Strings',
    engine: 'lyra',
    primerId: 'violin',
    stageX: -0.32,
    stageDepth: 0.32,
    floor: 55, // G3
    ceiling: 88, // E6
    gain: 0.54,
    tailSec: 2.4,
    buildParams: (opts) => lyraWithOverrides('lyra-cinematic-quartet-swell', {
      [LY.BODY]: 0.82,
      [LY.BRIGHTNESS]: 0.42,
      [LY.TONE]: 0.44,
      [LY.ATTACK]: 0.38,
      [LY.NOISE]: 0.28,
      [LY.VIB_DEPTH]: 0.32,
      [LY.VIB_DELAY]: 0.42,
      [LY.HERITAGE_AGE]: 0.66,
      [LY.SYMPATHETIC]: 0.36,
      [LY.LEGATO]: 1,
      [LY.WIDTH]: opts?.chamber ? 0.34 : 0.58,
    }),
  },
  viola: {
    id: 'viola',
    name: 'Violas · Brahms Orchestral Viola (LYRA)',
    section: 'Strings',
    engine: 'lyra',
    primerId: 'viola',
    stageX: 0.18,
    stageDepth: 0.34,
    floor: 48, // C3
    ceiling: 79, // G5
    gain: 0.54,
    tailSec: 2.4,
    buildParams: (opts) => lyraWithOverrides('lyra-viola-orchestral', {
      [LY.BODY]: 0.84,
      [LY.BRIGHTNESS]: 0.40,
      [LY.TONE]: 0.42,
      [LY.ATTACK]: 0.36,
      [LY.NOISE]: 0.28,
      [LY.VIB_DEPTH]: 0.32,
      [LY.VIB_DELAY]: 0.40,
      [LY.HERITAGE_AGE]: 0.68,
      [LY.SYMPATHETIC]: 0.38,
      [LY.LEGATO]: 1,
      [LY.WIDTH]: opts?.chamber ? 0.34 : 0.54,
    }),
  },
  cello: {
    id: 'cello',
    name: 'Cellos · 1734 Cremonese Guarneri (LYRA)',
    section: 'Strings',
    engine: 'lyra',
    primerId: 'cello',
    stageX: 0.54,
    stageDepth: 0.26,
    floor: 36, // C2
    ceiling: 74, // D5
    gain: 0.60,
    tailSec: 2.6,
    buildParams: (opts) => lyraWithOverrides('lyra-1734-guarneri-cello', {
      [LY.BODY]: 0.88,
      [LY.BRIGHTNESS]: 0.40,
      [LY.TONE]: 0.44,
      [LY.ATTACK]: 0.36,
      [LY.NOISE]: 0.28,
      [LY.VIB_DEPTH]: opts?.chamber ? 0.34 : 0.38,
      [LY.VIB_DELAY]: 0.38,
      [LY.HERITAGE_AGE]: 0.76,
      [LY.CRAFT_CHARACTER]: 0.78,
      [LY.SYMPATHETIC]: 0.44,
      [LY.LEGATO]: 1,
      [LY.WIDTH]: opts?.chamber ? 0.38 : 0.58,
    }),
  },
  contrabass: {
    id: 'contrabass',
    name: 'Double Basses Section (ARCO Deep Body)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'double-bass',
    stageX: 0.72,
    stageDepth: 0.58,
    floor: 28, // E1
    ceiling: 55, // G3
    gain: 2.65,
    tailSec: 2.5,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-contrabass-dark', {
      [AR.INSTRUMENT]: 3,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: opts?.chamber ? 0 : 1, // 2 real independent physical basses (zero ArcoRack LFO chorus + >=2x RTF!)
      [AR.ARTIC]: opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.90,
      [AR.BODY]: 0.76,
      [AR.DYNAMICS]: 0.62,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_POS]: 0.42,
      [AR.BOW_FORCE]: 0.46,
      [AR.ROSIN]: 0.26,
      [AR.INTONATION]: opts?.chamber ? 0.04 : 0.09,
      [AR.TIGHTNESS]: opts?.chamber ? 0.06 : 0.10,
      [AR.LEGATO]: 1,
      [AR.RELEASE]: 0.28,
      [AR.QUALITY]: 0.24,
      [AR.WIDTH]: 0.48,
    }),
  },
  stringQuartet: {
    id: 'stringQuartet',
    name: 'Chamber String Quartet (ARCO Deep Body)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: 0.0,
    stageDepth: 0.26,
    floor: 36,
    ceiling: 88,
    gain: 2.35,
    tailSec: 2.5,
    buildParams: () => orchestraWithOverrides('arco', 'arco-string-quartet', {
      [AR.ENSEMBLE]: 1, // Pure physical String Quartet (zero LFO chorus!)
      [AR.SECTION]: 1,
      [AR.DEEP]: 0.90,
      [AR.BODY]: 0.74,
      [AR.DYNAMICS]: 0.62,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.86,
      [AR.BOW_POS]: 0.44,
      [AR.BOW_FORCE]: 0.46,
      [AR.ROSIN]: 0.26,
      [AR.VIB_DEPTH]: 0.36,
      [AR.VIB_SPREAD]: 0.52,
      [AR.INTONATION]: 0.06,
      [AR.TIGHTNESS]: 0.08,
      [AR.STRING_SET]: 1,
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.24,
      [AR.QUALITY]: 0.40,
      [AR.WIDTH]: 0.76,
    }),
  },
  stringOrchestra: {
    id: 'stringOrchestra',
    name: 'Philharmonic String Ensemble (ARCO Deep Body)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: 0.0,
    stageDepth: 0.36,
    floor: 28,
    ceiling: 90,
    gain: 2.15,
    tailSec: 2.5,
    buildParams: () => orchestraWithOverrides('arco', 'arco-full-strings', {
      [AR.ENSEMBLE]: 2,     // String Quintet (5-part Cremonese deep bodies, zero ArcoRack LFO synth chorus!)
      [AR.SECTION]: 2,
      [AR.DEEP]: 0.92,
      [AR.BODY]: 0.76,
      [AR.DYNAMICS]: 0.64,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.86,
      [AR.BOW_POS]: 0.44,
      [AR.BOW_FORCE]: 0.46,
      [AR.ROSIN]: 0.26,
      [AR.VIB_DEPTH]: 0.40,
      [AR.VIB_SPREAD]: 0.62,
      [AR.INTONATION]: 0.11,
      [AR.TIGHTNESS]: 0.12,
      [AR.STRING_SET]: 1,
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.24,
      [AR.QUALITY]: 0.36,   // Independent physical bowed players (zero LFO ensemble swirl + >=2x RTF!)
      [AR.WIDTH]: 0.84,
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
    gain: 2.65,
    tailSec: 1.9,
    buildParams: () => orchestraWithOverrides('arco', 'arco-pizzicato-chamber', {
      [AR.ENSEMBLE]: 2,
      [AR.DEEP]: 0.78,
      [AR.DYNAMICS]: 0.58,
      [AR.INTONATION]: 0.06,
      [AR.TIGHTNESS]: 0.08,
      [AR.RELEASE]: 0.22,
      [AR.QUALITY]: 0.45,
      [AR.WIDTH]: 0.68,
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
    gain: 2.50,
    tailSec: 1.7,
    buildParams: () => orchestraWithOverrides('arco', 'arco-spiccato-strings', {
      [AR.QUALITY]: 0.45,
      [AR.ENSEMBLE]: 2,
      [AR.DEEP]: 0.78,
      [AR.DYNAMICS]: 0.58,
      [AR.MOD_DYN]: 0,
      [AR.VEL_SENS]: 0.84,
      [AR.BOW_FORCE]: 0.48,
      [AR.BOW_SPEED]: 0.56,
      [AR.ROSIN]: 0.28,
      [AR.INTONATION]: 0.07,
      [AR.TIGHTNESS]: 0.08,
      [AR.VIB_DEPTH]: 0.10,
      [AR.RELEASE]: 0.18,
      [AR.WIDTH]: 0.68,
    }),
  },

  // ── Woodwinds (Mid-Stage Center Risers — Pitch-Pure AULOS Flutes/Clarinets/Bassoons + LYRA Double Reeds) ──
  piccolo: {
    id: 'piccolo',
    name: 'Orchestral Piccolo (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'piccolo',
    stageX: -0.32,
    stageDepth: 0.48,
    floor: 74, // D5
    ceiling: 103, // G7
    gain: 1.55,
    tailSec: 2.0,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-concert-flute', {
      [AU.INSTRUMENT]: 1, // Piccolo
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: 0,
      [AU.DYNAMICS]: 0.64,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.05,
      [AU.TIGHTNESS]: 0.08,
      [AU.VIB_DEPTH]: 0.24,
      [AU.EMBOUCHURE]: 0.60,
      [AU.TONGUE]: 0.36,
      [AU.PORTAMENTO]: 0.06,
      [AU.LEGATO]: 1,
    }),
  },
  flute: {
    id: 'flute',
    name: 'Orchestral Flutes (2 Desks · AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'flute',
    stageX: -0.22,
    stageDepth: 0.48,
    floor: 60, // C4
    ceiling: 91, // G6
    gain: 1.75,
    tailSec: 2.2,
    buildParams: (opts) => orchestraWithOverrides('aulos', 'aulos-concert-flute', {
      [AU.INSTRUMENT]: 0,
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: opts?.chamber ? 0 : 1, // 2 Flutes in orchestral works, principal soloist in chamber!
      [AU.DYNAMICS]: 0.66,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: opts?.chamber ? 0.04 : 0.10,
      [AU.TIGHTNESS]: opts?.chamber ? 0.06 : 0.11,
      [AU.VIB_DEPTH]: 0.30,
      [AU.EMBOUCHURE]: 0.62,
      [AU.TONGUE]: 0.32,
      [AU.PORTAMENTO]: 0.08,
      [AU.QUALITY]: 0.62,
      [AU.WIDTH]: 0.42,
      [AU.LEGATO]: 1,
    }),
  },
  oboe: {
    id: 'oboe',
    name: 'London Symphony Principal Oboe (LYRA Double Reed)',
    section: 'Woodwinds',
    engine: 'lyra',
    primerId: 'oboe',
    stageX: -0.06,
    stageDepth: 0.50,
    floor: 58, // Bb3
    ceiling: 84, // C6
    gain: 0.56,
    tailSec: 2.2,
    buildParams: () => lyraWithOverrides('lyra-oboe-pastoral-solo', {
      [LY.BODY]: 0.80,
      [LY.BRIGHTNESS]: 0.48,
      [LY.TONE]: 0.48,
      [LY.ATTACK]: 0.24,
      [LY.NOISE]: 0.26,
      [LY.VIB_DEPTH]: 0.28,
      [LY.VIB_DELAY]: 0.36,
      [LY.HERITAGE_AGE]: 0.58,
      [LY.LEGATO]: 1,
    }),
  },
  englishHorn: {
    id: 'englishHorn',
    name: 'Pastoral Cor Anglais (LYRA Double Reed)',
    section: 'Woodwinds',
    engine: 'lyra',
    primerId: 'oboe',
    stageX: 0.02,
    stageDepth: 0.52,
    floor: 52, // E3
    ceiling: 79, // G5
    gain: 0.58,
    tailSec: 2.4,
    buildParams: () => lyraWithOverrides('lyra-english-horn-chamber', {
      [LY.BODY]: 0.84,
      [LY.BRIGHTNESS]: 0.44,
      [LY.TONE]: 0.44,
      [LY.ATTACK]: 0.28,
      [LY.NOISE]: 0.24,
      [LY.VIB_DEPTH]: 0.30,
      [LY.VIB_DELAY]: 0.38,
      [LY.HERITAGE_AGE]: 0.64,
      [LY.LEGATO]: 1,
    }),
  },
  clarinet: {
    id: 'clarinet',
    name: 'Orchestral Clarinets in B♭ (2 Desks · AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'clarinet',
    stageX: 0.12,
    stageDepth: 0.52,
    floor: 50, // D3
    ceiling: 84, // C6
    gain: 1.85,
    tailSec: 2.4,
    buildParams: (opts) => orchestraWithOverrides('aulos', 'aulos-clarinet-solo', {
      [AU.INSTRUMENT]: 5,
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: opts?.chamber ? 0 : 1, // 2 Clarinets in orchestra
      [AU.DYNAMICS]: 0.66,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: opts?.chamber ? 0.04 : 0.09,
      [AU.TIGHTNESS]: opts?.chamber ? 0.06 : 0.10,
      [AU.REED]: 0.54,
      [AU.TONGUE]: 0.30,
      [AU.VIB_DEPTH]: 0.08,
      [AU.PORTAMENTO]: 0.09,
      [AU.QUALITY]: 0.62,
      [AU.WIDTH]: 0.40,
      [AU.LEGATO]: 1,
    }),
  },
  bassClarinet: {
    id: 'bassClarinet',
    name: 'Orchestral Bass Clarinet (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'clarinet',
    stageX: 0.20,
    stageDepth: 0.56,
    floor: 36, // C2
    ceiling: 69, // A4
    gain: 2.05,
    tailSec: 2.4,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-clarinet-solo', {
      [AU.INSTRUMENT]: 6, // Bass clarinet
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: 0,
      [AU.DYNAMICS]: 0.66,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.05,
      [AU.TIGHTNESS]: 0.08,
      [AU.REED]: 0.52,
      [AU.TONGUE]: 0.28,
      [AU.VIB_DEPTH]: 0.06,
      [AU.PORTAMENTO]: 0.09,
      [AU.LEGATO]: 1,
    }),
  },
  bassoon: {
    id: 'bassoon',
    name: 'Orchestral Bassoons (2 Desks · AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'bassoon',
    stageX: 0.28,
    stageDepth: 0.54,
    floor: 36, // C2
    ceiling: 67, // G4
    gain: 1.90,
    tailSec: 2.4,
    buildParams: (opts) => orchestraWithOverrides('aulos', 'aulos-bassoon', {
      [AU.INSTRUMENT]: 7,
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: opts?.chamber ? 0 : 1, // 2 Bassoons in orchestra
      [AU.DYNAMICS]: 0.66,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: opts?.chamber ? 0.04 : 0.10,
      [AU.TIGHTNESS]: opts?.chamber ? 0.06 : 0.10,
      [AU.REED]: 0.56,
      [AU.LATTICE]: 0.52,
      [AU.TONGUE]: 0.30,
      [AU.VIB_DEPTH]: 0.16,
      [AU.PORTAMENTO]: 0.08,
      [AU.QUALITY]: 0.62,
      [AU.WIDTH]: 0.40,
      [AU.LEGATO]: 1,
    }),
  },
  contrabassoon: {
    id: 'contrabassoon',
    name: 'Orchestral Contrabassoon (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'bassoon',
    stageX: 0.38,
    stageDepth: 0.58,
    floor: 24, // C1
    ceiling: 52, // E3
    gain: 2.05,
    tailSec: 2.5,
    buildParams: () => orchestraWithOverrides('aulos', 'aulos-bassoon', {
      [AU.INSTRUMENT]: 8, // Contrabassoon
      [AU.ENSEMBLE]: 0,
      [AU.SECTION]: 0,
      [AU.DYNAMICS]: 0.68,
      [AU.MOD_DYN]: 1,
      [AU.VEL_SENS]: 0.80,
      [AU.INTONATION]: 0.06,
      [AU.TIGHTNESS]: 0.09,
      [AU.REED]: 0.54,
      [AU.LATTICE]: 0.50,
      [AU.TONGUE]: 0.28,
      [AU.VIB_DEPTH]: 0.08,
      [AU.LEGATO]: 1,
    }),
  },

  // ── Brass (Rear Acoustic Terrace — Rich Lip-Reed Flared-Bell Symphonic Brass / LYRA) ──
  frenchHorn: {
    id: 'frenchHorn',
    name: 'Philharmonic French Horns in F (LYRA Cuivré)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'french-horn',
    stageX: -0.40,
    stageDepth: 0.68,
    floor: 46, // Bb2
    ceiling: 70, // Bb4
    gain: 0.54,
    tailSec: 2.8,
    buildParams: () => lyraWithOverrides('lyra-heroic-cuivre-horns', {
      [LY.BODY]: 0.86,
      [LY.BRIGHTNESS]: 0.44,
      [LY.TONE]: 0.46,
      [LY.ATTACK]: 0.34,
      [LY.NOISE]: 0.24,
      [LY.VIB_DEPTH]: 0.12,
      [LY.HERITAGE_AGE]: 0.60,
      [LY.LEGATO]: 1,
    }),
  },
  piccoloTrumpet: {
    id: 'piccoloTrumpet',
    name: 'Baroque Piccolo Trumpet (LYRA Brass)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'trumpet',
    stageX: 0.08,
    stageDepth: 0.70,
    floor: 64, // E4
    ceiling: 89, // F6
    gain: 0.48,
    tailSec: 2.2,
    buildParams: () => lyraWithOverrides('lyra-trumpet-symphonic-fanfare', {
      [LY.BODY]: 0.78,
      [LY.BRIGHTNESS]: 0.56,
      [LY.TONE]: 0.54,
      [LY.ATTACK]: 0.20,
      [LY.NOISE]: 0.20,
      [LY.VIB_DEPTH]: 0.16,
      [LY.LEGATO]: 1,
    }),
  },
  trumpet: {
    id: 'trumpet',
    name: 'Philharmonic Orchestral Trumpet in C (LYRA Brass)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'trumpet',
    stageX: 0.16,
    stageDepth: 0.72,
    floor: 58, // Bb3
    ceiling: 80, // G#5
    gain: 0.52,
    tailSec: 2.4,
    buildParams: () => lyraWithOverrides('lyra-trumpet-symphonic-fanfare', {
      [LY.BODY]: 0.82,
      [LY.BRIGHTNESS]: 0.52,
      [LY.TONE]: 0.50,
      [LY.ATTACK]: 0.24,
      [LY.NOISE]: 0.22,
      [LY.VIB_DEPTH]: 0.14,
      [LY.HERITAGE_AGE]: 0.54,
      [LY.LEGATO]: 1,
    }),
  },
  trombone: {
    id: 'trombone',
    name: 'Philharmonic Tenor Trombones (LYRA Brass)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'trombone',
    stageX: 0.42,
    stageDepth: 0.74,
    floor: 45, // A2
    ceiling: 69, // A4
    gain: 0.56,
    tailSec: 2.6,
    buildParams: () => lyraWithOverrides('lyra-trombone-chorale', {
      [LY.BODY]: 0.86,
      [LY.BRIGHTNESS]: 0.46,
      [LY.TONE]: 0.46,
      [LY.ATTACK]: 0.28,
      [LY.NOISE]: 0.22,
      [LY.VIB_DEPTH]: 0.10,
      [LY.HERITAGE_AGE]: 0.58,
      [LY.LEGATO]: 1,
    }),
  },
  bassTrombone: {
    id: 'bassTrombone',
    name: 'Orchestral Bass Trombone (LYRA Brass)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'trombone',
    stageX: 0.56,
    stageDepth: 0.76,
    floor: 34, // Bb1
    ceiling: 58, // Bb3
    gain: 0.58,
    tailSec: 2.8,
    buildParams: () => lyraWithOverrides('lyra-trombone-chorale', {
      [LY.BODY]: 0.88,
      [LY.BRIGHTNESS]: 0.42,
      [LY.TONE]: 0.42,
      [LY.ATTACK]: 0.30,
      [LY.NOISE]: 0.22,
      [LY.VIB_DEPTH]: 0.08,
      [LY.LEGATO]: 1,
    }),
  },
  tuba: {
    id: 'tuba',
    name: 'Symphonic Contrabass Tuba (LYRA Brass)',
    section: 'Brass',
    engine: 'lyra',
    primerId: 'tuba',
    stageX: 0.68,
    stageDepth: 0.78,
    floor: 28, // E1
    ceiling: 55, // G3
    gain: 0.62,
    tailSec: 2.9,
    buildParams: () => lyraWithOverrides('lyra-tuba-brass-quintet', {
      [LY.BODY]: 0.88,
      [LY.BRIGHTNESS]: 0.38,
      [LY.TONE]: 0.40,
      [LY.ATTACK]: 0.32,
      [LY.NOISE]: 0.20,
      [LY.VIB_DEPTH]: 0.06,
      [LY.LEGATO]: 1,
    }),
  },

  // ── Keyboards & Plucked (CLAVIS Concert Grand/Fortepiano/Harpsichord/Pipe Organ + LYRA Harp + TONOS Archlute) ──
  concertGrand: {
    id: 'concertGrand',
    name: '1926 Concert Grand D (CLAVIS)',
    section: 'Keyboards & Plucked',
    engine: 'clavis',
    primerId: 'piano',
    stageX: -0.14,
    stageDepth: 0.22,
    floor: 21,
    ceiling: 108,
    gain: 1.24,
    tailSec: 4.5,
    buildParams: () => clavisWithOverrides('concert-grand-d', {
      [CL.ENGINE]: 0,
      [CL.MODEL]: 0,       // 9-ft Steinway Concert Grand D with dual-layer wool felt & Sitka spruce soundboard!
      [CL.HAMMER]: 0.56,
      [CL.BRIGHTNESS]: 0.60,
      [CL.DECAY]: 0.80,
      [CL.BODY]: 0.84,
      [CL.LID]: 0.90,
      [CL.UNISON]: 0.42,
      [CL.INHARM]: 0.44,
      [CL.SYMPATHETIC]: 0.84,
      [CL.PEDAL]: 0,       // dynamically pedaled via syncopated half-pedal in OpusRendererCore!
      [CL.DUPLEX]: 0.46,
      [CL.KEY_NOISE]: 0.58,
      [CL.AGE]: 0.24,
      [CL.VEL_SENS]: 0.88,
      [CL.WIDTH]: 0.66,
    }),
  },
  fortepiano: {
    id: 'fortepiano',
    name: '1790 Viennese Fortepiano (CLAVIS)',
    section: 'Keyboards & Plucked',
    engine: 'clavis',
    primerId: 'piano',
    stageX: -0.12,
    stageDepth: 0.20,
    floor: 36,
    ceiling: 92,
    gain: 1.20,
    tailSec: 3.4,
    buildParams: () => clavisWithOverrides('viennese-fortepiano', {
      [CL.ENGINE]: 0,
      [CL.MODEL]: 4,
      [CL.HAMMER]: 0.62,
      [CL.BRIGHTNESS]: 0.64,
      [CL.DECAY]: 0.54,
      [CL.BODY]: 0.70,
      [CL.LID]: 0.82,
      [CL.SYMPATHETIC]: 0.48,
      [CL.PEDAL]: 0,
      [CL.WIDTH]: 0.54,
    }),
  },
  harpsichord: {
    id: 'harpsichord',
    name: 'Flemish Double Harpsichord (CLAVIS)',
    section: 'Keyboards & Plucked',
    engine: 'clavis',
    primerId: 'harpsichord',
    stageX: 0.04,
    stageDepth: 0.36,
    floor: 36,
    ceiling: 89,
    gain: 1.15,
    tailSec: 2.4,
    buildParams: () => clavisWithOverrides('flemish-harpsichord', {
      [CL.ENGINE]: 0,
      [CL.MODEL]: 7,
      [CL.HAMMER]: 0.74,
      [CL.BRIGHTNESS]: 0.76,
      [CL.DECAY]: 0.44,
      [CL.BODY]: 0.66,
      [CL.LID]: 0.90,
      [CL.PEDAL]: 0,
      [CL.WIDTH]: 0.56,
    }),
  },
  pipeOrgan: {
    id: 'pipeOrgan',
    name: 'Cathedral Grand Pipe Organ (CLAVIS)',
    section: 'Keyboards & Plucked',
    engine: 'clavis',
    primerId: 'pipe-organ',
    stageX: 0.0,
    stageDepth: 0.86,
    floor: 28,
    ceiling: 96,
    gain: 1.12,
    tailSec: 3.8,
    buildParams: () => clavisWithOverrides('cathedral-grand-tutti', {
      [CL.ENGINE]: 1,
      [CL.MODEL]: 0,
      [CL.WIDTH]: 0.86,
      [CL.SWELL]: 0.90,
    }),
  },
  celesta: {
    id: 'celesta',
    name: 'Mustel Orchestral Celesta (CLAVIS)',
    section: 'Keyboards & Plucked',
    engine: 'clavis',
    primerId: 'piano',
    stageX: -0.52,
    stageDepth: 0.52,
    floor: 60, // C4
    ceiling: 108, // C8
    gain: 1.25,
    tailSec: 3.2,
    buildParams: () => clavisWithOverrides('concert-grand-d', {
      [CL.ENGINE]: 0,
      [CL.MODEL]: 8, // Felt-struck steel plates over birch box resonators!
      [CL.HAMMER]: 0.42,
      [CL.BRIGHTNESS]: 0.64,
      [CL.DECAY]: 0.74,
      [CL.BODY]: 0.55,
      [CL.LID]: 0.88,
      [CL.KEY_NOISE]: 0.18,
      [CL.WIDTH]: 0.58,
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
    gain: 0.72,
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
    gain: 1.95,
    tailSec: 2.6,
    buildParams: () => tonosWithOverrides('tonos-venice-1590-archlute', {
      [TN.POSITION]: 0.54,
      [TN.HARDNESS]: 0.32,
      [TN.BODY]: 0.70,
      [TN.DAMPING]: 0.54,
      [TN.HERITAGE_AGE]: 0.88,
    }),
  },

  // ── Orchestral Percussion & Metals (Rear Acoustic Terrace — SOMA, CLAVIS & METALLON) ──
  timpani: {
    id: 'timpani',
    name: '1890 Leipzig Calfskin Timpani (SOMA)',
    section: 'Percussion',
    engine: 'soma',
    primerId: 'timpani',
    stageX: -0.10,
    stageDepth: 0.86,
    floor: 36, // C2
    ceiling: 55, // G3
    gain: 0.68,
    tailSec: 3.4,
    buildParams: () => somaWithOverrides('timpani-1890-leipzig-calf', {
      [SM.STRIKER_TYPE]: 0, // wool felt mallets
      [SM.STRIKER_HARDNESS]: 0.36,
      [SM.MEMBRANE_DAMP_HF]: 0.52,
      [SM.HERITAGE_AGE]: 0.84,
    }),
  },
  granCassa: {
    id: 'granCassa',
    name: '36" Symphonic Gran Cassa Bass Drum (SOMA)',
    section: 'Percussion',
    engine: 'soma',
    primerId: 'timpani',
    stageX: -0.44,
    stageDepth: 0.90,
    floor: 24,
    ceiling: 42,
    gain: 0.78,
    tailSec: 3.8,
    buildParams: () => somaWithOverrides('concert-gran-cassa', {
      [SM.STRIKER_TYPE]: 0,
      [SM.STRIKER_HARDNESS]: 0.24,
      [SM.MEMBRANE_DAMP_HF]: 0.62,
      [SM.HERITAGE_AGE]: 0.80,
    }),
  },
  concertSnare: {
    id: 'concertSnare',
    name: 'Orchestral Concert Field Snare (SOMA)',
    section: 'Percussion',
    engine: 'soma',
    primerId: 'snare-drum',
    stageX: 0.22,
    stageDepth: 0.88,
    floor: 48,
    ceiling: 72,
    gain: 0.62,
    tailSec: 1.6,
    buildParams: () => somaWithOverrides('orchestral-field-snare', {
      [SM.STRIKER_HARDNESS]: 0.58,
    }),
  },
  glockenspiel: {
    id: 'glockenspiel',
    name: 'Orchestral Glockenspiel & Chimes (CLAVIS)',
    section: 'Percussion',
    engine: 'clavis',
    primerId: 'vibraphone',
    stageX: -0.56,
    stageDepth: 0.82,
    floor: 72, // C5
    ceiling: 108, // C8
    gain: 1.15,
    tailSec: 3.0,
    buildParams: () => clavisWithOverrides('concert-grand-d', {
      [CL.ENGINE]: 0,
      [CL.MODEL]: 8, // Hard brass-mallet orchestral steel bars
      [CL.HAMMER]: 0.88,
      [CL.BRIGHTNESS]: 0.86,
      [CL.DECAY]: 0.72,
      [CL.BODY]: 0.32,
      [CL.LID]: 1.0,
      [CL.KEY_NOISE]: 0.14,
      [CL.WIDTH]: 0.52,
    }),
  },
  cymbals: {
    id: 'cymbals',
    name: 'Viennese Piatti & Suspended Cymbals (METALLON)',
    section: 'Percussion',
    engine: 'metallon',
    primerId: 'cymbals',
    stageX: -0.32,
    stageDepth: 0.90,
    floor: 48,
    ceiling: 84,
    gain: 0.82,
    tailSec: 4.8,
    buildParams: (opts) => [
      [ORC_RV.MIX, 0],
      [MT.ENABLE, 1],
      [MT.MODEL, opts?.articulation === 'tremolo' ? 1 : 0], // 0=Piatti Crash, 1=Suspended Swell/Roll
      [MT.SIZE, 0.54],
      [MT.BRIGHT, 0.60],
      [MT.DECAY, 0.66],
      [MT.SHIMMER, 0.74],
      [MT.MALLET, opts?.articulation === 'tremolo' ? 0.32 : 0.62],
      [MT.ROLL, opts?.articulation === 'tremolo' ? 1 : 0],
      [MT.CHOKE, 0],
      [MT.WIDTH, 0.78],
    ],
  },
  tamTam: {
    id: 'tamTam',
    name: '36" Symphonic Tam-Tam Concert Gong (METALLON)',
    section: 'Percussion',
    engine: 'metallon',
    primerId: 'cymbals',
    stageX: 0.48,
    stageDepth: 0.92,
    floor: 36,
    ceiling: 64,
    gain: 0.92,
    tailSec: 7.5,
    buildParams: () => [
      [ORC_RV.MIX, 0],
      [MT.ENABLE, 1],
      [MT.MODEL, 2], // 36" Symphonic Tam-Tam with delayed Von Kármán bronze cascade!
      [MT.SIZE, 0.72],
      [MT.BRIGHT, 0.52],
      [MT.DECAY, 0.80],
      [MT.SHIMMER, 0.84],
      [MT.MALLET, 0.34],
      [MT.ROLL, 0],
      [MT.CHOKE, 0],
      [MT.WIDTH, 0.84],
    ],
  },
  triangle: {
    id: 'triangle',
    name: 'Forged Orchestral Steel Triangle (METALLON)',
    section: 'Percussion',
    engine: 'metallon',
    primerId: 'cymbals',
    stageX: 0.34,
    stageDepth: 0.84,
    floor: 72,
    ceiling: 108,
    gain: 0.74,
    tailSec: 2.8,
    buildParams: () => [
      [ORC_RV.MIX, 0],
      [MT.ENABLE, 1],
      [MT.MODEL, 3], // Hand-forged steel triangle
      [MT.SIZE, 0.45],
      [MT.BRIGHT, 0.74],
      [MT.DECAY, 0.62],
      [MT.SHIMMER, 0.25],
      [MT.MALLET, 0.82],
      [MT.ROLL, 0],
      [MT.CHOKE, 0],
      [MT.WIDTH, 0.52],
    ],
  },

  // ── Symphonic Chorus (Elevated Rear Choir Loft — Physical SATB Concert Choir / CHORUS) ──
  symphonicChoir: {
    id: 'symphonicChoir',
    name: 'Philharmonic SATB Concert Chorus (CHORUS)',
    section: 'Chorus',
    engine: 'chorus',
    primerId: 'soprano',
    stageX: 0.0,
    stageDepth: 0.92,
    floor: 40, // E2 Bass
    ceiling: 81, // A5 Soprano
    gain: 1.55,
    tailSec: 2.8,
    buildParams: () => [
      [ORC_RV.MIX, 0],
      [CH.ENABLE, 1],
      [CH.SECTION, 0], // Automatic SATB Soprano/Alto/Tenor/Bass vocal-tract voicing & seating!
      [CH.VOWEL, 0.44], // Warm classical Oh/Ah choral blend
      [CH.SIZE, 0.82],
      [CH.BREATH, 0.24],
      [CH.VIBRATO, 0.42],
      [CH.BRIGHT, 0.56],
      [CH.ATTACK, 0.28],
      [CH.RELEASE, 0.34],
      [CH.LEGATO, 1],
      [CH.MOD_DYN, 1],
      [CH.WIDTH, 0.88],
    ],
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
