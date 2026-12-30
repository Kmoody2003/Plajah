// Reads a printed circuit diagram: finds the symbols, follows the wires between them, and says which pins are joined.
// Everything runs on the device. Wires must be drawn level and upright, as in almost every printed diagram.
import { areas, distance, type Mask, type P } from '../../drawings/ground';
import { compByKind } from '../components';
import { shapes, type Shape } from './shapes';

export interface ScanPin { name: string; at: P; out: P; /** Which wire it is on, or -1. */ net: number }
export interface ScanPart { id: number; kind: string; rot: number; flip: boolean; c: P; unit: number; /** 0 to 1. */ sure: number; box: [number, number, number, number]; pins: ScanPin[]; ref?: string; value?: string }
export interface ScanWire { a: P; b: P; net: number }
export interface Scan { w: number; h: number; unit: number; parts: ScanPart[]; wires: ScanWire[]; /** Something wires run to that was not recognised. */ unknown: Array<{ id: number; box: [number, number, number, number]; ends: Array<{ at: P; net: number }> }>; turn: number; /** The picture as it was read: straightened, in black and white. */ ink: Mask }
const CHIPS = ['ne555', 'reg7805', 'usb5v', 'opamp'], RINGS = ['dcsupply', 'signal', 'mains', 'npn', 'pnp', 'nmos', 'njfet', 'triode', 'pentode'];
/** A plainer part with something added: an LED is a diode with arrows. When both fit, it is the fuller one. */
const MORE = ['led', 'potentiometer', 'fuse', 'coincell'];
interface Hit { s: Shape; x: number; y: number; u: number; f: number; key: number }

/** How thick the pen is. */
export function penOf(ink: Mask): number {
  // At each point of ink, the shorter of the level and upright runs through it. The usual one is the pen.
  const { w, h, on } = ink, a = new Uint16Array(w * h), n = new Uint32Array(400); for (let y = 0; y < h; y++) for (let x = 0; x < w;) { if (!on[y * w + x]) { x++; continue; } let e = x; while (e < w && on[y * w + e]) e++; for (let k = x; k < e; k++) a[y * w + k] = e - x; x = e; }
  for (let x = 0; x < w; x++) for (let y = 0; y < h;) { if (!on[y * w + x]) { y++; continue; } let e = y; while (e < h && on[e * w + x]) e++; for (let k = y; k < e; k++) n[Math.min(399, e - y, a[k * w + x])]++; y = e; }
  let all = 0; for (const v of n) all += v; let s = 0; for (let i = 1; i < 400; i++) { s += n[i]; if (s >= all / 2) return i - 1 + (all / 2 - (s - n[i])) / n[i] + 0.5; } return 2;
}
/** How crooked the diagram is, in degrees: level wires pile up on the same rows only when it is straight. */
export function tiltOf(ink: Mask): number {
  const { w, h, on } = ink, pts: number[] = []; for (let i = 0; i < on.length; i++) if (on[i]) pts.push(i); const every = Math.max(1, Math.floor(pts.length / 60000)); let best = 0, most = 0;
  const score = (deg: number) => { const k = Math.tan(deg * Math.PI / 180), rows = new Float64Array(h + 200), cols = new Float64Array(w + 200); for (let i = 0; i < pts.length; i += every) { const x = pts[i] % w, y = (pts[i] - x) / w, r = Math.round(y - (x - w / 2) * k) + 100, c = Math.round(x + (y - h / 2) * k) + 100; if (r >= 0 && r < rows.length) rows[r]++; if (c >= 0 && c < cols.length) cols[c]++; } let s = 0; for (const v of rows) s += v * v; for (const v of cols) s += v * v; return s; };
  for (let d = -4; d <= 4; d += 0.25) { const s = score(d); if (s > most * (d === 0 ? 0.999 : 1)) { most = s; best = d; } } for (let d = best - 0.2; d <= best + 0.21; d += 0.05) { const s = score(d); if (s > most) { most = s; best = d; } } return Math.abs(best) < 0.12 ? 0 : best;
}
function straight(ink: Mask, deg: number): Mask { const { w, h, on } = ink, c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), o: Mask = { w, h, on: new Uint8Array(w * h) }; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x - w / 2, v = y - h / 2, i = Math.round(u * c - v * s + w / 2), j = Math.round(u * s + v * c + h / 2); if (i >= 0 && j >= 0 && i < w && j < h) o.on[y * w + x] = on[j * w + i]; } return o; }

