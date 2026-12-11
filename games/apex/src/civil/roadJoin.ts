// Two designed roads that end at the same spot but leave it at a sharp angle (the Superior Coast Highway's north end and Glacier Pass's: the circuit
// turned 135 degrees at a point, between two road ends overlapping in a V) are joined by a real bend: each road is cut back, and a tangent curve of a
// switchback's radius is laid between the cuts, half on each road, so both roads end at the curve's middle, on the same point, heading the same way.

export interface JoinRoad { name?: string; xz: number[][]; y: number[]; bank?: number[] }
export interface RoadJoin { a: number; b: number; atA: 'start' | 'end'; atB: 'start' | 'end'; turnDeg: number; radius: number; x: number; z: number }

/** the road as seen from its far end towards the joint (the joint is its last point) */
function toward(r: JoinRoad, at: 'start' | 'end'): { xz: number[][]; y: number[]; bank: number[] } {
  const bank = r.bank ?? r.xz.map(() => 0);
  return at === 'end' ? { xz: r.xz, y: r.y, bank } : { xz: [...r.xz].reverse(), y: [...r.y].reverse(), bank: [...bank].reverse() };
}
/** cut `d` metres off the joint end: the kept points, the cut point, its height and bank, the heading there (unit, towards the joint) */
function cutBack(xz: number[][], y: number[], bank: number[], d: number): { keep: number; p: number[]; y: number; bank: number; u: number[] } | null {
  let acc = 0;
  for (let i = xz.length - 1; i > 0; i--) {
    const a = xz[i - 1], b = xz[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + L >= d) {
      const t = (d - acc) / (L || 1), f = 1 - t;                                     // from a towards b
      const u = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)];
      return { keep: i, p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], y: y[i - 1] + (y[i] - y[i - 1]) * f, bank: bank[i - 1] + (bank[i] - bank[i - 1]) * f, u };
    }
    acc += L;
  }
  return null;
}

/**
 * Join every pair of road ends within `gap` metres whose roads meet at more than `minTurn` degrees (a traveller crossing from one to the other turns
 * that much). `radius`: the bend's radius (the AASHTO switchback minimum is about 15 m); it shrinks only if a road is too short to give the tangent.
 * The roads are changed in place; the joins made are returned.
 */
