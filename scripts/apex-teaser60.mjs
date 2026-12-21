// Apex 60 s teaser (docs/apex/TEASER_60_COUNCIL_PLAN.md): every shot is the live game on the capture's stepped clock, with its own authored
// camera move computed from the subject each frame (no replay director). Shots are shot one by one into OUT/<shot>/00000.jpg ...
// usage: node scripts/apex-teaser60.mjs --only rally_chase,coast_rain [--out D:/plajah-tmp/apex60] [--stills] [--url http://127.0.0.1:4337]
//   --stills   3 frames per shot (start, middle, end) for review, instead of the whole take
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const has = (k) => process.argv.includes('--' + k);
const OUT = path.resolve(arg('out', 'D:/plajah-tmp/apex60'));
const URL0 = arg('url', 'http://127.0.0.1:4337');
const ONLY = arg('only', '') ? String(arg('only')).split(',') : null;
const STILLS = has('stills');
const FPS = 30, W = 1920, H = 1080, SCOPE_H = 804;
fs.mkdirSync(OUT, {recursive: true});
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s]`, ...a);
const realWait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the shot list (the plan's racing and world beats; the story beats live in their own functions below) ----------
// circuit: a course id (regionViewer.meta.circuits) to race; car: the player's car (?car=); at: where on the lap the shot is taken (seconds of racing);
// sec: length; cam: the move (in-page CINE library); tod / wx: light and weather
const SHOTS = [
  {id: 'coast_rain_chase', circuit: 'superior_range_circuit', car: 'vortex_gt42', tod: 'clear', wx: 'rain', at: 6, sec: 3, cam: {kind: 'chase', dist: 6.5, h: 1.1, fov: 52, shake: 0.9}},
  {id: 'coast_rain_wheel', circuit: 'superior_range_circuit', car: 'vortex_gt42', tod: 'clear', wx: 'rain', at: 9, sec: 1.6, cam: {kind: 'wheel', side: -1, fov: 38, shake: 0.5}},
  {id: 'escarpment_pan', circuit: 'escarpment_circuit', car: 'sidewinder', tod: 'golden', wx: 'clear', at: 8, sec: 2.6, cam: {kind: 'pan', ahead: 45, side: 10, h: 1.2, fov: 28}},
  {id: 'escarpment_drone', circuit: 'escarpment_circuit', car: 'sidewinder', tod: 'golden', wx: 'clear', at: 12, sec: 3, cam: {kind: 'drone', dist: 14, h: 6, rise: 28, back: 30, fov: 50}},
  {id: 'rally_low', circuit: 'pinewood_rally_stage', car: 'stratos_wrc', tod: 'golden', wx: 'clear', at: 7, sec: 2.4, cam: {kind: 'pan', ahead: 28, side: 4, h: 0.5, fov: 34, shake: 0.3}},
  {id: 'rally_chase', circuit: 'pinewood_rally_stage', car: 'stratos_wrc', tod: 'golden', wx: 'clear', at: 11, sec: 2.4, cam: {kind: 'chase', dist: 5.5, h: 0.9, fov: 58, shake: 1.2}},
  {id: 'city_day_side', circuit: 'ironport_grand_circuit', car: 'veloce', tod: 'clear', wx: 'partly', at: 6, sec: 2.4, cam: {kind: 'side', dist: 9, h: 1.0, fov: 30, lead: 0.5}},
  {id: 'city_night_rain_front', circuit: 'ironport_grand_circuit', car: 'kuronuma', tod: 'night', wx: 'rain', at: 9, sec: 2.2, cam: {kind: 'front', dist: 10, h: 0.6, fov: 35, shake: 0.6}},
  {id: 'harbor_night_tele', circuit: 'harbor_district_circuit', car: 'helios', tod: 'night', wx: 'clear', at: 8, sec: 2.4, cam: {kind: 'pan', ahead: 120, side: 18, h: 3, fov: 9}},
  {id: 'cliff_tunnel_chase', circuit: 'great_lakes_cliff_raceway', car: 'terracorsa', tod: 'sunset', wx: 'clear', at: 10, sec: 2.4, cam: {kind: 'chase', dist: 4.6, h: 0.75, fov: 62, shake: 1.4}},
  {id: 'oval_pack', circuit: 'chora_speedway', car: 'apex_sw08', tod: 'golden', wx: 'clear', at: 9, sec: 2.6, cam: {kind: 'pan', ahead: 160, side: 22, h: 2, fov: 7}},
  {id: 'brakes_glow', circuit: 'escarpment_circuit', car: 'vortex_gt42', tod: 'dusk', wx: 'clear', at: 14, sec: 2, cam: {kind: 'wheel', side: 1, fov: 32, front: true}, brakeHard: true},
];

const TEASER_CLOCK = () => {
  const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
  let mode = 'real', shift = 0, base = 0, anchor = 0, last = 0, ids = 0;
  const queue = new Map();
  const now = () => { let t = mode === 'real' ? realNow() - shift : base + (realNow() - anchor) * 0.02; if (t < last) t = last; return (last = t); };
  performance.now = now;
  window.requestAnimationFrame = (cb) => { const id = ++ids; if (mode === 'real') { realRaf(() => { if (queue.delete(id)) cb(now()); }); } queue.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { queue.delete(id); };
  window.__teaserClock = {
    freeze() { if (mode === 'step') return; base = now(); anchor = realNow(); mode = 'step'; },
    run() { if (mode === 'real') return; const t = now(); mode = 'real'; shift = realNow() - t; for (const [id, cb] of [...queue]) realRaf(() => { if (queue.delete(id)) cb(now()); }); },
    step(ms) { base = Math.max(base + ms, last); anchor = realNow(); const cbs = [...queue.values()]; queue.clear(); const t = now(); for (const cb of cbs) { try { cb(t); } catch (e) { console.error(e); } } },
  };
};

// the in-page camera library: each move is a pure function of the subject's pose (smoothed) and the frame, written through regionViewer.cam/focus
const CINE = () => {
  const R = window.regionViewer;
  const noise = (t, s) => Math.sin(t * 13.1 + s) * 0.5 + Math.sin(t * 21.7 + s * 2.3) * 0.3 + Math.sin(t * 37.3 + s * 3.1) * 0.2;
  const sm = {pos: null, yaw: 0, vel: 0};
  window.__CINE = {
    reset() { sm.pos = null; sm.fix = null; },
    /** the subject: the player's car (or an AI car by index) */
    subject(ai) {
      if (ai !== undefined && ai !== null) { const m = R.aiMeshes()?.[ai]; if (m) return {p: m.position, yaw: m.rotation.y, v: 30}; }
      const d = R.drive(); if (!d) return null;
      return {p: d.car.position, yaw: d.ps.yaw, v: Math.abs(d.ps.forwardSpeed ?? d.ps.speedMps ?? 0)};
    },
    frame(c, k, t, ai) {
      const s = this.subject(ai); if (!s) return null;
      if (!sm.pos) { sm.pos = s.p.clone(); sm.yaw = s.yaw; sm.vel = s.v; }
      // a little lag on the follow moves (a real rig trails the car); the fixed ones look at the car itself
      sm.pos.lerp(s.p, 0.55); let dy = s.yaw - sm.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); sm.yaw += dy * 0.35; sm.vel += (s.v - sm.vel) * 0.2;
      const fx = Math.sin(sm.yaw), fz = Math.cos(sm.yaw), rx = Math.cos(sm.yaw), rz = -Math.sin(sm.yaw);
      const P = s.p, g = (x, z) => R.groundH(x, z);
      const sh = (c.shake ?? 0) * Math.min(1, sm.vel / 40);
      const jx = noise(t, 1) * 0.05 * sh, jy = noise(t, 2) * 0.04 * sh, jz = noise(t, 3) * 0.05 * sh;
      let cam, at;
      if (c.kind === 'chase') {
        cam = [P.x - fx * c.dist, P.y + c.h, P.z - fz * c.dist]; at = [P.x + fx * 6, P.y + 0.6, P.z + fz * 6];
      } else if (c.kind === 'side') {
        const sd = c.dist; cam = [P.x + rx * sd + fx * (c.lead ?? 0) * sd, P.y + c.h, P.z + rz * sd + fz * (c.lead ?? 0) * sd]; at = [P.x, P.y + 0.6, P.z];
      } else if (c.kind === 'front') {
        cam = [P.x + fx * c.dist, P.y + c.h, P.z + fz * c.dist]; at = [P.x, P.y + 0.6, P.z];
      } else if (c.kind === 'wheel') {
        const side = c.side ?? -1, fwd = c.front ? 1.35 : -1.3;
        cam = [P.x + rx * side * 1.55 + fx * (fwd + (c.front ? 0.9 : -0.9)), P.y + 0.42, P.z + rz * side * 1.55 + fz * (fwd + (c.front ? 0.9 : -0.9))];
        at = [P.x + rx * side * 0.85 + fx * fwd, P.y + 0.33, P.z + rz * side * 0.85 + fz * fwd];
      } else if (c.kind === 'drone') {
        const e = k * k * (3 - 2 * k);
        cam = [P.x - fx * (c.dist + c.back * e), P.y + c.h + c.rise * e, P.z - fz * (c.dist + c.back * e)]; at = [P.x + fx * 4, P.y, P.z + fz * 4];
      } else if (c.kind === 'pan') {
        // a fixed lens beside the road ahead of where the car was when the take began: it pans as the car comes through
        if (!sm.fix) { const x = P.x + fx * c.ahead + rx * c.side, z = P.z + fz * c.ahead + rz * c.side; sm.fix = [x, g(x, z) + c.h, z]; }
        cam = [...sm.fix]; at = [P.x, P.y + 0.6, P.z];
      } else if (c.kind === 'orbit') {
        const a = (c.a0 ?? 0) + k * (c.sweep ?? 1.2);
        cam = [P.x + Math.sin(sm.yaw + a) * c.dist, P.y + c.h, P.z + Math.cos(sm.yaw + a) * c.dist]; at = [P.x, P.y + 0.6, P.z];
      }
      if (c.kind !== 'pan' && c.kind !== 'wheel') cam[1] = Math.max(cam[1], g(cam[0], cam[2]) + 0.25);
      cam = [cam[0] + jx, cam[1] + jy, cam[2] + jz];
      R.camera.fov = c.fov; R.camera.updateProjectionMatrix();
      R.cam(cam[0], cam[1], cam[2], at[0], at[1], at[2]);
      const d = Math.hypot(cam[0] - P.x, cam[1] - P.y, cam[2] - P.z);
      R.focus(c.focus === false ? null : {at: c.focusAt ?? d, depth: c.depth ?? Math.max(0.6, d * (c.fov < 20 ? 0.12 : 0.4)), far: c.blur ?? 0.16, near: 0.3, maxPx: 3});
      return {d};
    },
  };
};

const GRAB = ({ms, aspect, force}) => {
  const lab = window.regionViewer.scene.getObjectByName('labels'); if (lab) lab.visible = false;
  window.regionViewer.scene.traverse((o) => { if (o.isSprite && o.material && o.material.depthTest === false) o.visible = false; });   // floating markers (station pins, place names) are HUD, not world
  const ab = () => window.regionViewer.asyncBuilds?.()?.skipped ?? 0, s0 = ab();
  window.__teaserClock.step(ms);
  const skipped = ab() - s0;
  if (skipped > 0 && !force) return {skipped, url: null};
  const c = window.regionViewer.renderer.domElement, w = c.width, h = Math.min(c.height, Math.round(c.width / aspect));
  const k = window.__teaserGrab || (window.__teaserGrab = document.createElement('canvas'));
  if (k.width !== w || k.height !== h) { k.width = w; k.height = h; }
  k.getContext('2d').drawImage(c, 0, Math.round((c.height - h) / 2), w, h, 0, 0, w, h);
  return {skipped: 0, url: k.toDataURL('image/jpeg', 0.94)};
};

const browser = await chromium.launch({headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio']});
const page = await browser.newPage({viewport: {width: W, height: H}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
const step = (ms) => page.evaluate((ms) => window.__teaserClock.step(ms), ms);
async function grab(ms) {
  let g = await page.evaluate(GRAB, {ms, aspect: W / SCOPE_H});
  for (let k = 0; g.skipped > 0 && k < 40; k++) {
    for (let j = 0; j < 40 && (await page.evaluate(() => window.regionViewer.asyncBuilds?.()?.pending ?? 0)) > 0; j++) await realWait(250);
    g = await page.evaluate(GRAB, {ms: 0, aspect: W / SCOPE_H, force: k === 39});
  }
  return Buffer.from(g.url.slice(g.url.indexOf(',') + 1), 'base64');
}

await page.addInitScript(TEASER_CLOCK);
await page.addInitScript(() => { try { localStorage.setItem('apex.dof', '1'); } catch { /* */ } });
await page.goto(`${URL0}/region.html?intro=off&telemetry=off&tier=high&strata=1&radiance=local&tex=v4&models=v4&neonfoliage=1&impostorRing=1&heroTrees=1`, {timeout: 300000});
for (let k = 0; !(await page.evaluate(() => !!(window.regionViewer && window.apexWorld)).catch(() => false)); k++) { if (k > 600) throw new Error('the region never loaded'); await realWait(1000); }
await page.evaluate(() => { window.regionViewer.asyncBuilds?.(true, 48); window.regionViewer.filmDetail(true); });
await page.evaluate(CINE);
log('region up');
await realWait(15000);
await page.evaluate(() => {
  const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
  const c = [...document.querySelectorAll('canvas')].sort((a, b) => area(b) - area(a))[0]; c.classList.add('teaser-cam');
  const s = document.createElement('style'); s.textContent = 'body *{visibility:hidden!important} canvas.teaser-cam{visibility:visible!important}'; document.head.append(s);
  window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.();
});

/** the autopilot: steers for a point ahead on the course line and brakes for the corners coming (speed from the curvature) */
const AUTOPILOT = (id) => {
  const R = window.regionViewer, C0 = R.meta.circuits[id], P0 = C0?.xz ?? window.coursePaths?.()[id];
  clearInterval(window.__apTimer); R.keys.clear();
  if (!P0) return false;
  const P = P0.map((v) => (Array.isArray(v) ? {x: v[0], z: v[1]} : v)), n = P.length, K = R.keys;
  const at = (i) => P[((i % n) + n) % n];
  const ahead = (i, m) => { let j = i, d = 0; while (d < m && j - i < n) { const a = at(j), b = at(j + 1); d += Math.hypot(b.x - a.x, b.z - a.z); j++; } return j; };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const head = (i) => { const a = at(i), b = at(ahead(i, 6)); return Math.atan2(b.x - a.x, b.z - a.z); };
  const vCorner = (i) => { const j = ahead(i, 14), turn = Math.abs(wrap(head(j) - head(i))); return turn < 0.02 ? 90 : Math.sqrt(9 * 14 / turn); };
  const st = window.__ap = {i: 0, sgn: undefined, brake: false};
  { const p = R.drive().ps.pos; let bd = 1e18; for (let k = 0; k < n; k++) { const d = (P[k].x - p.x) ** 2 + (P[k].z - p.z) ** 2; if (d < bd) { bd = d; st.i = k; } } }
  window.__apTimer = setInterval(() => {
    const d = R.drive(); if (!d) { K.clear(); return; }
    const ps = d.ps, p = ps.pos, v = Math.abs(ps.forwardSpeed);
    if (d.lock > 0) { K.clear(); return; }
    if (st.sgn === undefined) {
      if (v < 8) { K.add('KeyW'); return; }
      if (st.cal === undefined) { st.cal = ps.yaw; st.calN = 0; K.add('KeyD'); return; }
      if (++st.calN < 20) { K.add('KeyD'); return; }
      st.sgn = Math.sign(wrap(ps.yaw - st.cal)) || 1; K.delete('KeyD');
    }
    let best = st.i, bd = 1e18; for (let k = -10; k < 120; k++) { const j = ((st.i + k) % n + n) % n, q = P[j], dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (dd < bd) { bd = dd; best = j; } }
    st.i = best;
    const tgt = at(ahead(st.i, 7 + v * 0.45));
    const err = wrap(Math.atan2(tgt.x - p.x, tgt.z - p.z) - ps.yaw);
    let want = 90; for (let m = 0; m < 40 + v * v / 12; m += 6) want = Math.min(want, vCorner(ahead(st.i, m)) + m * 0.18);
    if (st.brake) want = 0;
    K.delete('KeyA'); K.delete('KeyD'); K.delete('KeyW'); K.delete('KeyS');
    if (err * st.sgn > 0.025) K.add('KeyD'); else if (err * st.sgn < -0.025) K.add('KeyA');
    if (v < want - 1) K.add('KeyW'); else if (v > want + 2.5) K.add('KeyS');
  }, 16);
  return true;
};

async function raceShot(s) {
  log('shot', s.id, s.circuit, s.car, s.tod, s.wx);
  await page.evaluate(() => window.__teaserClock.run());
  await page.evaluate((s) => {
    const R = window.regionViewer;
    clearInterval(window.__apTimer); R.keys.clear(); R.cam(); R.focus(null); window.__CINE.reset();
    try { R.stopDrive(); } catch { /* */ }
    const q = new URLSearchParams(location.search); q.set('car', s.car); history.replaceState(null, '', '?' + q.toString());
    localStorage.setItem('apex.wx', s.wx);
    window.setTod?.(s.tod); R.wx.setWeather(s.wx, true);
  }, s);
  await realWait(1500);
  await page.evaluate((s) => { window.regionViewer.startDrive(s.circuit); }, s);
  await realWait(3000);
  await page.evaluate((s) => { const b = [...document.querySelectorAll('.pt-btn')].find((x) => /skip/i.test(x.textContent)); b?.click(); document.activeElement?.blur?.(); window.setTod?.(s.tod); window.regionViewer.wx.setWeather(s.wx, true); window.regionViewer.filmDetail(true); }, s);
  const ok = await page.evaluate(AUTOPILOT, s.circuit);
  if (!ok) { log('  no course line for', s.circuit); return; }
  // the grid compiles and counts down in real time; then the race runs on the stepped clock
  for (let k = 0; k < 1200 && await page.evaluate(() => (window.regionViewer.drive()?.lock ?? 9) > 0.35); k++) await realWait(250);
  await page.evaluate(() => window.__teaserClock.freeze());
  log('  lights out; racing to', s.at, 's');
  for (let i = 0; i < s.at * FPS; i++) {
    if (s.brakeHard && i === Math.round((s.at - 0.4) * FPS)) await page.evaluate(() => { window.__ap.brake = true; });
    await step(1000 / FPS);
  }
  const d = path.join(OUT, s.id); fs.rmSync(d, {recursive: true, force: true}); fs.mkdirSync(d, {recursive: true});
  const n = Math.round(s.sec * FPS), keep = STILLS ? new Set([0, Math.floor(n / 2), n - 1]) : null;
  for (let i = 0; i < n; i++) {
    await page.evaluate(({c, k, t, ai}) => window.__CINE.frame(c, k, t, ai), {c: s.cam, k: i / Math.max(1, n - 1), t: i / FPS, ai: s.ai});
    if (keep && !keep.has(i)) { await step(1000 / FPS); continue; }
    fs.writeFileSync(path.join(d, String(i).padStart(5, '0') + '.jpg'), await grab(1000 / FPS));
  }
  log('  done', s.id);
}

for (const s of SHOTS) {
  if (ONLY && !ONLY.includes(s.id)) continue;
  try { await raceShot(s); } catch (e) { log('  shot failed', s.id, String(e).slice(0, 300)); }
}
await page.evaluate(() => { clearInterval(window.__apTimer); });
log('page errors', errors.slice(0, 8));
await browser.close();
log('done', OUT);
