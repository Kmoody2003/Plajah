// services/store/shopperCore.ts — pure rules for a shopper's saved things on Plajah: the wishlist,
// named shopping lists (shareable), the cross-shop cart, and the purchase-history shape.
// No I/O here: routes/shopperAccount.ts reads/writes the doc, the browser renders it. Shared by both.

export type SavedKind = 'product' | 'merch' | 'plan' | 'content' | 'ticket';
export const SAVED_KINDS: SavedKind[] = ['product', 'merch', 'plan', 'content', 'ticket'];

/** A thing someone saved. A snapshot (title, price, image) so lists render without loading every shop. */
export interface SavedItem {
  kind: SavedKind;
  refId: string;             // product id, merch id, plan sku, content id …
  variantId?: string;
  sellerId?: string;         // shop / creator; '' for Plajah's own plans
  sellerName?: string;
  title: string;
  priceCents?: number;       // as seen when saved; the shop re-prices at checkout
  image?: string;
  href?: string;             // in-app link back to the item
  note?: string;
  addedAt: number;
}

export interface ShoppingList { id: string; name: string; items: SavedItem[]; shareToken?: string; createdAt: number; updatedAt: number }

/** One cart line. The shop re-prices and stock-checks at checkout; the snapshot is only for display. */
export interface CartLine {
  productId: string;
  variantId?: string;
  variantName?: string;
  quantity: number;
  sellerId: string;
  sellerName?: string;
  title: string;
  priceCents: number;
  image?: string;
  addedAt: number;
}

export interface ShopperDoc { wishlist: SavedItem[]; lists: ShoppingList[]; cart: CartLine[]; updatedAt: number }

/** Firestore caps a doc at 1 MiB; leave room for the other fields. */
export const MAX_DOC_BYTES = 900_000;

export const LIMITS = { wishlist: 500, lists: 50, listItems: 300, cart: 100, qty: 99, name: 80, title: 160, note: 280 } as const;

export const emptyShopper = (): ShopperDoc => ({ wishlist: [], lists: [], cart: [], updatedAt: 0 });

const ID_RE = /^[A-Za-z0-9_.:-]{1,160}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cents = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n < 100_000_000 ? n : undefined; };
// Only https images and in-app links: nothing saved can become a javascript: link on someone's screen.
const httpsUrl = (v: unknown) => { const s = str(v, 2000); return /^https:\/\//i.test(s) ? s : undefined; };
// Browsers read "\" as "/", so "/\evil.com" would leave the site: same-origin paths only, no backslashes or spaces.
const appHref = (v: unknown) => { const s = str(v, 400); return /^\/(?![/\\])[^\\\s]*$/.test(s) ? s : undefined; };

export const savedKey = (i: { kind: string; refId: string; variantId?: string }) => `${i.kind}:${i.refId}:${i.variantId || ''}`;
export const cartKey = (l: { productId: string; variantId?: string }) => `${l.productId}|${l.variantId || ''}`;

/** Clean an item from the browser. Returns null when it isn't a real item. */
export function normalizeSaved(raw: any, now: number): SavedItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = SAVED_KINDS.includes(raw.kind) ? (raw.kind as SavedKind) : null;
  const refId = str(raw.refId, 160);
  const title = str(raw.title, LIMITS.title);
  if (!kind || !ID_RE.test(refId) || !title) return null;
  const variantId = str(raw.variantId, 160);
  const sellerId = str(raw.sellerId, 160);
  const out: SavedItem = { kind, refId, title, addedAt: Number(raw.addedAt) > 0 && Number(raw.addedAt) <= now ? Number(raw.addedAt) : now };
  if (variantId && ID_RE.test(variantId)) out.variantId = variantId;
  if (sellerId && ID_RE.test(sellerId)) out.sellerId = sellerId;
  const sellerName = str(raw.sellerName, 120); if (sellerName) out.sellerName = sellerName;
  const p = cents(raw.priceCents); if (p !== undefined) out.priceCents = p;
  const img = httpsUrl(raw.image); if (img) out.image = img;
  const href = appHref(raw.href); if (href) out.href = href;
  const note = str(raw.note, LIMITS.note); if (note) out.note = note;
  return out;
}

