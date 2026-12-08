import { DIRECT_SALE_FEE_PCT, saleBreakdown } from '../payments/saleFees';
import type {
  BackstageBenefitFulfillmentMap,
  BackstageDashboardMetrics,
  BackstageMembership,
  BackstageMonthlyBar,
  BackstagePoll,
  BackstagePost,
  BackstageSanctuary,
  BackstageSplitBreakdown,
  BackstageTier,
  BackstageTierBreakdownItem,
} from './backstageTypes';

export const formatUsd = (cents: number): string => {
  const safe = Number.isFinite(cents) ? cents : 0;
  return `$${(safe / 100).toFixed(2)}`;
};

export const formatWholeOrExactUsd = (dollars: number): string => {
  const safe = Number.isFinite(dollars) ? Math.max(0, dollars) : 0;
  return Number.isInteger(safe) ? `$${safe.toLocaleString('en-US')}` : `$${safe.toFixed(2)}`;
};

/**
 * Pure Backstage checkout split calculation aligned 1:1 with `services/payments/saleFees.ts`
 * and `services/payments/directRoute.ts`:
 *  - Standard creator: 5% Plajah fee + estimated card processing (2.9% + $0.30)
 *  - Plajah+ creator:  0% Plajah fee + estimated card processing (2.9% + $0.30)
 * Funds settle straight to the creator's Stripe Connect account via destination subscription.
 */
export function calculateBackstageSplit(
  grossDollars: number,
  hasPlajahPlus: boolean,
  creatorDisplayName = 'Creator',
): BackstageSplitBreakdown {
  const safeDollars = Number.isFinite(grossDollars) ? Math.max(0, grossDollars) : 0;
  const grossCents = Math.round(safeDollars * 100);
  const s = saleBreakdown(grossCents, hasPlajahPlus);
  const applicationFeePercent =
    grossCents > 0 ? Math.min(100, Math.round((s.applicationFeeCents / grossCents) * 10000) / 100) : 0;

  const creatorLabel = creatorDisplayName.trim() || 'Creator';
  const grossStr = formatUsd(grossCents);
  const creatorStr = formatUsd(s.sellerCents);
  const feeStr = formatUsd(s.platformFeeCents);
  const cardStr = formatUsd(s.processingCents);

  const summaryLine = hasPlajahPlus
    ? `${grossStr} → ${creatorLabel} ${creatorStr} · 0% Plajah fee with Plajah+ · Est. card fee ~${cardStr}`
    : `${grossStr} → ${creatorLabel} ${creatorStr} · Plajah ${DIRECT_SALE_FEE_PCT}% ${feeStr} · Est. card fee ~${cardStr}`;

  const shortLine = hasPlajahPlus
    ? `${creatorLabel} keeps ${creatorStr} · 0% Plajah fee · est. card ~${cardStr}`
    : `${creatorLabel} keeps ${creatorStr} · Plajah ${DIRECT_SALE_FEE_PCT}% (${feeStr}) · est. card ~${cardStr}`;

  return {
    grossCents,
    grossDollars: grossCents / 100,
    feePct: s.feePct,
    platformFeeCents: s.platformFeeCents,
    processingCents: s.processingCents,
    creatorCents: s.sellerCents,
    applicationFeeCents: s.applicationFeeCents,
    applicationFeePercent,
    hasPlajahPlus,
    summaryLine,
    shortLine,
  };
}

export interface TierBillingResolution {
  valid: boolean;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  amountDollars: number;
  amountCents: number;
  equivalentMonthly: number;
  annualSavingsDollars: number;
  annualSavingsPct: number;
  reason?: string;
}

/**
 * Resolves the exact price to charge for a tier + billing cycle.
 * NEVER fabricates an implicit 10% annual discount when the creator did not set `annualPrice`.
 */
export function resolveTierBillingPrice(
  tier: Pick<BackstageTier, 'price' | 'annualPrice'>,
  billingCycle: 'MONTHLY' | 'ANNUAL',
): TierBillingResolution {
  const monthly = Number(tier.price) || 0;
  if (monthly <= 0) {
    return {
      valid: true,
      billingCycle: 'MONTHLY',
      amountDollars: 0,
      amountCents: 0,
      equivalentMonthly: 0,
      annualSavingsDollars: 0,
      annualSavingsPct: 0,
    };
  }

  if (billingCycle === 'ANNUAL') {
    const annual = Number(tier.annualPrice);
    if (!Number.isFinite(annual) || annual <= 0) {
      return {
        valid: false,
        billingCycle: 'ANNUAL',
        amountDollars: 0,
        amountCents: 0,
        equivalentMonthly: 0,
        annualSavingsDollars: 0,
        annualSavingsPct: 0,
        reason: 'Annual billing is not configured for this tier.',
      };
    }
    const fullYear = monthly * 12;
    const annualSavingsDollars = Math.max(0, Math.round((fullYear - annual) * 100) / 100);
    const annualSavingsPct = fullYear > 0 && annual < fullYear ? Math.round(((fullYear - annual) / fullYear) * 100) : 0;
    return {
      valid: true,
      billingCycle: 'ANNUAL',
      amountDollars: Math.round(annual * 100) / 100,
      amountCents: Math.round(annual * 100),
      equivalentMonthly: Math.round((annual / 12) * 100) / 100,
      annualSavingsDollars,
      annualSavingsPct,
    };
  }

  return {
    valid: true,
    billingCycle: 'MONTHLY',
    amountDollars: Math.round(monthly * 100) / 100,
    amountCents: Math.round(monthly * 100),
    equivalentMonthly: Math.round(monthly * 100) / 100,
    annualSavingsDollars: 0,
    annualSavingsPct: 0,
  };
}

