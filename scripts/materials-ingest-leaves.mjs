// Ingest photographed CC0 leaves (ambientCG leaf sets) into the `leaf` cluster atlas (playkit/materials scans).
// usage (repo root): node scripts/materials-ingest-leaves.mjs [LeafSetNNN ...]   (default: LeafSet024 LeafSet001)
//
// The tree grower (services/vegetation) uses `leaf` as a 4 × 4 atlas: each cell a spray of leaves on a twig rising
// from the bottom centre of the cell (texgen.ts leafAtlas). This script keeps that layout but builds it from real
// leaves:
//   1. download each set's 2K colour, opacity, OpenGL normal and roughness (cached in D:/plajah-tmp/scans-src/acg);
//   2. cut out each single leaf (connected regions of the opacity mask; the sets photograph leaves upright, stem down);
//   3. compose 16 sprays: leaves placed alternately along a twig and turned away from it, each with a small colour
//      shift, with the normal map's XY turned with the leaf.
// It writes scans/leaf.albedo.webp (RGB, transparent areas filled with leaf colour so mipmaps don't darken the
// edges), leaf.mask.webp (cut-out), leaf.normal.webp and leaf.orm.webp, plus the scans/index.json entry. The mask is
// its own file because the browser decodes RGBA through premultiplied canvases, which would blacken those fills.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const SETS = process.argv.slice(2).length ? process.argv.slice(2) : ['LeafSet024', 'LeafSet001'];
const CACHE = path.join(process.env.SCAN_CACHE || 'D:/plajah-tmp/scans-src', 'acg');
const OUT = path.resolve('playkit/materials/scans');
const S = 2048, CELL = S / 4;
fs.mkdirSync(CACHE, { recursive: true });

async function fetchSet(id) {
  const dir = path.join(CACHE, id), zip = path.join(CACHE, `${id}.zip`);
  if (!fs.existsSync(path.join(dir, `${id}_2K-PNG_Opacity.png`))) {
    if (!fs.existsSync(zip)) {
      const r = await fetch(`https://ambientcg.com/get?file=${id}_2K-PNG.zip`, { headers: { 'User-Agent': 'plajah-asset-pipeline' } });
      if (!r.ok) throw new Error(`${id}: ${r.status}`);
      fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    }
    fs.mkdirSync(dir, { recursive: true });
    // only the four maps we use (the zip also carries .blend/.usdc scene files, never opened)
    execFileSync('unzip', ['-oq', zip, ...['Color', 'Opacity', 'NormalGL', 'Roughness'].map((m) => `${id}_2K-PNG_${m}.png`), '-d', dir]);
  }
  const load = async (m, ch) => {
    const { data, info } = await sharp(path.join(dir, `${id}_2K-PNG_${m}.png`)).removeAlpha().toColourspace(ch === 1 ? 'b-w' : 'srgb').raw().toBuffer({ resolveWithObject: true });
    return { data, w: info.width, h: info.height, ch: info.channels };
  };
  return { id, color: await load('Color', 3), mask: await load('Opacity', 1), normal: await load('NormalGL', 3), rough: await load('Roughness', 1) };
}

/** Single leaves: connected regions of the mask (labelled on a 4× smaller grid), as crop boxes in full-size px. */
function cutLeaves(set) {
  const { w, h, data } = set.mask, k = 4, gw = Math.floor(w / k), gh = Math.floor(h / k);
  const on = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) on[y * gw + x] = data[(y * k + 2) * w + x * k + 2] > 100 ? 1 : 0;
  const lab = new Int32Array(gw * gh), boxes = [];
  let n = 0;
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || lab[i]) continue;
    n++; let x0 = gw, y0 = gh, x1 = 0, y1 = 0, area = 0;
    const st = [i]; lab[i] = n;
    while (st.length) {
      const j = st.pop(), x = j % gw, y = (j / gw) | 0; area++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const q = ny * gw + nx; if (on[q] && !lab[q]) { lab[q] = n; st.push(q); }
      }
    }
    if (area > 400) boxes.push({ x0: Math.max(0, x0 * k - 6), y0: Math.max(0, y0 * k - 6), x1: Math.min(w - 1, x1 * k + 6), y1: Math.min(h - 1, y1 * k + 6) });
  }
  return boxes.map((b) => ({ set, ...b, len: b.y1 - b.y0 }));
}

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const sets = [];
for (const id of SETS) sets.push(await fetchSet(id));
const leaves = sets.flatMap(cutLeaves);
console.log('leaves cut:', sets.map((s) => `${s.id} ${leaves.filter((l) => l.set === s).length}`).join(', '));

