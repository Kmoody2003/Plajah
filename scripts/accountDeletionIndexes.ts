// Indexes that let the account deletion job find rows under other people's records.
//   npx tsx scripts/accountDeletionIndexes.ts            lists them, changes nothing
//   npx tsx scripts/accountDeletionIndexes.ts --check    says which are ready in the live databases, changes nothing
//   npx tsx scripts/accountDeletionIndexes.ts --apply    creates the missing ones. Needs approval. Never removes any.
// The main database is Enterprise edition: no automatic field indexes, so each is made as an index of its own.
// The operations database is Standard: a field's settings are replaced as a whole, so its current ones are sent back with ours.
import { GROUPS } from '../services/accountDeletion/records';
import { OPS_DATABASE_ID, PROD_DATABASE_ID } from '../services/opsCollections';
// @ts-ignore plain JS module
import { PROJECT, getRulesToken, rulesHeaders } from './probeRuleset.mjs';

type Want = { db: string; group: string; field: string; top?: boolean };
const wanted = new Map<string, Want>();
for (const g of [...GROUPS.map(x => ({ db: x.db === 'PROD' ? PROD_DATABASE_ID : OPS_DATABASE_ID, group: x.group, field: x.field })), { db: PROD_DATABASE_ID, group: 'contentLicenses', field: 'contentId' }]) {
  wanted.set(`${g.db}/${g.group}/${g.field}`, g);
}

// Very large, and searched at the top level: without these every page of 40 reads the whole collection.
for (const field of ['userId', 'userEmail']) wanted.set(`${PROD_DATABASE_ID}/errorReports/${field} (top level)`, { db: PROD_DATABASE_ID, group: 'errorReports', field, top: true });

async function main() {
  const apply = process.argv.includes('--apply');
  if (!apply && !process.argv.includes('--check')) { for (const k of wanted.keys()) console.log(k); return; }
  const headers = rulesHeaders(getRulesToken());
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    for (let i = 1; ; i++) {
      const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (r.ok) return r.json();
      if (r.status === 409 && method === 'POST') return {};
      if (i < 5 && [409, 429, 503].includes(r.status)) { await new Promise(f => setTimeout(f, 3000 * i)); continue; }
      throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 400)}`);
    }
  };
  const ours = (ix: any, field: string, scope: string) => {
    const f = (ix.fields || []).filter((x: any) => x.fieldPath !== '__name__');
    return ix.queryScope === scope && f.length === 1 && f[0].fieldPath === field && f[0].order === 'ASCENDING';
  };
  let bad = 0;
  const one = async ({ db, group, field, top }: Want) => {
    const scope = top ? 'COLLECTION' : 'COLLECTION_GROUP';
    const base = `${db}/collectionGroups/${encodeURIComponent(group)}`;
    const main = db === PROD_DATABASE_ID;
    const list: any[] = main ? (await call('GET', `${base}/indexes`)).indexes || [] : (await call('GET', `${base}/fields/${field}`)).indexConfig?.indexes || [];
    // Google lists every group's indexes here, whichever group is asked for.
    const found = list.find(ix => (!main || String(ix.name).includes(`/collectionGroups/${group}/`)) && ours(ix, field, scope));
    if (found || !apply) return found?.state || 'MISSING';
    if (main) await call('POST', `${base}/indexes`, { queryScope: scope, fields: [{ fieldPath: field, order: 'ASCENDING' }] });
    else {
      if (!list.length) throw new Error('no current settings to keep; stopped');
      const keep = list.map(ix => ({ queryScope: ix.queryScope, fields: ix.fields }));
      await call('PATCH', `${base}/fields/${field}?updateMask=indexConfig`, { indexConfig: { indexes: [...keep, { queryScope: 'COLLECTION_GROUP', fields: [{ fieldPath: field, order: 'ASCENDING' }] }] } });
    }
    return 'REQUESTED';
  };
  // One at a time within a database: Google refuses overlapping index changes.
  await Promise.all([PROD_DATABASE_ID, OPS_DATABASE_ID].map(async db => {
    for (const [k, g] of wanted) if (g.db === db) {
      try { const s = await one(g); if (s === 'MISSING') bad++; console.log(s.padEnd(10), k); }
      catch (e: any) { bad++; console.log('FAILED    ', k, e.message); }
    }
  }));
  if (bad) process.exitCode = 1;
}
main().catch(e => { console.error(e.message); process.exit(1); });
