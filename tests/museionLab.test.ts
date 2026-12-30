import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withApi, type Call } from './museionReview.test';
import { hider, pageWords, roomOf } from '../services/museion/lab';
import { sha256Hex } from '../services/museion/ledger';

const start = async (call: Call) => { const p = (await call('ada', 'POST', '/projects', { title: 'Bridge decks', question: 'Does growth speed up after 40 cycles?', discipline: 'engineering' })).body.project; await call('bob', 'POST', '/projects/join', { code: p.inviteCode }); return p as { id: string; inviteCode: string }; };
const h = (c: string) => c.repeat(64);

test('the chat room holds exactly the project’s people, and keeps what Chat wrote', async () => {
  await withApi(async (call, { db }) => {
    const p = await start(call), path = `chat_rooms/${roomOf(p.id)}`;
    assert.equal((await call('zoe', 'POST', `/projects/${p.id}/room`, {})).status, 404); assert.equal(db.has(path), false);
    assert.equal((await call('bob', 'POST', `/projects/${p.id}/room`, {})).body.roomId, roomOf(p.id));
    assert.deepEqual(db.get(path).data.participants, ['ada', 'bob']); assert.equal(db.get(path).data.type, 'GROUP');
    db.get(path).data.lastMessage = 'hello'; const v = db.get(path).v;
    await call('ada', 'POST', `/projects/${p.id}/room`, {}); assert.equal(db.get(path).v, v, 'opening it again writes nothing');
    await call('cy', 'POST', '/projects/join', { code: p.inviteCode }); assert.deepEqual(db.get(path).data.participants, ['ada', 'bob', 'cy']);
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'bob', remove: true });
    assert.deepEqual(db.get(path).data.participants, ['ada', 'cy']); assert.equal(db.get(path).data.lastMessage, 'hello');
  });
});
test('a shared document follows the team, and never touches people its owner invited or documents that are not theirs', async () => {
  const revoked: string[][] = []; let store: any;
  await withApi(async (call, { db }) => {
    store = db; const p = await start(call), path = 'coedit/tela__tela_board_1', own = (o: object) => db.set(path, { v: 1, data: { ownerId: 'ada', members: { ada: 'owner', pat: 'commenter' }, memberIds: ['ada', 'pat'], names: { ada: 'Dr ada', pat: 'Pat' }, ...o } });
    own({}); await call('ada', 'POST', `/projects/${p.id}/docs`, { id: 'tela_board_1', title: 'Rig sketch', kind: 'BOARD' });
    assert.equal((await call('bob', 'POST', `/projects/${p.id}/docs/open`, {})).status, 200);
    assert.deepEqual(db.get(path).data.members, { ada: 'owner', pat: 'commenter', bob: 'editor' }); assert.deepEqual(db.get(path).data.museionUids, ['bob']);
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'bob', role: 'OBSERVER' }); assert.equal(db.get(path).data.members.bob, 'viewer');
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'bob', remove: true });
    assert.deepEqual(revoked, [['bob']]); assert.deepEqual(db.get(path).data.members, { ada: 'owner', pat: 'commenter' });
    own({ ownerId: 'zoe' }); await call('cy', 'POST', '/projects/join', { code: (await call('ada', 'GET', `/projects/${p.id}`)).body.project.inviteCode });
    assert.equal(db.get(path).data.members.cy, undefined, 'the list says ada, but the document is not hers');
    const pub = await call('ada', 'POST', `/projects/${p.id}/visibility`, { public: true }); assert.equal(pub.body.project.docs.length, 1);
    const seen = (await call(null, 'GET', `/projects/${p.id}`)).body.project; assert.equal(seen.docs, undefined); assert.equal(seen.samples, undefined); assert.equal(seen.room, undefined);
  }, {}, { revoke: async (_pid, p, uids) => { revoked.push(uids); const d = store.get('coedit/tela__tela_board_1').data, w = (m: any) => Object.fromEntries(Object.entries(m).filter(([u]) => !uids.includes(u))); Object.assign(d, { members: w(p.members), names: w(p.names), memberIds: p.memberIds.filter((u: string) => !uids.includes(u)) }); } });
});
test('a page is signed by its author and witnessed by someone else, on the same words', async () => {
  await withApi(async call => {
    const p = await start(call), sign = (who: string, b: object) => call(who, 'POST', `/projects/${p.id}/sign`, { doc: 'tela_page_1', text: 'Day 1. Two gauges glued.', sha256: h('a'), ...b });
    assert.equal((await sign('ada', {})).status, 409); await call('ada', 'POST', `/projects/${p.id}/docs`, { id: 'tela_page_1', title: 'Day 1', kind: 'PAGE' });
    assert.equal((await sign('bob', { as: 'WITNESS' })).status, 409); assert.equal((await sign('ada', {})).status, 200); assert.equal((await sign('ada', {})).status, 409);
    assert.equal((await sign('ada', { as: 'WITNESS' })).status, 403); assert.equal((await sign('bob', { as: 'WITNESS', sha256: h('b') })).status, 409);
    const r = await sign('bob', { as: 'WITNESS' }); assert.deepEqual(r.body.project.signs.map((s: any) => s.as), ['AUTHOR', 'WITNESS']); assert.deepEqual(r.body.project.ledger.slice(-2).map((e: any) => e.kind), ['SIGNED', 'WITNESSED']);
    assert.equal((await sign('ada', { sha256: h('c'), text: 'x'.repeat(29_000) + 'é'.repeat(900) })).status, 200, 'a long page fits');
  });
});
test('protocols keep every version, and following one goes in the log', async () => {
  await withApi(async call => {
    const p = await start(call), go = (b: object) => call('bob', 'POST', `/projects/${p.id}/protocols`, b), id = (await go({ title: 'Glue a gauge', steps: 'Sand\nClean\nGlue' })).body.project.protocols[0].id;
    assert.equal((await go({ id, steps: 'Sand\nClean' })).status, 400, 'a change needs a reason');
    const q = (await go({ id, steps: ['Sand', 'Clean twice', 'Glue'], why: 'One came off' })).body.project.protocols[0]; assert.equal(q.versions.length, 2); assert.deepEqual(q.versions[0].steps, ['Sand', 'Clean', 'Glue']);
    const last = (await go({ run: id, done: [0, 2, 2, 9], note: 'Out of wipes' })).body.project.logs.at(-1); assert.match(last.text, /version 2: 2 of 3 steps done\.\nNot done: Clean twice\nOut of wipes/);
  });
});
test('samples get codes that never repeat, know where they came from, and stay on the list when used up', async () => {
  await withApi(async call => {
    const p = await start(call), go = (b: object, who = 'ada') => call(who, 'POST', `/projects/${p.id}/samples`, b), a = (await go({ name: 'Section', count: 3, place: 'Rack 2' })).body.project.samples; assert.equal(a.length, 3); assert.equal(new Set(a.map((x: any) => x.code)).size, 3); assert.equal(a[2].name, 'Section 3');
    const b = (await go({ name: 'Slice', from: a[0].code })).body.project.samples.at(-1); assert.equal(b.from, a[0].code); assert.match(b.code, /-0004$/); assert.equal((await go({ name: 'x', from: 'NOPE' })).status, 404); assert.equal((await go({ name: 'x', count: 97 })).status, 400);
    assert.equal((await go({ code: b.code, place: 'Oven' })).body.project.samples.at(-1).place, 'Oven'); const e = (await go({ code: b.code, end: 'Broke in the grips' })).body.project.samples; assert.equal(e.length, 4); assert.equal(e[3].ended.end, 'Broke in the grips'); assert.equal((await go({ code: b.code, place: 'Bin' })).status, 409);
  });
});
test('two people editing references can’t wipe out each other’s', async () => {
  await withApi(async call => {
    const p = await start(call), at = (u = 'ada') => call(u, 'GET', `/projects/${p.id}/refs`), put = (who: string, text: string, v: string) => call(who, 'POST', `/projects/${p.id}/refs`, { text, at: v }), one = JSON.stringify([{ key: 'paris1963', title: 'A critical analysis of crack propagation laws' }]);
    assert.equal((await at('zoe')).status, 404); assert.equal((await put('ada', one, '')).body.count, 1); assert.equal((await put('bob', '[]', '')).status, 409); const v = (await at('bob')).body.at; assert.equal((await put('bob', one, v)).status, 200); assert.equal((await put('ada', '[]', v)).status, 409); assert.equal((await put('ada', '{"a":1}', v)).status, 400);
    const big = JSON.stringify(Array.from({ length: 1200 }, (_, i) => ({ key: `k${i}`, title: 'x'.repeat(500) }))); assert.equal((await put('ada', big, (await at()).body.at)).status, 200, 'a long list gets through');
  });
});
test('a reviewer’s link hides who did the work, ends when told to, and never shows the team’s side', async () => {
  await withApi(async (call, { clock }) => {
    const p = await start(call), secret = 's'.repeat(32), token = `${p.id}.${secret}`, open = (t = token) => call(null, 'GET', `/reviewing/${t}`), act = (w: string, b: object, who = 'ada') => call(who, 'POST', `/projects/${p.id}/${w}`, b);
    await act('plan', { expected: 'Dr ada expects growth to rise', wrongIf: 'No change across samples', method: 'Eight welded sections in the Northfield lab, write to ada@example.org, constant amplitude loading.' }); await act('logs', { kind: 'DECISION', text: 'Dr bob chose gauge 3' }); await act('logs', { kind: 'NOTE', text: 'private note' });
    const l = (await act('links', { kind: 'DATA', label: 'Data by Dr bob', url: 'https://example.org/d' })).body.project.links[0]; await act('links', { kind: 'CODE', label: 'Our code', url: 'https://github.com/ada' });
    assert.equal((await act('reviewer', { hash: await sha256Hex(secret) }, 'bob')).status, 403); const made = await act('reviewer', { hash: await sha256Hex(secret), links: [l.id], hide: ['Northfield'], days: 10 }); assert.equal(made.body.project.reviewer.hash, '', 'the fingerprint stays on the server');
    assert.equal((await call('bob', 'GET', `/projects/${p.id}`)).body.project.reviewer, undefined);
    const got = await open(), s = JSON.stringify(got.body); assert.equal(got.status, 200); for (const w of ['ada', 'bob', 'Northfield', 'private note', 'github', p.inviteCode, 'uid']) assert.ok(!s.includes(w), `${w} must not show`); assert.equal(got.body.review.links[0].url, 'https://example.org/d'); assert.match(got.body.review.plans[0].method, /\[hidden\] lab/);
    assert.equal((await open(`${p.id}.${'t'.repeat(32)}`)).status, 404); clock.t += 11 * 86_400_000; assert.equal((await open()).status, 404, 'it runs out');
    await act('reviewer', { hash: await sha256Hex(secret), names: true }); assert.deepEqual((await open()).body.review.people, ['Dr ada', 'Dr bob']); await act('reviewer', { stop: true }); assert.equal((await open()).status, 404);
  });
});
test('a reviewer can take the readings', async () => {
  await withApi(async (call, { clock }) => {
    const p = await start(call), { sourceId, key } = (await call('ada', 'POST', `/projects/${p.id}/sources`, { kind: 'DEVICE', name: 'Gauge', unit: 'm' })).body; for (let i = 0; i < 3; i++) assert.equal((await call(null, 'POST', `/ingest/${sourceId}`, { readings: [{ t: clock.t, v: i }] }, { 'X-Museion-Key': key })).status, 200);
    await call('ada', 'POST', `/projects/${p.id}/reviewer`, { hash: await sha256Hex('s'.repeat(32)) }); const r = (await call(null, 'GET', `/reviewing/${p.id}.${'s'.repeat(32)}/readings/0`)).body; assert.deepEqual(r.readings.map((x: any) => x.v), [0, 1, 2]); assert.equal(r.next, null);
  });
});
test('hiding names leaves ordinary words alone', () => {
  const f = hider(['Ada Reed', 'Reed', 'Li Wu']); assert.equal(f('Reed and Ada Reed read about reeds; reeding. 0000-0002-1825-0097'), '[hidden] and [hidden] read about reeds; reeding. [hidden]'); assert.equal(hider([])('plain'), 'plain');
});
test('only the words of a page count towards its signature', () => {
  const d = (x: number, t: string) => ({ title: 'Day 1', frames: [{ x: 0, y: 5, deviceIds: ['b'] }, { x, y: 0, deviceIds: ['a'] }], devices: { a: { type: 'TEXT', text: '<b>First</b>' }, b: { type: 'TEXT', text: t } } });
  assert.equal(pageWords(d(0, 'Second')), 'Day 1\nFirst\nSecond'); assert.equal(pageWords(d(9, 'Second')), pageWords(d(0, 'Second'))); assert.notEqual(pageWords(d(0, 'Third')), pageWords(d(0, 'Second')));
});
