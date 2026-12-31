// Real businesses in Apex: the rules (docs/APEX_REAL_BUSINESSES_PLAN.md). Pure, so the server and the tests read the same ones.
//
// A business or organization asks for a storefront on the street, a platform admin approves it, and only then can a player see it.
// The record lives in one server-only document per street (apexPlaces/{street}); no client can read or write it. The `isVerified`
// field on business pages and organizations is NOT proof of anything: their owners can set it themselves.

export const STREET = 'labrosse';
/** The storefronts, in order along the street. The game holds their positions (games/apex/src/places/slots.ts). */
export const SLOTS: readonly string[] = Array.from({ length: 13 }, (_, i) => `${STREET}-${String(i + 1).padStart(2, '0')}`);
export const HOLD_MS = 7 * 86_400_000;
export const MAX_PRODUCTS = 6;
/** Storefronts one person may have on the go, however many pages they own: nobody can hold the whole street. */
export const MAX_PER_PERSON = 2;

export const SIGN_STYLES = ['painted', 'enamel', 'gilt', 'neon', 'deco'] as const;
export const AWNING_COLOURS = ['none', 'stripe_green', 'navy', 'red', 'charcoal', 'tan', 'green'] as const;

export type OwnerKind = 'business' | 'organization';
export interface Owner { kind: OwnerKind; id: string }
export interface Look { name: string; logoUrl: string; sign: string; awning: string; productIds: string[] }
export interface Decision { do: 'approve' | 'decline' | 'takedown'; by: string; at: number; reason: string }
export interface Place {
  slot: string; owner: Owner;
  /** the person who asked */
  uid: string;
  /** held: theirs until heldUntil; asked: waiting for an admin; live: approved (a changed look may still be waiting in `asked`) */
  status: 'held' | 'asked' | 'live';
  heldUntil: number;
  asked?: Look; live?: Look; decision?: Decision;
}
export interface Street { places: Record<string, Place>; /** taken down: may not come back until an admin lifts it */ barred: Record<string, Decision> }
export const emptyStreet = (): Street => ({ places: {}, barred: {} });

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };
const no = (status: number, error: string): { ok: false; status: number; error: string } => ({ ok: false, status, error });

const ID = /^[A-Za-z0-9_-]{1,128}$/;
export const ownerKey = (o: Owner): string => `${o.kind}:${o.id}`;
export function readOwner(v: unknown): Owner | null {
  const o = v as Partial<Owner> | null;
  return o && (o.kind === 'business' || o.kind === 'organization') && typeof o.id === 'string' && ID.test(o.id) ? { kind: o.kind, id: o.id } : null;
}

// ── who may see a real business ─────────────────────────────────────────────

export type Audience = 'adult' | 'restricted' | 'unknown';
type Person = Record<string, unknown>;

/**
 * Only an account we KNOW is an adult's own is 'adult'. Child, school and under-18 accounts are 'restricted'. No account, or no age on
 * file, is 'unknown', and unknown is treated like restricted everywhere.
 */
export function audienceOf(p: Person | null | undefined, now: number): Audience {
  if (!p) return 'unknown';
  const type = String(p.accountType ?? '').toUpperCase();
  if (p.isChild || p.isStudent || p.isTeacher || p.isSchoolAdmin || p.guardianUid || p.provisionedByTeacherUid
    || p.childState === 'SCHOOL_PROVISIONED' || ['CHILD', 'STUDENT', 'TEACHER'].includes(type)) return 'restricted';
  const today = new Date(now);
  if (typeof p.dateOfBirth === 'number' && Number.isFinite(p.dateOfBirth)) {
    const born = new Date(p.dateOfBirth);
    const turns18 = Date.UTC(born.getUTCFullYear() + 18, born.getUTCMonth(), born.getUTCDate());
    return now >= turns18 && today.getUTCFullYear() - born.getUTCFullYear() < 120 ? 'adult' : 'restricted';
  }
  if (typeof p.birthYear === 'number' && p.birthYear > 1900) return today.getUTCFullYear() - p.birthYear > 18 ? 'adult' : 'restricted';  // turning 18 this year may still be 17
  return 'unknown';
}

// ── who may claim ───────────────────────────────────────────────────────────

