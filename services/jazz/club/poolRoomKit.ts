/**
 * The Blue Lantern Pool Room: a brick and walnut room behind the Crescent Dance Hall, open through a wide arch to a small lounge with its own bandstand.
 * One model and one bake for the two of them, so the stage's light comes through the arch and the table lamps' light goes out of it.
 *
 * Frame as the other rooms (clubKit.ts): the bandstand's front edge at z = 0, the band towards -z; the lounge runs to the arch, the pool room lies beyond it. The table
 * you play on stands across the arch's axis, its long side along z. Its own bed, rails and lamp are drawn by the game (games/pool): here it only casts and catches light
 * (`ghosts`), and the light that falls on its cloth has a piece of the light map of its own (`bed`).
 */
import { type ClubKit, type ClubLayout, type ClubMat, type KitMesh, Kit, type V3, POSTER, POSTER_ASPECT, buildRoom, clubTints, packKit } from './clubKit';
import { CLUB_VENUES, type ClubVenueSpec } from './clubVenues';

/** the lounge in front, dressed as the Crescent is */
export const POOL_LOUNGE: ClubVenueSpec = {
  ...CLUB_VENUES['crescent-dance-hall'], width: 9.5, length: 9.6, height: 4.4, bandW: 6.4, bandD: 3.6, deckH: 0.55, riserH: 0.18,
  seating: 'tables', tables: 8, columns: 3, booths: [], archway: { w: 3.7, h: 2.95 },
};
const FRONT = POOL_LOUNGE.length - POOL_LOUNGE.bandD - 0.8, WALL = FRONT + 0.4;
export const POOL_ROOM = {
  id: 'pool-room', wall: WALL, end: WALL + 8.2, left: -5.9, right: 2.85, height: 3.5,
  /** the middle of the table you play on, the second table beside it, and the height of the cloth */
  table: { x: 0, z: WALL + 3.35 }, second: { x: -3.45, z: WALL + 3.35 }, cloth: 0.8,
  /** half the playing surface (x across, z along), the cushion's depth, and the wooden rail outside it: as playkit/physics/billiards.ts and games/pool */
  halfX: 0.635, halfZ: 1.27, cushion: 0.052, rail: 0.185, railTop: 0.046,
  /** the three shades over a table: how far apart, how high over the cloth, how wide the opal glass inside */
  lamp: { gap: 0.72, h: 0.98, glass: 0.165 },
  arch: { half: 1.65, spring: 1.7, rise: 1.0 },
  /** the chalkboard, for whoever writes on it */
  board: { w: 1.5, h: 0.95 },
};
/** what stands in the bake and is not drawn from this model; `emit` gives light, at that strength */
export interface Ghost { name: string; mesh: KitMesh; tint: V3; emit: number }
export interface PoolRoomKit extends ClubKit { ghosts: Ghost[]; /** where the cloth's light lies in the light map: u and v at (x, z) = (-, -) and (+, +) of the bed */ bed: [number, number, number, number]; bottles: ClubLayout['bottles']; /** the middle of each wall lamp */ sconces: V3[] }

interface Wall { at: V3; /** faces */ n: V3; /** to the right, as you look at it */ r: V3 }
const P = POOL_ROOM, W: Record<'arch' | 'bar' | 'left' | 'right', Wall> = {
  arch: { at: [0, 0, P.wall], n: [0, 0, 1], r: [1, 0, 0] }, bar: { at: [0, 0, P.end], n: [0, 0, -1], r: [-1, 0, 0] },
  left: { at: [P.left, 0, P.table.z], n: [1, 0, 0], r: [0, 0, -1] }, right: { at: [P.right, 0, P.table.z], n: [-1, 0, 0], r: [0, 0, 1] },
};
/** a point on a wall: u to the right, y up, d out from it */
const on = (w: Wall, u: number, y: number, d = 0): V3 => [w.at[0] + w.r[0] * u + w.n[0] * d, y, w.at[2] + w.r[2] * u + w.n[2] * d];

