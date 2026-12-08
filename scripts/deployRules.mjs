// Bulletproof Firebase Rules builder, prober, deployer, and verifier (Firestore + Storage).
//
//   node scripts/deployRules.mjs --all            build, grant-verify, probe, deploy, and read-back verify every DB + Storage in firebase.json
//   node scripts/deployRules.mjs --firestore      all Firestore databases in firebase.json
//   node scripts/deployRules.mjs --storage        all Storage buckets in firebase.json
//   node scripts/deployRules.mjs --only plajah-prod
//   node scripts/deployRules.mjs --all --dry-run  build + grant-verify + exact compiled byte probe + diff vs live (deploys nothing)
//
// Why this replaces `firebase-tools deploy --only firestore` for rules:
//   1. `firebase-tools` fails with a misleading "409 Requested entity already exists" both when a ruleset
//      exceeds 256,000 compiled bytes AND when retrying after a transient 503 that actually landed.
//   2. Reads every Firestore database & Storage bucket dynamically from firebase.json (scales to N databases
//      with zero workflow edits).
//   3. Builds & proves grant-for-grant equivalence via minifyRules + compactRules before touching Firebase.
//   4. Probes exact compiled executable byte size + headroom for every database before releasing.
//   5. Updates each release independently via REST PATCH (with 503 backoff, idempotent skip if unchanged,
//      live read-back recovery after 503, and automatic cleanup of unreleased rulesets + orphaned zzprobe-* releases).
import fs from 'node:fs';
import { minifyRules } from './minifyRules.mjs';
import { compactRules, expandRules, allowSet } from './compactRules.mjs';
import {
  API, PROJECT, cleanupStaleProbes, formatProbeLine, getRulesToken, probeRulesetSource, rulesHeaders,
} from './probeRuleset.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const noBuild = args.includes('--no-build');
const noMeasure = args.includes('--no-measure');
const wantAll = args.includes('--all') || (!args.includes('--firestore') && !args.includes('--storage') && !args.includes('--only'));
const wantFirestore = wantAll || args.includes('--firestore');
const wantStorage = wantAll || args.includes('--storage');
const onlyIdx = args.indexOf('--only');
const onlyTarget = onlyIdx >= 0 ? args[onlyIdx + 1] : null;

const fb = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));

function sourceFileForFirestore(entry) {
  // Derive source file from predeploy command if present, else strip `.min`
  for (const cmd of entry.predeploy || []) {
    const m = /minifyRules\.mjs\s+(\S+)\s+(\S+)/.exec(cmd);
    if (m && m[2] === entry.rules) return m[1];
  }
  return entry.rules.endsWith('.min') ? entry.rules.slice(0, -4) : entry.rules;
}

function buildFirestoreMin(entry) {
  const srcPath = sourceFileForFirestore(entry);
  const outPath = entry.rules;
  const raw = fs.readFileSync(srcPath, 'utf8');
  const min = minifyRules(raw);
  const { out, meta } = compactRules(min);
  const a = allowSet(min);
  const b = allowSet(expandRules(out, meta));
  if (a.rest !== b.rest || a.grants.join('|') !== b.grants.join('|')) {
    throw new Error(`${entry.database}: compactRules grant verification FAILED — refusing to write ${outPath}`);
  }
  const size = Buffer.byteLength(out);
  if (size >= 256 * 1024) {
    throw new Error(`${entry.database}: compacted source ${size} bytes exceeds 256 KiB source limit`);
  }
  fs.writeFileSync(outPath, out);
  const kb = n => (n / 1024).toFixed(1) + ' KiB';
  console.log(`[build] ${entry.database}: ${srcPath} ${kb(Buffer.byteLength(raw))} → ${outPath} ${kb(size)} (${meta.helpers.length + meta.templates.length} helpers, ${a.grants.length} grants verified)`);
  return out;
}

async function apiReq(path, H, init = {}, maxAttempts = 6) {
  let r;
  for (let attempt = 1; ; attempt++) {
    r = await fetch(API + path, { ...init, headers: H });
    if (r.status !== 503 || attempt === maxAttempts) return r;
    const wait = 4000 * attempt;
    console.log(`[rules-api] 503 on ${init.method || 'GET'} ${path}; retry ${attempt}/${maxAttempts - 1} in ${wait}ms`);
    await new Promise(res => setTimeout(res, wait));
  }
}

async function getLiveContent(releaseName, H) {
  const r = await apiReq(releaseName, H, { method: 'GET' });
  if (r.status === 404) return { exists: false, content: null, rulesetName: null };
  if (!r.ok) throw new Error(`GET ${releaseName} failed: HTTP ${r.status}`);
  const rel = await r.json();
  const rs = await apiReq(rel.rulesetName, H, { method: 'GET' });
  if (!rs.ok) throw new Error(`GET ${rel.rulesetName} failed: HTTP ${rs.status}`);
  const j = await rs.json();
  return { exists: true, content: j.source?.files?.[0]?.content ?? '', rulesetName: rel.rulesetName };
}

