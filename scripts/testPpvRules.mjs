// Attacker cases for pay-per-view (ppv_events.purchasedBy, the private stream link, ppvPurchases) with the Rules REST `:test`
// API: read-only, deploys nothing. Retries 503s.
//   node scripts/minifyRules.mjs firestore.rules <tmp>/rules.min && node scripts/testPpvRules.mjs <tmp>/rules.min
// Expired token: run `npx firebase-tools projects:list` once.
import fs from 'node:fs';
import os from 'node:os';

const PROJECT = 'gen-lang-client-0665118474';
const tok = JSON.parse(fs.readFileSync(os.homedir() + '/.config/configstore/firebase-tools.json', 'utf8')).tokens;
if (!tok?.access_token || tok.expires_at < Date.now() + 60000) { console.error('Token expired: run `npx firebase-tools projects:list` once, then retry.'); process.exit(2); }

const DB = '/databases/(default)/documents';
const FALLBACK = [
  { function: 'exists', args: [{ anyValue: {} }], result: { value: false } },
  { function: 'get', args: [{ anyValue: {} }], result: { value: { data: {} } } },
];

const ev = {
  id: 'e1', ownerId: 'host', ownerName: 'Host', title: 'Seminar', description: '', thumbnailUrl: '', streamUrl: '',
  price: 10, isExclusive: false, startTime: 1, duration: 60, status: 'UPCOMING', purchasedBy: ['bob'],
};
const { purchasedBy, ...noList } = ev;
const E = 'ppv_events/e1';
const cases = [];
const t = (name, expect, uid, method, path, o = {}) => cases.push({ name, expect, uid, method, path: `${DB}/${path}`, ...o });
const upd = (name, expect, uid, data, existing = ev) => t(name, expect, uid, 'update', E, { existing, data });

upd('a buyer cannot add their own ticket', 'DENY', 'amy', { ...ev, purchasedBy: ['bob', 'amy'] });
upd('nobody can add a ticket for someone else', 'DENY', 'amy', { ...ev, purchasedBy: ['bob', 'carl'] });
upd('a buyer cannot create the list', 'DENY', 'amy', { ...ev, purchasedBy: ['amy'] }, noList);
upd('a free event is not self-granted either', 'DENY', 'amy', { ...ev, price: 0, purchasedBy: ['bob', 'amy'] }, { ...ev, price: 0 });
upd('a stranger cannot remove a ticket', 'DENY', 'amy', { ...ev, purchasedBy: [] });
upd('a stranger cannot zero the price', 'DENY', 'amy', { ...ev, price: 0 });
upd('a signed-out visitor cannot write', 'DENY', null, { ...ev, purchasedBy: ['bob', 'x'] });
upd('the organizer cannot add a ticket from the client', 'DENY', 'host', { ...ev, purchasedBy: ['bob', 'pal'] });
upd('the organizer cannot wipe tickets', 'DENY', 'host', { ...ev, purchasedBy: [] });
upd('the organizer cannot drop the list', 'DENY', 'host', noList);
upd('the organizer cannot hand the event to another payee', 'DENY', 'host', { ...ev, ownerId: 'mule' });
upd('the organizer edits the title', 'ALLOW', 'host', { ...ev, title: 'New title' });
upd('the organizer links a photo pool', 'ALLOW', 'host', { ...ev, photoPoolId: 'p1' });
upd('the organizer edits an event with no ticket list', 'ALLOW', 'host', { ...noList, price: 0 }, noList);

t('create with an empty list', 'ALLOW', 'host', 'create', E, { data: { ...ev, purchasedBy: [] } });
t('create without a list', 'ALLOW', 'host', 'create', E, { data: noList });
t('create with tickets already in it', 'DENY', 'host', 'create', E, { data: ev });
t('create in someone else’s name', 'DENY', 'amy', 'create', E, { data: { ...ev, purchasedBy: [] } });
t('anyone reads an event', 'ALLOW', null, 'get', E, { existing: ev });

const P = 'ppvPurchases/pi_1';
const row = { eventId: 'e1', uid: 'amy' };
t('a buyer cannot forge a payment row', 'DENY', 'amy', 'create', P, { data: row });
t('a buyer cannot clear a refund', 'DENY', 'amy', 'update', P, { existing: { ...row, refundedAt: 1 }, data: row });
t('payment rows are server-only', 'DENY', 'amy', 'get', P, { existing: row });