/** True only when at least one active, non-archived paid tier has an explicit creator-set annual price. */
export function hasAnyAnnualOption(tiers: Array<Pick<BackstageTier, 'price' | 'annualPrice' | 'isActive' | 'archived'>>): boolean {
  return tiers.some(
    t => t.isActive !== false && !t.archived && (Number(t.price) || 0) > 0 && Number(t.annualPrice) > 0,
  );
}

export interface SeatAvailability {
  limited: boolean;
  total: number | null;
  taken: number;
  remaining: number | null;
  soldOut: boolean;
  label: string | null;
}

export function getSeatAvailability(tier: Pick<BackstageTier, 'limitedSeats' | 'memberCount'>): SeatAvailability {
  const limit = Number(tier.limitedSeats);
  const taken = Math.max(0, Math.floor(Number(tier.memberCount) || 0));
  if (!Number.isFinite(limit) || limit <= 0) {
    return { limited: false, total: null, taken, remaining: null, soldOut: false, label: null };
  }
  const total = Math.floor(limit);
  const remaining = Math.max(0, total - taken);
  const soldOut = remaining === 0;
  return {
    limited: true,
    total,
    taken,
    remaining,
    soldOut,
    label: soldOut ? 'Sold out' : `${remaining} of ${total} seats left`,
  };
}

export interface PollTallyOption {
  id: string;
  label: string;
  votes: number;
  pct: number;
  isViewerChoice: boolean;
}

export interface PollTally {
  totalVotes: number;
  viewerOptionId: string | null;
  isClosed: boolean;
  options: PollTallyOption[];
}

export function tallyPollResults(poll: BackstagePoll, viewerUid?: string, nowMs = Date.now()): PollTally {
  const voterMap = poll.voterChoices || {};
  const viewerOptionId = viewerUid && voterMap[viewerUid] ? voterMap[viewerUid] : null;
  const countsByOption = new Map<string, number>();

  // If voterChoices are present, reconcile counts against stored vote counts so legacy/seeded votes are preserved.
  const mapCounts = new Map<string, number>();
  for (const chosen of Object.values(voterMap)) {
    mapCounts.set(chosen, (mapCounts.get(chosen) || 0) + 1);
  }

  let totalVotes = 0;
  for (const opt of poll.options) {
    const base = Math.max(0, Math.floor(Number(opt.votes) || 0));
    const fromMap = mapCounts.get(opt.id) || 0;
    const count = Math.max(base, fromMap);
    countsByOption.set(opt.id, count);
    totalVotes += count;
  }

  const options: PollTallyOption[] = poll.options.map(opt => {
    const votes = countsByOption.get(opt.id) || 0;
    const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
    return {
      id: opt.id,
      label: opt.label,
      votes,
      pct,
      isViewerChoice: viewerOptionId === opt.id,
    };
  });

  const isClosed = Boolean(poll.closesAt && poll.closesAt <= nowMs);
  return { totalVotes, viewerOptionId, isClosed, options };
}

/** Applies a single viewer vote idempotently to a poll object (pure helper for optimistic UI and tests). */
export function applyPollVote(poll: BackstagePoll, viewerUid: string, optionId: string): BackstagePoll {
  if (!viewerUid || !poll.options.some(o => o.id === optionId)) return poll;
  const prevChoices = { ...(poll.voterChoices || {}) };
  const prevChoice = prevChoices[viewerUid];
  if (prevChoice === optionId) return poll;

  const options = poll.options.map(o => {
    let votes = Math.max(0, Math.floor(Number(o.votes) || 0));
    if (prevChoice && o.id === prevChoice) votes = Math.max(0, votes - 1);
    if (o.id === optionId) votes += 1;
    return { ...o, votes };
  });
  prevChoices[viewerUid] = optionId;
  return { ...poll, options, voterChoices: prevChoices };
}

