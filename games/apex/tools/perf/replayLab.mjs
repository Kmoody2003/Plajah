// games/apex/tools/perf/replayLab.mjs
//
// A race on the city circuit with a real wall hit in it, then its replay: frame times of both, the car's dents through the replay (clean at the
// start, back after the hit, all there again on exit), quality tier, shadow map detail at the car, and every jump the music makes.
//   node games/apex/tools/perf/replayLab.mjs <tag> [query] [--url=] [--outDir=] [--secs=22: race time before the hit] [--replay=30] [--ab: replay with parts switched off in turn]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'replay', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/replay', secs = Number(flags.secs ?? 22), repS = Number(flags.replay ?? 30);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-replay-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  await ctx.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'), log = window.__seeks = [];
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...d, set(v) { log.push({ at: Math.round(performance.now()), file: (this.src || '').split('/').pop(), from: +d.get.call(this).toFixed(2), to: +Number(v).toFixed(2) }); d.set.call(this, v); } });
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { log.push({ at: Math.round(performance.now()), play: (this.src || '').split('/').pop(), from: +d.get.call(this).toFixed(2), ended: this.ended }); return play.call(this); };
  });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate(() => window.regionViewer.startDrive('ironport_grand_circuit'));
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
  await page.evaluate(() => {
    // biggest vertex move of the player's shell from how it stood on the grid, cm; follows whichever meshes the car draws now
    const base = new Map(), kit = () => window.regionViewer.drive()?.car.userData.kit;
    window.__dent = () => { let m = 0, k = kit(); if (!k) return null; for (const b of k.bodyMeshes) { const a = b.geometry.attributes.position.array; let o = base.get(b.geometry); if (!o) { base.set(b.geometry, a.slice()); continue; } for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - o[i]); if (d > m) m = d; } } return +(m * 100).toFixed(1); };
    window.__shown = () => { const k = kit(); let on = 0, own = 0, car = window.regionViewer.drive()?.car; const set = new Set(k?.bodyMeshes ?? []); car?.traverse((o) => { if (!o.isLOD) return; const l = o.levels[o.getCurrentLevel?.() ?? 0]?.object; l?.traverse((m) => { if (!m.isMesh || m.userData.sharedShell || m.userData.lining) return; on++; if (set.has(m)) own++; }); }); return `${own}/${on}`; };
  });
  await page.waitForFunction(() => window.replay.n > 5, undefined, { timeout: 360000, polling: 500 });
  await page.evaluate(() => window.__dent());
  say('green ' + await page.evaluate(() => JSON.stringify({ dent: window.__dent(), shown: window.__shown(), model: window.regionViewer.drive().car.name })));
  await page.evaluate(() => {
    const R = window.regionViewer, P = window.coursePaths().ironport_grand_circuit, n = P.length, K = R.keys, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), st = { i: -1 };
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
    window.__time = () => { const S = window.__T = { t: [], on: true }; let last = 0, seen = -1; const I = window.regionViewer.renderer.info.render; const f = (now) => { if (!S.on) return; if (I.calls !== seen) { if (last) S.t.push(now - last); last = now; seen = I.calls; } requestAnimationFrame(f); };   /* drawn frames only: a replay may skip refreshes on purpose */ requestAnimationFrame(f); };
    window.__timed = () => { const S = window.__T; S.on = false; const t = S.t.slice().sort((a, b) => a - b), n = t.length; let j = 0; for (let i = 1; i < S.t.length; i++) j += Math.abs(S.t[i] - S.t[i - 1]);
      const q = window.__seg ?? {}, md = (a) => a?.length ? +[...a].slice(-n).sort((x, y) => x - y)[Math.min(a.length, n) >> 1].toFixed(1) : 0;
      return { fps: +(n / t.reduce((a, b) => a + b, 0) * 1000).toFixed(1), median: +t[n >> 1].toFixed(1), p95: +t[Math.floor(n * 0.95)].toFixed(1), worst: Math.round(t[n - 1]), unevenMs: +(j / n).toFixed(1), sim: md(q.sim), mid: md(q.mid), city: md(q.city), render: md(q.render), tier: window.perfTier, scale: window.govState?.renderScale }; };
  });
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.__time()); await page.waitForTimeout(secs * 1000);
  const out = { race: await page.evaluate(() => window.__timed()) }; say('race   ' + JSON.stringify(out.race));
  await page.screenshot({ path: path.join(outDir, tag + '-race.png') });
  await page.evaluate(() => { window.__crash = true; });
  await page.waitForFunction(() => (window.__dent() ?? 0) > 1, undefined, { timeout: 60000, polling: 100 }).catch(() => say('no dent made'));
  await page.waitForTimeout(3000);
  if ('rain' in flags) {
    await page.evaluate(() => window.regionViewer.wx.setWeather('storm', true)); await page.waitForTimeout(9000);
    for (const k of [1, 2, 3]) { await page.screenshot({ path: path.join(outDir, `${tag}-rain${k}.png`) }); await page.waitForTimeout(700); }
    await page.evaluate(() => window.regionViewer.wx.setWeather('clear', true)); await page.waitForTimeout(9000); await page.screenshot({ path: path.join(outDir, tag + '-rain-after.png') });
  }
  out.hit = await page.evaluate(() => { clearInterval(window.__ap); window.regionViewer.keys.clear(); return { dent: window.__dent(), len: +window.replay.length.toFixed(1), shown: window.__shown(), kmh: Math.round(window.regionViewer.drive().ps.speedMps * 3.6) }; });
  say('hit    ' + JSON.stringify(out.hit));
  await page.evaluate(() => { window.__seeks.length = 0; });
  const watch = async (label, s) => {
    await page.evaluate(() => { window.__time(); const L = window.__L = []; const R = window.regionViewer; clearInterval(window.__lw);
      window.__lw = setInterval(() => { const sh = R.shadows(), c = R.camera, car = R.drive().car; const d = c.position.distanceTo(car.position);
        L.push({ pt: +window.replay.pt.toFixed(1), dent: window.__dent(), own: window.__shown(), cam: Math.round(d), fov: Math.round(c.fov), shot: window.replay.getDiagnostics().activeShot, tier: window.perfTier, cm: +(sh?.heroTexelCm ?? 0).toFixed(1), reach: Math.round(sh?.forwardCoverageM ?? 0) }); }, 1000); });
    await page.waitForTimeout(s * 1000);
    const r = await page.evaluate(() => { clearInterval(window.__lw); return { ...window.__timed(), log: window.__L }; }); say(label + ' ' + JSON.stringify({ ...r, log: undefined })); return r;
  };
  say('replay ' + await page.evaluate(() => window.replay.start()));
  await page.waitForTimeout(300); out.atStart = await page.evaluate(() => window.__dent()); say('dent at the replay start: ' + out.atStart + ' cm');
  if ('ab' in flags) {
    await page.waitForTimeout(8000);
    for (const [name, on, off] of [['all', '', ''], ['no probe', 'const p=window.regionViewer.carProbe();p.__s=p.step;p.step=()=>false', 'const p=window.regionViewer.carProbe();p.step=p.__s'], ['all again', '', '']]) {
      await page.evaluate((c) => { window.replay.pt = 0; Function(c)(); }, on); await page.waitForTimeout(1000); (out.ab ??= {})[name] = await watch(name.padEnd(10), 12); await page.evaluate((c) => Function(c)(), off);
    }
  } else {
    out.replay = await watch('replay', repS / 2); for (const k of [1, 2, 3]) { await page.screenshot({ path: path.join(outDir, `${tag}-move${k}.png`) }); await page.waitForTimeout(1500); } await page.screenshot({ path: path.join(outDir, tag + '-replay.png') }); await page.evaluate(() => { window.replay.pt = Math.max(0, window.replay.length - 5); }); out.replay2 = await watch('replay end', repS / 2);
    for (const k of ['replay', 'replay2']) for (const l of out[k].log) console.log('   ' + JSON.stringify(l));
  }
  await page.evaluate(() => window.replay.stop()); await page.waitForTimeout(1500);
  out.after = await page.evaluate(() => ({ dent: window.__dent(), tier: window.perfTier })); say('after  ' + JSON.stringify(out.after));
  out.seeks = await page.evaluate(() => window.__seeks); console.log('music: ' + out.seeks.map((x) => JSON.stringify(x)).join('\n       '));
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 8)));
  fs.writeFileSync(path.join(outDir, tag + '.json'), JSON.stringify(out, null, 1));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
