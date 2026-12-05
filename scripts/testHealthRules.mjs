// Attacker cases for health records (users/{uid}/health_profile, health_sessions) with the Rules REST `:test`
// API: read-only, deploys nothing. Retries 503s.
//   node scripts/minifyRules.mjs firestore.rules <tmp>/rules.min && node scripts/testHealthRules.mjs <tmp>/rules.min
// Expired token: run `npx firebase-tools projects:list` once.
import fs from 'node:fs';
import os from 'node:os';

const PROJECT = 'gen-lang-client-0665118474';
const tok = JSON.parse(fs.readFileSync(os.homedir() + '/.config/configstore/firebase-tools.json', 'utf8')).tokens;
if (!tok?.access_token || tok.expires_at < Date.now() + 60000) { console.error('Token expired: run `npx firebase-tools projects:list` once, then retry.'); process.exit(2); }

const DB = '/databases/(default)/documents';
const get = (path, data) => ({ function: 'get', args: [{ exactValue: `${DB}/${path}` }], result: { value: { data } } });
const has = (path, value = true) => ({ function: 'exists', args: [{ exactValue: `${DB}/${path}` }], result: { value } });
const FALLBACK = [
  { function: 'exists', args: [{ anyValue: {} }], result: { value: false } },
  { function: 'get', args: [{ anyValue: {} }], result: { value: { data: {} } } },
];

const year = new Date().getFullYear();
const DAY = 86400000;
const adminMock = has('admins/boss');
const who = (pub = {}, priv = {}, consent = true) => [
  get('users/amy', { uid: 'amy', ...pub }),
  get('users/amy/private/profile', priv),
  has('users/amy/health_profile/consent', consent),
];
const ADULT = who({}, { birthYear: 1990 });

const cases = [];
const t = (name, expect, uid, method, path, o = {}) => cases.push({ name, expect, uid, method, path: `${DB}/${path}`, ...o });
const S = 'users/amy/health_sessions/s1';
const C = 'users/amy/health_profile/consent';
const rec = { source: 'vigor', startedAt: 1, endedAt: 2 };

// ── who can see records ─────────────────────────────────────────────────────
for (const p of [S, C]) {
  const o = { existing: rec, extra: ADULT };
  t(`owner reads ${p}`, 'ALLOW', 'amy', 'get', p, o);
  t(`stranger cannot read ${p}`, 'DENY', 'out', 'get', p, o);
  t(`signed out cannot read ${p}`, 'DENY', null, 'get', p, o);
  t(`a platform admin cannot read ${p}`, 'DENY', 'boss', 'get', p, { existing: rec, extra: [adminMock, ...ADULT] });
  t(`the admin email cannot read ${p}`, 'DENY', 'owner', 'get', p, { ...o, email: 'kmoody2003@gmail.com' });
  t(`a guardian cannot read ${p}`, 'DENY', 'parent', 'get', p, { existing: rec, extra: who({}, { guardianUid: 'parent' }) });
  t(`stranger cannot write ${p}`, 'DENY', 'out', 'create', p, { data: rec, extra: ADULT });
  t(`a platform admin cannot write ${p}`, 'DENY', 'boss', 'update', p, { existing: rec, data: rec, extra: [adminMock, ...ADULT] });
  t(`stranger cannot delete ${p}`, 'DENY', 'out', 'delete', p, o);
  t(`a platform admin cannot delete ${p}`, 'DENY', 'boss', 'delete', p, { existing: rec, extra: [adminMock, ...ADULT] });
  // data rights do not depend on still passing the gate
  t(`owner deletes ${p} even if no longer eligible`, 'ALLOW', 'amy', 'delete', p, { existing: rec, extra: who({ isChild: true }, {}, false) });
  t(`owner reads ${p} even if no longer eligible`, 'ALLOW', 'amy', 'get', p, { existing: rec, extra: who({ isChild: true }, {}, false) });
}

