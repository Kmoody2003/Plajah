// The secret salt mine race: a short course 366 m (1,200 ft) under the city, after the salt mine under Detroit. Room-and-pillar workings (16 m
// drifts between 18 m salt pillars) with the unused drifts closed by rubble berms, a lagoon cavern with an underground waterfall, a crystal grotto of
// halite and geodes with crystals that glow, a haul yard where the dump trucks and the mining machines stand, and hazards: falling salt, brine
// puddles, washboard ruts, a hump, and a haul truck pulling out across a corner. Mostly dirt, paved on the start straight and in the haul yard.
//
// Pure (no three.js): the layout as a 1 m raster (open or rock), a distance field for the walls, the floor and the ceiling, the surface, the
// course line, the furniture and the hazards, and MineRace (laps and checkpoints). Local frame: metres, floor near 0.

export const RES = 1, X0 = -190, Z0 = -160, NX = 380, NZ = 320;
export const PITCH = 34, PILLAR = 9, DRIFT = 8;                    // pillar half size, drift half width
export const DEPTH = -366;                                          // the mine floor below the city (1,200 ft)

export type Pt = [number, number];
export interface Cavern { kind: 'lagoon' | 'grotto' | 'yard'; x: number; z: number; rx: number; rz: number; ceil: number }
export interface Equip { kind: 'haul' | 'loader' | 'miner' | 'bolter' | 'bowser' | 'lights' | 'conveyor'; x: number; z: number; yaw: number; len?: number }
export interface Crystal { kind: 'halite' | 'glow' | 'geode'; x: number; y: number; z: number; nx: number; nz: number; s: number; hue: number }
export interface Hazard { kind: 'saltfall' | 'brine' | 'washboard' | 'hump' | 'truck' | 'rubble'; x: number; z: number; r: number; a?: Pt; b?: Pt }
export interface Berm { x: number; z: number; w: number; d: number }
export interface MineLayout {
  open: Uint8Array; sdf: Float32Array;
  caverns: Cavern[]; lagoon: { x: number; z: number; r: number; level: number }; falls: { x: number; z: number; top: number; w: number };
  course: { xz: Pt[]; s: number[]; length: number }; start: { x: number; z: number; yaw: number }; gates: number[];
  berms: Berm[]; equip: Equip[]; crystals: Crystal[]; hazards: Hazard[]; pillars: Pt[];
}

function rng(seed: number): () => number { let h = seed >>> 0 || 1; return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1000003) / 1000003; }; }
const smooth = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export const CAVERNS: Cavern[] = [
  { kind: 'lagoon', x: -116, z: 92, rx: 54, rz: 54, ceil: 34 },
  { kind: 'grotto', x: 119, z: -82, rx: 42, rz: 32, ceil: 20 },
  { kind: 'yard', x: 116, z: 95, rx: 35, rz: 23, ceil: 13 },
];
export const LAGOON = { x: -138, z: 116, r: 22, level: -2.6 };
export const FALLS = { x: -152, z: 132, top: 30, w: 7 };
export const CAGE = { x: 0, z: -134, r: 6 };                         // the shaft station: the cage up to the surface

/** the course: nodes in the drifts (or anywhere inside a cavern), filleted at the corners */
export const COURSE_NODES: Pt[] = [
  [-34, -102], [0, -102], [34, -102], [68, -102],                       // the start straight (paved)
  [96, -104], [120, -96], [140, -72], [138, -48],                         // through the crystal grotto
  [136, -34], [136, 0], [102, 0], [102, 34], [136, 34],                   // an S through the pillars (the haul truck pulls out at 102,0)
  [136, 68], [132, 92], [108, 106], [68, 102],                            // the haul yard (paved)
  [34, 102], [34, 68], [0, 68], [0, 102], [-34, 102],                     // the weave, over the hump
  [-68, 102], [-92, 96], [-112, 84], [-136, 76], [-154, 68], [-170, 68],  // the lagoon shore, the waterfall on the right
  [-170, 34], [-170, 0], [-170, -34],                                     // the long west drift (falling salt)
  [-136, -34], [-136, -68], [-170, -68], [-170, -102], [-136, -102], [-102, -102], [-68, -102],   // the washboard zigzag
];

