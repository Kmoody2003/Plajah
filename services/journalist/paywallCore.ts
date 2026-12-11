// Members-only articles: the pure rules behind the server paywall (routes/outletMembership.ts).
//
// The model: an article's `access` is FREE (default) or members-only (SUBSCRIBERS; PAID is treated the same
// until paid single issues exist). A members-only article keeps only its public face on `articles/{id}`
// (title, deck, cover, byline, preview). Its full text lives in `articles/{id}/private/body` and each
// Tutto version bundle in `articles/{id}/private/v_{versionId}`. Those paths have no Firestore rules match,
// so clients are denied by default and only the server (admin REST) reads them, after `decideAccess`.
//
// Pricing is the outlet's own: up to MAX_TIERS tiers, each with a monthly price and an optional yearly price.

import type { ArticleBlock } from '../../types';
import type { OutletMemberRecord, OutletTier } from './types';

export const MAX_TIERS = 3;
export const MIN_PRICE_CENTS = 100;        // $1
export const MAX_PRICE_CENTS = 50_000;     // $500 a month
export const MAX_ANNUAL_CENTS = 600_000;   // $6,000 a year
export const MAX_TRIAL_DAYS = 30;
export const MAX_PERKS = 6;
export const PREVIEW_PARAGRAPHS = 2;
export const PREVIEW_MAX_CHARS = 900;

export type ArticleAccess = 'FREE' | 'SUBSCRIBERS' | 'PAID' | undefined | null;

export const isMembersOnly = (access: ArticleAccess): boolean => !!access && access !== 'FREE';

export const membershipDocId = (publicationId: string, uid: string): string => `${publicationId}_${uid}`;

/** Fields of a members-only article that must never sit on the public article document. */
export const PRIVATE_BODY_FIELDS = ['blocks', 'bodyText', 'bodyHtml', 'draft'] as const;

// ── pricing ───────────────────────────────────────────────────────────────────

export type TierProblem = { tier: number; field: string; message: string };

const clean = (s: unknown, max: number): string => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cents = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : NaN;
};

/**
 * Validate and normalise the tiers an outlet submits. Returns the cleaned tiers, or every problem found
 * (so the editor can show them all at once). Ids are kept when valid so existing members stay on their tier.
 */
export function validateTiers(input: unknown): { ok: true; tiers: OutletTier[] } | { ok: false; problems: TierProblem[] } {
  const problems: TierProblem[] = [];
  if (!Array.isArray(input)) return { ok: false, problems: [{ tier: -1, field: 'tiers', message: 'Send a list of tiers.' }] };
  if (input.length > MAX_TIERS) problems.push({ tier: -1, field: 'tiers', message: `An outlet can offer up to ${MAX_TIERS} tiers.` });
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const tiers: OutletTier[] = [];
  input.slice(0, MAX_TIERS).forEach((raw: any, i: number) => {
    const name = clean(raw?.name, 40);
    if (!name) problems.push({ tier: i, field: 'name', message: 'Give the tier a name.' });
    if (name && seenNames.has(name.toLowerCase())) problems.push({ tier: i, field: 'name', message: 'Two tiers have the same name.' });
    seenNames.add(name.toLowerCase());

    const monthlyCents = cents(raw?.monthlyCents);
    if (!(monthlyCents >= MIN_PRICE_CENTS && monthlyCents <= MAX_PRICE_CENTS)) {
      problems.push({ tier: i, field: 'monthlyCents', message: `Monthly price must be between $${MIN_PRICE_CENTS / 100} and $${MAX_PRICE_CENTS / 100}.` });
    }
    let annualCents: number | undefined;
    if (raw?.annualCents !== undefined && raw?.annualCents !== null && raw?.annualCents !== '' && raw?.annualCents !== 0) {
      annualCents = cents(raw.annualCents);
      if (!(annualCents >= MIN_PRICE_CENTS && annualCents <= MAX_ANNUAL_CENTS)) {
        problems.push({ tier: i, field: 'annualCents', message: `Yearly price must be between $${MIN_PRICE_CENTS / 100} and $${MAX_ANNUAL_CENTS / 100}.` });
      } else if (monthlyCents > 0 && annualCents > monthlyCents * 12) {
        problems.push({ tier: i, field: 'annualCents', message: 'The yearly price is more than twelve months at the monthly price.' });
      }
    }
    const trialRaw = Number(raw?.trialDays ?? 0);
    const trialDays = Number.isFinite(trialRaw) ? Math.floor(trialRaw) : NaN;
    if (!(trialDays >= 0 && trialDays <= MAX_TRIAL_DAYS)) problems.push({ tier: i, field: 'trialDays', message: `Free trial must be 0–${MAX_TRIAL_DAYS} days.` });

    const perks = (Array.isArray(raw?.perks) ? raw.perks : []).map((p: unknown) => clean(p, 120)).filter(Boolean).slice(0, MAX_PERKS);

    let id = clean(raw?.id, 32);
    if (!/^[a-z0-9_-]{3,32}$/.test(id) || seenIds.has(id)) id = `t${i + 1}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'tier'}`;
    while (seenIds.has(id)) id = `${id}x`;
    seenIds.add(id);

    tiers.push({ id, name, monthlyCents, ...(annualCents ? { annualCents } : {}), trialDays: Number.isFinite(trialDays) ? trialDays : 0, perks });
  });
  return problems.length ? { ok: false, problems } : { ok: true, tiers };
}