export function readCircuit(raw: Mask): Scan {
  const turn = tiltOf(raw), ink = turn ? straight(raw, turn) : raw, { w, h, on } = ink, pen = penOf(ink), far = distance(ink, 1);
  const kept = findParts(ink, far, pen), unit = kept.length ? kept.reduce((s, k) => s + k.u * k.s.length ** 2, 0) / kept.reduce((s, k) => s + k.s.length ** 2, 0) : pen * 12; // big symbols tell the size best
  // Take the bodies out, and what is left is wire and lettering.
  const rest: Mask = { w, h, on: on.slice() }; for (const k of kept) rub(rest, k, pen);
  const loose = areas(rest, 1), touch = new Uint8Array(loose.size.length); for (let i = w * 2 + 2; i < on.length - w * 2 - 2; i++) if (loose.label[i] && !touch[loose.label[i]]) for (const k of [2, -2, w * 2, -w * 2]) if (on[i + k] && !rest.on[i + k]) touch[loose.label[i]] = 1;
  const text = loose.size.map((n, i) => { if (!i || touch[i]) return false; const b = loose.box[i], bw = b[2] - b[0] + 1, bh = b[3] - b[1] + 1, big = Math.max(bw, bh); return n / big > pen * 1.7 + 0.5 ? big < unit * 1.3 || (Math.min(bw, bh) < unit * 0.95 && big < unit * 4 && n / big > pen * 2.2) : false; }); loose.label.forEach((l, i) => { if (text[l]) rest.on[i] = 0; });
  const seg = [...wiresOf(rest, pen, unit, true), ...wiresOf(rest, pen, unit, false)];
  // Which wires touch.
  const up = seg.map((_, i) => i), find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]))), join = (a: number, b: number) => { up[find(a)] = find(b); }, tol = Math.max(unit * 0.3, pen * 2);
  seg.forEach((a, i) => seg.forEach((b, j) => {
    if (j <= i) return; if (a.flat === b.flat) { if (Math.abs(a.at - b.at) < pen * 1.5 && Math.max(a.from, b.from) - Math.min(a.to, b.to) < tol) join(i, j); return; }
    const f = a.flat ? a : b, v = a.flat ? b : a, x = v.at, y = f.at; if (x < f.from - tol || x > f.to + tol || y < v.from - tol || y > v.to + tol) return;
    const through = x > f.from + tol && x < f.to - tol && y > v.from + tol && y < v.to - tol; if (!through || dotted(ink, x, y, pen)) join(i, j); }));
  // A wire that hops over another carries on at the other side.
  seg.forEach((a, i) => seg.forEach((b, j) => { if (i === j || a.flat !== b.flat || Math.abs(a.at - b.at) > pen * 1.5) return; const gap = b.from - a.to; if (gap < tol || gap > unit * 1.6) return; const mid = (a.to + b.from) / 2; if (seg.some(v => v.flat !== a.flat && Math.abs(v.at - mid) < unit * 0.25 && v.from < a.at - unit * 0.6 && v.to > a.at + unit * 0.6) && !kept.some(k => Math.abs(k.x - (a.flat ? mid : a.at)) < unit && Math.abs(k.y - (a.flat ? a.at : mid)) < unit)) join(i, j); }));
  // A wire drawn behind a symbol comes out at the other side of it.
  for (const k of kept) { const b = frame(k), m = unit * 0.35, tips = k.s.pins.map(p => [k.x + p.at[0] * k.u, k.y + p.at[1] * k.u]), ends = seg.flatMap((s, i) => { const o = s.flat ? 0 : 1; if (s.at < b[1 - o] - 1 || s.at > b[3 - o] + 1) return []; return [...(Math.abs(s.to - b[o]) < m ? [{ i, s, side: 0, e: s.to }] : []), ...(Math.abs(s.from - b[o + 2]) < m ? [{ i, s, side: 1, e: s.from }] : [])].map(q => ({ ...q, pin: tips.some(t => Math.hypot(t[o] - q.e, t[1 - o] - s.at) < unit * 0.4) })); });
    for (const p of ends) for (const q of ends) if (p.side === 0 && q.side === 1 && p.s.flat === q.s.flat && !(p.pin && q.pin) && Math.abs(p.s.at - q.s.at) < pen) { let n = 0; for (let a = Math.floor(p.e); a <= q.e; a++) { const o = Math.floor((p.s.at + q.s.at) / 2); if (p.s.flat ? on[o * w + a] : on[a * w + o]) n++; } if (n > (q.e - p.e) * 0.95) join(p.i, q.i); } }
  const parts = kept.map((k, id): ScanPart => ({ id: id + 1, kind: k.s.kind, rot: k.s.rot, flip: k.s.flip, c: [k.x, k.y], unit: k.u, sure: k.f, box: [k.x + k.s.box[0] * k.u, k.y + k.s.box[1] * k.u, k.x + k.s.box[2] * k.u, k.y + k.s.box[3] * k.u], pins: k.s.pins.map(p => ({ name: p.name, at: [k.x + p.at[0] * k.u, k.y + p.at[1] * k.u], out: p.out, net: -1 })) }));
  const reach = (p: P, s: Seg) => (s.flat ? Math.hypot(Math.max(s.from - p[0], 0, p[0] - s.to), p[1] - s.at) : Math.hypot(p[0] - s.at, Math.max(s.from - p[1], 0, p[1] - s.to)));
  for (const [n, p] of parts.entries()) for (const [m, pin] of p.pins.entries()) { const tip = kept[n].s.pins[m].tip, l = seg.map((s, i) => ({ i, d: Math.min(tip ? reach([kept[n].x + tip[0] * kept[n].u, kept[n].y + tip[1] * kept[n].u], s) : Infinity, reach(pin.at, s), reach([pin.at[0] + pin.out[0] * unit * 0.3, pin.at[1] + pin.out[1] * unit * 0.3], s) + unit * 0.08) })).sort((a, b) => a.d - b.d); if (l[0] && l[0].d < unit * 0.55) { pin.net = l[0].i; for (const q of l) if (q.d < unit * 0.22) join(q.i, l[0].i); } }
  // Two parts drawn touching, with no wire between them, are joined.
  let extra = seg.length; const own = (n: number) => (n >= seg.length ? n : find(n)); const pins = parts.flatMap(p => p.pins.map(q => ({ p, q }))); for (const a of pins) for (const b of pins) if (a.p.id < b.p.id && Math.hypot(a.q.at[0] - b.q.at[0], a.q.at[1] - b.q.at[1]) < unit * 0.5) { if (a.q.net < 0 && b.q.net < 0) a.q.net = b.q.net = extra++; else if (a.q.net < 0) a.q.net = b.q.net; else if (b.q.net < 0) b.q.net = a.q.net; else if (a.q.net < seg.length && b.q.net < seg.length) join(a.q.net, b.q.net); }
  const names = new Map<number, number>(), net = (n: number) => { if (n < 0) return -1; const r = own(n); if (!names.has(r)) names.set(r, names.size + 1); return names.get(r)!; }; for (const { q } of pins) q.net = net(q.net);
  const blobs = unread(rest, seg, unit, pen, net), used = new Set([...pins.map(p => p.q.net), ...blobs.flatMap(b => b.ends.map(e => e.net))]);
  return { w, h, unit, turn, ink, parts, wires: seg.map((s, i) => ({ a: (s.flat ? [s.from, s.at] : [s.at, s.from]) as P, b: (s.flat ? [s.to, s.at] : [s.at, s.to]) as P, net: names.get(own(i)) ?? -1 })).filter(s => used.has(s.net) && s.net > 0), unknown: blobs };
}

