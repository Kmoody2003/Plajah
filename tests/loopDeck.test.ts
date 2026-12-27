// Beat loops and the clock they follow. Run: npx tsx --test tests/loopDeck.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loopFrames, loopSize } from '../components/plajahPixels/engine/core/loopDeck';
import { BeatClock } from '../components/plajahPixels/engine/core/beatClock';

test('a loop starts on the first frame after the lead-in and comes round to it', () => {
  const at = (b: number) => loopFrames(b, 8, 4, 96, 16);
  assert.deepEqual([at(8).a, at(8).b, at(8).seam], [16, 17, 0]); assert.deepEqual([at(12).a, at(12).seam], [16, 0]); assert.equal(at(6).a, at(10).a);
});
test('the lead-in fades up to full by the last frame, and no read leaves the loop', () => {
  let last = 0; for (let b = 0; b < 4; b += .01) { const f = loopFrames(b, 0, 4, 96, 16); for (const i of [f.a, f.b, f.la, f.lb]) assert.ok(i >= 0 && i < 112, `${b}: ${i}`); last = f.seam; }
  assert.ok(last > .95); assert.equal(loopFrames(3.999, 0, 4, 96, 16).lb, 16);
});
test('a loop never keeps more frames than memory allows', () => { assert.equal(loopSize(16, 60, true).frames, 96); assert.equal(loopSize(4, 120, true).frames, 60); assert.equal(loopSize(16, 60, false).frames, 48); });
test('the clock counts at the tempo and is pulled onto the kick without running backwards', () => {
  const c = new BeatClock(), dt = 1000 / 60; let t = 1; c.update(t); for (let i = 0; i < 600; i++) c.update(t += dt); assert.ok(Math.abs(c.beat - 20) < .05);
  let prev = c.beat; for (let i = 0; i < 1200; i++) { t += dt; c.update(t, 120, Math.floor((t + 100) / 500) !== Math.floor((t + 100 - dt) / 500)); assert.ok(c.beat > prev); prev = c.beat; }
  const off = c.beat - (t + 100) / 500; assert.ok(Math.abs(off - Math.round(off)) < .06, String(off));
});
test('taps set the tempo', () => { const c = new BeatClock(); for (let i = 0; i < 5; i++) { c.update(1000 + i * 600); c.tap(1000 + i * 600); } assert.ok(Math.abs(c.bpm - 100) < .01); });
