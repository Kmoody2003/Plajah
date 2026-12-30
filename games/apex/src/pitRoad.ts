// The pit road at a circuit, laid out the way real circuits do it:
//  - the pit lane runs alongside the START/FINISH STRAIGHT, beside the grid, and nowhere else;
//  - the entry splits off the track edge at the start of the straight (just after the last corner), the exit rejoins at its end
//    (before turn one), both as long tapers;
//  - the lane follows the track at track level (a strip on the ground, not a slab); the pit wall stands between the track and the
//    lane; one team garage per car stands behind the lane, each bay square to the straight;
//  - the inside of the circuit is preferred (where pit entries sit, on the inside of the last corner), the outside only if the inside
//    is blocked; a site is refused if any part of it is nearer another piece of track than its own straight, on water, on a
//    building or another road, or on a slope. A circuit with no straight that passes gets no pit road rather than a bad one.
// planPitRoad() picks the site once, when the world is built (so trees and props keep off it: pitFootprint()); buildPitRoad()
// builds it for a race. Built from merged geometry with a handful of shared materials and no lights.

import * as THREE from 'three/webgpu';
import { PitGear } from './pitGear';
import { PitCrew } from './pitCrew';

export interface PitTeam { name: string; number: number; color: number; isPlayer: boolean }
export interface PitBay { door: THREE.Vector3; yaw: number }
export interface PitRoad { group: THREE.Group; playerBay: PitBay | null; dispose(): void }

interface Pt { x: number; z: number; hx: number; hz: number }
export interface PitPlan {
  /** +1: garages on the right of the direction of travel, -1: on the left */
  side: 1 | -1;
  /** the track's centre line at 2 m steps around the start line, in driving order, with its heading */
  pts: Pt[];
  /** lane extent (indices into pts), taper length in steps, the garage row's first index and how many bays it holds */
  e0: number; e1: number; taper: number; g0: number; bays: number;
  trackHalf: number;
  /** the garages are on the inside of the loop */
  inside: boolean;
}

const STEP = 2, BAY_W = 12, BAY_D = 14, BAY_H = 6.2, DOOR_H = 4.4, LANE_W = 10, TAPER_M = 44;
const bayStep = BAY_W / STEP;
type Offs = { wall: number; laneIn: number; laneOut: number; front: number; back: number };
/** distances from the track's centre line */
const offs = (half: number): Offs => {
  const wall = half + 1.4, laneIn = half + 2.2, laneOut = laneIn + LANE_W, front = laneOut + 1.2;
  return { wall, laneIn, laneOut, front, back: front + BAY_D };
};

/** the track resampled at 2 m (a closed loop wraps back to its first point) */
function resample(route: { x: number; z: number }[], closed: boolean): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const pts = closed ? [...route, route[0]] : route;
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.z - a.z);
    let t = carry;
    while (t < L) { out.push({ x: a.x + (b.x - a.x) * (t / L), z: a.z + (b.z - a.z) * (t / L) }); t += STEP; }
    carry = t - L;
  }
  return out;
}

/** nearest distance to the whole track (the straight itself included), from a hash of 2 m points, capped at maxR */
function distField(pts: { x: number; z: number }[]): (x: number, z: number, maxR: number) => number {
  const C = 16, h = new Map<number, number[]>();
  for (const p of pts) { const k = Math.floor(p.x / C) * 65536 + Math.floor(p.z / C); let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(p.x, p.z); }
  return (x, z, maxR) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C), n = Math.ceil(maxR / C);
    let best = maxR;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const a = h.get((cx + i) * 65536 + cz + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) { const d = Math.hypot(a[k] - x, a[k + 1] - z); if (d < best) best = d; }
    }
    return best;
  };
}

function insidePoly(poly: { x: number; z: number }[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
  }
  return c;
}