/** in a cavern (its rim wobbles like cut rock) */
export function caveAt(x: number, z: number): Cavern | null {
  for (const c of CAVERNS) {
    if (c.kind === 'yard') { if (Math.abs(x - c.x) <= c.rx && Math.abs(z - c.z) <= c.rz) return c; continue; }
    const dx = (x - c.x) / c.rx, dz = (z - c.z) / c.rz, a = Math.atan2(dz, dx);
    const wob = 1 + 0.07 * Math.sin(3 * a + 1) + 0.04 * Math.sin(7 * a + 2);
    if (dx * dx + dz * dz <= wob * wob) return c;
  }
  return null;
}
const pillarAt = (x: number, z: number): boolean => {
  const px = x - PITCH * Math.floor(x / PITCH) - PITCH / 2, pz = z - PITCH * Math.floor(z / PITCH) - PITCH / 2;      // offset from the nearest pillar centre
  const ax = Math.abs(px) - (PILLAR - 2), az = Math.abs(pz) - (PILLAR - 2);
  return Math.hypot(Math.max(0, ax), Math.max(0, az)) <= 2 && Math.abs(px) <= PILLAR && Math.abs(pz) <= PILLAR;      // rounded corners
};
const inBounds = (x: number, z: number) => x >= -5 * PITCH - DRIFT && x <= 5 * PITCH + DRIFT && z >= -4 * PITCH - DRIFT && z <= 4 * PITCH + DRIFT;
export const inLagoon = (x: number, z: number) => Math.hypot(x - LAGOON.x, z - LAGOON.z) <= LAGOON.r * (1 + 0.08 * Math.sin(5 * Math.atan2(z - LAGOON.z, x - LAGOON.x)));

/** fillet every corner with an arc (radius r, cut back to fit) and sample the closed loop every 2 m */
export function filletLoop(nodes: Pt[], r: number, step = 2): Pt[] {
  const n = nodes.length, pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = nodes[(i - 1 + n) % n], b = nodes[i], c = nodes[(i + 1) % n];
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    const ang = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv))));   // interior angle
    const turn = Math.PI - ang;
    if (turn < 0.05) { pts.push([b[0], b[1]]); continue; }
    const t = Math.min(r / Math.tan(ang / 2), lu * 0.48, lv * 0.48), rr = t * Math.tan(ang / 2);
    const p0: Pt = [b[0] + u[0] / lu * t, b[1] + u[1] / lu * t], p1: Pt = [b[0] + v[0] / lv * t, b[1] + v[1] / lv * t];
    const bis = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], lb = Math.hypot(bis[0], bis[1]);
    const cd = rr / Math.sin(ang / 2), cx = b[0] + bis[0] / lb * cd, cz = b[1] + bis[1] / lb * cd;
    let a0 = Math.atan2(p0[1] - cz, p0[0] - cx), a1 = Math.atan2(p1[1] - cz, p1[0] - cx);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const k = Math.max(2, Math.ceil(Math.abs(da) * rr / step));
    for (let q = 0; q <= k; q++) { const aa = a0 + da * q / k; pts.push([cx + Math.cos(aa) * rr, cz + Math.sin(aa) * rr]); }
  }
  // resample evenly
  const out: Pt[] = [pts[0]]; let acc = 0;
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1], b = pts[i % pts.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let left = d, from = a;
    while (acc + left >= step) { const f = (step - acc) / left; const q: Pt = [from[0] + (b[0] - from[0]) * f, from[1] + (b[1] - from[1]) * f]; out.push(q); left -= step - acc; from = q; acc = 0; }
    acc += left;
  }
  if (Math.hypot(out[out.length - 1][0] - out[0][0], out[out.length - 1][1] - out[0][1]) < step * 0.5) out.pop();
  return out;
}

