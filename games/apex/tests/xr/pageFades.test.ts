import test from 'node:test';
import assert from 'node:assert/strict';
import { runFades } from '../../../../playkit/xr/pageFrames';

const fade = (end: number) => { const a = { playState: 'running', currentTime: 0 as number, effect: { getComputedTiming: () => ({ endTime: end }) }, finish() { a.playState = 'finished'; a.currentTime = end; } }; return a; };
test('a fade the headset stopped still arrives at its end; one without an end is left alone', () => {
  const short = fade(400), round = fade(Infinity), doc = { timeline: { currentTime: 1000 }, getAnimations: () => [short, round] } as unknown as Document;
  for (let t = 0; t < 900; t += 14) runFades(t, doc);
  assert.equal(short.playState, 'finished'); assert.equal(round.currentTime, 0);
});
test('while the browser runs the fades itself they are not touched', () => {
  const a = fade(400), time = { currentTime: 0 }, doc = { timeline: time, getAnimations: () => [a] } as unknown as Document;
  for (let t = 5000; t < 6000; t += 14) { time.currentTime = t; runFades(t, doc); }
  assert.equal(a.currentTime, 0); assert.equal(a.playState, 'running');
});
