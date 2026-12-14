// Channel 8.9 — how the band places notes in time.
//
// Measured, not guessed. Studies of recorded jazz (Friberg & Sundström 2002 on ride cymbals;
// Ellis 1991 and the Jazzomat work on soloists, Pfleiderer et al. 2017) agree on three things:
//   1. The drummer's swing ratio falls as the tempo rises: long-short is near 3:1 at slow tempos,
//      about 2:1 around 180 bpm and close to even eighths by 300 bpm.
//   2. Soloists swing less than the drummer. They lay their downbeats late, by tens of
//      milliseconds at slow tempos and almost nothing when it's fast, but they land their
//      offbeats with the cymbal. The late downbeat is what makes a ratio smaller and relaxed.
//   3. Swing eighths are not even in weight: the offbeat is accented and the line is slurred
//      from the downbeat into it ("doo-BAH"), and notes in the middle of a run are ghosted.
// The style still has its own character (1920s two-beat bands lean dotted, the late 50s lounge
// plays it straight); the tempo curve moves that character up and down.

import type { OpusRigId } from '../opus/types';

/** Drummer's long:short ratio by tempo (piecewise linear). */
const RIDE_RATIO: Array<[number, number]> = [[50, 2.4], [100, 2.45], [140, 2.25], [180, 1.95], [220, 1.65], [260, 1.38], [300, 1.15]];

function interp(table: Array<[number, number]>, x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let k = 1; k < table.length; k++) {
    const [x1, y1] = table[k];
    const [x0, y0] = table[k - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1][1];
}

/** Ratio → where the offbeat eighth lands inside the beat (0.5 straight, 0.667 triplet). */
export const ratioToSwing = (r: number) => r / (1 + r);

/**
 * The drummer's offbeat position for a style range at a tempo. The style's range is its
 * character at the middle of its tempo range; the tempo curve shifts it.
 */
export function swingAt(styleSwing: [number, number], styleBpm: [number, number], bpm: number, t: number): number {
  const base = styleSwing[0] + (styleSwing[1] - styleSwing[0]) * t;
  if (styleSwing[1] <= 0.53) return base; // straight eighths stay straight
  const mid = (styleBpm[0] + styleBpm[1]) / 2;
  const shift = ratioToSwing(interp(RIDE_RATIO, bpm)) - ratioToSwing(interp(RIDE_RATIO, mid));
  return Math.max(0.52, Math.min(0.71, base + shift));
}

export type FeelClass = 'drums' | 'bass' | 'comp' | 'horn';

const HORNS = new Set<OpusRigId>([
  'jzCornet', 'jzTrumpet', 'jzHarmon', 'jzClarinet', 'jzAlto', 'jzTenor', 'jzVelvet', 'jzBari', 'jzSoprano', 'jzElecGuitar', 'jzTrombone',
  'jzSaxes', 'jzTrumpets', 'jzTrombones', 'stringOrchestra', 'violin1', 'violin2', 'frenchHorn', 'jzVibes', // a soloing vibraphonist phrases like a horn
]);
const DRUMS = new Set<OpusRigId>(['jzKick', 'jzSnare', 'jzBlock', 'jzRide', 'jzHat', 'jzCrash', 'jzTom']);
const BASS = new Set<OpusRigId>(['jzBass', 'jzTuba', 'jzElecBass']);

export function feelClass(rig: OpusRigId): FeelClass {
  if (DRUMS.has(rig)) return 'drums';
  if (BASS.has(rig)) return 'bass';
  if (HORNS.has(rig)) return 'horn';
  return 'comp';
}

// ── Measured on the Weimar Jazz Database ──────────────────────────────────────────────────────
// Soloists' timing against the annotated beat, median over 282 solos in 4/4 with a swing or
// two-beat feel (WJazzD 2.1, The Jazzomat Research Project, HfM Weimar; Open Database License,
// contents under the Database Contents License — see docs/jazz/jazz-channel-spec.md for the
// credit). Only these summary numbers are used; no solo is stored or replayed.

