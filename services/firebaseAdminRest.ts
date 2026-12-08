// firebaseAdminRest — server-side Firebase primitives WITHOUT firebase-admin, matching the
// rest of the Plajah backend (server.ts already signs service-account JWTs for OAuth + writes
// Firestore over REST). Side-effect free and reusable so routers can import it.
//
// Provides: a service-account OAuth access token, Firestore REST get/set/create/patch/delete,
// Firebase CUSTOM TOKEN minting (an SA-signed JWT — how child accounts get a real session),
// Firebase ID-token verification, and scrypt password hashing. Requires GOOGLE_SERVICE_ACCOUNT_JSON
// (full SA key JSON) and FIREBASE_API_KEY in the environment, exactly like server.ts.

import * as nodeCrypto from 'node:crypto';
import { dbIdFor, OPS_DATABASE_ID } from './opsCollections';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0665118474';
const DB_ID = process.env.FIREBASE_DB_ID || 'plajah-prod';
// The org back office lives in plajah-ops (services/opsCollections.ts); everything else in DB_ID.
// Born in plajah-ops (never in plajah-prod, so nothing to copy): routed there without joining OPS_COLLECTIONS,
// whose changes trigger the CI prod→ops copy.
const OPS_NATIVE = new Set(['churchOpenClasses', 'churchClassAttendance', 'orgMedia']);
const docRootFor = (pathOrCollection: string) => {
  const first = pathOrCollection.replace(/^\/+/, '').split('/')[0];
  const dbId = OPS_NATIVE.has(first) ? OPS_DATABASE_ID : dbIdFor(first, DB_ID);
  return `projects/${PROJECT_ID}/databases/${dbId}/documents`;
};
const baseFor = (pathOrCollection: string) => `https://firestore.googleapis.com/v1/${docRootFor(pathOrCollection)}`;

function serviceAccount(): { client_email: string; private_key: string } | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url');

// ── Credentials: a service-account key (env) OR Cloud Run's runtime identity (ADC) ─
// Locally we use GOOGLE_SERVICE_ACCOUNT_JSON. On Cloud Run there's no key file — we use the
// metadata server for access tokens and the IAM signJwt API (as the runtime service account) to
// mint Firebase custom tokens, so no private key is ever stored. Requires the runtime SA to have
// roles/iam.serviceAccountTokenCreator on itself and the IAM Credentials API enabled.
const onManagedPlatform = () => !!(process.env.K_SERVICE || process.env.GAE_SERVICE || process.env.GOOGLE_CLOUD_PROJECT);

async function metadata(path: string): Promise<string | null> {
  try {
    const res = await fetch(`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/${path}`, { headers: { 'Metadata-Flavor': 'Google' } });
    return res.ok ? await res.text() : null;
  } catch { return null; }
}

let _signerEmail: string | null = null;
async function signerEmail(): Promise<string | null> {
  const sa = serviceAccount();
  if (sa) return sa.client_email;
  if (_signerEmail) return _signerEmail;
  _signerEmail = await metadata('email');
  return _signerEmail;
}

