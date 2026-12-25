// Era Clash 3D PJPK stream pack (?stream=1): record what the game loads, then build the pack from those traces.
//   node scripts/eraclash3d/streamPack.mjs            trace sea + village against :4352 (ERA_URL), then build
//   node scripts/eraclash3d/streamPack.mjs --build    build from the traces already recorded
// Traces and the pack go to D:/plajah-tmp/pjpk (PJPK_ERA_DIR); the dev servers serve the pack from there (vite.config.mjs).
// docs/era-clash-3d-playkit-adoption.md has the measurements.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const OUT = process.env.PJPK_ERA_DIR || 'D:/plajah-tmp/pjpk/era-clash-3d';
const TRACES = 'D:/plajah-tmp/pjpk/era-clash-3d-traces';
mkdirSync(TRACES, { recursive: true });
const base = process.env.ERA_URL ?? 'http://127.0.0.1:4352/';

if (!process.argv.includes('--build')) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu'] });
  try {
    for (const where of ['sea', 'village']) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
      await page.goto(`${base}?opening=0&trace=1${where === 'village' ? '&nosea' : ''}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
      await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done') && !!window.eraclash3d?.actions, null, { timeout: 900000, polling: 1000 });
      await page.evaluate(() => window.eraclash3d.begin());
      await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 300000, polling: 500 });
      if (where === 'village') await page.evaluate(() => window.eraclash3d.warp(10));
      await page.waitForTimeout(30000);
      const trace = await page.evaluate(() => window.__eraTrace.export());
      writeFileSync(`${TRACES}/${where}.json`, JSON.stringify(trace, null, 1));
      console.log(where, 'boot', trace.boot.length, 'files, cells', Object.keys(trace.cells).length, 'interactive', trace.interactiveMs, 'ms');
      await page.close();
    }
  } finally { await browser.close(); }
}

const traces = ['sea', 'village'].map((w) => `${TRACES}/${w}.json`).filter((f) => existsSync(f));
execFileSync('npx', ['tsx', 'scripts/games/buildStreamPack.ts', '--game', 'era-clash-3d', '--root', 'public',
  ...traces.flatMap((t) => ['--trace', t]), '--out', OUT, '--cls', 'web-desktop'], { stdio: 'inherit', shell: true });
