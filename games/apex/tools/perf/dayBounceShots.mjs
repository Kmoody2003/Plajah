// games/apex/tools/perf/dayBounceShots.mjs
//
// Sunlight thrown back by streets and walls (src/dayBounce.ts), in pictures: the same streets with it off and on, and what a frame costs either way.
//   node games/apex/tools/perf/dayBounceShots.mjs --url=<play folder> --outDir=<dir>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-daybounce'], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-daybounce'), { channel: 'chromium', viewport: { width: 1920, height: 1080 },
    timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&tier=high`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return el.hidden || c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || el.offsetParent === null; }, undefined, { timeout: 400000 });
  say('booted');
  await page.evaluate(() => { const rv = window.regionViewer, P = window.coursePaths().ironport_grand_circuit.map((q) => q.x !== undefined ? { x: q.x, z: q.z } : { x: q[0], z: q.at(-1) });
    window.setTod?.('clear'); rv.wx.setWeather('clear', false, true); rv.freeAt([P[0].x, P[0].z], [P[1].x, P[1].z]); window.__m = { P }; });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 500000, polling: 2000 }).catch(() => say('build queue not finished'));
  const frames = (on) => page.evaluate((on) => new Promise((res) => { window.apexNightLight.enabled = on; const t = []; let p = 0; const f = (now) => { if (p) t.push(now - p); p = now; t.length < 50 ? requestAnimationFrame(f) : res(t.slice(8).sort((a, b) => a - b)[21]); }; requestAnimationFrame(f); }), on);
  // the city block looking along and across, then two places on the lap
  const views = [{ at: [7020.1, -15.9], to: [7007.2, 15.6] }, { at: [7007.2, 15.6], to: [7030, 0] }, { f: 0.12 }, { f: 0.66 }];
  for (const tod of (flags.tods ?? 'clear,golden').split(',')) { await page.evaluate((t) => window.setTod(t), tod);
    for (const [k, v] of views.entries()) {
      await page.evaluate((v) => { const rv = window.regionViewer, { P } = window.__m, n = P.length, i = Math.floor((v.f ?? 0) * n), a = v.at ? { x: v.at[0], z: v.at[1] } : P[i], b = v.to ? { x: v.to[0], z: v.to[1] } : P[(i + 6) % n], h = (q) => (rv.meshH ? rv.meshH(q.x, q.z) : rv.groundH(q.x, q.z));
        rv.freeAt([a.x, a.z], [b.x, b.z]);                                         // the light's grid follows the car, not the camera
        rv.cam(a.x, h(a) + 2.6, a.z, b.x, h(b) + 5, b.z); }, v);
      await page.waitForTimeout(6000);
      await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); return !b || b.pending + b.queued === 0; }, null, { timeout: 120e3 }).catch(() => say('builds still pending'));
      for (const on of [1, 0]) { await page.evaluate((v) => { window.apexNightLight.enabled = Boolean(v); }, on); await page.waitForTimeout(1500); await page.screenshot({ path: `${outDir}/${tod}-${k}-${on ? 'on' : 'off'}.png`, timeout: 60000 }); }
      const ms = { on: [], off: [] }; for (let r = 0; r < 3; r++) for (const on of r % 2 ? [false, true] : [true, false]) ms[on ? 'on' : 'off'].push(Math.round(await frames(on)));
      say(`${tod} ${k} frame ms ${JSON.stringify(ms)} ` + await page.evaluate(() => { const l = window.apexNightLight, f = l.field; l.enabled = true; let s = 0, m = 0; for (const v of f.grid) { if (v < 1e3) { s += v; } } for (let i = 0; i < f.grid.length; i += 20) m = Math.max(m, f.grid[i], f.grid[i + 16]); return JSON.stringify({ corner: [f.originX, f.originZ], on: l.nodes.on.value, waiting: f.waiting, tall: f.tall, most: +m.toFixed(2), sun: f.sun }); }));
    } }
  if (errors.length) console.log('errors:', [...new Set(errors)].slice(0, 6));
} finally { await ctx?.close(); lock('release'); }