/** floor height (local metres): flat salt with a little undulation, down into the lagoon cavern, up into the grotto, the hump, the washboard */
export function floorAt(x: number, z: number): number {
  let h = 0.12 * Math.sin(x * 0.05) * Math.sin(z * 0.043);
  const L = CAVERNS[0], dl = Math.hypot(x - L.x, z - L.z);
  h -= 3.2 * smooth((L.rx + 14 - dl) / 26);                                       // the lagoon cavern lies lower
  const G = CAVERNS[1], dg = Math.hypot((x - G.x) / G.rx, (z - G.z) / G.rz);
  h += 2.2 * smooth((1.25 - dg) / 0.45);                                          // the grotto is up a ramp
  const hd = Math.hypot(x - 34, z - 85);
  h += 1.1 * smooth((7 - hd) / 7) ** 0.7 * (Math.abs(x - 34) < DRIFT + 1 ? 1 : 0); // the hump on the weave
  if (x >= -178 && x <= -128 && z >= -110 && z <= -60) h += 0.22 * Math.sin(z * 2.1 + x * 0.4) * Math.sin(x * 1.7);   // washboard ruts
  if (inLagoon(x, z)) h = Math.min(h, LAGOON.level - 1.6 - 2.5 * smooth((LAGOON.r - Math.hypot(x - LAGOON.x, z - LAGOON.z)) / 8));
  return h;
}
/** the ceiling over the floor: 7.5 m in the drifts, domes in the caverns */
export function ceilAt(x: number, z: number): number {
  const c = caveAt(x, z), f = floorAt(x, z);
  if (!c) return f + 7.5 + 0.3 * Math.sin(x * 0.11 + z * 0.07);
  if (c.kind === 'yard') return c.ceil;
  const d = Math.min(1, Math.hypot((x - c.x) / c.rx, (z - c.z) / c.rz));
  return Math.max(f + 7.5, c.ceil * Math.sqrt(Math.max(0, 1 - d * d)) + 6);
}
export function surfaceAt(x: number, z: number): 'paved' | 'dirt' {
  if (z >= -110 && z <= -94 && x >= -50 && x <= 80) return 'paved';
  const y = CAVERNS[2]; if (Math.abs(x - y.x) <= y.rx && Math.abs(z - y.z) <= y.rz) return 'paved';
  return 'dirt';
}

