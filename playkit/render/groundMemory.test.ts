import test from 'node:test';
import assert from 'node:assert/strict';
import { GroundMemory } from './groundMemory';

test('a pass stays where it went, wears in with more passes, and touches nothing else', () => {
  const g = new GroundMemory(512);
  g.stroke(10, 5, 40, 5, 0.6, { polish: 0.2 });                                  // over three squares
  const once = g.read(30.1, 5.1)[0]; assert.ok(once > 0.17 && once < 0.23, String(once));
  for (let i = 0; i < 9; i++) g.stroke(10, 5, 40, 5, 0.6, { polish: 0.2 });
  const ten = g.read(30.1, 5.1)[0]; assert.ok(ten > 0.85 && ten < 0.93, String(ten));
  assert.deepEqual(g.read(30.1, 7), [0, 0, 0, 0]); assert.deepEqual(g.read(500, 500), [0, 0, 0, 0]);
  assert.equal(g.stats.squares, 3);
});
test('the border of a square holds its neighbour\'s edge, so filtering shows no seam', () => {
  const g = new GroundMemory(512), px = (g as unknown as { pixels: Uint8Array }).pixels;
  g.stroke(-3, 15.9, 3, 16.1, 1.2, { swept: 1 });
  const at = (cx: number, cz: number, i: number, j: number): number => { const s = (g as unknown as { squares: Map<string, { slot: number }> }).squares.get(cx + ',' + cz)!; return px[(g as unknown as { corner(n: number): number }).corner(s.slot) + (j * 512 + i) * 4 + 1]; };
  for (let i = 1; i <= 12; i++) assert.equal(at(0, 0, i, 65), at(0, 1, i, 1));                     // the row past square (0,0) is the first of (0,1)
  for (let j = 60; j <= 64; j++) assert.equal(at(-1, 0, 65, j), at(0, 0, 1, j));
});
test('fading takes what it is told to and leaves the rest', () => {
  const g = new GroundMemory(512);
  g.stroke(0, 0, 8, 0, 1, { polish: 0.8, swept: 0.8 });
  for (let t = 0; t < 60; t += 0.1) g.update(0.1, { swept: 0.05 });
  const [polish, swept] = g.read(4.1, 0.1); assert.ok(polish > 0.78, String(polish)); assert.ok(swept < 0.1, String(swept));
});
test('far squares that share an index entry, and a full sheet, give up the oldest', () => {
  const g = new GroundMemory(256);                                               // 9 squares, one of them blank
  g.stroke(1, 1, 2, 1, 0.5, { polish: 1 }); g.update(1);
  g.stroke(1 + 16 * 256, 1, 2 + 16 * 256, 1, 0.5, { polish: 1 });
  assert.equal(g.read(1.6, 1.1)[0], 0); assert.ok(g.read(1.6 + 4096, 1.1)[0] > 0.9);
  for (let i = 0; i < 12; i++) { g.update(1); g.stroke(200 + i * 16, 5, 201 + i * 16, 5, 0.5, { polish: 1 }); }
  assert.equal(g.stats.squares, 8); assert.ok(g.read(200.6 + 11 * 16, 5.1)[0] > 0.9);
});
test('a soft edge is still soft after a thousand passes', () => {
  const g = new GroundMemory(512); for (let i = 0; i < 1000; i++) g.stroke(2, 8, 14, 8, 0.1, { swept: 0.13 }, 1.35, true);
  const v = [0.1, 0.4, 0.7, 1, 1.3].map((d) => g.read(8, 8 + d)[1]);
  assert.ok(v[0] > 0.95 && v[1] > v[2] && v[2] > v[3] && v[2] > 0.25 && v[2] < 0.8 && v[4] < 0.1, v.join(' '));
});
