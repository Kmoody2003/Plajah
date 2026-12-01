import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { PathHash, samplePath, type PathPt } from '../venues/geom';
import { Strip, frameAt, signBoard, venueMats } from '../venues/kit';

// Off-road trails (tools/plan_trails.py routed them over the terrain): 4x4 two-tracks, enduro single-track for motorbikes, walking paths, and boardwalks
// across the marshes. A trail is drawn as a strip lying on the terrain mesh as it is drawn (meshH), not graded: off-road trails stay rough. Each has a
// trailhead with a sign, way-marker posts in its colour, and the walks end at an overlook with a deck and a bench.

export type TrailKind = 'jeep' | 'moto' | 'hike' | 'boardwalk';
export interface TrailSpec {
  id: string; name: string; kind: TrailKind; half: number; loop: boolean; length_m: number; climb_m: number;
  trailhead: [number, number]; overlook: [number, number] | null; xz: number[][]; marsh?: string;
}
export const TRAIL_LABEL: Record<TrailKind, string> = { jeep: '4x4 TRAIL', moto: 'ENDURO SINGLE-TRACK', hike: 'WALKING TRAIL', boardwalk: 'MARSH BOARDWALK' };
export const TRAIL_COLOR: Record<TrailKind, string> = { jeep: '#e0533a', moto: '#ff8a1f', hike: '#f2c200', boardwalk: '#7fd1b9' };

export interface Trail { spec: TrailSpec; P: PathPt[]; hash: PathHash; bounds: [number, number, number, number] }

/** an open (or closed) polyline every `step` metres; samplePath closes the loop, so an open trail is sampled leg by leg */
function sampleOpen(xz: number[][], step: number): PathPt[] {
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i < xz.length - 1; i++) {
    const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / step));
    for (let k = 0; k < n; k++) pts.push({ x: a[0] + (b[0] - a[0]) * k / n, z: a[1] + (b[1] - a[1]) * k / n });
  }
  const last = xz[xz.length - 1]; pts.push({ x: last[0], z: last[1] });
  let s = 0;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    if (i > 0) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    return { x: p.x, z: p.z, s, tx: dx / l, tz: dz / l, nx: -dz / l, nz: dx / l };
  });
}

export function makeTrail(spec: TrailSpec): Trail {
  const P = spec.loop ? samplePath(spec.xz.map((q) => ({ x: q[0], z: q[1] })), 4) : sampleOpen(spec.xz, 4);
  const b: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9];
  for (const p of P) { b[0] = Math.min(b[0], p.x); b[1] = Math.min(b[1], p.z); b[2] = Math.max(b[2], p.x); b[3] = Math.max(b[3], p.z); }
  return { spec, P, hash: new PathHash(P), bounds: b };
}

/** within `r` of the trail's edge */
export function trailNear(T: Trail, x: number, z: number, r: number): boolean {
  const [x0, z0, x1, z1] = T.bounds, R = T.spec.half + r + 2;
  if (x < x0 - R || x > x1 + R || z < z0 - R || z > z1 + R) return false;
  const h = T.hash.nearest(x, z, R + 6);
  return h.i >= 0 && h.d <= T.spec.half + r;
}

let trailMat: THREE.MeshStandardMaterial | null = null;
function material(): THREE.MeshStandardMaterial {
  if (!trailMat) { trailMat = venueMats().dirt.clone(); trailMat.polygonOffset = true; trailMat.polygonOffsetFactor = -2; trailMat.polygonOffsetUnits = -2; }
  return trailMat;
}

/** the boardwalk deck's height at a point of the walk: half a metre over the marsh water, never under the ground */
export function boardwalkY(T: Trail, i: number, ground: (x: number, z: number) => number, level: number): number {
  const p = T.P[i];
  return Math.max(level + 0.55, ground(p.x, p.z) + 0.35);
}

export interface TrailBuild { group: THREE.Group; surfaces: THREE.Mesh[] }

