// A scanned drawing under the plan, at true scale, so it can be traced. The sheet's own pixels are placed by the
// model position of its top-left corner, the length of one pixel, and a turn. Nothing is drawn into the file's
// geometry: the sheet, its scale and its credit travel as DXF comments (services/cad/native.ts).
import { from } from '../drawings/archive';
import { MM_PER_UNIT, type CadUnit } from './model';

type P = [number, number];
export interface Underlay {
  id: string; name: string; full?: string; image?: string;
  /** Pixel size of the largest copy, and its scanning resolution when known. */ px: P; dpi?: number;
  /** Model position of the top-left corner. */ at: P; /** Model units per pixel. */ perPx: number; /** Degrees, counter-clockwise. */ turn: number;
  opacity: number; visible: boolean; /** False until someone has set the scale. */ scaled: boolean; scaleNote?: string;
  credit: string; rights: string; pageUrl: string; /** The reader's own picture: it is not saved with the drawing. */ own?: boolean;
}

/** Scales printed on drawings, as real size divided by paper size. */
export const SCALES: Array<{ label: string; ratio: number; kind: 'Architect' | 'Engineer' | 'Metric' }> = [
  ...([['1/32', 384], ['1/16', 192], ['3/32', 128], ['1/8', 96], ['3/16', 64], ['1/4', 48], ['3/8', 32], ['1/2', 24], ['3/4', 16], ['1', 12], ['1 1/2', 8], ['3', 4]] as const).map(([i, ratio]) => ({ label: `${i}" = 1'-0"`, ratio, kind: 'Architect' as const })),
  ...[10, 20, 30, 40, 50, 60, 100, 200].map(f => ({ label: `1" = ${f}'`, ratio: f * 12, kind: 'Engineer' as const })),
  ...[1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].map(r => ({ label: `1:${r}`, ratio: r, kind: 'Metric' as const })),
];

const rad = (d: number) => d * Math.PI / 180;
/** Pixel to model. */
export const pxToModel = (u: Underlay, x: number, y: number): P => { const c = Math.cos(rad(u.turn)) * u.perPx, s = Math.sin(rad(u.turn)) * u.perPx; return [u.at[0] + c * x + s * y, u.at[1] + s * x - c * y]; };
/** CSS matrix from the sheet's pixels to the screen, for a view centred on (cx, cy) at s screen pixels per unit. */
export function screenMatrix(u: Underlay, v: { cx: number; cy: number; s: number }, w: number, h: number): [number, number, number, number, number, number] {
  const c = Math.cos(rad(u.turn)) * u.perPx * v.s, s = Math.sin(rad(u.turn)) * u.perPx * v.s;
  return [c, -s, s, c, w / 2 + (u.at[0] - v.cx) * v.s, h / 2 - (u.at[1] - v.cy) * v.s];
}
export function underlayBounds(u: Underlay): { min: P; max: P } {
  const q = [[0, 0], [u.px[0], 0], [0, u.px[1]], u.px].map(p => pxToModel(u, p[0], p[1]));
  return { min: [Math.min(...q.map(p => p[0])), Math.min(...q.map(p => p[1]))], max: [Math.max(...q.map(p => p[0])), Math.max(...q.map(p => p[1]))] };
}
/** Resolution from the scan itself, or from the paper size the archive gives. */
export const dpiOf = (px: P, dpi?: number, paper?: P) => (dpi && dpi > 30 ? dpi : paper ? Math.max(...px) / Math.max(...paper) : undefined);

