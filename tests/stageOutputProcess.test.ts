// Which kind of window the Windows app gives an output: its own process, or one shared with the studio.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const posted: any[] = []; let opened = 0; const native: Array<(e: any) => void> = [];
Object.assign(globalThis as any, {
  document: { body: { classList: { add() {} } }, documentElement: { classList: { add() {} }, style: { setProperty() {} }, setAttribute() {} }, addEventListener() {} },
  location: { origin: 'https://plajah.com', pathname: '/index.html' },
  window: {
    __PLAJAH_WINUI__: true, addEventListener() {}, removeEventListener() {},
    open: () => { opened++; return { closed: false, focus() {}, close() {} }; },
    chrome: { webview: { postMessage: (m: any) => posted.push(typeof m === 'string' ? JSON.parse(m) : m), addEventListener: (_: string, f: any) => native.push(f), removeEventListener() {} } },
  },
});
const { OutputRouter, makeOutput } = await import('../services/ambo/outputRouter');
const opens = () => posted.filter(m => m.type === 'OPEN_OUTPUT_WINDOW').length;
beforeEach(() => { posted.length = 0; opened = 0; });
const layer = (content: any) => ({ background: { content, since: 1 } }) as any;

test('a clip or visualizer output opens in its own process', () => {
  const o = makeOutput('PROGRAM', 'Program', { id: 'p1' }), r = new OutputRouter([o]);
  r.send(layer({ kind: 'VIDEO', src: 'a.mp4' }));
  assert.equal(r.openWindow(o), true); assert.equal(opens(), 1); assert.equal(opened, 0); assert.equal(r.isOpen('p1'), true);
  r.openWindow(o); assert.equal(opens(), 1);   // already open: not loaded again
  r.closeWindow('p1'); assert.equal(r.isOpen('p1'), false);
  r.openWindow(o); assert.equal(opens(), 2); r.closeWindow('p1');
});

test('with a camera on Program or cued, it shares the studio process', () => {
  const o = makeOutput('PROGRAM', 'Program', { id: 'p2' });
  const a = new OutputRouter([o]); a.send(layer({ kind: 'LIVE', inputId: 'cam' })); a.openWindow(o);
  const b = new OutputRouter([o]); b.cue([layer({ kind: 'LIVE', inputId: 'cam' })]); b.openWindow(o);
  assert.equal(opened, 2); assert.equal(opens(), 0); a.closeWindow('p2'); b.closeWindow('p2');
});
