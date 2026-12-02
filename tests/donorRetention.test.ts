import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRetention, pastoralMoves, addDaysIso, giftsFromLedger, type RetentionGift } from '../services/donorRetentionCore';

const asOf = '2026-11-30';
const g = (personId: string, date: string, amount: number, extra: Partial<RetentionGift> = {}): RetentionGift => ({ personId, date, amount, ...extra });
const monthly = (personId: string, from: string, months: number, amount: number, recurring = true) =>
  Array.from({ length: months }, (_, i) => g(personId, addDaysIso(from, i * 30), amount, { recurring }));

const people = ['loyal', 'upgr', 'down', 'lost1', 'new1', 'new2', 'recap', 'rec', 'recmiss', 'overdue', 'absent', 'first'].map(id => ({ id, name: id.toUpperCase() }));

function sample(): RetentionGift[] {
  return [
    // Loyal: gave in each of the last three windows.
    g('loyal', '2024-03-01', 300), g('loyal', '2025-03-01', 300), g('loyal', '2026-03-01', 300),
    // Upgraded and downgraded.
    g('upgr', '2025-05-01', 100), g('upgr', '2026-05-01', 400),
    g('down', '2025-05-01', 1000), g('down', '2026-05-01', 200),
    // Lost: gave in the prior window only.
    g('lost1', '2025-02-01', 250),
    // New last window, retained (new1) and not retained (new2).
    g('new1', '2025-06-01', 50), g('new1', '2026-06-01', 60),
    g('new2', '2025-07-01', 75),
    // Recaptured: gave long ago, skipped the prior window, gave this one.
    g('recap', '2023-01-15', 500), g('recap', '2026-04-01', 500),
    // Monthly on schedule, and monthly that stopped.
    ...monthly('rec', '2025-12-15', 12, 50),
    ...monthly('recmiss', '2026-01-10', 7, 40),
    // Overdue against their own rhythm: every ~30 days, then nothing for 120.
    ...monthly('overdue', '2025-12-01', 8, 25, false),
    // Gives, but stopped attending.
    g('absent', '2026-09-01', 100), g('absent', '2026-10-15', 100), g('absent', '2025-11-20', 100),
    // First gift 3 days ago.
    g('first', '2026-11-27', 40),
    // Noise that must be ignored.
    g('loyal', '2026-06-01', 999, { status: 'VOID' }), { amount: 20, date: '2026-10-01', anonymous: true },
  ];
}

test('FEP retention, new/repeat retention, recapture and the growth-in-giving waterfall add up', () => {
  const r = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'nonprofit', people });
  // Prior window (2024-11-30, 2025-11-30]: loyal, upgr, down, lost1, new1, new2, absent = 7
  assert.equal(r.givers.prior, 7);
  assert.equal(r.givers.retained, 5); // loyal, upgr, down, new1, absent
  assert.equal(Math.round((r.retention || 0) * 100), 71);
  assert.equal(r.newRetention, 2 / 3); // new1 and absent kept, new2 not (absent's first gift was in the prior window too)
  assert.equal(r.givers.recaptured, 1);
  const w = r.waterfall;
  assert.equal(Math.round((w.prior + w.upgrades - w.downgrades - w.lost + w.newGivers + w.recaptured) * 100), Math.round(w.current * 100));
  assert.ok(r.story.length >= 3);
});

test('segments: monthly missed, overdue, recaptured, upgraded, loyal, first gift', () => {
  const r = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'nonprofit', people });
  const seg = Object.fromEntries(r.profiles.map(p => [p.personId, p.segment]));
  assert.equal(seg.rec, 'RECURRING');
  assert.equal(seg.recmiss, 'RECURRING_MISSED');
  assert.equal(seg.overdue, 'AT_RISK');
  assert.equal(seg.recap, 'RECAPTURED');
  assert.equal(seg.upgr, 'UPGRADED');
  assert.equal(seg.down, 'DOWNGRADED');
  assert.equal(seg.loyal, 'LOYAL');
  assert.equal(seg.first, 'FIRST_GIFT');
  assert.equal(seg.lost1, 'LAPSED');
  assert.ok(!r.profiles.some(p => p.name === 'Unknown giver'));
});

test('attendance drop flags a congregation household before giving stops, with no amounts for pastors', () => {
  const attendance = ['2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27', '2026-10-04'].map(date => ({ personId: 'absent', date }));
  const r = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'faith', people, attendance });
  const absent = r.profiles.find(p => p.personId === 'absent')!;
  assert.equal(absent.attendanceDrop, true);
  assert.equal(absent.segment, 'AT_RISK');
  const care = pastoralMoves(r.moves);
  const m = care.find(x => x.personId === 'absent')!;
  assert.equal(m.kind, 'CHECK_IN');
  assert.ok(care.every(x => x.valueAtStake === 0 && !/\$\d/.test(x.why + x.title + x.how)));
  assert.ok(!care.some(x => x.kind === 'RECURRING_RESCUE'));
});

test('moves: one per giver, thank first-timers within 48h, rescue monthly gifts, done work stays quiet', () => {
  const r = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'nonprofit', people });
  const keys = r.moves.map(m => m.key);
  assert.equal(new Set(keys).size, keys.length);
  const first = r.moves.find(m => m.personId === 'first')!;
  assert.equal(first.kind, 'THANK_FIRST');
  assert.equal(first.dueBy, '2026-11-29');
  assert.equal(r.moves.find(m => m.personId === 'recmiss')?.kind, 'RECURRING_RESCUE');
  const done = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'nonprofit', people, touches: { 'THANK_FIRST:p:first': Date.UTC(2026, 10, 29) } });
  assert.ok(!done.moves.some(m => m.personId === 'first' && m.kind === 'THANK_FIRST'));
  const later = analyzeRetention({ gifts: sample(), asOf, unit: 'person', mode: 'nonprofit', people, touches: { 'THANK_FIRST:p:first': Date.UTC(2026, 0, 1) } });
  assert.ok(later.moves.some(m => m.personId === 'first'));
});

test('households: two spouses giving separately count as one retained household', () => {
  const ppl = [{ id: 'a', name: 'Ann', householdId: 'h' }, { id: 'b', name: 'Bob', householdId: 'h' }];
  const gifts = [g('a', '2025-03-01', 100), g('b', '2026-03-01', 100)];
  const hh = analyzeRetention({ gifts, asOf, unit: 'household', people: ppl, householdNames: { h: 'The Smiths' } });
  assert.equal(hh.givers.prior, 1); assert.equal(hh.givers.retained, 1);
  assert.equal(hh.profiles[0].name, 'The Smiths');
  const pp = analyzeRetention({ gifts, asOf, unit: 'person', people: ppl });
  assert.equal(pp.givers.retained, 0);
});

test('cohorts, LYBUNT/SYBUNT, second-gift window and the ledger adapter', () => {
  const r = analyzeRetention({ gifts: sample(), asOf, unit: 'person', people });
  const c2025 = r.cohorts.find(c => c.year === 2025)!;
  assert.equal(c2025.pct[0], 1);
  assert.ok(r.calendar.lybunt >= 2); // lost1, new2 gave in 2025 but not 2026
  assert.ok(r.calendar.sybunt >= 0);
  assert.ok(r.secondGift.eligible >= 1);
  const rows = giftsFromLedger([{ personId: 'x', amount: 10, date: '2026-01-01', status: 'POSTED', stripeSubscriptionId: 'sub_1' }]);
  assert.equal(rows[0].recurring, true);
  assert.equal(analyzeRetention({ gifts: [], asOf }).retention, null);
});