export function normalizeCartLine(raw: any, now: number): CartLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const productId = str(raw.productId, 160), sellerId = str(raw.sellerId, 160), title = str(raw.title, LIMITS.title);
  const quantity = Math.floor(Number(raw.quantity));
  const priceCents = cents(raw.priceCents);
  if (!ID_RE.test(productId) || !ID_RE.test(sellerId) || !title || !(quantity >= 1) || priceCents === undefined) return null;
  const out: CartLine = { productId, sellerId, title, priceCents, quantity: Math.min(LIMITS.qty, quantity), addedAt: Number(raw.addedAt) > 0 && Number(raw.addedAt) <= now ? Number(raw.addedAt) : now };
  const variantId = str(raw.variantId, 160); if (variantId && ID_RE.test(variantId)) out.variantId = variantId;
  const variantName = str(raw.variantName, 80); if (variantName) out.variantName = variantName;
  const sellerName = str(raw.sellerName, 120); if (sellerName) out.sellerName = sellerName;
  const img = httpsUrl(raw.image); if (img) out.image = img;
  return out;
}

/** Read the stored doc (one JSON string) defensively: a bad row is dropped, never fatal. */
export function parseShopper(doc: Record<string, any> | null | undefined, now: number): ShopperDoc {
  if (!doc?.json) return emptyShopper();
  let raw: any;
  try { raw = JSON.parse(String(doc.json)); } catch { return emptyShopper(); }
  const lists: ShoppingList[] = (Array.isArray(raw?.lists) ? raw.lists : []).map((l: any) => ({
    id: str(l?.id, 40), name: str(l?.name, LIMITS.name) || 'List',
    items: (Array.isArray(l?.items) ? l.items : []).map((i: any) => normalizeSaved(i, now)).filter(Boolean) as SavedItem[],
    ...(typeof l?.shareToken === 'string' && /^[a-f0-9]{32,64}$/.test(l.shareToken) ? { shareToken: l.shareToken } : {}),
    createdAt: Number(l?.createdAt) || now, updatedAt: Number(l?.updatedAt) || now,
  })).filter((l: ShoppingList) => /^l_[A-Za-z0-9]{4,32}$/.test(l.id));
  return {
    wishlist: (Array.isArray(raw?.wishlist) ? raw.wishlist : []).map((i: any) => normalizeSaved(i, now)).filter(Boolean) as SavedItem[],
    lists,
    cart: (Array.isArray(raw?.cart) ? raw.cart : []).map((l: any) => normalizeCartLine(l, now)).filter(Boolean) as CartLine[],
    updatedAt: Number(raw?.updatedAt) || 0,
  };
}

export const serializeShopper = (d: ShopperDoc) => JSON.stringify(d);

export class ShopperError extends Error { constructor(public status: number, message: string) { super(message); } }

// ── Wishlist ──────────────────────────────────────────────────────────────────────────────────────

/** Add (or refresh) an item. Newest first. Same key = one row. */
export function addToWishlist(d: ShopperDoc, item: SavedItem, now: number): ShopperDoc {
  const rest = d.wishlist.filter(i => savedKey(i) !== savedKey(item));
  if (rest.length >= LIMITS.wishlist) throw new ShopperError(400, `Your wishlist holds ${LIMITS.wishlist} items. Remove a few first.`);
  return { ...d, wishlist: [item, ...rest], updatedAt: now };
}
export const removeFromWishlist = (d: ShopperDoc, key: string, now: number): ShopperDoc =>
  ({ ...d, wishlist: d.wishlist.filter(i => savedKey(i) !== key), updatedAt: now });

// ── Lists ─────────────────────────────────────────────────────────────────────────────────────────

export function createList(d: ShopperDoc, name: string, id: string, now: number): ShopperDoc {
  const n = str(name, LIMITS.name);
  if (!n) throw new ShopperError(400, 'Give the list a name.');
  if (d.lists.length >= LIMITS.lists) throw new ShopperError(400, `You can keep ${LIMITS.lists} lists. Delete one first.`);
  return { ...d, lists: [...d.lists, { id, name: n, items: [], createdAt: now, updatedAt: now }], updatedAt: now };
}

const withList = (d: ShopperDoc, id: string, now: number, fn: (l: ShoppingList) => ShoppingList): ShopperDoc => {
  if (!d.lists.some(l => l.id === id)) throw new ShopperError(404, 'That list is gone.');
  return { ...d, lists: d.lists.map(l => (l.id === id ? { ...fn(l), updatedAt: now } : l)), updatedAt: now };
};

