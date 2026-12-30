// Hollows a view shows without outlining them: dashed lines for edges hidden behind the face, and cut-through (section)
// views where hatching marks the solid. Each comes back as a shape on the view; another view says how it runs in depth.
import { areas, distance, grow, outlines, roundOf, thin, tidy, type Mask, type P } from './ground';
import type { View } from './views';

export interface Hollow { id: number; /** In the view's own pixels. */ loop: P[]; box: [number, number, number, number]; kind: 'dashed' | 'section' }
export interface Hidden { hollows: Hollow[]; /** Circles drawn dashed. */ rings: Array<{ c: P; r: number }>; /** The view is a cut through the part. */ section: boolean }

interface Dash { id: number; c: P; /** Along the dash. */ u: P; long: number; wide: number }
interface Seg { at: number; from: number; to: number; /** The end runs into a drawn line. */ shutA?: boolean; shutB?: boolean }

export function findHidden(ink: Mask, v: View): Hidden {
  const cut = sectionOf(ink, v), out: Hidden = { hollows: [], rings: [], section: !!cut }; let id = 0;
  if (cut) for (const l of cut) out.hollows.push({ id: ++id, loop: l, box: boxOf(l), kind: 'section' });
  const all = dashes(ink, v), used = new Set<number>(); out.rings = rings(all, v.line, used); const rest = all.filter(d => !used.has(d.id)), rects: Array<[number, number, number, number]> = [];
  // Where two dashed lines make a corner the corner itself is often a gap: carry each on to the other.
  const both = [lines(ink, rest, v, false), lines(ink, rest, v, true)], reach = v.line * 3 + 6; both.forEach((l, i) => { for (const s of l) for (const q of both[1 - i]) { if (s.at < q.from - reach || s.at > q.to + reach) continue; if (!s.shutA && Math.abs(q.at - s.from) < reach) { s.from = q.at; } if (!s.shutB && Math.abs(q.at - s.to) < reach) { s.to = q.at; } } });
  for (const flat of [false, true]) for (const [a, b] of pairs(both[flat ? 1 : 0], v.line)) { const f = (a.from + b.from) / 2, t = (a.to + b.to) / 2; rects.push(flat ? [f, a.at, t, b.at] : [a.at, f, b.at, t]); }
  const area = (r: number[]) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]); rects.forEach((r, i) => { if (rects.slice(0, i).some(q => { const o = area([Math.max(r[0], q[0]), Math.max(r[1], q[1]), Math.min(r[2], q[2]), Math.min(r[3], q[3])]); return o > 0.85 * Math.max(area(r), area(q)); })) return; out.hollows.push({ id: ++id, loop: [[r[0], r[1]], [r[0], r[3]], [r[2], r[3]], [r[2], r[1]]], box: r, kind: 'dashed' }); });
  return out;
}
export const boxOf = (l: P[]): [number, number, number, number] => [Math.min(...l.map(p => p[0])), Math.min(...l.map(p => p[1])), Math.max(...l.map(p => p[0])), Math.max(...l.map(p => p[1]))];

