// The account deletion job. Pure logic over injected stores, so every rule here is tested against a fake one.
//
//   ask      → WAITING: public work is moved out of sight, paid plans are set not to renew
//   cancel   → RESTORING → gone: everything is moved back and the plans renew again
//   due      → RUNNING: works through STEPS a page at a time, saving its place, so a crash only repeats one page
//   check    → a second look finds nothing left, or the job stops as NEEDS_STAFF. It never reports success on a guess
//   finish   → the sign-in goes, the person is emailed, and a receipt with no name in it is all that stays
//
// Every read throws on failure. A failed read must never look like "nothing found".
import { GROUPS, HELD, ID_FIELDS, ID_LISTS, RECORDS, ruleFor, type RecordRule } from './records';
import { TOMBSTONE_CLEAR_KEYS } from '../chat/chatCore';
import { visibilityFields } from '../visibility';

export interface Row { path: string; id: string; data: Record<string, any> }
export type Match = { field: string; op: 'is' | 'has'; value: string } | { prefix: string } | { all: true };
export interface Store {
  /** PROD and OPS, plus any further database. Rows of one collection may be in more than one. */
  dbs: readonly string[];
  /** Ordered by id, starting after `after`. */
  find(db: string, collection: string, match: Match, after: string | null, limit: number): Promise<Row[]>;
  /** The same across every collection with this name; `after` is a full path. */
  findGroup(db: string, group: string, field: string, value: string, after: string | null, limit: number): Promise<Row[]>;
  get(db: string, path: string): Promise<Row | null>;
  roots(db: string): Promise<string[]>;
  children(db: string, path: string): Promise<string[]>;
  /** Includes documents that exist only as the parent of others. */
  list(db: string, collectionPath: string, limit: number, after?: string | null): Promise<Row[]>;
  remove(db: string, path: string): Promise<void>;
  /** `unset` holds field paths as lists of names. Does nothing when the row is gone. */
  patch(db: string, path: string, set: Record<string, unknown>, unset?: string[][]): Promise<void>;
  /** Read, change and write back in one go; tries again if someone else wrote in between. */
  rewrite(db: string, path: string, change: (data: Record<string, any>) => Record<string, any>): Promise<void>;
  take(db: string, path: string, field: string, value: string): Promise<void>;
  /** Both halves or neither. Throws if `to` already exists. */
  move(db: string, from: string, to: string): Promise<void>;
}
export interface Files {
  /** Bucket paths named anywhere in a record. */
  named(value: unknown): string[];
  /** Deletes one file if it is provably this person's. */
  removeOwned(uid: string, path: string): Promise<boolean>;
  /** One page of a folder. `next` is null at the end. */
  folder(prefix: string, page: string | null): Promise<{ paths: string[]; next: string | null }>;
  /** Deletes a file inside one of the person's own folders. */
  remove(path: string): Promise<void>;
  /** Files at the second storage provider. */
  removeVault(key: string): Promise<void>;
  removeFilm(guid: string, isPrivate: boolean): Promise<void>;
}
export interface Plans {
  /** Stop renewals this person pays for, and those others pay to them. Returns what it changed, earlier runs included. */
  pause(uid: string): Promise<string[]>;
  resume(uid: string, ids: string[]): Promise<void>;
  /** End their own plans now. */
  end(uid: string): Promise<number>;
  active(uid: string): Promise<number>;
}
export interface Deps {
  store: Store; files: Files; plans: Plans;
  requests: {
    get(uid: string): Promise<{ data: Request; version: string } | null>;
    /** False when someone else changed it first. version null = must not exist yet. */
    put(uid: string, data: Request, version: string | null): Promise<string | false>;
    remove(uid: string): Promise<void>;
    receipt(code: string, data: Receipt): Promise<void>;
  };
  signIn: { /** Nobody can sign in, but the account still exists. */ lock(uid: string): Promise<void>; remove(uid: string): Promise<void>; exists(uid: string): Promise<boolean> };
  retireChannel(uid: string): Promise<void>;
  /** End saved sign-ins to other networks that are not stored under this account. */
  disconnect(uid: string): Promise<number>;
  /** Ask other networks to remove their copies. Returns how many posts were asked about. */
  askNetworks(uid: string): Promise<number>;
  mail(to: string, kind: 'ASKED' | 'CANCELLED' | 'DONE', about: { runAt?: number; code?: string }): Promise<void>;
  /** Clinics this person is the only owner of. */
  clinics(uid: string): Promise<string[]>;
  tellStaff(uid: string, why: string): Promise<void>;
  now(): number;
  newCode(): string;
}

