// Are the LIVE Firestore rules exactly the files we built? Exit 0 = yes for every pair, 1 = no.
//
//   RULES_ACCESS_TOKEN=$(gcloud auth print-access-token) node scripts/verifyLiveRules.mjs \
//     plajah-prod:firestore.rules.min plajah-ops:firestore.ops.rules.min
//
// The Rules API often answers 503 AFTER a release has gone through; the next `firebase deploy` attempt then
// fails with "409 release already exists". The deploy step calls this after a failed attempt so a deploy that
// landed is not reported as a failure, and the verify step calls it as the final proof.
import fs from 'node:fs';

const PROJECT = 'gen-lang-client-0665118474';
const API = 'https://firebaserules.googleapis.com/v1/';
const token = process.env.RULES_ACCESS_TOKEN;
const pairs = process.argv.slice(2);
if (!token || !pairs.length) {
  console.error('usage: RULES_ACCESS_TOKEN=… node scripts/verifyLiveRules.mjs <database>:<file> [...]');
  process.exit(2);
}
const H = { Authorization: 'Bearer ' + token, 'x-goog-user-project': PROJECT };

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(API + path, { headers: H });
    if (r.ok) return r.json();
    if (r.status !== 503 || attempt === 5) throw new Error(`${path}: HTTP ${r.status}`);
    await new Promise((res) => setTimeout(res, 4000 * attempt));
  }
}

let ok = true;
try {
  // pageSize=100: the default page is 10 and leftover releases can push ours off it.
  const { releases = [] } = await get(`projects/${PROJECT}/releases?pageSize=100`);
  for (const pair of pairs) {
    const [db, file] = pair.split(':');
    const rel = releases.find((r) => r.name.endsWith('/cloud.firestore/' + db));
    if (!rel) { console.log(`${db}: no live release`); ok = false; continue; }
    const ruleset = await get(rel.rulesetName);
    const live = ruleset.source.files[0].content;
    const built = fs.readFileSync(file, 'utf8');
    if (live === built) console.log(`Live Firestore rules verified: ${db} identical to ${file}.`);
    else { console.log(`${db}: live rules differ from ${file} (live ${live.length} chars, built ${built.length}).`); ok = false; }
  }
} catch (e) {
  console.log('could not verify live rules: ' + e.message);
  ok = false;
}
process.exit(ok ? 0 : 1);
