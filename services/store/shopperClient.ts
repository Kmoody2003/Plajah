// services/store/shopperClient.ts — the browser side of a shopper's wishlist, lists and cart.
//
// One shared store for the whole app (heart buttons, the cart, Settings, the Saved tab all read it).
// Signed in: the account is the truth (routes/shopperAccount.ts) and every change round-trips, so a phone
// and a PC show the same thing. Signed out: kept on this device, then merged into the account at sign-in.
// Non-throwing, like planStoreClient: calls resolve to { ok, ... } so the UI shows a message instead.
import { useSyncExternalStore } from 'react';
import {
  addToList, addToWishlist, cartKey, createList, deleteList, emptyShopper, removeFromList, removeFromWishlist,
  renameList, replaceCartScope, savedKey, type CartLine, type Purchase, type SavedItem, type ShopperDoc,
} from './shopperCore';

export type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

export interface ShopperTransport {
  /** Bearer token for the signed-in user, or null when signed out. */
  token: () => Promise<string | null>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

const LOCAL_KEY = 'plajah_shopper_v1';

export interface ShopperState { doc: ShopperDoc; ready: boolean; signedIn: boolean; error: string }

// The device copy remembers whether it is a cache of the account (fromAccount) or saves made signed out.
// Only signed-out saves are merged at sign-in; merging a stale account cache would bring back items
// deleted on another device. An account cache is dropped at sign-out so the next person can't see it.
function readLocal(): { doc: ShopperDoc; fromAccount: boolean } {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (d && Array.isArray(d.wishlist)) { const { fromAccount, ...doc } = d; return { doc: { ...emptyShopper(), ...doc }, fromAccount: !!fromAccount }; }
  } catch { /* private mode */ }
  return { doc: emptyShopper(), fromAccount: false };
}
function writeLocal(d: ShopperDoc, fromAccount: boolean) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...d, fromAccount })); } catch { /* full or private */ } }

