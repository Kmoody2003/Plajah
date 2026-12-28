// When an output shows a clip straight to screen, and when the canvas has to composite it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { directPlacement, directSizeOk, directVideoSlot } from '../services/ambo/directVideo';

const L = (content: any, more: any = {}) => ({ content, since: 1, ...more });
const clip = L({ kind: 'VIDEO', src: 'a.mp4' }), words = L({ kind: 'TEXT', blocks: [] });
const slot = (s: any, o: any = {}) => directVideoSlot(s, o)?.slot ?? null;

test('a clip at the bottom goes direct, alone or under words', () => {
  assert.equal(slot({ background: clip }), 'background');
  assert.equal(slot({ background: clip, slide: words, audio: L({ kind: 'AUDIO', src: 'x' }) }), 'background');
  assert.equal(slot({ fill: clip }), 'fill');
});
test('anything that mixes with the clip keeps it on the canvas', () => {
  assert.equal(slot({ background: words, fill: clip }), null);
  assert.equal(slot({ background: clip, slide: { ...words, transform: { blend: 'screen' } } }), null);
  assert.equal(slot({ background: clip, slide: { ...words, mask: { kind: 'SHAPE' } } }), null);
  assert.equal(slot({ background: { ...clip, transform: { opacity: 0.5 } } }), null);
  assert.equal(slot({ background: { ...clip, transform: { rotation: 90 } } }), null);
  for (const o of [{ alpha: true }, { outputMask: { kind: 'SHAPE' } }, { outputTransform: { flipH: true } }]) assert.equal(slot({ background: clip }, o), null);
});
test('placement matches the canvas: fills by default, stays on the canvas when bars need filling', () => {
  const hd = { w: 1920, h: 1080 };
  assert.deepEqual(directPlacement(hd, hd, 'background', clip as any), { x: 0, y: 0, w: 1920, h: 1080, letterboxed: false, bars: 'none' });
  const tall = directPlacement({ w: 1440, h: 1080 }, hd, 'background', clip as any)!;
  assert.equal(tall.w, 1920); assert.ok(tall.y < 0);
  assert.equal(directPlacement({ w: 1440, h: 1080 }, hd, 'background', clip as any, { mode: 'auto' }), null);
});
test('by default HD goes direct and 4K stays on the canvas; the operator can force either', () => {
  const hd = { w: 1920, h: 1080 }, uhd = { w: 3840, h: 2160 };
  assert.deepEqual([directSizeOk(hd, 'auto'), directSizeOk(uhd, 'auto'), directSizeOk(uhd, 'always'), directSizeOk(hd, 'never'), directSizeOk(null, 'always')], [true, false, true, false, false]);
});
