// playkit/world/compiler/placeInstances.ts
//
// Turns a table of placements into what a graphics card draws: one matrix and one tone per copy, sorted by the thing copied, with the sphere that holds them all.
// Runs in the level worker, so the game thread only wraps the arrays in meshes. No three.js.
import type { Table } from './blockCodec';

/** a value worked out from where the copy stands (the usual "random" of a planted world), so it needs no column of its own: (x·a + z·b) mod m */
export interface FromPlace { a: number; b: number; m: number }
export interface PlaceSpec {
  table: string;
  /** width over height of every prototype, by the table's `kind` column */
  aspect: number[];
  /** prototypes to draw as another one (a lean device's shared card), by index */
  as?: number[];
  yScale: number;
  /** how far the foot is sunk, as a share of the height */
  sink: number;
  turn: FromPlace;
  tone: FromPlace & { low: number; span: number };
}
export interface Placed { kind: number; count: number; matrices: Float32Array; tones: Float32Array; centre: [number, number, number]; radius: number }

/** columns: x, y (the ground), z, h (height), kind */
export function placeInstances(t: Table, s: PlaceSpec): Placed[] {
  const { x, y, z, h, kind } = t.columns, of = (i: number): number => s.as?.[kind[i]] ?? kind[i], n = new Map<number, number>();
  for (let i = 0; i < t.count; i++) { const k = of(i); n.set(k, (n.get(k) ?? 0) + 1); }
  const out = new Map<number, Placed & { at: number; lo: number[]; hi: number[] }>();
  for (const [k, count] of [...n].sort((a, b) => a[0] - b[0])) out.set(k, { kind: k, count, matrices: new Float32Array(count * 16), tones: new Float32Array(count * 3), centre: [0, 0, 0], radius: 0, at: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
  for (let i = 0; i < t.count; i++) {
    const g = out.get(of(i))!, m = g.matrices, o = g.at * 16, hh = h[i], ww = hh * s.aspect[g.kind], a = (x[i] * s.turn.a + z[i] * s.turn.b) % s.turn.m, c = Math.cos(a), n1 = Math.sin(a), py = y[i] * s.yScale - hh * s.sink;
    m[o] = c * ww; m[o + 2] = -n1 * ww; m[o + 5] = hh; m[o + 8] = n1 * ww; m[o + 10] = c * ww; m[o + 12] = x[i]; m[o + 13] = py; m[o + 14] = z[i]; m[o + 15] = 1;
    const tone = s.tone.low + (((x[i] * s.tone.a + z[i] * s.tone.b) % s.tone.m) + s.tone.m) % s.tone.m * s.tone.span; g.tones.fill(tone, g.at * 3, g.at * 3 + 3); g.at++;
    // a copy lies inside its own upright box: half its width round the foot (turned any way), its height up
    const r = ww * Math.SQRT1_2, p = [[x[i] - r, x[i] + r], [py, py + hh], [z[i] - r, z[i] + r]];
    for (let d = 0; d < 3; d++) { if (p[d][0] < g.lo[d]) g.lo[d] = p[d][0]; if (p[d][1] > g.hi[d]) g.hi[d] = p[d][1]; }
  }
  return [...out.values()].map(({ at: _at, lo, hi, ...p }) => { p.centre = [0, 1, 2].map((d) => (lo[d] + hi[d]) / 2) as [number, number, number]; p.radius = Math.hypot(...[0, 1, 2].map((d) => (hi[d] - lo[d]) / 2)); return p; });
}