/** In a section the solid is hatched. What is shut in and not hatched is hollow. */
function sectionOf(ink: Mask, v: View): P[][] | null {
  const { w } = ink, d = distance(ink, 1), n = v.rooms.length; if (n < 8) return null; let most = 0; for (const r of v.rooms) most = Math.max(most, r.id);
  const s = Array.from({ length: most + 1 }, () => ({ n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0, deep: 0 })); v.label.forEach((l, i) => { const q = s[l]; if (!l || !q) return; const x = i % w, y = (i - x) / w; q.n++; q.x += x; q.y += y; q.xx += x * x; q.yy += y * y; q.xy += x * y; if (d[i] > q.deep) q.deep = d[i]; });
  const slant = (id: number) => { const q = s[id], a = q.xx / q.n - (q.x / q.n) ** 2, b = q.yy / q.n - (q.y / q.n) ** 2, c = q.xy / q.n - q.x * q.y / q.n / q.n, m = Math.hypot((a - b) / 2, c), turn = Math.abs(Math.atan2(2 * c, a - b) * 90 / Math.PI); return (a + b) / 2 + m > 5 * Math.max(0.1, (a + b) / 2 - m) && Math.min(turn, 180 - turn) > 20 && Math.min(turn, 180 - turn) < 70; };
  const strips = v.rooms.filter(r => slant(r.id)); let whole = 0; for (const b of v.body.on) whole += b; if (strips.length < 6 || strips.reduce((x, r) => x + r.size, 0) < whole * 0.08) return null;
  const deep = strips.map(r => s[r.id].deep).sort((a, b) => a - b)[strips.length >> 1], open = new Set(v.rooms.filter(r => !slant(r.id) && s[r.id].deep > deep * 1.7).map(r => r.id));
  return [...open].flatMap(id => { const m = grow({ ...ink, on: Uint8Array.from(v.label, l => (l === id ? 1 : 0)) }, v.line / 2), l = outlines(m).sort((a, b) => b.length - a.length)[0]; return l ? [tidy(l, Math.max(1.1, v.line * 0.35))] : []; });
}
/** The hollow places of a view as one mask, with the thin lines between touching ones closed. */
export function hollowMask(v: View, list: Hollow[]): Mask {
  const m: Mask = { w: v.w, h: v.h, on: new Uint8Array(v.w * v.h) }; for (const { loop, box } of list) for (let y = Math.max(0, Math.floor(box[1])); y < Math.min(v.h, box[3]); y++) for (let x = Math.max(0, Math.floor(box[0])); x < Math.min(v.w, box[2]); x++) { let c = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) if ((loop[i][1] > y + 0.5) !== (loop[j][1] > y + 0.5) && x + 0.5 < (loop[j][0] - loop[i][0]) * (y + 0.5 - loop[i][1]) / (loop[j][1] - loop[i][1]) + loop[i][0]) c = !c; if (c) m.on[y * v.w + x] = 1; }
  return thin(grow(m, 1.6), 0.6);
}

