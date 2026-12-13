import { type AirportLayout, toWorld } from './airport';
import { APRONS, BUILDINGS, RUNWAYS, TAXI } from './halcyon';

/**
 * Keeping an airfield an airfield. The fenced airside (runway strip, end safety areas, taxiways, apron, hangars) is a union of boxes with a signed
 * distance: the country roads that the generator ran straight across it are taken round the perimeter instead (or stop at the fence), and city
 * buildings, parking lots and the like are not built inside it or under the approach.
 */
export interface KeepBox { cx: number; cz: number; /** unit vector of the box's first axis (its second axis is perpendicular) */ ax: number; az: number; hw: number; hd: number }
export interface KeepOut {
  boxes: KeepBox[];
  /** signed distance to the fenced area, metres: negative inside */
  sd: (x: number, z: number) => number;
  /** the closed contour at distance `off` outside the boxes (rounded at the outer corners), sampled every ~`step` metres */
  ring: (off: number, step?: number) => number[][];
  /** runway thresholds and direction, for the approach surfaces */
  runway?: { a: [number, number]; b: [number, number]; ux: number; uz: number };
  /** every runway (more than one at Halcyon); `runway` is the first */
  /** `slope`: the approach surface's gradient (2 % for the airline runways; a light-aircraft runway's visual approach is 5 %) */
  runways?: { a: [number, number]; b: [number, number]; ux: number; uz: number; slope?: number }[];
}

export function sdBox(b: KeepBox, x: number, z: number): number {
  const dx = x - b.cx, dz = z - b.cz;
  const qa = Math.abs(dx * b.ax + dz * b.az) - b.hw, qb = Math.abs(-dx * b.az + dz * b.ax) - b.hd;
  return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0);
}

export function keepOut(boxes: KeepBox[], runway?: KeepOut['runway'], runways?: KeepOut['runways']): KeepOut {
  const sd = (x: number, z: number): number => { let d = Infinity; for (const b of boxes) d = Math.min(d, sdBox(b, x, z)); return d; };
  const rings = new Map<string, number[][]>();
  const ring = (off: number, step = 8): number[][] => {
    const key = off + ':' + step;
    const hit = rings.get(key); if (hit) return hit;
    const out = traceContour(sd, boxes[0], off, step);
    rings.set(key, out);
    return out;
  };
  return { boxes, sd, ring, runway, runways: runways ?? (runway ? [runway] : []) };
}

/** follow the iso-line sd = off once round, starting on box 0's first axis */
function traceContour(sd: (x: number, z: number) => number, b0: KeepBox, off: number, step: number): number[][] {
  const grad = (x: number, z: number): [number, number] => {
    const h = 0.5, gx = sd(x + h, z) - sd(x - h, z), gz = sd(x, z + h) - sd(x, z - h), l = Math.hypot(gx, gz) || 1;
    return [gx / l, gz / l];
  };
  const project = (p: [number, number]): [number, number] => {
    for (let k = 0; k < 4; k++) { const e = sd(p[0], p[1]) - off; if (Math.abs(e) < 0.02) break; const g = grad(p[0], p[1]); p = [p[0] - g[0] * e, p[1] - g[1] * e]; }
    return p;
  };
  // the start: out along the first axis from the centre to the contour
  let lo = 0, hi = b0.hw + off + 50;
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (sd(b0.cx + b0.ax * m, b0.cz + b0.az * m) < off) lo = m; else hi = m; }
  const start: [number, number] = [b0.cx + b0.ax * hi, b0.cz + b0.az * hi];
  const out: number[][] = [start];
  let p = start;
  for (let i = 0; i < 20000; i++) {
    const g = grad(p[0], p[1]);
    p = project([p[0] - g[1] * step, p[1] + g[0] * step]);                   // along the tangent, then back onto the line
    if (i > 8 && Math.hypot(p[0] - start[0], p[1] - start[1]) < step * 0.75) break;
    out.push(p);
  }
  return out;
}

