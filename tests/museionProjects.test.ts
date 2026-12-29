import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { memoryPlan, withApi, type Call } from './museionReview.test';
import { attestations, climb, merkle, mergeStamp, otsFile, parseStamp, proofHolds, writeStamp, type Calendars } from '../services/ledger/publicProof';
import { firstBreak } from '../services/museion/ledger';
import { loadPlanState } from '../services/plan/sync';
import { buildPlanTelaDoc } from '../services/plan/telaProject';
import { figureDigest, firstBadBatch, fit, runRecipe } from '../services/museion/project';

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest();
const h = (s: string) => sha(s).toString('hex');
const bytes = (...p: (number[] | Uint8Array)[]) => Uint8Array.from(p.flatMap(x => [...x]));
const URI = 'https://alice.btc.calendar.opentimestamps.org';
const pending = (uri = URI) => { const u = Buffer.from(uri); return bytes([0], Buffer.from('83dfe30d2ef90c8e', 'hex'), [u.length + 1, u.length], u); };
const bitcoin = (height: number[]) => bytes([0], Buffer.from('0588960d73d71901', 'hex'), [height.length], height);

/** Calendars that behave like the public ones: a nonce and a hash now, a Bitcoin path later. */
function fakeCalendars() {
  const state = { down: false, mined: false, wrongBlock: false, submitted: [] as string[], commitment: '' };
  const tail = Uint8Array.from([9, 9, 9]);
  const cal: Calendars = {
    submit: async d => { if (state.down) return []; state.submitted.push(d); state.commitment = sha(bytes(Buffer.from(d, 'hex'), [1, 2, 3])).toString('hex'); return [bytes([0xf0, 3, 1, 2, 3, 0x08], pending())]; },
    upgrade: async (uri, c) => { assert.equal(uri, URI); assert.equal(c, state.commitment); return state.mined ? bytes([0xf1, 3], tail, [0x08], bitcoin([0xc0, 0x84, 0x3d])) : null; },
    block: async height => { assert.equal(height, 1_000_000); return { merkleRoot: state.wrongBlock ? h('other') : Buffer.from(sha(bytes(tail, Buffer.from(state.commitment, 'hex')))).reverse().toString('hex'), time: 1_800_000_500_000 }; },
  };
  return { cal, state };
}
const start = async (call: Call, who = 'ada') => (await call(who, 'POST', '/projects', { title: 'Bridge decks', question: 'Does growth speed up after 40 cycles?', discipline: 'engineering' })).body.project;
const plan = { expected: 'Growth rate rises', wrongIf: 'No change across samples', method: 'Eight welded sections, six-hour cycles, constant amplitude loading.' };
const device = async (call: Call, id: string) => (await call('ada', 'POST', `/projects/${id}/sources`, { kind: 'DEVICE', name: 'Gauge 3', unit: 'µε' })).body as { sourceId: string; key: string };