// ── OAuth access token (cloud-platform scope) — SA key, else ADC metadata ─────────
let _token: { token: string; exp: number } | null = null;
export async function getAccessToken(): Promise<string | null> {
  // Local maintenance scripts may run as the operator's own Firebase CLI login instead of a key
  // (scripts/migrateClassroomCoursework.ts --firebase-login). Never set on the server.
  if (process.env.ADMIN_REST_ACCESS_TOKEN) return process.env.ADMIN_REST_ACCESS_TOKEN;
  if (_token && Date.now() < _token.exp - 120_000) return _token.token;
  const sa = serviceAccount();
  if (sa) {
    try {
      const now = Math.floor(Date.now() / 1000);
      const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now, exp: now + 3600,
      }))}`;
      const signer = nodeCrypto.createSign('RSA-SHA256');
      signer.update(unsigned);
      const jwt = `${unsigned}.${signer.sign(sa.private_key).toString('base64url')}`;
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
      });
      const data = await res.json() as any;
      if (!data.access_token) return null;
      _token = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
      return _token.token;
    } catch { return null; }
  }
  // ADC: Cloud Run runtime service account via the metadata server.
  const raw = await metadata('token');
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as any;
    if (!data.access_token) return null;
    _token = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
    return data.access_token;
  } catch { return null; }
}

// ── Firebase custom token — local SA-key signing, else IAM signJwt (ADC) ──────────
export async function createCustomToken(uid: string, claims?: Record<string, unknown>): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  const sa = serviceAccount();
  const email = sa?.client_email || await signerEmail();
  if (!email) return null;
  const payload: Record<string, unknown> = {
    iss: email, sub: email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now, exp: now + 3600, uid,
  };
  if (claims && Object.keys(claims).length) payload.claims = claims;

  if (sa) {
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
    const signer = nodeCrypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    return `${unsigned}.${signer.sign(sa.private_key).toString('base64url')}`;
  }
  // No key file — have the runtime SA sign the custom-token JWT via the IAM Credentials API.
  const at = await getAccessToken();
  if (!at) return null;
  try {
    const res = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${email}:signJwt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: JSON.stringify(payload) }),
    });
    if (!res.ok) { console.error('[admin] signJwt failed:', res.status, (await res.text().catch(() => '')).slice(0, 180)); return null; }
    const data = await res.json() as any;
    return data.signedJwt || null;
  } catch (e) { console.error('[admin] signJwt error:', e); return null; }
}

// ── Verify a caller's Firebase ID token → uid (API-key lookup, else public certs) ─
let _certs: { keys: Record<string, string>; exp: number } | null = null;
async function secureTokenCerts(): Promise<Record<string, string>> {
  if (_certs && Date.now() < _certs.exp) return _certs.keys;
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  const keys = await res.json() as Record<string, string>;
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  _certs = { keys, exp: Date.now() + (m ? parseInt(m[1], 10) : 3600) * 1000 };
  return keys;
}
export interface DecodedAuthToken {
  uid: string;
  isAnonymous: boolean;
  /** Account email (lower-cased) when the token carries one; `emailVerified` is false when unknown. */
  email?: string;
  emailVerified?: boolean;
  /** How this account signs in (e.g. 'google.com', 'password'), when known. Informational only. */
  provider?: string;
}

export async function verifyIdTokenDetailed(idToken: string): Promise<DecodedAuthToken | null> {
  if (!idToken) return null;
  const apiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
      });
      if (res.ok) {
        const data = await res.json() as any;
        const user = data.users?.[0];
        if (user?.localId) {
          const isAnonymous = !user.providerUserInfo || user.providerUserInfo.length === 0;
          const email = typeof user.email === 'string' ? user.email.toLowerCase() : undefined;
          return { uid: user.localId, isAnonymous, email, emailVerified: !!user.emailVerified, provider: user.providerUserInfo?.[0]?.providerId };
        }
      }
    } catch { /* fall through to cert verification */ }
  }
  // Cert-based verification (no API key needed) — validates signature + standard claims.
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (header.alg !== 'RS256' || !header.kid) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!(typeof payload.exp === 'number' && payload.exp > now)) return null;
    if (payload.aud !== PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    const cert = (await secureTokenCerts())[header.kid];
    if (!cert) return null;
    const ok = nodeCrypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), cert, Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;
    const isAnonymous = payload.firebase?.sign_in_provider === 'anonymous';
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined;
    return { uid: payload.sub, isAnonymous, email, emailVerified: !!payload.email_verified, provider: payload.firebase?.sign_in_provider };
  } catch { return null; }
}

export async function verifyIdToken(idToken: string): Promise<string | null> {
  const result = await verifyIdTokenDetailed(idToken);
  return result ? result.uid : null;
}

// ── Firestore REST value (de)serialization ───────────────────────────────────────
function toValue(v: unknown): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') return { mapValue: { fields: toFields(v as Record<string, unknown>) } };
  return { stringValue: String(v) };
}
function toFields(obj: Record<string, unknown>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = toValue(v);
  return out;
}
function fromValue(v: any): any {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  if ('timestampValue' in v) return v.timestampValue;
  return null;
}
function fromFields(fields: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) out[k] = fromValue(v);
  return out;
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

/** Get a document by path (e.g. 'learnerCredentials/maya.r'); null if missing. */
export async function fsGet(path: string): Promise<Record<string, any> | null> {
  try {
    const res = await fetch(`${baseFor(path)}/${path}`, { headers: await authHeaders() });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const data = await res.json() as any;
    return data.fields ? fromFields(data.fields) : {};
  } catch { return null; }
}

/** Like fsGet, but only a real 404 reads as "missing" — any other failure THROWS. For migrations, where
 *  mistaking a failed read for an absent doc would overwrite data. */
export async function fsGetStrict(path: string): Promise<Record<string, any> | null> {
  const res = await fetch(`${baseFor(path)}/${path}`, { headers: await authHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data = await res.json() as any;
  return data.fields ? fromFields(data.fields) : {};
}

/** Create-or-replace a document at a known id. Returns success. */
export async function fsSet(path: string, data: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`${baseFor(path)}/${path}`, { method: 'PATCH', headers: await authHeaders(), body: JSON.stringify({ fields: toFields(data) }) });
    return res.ok;
  } catch { return false; }
}

/** A document plus its updateTime, for compare-and-set writes with fsCommit({ updateTime }). null if missing. */
export async function fsGetVersioned(path: string): Promise<{ data: Record<string, any>; updateTime: string } | null> {
  const res = await fetch(`${baseFor(path)}/${path}`, { headers: await authHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path} failed: HTTP ${res.status}`);
  const d = await res.json() as any;
  return { data: d.fields ? fromFields(d.fields) : {}, updateTime: String(d.updateTime || '') };
}

