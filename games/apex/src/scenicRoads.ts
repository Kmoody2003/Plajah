// Scenic roads (tools/design_scenic_roads.py → region/scenic_roads.json): the festival's designed driving roads (Kettle Pass first). Each road comes with its plan
// (every 4 m), its vertical profile and its banking. Here the ground is graded to the banked road surface, and the road is built: carriageway, gravel shoulders,
// edge and centre lines, guardrails on the outside of tight bends and where the road stands on fill, and piers where it crosses a hollow on a viaduct.
import * as THREE from 'three';
import { asGroundPaint } from '../../../playkit/render/groundPaint';
import { GRID } from './grid';
import { mat as kitMat } from './library/kit';
import { dirtStones, layDirt, type DirtStation } from './dirtRoad';
import { makeDirtRoadMaterial, makeShoulderMaterial } from './shoulderMaterial';
import { layRailRuns, type InsideRoad, type RailPoint } from './civil/guardrail';
import { inTunnelTube } from './tunnelKit';

export interface ScenicRoad { name: string; surface: 'paved' | 'gravel'; half: number; speed: number; xz: number[][]; y: number[]; bank: number[];
  /** a road in a built place, not a country pass: 'street' (kerbs and footways: src/streetDistricts.ts), 'park' (a park's drive: grass to its edge), 'track'
   *  (a permanent race track: src/lumina/trackDressing.ts builds its verges and walls). None of them gets a gravel shoulder or bend guardrails */
  civic?: 'street' | 'park' | 'track';
  /** pavement only (a corner's or a taper's fill under the roads that meet there): no lines, name, verge or traffic */
  patch?: boolean }

/** where a country road's end `e` (its next point `q`) meets a scenic road: that road's surface height there, and, when the country road carries on from the
 *  scenic road's own end, where this road should start (just past that end, so the pavements overlap) and the climb per metre going on away from it. null = it meets none. */
