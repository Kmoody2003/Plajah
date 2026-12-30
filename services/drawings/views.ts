// A solid from a drawing of a part. Three ways, chosen by the person: one face with a thickness, one profile turned
// round its axis, or front, top and side views cut together. A drawing seen from three sides does not say everything:
// hollows that none of the views outline cannot be known, and the reader is told so.
import { areas, distance, grow, outlines, roundOf, thin, tidy, type Mask, type P } from './ground';
import type { CadModel } from '../cad/model';
import { emptyModel } from '../cad/model';
import { addMesh, finish } from '../cad/mesh';
import { extrude, lathe, type P2 } from '../mech/geometry';

export interface View { w: number; h: number; /** 1 inside the part. */ body: Mask; /** Shut-in areas that could be holes, by label. */ label: Int32Array; rooms: Array<{ id: number; size: number; round: boolean }>; box: [number, number, number, number]; line: number }

/** Find the part in a view: everything its lines shut in, without dimension lines, arrows or lettering. */
export function readView(ink: Mask): View | null {
  // Pen width: how thick the ink usually is.
  const d = distance(ink, 0), t: number[] = []; for (let i = 0; i < d.length; i++) if (ink.on[i] && d[i] >= (ink.on[i - 1] ? d[i - 1] : 0) && d[i] >= (ink.on[i + 1] ? d[i + 1] : 0)) t.push(d[i]); if (t.length < 20) return null;
  t.sort((a, b) => a - b); const line = Math.max(1, Math.min(12, t[t.length >> 1] * 2 - 1));
  let best: { body: Mask; n: number; box: [number, number, number, number] } | null = null;
  // Shut small gaps in the outline, a little more each time, until the part closes.
  for (const gap of [0, 1.5, 3, 6]) {
    const pad = 10, big: Mask = { w: ink.w + pad * 2, h: ink.h + pad * 2, on: new Uint8Array((ink.w + pad * 2) * (ink.h + pad * 2)) }; for (let y = 0; y < ink.h; y++) big.on.set(ink.on.subarray(y * ink.w, (y + 1) * ink.w), (y + pad) * big.w + pad);
    const shut = grow(big, gap), out = areas(shut, 0), outside = out.label[0], full: Mask = { ...big, on: Uint8Array.from(out.label, l => (l === outside ? 0 : 1)) };
    // Dimension lines are only as wide as the pen; the part is wider.
    const core = thin(full, gap + line * 1.2 + 1), parts = areas(core, 1); let k = 0; parts.size.forEach((n, i) => { if (i && n > (parts.size[k] ?? 0)) k = i; }); if (!k) continue;
    const kept: Mask = { ...full, on: Uint8Array.from(parts.label, l => (l === k ? 1 : 0)) }, back = grow(kept, line * 1.2 + 1), body: Mask = { w: ink.w, h: ink.h, on: new Uint8Array(ink.on.length) }; let n = 0; const box: [number, number, number, number] = [ink.w, ink.h, 0, 0];
    for (let y = 0; y < ink.h; y++) for (let x = 0; x < ink.w; x++) if (back.on[(y + pad) * big.w + x + pad] && full.on[(y + pad) * big.w + x + pad]) { body.on[y * ink.w + x] = 1; n++; if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x >= box[2]) box[2] = x + 1; if (y >= box[3]) box[3] = y + 1; }
    if (!best || n > best.n * 1.6) best = { body, n, box };
  }
  if (!best || best.n < 60) return null;
  // The true edge is the middle of the pen line, not its outside.
  const pad = 2, W = ink.w + pad * 2, room: Mask = { w: W, h: ink.h + pad * 2, on: new Uint8Array(W * (ink.h + pad * 2)) }; for (let y = 0; y < ink.h; y++) room.on.set(best.body.on.subarray(y * ink.w, (y + 1) * ink.w), (y + pad) * W + pad); const slim = thin(room, line / 2), body: Mask = { w: ink.w, h: ink.h, on: new Uint8Array(ink.on.length) }, box: [number, number, number, number] = [ink.w, ink.h, 0, 0];
  for (let y = 0; y < ink.h; y++) for (let x = 0; x < ink.w; x++) if (slim.on[(y + pad) * W + x + pad]) { body.on[y * ink.w + x] = 1; if (x < box[0]) box[0] = x; if (y < box[1]) box[1] = y; if (x >= box[2]) box[2] = x + 1; if (y >= box[3]) box[3] = y + 1; } if (box[2] <= box[0]) return null;
  const white: Mask = { ...ink, on: Uint8Array.from(ink.on, (v, i) => (v || !body.on[i] ? 1 : 0)) }, a = areas(white, 0), least = Math.max(12, line * line * 4);
  return { w: ink.w, h: ink.h, body, label: a.label, box, line, rooms: a.size.map((size, id) => ({ id, size })).filter(r => r.id > 0 && r.size >= least).map(r => { const b = a.box[r.id], one: Mask = { w: b[2] - b[0] + 1, h: b[3] - b[1] + 1, on: new Uint8Array((b[2] - b[0] + 1) * (b[3] - b[1] + 1)) }; for (let y = 0; y < one.h; y++) for (let x = 0; x < one.w; x++) one.on[y * one.w + x] = a.label[(y + b[1]) * ink.w + x + b[0]] === r.id ? 1 : 0; const o = outlines(one).sort((p, q) => q.length - p.length)[0]; return { ...r, round: !!roundOf(o) }; }) };
}

