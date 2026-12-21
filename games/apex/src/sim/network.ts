import { type P2, Grid, Heap, cumLen, dist, project, segIntersect } from './geom';

/**
 * The road graph: drawn and generated polylines become nodes (junctions, ends) and directed edges, with a road hierarchy that decides who may join whom.
 * Pure data, no three.js. See docs/apex-elohim/sim-layer.md.
 */
export type RoadClass = 'highway' | 'avenue' | 'collector' | 'street' | 'service' | 'dirt' | 'ramp';

/** speed in m/s, lanes per direction, rank for sorting (higher is bigger) */
export const ROAD_CLASS: Record<RoadClass, { speed: number; lanes: number; rank: number; half: number }> = {
  highway: { speed: 29, lanes: 2, rank: 5, half: 8.0 },
  avenue: { speed: 17, lanes: 2, rank: 4, half: 5.2 },
  ramp: { speed: 14, lanes: 1, rank: 3.5, half: 4.2 },
  collector: { speed: 14, lanes: 1, rank: 3, half: 4.3 },
  street: { speed: 11, lanes: 1, rank: 2, half: 3.4 },
  service: { speed: 7, lanes: 1, rank: 1, half: 3.0 },
  dirt: { speed: 8, lanes: 1, rank: 0, half: 2.6 },
};

/** may two crossing roads of these classes connect? Highways are grade-separated from everything but avenues, ramps and highways. */
export function canJoin(a: RoadClass, b: RoadClass): boolean {
  if (a === 'highway') return b === 'highway' || b === 'avenue' || b === 'ramp';
  if (b === 'highway') return a === 'avenue' || a === 'ramp';
  if (a === 'dirt' && b === 'avenue') return false;
  if (b === 'dirt' && a === 'avenue') return false;
  return true;
}

export interface RoadInput {
  id: string; cls: RoadClass; pts: P2[]; oneway?: boolean; speed?: number; lanes?: number; /** half the paved width, m (the class default otherwise) */ half?: number;
  /** limited access (a freeway or its ramps): it crosses other roads on bridges and joins them only where a ramp ends */
  limited?: boolean;
  /** design height of each point, when known: two roads crossing more than 1.5 m apart in height pass over each other */
  ys?: number[];
}

export interface GNode { id: number; x: number; z: number; out: number[] }
export interface GEdge {
  id: number; a: number; b: number; pts: P2[]; cum: number[]; len: number; cls: RoadClass; speed: number; lanes: number;
  /** half the paved width, m */
  half: number;
  /** the road this piece came from */
  road: string;
  /** the opposite direction's edge, or -1 for one-way */
  twin: number;
  /** in the largest connected part: agents only use these */
  main: boolean;
}

export interface RoadGraph {
  nodes: GNode[]; edges: GEdge[];
  nearestNode: (x: number, z: number, maxR: number, mainOnly?: boolean) => GNode | null;
  nearestEdge: (x: number, z: number, maxR: number) => { edge: GEdge; s: number; d: number } | null;
  /** edges whose segments touch the box */
  edgesNear: (x: number, z: number, r: number) => GEdge[];
  stats: { roads: number; junctions: number; edges: number; mainEdges: number; km: number };
}

interface Cut { road: number; seg: number; t: number; x: number; z: number }

const SNAP = 14;     // an end within this of another road is joined to it
const MERGE = 4;     // two junctions closer than this are one
/** two roads crossing with more height than this between them are grade separated (a bridge over the other) */
export const GRADE_SEP = 1.5;
const yAt = (r: RoadInput, seg: number, t: number): number => { const y = r.ys!; return y[seg] + ((y[seg + 1] ?? y[seg]) - y[seg]) * t; };
/** limited access: given, or (for older callers) every road of the highway class */
export const isLimited = (r: Pick<RoadInput, 'cls' | 'limited'>): boolean => r.limited ?? r.cls === 'highway';
/** may two roads meet? Where neither is limited access they are on the ground together, so where they cross or one ends on the other there is
 *  a junction (a gravel lane meets a highway at a stop sign); a limited-access road follows the class hierarchy */