export type Status = 'WAITING' | 'RESTORING' | 'RUNNING' | 'NEEDS_STAFF';
export interface Request {
  uid: string; email: string; /** the address is proven to be theirs, so rows may be found by it */ emailOk?: boolean; status: Status; askedAt: number; runAt: number; code: string;
  /** Where the current phase has got to. */
  step: number; at: number; after: string | null; hidden?: boolean;
  before?: Record<string, unknown>; plans?: string[]; counts: Record<string, number>;
  kept: string[]; keptFiles: string[]; passes: number; tries: number; lastError?: string; left?: string[]; mailed?: boolean; lockedAt?: number;
  /** Takes this person's place inside records other people share. Means nothing outside them. */
  standIn?: string;
  lease?: number;
}
export interface Receipt { code: string; askedAt: number; finishedAt: number; counts: Record<string, number>; keptBecause: string[] }
export interface Blocker { kind: 'ORG' | 'CLINIC' | 'MUSEION' | 'CHILD' | 'PARENT' | 'STAFF'; text: string; names: string[] }

export const WAIT_MS = 14 * 86_400_000;
/** A phone that was already signed in can keep writing until its hour-long pass runs out. The last look waits for that. */
export const PASS_MS = 65 * 60_000;
const LEASE_MS = 15 * 60_000, PAGE = 40, MAX_TRIES = 8, MAX_PASSES = 3, MAX_KEPT = 4000;
export const GONE = 'deleted-account';
const GONE_NAME = 'Deleted account';
const NAME_FIELDS = ['name', 'displayName', 'authorName', 'userName', 'username', 'senderName', 'creatorName', 'challengerName', 'defenderName', 'reviewerName', 'ownerName'];
const PHOTO_FIELDS = ['photoURL', 'authorPhoto', 'authorAvatar', 'authorPhotoURL', 'userPhoto', 'senderPhoto', 'senderAvatar', 'avatarUrl', 'creatorPhoto', 'challengerPhoto', 'defenderPhoto', 'email', 'phone'];

const root = (path: string) => path.split('/')[0];
/** The path the row had before it was put out of sight. */
const shown = (path: string) => (path.startsWith(HELD) ? path.slice(HELD.length) : path);
const others = (v: unknown, uid: string): boolean => Array.isArray(v)
  ? v.some(x => (typeof x === 'string' ? !!x && x !== uid : !!x && typeof x === 'object' && !Object.values(x).includes(uid))) // an entry we can't read counts as someone else
  : !!v && typeof v === 'object' && Object.keys(v).some(k => k !== uid);

interface Look { rule: RecordRule; db: string; collection: string; match: Match; scan?: boolean }
const holds = (l: Look, uid: string, row: Row) => !l.scan || JSON.stringify(row.data).includes(uid);
function matchOf(find: string, uid: string, email: string): Match | null {
  if (find === '@id') return { field: '@id', op: 'is', value: uid };
  if (find === '@pre') return { prefix: `${uid}_` };
  if (find.startsWith('@email:')) return email ? { field: find.slice(7), op: 'is', value: email } : null;
  const named = /^(@?\w+)=(.+)$/.exec(find);
  if (named) return { field: named[1], op: 'is', value: named[2].replace('{uid}', uid) };
  return find.endsWith('[]') ? { field: find.slice(0, -2), op: 'has', value: uid } : { field: find, op: 'is', value: uid };
}
/** Everything to look through, in a fixed order. Films go last, once it is known which are still in use. */
export function looks(dbs: readonly string[], uid: string, email: string, only?: (r: RecordRule) => boolean): Look[] {
  const acts = RECORDS.filter(r => ['DELETE', 'LEAVE', 'STRIP'].includes(r.action) && (!only || only(r))).sort((a, b) => Number(a.name === 'hostedVideos') - Number(b.name === 'hostedVideos'));
  const out: Look[] = [];
  for (const rule of acts) for (const db of dbs) for (const collection of rule.hide ? [rule.name, HELD + rule.name] : [rule.name]) for (const f of rule.find) {
    const match = matchOf(f, uid, email);
    if (match) out.push({ rule, db, collection, match });
  }
  for (const rule of acts) if (rule.scan) for (const db of dbs) out.push({ rule, db, collection: rule.name, match: { all: true }, scan: true });
  for (const rule of acts) for (const f of rule.off) for (const db of dbs) out.push({ rule, db, collection: rule.name, match: { field: f, op: 'has', value: uid }, scan: true });
  return out;
}

