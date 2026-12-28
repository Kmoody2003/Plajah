import { test as it } from 'node:test'; import assert from 'node:assert/strict';
const describe = (_n: string, f: () => void): void => f();
import { createTexturePace } from './texturePace';
const scene = () => {
  let now = 0; const done = new Map<object, { initialized?: boolean }>();
  const textures = { get: (t: object) => { let d = done.get(t); if (!d) done.set(t, d = {}); return d; }, updateTexture(t: object) { this.get(t).initialized = true; now += 5; } };
  const pace = createTexturePace({ _textures: textures }, () => now);
  const tex = (o: object = {}) => ({ version: 1, ...o });
  const ro = (...ts: object[]) => ({ getBindings: () => [{ bindings: ts.map((texture) => ({ isSampledTexture: true, texture })) }] });
  return { pace, tex, ro, count: () => [...done.values()].filter((d) => d.initialized).length };
};
describe('texturePace', () => {
  it('uploads what the frame has room for and holds the object until it has the rest', () => {
    const s = scene(); s.pace.budgetMs = 8; const o = s.ro(s.tex(), s.tex(), s.tex());
    assert.equal(s.pace.waits(o, 1), true); assert.equal(s.count(), 2);
    assert.equal(s.pace.waits(o, 1), true); assert.equal(s.count(), 2);
    assert.equal(s.pace.waits(o, 2), false); assert.equal(s.count(), 3);
  });
  it('never holds for a picture that is not loaded, or for a render target', () => {
    const s = scene(); s.pace.budgetMs = 0;
    assert.equal(s.pace.waits(s.ro(s.tex({ version: 0 }), s.tex({ isRenderTargetTexture: true })), 1), false);
  });
  it('does nothing without a limit', () => { const s = scene(); assert.equal(s.pace.waits(s.ro(s.tex()), 1), false); assert.equal(s.count(), 0); });
});
