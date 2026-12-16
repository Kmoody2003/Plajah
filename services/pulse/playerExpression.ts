// Pulse 8.3 — Full 3-Axis MPE / MIDI 2.0 Per-Note Expression Across ALL 16 Chora Instruments.
//
// Drives all three per-voice expression dimensions into `plajah_audio.wasm` (`inst.expressionAt`):
//   1. Pitch Bend (-1..1 of bend range): microtonal scoops, delayed/accelerating vibrato, phrase-end
//      falls/doits (sax/brass), behind-bridge string bends (TONOS/FULGUR), portamento slides (bass),
//      zero pitch bend on acoustic pianos/EPs (CLAVIS/ELEKTRA).
//   2. Channel Pressure (0..1): breath/messa-di-voce/crescendo/taper on winds & brass (`AULOS`,
//      `CORNU`, `LYRA` sax/brass), bow-arm pressure on strings (`ARCO`, bowed `TONOS`), polyphonic
//      aftertouch swells on synths (`ONDA`, `AURA`, `BAJO`, `VOLTA`, `VELA`, `KLASMA`), organ/EP
//      expression swell (`CLAVIS`, `ELEKTRA`).
//   3. Timbre / Slide (MPE CC74 / MIDI 2.0 Per-Note Timbre, 0..1): reed brightness vs smoky subtone
//      taper on saxophones, bell flare on brass, bow-position / pick-to-decay timbre on strings &
//      guitars, wavetable morph & filter opening on synths.
//
// Everything is deterministic from the song seed so every screen hears the exact same performance.

import type { Instrument } from '../melos/beats/engine/InstrumentHost';
import { F as ONDA_F, MOD_SOURCE, O as ONDA_O, flt as ondaFlt, osc as ondaOsc } from '../melos/instruments/onda/params';
import { VOLTA } from '../melos/instruments/volta/params';
import { DEFAULT_HORN_FEEL, JAZZ_HORN_FEEL, hornAt, hornRng, planHornNote, type HornFeel, type HornNoteShape } from '../opus/hornExpression';
import type { PulseNoteEvent, PulseSeatId } from './algorithms';
import type { SeatRecipe } from './styles';

/** Bend range the renderer sets on an expressive seat (semitones): room for a horn fall or bend. */
export const EXPRESSION_BEND_SEMIS = 4;

const EXPRESSIVE_SEATS: ReadonlySet<PulseSeatId> = new Set([
  'lead', 'unique', 'guest', 'keys', 'harmony', 'pad', 'bass',
]);
const MELODIC_DYNAMICS_SEATS: ReadonlySet<PulseSeatId> = new Set(['lead', 'unique', 'guest', 'keys']);

export type ExpressionArchetype =
  | 'sax'
  | 'brass'
  | 'woodwind'
  | 'bowed'
  | 'worldPluck'
  | 'guitar'
  | 'bass'
  | 'keys'
  | 'synth';

export interface MpeNoteShape {
  horn: HornNoteShape;
  archetype: ExpressionArchetype;
  /** Per-note base pressure (0..1) and peak lift across the note's arc. */
  basePressure: number;
  peakPressure: number;
  /** Per-note base timbre (MPE CC74, 0..1) and arc lift. */
  baseTimbre: number;
  peakTimbre: number;
  /** Position (0..1) within the note where the dynamic peak occurs (0.35..0.68). */
  peakAt01: number;
  /** True when pitch bend should stay strictly 0 (e.g. pianos, Rhodes, polyphonic chord beds). */
  lockPitch: boolean;
}

export interface MpeExpressionFrame {
  bend: number;     // -1..1
  pressure: number; // 0..1
  timbre: number;   // 0..1
}

const BOWED_TONOS_RE = /erhu|haegeum|morin-khuur|sarangi|esraj|dilruba|kamancheh|rebab|hurdy-gurdy|nyckelharpa|hardanger|gusle|masenqo|goje/;

