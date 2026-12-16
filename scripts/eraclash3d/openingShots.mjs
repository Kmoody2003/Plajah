// Headless stills of every shot of Era Clash 3D's opening (games/era-clash-3d/src/opening.ts), from the dev server.
//   node node_modules/vite/bin/vite.js --config games/era-clash-3d/vite.config.mjs      (http://127.0.0.1:4340)
//   node scripts/eraclash3d/openingShots.mjs [outDir] [t=0.6] [query]
// Each shot is frozen at `t` of its length (eraclash3d.opening.still) and photographed after the world has run a
// moment under it. Chrome (channel) with WebGPU; temp profile on D:.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'games/era-clash-3d/review/opening';
const T = Number(process.argv[3] ?? 0.6);
const query = process.argv[4] ?? 'hour=19.4&sky=cloudy&season=spring&q=high';
const origin = process.env.EC3D_ORIGIN ?? 'http://127.0.0.1:4340';
fs.mkdirSync(out, { recursive: true });
const NAMES = ['peace', 'seam', 'harbour', 'seal', 'castle', 'letter', 'hawk', 'coast', 'ships', 'boat'];   // the prologue's four beats, then Sayo's six

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { const t = m.text(); if ((m.type() === 'error' || /opening|eraclash3d/i.test(t)) && !/Failed to load resource/.test(t) && !/DevTools/.test(t)) console.log('[page]', t.slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${origin}/?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
console.log('page open, loading…');
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.opening, null, { timeout: 300000 });
console.log('loaded');
await page.evaluate(() => { document.getElementById('story')?.classList.remove('on'); });
await page.waitForTimeout(2500);
console.log('starting the opening');
const counts = await page.evaluate(async () => { await window.eraclash3d.opening.still(0, 0, 0); return window.eraclash3d.opening.shotCounts; });
console.log('shots per beat', counts);
const only = process.env.EC3D_ONLY ? process.env.EC3D_ONLY.split(',').map(Number) : null;   // beats, 1-based
for (let b = 0; b < counts.length; b++) {
  if (only && !only.includes(b + 1)) continue;
  for (let s = 0; s < counts[b]; s++) {
    await page.evaluate(([b, s, t]) => window.eraclash3d.opening.still(b, s, t), [b, s, T]);
    await page.waitForTimeout(b === 1 ? 2500 : 4000);   // the far trees and the forest impostors settle
    // the game's own capture (the canvas after its post chain; the dev server writes games/era-clash-3d/review/<name>)
    const name = `opening-${b + 1}${String.fromCharCode(97 + s)}-${NAMES[b]}.jpg`;
    // the canvas reads back the last presented frame: let two frames present, then capture twice (the second is kept)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate((n) => window.eraclash3d.capture(n), name);
    await page.evaluate((n) => window.eraclash3d.capture(n), name);
    const src = path.join('games/era-clash-3d/review', name);
    if (path.resolve(out) !== path.resolve(path.dirname(src))) fs.copyFileSync(src, path.join(out, name));
    console.log('wrote', name);
  }
}
await browser.close();
