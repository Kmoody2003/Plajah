import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { PlanKit } from '../services/museion/planLink';
import { createMuseionRouter, type MuseionDeps, type MuseionStore } from '../routes/museion';
import { digestOf, firstBreak } from '../services/museion/ledger';
import { REPLY_WINDOW_MS } from '../services/museion/review';
import { checkReference, findDoi, splitReferences, titleCoverage } from '../services/museion/refCheck';

export function memoryStore() {
  const db = new Map<string, { data: any; v: number }>();
  const store: MuseionStore = {
    get: async p => { const d = db.get(p); return d ? { data: structuredClone(d.data), updateTime: String(d.v) } : null; },
    commit: async ws => {
      if (ws.some(w => (w.mustNotExist && db.has(w.path)) || (w.updateTime && String(db.get(w.path)?.v) !== w.updateTime))) return { ok: false, conflict: true };
      for (const w of ws) db.set(w.path, { data: structuredClone(w.mask ? { ...db.get(w.path)?.data, ...w.data } : w.data), v: (db.get(w.path)?.v ?? 0) + 1 });
      return { ok: true, conflict: false };
    },
    find: async (c, f, v) => [...db].filter(([p, d]) => p.startsWith(`${c}/`) && d.data[f] === v).map(([p, d]) => ({ id: p.split('/')[1], data: d.data })),
    latest: async (c, f, n) => [...db].filter(([p]) => p.startsWith(`${c}/`)).map(([p, d]) => ({ id: p.split('/')[1], data: d.data })).sort((a, b) => b.data[f] - a.data[f]).slice(0, n),
  };
  return { db, store };
}
export type Call = (who: string | null, method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any }>;
/** Plan's own rules over an in-memory store. */
export function memoryPlan(rows = new Map<string, any>()): PlanKit & { rows: Map<string, any> } {
  return { rows, orgs: { org: async () => null, membership: async () => null, orgsOf: async () => [] }, store: {
    get: async p => structuredClone(rows.get(p) ?? null), set: async (p, d) => { rows.set(p, structuredClone(d)); return true; }, remove: async p => rows.delete(p),
    query: async (c, f, v, op) => [...rows].filter(([p, d]) => p.startsWith(`${c}/`) && (op === 'ARRAY_CONTAINS' ? (d[f] ?? []).includes(v) : d[f] === v)).map(([, d]) => structuredClone(d)),
  } };
}
export async function withApi(run: (call: Call, ctx: { db: Map<string, any>; clock: { t: number } }) => Promise<void>, over: Partial<MuseionStore> = {}, deps: Partial<MuseionDeps> = {}) {
  const { db, store } = memoryStore(), clock = { t: 1_800_000_000_000 };
  const app = express();
  app.use(createMuseionRouter({
    store: { ...store, ...over }, now: () => clock.t, isChild: async u => u.startsWith('kid'), plan: memoryPlan(),
    verify: async t => (t ? { uid: t, isAnonymous: t.startsWith('anon') } : null),
    nameOf: async u => (u === 'noname' ? null : `Dr ${u}`),
    admin: [(req, res, next) => (req.headers.authorization === 'Bearer boss' ? next() : void res.status(403).json({ error: 'no' }))],
    ...deps,
  }));
  const s = app.listen(0);
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/museion`;
  const call: Call = async (who, method, path, body, headers) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers, ...(who ? { Authorization: `Bearer ${who}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  try { await run(call, { db, clock }); } finally { s.close(); }
}
const L = (n: number) => 'x'.repeat(n);
const paper = { title: 'Soil carbon after cover crops', abstract: L(120), kind: 'PAPER', discipline: 'earth', aiUse: 'None', conflicts: 'None', dataUrl: 'https://example.org/data.csv' };
const review = (o = {}) => ({ version: 1, marks: { methods: 'YES', data: 'YES', statistics: 'PARTLY', claims: 'YES', references: 'NOT_CHECKED' }, verdict: 'MINOR', strengths: L(50), problems: L(50), conflicts: 'None', aiUse: 'None', signed: true, ...o });
const repl = { outcome: 'CONFIRMED', method: L(80), result: L(50), conflicts: 'None' };
const submit = async (call: Call) => (await call('ada', 'POST', '/papers', paper)).body.paper.id as string;

