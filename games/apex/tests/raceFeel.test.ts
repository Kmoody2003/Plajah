import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultLaps, lapInfoFromBrief, lapsFor, saveLaps, savedLaps } from '../src/raceLaps';
import { RoadHaptics, type WheelSample } from '../src/roadHaptics';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};

test('long courses default to 2 laps, short ones to 3, one-lap and point-to-point to 1', () => {
  assert.equal(defaultLaps(lapInfoFromBrief('9.8 km  ·  switchback climb  ·  tunnel', true)), 2);
  assert.equal(defaultLaps(lapInfoFromBrief('11 km  ·  gravel and forest trail', true)), 2);
  assert.equal(defaultLaps(lapInfoFromBrief('4.2 km  ·  13 corners  ·  clockwise', true)), 3);
  assert.equal(defaultLaps(lapInfoFromBrief('23 km  ·  one lap  ·  clockwise', true)), 1);
  assert.equal(defaultLaps(lapInfoFromBrief('10.4 km  ·  one lap', true)), 1);
  assert.equal(defaultLaps(lapInfoFromBrief('11 km  ·  gravel', false)), 1);
});

test("the player's lap choice wins and is kept per circuit", () => {
  const st = mem();
  const info = lapInfoFromBrief('9.8 km', true);
  assert.equal(lapsFor('cliff', info, st), 2);
  saveLaps('cliff', 5, st);
  assert.equal(savedLaps('cliff', st), 5);
  assert.equal(lapsFor('cliff', info, st), 5);
  assert.equal(lapsFor('other', info, st), 2);
  saveLaps('cliff', 99, st);                          // out of range clears it
  assert.equal(savedLaps('cliff', st), null);
});

const flat = (y = 0, surf: WheelSample['surf'] = 'asphalt'): WheelSample[] => [0, 1, 2, 3].map(() => ({ y, surf }));

test('smooth asphalt is quiet; a kerb step thumps', () => {
  const h = new RoadHaptics();
  for (let i = 0; i < 30; i++) assert.equal(h.step(1 / 60, flat(), 25, false, false), null);
  const w = flat(); w[0].y = 0.08; w[1].y = 0.08;      // the front tyres ride up an 8 cm kerb
  const r = h.step(1 / 60, w, 25, false, false);
  assert.ok(r && r.weak > 0.4, 'front kerb hit on the light motor');
});

test('gravel hums more with speed', () => {
  const slow = new RoadHaptics(), fast = new RoadHaptics();
  let a = 0, b = 0;
  for (let i = 0; i < 20; i++) { a = Math.max(a, slow.step(1 / 60, flat(0, 'gravel'), 4, false, false)?.weak ?? 0); b = Math.max(b, fast.step(1 / 60, flat(0, 'gravel'), 30, false, false)?.weak ?? 0); }
  assert.ok(a > 0 && b > a);
});

test('a rail crossing is four clunks: two rails under each axle, timed by speed', () => {
  const h = new RoadHaptics();
  const v = 15, dt = 1 / 240;
  h.step(dt, flat(), v, false, false);
  let hits = 0, first = -1, last = -1;
  for (let i = 0; i < 240; i++) {
    const r = h.step(dt, flat(), v, false, i >= 1 && i < 60);
    if (r && r.ms === 70 && (r.strong > 0.3 || r.weak > 0.3)) { hits++; if (first < 0) first = i; last = i; }
  }
  assert.equal(hits, 4);
  const span = (last - first) * dt;
  assert.ok(Math.abs(span - (3.07 + 1.435) / v) < 0.02, `span ${span}`);
});

test('landing after a jump is one hard hit; intensity 0 silences it', () => {
  const h = new RoadHaptics();
  h.step(1 / 60, [], 20, true, false);
  const r = h.step(1 / 60, flat(), 20, false, false);
  assert.ok(r && r.strong > 0.5);
  const off = new RoadHaptics(); off.intensity = 0;
  off.step(1 / 60, [], 20, true, false);
  assert.equal(off.step(1 / 60, flat(), 20, false, false), null);
});
