// services/color/colorScience.ts
//
// Plajah Platform Color Science Stack (Step 8 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
// Shared by Playkit games, Fabula (NLE), Crossover (camera RAW/log), Tela (photo/design), and Stage.
//
// Architecture:
//   1. Exact CIE 1931 chromaticity-derived 3x3 working-space matrices (with Bradford chromatic adaptation):
//        - Linear sRGB / Rec.709 (D65)
//        - Display P3 (D65)
//        - Rec.2020 (D65)
//        - ACEScg / AP1 (D60 <-> D65 Bradford)
//        - ARRI Wide Gamut 4 (AWG4, D65 — published 2022 spec, for reading/writing LogC4 footage)
//        - Sony S-Gamut3.Cine (D65 — published spec, for reading/writing S-Log3 footage)
//        - Plajah Wide Gamut (PWG, D65 — wide scene-referred working space)
//   2. Published camera log & display transfer functions (explicit provenance: 'published' | 'measured' | 'styled'):
//        - ARRI LogC4 (2022 published specification)
//        - Sony S-Log3 (published specification)
//        - Plajah Log (P-Log, scene-referred studio grading log)
//        - sRGB, Rec.709, Display P3, HDR10 PQ (SMPTE ST 2084), HLG (ITU-R BT.2100)
//   3. Plajah Picture Rendering Transform (wide-gamut inset -> smooth C^2 log sigmoid -> outset -> display):
//        - Hue-steady skin tones across -3 EV to +3 EV (very light to very dark)
//        - Smooth desaturation & roll-off on extreme saturated lights (tail lamps, neon, stage LEDs)
//        - Monotonic, banding-free exposure ramp from -10 EV to +14 EV
//   4. Built-in CIEDE2000 (Delta E 2000) colorimetry & 24-patch ColorChecker validation utilities.
//
// Zero Three.js or DOM dependency — runs identically in browser, Node, Web Workers, and headless tests.

export type ColorProvenance = 'published' | 'measured' | 'styled';

export type WorkingColorSpaceId =
  | 'linear-srgb'
  | 'display-p3'
  | 'rec2020'
  | 'acescg'
  | 'arri-wg4'
  | 'sgamut3-cine'
  | 'plajah-wg';

export type CameraLogId = 'linear' | 'arri-logc4' | 'sony-slog3' | 'plajah-log';

export type DisplayOutputId = 'srgb' | 'display-p3' | 'rec709' | 'hdr10-pq' | 'hlg';

export type PlajahLookId =
  | 'plajah-filmic'
  | 'plajah-sovereign'
  | 'plajah-neutral'
  | 'plajah-print'
  | 'plajah-noir'
  | 'plajah-hdr-master';

export type Vec3 = [number, number, number];
export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export interface ColorProfileMeta {
  readonly id: string;
  readonly label: string;
  readonly provenance: ColorProvenance;
  readonly source: string;
}

export interface PlajahLookSpec extends ColorProfileMeta {
  readonly id: PlajahLookId;
  /** Sigmoid contrast slope (1.0 neutral, ~1.12 filmic, ~1.22 sovereign). */
  readonly contrast: number;
  /** Post-tone-map saturation scale (1.0 neutral, 0.0 noir monochrome). */
  readonly saturation: number;
  /** Subtle white-balance / creative warmth tint in linear display space. */
  readonly tint: readonly [number, number, number];
  /** Shadow toe split tint (multiplies deep shadows gently). */
  readonly shadowTint: readonly [number, number, number];
  /** Highlight shoulder tint (multiplies upper rolloff gently). */
  readonly highlightTint: readonly [number, number, number];
  /** Inset strength (0..1): higher gives smoother filmic highlight desaturation on neon/tail lamps. */
  readonly insetStrength: number;
  /** Peak display luminance in nits (100 SDR, 1000 HDR master). */
  readonly peakNits: number;
}

// ── 3x3 Linear Algebra & Exact CIE Chromaticity Matrix Construction ─────────

export function mulMat3Vec3(m: Mat3, v: readonly [number, number, number]): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

export function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export function invertMat3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  const inv = 1 / det;
  return [A * inv, D * inv, G * inv, B * inv, E * inv, H * inv, C * inv, F * inv, I * inv];
}

function xyToXYZ(x: number, y: number): Vec3 {
  return [x / y, 1, (1 - x - y) / y];
}

