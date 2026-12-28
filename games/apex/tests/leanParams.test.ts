import test from 'node:test';
import assert from 'node:assert/strict';
import { installLeanAudioParams } from '../../../playkit/audio/leanParams';

function fake() {
  const calls: string[] = [];
  class P { _v = 0; get value() { return this._v; } set value(v: number) { this._v = v; }
    setTargetAtTime(v: number) { calls.push('glide ' + v); return this; } setValueAtTime(v: number) { calls.push('set ' + v); return this; } cancelScheduledValues() { calls.push('cancel'); return this; } }
  const stats = installLeanAudioParams(P as never);
  return { p: new P() as unknown as AudioParam, q: new P() as unknown as AudioParam, calls, stats };
}

test('the same glide again is dropped; a new target, speed or parameter goes through', () => {
  const { p, q, calls, stats } = fake();
  p.setTargetAtTime(0.5, 1, 0.05); p.setTargetAtTime(0.5, 1.02, 0.05); p.setTargetAtTime(0.5002, 1.04, 0.05); assert.equal(calls.length, 1);
  p.setTargetAtTime(0.51, 1.06, 0.05); p.setTargetAtTime(0.51, 1.08, 0.2); q.setTargetAtTime(0.51, 1.08, 0.2); assert.equal(calls.length, 4);
  assert.deepEqual({ ...stats }, { sent: 4, dropped: 2 });
});

test('small steps add up, silence always arrives, and any other change is never lost', () => {
  const { p, calls } = fake();
  for (let i = 0; i <= 100; i++) p.setTargetAtTime(1 + i * 0.0005, i, 0.05);
  assert.ok(calls.length > 20);                                                // compared with what was sent, so a slow slide still moves
  p.setTargetAtTime(1e-9, 200, 0.05); p.setTargetAtTime(0, 201, 0.05); assert.equal(calls.at(-1), 'glide 0');
  p.setValueAtTime(1, 202); p.setTargetAtTime(0, 203, 0.05); assert.equal(calls.at(-1), 'glide 0'); const n = calls.length;
  p.cancelScheduledValues(204); p.setTargetAtTime(0, 205, 0.05); assert.equal(calls.length, n + 2);
  p.value = 1; p.setTargetAtTime(0, 206, 0.05); assert.equal(calls.length, n + 3);
  p.setTargetAtTime(0, 206, 0.05); assert.equal(calls.length, n + 3);
});
