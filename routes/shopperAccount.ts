// routes/shopperAccount.ts — a shopper's saved things and purchase history, synced to the account.
//
// Mounted twice from server.ts:
//   /api/store/me            (authMiddleware)  wishlist, shopping lists, cart, purchase history
//   /api/store/shared-lists  (public)          read a list someone shared by link
//
//   GET    /                          → { wishlist, lists, cart, updatedAt }
//   POST   /wishlist { item }         · DELETE /wishlist/:key
//   POST   /lists { name }            · PATCH /lists/:id { name } · DELETE /lists/:id
//   POST   /lists/:id/items { item }  · DELETE /lists/:id/items/:key
//   POST   /lists/:id/share { on }    → share link on/off (a fresh token every time it's turned on)
//   PUT    /cart { lines, scope }     replace the lines one shop page knows about; other shops' lines stay
//   POST   /merge { wishlist, cart }  what a device saved while signed out joins the account
//   GET    /purchases                 → { purchases, sources } every purchase on Plajah, newest first
//
// Storage (server-only — no Firestore rule matches these collections, so clients are denied):
//   shopperAccounts/{uid}       { json, updatedAt }            the whole ShopperDoc as one JSON string
//   shopperListShares/{token}   { uid, listId, revoked }       pointer; the page reads the live list
import { Router } from 'express';
import { casUpdate, type CasStore } from '../services/casCore';
import {
  addToList, addToWishlist, createList, deleteList, mergeLocal, mergePurchases, normalizeCartLine, normalizeSaved,
  parseShopper, publicList, removeFromList, removeFromWishlist, renameList, replaceCartScope, serializeShopper,
  setListShare, ShopperError, MAX_DOC_BYTES, type Purchase, type ShopperDoc,
} from '../services/store/shopperCore';

export interface ShopperDeps {
  store: {
    get: (path: string) => Promise<Record<string, any> | null>;
    patch: (path: string, data: Record<string, unknown>) => Promise<boolean>;
  };
  /**
   * The account doc (shopperAccounts/{uid}) behind a compare-and-swap store: two taps or two devices that
   * read the same version can't both write, so no change is silently lost. Keyed by uid.
   */
  accounts: CasStore;
  /** Purchase sources. Each returns Plajah's own records for this buyer; a failing source is reported, not fatal. */
  records: Record<string, (uid: string) => Promise<Purchase[]>>;
  /** Stripe side: checkout sessions + invoices for this buyer (receipts and refund state). */
  stripePurchases?: (uid: string, email: string) => Promise<Purchase[]>;
  displayName?: (uid: string) => Promise<string>;
  token: () => string;
  listId: () => string;
  now: () => number;
}

const SHARE = (token: string) => `shopperListShares/${token}`;
const TOKEN_RE = /^[a-f0-9]{32,64}$/;
/** Purchase history per uid for a minute (per router, so per server instance). `?fresh=1` skips it, e.g. right after a checkout. */
const PURCHASE_TTL_MS = 60_000;
const LIST_RE = /^l_[A-Za-z0-9]{4,32}$/;

const view = (d: ShopperDoc) => ({ wishlist: d.wishlist, lists: d.lists, cart: d.cart, updatedAt: d.updatedAt });

