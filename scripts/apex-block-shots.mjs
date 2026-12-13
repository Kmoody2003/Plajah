// Street-level shots of the Ironport Grand Circuit on the RTX (real WebGPU, tier=high) for the asset pipeline A/B
// (docs/plajah-3d-asset-pipeline.md §6). Headless, muted.
// usage (repo root): APEX_URL=http://127.0.0.1:4391 [Q="&assetblock=1"] [IDX=120,400] node scripts/apex-block-shots.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
const out = process.argv[2]; fs.mkdirSync(out, {recursive: true});
const L = (...a) => { const s = new Date().toISOString().slice(11, 19) + ' ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); fs.appendFileSync(out + '/run.log', s + '\n'); };
const ctx = await chromium.launchPersistentContext(process.env.PROFILE_DIR || 'D:/plajah-tmp/assetgen/profile-wgpu', {channel: 'chromium', viewport: {width: 1920, height: 1080}, args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
let blockBuilt; const built = new Promise((r) => { blockBuilt = r; });
page.on('console', (m) => { const t = m.text(); if (/assetblock\] \d+ buildings|assetblock\] failed/.test(t)) blockBuilt(); if (/assetblock|error/i.test(t) && t.length < 4000) L('console', t); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4391') + '/region.html?renderer=webgpu&tier=high&telemetry=off' + (process.env.Q || ''), {timeout: 600000, waitUntil: 'commit'});
await page.waitForFunction(() => window.regionViewer && window.regionViewer.debug().cityPath?.length > 0, null, {timeout: 900000, polling: 1000});
L('loaded', await page.evaluate(() => ({webgpu: !!window.regionViewer.renderer.backend?.isWebGPUBackend, path: window.regionViewer.debug().cityPath.length})));
await page.evaluate(() => window.setTod('clear'));
await page.evaluate(() => window.regionViewer.startDrive('free'));
await page.waitForTimeout(25000);
// with ?assetblock=1, shoot only once the block is built (it can take a minute on a busy machine)
if (/assetblock=1/.test(process.env.Q || '')) { await Promise.race([built, page.waitForTimeout(300000)]); await page.waitForTimeout(25000); }      // + time for its shaders to compile
await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/skip/i.test(b.textContent || '')) b.click(); window.setTod('clear'); window.regionViewer.wx?.setWeather?.('clear', false, true); });
await page.addStyleTag({content: 'body > *:not(canvas):not(#app):not(#root) {visibility:hidden !important} canvas{visibility:visible !important} [class*="hud"],[class*="pt-"],[id*="hud"]{visibility:hidden !important}'}).catch(() => {});
const n = await page.evaluate(() => window.regionViewer.debug().cityPath.length);
const idx = (process.env.IDX ? process.env.IDX.split(',').map(Number) : [0.05, 0.2, 0.35, 0.5, 0.65, 0.8].map((f) => Math.floor(f * n)));
// camera 2 m up on the course, 1.4 m off the centreline, looking 40 m ahead (a chase-ish street view like the reference stills)
const setCam = (i) => page.evaluate((i) => {
  const R = window.regionViewer, P = R.debug().cityPath, N = P.length, a = P[i % N], b = P[(i + 12) % N];
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
  const cx = a.x + nx * 1.4, cz = a.z + nz * 1.4, gy = R.groundH(cx, cz, 1e4) ?? a.y ?? 0;
  const bx = b.x, bz = b.z, by = R.groundH(bx, bz, 1e4) ?? gy;
  R.cam(cx, gy + 2.2, cz, bx, by + 1.6, bz); return {x: Math.round(cx), z: Math.round(cz), y: Math.round(gy)};
}, i);
for (const i of idx) {
  const at = await setCam(i); await page.waitForTimeout(6000); await setCam(i); await page.waitForTimeout(1500);
  await page.screenshot({path: `${out}/gc-${String(i).padStart(4, '0')}.jpg`, quality: 88, timeout: 180000}); L('shot', i, at);
}
L('done'); await ctx.close();
