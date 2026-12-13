// In-model mics: the link between a channel's Mic & Placement device and an instrument that
// places its own mics (rust/plajah-audio/src/micfield.rs, param block 3400).
//
// The micsim insert stays the one place the user sets the mic. When it is switched to
// "Placed in: Model" and the track's instrument has a mic geometry, its placement, distance,
// pattern, angle and far pair are sent to the instrument. The instrument then hears each of its
// radiating parts (strings, plate, soundhole air, tone holes, bell, the two ends of a piano's
// soundboard) at its own distance, angle and arrival time. The insert keeps the capsule
// voicing, the room and the preamp. Nothing is stored twice: the instrument's mic params are
// always derived from the insert.

import type { FxInstance } from './devices';

export const MIC_BASE = 3400;
export const MF = {
  ON: MIC_BASE + 0,
  SPOT: MIC_BASE + 1,
  DIST_A: MIC_BASE + 2,
  MIC_A: MIC_BASE + 3,
  PATTERN_A: MIC_BASE + 4,
  ANGLE_A: MIC_BASE + 5,
  MIC_B: MIC_BASE + 6,
  DIST_B: MIC_BASE + 7,
  PATTERN_B: MIC_BASE + 8,
  BLEND: MIC_BASE + 9,
  ALIGN: MIC_BASE + 10,
  SPACING_B: MIC_BASE + 11,
  FLOOR: MIC_BASE + 12,
} as const;

/** LYRA model order (= LYRA_MODELS in instruments/lyra/params.ts). */
const LYRA_MODEL_NAMES = ['guitar', 'piano', 'violin', 'sax', 'trumpet', 'tine', 'flute', 'clarinet', 'reed', 'brass', 'pluck'];
const LY_MODEL = 1901;
const LY_VARIANT = 1902;

/** A track's instrument as the doc stores it (grooveDoc TrackInstrument, loosely). */
export interface InstrumentLike { type?: string; patch?: Record<string, unknown> }

function lyraModelVariant(inst: InstrumentLike): { model: string; variant: number } | null {
  if (inst.type !== 'lyra' || !inst.patch) return null;
  const params = (inst.patch.params ?? {}) as Record<string, number>;
  const named = typeof inst.patch.model === 'string' ? inst.patch.model : undefined;
  const model = named && LYRA_MODEL_NAMES.includes(named) ? named : LYRA_MODEL_NAMES[Math.round(Number(params[LY_MODEL] ?? 0))] ?? 'guitar';
  return { model, variant: Math.round(Number(params[LY_VARIANT] ?? 0)) };
}

// Engine params read to pick the geometry (rust/plajah-audio/src/params.rs).
const CLAVIS_ENGINE = 2601;
const CLAVIS_MODEL = 2602;
const ARCO_INSTRUMENT = 2101;
const CORNU_INSTRUMENT = 2201;
const AULOS_INSTRUMENT = 2301;

function paramOf(inst: InstrumentLike, id: number, d = 0): number {
  const params = (inst.patch?.params ?? {}) as Record<string, unknown>;
  const x = Number(params[String(id)]);
  return Number.isFinite(x) ? x : d;
}

/** The orchestral patch keeps its instrument at the top level as well as in params. */
function orchInstrument(inst: InstrumentLike, id: number): number {
  const top = Number(inst.patch?.instrument);
  return Math.round(Number.isFinite(top) ? top : paramOf(inst, id));
}

/**
 * The Mic & Placement source (fx/micModels.ts MIC_SOURCES index) whose placements match this
 * instrument's mic geometry, or null when the instrument can't place its own mics.
 * Mirrors the mic_body functions in lyra.rs, clavis.rs, soma.rs and orch.rs.
 */
export function inModelMicSource(inst: InstrumentLike | undefined): number | null {
  if (!inst) return null;
  switch (inst.type) {
    case 'clavis': {
      // The piano engine only (organs speak through pipes and speakers of their own).
      if (Math.round(paramOf(inst, CLAVIS_ENGINE)) !== 0) return null;
      const model = Math.round(paramOf(inst, CLAVIS_MODEL));
      return model === 6 || model === 8 ? 4 : 3;
    }
    case 'soma':
      // Hand drums and frame drums share the hand-drum placements (soma.rs sizes the body
      // to the head).
      return 12;
    case 'arco': {
      const i = orchInstrument(inst, ARCO_INSTRUMENT);
      return i <= 1 ? 5 : i === 2 ? 6 : 7;
    }
    case 'cornu': {
      const i = orchInstrument(inst, CORNU_INSTRUMENT);
      return i <= 4 ? 13 : 14;
    }
    case 'aulos': {
      const i = orchInstrument(inst, AULOS_INSTRUMENT);
      return i >= 9 && i <= 12 ? 15 : 16;
    }
  }
  const lv = lyraModelVariant(inst);
  if (!lv) return null;
  switch (lv.model) {
    case 'guitar': return lv.variant >= 2 ? null : lv.variant === 1 ? 2 : 1;
    case 'pluck': return 21;
    case 'piano': return 3;
    case 'violin': return 5;
    case 'sax': return 15;
    case 'flute': case 'clarinet': case 'reed': return 16;
    case 'trumpet': return 13;
    case 'brass': return 14;
    default: return null;
  }
}

/** The channel's live strip mic, if it is set to place the mics in the model. */
export function inModelMicDevice(inserts: readonly FxInstance[] | undefined): FxInstance | null {
  const m = (inserts ?? []).find((f) => f.type === 'micsim');
  return m && m.on && (m.params.inModel ?? 0) > 0.5 ? m : null;
}

/** Instrument params for the in-model mics: on with the insert's settings, or off. */
export function inModelMicEntries(inserts: readonly FxInstance[] | undefined, inst: InstrumentLike | undefined): Array<[number, number]> {
  const dev = inModelMicDevice(inserts);
  if (!dev || inModelMicSource(inst) === null) return [[MF.ON, 0]];
  const v = (k: string, d: number) => {
    const x = dev.params[k];
    return typeof x === 'number' && Number.isFinite(x) ? x : d;
  };
  return [
    [MF.ON, 1],
    [MF.SPOT, v('place', 0)],
    [MF.DIST_A, v('dist', 20)],
    [MF.MIC_A, v('micA', 2)],
    [MF.PATTERN_A, v('pattern', 2)],
    [MF.ANGLE_A, v('angle', 0)],
    [MF.MIC_B, v('micB', -1)],
    [MF.DIST_B, v('distB', 3)],
    [MF.PATTERN_B, v('patternB', 0)],
    [MF.BLEND, v('blend', 0)],
    [MF.ALIGN, v('align', 0)],
    // The strip's Width becomes the far pair's spacing (20 cm … 1.6 m).
    [MF.SPACING_B, 0.2 + 1.4 * Math.max(0, Math.min(1, v('width', 0.35)))],
    [MF.FLOOR, 0.5],
  ];
}