export function joinRoadEnds(roads: JoinRoad[], o: { gap?: number; minTurn?: number; radius?: number; step?: number } = {}): RoadJoin[] {
  const gap = o.gap ?? 8, minTurn = ((o.minTurn ?? 60) * Math.PI) / 180, R0 = o.radius ?? 16, step = o.step ?? 3;
  const joins: RoadJoin[] = [], used = new Set<string>();
  const end = (r: JoinRoad, at: 'start' | 'end'): number[] => (at === 'end' ? r.xz[r.xz.length - 1] : r.xz[0]);
  for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) for (const atA of ['start', 'end'] as const) for (const atB of ['start', 'end'] as const) {
    if (used.has(a + atA) || used.has(b + atB)) continue;
    const A = roads[a], B = roads[b];
    if (A.xz.length < 4 || B.xz.length < 4) continue;
    const pa = end(A, atA), pb = end(B, atB);
    if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > gap) continue;
    const ta = toward(A, atA), tb = toward(B, atB);
    // headings near the joint (over the last ~12 m): in on A, out on B (B's toward-joint heading reversed)
    const head = (xz: number[][]): number[] => { const q = cutBack(xz, xz.map(() => 0), xz.map(() => 0), 12); const p = xz[xz.length - 1]; if (!q) return [0, 0]; const dx = p[0] - q.p[0], dz = p[1] - q.p[1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
    const u = head(ta.xz), w = head(tb.xz), v = [-w[0], -w[1]];
    const turn = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    if (turn < minTurn) continue;
    const lenOf = (xz: number[][]): number => { let s = 0; for (let i = 1; i < xz.length; i++) s += Math.hypot(xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]); return s; };
    let R = R0, T = R * Math.tan(turn / 2);   // R: the radius aimed for (the fillet's own comes out of the cuts)
    const Tmax = 0.35 * Math.min(lenOf(ta.xz), lenOf(tb.xz));
    if (T > Tmax) { T = Tmax; R = T / Math.tan(turn / 2); }
    const ca = cutBack(ta.xz, ta.y, ta.bank, T), cb = cutBack(tb.xz, tb.y, tb.bank, T);
    if (!ca || !cb) continue;
    // a kept point right beside the cut would make a sliver of a segment (a kink to the car): it goes
    for (const c of [{ c: ca, xz: ta.xz }, { c: cb, xz: tb.xz }]) if (c.c.keep > 1 && Math.hypot(c.xz[c.c.keep - 1][0] - c.c.p[0], c.xz[c.c.keep - 1][1] - c.c.p[1]) < 1.5) c.c.keep--;
    // the bend: a true fillet. The two roads' lines at their cuts (A's heading in, B's heading out) meet at a corner; the circle tangent to both, its
    // tangent points the same distance from the corner, is the bend; from each cut to its tangent point the road runs straight on.
    const vb = [-cb.u[0], -cb.u[1]], u0 = ca.u;
    const den = u0[0] * vb[1] - u0[1] * vb[0];
    if (Math.abs(den) < 1e-6) continue;
    const dx = cb.p[0] - ca.p[0], dz = cb.p[1] - ca.p[1];
    const sA = (dx * vb[1] - dz * vb[0]) / den, sB = (u0[0] * dz - u0[1] * dx) / den;   // corner = ca.p + u0 sA = cb.p - vb sB
    if (sA <= 0 || sB <= 0) continue;
    const th = Math.acos(Math.max(-1, Math.min(1, u0[0] * vb[0] + u0[1] * vb[1]))), Tf = Math.min(sA, sB);
    const C = [ca.p[0] + u0[0] * sA, ca.p[1] + u0[1] * sA], Pa = [C[0] - u0[0] * Tf, C[1] - u0[1] * Tf], Pb = [C[0] + vb[0] * Tf, C[1] + vb[1] * Tf];
    R = Tf / Math.tan(th / 2);
    let nrm = [-u0[1], u0[0]]; if (nrm[0] * vb[0] + nrm[1] * vb[1] < 0) nrm = [-nrm[0], -nrm[1]];
    const arc: number[][] = [];
    const straight = (from: number[], to: number[]): void => { const L = Math.hypot(to[0] - from[0], to[1] - from[1]), m = Math.ceil(L / step); for (let i = 0; i < m; i++) arc.push([from[0] + (to[0] - from[0]) * (i / m), from[1] + (to[1] - from[1]) * (i / m)]); };
    straight(ca.p, Pa);
    const na = Math.max(4, Math.ceil((th * R) / step));
    for (let i = 0; i < na; i++) { const f = (i / na) * th; arc.push([Pa[0] + nrm[0] * R * (1 - Math.cos(f)) + u0[0] * R * Math.sin(f), Pa[1] + nrm[1] * R * (1 - Math.cos(f)) + u0[1] * R * Math.sin(f)]); }
    straight(Pb, cb.p);
    arc.push([cb.p[0], cb.p[1]]);
    if (arc.length % 2 === 0) arc.splice(arc.length - 1, 0, [(arc[arc.length - 2][0] + cb.p[0]) / 2, (arc[arc.length - 2][1] + cb.p[1]) / 2]);   // an odd count: the middle is a sample
    const n = arc.length - 1;
    const ys = arc.map((_, i) => ca.y + (cb.y - ca.y) * (i / n));
    const banks = arc.map((_, i) => { const t = i / n; return t < 0.5 ? ca.bank * (1 - 2 * t) : cb.bank * (2 * t - 1); });   // eased to flat at the apex
    const mid = n / 2;
    // A: its kept points, then the bend to the middle; B: its kept points, then the bend from its end back to the middle
    const newA = { xz: [...ta.xz.slice(0, ca.keep), ...arc.slice(0, mid + 1)], y: [...ta.y.slice(0, ca.keep), ...ys.slice(0, mid + 1)], bank: [...ta.bank.slice(0, ca.keep), ...banks.slice(0, mid + 1)] };
    const newB = { xz: [...tb.xz.slice(0, cb.keep), ...arc.slice(mid).reverse()], y: [...tb.y.slice(0, cb.keep), ...ys.slice(mid).reverse()], bank: [...tb.bank.slice(0, cb.keep), ...banks.slice(mid).reverse()] };
    const put = (r: JoinRoad, at: 'start' | 'end', nr: typeof newA): void => {
      r.xz = at === 'end' ? nr.xz : nr.xz.reverse(); r.y = at === 'end' ? nr.y : nr.y.reverse();
      if (r.bank) r.bank = at === 'end' ? nr.bank : nr.bank.reverse();
    };
    put(A, atA, newA); put(B, atB, newB);
    used.add(a + atA); used.add(b + atB);
    joins.push({ a, b, atA, atB, turnDeg: Math.round((turn * 180) / Math.PI), radius: Math.round(R * 10) / 10, x: Math.round(arc[mid][0]), z: Math.round(arc[mid][1]) });
  }
  return joins;
}
