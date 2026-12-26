// Probe every Apex circuit in the running game for what a driver would hit or feel:
//  - the ground the car stands on along the line (groundH every 2 m): sudden steps, spikes and grades steeper than a racing road should have;
//  - things standing on the driving surface: every mesh triangle and instanced part whose box reaches into the space a car drives through
//    (0.45-2.4 m over the road, within 70 % of the half width of the line), grouped by the object that put it there.
// usage: APEX_URL=http://127.0.0.1:4333 node scripts/apex-probe-circuits.mjs out.json [circuit_id,...]
import {chromium} from 'playwright';
import fs from 'node:fs';

const out = process.argv[2] || 'apex-probe-circuits.json';
const only = (process.argv[3] || '').split(',').filter(Boolean);
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript((w) => { window.__probeW = w; }, +process.env.PROBE_WIDTH || 0.7);   // PROBE_WIDTH=0.95: check out to the road edges
// the late builders (Belle Isle, the tracks' furniture, the yards, Lumina's buildings) come after the menu: probing before them missed the booths on Belle Isle's course
const need = [/^belle isle /, /^track fjordgate_ring/, /^district streets /, /^lumina city /], seen = new Set(); let last = Date.now();
page.on('console', (m) => { last = Date.now(); need.forEach((r, i) => { if (r.test(m.text())) seen.add(i); }); });
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4333') + '/region.html', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.countryShots && window.simDebug?.().signals, null, {timeout: 300000, polling: 1000});
for (let t = Date.now(); Date.now() - t < 240000 && !(seen.size === need.length && Date.now() - last > 6000);) await page.waitForTimeout(1000);
if (seen.size < need.length) console.log('NOT ALL BUILT, missing:', need.filter((_, i) => !seen.has(i)).join(' '));
const res = await page.evaluate(async (only) => {
  const R = window.regionViewer, meta = R.meta;
  const HALF = { ironport_grand_circuit: 5.5, ironworks_industrial_circuit: 7, harbor_district_circuit: 7, civic_riverfront_circuit: 7, great_lakes_cliff_raceway: 6, pinewood_rally_stage: 4.5, superior_range_circuit: 4.2, escarpment_circuit: 4.2, riverwalk_arts_short_course: 7, belle_isle_street_circuit: 5.5, belle_isle_heritage_course: 5.5, vintners_vale_circuit: 6.5, strait_point_circuit: 6.8, fjordgate_ring: 6 };
  const ids = Object.keys(meta.circuits).filter((id) => !only.length || only.includes(id));
  // ---- every circuit's line at 2 m ----
  const lines = {}; let tk = performance.now(); const slow = {}, breathe = async () => { if (performance.now() - tk > 200) { await new Promise((k) => setTimeout(k, 0)); tk = performance.now(); } }, tStart = performance.now(), say = (w) => console.log('boot: probe', w, ((performance.now() - tStart) / 1000).toFixed(1), 's');
  for (const id of ids) {
    const built = window.coursePaths?.()[id], c = meta.circuits[id], xz = built?.length > 10 ? [...built.map((p) => [p.x, p.z]), ...(Math.hypot(built[0].x - built[built.length - 1].x, built[0].z - built[built.length - 1].z) < 60 ? [[built[0].x, built[0].z]] : [])] : c.xz, pts = [];   // the line the game built the circuit on, where it has one
    for (let i = 0; i < xz.length - 1; i++) { const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t < L; t += 2) pts.push([a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L]); }
    await breathe(); lines[id] = pts.map(([x, z], k) => { const a = pts[Math.max(0, k - 2)], b = pts[Math.min(pts.length - 1, k + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x, z, tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, g: R.groundH(x, z) }; });
  }
  // a hash of the sample points (6 m cells) to keep only geometry near some line
  const C = 6, hash = new Map();
  for (const id of ids) lines[id].forEach((p, k) => { const key = Math.floor(p.x / C) * 100003 + Math.floor(p.z / C); let a = hash.get(key); if (!a) hash.set(key, a = []); a.push([id, k]); });
  // 64 m cells within a cell of some line: whatever is wholly outside them is skipped before any matrix work
  const coarse = new Set(); for (const id of ids) for (const p of lines[id]) { const i = Math.floor(p.x / 64), j = Math.floor(p.z / 64); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) coarse.add((i + a) * 100003 + j + b); }
  const far = (x, z) => !coarse.has(Math.floor(x / 64) * 100003 + Math.floor(z / 64));
  const nearSamples = (x0, x1, z0, z1) => { const o = []; for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) { const a = hash.get(i * 100003 + j); if (a) o.push(...a); } return o; };
  const hits = {};                                                                           // id -> object name -> {n, at: [x,z,h]}
  // A triangle cut to the space a car drives through at one sample (along +-1 m, across +-h, 0.25-2.4 m up): what is left of it is really in the way.
  // The boxes only say where to look: a box round a long slanted grandstand, a fence or a tree's crown covers the track beside it.
  const cut = (P, i, m, sg) => { const o = []; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], da = m - sg * a[i], db = m - sg * b[i]; if (da >= 0) o.push(a); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); } } return o; };
  const piece = (name, V, id, k) => {
    const p = lines[id][k], h = (HALF[id] ?? 4) * (window.__probeW || 0.7); let P = V.map((q) => [(q[0] - p.x) * p.tx + (q[2] - p.z) * p.tz, -(q[0] - p.x) * p.tz + (q[2] - p.z) * p.tx, q[1] - p.g]);
    for (const [i, a, sg] of [[2, 2.4, 1], [2, -0.25, -1], [0, 1, 1], [0, 1, -1], [1, h, 1], [1, h, -1]]) { P = cut(P, i, a, sg); if (!P.length) return; }
    const H = hits[id] ??= {}, e = H[name] ??= { n: 0, at: [] }, top = Math.max(...P.map((q) => q[2])), l = P.map((q) => q[1]), lat = Math.min(...l) < 0 && Math.max(...l) > 0 ? 0 : Math.min(...l.map(Math.abs));
    e.n++; if (e.at.length < 6 && !e.at.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 25)) e.at.push([Math.round(p.x), Math.round(p.z), +top.toFixed(1)]);
    if (e.lat === undefined || lat < e.lat) { e.lat = +lat.toFixed(1); e.worst = [Math.round(p.x), Math.round(p.z)]; }
  };
  /** one shape against one sample, triangle by triangle */
  const exact = (name, geo, m, id, k) => {
    const pos = geo.attributes.position, idx = geo.index, n = Math.min(idx ? idx.count : pos.count, 60000), p = lines[id][k];
    for (let t = 0; t < n; t += 3) {
      const V = []; let near = false; for (let v = 0; v < 3; v++) { const i = idx ? idx.getX(t + v) : t + v, q = E(m, pos.getX(i), pos.getY(i), pos.getZ(i)); V.push(q); if (q[1] < p.g + 2.4) near = true; }
      if (near) piece(name, V, id, k);
    }
  };
  let shape = null;
  const test = (name, minx, maxx, miny, maxy, minz, maxz) => {
    if (maxx - minx > 60 || maxz - minz > 60) return;                                      // a whole-mesh box this big says nothing; triangles are tested one by one
    const mine = /\{(.+)\}$/.exec(name)?.[1];
    for (const [id, k] of nearSamples(minx - 8, maxx + 8, minz - 8, maxz + 8)) {
      if (mine && mine !== id) continue;
      const p = lines[id][k], h = (HALF[id] ?? 4) * (window.__probeW || 0.7);
      // the box against the slab across the road at this sample: lateral within +-h, along within +-1 m
      const cx = (minx + maxx) / 2 - p.x, cz = (minz + maxz) / 2 - p.z, ex = (maxx - minx) / 2, ez = (maxz - minz) / 2;
      const along = Math.abs(cx * p.tx + cz * p.tz) - (ex * Math.abs(p.tx) + ez * Math.abs(p.tz)), lat = Math.abs(-cx * p.tz + cz * p.tx) - (ex * Math.abs(p.tz) + ez * Math.abs(p.tx));
      if (along > 1 || lat > h) continue;
      if (maxy < p.g + 0.25 || miny > p.g + 2.4) continue;
      if (shape) { exact(name, shape[0], shape[1], id, k); continue; }
      const H = hits[id] ??= {}, e = H[name] ??= { n: 0, at: [] };
      e.n++; if (e.at.length < 6 && !e.at.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 25)) e.at.push([Math.round(p.x), Math.round(p.z), +(maxy - p.g).toFixed(1)]);
      const inn = Math.max(0, lat); if (e.lat === undefined || inn < e.lat) { e.lat = +inn.toFixed(1); e.worst = [Math.round(p.x), Math.round(p.z)]; }   // how close to the racing line it comes
    }
  };
  const label = (o) => { const n = []; for (let q = o; q && n.length < 3; q = q.parent) if (q.name) n.push(q.name); const m = Array.isArray(o.material) ? o.material[0] : o.material; return n.join(' < ') || `${o.type} [${o.geometry?.type ?? '?'}, ${m?.name || m?.type || '?'} #${m?.color?.getHexString?.() ?? ''}${m?.map ? ' tex' : ''}]`; };
  // only what a car passes through is left out, by the object's OWN name: the old list also matched parents ('...road', '...line', 'deck') and hid whole groups of posts and booths
  const skip = /^(terrain|water|sky|cloud|grass|shadow|decal|rain|snow|spray|dust|smoke)/i;
  const E = (m, x, y, z) => { const e = m.elements; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
  const mul = (a, b) => { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return { elements: o }; };
  let meshes = 0, tris = 0;
  R.scene.updateMatrixWorld(true);
  say('lines'); const list = []; R.scene.traverse((o) => { if (o.isMesh) list.push(o); });
  const look = (o) => {
    // hidden things count: distance culling and race-day groups hide exactly what a driver meets. A course's own race-day kit is tested against that course only.
    let own = null, vis = true, veh = false; for (let q = o; q; q = q.parent) { if (!q.visible) vis = false; const m = /^lumina-course-(.+)$/.exec(q.name || ''); if (m) own = m[1]; if (/avatar|player|traffic|rival|race-field|pedestrian/i.test(q.name || '')) veh = true; } if (veh) return;
    if (skip.test(o.name || '')) return; { let map = false; for (let q = o; q; q = q.parent) if (/^map-|map-world-proxy|map-editor/.test(q.name || '')) map = true; if (map) return; } const name = label(o) + (vis ? '' : ' [hidden now]') + (own ? ' {' + own + '}' : '');
    const geo = o.geometry; if (!geo?.attributes?.position) return;
    meshes++;
    if (o.isInstancedMesh) {
      geo.boundingBox || geo.computeBoundingBox(); const bb = geo.boundingBox; if (!bb) return;
      const full = o.userData.allInstances?.(), im = full ?? o.instanceMatrix.array, cnt = full ? full.length / 16 : o.count;   // a culled batch keeps only what is on screen in its buffer
      const cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2, cz = (bb.min.z + bb.max.z) / 2, rad = Math.hypot(bb.max.x - cx, bb.max.y - cy, bb.max.z - cz);
      for (let i = 0; i < cnt; i++) {
        const q = i * 16, lx = im[q] * cx + im[q + 4] * cy + im[q + 8] * cz + im[q + 12], ly = im[q + 1] * cx + im[q + 5] * cy + im[q + 9] * cz + im[q + 13], lz = im[q + 2] * cx + im[q + 6] * cy + im[q + 10] * cz + im[q + 14];
        const wp = E(o.matrixWorld, lx, ly, lz); if (rad * Math.max(Math.hypot(im[q], im[q + 1], im[q + 2]), Math.hypot(im[q + 4], im[q + 5], im[q + 6]), Math.hypot(im[q + 8], im[q + 9], im[q + 10])) < 50 && far(wp[0], wp[2])) continue;
        const m = mul(o.matrixWorld.elements, Array.from(im.subarray(i * 16, i * 16 + 16)));
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const X of [bb.min.x, bb.max.x]) for (const Y of [bb.min.y, bb.max.y]) for (const Z of [bb.min.z, bb.max.z]) { const [x, y, z] = E(m, X, Y, Z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        if (!nearSamples(x0 - 8, x1 + 8, z0 - 8, z1 + 8).length) continue;
        shape = [geo, m]; test(name, x0, x1, y0, y1, z0, z1);
      }
      return;
    }
    // plain meshes: a small one by its box, a big (merged) one triangle by triangle
    geo.boundingBox || geo.computeBoundingBox(); const bb = geo.boundingBox; const mw = o.matrixWorld;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const X of [bb.min.x, bb.max.x]) for (const Y of [bb.min.y, bb.max.y]) for (const Z of [bb.min.z, bb.max.z]) { const [x, y, z] = E(mw, X, Y, Z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (x1 - x0 < 300 && z1 - z0 < 300 && !nearSamples(x0 - 8, x1 + 8, z0 - 8, z1 + 8).length) return;
    if (x1 - x0 <= 60 && z1 - z0 <= 60) { shape = [geo, mw]; test(name, x0, x1, y0, y1, z0, z1); return; }
    const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count;
    for (let t = 0; t < n; t += 3) {
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9, c0 = 1e9, c1 = -1e9; const V = [];
      for (let v = 0; v < 3; v++) { const vi = idx ? idx.getX(t + v) : t + v; const P = E(mw, pos.getX(vi), pos.getY(vi), pos.getZ(vi)); V.push(P); const [x, y, z] = P; a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, y); b1 = Math.max(b1, y); c0 = Math.min(c0, z); c1 = Math.max(c1, z); }
      tris++; if (a1 - a0 < 60 && c1 - c0 < 60 && far((a0 + a1) / 2, (c0 + c1) / 2)) continue;
      if (a1 - a0 > 400 || c1 - c0 > 400) continue;                                       // a backdrop's
      const near = nearSamples(a0 - 8, a1 + 8, c0 - 8, c1 + 8).filter(([id]) => !own || own === id); if (!near.length) continue;
      // a mostly level triangle (a road, a deck, a pad): its own height where the line crosses it, at the centre and +-h across; a steep one (a wall, a fence, a skirt) by its box
      const ux = V[1][0] - V[0][0], uy = V[1][1] - V[0][1], uz = V[1][2] - V[0][2], vx = V[2][0] - V[0][0], vy = V[2][1] - V[0][1], vz = V[2][2] - V[0][2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
      if (Math.abs(ny) / nl < 0.6) {
        for (const [id, k] of near) if (b1 > lines[id][k].g + 0.25 && b0 < lines[id][k].g + 2.4) piece(name, V, id, k);      // a wall: cut to the driving space like any other piece
        continue;
      }
      const den = (V[1][2] - V[2][2]) * (V[0][0] - V[2][0]) + (V[2][0] - V[1][0]) * (V[0][2] - V[2][2]);
      if (Math.abs(den) < 1e-9) continue;
      for (const [id, k] of near) {
        const p = lines[id][k], h = (HALF[id] ?? 4) * (window.__probeW || 0.7);
        for (const o of [-h, 0, h]) {
          const x = p.x - p.tz * o, z = p.z + p.tx * o;
          const l1 = ((V[1][2] - V[2][2]) * (x - V[2][0]) + (V[2][0] - V[1][0]) * (z - V[2][2])) / den, l2 = ((V[2][2] - V[0][2]) * (x - V[2][0]) + (V[0][0] - V[2][0]) * (z - V[2][2])) / den, l3 = 1 - l1 - l2;
          if (l1 < 0 || l2 < 0 || l3 < 0) continue;
          const y = l1 * V[0][1] + l2 * V[1][1] + l3 * V[2][1], gy = R.groundH(x, z);
          if (y < gy + 0.45 || y > gy + 2.4) continue;
          const H = hits[id] ??= {}, e = H[name + ' (surface)'] ??= { n: 0, at: [] };
          e.n++; if (e.at.length < 6 && !e.at.some((q) => Math.hypot(q[0] - x, q[1] - z) < 25)) e.at.push([Math.round(x), Math.round(z), +(y - gy).toFixed(1)]);
        }
      }
    }
  };
  for (const o of list) { const t = performance.now(); look(o); const d = performance.now() - t; if (d > 300) slow[label(o)] = Math.round(d); await breathe(); }
  say('objects ' + JSON.stringify(Object.entries(slow).sort((a, b) => b[1] - a[1]).slice(0, 8)));
  // ---- the ground along each line ----
  const ground = {};
  for (const id of ids) {
    const L = lines[id], steps = [], steep = [];
    for (let i = 1; i < L.length - 1; i++) {
      const p = L[i], d2 = p.g - (L[i - 1].g + L[i + 1].g) / 2, st = p.g - L[i - 1].g;
      if (Math.abs(d2) > 0.25 || Math.abs(st) > 0.6) steps.push([Math.round(p.x), Math.round(p.z), +st.toFixed(2)]);
    }
    for (let i = 5; i < L.length; i += 5) { const gr = (L[i].g - L[i - 5].g) / 10; if (Math.abs(gr) > 0.14) steep.push([Math.round(L[i].x), Math.round(L[i].z), Math.round(gr * 100)]); }
    // merge neighbouring flags into places
    const places = (arr) => { const o = []; for (const q of arr) { const last = o[o.length - 1]; if (last && Math.hypot(last[0] - q[0], last[1] - q[1]) < 30) { last[3]++; if (Math.abs(q[2]) > Math.abs(last[2])) last[2] = q[2]; } else o.push([q[0], q[1], q[2], 1]); } return o; };
    ground[id] = { samples: L.length, steps: places(steps), steep: places(steep) };
  }
  return { ids, meshes, tris, ground, hits };
}, only);
res.errors = errors.slice(0, 10);
fs.writeFileSync(out, JSON.stringify(res, null, 1));
for (const id of res.ids) {
  const g = res.ground[id], h = res.hits[id] ?? {};
  console.log(`\n${id}: ${g.samples * 2} m · ${g.steps.length} step places · ${g.steep.length} over-steep places · ${Object.keys(h).length} kinds of object on the course`);
  for (const [n, e] of Object.entries(h).sort((a, b) => b[1].n - a[1].n).slice(0, 12)) console.log(`   ${e.n.toString().padStart(4)}  ${n.slice(0, 90)}${e.lat !== undefined ? `  ${e.lat} m from the line at ${JSON.stringify(e.worst)}` : ''}  e.g. ${JSON.stringify(e.at.slice(0, 3))}`);
}
console.log('\nmeshes', res.meshes, 'big-mesh triangles', res.tris, 'errors', errors.length);
await browser.close();
