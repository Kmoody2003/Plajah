// Apex motorsport venues: a shot of each venue from the game's debug camera, with an A/B frame-time check (the same frozen view with the venues group
// shown and hidden, best of several samples) so a venue's own cost is measured, not the world around it. Works with the Browser pane hidden.
// The game takes ~9 GB of RAM in one tab: check free memory first.
// usage (repo root): APEX_URL=http://127.0.0.1:4333 [TOD=clear] [QUICK=1] node scripts/apex-venue-shots.mjs outDir [name,name] [--profile]   (--profile: also time each venue child group)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const out = path.resolve(args[0] || 'venue-shots'); fs.mkdirSync(out, {recursive: true});
const only = args[1] && !args[1].startsWith('--') ? args[1].split(',') : null;
const profile = args.includes('--profile');
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /venue/i.test(t)) errors.push(m.type() + ': ' + t.slice(0, 300)); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4333') + '/region.html', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(6000);
await page.evaluate((tod) => {
  window.cineJump?.(0);                                                         // leave the map screen for the full world
  const c = window.regionViewer.renderer.domElement;
  for (const el of document.body.querySelectorAll('body > *')) if (!el.contains(c)) el.style.visibility = 'hidden';
  for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const s of p.children) if (!s.contains(c)) s.style.visibility = 'hidden';
  window.setTod?.(tod); window.regionViewer.wx.setWeather('clear', false, true);
}, process.env.TOD || 'golden');
await page.waitForTimeout(20000);                                             // let the world finish streaming in: the first samples otherwise measure the loading, not the view
const shots = await page.evaluate(async () => {
  const V = await fetch('/games/apex/region/venues.json').then((r) => r.json()), R = window.regionViewer, C = R.meta.circuits, g = (x, z) => R.groundH(x, z);
  const cen = (xz) => xz.reduce((a, p) => [a[0] + p[0] / xz.length, a[1] + p[1] / xz.length], [0, 0]);
  const s = [['control_wine_country', 1500, 90, -5000, 1500, 160, -9300]];     // the view apex-shots uses: a baseline away from every venue
  { const xz = C[V.oval.id].xz, c = cen(xz), p = xz[0], dx = p[0] - c[0], dz = p[1] - c[1], L = Math.hypot(dx, dz);
    s.push(['oval_stand_view', p[0] + dx / L * 95, g(p[0], p[1]) + 48, p[1] + dz / L * 95, c[0] - dx / L * 2500, 260, c[1] - dz / L * 2500]);
    const q = xz[Math.floor(xz.length * 0.2)], r = xz[Math.floor(xz.length * 0.27)];
    s.push(['oval_turn_low', q[0], g(q[0], q[1]) + 2.2, q[1], r[0], g(r[0], r[1]) + 3, r[1]]);
    s.push(['oval_aerial', c[0] + dx / L * 750, g(c[0], c[1]) + 330, c[1] + dz / L * 750, c[0], g(c[0], c[1]), c[1]]); }
  for (const b of V.derby) { const c = Math.cos(b.rot), sn = Math.sin(b.rot); s.push(['derby_' + b.id, b.x + sn * 95, g(b.x, b.z) + 38, b.z + c * 95, b.x, g(b.x, b.z), b.z]); }
  { const a = V.arena, c = Math.cos(a.rot), sn = Math.sin(a.rot), y = g(a.x, a.z);
    s.push(['arena_outside', a.x + sn * 330 + c * 150, y + 70, a.z + c * 330 - sn * 150, a.x, y + 12, a.z]);
    s.push(['arena_inside', a.x - c * 70 + sn * 60, y + 16, a.z + sn * 70 + c * 60, a.x + c * 30, y + 1, a.z - sn * 30]);
    s.push(['arena_tunnel', a.x - c * (a.w / 2 + 30) + sn * 32, y + 3, a.z + sn * (a.w / 2 + 30) + c * 32, a.x, y + 3, a.z]); }
  for (const m of V.moto) { const xz = C[m.id].xz, n = xz.length, p = xz[Math.floor(n * 0.35)], q = xz[Math.floor(n * 0.35) + 8], c = cen(xz);
    s.push([m.id + '_ride', p[0], g(p[0], p[1]) + 2.5, p[1], q[0], g(q[0], q[1]) + 2, q[1]]);
    s.push([m.id + '_overview', c[0] + 320, g(c[0], c[1]) + 230, c[1] + 420, c[0], g(c[0], c[1]), c[1]]); }
  // the wild places and the airfield (window.apexWorld): a trail of each kind from just above it, the summit overlook, the marshes, the airfield
  const W = window.apexWorld || {};
  for (const id of ['jeep_foothills', 'moto_escarpment', 'hike_summit', 'hike_fingerlake']) {
    const t = W.wild?.trails.find((t) => t.spec.id === id); if (!t) continue;
    const P = t.P, n = P.length, a = P[Math.floor(n * 0.42)], b = P[Math.min(n - 1, Math.floor(n * 0.42) + 10)];
    s.push(['trail_' + id, a.x - (b.x - a.x) * 0.6, g(a.x, a.z) + 3.2, a.z - (b.z - a.z) * 0.6, b.x, g(b.x, b.z) + 1, b.z]);
  }
  { const t = W.wild?.trails.find((t) => t.spec.id === 'hike_summit'); if (t?.spec.overlook) { const [x, z] = t.spec.overlook, p = t.P[t.P.length - 8]; s.push(['trail_summit_overlook', p.x, g(p.x, p.z) + 2.2, p.z, x + (x - p.x) * 30, g(x, z) - 40, z + (z - p.z) * 30]); } }
  for (const m of W.wild?.data.marshes ?? []) {
    s.push(['marsh_' + m.id + '_aerial', m.x + 260, m.level + 130, m.z + 330, m.x, m.level, m.z]);
    const bw = W.wild.trails.find((t) => t.spec.marsh === m.id);
    if (bw) { const P = bw.P, a = P[Math.floor(P.length * 0.3)], b = P[Math.floor(P.length * 0.3) + 6]; s.push(['marsh_' + m.id + '_boardwalk', a.x, m.level + 2.4, a.z, b.x, m.level + 1.2, b.z]); }
  }
  if (W.air?.design) {
    const A = W.air.spec, d = W.air.design, c = d.L(40, 0), y = A.level ?? g(A.x, A.z);
    s.push(['airfield_overview', c.x + Math.sin(A.heading) * 500 + 300, g(c.x, c.z) + 180, c.z + Math.cos(A.heading) * 500 + 200, c.x, g(c.x, c.z), c.z]);
    const sp = d.spots[1], ap = d.L(60, -70); s.push(['airfield_apron', ap.x, g(ap.x, ap.z) + 3, ap.z, sp.x, g(sp.x, sp.z) + 1.5, sp.z]);
    void y;
  }
  return s;
});

