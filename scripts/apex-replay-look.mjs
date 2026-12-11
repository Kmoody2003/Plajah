// Replay look + frame-time check (headless). Starts a race, moves the player and the field to a stretch of the course (FRAC of the lap),
// drives it with an autopilot while timing frames (the region loop's sim / mid / city / render split, window.__seg, and the
// FrameProfiler report), then plays the replay: hero LOD, live probe, opponents' hero build, wheel travel, shots through trees.
// One Apex page needs 2-4 GB of RAM: run one at a time.
// usage (repo root): APEX_URL=http://127.0.0.1:4366 CIRCUIT=superior_range_circuit FRAC=0.86 RENDERER=webgpu [TIER=high] [NOREPLAY=1] node scripts/apex-replay-look.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'replay-look'); fs.mkdirSync(out, {recursive: true});
const CIRCUIT = process.env.CIRCUIT || 'superior_range_circuit', FRAC = Number(process.env.FRAC || 0.86);
const RENDERER = process.env.RENDERER || 'webgpu', TIER = process.env.TIER || '', DRIVE_S = Number(process.env.DRIVE_S || 35);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const result = {circuit: CIRCUIT, frac: FRAC, renderer: RENDERER, tier: TIER || 'auto'};
const browser = await chromium.launch({args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.goto(`${process.env.APEX_URL || 'http://127.0.0.1:4366'}/region.html?renderer=${RENDERER}&telemetry=off${TIER ? `&tier=${TIER}` : ''}${process.env.EXTRA || ''}`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 400000, polling: 1000});
log('loaded', await page.evaluate(() => ({tier: window.regionViewer.perfTier(), gpu: !!window.regionViewer.renderer.isWebGPURenderer})));
await page.waitForTimeout(10000);
await page.evaluate(() => {
  // the course line: the built street circuits' own paths, else the circuit's points from the map data, densified to ~6 m
  window.__path = (c) => {
    const own = window.coursePaths()[c]; if (own?.length) return own;
    const mc = window.regionViewer.meta.circuits[c] || []; const raw = (Array.isArray(mc) ? mc : mc.xz || mc.pts || []).map((p) => Array.isArray(p) ? {x: p[0], z: p[1]} : {x: p.x, z: p.z});
    const out = [];
    for (let i = 0; i < raw.length; i++) { const a = raw[i], b = raw[(i + 1) % raw.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 6)); for (let k = 0; k < n; k++) out.push({x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n}); }
    return out;
  };
});
await page.evaluate((c) => { window.regionViewer.wx.setWeather('partly', true); window.regionViewer.startDrive(c); }, CIRCUIT);
await page.waitForTimeout(1500);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 3000}).catch(() => {});
await page.keyboard.down('KeyW'); await page.waitForTimeout(600); await page.keyboard.up('KeyW');
await page.waitForFunction(() => window.replay.n > 30, null, {timeout: 360000, polling: 1000}).catch(() => log('no frames recorded after 6 min'));
// move the player and the field onto the chosen stretch (the replay is told it is a cut)
await page.evaluate(([c, f]) => {
  const R = window.regionViewer, P = window.__path(c), n = P.length, d = R.drive(), comp = R.competition();
  const at = (k) => { const i = ((Math.floor(f * n) + k) % n + n) % n, j = (i + 3) % n; return {p: P[i], yaw: Math.atan2(P[j].x - P[i].x, P[j].z - P[i].z)}; };
  const a = at(0);
  d.ps.pos.set(a.p.x, R.groundH(a.p.x, a.p.z) + 0.35, a.p.z); d.ps.yaw = a.yaw; d.ps.vel.set(Math.sin(a.yaw) * 18, 0, Math.cos(a.yaw) * 18);
  let k = 0;
  for (const r of comp?.racers ?? []) {
    if (r.isPlayer) continue;
    const b = at(-4 - 5 * k + (k % 2 ? 9 : 0)); k++;
    r.state.pos.set(b.p.x + (k % 2 ? 2 : -2) * Math.cos(b.yaw), R.groundH(b.p.x, b.p.z), b.p.z - (k % 2 ? 2 : -2) * Math.sin(b.yaw)); r.state.yaw = b.yaw; r.state.vel.set(Math.sin(b.yaw) * 18, 0, Math.cos(b.yaw) * 18);
    r.splineT = f;
  }
  window.replay.clear();
}, [CIRCUIT, FRAC]);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 3000}).catch(() => {});
// autopilot along the course centreline
await page.evaluate((c) => {
  const R = window.regionViewer, P = window.__path(c), n = P.length, K = R.keys;
  const st = window.__ap = {i: 0};
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  { let bd = 1e18; const p = R.drive().ps.pos; for (let k = 0; k < n; k++) { const d = (P[k].x - p.x) ** 2 + (P[k].z - p.z) ** 2; if (d < bd) { bd = d; st.i = k; } } }
  const near = (p) => { let best = st.i, bd = 1e18; for (let k = -10; k < 80; k++) { const j = ((st.i + k) % n + n) % n, d = (P[j].x - p.x) ** 2 + (P[j].z - p.z) ** 2; if (d < bd) { bd = d; best = j; } } return best; };
  window.__apTimer = setInterval(() => {
    const d = R.drive(); if (!d || window.replay.active) { K.clear(); return; }
    const ps = d.ps, p = ps.pos;
    if (st.sgn === undefined) {                                                   // which way D turns the yaw: steer for a moment and see
      if (ps.forwardSpeed < 8) { K.add('KeyW'); return; }
      if (st.cal === undefined) { st.cal = ps.yaw; st.calT = performance.now(); K.add('KeyD'); return; }
      if (performance.now() - st.calT < 300) { K.add('KeyD'); return; }
      st.sgn = Math.sign(wrap(ps.yaw - st.cal)) || 1; K.delete('KeyD');
    }
    st.i = near(p);
    const look = (st.i + 4 + Math.round(Math.abs(ps.forwardSpeed) * 0.25)) % n;
    const err = wrap(Math.atan2(P[look].x - p.x, P[look].z - p.z) - ps.yaw);
    K.delete('KeyA'); K.delete('KeyD'); K.delete('KeyW'); K.delete('KeyS');
    if (err * st.sgn > 0.03) K.add('KeyD'); else if (err * st.sgn < -0.03) K.add('KeyA');
    const vWant = Math.abs(err) > 0.3 ? 14 : 26;
    if (ps.forwardSpeed < vWant) K.add('KeyW'); else if (ps.forwardSpeed > vWant + 3) K.add('KeyS');
  }, 16);
}, CIRCUIT);
await page.waitForTimeout(6000);
log('autopilot', await page.evaluate(() => { const d = window.regionViewer.drive(); return {lock: d?.lock, v: +(d?.ps.forwardSpeed ?? 0).toFixed(1), sgn: window.__ap?.sgn, pos: [d.ps.pos.x, d.ps.pos.y, d.ps.pos.z].map((v) => Math.round(v)), coach: !!document.body.innerText.match(/Your first drive/)}; }));
// frame times while driving
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', {interval: 500});
// self time by function (url:line), top N, from a CDP CPU profile
const topSelf = (profile, n = 18) => {
  const byId = new Map(profile.nodes.map((x) => [x.id, x])), self = new Map();
  const dts = profile.timeDeltas; let total = 0;
  for (let i = 0; i < profile.samples.length; i++) { const node = byId.get(profile.samples[i]); const dt = (dts[i + 1] ?? 0) / 1000; total += dt; const f = node.callFrame; const k = `${f.functionName || '(anon)'} ${(f.url || '').split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + dt); }
  return {totalMs: Math.round(total), top: [...self].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(100 * v / total).toFixed(1)}% ${k}`)};
};
const perf = async (label, ms) => {
  if (process.env.PROFILE) await cdp.send('Profiler.start');
  await page.evaluate(() => { const q = window.__seg; if (q) for (const k in q) q[k].length = 0; window.__ft = []; let last = performance.now(); const f = () => { const t = performance.now(); window.__ft.push(t - last); last = t; if (window.__ftOn) requestAnimationFrame(f); }; window.__ftOn = true; requestAnimationFrame(f); });
  await page.waitForTimeout(ms);
  const r = await page.evaluate(() => {
    window.__ftOn = false;
    const st = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? {med: +s[Math.floor(s.length * 0.5)].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2)} : null; };
    const q = window.__seg || {};
    const rep = document.querySelector('[data-report]')?.dataset.report;
    const j = rep ? JSON.parse(rep) : null;
    return {frame: st(window.__ft), sim: st(q.sim || []), mid: st(q.mid || []), city: st(q.city || []), render: st(q.render || []), draws: j?.calls, tris: j?.triangles, tier: window.regionViewer.perfTier(), v: +(window.regionViewer.drive()?.ps.forwardSpeed ?? 0).toFixed(1)};
  });
  if (process.env.PROFILE) { const {profile} = await cdp.send('Profiler.stop'); r.cpu = topSelf(profile); }
  log(label, JSON.stringify(r));
  return r;
};
result.drive = await perf('drive', DRIVE_S * 1000);
await page.screenshot({path: path.join(out, '0-drive.png')});
// probe warm-up test: (WARM=1) warm in the background and wait, then time a full cube (6 faces, one per frame) of probe captures
if (process.env.WARMTEST) {
  result.warmTest = await page.evaluate(async (warm) => {
    const R = window.regionViewer, p = R.carProbe(), car = R.drive().car, at = car.position.clone(); at.y += 1.1;
    let warmMs = null;
    if (warm) { const t0 = performance.now(); p.ready = false; p.warm(R.renderer, R.scene, at, true); while (!p.ready && performance.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 50)); warmMs = Math.round(performance.now() - t0); }
    const faces = [];
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const t0 = performance.now(); p.step(R.renderer, R.scene, at, [car]);
      faces.push(+(performance.now() - t0).toFixed(1));
    }
    return {warm, warmMs, faceMs: faces, totalMs: Math.round(faces.reduce((a, b) => a + b, 0))};
  }, process.env.WARMTEST === 'warm');
  log('warm test', JSON.stringify(result.warmTest));
}
// where the scene-graph matrix update goes: per top-level child, objects visited and the cost of a forced update (20 runs)
result.sceneStats = await page.evaluate(() => {
  const sc = window.regionViewer.scene, rows = [];
  for (const c of sc.children) {
    let n = 0, auto = 0, wauto = 0; c.traverse((o) => { n++; if (o.matrixAutoUpdate) auto++; if (o.matrixWorldAutoUpdate) wauto++; });
    const t0 = performance.now(); for (let i = 0; i < 20; i++) c.updateMatrixWorld(); const ms = (performance.now() - t0) / 20;
    rows.push({name: c.name || c.type, n, auto, wauto, top: c.matrixWorldAutoUpdate, ms: +ms.toFixed(3)});
  }
  rows.sort((a, b) => b.ms - a.ms);
  const t0 = performance.now(); for (let i = 0; i < 10; i++) sc.updateMatrixWorld(); 
  return {sceneMs: +((performance.now() - t0) / 10).toFixed(2), rows: rows.slice(0, 14)};
});
log('scene', JSON.stringify(result.sceneStats));
if (!process.env.NOREPLAY) {
  await page.evaluate(() => clearInterval(window.__apTimer));
  log('replay start', await page.evaluate(() => window.replay.start()), await page.evaluate(() => window.replay.length));
  await page.evaluate(() => {
    const c = window.regionViewer.renderer.domElement;
    const keep = (el) => el.contains(c) || /DIRECTOR ·/.test(el.textContent || '');
    for (const el of document.body.querySelectorAll('body > *')) if (!keep(el)) el.style.visibility = 'hidden';
    for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const sib of p.children) if (!sib.contains(c)) sib.style.visibility = 'hidden';
  });
  await page.waitForTimeout(Number(process.env.REPLAY_WARM || 20000));             // the hero lod0 + 2048 maps and the opponents' hero builds stream in
  const look = () => page.evaluate(() => {
    const R = window.regionViewer, car = R.drive().car, lods = [];
    car.traverse((o) => { if (o.isLOD) lods.push({levels: o.levels.length, cur: o.getCurrentLevel(), forced: o.userData.forceLevel, d0: o.levels[0]?.distance}); });
    const probe = R.carProbe();
    let probeMats = 0; car.traverse((o) => { const m = o.material; for (const mm of Array.isArray(m) ? m : m ? [m] : []) if (probe && mm.envMap && mm.envMap === probe.texture) probeMats++; });
    const ai = R.aiMeshes().map((m) => ({q: m.userData.opp?.quality, hero: !!m.userData.hero?.visible}));
    const s = window.replay.sampleAt(window.replay.pt);
    let blur = 0; car.traverse((o) => { if (o.name === 'spin-blur' && o.visible) blur = o.material.opacity; });
    return {lods, probeActive: probe?.active, probeMats, ai, wheelComp: s.wheelComp?.map((v) => +v.toFixed(3)), speed: +s.speed.toFixed(1), blur: +blur.toFixed(2), shot: window.replay.getDiagnostics().activeShot};
  });
  result.replayLook = await look();
  log('replay look', JSON.stringify(result.replayLook));
  result.replayPerf = await perf('replay', 15000);
  await page.screenshot({path: path.join(out, '1-replay-auto.png')});
  // cameras: trackside (1), apex kerb (2), battle / pack (4), fender (5); each held a moment, sight line checked against trees
  const shots = [];
  for (const [key, name] of [['Digit1', 'trackside'], ['Digit2', 'apex-kerb'], ['Digit4', 'battle'], ['Digit5', 'fender']]) {
    await page.evaluate((k) => window.replay.key(k), key);
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(1400);
      const info = await page.evaluate(() => { const R = window.regionViewer, c = R.camera.position, car = R.drive().car.position; return {shot: window.replay.getDiagnostics().activeShot, cam: [c.x, c.y, c.z].map((v) => +v.toFixed(1)), dist: +c.distanceTo(car).toFixed(1), fov: +R.camera.fov.toFixed(1), aboveGround: +(c.y - R.hAt(c.x, c.z) * 1).toFixed(1)}; });
      shots.push({name, i, ...info});
      await page.screenshot({path: path.join(out, `2-${name}-${i}.png`)});
    }
  }
  result.shots = shots;
  log('shots', JSON.stringify(shots));
  result.afterShots = await look();
  log('look after', JSON.stringify(result.afterShots));
  await page.evaluate(() => window.replay.key('Escape'));
  await page.waitForTimeout(1500);
  result.exit = await page.evaluate(() => { const R = window.regionViewer, car = R.drive().car, lods = []; car.traverse((o) => { if (o.isLOD) lods.push(o.userData.forceLevel ?? null); }); return {lodsForced: lods, probeActive: R.carProbe()?.active, aiHero: R.aiMeshes().filter((m) => m.userData.hero?.visible).length}; });
  log('exit', JSON.stringify(result.exit));
}
result.errors = errors.slice(0, 20);
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
log('errors', errors.length, errors.slice(0, 5));
await browser.close();