/** Small separate strokes inside the part. */
function dashes(ink: Mask, v: View): Dash[] {
  const { w } = ink, a = areas(ink, 1), size = Math.max(v.box[2] - v.box[0], v.box[3] - v.box[1]), sum = a.size.map(() => [0, 0, 0, 0, 0, 0]), bend = a.size.map(() => [Infinity, Infinity, 0, 0, 0, 0, 0, 0]);
  a.label.forEach((l, i) => { if (!l) return; const s = sum[l], x = i % w + 0.5, y = (i - i % w) / w + 0.5; s[0]++; s[1] += x; s[2] += y; s[3] += x * x; s[4] += y * y; s[5] += x * y; });
  a.label.forEach((l, i) => { if (!l) return; const s = bend[l], x = i % w, y = (i - x) / w; if (x < s[0]) s[0] = x; if (y < s[1]) s[1] = y; if (x + 1 > s[2]) s[2] = x + 1; if (y + 1 > s[3]) s[3] = y + 1; });
  // A dash bent round a corner is two: how much of it lies along each side of its box.
  const near = v.line * 1.25 + 0.5; a.label.forEach((l, i) => { if (!l) return; const s = bend[l], x = i % w + 0.5, y = (i - i % w) / w + 0.5, L = x - s[0] < near, R = s[2] - x < near, T = y - s[1] < near, B = s[3] - y < near; if (L || T) s[4]++; if (R || T) s[5]++; if (L || B) s[6]++; if (R || B) s[7]++; });
  const bent = (id: number, n: number): Dash[] => { const s = bend[id], W = s[2] - s[0], H = s[3] - s[1], k = [4, 5, 6, 7].findIndex(q => s[q] > n * 0.97); if (k < 0 || Math.max(W, H) > size * 0.16 || Math.min(W, H) < v.line * 1.5 || n > (W + H) * v.line * 1.3) return []; const x = k % 2 ? s[2] - v.line / 2 : s[0] + v.line / 2, y = k < 2 ? s[1] + v.line / 2 : s[3] - v.line / 2; return v.body.on[Math.floor(y) * w + Math.floor(x)] ? [{ id, c: [(s[0] + s[2]) / 2, y], u: [1, 0], long: W, wide: v.line }, { id, c: [x, (s[1] + s[3]) / 2], u: [0, 1], long: H, wide: v.line }] : []; };
  return sum.flatMap((s, id): Dash[] => { if (!id || s[0] < 2) return []; const x = s[1] / s[0], y = s[2] / s[0], xx = s[3] / s[0] - x * x, yy = s[4] / s[0] - y * y, xy = s[5] / s[0] - x * y, m = Math.hypot((xx - yy) / 2, xy), t = Math.atan2(2 * xy, xx - yy) / 2, long = Math.sqrt(12 * ((xx + yy) / 2 + m) + 1 / 12), wide = Math.sqrt(12 * Math.max(0, (xx + yy) / 2 - m) + 1 / 12);
    if (wide > v.line * 1.5 + 1) { const two = bent(id, s[0]); if (two.length) return two; }
    return wide <= v.line * 2 + 1 && long < size * 0.16 && v.body.on[Math.floor(y) * w + Math.floor(x)] ? [{ id, c: [x, y], u: [Math.cos(t), Math.sin(t)], long, wide }] : []; });
}
/** Circles made of dashes that all lie along them and go nearly all the way round. */
function rings(all: Dash[], line: number, used: Set<number>): Hidden['rings'] {
  const out: Hidden['rings'] = []; let seed = 7; const pick = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }, D = all.filter(d => d.long > d.wide * 1.3); if (D.length > 1200) return out;
  for (;;) {
    const free = D.filter(d => !used.has(d.id)); if (free.length < 8) return out; let best: Dash[] = [], ring = { c: [0, 0] as P, r: 0 };
    const on = (c: P, r: number) => free.filter(d => { const x = d.c[0] - c[0], y = d.c[1] - c[1], l = Math.hypot(x, y); return Math.abs(l - r) < line * 0.8 + 0.6 + d.long * d.long / (8 * r) && Math.abs(x * d.u[0] + y * d.u[1]) / l < 0.35; });
    for (let k = 0; k < 900; k++) { const p = free[pick(free.length)], near = free.filter(q => q !== p && Math.hypot(q.c[0] - p.c[0], q.c[1] - p.c[1]) < p.long * 9); if (near.length < 2) continue; const q = near[pick(near.length)], t = near[pick(near.length)], c = through(p.c, q.c, t.c); if (!c || c.r < line * 3 || c.r > 2000) continue; const hit = on(c.c, c.r); if (hit.length > best.length) { best = hit; ring = c; } }
    if (best.length < 8) return out;
    for (let k = 0; k < 3; k++) { ring = fit(best.map(d => d.c)); best = on(ring.c, ring.r); if (best.length < 8) return out; }
    const turn = best.map(d => Math.atan2(d.c[1] - ring.c[1], d.c[0] - ring.c[0])).sort((a, b) => a - b), gap = Math.max(...turn.map((t, i) => (i + 1 < turn.length ? turn[i + 1] : turn[0] + 2 * Math.PI) - t)); if (gap > 1.1) return out;
    // The middle of a short straight-looking dash sits a little inside the circle it is part of.
    ring.r += best.reduce((s, d) => s + d.long * d.long / (24 * ring.r), 0) / best.length; best.forEach(d => used.add(d.id)); out.push(ring);
  }
}
function through(a: P, b: P, c: P) { const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-6) return null; const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2, m: P = [(A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d]; return { c: m, r: Math.hypot(a[0] - m[0], a[1] - m[1]) }; }
function fit(l: P[]) { const mx = l.reduce((s, p) => s + p[0], 0) / l.length, my = l.reduce((s, p) => s + p[1], 0) / l.length; let uu = 0, vv = 0, uv = 0, a = 0, b = 0; for (const p of l) { const u = p[0] - mx, v = p[1] - my, q = u * u + v * v; uu += u * u; vv += v * v; uv += u * v; a += u * q / 2; b += v * q / 2; } const d = uu * vv - uv * uv || 1e-9, x = (a * vv - b * uv) / d, y = (b * uu - a * uv) / d; return { c: [x + mx, y + my] as P, r: Math.sqrt(x * x + y * y + (uu + vv) / l.length) }; }

