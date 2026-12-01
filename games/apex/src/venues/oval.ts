import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { catchFence, type FencePoint } from '../catchFence';
import { pitGarage } from '../trackArchitecture';
import { PathHash, curvature, eachCell, samplePath, smoothLoop, type HeightGrid, type P2, type PathPt } from './geom';
import { Strip, frameAt, lightMast, signBoard, standBlock, venueMats } from './kit';

// A traditional NASCAR-style speedway: a 1.5-mile class oval, counter-clockwise (left turns), two long straights joined by 180 degree turns with
// clothoid easements, so the banking rolls in from 6 degrees on the straights to 24 in the turns without a step. The racing surface is its own mesh,
// banked across its width; the apron and the infield are flat. The ground is graded under it before the terrain is meshed.

export interface OvalSpec {
  id: string; name: string; x: number; z: number; heading: number;
  straight: number; radius: number; easement: number; width: number; bankTurn: number; bankStraight: number; apron: number; level: number;
}
export interface OvalDesign {
  spec: OvalSpec;
  P: PathPt[];                 // the centre line every 2 m, counter-clockwise, s = 0 mid front stretch
  bank: number[];              // banking at each point (radians)
  inward: 1 | -1;              // the infield lies along inward * n
  half: number; apron: number; level: number; yIn: number;
  hash: PathHash;
  centre: P2;
  length: number;
}

const STEP = 2;

/** the speedway's centre line and banking from its numbers; `level` is the infield's ground height */
export function designOval(spec: OvalSpec, level: number): OvalDesign {
  const S = spec.straight, R = spec.radius, E = spec.easement, k0 = 1 / R;
  const arc = (Math.PI - k0 * E) / k0;
  // curvature as a function of distance along one lap, starting mid front stretch
  const segs: [number, (t: number) => number][] = [
    [S / 2, () => 0], [E, (t) => k0 * t], [arc, () => k0], [E, (t) => k0 * (1 - t)],
    [S, () => 0], [E, (t) => k0 * t], [arc, () => k0], [E, (t) => k0 * (1 - t)], [S / 2, () => 0],
  ];
  const pts: P2[] = [];
  let u = 0, v = 0, phi = 0;
  const ds = 0.25;
  for (const [L, kf] of segs) {
    const n = Math.round(L / ds);
    for (let q = 0; q < n; q++) {
      const km = kf((q + 0.5) / n);
      const pm = phi + km * ds / 2;
      if ((pts.length === 0) || q % 8 === 0) pts.push({ x: u, z: v });
      u += Math.cos(pm) * ds; v += Math.sin(pm) * ds; phi += km * ds;
    }
  }
  // close the small integration error by spreading it along the lap
  const ex = u - pts[0].x, ez = v - pts[0].z, N = pts.length;
  const closed = pts.map((p, i) => ({ x: p.x - ex * i / N, z: p.z - ez * i / N }));
  const cu = closed.reduce((a, p) => a + p.x, 0) / N, cv = closed.reduce((a, p) => a + p.z, 0) / N;
  const c = Math.cos(spec.heading), s = Math.sin(spec.heading);
  let world = closed.map((p) => { const lu = p.x - cu, lv = p.z - cv; return { x: spec.x + lu * c - lv * s, z: spec.z + lu * s + lv * c }; });
  let P = samplePath(world, STEP);
  const centre = { x: spec.x, z: spec.z };
  // NASCAR runs counter-clockwise: the driver turns left. In the game's frame the driver's left is the tangent turned the other way from n
  // (facing +z, left is +x and n is -x), so the infield must lie along -n; if this layout runs the other way round, reverse it
  const mid = P[Math.floor(P.length * 0.3)];
  if ((centre.x - mid.x) * mid.nx + (centre.z - mid.z) * mid.nz > 0) { world = world.slice().reverse(); P = samplePath(world, STEP); }
  // the main grandstand stands outside the straight whose outside faces south (+z): its crowd looks north over the infield to the Superior Range
  const half = Math.floor(P.length / 2);
  const outZ = (i: number): number => P[i].nz * 1;                    // outward is +n now (infield along -n)
  if (outZ(half) > outZ(0)) { world = [...P.slice(half), ...P.slice(0, half)].map((p) => ({ x: p.x, z: p.z })); P = samplePath(world, STEP); }
  const kap = smoothLoop(curvature(P, 3).map(Math.abs), 3);
  const kmax = Math.max(...kap);
  const bank = kap.map((k) => THREE.MathUtils.degToRad(spec.bankStraight + (spec.bankTurn - spec.bankStraight) * Math.min(1, k / kmax)));
  const halfW = spec.width / 2;
  return { spec, P, bank, inward: -1, half: halfW, apron: spec.apron, level, yIn: level + 0.12, hash: new PathHash(P), centre, length: P.length * STEP };
}

