import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPollVote,
  calculateBackstageSplit,
  computeBackstageMetrics,
  escapeCsvCell,
  formatMembersCsv,
  getSeatAvailability,
  hasAnyAnnualOption,
  isPostVisibleToViewer,
  resolveTierBillingPrice,
  resolveWelcomeNote,
  tallyPollResults,
} from '../services/sanctuary/backstagePricing';
import type { BackstageMembership, BackstagePoll, BackstageTier } from '../services/sanctuary/backstageTypes';

test('calculateBackstageSplit computes exact 5% standard split on $15.00', () => {
  const sp = calculateBackstageSplit(15, false, 'Nova');
  assert.equal(sp.grossCents, 1500);
  assert.equal(sp.feePct, 5);
  assert.equal(sp.platformFeeCents, 75);
  assert.equal(sp.processingCents, 74);
  assert.equal(sp.creatorCents, 1351);
  assert.equal(sp.applicationFeeCents, 149);
  assert.equal(sp.applicationFeePercent, 9.93);
  assert.equal(sp.summaryLine, '$15.00 → Nova $13.51 · Plajah 5% $0.75 · Est. card fee ~$0.74');
});

test('calculateBackstageSplit computes exact 0% Plajah+ split on $15.00', () => {
  const sp = calculateBackstageSplit(15, true, 'Nova');
  assert.equal(sp.grossCents, 1500);
  assert.equal(sp.feePct, 0);
  assert.equal(sp.platformFeeCents, 0);
  assert.equal(sp.processingCents, 74);
  assert.equal(sp.creatorCents, 1426);
  assert.equal(sp.applicationFeeCents, 74);
  assert.equal(sp.applicationFeePercent, 4.93);
  assert.equal(sp.summaryLine, '$15.00 → Nova $14.26 · 0% Plajah fee with Plajah+ · Est. card fee ~$0.74');
});

test('calculateBackstageSplit parts always sum to gross across prices', () => {
  for (const dollars of [0, 1, 5, 12.5, 15, 50, 150, 500]) {
    for (const hasPlus of [false, true]) {
      const sp = calculateBackstageSplit(dollars, hasPlus, 'Creator');
      assert.equal(sp.platformFeeCents + sp.processingCents + sp.creatorCents, sp.grossCents);
      assert.ok(sp.creatorCents >= 0);
      assert.ok(sp.applicationFeePercent >= 0 && sp.applicationFeePercent <= 100);
    }
  }
});

test('resolveTierBillingPrice preserves exact creator-set annualPrice and never fabricates a 10% discount', () => {
  const withAnnual = resolveTierBillingPrice({ price: 15, annualPrice: 150 }, 'ANNUAL');
  assert.equal(withAnnual.valid, true);
  assert.equal(withAnnual.amountDollars, 150);
  assert.equal(withAnnual.amountCents, 15000);
  assert.equal(withAnnual.annualSavingsDollars, 30);
  assert.equal(withAnnual.annualSavingsPct, 17);
  assert.equal(withAnnual.equivalentMonthly, 12.5);

  // Without annualPrice, annual must NOT silently return 15 * 12 * 0.9 = 162
  const withoutAnnual = resolveTierBillingPrice({ price: 15, annualPrice: undefined }, 'ANNUAL');
  assert.equal(withoutAnnual.valid, false);
  assert.equal(withoutAnnual.amountCents, 0);

  const zeroAnnual = resolveTierBillingPrice({ price: 15, annualPrice: 0 }, 'ANNUAL');
  assert.equal(zeroAnnual.valid, false);

  const monthly = resolveTierBillingPrice({ price: 15 }, 'MONTHLY');
  assert.equal(monthly.valid, true);
  assert.equal(monthly.amountCents, 1500);
});

test('hasAnyAnnualOption ignores archived or zero-annual tiers', () => {
  assert.equal(hasAnyAnnualOption([{ price: 15, isActive: true }]), false);
  assert.equal(hasAnyAnnualOption([{ price: 15, annualPrice: 150, isActive: true, archived: true }]), false);
  assert.equal(hasAnyAnnualOption([{ price: 15, annualPrice: 150, isActive: true, archived: false }]), true);
});

