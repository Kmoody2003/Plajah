// Race-start check (headless): starts a race, holds the throttle from the lights as a player would, and logs every car's position, yaw,
// speed and distance from the course line from the grid drop through the first 10 s of racing. Reports: grid drift and vertical bounce
// while the lights hold, the player's jump at the fly-in handover, each car's heading error and sideways drift in the first 5 s, and any
// car that leaves the road (lateral offset past the track half width) in the first 10 s.
// usage (repo root): APEX_URL=http://127.0.0.1:4366 CIRCUIT=superior_range_circuit [RENDERER=webgpu] [TIER=mid] [EXTRA=&x=1] node scripts/apex-start-check.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'start-check'); fs.mkdirSync(out, {recursive: true});
const CIRCUIT = process.env.CIRCUIT || 'superior_range_circuit', RENDERER = process.env.RENDERER || 'webgpu', TIER = process.env.TIER || '';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({args: ['--mute-audio', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.goto(`${process.env.APEX_URL || 'http://127.0.0.1:4366'}/region.html?renderer=${RENDERER}&telemetry=off${TIER ? `&tier=${TIER}` : ''}${process.env.EXTRA || ''}`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 400000, polling: 1000});
if (TIER) await page.evaluate(() => { window.govOff = true; });
await page.waitForTimeout(10000);
// sampler: every 50 ms of wall clock while a race is set up, from the grid drop until 10 s after the lights
await page.evaluate(() => {
  const R = window.regionViewer;
  window.__st = {rows: [], goAt: null, handover: null};
  window.__stTimer = setInterval(() => {
    const d = R.drive(), comp = R.competition();
    if (!d || !comp) return;
    const S = window.__st, now = performance.now();
    const locked = d.lock > 0 || d.readyHold > 0;
    if (!locked && S.goAt === null) {
      S.goAt = now;
      // the fly-in hands over: where the car is drawn vs where its physics is, and where the chase camera is
      S.handover = {car: [d.car.position.x, d.car.position.y, d.car.position.z], ps: [d.ps.pos.x, d.ps.pos.y, d.ps.pos.z], start: [d.startPos.x, d.startPos.y, d.startPos.z], cam: [R.camera.position.x, R.camera.position.y, R.camera.position.z]};
    }
    const t = S.goAt === null ? -1 : (now - S.goAt) / 1000;
    if (t > 10.2) { clearInterval(window.__stTimer); S.done = true; return; }
    const cars = comp.racers.map((r) => {
      const st = r.isPlayer ? d.ps : r.state;
      const pr = comp.projectToSpline(st.pos.x, st.pos.z, r.splineT);
      const sp = comp.sampleAtT(pr.t);
      const trackYaw = Math.atan2(sp.tanX, sp.tanZ);
      let yawErr = st.yaw - trackYaw; while (yawErr > Math.PI) yawErr -= 2 * Math.PI; while (yawErr < -Math.PI) yawErr += 2 * Math.PI;
      return {id: r.id, x: +st.pos.x.toFixed(2), y: +st.pos.y.toFixed(3), z: +st.pos.z.toFixed(2), yaw: +st.yaw.toFixed(3), v: +(st.speedMps ?? 0).toFixed(2), lat: +pr.lateralOffset.toFixed(2), yawErr: +yawErr.toFixed(3), gy: +R.groundH(st.pos.x, st.pos.z).toFixed(3)};
    });
    S.rows.push({t: +t.toFixed(2), locked, cars, carY: +d.car.position.y.toFixed(3), carPitch: +d.car.rotation.x.toFixed(3), carRoll: +d.car.rotation.z.toFixed(3)});
  }, 50);
});
await page.evaluate((c) => { window.regionViewer.wx.setWeather('partly', true); window.regionViewer.startDrive(c); }, CIRCUIT);
await page.waitForTimeout(1500);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 3000}).catch(() => {});
// a player holds the throttle through the lights
await page.keyboard.down('KeyW');
await page.waitForFunction(() => window.__st?.goAt !== null && window.__st?.goAt !== undefined, null, {timeout: 400000, polling: 500}).catch(() => log('the lights never went out'));
await page.waitForTimeout(1200);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 1500}).catch(() => {});
await page.waitForFunction(() => window.__st?.done, null, {timeout: 240000, polling: 500}).catch(() => log('sampler did not finish'));
await page.keyboard.up('KeyW');
await page.screenshot({path: path.join(out, 'after-10s.png')});
const S = await page.evaluate(() => window.__st);
fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(S));
await browser.close();

// ---- analysis
const HALF = Number(process.env.HALF || 7.2);
const pre = S.rows.filter((r) => r.locked), post = S.rows.filter((r) => !r.locked && r.t >= 0);
const ids = (S.rows[0]?.cars ?? []).map((c) => c.id);
const by = (rows, id) => rows.map((r) => ({t: r.t, ...r.cars.find((c) => c.id === id)}));
const summary = {circuit: CIRCUIT, samples: S.rows.length, handover: S.handover, cars: {}};
for (const id of ids) {
  const a = by(pre, id), b = by(post, id), f5 = b.filter((r) => r.t <= 5), f10 = b.filter((r) => r.t <= 10);
  const lastPre = a[a.length - 1], first = a[0];
  const drift = first && lastPre ? Math.hypot(lastPre.x - first.x, lastPre.z - first.z) : null;
  const yRange = a.length ? Math.max(...a.map((r) => r.y)) - Math.min(...a.map((r) => r.y)) : null;
  const yAboveGround = a.length ? Math.max(...a.map((r) => Math.abs(r.y - r.gy))) : null;
  const maxYawErr5 = f5.length ? Math.max(...f5.map((r) => Math.abs(r.yawErr))) : null;
  const latStart = f5[0]?.lat, latDrift5 = f5.length ? Math.max(...f5.map((r) => Math.abs(r.lat - latStart))) : null;
  const maxLat10 = f10.length ? Math.max(...f10.map((r) => Math.abs(r.lat))) : null;
  const v5 = f5.length ? f5[f5.length - 1].v : null;
  summary.cars[id] = {gridDrift: drift && +drift.toFixed(2), gridYRange: yRange && +yRange.toFixed(3), gridYOffGround: yAboveGround && +yAboveGround.toFixed(3), maxYawErr5: maxYawErr5 && +maxYawErr5.toFixed(3), latDrift5: latDrift5 && +latDrift5.toFixed(2), maxLat10: maxLat10 && +maxLat10.toFixed(2), offRoad10: maxLat10 !== null && maxLat10 > HALF, v5};
}
// a compact first-5-s table: every 0.5 s, each car's position, yaw and speed
const table = [];
for (let t = 0; t <= 5.01; t += 0.5) {
  const r = post.reduce((best, x) => (Math.abs(x.t - t) < Math.abs((best?.t ?? 1e9) - t) ? x : best), null);
  if (r) table.push({t: r.t, cars: r.cars.map((c) => `${c.id} (${c.x},${c.z}) yaw ${c.yaw} v ${c.v} lat ${c.lat}`)});
}
summary.first5 = table;
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
log('handover', JSON.stringify(S.handover));
for (const [id, c] of Object.entries(summary.cars)) log(id, JSON.stringify(c));
for (const row of table) log('t', row.t, row.cars.join(' | '));
log('errors', errors.length, errors.slice(0, 5));