/** the outward offset of (x, z) from the centre line (positive towards the outer wall), with the nearest point */
export function ovalOffset(D: OvalDesign, x: number, z: number, r = 60): { i: number; w: number } | null {
  const h = D.hash.nearest(x, z, r);
  if (h.i < 0) return null;
  return { i: h.i, w: -D.inward * h.off };
}
/** the drivable surface height at a point of the lap (apron and banking), outward offset w */
export function ovalY(D: OvalDesign, i: number, w: number): number {
  const inner = -D.half, apronEdge = -D.half - D.apron;
  if (w <= inner) return D.level + 0.06 + Math.max(0, (w - apronEdge) / D.apron) * (D.yIn - D.level - 0.06);
  return D.yIn + (Math.min(w, D.half) - inner) * Math.tan(D.bank[i]);
}

/** the service gate in the outer wall: 12 m on the back stretch, where a road comes up the embankment (point indices) */
export function ovalGate(D: OvalDesign): [number, number] { const h = Math.floor(D.P.length / 2); return [h + 70, h + 76]; }

/** grade the ground: the infield flat at the infield level, the ground under the banking dug below it, an embankment outside the wall up to its top */
export function carveOval(g: HeightGrid, D: OvalDesign): number {
  const inner = -D.half - D.apron - 2, outer = D.half + 0.8, EMB = 70;
  // the infield polygon: the apron's inside edge every 10 m
  const poly = D.P.filter((_, i) => i % 5 === 0).map((p) => ({ x: p.x + D.inward * p.nx * (D.half + D.apron + 2), z: p.z + D.inward * p.nz * (D.half + D.apron + 2) }));
  const inPoly = (x: number, z: number): boolean => { let ins = false; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const p = poly[a], q = poly[b]; if ((p.z > z) !== (q.z > z) && x < (q.x - p.x) * (z - p.z) / (q.z - p.z) + p.x) ins = !ins; } return ins; };
  let maxR = 0; for (const p of D.P) maxR = Math.max(maxR, Math.hypot(p.x - D.centre.x, p.z - D.centre.z));
  let n = 0;
  eachCell(g, D.centre.x, D.centre.z, maxR + outer + EMB + 6, (k, x, z) => {
    if (inPoly(x, z)) { g.heights[k] = D.level - 0.02; n++; return; }
    const o = ovalOffset(D, x, z, outer + EMB + 6);
    if (!o) return;
    if (o.w < inner) { g.heights[k] = D.level - 0.02; n++; return; }
    if (o.w <= outer) { g.heights[k] = D.level - 0.8; n++; return; }
    const top = ovalY(D, o.i, D.half) - 0.05, t = Math.min(1, (o.w - outer) / EMB), e = 1 - t * t * (3 - 2 * t);   // level with the top of the banking: the service gate drives straight on
    g.heights[k] = g.heights[k] + (top - g.heights[k]) * e; n++;
  });
  return n;
}

export interface OvalBuild { group: THREE.Group; surfaces: THREE.Mesh[]; circuit: { name: string; kind: string; xz: number[][]; y: number[] } }

