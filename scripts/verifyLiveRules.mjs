// Are the LIVE Firestore / Storage rules identical to the built files? Exit 0 = yes for every target, 1 = no.
//
//   node scripts/verifyLiveRules.mjs --all              (verifies every database + storage in firebase.json)
//   node scripts/verifyLiveRules.mjs plajah-prod:firestore.rules.min plajah-ops:firestore.ops.rules.min
//   node scripts/verifyLiveRules.mjs --storage          (verifies storage.rules + uploads/** guard)
//
// Auth: RULES_ACCESS_TOKEN (`gcloud auth print-access-token`), else firebase-tools login, else gcloud CLI.
import fs from 'node:fs';
import { API, PROJECT, getRulesToken, rulesHeaders } from './probeRuleset.mjs';

async function getJson(path, H) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(API + path, { headers: H });
    if (r.ok) return r.json();
    if (r.status !== 503 || attempt === 5) throw new Error(`${path}: HTTP ${r.status}`);
    await new Promise(res => setTimeout(res, 4000 * attempt));
  }
}

export async function verifyLiveTargets(targets, token) {
  const H = rulesHeaders(token);
  const { releases = [] } = await getJson(`projects/${PROJECT}/releases?pageSize=100`, H);
  let ok = true;
  for (const t of targets) {
    const suffix = t.kind === 'storage' ? `/firebase.storage/${t.target}` : `/cloud.firestore/${t.target}`;
    const rel = releases.find(r => r.name.endsWith(suffix));
    if (!rel) { console.log(`${t.kind}:${t.target}: no live release`); ok = false; continue; }
    const ruleset = await getJson(rel.rulesetName, H);
    const live = ruleset.source?.files?.[0]?.content ?? '';
    const built = fs.readFileSync(t.file, 'utf8');
    if (t.kind === 'storage' && !live.includes('match /uploads/')) {
      console.log(`::error::Live Storage rules (${t.target}) are MISSING match /uploads/ — uploads would be denied.`);
      ok = false; continue;
    }
    if (live === built) {
      console.log(`Live ${t.kind} rules verified: ${t.target} identical to ${t.file} (${live.length} bytes).`);
    } else {
      console.log(`${t.kind}:${t.target}: live rules differ from ${t.file} (live ${live.length} chars, built ${built.length}).`);
      ok = false;
    }
  }
  return ok;
}

if (process.argv[1] && (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('verifyLiveRules.mjs'))) {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const wantStorage = args.includes('--storage') || all;
  const pairs = args.filter(a => !a.startsWith('--'));

  let token;
  try { token = getRulesToken(); }
  catch (e) { console.error(e.message); process.exit(2); }

  const fb = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
  const targets = [];
  if (all) {
    for (const d of fb.firestore || []) targets.push({ kind: 'firestore', target: d.database, file: d.rules });
  } else {
    for (const p of pairs) {
      const idx = p.indexOf(':');
      if (idx > 0) targets.push({ kind: 'firestore', target: p.slice(0, idx), file: p.slice(idx + 1) });
    }
  }
  if (wantStorage) {
    for (const s of fb.storage || []) targets.push({ kind: 'storage', target: s.bucket, file: s.rules });
  }
  if (!targets.length) {
    console.error('usage: node scripts/verifyLiveRules.mjs --all | --storage | <database>:<file> [...]');
    process.exit(2);
  }
  try {
    const ok = await verifyLiveTargets(targets, token);
    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.error('could not verify live rules:', e.message);
    process.exit(1);
  }
}
