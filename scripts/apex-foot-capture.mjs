// Apex on foot, filmed and measured in the foot lab (games/apex/foot-lab.html) with real key presses and a stand-in
// controller (navigator.getGamepads is replaced by a scripted Xbox pad). The same timeline runs before and after the
// 12-13 feel pass (?before=1 loads the Walker and avatar as they were: onFoot.before.ts / roster.before.ts copies from git).
// The sim runs at a fixed 1/60 s a frame, so both runs see the same inputs at the same moments.
//   node scripts/apex-foot-capture.mjs after  D:/plajah-tmp/apex-foot      (needs the apex dev server, launch config "apex", :4332)
//   node scripts/apex-foot-capture.mjs before D:/plajah-tmp/apex-foot
// Writes <out>/<mode>/NN_<name>.jpg stills and <out>/<mode>/metrics.json:
//   exit         getting out: the largest one-frame camera jump (m) and turn (deg)
//   latency      W from a stand: ms to moving and to 90 % of walking pace
//   circling     W+D held 3 s with the mouse at rest: how far the path turned after it settled (deg)
//   padWalk      the left stick pushed forward alone for 2 s: metres covered (0 = the stick does not walk)
//   footSlide    planted feet: mean / 95th percentile / max slide per frame (cm), walking and running
//   stairs       metres climbed running at the flight of 20 steps
//   jitter       RMS camera acceleration (m/s^2) running over the stairs and hills
//   camInSolid   frames the camera was inside the wall, the building or the car
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] === 'before' ? 'before' : 'after';
const out = path.resolve(process.argv[3] || 'D:/plajah-tmp/apex-foot', mode); fs.mkdirSync(out, { recursive: true });
const port = process.env.APEX_PORT || 4332;
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || /\[avatar\]|\[lab\]/.test(m.text())) errors.push(m.type() + ': ' + m.text().slice(0, 240)); });
await page.addInitScript(() => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0, vibrationActuator: null };
  window.__pad = pad;
  navigator.getGamepads = () => [pad, null, null, null];
});
await page.goto(`http://127.0.0.1:${port}/foot-lab.html${mode === 'before' ? '?before=1' : ''}`, { timeout: 180000 });
// other sessions' edits can make the dev server reload the page: wait until it has been ready and stayed up a moment
for (let k = 0; k < 6; k++) {
  await page.waitForFunction(() => window.footLab?.ready(), null, { timeout: 240000, polling: 500 });
  await page.waitForTimeout(1500);
  if (await page.evaluate(() => !!window.footLab?.ready())) break;
}