test('submit, review twice, replicate: standing follows what happened and the history verifies', async () => {
  await withApi(async call => {
    const id = await submit(call);
    assert.equal((await call(null, 'GET', `/papers/${id}`)).body.paper.standing.stage, 'AWAITING');
    await call('ben', 'POST', `/papers/${id}/reviews`, review());
    await call('cy', 'POST', `/papers/${id}/reviews`, review({ verdict: 'SOUND' }));
    const r = await call('dee', 'POST', `/papers/${id}/replications`, repl);
    assert.equal(r.status, 200);
    const p = (await call(null, 'GET', `/papers/${id}`)).body.paper;
    assert.equal(p.standing.stage, 'REVIEWED'); assert.equal(p.standing.replications.CONFIRMED, 1);
    assert.deepEqual(p.ledger.map((e: any) => e.kind), ['SUBMITTED', 'REVIEW', 'REVIEW', 'REPLICATION']);
    assert.equal(await firstBreak(p.ledger), -1);
    assert.equal(p.ledger[0].digest, await digestOf(p.versions[0]));
    p.ledger[1].at++; assert.equal(await firstBreak(p.ledger), 1);
  });
});
test('nobody reviews or replicates their own paper, twice, or signed out', async () => {
  await withApi(async call => {
    const id = await submit(call), url = `/papers/${id}/reviews`;
    assert.equal((await call('ada', 'POST', url, review())).status, 403);
    assert.equal((await call('ada', 'POST', `/papers/${id}/replications`, repl)).status, 403);
    assert.equal((await call(null, 'POST', url, review())).status, 401);
    assert.equal((await call('anon1', 'POST', url, review())).status, 403);
    assert.equal((await call('noname', 'POST', url, review())).status, 403);
    assert.equal((await call('ben', 'POST', url, review())).status, 200);
    assert.equal((await call('ben', 'POST', url, review())).status, 409);
    assert.equal((await call('cy', 'POST', url, review({ marks: { methods: 'YES' } }))).status, 400);
    assert.equal((await call('cy', 'POST', url, review({ verdict: 'constructor' }))).status, 400);
  });
});
test('unsigned reviewers are never named: not in the paper, history, author view or their own record', async () => {
  await withApi(async (call, { db }) => {
    const id = await submit(call);
    await call('ben', 'POST', `/papers/${id}/reviews`, review({ signed: false }));
    for (const who of [null, 'ada', 'cy']) assert.doesNotMatch(JSON.stringify((await call(who, 'GET', `/papers/${id}`)).body), /ben/);
    const rec = (await call('ada', 'GET', '/people/ben')).body.person;
    assert.equal(rec.unsignedReviews, 1); assert.deepEqual(rec.signedReviews, []);
    assert.equal(db.get(`museionPapers/${id}`).data.reviews[0].uid, 'ben'); // kept privately, so abuse can be handled
    // A later signed review of the next version must not unmask the first.
    await call('ada', 'POST', `/papers/${id}/versions`, { ...paper, changes: 'Fixed the table.' });
    await call('ben', 'POST', `/papers/${id}/reviews`, review({ version: 2 }));
    assert.doesNotMatch(JSON.stringify((await call('ada', 'GET', `/papers/${id}`)).body), /ben/);
  });
});
test('a question reaches the author first; readers see it after an answer or seven days', async () => {
  await withApi(async (call, { clock }) => {
    const id = await submit(call), ask = { kind: 'DATA', text: L(90), signed: false };
    await call('ben', 'POST', `/papers/${id}/concerns`, ask);
    const pub = async () => (await call('cy', 'GET', `/papers/${id}`)).body.paper;
    let p = await pub();
    assert.equal(p.concerns.length, 0); assert.equal(p.standing.openQuestions, 0); assert.equal(p.ledger.length, 1);
    p = (await call('ada', 'GET', `/papers/${id}`)).body.paper;
    assert.equal(p.concerns[0].name, 'A reader'); assert.equal(p.concerns[0].isPublic, false);
    await call('ada', 'POST', `/papers/${id}/reply`, { on: 'concerns', itemId: p.concerns[0].id, text: 'Raw files are linked now.' });
    p = await pub();
    assert.equal(p.concerns.length, 1); assert.deepEqual(p.ledger.map((e: any) => e.kind), ['SUBMITTED', 'QUESTION', 'AUTHOR_REPLY']);
    await call('ben', 'POST', `/papers/${id}/concerns`, ask);
    clock.t += REPLY_WINDOW_MS - 1; assert.equal((await pub()).concerns.length, 1);
    clock.t += 1; assert.equal((await pub()).concerns.length, 2);
    assert.equal(await firstBreak((await pub()).ledger), -1);
  });
});
test('a question settled in private leaves no public trace', async () => {
  await withApi(async call => {
    const id = await submit(call);
    const c = (await call('ben', 'POST', `/papers/${id}/concerns`, { kind: 'DATA', text: L(90) })).body.paper.concerns[0];
    assert.equal((await call('cy', 'POST', `/papers/${id}/concerns/${c.id}/resolve`)).status, 404);
    const p = (await call('ben', 'POST', `/papers/${id}/concerns/${c.id}/resolve`)).body.paper;
    assert.equal(p.concerns.length, 0); assert.equal(p.ledger.length, 1);
  });
});
test('new versions keep the old one, reset reviews, and refuse a review of a stale version', async () => {
  await withApi(async call => {
    const id = await submit(call);
    await call('ben', 'POST', `/papers/${id}/reviews`, review({ verdict: 'MAJOR' }));
    assert.equal((await call('ben', 'POST', `/papers/${id}/versions`, { ...paper, changes: 'Mine now, thanks.' })).status, 403);
    const p = (await call('ada', 'POST', `/papers/${id}/versions`, { ...paper, title: 'Soil carbon, corrected', changes: 'Redid the statistics.' })).body.paper;
    assert.equal(p.versions.length, 2); assert.equal(p.versions[0].title, paper.title); assert.equal(p.standing.stage, 'AWAITING');
    assert.equal((await call('cy', 'POST', `/papers/${id}/reviews`, review())).status, 409);
    await call('ada', 'POST', `/papers/${id}/withdraw`, { reason: 'The sensor was miscalibrated.' });
    assert.equal((await call(null, 'GET', `/papers/${id}`)).body.paper.standing.stage, 'WITHDRAWN');
    assert.equal((await call('cy', 'POST', `/papers/${id}/reviews`, review({ version: 2 }))).status, 409);
  });
});
test('simultaneous reviews are all kept', async () => {
  await withApi(async call => {
    const id = await submit(call);
    const rs = await Promise.all(['b1', 'b2', 'b3', 'b4'].map(u => call(u, 'POST', `/papers/${id}/reviews`, review())));
    assert.ok(rs.every(r => r.status === 200));
    const p = (await call(null, 'GET', `/papers/${id}`)).body.paper;
    assert.equal(p.reviews.length, 4); assert.equal(await firstBreak(p.ledger), -1);
  });
});
test('a database outage is reported, never shown as "no such paper"', async () => {
  await withApi(async call => { assert.equal((await call(null, 'GET', '/papers/abcdef')).status, 503); }, { get: async () => { throw new Error('down'); } });
});
test('admins can hide a review with a reason; others cannot', async () => {
  await withApi(async call => {
    const id = await submit(call);
    const rv = (await call('ben', 'POST', `/papers/${id}/reviews`, review())).body.paper.reviews[0];
    const body = { on: 'reviews', itemId: rv.id, reason: 'Personal attack' };
    assert.equal((await call('ada', 'POST', `/papers/${id}/moderate`, body)).status, 403);
    assert.equal((await call('boss', 'POST', `/papers/${id}/moderate`, body)).status, 200);
    const p = (await call(null, 'GET', `/papers/${id}`)).body.paper;
    assert.equal(p.reviews.length, 0); assert.equal(p.standing.reviews, 0); assert.equal(p.ledger.at(-1).kind, 'HIDDEN_BY_PLAJAH');
  });
});
test('review queue, bad links, and seals keep the first timestamp', async () => {
  await withApi(async (call, { clock }) => {
    await submit(call);
    assert.equal((await call('ada', 'GET', '/papers?queue=1')).body.papers.length, 0);
    assert.equal((await call('ben', 'GET', '/papers?queue=1&discipline=earth')).body.papers.length, 1);
    assert.equal((await call('ada', 'POST', '/papers', { ...paper, dataUrl: 'javascript:alert(1)' })).status, 400);
    const sha256 = 'a'.repeat(64), first = clock.t;
    await call('ada', 'POST', '/seals', { sha256, label: 'plate 7 raw', kind: 'DATA', bytes: 10 });
    clock.t += 5000;
    const again = (await call('ada', 'POST', '/seals', { sha256, label: 'later', kind: 'DATA', bytes: 10 })).body.seal;
    assert.equal(again.at, first); assert.equal(again.already, true);
    const v = (await call(null, 'GET', `/seals/verify/${sha256}`)).body.seals;
    assert.equal(v[0].at, first); assert.equal(v[0].label, undefined);
    assert.equal((await call(null, 'GET', '/seals')).status, 401);
  });
});