/** Classify any of the 16 Chora engines + preset into its physical MPE expression archetype. */
export function expressionArchetype(recipe: SeatRecipe): ExpressionArchetype {
  const p = `${recipe.preset} ${recipe.credit}`.toLowerCase();
  if (recipe.engine === 'clavis' || recipe.engine === 'elektra') return 'keys';
  if (recipe.engine === 'aulos') {
    return /sax|tenor|alto-sax|bari|soprano/.test(p) ? 'sax' : 'woodwind';
  }
  if (recipe.engine === 'cornu') return 'brass';
  if (recipe.engine === 'arco') return 'bowed';
  if (recipe.engine === 'tonos') return BOWED_TONOS_RE.test(p) ? 'bowed' : 'worldPluck';
  if (recipe.engine === 'fulgur') return 'guitar';
  if (recipe.engine === 'gravis' || recipe.engine === 'upright' || recipe.engine === 'bajo' || recipe.engine === 'klasma') {
    return 'bass';
  }
  if (recipe.engine === 'lyra') {
    if (/sax|tenor|bari|soprano|alto-smooth|alto-bebop/.test(p)) return 'sax';
    if (/trumpet|flugel|cornet|harmon|trombone|horn|brass|tuba|braam/.test(p)) return 'brass';
    if (/flute|clarinet|oboe|english-horn|cor-anglais|piccolo|traverso|whistle|ney|duduk/.test(p)) return 'woodwind';
    if (/violin|cello|viola|quartet|string|arco|contrabass|upright/.test(p)) return 'bowed';
    if (/guitar|nylon|strat|paf|shred|archtop|tele|funk-chop|bossa|flamenco|blues|fuzz|crunch/.test(p)) return 'guitar';
    if (/piano|grand|suitcase|rhodes|wurli|dyno|tine|clav|organ/.test(p)) return 'keys';
    if (/harp|koto|marimba|kalimba|bell|pluck/.test(p)) return 'worldPluck';
  }
  if (recipe.engine === 'vela' && /oud|harp|koto|marimba|kalimba|steelpan|bonang|rin|vibraphone|bell/.test(p)) {
    return 'worldPluck';
  }
  return 'synth';
}

/** Which 8.9 horn chair's character a Pulse patch plays with, or archetype tag (backward-compatible). */
export function expressionRig(recipe: SeatRecipe): string | null {
  const p = `${recipe.preset} ${recipe.credit}`.toLowerCase();
  const arch = expressionArchetype(recipe);
  if (arch === 'sax') {
    if (/tenor/.test(p)) return 'jzTenor';
    if (/bari/.test(p)) return 'jzBari';
    if (/soprano/.test(p)) return 'jzSoprano';
    if (/section|bigband/.test(p)) return 'jzSaxes';
    return 'jzAlto';
  }
  if (arch === 'brass') {
    if (/flugel|cornet/.test(p)) return 'jzCornet';
    if (/harmon|mute/.test(p)) return 'jzHarmon';
    if (/trombone/.test(p)) return 'jzTrombone';
    if (/tuba/.test(p)) return 'jzTuba';
    if (/quintet|section|ensemble|full-brass|stabs/.test(p)) return 'jzTrumpets';
    return 'jzTrumpet';
  }
  if (arch === 'woodwind') return 'jzClarinet';
  return arch;
}

const SYNTH_FEEL: HornFeel = {
  vibCents: 11, vibRateHz: 5.4, vibDelaySec: 0.40, terminal: 0.50,
  scoopChance: 0.12, scoopCents: 30, fallChance: 0, doitChance: 0, swellDb: 2.2, wobbleDb: 0.3,
};

const BOWED_FEEL: HornFeel = {
  vibCents: 14, vibRateHz: 5.5, vibDelaySec: 0.34, terminal: 0.32,
  scoopChance: 0.10, scoopCents: 22, fallChance: 0, doitChance: 0, swellDb: 3.8, wobbleDb: 0.35,
};

