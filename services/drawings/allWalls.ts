// Every wall on a plan: level and upright ones first (findWalls.ts), then curves, then walls at any other angle.
// Each stage only looks at what the ones before it have not explained.
import { distance, open, type Mask, type P } from './ground';
import { findWalls, solidWalls, type FoundOpening, type FoundWall, type WallSizes } from './findWalls';
import { kindOf } from './openings';

export interface Arc { c: P; r: number; /** where it starts, and how far round it goes; radians, minus is the other way */ from: number; sweep: number }
/** The circle through a wall's two ends and the point it passes on the way. */
export function arcOf(w: Pick<FoundWall, 'a' | 'b' | 'via'>): Arc | null {
  if (!w.via) return null; const [ax, ay] = w.a, [bx, by] = w.b, [vx, vy] = w.via, d = 2 * (ax * (vy - by) + vx * (by - ay) + bx * (ay - vy)); if (Math.abs(d) < 1e-9) return null;
  const A = ax * ax + ay * ay, V = vx * vx + vy * vy, B = bx * bx + by * by, c: P = [(A * (vy - by) + V * (by - ay) + B * (ay - vy)) / d, (A * (bx - vx) + V * (ax - bx) + B * (vx - ax)) / d], ang = (p: P) => Math.atan2(p[1] - c[1], p[0] - c[0]), T = Math.PI * 2, from = ang(w.a), v = ((ang(w.via) - from) % T + T) % T, e = ((ang(w.b) - from) % T + T) % T;
  return { c, r: Math.hypot(ax - c[0], ay - c[1]), from, sweep: v <= e ? e : e - T };
}
export const lengthOf = (w: FoundWall) => { const a = arcOf(w); return a ? Math.abs(a.sweep) * a.r : Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); };
/** A place on a wall: how far along its middle line, and how far to the side. */
export function placeOn(w: Pick<FoundWall, 'a' | 'b' | 'via'>): (s: number, o: number) => P {
  const k = arcOf(w); if (k) { const g = Math.sign(k.sweep) || 1; return (s, o) => { const t = k.from + g * s / k.r, r = k.r - g * o; return [k.c[0] + Math.cos(t) * r, k.c[1] + Math.sin(t) * r]; }; }
  const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) || 1, u = [(w.b[0] - w.a[0]) / l, (w.b[1] - w.a[1]) / l]; return (s, o) => [w.a[0] + u[0] * s - u[1] * o, w.a[1] + u[1] * s + u[0] * o];
}
/** How far along a wall a point is, and how far from its middle line. */
export function along(w: FoundWall, p: P): { s: number; off: number } {
  const k = arcOf(w); if (k) { const T = Math.PI * 2, g = Math.sign(k.sweep) || 1; let t = ((Math.atan2(p[1] - k.c[1], p[0] - k.c[0]) - k.from) * g % T + T) % T; const over = Math.abs(k.sweep); if (t > over) t = t - over < T - t ? over : 0; const q = placeOn(w)(t * k.r, 0); return { s: t * k.r, off: Math.hypot(p[0] - q[0], p[1] - q[1]) }; }
  const l = lengthOf(w) || 1, s = Math.max(0, Math.min(l, ((p[0] - w.a[0]) * (w.b[0] - w.a[0]) + (p[1] - w.a[1]) * (w.b[1] - w.a[1])) / l)), q = placeOn(w)(s, 0); return { s, off: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}

/** Least-squares circle, dropping points that do not belong. Null when they do not lie on one. */
function circle(pts: P[], tol: number): { c: P; r: number; in: P[] } | null {
  let use = pts; let c: P = [0, 0], r = 0; for (let pass = 0; pass < 5; pass++) {
    if (use.length < 8) return null; let mx = 0, my = 0; for (const p of use) { mx += p[0]; my += p[1]; } mx /= use.length; my /= use.length; let uu = 0, uv = 0, vv = 0, u3 = 0, v3 = 0; for (const p of use) { const u = p[0] - mx, v = p[1] - my, q = u * u + v * v; uu += u * u; uv += u * v; vv += v * v; u3 += u * q; v3 += v * q; } const d = uu * vv - uv * uv; if (d < 1e-6 * (uu + vv) ** 2) return null; const x = (u3 * vv - v3 * uv) / d / 2, y = (v3 * uu - u3 * uv) / d / 2; c = [mx + x, my + y]; r = Math.sqrt(x * x + y * y + (uu + vv) / use.length);
    const miss = pts.map(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r)), lim = Math.max(tol, [...miss].sort((a, b) => a - b)[Math.floor(pts.length * 0.75)] * 1.5); use = pts.filter((_, i) => miss[i] <= lim);
  }
  const good = pts.filter(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r) <= tol); return good.length > pts.length * 0.75 ? { c, r, in: good } : null;
}

