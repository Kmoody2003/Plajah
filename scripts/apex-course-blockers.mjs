// What stops a car on a circuit that the AI (which only follows the line) drives through: solid boxes and guardrails standing on the road, and steps in
// the drivable surface across it (a crossing street's deck standing proud of the course). Every 2 m along the built line, across +-5 m.
// usage: APEX_URL=http://127.0.0.1:4332 node scripts/apex-course-blockers.mjs out.json [circuit_id]
import {chromium} from 'playwright';
import fs from 'node:fs';

const out = process.argv[2] || 'apex-course-blockers.json';
const id = process.argv[3] || 'ironworks_industrial_circuit';
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 960, height: 540}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4332') + '/region.html', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorldPhys && window.coursePaths?.()?.ironworks_industrial_circuit?.length > 10 && window.simDebug?.().signals, null, {timeout: 600000, polling: 1000});
await page.waitForTimeout(20000);                                                  // the verges and curve rails are laid a little after boot
const res = await page.evaluate((id) => {
  const R = window.regionViewer, W = window.apexWorldPhys, P = window.coursePaths()[id], n = P.length;
  const pts = [];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b.x - a.x, b.z - a.z); for (let t = 0; t < L; t += 2) pts.push({ x: a.x + (b.x - a.x) * t / L, z: a.z + (b.z - a.z) * t / L, i }); }
  const boxes = []; const seen = new Set();
  for (const l of W.boxGrid.values()) for (const b of l) if (!seen.has(b)) { seen.add(b); boxes.push(b); }
  const cyls = []; for (const l of (W.cylGrid ?? new Map()).values()) for (const c of l) cyls.push(c);
  const hits = {}, steps = [];
  const add = (k, x, z, extra) => { const e = hits[k] ??= { n: 0, at: [] }; e.n++; if (e.at.length < 12 && !e.at.some((q) => Math.hypot(q[0] - x, q[1] - z) < 20)) e.at.push([Math.round(x), Math.round(z), extra]); };
  let prevY = null;
  pts.forEach((p, k) => {
    const a = pts[(k - 1 + pts.length) % pts.length], b = pts[(k + 1) % pts.length], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, nx = -tz, nz = tx;
    const yc = R.groundH(p.x, p.z);
    if (prevY !== null && Math.abs(yc - prevY) > 0.35) steps.push([Math.round(p.x), Math.round(p.z), +(yc - prevY).toFixed(2)]);
    prevY = yc;
    for (const o of [-5, -2.5, 0, 2.5, 5]) {
      const x = p.x + nx * o, z = p.z + nz * o, y = R.groundH(x, z);
      if (Math.abs(y - yc) > 0.35) add('surface step across road', x, z, +(y - yc).toFixed(2));
      for (const bx of boxes) {
        const dx = x - bx.x, dz = z - bx.z, lx = dx * bx.c - dz * bx.s, lz = dx * bx.s + dz * bx.c;
        if (Math.abs(lx) > bx.hw || Math.abs(lz) > bx.hd) continue;
        if (bx.y1 !== undefined && (bx.y1 < y + 0.3 || bx.y0 > y + 1.8)) continue;
        add('box:' + bx.kind, x, z, bx.y1 !== undefined ? +(bx.y1 - y).toFixed(1) : null);
      }
      for (const c of cyls) if (Math.hypot(x - c.x, z - c.z) < c.r) add('cyl:' + c.kind, x, z, null);
      if (window.apexRailNear(x, z)) add('guardrail', x, z, null);
    }
  });
  // city buildings within 160 m of the line standing on ground that falls more than 2.5 m across their footprint (one side set into the bank)
  const near = (x, z, r) => { for (let k = 0; k < pts.length; k += 3) if (Math.hypot(pts[k].x - x, pts[k].z - z) < r) return true; return false; };
  const buried = [];
  for (const it of R.debug().cityItems ?? []) {
    const x = it.bx ?? it.x, z = it.bz ?? it.z; if (!near(x, z, 160)) continue;
    const c = Math.cos(it.rotY), sn = Math.sin(it.rotY); let lo = 1e9, hi = -1e9;
    for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0]]) { const lx = u * it.w, lz = v * it.d, g = R.meshH(x + lx * c + lz * sn, z - lx * sn + lz * c); lo = Math.min(lo, g); hi = Math.max(hi, g); }
    if (hi - lo > 2.5) buried.push([Math.round(x), Math.round(z), +(hi - lo).toFixed(1), it.slug ?? it.kind]);
  }
  const fills = []; R.scene.traverse((o) => { if (o.name === 'industrial-jersey-race-fill') fills.push(o.visible); });
  return { id, samples: pts.length, hits, steps: steps.slice(0, 60), buried, fills, district: window.districtAt?.ironworks ? Object.fromEntries(Object.entries(window.districtAt.ironworks).map(([k, v]) => [k, v.length])) : null };
}, id);
res.errors = errors.slice(0, 10);
fs.writeFileSync(out, JSON.stringify(res, null, 1));
console.log(res.id, res.samples * 2, 'm');
for (const [k, e] of Object.entries(res.hits).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${String(e.n).padStart(5)}  ${k}  ${JSON.stringify(e.at.slice(0, 8))}`);
console.log('  steps along line', res.steps.length, JSON.stringify(res.steps.slice(0, 12)));
console.log('  buried city buildings', res.buried.length, JSON.stringify(res.buried.slice(0, 15)));
console.log('  race fills', JSON.stringify(res.fills), 'district', JSON.stringify(res.district));
console.log('errors', errors.length, errors.slice(0, 3));
await browser.close();