// ---------------------------------------------------------------- symbols
function findParts(ink: Mask, far: Float32Array, pen: number): Hit[] {
  const { w, h } = ink, all = shapes(), hits: Hit[] = [], miss = (x: number, y: number) => { const i = Math.round(x - 0.5), j = Math.round(y - 0.5); return i < 0 || j < 0 || i >= w || j >= h ? 99 : far[j * w + i]; };
  // A few points of each symbol, spread out, throw out nearly every place at once.
  const quick = all.map(s => { const lead = s.pins.filter(p => !p.spare).map((p): P => [p.at[0] + p.out[0] * 0.3, p.at[1] + p.out[1] * 0.3]), n = Math.min(12, s.dots.length), body = Array.from({ length: n }, (_, i) => s.dots[Math.floor((i * 7 % n + 0.5) / n * s.dots.length)]); return [...body.slice(0, 3), ...lead, ...body.slice(3)]; });
  all.forEach((s, k) => {
    // A big symbol has to be tried at closer sizes: a small error in size is a large one at its edge.
    const wide = Math.max(...s.box.map(Math.abs)), grow = 1 + Math.min(0.16, 0.16 / wide);
    for (let u = Math.max(9, pen * 6); u <= Math.min(pen * 34, Math.min(w, h) / 3); u *= grow) {
      const step = Math.max(1, u * 0.13), t = Math.max(u * 0.14, 1.5);
      const q = quick[k], spot = (p: P) => Math.round(p[1] * u) * w + Math.round(p[0] * u), Q = Int32Array.from(q, spot), D = Int32Array.from(s.dots, spot), xs = [...q.map(p => p[0]), s.box[0], s.box[2]], ys = [...q.map(p => p[1]), s.box[1], s.box[3]], found: Hit[] = [], nQ = Q.length, nD = D.length;
      const x0 = 1 - Math.min(...xs) * u, x1 = w - 1 - Math.max(...xs) * u, y0 = 1 - Math.min(...ys) * u, y1 = h - 1 - Math.max(...ys) * u;
      for (let y = y0; y < y1; y += step) { const row = Math.floor(y) * w; next: for (let x = x0; x < x1; x += step) { const at = row + Math.floor(x); let bad = 0; for (let i = 0; i < nQ; i++) if (far[at + Q[i]] > t && ++bad > 1) continue next; let sum = 0; for (let i = 0; i < nD; i++) { const v = far[at + D[i]]; sum += v > t ? 1 : v / t; } const f = 1 - sum / nD; if (f > 0.5) found.push({ s, x, y, u, f, key: 0 }); } }
      found.sort((a, b) => b.f - a.f); const top: Hit[] = []; for (const f of found) if (!top.some(o => Math.hypot(o.x - f.x, o.y - f.y) < u * 0.5)) { top.push(f); if (top.length > 80) break; } hits.push(...top); }
  });
  const blob = areas(ink, 1), size = blob.box.map(b => Math.max(b[2] - b[0], b[3] - b[1]) + 1), whose = { label: blob.label, size };
  const good = hits.map(q => settle(q, miss, pen)).filter((q): q is Hit => !!q && judge(ink, q, pen, whose)); if (!good.length) return [];
  // One diagram is drawn at one size: the size that explains the most ink wins.
  const pick = (l: Hit[]) => { const out: Hit[] = []; for (const g of [...l].sort((a, b) => b.key - a.key)) if (!out.some(o => clash(o, g))) out.push(g); return out; }; let best: Hit[] = [], most = 0;
  for (const c of [...new Set(good.map(g => Math.round(Math.log(g.u) * 12)))]) { const m = Math.exp(c / 12), l = pick(good.filter(g => g.u > m * 0.72 && g.u < m * 1.38)), v = l.reduce((s, g) => s + g.s.length * g.u * g.f ** 3, 0); if (v > most) { most = v; best = l; } }
  return best;
}
const frame = (g: Hit) => [g.x + g.s.box[0] * g.u, g.y + g.s.box[1] * g.u, g.x + g.s.box[2] * g.u, g.y + g.s.box[3] * g.u];
function clash(a: Hit, b: Hit) { const p = frame(a), q = frame(b), ow = Math.min(p[2], q[2]) - Math.max(p[0], q[0]), oh = Math.min(p[3], q[3]) - Math.max(p[1], q[1]); return ow > 0 && oh > 0 && ow * oh > 0.08 * Math.min((p[2] - p[0]) * (p[3] - p[1]), (q[2] - q[0]) * (q[3] - q[1])); }
/** Nudge a rough match until it sits right on the ink. */
function settle(q: Hit, miss: (x: number, y: number) => number, pen: number): Hit | null {
  const cost = (x: number, y: number, u: number) => { let c = 0; for (const d of q.s.dots) c += Math.min(u * 0.3, miss(x + d[0] * u, y + d[1] * u)); return c / q.s.dots.length / u; }; let { x, y, u } = q, c = cost(x, y, u);
  for (let m = u * 0.1; m > 0.3; m *= 0.6) for (let again = true, n = 0; again && n < 8; n++) { again = false; for (const [a, b, k] of [[m, 0, 0], [-m, 0, 0], [0, m, 0], [0, -m, 0], [0, 0, m * 0.4], [0, 0, -m * 0.4]]) { const v = cost(x + a, y + b, u + k); if (v < c - 1e-6) { c = v; x += a; y += b; u += k; again = true; } } }
  return c < 0.05 + 0.4 / u ? { ...q, x, y, u } : null;
}
/** Is every stroke really there, are the leads there, and is there nothing drawn that the symbol does not explain? */
function judge(ink: Mask, g: Hit, pen: number, whose: { label: Int32Array; size: number[] }): boolean {
  const { w, h, on } = ink, { s, x, y, u } = g, t = Math.max(u * 0.06, 0.8), hit = (px: number, py: number) => { const r = Math.ceil(t); for (let j = Math.floor(py - r); j <= py + r; j++) for (let i = Math.floor(px - r); i <= px + r; i++) if (i >= 0 && j >= 0 && i < w && j < h && on[j * w + i] && Math.hypot(i + 0.5 - px, j + 0.5 - py) <= t + 0.3) return true; return false; };
  let have = 0; for (const l of s.strokes) { let n = 0; for (const d of l) if (hit(x + d[0] * u, y + d[1] * u)) n++; if (n < l.length * 0.74) return false; have += n; }
  for (const b of s.blank) if (hit(x + b[0] * u, y + b[1] * u)) return false;
  for (const p of s.pins) if (!p.spare) { let n = 0; for (const k of [0.12, 0.2, 0.28]) if (hit(x + (p.at[0] + p.out[0] * k) * u, y + (p.at[1] + p.out[1] * k) * u)) n++; if (n < 2) return false;
    // A lead runs on into a wire. A stroke of a letter does not.
    let long = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const q = (Math.floor(y + (p.at[1] + p.out[1] * 0.2) * u) + j) * w + Math.floor(x + (p.at[0] + p.out[0] * 0.2) * u) + i; long = Math.max(long, whose.size[whose.label[q]] ?? 0); } if (long < u * 1.25) return false; }
  // Letters inside a chip belong to it.
  const chip = CHIPS.includes(s.kind) ? 1.5 : RINGS.includes(s.kind) ? 1.2 : 0, near = cover(ink, g, pen); let ours = 0, all = 0; const b = frame(g), m = u * 0.1; for (let j = Math.max(0, Math.floor(b[1] - m)); j < Math.min(h, b[3] + m); j++) for (let i = Math.max(0, Math.floor(b[0] - m)); i < Math.min(w, b[2] + m); i++) if (on[j * w + i]) { if (whose.size[whose.label[j * w + i]] < u * chip && !near(i + 0.5, j + 0.5)) continue; all++; if (near(i + 0.5, j + 0.5)) ours++; }
  const back = ours / Math.max(1, all); g.f = (have / s.dots.length + back) / 2; g.key = s.length ** 0.6 * g.f ** 5 * (MORE.includes(s.kind) ? 1.15 : 1);
  // The less there is to a symbol, the surer it has to be.
  return back > (s.kind === 'dcsupply' ? 0.7 : 0.82) && g.f > (s.kind === 'dcsupply' ? 0.82 : s.length < 1.3 ? 0.98 : s.length < 3.2 ? 0.94 : 0.89);
}
/** Says whether a point is on the symbol, its leads, or in a part of it that is filled in. */
function cover(ink: Mask, { s, x, y, u }: Hit, pen: number) {
  const r = (Math.max(u * 0.06, 0.8) + pen * 0.5 + 0.4) / u, segs: Array<[P, P]> = []; for (const l of s.strokes) for (let i = 1; i < l.length; i++) segs.push([l[i - 1], l[i]]); const leads = s.pins.map((p): [P, P] => [p.at, [p.at[0] + p.out[0] * 0.8, p.at[1] + p.out[1] * 0.8]]);
  const inside = (l: P[], a: number, b: number) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > b) !== (l[j][1] > b) && a < (l[j][0] - l[i][0]) * (b - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; return c; };
  const solid = s.strokes.filter((l, i) => { if (!s.closed[i]) return false; if (s.filled[i]) return true; if (l.length > 60) return false; const cx = l.reduce((q, p) => q + p[0], 0) / l.length, cy = l.reduce((q, p) => q + p[1], 0) / l.length; let n = 0, on = 0; for (const p of l) for (const k of [0.25, 0.5, 0.7]) { const i0 = Math.floor(x + (cx + (p[0] - cx) * k) * u), j0 = Math.floor(y + (cy + (p[1] - cy) * k) * u); n++; if (ink.on[j0 * ink.w + i0]) on++; } return on > n * 0.8; });
  const off = (a: number, b: number, [p, q]: [P, P]) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((a - p[0]) * dx + (b - p[1]) * dy) / l)) : 0; return Math.hypot(a - p[0] - t * dx, b - p[1] - t * dy); };
  return (px: number, py: number, noLeads = false) => { const a = (px - x) / u, b = (py - y) / u; return segs.some(z => off(a, b, z) <= r) || solid.some(l => inside(l, a, b)) || (!noLeads && leads.some(z => off(a, b, z) <= r)); };
}
/** Take a symbol's body off the sheet, leaving its leads. */
function rub(m: Mask, g: Hit, pen: number) { const near = cover(m, g, pen), b = frame(g), t = pen + g.u * 0.1, chip = g.s.closed.some((c, i) => c && g.s.strokes[i].length > 40), hide: number[] = []; for (let j = Math.max(0, Math.floor(b[1] - t)); j < Math.min(m.h, b[3] + t); j++) for (let i = Math.max(0, Math.floor(b[0] - t)); i < Math.min(m.w, b[2] + t); i++) if (m.on[j * m.w + i] && (near(i + 0.5, j + 0.5, true) || (chip && i > b[0] && i < b[2] && j > b[1] && j < b[3] && g.s.kind !== 'opamp'))) hide.push(j * m.w + i); for (const i of hide) m.on[i] = 0; }