interface Read { ink: Mask; /** walls filled in */ full: Mask; body: Mask; s: WallSizes; inked: boolean }
const filled = (m: Mask, at: (s: number, o: number) => P, s: number, half: number) => { let n = 0, all = 0; for (let o = -half + 0.25; o < half; o += 0.5) { const p = at(s, o), x = Math.floor(p[0]), y = Math.floor(p[1]); all++; if (x >= 0 && y >= 0 && x < m.w && y < m.h) n += m.on[y * m.w + x]; } return n / Math.max(1, all); };

/** The middle line of everything wall-thick, as loose points: where, and how far to the nearest face. */
interface Mid { x: number; y: number; d: number }
function middles(m: Mask, s: WallSizes): Mid[] {
  const d = distance(m, 0), W = m.w, out: Mid[] = [], crest = (i: number, k: number) => d[i] >= d[i - k] && d[i] >= d[i + k] && d[i] > d[i - 2 * k] + 0.4 && d[i] > d[i + 2 * k] + 0.4, lo = s.thinnest * 0.4, hi = s.thickest / 2;
  for (let y = 2; y < m.h - 2; y++) for (let x = 2; x < W - 2; x++) { const i = y * W + x; if (d[i] > lo && d[i] < hi && (crest(i, 1) || crest(i, W))) out.push({ x: x + 0.5, y: y + 0.5, d: d[i] }); } return out;
}
const middle = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0;
/** The longest stretch of these places along a line with no break wider than `gap`: where it runs, and how much of it is really there. */
function longest(at: number[], gap: number): { from: number; to: number; have: number } | null {
  const n = [...new Set(at.map(Math.round))].sort((a, b) => a - b), groups: Array<{ from: number; to: number; have: number }> = []; for (const v of n) { const g = groups[groups.length - 1]; if (g && v - g.to <= 4) { g.to = v; g.have++; } else groups.push({ from: v, to: v, have: 1 }); }
  // Something crossing the line leaves a speck on it. That does not carry a wall on.
  let best: typeof groups[0] | null = null, cur: typeof groups[0] | null = null; for (const g of groups) { if (g.have < 5) continue; if (cur && g.from - cur.to <= gap) { cur.to = g.to; cur.have += g.have; } else cur = { ...g }; if (!best || cur.have > best.have) best = cur; } return best && best.have > (best.to - best.from) * 0.17 ? best : null;
}
/** Filled between its faces, with open floor along them. A wall read across the grain has neither. */
function stands(q: Read, w: FoundWall): boolean {
  const at = placeOn(w), l = lengthOf(w), h = w.thick / 2; const side = [0, 0]; let solid = 0; for (let k = 1; k < l; k++) { if (filled(q.full, at, k, h * 0.8) < 0.7) continue; solid++; for (const z of [0, 1]) { const p = at(k, z ? h + 3 : -h - 3), x = Math.floor(p[0]), y = Math.floor(p[1]); if (!(x >= 0 && y >= 0 && x < q.body.w && y < q.body.h && q.body.on[y * q.body.w + x])) side[z]++; } }
  // A chimney or cupboard may fill in along one side of a long wall.
  return solid > l * 0.32 && solid > w.thick * 1.2 && (side[0] + side[1] > solid * 1.2 || (solid > w.thick * 4 && Math.max(...side) > solid * 0.6 && side[0] + side[1] > solid * 0.85));
}
const tolFor = (d: number) => Math.max(1.3, d * 0.2), alike = (d: number, t: number) => Math.abs(d - t) <= Math.max(1.2, t * 0.35);
/** Curved walls: circles through three nearby points that many others also lie on. */
function curveFinder(q: Read, live: () => Mid[]): () => { walls: FoundWall[]; have: number } | null {
  const { s } = q, T = Math.PI * 2; let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 0x80000000 * n); };
  const run = (l: Mid[], c: P, r: number, thick: number) => { const tol = tolFor(thick / 2), on = l.filter(p => alike(p.d, thick / 2) && Math.abs(Math.hypot(p.x - c[0], p.y - c[1]) - r) < tol); if (on.length < s.gap * 0.4) return null; const a = on.map(p => (Math.atan2(p.y - c[1], p.x - c[0]) + T) % T * r), all = T * r; a.push(...a.map(v => v + all)); const b = longest(a, s.gap * 1.1); return b && { ...b, on, whole: b.to - b.from >= all - s.gap * 0.3 }; };
  type Ring = { c: P; r: number; have: number; thick: number };
  const settle = (l: Mid[], ring: Ring): { walls: FoundWall[]; have: number } | null => {
    let g = ring, hit = run(l, g.c, g.r, g.thick); for (let t = 0; t < 4 && hit; t++) { const f = circle(hit.on.map(p => [p.x, p.y] as P), tolFor(g.thick / 2) * 1.5); if (!f) break; g = { ...g, c: f.c, r: f.r, thick: middle(hit.on.map(p => p.d)) * 2 }; hit = run(l, g.c, g.r, g.thick) ?? hit; } if (!hit || hit.have < s.gap * 0.45) return null;
    const { c, r, thick } = g, p = (v: number): P => [c[0] + r * Math.cos(v / r), c[1] + r * Math.sin(v / r)], piece = (x: number, y: number): FoundWall => ({ a: p(x), b: p(y), via: p((x + y) / 2), thick, openings: [] }); let l0 = hit.from, l1 = Math.min(hit.to, hit.from + T * r); const sweep = (l1 - l0) / r, bow = r * (1 - Math.cos(Math.min(Math.PI, sweep) / 2)); if (bow < Math.max(3.5, thick * 0.35) || sweep < 0.35) return null;
    if (!hit.whole) { const at = (v: number, o: number): P => { const u = p(v), t = v / r; return [u[0] - Math.cos(t) * o, u[1] - Math.sin(t) * o]; }; for (let n = 0; n < thick && filled(q.full, at, l0 - 0.5, thick * 0.4) > 0.6; n++) l0 -= 0.5; for (let n = 0; n < thick && filled(q.full, at, l1 + 0.5, thick * 0.4) > 0.6; n++) l1 += 0.5; }
    const cut = sweep > 5 ? [piece(l0, (l0 + l1) / 2), piece((l0 + l1) / 2, hit.whole ? l0 + T * r : l1)] : [piece(l0, l1)]; return cut.every(w => stands(q, w)) ? { walls: cut, have: hit.have } : null;
  };
  return () => {
    const l = live(); if (l.length < s.gap * 0.6) return null; let rings: Ring[] = []; const some = l.length > 1500 ? l.filter((_, i) => i % Math.ceil(l.length / 1500) === 0) : l, share = l.length / some.length;
    for (let i = 0; i < 2600; i++) {
      const a = l[rnd(l.length)], near = (p: Mid) => { const d = Math.hypot(p.x - a.x, p.y - a.y); return d > s.gap * 0.25 && d < s.gap * 3.2 && alike(p.d, a.d); }; let b: Mid | null = null, c: Mid | null = null; for (let t = 0; t < 24 && !c; t++) { const p = l[rnd(l.length)]; if (!near(p)) continue; if (!b) b = p; else if (Math.hypot(p.x - b.x, p.y - b.y) > s.gap * 0.25) c = p; } if (!b || !c) continue;
      const arc = arcOf({ a: [a.x, a.y], b: [c.x, c.y], via: [b.x, b.y] }); if (!arc || arc.r < s.gap * 0.35 || arc.r > s.gap * 8) continue; const tol = tolFor(a.d) * 1.2; let n = 0; for (const p of some) if (alike(p.d, a.d) && Math.abs(Math.hypot(p.x - arc.c[0], p.y - arc.c[1]) - arc.r) < tol) n++; const have = n * share; if (have < s.gap * 0.4) continue;
      const same = rings.findIndex(o => Math.hypot(o.c[0] - arc.c[0], o.c[1] - arc.c[1]) < s.gap * 0.15 && Math.abs(o.r - arc.r) < s.gap * 0.15); if (same >= 0) { if (rings[same].have < have) rings[same] = { c: arc.c, r: arc.r, have, thick: a.d * 2 }; } else rings.push({ c: arc.c, r: arc.r, have, thick: a.d * 2 }); if (rings.length > 90) rings = rings.sort((x, y) => y.have - x.have).slice(0, 40);
    }
    // Of the likeliest circles, the one with the longest wall really standing on it.
    let best: { walls: FoundWall[]; have: number } | null = null; for (const g of rings.sort((x, y) => y.have - x.have).slice(0, 30)) { const w = settle(l, g); if (w && w.have > (best?.have ?? 0)) best = w; } return best;
  };
}
/** Walls at any angle and round curves, the longest first: the line or circle most points agree on, again and again. */
function anyWay(q: Read, used: (w: FoundWall) => void, live: () => Mid[]): FoundWall[] {
  const { s, full } = q, out: FoundWall[] = [], N = 180, C = Array.from({ length: N }, (_, i) => Math.cos(i * Math.PI / N)), S = Array.from({ length: N }, (_, i) => Math.sin(i * Math.PI / N)), R = Math.ceil(Math.hypot(full.w, full.h) / 2) + 2, refused = new Set<Mid>(), ring = curveFinder(q, live); let bend = ring();
  const votes = new Int32Array(N * R * 2), vote = (p: Mid, v: number) => { for (let i = 0; i < N; i++) votes[i * R * 2 + Math.round((p.x * C[i] + p.y * S[i]) / 2) + R] += v; }; let counted: Mid[] = [];
  for (let k = 0; k < 160; k++) {
    const l = live().filter(p => !refused.has(p)); if (l.length < 10) break; if (k) { const still = new Set(l); for (const p of counted) if (!still.has(p)) vote(p, -1); } else for (const p of l) vote(p, 1); counted = l;
    // The few strongest, then the one with the longest real stretch.
    const top: Array<[number, number]> = []; let floor = 0; for (let i = 0; i < votes.length; i++) if (votes[i] > floor) { top.push([votes[i], i]); if (top.length > 40) { top.sort((a, b) => b[0] - a[0]); top.length = 16; floor = top[15][0]; } } top.sort((a, b) => b[0] - a[0]);
    let best: { w: FoundWall; have: number; on: Mid[] } | null = null; for (const [, i] of top.slice(0, 16)) {
      const a = Math.floor(i / (R * 2)); let nx = C[a], ny = S[a], rho = (i % (R * 2) - R) * 2, tol = 3, on: Mid[] = [], stretch: ReturnType<typeof longest> = null, thick = 0;
      for (let t = 0; t < 4; t++) { on = l.filter(p => Math.abs(p.x * nx + p.y * ny - rho) < tol); if (on.length < 8) break; thick = middle(on.map(p => p.d)) * 2; on = on.filter(p => alike(p.d, thick / 2)); const ux = -ny, uy = nx; stretch = longest(on.map(p => p.x * ux + p.y * uy), s.gap * 1.05); if (!stretch) break; const z = stretch; on = on.filter(p => { const v = p.x * ux + p.y * uy; return v >= z.from - 1 && v <= z.to + 1; });
        let mx = 0, my = 0; for (const p of on) { mx += p.x; my += p.y; } mx /= on.length; my /= on.length; let xx = 0, xy = 0, yy = 0; for (const p of on) { xx += (p.x - mx) ** 2; xy += (p.x - mx) * (p.y - my); yy += (p.y - my) ** 2; } const th = Math.atan2(2 * xy, xx - yy) / 2; const kx = -Math.sin(th), ky = Math.cos(th), g = kx * nx + ky * ny < 0 ? -1 : 1; nx = kx * g; ny = ky * g; rho = mx * nx + my * ny; tol = tolFor(thick / 2); }
      if (!stretch || on.length < 8) continue; const ux = -ny, uy = nx, v = on.map(p => p.x * ux + p.y * uy), at = (z: number): P => [nx * rho + ux * z, ny * rho + uy * z], w: FoundWall = { a: at(Math.min(...v)), b: at(Math.max(...v)), thick, openings: [] }; if (!best || stretch.have > best.have) best = { w, have: stretch.have, on };
    }
    // Straight unless a curve explains clearly more of the wall.
    if (bend && bend.have * 0.8 > (best?.have ?? 0)) { const now = ring(); if (now && now.have > bend.have * 0.7) { now.walls.forEach(used); out.push(...now.walls); } bend = ring(); continue; }
    if (!best || best.have < Math.max(10, s.gap * 0.12)) break; const w = best.w, at0 = placeOn(w), L = lengthOf(w); let e0 = 0, e1 = L; for (let n = 0; n < w.thick * 6 && filled(full, at0, e0 - 0.5, w.thick * 0.35) > 0.75; n++) e0 -= 0.5; for (let n = 0; n < w.thick * 6 && filled(full, at0, e1 + 0.5, w.thick * 0.35) > 0.75; n++) e1 += 0.5; const h = Math.min(w.thick / 2, (e1 - e0) / 4), wall: FoundWall = { ...w, a: at0(e0 + h, 0), b: at0(e1 - h, 0) };
    if (w.thick >= s.thinnest * 0.95 && e1 - e0 > w.thick * 1.6 && stands(q, { ...w, a: at0(e0, 0), b: at0(e1, 0) })) { out.push(wall); used(wall); } else for (const p of best.on) refused.add(p);
  }
  return out;
}
/** A door right at a corner leaves a wall's end short of the wall it belongs to. Carry it across when a door or window is drawn there. */
function bridge(q: Read, walls: FoundWall[]): FoundWall[] {
  return walls.map(w => { if (w.via) return w; let r = w; for (const end of ['a', 'b'] as const) { const l = lengthOf(r), at = placeOn(r), way = end === 'a' ? -1 : 1, from = end === 'a' ? 0 : l, h = r.thick / 2; if (l < h * 5) continue; let to = 0; for (let k = h + 3; k < q.s.gap * 1.2 && !to; k++) { const p = at(from + way * k, 0); if (walls.some(f => f !== w && along(f, p).off < 1.5 && Math.abs(((f.b[0] - f.a[0]) * (r.b[1] - r.a[1]) - (f.b[1] - f.a[1]) * (r.b[0] - r.a[0])) / (lengthOf(f) * l)) > 0.35)) to = k; } if (to < h + q.s.gap * 0.25) continue; let empty = 0; for (let k = h + 2; k < to - 2; k++) if (filled(q.full, at, from + way * k, h * 0.8) < 0.7) empty++; if (empty < q.s.gap * 0.22) continue; const e0 = from + way * (h + 1), e1 = from + way * (h + 1 + empty), k = kindOf(q.ink, at, Math.min(e0, e1), Math.max(e0, e1), h); if (k.kind !== 'opening' && k.sure) r = { ...r, [end]: at(from + way * to, 0) }; } return r; });
}
/** Doors and windows on a wall of any shape: stretches where its own thickness is not filled. */
function withOpenings(q: Read, w: FoundWall): FoundWall {
  const at = placeOn(w), l = lengthOf(w), half = w.thick / 2, openings: FoundOpening[] = []; for (let i = 0, from = -1; i <= l; i++) { const slim = i < l - 1 && filled(q.full, at, i + 0.5, half * (q.inked ? 0.84 : 1)) < (q.inked ? 0.78 : 0.85); if (slim && from < 0) from = i; if (!slim && from >= 0) { const wide = i - from; if (wide > q.s.gap * 0.22 && wide <= q.s.gap * 1.1 && from > w.thick * 0.4 && i < l - w.thick * 0.4) openings.push({ at: (from + i) / 2, width: wide, ...kindOf(q.ink, at, from, i, half) }); from = -1; } } return { ...w, openings };
}

