import { TERMINAL_POSTS } from './guardrail';
export { sameRoad } from './guardrail';
/**
 * roadVerge.ts — the verge a highway department builds where a road stands above the ground beside it: past the pavement's edge a gravel shoulder (GRAVEL m,
 * falling 5 % away from the road), then an earth fill slope at 1 : SLOPE down to where it meets the ground. A car that leaves the road can drive back up it.
 *
 * The terrain mesh has a vertex every 24 m, far too coarse to hold a 2 m shoulder or a fill slope beside an 8 m road, and every road's pavement is a mesh of its
 * own laid on its designed profile. So the verge is planned from the world as built (what a car would stand on, the probes region.ts hands in) and built as a
 * mesh of its own too, a surface the car drives on like the roads.
 *
 * Where the slope would run further than MAX_RUN before it meets the ground (the road on a viaduct, a bridge, a fill over a gully, a bench cut into a steep
 * hillside that falls away) it is a structure, not a verge: that edge gets a guardrail the car can't pass (`rails`), unless it already has one.
 * Pure data: region.ts builds the meshes and the solids; the tests give it a synthetic world.
 */
export interface VergeRoad { id: string; pts: [number, number][]; half: number; cls: string }
export interface VergeProbe {
  /** what a car stands on at x,z given the height it is at: the highest drivable surface no more than a kerb above `hint`, or the ground */
  ground: (x: number, z: number, hint: number) => number;
  /** the bare terrain */
  terrain: (x: number, z: number) => number;
  water?: (x: number, z: number) => boolean;
  /** a guardrail, parapet or wall already holds this edge */
  barrier?: (x: number, z: number) => boolean;
  /** another road's carriageway is here (any height): a verge never covers a road, even one passing under a fill */
  otherRoad?: (x: number, z: number, id: string) => boolean;
}
/** one cross-section: the pavement's edge, the end of the gravel, the toe of the slope */
export interface VergeSection { e: [number, number, number]; g: [number, number, number]; t: [number, number, number] }
export interface VergeRun { road: string; cls: string; side: 1 | -1; secs: VergeSection[] }
/** an edge with too deep a drop for a verge: a guardrail along it, at each point the edge's [x, y, z] and the normal pointing away from the road */
export interface VergeRail { road: string; side: 1 | -1; pts: [number, number, number][]; out: [number, number][] }
export interface VergeStats { stations: number; verged: number; flush: number; railed: number; held: number; meanRun: number; maxDrop: number;
  /** why a station got no verge: no drop at the edge, the ground rising past it, water, another road there */
  why?: Record<string, number> }

/** Roads that carry on from one another end to end, as one road ('k0+s2'): planned apart, each verge stopped square at the join and the outside of the bend
 *  between them was left open down to the bare ground. Only where exactly two ends meet, and the way on bends less than 60 degrees. */
export function joinVergeRoads<T extends VergeRoad>(roads: T[], reach = 3): T[] {
  const out: (T | null)[] = roads.map((r) => ({ ...r }));
  const ends = roads.flatMap((r) => (r.pts.length > 1 ? [r.pts[0], r.pts[r.pts.length - 1]] : []));
  const dir = (p: [number, number][]): [number, number] => { const n = p.length, l = Math.hypot(p[n - 1][0] - p[n - 2][0], p[n - 1][1] - p[n - 2][1]) || 1; return [(p[n - 1][0] - p[n - 2][0]) / l, (p[n - 1][1] - p[n - 2][1]) / l]; };
  for (let i = 0; i < out.length; i++) for (let again = true; again && out[i];) {
    again = false;
    for (let j = 0; j < out.length && !again; j++) {
      const A = out[i]!, B = out[j]; if (!B || i === j || A.pts.length < 2 || B.pts.length < 2 || A.cls === 'circuit' || B.cls === 'circuit') continue;
      for (const fa of [false, true]) for (const fb of [false, true]) {
        if (again) continue;
        const e = A.pts[fa ? 0 : A.pts.length - 1], s = B.pts[fb ? B.pts.length - 1 : 0];                       // (the lines are only turned round once their ends meet: 466 ms in the menu, 2026-12-30)
        if (Math.hypot(e[0] - s[0], e[1] - s[1]) > reach || ends.filter((q) => Math.hypot(q[0] - s[0], q[1] - s[1]) <= reach * 2).length !== 2) continue;
        const a = fa ? A.pts.slice().reverse() : A.pts, b = fb ? B.pts.slice().reverse() : B.pts;
        const da = dir(a), db = dir(b.slice(0, 2)); if (da[0] * db[0] + da[1] * db[1] < 0.5) continue;
        // the two ends overlap a little: one point stands for both
        out[i] = { ...A, id: A.id + '+' + B.id, half: Math.max(A.half, B.half), pts: [...(a.length > 2 ? a.slice(0, -1) : a.slice(0, 1)), ...b] }; out[j] = null; again = true;
      }
    }
  }
  return out.filter((r): r is T => !!r);
}

