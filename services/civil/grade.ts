// Civil-engineering road grading, shared by every Plajah game and the Game Studio. First written for Plajah
// Motorsport Apex (games/apex/src/roadGrade.ts, which now uses these rules and this profile); the Game Studio grades
// its trails, roads and tracks with the same code. Pure TypeScript: no three.js, no game globals.
//
// Every road gets a vertical profile the way a highway department would design it: the ground's small bumps are
// smoothed out, the grade never passes the class's maximum, and the ground is cut down or built up to the profile
// (no deeper or higher than the class allows), with shoulders and side slopes that widen with their height.
//
//   class      max grade   cut   fill   shoulder   blend
//   freeway        5 %      8 m   9 m      6 m      28 m
//   highway        6 %      8 m   8 m      5 m      24 m      (coastal highway, arterials, ramps)
//   street       8.5 %      9 m   9 m      3.0 m    18 m      (city and town streets)
//   rural         10 %     10 m  10 m      3.5 m    20 m      (paved country roads)
//   lane          12 %    3.5 m 3.5 m      1.5 m    10 m      (dirt roads, farm lanes, trails)
//   drive         12 %    2.0 m 2.0 m      0.5 m     5 m      (driveways: they meet the street they join)
//   circuit        8 %      6 m   6 m      3.0 m    16 m      (race tracks: gentle climbs, wide run-off)
//
// With `curves`, every grade break is rounded by a parabolic vertical curve with the class's K (AASHTO, for its design speed):
//   freeway 110 km/h K 74 / sag 55 · highway 90 K 39/38 · street 50 K 7/13 · rural 80 K 26/30 · lane 40 K 4/9 · circuit 100 K 52/45
// daylightAt() grades cut and fill slopes out to the natural ground (1:2, 1:1.5 in deep rock cuts, a 1:4 recoverable fore slope on
// fills), crossSlopes() gives the crown and superelevation, filletPolyline() replaces corner kinks with circular curves.

export type RoadClass = 'freeway' | 'highway' | 'street' | 'rural' | 'lane' | 'drive' | 'circuit';
export const ROAD_CLASSES: RoadClass[] = ['freeway', 'highway', 'street', 'rural', 'lane', 'drive', 'circuit'];

export interface RoadRule {
  /** Steepest grade (rise over run). */
  g: number;
  /** Deepest cut and highest fill, metres. */
  cut: number;
  fill: number;
  /** Shoulder each side of the carriageway, metres (graded flat with it). */
  sh: number;
  /** Shortest side slope, metres past the shoulder. */
  bl: number;
  /** Design speed, km/h (sets the vertical curves and the superelevation). */
  v: number;
  /** Rate of vertical curvature K (metres of road per 1 % change of grade) on crests (stopping sight distance) and in sags (headlight sight). */
  k: number;
  kSag: number;
}

// K values: AASHTO Green Book (metric) for the design speed, from stopping sight distance on crests and headlight sight distance in sags.
export const ROAD_RULES: Record<RoadClass, RoadRule> = {
  freeway: { g: 0.05, cut: 8, fill: 9, sh: 6, bl: 28, v: 110, k: 74, kSag: 55 },
  highway: { g: 0.06, cut: 8, fill: 8, sh: 5, bl: 24, v: 90, k: 39, kSag: 38 },
  street: { g: 0.085, cut: 9, fill: 9, sh: 3.0, bl: 18, v: 50, k: 7, kSag: 13 },
  rural: { g: 0.10, cut: 10, fill: 10, sh: 3.5, bl: 20, v: 80, k: 26, kSag: 30 },
  lane: { g: 0.12, cut: 3.5, fill: 3.5, sh: 1.5, bl: 10, v: 40, k: 4, kSag: 9 },
  drive: { g: 0.12, cut: 2.0, fill: 2.0, sh: 0.5, bl: 5, v: 20, k: 1, kSag: 3 },
  circuit: { g: 0.08, cut: 6, fill: 6, sh: 3.0, bl: 16, v: 100, k: 52, kSag: 45 },
};

