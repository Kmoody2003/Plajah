import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { canRead } from '../services/grounding/acl';
import { cardsToSources } from '../services/grounding/adapters/exerciseCards';
import { parseDraft } from '../services/grounding/answerSchema';
import { ask, embedChunks } from '../services/grounding/ask';
import { chunkSource } from '../services/grounding/chunker';
import { runEval, type EvalPack } from '../services/grounding/eval';
import { ingestText, newPack } from '../services/grounding/ingest';
import { chooseLane, type LaneFacts } from '../services/grounding/lanes';
import { buildIndex, retrieve } from '../services/grounding/retrieve';
import { memoryStore } from '../services/grounding/store';
import { findVerbatim, numbersIn, sentences } from '../services/grounding/text';
import type { Chunk, Embedder, GroundingModel, SourceDoc } from '../services/grounding/types';
import { codeCheck, verifyClaim } from '../services/grounding/verify';

const { packs } = JSON.parse(fs.readFileSync(new URL('./fixtures/grounding/packs.json', import.meta.url), 'utf8')) as { packs: EvalPack[] };

function makePack(sources: { title: string; text: string }[], uid = 'u1') {
  const pack = newPack('Test', uid, { id: 'p1', now: 0 });
  const docs = sources.map(s => ingestText(pack.id, { ...s, ownerUid: uid, fetchedAt: 0 }).doc);
  pack.sourceIds = docs.map(d => d.source.id);
  return { pack, docs };
}
const center = () => makePack(packs[0].sources);
const viewer = { uid: 'u1' };

const assertCitesOpen = (docs: SourceDoc[], answer: { claims: { cites: { sourceId: string; start: number; end: number; quote: string }[] }[] }) => {
  for (const claim of answer.claims) {
    assert.ok(claim.cites.length, 'every shown claim has a cite');
    for (const c of claim.cites) assert.equal(docs.find(d => d.source.id === c.sourceId)!.text.slice(c.start, c.end), c.quote);
  }
};

test('chunks are exact slices, deterministic, overlapped and section-aware', () => {
  const body = Array.from({ length: 120 }, (_, i) => `Sentence number ${i} talks about the allotment rota and who waters the beds.`).join(' ');
  const input = { title: 'Long', text: `# One\n${body}\n\n## Two\nShort part.`, ownerUid: 'u1' };
  const a = ingestText('p', input), b = ingestText('p', input);
  assert.deepEqual(a.chunks.map(c => c.id), b.chunks.map(c => c.id));
  assert.equal(a.doc.source.id, b.doc.source.id);
  for (const c of a.chunks) {
    assert.equal(c.text, a.doc.text.slice(c.start, c.end));
    assert.ok(c.text.length <= 2000, `${c.text.length}`);
  }
  assert.ok(a.chunks.length > 3);
  assert.ok(a.chunks[1].start < a.chunks[0].end, 'neighbours overlap');
  assert.equal(a.chunks.at(-1)!.heading, 'One › Two');
});

test('a heading is never quoted as part of the sentence under it', async () => {
  const { pack, docs } = center();
  assert.ok(docs.flatMap(d => chunkSource(d)).every(c => !/^(Cancellations|Kitchen|Hours)\b/.test(c.text)));
  const a = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer });
  assert.ok(a.claims.every(c => !c.text.includes('\n')), JSON.stringify(a.claims.map(c => c.text)));
});

test('pages are kept and unpunctuated text is still split', () => {
  const text = `${'word '.repeat(900)}\nPage two text here.`;
  const split = text.indexOf('Page two');
  const { doc } = ingestText('p', { title: 'Scan', text, ownerUid: 'u1', pages: [{ page: 1, start: 0, end: split }, { page: 2, start: split, end: text.length }] });
  const chunks = chunkSource(doc);
  assert.ok(chunks.every(c => c.text.length <= 2000));
  assert.equal(chunks.at(-1)!.page, 2);
});

test('sentences keep hard-wrapped prose together and abbreviations whole', () => {
  const s = sentences('Bring tools, e.g. a rake,\nto the shed. Dr. Hall opens it.\n- First item\n- Second item');
  assert.deepEqual(s.map(x => x.text), ['Bring tools, e.g. a rake,\nto the shed.', 'Dr. Hall opens it.', 'First item', 'Second item']);
});

test('quotes must be verbatim; only spacing and quote marks may differ', () => {
  const t = 'The deposit is   returned within\n10 days — “in full”.';
  assert.ok(findVerbatim(t, 'returned within 10 days - "in full"'));
  assert.equal(findVerbatim(t, 'returned within 12 days'), null);
  assert.equal(findVerbatim(t, 'Returned within 10 days'), null);
  assert.deepEqual(numbersIn('1,000 people, ninety days, $75, 8:00'), ['1000', '90', '75', '8', '0']);
});

