/**
 * The Blue Lantern rooms as pure data: one model, drawn by the FAST channel (clubRoom.ts) and by Apex (games/apex/src/musicVenues), and traced by
 * tools/club/bake.py for the light of the room's own fixtures. No three.js here.
 *
 * Built the way the Ironport metro station is (games/apex/src/structures/subwayKit.ts): every surface is a patch with real sizes, texture coordinates in
 * metres, and its own piece of one light map. Change anything here and the rooms have to be baked again: tests/clubKit.test.ts holds the hash to the bake.
 *
 * Frame (as the channel's cast and cameras expect): x across the room, y up from the floor, z along it. The bandstand's front edge is at z = 0, the band
 * towards -z, the house towards +z. The street doors are in the wall behind the audience.
 */
import type { ClubVenueSpec } from './clubVenues';
import { riserFrontZ } from './clubVenues';

export type ClubMat =
  | 'lacquer' | 'brass' | 'plaster' | 'ceiling' | 'boards' | 'parquet' | 'shell' | 'sunburst' | 'chevron' | 'mirror' | 'velvet' | 'darkWood'
  | 'tableTop' | 'leather' | 'carpet' | 'poster' | 'brick' | 'felt' | 'slate' | 'neon' | 'amber' | 'bulb' | 'lantern';
/** surfaces that give light: no light map of their own */
export const CLUB_EMITTERS: readonly ClubMat[] = ['neon', 'amber', 'bulb', 'lantern'];
export interface KitMesh { pos: number[]; nor: number[]; uv: number[]; luv: number[]; idx: number[] }
export type V3 = [number, number, number];
export const CLUB_LM = 2048;

/** the poster sheet (tools/club/art.py): eight prints, four across and two down; fractions from the top left */
export const POSTER = (k: number): [number, number, number, number] => [((k % 4) + 0.006) / 4, ((k >> 2) % 2 + 0.006) / 2, ((k % 4) + 0.994) / 4, ((k >> 2) % 2 + 0.994) / 2];
export const POSTER_ASPECT = 512 / 744;

/** light-map texels a metre, by surface */
const DENS: Record<ClubMat, number> = {
  lacquer: 26, brass: 12, plaster: 24, ceiling: 14, boards: 30, parquet: 30, shell: 22, sunburst: 26, chevron: 20, mirror: 10, velvet: 16, darkWood: 26,
  tableTop: 30, leather: 20, carpet: 22, poster: 22, brick: 22, felt: 34, slate: 20, neon: 1, amber: 1, bulb: 1, lantern: 1,
};

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]), cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

interface Chart { w: number; h: number; mesh: KitMesh; at: number; uv: [number, number][] }
interface PatchOpts {
  /** the way the surface faces (roughly), at the middle of the patch: a direction, or one for each (a, b) */
  out: V3 | ((a: number, b: number) => V3);
  /** texture coordinates: metres from this origin along the patch (default), a function of (a, b, point), or a rectangle of a sheet */
  origin?: [number, number]; uv?: (a: number, b: number, p: V3) => [number, number]; rect?: readonly [number, number, number, number];
  dens?: number; /** closed round in a (a tube, a column): shade across the seam */ wrap?: boolean;
  /** the patch's place in its light-map chart, where (a, b) would waste it */ cuv?: (a: number, b: number) => [number, number]; size?: [number, number];
}

export class Kit {
  mats = {} as Record<ClubMat, KitMesh>;
  charts: Chart[] = [];
  /** `k`: light-map texels against the table above; a part of the building seen only from afar can be drawn with fewer */
  constructor(public k: number) {}
  mesh(m: ClubMat): KitMesh { return (this.mats[m] ??= { pos: [], nor: [], uv: [], luv: [], idx: [] }); }