function joinOK(r: RoadInput, q: RoadInput): boolean {
  if (isLimited(r) || isLimited(q)) return canJoin(r.cls, q.cls);
  return true;
}

export function buildRoadGraph(inputs: RoadInput[]): RoadGraph {
  const roads = inputs.filter((r) => r.pts.length >= 2);
  let totalSegs = 0;
  for (let ri = 0; ri < roads.length; ri++) totalSegs += roads[ri].pts.length - 1;

  // Flat typed-array segment table + 40 m hash grid (16x tighter cells than 160 m, zero string keys or per-segment Set GC)
  const SEG_CELL = 40;
  const segRoad = new Int32Array(totalSegs);
  const segIdx = new Int32Array(totalSegs);
  const segAx = new Float64Array(totalSegs);
  const segAz = new Float64Array(totalSegs);
  const segBx = new Float64Array(totalSegs);
  const segBz = new Float64Array(totalSegs);
  const segMinX = new Float64Array(totalSegs);
  const segMaxX = new Float64Array(totalSegs);
  const segMinZ = new Float64Array(totalSegs);
  const segMaxZ = new Float64Array(totalSegs);
  const roadLimited = new Uint8Array(roads.length);
  const roadFirstSeg = new Int32Array(roads.length);
  const segCells = new Map<number, number[]>();
  const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
  const addSegCell = (cx: number, cz: number, sid: number): void => {
    const k = cellKey(cx, cz);
    let arr = segCells.get(k);
    if (!arr) { arr = []; segCells.set(k, arr); }
    arr.push(sid);
  };

  let sidCur = 0;
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    roadLimited[ri] = isLimited(r) ? 1 : 0;
    roadFirstSeg[ri] = sidCur;
    const pts = r.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const sid = sidCur++;
      const a = pts[i], b = pts[i + 1];
      const ax = a[0], az = a[1], bx = b[0], bz = b[1];
      const minX = ax < bx ? ax : bx, maxX = ax > bx ? ax : bx;
      const minZ = az < bz ? az : bz, maxZ = az > bz ? az : bz;
      segRoad[sid] = ri; segIdx[sid] = i;
      segAx[sid] = ax; segAz[sid] = az; segBx[sid] = bx; segBz[sid] = bz;
      segMinX[sid] = minX; segMaxX[sid] = maxX; segMinZ[sid] = minZ; segMaxZ[sid] = maxZ;

      const cx0 = Math.floor(minX / SEG_CELL), cx1 = Math.floor(maxX / SEG_CELL);
      const cz0 = Math.floor(minZ / SEG_CELL), cz1 = Math.floor(maxZ / SEG_CELL);
      if (cx1 - cx0 <= 2 && cz1 - cz0 <= 2) {
        for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) addSegCell(cx, cz, sid);
      } else {
        // Exact 2D DDA grid traversal for long segments: visits every cell crossed, zero duplicates, zero allocations
        let cx = Math.floor(ax / SEG_CELL), cz = Math.floor(az / SEG_CELL);
        const endCx = Math.floor(bx / SEG_CELL), endCz = Math.floor(bz / SEG_CELL);
        const dx = bx - ax, dz = bz - az;
        const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
        const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
        const tDeltaX = dx !== 0 ? Math.abs(SEG_CELL / dx) : Infinity;
        const tDeltaZ = dz !== 0 ? Math.abs(SEG_CELL / dz) : Infinity;
        let tMaxX = dx > 0 ? ((cx + 1) * SEG_CELL - ax) / dx : dx < 0 ? (cx * SEG_CELL - ax) / dx : Infinity;
        let tMaxZ = dz > 0 ? ((cz + 1) * SEG_CELL - az) / dz : dz < 0 ? (cz * SEG_CELL - az) / dz : Infinity;
        const maxSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 2;
        addSegCell(cx, cz, sid);
        for (let s = 0; s < maxSteps && (cx !== endCx || cz !== endCz); s++) {
          if ((tMaxX < tMaxZ && cx !== endCx) || cz === endCz) { cx += stepX; tMaxX += tDeltaX; }
          else { cz += stepZ; tMaxZ += tDeltaZ; }
          addSegCell(cx, cz, sid);
        }
      }
    }
  }

  const cuts: Cut[] = [];
  // 1. crossings (only where the hierarchy allows a junction; limited-access roads never meet mid-span)
  const seenStamp = new Int32Array(totalSegs);
  let stamp = 0;
  for (let s1 = 0; s1 < totalSegs; s1++) {
    const ri = segRoad[s1];
    if (roadLimited[ri]) continue;
    const r = roads[ri];
    const i = segIdx[s1];
    const ax1 = segAx[s1], az1 = segAz[s1], bx1 = segBx[s1], bz1 = segBz[s1];
    const rx = bx1 - ax1, rz = bz1 - az1;
    const minX1 = segMinX[s1] - 1e-6, maxX1 = segMaxX[s1] + 1e-6;
    const minZ1 = segMinZ[s1] - 1e-6, maxZ1 = segMaxZ[s1] + 1e-6;
    stamp++;

    const testCell = (cx: number, cz: number): void => {
      const arr = segCells.get(cellKey(cx, cz));
      if (!arr) return;
      for (let m = 0; m < arr.length; m++) {
        const s2 = arr[m];
        const r2 = segRoad[s2];
        if (r2 <= ri || roadLimited[r2]) continue;
        if (segMaxX[s2] < minX1 || segMinX[s2] > maxX1 || segMaxZ[s2] < minZ1 || segMinZ[s2] > maxZ1) continue;
        if (seenStamp[s2] === stamp) continue;
        seenStamp[s2] = stamp;
        // Both roads are non-limited so joinOK(r, q) is always true; run inline segIntersect with zero allocation
        const cx2 = segAx[s2], cz2 = segAz[s2], sx = segBx[s2] - cx2, sz = segBz[s2] - cz2;
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const qx = cx2 - ax1, qz = cz2 - az1;
        const t = (qx * sz - qz * sx) / den;
        if (t < 0 || t > 1) continue;
        const u = (qx * rz - qz * rx) / den;
        if (u < 0 || u > 1) continue;
        const q = roads[r2], j = segIdx[s2];
        // two roads at different heights there (a bridge, an underpass): no junction
        if (r.ys && q.ys && Math.abs(yAt(r, i, t) - yAt(q, j, u)) >= GRADE_SEP) continue;
        const x = ax1 + rx * t, z = az1 + rz * t;
        cuts.push({ road: ri, seg: i, t, x, z }, { road: r2, seg: j, t: u, x, z });
      }
    };

    const cx0 = Math.floor((minX1 - 1) / SEG_CELL), cx1 = Math.floor((maxX1 + 1) / SEG_CELL);
    const cz0 = Math.floor((minZ1 - 1) / SEG_CELL), cz1 = Math.floor((maxZ1 + 1) / SEG_CELL);
    if (cx1 - cx0 <= 4 && cz1 - cz0 <= 4) {
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) testCell(cx, cz);
    } else {
      // a very long segment: query a 1-cell corridor along it instead of its full bounding box
      const n = Math.max(1, Math.ceil(Math.hypot(rx, rz) / SEG_CELL));
      for (let k = 0; k <= n; k++) {
        const px = ax1 + rx * (k / n), pz = az1 + rz * (k / n);
        const pcx = Math.floor(px / SEG_CELL), pcz = Math.floor(pz / SEG_CELL);
        for (let cx = pcx - 1; cx <= pcx + 1; cx++) for (let cz = pcz - 1; cz <= pcz + 1; cz++) testCell(cx, cz);
      }
    }
  }
  // 2. loose ends: an end near another road joins it (T junctions, and roads that stop a few metres short)
  const SNAP2 = SNAP * SNAP;
  for (let ri = 0; ri < roads.length; ri++) {
    const r = roads[ri];
    const lr = roadLimited[ri] === 1;
    const lastPt = r.pts.length - 1;
    for (let ei = 0; ei < 2; ei++) {
      const endIdx = ei === 0 ? 0 : lastPt;
      const e = r.pts[endIdx];
      const ex = e[0], ez = e[1];
      const oe = r.pts[endIdx === 0 ? lastPt : 0];
      const oex = oe[0], oez = oe[1];
      let bestR = -1, bestI = -1, bestT = 0, bestD = SNAP, bestD2 = SNAP2, bestX = 0, bestZ = 0;
      const qMinX = ex - SNAP, qMaxX = ex + SNAP, qMinZ = ez - SNAP, qMaxZ = ez + SNAP;
      const cx0 = Math.floor(qMinX / SEG_CELL), cx1 = Math.floor(qMaxX / SEG_CELL);
      const cz0 = Math.floor(qMinZ / SEG_CELL), cz1 = Math.floor(qMaxZ / SEG_CELL);
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const arr = segCells.get(cellKey(cx, cz));
        if (!arr) continue;
        for (let m = 0; m < arr.length; m++) {
          const s2 = arr[m];
          const r2 = segRoad[s2];
          if (r2 === ri) continue;
          if (segMaxX[s2] < qMinX || segMinX[s2] > qMaxX || segMaxZ[s2] < qMinZ || segMinZ[s2] > qMaxZ) continue;
          const ax = segAx[s2], az = segAz[s2], dx = segBx[s2] - ax, dz = segBz[s2] - az, l2 = dx * dx + dz * dz || 1;
          let t = ((ex - ax) * dx + (ez - az) * dz) / l2;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const px = ax + dx * t, pz = az + dz * t;
          const dpx = px - ex, dpz = pz - ez, d2 = dpx * dpx + dpz * dpz;
          if (d2 >= bestD2) continue;
          const q = roads[r2], oi = segIdx[s2], lq = roadLimited[r2] === 1;
          // a highway end may meet anything (it is a terminus); other classes follow the hierarchy. Nothing but a ramp or another limited road ends on a
          // freeway (a street that stops beside it is not an entrance), and an end only joins a road at its own height
          if (lq && !lr && !((oi === 0 && t < 0.05) || (oi === q.pts.length - 2 && t > 0.95))) continue;
          if (r.ys && q.ys && Math.abs(r.ys[endIdx] - yAt(q, oi, t)) >= GRADE_SEP) continue;
          const d = Math.sqrt(d2);
          // a short road (a 10 m stub between two junctions) must not fold its end back onto the junction at its other end: that collapsed it to a
          // point and cut the link it made
          if (d > 0.5 && Math.hypot(px - oex, pz - oez) < d + 0.5) continue;
          if ((r.cls === 'highway' && lr) || joinOK(r, q)) {
            bestR = r2; bestI = oi; bestT = t; bestD = d; bestD2 = d2; bestX = px; bestZ = pz;
          }
        }
      }
      if (bestR >= 0) {
        cuts.push({ road: bestR, seg: bestI, t: bestT, x: bestX, z: bestZ });
        // the end moves exactly onto the other road
        if (bestD > 0.01) {
          r.pts[endIdx] = [bestX, bestZ];
          const uSid = roadFirstSeg[ri] + (endIdx === 0 ? 0 : lastPt - 1);
          if (endIdx === 0) { segAx[uSid] = bestX; segAz[uSid] = bestZ; }
          else { segBx[uSid] = bestX; segBz[uSid] = bestZ; }
          const ux0 = segAx[uSid], uz0 = segAz[uSid], ux1 = segBx[uSid], uz1 = segBz[uSid];
          segMinX[uSid] = ux0 < ux1 ? ux0 : ux1; segMaxX[uSid] = ux0 > ux1 ? ux0 : ux1;
          segMinZ[uSid] = uz0 < uz1 ? uz0 : uz1; segMaxZ[uSid] = uz0 > uz1 ? uz0 : uz1;
        }
      }
    }
  }
  void segIntersect;

  // 3. nodes and edges
  const nodes: GNode[] = [];
  const nodeGrid = new Grid<number>(32);
  const nodeAt = (x: number, z: number): number => {
    let found = -1;
    nodeGrid.query(x - MERGE, z - MERGE, x + MERGE, z + MERGE, (id) => { if (found < 0 && Math.hypot(nodes[id].x - x, nodes[id].z - z) <= MERGE) found = id; });
    if (found >= 0) return found;
    const id = nodes.length; nodes.push({ id, x, z, out: [] }); nodeGrid.add(x, z, id); return id;
  };
  const byRoad: Cut[][] = roads.map(() => []);
  for (const c of cuts) byRoad[c.road].push(c);
  const edges: GEdge[] = [];
  roads.forEach((r, ri) => {
    const cs = byRoad[ri].sort((p, q) => (p.seg - q.seg) || (p.t - q.t));
    // walk the polyline, ending a piece at every cut
    let cur: P2[] = [r.pts[0]], startNode = nodeAt(r.pts[0][0], r.pts[0][1]), ci = 0;
    const flush = (endPt: P2): void => {
      cur.push(endPt);
      const endNode = nodeAt(endPt[0], endPt[1]);
      const cum = cumLen(cur), len = cum[cum.length - 1];
      if (len >= 1.5 && endNode !== startNode) addEdge(r, ri, startNode, endNode, cur, cum, len);
      else if (endNode === startNode && len >= 12 && cur.length >= 3) {
        // a loop (a street round a green, a cul-de-sac's ring) back to where it started: two edges through a node at its far side, not none
        const mi = Math.max(1, Math.min(cur.length - 2, cum.findIndex((c) => c >= len / 2)));
        const midNode = nodeAt(cur[mi][0], cur[mi][1]);
        if (midNode !== startNode) {
          const p1 = cur.slice(0, mi + 1), p2 = cur.slice(mi), c1 = cumLen(p1), c2 = cumLen(p2);
          addEdge(r, ri, startNode, midNode, p1, c1, c1[c1.length - 1]);
          addEdge(r, ri, midNode, endNode, p2, c2, c2[c2.length - 1]);
        }
      }
      startNode = endNode; cur = [endPt];
    };
    for (let i = 0; i < r.pts.length - 1; i++) {
      while (ci < cs.length && cs[ci].seg === i) {
        const c = cs[ci++];
        if (cur.length === 1 && dist([c.x, c.z], cur[0]) < 0.5) continue;      // two cuts at the same spot
        flush([c.x, c.z]);
      }
      if (i + 1 < r.pts.length - 1) cur.push(r.pts[i + 1]);
    }
    flush(r.pts[r.pts.length - 1]);
  });
  function addEdge(r: RoadInput, ri: number, a: number, b: number, pts: P2[], cum: number[], len: number): void {
    const meta = ROAD_CLASS[r.cls];
    const speed = r.speed ?? meta.speed, lanes = r.lanes ?? meta.lanes;
    const half = r.half ?? meta.half;
    const e: GEdge = { id: edges.length, a, b, pts, cum, len, cls: r.cls, speed, lanes, half, road: r.id, twin: -1, main: false };
    edges.push(e); nodes[a].out.push(e.id);
    if (!r.oneway) {
      const rp = pts.slice().reverse(), rc = cumLen(rp);
      const t: GEdge = { id: edges.length, a: b, b: a, pts: rp, cum: rc, len, cls: r.cls, speed, lanes, half, road: r.id, twin: e.id, main: false };
      e.twin = t.id; edges.push(t); nodes[b].out.push(t.id);
    }
    void ri;
  }

  // 4. connected parts; agents use the biggest ones (> 1.5 km of road)
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const e of edges) parent[find(e.a)] = find(e.b);
  const km = new Map<number, number>();
  for (const e of edges) km.set(find(e.a), (km.get(find(e.a)) ?? 0) + e.len);
  const biggest = Math.max(0, ...km.values());
  for (const e of edges) e.main = (km.get(find(e.a)) ?? 0) >= Math.min(1500, biggest * 0.5);

  // 5. spatial lookup for edges (built lazily — callers like tail-trimming rounds and networkAudit never query it)
  let edgeGrid: Grid<{ e: number; i: number }> | null = null;
  const getEdgeGrid = (): Grid<{ e: number; i: number }> => {
    if (edgeGrid) return edgeGrid;
    const grid = new Grid<{ e: number; i: number }>(120);
    for (const e of edges) {
      if (e.twin >= 0 && e.twin < e.id) continue;      // one of a pair is enough for geometry queries
      for (let i = 0; i < e.pts.length - 1; i++) {
        const a = e.pts[i], b = e.pts[i + 1], n = Math.max(1, Math.ceil(dist(a, b) / 60));
        let prevKey = Number.NaN;
        for (let k = 0; k <= n; k++) {
          const x = a[0] + (b[0] - a[0]) * (k / n), z = a[1] + (b[1] - a[1]) * (k / n);
          const key = Math.floor(x / 120) * 100003 + Math.floor(z / 120);
          if (key !== prevKey) { prevKey = key; grid.add(x, z, { e: e.id, i }); }
        }
      }
    }
    edgeGrid = grid;
    return grid;
  };
  const nearestNode: RoadGraph['nearestNode'] = (x, z, maxR, mainOnly = true) => {
    let best: GNode | null = null, bd = maxR;
    nodeGrid.query(x - maxR, z - maxR, x + maxR, z + maxR, (id) => {
      const n = nodes[id]; if (!n.out.length) return;
      if (mainOnly && !edges[n.out[0]].main) return;
      const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; }
    });
    return best;
  };
  const nearestEdge: RoadGraph['nearestEdge'] = (x, z, maxR) => {
    let best: { edge: GEdge; s: number; d: number } | null = null;
    getEdgeGrid().query(x - maxR, z - maxR, x + maxR, z + maxR, (o) => {
      const e = edges[o.e], a = e.pts[o.i], b = e.pts[o.i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)), d = Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
      if (d < maxR && (!best || d < best.d)) best = { edge: e, s: e.cum[o.i] + Math.sqrt(l2) * t, d };
    });
    return best;
  };
  const edgesNear: RoadGraph['edgesNear'] = (x, z, r) => {
    const seen = new Set<number>(), out: GEdge[] = [];
    getEdgeGrid().query(x - r, z - r, x + r, z + r, (o) => { if (!seen.has(o.e)) { seen.add(o.e); out.push(edges[o.e]); } });
    return out;
  };
  const mainEdges = edges.filter((e) => e.main).length;
  const junctions = nodes.filter((n) => n.out.length >= 3).length;
  void project;
  return { nodes, edges, nearestNode, nearestEdge, edgesNear, stats: { roads: roads.length, junctions, edges: edges.length, mainEdges, km: edges.reduce((s, e) => s + e.len, 0) / 2000 } };
}