/** The view's outline in its own units: x right, y up, from the lower left of the part. Marked rooms become holes. */
export function viewLoops(v: View, holes: number[], per: number, hollow?: Mask): P[][] {
  const cut = new Set(holes), room: Mask = { w: v.w, h: v.h, on: Uint8Array.from(v.label, l => (cut.has(l) ? 1 : 0)) }, wide = cut.size ? grow(room, v.line / 2) : room, m: Mask = { ...v.body, on: Uint8Array.from(v.body.on, (b, i) => (b && !wide.on[i] && !hollow?.on[i] ? 1 : 0)) };
  const [x0, , , y1] = v.box, area = (l: P[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const loops = outlines(m).map(l => { const c = roundOf(l), sign = area(l); if (c) { const n = Math.max(24, Math.min(96, Math.round(c.r * 2))); return Array.from({ length: n }, (_, i): P => { const t = (sign > 0 ? 1 : -1) * i / n * 2 * Math.PI; return [c.c[0] + c.r * Math.cos(t), c.c[1] + c.r * Math.sin(t)]; }); } return square(tidy(l, Math.max(1.1, v.line * 0.35))); }).filter(l => Math.abs(area(l)) > v.line * v.line * 4);
  return loops.map(l => l.map((p): P => [(p[0] - x0) * per, (y1 - p[1]) * per]).reverse()).map(l => l);
}
/** Lines within two degrees of level or plumb were meant to be. */
function square(l: P[]): P[] { const r = l.map(p => [...p] as P); for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]); if (dx > 6 && dy < dx * 0.035) a[1] = b[1] = (a[1] + b[1]) / 2; else if (dy > 6 && dx < dy * 0.035) a[0] = b[0] = (a[0] + b[0]) / 2; } return r; }

const signed = (l: P[]) => l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const inside = (p: P, l: P[]) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
/** Outer loops with their own holes. */
export function pieces(loops: P[][]): Array<{ outer: P[]; holes: P[][] }> { const o = loops.map(l => ({ l, deep: loops.filter(k => k !== l && inside(l[0], k)).length })); return o.filter(x => x.deep % 2 === 0).map(x => ({ outer: signed(x.l) > 0 ? x.l : [...x.l].reverse(), holes: o.filter(h => h.deep === x.deep + 1 && inside(h.l[0], x.l)).map(h => (signed(h.l) < 0 ? h.l : [...h.l].reverse())) })); }

