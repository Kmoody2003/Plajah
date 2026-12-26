// playkit/world/pjworld/merge.ts
//
// Placed models merged into one world-space part: what a game would otherwise do on its own thread before clustering. The build workers run it
// (buildWorker.ts). No three.js here.
import type { PJWorldPart } from './format';

/** a model that is placed many times: sent to a worker once, then named by its key */
export interface PJSourceGeo { key: string; positions: Float32Array; normals: Float32Array; uvs?: Float32Array; colors?: Float32Array; indices: Uint32Array }
/** one placement: a column-major 4x4 matrix; aux of every vertex = its world height + auxY (left out: no aux). `color` multiplies the
 *  model's vertex colours (linear, 0..1; needs PJMergeSpec.colors). `mirrored`: the matrix turns the model inside out and the game's own renderer
 *  allows for it (three does so for a mesh, not for the copies of an instanced one), so the triangles are wound the other way. */
export interface PJPlacement { key: string; matrix: ArrayLike<number>; auxY?: number; color?: ArrayLike<number>; mirrored?: boolean }
/** one object made of placed models, merged here: what a game would otherwise merge on its own thread before clustering */
export interface PJMergeSpec { object: string; level: number; material: string; castShadow: boolean; maxDist?: number; colors: boolean; placements: PJPlacement[] }

/** the placements as one part, in world space: positions by the matrix, normals by its inverse transpose (three's BufferGeometry.applyMatrix4) */
export function mergePlacements(spec: PJMergeSpec, geoOf: (key: string) => PJSourceGeo | undefined): PJWorldPart {
  let vN = 0, iN = 0;
  for (const p of spec.placements) { const g = geoOf(p.key); if (!g) throw new Error('PJWorld merge: unknown model ' + p.key); vN += g.positions.length / 3; iN += g.indices.length; }
  const positions = new Float32Array(vN * 3), normals = new Float32Array(vN * 3), uvs = new Float32Array(vN * 2), indices = new Uint32Array(iN);
  const aux = spec.placements.some((p) => p.auxY !== undefined) ? new Float32Array(vN) : undefined, colors = spec.colors ? new Float32Array(vN * 3).fill(1) : undefined;
  let v0 = 0, i0 = 0;
  for (const p of spec.placements) {
    const g = geoOf(p.key)!, m = p.matrix, n = g.positions.length / 3, P = g.positions, N = g.normals;
    const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], gg = m[8], h = m[9], k = m[10];
    // cofactors of the upper 3x3: its inverse transpose up to the determinant, whose sign is all that survives normalising
    const A = e * k - f * h, B = f * gg - d * k, C = d * h - e * gg, D = c * h - b * k, E = a * k - c * gg, F = b * gg - a * h, G = b * f - c * e, H = c * d - a * f, K = a * e - b * d;
    const sg = a * A + b * B + c * C < 0 ? -1 : 1;
    for (let i = 0, s = 0, o = v0 * 3; i < n; i++, s += 3, o += 3) {
      const x = P[s], y = P[s + 1], z = P[s + 2], wy = b * x + e * y + h * z + m[13];
      positions[o] = a * x + d * y + gg * z + m[12]; positions[o + 1] = wy; positions[o + 2] = c * x + f * y + k * z + m[14];
      const nx = N[s], ny = N[s + 1], nz = N[s + 2], X = (A * nx + D * ny + G * nz) * sg, Y = (B * nx + E * ny + H * nz) * sg, Z = (C * nx + F * ny + K * nz) * sg, l = Math.hypot(X, Y, Z) || 1;
      normals[o] = X / l; normals[o + 1] = Y / l; normals[o + 2] = Z / l;
      if (aux) aux[v0 + i] = Math.fround(wy) + (p.auxY ?? 0);
    }
    if (g.uvs) uvs.set(g.uvs, v0 * 2);
    if (colors && g.colors) colors.set(g.colors, v0 * 3);
    if (colors && p.color) for (let i = v0 * 3, e = (v0 + n) * 3; i < e; i++) colors[i] *= p.color[i % 3];
    for (let i = 0; i < g.indices.length; i++) indices[i0 + i] = g.indices[i] + v0;
    if (p.mirrored) for (let i = i0, e = i0 + g.indices.length; i + 2 < e; i += 3) { const t = indices[i + 1]; indices[i + 1] = indices[i + 2]; indices[i + 2] = t; }
    v0 += n; i0 += g.indices.length;
  }
  return { object: spec.object, level: spec.level, material: spec.material, castShadow: spec.castShadow, maxDist: spec.maxDist, positions, normals, indices, uvs, aux, colors };
}
