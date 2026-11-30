import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  validateFundraiser, leaderboards, milestonesHit, parseAttribution, nextMinimumBid, validateBid, extendedClose, deductiblePortion,
  validateRaffleSetup, ticketsForAmount, ticketRanges, drawWinners, type FundraiserPage, type AuctionItem, type RaffleEntry,
} from '../services/fundraisingCore';

const sha = async (s: string) => createHash('sha256').update(s).digest('hex');
const page = (id: string, kind: FundraiserPage['kind'], raised: number, extra: Partial<FundraiserPage> = {}): FundraiserPage => ({
  id, orgId: 'o', kind, ownerUid: id, ownerName: id, title: id, story: '', goal: 1000, fundName: 'General', raised, giftCount: Math.round(raised / 50), status: 'ACTIVE', createdAt: 0, updatedAt: 0, ...extra,
});

test('peer-to-peer: validation, team totals include members, milestones', () => {
  assert.match(validateFundraiser({ title: '', story: '', goal: 100, kind: 'PERSONAL' })!, /title/);
  assert.match(validateFundraiser({ title: 'Run', story: '', goal: 5, kind: 'PERSONAL' })!, /goal/);
  assert.equal(validateFundraiser({ title: 'Run', story: 'x', goal: 500, kind: 'PERSONAL' }), null);
  const pages = [
    page('camp', 'CAMPAIGN', 200),
    page('teamA', 'TEAM', 100, { campaignId: 'camp' }),
    page('ann', 'PERSONAL', 300, { campaignId: 'camp', teamId: 'teamA' }),
    page('bo', 'PERSONAL', 500, { campaignId: 'camp' }),
    page('hidden', 'PERSONAL', 9999, { campaignId: 'camp', status: 'HIDDEN' }),
  ];
  const lb = leaderboards(pages, 'camp');
  assert.deepEqual(lb.people.map(p => p.id), ['bo', 'ann']);
  assert.equal(lb.teams[0].raised, 400);
  assert.equal(lb.teams[0].members, 1);
  assert.equal(lb.total, 1100);
  assert.deepEqual(milestonesHit(200, 520, 1000), [0.25, 0.5]);
});

test('attribution strings are strict', () => {
  assert.deepEqual(parseAttribution('fundraiser:abc123'), { kind: 'fundraiser', id: 'abc123' });
  assert.equal(parseAttribution('fundraiser:../x'), null);
  assert.equal(parseAttribution('payout:abc123'), null);
  assert.equal(parseAttribution(42), null);
});

test('silent auction: minimum bid, no self-outbid, closing, anti-sniping, deductible part', () => {
  const now = 1_000_000;
  const item: AuctionItem = { id: 'i', orgId: 'o', title: 'Quilt', description: '', fairMarketValue: 150, startingBid: 50, minIncrement: 10, opensAt: 0, closesAt: now + 60_000, highBid: 0, bidCount: 0, status: 'OPEN', createdAt: 0, updatedAt: 0 };
  assert.equal(nextMinimumBid(item), 50);
  assert.equal(validateBid(item, 50, 'u1', now), null);
  const after = { ...item, highBid: 50, bidCount: 1, highBidderUid: 'u1' };
  assert.equal(nextMinimumBid(after), 60);
  assert.match(validateBid(after, 55, 'u2', now)!, /at least \$60/);
  assert.match(validateBid(after, 70, 'u1', now)!, /already/);
  assert.match(validateBid(after, 70.555, 'u2', now)!, /dollar/);
  assert.match(validateBid(after, 70, 'u2', now + 60_000)!, /closed/);
  assert.equal(extendedClose(now + 60_000, now), now + 120_000);
  assert.equal(extendedClose(now + 600_000, now), now + 600_000);
  assert.equal(deductiblePortion(400, 150), 250);
  assert.equal(deductiblePortion(100, 150), 0);
});

test('raffle: licence required, tickets per payment, a draw anyone can reproduce', async () => {
  const base = { licence: { number: '', state: 'MI' }, bundles: [{ tickets: 1, price: 10 }, { tickets: 6, price: 50 }], salesCloseAt: 1, drawAt: 2, winnerCount: 2 };
  assert.match(validateRaffleSetup(base)!, /licence/);
  assert.equal(validateRaffleSetup({ ...base, licence: { number: 'R-123', state: 'MI' } }), null);
  assert.equal(ticketsForAmount(base.bundles, 50), 6);
  assert.equal(ticketsForAmount(base.bundles, 70), 8);
  assert.equal(ticketsForAmount(base.bundles, 9), 0);
  const entries: RaffleEntry[] = [
    { id: 'e2', raffleId: 'r', orgId: 'o', name: 'Bo', tickets: 6, source: 'ONLINE', createdAt: 2 },
    { id: 'e1', raffleId: 'r', orgId: 'o', name: 'Ann', tickets: 2, source: 'STAFF', createdAt: 1 },
  ];
  assert.deepEqual(ticketRanges(entries).map(r => [r.entry.id, r.from, r.to]), [['e1', 1, 2], ['e2', 3, 8]]);
  const w1 = await drawWinners(entries, 'secret-seed', 2, sha);
  const w2 = await drawWinners([...entries].reverse(), 'secret-seed', 2, sha);
  assert.deepEqual(w1, w2);               // same seed + same entries → same winners, whatever the load order
  assert.notEqual(w1[0].ticket, w1[1].ticket);
  assert.equal((await drawWinners(entries, 'x', 50, sha)).length, 8); // never more winners than tickets
});