export function scenicTie(roads: ScenicRoad[], e: number[], q: number[]): { y: number; slope?: number; at?: [number, number] } | null {
  const LIFT = 0.18, dl = Math.hypot(q[0] - e[0], q[1] - e[1]) || 1, dx = (q[0] - e[0]) / dl, dz = (q[1] - e[1]) / dl;
  for (const r of roads) for (const [i, j] of [[0, 1], [r.xz.length - 1, r.xz.length - 2]]) {
    const a = r.xz[i], b = r.xz[j]; if (!a || !b || Math.hypot(a[0] - e[0], a[1] - e[1]) > 14) continue;
    const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    const c = ((a[0] - b[0]) * dx + (a[1] - b[1]) * dz) / l;
    // run on past the end, along this road and at its slope, far enough that its square end covers the wedge the bend opens at the outside corner
    if (c > 0.6) { const past = (r.half + 0.6) * Math.sqrt(Math.max(0, 1 - c * c)) + 0.3, slope = (r.y[i] - r.y[j]) / l; return { y: r.y[i] + LIFT - slope * past, slope, at: [a[0] - dx * past, a[1] - dz * past] }; }
  }
  let best: { y: number } | null = null, bd = Infinity;
  for (const r of roads) for (let i = 0; i + 1 < r.xz.length; i++) {
    const a = r.xz[i], b = r.xz[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((e[0] - a[0]) * ex + (e[1] - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    const d = Math.hypot(a[0] + ex * t - e[0], a[1] + ez * t - e[1]);
    if (d < bd && d < r.half + 1.5) { bd = d; best = { y: r.y[i] + (r.y[i + 1] - r.y[i]) * t + LIFT }; }
  }
  return best;
}

/** the designed surface of the scenic road through (x, z), for laying the railway before the roads' earthworks are in the ground */
export function scenicSurfaceY(roads: ScenicRoad[], x: number, z: number): number | undefined {
  let bd = 12, y: number | undefined;
  for (const r of roads) for (let i = 0; i + 1 < r.xz.length; i++) {
    const a = r.xz[i], b = r.xz[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))), d = Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
    if (d < bd) { bd = d; y = r.y[i] + (r.y[i + 1] - r.y[i]) * t; }
  }
  return y;
}

/** how far the ground lies under a road's design line, `d` metres from its middle: a country road stands on a formation; a street's ground comes up to its footways,
 *  a park drive's and a race track's to its edge */
const under = (r: ScenicRoad, d: number): number => !r.civic ? 0.44 : d < r.half + 4 ? 0.14 : r.civic === 'street' ? -0.24 : r.civic === 'park' ? -0.06 : -0.02;
const SHOULDER = 1.6, BLEND = 14, MAX_FILL = 8, MAX_CUT = 115;
/** side slope run per metre of height (the smoothstep's steepest pitch is 1.5x the mean): fill 1:4 at its steepest (a car that leaves the road drives back
 *  up it; the game pushes a car back down anything over ~1:3), cut ~1:1.25 (a car in a cut rolls back down onto the road) */
const FILL_RUN = 6, CUT_RUN = 1.45;              // deep mountain rock cuts (Escarpment Stair & Glacier Pass) cut cleanly all the way down to roadbed level

/** left normal (the side the road turns to when the curvature is positive) */
function frames(r: ScenicRoad): { nx: number[]; nz: number[] } {
  const nx: number[] = [], nz: number[] = [];
  for (let i = 0; i < r.xz.length; i++) {
    const a = r.xz[Math.max(0, i - 1)], b = r.xz[Math.min(r.xz.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    nx.push(-dz / l); nz.push(dx / l);
  }
  return { nx, nz };
}
/** the road surface height at lateral offset s (along the left normal): the inside of a bend is low */
const surf = (r: ScenicRoad, i: number, s: number): number => r.y[i] - s * Math.tan(r.bank[i]);

/** which of two meeting roads keeps its shape: a permanent track, then the wider road; a course's paved corner patch follows every road */
const roadRank = (r: ScenicRoad): number => (r.patch ? 100 : r.civic === 'track' ? -100 : -r.half);
/** every paved carriageway's segments in 24 m cells: [road, segment, …] */
function roadCells(roads: ScenicRoad[]): (x: number, z: number) => number[] | undefined {
  const C = 24, h = new Map<number, number[]>(), key = (x: number, z: number): number => (Math.floor(x / C) + 4096) * 8192 + Math.floor(z / C) + 4096;
  roads.forEach((r, k) => { if (r.surface !== 'paved') return; for (let i = 0; i + 1 < r.xz.length; i++) {
    const a = r.xz[i], b = r.xz[i + 1], m = r.half, x0 = Math.floor((Math.min(a[0], b[0]) - m) / C), x1 = Math.floor((Math.max(a[0], b[0]) + m) / C), z0 = Math.floor((Math.min(a[1], b[1]) - m) / C), z1 = Math.floor((Math.max(a[1], b[1]) + m) / C);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const q = key(x * C, z * C), l = h.get(q); if (l) l.push(k, i); else h.set(q, [k, i]); }
  } });
  return (x, z) => h.get(key(x, z));
}
/**
 * Junctions warped the way a civil engineer grades them: over its last 24 m a side street (or a corner patch) turns its flat cross-section into the slope of
 * the road it meets, and takes that road's level. Changes y and bank of the lesser roads; call it once, before anything is graded or laid from them.
 */
export function warpJunctions(roads: ScenicRoad[], reach = 24): number {
  const cells = roadCells(roads), order = roads.map((_, k) => k).sort((a, b) => roadRank(roads[a]) - roadRank(roads[b]) || a - b), place = new Array<number>(roads.length); order.forEach((k, i) => { place[k] = i; });
  let warped = 0;
  // vertical curves first: a street's grade changes over about 20 m, not from one point to the next (a hump or a dip at the mouth of a side street)
  for (const r of roads) {
    if (r.surface !== 'paved' || r.patch || !r.civic || r.civic === 'track') continue;
    const y = r.y.slice(), n = y.length, S = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]));
    for (let i = 0; i < n; i++) { const R = 10, m = Math.min(R, Math.max(4.5, Math.min(S[i], S[n - 1] - S[i]))); let w = 0, v = 0; for (let j = i; j >= 0 && S[i] - S[j] < m; j--) { const e = 1 - (S[i] - S[j]) / m; w += e; v += e * y[j]; } for (let j = i + 1; j < n && S[j] - S[i] < m; j++) { const e = 1 - (S[j] - S[i]) / m; w += e; v += e * y[j]; } r.y[i] = v / w; }
  }
  for (const k of order) {
    const B = roads[k], n = B.xz.length; if (B.surface !== 'paved' || B.civic === 'track' || (!B.civic && !B.patch)) continue;
    const { nx, nz } = frames(B), hit: ([number, number] | null)[] = new Array(n).fill(null), S = [0]; let any = false;
    for (let i = 0; i < n; i++) {
      if (i) S.push(S[i - 1] + Math.hypot(B.xz[i][0] - B.xz[i - 1][0], B.xz[i][1] - B.xz[i - 1][1]));
      const [x, z] = B.xz[i], l = cells(x, z); if (!l) continue; let who = place[k];
      for (let q = 0; q < l.length; q += 2) {
        if (place[l[q]] >= who) continue;
        const r = roads[l[q]], j = l[q + 1], a = r.xz[j], b = r.xz[j + 1], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1, t = ((x - a[0]) * ex + (z - a[1]) * ez) / (L * L); if (t < 0 || t > 1) continue;
        const s = (-ez * (x - a[0]) + ex * (z - a[1])) / L; if (Math.abs(s) > r.half) continue;
        const top = surf(r, j, s) * (1 - t) + surf(r, j + 1, s) * t; if (Math.abs(top - B.y[i]) > 1.3) continue;
        const along = (r.y[j + 1] - r.y[j]) / L, side = -Math.tan(r.bank[j] * (1 - t) + r.bank[j + 1] * t);
        const slope = along * (ex * nx[i] + ez * nz[i]) / L + side * (-ez * nx[i] + ex * nz[i]) / L;                      // that road's slope across this one
        who = place[l[q]]; hit[i] = [top - B.y[i], Math.atan(-slope)]; any = true;
      }
    }
    if (!any) continue; warped++;
    const y0 = B.y.slice(), b0 = B.bank.slice();
    for (let i = 0; i < n; i++) {
      if (hit[i]) { B.y[i] = y0[i] + hit[i]![0]; B.bank[i] = hit[i]![1]; continue; }
      let w = 0, dy = 0, bk = 0;
      for (const d of [-1, 1]) for (let j = i + d; j >= 0 && j < n && Math.abs(S[j] - S[i]) < reach; j += d) if (hit[j]) { const t = Math.abs(S[j] - S[i]) / reach, e = 1 - t * t * (3 - 2 * t); w += e; dy += e * hit[j]![0]; bk += e * hit[j]![1]; break; }
      const m = Math.max(1, w); B.y[i] = y0[i] + dy / m; B.bank[i] = b0[i] * (1 - w / m) + bk / m;
    }
  }
  return warped;
}

/**
 * Where two roads meet, one gives way: a permanent track first, then the wider road; a course's paved corner patch gives way to every road. A road is flat
 * across its width, so a side street laid over a main road on a slope stood up to 0.6 m proud of it on one side. The lesser road's points that lie on the
 * greater one's carriageway take its surface (2 cm under it), and the lesser road ramps to its own level in its next length.
 */
