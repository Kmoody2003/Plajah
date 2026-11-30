// fundraisingCore — peer-to-peer pages, silent auctions and raffles. Pure rules shared by the UI, the
// Firestore rules' intent and the server webhook. Money never sits with Plajah: every payment is an ordinary
// gift to the org's own Stripe account (POST /api/stripe/church-donation with an `attribution`).

// ── Peer-to-peer ─────────────────────────────────────────────────────────────────
export type FundraiserKind = 'CAMPAIGN' | 'TEAM' | 'PERSONAL';
export interface FundraiserPage {
  id: string; orgId: string; kind: FundraiserKind;
  /** CAMPAIGN: none. TEAM/PERSONAL: the campaign id. PERSONAL may also carry teamId. */
  campaignId?: string; teamId?: string;
  ownerUid: string; ownerName: string;
  title: string; story: string; goal: number;
  coverUrl?: string;
  fundName: string;          // copied from the campaign
  /** Server-written totals (webhook). The client may never change these. */
  raised: number; giftCount: number;
  endsAt?: string;           // YYYY-MM-DD (CAMPAIGN)
  allowPersonal?: boolean;   // CAMPAIGN: supporters may start their own page
  status: 'ACTIVE' | 'ENDED' | 'HIDDEN';
  createdAt: number; updatedAt: number;
}
export interface FundraiserGift { id: string; pageId: string; campaignId: string; orgId: string; name: string; amount?: number; message?: string; createdAt: number }

export const GOAL_MIN = 50, GOAL_MAX = 10_000_000, TITLE_MAX = 90, STORY_MAX = 4000;

export function validateFundraiser(p: Pick<FundraiserPage, 'title' | 'story' | 'goal' | 'kind'>): string | null {
  if (!p.title.trim()) return 'Give your page a title.';
  if (p.title.length > TITLE_MAX) return `Keep the title under ${TITLE_MAX} characters.`;
  if (p.story.length > STORY_MAX) return `Keep the story under ${STORY_MAX} characters.`;
  if (!(p.goal >= GOAL_MIN && p.goal <= GOAL_MAX)) return `Set a goal between $${GOAL_MIN} and $${GOAL_MAX.toLocaleString('en-US')}.`;
  return null;
}

export const progressOf = (p: Pick<FundraiserPage, 'raised' | 'goal'>): number => (p.goal > 0 ? Math.min(1, p.raised / p.goal) : 0);

/** Milestones worth celebrating on the page (25/50/75/100% and every doubling after). */
export function milestonesHit(prevRaised: number, raised: number, goal: number): number[] {
  if (!(goal > 0)) return [];
  const marks = [0.25, 0.5, 0.75, 1, 2, 4];
  return marks.filter(m => prevRaised < goal * m && raised >= goal * m);
}

export interface LeaderRow { id: string; name: string; raised: number; giftCount: number; goal: number; kind: FundraiserKind; members?: number }

/** Leaderboards for a campaign: people and teams (a team's total includes its members' pages). */
export function leaderboards(pages: FundraiserPage[], campaignId: string): { people: LeaderRow[]; teams: LeaderRow[]; total: number; gifts: number } {
  const mine = pages.filter(p => p.campaignId === campaignId && p.status !== 'HIDDEN');
  const camp = pages.find(p => p.id === campaignId);
  const people = mine.filter(p => p.kind === 'PERSONAL').map(p => ({ id: p.id, name: p.ownerName, raised: p.raised, giftCount: p.giftCount, goal: p.goal, kind: p.kind }));
  const teams = mine.filter(p => p.kind === 'TEAM').map(t => {
    const members = mine.filter(p => p.kind === 'PERSONAL' && p.teamId === t.id);
    return { id: t.id, name: t.title, raised: t.raised + members.reduce((s, m) => s + m.raised, 0), giftCount: t.giftCount + members.reduce((s, m) => s + m.giftCount, 0), goal: t.goal, kind: t.kind, members: members.length };
  });
  const total = (camp?.raised || 0) + mine.reduce((s, p) => s + p.raised, 0);
  const gifts = (camp?.giftCount || 0) + mine.reduce((s, p) => s + p.giftCount, 0);
  const by = (a: LeaderRow, b: LeaderRow) => b.raised - a.raised || b.giftCount - a.giftCount;
  return { people: people.sort(by), teams: teams.sort(by), total: Math.round(total * 100) / 100, gifts };
}

