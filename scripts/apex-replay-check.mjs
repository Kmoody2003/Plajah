// Replay check (headless, low tier): drive part of Ironport with an autopilot, bring rain in mid-run, then replay:
// fender cam (front suspension), trackside cam (clear of walls), rewind (start weather back), Esc (live weather back).
// The low tier page takes ~2-3 GB of RAM: check free memory first.
// usage (repo root): APEX_URL=http://127.0.0.1:4332 node scripts/apex-replay-check.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'replay-check'); fs.mkdirSync(out, {recursive: true});
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4332') + '/region.html?tier=low&telemetry=off', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 400000, polling: 1000});
log('loaded');
await page.waitForTimeout(12000);
await page.evaluate(() => { window.regionViewer.wx.setWeather('clear', true); window.regionViewer.startDrive('ironport_grand_circuit'); });
await page.waitForTimeout(1500);
// the first-drive coach card holds the race: skip it
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 3000}).catch(() => {});
await page.waitForTimeout(500);
await page.keyboard.down('KeyW'); await page.waitForTimeout(600); await page.keyboard.up('KeyW');
await page.evaluate(() => {
  const R = window.regionViewer, P = window.coursePaths().ironport_grand_circuit, n = P.length, K = R.keys;
  const st = window.__ap = {i: 0, sgn: undefined, t0: performance.now()};
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const near = (p) => { let best = st.i, bd = 1e18; for (let k = -10; k < 80; k++) { const j = ((st.i + k) % n + n) % n, d = (P[j].x - p.x) ** 2 + (P[j].z - p.z) ** 2; if (d < bd) { bd = d; best = j; } } return best; };
  if (true) { let bd = 1e18; const p = R.drive().ps.pos; for (let k = 0; k < n; k++) { const d = (P[k].x - p.x) ** 2 + (P[k].z - p.z) ** 2; if (d < bd) { bd = d; st.i = k; } } }
  window.__apTimer = setInterval(() => {
    const d = R.drive(); if (!d || window.replay.active) { K.clear(); return; }
    const ps = d.ps, p = ps.pos;
    if (st.sgn === undefined) {
      if (ps.forwardSpeed < 8) { K.add('KeyW'); return; }
      if (st.cal === undefined) { st.cal = ps.yaw; st.calT = performance.now(); K.add('KeyD'); return; }
      if (performance.now() - st.calT < 400) { K.add('KeyD'); return; }
      st.sgn = Math.sign(wrap(ps.yaw - st.cal)) || 1; K.delete('KeyD');
    }
    st.i = near(p);
    const look = (st.i + 4 + Math.round(Math.abs(ps.forwardSpeed) * 0.25)) % n;
    const err = wrap(Math.atan2(P[look].x - p.x, P[look].z - p.z) - ps.yaw);
    K.delete('KeyA'); K.delete('KeyD'); K.delete('KeyW'); K.delete('KeyS');
    if (err * st.sgn > 0.03) K.add('KeyD'); else if (err * st.sgn < -0.03) K.add('KeyA');
    const vWant = Math.abs(err) > 0.3 ? 12 : 24;
    if (ps.forwardSpeed < vWant) K.add('KeyW'); else if (ps.forwardSpeed > vWant + 3) K.add('KeyS');
  }, 16);
});
const env = () => page.evaluate(() => { const w = window.regionViewer.wx; return {name: w.name, rain: +w.cur.rain.toFixed(3), wet: +w.cur.wet.toFixed(3), cloudDark: +w.cur.cloudDark.toFixed(3), wind: [+w.windVec.x.toFixed(2), +w.windVec.y.toFixed(2)]}; });
// the grid holds until the city has streamed in and the lights go (a minute or more headless): wait for recorded frames
await page.waitForFunction(() => window.replay.n > 60, null, {timeout: 360000, polling: 1000}).catch(() => log('no frames recorded after 6 min'));
log('driving', await env(), await page.evaluate(() => ({lock: window.regionViewer.drive()?.lock, v: window.regionViewer.drive()?.ps.forwardSpeed})));
await page.waitForTimeout(15000);
await page.evaluate(() => window.regionViewer.wx.setWeather('storm', false, true));   // a storm rolls in mid-run (fast blend)
log('storm set', await page.evaluate(() => ({frames: window.replay.n, v: window.regionViewer.drive()?.ps.forwardSpeed})));
await page.waitForTimeout(25000);
const live = await env();
const recInfo = await page.evaluate(() => { const r = window.replay; return {frames: r.n, length: +r.length.toFixed(2), envKeys: r.envTrack.size, env0: Array.from(r.envTrack.keys[0] ?? []).slice(0, 12).map((v) => +v.toFixed(3))}; });
log('live before replay', live, recInfo);
// frame-time spread while recording (the 60 Hz grid check)
const grid = await page.evaluate(() => { const r = window.replay.track; let mn = 1, mx = 0; for (let i = 1; i < r.n; i++) { const d = r.frameTime(i) - r.frameTime(i - 1); mn = Math.min(mn, d); mx = Math.max(mx, d); } return {minDt: +mn.toFixed(5), maxDt: +mx.toFixed(5)}; });
log('grid', grid);
await page.evaluate(() => clearInterval(window.__apTimer));
log('replay start', await page.evaluate(() => window.replay.start()));                   // what KeyP does (a headless key press can be taken by an open panel)
// clean frames: only the game canvas and the replay overlay (the HUD, coach card and buttons hidden, as KeyP hides the drive HUD)
await page.evaluate(() => {
  const c = window.regionViewer.renderer.domElement;
  const keep = (el) => el.contains(c) || /DIRECTOR ·/.test(el.textContent || '');
  for (const el of document.body.querySelectorAll('body > *')) if (!keep(el)) el.style.visibility = 'hidden';
  for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const sib of p.children) if (!sib.contains(c)) sib.style.visibility = 'hidden';
});
await page.waitForTimeout(1500);
const atStart = await env();
log('replay started, env at playhead ~1 s', atStart, await page.evaluate(() => window.replay.getDiagnostics()));
await page.screenshot({path: path.join(out, '1-replay-start-weather.png')});
// front suspension: the fender & rotor cam (Digit5), then measure the rig joins
await page.evaluate(() => window.replay.key('Space'));                                                     // pause so the shot holds
await page.evaluate(() => window.replay.key('Digit5'));
await page.waitForTimeout(1200);
await page.screenshot({path: path.join(out, '2-fender-cam.png')});
// a still close-up of the front-left corner from outside (debug camera holds over the paused replay): wheel, arms, damper, spring
await page.evaluate(() => {
  const car = window.regionViewer.drive().car; car.updateMatrixWorld(true);
  const w = (x, y, z) => { const v = car.localToWorld(new (car.position.constructor)(x, y, z)); return [v.x, v.y, v.z]; };
  // car frame: x left, z nose; the front-left wheel sits near (0.78, 0.355, 1.455). Low, outside and a little ahead, looking in at the hub.
  window.regionViewer.cam(...w(2.4, 0.42, 2.6), ...w(0.55, 0.32, 1.42));
  window.regionViewer.camera.fov = 38; window.regionViewer.camera.updateProjectionMatrix();
});
await page.waitForTimeout(900);
await page.screenshot({path: path.join(out, '2b-front-suspension-closeup.png')});
await page.evaluate(() => { const car = window.regionViewer.drive().car; car.updateMatrixWorld(true);
  const w = (x, y, z) => { const v = car.localToWorld(new (car.position.constructor)(x, y, z)); return [v.x, v.y, v.z]; };
  window.regionViewer.cam(...w(-2.4, 0.42, 2.6), ...w(-0.55, 0.32, 1.42)); });
