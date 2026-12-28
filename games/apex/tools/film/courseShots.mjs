// games/apex/tools/film/courseShots.mjs
//
// The shot list for a course film, worked out from the course itself: its line, its sharpest corner, its tallest and densest quarter. Wide shots show where it is, medium shots
// follow it, tight shots stand on it. Every move is one slow, even move with a soft start and end. A key is [x,y,z, tx,ty,tz, fov, focus metres].
const TAU = Math.PI * 2, soft = (u) => u + 0.09 * Math.sin(TAU * u) / -TAU * 2, lerp = (a, b, u) => a + (b - a) * u;

/** the course as a closed line: a point, its heading and its height at any distance round it */
export function courseLine(route) {
  const p = route.slice(); if (Math.hypot(p[0][0] - p.at(-1)[0], p[0][2] - p.at(-1)[2]) < 1) p.pop();
  const closed = Math.hypot(p[0][0] - p.at(-1)[0], p[0][2] - p.at(-1)[2]) < 120, q = closed ? [...p, p[0]] : p, s = [0]; for (let i = 1; i < q.length; i++) s.push(s[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][2] - q[i - 1][2]));
  const L = s.at(-1), at = (d) => { d = closed ? ((d % L) + L) % L : Math.max(0, Math.min(L, d)); let a = 0, b = s.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (s[m] <= d) a = m; else b = m; } const u = (d - s[a]) / Math.max(1e-6, s[b] - s[a]); return [0, 1, 2].map((k) => lerp(q[a][k], q[b][k], u)); };
  /** averaged over a stretch either side: what a camera should follow, not every kink of the survey */
  const smooth = (d, r) => { const o = [0, 0, 0]; for (let i = -4; i <= 4; i++) { const v = at(d + i * r / 4); for (let k = 0; k < 3; k++) o[k] += v[k] / 9; } return o; };
  const dir = (d, r = 12) => { const a = at(d - r), b = at(d + r), h = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; return [(b[0] - a[0]) / h, (b[2] - a[2]) / h]; };
  return { L, at, smooth, dir, closed };
}

/** how plainly the end of the map shows in a move, 0 to 1: land that stops in a ruled line with haze below it. `land`: the map's box and its ground on a grid. The lake runs on to
 *  the horizon, so an edge in the water is no edge; nor is one behind a hill, or so far off and so flat that it is the horizon. */
export function mapEdgeSeen(keys, land) {
  if (!land) return 0; const { x0, z0, x1, z1, step, nx, nz, h } = land;
  const at = (x, z) => h[Math.max(0, Math.min(nz - 1, Math.round((z - z0) / step))) * nx + Math.max(0, Math.min(nx - 1, Math.round((x - x0) / step)))]; let sum = 0, rays = 0;
  for (const u of [0, 0.33, 0.66, 1]) { const k = keys[Math.round(u * (keys.length - 1))], a0 = Math.atan2(k[5] - k[2], k[3] - k[0]), half = Math.atan(Math.tan(k[6] * Math.PI / 360) * 16 / 9);
    for (let i = -4; i <= 4; i++) { rays++; const a = a0 + half * i / 4, dx = Math.cos(a), dz = Math.sin(a), D = Math.min(dx > 0 ? (x1 - k[0]) / dx : dx < 0 ? (x0 - k[0]) / dx : 1e9, dz > 0 ? (z1 - k[2]) / dz : dz < 0 ? (z0 - k[2]) / dz : 1e9);
      if (D <= 0) { sum++; continue; } const e = at(k[0] + dx * D, k[2] + dz * D); if (e < 1.5) continue;
      const drop = (k[1] - e) / D; let hid = false; for (let s = 1; s < 40 && !hid; s++) { const d = D * s / 40 * 0.97; hid = at(k[0] + dx * d, k[2] + dz * d) > k[1] - drop * d + 6; }
      if (!hid) sum += Math.max(0, Math.min(1, (drop - 0.006) / 0.03)) * Math.max(0, 1 - D / 10000); } }   // the haze has it by ten kilometres
  return sum / rays;
}