/** Which roads are graded first (and fixed for the roads graded after them, so a lane meets the highway). */
export const ROAD_PRIORITY: Record<RoadClass, number> = { freeway: 0, highway: 1, circuit: 2, street: 3, rural: 4, lane: 5, drive: 6 };

export const ROAD_CLASS_INFO: Record<RoadClass, { name: string; blurb: string }> = {
  freeway: { name: 'Freeway', blurb: 'Climbs at most 5%, wide shoulders.' },
  highway: { name: 'Highway', blurb: 'At most 6%, for fast through roads.' },
  street: { name: 'Street', blurb: 'At most 8.5%, town and city streets.' },
  rural: { name: 'Country road', blurb: 'At most 10%, paved country roads.' },
  lane: { name: 'Lane', blurb: 'At most 12%, dirt lanes and trails.' },
  drive: { name: 'Driveway', blurb: 'At most 12%, meets the road it joins.' },
  circuit: { name: 'Circuit', blurb: 'At most 8%, smooth for racing.' },
};

/** Side slope run per metre of height (the easing's steepest pitch is 1.5× the mean): fill 1:4 at its steepest (recoverable: a car that runs off
 *  drives back up it; Apex pushes a car back down anything steeper than ~1:3), cut ~1:1.2 (a car in a cutting rolls back down onto the road). */
export const FILL_RUN = 6;
export const CUT_RUN = 1.8;

export interface ProfileInput {
  /** Ground under each sample, evenly spaced `step` metres along the road. */
  ground: number[];
  step: number;
  rule: RoadRule;
  /** Samples whose height is fixed (where an earlier road already runs): kept as they are. */
  hard?: boolean[];
  /** Samples over water: the road spans them, the profile runs straight between the banks. */
  wet?: boolean[];
  /** Height a road over nothing but water runs at. */
  waterLevel?: number;
  /** Samples each side averaged to ignore small bumps (Apex: 2 at 6 m = 30 m). */
  smooth?: number;
  /** How deep the road may cut below the smoothed ground; defaults to the class's cut. 0 = never below it. */
  cut?: number;
  /** The road never runs below this (e.g. the highest ground across its width, where the ground can't be dug). */
  floor?: number[];
  /** A loop: the profile wraps from the last sample back to the first. */
  closed?: boolean;
  /** Round every grade break with a parabolic vertical curve (the class's K on crests and sags). Open profiles only. */
  curves?: boolean;
}

/** The ground with water spans bridged: over water the profile interpolates between the banks. */
export function spanWater(raw: number[], wet: boolean[], waterLevel: number, closed = false): number[] {
  const n = raw.length, g = raw.slice();
  if (!wet.some(Boolean)) return g;
  if (wet.every(Boolean)) return g.map(() => waterLevel);
  for (let i = 0; i < n; i++) if (wet[i]) {
    if (closed) {
      let a = i, b = i, sa = 0, sb = 0;
      while (wet[((a % n) + n) % n]) { a--; sa++; }
      while (wet[b % n]) { b++; sb++; }
      const ha = raw[((a % n) + n) % n], hb = raw[b % n];
      g[i] = ha + (hb - ha) * sa / (sa + sb);
      continue;
    }
    let a = i; while (a >= 0 && wet[a]) a--;
    let b = i; while (b < n && wet[b]) b++;
    g[i] = a < 0 ? raw[b] : b >= n ? raw[a] : raw[a] + (raw[b] - raw[a]) * (i - a) / (b - a);
  }
  return g;
}

/**
 * The designed vertical profile: smoothed ground, never steeper than the class allows (each sample is held within
 * `g·step` of its neighbours both ways), cutting at most `cut` below the smoothed ground and never under `floor`.
 * Returns the smoothed ground too (the reference Apex measures cut and fill from).
 */