/**
 * Resolves the member's personalized welcome note:
 *  1) Per-tier `welcomeNote` if set
 *  2) Sanctuary-wide `welcomeMessage` fallback
 *  3) Replaces `{first name}` and `{name}` tokens cleanly.
 */
export function resolveWelcomeNote(
  tier?: Pick<BackstageTier, 'welcomeNote'> | null,
  sanctuary?: Pick<BackstageSanctuary, 'welcomeMessage' | 'freeTierWelcomeNote'> | null,
  memberName?: string,
  isFreeTier?: boolean,
): string | null {
  const raw =
    tier?.welcomeNote?.trim() ||
    (isFreeTier ? sanctuary?.freeTierWelcomeNote?.trim() : '') ||
    sanctuary?.welcomeMessage?.trim() ||
    '';
  if (!raw) return null;
  const trimmedName = (memberName || 'Friend').trim();
  const firstName = trimmedName.split(/\s+/)[0] || 'Friend';
  return raw
    .replace(/\{first\s*name\}/gi, firstName)
    .replace(/\{name\}/gi, trimmedName);
}

/** Determines whether a post should be shown to the current viewer (respects DRAFT & SCHEDULED states). */
export function isPostVisibleToViewer(post: Pick<BackstagePost, 'status' | 'scheduledAt'>, nowMs = Date.now(), isOwner = false): boolean {
  const status = post.status || 'PUBLISHED';
  if (isOwner) return true;
  if (status === 'DRAFT') return false;
  if (status === 'SCHEDULED') {
    return typeof post.scheduledAt === 'number' && post.scheduledAt <= nowMs;
  }
  return true;
}

/** Computes monthly equivalent gross value (USD) for a single membership using exact creator-set prices. */
export function membershipMonthlyEquivalentDollars(
  membership: Pick<BackstageMembership, 'tierId' | 'billingCycle'>,
  tierMap: Map<string, BackstageTier>,
): number {
  const tier = tierMap.get(membership.tierId);
  if (!tier) return 0;
  const monthly = Math.max(0, Number(tier.price) || 0);
  if (monthly === 0) return 0;
  if (membership.billingCycle === 'ANNUAL' && Number(tier.annualPrice) > 0) {
    return Number(tier.annualPrice) / 12;
  }
  return monthly;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Computes Creator Dashboard KPIs, tier breakdown, and 6-month MRR bar series. */
export function computeBackstageMetrics(
  tiers: BackstageTier[],
  members: BackstageMembership[],
  hasPlajahPlus: boolean,
  nowMs = Date.now(),
): BackstageDashboardMetrics {
  const tierMap = new Map<string, BackstageTier>();
  for (const t of tiers) tierMap.set(t.id, t);

  const activeMembers = members.filter(m => m.status === 'ACTIVE');
  const pastDueCount = members.filter(m => m.status === 'PAUSED').length;
  const cancellingCount = activeMembers.filter(m => m.cancelAtPeriodEnd).length;
  const thirtyDaysAgo = nowMs - 30 * 86_400_000;
  const newThisMonth = activeMembers.filter(m => (m.startedAt || 0) >= thirtyDaysAgo).length;

  let payingMembers = 0;
  let freeMembers = 0;
  let monthlyGrossDollars = 0;
  let monthlyCreatorKeepDollars = 0;
  let monthlyFeesDollars = 0;

  const activeByTier = new Map<string, { count: number; gross: number }>();

  for (const m of activeMembers) {
    const monthlyEquiv = membershipMonthlyEquivalentDollars(m, tierMap);
    if (monthlyEquiv > 0) {
      payingMembers += 1;
      monthlyGrossDollars += monthlyEquiv;
      const split = calculateBackstageSplit(monthlyEquiv, hasPlajahPlus);
      monthlyCreatorKeepDollars += split.creatorCents / 100;
      monthlyFeesDollars += split.applicationFeeCents / 100;
    } else {
      freeMembers += 1;
    }
    const prev = activeByTier.get(m.tierId) || { count: 0, gross: 0 };
    prev.count += 1;
    prev.gross += monthlyEquiv;
    activeByTier.set(m.tierId, prev);
  }

  // Fallback when members list hasn't loaded or demo tiers carry aggregate memberCount only.
  if (activeMembers.length === 0 && tiers.some(t => t.memberCount > 0)) {
    for (const t of tiers) {
      const count = Math.max(0, Number(t.memberCount) || 0);
      const price = Math.max(0, Number(t.price) || 0);
      const gross = count * price;
      if (price > 0) {
        payingMembers += count;
        monthlyGrossDollars += gross;
        const perMemberSplit = calculateBackstageSplit(price, hasPlajahPlus);
        monthlyCreatorKeepDollars += (perMemberSplit.creatorCents / 100) * count;
        monthlyFeesDollars += (perMemberSplit.applicationFeeCents / 100) * count;
      } else {
        freeMembers += count;
      }
      activeByTier.set(t.id, { count, gross });
    }
  }

  const totalActiveMembers = payingMembers + freeMembers;
  const churnRatePct =
    payingMembers > 0 ? Math.round((cancellingCount / payingMembers) * 1000) / 10 : 0;

  const paidTiers = tiers.filter(t => (Number(t.price) || 0) > 0 && !t.archived);
  const tierBreakdown: BackstageTierBreakdownItem[] = paidTiers.map(t => {
    const agg = activeByTier.get(t.id) || { count: 0, gross: 0 };
    const sharePct = monthlyGrossDollars > 0 ? Math.round((agg.gross / monthlyGrossDollars) * 100) : 0;
    return {
      tierId: t.id,
      name: t.name,
      color: t.color || '#D40055',
      price: Number(t.price) || 0,
      activeCount: agg.count,
      limitedSeats: t.limitedSeats,
      monthlyGrossDollars: Math.round(agg.gross * 100) / 100,
      sharePct,
    };
  });

  // 6-month historical series computed from membership startedAt/cancelledAt windows
  const nowDate = new Date(nowMs);
  const monthlySeries: BackstageMonthlyBar[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - offset, 1));
    const endOfMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - 1;
    let monthGross = 0;
    let monthKeep = 0;
    let monthFees = 0;

    if (members.length > 0) {
      for (const m of members) {
        const started = m.startedAt || 0;
        const ended = m.status === 'CANCELLED' ? (m.cancelledAt || m.renewsAt || 0) : Infinity;
        if (started <= endOfMonth && ended >= d.getTime()) {
          const val = membershipMonthlyEquivalentDollars(m, tierMap);
          if (val > 0) {
            monthGross += val;
            const sp = calculateBackstageSplit(val, hasPlajahPlus);
            monthKeep += sp.creatorCents / 100;
            monthFees += sp.applicationFeeCents / 100;
          }
        }
      }
    } else if (offset === 0) {
      monthGross = monthlyGrossDollars;
      monthKeep = monthlyCreatorKeepDollars;
      monthFees = monthlyFeesDollars;
    }

    monthlySeries.push({
      monthLabel: MONTH_NAMES[d.getUTCMonth()],
      grossDollars: Math.round(monthGross * 100) / 100,
      creatorKeepDollars: Math.round(monthKeep * 100) / 100,
      feesDollars: Math.round(monthFees * 100) / 100,
    });
  }

  return {
    totalActiveMembers,
    payingMembers,
    freeMembers,
    newThisMonth,
    cancellingCount,
    pastDueCount,
    churnRatePct,
    monthlyGrossDollars: Math.round(monthlyGrossDollars * 100) / 100,
    monthlyCreatorKeepDollars: Math.round(monthlyCreatorKeepDollars * 100) / 100,
    monthlyFeesDollars: Math.round(monthlyFeesDollars * 100) / 100,
    tierBreakdown,
    monthlySeries,
  };
}

