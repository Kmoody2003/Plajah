import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { withApi, type Call } from './museionReview.test';
import { firstBreak } from '../services/museion/ledger';
import { workHolds, type CreditRecord } from '../services/museion/credit';
import { CHECKER, creditPack, csv, projectPack } from '../services/museion/pack';
import type { Batch } from '../services/museion/project';

const begin = async (call: Call) => { const p = (await call('ada', 'POST', '/projects', { title: 'Bridge decks', question: 'Does growth speed up after 40 cycles?', discipline: 'engineering' })).body.project; await call('bob', 'POST', '/projects/join', { code: p.inviteCode }); return p.id as string; };
const mine = async (call: Call, who: string, id: string) => (await call(who, 'GET', `/projects/${id}/mine`)) as { status: number; body: { record: CreditRecord } };
const none = async () => null;

test('removing someone ends their access, never their credit', async () => {
  await withApi(async (call, { db }) => {
    const id = await begin(call); await call('bob', 'POST', `/projects/${id}/logs`, { kind: 'NOTE', text: 'Weld 3 cracked at 41 cycles.' });
    const src = (await call('bob', 'POST', `/projects/${id}/sources`, { kind: 'HAND', name: 'Crack length', unit: 'mm' })).body.sourceId; assert.equal((await call('bob', 'POST', `/projects/${id}/sources/${src}/readings`, { readings: [{ v: 1.2 }, { v: 1.4 }] })).status, 200);
    const team = (await call('ada', 'GET', `/projects/${id}`)).body.project, bob = team.members.find((m: any) => !m.me);
    assert.equal((await call('bob', 'POST', `/projects/${id}/members`, { uid: 'ada', remove: true })).status, 403, 'only a lead can remove someone else');
    assert.equal((await call('ada', 'POST', `/projects/${id}/members`, { uid: bob.uid, remove: true })).status, 200);
    assert.equal((await call('bob', 'GET', `/projects/${id}`)).status, 404, 'access ended');
    const p = (await call('ada', 'GET', `/projects/${id}`)).body.project, c = p.people.find((x: any) => x.who === bob.who);
    assert.equal(c.here, false); assert.ok(c.to > 0); assert.deepEqual(Object.fromEntries(c.did), { NOTE: 1, SOURCE_CONNECTED: 1, READINGS: 1 }); assert.equal(JSON.stringify(p.people).includes('"uid"'), false); assert.equal(await firstBreak(p.ledger), -1);
    const r = (await mine(call, 'bob', id)).body.record; assert.equal(r.here, false); assert.deepEqual(r.work.map(w => w.kind).sort(), ['JOINED', 'NOTE', 'READINGS', 'SOURCE_CONNECTED']); for (const w of r.work) assert.equal(await workHolds(w), true, w.kind);
    assert.equal((r.work.find(w => w.kind === 'NOTE')!.content as any).text, 'Weld 3 cracked at 41 cycles.'); assert.equal(JSON.stringify(r).includes('ada'), false);
    assert.deepEqual((await call('bob', 'GET', '/past-projects')).body.projects.map((x: any) => x.title), ['Bridge decks']); assert.equal((await mine(call, 'eve', id)).status, 404);
    // Even a wiped project leaves each person holding their own proof.
    const kept = [...db.keys()].filter(k => k.startsWith('museionWork/')).length; assert.ok(kept >= 5); await assert.equal(await workHolds({ ...r.work[1], content: { text: 'forged' } }), false);
  });
});
test('two people with one name stay two people, and a new name does not split one', async () => {
  let name = 'J. Smith'; await withApi(async call => {
    const id = await begin(call); await call('bob', 'POST', `/projects/${id}/logs`, { kind: 'NOTE', text: 'First note' }); await call('ada', 'POST', `/projects/${id}/logs`, { kind: 'NOTE', text: 'Second note' }); name = 'Jo Smith-Lee'; await call('bob', 'POST', `/projects/${id}/logs`, { kind: 'NOTE', text: 'Third note' });
    const p = (await call('ada', 'GET', `/projects/${id}`)).body.project; assert.equal(p.people.length, 2); assert.deepEqual(p.people.map((c: any) => Object.fromEntries(c.did).NOTE).sort(), [1, 2]);
  }, {}, { nameOf: async () => name });
});
test('credit can be claimed after leaving, answered by the team, and never deleted', async () => {
  await withApi(async call => {
    const id = await begin(call); const left = await call('bob', 'POST', `/projects/${id}/members`, { uid: 'bob', remove: true }); assert.equal(left.status, 200); assert.equal(left.body.left, true);
    assert.equal((await call('bob', 'POST', `/projects/${id}/claims`, { part: 'METHODOLOGY', note: 'Designed the six-hour cycle' })).body.claimed, true); assert.equal((await call('bob', 'POST', `/projects/${id}/claims`, { part: 'METHODOLOGY', note: 'again' })).status, 409); assert.equal((await call('eve', 'POST', `/projects/${id}/claims`, { part: 'SOFTWARE', note: 'all of it' })).status, 404);
    const c = (await call('ada', 'GET', `/projects/${id}`)).body.project.claims[0], say = (b: object, who = 'ada') => call(who, 'POST', `/projects/${id}/claims/${c.id}/says`, b); assert.equal((await say({ agree: false })).status, 400, 'a reason is needed'); assert.equal((await say({ agree: false, why: 'I wrote the cycle plan' })).status, 200); assert.equal((await say({ agree: true })).status, 200); assert.equal((await say({ agree: true }, 'bob')).status, 404);
    const after = (await call('ada', 'GET', `/projects/${id}`)).body.project; assert.deepEqual(after.claims[0].says.map((s: any) => s.agree), [false, true]); for (const m of ['DELETE', 'PUT', 'PATCH']) await assert.rejects(call('ada', m, `/projects/${id}/claims/${c.id}`), m); // no such address: the reply isn't even ours
    assert.equal((await call('ada', 'GET', `/projects/${id}`)).body.project.claims.length, 1);
  });
});
test('copies open and check themselves without Plajah, and notice a change', async () => {
  const lib = new Function('crypto', `${CHECKER}; return { workOk, chainOk, sha, flat, without };`)(globalThis.crypto);
  await withApi(async call => {
    const id = await begin(call); await call('ada', 'POST', `/projects/${id}/plan`, { expected: 'Growth rate rises', wrongIf: 'No change across samples', method: 'Eight welded sections, six-hour cycles, constant amplitude loading.' }); await call('ada', 'POST', `/projects/${id}/logs`, { kind: 'NOTE', text: '=HYPERLINK("bad") </script><b>x' });
    const src = (await call('ada', 'POST', `/projects/${id}/sources`, { kind: 'HAND', name: 'Gauge / 3', unit: 'µε' })).body.sourceId; for (const v of [1, 2]) await call('ada', 'POST', `/projects/${id}/sources/${src}/readings`, { readings: [{ v }] });
    const r = (await mine(call, 'ada', id)).body.record; for (const w of r.work) assert.equal(await lib.workOk(w), true, w.kind); assert.equal(await lib.workOk({ ...r.work[0], content: {} }), false);
    const z = unzipSync((await creditPack(r, none)).bytes), html = strFromU8(z['credit-record.html']); assert.equal(html.split('</script>').length, 3, 'nothing in the data can end the script early');
    const p = (await call('ada', 'GET', `/projects/${id}`)).body.project, got = (await call('ada', 'GET', `/projects/${id}/sources/${src}/batches`)).body as { source: any; batches: Batch[] }, pack = unzipSync((await projectPack({ project: p, sources: [got], proofs: [], at: 1_800_000_000_000 }, none)).bytes);
    for (const f of ['README.txt', 'record.html', 'project.json', 'plan.md', 'log.csv', 'credits.csv', 'data/Gauge-3.csv', 'data/Gauge-3.sealed.json', 'ro-crate-metadata.json']) assert.ok(pack[f], f); assert.equal(strFromU8(pack['project.json']).includes(p.inviteCode), false, 'the invite code stays private'); assert.equal(strFromU8(pack['project.json']).includes('"uid"'), false);
    const crate = JSON.parse(strFromU8(pack['ro-crate-metadata.json']))['@graph'], ids = new Set(crate.map((x: any) => x['@id'])); for (const x of crate[1].hasPart) { assert.ok(ids.has(x['@id'])); assert.ok(pack[x['@id']], x['@id']); }
    const data = JSON.parse(strFromU8(pack['record.html']).match(/id="data">(.*?)<\/script>/s)![1]); assert.equal(await lib.chainOk(data.ledger), true); data.ledger[1].by = 'Someone else'; assert.equal(await lib.chainOk(data.ledger), false); const known = new Set(data.ledger.map((e: any) => e.digest)); for (const x of data.sealed) assert.ok(known.has(await lib.sha(lib.flat(x))));
  });
  assert.equal(csv([['=1+1', '-5', 'a,b']]), "'=1+1,-5,\"a,b\"\r\n");
});