export type Era = 'trad' | 'swing' | 'bop' | 'cool';

/** Where a soloist's offbeat eighth lands in the beat, by tempo (median phase). */
const SOLO_OFFBEAT: Record<Era, Array<[number, number]>> = {
  trad: [[100, 0.652], [140, 0.667], [180, 0.642], [225, 0.648], [270, 0.624]],
  swing: [[100, 0.689], [140, 0.713], [180, 0.675], [225, 0.651], [270, 0.635]],
  bop: [[100, 0.7], [140, 0.685], [180, 0.655], [225, 0.636], [270, 0.641]],
  cool: [[100, 0.683], [140, 0.667], [180, 0.66], [225, 0.646], [270, 0.623]],
};

/** How late a soloist lays the downbeat (median ms), by tempo. The 1920s players sit on it. */
const SOLO_LAG_MS: Record<Era, Array<[number, number]>> = {
  trad: [[100, 30], [140, 14], [180, 6], [225, 3], [270, 5]],
  swing: [[100, 32], [140, 36], [180, 15], [225, 8], [270, 2]],
  bop: [[100, 41], [140, 29], [180, 21], [225, 13], [270, 8]],
  cool: [[100, 46], [140, 38], [180, 26], [225, 14], [270, 10]],
};

export const soloOffbeat = (era: Era, bpm: number) => interp(SOLO_OFFBEAT[era], bpm);
export const hornLagMs = (era: Era, bpm: number) => interp(SOLO_LAG_MS[era], bpm);

/** The era a stop's horn players phrase in. */
export function eraFor(style: string): Era {
  switch (style) {
    case 'nola': case 'classic-blues': return 'trad';
    case 'bebop': case 'hard-bop': case 'modal': case 'spiritual': return 'bop';
    case 'cool': case 'after-hours': case 'bossa': case 'fusion': case 'modern-jazz': return 'cool';
    default: return 'swing';
  }
}

/** Each horn's personal lean on top of the shared lag (some players sit further back). */
export const HORN_CHARACTER: Partial<Record<OpusRigId, number>> = {
  jzTenor: 1.15, jzVelvet: 1.2, jzHarmon: 1.15, jzBari: 1.05, jzSoprano: 0.9, jzElecGuitar: 0.95, jzTrombone: 1.05, jzCornet: 0.95, jzClarinet: 0.9,
  jzAlto: 0.9, jzTrumpet: 0.95, jzSaxes: 0.7, jzTrumpets: 0.55, jzTrombones: 0.65, stringOrchestra: 0.5, violin1: 0.5, violin2: 0.5, frenchHorn: 0.6, jzVibes: 0.85,
};

/** Rhythm-section pocket in ms: bass on top, piano a hair behind, guitar dead centre. */
export const POCKET_MS: Partial<Record<OpusRigId, number>> = {
  jzBass: -6, jzTuba: -4, jzElecBass: -4, jzRide: 0, jzHat: 3, jzKick: 0, jzSnare: 4, jzBlock: 0, jzCrash: 0, jzTom: 0,
  jzPiano: 5, jzUpright: 3, jzOrgan: 2, jzRhodes: 8, jzFeltPiano: 10, jzGuitar: -1, jzBanjo: -3,
};

/**
 * Swing eighth weighting for a horn line: offbeats lifted, downbeats into offbeats slurred,
 * the middle of a run ghosted now and then. Returns a velocity offset.
 */
export function eighthAccent(isOffbeat: boolean, isRunMiddle: boolean, isPeak: boolean, r: number): number {
  let v = isOffbeat ? 0.06 : -0.02;
  if (isPeak) v += 0.08;
  if (isRunMiddle && !isOffbeat && r < 0.3) v -= 0.14; // ghosted
  return v;
}
