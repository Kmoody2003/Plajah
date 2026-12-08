// Direct Firestore Admin v1 REST composite-index deployer for multi-database firebase.json.
//
//   node scripts/deployIndexes.mjs              deploy missing indexes for every Firestore DB in firebase.json
//   node scripts/deployIndexes.mjs --dry-run    validate JSONs + diff against live without creating anything
//   node scripts/deployIndexes.mjs --only <db>  deploy only one database (e.g. plajah-prod or plajah-ops)
//
// Why this replaces `firebase-tools@13.35.1 deploy --only firestore:indexes`:
//   With multi-database `firebase.json` (`"firestore": [{ database: "plajah-prod", ... }, { database: "plajah-ops", ... }]`),
//   firebase-tools@13.35.1 crashes immediately on `--only firestore:indexes` ("Error: An unexpected error has occurred.")
//   after running predeploy scripts. Direct Firestore Admin v1 REST sync uses the exact same `RULES_ACCESS_TOKEN`
//   (`gcloud auth print-access-token`) as scripts/deployRules.mjs, is idempotent (HTTP 409 = already exists),
//   retries transient 429/503s, and never deletes live indexes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT, getRulesToken, rulesHeaders } from './probeRuleset.mjs';

export const FIRESTORE_ADMIN_API = 'https://firestore.googleapis.com/v1/';

/**
 * Extract collectionGroup from a Firestore Admin index resource name:
 * `projects/<proj>/databases/<db>/collectionGroups/<cg>/indexes/<id>`
 */
export function extractCollectionGroup(resourceName = '') {
  const m = /\/collectionGroups\/([^/]+)\/indexes\//.exec(String(resourceName));
  return m ? decodeURIComponent(m[1]) : '';
}

/**
 * Firestore automatically appends a trailing `__name__` field to live composite indexes
 * returned by the Admin API. Strip trailing `__name__` when comparing desired vs live so
 * identical indexes match 1-to-1.
 */
export function normalizeIndexFields(fields = []) {
  const clean = (Array.isArray(fields) ? fields : []).map((f) => {
    const out = { fieldPath: String(f.fieldPath || '') };
    if (f.order) out.order = String(f.order);
    if (f.arrayConfig) out.arrayConfig = String(f.arrayConfig);
    if (f.vectorConfig) out.vectorConfig = f.vectorConfig;
    return out;
  });
  while (clean.length > 0 && clean[clean.length - 1].fieldPath === '__name__') {
    clean.pop();
  }
  return clean;
}

/**
 * Canonical signature for comparing a desired JSON index against a live REST index.
 */
export function indexSignature(collectionGroup, queryScope, fields) {
  const cg = String(collectionGroup || '').trim();
  const qs = String(queryScope || 'COLLECTION').trim().toUpperCase();
  const norm = normalizeIndexFields(fields);
  const fStr = norm
    .map((f) => {
      if (f.arrayConfig) return `${f.fieldPath}:ARRAY_${f.arrayConfig}`;
      if (f.vectorConfig) return `${f.fieldPath}:VEC_${JSON.stringify(f.vectorConfig)}`;
      return `${f.fieldPath}:${f.order || 'ASCENDING'}`;
    })
    .join(',');
  return `${cg}|${qs}|${fStr}`;
}

/**
 * Parse and validate a Firestore indexes JSON file (`firestore.indexes.json` / `firestore.ops.indexes.json`).
 */
export function parseIndexesJson(rawText, fileLabel = 'indexes.json') {
  const parsed = JSON.parse(rawText);
  if (!parsed || !Array.isArray(parsed.indexes)) {
    throw new Error(`${fileLabel}: expected top-level "indexes" array`);
  }
  const indexes = parsed.indexes.map((idx, i) => {
    if (!idx || typeof idx.collectionGroup !== 'string' || !idx.collectionGroup.trim()) {
      throw new Error(`${fileLabel}: indexes[${i}] missing valid collectionGroup`);
    }
    if (!Array.isArray(idx.fields) || idx.fields.length === 0) {
      throw new Error(`${fileLabel}: indexes[${i}] (${idx.collectionGroup}) missing non-empty fields array`);
    }
    return {
      collectionGroup: idx.collectionGroup.trim(),
      queryScope: String(idx.queryScope || 'COLLECTION').trim().toUpperCase(),
      fields: idx.fields.map((f) => {
        const out = { fieldPath: String(f.fieldPath) };
        if (f.order) out.order = String(f.order);
        if (f.arrayConfig) out.arrayConfig = String(f.arrayConfig);
        if (f.vectorConfig) out.vectorConfig = f.vectorConfig;
        return out;
      }),
    };
  });
  return { indexes, fieldOverrides: Array.isArray(parsed.fieldOverrides) ? parsed.fieldOverrides : [] };
}

/**
 * Compute which desired indexes are missing from the live database.
 * Deduplicates desired entries and treats CREATING or READY live indexes as present.
 */
