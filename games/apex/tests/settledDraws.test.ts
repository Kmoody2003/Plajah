// Still objects skip three's per-draw checks only while nothing they show has changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installSettledDraws, settledDraws } from '../../../playkit/render/settledDraws';
import { bindingChanges, fastBindingsState } from '../../../playkit/render/fastBindings';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const node = (type: string, update: string, extra: Any = {}): Any => ({ type, getUpdateType: () => update, ...extra });

function world(updateNodes: Any[] = [node('ModelNode', 'object', { scope: 'worldMatrix' })]): Any {
  const value = { v: 1 }, state = { updateNodes, updateBeforeNodes: [], updateAfterNodes: [node('VelocityNode', 'none', { getUpdateAfterType: () => 'object' })] }, material = {};
  const r: Any = {
    _nodes: { nodeFrame: { renderId: 0, updateBeforeNode() { /* three's */ }, updateNode() { /* three's */ } }, getNodeFrameForRender() { return this.nodeFrame; }, needsRefresh: () => true, updateAfter() { /* three's */ } },
    _bindings: { updateForRender(ro: Any) { if (ro.has.v !== value.v || ro.has.x !== ro.object.matrixWorld.elements[12]) { ro.has = { v: value.v, x: ro.object.matrixWorld.elements[12] }; bindingChanges.own = true; } } },
    _textures: { _destroyTexture() { /* three's */ } },
  };
  fastBindingsState.installed = true; fastBindingsState.enabled = true;
  assert.equal(installSettledDraws(r), true); settledDraws.enabled = true;
  const object = (): Any => { const position = { version: 1 }; return { _nodeBuilderState: state, _bindings: [], material, bundle: null, has: {}, attributes: [position], getAttributes() { return this.attributes; }, position,
    geometry: { index: null, indirect: null }, object: { matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } } }; };
  /** one render of these objects; returns which of them took the full path */
  const render = (...list: Any[]): boolean[] => { r._nodes.nodeFrame.renderId++; return list.map((ro) => { const full = r._nodes.needsRefresh(ro); if (full) { r._bindings.updateForRender(ro); r._nodes.updateAfter(ro); }
    assert.equal(ro.has.v, value.v, 'an object was drawn with an old value'); assert.equal(ro.has.x, ro.object.matrixWorld.elements[12], 'an object was drawn at an old place'); return full; }); };
  return { r, value, object, render };
}

test('still objects settle behind one lead per shader and material', () => {
  const w = world(), l = [w.object(), w.object(), w.object()];
  for (let i = 0; i < 4; i++) w.render(...l);
  assert.deepEqual(w.render(...l), [false, false, false]);
});
test('a changed value reaches every object, in the same render', () => {
  const w = world(), l = [w.object(), w.object(), w.object()];
  for (let i = 0; i < 5; i++) w.render(...l);
  w.value.v = 2; w.render(...l);
  for (let i = 0; i < 3; i++) w.render(...l);
  assert.deepEqual(w.render(...l), [false, false, false]);
});
test('objects out of view while values blink never come back with an old one', () => {
  const w = world(), l = Array.from({ length: 6 }, () => w.object()); let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {                                      // render() itself asserts the drawn values
    if (rnd() < 0.2) w.value.v = rnd() < 0.5 ? 1 : 2;
    if (rnd() < 0.1) l[Math.floor(rnd() * 6)].object.matrixWorld.elements[12] = Math.floor(rnd() * 3);
    w.render(...l.filter(() => rnd() < 0.6).sort(() => rnd() - 0.5));
  }
});
test('moving, new vertex data and a destroyed texture take the full path', () => {
  const w = world(), a = w.object(), b = w.object();
  const settle = (): void => { for (let i = 0; i < 5; i++) w.render(a, b); assert.deepEqual(w.render(a, b), [false, false]); };
  settle(); b.object.matrixWorld.elements[12] = 5; assert.equal(w.render(a, b)[1], true);
  assert.equal(w.render(a, b)[1], true, 'once more, so the motion vectors know it has stopped');
  settle(); b.position.version++; assert.equal(w.render(a, b)[1], true);
  settle(); w.r._textures._destroyTexture({}); assert.deepEqual(w.render(a, b), [true, true]);
});
test('shaders with per-object nodes are always checked', () => {
  const w = world([node('SkinningNode', 'object')]), l = [w.object(), w.object()], c = settledDraws.counts;
  for (let i = 0; i < 5; i++) w.render(...l);
  c.light = c.skipped = 0; w.render(...l);
  assert.deepEqual([c.light, c.skipped], [2, 0]);
});
test('what has not changed for long is looked at every fourth picture, whatever the pictures are numbered', () => {
  const w = world(), l = [w.object(), w.object(), w.object()];
  for (let i = 0; i < 60; i++) { w.render(...l); w.r._nodes.nodeFrame.renderId += 27; }                 // a frame of 28 pictures
  const before = settledDraws.counts.coasted, checks = settledDraws.counts.light; for (let i = 0; i < 40; i++) { w.render(...l); w.r._nodes.nodeFrame.renderId += 27; }
  assert.equal(settledDraws.counts.coasted - before, 30); assert.equal(settledDraws.counts.light - checks, 10);
  const loose = (): void => { w.r._nodes.nodeFrame.renderId += 28; for (const ro of l) if (w.r._nodes.needsRefresh(ro)) { w.r._bindings.updateForRender(ro); w.r._nodes.updateAfter(ro); } };
  w.value.v = 2; for (let i = 0; i < 4; i++) loose(); assert.deepEqual(l.map((o) => o.has.v), [2, 2, 2]);
  w.value.v = 3; loose(); assert.deepEqual(l.map((o) => o.has.v), [3, 3, 3]);                            // it changes again: checked every picture now
});
