// A floor plan's worth of a laser scan or photogrammetry cloud: every point within a thin slice at one height,
// drawn as a sheet at true scale that slides under the drafting table like any scanned drawing. Reads LAS 1.0 to
// 1.4, LAZ, E57, PLY (text and binary) and XYZ, PTS or CSV text, a piece at a time, so a large scan never sits in memory.
import { openE57 } from './e57';
import { openLaz } from './laz';
export type CloudKind = 'las' | 'laz' | 'e57' | 'ply' | 'text';
export interface CloudInfo { kind: CloudKind; points: number; min: [number, number, number]; max: [number, number, number]; /** How many points lie in each of 200 equal steps of height. */ heights: number[]; /** Height of the lowest busy layer: usually the floor. */ floor: number }
export interface Slice { w: number; h: number; /** 0 is empty, 255 is dense. */ ink: Uint8Array; /** Cloud units per pixel. */ per: number; /** Cloud position of the top-left corner. */ left: number; top: number; used: number }
type Each = (x: number, y: number, z: number) => void;
const PIECE = 8 * 1024 * 1024;

async function records(file: Blob, from: number, size: number, count: number, each: (v: DataView, at: number) => void, tick?: (f: number) => void) {
  const step = Math.floor(PIECE / size) * size, end = Math.min(file.size, from + size * count);
  for (let at = from; at + size <= end; at += step) { const buf = await file.slice(at, Math.min(end, at + step)).arrayBuffer(), v = new DataView(buf); for (let o = 0; o + size <= buf.byteLength; o += size) each(v, o); tick?.((at - from) / Math.max(1, end - from)); }
}
async function lines(file: Blob, from: number, each: (l: string) => void, tick?: (f: number) => void) {
  const dec = new TextDecoder(); let rest = '';
  for (let at = from; at < file.size; at += PIECE) { const t = rest + dec.decode(await file.slice(at, at + PIECE).arrayBuffer(), { stream: at + PIECE < file.size }), cut = t.lastIndexOf('\n'); if (cut < 0) { rest = t; if (rest.length > 1e6) throw new Error('This does not look like a list of points.'); continue; } for (const l of t.slice(0, cut).split('\n')) each(l); rest = t.slice(cut + 1); tick?.(at / file.size); }
  if (rest.trim()) each(rest);
}
const SIZE: Record<string, number> = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
type Reader = { kind: CloudKind; run: (each: Each, tick?: (f: number) => void) => Promise<void> };

export async function openCloud(file: Blob, name: string): Promise<Reader> {
  const head = await file.slice(0, 65536).arrayBuffer(), v = new DataView(head), ascii = new TextDecoder('latin1').decode(head);
  if (ascii.startsWith('LASF')) {
    const format = v.getUint8(104), size = v.getUint16(105, true), start = v.getUint32(96, true), minor = v.getUint8(25);
    let count = v.getUint32(107, true); if (!count && minor >= 4) count = Number(v.getBigUint64(247, true)); const [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map(o => v.getFloat64(o, true));
    if (size < 12 || !(sx > 0) || !(sy > 0) || !(sz > 0)) throw new Error('This LAS file has a damaged header.');
    if (format & 0x80) return { kind: 'laz', run: await openLaz(file, { start, count, headSize: v.getUint16(94, true), notes: v.getUint32(100, true), scale: [sx, sy, sz], offset: [ox, oy, oz] }) };
    return { kind: 'las', run: (each, tick) => records(file, start, size, count, (d, o) => each(d.getInt32(o, true) * sx + ox, d.getInt32(o + 4, true) * sy + oy, d.getInt32(o + 8, true) * sz + oz), tick) };
  }
  if (ascii.startsWith('ASTM-E57')) return { kind: 'e57', run: await openE57(file) };
  if (ascii.startsWith('ply')) {
    const e = /end_header\r?\n/.exec(ascii); if (!e) throw new Error('This PLY file has no header we can read.'); const h = ascii.slice(0, e.index), start = e.index + e[0].length, fmt = /format (\S+)/.exec(h)?.[1], els = h.split(/\r?\nelement /).slice(1); if (!els[0]?.startsWith('vertex ')) throw new Error('This PLY file does not start with points.');
    const count = Number(els[0].split(/\s+/)[1]), props = [...els[0].matchAll(/property (\S+) (\S+)/g)].map(m => ({ type: m[1], name: m[2] })); if (props.some(p => !SIZE[p.type])) throw new Error('This PLY file keeps its points in a way we do not read.');
    const ix = ['x', 'y', 'z'].map(n => props.findIndex(p => p.name === n)); if (ix.some(i => i < 0)) throw new Error('This PLY file has no x, y and z.');
    if (fmt === 'ascii') return { kind: 'ply', run: (each, tick) => { let n = 0; return lines(file, start, l => { if (n++ >= count) return; const p = l.trim().split(/\s+/); each(+p[ix[0]], +p[ix[1]], +p[ix[2]]); }, tick); } };
    const le = fmt === 'binary_little_endian', off: number[] = []; let size = 0; for (const p of props) { off.push(size); size += SIZE[p.type]; } const get = ix.map(i => ({ o: off[i], wide: SIZE[props[i].type] === 8, float: /float|double/.test(props[i].type) })); if (get.some(g => !g.float)) throw new Error('This PLY file keeps its points in a way we do not read.');
    const read = (d: DataView, o: number, g: typeof get[0]) => (g.wide ? d.getFloat64(o + g.o, le) : d.getFloat32(o + g.o, le)); return { kind: 'ply', run: (each, tick) => records(file, start, size, count, (d, o) => each(read(d, o, get[0]), read(d, o, get[1]), read(d, o, get[2])), tick) };
  }
  if (!/\.(xyz|pts|txt|csv|asc)$/i.test(name)) throw new Error('Open a LAS, LAZ, E57, PLY, XYZ, PTS or CSV point cloud.');
  return { kind: 'text', run: (each, tick) => lines(file, 0, l => { const p = l.trim().split(/[\s,;]+/); if (p.length >= 3) { const x = +p[0], y = +p[1], z = +p[2]; if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && p[0] !== '') each(x, y, z); } }, tick) };
}