// ── References ──
const works: Record<string, any> = {
  '10.1/real': { DOI: '10.1/real', title: ['Soil carbon gains under winter cover crops'], author: [{ family: 'Østby', given: 'K' }], issued: { 'date-parts': [[2019]] }, 'updated-by': [{ type: 'retraction', DOI: '10.1/r', updated: { 'date-time': '2021-02-03T00:00:00Z' } }] },
};
const net = async (u: string) => {
  const doi = /works\/(.+)$/.exec(u)?.[1];
  if (doi) { const w = works[decodeURIComponent(doi)]; return { ok: !!w, status: w ? 200 : 404, json: async () => ({ message: w }) }; }
  if (u.includes('query.bibliographic')) return { ok: true, status: 200, json: async () => ({ message: { items: Object.values(works) } }) };
  if (u.includes('doiRA')) return { ok: true, status: 200, json: async () => [{ status: 'DOI does not exist' }] };
  return { ok: false, status: 404, json: async () => ({}) };
};
test('references: found with retraction, wrong paper, wrong year, unregistered, unknown', async () => {
  const st = async (s: string) => (await checkReference(s, net)).status;
  const ok = await checkReference('Ostby K. Soil carbon gains under winter cover crops. Geoderma 2019. doi:10.1/real'.replace('10.1/', '10.1/'), async u => net(u));
  assert.equal(ok.status, 'found'); assert.deepEqual(ok.notices, [{ kind: 'retraction', doi: '10.1/r', date: '2021-02-03' }]);
  assert.equal(await st('Østby K. Soil carbon gains under winter cover crops. 2009.'), 'details-differ');
  assert.equal(await st('Nobody Q. Quantum llamas in municipal procurement systems. 2020. https://doi.org/10.5555/fake.1'), 'doi-unregistered');
  assert.equal(await st('Nobody Q. Quantum llamas in municipal procurement systems. 2020.'), 'not-found');
  works['10.5555/other'] = { DOI: '10.5555/other', title: ['Tidal mixing in shallow northern estuaries'], author: [], issued: {} };
  assert.equal(await st('Nobody Q. Quantum llamas in municipal procurement systems. https://doi.org/10.5555/other'), 'wrong-paper');
});
test('references: an unreachable registry is "unchecked", never "not found"', async () => {
  assert.equal((await checkReference('Anyone A. Any title that is long enough. 2020.', async () => { throw new Error('offline'); })).status, 'unchecked');
});
test('reference lists split from numbered text, whole papers, wrapped lines and BibTeX', () => {
  assert.equal(splitReferences('[1] Smith J. A long title about\nsoil car-\nbon. 2019.\n[2] Lee K. Another title. 2020.').length, 2);
  assert.match(splitReferences('[1] Smith J. A long title about\nsoil car-\nbon. 2019.\n[2] Lee K. Another title. 2020.')[0], /soil carbon/);
  assert.deepEqual(splitReferences('Intro text 1. thing\n\nReferences\n\nSmith J. First title here.\n\nLee K. Second title here.').length, 2);
  assert.match(splitReferences('@article{a, title={The {DNA} helix}, author={Watson, J and Crick, F}, year={1953}, doi={10.1038/171737a0}}')[0], /The DNA helix.*171737a0/);
  assert.equal(splitReferences('References\n[1] Smith J. First title. [2] Lee K. Second title. [3] Roe R. Third title.').length, 3);
  assert.equal(findDoi('see (https://doi.org/10.1016/S0140-6736(97)11096-0).'), '10.1016/s0140-6736(97)11096-0');
  assert.equal(findDoi('arXiv:1706.03762v5'), '10.48550/arxiv.1706.03762');
  assert.equal(titleCoverage('Attention is all you need', 'Attention Is All You Need. 2017'), 1);
});
