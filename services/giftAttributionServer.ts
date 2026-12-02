// giftAttributionServer — server half of "this gift is for a fundraiser page / auction item / raffle / dues".
// The gift itself is an ordinary church_donation to the org's own Stripe account; the attribution string rides in
// Stripe metadata. check() runs before checkout (refuse what can't be honoured); apply() runs from the webhook,
// idempotent on the Checkout Session id, so Stripe retries never double-count.
import { parseAttribution, ticketsForAmount, deductiblePortion } from './fundraisingCore';

export interface AttributionDeps {
  read: (col: string, id: string) => Promise<Record<string, any> | null>;
  patch: (col: string, id: string, data: Record<string, any>) => Promise<unknown>;
  createOnce: (col: string, id: string, data: Record<string, any>) => Promise<'created' | 'exists' | 'error'>;
  increment: (path: string, by: Record<string, number>) => Promise<boolean>;
}

export interface CheckInput { attribution?: unknown; orgId: string; uid: string; amount: number; now?: number }
/** Returns the cleaned attribution (or '' for none) and the fund to use, or an error for the donor. */
export async function checkAttribution(d: AttributionDeps, i: CheckInput): Promise<{ ok: true; attribution: string; fund?: string; label?: string } | { ok: false; error: string }> {
  if (i.attribution === undefined || i.attribution === null || i.attribution === '') return { ok: true, attribution: '' };
  const a = parseAttribution(i.attribution);
  if (!a) return { ok: false, error: 'That link is not valid.' };
  const now = i.now ?? Date.now();
  const tag = `${a.kind}:${a.id}`;
  if (a.kind === 'fundraiser') {
    const p = await d.read('fundraiserPages', a.id);
    if (!p || p.orgId !== i.orgId || p.status !== 'ACTIVE') return { ok: false, error: 'This fundraiser is not taking gifts.' };
    return { ok: true, attribution: tag, fund: p.fundName, label: `Fundraiser: ${String(p.title || '').slice(0, 60)}` };
  }
  if (a.kind === 'auction') {
    const it = await d.read('auctionItems', a.id);
    if (!it || it.orgId !== i.orgId) return { ok: false, error: 'Auction item not found.' };
    if (it.status === 'PAID') return { ok: false, error: 'This item is already paid for.' };
    if (now < Number(it.closesAt) && it.status === 'OPEN') return { ok: false, error: 'Bidding is still open.' };
    if (it.highBidderUid !== i.uid) return { ok: false, error: 'Only the winning bidder can pay for this item.' };
    if (Math.round(Number(it.highBid) * 100) !== Math.round(i.amount * 100)) return { ok: false, error: 'The amount must match your winning bid.' };
    return { ok: true, attribution: tag, fund: 'Auction', label: `Auction: ${String(it.title || '').slice(0, 60)}` };
  }
  if (a.kind === 'raffle') {
    const r = await d.read('raffles', a.id);
    if (!r || r.orgId !== i.orgId) return { ok: false, error: 'Raffle not found.' };
    if (r.status !== 'SELLING' || now >= Number(r.salesCloseAt)) return { ok: false, error: 'Ticket sales are closed.' };
    if (r.onlineSales !== true || !r.licence?.number) return { ok: false, error: 'This raffle sells tickets in person only.' };
    if (ticketsForAmount(r.bundles || [], i.amount) < 1) return { ok: false, error: 'That amount doesn\'t buy a ticket.' };
    return { ok: true, attribution: tag, fund: 'Raffle', label: `Raffle: ${String(r.title || '').slice(0, 60)}` };
  }
  // dues
  const du = await d.read('chmsDues', a.id);
  if (!du || du.orgId !== i.orgId || du.status !== 'ACTIVE') return { ok: false, error: 'Dues record not found.' };
  return { ok: true, attribution: tag, label: 'Membership dues' };
}

export interface ApplyInput { sessionId: string; attribution?: string; orgId: string; uid?: string; amount: number; name?: string; message?: string; anonymous?: boolean }
/** Webhook side. Safe to call more than once per session. */
export async function applyAttribution(d: AttributionDeps, i: ApplyInput): Promise<void> {
  const a = parseAttribution(i.attribution);
  if (!a || !(i.amount > 0)) return;
  const cents = Math.round(i.amount * 100);
  if (a.kind === 'fundraiser') {
    const p = await d.read('fundraiserPages', a.id);
    if (!p || p.orgId !== i.orgId) return;
    const name = i.anonymous ? 'Anonymous' : (i.name || 'A supporter').split(/\s+/).slice(0, 2).map((w, k) => (k ? `${w[0] || ''}.` : w)).join(' ');
    const made = await d.createOnce('fundraiserGifts', i.sessionId, { pageId: a.id, campaignId: p.campaignId || a.id, orgId: i.orgId, name, amountCents: cents, message: (i.message || '').slice(0, 280), createdAt: Date.now() });
    if (made !== 'created') return;
    await d.increment(`fundraiserPages/${a.id}`, { raisedCents: cents, giftCount: 1 });
    return;
  }
  if (a.kind === 'auction') {
    const it = await d.read('auctionItems', a.id);
    if (!it || it.orgId !== i.orgId || it.status === 'PAID') return;
    await d.patch('auctionItems', a.id, { status: 'PAID', paidAt: Date.now(), deductible: deductiblePortion(i.amount, Number(it.fairMarketValue) || 0), updatedAt: Date.now() });
    return;
  }
  if (a.kind === 'raffle') {
    const r = await d.read('raffles', a.id);
    if (!r || r.orgId !== i.orgId) return;
    const tickets = ticketsForAmount(r.bundles || [], i.amount);
    if (tickets < 1) return;
    const made = await d.createOnce('raffleEntries', i.sessionId, { raffleId: a.id, orgId: i.orgId, name: i.name || 'Ticket holder', holderUid: i.uid || '', tickets, source: 'ONLINE', paymentRef: i.sessionId, createdAt: Date.now() });
    if (made === 'created') await d.increment(`raffles/${a.id}`, { ticketsSold: tickets });
  }
  // dues: the gift lands in the dues fund like any other gift; duesStatus() reads it from the ledger.
}