export function diffIndexes(desiredIndexes, liveIndexes) {
  const liveSigs = new Set();
  for (const live of liveIndexes || []) {
    const cg = live.collectionGroup || extractCollectionGroup(live.name);
    if (!cg) continue;
    liveSigs.add(indexSignature(cg, live.queryScope, live.fields));
  }

  const seenDesired = new Set();
  const toCreate = [];
  const alreadyPresent = [];
  for (const idx of desiredIndexes || []) {
    const sig = indexSignature(idx.collectionGroup, idx.queryScope, idx.fields);
    if (seenDesired.has(sig)) continue;
    seenDesired.add(sig);
    if (liveSigs.has(sig)) alreadyPresent.push(idx);
    else toCreate.push(idx);
  }
  return { toCreate, alreadyPresent };
}

async function fetchRetry(url, init, maxAttempts = 6) {
  let res;
  for (let attempt = 1; ; attempt++) {
    res = await fetch(url, init);
    if ((res.status !== 503 && res.status !== 429) || attempt === maxAttempts) return res;
    const waitMs = 3000 * attempt;
    console.log(`[indexes-api] HTTP ${res.status} on ${init.method || 'GET'} ${url}; retry ${attempt}/${maxAttempts - 1} in ${waitMs}ms`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

export function buildListIndexesUrl(database, pageToken = '') {
  // Firestore Admin v1 collectionGroups/-/indexes rejects non-zero pageSize ("Invalid page size. Only 0 is supported.").
  const qs = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '';
  return `${FIRESTORE_ADMIN_API}projects/${PROJECT}/databases/${encodeURIComponent(database)}/collectionGroups/-/indexes${qs}`;
}

async function listLiveIndexes(database, headers) {
  const all = [];
  let pageToken = '';
  while (true) {
    const url = buildListIndexesUrl(database, pageToken);
    const res = await fetchRetry(url, { method: 'GET', headers });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`GET live indexes for ${database} failed (HTTP ${res.status}): ${body?.error?.message || JSON.stringify(body).slice(0, 300)}`);
    }
    if (Array.isArray(body.indexes)) all.push(...body.indexes);
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  return all;
}

async function createIndex(database, idx, headers) {
  const cg = encodeURIComponent(idx.collectionGroup);
  const url = `${FIRESTORE_ADMIN_API}projects/${PROJECT}/databases/${encodeURIComponent(database)}/collectionGroups/${cg}/indexes`;
  const res = await fetchRetry(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ queryScope: idx.queryScope || 'COLLECTION', fields: idx.fields }),
  });
  if (res.status === 409) {
    return { status: 'already_exists' };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `POST index on ${database}/${idx.collectionGroup} failed (HTTP ${res.status}): ${body?.error?.message || JSON.stringify(body).slice(0, 300)}`
    );
  }
  return { status: 'created', operation: body?.name || '' };
}

export async function runDeployIndexes(argv = process.argv.slice(2)) {
  const dryRun = argv.includes('--dry-run');
  const onlyIdx = argv.indexOf('--only');
  const onlyTarget = onlyIdx >= 0 ? argv[onlyIdx + 1] : null;

  const fb = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
  const entries = (Array.isArray(fb.firestore) ? fb.firestore : fb.firestore ? [fb.firestore] : [])
    .filter((e) => e && e.indexes)
    .filter((e) => !onlyTarget || e.database === onlyTarget);

  if (entries.length === 0) {
    console.log('[indexes] No matching Firestore index entries in firebase.json.');
    return;
  }

  // Validate every local file first before making any API call.
  const plans = entries.map((entry) => {
    const db = entry.database || '(default)';
    const raw = fs.readFileSync(entry.indexes, 'utf8');
    const parsed = parseIndexesJson(raw, entry.indexes);
    return { database: db, file: entry.indexes, ...parsed };
  });

  const token = getRulesToken();
  const headers = rulesHeaders(token);

  for (const plan of plans) {
    const live = await listLiveIndexes(plan.database, headers);
    const { toCreate, alreadyPresent } = diffIndexes(plan.indexes, live);
    console.log(
      `[indexes] ${plan.database} (${plan.file}): ${plan.indexes.length} desired, ${alreadyPresent.length} already live, ${toCreate.length} to create.`
    );
    if (dryRun || toCreate.length === 0) continue;

    let created = 0;
    let existed = 0;
    for (const idx of toCreate) {
      const r = await createIndex(plan.database, idx, headers);
      if (r.status === 'already_exists') existed++;
      else created++;
    }
    console.log(`[indexes] ${plan.database}: created ${created} new index(es)${existed ? `, ${existed} already existed (409)` : ''}.`);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runDeployIndexes().catch((err) => {
    console.error('[indexes] FAILED:', err?.message || err);
    process.exit(1);
  });
}
