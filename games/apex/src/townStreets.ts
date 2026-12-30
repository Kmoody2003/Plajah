import { groundMeshMaterial } from './tsl/groundSurf';
import { tunnelRenderCfg } from './tunnelKit';
import * as THREE from 'three';
import type { CountryScenes, Pt } from './countryScenes';
import { loadPbr1K } from './roadpbr';

/**
 * Curbs and sidewalks for the town streets (the subdivisions in user_streets.json), laid out the way a suburban street is built:
 *   carriageway | 15 cm curb (20 cm top) | grass tree lawn | 1.5 m concrete sidewalk | front yards
 * - At a junction the bigger street (or, between equals, the first) owns the corner: its sidewalk runs on to the cross street's curb, where the curb is cut for a ramp,
 *   and the cross street's sidewalk stops where it meets it, so the two walks join in an L like a real corner.
 * - The curb drops (a curb cut) at every driveway and at every ramp, and stops where another road begins.
 * - Nothing is laid where the street mask already paints a downtown sidewalk, on bridge decks, or over water.
 * One mesh for the walks and one for the curbs, whatever the number of streets.
 */
const CURB_H = 0.15, CURB_TOP = 0.2, WALK = 1.5, STEP = 4, CORNER_R = 4.5;     // a residential corner: 4.5 m curb radius
/** a walk sits on its ground: it stands at most this far off the grass either side (the step is closed by the slab's own concrete edge); more, and the
 *  ground there is a bank, where a town builds no sidewalk. Shorter pieces than MIN_WALK / MIN_CURB (what the junctions and drives leave between them) are
 *  not laid: a scrap of walk alone in a lawn is not a sidewalk. */
const WALK_STEP = 0.4, MIN_WALK = 6, MIN_CURB = 3;     // 6 samples: 20 m of walk at the least

interface Run { line: Pt[]; ys: number[]; half: number; town: boolean; lawn: number; cum: number[] }

/** one 700 m piece of walk (kind 0) or curb (kind 1) */
export interface WalkPiece { kind: number; pos: number[]; uv?: number[]; idx: number[] }
export interface TownWalks { group: THREE.Group; near: (x: number, z: number, r: number) => boolean; /** what a compiled level keeps */ pieces: WalkPiece[]; points: number[] }
/** the town's walks: made here piece by piece, or brought in by the level loader */
export function townWalksGroup(points: ArrayLike<number>): { group: THREE.Group; near: TownWalks['near']; put: (kind: number, g: THREE.BufferGeometry) => void } {
  const group = new THREE.Group(); group.name = 'town-sidewalks'; const mats: (THREE.Material | undefined)[] = [];
  const material = (kind: number): THREE.Material => {
    if (kind === 1) return tunnelRenderCfg.node ? groundMeshMaterial('kerb', THREE.DoubleSide) : new THREE.MeshStandardMaterial({ color: 0xbdbab2, roughness: 0.85, side: THREE.DoubleSide });
    const own = tunnelRenderCfg.node ? groundMeshMaterial('walk') : null; if (own) { own.polygonOffset = true; own.polygonOffsetFactor = -3; own.polygonOffsetUnits = -6; return own; }
    return new THREE.MeshStandardMaterial({
      map: loadPbr1K('ground_concrete_sidewalk.png', true, 0xd6d3cc, 512), normalMap: loadPbr1K('ground_concrete_sidewalk_normal.png', false, 0x8080ff, 512), color: 0xd6d3cc, roughness: 0.9,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    });
  };
  const put = (kind: number, g: THREE.BufferGeometry): void => { const m = new THREE.Mesh(g, mats[kind] ??= material(kind)); m.receiveShadow = true; m.name = kind === 0 ? 'town-walks' : 'town-curbs'; group.add(m); };
  // keep street trees and props off the walks
  const WC = 16, wg = new Map<number, number[]>();
  for (let i = 0; i < points.length; i += 2) { const k = Math.floor(points[i] / WC) * 100003 + Math.floor(points[i + 1] / WC); (wg.get(k) ?? (wg.set(k, []), wg.get(k)!)).push(points[i], points[i + 1]); }
  const near = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / WC), cz = Math.floor(z / WC), rr = (r + 1.0) ** 2;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const a = wg.get((cx + i) * 100003 + cz + k); if (a) for (let n = 0; n < a.length; n += 2) if ((a[n] - x) ** 2 + (a[n + 1] - z) ** 2 < rr) return true; }
    return false;
  };
  return { group, near, put };
}

