// Run: npx tsx --test tests/accountDeletionRecords.test.ts
// Every collection in the rules files and the server code must have a deletion rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RECORDS, GROUPS, ruleFor, unsettled } from '../services/accountDeletion/records';
import { OPS_COLLECTIONS, OPS_MIRRORED_COLLECTIONS } from '../services/opsCollections';

const ADD = 'Add it to services/accountDeletion/records.ts and say what deleting an account does to it';

test('no collection is listed twice, and every rule that acts can find its rows', () => {
  const seen = new Set<string>();
  for (const r of RECORDS) {
    assert.ok(!seen.has(r.name), `${r.name} is listed twice`);
    seen.add(r.name);
    assert.ok(r.why.length > 5, `${r.name} needs a reason`);
    if (['DELETE', 'LEAVE', 'STRIP'].includes(r.action)) assert.ok(r.find.length || r.scan, `${r.name} has no way to find its rows`);
    if (r.action === 'LEAVE') assert.ok(r.find.some(f => f.endsWith('[]')), `${r.name}: LEAVE takes people off lists`);
    for (const c of r.children) assert.ok(ruleFor(c.name), `${r.name} takes ${c.name} with it, which has no rule`);
  }
  for (const g of GROUPS) for (const u of g.under) assert.ok(ruleFor(u), `${g.group} sits under ${u}, which has no rule`);
});

test('every collection in the Firestore rules has a deletion rule', () => {
  for (const f of ['firestore.rules', 'firestore.ops.rules']) {
    const missing = new Set<string>();
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/^ {4}match \/([A-Za-z_][A-Za-z0-9_]*)\//gm)) if (!ruleFor(m[1])) missing.add(m[1]);
    assert.deepEqual([...missing], [], `${f}: ${ADD}`);
  }
  assert.deepEqual([...OPS_COLLECTIONS, ...OPS_MIRRORED_COLLECTIONS].filter(c => !ruleFor(c)), [], ADD);
});

test('every collection the server names has a deletion rule', () => {
  const files = ['server.ts', ...fs.readdirSync('routes').filter(f => f.endsWith('.ts')).map(f => `routes/${f}`)];
  const missing = new Set<string>();
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    const add = (n: string) => { if (!ruleFor(n)) missing.add(`${n} (${f})`); };
    for (const m of t.matchAll(/\b(?:fs(?:Get|Set|Patch|Delete|Create|Query|List|Count|GetStrict|QueryStrict|GetVersioned|QueryRange|CreateOnce|QueryDocs|BumpCounter)|firestore(?:Read|Write|Create|CreateOnce|GetDeep)|queryFirebase)\(\s*[`'"]([a-zA-Z][A-Za-z0-9_]+)(?=[`'"/])/g)) add(m[1]);
  }
  assert.deepEqual([...missing], [], ADD);
});

test('collections named in constants, templates and store helpers are covered too', () => {
  // Folders in file storage, URL parts and paths under a record, which look the same in code.
  const NOT = new Set('aac256 assets audio books chat clinics collab converted data desk documents drive figures fill floor genCloud groups hideNSeek image insert invoices level live media meetings messages mine open opening oraRest personal podcasts productionRadio projects roof route safety_quarantine samples socialImages socialVideos space stair themes transfers type uploads walkie wall word gameId ownerId'.split(' '));
  const files = ['server.ts'], walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) { if (p !== 'services/accountDeletion') walk(p); } else if (e.name.endsWith('.ts')) files.push(p); } };
  walk('routes'); walk('services');
  const missing = new Set<string>();
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8'), add = (n: string) => { if (!ruleFor(n) && !NOT.has(n)) missing.add(`${n} (${f})`); };
    for (const m of t.matchAll(/[(\s=]`([a-z][A-Za-z0-9_]{3,40})\/\$\{/g)) add(m[1]);
    if (f !== 'server.ts' && !/firebaseAdminRest|firestoreRead|firestoreWrite|fsQueryDocs|\bfsGet\b|store\.(get|query|createOnce|set|patch)\(/.test(t)) continue;
    for (const m of t.matchAll(/(?:makeStore(?:<\w+>)?|store\.(?:get|query|set|patch|createOnce|del)|\bfs\.\w+|\bfs[A-Z]\w*)\(\s*[`'"]([a-z][A-Za-z0-9_]{3,40})(?=[`'"/])/g)) add(m[1]);
    // Whatever the helper is called, a constant named like this holds a collection.
    for (const m of t.matchAll(/\b(?:[A-Z_]*COLL(?:ECTION)?S?|LOCKS|JOBS|MIGRATION|LEDGERS?)\s*=\s*'([a-z][A-Za-z0-9_]{3,40})(?=['/])/g)) add(m[1]);
    for (const m of t.matchAll(/\b([A-Z][A-Z_]+)\s*=\s*'([a-z][A-Za-z0-9_]{3,40})'/g)) if (t.includes('`${' + m[1] + '}/') || new RegExp(`(?:\\bfs[A-Z]\\w*|store\\.\\w+)\\(\\s*${m[1]}\\b`).test(t)) add(m[2]);
  }
  assert.deepEqual([...missing], [], ADD);
});

test('what must survive is never set to be deleted', () => {
  for (const c of ['museionProjects', 'museionWork', 'museionCredits', 'museionPapers', 'licenseLedger', 'purchases', 'donations', 'csam_cases', 'user_sanctions', 'fast_channel_numbers', 'copyClaims'])
    assert.equal(ruleFor(c)?.action, 'KEEP', c);
  for (const c of ['chmsPeople', 'studentGrades', 'organizations']) assert.equal(ruleFor(c)?.action, 'ORG', c);
  assert.deepEqual(unsettled(), [], 'an unsettled kind of record keeps deletion switched off');
});
