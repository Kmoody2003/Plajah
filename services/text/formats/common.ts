// formats/common — what every document reader/writer shares: the result shape, units, the
// inline-object conventions of the text model, media helpers and small text utilities.

import { type CharAttrs, type Paragraph, type Run, type TextStory, newId, normalizeRuns } from '../model';
import type { WriterDocument, WriterMedia } from '../document/types';
import { metafileToSvg } from './metafile';

export type DocFormat = 'docx' | 'odt' | 'rtf' | 'html' | 'md' | 'txt';

export interface ImportResult {
  format: DocFormat;
  doc: WriterDocument;
  /** Things the file had that Tela kept only approximately or dropped (shown to the user). */
  warnings: string[];
}

export interface ExportOptions {
  /** SVG → PNG for formats that need a bitmap beside or instead of an SVG (Word's fallback, RTF). */
  rasterize?: (svg: Uint8Array, width: number, height: number) => Promise<Uint8Array | null>;
  /** Bytes for a media item whose `src` is not a data: URL (blob:, https:, local asset). */
  resolveMedia?: (m: WriterMedia) => Promise<Uint8Array | null>;
  /** Author name for comments/revisions that carry none. */
  author?: string;
}

// ── Units ─────────────────────────────────────────────────────────────────────────────────────
// Model lengths are px at 96 dpi. Word: twips (1/1440 in), half-points, EMU (1/914400 in).
export const twipToPx = (t: number) => t / 15;
export const pxToTwip = (p: number) => Math.round(p * 15);
export const halfPtToPx = (h: number) => (h / 2) * (96 / 72);
export const pxToHalfPt = (p: number) => Math.max(1, Math.round((p * 72 / 96) * 2));
export const ptToPx = (pt: number) => pt * 96 / 72;
export const pxToPt = (px: number) => px * 72 / 96;
export const emuToPx = (e: number) => e / 9525;
export const pxToEmu = (p: number) => Math.round(p * 9525);
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** CSS/ODF length ("2.54cm", "12pt", "0.5in", "10mm", "16px") → px. */
export function lengthToPx(v: string | undefined | null, emBase = 16): number | undefined {
  if (v == null) return undefined;
  const m = String(v).trim().match(/^(-?[\d.]+)\s*(cm|mm|in|pt|pc|px|em|rem|%)?$/i);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return undefined;
  switch ((m[2] || 'px').toLowerCase()) {
    case 'cm': return n * 96 / 2.54;
    case 'mm': return n * 96 / 25.4;
    case 'in': return n * 96;
    case 'pt': return n * 96 / 72;
    case 'pc': return n * 16;
    case 'em': case 'rem': return n * emBase;
    case '%': return undefined;
    default: return n;
  }
}

// ── Inline objects (see services/text/document/commands.ts) ───────────────────────────────────
export const OBJ = '\uFFFC';
export const LSEP = '\u2028';

export function imageRun(mediaId: string, width: number, height: number, attrs: CharAttrs = {}): Run {
  return { text: OBJ, attrs: { ...attrs, object: { id: mediaId, width: round2(width), ascent: round2(height), descent: 0 } } };
}
export function noteRefRun(id: string, note: 'footnote' | 'endnote'): Run {
  return { text: OBJ, styleId: 'note-ref', attrs: { field: { kind: 'noteRef', id, note }, object: { id: 'field', width: 6, ascent: 8, descent: 0 } } };
}
export function noteNumberRun(id: string, note: 'footnote' | 'endnote'): Run {
  return { text: OBJ, styleId: 'note-ref', attrs: { field: { kind: 'noteNumber', id, note }, object: { id: 'field', width: 6, ascent: 8, descent: 0 } } };
}
export function fieldRun(field: NonNullable<CharAttrs['field']>, attrs: CharAttrs = {}): Run {
  return { text: OBJ, attrs: { ...attrs, field, object: { id: 'field', width: 8, ascent: 10, descent: 2 } } };
}

/** What an inline-object run is, for writers. */
export function objectKind(r: Run): 'image' | 'field' | null {
  const o = r.attrs?.object;
  if (!o || r.text !== OBJ) return null;
  if (r.attrs?.field) return 'field';
  return o.id && o.id !== 'field' && o.id !== 'hidden' ? 'image' : null;
}

// ── Stories ───────────────────────────────────────────────────────────────────────────────────
export function para(runs: Run[], extra: Partial<Paragraph> = {}): Paragraph {
  const r = normalizeRuns(runs.filter(x => x.text.length > 0));
  return { id: newId(), ...extra, runs: r.length ? r : [{ text: '' }] };
}
export function story(paragraphs: Paragraph[]): TextStory {
  return { id: newId('s'), paragraphs: paragraphs.length ? paragraphs : [para([])] };
}
/** Drop undefined keys so stored JSON stays small (and Firestore-safe: no undefined). */
export function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}
export function isEmptyObj(o: object | undefined): boolean { return !o || Object.keys(o).length === 0; }

