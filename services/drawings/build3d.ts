// The work behind "Build it in 3D": cut a box out of a sheet as clean ink, read walls or a part's views from it, and
// turn those into things Build already understands. Runs in buildWorker.ts; kept apart from it so it can be tested.
import { windowInk, type Sheet } from './tiff';
import { mask, type Mask, type P } from './ground';
import { wallSizes, type FoundWall } from './findWalls';
import { arcOf, findAllWalls, lengthOf } from './allWalls';
import { readHeights, type Heights } from './heights';
import { flatPart, mismatch, readView, roundPart, viewLoops, viewsPart, type View } from './views';
import { findHidden, hollowMask } from './hollows';
import { placeHollows, type Seen } from './place';
import type { CadEntity2D, CadModel, CadUnit, Vec3 } from '../cad/model';
import { MM_PER_UNIT } from '../cad/model';
import { pxToModel, type Underlay } from '../cad/underlay';

export type Box = [number, number, number, number];
/** Ink of a box on the sheet. The box may be turned a little about its middle, for sheets scanned crooked. `per` is sheet pixels to one mask pixel. */
export interface Cut { ink: Mask; per: number; at: (x: number, y: number) => P }
export function cutBox(s: Sheet, box: Box, per: number, turn = 0): Cut {
  const [x0, y0, x1, y1] = box, w = Math.max(1, Math.floor((x1 - x0) / per)), h = Math.max(1, Math.floor((y1 - y0) / per)), t = turn * Math.PI / 180, c = Math.cos(t), n = Math.sin(t), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const at = (x: number, y: number): P => { const u = x0 + x * per - cx, v = y0 + y * per - cy; return [cx + c * u - n * v, cy + n * u + c * v]; }, ink = mask(w, h);
  if (Math.abs(turn) < 0.02) { const a = windowInk(s, x0, y0, w * per, h * per, w, h); for (let i = 0; i < a.length; i++) ink.on[i] = a[i] >= 110 ? 1 : 0; return { ink, per, at }; }
  const k = Math.max(1, Math.min(4, Math.round(per))); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let sum = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const [a, b] = at(x + (i + 0.5) / k, y + (j + 0.5) / k), p = Math.floor(a), q = Math.floor(b); if (p >= 0 && q >= 0 && p < s.w && q < s.h) sum += s.bits[q * s.stride + (p >> 3)] >> (7 - (p & 7)) & 1; } ink.on[y * w + x] = sum * 2.3 >= k * k ? 1 : 0; } return { ink, per, at };
}
/** Photos and prints: lines are whatever stands out from the paper around them, light on dark or dark on light. */
export function inkOf(rgba: Uint8ClampedArray, w: number, h: number): Sheet {
  const g = new Uint8Array(w * h); let mean = 0; for (let i = 0; i < g.length; i++) { const a = rgba[i * 4 + 3] / 255; g[i] = (rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11) * a + 255 * (1 - a); mean += g[i]; } mean /= g.length;
  // Local average from a running sum, so a shadow across a photo does not turn into ink.
  const W = w + 1, sum = new Float64Array(W * (h + 1)), r = Math.max(12, Math.round(Math.max(w, h) / 60)); for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row; } }
  const local = (x: number, y: number) => { const a = Math.max(0, x - r), b = Math.min(w, x + r + 1), c = Math.max(0, y - r), d = Math.min(h, y + r + 1); return (sum[d * W + b] - sum[c * W + b] - sum[d * W + a] + sum[c * W + a]) / ((b - a) * (d - c)); };
  let dark = 0, light = 0; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const d = g[y * w + x] - local(x, y); if (d < -40) dark++; else if (d > 40) light++; } const neg = light > dark * 1.3 && mean < 150;
  const stride = (w + 7) >> 3, bits = new Uint8Array(stride * h), far = neg ? 200 : 70; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = g[y * w + x], d = neg ? v - local(x, y) : local(x, y) - v; if (d > 22 || (neg ? v > far : v < far)) bits[y * stride + (x >> 3)] |= 128 >> (x & 7); }
  return { w, h, stride, bits } as Sheet;
}

