// Apex water (waterPhysics.ts, Era Clash's waves / Floater / wake): drive a car off a lake shore into the open water and walk
// in after it, headless on the built play bundle, logging what the water does and saving a frame every 0.6 s.
// usage (repo root, a static server on public/ at APEX_PORT, default 4342):
//   node scripts/apex-water-capture.mjs D:/plajah-tmp/apex-water/run
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'D:/plajah-tmp/apex-water/run'); fs.mkdirSync(out, { recursive: true });
const PORT = process.env.APEX_PORT || '4342', TIER = process.env.TIER || 'mid';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({
  channel: 'chromium', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu',
    '--use-webgpu-power-preference=default-high-performance', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${PORT}/games/apex/play/region.html?renderer=webgpu&telemetry=off&tier=${TIER}`, { timeout: 180000 });
await page.waitForFunction(() => window.regionViewer && window.apexWorld && window.apexWater, null, { timeout: 600000, polling: 1000 });
await page.evaluate(() => { window.govOff = true; });
await page.waitForTimeout(5000);
log('renderer', await page.evaluate(() => (window.regionViewer.renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2')), 'tier', await page.evaluate(() => window.regionViewer.perfTier()));

// a lake shore: open water (a strong swell) with gentle dry land east of it, nearest the map's middle
const spot = await page.evaluate(() => {
  const R = window.regionViewer, W = window.apexWater, M = R.meta, L = -0.3;
  const hw = M.width * M.mpp / 2, hh = M.height * M.mpp / 2, cands = [];
  for (let x = -hw + 400; x < hw - 400; x += 300) for (let z = -hh + 400; z < hh - 400; z += 300) {
    if (R.hAt(x, z) > L - 3 || W.field.ampAt(x, z) < 0.6) continue;
    for (const [dx, dz] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
      let d = 0; for (; d < 900 && R.hAt(x + dx * d, z + dz * d) < L; d += 4);
      if (d >= 900) continue;
      const sx = x + dx * d, sz = z + dz * d;
      // 40 m inland: dry, gentle, not much above the water; the water 30 m out already deep enough to float a car
      const ix = sx + dx * 40, iz = sz + dz * 40, gi = R.groundH(ix, iz);
      if (gi > 4 || gi < L + 0.3 || Math.abs(R.groundH(sx + dx * 20, sz + dz * 20) - gi) > 2.5) continue;
      if (L - R.hAt(sx - dx * 30, sz - dz * 30) < 1.4) continue;
      cands.push({ x: ix, z: iz, yaw: Math.atan2(-dx, -dz), shore: [sx, sz], amp: W.field.ampAt(sx - dx * 60, sz - dz * 60), r: Math.hypot(ix, iz) });
    }
  }
  // the most open water first (the strongest swell 60 m out), then the nearest the middle
  cands.sort((a, b) => (b.amp > 0.45 ? 1 : 0) - (a.amp > 0.45 ? 1 : 0) || a.r - b.r);
  return { n: cands.length, best: cands[0], amps: cands.slice(0, 5).map((c) => c.amp) };
});
log('shore candidates', spot.n, JSON.stringify(spot.best), spot.amps);
if (!spot.best) { await browser.close(); process.exit(1); }
const S = spot.best;
fs.writeFileSync(path.join(out, 'spot.json'), JSON.stringify(spot, null, 1));

await page.evaluate(() => { const R = window.regionViewer; R.wx.setWeather?.('clear', true, true); });
await page.evaluate((S) => { window.regionViewer.freeAt([S.x, S.z], [S.x + Math.sin(S.yaw) * 20, S.z + Math.cos(S.yaw) * 20]); }, S);
await page.waitForTimeout(1500);
await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', { name: 'Skip' }).click({ timeout: 2000 }).catch(() => {});
const went = await page.waitForFunction(() => { const d = window.regionViewer.drive(); return d && d.lock <= 0 && (d.readyHold ?? 0) <= 0; }, null, { timeout: 150000, polling: 200 }).then(() => true, () => false);
if (!went) { await page.evaluate(() => { const d = window.regionViewer.drive(); if (d) { d.lock = 0; d.readyHold = 0; } }); await page.waitForTimeout(3000); }
await page.evaluate(() => document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }));
await page.waitForFunction(() => { const d = window.regionViewer.drive(), c = window.regionViewer.camera; return d && c.position.distanceTo(d.car.position) < 14; }, null, { timeout: 300000, polling: 500 }).catch(() => log('camera never closed in'));
await page.waitForTimeout(2500);

const state = () => page.evaluate(() => {
  const d = window.regionViewer.drive(), W = window.apexWater, o = W.car.out, wk = window.apexWorld.walker;
  const p = d.ps.pos;
  return { t: performance.now() / 1000, x: +p.x.toFixed(1), z: +p.z.toFixed(1), kmh: Math.round(Math.hypot(d.ps.vel.x, d.ps.vel.z) * 3.6), depth: +o.depth.toFixed(2), float: +o.float.toFixed(2), carY: +d.car.position.y.toFixed(2),
    surf: W.surfaceAt(p.x, p.z), swell: +W.field.swell.toFixed(2), amp: +W.field.ampAt(p.x, p.z).toFixed(2), floatT: +W.car.floatT.toFixed(1),
    walker: wk.active ? { x: +wk.pos.x.toFixed(1), z: +wk.pos.z.toFixed(1), y: +wk.pos.y.toFixed(2), wade: +wk.wade.toFixed(2), swimming: wk.swimming, surf: W.surfaceAt(wk.pos.x, wk.pos.z) } : null };
});
const rows = [];
async function shoot(tag, n, every) {
  for (let i = 0; i < n; i++) {
    const t0 = Date.now();
    await page.screenshot({ timeout: 180000, path: path.join(out, `${tag}_${String(i).padStart(2, '0')}.jpg`), type: 'jpeg', quality: 80 }).catch((e) => log('shot', e.message));
    const s = await state(); rows.push({ tag, i, ...s }); log(tag, i, JSON.stringify(s));
    const left = every - (Date.now() - t0); if (left > 0) await page.waitForTimeout(left);
  }
}
// drive in: full throttle off the shore into the lake
await page.keyboard.down('KeyW');
await shoot('car', 10, 600);
await page.keyboard.up('KeyW');
await shoot('carfloat', 14, 900);   // afloat, drifting, sinking (and back at the start)

// on foot: back at the shore, out of the car, walk into the lake and swim
await page.evaluate((S) => { window.regionViewer.freeAt([S.x, S.z], [S.x + Math.sin(S.yaw) * 20, S.z + Math.cos(S.yaw) * 20]); }, S);
await page.waitForFunction(() => { const d = window.regionViewer.drive(); return d && d.lock <= 0 && (d.readyHold ?? 0) <= 0; }, null, { timeout: 150000, polling: 200 }).catch(() => page.evaluate(() => { const d = window.regionViewer.drive(); if (d) { d.lock = 0; d.readyHold = 0; } }));
await page.waitForTimeout(2500);
await page.keyboard.press('KeyG');
await page.waitForFunction(() => window.apexWorld.walker.active, null, { timeout: 20000, polling: 200 }).catch(() => log('walker did not get out'));
await page.waitForTimeout(1500);
await page.evaluate((S) => { const w = window.apexWorld.walker, fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); w.pos.set(S.x + fx * 22, window.regionViewer.groundH(S.x + fx * 22, S.z + fz * 22), S.z + fz * 22); w.yaw = S.yaw; w.camYaw = S.yaw; w.motor.reset?.(S.yaw); }, S);
await page.waitForTimeout(1500);
await page.keyboard.down('KeyW');
await shoot('foot', 26, 900);
await page.keyboard.up('KeyW');
await shoot('foot_tread', 4, 900);

// the open lake itself: a low camera 120 m out over the swell, looking along it
await page.evaluate((S) => { const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw), x = S.shore[0] + fx * 120, z = S.shore[1] + fz * 120; window.regionViewer.cam(x, 2.2, z, x + fz * 60, -0.6, z - fx * 60); }, S);
await page.waitForTimeout(2500);
await shoot('swell', 3, 1200);
fs.writeFileSync(path.join(out, 'log.json'), JSON.stringify({ spot, rows, errors }, null, 1));
log('errors', errors.length, errors.slice(0, 5));
await browser.close();