/** Does this person run this page? Read from the page itself, on the server. */
export function runsPage(kind: OwnerKind, page: Record<string, unknown> | null, uid: string): boolean {
  if (!page || !uid) return false;
  if (kind === 'business') return page.ownerId === uid;
  return page.creatorId === uid || page.ownerId === uid || page.accountUid === uid || (Array.isArray(page.admins) && page.admins.includes(uid));
}
export const pageName = (kind: OwnerKind, page: Record<string, unknown>): string => String((kind === 'business' ? page.businessName : page.name) ?? '').trim();
/** The account that sells for a page: its store's products carry this seller id. */
export const sellerOf = (kind: OwnerKind, page: Record<string, unknown>): string => String((kind === 'business' ? page.ownerId : page.accountUid || page.creatorId) ?? '');

const expired = (p: Place, now: number): boolean => p.status === 'held' && now >= p.heldUntil;
/** The street without holds that ran out. */
export function current(s: Street, now: number): Street {
  return { places: Object.fromEntries(Object.entries(s.places).filter(([, p]) => !expired(p, now))), barred: { ...s.barred } };
}
const put = (s: Street, p: Place): Street => ({ ...s, places: { ...s.places, [p.slot]: p } });

export function hold(street: Street, a: { slot: string; owner: Owner; uid: string; now: number }): Result<Street> {
  const s = current(street, a.now);
  if (!SLOTS.includes(a.slot)) return no(400, 'That storefront does not exist.');
  if (s.barred[ownerKey(a.owner)]) return no(403, 'This page was taken off the street. Contact Plajah to come back.');
  const all = Object.values(s.places);
  const same = all.find((p) => ownerKey(p.owner) === ownerKey(a.owner));
  if (same) return same.slot === a.slot ? { ok: true, value: s } : no(409, 'This page already has a storefront.');
  if (s.places[a.slot]) return no(409, 'That storefront is taken.');
  if (all.filter((p) => p.uid === a.uid).length >= MAX_PER_PERSON) return no(409, `One person can have up to ${MAX_PER_PERSON} storefronts.`);
  return { ok: true, value: put(s, { slot: a.slot, owner: a.owner, uid: a.uid, status: 'held', heldUntil: a.now + HOLD_MS }) };
}

export interface ProductFacts { id: string; sellerId?: unknown; ageRestricted?: unknown }
/** The look a page asks for. Name and logo are copied from the page now, so a later edit there can't change an approved sign. */
export function readLook(v: unknown, kind: OwnerKind, page: Record<string, unknown>, products: ProductFacts[]): Result<Look> {
  const b = (v ?? {}) as Record<string, unknown>;
  const name = pageName(kind, page);
  if (name.length < 2 || name.length > 60) return no(400, 'The page needs a name of 2 to 60 letters.');
  const sign = String(b.sign ?? 'painted'), awning = String(b.awning ?? 'none');
  if (!(SIGN_STYLES as readonly string[]).includes(sign)) return no(400, 'Pick one of the sign styles.');
  if (!(AWNING_COLOURS as readonly string[]).includes(awning)) return no(400, 'Pick one of the awning colours.');
  const ids = readProductIds(b.productIds);
  if (!ids) return no(400, `Pick up to ${MAX_PRODUCTS} products.`);
  const seller = sellerOf(kind, page);
  for (const id of ids) {
    const p = products.find((x) => x.id === id);
    if (!p || !seller || p.sellerId !== seller) return no(400, 'A product is not from this store.');
    if (Number(p.ageRestricted) > 0) return no(400, 'Age-restricted products cannot be shown in Apex.');
  }
  const logo = String(page.logoUrl ?? '');
  return { ok: true, value: { name, logoUrl: /^https:\/\/\S{1,2000}$/.test(logo) ? logo : '', sign, awning, productIds: ids } };
}
export function readProductIds(v: unknown): string[] | null {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > MAX_PRODUCTS || v.some((x) => typeof x !== 'string' || !ID.test(x))) return null;
  return [...new Set(v as string[])];
}

/** Send a look for approval. A live storefront keeps its approved look until the new one is approved. */
export function submit(street: Street, a: { slot: string; owner: Owner; look: Look; now: number }): Result<Street> {
  const s = current(street, a.now), p = s.places[a.slot];
  if (!p || ownerKey(p.owner) !== ownerKey(a.owner)) return no(409, 'Hold this storefront first.');
  return { ok: true, value: put(s, { ...p, status: p.live ? 'live' : 'asked', asked: a.look }) };
}