/** lay the mine out (deterministic) */
export function buildMine(seed = 1200): MineLayout {
  const R = rng(seed);
  const course = filletLoop(COURSE_NODES, 8, 2);
  const s: number[] = [0]; for (let i = 1; i < course.length; i++) s.push(s[i - 1] + Math.hypot(course[i][0] - course[i - 1][0], course[i][1] - course[i - 1][1]));
  const length = s[s.length - 1] + Math.hypot(course[0][0] - course[course.length - 1][0], course[0][1] - course[course.length - 1][1]);
  // the drift edges the course runs along stay open; every other one is closed by a rubble berm three quarters along (a 16 m bay on one side)
  const used = (ax: number, az: number, bx: number, bz: number) => {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    return course.some((p) => Math.hypot(p[0] - mx, p[1] - mz) < 6);
  };
  const berms: Berm[] = [], bays: { x: number; z: number; yaw: number }[] = [];
  const truckRoute = (mx: number, mz: number) => mz === 0 && mx >= 0 && mx <= 102;      // the haul truck's drift (z 0, x 0..102) stays open
  const shaft = (mx: number, mz: number) => mx === 0 && mz === -119;                  // the drift down to the cage (the shaft station at 0,-136)
  for (let i = -5; i <= 5; i++) for (let j = -4; j <= 4; j++) {
    for (const [di, dj] of [[1, 0], [0, 1]] as Pt[]) {
      const i2 = i + di, j2 = j + dj; if (i2 > 5 || j2 > 4) continue;
      const ax = i * PITCH, az = j * PITCH, bx = i2 * PITCH, bz = j2 * PITCH, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (used(ax, az, bx, bz) || caveAt(mx, mz) || truckRoute(mx, mz) || shaft(mx, mz)) continue;
      const far = (i + j) % 2 === 0 ? 0.75 : 0.25, x = ax + (bx - ax) * far, z = az + (bz - az) * far;
      berms.push(di ? { x, z, w: 3, d: DRIFT * 2 } : { x, z, w: DRIFT * 2, d: 3 });
      const near = far === 0.75 ? 0.4 : 0.6;                                          // the bay between the node and the berm
      bays.push({ x: ax + (bx - ax) * near, z: az + (bz - az) * near, yaw: di ? Math.PI / 2 : 0 });
    }
  }
  const bermAt = (x: number, z: number) => berms.some((b) => Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2);
  // the raster: open where it is inside the workings, not a pillar (unless in a cavern), not a berm, not the lagoon
  const open = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const x = X0 + (i + 0.5) * RES, z = Z0 + (j + 0.5) * RES;
    const cave = caveAt(x, z);
    const o = (cave || (inBounds(x, z) && !pillarAt(x, z))) && !bermAt(x, z) && !inLagoon(x, z);
    open[j * NX + i] = o ? 1 : 0;
  }
  const sdf = distanceField(open);
  // pillars (the ones standing in the workings, for the dressing)
  const pillars: Pt[] = [];
  for (let i = -5; i < 5; i++) for (let j = -4; j < 4; j++) { const x = i * PITCH + PITCH / 2, z = j * PITCH + PITCH / 2; if (!caveAt(x, z)) pillars.push([x, z]); }
  // furniture: the haul yard full of machines, the rest in the bays
  const equip: Equip[] = [
    { kind: 'haul', x: 98, z: 80, yaw: 0.3 }, { kind: 'haul', x: 140, z: 112, yaw: -2.6 }, { kind: 'loader', x: 92, z: 112, yaw: 1.2 },
    { kind: 'bowser', x: 146, z: 80, yaw: Math.PI / 2 }, { kind: 'lights', x: 120, z: 116, yaw: 0 }, { kind: 'lights', x: 88, z: 76, yaw: 0 },
    { kind: 'conveyor', x: -20, z: 34, yaw: Math.PI / 2, len: 220 },               // along the z 34 drift, overhead (clear of the course where it uses that drift)
  ];
  const kinds: Equip['kind'][] = ['haul', 'miner', 'bolter', 'loader', 'haul', 'lights'];
  bays.sort(() => R() - 0.5).slice(0, 14).forEach((b, k) => equip.push({ kind: kinds[k % kinds.length], x: b.x, z: b.z, yaw: b.yaw + (R() < 0.5 ? Math.PI : 0) }));
  // crystals: on the walls (open cells beside rock): halite cubes everywhere, glowing crystal clusters thick in the grotto and round the lagoon, geodes in the grotto
  const crystals: Crystal[] = [];
  for (let j = 2; j < NZ - 2; j += 2) for (let i = 2; i < NX - 2; i += 2) {
    const k = j * NX + i; if (!open[k]) continue;
    const gx = sdf[k + 1] - sdf[k - 1], gz = sdf[k + NX] - sdf[k - NX];
    if (sdf[k] > 1.6) continue;                                                     // only against a wall
    const x = X0 + (i + 0.5) * RES, z = Z0 + (j + 0.5) * RES, cave = caveAt(x, z), gl = Math.hypot(gx, gz) || 1;
    const p = cave?.kind === 'grotto' ? 0.5 : cave?.kind === 'lagoon' ? 0.22 : 0.035;
    if (R() > p) continue;
    const glow = cave?.kind === 'grotto' ? R() < 0.55 : cave?.kind === 'lagoon' ? R() < 0.4 : R() < 0.18;
    crystals.push({ kind: glow ? 'glow' : 'halite', x, z, y: floorAt(x, z) + R() * (cave ? 6 : 3), nx: -gx / gl, nz: -gz / gl, s: 0.4 + R() * (glow ? 1.6 : 1.0), hue: R() });
  }
  for (let q = 0; q < 7; q++) {                                                       // geodes round the grotto wall
    const a = (q / 7) * Math.PI * 2 + 0.3, G = CAVERNS[1];
    const x = G.x + Math.cos(a) * G.rx * 0.97, z = G.z + Math.sin(a) * G.rz * 0.97;
    crystals.push({ kind: 'geode', x, z, y: floorAt(x, z) + 1.5 + R() * 4, nx: -Math.cos(a), nz: -Math.sin(a), s: 1.6 + R() * 1.4, hue: R() });
  }
  const hazards: Hazard[] = [
    { kind: 'saltfall', x: -170, z: 0, r: 26 }, { kind: 'saltfall', x: 119, z: 17, r: 16 }, { kind: 'saltfall', x: 17, z: 68, r: 14 },
    { kind: 'brine', x: 136, z: 14, r: 5 }, { kind: 'brine', x: -124, z: 82, r: 6 }, { kind: 'brine', x: -170, z: 44, r: 4.5 }, { kind: 'brine', x: 0, z: 90, r: 4 },
    { kind: 'washboard', x: -153, z: -85, r: 30 }, { kind: 'hump', x: 34, z: 85, r: 7 },
    { kind: 'truck', x: 60, z: 0, r: 4.5, a: [14, 0], b: [97, 0] },
    { kind: 'rubble', x: -168, z: -20, r: 1.8 }, { kind: 'rubble', x: 131, z: 52, r: 1.6 }, { kind: 'rubble', x: -60, z: -97, r: 1.4 },
  ];
  const st = course.findIndex((p) => p[0] >= -12);
  const a = course[st], b = course[(st + 1) % course.length];
  const gates: number[] = []; for (let g = 1; g <= 8; g++) gates.push((length * g) / 8 % length);
  return {
    open, sdf, caverns: CAVERNS, lagoon: LAGOON, falls: FALLS,
    course: { xz: course, s, length }, start: { x: a[0], z: a[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }, gates,
    berms, equip, crystals, hazards, pillars,
  };
}

