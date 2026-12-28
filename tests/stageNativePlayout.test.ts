// Stage clips on the Windows playout engine: what may go there, and how the page keeps in step with it.
import test from 'node:test';
import assert from 'node:assert/strict';

const sent: any[] = []; let hear: (e: { data: any }) => void = () => {};
(globalThis as any).window = { __PLAJAH_PLAYOUT__: 1, chrome: { webview: { postMessage: (m: any) => sent.push(m), addEventListener: (_: string, f: any) => { hear = f; } } } };
const { NativeClip, nativePath, nativeEligible, nativeTake, takeNativeClip, warmNativeClip } = await import('../services/ambo/nativePlayout');

const SRC = 'https://localmedia.plajah/a.mp4?path=' + encodeURIComponent('D:\\Media\\Été & rain.mp4');
const V = (src = SRC, extra: any = {}) => ({ content: { kind: 'VIDEO', src, loop: true }, since: 1, ...extra }) as any;
const T = (extra: any = {}) => ({ content: { kind: 'TEXT', blocks: [] }, since: 1, ...extra }) as any;
const state = (id: string, o: any = {}) => hear({ data: { type: 'PLAYOUT_STATE', state: { id, pos: 0, playing: false, ended: false, ready: true, width: 1920, height: 1080, duration: 10, fps: 30, error: null, at: Date.now(), n: 0, ...o } } });
const last = () => sent[sent.length - 1];

test('local files and plain web files play on the engine; blobs, streams and app pages do not', () => {
  assert.equal(nativePath(SRC), 'D:\\Media\\Été & rain.mp4');
  assert.equal(nativePath('https://cdn.example.com/v/clip.mp4?x=1'), 'https://cdn.example.com/v/clip.mp4?x=1');
  for (const s of ['blob:https://plajah.com/1', 'https://x.com/a.m3u8', 'https://plajah.com/a.mp4', 'http://x.com/a.mp4', 'nonsense']) assert.equal(nativePath(s), null, s);
});

test('a clip that must be masked, blended, moved or boxed stays on the page', () => {
  const ok = (stack: any, o: any = {}) => nativeEligible('background', stack.background, stack, o);
  assert.equal(ok({ background: V() }), true);
  assert.equal(ok({ background: V(), slide: T() }), true);
  assert.equal(ok({ background: V(), slide: T({ transform: { blend: 'screen' } }) }), false);
  assert.equal(ok({ background: V(SRC, { transform: { fit: { zoom: 1.4 } } }) }), false);
  assert.equal(ok({ background: V(SRC, { transform: { fit: { mode: 'fit' } } }) }), false);
  assert.equal(ok({ background: V() }, { alpha: true }), false);
  assert.equal(ok({ background: V('blob:x') }), false);
});

test('a cued clip is opened once, and the take uses that one', () => {
  const n = sent.length; warmNativeClip(SRC); warmNativeClip(SRC);
  assert.equal(sent.slice(n).filter(m => m.cmd === 'load').length, 1);
  const c = takeNativeClip(SRC); state(c.id); void c.play(); nativeTake(c, 0.5);
  assert.deepEqual([last().cmd, last().id, last().secs, last().play], ['take', c.id, 0.5, true]);
  assert.equal(c.readyState, 4);
});

test('a report sent before the last request is not believed', () => {
  const c = new NativeClip(SRC); state(c.id, { pos: 2 }); nativeTake(c, 0);
  c.currentTime = 7; assert.equal(last().op, 2); assert.equal(c.seeking, true);
  state(c.id, { pos: 2.1, n: 0 }); assert.equal(c.seeking, true); assert.equal(c.currentTime, 7);
  state(c.id, { pos: 7, n: last().n }); assert.equal(c.seeking, false); assert.equal(c.currentTime, 7);
});

test('time runs on between reports, wraps in a loop, and stops when paused', () => {
  const c = new NativeClip(SRC); void c.play(); nativeTake(c, 0);
  state(c.id, { pos: 9.5, playing: true, at: Date.now() - 1000 });
  assert.ok(Math.abs(c.currentTime - 0.5) < 0.05, String(c.currentTime));
  c.pause(); const p = c.currentTime; assert.equal(last().op, 0); assert.equal(c.currentTime, p);
});

test('letting a clip go unloads it once', () => {
  const c = new NativeClip(SRC); const n = sent.length; c.removeAttribute('src'); c.removeAttribute('src');
  assert.equal(sent.slice(n).filter(m => m.op === 5).length, 1); assert.equal(c.getAttribute('src'), null);
});
