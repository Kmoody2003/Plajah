import type {
  Sanctuary,
  SanctuaryAccessType,
  SanctuaryExclusiveContent,
  SanctuaryMembership,
  SanctuaryPost,
  SanctuaryTier,
} from '../../types';

// Extended Backstage types (kept outside types.ts per workspace ownership rules).
// All extra fields are optional so existing Firestore documents remain 100% compatible.

export interface BackstageTier extends SanctuaryTier {
  /** Maximum seats allowed in this tier (undefined or 0 = unlimited). */
  limitedSeats?: number;
  /** Per-tier welcome note shown to members on join / top of feed; supports `{first name}`. */
  welcomeNote?: string;
  /** Archived tiers stay invisible to new visitors while keeping existing members intact. */
  archived?: boolean;
  /** Optional free trial length in days (e.g. 7) for new paid members. */
  freeTrialDays?: number;
  /** Marks a first-class $0 Free tier. */
  isFreeTier?: boolean;
}

export interface BackstageMembership extends SanctuaryMembership {
  /** True when paid subscription has cancel_at_period_end set on Stripe. */
  cancelAtPeriodEnd?: boolean;
  /** Epoch ms when an active free trial ends, if trialing. */
  trialEndsAt?: number;
}

export interface BackstagePollOption {
  id: string;
  label: string;
  votes: number;
}

export interface BackstagePoll {
  question: string;
  options: BackstagePollOption[];
  /** Map of voter uid -> chosen optionId for idempotent single-choice voting. */
  voterChoices?: Record<string, string>;
  /** Epoch ms when the poll closes (optional). */
  closesAt?: number;
  /** If true, even non-member signed-in visitors can vote in this poll. */
  allowPublicVote?: boolean;
}

export type BackstagePostMediaKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'POLL' | 'LINK';
export type BackstagePostStatus = 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';

export interface BackstagePost extends SanctuaryPost {
  title?: string;
  /** Short public teaser line shown to non-members on locked cards. */
  teaserText?: string;
  /** Optional collection/series id this post belongs to. */
  collectionId?: string;
  /** Interactive poll attached to the post. */
  poll?: BackstagePoll;
  /** External or platform link attached to the post. */
  linkUrl?: string;
  linkTitle?: string;
  /** Optional 30-second preview audio/video URL for locked posts. */
  previewUrl?: string;
  /** Optional duration label such as "3:42" for audio/video teasers. */
  durationLabel?: string;
  /** Publishing lifecycle state (defaults to PUBLISHED when omitted). */
  status?: BackstagePostStatus;
  /** Epoch ms for scheduled publishing. */
  scheduledAt?: number;
  /** Content format category for feed filter pills. */
  mediaKind?: BackstagePostMediaKind;
}

export interface BackstageComment {
  id: string;
  postId: string;
  sanctuaryId: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  /** Parent comment id for 1-level threaded replies. */
  parentId?: string;
  content: string;
  timestamp: number;
  tierName?: string;
  tierColor?: string;
  isCreator?: boolean;
}

export interface BackstageCollection {
  id: string;
  title: string;
  description?: string;
  coverUrl?: string;
  createdAt: number;
}

/** Fulfillment checklist map: memberId -> { [benefitKey]: fulfilled }. */
export type BackstageBenefitFulfillmentMap = Record<string, Record<string, boolean>>;

export interface BackstageSanctuary extends Sanctuary {
  collections?: BackstageCollection[];
  benefitFulfillments?: BackstageBenefitFulfillmentMap;
  /** First-class free tier toggle (enabled by default). */
  freeTierEnabled?: boolean;
  freeTierPerks?: string[];
  freeTierWelcomeNote?: string;
  /** Member discount percent for Shop / Vault à-la-carte items (e.g. 10). */
  memberShopDiscountPct?: number;
}

export interface BackstageExclusiveItem extends SanctuaryExclusiveContent {
  memberDiscountPct?: number;
  collectionId?: string;
}

export interface BackstagePayoutStatus {
  payoutsEnabled: boolean;
  connectAccountReady: boolean;
  hasPlajahPlus: boolean;
  feePct: number;
  route: 'direct' | 'unconnected';
  nextPayoutHint?: string;
}

export interface BackstageSplitBreakdown {
  grossCents: number;
  grossDollars: number;
  feePct: number;
  platformFeeCents: number;
  processingCents: number;
  creatorCents: number;
  applicationFeeCents: number;
  /** Percentage passed to Stripe subscription_data.application_fee_percent (0..100, 2 decimals). */
  applicationFeePercent: number;
  hasPlajahPlus: boolean;
  /** Transparent single-line checkout readout. */
  summaryLine: string;
  /** Compact readout for inline cards. */
  shortLine: string;
}

export interface BackstageTierBreakdownItem {
  tierId: string;
  name: string;
  color: string;
  price: number;
  activeCount: number;
  limitedSeats?: number;
  monthlyGrossDollars: number;
  sharePct: number;
}

export interface BackstageMonthlyBar {
  monthLabel: string;
  grossDollars: number;
  creatorKeepDollars: number;
  feesDollars: number;
}

export interface BackstageDashboardMetrics {
  totalActiveMembers: number;
  payingMembers: number;
  freeMembers: number;
  newThisMonth: number;
  cancellingCount: number;
  pastDueCount: number;
  churnRatePct: number;
  monthlyGrossDollars: number;
  monthlyCreatorKeepDollars: number;
  monthlyFeesDollars: number;
  tierBreakdown: BackstageTierBreakdownItem[];
  monthlySeries: BackstageMonthlyBar[];
}

export type BackstageFeedFilter = 'ALL' | 'AUDIO' | 'VIDEO' | 'POLLS' | 'LINKS' | 'MY_TIER';

export interface BackstagePostDraftInput {
  sanctuaryId: string;
  title?: string;
  content: string;
  teaserText?: string;
  accessType: SanctuaryAccessType;
  requiredTierIds?: string[];
  oneTimePrice?: number;
  attachments?: Array<{ type: string; url: string; title?: string; thumbnailUrl?: string; assetId?: string }>;
  poll?: BackstagePoll;
  linkUrl?: string;
  linkTitle?: string;
  collectionId?: string;
  status?: BackstagePostStatus;
  scheduledAt?: number;
  mediaKind?: BackstagePostMediaKind;
  isPinned?: boolean;
}