/** Dashes in a row, all about as long as each other. A centre line, long then short, is left alone. */
function lines(ink: Mask, all: Dash[], v: View, flat: boolean): Seg[] {
  const { w, h, on } = ink, line = v.line, A = flat ? 0 : 1, B = 1 - A, row = all.filter(d => d.long < d.wide * 1.6 || Math.abs(d.u[B]) < 0.15).sort((p, q) => p.c[B] - q.c[B]), left = new Set(row), out: Seg[] = [];
  // A dash that another line crosses is lost in it: ink in the gap means the row goes on.
  const crossed = (a: number, b: number, o: number) => { let c = 0; for (let s = Math.ceil(a) + 1; s < b - 1; s++) if (on[flat ? Math.floor(o) * w + s : s * w + Math.floor(o)]) c++; return c > line * 0.6; };
  for (const first of row) { if (!left.has(first) || first.long < first.wide * 1.6) continue; const near = [...left].filter(d => Math.abs(d.c[B] - first.c[B]) <= Math.max(1.2, line * 0.7)).sort((p, q) => p.c[A] - q.c[A]);
    let run: Dash[] = []; const runs: Dash[][] = []; for (const d of near) { const last = run[run.length - 1]; const g0 = last ? last.c[A] + last.long / 2 : 0, g1 = d.c[A] - d.long / 2, most = last ? Math.max(last.long, d.long) : 0; if (last && g1 - g0 > most * 1.6 + line && !(g1 - g0 < most * 3.2 + line && crossed(g0, g1, d.c[B]))) { runs.push(run); run = []; } run.push(d); } runs.push(run);
    const mine = runs.find(r => r.includes(first))!; mine.forEach(d => left.delete(d));
    // One lone dot belongs to a centre line crossing here; a centre line of its own has a dot in every gap.
    const dots = mine.slice(1, -1).filter(d => d.long < first.long * 0.55); if (dots.length === 1 && mine.length > 3) mine.splice(mine.indexOf(dots[0]), 1); if (mine.length < 3) continue; const long = mine.map(d => d.long).sort((p, q) => p - q), mid = long[long.length >> 1], inner = mine.slice(1, -1).map(d => d.long); if (Math.min(...inner) < mid * 0.5 || Math.max(...long) > mid * 1.9) continue;
    const at = mine.reduce((s, d) => s + d.c[B] * d.long, 0) / mine.reduce((s, d) => s + d.long, 0); let from = mine[0].c[A] - mine[0].long / 2, to = mine[mine.length - 1].c[A] + mine[mine.length - 1].long / 2; const gaps = mine.slice(1).map((d, i) => d.c[A] - d.long / 2 - mine[i].c[A] - mine[i].long / 2), step = Math.max(...gaps, line * 2) * 1.3 + mid * 0.6;
    // Carry each end on to the line it was drawn to.
    const inked = (s: number) => { const p = Math.floor(s), o = Math.floor(at); for (const k of [-1, 0, 1]) { const x = flat ? p : o + k, y = flat ? o + k : p; if (x >= 0 && y >= 0 && x < w && y < h && on[y * w + x]) return true; } return false; };
    // The last dash often touches that line, so follow the ink to its far side.
    const end = (s: number, d: number) => { let n = 0; while (n < mid * 1.6 + line && inked(s + d * (n + 1))) n++; return n > line * 1.5 && n < mid * 1.6 + line ? s + d * (n + 0.5 - line / 2) : s + d * (line / 2 - 0.5); };
    let shutA = false, shutB = false; for (let s = from - 1.5; s > from - step; s--) if (inked(s)) { from = end(s, -1); shutA = true; break; } for (let s = to + 1.5; s < to + step; s++) if (inked(s)) { to = end(s, 1); shutB = true; break; }
    out.push({ at, from, to, shutA, shutB }); }
  return out.sort((p, q) => p.at - q.at);
}
/** Two sides of one hollow run over the same stretch. */
function pairs(l: Seg[], line: number): Array<[Seg, Seg]> {
  const out: Array<[Seg, Seg]> = [], left = [...l]; while (left.length) { const a = left.shift()!, tol = Math.max(line * 2.5, (a.to - a.from) * 0.05), k = left.findIndex(b => Math.abs(b.from - a.from) < tol && Math.abs(b.to - a.to) < tol && b.at - a.at > line * 2.5); if (k >= 0) out.push([a, left.splice(k, 1)[0]]); } return out;
}
/** Shapes a view outlines that could be the mouth of a hollow: its shut-in areas and its dashed circles. */
export function mouths(v: View, hid: Hidden): Array<{ loop: P[]; round?: { c: P; r: number }; room?: number }> {
  return [...v.rooms.filter(r => v.rooms.length < 60 || r.round).map(r => { const one = { w: v.w, h: v.h, on: Uint8Array.from(v.label, l => (l === r.id ? 1 : 0)) }, longest = (m: Mask) => outlines(m).sort((a, b) => b.length - a.length)[0], l = longest(grow(one, v.line / 2)), c = roundOf(longest(one)); if (c) c.r += v.line / 2; return { loop: l ? tidy(l, Math.max(1.1, v.line * 0.35)) : [], room: r.id, ...(c ? { round: c } : {}) }; }).filter(m => m.loop.length > 2), ...hid.rings.map(r => ({ loop: Array.from({ length: 48 }, (_, i): P => [r.c[0] + r.r * Math.cos(i / 24 * Math.PI), r.c[1] + r.r * Math.sin(i / 24 * Math.PI)]), round: r }))];
}