export const GRAVEL = 1.6, SLOPE = 4, MAX_RUN = 26, STEP_DS = 3;
const DROP = 0.12;      // a fall at the edge bigger than this is the deck standing over the ground

export function planVerges(roads: VergeRoad[], p: VergeProbe, o: { spacing?: number; skip?: (r: VergeRoad) => boolean } = {}): { runs: VergeRun[]; rails: VergeRail[]; stats: VergeStats } {
  const ds = o.spacing ?? STEP_DS;
  const runs: VergeRun[] = [], rails: VergeRail[] = [];
  const st: VergeStats = { stations: 0, verged: 0, flush: 0, railed: 0, held: 0, meanRun: 0, maxDrop: 0 };
  let runSum = 0;
  for (const r of roads) {
    if (o.skip?.(r) || r.pts.length < 2) continue;
    // stations every ds along the line, each with its unit normal (the tangent from the neighbouring stations, so a bend gets the bisector)
    const S: [number, number][] = [];
    let carry = 0;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      let s = carry;
      for (; s < L; s += ds) S.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L]);
      carry = s - L;
    }
    S.push(r.pts[r.pts.length - 1]);
    if (S.length < 3) continue;
    let hint = NaN;
    const cur: Record<number, VergeRun | null> = { 1: null, [-1]: null };
    const railAt: Record<number, VergeRail | null> = { 1: null, [-1]: null };
    for (let k = 0; k < S.length; k++) {
      const [cx, cz] = S[k], a = S[Math.max(0, k - 1)], b = S[Math.min(S.length - 1, k + 1)];
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / tl, tz = (b[1] - a[1]) / tl, nx = -tz, nz = tx;
      const yc = p.ground(cx, cz, Number.isFinite(hint) ? hint : p.terrain(cx, cz) + 12);
      hint = yc;
      for (const side of [1, -1] as const) {
        st.stations++;
        const sec = section(r, p, cx, cz, nx * side, nz * side, yc);
        if (typeof sec === 'string') {
          if (sec === 'held') st.held++; else { st.flush++; (st.why ??= {})[sec] = (st.why[sec] ?? 0) + 1; }
          cur[side] = null; railAt[side] = null; continue;
        }
        if ('rail' in sec) {
          st.railed++; cur[side] = null;
          let R = railAt[side];
          const last = R?.pts[R.pts.length - 1];
          if (!R || !last || Math.hypot(last[0] - sec.rail[0], last[2] - sec.rail[2]) > ds * 1.6) { R = { road: r.id, side, pts: [], out: [] }; rails.push(R); railAt[side] = R; }
          R.pts.push(sec.rail); R.out.push([nx * side, nz * side]);
          continue;
        }
        railAt[side] = null;
        st.verged++; runSum += Math.hypot(sec.t[0] - sec.e[0], sec.t[2] - sec.e[2]); st.maxDrop = Math.max(st.maxDrop, sec.e[1] - sec.t[1]);
        let run = cur[side];
        if (!run) { run = { road: r.id, cls: r.cls, side, secs: [] }; runs.push(run); cur[side] = run; }
        run.secs.push(sec);
      }
    }
  }
  // a rail one station long still holds a car: give it the station's length; and every rail runs on a station past the drop at each end, then turns down
  // into its terminal
  for (const R of rails) {
    const [x0, y0, z0] = R.pts[0], [ox0, oz0] = R.out[0], [x1, y1, z1] = R.pts[R.pts.length - 1], [ox1, oz1] = R.out[R.out.length - 1];
    const t0x = R.pts.length > 1 ? x0 - R.pts[1][0] : -oz0 * R.side, t0z = R.pts.length > 1 ? z0 - R.pts[1][2] : ox0 * R.side, l0 = Math.hypot(t0x, t0z) || 1;
    const t1x = R.pts.length > 1 ? x1 - R.pts[R.pts.length - 2][0] : oz1 * R.side, t1z = R.pts.length > 1 ? z1 - R.pts[R.pts.length - 2][2] : -ox1 * R.side, l1 = Math.hypot(t1x, t1z) || 1;
    for (let k = 1; k <= 1 + TERMINAL_POSTS; k++) {                       // one station full height past the drop, then the terminal's two (civil/guardrail.ts)
      R.pts.unshift([x0 + t0x / l0 * ds * k, y0, z0 + t0z / l0 * ds * k]); R.out.unshift([ox0, oz0]);
      R.pts.push([x1 + t1x / l1 * ds * k, y1, z1 + t1z / l1 * ds * k]); R.out.push([ox1, oz1]);
    }
  }
  const kept = runs.filter((r) => r.secs.length >= 2);
  st.meanRun = st.verged ? Math.round(runSum / st.verged * 10) / 10 : 0;
  st.maxDrop = Math.round(st.maxDrop * 100) / 100;
  return { runs: kept, rails, stats: st };
}