test('merkle paths lead every leaf to the root, and a changed leaf nowhere', async () => {
  for (const n of [1, 2, 3, 7, 16, 33]) {
    const leaves = Array.from({ length: n }, (_, i) => h(`r${i}`)), { root, paths } = await merkle(leaves);
    for (let i = 0; i < n; i++) assert.equal(await climb(leaves[i], paths[i]), root, `${n}/${i}`);
    assert.notEqual(await climb(h('forged'), paths[0]), root);
  }
});
test('timestamps survive a round trip, merge without repeats, and refuse junk', async () => {
  const d = h('x'), a = bytes([0xf0, 1, 7, 0x08], pending()), b = bytes([0xf0, 1, 8, 0x08], pending('https://bob.btc.calendar.opentimestamps.org'));
  const A = await parseStamp(a, d), B = await parseStamp(b, d);
  assert.deepEqual(Buffer.from(writeStamp(A)), Buffer.from(a));
  const m = mergeStamp(mergeStamp(A, B), A);
  assert.equal(attestations(m).length, 2);
  assert.deepEqual(writeStamp(await parseStamp(writeStamp(m), d)), writeStamp(m));
  assert.equal(Buffer.from(otsFile(m)).subarray(0, 31).toString('hex'), '004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294');
  for (const junk of [[], [0xf0], [0x67, 0], [0xff, 0xff], [0xf0, 0xff, 0xff, 0xff, 0x7f]]) await assert.rejects(parseStamp(Uint8Array.from(junk), d));
});
test('records reach Bitcoin: only a fingerprint leaves, and it is confirmed only when the block agrees', async () => {
  const { cal, state } = fakeCalendars();
  await withApi(async (call, { clock }) => {
    const settle = async () => { await call(null, 'GET', '/papers'); await new Promise(z => setTimeout(z, 25)); };
    const p = await start(call), hash = p.ledger[0].hash, proof = async () => (await call(null, 'GET', `/proof/${hash}`)).body.proof;
    state.down = true;
    clock.t += 4_000_000; await settle();
    assert.equal((await proof()).state, 'OPEN', 'calendars down: still waiting, nothing lost');
    state.down = false; clock.t += 400_000; await settle();
    const w = await proof();
    assert.equal(w.state, 'WAITING'); assert.equal(await proofHolds(w), true);
    assert.deepEqual(state.submitted, [w.epoch.digest]);
    assert.ok(!w.epoch.file.includes('Bridge'));
    assert.equal(await proofHolds({ ...w, hash: h('else') }), false);
    state.mined = true; state.wrongBlock = true; clock.t += 2_000_000; await settle();
    assert.equal((await proof()).state, 'WAITING', 'a block that does not match proves nothing');
    state.wrongBlock = false; clock.t += 2_000_000; await settle();
    const c = await proof();
    assert.equal(c.state, 'CONFIRMED'); assert.equal(c.epoch.block.height, 1_000_000);
    await start(call); clock.t += 4_000_000; await settle();
    assert.equal(state.submitted.length, 2, 'a second epoch, naming the first');
  }, {}, { calendars: cal });
});
test('a private project is invisible outside the team; an invite opens it; removal closes it', async () => {
  await withApi(async (call, { db }) => {
    const p = await start(call), at = `/projects/${p.id}`;
    assert.equal((await call('eve', 'GET', at)).status, 404);
    assert.equal((await call('eve', 'POST', `${at}/plan`, plan)).status, 404);
    assert.equal((await call('kid1', 'POST', '/projects/join', { code: p.inviteCode })).status, 403);
    const j = (await call('ben', 'POST', '/projects/join', { code: p.inviteCode })).body.project;
    assert.equal(j.role, 'MEMBER'); assert.equal(j.inviteCode, undefined);
    assert.equal((await call('ben', 'POST', `${at}/visibility`, { public: true })).status, 403);
    assert.equal((await call('ada', 'POST', `${at}/members`, { uid: 'ada', remove: true })).status, 409, 'the last lead stays');
    await call('ada', 'POST', `${at}/members`, { uid: 'ben', role: 'OBSERVER' });
    assert.equal((await call('ben', 'POST', `${at}/logs`, { kind: 'NOTE', text: 'hello' })).status, 403);
    await call('ada', 'POST', `${at}/members`, { uid: 'ben', remove: true });
    assert.equal((await call('ben', 'GET', at)).status, 404);
    assert.equal((await call('ben', 'POST', '/projects/join', { code: p.inviteCode })).status, 404, 'the old code died with the removal');
    assert.equal((await call('ben', 'GET', '/projects')).body.projects.length, 0);
    await call('ada', 'POST', `${at}/logs`, { kind: 'NOTE', text: 'private thought' });
    await call('ada', 'POST', `${at}/visibility`, { public: true });
    const open = (await call(null, 'GET', at)).body.project;
    assert.equal(open.logs.length, 0); assert.ok(!JSON.stringify(open).includes('"uid"')); assert.equal(open.inviteCode, undefined);
    assert.equal(await firstBreak(open.ledger), -1);
    assert.equal((await call(null, 'GET', '/projects/public')).body.projects.length, 1);
    assert.ok(db.size > 0);
  });
});
test('instrument readings are chained on arrival; a wrong key, future time or edited batch is caught', async () => {
  await withApi(async (call, { db, clock }) => {
    const p = await start(call), at = `/projects/${p.id}`;
    assert.equal((await call('ada', 'POST', `${at}/plan`, plan)).body.project.plans[0].beforeData, true);
    const { sourceId: s, key } = await device(call, p.id);
    assert.match(key, /^msk_/);
    assert.ok(![...db.values()].some(d => JSON.stringify(d).includes(key)), 'the key itself is never stored');
    const send = async (readings: object[], k = key) => call(null, 'POST', `/ingest/${s}`, { readings, k });
    assert.equal((await send([{ v: 1 }])).status, 401);
    const base = async (readings: unknown, k = key) => rawIngest(call, s, k, readings);
    assert.equal((await base([{ v: 1 }], 'msk_wrong')).status, 401);
    assert.equal((await base([{ v: '1' }])).status, 400);
    assert.equal((await base([{ v: 1, t: clock.t + 9e6 }])).status, 400);
    for (let i = 0; i < 4; i++) { clock.t += 60_000; assert.equal((await base([{ v: 400 + i }, { v: 401 + i, t: clock.t - 7_200_000 }])).status, 200); }
    assert.equal((await call('eve', 'GET', `${at}/sources/${s}/batches`)).status, 404);
    const got = (await call('ada', 'GET', `${at}/sources/${s}/batches`)).body;
    assert.equal(got.source.count, 8); assert.equal(got.source.late, 4); assert.equal(got.source.last, 403); assert.equal(got.source.keyHash, undefined);
    assert.equal(await firstBadBatch(got.batches), -1);
    got.batches[2].readings[0].v = 999;
    assert.equal(await firstBadBatch(got.batches), 2);
    const p2 = (await call('ada', 'POST', `${at}/plan`, { ...plan, why: 'Added a second thermocouple' })).body.project;
    assert.equal(p2.plans[1].beforeData, false, 'a plan changed after data says so');
    assert.equal((await call('ada', 'POST', `${at}/sources/${s}/stop`, {})).status, 200);
    assert.equal((await base([{ v: 1 }])).status, 409);
  }, {}, { });
});
test('a figure can be made again from its sealed readings and matches exactly', async () => {
  await withApi(async call => {
    const p = await start(call), at = `/projects/${p.id}`, s = (await call('ada', 'POST', `${at}/sources`, { kind: 'HAND', name: 'Crack length', unit: 'mm' })).body.sourceId;
    await call('ada', 'POST', `${at}/sources/${s}/readings`, { readings: Array.from({ length: 40 }, (_, i) => ({ t: 1_799_000_000_000 + i * 3_600_000, v: i === 9 ? 900 : 2 + i * 0.5 })) });
    const f = (await call('ada', 'POST', `${at}/figures`, { title: 'Crack length', sourceId: s, drop: 'OUTLIERS', smooth: 1 })).body.project.figures[0];
    assert.equal(f.result.dropped, 1); assert.ok(Math.abs(f.result.slope - 0.5) < 1e-6);
    const b = (await call('ada', 'GET', `${at}/sources/${s}/batches`)).body.batches;
    assert.equal(await figureDigest({ ...f, result: runRecipe(b.flatMap((x: any) => x.readings), f.recipe) }), f.digest);
    assert.notEqual(await figureDigest({ ...f, result: { ...f.result, mean: 1 } }), f.digest);
  });
});
test('a public feed adds only readings it has not seen, and its values come from the server', async () => {
  let rows = [{ t: 1_799_999_000_000, v: 3.1 }];
  await withApi(async (call, { clock }) => {
    const p = await start(call), at = `/projects/${p.id}`;
    assert.equal((await call('ada', 'POST', `${at}/sources`, { kind: 'FEED', name: 'River', feed: 'USGS', site: '01646500&x=1', measure: '00065' })).status, 400);
    const made = (await call('ada', 'POST', `${at}/sources`, { kind: 'FEED', name: 'River', feed: 'USGS', site: '01646500', measure: '00065' })).body, s = made.sourceId;
    assert.equal(made.project.sources.find((x: any) => x.id === s).count, 1, 'connecting keeps the readings it fetched');
    clock.t += 120_000;
    assert.equal((await call('ada', 'POST', `${at}/sources/${s}/pull`, {})).body.added, 0, 'nothing new, nothing added');
    rows = [...rows, { t: 1_799_999_900_000, v: 3.2 }]; clock.t += 120_000;
    assert.equal((await call('ada', 'POST', `${at}/sources/${s}/pull`, {})).body.added, 1);
    assert.equal((await call('ada', 'POST', `${at}/sources/${s}/readings`, { readings: [{ v: 9 }] })).status, 409, 'nobody can type into a feed');
  }, {}, { feed: async () => ({ unit: 'ft', readings: rows }) });
});
test('requests match on stated skills; offers stay private, answers to questions do not', async () => {
  await withApi(async call => {
    const prof = (o: object) => ({ headline: 'Researcher', disciplines: ['engineering'], skills: ['Fracture mechanics'], helps: ['REVIEWER'], open: true, ...o });
    const p = await start(call); await call('ben', 'POST', '/projects/join', { code: p.inviteCode });
    for (const [who, o] of [['ben', {}], ['cy', {}], ['dee', { open: false }], ['fay', { helps: ['DATA'] }]] as const) await call(who, 'POST', '/profile', prof(o));
    const q = (await call('ada', 'POST', '/requests', { kind: 'REVIEWER', discipline: 'engineering', title: 'Review our plan', detail: 'Two pages on fatigue testing.', skills: ['fracture'], projectId: p.id })).body.request;
    assert.equal(q.projectTitle, undefined, 'a private project is not named');
    const m = (await call('ada', 'GET', `/requests/${q.id}/matches`)).body.people;
    assert.deepEqual(m.map((x: any) => x.uid), ['cy']); assert.deepEqual(m[0].reasons, ['Works in this field', 'Knows Fracture mechanics']);
    assert.equal((await call('cy', 'GET', `/requests/${q.id}/matches`)).status, 404);
    await call('cy', 'POST', `/requests/${q.id}/answers`, { text: 'Happy to help next week.' });
    const seen = async (w: string | null) => (await call(w, 'GET', '/requests')).body.requests.find((x: any) => x.id === q.id);
    assert.equal((await seen('eve')).answers.length, 0); assert.equal((await seen('eve')).answerCount, 1); assert.equal((await seen('ada')).answers.length, 1);
    assert.ok(!JSON.stringify(await seen('eve')).includes('uid'));
    const ask = (await call('eve', 'POST', '/requests', { kind: 'QUESTION', discipline: 'engineering', title: 'Why does steel crack?', detail: 'It is stronger than ice, so why?' })).body.request;
    await call('cy', 'POST', `/requests/${ask.id}/answers`, { text: 'Ice expands and pushes water into small cracks.' });
    assert.equal((await call(null, 'GET', '/requests?kind=QUESTION')).body.requests[0].answers.length, 1);
    assert.equal(fit({ uid: 'x', name: 'x', headline: '', place: '', disciplines: ['physics'], skills: [], helps: ['REVIEWER'], open: 'YES', at: 0 }, { kind: 'REVIEWER', discipline: 'engineering', skills: [] }), null);
  });
});
async function rawIngest(call: Call, s: string, key: string, readings: unknown) { return call(null, 'POST', `/ingest/${s}`, { readings }, { 'X-Museion-Key': key }); }

