// playkit/world/compiler/bakedMesh.ts
//
// Finished meshes in a compiled level. Positions, texture coordinates and triangles are kept; normals and bounds are worked out again in the level worker (they are most of a
// mesh's bytes and cost the game thread more than anything else about it), with the same sums three.js makes, so the mesh is the one the game would have built. No three.js.
import type { Block } from './blockCodec';

export interface MeshBounds { box: [number, number, number, number, number, number]; centre: [number, number, number]; radius: number }
/** what a graphics mesh is made of, ready to be wrapped */
export interface MadeMesh extends MeshBounds { /** the game's own number for what this is (a material, say) */ kind: number; position: Float32Array; normal: Float32Array; uv?: Float32Array; index: Uint32Array }
export interface RawMesh { kind: number; pos: ArrayLike<number>; uv?: ArrayLike<number>; idx: ArrayLike<number> }

/** three's BufferGeometry.computeVertexNormals, on plain arrays */
export function normalsOf(p: Float32Array, idx: ArrayLike<number>): Float32Array {
  const n = new Float32Array(p.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2], vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z; n[b] += x; n[b + 1] += y; n[b + 2] += z; n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  for (let i = 0; i < n.length; i += 3) { const k = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1); n[i] *= k; n[i + 1] *= k; n[i + 2] *= k; }
  return n;
}
export function boundsOf(p: Float32Array): MeshBounds {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let d = 0; d < 3; d++) { const v = p[i + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; }
  const c = [0, 1, 2].map((d) => (lo[d] + hi[d]) * 0.5) as [number, number, number]; let r = 0;
  for (let i = 0; i < p.length; i += 3) r = Math.max(r, (p[i] - c[0]) ** 2 + (p[i + 1] - c[1]) ** 2 + (p[i + 2] - c[2]) ** 2);
  return { box: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], centre: c, radius: Math.sqrt(r) };
}

/** columns of the three tables a layer of meshes needs; coordinates are kept to the millimetre */
export const MESH_TABLES = { meshes: ['kind', 'verts', 'tris', 'uv'], verts: ['x', 'y', 'z', 'u', 'v'], tris: ['a', 'b', 'c'] };
const mm = (v: number): number => (Math.round(v * 1000) || 0) / 1000;
/** meshes to rows of those tables, one block's worth */
export function meshRows(list: readonly RawMesh[]): Record<keyof typeof MESH_TABLES, number[][]> {
  const out = { meshes: [] as number[][], verts: [] as number[][], tris: [] as number[][] };
  for (const m of list) {
    const n = m.pos.length / 3; out.meshes.push([m.kind, n, m.idx.length / 3, m.uv ? 1 : 0]);
    for (let i = 0; i < n; i++) out.verts.push([mm(m.pos[i * 3]), mm(m.pos[i * 3 + 1]), mm(m.pos[i * 3 + 2]), m.uv ? mm(m.uv[i * 2]) : 0, m.uv ? mm(m.uv[i * 2 + 1]) : 0]);
    for (let i = 0; i < m.idx.length; i += 3) out.tris.push([m.idx[i], m.idx[i + 1], m.idx[i + 2]]);
  }
  return out;
}
/** the level worker's side: a block of those tables to meshes */
export function makeMeshes(b: Block): { made: MadeMesh[]; hand: ArrayBuffer[] } {
  const made: MadeMesh[] = [], hand: ArrayBuffer[] = [], M = b.meshes.columns, V = b.verts.columns, T = b.tris.columns; let v = 0, t = 0;
  for (let i = 0; i < b.meshes.count; i++) {
    const n = M.verts[i], k = M.tris[i], position = new Float32Array(n * 3), uv = M.uv[i] ? new Float32Array(n * 2) : undefined, index = new Uint32Array(k * 3);
    for (let j = 0; j < n; j++, v++) { position[j * 3] = V.x[v]; position[j * 3 + 1] = V.y[v]; position[j * 3 + 2] = V.z[v]; if (uv) { uv[j * 2] = V.u[v]; uv[j * 2 + 1] = V.v[v]; } }
    for (let j = 0; j < k; j++, t++) { index[j * 3] = T.a[t]; index[j * 3 + 1] = T.b[t]; index[j * 3 + 2] = T.c[t]; }
    const normal = normalsOf(position, index); made.push({ kind: M.kind[i], position, normal, uv, index, ...boundsOf(position) });
    hand.push(position.buffer as ArrayBuffer, normal.buffer as ArrayBuffer, index.buffer as ArrayBuffer); if (uv) hand.push(uv.buffer as ArrayBuffer);
  }
  return { made, hand };
}
