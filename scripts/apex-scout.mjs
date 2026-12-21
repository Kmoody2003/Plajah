// Apex teaser location scout: one or a few real stills per place in the 60 s plan (docs/apex/TEASER_60_COUNCIL_PLAN.md),
// at the light and weather the plan gives it. Same capture as apex-teaser.mjs (installed Chrome, stepped clock, canvas reads).
// usage: node scripts/apex-scout.mjs [--out D:/plajah-tmp/apex-scout] [--only kettle,oval] [--url http://127.0.0.1:4337]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const OUT = path.resolve(arg('out', 'D:/plajah-tmp/apex-scout'));
const URL0 = arg('url', 'http://127.0.0.1:4337');
const QFLAGS = arg('q', '&strata=1&radiance=local&tex=v4&models=v4&neonfoliage=1&impostorRing=1&heroTrees=1');
const ONLY = arg('only', '') ? arg('only').split(',') : null;
const W = 1920, H = 1080, SCOPE_H = 804;
fs.mkdirSync(OUT, {recursive: true});
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s]`, ...a);
const realWait = (ms) => new Promise((r) => setTimeout(r, ms));

// each place: how to get there (a free-roam spawn p facing q), the light, the weather, and camera set-ups [pos, look-at, fov, focus m]
// heights are added to the ground under each point (y is metres above ground)
const PLACES = [
  {name: 'kettle_dew', tod: 'sunrise', wx: 'clear', p: [-1520, 1380], q: [-1460, 1490], cams: [[[0.6, 0.12, -1.2], [3, 0.25, 2], 30, 0.6], [[-3, 1.2, -6], [0, 0.8, 6], 40, 6]]},
  {name: 'kettle_lake', tod: 'golden', wx: 'clear', p: [-1520, 1380], q: [-1460, 1490], cams: [[[-14, 2, -10], [0, 1, 8], 28, 16], [[-60, 30, -60], [0, 0, 40], 45, 70]]},
  {name: 'rally_pinewood', tod: 'golden', wx: 'clear', p: [-1639, -1224], q: [-1600, -1180], cams: [[[6, 0.8, 4], [0, 0.8, -12], 35, 12], [[-25, 18, -25], [0, 0, 10], 40, 30]]},
  {name: 'oval', tod: 'golden', wx: 'clear', p: [3250, -5800], q: [3350, -5800], cams: [[[0, 3, 0], [300, 8, 0], 30, 300], [[0, 3, 0], [-300, 8, 0], 30, 300], [[0, 3, 0], [0, 8, 300], 30, 300]]},
  {name: 'derby_speedbowl', tod: 'golden', wx: 'clear', p: [3150, -1325], q: [3180, -1325], cams: [[[0, 3, -6], [10, 1, 0], 35, 10], [[-40, 25, -40], [0, 0, 0], 40, 50]]},
  {name: 'fest_main_night', tod: 'night', wx: 'clear', p: [-6670, 2984.6 - 80], q: [-6670, 2984.6], cams: [[[0, 2, -20], [0, 6, 60], 40, 60], [[-80, 30, -60], [0, 5, 60], 35, 100]]},
];
// on the circuits themselves: a point a fraction of the way round, the road ahead, a low roadside lens and a high wide
const ROAD = [[[5, 1.1, -6], [-1, 1.0, 14], 32, 16], [[-30, 22, -35], [0, 0, 30], 40, 50]];
for (const [name, circuit, at, tod, wx] of [
  ['superior_coast_rain', 'superior_range_circuit', 0.12, 'clear', 'rain'], ['superior_pass_overcast', 'superior_range_circuit', 0.6, 'clear', 'overcast'],
  ['escarpment_stair', 'escarpment_circuit', 0.35, 'golden', 'clear'], ['escarpment_viaduct', 'escarpment_circuit', 0.72, 'clear', 'overcast'],
  ['ironport_day', 'ironport_grand_circuit', 0.25, 'clear', 'partly'], ['ironport_night_rain', 'ironport_grand_circuit', 0.55, 'night', 'rain'],
  ['harbor_night', 'harbor_district_circuit', 0.4, 'night', 'clear'], ['civic_golden', 'civic_riverfront_circuit', 0.3, 'golden', 'clear'],
]) PLACES.push({name, circuit, at, tod, wx, cams: ROAD});
// the heist bank: an Ironport Savings Bank tower (city.json), both faces (which one is the front is read off the stills)
for (const [tag, bx, bz, rot, d] of [['a', 6008.4, 1955.2, 1.6987, 12], ['b', 5096.4, 2393.2, -0.4628, 14.9]]) {
  for (const s of [1, -1]) {
    const fx = Math.sin(rot) * s, fz = Math.cos(rot) * s, r = d / 2 + 12;
    PLACES.push({name: `bank_${tag}${s > 0 ? '' : '_back'}`, tod: 'night', wx: 'rain', p: [bx + fx * r, bz + fz * r], q: [bx, bz],
      cams: [[[0, 1.4, -3], [0, 7, 14], 38, 14], [[9, 1.0, 1], [-5, 2.5, 11], 32, 13]]});
  }
}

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
const GRAB = ({ms, aspect, force}) => {
  const lab = window.regionViewer.scene.getObjectByName('labels'); if (lab) lab.visible = false;
  window.regionViewer.scene.traverse((o) => { if (o.isSprite && o.material && o.material.depthTest === false) o.visible = false; });   // floating markers (station pins, place names) are HUD, not world   // the map's floating place names
  const ab = () => window.regionViewer.asyncBuilds?.()?.skipped ?? 0, s0 = ab();
  window.__teaserClock.step(ms);
  const skipped = ab() - s0;
  if (skipped > 0 && !force) return {skipped, url: null};
  const c = window.regionViewer.renderer.domElement, w = c.width, h = Math.min(c.height, Math.round(c.width / aspect));
  const k = window.__teaserGrab || (window.__teaserGrab = document.createElement('canvas'));
  if (k.width !== w || k.height !== h) { k.width = w; k.height = h; }
  k.getContext('2d').drawImage(c, 0, Math.round((c.height - h) / 2), w, h, 0, 0, w, h);
  return {skipped: 0, url: k.toDataURL('image/jpeg', 0.93)};
};

const browser = await chromium.launch({headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio']});
const page = await browser.newPage({viewport: {width: W, height: H}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
async function grab(name) {
  let g = await page.evaluate(GRAB, {ms: 1000 / 30, aspect: W / SCOPE_H});
  for (let k = 0; g.skipped > 0 && k < 40; k++) {
    for (let j = 0; j < 40 && (await page.evaluate(() => window.regionViewer.asyncBuilds?.()?.pending ?? 0)) > 0; j++) await realWait(250);
    g = await page.evaluate(GRAB, {ms: 0, aspect: W / SCOPE_H, force: k === 39});
  }
  fs.writeFileSync(path.join(OUT, name + '.jpg'), Buffer.from(g.url.slice(g.url.indexOf(',') + 1), 'base64'));
}
await page.addInitScript(TEASER_CLOCK);
await page.goto(`${URL0}/region.html?intro=off&telemetry=off&tier=high${QFLAGS}`, {timeout: 300000});
for (let k = 0; !(await page.evaluate(() => !!(window.regionViewer && window.apexWorld)).catch(() => false)); k++) { if (k > 600) throw new Error('the region never loaded'); await realWait(1000); }
await page.evaluate(() => { window.regionViewer.asyncBuilds?.(true, 48); window.regionViewer.filmDetail(true); });
log('region up');
await realWait(15000);
await page.evaluate(() => {
  const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
  const c = [...document.querySelectorAll('canvas')].sort((a, b) => area(b) - area(a))[0]; c.classList.add('teaser-cam');
  const s = document.createElement('style'); s.textContent = 'body *{visibility:hidden!important} canvas.teaser-cam{visibility:visible!important}'; document.head.append(s);
  window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.();
});

for (const pl of PLACES) {
  if (ONLY && !ONLY.includes(pl.name)) continue;
  log('place', pl.name);
  await page.evaluate(() => window.__teaserClock.run());
  await page.evaluate((pl) => {
    const R = window.regionViewer;
    window.setTod?.(pl.tod); R.wx.setWeather(pl.wx, true);
    R.cam(); R.focus(null);
    if (pl.circuit) {
      const C0 = R.meta.circuits[pl.circuit]; if (!C0) return {...pl, p: null, skip: true}; const P = C0.xz ?? C0, pt = (k) => { const v = P[Math.floor(((k % 1) + 1) % 1 * P.length)]; return Array.isArray(v) ? v : [v.x, v.z]; };
      pl.p = pt(pl.at); pl.q = pt(pl.at + 0.004);
    }
    if (pl.p) R.freeAt(pl.p, pl.q); else { R.stopDrive?.(); R.preset(pl.preset); }
    return pl;
  }, pl).then((r) => Object.assign(pl, r));
  if (pl.skip) { log('  no such circuit', pl.circuit); continue; }
  await realWait(2500);
  await page.evaluate((pl) => { const R = window.regionViewer; window.setTod?.(pl.tod); R.wx.setWeather(pl.wx, true); }, pl);
  await page.evaluate(() => window.regionViewer.filmDetail(true));
  await realWait(16000);                                                   // stream the place in
  await page.evaluate(() => window.__teaserClock.freeze());
  for (let i = 0; i < 10; i++) await page.evaluate(() => window.__teaserClock.step(1000 / 30));
  if (!pl.cams.length) { await grab(pl.name); continue; }
  for (let c = 0; c < pl.cams.length; c++) {
    await page.evaluate(({pl, c}) => {
      const R = window.regionViewer, [o, t, fov, f] = pl.cams[c];
      const d = R.drive(), base = d?.car?.position ?? {x: pl.p[0], y: 0, z: pl.p[1]};
      const yaw = Math.atan2(pl.q[0] - pl.p[0], pl.q[1] - pl.p[1]), cs = Math.cos(yaw), sn = Math.sin(yaw);
      const W = (v) => { const x = base.x + v[0] * cs + v[2] * sn, z = base.z - v[0] * sn + v[2] * cs; return [x, R.groundH(x, z) + v[1], z]; };
      const a = W(o), b = W(t);
      R.camera.fov = fov; R.camera.updateProjectionMatrix();
      R.cam(a[0], a[1], a[2], b[0], b[1], b[2]);
      R.focus({at: f});
    }, {pl, c});
    for (let i = 0; i < 6; i++) await page.evaluate(() => window.__teaserClock.step(1000 / 30));
    await grab(`${pl.name}_${c}`);
  }
}
// the cast lineup: every look with a fitted head, side by side in golden light, full length and a head-and-shoulders pass
if (!ONLY || ONLY.includes('cast')) {
  log('cast lineup');
  await page.evaluate(() => window.__teaserClock.run());
  await page.evaluate(() => { const R = window.regionViewer; window.setTod?.('golden'); R.wx.setWeather('clear', true); R.cam(); R.focus(null); R.freeAt([-1520, 1380], [-1460, 1490]); });
  await realWait(16000);
  const looks = await page.evaluate(async () => {
    const C = await import('/src/teaserCast.ts'), R = window.regionViewer, d = R.drive(), c = d.car.position, y = d.ps.yaw;
    window.__cast = C;
    const px = Math.cos(y), pz = -Math.sin(y), fx = Math.sin(y), fz = Math.cos(y);
    const out = [];
    for (let i = 0; i < C.REAL_HEADS.length; i++) {
      const s = (i - (C.REAL_HEADS.length - 1) / 2) * 1.1, x = c.x + fx * 8 + px * s, z = c.z + fz * 8 + pz * s;
      const a = await C.spawn(R.scene, C.REAL_HEADS[i], {x, y: R.groundH(x, z), z, yaw: y + Math.PI});
      if (a) { a.play('137_41', {inPlace: true}).catch(() => {}); out.push(C.REAL_HEADS[i]); }
    }
    window.__lineup = {x: c.x + fx * 8, z: c.z + fz * 8, y, px, pz, fx, fz};
    return out;
  });
  log('cast', looks);
  await realWait(8000);
  await page.evaluate(() => window.__teaserClock.freeze());
  for (let i = 0; i < 20; i++) await page.evaluate(() => window.__teaserClock.step(1000 / 30));
  await page.evaluate(() => { const R = window.regionViewer, L = window.__lineup, g = R.groundH(L.x, L.z); R.camera.fov = 40; R.camera.updateProjectionMatrix(); R.cam(L.x - L.fx * 9, g + 1.1, L.z - L.fz * 9, L.x, g + 0.95, L.z); R.focus({at: 9}); });
  for (let i = 0; i < 4; i++) await page.evaluate(() => window.__teaserClock.step(1000 / 30));
  await grab('cast_lineup');
  for (let k = 0; k < looks.length; k++) {
    await page.evaluate((k) => { const R = window.regionViewer, L = window.__lineup, n = window.__cast.REAL_HEADS.length, s = (k - (n - 1) / 2) * 1.1, x = L.x + L.px * s, z = L.z + L.pz * s, g = R.groundH(x, z);
      R.camera.fov = 22; R.camera.updateProjectionMatrix(); R.cam(x - L.fx * 2.6 + L.px * 0.5, g + 1.6, z - L.fz * 2.6 + L.pz * 0.5, x, g + 1.55, z); R.focus({at: 2.65, depth: 0.5}); }, k);
    for (let i = 0; i < 3; i++) await page.evaluate(() => window.__teaserClock.step(1000 / 30));
    await grab('cast_' + looks[k]);
  }
}
log('page errors', errors.slice(0, 8));
await browser.close();
log('done', OUT);
