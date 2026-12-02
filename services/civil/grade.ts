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
}

export const ROAD_RULES: Record<RoadClass, RoadRule> = {
  freeway: { g: 0.05, cut: 8, fill: 9, sh: 6, bl: 28 },
  highway: { g: 0.06, cut: 8, fill: 8, sh: 5, bl: 24 },
  street: { g: 0.085, cut: 9, fill: 9, sh: 3.0, bl: 18 },
  rural: { g: 0.10, cut: 10, fill: 10, sh: 3.5, bl: 20 },
  lane: { g: 0.12, cut: 3.5, fill: 3.5, sh: 1.5, bl: 10 },
  drive: { g: 0.12, cut: 2.0, fill: 2.0, sh: 0.5, bl: 5 },
  circuit: { g: 0.08, cut: 6, fill: 6, sh: 3.0, bl: 16 },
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

/** Side slope run per metre of height (the easing's steepest pitch is 1.5× the mean): fill ~1:2, cut ~1:1.2. */
export const FILL_RUN = 3.2;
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
  const y = hi.map((v, i) => (hard[i] ? gs[i] : Math.max(v, lo[i])));
  return { smoothed: gs, y };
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
