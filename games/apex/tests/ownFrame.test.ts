import test from 'node:test';
import assert from 'node:assert/strict';
import { framePace, ownFrame } from '../src/carLoadFast';

const busy = (ms: number): void => { const t = performance.now(); while (performance.now() - t < ms); };
test('steps go in order and every caller is served; long steps wait for a frame each', async () => {
  let frames = 0, clock = 0; const G = globalThis as unknown as Record<string, unknown>;
  G.document = { timeline: { get currentTime() { return clock; } } };
  const beat = setInterval(() => { frames++; clock += 16; const l = calls.splice(0); for (const c of l) c(); }, 16); const calls: Array<() => void> = [];
  G.requestAnimationFrame = (f: () => void) => { calls.push(f); return 0; };
  const order: number[] = [], many = async (who: number, ms: number, n: number): Promise<void> => { for (let i = 0; i < n; i++) { await ownFrame(); order.push(who); if (ms) busy(ms); } };
  framePace.perFrame = 4;
  await Promise.all([many(1, 0, 60), many(2, 0, 60)]); const small = frames;
  assert.ok(small < 40, `120 small steps took ${small} frames`); assert.equal(order.length, 120); assert.deepEqual(order.slice(0, 4), [1, 2, 1, 2]);
  frames = 0; await many(3, 6, 8); assert.ok(frames >= 6, `8 long steps took ${frames} frames`);
  clearInterval(beat); delete G.document; delete G.requestAnimationFrame;
});

test('what else runs between two steps (a frame drawn, a shader built) is not counted as the step', async () => {
  const { lineStats } = await import('../src/carLoadFast');
  framePace.perFrame = 1000; const from = lineStats.car.ms, n0 = lineStats.car.n, stop = { on: true };
  void (async () => { while (stop.on) { busy(12); await new Promise((r) => setTimeout(r, 0)); } })();                 // somebody else's work, all the time
  for (let i = 0; i < 12; i++) { await ownFrame(); busy(2); }
  await new Promise((r) => setTimeout(r, 40)); stop.on = false; const per = (lineStats.car.ms - from) / (lineStats.car.n - n0);
  assert.ok(per >= 1.5 && per < 6, `a 2 ms step was counted as ${per.toFixed(1)} ms`);
});

test('the reporter first, then a car to be finished, then the grid one car after another, the player\'s figure among them', async () => {
  const { carRank, figureRank, nextInLine } = await import('../src/carLoadFast');
  const me = figureRank(), q = [1, 2, 3, 4, 5].map((i) => ({ rank: carRank(), n: 'car' + i })); q.push({ rank: me, n: 'me' }, { rank: 0, n: 'finish' }, { rank: 1, n: 'reporter' }); const out: string[] = [];
  while (q.length) out.push(q.splice(nextInLine(q), 1)[0].n);
  assert.deepEqual(out, ['reporter', 'finish', 'car1', 'car2', 'car3', 'me', 'car4', 'car5']);
});