export const shareText = (p: Pick<FundraiserPage, 'title' | 'ownerName' | 'kind'>, orgName: string): string =>
  p.kind === 'PERSONAL' ? `I'm raising money for ${orgName}: "${p.title}". Every gift goes straight to ${orgName}.` : `Support ${orgName}: "${p.title}".`;

// ── Attribution (rides on a gift through Stripe metadata) ─────────────────────
export type AttributionKind = 'fundraiser' | 'auction' | 'raffle' | 'dues';
export const ATTRIBUTION_RE = /^(fundraiser|auction|raffle|dues):([A-Za-z0-9_-]{4,64})$/;
export function parseAttribution(s: unknown): { kind: AttributionKind; id: string } | null {
  const m = typeof s === 'string' ? ATTRIBUTION_RE.exec(s) : null;
  return m ? { kind: m[1] as AttributionKind, id: m[2] } : null;
}

// ── Silent auction ───────────────────────────────────────────────────────────────
export interface AuctionItem {
  id: string; orgId: string; title: string; description: string; photoUrl?: string; donorCredit?: string;
  fairMarketValue: number;   // for the receipt: only the amount above FMV is deductible
  startingBid: number; minIncrement: number; buyNow?: number;
  opensAt: number; closesAt: number;
  highBid: number; highBidderUid?: string; highBidderName?: string; bidCount: number;
  status: 'OPEN' | 'CLOSED' | 'PAID' | 'WITHDRAWN';
  createdAt: number; updatedAt: number;
}
export interface AuctionBid { id: string; itemId: string; orgId: string; bidderUid: string; bidderName: string; amount: number; at: number }

export const nextMinimumBid = (i: Pick<AuctionItem, 'highBid' | 'startingBid' | 'minIncrement' | 'bidCount'>): number =>
  i.bidCount === 0 ? i.startingBid : Math.round((i.highBid + Math.max(1, i.minIncrement)) * 100) / 100;

export function validateBid(i: AuctionItem, amount: number, uid: string, now: number): string | null {
  if (i.status !== 'OPEN') return 'Bidding is closed for this item.';
  if (now < i.opensAt) return 'Bidding hasn\'t opened yet.';
  if (now >= i.closesAt) return 'Bidding has closed.';
  if (i.highBidderUid === uid) return 'You already have the top bid.';
  if (!(amount > 0) || Math.round(amount * 100) !== amount * 100) return 'Enter a dollar amount.';
  const min = nextMinimumBid(i);
  if (amount < min) return `The next bid must be at least $${min.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`;
  if (amount > Math.max(100000, min * 20)) return 'That bid looks like a typo. Check the amount.';
  return null;
}

/** Popcorn rule: a bid in the last 2 minutes pushes the close out to 2 minutes from now (stops sniping). */
export const POPCORN_MS = 2 * 60 * 1000;
export const extendedClose = (closesAt: number, now: number): number => (closesAt - now < POPCORN_MS ? now + POPCORN_MS : closesAt);

export const isAuctionClosed = (i: Pick<AuctionItem, 'closesAt' | 'status'>, now: number) => i.status !== 'OPEN' || now >= i.closesAt;

/** Deductible part of a winning bid (IRS: what was paid above fair market value). */
export const deductiblePortion = (paid: number, fmv: number): number => Math.max(0, Math.round((paid - Math.max(0, fmv)) * 100) / 100);

