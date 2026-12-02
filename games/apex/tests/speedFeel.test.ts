import test from 'node:test';
import assert from 'node:assert/strict';
import { MPH, speedFeel } from '../src/speedFeel';

const at = (mph: number) => speedFeel(mph / MPH);

test('a crawl has no speed cues', () => {
  const f = at(12);
  assert.equal(f.fx, 0); assert.equal(f.danger, 0); assert.equal(f.fov, 54); assert.equal(f.shake, 0);
});

test('highway speed (65-75 mph) already feels fast: the main cues are more than half on', () => {
  for (const mph of [65, 70, 75]) {
    const f = at(mph);
    assert.ok(f.fx > 0.5 && f.fx < 0.75, `fx ${f.fx.toFixed(2)} at ${mph} mph`);
    assert.ok(f.fov > 64, `fov ${f.fov.toFixed(1)} at ${mph} mph`);
    assert.equal(f.danger, 0, `no danger layer at ${mph} mph`);
  }
});

test('the old curve gave a fifth of the effect at 70 mph; the new one gives three times as much', () => {
  const mps = 70 / MPH, old = Math.min(1, Math.max(0, (mps - 18) / 62));
  assert.ok(old < 0.25, `old ${old.toFixed(2)}`);
  assert.ok(at(70).fx > old * 2.5, `new ${at(70).fx.toFixed(2)}`);
});

test('past 100 mph it should feel dangerous: the danger layer, a wider view, a lower and closer camera, more shake', () => {
  const a = at(80), b = at(130), c = at(170);
  assert.ok(b.danger > 0.3 && c.danger > 0.95, `danger ${b.danger.toFixed(2)} ${c.danger.toFixed(2)}`);
  assert.ok(c.fov > b.fov && b.fov > a.fov, 'the view keeps widening');
  assert.ok(c.camDist < b.camDist && c.camH < b.camH, 'the camera keeps tucking in');
  assert.ok(c.shake > b.shake * 1.5 && b.shake > a.shake, 'the shake builds');
});

test('every cue rises steadily with speed', () => {
  let prev = at(0);
  for (let mph = 5; mph <= 200; mph += 5) {
    const f = at(mph);
    assert.ok(f.fx >= prev.fx && f.fov >= prev.fov && f.wind >= prev.wind && f.camDist <= prev.camDist, `at ${mph} mph`);
    prev = f;
  }
});
