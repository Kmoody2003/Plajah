// fundraisingService — Firestore + checkout side of peer-to-peer pages, silent auctions and raffles.
// Every payment is a church_donation to the org's own Stripe account with an `attribution`; the webhook credits it.
import { collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc, runTransaction, onSnapshot, orderBy, limit as fbLimit } from 'firebase/firestore';
import { auth, opsDb } from './firebase';
import type { Organization } from '../types';
import {
  validateFundraiser, validateBid, extendedClose, validateRaffleSetup, drawWinners, ticketRanges,
  type FundraiserPage, type FundraiserGift, type AuctionItem, type Raffle, type RaffleEntry,
} from './fundraisingCore';

const id = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const clean = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const me = () => { const u = auth.currentUser; if (!u) throw new Error('Sign in first.'); return u; };

/** Firestore stores totals in cents (atomic server increments); the UI works in dollars. */
const fromDoc = (d: any): FundraiserPage => ({ ...d, raised: (Number(d.raisedCents) || 0) / 100, giftCount: Number(d.giftCount) || 0 });

// ── Checkout (shared) ────────────────────────────────────────────────────────────
export async function startAttributedGift(o: { org: Pick<Organization, 'id' | 'name'>; amount: number; attribution: string; fund?: string; message?: string; coverFees?: boolean }): Promise<void> {
  const u = me();
  const res = await fetch('/api/stripe/church-donation', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await u.getIdToken()}` },
    body: JSON.stringify({ churchId: o.org.id, churchName: o.org.name, amount: o.amount, fund: o.fund, attribution: o.attribution, message: o.message || '', coverFees: o.coverFees, recurring: false }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.url) throw new Error(j.error || 'Could not start checkout.');
  window.location.assign(j.url);
}

// ── Peer-to-peer ─────────────────────────────────────────────────────────────────
export async function listFundraisers(orgId: string): Promise<FundraiserPage[]> {
  const s = await getDocs(query(collection(opsDb, 'fundraiserPages'), where('orgId', '==', orgId), where('status', 'in', ['ACTIVE', 'ENDED']), fbLimit(2000)));
  return s.docs.map(d => fromDoc({ id: d.id, ...d.data() }));
}
export async function getFundraiser(pageId: string): Promise<FundraiserPage | null> {
  const s = await getDoc(doc(opsDb, 'fundraiserPages', pageId));
  return s.exists() ? fromDoc({ id: s.id, ...s.data() }) : null;
}
export async function recentGifts(campaignOrPageId: string, field: 'campaignId' | 'pageId' = 'campaignId', n = 30): Promise<FundraiserGift[]> {
  const s = await getDocs(query(collection(opsDb, 'fundraiserGifts'), where(field, '==', campaignOrPageId), orderBy('createdAt', 'desc'), fbLimit(n)));
  return s.docs.map(d => { const x = d.data() as any; return { id: d.id, ...x, amount: x.amountCents ? x.amountCents / 100 : undefined }; });
}
export async function saveFundraiser(p: Partial<FundraiserPage> & Pick<FundraiserPage, 'orgId' | 'kind' | 'title' | 'story' | 'goal' | 'fundName'>): Promise<FundraiserPage> {
  const u = me();
  const err = validateFundraiser(p);
  if (err) throw new Error(err);
  const now = Date.now();
  if (p.id) {
    const patch = clean({ title: p.title, story: p.story, goal: p.goal, coverUrl: p.coverUrl, endsAt: p.endsAt, allowPersonal: p.allowPersonal, status: p.status, teamId: p.teamId, updatedAt: now });
    await updateDoc(doc(opsDb, 'fundraiserPages', p.id), patch as any);
    return { ...(p as FundraiserPage), ...patch };
  }
  const rec = clean({
    id: id('fr_'), orgId: p.orgId, kind: p.kind, campaignId: p.campaignId, teamId: p.teamId, ownerUid: u.uid, ownerName: p.ownerName || u.displayName || 'Supporter',
    title: p.title.trim(), story: p.story.trim(), goal: Math.round(p.goal), coverUrl: p.coverUrl, fundName: p.fundName, endsAt: p.endsAt, allowPersonal: p.allowPersonal,
    raisedCents: 0, giftCount: 0, status: 'ACTIVE', createdAt: now, updatedAt: now,
  });
  await setDoc(doc(opsDb, 'fundraiserPages', rec.id), rec);
  return fromDoc(rec);
}
export const fundraiserLink = (orgId: string, pageId: string) => `${window.location.origin}/org/${orgId}?fundraiser=${pageId}`;

// ── Silent auction ───────────────────────────────────────────────────────────────
export async function listAuctionItems(orgId: string): Promise<AuctionItem[]> {
  const s = await getDocs(query(collection(opsDb, 'auctionItems'), where('orgId', '==', orgId), fbLimit(1000)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as AuctionItem)).sort((a, b) => a.closesAt - b.closesAt || a.title.localeCompare(b.title));
}
export function watchAuctionItems(orgId: string, cb: (items: AuctionItem[]) => void): () => void {
  return onSnapshot(query(collection(opsDb, 'auctionItems'), where('orgId', '==', orgId), fbLimit(1000)),
    s => cb(s.docs.map(d => ({ id: d.id, ...d.data() } as AuctionItem)).sort((a, b) => a.closesAt - b.closesAt || a.title.localeCompare(b.title))), () => {});
}
export async function saveAuctionItem(i: Partial<AuctionItem> & Pick<AuctionItem, 'orgId' | 'title' | 'startingBid' | 'minIncrement' | 'fairMarketValue' | 'opensAt' | 'closesAt'>): Promise<AuctionItem> {
  me();
  if (!i.title.trim()) throw new Error('Give the item a title.');
  if (!(i.startingBid > 0 && i.minIncrement > 0)) throw new Error('Set a starting bid and an increment.');
  if (!(i.closesAt > i.opensAt)) throw new Error('Bidding must close after it opens.');
  const now = Date.now();
  const rec = clean({ description: '', highBid: 0, bidCount: 0, status: 'OPEN', createdAt: now, ...i, id: i.id || id('au_'), updatedAt: now }) as AuctionItem;
  await setDoc(doc(opsDb, 'auctionItems', rec.id), rec, { merge: true });
  return rec;
}
/** Place a bid in a transaction (rules enforce the same checks). */
export async function placeBid(itemId: string, amount: number): Promise<void> {
  const u = me();
  const name = (u.displayName || 'Bidder').split(/\s+/).map((w, k) => (k ? `${w[0] || ''}.` : w)).slice(0, 2).join(' ');
  await runTransaction(opsDb, async tx => {
    const ref = doc(opsDb, 'auctionItems', itemId);
    const s = await tx.get(ref);
    if (!s.exists()) throw new Error('Item not found.');
    const it = { id: s.id, ...s.data() } as AuctionItem;
    const now = Date.now();
    const err = validateBid(it, amount, u.uid, now);
    if (err) throw new Error(err);
    tx.update(ref, { highBid: amount, highBidderUid: u.uid, highBidderName: name, bidCount: it.bidCount + 1, closesAt: extendedClose(it.closesAt, now), updatedAt: now });
    tx.set(doc(opsDb, 'auctionBids', id('bid_')), { itemId, orgId: it.orgId, bidderUid: u.uid, bidderName: name, amount, at: now });
  });
}
export const closeAuctionItem = (itemId: string) => updateDoc(doc(opsDb, 'auctionItems', itemId), { status: 'CLOSED', updatedAt: Date.now() });

// ── Raffle ────────────────────────────────────────────────────────────────────────
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const sha256Hex = async (text: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

export async function listRaffles(orgId: string): Promise<Raffle[]> {
  const s = await getDocs(query(collection(opsDb, 'raffles'), where('orgId', '==', orgId), fbLimit(200)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as Raffle)).sort((a, b) => b.createdAt - a.createdAt);
}
/** Create a raffle: a secret seed is generated here, kept in the finance-only meta collection, and only its hash is public. */
export async function createRaffle(r: Pick<Raffle, 'orgId' | 'title' | 'prize' | 'bundles' | 'salesCloseAt' | 'drawAt' | 'licence' | 'onlineSales' | 'winnerCount' | 'photoUrl'>): Promise<Raffle> {
  me();
  const err = validateRaffleSetup(r);
  if (err) throw new Error(err);
  const seed = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const now = Date.now();
  const rec: Raffle = clean({ ...r, id: id('rf_'), seedHash: await sha256Hex(seed), ticketsSold: 0, status: 'SELLING', createdAt: now, updatedAt: now });
  await setDoc(doc(opsDb, 'chmsFinanceMeta', `raffleseed_${rec.id}`), { orgId: r.orgId, kind: 'RAFFLE_SEED', raffleId: rec.id, seed, createdAt: now });
  await setDoc(doc(opsDb, 'raffles', rec.id), rec);
  return rec;
}
export async function listRaffleEntries(raffleId: string, orgId: string): Promise<RaffleEntry[]> {
  const s = await getDocs(query(collection(opsDb, 'raffleEntries'), where('orgId', '==', orgId), where('raffleId', '==', raffleId), fbLimit(20000)));
  return s.docs.map(d => ({ id: d.id, ...d.data() } as RaffleEntry));
}
export async function addStaffEntry(r: Raffle, name: string, tickets: number): Promise<void> {
  me();
  if (!name.trim() || !(tickets >= 1 && Number.isInteger(tickets))) throw new Error('Enter a name and a whole number of tickets.');
  if (r.status !== 'SELLING') throw new Error('Ticket sales are closed.');
  const e: RaffleEntry = { id: id('re_'), raffleId: r.id, orgId: r.orgId, name: name.trim(), tickets, source: 'STAFF', createdAt: Date.now() };
  await setDoc(doc(opsDb, 'raffleEntries', e.id), e);
  await updateDoc(doc(opsDb, 'raffles', r.id), { ticketsSold: (r.ticketsSold || 0) + tickets, updatedAt: Date.now() });
}
/** Close sales, reveal the seed, draw, and publish the name-free draw list so anyone can verify. */
export async function runDraw(r: Raffle): Promise<Raffle> {
  me();
  const seedDoc = await getDoc(doc(opsDb, 'chmsFinanceMeta', `raffleseed_${r.id}`));
  const seed = seedDoc.data()?.seed as string | undefined;
  if (!seed) throw new Error('The raffle seed is missing; the draw cannot be verified.');
  if ((await sha256Hex(seed)) !== r.seedHash) throw new Error('The stored seed does not match the published hash.');
  const entries = await listRaffleEntries(r.id, r.orgId);
  if (!entries.length) throw new Error('No tickets were sold.');
  const winners = (await drawWinners(entries, seed, r.winnerCount, sha256Hex)).map(w => ({ ...w, name: w.name.split(/\s+/).map((x, k) => (k ? `${x[0] || ''}.` : x)).slice(0, 2).join(' ') }));
  const drawList = ticketRanges(entries).map(x => ({ id: x.entry.id, tickets: x.entry.tickets, createdAt: x.entry.createdAt }));
  const patch = { status: 'DRAWN' as const, seed, winners, drawList, drawnAt: Date.now(), updatedAt: Date.now() };
  await updateDoc(doc(opsDb, 'raffles', r.id), patch);
  return { ...r, ...patch };
}
