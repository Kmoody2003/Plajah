// Can this Firestore ruleset be RELEASED, and how many compiled bytes does it use?
// Probes without touching any live database.
//
//   node scripts/probeRuleset.mjs <rules-file> [--measure]
//   node scripts/probeRuleset.mjs --all [--measure]
//
// Firebase enforces TWO hidden limits at release time (beyond the 256 KiB source limit):
//   1. Compiled executable size < 256,000 bytes (when over, `firebase deploy` reports a misleading 409).
//   2. Per-scope function complexity (~500 functions in the same lexical scope).
//
// With --measure (enabled by default when invoked with --all), this script also probes with a
// calibrated pad so Firebase reports the EXACT compiled byte count and remaining headroom even when
// the ruleset is under 256,000 bytes. Also sweeps any orphaned zzprobe-* releases left by prior runs.
//
// Auth: RULES_ACCESS_TOKEN (CI: `gcloud auth print-access-token`), else firebase-tools login, else gcloud CLI.
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync, execSync } from 'node:child_process';

export const PROJECT = 'gen-lang-client-0665118474';
export const API = 'https://firebaserules.googleapis.com/v1/';
export const COMPILED_LIMIT = 256_000;
export const WARN_RATIO = 0.88; // 88% (225,280 bytes): warn to keep headroom healthy

// Calibrated 4-digit pad rule: each `zz_pad_1000..` rule adds exactly 169 compiled bytes on Firebase.
const PAD_BYTES_PER_RULE = 169;
const PAD_RULE = (i) => `match /zz_pad_${i}/{id} { allow read: if request.auth != null && request.auth.uid == id; }`;

export function getRulesToken() {
  if (process.env.RULES_ACCESS_TOKEN) return process.env.RULES_ACCESS_TOKEN.trim();
  const fbPath = os.homedir() + '/.config/configstore/firebase-tools.json';
  if (fs.existsSync(fbPath)) {
    try {
      const tok = JSON.parse(fs.readFileSync(fbPath, 'utf8')).tokens;
      if (tok?.access_token && tok.expires_at > Date.now() + 60_000) return tok.access_token;
    } catch { /* fall through */ }
  }
  try {
    const opts = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    const t = (process.platform === 'win32'
      ? execSync('gcloud auth print-access-token', opts)
      : execFileSync('gcloud', ['auth', 'print-access-token'], opts)).trim();
    if (t) return t;
  } catch { /* fall through */ }
  throw new Error('No Firebase/GCP auth token found. Set RULES_ACCESS_TOKEN, run `gcloud auth login`, or run `npx firebase-tools projects:list`.');
}

export function rulesHeaders(token) {
  return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT };
}

async function fetchRetry(url, init, maxAttempts = 6) {
  let r;
  for (let attempt = 1; ; attempt++) {
    r = await fetch(url, init);
    if (r.status !== 503 || attempt === maxAttempts) return r;
    await new Promise(res => setTimeout(res, 4000 * attempt));
  }
}

export async function cleanupStaleProbes(token) {
  const H = rulesHeaders(token);
  const r = await fetchRetry(`${API}projects/${PROJECT}/releases?pageSize=100`, { headers: H }, 3);
  if (!r.ok) return 0;
  const { releases = [] } = await r.json();
  let removed = 0;
  for (const rel of releases) {
    if (!/\/cloud\.firestore\/zzprobe-\d+$/.test(rel.name)) continue;
    const del = await fetch(`${API}${rel.name}`, { method: 'DELETE', headers: H }).catch(() => null);
    if (del?.ok) removed++;
    if (rel.rulesetName) await fetch(`${API}${rel.rulesetName}`, { method: 'DELETE', headers: H }).catch(() => null);
  }
  return removed;
}

function injectPad(src, count) {
  const idx = src.lastIndexOf('}');
  const idx2 = src.lastIndexOf('}', idx - 1);
  if (idx < 0 || idx2 < 0) return null;
  const extra = Array.from({ length: count }, (_, i) => PAD_RULE(i + 1000)).join('\n');
  return src.slice(0, idx2) + '\n' + extra + '\n' + src.slice(idx2);
}

/**
 * Probe one ruleset file.
 * Returns { ok, srcBytes, compiledBytes, headroom, pct, compileMs, error }.
 */
