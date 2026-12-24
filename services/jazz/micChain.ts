// Channel 8.9 Blue Lantern — In-Model Studio Microphone Modeling Signal Chain (`micChain.ts`).
//
// Wires Plajah's native Rust/WASM multi-tap in-model microphone field (`micfield.rs`, ABI 29,
// param block `3400..3412`) AND vintage microphone capsule/preamp tonal voicing into every
// chair of the Blue Lantern 8.9 jazz mix — modeled after classic Blue Note, Impulse!, and
// Capitol Studios jazz sessions (vintage ribbons on brass/strings, 1950s tube LDCs on saxes,
// upright bass & piano, small-diaphragm pencil pairs on overheads/guitar, dynamics on kit).
//
// Applied strictly when `score.groove === true` so Opus 8.4 concert-hall acoustics remain
// untouched.

import { MIC_MODELS } from '../melos/beats/fx/micModels';
import type { OpusRigId } from '../opus/types';

/** Native Rust/WASM `micfield.rs` parameter IDs (`MIC_BASE = 3400`). */
export const MF = {
  ON: 3400,
  SPOT: 3401,      // 0..3 placement index (per instrument body in micfield.rs)
  DIST_A: 3402,    // spot mic A distance in cm (1..800)
  MIC_A: 3403,     // 0..13 index into MIC_MODELS
  PATTERN_A: 3404, // 0 Omni .. 5 Figure-8 (multi-pattern mics)
  ANGLE_A: 3405,   // off-axis angle in degrees (0..180)
  MIC_B: 3406,     // -1 none, or 0..13 spaced stereo pair B
  DIST_B: 3407,    // far pair B distance in meters (0.3..10)
  PATTERN_B: 3408, // 0..5 pattern for far pair B
  BLEND: 3409,     // 0 all spot A .. 1 all stereo pair B
  ALIGN: 3410,     // 0 natural TOF .. 1 time-aligned B to A
  SPACING_B: 3411, // meters between stereo pair B (0..3)
  FLOOR: 3412,     // 0..1 physical studio floor reflection
} as const;

/** Indices into `MIC_MODELS` (`services/melos/beats/fx/micModels.ts`). */
export const MIC_ID = {
  TUBE_VELVET: 0,      // 1950s U47-class warm tube LDC
  TUBE_SILK: 1,        // 1960s U67-class open-top tube LDC
  FET_STUDIO: 2,       // U87-class solid-state studio LDC
  TUBE_BRIGHT: 3,      // C12-class airy brass-capsule tube LDC
  FET_MULTI: 4,        // 414-class modern multi-pattern FET
  SDC_PENCIL: 5,       // KM84-class small-diaphragm cardioid pencil
  DYN_SNARE: 6,        // 57-class instrument dynamic
  DYN_BROADCAST: 7,    // SM7-class end-address dynamic
  DYN_TOM_BRASS: 8,    // 421-class large-capsule dynamic
  DYN_VARD: 9,         // RE20-class variable-D dynamic
  RIBBON_VINTAGE: 10,  // 1930s-40s RCA 44-class dark silky figure-8 ribbon
  RIBBON_MODERN: 11,   // R121-class high-SPL offset figure-8 ribbon
  DYN_KICK: 12,        // D112-class kick dynamic
  OMNI_MEAS: 13,       // Flat omni measurement capsule
} as const;

export interface MicFieldParams {
  spot: number;
  distACm: number;
  micA: number;
  patternA: number;
  angleADeg: number;
  micB: number;
  distBM: number;
  patternB: number;
  blend: number;
  align: number;
  spacingBM: number;
  floor: number;
}

export interface CapsuleVoicing {
  /** Low/body shelf or proximity warmth center (Hz, Q, dB). */
  bodyHz: number;
  bodyQ: number;
  bodyDb: number;
  /** Presence / capsule air or ribbon silky roll-off filter (Hz, Q, dB). */
  tameHz: number;
  tameQ: number;
  tameDb: number;
  /** Gentle transformer/tube harmonic warmth (0..0.35; applied softly pre-room). */
  preampDrive: number;
  /** Trim multiplier to compensate for MicField tap normalization so mix balance stays locked. */
  gainTrim: number;
}