function giveWay(roads: ScenicRoad[], laid: THREE.Mesh[][]): void {
  const cells = roadCells(roads), order = roads.map((_, k) => k).sort((a, b) => roadRank(roads[a]) - roadRank(roads[b]) || a - b), place = new Array<number>(roads.length); order.forEach((k, i) => { place[k] = i; });
  for (const k of order) for (const [part, mesh] of laid[k].entries()) {
    const p = mesh.geometry.getAttribute('position') as THREE.BufferAttribute, lift = roads[k].surface === 'paved' ? 0.18 : 0.12; let moved = false;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), z = p.getZ(v), l = cells(x, z); if (!l) continue;
      let who = place[k], y = 0;
      for (let q = 0; q < l.length; q += 2) {
        if (place[l[q]] >= who) continue;
        const r = roads[l[q]], i = l[q + 1], a = r.xz[i], b = r.xz[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1, t = ((x - a[0]) * ex + (z - a[1]) * ez) / L2;
        if (t < 0 || t > 1) continue;
        const s = (-ez * (x - a[0]) + ex * (z - a[1])) / Math.sqrt(L2); if (Math.abs(s) > r.half) continue;
        const top = surf(r, i, s) * (1 - t) + surf(r, i + 1, s) * t + 0.18; if (Math.abs(top - p.getY(v)) > 1.3) continue;      // over or under it, not at a junction
        who = place[l[q]]; y = top;
      }
      if (who !== place[k]) { p.setY(v, y - (part ? 0.1 : 0.2 - lift)); moved = true; }
    }
    if (moved) { p.needsUpdate = true; mesh.geometry.computeVertexNormals(); }
  }
}

/** carve the scenic roads into the height grid; returns the cells of their flat band (carriageway, shoulder, mesh-cell clearance): the passes after it
 *  (the road grade pass) must leave those alone */
export function carveScenicRoads(heights: Float32Array, W: number, H: number, mpp: number, roads: ScenicRoad[]): Uint8Array {
  return carveScenicRoadsCore(heights, W, H, mpp, roads);
}

/** Browser-friendly async variant of carveScenicRoads that yields every ~25 ms so boot never stalls the main thread. */
export async function carveScenicRoadsAsync(
  heights: Float32Array,
  W: number,
  H: number,
  mpp: number,
  roads: ScenicRoad[],
  yieldFn?: () => Promise<void>,
): Promise<Uint8Array> {
  if (!yieldFn) return carveScenicRoadsCore(heights, W, H, mpp, roads);
  const { fr, full, viaduct, bestD, bestI, bestS, bestR, touched } = initScenicCarve(heights, W, H, mpp, roads);
  let sliceStart = performance.now();
  const halfW = W / 2, halfH = H / 2, ox = GRID.ox, oz = GRID.oz, invMpp = 1 / mpp;
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const { nx, nz } = fr[ri], reach = full[ri] + Math.max(BLEND, MAX_FILL * FILL_RUN, 72), reach2 = reach * reach, rc = Math.ceil(reach * invMpp);
    for (let q = 0; q < r.xz.length; q++) {
      stampScenicPass1Sample(r, ri, q, nx[q], nz[q], reach2, rc, W, H, mpp, invMpp, halfW, halfH, ox, oz, bestD, bestI, bestS, bestR, touched);
      if ((q & 63) === 63 && performance.now() - sliceStart > 26) { await yieldFn(); sliceStart = performance.now(); }
    }
  }
  const flat = applyScenicPass1(heights, roads, full, viaduct, bestD, bestI, bestS, bestR, touched);
  await yieldFn();
  sliceStart = performance.now();
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const { nx, nz } = fr[ri];
    const fBand = full[ri], fBand2 = fBand * fBand, cutReach = fBand + 46, cutReach2 = cutReach * cutReach, rc = Math.ceil(cutReach * invMpp);
    const halfSh = r.half + SHOULDER;
    for (let q = 0; q < r.xz.length; q++) {
      if (viaduct[ri][q]) continue;
      stampScenicPass2Sample(heights, flat, r, q, nx[q], nz[q], fBand, fBand2, cutReach2, halfSh, rc, W, H, mpp, invMpp, halfW, halfH, ox, oz);
      if ((q & 63) === 63 && performance.now() - sliceStart > 26) { await yieldFn(); sliceStart = performance.now(); }
    }
  }
  return flat;
}

function initScenicCarve(heights: Float32Array, W: number, H: number, mpp: number, roads: ScenicRoad[]) {
  const bestD = new Float32Array(W * H), bestI = new Int32Array(W * H), bestS = new Float32Array(W * H), bestR = new Int16Array(W * H), touched: number[] = [];
  const fr = roads.map((r) => frames(r)), full = roads.map((r) => r.half + SHOULDER + mpp * 2.5);
  const viaduct = roads.map((r) => r.xz.map((p, q) => {
    const i = Math.round((p[0] - GRID.ox) / mpp + W / 2), j = Math.round((p[1] - GRID.oz) / mpp + H / 2);
    return i >= 0 && j >= 0 && i < W && j < H && surf(r, q, 0) - heights[j * W + i] > MAX_FILL;
  }));
  return { fr, full, viaduct, bestD, bestI, bestS, bestR, touched };
}

function stampScenicPass1Sample(
  r: ScenicRoad, ri: number, q: number, nxq: number, nzq: number, reach2: number, rc: number,
  W: number, H: number, mpp: number, invMpp: number, halfW: number, halfH: number, ox: number, oz: number,
  bestD: Float32Array, bestI: Int32Array, bestS: Float32Array, bestR: Int16Array, touched: number[],
): void {
  const px = r.xz[q][0], pz = r.xz[q][1];
  const ci = Math.round((px - ox) * invMpp + halfW), cj = Math.round((pz - oz) * invMpp + halfH);
  const jMin = Math.max(0, cj - rc), jMax = Math.min(H - 1, cj + rc);
  const iMin = Math.max(0, ci - rc), iMax = Math.min(W - 1, ci + rc);
  const dxStart = ((iMin - halfW) * mpp + ox) - px;
  for (let j = jMin; j <= jMax; j++) {
    const dz = ((j - halfH) * mpp + oz) - pz;
    const dz2 = dz * dz;
    if (dz2 > reach2) continue;
    const row = j * W;
    let dx = dxStart;
    for (let i = iMin; i <= iMax; i++, dx += mpp) {
      const d2 = dx * dx + dz2;
      if (d2 > reach2) continue;
      const k = row + i;
      const prev = bestD[k];
      const d2p = d2 + 1;
      if (prev === 0) {
        touched.push(k);
        bestD[k] = d2p; bestI[k] = q; bestS[k] = dx * nxq + dz * nzq; bestR[k] = ri;
      } else if (d2p < prev) {
        bestD[k] = d2p; bestI[k] = q; bestS[k] = dx * nxq + dz * nzq; bestR[k] = ri;
      }
    }
  }
}

