/**
 * The observation car as pure data: the coach you ride in when you take a seat on one of Apex's passenger trains and play at the window table.
 * Built with the Blue Lantern rooms' own kit (services/jazz/club/clubKit.ts): every surface is a patch with real sizes, texture coordinates in metres and its
 * own piece of one light map, traced by tools/coach/bake.py twice, once for the coach's lamps and once for the daylight its windows let in.
 * Change anything here and the coach has to be baked again: tests/railRide.test.ts holds the hash to the bake.
 *
 * Frame: x across the car, y up from its floor, z along it. The tables and their chairs stand along the +x windows; the aisle and a bench are on the -x side.
 * The car is the same end for end, so turning it half round puts the tables at the other side's windows.
 */
import { CLUB_EMITTERS, CLUB_LM, Kit, POSTER, POSTER_ASPECT, type ClubKit, type ClubMat, type V3 } from '../../../../services/jazz/club/clubKit';

/** metres: half the width between the walls, the bay each window has, the windows, and the ceiling at its edge and in the middle */
export const COACH = {
  half: 1.42, pitch: 3.4, bays: 5, end: 8.9, window: { half: 1.36, y0: 0.82, y1: 2.06 }, spring: 2.3, crown: 2.66,
  table: { x0: 0.52, x1: 1.36, half: 0.86, y: 0.75 },
  /** the floor above the rails, and where the player's eye is (the middle bay) */
  floor: 1.16, eye: [-0.12, 1.22, 0] as V3,
} as const;

export interface CoachKit extends Pick<ClubKit, 'mats' | 'rows' | 'hash' | 'k'> { lamps: V3[] }

export function coachTints(): Record<ClubMat, V3> {
  return {
    lacquer: [0.115, 0.036, 0.02], brass: [0.78, 0.53, 0.24], plaster: [0.5, 0.42, 0.3], ceiling: [0.66, 0.56, 0.41], boards: [0.3, 0.17, 0.09], parquet: [0.5, 0.31, 0.15], shell: [0.3, 0.2, 0.12],
    sunburst: [1, 1, 1], chevron: [1, 1, 1], mirror: [1, 1, 1], velvet: [0.03, 0.105, 0.092], darkWood: [0.2, 0.1, 0.055], tableTop: [0.23, 0.115, 0.06], leather: [0.24, 0.05, 0.035], carpet: [1, 1, 1], poster: [1, 1, 1], brick: [1, 1, 1], felt: [0.03, 0.13, 0.085], slate: [1, 1, 1],
    neon: [1, 0.72, 0.4], amber: [1, 0.62, 0.3], bulb: [1, 0.8, 0.55], lantern: [1, 0.7, 0.4],
  };
}

