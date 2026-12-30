// Full-resolution archive sheets. The Library of Congress keeps its measured drawings as one-bit TIFF scans
// packed with CCITT Group 4 (ITU-T T.6), which no browser opens, so this reads them. A 14,000-pixel sheet is
// about 2 MB to download and 17 MB in memory. Runs in sheetWorker.ts; pure, so the tests run it too.

/** One bit per pixel, 1 = ink, rows padded to whole bytes, plus shrunk grey copies for zooming out. */
export interface Sheet { w: number; h: number; stride: number; bits: Uint8Array; dpi?: number; small?: { q4: Grey; q16: Grey } }
interface Grey { w: number; h: number; ink: Uint8Array }

const run = (s: string): Array<[string, number]> => s.split(' ').map((c, i) => [c, i]);
// Run-length codes from ITU-T T.4 tables 2 and 3: lengths 0 to 63, then multiples of 64.
const WHITE = run('00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100');
const BLACK = run('0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111');
const more = (s: string, from: number): Array<[string, number]> => s.split(' ').map((c, i) => [c, from + i * 64]);
const WHITE_BIG = more('11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011', 64);
const BLACK_BIG = more('0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101', 64);
const BOTH_BIG = more('00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111', 1792);

/** 13-bit lookup: every 13-bit window that starts with a code gives (value << 4 | code length). */
function table(codes: Array<[string, number]>): Int32Array {
  const t = new Int32Array(8192).fill(-1);
  for (const [code, value] of codes) { const n = code.length, base = parseInt(code, 2) << (13 - n); for (let i = 0; i < 1 << (13 - n); i++) t[base + i] = value << 4 | n; }
  return t;
}
const T_WHITE = table([...WHITE, ...WHITE_BIG, ...BOTH_BIG]), T_BLACK = table([...BLACK, ...BLACK_BIG, ...BOTH_BIG]);
const PASS = 7, HORIZ = 8;
// Vertical modes are stored as offset + 3 (0 to 6).
const T_MODE = (() => { const t = new Int32Array(128).fill(-1); for (const [c, v] of [['1', 3], ['011', 4], ['010', 2], ['000011', 5], ['000010', 1], ['0000011', 6], ['0000010', 0], ['0001', PASS], ['001', HORIZ]] as const) { const b = parseInt(c, 2) << (7 - c.length); for (let i = 0; i < 1 << (7 - c.length); i++) t[b + i] = v << 4 | c.length; } return t; })();

/** Unpack one Group 4 strip into `out`, starting at row `row0`. Returns the rows read before the end or damage. */
export function unpackG4(src: Uint8Array, w: number, rows: number, out: Uint8Array, stride: number, row0: number): number {
  let pos = 0, acc = 0, have = 0;
  const peek = (n: number) => { while (have < n) { acc = (acc << 8 | (pos < src.length ? src[pos] : 0)) & 0x7fffffff; pos++; have += 8; } return acc >>> (have - n) & ((1 << n) - 1); };
  const skip = (n: number) => { have -= n; acc &= (1 << have) - 1; };
  const length = (t: Int32Array) => { let sum = 0; for (;;) { const c = t[peek(13)]; if (c < 0) return -1; skip(c & 15); sum += c >> 4; if (c >> 4 < 64) return sum; } };
  // Where the colour changes, on the line above and on this one.
  let ref = new Int32Array(w + 4).fill(w), cur = new Int32Array(w + 4); let refN = 0;
  for (let y = 0; y < rows; y++) {
    let a0 = -1, black = 0, n = 0, k = 0;
    while (a0 < w) {
      const m = T_MODE[peek(7)]; if (m < 0 || pos > src.length + 8) return y;
      skip(m & 15); const mode = m >> 4;
      // b1: the first change on the line above, right of a0, to the other colour than the one we are in.
      k = Math.max(0, k - 2); if ((k & 1) !== black) k++;
      while (k < refN && ref[k] <= a0) k += 2;
      const b1 = k < refN ? ref[k] : w, b2 = k + 1 < refN ? ref[k + 1] : w;
      if (mode === PASS) { a0 = b2; continue; }
      if (mode === HORIZ) {
        const r1 = length(black ? T_BLACK : T_WHITE), r2 = length(black ? T_WHITE : T_BLACK); if (r1 < 0 || r2 < 0) return y;
        const s = Math.max(a0, 0); cur[n++] = Math.min(w, s + r1); cur[n++] = a0 = Math.min(w, s + r1 + r2); if (n > w) return y; continue;
      }
      a0 = b1 + mode - 3; if (a0 < 0 || a0 > w || n > w) return y; cur[n++] = a0; black ^= 1;
    }
    const at = (row0 + y) * stride;
    for (let i = 0; i < n; i += 2) {
      let x = cur[i]; const end = i + 1 < n ? cur[i + 1] : w; if (x >= end) continue;
      const b0 = x >> 3, b1 = end >> 3;
      if (b0 === b1) out[at + b0] |= (0xff >> (x & 7)) & ~(0xff >> (end & 7));
      else { out[at + b0] |= 0xff >> (x & 7); for (x = b0 + 1; x < b1; x++) out[at + x] = 0xff; if (end & 7) out[at + b1] |= ~(0xff >> (end & 7)) & 0xff; }
    }
    const t = ref; ref = cur; cur = t; refN = n;
  }
  return rows;
}

