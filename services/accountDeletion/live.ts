// The real databases, files, plans and mail behind the account deletion job. SERVER ONLY.
// Every call throws on anything but success or a real "not there".
import { randomBytes } from 'node:crypto';
import { getAccessToken, adminConfig } from '../firebaseAdminRest';
import { OPS_DATABASE_ID, SECONDARY_DATABASE_IDS } from '../opsCollections';
import { objectBelongsTo, storagePathsIn } from '../mediaTrashPolicy';
import { bunnyPrivateConfig, bunnyStreamConfig } from '../bunnyStream/core';
import { deleteVideoIfPresent } from '../bunnyStream/server';
import { B2_PREFIX, deleteHqB2Objects } from '../hq/b2Store';
import { deliverDelete } from '../activitypub/delivery';
import { decryptCreds } from '../fediverse/auth';
import { revokeBlueskyOAuth } from '../fediverse/blueskyOAuth';
import { PHI_DATABASE_ID } from '../clinic/phi/types';
import type { S3Config } from '../objectStore/s3ops';
import type { Deps, Match, Request, Row, Store } from './job';

type Fetch = typeof fetch;
const BUCKET = process.env.STORAGE_BUCKET || 'gen-lang-client-0665118474.firebasestorage.app';

const enc = (v: unknown): any => v === null || v === undefined ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
    : { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, enc(x)])) } };
