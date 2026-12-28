import test from 'node:test'; import assert from 'node:assert/strict';
import { letOut, spanAcross, openEdges, scraps, smoothAlong, weld } from './edgeTrim';
/** a round sheet of cloth, 24 cm across, whose rim is a saw's edge of 1 cm teeth; its points are doubled along one spoke, as at a texture seam */
const N = 48, sheet = (): { pos: Float32Array; tris: number[] } => { const p: number[] = [0, 0, 0], tris: number[] = [];
  for (let r = 1; r <= 4; r++) for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, R = r === 4 ? 0.12 + (i % 2 ? 0.01 : 0) : r * 0.03; p.push(Math.cos(a) * R, Math.sin(a) * R, 0); }
  const at = (r: number, i: number): number => 1 + (r - 1) * (N + 1) + i; for (let i = 0; i < N; i++) { tris.push(0, at(1, i), at(1, i + 1)); for (let r = 1; r < 4; r++) tris.push(at(r, i), at(r + 1, i), at(r + 1, i + 1), at(r, i), at(r + 1, i + 1), at(r, i + 1)); }
  return { pos: new Float32Array(p), tris }; };
test('a saw edge becomes a line, the neckline keeps its size, and the seam stays shut', () => {
  const { pos, tris } = sheet(), id = weld(pos, pos.length / 3), e = openEdges(tris, id), inner = pos.slice(0, (1 + 3 * (N + 1)) * 3);
  assert.equal(e.filter(Boolean).length, N, 'only the rim is an edge'); smoothAlong(pos, e, id);
  const R = Array.from({ length: N + 1 }, (_, i) => { const o = (1 + 3 * (N + 1) + i) * 3; return Math.hypot(pos[o], pos[o + 1]); });
  assert.ok(Math.max(...R) - Math.min(...R) < 0.001, `teeth left: ${Math.max(...R) - Math.min(...R)}`); assert.ok(Math.abs(R[5] - 0.125) < 0.002, `size ${R[5]}`);
  assert.equal(R[0], R[N]); assert.deepEqual(pos.slice(0, inner.length), inner);
});
test('scraps go, cloth stays', () => {
  const { pos, tris } = sheet(), all = new Float32Array([...pos, 1, 0, 0, 1.01, 0, 0, 1, 0.01, 0]), n = pos.length / 3, s = scraps([...tris, n, n + 1, n + 2], weld(all, n + 3)); assert.equal(s.reduce((a, b) => a + b, 0), 1); assert.equal(s.at(-1), 1);
});
test('cloth let out in one place rises evenly round it', () => { const { pos, tris } = sheet(), id = weld(pos, pos.length / 3), out = new Float32Array(id.length); out[0] = 0.01; letOut(out, tris, id); assert.ok(Math.abs(out[0] - 0.01) < 1e-6); assert.ok(out[1] > 0.004 && out[1] < 0.01 && out[1 + N + 1] < out[1]); assert.equal(out[1], out[1 + N]); });

test('an edge follows the bones evenly: neighbours that pulled differently are drawn together, and every pull still adds up to one', async () => {
  const { followAlong } = await import('./edgeTrim');
  const n = 12, b = new Float32Array(n * 4), w = new Float32Array(n * 4);
  for (let j = 0; j < n; j++) { b[j * 4] = 3; b[j * 4 + 1] = 7; const k = j % 2 ? 0.9 : 0.1; w[j * 4] = k; w[j * 4 + 1] = 1 - k; }
  const four = (a: Float32Array) => ({ getComponent: (i: number, c: number) => a[i * 4 + c], setComponent: (i: number, c: number, v: number) => { a[i * 4 + c] = v; } });
  followAlong(four(b), four(w), Array.from({ length: n }, (_, j) => [(j + n - 1) % n, (j + 1) % n] as const), Int32Array.from({ length: n }, (_, j) => j));
  for (let j = 0; j < n; j++) { let of3 = 0, all = 0; for (let c = 0; c < 4; c++) { all += w[j * 4 + c]; if (b[j * 4 + c] === 3) of3 += w[j * 4 + c]; } assert.ok(Math.abs(all - 1) < 1e-5); assert.ok(Math.abs(of3 - 0.5) < 0.02, `point ${j}: ${of3}`); }
});
test('cloth is let out over a broad swell, and spans a small bump', () => {
  const S = 21, tris: number[] = []; for (let y = 0; y < S - 1; y++) for (let x = 0; x < S - 1; x++) { const a = y * S + x; tris.push(a, a + 1, a + S, a + 1, a + S + 1, a + S); }
  const id = Int32Array.from({ length: S * S }, (_, i) => i), at = (x: number, y: number): number => y * S + x;
  const bump = new Float32Array(S * S); for (let y = 9; y < 12; y++) for (let x = 9; x < 12; x++) bump[at(x, y)] = 0.006; letOut(bump, tris, id, 8, 3); assert.ok(bump.every((v) => v === 0));
  const swell = new Float32Array(S * S); for (let y = 5; y < 16; y++) for (let x = 5; x < 16; x++) swell[at(x, y)] = 0.006; letOut(swell, tris, id, 8, 3); assert.ok(swell[at(10, 10)] >= 0.006 - 1e-6 && swell[at(6, 10)] >= 0.006 - 1e-6);
});
test('cloth with slack spans a point in the skin, and stops at the skin where it has none', () => {
  const S = 21, tris: number[] = []; for (let y = 0; y < S - 1; y++) for (let x = 0; x < S - 1; x++) { const a = y * S + x; tris.push(a, a + 1, a + S, a + 1, a + S + 1, a + S); }
  const id = Int32Array.from({ length: S * S }, (_, i) => i), at = new Float32Array(S * S * 3), nor = new Float32Array(S * S * 3), move = new Uint8Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x; at.set([x * 0.01, y * 0.01, 0.009 * Math.exp(-((x - 10) ** 2 + (y - 10) ** 2) / 2.5)], i * 3); nor[i * 3 + 2] = 1; move[i] = x && y && x < S - 1 && y < S - 1 ? 1 : 0; }
  const mid = 10 * S + 10, loose = spanAcross(at, nor, new Float32Array(S * S).fill(0.02), move, tris, id), tight = spanAcross(at, nor, new Float32Array(S * S).fill(0.001), move, tris, id);
  assert.ok(at[mid * 3 + 2] + loose[mid * 3 + 2] < 0.0035); assert.ok(Math.abs(tight[mid * 3 + 2] + 0.001) < 1e-5); assert.equal(loose[0], 0);
});