/** Carry each loose end on to the middle of the wall it runs into, so corners at any angle meet. */
function joinUp(walls: FoundWall[], s: WallSizes): FoundWall[] {
  const was = walls.map(w => ({ ...w })), out = walls.map(w => ({ ...w, openings: w.openings.map(o => ({ ...o })) }));
  out.forEach((w, i) => { for (const end of ['a', 'b'] as const) {
    const p = was[i][end], me = arcOf(was[i]), L = lengthOf(was[i]); let best: P | null = null, far = Infinity;
    was.forEach((q, j) => { if (j === i) return; const reach = q.thick / 2 + w.thick / 2 + Math.max(4, s.thinnest), other = arcOf(q), hits: P[] = [];
      const line = (r: FoundWall): [P, P] => { const l = lengthOf(r) || 1; return [r.a, [(r.b[0] - r.a[0]) / l, (r.b[1] - r.a[1]) / l]]; }, cross = (o: P, u: P, k: Arc) => { const x = o[0] - k.c[0], y = o[1] - k.c[1], b = x * u[0] + y * u[1], c = x * x + y * y - k.r * k.r, d = b * b - c; if (d < 0) return; for (const g of [-1, 1]) { const t = -b + g * Math.sqrt(d); hits.push([o[0] + u[0] * t, o[1] + u[1] * t]); } };
      if (!me && !other) { const [o, u] = line(was[i]), [o2, v] = line(q), d = u[0] * v[1] - u[1] * v[0]; if (Math.abs(d) > 0.12) { const t = ((o2[0] - o[0]) * v[1] - (o2[1] - o[1]) * v[0]) / d; hits.push([o[0] + u[0] * t, o[1] + u[1] * t]); } } else if (me && !other) cross(...line(q), me); else if (!me && other) cross(...line(was[i]), other);
      for (const e of [q.a, q.b]) if (Math.hypot(e[0] - p[0], e[1] - p[1]) < reach * 0.8 && (me || other)) hits.push(e); // a curve running straight on into a wall
      for (const x of hits) { const d = Math.hypot(x[0] - p[0], x[1] - p[1]), k = along(q, x); if (d < reach * 1.6 && d < far && d < L * 0.5 && k.off < reach) { far = d; best = x; } } });
    if (!best) continue; const to = best as P, before = placeOn(w); if (!me) { const u = before(1, 0), way = [u[0] - w.a[0], u[1] - w.a[1]], add = end === 'a' ? (w.a[0] - to[0]) * way[0] + (w.a[1] - to[1]) * way[1] : 0; w[end] = to; for (const o of w.openings) o.at += add; } else { const k = along(was[i], to), add = end === 'a' ? (k.s > 0 ? -k.s : k.off) : 0; w[end] = to; for (const o of w.openings) o.at += add; }
  } });
  return out.map(w => { const l = lengthOf(w); return { ...w, openings: w.openings.filter(o => o.at - o.width / 2 > 0 && o.at + o.width / 2 < l) }; });
}