export interface BlueLanternMicChannel {
  /** Primary studio microphone model index (`MIC_MODELS`). */
  micIndex: number;
  /** Human-readable locker label for HUD / diagnostics. */
  label: string;
  /** Physical placement description. */
  placement: string;
  /** True when the chair's WASM engine natively publishes multi-radiator taps to `micfield.rs`. */
  nativeMicField: boolean;
  /** Native WASM `micfield.rs` parameters (written to `3400..3412` when `nativeMicField` is true). */
  field?: MicFieldParams;
  /** Matched vintage microphone capsule + preamp coloration. */
  capsule: CapsuleVoicing;
}

const makeNative = (
  micA: number,
  placement: string,
  field: Omit<MicFieldParams, 'micA'>,
  capsule: CapsuleVoicing,
): BlueLanternMicChannel => ({
  micIndex: micA,
  label: MIC_MODELS[micA]?.name ?? 'Studio Mic',
  placement,
  nativeMicField: true,
  field: { micA, ...field },
  capsule,
});

const makeCapsuleOnly = (
  micIndex: number,
  placement: string,
  capsule: CapsuleVoicing,
): BlueLanternMicChannel => ({
  micIndex,
  label: MIC_MODELS[micIndex]?.name ?? 'Studio Mic',
  placement,
  nativeMicField: false,
  capsule,
});

/** Level of each string section without the in-model spot mic, matched to what it gave with it
 *  (mean steady level of six held notes at mp and mf, scripts/opus/jazzStringsBench.ts, 2026-12-24) so the band's balance holds. */
const STRING_SECTION_TRIM = { violin1: 1.15, violin2: 1.05, viola: 0.9, cello: 1.13 };

/**
 * Complete Blue Lantern 8.9 studio microphone locker & placement patch sheet.
 * Every chair is miked the way Rudy Van Gelder, Roy DuNann, or Al Schmitt would set up the room.
 */
