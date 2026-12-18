// Race kerbs (the red and white rumble strips on the inside of a corner) as smooth curves.
//
// The circuits' centre lines are 6 m apart, so a kerb laid on them was a row of 6 m chords: on the Grand Circuit's 12 m corners the inside edge turned 29 degrees
// at every point (a polygon, not a curve), the stripes stretched and squeezed from chord to chord, a corner's kerb was a fixed ±24 m whatever the corner, and the
// Cliff Raceway laid two kerbs over each other on every apex (a curvature strip and an apex ribbon, out of phase). Here a kerb is:
//   - laid on a fine path (0.5 m or finer) that follows the real curve,
//   - as long as the bend itself (plus a short run-in and run-out), with overlapping corners on the same side merged into one run,
//   - striped by arc length, with the length rounded to whole stripe cycles so both ends finish on a full block,
//   - tapered at each end (the inner edge eases out over the first and last metres), as a real kerb's ends are.
// Pure geometry: arrays out, no three.js.

export interface PathPt { x: number; z: number }
export interface KerbSpan { side: 1 | -1; from: number; to: number }        // fine-path indices, to > from (may pass n on a closed path)
export interface KerbGeo { pos: number[]; uv: number[]; idx: number[] }

const wrap = (i: number, n: number): number => ((i % n) + n) % n;

/** unit tangent at i (central difference) */
export function tangentAt(P: PathPt[], i: number, closed: boolean): [number, number] {
  const n = P.length;
  const a = closed ? P[wrap(i - 1, n)] : P[Math.max(0, i - 1)], b = closed ? P[wrap(i + 1, n)] : P[Math.min(n - 1, i + 1)];
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** signed curvature (1/m) at i over ±k points; positive when the path turns toward its left normal (-tz, tx) */
export function curvatureAt(P: PathPt[], i: number, k: number, closed: boolean): number {
  const n = P.length;
  const ia = closed ? wrap(i - k, n) : Math.max(0, i - k), ib = closed ? wrap(i + k, n) : Math.min(n - 1, i + k);
  const a = P[ia], b = P[wrap(i, n)], c = P[ib];
  const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
  const l1 = Math.hypot(ux, uz), l2 = Math.hypot(vx, vz);
  if (l1 < 1e-6 || l2 < 1e-6) return 0;
  return Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) / ((l1 + l2) / 2);
}

/** Catmull-Rom through evenly spaced points, `sub` samples per segment (closed loop). Carries any numeric fields (y, bank) along. Fine index = coarse * sub + k. */
export function catmullClosed<T extends PathPt>(P: T[], sub: number): T[] {
  const n = P.length, out: T[] = [];
  const keys = Object.keys(P[0]).filter((k) => typeof (P[0] as unknown as Record<string, unknown>)[k] === 'number') as (keyof T)[];
  for (let i = 0; i < n; i++) {
    const p0 = P[wrap(i - 1, n)], p1 = P[i], p2 = P[wrap(i + 1, n)], p3 = P[wrap(i + 2, n)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub, t2 = t * t, t3 = t2 * t;
      const q = { ...p1 } as T;
      for (const k of keys) {
        const a = p0[k] as unknown as number, b = p1[k] as unknown as number, c = p2[k] as unknown as number, d = p3[k] as unknown as number;
        const lin = k === 'x' || k === 'z';
        (q as unknown as Record<string, number>)[k as string] = lin
          ? 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
          : b + (c - b) * t;                                                    // heights and bank: linear, as the road's own surface between its points
      }
      out.push(q);
    }
  }
  return out;
}

/**
 * Merge kerb spans: one list per side, overlapping or near (gap <= `join` points) runs joined, runs shorter than `minLen` points dropped.
 * Spans are fine-path indices; on a closed path they may run past n (they wrap).
 */
export function mergeSpans(spans: KerbSpan[], n: number, closed: boolean, join: number, minLen: number): KerbSpan[] {
  const out: KerbSpan[] = [];
  for (const side of [1, -1] as const) {
    const mark = new Uint8Array(n);
    for (const s of spans) if (s.side === side) for (let i = s.from; i <= s.to; i++) { const w = closed ? wrap(i, n) : i; if (w >= 0 && w < n) mark[w] = 1; }
    // close small gaps
    if (join > 0) {
      let i = 0;
      const lim = closed ? n * 2 : n;
      while (i < lim) {
        if (mark[wrap(i, n)] && !mark[wrap(i + 1, n)]) {
          let g = 1; while (g <= join && !mark[wrap(i + g, n)] && (closed || i + g < n)) g++;
          if (g <= join && (closed || i + g < n)) for (let k = 1; k < g; k++) mark[wrap(i + k, n)] = 1;
          i += g;
        } else i++;
      }
    }
    if (mark.every((v) => v === 1)) { out.push({ side, from: 0, to: closed ? n : n - 1 }); continue; }
    // runs; on a closed path start the scan at a gap so a run across index 0 stays whole
    let start = 0;
    if (closed) while (mark[start]) start++;
    let i = 0;
    while (i < n) {
      const w = wrap(start + i, n);
      if (!mark[w]) { i++; continue; }
      let j = i; while (j + 1 < n && mark[wrap(start + j + 1, n)]) j++;
      if (j - i + 1 >= minLen) out.push({ side, from: start + i, to: start + j });
      i = j + 1;
    }
  }
  return out;
}

