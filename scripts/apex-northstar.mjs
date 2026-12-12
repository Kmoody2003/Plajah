// North-star scorecard shots (docs/apex-elohim/north-star.md): shoots Apex at the shots matched to the trailer reference frames,
// on the RTX (WebGPU, ?tier=high), measures frame time per shot, and runs the tone/detail check (scripts/apex-tone.mjs) against
// the paired reference frame in REF_DIR (untracked: docs/apex-elohim/north-star-ref/tNN.N.png).
// Headless and muted. One Apex page needs 2-4 GB of RAM: run one at a time.
// usage (repo root): APEX_URL=http://127.0.0.1:4377 node scripts/apex-northstar.mjs outDir [--only id,id] [--extra "&foo=1"] [--w 1920 --h 1080] [--ab]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import {toneStats, compare} from './apex-tone.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'north-star-shots'); fs.mkdirSync(out, {recursive: true});
const REF_DIR = path.resolve(process.env.REF_DIR || 'docs/apex-elohim/north-star-ref');
const W = +flag('--w', 1920), H = +flag('--h', 1080), only = flag('--only', '').split(',').filter(Boolean), EXTRA = flag('--extra', '');
const log = (...a) => { const s = [new Date().toISOString().slice(11, 19), ...a.map((x) => typeof x === 'string' ? x : JSON.stringify(x))].join(' '); console.log(s); try { fs.appendFileSync(path.join(out, 'run.log'), s + '\n'); } catch {} };

// scenery: [id, category, reference frame, tod, how to place the camera]
const SCENERY = [
  ['light-barn', 'lighting', 't33.5', 'golden', {ref: 'barn-silo'}],
  ['sky-farm', 'sky', 't39.5', 'clear', {ref: 'farm-s-curve'}],
  ['veg-bridge', 'vegetation', 't15.5', 'clear', {ref: 'covered-bridge'}],
  ['water-bridge', 'water', 't24.5', 'clear', {ref: 'covered-bridge'}],
  ['road-dune', 'roads', 't17.0', 'clear', {ref: 'dune-coast-road'}],
  ['aerial-cliff', 'sky', 't30.5', 'clear', {ref: 'cliff-road'}],
  ['veg-dune-circuit', 'vegetation', 't44.0', 'golden', {ref: 'dune-circuit'}],
];
// car shots, camera relative to the player car: [id, category, reference, tod, [right, up, forward] cam offset, [r,u,f] look-at offset]
const CAR = [
  ['car-front34', 'paint', 't36.5', 'golden', [2.9, 0.75, 3.6], [0, 0.55, 0.2]],
  ['car-rear34', 'model', 't38.0', 'golden', [-2.6, 0.55, -3.9], [0, 0.6, 0]],
  ['car-wheel', 'tyres', 't08.0', 'golden', [1.95, 0.42, 1.65], [0.85, 0.35, 1.35]],
  ['car-side-day', 'paint', 't15.5', 'clear', [4.6, 1.0, 0.4], [0, 0.6, 0]],
];
const want = (id) => !only.length || only.includes(id);
const AB = args.includes('--ab');                                                       // car shots twice per pose: live probe off, then on

// a persistent profile (PROFILE_DIR) keeps Dawn's compiled pipelines between runs: a fresh profile spends minutes compiling the world's shaders.
// channel 'chromium' = Chromium's new headless mode: Playwright's default headless shell cannot create a WebGPU device on Windows (dxil.dll
// fails to load), so three silently fell back to its WebGL2 backend there. env.webgpu below reads the live backend, not the renderer class.
const ctx = await chromium.launchPersistentContext(path.resolve(process.env.PROFILE_DIR || 'D:/plajah-tmp/northstar/profile-wgpu'), {channel: 'chromium', viewport: {width: W, height: H}, args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
  '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']});