function build(k: number): { K: Kit; layout: ClubLayout; ghosts: Ghost[]; bottles: ClubLayout['bottles']; sconces: V3[] } {
  const G = new Kit(1), { K, layout } = buildRoom(POOL_LOUNGE, k * 0.42), H = P.height, T = P.table, bottles: ClubLayout['bottles'] = [], sconces: V3[] = []; K.k = k;
  // the cloth you play on comes first in its mesh: the game leaves these two triangles out and draws its own, cut to the pockets
  { const x = P.halfX + P.cushion, z = P.halfZ + P.cushion; K.quad('felt', [T.x - x, P.cloth, T.z - z], [2 * x, 0, 0], [0, 0, 2 * z], [0, 1, 0], { dens: 250 / k }); }

  const box = (m: ClubMat, w: Wall, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, dens?: number): void => {
    const hid = d0 < 1e-4 ? (w.n[0] > 0 ? 'x' : w.n[0] < 0 ? 'X' : w.n[2] > 0 ? 'z' : 'Z') : ''; K.box(m, on(w, u0, y0, d0), on(w, u1, y1, d1), hid + (y0 < 1e-4 ? 'y' : ''), dens);
  };
  const face = (m: ClubMat, w: Wall, u0: number, u1: number, y0: number, y1: number, d = 0): void => {
    const n = Math.ceil((u1 - u0) / 3); for (let i = 0; i < n; i++) { const a = u0 + ((u1 - u0) * i) / n, l = (u1 - u0) / n; K.quad(m, on(w, a, y0, d), [w.r[0] * l, 0, w.r[2] * l], [0, y1 - y0, 0], w.n, { origin: [a, y0] }); }
  };
  const DADO = 1.18, TOP = H - 0.26;
  /** walnut to the dado (skirting, raised panels, a brass line, a cap), and a cornice in steps */
  const panelled = (w: Wall, u0: number, u1: number): void => {
    face('darkWood', w, u0, u1, 0, DADO); box('darkWood', w, u0, u1, 0, 0.16, 0, 0.03); box('darkWood', w, u0, u1, DADO - 0.05, DADO, 0, 0.055); box('brass', w, u0, u1, DADO, DADO + 0.01, 0, 0.05, 8);
    const n = Math.max(1, Math.round((u1 - u0) / 0.72)), p = (u1 - u0) / n;
    for (let i = 0; i < n; i++) { const a = u0 + i * p + 0.09, b = u0 + (i + 1) * p - 0.09; box('tableTop', w, a, b, 0.27, DADO - 0.16, 0, 0.014); box('tableTop', w, a + 0.06, b - 0.06, 0.33, DADO - 0.22, 0.014, 0.026); }
  };
  const cornice = (w: Wall, u0: number, u1: number): void => { box('darkWood', w, u0, u1, TOP, TOP + 0.1, 0, 0.06); box('brass', w, u0, u1, TOP - 0.014, TOP, 0, 0.045, 8); box('darkWood', w, u0, u1, TOP + 0.1, H, 0, 0.13); };

  // ---- floor, ceiling and its beams ----
  K.flat('boards', 1, P.left, P.right, FRONT, P.end, 0); K.flat('ceiling', -1, P.left, P.right, P.wall, P.end, H);
  for (let z = P.wall + 1.25; z < P.end - 0.5; z += 1.42) { K.box('darkWood', [P.left, H - 0.2, z - 0.08], [P.right, H, z + 0.08], 'xXY', 18); }

  // ---- the arch wall ----
  const A = P.arch, aw = W.arch, arc = (t: number, g = 0): [number, number] => [-Math.cos(t * Math.PI) * (A.half + g), A.spring + Math.sin(t * Math.PI) * (A.rise + g)];
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? P.left : A.half, u1 = s < 0 ? -A.half : P.right, edge = s * A.half;
    panelled(aw, s < 0 ? u0 : A.half + 0.17, s < 0 ? -A.half - 0.17 : u1); face('brick', aw, u0, u1, DADO, TOP); cornice(aw, u0, u1);
    box('darkWood', aw, Math.min(edge, edge + s * 0.17), Math.max(edge, edge + s * 0.17), 0, A.spring, 0, 0.075); box('brass', aw, Math.min(edge, edge + s * 0.2), Math.max(edge, edge + s * 0.2), A.spring - 0.09, A.spring, 0, 0.095); box('darkWood', aw, Math.min(edge, edge + s * 0.2), Math.max(edge, edge + s * 0.2), 0, 0.26, 0, 0.095);
    K.quad('darkWood', [edge, 0, FRONT], [0, 0, 0.4], [0, A.spring, 0], [-s, 0, 0]);
  }
  K.patch('brick', 36, 3, (a, b) => { const [x, y] = arc(a); return [x, y + (TOP - y) * b, P.wall]; }, { out: [0, 0, 1], uv: (_a, _b, p) => [p[0], p[1]] }); cornice(aw, -A.half, A.half);
  K.patch('darkWood', 36, 1, (a, b) => { const [x, y] = arc(a); return [x, y, FRONT + 0.4 * b]; }, { out: (a) => [Math.cos(a * Math.PI), -Math.sin(a * Math.PI), 0], uv: (a, b) => [b * 0.4, a * 4.2] });
  K.patch('darkWood', 36, 1, (a, b) => { const [x, y] = arc(a, 0.17 * b); return [x, y, P.wall + 0.075]; }, { out: [0, 0, 1], uv: (a, b) => [b * 0.17, a * 4.4] });
  for (const [g, inside] of [[0, true], [0.17, false]] as const) K.patch('darkWood', 36, 1, (a, b) => { const [x, y] = arc(a, g); return [x, y, P.wall + 0.075 * b]; }, { out: (a) => { const s = inside ? 1 : -1; return [s * Math.cos(a * Math.PI), -s * Math.sin(a * Math.PI), 0]; } });
  for (const g of [0.02, 0.15]) K.tube('brass', (t) => { const [x, y] = arc(t, g); return [x, y, P.wall + 0.08]; }, 0.008, 44, 5);
  K.tube('neon', (t) => { const [x, y] = arc(t, 0.235); return [x, y, P.wall + 0.035]; }, 0.011, 56, 6);
  for (const s of [-1, 1]) K.patch('velvet', 30, 4, (a, b) => { const w = 0.42 - 0.16 * Math.sin(Math.min(1, b * 1.5) * Math.PI), x = s * (A.half - 0.02 - a * w); return [x, 0.03 + (A.spring + 0.32) * b, FRONT + 0.12 + 0.05 * Math.sin(a * Math.PI * 9)]; }, { out: [0, 0, 1] });

  // ---- the other three walls ----
  const zl = (P.end - P.wall) / 2, mid = P.table.z - (P.wall + P.end) / 2, side: [Wall, number, number][] = [[W.left, mid - zl, mid + zl], [W.right, -mid - zl, -mid + zl]];
  for (const [w, a, b] of side) { panelled(w, a, b); face('brick', w, a, b, DADO, TOP); cornice(w, a, b); }
  panelled(W.bar, -P.right, -P.left); face('brick', W.bar, -P.right, -P.left, DADO, TOP); cornice(W.bar, -P.right, -P.left);

  // ---- light on the walls: stepped glass fans, and the house's blue lanterns either side of the arch ----
  const sconce = (w: Wall, u: number, y = 1.92): void => {
    sconces.push(on(w, u, y + 0.08, 0.16));
    for (const [i, r] of [0.21, 0.15, 0.09].entries()) K.patch('amber', 12, 1, (a, b) => on(w, u + Math.cos(a * Math.PI) * r * b, y + Math.sin(a * Math.PI) * r * b, 0.06 + i * 0.018), { out: w.n });
    box('brass', w, u - 0.22, u + 0.22, y - 0.045, y, 0, 0.13); box('brass', w, u - 0.05, u + 0.05, y - 0.17, y - 0.045, 0, 0.06);
  };
  sconce(aw, -4.75); sconce(aw, -2.85); sconce(W.left, -1.35); sconce(W.left, 1.95); sconce(W.right, -2.55); sconce(W.right, 0.42); sconce(W.right, 2.9); sconce(W.bar, 3.4); sconce(W.bar, 5.1);
  for (const x of [-2.12, 2.24]) {
    const y = 2.28, z = P.wall + 0.32; K.bar('brass', [x, y + 0.34, P.wall], [x, y + 0.34, z + 0.03], 0.012, 6); K.bar('brass', [x, y + 0.2, z], [x, y + 0.34, z], 0.007, 5); K.bar('brass', [x, y + 0.08, P.wall], [x, y + 0.34, z - 0.06], 0.008, 5);
    K.boxC('brass', [x, y + 0.17, z], 0.2, 0.03, 0.2); K.boxC('brass', [x, y + 0.2, z], 0.12, 0.03, 0.12, 'y'); K.boxC('brass', [x, y - 0.17, z], 0.2, 0.03, 0.2); K.boxC('lantern', [x, y, z], 0.17, 0.31, 0.17, 'yY');
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.boxC('brass', [x + a * 0.09, y, z + b * 0.09], 0.016, 0.31, 0.016, 'yY');
  }

  // ---- prints ----
  const print = (w: Wall, u: number, n: number, h = 0.98, y = 1.52): void => { const pw = h * POSTER_ASPECT; box('lacquer', w, u - pw / 2 - 0.05, u + pw / 2 + 0.05, y - 0.05, y + h + 0.05, 0, 0.03); box('brass', w, u - pw / 2 - 0.014, u + pw / 2 + 0.014, y - 0.014, y + h + 0.014, 0, 0.034); K.quad('poster', on(w, u - pw / 2, y, 0.036), [w.r[0] * pw, 0, w.r[2] * pw], [0, h, 0], w.n, { rect: POSTER(n) }); };
  print(aw, -3.8, 1); print(W.left, -2.6, 2); print(W.left, 0.3, 5, 1.15, 1.42); print(W.left, 3.0, 6); print(W.bar, 4.25, 3); print(W.right, 1.75, 7);

  // ---- right wall: the cue rack, the chalkboard, a shelf for a glass and stools under it ----
  const R = W.right;
  { const u = -1.62, w = 1.16; box('tableTop', R, u - w / 2, u + w / 2, 0.42, 2.2, 0, 0.03); for (const [y, d] of [[0.42, 0.12], [1.66, 0.085]]) box('tableTop', R, u - w / 2 - 0.03, u + w / 2 + 0.03, y, y + 0.055, 0, d); box('tableTop', R, u - w / 2 - 0.05, u + w / 2 + 0.05, 2.2, 2.25, 0, 0.075); box('brass', R, u - w / 2, u + w / 2, 2.17, 2.185, 0, 0.036, 8);
    for (let i = 0; i < 8; i++) { if (i === 5) continue; const c = u + (i - 3.5) * 0.132, o = (y: number): V3 => on(R, c, y, 0.072); K.cyl('lacquer', o(0.475), 0.0145, 0.0125, 0.42, 8); K.cyl('brass', o(0.895), 0.0126, 0.0126, 0.015, 8); K.cyl(i % 3 ? 'parquet' : 'tableTop', o(0.91), 0.0124, 0.0112, 0.17, 8); K.cyl('parquet', o(1.08), 0.0111, 0.0062, 0.84, 8); K.cyl('mirror', o(1.92), 0.0062, 0.0062, 0.024, 8); } }
  { const u = -0.32, { w, h } = P.board, y = 1.42; box('tableTop', R, u - w / 2 - 0.06, u + w / 2 + 0.06, y - 0.06, y + h + 0.06, 0, 0.034); box('tableTop', R, u - w / 2 - 0.02, u + w / 2 + 0.02, y - 0.075, y - 0.05, 0, 0.09); K.quad('slate', on(R, u - w / 2, y, 0.036), [R.r[0] * w, 0, R.r[2] * w], [0, h, 0], R.n, { rect: [0, 0, 1, 1] }); }
  const stool = (x: number, z: number, h = 0.74): void => {
    K.cyl('leather', [x, h - 0.07, z], 0.175, 0.185, 0.07, 22, { caps: 'Y' }); K.cyl('brass', [x, h - 0.085, z], 0.186, 0.186, 0.018, 22, { caps: 'y' });
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; K.bar('darkWood', [x + Math.cos(a) * 0.21, 0, z + Math.sin(a) * 0.21], [x + Math.cos(a) * 0.12, h - 0.08, z + Math.sin(a) * 0.12], 0.015, 7, 14); }
    K.tube('brass', (t) => [x + Math.cos(t * Math.PI * 2) * 0.182, 0.24, z + Math.sin(t * Math.PI * 2) * 0.182], 0.009, 22, 5);
  };
  box('tableTop', R, 0.75, 3.1, 1.04, 1.08, 0, 0.3); box('brass', R, 0.75, 3.1, 1.03, 1.045, 0.29, 0.306, 8); for (const u of [0.95, 1.92, 2.9]) box('darkWood', R, u - 0.025, u + 0.025, 0.86, 1.04, 0, 0.22);
  for (const u of [1.25, 2.15]) { const p = on(R, u, 0, 0.52); stool(p[0], p[2]); }

  // ---- the end wall: a small bar, mirrored, with lit shelves ----
  { const B = W.bar, u0 = -2.2, u1 = 2.1, len = u1 - u0; const r = ((s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)(77);
    box('tableTop', B, u0, u1, 0, 1.03, 1.12, 1.6); box('darkWood', B, u0 - 0.05, u1 + 0.05, 1.03, 1.08, 1.02, 1.74); for (let u = u0 + 0.12; u < u1 - 0.3; u += 0.61) { box('darkWood', B, u, u + 0.5, 0.2, 0.92, 1.6, 1.622); box('brass', B, u + 0.05, u + 0.45, 0.25, 0.262, 1.622, 1.628, 8); }
    K.bar('brass', on(B, u0, 0.2, 1.76), on(B, u1, 0.2, 1.76), 0.02, 8); for (let u = u0 + 0.2; u < u1; u += 1.3) K.bar('brass', on(B, u, 0.2, 1.6), on(B, u, 0.2, 1.76), 0.011, 5);
    box('darkWood', B, u0, u1, 0, 0.95, 0, 0.42); box('tableTop', B, u0 - 0.03, u1 + 0.03, 0.95, 0.99, 0, 0.45);
    K.quad('mirror', on(B, u0, 1.22, 0.014), [B.r[0] * len, 0, B.r[2] * len], [0, 1.5, 0], B.n, { uv: (a, b) => [a, b] });
    for (const u of [u0 - 0.08, u1]) box('darkWood', B, u, u + 0.08, 0.99, 2.78, 0, 0.26); for (const [i, g] of [0.12, 0.02].entries()) box(i ? 'brass' : 'darkWood', B, u0 - g, u1 + g, 2.72 + i * 0.09, 2.81 + i * 0.05, 0, 0.3 - i * 0.03);
    for (const y of [1.42, 1.9]) { box('brass', B, u0, u1, y - 0.02, y, 0.015, 0.25); box('amber', B, u0 + 0.05, u1 - 0.05, y - 0.032, y - 0.02, 0.23, 0.248); for (let u = u0 + 0.14; u < u1 - 0.1; u += 0.108) { const s = 0.85 + r() * 0.35, p = on(B, u + r() * 0.02, y, 0.13 + (r() - 0.5) * 0.05); bottles.push({ x: p[0], y: p[1], z: p[2], s, sy: s * (0.9 + r() * 0.3), glass: Math.floor(r() * 5) }); } }
    for (const u of [-1.35, -0.35, 0.65, 1.6]) { const p = on(B, u, 0, 2.05); stool(p[0], p[2]); } }

  // ---- the second table, whole; and yours, for the bake alone ----
  const table = (Q: Kit, cx: number, cz: number, whole: boolean): void => {
    const { halfX: hx, halfZ: hz, cushion: c, rail, railTop } = P, y = P.cloth, X = hx + rail, Z = hz + rail, wood: ClubMat = 'tableTop';
    if (whole) Q.quad('felt', [cx - hx - c, y, cz - hz - c], [2 * (hx + c), 0, 0], [0, 0, 2 * (hz + c)], [0, 1, 0], { dens: 60 });
    // a cushion from a to b along its rail: the undercut, the nose, the top
    const nose = (along: 'x' | 'z', s: number, a: number, b: number): void => { const at = (t: number, d: number, h: number): V3 => (along === 'z' ? [cx + s * (hx + d), y + h, cz + t] : [cx + t, y + h, cz + s * (hz + d)]), inn: V3 = along === 'z' ? [-s, 0, 0] : [0, 0, -s]; Q.patch('felt', 1, 1, (p, q) => { const d = q * 0.05; return at(a - d + (b - a + 2 * d) * p, d, 0.0363 + 0.0082 * q); }, { out: [0, 1, 0], dens: 40 }); Q.patch('felt', 1, 1, (p, q) => at(a - 0.05 * q + (b - a + 0.1 * q) * p, 0.05 * q, 0.0363 - 0.034 * q), { out: inn, dens: 40 }); };
    const g = 0.082; for (const s of [-1, 1]) { nose('z', s, -hz + g, -g * 0.85); nose('z', s, g * 0.85, hz - g); nose('x', s, -hx + g, hx - g); }
    for (const s of [-1, 1]) { Q.box(wood, [cx + s * (hx + c), y - 0.11, cz - Z], [cx + s * X, y + railTop, cz + Z], '', 34); Q.box(wood, [cx - hx - c, y - 0.11, cz + s * (hz + c)], [cx + hx + c, y + railTop, cz + s * Z], 'xX', 34); }
    Q.box(wood, [cx - X + 0.06, y - 0.36, cz - Z + 0.06], [cx + X - 0.06, y - 0.11, cz + Z - 0.06], 'Y', 20); if (whole) Q.box('brass', [cx - X + 0.045, y - 0.125, cz - Z + 0.045], [cx + X - 0.045, y - 0.11, cz + Z - 0.045], 'Y', 8);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const at: V3 = [cx + a * (X - 0.24), 0, cz + b * (Z - 0.28)]; Q.cyl(wood, at, 0.075, 0.075, 0.05, 14); Q.cyl(wood, [at[0], 0.05, at[2]], 0.05, 0.092, 0.33, 14); Q.cyl(wood, [at[0], 0.38, at[2]], 0.062, 0.09, 0.08, 14); }
    if (whole) for (const a of [-1, 1]) for (const b of [-1, 0, 1]) { const px = cx + a * (hx + (b ? 0.018 : 0.05)), pz = cz + b * (hz + 0.018); Q.disc('lacquer', [px, y + railTop + 0.0015, pz], 0.062, 1, 24, 6); Q.tube('leather', (t) => [px + Math.cos(t * Math.PI * 2) * 0.064, y + railTop + 0.002, pz + Math.sin(t * Math.PI * 2) * 0.064], 0.007, 24, 5); }
  };
  table(K, P.second.x, P.second.z, true); table(G, T.x, T.z, false);
  for (const q of [T, P.second]) for (const s of [-1, 0, 1]) { const z = q.z + s * P.lamp.gap, y = P.cloth + P.lamp.h; G.disc('lantern', [q.x, y + 0.035, z], P.lamp.glass, -1, 28); G.patch('velvet', 28, 3, (a, b) => { const t = a * Math.PI * 2, rr = 0.19 - 0.16 * b, h = 0.17 * Math.sin((b * Math.PI) / 2); return [q.x + Math.cos(t) * rr, y + h, z + Math.sin(t) * rr]; }, { out: (a) => [Math.cos(a * Math.PI * 2), 0.6, Math.sin(a * Math.PI * 2)] }); }

  const tint = poolTints(), ghosts = (Object.keys(G.mats) as ClubMat[]).map((m): Ghost => ({ name: `ghost-${m}`, mesh: G.mats[m], tint: m === 'lantern' ? [1, 0.8, 0.54] : m === 'velvet' ? [0.02, 0.12, 0.075] : tint[m], emit: m === 'lantern' ? 30 : 0 }));
  return { K, layout, ghosts, bottles, sconces };
}

