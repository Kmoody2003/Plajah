// games/apex/tools/perf/driveShots.mjs
//
// Drive the player's car down the city circuit's first straight with the throttle held, as a player would: pictures from the chase camera on the
// way, and every frame's time, with what was going on in the frames that ran long (builds started, Plajah pages landed).
// Two drives: one straight away, while the rest of the world is still being built behind the player, and one after that queue is empty. Pictures
// are taken after the timing (a screenshot stalls the page). Build steps are listed by the longest single block of the game thread inside each.
//   node games/apex/tools/perf/driveShots.mjs <tag> [query] [--url=http://127.0.0.1:4333] [--outDir=D:/plajah-tmp/perf] [--secs=14] [--settled] [--profile: which functions each build step spends its time in, no drives]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'drive', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf', secs = Number(flags.secs ?? 14);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-drive-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer; return Boolean(v?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent); }, undefined, { timeout: 600000, polling: 1000 });
  // the profile runs from the moment the splash lifts: the first build steps are over before a car is on the road
  const cdp = 'profile' in flags ? await ctx.newCDPSession(page) : null; let at = 0;
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 2000 }); at = await page.evaluate(() => performance.now()); await cdp.send('Profiler.start'); }
  await page.waitForTimeout(4000);
  await page.evaluate(() => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit; rv.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]); });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()?.ps), undefined, { timeout: 600000 });
  say('driving');
  await page.bringToFront();
  const key = (t, c) => page.evaluate(([t, c]) => dispatchEvent(new KeyboardEvent(t, { code: c, key: c, bubbles: true, cancelable: true })), [t, c]);
  await page.evaluate(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); });
  const drive = async (label) => {
    await page.evaluate(() => {
      const p = window.coursePaths().ironport_grand_circuit, rv = window.regionViewer; rv.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]);
    });
    await page.waitForFunction(() => Boolean(window.regionViewer.drive()?.ps)); await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const rv = window.regionViewer, S = window.__drv = { t: [], on: true, slow: [], from: performance.now() }; let last = 0;
      const snap = () => { const b = rv.asyncBuilds?.() ?? {}, c = window.pjCity, g = c?.renderer.pages ?? {}; return { shaders: b.started ?? 0, shaderMs: b.startMs ?? 0, added: g.added ?? 0, removed: g.removed ?? 0, moved: g.moved ?? 0 }; };
      let a = snap();
      const f = (now) => { if (!S.on) return; if (last) { const dt = now - last, b = snap(); S.t.push(dt); if (dt > 60) S.slow.push({ at: Math.round(now), ms: Math.round(dt), kmh: Math.round((rv.drive()?.ps?.speedMps ?? 0) * 3.6), ...Object.fromEntries(Object.keys(b).map((k) => [k, Math.round(b[k] - a[k])])) }); a = b; } last = now; requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    await key('keydown', 'KeyW'); await page.waitForTimeout(secs * 1000); await key('keyup', 'KeyW');
    const r = await page.evaluate(() => {
      const S = window.__drv; S.on = false; const t = S.t.slice().sort((a, b) => a - b), n = t.length, sum = t.reduce((a, b) => a + b, 0), end = performance.now(), lt = window.__lt.filter((x) => x[0] >= S.from && x[0] < end);
      return { frames: n, fps: +(n / sum * 1000).toFixed(1), medianMs: +t[n >> 1].toFixed(1), p95Ms: +t[Math.floor(n * 0.95)].toFixed(1), p99Ms: +t[Math.floor(n * 0.99)].toFixed(1), worstMs: +t[n - 1].toFixed(1), over50: t.filter((x) => x > 50).length, over100: t.filter((x) => x > 100).length, longTasks: lt.length, longTaskMs: Math.round(lt.reduce((a, x) => a + x[1], 0)), slow: S.slow.sort((a, b) => b.ms - a.ms).slice(0, 14) }; });
    const { slow, ...head } = r; say(label + ' ' + JSON.stringify(head)); return r;
  };
  // on the straight and moving, whatever the drives ran into
  const picture = async () => {
    await page.evaluate(() => { const p = window.coursePaths().ironport_grand_circuit; window.regionViewer.freeAt([p[0].x, p[0].z], [p[1].x, p[1].z]); }); await page.waitForTimeout(3000);
    await key('keydown', 'KeyW'); await page.waitForFunction(() => (window.regionViewer.drive()?.ps?.speedMps ?? 0) > 33, undefined, { timeout: 60000 }).catch(() => say('never reached 120 km/h'));
    await page.screenshot({ path: path.join(outDir, `${tag}.png`) }); await key('keyup', 'KeyW');
  };
  if ('profile' in flags) {
    await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
    const { profile: P } = await cdp.send('Profiler.stop'), marks = await page.evaluate(() => performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')).map((x) => [x.name.slice(10), x.startTime]));
    fs.writeFileSync(path.join(outDir, tag + '.cpuprofile'), JSON.stringify(P));
    const by = new Map(P.nodes.map((n) => [n.id, n])), par = new Map(); for (const n of P.nodes) for (const c of n.children ?? []) par.set(c, n.id);
    const nm = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`, per = new Map(); let t = at;
    P.samples.forEach((id, i) => { const d = P.timeDeltas[i] / 1000; t += d; let step = 'before'; for (const [n, x] of marks) if (t >= x) step = n; let S = per.get(step); if (!S) per.set(step, S = { ms: 0, self: new Map(), inc: new Map() });
      const top = nm(by.get(id)); if (top.startsWith('(idle)') || top.startsWith('(program)')) return; S.ms += d; S.self.set(top, (S.self.get(top) ?? 0) + d); const seen = new Set(); for (let x = id; x; x = par.get(x)) { const q = nm(by.get(x)); if (!seen.has(q)) { seen.add(q); S.inc.set(q, (S.inc.get(q) ?? 0) + d); } } });
    const best = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `      ${Math.round(v)} ms  ${k}`).join('\n');
    for (const [step, S] of per) console.log(`== ${step}: ${Math.round(S.ms)} ms busy\n    self\n${best(S.self, 10)}\n    with callees\n${best(S.inc, 26)}`);
    await picture(); throw new Error('profile done');
  }
  const res = { start: await drive('start') };
  if ('settled' in flags) {
    await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
    say('build queue done'); await page.waitForTimeout(5000); res.settled = await drive('settled');
  }
  res.steps = await page.evaluate(() => {
    const m = performance.getEntriesByType('mark').filter((x) => x.name.startsWith('apex-step:')), lt = window.__lt;
    return m.slice(0, -1).map((x, i) => { const a = x.startTime, b = m[i + 1].startTime, L = lt.filter((q) => q[0] >= a - 1 && q[0] < b); return { step: x.name.slice(10), ms: Math.round(b - a), longest: Math.round(Math.max(0, ...L.map((q) => q[1]))), blocked: Math.round(L.reduce((s, q) => s + q[1], 0)) }; }).sort((p, q) => q.longest - p.longest).slice(0, 24);
  });
  for (const x of res.steps.slice(0, 16)) say(`  ${x.step}  longest block ${x.longest} ms, blocked ${x.blocked} of ${x.ms} ms`);
  await picture();
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
  fs.writeFileSync(path.join(outDir, tag + '.json'), JSON.stringify({ tag, query, res, errors: [...new Set(errors)] }, null, 1));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