test('getSeatAvailability handles unlimited, partially taken, and sold-out tiers', () => {
  const unlimited = getSeatAvailability({ memberCount: 40 });
  assert.equal(unlimited.limited, false);
  assert.equal(unlimited.soldOut, false);
  assert.equal(unlimited.label, null);

  const open = getSeatAvailability({ limitedSeats: 150, memberCount: 107 });
  assert.equal(open.limited, true);
  assert.equal(open.remaining, 43);
  assert.equal(open.soldOut, false);
  assert.equal(open.label, '43 of 150 seats left');

  const full = getSeatAvailability({ limitedSeats: 150, memberCount: 150 });
  assert.equal(full.remaining, 0);
  assert.equal(full.soldOut, true);
  assert.equal(full.label, 'Sold out');

  const over = getSeatAvailability({ limitedSeats: 50, memberCount: 55 });
  assert.equal(over.remaining, 0);
  assert.equal(over.soldOut, true);
});

test('poll voting and tallyPollResults stay idempotent and support vote switching', () => {
  const basePoll: BackstagePoll = {
    question: 'Vinyl colour?',
    options: [
      { id: 'smoke', label: 'Smoke clear', votes: 2 },
      { id: 'red', label: 'Oxblood red', votes: 1 },
      { id: 'black', label: 'Classic black', votes: 1 },
    ],
    voterChoices: { u1: 'smoke', u2: 'smoke', u3: 'red', u4: 'black' },
  };

  const t1 = tallyPollResults(basePoll, 'u1');
  assert.equal(t1.totalVotes, 4);
  assert.equal(t1.viewerOptionId, 'smoke');
  assert.equal(t1.options[0].pct, 50);
  assert.equal(t1.options[0].isViewerChoice, true);

  // Voting same option twice is a no-op
  const same = applyPollVote(basePoll, 'u1', 'smoke');
  assert.equal(tallyPollResults(same, 'u1').totalVotes, 4);

  // Switching u1 from smoke -> red updates both counts cleanly
  const switched = applyPollVote(basePoll, 'u1', 'red');
  const t2 = tallyPollResults(switched, 'u1');
  assert.equal(t2.totalVotes, 4);
  assert.equal(t2.viewerOptionId, 'red');
  assert.equal(t2.options.find(o => o.id === 'smoke')?.votes, 1);
  assert.equal(t2.options.find(o => o.id === 'red')?.votes, 2);

  // New voter u5 adds a vote
  const added = applyPollVote(switched, 'u5', 'black');
  assert.equal(tallyPollResults(added, 'u5').totalVotes, 5);
});

test('resolveWelcomeNote prioritizes per-tier welcome note and formats tokens', () => {
  const note = resolveWelcomeNote(
    { welcomeNote: '{first name}, welcome to Studio Pass ({name})!' },
    { welcomeMessage: 'Fallback welcome' },
    'Maya Jackson',
  );
  assert.equal(note, 'Maya, welcome to Studio Pass (Maya Jackson)!');

  const fallback = resolveWelcomeNote({}, { welcomeMessage: 'Hey {first name}, glad you are here.' }, 'Dre Robinson');
  assert.equal(fallback, 'Hey Dre, glad you are here.');
});

test('isPostVisibleToViewer respects DRAFT and SCHEDULED visibility', () => {
  const now = 1_750_000_000_000;
  assert.equal(isPostVisibleToViewer({ status: 'DRAFT' }, now, false), false);
  assert.equal(isPostVisibleToViewer({ status: 'DRAFT' }, now, true), true);
  assert.equal(isPostVisibleToViewer({ status: 'SCHEDULED', scheduledAt: now + 60_000 }, now, false), false);
  assert.equal(isPostVisibleToViewer({ status: 'SCHEDULED', scheduledAt: now - 1000 }, now, false), true);
  assert.equal(isPostVisibleToViewer({ status: 'PUBLISHED' }, now, false), true);
});