export interface PlanOpts {
  route: { x: number; z: number }[];
  /** the bays to make room for; fewer are tried, down to `minBays`, when the straight is short */
  bays: number; minBays: number;
  trackHalf: number;
  groundH(x: number, z: number): number;
  wet(x: number, z: number): boolean;
  /** buildings, other roads: anything the lane or the garages must not stand on */
  blocked(x: number, z: number): boolean;
  /** how far along the route the start/finish line is, in metres (default 0: at its first point) */
  startM?: number;
}

/** 0 at the lane's ends (on the track edge), 1 along its full-width part */
function laneFrac(i: number, e0: number, e1: number, taper: number): number {
  const u = Math.min(1, Math.max(0, (i - e0) / taper), Math.max(0, (e1 - i) / taper));
  return u * u * (3 - 2 * u);
}
const laneInAt = (f: number, O: Offs, half: number): number => half - 1.35 + (O.laneIn - half + 1.35) * f;
const laneOutAt = (f: number, O: Offs, half: number): number => half + (O.laneOut - half) * f;

/** chooses the site, or null when the circuit has no straight at its start that can take a pit lane */
export function planPitRoad(o: PlanOpts): PitPlan | null {
  if (o.route.length < 8) return null;
  const closed = Math.hypot(o.route[0].x - o.route[o.route.length - 1].x, o.route[0].z - o.route[o.route.length - 1].z) < 40;
  const raw = resample(o.route, closed);
  if (raw.length < 60) return null;
  const si = Math.round((o.startM ?? 0) / STEP);
  // a window of the track around the start line: unrolled across the line on a loop, clipped on an open route
  const W = Math.min(260, Math.floor(raw.length / 2) - 2), win: { x: number; z: number }[] = [];
  let m = 0;
  for (let k = -W; k <= W; k++) {
    let i = si + k;
    if (closed) i = ((i % raw.length) + raw.length) % raw.length; else if (i < 0 || i >= raw.length) continue;
    if (k === 0) m = win.length;
    win.push(raw[i]);
  }
  const pts: Pt[] = win.map((p, i) => {
    const a = win[Math.max(0, i - 3)], b = win[Math.min(win.length - 1, i + 3)], L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: p.x, z: p.z, hx: (b.x - a.x) / L, hz: (b.z - a.z) / L };
  });
  const dist = distField(raw), taper = Math.round(TAPER_M / STEP), O = offs(o.trackHalf);
  const p = pts[m], rightInside = closed ? insidePoly(raw, p.x + p.hz * 60, p.z - p.hx * 60) : null;
  const order: (1 | -1)[] = rightInside === false ? [-1, 1] : [1, -1];
  const cosLim = Math.cos((14 * Math.PI) / 180);
  // the straight through point c: outwards while the heading stays within 14 degrees of the heading at c
  const tryAt = (c: number): PitPlan | null => {
    const ok = (i: number): boolean => pts[i].hx * pts[c].hx + pts[i].hz * pts[c].hz >= cosLim;
    let a = c, b = c;
    while (a > 0 && ok(a - 1)) a--;
    while (b < pts.length - 1 && ok(b + 1)) b++;
    for (let bays = o.bays; bays >= o.minBays; bays--) {
      const row = bays * bayStep;
      if (b - a < row + 2 * taper + 8) continue;
      // the garages centred just behind the line (where the grid stands), clamped inside the straight
      const g0 = Math.max(a + taper + 4, Math.min(b - taper - 4 - row, Math.round(m - row * 0.6)));
      const e0 = g0 - taper - 4, e1 = g0 + row + taper + 4;
      let best: { side: 1 | -1; slope: number } | null = null;
      for (const side of order) {
        const slope = checkSide(pts, side, e0, e1, taper, g0, bays, O, o, dist);
        if (slope === null) continue;
        if (rightInside !== null) { best = { side, slope }; break; }                   // a loop: the first side that fits (inside first)
        if (!best || slope < best.slope) best = { side, slope };                       // an open route: the flatter side
      }
      if (best) return { side: best.side, pts, e0, e1, taper, g0, bays, trackHalf: o.trackHalf, inside: rightInside !== null && (best.side === 1) === rightInside };
    }
    return null;
  };
  // the start/finish straight first; when the line sits in a curve or the straight is blocked, the nearest straight either side
  // of the line (the pit lane then runs just before or just after it, as on a real circuit whose line is off the pit straight)
  const first = tryAt(m);
  if (first) return first;
  for (let k = 10; k <= W; k += 10) {
    for (const c of [m - k, m + k]) {
      if (c < 0 || c >= pts.length) continue;
      const plan = tryAt(c);
      if (plan) return plan;
    }
  }
  return null;
}