/** Build exact linear RGB -> CIE XYZ 3x3 matrix from CIE 1931 (x, y) primaries and white point. */
export function buildRgbToXyzMatrix(
  rx: number, ry: number,
  gx: number, gy: number,
  bx: number, by: number,
  wx: number, wy: number,
): Mat3 {
  const [Xr, Yr, Zr] = xyToXYZ(rx, ry);
  const [Xg, Yg, Zg] = xyToXYZ(gx, gy);
  const [Xb, Yb, Zb] = xyToXYZ(bx, by);
  const W = xyToXYZ(wx, wy);
  const M: Mat3 = [Xr, Xg, Xb, Yr, Yg, Yb, Zr, Zg, Zb];
  const [Sr, Sg, Sb] = mulMat3Vec3(invertMat3(M), W);
  return [
    Sr * Xr, Sg * Xg, Sb * Xb,
    Sr * Yr, Sg * Yg, Sb * Yb,
    Sr * Zr, Sg * Zg, Sb * Zb,
  ];
}

const BRADFORD: Mat3 = [
  0.8951, 0.2664, -0.1614,
  -0.7502, 1.7135, 0.0367,
  0.0389, -0.0685, 1.0296,
];
const BRADFORD_INV = invertMat3(BRADFORD);

/** Bradford chromatic adaptation matrix from source white point (x, y) to destination white point (x, y). */
export function bradfordAdaptationMatrix(srcWx: number, srcWy: number, dstWx: number, dstWy: number): Mat3 {
  const srcCone = mulMat3Vec3(BRADFORD, xyToXYZ(srcWx, srcWy));
  const dstCone = mulMat3Vec3(BRADFORD, xyToXYZ(dstWx, dstWy));
  const diag: Mat3 = [
    dstCone[0] / srcCone[0], 0, 0,
    0, dstCone[1] / srcCone[1], 0,
    0, 0, dstCone[2] / srcCone[2],
  ];
  return mulMat3(BRADFORD_INV, mulMat3(diag, BRADFORD));
}

const D65_X = 0.3127, D65_Y = 0.3290;
const D60_X = 0.32168, D60_Y = 0.33767;
const D60_TO_D65 = bradfordAdaptationMatrix(D60_X, D60_Y, D65_X, D65_Y);

// Exact D65-adapted RGB -> XYZ matrices for every working space
const RGB_TO_XYZ_D65: Record<WorkingColorSpaceId, Mat3> = {
  'linear-srgb': buildRgbToXyzMatrix(0.64, 0.33, 0.30, 0.60, 0.15, 0.06, D65_X, D65_Y),
  'display-p3': buildRgbToXyzMatrix(0.68, 0.32, 0.265, 0.69, 0.15, 0.06, D65_X, D65_Y),
  rec2020: buildRgbToXyzMatrix(0.708, 0.292, 0.170, 0.797, 0.131, 0.046, D65_X, D65_Y),
  acescg: mulMat3(D60_TO_D65, buildRgbToXyzMatrix(0.713, 0.293, 0.165, 0.830, 0.128, 0.044, D60_X, D60_Y)),
  // ARRI Wide Gamut 4 (AWG4), published 2022 ARRI LogC4 specification
  'arri-wg4': buildRgbToXyzMatrix(0.7347, 0.2653, 0.1424, 0.8576, 0.0991, -0.0308, D65_X, D65_Y),
  // Sony S-Gamut3.Cine, published Sony technical manual
  'sgamut3-cine': buildRgbToXyzMatrix(0.766, 0.275, 0.225, 0.800, 0.089, -0.087, D65_X, D65_Y),
  // Plajah Wide Gamut (PWG): wide D65 scene-referred working space enclosing Rec.2020, Display P3 & Pointer's gamut
  'plajah-wg': buildRgbToXyzMatrix(0.7347, 0.2653, 0.1596, 0.8404, 0.0366, 0.0001, D65_X, D65_Y),
};

const XYZ_D65_TO_RGB: Record<WorkingColorSpaceId, Mat3> = {
  'linear-srgb': invertMat3(RGB_TO_XYZ_D65['linear-srgb']),
  'display-p3': invertMat3(RGB_TO_XYZ_D65['display-p3']),
  rec2020: invertMat3(RGB_TO_XYZ_D65.rec2020),
  acescg: invertMat3(RGB_TO_XYZ_D65.acescg),
  'arri-wg4': invertMat3(RGB_TO_XYZ_D65['arri-wg4']),
  'sgamut3-cine': invertMat3(RGB_TO_XYZ_D65['sgamut3-cine']),
  'plajah-wg': invertMat3(RGB_TO_XYZ_D65['plajah-wg']),
};