const MAX_PIXELS = 400_000_000;
export function readTiff(b: Uint8Array): Sheet {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49;
  if (b.length < 16 || !((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d)) || v.getUint16(2, le) !== 42) throw new Error('This is not a TIFF scan.');
  const ifd = v.getUint32(4, le), tags = new Map<number, number[]>(), count = v.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const p = ifd + 2 + i * 12, tag = v.getUint16(p, le), type = v.getUint16(p + 2, le), n = v.getUint32(p + 4, le), size = type === 3 ? 2 : type === 4 ? 4 : type === 5 ? 8 : 0;
    if (!size || n > 100_000) continue;
    const at = n * size <= 4 ? p + 8 : v.getUint32(p + 8, le);
    tags.set(tag, Array.from({ length: n }, (_, k) => (type === 3 ? v.getUint16(at + k * 2, le) : type === 4 ? v.getUint32(at + k * 4, le) : v.getUint32(at + k * 8, le) / (v.getUint32(at + k * 8 + 4, le) || 1))));
  }
  const one = (t: number, d = 0) => tags.get(t)?.[0] ?? d, w = one(256), h = one(257);
  if (one(259) !== 4 || one(258, 1) !== 1 || one(277, 1) !== 1) throw new Error('This scan is packed in a way the viewer cannot read yet.');
  if (!w || !h || w * h > MAX_PIXELS) throw new Error('This scan is too large to open here.');
  const stride = (w + 7) >> 3, bits = new Uint8Array(stride * h), rows = one(278, h), off = tags.get(273) ?? [], len = tags.get(279) ?? [], flip = one(266, 1) === 2;
  off.forEach((o, i) => {
    let s = b.subarray(o, o + (len[i] ?? 0)); if (flip) s = s.map(x => { x = (x & 0xf0) >> 4 | (x & 0x0f) << 4; x = (x & 0xcc) >> 2 | (x & 0x33) << 2; return (x & 0xaa) >> 1 | (x & 0x55) << 1; });
    unpackG4(s, w, Math.min(rows, h - i * rows), bits, stride, i * rows);
  });
  // Photometric 1 means the "black" runs are paper.
  if (one(262) === 1) for (let i = 0; i < bits.length; i++) bits[i] ^= 0xff;
  const unit = one(296, 2), dpi = one(282) * (unit === 3 ? 2.54 : 1);
  return { w, h, stride, bits, dpi: unit !== 1 && dpi >= 72 && dpi <= 2400 ? dpi : undefined };
}

const BITS4 = Uint8Array.from({ length: 16 }, (_, i) => (i & 1) + (i >> 1 & 1) + (i >> 2 & 1) + (i >> 3));
/** Shrunk copies, a quarter and a sixteenth of the size, holding how much ink is in each square. */
export function shrink(s: Sheet): NonNullable<Sheet['small']> {
  if (s.small) return s.small;
  const w = Math.ceil(s.w / 4), h = Math.ceil(s.h / 4), ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let r = 0; r < 4 && y * 4 + r < s.h; r++) {
    const from = (y * 4 + r) * s.stride, to = y * w;
    for (let x = 0; x < w; x++) { const v = s.bits[from + (x >> 1)]; ink[to + x] += BITS4[x & 1 ? v & 15 : v >> 4]; }
  }
  for (let i = 0; i < ink.length; i++) ink[i] = Math.min(255, ink[i] * 16);
  const w2 = Math.ceil(w / 4), h2 = Math.ceil(h / 4), ink2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { let sum = 0; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (y * 4 + r < h && x * 4 + c < w) sum += ink[(y * 4 + r) * w + x * 4 + c]; ink2[y * w2 + x] = sum >> 4; }
  return s.small = { q4: { w, h, ink }, q16: { w: w2, h: h2, ink: ink2 } };
}

/** Ink from 0 to 255 for a window of the sheet, drawn at outW by outH. Nothing outside the sheet has ink. */
export function windowInk(s: Sheet, x: number, y: number, w: number, h: number, outW: number, outH: number): Uint8Array {
  const out = new Uint8Array(outW * outH), step = w / outW, small = step >= 4 ? shrink(s) : null, level = !small ? 1 : step >= 16 ? 16 : 4, g = small && (level === 16 ? small.q16 : small.q4);
  const W = g ? g.w : s.w, H = g ? g.h : s.h, sx = w / outW / level, sy = h / outH / level, x0 = x / level, y0 = y / level;
  for (let j = 0; j < outH; j++) {
    const ya = Math.floor(y0 + j * sy), yb = Math.max(ya + 1, Math.floor(y0 + (j + 1) * sy));
    for (let i = 0; i < outW; i++) {
      const xa = Math.floor(x0 + i * sx), xb = Math.max(xa + 1, Math.floor(x0 + (i + 1) * sx)); let sum = 0;
      for (let yy = Math.max(0, ya); yy < yb && yy < H; yy++) for (let xx = Math.max(0, xa); xx < xb && xx < W; xx++) sum += g ? g.ink[yy * W + xx] : (s.bits[yy * s.stride + (xx >> 3)] >> (7 - (xx & 7)) & 1) * 255;
      out[j * outW + i] = sum / ((yb - ya) * (xb - xa));
    }
  }
  return out;
}
