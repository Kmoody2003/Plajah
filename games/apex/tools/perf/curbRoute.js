// Runs in the game's page (fpsLab.mjs --route=drive,hill,train): the curbs' distance limit while you move. At every stop one frame is held and drawn with all
// curbs, with the limit, then both again, and with none (so we know curbs were in the picture at all). A curb that would pop in is
// one the limit still hides, so it shows as a pixel that is
// the same in both pictures with all curbs, the same in both with the limit, and not the same in the two pairs (what is still loading or moving drops out).
{ const R = window.regionViewer, C = window.curbRange, wait = (ms) => new Promise((z) => setTimeout(z, ms));
  R.wx.setWeather('clear', false, true);
  window.__curbCheck = async ({ r, q, camera, rt, draw }) => {
    const host = window.pjCity?.streets.host, W = rt.width, H = rt.height;
    const set = (m) => { C.on = m === 'limit'; const reach = C.update(camera.position, camera.projectionMatrix.elements[5]); if (host) host.range.view = m === 'none' ? 0.001 : reach; if (m === 'none') for (const c of C.list) if (c.mesh) c.mesh.visible = false; };
    const px = async (m) => { set(m); let tris = 0; for (let i = 0; i < 2; i++) { const t = r.info.render.triangles; draw(); tris = r.info.render.triangles - t; await q.onSubmittedWorkDone(); } return { a: await r.readRenderTargetPixelsAsync(rt, 0, 0, W, H, 0), tris }; };
    const t0 = performance.now(), all = await px('all'), lim = await px('limit'), near = C.stats.near, reach = C.stats.reach, again = await px('all'), lim2 = await px('limit'), none = await px('none'); set('limit'); C.on = true;
    const row = Math.ceil(W * 4 * all.a.BYTES_PER_ELEMENT / 256) * 256 / all.a.BYTES_PER_ELEMENT, half = (h) => { const e = h >> 10 & 31, f = h & 1023, v = e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + f / 1024)) : f * 2 ** -24; return h >> 15 ? -v : v; }, num = all.a instanceof Uint16Array ? half : (v) => v;
    const lum = []; for (let y = 0; y < H; y += 9) for (let x = 0; x < W; x += 13) lum.push(num(all.a[y * row + x * 4 + 1])); lum.sort((a, b) => a - b); const k = 0.6 / Math.max(1e-4, lum[lum.length >> 1]), show = (v) => { const s = Math.max(0, num(v) * k); return 255 * Math.sqrt(s / (1 + s)); };
    const same = (a, b, o) => a[o] === b[o] && a[o + 1] === b[o + 1] && a[o + 2] === b[o + 2];
    // [pixels that changed, by enough to see, the most out of 255], leaving out pixels that did not hold still in a repeated picture
    const diff = (a, b, ...repeats) => { let changed = 0, visibly = 0, most = 0, box = [W, H, 0, 0]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * row + x * 4; if (same(a, b, o) || repeats.some(([p, q]) => !same(p, q, o))) continue; changed++; let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(show(a[o + c]) - show(b[o + c]))); if (d > 6) { visibly++; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]; } most = Math.max(most, d); } return visibly ? [changed, visibly, Math.round(most), box] : [changed, 0, Math.round(most)]; };
    const picture = (a) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), im = x.createImageData(W, H); for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { for (let j = 0; j < 3; j++) im.data[(y * W + i) * 4 + j] = show(a[y * row + i * 4 + j]); im.data[(y * W + i) * 4 + 3] = 255; } x.putImageData(im, 0, 0); return c.toDataURL('image/png'); };
    const out = { eye: camera.position.toArray().map(Math.round), near, reach: Math.round(reach), limited: diff(all.a, lim.a, [all.a, again.a], [lim.a, lim2.a]), unsettled: [diff(all.a, again.a)[0], diff(lim.a, lim2.a)[0]], curbs: diff(all.a, none.a, [all.a, again.a]), ms: Math.round(performance.now() - t0), threeTris: [all.tris, lim.tris], renderer: host ? 'plajah' : 'three' };
    out.pictures = out.limited[1] > 0 ? { all: picture(all.a), limit: picture(lim.a) } : { all: picture(all.a) }; return out;
  };
  /** the road spots with the clearest line over the land (houses not counted) to curbs the limit leaves out, and what to look at from there */
  window.__curbSpots = async (want, rail = false) => {
    const base = 'games/apex/region/', get = async (f) => { for (const p of ['/', '/public/']) { const a = await fetch(p + base + f).catch(() => null); if (a?.ok && /json/.test(a.headers.get('content-type') ?? '')) return a.json(); } throw new Error('curbRoute: no ' + f); };
    const chunks = new Map(), G = (x, z) => R.meshH(x, z);
    for (const L of (await get('city_edges.json')).curbs) for (let i = 0; i < L.p.length; i += 25) { const x = L.p[i], z = L.p[i + 1], k = Math.floor(x / 300) + ',' + Math.floor(z / 300); (chunks.get(k) ?? chunks.set(k, []).get(k)).push([x, G(x, z), z]); }
    const list = C.list.map((c) => { const p = chunks.get(Math.floor(c.x / 300) + ',' + Math.floor(c.z / 300)) ?? [], n = Math.max(1, Math.ceil(p.length / 8)); return { c, p: p.filter((_, i) => i % n === 0), n }; });
    const roads = [...(await get('scenic_roads.json')).roads.map((r) => [r.name, r.xz]), ['freeway', R.meta.freeway.xz], ['coastal highway', R.meta.coastal_highway.xz], ...Object.entries(window.coursePaths()).map(([n, p]) => [n, p.map((q) => [q.x, q.z])])];
    // rail: the passenger lines above ground instead, from the seat (floor 1.16 m over the rails, eyes 1.22 m over the floor), straight out of the window on the city's side
    if (rail) roads.splice(0, roads.length, ...window.__ride.ride().w.sim.net.lines.filter((l) => l.service !== 'freight' && !l.city).map((l) => [l.name, l.profile.pts.map((q, i) => [q[0], q[1], l.profile.mode[i] === 'tunnel' ? null : l.profile.y[i] + 2.38])]));
    const found = []; let tried = 0;
    for (const [name, xz] of roads) { let run = 1e9; for (let i = 1; i < xz.length; i++) { run += Math.hypot(xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]); if (run < 150) continue; run = 0;
      const [x, z] = xz[i]; if (xz[i][2] === null) continue; const y = xz[i][2] ?? R.groundH(x, z) + 2.5; tried++; let score = 0; const seen = [];
      for (const { c, p, n } of list) { const d0 = Math.hypot(c.x - x, c.y - y, c.z - z) - c.r; if (d0 < Math.max(600, (y - c.low) * 40) || d0 > 9000) continue;
        for (const [a, b, e] of p) { const d = Math.hypot(a - x, e - z), steps = Math.min(60, Math.ceil(d / 40)); let open = true; for (let s = 1; s < steps && open; s++) { const t = s / steps; if (G(x + (a - x) * t, z + (e - z) * t) > y + (b + 0.3 - y) * t) open = false; } if (!open) continue;
          const g = 15, sx = (G(a + g, e) - G(a - g, e)) / 30, sz = (G(a, e + g) - G(a, e - g)) / 30, face = Math.max(0, (y - b) / d + ((a - x) * sx + (e - z) * sz) / d); const w = n * 1000 * 4 * face / d * 25 * 1000 / d; if (w > 0) { score += w; seen.push([a, b, e, w]); } } }
      if (score > 0) found.push({ name, x, y, z, score, seen, along: [xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]] }); if (tried % 40 === 0) await wait(0); } }
    found.sort((a, b) => b.score - a.score); const out = [], per = {}; for (const f of found) { if (out.length >= want) break; if ((per[f.name] ?? 0) >= (rail ? 12 : 4) || out.some((o) => Math.hypot(o.x - f.x, o.z - f.z) < 400)) continue; per[f.name] = (per[f.name] ?? 0) + 1; let s = 0, a = 0, b = 0, e = 0; for (const v of f.seen) { s += v[3]; a += v[0] * v[3]; b += v[1] * v[3]; e += v[2] * v[3]; } const at = [a / s, b / s, e / s]; if (rail) { const l = Math.hypot(...f.along) || 1, nx = -f.along[1] / l, nz = f.along[0] / l, side = (at[0] - f.x) * nx + (at[2] - f.z) * nz > 0 ? 100 : -100; at[0] = f.x + nx * side; at[1] = f.y - 8; at[2] = f.z + nz * side; }
      out.push({ name: f.name, x: f.x, y: f.y, z: f.z, at, score: Math.round(f.score) }); }
    return { tried, open: found.length, spots: out };
  };
  /** a seat on the passenger train that comes nearest the curbs */
  window.__curbTrain = async () => { const t0 = performance.now(); while (!window.__ride?.ride()) { if (performance.now() - t0 > 60000) throw new Error('no railway'); await wait(500); }
    const ride = window.__ride.ride(), sim = ride.w.sim, q = { x: 0, z: 0, yaw: 0, y: 0 }, far = (x, z) => Math.min(...C.list.map((c) => Math.hypot(c.x - x, c.z - z) - c.r));
    ride.best = () => { const all = sim.trains.filter((t) => t.kind === 'passenger' && t.trip && !sim.net.lines[t.line].city && !t.manual && !(t.layover > 0)).map((t) => { sim.place(t, 60, q); return [far(q.x, q.z) + (t.state === 'run' ? 0 : 200), t]; }).sort((a, b) => a[0] - b[0]); window.__trains = all.map(([d, t]) => [Math.round(d), sim.net.lines[t.line].name, t.trip.dest, t.state]); return all[0]?.[1] ?? null; };
    window.__ride.menu(); const t1 = performance.now(); while (!ride.active) { if (performance.now() - t1 > 150000) throw new Error('never got on: ' + JSON.stringify(window.__trains)); await wait(500); } window.__trainFar = () => Math.round(far(ride.pose.x, ride.pose.z)); return window.__trains.slice(0, 6); };
}