await page.waitForTimeout(900);
await page.screenshot({path: path.join(out, '2c-front-suspension-closeup-right.png')});
await page.evaluate(() => window.regionViewer.cam());
const susp = await page.evaluate(() => {
  const car = window.regionViewer.drive().car, kit = car.userData.kit, s = window.replay.sampleAt(window.replay.pt);
  const hubs = kit?.suspension?.corners?.map((c) => +c.hub.y.toFixed(3));
  return {wheelComp: s.wheelComp?.map((v) => +v.toFixed(3)), hubs};
});
log('suspension', susp);
// trackside: Digit1, unpause and let it run a few seconds, sample camera vs barrier
await page.evaluate(() => window.replay.key('Space'));
await page.evaluate(() => window.replay.key('Digit1'));
const tsSamples = [];
for (let k = 0; k < 6; k++) {
  await page.waitForTimeout(700);
  tsSamples.push(await page.evaluate(() => {
    const R = window.regionViewer, P = window.coursePaths().ironport_grand_circuit, c = R.camera.position, d = window.replay.getDiagnostics();
    let bd = 1e18; for (const p of P) bd = Math.min(bd, (p.x - c.x) ** 2 + (p.z - c.z) ** 2);
    return {shot: d.activeShot, off: +(Math.sqrt(bd) - 6.9).toFixed(1), aboveDeck: +(c.y - R.groundH(c.x, c.z)).toFixed(1), fov: +R.camera.fov.toFixed(1)};
  }));
  if (k === 2) await page.screenshot({path: path.join(out, '3-trackside-cam.png')});
}
log('trackside', tsSamples);
// playback smoothness: car position each rendered frame over 2 s, speed step between frames
const smooth = await page.evaluate(async () => {
  const car = window.regionViewer.drive().car, pts = [];
  await new Promise((res) => { const t0 = performance.now(); const f = () => { pts.push([performance.now(), car.position.x, car.position.z, window.replay.pt]); if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  let worst = 0, back = 0; const v = [];
  for (let i = 1; i < pts.length; i++) { const dpt = pts[i][3] - pts[i - 1][3]; if (dpt < 0) back++; if (dpt > 1e-4) v.push(Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]) / dpt); }
  const steps = [];
  for (let i = 1; i < v.length; i++) { steps.push(Math.abs(v[i] - v[i - 1])); worst = Math.max(worst, steps[steps.length - 1]); }
  steps.sort((a, b) => a - b);
  // the recording itself at 60 Hz: the speed step between grid frames, and whether the worst ones are wall hits (a wall push moves the live car too)
  const T = window.replay.track, D = T.data, S = 20, rec = [];
  for (let i = 2; i < T.n; i++) {
    const sp = (a, b) => Math.hypot(D[b * S + 1] - D[a * S + 1], D[b * S + 3] - D[a * S + 3]) / Math.max(1e-4, D[b * S] - D[a * S]);
    rec.push([Math.abs(sp(i - 1, i) - sp(i - 2, i - 1)), +(D[i * S] - D[0]).toFixed(2), +D[i * S + 14].toFixed(2), D[i * S] - D[(i - 1) * S] > 0.0168]);
  }
  rec.sort((a, b) => b[0] - a[0]);
  const recSteps = rec.map((r) => r[0]).sort((a, b) => a - b);
  return {frames: pts.length, playheadBackSteps: back, worstSpeedStepMps: +worst.toFixed(2), p50: +steps[Math.floor(steps.length * 0.5)].toFixed(2), p95: +steps[Math.floor(steps.length * 0.95)].toFixed(2),
    meanSpeed: +(v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)).toFixed(1),
    recorded: {p50: +recSteps[Math.floor(recSteps.length * 0.5)].toFixed(3), p99: +recSteps[Math.floor(recSteps.length * 0.99)].toFixed(3), worst5: rec.slice(0, 5).map((r) => ({step: +r[0].toFixed(2), t: r[1], hit: r[2], gap: r[3]}))}};
});
log('smoothness', smooth);
// let it play past the storm, then rewind to the start
await page.evaluate(() => { window.replay.pt = Math.min(window.replay.length - 1, 32); });
await page.waitForTimeout(1500);
const late = await env();
await page.screenshot({path: path.join(out, '4-replay-late-storm.png')});
await page.evaluate(() => window.replay.key('Digit3'));
for (let k = 0; k < 8; k++) await page.evaluate(() => window.replay.key('ArrowLeft'));
await page.waitForTimeout(1500);
const rewound = await env();
await page.screenshot({path: path.join(out, '5-replay-rewound-start-weather.png')});
log('late', late, 'rewound', rewound);
await page.evaluate(() => window.replay.key('Escape'));
await page.waitForTimeout(1500);
const after = await env();
log('after Esc (live restored)', after, 'live before replay was', live);
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({recInfo, grid, live, atStart, susp, tsSamples, smooth, late, rewound, after, errors: errors.slice(0, 20)}, null, 1));
log('errors', errors.length, errors.slice(0, 5));
await browser.close();
