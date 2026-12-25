// A mesh dropped before its shader was built must not have that shader built just to delete it (22 s frames on entering a club, 2026-12-25).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDeferredBuilds } from '../games/apex/src/deferredBuilds';

// the module's between-frames pump would keep the test process open
(globalThis as { MessageChannel: unknown }).MessageChannel = class { port1 = {}; port2 = { postMessage() {} }; };

test('dropping an unbuilt mesh builds nothing; a built one is still cleaned up', () => {
  const dropped: object[] = [];
  const r = { _nodes: { _createNodeBuilder() {}, _createNodeBuilderState() {} }, _objects: {}, _renderObjectDirect() {}, _bindings: { deleteForRender(ro: { getBindings(): object }) { ro.getBindings(); dropped.push(ro); } } };
  assert.ok(installDeferredBuilds(r));
  let builds = 0;
  r._bindings.deleteForRender({ _bindings: null, getBindings: () => { builds++; return []; } } as never);
  assert.equal(builds, 0); assert.equal(dropped.length, 0);
  const made = { _bindings: [], getBindings: () => [] }; r._bindings.deleteForRender(made as never);
  assert.deepEqual(dropped, [made]);
});
