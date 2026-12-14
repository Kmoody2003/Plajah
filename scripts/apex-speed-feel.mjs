// Apex sense of speed, measured in the running game (dev server, real WebGPU): for each held speed the car is put back on the same straight,
// cruised there (velocity set along the heading every 8 ms; the physics still integrates the position), and the script reports:
//   honesty : the speed the world actually moves at (car displacement / wall time) against the held speed, at the natural frame rate and with
//             the frame rate forced down to ~14 fps (a busy main thread), the way the frame drops in rain play it
//   camera  : field of view, distance and height of the camera over the car, its pitch, where the horizon sits on screen
//   post    : the speed cue strength (fx), the motion-blur shutter fraction and the edge-streak amount the post stage is fed
//   scale   : the car's box, the paved width across the car (probed sideways), the camera's ground height
// and saves a 4-frame filmstrip per speed (0.25 s apart).
// usage (repo root): APEX_PORT=4332 node scripts/apex-speed-feel.mjs D:/plajah-tmp/apex-speed/before   (~6-9 GB RAM: check first)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'D:/plajah-tmp/apex-speed/run'); fs.mkdirSync(out, {recursive: true});
const PORT = process.env.APEX_PORT || '4332', TIER = process.env.TIER || 'high', VIEWS = (process.env.VIEWS || '0,2').split(',').map(Number);
const SPEEDS = (process.env.SPEEDS || '30,70,120').split(',').map(Number);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu',
    '--use-webgpu-power-preference=default-high-performance', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
// other sessions edit the source the dev server serves: Vite's hot reload would restart the page mid-run. Hold the HMR socket shut.
await page.addInitScript(() => {
  const WS = window.WebSocket;
  window.WebSocket = function (url, protocols) {
    if (protocols === 'vite-hmr' || (Array.isArray(protocols) && protocols.includes('vite-hmr')) || String(url).includes('token=')) {
      return { readyState: 0, send() {}, close() {}, addEventListener() {}, removeEventListener() {} };
    }
    return new WS(url, protocols);
  };
  window.WebSocket.prototype = WS.prototype; Object.assign(window.WebSocket, { OPEN: 1, CLOSED: 3, CONNECTING: 0, CLOSING: 2 });
});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
await page.goto(`http://127.0.0.1:${PORT}/region.html?renderer=webgpu&telemetry=off&tier=${TIER}${process.env.EXTRA || ''}`, {timeout: 180000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld, null, {timeout: 600000, polling: 1000});
await page.evaluate(() => { window.govOff = true; });
await page.waitForTimeout(6000);
const renderer = await page.evaluate(() => (window.regionViewer.renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2'));
log('renderer', renderer, 'tier', await page.evaluate(() => window.regionViewer.perfTier()));
await page.evaluate(() => { const R = window.regionViewer; R.wx.setWeather?.('clear', true, true); if (window.__SPAWN) window.regionViewer.freeAt(...window.__SPAWN); else R.startDrive('free'); });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 2000}).catch(() => {});
const went = await page.waitForFunction(() => { const d = window.regionViewer.drive(); return d && d.lock <= 0 && (d.readyHold ?? 0) <= 0; }, null, {timeout: 150000, polling: 200}).then(() => true, () => false);
if (!went) {   // something still holds the start (a show, a briefing): note what, then open it; the measurement does not need the start sequence
  log('start held', JSON.stringify(await page.evaluate(() => { const d = window.regionViewer.drive(); return d ? {lock: d.lock, readyHold: d.readyHold, gridCompiled: d.gridCompiled} : null; })));
  await page.screenshot({timeout: 180000, path: path.join(out, 'start_held.jpg')}).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {}); await page.keyboard.press('Enter').catch(() => {});
  await page.evaluate(() => { const d = window.regionViewer.drive(); if (d) { d.lock = 0; d.readyHold = 0; } });
  await page.waitForTimeout(3000);
}
await page.evaluate(() => document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }));
// the drone fly-in has landed: the camera sits behind the car
await page.waitForFunction(() => { const d = window.regionViewer.drive(), c = window.regionViewer.camera; return d && c.position.distanceTo(d.car.position) < 14; }, null, {timeout: 300000, polling: 500});
await page.waitForTimeout(1500);

// the straight: from the spawn, along its heading
const spawn = await page.evaluate(() => { const d = window.regionViewer.drive(); return {x: d.ps.pos.x, y: d.ps.pos.y, z: d.ps.pos.z, yaw: d.ps.yaw}; });
const scale = await page.evaluate((sp) => {
  const d = window.regionViewer.drive(), L = window.__lumina;
  const THREE_box = (o) => { o.updateMatrixWorld(true); const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; const v = {x: 0, y: 0, z: 0};
    // the car's own frame: unrotate by its yaw
    const c = Math.cos(-sp.yaw), s = Math.sin(-sp.yaw);
    o.traverse((m) => { if (!m.isMesh || !m.geometry?.attributes?.position || !m.visible || m.material?.transparent || /light|beam|cone|shadow|spray|glow|flare/i.test(m.name)) return; const p = m.geometry.attributes.position, e = m.matrixWorld.elements;
      const step = Math.max(1, Math.floor(p.count / 4000));
      for (let i = 0; i < p.count; i += step) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        v.x = e[0] * x + e[4] * y + e[8] * z + e[12] - o.position.x; v.y = e[1] * x + e[5] * y + e[9] * z + e[13] - o.position.y; v.z = e[2] * x + e[6] * y + e[10] * z + e[14] - o.position.z;
        const lx = v.x * c + v.z * s, lz = -v.x * s + v.z * c; const a = [lx, v.y, lz]; for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[k]); mx[k] = Math.max(mx[k], a[k]); } } });
    return {widthM: +(mx[0] - mn[0]).toFixed(2), heightM: +(mx[1] - mn[1]).toFixed(2), lengthM: +(mx[2] - mn[2]).toFixed(2)}; };
  const car = THREE_box(d.car);
  // paved width across the car, every 20 m along the straight for 200 m
  const pav = [], straight = [];
  if (L?.gh) for (let a = 0; a <= 200; a += 20) {
    const fx = Math.sin(sp.yaw), fz = Math.cos(sp.yaw), rx = Math.cos(sp.yaw), rz = -Math.sin(sp.yaw);
    const cx = sp.x + fx * a, cz = sp.z + fz * a;
    const paved = (o) => { const r = L.gh(cx + rx * o, cz + rz * o, sp.y); return r[1] === 'asphalt' || r[1] === 'concrete' || r[1] === 'road'; };
    let l = 0, r = 0; for (; l < 40 && paved(-l - 0.25); l += 0.25); for (; r < 40 && paved(r + 0.25); r += 0.25);
    pav.push(+(l + r).toFixed(2)); straight.push(L.gh(cx, cz, sp.y)[1]);
  }
  return {car, pavedWidthM: pav, surfaceAlong: straight};
}, spawn);
log('scale', JSON.stringify(scale));