const alb = new Float32Array(S * S * 3), mask = new Uint8Array(S * S), nor = new Uint8Array(S * S * 3), rough = new Uint8Array(S * S).fill(160);
for (let i = 0; i < S * S; i++) { nor[i * 3] = 128; nor[i * 3 + 1] = 128; nor[i * 3 + 2] = 255; }
const twig = [74, 58, 42];

/** Draw one leaf: its stem at (px, py) in atlas px, axis turned `ang` from straight up, `len` px long. */
function stamp(L, px, py, ang, len, tint, shade, cx0, cy0) {
  const { set, x0, y0, x1, y1 } = L, sc = (y1 - y0) / len;          // source px per atlas px
  const ca = Math.cos(ang), sa = Math.sin(ang), wd = (x1 - x0) / sc, ht = len;
  const rx = Math.ceil(Math.hypot(wd, ht));
  const midx = (x0 + x1) / 2;
  for (let dy = -rx; dy <= rx; dy++) for (let dx = -rx; dx <= rx; dx++) {
    const X = Math.round(px + dx), Y = Math.round(py + dy);
    if (X < cx0 || Y < cy0 || X >= cx0 + CELL || Y >= cy0 + CELL) continue;      // stay inside the cell
    // into leaf space: u across, v up from the stem (image y grows down)
    const u = dx * ca + dy * sa, v = -(-dx * sa + dy * ca);
    const sx = Math.round(midx + u * sc), sy = Math.round(y1 - v * sc);
    if (sx < x0 || sx > x1 || sy < y0 || sy > y1) continue;
    const si = sy * set.mask.w + sx, a = set.mask.data[si] / 255;
    if (a < 0.02) continue;
    const di = Y * S + X;
    for (let c = 0; c < 3; c++) alb[di * 3 + c] = alb[di * 3 + c] * (1 - a) + Math.min(255, set.color.data[si * 3 + c] * tint[c] * shade) * a;
    mask[di] = Math.max(mask[di], Math.round(a * 255));
    // turn the tangent-space normal with the leaf (image y down: rotate XY by -ang in the GL convention)
    const nx = set.normal.data[si * 3] / 127.5 - 1, ny = set.normal.data[si * 3 + 1] / 127.5 - 1;
    const rxn = nx * ca + ny * sa, ryn = -nx * sa + ny * ca;
    nor[di * 3] = Math.round((rxn + 1) * 127.5 * a + nor[di * 3] * (1 - a));
    nor[di * 3 + 1] = Math.round((ryn + 1) * 127.5 * a + nor[di * 3 + 1] * (1 - a));
    nor[di * 3 + 2] = set.normal.data[si * 3 + 2];
    rough[di] = set.rough.data[si];
  }
}

