// Evaluates the users/{uid}.totalPoints freeze in firestore.rules with the Firebase Rules REST `:test` API.
// Read-only: it sends the rules text and test cases to Google for evaluation and DEPLOYS NOTHING.
// Same approach as scripts/testExperiencesRules.mjs. Usage: node scripts/testPointsRules.mjs
// Needs a live firebase-tools login (npx firebase-tools projects:list refreshes the token).
import fs from 'node:fs';
import os from 'node:os';
import { buildPointsRulesSource, cases, DB } from './pointsRulesCases.mjs';

const PROJECT = 'gen-lang-client-0665118474';
const cfgPath = os.homedir() + '/.config/configstore/firebase-tools.json';
const tok = JSON.parse(fs.readFileSync(cfgPath, 'utf8')).tokens;
if (!tok?.access_token || tok.expires_at < Date.now() + 60000) { console.error('Token expired — run `npx firebase-tools projects:list` once, then retry.'); process.exit(2); }

const src = buildPointsRulesSource();
// Nobody in these cases is a platform admin.
const uids = [...new Set(cases.map(c => c.who).filter(Boolean))];
const mocks = uids.map(u => ({ function: 'exists', args: [{ exactValue: `${DB}/admins/${u}` }], result: { value: false } }));

const body = {
  source: { files: [{ name: 'firestore.rules', content: src }] },
  testSuite: {
    testCases: cases.map(c => {
      const req = { method: c.method, path: c.path };
      if (c.who) req.auth = { uid: c.who, token: { email: `${c.who}@example.com`, email_verified: true, firebase: { sign_in_provider: 'password' } } };
      if (c.data) req.resource = { data: c.data };
      const tc = { expectation: c.expect, request: req, functionMocks: mocks };
      if (c.existing) tc.resource = { data: c.existing };
      return tc;
    }),
  },
};
const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`, {
  method: 'POST', headers: { Authorization: 'Bearer ' + tok.access_token, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT }, body: JSON.stringify(body),
});
const out = await res.json();
if (!res.ok) { console.error(JSON.stringify(out, null, 2).slice(0, 3000)); process.exit(1); }
if (out.issues?.length) console.log('ISSUES', JSON.stringify(out.issues, null, 1).slice(0, 3000));
const results = out.testResults || [];
let bad = 0;
results.forEach((r, i) => {
  if (r.state !== 'SUCCESS') { bad++; console.log('FAIL', cases[i].name, '→', r.state, (r.errorPosition ? 'line ' + r.errorPosition.line : ''), (r.debugMessages || []).slice(-3).join(' | ')); }
});
console.log(`${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