// The stream link: ppv_events/e1/private/stream. `event` is what get/getAfter see for the parent.
const S = `${E}/private/stream`;
const link = { url: 'https://stream.example.test/live', ownerId: 'host' };
const parent = event => ['get', 'getAfter'].map(fn => ({ function: fn, args: [{ exactValue: `${DB}/${E}` }], result: { value: { data: event } } }));
const s = (name, expect, uid, method, o = {}, event = ev) => t(name, expect, uid, method, S, { mocks: parent(event), ...o });

s('the organizer reads the link', 'ALLOW', 'host', 'get', { existing: link });
s('a ticket holder reads the link', 'ALLOW', 'bob', 'get', { existing: link });
s('a non-buyer cannot read the link', 'DENY', 'amy', 'get', { existing: link });
s('a signed-out visitor cannot read the link', 'DENY', null, 'get', { existing: link });
s('an event with no ticket list gives no one else the link', 'DENY', 'bob', 'get', { existing: link }, noList);
s('a re-created event does not inherit the old link', 'DENY', 'amy', 'get', { existing: link }, { ...ev, ownerId: 'amy', purchasedBy: [] });
s('the link cannot be listed', 'DENY', 'bob', 'list', { existing: link });
s('the organizer sets the link', 'ALLOW', 'host', 'create', { data: link });
s('the organizer changes the link', 'ALLOW', 'host', 'update', { existing: link, data: { ...link, url: 'https://other.example.test/' } });
s('the organizer removes the link', 'ALLOW', 'host', 'delete', { existing: link });
s('a buyer cannot change the link', 'DENY', 'bob', 'update', { existing: link, data: { ...link, ownerId: 'bob' } });
s('a buyer cannot delete the link', 'DENY', 'bob', 'delete', { existing: link });
s('a stranger cannot plant a link on someone’s event', 'DENY', 'amy', 'create', { data: { ...link, ownerId: 'amy' } });
s('a new owner cannot take over an old link', 'DENY', 'amy', 'update', { existing: link, data: { ...link, ownerId: 'amy' } }, { ...ev, ownerId: 'amy' });
s('the link must be https', 'DENY', 'host', 'create', { data: { ...link, url: 'javascript:alert(1)' } });
s('the link doc takes no extra fields', 'DENY', 'host', 'create', { data: { ...link, note: 'x' } });
t('no other private doc is opened', 'DENY', 'host', 'create', `${E}/private/other`, { data: link, mocks: parent(ev) });

// The public event doc must not take a link again; old docs that still carry one stay editable.
const old = { ...ev, streamUrl: 'https://old.example.test/' };
const { streamUrl, ...bare } = ev;
t('create with a public stream link', 'DENY', 'host', 'create', E, { data: { ...old, purchasedBy: [] } });
t('create with no streamUrl field', 'ALLOW', 'host', 'create', E, { data: { ...bare, purchasedBy: [] } });
upd('the organizer cannot publish a link on the event', 'DENY', 'host', old);
upd('the organizer cannot change an old public link', 'DENY', 'host', { ...old, streamUrl: 'https://new.example.test/' }, old);
upd('the organizer edits an event that still has an old link', 'ALLOW', 'host', { ...old, title: 'New title' }, old);
upd('the organizer blanks an old public link', 'ALLOW', 'host', ev, old);
upd('the organizer drops an old public link', 'ALLOW', 'host', bare, old);

const src = fs.readFileSync(process.argv[2] || new URL('../firestore.rules', import.meta.url), 'utf8');
const testCase = c => {
  const request = { method: c.method, path: c.path, time: new Date().toISOString() };
  if (c.uid) request.auth = { uid: c.uid, token: { email: `${c.uid}@example.test`, email_verified: true, firebase: { sign_in_provider: 'password' } } };
  if (c.data) request.resource = { data: c.data };
  const tc = { expectation: c.expect, request, functionMocks: [...(c.mocks || []), ...FALLBACK] };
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
console.log(`${cases.length - failed}/${cases.length} PPV rule cases passed`);
process.exit(failed ? 1 : 0);