  /** a grid of nu by nv cells over f(a, b), a and b from 0 to 1 */
  patch(m: ClubMat, nu: number, nv: number, f: (a: number, b: number) => V3, q: PatchOpts): void {
    const M = this.mesh(m), base = M.pos.length / 3, W = nu + 1, P: V3[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(f(i / nu, j / nv));
    const at = (i: number, j: number): V3 => P[j * W + i];
    let lu = 0, lv = 0;
    for (let j = 0; j <= nv; j++) { let l = 0; for (let i = 0; i < nu; i++) l += len(sub(at(i + 1, j), at(i, j))); lu = Math.max(lu, l); }
    for (let i = 0; i <= nu; i++) { let l = 0; for (let j = 0; j < nv; j++) l += len(sub(at(i, j + 1), at(i, j))); lv = Math.max(lv, l); }
    if (lu < 1e-6 || lv < 1e-6) return;
    // which way round: the middle cell's own normal against `out`
    const im = Math.min(nu - 1, nu >> 1), jm = Math.min(nv - 1, nv >> 1), am = (im + 0.5) / nu, bm = (jm + 0.5) / nv;
    const nm = unit(cross(sub(at(im + 1, jm + 1), at(im, jm)), sub(at(im, jm + 1), at(im + 1, jm)))), want = typeof q.out === 'function' ? q.out(am, bm) : q.out, flip = dot(nm, want) < 0, sg = flip ? -1 : 1;
    const d = (q.dens ?? DENS[m]) * this.k, [cw, ch] = q.size ?? [lu, lv];
    const chart: Chart = { w: Math.min(900, Math.max(2, Math.ceil(cw * d) + 1)), h: Math.min(900, Math.max(2, Math.ceil(ch * d) + 1)), mesh: M, at: base, uv: [] };
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const a = i / nu, b = j / nv, p = at(i, j);
      const i0 = q.wrap ? (i + nu - 1) % nu : Math.max(0, i - 1), i1 = q.wrap ? (i + 1) % nu : Math.min(nu, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nv, j + 1);
      let n = cross(sub(at(i1, j), at(i0, j)), sub(at(i, j1), at(i, j0))); n = len(n) < 1e-12 ? (typeof q.out === 'function' ? unit(q.out(a, b)) : mul(nm, sg)) : mul(unit(n), sg);
      M.pos.push(...p); M.nor.push(...n);
      if (q.rect) M.uv.push(q.rect[0] + (q.rect[2] - q.rect[0]) * a, q.rect[3] + (q.rect[1] - q.rect[3]) * b);
      else if (q.uv) M.uv.push(...q.uv(a, b, p));
      else M.uv.push((q.origin?.[0] ?? 0) + a * lu, (q.origin?.[1] ?? 0) + b * lv);
      M.luv.push(0, 0); chart.uv.push(q.cuv ? q.cuv(a, b) : [a, b]);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = base + j * W + i; if (flip) M.idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); else M.idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W); }
    if (!CLUB_EMITTERS.includes(m)) this.charts.push(chart);
  }

  /** a flat face from corner o along u and v, facing `out` */
  quad(m: ClubMat, o: V3, u: V3, v: V3, out: V3, q: Omit<PatchOpts, 'out'> = {}): void { this.patch(m, 1, 1, (a, b) => add(o, add(mul(u, a), mul(v, b))), { out, ...q }); }
  /** a wall in a plane of constant x, facing sx along x; cut into pieces no longer than 4 m so each has a chart of sensible size */
  wallX(m: ClubMat, x: number, sx: number, z0: number, z1: number, y0: number, y1: number, uv?: (z: number, y: number) => [number, number]): void {
    if (z1 - z0 < 1e-4 || y1 - y0 < 1e-4) return;
    const nz = Math.ceil((z1 - z0) / 4), ny = Math.ceil((y1 - y0) / 4);
    for (let i = 0; i < nz; i++) for (let j = 0; j < ny; j++) { const a = z0 + (z1 - z0) * i / nz, b = z0 + (z1 - z0) * (i + 1) / nz, c = y0 + (y1 - y0) * j / ny, e = y0 + (y1 - y0) * (j + 1) / ny; this.quad(m, [x, c, a], [0, 0, b - a], [0, e - c, 0], [sx, 0, 0], uv ? { uv: (_a, _b, p) => uv(p[2], p[1]) } : { origin: [a, c] }); }
  }
  /** a wall in a plane of constant z, facing sz along z */
  wallZ(m: ClubMat, z: number, sz: number, x0: number, x1: number, y0: number, y1: number, uv?: (x: number, y: number) => [number, number]): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) return;
    const nx = Math.ceil((x1 - x0) / 4), ny = Math.ceil((y1 - y0) / 4);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = x0 + (x1 - x0) * i / nx, b = x0 + (x1 - x0) * (i + 1) / nx, c = y0 + (y1 - y0) * j / ny, e = y0 + (y1 - y0) * (j + 1) / ny; this.quad(m, [a, c, z], [b - a, 0, 0], [0, e - c, 0], [0, 0, sz], uv ? { uv: (_a, _b, p) => uv(p[0], p[1]) } : { origin: [a, c] }); }
  }
  /** a level face at height y, looking up (sy = 1) or down (-1) */
  flat(m: ClubMat, sy: number, x0: number, x1: number, z0: number, z1: number, y: number, dens?: number): void {
    if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4) return;
    const nx = Math.ceil((x1 - x0) / 4), nz = Math.ceil((z1 - z0) / 4);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const a = x0 + (x1 - x0) * i / nx, b = x0 + (x1 - x0) * (i + 1) / nx, c = z0 + (z1 - z0) * j / nz, e = z0 + (z1 - z0) * (j + 1) / nz; this.quad(m, [a, y, c], [b - a, 0, 0], [0, 0, e - c], [0, sy, 0], { origin: [a, c], dens }); }
  }
  /** a box between two corners (either way round); `skip` leaves out faces nobody sees (x X y Y z Z: the low and high side of each axis) */
  box(m: ClubMat, p: V3, q: V3, skip = '', dens?: number): void {
    const a: V3 = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], b: V3 = [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])], [w, h, d] = sub(b, a);
    if (w < 1e-5 || h < 1e-5 || d < 1e-5) return;
    if (!skip.includes('X')) this.quad(m, [b[0], a[1], a[2]], [0, 0, d], [0, h, 0], [1, 0, 0], { origin: [a[2], a[1]], dens });
    if (!skip.includes('x')) this.quad(m, [a[0], a[1], a[2]], [0, 0, d], [0, h, 0], [-1, 0, 0], { origin: [a[2], a[1]], dens });
    if (!skip.includes('Y')) this.quad(m, [a[0], b[1], a[2]], [w, 0, 0], [0, 0, d], [0, 1, 0], { origin: [a[0], a[2]], dens });
    if (!skip.includes('y')) this.quad(m, [a[0], a[1], a[2]], [w, 0, 0], [0, 0, d], [0, -1, 0], { origin: [a[0], a[2]], dens });
    if (!skip.includes('Z')) this.quad(m, [a[0], a[1], b[2]], [w, 0, 0], [0, h, 0], [0, 0, 1], { origin: [a[0], a[1]], dens });
    if (!skip.includes('z')) this.quad(m, [a[0], a[1], a[2]], [w, 0, 0], [0, h, 0], [0, 0, -1], { origin: [a[0], a[1]], dens });
  }
  /** a box by its centre and size */
  boxC(m: ClubMat, c: V3, w: number, h: number, d: number, skip = '', dens?: number): void { this.box(m, [c[0] - w / 2, c[1] - h / 2, c[2] - d / 2], [c[0] + w / 2, c[1] + h / 2, c[2] + d / 2], skip, dens); }
  /** an upright round or tapered shaft on the floor point c, from angle t0 to t1 (a full turn by default); `r` may vary round it */
  cyl(m: ClubMat, c: V3, r0: number, r1: number, h: number, sides: number, q: { t0?: number; t1?: number; caps?: string; r?: (t: number) => number; dens?: number } = {}): void {
    const t0 = q.t0 ?? 0, t1 = q.t1 ?? Math.PI * 2, full = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6, rr = q.r ?? ((): number => 1);
    this.patch(m, sides, 1, (a, b) => { const t = t0 + (t1 - t0) * a, r = (r0 + (r1 - r0) * b) * rr(t); return [c[0] + Math.cos(t) * r, c[1] + h * b, c[2] + Math.sin(t) * r]; }, { out: (a) => { const t = t0 + (t1 - t0) * a; return [Math.cos(t), 0, Math.sin(t)]; }, wrap: full, dens: q.dens });
    if (q.caps?.includes('Y')) this.disc(m, [c[0], c[1] + h, c[2]], r1, 1, sides, q.dens);
    if (q.caps?.includes('y')) this.disc(m, c, r0, -1, sides, q.dens);
  }
  /** a level disc looking up or down */
  disc(m: ClubMat, c: V3, r: number, sy: number, sides: number, dens?: number): void {
    this.patch(m, sides, 1, (a, b) => [c[0] + Math.cos(a * Math.PI * 2) * r * b, c[1], c[2] + Math.sin(a * Math.PI * 2) * r * b], { out: [0, sy, 0], uv: (_a, _b, p) => [p[0], p[2]], cuv: (a, b) => [0.5 + Math.cos(a * Math.PI * 2) * b * 0.5, 0.5 + Math.sin(a * Math.PI * 2) * b * 0.5], size: [2 * r, 2 * r], dens });
  }
  /** a round bar from a to b */
  bar(m: ClubMat, a: V3, b: V3, r: number, sides = 6, dens?: number): void {
    const d = unit(sub(b, a)), s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), t = cross(d, s);
    const ring = (f: number): V3 => add(mul(s, Math.cos(f * Math.PI * 2)), mul(t, Math.sin(f * Math.PI * 2)));
    this.patch(m, sides, 1, (u, v) => add(add(a, mul(sub(b, a), v)), mul(ring(u), r)), { out: (u) => ring(u), wrap: true, dens: dens ?? 8 });
  }
  /** a tube of radius r swept along path(t), t from 0 to 1 */
  tube(m: ClubMat, path: (t: number) => V3, r: number, segs: number, sides = 5, dens?: number): void {
    // one frame a ring, each carried on from the last, so the tube never twists where the path turns past a fixed "up"
    const frames: [V3, V3, V3][] = []; let s: V3 = [0, 0, 0];
    for (let j = 0; j <= segs; j++) {
      const t = j / segs, e = 1e-3, d = unit(sub(path(Math.min(1, t + e)), path(Math.max(0, t - e))));
      s = j ? unit(sub(s, mul(d, dot(s, d)))) : unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      frames.push([path(t), s, cross(d, s)]);
    }
    const frame = (v: number): [V3, V3, V3] => frames[Math.min(segs, Math.max(0, Math.round(v * segs - 1e-6)))];
    this.patch(m, sides, segs, (u, v) => { const [p, a, b] = frame(v); return add(p, add(mul(a, Math.cos(u * Math.PI * 2) * r), mul(b, Math.sin(u * Math.PI * 2) * r))); }, { out: (u, v) => { const [, a, b] = frame(v); return add(mul(a, Math.cos(u * Math.PI * 2)), mul(b, Math.sin(u * Math.PI * 2))); }, wrap: true, dens: dens ?? 8 });
  }
  /** a small ball (a bulb) */
  ball(m: ClubMat, c: V3, r: number): void {
    this.patch(m, 6, 3, (a, b) => { const t = a * Math.PI * 2, f = (b - 0.5) * Math.PI; return [c[0] + Math.cos(t) * Math.cos(f) * r, c[1] + Math.sin(f) * r, c[2] + Math.sin(t) * Math.cos(f) * r]; }, { out: (a, b) => { const t = a * Math.PI * 2, f = (b - 0.5) * Math.PI; return [Math.cos(t) * Math.cos(f), Math.sin(f), Math.sin(t) * Math.cos(f)]; }, wrap: true });
  }
  /** pack every patch's piece of the light map, tallest first, on shelves; returns the rows used */
  pack(): number {
    const C = this.charts.slice().sort((a, b) => b.h - a.h || b.w - a.w); let x = 1, y = 1, row = 0;
    for (const c of C) {
      if (x + c.w + 2 > CLUB_LM) { x = 1; y += row + 2; row = 0; }
      for (let k = 0; k < c.uv.length; k++) { c.mesh.luv[(c.at + k) * 2] = (x + 0.5 + c.uv[k][0] * (c.w - 1)) / CLUB_LM; c.mesh.luv[(c.at + k) * 2 + 1] = (y + 0.5 + c.uv[k][1] * (c.h - 1)) / CLUB_LM; }
      x += c.w + 2; row = Math.max(row, c.h);
    }
    return y + row + 1;
  }
}

/** what the room holds that is not baked surface: where things stand, for the cast, the cameras, the props that move and the game */
export interface ClubLayout {
  bounds: { xHalf: number; zBack: number; zFront: number; height: number };
  wainH: number;
  /** table tops (the lamp stands on each) */
  tableSpots: V3[];
  chairs: { x: number; z: number; ry: number }[];
  patrons: { x: number; z: number; ry: number; scale: number; cloth: number }[];
  /** centre of the bar counter, with its bottles and stools */
  barCentre: V3 | null;
  bottles: { x: number; y: number; z: number; s: number; sy: number; glass: number }[];
  stools: V3[];
  /** the horseshoe booths: floor inside (y), outer radius, the way it opens, where a guest's eyes are, the middle of the table top, and where you stand to take it */
  booths: { x: number; y: number; z: number; r: number; face: number; eye: V3; table: V3; stand: { x: number; z: number }; box: boolean }[];
  dance: { xHalf: number; z0: number; z1: number } | null;
  /** the neon name: centre, turn about y, width */
  sign: { x: number; y: number; z: number; ry: number; w: number };
  mirrorBall: V3 | null;
  fans: V3[];
  /** the marquee's chasing bulbs */
  marquee: V3[];
  /** soft halos: lamps, sconces, footlights (warm) */
  glows: { p: V3; k: number }[];
  smoke: { x: number; y: number; z: number; ph: number; s: number }[];
  /** the street doors: the middle of the threshold, inside the room */
  entrance: { x: number; z: number };
  /** the stage wash and rim, for the bake of the stage's light: from, to, half angle (radians), colour, watts */
  stageLights: { from: V3; to: V3; angle: number; color: number; watts: number }[];
}
export interface ClubKit { id: string; mats: Record<ClubMat, KitMesh>; rows: number; hash: string; layout: ClubLayout; /** light-map texel density used, against the table above */ k: number }

