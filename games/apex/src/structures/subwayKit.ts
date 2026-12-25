/**
 * An underground metro station, drawn once in its own straight frame and used twice: tools/subway/bake.py traces the light of its fixtures through exactly
 * this geometry into one light map, and subwayStation.ts bends it to each station's track and shades it with that map. Pure data, no three.js.
 *
 * The style is Ironport's own Art Deco, from the years the city's towers went up: stepped pilasters and portals, zigzag bands in lustre glaze, bronze.
 *
 * Frame: x to the side (the track centre line is x = 0), y up from the rail heads, z along the track. Everything is built for x >= 0 and mirrored, so both
 * halves share the same texels. Texture coordinates are metres (signs: 0..1 in the station's sign sheet).
 * Change anything here and the map has to be baked again: tests/subwayStation.test.ts compares KIT_HASH with the baked one.
 */
export type SubwayMat = 'tile' | 'frieze' | 'cove' | 'platform' | 'tactile' | 'concrete' | 'bed' | 'steel' | 'stainless' | 'bronze' | 'rail' | 'rubber' | 'wood' | 'yellow' | 'lamp' | 'lampFar' | 'sconce' | 'sign' | 'art' | 'screen' | 'glass';
export interface KitMesh { pos: number[]; nor: number[]; uv: number[]; luv: number[]; idx: number[] }
export type V3 = [number, number, number];

export const LM_SIZE = 2048;
/** the main numbers (metres) */
export const ST = {
  half: 50, plat: 47, edge: 4.1, wall: 9.28, yP: 1.025, yC: 7.38,
  colX: 5.65, tileTop: 6.55, frieze: [3.5, 4.0] as [number, number],
  mezz: { z: 7, y: 5.06, under: 4.64 },
  stair: { x0: 7.0, x1: 9.2, z0: 7, risers: 24, tread: 0.28 },
  lift: { x0: 7.0, x1: 9.2, z0: -9.4, z1: -7 },
  exit: { half: 1.7, risers: 16, tread: 0.28, x0: 10.2 },
  /** the hung fluorescent row over each platform: half width of the lens, its underside, half length, first centre, spacing, count each way */
  lamp: { x: 6.55, w: 0.13, y: 6.36, l: 1.2, z0: 9.6, dz: 3.2, n: 12 },
};
/** the sign sheet (fractions of a square canvas: u0, v0 from the top, u1, v1) */
export const SHEET = {
  name: [0, 0, 1, 0.16], column: [0, 0.17, 0.16, 0.45], hang: [0.18, 0.17, 1, 0.27], hang2: [0.18, 0.28, 1, 0.38], lift: [0.18, 0.39, 0.42, 0.45], exit: [0.44, 0.39, 1, 0.45],
  map: [0, 0.47, 0.42, 0.98], ad1: [0.44, 0.47, 0.70, 0.98], ad2: [0.72, 0.47, 0.98, 0.98], machine: [0.0, 0.455, 0.0, 0.455],
} as const;
/** the shared picture sheet (tools/subway/art.mjs): eight posters in two rows of four, two murals under them */
export const POSTER = (k: number): [number, number, number, number] => [(k % 4) / 4 + 0.004, (k >> 2) * 690 / 2560 + 0.003, (k % 4 + 1) / 4 - 0.004, ((k >> 2) + 1) * 690 / 2560 - 0.003];
export const MURAL = (k: number): [number, number, number, number] => [0.002, (1380 + k * 590) / 2560 + 0.002, 0.998, (1970 + k * 590) / 2560 - 0.002];
export const SCREENS = { machine: [0, 0, 0.5, 1], floor: [0.5, 0, 1, 1] } as const;

/** light-map texels a metre, by surface */
const DENS: Record<SubwayMat, number> = { tile: 35, frieze: 35, cove: 18, platform: 35, tactile: 26, concrete: 15, bed: 18, steel: 24, stainless: 20, bronze: 16, rail: 6, rubber: 10, wood: 24, yellow: 14, lamp: 1, lampFar: 1, sconce: 1, sign: 20, art: 20, screen: 1, glass: 1 };
interface Chart { w: number; h: number; mesh: KitMesh; at: number; uv: [number, number][] }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]), cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

