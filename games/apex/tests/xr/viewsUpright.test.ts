import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clear } from '../../../../playkit/xr/pagePainter';

describe('the 180 and 360 views', () => {
  const src = readFileSync(new URL('../../../../playkit/xr/viewModes.ts', import.meta.url), 'utf8');
  // measured with a red sky and a blue ground on WebGPU and WebGL, 2026-12-28: these two lines decide which way up the world is
  it('looks up the surround the way the player looks, not the opposite way', () => { assert.ok(!src.includes('normalLocal.negate()')); });
  it('turns a picture the game drew itself the right way up', () => { assert.ok(src.includes('uOwnPicture')); });
});
describe('panel colours', () => {
  it('only takes a colour with no alpha for clear', () => { assert.equal(clear('rgb(255, 140, 0)'), false); assert.equal(clear('rgba(0, 0, 0, 0)'), true); assert.equal(clear('transparent'), true); assert.equal(clear('rgba(1, 2, 0, 0.5)'), false); });
});