export function createShopperClient(t: ShopperTransport) {
  const boot = readLocal();
  let state: ShopperState = { doc: boot.doc, ready: false, signedIn: false, error: '' };
  let fromAccount = boot.fromAccount;
  const subs = new Set<() => void>();
  const set = (next: Partial<ShopperState>) => { state = { ...state, ...next }; writeLocal(state.doc, fromAccount); subs.forEach(f => f()); };

  async function call<T>(method: string, url: string, body?: object): Promise<Res<T>> {
    try {
      const token = await t.token().catch(() => null);
      if (!token) return { ok: false, error: 'Sign in to save things to your account.', status: 401 };
      const res = await t.fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: json?.error || `Request failed (${res.status})`, status: res.status };
      return { ok: true, ...(json as T) };
    } catch { return { ok: false, error: 'Connection lost. Try again.', status: 0 }; }
  }

  // ── Ordering ────────────────────────────────────────────────────────────────────────────────────
  // Every write goes through one queue, so requests reach the server in the order they were tapped and an
  // older answer can never overwrite a newer one. Nothing is sent before the first account load finishes.
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;               // writes tapped but not answered yet
  let loaded = false;
  let markLoaded!: () => void;
  const firstLoad = new Promise<void>(r => { markLoaded = r; });
  const enqueue = <T,>(fn: () => Promise<T>): Promise<T> => { const p = tail.then(fn, fn); tail = p.catch(() => undefined); return p; };
  // Any doc the server sends is account data: mark it so, or it could later be merged into someone else's account.
  const adopt = (r: any) => { const { ok: _ok, ...doc } = r; fromAccount = true; set({ doc: { ...emptyShopper(), ...doc } }); };
  let accountOk = false;         // the account has been read (and this device's signed-out saves merged into it)
  let gen = 0;                   // newest load wins; an older load that finishes late is ignored

  /** Re-read the account (after a failed write) so the screen shows exactly what is saved. */
  const resync = async () => {
    const r = await call<ShopperDoc>('GET', '/api/store/me');
    if (r.ok && pending === 0) adopt(r);
  };

  /**
   * Apply locally first (instant), then send in order. When the last queued write is answered, the
   * server's doc replaces the screen copy. A failed write says why and re-reads the account, so other
   * taps still waiting are kept and nothing that wasn't saved is shown as saved.
   */
  async function change(local: (d: ShopperDoc) => ShopperDoc, method: string, url: string, body?: object): Promise<Res<{}>> {
    try { set({ doc: local(state.doc), error: '' }); }
    catch (e: any) { set({ error: e?.message || 'Could not save.' }); return { ok: false, error: e?.message || 'Could not save.', status: 400 }; }
    pending++;
    const r = await enqueue(async () => {
      await firstLoad;
      if (!state.signedIn) return { ok: true } as Res<ShopperDoc>;     // kept on this device; merged at sign-in
      // The first load failed: try again now, so signed-out saves are merged before anything replaces them.
      if (!accountOk) { await load(); if (!accountOk) return { ok: false, error: state.error || 'Can’t reach your account right now.', status: 503 } as Res<ShopperDoc>; }
      return call<ShopperDoc>(method, url, body);
    });
    pending--;
    if (r.ok === false) {
      set({ error: r.error });
      if (pending === 0) await resync();
      return r;
    }
    if (state.signedIn && pending === 0 && 'wishlist' in r) adopt(r);
    return { ok: true };
  }

  const now = () => Date.now();
  const enc = encodeURIComponent;

  async function load(): Promise<void> {
    const my = ++gen;
    const token = await t.token().catch(() => null);
    if (my !== gen) return;
    if (!token) {
      accountOk = false;
      if (fromAccount) { fromAccount = false; set({ doc: emptyShopper(), signedIn: false, ready: true }); }
      else set({ signedIn: false, ready: true });
      return;
    }
    const local = fromAccount ? emptyShopper() : state.doc;
    const hasLocal = local.wishlist.length || local.cart.length;
    const r = hasLocal
      ? await call<ShopperDoc>('POST', '/api/store/me/merge', { wishlist: local.wishlist, cart: local.cart })
      : await call<ShopperDoc>('GET', '/api/store/me');
    if (my !== gen) return;
    // On failure the device copy is left exactly as it was (still marked as signed-out saves if it was).
    if (r.ok === false) { accountOk = false; set({ ready: true, signedIn: r.status !== 401, error: r.status === 401 ? '' : r.error }); return; }
    accountOk = true;
    fromAccount = true;
    set({ signedIn: true, ready: true, error: '' });
    if (pending === 0) adopt(r);
    afterCheckoutReturn();
  }

  // ── Checkout hand-off ──────────────────────────────────────────────────────────────────────────
  // A shop's lines leave the cart only once the buyer comes back paid (?order=success), so a cancelled
  // or failed payment never empties the cart. The shop and its lines are remembered for this tab.
  const CHECKOUT_KEY = 'plajah_checkout_pending_v1';
  function afterCheckoutReturn() {
    if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
    const order = new URLSearchParams(window.location.search).get('order');
    if (!order) return;
    let pend: { keys: string[]; productIds: string[]; at: number } | null = null;
    try { pend = JSON.parse(sessionStorage.getItem(CHECKOUT_KEY) || 'null'); } catch { /* ignore */ }
    sessionStorage.removeItem(CHECKOUT_KEY);
    if (order !== 'success' || !pend || Date.now() - pend.at > 6 * 3600_000) return;
    const keys = new Set(pend.keys);
    const scope = pend.productIds;
    void api.setCartScope(state.doc.cart.filter(l => scope.includes(l.productId) && !keys.has(cartKey(l))), scope);
  }

  /** Cart lines for one product (all its variants): what a cart edit sends, so it can't clobber other products. */
  const productLines = (lines: CartLine[], productId: string) => lines.filter(l => l.productId === productId);

  const api = {
    getState: () => state,
    subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },

    /** Call on sign-in / sign-out. Signing in merges this device's signed-out saves into the account. */
    /** Before sending the buyer to a shop's Stripe checkout: these lines leave the cart when they return paid. */
    markCheckout(lines: { productId: string; variantId?: string }[]) {
      try { sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify({ keys: lines.map(cartKey), productIds: [...new Set(lines.map(l => l.productId))], at: Date.now() })); } catch { /* private mode */ }
    },

    refresh(): Promise<void> {
      if (!loaded) { loaded = true; return load().finally(markLoaded); }
      return enqueue(load);
    },

    isSaved: (i: { kind: string; refId: string; variantId?: string }) => state.doc.wishlist.some(w => savedKey(w) === savedKey(i)),
    listsWith: (i: { kind: string; refId: string; variantId?: string }) => state.doc.lists.filter(l => l.items.some(x => savedKey(x) === savedKey(i))).map(l => l.id),

    save: (item: Omit<SavedItem, 'addedAt'>) => {
      const full = { ...item, addedAt: now() } as SavedItem;
      return change(d => addToWishlist(d, full, now()), 'POST', '/api/store/me/wishlist', { item: full });
    },
    unsave: (key: string) => change(d => removeFromWishlist(d, key, now()), 'DELETE', `/api/store/me/wishlist/${enc(key)}`),
    toggleSave: (item: Omit<SavedItem, 'addedAt'>) => (api.isSaved(item) ? api.unsave(savedKey(item)) : api.save(item)),

    async createList(name: string): Promise<Res<{ id: string }>> {
      await firstLoad;
      if (!state.signedIn) return { ok: false, error: 'Sign in to make lists. They sync to your account.', status: 401 };
      try { createList(state.doc, name, 'l_check', now()); } catch (e: any) { return { ok: false, error: e?.message || 'Could not make the list.', status: 400 }; }
      pending++;
      const r = await enqueue(() => call<ShopperDoc>('POST', '/api/store/me/lists', { name }));
      pending--;
      if (r.ok === false) { set({ error: r.error }); return r; }
      // The new list is the last one with this name that this device didn't know about.
      const known = new Set(state.doc.lists.map(l => l.id));
      const made = [...r.lists].reverse().find(l => !known.has(l.id) && l.name === name.trim().slice(0, 80)) || r.lists[r.lists.length - 1];
      if (pending === 0) adopt(r);
      else if (made && !known.has(made.id)) set({ doc: { ...state.doc, lists: [...state.doc.lists, made] } });
      return { ok: true, id: made?.id || '' };
    },
    renameList: (id: string, name: string) => change(d => renameList(d, id, name, now()), 'PATCH', `/api/store/me/lists/${enc(id)}`, { name }),
    deleteList: (id: string) => change(d => deleteList(d, id, now()), 'DELETE', `/api/store/me/lists/${enc(id)}`),
    addToList: (id: string, item: Omit<SavedItem, 'addedAt'>) => {
      const full = { ...item, addedAt: now() } as SavedItem;
      return change(d => addToList(d, id, full, now()), 'POST', `/api/store/me/lists/${enc(id)}/items`, { item: full });
    },
    removeFromList: (id: string, key: string) => change(d => removeFromList(d, id, key, now()), 'DELETE', `/api/store/me/lists/${enc(id)}/items/${enc(key)}`),
    /** Turn a list's share link on or off. Off retires the old link for good. */
    shareList: (id: string, on: boolean) => change(d => d, 'POST', `/api/store/me/lists/${enc(id)}/share`, { on }),

    /** A shop page saves the lines it knows about; other shops' lines stay in the cart. */
    setCartScope: (lines: CartLine[], scope: string[] | null) =>
      change(d => replaceCartScope(d, lines, scope, now()), 'PUT', '/api/store/me/cart', { lines, scope }),
    setQty: (key: string, quantity: number) => {
      const cur = state.doc.cart.find(l => cartKey(l) === key);
      if (!cur) return Promise.resolve({ ok: true } as Res<{}>);
      const lines = state.doc.cart.map(l => (l === cur ? { ...l, quantity: Math.max(1, Math.min(99, quantity)) } : l));
      return api.setCartScope(productLines(lines, cur.productId), [cur.productId]);
    },
    removeLine: (key: string) => {
      const cur = state.doc.cart.find(l => cartKey(l) === key);
      if (!cur) return Promise.resolve({ ok: true } as Res<{}>);
      return api.setCartScope(productLines(state.doc.cart, cur.productId).filter(l => l !== cur), [cur.productId]);
    },
    addLine: (line: CartLine) => {
      const cur = state.doc.cart.find(l => cartKey(l) === cartKey(line));
      const lines = cur ? state.doc.cart.map(l => (l === cur ? { ...l, quantity: Math.min(99, l.quantity + line.quantity) } : l)) : [...state.doc.cart, line];
      return api.setCartScope(productLines(lines, line.productId), [line.productId]);
    },

    /** The server caches history for a minute; fresh (e.g. just back from a checkout) asks for a new look. */
    purchases: (fresh = false) => call<{ purchases: Purchase[]; sources: Record<string, 'ok' | 'failed'> }>('GET', `/api/store/me/purchases${fresh ? '?fresh=1' : ''}`),
    sharedList: async (token: string): Promise<Res<{ list: { name: string; ownerName: string; updatedAt: number; items: SavedItem[] } }>> => {
      try {
        const res = await t.fetch(`/api/store/shared-lists/${enc(token)}`, { method: 'GET' });
        const json: any = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, list: json.list } : { ok: false, error: json?.error || 'This list isn’t available.', status: res.status };
      } catch { return { ok: false, error: 'Connection lost. Try again.', status: 0 }; }
    },
  };
  return api;
}

export type ShopperClient = ReturnType<typeof createShopperClient>;

let shared: ShopperClient | null = null;

/** The app-wide client (Firebase auth). Labs and tests pass their own with setShopperClient. */
export function shopperClient(): ShopperClient {
  if (!shared) {
    shared = createShopperClient({
      token: async () => {
        const { auth } = await import('../firebase');
        return (await auth.currentUser?.getIdToken().catch(() => null)) || null;
      },
      fetch: (u, i) => fetch(u, i),
    });
    import('../firebase').then(({ auth }) => {
      // onAuthStateChanged also fires once at start, which does the first load.
      (auth as any).onAuthStateChanged?.(() => { void shared!.refresh(); });
    }).catch(() => { void shared!.refresh(); });
  }
  return shared;
}
export const setShopperClient = (c: ShopperClient) => { shared = c; };

/** React: re-render when the wishlist, lists or cart change anywhere in the app. */
export function useShopper(): ShopperState & { client: ShopperClient } {
  const c = shopperClient();
  const s = useSyncExternalStore(c.subscribe, c.getState, c.getState);
  return { ...s, client: c };
}