let made: PoolRoomKit | null = null;
export function buildPoolRoom(): PoolRoomKit {
  if (made) return made; let last: ReturnType<typeof build> | null = null; const kit = packKit(P.id, (k) => (last = build(k))), l = kit.mats.felt.luv;
  let h = parseInt(kit.hash, 16); for (const g of last!.ghosts) for (const v of g.mesh.pos) { h ^= Math.round((v + g.emit) * 20000) | 0; h = Math.imul(h, 16777619); }
  return (made = { ...kit, hash: (h >>> 0).toString(16), ghosts: last!.ghosts, bottles: last!.bottles, sconces: last!.sconces, bed: [l[0], l[1], l[6], l[7]] });
}
/** The colours of the two rooms: the Crescent's, with a red walnut and a deeper wine. */
export function poolTints(): Record<ClubMat, V3> {
  return { ...clubTints(POOL_LOUNGE), darkWood: [0.2, 0.098, 0.052], tableTop: [0.27, 0.13, 0.066], boards: [0.34, 0.2, 0.115], ceiling: [0.12, 0.105, 0.1], leather: [0.22, 0.04, 0.035], velvet: [0.13, 0.018, 0.026], brick: [1, 1, 1], felt: [0.022, 0.135, 0.085], parquet: [0.66, 0.46, 0.27] };
}
