// Outlet memberships + the server-side paywall for members-only articles.
//
//   GET  /api/outlets/:id/membership         tiers, payout readiness, the exact split per price, the viewer's membership
//   POST /api/outlets/:id/membership         set tiers (outlet owner / org staff), validated server-side
//   POST /api/outlets/:id/join               Stripe subscription checkout, paid straight to the outlet (no held money)
//   POST /api/outlets/:id/cancel | /resume   two-tap cancel; access runs to the end of the paid period
//   GET  /api/articles/:id/body              full text for readers the server lets in, preview for everyone else
//   GET  /api/articles/:id/version/:vid      a frozen Tutto bundle, same access decision
//   POST /api/articles/:id/private-body      author stores a members-only body / version bundle / draft
//
// Members-only bodies live in articles/{id}/private/* and outletMemberships/*. Neither has a Firestore rules match,
// so clients are denied by default; only this server (admin REST) reads them. Rules: services/journalist/paywallCore.ts.

import express, { Router } from 'express';
import { fsGet, fsSet, fsPatch, fsList } from '../services/firebaseAdminRest';
import { saleBreakdown, type SaleBreakdown } from '../services/payments/saleFees';
import { saleMeta, subscriptionRouting, type SaleRoute } from '../services/payments/directRoute';
import {
  decideAccess, isMembersOnly, isOutletStaff, membershipActive, membershipDocId, priceFor, privateVersionId, validateTiers,
  previewFromBlocks, membershipStatusFromStripe,
} from '../services/journalist/paywallCore';
import type { OutletTier } from '../services/journalist/types';
import { isEmbargoed } from '../services/journalist/embargo';

export interface OutletMembershipDeps {
  authMiddleware: (req: any, res: any, next: any) => void;
  /** uid for a Bearer token, or null. Used where signing in is optional (reading an article). */
  uidFromToken: (token: string) => Promise<string | null>;
  isPlatformAdminReq: (req: any) => Promise<boolean>;
  getStripe: () => any;
  trustedRequestOrigin: (req: any) => string;
  stripeTestMode: boolean;
  /** Connected account for an org (organizations/{id}/private/finance), or undefined. */
  orgStripeAccount: (orgId: string) => Promise<string | undefined>;
  /** Stripe says the account can take payouts. */
  canReceive: (account: string) => Promise<boolean>;
  /** The org's / business's / person's Plajah+ (waives the 5% fee). */
  hasPlajahPlus: (entityId: string) => Promise<boolean>;
}

const MEMBERSHIPS = 'outletMemberships';
const bad = (res: any, status: number, error: string, extra: Record<string, unknown> = {}) => res.status(status).json({ error, ...extra });

async function readPub(id: string): Promise<Record<string, any> | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  const p = await fsGet(`publications/${id}`);
  return p ? { ...p, id } : null;
}
const readOrg = async (orgId?: string) => (orgId && /^[A-Za-z0-9_-]{1,128}$/.test(orgId) ? fsGet(`organizations/${orgId}`) : null);
const tiersOf = (pub: Record<string, any> | null): OutletTier[] => {
  const v = validateTiers(pub?.membership?.tiers || []);
  return v.ok ? v.tiers : [];   // a hand-edited doc that fails validation sells nothing
};