const PLUCK_GUITAR_FEEL: HornFeel = {
  vibCents: 11, vibRateHz: 5.3, vibDelaySec: 0.40, terminal: 0.40,
  scoopChance: 0.14, scoopCents: 38, fallChance: 0, doitChance: 0, swellDb: 1.8, wobbleDb: 0.18,
};

const FLAT_MPE_FEEL: HornFeel = {
  vibCents: 0, vibRateHz: 5.0, vibDelaySec: 1.0, terminal: 0,
  scoopChance: 0, scoopCents: 0, fallChance: 0, doitChance: 0, swellDb: 2.8, wobbleDb: 0.25,
};

export function feelFor(styleId: string, rig: string): HornFeel {
  if (rig === 'synth') return SYNTH_FEEL;
  if (rig === 'bowed') return BOWED_FEEL;
  if (rig === 'worldPluck' || rig === 'guitar') return PLUCK_GUITAR_FEEL;
  if (rig === 'keys' || rig === 'bass') return FLAT_MPE_FEEL;
  if (/jazz/.test(styleId)) return { ...JAZZ_HORN_FEEL['after-hours'], vibDelaySec: 0.34, scoopChance: 0.18 };
  if (/funk|disco/.test(styleId)) return { ...JAZZ_HORN_FEEL['big-band'], vibDelaySec: 0.30, scoopChance: 0.16 };
  if (/soul|trap-soul|boom/.test(styleId)) return { ...JAZZ_HORN_FEEL['classic-blues'], vibDelaySec: 0.34, scoopChance: 0.20 };
  if (/latin|reggaeton|afro/.test(styleId)) return { ...JAZZ_HORN_FEEL.kc, vibDelaySec: 0.32, scoopChance: 0.16 };
  // Club, noir & pop sax/brass: smoky, restrained vocal scoop, delayed natural jaw vibrato & breath swell
  return { ...DEFAULT_HORN_FEEL, scoopChance: 0.18, scoopCents: 36, vibCents: 16, vibDelaySec: 0.34, swellDb: 4.0 };
}

/** 1. Phrase dynamics on the melodic seats (in place, before rendering; deterministic). */
export function shapePhraseDynamics(notes: PulseNoteEvent[], seed: number, sectionStarts?: readonly number[]): number {
  let shaped = 0;
  const boundaries = sectionStarts && sectionStarts.length > 1 ? [...sectionStarts].sort((a, b) => a - b) : null;
  const crossesBoundary = (b0: number, b1: number) => {
    if (!boundaries) return false;
    for (const cut of boundaries) {
      if (cut > b0 + 0.001 && cut <= b1 + 0.001) return true;
    }
    return false;
  };
  for (const seat of MELODIC_DYNAMICS_SEATS) {
    const line = notes.filter((n) => n.seat === seat).sort((a, b) => a.beat - b.beat);
    if (line.length < 3) continue;
    const r = hornRng((seed ^ seat.length * 0x51ed27) >>> 0);
    let a = 0;
    for (let i = 1; i <= line.length; i++) {
      const prevEnd = line[i - 1].beat + line[i - 1].len;
      if (
        i < line.length &&
        !crossesBoundary(line[i - 1].beat, line[i].beat) &&
        line[i].beat - prevEnd < 1 &&
        line[i].beat - line[a].beat < 16
      ) continue;
      const ph = line.slice(a, i);
      a = i;
      if (ph.length < 3) continue;
      let peak = 0;
      for (let k = 1; k < ph.length; k++) if (ph[k].midi > ph[peak].midi) peak = k;
      ph.forEach((n, k) => {
        const toPeak = k <= peak ? k / Math.max(1, peak) : 1 - (k - peak) / Math.max(1, ph.length - 1 - peak);
        let m = 0.86 + 0.2 * toPeak;
        if (k === 0) m *= 1.05;
        if (n.len < 0.3 && k > 0 && k < ph.length - 1) m *= 0.86;
        if (k === ph.length - 1) m *= n.len >= 1 ? 0.94 : 0.9;
        m *= 0.97 + r() * 0.06;
        n.vel = Math.max(0.08, Math.min(1, n.vel * m));
        shaped++;
      });
    }
  }
  return shaped;
}