export async function probeRulesetSource(src, token, { measure = false } = {}) {
  const H = rulesHeaders(token);
  const t0 = Date.now();
  const mk = await fetchRetry(`${API}projects/${PROJECT}/rulesets`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: src }] } }),
  });
  const mj = await mk.json().catch(() => ({}));
  if (!mk.ok) {
    return {
      ok: false, srcBytes: Buffer.byteLength(src), compiledBytes: null, headroom: null, pct: null,
      compileMs: Date.now() - t0, error: `compile HTTP ${mk.status}: ${mj?.error?.message || JSON.stringify(mj).slice(0, 300)}`,
    };
  }
  const relName = `projects/${PROJECT}/releases/cloud.firestore/zzprobe-${Date.now() % 1_000_000}`;
  let r;
  for (let attempt = 1; ; attempt++) {
    r = await fetch(`${API}projects/${PROJECT}/releases`, {
      method: 'POST', headers: H, body: JSON.stringify({ name: relName, rulesetName: mj.name }),
    });
    if (r.status === 409 && attempt > 1) { r = { ok: true, status: 200 }; break; }
    if (r.status !== 503 || attempt === 6) break;
    await new Promise(res => setTimeout(res, 4000 * attempt));
  }
  const errMsg = r.ok ? '' : ((await r.json().catch(() => ({})))?.error?.message || `HTTP ${r.status}`);
  if (r.ok) await fetch(`${API}${relName}`, { method: 'DELETE', headers: H }).catch(() => {});
  await fetch(`${API}${mj.name}`, { method: 'DELETE', headers: H }).catch(() => {});
  const compileMs = Date.now() - t0;

  let compiledBytes = null;
  const directMatch = errMsg.match(/actual:\s*(\d+)/);
  if (directMatch) compiledBytes = Number(directMatch[1]);

  // If releasable and --measure requested, probe once with calibrated pad to get exact compiled bytes.
  if (r.ok && measure) {
    const padCount = 1520; // 1520 * 169 = 256,880 > 256,000, so even an empty ruleset reports its exact size
    const padded = injectPad(src, padCount);
    if (padded) {
      const mkp = await fetchRetry(`${API}projects/${PROJECT}/rulesets`, {
        method: 'POST', headers: H,
        body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: padded }] } }),
      }, 3);
      const mjp = await mkp.json().catch(() => ({}));
      if (mkp.ok && mjp.name) {
        const pRel = `projects/${PROJECT}/releases/cloud.firestore/zzprobe-${(Date.now() + 7) % 1_000_000}`;
        const rp = await fetchRetry(`${API}projects/${PROJECT}/releases`, {
          method: 'POST', headers: H, body: JSON.stringify({ name: pRel, rulesetName: mjp.name }),
        }, 3);
        const pMsg = rp.ok ? '' : ((await rp.json().catch(() => ({})))?.error?.message || '');
        const pm = pMsg.match(/actual:\s*(\d+)/);
        if (pm) compiledBytes = Math.max(0, Number(pm[1]) - padCount * PAD_BYTES_PER_RULE);
        if (rp.ok) await fetch(`${API}${pRel}`, { method: 'DELETE', headers: H }).catch(() => {});
        await fetch(`${API}${mjp.name}`, { method: 'DELETE', headers: H }).catch(() => {});
      }
    }
  }

  const headroom = compiledBytes === null ? null : COMPILED_LIMIT - compiledBytes;
  const pct = compiledBytes === null ? null : (compiledBytes / COMPILED_LIMIT) * 100;
  return { ok: r.ok, srcBytes: Buffer.byteLength(src), compiledBytes, headroom, pct, compileMs, error: errMsg };
}

export function formatProbeLine(label, res) {
  const src = `${res.srcBytes.toLocaleString()} src bytes`;
  if (!res.ok) {
    return `${label}: NOT RELEASABLE (${src}) — ${res.error}`;
  }
  if (res.compiledBytes !== null) {
    const warn = res.compiledBytes / COMPILED_LIMIT >= WARN_RATIO ? ' [WARN: >=88% full — route new collections to plajah-ops or a new DB]' : '';
    return `${label}: RELEASABLE — ${res.compiledBytes.toLocaleString()} / ${COMPILED_LIMIT.toLocaleString()} compiled bytes (${res.pct.toFixed(1)}%, ${res.headroom.toLocaleString()} free; ${src}; ${res.compileMs}ms)${warn}`;
  }
  return `${label}: RELEASABLE (${src}; ${res.compileMs}ms)`;
}

if (process.argv[1] && (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('probeRuleset.mjs'))) {
  const args = process.argv.slice(2);
  const all = args.includes('--all');
  const measure = args.includes('--measure') || all;
  const clean = args.includes('--cleanup') || all;
  const files = args.filter(a => !a.startsWith('--'));
  if (!all && !files.length) {
    console.error('usage: node scripts/probeRuleset.mjs <rules-file> [--measure]  OR  node scripts/probeRuleset.mjs --all');
    process.exit(2);
  }
  let token;
  try { token = getRulesToken(); }
  catch (e) { console.error(e.message); process.exit(2); }

  if (clean) {
    const n = await cleanupStaleProbes(token);
    if (n) console.log(`cleaned up ${n} orphaned zzprobe release(s).`);
  }

  const targets = all
    ? JSON.parse(fs.readFileSync('firebase.json', 'utf8')).firestore.map(d => ({ label: `${d.database} (${d.rules})`, file: d.rules }))
    : files.map(f => ({ label: f, file: f }));

  let failed = false;
  for (const t of targets) {
    const src = fs.readFileSync(t.file, 'utf8');
    const res = await probeRulesetSource(src, token, { measure });
    console.log(formatProbeLine(t.label, res));
    if (!res.ok) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