export function buildTrail(T: Trail, ground: (x: number, z: number) => number, marshLevel?: number): TrailBuild {
  const S = T.spec, P = T.P, n = P.length;
  const group = new THREE.Group(); group.name = 'circuit:trail_' + S.id;
  const surfaces: THREE.Mesh[] = [];
  const kit = new DetailBatch('Trail ' + S.id);
  if (S.kind === 'boardwalk') {
    // a timber deck on posts, planks across it, a low rail on one side
    const deck = new Strip(), rows: number[] = [], H = S.half;
    for (let i = 0; i < n; i++) {
      const p = P[i], y = boardwalkY(T, i, ground, marshLevel ?? ground(p.x, p.z));
      const plank = Math.floor(p.s / 0.3) % 2 ? 0x8f8270 : 0x7f7362;                     // weathered grey timber
      rows.push(deck.row([-H, H].map((o, c) => ({ x: p.x + p.nx * o, y, z: p.z + p.nz * o, u: c, v: p.s / 1.2, c: plank }))));
      if (i % 2 === 0) for (const o of [-H + 0.1, H - 0.1]) kit.box(p.x + p.nx * o, (y + ground(p.x, p.z) - 0.6) / 2, p.z + p.nz * o, 0.16, Math.max(0.2, y - ground(p.x, p.z) + 0.6), 0.16, 0x5e4630);
      if (i % 2 === 0) kit.box(p.x + p.nx * (H - 0.05), y + 0.5, p.z + p.nz * (H - 0.05), 0.08, 1.0, 0.08, 0x6e5338);
    }
    for (let i = 0; i < n - 1; i++) deck.join(rows[i], rows[i + 1], 2, true);
    const m = deck.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), 'boardwalk ' + S.id);
    m.castShadow = true;
    group.add(m); surfaces.push(m);
    for (let i = 0; i < n - 2; i += 2) {                                             // the hand rail
      const a = P[i], b = P[i + 2], ya = boardwalkY(T, i, ground, marshLevel ?? 0) + 1.0, yb = boardwalkY(T, i + 2, ground, marshLevel ?? 0) + 1.0;
      kit.beam([a.x + a.nx * (H - 0.05), ya, a.z + a.nz * (H - 0.05)], [b.x + b.nx * (H - 0.05), yb, b.z + b.nz * (H - 0.05)], 0.07, 0x6e5338, 0);
    }
  } else {
    // the trail strip on the drawn terrain: ruts for a 4x4, one worn line for a bike, a narrow path for walkers, its edges fading into the grass
    const H = S.half, cols = S.kind === 'jeep' ? [-H - 0.6, -H, -H + 0.7, -0.35, 0.35, H - 0.7, H, H + 0.6] : S.kind === 'moto' ? [-H - 0.4, -H, 0, H, H + 0.4] : [-H - 0.3, -H, H, H + 0.3];
    const shade = (c: number, k: number): number => {
      const edge = c === 0 || c === k - 1;
      if (edge) return 0x9aa070;                                                     // grass-tinted edge
      if (S.kind === 'jeep') return c === 3 || c === 4 ? 0xb4b48a : 0xe0d6c6;        // a grassy crown between the ruts
      return S.kind === 'moto' ? 0xd8cebe : 0xf2ece0;
    };
    const s = new Strip(), rows: number[] = [];
    const m = S.loop ? n + 1 : n;
    for (let k = 0; k < m; k++) {
      const p = P[k % n];
      rows.push(s.row(cols.map((o, c) => { const x = p.x + p.nx * o, z = p.z + p.nz * o; return { x, y: ground(x, z) + (c === 0 || c === cols.length - 1 ? 0.02 : 0.07), z, u: o / 3, v: p.s / 3, c: shade(c, cols.length) }; })));
    }
    for (let k = 0; k < m - 1; k++) s.join(rows[k], rows[k + 1], cols.length, true);
    const mesh = s.mesh(material(), 'trail ' + S.id);
    group.add(mesh);
  }
  // way-marker posts in the trail's colour (every 120 m on the walks, 200 m on the motor trails)
  const col = new THREE.Color(TRAIL_COLOR[S.kind]).getHex(), every = S.kind === 'hike' ? 30 : S.kind === 'boardwalk' ? 1e9 : 50;
  for (let i = 10; i < n - 5; i += every) {
    const p = P[i], o = (S.half + 1.1) * (i % 2 ? 1 : -1), x = p.x + p.nx * o, z = p.z + p.nz * o, y = ground(x, z);
    kit.box(x, y + 0.6, z, 0.14, 1.2, 0.14, 0x6b5238);
    kit.box(x, y + 1.15, z, 0.16, 0.18, 0.16, col);
  }
  // the trailhead: a gravel pull-off, a kiosk with the trail's name
  {
    const [hx, hz] = S.trailhead, p = P[0], yaw = Math.atan2(p.tx, p.tz), y = ground(hx, hz);
    frameAt(kit, hx, y, hz, yaw);
    kit.box(0, 0.04, -6, 14, 0.08, 10, 0xa39a86);
    for (const sx of [-1.4, 1.4]) kit.box(sx, 1.25, 0, 0.18, 2.5, 0.18, 0x5e4630);
    kit.box(0, 2.65, 0, 3.4, 0.16, 0.9, 0x4a3726);
    frameAt(kit, 0, 0, 0, 0);
    const sign = signBoard(S.name.toUpperCase(), 2.6, 0.9, '#2a1d12', '#f6efe2', TRAIL_COLOR[S.kind]);
    sign.position.set(hx, y + 1.95, hz); sign.rotation.y = yaw + Math.PI;
    group.add(sign);
    const sub = signBoard(`${TRAIL_LABEL[S.kind]} · ${(S.length_m / 1000).toFixed(1)} KM${S.climb_m ? ` · ${S.climb_m} M CLIMB` : ''}`, 2.6, 0.32, '#2a1d12', '#e8dcc6', TRAIL_COLOR[S.kind]);
    sub.position.set(hx, y + 1.35, hz); sub.rotation.y = yaw + Math.PI;
    group.add(sub);
  }
  // an overlook at the end of a walk: a timber deck, a rail and a bench, facing on along the trail
  if (S.overlook && S.kind === 'hike') {
    const [ox, oz] = S.overlook, p = P[n - 1], yaw = Math.atan2(p.tx, p.tz), y = ground(ox, oz);
    frameAt(kit, ox, y, oz, yaw);
    kit.box(0, 0.3, 3, 6, 0.2, 5, 0x7a5c3e);
    for (const [sx, sz] of [[-2.8, 0.7], [2.8, 0.7], [-2.8, 5.3], [2.8, 5.3]]) kit.box(sx, 0.1, sz, 0.2, 0.6, 0.2, 0x5e4630);
    kit.box(0, 1.25, 5.45, 6, 0.08, 0.08, 0x6e5338); kit.box(0, 0.8, 5.45, 6, 0.06, 0.06, 0x6e5338);
    for (const sx of [-2.9, 0, 2.9]) kit.box(sx, 0.85, 5.45, 0.1, 1.0, 0.1, 0x5e4630);
    kit.box(0, 0.8, 1.6, 2.2, 0.08, 0.45, 0x6e5338); kit.box(0, 1.1, 1.38, 2.2, 0.4, 0.06, 0x6e5338);
    frameAt(kit, 0, 0, 0, 0);
  }
  group.add(kit.build());
  return { group, surfaces };
}
