/**
 * trenchCut.ts — the city streets where the depressed freeway runs under them (trench.json; plan_trench.py). Pure data; region.ts runs it on the city runs
 * before the planning commission's pass, tests/netWorld.ts the same way.
 *
 * Where the freeway was dug into its trench, a street that crossed it at grade now either goes over it on an overpass or stops at the wall:
 *   - a street that crosses the cut (in on one side, out on the other) keeps its line and is carried over, if the bed below is deep enough for the
 *     overpass's girders and a truck under them (CLEAR); where the freeway is still climbing out of the cut it is too shallow, and the street ends at
 *     the wall on both sides instead
 *   - a street that only met the freeway (a T on one side, or a street split at the old junction whose other half doesn't continue across) ends at
 *     the wall, 2 m short of the cut
 *   - a street that ran down the freeway's line inside the cut is gone; a piece left shorter than 12 m is dropped
 * The trench's own carriageways and ramps (c 'freeway' / 'ramp') are left alone.
 */
export interface TrenchLineLike { xz: number[][]; depth: number[]; half: number; c?: string; /** how far the cut in the ground reaches each side (bake_city_edges.py) */ cut?: number[][]; /** the top of the cut each side (+ normal, - normal; normal = (-dz, dx)): a wall's or an embankment's */ es?: number[][] }
export interface CityRunLike { c: string; p: number[][] }
export interface TrenchCutStats { crossings: number; shallowCut: number; endsCut: number; dropped: number }

/** bed this far down (m) leaves room for a 1.4 m girder over 4.9 m of clearance */
export const CLEAR = 6.3;
/** the cut in the ground (build_city_mask.py): where the bed is more than 1 m down, half + 1.2 m either side */
const HOLE_DEPTH = 1.0, HOLE_PAD = 1.2;

interface Seg { ax: number; az: number; bx: number; bz: number; da: number; db: number; r: number; rp: number; rn: number }

function index(lines: TrenchLineLike[]): (x: number, z: number) => { inHole: boolean; depth: number; tx: number; tz: number; side: number } {
  const C = 40, h = new Map<string, Seg[]>();
  for (const l of lines) for (let i = 0; i < l.xz.length - 1; i++) {
    if (Math.min(l.depth[i], l.depth[i + 1]) <= HOLE_DEPTH) continue;
    const e = l.cut ?? l.es, rp = e ? Math.max(e[i][0], e[i + 1][0]) : l.half + HOLE_PAD, rn = e ? Math.max(e[i][1], e[i + 1][1]) : l.half + HOLE_PAD;
    const s: Seg = { ax: l.xz[i][0], az: l.xz[i][1], bx: l.xz[i + 1][0], bz: l.xz[i + 1][1], da: l.depth[i], db: l.depth[i + 1], r: Math.max(rp, rn), rp, rn };
    const x0 = Math.floor((Math.min(s.ax, s.bx) - s.r) / C), x1 = Math.floor((Math.max(s.ax, s.bx) + s.r) / C);
    const z0 = Math.floor((Math.min(s.az, s.bz) - s.r) / C), z1 = Math.floor((Math.max(s.az, s.bz) + s.r) / C);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x + ',' + z; let a = h.get(k); if (!a) h.set(k, (a = [])); a.push(s); }
  }
  return (x, z) => {
    const a = h.get(Math.floor(x / C) + ',' + Math.floor(z / C));
    let best: Seg | null = null, bd = Infinity, bt = 0;
    if (a) for (const s of a) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
      const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
      // which side of the line: + normal (-dz, dx) or - normal; an embankment side reaches further than a wall side
      const r = (x - s.ax) * -dz + (z - s.az) * dx >= 0 ? s.rp : s.rn;
      if (d - r < bd) { bd = d - r; best = s; bt = t; }
    }
    if (!best || bd > 0) return { inHole: false, depth: 0, tx: 0, tz: 0, side: 0 };
    const dx = best.bx - best.ax, dz = best.bz - best.az, L = Math.hypot(dx, dz) || 1;
    return { inHole: true, depth: best.da + (best.db - best.da) * bt, tx: dx / L, tz: dz / L, side: 0 };
  };
}

const plen = (p: number[][]): number => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };

