// games/apex/tools/foliage/bakeImpostors.mjs
//
// Headless WebGL2 offline multi-angle impostor baker (8×8 hemi-octahedral atlas,
// 1024×1024 albedo + alpha and 1024×1024 tree-local normal + alpha).
// Bundles bakeEntry.ts with esbuild, serves generated assets on 127.0.0.1:0,
// runs Playwright Chromium, dilates RGB into transparent texels to stop mip bleeding,
// records exact per-frame alpha coverage, and updates foliage-manifest.json.
//
// Run: node games/apex/tools/foliage/bakeImpostors.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const genDir = path.resolve(here, '../../src/foliage/generated');
const impDir = path.join(genDir, 'impostors');
fs.mkdirSync(impDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
};

function dilateRgb(data, w, h, passes = 6) {
  const out = new Uint8ClampedArray(data);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = out[i * 4 + 3] >= 128 ? 1 : 0;
  const nextRgb = new Uint8ClampedArray(w * h * 3);
  const nextMask = new Uint8Array(w * h);
  for (let p = 0; p < passes; p++) {
    nextMask.set(mask);
    let filled = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mask[idx]) {
          nextRgb[idx * 3] = out[idx * 4];
          nextRgb[idx * 3 + 1] = out[idx * 4 + 1];
          nextRgb[idx * 3 + 2] = out[idx * 4 + 2];
          continue;
        }
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
            const ni = ny * w + nx;
            if (mask[ni]) { r += out[ni * 4]; g += out[ni * 4 + 1]; b += out[ni * 4 + 2]; n++; }
          }
        }
        if (n > 0) {
          nextRgb[idx * 3] = Math.round(r / n);
          nextRgb[idx * 3 + 1] = Math.round(g / n);
          nextRgb[idx * 3 + 2] = Math.round(b / n);
          nextMask[idx] = 1;
          filled++;
        }
      }
    }
    for (let i = 0; i < w * h; i++) {
      if (nextMask[i] && !mask[i]) {
        out[i * 4] = nextRgb[i * 3];
        out[i * 4 + 1] = nextRgb[i * 3 + 1];
        out[i * 4 + 2] = nextRgb[i * 3 + 2];
      }
    }
    mask.set(nextMask);
    if (!filled) break;
  }
  return out;
}

function measureFrameCoverages(data, size, frames) {
  const cell = size / frames;
  const covs = [];
  for (let fj = 0; fj < frames; fj++) {
    for (let fi = 0; fi < frames; fi++) {
      let hit = 0;
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const idx = ((fj * cell + y) * size + (fi * cell + x)) * 4;
          if (data[idx + 3] >= 96) hit++;
        }
      }
      covs.push(Number((hit / (cell * cell)).toFixed(4)));
    }
  }
  return covs;
}

function writePng(filePath, data, w, h) {
  const png = new PNG({ width: w, height: h });
  png.data.set(data);
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

async function main() {
  const built = await esbuild.build({
    entryPoints: [path.join(here, 'bakeEntry.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  const jsBuf = Buffer.from(built.outputFiles[0].contents);
  const metaMap = new Map();
  const manifestPath = path.join(genDir, 'foliage-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    if (u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end('<!doctype html><html><body><script type="module" src="/bake.js"></script></body></html>');
      return;
    }
    if (u.pathname === '/bake.js') {
      res.writeHead(200, { 'Content-Type': MIME['.js'] });
      res.end(jsBuf);
      return;
    }
    if (u.pathname.startsWith('/gen/')) {
      const rel = decodeURIComponent(u.pathname.slice(5));
      const full = path.resolve(genDir, rel);
      if (!full.startsWith(genDir) || !fs.existsSync(full)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
      return;
    }
    const m = /^\/upload\/([^/]+)\/(albedo|normal)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const [, id, kind] = m;
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        const info = metaMap.get(id) ?? {};
        if (kind === 'albedo') {
          info.frames = Number(u.searchParams.get('frames'));
          info.atlasSize = Number(u.searchParams.get('size'));
          info.radius = Number(u.searchParams.get('radius'));
          info.centerY = Number(u.searchParams.get('centerY'));
          const dilated = dilateRgb(raw, info.atlasSize, info.atlasSize, 6);
          info.frameCoverages = measureFrameCoverages(dilated, info.atlasSize, info.frames);
          writePng(path.join(impDir, `${id}_impostor_col.png`), dilated, info.atlasSize, info.atlasSize);
        } else {
          const dilatedN = dilateRgb(raw, info.atlasSize, info.atlasSize, 4);
          writePng(path.join(impDir, `${id}_impostor_nrm.png`), dilatedN, info.atlasSize, info.atlasSize);
        }
        metaMap.set(id, info);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      });
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const errors = [];
  const browserExe = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find((p) => fs.existsSync(p));
  const browser = await chromium.launch({
    headless: true,
    ...(browserExe ? { executablePath: browserExe } : {}),
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });
  try {
    const page = await browser.newPage();
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__BAKE_DONE__), { timeout: 120000 });
    const done = await page.evaluate(() => window.__BAKE_DONE__);
    for (const v of manifest.variants) {
      const info = metaMap.get(v.id);
      if (!info) continue;
      const avg = info.frameCoverages.reduce((a, b) => a + b, 0) / info.frameCoverages.length;
      v.impostor = {
        level: 3,
        minDistanceM: v.lods[2].maxDistanceM,
        frames: info.frames,
        atlasSize: info.atlasSize,
        cellSize: info.atlasSize / info.frames,
        albedoFile: `impostors/${v.id}_impostor_col.png`,
        normalFile: `impostors/${v.id}_impostor_nrm.png`,
        radius: info.radius,
        centerY: info.centerY,
        triangleCount: 2,
        frameCoverages: info.frameCoverages,
        avgCoverage: Number(avg.toFixed(4)),
        dilatedRgb: true,
      };
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log('[bakeImpostors] Baked', done.length, '8x8 hemi-octahedral atlases (1024x1024)');
    for (const v of manifest.variants) {
      console.log(`  ${v.id}: R=${v.impostor.radius}m centerY=${v.impostor.centerY}m avgCov=${(v.impostor.avgCoverage * 100).toFixed(1)}%`);
    }
    if (errors.length) console.warn('[bakeImpostors] Browser errors:', errors);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