/** the side's slope over the garage row, or null if anything of the lane or the garages is blocked */
function checkSide(pts: Pt[], side: 1 | -1, e0: number, e1: number, taper: number, g0: number, bays: number, O: Offs, o: PlanOpts, dist: (x: number, z: number, r: number) => number): number | null {
  const at = (i: number, d: number): { x: number; z: number } => { const q = pts[i]; return { x: q.x + q.hz * side * d, z: q.z - q.hx * side * d }; };
  for (let i = e0; i <= e1; i += 2) {
    const f = laneFrac(i, e0, e1, taper), di = laneInAt(f, O, o.trackHalf), dout = laneOutAt(f, O, o.trackHalf);
    for (const d of [Math.min(O.wall, di), di, (di + dout) / 2, dout]) {
      const q = at(i, d);
      if (dist(q.x, q.z, d + 2) < d - 1.2) return null;                                // another piece of track is nearer than this straight
      if (o.wet(q.x, q.z)) return null;
      if (d > o.trackHalf + 3 && o.blocked(q.x, q.z)) return null;
    }
  }
  const hs: number[] = [];
  for (let i = g0; i <= Math.min(pts.length - 1, g0 + bays * bayStep); i += 2) for (const d of [O.front, O.front + BAY_D / 2, O.back, O.back + 2]) {
    const q = at(i, d);
    if (dist(q.x, q.z, d + 2) < d - 1.2) return null;
    if (o.wet(q.x, q.z) || o.blocked(q.x, q.z)) return null;
    hs.push(o.groundH(q.x, q.z));
  }
  const slope = Math.max(...hs) - Math.min(...hs);
  return slope <= 4 ? slope : null;
}

/** a test for "is this point on the pit road's ground" (lane, wall, garages, with a margin): trees, grass and props keep off it */
export function pitFootprint(plan: PitPlan): (x: number, z: number, pad: number) => boolean {
  const O = offs(plan.trackHalf), s = plan.side, out: { x: number; z: number }[] = [];
  const at = (i: number, d: number): void => { const q = plan.pts[i]; out.push({ x: q.x + q.hz * s * d, z: q.z - q.hx * s * d }); };
  for (let i = plan.e0; i <= plan.e1; i++) {
    const f = laneFrac(i, plan.e0, plan.e1, plan.taper);
    for (let d = Math.min(O.wall, laneInAt(f, O, plan.trackHalf)) - 0.5; d <= laneOutAt(f, O, plan.trackHalf) + 1.5; d += 1.5) at(i, d);
  }
  for (let i = plan.g0 - 1; i <= Math.min(plan.pts.length - 1, plan.g0 + plan.bays * bayStep + 1); i++) for (let d = O.laneOut; d <= O.back + 3; d += 1.5) at(i, d);
  const C = 8, h = new Map<number, number[]>();
  for (const q of out) { const k = Math.floor(q.x / C) * 65536 + Math.floor(q.z / C); let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(q.x, q.z); }
  // the footprint's bounds: grass, plants and wildlife ask this for every point they test, almost all of them nowhere near a pit lane
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const q of out) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.z < z0) z0 = q.z; if (q.z > z1) z1 = q.z; }
  return (x, z, pad) => {
    const r = 1.2 + pad;
    if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) return false;
    const n = Math.ceil(r / C), cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const a = h.get((cx + i) * 65536 + cz + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) if (Math.hypot(a[k] - x, a[k + 1] - z) < r) return true;
    }
    return false;
  };
}

