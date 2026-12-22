// rust/plajah-mesh must give the same bits as the TypeScript it replaces (playkit/mesh/meshWasm.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initMeshWasmSync, smoothFieldsWasm } from '../playkit/mesh/meshWasm';

function tsSmooth(cur0: Float32Array, start: Int32Array, nbs: Int32Array, W: number, iters: number): Float32Array {
  let cur = cur0.slice(), nxt = new Float32Array(cur.length); const acc = new Float64Array(W); const m = start.length - 1;
  for (let it = 0; it < iters; it++) {
    const lam = it % 2 === 0 ? 0.5 : -0.53;
    for (let a = 0; a < m; a++) {
      const s0 = start[a], s1 = start[a + 1], o = a * W, k = s1 - s0; acc.fill(0);
      for (let i = s0; i < s1; i++) { const q = nbs[i]; for (let c = 0; c < W; c++) acc[c] += cur[q + c]; }
      for (let c = 0; c < W; c++) nxt[o + c] = cur[o + c] + (acc[c] / k - cur[o + c]) * lam;
    }
    const t = cur; cur = nxt; nxt = t;
  }
  return cur;
}

test('smoothFields: Rust kernel is bit-identical to TypeScript', () => {
  assert.ok(initMeshWasmSync(fs.readFileSync(new URL('../playkit/mesh/plajah_mesh.wasm', import.meta.url))));
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (const [m, K] of [[300, 1], [257, 5], [500, 13]]) {
    const W = K * 3, lists: number[][] = [];
    for (let a = 0; a < m; a++) { const n = 3 + Math.floor(rnd() * 6), l: number[] = []; for (let i = 0; i < n; i++) l.push(Math.floor(rnd() * m)); lists.push(l); }
    const start = new Int32Array(m + 1); const flat: number[] = [];
    lists.forEach((l, a) => { start[a] = flat.length; for (const q of l) flat.push(q * W); }); start[m] = flat.length;
    const nbs = Int32Array.from(flat);
    const cur = new Float32Array(m * W).map(() => (rnd() - 0.5) * 0.02);
    const want = tsSmooth(cur, start, nbs, W, 140);
    const got = cur.slice();
    assert.ok(smoothFieldsWasm(got, start, nbs, W, 140));
    assert.deepEqual(new Uint32Array(got.buffer), new Uint32Array(want.buffer), `m=${m} K=${K}`);
  }
});