/** Lists whose entries are the person themselves or their words: the entry goes. Everywhere else a stand-in keeps the places right. */
const ENTRIES = new Set(['lines', 'members', 'invites', 'people']);
/** A record that other people share, without this person. Names go only from the part that is about them. */
export function withoutPerson(data: Record<string, any>, uid: string, standIn: string): Record<string, any> {
  const theirs = (x: any) => !!x && typeof x === 'object' && [x.uid, x.id, x.who, x.by].includes(uid);
  const swap = (s: string) => s.split(uid).join(standIn);
  const clean = (v: any, key = ''): any => {
    if (typeof v === 'string') {
      // Many records are one packed text (alerts, invitations): open it, clean it, pack it again.
      if (/^\s*[[{]/.test(v) && v.includes(uid)) { let open: any; try { open = JSON.parse(v); } catch { return swap(v); } return JSON.stringify(clean(open, key)); }
      return swap(v);
    }
    if (Array.isArray(v)) return (ENTRIES.has(key) ? v.filter(x => !theirs(x)) : v).map(x => clean(x));
    if (!v || typeof v !== 'object') return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [swap(k), clean(x, k)]));
    if (theirs(v)) for (const [f, to] of [['name', GONE_NAME], ['displayName', GONE_NAME], ['userName', GONE_NAME], ['photo', ''], ['photoURL', ''], ['email', ''], ['phone', '']]) if (f in out) out[f] = to;
    return out;
  };
  const out = clean(data);
  // A party needs a leader who is still there.
  if (data.leader === uid && Array.isArray(out.members)) { if (out.members.length) out.leader = out.members[0].uid; else out.status = 'closed'; }
  return out;
}

