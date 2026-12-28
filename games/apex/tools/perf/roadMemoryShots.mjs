// games/apex/tools/perf/roadMemoryShots.mjs
//
// What the road remembers, in pictures: the same bends with the memory hidden and shown, dry with the weekend's rubber down, and wet with a line
// swept by a field of cars. Also what it costs to keep.
//   node games/apex/tools/perf/roadMemoryShots.mjs --url=<play folder> --outDir=<dir>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-roadmem'], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-roadmem'), { channel: 'chromium', viewport: { width: 1920, height: 1080 },
    timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&tier=high`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return el.hidden || c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || el.offsetParent === null; }, undefined, { timeout: 400000 });
  say('booted');
  await page.evaluate(() => {
    const rv = window.regionViewer, P = window.coursePaths().ironport_grand_circuit.map((q) => q.x !== undefined ? { x: q.x, z: q.z } : { x: q[0], z: q.at(-1) }), n = P.length;
    window.setTod?.('clear'); rv.wx.setWeather('clear', false, true); rv.freeAt([P[0].x, P[0].z], [P[1].x, P[1].z]);
    const turn = (i) => { const a = P[(i - 3 + n) % n], b = P[i], c = P[(i + 3) % n]; let d = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    const line = P.map((p, i) => ({ ...p, load: Math.min(1, Math.max(...[0, 3, 6, 9, 12, 15].map((k) => turn((i + k) % n))) * 1.6) }));
    const bends = [...P.keys()].sort((a, b) => turn(b) - turn(a)), pick = []; for (const i of bends) if (pick.length < 2 && pick.every((j) => Math.abs(i - j) > n / 6)) pick.push(i);
    window.__m = { P, line, pick };
    const m = window.apexRoadMemory; m.clear(); const t = performance.now(); m.season(line, true); m.lay(); return performance.now() - t;
  }).then((ms) => say('rubber laid in ' + ms.toFixed(0) + ' ms'));
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 500000, polling: 2000 }).catch(() => say('build queue not finished'));
  const shoot = async (name) => { for (let k = 0; k < 2; k++) {
    await page.evaluate((k) => { const rv = window.regionViewer, { P, pick } = window.__m, n = P.length, a = P[(pick[k] - 7 + n) % n], b = P[(pick[k] + 1) % n], h = (q) => (rv.meshH ? rv.meshH(q.x, q.z) : rv.groundH(q.x, q.z)); rv.cam(a.x, h(a) + 3.2, a.z, b.x, h(b), b.z); }, k);
    await page.waitForTimeout(6000);
    await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); return !b || b.pending + b.queued === 0; }, null, { timeout: 120e3 }).catch(() => say('builds still pending'));
    for (const on of [1, 0]) { await page.evaluate((v) => { window.apexRoadMemory.shown.value = v; }, on); await page.waitForTimeout(1500); await page.screenshot({ path: `${outDir}/${name}-${k}-${on ? 'on' : 'off'}.png`, timeout: 60000 }); }
    await page.evaluate(() => { window.apexRoadMemory.shown.value = 1; }); say(`${name} ${k}`);
  } };
  await shoot('dry');
  await page.evaluate(() => window.regionViewer.wx.setWeather('rain', true, true));
  await page.waitForTimeout(45000);
  await page.evaluate(() => window.regionViewer.wx.setWeather('partly', true, true)); await page.waitForTimeout(5000);
  say('wet ' + await page.evaluate(() => window.regionViewer.wx.cur.wet.toFixed(2)));
  say('a field of 10 over the wet lap: ' + await page.evaluate(() => { const m = window.apexRoadMemory, { P } = window.__m, n = P.length, t = performance.now(); let s = 0;
    for (let car = 0; car < 10; car++) for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = (car % 4 - 1.5) * 0.22; for (let d = 0; d < L; d += 1.5) for (const w of [-0.8, 0.8]) { m.tyre(`s${car}${w}`, a.x + (b.x - a.x) * d / L - (b.z - a.z) / L * (w + o), a.z + (b.z - a.z) * d / L + (b.x - a.x) / L * (w + o), 0, 0.8, 0); s++; } }
    const ms = performance.now() - t; return `${s} contacts, ${(ms / s * 1000).toFixed(1)} us each, ` + JSON.stringify(m.ground.stats); }));
  await page.waitForTimeout(8000); await shoot('wet');
  if (errors.length) console.log('errors:', [...new Set(errors)].slice(0, 6));
} finally { await ctx?.close(); lock('release'); }