/** Patch specific fields only (updateMask), leaving others intact. */
export async function fsPatch(path: string, data: Record<string, unknown>): Promise<boolean> {
  try {
    const mask = Object.keys(data).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    const res = await fetch(`${baseFor(path)}/${path}?${mask}`, { method: 'PATCH', headers: await authHeaders(), body: JSON.stringify({ fields: toFields(data) }) });
    return res.ok;
  } catch { return false; }
}

const PRIVATE_USER_FIELDS = ['email', 'birthYear', 'dateOfBirth', 'guardianUid', 'coGuardianUids', 'provisionedByTeacherUid', 'childUids', 'parentalControls'];

/** A user with users/{uid} and users/{uid}/private/profile merged, or null if there is no user. */
export async function fsGetUser(uid: string): Promise<Record<string, any> | null> {
  const [pub, priv] = await Promise.all([fsGet(`users/${uid}`), fsGet(`users/${uid}/private/profile`)]);
  return pub ? { ...pub, ...(priv || {}) } : null;
}

/** Patch a user, sending private fields to private/profile. */
export async function fsPatchUser(uid: string, data: Record<string, unknown>): Promise<boolean> {
  const pub: Record<string, unknown> = {}, priv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) (PRIVATE_USER_FIELDS.includes(k) ? priv : pub)[k] = v;
  const a = Object.keys(pub).length ? await fsPatch(`users/${uid}`, pub) : true;
  const b = Object.keys(priv).length ? await fsPatch(`users/${uid}/private/profile`, priv) : true;
  return a && b;
}

/** Append a doc with an auto id to a collection. Returns new id or null. */
export async function fsCreate(collection: string, data: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch(`${baseFor(collection)}/${collection}`, { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ fields: toFields(data) }) });
    if (!res.ok) return null;
    const json = await res.json() as any;
    return json.name?.split('/').pop() ?? null;
  } catch { return null; }
}

