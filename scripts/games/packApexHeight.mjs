// Packs public/games/apex/region/height2.u16 (21.11 MB raw) into a lossless browser-native
// compressed twin: public/games/apex/region/height2.u16.dsgz (~7.0 MB, decoded via DecompressionStream('gzip')).
//
// Format inside the gzip stream (length = 2 * w * h bytes):
//   [0 .. N-1]    high bytes of zigzag(delta16)
//   [N .. 2*N-1]  low  bytes of zigzag(delta16)
// where delta16 = (u[i] - pred(x, y)) & 0xffff, pred = (left + top) >> 1 (for x>0,y>0), left (y=0), top (x=0), 0 (0,0).
//
// Usage: node scripts/games/packApexHeight.mjs
import fs from 'node:fs';
import zlib from 'node:zlib';

const META_PATH = 'public/games/apex/region/height2.json';
const RAW_PATH = 'public/games/apex/region/height2.u16';
const OUT_PATH = 'public/games/apex/region/height2.u16.dsgz';

const meta = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
const raw = fs.readFileSync(RAW_PATH);
const W = meta.w | 0;
const H = meta.h | 0;
const N = W * H;
if (raw.byteLength !== N * 2) {
  throw new Error(`height2.u16 byteLength ${raw.byteLength} !== ${N * 2} (${W}x${H})`);
}

const u = new Uint16Array(raw.buffer, raw.byteOffset, N);
const hi = Buffer.allocUnsafe(N);
const lo = Buffer.allocUnsafe(N);

for (let y = 0; y < H; y++) {
  const row = y * W;
  for (let x = 0; x < W; x++) {
    const i = row + x;
    const left = x > 0 ? u[i - 1] : 0;
    const top = y > 0 ? u[i - W] : 0;
    const pred = x > 0 && y > 0 ? ((left + top) >> 1) : (x > 0 ? left : top);
    const diff = (u[i] - pred) & 0xffff;
    const s = (diff << 16) >> 16; // signed 16-bit
    const zz = ((s << 1) ^ (s >> 31)) & 0xffff;
    hi[i] = zz >>> 8;
    lo[i] = zz & 0xff;
  }
}

const gz = zlib.gzipSync(Buffer.concat([hi, lo]), { level: 9 });
fs.writeFileSync(OUT_PATH + '.tmp', gz); fs.renameSync(OUT_PATH + '.tmp', OUT_PATH);   // swapped in: a running dev server can hold the old one open

// Round-trip verification (bit-for-bit lossless check)
const dec = zlib.gunzipSync(gz);
if (dec.byteLength !== N * 2) throw new Error('Round-trip size mismatch');
const out = new Uint16Array(N);
for (let y = 0; y < H; y++) {
  const row = y * W;
  for (let x = 0; x < W; x++) {
    const i = row + x;
    const zz = (dec[i] << 8) | dec[N + i];
    const s = (zz >>> 1) ^ -(zz & 1);
    const left = x > 0 ? out[i - 1] : 0;
    const top = y > 0 ? out[i - W] : 0;
    const pred = x > 0 && y > 0 ? ((left + top) >> 1) : (x > 0 ? left : top);
    out[i] = (pred + s) & 0xffff;
    if (out[i] !== u[i]) throw new Error(`Lossless mismatch at (${x},${y}): got ${out[i]}, want ${u[i]}`);
  }
}

console.log(
  `height2.u16 (${W}x${H}): ${(raw.byteLength / 1e6).toFixed(2)} MB -> height2.u16.dsgz ${(gz.byteLength / 1e6).toFixed(2)} MB (${((1 - gz.byteLength / raw.byteLength) * 100).toFixed(1)}% smaller, verified lossless)`
);