// ── Raffle ────────────────────────────────────────────────────────────────────────
// Raffles are regulated as gambling in most US states (licence, who may sell, online sales). The org must
// record its licence before tickets can be sold, and online sales need a separate yes. The draw is
// commit-reveal: a secret seed's SHA-256 is published before sales close, and revealed at the draw, so
// anyone can re-run it and get the same winners.
export interface RaffleBundle { tickets: number; price: number }
export interface Raffle {
  id: string; orgId: string; title: string; prize: string; photoUrl?: string;
  bundles: RaffleBundle[];   // e.g. 1 for $10, 6 for $50
  salesCloseAt: number; drawAt: number;
  licence: { number: string; state: string; issuedBy?: string };
  onlineSales: boolean;      // the org confirmed online sales are allowed where it operates
  seedHash: string;          // SHA-256 hex of the secret seed (published)
  seed?: string;             // revealed at the draw
  winners?: { place: number; ticket: number; entryId: string; name: string }[];
  winnerCount: number;
  ticketsSold: number;       // server-maintained
  status: 'DRAFT' | 'SELLING' | 'CLOSED' | 'DRAWN';
  createdAt: number; updatedAt: number;
}
export interface RaffleEntry { id: string; raffleId: string; orgId: string; name: string; holderUid?: string; tickets: number; source: 'ONLINE' | 'STAFF'; paymentRef?: string; createdAt: number }

export function validateRaffleSetup(r: Pick<Raffle, 'licence' | 'bundles' | 'salesCloseAt' | 'drawAt' | 'winnerCount'>): string | null {
  if (!r.licence.number.trim() || !r.licence.state.trim()) return 'Enter your raffle licence number and state. Most states require one.';
  if (!r.bundles.length || r.bundles.some(b => !(b.tickets >= 1 && Number.isInteger(b.tickets) && b.price > 0))) return 'Set at least one ticket price.';
  if (!(r.drawAt >= r.salesCloseAt)) return 'The draw must be at or after the close of sales.';
  if (!(r.winnerCount >= 1 && r.winnerCount <= 50)) return 'Choose between 1 and 50 winners.';
  return null;
}

/** Tickets a payment buys: the best bundle combination that fits the amount (greedy on bundle size). */
export function ticketsForAmount(bundles: RaffleBundle[], amount: number): number {
  const bs = [...bundles].sort((a, b) => b.tickets - a.tickets);
  let left = Math.round(amount * 100), t = 0;
  for (const b of bs) { const c = Math.round(b.price * 100); while (left >= c) { left -= c; t += b.tickets; } }
  return t;
}

/** Ticket numbers in a fixed order: entries sorted by (createdAt, id), each entry's tickets consecutive from 1. */
export function ticketRanges(entries: RaffleEntry[]): { entry: RaffleEntry; from: number; to: number }[] {
  const s = [...entries].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  let n = 1;
  return s.map(e => { const from = n; n += e.tickets; return { entry: e, from, to: n - 1 }; });
}

export type HexDigest = (text: string) => Promise<string>;

/** Deterministic draw: winner k = the ticket at sha256(seed:k:salt) mod remaining, without replacement. */
export async function drawWinners(entries: RaffleEntry[], seed: string, count: number, sha256: HexDigest): Promise<{ place: number; ticket: number; entryId: string; name: string }[]> {
  const ranges = ticketRanges(entries);
  const total = ranges.length ? ranges[ranges.length - 1].to : 0;
  const taken = new Set<number>();
  const out: { place: number; ticket: number; entryId: string; name: string }[] = [];
  for (let place = 1; place <= Math.min(count, total); place++) {
    let salt = 0, ticket = 0;
    do {
      const h = await sha256(`${seed}:${place}:${salt++}`);
      ticket = Number(BigInt('0x' + h.slice(0, 16)) % BigInt(total)) + 1;
    } while (taken.has(ticket));
    taken.add(ticket);
    const r = ranges.find(x => ticket >= x.from && ticket <= x.to)!;
    out.push({ place, ticket, entryId: r.entry.id, name: r.entry.name });
  }
  return out;
}
