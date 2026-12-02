import { type AirportLayout, toWorld } from './airport';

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
}

export function sdBox(b: KeepBox, x: number, z: number): number {
  const dx = x - b.cx, dz = z - b.cz;
  const qa = Math.abs(dx * b.ax + dz * b.az) - b.hw, qb = Math.abs(-dx * b.az + dz * b.ax) - b.hd;
  return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0);
}

export function keepOut(boxes: KeepBox[], runway?: KeepOut['runway']): KeepOut {
  const sd = (x: number, z: number): number => { let d = Infinity; for (const b of boxes) d = Math.min(d, sdBox(b, x, z)); return d; };
  const rings = new Map<string, number[][]>();
  const ring = (off: number, step = 8): number[][] => {
    const key = off + ':' + step;
    const hit = rings.get(key); if (hit) return hit;
    const out = traceContour(sd, boxes[0], off, step);
    rings.set(key, out);
    return out;
  };
  return { boxes, sd, ring, runway };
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

/** a buildings-only test: inside the fence (with a margin), on the terminal's site, or poking up through the approach surface (2 % from 60 m off each threshold, 3 km out) */
export function blocksAirfield(K: KeepOut, x: number, z: number, radius: number, height: number, extra: KeepBox[] = []): boolean {
  if (K.sd(x, z) < radius + 25) return true;
  for (const b of extra) if (sdBox(b, x, z) < radius + 15) return true;
  const R = K.runway;
  if (R) for (const [t, dir] of [[R.a, -1], [R.b, 1]] as [[number, number], number][]) {
    const dx = x - t[0], dz = z - t[1], along = (dx * R.ux + dz * R.uz) * dir, across = Math.abs(-dx * R.uz + dz * R.ux);
    if (along < 60 || along > 3000) continue;
    const d = along - 60;
    if (across - radius < 150 + d * 0.15 && height > d * 0.02 + 4) return true;
  }
  return false;
}

/**
 * Takes a road polyline round the fenced area: where it runs into the fence it follows the perimeter (offset `off` metres outside the fence, the
 * shorter way round) and rejoins its course where it comes out. A road that ends inside, or `cutOnly` (drives), stops at the fence instead.
 * Returns the pieces (none, one, or more when it was cut); pieces shorter than `minLen` are dropped.
 */
export function routeAround(xz: number[][], K: KeepOut, o: { off?: number; cutOnly?: boolean; minLen?: number } = {}): number[][][] {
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
    if (o.cutOnly) { pieces.push(cur); cur = [x]; }
    else cur.push(...around(e, x), x);
    i = j - 1;
  }
  pieces.push(cur);
  const len = (p: number[][]): number => { let s = 0; for (let k = 1; k < p.length; k++) s += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); return s; };
  return pieces.filter((p) => p.length >= 2 && len(p) >= minLen);
}