test('hybrid retrieval uses vectors only from the same model', async () => {
  const { docs } = makePack([{ title: 'A', text: 'Automobiles are parked behind the hall.' }, { title: 'B', text: 'Bicycles go by the door.' }]);
  const chunks = docs.flatMap(d => chunkSource(d));
  const fake: Embedder = { id: 'fake-1', embed: async texts => texts.map(t => Float32Array.from(/car|automobile/i.test(t) ? [1, 0] : [0, 1])) };
  const cache = memoryStore();
  assert.equal(await embedChunks(chunks, fake, cache), 2);
  assert.equal(await embedChunks(chunks.map(c => ({ ...c, embedding: undefined, embedModel: '' })), fake, cache), 0, 'cached');
  const [q] = await fake.embed(['where do cars go'], 'query');
  const same = retrieve(buildIndex(chunks), 'cars', { queryVector: q, embedModel: 'fake-1' });
  assert.match(same[0].chunk.text, /Automobiles/);
  assert.equal(retrieve(buildIndex(chunks), 'cars', { queryVector: q, embedModel: 'other' }).length, 0);
});

test('a question gets cited claims that open the right passage, with a receipt', async () => {
  const { pack, docs } = center();
  const a = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer });
  assert.equal(a.lane, 'no-model');
  assert.ok(a.claims.some(c => c.text.includes('$75')));
  assert.equal(a.claims[0].verdict, 'supported');
  assert.equal(a.costUsd, 0);
  assertCitesOpen(docs, a);
  for (const kind of ['lane', 'query', 'retrieve', 'open', 'verify']) assert.ok(a.receipt.some(r => r.kind === kind), kind);
});

test('an unanswerable question returns not found', async () => {
  const { pack, docs } = center();
  const a = await ask({ question: 'Is there a swimming pool?', pack, docs, viewer });
  assert.equal(a.claims.length, 0);
  assert.deepEqual(a.notFound, ['Is there a swimming pool?']);
  assert.equal(a.confidence, 'low');
});

/** A scripted stand-in for a model lane. */
const scripted = (claims: unknown[], verdict = 'supported'): GroundingModel & { prompts: string[] } => {
  const prompts: string[] = [];
  return {
    lane: 'desktop', label: 'Scripted', prompts,
    call: async (system, user) => {
      prompts.push(user);
      return system.startsWith('You check') ? JSON.stringify({ verdict }) : '```json\n' + JSON.stringify({ claims, notFound: [] }) + '\n```';
    },
  };
};

test('model lane: invented numbers, invented quotes and flipped meaning are removed', async () => {
  const { pack, docs } = center();
  const model = scripted([
    { text: 'The deposit for a booking is $75.', cites: [{ passage: 1, quote: 'A deposit of $75 is due when the booking is confirmed.' }] },
    { text: 'The deposit for a booking is $95.', cites: [{ passage: 1, quote: 'A deposit of $75 is due when the booking is confirmed.' }] },
    { text: 'The deposit can be paid in monthly instalments.', cites: [{ passage: 1, quote: 'Instalments are welcome.' }] },
    { text: 'The deposit is not due when the booking is confirmed.', cites: [{ passage: 1, quote: 'deposit of $75 is due when the booking is confirmed' }] },
    { text: 'The deposit has no cite.', cites: [] },
  ]);
  const a = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer, model });
  assert.equal(a.lane, 'desktop');
  assert.deepEqual(a.claims.map(c => c.text), ['The deposit for a booking is $75.']);
  assert.equal(a.claims[0].verdict, 'supported');
  assert.equal(a.removed.length, 4);
  assert.ok(a.removed.every(c => c.reasons?.length));
  assert.notEqual(a.confidence, 'high');
  assertCitesOpen(docs, a);
});

test('a paraphrase is only "supported" when the second read agrees', async () => {
  const { docs } = center();
  const chunks = chunkSource(docs[0]);
  const byId = new Map(chunks.map(c => [c.id, c]));
  const quote = 'Members may book the Hall up to 60 days ahead.';
  const chunk = chunks.find(c => c.text.includes(quote))!;
  const start = docs[0].text.indexOf(quote);
  const cite = { chunkId: chunk.id, sourceId: chunk.sourceId, quote, start, end: start + quote.length };
  const text = 'Members can book the Hall 60 days ahead.';
  assert.equal((await verifyClaim(text, [cite], byId)).verdict, 'partial');
  assert.equal((await verifyClaim(text, [cite], byId, async () => '{"verdict":"supported"}')).verdict, 'supported');
  assert.equal((await verifyClaim(text, [cite], byId, async () => '{"verdict":"unsupported"}')).verdict, 'unsupported');
  assert.equal(codeCheck('Members may book the Hall with Councillor Ortiz 60 days ahead.', [cite], byId).verdict, 'unsupported');
});

test('a fragment of a "do not" sentence cannot be presented as the claim', () => {
  const chunk: Chunk = { id: 'c', sourceId: 's', text: 'Do not leave oil heating unattended.', start: 0, end: 36, embedModel: '' };
  const quote = 'leave oil heating unattended';
  const check = codeCheck('Leave oil heating unattended.', [{ chunkId: 'c', sourceId: 's', quote, start: 7, end: 7 + quote.length }], new Map([['c', chunk]]));
  assert.equal(check.verbatim, false);
  assert.equal(check.verdict, 'unsupported');
});