export function createOutletMembershipRouter(deps: OutletMembershipDeps): Router {
  const r = Router();
  const json = express.json({ limit: '1mb' });
  const bigJson = express.json({ limit: '2mb' });

  /** Signing in is optional on read routes: a bad or missing token just means "signed out". */
  const optionalUid = async (req: any): Promise<string | null> => {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return null;
    try { return await deps.uidFromToken(h.slice(7)); } catch { return null; }
  };

  /** Where an outlet's sales pay out, and whether its fee is waived. */
  async function payeeFor(pub: Record<string, any>): Promise<{ account?: string; feeWaived: boolean }> {
    const entity = pub.orgId || pub.ownerId;
    const feeWaived = entity ? await deps.hasPlajahPlus(String(entity)).catch(() => false) : false;
    if (deps.stripeTestMode) return { account: process.env.STRIPE_TEST_DESTINATION || undefined, feeWaived };
    let account = pub.orgId ? await deps.orgStripeAccount(String(pub.orgId)) : undefined;
    if (!account && pub.ownerId) account = (await fsGet(`users/${pub.ownerId}`))?.stripeConnectAccountId || undefined;
    if (account && !(await deps.canReceive(account))) account = undefined;
    return { account, feeWaived };
  }

  const splitView = (cents: number, fees: SaleBreakdown) => ({
    priceCents: cents, outletCents: fees.sellerCents, plajahFeeCents: fees.platformFeeCents, processingCents: fees.processingCents, feePct: fees.feePct,
  });

  // ── pricing ─────────────────────────────────────────────────────────────────

  r.get('/outlets/:id/membership', async (req: any, res) => {
    try {
      const pub = await readPub(String(req.params.id));
      if (!pub) return bad(res, 404, 'Outlet not found');
      const tiers = tiersOf(pub);
      const uid = await optionalUid(req);
      const [{ account, feeWaived }, mem, org] = await Promise.all([
        tiers.length ? payeeFor(pub) : Promise.resolve({ account: undefined, feeWaived: false }),
        uid ? fsGet(`${MEMBERSHIPS}/${membershipDocId(pub.id, uid)}`) : Promise.resolve(null),
        uid ? readOrg(pub.orgId) : Promise.resolve(null),
      ]);
      res.json({
        publicationId: pub.id, name: pub.name || '', ready: !!account,
        tiers: tiers.map(t => ({
          ...t,
          monthlySplit: splitView(t.monthlyCents, saleBreakdown(t.monthlyCents, feeWaived)),
          ...(t.annualCents ? { annualSplit: splitView(t.annualCents, saleBreakdown(t.annualCents, feeWaived)) } : {}),
        })),
        canManage: uid ? isOutletStaff(pub, org, uid) : false,
        mine: mem && mem.uid === uid ? {
          tierId: mem.tierId, tierName: mem.tierName, billingCycle: mem.billingCycle, status: mem.status,
          active: membershipActive(mem as any), cancelAtPeriodEnd: !!mem.cancelAtPeriodEnd, renewsAt: mem.renewsAt || null, trialEndsAt: mem.trialEndsAt || null,
        } : null,
      });
    } catch (e: any) {
      console.error('[Outlet] membership read failed:', e?.message || e);
      bad(res, 500, 'Could not load memberships');
    }
  });

  r.post('/outlets/:id/membership', deps.authMiddleware, json, async (req: any, res) => {
    try {
      const pub = await readPub(String(req.params.id));
      if (!pub) return bad(res, 404, 'Outlet not found');
      const org = await readOrg(pub.orgId);
      if (!isOutletStaff(pub, org, req.uid) && !(await deps.isPlatformAdminReq(req))) return bad(res, 403, 'Only the outlet owner or its org staff can set prices');
      const v = validateTiers(req.body?.tiers);
      if (v.ok === false) return bad(res, 400, v.problems[0].message, { problems: v.problems });
      const membership = { tiers: v.tiers, updatedAt: Date.now(), updatedBy: req.uid };
      if (!(await fsPatch(`publications/${pub.id}`, { membership, updatedAt: Date.now() }))) return bad(res, 500, 'Could not save prices');
      res.json({ ok: true, membership });
    } catch (e: any) {
      console.error('[Outlet] set membership failed:', e?.message || e);
      bad(res, 500, 'Could not save prices');
    }
  });

  // ── join / cancel ───────────────────────────────────────────────────────────

  r.post('/outlets/:id/join', deps.authMiddleware, json, async (req: any, res) => {
    try {
      if (req.isAnonymous) return bad(res, 403, 'Sign in with an account to become a member');
      const pub = await readPub(String(req.params.id));
      if (!pub) return bad(res, 404, 'Outlet not found');
      const tier = tiersOf(pub).find(t => t.id === String(req.body?.tierId || ''));
      const cycle = req.body?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
      const price = priceFor(tier, cycle);
      if (price.ok === false) return bad(res, 400, price.error);
      const existing = await fsGet(`${MEMBERSHIPS}/${membershipDocId(pub.id, req.uid)}`);
      if (existing && membershipActive(existing as any) && existing.tierId === tier!.id && existing.billingCycle === cycle) return bad(res, 409, 'You already have this membership');

      const { account, feeWaived } = await payeeFor(pub);
      if (!account) {
        return bad(res, 400, deps.stripeTestMode ? 'Stripe test mode: set STRIPE_TEST_DESTINATION (run scripts/stripeTestSetup.mjs).' : 'This outlet has not finished setting up payouts, so memberships are paused.');
      }
      const fees = saleBreakdown(price.cents, feeWaived);
      const route: SaleRoute = { route: 'direct', destination: account };
      const meta: Record<string, string> = {
        type: 'outlet_membership', uid: req.uid, publicationId: pub.id, creatorUid: String(pub.ownerId || ''),
        tierId: tier!.id, tierName: tier!.name, billingCycle: cycle, ...(deps.stripeTestMode ? { testMode: '1' } : {}),
        ...saleMeta(route, fees),
      };
      // A free trial only for a reader's first membership with this outlet.
      const trialDays = !existing && tier!.trialDays > 0 ? tier!.trialDays : 0;
      const origin = deps.trustedRequestOrigin(req);
      const back = typeof req.body?.returnPath === 'string' && /^\/[A-Za-z0-9/_?=&.-]{0,300}$/.test(req.body.returnPath) ? req.body.returnPath : `/?publication=${encodeURIComponent(pub.slug || pub.id)}`;
      const sep = back.includes('?') ? '&' : '?';
      const session = await deps.getStripe().checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [{
          price_data: { currency: 'usd', recurring: { interval: price.interval }, product_data: { name: `${tier!.name} — ${String(pub.name || 'Outlet')} membership` }, unit_amount: price.cents },
          quantity: 1,
        }],
        success_url: `${origin}${back}${sep}outlet_join=${encodeURIComponent(pub.id)}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}${back}`,
        metadata: meta,
        subscription_data: { ...subscriptionRouting(route, price.cents, fees), ...(trialDays ? { trial_period_days: trialDays } : {}), metadata: meta },
        client_reference_id: req.uid,
      });
      res.json({ url: session.url, split: splitView(price.cents, fees) });
    } catch (e: any) {
      console.error('[Outlet] join failed:', e?.message || e);
      bad(res, 500, 'Could not start checkout');
    }
  });

  const ownMembership = async (req: any) => {
    const pubId = String(req.params.id);
    const id = membershipDocId(pubId, req.uid);
    const m = await fsGet(`${MEMBERSHIPS}/${id}`);
    return m && m.uid === req.uid ? { id, m } : null;
  };

  r.post('/outlets/:id/cancel', deps.authMiddleware, json, async (req: any, res) => {
    try {
      const own = await ownMembership(req);
      if (!own || own.m.status === 'CANCELLED') return bad(res, 404, 'No membership to cancel');
      if (!own.m.stripeSubscriptionId) return bad(res, 400, 'This membership has no subscription');
      const sub: any = await deps.getStripe().subscriptions.update(String(own.m.stripeSubscriptionId), { cancel_at_period_end: true });
      const endsAt = periodEnd(sub) || own.m.renewsAt || null;
      await fsPatch(`${MEMBERSHIPS}/${own.id}`, { cancelAtPeriodEnd: true, cancelledAt: Date.now(), ...(endsAt ? { renewsAt: endsAt } : {}) });
      res.json({ ok: true, cancelAtPeriodEnd: true, endsAt });
    } catch (e: any) {
      console.error('[Outlet] cancel failed:', e?.message || e);
      bad(res, 500, 'Could not cancel right now');
    }
  });

  r.post('/outlets/:id/resume', deps.authMiddleware, json, async (req: any, res) => {
    try {
      const own = await ownMembership(req);
      if (!own || own.m.status !== 'ACTIVE' || !own.m.cancelAtPeriodEnd || !own.m.stripeSubscriptionId) return bad(res, 404, 'No cancelling membership found');
      await deps.getStripe().subscriptions.update(String(own.m.stripeSubscriptionId), { cancel_at_period_end: false });
      await fsPatch(`${MEMBERSHIPS}/${own.id}`, { cancelAtPeriodEnd: false });
      res.json({ ok: true, cancelAtPeriodEnd: false, renewsAt: own.m.renewsAt || null });
    } catch (e: any) {
      console.error('[Outlet] resume failed:', e?.message || e);
      bad(res, 500, 'Could not resume right now');
    }
  });

  // ── reading ─────────────────────────────────────────────────────────────────

  /** Load the article and decide what this request may read. */
  async function gate(req: any): Promise<{ status: number; error?: string; article?: Record<string, any>; full?: boolean; reason?: string; uid?: string | null }> {
    const id = String(req.params.id || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return { status: 400, error: 'Bad article id' };
    const article = await fsGet(`articles/${id}`);
    if (!article) return { status: 404, error: 'Article not found' };
    const uid = await optionalUid(req);
    const isAuthor = !!uid && article.authorId === uid;
    if (article.isPublic === false && !isAuthor && !(await deps.isPlatformAdminReq(req).catch(() => false))) return { status: 404, error: 'Article not found' };
    if (!isMembersOnly(article.access)) return { status: 200, article, full: true, reason: 'FREE', uid };
    const pubId = String(article.publicationId || '');
    const pub = pubId ? await readPub(pubId) : null;
    const [org, mem, admin] = await Promise.all([
      uid && pub ? readOrg(pub.orgId) : Promise.resolve(null),
      uid && pubId ? fsGet(`${MEMBERSHIPS}/${membershipDocId(pubId, uid)}`) : Promise.resolve(null),
      uid && !isAuthor ? deps.isPlatformAdminReq(req).catch(() => false) : Promise.resolve(false),
    ]);
    const d = decideAccess(article, { uid, isAdmin: admin, isOutletStaff: isOutletStaff(pub, org, uid), membership: mem && mem.uid === uid ? (mem as any) : null });
    // Before its release time a scheduled members article is hidden from members too, like the public reader hides it.
    if (isEmbargoed(article as any) && !['AUTHOR', 'STAFF', 'ADMIN'].includes(d.reason)) return { status: 404, error: 'Article not found' };
    return { status: 200, article, full: d.access === 'FULL', reason: d.reason, uid };
  }

  r.get('/articles/:id/body', async (req: any, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const g = await gate(req);
      if (g.status !== 200) return bad(res, g.status, g.error || 'Not found');
      const a = g.article!;
      const preview = String(a.preview || '') || previewFromBlocks(a.blocks || []);
      if (!g.full) return res.json({ access: 'PREVIEW', reason: g.reason, publicationId: a.publicationId || null, preview });
      const isAuthor = !!g.uid && a.authorId === g.uid;
      if (!a.bodyPrivate) {
        return res.json({ access: 'FULL', reason: g.reason, blocks: a.blocks || [], bodyText: a.bodyText || '', bodyHtml: a.bodyHtml || '', ...(isAuthor ? { draft: a.draft || null } : {}) });
      }
      const body = await fsGet(`articles/${req.params.id}/private/body`);
      res.json({
        access: 'FULL', reason: g.reason, blocks: body?.blocks || [], bodyText: body?.bodyText || '', bodyHtml: body?.bodyHtml || '',
        ...(isAuthor ? { draft: body?.draft || null } : {}),
      });
    } catch (e: any) {
      console.error('[Outlet] body read failed:', e?.message || e);
      bad(res, 500, 'Could not load the article');
    }
  });

  r.get('/articles/:id/version/:vid', async (req: any, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const vid = String(req.params.vid || '');
      if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(vid)) return bad(res, 400, 'Bad version id');
      const g = await gate(req);
      if (g.status !== 200) return bad(res, g.status, g.error || 'Not found');
      if (!g.full) return bad(res, 402, 'Members only', { access: 'PREVIEW', reason: g.reason, publicationId: g.article!.publicationId || null });
      const priv = await fsGet(`articles/${req.params.id}/private/${privateVersionId(vid)}`);
      let bundleJson = typeof priv?.bundleJson === 'string' ? priv.bundleJson : '';
      if (!bundleJson) {
        const pubV = await fsGet(`articles/${req.params.id}/versions/${vid}`);
        bundleJson = typeof pubV?.bundleJson === 'string' ? pubV.bundleJson : '';
      }
      if (!bundleJson) return bad(res, 404, 'Version not found');
      res.json({ versionId: vid, bundleJson });
    } catch (e: any) {
      console.error('[Outlet] version read failed:', e?.message || e);
      bad(res, 500, 'Could not load the version');
    }
  });

  // ── author writes ───────────────────────────────────────────────────────────

  r.post('/articles/:id/private-body', deps.authMiddleware, bigJson, async (req: any, res) => {
    try {
      const id = String(req.params.id || '');
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return bad(res, 400, 'Bad article id');
      const article = await fsGet(`articles/${id}`);
      if (!article) return bad(res, 404, 'Article not found');
      if (article.authorId !== req.uid) return bad(res, 403, 'Only the author can store this article');
      if (!isMembersOnly(article.access)) return bad(res, 400, 'This article is free to read; its body stays on the article');
      if (!article.publicationId) return bad(res, 400, 'A members-only article must belong to an outlet');
      const b = req.body || {};
      const now = Date.now();

      if (b.draft !== undefined) {
        // Save work in progress only. Readers never see a draft.
        const draft = b.draft === null ? null : { ...cleanBlocksPayload(b.draft), savedAt: now };
        if (!(await fsPatch(`articles/${id}/private/body`, { draft }))) return bad(res, 500, 'Could not save the draft');
        return res.json({ ok: true });
      }

      const blocks = Array.isArray(b.blocks) ? b.blocks.slice(0, 100) : null;
      if (!blocks) return bad(res, 400, 'blocks are required');
      const ok = await fsSet(`articles/${id}/private/body`, {
        blocks, bodyText: String(b.bodyText || '').slice(0, 400_000), bodyHtml: String(b.bodyHtml || '').slice(0, 600_000), draft: null, updatedAt: now, authorId: req.uid,
      });
      if (!ok) return bad(res, 500, 'Could not store the article body');

      if (typeof b.versionId === 'string' && b.versionId) {
        const vid = b.versionId;
        if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(vid)) return bad(res, 400, 'Bad version id');
        const bundleJson = String(b.bundleJson || '');
        if (!bundleJson || bundleJson.length > 950_000) return bad(res, 400, 'Version bundle missing or too large');
        const existing = await fsGet(`articles/${id}/versions/${vid}`);
        if (existing && existing.bundleJson) return bad(res, 409, 'That version is already frozen');
        // The bundle is private; the public version doc keeps only its metadata, so history still lists it.
        const okPriv = await fsSet(`articles/${id}/private/${privateVersionId(vid)}`, { versionId: vid, bundleJson, createdAt: now, authorId: req.uid });
        const okPub = existing ? true : await fsSet(`articles/${id}/versions/${vid}`, clean({
          versionId: vid, articleId: id, authorId: req.uid, createdAt: now, label: String(b.label || 'Members publish').slice(0, 80),
          bundleJson: '', bodyPrivate: true, noticeId: typeof b.noticeId === 'string' ? b.noticeId : undefined, previousVersionId: typeof b.previousVersionId === 'string' ? b.previousVersionId : undefined,
        }));
        if (!okPriv || !okPub) return bad(res, 500, 'Could not store the version');
      }
      // An article that used to be free still has public bundles from earlier publishes. Move them too.
      const moved = await privatizeVersions(id);
      res.json({ ok: true, movedVersions: moved });
    } catch (e: any) {
      console.error('[Outlet] private body write failed:', e?.message || e);
      bad(res, 500, 'Could not store the article body');
    }
  });

  return r;
}

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const cleanBlocksPayload = (d: any) => clean({
  title: String(d?.title || '').slice(0, 500), subtitle: d?.subtitle ? String(d.subtitle).slice(0, 1000) : undefined,
  coverImage: d?.coverImage ? String(d.coverImage).slice(0, 2000) : undefined, category: d?.category ? String(d.category).slice(0, 80) : undefined,
  tags: Array.isArray(d?.tags) ? d.tags.slice(0, 30).map((t: unknown) => String(t).slice(0, 60)) : undefined,
  blocks: Array.isArray(d?.blocks) ? d.blocks.slice(0, 100) : [],
});

