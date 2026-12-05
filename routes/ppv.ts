// Pay-per-view access (ppv_events/{id}.purchasedBy). Only the server writes that list (firestore.rules blocks
// clients): a free event grants on request, a paid one only after Stripe reports the checkout paid, and a full
// refund takes it back. The price and the payee come from the event document, never from the request.
// Money is routed by services/payments/directRoute: Plajah never holds it.
import express from 'express';
import { paymentRouting, type SaleRoute } from '../services/payments/directRoute';
import type { SaleBreakdown } from '../services/payments/saleFees';

export const PPV_TYPE = 'ppv_ticket';
/** Stripe's smallest USD charge. */
const MIN_CHARGE_CENTS = 50;

export interface PpvStoreDeps {
  /** Add the buyer to ppv_events/{id}.purchasedBy. False when it wasn't written. Safe to repeat. */
  addBuyer(eventId: string, uid: string): Promise<boolean>;
  removeBuyer(eventId: string, uid: string): Promise<boolean>;
  /** ppvPurchases/{id}: one row per payment, server-only. */
  getPurchase(id: string): Promise<Record<string, any> | null>;
  savePurchase(id: string, fields: Record<string, unknown>): Promise<boolean>;
  /** Every payment this person made for this event. Must throw on a failed read, not return []. */
  purchasesFor(eventId: string, uid: string): Promise<Array<Record<string, any>>>;
  now(): number;
}

export interface PpvRouterDeps extends PpvStoreDeps {
  getEvent(eventId: string): Promise<Record<string, any> | null>;
  prepareSale(sellerUid: string, grossCents: number): Promise<{ ok: false; error: string } | { ok: true; route: SaleRoute; fees: SaleBreakdown; meta: Record<string, string> }>;
  createCheckout(params: Record<string, any>): Promise<{ url?: string | null }>;
  origin(req: any): string;
  authMiddleware: express.RequestHandler;
  requireRegisteredUser: express.RequestHandler;
}

/** The event's price in cents: 0 is free, null means it can't be sold (missing, negative, or under Stripe's minimum). */
export function ppvPriceCents(price: unknown): number | null {
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return null;
  if (price === 0) return 0;
  const cents = Math.round(price * 100);
  return cents >= MIN_CHARGE_CENTS ? cents : null;
}

export function createPpvRouter(d: PpvRouterDeps): express.Router {
  const router = express.Router();

  // Get access: { granted: true } when nothing is owed, otherwise { url } for Stripe Checkout.
  router.post('/:eventId/access', d.authMiddleware, d.requireRegisteredUser, async (req: any, res) => {
    try {
      const uid = String(req.uid);
      const eventId = String(req.params.eventId);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(eventId)) return res.status(400).json({ error: 'Invalid event' });
      const ev = await d.getEvent(eventId);
      if (!ev) return res.status(404).json({ error: 'Event not found' });
      const owner = String(ev.ownerId || '');
      if (!owner) return res.status(400).json({ error: 'This event has no organizer' });
      if (owner === uid) return res.json({ granted: true, reason: 'owner' });
      if (Array.isArray(ev.purchasedBy) && ev.purchasedBy.includes(uid)) return res.json({ granted: true, reason: 'already' });

      const cents = ppvPriceCents(ev.price);
      if (cents === null) return res.status(400).json({ error: 'This event does not have a valid ticket price' });
      if (cents === 0) {
        if (!(await d.addBuyer(eventId, uid))) return res.status(502).json({ error: 'Could not save your ticket. Please try again.' });
        return res.json({ granted: true, reason: 'free' });
      }
      if (ev.status === 'ENDED') return res.status(400).json({ error: 'This event has ended' });

      const sale = await d.prepareSale(owner, cents);
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const title = String(ev.title || 'Live event').slice(0, 200);
      const origin = d.origin(req);
      const session = await d.createCheckout({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{ price_data: { currency: 'usd', product_data: { name: `${title} — Pay-per-view ticket` }, unit_amount: cents }, quantity: 1 }],
        success_url: `${origin}/?ppv_purchased=${eventId}`,
        cancel_url: `${origin}/?ppv_cancelled=${eventId}`,
        metadata: { type: PPV_TYPE, uid, creatorUid: owner, eventId, title, ...sale.meta },
        // Mirrored onto the PaymentIntent so a later charge.refunded can find the ticket.
        payment_intent_data: { ...paymentRouting(sale.route, sale.fees), metadata: { type: PPV_TYPE, uid, eventId } },
      });
      if (!session.url) throw new Error('No checkout URL');
      res.json({ url: session.url });
    } catch (e: any) {
      console.error('[PPV] access failed:', e?.message || e);
      res.status(500).json({ error: 'Could not start checkout' });
    }
  });

  return router;
}

const idOf = (v: any): string => (typeof v === 'string' ? v : v?.id) || '';

/**
 * checkout.session.completed from the signature-checked webhook. Safe to repeat.
 * False means the ticket wasn't saved and Stripe should send the event again.
 */
export async function fulfilPpvCheckout(session: any, d: PpvStoreDeps): Promise<boolean> {
  const meta = session?.metadata || {};
  if (meta.type !== PPV_TYPE) return true;
  const uid = String(meta.uid || ''), eventId = String(meta.eventId || '');
  if (session.mode !== 'payment' || session.payment_status !== 'paid' || !uid || !eventId) return true;
  const paymentIntentId = idOf(session.payment_intent);
  const purchaseId = paymentIntentId || String(session.id);
  // A refund that arrived first stays in force.
  if ((await d.getPurchase(purchaseId))?.refundedAt) return true;
  const saved = await d.savePurchase(purchaseId, {
    eventId, uid, ownerUid: String(meta.creatorUid || ''), sessionId: String(session.id),
    paymentIntentId, amountCents: Number(session.amount_total) || 0, paidAt: d.now(),
  });
  return saved && d.addBuyer(eventId, uid);
}

/**
 * charge.refunded: a full refund takes the ticket back, unless another payment for the same event still stands.
 * `meta` is the charge's or its PaymentIntent's metadata. False means try again.
 */
export async function revokePpvOnRefund(charge: any, meta: Record<string, any>, d: PpvStoreDeps): Promise<boolean> {
  if (!charge?.refunded && !(charge?.amount_refunded >= charge?.amount)) return true;
  const uid = String(meta?.uid || ''), eventId = String(meta?.eventId || '');
  const paymentIntentId = idOf(charge?.payment_intent);
  if (meta?.type !== PPV_TYPE || !uid || !eventId || !paymentIntentId) return true;
  if (!(await d.savePurchase(paymentIntentId, { eventId, uid, paymentIntentId, refundedAt: d.now() }))) return false;
  const rows = await d.purchasesFor(eventId, uid);
  if (rows.some(r => !r.refundedAt && r.paymentIntentId !== paymentIntentId)) return true;
  return d.removeBuyer(eventId, uid);
}
