import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGate } from '../playkit/live/gate';
import { StreamGovernor } from '../playkit/live/governor';
import { cover, LAYOUTS } from '../playkit/live/layouts';

const SR = 48000;
/** secs of sound at a level (dB), speech-like (syllables) or steady; returns the share of time the gate was open and the loudest output */
function play(g: ReturnType<typeof makeGate>, secs: number, db: number, speech = false, floorDb = -120) {
  const amp = Math.pow(10, db / 20) * 1.7, fl = Math.pow(10, floorDb / 20) * 1.7, a = new Float32Array(128), b = new Float32Array(128); let open = 0, n = 0, peak = 0;
  for (let i = 0; i < secs * SR / 128; i++) { for (let k = 0; k < 128; k++) { const t = (i * 128 + k) / SR, on = !speech || Math.sin(t * Math.PI * 2 * 3) > -0.3; a[k] = (Math.random() * 2 - 1) * (on ? amp : 0) + (Math.random() * 2 - 1) * fl; } g.process(a, b); n++; if (g.open) open++; for (const v of b) peak = Math.max(peak, Math.abs(v)); }
  return { open: open / n, peak };
}
for (const [name, room] of [['quiet room', -70], ['fan', -48], ['loud room', -40]] as const) test(`auto gate, ${name}: learns the noise, opens for speech, shuts after`, () => {
  const g = makeGate(SR); play(g, 12, room);
  const noise = play(g, 4, room); assert.ok(noise.open < 0.02, `open ${noise.open} on noise`); assert.ok(noise.peak < 0.002);
  assert.ok(play(g, 3, room + 24, true, room).open > 0.9, 'speech gets through');
  play(g, 0.6, room); assert.ok(play(g, 1, room).open < 0.02, 'shut again');
});
test('auto gate: a long talk does not teach it that speech is noise', () => { const g = makeGate(SR); play(g, 6, -60); play(g, 30, -30, true, -60); assert.ok(play(g, 3, -30, true, -60).open > 0.9); });
test('auto gate source runs alone (the audio thread gets it as text)', () => { const f = new Function(`const __name=f=>f;return ${makeGate.toString()}`)(); assert.equal(f(SR).open, false); });

const run = (g: StreamGovernor, ms: number, secs: number) => { for (let t = 0; t < secs * 1000; t += ms) g.frame(ms); };
test('governor: a smooth game keeps the full stream; a slowed game takes frames from the stream, and gets them back', () => {
  const g = new StreamGovernor(16.7); run(g, 16.7, 20); assert.equal(g.fps, 30);
  run(g, 22, 3); assert.ok(g.fps < 30, 'sheds within 3 s'); run(g, 22, 6); assert.equal(g.fps, 10);
  run(g, 16.7, 200); assert.equal(g.fps, 30);
});
test('governor: a game that is slow by itself is not blamed on the stream', () => { const g = new StreamGovernor(33); run(g, 33.4, 30); assert.equal(g.fps, 30); });
test('layouts stay inside the picture; cover crops, never stretches', () => {
  for (const l of Object.values(LAYOUTS)) for (const b of [l.game, l.cam]) if (b) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001);
  const [x, y, w, h] = cover(1280, 720, 100, 100); assert.ok(Math.abs(w - h) < 1e-6 && x === 280 && y === 0);
});