const model = (name: string, add: (m: CadModel) => void): CadModel => { const m = emptyModel(name, 'stl', 'plajah-sheet'); m.units = 'mm'; m.meta.upAxis = 'Z'; add(m); return finish(m); };
const put = (m: CadModel, name: string, g: { positions: ArrayLike<number>; indices: ArrayLike<number>; normals?: Float32Array }) => { const id = `part_${m.elements.length + 1}`, mesh = addMesh(m, { name, positions: Float32Array.from(g.positions), indices: Uint32Array.from(g.indices), ...(g.normals ? { normals: g.normals } : {}), color: '#b9c0cc', elementId: id }); m.elements.push({ id, cls: 'Part', name, meshIds: [mesh.id], props: {} }); };

/** One face, given a thickness. Exact: the corners of the outline are the corners of the part. */
export const flatPart = (loops: P[][], thick: number, name: string) => model(name, m => pieces(loops).forEach((p, i) => put(m, i ? `${name} ${i + 1}` : name, extrude(p.outer as P2[], p.holes as P2[][], 0, thick))));
/** A turned part: the right half of the view spun about its middle. */
export function roundPart(loops: P[][], name: string): CadModel {
  const all = pieces(loops); if (!all.length) throw new Error('No outline was found in that view.'); const xs = all.flatMap(p => p.outer.map(q => q[0])), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const half = (l: P[]) => { const out: P[] = []; l.forEach((p, i) => { const q = l[(i + 1) % l.length], a = p[0] - mid, b = q[0] - mid; if (a >= 0) out.push([a, p[1]]); if ((a > 0 && b < 0) || (a < 0 && b > 0)) out.push([0, p[1] + (q[1] - p[1]) * a / (a - b)]); }); return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9; }).map((p): P => [p[0] < 1e-9 ? 0 : p[0], p[1]]); };
  const wide = Math.max(...xs) - mid, solid = (l: P[]) => l.length > 2 && Math.abs(signed(l)) > wide * wide * 1e-4, outs = all.map(p => half(p.outer)).filter(solid), voids = all.flatMap(p => p.holes.map(half)).filter(solid); if (!outs.length) throw new Error('That outline is too thin to turn.');
  // Each piece is spun; a shut-in hollow is spun too, and faces inwards.
  return model(name, m => { const pos: number[] = [], idx: number[] = []; for (const [l, out] of [...outs.map(l => [l, true] as const), ...voids.map(l => [l, false] as const)]) { const s = lathe(l as P2[], 96), n = pos.length / 3; for (const x of s.positions) pos.push(x); for (let i = 0; i < s.indices.length; i += 3) idx.push(n + s.indices[i], n + s.indices[i + (out ? 1 : 2)], n + s.indices[i + (out ? 2 : 1)]); } put(m, name, { positions: pos, indices: idx }); });
}

