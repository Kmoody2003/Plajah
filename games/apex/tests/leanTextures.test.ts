import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installLeanTextures, leanSize } from '../../../playkit/render/leanTextures';

/** the loader without a browser: hands every request a fresh 2048 px picture when `flush` is called */
function fakeLoader(): { flush(): void; restore(): void } {
  const p = THREE.TextureLoader.prototype as unknown as { load: unknown }, was = p.load, waiting: (() => void)[] = [];
  p.load = function (_u: string, onLoad?: (t: THREE.Texture) => void) {
    const t = new THREE.Texture(); waiting.push(() => { t.image = { width: 2048, height: 1024 } as never; t.needsUpdate = true; onLoad?.(t); }); return t;
  };
  return { flush: () => { for (const f of waiting.splice(0)) f(); }, restore: () => { p.load = was; } };
}

test('the cap keeps the shape and never enlarges', () => {
  assert.deepEqual(leanSize(2048, 1024, 1024), [1024, 512]); assert.deepEqual(leanSize(256, 256, 1024), [256, 256]); assert.deepEqual(leanSize(4096, 1, 1024), [1024, 1]);
});

test('one address is one picture on the chip, made small once; settings stay each texture\'s own', () => {
  const f = fakeLoader(); let shrunk = 0;
  const lean = installLeanTextures({ maxDim: 1024, applies: (u) => u.startsWith('/tex/'), dimFor: (u) => (u.includes('asphalt') ? 2048 : undefined) }, (_i, w, h) => { shrunk++; return { width: w, height: h }; });
  try {
    const L = new THREE.TextureLoader(), got: number[] = [];
    const a = L.load('/tex/steel.png', (t) => got.push((t.image as { width: number }).width)); a.repeat.set(2, 2);
    const early = a.clone();
    const b = new THREE.TextureLoader().setPath('/tex/').load('steel.png'); b.repeat.set(5, 5); b.colorSpace = THREE.SRGBColorSpace;
    const road = L.load('/tex/asphalt.png'), mask = L.load('/region/mask.png'), mask2 = L.load('/region/mask.png');
    f.flush();
    assert.equal(a.source, b.source); assert.equal(shrunk, 1); assert.deepEqual(got, [1024]);
    assert.equal((early.image as { width: number }).width, 1024);
    assert.equal(a.repeat.x, 2); assert.equal(b.repeat.x, 5); assert.notEqual(a.colorSpace, b.colorSpace);
    assert.equal((road.image as { width: number }).width, 2048);
    assert.equal((mask.image as { width: number }).width, 2048); assert.notEqual(mask.source, mask2.source);
    assert.equal(lean.stats.shared, 1); assert.equal(lean.stats.reduced, 1); assert.ok(lean.stats.savedMB > 15);
  } finally { lean.remove(); f.restore(); }
});
