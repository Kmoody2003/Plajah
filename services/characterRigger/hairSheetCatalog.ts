/**
 * hairSheetCatalog.ts — Curated row/style layout registry for Plajah's built-in multi-angle hair reference sheets.
 *
 * Many studio asset sheets depict 1–4 distinct hairstyles stacked in labeled horizontal turnaround rows
 * (`FRONT | 3/4 | PROFILE | BACK`), framed inside dark viewport borders with dashed guides and pedestals.
 * Matching a known sheet here gives creators exact row-level style labels and accurate 3D archetype mappings,
 * while pixel extraction (`hairSheetExtractor.ts`) still samples the selected cell's hair color, crown lift,
 * and fine silhouette variations — and any custom/uploaded sheet automatically falls back to pure computer vision.
 */

import type { HairSheetProfile } from '../../playkit/avatar/wardrobe/hairEngine';

export interface CuratedSheetStyleRow {
  label: string;
  hairStyleId: string;
  /** Vertical band [y0, y1] in normalized 0..1 sheet coordinates. */
  yRange: [number, number];
  /** Optional profile overrides tuned to match the visual proportions on this row. */
  profileOverrides?: Partial<HairSheetProfile>;
}

export interface CuratedHairSheetSpec {
  id: string;
  match: RegExp;
  cols: number;
  /** Content bounds [x0, y0, x1, y1] excluding outer viewport chrome & bottom color-checker bars. */
  contentRect: [number, number, number, number];
  rows: CuratedSheetStyleRow[];
}

