import test from 'node:test';
import assert from 'node:assert/strict';
import { pickField } from '../src/raceFieldPick';

// 16 tarmac rivals spread 700..1000 PI, like the circuit pool
const CARS = Array.from({ length: 16 }, (_, i) => ({ id: 'car' + String(i).padStart(2, '0'), pi: 700 + i * 20 }));
const PI = new Map(CARS.map((c) => [c.id, c.pi]));

test('no seed: the old nearest-PI field', () => {
  const f = pickField(CARS, 5, 840);
  assert.deepEqual([...f].sort(), ['car07', 'car08', 'car09', 'car06', 'car10'].sort());
});

test('a seed repeats; different seeds give different line-ups around the player', () => {
  assert.deepEqual(pickField(CARS, 5, 840, 7), pickField(CARS, 5, 840, 7));
  const lineups = new Set<string>(), used = new Set<string>();
  for (let s = 1; s <= 40; s++) {
    const f = pickField(CARS, 5, 840, s);
    assert.equal(new Set(f).size, 5);
    for (const id of f) { used.add(id); assert.ok(Math.abs(PI.get(id)! - 865) <= 200, id); }   // stays in the band near the player
    lineups.add([...f].sort().join(','));
  }
  console.log('distinct line-ups', lineups.size, 'of 40; cars used', used.size);
  assert.ok(lineups.size >= 15);
  assert.ok(used.size >= 9);
});

test('last race is drawn less; grid order is quick to slow with pair swaps', () => {
  const last = pickField(CARS, 5, 840, 1);
  let withAvoid = 0, without = 0;
  for (let s = 100; s < 200; s++) {
    withAvoid += pickField(CARS, 5, 840, s, last).filter((id) => last.includes(id)).length;
    without += pickField(CARS, 5, 840, s).filter((id) => last.includes(id)).length;
  }
  console.log('repeats of last field: with avoid', withAvoid, 'without', without);
  assert.ok(withAvoid < without * 0.75);
  const f = pickField(CARS, 5, 840, 3), p = f.map((id) => PI.get(id)!);
  // quickest first, then pairs swapped: a, c, b, e, d
  assert.ok(p[0] >= p[2] && p[2] >= p[1] && p[1] >= p[4] && p[4] >= p[3], p.join(" "));
});

test('a short pool repeats cars to fill the grid', () => {
  assert.equal(pickField(CARS.slice(0, 3), 6, 840, 5).length, 6);
});