export function createDeletionJob(d: Deps) {
  const { store, files } = d;

  // ── Deciding ──
  /** Did anyone else buy this, or get a licence for it or for a part of it? */
  async function sold(row: Row, uid: string): Promise<boolean> {
    const parts = [row.data.tracks, row.data.episodes, row.data.songs].flatMap(x => (Array.isArray(x) ? x : [])).map(x => x?.id).filter((x): x is string => typeof x === 'string');
    if (Array.isArray(row.data.purchasedBy) && others(row.data.purchasedBy, uid)) return true;
    for (const id of [row.id, ...parts.slice(0, 200)]) for (const [c, field] of [['licenseLedger', 'workId'], ['evite_theme_licenses', 'themeId'], ['ppvPurchases', 'eventId']])
      for (const db of store.dbs) for (let after: string | null = null; ;) {
        const rows = await store.find(db, c, { field, op: 'is', value: id }, after, 100);
        if (rows.some(l => [l.data.subjectUid, l.data.uid].some(x => x && x !== uid))) return true;
        if (rows.length < 100) break;
        after = rows[rows.length - 1].id;
      }
    // Licences sold before the ledger existed are only in each buyer's own library.
    for (const id of [row.id, ...parts.slice(0, 200)]) if ((await store.findGroup(store.dbs[0], 'contentLicenses', 'contentId', id, null, 5)).some(x => x.path.split('/')[1] !== uid)) return true;
    return false;
  }
  async function keeps(rule: RecordRule, row: Row, uid: string): Promise<'SOLD' | 'SHARED' | null> {
    for (const f of rule.shared) {
      if (f !== 'coedit') { if (others(row.data[f], uid)) return 'SHARED'; continue; }
      for (const db of store.dbs) { const c = await store.get(db, `coedit/${row.id}`); if (c && (others(c.data.memberIds, uid) || others(c.data.members, uid))) return 'SHARED'; }
    }
    return rule.sell && (await sold(row, uid)) ? 'SOLD' : null;
  }
  /** Film ids and file paths a kept record still needs. */
  const needs = (data: unknown): string[] => [...files.named(data), ...(JSON.stringify(data ?? null).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [])];

  // ── Doing ──
  const add = (r: Request, k: string, n = 1) => { r.counts[k] = (r.counts[k] ?? 0) + n; };
  async function remember(r: Request, db: string, row: Row) {
    const key = `${db}:${shown(row.path)}`;
    if (r.kept.includes(key)) return;
    const files = new Set([...r.keptFiles, ...needs(row.data)]);
    // Pages, versions and shared edits inside it can name files the record itself does not.
    const inside = async (at: string, path: string): Promise<void> => {
      for (const c of await store.children(at, path)) for (let after: string | null = null; ;) {
        const page = await store.list(at, `${path}/${c}`, PAGE, after);
        for (const x of page) { for (const n of needs(x.data)) files.add(n); await inside(at, x.path); }
        if (files.size > MAX_KEPT || page.length < PAGE) break;
        after = page[page.length - 1].id;
      }
    };
    await inside(db, shown(row.path));
    for (const at of store.dbs) { const co = await store.get(at, `coedit/${row.id}`); if (co) { for (const n of needs(co.data)) files.add(n); await inside(at, co.path); } }
    r.keptFiles = [...files];
    r.kept.push(key); // last: a crash above must look at this record again, or its files would be deleted
    if (r.kept.length > MAX_KEPT || r.keptFiles.length > MAX_KEPT) throw new NeedsStaff('More shared or sold work than the job can track');
  }
  async function dropFiles(r: Request, row: Row) {
    const safe = new Set(r.keptFiles);
    for (const p of files.named(row.data)) if (!safe.has(p) && (await files.removeOwned(r.uid, p))) add(r, 'files');
    const mine = [`hq/user/${r.uid}/`, `collab/[^/"]+/${r.uid}/`, `drive/u/${r.uid}/`, ...(root(row.path) === 'driveTransfers' ? [`transfers/\\d+d/${row.id}/`] : [])].map(x => x.replace(/[-]/g, '\\-')).join('|');
    for (const m of JSON.stringify(row.data ?? null).matchAll(new RegExp(`"(?:b2:)?((?:${mine})[^"\\\\]+)"`, 'g'))) if (!safe.has(m[1])) { await files.removeVault(m[1]); add(r, 'files'); }
  }
  /** A row and everything under it, deepest first, so a crash never leaves rows nobody can find again. */
  async function dropTree(r: Request, db: string, path: string, row: Row | null): Promise<void> {
    for (const c of await store.children(db, shown(path))) for (;;) {
      const page = await store.list(db, `${shown(path)}/${c}`, PAGE);
      if (!page.length) break;
      for (const x of page) await dropTree(r, db, x.path, x);
    }
    if (row) await dropFiles(r, row);
    await store.remove(db, path);
  }
  async function drop(r: Request, db: string, rule: RecordRule, row: Row) {
    for (const c of rule.children) for (const cdb of store.dbs) for (;;) {
      const page = c.field === '@id' ? [await store.get(cdb, `${c.name}/${row.id}`)].filter((x): x is Row => !!x) : await store.find(cdb, c.name, { field: c.field, op: 'is', value: row.id }, null, PAGE);
      if (!page.length) break;
      for (const x of page) { await dropTree(r, cdb, x.path, x); add(r, c.name); }
    }
    if (rule.name === 'hostedVideos') {
      if (r.keptFiles.includes(row.id)) return void (await remember(r, db, row));
      await files.removeFilm(row.id, row.data.library === 'private');
    }
    if (rule.name === 'mediaTrash') await emptyFolder(r, `media-trash/${row.id}/`);
    await dropTree(r, db, row.path, row);
    add(r, rule.name);
  }
  async function emptyFolder(r: Request, prefix: string) {
    const safe = new Set(r.keptFiles);
    for (let page: string | null = null; ;) {
      const f = await files.folder(prefix, page);
      for (const p of f.paths) if (!safe.has(p)) { await files.remove(p); add(r, 'files'); }
      if (!f.next) return;
      page = f.next;
    }
  }
  const nameless = (row: Row, uid: string, fields: string[]) => {
    const set: Record<string, unknown> = {};
    for (const f of fields) if (row.data[f] === uid) set[f] = GONE;
    // Only the person's own name: a debate also names the other side.
    const side = (f: string) => /^(challenger|defender)/.exec(f)?.[1];
    for (const f of NAME_FIELDS) if (f in row.data && (!side(f) || `${side(f)}Id` in set)) set[f] = GONE_NAME;
    for (const f of PHOTO_FIELDS) if (f in row.data && (!side(f) || `${side(f)}Id` in set)) set[f] = '';
    return set;
  };
  async function apply(r: Request, l: Look, row: Row) {
    const { rule, db } = l;
    if (l.scan) {
      if (!holds(l, r.uid, row)) return;
      r.standIn ??= `gone-${d.newCode()}`;
      await store.rewrite(db, row.path, x => withoutPerson(x, r.uid, r.standIn!));
      return add(r, `unnamed:${rule.name}`);
    }
    if (rule.action === 'LEAVE') { for (const f of rule.find) if (f.endsWith('[]')) await store.take(db, row.path, f.slice(0, -2), r.uid); else if (row.data[f] === r.uid) await store.patch(db, row.path, { [f]: GONE }); return add(r, `left:${rule.name}`); }
    if (rule.action === 'STRIP') { await store.patch(db, row.path, nameless(row, r.uid, rule.find)); return add(r, `unnamed:${rule.name}`); }
    const why = await keeps(rule, row, r.uid);
    if (!why) return drop(r, db, rule, row);
    if (!r.kept.includes(`${db}:${shown(row.path)}`)) add(r, `kept:${rule.name}`);
    await remember(r, db, row);
    if (row.path.startsWith(HELD)) await store.move(db, row.path, shown(row.path));
    // Unlisted, not private: buyers can still open it. Sales stop because the seller can no longer be paid (saleRouteFor in server.ts).
    if (why === 'SOLD' && (rule.name === 'videos' || rule.name === 'albums')) await store.patch(db, shown(row.path), visibilityFields('UNLISTED', rule.name === 'videos' ? 'video' : 'album'));
  }

  // ── What stops it ──
  async function blockers(uid: string): Promise<Blocker[]> {
    const out: Blocker[] = [];
    const [prod] = store.dbs, user = { ...(await store.get(prod, `users/${uid}`))?.data, ...(await store.get(prod, `users/${uid}/private/profile`))?.data } as Record<string, any>;
    if (user.isChild === true || user.accountType === 'CHILD' || user.managedByUid || user.guardianUid) out.push({ kind: 'CHILD', text: 'A parent, school or employer looks after this account. Ask them to close it.', names: [] });
    if (Array.isArray(user.childUids) && user.childUids.length) out.push({ kind: 'PARENT', text: 'You look after a child’s account. Email us first, so it is not left without a parent.', names: [] });
    for (const db of store.dbs) if (await store.get(db, `admins/${uid}`)) { out.push({ kind: 'STAFF', text: 'This account runs Plajah. Another owner has to remove its staff access first.', names: [] }); break; }
    const orgs = await store.find(prod, 'organizations', { field: 'creatorId', op: 'is', value: uid }, null, 50);
    const live = orgs.filter(o => !o.data.deleted && !o.data.isDeleted);
    if (live.length) out.push({ kind: 'ORG', text: 'You own an organisation. Hand it to someone else, or delete it.', names: live.map(o => String(o.data.name || 'An organisation')) });
    const clinics = await d.clinics(uid);
    if (clinics.length) out.push({ kind: 'CLINIC', text: 'You own a clinic with patient records. Email us to hand it over.', names: clinics });
    const lead: string[] = [];
    for (const t of await store.find(prod, 'museionTeam', { field: 'uid', op: 'is', value: uid }, null, 400)) {
      if (t.data.gone || t.data.role !== 'LEAD') continue;
      const m = (await store.get(prod, `museionProjects/${t.data.id}`))?.data.members;
      if (Array.isArray(m) && m.length > 1 && !m.some(x => x.role === 'LEAD' && x.uid !== uid)) lead.push(String(t.data.title || 'A project'));
    }
    if (lead.length) out.push({ kind: 'MUSEION', text: 'You are the only lead of a Museion project with other people in it. Make someone else a lead.', names: lead });
    return out;
  }
  /** Kinds of record in the live databases that nobody has written a rule for. */
  async function unknown(): Promise<string[]> {
    const out: string[] = [];
    for (const db of store.dbs) for (const c of await store.roots(db)) if (!ruleFor(c)) out.push(`${db}:${c}`);
    return out;
  }

  // ── The steps of a deletion ──
  class NeedsStaff extends Error {}
  type Step = (r: Request, spend: () => boolean) => Promise<boolean>; // true = finished, false = out of time, carry on later
  /** Works through a list a page at a time, keeping its place in r.at and r.after. */
  async function walk<T>(r: Request, list: T[], spend: () => boolean, page: (x: T, after: string | null) => Promise<string | null>, save: () => Promise<void>): Promise<boolean> {
    while (r.at < list.length) {
      if (!spend()) return false;
      r.after = await page(list[r.at], r.after);
      if (r.after === null) r.at++;
      await save();
    }
    return true;
  }
  const pageOf = (each: (l: Look, row: Row) => Promise<void>) => async (l: Look, after: string | null) => {
    const rows = await store.find(l.db, l.collection, l.match, after, PAGE);
    for (const row of rows) await each(l, row);
    return rows.length < PAGE ? null : rows[rows.length - 1].id;
  };
  const dbOf = (g: 'PROD' | 'OPS') => store.dbs[g === 'PROD' ? 0 : 1];
  const folders = (uid: string) => ['users', 'books', 'pitchdecks', 'genCloud', 'posts', 'personal', 'fabula', 'public-shows', 'sanctuaries', 'taleoAnalysis', 'protected-hq/user'].map(x => `${x}/${uid}/`);

  async function leftovers(r: Request): Promise<string[]> {
    const left = new Map<string, number>(), note = (k: string) => left.set(k, (left.get(k) ?? 0) + 1), kept = new Set(r.kept);
    const pool = async <T,>(xs: T[], f: (x: T) => Promise<void>) => { let i = 0; await Promise.all(Array.from({ length: 16 }, async () => { while (i < xs.length) await f(xs[i++]); })); };
    const unkept = (db: string, x: Row) => !kept.has(`${db}:${shown(x.path)}`);
    await pool(looks(store.dbs, r.uid, r.emailOk ? r.email : ''), async l => {
      for (let after: string | null = null; ;) {
        const rows = await store.find(l.db, l.collection, l.match, after, PAGE);
        for (const x of rows) if (unkept(l.db, x) && holds(l, r.uid, x)) note(l.collection);
        if (rows.length < PAGE) return;
        after = rows[rows.length - 1].id;
      }
    });
    for (const x of GROUPS) for (let after: string | null = null; ;) {
      const rows = await store.findGroup(dbOf(x.db), x.group, x.field, r.uid, after, PAGE);
      for (const y of rows) if (x.under.includes(root(y.path))) note(`${root(y.path)}/${x.group}`);
      if (rows.length < PAGE) break;
      after = rows[rows.length - 1].path;
    }
    // Look for the person in fields the rules did not expect.
    const probes: Array<{ db: string; c: string; m: Match }> = [];
    for (const db of store.dbs) for (const c of await store.roots(db)) {
      const rule = ruleFor(c);
      if (!rule) { note(`${c} (no rule)`); continue; }
      if (rule.action === 'KEEP' || rule.action === 'ORG' || rule.action === 'LEAVE') continue;
      for (const f of ID_FIELDS) if (!rule.mentions.includes(f)) probes.push({ db, c, m: { field: f, op: 'is', value: r.uid } });
      for (const f of ID_LISTS) probes.push({ db, c, m: { field: f, op: 'has', value: r.uid } });
      probes.push({ db, c, m: { field: '@id', op: 'is', value: r.uid } });
    }
    await pool(probes, async p => {
      const rule = ruleFor(p.c)!;
      // Other people's rows may list this person, for example as someone who liked them. That is not theirs to delete.
      if ('op' in p.m && p.m.op === 'has' && rule.action === 'DELETE') return;
      for (const x of await store.find(p.db, p.c, p.m, null, 20)) if (unkept(p.db, x)) note(`${p.c} (${'field' in p.m ? p.m.field : 'id'})`);
    });
    for (const db of store.dbs) if ((await store.get(db, `users/${r.uid}`)) || (await store.children(db, `users/${r.uid}`)).length) note('users');
    if (await d.plans.active(r.uid)) note('paid plans');
    for (const f of folders(r.uid)) { const safe = new Set(r.keptFiles), p = await files.folder(f, null); if (p.paths.some(x => !safe.has(x))) note(`files in ${f.split('/')[0]}`); }
    return [...left].map(([k, n]) => `${k}: ${n}`).sort();
  }

  const steps = (save: (r: Request) => Promise<void>): Array<[string, Step]> => [
    ['start', async r => {
      const b = await blockers(r.uid);
      if (b.length) throw new NeedsStaff(`Blocked: ${b.map(x => x.kind).join(', ')}`);
      const u = await unknown();
      if (u.length) throw new NeedsStaff(`No deletion rule for: ${u.join(', ')}`);
      return true;
    }],
    ['lock', async r => { await d.signIn.lock(r.uid); r.lockedAt = d.now(); return true; }],
    ['plans', async r => { const n = await d.plans.end(r.uid); if (n) add(r, 'plans', n); return true; }],
    ['networks', async r => { const n = await d.askNetworks(r.uid); if (n) add(r, 'networks', n); return true; }],
    // Before the profile goes: the way to find these is kept inside it.
    ['connections', async r => { const n = await d.disconnect(r.uid); if (n) add(r, 'connections', n); return true; }],
    ['identity', async r => {
      for (const db of store.dbs) {
        const id = (await store.get(db, `loginIndex/${r.uid}`))?.data.plajahId;
        if (typeof id !== 'string') continue;
        await store.patch(db, `identities/${id}`, { status: 'closed', closedAt: d.now() }, [['primaryUid']]);
        await store.remove(db, `identities/${id}/logins/${r.uid}`);
        await store.remove(db, `loginIndex/${r.uid}`);
        add(r, 'Plajah ID');
      }
      return true;
    }],
    ['channel', async r => { await d.retireChannel(r.uid); return true; }],
    // Find what must stay before deleting anything, so its files are never touched.
    ['keep', (r, spend) => walk(r, looks(store.dbs, r.uid, r.emailOk ? r.email : '', x => x.sell || x.shared.length > 0).filter(l => !l.scan), spend, pageOf(async (l, row) => { if (await keeps(l.rule, row, r.uid)) { if (!r.kept.includes(`${l.db}:${shown(row.path)}`)) add(r, `kept:${l.rule.name}`); await remember(r, l.db, row); } }), () => save(r))],
    ['rows', (r, spend) => walk(r, looks(store.dbs, r.uid, r.emailOk ? r.email : ''), spend, pageOf((l, row) => apply(r, l, row)), () => save(r))],
    ['under', (r, spend) => walk(r, GROUPS, spend, async (x, after) => {
      const db = dbOf(x.db), rows = await store.findGroup(db, x.group, x.field, r.uid, after, PAGE);
      for (const row of rows) {
        if (!x.under.includes(root(row.path))) continue;
        if (x.action === 'DELETE') await dropTree(r, db, row.path, row);
        else {
          await dropFiles(r, row);
          await store.patch(db, row.path, { ...nameless(row, r.uid, [x.field]), [x.field]: GONE, deletedAt: d.now() }, TOMBSTONE_CLEAR_KEYS.filter(k => k in row.data).map(k => [k]));
        }
        add(r, x.group);
      }
      return rows.length < PAGE ? null : rows[rows.length - 1].path;
    }, () => save(r))],
    ['coedit', async (r, spend) => {
      for (const db of store.dbs) for (;;) {
        if (!spend()) return false;
        const rows = await store.find(db, 'coedit', { field: 'memberIds', op: 'has', value: r.uid }, null, 5);
        if (!rows.length) break;
        for (const row of rows) {
          if (others(row.data.memberIds, r.uid)) { await store.patch(db, row.path, {}, [['members', r.uid]]); await store.take(db, row.path, 'memberIds', r.uid); add(r, 'left:coedit'); }
          else { for (const at of store.dbs) await store.remove(at, `telaMediaRelease/${row.id}`); await dropTree(r, db, row.path, row); add(r, 'coedit'); }
        }
      }
      return true;
    }],
    ['profile', async (r, spend) => {
      for (const db of store.dbs) for (;;) {
        const kids = await store.children(db, `users/${r.uid}`);
        if (!kids.length) break;
        for (const c of kids) for (const x of await store.list(db, `users/${r.uid}/${c}`, PAGE)) { if (!spend()) return false; await dropTree(r, db, x.path, x); add(r, 'private records'); }
      }
      for (const db of store.dbs) { const u = await store.get(db, `users/${r.uid}`); if (u) { await dropFiles(r, u); await store.remove(db, u.path); add(r, 'profile'); } }
      return true;
    }],
    ['files', async r => { for (const f of folders(r.uid)) await emptyFolder(r, f); return true; }],
    ['check', async r => {
      if (d.now() < (r.lockedAt ?? 0) + PASS_MS) return false;
      const left = await leftovers(r);
      if (!left.length) { delete r.left; return true; }
      r.left = left;
      if (++r.passes >= MAX_PASSES) throw new NeedsStaff(`Still there after ${r.passes} passes: ${left.slice(0, 20).join('; ')}`);
      r.step = STEP.plans; r.at = 0; r.after = null;
      return false;
    }],
    ['signin', async r => { await d.signIn.remove(r.uid); if (await d.signIn.exists(r.uid)) throw new Error('the sign-in is still there'); return true; }],
  ];
  const STEP = { plans: 2 };

  // ── Hiding and putting back ──
  const hideable = (r: Request, held: boolean) => looks(store.dbs, r.uid, r.emailOk ? r.email : '', x => x.hide).filter(l => !l.scan && l.collection.startsWith(HELD) === held);
  async function hide(r: Request, spend: () => boolean, save: () => Promise<void>): Promise<boolean> {
    if (!r.before) {
      const u = (await store.get(store.dbs[0], `users/${r.uid}`))?.data;
      r.before = { isPrivate: u?.isPrivate ?? null, listable: u?.listable ?? null };
      await save();
    }
    await store.patch(store.dbs[0], `users/${r.uid}`, { isPrivate: true, listable: false, deletionPending: r.runAt });
    r.plans = await d.plans.pause(r.uid);
    await save();
    // A moved row leaves the search, so the next page starts at the same place. Kept rows are stepped over.
    return walk(r, hideable(r, false), spend, pageOf(async (l, row) => {
      if (await keeps(l.rule, row, r.uid)) return;
      await store.move(l.db, row.path, HELD + row.path);
      add(r, `hidden:${l.rule.name}`);
    }), save);
  }
  async function putBack(r: Request, spend: () => boolean, save: () => Promise<void>): Promise<boolean> {
    if (!(await walk(r, hideable(r, true), spend, pageOf(async (l, row) => { await store.move(l.db, row.path, shown(row.path)); }), save))) return false;
    const b = r.before ?? {}, set: Record<string, unknown> = {}, unset: string[][] = [['deletionPending']];
    for (const k of Object.keys(b)) if (b[k] === null) unset.push([k]); else set[k] = b[k];
    await store.patch(store.dbs[0], `users/${r.uid}`, set, unset);
    await d.plans.resume(r.uid, r.plans ?? []);
    return true;
  }

  // ── Running ──
  /** Does some of the work for one person. Safe to call at any time, from any server. */
  async function tick(uid: string, budget = 200): Promise<Status | 'DONE' | 'CANCELLED' | 'BUSY' | 'NONE'> {
    const cur = await d.requests.get(uid);
    if (!cur) return 'NONE';
    const r = cur.data, t = d.now();
    if (r.lease && r.lease > t) return 'BUSY';
    if (r.status === 'NEEDS_STAFF') return r.status;
    if (r.status === 'WAITING' && t >= r.runAt) { r.status = 'RUNNING'; r.step = r.at = 0; r.after = null; r.tries = 0; }
    else if (r.status === 'WAITING' && r.hidden) return 'WAITING';
    r.lease = t + LEASE_MS;
    let version = await d.requests.put(uid, r, cur.version);
    if (version === false) return 'BUSY';
    /** Fails if the request changed underneath, for example because the person cancelled. */
    const save = async () => { r.lease = d.now() + LEASE_MS; const v = await d.requests.put(uid, r, version as string); if (v === false) throw new Moved(); version = v; };
    const spend = () => budget-- > 0;
    const release = async () => { delete r.lease; await d.requests.put(uid, r, version as string); };
    try {
      if (r.status === 'WAITING') { if (await hide(r, spend, save)) { r.hidden = true; r.at = 0; r.after = null; } r.tries = 0; await release(); return 'WAITING'; }
      if (r.status === 'RESTORING') {
        if (!(await putBack(r, spend, save))) { await release(); return 'RESTORING'; }
        if (r.email) await d.mail(r.email, 'CANCELLED', {});
        await d.requests.remove(uid);
        return 'CANCELLED';
      }
      const all = steps(async () => save());
      while (r.step < all.length) {
        const was = r.step;
        if (!(await all[was][1](r, spend))) { r.tries = 0; await release(); return 'RUNNING'; }
        if (r.step === was) { r.step++; r.at = 0; r.after = null; }
        await save();
      }
      if (r.email && !r.mailed) { await d.mail(r.email, 'DONE', { code: r.code }); r.mailed = true; await save(); }
      await d.requests.receipt(r.code, { code: r.code, askedAt: r.askedAt, finishedAt: d.now(), counts: r.counts, keptBecause: [...new Set(RECORDS.filter(x => x.action === 'KEEP' || x.action === 'ORG').map(x => x.why))] });
      await d.requests.remove(uid);
      return 'DONE';
    } catch (e: any) {
      if (e instanceof Moved) return 'BUSY';
      r.lastError = String(e?.message || e).slice(0, 500);
      if (e instanceof NeedsStaff || ++r.tries >= MAX_TRIES) { r.status = 'NEEDS_STAFF'; await d.tellStaff(uid, r.lastError).catch(() => {}); }
      await release();
      return r.status;
    }
  }
  class Moved extends Error {}

  return {
    blockers, unknown, tick,
    async ask(uid: string, email: string, emailOk = false): Promise<{ request?: Request; blockers: Blocker[] }> {
      const had = await d.requests.get(uid);
      if (had) return { request: had.data, blockers: [] };
      const b = await blockers(uid);
      if (b.length) return { blockers: b };
      const t = d.now(), r: Request = { uid, email, emailOk, status: 'WAITING', askedAt: t, runAt: t + WAIT_MS, code: d.newCode(), step: 0, at: 0, after: null, counts: {}, kept: [], keptFiles: [], passes: 0, tries: 0 };
      if ((await d.requests.put(uid, r, null)) === false) return { request: (await d.requests.get(uid))?.data, blockers: [] };
      if (email) await d.mail(email, 'ASKED', { runAt: r.runAt }).catch(() => {});
      return { request: r, blockers: [] };
    },
    /** Works until the waiting period is over. False once deletion has begun. */
    async cancel(uid: string): Promise<boolean> {
      for (let i = 0; i < 6; i++) {
        const cur = await d.requests.get(uid);
        if (!cur) return true;
        const r = cur.data;
        if (r.status === 'RESTORING') return true;
        // A hiccup while hiding stops for staff, but nothing has been deleted: they can still change their mind.
        if (r.status !== 'WAITING' && !(r.status === 'NEEDS_STAFF' && d.now() < r.runAt)) return false;
        // The lease stays: whatever is being hidden this second finishes before anything is put back.
        Object.assign(r, { status: 'RESTORING', at: 0, after: null, tries: 0 });
        if ((await d.requests.put(uid, r, cur.version)) !== false) return true;
      }
      throw new Error('busy');
    },
    /** What a deletion would do. Changes nothing. */
    async count(uid: string, email: string): Promise<{ blockers: Blocker[]; unknown: string[]; would: Record<string, number>; plans: number }> {
      const would: Record<string, number> = {}, add1 = (k: string) => { would[k] = (would[k] ?? 0) + 1; }, seen = new Set<string>();
      for (const l of looks(store.dbs, uid, email)) for (let after: string | null = null; ;) {
        const rows = await store.find(l.db, l.collection, l.match, after, PAGE);
        for (const row of rows) {
          const key = `${l.db}:${shown(row.path)}`;
          if (seen.has(key) || !holds(l, uid, row)) continue;
          seen.add(key);
          const why = l.rule.action === 'DELETE' && !l.scan ? await keeps(l.rule, row, uid) : null;
          add1(`${why ? `keep (${why.toLowerCase()})` : l.scan ? 'take out of' : l.rule.action.toLowerCase()} ${l.rule.name}`);
        }
        if (rows.length < PAGE) break;
        after = rows[rows.length - 1].id;
      }
      for (const g of GROUPS) for (let after: string | null = null; ;) {
        const rows = await store.findGroup(dbOf(g.db), g.group, g.field, uid, after, PAGE);
        for (const x of rows) if (g.under.includes(root(x.path))) add1(`${g.action.toLowerCase()} ${root(x.path)}/${g.group}`);
        if (rows.length < PAGE) break;
        after = rows[rows.length - 1].path;
      }
      for (const db of store.dbs) for (const c of await store.children(db, `users/${uid}`)) would[`delete users/${c}`] = (would[`delete users/${c}`] ?? 0) + (await store.list(db, `users/${uid}/${c}`, 500)).length;
      return { blockers: await blockers(uid), unknown: await unknown(), would, plans: await d.plans.active(uid) };
    },
  };
}
export type DeletionJob = ReturnType<typeof createDeletionJob>;