/** Where a straight wall runs smoothly into a curve, both should stop at the spot the curve begins. */
function meetSmoothly(walls: FoundWall[], s: WallSizes): FoundWall[] {
  const out = walls.map(w => ({ ...w, openings: w.openings.map(o => ({ ...o })) })), loose = new Map<FoundWall, Array<{ end: 'a' | 'b'; to: P }>>();
  for (const c of out) { const k = arcOf(c); if (!k) continue; for (const q of out) { if (q.via) continue; const l = lengthOf(q), u = [(q.b[0] - q.a[0]) / l, (q.b[1] - q.a[1]) / l], t = (k.c[0] - q.a[0]) * u[0] + (k.c[1] - q.a[1]) * u[1], f: P = [q.a[0] + u[0] * t, q.a[1] + u[1] * t], off = Math.hypot(f[0] - k.c[0], f[1] - k.c[1]); if (Math.abs(off - k.r) > Math.max(2.5, c.thick * 0.35)) continue; const room = Math.min(k.r * 0.75, s.gap * 2) + c.thick, end = Math.abs(t) < Math.abs(t - l) ? 'a' as const : 'b' as const; if (Math.abs(end === 'a' ? t : t - l) > room) continue; for (const e of ['a', 'b'] as const) if (Math.hypot(c[e][0] - f[0], c[e][1] - f[1]) < room) { loose.set(c, [...(loose.get(c) ?? []), { end: e, to: f }]); if (end === 'a') for (const o of q.openings) o.at -= t; q[end] = f; } } }
  for (const [c, l] of loose) { const k = arcOf(c)!, g = Math.sign(k.sweep), T = Math.PI * 2; let from = k.from, sweep = k.sweep; for (const { end, to } of l) { const a = Math.atan2(to[1] - k.c[1], to[0] - k.c[0]), at = end === 'a' ? k.from : k.from + k.sweep; let d = ((a - at) % T + T) % T; if (d > Math.PI) d -= T; if (end === 'a') { from += d; sweep -= d; for (const o of c.openings) o.at -= g * d * k.r; } else sweep += d; } const p = (a: number): P => [k.c[0] + k.r * Math.cos(a), k.c[1] + k.r * Math.sin(a)]; c.a = p(from); c.b = p(from + sweep); c.via = p(from + sweep / 2); for (const { end, to } of l) for (const q of out) if (!q.via) for (const e of ['a', 'b'] as const) if (q[e] === to) q[e] = c[end]; }
  return out;
}

