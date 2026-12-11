import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateTiers, priceFor, decideAccess, membershipActive, isOutletStaff, splitForMembers, previewFromBlocks,
  publicDocLeaksBody, isMembersOnly, MAX_TIERS,
} from '../services/journalist/paywallCore';

const NOW = 1_800_000_000_000;

test('free articles are always readable', () => {
  assert.deepEqual(decideAccess({ access: 'FREE' }, {}), { access: 'FULL', reason: 'FREE' });
  assert.deepEqual(decideAccess({}, {}), { access: 'FULL', reason: 'FREE' });
  assert.equal(isMembersOnly(undefined), false);
});

test('members-only: author, staff, admin, active member read; others get the preview', () => {
  const a = { access: 'SUBSCRIBERS' as const, authorId: 'w1' };
  assert.equal(decideAccess(a, { uid: 'w1' }).reason, 'AUTHOR');
  assert.equal(decideAccess(a, { uid: 's1', isOutletStaff: true }).reason, 'STAFF');
  assert.equal(decideAccess(a, { uid: 'x', isAdmin: true }).reason, 'ADMIN');
  assert.deepEqual(decideAccess(a, {}), { access: 'PREVIEW', reason: 'SIGNED_OUT' });
  assert.deepEqual(decideAccess(a, { uid: 'r1' }), { access: 'PREVIEW', reason: 'NOT_MEMBER' });
  const active = { status: 'ACTIVE' as const, renewsAt: NOW + 1e9, cancelAtPeriodEnd: false };
  assert.deepEqual(decideAccess(a, { uid: 'r1', membership: active }, NOW), { access: 'FULL', reason: 'MEMBER' });
  assert.deepEqual(decideAccess(a, { uid: 'r1', membership: { ...active, status: 'CANCELLED' } }, NOW), { access: 'PREVIEW', reason: 'MEMBERSHIP_ENDED' });
  assert.deepEqual(decideAccess(a, { uid: 'r1', membership: { ...active, status: 'PAUSED' } }, NOW), { access: 'PREVIEW', reason: 'MEMBERSHIP_ENDED' });
  // PAID is gated the same way until paid single issues exist.
  assert.equal(decideAccess({ access: 'PAID', authorId: 'w1' }, { uid: 'r1' }).access, 'PREVIEW');
});

test('a cancelled-at-period-end membership runs to the end of the period', () => {
  assert.equal(membershipActive({ status: 'ACTIVE', cancelAtPeriodEnd: true, renewsAt: NOW + 1000 }, NOW), true);
  assert.equal(membershipActive({ status: 'ACTIVE', cancelAtPeriodEnd: true, renewsAt: NOW - 1000 }, NOW), false);
  assert.equal(membershipActive(null, NOW), false);
});

test('outlet staff = owner or org staff lists', () => {
  const pub = { ownerId: 'o1', orgId: 'org1' };
  const org = { creatorId: 'c1', itAdminUids: ['it1'], staffUids: ['st1'], financeUids: ['f1'] };
  assert.equal(isOutletStaff(pub, org, 'o1'), true);
  assert.equal(isOutletStaff(pub, org, 'c1'), true);
  assert.equal(isOutletStaff(pub, org, 'it1'), true);
  assert.equal(isOutletStaff(pub, org, 'st1'), true);
  assert.equal(isOutletStaff(pub, org, 'f1'), false, 'finance staff are not editorial staff');
  assert.equal(isOutletStaff(pub, org, 'nobody'), false);
  assert.equal(isOutletStaff({ ownerId: 'o1' }, null, 'c1'), false);
  assert.equal(isOutletStaff(pub, org, null), false);
});