const page = ctx.pages()[0] || await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.goto(`${process.env.APEX_URL || 'http://127.0.0.1:4377'}/region.html?renderer=webgpu&tier=high&telemetry=off${EXTRA}`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.refScenes, null, {timeout: 400000, polling: 1000});
const env = await page.evaluate(async () => {
  const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
  return {tier: window.regionViewer.perfTier(), webgpu: !!window.regionViewer.renderer.backend?.isWebGPUBackend, adapter: a?.info ? `${a.info.vendor} ${a.info.architecture}` : 'n/a', dpr: devicePixelRatio, ua: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]};
});
log('loaded', env);
await page.waitForTimeout(8000);
const hideUi = () => page.evaluate(() => {
  const c = window.regionViewer.renderer.domElement;
  for (const el of document.body.querySelectorAll('body > *')) if (!el.contains(c)) el.style.visibility = 'hidden';
  for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const s of p.children) if (!s.contains(c)) s.style.visibility = 'hidden';
  for (const el of document.querySelectorAll('[class^="pt-"], [class*=" pt-"]')) el.style.visibility = 'hidden';   // the playthrough coach card
});
// frame times from requestAnimationFrame: 120 frames or 25 s, whichever comes first
const frameMs = () => page.evaluate(() => new Promise((res) => { const t = []; const t0 = performance.now(); let last = t0; const done = () => { t.shift(); t.sort((a, b) => a - b); res({med: +(t[t.length >> 1] ?? -1).toFixed(2), p95: +(t[Math.floor(t.length * 0.95)] ?? -1).toFixed(2), n: t.length}); }; const f = (now) => { t.push(now - last); last = now; if (t.length < 120 && now - t0 < 25000) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); }));
// wait until pipeline compiles settle: 10 frames in a row under 60 ms (or give up after SETTLE_S, default 60 s)
const settle = (maxS = Number(process.env.SETTLE_S || 60)) => page.evaluate((maxS) => new Promise((res) => { const t0 = performance.now(); let last = t0, ok = 0; const f = (now) => { ok = now - last < 60 ? ok + 1 : 0; last = now; if (ok >= 10 || now - t0 > maxS * 1000) res(+((now - t0) / 1000).toFixed(1)); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), maxS);
const report = [];
const shoot = async (id, category, ref, extra = {}) => {
  await hideUi();
  const settleS = await settle(); log(id, 'settled after', settleS, 's');
  const ms = await frameMs();
  const seg = await page.evaluate(() => { const q = window.__seg; if (!q) return null; const med = (a) => { const b = a.slice(-120).sort((x, y) => x - y); return +(b[b.length >> 1] ?? 0).toFixed(2); }; return {sim: med(q.sim), mid: med(q.mid), cull: med(q.city), render: med(q.render)}; });
  const file = path.join(out, id + '.png');
  await page.screenshot({path: file, timeout: 60000});
  const row = {id, category, ref, frameMs: ms, cpuMs: seg, settleS, ...extra};
  const refFile = path.join(REF_DIR, ref + '.png');
  if (fs.existsSync(refFile)) { const r = await toneStats(refFile), a = await toneStats(file); Object.assign(row, {apex: a, refStats: r}, compare(r, a)); }
  report.push(row); fs.writeFileSync(path.join(out, 'report.partial.json'), JSON.stringify(report, null, 1)); log(id, JSON.stringify({ms, seg, tone: row.toneScore, detail: row.detailScore, d: row.deltas}));
};

log('cineJump'); await page.evaluate(() => window.cineJump?.(0));
for (const [id, cat, ref, tod, place] of SCENERY) {
  if (!want(id)) continue;
  log('place', id);
  await page.evaluate(([tod, sid]) => {
    window.setTod(tod); window.regionViewer.wx.setWeather('clear', false, true); window.clearRefLook?.();
    const R = window.regionViewer, s = window.refScenes.find((q) => q.id === sid), g = (x, z) => (s.rel ? R.groundH(x, z) : 0);
    R.cam(s.cam[0], s.cam[1] + g(s.cam[0], s.cam[2]), s.cam[2], s.at[0], s.at[1] + g(s.at[0], s.at[2]), s.at[2]);
  }, [tod, place.ref]);
  await page.waitForTimeout(9000);
  await shoot(id, cat, ref, {tod, scene: place.ref});
}

if (CAR.some(([id]) => want(id)) || want('chase')) {
  log('startDrive');
  await page.evaluate(() => { window.regionViewer.cam(); window.setTod('golden'); window.regionViewer.wx.setWeather('clear', false, true); window.regionViewer.startDrive('free'); });
  // the first-drive coach card: skip it (its buttons say "Skip" / "✕ Skip tips")
  const skipCoach = () => page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); for (const b of document.querySelectorAll('button')) if (/skip/i.test(b.textContent || '')) b.click(); });
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(1500); await skipCoach(); }
  // the live car probe (high tier, unless ?liveprobe=0) needs its pipelines warmed and a first full cube: wait for it (max 90 s)
  const probe = await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); const f = () => { const p = window.regionViewer.carProbe(); if (p?.texture) res({live: true, s: +((performance.now() - t0) / 1000).toFixed(1)}); else if (performance.now() - t0 > 90000) res({live: false}); else setTimeout(f, 500); }; f(); }));
  log('car probe', probe);
  // car shots first, parked where free roam spawns it (on the coastal highway); the camera sits in the car's own frame (+z = nose, +x = the car's left)
  for (const [id, cat, ref, tod, off, at] of CAR) {
    if (!want(id)) continue;
    await page.evaluate(([tod, off, at]) => {
      window.setTod(tod);
      const R = window.regionViewer, car = R.drive().car;
      car.updateMatrixWorld(true);
      const w = (o) => { const v = car.position.clone().set(o[0], o[1], o[2]); car.localToWorld(v); return [v.x, v.y, v.z]; };
      const c = w(off), a = w(at); R.cam(c[0], c[1], c[2], a[0], a[1], a[2]);
    }, [tod, off, at]);
    await page.waitForTimeout(4000);
    if (AB) {
      // same page, same frame: the live probe off (the old sky-only paint), then on (pillar 1); frame times for both
      await page.evaluate(() => window.regionViewer.liveProbe(false)); await page.waitForTimeout(2500);
      await shoot(id + '__off', cat, ref, {tod, liveProbe: false});
      await page.evaluate(() => window.regionViewer.liveProbe(true));
      await page.evaluate(() => new Promise((res) => { const t0 = performance.now(); const f = () => (window.regionViewer.carProbe()?.texture || performance.now() - t0 > 30000 ? res() : setTimeout(f, 250)); f(); }));
      await page.waitForTimeout(2500);
    }
    await shoot(id, cat, ref, {tod, liveProbe: AB ? true : undefined});
  }
  if (args.includes('--perf')) {
    // the probe's cost, interleaved in one page at the last car pose: off / on three times, 150 frames each; the best (lowest) median per mode
    // is the comparison (other processes on the machine only ever add time)
    const runs = {off: [], on: []};
    for (let k = 0; k < 6; k++) {
      const on = k % 2 === 1;
      await page.evaluate((on) => window.regionViewer.liveProbe(on), on);
      await page.waitForTimeout(3000);
      const ms = await frameMs();
      const seg = await page.evaluate(() => { const q = window.__seg; const med = (a) => { const b = a.slice(-120).sort((x, y) => x - y); return +(b[b.length >> 1] ?? 0).toFixed(2); }; return {render: med(q.render), total: med(q.sim.map((v, i) => v + q.mid[i] + q.city[i] + q.render[i]))}; });
      runs[on ? 'on' : 'off'].push({frame: ms.med, p95: ms.p95, ...seg});
      log('perf', on ? 'on ' : 'off', JSON.stringify({frame: ms.med, p95: ms.p95, ...seg}));
    }
    const best = (r, k) => Math.min(...r.map((x) => x[k]));
    const perf = {off: {frame: best(runs.off, 'frame'), cpu: best(runs.off, 'total'), render: best(runs.off, 'render')}, on: {frame: best(runs.on, 'frame'), cpu: best(runs.on, 'total'), render: best(runs.on, 'render')}, runs};
    report.push({id: 'perf-ab', perf}); log('perf best', JSON.stringify({off: perf.off, on: perf.on}));
    await page.evaluate(() => window.regionViewer.liveProbe(true));
  }
  if (want('chase')) {
    // full throttle down the coastal highway for the motion / post shot (chase camera)
    await page.evaluate(() => { window.regionViewer.cam(); window.setTod('golden'); });
    await skipCoach();
    await page.keyboard.down('KeyW'); await page.evaluate(() => window.regionViewer.keys.add('KeyW'));
    await page.waitForTimeout(7000);
    const v = await page.evaluate(() => window.regionViewer.drive()?.ps.forwardSpeed ?? 0);
    await shoot('chase-speed', 'post', 't41.0', {speedMs: +v.toFixed(1)});
    await page.keyboard.up('KeyW'); await page.evaluate(() => window.regionViewer.keys.clear());
  }
}
// a drive frame-time sample in the city: the heaviest common view on the high tier
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({env, size: [W, H], extra: EXTRA, report, errors: errors.slice(0, 20)}, null, 1));
log('errors', errors.length, errors.slice(0, 3));
await ctx.close();
