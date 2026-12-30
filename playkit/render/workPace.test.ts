import test from 'node:test'; import assert from 'node:assert/strict';
import { MENU_PACE, TimerLine, WorkPace } from './workPace';
test('one allowance for every worker, renewed each frame', () => { const p = new WorkPace(); p.frame(5000, false); assert.equal(p.limit, MENU_PACE.idle); p.spent(MENU_PACE.idle - 1); assert.ok(!p.over); p.spent(2); assert.ok(p.over); p.frame(5016, false); assert.ok(!p.over); });
test('a touch makes it small, a while later it grows again', () => { const p = new WorkPace(); p.touch(1000); assert.equal(p.frame(1500, false), MENU_PACE.active); assert.equal(p.frame(2000, false), MENU_PACE.idle); assert.ok(MENU_PACE.active < MENU_PACE.idle); });
test('behind a cover nothing is held back', () => { const p = new WorkPace(); p.touch(1000); p.frame(1001, true); p.spent(1e6); assert.ok(!p.over); });
test('over the allowance the workers take turns, and none waits for ever', () => {
  const p = new WorkPace(), ran: Record<string, number> = { a: 0, b: 0, c: 0 }; let most = 0;
  for (let f = 0; f < 60; f++) { p.frame(5000 + f * 16, false); let n = 0; for (const w of ['a', 'b', 'c']) if (p.may(w)) { p.spent(50); ran[w]++; n++; } most = Math.max(most, n); }
  assert.ok(most <= 2); assert.ok(ran.b > 5 && ran.c > 5, JSON.stringify(ran));
});
/** timers that fire when told to, on a clock of their own */
function clock() {
  let t = 0, id = 0; const due = new Map<number, () => void>();
  const host = { setTimeout: ((f: () => void, ms = 0) => { id++; if (ms < 100) due.set(id, f); return id; }) as unknown as typeof setTimeout, clearTimeout: ((i: number) => { due.delete(i); }) as unknown as typeof clearTimeout };
  return { host, now: () => t, work: (ms: number) => { t += ms; }, turn: (): void => { for (let n = 0; n < 200 && due.size; n++) { const [i, f] = due.entries().next().value!; due.delete(i); f(); } } };
}
test('short timers share the allowance: one frame does not carry them all, and all of them run, in order', () => {
  const p = new WorkPace(), c = clock(), q = new TimerLine(p, c.host, c.now); p.frame(5000, false); const ran: number[] = [];
  for (let i = 0; i < 12; i++) c.host.setTimeout(() => { c.work(4); ran.push(i); }, 0);
  c.turn(); assert.equal(ran.length, Math.ceil(MENU_PACE.idle / 4)); let frames = 1;
  while (ran.length < 12 && frames < 40) { p.frame(5000 + 16 * frames++, false); q.frame(); c.turn(); }
  assert.deepEqual(ran, Array.from({ length: 12 }, (_, i) => i)); assert.ok(frames <= 5, String(frames));
});
test('when others use the allowance up the first in line still gets its turn, and one that was cleared never runs', () => {
  const p = new WorkPace(), c = clock(), q = new TimerLine(p, c.host, c.now); const ran: string[] = []; p.frame(5000, false); p.spent(99);
  c.host.setTimeout(() => { ran.push('a'); }, 0); const gone = c.host.setTimeout(() => { ran.push('gone'); }, 0); c.turn(); assert.equal(ran.length, 0); c.host.clearTimeout(gone);
  for (let f = 1; f < 5; f++) { p.frame(5000 + f * 16, false); p.spent(99); q.frame(); c.turn(); }
  assert.deepEqual(ran, ['a']);
});
test('with nothing held back a timer is just a timer', () => { const p = new WorkPace(), c = clock(), q = new TimerLine(p, c.host, c.now); let ran = 0; c.host.setTimeout(() => { ran++; }, 0); c.turn(); assert.equal(ran, 1); assert.equal(q.stats.ran, 0); });