export const BLUE_LANTERN_MIC_CHAIN: Partial<Record<OpusRigId, BlueLanternMicChannel>> = {
  // ── Front-Line Brass: Vintage Ribbons tame harsh on-axis bell beams & add lush chest proximity! ──
  // Mono spot Mic A feeds our 3D stage panner & 16-ch club acoustics for razor-sharp localization + 3x faster RTF!
  jzTrumpet: makeNative(
    MIC_ID.RIBBON_VINTAGE,
    'Off-axis bell (36 cm, 18°) — RCA 44-class vintage ribbon',
    { spot: 1, distACm: 36, patternA: 5, angleADeg: 18, micB: -1, distBM: 1.7, patternB: 2, blend: 0, align: 0, spacingBM: 0.75, floor: 0.24 },
    { bodyHz: 420, bodyQ: 0.85, bodyDb: 1.4, tameHz: 4800, tameQ: 1.0, tameDb: -1.8, preampDrive: 0.14, gainTrim: 1.06 },
  ),
  jzCornet: makeNative(
    MIC_ID.RIBBON_VINTAGE,
    'Off-axis warm bell (32 cm, 20°) — vintage ribbon',
    { spot: 1, distACm: 32, patternA: 5, angleADeg: 20, micB: -1, distBM: 1.6, patternB: 1, blend: 0, align: 0, spacingBM: 0.7, floor: 0.26 },
    { bodyHz: 380, bodyQ: 0.85, bodyDb: 1.6, tameHz: 4400, tameQ: 1.0, tameDb: -2.0, preampDrive: 0.16, gainTrim: 1.06 },
  ),
  jzHarmon: makeNative(
    MIC_ID.TUBE_VELVET,
    'Close on stemless Harmon mute (24 cm, 12°) — 1950s tube LDC',
    { spot: 0, distACm: 24, patternA: 2, angleADeg: 12, micB: -1, distBM: 1.5, patternB: 5, blend: 0, align: 0, spacingBM: 0.65, floor: 0.20 },
    { bodyHz: 520, bodyQ: 0.9, bodyDb: 1.5, tameHz: 3600, tameQ: 1.15, tameDb: -1.6, preampDrive: 0.15, gainTrim: 1.05 },
  ),
  jzTrumpets: makeNative(
    MIC_ID.RIBBON_MODERN,
    'Section distance (110 cm) — offset brass ribbon',
    { spot: 3, distACm: 110, patternA: 5, angleADeg: 10, micB: -1, distBM: 2.2, patternB: 1, blend: 0, align: 0, spacingBM: 1.1, floor: 0.24 },
    { bodyHz: 480, bodyQ: 0.85, bodyDb: 1.2, tameHz: 5000, tameQ: 1.0, tameDb: -1.8, preampDrive: 0.12, gainTrim: 1.06 },
  ),
  jzTrombone: makeNative(
    MIC_ID.RIBBON_MODERN,
    'Off-axis bell (44 cm, 22°) — high-SPL offset ribbon',
    { spot: 1, distACm: 44, patternA: 5, angleADeg: 22, micB: -1, distBM: 1.8, patternB: 2, blend: 0, align: 0, spacingBM: 0.8, floor: 0.26 },
    { bodyHz: 260, bodyQ: 0.8, bodyDb: 1.8, tameHz: 3400, tameQ: 1.05, tameDb: -1.6, preampDrive: 0.14, gainTrim: 1.06 },
  ),
  jzTrombones: makeNative(
    MIC_ID.RIBBON_MODERN,
    'Brass riser distance (120 cm) — offset ribbon',
    { spot: 3, distACm: 120, patternA: 5, angleADeg: 12, micB: -1, distBM: 2.2, patternB: 1, blend: 0, align: 0, spacingBM: 1.1, floor: 0.24 },
    { bodyHz: 250, bodyQ: 0.8, bodyDb: 1.6, tameHz: 3200, tameQ: 1.05, tameDb: -1.8, preampDrive: 0.12, gainTrim: 1.06 },
  ),
  jzTuba: makeNative(
    MIC_ID.DYN_VARD,
    'Above upright bell (60 cm) — Variable-D broadcast dynamic',
    { spot: 0, distACm: 60, patternA: 3, angleADeg: 15, micB: -1, distBM: 1.8, patternB: 0, blend: 0, align: 0, spacingBM: 0.8, floor: 0.28 },
    { bodyHz: 115, bodyQ: 0.78, bodyDb: 2.0, tameHz: 2400, tameQ: 1.0, tameDb: -1.5, preampDrive: 0.12, gainTrim: 1.05 },
  ),

  // ── Woodwinds / Saxophones: Classic 1950s Tube LDC Velvet balances tone holes + bell! ──
  jzTenor: makeNative(
    MIC_ID.TUBE_VELVET,
    'Above bell + keys (28 cm, 12°) — U47-class tube LDC',
    { spot: 2, distACm: 28, patternA: 2, angleADeg: 12, micB: -1, distBM: 1.6, patternB: 5, blend: 0, align: 0, spacingBM: 0.72, floor: 0.22 },
    { bodyHz: 320, bodyQ: 0.82, bodyDb: 1.8, tameHz: 3800, tameQ: 1.1, tameDb: -1.6, preampDrive: 0.16, gainTrim: 1.05 },
  ),
  jzAlto: makeNative(
    MIC_ID.TUBE_VELVET,
    'Above bell + keys (26 cm, 14°) — U47-class tube LDC',
    { spot: 2, distACm: 26, patternA: 2, angleADeg: 14, micB: -1, distBM: 1.6, patternB: 5, blend: 0, align: 0, spacingBM: 0.7, floor: 0.22 },
    { bodyHz: 420, bodyQ: 0.84, bodyDb: 1.4, tameHz: 4200, tameQ: 1.1, tameDb: -1.8, preampDrive: 0.14, gainTrim: 1.05 },
  ),
  jzVelvet: makeNative(
    MIC_ID.RIBBON_VINTAGE,
    'Close silky crooner ribbon above keys (24 cm, 16°)',
    { spot: 2, distACm: 24, patternA: 5, angleADeg: 16, micB: -1, distBM: 1.7, patternB: 1, blend: 0, align: 0, spacingBM: 0.75, floor: 0.22 },
    { bodyHz: 360, bodyQ: 0.8, bodyDb: 2.0, tameHz: 3600, tameQ: 1.0, tameDb: -2.2, preampDrive: 0.16, gainTrim: 1.06 },
  ),
  jzBari: makeNative(
    MIC_ID.TUBE_VELVET,
    'Lower bow + keys (36 cm, 10°) — U47-class tube LDC',
    { spot: 2, distACm: 36, patternA: 2, angleADeg: 10, micB: -1, distBM: 1.8, patternB: 2, blend: 0, align: 0, spacingBM: 0.8, floor: 0.26 },
    { bodyHz: 190, bodyQ: 0.8, bodyDb: 2.0, tameHz: 3200, tameQ: 1.1, tameDb: -1.5, preampDrive: 0.15, gainTrim: 1.05 },
  ),
  jzSoprano: makeNative(
    MIC_ID.TUBE_SILK,
    'Over keywork (30 cm, 18°) — 1960s silk tube LDC',
    { spot: 1, distACm: 30, patternA: 2, angleADeg: 18, micB: -1, distBM: 1.7, patternB: 5, blend: 0, align: 0, spacingBM: 0.75, floor: 0.20 },
    { bodyHz: 520, bodyQ: 0.85, bodyDb: 1.4, tameHz: 4600, tameQ: 1.1, tameDb: -2.0, preampDrive: 0.12, gainTrim: 1.05 },
  ),
  jzSaxes: makeNative(
    MIC_ID.RIBBON_VINTAGE,
    'Reed section ribbon (95 cm) — classic big-band figure-8',
    { spot: 3, distACm: 95, patternA: 5, angleADeg: 10, micB: -1, distBM: 2.0, patternB: 1, blend: 0, align: 0, spacingBM: 1.0, floor: 0.24 },
    { bodyHz: 340, bodyQ: 0.82, bodyDb: 1.6, tameHz: 4000, tameQ: 1.05, tameDb: -1.8, preampDrive: 0.14, gainTrim: 1.06 },
  ),
  jzClarinet: makeNative(
    MIC_ID.TUBE_SILK,
    'Above tone holes (28 cm, 14°) — 1960s silk tube LDC',
    { spot: 1, distACm: 28, patternA: 2, angleADeg: 14, micB: -1, distBM: 1.6, patternB: 1, blend: 0, align: 0, spacingBM: 0.7, floor: 0.20 },
    { bodyHz: 440, bodyQ: 0.85, bodyDb: 1.6, tameHz: 3500, tameQ: 1.15, tameDb: -1.8, preampDrive: 0.12, gainTrim: 1.05 },
  ),

  // ── Acoustic Pianos: True multi-tap soundboard bass/treble + stereo pencil pair! ──
  jzPiano: makeNative(
    MIC_ID.TUBE_SILK,
    'Mid-strings spot (32 cm) + SDC pencil stereo pair (0.72 m)',
    { spot: 1, distACm: 32, patternA: 2, angleADeg: 12, micB: MIC_ID.SDC_PENCIL, distBM: 1.05, patternB: 2, blend: 0.54, align: 1, spacingBM: 0.72, floor: 0.20 },
    { bodyHz: 240, bodyQ: 0.78, bodyDb: 1.4, tameHz: 4600, tameQ: 1.0, tameDb: -1.0, preampDrive: 0.10, gainTrim: 1.08 },
  ),
  jzUpright: makeNative(
    MIC_ID.TUBE_VELVET,
    'Open top soundboard (26 cm) — 1950s tube LDC',
    { spot: 0, distACm: 26, patternA: 2, angleADeg: 10, micB: -1, distBM: 0.95, patternB: 2, blend: 0, align: 1, spacingBM: 0.64, floor: 0.24 },
    { bodyHz: 260, bodyQ: 0.8, bodyDb: 1.6, tameHz: 4200, tameQ: 1.05, tameDb: -1.2, preampDrive: 0.14, gainTrim: 1.06 },
  ),
  jzFeltPiano: makeNative(
    MIC_ID.TUBE_VELVET,
    'Intimate close open-top hammers (20 cm) + silk stereo pair',
    { spot: 0, distACm: 20, patternA: 1, angleADeg: 8, micB: MIC_ID.TUBE_SILK, distBM: 0.85, patternB: 2, blend: 0.48, align: 1, spacingBM: 0.58, floor: 0.18 },
    { bodyHz: 210, bodyQ: 0.76, bodyDb: 1.8, tameHz: 4800, tameQ: 0.95, tameDb: -0.8, preampDrive: 0.12, gainTrim: 1.08 },
  ),

  // ── Plucked Guitars / Banjo ──
  jzGuitar: makeNative(
    MIC_ID.SDC_PENCIL,
    '12th fret archtop (22 cm, 16°) — cardioid pencil condenser',
    { spot: 0, distACm: 22, patternA: 2, angleADeg: 16, micB: -1, distBM: 1.1, patternB: 2, blend: 0, align: 1, spacingBM: 0.5, floor: 0.18 },
    { bodyHz: 240, bodyQ: 0.82, bodyDb: 1.6, tameHz: 3900, tameQ: 1.1, tameDb: -1.4, preampDrive: 0.12, gainTrim: 1.05 },
  ),
  jzBanjo: makeNative(
    MIC_ID.SDC_PENCIL,
    'Rim/neck join (26 cm, 22°) — cardioid pencil condenser',
    { spot: 0, distACm: 26, patternA: 2, angleADeg: 22, micB: -1, distBM: 1.2, patternB: 5, blend: 0, align: 1, spacingBM: 0.55, floor: 0.20 },
    { bodyHz: 340, bodyQ: 0.85, bodyDb: 1.5, tameHz: 4400, tameQ: 1.15, tameDb: -2.2, preampDrive: 0.12, gainTrim: 1.05 },
  ),

  // ── Blue Lantern string sections ──
  // The in-model mic is one microphone on ONE instrument: it sums a whole section to a single
  // point (measured: left and right 97-99 % alike on 2nd violins, violas and cellos), which is
  // what a chorus effect sounds like, not three or four players at their desks. The sections keep
  // the engine's own stage instead (each player at their own place, the two bodies of a desk left
  // and right) and only take the ribbon / tube capsule voicing and preamp here.
  violin1: makeCapsuleOnly(
    MIC_ID.RIBBON_VINTAGE,
    'Section overhead (1.6 m) — Capitol vintage ribbon',
    { bodyHz: 280, bodyQ: 0.78, bodyDb: 1.8, tameHz: 4200, tameQ: 1.1, tameDb: -2.6, preampDrive: 0.12, gainTrim: STRING_SECTION_TRIM.violin1 },
  ),
  violin2: makeCapsuleOnly(
    MIC_ID.RIBBON_VINTAGE,
    'Section overhead (1.6 m) — Capitol vintage ribbon',
    { bodyHz: 265, bodyQ: 0.78, bodyDb: 1.8, tameHz: 4000, tameQ: 1.1, tameDb: -2.6, preampDrive: 0.12, gainTrim: STRING_SECTION_TRIM.violin2 },
  ),
  viola: makeCapsuleOnly(
    MIC_ID.RIBBON_VINTAGE,
    'Section overhead (1.5 m) — vintage ribbon',
    { bodyHz: 225, bodyQ: 0.78, bodyDb: 1.9, tameHz: 3400, tameQ: 1.1, tameDb: -2.4, preampDrive: 0.12, gainTrim: STRING_SECTION_TRIM.viola },
  ),
  cello: makeCapsuleOnly(
    MIC_ID.TUBE_VELVET,
    'Section front (1.2 m) — 1950s tube LDC',
    { bodyHz: 175, bodyQ: 0.78, bodyDb: 2.0, tameHz: 2900, tameQ: 1.1, tameDb: -2.2, preampDrive: 0.14, gainTrim: STRING_SECTION_TRIM.cello },
  ),
  stringOrchestra: makeNative(
    MIC_ID.RIBBON_VINTAGE,
    'Capitol ribbon spot (85 cm) + wide Tube Silk pair (1.8 m)',
    { spot: 2, distACm: 85, patternA: 5, angleADeg: 8, micB: MIC_ID.TUBE_SILK, distBM: 1.8, patternB: 1, blend: 0.60, align: 0, spacingBM: 1.35, floor: 0.24 },
    { bodyHz: 245, bodyQ: 0.76, bodyDb: 1.8, tameHz: 3900, tameQ: 1.1, tameDb: -2.6, preampDrive: 0.12, gainTrim: 1.08 },
  ),

  // ── Non-MicField Engines (BANDSTAND, ELEKTRA, GRAVIS, METALLON, CLAVIS B3): Capsule + Preamp Stage ──
  jzBass: makeCapsuleOnly(
    MIC_ID.TUBE_VELVET,
    'Bridge & f-hole (22 cm) — warm proximity wood resonance',
    { bodyHz: 112, bodyQ: 0.76, bodyDb: 2.2, tameHz: 2600, tameQ: 1.05, tameDb: -1.4, preampDrive: 0.16, gainTrim: 1.02 },
  ),
  jzElecBass: makeCapsuleOnly(
    MIC_ID.DYN_VARD,
    'Cabinet edge + tube DI blend',
    { bodyHz: 105, bodyQ: 0.80, bodyDb: 1.8, tameHz: 2800, tameQ: 1.0, tameDb: -1.2, preampDrive: 0.14, gainTrim: 1.0 },
  ),
  jzOrgan: makeCapsuleOnly(
    MIC_ID.RIBBON_MODERN,
    'Stereo pair on upper Leslie horn + lower rotor dynamic',
    { bodyHz: 220, bodyQ: 0.78, bodyDb: 1.6, tameHz: 4600, tameQ: 1.0, tameDb: -1.2, preampDrive: 0.18, gainTrim: 1.02 },
  ),
  jzRhodes: makeCapsuleOnly(
    MIC_ID.RIBBON_MODERN,
    'Dual suitcase speakers off-axis (18 cm)',
    { bodyHz: 260, bodyQ: 0.80, bodyDb: 1.5, tameHz: 5200, tameQ: 0.95, tameDb: -0.8, preampDrive: 0.14, gainTrim: 1.02 },
  ),
  jzElecGuitar: makeCapsuleOnly(
    MIC_ID.RIBBON_MODERN,
    'Combo cone edge (8 cm) + room air',
    { bodyHz: 250, bodyQ: 0.82, bodyDb: 1.6, tameHz: 3800, tameQ: 1.05, tameDb: -1.6, preampDrive: 0.16, gainTrim: 1.02 },
  ),
  jzKick: makeCapsuleOnly(
    MIC_ID.DYN_KICK,
    'Outside resonant head (24 cm) — acoustic jazz boom & felt click',
    { bodyHz: 78, bodyQ: 0.85, bodyDb: 2.0, tameHz: 460, tameQ: 1.2, tameDb: -1.6, preampDrive: 0.14, gainTrim: 1.0 },
  ),
  jzSnare: makeCapsuleOnly(
    MIC_ID.DYN_SNARE,
    'Top rim (6 cm, 35°) — crisp brushes & wood rimshot',
    { bodyHz: 210, bodyQ: 0.85, bodyDb: 1.4, tameHz: 5400, tameQ: 1.0, tameDb: -0.9, preampDrive: 0.15, gainTrim: 1.02 },
  ),
  jzTom: makeCapsuleOnly(
    MIC_ID.DYN_TOM_BRASS,
    'Top head rim (8 cm)',
    { bodyHz: 155, bodyQ: 0.82, bodyDb: 1.8, tameHz: 3600, tameQ: 1.0, tameDb: -1.2, preampDrive: 0.12, gainTrim: 1.0 },
  ),
  jzRide: makeCapsuleOnly(
    MIC_ID.SDC_PENCIL,
    'Spaced jazz overhead pair (95 cm) — silky bronze ping',
    { bodyHz: 340, bodyQ: 0.8, bodyDb: 0.6, tameHz: 6800, tameQ: 0.95, tameDb: -1.4, preampDrive: 0.08, gainTrim: 1.0 },
  ),
  jzHat: makeCapsuleOnly(
    MIC_ID.SDC_PENCIL,
    'Side cardioid pencil (16 cm) — crisp chick without fizz',
    { bodyHz: 400, bodyQ: 0.8, bodyDb: 0.4, tameHz: 7600, tameQ: 1.0, tameDb: -1.8, preampDrive: 0.06, gainTrim: 1.0 },
  ),
  jzCrash: makeCapsuleOnly(
    MIC_ID.SDC_PENCIL,
    'Spaced overhead pair (105 cm)',
    { bodyHz: 320, bodyQ: 0.8, bodyDb: 0.6, tameHz: 6600, tameQ: 0.95, tameDb: -1.6, preampDrive: 0.08, gainTrim: 1.0 },
  ),
  jzVibes: makeCapsuleOnly(
    MIC_ID.TUBE_SILK,
    'Stereo overhead pair over aluminium bars (65 cm)',
    { bodyHz: 380, bodyQ: 0.8, bodyDb: 1.2, tameHz: 5800, tameQ: 1.0, tameDb: -1.0, preampDrive: 0.10, gainTrim: 1.02 },
  ),
};

/**
 * Append native Rust/WASM `micfield.rs` (`3400..3412`) parameters onto a chair's param array
 * when rendering on Blue Lantern (`score.groove === true`). Returns the matched channel spec if any.
 */
export function appendBlueLanternMicParams(
  rigId: OpusRigId,
  params: Array<[number, number]>,
): BlueLanternMicChannel | null {
  const ch = BLUE_LANTERN_MIC_CHAIN[rigId];
  if (!ch) return null;
  if (ch.nativeMicField && ch.field) {
    const f = ch.field;
    params.push(
      [MF.ON, 1],
      [MF.SPOT, f.spot],
      [MF.DIST_A, f.distACm],
      [MF.MIC_A, f.micA],
      [MF.PATTERN_A, f.patternA],
      [MF.ANGLE_A, f.angleADeg],
      [MF.MIC_B, f.micB],
      [MF.DIST_B, f.distBM],
      [MF.PATTERN_B, f.patternB],
      [MF.BLEND, f.blend],
      [MF.ALIGN, f.align],
      [MF.SPACING_B, f.spacingBM],
      [MF.FLOOR, f.floor],
    );
  }
  return ch;
}
