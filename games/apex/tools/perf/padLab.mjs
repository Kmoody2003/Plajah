// games/apex/tools/perf/padLab.mjs
//
// A simulated controller in the real game: how many frames, and ms, from moving the stick or the brake trigger to the wheels and the car answering.
//   node games/apex/tools/perf/padLab.mjs <tag> [query] [--raw]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'fps', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/pad', secs = Number(flags.secs ?? 22), PAIRS = (flags.pairs ?? 'shadow,probe').split(',');
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-pad-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  await ctx.addInitScript(() => { const pad = window.__pad = { id: 'Xbox Lab (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    navigator.getGamepads = () => [{ ...pad, timestamp: performance.now() }]; });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  if (!('raw' in flags)) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate(() => window.regionViewer.startDrive('ironport_grand_circuit'));
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
  await page.waitForFunction(() => !window.regionViewer.drive()?.lock || window.regionViewer.drive().lock <= 0, undefined, { timeout: 180000 });
  const run = (steer, brake) => page.evaluate(async ([steer, brake]) => {
    const R = window.regionViewer, P = window.__pad, P0 = window.coursePaths().ironport_grand_circuit, raf = () => new Promise((r) => requestAnimationFrame(r)), set = (i, v) => { P.buttons[i] = { pressed: v > 0.1, touched: v > 0, value: v }; };
    R.freeAt([P0[0].x, P0[0].z], [P0[1].x, P0[1].z]); await new Promise((r) => setTimeout(r, 2500)); set(7, 1); const t0 = performance.now();
    while (R.drive().ps.speedMps < 25 && performance.now() - t0 < 25000) await raf(); const v0 = R.drive().ps.speedMps; set(7, brake ? 0 : 0.4);
    if (!brake) for (let i = 0; i < 6; i++) await raf();
    // the change comes just before a frame, as a poll of the pad would see it
    const y0 = R.drive().ps.yaw, a = performance.now(), v1 = R.drive().ps.speedMps; P.axes[0] = steer; set(6, brake); const out = [];
    for (let i = 0; i < 12; i++) { await raf(); await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); const s = R.drive().ps; out.push([Math.round(performance.now() - a), +s.steerAngle.toFixed(3), +((s.yaw - y0) * 57.3).toFixed(1), +((v1 - s.speedMps) * 3.6).toFixed(1)]); }
    P.axes[0] = 0; set(6, 0); set(7, 0); return { kmh: Math.round(v0 * 3.6), 'ms, wheel, yaw deg, km/h lost': out };
  }, [steer, brake]);
  for (const [n, s, b] of [['stick right', 1, 0], ['stick half left', -0.5, 0], ['brake', 0, 1], ['brake and turn', 0.7, 0.7]]) say(n + ' ' + JSON.stringify(await run(s, b)));
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
