// A pitched roof over any outline. The outline shrinks inwards as it rises, every eave at the same pace, until nothing
// is left: where two eaves meet is a hip, a valley or the ridge. A gable end stays put, so it becomes a wall.
import type { Vec3 } from './model';

type P = [number, number];
interface Edge { a: P; b: P; /** Which eave this came from. */ src: number; /** Points other faces touch along it. */ mid: P[] }
export interface PitchedRoof { faces: Vec3[][]; area: number; /** Eaves that end as gables. */ gables: number[]; height: number }

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]], dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1], cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0], len = (a: P) => Math.hypot(a[0], a[1]);

/** Shrinks a counter-clockwise outline. `pace` is 1 for a sloping eave and 0 for a gable end. Null when it cannot be worked out. */
function shrink(outline: P[], pace: number[]): { strips: Array<{ src: number; low: P[]; high: P[]; t0: number; t1: number }>; top: number } | null {
  const n = outline.length, size = Math.max(...outline.map(p => len(sub(p, outline[0])))), tol = size * 1e-6, dir = outline.map((p, i) => { const d = sub(outline[(i + 1) % n], p), l = len(d); return [d[0] / l, d[1] / l] as P; }), nor = dir.map(d => [-d[1], d[0]] as P), strips: Array<{ src: number; low: P[]; high: P[]; t0: number; t1: number }> = [];
  let loops: Edge[][] = [outline.map((p, i) => ({ a: p, b: outline[(i + 1) % n], src: i, mid: [] }))], t = 0;
  /** How a corner between two eaves moves. */
  const speed = (i: number, j: number): P | null => { const p = nor[i], q = nor[j], d = cross(p, q); if (Math.abs(d) < 1e-9) return dot(p, q) > 0 && pace[i] === pace[j] ? [p[0] * pace[i], p[1] * pace[i]] : null; return [(pace[i] * q[1] - pace[j] * p[1]) / d, (pace[j] * p[0] - pace[i] * q[0]) / d]; };
  for (let guard = 0; loops.length; guard++) {
    if (guard > 6 * n + 60) return null;
    const vel = loops.map(l => l.map((e, i) => speed(l[(i - 1 + l.length) % l.length].src, e.src))); if (vel.some(l => l.some(v => !v))) return null;
    // The next thing to happen: an eave shrinks to nothing, or an inside corner reaches another eave.
    let step = Infinity; const when: number[] = [], all = loops.flatMap((l, k) => l.map((e, i) => ({ e, va: vel[k][i]!, vb: vel[k][(i + 1) % l.length]! })));
    for (const { e, va, vb } of all) { const d = dir[e.src], L = dot(sub(e.b, e.a), d), rate = dot(sub(vb, va), d); if (rate < -1e-12) { const s = Math.max(0, -L / rate); when.push(s); step = Math.min(step, s); } }
    loops.forEach((l, k) => l.forEach((e, i) => { const before = l[(i - 1 + l.length) % l.length]; if (cross(dir[before.src], dir[e.src]) > -1e-9) return; const w = vel[k][i]!; for (const o of all) { if (o.e === e || o.e === before) continue; const m = nor[o.e.src], far = dot(sub(e.a, o.e.a), m), close = pace[o.e.src] - dot(m, w); if (far < tol || close <= 1e-12) continue; const s = far / close; if (s >= step + tol) continue; const d = dir[o.e.src], x = dot(e.a, d) + dot(w, d) * s; if (x >= dot(o.e.a, d) + dot(o.va, d) * s - tol && x <= dot(o.e.b, d) + dot(o.vb, d) * s + tol) { when.push(s); step = Math.min(step, s); } } }));
    const first = step; for (const s of when) if (s <= first + tol) step = Math.max(step, s); // things that happen together, give or take rounding
    if (!Number.isFinite(step)) return null;
    // Move everything there, and give corners that land together one shared place.
    const spots: P[] = [], snap = (p: P): P => { const q = spots.find(s => len(sub(s, p)) < tol * 4); if (q) return q; spots.push(p); return p; }, go = (p: P, w: P): P => snap([p[0] + w[0] * step, p[1] + w[1] * step]), moved = loops.flatMap((l, k) => l.map((e, i) => ({ e, a: go(e.a, vel[k][i]!), b: go(e.b, vel[k][(i + 1) % l.length]!) }))), next: Array<Edge | null> = [];
    for (const { e, a, b } of moved) {
      const d = dir[e.src], high = a === b ? [a] : [a, ...spots.filter(p => { if (p === a || p === b) return false; const x = dot(sub(p, a), d); return x > 0 && x < dot(sub(b, a), d) && Math.abs(cross(d, sub(p, a))) < tol * 4; }).sort((p, q) => dot(sub(p, q), d)), b];
      strips.push({ src: e.src, low: [e.a, ...e.mid, e.b], high, t0: t, t1: t + step }); for (let i = 0; i + 1 < high.length; i++) next.push({ a: high[i], b: high[i + 1], src: e.src, mid: [] });
    }
    t += step;
    // Two eaves lying on each other going opposite ways are a finished ridge.
    next.forEach((e, i) => { if (!e) return; const j = next.findIndex((o, k) => k !== i && o && o.a === e.b && o.b === e.a); if (j >= 0) { next[i] = null; next[j] = null; } });
    const left = next.filter((e): e is Edge => !!e), used = new Set<Edge>(); loops = [];
    for (const first of left) { if (used.has(first)) continue; const loop: Edge[] = []; let e: Edge | undefined = first; while (e && !used.has(e)) { used.add(e); loop.push(e); const back = sub(e.a, e.b), at: P = e.b; e = left.filter(o => o.a === at && (!used.has(o) || o === first)).map(o => { const f = sub(o.b, o.a); let turn = Math.atan2(cross(f, back), dot(f, back)); if (turn <= 1e-9) turn += 2 * Math.PI; return { o, turn }; }).sort((p, q) => p.turn - q.turn)[0]?.o; } if (loop[loop.length - 1].b !== loop[0].a) return null;
      // Pieces of one eave that are still in line become one again, remembering where they were touched.
      for (let i = 0; i < loop.length && loop.length > 2;) { const q = loop[(i + 1) % loop.length], p = loop[i]; if (p.src === q.src && p !== q) { p.mid = [...p.mid, p.b, ...q.mid]; p.b = q.b; loop.splice((i + 1) % loop.length, 1); if (i >= loop.length) i = loop.length - 1; } else i++; } if (loop.length < 3) return null; loops.push(loop); }
  }
  return { strips, top: t };
}