/** the polyline resampled every `step` metres (its own vertices kept) */
function dense(p: number[][], step: number): number[][] {
  const out: number[][] = [[p[0][0], p[0][1]]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

export function trimCityAtTrench(city: CityRunLike[], lines: TrenchLineLike[]): { city: CityRunLike[]; stats: TrenchCutStats } {
  const st: TrenchCutStats = { crossings: 0, shallowCut: 0, endsCut: 0, dropped: 0 };
  const at = index(lines);
  const STEP = 1, BACK = 2;
  // the street ends that lie in the cut, for pairing a street split at the old junction with its other half across the trench
  interface End { run: number; first: boolean; x: number; z: number; ox: number; oz: number }
  const ends: End[] = [];
  const dd = city.map((r) => (r.c === 'freeway' || r.c === 'ramp' || r.p.length < 2 ? null : dense(r.p, STEP)));
  dd.forEach((d, run) => {
    if (!d) return;
    for (const first of [true, false]) {
      const e = first ? d[0] : d[d.length - 1];
      if (!at(e[0], e[1]).inHole) continue;
      let k = first ? 0 : d.length - 1; const dir = first ? 1 : -1;
      while (k >= 0 && k < d.length && at(d[k][0], d[k][1]).inHole) k += dir;
      if (k < 0 || k >= d.length) continue;                                  // all in the cut
      ends.push({ run, first, x: e[0], z: e[1], ox: d[k][0], oz: d[k][1] });
    }
  });
  const sideOf = (x: number, z: number, ox: number, oz: number): number => { const q = at(x, z); return Math.sign((ox - x) * q.tz - (oz - z) * q.tx); };
  /** an end in the cut is half of a crossing when another street's end meets it there from the far side of the freeway */
  const crossesWith = (e: End): boolean => ends.some((f) => f !== e && Math.hypot(f.x - e.x, f.z - e.z) < 4 && sideOf(e.x, e.z, e.ox, e.oz) * sideOf(e.x, e.z, f.ox, f.oz) < 0);
  const out: CityRunLike[] = [];
  dd.forEach((d, run) => {
    const r = city[run];
    if (!d) { out.push(r); return; }
    const hole = d.map((q) => at(q[0], q[1]));
    if (!hole.some((q) => q.inHole)) { out.push(r); return; }
    // keep[i]: this sample stays in the street
    const keep = hole.map((q) => !q.inHole);
    let i = 0;
    while (i < d.length) {
      if (!hole[i].inHole) { i++; continue; }
      let j = i; while (j + 1 < d.length && hole[j + 1].inHole) j++;
      let minD = Infinity; for (let k = i; k <= j; k++) minD = Math.min(minD, hole[k].depth);
      const atStart = i === 0, atEnd = j === d.length - 1;
      let over = false;
      if (!atStart && !atEnd) {
        // through the cut: over it if the two sides are on opposite banks (not a street dipping in and back out the same side) and it is deep enough
        const opp = sideOf(d[i][0], d[i][1], d[i - 1][0], d[i - 1][1]) * sideOf(d[j][0], d[j][1], d[j + 1][0], d[j + 1][1]) < 0;
        over = opp && minD >= CLEAR;
        if (opp && !over) st.shallowCut++;
      } else if (!(atStart && atEnd)) {
        const e = ends.find((q) => q.run === run && q.first === atStart);
        over = !!e && crossesWith(e) && minD >= CLEAR;
        if (!over) st.endsCut++;
      }
      if (over) { st.crossings++; for (let k = i; k <= j; k++) keep[k] = true; }
      else {
        // back from the wall: BACK metres either side of the cut stays open
        for (let k = Math.max(0, i - Math.round(BACK / STEP)); k < i; k++) keep[k] = false;
        for (let k = j + 1; k <= Math.min(d.length - 1, j + Math.round(BACK / STEP)); k++) keep[k] = false;
      }
      i = j + 1;
    }
    if (keep.every(Boolean)) { out.push(r); return; }
    // split into the kept pieces, keeping the street's own vertices where they fall in a piece
    let k = 0;
    while (k < d.length) {
      if (!keep[k]) { k++; continue; }
      let j = k; while (j + 1 < d.length && keep[j + 1]) j++;
      const piece = simplify(d.slice(k, j + 1), r.p);
      if (piece.length >= 2 && plen(piece) >= 12) out.push({ ...r, p: piece }); else st.dropped++;
      k = j + 1;
    }
  });
  return { city: out, stats: st };
}

/** a dense piece back to the original street's vertices (plus its two new ends) */
function simplify(piece: number[][], orig: number[][]): number[][] {
  const out: number[][] = [piece[0]];
  const isV = (q: number[]): boolean => orig.some((v) => Math.abs(v[0] - q[0]) < 1e-6 && Math.abs(v[1] - q[1]) < 1e-6);
  for (let i = 1; i < piece.length - 1; i++) if (isV(piece[i])) out.push(piece[i]);
  out.push(piece[piece.length - 1]);
  return out.map((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]);
}

/**
 * The freeway's spans on structures drawn on their own (the Gateway, the trench) as network links, from one drawn piece's end to the next one's start, and from
 * the freeway's first point (the downtown interchange, where the trench system takes it) to the first piece if that was cut away. A span in the trench
 * (`follow`) runs through the original line's own points, so it follows the trench round its curves instead of cutting the chord across the streets.
 */
export function structureSpans(orig: number[][], pcs: number[][][], follow: (x: number, z: number) => boolean = () => false): number[][][] {
  /** arc position of p along orig (segment index + fraction), for ordering the vertices strictly between two points */
  const arcPos = (p: number[]): number => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < orig.length - 1; i++) {
      const a = orig[i], b = orig[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2));
      const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); if (d < bd) { bd = d; best = i + t; }
    }
    return best;
  };
  const span = (a: number[], b: number[]): number[][] => {
    const sa = arcPos(a), sb = arcPos(b), lo = Math.min(sa, sb), hi = Math.max(sa, sb);
    const mid: number[][] = []; for (let i = Math.ceil(lo + 1e-6); i <= Math.floor(hi - 1e-6); i++) if (follow(orig[i][0], orig[i][1])) mid.push([orig[i][0], orig[i][1]]);
    if (sa > sb) mid.reverse();
    return [a, ...mid, b];
  };
  const out: number[][][] = [];
  if (pcs.length && Math.hypot(pcs[0][0][0] - orig[0][0], pcs[0][0][1] - orig[0][1]) > 2) out.push(span(orig[0], pcs[0][0]));
  for (let q = 1; q < pcs.length; q++) { const a = pcs[q - 1][pcs[q - 1].length - 1], b = pcs[q][0]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 2) out.push(span(a, b)); }
  return out;
}

