import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { autoComplete, budgetRollup, defaultRunOfShow, defaultScale, newWorkspace, readiness, resolveFacts, syncPlanBudget, templateTasks, type SourceFacts } from '../services/eventWorkspace/model';
import { withMember, withoutMember } from '../services/eventWorkspace/store';

const DAY = 86400_000;
const NOW = Date.UTC(2027, 0, 1, 12);
const EVENT = NOW + 120 * DAY;

describe('event workspace', () => {
  test('scale follows type and size', () => {
    assert.equal(defaultScale('BIRTHDAY', 30), 'PERSONAL');
    assert.equal(defaultScale('BIRTHDAY', 120), 'PROFESSIONAL');
    assert.equal(defaultScale('WEDDING', 40), 'PROFESSIONAL');
  });
  test('personal and professional templates differ and are anchored to the date', () => {
    const p = templateTasks('PERSONAL', 'BIRTHDAY', EVENT), pro = templateTasks('PROFESSIONAL', 'WEDDING', EVENT);
    assert.ok(p.length < pro.length);
    assert.ok(pro.some(t => t.auto === 'CONTRACTS_SIGNED') && !p.some(t => t.auto === 'CONTRACTS_SIGNED'));
    const invite = p.find(t => t.auto === 'INVITE_SENT')!;
    assert.equal(invite.dueAt, EVENT - 4 * 7 * DAY);
    assert.ok(pro.some(t => /Dance floor/i.test(t.title)), 'event-type musts become tasks');
  });
  test('facts resolve from tickets › invitation › workspace', () => {
    const ws = { ...newWorkspace('u1', { title: 'Gala', type: 'GALA', startsAt: EVENT }, NOW), id: 'w' };
    const src: SourceFacts = { evite: { startsAt: EVENT + DAY, venueName: 'Hall A', headcount: 40 }, tickets: { startsAt: EVENT + 2 * DAY, venueName: 'Ballroom', sold: 60, capacity: 200 } };
    const f = resolveFacts(ws, src);
    assert.equal(f.startsAt, EVENT + 2 * DAY); assert.equal(f.venueName, 'Ballroom'); assert.equal(f.confirmed, 100); assert.equal(f.capacity, 200);
    assert.equal(resolveFacts(ws, {}).startsAt, EVENT);
  });
  test('tasks tick themselves from the linked systems', () => {
    const ws = { ...newWorkspace('u1', { title: 'Wedding', type: 'WEDDING', startsAt: EVENT }, NOW), id: 'w', planIds: ['p1'], budgetTargetCents: 5_000_000 };
    const src: SourceFacts = { evite: { status: 'live', venueName: 'The Grand', headcount: 120 }, plan: { guestCount: 150, seats: 150, checksPass: true, approved: true, quotesSent: 3, estimateCents: 1_600_000, seatedGuests: 120 } };
    const done = autoComplete(ws.tasks, ws, src, NOW).filter(t => t.done).map(t => t.auto);
    for (const r of ['INVITE_SENT', 'VENUE_SET', 'BUDGET_SET', 'PLAN_CREATED', 'PLAN_APPROVED', 'PLAN_CHECKS_PASS', 'QUOTES_SENT', 'SEATING_DONE'] as const) assert.ok(done.includes(r), r);
    assert.ok(!done.includes('HEADCOUNT_FINAL'), 'final headcount only within two weeks of the event');
    assert.ok(!done.includes('CONTRACTS_SIGNED'));
  });
  test('budget rollup: committed uses contracts, next payment due, over budget', () => {
    const ws = { ...newWorkspace('u1', { title: 'G', type: 'GALA' }, NOW), id: 'w', budgetTargetCents: 1_000_000, budget: [
      { id: 'a', category: 'Venue', label: 'Ballroom', estimateCents: 600_000, contractCents: 650_000, paidCents: 200_000, dueAt: NOW + 10 * DAY },
      { id: 'b', category: 'Catering', label: 'Dinner', estimateCents: 500_000, paidCents: 0, dueAt: NOW + 30 * DAY },
    ] };
    const r = budgetRollup(ws, NOW);
    assert.equal(r.contractCents, 1_150_000); assert.equal(r.paidCents, 200_000); assert.equal(r.dueCents, 950_000); assert.equal(r.overBy, 150_000);
    assert.equal(r.nextDue!.id, 'a');
    const synced = syncPlanBudget({ ...ws, budget: [...ws.budget, { id: 'plan-materials', category: 'Rentals & décor', label: 'x', estimateCents: 1, paidCents: 5000, fromPlan: true }] }, 1_234_500);
    assert.equal(synced.filter(l => l.fromPlan).length, 1);
    assert.equal(synced[0].estimateCents, 1_234_500); assert.equal(synced[0].paidCents, 5000, 'payments survive a plan re-sync');
  });
  test('readiness lists what is missing and scores progress', () => {
    const empty = { ...newWorkspace('u1', { title: 'X', type: 'WEDDING' }, NOW), id: 'w' };
    const r = readiness(empty, {}, NOW);
    for (const m of ['Set the date', 'Choose the venue', 'Create the invitation or ticket page', 'Create the floor plan', 'Set a budget', 'No signed contracts yet']) assert.ok(r.missing.some(x => x.label === m), m);
    const full = { ...empty, startsAt: EVENT, venue: { name: 'Hall' }, links: { eviteId: 'e' }, planIds: ['p'], budgetTargetCents: 1, contracts: [{ id: 'c', envelopeId: 'e', title: 'Venue', party: 'Hall', status: 'COMPLETED' as const, updatedAt: NOW }] };
    const r2 = readiness({ ...full, tasks: full.tasks.map(t => ({ ...t, done: true })) }, { plan: { guestCount: 100, seats: 100, checksPass: true, approved: true, quotesSent: 1, estimateCents: 0, seatedGuests: 0 } }, NOW);
    assert.equal(r2.missing.length, 0); assert.equal(r2.score, 100); assert.equal(r2.daysToGo, 120);
  });
  test('run of show anchors to the start time per event type', () => {
    const ros = defaultRunOfShow('WEDDING', EVENT);
    assert.ok(ros[0].at < EVENT && ros.some(r => r.at === EVENT));
    assert.ok(ros.some(r => /first dance/i.test(r.what)));
    assert.deepEqual(defaultRunOfShow('BIRTHDAY'), []);
  });
  test('membership: one owner, never removable', () => {
    const ws = { ...newWorkspace('owner', { title: 'X', type: 'GALA' }, NOW), id: 'w' };
    const w2 = withMember(ws, 'p1', 'PLANNER');
    assert.deepEqual(w2.memberUids, ['owner', 'p1']);
    assert.throws(() => withMember(ws, 'x', 'OWNER'));
    assert.throws(() => withoutMember(w2, 'owner'));
    assert.deepEqual(withoutMember(w2, 'p1').memberUids, ['owner']);
  });
});