function rng(seed: number): () => number { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function buildRoom(spec: ClubVenueSpec, dens: number): { K: Kit; layout: ClubLayout } {
  const K = new Kit(dens), W = spec.width, H = spec.height, xHalf = W / 2, zBack = -spec.bandD - 0.8, zFront = zBack + spec.length, L = spec.length;
  const r = rng(spec.id.length * 7919 + Math.round(W * 13)), wainH = Math.min(1.35, H * 0.34), bw = spec.bandW, bd = spec.bandD, dH = spec.deckH;
  const glows: ClubLayout['glows'] = [], glow = (x: number, y: number, z: number, k = 1): void => { glows.push({ p: [x, y, z], k }); };
  const strip = (len0: number) => (u: number, y: number): [number, number] => [u, (y - len0) / 0.25];                // the chevron band: one turn a metre along, once across its height

  // ---- floor, ceiling ----
  K.flat('boards', 1, -xHalf, xHalf, zBack, zFront, 0);
  K.flat('ceiling', -1, -xHalf, xHalf, zBack, zFront, H);

  // ---- side walls: skirting, lacquer wainscot with brass inlay, cap rail, chevron frieze, picture rail, plaster, a second frieze, a stepped cornice ----
  const friezeTop = wainH + 0.25, railTop = friezeTop + 0.04, upTop = H - 0.5, f2Top = H - 0.25;
  for (const sx of [-1, 1]) {
    const x = sx * xHalf, hid = sx > 0 ? 'X' : 'x';
    K.wallX('lacquer', x, -sx, zBack, zFront, 0, wainH);
    K.box('lacquer', [x - sx * 0.03, 0, zBack], [x, 0.14, zFront], hid + 'yzZ');
    for (let z = zBack + 0.6; z < zFront - 0.3; z += 1.2) K.box('brass', [x - sx * 0.006, 0.17, z - 0.007], [x, wainH - 0.05, z + 0.007], hid + 'yY');
    K.box('lacquer', [x - sx * 0.05, wainH - 0.03, zBack], [x, wainH, zFront], hid + 'zZ'); K.box('brass', [x - sx * 0.055, wainH, zBack], [x, wainH + 0.012, zFront], hid + 'yzZ');
    K.wallX('chevron', x, -sx, zBack, zFront, wainH + 0.012, friezeTop, strip(wainH + 0.012));
    K.box('brass', [x - sx * 0.035, friezeTop, zBack], [x, railTop, zFront], hid + 'zZ');
    K.wallX('plaster', x, -sx, zBack, zFront, railTop, upTop);
    K.wallX('chevron', x, -sx, zBack, zFront, upTop, f2Top, strip(upTop));
    K.box('ceiling', [x - sx * 0.07, f2Top, zBack], [x, H - 0.12, zFront], hid + 'YzZ'); K.box('ceiling', [x - sx * 0.15, H - 0.12, zBack], [x, H, zFront], hid + 'YzZ');
  }
  // the wall behind the band
  K.wallZ(spec.shell === 'proscenium' ? 'plaster' : 'shell', zBack, 1, -xHalf, xHalf, 0, H);

  // ---- the wall behind the house, with the street doors in it ----
  const way = spec.archway, xd = way ? 0 : Math.min(xHalf - 1.5, xHalf * 0.5), dw = way ? way.w / 2 : 0.86, dTop = way ? way.h : Math.min(2.14, H - 0.75);
  const front = (m: ClubMat, y0: number, y1: number, uv?: (x: number, y: number) => [number, number]): void => {
    if (y1 <= dTop + 1e-6) { K.wallZ(m, zFront, -1, -xHalf, xd - dw, y0, y1, uv); K.wallZ(m, zFront, -1, xd + dw, xHalf, y0, y1, uv); }
    else if (y0 >= dTop - 1e-6) K.wallZ(m, zFront, -1, -xHalf, xHalf, y0, y1, uv);
    else { front(m, y0, dTop, uv); front(m, dTop, y1, uv); }
  };
  front('lacquer', 0, wainH); front('chevron', wainH, friezeTop, strip(wainH)); front('plaster', friezeTop, upTop); front('chevron', upTop, f2Top, strip(upTop)); front('ceiling', f2Top, H);
  K.box('lacquer', [-xHalf, 0, zFront - 0.03], [xd - dw, 0.14, zFront], 'Zyx'); K.box('lacquer', [xd + dw, 0, zFront - 0.03], [xHalf, 0.14, zFront], 'ZyX');
  K.box('brass', [-xHalf, friezeTop, zFront - 0.035], [xd - dw - 0.07, railTop, zFront], 'Zx'); K.box('brass', [xd + dw + 0.07, friezeTop, zFront - 0.035], [xHalf, railTop, zFront], 'ZX');
  // the doors: two padded leaves, brass frame, kick and push plates, a round window in each
  if (!way) for (const s of [-1, 1]) {
    K.box('brass', [xd + s * dw, 0, zFront - 0.05], [xd + s * (dw + 0.07), dTop + 0.07, zFront], 'Zy');
    const x0 = xd + s * 0.008, x1 = xd + s * (dw - 0.004);
    K.wallZ('leather', zFront - 0.004, -1, Math.min(x0, x1), Math.max(x0, x1), 0.22, dTop);
    K.box('brass', [x0, 0, zFront - 0.012], [x1, 0.22, zFront], 'Zy'); K.box('brass', [xd + s * 0.06, 0.95, zFront - 0.02], [xd + s * 0.17, 1.4, zFront], 'Z');
    const cx = xd + s * dw * 0.5, cy = Math.min(1.62, dTop - 0.42);
    K.tube('brass', (t) => [cx + Math.cos(t * Math.PI * 2) * 0.17, cy + Math.sin(t * Math.PI * 2) * 0.17, zFront - 0.012], 0.014, 20, 5);
    K.patch('mirror', 16, 1, (a, b) => [cx + Math.cos(a * Math.PI * 2) * 0.16 * b, cy + Math.sin(a * Math.PI * 2) * 0.16 * b, zFront - 0.01], { out: [0, 0, -1], uv: () => [0.02, 0.02], cuv: (a, b) => [0.5 + Math.cos(a * Math.PI * 2) * b * 0.5, 0.5 + Math.sin(a * Math.PI * 2) * b * 0.5], size: [0.32, 0.32] });
  }
  if (!way) K.box('brass', [xd - dw - 0.07, dTop, zFront - 0.05], [xd + dw + 0.07, dTop + 0.07, zFront], 'Zy');
  if (!way) for (const [k, w] of [0.62, 0.42, 0.22].entries()) K.box(k % 2 ? 'brass' : 'lacquer', [xd - w, dTop + 0.07 + k * 0.07, zFront - 0.04 + k * 0.008], [xd + w, dTop + 0.14 + k * 0.07, zFront], 'Zy');   // a stepped head over the doors
  // the blue lantern inside the doors
  const lantern = (x: number, y: number, z: number): void => {
    K.bar('brass', [x, y + 0.2, z], [x, H, z], 0.008, 4);
    K.boxC('brass', [x, y + 0.17, z], 0.2, 0.03, 0.2); K.boxC('brass', [x, y + 0.2, z], 0.12, 0.03, 0.12, 'y'); K.boxC('brass', [x, y - 0.17, z], 0.2, 0.03, 0.2); K.boxC('brass', [x, y - 0.21, z], 0.1, 0.05, 0.1, 'Y');
    K.boxC('lantern', [x, y, z], 0.17, 0.31, 0.17, 'yY');
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.boxC('brass', [x + ax * 0.09, y, z + az * 0.09], 0.016, 0.31, 0.016, 'yY');
  };
  if (!way) lantern(xd, Math.min(H - 0.55, dTop + 0.45), zFront - 0.75);

  // ---- stepped tray ceiling, neon in each step ----
  const steps = H > 5 ? 3 : 1, zc = (zBack + zFront) / 2;
  for (let k = 0; k < steps; k++) {
    const inset = 0.5 + k * Math.min(1.6, W * 0.06), drop = (steps - k) * Math.min(0.32, H * 0.04), w = W - inset * 2, l = L - inset * 2, y = H - drop - 0.012;
    for (const [sw, sl, bx, bz] of [[w + 0.5, 0.5, 0, zc - l / 2], [w + 0.5, 0.5, 0, zc + l / 2], [0.5, l - 0.5, -w / 2, zc], [0.5, l - 0.5, w / 2, zc]]) K.boxC('ceiling', [bx, H - drop / 2, bz], sw, drop, sl, 'Y');
    K.boxC('neon', [0, y, zc - l / 2 + 0.26], w - 0.5, 0.025, 0.025); K.boxC('neon', [0, y, zc + l / 2 - 0.26], w - 0.5, 0.025, 0.025);
    K.boxC('neon', [-w / 2 + 0.26, y, zc], 0.025, 0.025, l - 0.5); K.boxC('neon', [w / 2 - 0.26, y, zc], 0.025, 0.025, l - 0.5);
  }

  // ---- pilasters: stepped plinth, fluted lacquer shaft, stepped brass capital, a three-tier glass fan for a sconce ----
  const colR = Math.min(0.26, 0.1 + H * 0.02), colZ0 = 0.6, colZ1 = zFront - 1.6, colZ: number[] = [];
  for (let i = 0; i < spec.columns; i++) colZ.push(colZ0 + (spec.columns === 1 ? 0 : (i / (spec.columns - 1)) * (colZ1 - colZ0)));
  for (const z of colZ) for (const sx of [-1, 1]) {
    const x = sx * (xHalf - colR * 0.6), mid = sx > 0 ? Math.PI : 0, hid = sx > 0 ? 'X' : 'x', xw = sx * xHalf;
    K.box('lacquer', [x - sx * colR * 1.5, 0, z - colR * 1.5], [xw, 0.22, z + colR * 1.5], hid + 'y'); K.box('brass', [x - sx * colR * 1.3, 0.22, z - colR * 1.3], [xw, 0.28, z + colR * 1.3], hid + 'y');
    const shaftH = H - 0.9;
    K.cyl('lacquer', [x, 0.28, z], colR * 1.04, colR, shaftH, 40, { t0: mid - 2.12, t1: mid + 2.12, r: (t) => 1 - 0.09 * Math.max(0, Math.cos(t * 10)) ** 2 });
    for (let k = 0; k < 3; k++) { const h = colR * (1.1 + k * 0.25); K.box('brass', [x - sx * h, H - 0.62 + k * 0.1, z - h], [xw, H - 0.52 + k * 0.1, z + h], hid + (k ? 'Y' : '')); }
    K.box('lacquer', [x - sx * colR * 1.8, H - 0.32, z - colR * 1.8], [xw, H, z + colR * 1.8], hid + 'Y');
    // a tall room carries a second, larger fan high on the shaft: light has further to go
    for (const [sy, big] of (H > 7 ? [[2.3, 1.25], [H * 0.58, 1.9]] : [[Math.min(2.2, H * 0.6), 1]]) as [number, number][]) {
      for (const [k, rr] of [1.6, 1.15, 0.7].entries()) { const xs = x - sx * (colR + 0.03 + k * 0.018), R = colR * rr * big; K.patch('amber', 10, 1, (a, b) => [xs, sy + Math.sin(a * Math.PI) * R * b, z + Math.cos(a * Math.PI) * R * b], { out: [-sx, 0, 0] }); }
      K.box('brass', [x - sx * (colR + 0.1), sy - 0.05, z - colR * 1.7 * big], [x - sx * colR * 0.8, sy, z + colR * 1.7 * big]);
      glow(x - sx * (colR + 0.14), sy + 0.15 * big, z, 0.55 * big); glow(x - sx * (colR + 0.08), sy + 0.7 * big, z, 0.18 * big);
    }
  }

  // ---- framed posters between the pilasters ----
  const pH = Math.min(1.05, upTop - railTop - 0.35), pW = pH * POSTER_ASPECT, pY = railTop + (upTop - railTop - pH) * 0.42, bz = zFront - L * 0.42, barLen = Math.min(6.5, L * 0.32);
  let nPoster = spec.id.length;
  const print = (sx: number, z: number): void => {
    const x = sx * xHalf, hid = sx > 0 ? 'X' : 'x';
    K.box('brass', [x - sx * 0.03, pY - 0.045, z - pW / 2 - 0.045], [x, pY + pH + 0.045, z + pW / 2 + 0.045], hid);
    K.quad('poster', [x - sx * 0.033, pY, z - sx * pW / 2], [0, 0, sx * pW], [0, pH, 0], [-sx, 0, 0], { rect: POSTER(nPoster++) });
  };
  if (pH > 0.5) for (let i = 0; i + 1 < colZ.length; i++) for (const sx of [-1, 1]) {
    const zm = (colZ[i] + colZ[i + 1]) / 2, gap = colZ[i + 1] - colZ[i];
    if (spec.bar && sx < 0 && Math.abs(zm - bz) < barLen / 2 + gap / 2) continue;                            // the back bar has that wall
    if (gap > 3.4) { print(sx, zm - pW * 0.75); print(sx, zm + pW * 0.75); } else print(sx, zm);
  }

  // ---- the bandstand: a deck with a bowed front, brass nosing, footlights, risers, steps ----
  const zf = (x: number): number => 0.4 - 2 * (x / bw) ** 2;
  K.patch('darkWood', 24, 2, (a, b) => { const x = (a - 0.5) * bw; return [x, dH, zf(x) + (-bd - zf(x)) * b]; }, { out: [0, 1, 0], uv: (_a, _b, p) => [p[0], p[2]] });
  K.patch('lacquer', 24, 1, (a, b) => { const x = (a - 0.5) * bw; return [x, dH * b, zf(x)]; }, { out: [0, 0, 1] });
  for (const s of [-1, 1]) K.wallX('lacquer', s * bw / 2, s, -bd, -0.1, 0, dH);
  K.tube('brass', (t) => { const x = (t - 0.5) * bw; return [x, dH - 0.02, zf(x) + 0.012]; }, 0.026, 28, 6);
  for (let i = 0; i <= 16; i++) { const x = (i / 16 - 0.5) * (bw - 0.3); K.ball('bulb', [x, dH * 0.45, zf(x) + 0.02], 0.025); glow(x, dH * 0.45, zf(x) + 0.06, 0.25); }
  for (let t = 1; t <= 3; t++) {
    const z1 = riserFrontZ(spec, t), depth = z1 + bd; if (depth <= 0.3) continue;
    const rw = bw * (0.94 - t * 0.04), y0 = dH + (t - 1) * spec.riserH, y1 = y0 + spec.riserH;
    K.wallZ('lacquer', z1, 1, -rw / 2, rw / 2, y0, y1); for (const s of [-1, 1]) K.wallX('lacquer', s * rw / 2, s, -bd, z1, y0, y1);
    K.flat('darkWood', 1, -rw / 2, rw / 2, -bd, z1, y1);
    K.box('brass', [-rw / 2, y1 - 0.035, z1], [rw / 2, y1 + 0.003, z1 + 0.02], 'z'); K.boxC('neon', [0, y0 + 0.02, z1 + 0.008], rw - 0.2, 0.012, 0.012);
  }
  for (let k = 0; k < 3; k++) K.box('lacquer', [bw / 2 - 1.05, 0, 0.71 - k * 0.32], [bw / 2 - 0.15, dH * ((k + 1) / 3), 1.03 - k * 0.32], 'y' + (k ? 'z' : ''));

  // ---- the bandshell ----
  const shellZ = -bd - 0.35, marquee: V3[] = [];
  const shellTop = spec.shell === 'arches' ? Math.min(H - 0.15 - dH, bw * 0.58) : spec.shell === 'ballroom' ? Math.min(H - 1.2 - dH, bw * 0.55) : 0;
  if (spec.shell !== 'proscenium') {
    const rings = spec.shell === 'ballroom' ? 6 : 4, R0 = bw * 0.52, sy = shellTop / R0, band = R0 / (rings + 2.2);
    const arc = (rad: number, a: number): [number, number] => [Math.cos(a * Math.PI) * rad, dH + Math.sin(a * Math.PI) * rad * sy];
    for (let k = 0; k < rings; k++) {
      const ro = R0 - k * band, ri = ro - band * 0.62, z0 = shellZ - 0.35 + k * 0.12, z1 = z0 + 0.12, m: ClubMat = k % 2 ? 'brass' : 'lacquer';
      K.patch(m, 32, 1, (a, b) => { const [x, y] = arc(ri + (ro - ri) * b, a); return [x, y, z1]; }, { out: [0, 0, 1], uv: (_a, _b, p) => [p[0], p[1]] });
      K.patch(m, 32, 1, (a, b) => { const [x, y] = arc(ri, a); return [x, y, z0 + (z1 - z0) * b]; }, { out: (a) => [-Math.cos(a * Math.PI), -Math.sin(a * Math.PI), 0] });
      if (!k) K.patch(m, 32, 1, (a, b) => { const [x, y] = arc(ro, a); return [x, y, z0 + (z1 - z0) * b]; }, { out: (a) => [Math.cos(a * Math.PI), Math.sin(a * Math.PI), 0] });
      K.tube('neon', (t) => { const [x, y] = arc(ri - band * 0.19, t); return [x, y, z1 + 0.012]; }, 0.016, 40, 5);
      // the wall of the next step back, so no band floats
      K.patch(k % 2 ? 'lacquer' : 'shell', 32, 1, (a, b) => { const [x, y] = arc(ri - band * 0.38 * b, a); return [x, y, z1]; }, { out: [0, 0, 1], uv: (_a, _b, p) => [p[0], p[1]] });
    }
    const rIn = R0 - rings * band + band * 0.7, zs = shellZ - 0.35 + rings * 0.12 - 0.02;
    K.patch('sunburst', 36, 4, (a, b) => { const [x, y] = arc(rIn * b, a); return [x, y, zs]; }, { out: [0, 0, 1], uv: (a, b) => [0.5 + Math.cos(a * Math.PI) * b * 0.5, Math.sin(a * Math.PI) * b] });
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) { const fh = shellTop * (0.95 - k * 0.16), fx = sx * (R0 + 0.15 + k * 0.2), fz = shellZ - 0.3 + k * 0.05; if (Math.abs(fx) + 0.08 > xHalf - 0.05) continue; K.box(k % 2 ? 'brass' : 'lacquer', [fx - 0.08, dH, zBack], [fx + 0.08, dH + fh, fz + 0.11], 'zy'); }
      K.boxC('neon', [sx * (R0 + 0.07), dH + shellTop * 0.45, shellZ - 0.17], 0.02, shellTop * 0.9, 0.02);
    }
    if (spec.shell === 'ballroom') for (let k = 0; k < 3; k++) K.box('brass', [-bw * (0.25 - k * 0.06), dH + shellTop + 0.04 + k * 0.14, zBack], [bw * (0.25 - k * 0.06), dH + shellTop + 0.16 + k * 0.14, shellZ - 0.25], 'z');
  } else {
    // a theatre: stepped proscenium towers, a header, the house curtain and its valance, bulbs round the opening
    const pw = bw + 1.2, ph = Math.min(H * 0.72, 9);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 3; k++) { const tw = 1.2 - k * 0.3, cx = sx * (pw / 2 + tw / 2 - k * 0.05), th = ph + 1.2 - k * 0.6, td = 0.6 + k * 0.1, cz = 0.15 - k * 0.12; K.box(k === 1 ? 'brass' : 'lacquer', [cx - tw / 2, 0, cz - td / 2], [cx + tw / 2, th, cz + td / 2], 'y'); }
      K.wallZ('chevron', 0.47, 1, sx * (pw / 2 + 0.35) - 0.125, sx * (pw / 2 + 0.35) + 0.125, 0.3, ph, (x, y) => [y, (x - sx * (pw / 2 + 0.35)) / 0.25 + 0.5]);
    }
    K.box('lacquer', [-pw / 2 - 1.2, ph, -0.2], [pw / 2 + 1.2, ph + 1.4, 0.5], '');
    K.wallZ('chevron', 0.51, 1, -pw / 2 - 1.1, pw / 2 + 1.1, ph + 0.375, ph + 0.625, strip(ph + 0.375));
    const fold = (x: number, n: number, amp: number): number => Math.sin((x / pw) * Math.PI * n) * amp;
    K.patch('velvet', 96, 2, (a, b) => { const x = (a - 0.5) * pw; return [x, ph * b, -bd - 0.25 + fold(x, 24, 0.09)]; }, { out: [0, 0, 1], uv: (a, b) => [a * pw * 1.35, b * ph] });
    K.patch('velvet', 96, 2, (a, b) => { const x = (a - 0.5) * pw, sag = 0.25 * Math.abs(Math.sin((x / pw) * Math.PI * 5)); return [x, ph - (1.1 + sag) * (1 - b), -0.1 + fold(x, 30, 0.06)]; }, { out: [0, 0, 1], uv: (a, b) => [a * pw * 1.2, b * 1.2] });
    for (let i = 0; i < 44; i++) {
      const t = i / 43, p: V3 = t < 0.3 ? [-pw / 2 - 0.05, (t / 0.3) * ph, 0.5] : t < 0.7 ? [-pw / 2 + ((t - 0.3) / 0.4) * pw, ph + 0.05, 0.5] : [pw / 2 + 0.05, ((1 - t) / 0.3) * ph, 0.5];
      if (p[1] < dH + 0.2) continue; marquee.push(p); K.ball('bulb', [p[0], p[1], 0.49], 0.045);
    }
  }

  // ---- the bar: a fluted lacquer counter with a foot rail, a mirrored back bar with lit shelves under a stepped head ----
  let barCentre: V3 | null = null; const bottles: ClubLayout['bottles'] = [], stools: V3[] = [];
  if (spec.bar) {
    const bx = -xHalf + 1.55, z0 = bz - barLen / 2, z1 = bz + barLen / 2;
    barCentre = [bx, 1.1, bz];
    K.box('lacquer', [bx - 0.31, 0, z0], [bx + 0.31, 1.02, z1], 'yY');
    for (let k = 0; k < Math.floor(barLen / 0.16); k++) K.box('brass', [bx + 0.31, 0.08, z0 + 0.085 + k * 0.16], [bx + 0.325, 0.94, z0 + 0.12 + k * 0.16], 'xyY', 10);
    K.box('darkWood', [bx - 0.35, 1.02, z0 - 0.05], [bx + 0.43, 1.07, z1 + 0.05]);
    K.bar('brass', [bx + 0.46, 0.22, z0], [bx + 0.46, 0.22, z1], 0.022, 8); K.bar('brass', [bx + 0.44, 1.095, z0], [bx + 0.44, 1.095, z1], 0.016, 6);
    for (let z = z0 + 0.3; z < z1; z += 1.5) K.bar('brass', [bx + 0.32, 0.22, z], [bx + 0.46, 0.22, z], 0.012, 5);
    const mh = Math.min(1.5, H - 1.6), mx = -xHalf + 0.012;
    K.quad('mirror', [mx, 1.3, z0], [0, 0, barLen], [0, mh, 0], [1, 0, 0], { uv: (a, b) => [a, b] });
    K.box('lacquer', [-xHalf, 0, z0], [-xHalf + 0.5, 0.95, z1], 'xy'); K.box('darkWood', [-xHalf, 0.95, z0], [-xHalf + 0.52, 0.99, z1], 'xy');
    for (const sy of [1.45, 1.95]) {
      K.box('brass', [-xHalf + 0.012, sy - 0.02, z0 + 0.1], [-xHalf + 0.31, sy, z1 - 0.1], 'x'); K.box('amber', [-xHalf + 0.29, sy - 0.032, z0 + 0.15], [-xHalf + 0.31, sy - 0.02, z1 - 0.15], 'x');
      glow(-xHalf + 0.35, sy + 0.1, bz - barLen * 0.25, 0.22); glow(-xHalf + 0.35, sy + 0.1, bz + barLen * 0.25, 0.22);
    }
    for (let k = 0; k < 3; k++) { const aw = barLen * (1.04 - k * 0.14), y = Math.min(H - 0.5, 1.32 + mh) + k * 0.12; K.box(k % 2 ? 'brass' : 'lacquer', [-xHalf, y - 0.06, bz - aw / 2], [-xHalf + 0.3 - k * 0.05, y + 0.06, bz + aw / 2], 'x'); }
    for (const s of [-1, 1]) K.box('lacquer', [-xHalf, 0.99, bz + s * (barLen / 2 + 0.07)], [-xHalf + 0.2, Math.min(H - 0.5, 1.32 + mh) - 0.06, bz + s * barLen / 2], 'x');
    const per = Math.floor((barLen - 0.4) / 0.11);
    for (const sy of [1.47, 1.97]) for (let k = 0; k < per; k++) { const s = 0.85 + r() * 0.35; bottles.push({ s, sy: s * (0.9 + r() * 0.3), x: -xHalf + 0.16 + (r() - 0.5) * 0.06, y: sy - 0.018, z: z0 + 0.25 + k * 0.11, glass: Math.floor(r() * 5) }); }
    for (let k = 0; k < Math.floor(barLen / 0.7); k++) stools.push([bx + 0.8, 0, z0 + 0.35 + k * 0.7]);
    lantern(bx + 0.2, Math.min(H - 0.5, 2.55), bz);
  }

  // ---- a leather banquette along the wall facing the bar, between the pilasters ----
  if (spec.seating !== 'rows') for (let i = 0; i + 1 < colZ.length; i++) {
    const a = colZ[i] + colR * 1.9, b = colZ[i + 1] - colR * 1.9; if (colZ[i] < 1.8 || b - a < 1.2) continue;
    if (spec.booths.some((q) => q.x + q.r > xHalf - 0.75 && q.z + q.r > a && q.z - q.r < b)) continue;             // a booth has this stretch of the wall
    K.box('lacquer', [xHalf - 0.6, 0, a], [xHalf, 0.16, b], 'Xy'); K.box('leather', [xHalf - 0.62, 0.16, a], [xHalf, 0.46, b], 'Xy');
    K.box('leather', [xHalf - 0.14, 0.46, a], [xHalf, 1.02, b], 'Xy'); K.box('brass', [xHalf - 0.15, 1.02, a], [xHalf, 1.04, b], 'Xy');
  }

  // ---- horseshoe booths, open towards the band: channelled leather in a lacquer shell with brass bands, on a low plinth, a lamp on the table ----
  const booths: ClubLayout['booths'] = spec.booths.map((q) => {
    const { x, z, r: R, face } = q, base = q.up ?? 0, step = q.up ? 0.24 : 0.15, y = base + step, half = 0.82, t0 = face + half, t1 = face + Math.PI * 2 - half, Rs = R - 0.17, Ri = Rs - 0.45, Rt = Ri - 0.05;
    const P = (rad: number, t: number, h: number): V3 => [x + Math.cos(t) * rad, y + h, z + Math.sin(t) * rad], T = (a: number): number => t0 + (t1 - t0) * a, ribs = Math.round((t1 - t0) * Rs / 0.15);
    // a profile (radius, height) swept round the horseshoe; `up`: how much it looks up rather than in at the table; `rib`: the channels sewn into the back
    const sweep = (m: ClubMat, n: number, prof: [number, number][], up: number, rib = 0): void => K.patch(m, n, prof.length - 1, (a, b) => {
      const [rad, h] = prof[Math.round(b * (prof.length - 1))], c = Math.abs(Math.sin(a * Math.PI * ribs)); return P(rad - rib * Math.sqrt(c), T(a), h);
    }, { out: (a) => { const s = up < 0 ? 1 : -1; return [s * Math.cos(T(a)), Math.max(0, up), s * Math.sin(T(a))]; }, dens: 18, ...(m === 'leather' ? { uv: (a: number, b: number): [number, number] => [a * ribs * 0.15, b * 0.6] } : {}) });   // the drawn leather's own channels fall on the sewn ones
    K.cyl('lacquer', [x, base, z], R + 0.1, R + 0.1, step, 48); K.disc('carpet', [x, y, z], R + 0.1, 1, 48); K.tube('brass', (t) => [x + Math.cos(t * Math.PI * 2) * (R + 0.1), y - 0.012, z + Math.sin(t * Math.PI * 2) * (R + 0.1)], 0.014, 48, 5);
    sweep('lacquer', 48, [[Ri + 0.06, 0], [Ri + 0.06, 0.12]], 0);
    sweep('leather', 60, [[Ri + 0.05, 0.12], [Ri + 0.005, 0.16], [Ri, 0.34], [Ri + 0.02, 0.41], [Ri + 0.08, 0.45], [Ri + 0.2, 0.462], [Rs + 0.02, 0.44]], 1);
    sweep('leather', ribs * 6, [[Rs, 0.43], [Rs - 0.012, 0.56], [Rs, 0.74], [Rs + 0.03, 0.9], [Rs + 0.055, 1.0]], 0.2, 0.028);
    K.tube('leather', (t) => P(Rs + 0.09, T(t), 1.02), 0.062, 56, 8, 16);
    sweep('lacquer', 48, [[R, 0], [R, 1.0]], -1);
    for (const h of [0.1, 0.52, 0.94]) K.tube('brass', (t) => P(R + 0.002, T(t), h), 0.011, 48, 4);
    // the ends of the horseshoe: a stepped panel, brass along its steps
    for (const [t, s] of [[t0, -1], [t1, 1]] as const) {
      const e: V3 = [Math.cos(t), 0, Math.sin(t)], n: V3 = [-Math.sin(t) * s, 0, Math.cos(t) * s];
      for (const [ra, rb, h] of [[Ri - 0.02, Ri + 0.2, 0.52], [Ri + 0.2, Rs - 0.06, 0.74], [Rs - 0.06, R + 0.015, 1.1]] as const) {
        const o = P(ra, t, 0), w = mul(e, rb - ra), up: V3 = [0, h, 0], th = mul(n, 0.05);
        K.quad('lacquer', add(o, th), w, up, n); K.quad('lacquer', o, w, up, mul(n, -1)); K.quad('lacquer', o, th, up, mul(e, -1)); K.quad('lacquer', add(o, w), th, up, e);
        K.quad('brass', add(add(o, up), mul(n, -0.004)), w, mul(n, 0.058), [0, 1, 0]); K.quad('brass', add(add(o, up), mul(n, 0.054)), w, [0, -0.02, 0], n);
      }
    }
    // the table and its lamp, on the side of it nearest the band
    K.cyl('tableTop', P(0, 0, 0.7), Rt, Rt, 0.035, 36, { caps: 'Yy', dens: 30 }); K.tube('brass', (t) => P(Rt + 0.002, t * Math.PI * 2, 0.718), 0.014, 40, 5);
    K.cyl('lacquer', P(0, 0, 0.03), 0.07, 0.045, 0.67, 10); K.cyl('brass', P(0, 0, 0), 0.24, 0.22, 0.03, 20, { caps: 'Y' });
    const lt = face + 1.12, lr = Rt * 0.8, L0 = (h: number): V3 => P(lr, lt, h);
    K.cyl('brass', L0(0.735), 0.042, 0.034, 0.012, 24, { caps: 'Y' }); K.cyl('brass', L0(0.747), 0.03, 0.007, 0.02, 20); K.cyl('brass', L0(0.767), 0.006, 0.005, 0.12, 8);
    K.cyl('amber', L0(0.877), 0.066, 0.034, 0.07, 28); K.cyl('brass', L0(0.874), 0.0675, 0.0665, 0.004, 28); K.cyl('brass', L0(0.946), 0.036, 0.008, 0.014, 20, { caps: 'Y' }); K.ball('brass', L0(0.966), 0.008);
    const lp = L0(0.91), lq = L0(0.75); glow(lp[0], lp[1], lp[2], 0.6); glow(lq[0], lq[1], lq[2], 0.3);
    const box = !!q.up, eye = P(Rs - 0.3, face + Math.PI, 1.18), out = R + 0.75;
    return { x, y, z, r: R, face, eye, table: P(0, 0, 0.735), stand: box ? { x: xHalf - 1.5, z } : { x: x + Math.cos(face) * out, z: z + Math.sin(face) * out }, box };
  });
  // a box on the side wall for a booth that is up there: a half-round balcony on stepped corbels, velvet along its rail
  for (const q of spec.booths) if (q.up) {
    const sx = Math.sign(q.x), wx = sx * xHalf, RB = xHalf - Math.abs(q.x) + q.r + 0.32, y = q.up, mid = sx > 0 ? Math.PI : 0, a0 = mid - Math.PI / 2, a1 = mid + Math.PI / 2;
    const at = (rad: number, t: number, h: number): V3 => [wx + Math.cos(a0 + (a1 - a0) * t) * rad, h, q.z + Math.sin(a0 + (a1 - a0) * t) * rad];
    const half = (m: ClubMat, rad: number, h: number, sy: number): void => K.patch(m, 28, 1, (a, b) => at(rad * b, a, h), { out: [0, sy, 0], uv: (_a, _b, p) => [p[0], p[2]], cuv: (a, b) => [0.5 + Math.cos(a * Math.PI) * b * 0.5, Math.sin(a * Math.PI) * b], size: [rad * 2, rad] });
    const ring = (m: ClubMat, rad: number, h0: number, h1: number, inside = false): void => K.patch(m, 40, 1, (a, b) => at(rad, a, h0 + (h1 - h0) * b), { out: (a) => { const t = a0 + (a1 - a0) * a, s = inside ? -1 : 1; return [Math.cos(t) * s, 0, Math.sin(t) * s]; } });
    half('carpet', RB, y, 1);
    for (const [k, rr] of [1, 0.78, 0.56, 0.34].entries()) { const top = y - k * 0.17; half(k % 2 ? 'lacquer' : 'plaster', RB * rr, top - 0.17, -1); ring(k % 2 ? 'lacquer' : 'plaster', RB * rr, top - 0.17, top); K.tube('brass', (t) => at(RB * rr + 0.004, t, top - 0.16), 0.014, 40, 5); }
    K.tube('neon', (t) => at(RB * 0.8, t, y - 0.185), 0.012, 40, 5);
    ring('lacquer', RB + 0.03, y, y + 0.78); ring('leather', RB - 0.03, y, y + 0.78, true);
    for (const h of [0.08, 0.36, 0.42, 0.68]) K.tube('brass', (t) => at(RB + 0.034, t, y + h), 0.012, 40, 4);
    for (let i = 0; i <= 14; i++) { const t = (i + 0.5) / 15, p = at(RB + 0.036, t, y + 0.1); K.bar('brass', p, [p[0], y + 0.34, p[2]], 0.01, 4); }
    K.tube('velvet', (t) => at(RB, t, y + 0.8), 0.07, 44, 8, 16);
    for (const s of [-1, 1]) {                                                                              // the curtains drawn back at either side of the box
      K.patch('velvet', 28, 3, (a, b) => { const w = 0.62 - 0.2 * Math.sin(b * Math.PI), d = 0.1 + 0.05 * Math.sin(a * Math.PI * 9); return [wx - sx * d, y + 2.75 * b, q.z + s * (RB - 0.1 - a * w)]; }, { out: [-sx, 0, 0] });
    }
    K.box('brass', [wx - sx * 0.2, y + 2.72, q.z - RB + 0.02], [wx, y + 2.8, q.z + RB - 0.02], sx > 0 ? 'X' : 'x'); K.box('lacquer', [wx - sx * 0.24, y + 2.8, q.z - RB - 0.05], [wx, y + 3.02, q.z + RB + 0.05], sx > 0 ? 'X' : 'x');
  }

  // ---- the house: tables with lamps (or theatre rows), where chairs and patrons go ----
  const tableSpots: V3[] = [], chairs: ClubLayout['chairs'] = [], patrons: ClubLayout['patrons'] = []; let dance: ClubLayout['dance'] = null;
  const patron = (x: number, z: number, ry: number): void => { patrons.push({ x, z, ry, scale: 0.94 + r() * 0.12, cloth: Math.floor(r() * 8) }); };
  if (spec.seating === 'rows') {
    const z0 = 2.6, gap = 0.95, rows = Math.floor((zFront - 2.5 - z0) / gap);
    K.flat('carpet', 1, -0.6, 0.6, 1.4, zFront, 0.006); K.flat('carpet', 1, -xHalf, xHalf, zFront - 2.2, zFront, 0.005);
    for (let i = 0; i < rows; i++) for (let x = -xHalf + 1.6; x <= xHalf - 1.6; x += 0.56) {
      if (Math.abs(x) < 0.6) continue;
      const zz = z0 + i * gap + x * x * 0.012 * i * 0.08, ry = Math.PI + Math.atan2(x, zz + 6) * 0.3;
      chairs.push({ x, z: zz, ry }); if (r() < 0.62) patron(x, zz + 0.02, ry);
    }
  } else {
    if (spec.seating === 'dance') {
      const w = Math.min(bw * 0.9, W - 5), l = Math.min(L * 0.3, 9); dance = { xHalf: w / 2, z0: 1.0, z1: 1.0 + l };
      K.flat('parquet', 1, -w / 2, w / 2, 1.0, 1.0 + l, 0.012);
      K.box('brass', [-w / 2 - 0.03, 0, 0.975], [w / 2 + 0.03, 0.014, 1.0], 'y'); K.box('brass', [-w / 2 - 0.03, 0, 1.0 + l], [w / 2 + 0.03, 0.014, 1.025 + l], 'y');
      K.box('brass', [-w / 2 - 0.03, 0, 1.0], [-w / 2, 0.014, 1.0 + l], 'yzZ'); K.box('brass', [w / 2, 0, 1.0], [w / 2 + 0.03, 0.014, 1.0 + l], 'yzZ');
    }
    const cand: [number, number][] = [], gx = W < 9 ? 1.45 : 1.7;
    for (let z = 1.6; z < zFront - 1.6; z += 1.75) for (let x = -xHalf + 1.3; x <= xHalf - 1.5; x += gx) {
      const jx = x + (r() - 0.5) * 0.4, jz = z + (r() - 0.5) * 0.4;
      if (dance && Math.abs(jx) < dance.xHalf + 0.9 && jz > dance.z0 - 0.6 && jz < dance.z1 + 0.6) continue;
      if (barCentre && jx < barCentre[0] + 1.25 && Math.abs(jz - barCentre[2]) < barLen / 2 + 0.6) continue;
      if (jz < 1.5 && Math.abs(jx) < bw / 2) continue;
      if (Math.abs(jx - (bw / 2 - 0.15)) < 1.05 && jz < 4.6) continue;                                     // the singer's aisle to the bandstand steps
      if (Math.abs(jx - xd) < 1.3 && jz > zFront - 3.2) continue;                                          // clear inside the doors
      cand.push([jx, jz]);
    }
    cand.sort((a, b) => a[1] - b[1] + (Math.abs(a[0]) - Math.abs(b[0])) * 0.2);
    for (const [x, z] of cand.slice(0, spec.tables)) {
      tableSpots.push([x, 0.76, z]);
      K.cyl('tableTop', [x, 0.725, z], 0.36, 0.36, 0.03, 24, { caps: 'Y', dens: 26 });
      K.tube('brass', (t) => [x + Math.cos(t * Math.PI * 2) * 0.362, 0.74, z + Math.sin(t * Math.PI * 2) * 0.362], 0.012, 28, 4);
      K.cyl('lacquer', [x, 0.03, z], 0.05, 0.035, 0.695, 8); K.cyl('brass', [x, 0, z], 0.22, 0.2, 0.03, 16, { caps: 'Y' });
      K.cyl('brass', [x, 0.755, z], 0.03, 0.012, 0.03, 8); K.cyl('brass', [x, 0.785, z], 0.012, 0.008, 0.24, 6);
      K.cyl('amber', [x, 1.03, z], 0.085, 0.05, 0.1, 12); K.tube('brass', (t) => [x + Math.cos(t * Math.PI * 2) * 0.086, 1.03, z + Math.sin(t * Math.PI * 2) * 0.086], 0.006, 16, 4);
      glow(x, 1.07, z, 0.9); glow(x, 0.77, z, 0.35);
      const nC = r() < 0.4 ? 3 : 2;
      for (let c = 0; c < nC; c++) {
        const a = Math.PI * 0.25 + (c / Math.max(1, nC - 1)) * Math.PI * 0.5 + (nC === 3 ? -0.2 : 0), cx = x + Math.cos(a) * 0.55, cz = z + Math.sin(a) * 0.55, ry = Math.atan2(-(cx - x * 0.3), -(cz + 2));
        chairs.push({ x: cx, z: cz, ry }); if (r() < 0.78) patron(cx, cz, ry);
      }
    }
  }

  // ---- what hangs from the ceiling ----
  let mirrorBall: V3 | null = null; const fans: V3[] = [];
  if (spec.ceilingPiece === 'mirrorBall') { mirrorBall = [0, H - 1.6, dance ? (dance.z0 + dance.z1) / 2 : 4]; K.bar('brass', [0, H - 1.05, mirrorBall[2]], [0, H, mirrorBall[2]], 0.01, 4); }
  else if (spec.ceilingPiece === 'fans') for (const fz of [3, 8, 13].filter((z) => z < zFront - 2)) for (const fx of [-W * 0.22, W * 0.22]) { fans.push([fx, H - 0.85, fz]); K.bar('brass', [fx, H - 0.82, fz], [fx, H, fz], 0.012, 4); K.cyl('brass', [fx, H - 0.92, fz], 0.07, 0.09, 0.14, 10, { caps: 'y' }); }
  else if (spec.ceilingPiece === 'chandelier') {
    const cz = 9;
    for (let k = 0; k < 4; k++) {
      const rr = 1.6 - k * 0.32, y = H - 2.4 - k * 0.32;
      K.tube('brass', (t) => [Math.cos(t * Math.PI * 2) * rr, y, cz + Math.sin(t * Math.PI * 2) * rr], 0.03, 40, 5); K.tube('amber', (t) => [Math.cos(t * Math.PI * 2) * (rr - 0.06), y - 0.03, cz + Math.sin(t * Math.PI * 2) * (rr - 0.06)], 0.02, 40, 4);
      for (let j = 0; j < 6; j++) glow(Math.cos((j / 6) * Math.PI * 2) * rr, y - 0.05, cz + Math.sin((j / 6) * Math.PI * 2) * rr, 0.3);
      if (k < 3) for (let j = 0; j < 4; j++) { const a = (j / 4) * Math.PI * 2 + 0.4; K.bar('brass', [Math.cos(a) * rr, y, cz + Math.sin(a) * rr], [Math.cos(a) * (rr - 0.32), y - 0.32, cz + Math.sin(a) * (rr - 0.32)], 0.008, 4); }
    }
    K.bar('brass', [0, H - 2.4, cz], [0, H, cz], 0.02, 5); for (let j = 0; j < 4; j++) { const a = (j / 4) * Math.PI * 2; K.bar('brass', [0, H - 1.6, cz], [Math.cos(a) * 1.6, H - 2.4, cz + Math.sin(a) * 1.6], 0.008, 4); }
  }

  // a hall too tall for wall light alone: amber glass drums on brass rods, in a row down the house (two rows where the middle is taken)
  if (H > 5) {
    const y = H - Math.max(1.5, H * 0.24), rr = Math.min(0.55, 0.22 + H * 0.028), xs = spec.ceilingPiece === 'fans' ? [0] : [-W * 0.29, W * 0.29], n = Math.max(2, Math.round((zFront - 3) / (spec.ceilingPiece === 'fans' ? 5 : 6.5)));
    for (const px of xs) for (let i = 0; i < n; i++) {
      const pz = spec.ceilingPiece === 'fans' ? 5.5 + i * 5 : 2.5 + (i + 0.5) * ((zFront - 4.5) / n); if (pz > zFront - 1.5) continue;
      K.bar('brass', [px, y + rr * 0.8, pz], [px, H, pz], 0.012, 5); K.cyl('brass', [px, y + rr * 0.74, pz], rr * 1.08, rr * 0.5, rr * 0.12, 16, { caps: 'y' });
      K.cyl('amber', [px, y, pz], rr * 0.72, rr, rr * 0.74, 16, { caps: 'y' }); K.cyl('amber', [px, y - rr * 0.22, pz], rr * 0.36, rr * 0.72, rr * 0.22, 16, { caps: 'y' });
      glow(px, y + rr * 0.3, pz, 1.6 * rr / 0.4);
    }
  }

  // ---- the neon name ----
  const signW = Math.min(W * 0.45, 4.2);
  let sign: ClubLayout['sign'] = spec.shell === 'proscenium' ? { x: 0, y: Math.min(H * 0.72, 9) + 1.0, z: 0.53, ry: 0, w: signW } : { x: 0, y: Math.min(H - 0.35, dH + shellTop + (spec.shell === 'ballroom' ? 0.9 : 0.3)), z: shellZ - 0.1, ry: 0, w: signW };
  if (spec.shell === 'arches' && sign.y < dH + shellTop + 0.1) sign = { x: xHalf - 0.02, y: H - 0.86, z: zFront - L * 0.42, ry: -Math.PI / 2, w: Math.min(signW, 2.6) };   // a low cellar: on the side wall, facing the bar

  const smoke: ClubLayout['smoke'] = [];
  for (let i = 0; i < 7; i++) { const s = Math.min(H * 1.2, 2.2 + r() * Math.min(5, W * 0.25)); smoke.push({ s, x: (r() - 0.5) * W * 0.8, y: Math.min(H - s * 0.3, dH + 1.2 + r() * H * 0.3), z: -bd * 0.6 + r() * Math.min(10, L * 0.5), ph: r() * Math.PI * 2 }); }

  // the stage's own light, as clubLighting.ts hangs it: three warm spots on a pipe over the front tables, a blue rim behind the shell
  const pipeZ = Math.min(3.2, zFront * 0.3), pipeY = Math.min(H - 0.15, 6.5), stageLights: ClubLayout['stageLights'] = [];
  for (let i = 0; i < 3; i++) { const x = (i - 1) * bw * 0.32, from: V3 = [x, pipeY, pipeZ], to: V3 = [x * 0.9, dH + 0.9, -bd * 0.5], d = len(sub(to, from)); stageLights.push({ from, to, angle: Math.min(0.75, Math.atan((bw * 0.24) / d)), color: 0xffc488, watts: 7 * d * d }); }
  { const from: V3 = [0, Math.min(H - 0.25, dH + 3.6), -bd - 0.3], to: V3 = [0, dH + 1.2, 0.8], d = len(sub(to, from)); stageLights.push({ from, to, angle: 0.95, color: spec.blue, watts: 3 * d * d }); }

  return { K, layout: { bounds: { xHalf, zBack, zFront, height: H }, wainH, tableSpots, chairs, patrons, barCentre, bottles, stools, booths, dance, sign, mirrorBall, fans, marquee, glows, smoke, entrance: { x: xd, z: zFront - 0.9 }, stageLights } };
}