class Kit {
  mats = {} as Record<SubwayMat, KitMesh>;
  charts: Chart[] = [];
  mesh(m: SubwayMat): KitMesh { return (this.mats[m] ??= { pos: [], nor: [], uv: [], luv: [], idx: [] }); }
  /**
   * A flat face from corner o along edges u and v (it faces u x v; give v2 for a trapezium's far edge). Cut at every 5 m of z, on the same planes as its
   * neighbours, so the bend to a curved track opens no cracks. `uv` places the texture: its origin in metres, or a sheet rectangle.
   */
  quad(m: SubwayMat, o: V3, u: V3, v: V3, q: { uv?: [number, number]; rect?: readonly [number, number, number, number]; dens?: number; v2?: V3; n0?: V3; n1?: V3; swap?: boolean } = {}): void {
    const lu = len(u), lv = len(v); if (lu < 1e-5 || lv < 1e-5) return;
    const M = this.mesh(m), base = M.pos.length / 3, n = unit(cross(u, v)), v2 = q.v2 ?? v;
    const cuts = (e: V3): number[] => {
      const out = [0]; if (Math.abs(e[2]) > 0.01) { const z0 = o[2], z1 = o[2] + e[2], s = Math.sign(e[2]); for (let k = s > 0 ? Math.floor(z0 / 5) + 1 : Math.ceil(z0 / 5) - 1; s > 0 ? k * 5 < z1 - 0.01 : k * 5 > z1 + 0.01; k += s) { const t = (k * 5 - z0) / e[2]; if (t > 0.001) out.push(t); } }
      out.push(1); return out;
    };
    const A = cuts(u), B = cuts(v), d = q.dens ?? DENS[m], chart: Chart = { w: Math.max(2, Math.ceil(lu * d) + 1), h: Math.max(2, Math.ceil(lv * d) + 1), mesh: M, at: base, uv: [] };
    for (const b of B) for (const a of A) {
      const p = add(add(o, mul(u, a)), add(mul(v, b * (1 - a)), mul(v2, b * a)));
      M.pos.push(...p); M.nor.push(...(q.n0 && q.n1 ? unit(add(mul(q.n0, 1 - a), mul(q.n1, a))) : n));
      if (q.rect) M.uv.push(q.rect[0] + (q.rect[2] - q.rect[0]) * a, q.rect[3] + (q.rect[1] - q.rect[3]) * b);
      else { const s = (q.uv?.[0] ?? 0) + a * lu, t = (q.uv?.[1] ?? 0) + b * lv; M.uv.push(q.swap ? t : s, q.swap ? s : t); }
      M.luv.push(0, 0); chart.uv.push([a, b]);
    }
    const W = A.length; for (let j = 0; j + 1 < B.length; j++) for (let i = 0; i + 1 < W; i++) { const k = base + j * W + i; M.idx.push(k, k + 1, k + W, k + 1, k + W + 1, k + W); }
    if (m !== 'lamp' && m !== 'lampFar' && m !== 'sconce' && m !== 'screen' && m !== 'glass') this.charts.push(chart);
  }
  /** a box from corner a to corner b; `skip` leaves out faces nobody sees (x X y Y z Z: the low and high side of each axis) */
  box(m: SubwayMat, a: V3, b: V3, skip = '', q: { dens?: number; rect?: readonly [number, number, number, number]; rectOn?: string } = {}): void {
    const [w, h, d] = sub(b, a), on = (f: string): { dens?: number; rect?: readonly [number, number, number, number]; uv: [number, number] } => ({ dens: q.dens, rect: q.rectOn?.includes(f) ? q.rect : undefined, uv: m === 'steel' ? [0, f === 'y' || f === 'Y' ? 0 : a[1]] : f === 'x' || f === 'X' ? [a[2], a[1]] : f === 'z' || f === 'Z' ? [a[0], a[1]] : [a[0], a[2]] });
    if (!skip.includes('X')) this.quad(m, [b[0], a[1], b[2]], [0, 0, -d], [0, h, 0], on('X'));
    if (!skip.includes('x')) this.quad(m, [a[0], a[1], a[2]], [0, 0, d], [0, h, 0], on('x'));
    if (!skip.includes('Y')) this.quad(m, [a[0], b[1], b[2]], [w, 0, 0], [0, 0, -d], on('Y'));
    if (!skip.includes('y')) this.quad(m, [a[0], a[1], a[2]], [w, 0, 0], [0, 0, d], on('y'));
    if (!skip.includes('Z')) this.quad(m, [a[0], a[1], b[2]], [w, 0, 0], [0, h, 0], on('Z'));
    if (!skip.includes('z')) this.quad(m, [b[0], a[1], a[2]], [-w, 0, 0], [0, h, 0], on('z'));
  }
  /** a round bar from a to b, its shading smooth round it */
  bar(m: SubwayMat, a: V3, b: V3, r: number, sides = 8): void {
    const d = unit(sub(b, a)), s = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), t = cross(d, s);
    const ring = (k: number): V3 => { const f = (k / sides) * Math.PI * 2; return add(mul(s, Math.cos(f)), mul(t, Math.sin(f))); };
    for (let k = 0; k < sides; k++) { const n0 = ring(k), n1 = ring(k + 1), p = add(a, mul(n0, r)), q = add(a, mul(n1, r)); this.quad(m, p, sub(q, p), sub(b, a), { n0, n1, dens: 9 }); }
  }
  /** pack every face's patch of light map, tallest first, on shelves */
  pack(): number {
    const C = this.charts.slice().sort((a, b) => b.h - a.h || b.w - a.w); let x = 1, y = 1, row = 0;
    for (const c of C) {
      if (x + c.w + 2 > LM_SIZE) { x = 1; y += row + 2; row = 0; }
      for (let k = 0; k < c.uv.length; k++) { c.mesh.luv[(c.at + k) * 2] = (x + 0.5 + c.uv[k][0] * (c.w - 1)) / LM_SIZE; c.mesh.luv[(c.at + k) * 2 + 1] = (y + 0.5 + c.uv[k][1] * (c.h - 1)) / LM_SIZE; }
      x += c.w + 2; row = Math.max(row, c.h);
    }
    return y + row + 1;
  }
}

export interface SubwayKit { mats: Record<SubwayMat, KitMesh>; /** light-map rows used */ rows: number; hash: string }

