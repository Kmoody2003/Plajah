// Client calls for outlet memberships and members-only article bodies (server: routes/outletMembership.ts).
// The server makes every access decision; nothing here can unlock a body on its own.

import { auth } from '../backendService';
import type { ArticleBlock } from '../../types';
import type { OutletTier } from './types';

async function call<T = any>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const token = await auth.currentUser?.getIdToken?.().catch(() => undefined);
  const res = await fetch(path, {
    method: init.method || 'GET',
    headers: { ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export interface TierSplit { priceCents: number; outletCents: number; plajahFeeCents: number; processingCents: number; feePct: number }
export interface PricedTier extends OutletTier { monthlySplit: TierSplit; annualSplit?: TierSplit }
export interface MyOutletMembership { tierId: string; tierName: string; billingCycle: 'MONTHLY' | 'ANNUAL'; status: string; active: boolean; cancelAtPeriodEnd: boolean; renewsAt: number | null; trialEndsAt: number | null }
export interface OutletMembershipView { publicationId: string; name: string; ready: boolean; tiers: PricedTier[]; canManage: boolean; mine: MyOutletMembership | null }

export async function getOutletMembership(publicationId: string): Promise<OutletMembershipView | null> {
  const r = await call<OutletMembershipView>(`/api/outlets/${encodeURIComponent(publicationId)}/membership`);
  return r.ok ? r.data : null;
}

export async function saveOutletTiers(publicationId: string, tiers: Array<Partial<OutletTier>>): Promise<{ ok: boolean; error?: string; problems?: Array<{ tier: number; field: string; message: string }> }> {
  const r = await call<{ problems?: any[] }>(`/api/outlets/${encodeURIComponent(publicationId)}/membership`, { method: 'POST', body: { tiers } });
  return r.ok ? { ok: true } : { ok: false, error: r.data.error || 'Could not save prices', problems: r.data.problems };
}

/** Starts Stripe checkout; on success the browser leaves for Stripe. */
export async function joinOutlet(publicationId: string, tierId: string, billingCycle: 'MONTHLY' | 'ANNUAL', returnPath?: string): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) return { ok: false, error: 'Sign in to become a member.' };
  const r = await call<{ url?: string }>(`/api/outlets/${encodeURIComponent(publicationId)}/join`, { method: 'POST', body: { tierId, billingCycle, returnPath } });
  if (!r.ok || !r.data.url) return { ok: false, error: r.data.error || 'Could not start checkout' };
  window.location.href = r.data.url;
  return { ok: true };
}

export async function cancelOutletMembership(publicationId: string): Promise<{ ok: boolean; endsAt?: number | null; error?: string }> {
  const r = await call<{ endsAt?: number | null }>(`/api/outlets/${encodeURIComponent(publicationId)}/cancel`, { method: 'POST', body: {} });
  return r.ok ? { ok: true, endsAt: r.data.endsAt } : { ok: false, error: r.data.error };
}

export async function resumeOutletMembership(publicationId: string): Promise<{ ok: boolean; error?: string }> {
  const r = await call(`/api/outlets/${encodeURIComponent(publicationId)}/resume`, { method: 'POST', body: {} });
  return r.ok ? { ok: true } : { ok: false, error: r.data.error };
}

export type ArticleBodyResult =
  | { access: 'FULL'; reason: string; blocks: ArticleBlock[]; bodyText: string; bodyHtml: string; draft?: any }
  | { access: 'PREVIEW'; reason: 'SIGNED_OUT' | 'NOT_MEMBER' | 'MEMBERSHIP_ENDED'; publicationId: string | null; preview: string };

export async function fetchArticleBody(articleId: string): Promise<ArticleBodyResult | null> {
  const r = await call<ArticleBodyResult>(`/api/articles/${encodeURIComponent(articleId)}/body`);
  return r.ok ? r.data : null;
}

/** A members-only version bundle, or 'LOCKED' when the server says this reader may only see the preview. */
export async function fetchPrivateVersion(articleId: string, versionId: string): Promise<string | 'LOCKED' | null> {
  const r = await call<{ bundleJson?: string }>(`/api/articles/${encodeURIComponent(articleId)}/version/${encodeURIComponent(versionId)}`);
  if (r.status === 402) return 'LOCKED';
  return r.ok && typeof r.data.bundleJson === 'string' ? r.data.bundleJson : null;
}

export async function storePrivateBody(articleId: string, body: {
  blocks?: ArticleBlock[]; bodyText?: string; bodyHtml?: string; versionId?: string; bundleJson?: string; label?: string; noticeId?: string; previousVersionId?: string; draft?: unknown;
}): Promise<{ ok: boolean; error?: string }> {
  const r = await call(`/api/articles/${encodeURIComponent(articleId)}/private-body`, { method: 'POST', body });
  return r.ok ? { ok: true } : { ok: false, error: r.data.error || 'Could not store the members-only body' };
}

export const formatCents = (c: number) => `$${(c / 100).toFixed(c % 100 === 0 ? 0 : 2)}`;