// Use the same stations for barrier cuts and physics. Only the two merge
// zones connect the racing surface to the lane behind the concrete divider.
export function pitSection(plan: PitPlan, x: number, z: number) {
  let best = Infinity, index = -1;
  for (let i = plan.e0; i <= plan.e1; i++) {
    const p = plan.pts[i], d = (x-p.x)**2 + (z-p.z)**2;
    if (d < best) { best = d; index = i; }
  }
  const p = plan.pts[index];
  const station = index + ((x-p.x)*p.hx + (z-p.z)*p.hz) / STEP;
  if (station < plan.e0 || station > plan.e1) return;
  const lateral = ((x-p.x)*p.hz - (z-p.z)*p.hx)*plan.side;
  const O = offs(plan.trackHalf);
  const outer = laneOutAt(laneFrac(station,plan.e0,plan.e1,plan.taper), O, plan.trackHalf);
  if (lateral < 0 || lateral > O.back + 4) return;
  return { lateral, outer, wall: O.wall, merge: station < plan.e0+plan.taper || station > plan.e1-plan.taper };
}

function boardTexture(teams: PitTeam[]): THREE.CanvasTexture {
  const w = 512, h = 96, c = document.createElement('canvas'); c.width = w; c.height = h * Math.max(1, teams.length);
  const g = c.getContext('2d')!;
  teams.forEach((t, i) => {
    const y = i * h, col = '#' + t.color.toString(16).padStart(6, '0');
    g.fillStyle = '#0d0f15'; g.fillRect(0, y, w, h);
    g.fillStyle = col; g.fillRect(0, y, 104, h); g.fillRect(0, y + h - 8, w, 8);
    g.fillStyle = '#fff'; g.font = '800 62px Outfit, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(t.number), 52, y + h / 2 + 2);
    g.textAlign = 'left'; g.font = `800 ${t.isPlayer ? 52 : 46}px Outfit, sans-serif`;
    g.fillStyle = t.isPlayer ? '#ffd166' : '#ffffff';
    g.fillText(t.name.toUpperCase(), 124, y + h / 2 + 2, w - 140);
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

/** triangles appended to arrays: one merged geometry per material */
class Merge {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  add(geo: THREE.BufferGeometry, m: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      this.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      this.idx.push(base + i);
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }
  addUvRect(geo: THREE.BufferGeometry, m: THREE.Matrix4, u0: number, v0: number, u1: number, v1: number): void {
    const u = geo.getAttribute('uv');
    for (let i = 0; i < u.count; i++) u.setXY(i, u0 + u.getX(i) * (u1 - u0), v0 + u.getY(i) * (v1 - v0));
    this.add(geo, m);
  }
  /** a ground-hugging strip from rows of (one edge, other edge) points, facing up */
  strip(rows: [THREE.Vector3, THREE.Vector3][]): void {
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = rows[i - 1], [c, d] = rows[i], base = this.pos.length / 3;
      for (const q of [a, b, c, d]) { this.pos.push(q.x, q.y, q.z); this.nor.push(0, 1, 0); this.uv.push(0, 0); }
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0;   // (b-a) x (c-a) has +y
      if (up) this.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      else this.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function buildPitRoad(plan: PitPlan, teamsIn: PitTeam[], groundH: (x: number, z: number) => number, added?: (o: THREE.Object3D) => void): PitRoad {
  // as many bays as the site holds; the player always gets one
  let teams = teamsIn.slice(0, plan.bays);
  const me = teamsIn.find((t) => t.isPlayer);
  if (me && !teams.includes(me)) teams = [...teams.slice(0, plan.bays - 1), me];
  const n = Math.max(1, teams.length), O = offs(plan.trackHalf), s = plan.side, half = plan.trackHalf;
  const P = (i: number, d: number, lift: number): THREE.Vector3 => {
    const q = plan.pts[Math.max(0, Math.min(plan.pts.length - 1, i))], x = q.x + q.hz * s * d, z = q.z - q.hx * s * d;
    return new THREE.Vector3(x, groundH(x, z) + lift, z);
  };
  const group = new THREE.Group(); group.name = 'pit-road';
  const concrete = new THREE.MeshStandardMaterial({ color: 0xc9c6bf, roughness: 0.86 });
  const cladding = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.55, metalness: 0.35 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const door = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.45, metalness: 0.6 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const paint = new THREE.MeshBasicMaterial({ color: 0xf2f2ee, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const boardTex = boardTexture(teams);
  const board = new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false });
  const mConcrete = new Merge(), mClad = new Merge(), mAsphalt = new Merge(), mDoor = new Merge(), mGlow = new Merge(), mPaint = new Merge(), mBoard = new Merge();

  // the lane: a strip on the ground from the entry taper to the exit taper, with painted edges
  const laneRows: [THREE.Vector3, THREE.Vector3][] = [], inner: [THREE.Vector3, THREE.Vector3][] = [], outer: [THREE.Vector3, THREE.Vector3][] = [];
  for (let i = plan.e0; i <= plan.e1; i++) {
    const f = laneFrac(i, plan.e0, plan.e1, plan.taper), di = laneInAt(f, O, half), dout = laneOutAt(f, O, half);
    laneRows.push([P(i, di, 0.05), P(i, dout, 0.05)]);
    inner.push([P(i, di + 0.15, 0.07), P(i, di + 0.4, 0.07)]);
    outer.push([P(i, dout - 0.4, 0.07), P(i, dout - 0.15, 0.07)]);
  }
  mAsphalt.strip(laneRows); mPaint.strip(inner); mPaint.strip(outer);
  // the pit wall between the track and the lane, along the full-width part (the tapers stay open: they are the way in and out)
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = plan.e0 + plan.taper; i < plan.e1 - plan.taper; i += 2) {
    const a = P(i, O.wall, 0), b = P(i + 2, O.wall, 0), L = a.distanceTo(b), yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const yLo = Math.min(a.y, b.y) - 0.6, yHi = Math.max(a.y, b.y) + 1.2;
    mConcrete.add(new THREE.BoxGeometry(0.6, yHi - yLo, L + 0.04), new THREE.Matrix4().compose(new THREE.Vector3((a.x + b.x) / 2, (yLo + yHi) / 2, (a.z + b.z) / 2), new THREE.Quaternion().setFromAxisAngle(yAxis, yaw), new THREE.Vector3(1, 1, 1)));
  }
  // the garage bays, each square to the straight where it stands; the floor at the highest ground under it, a plinth to the lowest
  let playerBay: PitBay | null = null; const gear = new PitGear(), crew = new PitCrew();
  teams.forEach((t, k) => {
    const i = Math.min(plan.pts.length - 1, plan.g0 + Math.round((k + 0.5) * bayStep));
    const p = plan.pts[i], ox = p.hz * s, oz = -p.hx * s;                                   // outwards, away from the track
    const c = P(i, O.front + BAY_D / 2, 0);
    let yTop = Math.max(P(i, O.front, 0).y, P(i, O.laneOut, 0).y), yLow = Infinity;
    for (const [da, dd] of [[-BAY_W / 2, O.front], [BAY_W / 2, O.front], [-BAY_W / 2, O.back], [BAY_W / 2, O.back], [0, O.front + BAY_D / 2]]) {
      const x = p.x + ox * dd + p.hx * da, z = p.z + oz * dd + p.hz * da, y = groundH(x, z);
      yTop = Math.max(yTop, y); yLow = Math.min(yLow, y);
    }
    const drop = yTop - yLow + 0.6;
    const q = new THREE.Quaternion().setFromAxisAngle(yAxis, Math.atan2(ox, oz));         // bay-local +z = outwards; -z faces the lane
    const origin = new THREE.Vector3(c.x, yTop + 0.04, c.z);
    const at = (x: number, y: number, z: number, turn = 0): THREE.Matrix4 =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z).applyQuaternion(q).add(origin), turn ? q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, turn)) : q, new THREE.Vector3(1, 1, 1));
    const zf = -BAY_D / 2, zb = BAY_D / 2;
    mConcrete.add(new THREE.BoxGeometry(BAY_W, 0.1 + drop, BAY_D + 1.2), at(0, -drop / 2, -0.6));                 // floor + apron to the lane
    mConcrete.add(new THREE.BoxGeometry(BAY_W + 0.6, BAY_H + drop, 0.5), at(0, (BAY_H - drop) / 2, zb));            // back wall
    mConcrete.add(new THREE.BoxGeometry(BAY_W + 0.6, 0.6, BAY_D + 0.5), at(0, BAY_H + 0.3, 0));                     // roof
    for (const x of [-BAY_W / 2, BAY_W / 2]) mConcrete.add(new THREE.BoxGeometry(0.6, BAY_H + drop, BAY_D), at(x, (BAY_H - drop) / 2, 0));
    mClad.add(new THREE.BoxGeometry(BAY_W + 0.6, 0.35, 4.6), at(0, BAY_H + 0.2, zf - 2.3));                         // canopy over the lane side
    mClad.add(new THREE.BoxGeometry(BAY_W + 0.6, 1.5, 0.3), at(0, BAY_H - 0.55, zf - 0.15));                        // fascia
    const v1 = 1 - k / n, v0 = 1 - (k + 1) / n;
    mBoard.addUvRect(new THREE.PlaneGeometry(BAY_W - 1.6, 1.2), at(0, BAY_H - 0.55, zf - 0.32, Math.PI), 0, v0, 1, v1);   // team board, facing the lane
    mGlow.add(new THREE.PlaneGeometry(BAY_W - 1.2, BAY_H - 0.9), at(0, (BAY_H - 0.9) / 2, zb - 0.3, Math.PI));      // lit back wall
    mGlow.add(new THREE.BoxGeometry(BAY_W - 3, 0.08, 0.5), at(0, BAY_H - 1.0, 0));                                  // ceiling light bar
    const open = t.isPlayer ? 0.75 : 0.35 + ((k * 37) % 5) * 0.08, doorH = DOOR_H * (1 - open);
    mDoor.add(new THREE.BoxGeometry(BAY_W - 1.4, doorH, 0.12), at(0, DOOR_H - doorH / 2, zf + 0.3));
    mClad.add(new THREE.BoxGeometry(BAY_W - 1.0, BAY_H - DOOR_H - 1.4, 0.2), at(0, DOOR_H + (BAY_H - DOOR_H - 1.4) / 2, zf + 0.25));
    mPaint.add(new THREE.BoxGeometry(BAY_W - 2.4, 0.02, 0.18), at(0, 0.06, zf - 0.9));                               // the team's box line on the apron
    gear.bay(at, t.color, k + 1, t.isPlayer); crew.bay(at, t.color, k, t.isPlayer);
    if (t.isPlayer) playerBay = { door: new THREE.Vector3(0, 0, zf).applyQuaternion(q).add(origin), yaw: Math.atan2(-ox, -oz) };
  });
  const mesh = (mm: Merge, mat: THREE.Material, shadow: boolean): void => {
    if (!mm.pos.length) return;
    const me2 = new THREE.Mesh(mm.build(), mat); me2.castShadow = shadow; me2.receiveShadow = true; group.add(me2);
  };
  mesh(mConcrete, concrete, true); mesh(mClad, cladding, true); mesh(mAsphalt, asphalt, false); mesh(mDoor, door, true);
  mesh(mGlow, glow, false); mesh(mPaint, paint, false); mesh(mBoard, board, false);
  const kit = gear.build(); group.add(kit.group); const people = crew.build(group, (o) => added?.(o));
  return {
    group, playerBay,
    dispose(): void {
      group.removeFromParent(); kit.dispose(); people.dispose();
      group.traverse((c) => { const m2 = c as THREE.Mesh; if (m2.isMesh) m2.geometry.dispose(); });
      for (const m2 of [concrete, cladding, asphalt, door, glow, paint, board]) m2.dispose();
      boardTex.dispose();
    },
  };
}
