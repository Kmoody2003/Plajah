// formats/metafile — Windows metafiles (EMF and WMF) → SVG, so pictures that older Word files,
// pasted charts and clip art carry show in every browser and on every device.
//
// Covers the drawing records real documents use: pens, brushes, fonts and stock objects; lines,
// polylines, polygons, poly-polygons and Béziers (16- and 32-bit); rectangles, rounded
// rectangles, ellipses, arcs/pies/chords (approximated); paths (begin/end/fill/stroke); text
// (ExtTextOutW / TextOut); embedded bitmaps (StretchDIBits, BitBlt, StretchBlt, DIB records);
// window/viewport mapping, world transforms and SaveDC/RestoreDC. EMF+ comments are skipped:
// dual EMF+/EMF files carry the classic records too. Anything unknown is ignored, never fatal.

import { bytesToBase64 } from './common';

type Pt = [number, number];
interface Pen { color: string; width: number; none: boolean }
interface Brush { color: string; none: boolean }
interface Font { height: number; weight: number; italic: boolean; face: string; escapement: number }
type Obj = { kind: 'pen'; v: Pen } | { kind: 'brush'; v: Brush } | { kind: 'font'; v: Font };
interface DC {
  pen: Pen; brush: Brush; font: Font; textColor: string; textAlign: number; bkMode: number; polyFill: 'evenodd' | 'nonzero';
  winOrg: Pt; winExt: Pt; vpOrg: Pt; vpExt: Pt; xf: [number, number, number, number, number, number]; pos: Pt; mapMode: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const f2 = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
const rgb = (cr: number) => `#${[cr & 0xff, (cr >> 8) & 0xff, (cr >> 16) & 0xff].map(v => v.toString(16).padStart(2, '0')).join('')}`;

function stock(i: number): Obj | null {
  switch (i) {
    case 0: return { kind: 'brush', v: { color: '#ffffff', none: false } };
    case 1: return { kind: 'brush', v: { color: '#c0c0c0', none: false } };
    case 2: return { kind: 'brush', v: { color: '#808080', none: false } };
    case 3: return { kind: 'brush', v: { color: '#404040', none: false } };
    case 4: return { kind: 'brush', v: { color: '#000000', none: false } };
    case 5: return { kind: 'brush', v: { color: '#000000', none: true } };
    case 6: return { kind: 'pen', v: { color: '#ffffff', width: 1, none: false } };
    case 7: return { kind: 'pen', v: { color: '#000000', width: 1, none: false } };
    case 8: return { kind: 'pen', v: { color: '#000000', width: 1, none: true } };
    default: return { kind: 'font', v: { height: 12, weight: 400, italic: false, face: 'Arial', escapement: 0 } };
  }
}

function newDC(): DC {
  return {
    pen: { color: '#000000', width: 1, none: false }, brush: { color: '#ffffff', none: false },
    font: { height: 12, weight: 400, italic: false, face: 'Arial', escapement: 0 }, textColor: '#000000', textAlign: 0, bkMode: 1, polyFill: 'evenodd',
    winOrg: [0, 0], winExt: [1, 1], vpOrg: [0, 0], vpExt: [1, 1], xf: [1, 0, 0, 1, 0, 0], pos: [0, 0], mapMode: 1,
  };
}

/** Logical → device: world transform, then window → viewport mapping (only for anisotropic/isotropic). */
function mapPt(dc: DC, x: number, y: number): Pt {
  const [a, b, c, d, e, f] = dc.xf;
  let px = a * x + c * y + e, py = b * x + d * y + f;
  // 0 = draw in logical units (WMF: the SVG viewBox is the window, so no mapping is needed).
  if (dc.mapMode === 0) return [px, py];
  if (dc.mapMode === 7 || dc.mapMode === 8) {
    px = ((px - dc.winOrg[0]) * dc.vpExt[0]) / (dc.winExt[0] || 1) + dc.vpOrg[0];
    py = ((py - dc.winOrg[1]) * dc.vpExt[1]) / (dc.winExt[1] || 1) + dc.vpOrg[1];
  } else {
    px = px - dc.winOrg[0] + dc.vpOrg[0];
    py = py - dc.winOrg[1] + dc.vpOrg[1];
  }
  return [px, py];
}
function scaleOf(dc: DC): number {
  const sx = dc.mapMode === 7 || dc.mapMode === 8 ? Math.abs(dc.vpExt[0] / (dc.winExt[0] || 1)) : 1;
  return Math.abs(dc.xf[0]) * sx || 1;
}

/** A DIB (BITMAPINFO + bits) → a BMP file (browsers draw BMP natively). */
function dibToBmp(bytes: Uint8Array, infoOff: number, infoSize: number, bitsOff: number, bitsSize: number): Uint8Array | null {
  if (infoSize < 12 || infoOff + infoSize > bytes.length || bitsOff + bitsSize > bytes.length) return null;
  const out = new Uint8Array(14 + infoSize + bitsSize);
  const dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d;
  dv.setUint32(2, out.length, true);
  dv.setUint32(10, 14 + infoSize, true);
  out.set(bytes.subarray(infoOff, infoOff + infoSize), 14);
  out.set(bytes.subarray(bitsOff, bitsOff + bitsSize), 14 + infoSize);
  return out;
}

class Svg {
  parts: string[] = [];
  path: string[] | null = null;
  stroke(dc: DC) { const p = dc.pen; return p.none ? 'stroke="none"' : `stroke="${p.color}" stroke-width="${f2(Math.max(0.5, p.width * scaleOf(dc)))}" stroke-linejoin="round" stroke-linecap="round"`; }
  fill(dc: DC) { return dc.brush.none ? 'fill="none"' : `fill="${dc.brush.color}" fill-rule="${dc.polyFill}"`; }
  shape(dc: DC, d: string, filled: boolean) {
    if (this.path) { this.path.push(d); return; }
    this.parts.push(`<path d="${d}" ${filled ? this.fill(dc) : 'fill="none"'} ${this.stroke(dc)}/>`);
  }
}
const poly = (pts: Pt[], close: boolean) => (pts.length ? `M${pts.map(p => `${f2(p[0])},${f2(p[1])}`).join('L')}${close ? 'Z' : ''}` : '');
const bez = (start: Pt, pts: Pt[]) => {
  let d = `M${f2(start[0])},${f2(start[1])}`;
  for (let i = 0; i + 2 < pts.length; i += 3) d += `C${pts.slice(i, i + 3).map(p => `${f2(p[0])},${f2(p[1])}`).join(' ')}`;
  return d;
};
const ellipseD = (x1: number, y1: number, x2: number, y2: number) => {
  const rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  return `M${f2(cx - rx)},${f2(cy)}a${f2(rx)},${f2(ry)} 0 1,0 ${f2(2 * rx)},0a${f2(rx)},${f2(ry)} 0 1,0 ${f2(-2 * rx)},0Z`;
};

// ── EMF ───────────────────────────────────────────────────────────────────────────────────────

export function isEmf(b: Uint8Array): boolean {
  return b.length > 88 && b[0] === 1 && b[1] === 0 && b[2] === 0 && b[3] === 0 && b[40] === 0x20 && b[41] === 0x45 && b[42] === 0x4d && b[43] === 0x46;
}
export function isWmf(b: Uint8Array): boolean {
  return b.length > 18 && ((b[0] === 0xd7 && b[1] === 0xcd && b[2] === 0xc6 && b[3] === 0x9a) || ((b[0] === 1 || b[0] === 2) && b[1] === 0 && b[2] === 9 && b[3] === 0));
}

export function emfToSvg(bytes: Uint8Array): { svg: string; width: number; height: number } | null {
  if (!isEmf(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const i32 = (o: number) => dv.getInt32(o, true), u32 = (o: number) => dv.getUint32(o, true), i16 = (o: number) => dv.getInt16(o, true);
  // Header: bounds (device px) and frame (0.01 mm).
  const bl = i32(8), bt = i32(12), br = i32(16), bb = i32(20);
  const frW = (i32(32) - i32(24)) / 100, frH = (i32(36) - i32(28)) / 100; // mm
  const devW = i32(72), devH = i32(76), mmW = i32(80), mmH = i32(84);
  const pxPerMmX = devW && mmW ? devW / mmW : 96 / 25.4, pxPerMmY = devH && mmH ? devH / mmH : 96 / 25.4;
  const width = frW > 0 ? (frW * 96) / 25.4 : br - bl, height = frH > 0 ? (frH * 96) / 25.4 : bb - bt;
  // The frame (in reference-device px) is the picture's extent.
  const fx = (i32(24) / 100) * pxPerMmX, fy = (i32(28) / 100) * pxPerMmY;
  const fw = frW > 0 ? frW * pxPerMmX : br - bl, fh = frH > 0 ? frH * pxPerMmY : bb - bt;
  const svg = new Svg();
  let dc = newDC();
  const stack: DC[] = [];
  const objs = new Map<number, Obj>();
  const select = (o: Obj | null | undefined) => { if (!o) return; if (o.kind === 'pen') dc.pen = o.v; else if (o.kind === 'brush') dc.brush = o.v; else dc.font = o.v; };
  const pts16 = (off: number, n: number): Pt[] => Array.from({ length: n }, (_, k) => mapPt(dc, i16(off + k * 4), i16(off + k * 4 + 2)));
  const pts32 = (off: number, n: number): Pt[] => Array.from({ length: n }, (_, k) => mapPt(dc, i32(off + k * 8), i32(off + k * 8 + 4)));
  let off = 0;
  let guard = 0;
  while (off + 8 <= bytes.length && guard++ < 2_000_000) {
    const type = u32(off), size = u32(off + 4);
    if (size < 8 || off + size > bytes.length) break;
    const p = off + 8;
    switch (type) {
      case 14: off = bytes.length; continue; // EOF
      case 9: dc.winExt = [i32(p), i32(p + 4)]; break;
      case 10: dc.winOrg = [i32(p), i32(p + 4)]; break;
      case 11: dc.vpExt = [i32(p), i32(p + 4)]; break;
      case 12: dc.vpOrg = [i32(p), i32(p + 4)]; break;
      case 17: dc.mapMode = i32(p); break;
      case 19: dc.polyFill = i32(p) === 2 ? 'nonzero' : 'evenodd'; break;
      case 18: dc.bkMode = i32(p); break;
      case 22: dc.textAlign = u32(p); break;
      case 24: dc.textColor = rgb(u32(p)); break;
      case 27: dc.pos = mapPt(dc, i32(p), i32(p + 4)); break; // MOVETOEX
      case 33: stack.push({ ...dc, xf: [...dc.xf] as DC['xf'] }); break;
      case 34: { const n = i32(p); for (let k = 0; k < (n < 0 ? -n : 1) && stack.length; k++) dc = stack.pop()!; break; }
      case 35: dc.xf = [dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true), dv.getFloat32(p + 12, true), dv.getFloat32(p + 16, true), dv.getFloat32(p + 20, true)]; break;
      case 36: { // MODIFYWORLDTRANSFORM
        const m = [dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true), dv.getFloat32(p + 12, true), dv.getFloat32(p + 16, true), dv.getFloat32(p + 20, true)];
        const mode = u32(p + 24);
        const [a, b, c, d, e, f] = dc.xf;
        if (mode === 1) dc.xf = [1, 0, 0, 1, 0, 0];
        else if (mode === 2) dc.xf = [m[0] * a + m[1] * c, m[0] * b + m[1] * d, m[2] * a + m[3] * c, m[2] * b + m[3] * d, m[4] * a + m[5] * c + e, m[4] * b + m[5] * d + f];
        else if (mode === 3) dc.xf = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]];
        else if (mode === 4) dc.xf = m as DC['xf'];
        break;
      }
      case 37: { const ih = u32(p); select(ih & 0x80000000 ? stock(ih & 0x7fffffff) : objs.get(ih)); break; }
      case 40: objs.delete(u32(p)); break;
      case 38: objs.set(u32(p), { kind: 'pen', v: { none: u32(p + 4) === 5, width: Math.max(1, i32(p + 8)), color: rgb(u32(p + 16)) } }); break;
      case 95: objs.set(u32(p), { kind: 'pen', v: { none: (u32(p + 20) & 0xff) === 5, width: Math.max(1, u32(p + 24)), color: rgb(u32(p + 32)) } }); break; // EXTCREATEPEN
      case 39: objs.set(u32(p), { kind: 'brush', v: { none: u32(p + 4) === 1, color: rgb(u32(p + 8)) } }); break;
      case 93: case 94: objs.set(u32(p), { kind: 'brush', v: { none: false, color: '#808080' } }); break; // pattern / DIB brushes
      case 82: { // EXTCREATEFONTINDIRECTW
        const ih = u32(p), lf = p + 4;
        let face = '';
        for (let k = 0; k < 32; k++) { const ch = dv.getUint16(lf + 28 + k * 2, true); if (!ch) break; face += String.fromCharCode(ch); }
        objs.set(ih, { kind: 'font', v: { height: Math.abs(i32(lf)) || 12, escapement: i32(lf + 8), weight: i32(lf + 16) || 400, italic: bytes[lf + 20] !== 0, face: face || 'Arial' } });
        break;
      }
      case 54: { const to = mapPt(dc, i32(p), i32(p + 4)); svg.shape(dc, `M${f2(dc.pos[0])},${f2(dc.pos[1])}L${f2(to[0])},${f2(to[1])}`, false); dc.pos = to; break; }
      case 43: { const a = mapPt(dc, i32(p), i32(p + 4)), b = mapPt(dc, i32(p + 8), i32(p + 12)); svg.shape(dc, `M${f2(a[0])},${f2(a[1])}H${f2(b[0])}V${f2(b[1])}H${f2(a[0])}Z`, true); break; }
      case 44: { const a = mapPt(dc, i32(p), i32(p + 4)), b = mapPt(dc, i32(p + 8), i32(p + 12)); const r = Math.min(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 0.15; svg.parts.push(`<rect x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" rx="${f2(r)}" ${svg.fill(dc)} ${svg.stroke(dc)}/>`); break; }
      case 42: case 45: case 46: case 47: { const a = mapPt(dc, i32(p), i32(p + 4)), b = mapPt(dc, i32(p + 8), i32(p + 12)); svg.shape(dc, ellipseD(a[0], a[1], b[0], b[1]), type !== 45); break; } // ellipse / arc / chord / pie (approx.)
      case 3: case 4: case 2: case 5: case 6: { // POLYGON / POLYLINE / POLYBEZIER / POLYBEZIERTO / POLYLINETO (32-bit)
        const n = u32(p + 16), pts = pts32(p + 20, n);
        if (type === 3) svg.shape(dc, poly(pts, true), true);
        else if (type === 4) svg.shape(dc, poly(pts, false), false);
        else if (type === 2) svg.shape(dc, bez(pts[0], pts.slice(1)), false);
        else if (type === 5) { svg.shape(dc, bez(dc.pos, pts), false); dc.pos = pts[pts.length - 1] ?? dc.pos; }
        else { svg.shape(dc, poly([dc.pos, ...pts], false), false); dc.pos = pts[pts.length - 1] ?? dc.pos; }
        break;
      }
      case 86: case 87: case 85: case 88: case 89: { // 16-bit variants
        const n = u32(p + 16), pts = pts16(p + 20, n);
        if (type === 86) svg.shape(dc, poly(pts, true), true);
        else if (type === 87) svg.shape(dc, poly(pts, false), false);
        else if (type === 85) svg.shape(dc, bez(pts[0], pts.slice(1)), false);
        else if (type === 88) { svg.shape(dc, bez(dc.pos, pts), false); dc.pos = pts[pts.length - 1] ?? dc.pos; }
        else { svg.shape(dc, poly([dc.pos, ...pts], false), false); dc.pos = pts[pts.length - 1] ?? dc.pos; }
        break;
      }
      case 90: case 91: case 7: case 8: { // POLYPOLYLINE16 / POLYPOLYGON16 / POLYPOLYLINE / POLYPOLYGON
        const nPolys = u32(p + 16), nPts = u32(p + 20);
        const wide = type === 7 || type === 8;
        let at = p + 24 + nPolys * 4;
        const d: string[] = [];
        for (let k = 0; k < nPolys; k++) {
          const cnt = u32(p + 24 + k * 4);
          const pts = wide ? pts32(at, cnt) : pts16(at, cnt);
          at += cnt * (wide ? 8 : 4);
          d.push(poly(pts, type === 91 || type === 8));
        }
        void nPts;
        svg.shape(dc, d.join(''), type === 91 || type === 8);
        break;
      }
      case 59: svg.path = []; break; // BEGINPATH
      case 60: break; // ENDPATH
      case 61: if (svg.path) svg.path.push('Z'); break; // CLOSEFIGURE
      case 62: case 63: case 64: { // FILLPATH / STROKEANDFILLPATH / STROKEPATH
        const d = (svg.path || []).join('');
        svg.path = null;
        if (d) svg.parts.push(`<path d="${d}" ${type === 64 ? 'fill="none"' : svg.fill(dc)} ${type === 62 ? 'stroke="none"' : svg.stroke(dc)}/>`);
        break;
      }
      case 67: case 66: if (svg.path) svg.path = null; break; // SELECTCLIPPATH / ABORTPATH
      case 84: case 83: { // EXTTEXTOUTW / EXTTEXTOUTA
        // EMRTEXT follows bounds (16), graphics mode and scales (12): reference, count, string offset.
        const ref = mapPt(dc, i32(off + 36), i32(off + 40));
        const nChars = u32(off + 44), offStr = u32(off + 48);
        let text = '';
        for (let k = 0; k < nChars; k++) text += type === 84 ? String.fromCharCode(dv.getUint16(off + offStr + k * 2, true)) : String.fromCharCode(bytes[off + offStr + k]);
        if (!text.trim()) break;
        const fsz = dc.font.height * scaleOf(dc);
        const align = dc.textAlign & 6, base = dc.textAlign & 24;
        const anchor = align === 6 ? 'middle' : align === 2 ? 'end' : 'start';
        const dy = base === 24 ? 0 : base === 8 ? -fsz * 0.2 : fsz * 0.85;
        const rot = dc.font.escapement ? ` transform="rotate(${f2(-dc.font.escapement / 10)} ${f2(ref[0])} ${f2(ref[1])})"` : '';
        svg.parts.push(`<text x="${f2(ref[0])}" y="${f2(ref[1] + dy)}" font-family="${esc(dc.font.face)}, Arial, sans-serif" font-size="${f2(fsz)}" font-weight="${dc.font.weight >= 600 ? 700 : 400}"${dc.font.italic ? ' font-style="italic"' : ''} text-anchor="${anchor}" fill="${dc.textColor}"${rot} xml:space="preserve">${esc(text)}</text>`);
        break;
      }
      case 81: { // STRETCHDIBITS
        const xd = i32(p + 16), yd = i32(p + 20);
        const offBmi = u32(p + 40), cbBmi = u32(p + 44), offBits = u32(p + 48), cbBits = u32(p + 52);
        const cxDest = i32(p + 64), cyDest = i32(p + 68);
        const bmp = dibToBmp(bytes, off + offBmi, cbBmi, off + offBits, cbBits);
        if (bmp) { const a = mapPt(dc, xd, yd), b = mapPt(dc, xd + cxDest, yd + cyDest); svg.parts.push(`<image x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" preserveAspectRatio="none" href="data:image/bmp;base64,${bytesToBase64(bmp)}"/>`); }
        break;
      }
      case 76: case 77: { // BITBLT / STRETCHBLT
        const xd = i32(p + 16), yd = i32(p + 20), cx = i32(p + 24), cy = i32(p + 28);
        const base = off + 84; // offBmiSrc, cbBmiSrc, offBitsSrc, cbBitsSrc (same place in BitBlt and StretchBlt)
        const offBmi = u32(base), cbBmi = u32(base + 4), offBits = u32(base + 8), cbBits = u32(base + 12);
        const cxDest = type === 77 ? cx : cx, cyDest = type === 77 ? cy : cy;
        const bmp = cbBmi ? dibToBmp(bytes, off + offBmi, cbBmi, off + offBits, cbBits) : null;
        const a = mapPt(dc, xd, yd), b = mapPt(dc, xd + cxDest, yd + cyDest);
        if (bmp) svg.parts.push(`<image x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" preserveAspectRatio="none" href="data:image/bmp;base64,${bytesToBase64(bmp)}"/>`);
        else if (!dc.brush.none) svg.parts.push(`<rect x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" fill="${dc.brush.color}"/>`);
        break;
      }
      default: break;
    }
    off += size;
  }
  if (!svg.parts.length) return null;
  const vb = `${f2(fx)} ${f2(fy)} ${f2(Math.max(1, fw))} ${f2(Math.max(1, fh))}`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${f2(width)}" height="${f2(height)}" preserveAspectRatio="none">${svg.parts.join('')}</svg>`, width, height };
}