export function designProfile(o: ProfileInput): { smoothed: number[]; y: number[] } {
  const n = o.ground.length;
  const hard = o.hard ?? [];
  const closed = !!o.closed && n > 2;
  const g = o.wet ? spanWater(o.ground, o.wet, o.waterLevel ?? 0, closed) : o.ground;
  const r = o.smooth ?? 2;
  const at = (i: number) => (closed ? ((i % n) + n) % n : i);
  const gs = g.map((_, i) => {
    if (hard[i]) return g[i];
    let s = 0, c = 0;
    const j0 = closed ? i - r : Math.max(0, i - r), j1 = closed ? i + r : Math.min(n - 1, i + r);
    for (let j = j0; j <= j1; j++) { s += g[at(j)]; c++; }
    return s / c;
  });
  const s = o.rule.g * o.step;
  const cut = o.cut ?? o.rule.cut;
  // highest the road may be (grade-limited from the smoothed ground down) and lowest (grade-limited up)
  const hi = gs.slice();
  const lo = gs.map((v, i) => (hard[i] ? v : Math.max(v - cut, o.floor?.[i] ?? -Infinity)));
  const laps = closed ? 2 : 1;
  for (let lap = 0; lap < laps; lap++) {
    for (let k = 1; k < n + (closed ? 1 : 0); k++) { const i = at(k), p = at(k - 1); hi[i] = Math.min(hi[i], hi[p] + s); lo[i] = Math.max(lo[i], lo[p] - s); }
    for (let k = n - 2 + (closed ? 1 : 0); k >= 0; k--) { const i = at(k), p = at(k + 1); hi[i] = Math.min(hi[i], hi[p] + s); lo[i] = Math.max(lo[i], lo[p] - s); }
  }
  let y = hi.map((v, i) => (hard[i] ? gs[i] : Math.max(v, lo[i])));
  if (o.curves && !closed && n > 2) {
    // fill stays within the class's limit over the smoothed ground (or what the grade envelope already needed)
    const up = y.map((v, i) => Math.max(v, gs[i] + o.rule.fill));
    y = verticalCurves(y, o.step, o.rule, { hard, lo, hi: up });
    if (o.floor) {
      // the floor is the ground itself: never through it, and the road ramps up to it at no more than the grade cap (not a step)
      const s = o.rule.g * o.step, fe = o.floor.slice();
      for (let i = 1; i < n; i++) fe[i] = Math.max(fe[i], fe[i - 1] - s);
      for (let i = n - 2; i >= 0; i--) fe[i] = Math.max(fe[i], fe[i + 1] - s);
      // a junction wins over the floor: within the cap's reach of a fixed sample the floor gives way (the road meets the junction)
      const he = y.map((v, i) => (hard[i] ? v : Infinity));
      for (let i = 1; i < n; i++) he[i] = Math.min(he[i], he[i - 1] + s);
      for (let i = n - 2; i >= 0; i--) he[i] = Math.min(he[i], he[i + 1] + s);
      y = y.map((v, i) => (hard[i] ? v : Math.max(v, Math.min(fe[i], he[i]))));
    }
  }
  return { smoothed: gs, y };
}

/**
 * Parabolic vertical curves on a grade-limited profile, the way a highway is designed: every crest is rounded from below (the road
 * cut through the hilltop) and every sag from above (filled), with the rate of curvature K (metres per 1 % of grade change) the
 * design speed asks for. Morphological opening and closing with a parabola of radius R = 100·K: the result is the original profile
 * wherever it was already gentle enough, and a true vertical curve tangent to both grades wherever it was not. The grade never gets
 * steeper (a parabola tangent to two grades lies between them). `lo` / `hi` bound the road (the class's cut and fill): where a curve
 * would need more, a tighter curve is used there (down to an eighth of the K), never a break in grade. Fixed samples (where an earlier road runs) keep their height, eased in over a short
 * transition, and the grade cap is enforced again at the end.
 */