export async function surveyCloud(c: Reader, tick?: (f: number) => void): Promise<CloudInfo> {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity]; let points = 0;
  // Heights go into fine steps that double in size whenever a point falls outside them, so one pass is enough.
  let z0 = 0, step = 0.001; const bins = new Float64Array(4096);
  await c.run((x, y, z) => {
    if (!Number.isFinite(x + y + z)) return; if (!points++) z0 = z - step * 2048;
    if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z; if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
    let i = Math.floor((z - z0) / step); while (i < 0 || i >= 4096) { const low = i < 0, next = new Float64Array(4096); for (let k = 0; k < 4096; k++) next[low ? 2048 + (k >> 1) : k >> 1] += bins[k]; bins.set(next); if (low) z0 -= step * 4096; step *= 2; i = Math.floor((z - z0) / step); } bins[i]++;
  }, tick);
  if (!points) throw new Error('There are no points in this file.');
  const span = Math.max(1e-9, max[2] - min[2]), heights = new Array(200).fill(0) as number[]; for (let k = 0; k < 4096; k++) if (bins[k]) { const j = Math.floor((z0 + (k + 0.5) * step - min[2]) / span * 200); heights[Math.min(199, Math.max(0, j))] += bins[k]; }
  const busy = Math.max(...heights) * 0.35, f = heights.findIndex(n => n >= busy); return { kind: c.kind, points, min, max, heights, floor: min[2] + (Math.max(0, f) + 0.5) / 200 * span };
}
/** Points from z - thick/2 to z + thick/2, darker where there are more. */
export async function sliceCloud(c: Reader, info: CloudInfo, z: number, thick: number, tick?: (f: number) => void, most = 4096): Promise<Slice> {
  const wide = Math.max(1e-6, info.max[0] - info.min[0]), tall = Math.max(1e-6, info.max[1] - info.min[1]), per = Math.max(wide, tall) / (most - 8), w = Math.ceil(wide / per) + 8, h = Math.ceil(tall / per) + 8, left = info.min[0] - 4 * per, top = info.max[1] + 4 * per, n = new Uint16Array(w * h), lo = z - thick / 2, hi = z + thick / 2; let used = 0;
  await c.run((x, y, q) => { if (q < lo || q > hi) return; const i = Math.floor((x - left) / per), j = Math.floor((top - y) / per); if (i < 0 || j < 0 || i >= w || j >= h) return; const k = j * w + i; if (n[k] < 65535) n[k]++; used++; }, tick);
  if (!used) throw new Error('There are no points at that height. Try another.');
  // A wall is a dense line: scale by the busy pixels, not by the busiest one.
  const some: number[] = []; for (let i = 0, s = Math.max(1, Math.floor(n.length / 200_000)); i < n.length; i += s) if (n[i]) some.push(n[i]); some.sort((a, b) => a - b); const full = Math.max(2, some[Math.floor(some.length * 0.8)] ?? 2), ink = new Uint8Array(w * h); for (let i = 0; i < n.length; i++) if (n[i]) ink[i] = Math.min(255, 70 + Math.round(185 * n[i] / full));
  return { w, h, ink, per, left, top, used };
}