export async function fsDelete(path: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseFor(path)}/${path}`, { method: 'DELETE', headers: await authHeaders() });
    return res.ok;
  } catch { return false; }
}

/** Non-transactional bulk create-or-replace, chunked at the API's 500-write cap.
 *  Returns how many docs landed. Unlike fsSet, the doc id travels in the request
 *  BODY as a full resource name, so ids containing `:` (e.g. `detroit:1234.`)
 *  need no URL-path encoding — and per-write failures are logged, not swallowed,
 *  because "saved 0, silently" is exactly the bug class this replaced. */
export async function fsBatchWrite(docs: { path: string; data: Record<string, unknown> }[]): Promise<number> {
  // ⚠️ Firestore's batchWrite REJECTS the whole request (HTTP 400) if it
  // contains two writes to the same document path. A caller that passes
  // duplicate paths would otherwise lose entire 500-doc chunks silently — the
  // exact bug that dropped ~90% of a rental-compliance run. Collapse to the
  // last write per path (idempotent create-or-replace, so last wins).
  if (docs.length) {
    const byPath = new Map<string, { path: string; data: Record<string, unknown> }>();
    for (const d of docs) byPath.set(d.path, d);
    if (byPath.size !== docs.length) docs = [...byPath.values()];
  }
  let ok = 0;
  // A batchWrite targets one database, so group by database first.
  const byDb = new Map<string, typeof docs>();
  for (const d of docs) { const k = docRootFor(d.path); byDb.set(k, [...(byDb.get(k) || []), d]); }
  for (const [root, group] of byDb) for (let start = 0; start < group.length; start += 500) {
    const chunk = group.slice(start, start + 500);
    try {
      const res = await fetch(`https://firestore.googleapis.com/v1/${root}:batchWrite`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          writes: chunk.map(d => ({ update: { name: `${root}/${d.path}`, fields: toFields(d.data) } })),
        }),
      });
      if (!res.ok) {
        console.warn('[fsBatchWrite] HTTP', res.status, (await res.text()).slice(0, 300));
        continue;
      }
      const payload = await res.json() as any;
      const statuses: any[] = Array.isArray(payload?.status) ? payload.status : [];
      // google.rpc.Status serializes OK (code 0) with the code field omitted.
      for (let i = 0; i < chunk.length; i++) if (!statuses[i]?.code) ok++;
      const firstErr = statuses.find(s => s?.code);
      if (firstErr) console.warn('[fsBatchWrite] partial failure:', firstErr.code, firstErr.message);
    } catch (err: any) {
      console.warn('[fsBatchWrite] chunk failed:', err?.message || err);
    }
  }
  return ok;
}

/** One write in an atomic fsCommit. `mustNotExist` makes the whole commit fail if the doc is already there
 *  (how two racing requests can't both create the same thing); `mask` patches only those fields. */
export interface CommitWrite { path: string; data: Record<string, unknown>; mustNotExist?: boolean; mask?: string[];
  /** Optimistic concurrency: fail (conflict) unless the doc is still at this updateTime (from fsGetVersioned). */
  updateTime?: string }

/** All-or-nothing multi-document write (one database). `conflict` = a mustNotExist doc already existed. */
export async function fsCommit(writes: CommitWrite[]): Promise<{ ok: boolean; conflict: boolean; status: number }> {
  if (!writes.length) return { ok: true, conflict: false, status: 200 };
  const root = docRootFor(writes[0].path);
  if (writes.some(w => docRootFor(w.path) !== root)) throw new Error('fsCommit: writes span databases');
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({
        writes: writes.map(w => ({
          update: { name: `${root}/${w.path}`, fields: toFields(w.data) },
          ...(w.mask ? { updateMask: { fieldPaths: w.mask } } : {}),
          ...(w.mustNotExist ? { currentDocument: { exists: false } } : w.updateTime ? { currentDocument: { updateTime: w.updateTime } } : {}),
        })),
      }),
    });
    if (res.ok) return { ok: true, conflict: false, status: res.status };
    const body = (await res.text().catch(() => '')).slice(0, 300);
    const conflict = res.status === 409 || /ALREADY_EXISTS|FAILED_PRECONDITION/.test(body);
    if (!conflict) console.warn('[fsCommit] HTTP', res.status, body);
    return { ok: false, conflict, status: res.status };
  } catch (err: any) {
    console.warn('[fsCommit] failed:', err?.message || err);
    return { ok: false, conflict: false, status: 0 };
  }
}

