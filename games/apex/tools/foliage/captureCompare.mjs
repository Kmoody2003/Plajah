// games/apex/tools/foliage/captureCompare.mjs
//
// Captures locked visual comparison screenshots for Neon vegetation assets:
//   - Distances 10, 35, 90, 200 m in BOTH sun and rain (auto-selected LOD0..LOD3)
//   - Side views (0, 90, 180, 270 deg) for both conifer & deciduous (2x2 contact sheet)
//   - LOD0 (3D) vs LOD3 (8x8 impostor) side-by-side comparison
//   - Wind motion verification (t=0.0 vs t=1.3 vs t=2.6s pixel diff %)
//   - Texture & mip-coverage contact sheet
// Saves PNGs + comparison-report.json in games/apex/tools/foliage/captures/.
//
// Run: node games/apex/tools/foliage/captureCompare.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const genDir = path.resolve(here, '../../src/foliage/generated');
const outDir = path.join(here, 'captures');
fs.mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
};

function computePixelDiffFraction(bufA, bufB, threshold = 10) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  const n = Math.min(a.width * a.height, b.width * b.height);
  let changed = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(a.data[o] - b.data[o]), Math.abs(a.data[o + 1] - b.data[o + 1]), Math.abs(a.data[o + 2] - b.data[o + 2]));
    if (d > threshold) changed++;
  }
  return changed / n;
}

async function stitch2x2(paths, outPath, w = 640, h = 360) {
  const bufs = await Promise.all(paths.map((p) => sharp(p).resize(w, h).toBuffer()));
  await sharp({
    create: { width: w * 2, height: h * 2, channels: 4, background: { r: 16, g: 20, b: 24, alpha: 1 } },
  })
    .composite([
      { input: bufs[0], left: 0, top: 0 },
      { input: bufs[1], left: w, top: 0 },
      { input: bufs[2], left: 0, top: h },
      { input: bufs[3], left: w, top: h },
    ])
    .png()
    .toFile(outPath);
}

async function main() {
  const built = await esbuild.build({
    entryPoints: [path.join(here, 'compareEntry.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  const jsBuf = Buffer.from(built.outputFiles[0].contents);

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    if (u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end('<!doctype html><html><body><script type="module" src="/compare.js"></script></body></html>');
      return;
    }
    if (u.pathname === '/compare.js') {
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
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const errors = [];
  const report = { capturedAt: new Date().toISOString(), shots: [], windDiff: {}, errors };

  const browserExe = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find((p) => fs.existsSync(p));
  const browser = await chromium.launch({
    headless: true,
    ...(browserExe ? { executablePath: browserExe } : {}),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', (err) => errors.push(String(err)));

    const snap = async (name, query, width = 1280, height = 720) => {
      await page.setViewportSize({ width, height });
      await page.goto(`http://127.0.0.1:${port}/?${query}&w=${width}&h=${height}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__COMPARE_READY__), { timeout: 60000 });
      const info = await page.evaluate(() => window.__COMPARE_READY__);
      const file = path.join(outDir, name);
      const buf = await page.screenshot({ path: file });
      report.shots.push({ name, query, ...info });
      console.log(`  captured ${name}: tris=${info.triangles} draws=${info.calls} lods=${JSON.stringify(info.activeLods)}`);
      return buf;
    };

    // 1. Distances 10, 35, 90, 200 m in sun and rain (exact handoff matrix!)
    for (const weather of ['sun', 'rain']) {
      for (const dist of [10, 35, 90, 200]) {
        const lod = dist === 10 ? 0 : dist === 35 ? 1 : dist === 90 ? 2 : 3;
        await snap(`pair_${dist}m_${weather}.png`, `mode=pair&dist=${dist}&weather=${weather}&lod=${lod}`);
      }
    }

    // 2. Side views (0/90/180/270 deg) stitched 2x2 per species
    for (const sp of ['conifer', 'deciduous']) {
      const files = [];
      for (const yaw of [0, 90, 180, 270]) {
        const name = `_tmp_${sp}_${yaw}.png`;
        await snap(name, `mode=side&species=${sp}&weather=sun&yaw=${yaw}`, 640, 360);
        files.push(path.join(outDir, name));
      }
      await stitch2x2(files, path.join(outDir, `side_views_${sp}.png`), 640, 360);
      for (const f of files) fs.unlinkSync(f);
    }

    // 3. LOD0 3D vs LOD3 Impostor side-by-side (0 deg and 90 deg)
    await snap('lod0_vs_impostor_conifer.png', 'mode=impostor&species=conifer&weather=sun&yaw=0');
    await snap('lod0_vs_impostor_deciduous.png', 'mode=impostor&species=deciduous&weather=sun&yaw=90');

    // 4. Roadside layered forest grove (all 4 variants + 48 instanced outer-ring 8×8 impostors!)
    await snap('grove_sun.png', 'mode=grove&weather=sun&time=0.4');
    await snap('grove_rain.png', 'mode=grove&weather=rain&time=0.8');

    // 5. Wind animation delta check (t=0.0 vs t=1.3 vs t=2.6)
    const w0 = await snap('_tmp_wind_0.png', 'mode=wind&weather=sun&time=0');
    const w1 = await snap('_tmp_wind_1.png', 'mode=wind&weather=sun&time=1.3');
    const w2 = await snap('_tmp_wind_2.png', 'mode=wind&weather=sun&time=2.6');
    report.windDiff = {
      t0_vs_t1_3_pct: Number((computePixelDiffFraction(w0, w1, 8) * 100).toFixed(2)),
      t0_vs_t2_6_pct: Number((computePixelDiffFraction(w0, w2, 8) * 100).toFixed(2)),
    };
    console.log('  wind pixel diff:', report.windDiff);
    fs.renameSync(path.join(outDir, '_tmp_wind_0.png'), path.join(outDir, 'wind_t0.png'));
    fs.renameSync(path.join(outDir, '_tmp_wind_1.png'), path.join(outDir, 'wind_t1_3.png'));
    fs.unlinkSync(path.join(outDir, '_tmp_wind_2.png'));

    // 5. Textures & contact sheets
    await stitch2x2([
      path.join(genDir, 'textures/conifer_spray_col.png'),
      path.join(genDir, 'textures/deciduous_spray_col.png'),
      path.join(genDir, 'textures/conifer_bark_col.png'),
      path.join(genDir, 'textures/deciduous_bark_col.png'),
    ], path.join(outDir, 'textures_preview.png'), 512, 512);

    fs.writeFileSync(path.join(outDir, 'comparison-report.json'), JSON.stringify(report, null, 2));
    if (errors.length) console.warn('[captureCompare] Browser errors:', errors);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