export const renameList = (d: ShopperDoc, id: string, name: string, now: number) => {
  const n = str(name, LIMITS.name);
  if (!n) throw new ShopperError(400, 'Give the list a name.');
  return withList(d, id, now, l => ({ ...l, name: n }));
};
export const deleteList = (d: ShopperDoc, id: string, now: number): ShopperDoc =>
  ({ ...d, lists: d.lists.filter(l => l.id !== id), updatedAt: now });
export const addToList = (d: ShopperDoc, id: string, item: SavedItem, now: number) => withList(d, id, now, l => {
  const rest = l.items.filter(i => savedKey(i) !== savedKey(item));
  if (rest.length >= LIMITS.listItems) throw new ShopperError(400, `A list holds ${LIMITS.listItems} items.`);
  return { ...l, items: [...rest, item] };
});
export const removeFromList = (d: ShopperDoc, id: string, key: string, now: number) =>
  withList(d, id, now, l => ({ ...l, items: l.items.filter(i => savedKey(i) !== key) }));
export const setListShare = (d: ShopperDoc, id: string, token: string | undefined, now: number) =>
  withList(d, id, now, l => { const { shareToken: _old, ...rest } = l; return token ? { ...rest, shareToken: token } : rest; });

/** What a shared-list link shows: the name and items, never the owner's id or private notes. */
export const publicList = (l: ShoppingList, ownerName?: string) => ({
  name: l.name, ownerName: ownerName || '', updatedAt: l.updatedAt,
  items: l.items.map(({ note: _n, ...i }) => i),
});

// ── Cart ──────────────────────────────────────────────────────────────────────────────────────────

/** Replace the lines a shop page knows about (`scope` = its product ids); lines from other shops stay. */
export function replaceCartScope(d: ShopperDoc, lines: CartLine[], scope: string[] | null, now: number): ShopperDoc {
  const inScope = scope ? new Set(scope) : null;
  const keep = inScope ? d.cart.filter(l => !inScope.has(l.productId)) : [];
  const seen = new Set<string>();
  const merged: CartLine[] = [];
  for (const l of [...keep, ...lines]) {
    const k = cartKey(l);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(l);
  }
  if (merged.length > LIMITS.cart) throw new ShopperError(400, `Your cart holds ${LIMITS.cart} items.`);
  return { ...d, cart: merged, updatedAt: now };
}

/** Sign-in merge: what this device saved while signed out joins the account (account rows win ties). */
export function mergeLocal(d: ShopperDoc, local: { wishlist?: SavedItem[]; cart?: CartLine[] }, now: number): ShopperDoc {
  const wk = new Set(d.wishlist.map(savedKey));
  const wishlist = [...d.wishlist, ...(local.wishlist || []).filter(i => !wk.has(savedKey(i)))].slice(0, LIMITS.wishlist);
  const ck = new Set(d.cart.map(cartKey));
  const cart = [...d.cart, ...(local.cart || []).filter(l => !ck.has(cartKey(l)))].slice(0, LIMITS.cart);
  if (wishlist.length === d.wishlist.length && cart.length === d.cart.length) return d;
  return { ...d, wishlist, cart, updatedAt: now };
}

/** Cart grouped by shop. Money goes straight to each shop, so each shop checks out on its own. */
export function cartByShop(cart: CartLine[]) {
  const m = new Map<string, { sellerId: string; sellerName: string; lines: CartLine[]; subtotalCents: number; count: number }>();
  for (const l of cart) {
    const g = m.get(l.sellerId) || { sellerId: l.sellerId, sellerName: l.sellerName || 'Shop', lines: [], subtotalCents: 0, count: 0 };
    g.lines.push(l);
    g.subtotalCents += l.priceCents * l.quantity;
    g.count += l.quantity;
    if (!g.sellerName && l.sellerName) g.sellerName = l.sellerName;
    m.set(l.sellerId, g);
  }
  return [...m.values()];
}

// ── Purchase history ─────────────────────────────────────────────────────────────────────────────

export type PurchaseKind = 'shop' | 'merch' | 'content' | 'ticket' | 'credits' | 'plan' | 'plus' | 'topup' | 'other';
export type PurchaseStatus = 'paid' | 'pending' | 'refunded' | 'partially_refunded' | 'cancelled' | 'failed' | 'expired';