/** Atomic increment; returns the new count, or null when it couldn't be counted. */
export async function fsBumpCounter(path: string, by = 1): Promise<number | null> {
  const root = docRootFor(path);
  const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ writes: [{ update: { name: `${root}/${path}`, fields: toFields({ at: Date.now() }) }, updateMask: { fieldPaths: ['at'] }, updateTransforms: [{ fieldPath: 'count', increment: { integerValue: String(by) } }] }] }),
  });
  if (!res.ok) return null;
  const v = ((await res.json()) as any)?.writeResults?.[0]?.transformResults?.[0]?.integerValue;
  return v === undefined ? null : Number(v);
}

/** Add one student atomically: marker (only if new), private roster, public seat count. Idempotent. */
export async function fsAddClassMember(classId: string, uid: string, source = 'class'): Promise<'added' | 'already' | 'error'> {
  const r = await addClassMemberOnce(classId, uid);
  // Every seat granted here (join code, open course, payment) makes the learner an Enrolled Student of it.
  if (r !== 'error') void import('./enrollmentServer').then(m => m.recordClassEnrollment(classId, uid, source)).catch(() => {});
  return r;
}

async function addClassMemberOnce(classId: string, uid: string): Promise<'added' | 'already' | 'error'> {
  const root = docRootFor('classMembers');
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ writes: [
        { update: { name: `${root}/classMembers/${classId}_${uid}`, fields: toFields({ classId, uid, at: Date.now() }) }, currentDocument: { exists: false } },
        { transform: { document: `${root}/classrooms/${classId}/private/roster`, fieldTransforms: [{ fieldPath: 'enrolledStudents', appendMissingElements: { values: [{ stringValue: uid }] } }] } },
        { transform: { document: `${root}/classrooms/${classId}`, fieldTransforms: [{ fieldPath: 'enrolledCount', increment: { integerValue: '1' } }] } },
      ] }),
    });
    if (res.ok) return 'added';
    return res.status === 409 ? 'already' : 'error';
  } catch { return 'error'; }
}

/** A class's roster: the private doc, plus a not-yet-stripped public list. */
export async function fsClassRoster(classId: string, cls?: Record<string, any> | null): Promise<string[]> {
  const roster = await fsGet(`classrooms/${classId}/private/roster`);
  const legacy = Array.isArray(cls?.enrolledStudents) ? cls!.enrolledStudents : [];
  return [...new Set<string>([...(Array.isArray(roster?.enrolledStudents) ? roster!.enrolledStudents : []), ...legacy])];
}

/** List a collection's documents (id + data), following pagination. Server-side only — this
 *  bypasses security rules, so callers must do their own authorization. */
class StrictListError extends Error {}

