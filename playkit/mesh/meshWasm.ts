// Host for rust/plajah-mesh (plajah_mesh.wasm, committed: CI has no Rust; rebuild with `npm run mesh:build`).
// Shared geometry kernels for every Plajah game, first-party or user-made: the module starts loading when this file is
// imported, and each kernel falls back to its TypeScript twin until it is ready, or if it fails, so callers stay
// synchronous and nothing changes what a game looks like (the kernels are bit-identical to the TypeScript).

const ABI_VERSION = 1;

interface MeshExports {
  memory: WebAssembly.Memory;
  pm_abi_version(): number;
  pm_alloc(bytes: number): number;
  pm_free(ptr: number, bytes: number): void;
  pm_smooth_fields(cur: number, start: number, nbs: number, nbLen: number, m: number, w: number, iters: number): number;
}

let mesh: MeshExports | null = null;
let failed = false;

function adopt(instance: WebAssembly.Instance): void {
  const e = instance.exports as unknown as MeshExports;
  if (e.pm_abi_version() !== ABI_VERSION) { failed = true; console.warn('[plajah-mesh] ABI mismatch, using TypeScript kernels'); return; }
  mesh = e;
}

/** load from bytes (Node tests, workers that already have them) */
export function initMeshWasmSync(bytes: BufferSource): boolean {
  try { adopt(new WebAssembly.Instance(new WebAssembly.Module(bytes), {})); } catch (e) { failed = true; console.warn('[plajah-mesh]', e); }
  return mesh !== null;
}

/** resolves true once the Rust kernels are live (false: the TypeScript ones stay in use) */
export const meshWasmReady: Promise<boolean> = (async () => {
  if (typeof fetch !== 'function' || typeof location === 'undefined' || /^(file|node):/.test(import.meta.url)) return false;
  try {
    const url = new URL('./plajah_mesh.wasm', import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`plajah_mesh.wasm ${res.status}`);
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    if (!mesh) adopt(instance);
  } catch (e) { failed = true; console.warn('[plajah-mesh] using TypeScript kernels:', e); }
  return mesh !== null;
})();

export function meshWasmLive(): boolean { return mesh !== null && !failed; }

/** Taubin-smooth interleaved fields in place (see garments.ts smoothFields): `cur` m * w values, `start` m + 1
 *  offsets into `nbs`, `nbs` neighbour offsets into `cur`. False when the Rust kernel isn't available: run the TS one. */
export function smoothFieldsWasm(cur: Float32Array, start: Int32Array, nbs: Int32Array, w: number, iters: number): boolean {
  const e = mesh;
  if (!e) return false;
  const m = start.length - 1;
  const bc = cur.byteLength, bs = start.byteLength, bn = Math.max(4, nbs.byteLength);
  const pc = e.pm_alloc(bc), ps = e.pm_alloc(bs), pn = e.pm_alloc(bn);
  try {
    new Float32Array(e.memory.buffer, pc, cur.length).set(cur);          // views made after every alloc: memory may grow
    new Int32Array(e.memory.buffer, ps, start.length).set(start);
    new Int32Array(e.memory.buffer, pn, nbs.length).set(nbs);
    if (e.pm_smooth_fields(pc, ps, pn, nbs.length, m, w, iters) !== 0) return false;
    cur.set(new Float32Array(e.memory.buffer, pc, cur.length));
    return true;
  } finally {
    e.pm_free(pc, bc); e.pm_free(ps, bs); e.pm_free(pn, bn);
  }
}
