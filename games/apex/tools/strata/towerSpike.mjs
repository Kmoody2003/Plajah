// games/apex/tools/strata/towerSpike.mjs
//
// Builds and captures the standalone Strata tower GPU submission spike via Chrome + SwiftShader.
// Tests far / mid / near / heatmap / seam / device-loss fallback cuts and probes WebGPU compute.
//
// Run: node games/apex/tools/strata/towerSpike.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, 'captures');
fs.mkdirSync(outDir, { recursive: true });

function runLock(action, name) {
  const lockScript = 'D:/plajah-tmp/browserlock/lock.mjs';
  if (!fs.existsSync(lockScript)) return false;
  execFileSync(process.execPath, [lockScript, action, name], { stdio: 'inherit' });
  return true;
}

async function main() {
  const built = await esbuild.build({
    entryPoints: [path.join(here, 'towerSpikeEntry.ts')],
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
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body><script type="module" src="/spike.js"></script></body></html>');
      return;
    }
    if (u.pathname === '/spike.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(jsBuf);
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const errors = [];
  const report = { capturedAt: new Date().toISOString(), shots: [], errors };

  const browserExe = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find((p) => fs.existsSync(p));
  const lockName = 'apex-strata-spike';
  let lockHeld = false;
  try {
    lockHeld = runLock('acquire', lockName);
  } catch (e) {
    console.warn('[towerSpike] lock acquire skipped:', e?.message ?? e);
  }
  const browser = await chromium.launch({
    headless: true,
    ...(browserExe ? { executablePath: browserExe } : {}),
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-unsafe-webgpu',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', (err) => errors.push(String(err)));

    for (const mode of ['far', 'mid', 'near', 'heatmap', 'seam', 'deviceloss']) {
      await page.goto(`http://127.0.0.1:${port}/?mode=${mode}&w=1280&h=720`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__STRATA_READY__), { timeout: 60000 });
      const info = await page.evaluate(() => window.__STRATA_READY__);
      const file = `tower_${mode}.png`;
      await page.screenshot({ path: path.join(outDir, file) });
      report.shots.push({ file, ...info });
      console.log(`  captured ${file}: clusters=${info.selectedClusters}/${info.totalClusters} tris=${info.totalTriangles} draws=${info.calls} fallback=${info.usedDeviceLossFallback} holes=${info.completeness.holes.length}`);
      if (mode === 'mid') console.log('  webgpu probe:', info.gpuProbe);
    }
    fs.writeFileSync(path.join(outDir, 'strata-spike-report.json'), JSON.stringify(report, null, 2));
    if (errors.length) console.warn('[towerSpike] Browser errors:', errors);
  } finally {
    await browser.close();
    server.close();
    if (lockHeld) {
      try { runLock('release', lockName); } catch (e) { console.warn('[towerSpike] lock release warning:', e); }
    }
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