/** signed distance to rock (metres; negative inside rock), by a two-pass chamfer over the raster */
export function distanceField(open: Uint8Array): Float32Array {
  const INF = 1e6, dIn = new Float32Array(NX * NZ), dOut = new Float32Array(NX * NZ);
  for (let k = 0; k < open.length; k++) { dIn[k] = open[k] ? INF : 0; dOut[k] = open[k] ? 0 : INF; }
  const pass = (d: Float32Array) => {
    const D = RES, E = RES * Math.SQRT2;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i; let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + D);
      if (j > 0) { v = Math.min(v, d[k - NX] + D); if (i > 0) v = Math.min(v, d[k - NX - 1] + E); if (i < NX - 1) v = Math.min(v, d[k - NX + 1] + E); }
      d[k] = v;
    }
    for (let j = NZ - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) {
      const k = j * NX + i; let v = d[k];
      if (i < NX - 1) v = Math.min(v, d[k + 1] + D);
      if (j < NZ - 1) { v = Math.min(v, d[k + NX] + D); if (i < NX - 1) v = Math.min(v, d[k + NX + 1] + E); if (i > 0) v = Math.min(v, d[k + NX - 1] + E); }
      d[k] = v;
    }
  };
  pass(dIn); pass(dOut);
  const out = new Float32Array(NX * NZ);
  for (let k = 0; k < out.length; k++) out[k] = open[k] ? dIn[k] - 0.5 : -(dOut[k] - 0.5);
  return out;
}

/** the distance field at a point (bilinear), rock outside the raster */
export function sdfAt(m: MineLayout, x: number, z: number): number {
  const fx = (x - X0) / RES - 0.5, fz = (z - Z0) / RES - 0.5, i = Math.floor(fx), j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= NX - 1 || j >= NZ - 1) return -5;
  const a = fx - i, b = fz - j, k = j * NX + i, d = m.sdf;
  return d[k] * (1 - a) * (1 - b) + d[k + 1] * a * (1 - b) + d[k + NX] * (1 - a) * b + d[k + NX + 1] * a * b;
}