/** the station's right half (x >= 0) */
export function buildSubwayKit(): SubwayKit {
  const K = new Kit(), { half: H, plat: PL, edge: E, wall: W, yP, yC } = ST;
  const bays = (z0: number, z1: number, f: (a: number, b: number) => void): void => { for (let z = z0; z < z1 - 0.01;) { const n = Math.min(z1, (Math.floor(z / 10 + 1e-6) + 1) * 10); f(z, n); z = n; } };
  const up: V3 = [0, 1, 0];
  /** a face looking -x (the side wall) from z a to b, y0 to y1 */
  const faceIn = (m: SubwayMat, x: number, a: number, b: number, y0: number, y1: number): void => K.quad(m, [x, y0, a], [0, 0, b - a], [0, y1 - y0, 0], { uv: [a, y0] });
  const top = (m: SubwayMat, x0: number, x1: number, z0: number, z1: number, y: number, dens?: number): void => K.quad(m, [x0, y, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], { uv: [x0, -z1], dens });
  const under = (m: SubwayMat, x0: number, x1: number, z0: number, z1: number, y: number, dens?: number): void => K.quad(m, [x0, y, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], { uv: [x0, z0], dens });

  // ---- the track way: floor, plinths, clips, running rails, drain, contact rail under its cover ----
  bays(-H, H, (a, b) => {
    top('bed', 0, 5.0, a, b, -0.3);
    for (const r of [2.3 - 0.7175, 2.3 + 0.7175]) {
      top('bed', r - 0.32, r + 0.32, a, b, -0.14);
      K.quad('bed', [r - 0.36, -0.3, a], [0, 0, b - a], [0.04, 0.16, 0], { uv: [a, 0] }); K.quad('bed', [r + 0.36, -0.3, b], [0, 0, a - b], [-0.04, 0.16, 0], { uv: [a, 0] });
      top('rail', r - 0.037, r + 0.037, a, b, 0.03); faceIn('rail', r - 0.037, a, b, -0.03, 0.03); K.quad('rail', [r + 0.037, -0.03, b], [0, 0, a - b], [0, 0.06, 0]);
      K.quad('steel', [r - 0.07, -0.115, a], [0, 0, b - a], [0.033, 0.085, 0], { dens: 6 }); K.quad('steel', [r + 0.07, -0.115, b], [0, 0, a - b], [-0.033, 0.085, 0], { dens: 6 });
    }
    top('rubber', 2.1, 2.5, a, b, -0.285);
    top('rail', 0.86, 0.94, a, b, 0.12); K.quad('rail', [0.94, -0.02, b], [0, 0, a - b], [0, 0.14, 0]);
    K.box('wood', [0.77, 0.22, a], [1.03, 0.26, b], 'zZ', { dens: 6 }); K.box('wood', [0.75, 0.02, a], [0.78, 0.24, b], 'zZY', { dens: 6 });
  });
  for (let z = -H + 0.35; z < H; z += 0.7) for (const r of [2.3 - 0.7175, 2.3 + 0.7175]) for (const s of [-1, 1]) { const x = r + s * 0.13; K.box('rubber', [x - 0.06, -0.14, z - 0.08], [x + 0.06, -0.085, z + 0.08], 'y', { dens: 4 }); }
  for (let z = -H + 1.5; z < H; z += 3) K.box('concrete', [0.76, -0.3, z - 0.05], [0.84, 0.22, z + 0.05], 'y', { dens: 5 });

  // ---- the platform: an overhanging edge over the refuge, a yellow tactile strip, worn concrete ----
  bays(-PL, PL, (a, b) => {
    faceIn('concrete', 5.0, a, b, -0.3, yP - 0.24); under('concrete', E, 5.0, a, b, yP - 0.24);
    faceIn('yellow', E, a, b, yP - 0.06, yP); faceIn('concrete', E, a, b, yP - 0.24, yP - 0.06);
    top('concrete', E, E + 0.09, a, b, yP, 20); top('tactile', E + 0.09, E + 0.7, a, b, yP); top('platform', E + 0.7, W, a, b, yP);
  });
  for (const s of [-1, 1]) {
    // the ends: a wall down to the track, a gate and railing across
    const z = s * PL, d: V3 = [s * (W - E), 0, 0]; K.quad('concrete', [s > 0 ? E : W, -0.3, z], d, [0, yP + 0.3, 0]);
    top('bed', 5.0, W, Math.min(z, s * H), Math.max(z, s * H), -0.3);
    for (const y of [0.45, 0.8, 1.1]) K.bar('stainless', [E + 0.2, yP + y, z - s * 0.12], [W, yP + y, z - s * 0.12], 0.02, 6);
    for (let x = E + 0.2; x < W; x += 1.0) K.bar('stainless', [x, yP, z - s * 0.12], [x, yP + 1.1, z - s * 0.12], 0.024, 6);
  }

  // ---- the side wall: cove, glazed tile, the mosaic band with a name tablet in each bay, plaster over it; tiled pilasters ----
  const mz = ST.mezz, ex = ST.exit, [f0, f1] = ST.frieze;
  const panel = (a: number, b: number, x: number): void => {
    faceIn('cove', x, a, b, yP, yP + 0.16); faceIn('tile', x, a, b, yP + 0.16, f0); faceIn('frieze', x, a, b, f0, f1); faceIn('tile', x, a, b, f1, a >= -10 && b <= 10 && Math.abs(a + b) < 20 ? mz.under : ST.tileTop);
  };
  bays(-H, H, (a, b) => {
    const lo = Math.abs(a) < Math.abs(b) ? a : b, inner = Math.abs(lo) < 1e-6;
    if (inner) {
      // the bays either side of the middle: the mezzanine stands in them, with the way out to the street through the wall
      const s = b > 0 ? 1 : -1, span = (p: number, q: number, y0: number, y1: number, m: SubwayMat = 'tile'): void => faceIn(m, W, Math.min(s * p, s * q), Math.max(s * p, s * q), y0, y1);
      span(0, 10, yP, yP + 0.16, 'cove'); span(0, 10, yP + 0.16, f0); span(0, 10, f0, f1, 'frieze'); span(0, 10, f1, mz.under); span(mz.z, 10, mz.under, ST.tileTop); span(ex.half, mz.z, mz.y, ST.tileTop);
      span(mz.z, 10, ST.tileTop, yC, 'concrete'); span(ex.half, mz.z, ST.tileTop, yC, 'concrete');
    } else { panel(a, b, W); faceIn('concrete', W, a, b, ST.tileTop, yC); }
  });
  // stepped pilasters: three tiers, each narrower, prouder and taller than the last, bronze on the shoulders, a stepped glass sconce on the face
  for (let z = -40; z <= 40; z += 10) if (Math.abs(z) > 15) {
    let back = W;
    for (const [hw, d, yt] of [[0.5, 0.06, 6.05], [0.35, 0.12, 6.3], [0.2, 0.19, ST.tileTop]]) {
      const x = W - d;
      for (const [m, y0, y1] of [['cove', yP, yP + 0.16], ['tile', yP + 0.16, f0], ['frieze', f0, f1], ['tile', f1, yt]] as [SubwayMat, number, number][]) {
        faceIn(m, x, z - hw, z + hw, y0, y1); K.quad(m, [back, y0, z - hw], [x - back, 0, 0], [0, y1 - y0, 0], { uv: [0, y0] }); K.quad(m, [x, y0, z + hw], [back - x, 0, 0], [0, y1 - y0, 0], { uv: [0, y0] });
      }
      K.box('bronze', [x - 0.012, yt - 0.05, z - hw - 0.012], [back, yt, z + hw + 0.012], 'X'); back = x;
    }
    K.box('bronze', [back - 0.17, 4.52, z - 0.15], [back, 4.58, z + 0.15], 'X'); K.box('bronze', [back - 0.13, 4.46, z - 0.1], [back, 4.52, z + 0.1], 'XY');
    for (const [k, [w, d, h]] of [[0.13, 0.15, 0.2], [0.09, 0.11, 0.2], [0.05, 0.07, 0.24]].entries()) { const y = 4.58 + k * 0.2; K.box('sconce', [back - d, y, z - w], [back - 0.004, y + h, z + w], 'Xy'); K.box('bronze', [back - d - 0.006, y + h - 0.012, z - w - 0.006], [back, y + h + 0.004, z + w + 0.006], 'X'); }
  }
  // a stepped cornice where the tile meets the ceiling
  bays(-H, H, (a, b) => { if (Math.abs(a + b) < 19) return; K.box('concrete', [W - 0.1, 6.95, a], [W, 7.1, b], 'XzZ'); K.box('concrete', [W - 0.18, 7.1, a], [W, 7.24, b], 'XzZ'); K.box('concrete', [W - 0.27, 7.24, a], [W, yC, b], 'XzZY'); K.box('bronze', [W - 0.03, ST.tileTop - 0.02, a], [W, ST.tileTop + 0.03, b], 'XzZ'); K.box('bronze', [W - 0.02, f0 - 0.02, a], [W, f0, b], 'XzZ'); K.box('bronze', [W - 0.02, f1, a], [W, f1 + 0.02, b], 'XzZ'); });
  for (let z = -10; z <= 10; z += 20) {
    const x = W - 0.12;
    for (const [m, y0, y1] of [['cove', yP, yP + 0.16], ['tile', yP + 0.16, f0], ['frieze', f0, f1], ['tile', f1, ST.tileTop]] as [SubwayMat, number, number][]) {
      if (Math.abs(z) === 10 && y0 >= f1) continue;
      faceIn(m, x, z - 0.35, z + 0.35, y0, y1);
      K.quad(m, [W, y0, z - 0.35], [-0.12, 0, 0], [0, y1 - y0, 0], { uv: [0, y0] }); K.quad(m, [x, y0, z + 0.35], [0.12, 0, 0], [0, y1 - y0, 0], { uv: [0, y0] });
    }
    if (Math.abs(z) !== 10) top('concrete', x, W, z - 0.35, z + 0.35, ST.tileTop);
  }
  for (const z of [-45, -35, -25, -15, 25, 35, 45]) {
    if (Math.abs(z) > 44) continue;
    K.box('sign', [W - 0.035, 2.42, z - 2.0], [W, 3.12, z + 2.0], 'X', { rect: SHEET.name, rectOn: 'x' });
  }
  const frame = (z: number, w: number, y0: number, y1: number, r: readonly [number, number, number, number]): void => {
    K.box('stainless', [W - 0.05, y0 - 0.05, z - w / 2 - 0.05], [W, y1 + 0.05, z + w / 2 + 0.05], 'X'); K.quad('sign', [W - 0.056, y0, z - w / 2], [0, 0, w], [0, y1 - y0, 0], { rect: r });
  };
  frame(-31.6, 1.2, 1.5, 2.95, SHEET.map); frame(22, 1.2, 1.5, 2.95, SHEET.map);
  // framed posters: a steel frame, a dark mount, the print behind glass; two murals at eye level and one high on the wall in each half, in a bronze-dark trim
  const print = (z: number, k: number, y0 = 1.96, h = 1.38): void => { const w = h * 0.742; for (const [d, t] of [[0.10, 0.10], [0.05, 0.16]]) K.box('bronze', [W - 0.045, y0 + h + 0.06, z - w / 2 + 0.06 - d + t], [W, y0 + h + 0.06 + t * 0.6, z + w / 2 - 0.06 + d - t], 'Xy'); K.box('bronze', [W - 0.045, y0 - 0.06, z - w / 2 - 0.06], [W, y0 + h + 0.06, z + w / 2 + 0.06], 'X'); K.quad('rubber', [W - 0.047, y0 - 0.03, z - w / 2 - 0.03], [0, 0, w + 0.06], [0, h + 0.06, 0]); K.quad('art', [W - 0.05, y0, z - w / 2], [0, 0, w], [0, h, 0], { rect: POSTER(k) }); };
  ([[-22.2, 0], [-18.55, 4], [-17.25, 5], [-12.6, 6], [17.3, 1], [18.65, 2], [28.1, 3], [31.6, 7], [36, 4]] as [number, number][]).forEach(([z, k]) => print(z, k));
  const mural = (z: number, y0: number, k: number): void => { const w = 6, h = 1.728; K.box('bronze', [W - 0.05, y0 - 0.08, z - w / 2 - 0.08], [W, y0 + h + 0.08, z + w / 2 + 0.08], 'X'); K.quad('art', [W - 0.054, y0, z - w / 2], [0, 0, w], [0, h, 0], { rect: MURAL(k) }); };
  mural(-43.7, 1.52, 0); mural(43.7, 1.52, 1); mural(-25, 4.3, 1); mural(25, 4.3, 0);
  for (const s of [-1, 1]) print(s * 5.1, s > 0 ? 2 : 0, ST.mezz.y + 0.78, 1.1);
  // a help point: a steel case on the wall, its call button lit
  K.box('stainless', [W - 0.14, yP + 0.85, -28.6], [W, yP + 1.75, -28.25], 'X'); K.quad('screen', [W - 0.143, yP + 1.45, -28.54], [0, 0, 0.23], [0, 0.2, 0], { rect: SCREENS.floor }); K.quad('rubber', [W - 0.143, yP + 1.0, -28.54], [0, 0, 0.23], [0, 0.3, 0]);

  // ---- the end wall round the tunnel's mouth (its section: 6.4 m half width, 6.2 m high, a sloped haunch) ----
  for (const s of [-1, 1]) {
    const z = s * H, face = (m: SubwayMat, x0: number, x1: number, y0: number, y1: number): void => { if (s > 0) K.quad(m, [x1, y0, z], [x0 - x1, 0, 0], [0, y1 - y0, 0], { uv: [x0, y0] }); else K.quad(m, [x0, y0, z], [x1 - x0, 0, 0], [0, y1 - y0, 0], { uv: [x0, y0] }); };
    face('concrete', 5.35, 6.4, -0.3, 0.95);                                              // the end of the tunnel's side bench
    K.quad('concrete', s > 0 ? [W, -0.3, PL] : [W, -0.3, -H], [0, 0, H - PL], [0, yP + 0.3, 0]);                     // the side wall below the platform's level, past its end
    face('tile', 6.4, W, -0.3, ST.tileTop); face('concrete', 0, W, ST.tileTop, yC); face('concrete', 0, 6.4, 6.2, ST.tileTop);
    // the mouth's own portal: three steps back into the wall, a bronze edge outside them
    for (const [k, m] of (['tile', 'frieze', 'cove', 'bronze'] as SubwayMat[]).entries()) {
      const d = [0.32, 0.22, 0.12, 0.05][k], x0 = 6.4 + [0, 0.18, 0.36, 0.54][k], w = k === 3 ? 0.05 : 0.18, y0 = 6.2 + [0, 0.18, 0.36, 0.54][k], za = Math.min(z, z - s * d), zb = Math.max(z, z - s * d), hid = s > 0 ? 'Z' : 'z';
      K.box(m, [x0, -0.3, za], [x0 + w, y0 + w, zb], hid + 'y'); K.box(m, [0, y0, za], [x0, y0 + w, zb], hid + 'xX');
    }
    const a: V3 = [6.4, 5.1, z], b: V3 = [6.4, 6.2, z], c: V3 = [5.0, 6.2, z];
    if (s > 0) K.quad('concrete', a, [-0.001, 0.001, 0], sub(b, a), { v2: sub(c, a) }); else K.quad('concrete', b, [0.001, -0.001, 0], sub(c, b), { v2: sub(c, b) });
    if (s < 0) K.quad('concrete', c, sub(a, c), sub(b, c), { v2: sub(b, a) }); else K.quad('concrete', a, sub(c, a), sub(b, a), { v2: sub(b, c) });
  }

  // ---- riveted columns, the girders over them, the ceiling between, pipes ----
  const cx = ST.colX, gy = 6.83;
  for (let z = -45; z <= 45; z += 10) {
    const mid = Math.abs(z) < mz.z, tops: [number, number][] = mid ? [[yP, mz.under - 0.34], [mz.y, gy]] : [[yP, gy]];
    for (const [y0, y1] of tops) {
      K.box('concrete', [cx - 0.26, y0, z - 0.26], [cx + 0.26, y0 + 0.1, z + 0.26], 'y');
      for (const s of [-1, 1]) K.box('steel', [cx + (s < 0 ? -0.17 : 0.145), y0 + 0.1, z - 0.15], [cx + (s < 0 ? -0.145 : 0.17), y1, z + 0.15], 'yY');
      K.box('steel', [cx - 0.145, y0 + 0.1, z - 0.012], [cx + 0.145, y1, z + 0.012], 'yYxX');
      // stepped bronze collars: a capital and a base
      if (y0 === yP) { for (const [r, h, d] of [[0.2, 0.1, 0.62], [0.25, 0.12, 0.5], [0.31, 0.14, 0.36], [0.38, 0.18, 0.18]]) K.box('bronze', [cx - r, y1 - d - h * 0.2, z - r], [cx + r, y1 - d + h, z + r]); K.box('bronze', [cx - 0.21, y0 + 0.1, z - 0.19], [cx + 0.21, y0 + 0.26, z + 0.19], 'y'); }
      if (y0 === yP) for (const s of [-1, 1]) K.box('sign', [cx + (s < 0 ? -0.185 : 0.17), 2.35, z - 0.13], [cx + (s < 0 ? -0.17 : 0.185), 2.81, z + 0.13], s < 0 ? 'X' : 'x', { rect: SHEET.column, rectOn: s < 0 ? 'x' : 'X' });
    }
    // the girder across the hall: a web between two flanges
    K.box('steel', [0, gy, z - 0.16], [W, gy + 0.03, z + 0.16], 'xX'); for (const s of [-1, 1]) K.quad('steel', s > 0 ? [0, gy + 0.03, z + 0.01] : [W, gy + 0.03, z - 0.01], [s * W, 0, 0], [0, yC - gy - 0.03, 0]);
    if (mid) K.box('steel', [0, mz.under - 0.34, z - 0.16], [W, mz.under, z + 0.16], 'xXY');
  }
  bays(-H, H, (a, b) => {
    under('concrete', 0, 4.6, a, b, yC); under('concrete', 4.6, W, a, b, yC);
    for (const [x, y, r] of [[8.95, 7.12, 0.06], [8.75, 7.16, 0.035], [8.62, 7.17, 0.025]] as V3[]) K.bar(r > 0.05 ? 'steel' : 'stainless', [x, y - 0.5, a], [x, y - 0.5, b], r, 8);
    K.bar('stainless', [cx, gy - 0.05, a], [cx, gy - 0.05, b], 0.016, 6);
  });

  // ---- the light: a row of fluorescent fixtures hung over each platform; more on and under the mezzanine and in the exit ----
  const L = ST.lamp;
  const fixture = (m: 'lamp' | 'lampFar', x: number, y: number, z: number, rod: number): void => {
    K.box('bronze', [x - 0.15, y + 0.05, z - L.l - 0.04], [x + 0.15, y + 0.11, z + L.l + 0.04], '', { dens: 8 }); K.box('bronze', [x - 0.08, y + 0.11, z - L.l * 0.8], [x + 0.08, y + 0.15, z + L.l * 0.8], 'y', { dens: 6 });
    K.box(m, [x - L.w, y, z - L.l], [x + L.w, y + 0.05, z + L.l], 'Y');
    if (rod) for (const s of [-0.8, 0.8]) K.bar('stainless', [x, y + 0.11, z + s], [x, rod, z + s], 0.008, 4);
  };
  for (let k = 0; k < L.n; k++) for (const s of [-1, 1]) fixture('lamp', L.x, L.y, s * (L.z0 + k * L.dz), yC);
  for (const z of [-5.2, 0, 5.2]) { fixture('lampFar', 6.2, mz.under - 0.12, z, 0); fixture('lampFar', 2.2, yC - 0.12, z, 0); fixture('lampFar', 6.2, yC - 0.12, z, 0); }
  fixture('lampFar', 8.1, mz.under - 0.12, 0, 0);

  // ---- the mezzanine over the tracks: slab, tiled parapets, fare gates either side of the way in, ticket machines ----
  const S = ST.stair, X = ST.lift;
  for (const [a, b] of [[-mz.z, 0], [0, mz.z]]) { top('platform', 0, W, a, b, mz.y); under('concrete', 0, W, a, b, mz.under); }
  for (const s of [-1, 1]) {
    const z = s * mz.z, x1 = S.x0;
    K.quad('steel', s > 0 ? [0, mz.under, z] : [W, mz.under, z], [s * W, 0, 0], [0, mz.y - mz.under, 0]);
    K.box('tile', [0, mz.y, Math.min(z, z - s * 0.14)], [x1, mz.y + 1.02, Math.max(z, z - s * 0.14)], 'xyY'); K.box('bronze', [0, mz.y + 1.02, Math.min(z + s * 0.02, z - s * 0.16)], [x1 + 0.02, mz.y + 1.07, Math.max(z + s * 0.02, z - s * 0.16)], 'x');
    // bronze fins on the parapet's outer face, rising and falling in steps
    for (let k = 0; k < 22; k++) { const x = 0.16 + k * 0.31, h = [0.34, 0.5, 0.66, 0.82, 0.66, 0.5][k % 6]; K.box('bronze', [x - 0.03, mz.y + 0.06, Math.min(z, z + s * 0.045)], [x + 0.03, mz.y + 0.06 + h, Math.max(z, z + s * 0.045)], s > 0 ? 'z' : 'Z', { dens: 12 }); }
    // the gate line: turnstiles in the middle, a railing on to the walls
    for (let x = 0.42; x < 4.6; x += 0.84) {
      const g = s * 3.3; K.box('stainless', [x - 0.13, mz.y, g - 0.55], [x + 0.13, mz.y + 0.98, g + 0.55], 'y'); K.box('rubber', [x - 0.135, mz.y + 0.98, g - 0.55], [x + 0.135, mz.y + 1.0, g + 0.55], 'y');
      for (let k = 0; k < 3; k++) { const t = 0.5 + k * 2.094; K.bar('stainless', [x - 0.13, mz.y + 0.82, g], [x - 0.52, mz.y + 0.82 + Math.min(0, Math.sin(t) * 0.4), g + Math.cos(t) * 0.22], 0.02, 6); }
      K.quad('screen', [x - 0.09, mz.y + 1.002, g + 0.42], [0.18, 0, 0], [0, 0, -0.14], { rect: SCREENS.floor });
    }
    for (const y of [0.15, 0.55, 1.0]) K.bar('stainless', [4.8, mz.y + y, s * 3.3], [W, mz.y + y, s * 3.3], 0.022, 6);
    for (let x = 4.8; x < W; x += 0.14) K.bar('stainless', [x, mz.y + 0.15, s * 3.3], [x, mz.y + 1.0, s * 3.3], 0.008, 4);
    const m = s * 2.45; K.box('stainless', [W - 0.55, mz.y, m - 0.45], [W, mz.y + 1.85, m + 0.45], 'yX'); K.quad('screen', [W - 0.555, mz.y + 1.05, m - 0.27], [0, 0, 0.54], [0, 0.42, 0], { rect: SCREENS.machine }); K.box('rubber', [W - 0.6, mz.y + 0.62, m - 0.3], [W - 0.55, mz.y + 0.9, m + 0.3], 'X');
  }

  // ---- a flight of stairs: treads and risers, a yellow nosing, a steel stringer, balusters and two handrails ----
  const rise = (mz.y - yP) / S.risers, run = S.tread;
  for (let k = 0; k < S.risers; k++) {
    const y = mz.y - k * rise, z = S.z0 + k * run;                                                  // riser k drops from y at z
    K.quad('concrete', [S.x0, y - rise, z], [S.x1 - S.x0, 0, 0], [0, rise, 0], { dens: 24, uv: [S.x0, y] });
    if (k < S.risers - 1) { top('platform', S.x0, S.x1, z, z + run, y - rise); top('yellow', S.x0 + 0.05, S.x1 - 0.05, z + run - 0.045, z + run + 0.002, y - rise + 0.003, 14); K.quad('yellow', [S.x0 + 0.05, y - rise - 0.03, z + run + 0.003], [S.x1 - S.x0 - 0.1, 0, 0], [0, 0.033, 0]); }
  }
  const zE = S.z0 + (S.risers - 1) * run, fall: V3 = [0, -(S.risers - 1) * rise, (S.risers - 1) * run];
  for (const x of [S.x0 - 0.04, S.x1]) {
    const o: V3 = [x, mz.y - 0.42, S.z0], h: V3 = [0, 0.5, 0];
    K.quad('steel', o, fall, h); K.quad('steel', add([x + 0.04, mz.y - 0.42, S.z0], fall), mul(fall, -1), h); K.quad('steel', [x, mz.y + 0.08, S.z0], fall, [0.04, 0, 0]);
  }
  K.quad('concrete', [S.x0, mz.y - 0.42, S.z0], [S.x1 - S.x0, 0, 0], add(fall, [0, 0, 0]));
  for (const x of [S.x0 + 0.03, S.x1 - 0.06]) {
    const a: V3 = [x, mz.y + 0.92, S.z0], b = add(a, fall); K.bar('stainless', a, b, 0.024, 8); K.bar('stainless', [x, mz.y + 0.92, S.z0 - 0.3], a, 0.024, 8); K.bar('stainless', b, add(b, [0, 0, 0.3]), 0.024, 8); K.bar('stainless', add(b, [0, 0, 0.3]), [b[0], yP, b[2] + 0.3], 0.02, 6);
    if (x < 8) { const n = Math.round((zE - S.z0) / 0.14); for (let k = 0; k <= n; k++) { const t = k / n, z = S.z0 + (zE - S.z0) * t, y = mz.y + fall[1] * t; K.bar('stainless', [x, y + 0.06, z], [x, y + 0.92, z], k % 10 ? 0.008 : 0.02, 4); } }
  }
  // the parapet's return beside the stair's head, so the drop is guarded
  K.box('sign', [S.x0 + 0.1, mz.y + 1.72, S.z0 - 0.06], [S.x1 - 0.1, mz.y + 1.98, S.z0], 'Y', { rect: SHEET.hang2, rectOn: 'zZ' });

  // ---- the elevator: a steel-framed glass shaft from the platform to the ceiling, stainless doors at both levels, the car waiting at the platform ----
  const post = (x: number, z: number): void => K.box('steel', [x - 0.06, yP, z - 0.06], [x + 0.06, yC, z + 0.06], 'yY');
  post(X.x0, X.z0); post(X.x0, X.z1 - 0.06); post(X.x1, X.z0); post(X.x1, X.z1 - 0.06);
  for (const y of [yP + 0.02, 3.42, mz.under - 0.02, 6.3, yC - 0.14]) { K.box('steel', [X.x0 + 0.06, y, X.z0 - 0.05], [X.x1 - 0.06, y + 0.12, X.z0 + 0.05], 'xX'); if (y > yP + 0.1) K.box('steel', [X.x0 - 0.05, y, X.z0 + 0.06], [X.x0 + 0.05, y + 0.12, X.z1 - 0.12], 'zZ'); }
  const pane = (y0: number, y1: number, doorSide: boolean): void => { K.quad('glass', [X.x1 - 0.06, y0, X.z0], [X.x0 - X.x1 + 0.12, 0, 0], [0, y1 - y0, 0]); if (!doorSide) K.quad('glass', [X.x0, y0, X.z0 + 0.06], [0, 0, X.z1 - X.z0 - 0.18], [0, y1 - y0, 0]); };
  pane(yP + 0.14, 3.42, true); pane(3.54, mz.under - 0.02, false); pane(mz.under + 0.1, 6.3, false); pane(6.42, yC - 0.14, false);
  const dz0 = X.z0 + 0.42, dz1 = X.z1 - 0.48, dm = (dz0 + dz1) / 2, dy = yP + 2.12;
  // the platform door, facing the track: frame, two leaves with a window each, a sill, the floor sign and the call button
  K.box('stainless', [X.x0 - 0.05, yP, X.z0 + 0.06], [X.x0 + 0.04, 3.42, dz0], 'yYz'); K.box('stainless', [X.x0 - 0.05, yP, dz1], [X.x0 + 0.04, 3.42, X.z1 - 0.12], 'yYZ'); K.box('stainless', [X.x0 - 0.05, dy, dz0], [X.x0 + 0.04, 3.42, dz1], 'YzZ');
  const leaf = (a: number, b: number): void => {
    const x = X.x0 + 0.01, w = b - a, i = w * 0.28;
    faceIn('stainless', x, a, b, yP + 0.01, yP + 0.95); faceIn('stainless', x, a, a + i, yP + 0.95, dy - 0.2); faceIn('stainless', x, b - i, b, yP + 0.95, dy - 0.2); faceIn('stainless', x, a, b, dy - 0.2, dy); K.quad('glass', [x + 0.01, yP + 0.95, a + i], [0, 0, w - 2 * i], [0, dy - yP - 1.15, 0]);
  };
  leaf(dz0, dm - 0.004); leaf(dm + 0.004, dz1); K.box('rubber', [X.x0, yP + 0.01, dm - 0.006], [X.x0 + 0.012, dy, dm + 0.006], 'XyY'); K.box('stainless', [X.x0 - 0.12, yP, dz0], [X.x0 + 0.05, yP + 0.012, dz1], 'y');
  K.quad('sign', [X.x0 - 0.056, dy + 0.12, X.z0 + 0.35], [0, 0, X.z1 - X.z0 - 0.75], [0, 0.5, 0], { rect: SHEET.lift }); K.quad('screen', [X.x0 - 0.055, dy + 0.02, dm - 0.13], [0, 0, 0.26], [0, 0.08, 0], { rect: SCREENS.floor });
  K.box('stainless', [X.x0 - 0.075, yP + 0.9, dz1 + 0.1], [X.x0 - 0.05, yP + 1.2, dz1 + 0.24], 'X'); K.quad('screen', [X.x0 - 0.078, yP + 1.02, dz1 + 0.14], [0, 0, 0.06], [0, 0.06, 0], { rect: SCREENS.floor });
  // the mezzanine door, facing the concourse
  const mx = (X.x0 + X.x1) / 2, zF = X.z1; K.box('stainless', [X.x0, mz.y, zF - 0.1], [mx - 0.55, 7.3, zF], 'yYz'); K.box('stainless', [mx + 0.55, mz.y, zF - 0.1], [W, 7.3, zF], 'yYz'); K.box('stainless', [mx - 0.55, mz.y + 2.05, zF - 0.1], [mx + 0.55, 7.3, zF], 'Yz');
  for (const s of [-1, 1]) K.quad('stainless', [s < 0 ? mx - 0.55 : mx + 0.004, mz.y, zF - 0.06], [0.546, 0, 0], [0, 2.05, 0]);
  // the car: floor, back wall and rail, ceiling with its own light, control panel
  const c0: V3 = [X.x0 + 0.1, yP + 0.01, X.z0 + 0.12], c1: V3 = [X.x1 - 0.06, yP + 2.3, X.z1 - 0.16];
  top('rubber', c0[0], c1[0], c0[2], c1[2], c0[1]); under('stainless', c0[0], c1[0], c0[2], c1[2], c1[1]); top('steel', c0[0], c1[0], c0[2], c1[2], c1[1] + 0.05); faceIn('stainless', c1[0], c0[2], c1[2], c0[1], c1[1]); K.quad('stainless', [c1[0], c0[1], c1[2]], [c0[0] - c1[0], 0, 0], [0, 2.29, 0]);
  K.box('lampFar', [mx - 0.45, c1[1] - 0.03, (c0[2] + c1[2]) / 2 - 0.45], [mx + 0.45, c1[1] - 0.005, (c0[2] + c1[2]) / 2 + 0.45], 'Y'); K.bar('stainless', [c1[0] - 0.07, yP + 0.92, c0[2] + 0.1], [c1[0] - 0.07, yP + 0.92, c1[2] - 0.1], 0.02, 8);
  for (const z of [X.z0 + 0.7, X.z1 - 0.8]) K.bar('steel', [X.x1 - 0.1, c1[1] + 0.05, z], [X.x1 - 0.1, yC, z], 0.03, 6);
  K.bar('rubber', [mx, c1[1] + 0.05, (c0[2] + c1[2]) / 2], [mx, yC, (c0[2] + c1[2]) / 2], 0.02, 6);

  // ---- the way out: a tiled passage through the wall and a flight up towards the street ----
  for (const s of [-1, 1]) for (const [k, d] of [0.27, 0.18, 0.09].entries()) { const z0 = ex.half + k * 0.1; K.box(k === 1 ? 'bronze' : 'tile', [W - d, mz.y, Math.min(s * z0, s * (z0 + 0.1))], [W, yC, Math.max(s * z0, s * (z0 + 0.1))], 'XyY'); }
  const top0 = mz.y + 2.24, eh = ex.half, x9 = ex.x0 + ex.risers * ex.tread, y9 = mz.y + ex.risers * 0.168, xe = x9 + 0.9;
  top('platform', W, ex.x0, -eh, eh, mz.y); K.quad('concrete', [W, top0, -eh], [ex.x0 - W, 0, 0], [0, 0, 2 * eh]); K.quad('concrete', [W, top0, -eh], [0, 0, 2 * eh], [0, yC - top0, 0]);
  for (let k = 0; k < ex.risers; k++) {
    const x = ex.x0 + k * ex.tread, y = mz.y + k * 0.168; K.quad('concrete', [x, y, -eh], [0, 0, 2 * eh], [0, 0.168, 0], { dens: 22 });
    top('platform', x, x + ex.tread, -eh, eh, y + 0.168); top('yellow', x - 0.002, x + 0.045, -eh + 0.05, eh - 0.05, y + 0.171, 14); K.quad('yellow', [x - 0.003, y + 0.138, -eh + 0.05], [0, 0, 2 * eh - 0.1], [0, 0.033, 0]);
  }
  top('platform', x9, xe, -eh, eh, y9); K.quad('concrete', [ex.x0, top0, -eh], [x9 - ex.x0, y9 - mz.y, 0], [0, 0, 2 * eh]); K.quad('concrete', [x9, y9 + 2.24, -eh], [xe - x9, 0, 0], [0, 0, 2 * eh]); K.quad('tile', [xe, y9, -eh], [0, 0, 2 * eh], [0, 2.24, 0], { uv: [0, 0] });
  for (const s of [-1, 1]) {
    const wall = (xa: number, xb: number, ya: number, yb: number): void => { const o: V3 = s > 0 ? [xb, yb, eh] : [xa, ya, -eh], u: V3 = s > 0 ? [xa - xb, ya - yb, 0] : [xb - xa, yb - ya, 0]; K.quad('tile', o, u, [0, 2.24, 0], { uv: [xa, ya] }); };
    wall(W, ex.x0, mz.y, mz.y); wall(ex.x0, x9, mz.y, y9); wall(x9, xe, y9, y9);
    const a: V3 = [ex.x0 - 0.3, mz.y + 0.9, s * (eh - 0.09)], b: V3 = [ex.x0, mz.y + 0.9, s * (eh - 0.09)], c: V3 = [x9, y9 + 0.9, s * (eh - 0.09)]; K.bar('stainless', a, b, 0.022, 8); K.bar('stainless', b, c, 0.022, 8);
    for (let k = 0; k <= 4; k++) { const t = k / 4; K.bar('stainless', [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t, s * (eh - 0.09)], [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t - 0.05, s * eh], 0.01, 4); }
  }
  K.box('lampFar', [W + 0.15, top0 - 0.05, -0.6], [W + 0.4, top0 - 0.005, 0.6], 'Y'); K.box('lampFar', [x9 + 0.2, y9 + 2.19, -0.6], [x9 + 0.45, y9 + 2.235, 0.6], 'Y');
  K.box('sign', [W - 0.09, top0 - 0.02, -1.6], [W - 0.02, top0 + 0.26, 1.6], '', { rect: SHEET.exit, rectOn: 'x' });

  // ---- furniture: hung direction signs, benches, bins ----
  for (const z of [-38, -20, 20, 38]) { K.box('sign', [5.3, 3.95, z - 0.06], [8.1, 4.29, z + 0.06], '', { rect: z > 0 ? SHEET.hang2 : SHEET.hang, rectOn: 'zZ' }); for (const x of [5.6, 7.8]) K.bar('stainless', [x, 4.29, z], [x, yC, z], 0.012, 4); }
  for (const z of [-27, -12.6, 18, 25, 36]) {
    const x0 = W - 0.75; for (let k = 0; k < 4; k++) K.box('wood', [x0 + k * 0.12, yP + 0.43, z - 1.1], [x0 + k * 0.12 + 0.1, yP + 0.47, z + 1.1]);
    for (let k = 0; k < 2; k++) K.box('wood', [W - 0.26, yP + 0.58 + k * 0.17, z - 1.1], [W - 0.22, yP + 0.71 + k * 0.17, z + 1.1]);
    for (const s of [-0.9, 0, 0.9]) { K.box('steel', [x0 + 0.02, yP, z + s - 0.03], [x0 + 0.06, yP + 0.43, z + s + 0.03], 'yY'); K.box('steel', [W - 0.22, yP, z + s - 0.03], [W - 0.18, yP + 0.88, z + s + 0.03], 'y'); K.box('steel', [x0, yP + 0.39, z + s - 0.03], [W - 0.22, yP + 0.43, z + s + 0.03], 'Y'); }
  }
  for (const z of [-24.2, 15.2, 38.6]) { const x = W - 0.4, r = 0.24; for (let k = 0; k < 12; k++) { const f = (q: number): V3 => [Math.cos(q * Math.PI / 6), 0, Math.sin(q * Math.PI / 6)], a = f(k + 1), b = f(k), p: V3 = [x + a[0] * r, yP + 0.03, z + a[2] * r]; K.quad('steel', p, [(b[0] - a[0]) * r, 0, (b[2] - a[2]) * r], mul(up, 0.85), { n0: a, n1: b }); K.quad('rubber', [x, yP + 0.84, z], mul(a, r), mul(b, r), { v2: sub(mul(b, r), mul(a, r)), dens: 8 }); } }

  const rows = K.pack();
  let h = 2166136261; for (const m of Object.keys(K.mats).sort() as SubwayMat[]) for (const a of [K.mats[m].pos, K.mats[m].luv]) for (const v of a) { h ^= Math.round(v * 20000) | 0; h = Math.imul(h, 16777619); }
  return { mats: K.mats, rows, hash: (h >>> 0).toString(16) };
}