/** The price to charge for a tier and cycle, or why it can't be bought. Never invents a yearly price. */
export function priceFor(tier: OutletTier | undefined, cycle: 'MONTHLY' | 'ANNUAL'): { ok: true; cents: number; interval: 'month' | 'year' } | { ok: false; error: string } {
  if (!tier) return { ok: false, error: 'That tier is not available.' };
  if (cycle === 'ANNUAL') {
    if (!tier.annualCents) return { ok: false, error: 'This outlet has not set a yearly price for that tier.' };
    return { ok: true, cents: tier.annualCents, interval: 'year' };
  }
  return { ok: true, cents: tier.monthlyCents, interval: 'month' };
}

// ── access ────────────────────────────────────────────────────────────────────

/** Is this stored membership currently granting access? Cancelled-at-period-end memberships run to their end. */
export function membershipActive(m: Pick<OutletMemberRecord, 'status' | 'renewsAt' | 'cancelAtPeriodEnd'> | null | undefined, now = Date.now()): boolean {
  if (!m) return false;
  if (m.status !== 'ACTIVE') return false;
  if (m.cancelAtPeriodEnd && m.renewsAt && m.renewsAt < now) return false;
  return true;
}

export interface AccessViewer {
  uid?: string | null;
  isAdmin?: boolean;
  /** Owner of the outlet or staff of the org that owns it. */
  isOutletStaff?: boolean;
  membership?: Pick<OutletMemberRecord, 'status' | 'renewsAt' | 'cancelAtPeriodEnd'> | null;
}

export type AccessDecision = { access: 'FULL'; reason: 'FREE' | 'AUTHOR' | 'STAFF' | 'ADMIN' | 'MEMBER' } | { access: 'PREVIEW'; reason: 'SIGNED_OUT' | 'NOT_MEMBER' | 'MEMBERSHIP_ENDED' };

/** The one access decision for an article body. The server runs it; the client only renders the result. */
export function decideAccess(article: { access?: ArticleAccess; authorId?: string }, viewer: AccessViewer, now = Date.now()): AccessDecision {
  if (!isMembersOnly(article.access)) return { access: 'FULL', reason: 'FREE' };
  const uid = viewer.uid || '';
  if (uid && article.authorId === uid) return { access: 'FULL', reason: 'AUTHOR' };
  if (viewer.isOutletStaff) return { access: 'FULL', reason: 'STAFF' };
  if (viewer.isAdmin) return { access: 'FULL', reason: 'ADMIN' };
  if (!uid) return { access: 'PREVIEW', reason: 'SIGNED_OUT' };
  if (membershipActive(viewer.membership, now)) return { access: 'FULL', reason: 'MEMBER' };
  return { access: 'PREVIEW', reason: viewer.membership ? 'MEMBERSHIP_ENDED' : 'NOT_MEMBER' };
}