/**
 * The draped freeway's pieces with the stretches down in the trench taken out (the trench bed is the road there). The line's own points are 200-350 m apart,
 * so each segment is tested every `step` metres and a piece starts or stops where the trench does, not at the nearest of its points.
 */
export function cutAtDeep(pcs: number[][][], deep: (x: number, z: number) => boolean, step = 10): number[][][] {
  const out: number[][][] = [];
  for (const pc of pcs) {
    let run: number[][] = [];
    const flush = (): void => { if (run.length > 1) out.push(run); run = []; };
    for (let i = 0; i < pc.length; i++) {
      const p = pc[i];
      if (i > 0) {
        const a = pc[i - 1], n = Math.max(1, Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / step));
        for (let k = 1; k < n; k++) {
          const q = [a[0] + (p[0] - a[0]) * k / n, a[1] + (p[1] - a[1]) * k / n];
          const d = deep(q[0], q[1]);
          // a piece only takes the in-between points where it starts or stops (its own points carry the shape)
          if (d) { if (run.length) { run.push(q); flush(); } }
          else if (!run.length) run.push(q);
        }
      }
      if (deep(p[0], p[1])) flush(); else run.push([p[0], p[1]]);
    }
    flush();
  }
  return out;
}

/** short links from the freeway's downtown end to the downtown carriageways and ramps it meets (their ends within `r` m) */
export function downtownJoins(start: number[], city: CityRunLike[], r = 40): number[][][] {
  const out: number[][][] = [];
  for (const c of city) {
    if (c.c !== 'freeway' && c.c !== 'ramp') continue;
    for (const e of [c.p[0], c.p[c.p.length - 1]]) if (Math.hypot(e[0] - start[0], e[1] - start[1]) < r) out.push([[start[0], start[1]], [e[0], e[1]]]);
  }
  return out;
}