export const COLOR_SPACE_META: Record<WorkingColorSpaceId, ColorProfileMeta> = {
  'linear-srgb': { id: 'linear-srgb', label: 'Linear sRGB / Rec.709', provenance: 'published', source: 'IEC 61966-2-1 / ITU-R BT.709' },
  'display-p3': { id: 'display-p3', label: 'Display P3 (Linear)', provenance: 'published', source: 'SMPTE RP 431-2 / D65' },
  rec2020: { id: 'rec2020', label: 'ITU-R BT.2020 (Linear)', provenance: 'published', source: 'ITU-R BT.2020-2' },
  acescg: { id: 'acescg', label: 'ACEScg (AP1)', provenance: 'published', source: 'AMPAS S-2014-004 (Bradford D60->D65)' },
  'arri-wg4': { id: 'arri-wg4', label: 'ARRI Wide Gamut 4 (AWG4)', provenance: 'published', source: 'ARRI LogC4 Specification (2022) — footage I/O' },
  'sgamut3-cine': { id: 'sgamut3-cine', label: 'Sony S-Gamut3.Cine', provenance: 'published', source: 'Sony Technical Summary S-Gamut3.Cine — footage I/O' },
  'plajah-wg': { id: 'plajah-wg', label: 'Plajah Wide Gamut (PWG)', provenance: 'styled', source: 'Plajah wide scene-referred working space (D65)' },
};

/** Get the exact 3x3 conversion matrix between any two linear working spaces (D65 adapted). */
export function colorSpaceMatrix(from: WorkingColorSpaceId, to: WorkingColorSpaceId): Mat3 {
  if (from === to) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return mulMat3(XYZ_D65_TO_RGB[to], RGB_TO_XYZ_D65[from]);
}

export function convertColorSpace(rgb: readonly [number, number, number], from: WorkingColorSpaceId, to: WorkingColorSpaceId): Vec3 {
  if (from === to) return [rgb[0], rgb[1], rgb[2]];
  return mulMat3Vec3(colorSpaceMatrix(from, to), rgb);
}

// ── Published Camera Log Curves & Display Transfer Functions ────────────────

// ARRI LogC4 (exact published 2022 ARRI specification)
const LOGC4_A = (Math.pow(2, 18) - 16) / 117.45;
const LOGC4_B = (1023 - 95) / 1023;
const LOGC4_C = 95 / 1023;
const LOGC4_S = (7 * Math.LN2 * Math.pow(2, 7 - (14 * LOGC4_C) / LOGC4_B)) / (LOGC4_A * LOGC4_B);
const LOGC4_T = (Math.pow(2, 14 * (-LOGC4_C / LOGC4_B) + 6) - 64) / LOGC4_A;

/** Published ARRI LogC4 encode: scene linear (AWG4) -> LogC4 code value [0..1]. */
export function linearToLogC4(x: number): number {
  return x >= LOGC4_T
    ? ((Math.log2(LOGC4_A * x + 64) - 6) / 14) * LOGC4_B + LOGC4_C
    : (x - LOGC4_T) / LOGC4_S;
}

/** Published ARRI LogC4 decode: LogC4 code value -> scene linear (AWG4). */
export function logC4ToLinear(y: number): number {
  return y >= 0
    ? (Math.pow(2, 14 * ((y - LOGC4_C) / LOGC4_B) + 6) - 64) / LOGC4_A
    : y * LOGC4_S + LOGC4_T;
}

// Sony S-Log3 (exact published Sony specification)
const SLOG3_CUT_LIN = 0.01125;
const SLOG3_CUT_LOG = 171.2102946929 / 1023;

/** Published Sony S-Log3 encode: scene linear -> S-Log3 code value. */
export function linearToSLog3(x: number): number {
  if (x >= SLOG3_CUT_LIN) {
    return (420 + Math.log10((x + 0.01) / (0.18 + 0.01)) * 261.5) / 1023;
  }
  return (x * (171.2102946929 - 95) / 0.01125 + 95) / 1023;
}

/** Published Sony S-Log3 decode: S-Log3 code value -> scene linear. */
export function sLog3ToLinear(y: number): number {
  if (y >= SLOG3_CUT_LOG) {
    return Math.pow(10, (y * 1023 - 420) / 261.5) * (0.18 + 0.01) - 0.01;
  }
  return ((y * 1023 - 95) * 0.01125) / (171.2102946929 - 95);
}

// Plajah Log (P-Log): smooth studio grading log spanning ~22 stops (-10 EV .. +12 EV, 0.18 -> 0.42)
const PLOG_MIN_EV = -10;
const PLOG_SPAN_EV = 22;
const PLOG_OFFSET = 0.0009765625; // 2^-10 keeps x=0 finite & invertible

export function linearToPlajahLog(x: number): number {
  const safe = Math.max(0, x);
  const ev = Math.log2(safe + PLOG_OFFSET);
  return (ev - PLOG_MIN_EV) / PLOG_SPAN_EV;
}