// ── Media ─────────────────────────────────────────────────────────────────────────────────────
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
  svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf', ico: 'image/x-icon', avif: 'image/avif',
};
export const mimeForExt = (ext: string) => MIME_BY_EXT[ext.toLowerCase()] || 'application/octet-stream';
export function extForMime(mime: string | undefined): string {
  const m = (mime || '').toLowerCase();
  for (const [e, t] of Object.entries(MIME_BY_EXT)) if (t === m) return e === 'jpeg' ? 'jpg' : e;
  return 'png';
}
/** Sniff an image type from its first bytes (files lie about extensions). */
export function sniffImageMime(b: Uint8Array, fallback = 'application/octet-stream'): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  if (b[0] === 0x01 && b[1] === 0x00 && b[2] === 0x00 && b[3] === 0x00 && b[40] === 0x20 && b[41] === 0x45) return 'image/emf';
  if (b[0] === 0xd7 && b[1] === 0xcd) return 'image/wmf';
  if (b[0] === 0x3c) return 'image/svg+xml';
  return fallback;
}

export function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
  return btoa(s);
}
export function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function dataUrl(bytes: Uint8Array, mime: string): string { return `data:${mime};base64,${bytesToBase64(bytes)}`; }
export function parseDataUrl(src: string): { mime: string; bytes: Uint8Array } | null {
  const m = src.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const bytes = m[2] ? base64ToBytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3]));
  return { mime, bytes };
}

export function newMedia(bytes: Uint8Array, mime: string, width: number, height: number, alt?: string): WriterMedia {
  let real = sniffImageMime(bytes, mime);
  let origin: WriterMedia['origin'] = { kind: 'picture' };
  // Windows metafiles (EMF/WMF) don't draw in browsers: convert them to SVG once, on import.
  if (real === 'image/emf' || real === 'image/wmf') {
    const svg = metafileToSvg(bytes);
    if (svg) { bytes = svg; real = 'image/svg+xml'; origin = { kind: 'drawing' }; }
  }
  return clean({ id: newId('m'), src: dataUrl(bytes, real), width: round2(width), height: round2(height), alt: alt || undefined, mime: real, origin });
}

/** Media bytes for a writer: data: URLs decode here; anything else goes to the host's resolver. */
export async function mediaBytes(m: WriterMedia, opts: ExportOptions): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const d = m.src?.startsWith('data:') ? parseDataUrl(m.src) : null;
  if (d) return { bytes: d.bytes, mime: sniffImageMime(d.bytes, m.mime || d.mime) };
  const b = opts.resolveMedia ? await opts.resolveMedia(m).catch(() => null) : null;
  return b ? { bytes: b, mime: sniffImageMime(b, m.mime || 'image/png') } : null;
}

/** Image pixel size from PNG/JPEG/GIF headers (for formats that don't state it). */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (b[0] === 0x89 && b[1] === 0x50) return { width: dv.getUint32(16), height: dv.getUint32(20) };
    if (b[0] === 0x47 && b[1] === 0x49) return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const mk = b[i + 1];
        const len = dv.getUint16(i + 2);
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { width: dv.getUint16(i + 7), height: dv.getUint16(i + 5) };
        i += 2 + len;
      }
    }
  } catch { /* truncated header */ }
  return null;
}

// ── Colours ──────────────────────────────────────────────────────────────────────────────────
export function normHex(c: string | undefined | null): string | undefined {
  if (!c) return undefined;
  const s = c.trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(s)) return `#${s.split('').map(ch => ch + ch).join('').toLowerCase()}`;
  return undefined;
}
/** CSS colour (hex, rgb(), a few names) → #rrggbb. */
export function cssColor(c: string | undefined | null): string | undefined {
  if (!c) return undefined;
  const v = c.trim().toLowerCase();
  const hex = normHex(v);
  if (hex && v.startsWith('#')) return hex;
  const rgb = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (rgb) return '#' + [rgb[1], rgb[2], rgb[3]].map(n => Math.min(255, +n).toString(16).padStart(2, '0')).join('');
  return CSS_NAMES[v];
}
const CSS_NAMES: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff',
  magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000',
  lime: '#00ff00', navy: '#000080', purple: '#800080', teal: '#008080', orange: '#ffa500', darkblue: '#00008b', darkred: '#8b0000',
  darkgreen: '#006400', darkgray: '#a9a9a9', lightgray: '#d3d3d3',
};
/** Word's named highlight colours. */
export const WORD_HIGHLIGHT: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080',
  darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080',
  lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
};
export function nearestHighlight(hex: string): string {
  const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(hex);
  let best = 'yellow', bd = Infinity;
  for (const [name, h] of Object.entries(WORD_HIGHLIGHT)) {
    const [r2, g2, b2] = rgb(h);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bd) { bd = d; best = name; }
  }
  return best;
}

export function baseName(fileName: string): string { return fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''); }
