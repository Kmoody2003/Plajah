// services/payments/plusSupport.ts — "Support with Plajah+" from a creator's page or shop.
// The button asks the server whether this account can be backed right now (a person who can receive their share;
// orgs and creators without payouts hide it), then opens the store's Plans tab with that creator already picked.

export interface Supportable { ok: boolean; name?: string }

const cache = new Map<string, Promise<Supportable>>();

/** Whether `uid` can receive Plajah+ support today, and their public name. Cached per page load. */
export function supportable(uid: string): Promise<Supportable> {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return Promise.resolve({ ok: false });
  let p = cache.get(uid);
  if (!p) {
    p = fetch(`/api/plus/supportable/${encodeURIComponent(uid)}`)
      .then(r => (r.ok ? r.json() : { ok: false }))
      .then((j: any) => ({ ok: j?.ok === true, ...(typeof j?.name === 'string' ? { name: j.name } : {}) }))
      .catch(() => ({ ok: false }));
    cache.set(uid, p);
  }
  return p;
}

export const SUPPORT_EVENT = 'plajah:support-creator';
export const SUPPORT_PARAM = 'support';

/** Open the store's Plans tab with this creator picked (App listens; the URL also works as a direct link). */
export function openPlusSupport(uid: string) {
  window.dispatchEvent(new CustomEvent(SUPPORT_EVENT, { detail: { uid } }));
}

/** The creator a `?support=` link (or the event) asked to back. */
export function supportFromUrl(search = typeof window !== 'undefined' ? window.location.search : ''): string | null {
  const v = new URLSearchParams(search).get(SUPPORT_PARAM);
  return v && /^[A-Za-z0-9_-]{6,128}$/.test(v) ? v : null;
}

/** The store URL that backs `uid` (for sharing or opening in a new tab). */
export const plusSupportUrl = (uid: string, origin = typeof window !== 'undefined' ? window.location.origin : '') =>
  `${origin}/?view=store&store=plans&${SUPPORT_PARAM}=${encodeURIComponent(uid)}`;
