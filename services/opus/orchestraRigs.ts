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
import { elektraEngineParams, newElektraPatch } from '../melos/instruments/elektra/patch';
import { RV as ELEKTRA_RV } from '../melos/instruments/elektra/params';
import { gravisEngineParams, newGravisPatch } from '../melos/instruments/gravis/patch';
import { RV as GRAVIS_RV } from '../melos/instruments/gravis/params';
import { orchestraEngineParams, newOrchestraPatch } from '../melos/instruments/orchestra/patch';
import { presetsForOrchestra } from '../melos/instruments/orchestra/presets';
import { AR, AU, CN, MT, CH, BS, RV as ORC_RV, type OrchestraFamily } from '../melos/instruments/orchestra/params';
import { somaEngineParams, newSomaPatch } from '../melos/instruments/soma/patch';
import { SOMA_PRESETS } from '../melos/instruments/soma/presets';
import { SM, RV as SOMA_RV } from '../melos/instruments/soma/params';
import { tonosEngineParams, newTonosPatch } from '../melos/instruments/tonos/patch';
import { TONOS_PRESETS } from '../melos/instruments/tonos/presets';
import { TN, RV as TONOS_RV } from '../melos/instruments/tonos/params';
import type { JazzRigId, OpusArticulation, OpusRigId } from './types';

export interface OpusRigSpec {
  id: OpusRigId;
  name: string;
  section: 'Strings' | 'Woodwinds' | 'Brass' | 'Keyboards & Plucked' | 'Percussion' | 'Chorus';
  engine: 'arco' | 'aulos' | 'cornu' | 'clavis' | 'elektra' | 'gravis' | 'lyra' | 'tonos' | 'soma' | 'metallon' | 'chorus' | 'bandstand';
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
  /** Intonation correction in cents for a MIDI note (a model's measured pitch error, per register). */
  tuneCents?: (note: number) => number;
  /** A plucked or struck LYRA voice (banjo, guitar, pizzicato bass, LYRA piano): no breath/bow phrasing. */
  plucked?: boolean;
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

function elektraWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const base = elektraEngineParams(newElektraPatch(presetId));
  const map = new Map<number, number>(base);
  map.set(ELEKTRA_RV.MIX, 0);
  for (const [k, v] of Object.entries(overrides)) map.set(Number(k), v);
  return [...map.entries()];
}