export const CURATED_HAIR_SHEETS: CuratedHairSheetSpec[] = [
  {
    id: 'women-dreadlocks',
    match: /women.*dreadlock/i,
    cols: 4,
    contentRect: [0.16, 0.13, 0.94, 0.94],
    rows: [
      {
        label: 'Style 01: Long Natural Locs',
        hairStyleId: 'locsLong',
        yRange: [0.13, 0.40],
        profileOverrides: { backLengthRatio: 0.34, bangsCoverage: 0.0, crownLiftM: 0.013, waveAmplitude: 0.24, earExposed: false },
      },
      {
        label: 'Style 02: High Loc Bun Updo',
        hairStyleId: 'braidedUpdo',
        yRange: [0.40, 0.67],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.25, earExposed: true },
      },
      {
        label: 'Style 03: Medium Bob Locs',
        hairStyleId: 'locsShort',
        yRange: [0.67, 0.94],
        profileOverrides: { backLengthRatio: 0.21, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.26, earExposed: false },
      },
    ],
  },
  {
    id: 'women-curly-afro',
    match: /women.*curly.*afro/i,
    cols: 8,
    contentRect: [0.06, 0.09, 0.96, 0.94],
    rows: [
      {
        label: 'Style 01: Tight Afro',
        hairStyleId: 'twa',
        yRange: [0.09, 0.30],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.85, earExposed: true },
      },
      {
        label: 'Style 02: Voluminous Big Afro',
        hairStyleId: 'afro',
        yRange: [0.30, 0.51],
        profileOverrides: { backLengthRatio: 0.16, bangsCoverage: 0.0, crownLiftM: 0.024, waveAmplitude: 0.90, earExposed: false },
      },
      {
        label: 'Style 03: Natural High Puff',
        hairStyleId: 'afropuff',
        yRange: [0.51, 0.72],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.022, waveAmplitude: 0.86, earExposed: true },
      },
      {
        label: 'Style 04: Twist Out / Defined Coils',
        hairStyleId: 'curlyBob',
        yRange: [0.72, 0.94],
        profileOverrides: { backLengthRatio: 0.22, bangsCoverage: 0.0, crownLiftM: 0.016, waveAmplitude: 0.88, earExposed: false },
      },
    ],
  },
  {
    id: 'women-ponytail-bun',
    match: /ponytail.*bun|bun.*ponytail/i,
    cols: 4,
    contentRect: [0.05, 0.09, 0.95, 0.95],
    rows: [
      {
        label: 'Style 01: High Ponytail',
        hairStyleId: 'highPonyWaves',
        yRange: [0.09, 0.50],
        profileOverrides: { backLengthRatio: 0.34, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.52, earExposed: true },
      },
      {
        label: 'Style 02: High Bun',
        hairStyleId: 'bun',
        yRange: [0.50, 0.95],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.016, waveAmplitude: 0.22, earExposed: true },
      },
    ],
  },
  {
    id: 'women-braided-updos',
    match: /women.*braided.*updo/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.94],
    rows: [
      {
        label: 'Style 01: Box Braids',
        hairStyleId: 'boxbraids',
        yRange: [0.10, 0.52],
        profileOverrides: { backLengthRatio: 0.36, bangsCoverage: 0.0, crownLiftM: 0.012, waveAmplitude: 0.18, earExposed: false },
      },
      {
        label: 'Style 02: Braided Crown Updo',
        hairStyleId: 'braidedUpdo',
        yRange: [0.52, 0.94],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.24, earExposed: true },
      },
    ],
  },
  {
    id: 'women-formal-updos',
    match: /women.*formal.*updo/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.94],
    rows: [
      {
        label: 'Style 01: Formal Low Chignon',
        hairStyleId: 'lowbun',
        yRange: [0.10, 0.52],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.013, waveAmplitude: 0.25, earExposed: true },
      },
      {
        label: 'Style 02: Formal High Bun',
        hairStyleId: 'bun',
        yRange: [0.52, 0.94],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.016, waveAmplitude: 0.22, earExposed: true },
      },
    ],
  },
  {
    id: 'women-long-wavy',
    match: /women.*long.*wavy/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.94],
    rows: [
      {
        label: 'Long Flowing Waves',
        hairStyleId: 'longWavy',
        yRange: [0.10, 0.52],
        profileOverrides: { backLengthRatio: 0.36, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.58, earExposed: false },
      },
      {
        label: 'Side-Swept Long Waves',
        hairStyleId: 'sideSweep',
        yRange: [0.52, 0.94],
        profileOverrides: { backLengthRatio: 0.35, bangsCoverage: 0.42, partPosition: -0.52, crownLiftM: 0.015, waveAmplitude: 0.48, earExposed: false },
      },
    ],
  },
  {
    id: 'women-modern-shag',
    match: /women.*modern.*shag/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.94],
    rows: [
      {
        label: 'Wolf Cut / Curtain Bangs',
        hairStyleId: 'wolfcut',
        yRange: [0.10, 0.52],
        profileOverrides: { backLengthRatio: 0.26, bangsCoverage: 0.56, partPosition: 0.0, crownLiftM: 0.016, waveAmplitude: 0.52, earExposed: false },
      },
      {
        label: 'Modern Layered Shag',
        hairStyleId: 'shag',
        yRange: [0.52, 0.94],
        profileOverrides: { backLengthRatio: 0.21, bangsCoverage: 0.62, crownLiftM: 0.015, waveAmplitude: 0.48, earExposed: false },
      },
    ],
  },
  {
    id: 'women-straight-bob',
    match: /women.*straight.*bob/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.90],
    rows: [
      {
        label: 'Classic Straight Bob',
        hairStyleId: 'bob',
        yRange: [0.12, 0.90],
        profileOverrides: { backLengthRatio: 0.18, bangsCoverage: 0.0, crownLiftM: 0.012, waveAmplitude: 0.12, earExposed: false },
      },
    ],
  },
  {
    id: 'shoulder-length-lob',
    match: /shoulder.*length.*lob/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.90],
    rows: [
      {
        label: 'Shoulder Length Lob',
        hairStyleId: 'lob',
        yRange: [0.12, 0.90],
        profileOverrides: { backLengthRatio: 0.24, bangsCoverage: 0.0, crownLiftM: 0.013, waveAmplitude: 0.26, earExposed: false },
      },
    ],
  },
  {
    id: 'men-spiky-textured',
    match: /men.*spiky.*textured/i,
    cols: 5,
    contentRect: [0.05, 0.14, 0.95, 0.78],
    rows: [
      {
        label: 'Spiky Textured Cut',
        hairStyleId: 'spiky',
        yRange: [0.14, 0.78],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.24, earExposed: true },
      },
    ],
  },
  {
    id: 'short-crew-cut',
    match: /short.*crew.*cut/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.88],
    rows: [
      {
        label: 'Short Crew Cut',
        hairStyleId: 'crew',
        yRange: [0.12, 0.88],
        profileOverrides: { backLengthRatio: 0.10, bangsCoverage: 0.0, crownLiftM: 0.010, waveAmplitude: 0.14, earExposed: true },
      },
    ],
  },
  {
    id: 'man-afro-fade',
    match: /man.*afro.*fade/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.88],
    rows: [
      {
        label: 'High-Top Afro Fade',
        hairStyleId: 'highfade',
        yRange: [0.12, 0.88],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, crownLiftM: 0.022, waveAmplitude: 0.80, earExposed: true },
      },
    ],
  },
  {
    id: 'men-dreadlocks-braided',
    match: /men.*dreadlock.*braid/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.94],
    rows: [
      {
        label: 'Short Natural Locs',
        hairStyleId: 'locsShort',
        yRange: [0.10, 0.38],
        profileOverrides: { backLengthRatio: 0.18, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.24, earExposed: false },
      },
      {
        label: 'Locs Tied Back',
        hairStyleId: 'locsTied',
        yRange: [0.38, 0.66],
        profileOverrides: { backLengthRatio: 0.28, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.22, earExposed: true },
      },
      {
        label: 'Cornrows',
        hairStyleId: 'cornrows',
        yRange: [0.66, 0.94],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.009, waveAmplitude: 0.15, earExposed: true },
      },
    ],
  },
  {
    id: 'men-curly-hair',
    match: /men.*curly.*hair/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.92],
    rows: [
      {
        label: 'Curly Top Fade',
        hairStyleId: 'curlytop',
        yRange: [0.10, 0.51],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.019, waveAmplitude: 0.80, earExposed: true },
      },
      {
        label: 'Loose Natural Curls',
        hairStyleId: 'curls',
        yRange: [0.51, 0.92],
        profileOverrides: { backLengthRatio: 0.15, bangsCoverage: 0.0, crownLiftM: 0.020, waveAmplitude: 0.78, earExposed: false },
      },
    ],
  },
  {
    id: 'men-classic-haircut',
    match: /men.*classic.*haircut/i,
    cols: 4,
    contentRect: [0.06, 0.10, 0.95, 0.92],
    rows: [
      {
        label: 'Classic Side Part',
        hairStyleId: 'sidepart',
        yRange: [0.10, 0.51],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, partPosition: -0.38, crownLiftM: 0.013, waveAmplitude: 0.16, earExposed: true },
      },
      {
        label: 'Slick Back / Pompadour',
        hairStyleId: 'pompadour',
        yRange: [0.51, 0.92],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.020, waveAmplitude: 0.18, earExposed: true },
      },
    ],
  },
  {
    id: 'men-long-hair',
    match: /men.*long.*hair/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.90],
    rows: [
      {
        label: 'Long Straight Hair',
        hairStyleId: 'longStraight',
        yRange: [0.12, 0.90],
        profileOverrides: { backLengthRatio: 0.34, bangsCoverage: 0.0, crownLiftM: 0.012, waveAmplitude: 0.16, earExposed: false },
      },
    ],
  },
  {
    id: 'men-medium-wavy',
    match: /men.*medium.*wavy/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.90],
    rows: [
      {
        label: 'Medium Wavy Hair',
        hairStyleId: 'mediumWavy',
        yRange: [0.12, 0.90],
        profileOverrides: { backLengthRatio: 0.19, bangsCoverage: 0.0, crownLiftM: 0.015, waveAmplitude: 0.52, earExposed: false },
      },
    ],
  },
  {
    id: 'short-layered',
    match: /short.*layered/i,
    cols: 4,
    contentRect: [0.06, 0.12, 0.95, 0.90],
    rows: [
      {
        label: 'Textured Pixie / Layered Crop',
        hairStyleId: 'pixie',
        yRange: [0.12, 0.90],
        profileOverrides: { backLengthRatio: 0.14, bangsCoverage: 0.25, crownLiftM: 0.014, waveAmplitude: 0.32, earExposed: true },
      },
    ],
  },
];

/** Look up a curated multi-row turnaround spec by sheet title/filename (returns null for arbitrary custom sheets). */
export function findCuratedHairSheet(sheetName?: string): CuratedHairSheetSpec | null {
  if (!sheetName) return null;
  const s = sheetName.trim();
  for (const spec of CURATED_HAIR_SHEETS) {
    if (spec.match.test(s)) return spec;
  }
  return null;
}
