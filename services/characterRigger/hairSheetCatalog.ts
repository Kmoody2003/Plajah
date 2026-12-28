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
  // ── Modular Production Groom Sheets H-01 .. H-06 (`Plajah Charcter Rigger Refernces`) — exact hash priority ──
  {
    id: 'h01-straight-sleek',
    match: /4b81e9a5|h-01.*straight/i,
    cols: 3,
    contentRect: [0.24, 0.16, 0.64, 0.96],
    rows: [
      { label: '01: Blunt Chin-Length Bob', hairStyleId: 'bob', yRange: [0.16, 0.37], profileOverrides: { backLengthRatio: 0.17, bangsCoverage: 0.0, waveAmplitude: 0.08, crownLiftM: 0.011 } },
      { label: '02: Long Layered Waist-Length', hairStyleId: 'longStraight', yRange: [0.37, 0.57], profileOverrides: { backLengthRatio: 0.39, bangsCoverage: 0.0, waveAmplitude: 0.10, crownLiftM: 0.012 } },
      { label: '03: Sleek High Ponytail', hairStyleId: 'ponytail', yRange: [0.57, 0.77], profileOverrides: { backLengthRatio: 0.34, bangsCoverage: 0.0, waveAmplitude: 0.14, crownLiftM: 0.013, earExposed: true } },
      { label: '04: Asymmetrical Short Pixie Cut', hairStyleId: 'pixie', yRange: [0.77, 0.96], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.44, partPosition: -0.45, waveAmplitude: 0.16, crownLiftM: 0.013 } },
    ],
  },
  {
    id: 'h02-wavy-layered',
    match: /d94ed17d|h-02.*wavy/i,
    cols: 3,
    contentRect: [0.26, 0.13, 0.73, 0.96],
    rows: [
      { label: '01: Loose Shoulder-Length Beach Waves', hairStyleId: 'mediumWavy', yRange: [0.13, 0.33], profileOverrides: { backLengthRatio: 0.24, bangsCoverage: 0.0, waveAmplitude: 0.56, crownLiftM: 0.014 } },
      { label: '02: Layered Collarbone Shag w/ Curtain Bangs', hairStyleId: 'wolfcut', yRange: [0.33, 0.54], profileOverrides: { backLengthRatio: 0.25, bangsCoverage: 0.58, partPosition: 0.0, waveAmplitude: 0.52, crownLiftM: 0.015 } },
      { label: '03: Long Voluminous Sculpted Waves', hairStyleId: 'longWavy', yRange: [0.54, 0.75], profileOverrides: { backLengthRatio: 0.38, bangsCoverage: 0.0, waveAmplitude: 0.66, crownLiftM: 0.016 } },
      { label: '04: Half-Up Knotted Wavy Crown', hairStyleId: 'halfUpWaves', yRange: [0.75, 0.96], profileOverrides: { backLengthRatio: 0.30, bangsCoverage: 0.08, halfUpGather: true, earExposed: true, waveAmplitude: 0.58, crownLiftM: 0.015 } },
    ],
  },
  {
    id: 'h03-curly-ringlet',
    match: /b75396f1|3d_curly_hairstyle|h-03.*curly/i,
    cols: 3,
    contentRect: [0.28, 0.14, 0.69, 0.96],
    rows: [
      { label: '01: Voluminous Shoulder-Length Ringlets', hairStyleId: 'curlyBob', yRange: [0.14, 0.34], profileOverrides: { backLengthRatio: 0.24, bangsCoverage: 0.0, waveAmplitude: 0.88, crownLiftM: 0.018 } },
      { label: '02: Curly Layered Bob w/ Soft Curly Fringe', hairStyleId: 'curlyBob', yRange: [0.34, 0.54], profileOverrides: { backLengthRatio: 0.19, bangsCoverage: 0.55, waveAmplitude: 0.84, crownLiftM: 0.017 } },
      { label: '03: Long Cascading Spiral Curls', hairStyleId: 'longCurly', yRange: [0.54, 0.75], profileOverrides: { backLengthRatio: 0.38, bangsCoverage: 0.0, waveAmplitude: 0.90, crownLiftM: 0.018 } },
      { label: '04: High Gathered Pineapple Puff', hairStyleId: 'afropuff', yRange: [0.75, 0.96], profileOverrides: { backLengthRatio: 0.14, bangsCoverage: 0.0, waveAmplitude: 0.88, crownLiftM: 0.022, earExposed: true } },
    ],
  },
  {
    id: 'h04-coily-afro',
    match: /6e3342f7|h-04.*coily/i,
    cols: 3,
    contentRect: [0.23, 0.14, 0.69, 0.95],
    rows: [
      { label: '01: Full Rounded Halo Afro (4B/4C)', hairStyleId: 'afro', yRange: [0.14, 0.34], profileOverrides: { backLengthRatio: 0.17, bangsCoverage: 0.0, waveAmplitude: 0.92, crownLiftM: 0.025 } },
      { label: '02: Tapered Short Natural TWA (4C)', hairStyleId: 'twa', yRange: [0.34, 0.54], profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, waveAmplitude: 0.88, crownLiftM: 0.017, earExposed: true } },
      { label: '03: High Twin Afro Puffs (4A/4B)', hairStyleId: 'spaceBuns', yRange: [0.54, 0.75], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, waveAmplitude: 0.88, crownLiftM: 0.020, earExposed: true } },
      { label: '04: Geometric Bantu Knots (4A-4C)', hairStyleId: 'spaceBuns', yRange: [0.75, 0.95], profileOverrides: { backLengthRatio: 0.10, bangsCoverage: 0.0, waveAmplitude: 0.80, crownLiftM: 0.014, earExposed: true } },
    ],
  },
  {
    id: 'h05-braids-locs',
    match: /442d59d8|h-05.*braid/i,
    cols: 3,
    contentRect: [0.24, 0.11, 0.71, 0.96],
    rows: [
      { label: '01: Long Box Braids (Waist-Length)', hairStyleId: 'boxbraids', yRange: [0.11, 0.32], profileOverrides: { backLengthRatio: 0.40, bangsCoverage: 0.0, waveAmplitude: 0.16, crownLiftM: 0.012 } },
      { label: '02: Straight-Back Cornrows', hairStyleId: 'cornrows', yRange: [0.32, 0.53], profileOverrides: { backLengthRatio: 0.14, bangsCoverage: 0.0, waveAmplitude: 0.14, crownLiftM: 0.009, earExposed: true } },
      { label: '03: Natural Matured Locs (Shoulder-Length)', hairStyleId: 'locsShort', yRange: [0.53, 0.74], profileOverrides: { backLengthRatio: 0.23, bangsCoverage: 0.0, waveAmplitude: 0.24, crownLiftM: 0.015 } },
      { label: '04: Boho Goddess Locs', hairStyleId: 'locsLong', yRange: [0.74, 0.96], profileOverrides: { backLengthRatio: 0.35, bangsCoverage: 0.0, waveAmplitude: 0.52, crownLiftM: 0.015 } },
    ],
  },
  {
    id: 'h06-updos-wraps',
    match: /72f4ec11|h-06.*updo/i,
    cols: 3,
    contentRect: [0.27, 0.13, 0.71, 0.95],
    rows: [
      { label: '01: Low Sleek Chignon Bun', hairStyleId: 'lowbun', yRange: [0.13, 0.33], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, waveAmplitude: 0.18, crownLiftM: 0.012, earExposed: true } },
      { label: '02: High Messy Top-Knot', hairStyleId: 'bun', yRange: [0.33, 0.54], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, waveAmplitude: 0.32, crownLiftM: 0.018, earExposed: true } },
      { label: '03: Braided Crown Halo Updo', hairStyleId: 'braidedUpdo', yRange: [0.54, 0.75], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, waveAmplitude: 0.22, crownLiftM: 0.017, earExposed: true } },
      { label: '04: Draped Modest Wrap (Sleek Under-Bun)', hairStyleId: 'lowbun', yRange: [0.75, 0.95], profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, waveAmplitude: 0.10, crownLiftM: 0.012, earExposed: true } },
    ],
  },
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
    contentRect: [0.06, 0.12, 0.94, 0.95],
    rows: [
      {
        label: 'Style 01: High Ponytail',
        hairStyleId: 'highPonyWaves',
        yRange: [0.12, 0.49],
        profileOverrides: { backLengthRatio: 0.34, bangsCoverage: 0.0, crownLiftM: 0.014, waveAmplitude: 0.52, earExposed: true },
      },
      {
        label: 'Style 02: High Bun',
        hairStyleId: 'bun',
        yRange: [0.53, 0.95],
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
  {
    id: 'hairstyle-asset-views-5655305e',
    match: /5655305e|hairstyle.*asset.*sheet.*views/i,
    cols: 5,
    contentRect: [0.04, 0.05, 0.96, 0.97],
    rows: [
      {
        label: 'Hairstyle A: Undercut & Textured Top',
        hairStyleId: 'undercut',
        yRange: [0.05, 0.49],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.26, earExposed: true },
      },
      {
        label: 'Hairstyle B: Deep Side-Part & Fade',
        hairStyleId: 'sideSweep',
        yRange: [0.53, 0.97],
        profileOverrides: { backLengthRatio: 0.18, bangsCoverage: 0.46, partPosition: -0.52, crownLiftM: 0.015, waveAmplitude: 0.24, earExposed: true },
      },
    ],
  },
  {
    id: 'hair-asset-multi-angle-1fcc46f9',
    match: /1fcc46f9|hair.*asset.*multi.*angle/i,
    cols: 3,
    contentRect: [0.02, 0.06, 0.98, 0.94],
    rows: [
      {
        label: 'Front / 3/4: Loose Natural Ringlets',
        hairStyleId: 'curlyBob',
        yRange: [0.06, 0.50],
        profileOverrides: { backLengthRatio: 0.24, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.86, earExposed: false },
      },
      {
        label: 'Side / Back: Loose Natural Ringlets',
        hairStyleId: 'curlyBob',
        yRange: [0.50, 0.94],
        profileOverrides: { backLengthRatio: 0.24, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.86, earExposed: false },
      },
    ],
  },
  {
    id: 'mens-modern-3a8077c6',
    match: /3a8077c6|men'?s.*modern.*hairstyles/i,
    cols: 4,
    contentRect: [0.04, 0.04, 0.96, 0.97],
    rows: [
      {
        label: '01: Modern High Fade Crop',
        hairStyleId: 'textured',
        yRange: [0.04, 0.49],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, crownLiftM: 0.016, waveAmplitude: 0.22, earExposed: true },
      },
      {
        label: '02: Modern Sculpted Pompadour',
        hairStyleId: 'pompadour',
        yRange: [0.53, 0.97],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.021, waveAmplitude: 0.18, earExposed: true },
      },
    ],
  },
  {
    id: 'men-hairstyles-9b4b9ba2',
    match: /9b4b9ba2|men.*hairstyles.*game.*asset.*sheet/i,
    cols: 4,
    contentRect: [0.05, 0.10, 0.95, 0.96],
    rows: [
      {
        label: 'Style 01: Short Textured Crop',
        hairStyleId: 'textured',
        yRange: [0.10, 0.49],
        profileOverrides: { backLengthRatio: 0.11, bangsCoverage: 0.0, crownLiftM: 0.015, waveAmplitude: 0.20, earExposed: true },
      },
      {
        label: 'Style 02: Textured Quiff Fade',
        hairStyleId: 'quiff',
        yRange: [0.55, 0.96],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.020, waveAmplitude: 0.22, earExposed: true },
      },
    ],
  },
  {
    id: 'men-hair-style-7ba913bb',
    match: /7ba913bb|men.*hair.*style.*asset.*sheet/i,
    cols: 5,
    contentRect: [0.03, 0.06, 0.97, 0.96],
    rows: [
      {
        label: 'Style 01: Slick Undercut',
        hairStyleId: 'undercut',
        yRange: [0.06, 0.49],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.018, waveAmplitude: 0.18, earExposed: true },
      },
      {
        label: 'Style 02: Disconnected Quiff Fade',
        hairStyleId: 'quiff',
        yRange: [0.54, 0.96],
        profileOverrides: { backLengthRatio: 0.12, bangsCoverage: 0.0, crownLiftM: 0.019, waveAmplitude: 0.24, earExposed: true },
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
