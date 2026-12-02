// Apex railway check: shots of level crossings beside signalised junctions (the track, the crossing panels, the crossbucks, the gates) and of a passing
// freight train, and a check that a junction's signal over the tracks shows red while the crossing is closed (railroad pre-emption).
// usage (repo root): node scripts/apex-rail-shots.mjs outDir   (check server on 4333; the game takes ~9 GB of RAM)
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const out = path.resolve(process.argv[2] || 'rail-shots'); fs.mkdirSync(out, {recursive: true});
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4333}/region.html`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld?.sim(), null, {timeout: 400000, polling: 1000});
await page.waitForTimeout(6000);
await page.evaluate(() => { window.cineJump?.(0); const c = window.regionViewer.renderer.domElement; for (const el of document.body.querySelectorAll('body > *')) if (!el.contains(c)) el.style.visibility = 'hidden'; for (let p = c.parentElement; p && p !== document.body; p = p.parentElement) for (const s of p.children) if (!s.contains(c)) s.style.visibility = 'hidden'; window.setTod?.('clear'); window.regionViewer.wx.setWeather('clear', false, true); });
// drive (so the rail scenes get a camera: sleepers and crossings update near it)
await page.evaluate(() => window.regionViewer.startDrive('free')); await page.waitForTimeout(9000);
// the first-drive tutorial card: skip it (it covers the shots)
const skipCoach = () => page.evaluate(() => { const b = [...document.querySelectorAll('.pt-btn')].find((x) => /skip/i.test(x.textContent)); b?.click(); document.querySelectorAll('.pt-root').forEach((e) => { e.style.visibility = 'hidden'; }); });
await skipCoach();
const info = await page.evaluate(() => {
  const L = window.apexWorld.sim(), sig = L.world.signals, net = L.world.trains?.net;
  const levels = (net?.crossings ?? []).filter((c) => c.level);
  const nearJ = levels.map((c) => { const j = sig.junctions.filter((j) => j.control === 'signal').map((j) => ({ j, d: Math.hypot(j.x - c.x, j.z - c.z) })).sort((a, b) => a.d - b.d)[0]; return { c, j: j?.j, d: j?.d ?? 1e9 }; }).sort((a, b) => a.d - b.d);
  return { levels: levels.length, pairs: nearJ.slice(0, 3).map((p) => ({ cx: p.c.x, cz: p.c.z, rx: p.c.rx, rz: p.c.rz, jx: p.j?.x, jz: p.j?.z, d: Math.round(p.d), id: p.c.id })) };
});
console.log('crossings', JSON.stringify(info));
const shots = [];
for (const [k, p] of info.pairs.entries()) {
  if (p.d > 120) continue;
  // from the junction side, at a driver's eye, looking along the road to the crossing; and close, from the verge
  const dx = p.cx - p.jx, dz = p.cz - p.jz, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
  shots.push(['crossing' + k + '_approach', p.jx - ux * 25, 1.6, p.jz - uz * 25, p.cx, 1.0, p.cz, p.id]);
  shots.push(['crossing' + k + '_close', p.cx - p.rx * 14 + -p.rz * 9, 2.2, p.cz - p.rz * 14 + p.rx * 9, p.cx, 0.2, p.cz, p.id]);
}
for (const [name, x, h, z, tx, th, tz, id] of shots) {
  await page.evaluate(([x, h, z, tx, th, tz]) => { const R = window.regionViewer; R.cam(x, R.groundH(x, z) + h, z, tx, R.groundH(tx, tz) + th, tz); }, [x, h, z, tx, th, tz]);
  await page.waitForTimeout(5000); await skipCoach();
  await page.screenshot({path: path.join(out, name + '.jpg'), quality: 82});
  // close the crossing as a train would, and read the junction's lamps over the tracks
  if (name.endsWith('_approach')) {
    const ctx = (id) => { const L = window.apexWorld.sim(), sig = L.world.signals, c = L.world.trains.net.crossings[id];
      const j = sig.junctions.filter((j) => j.control === 'signal').sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
      return { sig, c, j, lamps: () => j.approaches.filter((a) => a.group >= 0).map((a) => ({ along: Math.abs(a.dx * c.rx + a.dz * c.rz) > 0.6, lamp: sig.lamp(j, a) })) }; };
    const before = await page.evaluate(`(${ctx})(${id}).lamps()`);
    await page.evaluate(`(() => { const { c } = (${ctx})(${id}); Object.defineProperty(c, 'closed', { get: () => true, set: () => {}, configurable: true }); })()`);
    await page.waitForTimeout(9000); await skipCoach();
    await page.screenshot({path: path.join(out, name.replace('_approach', '_closed') + '.jpg'), quality: 82});       // gates down, lamps flashing, the junction red
    const pre = await page.evaluate(`(() => { const { sig, c, j, lamps } = (${ctx})(${id}); const during = lamps(), preempt = sig.preempted(j); Object.defineProperty(c, 'closed', { value: false, writable: true, configurable: true, enumerable: true }); return { during, preempt }; })()`);
    pre.before = before;
    console.log(name, 'preemption', JSON.stringify(pre));
  }
}
// the track itself: a plain stretch of each line, low and close, and from a little above
const plain = await page.evaluate(() => { const L = window.apexWorld.sim(), net = L.world.trains.net, out = []; for (const line of net.lines.slice(0, 2)) { const P = line.profile, i = Math.floor(P.pts.length * 0.37); if (P.mode[i] === 'tunnel') continue; const a = P.pts[i], b = P.pts[i + 3]; out.push({ x: a[0], z: a[1], y: P.y[i], bx: b[0], bz: b[1], name: line.name, mode: P.mode[i], ground: window.regionViewer.groundH(a[0], a[1]) }); } return out; });
console.log('plain track', JSON.stringify(plain));
for (const [k, t] of plain.entries()) {
  const dx = t.bx - t.x, dz = t.bz - t.z, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
  for (const [nm, side, h, ahead] of [['low', 3.2, 1.2, 25], ['above', 7, 5, 30]]) {
    await page.evaluate(([x, y, z, tx, ty, tz]) => window.regionViewer.cam(x, y, z, tx, ty, tz), [t.x + nx * side, t.y + h, t.z + nz * side, t.x + dx / L * ahead, t.y, t.z + dz / L * ahead]);
    await page.waitForTimeout(4000); await skipCoach();
    await page.screenshot({path: path.join(out, `track${k}_${nm}.jpg`), quality: 82});
  }
}
// a freight train: put the camera beside the first one
const tr = await page.evaluate(() => { const L = window.apexWorld.sim(), T = L.world.trains; const t = T.trains.find((t) => t.kind !== 'passenger' && t.state === 'run') ?? T.trains[0]; if (!t) return null; const p = { x: 0, z: 0, y: 0, yaw: 0 }; T.place(t, 30, p); return { x: p.x, z: p.z, yaw: p.yaw, kind: t.kind }; });
console.log('train', JSON.stringify(tr));
if (tr) { await page.evaluate((t) => { const R = window.regionViewer, s = Math.sin(t.yaw), c = Math.cos(t.yaw); R.cam(t.x + c * 18 - s * 10, R.groundH(t.x, t.z) + 3, t.z - s * 18 - c * 10, t.x, R.groundH(t.x, t.z) + 2, t.z); }, tr); await page.waitForTimeout(3000); await skipCoach(); await page.screenshot({path: path.join(out, 'train.jpg'), quality: 82}); }
// a passenger train, the same way
const tp = await page.evaluate(() => { const L = window.apexWorld.sim(), T = L.world.trains; const t = T.trains.find((t) => t.kind === 'passenger' && t.state === 'run') ?? T.trains[0]; if (!t) return null; const p = { x: 0, z: 0, y: 0, yaw: 0 }; T.place(t, 30, p); return { x: p.x, z: p.z, yaw: p.yaw, kind: t.kind }; });
console.log('passenger train', JSON.stringify(tp));
if (tp) { await page.evaluate((t) => { const R = window.regionViewer, s = Math.sin(t.yaw), c = Math.cos(t.yaw); R.cam(t.x + c * 18 - s * 10, R.groundH(t.x, t.z) + 3, t.z - s * 18 - c * 10, t.x, R.groundH(t.x, t.z) + 2, t.z); }, tp); await page.waitForTimeout(3000); await skipCoach(); await page.screenshot({path: path.join(out, 'train_passenger.jpg'), quality: 82}); }
console.log('errors', errors.slice(0, 5));
await browser.close();