/**
 * Shortest travel time between two nodes (A* with an optional extra cost per edge, e.g. for crowding).
 * Returns the directed edge ids from `from` to `to`, or null.
 */
export function shortestPath(g: RoadGraph, from: number, to: number, extra?: (e: GEdge) => number): number[] | null {
  if (from === to) return [];
  const N = g.nodes.length, gs = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const goal = g.nodes[to], H = (n: number): number => Math.hypot(g.nodes[n].x - goal.x, g.nodes[n].z - goal.z) / 30;
  const open = new Heap<number>(); gs[from] = 0; open.push(H(from), from);
  const closed = new Uint8Array(N);
  for (let it = 0; it < 400000; it++) {
    const top = open.pop(); if (!top) return null;
    const n = top.val; if (closed[n]) continue; closed[n] = 1;
    if (n === to) break;
    for (const ei of g.nodes[n].out) {
      const e = g.edges[ei]; if (!e.main) continue;
      const c = gs[n] + e.len / e.speed + (extra ? extra(e) : 0);
      if (c < gs[e.b]) { gs[e.b] = c; prev[e.b] = ei; open.push(c + H(e.b), e.b); }
    }
  }
  if (prev[to] < 0) return null;
  const path: number[] = [];
  for (let n = to; n !== from;) { const ei = prev[n]; path.push(ei); n = g.edges[ei].a; }
  return path.reverse();
}
