// The ground as a surface: a constrained Delaunay triangulation of the survey's points that keeps every breakline as an edge.
//   Safe      Places are held as whole tenths of a millimetre and every side-of-line and in-circle test is exact, so near-level
//             rows of points, repeated points and grids cannot break it.
//   Sweep     Points join in order from west to east against the outer edge, swapping diagonals until no point lies in a circle.
//   Kept      Breaklines are forced in by swapping the diagonals they cross (Sloan 1993), then the rest is made Delaunay again.
// Metres, x east, y north, z up. Heights are never made up outside the surveyed points: `at` gives null there.
import type { Site } from '../types';

export type P = [number, number]; export type V3 = [number, number, number];
export interface Ground { x: Float64Array; y: Float64Array; z: Float64Array; tri: Uint32Array; box: { x0: number; y0: number; x1: number; y1: number }; warnings: string[]; at(x: number, y: number): number | null; /** rise over run, and which way is down */ slope(x: number, y: number): { grade: number; down: P } | null; /** plan area, m² */ area: number }
const Q = 1e4, nx = (e: number) => (e % 3 === 2 ? e - 2 : e + 1), pv = (e: number) => (e % 3 === 0 ? e + 2 : e - 1);
/** Above 0 when c is left of a to b. Exact for whole numbers. */
export function side(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const l = (bx - ax) * (cy - ay), r = (by - ay) * (cx - ax), d = l - r; if (Math.abs(d) > 1e-14 * (Math.abs(l) + Math.abs(r))) return Math.sign(d);
  if (Math.abs(l) + Math.abs(r) < 4e15) return Math.sign(d); const e = BigInt(bx - ax) * BigInt(cy - ay) - BigInt(by - ay) * BigInt(cx - ax); return e > 0n ? 1 : e < 0n ? -1 : 0;
}
/** Above 0 when d is inside the circle through a, b, c (which go anticlockwise). Exact for whole numbers. */
export function inCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const a = ax - dx, b = ay - dy, c = bx - dx, d = by - dy, e = cx - dx, f = cy - dy, p = a * a + b * b, q = c * c + d * d, r = e * e + f * f, v = p * (c * f - d * e) - q * (a * f - b * e) + r * (a * d - b * c);
  if (Math.abs(v) > 1e-13 * (p * (Math.abs(c * f) + Math.abs(d * e)) + q * (Math.abs(a * f) + Math.abs(b * e)) + r * (Math.abs(a * d) + Math.abs(b * c)))) return Math.sign(v);
  const [A, B, C, D, E, F] = [a, b, c, d, e, f].map(BigInt), w = (A * A + B * B) * (C * F - D * E) - (C * C + D * D) * (A * F - B * E) + (E * E + F * F) * (A * D - B * C); return w > 0n ? 1 : w < 0n ? -1 : 0;
}
/** Triangles over whole-number places, with `keep` edges held. Points must be different from each other. */
export function triangulate(X: ArrayLike<number>, Y: ArrayLike<number>, keep: Array<[number, number]> = []): { tri: number[]; lost: Array<[number, number]> } {
  const n = X.length, ord = Array.from({ length: n }, (_, i) => i).sort((a, b) => X[a] - X[b] || Y[a] - Y[b]), tri: number[] = [], opp: number[] = [], fix: boolean[] = [], vh = new Int32Array(n).fill(-1), hn = new Int32Array(n), hp = new Int32Array(n), he = new Int32Array(n);
  const o = (a: number, b: number, c: number) => side(X[a], Y[a], X[b], Y[b], X[c], Y[c]), link = (a: number, b: number) => { opp[a] = b; if (b >= 0) opp[b] = a; else he[tri[a]] = a; };
  const add = (a: number, b: number, c: number) => { const t = tri.length; tri.push(a, b, c); opp.push(-1, -1, -1); fix.push(false, false, false); vh[a] = t; vh[b] = t + 1; vh[c] = t + 2; return t; };
  let k = 2; while (k < n && o(ord[0], ord[1], ord[k]) === 0) k++; if (n < 3 || k >= n) return { tri: [], lost: keep };
  const flip = (a: number) => {
    const b = opp[a], an = nx(a), ap = pv(a), bn = nx(b), bp = pv(b), p0 = tri[a], p1 = tri[b], pr = tri[ap], pl = tri[bp], out = [bn, ap, an, bp].map(e => [opp[e], fix[e]] as [number, boolean]), i = a - a % 3, j = b - b % 3;
    tri[i] = p0; tri[i + 1] = pl; tri[i + 2] = pr; tri[j] = p1; tri[j + 1] = pr; tri[j + 2] = pl;
    [i, i + 2, j, j + 2].forEach((e, q) => { link(e, out[q][0]); fix[e] = out[q][1]; }); link(i + 1, j + 1); fix[i + 1] = fix[j + 1] = false; for (const e of [i, i + 1, i + 2, j, j + 1, j + 2]) vh[tri[e]] = e; return i + 1;
  };
  const settle = (st: number[]) => { while (st.length) { const a = st.pop()!, b = opp[a]; if (b < 0 || fix[a]) continue; const p0 = tri[a], p1 = tri[nx(a)], pr = tri[pv(a)], pl = tri[pv(b)]; if (inCircle(X[p0], Y[p0], X[p1], Y[p1], X[pr], Y[pr], X[pl], Y[pl]) > 0) { const d = flip(a), e = opp[d], i = d - d % 3, j = e - e % 3; st.push(i, i + 2, j, j + 2); } } };
  const c = ord.slice(0, k), s = ord[k]; if (o(c[0], c[1], s) < 0) c.reverse(); // the first points can all be in one line
  for (let i = 0; i + 1 < k; i++) { const t = add(c[i], c[i + 1], s); link(t, -1); hn[c[i]] = c[i + 1]; hp[c[i + 1]] = c[i]; if (i) link(t + 2, t - 2); else { link(t + 2, -1); hn[s] = c[0]; hp[c[0]] = s; } if (i + 2 === k) { link(t + 1, -1); hn[c[i + 1]] = s; hp[s] = c[i + 1]; } }
  settle(tri.map((_, i) => i));
  for (let m = k + 1, last = s; m < n; m++) {
    // The point just added is the most easterly so far, so the next one can always see it.
    const p = ord[m], q = last; let r = q, first = -1, prev = -1; const st: number[] = [];
    while (o(r, hn[r], p) < 0) { const w = hn[r], t = add(w, r, p); link(t, he[r]); if (prev >= 0) link(t + 1, prev); else first = t + 1; prev = t + 2; st.push(t); r = w; }
    let l = q, back = first; while (o(hp[l], l, p) < 0) { const w = hp[l], t = add(l, w, p); link(t, he[w]); if (back >= 0) link(t + 2, back); else prev = t + 2; back = t + 1; st.push(t); l = w; }
    link(back, -1); link(prev, -1); hn[l] = p; hp[p] = l; hn[p] = r; hp[r] = p; settle(st); last = p;
  }
  /** Every edge leaving a corner. */
  const ring = (u: number, fn: (e: number) => boolean) => { let e = vh[u]; const at = e; do { if (fn(e)) return; e = opp[pv(e)]; } while (e >= 0 && e !== at); if (e < 0) { e = opp[at]; while (e >= 0) { e = nx(e); if (fn(e)) return; e = opp[e]; } } };
  const find = (a: number, b: number) => { let r = -1; ring(a, e => (tri[nx(e)] === b ? (r = e, true) : tri[pv(e)] === b ? (r = pv(e), true) : false)); return r; };
  const hold = (u: number, v: number): boolean => {
    let got = -1, mid = -1, start = -1; ring(u, e => { const p = tri[nx(e)], q = tri[pv(e)]; if (p === v) { got = e; return true; } if (q === v) { got = pv(e); return true; } const a = o(u, v, p), b = o(u, v, q), ahead = (w: number) => (X[w] - X[u]) * (X[v] - X[u]) + (Y[w] - Y[u]) * (Y[v] - Y[u]) > 0; if (!a && ahead(p)) { mid = p; return true; } if (!b && ahead(q)) { mid = q; return true; } if (a < 0 && b > 0) { start = nx(e); return true; } return false; });
    if (got >= 0) { fix[got] = true; if (opp[got] >= 0) fix[opp[got]] = true; return true; } if (mid >= 0) return hold(u, mid) && hold(mid, v); if (start < 0) return false;
    const cut: Array<[number, number]> = []; let e = start; for (;;) { if (fix[e]) return false; cut.push([tri[e], tri[nx(e)]]); const b = opp[e]; if (b < 0) return false; const w = tri[pv(b)]; if (w === v) break; const a = o(u, v, w); if (!a) return hold(u, w) && hold(w, v); e = a > 0 ? nx(b) : pv(b); }
    const made: Array<[number, number]> = []; let guard = 0; while (cut.length) { if (guard++ > 60 * (cut.length + 40)) return false; const [a, b] = cut.shift()!, h = find(a, b); if (h < 0) continue; const w = tri[pv(h)], z = tri[pv(opp[h])]; if (o(z, w, a) * o(z, w, b) >= 0) { cut.push([a, b]); continue; } flip(h); if (w !== u && w !== v && z !== u && z !== v && o(u, v, w) * o(u, v, z) < 0) cut.push([w, z]); else made.push([w, z]); }
    const h = find(u, v); if (h < 0) return false; fix[h] = true; if (opp[h] >= 0) fix[opp[h]] = true; settle(made.map(([a, b]) => find(a, b)).filter(x => x >= 0)); return true;
  };
  const lost = keep.filter(([a, b]) => a !== b && !hold(a, b)); return { tri, lost };
}

