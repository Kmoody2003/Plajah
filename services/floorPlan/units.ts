/**
 * One place for lengths, precision and tolerances. The plan is stored in decimal FEET; everything that reads or
 * writes a length (inputs, dimensions, DXF, prints, the checker) goes through here so a 6'-3½" table edge is the
 * same number in the editor, the crew sheet, the CAD export and the rental order.
 */

export type UnitSystem = 'IMPERIAL' | 'METRIC';

export const FT_PER_M = 1 / 0.3048;
export const M_PER_FT = 0.3048;
export const IN_PER_FT = 12;

/** Geometry comparisons (ft). Well below anything a tape measure resolves. */
export const GEOM_EPS = 1e-6;
/** Display / storage precision: 1/16 inch. Values are rounded to this before they're shown or exported. */
export const PRECISION_FT = 1 / (12 * 16);
/** Drag grid in the editor (3 inches) and the room-trace snap (also 3 inches). */
export const SNAP_FT = 0.25;
/** Tolerance when two numbers that should agree (e.g. two artifacts' counts of the same thing) are compared. */
export const AGREE_EPS = 1e-9;

export const roundFt = (ft: number, step = PRECISION_FT) => Math.round(ft / step) * step;

const SCALE_TO_FT: Record<string, number> = {
  ft: 1, foot: 1, feet: 1, "'": 1, in: 1 / 12, inch: 1 / 12, inches: 1 / 12, '"': 1 / 12,
  yd: 3, m: FT_PER_M, meter: FT_PER_M, metre: FT_PER_M, meters: FT_PER_M, metres: FT_PER_M,
  cm: FT_PER_M / 100, mm: FT_PER_M / 1000,
};

/**
 * Parse what planners type: 12' 6", 12'6", 12 ft 6 in, 12.5, 150", 3.8 m, 380 cm, 12-6 (ft-in). Bare numbers use
 * `bare` units. Returns feet, or NaN when the text isn't a length.
 */
export function parseLength(text: string, bare: UnitSystem = 'IMPERIAL'): number {
  const t = text.trim().toLowerCase().replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/,/g, '.');
  if (!t) return NaN;
  const ftIn = t.match(/^(-?\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?)?$/);
  if (ftIn) return Number(ftIn[1]) + (ftIn[2] ? Number(ftIn[2]) / 12 : 0);
  const dash = t.match(/^(\d+)-(\d+(?:\.\d+)?)$/);
  if (dash) return Number(dash[1]) + Number(dash[2]) / 12;
  const unit = t.match(/^(-?\d+(?:\.\d+)?)\s*([a-z"']+)$/);
  if (unit) { const k = SCALE_TO_FT[unit[2]]; return k ? Number(unit[1]) * k : NaN; }
  const n = Number(t);
  return Number.isFinite(n) ? (bare === 'METRIC' ? n * FT_PER_M : n) : NaN;
}

/** 12' 6½"  ·  3.81 m. Imperial rounds to the nearest 1/2", metric to the centimetre. */
export function formatLength(ft: number, system: UnitSystem = 'IMPERIAL'): string {
  if (!Number.isFinite(ft)) return '—';
  if (system === 'METRIC') { const m = ft * M_PER_FT; return m >= 10 ? `${m.toFixed(1)} m` : `${m.toFixed(2)} m`; }
  const sign = ft < 0 ? '-' : '';
  const halves = Math.round(Math.abs(ft) * 24);          // half-inches
  const whole = Math.floor(halves / 24), inch = (halves % 24) / 2;
  const inchStr = inch === 0 ? '' : Number.isInteger(inch) ? `${inch}"` : `${Math.floor(inch) || ''}½"`;
  return `${sign}${whole}'${inchStr ? ` ${inchStr}` : ''}`;
}

export function formatArea(sqft: number, system: UnitSystem = 'IMPERIAL'): string {
  return system === 'METRIC' ? `${Math.round(sqft * M_PER_FT * M_PER_FT).toLocaleString()} m²` : `${Math.round(sqft).toLocaleString()} sq ft`;
}
