// games/apex/tools/perf/woodsWhen.mjs: second by second after the splash, how many trees stand and how many frames were drawn. The menu is left alone (no drive).
//   node games/apex/tools/perf/woodsWhen.mjs [query] [--port=4393] [--secs=25]
import { execFileSync } from 'node:child_process'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'apex-woodswhen'], { stdio: 'ignore' }); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1600, height: 900 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(180000); page.on('pageerror', (e) => console.log('page error', e.message)); page.on('console', (m) => { if (/world pack/.test(m.text())) console.log(m.text().slice(0, 250)); });
  await page.addInitScript(() => { window.__log = []; let f = 0, up = 0, long = 0, last = performance.now(), sec = last; const tick = () => { const n = performance.now(); f++; long = Math.max(long, n - last); last = n; if (!up && window.regionViewer?.frameStats && !document.getElementById('bootStage')?.offsetParent) up = n;
    if (up && n - sec > 1000) { window.__log.push([+((n - up) / 1000).toFixed(1), f, Math.round(long), window.regionViewer.treesNear(0, 0, 40000).length]); sec = n; f = 0; long = 0; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}${flags.path ?? ""}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((s) => (window.__log.at(-1)?.[0] ?? 0) > s, Number(flags.secs ?? 25), { polling: 1000 });
  const r = await page.evaluate(() => ({ log: window.__log, marks: performance.getEntriesByType('mark').filter((m) => /woods|step|level/.test(m.name)).map((m) => [m.name, Math.round(m.startTime / 100) / 10]) }));
  console.log('s after splash, frames, longest frame ms, trees'); for (const l of r.log) console.log(l.join('\t')); console.log(JSON.stringify(r.marks));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