/** Drop what does not belong to a real run of walls. The first `sure` are kept as they are. */
function believable(found: FoundWall[], sure: number, s: WallSizes): FoundWall[] {
  // Lettering, stairs, chairs and compass roses bend and lean too. A run of walls is long, and mostly in one piece.
  const touch = (w: FoundWall, f: FoundWall) => [w.a, w.b].some(p => along(f, p).off < f.thick / 2 + w.thick / 2 + s.gap * 0.8) || [f.a, f.b].some(p => along(w, p).off < w.thick / 2 + f.thick / 2 + s.gap * 0.8), run = new Map<FoundWall, number>(); for (const w of found) { if (run.has(w)) continue; const set = new Set([w]); for (const x of set) for (const f of found) if (!set.has(f) && touch(x, f)) set.add(f); let l = 0, most = 0; for (const x of set) { const n = lengthOf(x); l += n; most = Math.max(most, n); } for (const x of set) run.set(x, most > s.gap * 1.2 ? l : 0); }
  // Short pieces must really run into a wall, the shortest at both ends.
  const ends = (w: FoundWall) => [w.a, w.b].filter(p => found.some(f => f !== w && lengthOf(f) > lengthOf(w) * 0.8 && along(f, p).off < f.thick / 2 + w.thick * 0.8 + s.thinnest)).length;
  return found.filter((w, i) => { if (i < sure) return true; const k = arcOf(w), l = lengthOf(w); return run.get(w)! > s.gap * 4 && l > s.gap * 0.25 && l > w.thick * 1.4 && (l > s.gap * 1.3 || ends(w) > (l > s.gap * 0.7 ? 0 : 1)) && (!k || (l > s.gap * 0.6 && k.r > s.gap * 0.3)); });
}