/** the racing surface, apron, lines, SAFER wall and catch fence, pit road and garages, grandstands, light masts and the scoring pylon */
export function buildOval(D: OvalDesign, ground: (x: number, z: number) => number, gate: [number, number] = [-1, -1]): OvalBuild {
  const M = venueMats();
  const group = new THREE.Group(); group.name = 'venue:' + D.spec.id;
  const P = D.P, n = P.length, out = (i: number): { x: number; z: number } => ({ x: P[i].nx, z: P[i].nz });    // outward = +n
  const at = (i: number, w: number): THREE.Vector3 => new THREE.Vector3(P[i].x + out(i).x * w, ovalY(D, i, w), P[i].z + out(i).z * w);
  // the surface: apron (concrete) then the banking (asphalt); one row of vertices per centre-line point, closed
  const apron = new Strip(), track = new Strip();
  const AW = [-D.half - D.apron, -D.half - D.apron / 2, -D.half];
  const TW = [-D.half, -D.half + 3, -3, 0, 3, D.half - 3, D.half];
  const rowsA: number[] = [], rowsT: number[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i % n, v = (i * 2) / 8;
    rowsA.push(apron.row(AW.map((w) => { const p = at(k, w); return { x: p.x, y: p.y, z: p.z, u: w / 8, v, c: 0xd9d9d4 }; })));
    rowsT.push(track.row(TW.map((w) => { const p = at(k, w); const groove = Math.abs(w + 2) < 4 ? 0xc4c4c4 : 0xececec; /* the rubbered groove a shade darker */ return { x: p.x, y: p.y, z: p.z, u: w / 8, v, c: groove }; })));
  }
  for (let i = 0; i < n; i++) { apron.join(rowsA[i], rowsA[i + 1], AW.length, true); track.join(rowsT[i], rowsT[i + 1], TW.length, true); }
  const apronMesh = apron.mesh(M.apron, 'oval apron'), trackMesh = track.mesh(M.asphalt, 'oval banking');
  group.add(apronMesh, trackMesh);
  // paint: the white line at the bottom of the banking, the double yellow below it, and the start/finish line
  const paint = new Strip();
  const line = (w0: number, w1: number, color: number): void => {
    const rows: number[] = [];
    for (let i = 0; i <= n; i++) { const k = i % n; rows.push(paint.row([w0, w1].map((w) => { const p = at(k, w); return { x: p.x, y: p.y + 0.015, z: p.z, u: 0, v: 0, c: color }; }))); }
    for (let i = 0; i < n; i++) paint.join(rows[i], rows[i + 1], 2, true);
  };
  line(-D.half + 0.05, -D.half + 0.3, 0xf4f4f4);
  line(-D.half - 0.55, -D.half - 0.4, 0xf2c200); line(-D.half - 0.85, -D.half - 0.7, 0xf2c200);
  {                                                                                    // the checkered start / finish line across the banking
    const cells = 12, cw = (2 * D.half) / cells;
    for (let q = 0; q < cells; q++) for (let r = 0; r < 2; r++) {
      const a = at(r, -D.half + q * cw), b = at(r, -D.half + (q + 1) * cw), c2 = at(r + 1, -D.half + (q + 1) * cw), d = at(r + 1, -D.half + q * cw);
      for (const p of [a, b, c2, d]) p.y += 0.02;
      paint.quad(a, b, c2, d, (q + r) % 2 ? 0x111111 : 0xf4f4f4);
    }
  }
  group.add(paint.mesh(M.paint, 'oval paint'));
  // the SAFER barrier on the concrete outer wall (white, with a sponsor band), and the catch fence along its top
  const wall = new Strip();
  const WT = 0.45, WH = 1.25;
  const wrows: number[] = [];
  const fence: FencePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i % n, e = at(k, D.half), o = out(k), y0 = e.y - 0.25, y1 = ovalY(D, k, D.half) + WH;
    const band = (Math.floor(P[k].s / 40) % 3 === 0) ? 0x2457a6 : 0xf2f2f2;
    wrows.push(wall.row([
      { x: e.x, y: y0, z: e.z, u: 0, v: P[k].s / 4, c: 0xf2f2f2 },
      { x: e.x, y: y1 - 0.4, z: e.z, u: 0.3, v: P[k].s / 4, c: band },
      { x: e.x, y: y1, z: e.z, u: 0.4, v: P[k].s / 4, c: 0xf2f2f2 },
      { x: e.x + o.x * WT, y: y1, z: e.z + o.z * WT, u: 0.5, v: P[k].s / 4, c: 0xdadad6 },
      { x: e.x + o.x * WT, y: y0 - 1.5, z: e.z + o.z * WT, u: 0.8, v: P[k].s / 4, c: 0xbdbdb8 },
    ]));
    if (k % 3 === 0 && i < n && !(k >= gate[0] - 2 && k <= gate[1] + 2)) fence.push({ x: e.x + o.x * (WT / 2), y: y1 - 0.85, z: e.z + o.z * (WT / 2) });
  }
  const inGate = (i: number): boolean => i >= gate[0] && i < gate[1];
  for (let i = 0; i < n; i++) if (!inGate(i)) wall.join(wrows[i], wrows[i + 1], 5, true);   // the service gate on the back stretch is open
  const wallMesh = wall.mesh(M.wall, 'oval SAFER wall'); wallMesh.castShadow = true;
  group.add(wallMesh);
  // the fence runs the whole lap but for the service gate: start it just past the gate so the gap is the run's two ends
  const cut = fence.findIndex((f, q) => q > 0 && Math.hypot(f.x - fence[q - 1].x, f.z - fence[q - 1].z) > 12);
  const run = cut > 0 ? [...fence.slice(cut), ...fence.slice(0, cut)] : [...fence, fence[0]];
  group.add(catchFence([run]));
  // pit road on the infield along the front stretch, its wall, and the garages behind it
  const pitStrip = new Strip(), pitRows: number[] = [];
  const pitFrom = -110, pitTo = 110;                                                   // points either side of s = 0 (2 m each)
  const pitW = [-D.half - D.apron - 17, -D.half - D.apron - 3];
  for (let q = pitFrom; q <= pitTo; q++) {
    const k = (q + n) % n;
    pitRows.push(pitStrip.row(pitW.map((w) => { const p = at(k, w); return { x: p.x, y: D.level + 0.07, z: p.z, u: w / 8, v: q / 4, c: 0xb0b0b0 }; })));
  }
  for (let q = 0; q < pitRows.length - 1; q++) pitStrip.join(pitRows[q], pitRows[q + 1], 2, true);
  const pitMesh = pitStrip.mesh(M.asphalt, 'oval pit road');
  group.add(pitMesh);
  const kit = new DetailBatch('Speedway structures');
  for (let q = pitFrom + 6; q <= pitTo - 6; q += 4) {                                  // the pit wall
    const k = (q + n) % n, p = at(k, -D.half - D.apron - 2.4);
    frameAt(kit, p.x, D.level, p.z, Math.atan2(P[k].tx, P[k].tz));
    kit.box(0, 0.55, 0, 0.5, 1.1, 8.1, 0xe8e8e2);
  }
  for (let g = 0, q = pitFrom + 8; q <= pitTo - 8; q += 4, g++) {                      // a row of garages behind pit road, open to it
    const k = (q + n) % n, p = at(k, -D.half - D.apron - 22);
    const yaw = Math.atan2(-P[k].nx, -P[k].nz) + Math.PI;                              // the open front faces pit road (outward)
    pitGarage(g, kit, new THREE.Matrix4().compose(new THREE.Vector3(p.x, D.level, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
  }
  // grandstands outside the front stretch (the long one) and the two turns, standing on the embankment behind the wall
  const stand = (q: number, len: number, rows: number, seed: number): void => {
    const k = (q + n) % n, o = out(k), e = at(k, D.half + 6);
    const base = Math.min(ground(e.x, e.z), ovalY(D, k, D.half) + 0.4);
    frameAt(kit, e.x, base, e.z, Math.atan2(o.x, o.z));
    standBlock(kit, len, rows, { seed, crowd: 0.6 });
  };
  stand(0, 360, 34, 3);
  const quarter = Math.round(n / 4);
  stand(quarter - 30, 140, 24, 5); stand(quarter + 30, 140, 24, 6);
  stand(-quarter - 30, 140, 24, 8); stand(-quarter + 30, 140, 24, 9);
  // light masts round the outside, and the scoring pylon in the infield facing the main grandstand
  for (let q = 0; q < n; q += 45) { const k = q, o = out(k), e = at(k, D.half + 30); frameAt(kit, e.x, ground(e.x, e.z), e.z, 0); lightMast(kit, 38, Math.atan2(-o.x, -o.z)); }
  {
    const e = at(0, -D.half - D.apron - 60), o = out(0);
    frameAt(kit, e.x, D.level, e.z, Math.atan2(o.x, o.z));
    kit.beam([0, 0, 0], [0, 34, 0], 2.2, 0x2a2f36);
    for (let r = 0; r < 10; r++) kit.box(0, 5 + r * 2.8, -1.2, 3.4, 2.4, 0.3, r % 2 ? 0xffd23f : 0xf4f4f4, 1);
  }
  group.add(kit.build());
  {
    const e = at(0, D.half + 2), o = out(0);
    const sign = signBoard(D.spec.name.toUpperCase(), 60, 6);
    sign.position.set(e.x + o.x * 40, ovalY(D, 0, D.half) + 36, e.z + o.z * 40);
    sign.rotation.y = Math.atan2(-o.x, -o.z);
    group.add(sign);
  }
  // the circuit (for events, the AI and the racing line): the line a third of the way up the banking
  const lineW = -D.half + D.half * 0.65;
  const xz: number[][] = [], y: number[] = [];
  for (let i = 0; i < n; i += 3) { const p = at(i, lineW); xz.push([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]); y.push(Math.round(p.y * 100) / 100); }
  return { group, surfaces: [apronMesh, trackMesh, pitMesh], circuit: { name: D.spec.name, kind: 'oval', xz, y } };
}

/** how far a point is past the outer wall's face (and the way out), for the car's corners; 0 when it is on the racing side */
export function ovalWallPen(D: OvalDesign, x: number, z: number): { d: number; ux: number; uz: number } {
  const h = D.hash.nearest(x, z, 30);
  if (h.i < 0) return { d: 0, ux: 0, uz: 0 };
  const w = -D.inward * h.off, face = D.half + 0.05;
  if (w <= face || w > face + 4) return { d: 0, ux: 0, uz: 0 };
  const p = D.P[h.i];
  return { d: w - face, ux: p.nx, uz: p.nz };
}

/** the banking under a point (radians, 0 off the banking) */
export function ovalBankAt(D: OvalDesign, x: number, z: number): number {
  const h = D.hash.nearest(x, z, 20);
  if (h.i < 0) return 0;
  const w = -D.inward * h.off;
  return w >= -D.half && w <= D.half + 0.5 ? D.bank[h.i] : 0;
}