/** A sheet turned by about a quarter is still read level; only the leftover tilt matters. */
export const tilt = (turn: number) => turn - Math.round(turn / 90) * 90;
/** Walls in a box, in the sheet's own pixels. */
export function wallsIn(s: Sheet, box: Box, mmPerPx: number, turn = 0): FoundWall[] {
  // About 20 mm to a step reads a thin partition and keeps a large plan quick.
  const per = Math.max(1, 20 / mmPerPx, Math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 6e6)), c = cutBox(s, box, per, tilt(turn));
  return findAllWalls(c.ink, wallSizes(mmPerPx * per)).map(w => ({ a: c.at(...w.a), b: c.at(...w.b), ...(w.via ? { via: c.at(...w.via) } : {}), thick: w.thick * per, openings: w.openings.map(o => ({ ...o, at: o.at * per, width: o.width * per })) }));
}
/** Heights off an elevation or a section, in millimetres, and where each was read on the sheet. */
export function heightsIn(s: Sheet, box: Box, mmPerPx: number, turn = 0): Heights | null {
  const per = Math.max(1, 12 / mmPerPx, Math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 5e6)), c = cutBox(s, box, per, tilt(turn)), h = readHeights(c.ink, mmPerPx * per); return h && { ...h, marks: h.marks.map(m => ({ ...m, y: c.at(c.ink.w / 2, m.y)[1] })) };
}
/** A curved wall as short straight ones, with a flat stretch for each door and window. */
export function straighten(w: FoundWall, perPx: number): FoundWall[] {
  const k = arcOf(w); if (!k) return [w]; const L = lengthOf(w), R = k.r * perPx, g = Math.sign(k.sweep), p = (s: number): P => (s <= 0 ? w.a : s >= L ? w.b : [k.c[0] + k.r * Math.cos(k.from + g * s / k.r), k.c[1] + k.r * Math.sin(k.from + g * s / k.r)]), most = Math.min(k.r * Math.PI / 15, k.r * 2 * Math.acos(Math.max(0, 1 - 12 / R))), out: FoundWall[] = [], edge = 40 / perPx; let cur = 0;
  const run = (to: number) => { const n = Math.max(1, Math.ceil((to - cur) / most)), from = cur; if (to - from > 0.5) for (let i = 0; i < n; i++) out.push({ a: p(from + (to - from) * i / n), b: p(from + (to - from) * (i + 1) / n), thick: w.thick, openings: [] }); };
  for (const o of [...w.openings].sort((a, b) => a.at - b.at)) { const s0 = Math.max(cur, o.at - o.width / 2 - edge), s1 = Math.min(L, o.at + o.width / 2 + edge); if (s1 - s0 < o.width * 0.8) continue; run(s0); const a = p(s0), b = p(s1), l = Math.hypot(b[0] - a[0], b[1] - a[1]); out.push({ a, b, thick: w.thick, openings: [{ ...o, at: l / 2, width: Math.min(o.width, l * 0.96) }] }); cur = s1; } run(L); return out;
}
/** Found walls as the drawing's own walls. Thickness is rounded to what people build: 1/2 inch or 10 mm. */
export function asWalls(list: FoundWall[], u: Underlay, units: CadUnit, height: number, layer: string, newId: () => string, up: { /** mm above the floor */ sill?: number; head?: number; door?: number } = {}): CadEntity2D[] {
  const upm = 1 / MM_PER_UNIT[units], step = units === 'in' || units === 'ft' ? 12.7 : 10, v = (p: P): Vec3 => { const q = pxToModel(u, p[0], p[1]); return [q[0], q[1], 0]; };
  return list.flatMap(w => straighten(w, u.perPx / upm)).map(w => ({ type: 'wall', layer, a: v(w.a), b: v(w.b), thickness: Math.max(step, Math.round(w.thick * u.perPx / upm / step) * step) * upm, height, unitsPerMm: upm,
    openings: w.openings.map(o => ({ id: newId(), kind: o.kind, at: (o.at - o.width / 2) * u.perPx, width: o.width * u.perPx, ...(o.kind === 'opening' ? {} : { item: o.kind === 'window' ? 'window-fixed' : o.width * u.perPx / upm > 1300 ? 'door-double' : 'door-single' }), ...(o.kind === 'window' ? { ...(up.sill ? { sill: up.sill * upm } : {}), ...(up.head ? { head: up.head * upm } : {}) } : up.door ? { head: up.door * upm } : {}) })) }));
}

type WallLine = Extract<CadEntity2D, { type: 'wall' }>;
/** How far to slide new walls so they sit on the floor below: the shift most of the parallel walls agree on. Null when they have nothing in common. */
export function lineUp(add: CadEntity2D[], below: CadEntity2D[]): [number, number] | null {
  const lines = (l: CadEntity2D[], i: 0 | 1) => l.filter((e): e is WallLine => e.type === 'wall' && Math.abs(e.a[i] - e.b[i]) < Math.abs(e.a[1 - i] - e.b[1 - i]) * 0.02).map(e => ({ at: (e.a[i] + e.b[i]) / 2, long: Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1]), thick: e.thickness }));
  const best = (i: 0 | 1) => { const a = lines(add, i), b = lines(below, i), pairs = a.flatMap(p => b.map(q => ({ by: q.at - p.at, w: Math.min(p.long, q.long) * Math.min(p.long / q.long, q.long / p.long), tol: Math.min(p.thick, q.thick) * 0.5 }))); let top = 0, by = 0; for (const p of pairs) { const near = pairs.filter(q => Math.abs(q.by - p.by) <= p.tol), w = near.reduce((s, q) => s + q.w, 0); if (w > top) { top = w; by = near.reduce((s, q) => s + q.by * q.w, 0) / w; } } return top ? by : null; };
  const x = best(0), y = best(1); return x === null || y === null ? null : [x, y];
}
export const slideWalls = (l: CadEntity2D[], [x, y]: [number, number]) => l.map(e => (e.type === 'wall' ? { ...e, a: [e.a[0] + x, e.a[1] + y, e.a[2]] as Vec3, b: [e.b[0] + x, e.b[1] + y, e.b[2]] as Vec3 } : e));