const periodEnd = (sub: any): number | null => {
  const s = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end;
  return typeof s === 'number' && s > 0 ? s * 1000 : null;
};

/**
 * Move every public version bundle of an article into articles/{id}/private/v_*, leaving metadata only.
 * Safe to repeat. Used when an article becomes members-only and by scripts/journalist/migrateMembersBodies.
 */
export async function privatizeVersions(articleId: string): Promise<number> {
  const versions = await fsList(`articles/${articleId}/versions`, { maxDocs: 500 });
  let moved = 0;
  for (const v of versions) {
    const bundleJson = typeof v.data.bundleJson === 'string' ? v.data.bundleJson : '';
    if (!bundleJson) continue;
    const ok = await fsSet(`articles/${articleId}/private/${privateVersionId(v.id)}`, { versionId: v.id, bundleJson, createdAt: v.data.createdAt || Date.now(), authorId: v.data.authorId || '' });
    if (!ok) continue;                     // never blank the public copy unless the private one landed
    if (await fsPatch(`articles/${articleId}/versions/${v.id}`, { bundleJson: '', bodyPrivate: true })) moved++;
  }
  return moved;
}

// ── Stripe webhooks (called from server.ts) ──────────────────────────────────

/** checkout.session.completed with metadata.type === 'outlet_membership'. Safe to repeat. */
export async function onOutletCheckoutCompleted(session: any, stripe: any): Promise<boolean> {
  const meta = session?.metadata || {};
  if (meta.type !== 'outlet_membership' || !meta.publicationId || !meta.uid) return true;
  const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || '';
  const now = Date.now();
  let renewsAt = now + (meta.billingCycle === 'ANNUAL' ? 365 : 30) * 86_400_000;
  let trialEndsAt: number | undefined;
  try {
    const sub = subId ? await stripe.subscriptions.retrieve(subId) : null;
    const end = periodEnd(sub);
    if (end) renewsAt = end;
    if (sub?.trial_end) trialEndsAt = sub.trial_end * 1000;
  } catch { /* keep the estimate; subscription.updated corrects it */ }
  const id = membershipDocId(meta.publicationId, meta.uid);
  const prior = await fsGet(`${MEMBERSHIPS}/${id}`);
  const ok = await fsSet(`${MEMBERSHIPS}/${id}`, clean({
    publicationId: meta.publicationId, uid: meta.uid, tierId: meta.tierId || '', tierName: meta.tierName || '',
    billingCycle: meta.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY', status: 'ACTIVE', cancelAtPeriodEnd: false,
    renewsAt, startedAt: prior?.status === 'ACTIVE' && prior.startedAt ? prior.startedAt : now, trialEndsAt,
    stripeSubscriptionId: subId, testMode: meta.testMode === '1' ? true : undefined, updatedAt: now,
  }));
  // A reader who switched tier or cycle has a second subscription now: stop the old one so they aren't billed twice.
  if (ok && prior?.stripeSubscriptionId && prior.stripeSubscriptionId !== subId && prior.status !== 'CANCELLED') {
    await stripe.subscriptions.cancel(String(prior.stripeSubscriptionId), { prorate: true }).catch((e: any) => console.error('[Outlet] old sub cancel failed:', e?.message || e));
  }
  return ok;
}

/** customer.subscription.updated / .deleted for outlet memberships. */
export async function syncOutletSubscription(sub: any, deleted: boolean): Promise<void> {
  let id = '';
  const m0 = sub?.metadata || {};
  if (m0.type === 'outlet_membership' && m0.publicationId && m0.uid) id = membershipDocId(m0.publicationId, m0.uid);
  else return;
  const m = await fsGet(`${MEMBERSHIPS}/${id}`);
  if (!m) return;
  // An older subscription replaced by a tier switch must not overwrite the new one.
  if (m.stripeSubscriptionId && sub.id && m.stripeSubscriptionId !== sub.id) return;
  const status = membershipStatusFromStripe(sub, deleted);
  await fsPatch(`${MEMBERSHIPS}/${id}`, clean({
    status, renewsAt: periodEnd(sub) || m.renewsAt || 0, cancelAtPeriodEnd: !!sub.cancel_at_period_end, updatedAt: Date.now(),
    ...(status === 'CANCELLED' ? { cancelledAt: Date.now() } : {}),
  }));
}
