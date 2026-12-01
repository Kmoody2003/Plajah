// Shared kitbash pieces for the part families: oriented boxes, glyph inlays, common params and palette lookups.
import { add, cross, norm, scale } from '../math';
import { PALETTES, type Palette } from '../materials';
import { loft, piece, type Shell } from '../mesh';
import type { GenContext, ParamDef, ParamValues, Piece, V3 } from '../types';

export const PALETTE_PARAM: ParamDef = { key: 'palette', label: 'Palette', kind: 'choice', options: Object.keys(PALETTES), def: 'plain' };
export const runesParam = (def = 4, max = 12): ParamDef => ({ key: 'runes', label: 'Rune inlays', kind: 'number', min: 0, max, step: 1, def });

export const pal = (p: ParamValues): Palette => PALETTES[String(p.palette)] ?? PALETTES.plain;
export const glow = (p: ParamValues) => `glow_${pal(p).id}`;
export const gem = (p: ParamValues) => `gem_${pal(p).id}`;
export const num = (p: ParamValues, k: string) => Number(p[k]);
export const str = (p: ParamValues, k: string) => String(p[k]);

/** A box with its own axes: u (half hu), v (half hv), n (half hn) about `c`. 12 triangles. */
export function orientedBox(c: V3, u: V3, v: V3, hu: number, hv: number, hn: number): Shell {
  const U = norm(u), V = norm(v), N = norm(cross(U, V));
  const ring = (s: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add(add(c, scale(U, a * hu)), scale(V, b * hv)), scale(N, s * hn)));
  return loft([ring(-1), ring(1)]);
}

/** Glyph strokes on a 3 × 3 grid: each rune is 2–3 strokes between grid points, chosen by the seed. */
const STROKES: [number, number, number, number][] = [
  [0, 0, 0, 2], [1, 0, 1, 2], [2, 0, 2, 2], [0, 0, 2, 0], [0, 1, 2, 1], [0, 2, 2, 2],
  [0, 0, 2, 2], [2, 0, 0, 2], [0, 0, 1, 2], [2, 0, 1, 2], [1, 0, 0, 2], [1, 0, 2, 2], [0, 1, 1, 2], [2, 1, 1, 0],
];

/**
 * A row of glowing glyph inlays sitting on a surface: starts at `origin`, runs along `along`, the surface normal
 * is `normal`. Placeholders for real glyph art: the shapes are seeded, not lore.
 */
export function runeRow(ctx: GenContext, o: { origin: V3; along: V3; normal: V3; count: number; cell: number; mat: string; name?: string; mirror?: boolean }): Piece[] {
  const out: Piece[] = [];
  const A = norm(o.along), Nn = norm(o.normal), S = norm(cross(Nn, A));
  const w = o.cell * 0.11, t = Math.max(0.0006, o.cell * 0.04);
  for (let r = 0; r < o.count; r++) {
    const n = 2 + Math.floor(ctx.rand() * 2);
    const picks = new Set<number>();
    while (picks.size < n) picks.add(Math.floor(ctx.rand() * STROKES.length));
    const base = add(o.origin, scale(A, r * o.cell * 1.25));
    for (const k of picks) {
      const [x0, y0, x1, y1] = STROKES[k];
      const grid = (x: number, y: number) => add(add(base, scale(A, (y / 2) * o.cell * 0.9)), scale(S, ((x - 1) / 2) * o.cell * 0.7));
      const a = grid(x0, y0), b = grid(x1, y1);
      const mid = scale(add(a, b), 0.5), dir: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const L = Math.hypot(...dir) / 2 + w * 0.5;
      const sides = o.mirror ? [1, -1] : [1];
      for (const sgn of sides) {
        const c = sgn === 1 ? mid : [mid[0] * -1, mid[1], mid[2]] as V3; // mirror across x = 0 for the far face
        const nn = sgn === 1 ? Nn : [-Nn[0], Nn[1], Nn[2]] as V3;
        const dd = sgn === 1 ? dir : [-dir[0], dir[1], dir[2]] as V3;
        out.push(piece(o.name ?? 'rune', o.mat, orientedBox(add(c, scale(nn, t * 0.5)), dd, cross(nn, dd), L, w * 0.5, t), { minor: true, asym: true }));
      }
    }
  }
  return out;
}
