import test from 'node:test';
import assert from 'node:assert/strict';
import { LampField, LAMP_SLOTS } from '../src/nightLamps';
import { tunnelImpulse } from '../src/tunnelEcho';

const row = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i * 18, y: 8, z: (i % 2) * 14, r: 1, g: 1, b: 1, range: 30 }));

test('the lamps nearest the car light the road, and none switches on in view', () => {
  const f = new LampField(); f.set('a', row(400));
  let last = new Map<object, number>();
  for (let x = 1000; x < 1200; x += 0.5) {                           // 0.5 m a frame: 70 mph at 60 fps
    const set = f.near(x, 5), now = new Map(set.map((q) => [q.l as object, q.k]));
    assert.ok(set.length > 6 && set.length <= LAMP_SLOTS);
    for (const [l, k] of now) assert.ok(Math.abs(k - (last.get(l) ?? (last.size ? 0 : k))) < 0.12, 'a lamp jumped');
    for (const [l, k] of last) if (!now.has(l)) assert.ok(k < 0.12, 'a lamp went out at once');
    last = now;
  }
});

test('a rebuilt set of lamps replaces the old one', () => {
  const f = new LampField(); f.set('a', row(40)); f.set('b', row(3)); f.set('a', row(5));
  assert.equal(f.count, 8);
  assert.equal(f.near(1e6, 0).length, 0);
});

test('the tunnel echo starts after the direct sound and dies away', () => {
  const rate = 48000, h = tunnelImpulse(rate, 2.6, 7), e = (a: number, b: number) => { let s = 0; for (let i = Math.floor(a * rate); i < b * rate; i++) s += h[i] ** 2; return s; };
  assert.equal(e(0, 0.01), 0);
  assert.ok(e(0.05, 0.3) > 20 * e(1.2, 1.45) && e(1.2, 1.45) > 0);
  assert.ok(h.every(Number.isFinite));
});