export function buildTownSidewalks(
  cs: Pick<CountryScenes, 'pavedRuns' | 'driveMouths'>,
  o: { ground: (x: number, z: number) => number; painted?: (x: number, z: number) => boolean; water?: (x: number, z: number) => boolean; extra?: { line: Pt[]; half: number }[] },
): TownWalks {
  // resample every run at 2 m so cuts and ends land where they should
  const dens = (line: Pt[], ys: number[]): { line: Pt[]; ys: number[] } => {
    const L: Pt[] = [], Y: number[] = [];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
      for (let k = 0; k < n; k++) { const t = k / n; L.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }); Y.push(ys[i] + (ys[i + 1] - ys[i]) * t); }
    }
    L.push(line[line.length - 1]); Y.push(ys[ys.length - 1]);
    return { line: L, ys: Y };
  };
  const runs: Run[] = [];
  for (const r of cs.pavedRuns) {
    const d = dens(r.line, r.ys), cum = [0];
    for (let i = 1; i < d.line.length; i++) cum.push(cum[i - 1] + Math.hypot(d.line[i].x - d.line[i - 1].x, d.line[i].z - d.line[i - 1].z));
    runs.push({ line: d.line, ys: d.ys, half: r.half, town: r.town, lawn: r.half >= 4.6 ? 1.4 : 2.2, cum });
  }
  for (const e of o.extra ?? []) { const d = dens(e.line, e.line.map(() => 0)); runs.push({ line: d.line, ys: d.ys, half: e.half, town: false, lawn: 0, cum: [] }); }
  // segment hash over every road, for "how far is this point from road q"
  const C = 32, seg = new Map<number, number[]>();     // [run, i] pairs
  runs.forEach((r, ri) => {
    for (let i = 0; i < r.line.length - 1; i++) {
      const a = r.line[i], b = r.line[i + 1], pad = r.half + 8;
      for (let gx = Math.floor((Math.min(a.x, b.x) - pad) / C); gx <= Math.floor((Math.max(a.x, b.x) + pad) / C); gx++)
        for (let gz = Math.floor((Math.min(a.z, b.z) - pad) / C); gz <= Math.floor((Math.max(a.z, b.z) + pad) / C); gz++) { const k = gx * 100003 + gz; let l = seg.get(k); if (!l) { l = []; seg.set(k, l); } l.push(ri, i); }
    }
  });
  /** for each other road within reach of (x, z): its index and the distance to its centreline */
  const others = (x: number, z: number, self: number, out: Map<number, number>): Map<number, number> => {
    out.clear();
    const l = seg.get(Math.floor(x / C) * 100003 + Math.floor(z / C)); if (!l) return out;
    for (let k = 0; k < l.length; k += 2) {
      const ri = l[k]; if (ri === self) continue;
      const r = runs[ri], a = r.line[l[k + 1]], b = r.line[l[k + 1] + 1];
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z), was = out.get(ri);
      if (was === undefined || d < was) out.set(ri, d);
    }
    return out;
  };
  // driveway mouths in a hash
  const MC = 8, mouths = new Map<number, Pt[]>();
  for (const m of cs.driveMouths) { const k = Math.floor(m.x / MC) * 100003 + Math.floor(m.z / MC); (mouths.get(k) ?? (mouths.set(k, []), mouths.get(k)!)).push(m); }
  const nearMouth = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / MC), cz = Math.floor(z / MC);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const m of mouths.get((cx + i) * 100003 + cz + k) ?? []) if ((m.x - x) ** 2 + (m.z - z) ** 2 < r * r) return true;
    return false;
  };
  const owns = (a: number, b: number): boolean => runs[a].half > runs[b].half + 0.3 || (Math.abs(runs[a].half - runs[b].half) <= 0.3 && a < b);

  const wPos: number[] = [], wUv: number[] = [], wIdx: number[] = [];
  const cPos: number[] = [], cIdx: number[] = [];
  const quadC = (a: number[], b: number[], c: number[], d: number[]): void => { const n = cPos.length / 3; cPos.push(...a, ...b, ...c, ...d); cIdx.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  const walkPts: number[] = [];
  const tmp = new Map<number, number>();
  let walkM = 0, curbM = 0;
  runs.forEach((r, ri) => {
    if (!r.town) return;
    const n = r.line.length;
    // a cul-de-sac bulb or a loop: no sidewalk on the inside (the island)
    const closed = Math.hypot(r.line[0].x - r.line[n - 1].x, r.line[0].z - r.line[n - 1].z) < r.half * 4 && r.cum[n - 1] < 600;
    let inner = 0;
    if (closed) {
      const cx = r.line.reduce((a, p) => a + p.x, 0) / n, cz = r.line.reduce((a, p) => a + p.z, 0) / n;
      let vote = 0;
      for (let i = 1; i < n - 1; i++) { const dx = r.line[i + 1].x - r.line[i - 1].x, dz = r.line[i + 1].z - r.line[i - 1].z; vote += Math.sign(-dz * (cx - r.line[i].x) + dx * (cz - r.line[i].z)); }
      inner = vote > 0 ? 1 : -1;                                       // the side whose normal points at the centre
    }
    for (const side of [-1, 1]) {
      if (side === inner) continue;
      const o0 = r.half + CURB_TOP + r.lawn, o1 = o0 + WALK;      // sidewalk band, from the centreline
      // the walk is laid a run at a time: each sample's two edges, the ground under them, and the distance along the street
      let wRun: { A: number[]; B: number[]; gA: number; gB: number; s: number }[] = [];
      let cRun: number[][] = [];
      const flushWalk = (): void => {
        if (wRun.length >= MIN_WALK) {
          for (let k = 1; k < wRun.length; k++) {
            const P = wRun[k - 1], Q = wRun[k], b0 = wPos.length / 3;
            wPos.push(...P.A, ...P.B, ...Q.A, ...Q.B);
            wUv.push(0, P.s, 1, P.s, 0, Q.s, 1, Q.s);
            wIdx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
            if (side < 0) { const t = wIdx.length - 6; [wIdx[t + 1], wIdx[t + 2]] = [wIdx[t + 2], wIdx[t + 1]]; [wIdx[t + 4], wIdx[t + 5]] = [wIdx[t + 5], wIdx[t + 4]]; }
            // the slab's edges, down to the grass each side (a sidewalk is a 10 cm slab: where the lawn is lower its edge shows, it does not float)
            for (const [e, g] of [['A', 'gA'], ['B', 'gB']] as const) {
              const p0 = P[e], q0 = Q[e], gp = Math.min(P[g], p0[1] - 0.1), gq = Math.min(Q[g], q0[1] - 0.1);
              const n = cPos.length / 3;
              cPos.push(p0[0], p0[1], p0[2], q0[0], q0[1], q0[2], q0[0], gq, q0[2], p0[0], gp, p0[2]);
              cIdx.push(n, n + 1, n + 2, n, n + 2, n + 3);
            }
            walkM += STEP;
          }
          // and its two ends
          for (const E of [wRun[0], wRun[wRun.length - 1]]) {
            const n = cPos.length / 3;
            cPos.push(E.A[0], E.A[1], E.A[2], E.B[0], E.B[1], E.B[2], E.B[0], Math.min(E.gB, E.B[1] - 0.1), E.B[2], E.A[0], Math.min(E.gA, E.A[1] - 0.1), E.A[2]);
            cIdx.push(n, n + 1, n + 2, n, n + 2, n + 3);
          }
        }
        wRun = [];
      };
      const flushCurb = (): void => {
        if (cRun.length >= MIN_CURB) {
          const P = (k: number, arr: number[]): number[] => arr.slice(k * 3, k * 3 + 3);
          for (let k = 1; k < cRun.length; k++) {
            const prev = cRun[k - 1], cur = cRun[k];
            const face = (a0: number, a1: number): void => { if (side > 0) quadC(P(a0, prev), P(a0, cur), P(a1, cur), P(a1, prev)); else quadC(P(a0, prev), P(a1, prev), P(a1, cur), P(a0, cur)); };
            face(0, 1); face(1, 2); face(2, 3);
            curbM += STEP;
          }
          // the curb's ends: the stone stops square, its end face closed
          for (const [E, sgn] of [[cRun[0], 1], [cRun[cRun.length - 1], -1]] as [number[], number][]) { if (side * sgn > 0) quadC(P(0, E), P(3, E), P(2, E), P(1, E)); else quadC(P(0, E), P(1, E), P(2, E), P(3, E)); }
        }
        cRun = [];
      };
      for (let i = 0; i < n; i++) {
        const p = r.line[i], pa = r.line[Math.max(0, i - 1)], pb = r.line[Math.min(n - 1, i + 1)];
        let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const nx = -dz * side, nz = dx * side, y = r.ys[i];
        const gy = o.ground(p.x, p.z);
        const deck = y - gy > 0.6;                                          // a bridge or causeway deck: no sidewalk
        // ---- sidewalk sample ----
        const wx = p.x + nx * (o0 + WALK / 2), wz = p.z + nz * (o0 + WALK / 2);
        let walk = !deck && !(o.water?.(wx, wz)) && !(o.painted?.(wx, wz));
        if (walk) for (const [q, d] of others(wx, wz, ri, tmp)) {
          const R = runs[q];
          if (d < R.half + CURB_TOP + 0.1) { walk = false; break; }                                         // in the other road
          if (R.lawn && !owns(ri, q) && d < R.half + CURB_TOP + R.lawn + WALK + 0.2) { walk = false; break; }  // the corner belongs to the cross street's walk
        }
        if (walk) {
          const gA = o.ground(p.x + nx * o0, p.z + nz * o0), gB = o.ground(p.x + nx * o1, p.z + nz * o1);
          // Civil-engineered sidewalk cross-slope cap: keep walk within realistic bounds of curb & max 8% transverse tilt
          const ya = Math.max(y + 0.02, Math.min(y + 0.65, gA + 0.07));
          const yb = Math.max(ya - 0.14, Math.min(ya + 0.14, gB + 0.07));
          if (Math.abs(ya - gA) > WALK_STEP || Math.abs(yb - gB) > WALK_STEP) walk = false;     // on a bank: no walk
          else {
            wRun.push({ A: [p.x + nx * o0, ya, p.z + nz * o0], B: [p.x + nx * o1, yb, p.z + nz * o1], gA: gA - 0.05, gB: gB - 0.05, s: r.cum[i] / 1.5 });
            if (i % 3 === 0) walkPts.push(wx, wz);
          }
        }
        if (!walk) flushWalk();
        // ---- curb sample ----
        const cx = p.x + nx * r.half, cz = p.z + nz * r.half;
        let curb = !deck && !(o.water?.(cx, cz)) && !(o.painted?.(cx, cz)) && !nearMouth(cx, cz, 2.4);
        if (curb) for (const [q, d] of others(cx, cz, ri, tmp)) {
          const R = runs[q];
          if (d < R.half + (R.town && r.town ? CORNER_R : 0.6)) { curb = false; break; }                  // the mouth of another road (or the start of the corner arc)
          if (R.lawn && owns(q, ri) && d > R.half + CURB_TOP + R.lawn - 0.3 && d < R.half + CURB_TOP + R.lawn + WALK + 0.3) { curb = false; break; }   // a ramp: the cross street's walk lands here
        }
        if (curb) {
          const base = [cx, y, cz], top = [cx, y + CURB_H, cz], back = [cx + nx * CURB_TOP, y + CURB_H, cz + nz * CURB_TOP];
          const gyb = o.ground(cx + nx * (CURB_TOP + 0.05), cz + nz * (CURB_TOP + 0.05)) + 0.02, foot = [cx + nx * CURB_TOP, Math.min(gyb, y + CURB_H - 0.02), cz + nz * CURB_TOP];
          cRun.push([...base, ...top, ...back, ...foot]);
        } else flushCurb();
      }
      flushWalk(); flushCurb();
    }
  });
  // ---- corner arcs: between each pair of neighbouring arms of two town streets at a junction, a curb of radius CORNER_R tangent to both curb lines ----
  let corners = 0;
  /** nearest point on run k's centre line */
  const proj = (k: number, pt: Pt): Pt => {
    const L = runs[k].line; let best = pt, bd = 1e18;
    for (let m = 0; m < L.length - 1; m++) {
      const a = L[m], b = L[m + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / l2));
      const x = a.x + dx * t, z = a.z + dz * t, dd = (x - pt.x) ** 2 + (z - pt.z) ** 2;
      if (dd < bd) { bd = dd; best = { x, z }; }
    }
    return best;
  };
  {
    const towns = runs.map((r, i) => (r.town ? i : -1)).filter((i) => i >= 0);
    const seenJ: Pt[] = [];
    const tmp2 = new Map<number, number>(), tmp3 = new Map<number, number>();
    for (const ri of towns) {
      const r = runs[ri];
      for (let i = 0; i < r.line.length; i++) {
        const p0 = r.line[i];
        for (const [q, d] of [...others(p0.x, p0.z, ri, tmp2)]) {
          const R = runs[q]; if (!R.town || d > 2.2) continue;           // this sample is near the other street's centre line: a junction
          // the exact crossing: project back and forth between the two centre lines
          let p = { x: p0.x, z: p0.z };
          for (let it = 0; it < 4; it++) p = proj(ri, proj(q, p));
          if (seenJ.some((J) => Math.hypot(J.x - p.x, J.z - p.z) < 10)) continue;
          seenJ.push({ x: p.x, z: p.z });
          // the arms: each street, both ways from the junction, 14 m out
          const arms: { ux: number; uz: number; half: number; run: number }[] = [];
          for (const k of [ri, q]) {
            const L = runs[k].line;
            let bi = 0, bd = 1e18; for (let m = 0; m < L.length; m++) { const dd = (L[m].x - p.x) ** 2 + (L[m].z - p.z) ** 2; if (dd < bd) { bd = dd; bi = m; } }
            for (const dir of [-7, 7]) {
              const m = bi + dir; if (m < 0 || m >= L.length) continue;
              const dx = L[m].x - p.x, dz = L[m].z - p.z, l = Math.hypot(dx, dz); if (l < 8) continue;
              arms.push({ ux: dx / l, uz: dz / l, half: runs[k].half, run: k });
            }
          }
          if (arms.length < 2) continue;
          arms.sort((a, b) => Math.atan2(a.uz, a.ux) - Math.atan2(b.uz, b.ux));
          for (let a = 0; a < arms.length; a++) {
            const A = arms[a], B = arms[(a + 1) % arms.length];
            if (A.run === B.run) continue;
            const cos = A.ux * B.ux + A.uz * B.uz, th = Math.acos(Math.max(-1, Math.min(1, cos)));
            const cross = A.ux * B.uz - A.uz * B.ux;
            if (cross <= 0 || th < 0.45 || th > 2.7) continue;            // B must be the next arm anticlockwise, and the wedge a real corner
            const sn = Math.sin(th), ca = (B.half + CORNER_R) / sn, cb = (A.half + CORNER_R) / sn;      // the curb face is the road edge (half), CORNER_R from the centre
            const cx = p.x + A.ux * ca + B.ux * cb, cz = p.z + A.uz * ca + B.uz * cb;     // the arc's centre, inside the wedge
            // tangent points on each curb face line
            const fa = (cx - p.x) * A.ux + (cz - p.z) * A.uz, fb = (cx - p.x) * B.ux + (cz - p.z) * B.uz;
            const ta = { x: p.x + A.ux * fa, z: p.z + A.uz * fa }, tb = { x: p.x + B.ux * fb, z: p.z + B.uz * fb };
            let a0 = Math.atan2(ta.z - cz, ta.x - cx), a1 = Math.atan2(tb.z - cz, tb.x - cx);
            let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
            const rr = CORNER_R, n = Math.max(3, Math.ceil(Math.abs(da) * rr / 0.8));
            let prev: number[] | null = null;
            for (let k = 0; k <= n; k++) {
              const ang = a0 + (da * k) / n, ex = cx + Math.cos(ang) * rr, ez = cz + Math.sin(ang) * rr;     // the curb face, on the road side
              const ox = Math.cos(ang), oz = Math.sin(ang);                   // pointing away from the centre = into the road; the top runs toward the centre
              // the ramp: where either street's sidewalk lands on the arc, the curb is cut
              let cut = false;
              for (const [qq, dd] of others(ex, ez, -1, tmp3)) { const W = runs[qq]; if (W.lawn && (qq === A.run || qq === B.run) && dd > W.half + CURB_TOP + W.lawn - 0.3 && dd < W.half + CURB_TOP + W.lawn + WALK + 0.3) { cut = true; break; } }
              if (cut || o.water?.(ex, ez)) { prev = null; continue; }
              const y = o.ground(ex, ez) + 0.1;
              const base = [ex, y, ez], top = [ex, y + CURB_H, ez], back = [ex - ox * CURB_TOP, y + CURB_H, ez - oz * CURB_TOP];
              const foot = [ex - ox * CURB_TOP, Math.min(o.ground(ex - ox * (CURB_TOP + 0.05), ez - oz * (CURB_TOP + 0.05)) + 0.02, y + CURB_H - 0.02), ez - oz * CURB_TOP];
              const cur = [...base, ...top, ...back, ...foot];
              if (prev) { const P = (kk: number, arr: number[]): number[] => arr.slice(kk * 3, kk * 3 + 3); for (const [s0, s1] of [[0, 1], [1, 2], [2, 3]]) quadC(P(s0, prev), P(s0, cur), P(s1, cur), P(s1, prev)); }
              prev = cur;
            }
            corners++;
          }
        }
      }
    }
  }
  const pieces: WalkPiece[] = [];
  const emitSpatialCells = (pos: number[], uv: number[] | null, idx: number[], kind: number, cell = 700): void => {
    const cells = new Map<string, { pos: number[]; uv: number[]; idx: number[]; map: Map<number, number> }>();
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
      const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
      const key = `${Math.floor(cx / cell)},${Math.floor(cz / cell)}`;
      let b = cells.get(key);
      if (!b) { b = { pos: [], uv: [], idx: [], map: new Map() }; cells.set(key, b); }
      for (const vi of [i0, i1, i2]) {
        let ni = b.map.get(vi);
        if (ni === undefined) {
          ni = b.pos.length / 3;
          b.map.set(vi, ni);
          b.pos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
          if (uv) b.uv.push(uv[vi * 2], uv[vi * 2 + 1]);
        }
        b.idx.push(ni);
      }
    }
    for (const b of cells.values()) pieces.push({ kind, pos: b.pos, uv: uv ? b.uv : undefined, idx: b.idx });
  };
  if (wPos.length) emitSpatialCells(wPos, wUv, wIdx, 0);
  if (cPos.length) emitSpatialCells(cPos, null, cIdx, 1);
  console.log('town sidewalks', Math.round(walkM / 1000), 'km of walk,', Math.round(curbM / 1000), 'km of curb,', corners, 'corner arcs');
  const { group, near, put } = townWalksGroup(walkPts);
  for (const b of pieces) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); if (b.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setIndex(b.idx); g.computeVertexNormals(); put(b.kind, g);
  }
  return { group, near, pieces, points: walkPts };
}
