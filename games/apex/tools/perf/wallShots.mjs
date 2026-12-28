// games/apex/tools/perf/wallShots.mjs
//
// Building walls seen from the street, at film detail.
//   node games/apex/tools/perf/wallShots.mjs --url=<play folder> --outDir=<dir> [--tods=clear,golden,night] [--extra=&wallmat=0] [--views=<json>]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-walls'], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-walls'), { channel: 'chromium', viewport: { width: 1920, height: 1080 },
    timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&tier=high${flags.extra ?? ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return el.hidden || c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || el.offsetParent === null; }, undefined, { timeout: 400000 });
  say('booted');
  await page.evaluate(() => { const rv = window.regionViewer, P = window.coursePaths().ironport_grand_circuit.map((q) => q.x !== undefined ? { x: q.x, z: q.z } : { x: q[0], z: q.at(-1) });
    window.setTod?.('clear'); rv.wx.setWeather('clear', false, true); rv.freeAt([P[0].x, P[0].z], [P[1].x, P[1].z]); window.__m = { P }; });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 500000, polling: 2000 }).catch(() => say('build queue not finished'));
  await page.evaluate(() => { window.regionViewer.filmDetail?.(true); document.querySelectorAll('body > div').forEach((d) => { if (!d.querySelector('canvas') && getComputedStyle(d).position === 'fixed') d.style.visibility = 'hidden'; }); });
  // from the street: a: the place on the lap; side: turn to that side's wall; up: how high to look
  const views = JSON.parse(flags.views ?? '[{"f":0.02,"side":1,"up":4},{"f":0.12,"side":-1,"up":4},{"f":0.3,"side":0.5,"up":6},{"f":0.45,"side":-0.5,"up":6},{"f":0.66,"side":1,"up":4},{"f":0.8,"side":0.4,"up":8}]');
  for (const tod of (flags.tods ?? 'clear').split(',')) { await page.evaluate((t) => window.setTod(t), tod);
    for (const [k, v] of views.entries()) {
      await page.evaluate((v) => { const rv = window.regionViewer, { P } = window.__m, n = P.length, i = Math.floor((v.f ?? 0) * n), a = v.at ? { x: v.at[0], z: v.at[1] } : P[i], c = v.to ? { x: v.to[0], z: v.to[1] } : P[(i + 6) % n], h = (q) => (rv.meshH ? rv.meshH(q.x, q.z) : 0);
        const L = Math.hypot(c.x - a.x, c.z - a.z) || 1, dx = (c.x - a.x) / L, dz = (c.z - a.z) / L, s = v.side ?? 0, k = 1 - Math.abs(s), b = { x: a.x + (dx * k - dz * s) * 20, z: a.z + (dz * k + dx * s) * 20 };
        rv.freeAt([a.x, a.z], [c.x, c.z]); const y = h(a); rv.cam(a.x, y + 1.8, a.z, b.x, y + (v.up ?? 4), b.z); }, v);
      await page.waitForTimeout(2500);
      await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); return !b || b.pending + b.queued === 0; }, null, { timeout: 40e3 }).catch(() => say('builds still pending'));
      // frame time and the time until the graphics card is done with a frame (middle of 60)
      const cost = await page.evaluate(async () => { const q = window.regionViewer.renderer.backend.device?.queue, f = [], g = []; let l = 0; for (let i = 0; i < 60; i++) { const t = await new Promise(requestAnimationFrame); if (l) f.push(t - l); l = t; await new Promise((r) => setTimeout(r)); const s = performance.now(); await q?.onSubmittedWorkDone(); g.push(performance.now() - s); } const m = (x) => +x.sort((a, b) => a - b)[x.length >> 1].toFixed(1); return { frame: m(f), gpu: m(g) }; });
      await page.screenshot({ path: `${outDir}/${tod}-${k}.jpg`, type: 'jpeg', quality: 92, timeout: 60000 }); say(`${tod} ${k} ${JSON.stringify(cost)} tier ${await page.evaluate(() => JSON.stringify(window.regionViewer.perfTier?.() ?? ''))}`);
    } }
  if (errors.length) console.log('errors:', [...new Set(errors)].slice(0, 6));
} finally { await ctx?.close(); lock('release'); }
