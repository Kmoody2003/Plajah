// Freezer boxes, AI work labels and finding a reviewer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withApi, type Call } from './museionReview.test';
import { cellName, whereIs } from '../services/museion/lab';
import { aiStatement } from '../services/museion/aiwork';
import { firstBreak, sha256Hex } from '../services/museion/ledger';
import { fitPaper, type Profile } from '../services/museion/project';

const start = async (call: Call) => { const p = (await call('ada', 'POST', '/projects', { title: 'Bridge decks', question: 'Does growth speed up after 40 cycles?', discipline: 'engineering' })).body.project; await call('bob', 'POST', '/projects/join', { code: p.inviteCode }); return p; };
test('a box holds one sample in each place, and frees it when the sample leaves', async () => {
  await withApi(async call => {
    const p = await start(call), go = (w: string, b: object, who = 'ada') => call(who, 'POST', `/projects/${p.id}/${w}`, b);
    const box = (await go('boxes', { name: 'Box 1', place: 'Freezer 2', size: '9x9' })).body.project.boxes[0]; assert.equal((await go('boxes', { name: 'x', size: '99x99' })).status, 400);
    const s = (await go('samples', { name: 'Blood', count: 3, box: box.id })).body.project.samples; assert.deepEqual(s.map((x: any) => x.cell), [0, 1, 2]); assert.equal(whereIs(s[1], [box]), 'Box 1, A2, Freezer 2');
    assert.equal((await go('samples', { code: s[0].code, box: box.id, cell: 1 })).status, 409, 'that place is taken'); assert.equal((await go('samples', { code: s[0].code, box: box.id, cell: 81 })).status, 400);
    assert.equal((await go('samples', { code: s[0].code, box: box.id, cell: 80 })).body.project.samples[0].cell, 80); assert.equal(cellName(box, 80), 'I9');
    await go('samples', { code: s[1].code, end: 'Used in test 4' }); const again = (await go('samples', { name: 'Serum', count: 2, box: box.id })).body.project.samples.slice(3); assert.deepEqual(again.map((x: any) => x.cell), [0, 1], 'freed places are used first');
    assert.equal((await go('boxes', { id: box.id, remove: true })).status, 409); const out = (await go('samples', { code: s[2].code, place: 'Bench' })).body.project.samples[2]; assert.equal(out.box, undefined); assert.equal(out.place, 'Bench');
    const small = (await go('boxes', { name: 'Row', size: '1x10' })).body.project.boxes[1]; assert.match((await go('samples', { name: 'Many', count: 11, box: small.id })).body.error, /room for 10/); assert.equal((await go('boxes', { id: small.id, remove: true })).body.project.boxes.length, 1);
    await go('visibility', { public: true }); const seen = (await call('zoe', 'GET', `/projects/${p.id}`)).body.project; assert.equal(seen.boxes, undefined); assert.equal(seen.samples, undefined); assert.equal(await firstBreak(seen.ledger), -1);
  });
});
test('AI work says who checked it, once, and a reviewer sees it without names', async () => {
  await withApi(async call => {
    const p = await start(call), go = (b: object, who = 'ada') => call(who, 'POST', `/projects/${p.id}/ai`, b); assert.equal((await go({ tool: 'Claude', did: [] })).status, 400); assert.equal((await go({ tool: 'Claude', did: ['MAGIC'] })).status, 400); assert.equal((await go({ tool: 'Claude', did: ['CODE'] }, 'zoe')).status, 404);
    const a = (await go({ tool: 'Claude', did: ['CODE', 'CODE'], where: 'Figure 2' })).body.project.ai[0]; assert.deepEqual(a.did, ['CODE']); assert.match(aiStatement([a]), /has not checked this yet/);
    const b = (await go({ id: a.id, how: 'Dr bob reran it on 20 rows', end: 'FIXED' }, 'bob')).body.project.ai; assert.equal(b[0].check.by, 'Dr bob'); assert.match(aiStatement(b), /Dr bob checked this and corrected it/); assert.equal((await go({ id: a.id, how: 'Looked again', end: 'KEPT' })).status, 409);
    const secret = 's'.repeat(32); await call('ada', 'POST', `/projects/${p.id}/reviewer`, { hash: await sha256Hex(secret) }); const r = (await call(null, 'GET', `/reviewing/${p.id}.${secret}`)).body.review; assert.equal(r.ai[0].end, 'FIXED'); assert.ok(!JSON.stringify(r).includes('bob'));
  });
});
const prof = (o = {}) => ({ headline: 'Soil chemist', place: 'Leeds', disciplines: ['earth'], skills: ['soil carbon'], helps: ['REVIEWER'], open: true, ...o });
test('reviewers are people who offered, never colleagues or co-authors, and can say no', async () => {
  await withApi(async (call, { db }) => {
    await start(call); for (const [w, o] of [['ada', {}], ['bob', {}], ['cy', {}], ['dee', { helps: ['DATA'] }], ['eve', { open: false }], ['fay', { disciplines: ['mathematics'], skills: ['data'] }], ['gus', {}]] as const) assert.equal((await call(w, 'POST', '/profile', prof(o))).status, 200, w);
    const id = (await call('ada', 'POST', '/papers', { title: 'Soil carbon after cover crops', abstract: 'We measured how much carbon the soil held in forty fields before and after three winters of cover crops, and compared them with bare fields.', kind: 'PAPER', discipline: 'earth', aiUse: 'None', conflicts: 'None', coauthors: ['Gus'] })).body.paper.id, list = () => call('ada', 'GET', `/papers/${id}/reviewers`);
    const got = (await list()).body.people; assert.deepEqual(got.map((x: any) => x.uid), ['cy']); assert.deepEqual(got[0].reasons, ['Works in this field', 'Knows soil carbon, which your paper is about']); assert.ok(!JSON.stringify(got).includes('points'));
    assert.equal((await call('cy', 'GET', `/papers/${id}/reviewers`)).status, 404); assert.equal((await call('ada', 'POST', `/papers/${id}/reviewers`, { uid: 'bob' })).status, 404, 'a teammate can’t be asked');
    assert.ok((await call('ada', 'POST', `/papers/${id}/reviewers`, { uid: 'cy' })).body.people[0].asked.at); assert.equal((await call('ada', 'POST', `/papers/${id}/reviewers`, { uid: 'cy' })).status, 409);
    const asks = (await call('cy', 'GET', '/asks')).body.asks; assert.equal(asks[0].from, 'Dr ada'); assert.equal((await call('dee', 'GET', '/asks')).body.asks.length, 0); await call('cy', 'POST', `/asks/${id}/no`, {}); assert.equal((await call('cy', 'GET', '/asks')).body.asks.length, 0); assert.equal((await list()).body.people[0].asked.said, 'NO'); assert.ok(db.size);
  });
});
test('one common word is not enough to match a reviewer', () => {
  const p = { ...prof({ skills: ['data analysis', 'crop rotation'], disciplines: ['chemistry'] }), open: 'YES' } as unknown as Profile, f = (text: string) => fitPaper(p, { discipline: 'earth', text }); assert.equal(f('Our data on soil'), null); assert.deepEqual(f('Rotation of crops over ten years')!.reasons, ['Knows crop rotation, which your paper is about']);
});
