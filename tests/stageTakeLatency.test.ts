// A take must never wait for media: words change at once, and only the slot that is still loading
// keeps its old picture. (The whole frame used to freeze for up to 4 s.)
import test from 'node:test';
import assert from 'node:assert/strict';

const drawn: Array<{ img: any; alpha: number }> = [];
const made: any[] = [];
const makeCanvas = () => {
  const c: any = { width: 0, height: 0, tag: 'canvas' };
  let alpha = 1; const stack: number[] = [];
  const ctx: any = new Proxy({
    canvas: c,
    save() { stack.push(alpha); }, restore() { alpha = stack.pop() ?? 1; },
    drawImage(img: any) { if (c === main) drawn.push({ img, alpha }); },
    measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
  }, {
    get: (t: any, k) => (k === 'globalAlpha' ? alpha : k in t ? t[k] : () => ({ addColorStop() {} })),
    set: (t: any, k, v) => { if (k === 'globalAlpha') alpha = v; else t[k] = v; return true; },
  });
  c.getContext = () => ctx;
  return c;
};
let main: any;
(globalThis as any).document = { createElement: () => makeCanvas(), addEventListener() {}, removeEventListener() {} };
(globalThis as any).Image = class { onload: any; onerror: any; naturalWidth = 1920; naturalHeight = 1080; src = ''; constructor() { made.push(this); } };

const { LayerRenderer } = await import('../services/ambo/layerRenderer');

const image = (src: string) => ({ background: { content: { kind: 'IMAGE', src }, since: 1 } }) as any;
const words = { slide: { content: { kind: 'TEXT', blocks: [{ text: 'Amen', role: 'title' }] }, since: 1 } } as any;
const el = (src: string) => made.find(i => i.src === src);
let clock = 1000;
performance.now = () => clock;
const frame = (r: any) => { drawn.length = 0; r.drawFrame(clock / 1000); return [...drawn]; };
const setup = (old: string) => {
  main = makeCanvas();
  const r: any = new LayerRenderer(main, { w: 1920, h: 1080 });
  r.setStack(image(old)); el(old).onload();
  clock += 5000; frame(r); clock += 5000; frame(r);
  return r;
};

test('words show on the first frame while the new background loads over the old one', () => {
  const r = setup('old1');
  r.beginTransition({ kind: 'Cut', durationSec: 0 });
  r.setStack({ ...image('new1'), ...words });
  const f = frame(r);
  assert.equal(f[0].img, el('old1'), 'the old background stays up: no black');
  assert.equal(f.length, 2, 'and the words are already on');
  el('new1').onload(); clock += 16;
  assert.ok(frame(r).some(d => d.img === el('new1')));
  assert.ok(!frame(r).some(d => d.img === el('old1')));
});

test('a dissolve starts at once and is over on time, loaded or not', () => {
  const r = setup('old2');
  r.beginTransition({ kind: 'Cross Dissolve', durationSec: 0.5 });
  r.setStack({ ...image('new2'), ...words });
  frame(r); clock += 501;
  assert.equal(frame(r).filter(d => d.img.tag === 'canvas').length, 1, 'only the words: the frozen frame is gone');
});

test('a picture that fails lets go of the old one straight away; one that hangs, after 4 s', () => {
  const r = setup('old3');
  r.beginTransition(null);
  r.setStack(image('bad3')); el('bad3').onerror();
  frame(r); clock += 16;
  assert.equal(frame(r).length, 0);
  const q = setup('old4');
  q.beginTransition(null);
  q.setStack(image('hang4')); frame(q);
  clock += 3900; assert.equal(frame(q)[0].img, el('old4'));
  clock += 200; frame(q); assert.equal(frame(q).length, 0);
});

test('a second take during the load replaces it without a gap', () => {
  const r = setup('old5');
  r.beginTransition(null); r.setStack(image('slow5')); frame(r);
  r.beginTransition(null); r.setStack(image('fast5'));
  assert.equal(frame(r)[0].img, el('old5'));
  el('fast5').onload(); clock += 16;
  assert.equal(frame(r).at(-1)!.img, el('fast5'));
});