export type Way = 'flat' | 'round' | 'views';
export type ViewName = 'front' | 'top' | 'side';
export interface PartAsk { way: Way; holes: Partial<Record<ViewName, number[]>>; /** mm: the front view's real width. */ width: number; /** mm, for a flat part. */ thick: number; flip?: boolean; name: string; /** Hidden hollows the person left out, by view. */ skip?: Partial<Record<ViewName, number[]>> }
/** One view, ready to tap: at most about 900 steps across. */
export function viewIn(s: Sheet, box: Box): Seen | null { const per = Math.max(1, Math.max(box[2] - box[0], box[3] - box[1]) / 900), cut = cutBox(s, box, per), view = readView(cut.ink); return view && { view, cut, hidden: findHidden(cut.ink, view) }; }
const wide = (v: View) => v.box[2] - v.box[0], tall = (v: View) => v.box[3] - v.box[1];
export function partFrom(views: Partial<Record<ViewName, Seen>>, ask: PartAsk): { model: CadModel; notes: string[] } {
  const f = views.front; if (!f) throw new Error('Draw a box round the front view first.'); if (!(ask.width > 0)) throw new Error('Type how wide the part really is.');
  const mm = ask.width / (wide(f.view) * f.cut.per), loops = (v: { view: View; cut: Cut }, name: ViewName, sx = 1, sy = 1) => viewLoops(v.view, holes[name] ?? [], mm * v.cut.per).map(l => l.map(([x, y]): P => [x * sx, y * sy])), notes: string[] = []; let holes = ask.holes; const many = (n: number) => `${n} hidden hollow${n === 1 ? '' : 's'}`;
  if (ask.way === 'flat') { if (!(ask.thick > 0)) throw new Error('Type how thick the part is.'); return { model: flatPart(loops(f, 'front'), ask.thick, ask.name), notes }; }
  if (ask.way === 'round') {
    // Only what goes round with the part can be turned: hollows on its middle line, and everything a section shows open.
    const mid = (f.view.box[0] + f.view.box[2]) / 2, list = f.hidden.hollows.filter(h => !ask.skip?.front?.includes(h.id)), on = list.filter(h => h.kind === 'section' || Math.abs((h.box[0] + h.box[2]) / 2 - mid) < Math.max(f.view.line * 2, (f.view.box[2] - f.view.box[0]) * 0.02)); if (on.length) notes.push(`${many(on.length)} cut from ${f.hidden.section ? 'the section' : 'the dashed lines'}.`); if (on.length < list.length) notes.push(`${many(list.length - on.length)} off the middle line left out.`);
    return { model: roundPart(viewLoops(f.view, holes.front ?? [], mm * f.cut.per, on.length ? hollowMask(f.view, on) : undefined), ask.name), notes };
  }
  const t = views.top, e = views.side; if (!t && !e) throw new Error('Add a top or a side view as well.');
  const X = wide(f.view) * f.cut.per * mm, Z = tall(f.view) * f.cut.per * mm, tx = t ? wide(t.view) * t.cut.per * mm : X, ty = t ? tall(t.view) * t.cut.per * mm : 0, sy = e ? wide(e.view) * e.cut.per * mm : 0, sz = e ? tall(e.view) * e.cut.per * mm : Z, Y = t && e ? (ty + sy) / 2 : t ? ty : sy;
  // Views on one sheet share a scale. When they do not agree, say so: the box may be round the wrong thing.
  const said = (a: number, b: number, what: string) => { if (mismatch(a, b) > 0.04) notes.push(`${what} differ by ${Math.round(mismatch(a, b) * 100)}%. The front view was trusted.`); }; if (t) said(tx, X, 'The widths of the front and top views'); if (e) said(sz, Z, 'The heights of the front and side views'); if (t && e) said(ty, sy, 'The depths of the top and side views');
  const hid = placeHollows(views, ask, [X, Y, Z]); holes = hid.holes; if (hid.placed) notes.push(`${many(hid.placed)} cut.${hid.guessed ? ` ${hid.guessed === 1 ? 'One is' : `${hid.guessed} are`} taken to be round.` : ''}`); if (hid.lost) notes.push(`${many(hid.lost)} not cut: no other view shows the shape.`);
  const side = e && loops(e, 'side', Y / sy, Z / sz).map(l => (ask.flip ? l.map(([a, b]): P => [Y - a, b]).reverse() : l));
  return { model: viewsPart({ front: loops(f, 'front'), top: t && loops(t, 'top', X / tx, Y / ty), side, size: [X, Y, Z] }, ask.name, 110, hid.bites), notes };
}