/** Halcyon-style airport (sim/airport.ts layout): the runway strip with 300 m end safety areas and the parallel taxiway, plus the apron and hangars up to the terminal's airside face */
export function airportKeepOut(L: AirportLayout, o: { strip?: number; resa?: number } = {}): KeepOut {
  if (L.halcyon) return halcyonKeepOut();
  const strip = o.strip ?? 150, resa = o.resa ?? 300;
  const uv = (p: number[]): [number, number] => [(p[0] - L.a[0]) * L.ux + (p[1] - L.a[1]) * L.uz, (p[0] - L.a[0]) * L.vx + (p[1] - L.a[1]) * L.vz];
  const vTaxi = L.taxiV + 40;                                                           // the parallel taxiway and its safety area
  let u1 = L.len + resa;
  for (const t of L.taxiways) for (const p of t) u1 = Math.max(u1, uv(p)[0] + 60);
  const box = (ua: number, ub: number, va: number, vb: number): KeepBox => {
    const c = toWorld(L, (ua + ub) / 2, (va + vb) / 2);
    return { cx: c[0], cz: c[1], ax: L.ux, az: L.uz, hw: Math.abs(ub - ua) / 2, hd: Math.abs(vb - va) / 2 };
  };
  const boxes: KeepBox[] = [box(-resa, u1, -strip, vTaxi)];
  // the apron and hangars: up to the terminal's airside face (the terminal itself straddles the fence)
  const air = [L.apron, ...L.hangars].filter((p) => p.length >= 3);
  if (air.length) {
    let ua = Infinity, ub = -Infinity, vb = -Infinity;
    for (const poly of air) for (const p of poly) { const [u, v] = uv(p); ua = Math.min(ua, u); ub = Math.max(ub, u); vb = Math.max(vb, v); }
    if (L.terminal.length >= 3) { let tv = Infinity; for (const p of L.terminal) tv = Math.min(tv, uv(p)[1]); vb = Math.max(vb, tv); } else vb += 20;
    boxes.push(box(ua - 20, ub + 30, L.taxiV, vb));
    u1 = Math.max(u1, ub + 30);
    boxes[0] = box(-resa, u1, -strip, vTaxi);
  }
  return keepOut(boxes, { a: [L.a[0], L.a[1]], b: [L.b[0], L.b[1]], ux: L.ux, uz: L.uz });
}

const axisBox = (x0: number, z0: number, x1: number, z1: number): KeepBox => ({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, ax: 1, az: 0, hw: Math.abs(x1 - x0) / 2, hd: Math.abs(z1 - z0) / 2 });
const segBox = (a: number[], b: number[], half: number, ext = 0): KeepBox => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ax = (b[0] - a[0]) / l, az = (b[1] - a[1]) / l;
  return { cx: (a[0] + b[0]) / 2, cz: (a[1] + b[1]) / 2, ax, az, hw: l / 2 + ext, hd: half };
};
/**
 * Halcyon International's airside (sim/halcyon.ts): each runway's strip and end safety areas with its parallel taxiway, the midfield between the
 * parallels, the aprons (cargo, GA) and the GA crossing taxiway. The terminals, cargo sheds and FBO straddle the fence; the landside is outside.
 */
export function halcyonKeepOut(): KeepOut {
  const [R1, R2, R3] = RUNWAYS;
  const boxes: KeepBox[] = [
    axisBox(R1.a[0] - R1.resa, TAXI.r1.laneZ - 20, R1.b[0] + R1.resa, R1.a[1] + R1.strip),       // 09R/27L: strip, RESAs, taxiway and taxilane
    axisBox(R2.a[0] - R2.resa, R2.a[1] - R2.strip, R2.b[0] + R2.resa, TAXI.r2.laneZ + 20),       // 09L/27R
    axisBox(-4480, TAXI.r2.taxiZ - 25, -1850, 3990),                                              // the midfield: Concourse A's north apron, the East Terminal's, the GA ramp's front
    axisBox(-4480, 3990, -3040, TAXI.r1.laneZ),                                                    // Concourse A and its south apron
    segBox(R3.a, R3.b, R3.strip, R3.resa),                                                         // the crosswind
  ];
  for (const a of APRONS) { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of a.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } boxes.push(axisBox(x0 - 10, z0, x1 + 10, z1)); }
  for (const b of BUILDINGS) if (b.kind === 'hangar' || b.kind === 'thangar') boxes.push(axisBox(b.x0 - 8, b.z0 - 10, b.x1 + 8, b.z1 + 5));
  for (let i = 0; i < TAXI.ga.length - 1; i++) boxes.push(segBox(TAXI.ga[i], TAXI.ga[i + 1], 30, 10));
  const rw = RUNWAYS.map((r) => { const l = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]); return { a: [r.a[0], r.a[1]] as [number, number], b: [r.b[0], r.b[1]] as [number, number], ux: (r.b[0] - r.a[0]) / l, uz: (r.b[1] - r.a[1]) / l, slope: r.use === 'ga' ? 0.05 : 0.02 }; });
  return keepOut(boxes, rw[0], rw);
}

