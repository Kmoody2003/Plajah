// Makes public/games/apex/tex/sky3_clear.jpg from sky2_clear.jpg.  node games/apex/tools/clearSkyPicture.mjs
// The photograph has its own sun, on the other side of the sky from the game's, and more sky where the ground should be: everything was lit blue from below.
// Here the photograph's sun is taken out (the game draws its own), the bright side is turned to the game's noon sun, and below the horizon lies sunlit ground.
import sharp from 'sharp';
const D = 'public/games/apex/tex/', L = Float32Array.from({ length: 256 }, (_, i) => { const x = i / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }), S = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const { data: a, info: { width: W, height: H, channels: C } } = await sharp(D + 'sky2_clear.jpg').raw().toBuffer({ resolveWithObject: true }), out = Buffer.alloc(W * H * 3), R = Math.PI / 180;
// the photograph's sun: the middle of its burnt-out patch
let sx = 0, sy = 0, n = 0; for (let y = 0; y < H * 0.42; y += 4) for (let x = 0; x < W; x += 4) { const i = (y * W + x) * C; if (a[i] > 250 && a[i + 1] > 250 && a[i + 2] > 250) { sx += x; sy += y; n++; } } sx /= n; sy /= n;
const sunEl = (0.5 - sy / H) * Math.PI, turn = Math.round((0.12 - sx / W) * W), GROUND = [0.36, 0.34, 0.28]; console.log('its sun', (sx / W).toFixed(3), (sunEl / R).toFixed(1) + ' degrees up');
// the sky a hand's breadth to its left and right, row by row, smoothed up and down: what stands in for the patch
const beside = Array.from({ length: H }, (_, y) => { const el = (0.5 - (y + 0.5) / H) * Math.PI, half = Math.min(0.24, 0.085 / Math.max(0.2, Math.cos(el))); return [half, ...[-1, 1].map((k) => { const c = [0, 0, 0]; for (let q = 0; q < 160; q++) { const x = Math.floor(sx + k * (half + q / 160 * 0.05) * W + W) % W, i = (y * W + x) * C; for (let j = 0; j < 3; j++) c[j] += L[a[i + j]] / 160; } return c; })]; });
const span = Math.round(H * 0.07), soft = beside.map((b, y) => [b[0], ...[1, 2].map((k) => { const c = [0, 0, 0]; let m = 0; for (let d = -span; d <= span; d += 3) { const w = Math.cos(d / span * Math.PI / 2), r = beside[Math.max(0, Math.min(Math.floor(H * 0.49), y + d))][k]; for (let j = 0; j < 3; j++) c[j] += r[j] * w; m += w; } return c.map((v) => v / m); })]);
for (let y = 0; y < H; y++) {
  const el = (0.5 - (y + 0.5) / H) * Math.PI, [half, ...side] = soft[y], below = sm(0.004, -0.05, el);
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * C; let dx = x - sx; if (dx > W / 2) dx -= W; if (dx < -W / 2) dx += W; const az = dx / W * 2 * Math.PI, away = Math.acos(Math.min(1, Math.sin(el) * Math.sin(sunEl) + Math.cos(el) * Math.cos(sunEl) * Math.cos(az))) / R;
    const gone = 1 - sm(9, 31, away), glow = 1 + 0.28 * Math.exp(-((away / 13) ** 2)), t = sm(-half, half, dx / W), o = (y * W + ((x + turn + W) % W)) * 3;
    for (let j = 0; j < 3; j++) { let v = L[a[i + j]]; v += ((side[0][j] * (1 - t) + side[1][j] * t) * glow - v) * gone; v = 0.95 * (v / 0.95) ** (1.45 - 0.45 * sm(0.62, 0.95, v)); /* the thin white veil taken off the blue, clouds left alone */ v += (GROUND[j] - v) * below; out[o + j] = S(v) + Math.random() - 0.5; }
  }
}
await sharp(out, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toFile(D + 'sky3_clear.jpg');
await sharp(D + 'sky3_clear.jpg').resize(1400).jpeg().toFile(process.argv[2] ?? 'D:/plajah-tmp/perf/day/sky3.jpg');