export interface Purchase {
  id: string;
  kind: PurchaseKind;
  title: string;
  detail?: string;           // "2 items · Ship" / "Monthly" / "Rental"
  seller?: string;
  amountCents: number;
  refundedCents: number;
  currency: string;
  at: number;
  status: PurchaseStatus;
  fulfillment?: string;      // order progress: Confirmed / Preparing / Shipped …
  receiptUrl?: string;       // Stripe receipt or hosted invoice
  invoicePdf?: string;
  orderUrl?: string;         // in-app order page / ticket
  refs: { sessionId?: string; paymentIntentId?: string; subscriptionId?: string; invoiceId?: string };
}

export const KIND_LABEL: Record<PurchaseKind, string> = {
  shop: 'Shop order', merch: 'Merch', content: 'Music, films & books', ticket: 'Tickets', credits: 'Credits',
  plan: 'Plans & storage', plus: 'Plajah+', topup: 'Downloads top-up', other: 'Other',
};

export const STATUS_LABEL: Record<PurchaseStatus, string> = {
  paid: 'Paid', pending: 'Awaiting payment', refunded: 'Refunded', partially_refunded: 'Partly refunded',
  cancelled: 'Cancelled', failed: 'Payment failed', expired: 'Not completed',
};

const ms = (v: unknown) => { const n = Number(v); return !Number.isFinite(n) || n <= 0 ? 0 : n < 1e12 ? n * 1000 : n; };
const safeUrl = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : undefined);
const items = (v: unknown): any[] => { if (Array.isArray(v)) return v; try { const a = JSON.parse(String(v || '[]')); return Array.isArray(a) ? a : []; } catch { return []; } };