function applyScenicPass1(
  heights: Float32Array, roads: ScenicRoad[], full: number[], viaduct: boolean[][],
  bestD: Float32Array, bestI: Int32Array, bestS: Float32Array, bestR: Int16Array, touched: number[],
): Uint8Array {
  const flat = new Uint8Array(heights.length);
  for (let ti = 0; ti < touched.length; ti++) {
    const k = touched[ti];
    const ri = bestR[k], r = roads[ri], d = Math.sqrt(bestD[k] - 1), q = bestI[k];
    const s = Math.max(-r.half - SHOULDER, Math.min(r.half + SHOULDER, bestS[k]));   // beyond the shoulder the ground holds the shoulder's height
    const h = heights[k], tgt = surf(r, q, s) - under(r, d);
    if (viaduct[ri][q]) continue;                                                    // a viaduct carries the road here: the hollow stays
    const t = Math.min(h + MAX_FILL, Math.max(h - MAX_CUT, tgt));
    const bl = Math.max(BLEND, Math.min(72, Math.abs(t - h) * (t > h ? FILL_RUN : CUT_RUN)));
    const out = d - full[ri], w = out <= 0 ? 1 : out >= bl ? 0 : 1 - (out / bl) ** 2 * (3 - 2 * out / bl);
    heights[k] = h + (t - h) * w;
    if (out <= 0) flat[k] = 1;
  }
  return flat;
}

function stampScenicPass2Sample(
  heights: Float32Array, flat: Uint8Array, r: ScenicRoad, q: number, nxq: number, nzq: number,
  fBand: number, fBand2: number, cutReach2: number, halfSh: number, rc: number,
  W: number, H: number, mpp: number, invMpp: number, halfW: number, halfH: number, ox: number, oz: number,
): void {
  const px = r.xz[q][0], pz = r.xz[q][1];
  const yq = r.y[q], tanB = Math.tan(r.bank[q]);
  const minTgt = yq - halfSh * Math.abs(tanB) - 0.44, civic = !!r.civic;
  const ci = Math.round((px - ox) * invMpp + halfW), cj = Math.round((pz - oz) * invMpp + halfH);
  const jMin = Math.max(0, cj - rc), jMax = Math.min(H - 1, cj + rc);
  const iMin = Math.max(0, ci - rc), iMax = Math.min(W - 1, ci + rc);
  const dxStart = ((iMin - halfW) * mpp + ox) - px;
  for (let j = jMin; j <= jMax; j++) {
    const dz = ((j - halfH) * mpp + oz) - pz;
    const dz2 = dz * dz;
    if (dz2 > cutReach2) continue;
    const row = j * W;
    let dx = dxStart;
    for (let i = iMin; i <= iMax; i++, dx += mpp) {
      const d2 = dx * dx + dz2;
      if (d2 > cutReach2) continue;
      const k = row + i;
      const h = heights[k];
      if (h <= minTgt) continue;
      if (d2 > fBand2 && flat[k]) continue;
      let s = dx * nxq + dz * nzq;
      if (s < -halfSh) s = -halfSh; else if (s > halfSh) s = halfSh;
      const tgt = yq - s * tanB - (civic ? under(r, Math.sqrt(d2)) : 0.44);
      if (h <= tgt) continue;
      if (d2 <= fBand2) {
        heights[k] = tgt;
        flat[k] = 1;
      } else {
        const out = Math.sqrt(d2) - fBand;
        const bl = Math.max(16, Math.min(46, (h - tgt) * CUT_RUN));
        if (out < bl) {
          const u = out / bl, w = 1 - u * u * (3 - 2 * u);
          const nh = h + (tgt - h) * w;
          if (nh < h) heights[k] = nh;
        }
      }
    }
  }
}

function carveScenicRoadsCore(heights: Float32Array, W: number, H: number, mpp: number, roads: ScenicRoad[]): Uint8Array {
  // Pass 1: every grid cell within reach of a road is given to its NEAREST road (over all roads), then graded (fill & cut) to that road's banked surface.
  // Pass 2 (civil-engineering switchback cut): cut-only envelope across all roads so an upper hairpin leg's fill can NEVER spill dirt onto a lower leg,
  // and deep mountain ridges (Escarpment Stair / Crest) are cleanly excavated well past stride-2 (12 m) terrain mesh triangles.
  const { fr, full, viaduct, bestD, bestI, bestS, bestR, touched } = initScenicCarve(heights, W, H, mpp, roads);
  const halfW = W / 2, halfH = H / 2, ox = GRID.ox, oz = GRID.oz, invMpp = 1 / mpp;
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const { nx, nz } = fr[ri], reach = full[ri] + Math.max(BLEND, MAX_FILL * FILL_RUN, 72), reach2 = reach * reach, rc = Math.ceil(reach * invMpp);
    for (let q = 0; q < r.xz.length; q++) {
      stampScenicPass1Sample(r, ri, q, nx[q], nz[q], reach2, rc, W, H, mpp, invMpp, halfW, halfH, ox, oz, bestD, bestI, bestS, bestR, touched);
    }
  }
  const flat = applyScenicPass1(heights, roads, full, viaduct, bestD, bestI, bestS, bestR, touched);
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const { nx, nz } = fr[ri];
    const fBand = full[ri], fBand2 = fBand * fBand, cutReach = fBand + 46, cutReach2 = cutReach * cutReach, rc = Math.ceil(cutReach * invMpp);
    const halfSh = r.half + SHOULDER;
    for (let q = 0; q < r.xz.length; q++) {
      if (viaduct[ri][q]) continue;
      stampScenicPass2Sample(heights, flat, r, q, nx[q], nz[q], fBand, fBand2, cutReach2, halfSh, rc, W, H, mpp, invMpp, halfW, halfH, ox, oz);
    }
  }
  return flat;
}