// ── adult gate (consent create and session create must agree) ───────────────
const gate = [
  ['adult by birth year', 'ALLOW', who({}, { birthYear: 1990 })],
  ['adult by birth year, exactly 19 years back', 'ALLOW', who({}, { birthYear: year - 19 })],
  ['birth year only, 18 years back is not certain', 'DENY', who({}, { birthYear: year - 18 })],
  ['adult by date of birth', 'ALLOW', who({}, { dateOfBirth: Date.now() - 6580 * DAY })],
  ['date of birth just short of 18', 'DENY', who({}, { dateOfBirth: Date.now() - 6560 * DAY })],
  ['born before 1970 (negative timestamp)', 'ALLOW', who({}, { dateOfBirth: Date.UTC(1950, 0, 1) })],
  ['no birth data at all', 'DENY', who({}, { email: 'a@b.c' })],
  ['teen birth year cannot be overridden by an adult date of birth', 'DENY', who({}, { birthYear: year - 14, dateOfBirth: Date.UTC(1980, 0, 1) })],
  ['teen birth year left on the public doc still counts', 'DENY', who({ birthYear: year - 14 }, { dateOfBirth: Date.UTC(1980, 0, 1) })],
  ['teen date of birth with an adult-looking birth year', 'DENY', who({}, { birthYear: year - 20, dateOfBirth: Date.now() - 5000 * DAY })],
  ['isChild account', 'DENY', who({ isChild: true }, { birthYear: 1990 })],
  ['CHILD account type', 'DENY', who({ accountType: 'CHILD' }, { birthYear: 1990 })],
  ['guardian-managed account', 'DENY', who({}, { guardianUid: 'parent', birthYear: 1990 })],
  ['teacher-provisioned account', 'DENY', who({}, { provisionedByTeacherUid: 'teach', birthYear: 1990 })],
  ['birth year stored as text', 'DENY', who({}, { birthYear: '1990' })],
];
for (const [name, expect, extra] of gate) {
  t(`consent create: ${name}`, expect, 'amy', 'create', C, { data: { version: '2026-12', grantedAt: 1 }, extra });
  t(`session create: ${name}`, expect, 'amy', 'create', S, { data: rec, extra });
}
t('no private profile at all', 'DENY', 'amy', 'create', C, { data: { version: 'x' }, extra: [get('users/amy', { uid: 'amy' })], noFallbackPrivate: true });
t('session needs consent', 'DENY', 'amy', 'create', S, { data: rec, extra: who({}, { birthYear: 1990 }, false) });
t('session update needs consent', 'DENY', 'amy', 'update', S, { existing: rec, data: rec, extra: who({}, { birthYear: 1990 }, false) });
t('owner updates their session', 'ALLOW', 'amy', 'update', S, { existing: rec, data: { ...rec, endedAt: 3 }, extra: ADULT });
t('an anonymous-style stranger path: another user writes their own uid into amy', 'DENY', 'eve', 'create', 'users/amy/health_sessions/x', { data: { ...rec, uid: 'eve' }, extra: ADULT });
t('no other health_profile document is writable', 'DENY', 'amy', 'create', 'users/amy/health_profile/other', { data: { a: 1 }, extra: ADULT });
// An owner must not be able to rewrite the evidence the gate reads.
t('owner cannot raise a stored birth year to adulthood', 'DENY', 'amy', 'update', 'users/amy/private/profile', { existing: { birthYear: year - 14 }, data: { birthYear: 1990 }, extra: [get('users/amy', { uid: 'amy' })] });
t('owner cannot remove a stored birth year', 'DENY', 'amy', 'update', 'users/amy/private/profile', { existing: { birthYear: year - 14, email: 'a' }, data: { email: 'a' }, extra: [get('users/amy', { uid: 'amy' })] });
t('owner declares a birth date once', 'ALLOW', 'amy', 'update', 'users/amy/private/profile', { existing: { email: 'a' }, data: { email: 'a', dateOfBirth: Date.UTC(1990, 0, 1) }, extra: [get('users/amy', { uid: 'amy' })] });
t('owner cannot change a declared birth date', 'DENY', 'amy', 'update', 'users/amy/private/profile', { existing: { dateOfBirth: Date.UTC(2012, 0, 1) }, data: { dateOfBirth: Date.UTC(1990, 0, 1) }, extra: [get('users/amy', { uid: 'amy' })] });

// ── run ─────────────────────────────────────────────────────────────────────
const src = fs.readFileSync(process.argv[2] || new URL('../firestore.rules', import.meta.url), 'utf8');
const testCase = c => {
  const request = { method: c.method, path: c.path, time: new Date().toISOString() };
  if (c.uid) request.auth = { uid: c.uid, token: { email: c.email || `${c.uid}@example.test`, email_verified: true, firebase: { sign_in_provider: 'password' } } };
  if (c.data) request.resource = { data: c.data };
  const fallback = c.noFallbackPrivate
    ? [{ function: 'exists', args: [{ anyValue: {} }], result: { value: false } }, { function: 'get', args: [{ anyValue: {} }], result: { undefined: {} } }]
    : FALLBACK;
  const tc = { expectation: c.expect, request, functionMocks: [...(c.extra || []), ...fallback] };
  if (c.existing) tc.resource = { data: c.existing };
  return tc;
};

let results;
for (let attempt = 1; ; attempt++) {
  const r = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok.access_token, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT },
    body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: src }] }, testSuite: { testCases: cases.map(testCase) } }),
  });
  const j = await r.json();
  if (r.status === 503 && attempt < 7) { await new Promise(res => setTimeout(res, 5000 * attempt)); continue; }
  if (!r.ok || !j.testResults) { console.error('rules test failed:', r.status, JSON.stringify(j).slice(0, 800)); process.exit(1); }
  results = j.testResults;
  break;
}
let failed = 0;
results.forEach((res, i) => {
  if (res.state === 'SUCCESS') return;
  failed++;
  console.log(`FAIL  expected ${cases[i].expect}: ${cases[i].name}`, JSON.stringify(res.debugMessages ?? res.errorPosition ?? '').slice(0, 300));
});
console.log(`${cases.length - failed}/${cases.length} health rule cases passed`);
process.exit(failed ? 1 : 0);