export function verticalCurves(y0: number[], step: number, rule: Pick<RoadRule, 'g' | 'k' | 'kSag'>, o: { hard?: boolean[]; lo?: number[]; hi?: number[] } = {}): number[] {
  const n = y0.length;
  if (n < 3) return y0.slice();
  const hard = o.hard ?? [];
  const Rc = rule.k * 100, Rs = rule.kSag * 100, g = rule.g;
  // a parabola beyond 2·R·g of its vertex is steeper than any grade on the profile, so it can never touch there: the window is exact
  const win = (R: number) => Math.min(4 * n + 8, Math.ceil((2 * R * g) / step) + 2);
  const pass = (src: number[], R: number, sign: 1 | -1): number[] => {
    // sign 1: erosion (min of f + d²/2R); -1: dilation (max of f - d²/2R)
    const N = src.length, W = win(R), a = 1 / (2 * R), out = new Array<number>(N);
    for (let i = 0; i < N; i++) {
      let best = src[i];
      const j0 = Math.max(0, i - W), j1 = Math.min(N - 1, i + W);
      for (let j = j0; j <= j1; j++) {
        const d = (j - i) * step, v = src[j] + sign * d * d * a;
        if (sign > 0 ? v < best : v > best) best = v;
      }
      out[i] = best;
    }
    return out;
  };
  // the profile runs on past its ends at its end grades (padded), so an end is not mistaken for a crest or a sag
  const padded = (f: number[], R: number, op: (x: number[]) => number[]): number[] => {
    const P = win(R), s0 = Math.max(-g * step, Math.min(g * step, f[1] - f[0])), s1 = Math.max(-g * step, Math.min(g * step, f[n - 1] - f[n - 2]));
    const ext = [...Array.from({ length: P }, (_, k) => f[0] - s0 * (P - k)), ...f, ...Array.from({ length: P }, (_, k) => f[n - 1] + s1 * (k + 1))];
    return op(ext).slice(P, P + n);
  };
  const open = (f: number[], R: number) => padded(f, R, (x) => pass(pass(x, R, 1), R, -1));     // crests: the parabola rolled underneath
  const close = (f: number[], R: number) => padded(f, R, (x) => pass(pass(x, R, -1), R, 1));    // sags: the parabola laid on top
  // where the full curve would cut deeper (or fill higher) than the bound allows, the curve is flattened there only: a tighter curve
  // (half the K, then a quarter, an eighth) blended in over the stretch it covers, so the road stays a smooth curve, just a slower one
  const feather = (viol: boolean[], R: number): number[] => {
    const m = Math.max(2, Math.ceil(Math.min(420, R * g) / step));
    let w = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) if (viol[i]) for (let j = Math.max(0, i - m); j <= Math.min(n - 1, i + m); j++) w[j] = 1;
    for (let pass2 = 0; pass2 < 3; pass2++) {
      const pre = [0]; for (let i = 0; i < n; i++) pre.push(pre[i] + w[i]);
      const r = m;
      w = w.map((_, i) => { const a = Math.max(0, i - r), b = Math.min(n - 1, i + r); return (pre[b + 1] - pre[a]) / (b - a + 1); });
    }
    return w.map((v, i) => (viol[i] ? 1 : Math.min(1, v * 2)));
  };
  const bounded = (f: number[], R: number, op: (f: number[], R: number) => number[], bound: number[] | undefined, low: boolean): number[] => {
    let y = op(f, R);
    if (!bound) return y;
    for (const fac of [0.5, 0.25, 0.125]) {
      const viol = y.map((v, i) => (low ? v < bound[i] - 2 : v > bound[i] + 2));            // 2 m of slack before the curve is tightened
      if (!viol.some(Boolean)) break;
      const alt = op(f, R * fac), w = feather(viol, R * fac);
      y = y.map((v, i) => v * (1 - w[i]) + alt[i] * w[i]);
    }
    // still past the bound with an eighth of the K: the ground there is too steep for any road within the limit (a hill a road must
    // cut deep through, a gully it must cross high); the road keeps its curve and the earthworks go deeper (they are daylighted)
    return y;
  };
  let y = y0.slice();
  for (let round = 0; round < 2; round++) {
    y = bounded(y, Rc, open, o.lo, true);
    y = bounded(y, Rs, close, o.hi, false);
  }
  // fixed samples (a junction, or a stretch shared with an earlier road): the profile blends towards the nearest fixed sample on each
  // side, continued at the fixed run's own grade where it ends, over T metres. The road leaves a shared stretch on its tangent and lands
  // level on a crossing, then curves into its own profile.
  if (hard.some(Boolean)) {
    const T = Math.max(24, Math.min(90, Rc * 0.03));
    // the grade leaving a fixed run at its end i, going away from it (dir +1: the run is behind, to lower indices); 0 for a lone sample
    const away = (i: number, dir: 1 | -1): number => {
      const k = i - dir;
      if (k < 0 || k >= n || !hard[k]) return 0;
      return Math.max(-g, Math.min(g, (y0[i] - y0[k]) / step));
    };
    const lastL = new Array<number>(n).fill(-1), nextR = new Array<number>(n).fill(-1);
    for (let i = 0, l = -1; i < n; i++) { if (hard[i]) l = i; lastL[i] = l; }
    for (let i = n - 1, r = -1; i >= 0; i--) { if (hard[i]) r = i; nextR[i] = r; }
    const out = y.slice();
    for (let j = 0; j < n; j++) {
      if (hard[j]) { out[j] = y0[j]; continue; }
      let acc = 0, ws = 0;
      for (const [i, dir] of [[lastL[j], 1], [nextR[j], -1]] as const) {
        if (i < 0) continue;
        const dist = Math.abs(j - i) * step, t = 1 - dist / T; if (t <= 0) continue;
        const w = t * t * (3 - 2 * t), H = y0[i] + away(i, dir) * dist;
        acc += (H - y[j]) * w; ws += w;
      }
      out[j] = ws > 0 ? y[j] + acc / Math.max(1, ws) : y[j];
    }
    y = out;
  }
  // the grade cap, held both ways around the fixed samples
  const s = g * step;
  for (let i = 1; i < n; i++) if (!hard[i]) y[i] = Math.min(y[i - 1] + s, Math.max(y[i - 1] - s, y[i]));
  for (let i = n - 2; i >= 0; i--) if (!hard[i]) y[i] = Math.min(y[i + 1] + s, Math.max(y[i + 1] - s, y[i]));
  // two fixed samples too far apart in height for the cap between them (two junctions on steep land): the two passes above would put
  // the whole difference in one step; the stretch between them runs at one even grade instead (steeper than the cap, never a cliff)
  for (let i = 1; i < n; i++) {
    if (Math.abs(y[i] - y[i - 1]) <= s + 1e-6) continue;
    let a = i - 1; while (a > 0 && !hard[a]) a--;
    let b = i; while (b < n - 1 && !hard[b]) b++;
    if (!hard[a] || !hard[b] || b <= a) continue;
    for (let k = a + 1; k < b; k++) y[k] = y[a] + (y[b] - y[a]) * (k - a) / (b - a);
    i = b;
  }
  return y;
}