// ---------------------------------------------------------------- wires
interface Seg { flat: boolean; at: number; from: number; to: number }
function wiresOf(m: Mask, pen: number, unit: number, flat: boolean): Seg[] {
  const { w, h, on } = m, least = Math.max(unit * 0.32, pen * 2.6), run: Mask = { w, h, on: new Uint8Array(w * h) }, A = flat ? w : h, B = flat ? h : w, idx = (a: number, b: number) => (flat ? b * w + a : a * w + b);
  for (let b = 0; b < B; b++) { let from = -1, last = -9; for (let a = 0; a <= A; a++) { const v = a < A && on[idx(a, b)]; if (v) { if (from < 0) from = a; last = a; } else if (from >= 0 && a - last > 1) { if (last - from + 1 >= least) for (let k = from; k <= last; k++) run.on[idx(k, b)] = 1; from = -1; } } }
  const c = areas(run, 1), sum = new Float64Array(c.size.length); c.label.forEach((l, i) => { if (l) sum[l] += flat ? (i - i % w) / w + 0.5 : i % w + 0.5; });
  return c.size.flatMap((n, i): Seg[] => { if (!i) return []; const b = c.box[i], from = flat ? b[0] : b[1], to = (flat ? b[2] : b[3]) + 1; return n / (to - from) <= pen * 2.4 + 0.5 ? [{ flat, at: sum[i] / n, from, to }] : []; });
}
/** A blob where two wires cross means they are joined: the four corners of the crossing are filled in. */
function dotted(ink: Mask, x: number, y: number, pen: number): boolean { const k = pen * 0.5 + Math.max(0.5, pen * 0.16); let best = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { let n = 0; for (const a of [-k, k]) for (const b of [-k, k]) if (ink.on[Math.floor(y + j + b) * ink.w + Math.floor(x + i + a)]) n++; if (n > best) best = n; } return best === 4; }
/** Drawn things that wires run into and that were not recognised. */
function unread(rest: Mask, seg: Seg[], unit: number, pen: number, net: (n: number) => number): Scan['unknown'] {
  const m: Mask = { ...rest, on: rest.on.slice() }, r = pen * 1.3 + 0.5; for (const s of seg) for (let a = Math.floor(s.from); a < s.to; a++) for (let b = Math.floor(s.at - r); b <= s.at + r; b++) { const i = s.flat ? b * m.w + a : a * m.w + b; if (i >= 0 && i < m.on.length) m.on[i] = 0; }
  const a = areas(m, 1); let boxes = a.box.slice(1).filter((b, i) => a.size[i + 1] > pen * unit * 0.3).map(b => [b[0], b[1], b[2] + 1, b[3] + 1] as [number, number, number, number]);
  for (let again = true; again;) { again = false; out: for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const p = boxes[i], q = boxes[j]; if (Math.max(p[0], q[0]) - Math.min(p[2], q[2]) < unit * 0.45 && Math.max(p[1], q[1]) - Math.min(p[3], q[3]) < unit * 0.45) { boxes[i] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; boxes.splice(j, 1); again = true; break out; } } }
  boxes = boxes.filter(b => Math.max(b[2] - b[0], b[3] - b[1]) > unit * 0.6 && Math.max(b[2] - b[0], b[3] - b[1]) < unit * 14);
  return boxes.map((box, i) => ({ id: i + 1, box, ends: seg.flatMap((s, k) => ([[s.from, s.at], [s.to, s.at]] as P[]).map((p): P => (s.flat ? p : [p[1], p[0]])).filter(p => p[0] > box[0] - unit * 0.35 && p[0] < box[2] + unit * 0.35 && p[1] > box[1] - unit * 0.35 && p[1] < box[3] + unit * 0.35).map(at => ({ at, net: net(k) }))) })).filter(b => b.ends.length > 0 && b.ends.length < 40);
}

