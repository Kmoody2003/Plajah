import test from 'node:test'; import assert from 'node:assert/strict'; import { evenForehead } from './foreheadEven';
test('a broad shadow on the forehead is lifted; its grain, the good skin and the brows stay', () => {
  const w = 256, h = 256, rect = [0.74, 0.357, 1, 0.643] as const, px = new Uint8ClampedArray(w * h * 4), O = (x: number, y: number) => (y * w + x) * 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dark = Math.hypot(x - 40, y - 60) < 22 ? 0.6 : x > 82 && x < 95 ? 0.3 : 1, grain = (x + y) & 1 ? 1.05 : 0.95; px.set([190 * dark * grain, 140 * dark * grain, 115 * dark * grain, 255], O(x, y)); }
  const was = px.slice(); evenForehead(px, w, h, rect);
  assert.ok(px[O(40, 60)] > 160, `lifted: ${px[O(40, 60)]}`); assert.ok(Math.abs(px[O(40, 60)] / px[O(41, 60)] - was[O(40, 60)] / was[O(41, 60)]) < 0.03, 'grain kept');
  assert.ok(Math.abs(px[O(50, 140)] - was[O(50, 140)]) <= 2); assert.equal(px[O(88, 128)], was[O(88, 128)], 'brow');
});