/**
 * One kerb strip along fine path P from span.from to span.to, between lateral offsets `edge` (at the road's edge, the kerb's full length) and `inner`
 * (toward the racing line; eased in over `taper` m at each end). Offsets are positive toward span.side's normal. `yAt(i, x, z, o)` gives the strip's height.
 * The stripe cycle (`tile` m) is fitted to a whole number over the run so it starts and ends on a full block; u = 0 inner .. 1 edge, v by arc length.
 */
export function kerbStrip(P: PathPt[], closed: boolean, span: KerbSpan, inner: number, edge: number, tile: number, taper: number,
  yAt: (i: number, x: number, z: number, o: number) => number, into?: KerbGeo): KerbGeo {
  const g = into ?? { pos: [], uv: [], idx: [] };
  const n = P.length, ids: number[] = [];
  for (let i = span.from; i <= span.to; i++) ids.push(closed ? wrap(i, n) : i);
  if (ids.length < 2) return g;
  const cum = [0];
  for (let k = 1; k < ids.length; k++) cum.push(cum[k - 1] + Math.hypot(P[ids[k]].x - P[ids[k - 1]].x, P[ids[k]].z - P[ids[k - 1]].z));
  const L = cum[cum.length - 1];
  if (L < 0.5) return g;
  const cycles = Math.max(1, Math.round(L / tile)), tl = L / cycles;
  const base = g.pos.length / 3, side = span.side;
  for (let k = 0; k < ids.length; k++) {
    const i = ids[k], p = P[i], [tx, tz] = tangentAt(P, i, closed);
    const nx = -tz * side, nz = tx * side;
    const ease = taper > 0 ? Math.min(1, cum[k] / taper, (L - cum[k]) / taper) : 1;
    const e = Math.max(0, ease), w = e * e * (3 - 2 * e);
    const oi = edge + (inner - edge) * Math.max(0.12, w);                  // a sliver at the very end, not a zero-area triangle
    const ix = p.x + nx * oi, iz = p.z + nz * oi, ox = p.x + nx * edge, oz = p.z + nz * edge;
    g.pos.push(ix, yAt(i, ix, iz, oi), iz, ox, yAt(i, ox, oz, edge), oz);
    const v = cum[k] / tl;
    g.uv.push(0, v, 1, v);
  }
  for (let k = 0; k < ids.length - 1; k++) {
    const a = base + k * 2;
    // wound so the face points up on either side of the road
    if (side > 0) g.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else g.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  return g;
}

/**
 * The kerb spans of a circuit's named corners on a fine path: from the corner's nearest point, along the bend while it is tighter than `minCurv` (1/m), up
 * to `maxHalf` m each way, plus `runOut` m. The kerb goes on the inside of the bend (the side it turns toward), merged per side.
 */
export function cornerSpans(P: PathPt[], closed: boolean, corners: { x: number; z: number; turn?: number }[], opt: { step: number; minCurv: number; maxHalf: number; runOut: number; minHalf: number; k: number }): KerbSpan[] {
  const n = P.length, spans: KerbSpan[] = [];
  const maxK = Math.round(opt.maxHalf / opt.step), runK = Math.round(opt.runOut / opt.step), minK = Math.round(opt.minHalf / opt.step);
  const kc = (i: number): number => curvatureAt(P, closed ? wrap(i, n) : Math.max(0, Math.min(n - 1, i)), opt.k, closed);
  for (const cn of corners) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = (P[i].x - cn.x) ** 2 + (P[i].z - cn.z) ** 2; if (d < bd) { bd = d; bi = i; } }
    // the bend's peak near the named point (the name can sit a little off the apex)
    let pk = bi, pc = Math.abs(kc(bi));
    for (let d = -minK; d <= minK; d++) { const c = Math.abs(kc(bi + d)); if (c > pc) { pc = c; pk = bi + d; } }
    const sgn = Math.sign(kc(pk)) || Math.sign(cn.turn ?? 0) || 1;
    let a = 0, b = 0;
    while (a < maxK && kc(pk - a - 1) * sgn > opt.minCurv) a++;
    while (b < maxK && kc(pk + b + 1) * sgn > opt.minCurv) b++;
    a = Math.max(a, minK) + runK; b = Math.max(b, minK) + runK;
    let from = pk - a, to = pk + b;
    if (!closed) { from = Math.max(0, from); to = Math.min(n - 1, to); }
    spans.push({ side: sgn > 0 ? 1 : -1, from, to });
  }
  return spans;
}