/** storeOrders row (server order spine: online, kiosk, POS) for this buyer. */
export function fromStoreOrder(id: string, o: Record<string, any>): Purchase {
  const lines = items(o.items);
  const total = Number(o.totalCents) || (Number(o.subtotalCents) || 0) + (Number(o.shippingCents) || 0) + (o.taxInclusive ? 0 : Number(o.taxCents) || 0);
  const refunded = Number(o.refundedCents) || 0;
  const s = String(o.status || '');
  const status: PurchaseStatus = s === 'PENDING_PAYMENT' ? 'pending' : s === 'EXPIRED' ? 'expired' : s === 'CANCELLED' ? 'cancelled'
    : s === 'REFUNDED' ? 'refunded' : refunded > 0 || o.partiallyRefunded ? 'partially_refunded' : 'paid';
  const count = lines.reduce((t, l) => t + (Number(l.qty) || 1), 0);
  const FULFIL: Record<string, string> = { CONFIRMED: 'Confirmed', PREPARING: 'Preparing', READY: 'Ready for pickup', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered', COMPLETED: 'Done', SHIPPED: 'Shipped' };
  return {
    id: `so:${id}`, kind: 'shop',
    title: lines[0]?.title ? `${lines[0].title}${lines.length > 1 ? ` + ${lines.length - 1} more` : ''}` : 'Shop order',
    detail: `${count || lines.length} item${(count || lines.length) === 1 ? '' : 's'}${o.fulfillment ? ` · ${o.fulfillment === 'SHIP' ? 'Shipping' : 'Pickup'}` : ''}`,
    seller: String(o.shopName || o.businessName || '') || undefined,
    amountCents: total, refundedCents: refunded, currency: 'usd', at: ms(o.createdAt), status,
    ...(FULFIL[s] ? { fulfillment: FULFIL[s] } : {}),
    ...(/^[a-f0-9]{48}$/.test(String(o.statusToken || '')) ? { orderUrl: `/o/${o.statusToken}` } : {}),
    refs: { ...(o.stripeSessionId ? { sessionId: String(o.stripeSessionId) } : {}), ...(o.paymentIntentId ? { paymentIntentId: String(o.paymentIntentId) } : {}) },
  };
}

/** merch_orders keep their items as itemsJson (server.ts /api/merch/checkout). */
function merchTitle(o: Record<string, any>): string {
  if (o.title || o.productTitle) return String(o.title || o.productTitle);
  const its = items(o.itemsJson);
  const first = its[0]?.name || its[0]?.title || its[0]?.productName;
  return first ? `${String(first).slice(0, 120)}${its.length > 1 ? ` + ${its.length - 1} more` : ''}` : 'Merch order';
}

export function fromMerchOrder(id: string, o: Record<string, any>): Purchase {
  const s = String(o.status || '');
  const status: PurchaseStatus = s === 'pending_payment' ? 'pending' : s === 'refunded' ? 'refunded' : s === 'cancelled' ? 'cancelled' : 'paid';
  const FULFIL: Record<string, string> = { paid: 'Confirmed', fulfillment_submitted: 'Sent to the printer', shipped: 'Shipped', delivered: 'Delivered' };
  return {
    id: `mo:${id}`, kind: 'merch', title: merchTitle(o),
    amountCents: Math.round((Number(o.totalUsd) || Number(o.subtotalUsd) || 0) * 100), refundedCents: Math.round((Number(o.refundedUsd) || 0) * 100),
    currency: 'usd', at: ms(o.createdAt || o.timestamp || o.paidAt), status, ...(FULFIL[s] ? { fulfillment: FULFIL[s] } : {}),
    refs: { ...(o.stripeSessionId ? { sessionId: String(o.stripeSessionId) } : {}) },
  };
}

export function fromTicket(id: string, t: Record<string, any>): Purchase {
  const s = String(t.status || '');
  const qty = Number(t.quantity) || 1;
  return {
    // The webhook stores the event id as eventTitle; never show a raw id as a title.
    id: `tk:${id}`, kind: 'ticket', title: t.eventTitle && t.eventTitle !== t.eventId && !/^[A-Za-z0-9_-]{15,}$/.test(String(t.eventTitle)) ? String(t.eventTitle) : 'Event ticket',
    detail: `${qty} × ${t.tierName || 'Ticket'}${t.orderNumber ? ` · ${t.orderNumber}` : ''}`,
    amountCents: Number(t.totalPriceCents) || 0, refundedCents: s === 'REFUNDED' ? Number(t.totalPriceCents) || 0 : 0,
    currency: 'usd', at: ms(t.createdAt),
    status: s === 'REFUNDED' ? 'refunded' : s === 'CANCELLED' || s === 'VOID' ? 'cancelled' : 'paid',
    fulfillment: s === 'USED' ? 'Checked in' : s === 'VALID' ? 'Ready' : undefined,
    orderUrl: `/?view=tickets&ticket=${encodeURIComponent(id)}`,
    refs: { ...(t.stripePaymentIntentId ? { paymentIntentId: String(t.stripePaymentIntentId) } : {}) },
  };
}

/** users/{uid}/contentLicenses row (album, track, book, film). */
export function fromLicense(id: string, l: Record<string, any>, now: number): Purchase {
  const KIND: Record<string, string> = { album: 'Album', track: 'Track', book: 'Book', film: 'Film' };
  const k = String(l.workKind || l.kind || id.split('_')[0] || '');
  const rental = String(l.grant || '') === 'RENTAL';
  const revoked = !!l.revokedAt && String(l.revokeReason || '') === 'refund';
  const exp = Number(l.expiresAt) || 0;
  return {
    id: `cl:${id}`, kind: 'content', title: String(l.title || l.workTitle || `${KIND[k] || 'Content'}`),
    detail: `${KIND[k] || 'Content'}${rental ? ' rental' : ''}${rental && exp && !revoked ? (exp > now ? ' · watch until ' + new Date(exp).toISOString().slice(0, 10) : ' · ended') : ''}`,
    seller: String(l.creatorName || '') || undefined,
    amountCents: Number(l.priceCents) || 0, refundedCents: revoked ? Number(l.priceCents) || 0 : 0,
    currency: String(l.currency || 'usd').toLowerCase(), at: ms(l.issuedAt), status: revoked ? 'refunded' : 'paid',
    refs: { ...(l.paymentRef ? { paymentIntentId: String(l.paymentRef) } : {}) },
  };
}

/** Org purchases belong to the org's billing, not to whichever staff member clicked Buy. */
export const isOrgPurchase = (m: Record<string, any> | null | undefined) =>
  !!m && (m.buyer === 'org' || !!m.orgId || m.type === 'plajahplus_entity' || (!!m.subscriberKey && m.subscriberKey !== m.uid));

/** Is this Stripe Checkout session the caller's own purchase? Ids in metadata decide; else the email our server set. */
export function ownCheckoutSession(s: Record<string, any>, uid: string, email: string): boolean {
  const m = s?.metadata || {};
  if (isOrgPurchase(m)) return false;
  const ids = [m.uid, m.buyerUid, m.subscriberKey, s?.client_reference_id].filter(Boolean).map(String);
  if (ids.length) return ids.includes(uid);
  return !!email && String(s?.customer_email || '').toLowerCase() === email.toLowerCase();
}

/** What a Checkout session's metadata.type means for the buyer. Unknown types still show, as "Other". */
export function kindOfMeta(meta: Record<string, any> | null | undefined): PurchaseKind {
  const t = String(meta?.type || '');
  if (t === 'store_order') return 'shop';
  if (t === 'merch_order') return 'merch';
  if (t === 'content_purchase' || t === 'copy_pool' || t === 'digital_sale') return 'content';
  if (t === 'event_ticket') return 'ticket';
  if (t === 'gencloud_pack') return 'credits';
  if (t === 'plajahplus' || t === 'plajahplus_entity') return 'plus';
  if (t === 'plan_catalog') return String(meta?.sku) === 'downloads_tb' ? 'topup' : 'plan';
  return 'other';
}

const TITLE_FOR: Partial<Record<PurchaseKind, string>> = { credits: 'Credit pack', plus: 'Plajah+', topup: 'Extra send downloads', plan: 'Plajah plan' };

/** A Stripe Checkout session (expanded payment_intent.latest_charge) → purchase. */
export function fromCheckoutSession(s: Record<string, any>, names?: { title?: string }): Purchase {
  const meta = s.metadata || {};
  const kind = kindOfMeta(meta);
  const pi = typeof s.payment_intent === 'object' && s.payment_intent ? s.payment_intent : null;
  const charge = pi && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
  const total = Number(s.amount_total) || 0;
  const refunded = Number(charge?.amount_refunded) || 0;
  const status: PurchaseStatus = s.status === 'expired' ? 'expired' : s.payment_status === 'unpaid' && s.status === 'open' ? 'pending'
    : charge?.refunded || (refunded > 0 && refunded >= total) ? 'refunded' : refunded > 0 ? 'partially_refunded'
    : s.payment_status === 'paid' || s.payment_status === 'no_payment_required' ? 'paid' : 'pending';
  return {
    id: `cs:${s.id}`, kind,
    title: names?.title || String(meta.title || meta.productName || '') || TITLE_FOR[kind] || KIND_LABEL[kind],
    ...(s.mode === 'subscription' ? { detail: 'First payment' } : meta.quantity && kind === 'topup' ? { detail: `${meta.quantity} TB` } : {}),
    amountCents: total, refundedCents: refunded, currency: String(s.currency || 'usd'), at: ms(s.created), status,
    ...(safeUrl(charge?.receipt_url) ? { receiptUrl: safeUrl(charge?.receipt_url) } : {}),
    refs: { sessionId: String(s.id), ...(pi?.id || typeof s.payment_intent === 'string' ? { paymentIntentId: String(pi?.id || s.payment_intent) } : {}),
      ...(s.subscription ? { subscriptionId: String(typeof s.subscription === 'string' ? s.subscription : s.subscription.id) } : {}) },
  };
}

/** A Stripe invoice (subscription renewals: plans, storage, Film, Plajah+). */
export function fromInvoice(inv: Record<string, any>): Purchase | null {
  if (!inv?.id || inv.status === 'draft' || inv.status === 'void') return null;
  const meta = inv.subscription_details?.metadata || inv.parent?.subscription_details?.metadata || inv.metadata || {};
  const kind = kindOfMeta(meta) === 'other' ? 'plan' : kindOfMeta(meta);
  const line = inv.lines?.data?.[0];
  // Refunds made in the Stripe dashboard or refunds API show on the charge, not as credit notes.
  const charge = inv.charge && typeof inv.charge === 'object' ? inv.charge : null;
  const credited = Math.max(Number(inv.post_payment_credit_notes_amount) || 0, Number(charge?.amount_refunded) || 0);
  const total = Number(inv.amount_paid) || Number(inv.total) || 0;
  const status: PurchaseStatus = inv.status === 'paid' ? ((charge?.refunded || credited >= total) && total > 0 ? 'refunded' : credited > 0 ? 'partially_refunded' : 'paid')
    : inv.status === 'uncollectible' ? 'failed' : 'pending';
  const sub = inv.subscription || inv.parent?.subscription_details?.subscription;
  return {
    id: `in:${inv.id}`, kind,
    // Stripe writes "1 × Plajah+ All Access (at $20.00 / month)"; show the plan name.
    title: (String(line?.description || '').replace(/^\d+\s*×\s*/, '').replace(/\s*\(at [^)]*\)\s*$/, '') || TITLE_FOR[kind] || 'Subscription').slice(0, 160),
    detail: inv.billing_reason === 'subscription_create' ? 'First payment' : inv.billing_reason === 'subscription_cycle' ? 'Renewal' : inv.billing_reason === 'subscription_update' ? 'Plan change' : undefined,
    amountCents: total, refundedCents: credited, currency: String(inv.currency || 'usd'), at: ms(inv.status_transitions?.paid_at || inv.created), status,
    ...(safeUrl(inv.hosted_invoice_url) ? { receiptUrl: safeUrl(inv.hosted_invoice_url) } : {}),
    ...(safeUrl(inv.invoice_pdf) ? { invoicePdf: safeUrl(inv.invoice_pdf) } : {}),
    refs: { invoiceId: String(inv.id), ...(sub ? { subscriptionId: String(typeof sub === 'string' ? sub : sub.id) } : {}) },
  };
}

