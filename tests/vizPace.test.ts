// vizPace — sharing the frame between visualizer layers. Run: npx tsx --test tests/vizPace.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VizPace, shareFrame, stepFor, FRAME_SHARE_MS, HARD_MS } from '../components/plajahPixels/engine/core/vizPace';

const W = 1920, H = 1080;
/**
 * Play `secs` of a show on a pretend GPU; returns the last second's mean visualizer time per frame.
 * Frames take as long as they take, and `lazy` makes the GPU read slow when it has little to do, as a real one does.
 */
let clock = 0;
function show(p: VizPace, looks: { id: string; ms: number; fixed?: number }[], secs: number, lazy = false) {
  const end = clock + secs * 1000; let sum = 0, tail = 0, n = 0;
  while (clock < end) {
    clock += Math.max(16.7, Math.ceil((sum + 2) / 16.7) * 16.7); const slow = lazy ? Math.max(1, Math.min(2.5, 8 / Math.max(1, sum))) : 1; sum = 0;
    for (const l of looks) {
      const s = p.scale(l.id, 'k' + l.id, W, H, clock, !l.fixed), b = p.bands(l.id), ms = ((l.fixed ?? 0) + l.ms * s * s) / b;
      sum += ms; p.timed(l.id, 'k' + l.id, ms * slow, W * H * s * s / b, b);
    }
    if (clock > end - 1000) { tail += sum; n++; }
  }
  return tail / n;
}
const size = (p: VizPace, id: string) => p.stats().find(s => s.id === id)!;

test('a cheap look is never shrunk by a heavy neighbour', () => {
  assert.deepEqual(shareFrame([1, 50, 50], 10).map(v => +v.toFixed(2)), [1, 4.5, 4.5]);
  const p = new VizPace(FRAME_SHARE_MS, null); show(p, [{ id: 'a', ms: 1 }, { id: 'b', ms: 60 }], 6);
  assert.equal(size(p, 'a').scale, 1);
});
test('six heavy layers together stay inside the frame share', () => {
  const p = new VizPace(FRAME_SHARE_MS, null);
  assert.ok(show(p, [30, 80, 25, 45, 130, 60].map((ms, i) => ({ id: 'l' + i, ms })), 6) <= HARD_MS);
});
test('the heaviest look in the library fits by itself', () => {
  assert.ok(show(new VizPace(FRAME_SHARE_MS, null), [{ id: 'x', ms: 713 }], 6) <= HARD_MS);
});
test('size comes back when the other layers leave', () => {
  const p = new VizPace(FRAME_SHARE_MS, null);
  show(p, [{ id: 'a', ms: 12 }, { id: 'b', ms: 80 }, { id: 'c', ms: 80 }], 4); const low = size(p, 'a').scale;
  show(p, [{ id: 'a', ms: 12 }], 12); assert.ok(size(p, 'a').scale > low);
});
test('a steady load settles on one size', () => {
  const p = new VizPace(FRAME_SHARE_MS, null); show(p, [{ id: 'a', ms: 19.8 }], 8);
  const seen = new Set<number>(); for (let i = 0; i < 300; i++) { show(p, [{ id: 'a', ms: 19.8 }], 1 / 60); seen.add(p.stats()[0].scale); }
  assert.equal(seen.size, 1);
});
test('a GPU that idles down does not trap a light look at a small size', () => {
  const p = new VizPace(FRAME_SHARE_MS, null); show(p, [{ id: 'a', ms: 8 }], 6, true); assert.equal(size(p, 'a').scale, 1);
});
test('a look whose weight is not pixels keeps its size', () => {
  const p = new VizPace(FRAME_SHARE_MS, null); show(p, [{ id: 'f', ms: 4, fixed: 24 }], 8); assert.ok(size(p, 'f').scale >= 0.5);
});
test('only renderers that can draw in bands are asked to', () => {
  const p = new VizPace(FRAME_SHARE_MS, null);
  for (let f = 0; f < 200; f++) { const s = p.scale('n', 'kn', W, H, f * 50); p.timed('n', 'kn', 700 * s * s, W * H * s * s); }
  assert.equal(p.bands('n'), 1); assert.equal(size(p, 'n').scale, 0.24);
});
test('a remembered cost starts at the right size on the first frame', () => {
  const m = new Map<string, string>([['plajah.viz.cost.v3', JSON.stringify({ kz: 80 })]]);
  const p = new VizPace(FRAME_SHARE_MS, { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } });
  assert.equal(p.scale('z', 'kz', W, H, 0), 0.35); assert.equal(stepFor(10, 10), 0);
});
test('a stack that settled once starts settled the next time', () => {
  const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
  const set = [{ id: 'a', ms: 12 }, { id: 'b', ms: 40 }]; const p = new VizPace(FRAME_SHARE_MS, store); show(p, set, 25);
  const was = p.stats().map(s => s.scale), q = new VizPace(FRAME_SHARE_MS, store); show(q, set, 0.1); assert.deepEqual(q.stats().map(s => s.scale), was);
});