/** the left half: x mirrored, the faces turned round again, signs still reading the right way (their texture runs the other way) */
export function mirrored(m: SubwayMat, a: KitMesh): KitMesh {
  const pos = a.pos.slice(), nor = a.nor.slice(), uv = a.uv.slice(), idx = a.idx.slice();
  for (let i = 0; i < pos.length; i += 3) { pos[i] = -pos[i]; nor[i] = -nor[i]; }
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  if (m === 'sign' || m === 'art' || m === 'screen') for (let v = 0; v < uv.length / 2;) {
    // each face's own rectangle, end for end (4 corners, or more where a 5 m plane cuts it: the run up to the next face shares the same v set)
    let e = v; const seen = new Set(a.idx.filter((k) => k >= v && k < v + 12)); void seen; e = v + faceSize(a, v);
    let lo = Infinity, hi = -Infinity; for (let k = v; k < e; k++) { lo = Math.min(lo, uv[k * 2]); hi = Math.max(hi, uv[k * 2]); }
    for (let k = v; k < e; k++) uv[k * 2] = lo + hi - uv[k * 2]; v = e;
  }
  return { pos, nor, uv, luv: a.luv, idx };
}
/** how many vertices the face starting at vertex v has: its triangles are written together and share no vertex with the next face */
function faceSize(a: KitMesh, v: number): number {
  const st = (faceStarts.get(a) ?? (() => { const s: number[] = []; let hi = -1; for (let i = 0; i < a.idx.length; i += 6) { if (a.idx[i] > hi) s.push(a.idx[i]); hi = Math.max(hi, a.idx[i + 4]); } s.push(a.pos.length / 3); faceStarts.set(a, s); return s; })());
  return st[st.findIndex((q) => q > v)] - v;
}
const faceStarts = new WeakMap<KitMesh, number[]>();
