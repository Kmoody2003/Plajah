import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRepeats, type Pic } from '../services/museion/imageCheck';
/** A made-up micrograph: blurred spots on a noisy background. */
function cells(seed: number, w = 420, h = 340): Pic { let s = seed; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), g = new Float32Array(w * h).fill(60); for (let i = 0; i < 160; i++) { const x = rnd() * w, y = rnd() * h, r = 4 + rnd() * 9, a = 40 + rnd() * 130, e = 0.5 + rnd(); for (let v = Math.max(0, y - 30 | 0); v < Math.min(h, y + 30); v++) for (let u = Math.max(0, x - 30 | 0); u < Math.min(w, x + 30); u++) g[v * w + u] += a * Math.exp(-(((u - x) / r) ** 2 + ((v - y) / (r * e)) ** 2)); } for (let i = 0; i < g.length; i++) g[i] = Math.min(255, g[i] + rnd() * 8); return { name: `p${seed}`, w, h, g }; }
const map = (p: Pic, w: number, h: number, f: (x: number, y: number) => [number, number], c = (v: number) => v): Pic => { const g = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = f(x, y); g[y * w + x] = c(p.g[v * p.w + u]); } return { name: 'copy', w, h, g }; };
const A = cells(1), B = cells(2), C = cells(3);
test('different pictures of the same kind are left alone', () => { const t = Date.now(), r = findRepeats([A, B, C, cells(4), cells(5)]); assert.deepEqual(r.matches, []); assert.ok(Date.now() - t < 20_000); });
test('the same picture is found after being brightened, turned or mirrored', () => {
  const bright = map(A, A.w, A.h, (x, y) => [x, y], v => 30 + v * 0.7), turned = map(A, A.h, A.w, (x, y) => [y, A.h - 1 - x]), flip = map(A, A.w, A.h, (x, y) => [A.w - 1 - x, y]);
  for (const [p, turns] of [[bright, [0]], [turned, [1, 3]], [flip, [4]]] as const) { const { matches } = findRepeats([A, p, B]); assert.equal(matches.length, 1, JSON.stringify(matches)); assert.equal(matches[0].whole, true); assert.equal(matches[0].a, 0); assert.equal(matches[0].b, 1); assert.ok((turns as readonly number[]).includes(matches[0].turn)); }
});
test('a piece copied into another picture, and one copied inside its own, are found in the right place', () => {
  const paste = (into: Pic, from: Pic, sx: number, sy: number, dx: number, dy: number, n = 120): Pic => { const g = Float32Array.from(into.g); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[(dy + y) * into.w + dx + x] = from.g[(sy + y) * from.w + sx + x]; return { ...into, g }; };
  const one = findRepeats([A, paste(B, A, 30, 40, 250, 180)]).matches; assert.equal(one.length, 1); assert.equal(one[0].whole, false); assert.ok(Math.abs(one[0].to.x - one[0].at.x - 220) < 8 && Math.abs(one[0].to.y - one[0].at.y - 140) < 8, JSON.stringify(one[0]));
  const self = findRepeats([paste(C, C, 20, 20, 260, 190)]).matches; assert.equal(self.length, 1, JSON.stringify(self)); assert.equal(self[0].a, self[0].b);
});
test('a plain picture is said to be too plain, not clear', () => { assert.deepEqual(findRepeats([{ name: 'x', w: 300, h: 200, g: new Float32Array(60_000).fill(255) }]).plain, [0]); });