test('computeBackstageMetrics calculates MRR, Plajah+ net, churn, and tier shares', () => {
  const now = Date.UTC(2026, 11, 8);
  const tiers: BackstageTier[] = [
    {
      id: 't_free', creatorId: 'c1', name: 'Free', description: '', price: 0, color: '#64748B',
      iconEmoji: '✨', benefits: ['Public posts'], hasPrivateChat: false, hasMemberBadge: false,
      memberCount: 1, isActive: true, sortOrder: 0, createdAt: now - 90 * 86_400_000,
    },
    {
      id: 't_studio', creatorId: 'c1', name: 'Studio Pass', description: '', price: 15, annualPrice: 150,
      color: '#D40055', iconEmoji: '🎛️', benefits: ['BTS video', 'Livestream'], hasPrivateChat: true,
      hasMemberBadge: true, memberCount: 2, isActive: true, sortOrder: 1, createdAt: now - 90 * 86_400_000,
    },
    {
      id: 't_exec', creatorId: 'c1', name: 'Executive Producer', description: '', price: 50, limitedSeats: 150,
      color: '#FF8C00', iconEmoji: '👑', benefits: ['Signed vinyl'], hasPrivateChat: true,
      hasMemberBadge: true, memberCount: 1, isActive: true, sortOrder: 2, createdAt: now - 90 * 86_400_000,
    },
  ];

  const members: BackstageMembership[] = [
    {
      id: 'c1_m1', tierId: 't_studio', tierName: 'Studio Pass', tierColor: '#D40055', creatorId: 'c1',
      memberId: 'm1', memberName: 'Maya J.', billingCycle: 'MONTHLY', status: 'ACTIVE',
      startedAt: now - 10 * 86_400_000, renewsAt: now + 20 * 86_400_000,
    },
    {
      id: 'c1_m2', tierId: 't_studio', tierName: 'Studio Pass', tierColor: '#D40055', creatorId: 'c1',
      memberId: 'm2', memberName: 'Dre R.', billingCycle: 'ANNUAL', status: 'ACTIVE',
      startedAt: now - 60 * 86_400_000, renewsAt: now + 300 * 86_400_000,
    },
    {
      id: 'c1_m3', tierId: 't_exec', tierName: 'Executive Producer', tierColor: '#FF8C00', creatorId: 'c1',
      memberId: 'm3', memberName: 'Ama B.', billingCycle: 'MONTHLY', status: 'ACTIVE',
      cancelAtPeriodEnd: true, startedAt: now - 45 * 86_400_000, renewsAt: now + 5 * 86_400_000,
    },
    {
      id: 'c1_m4', tierId: 't_free', tierName: 'Free', tierColor: '#64748B', creatorId: 'c1',
      memberId: 'm4', memberName: 'Lena K.', billingCycle: 'MONTHLY', status: 'ACTIVE',
      startedAt: now - 5 * 86_400_000, renewsAt: 0,
    },
  ];

  // Paying MRR = $15 (m1) + $150/12 ($12.50, m2) + $50 (m3) = $77.50
  const standard = computeBackstageMetrics(tiers, members, false, now);
  assert.equal(standard.payingMembers, 3);
  assert.equal(standard.freeMembers, 1);
  assert.equal(standard.totalActiveMembers, 4);
  assert.equal(standard.newThisMonth, 2); // m1 + m4
  assert.equal(standard.cancellingCount, 1); // m3
  assert.equal(standard.churnRatePct, 33.3);
  assert.equal(standard.monthlyGrossDollars, 77.5);
  assert.equal(standard.monthlySeries.length, 6);

  const plus = computeBackstageMetrics(tiers, members, true, now);
  assert.equal(plus.monthlyGrossDollars, 77.5);
  assert.ok(plus.monthlyCreatorKeepDollars > standard.monthlyCreatorKeepDollars);
});

test('formatMembersCsv escapes quotes, commas, newlines, and spreadsheet formulas', () => {
  assert.equal(escapeCsvCell('plain'), 'plain');
  assert.equal(escapeCsvCell('Maya, "DJ" J.'), '"Maya, ""DJ"" J."');
  assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(escapeCsvCell('+1234'), `'+1234`);
  assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');

  const tiers: BackstageTier[] = [
    {
      id: 't1', creatorId: 'c1', name: 'Studio, "VIP"', description: '', price: 15, color: '#D40055',
      iconEmoji: '✨', benefits: ['BTS video', 'Signed vinyl'], hasPrivateChat: true, hasMemberBadge: true,
      memberCount: 1, isActive: true, sortOrder: 0, createdAt: 0,
    },
  ];
  const members: BackstageMembership[] = [
    {
      id: 'c1_u1', tierId: 't1', tierName: 'Studio, "VIP"', tierColor: '#D40055', creatorId: 'c1',
      memberId: 'u1', memberName: '=SUM(A1:A2)', billingCycle: 'MONTHLY', status: 'ACTIVE',
      startedAt: Date.UTC(2026, 5, 1), renewsAt: Date.UTC(2026, 6, 1),
    },
  ];
  const csv = formatMembersCsv(members, tiers, { u1: { 'BTS video': true } });
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('Member Name,Member ID,Tier,'));
  assert.ok(lines[1].includes("'=SUM(A1:A2)"));
  assert.ok(lines[1].includes('"Studio, ""VIP"""'));
  assert.ok(lines[1].includes('15.00'));
  assert.ok(lines[1].includes('1/2'));
});
