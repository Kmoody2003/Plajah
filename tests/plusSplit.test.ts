// tests/plusSplit.test.ts — a Plajah+ charge backing several creators pays only those who can be paid now; Plajah holds nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPlusSplit, parsePlusSplitPlan } from '../services/payments/plusSplit';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('everyone payable: the share splits evenly, to the cent', () => {
  const p = planPlusSplit(['a', 'b', 'c'], ['yes', 'yes', 'yes'], 1000, 1599);
  assert.deepEqual(p.parts.map(x => x.shareCents), [334, 333, 333]);
  assert.equal(sum(p.parts.map(x => x.grossCents)), 1599);
  assert.deepEqual(p.dropped, []);
  assert.equal(p.refundCents, 0);
});

test('a creator who can’t be paid is left out; the others get the whole share', () => {
  const p = planPlusSplit(['a', 'b', 'c'], ['yes', 'no', 'yes'], 1000, 1599);
  assert.deepEqual(p.parts.map(x => [x.uid, x.index, x.shareCents]), [['a', 0, 500], ['c', 2, 500]]);
  assert.equal(sum(p.parts.map(x => x.grossCents)), 1599, 'the whole charge is still accounted for');
  assert.deepEqual(p.dropped, ['b']);
  assert.equal(p.refundCents, 0, 'nothing is kept by Plajah or held');
});

test('nobody payable: the creator share is refunded to the member', () => {
  const p = planPlusSplit(['a', 'b'], ['no', 'no'], 599, 999);
  assert.deepEqual(p.parts, []);
  assert.deepEqual(p.dropped, ['a', 'b']);
  assert.equal(p.refundCents, 599);
});

test('a failed check keeps the creator in (an outage never takes their share)', () => {
  const p = planPlusSplit(['a', 'b'], ['unknown', 'yes'], 600, 999);
  assert.deepEqual(p.parts.map(x => x.uid), ['a', 'b']);
  assert.deepEqual(p.dropped, []);
});

test('sale ids stay on the member’s original pick order', () => {
  const p = planPlusSplit(['a', 'b', 'c', 'd', 'e'], ['no', 'yes', 'no', 'yes', 'yes'], 1500, 2999);
  assert.deepEqual(p.parts.map(x => x.index), [1, 3, 4]);
});

test('the stored decision round-trips, and junk is rejected', () => {
  const p = planPlusSplit(['a', 'b'], ['yes', 'no'], 600, 999);
  assert.deepEqual(parsePlusSplitPlan(JSON.stringify(p)), p);
  assert.equal(parsePlusSplitPlan('not json'), null);
  assert.equal(parsePlusSplitPlan(undefined), null);
  assert.deepEqual(parsePlusSplitPlan({ parts: [{ uid: 'a', index: 'x' }], dropped: [] })?.parts, []);
});
