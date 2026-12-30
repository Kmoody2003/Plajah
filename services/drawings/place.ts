// Puts the hollows of one view into the solid: another view gives the shape they have when looked at end on.
import type { Box, Cut, PartAsk, ViewName } from './build3d';
import { boxOf, mouths, type Hidden, type Hollow } from './hollows';
import type { P } from './ground';
import { field, type Bite, type View } from './views';

/** Which way each view's paper runs: right, then up. */
const AXES: Record<ViewName, [number, number]> = { front: [0, 2], top: [0, 1], side: [1, 2] };
export type Seen = { view: View; cut: Cut; hidden: Hidden };
interface Shape { loop: P[]; box: Box; round?: { c: P; r: number }; room?: number; drawn: boolean }

export function placeHollows(views: Partial<Record<ViewName, Seen>>, ask: PartAsk, size: [number, number, number]): { bites: Bite[]; holes: PartAsk['holes']; placed: number; lost: number; guessed: number } {
  const names = (Object.keys(AXES) as ViewName[]).filter(n => views[n]), holes: PartAsk['holes'] = Object.fromEntries(Object.entries(ask.holes).map(([k, l]) => [k, [...(l ?? [])]]));
  // From a view's pixels to the part's own millimetres.
  const map = (n: ViewName) => { const { view } = views[n]!, [x0, y0, x1, y1] = view.box, [a, b] = AXES[n], kx = size[a] / (x1 - x0), ky = size[b] / (y1 - y0), back = n === 'side' && ask.flip; return { k: (kx + ky) / 2, to: ([x, y]: P): P => [back ? size[a] - (x - x0) * kx : (x - x0) * kx, (y1 - y) * ky] }; };
  const seen = Object.fromEntries(names.map(n => { const { view, hidden } = views[n]!, m = map(n), skip = new Set(ask.skip?.[n] ?? []), hollows = hidden.hollows.filter(h => !skip.has(h.id)).map(h => { const loop = h.loop.map(m.to); return { loop, box: boxOf(loop) }; }), shapes: Shape[] = [...mouths(view, hidden).map(s => { const loop = s.loop.map(m.to); return { loop, box: boxOf(loop), room: s.room, drawn: s.room !== undefined, ...(s.round ? { round: { c: m.to(s.round.c), r: s.round.r * m.k } } : {}) }; }), ...hollows.map(h => ({ ...h, drawn: false }))]; return [n, { hollows, shapes, near: view.line * m.k * 2.5 }]; })) as Record<ViewName, { hollows: Array<{ loop: P[]; box: Box }>; shapes: Shape[]; near: number }>;
  const done: Array<{ box: number[]; bite: Bite }> = []; let lost = 0, guessed = 0;
  for (const n of names) for (const h of seen[n].hollows) {
    const pick = names.filter(o => o !== n).flatMap(o => { const s = AXES[n].findIndex(x => AXES[o].includes(x)), axis = AXES[n][s], j = AXES[o].indexOf(axis), lo = h.box[s], hi = h.box[s + 2], tol = Math.max(seen[n].near + seen[o].near * 0.4, (hi - lo) * 0.04); return seen[o].shapes.map(m => ({ o, m, s, j, off: Math.max(Math.abs(m.box[j] - lo), Math.abs(m.box[j + 2] - hi)) / tol + (m.round ? 0 : m.drawn ? 1 : 2) })).filter(c => c.off - (c.m.round ? 0 : c.m.drawn ? 1 : 2) < 1); }).sort((a, b) => a.off - b.off)[0];
    if (!pick) { lost++; continue; }
    const { o, m, s, j } = pick, S = AXES[n][s], T = AXES[n][1 - s], U = AXES[o][1 - j], tight = seen[n].near; let round = m.round ? { s: m.round.c[j], u: m.round.c[1 - j], r: m.round.r } : null;
    // Two dashed boxes as wide as they are high are a drilled hole seen from two sides.
    if (!round && !m.drawn && Math.abs((m.box[3 - j] - m.box[1 - j]) - (m.box[j + 2] - m.box[j])) < tight) { round = { s: (h.box[s] + h.box[s + 2]) / 2, u: (m.box[1 - j] + m.box[3 - j]) / 2, r: (h.box[s + 2] - h.box[s]) / 2 }; guessed++; }
    // An end that reaches the outside is carried a little past it, so no skin is left over the mouth. An outline drawn solid is open towards the reader.
    const lo = h.box[1 - s], hi = h.box[3 - s], mouth = o === 'top' ? 1 : o === 'front' ? 0 : ask.flip ? 0 : 1, outLo = lo < tight || (m.drawn && mouth === 0), outHi = hi > size[T] - tight || (m.drawn && mouth === 1), prof = h.loop.map((p): P => { const q: P = [p[s], p[1 - s]]; if (outLo && q[1] < lo + tight * 0.4) q[1] = lo - tight; if (outHi && q[1] > hi - tight * 0.4) q[1] = hi + tight; return q; });
    if (round) { const k = round.r * 2 / (h.box[s + 2] - h.box[s]), c = (h.box[s] + h.box[s + 2]) / 2; for (const p of prof) p[0] = (p[0] - c) * k; }
    const box = [0, 0, 0, 0, 0, 0]; box[S] = round ? round.s - round.r : h.box[s]; box[S + 3] = round ? round.s + round.r : h.box[s + 2]; box[T] = outLo ? lo - tight : lo; box[T + 3] = outHi ? hi + tight : hi; box[U] = round ? round.u - round.r : m.box[1 - j]; box[U + 3] = round ? round.u + round.r : m.box[3 - j];
    const vol = (b: number[]) => [0, 1, 2].reduce((x, d) => x * Math.max(0, b[d + 3] - b[d]), 1); if (!vol(box)) { lost++; continue; }
    // A hollow that stops part way is not a hole right through.
    if (!(outLo && outHi && hi - lo > size[T] - tight * 2) && holes[o]) { const gone = new Set(seen[o].shapes.filter(q => q.room !== undefined && q.box[0] > m.box[0] - tight && q.box[1] > m.box[1] - tight && q.box[2] < m.box[2] + tight && q.box[3] < m.box[3] + tight).map(q => q.room)); holes[o] = holes[o]!.filter(r => !gone.has(r)); }
    if (done.some(d => vol([0, 1, 2, 3, 4, 5].map(i => (i < 3 ? Math.max(d.box[i], box[i]) : Math.min(d.box[i], box[i])))) > 0.7 * Math.max(vol(d.box), vol(box)))) continue;
    const mouthLoop = m.loop.map((p): P => [p[j], p[1 - j]]), R = round, bite: Bite = { box, at: p => { const g = [0, 0, 0]; if (R) { const a = p[S] - R.s, b = p[U] - R.u, q = Math.hypot(a, b) || 1e-9, f = field([prof], q, p[T]); g[S] = f[1] * a / q; g[U] = f[1] * b / q; g[T] = f[2]; return [f[0], g]; } const f = field([prof], p[S], p[T]), e = field([mouthLoop], p[S], p[U]); if (f[0] >= e[0]) { g[S] = f[1]; g[T] = f[2]; return [f[0], g]; } g[S] = e[1]; g[U] = e[2]; return [e[0], g]; } };
    done.push({ box, bite });
  }
  return { bites: done.map(d => d.bite), holes, placed: done.length, lost: Math.max(0, lost - 0), guessed };
}
export type { Hollow };