// best (lowest) of 5 median-of-30 frame-time samples: the canon's "min of frames" on a frozen view
const frameMs = () => page.evaluate(async () => {
  const one = () => new Promise((res) => { const t = []; let last = performance.now(); const f = (now) => { t.push(now - last); last = now; if (t.length < 32) requestAnimationFrame(f); else res(t.slice(2).sort((a, b) => a - b)[15]); }; requestAnimationFrame(f); });
  let best = 1e9; for (let k = 0; k < 5; k++) best = Math.min(best, await one()); return +best.toFixed(1);
});
const setVis = (name, vis) => page.evaluate(([name, vis]) => { const o = window.regionViewer.scene.getObjectByName(name); if (o) o.visible = vis; return !!o; }, [name, vis]);
const report = [];
for (const [name, x, y, z, tx, ty, tz] of shots) {
  if (only && !only.some((o) => name.includes(o))) continue;
  await page.evaluate(([x, y, z, tx, ty, tz]) => window.regionViewer.cam(x, y, z, tx, ty, tz), [x, y, z, tx, ty, tz]);
  await page.waitForTimeout(7000);
  if (name === 'oval_aerial') {
  // why the oval is or is not drawn from far away: its banking mesh, its parents, the culler's view of it
    const ovalDiag = await page.evaluate(() => { const R = window.regionViewer, m = R.scene.getObjectByName('oval banking'); if (!m) return 'no oval banking mesh'; const chain = []; for (let o = m; o; o = o.parent) chain.push(`${o.name || o.type}:${o.visible}`); m.geometry.computeBoundingSphere(); const b = m.geometry.boundingSphere; return { chain, center: [b.center.x | 0, b.center.y | 0, b.center.z | 0], r: b.radius | 0, frustumCulled: m.frustumCulled, mat: m.material.type, opacity: m.material.opacity, visibleFlag: m.visible }; });
    console.log('oval diag', JSON.stringify(ovalDiag));
  }
  // alternate on / off / on and keep the best of each, so streaming that is still settling does not land on one side
  if (process.env.QUICK) { await page.screenshot({path: path.join(out, name + '.jpg'), quality: 82, timeout: 60000}); console.log(name); continue; }   // QUICK=1: pictures only, no frame-time A/B
  const on1 = await frameMs();
  await setVis('venues', false); await page.waitForTimeout(800); const off = await frameMs(); await setVis('venues', true); await page.waitForTimeout(800);
  const on = Math.min(on1, await frameMs());
  const row = {name, ms: on, withoutVenues: off};
  if (profile) {
    // each venue child group (and each child of the venue nearest the camera) hidden in turn
    row.parts = await page.evaluate(async () => {
      const R = window.regionViewer, root = R.scene.getObjectByName('venues'), cam = R.camera.position, res = [];
      const ms = () => new Promise((res) => { const t = []; let last = performance.now(); const f = (now) => { t.push(now - last); last = now; if (t.length < 32) requestAnimationFrame(f); else res(t.slice(2).sort((a, b) => a - b)[15]); }; requestAnimationFrame(f); });
      const best = async () => { let b = 1e9; for (let k = 0; k < 4; k++) b = Math.min(b, await ms()); return b; };
      const base = await best();
      for (const v of root.children) {
        const box = new (R.camera.position.constructor)(); v.updateMatrixWorld(true);
        let d = 1e9; v.traverse((o) => { if (o.isMesh) { o.getWorldPosition(box); d = Math.min(d, box.distanceTo(cam)); } });
        if (d > 1500) continue;
        for (const c of v.children) { const was = c.visible; c.visible = false; const t = await best(); c.visible = was; res.push([v.name + ' > ' + (c.name || c.type), +(base - t).toFixed(1)]); }
      }
      return res.sort((a, b) => b[1] - a[1]).slice(0, 8);
    });
  }
  await page.screenshot({path: path.join(out, name + '.jpg'), quality: 82, timeout: 60000});
  report.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({report, errors}, null, 1));
console.log('errors', errors.length, JSON.stringify(errors.slice(0, 12), null, 1));
await browser.close();