/** Use the scale printed on the sheet. Needs the scan's resolution. The top-left corner stays put. */
export function setScale(u: Underlay, ratio: number, units: CadUnit, note?: string): Underlay {
  if (!u.dpi || !(ratio > 0)) return u;
  return { ...u, perPx: 25.4 * ratio / u.dpi / MM_PER_UNIT[units], scaled: true, scaleNote: note ?? `1:${ratio}` };
}
/** Use a length written on the drawing: p and q are its ends, in the model as shown now. p stays put. */
export function calibrate(u: Underlay, p: P, q: P, length: number): Underlay {
  const now = Math.hypot(q[0] - p[0], q[1] - p[1]); if (!(now > 0) || !(length > 0)) return u; const k = length / now;
  return { ...u, perPx: u.perPx * k, at: [p[0] + (u.at[0] - p[0]) * k, p[1] + (u.at[1] - p[1]) * k], scaled: true, scaleNote: 'Set from a known length' };
}
/** Turn the sheet so the line p to q runs exactly level or plumb, whichever is nearer. */
export function straighten(u: Underlay, p: P, q: P): Underlay {
  const a = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI; if (p[0] === q[0] && p[1] === q[1]) return u;
  const by = Math.round(a / 90) * 90 - a, c = Math.cos(rad(by)), s = Math.sin(rad(by)), dx = u.at[0] - p[0], dy = u.at[1] - p[1];
  return { ...u, turn: u.turn + by, at: [p[0] + c * dx - s * dy, p[1] + s * dx + c * dy] };
}
/** Slide the sheet so p lands on q. */
export const slide = (u: Underlay, p: P, q: P): Underlay => ({ ...u, at: [u.at[0] + q[0] - p[0], u.at[1] + q[1] - p[1]] });
/** Real size over paper size at the current scale, when the resolution is known. */
export const ratioOf = (u: Underlay, units: CadUnit) => (u.dpi ? u.perPx * MM_PER_UNIT[units] * u.dpi / 25.4 : undefined);

/** A length as people write it: 13'-6 1/2", 162 FT, 4.2 m, 3500 mm, or a plain number in the drawing's units. */
export function parseLength(text: string, units: CadUnit): number | null {
  const t = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]|''/g, '"').replace(/,(?=\d{3}\b)/g, ''), un = MM_PER_UNIT[units];
  const num = (s?: string): number => { if (!s) return 0; const m = /^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/.exec(s.trim()); return m ? (+(m[1] ?? 0)) + +m[2] / +m[3] : +s; };
  const N = String.raw`(?:\d+[\s-]+)?\d+\/\d+|\d*\.?\d+`;
  let m = new RegExp(`^(${N})\\s*(?:'|ft|feet|foot)\\s*-?\\s*(?:(${N})\\s*(?:"|in|inches|inch)?)?$`).exec(t); if (m) { const v = (num(m[1]) * 12 + num(m[2])) * 25.4; return v > 0 ? v / un : null; }
  m = new RegExp(`^(${N})\\s*(?:"|in|inch|inches)$`).exec(t); if (m) { const v = num(m[1]) * 25.4; return v > 0 ? v / un : null; }
  m = /^(\d*\.?\d+)\s*(mm|cm|m|yd|yards?|km)?$/.exec(t); if (!m || !(+m[1] > 0)) return null;
  return m[2] ? +m[1] * ({ mm: 1, cm: 10, m: 1000, km: 1e6 }[m[2]] ?? 914.4) / un : +m[1];
}

/** What came back from a file someone else may have written: keep only what is safe and sensible. */
export function cleanUnderlay(v: any): Underlay | null {
  const n = (x: unknown) => typeof x === 'number' && Number.isFinite(x), pt = (x: any) => Array.isArray(x) && x.length === 2 && x.every(n), t = (x: unknown, k: number) => (typeof x === 'string' ? x.slice(0, k) : '');
  if (!v || !pt(v.px) || !pt(v.at) || !n(v.perPx) || v.perPx <= 0 || v.px.some((x: number) => x < 1 || x > 200_000)) return null;
  const url = (x: unknown) => from(x, 'loc.gov', 'wikimedia.org', 'si.edu');
  return { id: t(v.id, 40) || 'sheet', name: t(v.name, 200) || 'Sheet', full: url(v.full), image: url(v.image), px: v.px, dpi: n(v.dpi) && v.dpi > 0 ? v.dpi : undefined, at: v.at, perPx: v.perPx, turn: n(v.turn) ? v.turn : 0, opacity: n(v.opacity) ? Math.min(1, Math.max(0.05, v.opacity)) : 0.6, visible: v.visible !== false, scaled: v.scaled === true, scaleNote: t(v.scaleNote, 80) || undefined, credit: t(v.credit, 400), rights: t(v.rights, 400), pageUrl: url(v.pageUrl) ?? '', ...(v.own ? { own: true } : {}) };
}