await page.evaluate(() => {
  const W = window;
  W.__hold = null; W.__slow = 0;
  const slowLoop = () => { if (W.__slow > 0) { const t = performance.now(); while (performance.now() - t < W.__slow) { /* a busy main thread */ } } requestAnimationFrame(slowLoop); };
  requestAnimationFrame(slowLoop);
  W.__cruise = (sp, v) => {
    clearInterval(W.__hold); const d = W.regionViewer.drive(), ps = d.ps;
    ps.pos.set(sp.x, sp.y, sp.z); ps.yaw = sp.yaw; ps.angularVel = 0; ps.vel.x = Math.sin(sp.yaw) * v; ps.vel.z = Math.cos(sp.yaw) * v;
    W.__hold = setInterval(() => { ps.yaw = sp.yaw; ps.angularVel = 0; ps.vel.x = Math.sin(sp.yaw) * v; ps.vel.z = Math.cos(sp.yaw) * v; }, 8);
  };
  W.__measure = (ms) => new Promise((res) => {
    const d = W.regionViewer.drive(), cam = W.regionViewer.camera; const p0 = {x: d.car.position.x, z: d.car.position.z}, t0 = performance.now(); let frames = 0;
    const f = () => { frames++; if (performance.now() - t0 < ms) { requestAnimationFrame(f); return; }
      const t = (performance.now() - t0) / 1000, dist = Math.hypot(d.car.position.x - p0.x, d.car.position.z - p0.z);
      const fwd = cam.getWorldDirection(cam.position.clone()), pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))) * 180 / Math.PI;
      const hz = cam.position.clone(); hz.x += fwd.x * 1e4; hz.z += fwd.z * 1e4; hz.project(cam);
      const camToCar = Math.hypot(cam.position.x - d.car.position.x, cam.position.z - d.car.position.z);
      const hfov = 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect) * 180 / Math.PI;
      res({worldMph: +(dist / t * 2.23694).toFixed(1), shownMph: +(d.ps.speedMps * 2.23694).toFixed(1), fps: +(frames / t).toFixed(1),
        vfov: +cam.fov.toFixed(1), hfov: +hfov.toFixed(1), camBackM: +camToCar.toFixed(2), camUpM: +(cam.position.y - d.car.position.y).toFixed(2),
        pitchDeg: +pitch.toFixed(1), horizonFromBottom: +((hz.y * 0.5 + 0.5)).toFixed(3)});
    }; requestAnimationFrame(f);
  });
});
const rows = [];
for (const view of VIEWS) {
  await page.evaluate((v) => { const d = window.regionViewer.drive(); d.camView = v; if (v < 2) { d.camDist = [6.0, 8.8][v]; d.camH = [2.0, 2.9][v]; } }, view);
  for (const mph of SPEEDS) {
    await page.evaluate(([sp, v]) => window.__cruise(sp, v), [spawn, mph / 2.23694]);
    await page.waitForTimeout(1300);
    const m = await page.evaluate(() => window.__measure(1000));
    for (let i = 0; i < 4; i++) { await page.screenshot({timeout: 180000, path: path.join(out, `v${view}_${String(mph).padStart(3, '0')}_${i}.jpg`), quality: 82}); await page.waitForTimeout(250); }
    const feel = await page.evaluate(() => window.__speedFeelNow?.() ?? null);
    rows.push({view, mph, ...m, feel}); log(JSON.stringify(rows.at(-1)));
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({renderer, spawn, scale, rows, errors: errors.slice(0, 8)}, null, 1));
  }
}
// honesty at a low frame rate: 70 mph with the main thread busy ~65 ms a frame
await page.evaluate(() => { const d = window.regionViewer.drive(); d.camView = 0; d.camDist = 6.0; d.camH = 2.0; });
await page.evaluate(([sp, v]) => window.__cruise(sp, v), [spawn, 70 / 2.23694]);
await page.evaluate(() => { window.__slow = 65; });
await page.waitForTimeout(1500);
const lowFps = await page.evaluate(() => window.__measure(3000));
await page.evaluate(() => { window.__slow = 0; clearInterval(window.__hold); });
log('lowFps', JSON.stringify(lowFps));
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({renderer, spawn, scale, rows, lowFps, errors: errors.slice(0, 8)}, null, 1));
await browser.close();