/**
 * One history from every source. Plajah's own records win for status and fulfilment; Stripe fills in the
 * receipt and the refund state. A subscription's first checkout is dropped when its invoice is listed.
 */
export function mergePurchases(records: Purchase[], stripe: Purchase[], now = Date.now()): Purchase[] {
  const bySession = new Map<string, Purchase>(), byPi = new Map<string, Purchase>();
  for (const p of stripe) {
    if (p.refs.sessionId) bySession.set(p.refs.sessionId, p);
    if (p.refs.paymentIntentId) byPi.set(p.refs.paymentIntentId, p);
  }
  const used = new Set<Purchase>();
  const out: Purchase[] = records.map(r => {
    const s = (r.refs.sessionId && bySession.get(r.refs.sessionId)) || (r.refs.paymentIntentId && byPi.get(r.refs.paymentIntentId)) || null;
    if (!s) return r;
    used.add(s);
    const refundedCents = Math.max(r.refundedCents, s.refundedCents);
    const status: PurchaseStatus = r.status === 'pending' && s.status === 'paid' ? 'paid'
      : refundedCents > 0 && refundedCents >= r.amountCents && r.amountCents > 0 ? 'refunded'
      : refundedCents > 0 && r.status === 'paid' ? 'partially_refunded' : r.status;
    return { ...r, refundedCents, status, amountCents: r.amountCents || s.amountCents, receiptUrl: r.receiptUrl || s.receiptUrl,
      refs: { ...s.refs, ...r.refs } };
  });
  const invoicedSubs = new Set(stripe.filter(p => p.refs.invoiceId && p.refs.subscriptionId).map(p => p.refs.subscriptionId));
  for (const s of stripe) {
    if (used.has(s)) continue;
    if (s.refs.sessionId && s.refs.subscriptionId && invoicedSubs.has(s.refs.subscriptionId)) continue;
    out.push(s);
  }
  // A checkout someone walked away from isn't a purchase: showing it with a price reads like a charge.
  // Unpaid ones stay for a day (payment may still be finishing), then drop out.
  return out.filter(p => p.status !== 'expired' && !(p.status === 'pending' && p.at && now - p.at > 86_400_000))
    .sort((a, b) => b.at - a.at);
}

export function filterPurchases(list: Purchase[], f: { kind?: string; q?: string }): Purchase[] {
  const q = (f.q || '').trim().toLowerCase();
  return list.filter(p => (!f.kind || f.kind === 'all' || p.kind === f.kind)
    && (!q || `${p.title} ${p.detail || ''} ${p.seller || ''} ${KIND_LABEL[p.kind]}`.toLowerCase().includes(q)));
}

export const money = (c: number, currency = 'usd') => {
  // One bad stored currency code must not blank the whole Orders page: fall back to USD.
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: String(currency || '').toUpperCase() || 'USD' }).format((c || 0) / 100); }
  catch { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((c || 0) / 100); }
};