test('project tasks are Plan tasks: one copy, seen in Plan, on Today and in the Tutto document', async () => {
  const plan = memoryPlan(), see = (uid: string) => loadPlanState(uid, plan.store, plan.orgs), told: any[] = [];
  await withApi(async call => {
    const p = await start(call), join = (who: string) => call(who, 'POST', '/projects/join', { code: p.inviteCode });
    await join('ben'); await join('cy');
    assert.equal((await call('ben', 'POST', `/projects/${p.id}/tasks`, { text: 'Calibrate gauge 3', who: 'Dr cy', due: '2027-02-01' })).status, 200);
    assert.deepEqual(told, [['cy', 'Dr ben']]);
    const cy = await see('cy'), t = cy.tasks[0];
    assert.equal(cy.projects[0].name, 'Bridge decks'); assert.deepEqual(t.assigneeUids, ['cy']); assert.equal(t.dueDate, '2027-02-01');
    assert.equal((await see('stranger')).tasks.length, 0);
    assert.match(JSON.stringify(buildPlanTelaDoc(cy.projects[0], cy.tasks, 'cy')), /Calibrate gauge 3/);
    plan.rows.set(`planTasks/${t.id}`, { ...t, status: 'doing', updatedAt: t.updatedAt + 5 }); // moved in Plan
    assert.equal((await call('ada', 'GET', `/projects/${p.id}`)).body.project.tasks[0].status, 'doing');
    const done = await call('ada', 'POST', `/projects/${p.id}/tasks`, { id: t.id, done: true });
    assert.equal(done.body.project.tasks[0].done, true); assert.equal((await see('cy')).tasks[0].status, 'done');
    // looking only
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'ben', role: 'OBSERVER' });
    assert.equal((await see('ben')).projects[0].members.find(m => m.uid === 'ben')!.role, 'viewer');
    assert.equal((await call('ben', 'POST', `/projects/${p.id}/tasks`, { text: 'Not allowed' })).status, 403);
    // someone removed sees nothing, even a task that was theirs
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'cy', remove: true });
    const gone = await see('cy'); assert.equal(gone.tasks.length + gone.projects.length, 0);
    // a second lead takes over, and the first leaves: the plan moves with its tasks
    await call('ada', 'POST', `/projects/${p.id}/members`, { uid: 'ben', role: 'LEAD' });
    await call('ben', 'POST', `/projects/${p.id}/members`, { uid: 'ada', remove: true });
    assert.equal((await see('ada')).tasks.length, 0); assert.equal((await see('ben')).tasks.length, 1);
    assert.equal((await call('ben', 'POST', `/projects/${p.id}/tasks`, { id: t.id, remove: true })).body.project.tasks.length, 0);
    // tasks stay out of the public view
    await call('ben', 'POST', `/projects/${p.id}/tasks`, { text: 'Private work' }); await call('ben', 'POST', `/projects/${p.id}/visibility`, { public: true });
    assert.deepEqual((await call(null, 'GET', `/projects/${p.id}`)).body.project.tasks, []);
  }, {}, { plan: { ...plan, tell: async (a, by) => { told.push(...a.map(x => [x.toUid, by])); } } });
});
test('a project still opens and works when Plan is down', async () => {
  const kit = memoryPlan(), down = async (): Promise<never> => { throw new Error('down'); };
  await withApi(async call => {
    const p = await start(call); assert.equal(p.tasks, null);
    assert.equal((await call('ada', 'POST', `/projects/${p.id}/plan`, plan)).status, 200);
    assert.equal((await call('ada', 'POST', `/projects/${p.id}/tasks`, { text: 'Later' })).status, 503);
  }, {}, { plan: { ...kit, store: { ...kit.store, get: down, query: down } } });
});