/** 2. Full 3-axis MPE / MIDI 2.0 per-note motion for ANY active seat across the whole song. */
const planCache = new WeakMap<PulseNoteEvent[], Map<string, Map<PulseNoteEvent, MpeNoteShape>>>();

export function planSeatMotion(
  notes: PulseNoteEvent[],
  seatId: PulseSeatId,
  recipe: SeatRecipe,
  styleId: string,
  bpm: number,
  seed: number,
): Map<PulseNoteEvent, MpeNoteShape> | null {
  if (!EXPRESSIVE_SEATS.has(seatId)) return null;
  const rig = expressionRig(recipe);
  if (!rig) return null;
  const arch = expressionArchetype(recipe);
  const key = `${seatId}|${recipe.engine}|${recipe.preset}`;
  let byKey = planCache.get(notes);
  if (!byKey) planCache.set(notes, (byKey = new Map()));
  const hit = byKey.get(key);
  if (hit) return hit;

  const spb = 60 / bpm;
  const feel = feelFor(styleId, rig);
  const minHoldSec = arch === 'bass' || seatId === 'harmony' ? 0.09 : 0.10;
  const line = notes.filter((n) => n.seat === seatId && n.len * spb >= minHoldSec).sort((a, b) => a.beat - b.beat);
  const out = new Map<PulseNoteEvent, MpeNoteShape>();
  const isHorn = arch === 'sax' || arch === 'brass' || arch === 'woodwind';
  const chair = isHorn ? rig : 'jzAlto';
  // Lock pitch on pianos/EPs, bass (bass slides use explicit pitchBend), and polyphonic chord pads/harmony
  const lockPitch =
    arch === 'keys' ||
    arch === 'bass' ||
    ((seatId === 'harmony' || seatId === 'pad') && !isHorn && arch !== 'bowed');

  let prevEnd = -99;
  let pStart = 0;
  for (let k = 0; k < line.length; k++) {
    const n = line[k];
    const at = n.beat * spb;
    const hold = n.len * spb;
    if (k > 0 && at - prevEnd > 0.3) pStart = k;
    let pEnd = k;
    while (pEnd + 1 < line.length && line[pEnd + 1].beat * spb - (line[pEnd].beat + line[pEnd].len) * spb <= 0.3) pEnd++;
    const t0 = line[pStart].beat * spb;
    const t1 = (line[pEnd].beat + line[pEnd].len) * spb;
    const next = line[k + 1];
    const phrasePos = pEnd > pStart ? (at - t0) / Math.max(0.05, t1 - t0) : 0.5;
    const r = hornRng((seed ^ Math.imul(k + 1, 0x9e3779b1) ^ (seatId.length * 131)) >>> 0);
    const horn = planHornNote(chair, {
      at, hold, velocity: n.vel,
      gapBefore: at - prevEnd,
      gapAfter: next ? next.beat * spb - (at + hold) : 9,
      phrasePos,
      phraseSec: t1 - t0,
    }, feel, r);

    if (lockPitch) {
      horn.tuneCents = 0;
      horn.driftCents = 0;
      horn.scoopCents = 0;
      horn.scoopSec = 0;
      horn.vibCents = 0;
      horn.endCents = 0;
      horn.endSec = 0;
    } else if (arch === 'synth' || arch === 'worldPluck' || arch === 'guitar' || arch === 'bowed') {
      horn.tuneCents *= arch === 'bowed' ? 0.35 : 0.25;
      horn.driftCents *= arch === 'bowed' ? 0.45 : 0.3;
      horn.endCents = 0;
      horn.endSec = 0;
    } else if (isHorn) {
      // Professional studio intonation: tight pitch center (<= ±4 cents) so acoustic horns/saxes never sound sour!
      horn.tuneCents = Math.max(-4, Math.min(4, horn.tuneCents * 0.42));
      horn.driftCents = Math.max(-3.5, Math.min(3.5, horn.driftCents * 0.45));
      // Only bloom vibrato on genuinely sustained notes (>= 0.52s) — short moving 8ths stay crisp & clean!
      if (hold < 0.52) horn.vibCents = 0;
    }
    if (!lockPitch && hold < 0.48 && (arch === 'bowed' || arch === 'synth' || arch === 'guitar' || arch === 'worldPluck')) {
      horn.vibCents = 0;
    }
    if (n.slide || n.pitchBend !== undefined) {
      horn.scoopCents = 0;
      horn.scoopSec = 0;
    }

    // Realize explicit musical notation articulations & dynamic hairpins directly into MPE physics!
    if (!lockPitch && n.articulation === 'scoop' && !n.slide) {
      horn.scoopCents = Math.min(horn.scoopCents, -75);
      horn.scoopSec = Math.max(horn.scoopSec, Math.min(0.095, hold * 0.28));
    } else if (!lockPitch && n.articulation === 'fall' && hold >= 0.45 && (isHorn || arch === 'bowed' || arch === 'synth')) {
      horn.endCents = Math.min(horn.endCents, isHorn ? -130 : -65);
      horn.endSec = Math.max(horn.endSec, Math.min(0.20, hold * 0.30));
    }

    // Calibrate MPE Pressure (0..1) and Timbre/CC74 (0..1) per instrument family & note velocity
    const vel = Math.max(0.15, Math.min(1, n.vel));
    const accentLift = n.accent || n.articulation === 'marcato' ? 0.16 : 0;
    const phraseCurve = Math.sin(Math.min(1, Math.max(0, phrasePos)) * Math.PI);
    let basePressure = 0.24 + vel * 0.30;
    let peakPressure = Math.min(0.96, basePressure + 0.22 + phraseCurve * 0.18 + accentLift);
    let baseTimbre = 0.22 + vel * 0.28;
    let peakTimbre = Math.min(0.94, baseTimbre + 0.24 + phraseCurve * 0.16 + accentLift);
    let peakAt01 = 0.45 + (r() - 0.5) * 0.24;

    if (arch === 'sax') {
      // Sultry breath swell: soft subtone attack -> rich vocal middle -> warm tapering breath release
      basePressure = 0.26 + vel * 0.28;
      peakPressure = Math.min(0.95, 0.54 + vel * 0.34 + phraseCurve * 0.12);
      baseTimbre = 0.20 + vel * 0.24;
      peakTimbre = Math.min(0.86, 0.46 + vel * 0.30 + accentLift);
      peakAt01 = hold >= 0.45 ? 0.52 + (r() - 0.5) * 0.18 : 0.36;
    } else if (arch === 'brass') {
      // Crisp lip attack -> blazing cuivré brass bloom
      basePressure = 0.34 + vel * 0.32;
      peakPressure = Math.min(0.98, 0.62 + vel * 0.34 + accentLift);
      baseTimbre = 0.30 + vel * 0.30;
      peakTimbre = Math.min(0.96, 0.60 + vel * 0.34);
      peakAt01 = 0.38;
    } else if (arch === 'bowed') {
      // Messa di voce bow-arm swell on long lines; crisp bow bite on short spiccato
      basePressure = hold < 0.28 ? 0.56 + vel * 0.28 : 0.28 + vel * 0.24;
      peakPressure = Math.min(0.95, 0.58 + vel * 0.32 + phraseCurve * 0.12);
      baseTimbre = 0.26 + vel * 0.26;
      peakTimbre = Math.min(0.90, 0.52 + vel * 0.30);
      peakAt01 = hold < 0.28 ? 0.22 : 0.56;
    } else if (arch === 'bass') {
      // Tight authoritative attack -> expressive harmonic push on slides, accents & melodic holds
      const slideLift = n.slide || n.pitchBend !== undefined ? 0.14 : 0;
      basePressure = 0.28 + vel * 0.34 + accentLift * 0.85;
      peakPressure = Math.min(0.96, basePressure + 0.20 + slideLift + phraseCurve * 0.10);
      baseTimbre = 0.22 + vel * 0.32 + accentLift * 0.85;
      peakTimbre = Math.min(0.95, baseTimbre + 0.24 + slideLift + phraseCurve * 0.12);
      peakAt01 = n.slide ? 0.48 : 0.30;
    } else if (arch === 'keys') {
      // Natural hammer/tine strike settling gently; organs swell with phrase
      basePressure = 0.28 + vel * 0.32;
      peakPressure = Math.min(0.88, basePressure + 0.18 + phraseCurve * 0.14);
      baseTimbre = 0.32 + vel * 0.32;
      peakTimbre = Math.min(0.86, baseTimbre + 0.14);
      peakAt01 = 0.42;
    } else if (arch === 'worldPluck' || arch === 'guitar') {
      // Bright pick/pluck attack evolving into warm sympathetic body ring
      basePressure = 0.38 + vel * 0.34;
      peakPressure = Math.min(0.92, basePressure + 0.16);
      baseTimbre = 0.46 + vel * 0.32;
      peakTimbre = Math.max(0.16, baseTimbre - 0.18); // bright onset -> warm tail
      peakAt01 = 0.20;
    }

    // Apply notational articulation & hairpin shaping on top of instrument-family baseline
    if (n.articulation === 'staccato') {
      peakAt01 = 0.14;
      baseTimbre = Math.min(0.94, baseTimbre + 0.12);
    } else if (n.articulation === 'marcato') {
      peakAt01 = 0.18;
      basePressure = Math.min(0.95, basePressure + 0.14);
      peakPressure = Math.min(0.98, peakPressure + 0.10);
    } else if (n.articulation === 'tenuto' || n.slur === 'mid') {
      peakAt01 = 0.52;
      basePressure = Math.min(0.88, basePressure + 0.06);
    } else if (n.articulation === 'ghost') {
      basePressure *= 0.68;
      peakPressure *= 0.72;
      baseTimbre *= 0.75;
    }
    if (n.hairpin === 'cresc') {
      peakAt01 = 0.84;
      basePressure = Math.max(0.18, basePressure * 0.82);
      peakPressure = Math.min(0.98, peakPressure + 0.12);
      peakTimbre = Math.min(0.96, peakTimbre + 0.10);
    } else if (n.hairpin === 'dim') {
      peakAt01 = 0.18;
      peakPressure = Math.max(basePressure, peakPressure * 0.90);
    } else if (n.hairpin === 'swell') {
      peakAt01 = 0.52;
    }

    out.set(n, {
      horn,
      archetype: arch,
      basePressure,
      peakPressure,
      baseTimbre,
      peakTimbre,
      peakAt01,
      lockPitch,
    });
    prevEnd = Math.max(prevEnd, at + hold);
  }
  byKey.set(key, out);
  return out;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Evaluate full 3-axis MPE / MIDI 2.0 expression `(bend, pressure, timbre)` at song time `sec`. */
export function mpeAt(shape: MpeNoteShape, sec: number): MpeExpressionFrame {
  const { horn } = shape;
  const clampedSec = Math.max(horn.start, Math.min(sec, horn.start + horn.hold));
  const h = hornAt(horn, clampedSec);
  const u = horn.hold > 1e-4 ? clamp01((clampedSec - horn.start) / horn.hold) : 0;

  // Smooth attack -> peakAt01 -> expressive taper bell curve
  const p = Math.max(0.12, Math.min(0.88, shape.peakAt01));
  const arch01 = u <= p
    ? Math.sin((u / p) * Math.PI * 0.5)
    : Math.cos(((u - p) / (1 - p)) * Math.PI * 0.5);

  // Fold real horn breath dB contour (`h.db`) into pressure & timbre so sax/brass breathe organically!
  const breathLift = Math.max(-0.22, Math.min(0.24, h.db / 14));
  const bend = shape.lockPitch ? 0 : Math.max(-1, Math.min(1, h.cents / (100 * EXPRESSION_BEND_SEMIS)));
  const pressure = clamp01(shape.basePressure + (shape.peakPressure - shape.basePressure) * arch01 + breathLift);
  const timbre = clamp01(shape.baseTimbre + (shape.peakTimbre - shape.baseTimbre) * arch01 + breathLift * 0.65);

  return { bend, pressure, timbre };
}

/** Backward-compatible pitch bend helper (−1..1 of EXPRESSION_BEND_SEMIS). */
export function bendAt(shape: MpeNoteShape | HornNoteShape, sec: number): number {
  if ('horn' in shape) return mpeAt(shape, sec).bend;
  const h = hornAt(shape, Math.min(sec, shape.start + shape.hold));
  return Math.max(-1, Math.min(1, h.cents / (100 * EXPRESSION_BEND_SEMIS)));
}

/**
 * Wire subtle, musical MPE / MIDI 2.0 per-voice modulation routes into high-index free slots (28..31)
 * on ONDA, AURA, BAJO & VOLTA so per-note `pressure` and `timbre` directly animate every voice's
 * filter cutoff, wavetable morph, wavefold & analog drive without overwriting preset routes `0..27`.
 */
export function wireSynthMpeRoutes(inst: Instrument, recipe: SeatRecipe, seatId: PulseSeatId): void {
  const isBass = seatId === 'bass';
  if (recipe.engine === 'onda') {
    inst.setRoute(28, MOD_SOURCE.Pressure, ondaFlt(0, ONDA_F.CUTOFF), isBass ? 0.14 : 0.22, 0);
    inst.setRoute(29, MOD_SOURCE.Timbre, ondaOsc(0, ONDA_O.MORPH), 0.26, 0);
    inst.setRoute(30, MOD_SOURCE.Timbre, ondaFlt(0, ONDA_F.RES), 0.10, 0);
    inst.setRoute(31, MOD_SOURCE.Pressure, ondaFlt(0, ONDA_F.DRIVE), 0.14, 0);
  } else if (recipe.engine === 'aura') {
    inst.setRoute(28, MOD_SOURCE.Pressure, ondaFlt(0, ONDA_F.CUTOFF), isBass ? 0.14 : 0.20, 0);
    inst.setRoute(29, MOD_SOURCE.Timbre, ondaFlt(0, ONDA_F.RES), 0.12, 0);
    inst.setRoute(30, MOD_SOURCE.Pressure, ondaFlt(0, ONDA_F.DRIVE), 0.14, 0);
  } else if (recipe.engine === 'bajo') {
    inst.setRoute(28, MOD_SOURCE.Pressure, ondaFlt(0, ONDA_F.CUTOFF), 0.16, 0);
    inst.setRoute(29, MOD_SOURCE.Timbre, ondaFlt(0, ONDA_F.DRIVE), 0.18, 0);
  } else if (recipe.engine === 'volta') {
    inst.setRoute(28, MOD_SOURCE.Pressure, VOLTA.LADDER_CUTOFF, isBass ? 0.14 : 0.22, 0);
    inst.setRoute(29, MOD_SOURCE.Timbre, VOLTA.WAVEFOLD, 0.22, 0);
    inst.setRoute(30, MOD_SOURCE.Timbre, VOLTA.SVF_CUTOFF, 0.16, 0);
    inst.setRoute(31, MOD_SOURCE.Pressure, VOLTA.LADDER_DRIVE, 0.14, 0);
  }
}
