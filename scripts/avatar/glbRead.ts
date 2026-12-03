/** glbRead.ts — read accessors out of a .glb in Node (dense and sparse), for the avatar build scripts. */
import { readFileSync } from 'node:fs';

const COMPONENTS: Record<number, { size: number; make: (b: ArrayBuffer, o: number, n: number) => ArrayLike<number> }> = {
  5120: { size: 1, make: (b, o, n) => new Int8Array(b, o, n) }, 5121: { size: 1, make: (b, o, n) => new Uint8Array(b, o, n) },
  5122: { size: 2, make: (b, o, n) => new Int16Array(b.slice(o, o + n * 2)) }, 5123: { size: 2, make: (b, o, n) => new Uint16Array(b.slice(o, o + n * 2)) },
  5125: { size: 4, make: (b, o, n) => new Uint32Array(b.slice(o, o + n * 4)) }, 5126: { size: 4, make: (b, o, n) => new Float32Array(b.slice(o, o + n * 4)) },
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export interface Glb { json: any; accessor: (i: number) => Float32Array; width: (i: number) => number }

export function readGlb(path: string): Glb {
  const file = readFileSync(path), buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen))), bin = 20 + jsonLen + 8;
  const view = (v: number, extra = 0) => bin + (json.bufferViews[v].byteOffset ?? 0) + extra;
  const accessor = (i: number): Float32Array => {
    const a = json.accessors[i], w = WIDTH[a.type], ct = COMPONENTS[a.componentType], out = new Float32Array(a.count * w);
    if (a.bufferView !== undefined) {
      const stride = json.bufferViews[a.bufferView].byteStride ?? ct.size * w, start = view(a.bufferView, a.byteOffset ?? 0);
      for (let k = 0; k < a.count; k++) { const row = ct.make(buf, start + k * stride, w); for (let c = 0; c < w; c++) out[k * w + c] = row[c]; }
    }
    if (a.sparse) {
      const s = a.sparse, idx = COMPONENTS[s.indices.componentType].make(buf, view(s.indices.bufferView, s.indices.byteOffset ?? 0), s.count);
      const val = ct.make(buf, view(s.values.bufferView, s.values.byteOffset ?? 0), s.count * w);
      for (let k = 0; k < s.count; k++) for (let c = 0; c < w; c++) out[idx[k] * w + c] = val[k * w + c];
    }
    return out;
  };
  return { json, accessor, width: (i) => WIDTH[json.accessors[i].type] };
}