export async function planCourseShots(id, facts, groundAt) {
  const C = courseLine(facts.route), n = 60, B = facts.buildings, R = facts.route;
  const mid = [0, 1, 2].map((k) => R.reduce((a, p) => a + p[k], 0) / R.length), ext = Math.max(...R.map((p) => Math.hypot(p[0] - mid[0], p[2] - mid[2])));
  const rel = (d) => { const a = C.dir(d - 40), b = C.dir(d + 40); return Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])); };
  const near = (x, z, r) => B.filter((b) => Math.hypot(b[0] - x, b[1] - z) < r), dist = (a, b) => { const d = Math.abs(a - b); return Math.min(d, C.L - d); };
  const stations = Array.from({ length: Math.floor(C.L / 40) }, (_, i) => i * 40), tall = (d) => { const p = C.at(d); return near(p[0], p[2], 260).reduce((a, b) => a + b[3], 0); };
  const corner = stations.reduce((a, d) => (rel(d) > rel(a) ? d : a), 0), rich = stations.reduce((a, d) => (tall(d) > tall(a) ? d : a), 0);
  const climb = stations.reduce((a, d) => (C.at(d)[1] > C.at(a)[1] ? d : a), 0);
  // ---- what a camera can see: every building as its own box, found by square ----
  const G = 80, grid = new Map(), cell = (x, z) => Math.floor(x / G) * 10007 + Math.floor(z / G);
  for (const b of B) { const r = b[2] + 6; for (let x = Math.floor((b[0] - r) / G); x <= Math.floor((b[0] + r) / G); x++) for (let z = Math.floor((b[1] - r) / G); z <= Math.floor((b[1] + r) / G); z++) { const k = x * 10007 + z; (grid.get(k) ?? grid.set(k, []).get(k)).push(b); } }
  const inside = (x, y, z, m) => { for (const b of grid.get(cell(x, z)) ?? []) { if (y > b[7] + b[3] + m) continue; const dx = x - b[0], dz = z - b[1], c = Math.cos(b[6]), s = Math.sin(b[6]); if (Math.abs(dx * c - dz * s) < b[4] + m && Math.abs(dx * s + dz * c) < b[5] + m) return true; } return false; };
  /** how much of a move is spoiled: 9 for a key inside something, up to 1 for each whose view is blocked close by */
  const spoiled = (keys, reach = 0.8, m = 7) => { let bad = 0; for (const k of keys.filter((_, i) => i % 3 === 0)) { if (inside(k[0], k[1], k[2], m)) { bad += 9; continue; }
    const d = Math.hypot(k[3] - k[0], k[4] - k[1], k[5] - k[2]), n = Math.min(40, Math.ceil(d * reach / 9)); for (let i = 1; i <= n; i++) { const u = i / n * reach; if (inside(lerp(k[0], k[3], u), lerp(k[1], k[4], u), lerp(k[2], k[5], u), 0)) { bad += 1.2 - u; break; } } } return bad; };
  // ---- and the trees along the course: a crown round the lens is a black picture, and one just before it hides the road ----
  const T = 16, woods = new Map(); for (const t of facts.trees ?? []) { const k = Math.floor(t[0] / T) * 10007 + Math.floor(t[1] / T); (woods.get(k) ?? woods.set(k, []).get(k)).push(t); }
  const leaves = (x, y, z, m) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of woods.get((Math.floor(x / T) + i) * 10007 + Math.floor(z / T) + j) ?? []) if (y < t[3] + t[2] + m && y > t[3] + t[2] * 0.12 && Math.hypot(t[0] - x, t[1] - z) < t[2] * t[4] + m) return true; return false; };
  const wooded = (keys) => { if (!woods.size) return 0; let bad = 0; for (const k of keys.filter((_, i) => i % 3 === 0)) { if (leaves(k[0], k[1], k[2], 2.5)) { bad += 4; continue; } const d = Math.hypot(k[3] - k[0], k[4] - k[1], k[5] - k[2]), to = Math.min(d * 0.85, 90); for (let s = 5; s <= to; s += 5) { const u = s / d; if (leaves(lerp(k[0], k[3], u), lerp(k[1], k[4], u), lerp(k[2], k[5], u), 0)) { bad += 1 - s / 130; break; } } } return bad; };
  const sun = facts.sun ?? [-1, 0], sl = Math.hypot(sun[0], sun[1]);
  /** light from the side models a building; with the sun straight behind the camera it is flat, straight ahead it is haze */
  const lit = (k) => { const x = k[3] - k[0], z = k[5] - k[2], c = (x * sun[0] + z * sun[1]) / (Math.hypot(x, z) * sl || 1); return Math.abs(c + 0.25) * 2.2; };
  const shots = [], move = (f) => Array.from({ length: n + 1 }, (_, i) => f(soft(i / n)));
  const best = (name, size, sec, tries, focus, more = () => 0) => { let top = null; for (const t of tries) { const keys = move(t.f), w = wooded(keys), rim = mapEdgeSeen(keys, facts.land), v = spoiled(keys, t.reach, t.m) + w + rim * 30 + lit(keys[30]) + more(t); if (!top || v < top.v) top = { v, keys, w, rim }; } if (top && (size === 'wide' || top.w < 6)) shots.push({ name, size, sec, focus, score: +top.v.toFixed(1), rim: +top.rim.toFixed(2), keys: top.keys }); };
  const orbit = (c, r0, r1, h0, h1, a0, a1, fov, ty = 0) => (u) => { const a = lerp(a0, a1, u), r = lerp(r0, r1, u); return [c[0] + Math.cos(a) * r, c[1] + lerp(h0, h1, u), c[2] + Math.sin(a) * r, c[0], c[1] + ty, c[2], fov, r]; };
  const round = (c, ...o) => Array.from({ length: 48 }, (_, i) => { const a = i / 24 * Math.PI, way = i % 2 ? 1 : -1; return { f: orbit(c, o[0], o[1], o[2], o[3], a, a + way * o[4], o[5], o[6]), a }; });
  const W = Math.max(420, Math.min(ext, 1300)), some = (step, from = 0) => stations.filter((d, i) => i % step === from);
  // WIDE: where the course is
  best('wide-orbit', 'wide', 14, round(mid, W * 1.45, W * 1.28, W * 0.4, W * 0.32, 0.3, 40, 90));
  { const p = C.at(rich); best('wide-skyline', 'wide', 14, round(p, 1150, 1000, 190, 230, 0.26, 28, 110), undefined, (t) => (Math.abs(t.a - 0.8) < 0.3 ? 0.5 : 0)); }
  best('wide-rise', 'wide', 13, some(Math.max(1, Math.round(stations.length / 60))).map((d) => { const p = C.at(d), t = C.dir(d, 30), a = C.smooth(d + 300, 60); return { d, m: 10, f: (u) => { const e = u * u * (3 - 2 * u), h = lerp(10, 135, e); return [p[0] - t[0] * lerp(0, 60, u), p[1] + h, p[2] - t[1] * lerp(0, 60, u), lerp(a[0], mid[0], e * 0.35), a[1] + lerp(10, 26, u), lerp(a[2], mid[2], e * 0.35), 44, 200]; } }; }), undefined, (t) => dist(t.d, 0) / C.L * 1.5);
  // MEDIUM: along it
  const follow = (d, len, h, fov) => ({ d, m: 5, reach: 0.95, f: (u) => { const a = C.smooth(d + len * u, 34), b = C.smooth(d + len * u + 120, 50); return [a[0], a[1] + h, a[2], b[0], b[1] + h * 0.3, b[2], fov, 130]; } });
  const used = []; for (const [name, h, len, fov] of [['follow-high', 42, 380, 46], ['follow-street', 15, 300, 42]]) best(name, 'medium', 13, stations.filter((d) => used.every((x) => dist(x, d) > C.L * 0.2)).flatMap((d) => [follow(d, len, h, fov), ...(woods.size ? [follow(d, len, h * 1.6, fov)] : [])]), undefined, (t) => { const s = tall(t.d + len / 2) / Math.max(1, tall(rich)); t.s = s; return 2 - 2 * s + (rel(t.d + len * 0.6) > 0.25 ? 0 : 0.5); }), used.push(nearestTo(shots.at(-1).keys[0]));
  { const p = C.at(corner); best('corner-orbit', 'medium', 13, [...round(p, 150, 128, 58, 44, 0.6, 40, 2), ...round(p, 118, 104, 112, 98, 0.6, 40, 2)]); }
  { const p = C.at(climb); best('high-point', 'medium', 13, round(p, 330, 285, 110, 86, 0.36, 36, 10)); }
  // TIGHT: standing on it
  const road = (d, h, off, fov, len) => ({ d, m: 0.5, reach: 0.9, f: (u) => { const a = C.smooth(d + len * u, 10), t = C.dir(d + len * u, 14), b = C.smooth(d + len * u + 52, 12); return [a[0] - t[1] * off, a[1] + h, a[2] + t[0] * off, b[0], b[1] + 2.6, b[2], fov, 24]; } }), lens = { depth: 16, far: 0.45, near: 0.4, maxPx: 5 };
  best('road-start', 'tight', 12, [-220, -160, -110, -60, -20, 20, 60, 110].map((d) => road(C.L + d, 1.2, 1.6, 32, 30)), lens, (t) => 3 * Math.max(rel(t.d + 10), rel(t.d + 45)));
  best('road-corner', 'tight', 12, some(2).filter((d) => rel(d + 60) > 0.45 && dist(d, 0) > 250).map((d) => road(d, 1.35, -1.7, 34, 24)), lens);
  { const p = C.at(rich), t = near(p[0], p[2], 700).sort((a, b) => b[3] - a[3]).slice(0, 5).filter((b) => b[3] > 25); const tries = t.flatMap((b) => Array.from({ length: 18 }, (_, i) => { const a = i / 9 * Math.PI, r = b[2] + 190, x = b[0] + Math.cos(a) * r, z = b[1] + Math.sin(a) * r; return { m: 9, reach: 0.72, f: (u) => [x - Math.sin(a) * lerp(-32, 32, u), b[7] + b[3] * 0.55, z + Math.cos(a) * lerp(-32, 32, u), b[0], b[7] + b[3] * lerp(0.46, 0.7, u), b[1], 26, r] }; }));
    if (tries.length) best('landmark', 'tight', 13, tries); }
  function nearestTo(k) { return stations.reduce((a, d) => { const p = C.at(d), q = C.at(a); return Math.hypot(p[0] - k[0], p[2] - k[2]) < Math.hypot(q[0] - k[0], q[2] - k[2]) ? d : a; }, 0); }
  // never in a hill: the whole move is raised at once, so it stays even
  for (const s of shots) { const g = await groundAt(s.keys.map((k) => [k[0], k[2]])), least = s.name.startsWith('road') ? 1 : 12; let up = 0; s.keys.forEach((k, i) => { up = Math.max(up, g[i] + least - k[1]); }); if (up > 0) { for (const k of s.keys) k[1] += up; s.raised = Math.round(up); } }
  return shots;
}

/** the air on the day of filming: clear, with the haze pushed back so a wide shot keeps its colour and its horizon */
export const LIGHT = (tod) => { const R = regionViewer; window.setTod(tod); R.wx.setWeather('clear', true); R.wx.setWeather = () => { /* the race's own forecast stays out of the film: later shots clouded over */ }; R.haze('classic'); const f = R.scene.fog; if (f && !f.__film) { f.__film = true; for (const [k, m] of [['near', 2.2], ['far', 2.6]]) { let v = f[k]; Object.defineProperty(f, k, { get: () => v * m, set: (x) => { v = x; }, configurable: true }); } } };
/** (framing work) shoot only these; null for all */
export const ONLY = null;
