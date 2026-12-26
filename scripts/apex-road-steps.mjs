// Apex road smoothness: the height under the wheels every half metre along each course, in five lanes. Lists every sudden step (over MIN m, 0.05) with the
// surfaces on both sides of it, so the seam that makes it can be found.   usage: node scripts/apex-road-steps.mjs out.json [course_id …]   env: APEX_URL, MIN, LOGS=1 (the game's own notes on the rally stage)
import {chromium} from 'playwright';
import fs from 'node:fs';
const [out, ...want] = process.argv.slice(2);
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 480, height: 270}});
if (process.env.LOGS) page.on('console', (m) => { if (/rally/.test(m.text())) console.log('  ' + m.text()); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4339') + '/region.html?intro=off&telemetry=off', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.__apexDbg?.surfaces && Object.keys(window.coursePaths?.() ?? {}).length > 10, null, {timeout: 300000, polling: 1000});
await page.waitForFunction(() => window.__apexDbg.surfaces().some((m) => m.name === 'street-corners'), null, {timeout: 120000, polling: 1000}).catch(() => console.log('street corners never loaded'));
await page.waitForFunction(() => { const n = window.__apexDbg.surfaces().length, w = window.__n ??= {n: 0, k: 0}; w.k = n === w.n ? w.k + 1 : 0; w.n = n; return w.k > 12; }, null, {timeout: 90000, polling: 1000}).catch(() => {});
const res = await page.evaluate(([want, MIN]) => {
  const R = window.regionViewer, D = window.__apexDbg, S = D.surfaces(), T = D.THREE, r = {surfaces: S.length};
  const boxes = S.map((m) => { m.updateMatrixWorld(true); return new T.Box3().setFromObject(m); }), ray = new T.Raycaster(), dn = new T.Vector3(0, -1, 0);
  const path = (m) => { const a = []; for (let o = m; o && a.length < 4; o = o.parent) if (o.name) a.push(o.name); return a.join(' < ') || m.material?.name || 'unnamed'; };
  const under = (x, z, y) => { const o = [['terrain', D.meshH(x, z)]]; S.forEach((m, i) => { const b = boxes[i]; if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) return; ray.set(new T.Vector3(x, 3000, z), dn); const side = m.material.side; m.material.side = 2; for (const h of m.raycast ? ray.intersectObject(m, false) : []) o.push([path(m) + ' #' + i, h.point.y]); m.material.side = side; }); return o.filter((q) => Math.abs(q[1] - y) < 1.2).sort((a, b) => b[1] - a[1]).slice(0, 4).map((q) => q[0].slice(0, 80) + ' ' + q[1].toFixed(2)); };
  for (const [id, P] of Object.entries({...Object.fromEntries(Object.entries(R.meta.circuits).map(([k, c]) => [k, c.xz.map((q) => ({x: q[0], z: q[1]}))])), ...window.coursePaths()})) {
    if (want.length && !want.includes(id)) continue;
    const list = []; let m = 0; const prev = {};
    for (let k = 0; k < P.length - 1; k++) {
      const a = P[k], b = P[k + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (!L) continue; const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, dir = (u, w) => { const e = Math.hypot(w.x - u.x, w.z - u.z) || 1; return [(w.x - u.x) / e, (w.z - u.z) / e]; }, d0 = dir(P[Math.max(0, k - 1)], b), d1 = dir(a, P[Math.min(P.length - 1, k + 2)]);
      for (let t = 0; t < L; t += 0.5, m += 0.5) for (const o of [0, -2, 2, -4, 4]) {
        const u = t / L, nx = -(d0[1] * (1 - u) + d1[1] * u), nz = d0[0] * (1 - u) + d1[0] * u, x = a.x + tx * t + nx * o, z = a.z + tz * t + nz * o, y = R.groundH(x, z), q = prev[o];
        if (q && Math.hypot(x - q.x, z - q.z) < 1.2) { const s = (y - q.y) / Math.max(0.2, Math.hypot(x - q.x, z - q.z)) * 0.5, j = q.s === undefined ? 0 : s - q.s; if (Math.abs(j) > MIN && Math.abs(s) > MIN * 0.8) { const l = list.at(-1); if (l && Math.hypot(l.x - x, l.z - z) < 12) { l.n++; if (Math.abs(j) > Math.abs(l.step)) { l.step = +j.toFixed(2); l.o = o; l.p = [q.x, q.z, q.y, x, z, y]; } } else list.push({m: Math.round(m), x: Math.round(x), z: Math.round(z), o, step: +j.toFixed(2), n: 1, p: [q.x, q.z, q.y, x, z, y]}); } prev[o] = {x, z, y, s}; }
        else prev[o] = {x, z, y};
      }
    }
    list.slice(0, 40).forEach((e) => { e.from = under(e.p[0], e.p[1], e.p[2]); e.to = under(e.p[3], e.p[4], e.p[5]); });
    for (const e of list) delete e.p;
    r[id] = list;
  }
  return r;
}, [want, +(process.env.MIN || 0.05)]);
fs.writeFileSync(out, JSON.stringify(res));
for (const [id, l] of Object.entries(res)) console.log(id, Array.isArray(l) ? `${l.length} steps, worst ${Math.max(0, ...l.map((e) => Math.abs(e.step)))} m` : l);
await browser.close(); process.exit(0);