/** The roof over an outline that goes counter-clockwise. `pitch` is rise over run. */
export function pitchedRoof(outline: P[], pitch: number, z: number, kind: 'hip' | 'gable'): PitchedRoof | null {
  const n = outline.length; let pace = outline.map(() => 1), done = shrink(outline, pace); if (!done) return null; let gables: number[] = [];
  if (kind === 'gable') {
    // An end is an eave whose slope comes to a point: give it a wall instead, but never two side by side.
    const long = outline.map((p, i) => len(sub(outline[(i + 1) % n], p))), out = (i: number) => cross(sub(outline[i], outline[(i - 1 + n) % n]), sub(outline[(i + 1) % n], outline[i])) > 0, points = (i: number) => { const s = done!.strips.filter(q => q.src === i); return s.length > 0 && s[s.length - 1].high.length === 1 && s.every(q => q.low.length === 2 && q.high.length <= 2) && new Set(s.map(q => q.t0)).size === s.length; };
    for (const i of outline.map((_, k) => k).filter(k => out(k) && out((k + 1) % n) && points(k)).sort((a, b) => long[a] - long[b])) if (!gables.includes((i + 1) % n) && !gables.includes((i - 1 + n) % n)) { const trial = pace.map((v, k) => (k === i ? 0 : v)), r = shrink(outline, trial); if (r) { gables = [...gables, i]; pace = trial; done = r; } }
  }
  const faces: Vec3[][] = [], slope = Math.sqrt(1 + pitch * pitch); let area = 0;
  for (const s of done.strips) {
    const up = (p: P, t: number): Vec3 => [p[0], p[1], z + t * pitch], low = s.low.map(p => up(p, s.t0)), high = s.high.map(p => up(p, s.t1)); if (pace[s.src]) { const d = s.t1 - s.t0; area += (len(sub(s.low[s.low.length - 1], s.low[0])) + len(sub(s.high[s.high.length - 1], s.high[0]))) / 2 * d * slope; }
    if (low.length === 2) { faces.push([...low, ...[...high].reverse()]); continue; }
    // Touched below as well: a fan would leave slivers, so lace the two sides together.
    for (let i = 0, j = 0; i + 1 < low.length || j + 1 < high.length;) { if (j + 1 >= high.length || (i + 1 < low.length && i / (low.length - 1) <= j / (high.length - 1))) { faces.push([low[i], low[i + 1], high[j]]); i++; } else { faces.push([low[i], high[j + 1], high[j]]); j++; } }
  }
  return { faces, area, gables, height: done.top * pitch };
}