function buildCoach(dens: number): { K: Kit; lamps: V3[] } {
  const K = new Kit(dens), { half: X, pitch, bays, end: Z, window: W, spring, crown, table: T } = COACH, lamps: V3[] = [];
  const mid = (i: number): number => (i - (bays - 1) / 2) * pitch;
  const arc = (t: number): [number, number] => { const a = Math.PI * t; return [-Math.cos(a) * X, spring + Math.sin(a) ** 0.8 * (crown - spring)]; };       // the ceiling's curve, wall to wall

  // ---- floor: carpet, with a dark board and a brass strip along each wall ----
  K.flat('carpet', 1, -X + 0.1, X - 0.1, -Z, Z, 0);
  for (const s of [-1, 1]) { K.box('darkWood', [s * (X - 0.1), 0, -Z], [s * X, 0.05, Z], (s > 0 ? 'X' : 'x') + 'yzZ'); K.box('brass', [s * (X - 0.115), 0, -Z], [s * (X - 0.1), 0.012, Z], 'yzZ' + (s > 0 ? 'X' : 'x')); }

  // ---- ceiling: a shallow vault in pieces a bay long, a brass rib at every pier, a lit cove at its foot ----
  for (let i = -1; i <= bays; i++) {
    const a = Math.max(-Z, mid(i) - pitch / 2), b = Math.min(Z, mid(i) + pitch / 2); if (b - a < 0.05) continue;
    K.patch('ceiling', 20, 1, (u, v) => { const [x, y] = arc(u); return [x, y, a + (b - a) * v]; }, { out: (u) => [Math.cos(Math.PI * u), -Math.sin(Math.PI * u), 0] });
  }
  for (let i = 0; i <= bays; i++) {
    const z = mid(i) - pitch / 2;
    for (const [dz, r] of [[-0.05, 0.009], [0, 0.017], [0.05, 0.009]] as const) K.tube('brass', (t) => { const [x, y] = arc(0.02 + t * 0.96); return [x, y - r * 0.6, z + dz]; }, r, 22, 6);
  }

  for (const s of [-1, 1]) {
    const x = s * X, hid = s > 0 ? 'X' : 'x', inn = (d: number): number => x - s * d;
    // ---- under the windows: lacquer with brass lines, a rail, the sill ----
    K.wallX('lacquer', x, -s, -Z, Z, 0.05, W.y0 - 0.05);
    for (const y of [0.16, 0.2, 0.62]) K.box('brass', [inn(0.005), y, -Z], [x, y + 0.008, Z], hid + 'zZ');
    K.box('darkWood', [inn(0.075), W.y0 - 0.05, -Z], [x, W.y0, Z], hid + 'zZ'); K.box('brass', [inn(0.082), W.y0 - 0.034, -Z], [inn(0.075), W.y0 - 0.018, Z], 'zZ' + hid);
    // ---- over the windows: the chevron band, a rail, the cove and its light ----
    K.wallX('chevron', x, -s, -Z, Z, W.y1 + 0.02, W.y1 + 0.15, (z, y) => [z * 2, (y - W.y1 - 0.02) / 0.13]);
    K.box('brass', [inn(0.03), W.y1, -Z], [x, W.y1 + 0.02, Z], hid + 'zZ'); K.box('darkWood', [inn(0.09), W.y1 + 0.15, -Z], [x, W.y1 + 0.18, Z], hid + 'zZ'); K.box('brass', [inn(0.096), W.y1 + 0.156, -Z], [inn(0.09), W.y1 + 0.172, Z], 'zZ' + hid);
    K.box('neon', [inn(0.05), W.y1 + 0.181, -Z + 0.1], [inn(0.035), W.y1 + 0.196, Z - 0.1], 'zZ');
    for (let i = 0; i <= bays; i++) {
      // ---- the piers: lacquer, fluted brass, a sconce ----
      const a = i === 0 ? -Z : mid(i - 1) + W.half, b = i === bays ? Z : mid(i) - W.half, c = i === 0 ? mid(0) - pitch / 2 : i === bays ? mid(bays - 1) + pitch / 2 : (a + b) / 2;
      K.wallX('lacquer', x, -s, a, b, W.y0, W.y1);
      K.boxC('darkWood', [inn(0.022), (W.y0 + W.y1) / 2, c], 0.044, W.y1 - W.y0, 0.26, hid + 'yY');
      for (const d of [-0.105, 0.105]) K.box('brass', [inn(0.052), W.y0, c + d - 0.006], [inn(0.044), W.y1, c + d + 0.006], hid + 'yY');
      K.cyl('brass', [inn(0.044), 1.36, c], 0.02, 0.062, 0.1, 12, { caps: 'y' }); K.cyl('brass', [inn(0.044), 1.462, c], 0.066, 0.066, 0.012, 14, { caps: 'yY' });
      K.cyl('amber', [inn(0.046), 1.475, c], 0.05, 0.062, 0.2, 14, { caps: 'Y' }); K.cyl('brass', [inn(0.046), 1.676, c], 0.066, 0.05, 0.014, 14, { caps: 'yY' });
      lamps.push([inn(0.05), 1.57, c]);
    }
    // ---- the windows: a deep reveal with rounded corners in brass, and a slim frame ----
    for (let i = 0; i < bays; i++) {
      const c = mid(i), R = 0.16, h = W.half, my = (W.y0 + W.y1) / 2, hy = (W.y1 - W.y0) / 2, D = 0.12;
      const P: [number, number][] = [];                                                        // the opening's outline, round its corners
      for (const [cx, cy, a0] of [[h - R, hy - R, 0], [-h + R, hy - R, 90], [-h + R, -hy + R, 180], [h - R, -hy + R, 270]] as const) for (let k = 0; k <= 6; k++) { const a = (a0 + k * 15) * Math.PI / 180; P.push([c + cx + Math.cos(a) * R, my + cy + Math.sin(a) * R]); }
      const n = P.length, at = (u: number): [number, number] => P[Math.round(u * n) % n], inward = (u: number): V3 => { const [z, y] = at(u); return [0, my - y, (c - z) * 0.5]; };
      K.patch('darkWood', n, 1, (u, v) => { const [z, y] = at(u); return [x + s * D * v, y, z]; }, { out: inward, wrap: true, dens: 20 });
      for (const [d, r] of [[0.004, 0.013], [-D * 0.55, 0.009]] as const) K.tube('brass', (t) => { const f = (t % 1) * n, k = Math.floor(f), p = P[k % n], q = P[(k + 1) % n], g = f - k; return [inn(d), p[1] + (q[1] - p[1]) * g, p[0] + (q[0] - p[0]) * g]; }, r, n * 2, 6);
      // the corners left between the round opening and the square one the walls leave
      for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const cy = my + sy * (hy - R), cz = c + sz * (h - R);
        K.patch('lacquer', 6, 1, (u, v) => { const t = u * Math.PI / 2, ez = Math.cos(t), ey = Math.sin(t), m = Math.max(ez, ey); return [x, cy + sy * R * (ey + (ey / m - ey) * v), cz + sz * R * (ez + (ez / m - ez) * v)]; }, { out: [-s, 0, 0], uv: (_a, _b, p) => [p[2], p[1]] });
      }
      // a bronze screen's worth of draped velvet either side, tied back slim
      for (const e of [-1, 1]) K.patch('velvet', 14, 6, (u, v) => { const y = W.y0 + 0.02 + (W.y1 - W.y0 - 0.04) * v, wd = 0.1 + 0.07 * v ** 2; return [inn(0.05 + 0.022 * Math.sin(u * 21)), y, c + e * (h + 0.05 - u * wd)]; }, { out: [-s, 0, 0] });
    }
  }

  // ---- each bay: the ceiling light, and on the table side the table, its lamps and its chairs ----
  const tub = (cx: number, cz: number, face: number): void => {                                // a tub chair: `face` is the way it looks, radians from +x toward +z
    const R = 0.3, dir = (a: number, r: number): [number, number] => [cx + Math.cos(face + a) * r, cz + Math.sin(face + a) * r];
    K.cyl('brass', [cx, 0.004, cz], 0.2, 0.18, 0.02, 18, { caps: 'Y' }); K.cyl('brass', [cx, 0.02, cz], 0.028, 0.028, 0.2, 10);
    K.cyl('darkWood', [cx, 0.2, cz], R * 0.92, R * 0.98, 0.07, 22, { caps: 'y' }); K.cyl('velvet', [cx, 0.27, cz], R * 0.98, R, 0.12, 22);
    K.patch('velvet', 22, 5, (u, v) => { const [px, pz] = dir(u * Math.PI * 2, R * Math.cos((v * Math.PI) / 2) ** 0.6); return [px, 0.39 + 0.055 * Math.sin((v * Math.PI) / 2), pz]; }, { out: [0, 1, 0], wrap: true, cuv: (u, v) => [0.5 + Math.cos(u * 6.2832) * (1 - v) / 2, 0.5 + Math.sin(u * 6.2832) * (1 - v) / 2], size: [0.6, 0.6], uv: (_a, _b, p) => [p[0], p[2]] });
    // the back wraps round from arm to arm: low at the arms, high behind
    const top = (u: number): number => 0.6 + 0.2 * Math.sin(Math.PI * u) ** 1.6, ang = (u: number): number => Math.PI * (0.42 + 1.16 * u);
    for (const [r, o] of [[R + 0.005, -1], [R + 0.075, 1]] as const) K.patch('velvet', 26, 3, (u, v) => { const [px, pz] = dir(ang(u), r); return [px, 0.26 + (top(u) - 0.26) * v, pz]; }, { out: (u) => [Math.cos(face + ang(u)) * o, 0, Math.sin(face + ang(u)) * o] });
    K.tube('velvet', (t) => { const [px, pz] = dir(ang(t), R + 0.04); return [px, top(t), pz]; }, 0.04, 26, 8, 14);
    K.tube('brass', (t) => { const [px, pz] = dir(ang(t), R + 0.079); return [px, 0.275, pz]; }, 0.006, 24, 5);
    for (const u of [0, 1]) { const [px, pz] = dir(ang(u), R + 0.04); K.cyl('velvet', [px, 0.24, pz], 0.041, 0.041, 0.36, 10); K.ball('velvet', [px, 0.6, pz], 0.0405); }
  };
  for (let i = 0; i < bays; i++) {
    const c = mid(i);
    // a stepped brass and glass light on the crown
    K.cyl('brass', [0, crown - 0.03, c], 0.26, 0.28, 0.03, 28, { caps: 'y' }); K.cyl('amber', [0, crown - 0.075, c], 0.17, 0.22, 0.045, 26, { caps: 'y' }); K.cyl('brass', [0, crown - 0.085, c], 0.1, 0.105, 0.012, 20, { caps: 'yY' }); K.cyl('amber', [0, crown - 0.115, c], 0.05, 0.085, 0.03, 18, { caps: 'y' });
    lamps.push([0, crown - 0.12, c]);
    // the table: a slab with a brass edge on a fluted pedestal, a felt laid in its top
    const { x0, x1, half: th, y: ty } = T;
    K.box('tableTop', [x0, ty - 0.045, c - th], [x1, ty, c + th], 'X', 60);
    for (const [p, q] of [[[x0 - 0.008, ty - 0.034, c - th - 0.008], [x0, ty - 0.01, c + th + 0.008]], [[x0, ty - 0.034, c - th - 0.008], [x1, ty - 0.01, c - th]], [[x0, ty - 0.034, c + th], [x1, ty - 0.01, c + th + 0.008]]] as [V3, V3][]) K.box('brass', p, q);
    K.box('velvet', [x0 + 0.1, ty, c - 0.62], [x1 - 0.2, ty + 0.004, c + 0.62], 'y', 50);
    for (const [p, q] of [[[x0 + 0.094, ty, c - 0.626], [x0 + 0.1, ty + 0.005, c + 0.626]], [[x1 - 0.2, ty, c - 0.626], [x1 - 0.194, ty + 0.005, c + 0.626]], [[x0 + 0.1, ty, c - 0.626], [x1 - 0.2, ty + 0.005, c - 0.62]], [[x0 + 0.1, ty, c + 0.62], [x1 - 0.2, ty + 0.005, c + 0.626]]] as [V3, V3][]) K.box('brass', p, q, 'y');
    K.boxC('darkWood', [(x0 + x1) / 2 + 0.06, (ty - 0.045) / 2, c], 0.34, ty - 0.045, 0.5, 'yY'); for (const d of [-0.2, 0, 0.2]) K.boxC('brass', [(x0 + x1) / 2 - 0.113, (ty - 0.045) / 2, c + d], 0.008, ty - 0.1, 0.014, 'X');
    for (const e of [-1, 1]) {
      const lx = x1 - 0.12, lz = c + e * (th - 0.12);
      K.cyl('brass', [lx, ty, lz], 0.062, 0.056, 0.014, 20, { caps: 'Y' }); K.cyl('brass', [lx, ty + 0.014, lz], 0.03, 0.012, 0.03, 14); K.cyl('brass', [lx, ty + 0.044, lz], 0.0075, 0.0075, 0.15, 8);
      K.patch('amber', 22, 4, (u, v) => { const a = u * Math.PI * 2, r = 0.092 * (1 - 0.62 * v ** 1.7); return [lx + Math.cos(a) * r, ty + 0.16 + 0.1 * v, lz + Math.sin(a) * r]; }, { out: (u) => [Math.cos(u * 6.2832), 0.4, Math.sin(u * 6.2832)], wrap: true });
      K.cyl('brass', [lx, ty + 0.156, lz], 0.094, 0.094, 0.006, 22); K.cyl('brass', [lx, ty + 0.259, lz], 0.036, 0.012, 0.018, 12, { caps: 'Y' });
      lamps.push([lx, ty + 0.2, lz]);
      tub((x0 + x1) / 2 - 0.02, c + e * (th + 0.4), e > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    tub(COACH.eye[0] + 0.02, c, 0);
  }

  // ---- the bench under the other windows ----
  for (let i = 0; i < bays; i++) {
    const a = mid(i) - pitch / 2 + 0.14, b = mid(i) + pitch / 2 - 0.14, x = -X;
    K.box('darkWood', [x, 0, a], [x + 0.42, 0.24, b], 'xy'); K.box('brass', [x + 0.42, 0.2, a], [x + 0.426, 0.212, b], 'x');
    K.box('velvet', [x, 0.24, a], [x + 0.47, 0.38, b], 'xyY');
    K.patch('velvet', 6, 12, (u, v) => [x + 0.07 + 0.4 * u, 0.38 + 0.05 * Math.sin(Math.PI * Math.min(1, u * 1.1)) ** 0.5 * (0.88 + 0.12 * Math.abs(Math.sin(v * Math.PI * 4)) ** 0.4), a + (b - a) * v], { out: [0, 1, 0] });
    K.patch('velvet', 28, 3, (u, v) => [x + 0.1 - 0.05 * v + 0.012 * Math.abs(Math.sin(u * Math.PI * 14)) ** 0.5, 0.38 + 0.38 * v, a + (b - a) * u], { out: [1, 0, 0] });
  }

  // ---- the ends: a lacquer wall with a door, mirrors, prints ----
  for (const e of [-1, 1]) {
    const z = e * Z, n = -e, door = 0.42;
    K.patch('lacquer', 20, 1, (u, v) => { const [x, y] = arc(u); return [x, 2.06 + (y - 2.06) * v, z]; }, { out: [0, 0, n], uv: (_a, _b, p) => [p[0], p[1]] });
    for (const s of [-1, 1]) K.wallZ('lacquer', z, n, s > 0 ? door : -X, s > 0 ? X : -door, 0, 2.06);
    K.box('darkWood', [-door, 0, z], [door, 2.02, z + n * 0.03], (e > 0 ? 'Z' : 'z') + 'y'); K.wallZ('darkWood', z, n, -door, door, 2.02, 2.06);
    for (const [p, q] of [[[-door - 0.02, 0, z], [-door, 2.06, z + n * 0.045]], [[door, 0, z], [door + 0.02, 2.06, z + n * 0.045]], [[-door - 0.02, 2.04, z], [door + 0.02, 2.06, z + n * 0.046]]] as [V3, V3][]) K.box('brass', p, q);
    K.patch('mirror', 28, 1, (u, v) => { const a = u * Math.PI * 2; return [Math.cos(a) * 0.17 * v, 1.52 + Math.sin(a) * 0.17 * v, z + n * 0.034]; }, { out: [0, 0, n], uv: (_a, _b, p) => [p[0] + 0.5, p[1]], cuv: (u, v) => [0.5 + Math.cos(u * 6.2832) * v / 2, 0.5 + Math.sin(u * 6.2832) * v / 2], size: [0.4, 0.4] });
    K.tube('brass', (t) => [Math.cos(t * 6.2832) * 0.175, 1.52 + Math.sin(t * 6.2832) * 0.175, z + n * 0.036], 0.012, 32, 6); K.bar('brass', [door - 0.1, 0.92, z + n * 0.075], [door - 0.1, 1.2, z + n * 0.075], 0.011, 8);
    K.box('brass', [-door + 0.06, 0.1, z + n * 0.03], [door - 0.06, 0.3, z + n * 0.034], e > 0 ? 'Z' : 'z');
    for (const s of [-1, 1]) {
      const w = 0.62, h = w / POSTER_ASPECT, cx = s * 0.94, y0 = 0.98;
      K.quad('poster', [cx - w / 2, y0, z + n * 0.012], [w, 0, 0], [0, h, 0], [0, 0, n], { rect: n > 0 ? POSTER((s > 0 ? 1 : 2) + (e > 0 ? 3 : 0)) : [POSTER((s > 0 ? 1 : 2) + 3)[2], POSTER(4)[1], POSTER((s > 0 ? 1 : 2) + 3)[0], POSTER(4)[3]] });
      for (const [p, q] of [[[cx - w / 2 - 0.02, y0 - 0.02, z], [cx + w / 2 + 0.02, y0, z + n * 0.025]], [[cx - w / 2 - 0.02, y0 + h, z], [cx + w / 2 + 0.02, y0 + h + 0.02, z + n * 0.025]], [[cx - w / 2 - 0.02, y0, z], [cx - w / 2, y0 + h, z + n * 0.025]], [[cx + w / 2, y0, z], [cx + w / 2 + 0.02, y0 + h, z + n * 0.025]]] as [V3, V3][]) K.box('brass', p, q);
    }
  }
  return { K, lamps };
}

let made: CoachKit | null = null;
export function buildCoachKit(): CoachKit {
  if (made) return made;
  let k = 4, b = buildCoach(k), rows = b.K.pack();
  while (rows > CLUB_LM - 4 && k > 0.2) { k = Math.round(k * 0.93 * 1000) / 1000; b = buildCoach(k); rows = b.K.pack(); }
  let h = 2166136261; const mats = b.K.mats;
  for (const m of Object.keys(mats).sort() as ClubMat[]) for (const a of [mats[m].pos, mats[m].luv]) for (const v of a) { h ^= Math.round(v * 20000) | 0; h = Math.imul(h, 16777619); }
  return (made = { mats, rows, hash: (h >>> 0).toString(16), k, lamps: b.lamps });
}
export const COACH_EMITTERS = CLUB_EMITTERS;