/**
 * Keep a body of radius r off the rock: where it is closer than r to a wall (or inside it), push it out along the field's gradient. Returns the
 * corrected point and the wall normal (null when clear).
 */
export function pushOut(m: MineLayout, x: number, z: number, r: number): { x: number; z: number; n: Pt | null; depth: number } {
  let d = sdfAt(m, x, z);
  if (d >= r) return { x, z, n: null, depth: 0 };
  let nx = 0, nz = 0, depth = 0;
  for (let it = 0; it < 4 && d < r; it++) {
    const e = 0.5, gx = sdfAt(m, x + e, z) - sdfAt(m, x - e, z), gz = sdfAt(m, x, z + e) - sdfAt(m, x, z - e), gl = Math.hypot(gx, gz) || 1;
    nx = gx / gl; nz = gz / gl; depth = Math.max(depth, r - d);
    x += nx * (r - d); z += nz * (r - d); d = sdfAt(m, x, z);
  }
  return { x, z, n: [nx, nz], depth };
}

/** nearest course sample, searched near a hint (the last one) first */
export function courseIndex(m: MineLayout, x: number, z: number, hint = -1): number {
  const c = m.course.xz, n = c.length;
  let bi = 0, bd = Infinity;
  if (hint >= 0) { for (let o = -30; o <= 30; o++) { const i = (hint + o + n) % n, d = (c[i][0] - x) ** 2 + (c[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } } if (bd < 400) return bi; }
  for (let i = 0; i < n; i++) { const d = (c[i][0] - x) ** 2 + (c[i][1] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  return bi;
}

export type RaceEvent = { kind: 'go' } | { kind: 'gate'; n: number } | { kind: 'lap'; lap: number; time: number; best: boolean } | { kind: 'finish'; total: number; best: number } | { kind: 'wrong' };

/** laps of the course: start on the line, pass the eight gates in order, cross the line again */
export class MineRace {
  lap = 0; gate = 0; t = 0; lapStart = 0; bestLap = Infinity; laps: number[] = []; done = false; private idx = -1; private wrongFor = 0;
  constructor(readonly m: MineLayout, readonly totalLaps = 3) {}
  /** the distance along the lap from the start line */
  along(i: number): number { const s0 = this.m.course.s[courseIndex(this.m, this.m.start.x, this.m.start.z)]; return (this.m.course.s[i] - s0 + this.m.course.length) % this.m.course.length; }
  step(dt: number, x: number, z: number): RaceEvent[] {
    const ev: RaceEvent[] = [];
    if (this.done) return ev;
    if (this.t === 0 && dt > 0) ev.push({ kind: 'go' });
    this.t += dt;
    const prev = this.idx; this.idx = courseIndex(this.m, x, z, this.idx);
    const L = this.m.course.length, a = this.along(this.idx);
    if (prev >= 0) {
      const pa = this.along(prev);
      let ds = a - pa; if (ds > L / 2) ds -= L; if (ds < -L / 2) ds += L;
      this.wrongFor = ds < -0.05 ? this.wrongFor + dt : Math.max(0, this.wrongFor - dt * 2);
      if (this.wrongFor > 1.5) { ev.push({ kind: 'wrong' }); this.wrongFor = 0; }
      const target = this.gate < 7 ? (L * (this.gate + 1)) / 8 : null;
      if (target !== null && pa < target && a >= target && ds > 0) { this.gate++; ev.push({ kind: 'gate', n: this.gate }); }
      if (this.gate === 7 && ds > 0 && pa > L * 0.75 && a < L * 0.25) {                   // over the line with every gate passed
        const time = this.t - this.lapStart; this.lapStart = this.t; this.laps.push(time); this.lap++; this.gate = 0;
        const best = time < this.bestLap; if (best) this.bestLap = time;
        ev.push({ kind: 'lap', lap: this.lap, time, best });
        if (this.lap >= this.totalLaps) { this.done = true; ev.push({ kind: 'finish', total: this.t, best: this.bestLap }); }
      }
    }
    return ev;
  }
}
