import test from 'node:test'; import assert from 'node:assert/strict';
import { WorkPace } from './workPace';
test('one allowance for every worker, renewed each frame', () => { const p = new WorkPace(); p.frame(5000, false); assert.equal(p.limit, 16); p.spent(10); assert.ok(!p.over); p.spent(7); assert.ok(p.over); p.frame(5016, false); assert.ok(!p.over); });
test('a touch makes it small, a while later it grows again', () => { const p = new WorkPace(); p.touch(1000); assert.equal(p.frame(1500, false), 6); assert.equal(p.frame(2000, false), 16); });
test('behind a cover nothing is held back', () => { const p = new WorkPace(); p.touch(1000); p.frame(1001, true); p.spent(1e6); assert.ok(!p.over); });
test('over the allowance the workers take turns, and none waits for ever', () => {
  const p = new WorkPace(), ran: Record<string, number> = { a: 0, b: 0, c: 0 }; let most = 0;
  for (let f = 0; f < 60; f++) { p.frame(5000 + f * 16, false); let n = 0; for (const w of ['a', 'b', 'c']) if (p.may(w)) { p.spent(50); ran[w]++; n++; } most = Math.max(most, n); }
  assert.ok(most <= 2); assert.ok(ran.b > 5 && ran.c > 5, JSON.stringify(ran));
});