// ── WMF ───────────────────────────────────────────────────────────────────────────────────────

export function wmfToSvg(bytes: Uint8Array): { svg: string; width: number; height: number } | null {
  if (!isWmf(bytes)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const i16 = (o: number) => dv.getInt16(o, true), u16 = (o: number) => dv.getUint16(o, true), u32 = (o: number) => dv.getUint32(o, true);
  let off = 0;
  let box = { l: 0, t: 0, r: 0, b: 0, inch: 1440 };
  if (u32(0) === 0x9ac6cdd7) { box = { l: i16(6), t: i16(8), r: i16(10), b: i16(12), inch: u16(14) || 1440 }; off = 22; }
  const headerWords = u16(off + 2);
  off += headerWords * 2;
  const svg = new Svg();
  let dc = newDC();
  dc.mapMode = 0;
  const stack: DC[] = [];
  const objs: (Obj | null)[] = [];
  const addObj = (o: Obj) => { const i = objs.indexOf(null); if (i >= 0) objs[i] = o; else objs.push(o); };
  const pt = (o: number): Pt => mapPt(dc, i16(o), i16(o + 2));
  let guard = 0;
  while (off + 6 <= bytes.length && guard++ < 2_000_000) {
    const size = u32(off) * 2, fn = u16(off + 4);
    if (size < 6 || off + size > bytes.length) break;
    const p = off + 6;
    switch (fn) {
      case 0x0000: off = bytes.length; continue;
      case 0x020b: dc.winOrg = [i16(p + 2), i16(p)]; break;
      case 0x020c: dc.winExt = [i16(p + 2), i16(p)]; break;
      case 0x020d: dc.vpOrg = [i16(p + 2), i16(p)]; break;
      case 0x020e: dc.vpExt = [i16(p + 2), i16(p)]; break;
      case 0x0106: dc.polyFill = u16(p) === 2 ? 'nonzero' : 'evenodd'; break;
      case 0x0209: dc.textColor = rgb(u32(p)); break;
      case 0x012e: dc.textAlign = u16(p); break;
      case 0x001e: stack.push({ ...dc }); break;
      case 0x0127: if (stack.length) dc = stack.pop()!; break;
      case 0x02fa: addObj({ kind: 'pen', v: { none: u16(p) === 5, width: Math.max(1, i16(p + 2)), color: rgb(u32(p + 6)) } }); break;
      case 0x02fc: addObj({ kind: 'brush', v: { none: u16(p) === 1, color: rgb(u32(p + 2)) } }); break;
      case 0x02fb: {
        let face = '';
        for (let k = 0; k < 32; k++) { const c = bytes[p + 18 + k]; if (!c) break; face += String.fromCharCode(c); }
        addObj({ kind: 'font', v: { height: Math.abs(i16(p)) || 12, escapement: i16(p + 4), weight: i16(p + 8) || 400, italic: bytes[p + 10] !== 0, face: face || 'Arial' } });
        break;
      }
      case 0x0142: case 0x01f9: case 0x06ff: case 0x00f7: addObj({ kind: 'brush', v: { none: false, color: '#808080' } }); break; // DIB brush, palette, region…
      case 0x012d: { const o = objs[u16(p)]; if (o) { if (o.kind === 'pen') dc.pen = o.v; else if (o.kind === 'brush') dc.brush = o.v; else dc.font = o.v; } break; }
      case 0x01f0: objs[u16(p)] = null; break;
      case 0x0214: dc.pos = mapPt(dc, i16(p + 2), i16(p)); break;
      case 0x0213: { const to = mapPt(dc, i16(p + 2), i16(p)); svg.shape(dc, `M${f2(dc.pos[0])},${f2(dc.pos[1])}L${f2(to[0])},${f2(to[1])}`, false); dc.pos = to; break; }
      case 0x041b: { const b = mapPt(dc, i16(p + 2), i16(p)), a = mapPt(dc, i16(p + 6), i16(p + 4)); svg.shape(dc, `M${f2(a[0])},${f2(a[1])}H${f2(b[0])}V${f2(b[1])}H${f2(a[0])}Z`, true); break; }
      case 0x061c: { const b = mapPt(dc, i16(p + 6), i16(p + 4)), a = mapPt(dc, i16(p + 10), i16(p + 8)); svg.parts.push(`<rect x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" rx="${f2(Math.abs(i16(p + 2)) / 2)}" ${svg.fill(dc)} ${svg.stroke(dc)}/>`); break; }
      case 0x0418: case 0x0817: case 0x0830: case 0x081a: { const o = fn === 0x0418 ? p : p + 8; const b = mapPt(dc, i16(o + 2), i16(o)), a = mapPt(dc, i16(o + 6), i16(o + 4)); svg.shape(dc, ellipseD(a[0], a[1], b[0], b[1]), fn !== 0x0817); break; }
      case 0x0324: case 0x0325: { const n = u16(p); const pts = Array.from({ length: n }, (_, k) => pt(p + 2 + k * 4)); svg.shape(dc, poly(pts, fn === 0x0324), fn === 0x0324); break; }
      case 0x0538: { // POLYPOLYGON
        const nPolys = u16(p);
        let at = p + 2 + nPolys * 2;
        const d: string[] = [];
        for (let k = 0; k < nPolys; k++) { const cnt = u16(p + 2 + k * 2); d.push(poly(Array.from({ length: cnt }, (_, j) => pt(at + j * 4)), true)); at += cnt * 4; }
        svg.shape(dc, d.join(''), true);
        break;
      }
      case 0x0521: case 0x0a32: { // TEXTOUT / EXTTEXTOUT
        let x: number, y: number, text = '';
        if (fn === 0x0521) { const len = u16(p); for (let k = 0; k < len; k++) text += String.fromCharCode(bytes[p + 2 + k]); const at = p + 2 + len + (len & 1); y = i16(at); x = i16(at + 2); }
        else { y = i16(p); x = i16(p + 2); const len = u16(p + 4), opts = u16(p + 6); const at = p + 8 + (opts & 6 ? 8 : 0); for (let k = 0; k < len; k++) text += String.fromCharCode(bytes[at + k]); }
        if (!text.trim()) break;
        const ref = mapPt(dc, x, y);
        const fsz = dc.font.height;
        const anchor = (dc.textAlign & 6) === 6 ? 'middle' : (dc.textAlign & 6) === 2 ? 'end' : 'start';
        svg.parts.push(`<text x="${f2(ref[0])}" y="${f2(ref[1] + ((dc.textAlign & 24) === 24 ? 0 : fsz * 0.85))}" font-family="${esc(dc.font.face)}, Arial, sans-serif" font-size="${f2(fsz)}" font-weight="${dc.font.weight >= 600 ? 700 : 400}" text-anchor="${anchor}" fill="${dc.textColor}" xml:space="preserve">${esc(text)}</text>`);
        break;
      }
      case 0x0f43: case 0x0b41: { // STRETCHDIB / DIBSTRETCHBLT
        const stretchDib = fn === 0x0f43;
        const o = p + (stretchDib ? 6 : 4);
        const destH = i16(o + 8), destW = i16(o + 10), destY = i16(o + 12), destX = i16(o + 14);
        const dib = o + 16;
        const hdr = u32(dib);
        if (hdr >= 12 && hdr <= 124) {
          const bitCount = u16(dib + 14), clrUsed = hdr >= 40 ? u32(dib + 32) : 0;
          const colors = bitCount <= 8 ? (clrUsed || 1 << bitCount) : (hdr >= 40 && u32(dib + 16) === 3 ? 3 : 0);
          const infoSize = hdr + colors * 4;
          const bmp = dibToBmp(bytes, dib, infoSize, dib + infoSize, off + size - (dib + infoSize));
          const a = mapPt(dc, destX, destY), b = mapPt(dc, destX + destW, destY + destH);
          if (bmp) svg.parts.push(`<image x="${f2(Math.min(a[0], b[0]))}" y="${f2(Math.min(a[1], b[1]))}" width="${f2(Math.abs(b[0] - a[0]))}" height="${f2(Math.abs(b[1] - a[1]))}" preserveAspectRatio="none" href="data:image/bmp;base64,${bytesToBase64(bmp)}"/>`);
        }
        break;
      }
      default: break;
    }
    off += size;
  }
  if (!svg.parts.length) return null;
  // The picture's extent: the placeable header's box, else the window.
  const l = box.r ? box.l : dc.winOrg[0], t = box.b ? box.t : dc.winOrg[1];
  const w = box.r ? box.r - box.l : dc.winExt[0], h = box.b ? box.b - box.t : dc.winExt[1];
  const width = box.r ? (Math.abs(w) / box.inch) * 96 : Math.abs(w), height = box.b ? (Math.abs(h) / box.inch) * 96 : Math.abs(h);
  // WMF draws in logical units with window = viewport (mapMode anisotropic, identity), so the viewBox is the window.
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f2(l)} ${f2(t)} ${f2(Math.abs(w) || 1)} ${f2(Math.abs(h) || 1)}" width="${f2(width)}" height="${f2(height)}" preserveAspectRatio="none">${svg.parts.join('')}</svg>`, width, height };
}

/** EMF or WMF bytes → SVG bytes (null when it isn't a metafile or draws nothing). */
export function metafileToSvg(bytes: Uint8Array): Uint8Array | null {
  const r = isEmf(bytes) ? emfToSvg(bytes) : isWmf(bytes) ? wmfToSvg(bytes) : null;
  return r ? new TextEncoder().encode(r.svg) : null;
}
