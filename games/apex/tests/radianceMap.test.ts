import test from 'node:test';
import assert from 'node:assert/strict';
import { RadianceMap, type BandSampler } from '../../../playkit/world/radiance/radianceMap';

// a lighting field with a dark canyon east of x = 100: up 1.6 -> 0.4, down 1.2 -> 0.3, horizon 1.4 -> 0.5
const field: BandSampler = (x, _z, out) => {
  const shade = x > 100;
  const v = shade ? [0.4, 0.3, 0.5] : [1.6, 1.2, 1.4];
  for (let b = 0; b < 3; b++) out.fill(v[b], b * 3, b * 3 + 3);
};

function filled(cx: number, cz: number): RadianceMap {
  const m = new RadianceMap(32, 4, field);
  m.recentre(cx, cz);
  while (m.pending) m.step(64);
  return m;
}

test('cells hold the local ratio and the focus divide is exactly 1 at the focus', () => {
  const m = filled(90, 0);
  m.setFocus(40, 0);
  assert.ok(Math.abs(m.lookup(40, 0, 0) / m.focus[0] - 1) < 1e-6);
  assert.ok(Math.abs(m.lookup(130, 0, 0) - 0.4) < 1e-6);
  assert.ok(Math.abs(m.lookup(130, 0, 1) / m.focus[1] - 0.25) < 1e-6);        // the canyon reads at a quarter of the sunlit focus
});

test('nearest cells first and a per-frame budget', () => {
  const m = new RadianceMap(32, 4, field);
  m.recentre(0, 0);
  assert.equal(m.pending, 32 * 32);
  assert.equal(m.step(10), 10);
  assert.ok(Math.abs(m.lookup(2, 2, 0) - 1.6) < 1e-6);                            // the centre cell is already sampled
  assert.equal(m.lookup(-60, -60, 0), 1);                                         // a far corner is still neutral
});

test('moving the window keeps cells it still owns and only re-samples the new strip', () => {
  const m = filled(0, 0);
  m.recentre(5, 0);                                                               // under an eighth of the window: no move
  assert.equal(m.pending, 0);
  m.recentre(20, 0);                                                              // 5 cells east
  assert.equal(m.pending, 5 * 32);
  while (m.pending) m.step(64);
  assert.ok(Math.abs(m.lookup(70, 0, 0) - 1.6) < 1e-6);
});

test('invalidate re-samples every cell but keeps old values until each is replaced', () => {
  let k = 1;
  const m = new RadianceMap(16, 4, (_x, _z, out) => out.fill(k));
  m.recentre(0, 0);
  while (m.pending) m.step(256);
  k = 0.5;
  m.invalidate();
  assert.equal(m.pending, 16 * 16);
  m.step(1);
  let old = 0;
  for (let i = 0; i < 16 * 16; i++) if (m.data[i * 4] === 1) old++;
  assert.equal(old, 16 * 16 - 1);
});
