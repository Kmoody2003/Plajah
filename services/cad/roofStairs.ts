// Roofs and stairs in three dimensions, worked out from the plan: a roof from the outer walls of the top floor,
// a stair from the straight-run symbol on the plan and the height to the next floor.
import { MM_PER_UNIT, type CadModel, type Vec3 } from './model';
import { levelsOf, levelView, storeyHeight, type CadRoof } from './levels';
import { footprints, polyArea } from './rooms';
import { parseLibraryBlock } from './schedules';
import { pitchedRoof } from './skeleton';

type P = [number, number];
/** Flat faces, each a list of corners seen from outside, counter-clockwise. */
export type Solid = Vec3[][];

/** The four corners in order if this outline is a rectangle at any angle. */
export function rectangleOf(o: P[]): P[] | null {
  if (o.length !== 4) return null;
  for (let i = 0; i < 4; i++) { const a = o[i], b = o[(i + 1) % 4], c = o[(i + 2) % 4], u: P = [b[0] - a[0], b[1] - a[1]], v: P = [c[0] - b[0], c[1] - b[1]]; if (Math.abs(u[0] * v[0] + u[1] * v[1]) > 1e-3 * Math.hypot(...u) * Math.hypot(...v)) return null; }
  return o;
}
const grow = (o: P[], d: number): P[] => o.map((p, i) => { const a = o[(i - 1 + o.length) % o.length], b = o[(i + 1) % o.length], n = (x: P, y: P): P => { const l = Math.hypot(y[0] - x[0], y[1] - x[1]) || 1; return [(y[1] - x[1]) / l, -(y[0] - x[0]) / l]; }, m = n(a, p), k = n(p, b), den = 1 + m[0] * k[0] + m[1] * k[1]; return [p[0] + d * (m[0] + k[0]) / den, p[1] + d * (m[1] + k[1]) / den]; });

/** One roof over one outline. Rectangles are done by hand; any other outline is worked out by shrinking it. */
export function roofSolid(outline: P[], roof: CadRoof, z: number, thick: number): { solid: Solid; made: CadRoof['kind']; area: number } {
  const ccw = polyArea(outline) > 0 ? outline : [...outline].reverse(), o = grow(ccw, roof.overhang), r = roof.kind === 'flat' ? null : rectangleOf(o), at = (p: P, h: number): Vec3 => [p[0], p[1], h];
  if (!r && roof.kind !== 'flat') { const s = pitchedRoof(o, roof.pitch, z, roof.kind); if (s) return { solid: [...s.faces, [...o].reverse().map(p => at(p, z))], made: roof.kind === 'gable' && s.gables.length ? 'gable' : 'hip', area: s.area }; }
  if (!r) { const solid: Solid = [o.map(p => at(p, z + thick)), [...o].reverse().map(p => at(p, z))]; o.forEach((p, i) => { const q = o[(i + 1) % o.length]; solid.push([at(p, z), at(q, z), at(q, z + thick), at(p, z + thick)]); }); return { solid, made: 'flat', area: polyArea(o) }; }
  // a to b is the long side, so the ridge runs along it.
  const [a, b, c, d] = Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]) >= Math.hypot(r[2][0] - r[1][0], r[2][1] - r[1][1]) ? r : [r[1], r[2], r[3], r[0]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), W = Math.hypot(c[0] - b[0], c[1] - b[1]), u: P = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], in_ = roof.kind === 'hip' ? Math.min(W / 2, L / 2) : 0, top = z + W / 2 * roof.pitch;
  const mid1: P = [(a[0] + d[0]) / 2 + u[0] * in_, (a[1] + d[1]) / 2 + u[1] * in_], mid2: P = [(b[0] + c[0]) / 2 - u[0] * in_, (b[1] + c[1]) / 2 - u[1] * in_], R1 = at(mid1, top), R2 = at(mid2, top), [A, B, C, D] = [a, b, c, d].map(p => at(p, z));
  const point = L / 2 - in_ < 1e-9, long1: Vec3[] = point ? [A, B, R1] : [A, B, R2, R1], long2: Vec3[] = point ? [C, D, R1] : [C, D, R1, R2];
  const slope = Math.sqrt(1 + roof.pitch ** 2); // every sloping face has the same pitch, so sloping area is plan area times this
  return { solid: [long1, [B, C, R2], long2, [D, A, R1], [D, C, B, A]], made: roof.kind, area: L * W * slope };
}

/** A triangle mesh with flat shading. Faces must be convex, except flat caps, which `cut` splits. */
export function solidMesh(s: Solid, cut: (p: P[]) => Array<[number, number, number]>) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const f of s) {
    let nx = 0, ny = 0, nz = 0; f.forEach((p, i) => { const q = f[(i + 1) % f.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]); });
    const l = Math.hypot(nx, ny, nz) || 1, base = pos.length / 3; for (const p of f) { pos.push(...p); nor.push(nx / l, ny / l, nz / l); }
    if (f.length > 4 && Math.abs(nz / l) > 0.999) { const flip = nz < 0, flat = f.map(p => [p[0], p[1]] as P), tris = cut(flip ? [...flat].reverse() : flat), k = (i: number) => base + (flip ? f.length - 1 - i : i); for (const [a, b, c] of tris) idx.push(...(flip ? [k(a), k(c), k(b)].reverse() : [k(a), k(b), k(c)])); }
    else for (let i = 1; i + 1 < f.length; i++) idx.push(base, base + i, base + i + 1);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), normals: new Float32Array(nor) };
}

/** The roof over the top floor, one piece for each separate group of walls. */
export function roofsOf(m: CadModel): Array<ReturnType<typeof roofSolid>> {
  if (!m.roof) return []; const top = levelsOf(m).at(-1)!, z = top.elevation + storeyHeight(m, top.id);
  return footprints(levelView(m, top.id).entities).filter(o => o.length >= 3).map(o => roofSolid(o, m.roof!, z, 250 / MM_PER_UNIT[m.units]));
}

export interface Stair { entityIndex: number; steps: Array<{ plan: P[]; z0: number; z1: number }>; treads: number; riser: number; going: number; width: number }
/** Straight stairs on one floor, climbing to the next (or one storey, on the top floor). Each step is solid down to the floor. */
export function stairsOf(m: CadModel, levelId: string): Stair[] {
  const all = levelsOf(m), i = all.findIndex(l => l.id === levelId); if (i < 0) return []; const z = all[i].elevation, rise = all[i + 1] ? all[i + 1].elevation - z : storeyHeight(m, levelId), out: Stair[] = [], k = 1 / MM_PER_UNIT[m.units];
  levelView(m, levelId).entities.forEach((e, entityIndex) => {
    if (e.type !== 'insert') return; const lib = parseLibraryBlock(e.block); if (lib?.item.id !== 'stair-straight') return;
    const n = Math.round(Number(lib.params.treads)), g = Number(lib.params.going) * k, w = Number(lib.params.width) * k, r = e.rotation * Math.PI / 180, put = (x: number, y: number): P => { const a = x * e.scale[0], b = y * e.scale[1]; return [e.at[0] + a * Math.cos(r) - b * Math.sin(r), e.at[1] + a * Math.sin(r) + b * Math.cos(r)]; }, riser = rise / (n + 1);
    out.push({ entityIndex, treads: n, riser, going: g, width: w, steps: Array.from({ length: n }, (_, s) => ({ plan: ([[0, s * g], [w, s * g], [w, (s + 1) * g], [0, (s + 1) * g]] as P[]).map(p => put(p[0], p[1])), z0: z, z1: z + riser * (s + 1) })) });
  });
  return out;
}
