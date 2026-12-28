// playkit/world/compiler/blockCodec.ts
//
// PJWB: a compiled piece of world. The World Compiler runs a game's own builders once, ahead of time, and keeps what they decided (where each tree stands, how high the
// ground is there, which card it wears) as tables of columns, one block per layer and cell. A player's device reads the columns instead of working them out again.
//
// Every value comes back exactly as it went in, bit for bit: the compiled world must be the built world, not one like it. Each column picks the smallest of these that holds
// all its values exactly:
//   whole     whole numbers, or decimals with up to three places (2718.4 is kept as 27184 tenths), as differences from the row before
//   float32   values that are already single precision
//   float64   anything else
// Bytes are laid out plane by plane (all first bytes, then all second bytes), which is what lets the pack's gzip find the repeats. No three.js, no DOM: the builder (Node), the
// worker and the tests share this file, and so does every version of a game: browser, desktop, phone, headset.

export type Column = Float64Array | Float32Array | Int32Array | Uint32Array | Uint16Array | Uint8Array;
export interface Table { count: number; columns: Record<string, Column> }
export type Block = Record<string, Table>;

type Kind = 'whole' | 'f32' | 'f64';
interface ColumnHead { n: string; k: Kind; /** values are the whole number divided by this */ per?: number; /** bytes a value */ w: number; /** first value (whole) */ base?: number }
interface TableHead { n: string; count: number; cols: ColumnHead[] }

const MAGIC = 0x42574a50;                                                              // 'PJWB'
const VERSION = 1;
const zig = (v: number): number => (v >= 0 ? v * 2 : -v * 2 - 1), zag = (v: number): number => (v % 2 ? -(v + 1) / 2 : v / 2);

/** the divisor that turns every value into a whole number and back into exactly the same double; 0 when there is none */
function wholePer(col: ArrayLike<number>): number {
  search: for (const per of [1, 10, 100, 1000]) {
    for (let i = 0; i < col.length; i++) {
      const v = col[i], n = Math.round(v * per);
      if (!Number.isFinite(v) || Object.is(v, -0) || Math.abs(n) > 0x3fffffff || !Object.is(n / per, v)) continue search;
    }
    return per;
  }
  return 0;
}

function encodeColumn(n: string, col: ArrayLike<number>): { head: ColumnHead; bytes: Uint8Array } {
  const count = col.length, per = wholePer(col);
  if (per) {
    const base = count ? Math.round(col[0] * per) : 0, d = new Float64Array(count); let top = 0, last = base;
    for (let i = 0; i < count; i++) { const v = Math.round(col[i] * per); d[i] = zig(v - last); last = v; if (d[i] > top) top = d[i]; }
    const w = top < 0x100 ? 1 : top < 0x10000 ? 2 : top < 0x1000000 ? 3 : 4, bytes = new Uint8Array(count * w);
    for (let i = 0; i < count; i++) { let v = d[i]; for (let b = 0; b < w; b++) { bytes[b * count + i] = v % 256; v = Math.floor(v / 256); } }
    return { head: { n, k: 'whole', per, w, base }, bytes };
  }
  let single = true; for (let i = 0; i < count && single; i++) single = Object.is(Math.fround(col[i]), col[i]) || Number.isNaN(col[i]);
  const w = single ? 4 : 8, src = new Uint8Array((single ? Float32Array.from(col) : Float64Array.from(col)).buffer), bytes = new Uint8Array(src.length);
  for (let i = 0; i < count; i++) for (let b = 0; b < w; b++) bytes[b * count + i] = src[i * w + b];
  return { head: { n, k: single ? 'f32' : 'f64', w }, bytes };
}

export function encodeBlock(block: Record<string, { count: number; columns: Record<string, ArrayLike<number>> }>): Uint8Array {
  const heads: TableHead[] = [], parts: Uint8Array[] = []; let size = 0;
  for (const [n, t] of Object.entries(block)) {
    const cols: ColumnHead[] = [];
    for (const [cn, col] of Object.entries(t.columns)) {
      if (col.length !== t.count) throw new Error(`${n}.${cn}: ${col.length} values for ${t.count} rows`);
      const { head, bytes } = encodeColumn(cn, col); cols.push(head); parts.push(bytes); size += bytes.length;
    }
    heads.push({ n, count: t.count, cols });
  }
  const json = new TextEncoder().encode(JSON.stringify(heads)), out = new Uint8Array(12 + json.length + size), dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, VERSION, true); dv.setUint32(8, json.length, true); out.set(json, 12);
  let o = 12 + json.length; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function decodeBlock(bytes: Uint8Array): Block {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || dv.getUint32(0, true) !== MAGIC) throw new Error('not a world block');
  if (dv.getUint32(4, true) !== VERSION) throw new Error('world block version ' + dv.getUint32(4, true));
  const headLen = dv.getUint32(8, true), heads = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + headLen))) as TableHead[], out: Block = {};
  let o = 12 + headLen;
  for (const t of heads) {
    const columns: Record<string, Column> = {}, n = t.count;
    for (const c of t.cols) {
      if (o + n * c.w > bytes.length) throw new Error('world block cut short');
      if (c.k === 'whole') {
        const col = new Float64Array(n), per = c.per ?? 1; let v = c.base ?? 0;
        for (let i = 0; i < n; i++) { let d = 0; for (let b = c.w - 1; b >= 0; b--) d = d * 256 + bytes[o + b * n + i]; v += zag(d); col[i] = v / per; }
        columns[c.n] = col;
      } else {
        const raw = new Uint8Array(n * c.w); for (let b = 0; b < c.w; b++) for (let i = 0; i < n; i++) raw[i * c.w + b] = bytes[o + b * n + i];
        columns[c.n] = c.k === 'f32' ? new Float32Array(raw.buffer) : new Float64Array(raw.buffer);
      }
      o += n * c.w;
    }
    out[t.n] = { count: n, columns };
  }
  return out;
}

/** rows of numbers to a table: `names[i]` is what the i-th number of every row means. A missing number takes `fill` */
export function tableOf(rows: readonly (readonly (number | undefined)[])[], names: readonly string[], fill = 0): Table {
  const columns: Record<string, Column> = {};
  names.forEach((n, i) => { const c = new Float64Array(rows.length); for (let r = 0; r < rows.length; r++) c[r] = rows[r][i] ?? fill; columns[n] = c; });
  return { count: rows.length, columns };
}
