// Bake the Apex asset block's irradiance probes and save them for games/apex/src/probeGrid.ts.
// usage (repo root, apex dev server running): APEX_URL=http://127.0.0.1:4391 node scripts/apex-bake-probes.mjs
// writes games/apex/probes/<name>.probes.json + .bin (format: playkit/lighting/probeBake.ts)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('games/apex/probes'); fs.mkdirSync(outDir, { recursive: true });
const L = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ctx = await chromium.launchPersistentContext(process.env.PROFILE_DIR || 'D:/plajah-tmp/assetgen/profile-wgpu', { channel: 'chromium', viewport: { width: 1280, height: 720 }, args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on('console', (m) => { const t = m.text(); if (/assetblock|probes/i.test(t) && t.length < 600) L('console', t); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4391') + '/region.html?renderer=webgpu&tier=high&telemetry=off&assetblock=1&bakeprobes=1' + (process.env.Q || ''), { timeout: 600000, waitUntil: 'commit' });
await page.waitForFunction(() => window.regionViewer && window.regionViewer.debug().cityPath?.length > 0, null, { timeout: 900000, polling: 1000 });
await page.evaluate(() => window.setTod?.('clear'));
await page.evaluate(() => window.regionViewer.startDrive('free'));
await page.waitForFunction(() => !!window.__apexProbeBake, null, { timeout: 1500000, polling: 2000 });
const r = await page.evaluate(() => window.__apexProbeBake);
fs.writeFileSync(path.join(outDir, `${r.name}.probes.json`), JSON.stringify(r.json, null, 2) + '\n');
fs.writeFileSync(path.join(outDir, `${r.name}.probes.bin`), Buffer.from(r.b64, 'base64'));
// the block list the loader reads (games/apex/src/probeGrid.ts)
const idx = path.join(outDir, 'index.json'), list = fs.existsSync(idx) ? JSON.parse(fs.readFileSync(idx, 'utf8')) : { blocks: [] };
if (!list.blocks.includes(r.name)) list.blocks.push(r.name);
fs.writeFileSync(idx, JSON.stringify(list, null, 2) + '\n');
L('saved', r.name, JSON.stringify(r.stats), JSON.stringify(r.json.dims));
await ctx.close();