export function release(street: Street, a: { slot: string; owner: Owner; now: number }): Result<Street> {
  const s = current(street, a.now), p = s.places[a.slot];
  if (!p || ownerKey(p.owner) !== ownerKey(a.owner)) return no(404, 'This page does not have that storefront.');
  const { [a.slot]: _gone, ...places } = s.places;
  return { ok: true, value: { ...s, places } };
}

/** What an admin confirms before a storefront goes live. All three, every time. */
export interface Checks { real: boolean; represents: boolean; allowed: boolean }

export function approve(street: Street, a: { slot: string; by: string; page: Record<string, unknown> | null; look: string; checks: Partial<Checks>; now: number }): Result<Street> {
  const s = current(street, a.now), p = s.places[a.slot];
  if (!p?.asked) return no(409, 'Nothing is waiting for approval there.');
  if (p.uid === a.by || runsPage(p.owner.kind, a.page, a.by)) return no(403, 'Someone else has to approve your own page.');
  if (!runsPage(p.owner.kind, a.page, p.uid)) return no(409, 'The person who asked no longer runs that page.');
  if (a.look !== lookKey(p.asked)) return no(409, 'The storefront changed while you were looking. Check it again.');
  if (a.checks.real !== true || a.checks.represents !== true || a.checks.allowed !== true) return no(400, 'Confirm all three checks first.');
  const { asked, ...rest } = p;
  return { ok: true, value: put(s, { ...rest, status: 'live', live: asked, decision: { do: 'approve', by: a.by, at: a.now, reason: '' } }) };
}

export function decline(street: Street, a: { slot: string; by: string; reason: string; now: number }): Result<Street> {
  const s = current(street, a.now), p = s.places[a.slot], reason = a.reason.trim().slice(0, 500);
  if (!p?.asked) return no(409, 'Nothing is waiting for approval there.');
  if (!reason) return no(400, 'Say why, so they can fix it.');
  const { asked: _asked, ...rest } = p;
  return { ok: true, value: put(s, { ...rest, status: p.live ? 'live' : 'held', heldUntil: a.now + HOLD_MS, decision: { do: 'decline', by: a.by, at: a.now, reason } }) };
}

/** Off the street now, and not back until an admin lifts it. */
export function takedown(street: Street, a: { slot: string; by: string; reason: string; now: number }): Result<Street> {
  const s = current(street, a.now), p = s.places[a.slot], reason = a.reason.trim().slice(0, 500);
  if (!p) return no(404, 'That storefront is empty.');
  if (!reason) return no(400, 'Say why it is being taken down.');
  const { [a.slot]: _gone, ...places } = s.places;
  return { ok: true, value: { places, barred: { ...s.barred, [ownerKey(p.owner)]: { do: 'takedown', by: a.by, at: a.now, reason } } } };
}
export function lift(street: Street, owner: Owner): Result<Street> {
  if (!street.barred[ownerKey(owner)]) return no(404, 'That page is not blocked.');
  const { [ownerKey(owner)]: _gone, ...barred } = street.barred;
  return { ok: true, value: { ...street, barred } };
}

/** Names exactly one look: an admin approves the one they saw, not one swapped in behind it. */
export const lookKey = (l: Look): string => JSON.stringify([l.name, l.logoUrl, l.sign, l.awning, l.productIds]);

export interface PublicPlace extends Look { slot: string; kind: OwnerKind; pageId: string }
/** What a player's game gets. Approved looks only, never who asked or what is waiting. `page` = the page as it is now. */
export function publicPlace(p: Place, page: Record<string, unknown> | null): PublicPlace | null {
  if (p.status !== 'live' || !p.live || !page || page.isPublic === false || !runsPage(p.owner.kind, page, p.uid)) return null;
  const { name, logoUrl, sign, awning, productIds } = p.live;
  return { slot: p.slot, kind: p.owner.kind, pageId: p.owner.id, name, logoUrl, sign, awning, productIds };
}

export function parseStreet(text: unknown): Street {
  if (text == null || text === '') return emptyStreet();
  const v = JSON.parse(String(text)) as Partial<Street>;               // damaged data throws: never "an empty street"
  if (!v || typeof v.places !== 'object' || typeof v.barred !== 'object') throw new Error('apexPlaces: unreadable record');
  return { places: v.places ?? {}, barred: v.barred ?? {} };
}
