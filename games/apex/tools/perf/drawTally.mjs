// games/apex/tools/perf/drawTally.mjs
//
// Where do the draw calls come from? Counts every GPU draw at fixed spots on the city circuit, by pass (view / shadow) and by source group,
// and saves a screenshot of each spot. Counts do not depend on machine load; the CPU times printed next to them do.
//   node games/apex/tools/perf/drawTally.mjs <tag> [query] [--url=http://127.0.0.1:4333] [--outDir=D:/plajah-tmp/perf] [--settle=25] [--profile] [--spots=hero-block,...]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'tally', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf', settle = Number(flags.settle ?? 25);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-tally-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
const SPOTS = [
  { id: 'hero-block', at: [7020.1, -15.9], to: [7007.2, 15.6], h: 4.8 },
  { id: 'circuit-0', path: 0 }, { id: 'circuit-33', path: 0.33 }, { id: 'circuit-66', path: 0.66 },
];
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve(flags.profile ?? 'D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 },
    timeout: 60000, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return el.hidden || c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || el.offsetParent === null; }, undefined, { timeout: 400000 });
  say('booted');
  await page.evaluate(() => {
    const rv = window.regionViewer, r = rv.renderer, b = r.backend, p = window.coursePaths().ironport_grand_circuit;
    window.setTod?.('clear'); rv.wx?.setWeather?.('clear', false, true);
    rv.freeAt([p[0].x ?? p[0][0], p[0].z ?? p[0].at(-1)], [p[1].x ?? p[1][0], p[1].z ?? p[1].at(-1)]);
    const T = window.__tally = { on: false, frames: 0, rows: new Map(), cpu: 0 };
    const top = (o) => { let n = o, chain = []; while (n && n !== rv.scene) { if (n.name || !n.parent || n.parent === rv.scene) chain.push(n.name || `(${n.type}#${rv.scene.children.indexOf(n)})`); n = n.parent; } return chain.reverse(); };
    const orig = b.draw;
    b.draw = function (ro, info) {
      if (!T.on) return orig.call(this, ro, info);
      const o = ro.object, before = info.render.drawCalls, tri = info.render.triangles; orig.call(this, ro, info);
      const cam = ro.camera, pass = !cam ? '?' : cam.isOrthographicCamera ? (o.isMesh && ro.scene === rv.scene || ro.material?.isShadowPassMaterial || ro.scene?.overrideMaterial ? 'shadow' : 'post') : cam === rv.camera ? 'view' : 'other';
      const c = top(o), key = pass + '|' + (c[0] ?? '?').replace(/\d+/g, '#') + '|' + (c.at(-1) ?? '?').replace(/[\d-]+/g, '#').slice(0, 40), row = T.rows.get(key) ?? { draws: 0, tris: 0, inst: 0, objs: new Set(), geos: new Set(), mats: new Set() };
      row.draws += info.render.drawCalls - before; row.tris += info.render.triangles - tri; row.objs.add(o.id); row.geos.add(o.geometry?.id); row.mats.add(ro.material?.id); if (o.isInstancedMesh) row.inst++;
      T.rows.set(key, row);
    };
    // shader keys recomputed per frame (each one hashes the whole material): why, and for which material
    T.keys = new Map(); const objs = r._objects, mk = objs.createRenderObject;
    objs.createRenderObject = function (...x) { const ro = mk.apply(this, x), P = Object.getPrototypeOf(ro); if (T.on) T.keys.set('NEW render object', (T.keys.get('NEW render object') ?? 0) + 1);
      if (!P.__tally) { P.__tally = 1; const g = P.getCacheKey; P.getCacheKey = function () { if (T.on && this.initialCacheKey) { const k = (this.version !== this.material.version ? 'version' : this.clippingNeedsUpdate ? 'clip' : 'dynamic') + ' ' + this.material.type + (this.material.isShadowPassMaterial ? ' shadow' : ''); T.keys.set(k, (T.keys.get(k) ?? 0) + 1); } return g.call(this); }; } return ro; };
    const rr = r.render; let depth = 0;
    r.render = function (...a) { const t = performance.now(); depth++; try { return rr.apply(this, a); } finally { if (--depth === 0 && (T.on || T.time)) T.cpu += performance.now() - t; } };
  });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()), undefined, { timeout: 600000 });
  const report = { tag, query, spots: {} };
  report.env = await page.evaluate(() => { const r = window.regionViewer.renderer, i = r.backend.device?.adapterInfo ?? {}; const f = window.regionViewer.frameStats(); return { gpu: `${i.vendor} ${i.architecture}`, webgpu: !!r.backend.isWebGPUBackend, tier: f.tier, backend: f.backend }; });
  say(JSON.stringify(report.env));
  // --full: wait for the whole build queue after the start (several minutes) so two runs are compared in the same state
  if ('full' in flags) { await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 600000, polling: 2000 }).catch(() => say('build queue not finished in 10 min')); await page.waitForTimeout(8000); say('build queue done'); }
  for (const s of SPOTS.filter((x) => !flags.spots || flags.spots.split(',').includes(x.id))) {
    await page.evaluate((s) => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit, xz = (q) => q.x !== undefined ? [q.x, q.z] : [q[0], q.at(-1)];
      const i = s.path !== undefined ? Math.floor(s.path * p.length) : 0, a = s.at ?? xz(p[i]), t = s.to ?? xz(p[(i + 14) % p.length]), g = (x, z) => rv.meshH ? rv.meshH(x, z) : rv.groundH(x, z);
      rv.cam(a[0], g(a[0], a[1]) + (s.h ?? 4), a[1], t[0], g(t[0], t[1]) + 2, t[1]); }, s);
    // wait until the count stops growing (streaming, off-frame shader builds)
    const count = () => page.evaluate(() => new Promise((res) => { const T = window.__tally; T.rows.clear(); T.keys.clear(); T.cpu = 0; let n = 0, t = performance.now(); T.on = true; const f = () => { if (++n < 24) return requestAnimationFrame(f); T.on = false;
      res({ ms: (performance.now() - t) / n, cpu: T.cpu / n, keys: Object.fromEntries([...T.keys].map(([k, v]) => [k, Math.round(v / n)])), rows: [...T.rows].map(([k, v]) => ({ k, draws: v.draws / n, tris: v.tris / n, objs: v.objs.size, geos: v.geos.size, mats: v.mats.size, inst: v.inst / n })) }); }; requestAnimationFrame(f); }));
    const sum = (c) => c.rows.reduce((a, r) => a + r.draws, 0);
    let last = -1, c, end = Date.now() + settle * 1000 * (s === SPOTS[0] ? 6 : 2);
    // the city streams nearest-first and its shaders build off-frame: wait for both before counting
    await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); let n = 0; for (const c of window.regionViewer.scene.children) if (c.name === 'city') c.traverse(() => n++); const w = window.__w ??= {}; if (n !== w.n || (b && b.pending + b.queued > 0)) { w.n = n; w.t = performance.now(); } return performance.now() - (w.t ?? performance.now()) > 12000; }, undefined, { timeout: settle * 8000, polling: 1000 }).catch(() => say(s.id + ': still streaming at the time limit'));
    do { await page.waitForTimeout(settle * 300); c = await count(); const n = sum(c); if (Math.abs(n - last) < n * 0.01) break; last = n; } while (Date.now() < end);
    // the tally itself costs time: CPU per frame is measured again with it off, then (--profile) sampled
    Object.assign(c, await page.evaluate(() => new Promise((res) => { const T = window.__tally; T.time = true; T.cpu = 0; let n = 0; const t = performance.now(), cp = []; let prev = 0; const f = () => { cp.push(T.cpu - prev); prev = T.cpu; if (++n < 40) return requestAnimationFrame(f); T.time = false; cp.sort((a, b) => a - b); let objs = 0, vis = 0; const rv = window.regionViewer; rv.scene.traverse(() => objs++); rv.scene.traverseVisible(() => vis++); res({ ms: (performance.now() - t) / n, cpu: cp[n >> 1], sceneObjects: objs, visibleObjects: vis, builds: rv.asyncBuilds?.() }); }; requestAnimationFrame(f); })));
    if ('profile' in flags) {
      const cdp = await ctx.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); await page.waitForTimeout(6000);
      const { profile } = await cdp.send('Profiler.stop'); await cdp.detach(); fs.writeFileSync(`${outDir}/${tag}-${s.id}.cpuprofile`, JSON.stringify(profile));
    }
    c.rows.sort((a, b) => b.draws - a.draws); c.total = Math.round(sum(c)); report.spots[s.id] = c;
    await page.screenshot({ path: `${outDir}/${tag}-${s.id}.png`, timeout: 60000 }).catch((e) => errors.push('shot ' + e.message));
    say(`${s.id}: ${c.total} draws/frame, render CPU ${c.cpu.toFixed(1)} ms, frame ${c.ms.toFixed(1)} ms, objects ${c.visibleObjects}/${c.sceneObjects}, builds ${JSON.stringify(c.builds)}, re-keyed ${JSON.stringify(c.keys)}`);
    if (flags.eval) say('eval ' + JSON.stringify(await page.evaluate(flags.eval).catch((e) => String(e))));   // --eval=<expression in the page>, printed per spot
    // --second=<function of on>: a second picture of the same spot with a switch off (<tag>-<spot>-off.png), then the switch back on
    if (flags.second) { await page.evaluate(`(${flags.second})(false)`); await page.waitForTimeout(2500);
      // what the switch reveals may never have been drawn: its shaders build off-frame, and it is not on screen until they are done
      await page.waitForFunction(() => { const b = window.regionViewer.asyncBuilds?.(); return !b || b.pending + b.queued === 0; }, null, { timeout: 120e3 }).catch(() => errors.push('second: shader builds still pending')); await page.waitForTimeout(2500);
      await page.screenshot({ path: `${outDir}/${tag}-${s.id}-off.png`, timeout: 60000 }).catch((e) => errors.push('shot ' + e.message)); await page.evaluate(`(${flags.second})(true)`); }
    for (const r of c.rows.slice(0, 16)) console.log(`   ${r.draws.toFixed(0).padStart(6)}  ${r.k}  objs ${r.objs} geos ${r.geos} mats ${r.mats} tris ${(r.tris / 1e3).toFixed(0)}k`);
  }
  report.errors = [...new Set(errors)].slice(0, 20); if (report.errors.length) console.log('errors:', report.errors.slice(0, 6));
  fs.writeFileSync(`${outDir}/${tag}.json`, JSON.stringify(report, null, 1));
} finally { await ctx?.close(); lock('release'); }