function gravisWithOverrides(
  presetId: string,
  overrides: Record<number, number> = {},
): Array<[number, number]> {
  const base = gravisEngineParams(newGravisPatch(presetId));
  const map = new Map<number, number>(base);
  map.set(GRAVIS_RV.MIX, 0);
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

/**
 * A wind or brass chair on the physical engines (AULOS / CORNU), seated the way Opus plays them:
 * one player, the conductor's mod wheel is the dynamic (each note voiced at the level it starts
 * at, then swelled or faded from there), legato lines, velocity for the attack only.
 */
function physicalChair(family: 'aulos' | 'cornu', presetId: string, instrument: number, overrides: Record<number, number> = {}): Array<[number, number]> {
  const P = family === 'aulos' ? AU : CN;
  return orchestraWithOverrides(family, presetId, {
    [P.INSTRUMENT]: instrument,
    [P.ENSEMBLE]: 0,
    [P.SECTION]: 0,
    [P.DYNAMICS]: 0.64,
    [P.MOD_DYN]: 1,
    [P.VEL_SENS]: 0.80,
    [P.INTONATION]: 0.05,
    [P.TIGHTNESS]: 0.08,
    [P.TONGUE]: 0.36,
    [P.PORTAMENTO]: 0.05,
    [P.LEGATO]: 1,
    ...overrides,
  });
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
 * A LYRA woodwind chair (`model` 6 flute, 7 clarinet, 8 double reeds; `variant` per model). Measured
 * against AULOS in the same chairs (2026-12-04): spectral motion 2–12× higher, brightRise 1.7–2.3
 * (real winds 1.5–2.5) and 15–20 dB of dynamic range, where AULOS was frozen and flat (4–5 dB).
 */
function lyraWind(model: number, variant: number, preset: string, t: { vib: number; bright: number; noise: number }): Array<[number, number]> {
  return lyraWithOverrides(preset, {
    [LY.MODEL]: model,
    [LY.VARIANT]: variant,
    [LY.BODY]: 0.80,
    [LY.BRIGHTNESS]: t.bright,
    [LY.TONE]: 0.46,
    [LY.ATTACK]: 0.24,
    [LY.NOISE]: t.noise,
    [LY.VIB_DEPTH]: t.vib,
    [LY.VIB_DELAY]: 0.36,
    [LY.HERITAGE_AGE]: 0.58,
    [LY.LEGATO]: 1,
  });
}

/** Players per ARCO string section in a symphony (chamber works always play one per part). */
export const ARCO_SECTION_PLAYERS = { violin1: 4, violin2: 3, viola: 3, cello: 3 } as const;
const ARCO_SECTION_INDEX: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3, 6: 4, 8: 5, 10: 6, 12: 7, 14: 8, 16: 9 };

/** One orchestral string section on ARCO: `instrument` 0 violin, 1 viola, 2 cello. */
function arcoSection(
  instrument: 0 | 1 | 2,
  opts: { chamber?: boolean; articulation?: OpusArticulation } | undefined,
  t: { players: number; bowPos: number; bowForce: number; vib: number; vibRate?: number; width: number; gut?: boolean },
): Array<[number, number]> {
  const preset = instrument === 2 ? 'arco-solo-cello-expressive' : instrument === 1 ? 'arco-viola-melancholy' : 'arco-solo-violin';
  const art = opts?.articulation;
  const chamber = Boolean(opts?.chamber);
  return orchestraWithOverrides('arco', preset, {
    [AR.INSTRUMENT]: instrument,
    [AR.ENSEMBLE]: 0,
    [AR.SECTION]: chamber ? 0 : ARCO_SECTION_INDEX[t.players] ?? 2,
    [AR.ARTIC]: art === 'pizzicato' ? 3 : art === 'spiccato' || art === 'staccato' ? 2 : art === 'tremolo' ? 5 : art === 'sul-tasto' ? 8 : 0,
    [AR.DEEP]: 0.90,
    [AR.BODY]: 0.74,
    [AR.DYNAMICS]: 0.68,
    [AR.MOD_DYN]: 1,
    [AR.VEL_SENS]: 0.90,
    // In arco.rs, lower BOW_POS = warmer over fingerboard (sul tasto), higher = brighter near bridge!
    [AR.BOW_POS]: art === 'sul-tasto' ? 0.16 : t.bowPos,
    [AR.BOW_FORCE]: t.bowForce,
    [AR.BOW_SPEED]: 0.54,
    [AR.BOW_LENGTH]: 0.58,
    [AR.ROSIN]: 0.22,
    [AR.TORSION]: 0.52,
    [AR.VIB_DEPTH]: chamber ? t.vib * 0.92 : t.vib,
    [AR.VIB_RATE]: t.vibRate ?? (instrument === 2 ? 0.44 : instrument === 1 ? 0.47 : 0.52),
    [AR.VIB_SPREAD]: chamber ? 0.24 : 0.74,
    [AR.INTONATION]: chamber ? 0.06 : 0.22,
    [AR.TIGHTNESS]: chamber ? 0.08 : 0.24,
    // Gut strings on viola/cello lend singing velvety warmth; synthetic core on violins keeps bright projection
    [AR.STRING_SET]: t.gut ? 1 : 0,
    [AR.PORTAMENTO]: instrument === 2 ? 0.40 : 0.32,
    [AR.LEGATO]: 1,
    [AR.RELEASE]: 0.40,
    [AR.QUALITY]: 0.45,
    [AR.WIDTH]: chamber ? t.width * 0.62 : t.width,
  });
}

// ── Channel 8.9 jazz band chairs (services/jazz) ────────────────────────────────────────────────
// A bandstand, not an orchestra: stageX is left/right across the stand, stageDepth is front line
// (horns) to back line (drums). Horns that solo keep LYRA legato; section chairs (several notes at
// once) turn it off. Plucked and struck voices are `plucked` so the renderer's breath/bow phrasing
// leaves them alone. Timbres are first settings, to be tuned by ear.

function jzHorn(preset: string, o: Record<number, number>): Array<[number, number]> {
  return lyraWithOverrides(preset, { [LY.HERITAGE_AGE]: 0.72, ...o });
}

/** A brass chair on the physical brass engine (brass.rs: bore modes, lips, mutes, player) rather than
 *  LYRA's older brass. LYRA's knobs stay the player's controls; VARIANT picks the horn and mute. */
function jzBrass(preset: string, o: Record<number, number>): Array<[number, number]> {
  return jzHorn(preset, { [LY.PHYS]: 1, ...o });
}

function jzKitPiece(preset: string, o: Record<number, number>): Array<[number, number]> {
  return somaWithOverrides(preset, { [SM.HERITAGE_AGE]: 0.78, ...o });
}

function jzMetal(model: number, t: { size: number; bright: number; decay: number; shimmer: number; mallet: number; choke: number; width: number }): Array<[number, number]> {
  return [
    [ORC_RV.MIX, 0],
    [MT.ENABLE, 1],
    [MT.MODEL, model],
    [MT.SIZE, t.size],
    [MT.BRIGHT, t.bright],
    [MT.DECAY, t.decay],
    [MT.SHIMMER, t.shimmer],
    [MT.MALLET, t.mallet],
    [MT.ROLL, 0],
    [MT.CHOKE, t.choke],
    [MT.WIDTH, t.width],
  ];
}

/** A BANDSTAND piece (bandstand.rs): one engine for the jazz kit, upright bass and vibraphone. */
function jzBand(piece: number, t: Partial<Record<'era' | 'size' | 'tune' | 'decay' | 'bright' | 'strike' | 'snares' | 'damp' | 'width' | 'body', number>> = {}): Array<[number, number]> {
  return [
    [ORC_RV.MIX, 0],
    [BS.ENABLE, 1],
    [BS.PIECE, piece],
    [BS.ERA, t.era ?? 0.45],
    [BS.SIZE, t.size ?? 0.5],
    [BS.TUNE, t.tune ?? 0.5],
    [BS.DECAY, t.decay ?? 0.5],
    [BS.BRIGHT, t.bright ?? 0.5],
    [BS.STRIKE, t.strike ?? 0.3],
    [BS.SNARES, t.snares ?? 0.7],
    [BS.DAMP, t.damp ?? 0],
    [BS.WIDTH, t.width ?? 0.5],
    [BS.BODY, t.body ?? 0.5],
  ];
}

const JAZZ_RIGS: Record<JazzRigId, OpusRigSpec> = {
  jzCornet: {
    id: 'jzCornet', name: 'New Orleans Cornet (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'trumpet',
    stageX: -0.05, stageDepth: 0.18, floor: 54, ceiling: 84, gain: 0.64, tailSec: 1.6,
    buildParams: () => jzBrass('lyra-trumpet-open', { [LY.VARIANT]: 4, [LY.BRIGHTNESS]: 0.56, [LY.BODY]: 0.78, [LY.ATTACK]: 0.12, [LY.VIB_DEPTH]: 0.3, [LY.VIB_DELAY]: 0.2, [LY.NOISE]: 0.26, [LY.LEGATO]: 1 }),
  },
  jzTrumpet: {
    id: 'jzTrumpet', name: 'Swing Trumpet, open bell (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'trumpet',
    stageX: 0.1, stageDepth: 0.2, floor: 54, ceiling: 86, gain: 0.64, tailSec: 1.6,
    buildParams: () => jzBrass('lyra-trumpet-open', { [LY.BRIGHTNESS]: 0.66, [LY.ATTACK]: 0.08, [LY.VIB_DEPTH]: 0.2, [LY.LEGATO]: 1 }),
  },
  jzHarmon: {
    id: 'jzHarmon', name: 'Harmon-Mute Trumpet (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'trumpet',
    stageX: 0.08, stageDepth: 0.16, floor: 54, ceiling: 84, gain: 1.12, tailSec: 1.6,
    buildParams: () => jzBrass('lyra-miles-59-harmon', { [LY.LEGATO]: 1 }),
  },
  jzTrumpets: {
    id: 'jzTrumpets', name: 'Trumpet Section, 4 (physical brass, cup)', section: 'Brass', engine: 'lyra', primerId: 'trumpet',
    stageX: 0.18, stageDepth: 0.62, floor: 56, ceiling: 86, gain: 0.34, tailSec: 1.8,
    // VEL_SENS 0.45: the cup section plays between mezzo-piano and a firm forte. Below that its notes from
    // E5 to A5 do not speak cleanly, and at full forte Eb5 and C6 leave their slots (measured 12-23).
    buildParams: () => jzBrass('lyra-trumpet-cup-section', { [LY.LEGATO]: 0, [LY.BRIGHTNESS]: 0.6, [LY.VEL_SENS]: 0.45 }),
  },
  jzClarinet: {
    id: 'jzClarinet', name: 'Albert-System Clarinet (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'clarinet',
    stageX: -0.3, stageDepth: 0.2, floor: 52, ceiling: 88, gain: 0.64, tailSec: 1.4, // F6 and up come out about 75 cents sharp and thin (measured 12-23); E6 down is within a cent
    buildParams: () => jzHorn('lyra-klezmer-clarinet', { [LY.VIB_DEPTH]: 0.3, [LY.BRIGHTNESS]: 0.62, [LY.LEGATO]: 1 }),
  },
  jzAlto: {
    id: 'jzAlto', name: 'Alto Saxophone (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: -0.2, stageDepth: 0.18, floor: 49, ceiling: 81, gain: 0.64, tailSec: 1.5,
    buildParams: () => jzHorn('lyra-alto-bebop-edge', { [LY.LEGATO]: 1 }),
  },
  jzTenor: {
    id: 'jzTenor', name: 'Tenor Saxophone (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: -0.12, stageDepth: 0.2, floor: 44, ceiling: 75, gain: 0.68, tailSec: 1.6,
    buildParams: () => jzHorn('lyra-mark-vi-jazz-tenor', { [LY.LEGATO]: 1 }),
  },
  jzVelvet: {
    id: 'jzVelvet', name: 'Velvet Alto, after hours (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: -0.16, stageDepth: 0.16, floor: 49, ceiling: 81, gain: 0.52, tailSec: 1.8,
    buildParams: () => jzHorn('lyra-alto-smooth-jazz', { [LY.LEGATO]: 1 }),
  },
  jzBari: {
    id: 'jzBari', name: 'Baritone Saxophone (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: -0.42, stageDepth: 0.58, floor: 36, ceiling: 69, gain: 0.55, tailSec: 1.6,
    buildParams: () => jzHorn('lyra-tenor-ballad', { [LY.VARIANT]: 2, [LY.BODY_SIZE]: 0.6, [LY.BRIGHTNESS]: 0.42, [LY.NOISE]: 0.45, [LY.LEGATO]: 1 }),
  },
  jzSoprano: {
    id: 'jzSoprano', name: 'Soprano Saxophone (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: 0.06, stageDepth: 0.4, floor: 56, ceiling: 83, gain: 1.0, tailSec: 1.4, // the physical sax breaks to the lower octave from C6 (12-05)
    buildParams: () => jzHorn('lyra-tenor-ballad', { [LY.VARIANT]: 3, [LY.BRIGHTNESS]: 0.5, [LY.NOISE]: 0.35, [LY.VIB_DEPTH]: 0.55, [LY.VIB_RATE]: 0.55, [LY.LEGATO]: 1 }),
  },
  jzSaxes: {
    id: 'jzSaxes', name: 'Saxophone Section, 5 (LYRA)', section: 'Woodwinds', engine: 'lyra', primerId: 'saxophone',
    stageX: -0.3, stageDepth: 0.52, floor: 44, ceiling: 81, gain: 0.3, tailSec: 1.6,
    buildParams: () => jzHorn('lyra-alto-smooth-jazz', { [LY.LEGATO]: 0, [LY.VIB_DEPTH]: 0.3 }),
  },
  jzTrombone: {
    id: 'jzTrombone', name: 'Tailgate Trombone (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'trombone',
    stageX: 0.3, stageDepth: 0.22, floor: 40, ceiling: 72, gain: 0.62, tailSec: 1.8,
    buildParams: () => jzBrass('lyra-trombone-big-band', { [LY.LEGATO]: 1, [LY.BRIGHTNESS]: 0.6 }),
  },
  jzTrombones: {
    id: 'jzTrombones', name: 'Trombone Section, 3 (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'trombone',
    stageX: 0.28, stageDepth: 0.68, floor: 40, ceiling: 72, gain: 0.34, tailSec: 1.8,
    buildParams: () => jzBrass('lyra-trombone-big-band', { [LY.LEGATO]: 0 }),
  },
  jzTuba: {
    id: 'jzTuba', name: 'Sousaphone (physical brass)', section: 'Brass', engine: 'lyra', primerId: 'tuba',
    stageX: 0.46, stageDepth: 0.7, floor: 28, ceiling: 55, gain: 0.6, tailSec: 1.4,
    buildParams: () => jzBrass('lyra-tuba-sousaphone-brass', { [LY.LEGATO]: 0, [LY.ATTACK]: 0.1 }),
  },
  jzBanjo: {
    id: 'jzBanjo', name: 'Tenor Banjo (LYRA)', section: 'Keyboards & Plucked', engine: 'lyra', primerId: 'banjo', plucked: true,
    stageX: 0.5, stageDepth: 0.56, floor: 48, ceiling: 79, gain: 0.6, tailSec: 1.2,
    buildParams: () => jzHorn('lyra-banjo-tenor-irish', { [LY.LEGATO]: 0, [LY.DECAY]: 0.7 }),
  },
  jzGuitar: {
    id: 'jzGuitar', name: 'Acoustic Archtop, rhythm (LYRA)', section: 'Keyboards & Plucked', engine: 'lyra', primerId: 'guitar', plucked: true,
    stageX: 0.48, stageDepth: 0.6, floor: 40, ceiling: 76, gain: 0.32, tailSec: 1.0,
    buildParams: () => jzHorn('lyra-jazz-box', { [LY.VARIANT]: 0, [LY.BRIGHTNESS]: 0.42, [LY.DECAY]: 0.3, [LY.LEGATO]: 0 }),
  },
  jzElecGuitar: {
    id: 'jzElecGuitar', name: 'Electric Archtop, neck pickup (LYRA)', section: 'Keyboards & Plucked', engine: 'lyra', primerId: 'guitar', plucked: true,
    stageX: 0.44, stageDepth: 0.52, floor: 43, ceiling: 84, gain: 1.15, tailSec: 1.2,
    // late-30s to 50s: humbucker-ish neck pickup through a small clean tube amp, tone rolled back
    buildParams: () => jzHorn('lyra-jazz-box', { [LY.VARIANT]: 3, [LY.BRIGHTNESS]: 0.38, [LY.TONE]: 0.3, [LY.DRIVE]: 0.14, [LY.EXCITE_HARD]: 0.38, [LY.LEGATO]: 0 }),
  },
  jzBass: {
    id: 'jzBass', name: 'Upright Bass, gut strings (BANDSTAND)', section: 'Strings', engine: 'bandstand', primerId: 'double-bass', plucked: true,
    stageX: 0.32, stageDepth: 0.64, floor: 28, ceiling: 67, gain: 0.5, tailSec: 1.4,
    // the physical upright (upright.rs) plays in tune by itself: within 3 ¢ from E1 to G3, B♭2 +6 ¢ (measured 12-05)
    buildParams: () => jzBand(7, { era: 0.35, decay: 0.62, bright: 0.38, strike: 0.15, body: 0.6 }),
  },
  jzPiano: {
    id: 'jzPiano', name: 'Jazz Club Grand (CLAVIS)', section: 'Keyboards & Plucked', engine: 'clavis', primerId: 'piano',
    stageX: -0.46, stageDepth: 0.48, floor: 21, ceiling: 108, gain: 0.62, tailSec: 2.6,
    buildParams: () => clavisWithOverrides('concert-grand-d', {
      [CL.ENGINE]: 0, [CL.MODEL]: 0, [CL.HAMMER]: 0.5, [CL.BRIGHTNESS]: 0.5, [CL.DECAY]: 0.62, [CL.BODY]: 0.7,
      [CL.LID]: 0.55, [CL.UNISON]: 0.5, [CL.SYMPATHETIC]: 0.6, [CL.PEDAL]: 0, [CL.KEY_NOISE]: 0.5, [CL.AGE]: 0.42,
      [CL.VEL_SENS]: 0.9, [CL.WIDTH]: 0.5,
    }),
  },
  jzUpright: {
    // A real hammered piano (CLAVIS upright) voiced barroom: hard worn hammers, detuned unisons, an
    // old case. It was a LYRA plucked string, which sounded like pizzicato, not a piano (12-05).
    id: 'jzUpright', name: 'Barrelhouse Upright (CLAVIS)', section: 'Keyboards & Plucked', engine: 'clavis', primerId: 'piano',
    stageX: -0.5, stageDepth: 0.5, floor: 21, ceiling: 108, gain: 0.62, tailSec: 2.2,
    buildParams: () => clavisWithOverrides('nordic-felt-upright', {
      [CL.ENGINE]: 0, [CL.MODEL]: 6, [CL.HAMMER]: 0.74, [CL.BRIGHTNESS]: 0.6, [CL.DECAY]: 0.5, [CL.BODY]: 0.72,
      [CL.LID]: 0.5, [CL.UNISON]: 0.8, [CL.INHARM]: 0.62, [CL.SYMPATHETIC]: 0.5, [CL.PEDAL]: 0, [CL.KEY_NOISE]: 0.62,
      [CL.AGE]: 0.8, [CL.VEL_SENS]: 0.88, [CL.WIDTH]: 0.45,
    }),
  },
  jzKick: {
    id: 'jzKick', name: '22" Bass Drum, felt beater (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'timpani', plucked: true,
    stageX: 0.04, stageDepth: 0.86, floor: 24, ceiling: 48, gain: 1.4, tailSec: 1.2,
    buildParams: () => jzBand(0, { size: 0.55, decay: 0.4, bright: 0.4 }),
  },
  jzSnare: {
    id: 'jzSnare', name: 'Snare: brushes, sticks, press rolls (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'snare-drum', plucked: true,
    stageX: -0.04, stageDepth: 0.84, floor: 59, ceiling: 63, gain: 1.8, tailSec: 0.9,
    buildParams: () => jzBand(1, { decay: 0.45, bright: 0.5, snares: 0.65 }),
  },
  jzTom: {
    id: 'jzTom', name: 'Rack and Floor Toms (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'snare-drum', plucked: true,
    stageX: 0.1, stageDepth: 0.86, floor: 40, ceiling: 55, gain: 1.4, tailSec: 1.2,
    buildParams: () => jzBand(2, { decay: 0.45, bright: 0.45 }),
  },
  jzBlock: {
    id: 'jzBlock', name: 'Woodblocks (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'snare-drum', plucked: true,
    stageX: -0.14, stageDepth: 0.84, floor: 72, ceiling: 76, gain: 1.0, tailSec: 0.4,
    buildParams: () => jzBand(6, { bright: 0.55 }),
  },
  jzRide: {
    id: 'jzRide', name: '20" Ride Cymbal, riveted (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'cymbals', plucked: true,
    stageX: 0.16, stageDepth: 0.82, floor: 70, ceiling: 74, gain: 1.0, tailSec: 3.2,
    buildParams: () => jzBand(4, { size: 0.5, decay: 0.55, bright: 0.5, snares: 0.35 }),
  },
  jzHat: {
    id: 'jzHat', name: '14" Hi-Hat (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'cymbals', plucked: true,
    stageX: -0.2, stageDepth: 0.84, floor: 78, ceiling: 82, gain: 1.5, tailSec: 0.6,
    buildParams: () => jzBand(3, { bright: 0.5, decay: 0.4 }),
  },
  jzCrash: {
    id: 'jzCrash', name: 'Crash / Choke Cymbal (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'cymbals', plucked: true,
    stageX: -0.26, stageDepth: 0.86, floor: 64, ceiling: 68, gain: 1.3, tailSec: 3.6,
    buildParams: () => jzBand(5, { size: 0.5, decay: 0.5, bright: 0.5 }),
  },
  jzVibes: {
    id: 'jzVibes', name: 'Vibraphone, motor on (BANDSTAND)', section: 'Percussion', engine: 'bandstand', primerId: 'cymbals', plucked: true,
    stageX: 0.38, stageDepth: 0.6, floor: 53, ceiling: 89, gain: 1.05, tailSec: 3.0,
    // damper pedal up: each bar is stopped when its note ends, so lines articulate
    buildParams: () => jzBand(8, { snares: 0.55, decay: 0.55, bright: 0.45, strike: 0.25, damp: 1 }),
  },
  jzOrgan: {
    id: 'jzOrgan', name: 'Hammond B3 Jazz Organ (CLAVIS)', section: 'Keyboards & Plucked', engine: 'clavis', primerId: 'piano',
    stageX: -0.48, stageDepth: 0.5, floor: 36, ceiling: 96, gain: 0.72, tailSec: 1.8,
    buildParams: () => clavisWithOverrides('b3-jazz-888', {
      [CL.ROTARY_ON]: 1, [CL.ROTARY_FAST]: 0, [CL.SWELL]: 0.76, [CL.DRIVE]: 0.24, [CL.WIDTH]: 0.58,
    }),
  },
  jzRhodes: {
    id: 'jzRhodes', name: "'73 Suitcase Rhodes EP (ELEKTRA)", section: 'Keyboards & Plucked', engine: 'elektra', primerId: 'piano', plucked: true,
    stageX: -0.46, stageDepth: 0.5, floor: 28, ceiling: 96, gain: 0.66, tailSec: 2.6,
    buildParams: () => elektraWithOverrides('rhodes-73-suitcase'),
  },
  jzFeltPiano: {
    id: 'jzFeltPiano', name: 'Modern Felt Studio Piano (CLAVIS)', section: 'Keyboards & Plucked', engine: 'clavis', primerId: 'piano',
    stageX: -0.46, stageDepth: 0.48, floor: 21, ceiling: 108, gain: 0.80, tailSec: 2.8,
    buildParams: () => clavisWithOverrides('nordic-felt-upright', {
      [CL.ENGINE]: 0, [CL.MODEL]: 6, [CL.HAMMER]: 0.24, [CL.BRIGHTNESS]: 0.36, [CL.DECAY]: 0.68, [CL.BODY]: 0.78,
      [CL.LID]: 0.34, [CL.UNISON]: 0.32, [CL.SYMPATHETIC]: 0.65, [CL.KEY_NOISE]: 0.46, [CL.AGE]: 0.28, [CL.WIDTH]: 0.54,
    }),
  },
  jzElecBass: {
    id: 'jzElecBass', name: 'Fretless / Fusion Electric Bass (GRAVIS)', section: 'Strings', engine: 'gravis', primerId: 'double-bass', plucked: true,
    stageX: 0.34, stageDepth: 0.62, floor: 28, ceiling: 67, gain: 0.68, tailSec: 1.5,
    buildParams: () => gravisWithOverrides('fusion-fretless-singing'),
  },
};

/**
 * Complete European Classical & Symphonic Stage Roster.
 * Seating follows classic Viennese/American concert hall geometry so stereo imaging has natural
 * left-to-right width AND front-to-back acoustic depth.
 */
export const OPUS_RIGS: Record<OpusRigId, OpusRigSpec> = {
  // ── Strings (Front Semi-Circle — 3D-CT Cremonese Stradivari/Guarneri LYRA + Un-Chorused Physical ARCO) ──
  // Violins, violas and cellos are ARCO SECTIONS: several independently bowed physical players per
  // chair, each with its own tuning, timing, bow changes and vibrato phase. That spread is what makes
  // a section sound like a section (one LYRA solo model playing a 14-player part sounded frozen).
  violin1: {
    id: 'violin1',
    name: '1st Violins · Section (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: -0.62,
    stageDepth: 0.22,
    floor: 55, // G3
    ceiling: 100, // E7
    gain: 9.60,
    tailSec: 2.6,
    buildParams: (opts) => arcoSection(0, opts, { players: ARCO_SECTION_PLAYERS.violin1, bowPos: 0.41, bowForce: 0.46, vib: 0.62, vibRate: 0.52, width: 0.66 }),
  },
  violin2: {
    id: 'violin2',
    name: '2nd Violins · Section (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'violin',
    stageX: -0.32,
    stageDepth: 0.32,
    floor: 55, // G3
    ceiling: 96, // C7
    gain: 6.40,
    tailSec: 2.6,
    buildParams: (opts) => arcoSection(0, opts, { players: ARCO_SECTION_PLAYERS.violin2, bowPos: 0.39, bowForce: 0.44, vib: 0.58, vibRate: 0.49, width: 0.62 }),
  },
  viola: {
    id: 'viola',
    name: 'Violas · Section (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'viola',
    stageX: 0.18,
    stageDepth: 0.34,
    floor: 48, // C3
    ceiling: 88, // E6
    gain: 7.40,
    tailSec: 2.6,
    buildParams: (opts) => arcoSection(1, opts, { players: ARCO_SECTION_PLAYERS.viola, bowPos: 0.38, bowForce: 0.48, vib: 0.58, vibRate: 0.46, width: 0.58, gut: true }),
  },
  cello: {
    id: 'cello',
    name: 'Cellos · Section (ARCO)',
    section: 'Strings',
    engine: 'arco',
    primerId: 'cello',
    stageX: 0.54,
    stageDepth: 0.26,
    floor: 36, // C2
    ceiling: 81, // A5
    gain: 9.20,
    tailSec: 2.8,
    buildParams: (opts) => arcoSection(2, opts, { players: ARCO_SECTION_PLAYERS.cello, bowPos: 0.38, bowForce: 0.52, vib: 0.64, vibRate: 0.43, width: 0.64, gut: true }),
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
    gain: 2.60,
    tailSec: 2.5,
    buildParams: (opts) => orchestraWithOverrides('arco', 'arco-contrabass-dark', {
      [AR.INSTRUMENT]: 3,
      [AR.ENSEMBLE]: 0,
      [AR.SECTION]: opts?.chamber ? 0 : 1, // 2 real independent physical basses (zero ArcoRack LFO chorus + >=2x RTF!)
      [AR.ARTIC]: opts?.articulation === 'pizzicato' ? 3 : 0,
      [AR.DEEP]: 0.90,
      [AR.BODY]: 0.74,
      [AR.DYNAMICS]: 0.64,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.86,
      [AR.BOW_POS]: 0.38,
      [AR.BOW_FORCE]: 0.48,
      [AR.BOW_SPEED]: 0.52,
      [AR.BOW_LENGTH]: 0.56,
      [AR.ROSIN]: 0.22,
      [AR.TORSION]: 0.48,
      [AR.INTONATION]: opts?.chamber ? 0.05 : 0.16,
      [AR.TIGHTNESS]: opts?.chamber ? 0.07 : 0.18,
      [AR.PORTAMENTO]: 0.30,
      [AR.LEGATO]: 1,
      [AR.RELEASE]: 0.36,
      [AR.QUALITY]: 0.24,
      [AR.WIDTH]: 0.52,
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
    gain: 2.30,
    tailSec: 2.5,
    buildParams: () => orchestraWithOverrides('arco', 'arco-string-quartet', {
      [AR.ENSEMBLE]: 1, // Pure physical String Quartet (zero LFO chorus!)
      [AR.SECTION]: 1,
      [AR.DEEP]: 0.90,
      [AR.BODY]: 0.74,
      [AR.DYNAMICS]: 0.64,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.88,
      [AR.BOW_POS]: 0.38,
      [AR.BOW_FORCE]: 0.46,
      [AR.BOW_SPEED]: 0.54,
      [AR.BOW_LENGTH]: 0.58,
      [AR.ROSIN]: 0.21,
      [AR.TORSION]: 0.50,
      [AR.VIB_DEPTH]: 0.50,
      [AR.VIB_SPREAD]: 0.62,
      [AR.INTONATION]: 0.10,
      [AR.TIGHTNESS]: 0.12,
      [AR.PORTAMENTO]: 0.30,
      [AR.STRING_SET]: 1,
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.38,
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
    gain: 2.05,
    tailSec: 2.5,
    buildParams: () => orchestraWithOverrides('arco', 'arco-full-strings', {
      [AR.ENSEMBLE]: 2,     // String Quintet (5-part Cremonese deep bodies, zero ArcoRack LFO synth chorus!)
      [AR.SECTION]: 2,
      [AR.DEEP]: 0.90,
      [AR.BODY]: 0.74,
      [AR.DYNAMICS]: 0.66,
      [AR.MOD_DYN]: 1,
      [AR.VEL_SENS]: 0.88,
      [AR.BOW_POS]: 0.38,
      [AR.BOW_FORCE]: 0.46,
      [AR.BOW_SPEED]: 0.54,
      [AR.BOW_LENGTH]: 0.58,
      [AR.ROSIN]: 0.21,
      [AR.TORSION]: 0.50,
      [AR.VIB_DEPTH]: 0.56,
      [AR.VIB_SPREAD]: 0.74,
      [AR.INTONATION]: 0.20,
      [AR.TIGHTNESS]: 0.22,
      [AR.PORTAMENTO]: 0.32,
      [AR.STRING_SET]: 1,
      [AR.BASS_OCTAVE]: 0,
      [AR.RELEASE]: 0.38,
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
    name: 'Orchestral Flutes (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'flute',
    stageX: -0.22,
    stageDepth: 0.48,
    floor: 60,
    ceiling: 98,
    gain: 2.18, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.0,
    buildParams: () => physicalChair('aulos', 'aulos-concert-flute', 0, { [AU.EMBOUCHURE]: 0.55, [AU.VIB_DEPTH]: 0.50 }),
  },
  oboe: {
    id: 'oboe',
    name: 'Principal Oboe (AULOS Double Reed)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'oboe',
    stageX: -0.06,
    stageDepth: 0.50,
    floor: 58, // Bb3
    ceiling: 84, // C6
    gain: 5.08, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.2,
    buildParams: () => physicalChair('aulos', 'aulos-oboe-solo', 3, { [AU.VIB_DEPTH]: 0.48 }),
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
      [LY.VIB_DEPTH]: 0.58,
      [LY.VIB_DELAY]: 0.38,
      [LY.HERITAGE_AGE]: 0.64,
      [LY.LEGATO]: 1,
    }),
  },
  clarinet: {
    id: 'clarinet',
    name: 'Orchestral Clarinets in B♭ (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'clarinet',
    stageX: 0.12,
    stageDepth: 0.52,
    floor: 50,
    ceiling: 91,
    gain: 2.44, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.2,
    buildParams: () => physicalChair('aulos', 'aulos-clarinet-solo', 5, { [AU.VIB_DEPTH]: 0.05 }),
  },
  bassClarinet: {
    id: 'bassClarinet',
    name: 'Orchestral Bass Clarinet (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'clarinet',
    stageX: 0.20,
    stageDepth: 0.56,
    floor: 34,
    ceiling: 77,
    gain: 4.31, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.4,
    buildParams: () => physicalChair('aulos', 'aulos-bass-clarinet-thriller', 6, { [AU.VIB_DEPTH]: 0.04 }),
  },
  bassoon: {
    id: 'bassoon',
    name: 'Orchestral Bassoons (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'bassoon',
    stageX: 0.28,
    stageDepth: 0.54,
    floor: 34,
    ceiling: 75,
    gain: 2.02, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.4,
    buildParams: () => physicalChair('aulos', 'aulos-bassoon', 7, { [AU.VIB_DEPTH]: 0.30 }),
  },
  contrabassoon: {
    id: 'contrabassoon',
    name: 'Contrabassoon (AULOS)',
    section: 'Woodwinds',
    engine: 'aulos',
    primerId: 'bassoon',
    stageX: 0.38,
    stageDepth: 0.58,
    floor: 22,
    ceiling: 53,
    gain: 3.41, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.5,
    buildParams: () => physicalChair('aulos', 'aulos-bassoon', 8, { [AU.VIB_DEPTH]: 0.12 }),
  },

  // ── Brass (Rear Acoustic Terrace — Rich Lip-Reed Flared-Bell Symphonic Brass / LYRA) ──
  frenchHorn: {
    id: 'frenchHorn',
    name: 'Philharmonic French Horns in F (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'french-horn',
    stageX: -0.40,
    stageDepth: 0.68,
    floor: 46, // Bb2
    ceiling: 70, // Bb4
    gain: 4.34, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.8,
    buildParams: () => physicalChair('cornu', 'cornu-solo-horn', 5, { [CN.VIB_DEPTH]: 0.10 }),
  },
  piccoloTrumpet: {
    id: 'piccoloTrumpet',
    name: 'Piccolo Trumpet (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trumpet',
    stageX: 0.08,
    stageDepth: 0.70,
    floor: 64, // E4
    ceiling: 89, // F6
    gain: 7.43, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.2,
    buildParams: () => physicalChair('cornu', 'cornu-concert-trumpet', 2, { [CN.VIB_DEPTH]: 0.10 }),
  },
  trumpet: {
    id: 'trumpet',
    name: 'Philharmonic Orchestral Trumpet in C (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trumpet',
    stageX: 0.16,
    stageDepth: 0.72,
    floor: 58, // Bb3
    ceiling: 80, // G#5
    gain: 7.29, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.4,
    buildParams: () => physicalChair('cornu', 'cornu-concert-trumpet', 1, { [CN.VIB_DEPTH]: 0.10 }),
  },
  trombone: {
    id: 'trombone',
    name: 'Philharmonic Tenor Trombones (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trombone',
    stageX: 0.42,
    stageDepth: 0.74,
    floor: 45, // A2
    ceiling: 69, // A4
    gain: 6.58, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.6,
    buildParams: () => physicalChair('cornu', 'cornu-brass-quintet', 6, { [CN.VIB_DEPTH]: 0.06 }),
  },
  bassTrombone: {
    id: 'bassTrombone',
    name: 'Bass Trombone (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'trombone',
    stageX: 0.56,
    stageDepth: 0.76,
    floor: 34, // Bb1
    ceiling: 58, // Bb3
    gain: 12.37, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.8,
    buildParams: () => physicalChair('cornu', 'cornu-brass-quintet', 7, { [CN.VIB_DEPTH]: 0.04 }),
  },
  tuba: {
    id: 'tuba',
    name: 'Symphonic Contrabass Tuba (CORNU)',
    section: 'Brass',
    engine: 'cornu',
    primerId: 'tuba',
    stageX: 0.68,
    stageDepth: 0.78,
    floor: 28, // E1
    ceiling: 55, // G3
    gain: 17.81, // level-matched to the LYRA chair it replaced, p/mf/f average (2026-12-20)
    tailSec: 2.9,
    buildParams: () => physicalChair('cornu', 'cornu-tuba-orchestral', 9, { [CN.VIB_DEPTH]: 0.06 }),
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
  ...JAZZ_RIGS,
};

/** The orchestra's chairs (the jazz band's `jz*` chairs share the table but are not orchestra). */
export const ALL_OPUS_RIG_IDS = (Object.keys(OPUS_RIGS) as OpusRigId[]).filter((id) => !(id in JAZZ_RIGS));
export const ALL_JAZZ_RIG_IDS = Object.keys(JAZZ_RIGS) as JazzRigId[];

/** Fold any pitch cleanly into the acoustic instrument's playable compass without leaving pitch class. */
export function fitPitchToRig(midi: number, rigId: OpusRigId): number {
  const { floor, ceiling } = OPUS_RIGS[rigId];
  let n = Math.round(midi);
  while (n < floor) n += 12;
  while (n > ceiling) n -= 12;
  return Math.max(floor, Math.min(ceiling, n));
}