// ---------------------------------------------------------------- putting it right by hand
/** The same place on the sheet as another kind of part: its pins go to the wires that point the same way. */
export function fitPart(id: number, kind: string, box: [number, number, number, number], ends: Array<{ at: P; net: number }>, unit: number): ScanPart | null {
  const def = compByKind(kind); if (!def) return null; const c: P = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]; let best: ScanPart | null = null, cost = Infinity;
  for (const s of shapes().filter(q => q.kind === kind && !q.flip)) { const pool = [...ends]; let sum = 0; const pins = s.pins.map((p): ScanPin => { const l = Math.hypot(...p.at) || 1; let k = -1, d = 1.6; pool.forEach((e, i) => { const x = e.at[0] - c[0], y = e.at[1] - c[1], m = Math.hypot(x, y) || 1, v = Math.hypot(x / m - p.at[0] / l, y / m - p.at[1] / l); if (v < d) { d = v; k = i; } }); sum += d; const e = k >= 0 ? pool.splice(k, 1)[0] : null; return { name: p.name, at: e?.at ?? [c[0] + p.at[0] * unit, c[1] + p.at[1] * unit], out: p.out, net: e?.net ?? -1 }; }); if (sum < cost) { cost = sum; best = { id, kind, rot: s.rot, flip: false, c, unit, sure: 1, box, pins }; } }
  return best;
}

