import test from 'node:test';
import assert from 'node:assert/strict';
import { whenDrawn } from './drawnWatch';

class Backend { isWebGPUBackend = true; calls = 0; device = { queue: { onSubmittedWorkDone: async () => undefined } }; draw(): void { this.calls++; } }
const cam = { isPerspectiveCamera: true }, a = {}, b = {};

test('waits for every object, passes the draws on and puts the renderer back', async () => {
  const backend = new Backend(), r = { backend } as { backend: Backend & { draw(ro?: object): void } }; let ok: boolean | null = null;
  const p = whenDrawn(r, [a, b], 1000).then((v) => { ok = v; });
  r.backend.draw({ object: a, camera: cam }); await new Promise((z) => setTimeout(z, 20)); assert.equal(ok, null);
  r.backend.draw({ object: b, camera: { isPerspectiveCamera: true, isShadowCamera: true } }); await new Promise((z) => setTimeout(z, 20)); assert.equal(ok, null, 'its shadow is not the thing itself');
  r.backend.draw({ object: b, camera: cam }); await p; assert.equal(ok, true);
  assert.equal(backend.calls, 3); assert.equal(Object.prototype.hasOwnProperty.call(backend, 'draw'), false);
});
test('gives up after its time, and does not hold up a renderer it does not know', async () => {
  assert.equal(await whenDrawn({ backend: new Backend() }, [a], 30), false);
  assert.equal(await whenDrawn({}, [a], 30), true);
});