/** Largest change of grade per metre along a profile (1 / (100·K) for a vertical curve of rate K). */
export function steepestCurvature(y: number[], step: number): number {
  let m = 0;
  for (let i = 1; i < y.length - 1; i++) m = Math.max(m, Math.abs(y[i + 1] - 2 * y[i] + y[i - 1]) / (step * step));
  return m;
}

/** How far the road bed (the graded formation under the pavement) sits below the design grade line: room for the crown and superelevation. */
export const roadBed = (half: number) => 0.15 + 0.03 * half;
/** The finished road surface above the design grade line (the bed plus the pavement). */
export const SURFACE_LIFT = 0.03;

const smin = (a: number, b: number, k: number) => { const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (b - a) / k)); return b + (a - b) * h - k * h * (1 - h); };

/**
 * Daylighted earthworks: the ground's new height `dOut` metres past the shoulder, where it was `h` and the road bed is `bed`.
 * Cut: a flat ditch bench `ditch` metres wide, then a back slope rising at 1:2 (V:H) in soil, steepening to 1:1.5 in deep (rock) cuts,
 * until it meets the natural ground. Fill: a recoverable 1:4 slope all the way down to the natural ground (a car that leaves the road
 * drives back up it; it used to steepen to 1:2 past the first 1.5 m of height, a bank no car could climb). Both slopes are rounded where they meet the land (no crease at the top of the cut or the toe of the fill).
 * No vertical faces: the slope always runs out to the natural ground (within `reach`; past that it eases back to the land).
 */