/** Give each name and value read from the sheet to the part it stands beside. */
export function labelParts(parts: ScanPart[], words: Array<{ text: string; x: number; y: number; w: number; h: number }>, unit: number): ScanPart[] {
  const out = parts.map(p => ({ ...p })), taken = new Map<number, { ref?: number; value?: number }>(), want: Record<string, RegExp> = { resistor: /^\d+(\.\d+)?[RkKMΩ]?\d*$/, potentiometer: /^\d+(\.\d+)?[kKM]?\d*$/, capacitor: /^\d*\.?\d+[pnuµμ]?F?$/, electrolytic: /^\d*\.?\d+[pnuµμ]?F?$/, inductor: /^\d*\.?\d+[nuµμm]?H?$/, battery: /^\d+(\.\d+)?V$/, dcsupply: /^\d+(\.\d+)?V$/ };
  for (const w of words) { const text = w.text.trim().replace(/[,;:]+$/, '').replace(/^\./, '0.').replace(/Ω|ohms?$/i, '').replace(/μ/g, 'µ').replace(/^(\d[\d.]*)v$/, '$1V') // The ohm sign is often read as a Q or an O.
    .replace(/^(\d+(?:\.\d+)?[kKMR]?)[QO]$/, '$1'); if (!text) continue; const x = w.x + w.w / 2, y = w.y + w.h / 2;
    const isRef = /^(RV|R|C|L|D|Q|TR|U|IC|V|T|SW|S|BT|B|F|J|LS|LED|VR)\d{1,3}[A-Z]?$|^[RCLV][A-Z]$/i.test(text); let k = -1, d = unit * 3.2; out.forEach((p, i) => { const def = compByKind(p.kind); if (!def || p.kind === 'ground') return; if (isRef ? !goes(text, p.kind, def.prefix) : !want[p.kind]?.test(text)) return; const e = Math.hypot(Math.max(p.box[0] - x, 0, x - p.box[2]), Math.max(p.box[1] - y, 0, y - p.box[3])), was = taken.get(i)?.[isRef ? 'ref' : 'value']; if (e < d && (was === undefined || e < was)) { d = e; k = i; } });
    if (k < 0) continue; taken.set(k, { ...taken.get(k), [isRef ? 'ref' : 'value']: d }); if (isRef) out[k].ref = text.toUpperCase(); else out[k].value = text; }
  return out;
}
const goes = (t: string, kind: string, prefix: string) => { const a = t.replace(/\d+[A-Z]?$/i, '').toUpperCase(); return a === prefix || (a === t.toUpperCase() && a.slice(0, -1) === prefix) || (a === 'VR' && kind === 'potentiometer') || (a === 'R' && kind === 'potentiometer') || (a === 'TR' && prefix === 'Q') || (a === 'IC' && prefix === 'U') || (a === 'S' && prefix === 'SW') || (a === 'B' && prefix === 'BT') || (a === 'LED' && kind === 'led'); };