test('tier validation: bounds, yearly never above 12x, trial 0-30, max tiers, all problems reported', () => {
  const ok = validateTiers([{ name: 'Member', monthlyCents: 800, annualCents: 8000, trialDays: 7, perks: ['All stories', ' '] }]);
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.tiers[0].monthlyCents, 800);
    assert.equal(ok.tiers[0].annualCents, 8000);
    assert.deepEqual(ok.tiers[0].perks, ['All stories']);
    assert.match(ok.tiers[0].id, /^[a-z0-9_-]{3,32}$/);
  }
  const bad = validateTiers([
    { name: '', monthlyCents: 50 },
    { name: 'Pro', monthlyCents: 1000, annualCents: 20000, trialDays: 45 },
  ]);
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    const fields = bad.problems.map(p => `${p.tier}:${p.field}`);
    assert.ok(fields.includes('0:name'));
    assert.ok(fields.includes('0:monthlyCents'));
    assert.ok(fields.includes('1:annualCents'));
    assert.ok(fields.includes('1:trialDays'));
  }
  const tooMany = validateTiers(Array.from({ length: MAX_TIERS + 1 }, (_, i) => ({ name: `T${i}`, monthlyCents: 500 })));
  assert.equal(tooMany.ok, false);
  assert.equal(validateTiers('nope').ok, false);
  const dup = validateTiers([{ name: 'Same', monthlyCents: 500 }, { name: 'same', monthlyCents: 600 }]);
  assert.equal(dup.ok, false);
});

test('existing tier ids are kept so current members stay on their tier', () => {
  const r = validateTiers([{ id: 'member_core', name: 'Member', monthlyCents: 500 }]);
  assert.ok(r.ok && r.tiers[0].id === 'member_core');
});

test('priceFor never invents a yearly price', () => {
  const t = { id: 'a', name: 'A', monthlyCents: 500, trialDays: 0, perks: [] };
  assert.deepEqual(priceFor(t, 'MONTHLY'), { ok: true, cents: 500, interval: 'month' });
  assert.equal(priceFor(t, 'ANNUAL').ok, false);
  assert.deepEqual(priceFor({ ...t, annualCents: 5000 }, 'ANNUAL'), { ok: true, cents: 5000, interval: 'year' });
  assert.equal(priceFor(undefined, 'MONTHLY').ok, false);
});

test('members publish split keeps no body on the public doc', () => {
  const blocks = [
    { id: '1', type: 'TEXT' as const, content: 'First paragraph of the story.' },
    { id: '2', type: 'IMAGE' as const, content: 'https://x/y.jpg' },
    { id: '3', type: 'TEXT' as const, content: '<b>Second</b> paragraph.' },
    { id: '4', type: 'TEXT' as const, content: 'Third paragraph, members only.' },
  ];
  const { publicFields, privateBody } = splitForMembers({ title: 'T', access: 'SUBSCRIBERS', blocks, bodyText: 'all the text', bodyHtml: '<p>all</p>', draft: { blocks } });
  assert.deepEqual(publicFields.blocks, []);
  assert.equal(publicFields.bodyText, '');
  assert.equal(publicFields.bodyHtml, '');
  assert.equal(publicFields.draft, null);
  assert.equal(publicFields.bodyPrivate, true);
  assert.equal(publicFields.preview, 'First paragraph of the story.\n\nSecond paragraph.');
  assert.ok(!String(publicFields.preview).includes('Third'));
  assert.equal((privateBody.blocks as unknown[]).length, 4);
  assert.equal(privateBody.bodyText, 'all the text');
  assert.equal(publicDocLeaksBody({ access: 'SUBSCRIBERS', ...publicFields }), false);
  assert.equal(publicDocLeaksBody({ access: 'SUBSCRIBERS', blocks, bodyText: 'x' }), true);
  assert.equal(publicDocLeaksBody({ access: 'FREE', blocks, bodyText: 'x' }), false);
});

test('preview is capped', () => {
  const long = 'word '.repeat(400);
  const p = previewFromBlocks([{ id: '1', type: 'TEXT', content: long }]);
  assert.ok(p.length <= 901);
  assert.ok(p.endsWith('…'));
});

test('Stripe subscription states map to membership status', async () => {
  const { membershipStatusFromStripe } = await import('../services/journalist/paywallCore');
  assert.equal(membershipStatusFromStripe({ status: 'active' }, false), 'ACTIVE');
  assert.equal(membershipStatusFromStripe({ status: 'trialing' }, false), 'ACTIVE');
  assert.equal(membershipStatusFromStripe({ status: 'past_due' }, false), 'PAUSED');
  assert.equal(membershipStatusFromStripe({ status: 'unpaid' }, false), 'PAUSED');
  assert.equal(membershipStatusFromStripe({ status: 'canceled' }, false), 'CANCELLED');
  assert.equal(membershipStatusFromStripe({ status: 'active' }, true), 'CANCELLED');
});