export async function fsList(
  collection: string,
  opts: { pageSize?: number; maxDocs?: number; idsOnly?: boolean; strict?: boolean } = {},
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const pageSize = opts.pageSize ?? 100;
  const maxDocs = opts.maxDocs ?? 1000;
  const out: Array<{ id: string; data: Record<string, any> }> = [];
  let pageToken: string | undefined;
  try {
    do {
      const qs = `pageSize=${pageSize}${opts.idsOnly ? '&mask.fieldPaths=__name__' : ''}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await fetch(`${baseFor(collection)}/${collection}?${qs}`, { headers: await authHeaders() });
      if (!res.ok) {
        // A migration must never mistake a failed read for an empty collection.
        if (opts.strict) throw new StrictListError(`List ${collection} failed: HTTP ${res.status}`);
        break;
      }
      const json = await res.json() as any;
      for (const d of json.documents ?? []) {
        out.push({ id: String(d.name).split('/').pop()!, data: d.fields ? fromFields(d.fields) : {} });
        if (out.length >= maxDocs) return out;
      }
      pageToken = json.nextPageToken;
    } while (pageToken);
  } catch (e) {
    if (opts.strict) throw e;
    /* return whatever we got */
  }
  return out;
}

/** Run a simple equality query on one collection (server-side only; bypasses rules). Up to 3 field
 *  filters are AND-ed. Returns id + data, max `limit` docs. */
export async function fsQuery(
  collection: string,
  filters: { field: string; value: string | number | boolean; op?: 'EQUAL' | 'ARRAY_CONTAINS' | 'LESS_THAN_OR_EQUAL' }[],
  limit = 50,
  orderBy?: { field: string; direction: 'ASCENDING' | 'DESCENDING' },
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const fieldFilter = (f: { field: string; value: string | number | boolean; op?: 'EQUAL' | 'ARRAY_CONTAINS' | 'LESS_THAN_OR_EQUAL' }) => ({
    fieldFilter: {
      field: { fieldPath: f.field },
      op: f.op || 'EQUAL',
      value: typeof f.value === 'string' ? { stringValue: f.value } : typeof f.value === 'boolean' ? { booleanValue: f.value } : Number.isInteger(f.value) ? { integerValue: String(f.value) } : { doubleValue: f.value },
    },
  });
  const where = filters.length === 1 ? fieldFilter(filters[0]) : { compositeFilter: { op: 'AND', filters: filters.map(fieldFilter) } };
  const body = { structuredQuery: { from: [{ collectionId: collection }], where, limit, ...(orderBy ? { orderBy: [{ field: { fieldPath: orderBy.field }, direction: orderBy.direction }] } : {}) } };
  try {
    const res = await fetch(`${baseFor(collection)}:runQuery`, { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body) });
    if (!res.ok) return [];
    const rows = await res.json() as any[];
    return rows.filter(r => r.document).map(r => ({ id: String(r.document.name).split('/').pop()!, data: r.document.fields ? fromFields(r.document.fields) : {} }));
  } catch { return []; }
}

/** Like fsQuery, but a failed query THROWS instead of reading as "no rows". For anything where a missing row
 *  would become a wrong figure, such as a finalized royalty statement. */
export async function fsQueryStrict(
  collection: string,
  filters: { field: string; value: string | number | boolean; op?: 'EQUAL' | 'ARRAY_CONTAINS' }[],
  limit = 50,
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const fieldFilter = (f: { field: string; value: string | number | boolean; op?: 'EQUAL' | 'ARRAY_CONTAINS' }) => ({
    fieldFilter: {
      field: { fieldPath: f.field },
      op: f.op || 'EQUAL',
      value: typeof f.value === 'string' ? { stringValue: f.value } : typeof f.value === 'boolean' ? { booleanValue: f.value } : Number.isInteger(f.value) ? { integerValue: String(f.value) } : { doubleValue: f.value },
    },
  });
  const where = filters.length === 1 ? fieldFilter(filters[0]) : { compositeFilter: { op: 'AND', filters: filters.map(fieldFilter) } };
  const res = await fetch(`${baseFor(collection)}:runQuery`, { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], where, limit } }) });
  if (!res.ok) throw new Error(`query ${collection} failed: HTTP ${res.status}`);
  const rows = await res.json() as any[];
  return rows.filter(r => r.document).map(r => ({ id: String(r.document.name).split('/').pop()!, data: r.document.fields ? fromFields(r.document.fields) : {} }));
}

// ── Custom auth claims (Identity Toolkit) ────────────────────────────────────────
// Claims are how a server-side decision reaches firestore.rules: the rules can read
// request.auth.token.<claim> but cannot call out. Note the propagation cost — a client keeps
// its old ID token for up to an hour, so callers should force getIdToken(true) after a change.

export async function getCustomClaims(uid: string): Promise<Record<string, unknown>> {
  const at = await getAccessToken();
  if (!at) return {};
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: [uid] }),
    });
    if (!res.ok) return {};
    const data = await res.json() as any;
    const raw = data.users?.[0]?.customAttributes;
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

/** Merge-set custom claims. Reads the existing set first so unrelated claims survive. */
export async function setCustomClaims(uid: string, claims: Record<string, unknown>): Promise<boolean> {
  const at = await getAccessToken();
  if (!at) return false;
  try {
    const merged = { ...(await getCustomClaims(uid)), ...claims };
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify(merged) }),
    });
    if (!res.ok) console.error('[admin] setCustomClaims failed:', res.status, (await res.text().catch(() => '')).slice(0, 180));
    return res.ok;
  } catch (e) { console.error('[admin] setCustomClaims error:', e); return false; }
}

// ── Password hashing (scrypt — built-in, no dependency) ──────────────────────────
export function hashPassword(password: string): string {
  const salt = nodeCrypto.randomBytes(16);
  const derived = nodeCrypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, saltB64, hashB64] = stored.split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64url');
    const expected = Buffer.from(hashB64, 'base64url');
    const derived = nodeCrypto.scryptSync(password, salt, expected.length);
    return derived.length === expected.length && nodeCrypto.timingSafeEqual(derived, expected);
  } catch { return false; }
}

export const adminConfig = {
  PROJECT_ID, DB_ID,
  hasServiceAccount: () => !!serviceAccount(),                       // literal SA key (needed by the local seeder)
  hasCredentials: () => !!serviceAccount() || onManagedPlatform(),  // SA key OR Cloud Run ADC (for the API endpoints)
};

// ── Real counts and counters (platform metrics) ──────────────────────────────────

export interface CountFilter { field: string; value: string | number | boolean; op?: 'EQUAL' | 'GREATER_THAN' | 'GREATER_THAN_OR_EQUAL' | 'LESS_THAN' | 'LESS_THAN_OR_EQUAL' }

const filterValue = (v: string | number | boolean) =>
  typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };

/** The true number of documents in a collection (optionally filtered) via a server-side count
 *  aggregation — not a capped client read. Returns null when the count could not be taken, so a
 *  failure never shows up as "0". */
export async function fsCount(collection: string, filters: CountFilter[] = []): Promise<number | null> {
  const ff = filters.map(f => ({ fieldFilter: { field: { fieldPath: f.field }, op: f.op || 'EQUAL', value: filterValue(f.value) } }));
  const where = ff.length === 0 ? undefined : ff.length === 1 ? ff[0] : { compositeFilter: { op: 'AND', filters: ff } };
  try {
    const res = await fetch(`${baseFor(collection)}:runAggregationQuery`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: collection }], ...(where ? { where } : {}) }, aggregations: [{ alias: 'n', count: {} }] } }),
    });
    if (!res.ok) return null;
    const rows = await res.json() as any[];
    const n = rows?.[0]?.result?.aggregateFields?.n?.integerValue;
    return n === undefined ? null : Number(n);
  } catch { return null; }
}

/** Query with range operators, newest-first, for admin read models. Server-side only. */
export async function fsQueryRange(
  collection: string,
  filters: CountFilter[],
  limit = 200,
  orderBy?: { field: string; direction: 'ASCENDING' | 'DESCENDING' },
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const ff = filters.map(f => ({ fieldFilter: { field: { fieldPath: f.field }, op: f.op || 'EQUAL', value: filterValue(f.value) } }));
  const where = ff.length === 0 ? undefined : ff.length === 1 ? ff[0] : { compositeFilter: { op: 'AND', filters: ff } };
  const body = { structuredQuery: { from: [{ collectionId: collection }], ...(where ? { where } : {}), limit, ...(orderBy ? { orderBy: [{ field: { fieldPath: orderBy.field }, direction: orderBy.direction }] } : {}) } };
  try {
    const res = await fetch(`${baseFor(collection)}:runQuery`, { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body) });
    if (!res.ok) return [];
    const rows = await res.json() as any[];
    return rows.filter(r => r.document).map(r => ({ id: String(r.document.name).split('/').pop()!, data: r.document.fields ? fromFields(r.document.fields) : {} }));
  } catch { return []; }
}

/** Set some fields and atomically add to others in one write (creates the doc when absent). */
export async function fsIncrementFields(path: string, set: Record<string, unknown>, increments: Record<string, number>): Promise<boolean> {
  const root = docRootFor(path);
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ writes: [{
        update: { name: `${root}/${path}`, fields: toFields(set) },
        updateMask: { fieldPaths: Object.keys(set) },
        updateTransforms: Object.entries(increments).map(([fieldPath, by]) => ({ fieldPath, increment: { integerValue: String(Math.trunc(by)) } })),
      }] }),
    });
    return res.ok;
  } catch { return false; }
}
