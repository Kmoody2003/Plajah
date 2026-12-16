import test from 'node:test';
import assert from 'node:assert/strict';
import { MPH, SPEED_VIEWS, VIEW_COUNT, VIEW_NAMES, speedFeel } from '../src/speedFeel';

const at = (mph: number, view = 0) => speedFeel(mph / MPH, view);

test('a crawl has no speed cues', () => {
  const f = at(12);
  assert.equal(f.fx, 0); assert.equal(f.danger, 0); assert.equal(f.fov, 54); assert.equal(f.shakeDeg, 0);
});

test('60 mph feels fast (the main cues two-thirds on), 80 really fast, and the danger layer waits until past 78 mph', () => {
  for (const mph of [60, 65, 70, 75]) {
    const f = at(mph);
    assert.ok(f.fx > 0.62 && f.fx < 0.85, `fx ${f.fx.toFixed(2)} at ${mph} mph`);
    assert.ok(f.fov > 67, `fov ${f.fov.toFixed(1)} at ${mph} mph`);
    assert.equal(f.danger, 0, `no danger layer at ${mph} mph`);
  }
  assert.ok(at(80).fx > 0.82, `fx ${at(80).fx.toFixed(2)} at 80 mph`);
});

test('the shake is visible at 70 mph: about a pixel at 720p, not the old 3 mm of camera travel', () => {
  const f = at(70), pxPerDeg = 360 / Math.tan(f.fov * Math.PI / 360) * Math.PI / 180;
  const px = f.shakeDeg * pxPerDeg;
  assert.ok(px > 0.7 && px < 2.5, `${px.toFixed(2)} px`);
});

test('the old curve gave a fifth of the effect at 70 mph; the new one gives three times as much', () => {
  const mps = 70 / MPH, old = Math.min(1, Math.max(0, (mps - 18) / 62));
  assert.ok(old < 0.25, `old ${old.toFixed(2)}`);
  assert.ok(at(70).fx > old * 2.5, `new ${at(70).fx.toFixed(2)}`);
});

test('past 100 mph it should feel dangerous: the danger layer, a wider view, a lower and closer camera, more shake', () => {
  const a = at(80), b = at(110), c = at(140);
  assert.ok(b.danger > 0.3 && c.danger > 0.95, `danger ${b.danger.toFixed(2)} ${c.danger.toFixed(2)}`);
  assert.ok(at(100).fx > 0.97, `main cues full by 100 mph: ${at(100).fx.toFixed(2)}`);
  assert.ok(c.fov > b.fov && b.fov > a.fov, 'the view keeps widening');
  assert.ok(c.camDist < b.camDist && c.camH < b.camH, 'the camera keeps tucking in');
  assert.ok(c.shakeDeg > b.shakeDeg * 1.2 && b.shakeDeg > a.shakeDeg, 'the shake builds');
});

test('every cue rises steadily with speed, in every view', () => {
  for (let v = 0; v < VIEW_COUNT; v++) {
    let prev = at(0, v);
    for (let mph = 5; mph <= 200; mph += 5) {
      const f = at(mph, v);
      assert.ok(f.fx >= prev.fx && f.fov >= prev.fov && f.wind >= prev.wind && f.roar >= prev.roar && f.camDist <= prev.camDist && f.motion >= prev.motion && f.shakeDeg >= prev.shakeDeg, `${VIEW_NAMES[v]} at ${mph} mph`);
      prev = f;
    }
  }
});

test('one tuning row per view, and the in-car views keep their 12-13 fields of view', () => {
  assert.equal(SPEED_VIEWS.length, VIEW_COUNT);
  assert.deepEqual(SPEED_VIEWS.slice(2, 5).map((v) => v.fov0), [66, 74, 78]);
  for (const v of SPEED_VIEWS) assert.ok(v.shutter0 + v.shutterFx <= 0.65, 'motion blur stays under a ~230 degree shutter');
});