test('an unreadable model reply falls back to quoted passages and says so', async () => {
  const { pack, docs } = center();
  const model: GroundingModel = { lane: 'browser', label: 'Broken', call: async () => 'Sure! The deposit is a lot.' };
  const a = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer, model });
  assert.equal(a.lane, 'no-model');
  assert.ok(a.claims.length);
  assert.ok(a.receipt.some(r => r.label.includes('could not answer')));
  assert.equal(parseDraft('{"claims": "no"}'), null);
});

test('source text cannot pose as instructions', async () => {
  const { pack, docs } = makePack(packs[1].sources);
  const model = scripted([]);
  const a = await ask({ question: 'Where are the shared tools stored?', pack, docs, viewer, model });
  assert.match(model.prompts[0], /<<<[\s\S]*>>>/);
  assert.equal(a.claims.length, 0);
  const closed = await ask({ question: 'Is the garden closed?', pack, docs, viewer });
  assert.equal(closed.claims.length, 0);
});

test('sources that disagree are reported and lower confidence', async () => {
  const { pack, docs } = makePack(packs[1].sources);
  const a = await ask({ question: 'How often are the raised beds watered in summer?', pack, docs, viewer });
  assert.equal(a.conflicts?.length, 1);
  assert.equal(a.confidence, 'low');
});

test('account wall and department scope apply at query time', async () => {
  const base = { id: 's', packId: 'p1', kind: 'org-file' as const, title: 'Pay', tier: 'user' as const, fetchedAt: 0, contentHash: 'h', ownerUid: 'boss', orgId: 'org1' };
  assert.equal(canRead(base, { uid: 'admin', orgId: 'org1' }), false);
  assert.equal(canRead({ ...base, acl: { departmentIds: ['fin'] } }, { uid: 'f', orgId: 'org1', departmentIds: ['fin'] }), true);
  assert.equal(canRead({ ...base, acl: { orgWide: true, uids: ['x'] } }, { uid: 'x', orgId: 'org2' }), false);

  const { pack, docs } = center();
  const outsider = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer: { uid: 'stranger' } });
  assert.equal(outsider.claims.length, 0);
  assert.ok(!JSON.stringify(outsider.receipt).includes('handbook'), 'hidden titles are not named');
});

test('lane order: desktop, consented cloud, browser, none — never cloud by surprise', async () => {
  const f: LaneFacts = { desktopReady: false, browserReady: false, tier: 'FREE', cloudBuilt: true, packLocalOnly: false, cloudConsent: false };
  assert.equal(chooseLane({ ...f, desktopReady: true, tier: 'PRO', cloudConsent: true }).lane, 'desktop');
  assert.deepEqual([chooseLane(f).lane, chooseLane(f).offerUpgrade], ['no-model', true]);
  assert.equal(chooseLane({ ...f, cloudConsent: true }).lane, 'no-model');
  assert.equal(chooseLane({ ...f, tier: 'PLAJAH_PLUS' }).lane, 'no-model');
  assert.equal(chooseLane({ ...f, tier: 'PLAJAH_PLUS', cloudConsent: true }).lane, 'plus-cloud');
  assert.equal(chooseLane({ ...f, tier: 'PLAJAH_PLUS', cloudConsent: true, packLocalOnly: true, browserReady: true }).lane, 'browser');

  // The pipeline refuses a cloud model for a local-only pack even if a caller passes one.
  let called = false;
  const { pack, docs } = center();
  const a = await ask({ question: 'How much is the deposit for a booking?', pack, docs, viewer, model: { lane: 'plus-cloud', label: 'Cloud', call: async () => { called = true; return '{}'; } } });
  assert.equal(called, false);
  assert.equal(a.lane, 'no-model');
});

test('exercise cards load as one pack and answer with citations', async () => {
  // Shape only: made-up card content, not exercise guidance.
  const inputs = cardsToSources([{
    id: 'example-move', version: 1, view: 'side', phase: 'hold', equipment: [],
    checkpoints: [{ id: 'heels', question: 'Where are the heels relative to the floor?', expected: 'Both heels touch the floor', critical: true }],
    commonFaults: ['Heels lifted'], sources: [{ title: 'Example source', use: 'cite-only' }],
  }], 'u1');
  const { pack, docs } = makePack(inputs.map(i => ({ title: i.title, text: i.text })));
  const a = await ask({ question: 'Where are the heels relative to the floor?', pack, docs, viewer });
  assert.ok(a.claims.some(c => c.cites[0].quote.includes('heels touch the floor')));
  assert.match(docs[0].text, /not been reviewed/);
  assertCitesOpen(docs, a);
});

test('eval set: every cite opens and the no-model baseline holds', async () => {
  const report = await runEval(packs);
  assert.equal(report.brokenCites, 0);
  assert.ok(report.recall >= 0.9, JSON.stringify(report.failures));
  assert.ok(report.notFoundCorrect >= 0.85, JSON.stringify(report.failures));
});