// the timeline: [t, action]. Actions run in the page at the start of the frame whose clock passes t.
// k+/k-: key down/up · pad: set stick axes [lx, ly, rx, ry] (ly -1 = forward) · btn: [index, value] · toggle: F
// place: [x, z, yaw] · shot: a still · mark: a named moment for the metrics
const T = [
  [0.2, 'mark', 'start'],
  [0.3, 'shot', 'seated'],
  [0.5, 'toggle'], [0.5, 'mark', 'exit'],
  [0.62, 'shot', 'exit_a'], [0.8, 'shot', 'exit_b'], [1.05, 'shot', 'exit_c'], [1.4, 'shot', 'exit_d'],
  [2.2, 'mark', 'wdown'], [2.2, 'k+', 'KeyW'], [3.4, 'shot', 'walk'],
  [4.2, 'k+', 'ShiftLeft'], [4.2, 'mark', 'run'], [5.6, 'shot', 'run'], [6.2, 'k-', 'ShiftLeft'], [6.2, 'mark', 'runEnd'],
  [6.2, 'k+', 'KeyD'], [6.2, 'mark', 'diag'], [7.6, 'shot', 'diag_a'], [9.2, 'shot', 'diag_b'], [9.2, 'k-', 'KeyD'], [9.2, 'k-', 'KeyW'], [9.2, 'mark', 'diagEnd'],
  [10.2, 'place', [0, 8, 0]], [10.3, 'mark', 'pad'], [10.3, 'pad', [0, -0.75, 0, 0]], [11.5, 'shot', 'pad_walk'], [12.3, 'pad', [0, 0, 0, 0]], [12.3, 'mark', 'padEnd'],
  [12.6, 'pad', [0, -1, 0, 0]], [12.6, 'btn', [7, 1]], [13.8, 'shot', 'pad_sprint'], [14.4, 'btn', [7, 0]], [14.4, 'pad', [0, 0, 0.8, 0]], [15.2, 'shot', 'pad_orbit'], [15.4, 'pad', [0, 0, 0, 0]],
  [16.0, 'place', [0, 11, 0]], [16.2, 'mark', 'stairs'], [16.2, 'k+', 'KeyW'], [16.2, 'k+', 'ShiftLeft'], [17.2, 'shot', 'stairs_a'], [17.8, 'shot', 'stairs_b'], [19.0, 'shot', 'stairs_top'], [19.6, 'k-', 'ShiftLeft'], [19.6, 'k-', 'KeyW'], [19.6, 'mark', 'stairsEnd'],
  [20.2, 'place', [-4, -11.5, 0]], [20.3, 'mark', 'wall'], [20.3, 'k+', 'KeyS'], [21.6, 'shot', 'wall_backed'], [22.0, 'k-', 'KeyS'], [22.0, 'mark', 'wallEnd'],
  [22.4, 'place', [-2.6, 0.5, -Math.PI / 2]], [22.5, 'mark', 'car'], [22.5, 'pad', [0, 0, -0.35, 0.25]], [23.6, 'shot', 'car_orbit'], [24.5, 'pad', [0, 0, 0, 0]], [24.5, 'mark', 'carEnd'],
  [24.8, 'toggle'], [24.8, 'mark', 'enter'], [25.0, 'shot', 'enter_a'], [25.3, 'shot', 'enter_b'], [25.7, 'shot', 'enter_c'], [26.3, 'shot', 'enter_d'],
  [27.0, 'mark', 'end'],
];
await page.evaluate((T) => {
  const L = window.footLab, P = window.__pad;
  L.fixed(1 / 60); L.record(true);
  let i = 0, t0 = -1; window.__marks = {}; window.__shot = null;
  L.onFrame = (tl) => {
    if (t0 < 0) t0 = tl;
    const t = tl - t0;
    while (i < T.length && T[i][0] <= t) {
      const [, a, v] = T[i++];
      if (a === 'k+') dispatchEvent(new KeyboardEvent('keydown', { code: v, key: v, bubbles: true }));
      else if (a === 'k-') dispatchEvent(new KeyboardEvent('keyup', { code: v, key: v, bubbles: true }));
      else if (a === 'pad') { P.axes = v.slice(); P.timestamp++; }
      else if (a === 'btn') { P.buttons[v[0]] = { pressed: v[1] > 0.5, touched: v[1] > 0, value: v[1] }; P.timestamp++; }
      else if (a === 'toggle') L.toggle();
      else if (a === 'place') L.place(v[0], v[1], v[2]);
      else if (a === 'mark') window.__marks[v] = L.samples.length;
      else if (a === 'shot') { window.__shot = v; L.paused = true; return; }
    }
    if (i >= T.length) window.__done = true;
  };
}, T);
let n = 0;
for (let guard = 0; guard < 20000; guard++) {
  const st = await page.evaluate(() => ({ shot: window.__shot, done: !!window.__done }));
  if (st.shot) {
    await page.waitForTimeout(120);                                                    // a couple of rendered frames of the held pose
    await page.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}_${st.shot}.jpg`), type: 'jpeg', quality: 82 });
    await page.evaluate(() => { window.__shot = null; window.footLab.paused = false; });
  } else if (st.done) break;
  else await page.waitForTimeout(60);
}
const { S, M } = await page.evaluate(() => ({ S: window.footLab.samples, M: window.__marks }));
await browser.close();

// ── the numbers ──
const seg = (a, b) => S.slice(M[a], M[b]);
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const deg = (r) => (r * 180) / Math.PI;
const m = {};
{ // exit
  const s = seg('exit', 'wdown').slice(0, 70), s0 = S[M.exit - 1];
  let step = 0, turn = 0, prev = s0;
  for (const f of s) { step = Math.max(step, Math.hypot(f.cx - prev.cx, f.cy - prev.cy, f.cz - prev.cz)); turn = Math.max(turn, Math.abs(deg(wrap(f.cyaw - prev.cyaw)))); prev = f; }
  m.exit = { maxCamStepM: +step.toFixed(2), maxCamTurnDeg: +turn.toFixed(1) };
}
{ // latency
  const s = seg('wdown', 'run'), t0 = S[M.wdown].t;
  const mv = s.find((f) => f.speed > 0.1), w90 = s.find((f) => f.speed > 1.8);
  m.latency = { moveMs: mv ? Math.round((mv.t - t0) * 1000) : null, walk90Ms: w90 ? Math.round((w90.t - t0) * 1000) : null };
}
{ // circling
  const s = seg('diag', 'diagEnd').filter((f, k, a) => f.t > a[0].t + 0.7 && Math.hypot(f.vx, f.vz) > 0.5);
  let turn = 0, fight = 0;
  for (let k = 1; k < s.length; k++) { const d = wrap(Math.atan2(s[k].vx, s[k].vz) - Math.atan2(s[k - 1].vx, s[k - 1].vz)); turn += d; if (Math.abs(deg(d)) > 0.5) fight++; }
  m.circling = { deg: Math.round(deg(turn)), fightFrames: fight, frames: s.length };
}
{ // pad walk
  const s = seg('pad', 'padEnd');
  m.padWalk = { metres: +Math.hypot(s[s.length - 1].px - s[0].px, s[s.length - 1].pz - s[0].pz).toFixed(2), speed: +Math.max(...s.map((f) => f.speed)).toFixed(2) };
}
{ // foot slide
  const stats = (arr, k = 'slide') => { const v = arr.map((f) => f[k] ?? 0).filter((x) => x > 0).sort((a, b) => a - b); if (!v.length) return null; return { meanCm: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2), p95Cm: +v[Math.floor(v.length * 0.95)].toFixed(2), maxCm: +v[v.length - 1].toFixed(2), stanceFrames: v.length }; };
  m.footSlide = { walk: stats(seg('wdown', 'run').slice(40)), run: stats(seg('run', 'runEnd').slice(30)), turnAndStop: stats(seg('diagEnd', 'pad')) };
  m.footPlantOwn = { walk: stats(seg('wdown', 'run').slice(40), 'own'), run: stats(seg('run', 'runEnd').slice(30), 'own') };   // the plant's own reading (after only)
}
{ // stairs + jitter
  const s = seg('stairs', 'stairsEnd');
  m.stairs = { climbedM: +(Math.max(...s.map((f) => f.py)) - s[0].py).toFixed(2) };
  let acc = 0, n2 = 0;
  for (let k = 2; k < s.length; k++) {
    const d1 = s[k].dt, d0 = s[k - 1].dt;
    const v1 = [(s[k].cx - s[k - 1].cx) / d1, (s[k].cy - s[k - 1].cy) / d1, (s[k].cz - s[k - 1].cz) / d1], v0 = [(s[k - 1].cx - s[k - 2].cx) / d0, (s[k - 1].cy - s[k - 2].cy) / d0, (s[k - 1].cz - s[k - 2].cz) / d0];
    const a = Math.hypot(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]) / ((d0 + d1) / 2); acc += a * a; n2++;
  }
  m.jitter = { camAccRms: +Math.sqrt(acc / n2).toFixed(1) };
}
{ // the camera inside solid things (the lab's own test, from the page)
  m.camInSolid = { wall: seg('wall', 'wallEnd').filter((f) => f.inSolid).length, car: seg('car', 'carEnd').filter((f) => f.inSolid).length, all: S.filter((f) => f.foot && f.inSolid).length };
}
fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify({ mode, metrics: m, errors: errors.slice(0, 20) }, null, 1));
fs.writeFileSync(path.join(out, 'samples.json'), JSON.stringify({ marks: M, samples: S }));
console.log(JSON.stringify({ mode, ...m }));
if (errors.length) console.log('page:', errors.slice(0, 8).join('\n'));