export function createShopperRouter(deps: ShopperDeps): Router {
  const r = Router();
  const purchaseCache = new Map<string, { at: number; body: unknown }>();

  const load = async (uid: string) => parseShopper((await deps.accounts.get(uid))?.data ?? null, deps.now());

  /**
   * Shared links are pointers (token → owner + list). The public page reads the live list from the owner's
   * account doc and re-checks the token there, so it is always current and a stopped or deleted list is
   * never served, even if retiring the pointer failed.
   */
  const syncShares = async (uid: string, before: ShopperDoc, after: ShopperDoc) => {
    const had = new Map(before.lists.filter(l => l.shareToken).map(l => [l.shareToken!, l.id]));
    const has = new Map(after.lists.filter(l => l.shareToken).map(l => [l.shareToken!, l.id]));
    for (const [token, listId] of has) if (!had.has(token)) await deps.store.patch(SHARE(token), { uid, listId, revoked: false, createdAt: deps.now() });
    for (const [token, listId] of had) if (!has.has(token)) await deps.store.patch(SHARE(token), { uid, listId, revoked: true, revokedAt: deps.now() });
  };

  /** Read → change → write, then answer with the whole doc so every device can just replace its copy. */
  const mutate = (fn: (d: ShopperDoc, req: any) => ShopperDoc | Promise<ShopperDoc>) => async (req: any, res: any) => {
    try {
      const uid = String(req.uid || '');
      if (!uid || req.isAnonymous) return res.status(401).json({ error: 'Sign in to save things to your account.' });
      let thrown: unknown;
      const out = await casUpdate<{ before: ShopperDoc; after: ShopperDoc } | null>(deps.accounts, uid, async cur => {
        const before = parseShopper(cur, deps.now());
        let after: ShopperDoc;
        try { after = await fn(before, req); } catch (e) { thrown = e; return { abort: true, result: null }; }
        if (after === before) return { abort: true, result: { before, after } };   // nothing changed: no write
        const json = serializeShopper(after);
        if (json.length > MAX_DOC_BYTES) { thrown = new ShopperError(400, 'Your saved items are full. Remove some items or lists to save more.'); return { abort: true, result: null }; }
        return { patch: { uid, json, updatedAt: after.updatedAt }, result: { before, after } };
      }, 40);   // one person's devices rarely race, but a burst of taps from several tabs must still all land
      if (thrown) throw thrown;
      if (!out.result) return res.status(503).json({ error: 'Could not save. Try again.' });
      if (out.ok === false && out.reason !== 'ABORT') return res.status(503).json({ error: 'Could not save. Try again.' });
      const { before, after } = out.result;
      if (after !== before) await syncShares(uid, before, after).catch(e => console.error('[shopper] share sync failed:', e?.message || e));
      res.set('Cache-Control', 'private, no-store').json(view(after));
    } catch (e: any) {
      if (e instanceof ShopperError) return res.status(e.status).json({ error: e.message });
      console.error('[shopper] write failed:', e?.message || e);
      res.status(500).json({ error: 'Could not save. Try again.' });
    }
  };

  const item = (req: any) => {
    const it = normalizeSaved(req.body?.item, deps.now());
    if (!it) throw new ShopperError(400, 'That item can’t be saved.');
    return it;
  };
  const listParam = (req: any) => {
    const id = String(req.params.id || '');
    if (!LIST_RE.test(id)) throw new ShopperError(404, 'That list is gone.');
    return id;
  };

  r.get('/', async (req: any, res) => {
    try {
      const uid = String(req.uid || '');
      if (!uid) return res.status(401).json({ error: 'Sign in.' });
      res.set('Cache-Control', 'private, no-store').json(view(await load(uid)));
    } catch (e: any) {
      console.error('[shopper] load failed:', e?.message || e);
      res.status(500).json({ error: 'Could not load your saved items.' });
    }
  });

  r.post('/wishlist', mutate((d, req) => addToWishlist(d, item(req), deps.now())));
  r.delete('/wishlist/:key', mutate((d, req) => removeFromWishlist(d, String(req.params.key || ''), deps.now())));

  r.post('/lists', mutate((d, req) => createList(d, String(req.body?.name || ''), deps.listId(), deps.now())));
  r.patch('/lists/:id', mutate((d, req) => renameList(d, listParam(req), String(req.body?.name || ''), deps.now())));
  r.delete('/lists/:id', mutate((d, req) => deleteList(d, listParam(req), deps.now())));
  r.post('/lists/:id/items', mutate((d, req) => addToList(d, listParam(req), item(req), deps.now())));
  r.delete('/lists/:id/items/:key', mutate((d, req) => removeFromList(d, listParam(req), String(req.params.key || ''), deps.now())));
  r.post('/lists/:id/share', mutate((d, req) => setListShare(d, listParam(req), req.body?.on ? deps.token() : undefined, deps.now())));

  r.put('/cart', mutate((d, req) => {
    const now = deps.now();
    const raw = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 200) : [];
    const lines = raw.map((l: any) => normalizeCartLine(l, now)).filter(Boolean);
    const scope = Array.isArray(req.body?.scope) ? req.body.scope.filter((s: unknown) => typeof s === 'string').slice(0, 2000) as string[] : null;
    return replaceCartScope(d, lines as any, scope, now);
  }));

  r.post('/merge', mutate((d, req) => {
    const now = deps.now();
    const wishlist = (Array.isArray(req.body?.wishlist) ? req.body.wishlist.slice(0, 500) : []).map((i: any) => normalizeSaved(i, now)).filter(Boolean);
    const cart = (Array.isArray(req.body?.cart) ? req.body.cart.slice(0, 100) : []).map((l: any) => normalizeCartLine(l, now)).filter(Boolean);
    return mergeLocal(d, { wishlist, cart } as any, now);
  }));

  r.get('/purchases', async (req: any, res) => {
    const uid = String(req.uid || '');
    if (!uid) return res.status(401).json({ error: 'Sign in.' });
    // Each load lists Stripe sessions + invoices: serve a recent answer so a reload loop can't exhaust Stripe's rate limit.
    const hit = purchaseCache.get(uid);
    if (hit && deps.now() - hit.at < PURCHASE_TTL_MS && req.query?.fresh !== '1') return res.set('Cache-Control', 'private, no-store').json(hit.body);
    const sources: Record<string, 'ok' | 'failed'> = {};
    const records: Purchase[] = [];
    await Promise.all(Object.entries(deps.records).map(async ([name, fn]) => {
      try { records.push(...(await fn(uid))); sources[name] = 'ok'; }
      catch (e: any) { sources[name] = 'failed'; console.error(`[shopper] purchases/${name} failed:`, e?.message || e); }
    }));
    let stripe: Purchase[] = [];
    if (deps.stripePurchases) {
      // Email matching only for a VERIFIED address: an unverified sign-up using someone else's email must not see their orders.
      try { stripe = await deps.stripePurchases(uid, req.emailVerified === true ? String(req.email || '') : ''); sources.stripe = 'ok'; }
      catch (e: any) { sources.stripe = 'failed'; console.error('[shopper] purchases/stripe failed:', e?.message || e); }
    }
    const body = { purchases: mergePurchases(records, stripe, deps.now()), sources };
    if (!Object.values(sources).includes('failed')) {
      if (purchaseCache.size > 5000) purchaseCache.clear();
      purchaseCache.set(uid, { at: deps.now(), body });
    }
    res.set('Cache-Control', 'private, no-store').json(body);
  });

  return r;
}

/** Public: GET /:token → a shared list's name and items (no owner id, no private notes). */
export function createSharedListRouter(deps: Pick<ShopperDeps, 'store' | 'accounts' | 'displayName' | 'now'>): Router {
  const r = Router();
  r.get('/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '');
      if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'This list link isn’t valid.' });
      const ptr = await deps.store.get(SHARE(token));
      const gone = () => res.status(404).json({ error: 'This list is no longer shared.' });
      if (!ptr || ptr.revoked || typeof ptr.uid !== 'string' || !ptr.uid) return gone();
      const acct = parseShopper((await deps.accounts.get(ptr.uid))?.data ?? null, deps.now());
      const list = acct.lists.find(l => l.id === ptr.listId && l.shareToken === token);
      if (!list) return gone();
      const owner = deps.displayName ? await deps.displayName(ptr.uid).catch(() => '') : '';
      res.set('Cache-Control', 'no-store').json({ list: publicList(list, owner) });   // no caching: Stop sharing must take effect at once
    } catch (e: any) {
      console.error('[shopper] shared list failed:', e?.message || e);
      res.status(500).json({ error: 'Could not open this list.' });
    }
  });
  return r;
}