/** Distance to the nearest line of a set of loops, less than 0 inside, and which way is out. */
export function field(loops: P[][], x: number, y: number): [number, number, number] {
  let d = Infinity, gx = 0, gy = 0, c = false;
  for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[j], b = l[i], ex = b[0] - a[0], ey = b[1] - a[1], k = ex * ex + ey * ey, t = k ? Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / k)) : 0, px = x - a[0] - t * ex, py = y - a[1] - t * ey, q = px * px + py * py; if (q < d) { d = q; if (q > 1e-18) { gx = px; gy = py; } else { gx = ey; gy = -ex; } } if ((b[1] > y) !== (a[1] > y) && x < (a[0] - b[0]) * (y - b[1]) / (a[1] - b[1]) + b[0]) c = !c; }
  const r = Math.sqrt(d), s = c ? -1 : 1, g = Math.hypot(gx, gy) || 1; return [s * r, s * gx / g, s * gy / g];
}
/** Something to cut out: where it is, and how far a point is from its skin (less than 0 inside) with the way out. */
export interface Bite { box: number[]; at: (p: number[]) => [number, number[]] }
export interface ThreeViews { /** x right, z up. */ front: P[][]; /** x right, y away from the reader. */ top?: P[][]; /** From the right: y right, z up. */ side?: P[][]; size: [number, number, number] }
/** Cut the views together. The surface is found on a grid and pulled onto the true edges, so flats and corners stay sharp. */
export function viewsPart(v: ThreeViews, name: string, fine = 110, bites: Bite[] = []): CadModel {
  const [X, Y, Z] = v.size, big = Math.max(X, Y, Z), h = big / fine, off = h * 1.37, N = [X, Y, Z].map(s => Math.ceil((s + off * 2) / h) + 1), box = (w: number, t: number): P[][] => [[[0, 0], [w, 0], [w, t], [0, t]]];
  const F = v.front, T = v.top ?? box(X, Y), S = v.side ?? box(Y, Z), at = (i: number) => i * h - off;
  const plane = (l: P[][], n: number, m: number) => { const o = new Float64Array(n * m); for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) o[j * n + i] = field(l, at(i), at(j))[0]; return o; }, f = plane(F, N[0], N[2]), t = plane(T, N[0], N[1]), s = plane(S, N[1], N[2]);
  // Hollows, only worked out near where they are.
  const dug = bites.length ? new Float32Array(N[0] * N[1] * N[2]).fill(-1e9) : null; if (dug) for (const b of bites) { const lo = [0, 1, 2].map(d => Math.max(0, Math.floor((b.box[d] + off) / h) - 2)), hi = [0, 1, 2].map(d => Math.min(N[d] - 1, Math.ceil((b.box[d + 3] + off) / h) + 2)); for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) { const q = (k * N[1] + j) * N[0] + i, x = -b.at([at(i), at(j), at(k)])[0]; if (x > dug[q]) dug[q] = x; } }
  const val = (i: number, j: number, k: number) => Math.max(f[k * N[0] + i], t[j * N[0] + i], s[k * N[1] + j], dug ? dug[(k * N[1] + j) * N[0] + i] : -1e9) || 1e-12;
  const grad = (p: number[]): [number, number[]] => { const a = field(F, p[0], p[2]), b = field(T, p[0], p[1]), c = field(S, p[1], p[2]), m = Math.max(a[0], b[0], c[0]); let deep = m, way: number[] | null = null; for (const q of bites) if ([0, 1, 2].every(d => p[d] > q.box[d] - h * 3 && p[d] < q.box[d + 3] + h * 3)) { const [e, n] = q.at(p); if (-e > deep) { deep = -e; way = n.map(x => -x); } } if (way) return [deep, way]; return m === a[0] ? [m, [a[1], 0, a[2]]] : m === b[0] ? [m, [b[1], b[2], 0]] : [m, [0, c[1], c[2]]]; };
  const pos: number[] = [], idx: number[] = [], cell = new Int32Array((N[0] - 1) * (N[1] - 1) * (N[2] - 1)).fill(-1), ci = (i: number, j: number, k: number) => (k * (N[1] - 1) + j) * (N[0] - 1) + i;
  const found = new Map<number, { p: number[]; n: number[] }>(), EDGE: Array<[number[], number[], number]> = []; for (const a of [0, 1, 2]) for (const u of [0, 1]) for (const w of [0, 1]) { const p = [0, 0, 0], q = [0, 0, 0]; p[(a + 1) % 3] = q[(a + 1) % 3] = u; p[(a + 2) % 3] = q[(a + 2) % 3] = w; q[a] = 1; EDGE.push([p, q, a]); }
  for (let k = 0; k < N[2] - 1; k++) for (let j = 0; j < N[1] - 1; j++) for (let i = 0; i < N[0] - 1; i++) {
    let c = 0; for (let q = 0; q < 8; q++) if (val(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2)) < 0) c++; if (c === 0 || c === 8) continue;
    const hits: Array<{ p: number[]; n: number[] }> = [];
    for (const [a, b, axis] of EDGE) { const id = (((k + a[2]) * N[1] + j + a[1]) * N[0] + i + a[0]) * 3 + axis, had = found.get(id); if (had) { hits.push(had); continue; } const va = val(i + a[0], j + a[1], k + a[2]), vb = val(i + b[0], j + b[1], k + b[2]); if ((va < 0) === (vb < 0)) continue; const A = [at(i + a[0]), at(j + a[1]), at(k + a[2])], B = [at(i + b[0]), at(j + b[1]), at(k + b[2])]; let lo = 0, hi = 1, fl = va, fh = vb, m = 0.5; for (let r = 0; r < 8; r++) { m = Math.min(hi - (hi - lo) * 0.02, Math.max(lo + (hi - lo) * 0.02, lo + (hi - lo) * fl / (fl - fh))); const g = grad(A.map((x, d) => x + (B[d] - x) * m))[0]; if (Math.abs(g) < h * 1e-5) break; if ((g < 0) === (va < 0)) { lo = m; fl = g; } else { hi = m; fh = g; } } const p = A.map((x, d) => x + (B[d] - x) * m), n = grad(p.map((x, d) => x + (B[d] - A[d]) * (va < 0 ? 1e-4 : -1e-4)))[1]; const hit = { p, n }; found.set(id, hit); hits.push(hit); }
    // The point that best lies on every face crossing this cell, held near their middle so nothing flies off.
    const mid = [0, 1, 2].map(d => hits.reduce((x, q) => x + q.p[d], 0) / hits.length), M = [0.02, 0, 0, 0.02, 0, 0.02], r = [0, 0, 0]; for (const { p, n } of hits) { const e = n[0] * (p[0] - mid[0]) + n[1] * (p[1] - mid[1]) + n[2] * (p[2] - mid[2]); M[0] += n[0] * n[0]; M[1] += n[0] * n[1]; M[2] += n[0] * n[2]; M[3] += n[1] * n[1]; M[4] += n[1] * n[2]; M[5] += n[2] * n[2]; for (const d of [0, 1, 2]) r[d] += n[d] * e; }
    const [a, b, c2, d2, e, g] = M, det = a * (d2 * g - e * e) - b * (b * g - e * c2) + c2 * (b * e - d2 * c2), x = [(r[0] * (d2 * g - e * e) - b * (r[1] * g - e * r[2]) + c2 * (r[1] * e - d2 * r[2])) / det, (a * (r[1] * g - e * r[2]) - r[0] * (b * g - e * c2) + c2 * (b * r[2] - r[1] * c2)) / det, (a * (d2 * r[2] - r[1] * e) - b * (b * r[2] - r[1] * c2) + r[0] * (b * e - d2 * c2)) / det];
    const lo = [at(i), at(j), at(k)]; cell[ci(i, j, k)] = pos.length / 3; for (const d of [0, 1, 2]) pos.push(Math.min(lo[d] + h * 0.999, Math.max(lo[d] + h * 0.001, mid[d] + x[d])));
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { const q = flip ? [a, d, c, b] : [a, b, c, d], gap = (m: number, n: number) => Math.hypot(...[0, 1, 2].map(x => pos[m * 3 + x] - pos[n * 3 + x])); if (gap(q[0], q[2]) <= gap(q[1], q[3])) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); else idx.push(q[1], q[2], q[3], q[1], q[3], q[0]); };
  for (let k = 1; k < N[2] - 1; k++) for (let j = 1; j < N[1] - 1; j++) for (let i = 1; i < N[0] - 1; i++) { const o = val(i, j, k) < 0; if (o !== val(i + 1, j, k) < 0) quad(cell[ci(i, j - 1, k - 1)], cell[ci(i, j, k - 1)], cell[ci(i, j, k)], cell[ci(i, j - 1, k)], !o); if (o !== val(i, j + 1, k) < 0) quad(cell[ci(i - 1, j, k - 1)], cell[ci(i - 1, j, k)], cell[ci(i, j, k)], cell[ci(i, j, k - 1)], !o); if (o !== val(i, j, k + 1) < 0) quad(cell[ci(i - 1, j - 1, k)], cell[ci(i, j - 1, k)], cell[ci(i, j, k)], cell[ci(i - 1, j, k)], !o); }
  if (!idx.length) throw new Error('These views do not share any space. Check which box is which.');
  return model(name, m => put(m, name, { positions: pos, indices: idx }));
}
/** How far two views disagree on a size they share, as a share of the larger. */
export const mismatch = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b);