const lin = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
/** A palette colour in linear light, lifted to at least `floor` luminance with its hue kept: the palettes were picked for the old flat-lit room and are near black,
 *  and a wall that reflects under 2% of its light stays black whatever shines on it. */
export function clubColor(hex: number, floor = 0): V3 {
  const c: V3 = [lin((hex >> 16) & 255), lin((hex >> 8) & 255), lin(hex & 255)], y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], k = y < floor ? floor / Math.max(y, 1e-4) : 1;
  const g = k > 1 ? 0.3 : 0, yk = y * k;                                                                    // a lifted colour loses a little of its strength, as paint does
  return [Math.min(0.9, c[0] * k * (1 - g) + yk * g), Math.min(0.9, c[1] * k * (1 - g) + yk * g), Math.min(0.9, c[2] * k * (1 - g) + yk * g)];
}
/** What each surface's drawn picture is multiplied by in this room (the pictures are drawn pale, so one set serves all four rooms); for the lit ones, their colour. */
export function clubTints(spec: ClubVenueSpec): Record<ClubMat, V3> {
  const p = spec.palette;
  return {
    lacquer: clubColor(p.lacquer, 0.022), brass: clubColor(p.brass, 0.3), plaster: clubColor(p.wall, 0.075), ceiling: clubColor(p.ceiling, 0.05), boards: clubColor(p.floor, 0.1),
    parquet: [0.5, 0.31, 0.15], shell: clubColor(p.shell, 0.09), sunburst: [1, 1, 1], chevron: [1, 1, 1], mirror: [1, 1, 1], velvet: clubColor(p.velvet, 0.05), darkWood: [0.1, 0.066, 0.045],
    tableTop: [0.12, 0.075, 0.05], leather: [0.2, 0.035, 0.03], carpet: [1, 1, 1], poster: [1, 1, 1], brick: [1, 1, 1], felt: [0.03, 0.13, 0.085], slate: [1, 1, 1],
    neon: clubColor(spec.cove), amber: [1, 0.6, 0.27], bulb: [1, 0.8, 0.55], lantern: clubColor(spec.blue),
  };
}
/** metres a repeat of each drawn surface along u and v (0 = the picture is laid once over the piece, by its own uv) */
export const CLUB_TILE: Record<ClubMat, [number, number]> = {
  lacquer: [1.2, 1.2], brass: [0.5, 0.5], plaster: [3, 3], ceiling: [1, 1], boards: [2.4, 2.4], parquet: [1.2, 1.2], shell: [2, 2], sunburst: [0, 0], chevron: [1, 0], mirror: [0, 0], velvet: [1, 1],
  darkWood: [2, 2], tableTop: [0.6, 0.6], leather: [0.6, 0.6], carpet: [1.2, 1.2], poster: [0, 0], brick: [1.8, 1.8], felt: [0.3, 0.3], slate: [0, 0], neon: [0, 0], amber: [0, 0], bulb: [0, 0], lantern: [0, 0],
};

const kits = new Map<string, ClubKit>();
/** A room's model. The light map is 2048 square: a big room is drawn into it at a lower texel density than a small one. */
export const buildClubKit = (spec: ClubVenueSpec): ClubKit => packKit(spec.id, (k) => buildRoom(spec, k));
/** Build at the finest texel density that fits the light map, pack it, and take its hash. Built once a page. */
export function packKit(id: string, build: (dens: number) => { K: Kit; layout: ClubLayout }): ClubKit {
  const had = kits.get(id); if (had) return had;
  let k = 3, built = build(k), rows = built.K.pack();
  while (rows > CLUB_LM - 4 && k > 0.15) { k = Math.round(k * 0.88 * 1000) / 1000; built = build(k); rows = built.K.pack(); }
  let h = 2166136261; const mats = built.K.mats;
  for (const m of Object.keys(mats).sort() as ClubMat[]) for (const a of [mats[m].pos, mats[m].luv]) for (const v of a) { h ^= Math.round(v * 20000) | 0; h = Math.imul(h, 16777619); }
  const kit: ClubKit = { id, mats, rows, hash: (h >>> 0).toString(16), layout: built.layout, k };
  kits.set(id, kit); return kit;
}
