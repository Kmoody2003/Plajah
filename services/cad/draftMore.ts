// Drafting tools added to the first set: arrays, chamfer, ellipse, leader and stretch.
import type { CadEntity2D, CadModel, Vec3 } from './model';
import { rotateAbout, transformEntity } from './transform';
import { addEntities, filletEntities, translateEntity, withEntities, type P } from './draft';

const v = (p: P): Vec3 => [p[0], p[1], 0];
const copyOf = (e: CadEntity2D): CadEntity2D => ({ ...e, uid: undefined, ...(e.type === 'wall' ? { openings: e.openings.map(o => ({ ...o, id: `${o.id}-${Math.random().toString(36).slice(2, 7)}` })) } : {}) } as CadEntity2D);
export const MAX_COPIES = 2000;

/** Rows and columns of the selection. The original is one of them. */
export function arrayRect(m: CadModel, idx: number[], cols: number, rows: number, dx: number, dy: number): CadModel {
  cols = Math.max(1, Math.round(cols)); rows = Math.max(1, Math.round(rows)); if (cols * rows > MAX_COPIES) throw new Error(`That is ${cols * rows} copies. The most is ${MAX_COPIES}.`);
  const out: CadEntity2D[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (r || c) for (const i of idx) out.push(translateEntity(copyOf(m.entities[i]), c * dx, r * dy));
  return addEntities(m, out);
}
/** `count` items around a centre, spread over `sweep` degrees. A full circle does not repeat the first one. */
export function arrayPolar(m: CadModel, idx: number[], center: P, count: number, sweep = 360): CadModel {
  count = Math.round(count); if (count < 2) return m; if (count > MAX_COPIES) throw new Error(`The most is ${MAX_COPIES} copies.`);
  const step = Math.abs(sweep) >= 360 ? sweep / count : sweep / (count - 1), out: CadEntity2D[] = [];
  for (let k = 1; k < count; k++) { const M = rotateAbout(center, step * k); for (const i of idx) out.push(transformEntity(copyOf(m.entities[i]), M)); }
  return addEntities(m, out);
}

/** Cut the corner between two lines, d back from where they meet. */
export function chamferEntities(m: CadModel, i1: number, p1: P, i2: number, p2: P, d: number): CadModel | null {
  if (m.entities[i1]?.type !== 'line' || m.entities[i2]?.type !== 'line') return null;
  const corner = filletEntities(m, i1, p1, i2, p2, 0); if (!corner || d <= 0) return corner;
  const a = corner.entities[i1] as Extract<CadEntity2D, { type: 'line' }>, b = corner.entities[i2] as typeof a;
  // The end the two lines now share is the corner; pull each back along itself.
  const near = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1]), at = [a.a, a.b].sort((x, y) => Math.min(near(x, b.a), near(x, b.b)) - Math.min(near(y, b.a), near(y, b.b)))[0];
  const back = (l: typeof a): [CadEntity2D, Vec3] | null => { const start = near(l.a, at) < near(l.b, at), far = start ? l.b : l.a, L = near(far, at); if (L <= d) return null; const c: Vec3 = [at[0] + (far[0] - at[0]) * d / L, at[1] + (far[1] - at[1]) * d / L, 0]; return [start ? { ...l, a: c } : { ...l, b: c }, c]; };
  const x = back(a), y = back(b); if (!x || !y) return null;
  return withEntities(corner, [...corner.entities.map((e, i) => (i === i1 ? x[0] : i === i2 ? y[0] : e)), { type: 'line', layer: a.layer, a: x[1], b: y[1] }]);
}

/** Centre, the end of one axis, and a point that gives the other axis its length. */
export function ellipseFrom(c: P, axis: P, side: P, layer: string): CadEntity2D | null {
  const mx = axis[0] - c[0], my = axis[1] - c[1], L = Math.hypot(mx, my); if (L < 1e-9) return null;
  const other = Math.abs((side[0] - c[0]) * -my / L + (side[1] - c[1]) * mx / L); if (other < 1e-9) return null;
  // DXF wants the longer axis first and a ratio of 1 or less.
  return other <= L ? { type: 'ellipse', layer, c: v(c), major: [mx, my, 0], ratio: other / L, start: 0, end: Math.PI * 2 } : { type: 'ellipse', layer, c: v(c), major: [-my / L * other, mx / L * other, 0], ratio: L / other, start: 0, end: Math.PI * 2 };
}

/** An arrow, a line to the note, and the note. */
export function leaderFrom(tip: P, elbow: P, text: string, layer: string, h: number): CadEntity2D[] {
  const a = Math.atan2(elbow[1] - tip[1], elbow[0] - tip[0]), s = h * 0.9, w = 0.18, side = elbow[0] >= tip[0] ? 1 : -1, end: P = [elbow[0] + side * h, elbow[1]];
  const wing = (k: number): P => [tip[0] + s * Math.cos(a + k), tip[1] + s * Math.sin(a + k)];
  return [
    { type: 'hatch', layer, loops: [[v(tip), v(wing(w)), v(wing(-w))]], pattern: 'SOLID', solid: true },
    { type: 'polyline', layer, points: [v(tip), v(elbow), v(end)], closed: false },
    { type: 'text', layer, at: [end[0] + side * h * 0.4, end[1] - h * 0.35, 0], height: h, rotation: 0, text, align: side > 0 ? 'left' : 'right' },
  ];
}

/** Move only the corners inside the box from p to q; whatever crosses its edge stretches. */
export function stretchEntities(m: CadModel, p: P, q: P, dx: number, dy: number): { model: CadModel; moved: number } {
  const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
  const inside = (a: Vec3) => a[0] >= x0 && a[0] <= x1 && a[1] >= y0 && a[1] <= y1, go = (a: Vec3): Vec3 => (inside(a) ? [a[0] + dx, a[1] + dy, a[2]] : a); let moved = 0;
  const entities = m.entities.map(e => {
    let next: CadEntity2D = e;
    switch (e.type) {
      case 'line': case 'wall': {
        next = { ...e, a: go(e.a), b: go(e.b) };
        // Doors keep their distance from the end that did not move.
        if (e.type === 'wall' && inside(e.a) && !inside(e.b) && e.openings.length) { const L = (s: { a: Vec3; b: Vec3 }) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), grew = L(next as typeof e) - L(e); next = { ...(next as typeof e), openings: e.openings.map(o => ({ ...o, at: Math.max(0, o.at + grew) })) }; }
        break;
      }
      case 'polyline': case 'spline': case 'face': next = { ...e, points: e.points.map(go) } as CadEntity2D; break;
      case 'hatch': next = { ...e, loops: e.loops.map(l => l.map(go)) }; break;
      case 'dimension': next = { ...e, a: go(e.a), b: go(e.b), at: go(e.at) }; break;
      case 'circle': case 'arc': case 'ellipse': next = { ...e, c: go(e.c) }; break;
      case 'text': case 'point': case 'insert': case 'room': next = { ...e, at: go(e.at) } as CadEntity2D; break;
    }
    if (JSON.stringify(next) !== JSON.stringify(e)) { moved++; return next; } return e;
  });
  return { model: moved ? withEntities(m, entities) : m, moved };
}