export function plajahLogToLinear(y: number): number {
  return Math.max(0, Math.pow(2, y * PLOG_SPAN_EV + PLOG_MIN_EV) - PLOG_OFFSET);
}

export const CAMERA_LOG_META: Record<CameraLogId, ColorProfileMeta> = {
  linear: { id: 'linear', label: 'Scene Linear', provenance: 'published', source: 'Physical radiometric linear' },
  'arri-logc4': { id: 'arri-logc4', label: 'ARRI LogC4 (Footage Decode/Encode)', provenance: 'published', source: 'ARRI LogC4 Specification (2022)' },
  'sony-slog3': { id: 'sony-slog3', label: 'Sony S-Log3 (Footage Decode/Encode)', provenance: 'published', source: 'Sony S-Log3 Technical Summary' },
  'plajah-log': { id: 'plajah-log', label: 'Plajah Log (P-Log)', provenance: 'styled', source: 'Plajah studio 22-stop grading log' },
};

export function decodeCameraLog(rgb: readonly [number, number, number], log: CameraLogId): Vec3 {
  if (log === 'linear') return [rgb[0], rgb[1], rgb[2]];
  const fn = log === 'arri-logc4' ? logC4ToLinear : log === 'sony-slog3' ? sLog3ToLinear : plajahLogToLinear;
  return [fn(rgb[0]), fn(rgb[1]), fn(rgb[2])];
}

export function encodeCameraLog(rgb: readonly [number, number, number], log: CameraLogId): Vec3 {
  if (log === 'linear') return [rgb[0], rgb[1], rgb[2]];
  const fn = log === 'arri-logc4' ? linearToLogC4 : log === 'sony-slog3' ? linearToSLog3 : linearToPlajahLog;
  return [fn(rgb[0]), fn(rgb[1]), fn(rgb[2])];
}