export function daylightAt(h: number, bed: number, dOut: number, o: { ditch?: number; reach?: number } = {}): number {
  if (dOut <= 0) return bed;
  const ditch = o.ditch ?? 1.5, reach = o.reach ?? 60;
  let v: number;
  if (h >= bed) {
    const x = dOut - ditch;
    if (x <= 0) v = bed;
    else {
      const d = h - bed, t = Math.max(0, Math.min(1, (d - 4) / 4)), run = 2 - 0.5 * t * t * (3 - 2 * t);
      v = smin(h, bed + x / run, 0.8);
    }
  } else {
    const plane = bed - dOut / 4;
    v = -smin(-h, -plane, 0.8);
  }
  const fade = dOut <= reach - 12 ? 1 : dOut >= reach ? 0 : (reach - dOut) / 12;
  return h + (v - h) * fade;
}

/**
 * Cross slopes along a centreline: a 2 % crown (each lane falling to its edge) on the tangents, rotated about the centreline into
 * superelevation on curves (the outside lane rising, the adverse crown removed first). Superelevation e = 0.6·V²/(127·R), at most
 * `emax`, run in and out over `runoff` metres (smoothed along the road). Returns, per point, the slope (rise per metre going out from
 * the centreline) of the left and right lanes; left is the side to the left of travel.
 */
export function crossSlopes(line: { x: number; z: number }[], o: { v: number; emax?: number; crown?: number; runoff?: number }): { l: number[]; r: number[] } {
  const n = line.length, emax = o.emax ?? 0.06, crown = o.crown ?? 0.02, runoff = o.runoff ?? 40;
  const s: number[] = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
  // signed curvature from the heading change across a ±15 m chord (traced lines are jittery at the pixel scale)
  const idxAt = (target: number, from: number, dir: 1 | -1) => { let k = from; while (k + dir >= 0 && k + dir < n && Math.abs(s[k] - s[from]) < target) k += dir; return k; };
  const kap = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const a = idxAt(15, i, -1), b = idxAt(15, i, 1);
    if (a === i || b === i) continue;
    const h1 = Math.atan2(line[i].z - line[a].z, line[i].x - line[a].x), h2 = Math.atan2(line[b].z - line[i].z, line[b].x - line[i].x);
    let dh = h2 - h1; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    kap[i] = dh / Math.max(1, (s[b] - s[a]) / 2);
  }
  // e from curvature (signed: + bank for a turn towards +curvature), then run in/out: a moving average over the runoff length
  const V = o.v, eRaw = kap.map((k) => Math.sign(k) * Math.min(emax, (0.6 * V * V * Math.abs(k)) / 127));
  const e = eRaw.map((_, i) => {
    let sum = 0, c = 0;
    for (let j = i; j >= 0 && s[i] - s[j] <= runoff / 2; j--) { sum += eRaw[j]; c++; }
    for (let j = i + 1; j < n && s[j] - s[i] <= runoff / 2; j++) { sum += eRaw[j]; c++; }
    return c ? sum / c : 0;
  });
  // x/z heading: atan2(dz, dx) increasing turns from +x towards +z. In this world's top view (+x east, +z south) that is a right-hand
  // (clockwise) turn, so +curvature means the curve's centre is on the right of travel: the right lane is the inside.
  const l: number[] = [], r: number[] = [];
  for (let i = 0; i < n; i++) {
    const m = Math.abs(e[i]), inside = -Math.max(crown, m), outside = -crown + (m + crown) * Math.min(1, m / (2 * crown));
    if (e[i] >= 0) { r.push(inside); l.push(outside); } else { l.push(inside); r.push(outside); }
  }
  return { l, r };
}

/**
 * Horizontal alignment: a circular curve at each bend of a polyline instead of a kink, of radius `R` where it fits. The curve is kept
 * to at most `maxShift` metres off the old corner (so junctions and anything placed beside the road stay on it) and to 45 % of each
 * neighbouring segment (curves never overlap). `fixed(i)` vertices (junctions) are left as they are. Arcs are laid out every `step` m.
 */