/** a buildings-only test: inside the fence (with a margin), on the terminal's site, or poking up through the approach surface (2 % from 60 m off each threshold, 3 km out) */
export function blocksAirfield(K: KeepOut, x: number, z: number, radius: number, height: number, extra: KeepBox[] = []): boolean {
  if (K.sd(x, z) < radius + 25) return true;
  for (const b of extra) if (sdBox(b, x, z) < radius + 15) return true;
  for (const R of K.runways ?? (K.runway ? [K.runway] : [])) for (const [t, dir] of [[R.a, -1], [R.b, 1]] as [[number, number], number][]) {
    const dx = x - t[0], dz = z - t[1], along = (dx * R.ux + dz * R.uz) * dir, across = Math.abs(-dx * R.uz + dz * R.ux);
    if (along < 60 || along > 3000) continue;
    const d = along - 60;
    if (across - radius < 150 + d * 0.15 && height > d * ((R as { slope?: number }).slope ?? 0.02) + 4) return true;
  }
  return false;
}

/**
 * Takes a road polyline round the fenced area: where it runs into the fence it follows the perimeter (offset `off` metres outside the fence, the
 * shorter way round) and rejoins its course where it comes out. A road that ends inside, or `cutOnly` (drives), stops at the fence instead.
 * Returns the pieces (none, one, or more when it was cut); pieces shorter than `minLen` are dropped.
 */
export function routeAround(xz: number[][], K: KeepOut, o: { off?: number; cutOnly?: boolean; minLen?: number; /** a way round longer than this (m) is not taken: the road stops at the fence instead */ maxDetour?: number } = {}): number[][][] {
  const off = o.off ?? 18, minLen = o.minLen ?? 40;
  const isIn = (p: number[]): boolean => K.sd(p[0], p[1]) < off - 0.05;
  // densify only near the fence
  const pts: number[][] = [];
  for (let i = 0; i < xz.length; i++) {
    const a = xz[i]; if (i === 0) { pts.push(a); continue; }
    const p = xz[i - 1], l = Math.hypot(a[0] - p[0], a[1] - p[1]);
    if (Math.min(K.sd(p[0], p[1]), K.sd(a[0], a[1])) < off + l) { const n = Math.ceil(l / 4); for (let k = 1; k < n; k++) pts.push([p[0] + (a[0] - p[0]) * k / n, p[1] + (a[1] - p[1]) * k / n]); }
    pts.push(a);
  }
  if (!pts.some(isIn)) return [xz];
  const edge = (pin: number[], pout: number[]): number[] => {
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2, q = [pin[0] + (pout[0] - pin[0]) * m, pin[1] + (pout[1] - pin[1]) * m]; if (isIn(q)) lo = m; else hi = m; }
    return [pin[0] + (pout[0] - pin[0]) * hi, pin[1] + (pout[1] - pin[1]) * hi];
  };
  const R = K.ring(off);
  const nearest = (p: number[]): number => { let bi = 0, bd = Infinity; for (let i = 0; i < R.length; i++) { const d = (R[i][0] - p[0]) ** 2 + (R[i][1] - p[1]) ** 2; if (d < bd) { bd = d; bi = i; } } return bi; };
  const around = (e: number[], x: number[]): number[][] => {
    const n = R.length, ie = nearest(e), ix = nearest(x), fwd = (ix - ie + n) % n, back = n - fwd, out: number[][] = [];
    if (fwd <= back) for (let k = 1; k < fwd; k++) out.push(R[(ie + k) % n]);
    else for (let k = 1; k < back; k++) out.push(R[(ie - k + n) % n]);
    return out;
  };
  const pieces: number[][][] = [];
  let cur: number[][] = [];
  let i = 0;
  if (isIn(pts[0])) { while (i < pts.length && isIn(pts[i])) i++; if (i >= pts.length) return []; cur.push(edge(pts[i - 1], pts[i])); }
  for (; i < pts.length; i++) {
    if (!isIn(pts[i])) { cur.push(pts[i]); continue; }
    const e = edge(pts[i], pts[i - 1]);
    let j = i; while (j < pts.length && isIn(pts[j])) j++;
    cur.push(e);
    if (j >= pts.length) break;                                                    // it ends inside: it stops at the fence
    const x = edge(pts[j - 1], pts[j]);
    const way = o.cutOnly ? [] : around(e, x);
    let wl = 0; for (let k = 1; k < way.length; k++) wl += Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]);
    if (o.cutOnly || (o.maxDetour !== undefined && wl > o.maxDetour)) { pieces.push(cur); cur = [x]; }
    else cur.push(...way, x);
    i = j - 1;
  }
  pieces.push(cur);
  const len = (p: number[][]): number => { let s = 0; for (let k = 1; k < p.length; k++) s += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); return s; };
  return pieces.filter((p) => p.length >= 2 && len(p) >= minLen);
}
