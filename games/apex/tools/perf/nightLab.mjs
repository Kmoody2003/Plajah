// games/apex/tools/perf/nightLab.mjs
//
// Pictures of a race in the dark: on the course, then in its tunnel (the car is set down 60 m before the portal at speed), with what the lights are doing.
//   node games/apex/tools/perf/nightLab.mjs <tag> [query] [--raw] [--course=great_lakes_cliff_raceway] [--tod=night|dusk|sunset]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'fps', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const C = flags.course ?? 'great_lakes_cliff_raceway', TOD = flags.tod ?? 'night';
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/night', secs = Number(flags.secs ?? 22), PAIRS = (flags.pairs ?? 'shadow,probe').split(',');
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-night-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  if (flags.wx) await page.addInitScript((w) => { try { localStorage.setItem('apex.wx', w); } catch { /* blocked */ } }, flags.wx);
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  const broken = await page.waitForSelector('vite-error-overlay', { state: 'attached', timeout: 20000 }).then((h) => h.evaluate((e) => e.shadowRoot?.textContent?.slice(0, 600)), () => null);
  if (broken) throw new Error('the game does not build: ' + broken);
  await page.waitForFunction((C) => Boolean(window.regionViewer?.frameStats && window.coursePaths?.()[C]?.length && !document.getElementById('bootStage')?.offsetParent), C, { timeout: 600000, polling: 500 });
  if (!('raw' in flags)) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate(([C, T]) => { window.setTod(T); window.regionViewer.startDrive(C); }, [C, TOD]);
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
  await page.evaluate((C) => {
    const R = window.regionViewer, P = window.coursePaths()[C], n = P.length, K = R.keys, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), st = { i: -1 };
    window.__crash = false;
    window.__ap = setInterval(() => {
      const d = R.drive(); if (!d || window.replay.active) return;
      const ps = d.ps, p = ps.pos;
      if (window.__crash) { K.delete('KeyA'); K.add('KeyD'); K.add('KeyW'); return; }
      let bd = 1e18, a = st.i < 0 ? 0 : -10, b = st.i < 0 ? n : 80, best = 0; for (let k = a; k < b; k++) { const j = (((st.i < 0 ? 0 : st.i) + k) % n + n) % n, q = (P[j].x - p.x) ** 2 + (P[j].z - p.z) ** 2; if (q < bd) { bd = q; best = j; } } st.i = best;
      const v = Math.abs(ps.forwardSpeed), l = (st.i + 3 + Math.round(v * 0.2)) % n, e = wrap(Math.atan2(P[l].x - p.x, P[l].z - p.z) - ps.yaw);
      for (const k of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) K.delete(k);
      if (e > 0.03) K.add('KeyA'); else if (e < -0.03) K.add('KeyD');
      if (v < (Math.abs(e) > 0.3 ? 14 : 34)) K.add('KeyW');
    }, 16);
  }, C);
  await page.waitForFunction(() => (window.regionViewer.drive()?.ps?.speedMps ?? 0) > 12, undefined, { timeout: 180000 }); await page.waitForTimeout(3000);
  const state = () => page.evaluate(() => { const R = window.regionViewer, d = R.drive(); return JSON.stringify({ d: R.drive()?.lock, kmh: Math.round(d.ps.speedMps * 3.6), pos: [d.ps.pos.x, d.ps.pos.y, d.ps.pos.z].map((v) => Math.round(v)), night: R.night?.() }); });
  for (let i = 0; i < 2; i++) { await page.screenshot({ path: path.join(outDir, `${tag}-road${i}.png`) }); say(await state()); await page.waitForTimeout(2500); }
  const at = await page.evaluate((C) => { const R = window.regionViewer, P = window.coursePaths()[C], t = R.night?.().tunnel; if (!t) return null; const n = P.length; let k = 0, bd = 1e18; P.forEach((q, i) => { const e = (q.x - t[0]) ** 2 + (q.z - t[1]) ** 2; if (e < bd) { bd = e; k = i; } });
    const a = P[k], b = P[(k + 3) % n], d = R.drive(), yaw = Math.atan2(b.x - a.x, b.z - a.z), v = 28; d.ps.pos.set(a.x, (a.y ?? d.ps.pos.y) + 0.6, a.z); d.ps.vel.set(Math.sin(yaw) * v, 0, Math.cos(yaw) * v); d.ps.yaw = yaw; d.ps.forwardSpeed = v; d.ps.speedMps = v; clearInterval(window.__ap); return [k, a]; }, C);
  say('tunnel ' + JSON.stringify(at));
  if (at) for (let i = 0; i < 3; i++) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${tag}-tunnel${i}.png`) }); say(await state()); }
  // --more=dusk,night:ironport_grand_circuit ... further looks without loading the game again; --js= runs in the page before each
  for (const m of (flags.more ?? '').split(',').filter(Boolean)) {
    const [tod, course] = m.split(':');
    await page.evaluate(([T, c]) => { window.setTod(T); if (c) { clearInterval(window.__ap); window.regionViewer.startDrive(c); } }, [tod, course]);
    await page.waitForTimeout(course ? 9000 : 4000); await page.screenshot({ path: path.join(outDir, `${tag}-${m.replace(':', '-')}.png`) }); say(m + ' ' + await state());
  }
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