export function findAllWalls(ink: Mask, s: WallSizes): FoundWall[] {
  const dark = open(ink, s.thinnest * 0.72).on.reduce((a, x) => a + x, 0), inked = dark > s.thinnest * s.gap * 4, full = inked ? ink : solidWalls(ink, s), body = open(full, s.thinnest / 2 - 0.5), q: Read = { ink, full, body, s, inked };
  // Middle-line points still unexplained.
  let pts = middles(body, s); const all = pts, live = () => pts, use = (w: FoundWall) => { pts = pts.filter(p => along(w, [p.x, p.y]).off > w.thick / 2 + 1.5); };
  // How much of the plan runs level or upright decides who goes first.
  const level = findWalls(ink, s, { inked, full: inked ? undefined : full }), held = all.filter(p => level.some(w => along(w, [p.x, p.y]).off <= w.thick / 2 + 1.5)).length, square = held > all.length * 0.55, sure = square ? level : []; sure.forEach(use);
  const other = anyWay(q, use, live), usual = middle([...sure, ...other].filter(w => lengthOf(w) > s.gap).map(w => w.thick)) || s.thinnest * 2.5, extra = other.filter(w => w.thick > usual * 0.35 && w.thick < usual * 2), found = believable([...sure, ...extra], sure.length, s);
  if (found.length === sure.length) return level; const met = joinUp(meetSmoothly(bridge(q, found), s), s); return met.map((w, i) => (i < sure.length && w.openings.length ? w : withOpenings(q, w)));
}
