// games/apex/tools/perf/fpsLab.mjs
//
// What a race frame costs and which switch buys it back: drives the car round the circuit, holds the quality level, and turns switches on and off in
// short alternating blocks of the same drive. Per block: frame time, the game thread's share, and how long the card needs to finish the frame.
//   node games/apex/tools/perf/fpsLab.mjs <tag> [query] [--pairs=shadow,probe] [--secs=2.5] [--profile] [--raw: do not wait for the build queue]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'fps', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/fps', secs = Number(flags.secs ?? 22), PAIRS = (flags.pairs ?? 'shadow,probe').split(',');
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-fps-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  if (!('raw' in flags)) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate((T) => { if (T) window.setTod(T); window.regionViewer.startDrive('ironport_grand_circuit'); }, flags.tod ?? '');
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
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
  });
  await page.waitForFunction(() => (window.regionViewer.drive()?.ps?.speedMps ?? 0) > 12, undefined, { timeout: 180000 }); await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const R = window.regionViewer, q = R.renderer.backend.device.queue, md = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
    window.__sw = { base: () => {}, night: (on) => { const l = R.scene.getObjectByName('night-radiance'); if (l) l.enabled = on; }, settled: (on) => { if (window.settledDraws) window.settledDraws.enabled = on; }, shadow: (on) => R.shadowEvery(on ? 1 : 3), probe: (on) => R.liveProbe(on), builds: (on) => R.asyncBuilds(on), freeze: (on) => R.freezeStatic(on), arena: (on) => R.arena(on), bundles: (on) => R.bundles(on),
      trees: (on) => R.scene.traverse((o) => { if (/tree|forest|veget|grass/i.test(o.name) && !o.isMesh) o.layers.mask = o.layers.mask, o.visible = on; }), post: (on) => { window.__webgpuPostDisabled = !on; } };
    const R0 = R; window.__block = (secs) => new Promise((res) => { const fr = [], gpu = [], js = [], dr = [], I = R.renderer.info.render, S = window.__seg; let last = 0; const end = performance.now() + secs * 1000;
      const f = (now) => { if (last) { fr.push(now - last); dr.push(I.drawCalls); const k = S.sim.length - 1; js.push(S.sim[k] + S.mid[k] + S.city[k] + S.render[k]); } last = now; const a = performance.now(); q.onSubmittedWorkDone().then(() => gpu.push(performance.now() - a)); if (a < end) requestAnimationFrame(f); else res({ fr, gpu, js, dr }); }; requestAnimationFrame(f); });
    window.__pair = async (name, secs, rounds) => { const out = { on: { fr: [], gpu: [], js: [], dr: [] }, off: { fr: [], gpu: [], js: [], dr: [] } };
      for (let r = 0; r < rounds; r++) for (const on of r % 2 ? [true, false] : [false, true]) { window.__sw[name](on); await window.__block(0.6); const b = await window.__block(secs); for (const k in b) out[on ? 'on' : 'off'][k].push(...b[k]); }
      window.__sw[name](true); const s = (o) => { const t = [...o.fr].sort((a, b) => a - b); return `frame ${md(o.fr).toFixed(1)} (95%: ${t[Math.floor(t.length * .95)].toFixed(0)}) thread ${md(o.js).toFixed(1)} draws ${md(o.dr)} card done after ${md(o.gpu).toFixed(1)}`; }; return `on: ${s(out.on)}   off: ${s(out.off)}`; };
  });
  const smi = () => { try { return execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu,clocks.gr,power.draw,memory.used,clocks_throttle_reasons.active', '--format=csv,noheader'], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  say('tier ' + await page.evaluate(() => { window.govOff = true; const s = window.regionViewer.frameStats(); return JSON.stringify([window.perfTier, s.scale, s.calls, s.triangles, innerWidth, devicePixelRatio, navigator.userAgent.match(/Chrome.[0-9]+/)?.[0]]); }) + ' card ' + smi());
  for (const n of PAIRS.filter(Boolean)) { const p = page.evaluate(([n, s, r]) => window.__pair(n, s, r), [n, Number(flags.secs ?? 2.5), Number(flags.rounds ?? 3)]); await page.waitForTimeout(6000); const c = smi(); say(n.padEnd(8) + ' ' + await p + '   card ' + c); }
  // --verify=<secs>: what the settled shortcut would skip runs in full, and whatever had changed after all is listed; then the share it skips
  if (flags.verify) say('settled ' + await page.evaluate(async (secs) => { const S = window.settledDraws; if (!S) return 'not installed'; const wait = (t) => new Promise((r) => setTimeout(r, t * 1000)), zero = () => { for (const k in S.counts) S.counts[k] = 0; };
    S.verify = true; S.wrong.clear(); zero(); await wait(secs); const seen = { ...S.counts }, wrong = [...S.wrong].sort((a, b) => b[1] - a[1]).slice(0, 20); S.verify = false; await wait(1); zero(); S.changes.why = new Map(); await wait(4); const why = [...S.changes.why].sort((a, b) => b[1] - a[1]).slice(0, 25); S.changes.why = null;
    const B = window.regionViewer.renderer.backend, dr = B.draw, keys = new Map(), mats = new Set(), states = new Set(), groups = {}; let n = 0, rest = 0, nodes = 0, bindN = 0;
    B.draw = function (ro, i) { n++; mats.add(ro.material); states.add(ro._nodeBuilderState); const r = ro.__pkSettled; if (r) { keys.set(r.key, (keys.get(r.key) ?? 0) + 1); nodes += r.key.nodes.length; } for (const g of ro._bindings) for (const b of g.bindings) { bindN++; rest += b._pkRest?.length ?? 0; } let o = ro.object; while (o.parent && o.parent !== window.regionViewer.scene) o = o.parent; const s = o.name || o.type; groups[s] = (groups[s] ?? 0) + 1; return dr.call(this, ro, i); };
    let f = 0; await new Promise((r) => { const g = () => (++f < 20 ? requestAnimationFrame(g) : r()); requestAnimationFrame(g); }); B.draw = dr;
    const shape = { perFrame: n / f, keys: keys.size, keysOfOne: [...keys.values()].filter((v) => v <= f).length, materials: mats.size, states: states.size, restPerDraw: rest / n, nodesPerDraw: nodes / n, bindingsPerDraw: bindN / n, groups: Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => [k, Math.round(v / f)]) };
    return JSON.stringify({ checked: seen, wrong, live: { ...S.counts }, why, shape, unsafe: [...S.unsafe] }); }, Number(flags.verify)));
  if ('profile' in flags) { const c = await ctx.newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start'); await page.waitForTimeout(10000); const { profile } = await c.send('Profiler.stop'); fs.writeFileSync(path.join(outDir, tag + '.cpuprofile'), JSON.stringify(profile)); }
  await page.screenshot({ path: path.join(outDir, tag + '.png') });
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