/** a guardrail segment the car collides with: from a to b at height y; (ox, oz) points away from the road */
export interface RailSeg { ax: number; az: number; bx: number; bz: number; y: number; ox: number; oz: number;
  /** the beam's height as a share of full (a terminal's turned-down end is lower): omitted = full */
  h?: number }
const RAIL_CELL = 10;
/** the W-beam (a continuous face between the posts, turned down into the ground over each terminal) and its posts, for rail runs laid by layRailRuns */
export function railMeshes(runs: RailPoint[][], steel: THREE.Material): THREE.Object3D[] | null {
  const pos: number[] = [], idx: number[] = [], posts: number[][] = [];
  for (const R of runs) for (let k = 0; k + 1 < R.length; k++) {
    const p = R[k], q = R[k + 1];
    const top = (a: RailPoint) => a.y + 0.3 + 0.48 * a.h - (1 - a.h) * 0.35, bot = (a: RailPoint) => top(a) - 0.31 * Math.max(0.35, a.h);
    const v = pos.length / 3;
    pos.push(p.x, bot(p), p.z, q.x, bot(q), q.z, q.x, top(q), q.z, p.x, top(p), p.z);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    if (p.h > 0.3) posts.push([p.x, p.y, p.z]);
    if (k + 2 === R.length && q.h > 0.3) posts.push([q.x, q.y, q.z]);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const mat = (steel as THREE.MeshStandardMaterial).clone(); mat.side = THREE.DoubleSide;
  const beam = new THREE.Mesh(g, mat); beam.name = 'guardrail-beam'; beam.castShadow = true;
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.95, 0.14), steel, Math.max(1, posts.length)), m4 = new THREE.Matrix4();
  posts.forEach((p, i) => pm.setMatrixAt(i, m4.makeTranslation(p[0], p[1] + 0.3, p[2])));
  pm.count = posts.length; pm.name = 'guardrail-posts'; pm.castShadow = true; pm.computeBoundingSphere();
  return [beam, pm];
}
/** spatial hash of rail segments (10 m cells) */
export function railIndex(segs: RailSeg[]): Map<number, RailSeg[]> {
  const m = new Map<number, RailSeg[]>(), key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
  for (const g of segs) {
    const i0 = Math.floor(Math.min(g.ax, g.bx) / RAIL_CELL), i1 = Math.floor(Math.max(g.ax, g.bx) / RAIL_CELL), j0 = Math.floor(Math.min(g.az, g.bz) / RAIL_CELL), j1 = Math.floor(Math.max(g.az, g.bz) / RAIL_CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); const l = m.get(k); if (l) l.push(g); else m.set(k, [g]); }
  }
  return m;
}
/** how far the point (x, y, z) is past a guardrail (0 when it is not), and the rail's outward normal: a car corner on the deck side is free, one
 *  up to 1.5 m past the rail line at the rail's height is pushed back (a car on the ground under a viaduct, or well beyond, is not caught) */
export function railPenetration(idx: Map<number, RailSeg[]>, x: number, y: number, z: number): { d: number; ox: number; oz: number } {
  const l = idx.get((Math.floor(x / RAIL_CELL) + 4096) * 8192 + (Math.floor(z / RAIL_CELL) + 4096));
  let d = 0, ox = 0, oz = 0;
  if (!l) return { d, ox, oz };
  for (const g of l) {
    if (y < g.y - 1.2 || y > g.y + 1.8) continue;                              // the rail's own level: a car on the road under a viaduct, or on a bridge over it, passes
    const ex = g.bx - g.ax, ez = g.bz - g.az, L2 = ex * ex + ez * ez || 1, t = ((x - g.ax) * ex + (z - g.az) * ez) / L2;
    if (t < -0.05 || t > 1.05) continue;
    const lat = (x - g.ax) * g.ox + (z - g.az) * g.oz;                          // past the rail line, measured outward
    if (lat > 0 && lat < 1.5 && lat > d) { d = lat; ox = g.ox; oz = g.oz; }
  }
  return { d, ox, oz };
}