/** Heights over a triangle list, with a grid of buckets so asking is quick. */
export function surface(x: Float64Array, y: Float64Array, z: Float64Array, tri: Uint32Array, warnings: string[] = []): Ground {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, area = 0; for (let i = 0; i < x.length; i++) { x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]); y0 = Math.min(y0, y[i]); y1 = Math.max(y1, y[i]); }
  const m = tri.length / 3, g = Math.max(1, Math.min(400, Math.ceil(Math.sqrt(m)))), W = (x1 - x0) / g || 1, H = (y1 - y0) / g || 1, bins: number[][] = Array.from({ length: g * g }, () => []), cl = (v: number) => Math.max(0, Math.min(g - 1, Math.floor(v)));
  for (let t = 0; t < m; t++) { const [a, b, c] = [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]; area += Math.abs((x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a])) / 2; const lo = Math.min(x[a], x[b], x[c]), hi = Math.max(x[a], x[b], x[c]), bo = Math.min(y[a], y[b], y[c]), to = Math.max(y[a], y[b], y[c]); for (let j = cl((bo - y0) / H - 1e-9); j <= cl((to - y0) / H + 1e-9); j++) for (let i = cl((lo - x0) / W - 1e-9); i <= cl((hi - x0) / W + 1e-9); i++) bins[j * g + i].push(t); }
  const find = (px: number, py: number) => { if (px < x0 - 1e-6 || px > x1 + 1e-6 || py < y0 - 1e-6 || py > y1 + 1e-6) return null; let best: { a: number; b: number; c: number; u: number; v: number; w: number } | null = null, worst = -1e-7;
    for (const t of bins[cl((py - y0) / H) * g + cl((px - x0) / W)]) { const a = tri[3 * t], b = tri[3 * t + 1], c = tri[3 * t + 2], d = (x[b] - x[a]) * (y[c] - y[a]) - (y[b] - y[a]) * (x[c] - x[a]), v = ((px - x[a]) * (y[c] - y[a]) - (py - y[a]) * (x[c] - x[a])) / d, w = ((x[b] - x[a]) * (py - y[a]) - (y[b] - y[a]) * (px - x[a])) / d, u = 1 - v - w, k = Math.min(u, v, w); if (k > worst) { worst = k; best = { a, b, c, u, v, w }; if (k >= 0) break; } } return best; };
  return { x, y, z, tri, warnings, area, box: { x0, y0, x1, y1 }, at(px, py) { const f = find(px, py); return f ? f.u * z[f.a] + f.v * z[f.b] + f.w * z[f.c] : null; },
    slope(px, py) { const f = find(px, py); if (!f) return null; const { a, b, c } = f, ux = x[b] - x[a], uy = y[b] - y[a], uz = z[b] - z[a], vx = x[c] - x[a], vy = y[c] - y[a], vz = z[c] - z[a], d = ux * vy - uy * vx, gx = (uz * vy - vz * uy) / d, gy = (vz * ux - uz * vx) / d, k = Math.hypot(gx, gy); return { grade: k, down: k ? [-gx / k, -gy / k] : [0, 0] }; } };
}
export interface Line3 { pts: V3[]; code?: string }
/** The surface through points and breaklines. Breaklines that cross are joined where they meet. Null when there are too few points. */
export function makeGround(points: Array<{ x: number; y: number; z: number }>, lines: Line3[] = []): Ground | null {
  const all = [...points, ...lines.flatMap(l => l.pts.map(p => ({ x: p[0], y: p[1], z: p[2] })))].filter(p => Number.isFinite(p.x + p.y + p.z)); if (all.length < 3) return null;
  const ox = Math.round(all[0].x), oy = Math.round(all[0].y), at = new Map<string, number>(), X: number[] = [], Y: number[] = [], Z: number[] = [], warn: string[] = []; let clash = 0, worst = 0;
  const put = (x: number, y: number, z: number, quiet = false) => { const a = Math.round((x - ox) * Q), b = Math.round((y - oy) * Q), k = `${a},${b}`, i = at.get(k); if (i !== undefined) { const d = Math.abs(Z[i] - z); if (d > 0.02 && !quiet) { clash++; worst = Math.max(worst, d); } return i; } at.set(k, X.length); X.push(a); Y.push(b); Z.push(z); return X.length - 1; };
  for (const p of points) if (Number.isFinite(p.x + p.y + p.z)) put(p.x, p.y, p.z);
  let seg: Array<[number, number]> = []; for (const l of lines) { let was = -1; for (const p of l.pts) { if (!Number.isFinite(p[0] + p[1] + p[2])) { was = -1; continue; } const i = put(...p); if (was >= 0 && was !== i) seg.push([was, i]); was = i; } }
  // Where two breaklines cross, both must share a corner. The first line's height is used, and a disagreement is reported.
  const cuts: Array<Array<[number, number]>> = seg.map(() => []), box = seg.map(([a, b]) => [Math.min(X[a], X[b]), Math.max(X[a], X[b]), Math.min(Y[a], Y[b]), Math.max(Y[a], Y[b])]), by = seg.map((_, i) => i).sort((a, b) => box[a][0] - box[b][0]); let cross = 0, gap = 0;
  for (let i = 0; i < by.length; i++) for (let j = i + 1; j < by.length && box[by[j]][0] <= box[by[i]][1]; j++) { const s = by[i], t = by[j]; if (box[s][2] > box[t][3] || box[t][2] > box[s][3]) continue; const [a, b] = seg[s], [c, d] = seg[t]; if (a === c || a === d || b === c || b === d) continue; const f = (p: number, q: number, r: number) => side(X[p], Y[p], X[q], Y[q], X[r], Y[r]); if (f(a, b, c) * f(a, b, d) >= 0 || f(c, d, a) * f(c, d, b) >= 0) continue;
    const rx = X[b] - X[a], ry = Y[b] - Y[a], sx = X[d] - X[c], sy = Y[d] - Y[c], den = rx * sy - ry * sx, u = ((X[c] - X[a]) * sy - (Y[c] - Y[a]) * sx) / den, v = ((X[c] - X[a]) * ry - (Y[c] - Y[a]) * rx) / den, z1 = Z[a] + (Z[b] - Z[a]) * u, z2 = Z[c] + (Z[d] - Z[c]) * v; cross++; gap = Math.max(gap, Math.abs(z1 - z2)); const k = put((X[a] + rx * u) / Q + ox, (Y[a] + ry * u) / Q + oy, z1, true); cuts[s].push([u, k]); cuts[t].push([v, k]); }
  seg = seg.flatMap(([a, b], i) => { const p = [a, ...cuts[i].sort((m, n) => m[0] - n[0]).map(c => c[1]), b]; return p.slice(1).map((q, k) => [p[k], q] as [number, number]); });
  if (clash) warn.push(`${clash} ${clash === 1 ? 'place has' : 'places have'} two different heights, up to ${worst.toFixed(2)} m apart. The first height was used. A retaining wall drawn as one line does this.`); if (gap > 0.05) warn.push(`${cross} breakline crossings disagree on height by up to ${gap.toFixed(2)} m.`);
  const { tri, lost } = triangulate(X, Y, seg); if (!tri.length) return null; if (lost.length) warn.push(`${lost.length} breakline pieces could not be kept.`);
  return surface(Float64Array.from(X, v => v / Q + ox), Float64Array.from(Y, v => v / Q + oy), Float64Array.from(Z), Uint32Array.from(tri), warn);
}
export const isNew = (code?: string) => /^\s*(fg|fs|prop|finish|final|design|tw|bw|tc)\b|proposed|finished? grade/i.test(code ?? '');
/** Lines that mark a thing on the ground rather than its shape: they carry no trustworthy height unless their heights vary or are set. */
export const isShape = (l: Line3) => l.pts.some(p => p[2] !== 0);
/** The surface as surveyed, and as proposed when the points or lines say FG, FS, PROPOSED or FINISHED GRADE. */
export function groundsOf(s: Site): { now: Ground | null; later: Ground | null } {
  const lines = s.lines.filter(isShape), pts = s.points.filter(p => !/^(door|ds|dp|downpipe|downspout|rwp|gm|gas|ffe?|floor)\b/i.test(p.code ?? '')), a = pts.filter(p => !isNew(p.code)), b = pts.filter(p => isNew(p.code)), la = lines.filter(l => !isNew(l.code)), lb = lines.filter(l => isNew(l.code));
  const now = makeGround(a, la); if (!b.length && !lb.length) return { now, later: null };
  // Proposed heights replace the survey only where they are drawn. Outside them the ground stays as it is.
  const patch = makeGround(b, lb); return { now, later: patch && now ? { ...patch, warnings: [...patch.warnings], at: (x, y) => patch.at(x, y) ?? now.at(x, y), slope: (x, y) => patch.slope(x, y) ?? now.slope(x, y), box: { x0: Math.min(patch.box.x0, now.box.x0), y0: Math.min(patch.box.y0, now.box.y0), x1: Math.max(patch.box.x1, now.box.x1), y1: Math.max(patch.box.y1, now.box.y1) } } : patch };
}
/** Lines of equal height, joined end to end. */
export function contours(g: Ground, every: number, from = 0): Array<{ z: number; pts: P[]; closed: boolean }> {
  const lo = Math.min(...g.z), hi = Math.max(...g.z), out: Array<{ z: number; pts: P[]; closed: boolean }> = [];
  for (let k = Math.ceil((lo - from) / every - 1e-9); from + k * every <= hi + 1e-9; k++) {
    const z = from + k * every, lift = z + 1.7e-7, at = new Map<string, { p: P; to: string[] }>(), node = (a: number, b: number) => { const key = a < b ? `${a}_${b}` : `${b}_${a}`; if (!at.has(key)) { const t = (lift - g.z[a]) / (g.z[b] - g.z[a]); at.set(key, { p: [g.x[a] + (g.x[b] - g.x[a]) * t, g.y[a] + (g.y[b] - g.y[a]) * t], to: [] }); } return key; };
    for (let t = 0; t < g.tri.length; t += 3) { const v = [g.tri[t], g.tri[t + 1], g.tri[t + 2]], hit: string[] = []; for (let i = 0; i < 3; i++) { const a = v[i], b = v[(i + 1) % 3]; if (g.z[a] < lift !== g.z[b] < lift) hit.push(node(a, b)); } if (hit.length === 2) { at.get(hit[0])!.to.push(hit[1]); at.get(hit[1])!.to.push(hit[0]); } }
    const used = new Set<string>(), walk = (s: string) => { const pts: P[] = []; let c: string | undefined = s; while (c && !used.has(c)) { used.add(c); pts.push(at.get(c)!.p); c = at.get(c)!.to.find(n => !used.has(n)); } return pts; };
    for (const [s, n] of at) if (n.to.length === 1 && !used.has(s)) out.push({ z, pts: walk(s), closed: false }); for (const s of at.keys()) if (!used.has(s)) out.push({ z, pts: walk(s), closed: true });
  }
  return out.filter(c => c.pts.length > 1);
}
/** Earth to dig and to bring, by adding up small squares. `cell` is the square used. */
export function cutFill(now: Ground, later: Ground, inside?: P[], cell?: number): { cut: number; fill: number; area: number; cell: number; deepest: number; highest: number } {
  const b = later.box, s = cell ?? Math.max(0.1, Math.sqrt((b.x1 - b.x0) * (b.y1 - b.y0) / 160000)), r = { cut: 0, fill: 0, area: 0, cell: s, deepest: 0, highest: 0 };
  for (let y = b.y0 + s / 2; y < b.y1; y += s) for (let x = b.x0 + s / 2; x < b.x1; x += s) { if (inside && !within([x, y], inside)) continue; const p = now.at(x, y), q = later.at(x, y); if (p === null || q === null) continue; const d = q - p; r.area += s * s; if (d > 0) { r.fill += d * s * s; r.highest = Math.max(r.highest, d); } else { r.cut -= d * s * s; r.deepest = Math.max(r.deepest, -d); } }
  return r;
}
/** Heights along a straight cut, with a point at every triangle edge, so the line is exact. */
export function section(g: Ground, a: P, b: P): Array<{ d: number; z: number }> {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ts = new Set<number>([0, 1]), dx = b[0] - a[0], dy = b[1] - a[1]; for (let t = 0; t < g.tri.length; t += 3) for (let i = 0; i < 3; i++) { const p = g.tri[t + i], q = g.tri[t + (i + 1) % 3]; if (p > q) continue; const ex = g.x[q] - g.x[p], ey = g.y[q] - g.y[p], d = dx * ey - dy * ex; if (Math.abs(d) < 1e-12) continue; const u = ((g.x[p] - a[0]) * ey - (g.y[p] - a[1]) * ex) / d, v = ((g.x[p] - a[0]) * dy - (g.y[p] - a[1]) * dx) / d; if (u > 0 && u < 1 && v >= 0 && v <= 1) ts.add(+u.toFixed(9)); }
  return [...ts].sort((p, q) => p - q).flatMap(t => { const z = g.at(a[0] + dx * t, a[1] + dy * t); return z === null ? [] : [{ d: t * L, z }]; });
}
export function within(p: P, poly: ArrayLike<P> & P[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (yi > p[1] !== yj > p[1] && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; }
export const areaOf = (p: P[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
/** Nearest place on a piece of line, and how far. */
export function toSeg(p: P, a: P, b: P): { d: number; t: number; at: P } { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0, at: P = [a[0] + dx * t, a[1] + dy * t]; return { d: Math.hypot(p[0] - at[0], p[1] - at[1]), t, at }; }
export const toPoly = (p: P, poly: P[], closed = true) => { let best = { d: Infinity, t: 0, at: p, i: 0 }; for (let i = 0; i < poly.length - (closed ? 0 : 1); i++) { const s = toSeg(p, poly[i], poly[(i + 1) % poly.length]); if (s.d < best.d) best = { ...s, i }; } return best; };