export function filletPolyline(xz: number[][], o: { R: number; maxShift: number; step?: number; fixed?: (i: number) => boolean }): number[][] {
  const n = xz.length; if (n < 3) return xz.map((p) => [p[0], p[1]]);
  const step = o.step ?? 8, out: number[][] = [[xz[0][0], xz[0][1]]];
  for (let i = 1; i < n - 1; i++) {
    const a = xz[i - 1], b = xz[i], c = xz[i + 1];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (o.fixed?.(i) || l1 < 1e-3 || l2 < 1e-3) { out.push([b[0], b[1]]); continue; }
    const ux = (b[0] - a[0]) / l1, uz = (b[1] - a[1]) / l1, wx = (c[0] - b[0]) / l2, wz = (c[1] - b[1]) / l2;
    const cr = ux * wz - uz * wx, dot = Math.max(-1, Math.min(1, ux * wx + uz * wz)), delta = Math.acos(dot);
    if (delta < 0.01 || delta > 2.6) { out.push([b[0], b[1]]); continue; }   // straight on, or a hairpin the sanitizer handles
    const half = delta / 2, tan = Math.tan(half), ext = 1 / Math.cos(half) - 1;
    const R = Math.min(o.R, o.maxShift / ext, (0.45 * Math.min(l1, l2)) / tan);
    const T = R * tan;
    if (T < 0.5) { out.push([b[0], b[1]]); continue; }
    const side = cr > 0 ? 1 : -1;                                              // centre to the +normal (−uz, ux) side for cr > 0
    const p1x = b[0] - ux * T, p1z = b[1] - uz * T;
    const cx = p1x + -uz * side * R, cz = p1z + ux * side * R;
    const a0 = Math.atan2(p1z - cz, p1x - cx), segs = Math.max(2, Math.ceil((R * delta) / step));
    for (let k = 0; k <= segs; k++) { const t = a0 + side * delta * (k / segs); out.push([cx + Math.cos(t) * R, cz + Math.sin(t) * R]); }
  }
  out.push([xz[n - 1][0], xz[n - 1][1]]);
  // no points closer than 1.5 m (where two curves or a kept corner meet): a spline through a cluster overshoots and loops back
  const clean: number[][] = [out[0]];
  for (let i = 1; i < out.length; i++) {
    const q = clean[clean.length - 1], last = i === out.length - 1;
    if (Math.hypot(out[i][0] - q[0], out[i][1] - q[1]) >= 1.5) clean.push(out[i]);
    else if (last) { if (clean.length > 1) clean[clean.length - 1] = out[i]; else clean.push(out[i]); }
  }
  return clean;
}

/**
 * The ground's new height at a point `dOut` metres past the shoulder (≤ 0: on the carriageway or shoulder), where
 * the ground is `h` and the road wants `target`: the class's cut and fill limit how far it goes, and the side slope
 * widens with its height (embankments ~1:2 at their steepest, cuts ~1:1.2).
 */
export function earthworkAt(h: number, target: number, dOut: number, rule: RoadRule): number {
  const tgt = Math.min(h + rule.fill, Math.max(h - rule.cut, target));
  const bl = Math.max(rule.bl, Math.abs(tgt - h) * (tgt > h ? FILL_RUN : CUT_RUN));
  const w = dOut <= 0 ? 1 : dOut >= bl ? 0 : 1 - (dOut / bl) ** 2 * (3 - 2 * dOut / bl);
  return h + (tgt - h) * w;
}

/** How far from the centreline a road's earthworks can reach. */
export const earthworkReach = (half: number, rule: RoadRule) => half + rule.sh + Math.max(rule.bl, rule.fill * FILL_RUN);

/** Steepest grade along a profile (rise over run between neighbouring samples). */
export function steepest(y: number[], step: number, closed = false): number {
  let m = 0;
  for (let i = 1; i < y.length; i++) m = Math.max(m, Math.abs(y[i] - y[i - 1]) / step);
  if (closed && y.length > 2) m = Math.max(m, Math.abs(y[0] - y[y.length - 1]) / step);
  return m;
}