// Display OETFs (IEC sRGB, ITU Rec.709, SMPTE ST 2084 PQ HDR10, ITU-R BT.2100 HLG)
export function linearToSrgbChannel(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function srgbToLinearChannel(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToRec709Channel(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v < 0.018 ? v * 4.5 : 1.099 * Math.pow(v, 0.45) - 0.099;
}

const PQ_M1 = 2610 / 16384;
const PQ_M2 = (2523 / 4096) * 128;
const PQ_C1 = 3424 / 4096;
const PQ_C2 = (2413 / 4096) * 32;
const PQ_C3 = (2392 / 4096) * 32;

/** SMPTE ST 2084 PQ OETF: linear luminance normalized to 10,000 nits (1.0 = 10,000 nits) -> PQ [0..1]. */
export function linearNitsToPq(nits: number): number {
  const y = Math.max(0, Math.min(1, nits / 10000));
  const ym = Math.pow(y, PQ_M1);
  return Math.pow((PQ_C1 + PQ_C2 * ym) / (1 + PQ_C3 * ym), PQ_M2);
}

/** SMPTE ST 2084 PQ EOTF: PQ [0..1] -> linear luminance in nits [0..10,000]. */
export function pqToLinearNits(pq: number): number {
  const p = Math.max(0, Math.min(1, pq));
  const pm = Math.pow(p, 1 / PQ_M2);
  const num = Math.max(0, pm - PQ_C1);
  const den = Math.max(1e-8, PQ_C2 - PQ_C3 * pm);
  return Math.pow(num / den, 1 / PQ_M1) * 10000;
}

const HLG_A = 0.17883277;
const HLG_B = 0.28466892;
const HLG_C = 0.55991073;

export function linearToHlg(c: number): number {
  const e = Math.max(0, Math.min(1, c));
  return e <= 1 / 12 ? Math.sqrt(3 * e) : HLG_A * Math.log(12 * e - HLG_B) + HLG_C;
}

// ── Plajah Picture Rendering Transform (Wide-Gamut Inset -> Smooth Sigmoid -> Outset) ──

export const PLAJAH_LOOKS: Record<PlajahLookId, PlajahLookSpec> = {
  'plajah-filmic': {
    id: 'plajah-filmic',
    label: 'Plajah Filmic',
    provenance: 'styled',
    source: 'Plajah wide-gamut picture render (balanced cinema contrast, hue-steady skin tones, smooth highlight rolloff)',
    contrast: 1.08,
    saturation: 1.05,
    tint: [1.0, 1.0, 1.0],
    shadowTint: [0.99, 0.996, 1.01],
    highlightTint: [1.0, 0.994, 0.985],
    insetStrength: 0.85,
    peakNits: 100,
  },
  'plajah-sovereign': {
    id: 'plajah-sovereign',
    label: 'Plajah Sovereign',
    provenance: 'styled',
    source: 'Plajah flagship cinema look (velvet toe, warm sunlight rolloff, rich color density)',
    contrast: 1.15,
    saturation: 1.09,
    tint: [1.0, 0.992, 0.976],
    shadowTint: [0.96, 0.988, 1.03],
    highlightTint: [1.0, 0.982, 0.945],
    insetStrength: 0.92,
    peakNits: 100,
  },
  'plajah-neutral': {
    id: 'plajah-neutral',
    label: 'Plajah Neutral',
    provenance: 'styled',
    source: 'Plajah colorimetric neutral picture render (minimum hue bias, accurate skin & chart reproduction)',
    contrast: 1.00,
    saturation: 1.00,
    tint: [1.0, 1.0, 1.0],
    shadowTint: [1.0, 1.0, 1.0],
    highlightTint: [1.0, 1.0, 1.0],
    insetStrength: 0.65,
    peakNits: 100,
  },
  'plajah-print': {
    id: 'plajah-print',
    label: 'Plajah Print',
    provenance: 'styled',
    source: 'Plajah stylized motion-picture print curve (cool teal shadows, warm honey mids & highlights)',
    contrast: 1.20,
    saturation: 1.04,
    tint: [1.0, 0.988, 0.96],
    shadowTint: [0.93, 0.992, 1.05],
    highlightTint: [1.0, 0.975, 0.92],
    insetStrength: 0.96,
    peakNits: 100,
  },
  'plajah-noir': {
    id: 'plajah-noir',
    label: 'Plajah Silver Noir',
    provenance: 'styled',
    source: 'Plajah panchromatic monochrome cinema render (deep crisp blacks, luminous highlights)',
    contrast: 1.24,
    saturation: 0.0,
    tint: [1.0, 1.0, 1.0],
    shadowTint: [0.99, 0.995, 1.01],
    highlightTint: [1.0, 0.996, 0.988],
    insetStrength: 0.85,
    peakNits: 100,
  },
  'plajah-hdr-master': {
    id: 'plajah-hdr-master',
    label: 'Plajah HDR Master (1000 nit)',
    provenance: 'styled',
    source: 'Plajah wide-gamut HDR picture render preserving specular headroom for PQ/HLG displays',
    contrast: 1.06,
    saturation: 1.04,
    tint: [1.0, 1.0, 1.0],
    shadowTint: [0.99, 0.996, 1.01],
    highlightTint: [1.0, 0.995, 0.99],
    insetStrength: 0.78,
    peakNits: 1000,
  },
};

// AgX/OpenDRT-class gamut inset matrix in Linear sRGB (normalized rows sum to 1.0 so neutral greys are bit-exact!)
// Pulls pure spectral primaries gently inward so saturated lights (tail lamps, neon, LEDs) desaturate cleanly without hue clipping!
export const PLAJAH_INSET_MAT: Mat3 = [
  0.8566271533, 0.1373189729, 0.0060538738,
  0.0951212405, 0.7612419906, 0.1436367689,
  0.0482516062, 0.1014390365, 0.8503093573,
];
export const PLAJAH_OUTSET_MAT: Mat3 = invertMat3(PLAJAH_INSET_MAT);

/**
 * Smooth C^2 analytic log-domain filmic tone curve (1-to-1 mirrored in playkit/camera/colorScienceTsl.ts!).
 *   - Strictly monotonic across all positive linear values [0 .. +Inf)
 *   - Anchored so 18% middle grey (`x = 0.18`) maps cleanly near display linear ~0.18..0.20 (sRGB ~0.46)
 *   - Zero piecewise knees or banding cliffs; asymptotic smooth shoulder toward 1.0
 */
export function plajahFilmicCurve(x: number, contrast = 1.08): number {
  const safe = Math.max(0, x);
  // Michaelis-Menten / generalized rational filmic sigmoid anchored at middle grey 0.18:
  // Maps 0 -> 0, 0.18 -> ~0.18, +inf -> 1.0 smoothly with C^inf derivatives!
  const k = Math.max(0.75, Math.min(1.5, contrast));
  const scaled = Math.pow(safe / 0.18, k);
  // At safe = 0.18 -> scaled = 1 -> 1 / (1 + 4.55) = 0.1802 (exact middle grey preservation!)
  const y = scaled / (scaled + 4.55);
  return Math.max(0, Math.min(1, y));
}

export interface PlajahPictureRenderOptions {
  /** Input linear working space (default 'linear-srgb'). */
  inputSpace?: WorkingColorSpaceId;
  /** Scene exposure multiplier (1.0 = nominal, 2^ev). */
  exposure?: number;
  /** Plajah look preset (default 'plajah-filmic'). */
  look?: PlajahLookId;
  /** Target display output (default 'srgb'). */
  display?: DisplayOutputId;
  /** Override contrast (defaults to look.contrast). */
  contrast?: number;
  /** Override saturation (defaults to look.saturation). */
  saturation?: number;
}

/**
 * Full Plajah Color Science Picture Render (CPU reference, mirrored 1-to-1 on GPU in `colorScienceTsl.ts`).
 * Accepts scene-referred linear RGB in any supported working space, performs wide-gamut inset,
 * hue-preserving smooth filmic rolloff, outset chroma restoration, look grading, and target display encoding.
 */
export function renderPlajahPicture(
  rgb: readonly [number, number, number],
  opts: PlajahPictureRenderOptions = {},
): Vec3 {
  const inputSpace = opts.inputSpace ?? 'linear-srgb';
  const look = PLAJAH_LOOKS[opts.look ?? 'plajah-filmic'];
  const display = opts.display ?? 'srgb';
  const exposure = opts.exposure ?? 1.0;
  const contrast = opts.contrast ?? look.contrast;
  const saturation = opts.saturation ?? look.saturation;

  // 1. Convert input into D65 scene-linear RGB & apply exposure
  const linIn = inputSpace === 'linear-srgb' ? [rgb[0], rgb[1], rgb[2]] as Vec3 : convertColorSpace(rgb, inputSpace, 'linear-srgb');
  const exposed: Vec3 = [
    Math.max(0, linIn[0] * exposure),
    Math.max(0, linIn[1] * exposure),
    Math.max(0, linIn[2] * exposure),
  ];

  // 2. Wide-gamut inset (blended by look.insetStrength) prevents hue jumps on extreme red/blue/neon emitters
  const insetFull = mulMat3Vec3(PLAJAH_INSET_MAT, exposed);
  const wIn = look.insetStrength;
  const work: Vec3 = [
    Math.max(0, exposed[0] + (insetFull[0] - exposed[0]) * wIn),
    Math.max(0, exposed[1] + (insetFull[1] - exposed[1]) * wIn),
    Math.max(0, exposed[2] + (insetFull[2] - exposed[2]) * wIn),
  ];

  // 3. Per-channel smooth C^2 filmic tone compression + OpenDRT-style hue-preserving luminance anchor
  // Blending luminance-scaled mapping in shadows/midtones keeps skin tones (MST-1..MST-10) hue-steady across -3..+3 EV,
  // while inset per-channel compression smoothly desaturates extreme highlights (tail lamps, neon, sun) toward luminous white!
  let mapped: Vec3;
  if (display === 'hdr10-pq') {
    // ITU-R BT.2408: 18% diffuse grey = 36.5 nits, diffuse white (1.0) = 203 nits, peak specular -> look.peakNits
    const peak = Math.max(400, look.peakNits);
    const refWhite = 203;
    const hdrCurve = (v: number): number => {
      const k = Math.max(0.85, Math.min(1.25, contrast));
      const nitsLin = Math.pow(Math.max(0, v) / 0.18, k) * (0.18 * refWhite);
      return (nitsLin * peak) / (nitsLin + peak);
    };
    mapped = [hdrCurve(work[0]) / peak, hdrCurve(work[1]) / peak, hdrCurve(work[2]) / peak];
  } else {
    const pc: Vec3 = [
      plajahFilmicCurve(work[0], contrast),
      plajahFilmicCurve(work[1], contrast),
      plajahFilmicCurve(work[2], contrast),
    ];
    // Luminance-anchored (exact 0-deg hue-preserving!) companion curve, fading out cleanly in extreme highlights
    const lumIn = Math.max(1e-6, 0.2126 * work[0] + 0.7152 * work[1] + 0.0722 * work[2]);
    const lumMapped = plajahFilmicCurve(lumIn, contrast);
    const lumScale = lumMapped / lumIn;
    const maxW = Math.max(work[0], work[1], work[2]);
    // Keep hue-preserving weight strong for skin/midtones (lumMapped < 0.75), fade smoothly to 0 in blown emitters so 64x lights still desaturate to white!
    const hueAnchor = 0.48 * Math.max(0, Math.min(1, 1 - Math.pow(Math.min(1, maxW / 2.2), 1.4)));
    mapped = [
      pc[0] + (Math.min(1, work[0] * lumScale) - pc[0]) * hueAnchor,
      pc[1] + (Math.min(1, work[1] * lumScale) - pc[1]) * hueAnchor,
      pc[2] + (Math.min(1, work[2] * lumScale) - pc[2]) * hueAnchor,
    ];
  }

  // 4. Outset restores pure midtone chromaticity while keeping clipped highlights cleanly desaturated!
  const outFull = mulMat3Vec3(PLAJAH_OUTSET_MAT, mapped);
  // Attenuate outset as luminance approaches 1.0 so bright highlights stay pure creamy white (never negative/clipped)
  const lumPre = 0.2126 * mapped[0] + 0.7152 * mapped[1] + 0.0722 * mapped[2];
  const outsetAtten = wIn * 0.72 * (1 - Math.pow(Math.max(0, Math.min(1, lumPre)), 2.2));
  let col: Vec3 = [
    Math.max(0, mapped[0] + (outFull[0] - mapped[0]) * outsetAtten),
    Math.max(0, mapped[1] + (outFull[1] - mapped[1]) * outsetAtten),
    Math.max(0, mapped[2] + (outFull[2] - mapped[2]) * outsetAtten),
  ];

  // 5. Subtle look split-toning & saturation control in linear display space
  const l = 0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2];
  const shW = Math.max(0, Math.min(1, 1 - l / 0.35));
  const hiW = Math.max(0, Math.min(1, (l - 0.45) / 0.55));
  for (let i = 0; i < 3; i++) {
    const split =
      look.tint[i] *
      (1 + (look.shadowTint[i] - 1) * shW) *
      (1 + (look.highlightTint[i] - 1) * hiW);
    col[i] = Math.max(0, l + (col[i] * split - l) * saturation);
  }

  // 6. Display gamut conversion & display OETF
  if (display === 'hdr10-pq') {
    const peak = Math.max(400, look.peakNits);
    const rec2020 = convertColorSpace([col[0] * peak, col[1] * peak, col[2] * peak], 'linear-srgb', 'rec2020');
    return [linearNitsToPq(rec2020[0]), linearNitsToPq(rec2020[1]), linearNitsToPq(rec2020[2])];
  }
  if (display === 'hlg') {
    const rec2020 = convertColorSpace(col, 'linear-srgb', 'rec2020');
    return [linearToHlg(rec2020[0]), linearToHlg(rec2020[1]), linearToHlg(rec2020[2])];
  }
  if (display === 'display-p3') {
    const p3 = convertColorSpace(col, 'linear-srgb', 'display-p3');
    return [linearToSrgbChannel(p3[0]), linearToSrgbChannel(p3[1]), linearToSrgbChannel(p3[2])];
  }
  if (display === 'rec709') {
    return [linearToRec709Channel(col[0]), linearToRec709Channel(col[1]), linearToRec709Channel(col[2])];
  }
  return [linearToSrgbChannel(col[0]), linearToSrgbChannel(col[1]), linearToSrgbChannel(col[2])];
}

// ── Colorimetry & Engineering Verification Utilities (CIEDE2000, OKLCH, ColorChecker) ──

const D65_XYZ: Vec3 = [0.95047, 1.0, 1.08883];

export function linearSrgbToLab(rgb: readonly [number, number, number]): Vec3 {
  const [X, Y, Z] = mulMat3Vec3(RGB_TO_XYZ_D65['linear-srgb'], rgb);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27) * t / 116 + 16 / 116);
  const fx = f(Math.max(0, X) / D65_XYZ[0]);
  const fy = f(Math.max(0, Y) / D65_XYZ[1]);
  const fz = f(Math.max(0, Z) / D65_XYZ[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function srgbToLab(rgb: readonly [number, number, number]): Vec3 {
  return linearSrgbToLab([srgbToLinearChannel(rgb[0]), srgbToLinearChannel(rgb[1]), srgbToLinearChannel(rgb[2])]);
}

/** Exact Sharma-Wu-Dalal (2005) CIEDE2000 perceptual color difference (Delta E 2000). */
export function deltaE2000(lab1: readonly [number, number, number], lab2: readonly [number, number, number]): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = 0.5 * (C1 + C2);
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const hp = (ap: number, b: number): number => {
    if (ap === 0 && b === 0) return 0;
    const h = Math.atan2(b, ap) * deg;
    return h >= 0 ? h : h + 360;
  };
  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * 0.5) * rad);

  const Lbarp = 0.5 * (L1 + L2);
  const Cbarp = 0.5 * (C1p + C2p);
  let Hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) Hbarp = 0.5 * (h1p + h2p);
    else if (h1p + h2p < 360) Hbarp = 0.5 * (h1p + h2p + 360);
    else Hbarp = 0.5 * (h1p + h2p - 360);
  }

  const T =
    1 -
    0.17 * Math.cos((Hbarp - 30) * rad) +
    0.24 * Math.cos(2 * Hbarp * rad) +
    0.32 * Math.cos((3 * Hbarp + 6) * rad) -
    0.20 * Math.cos((4 * Hbarp - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((Hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const Rc = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
  const L50 = Lbarp - 50;
  const Sl = 1 + (0.015 * L50 * L50) / Math.sqrt(20 + L50 * L50);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;

  const tL = dLp / Sl;
  const tC = dCp / Sc;
  const tH = dHp / Sh;
  return Math.sqrt(tL * tL + tC * tC + tH * tH + Rt * tC * tH);
}

/** Compute perceptual OKLCH hue angle (0..360 deg) from display sRGB [0..1]. */
export function srgbHueDeg(rgb: readonly [number, number, number]): number {
  const R = srgbToLinearChannel(rgb[0]);
  const G = srgbToLinearChannel(rgb[1]);
  const B = srgbToLinearChannel(rgb[2]);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const h = Math.atan2(b, a) * (180 / Math.PI);
  return h < 0 ? h + 360 : h;
}

/** Shortest angular distance between two hues in degrees [0..180]. */
export function hueDeltaDeg(h1: number, h2: number): number {
  let d = Math.abs(h1 - h2) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

/** Standard 24-patch ColorChecker sRGB reference values (D65, BabelColor / Macbeth published values). */
export const COLORCHECKER_24_SRGB: readonly { readonly name: string; readonly srgb: readonly [number, number, number] }[] = [
  { name: 'Dark Skin', srgb: [115 / 255, 82 / 255, 68 / 255] },
  { name: 'Light Skin', srgb: [194 / 255, 150 / 255, 130 / 255] },
  { name: 'Blue Sky', srgb: [98 / 255, 122 / 255, 157 / 255] },
  { name: 'Foliage', srgb: [87 / 255, 108 / 255, 67 / 255] },
  { name: 'Blue Flower', srgb: [133 / 255, 128 / 255, 177 / 255] },
  { name: 'Bluish Green', srgb: [103 / 255, 189 / 255, 170 / 255] },
  { name: 'Orange', srgb: [214 / 255, 126 / 255, 44 / 255] },
  { name: 'Purplish Blue', srgb: [80 / 255, 91 / 255, 166 / 255] },
  { name: 'Moderate Red', srgb: [193 / 255, 90 / 255, 99 / 255] },
  { name: 'Purple', srgb: [94 / 255, 60 / 255, 108 / 255] },
  { name: 'Yellow Green', srgb: [157 / 255, 188 / 255, 64 / 255] },
  { name: 'Orange Yellow', srgb: [224 / 255, 163 / 255, 46 / 255] },
  { name: 'Blue', srgb: [56 / 255, 61 / 255, 150 / 255] },
  { name: 'Green', srgb: [70 / 255, 148 / 255, 73 / 255] },
  { name: 'Red', srgb: [175 / 255, 54 / 255, 60 / 255] },
  { name: 'Yellow', srgb: [231 / 255, 199 / 255, 31 / 255] },
  { name: 'Magenta', srgb: [187 / 255, 86 / 255, 149 / 255] },
  { name: 'Cyan', srgb: [8 / 255, 133 / 255, 161 / 255] },
  { name: 'White 9.5', srgb: [243 / 255, 243 / 255, 242 / 255] },
  { name: 'Neutral 8', srgb: [200 / 255, 200 / 255, 200 / 255] },
  { name: 'Neutral 6.5', srgb: [160 / 255, 160 / 255, 160 / 255] },
  { name: 'Neutral 5', srgb: [122 / 255, 122 / 255, 121 / 255] },
  { name: 'Neutral 3.5', srgb: [85 / 255, 85 / 255, 85 / 255] },
  { name: 'Black 2', srgb: [52 / 255, 52 / 255, 52 / 255] },
];

/** Monk Skin Tone 10-point reflectance scale (very light MST-1 to very dark MST-10, sRGB). */
export const MONK_SKIN_TONES_SRGB: readonly { readonly id: string; readonly srgb: readonly [number, number, number] }[] = [
  { id: 'MST-1', srgb: [246 / 255, 237 / 255, 228 / 255] },
  { id: 'MST-2', srgb: [243 / 255, 231 / 255, 219 / 255] },
  { id: 'MST-3', srgb: [247 / 255, 234 / 255, 208 / 255] },
  { id: 'MST-4', srgb: [234 / 255, 218 / 255, 186 / 255] },
  { id: 'MST-5', srgb: [215 / 255, 189 / 255, 150 / 255] },
  { id: 'MST-6', srgb: [160 / 255, 126 / 255, 86 / 255] },
  { id: 'MST-7', srgb: [130 / 255, 92 / 255, 67 / 255] },
  { id: 'MST-8', srgb: [96 / 255, 65 / 255, 52 / 255] },
  { id: 'MST-9', srgb: [58 / 255, 49 / 255, 42 / 255] },
  { id: 'MST-10', srgb: [41 / 255, 36 / 255, 32 / 255] },
];