/** Outlet owner, or staff of the org that owns it (same staff lists the rest of the platform trusts). */
export function isOutletStaff(pub: { ownerId?: string; orgId?: string } | null | undefined, org: Record<string, any> | null | undefined, uid: string | null | undefined): boolean {
  if (!pub || !uid) return false;
  if (pub.ownerId === uid) return true;
  if (!pub.orgId || !org) return false;
  const inList = (k: string) => Array.isArray(org[k]) && org[k].includes(uid);
  return org.creatorId === uid || inList('itAdminUids') || inList('staffUids') || inList('seniorPastorUids');
}

/** Map a Stripe subscription state onto a membership status (used by the subscription webhooks). */
export function membershipStatusFromStripe(sub: { status?: string } | null | undefined, deleted: boolean): OutletMemberRecord['status'] {
  const st = sub?.status || '';
  if (deleted || st === 'canceled' || st === 'incomplete_expired') return 'CANCELLED';
  if (st === 'past_due' || st === 'unpaid' || st === 'paused') return 'PAUSED';
  return 'ACTIVE';
}

// ── public face / private body ──────────────────────────────────────────────────

/** The free preview: the first paragraphs of text, capped. Authors can pick an explicit cut (block count). */
export function previewFromBlocks(blocks: ArticleBlock[] | undefined, paragraphs = PREVIEW_PARAGRAPHS): string {
  const out: string[] = [];
  for (const b of blocks || []) {
    if (out.length >= paragraphs) break;
    if ((b.type === 'TEXT' || b.type === 'QUOTE') && b.content?.trim()) out.push(stripHtml(b.content).trim());
  }
  let text = out.join('\n\n');
  if (text.length > PREVIEW_MAX_CHARS) text = `${text.slice(0, PREVIEW_MAX_CHARS).replace(/\s+\S*$/, '')}…`;
  return text;
}

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');

/**
 * Split article fields for a members-only publish: what may sit on the public doc, and what must go to
 * articles/{id}/private/body. The public doc keeps an empty `blocks` list (the rules require the field).
 */
export function splitForMembers<T extends Record<string, unknown>>(fields: T): { publicFields: Record<string, unknown>; privateBody: Record<string, unknown> } {
  const publicFields: Record<string, unknown> = { ...fields };
  const privateBody: Record<string, unknown> = {};
  for (const k of PRIVATE_BODY_FIELDS) {
    if (k in fields) privateBody[k] = fields[k];
    delete publicFields[k];
  }
  publicFields.blocks = [];
  publicFields.bodyText = '';
  publicFields.bodyHtml = '';
  publicFields.draft = null;
  publicFields.preview = previewFromBlocks((fields.blocks as ArticleBlock[]) || []);
  publicFields.bodyPrivate = true;
  return { publicFields, privateBody };
}

/** True when a public article doc still carries body text it shouldn't (used by the migration + tests). */
export function publicDocLeaksBody(doc: Record<string, any>): boolean {
  if (!isMembersOnly(doc.access)) return false;
  const hasBlocks = Array.isArray(doc.blocks) && doc.blocks.some((b: any) => String(b?.content || '').trim());
  return hasBlocks || !!String(doc.bodyText || '').trim() || !!String(doc.bodyHtml || '').trim() || !!(doc.draft && Array.isArray(doc.draft.blocks) && doc.draft.blocks.length);
}

export const privateVersionId = (versionId: string) => `v_${versionId.replace(/[^A-Za-z0-9_-]/g, '_')}`;