export function buildScenicRoads(roads: ScenicRoad[], ground: (x: number, z: number) => number, roadMat?: THREE.Material, keepClear: number[][][] = [],
  opts: { inside?: InsideRoad; idPrefix?: string; /** a road's own shoulder / carriageway material (showcaseStretch.ts); undefined = the shared ones */ shoulderFor?: (r: ScenicRoad) => THREE.Material | undefined; deckFor?: (r: ScenicRoad) => THREE.Material | undefined } = {}): { group: THREE.Group; decks: THREE.Mesh[]; rails: RailSeg[]; railRuns: { road: string; pts: RailPoint[] }[] } {
  // no guardrail across another road's mouth: rails stay 10 m clear of every other road's centreline (junctions, crossings)
  const clear = new Map<number, number[]>(), ck = (x: number, z: number) => (Math.floor(x / 10) + 4096) * 8192 + (Math.floor(z / 10) + 4096);
  const reach = roads.map((r) => (r.patch ? 0 : Math.max(10, r.half + 2.5)) ** 2);           // how near a road's middle still counts as on it (a boulevard's edge is 11 m out); a patch is no road
  const addClear = (pts: number[][], id: number) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)); for (let k = 0; k < n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n, key = ck(x, z); const l = clear.get(key); if (l) l.push(x, z, id); else clear.set(key, [x, z, id]); } } };
  roads.forEach((r, k) => addClear(r.xz, k)); keepClear.forEach((p) => addClear(p, -1));
  const nearOther = (x: number, z: number, self: number): boolean => {
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const l = clear.get(ck(x + i * 10, z + j * 10)); if (!l) continue; for (let q = 0; q < l.length; q += 3) if (l[q + 2] !== self && (l[q] - x) ** 2 + (l[q + 1] - z) ** 2 < (reach[l[q + 2]] ?? 100)) return true; }
    return false;
  };
  const railSegs: RailSeg[] = [], railRuns: { road: string; pts: RailPoint[] }[] = [];
  const group = new THREE.Group(); group.name = 'scenic-roads';
  const decks: THREE.Mesh[] = [], laid: THREE.Mesh[][] = roads.map(() => []);
  const asphaltBase = roadMat ? (roadMat as THREE.MeshStandardMaterial).clone() : new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.88 });
  asphaltBase.polygonOffset = true; asphaltBase.polygonOffsetFactor = -4; asphaltBase.polygonOffsetUnits = -6;
  const dirtRoad = makeDirtRoadMaterial('road', -2, -4);
  const gravel = makeDirtRoadMaterial('verge', -2, -4) ?? makeShoulderMaterial(0x8b8274, -2, -4);   // shoulders + gravel roads: grit, dirt patches, verge grass at the edges (shoulderMaterial.ts)
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -8 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb4b9be, metalness: 0.6, roughness: 0.45 });
  const conc = new THREE.MeshStandardMaterial({ color: 0x8e8c87, roughness: 0.92, side: THREE.DoubleSide });
  roads.forEach((r, self) => {
    const { nx, nz } = frames(r), n = r.xz.length;
    // a strip between two lateral offsets, following the banked surface (lift above it in metres); dash = [on, off] in samples
    const strip = (s0: number, s1: number, lift: number, mat: THREE.Material, dash?: [number, number], gap?: boolean[]): THREE.Mesh => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = []; let dist = 0;
      for (let i = 0; i < n; i++) {
        if (i) dist += Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]);
        const [x, z] = r.xz[i];
        pos.push(x + nx[i] * s0, surf(r, i, s0) + lift, z + nz[i] * s0, x + nx[i] * s1, surf(r, i, s1) + lift, z + nz[i] * s1); uv.push(0, dist / 8, 1, dist / 8);
      }
      for (let i = 0; i < n - 1; i++) { if ((dash && i % (dash[0] + dash[1]) >= dash[0]) || gap?.[i]) continue; const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m); return m;
    };
    const own = r.surface === 'paved' ? opts.deckFor?.(r) : undefined;                   // (its tile carries the painted lines)
    // the carriageway: a street or a track in lanes about 2.4 m wide, so a banked bend is a smooth surface (one wide quad per sample folded along its diagonal
    // at every joint). The country and hidden roads keep one quad per sample: their tunnels pick spans of it by index.
    const wide = (cols: number, lift: number, mat: THREE.Material): THREE.Mesh => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], w = cols + 1; let dist = 0;
      for (let i = 0; i < n; i++) {
        if (i) dist += Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]);
        for (let k = 0; k <= cols; k++) { const s = r.half * (2 * k / cols - 1); pos.push(r.xz[i][0] + nx[i] * s, surf(r, i, s) + lift, r.xz[i][1] + nz[i] * s); uv.push(k / cols, dist / 8); }
      }
      for (let i = 0; i < n - 1; i++) for (let k = 0; k < cols; k++) { const q = i * w + k; idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m); return m;
    };
    const at0 = decks.length;
    const road = r.surface === 'paved' && (r.civic || r.patch) ? wide(Math.max(2, 2 * Math.round(r.half / 2.4)), 0.18, own ?? asphaltBase) : strip(-r.half, r.half, 0.18, r.surface === 'paved' ? own ?? asphaltBase : dirtRoad ?? gravel); road.name = r.name; decks.push(road);
    if (r.surface !== 'paved') {
      let s = 0; const at = (i: number, o: number): [number, number, number] => [r.xz[i][0] + nx[i] * o, surf(r, i, o) + 0.18, r.xz[i][1] + nz[i] * o];
      const st: DirtStation[] = r.xz.map((p, i) => { if (i) s += Math.hypot(p[0] - r.xz[i - 1][0], p[1] - r.xz[i - 1][1]); return { l: at(i, -r.half), m: at(i, 0), r: at(i, r.half), s, k: nearOther(p[0], p[1], self) ? 0 : Math.min(1, i / 3, (n - 1 - i) / 3) }; });
      const d = layDirt(st), g = road.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2)); g.setIndex(d.idx); g.computeVertexNormals();
      dirtStones.add(st);
    }
    if (own) road.geometry.setAttribute('cliffBrake', new THREE.Float32BufferAttribute(new Float32Array(road.geometry.attributes.position.count), 1));   // the scanned-asphalt material reads it (0: no braking zone)
    const side = opts.shoulderFor?.(r) ?? gravel;
    if (!r.patch && (!r.civic || r.civic === 'park')) decks.push(...(r.civic ? [strip(r.half, r.half + 0.5, 0.12, side), strip(-r.half - 0.5, -r.half, 0.12, side)] : [strip(r.half, r.half + SHOULDER, 0.06, side), strip(-r.half - SHOULDER, -r.half, 0.06, side)]));
    laid[self].push(...decks.slice(at0));
    if (r.surface === 'paved' && !r.patch && (!own || r.civic)) {
      // a street's lines stop at every junction; kerbs mark its edges, so it has no edge lines
      const gap = r.civic === 'street' ? r.xz.map((p) => nearOther(p[0], p[1], self)) : undefined;
      const edge = r.civic === 'street' || r.civic === 'park' ? [] : [strip(r.half - 0.35, r.half - 0.2, 0.20, white), strip(-r.half + 0.2, -r.half + 0.35, 0.20, white)];
      road.userData.lines = (r.civic === 'track' ? edge : r.civic === 'park' ? [strip(-0.06, 0.06, 0.20, yellow, [1, 2])] : [...edge,
        strip(-0.2, -0.08, 0.20, yellow, undefined, gap), strip(0.08, 0.2, 0.20, yellow, undefined, gap)]).map(asGroundPaint);               // double yellow: no passing on a pass (kept: a tunnel draws its span unlit)
    }
    // Engineered concrete/rock retaining toe-walls along deep uphill mountain cuts (holds back the escarpment slope cleanly!)
    {
      const wPos: number[] = [], wIdx: number[] = [];
      const wallOff = r.half + (r.civic === 'track' ? 17 : r.civic === 'street' ? 4.7 : SHOULDER + 0.85);                    // a street's stands behind its footway
      // a permanent track's: a coursed stone wall a metre thick with a coping, running down into the bank at both ends
      if (r.civic === 'track') for (const side of [-1, 1]) {
        const at = (i: number, d: number): [number, number] => [r.xz[i][0] + nx[i] * side * d, r.xz[i][1] + nz[i] * side * d], need: number[] = [];
        for (let i = 0; i < n; i++) { const [x, z] = at(i, wallOff), y = surf(r, i, side * (r.half + SHOULDER)), g = ground(...at(i, wallOff + 3.5)); need.push(nearOther(x, z, self) || g - y < 1.6 ? 0 : Math.min(6, g + 0.4 - ground(x, z))); }
        for (let a = 0; a < n; a++) {
          if (need[a] <= 0) continue; let b = a; while (b + 1 < n && need[b + 1] > 0) b++;
          if (b - a >= 4) {
            const w: number[] = [], uv: number[] = [], ix: number[] = []; let s = 0;
            for (let i = a; i <= b; i++) {
              if (i > a) s += Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]);
              const nb = need.slice(Math.max(a, i - 2), Math.min(b, i + 2) + 1), h = Math.max(1.3, nb.reduce((q, v) => q + v, 0) / nb.length) * Math.min(1, Math.min(i - a, b - i) / 3), [x, z] = at(i, wallOff), [x2, z2] = at(i, wallOff + 1), g = Math.min(ground(x, z), ground(x2, z2)), y = Math.max(ground(x, z), g) + h;
              for (const [px, py, pz, v] of [[x, g - 1, z, 0], [x, y, z, h + 1], [x2, y, z2, h + 2], [x2, g - 1, z2, 2 * h + 3]]) { w.push(px, py, pz); uv.push(s / 3, v / 3); }
              if (i > a) for (let j = 0; j < 3; j++) { const q = (i - a) * 4 + j, p = q - 4; ix.push(p, q, p + 1, p + 1, q, q + 1); }
            }
            const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(w, 3)); wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); wg.setIndex(ix); const flat = wg.toNonIndexed(); flat.computeVertexNormals();
            { const N = flat.getAttribute('normal'), Q = flat.getAttribute('position'); if (N.getX(0) * nx[a] * side + N.getZ(0) * nz[a] * side > 0) { for (const at2 of [Q, flat.getAttribute('uv')]) for (let t = 0; t < at2.count; t += 3) for (let c = 0; c < at2.itemSize; c++) { const v = at2.getComponent(t + 1, c); at2.setComponent(t + 1, c, at2.getComponent(t + 2, c)); at2.setComponent(t + 2, c, v); } flat.computeVertexNormals(); } }      // faced toward the road
            const wm = new THREE.Mesh(flat, kitMat(0xcdbf9f, 0.9)); wm.name = 'track-retaining-wall'; wm.receiveShadow = wm.castShadow = true; group.add(wm);
          }
          a = b;
        }
      }
      if (r.civic !== 'track') for (const side of [-1, 1]) {
        for (let i = 0; i < n - 1; i++) {
          const ax = r.xz[i][0] + nx[i] * side * wallOff, az = r.xz[i][1] + nz[i] * side * wallOff;
          const bx = r.xz[i + 1][0] + nx[i + 1] * side * wallOff, bz = r.xz[i + 1][1] + nz[i + 1] * side * wallOff;
          if (nearOther(ax, az, self) || nearOther(bx, bz, self)) continue;
          const ya = surf(r, i, side * (r.half + SHOULDER)), yb = surf(r, i + 1, side * (r.half + SHOULDER));
          const ga = ground(ax + nx[i] * side * 3.5, az + nz[i] * side * 3.5);
          const gb = ground(bx + nx[i + 1] * side * 3.5, bz + nz[i + 1] * side * 3.5);
          if (ga - ya < 1.6 && gb - yb < 1.6) continue;
          const topA = Math.min(ya + 7.5, Math.max(ya + 1.4, ga + 0.5));
          const topB = Math.min(yb + 7.5, Math.max(yb + 1.4, gb + 0.5));
          const b0 = wPos.length / 3;
          wPos.push(ax, ya - 0.5, az, ax, topA, az, bx, yb - 0.5, bz, bx, topB, bz);
          wIdx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
        }
      }
      if (wIdx.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        wg.setIndex(wIdx);
        wg.computeVertexNormals();
        const wm = new THREE.Mesh(wg, conc); wm.receiveShadow = wm.castShadow = true; group.add(wm);
      }
    }
    // guardrails: outside of bends tighter than 120 m, and wherever the road stands 2 m or more over the ground beside it
    // a permanent track's stands right at the asphalt: its shoulder is not solid on a viaduct, and a car was off the edge before it touched a rail further out
    const railOff = r.half + (r.civic === 'track' ? 0.35 : r.civic === 'street' ? 4.35 : SHOULDER - 0.4);
    const rails: { i: number; side: number }[] = [];
    for (let i = 2; i < n - 2; i += 1) {
      const a = r.xz[i - 2], b = r.xz[i], c = r.xz[i + 2];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), l3 = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const R = (l1 * l2 * l3) / Math.max(1e-6, 2 * Math.abs(cross));
      for (const side of [-1, 1]) {
        const s = side * railOff, x = b[0] + nx[i] * s, z = b[1] + nz[i] * s;
        const drop = surf(r, i, s) - (r.civic === 'track' ? Math.min(ground(x + nx[i] * side * 1.5, z + nz[i] * side * 1.5), ground(x + nx[i] * side * 4, z + nz[i] * side * 4)) : ground(x + nx[i] * side * 3, z + nz[i] * side * 3));
        const outside = !r.civic && R < 120 && Math.sign(cross) === -side;                            // the bend turns to the left normal when cross > 0: the outside is the other side
        // (a permanent track's own walls stand past the run-off, so it has a rail only where the ground falls away: they hung in the air beside a
        //  viaduct, and a car dropped off the deck before it reached them)
        // (a track's rail minds only a road at its own level, which layRailRuns opens it for: a road passing under a viaduct took the rail off the bridge above it)
        if (r.civic === 'track' ? drop > 1.2 : (outside || drop > 2) && !nearOther(x, z, self)) rails.push({ i, side });
      }
    }
    // a guardrail starts before the hazard and runs on past it (~16 m each way): a car already running wide on the verge must meet the rail's
    // face, not arrive beside it (one that ran wide into a viaduct gully used to pass outside the rail's start)
    {
      const has = new Set(rails.map((q) => q.i * 2 + (q.side > 0 ? 1 : 0)));
      for (const q of rails.slice()) for (let k = -4; k <= 4; k++) {
        const i = q.i + k, key = i * 2 + (q.side > 0 ? 1 : 0);
        if (i < 2 || i >= n - 2 || has.has(key)) continue;
        const s = q.side * railOff;
        if (r.civic !== 'track' && nearOther(r.xz[i][0] + nx[i] * s, r.xz[i][1] + nz[i] * s, self)) continue;
        has.add(key); rails.push({ i, side: q.side });
      }
      // and a track's never opens for a few posts between two hazards: a car's nose went out through the hole and the rail's end held it there
      if (r.civic === 'track') for (const bit of [0, 1]) for (let i = 2, last = -99; i < n - 2; i++) {
        if (!has.has(i * 2 + bit)) continue;
        if (i - last > 1 && i - last <= 16) for (let k = last + 1; k < i; k++) { has.add(k * 2 + bit); rails.push({ i: k, side: bit ? 1 : -1 }); }
        last = i;
      }
    }
    // the rail laid as runs along each side (civil/guardrail.ts): opened where another road's carriageway is at the rail's level (a mouth, a crossing; the
    // roads of the other set too: the hidden roads against the scenic ones and back), each run ending in a flared, buried terminal, the beam continuous
    // between the posts (it was a 4.1 m beam per post, which on a bend stood out past the next post)
    for (const side of [-1, 1]) {
      const on: boolean[] = new Array<boolean>(n).fill(false);
      const s0 = side * railOff;
      for (const q of rails) if (q.side === side && !inTunnelTube(r.xz[q.i][0] + nx[q.i] * s0, r.xz[q.i][1] + nz[q.i] * s0)) on[q.i] = true;   // none on a tunnel's walkway: its kerb is the edge
      const line = r.xz.map((p, i) => ({ x: p[0] + nx[i] * s0, y: surf(r, i, s0), z: p[1] + nz[i] * s0, ox: nx[i] * side, oz: nz[i] * side }));
      for (const run of layRailRuns(line, on, { inside: opts.inside, self: (opts.idPrefix ?? 's') + self })) {
        railRuns.push({ road: (opts.idPrefix ?? 's') + self, pts: run });
        for (let k = 0; k + 1 < run.length; k++) {
          const a = run[k], b = run[k + 1], hm = Math.min(a.h, b.h);
          // the car meets the rail where it stands full height; over the terminal it is turned down to the ground and rides over it
          if (hm >= 0.5) railSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, y: (a.y + b.y) / 2, ox: a.ox ?? 0, oz: a.oz ?? 0, h: hm });
        }
      }
    }
    // piers where the road crosses a hollow on a viaduct (more than 4 m over the ground)
    // a bent never stands in a road that passes underneath: the pair moves along the deck to the first place where both columns clear it, and the deck spans the road
    const piers: number[][] = [], bents = new Set<number>();
    const overRoad = (i: number): boolean => [-1, 1].some((side) => {
      const s = side * (r.half - 1), x = r.xz[i][0] + nx[i] * s, z = r.xz[i][1] + nz[i] * s;
      if (nearOther(x, z, self)) return true;
      for (let j = 0; j < n; j++) if (Math.abs(j - i) > 15 && Math.abs(r.xz[j][0] - x) < 12 && Math.abs(r.xz[j][1] - z) < 12 && Math.hypot(r.xz[j][0] - x, r.xz[j][1] - z) < r.half + 2.5) return true;
      return false;
    });
    for (let i = 0; i < n; i += 5) {
      if (r.name === 'MacArthur Bridge' || r.y[i] - ground(r.xz[i][0], r.xz[i][1]) <= 4) continue;      // (that bridge stands on its own arches: belleIsle.ts)
      const at = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((d) => i + d).find((q) => q >= 0 && q < n && !overRoad(q));
      if (at === undefined || bents.has(at)) continue;
      bents.add(at); piers.push([at, ground(r.xz[at][0], r.xz[at][1])]);
    }
    if (piers.length) {
      const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), conc, piers.length * 2);
      const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(); let k = 0;
      for (const [i, g] of piers) for (const side of [-1, 1]) {
        const s = side * (r.half - 1), x = r.xz[i][0] + nx[i] * s, z = r.xz[i][1] + nz[i] * s, top = surf(r, i, s) - 0.4, h = top - (g - 1);
        qt.setFromAxisAngle(up, Math.atan2(-nz[i], nx[i])); pm.setMatrixAt(k++, m4.compose(p.set(x, g - 1 + h / 2, z), qt, sc.set(1.4, h, 1.4)));
      }
      pm.castShadow = true; group.add(pm);
      // the deck's underside so the viaduct reads as a structure, not a floating ribbon
      const und = strip(-r.half - SHOULDER, r.half + SHOULDER, -0.9, conc); und.material = conc;
    }
  });
  { const m = railMeshes(railRuns.map((q) => q.pts), steel); if (m) group.add(...m); }
  giveWay(roads, laid);
  return { group, decks, rails: railSegs, railRuns };
}

/** corridor of every scenic road (for passes that must leave them alone) */
export function scenicCorridors(roads: ScenicRoad[]): { xz: number[][]; r: number }[] {
  return roads.map((r) => ({ xz: r.xz.filter((_, i) => i % 3 === 0), r: r.half + SHOULDER + 10 }));
}
