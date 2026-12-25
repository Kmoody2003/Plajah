// games/apex/tools/perf/shadowLab.mjs
//
// Why shadows jump while driving. Every frame of a drive: how far the car has moved since its shadow was drawn, how far each shadow map's texel grid
// slipped against the ground (a whole texel is fine, a part of one makes every edge crawl), width changes, and which casters switched on or off and how near.
// --wx=rain and --shots=N: that weather, and N pictures of the drive.
//   node games/apex/tools/perf/shadowLab.mjs <tag> [query] [--secs=12] [--raw]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'fps', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/shadow', secs = Number(flags.secs ?? 22), PAIRS = (flags.pairs ?? 'shadow,probe').split(',');
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-shadow-' + tag], { stdio: 'inherit' });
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
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  if (!('raw' in flags)) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate(() => window.regionViewer.startDrive('ironport_grand_circuit'));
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
  if (flags.shots) { for (let i = 0; i < Number(flags.shots); i++) { await page.screenshot({ path: path.join(outDir, `${tag}-${i}.png`) }); await page.waitForTimeout(1000); } say('shots'); }
  const run = (scan) => page.evaluate(async ([secs, scan]) => {
    const R = window.regionViewer, sun = []; R.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) sun.push(o); });
    const main = sun.find((l) => l.shadow.shadowNode) ?? sun[0], node = main.shadow.shadowNode, L = () => node?.lights?.length ? node.lights : [main];
    const V = R.camera.position.constructor, st = new Map(), out = L().map(() => ({ redraws: 0, frames: 0, lagCm: [], slip: [], widths: new Set(), texelCm: 0 })), sw = new Map(), pops = []; let frames = 0, tiers = {}; const D = () => R.drive();
    const casters = []; R.scene.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.castShadow !== undefined) casters.push(o); }); const was = new Map();
    const eff = (o) => { if (!o.castShadow) return false; for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }, c = new V();
    const inCar = new Set(); D().car.traverse((o) => inCar.add(o));
    const anchor = D().ps.pos.clone(), end = performance.now() + secs * 1000;
    while (performance.now() < end) {
      await new Promise((r) => requestAnimationFrame(r)); await new Promise((r) => { const m = new MessageChannel(); m.port1.onmessage = r; m.port2.postMessage(0); }); frames++; tiers[window.perfTier] = (tiers[window.perfTier] ?? 0) + 1;
      const p = D().car.position;
      L().forEach((l, i) => { const s = l.shadow, o = out[i], e = s.matrix.elements, key = e.join(), w = s.camera.right - s.camera.left; o.frames++; o.widths.add(+w.toFixed(2)); o.texelCm = +(w / s.mapSize.width * 100).toFixed(1); let q = st.get(i);
        // anchor: a fixed ground point near the car
        if (!q || q.key !== key) { o.redraws++; const a = c.copy(q?.a ?? anchor).applyMatrix4(s.matrix), tx = a.x * s.mapSize.width, ty = a.y * s.mapSize.height;
          if (q && q.w === w) { const fx = tx - q.tx, fy = ty - q.ty, f = Math.hypot(fx - Math.round(fx), fy - Math.round(fy)); o.slip.push(f); }
          const na = p.clone(), b = c.copy(na).applyMatrix4(s.matrix); q = { key, w, a: na, tx: b.x * s.mapSize.width, ty: b.y * s.mapSize.height, at: p.clone() }; st.set(i, q); }
        o.lagCm.push(q.at.distanceTo(p) * 100); });
      if (scan && frames % 6 === 0) for (const o of casters) { const v = eff(o), w = was.get(o); if (w !== undefined && w !== v && !inCar.has(o)) { const g = o.geometry; if (!g?.boundingSphere) { was.set(o, v); continue; } c.copy((o.isInstancedMesh && o.boundingSphere ? o.boundingSphere : g.boundingSphere).center).applyMatrix4(o.matrixWorld); const rad = (o.isInstancedMesh && o.boundingSphere ? o.boundingSphere : g.boundingSphere).radius, d = Math.max(0, c.distanceTo(p) - rad); sw.set(o, (sw.get(o) ?? 0) + 1); let nm = ''; for (let x = o; x && !nm; x = x.parent) nm = x.name; pops.push([nm, v, d]); } was.set(o, v); }
    }
    const pct = (a, f) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2) : 0; }, by = {};
    for (const [n, v, d] of pops) { const b = by[n] ??= { on: 0, off: 0, nearest: 1e9 }; b[v ? 'on' : 'off']++; b.nearest = Math.min(b.nearest, Math.round(d)); }
    return { frames, tiers, sh: R.shadows(), sunLights: sun.length, maps: out.map((o) => ({ redraws: o.redraws, frames: o.frames, lagCmMedian: pct(o.lagCm, 0.5), lagCmMax: pct(o.lagCm, 1), slipMedian: pct(o.slip, 0.5), slip95: pct(o.slip, 0.95), widths: [...o.widths].slice(0, 8), texelCm: o.texelCm })), flips: pops.length, pops: Object.entries(by).sort((a, b) => a[1].nearest - b[1].nearest).slice(0, 14).map(([n, b]) => `${n} on${b.on} off${b.off} nearest ${b.nearest}m`) };
  }, [Number(flags.secs ?? 10), scan]);
  for (const scan of [false, true]) { const r = await run(scan); say(JSON.stringify(r, null, 1).replace(/\n\s+/g, ' ')); }
  await page.screenshot({ path: path.join(outDir, tag + '.png') });
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