/** Escapes a single CSV cell per RFC-4180 and mitigates spreadsheet formula injection. */
export function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Exports filtered Backstage members + benefit fulfillment progress to a clean CSV string. */
export function formatMembersCsv(
  members: BackstageMembership[],
  tiers: BackstageTier[],
  fulfillments: BackstageBenefitFulfillmentMap = {},
): string {
  const tierMap = new Map<string, BackstageTier>();
  for (const t of tiers) tierMap.set(t.id, t);

  const header = [
    'Member Name',
    'Member ID',
    'Tier',
    'Billing Cycle',
    'Monthly Value USD',
    'Status',
    'Joined Date',
    'Renews / Ends Date',
    'Benefits Fulfilled',
  ];

  const rows = members.map(m => {
    const tier = tierMap.get(m.tierId);
    const monthlyEquiv = membershipMonthlyEquivalentDollars(m, tierMap);
    const tierBenefits = (tier?.benefits || []).filter(b => b.trim());
    const memberFulfill = fulfillments[m.memberId] || {};
    const doneCount = tierBenefits.filter(b => memberFulfill[b]).length;
    const fulfillLabel = tierBenefits.length > 0 ? `${doneCount}/${tierBenefits.length}` : '—';
    const statusLabel =
      m.status === 'ACTIVE' && m.cancelAtPeriodEnd
        ? 'Cancels at period end'
        : m.status === 'PAUSED'
          ? 'Payment retrying'
          : m.status;

    return [
      m.memberName || 'Member',
      m.memberId,
      m.tierName || tier?.name || 'Member',
      m.billingCycle || 'MONTHLY',
      monthlyEquiv.toFixed(2),
      statusLabel,
      m.startedAt ? new Date(m.startedAt).toISOString().slice(0, 10) : '',
      m.renewsAt ? new Date(m.renewsAt).toISOString().slice(0, 10) : '',
      fulfillLabel,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}
