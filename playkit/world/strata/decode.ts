// playkit/world/strata/decode.ts
//
// Turns a Strata tower's bytes into draw-ready arrays, one batch per material: every leaf cluster of a material is merged, so a tower
// costs one draw (plus one shadow draw) per material instead of one per cluster. Pure (no three.js, no DOM): it runs in a worker
// (decodeWorker.ts) so a tower arriving mid-lap never stalls a frame, and on the main thread as the fallback.
//
// The bytes are checked as they are read (finite floats, indices inside their cluster), so a corrupt or truncated pack throws here
// and the caller keeps the original tower.

import type { StrataManifest } from './types';

export interface DecodedBatch {
  /** material name (manifest.materials[id].name) */
  key: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** leaf clusters merged into this batch */
  clusters: number;
}
export interface DecodedTower { batches: DecodedBatch[]; triangles: number; vertices: number }

/** every ArrayBuffer a decoded tower owns, for a zero-copy postMessage */
export function decodedTransferables(t: DecodedTower): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  for (const b of t.batches) out.push(b.positions.buffer as ArrayBuffer, b.normals.buffer as ArrayBuffer,
    b.uvs.buffer as ArrayBuffer, b.indices.buffer as ArrayBuffer);
  return out;
}

/** decode the leaves of one tower, raised by `ground` metres, merged per material in manifest order */
export function decodeTower(manifest: StrataManifest, binary: Uint8Array, ground: number): DecodedTower {
  if (binary.length !== manifest.totalBytes) throw Error('Incorrect tower length');
  const stride = manifest.vertexStrideBytes;
  if (stride < 32) throw Error('Unsupported vertex stride');
  const wide = manifest.indexFormat === 'uint32';
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  const byMat = new Map<number, { v: number; i: number; ids: number[] }>();
  for (const c of manifest.clusters) {
    if (c.childCount) continue;
    if (c.byteOffset < 0 || c.byteOffset + c.byteLength > binary.byteLength) throw RangeError('Cluster byte range');
    if (c.vertexCount * stride > c.byteLength || c.indexByteOffset + c.indexCount * (wide ? 4 : 2) > c.byteLength)
      throw RangeError('Cluster layout');
    let m = byMat.get(c.materialId);
    if (!m) byMat.set(c.materialId, m = { v: 0, i: 0, ids: [] });
    m.v += c.vertexCount; m.i += c.indexCount; m.ids.push(c.id);
  }
  const batches: DecodedBatch[] = [];
  let triangles = 0, vertices = 0;
  for (const [matId, m] of [...byMat].sort((a, b) => a[0] - b[0])) {
    const mat = manifest.materials[matId];
    if (!mat) throw RangeError('Missing material ' + matId);
    const positions = new Float32Array(m.v * 3), normals = new Float32Array(m.v * 3), uvs = new Float32Array(m.v * 2);
    const indices = m.v > 65535 ? new Uint32Array(m.i) : new Uint16Array(m.i);
    let vb = 0, ib = 0;
    for (const id of m.ids) {
      const c = manifest.clusters[id];
      let r = c.byteOffset;
      let bad = 0;
      for (let v = 0; v < c.vertexCount; v++, r += stride) {
        const o3 = (vb + v) * 3, o2 = (vb + v) * 2;
        const px = view.getFloat32(r, true), py = view.getFloat32(r + 4, true) + ground, pz = view.getFloat32(r + 8, true);
        const nx = view.getFloat32(r + 12, true), ny = view.getFloat32(r + 16, true), nz = view.getFloat32(r + 20, true);
        const u = view.getFloat32(r + 24, true), w = view.getFloat32(r + 28, true);
        // x - x is NaN for NaN and +-Infinity, 0 otherwise: one test per vertex instead of eight
        bad += px - px + py - py + pz - pz + nx - nx + ny - ny + nz - nz + u - u + w - w;
        positions[o3] = px; positions[o3 + 1] = py; positions[o3 + 2] = pz;
        normals[o3] = nx; normals[o3 + 1] = ny; normals[o3 + 2] = nz;
        uvs[o2] = u; uvs[o2 + 1] = w;
      }
      if (bad !== 0) throw Error('Invalid tower cluster');
      let ir = c.byteOffset + c.indexByteOffset;
      for (let i = 0; i < c.indexCount; i++) {
        const k = wide ? view.getUint32(ir, true) : view.getUint16(ir, true);
        ir += wide ? 4 : 2;
        if (k >= c.vertexCount) throw Error('Invalid tower cluster');
        indices[ib + i] = vb + k;
      }
      vb += c.vertexCount; ib += c.indexCount;
    }
    triangles += m.i / 3; vertices += m.v;
    batches.push({ key: mat.name, positions, normals, uvs, indices, clusters: m.ids.length });
  }
  if (!batches.length) throw Error('Empty tower');
  return { batches, triangles, vertices };
}
