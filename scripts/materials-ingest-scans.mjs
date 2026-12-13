// Ingest photo-scanned CC0 material sets (Poly Haven) into Plajah's own map format (playkit/materials/scans.ts).
// usage (repo root): node scripts/materials-ingest-scans.mjs [id ...]
// For each entry of playkit/materials/scans.json it downloads the 2K colour, OpenGL normal and ARM maps (cached in
// D:/plajah-tmp/scans-src), and writes playkit/materials/scans/<id>.albedo.webp, .normal.webp and .orm.webp
// (R = AO, G = roughness, B = metal, A = a tileable low-frequency macro variation for anti-tiling, 0.5 = neutral),
// plus scans/index.json with each set's real-world tile size, author, licence and source page.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve('playkit/materials'), OUT = path.join(ROOT, 'scans');
const CACHE = process.env.SCAN_CACHE || 'D:/plajah-tmp/scans-src';
const SRC_RES = '2k';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'scans.json'), 'utf8'));
const only = process.argv.slice(2);
const indexPath = path.join(OUT, 'index.json');
const index = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : {};

const getJson = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'plajah-asset-pipeline' } }); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
async function download(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 1000) return file;
  const r = await fetch(url, { headers: { 'User-Agent': 'plajah-asset-pipeline' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

/** Tileable value noise, two octaves (4 and 9 cells per tile), 0..1 around 0.5. */
function macro(size, seed) {
  const h = (x, y, c) => { let v = Math.imul(((x % c) + c) % c, 374761393) ^ Math.imul(((y % c) + c) % c, 668265263) ^ Math.imul(seed + c, 2246822519); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967295; };
  const s = (t) => t * t * (3 - 2 * t);
  const oct = (u, v, c) => { const x = u * c, y = v * c, xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const a = h(xi, yi, c), b = h(xi + 1, yi, c), cc = h(xi, yi + 1, c), d = h(xi + 1, yi + 1, c);
    return a + (b - a) * fx + (cc - a) * fy + (a - b - cc + d) * fx * fy; };
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size, v = y / size; out[y * size + x] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (oct(u, v, 4) - 0.5) * 0.7 + (oct(u, v, 9) - 0.5) * 0.3))); }
  return out;
}

for (const [id, asset] of Object.entries(manifest)) {
  if (id.startsWith('_') || (only.length && !only.includes(id))) continue;
  const t0 = Date.now();
  const [files, info] = await Promise.all([getJson(`https://api.polyhaven.com/files/${asset}`), getJson(`https://api.polyhaven.com/info/${asset}`)]);
  // stored at ~500 px/m like the code-made sets: 1K for tiles up to 2.2 m, 2K above
  const dims = (info.dimensions ?? [2000, 2000]).map((d) => Math.round(d) / 1000), SIZE = dims[0] <= 2.2 ? 1024 : 2048;
  const pick = (k) => files[k][SRC_RES].jpg ?? files[k][SRC_RES].png;
  const [diff, nor, arm] = await Promise.all(['Diffuse', 'nor_gl', 'arm'].map((k) => download(pick(k).url, path.join(CACHE, `${asset}_${k}_${SRC_RES}.${pick(k).url.split('.').pop()}`))));
  await sharp(diff).resize(SIZE, SIZE).webp({ quality: 84 }).toFile(path.join(OUT, `${id}.albedo.webp`));
  await sharp(nor).resize(SIZE, SIZE).webp({ quality: 85 }).toFile(path.join(OUT, `${id}.normal.webp`));
  const { data } = await sharp(arm).resize(SIZE, SIZE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const m = macro(SIZE, id.length * 7919), orm = Buffer.alloc(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) { orm[i * 4] = data[i * 3]; orm[i * 4 + 1] = data[i * 3 + 1]; orm[i * 4 + 2] = data[i * 3 + 2]; orm[i * 4 + 3] = m[i]; }
  await sharp(orm, { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: 85, alphaQuality: 80 }).toFile(path.join(OUT, `${id}.orm.webp`));
  index[id] = { asset, name: info.name, tile: dims, size: SIZE, authors: Object.keys(info.authors ?? {}), license: 'CC0', source: `https://polyhaven.com/a/${asset}` };
  const kb = ['albedo', 'normal', 'orm'].map((k) => Math.round(fs.statSync(path.join(OUT, `${id}.${k}.webp`)).size / 1024));
  console.log(`${id} ← ${asset} tile ${dims.join('×')} m · ${kb.join('+')} KB · ${Date.now() - t0} ms`);
}
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