async function releaseOne({ kind, target, file, content }, H) {
  const releaseName = kind === 'storage'
    ? `projects/${PROJECT}/releases/firebase.storage/${target}`
    : `projects/${PROJECT}/releases/cloud.firestore/${target}`;
  const sourceName = kind === 'storage' ? 'storage.rules' : 'firestore.rules';

  if (kind === 'storage' && !content.includes('match /uploads/')) {
    throw new Error(`Storage rules (${file}) are missing match /uploads/ — refusing to deploy.`);
  }

  const before = await getLiveContent(releaseName, H);
  if (before.exists && before.content === content) {
    console.log(`[deploy] ${kind}:${target}: live rules already identical to ${file} (${content.length} bytes) — up to date.`);
    return;
  }
  if (dryRun) {
    console.log(`[dry-run] ${kind}:${target}: would update live rules (${before.exists ? `${before.content.length} → ${content.length}` : `new ${content.length}`} bytes).`);
    return;
  }

  const mk = await apiReq(`projects/${PROJECT}/rulesets`, H, {
    method: 'POST',
    body: JSON.stringify({ source: { files: [{ name: sourceName, content }] } }),
  });
  const mj = await mk.json().catch(() => ({}));
  if (!mk.ok || !mj.name) {
    throw new Error(`${kind}:${target}: ruleset creation failed (HTTP ${mk.status}): ${mj?.error?.message || JSON.stringify(mj).slice(0, 300)}`);
  }

  let released = false;
  let lastErr = '';
  for (let attempt = 1; attempt <= 5; attempt++) {
    const req = before.exists
      ? fetch(API + releaseName, {
          method: 'PATCH', headers: H,
          body: JSON.stringify({ release: { name: releaseName, rulesetName: mj.name }, updateMask: 'rulesetName' }),
        })
      : fetch(API + `projects/${PROJECT}/releases`, {
          method: 'POST', headers: H,
          body: JSON.stringify({ name: releaseName, rulesetName: mj.name }),
        });
    const r = await req;
    if (r.ok) { released = true; break; }
    const j = await r.json().catch(() => ({}));
    lastErr = `HTTP ${r.status}: ${j?.error?.message || JSON.stringify(j).slice(0, 300)}`;
    // A 503 or 409 can arrive after the release already landed server-side: check live content before retrying.
    if (r.status === 503 || r.status === 409) {
      const check = await getLiveContent(releaseName, H).catch(() => null);
      if (check?.exists && check.content === content) {
        console.log(`[deploy] ${kind}:${target}: attempt ${attempt} reported ${r.status}, but live rules match built artifact — landed.`);
        released = true;
        break;
      }
      if (r.status === 409 && !before.exists) { before.exists = true; continue; }
      await new Promise(res => setTimeout(res, 5000 * attempt));
      continue;
    }
    break;
  }

  if (!released) {
    await fetch(API + mj.name, { method: 'DELETE', headers: H }).catch(() => {});
    throw new Error(`${kind}:${target}: release failed — ${lastErr}`);
  }

  // Final byte-for-byte read-back proof
  const after = await getLiveContent(releaseName, H);
  if (!after.exists || after.content !== content) {
    throw new Error(`${kind}:${target}: post-deploy verification FAILED (live ${after.content?.length ?? 0} vs built ${content.length})`);
  }
  if (kind === 'storage' && !after.content.includes('match /uploads/')) {
    throw new Error(`${kind}:${target}: post-deploy verification FAILED — live Storage rules missing match /uploads/`);
  }
  console.log(`[verified] ${kind}:${target}: live rules updated and verified identical (${after.content.length} bytes, ${mj.name.split('/').pop()}).`);
}

// ── Main execution ────────────────────────────────────────────────────────────────────────────────
const targets = [];
if (wantStorage || onlyTarget === 'storage') {
  for (const s of fb.storage || []) {
    targets.push({ kind: 'storage', target: s.bucket, file: s.rules, entry: s });
  }
}
if (wantFirestore || (onlyTarget && onlyTarget !== 'storage')) {
  for (const d of fb.firestore || []) {
    if (onlyTarget && onlyTarget !== d.database) continue;
    targets.push({ kind: 'firestore', target: d.database, file: d.rules, entry: d });
  }
}
if (!targets.length) {
  console.error('No matching targets found in firebase.json.');
  process.exit(2);
}

const token = getRulesToken();
const H = rulesHeaders(token);

// Sweep any stale zzprobe-* releases so the releases page stays clean.
const cleaned = await cleanupStaleProbes(token);
if (cleaned) console.log(`[cleanup] removed ${cleaned} orphaned zzprobe release(s).`);

// Step 1: Build + grant-verify all targets locally first.
for (const t of targets) {
  if (t.kind === 'firestore' && !noBuild) {
    t.content = buildFirestoreMin(t.entry);
  } else {
    t.content = fs.readFileSync(t.file, 'utf8');
  }
}

// Step 2: Probe every Firestore target BEFORE releasing anything (fail fast with exact compiled bytes!).
for (const t of targets) {
  if (t.kind !== 'firestore') continue;
  const res = await probeRulesetSource(t.content, token, { measure: !noMeasure });
  console.log('[probe]', formatProbeLine(t.target, res));
  if (!res.ok) {
    console.error(`ABORT: ${t.target} ruleset is not releasable.`);
    process.exit(1);
  }
}

// Step 3: Deploy + byte-for-byte verify each target independently.
for (const t of targets) {
  await releaseOne(t, H);
}
console.log(dryRun ? 'Dry run complete: all rulesets built, verified, and releasable.' : 'All targeted Firebase rules deployed and verified live.');
