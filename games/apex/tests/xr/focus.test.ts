import test from 'node:test';
import assert from 'node:assert/strict';
import { XrFocusField, focusDetailAt, XR_FOCUS_DEFAULTS } from '../../../../playkit/xr/focus';

const DEG = Math.PI / 180;
const O = { x: 0, y: 0, z: 0 };
const dir = (deg: number) => ({ x: Math.sin(deg * DEG), y: 0, z: -Math.cos(deg * DEG) });
const at = (deg: number, d: number): [number, number, number] => { const v = dir(deg); return [v.x * d, 0, v.z * d]; };

test('detail is full in the middle and only falls with angle', () => {
  assert.equal(focusDetailAt(0), 1);
  assert.equal(focusDetailAt(XR_FOCUS_DEFAULTS.sharpDeg * DEG), 1);
  let last = 1;
  for (let a = 0; a <= 180; a++) { const v = focusDetailAt(a * DEG); assert.ok(v <= last + 1e-9 && v >= XR_FOCUS_DEFAULTS.behindDetail - 1e-9, `${a} deg: ${v}`); last = v; }
  assert.ok(Math.abs(focusDetailAt(XR_FOCUS_DEFAULTS.edgeDeg * DEG) - XR_FOCUS_DEFAULTS.edgeDetail) < 1e-9);
});

test('near things and things that reach into focus stay full', () => {
  const f = new XrFocusField(); f.update(O, dir(0), 0);
  assert.equal(f.detailNow(...at(120, 3)), 1);                       // the seat beside you
  assert.ok(f.detailNow(...at(60, 100)) < 0.6);
  assert.equal(f.detailNow(...at(60, 100), 80), 1);                  // a building whose edge is in the middle of the view
});

test('detail comes up at once and goes down only after the hold', () => {
  const f = new XrFocusField({ leadSec: 0 }); const p = at(90, 200);
  f.update(O, dir(90), 0); assert.equal(f.detail('a', ...p), 1);
  f.update(O, dir(0), 100); assert.equal(f.detail('a', ...p), 1);
  f.update(O, dir(0), 690); assert.equal(f.detail('a', ...p), 1);
  f.update(O, dir(0), 720); assert.ok(f.detail('a', ...p) < 0.5);
  f.update(O, dir(90), 733); assert.equal(f.detail('a', ...p), 1);
});

test('the focus leads a turning head, the right way, and never past the limit', () => {
  const still = new XrFocusField({ leadSec: 0 }), lead = new XrFocusField();
  for (const f of [still, lead]) { f.update(O, dir(0), 0); f.update(O, dir(2), 14); }           // about 143 degrees a second to the right
  const right = at(35, 100), left = at(-35, 100);
  assert.ok(lead.detailNow(...right) > still.detailNow(...right));
  assert.ok(lead.detailNow(...left) < still.detailNow(...left));
  const snap = new XrFocusField(); snap.update(O, dir(0), 0); snap.update(O, dir(45), 14);
  assert.ok(Math.abs(snap.detailNow(...at(45, 100)) - focusDetailAt(XR_FOCUS_DEFAULTS.maxLeadDeg * DEG)) < 1e-9);
});

test('a lost pose keeps the last focus; off means full detail everywhere', () => {
  const f = new XrFocusField(); f.update(O, dir(0), 0);
  const v = f.detailNow(...at(100, 100));
  f.update(O, { x: NaN, y: 0, z: 0 }, 14); f.update({ x: NaN, y: 0, z: 0 }, dir(50), 28);
  assert.equal(f.detailNow(...at(100, 100)), v);
  f.enabled = false; assert.equal(f.detailNow(...at(100, 100)), 1);
});