for (let c = 0; c < 16; c++) {
  const R = rng(9001 + c * 131), cx0 = (c % 4) * CELL, cy0 = Math.floor(c / 4) * CELL;
  // twig from the bottom centre of the cell, leaning a little
  const ta = (R() - 0.5) * 0.6, bx = cx0 + CELL * (0.5 + (R() - 0.5) * 0.2), by = cy0 + CELL * 0.98;
  const tl = CELL * 0.72, n = 11 + Math.floor(R() * 6);
  for (let t = 0; t < tl; t += 0.5) {
    const x = bx + Math.sin(ta) * t, y = by - Math.cos(ta) * t, wdt = 3.2 * (1.2 - t / tl);
    for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) {
      if (ox * ox + oy * oy > wdt * wdt) continue;
      const X = Math.round(x + ox), Y = Math.round(y + oy); if (X < cx0 || X >= cx0 + CELL || Y < cy0 || Y >= cy0 + CELL) continue;
      const di = Y * S + X; for (let k = 0; k < 3; k++) alb[di * 3 + k] = twig[k]; mask[di] = 255; rough[di] = 210;
    }
  }
  // leaves alternate along the twig, crowding toward the tip; inner (earlier) ones a touch darker, drawn first
  const pool = leaves.filter((l) => (c % 2 ? l.set === sets[sets.length - 1] : l.set === sets[0]) || sets.length === 1);
  for (let i = 0; i < n; i++) {
    const t = 0.12 + 0.86 * (i / n) ** 0.75, side = i % 2 ? 1 : -1;
    const sx = bx + Math.sin(ta) * tl * t, sy = by - Math.cos(ta) * tl * t;
    const ang = ta + side * (0.45 + R() * 0.85) * (1 - t * 0.4) + (i === n - 1 ? -side * 0.6 : 0);
    const len = CELL * (0.3 + R() * 0.12 - t * 0.04);
    const L = pool[Math.floor(R() * pool.length)];
    const len2 = len * Math.min(1, Math.max(0.62, ((L.y1 - L.y0) / (L.x1 - L.x0)) * 0.62));      // broad leaves a bit smaller
    const hue = R() - 0.5, tint = [1 + hue * 0.12, 1 + (R() - 0.5) * 0.06, 1 - hue * 0.14];
    stamp(L, sx, sy, ang, len2, tint, 0.72 + 0.28 * t + (R() - 0.5) * 0.12, cx0, cy0);
  }
}

// fill the transparent area with the average leaf colour (soft edges in mipmaps instead of dark halos)
let sum = [0, 0, 0], cnt = 0;
for (let i = 0; i < S * S; i++) if (mask[i] > 200) { for (let k = 0; k < 3; k++) sum[k] += alb[i * 3 + k]; cnt++; }
const avg = sum.map((v) => v / Math.max(1, cnt));
const rgb = Buffer.alloc(S * S * 3), orm = Buffer.alloc(S * S * 4);
for (let i = 0; i < S * S; i++) {
  const a = mask[i] / 255;
  for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.round(alb[i * 3 + k] + avg[k] * (1 - a));
  orm[i * 4] = 255; orm[i * 4 + 1] = rough[i]; orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 128;
}
const raw = (buf, ch) => sharp(buf, { raw: { width: S, height: S, channels: ch } });
await raw(rgb, 3).webp({ quality: 88 }).toFile(path.join(OUT, 'leaf.albedo.webp'));
await raw(Buffer.from(mask), 1).toColourspace('b-w').webp({ quality: 92 }).toFile(path.join(OUT, 'leaf.mask.webp'));
await raw(Buffer.from(nor), 3).webp({ quality: 88 }).toFile(path.join(OUT, 'leaf.normal.webp'));
await raw(orm, 4).webp({ quality: 85, alphaQuality: 60 }).toFile(path.join(OUT, 'leaf.orm.webp'));

const indexPath = path.join(OUT, 'index.json'), index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
index.leaf = { asset: SETS.join('+'), name: `Leaf spray atlas from ambientCG ${SETS.join(', ')}`, tile: [1, 1], size: S, alpha: true, authors: ['ambientCG (Lennart Demes)'], license: 'CC0', source: SETS.map((s) => `https://ambientcg.com/view?id=${s}`).join(' ') };
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
const kb = ['albedo', 'mask', 'normal', 'orm'].map((m) => Math.round(fs.statSync(path.join(OUT, `leaf.${m}.webp`)).size / 1024));
console.log(`leaf atlas ${S}px · ${kb.join('+')} KB`);