const dec = (v: any): any => 'arrayValue' in v ? (v.arrayValue.values ?? []).map(dec) : 'mapValue' in v ? decAll(v.mapValue.fields) : 'integerValue' in v ? Number(v.integerValue) : 'nullValue' in v ? null : Object.values(v)[0];
const decAll = (f: any = {}): Record<string, any> => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dec(v)]));
const fieldPath = (names: string[]) => names.map(n => `\`${n.replace(/[\\`]/g, '\\$&')}\``).join('.');
const urlPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export function firestoreStore(project: string, dbs: readonly string[], token: () => Promise<string | null> = getAccessToken, f: Fetch = fetch) {
  const docs = (db: string) => `projects/${project}/databases/${db}/documents`;
  const api = (db: string, tail = '') => `https://firestore.googleapis.com/v1/${docs(db)}${tail}`;
  /** Null means "not there", and only for the statuses the caller lists. */
  async function call(method: string, url: string, body?: unknown, missing: number[] = []): Promise<any> {
    for (let i = 0; ; i++) {
      const t = await token();
      if (!t) throw new Error('no server credentials');
      const res = await f(url, { method, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) }).catch((e: any) => ({ ok: false, status: 0, text: async () => String(e?.message || e) }) as unknown as Response);
      if (res.ok) return res.json();
      if (missing.includes(res.status)) return null;
      if (i < 3 && (res.status === 0 || res.status === 429 || res.status >= 500)) { await new Promise(r => setTimeout(r, 300 * 2 ** i)); continue; }
      const e: any = new Error(`Firestore ${method} ${url.split('/documents')[1]?.slice(0, 120)}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      e.status = res.status;
      throw e;
    }
  }
  const row = (d: any): Row => { const path = String(d.name).split('/documents/')[1]; return { path, id: path.split('/').pop()!, data: decAll(d.fields) }; };
  const where = (field: string, op: string, value: any) => ({ fieldFilter: { field: { fieldPath: field === '__name__' ? field : fieldPath([field]) }, op, value } });
  async function query(db: string, collectionId: string, all: boolean, filters: any[], afterPath: string | null, limit: number): Promise<Row[]> {
    const out = await call('POST', api(db, ':runQuery'), { structuredQuery: {
      from: [{ collectionId, ...(all ? { allDescendants: true } : {}) }],
      ...(filters.length ? { where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } } : {}),
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      ...(afterPath ? { startAt: { values: [{ referenceValue: `${docs(db)}/${afterPath}` }], before: false } } : {}), limit,
    } });
    const bad = (out as any[]).find(x => x.error);
    if (bad) throw new Error(`Firestore query ${collectionId}: ${JSON.stringify(bad.error).slice(0, 300)}`);
    return (out as any[]).filter(x => x.document).map(x => row(x.document));
  }
  const get = async (db: string, path: string) => { const d = await call('GET', api(db, `/${urlPath(path)}`), undefined, [404]); return d ? row(d) : null; };
  /** Writes that quietly do nothing when the row has gone. */
  const change = async (db: string, write: any) => { try { await call('POST', api(db, ':commit'), { writes: [{ ...write, currentDocument: { exists: true } }] }, [404]); } catch (e: any) { if (!/FAILED_PRECONDITION|NOT_FOUND/.test(String(e?.message))) throw e; } };
  const ids = async (url: string) => {
    const out: string[] = [];
    for (let pageToken = ''; ;) {
      const r = await call('POST', url, { pageSize: 300, ...(pageToken ? { pageToken } : {}) });
      out.push(...(r.collectionIds ?? []));
      if (!r.nextPageToken) return out;
      pageToken = r.nextPageToken;
    }
  };
  // Where the next page of a list starts. The list call also shows records that only exist as a folder for others; a search would skip them.
  const nextPage = new Map<string, string>();
  const store: Store = {
    dbs, get,
    async find(db, c, m: Match, after, n) {
      if ('field' in m && m.field === '@id') { const r = after ? null : await get(db, `${c}/${m.value}`); return r ? [r] : []; }
      const ref = (id: string) => ({ referenceValue: `${docs(db)}/${c}/${id}` });
      const filters = 'all' in m ? [] : 'prefix' in m ? [where('__name__', 'GREATER_THAN_OR_EQUAL', ref(m.prefix)), where('__name__', 'LESS_THAN', ref(`${m.prefix}\uf8ff`))] : [where(m.field, m.op === 'has' ? 'ARRAY_CONTAINS' : 'EQUAL', enc(m.value))];
      return query(db, c, false, filters, after ? `${c}/${after}` : null, n);
    },
    findGroup: (db, g, field, value, after, n) => query(db, g, true, [where(field, 'EQUAL', enc(value))], after, n),
    roots: db => ids(api(db, ':listCollectionIds')),
    children: (db, path) => ids(api(db, `/${urlPath(path)}:listCollectionIds`)),
    async list(db, c, n, after = null) {
      const key = (id: string) => `${db}|${c}|${n}|${id}`, page = async (token?: string) => {
        const out = await call('GET', api(db, `/${urlPath(c)}?pageSize=${n}&showMissing=true${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`));
        return { rows: ((out.documents ?? []) as any[]).map(row), token: out.nextPageToken as string | undefined };
      };
      let token: string | undefined;
      if (after) { token = nextPage.get(key(after)); nextPage.delete(key(after)); if (!token) return []; }
      const got = await page(token);
      if (got.token && got.rows.length) nextPage.set(key(got.rows[got.rows.length - 1].id), got.token);
      return got.rows;
    },
    async rewrite(db, path, fn) {
      for (let i = 0; ; i++) {
        const d = await call('GET', api(db, `/${urlPath(path)}`), undefined, [404]);
        if (!d) return;
        const was = decAll(d.fields), now = fn(was), keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter(k => JSON.stringify(was[k]) !== JSON.stringify(now[k]));
        if (!keys.length) return;
        try {
          await call('POST', api(db, ':commit'), { writes: [{ update: { name: `${docs(db)}/${path}`, fields: Object.fromEntries(keys.filter(k => now[k] !== undefined).map(k => [k, enc(now[k])])) }, updateMask: { fieldPaths: keys.map(k => fieldPath([k])) }, currentDocument: { updateTime: d.updateTime } }] });
          return;
        } catch (e: any) { if (i >= 4 || !(e.status === 409 || /FAILED_PRECONDITION|ABORTED/.test(String(e?.message)))) throw e; }
      }
    },
    async remove(db, path) { await call('DELETE', api(db, `/${urlPath(path)}`), undefined, [404]); },
    async patch(db, path, set, unset = []) {
      const keys = Object.keys(set).filter(k => set[k] !== undefined);
      if (!keys.length && !unset.length) return;
      await change(db, { update: { name: `${docs(db)}/${path}`, fields: Object.fromEntries(keys.map(k => [k, enc(set[k])])) }, updateMask: { fieldPaths: [...keys.map(k => fieldPath([k])), ...unset.map(fieldPath)] } });
    },
    async take(db, path, field, value) { await change(db, { transform: { document: `${docs(db)}/${path}`, fieldTransforms: [{ fieldPath: fieldPath([field]), removeAllFromArray: { values: [enc(value)] } }] } }); },
    async move(db, from, to) {
      const d = await call('GET', api(db, `/${urlPath(from)}`), undefined, [404]);
      if (!d) return;
      // The fields go across exactly as stored, dates and references included.
      await call('POST', api(db, ':commit'), { writes: [
        { update: { name: `${docs(db)}/${to}`, fields: d.fields ?? {} }, currentDocument: { exists: false } },
        { delete: `${docs(db)}/${from}`, currentDocument: { updateTime: d.updateTime } },
      ] });
    },
  };
  return { store, call, api, docs, query, where };
}

const OPEN = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete'];
/** Paid plans. During the wait charging is paused, which leaves each person's own choice to cancel alone. */
export function stripePlans(store: Store, stripe: () => any): Deps['plans'] {
  const [prod] = store.dbs;
  const every = async (c: string, field: string, value: string, op: 'is' | 'has' = 'is') => {
    const out: Row[] = [];
    for (const db of store.dbs) for (let after: string | null = null; ;) { const p = await store.find(db, c, { field, op, value }, after, 100); out.push(...p); if (p.length < 100) break; after = p[p.length - 1].id; }
    return out.map(r => r.data);
  };
  const subs = (rows: Record<string, any>[]) => rows.map(r => String(r.stripeSubscriptionId || '')).filter(s => s.startsWith('sub_'));
  async function own(uid: string): Promise<string[]> {
    const drive = await Promise.all(store.dbs.map(db => store.get(db, `driveAccounts/${uid}`)));
    return [...new Set([
      ...subs((await Promise.all([every('plajahPlusSubscriptions', 'subscriberId', uid), every('sanctuaryMemberships', 'memberId', uid), every('artistServicesSubscriptions', 'uid', uid), every('outletMemberships', 'uid', uid), every('donations', 'fromId', uid), every('clubMemberships', 'userId', uid)])).flat()),
      ...drive.flatMap(d => Object.keys(d?.data.subs ?? {})).filter(s => s.startsWith('sub_')),
    ])];
  }
  /** Plans other people pay for this person alone. One shared between several creators goes on without them. */
  async function theirs(uid: string): Promise<string[]> {
    const plus = [...(await every('plajahPlusSubscriptions', 'creatorIds', uid, 'has')), ...(await every('plajahPlusSubscriptions', 'boundCreatorId', uid))].filter(p => p.isMorph !== true && (!Array.isArray(p.creatorIds) || p.creatorIds.every((c: string) => c === uid)));
    const outlets: Record<string, any>[] = [];
    for (let after: string | null = null; ;) { const p = await store.find(prod, 'publications', { field: 'ownerId', op: 'is', value: uid }, after, 100); for (const x of p) outlets.push(...(await every('outletMemberships', 'publicationId', x.id))); if (p.length < 100) break; after = p[p.length - 1].id; }
    return [...new Set(subs([...plus, ...(await every('sanctuaryMemberships', 'creatorId', uid)), ...outlets]))];
  }
  const read = async (id: string) => { try { const s = await stripe().subscriptions.retrieve(id); return OPEN.includes(s.status) ? s : null; } catch (e: any) { if (e?.code === 'resource_missing') return null; throw e; } };
  const none = async (uid: string) => { const mine = await own(uid), fans = await theirs(uid); return { mine, fans }; };
  return {
    async pause(uid) {
      const { mine, fans } = await none(uid), out: string[] = [];
      for (const id of new Set([...mine, ...fans])) {
        const s = await read(id);
        if (!s) continue;
        if (s.metadata?.plajahDeletion === uid) { out.push(id); continue; }
        if (s.pause_collection) continue; // somebody paused it already: not ours to restart
        await stripe().subscriptions.update(id, { pause_collection: { behavior: 'void' }, metadata: { plajahDeletion: uid } });
        out.push(id);
      }
      return out;
    },
    async resume(uid, ids) {
      for (const id of ids) { const s = await read(id); if (s?.metadata?.plajahDeletion === uid) await stripe().subscriptions.update(id, { pause_collection: '', metadata: { plajahDeletion: '' } }); }
    },
    async end(uid) {
      const { mine, fans } = await none(uid);
      let n = 0;
      for (const id of mine) if (await read(id)) { await stripe().subscriptions.cancel(id); n++; }
      // Fans keep what they paid for until the end of the period and are not charged again.
      for (const id of fans) { const s = await read(id); if (s && !s.cancel_at_period_end) await stripe().subscriptions.update(id, { cancel_at_period_end: true }); }
      return n;
    },
    async active(uid) { let n = 0; for (const id of await own(uid)) if (await read(id)) n++; return n; },
  };
}

export interface LiveOptions { stripe: () => any; vault: () => S3Config | null; email?: (to: string, subject: string, text: string) => Promise<boolean>; staffEmail: string }

export function liveDeps(o: LiveOptions): Deps & { due(now: number): Promise<Array<{ uid: string; status: string }>>; needStaff(): Promise<Array<{ uid: string; why: string }>> } {
  const project = adminConfig.PROJECT_ID, dbs = [adminConfig.DB_ID, ...SECONDARY_DATABASE_IDS];
  if (dbs[1] !== OPS_DATABASE_ID) throw new Error('account deletion: unexpected database order');
  const fsx = firestoreStore(project, dbs), { store, call, api, docs, query, where } = fsx, [prod] = dbs;
  const gcs = async (method: string, tail: string): Promise<any> => {
    const res = await fetch(`https://storage.googleapis.com/storage/v1/b/${BUCKET}/o${tail}`, { method, headers: { Authorization: `Bearer ${await getAccessToken()}` }, signal: AbortSignal.timeout(30_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Storage ${method}: HTTP ${res.status}`);
    return res.status === 204 ? {} : res.json();
  };
  const identity = async (action: 'update' | 'delete' | 'lookup', body: unknown): Promise<any> => {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:${action}`, { method: 'POST', headers: { Authorization: `Bearer ${await getAccessToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    if (res.ok) return res.json();
    const text = await res.text();
    if (/USER_NOT_FOUND/.test(text)) return {};
    throw new Error(`Sign-in ${action}: HTTP ${res.status} ${text.slice(0, 200)}`);
  };
  const send = async (to: string, subject: string, text: string) => { if (!(await o.email?.(to, subject, text).catch(() => false))) console.warn('[account-deletion] an email was not sent'); };
  const state = (d: any): Request => JSON.parse(dec(d.fields.state));
  /** When this request next needs attention. Rows stopped for staff have none. */
  const nextAt = (r: Request) => (r.status === 'NEEDS_STAFF' ? null : r.status === 'WAITING' && r.hidden ? r.runAt : 0);
  const byName = (r: Row) => JSON.parse(r.data.state) as Request;

  return {
    store, plans: stripePlans(store, o.stripe),
    files: {
      named: v => storagePathsIn(v, BUCKET),
      async removeOwned(uid, path) {
        const at = `/${encodeURIComponent(path)}`, meta = await gcs('GET', at);
        if (!meta || !objectBelongsTo(uid, path, meta.metadata?.ownerUid)) return false;
        await gcs('DELETE', at);
        return true;
      },
      async folder(prefix, page) { const r = await gcs('GET', `?prefix=${encodeURIComponent(prefix)}&maxResults=200&fields=items(name),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`); return { paths: (r?.items ?? []).map((x: any) => x.name), next: r?.nextPageToken ?? null }; },
      async remove(path) { await gcs('DELETE', `/${encodeURIComponent(path)}`); },
      async removeVault(key) { await deleteHqB2Objects([B2_PREFIX + key], { s3: o.vault }); },
      async removeFilm(guid, isPrivate) {
        const cfg = isPrivate ? bunnyPrivateConfig(process.env) : bunnyStreamConfig(process.env);
        if (!cfg) throw new Error('Video hosting isn’t set up on this server');
        await deleteVideoIfPresent(cfg, guid);
      },
    },
    requests: {
      async get(uid) { const d = await call('GET', api(prod, `/accountDeletions/${uid}`), undefined, [404]); return d ? { data: state(d), version: d.updateTime } : null; },
      async put(uid, r, version) {
        try {
          const out = await call('POST', api(prod, ':commit'), { writes: [{
            update: { name: `${docs(prod)}/accountDeletions/${uid}`, fields: { uid: enc(uid), status: enc(r.status), nextAt: enc(nextAt(r)), state: enc(JSON.stringify(r)) } },
            currentDocument: version === null ? { exists: false } : { updateTime: version },
          }] });
          return out.writeResults[0].updateTime ?? out.commitTime;
        } catch (e: any) { if (e.status === 409 || /FAILED_PRECONDITION|ALREADY_EXISTS|NOT_FOUND/.test(String(e?.message))) return false; throw e; }
      },
      remove: uid => store.remove(prod, `accountDeletions/${uid}`),
      async receipt(code, data) { await call('PATCH', api(prod, `/accountDeletionReceipts/${code}`), { fields: enc(data).mapValue.fields }); },
    },
    signIn: {
      async lock(uid) { await identity('update', { localId: uid, disableUser: true, validSince: String(Math.floor(Date.now() / 1000)) }); },
      async remove(uid) { await identity('delete', { localId: uid }); },
      async exists(uid) { return !!(await identity('lookup', { localId: [uid] })).users?.length; },
    },
    /** The number is never handed to anyone else (as services/backendService.ts retireChannelNumber). */
    async retireChannel(uid) {
      const reg = await store.get(prod, 'fast_channel_numbers/registry'), n = reg?.data.byOwner?.[uid];
      if (typeof n !== 'number') return;
      const name = `${docs(prod)}/fast_channel_numbers/registry`;
      await call('POST', api(prod, ':commit'), { writes: [{ update: { name, fields: enc({ retired: { [n]: { ownerId: 'deleted-account', at: Date.now() } } }).mapValue.fields }, updateMask: { fieldPaths: [fieldPath(['retired', String(n)]), fieldPath(['byOwner', uid])] }, currentDocument: { exists: true } }] });
    },
    /** Bluesky sign-ins sit under the Bluesky id, which only the saved connection knows. */
    async disconnect(uid) {
      let n = 0;
      for (const db of dbs) for (let after: string | null = null; ;) {
        const rows = await store.list(db, `users/${uid}/fediverseAccounts`, 50, after);
        for (const a of rows) {
          if (a.data.protocol !== 'bluesky' || !a.data.credentials) continue;
          const did = decryptCreds(a.data.credentials).did;
          if (!did) continue;
          await revokeBlueskyOAuth(did); // asks Bluesky too, and hides its own failures, so look
          if (await store.get(prod, `bskyOauthSessions/${Buffer.from(did, 'utf8').toString('base64url').slice(0, 400)}`)) throw new Error('A Bluesky sign-in is still saved');
          n++;
        }
        if (rows.length < 50) break;
        after = rows[rows.length - 1].id;
      }
      return n;
    },
    async askNetworks(uid) {
      let n = 0;
      for (const db of dbs) for (let after: string | null = null; ;) {
        const rows = await store.find(db, 'ap_published', { field: 'actorKey', op: 'is', value: `u_${uid}` }, after, 50);
        for (const r of rows) if (!r.data.deletedAt) { await deliverDelete(r.id); n++; }
        if (rows.length < 50) break;
        after = rows[rows.length - 1].id;
      }
      return n;
    },
    async mail(to, kind, about) {
      const day = about.runAt ? new Date(about.runAt).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
      if (kind === 'ASKED') await send(to, 'Your Plajah account will be deleted', `You asked us to delete your Plajah account.\n\nYour public work is being taken out of sight, and we have paused charges on your plans. Nothing is deleted until ${day}. To keep your account, sign in before then, open plajah.com/delete-account and press "Keep my account".\n\nPlans bought through Apple or Google must be cancelled with Apple or Google.\n\nIf you did not ask for this, sign in, press "Keep my account" and change your password.`);
      if (kind === 'CANCELLED') await send(to, 'Your Plajah account stays', 'You kept your Plajah account. Your work is visible again and your plans continue.');
      if (kind === 'DONE') await send(to, 'Your Plajah account is deleted', `Your Plajah account has been deleted.\n\nYour receipt number is ${about.code}. We keep a few records without your profile, such as payments and safety reports, because the law or other people’s rights require it. Research work you were credited for stays credited.\n\nThis is our last email about this account.`);
    },
    /** Clinic records sit in their own database, under an id that starts with the owner’s. */
    async clinics(uid) {
      try { return (await query(PHI_DATABASE_ID, 'clinics', false, [where('ownerUid', 'EQUAL', enc(uid))], null, 20)).map(c => String(c.data.name || 'A clinic')); }
      catch (e: any) { if (e.status === 404 && /database/i.test(String(e.message))) return []; throw e; }
    },
    async tellStaff(uid, why) { console.error('[account-deletion] needs staff:', uid, why); await send(o.staffEmail, 'An account deletion needs help', `Account ${uid} has stopped.\n\n${why}`); },
    now: () => Date.now(),
    newCode: () => randomBytes(10).toString('hex').toUpperCase(),
    async due(now) {
      const r = await call('POST', api(prod, ':runQuery'), { structuredQuery: { from: [{ collectionId: 'accountDeletions' }], where: where('nextAt', 'LESS_THAN_OR_EQUAL', enc(now)), orderBy: [{ field: { fieldPath: 'nextAt' }, direction: 'ASCENDING' }], limit: 100 } });
      return (r as any[]).filter(x => x.document).map(x => byName({ path: '', id: '', data: decAll(x.document.fields) })).map(x => ({ uid: x.uid, status: x.status }));
    },
    async needStaff() { return (await store.find(prod, 'accountDeletions', { field: 'status', op: 'is', value: 'NEEDS_STAFF' }, null, 100)).map(byName).map(r => ({ uid: r.uid, why: r.lastError ?? '' })); },
  };
}