/** the verge on one side of one station: null where the ground meets the pavement (or rises above it), 'held' where a barrier holds the edge,
 *  { rail } where the drop is too deep for a slope, else the section */
type NoVerge = 'held' | 'noedge' | 'rises' | 'water' | 'road';
/** the verge on one side of one station (exported for the review hook) */
export function vergeSection(r: VergeRoad, p: VergeProbe, cx: number, cz: number, nx: number, nz: number, yc: number): VergeSection | { rail: [number, number, number] } | NoVerge { return section(r, p, cx, cz, nx, nz, yc); }
function section(r: VergeRoad, p: VergeProbe, cx: number, cz: number, nx: number, nz: number, yc: number): VergeSection | { rail: [number, number, number] } | NoVerge {
  // the pavement's edge: out across the road until the surface falls away (or doesn't, within 8 m past the half width: no edge to fill)
  // from the centre line, not from the nominal half width: the network's line and the pavement as laid can be a metre or two apart (the decks are laid on
  // smoothed lines), and a walk that started past the real edge found no edge to fill
  let y = yc, ed = -1, ey = y;
  for (let dd = 0.5; dd <= r.half + 8; dd += 0.5) {                // the pavement as laid can be wider than the half width (a town street's parking lane, the raceway's 7 m grass run-off)
    const x = cx + nx * dd, z = cz + nz * dd;
    if (dd >= r.half - 1.5 && p.barrier?.(x, z)) return 'held';             // a rail at the edge (not one in the median)
    if (p.water?.(x, z)) return 'water';
    const g = p.ground(x, z, y);
    if (g < y - DROP) {
      // the drop is in the last half metre: halve it down to 6 cm so the verge starts at the pavement's very edge (a gap there would be the step again)
      let lo = dd - 0.5, hi = dd;
      for (let it = 0; it < 3; it++) { const m = (lo + hi) / 2; if (p.ground(cx + nx * m, cz + nz * m, y) < y - DROP) hi = m; else lo = m; }
      ed = lo; ey = Math.min(y, p.ground(cx + nx * lo, cz + nz * lo, y + 0.3)); break;   // the pavement's own height at the edge (a steep camber falls on past the last sample)
    }
    if (g > y + 0.3) return 'rises';                                    // the ground rises past the edge (a cut, a kerb): the car comes back downhill
    y = g;
  }
  if (ed < 0) return 'noedge';
  const ex = cx + nx * ed, ez = cz + nz * ed;
  if (p.otherRoad?.(cx + nx * (ed + 0.6), cz + nz * (ed + 0.6), r.id)) return 'road';
  // the gravel, falling 5 % away from the road, then the slope at 1 : SLOPE until it meets whatever is there
  const gy = ey - 0.05 * GRAVEL, gx = ex + nx * GRAVEL, gz = ez + nz * GRAVEL;
  for (let u = 0; u <= MAX_RUN; u += 1) {
    const x = gx + nx * u, z = gz + nz * u, ya = gy - u / SLOPE;
    if (u > 0 && p.otherRoad?.(x, z, r.id)) return { rail: [ex, ey, ez] };     // a road passes below the fill: hold the edge rather than bury the road
    if (p.water?.(x, z)) return u < 2 ? { e: [ex, ey - 0.03, ez], g: [gx, gy, gz], t: [x, ya, z] } : { rail: [ex, ey, ez] };
    if (p.ground(x, z, ya) >= ya - 0.03 && !fallsAway(p, x, z, nx, nz, ya)) {
      // met: the toe sinks a little past the meeting so no seam opens between the slope and the ground
      const tu = u + 0.5;
      return { e: [ex, ey - 0.03, ez], g: [gx, gy, gz], t: [gx + nx * tu, gy - tu / SLOPE, gz + nz * tu] };
    }
  }
  return { rail: [ex, ey, ez] };
}

/** just past where the slope meets the ground, does the ground fall away again faster than the slope (a bump on a hillside that drops on below the road)?
 *  Then the meeting is no toe: the slope runs on over it */
function fallsAway(p: VergeProbe, x: number, z: number, nx: number, nz: number, ya: number): boolean {
  for (let k = 2; k <= 6; k += 2) if (p.ground(x + nx * k, z + nz * k, ya) < ya - k / SLOPE - 0.35) return true;
  return false;
}
