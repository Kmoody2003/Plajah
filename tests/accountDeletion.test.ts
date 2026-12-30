// Run: npx tsx --test tests/accountDeletion.test.ts     Everything here runs against tests/accountDeletionFake.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeletionJob, GONE, WAIT_MS, withoutPerson } from '../services/accountDeletion/job';
import { isListed, visibilityOf } from '../services/visibility';
import { fakeWorld } from './accountDeletionFake';

const ANA = 'anaUid000000000000000000001', BEN = 'benUid000000000000000000002';
const everything = () => fakeWorld({
  prod: {
    [`users/${ANA}`]: { displayName: 'Ana', email: 'ana@example.com', isPrivate: false },
    [`users/${ANA}/ora_entries/e1`]: { text: 'private' },
    [`users/${ANA}/muse_sessions/m1/messages/x`]: { text: 'deep' },
    [`users/${ANA}/contentLicenses/album_benAlbum`]: { contentId: 'benAlbum' },
    [`users/${BEN}`]: { displayName: 'Ben' },
    [`users/${BEN}/contentLicenses/album_oldSold`]: { contentId: 'oldSold' },
    'posts/p1': { authorId: ANA, text: 'mine', image: `file:posts/${ANA}/a.jpg` }, 'posts/p1/comments/c1': { uid: BEN, text: 'nice' },
    'posts/p2': { authorId: BEN, text: 'his', likedBy: [ANA] }, 'posts/p2/comments/c2': { uid: ANA, text: 'hello', pic: `file:posts/${ANA}/c.jpg` }, 'posts/p2/comments/c3': { uid: BEN, text: 'reply' },
    'albums/free': { ownerId: ANA, title: 'Free', cover: `file:albums/${ANA}/free.jpg` },
    'albums/sold': { ownerId: ANA, title: 'Sold', cover: `file:albums/${ANA}/sold.jpg`, film: '11111111-1111-4111-8111-111111111111' },
    'albums/oldSold': { ownerId: ANA, title: 'Old', tracks: [{ id: 't1' }] },
    'albums/benAlbum': { ownerId: BEN, title: 'Ben' },
    'licenseLedger/album__sold_1': { workId: 'sold', subjectUid: BEN }, 'licenseLedger/album__free_1': { workId: 'free', subjectUid: ANA },
    'purchases/x': { userId: ANA, priceCents: 500 },
    'chat_rooms/r': { participants: [ANA, BEN] }, 'chat_rooms/r/messages/1': { senderId: ANA, senderName: 'Ana', text: 'secret', type: 'TEXT' }, 'chat_rooms/r/messages/2': { senderId: BEN, text: 'his words' },
    'fabula_projects/solo': { ownerId: ANA }, 'fabula_projects/duo': { ownerId: ANA, title: 'Ours' },
    'debates/d': { challengerId: BEN, defenderId: ANA, challengerName: 'Ben', defenderName: 'Ana', topic: 't' },
    'museionTeam/m_a': { id: 'm', uid: ANA, role: 'LEAD', title: 'Lake study' }, 'museionProjects/m': { members: [{ uid: ANA, role: 'LEAD' }, { uid: BEN, role: 'LEAD' }], ledger: [{ by: 'Ana', hash: 'h' }] }, 'museionWork/h': { uid: ANA, hash: 'h' },
    [`museionProfiles/${ANA}`]: { uid: ANA, name: 'Ana' },
    'content_reports/z': { reporterId: BEN, ownerId: ANA },
    'follows/f': { followerId: BEN, followingId: ANA }, 'follows/g': { followerId: BEN, followingId: 'someone' },
    'loginIssues/l': { email: 'ana@example.com' },
  },
  ops: {
    'coedit/duo': { ownerId: ANA, memberIds: [ANA, BEN], members: { [ANA]: 'owner', [BEN]: 'editor' } }, 'coedit/solo': { ownerId: ANA, memberIds: [ANA], members: { [ANA]: 'owner' } }, 'coedit/solo/ops/1': { u: ANA },
    'orgAssets/a': { scopeKind: 'user', scopeId: ANA, storagePath: `b2:hq/user/${ANA}/a/v1` }, 'hqAssetVersions/v': { assetId: 'a', storagePath: `b2:hq/user/${ANA}/a/v0` },
    'orgAssets/church': { scopeKind: 'org', scopeId: 'org1', uploadedByUid: BEN }, 'chmsPeople/c': { linkedUid: ANA, orgId: 'org1' },
    'evites/e': { ownerUid: ANA }, 'evite_rsvps/r1': { inviteId: 'e', name: 'Guest', email: 'guest@example.com' }, 'evite_rsvps/r2': { inviteId: 'other', name: 'Guest' },
    'hostedVideos/11111111-1111-4111-8111-111111111111': { ownerUid: ANA }, 'hostedVideos/22222222-2222-4222-8222-222222222222': { ownerUid: ANA },
    'gameSaves/s': { uid: ANA }, 'photoSalons/s1/entries/x': { ownerId: ANA }, 'filmProductions/f/entries/1': { ownerId: ANA, amount: 5 },
  },
  files: [`posts/${ANA}/a.jpg`, `posts/${ANA}/c.jpg`, `albums/${ANA}/free.jpg`, `albums/${ANA}/sold.jpg`, `users/${ANA}/me.jpg`, `users/${BEN}/me.jpg`, `posts/${BEN}/b.jpg`],
  subs: [{ id: 'own', payer: ANA }, { id: 'fan', payer: BEN, to: ANA }, { id: 'already', payer: ANA, ending: true }, { id: 'other', payer: BEN }],
});
const start = async (w = everything()) => { w.world.signIns.add(ANA).add(BEN); const job = createDeletionJob(w.deps), r = await job.ask(ANA, 'ana@example.com', true); return { ...w, job, r }; };
const until = async (job: ReturnType<typeof createDeletionJob>, world: { clock: number }, stop: string[], budget?: number) => { for (let i = 0; i < 2000; i++) { const s = await job.tick(ANA, budget); if (stop.includes(s)) return s; world.clock += 200_000; } throw new Error('never got there'); };
const snap = (w: ReturnType<typeof fakeWorld>['world']) => JSON.stringify([[...w.dbs.prod].sort(), [...w.dbs.ops].sort(), [...w.files].sort(), w.subs].map(x => x));
const finish = async (x: Awaited<ReturnType<typeof start>>, budget?: number) => { await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS; return until(x.job, x.world, ['DONE', 'NEEDS_STAFF'], budget); };

test('asking hides public work, stops renewals and deletes nothing', async () => {
  const x = await start(), rows = x.world.dbs.prod.size + x.world.dbs.ops.size;
  assert.equal(x.r.request?.runAt, x.world.clock + WAIT_MS);
  assert.equal(await x.job.tick(ANA), 'WAITING');
  const p = x.world.dbs.prod;
  assert.ok(!p.has('posts/p1') && p.has('accountHeld_posts/p1') && p.has('posts/p2'));
  assert.ok(p.has('albums/sold'), 'buyers keep what they bought during the wait');
  assert.equal(p.get(`users/${ANA}`)!.isPrivate, true);
  assert.equal(x.world.dbs.prod.size + x.world.dbs.ops.size, rows);
  assert.equal(x.world.files.size, 7);
  assert.deepEqual(x.world.subs.map(s => !!s.ending), [true, true, true, false]);
  assert.equal(await x.job.tick(ANA), 'WAITING');
});

test('cancelling puts everything back exactly as it was', async () => {
  for (const ticks of [0, 1, 3]) {
    const w = everything(), before = snap(w.world), x = await start(w);
    for (let i = 0; i < ticks; i++) await x.job.tick(ANA, 4);
    assert.equal(await x.job.cancel(ANA), true);
    assert.equal(await until(x.job, x.world, ['CANCELLED'], 5), 'CANCELLED');
    assert.equal(snap(x.world), before, `after ${ticks} ticks`);
    assert.deepEqual([x.world.requests.size, x.world.mails.map(m => m.kind)], [0, ['ASKED', 'CANCELLED']]);
  }
});

test('after the wait, everything that is theirs is gone and nothing else is touched', async () => {
  const x = await start();
  assert.equal(await finish(x), 'DONE', x.world.staff.join());
  const p = x.world.dbs.prod, o = x.world.dbs.ops, has = (k: string) => p.has(k) || o.has(k);
  for (const k of [`users/${ANA}`, `users/${ANA}/ora_entries/e1`, `users/${ANA}/muse_sessions/m1/messages/x`, 'posts/p1', 'accountHeld_posts/p1', 'posts/p1/comments/c1', 'posts/p2/comments/c2', 'albums/free', 'fabula_projects/solo', 'coedit/solo', 'coedit/solo/ops/1',
    'orgAssets/a', 'hqAssetVersions/v', 'evites/e', 'evite_rsvps/r1', 'gameSaves/s', 'photoSalons/s1/entries/x', 'follows/f', 'loginIssues/l', `museionProfiles/${ANA}`]) assert.ok(!has(k), `${k} should be gone`);
  for (const k of [`users/${BEN}`, 'posts/p2', 'posts/p2/comments/c3', 'albums/benAlbum', 'albums/sold', 'albums/oldSold', 'chat_rooms/r/messages/2', 'fabula_projects/duo', 'coedit/duo', 'purchases/x', 'content_reports/z', 'follows/g', 'orgAssets/church', 'chmsPeople/c', 'evite_rsvps/r2', 'filmProductions/f/entries/1'])
    assert.ok(has(k), `${k} should stay`);
  assert.deepEqual([...x.world.files].sort(), [`albums/${ANA}/sold.jpg`, `posts/${BEN}/b.jpg`, `users/${BEN}/me.jpg`]);
  assert.deepEqual(x.world.films, ['22222222-2222-4222-8222-222222222222'], 'the film a buyer still needs stays');
  assert.deepEqual(x.world.vault.sort(), [`hq/user/${ANA}/a/v0`, `hq/user/${ANA}/a/v1`]);
  const sold = p.get('albums/sold')!;
  assert.deepEqual([sold.visibility, sold.isPrivate, visibilityOf(sold), isListed(sold)], ['UNLISTED', false, 'UNLISTED', false], 'buyers can open it, nobody can browse to it');
  assert.deepEqual([x.world.retired, x.world.signIns.has(ANA), x.world.signIns.has(BEN)], [[ANA], false, true]);
  assert.deepEqual(x.world.subs.map(s => !!s.ended), [true, false, true, false]);
});

test('other people keep their chats, debates and shared projects', async () => {
  const x = await start(); await finish(x);
  const p = x.world.dbs.prod, m = p.get('chat_rooms/r/messages/1')!;
  assert.deepEqual([m.text, m.senderId, m.senderName, typeof m.deletedAt], [undefined, GONE, 'Deleted account', 'number']);
  assert.deepEqual(p.get('chat_rooms/r')!.participants, [BEN]);
  const d = p.get('debates/d')!;
  assert.deepEqual([d.challengerId, d.challengerName, d.defenderId, d.defenderName], [BEN, 'Ben', GONE, 'Deleted account']);
  assert.deepEqual(x.world.dbs.ops.get('coedit/duo'), { ownerId: ANA, memberIds: [BEN], members: { [BEN]: 'editor' } });
  assert.deepEqual(p.get('fabula_projects/duo'), { ownerId: ANA, title: 'Ours' });
});

test('Museion projects, work and credit are byte for byte the same', async () => {
  const w = everything(), keep = (x: typeof w) => JSON.stringify([...x.world.dbs.prod].filter(([k]) => /^museion(Team|Projects|Work)\//.test(k)));
  const before = keep(w), x = await start(w); await finish(x);
  assert.equal(keep(w), before);
  assert.equal(x.world.staff.length, 0);
});

test('people inside shared records are taken out, and everyone else in them is left alone', async () => {
  const w = everything(), p = w.world.dbs.prod;
  p.set('gamerChat/party_1', { scope: 'party_1', lines: [{ id: '1', uid: ANA, name: 'Ana', text: 'secret' }, { id: '2', uid: BEN, name: 'Ben', text: 'hi' }], rate: { [ANA]: [1], [BEN]: [2] } });
  p.set('gamerParties/1', { leader: ANA, status: 'open', members: [{ uid: ANA, name: 'Ana' }, { uid: BEN, name: 'Ben' }], invites: [{ uid: 'x', by: ANA, at: 1 }], teams: { [ANA]: 0 }, match: { seats: [ANA, BEN] } });
  p.set('gamerTourneys/t', { createdBy: ANA, entrants: [{ uid: ANA, name: 'Ana', seed: 1 }, { uid: BEN, name: 'Ben', seed: 2 }], pairings: [{ a: ANA, b: BEN, result: 'b' }] });
  // As the station's store really saves it: one packed text.
  p.set('fastWatch/' + BEN, { owner: 'watch', json: JSON.stringify({ name: 'Ben TV', people: [{ id: ANA, name: 'Ana', phone: '555' }, { id: BEN, name: 'Ben', phone: '777' }], open: [{ told: [{ who: ANA, name: 'Ana', at: 1 }] }] }) });
  p.set('fastWatch/' + ANA, { owner: 'watch', json: JSON.stringify({ name: 'Ana TV', people: [] }) });
  p.set('evites/hers', { ownerUid: ANA, json: '{}' }); p.set('evites/his', { ownerUid: BEN, json: JSON.stringify({ title: 'Party', coHostUids: [ANA], ownerUid: BEN }) });
  p.set('gamerParties/2', { leader: BEN, members: [{ uid: BEN, name: 'Ben' }] });
  const other = JSON.stringify(p.get('gamerParties/2')), x = await start(w);
  assert.equal(await finish(x), 'DONE', x.world.staff.join());
  for (const k of ['gamerChat/party_1', 'gamerParties/1', 'gamerTourneys/t', 'fastWatch/' + BEN]) { const t = JSON.stringify(p.get(k)); assert.ok(!t.includes(ANA) && !/"Ana\\?"|secret|555/.test(t), t); assert.ok(t.includes(BEN)); }
  assert.deepEqual(p.get('gamerChat/party_1')!.lines, [{ id: '2', uid: BEN, name: 'Ben', text: 'hi' }]);
  assert.equal(p.get('gamerParties/1')!.leader, BEN);
  const t = p.get('gamerTourneys/t')!;
  assert.ok(t.entrants.length === 2 && t.entrants[0].uid === t.pairings[0].a && t.entrants[0].name === 'Deleted account' && t.pairings[0].b === BEN, 'the results still add up');
  assert.ok(!p.has('fastWatch/' + ANA) && JSON.parse(p.get('fastWatch/' + BEN)!.json).people[0].phone === '777');
  assert.ok(!p.has('evites/hers') && !p.get('evites/his')!.json.includes(ANA) && JSON.parse(p.get('evites/his')!.json).title === 'Party');
  assert.equal(JSON.stringify(p.get('gamerParties/2')), other);
  assert.equal(withoutPerson({ leader: ANA, status: 'open', members: [{ uid: ANA }] }, ANA, 'g').status, 'closed');
});

// Field names copied from live records on 2026-12-30: each of these was missed by an earlier rule.
test('planner tasks, likes, error reports, stream chat and poll votes are found where they really are', async () => {
  const w = everything(), p = w.world.dbs.prod, put = (o: Record<string, any>) => { for (const [k, v] of Object.entries(o)) p.set(k, v); };
  put({
    'planTasks/mine': { ownerUid: ANA, assigneeUids: [], title: 'Mine' }, 'planTasks/given': { ownerUid: ANA, assigneeUids: [BEN], title: 'For Ben' },
    'planTasks/his': { ownerUid: BEN, assigneeUids: [ANA, BEN], cheerUids: [ANA], people: [{ uid: ANA, name: 'Ana' }], title: 'Ben asked' },
    'errorReports/1': { userId: ANA, message: 'x' }, 'errorReports/2': { userEmail: 'ana@example.com' }, 'errorReports/3': { userId: BEN },
    'mailing_lists/l': { artistId: BEN, subscriberEmail: 'ana@example.com' },
    'streams/s': { ownerUid: BEN }, 'streams/s/chat/1': { uid: ANA, text: 'hey' }, 'streams/s/chat/2': { uid: BEN, text: 'yo' },
    'livePolls/q': { question: '?' }, [`livePolls/q/votes/${ANA}`]: { uid: ANA, choice: 1 },
    'tvPairings/A': { uid: ANA, customToken: 't' }, 'games/g': { ownerId: ANA }, 'musicIntel/m': { ownerId: ANA },
    'platform_media/b': { createdBy: ANA, title: 'Bumper' }, 'video_chats/v': { participants: [{ uid: ANA, displayName: 'Ana', photoURL: 'pic-of-her' }, { uid: BEN, displayName: 'Ben' }] },
    'world_lore/mine': { creatorId: ANA, worldId: 'w' }, 'world_lore/his': { ownerId: BEN, worldId: 'w' },
  });
  const x = await start(w);
  assert.equal(await finish(x), 'DONE', x.world.staff.join());
  for (const k of ['planTasks/mine', 'errorReports/1', 'errorReports/2', 'mailing_lists/l', 'streams/s/chat/1', `livePolls/q/votes/${ANA}`, 'tvPairings/A', 'games/g', 'musicIntel/m', 'world_lore/mine']) assert.ok(!p.has(k), k);
  for (const k of ['planTasks/given', 'planTasks/his', 'errorReports/3', 'streams/s/chat/2', 'livePolls/q', 'world_lore/his', 'platform_media/b']) assert.ok(p.has(k), k);
  for (const k of ['planTasks/his', 'platform_media/b', 'video_chats/v', 'posts/p2']) assert.ok(!/anaUid|"Ana"|pic-of-her/.test(JSON.stringify(p.get(k))), k);
  assert.ok(p.get('posts/p2')!.likedBy.length === 1 && p.get('posts/p2')!.text === 'his', 'the like still counts, without a name');
});

test('a Plajah ID is closed but its number and sealed history stay', async () => {
  const w = everything(), p = w.world.dbs.prod;
  p.set(`loginIndex/${ANA}`, { plajahId: 'PJ1' }); p.set('identities/PJ1', { status: 'active', primaryUid: ANA, headHash: 'h' }); p.set(`identities/PJ1/logins/${ANA}`, { uid: ANA }); p.set('identities/PJ1/history/0', { seq: 0, hash: 'h' });
  const x = await start(w); assert.equal(await finish(x), 'DONE', x.world.staff.join());
  const { closedAt, ...id } = p.get('identities/PJ1')!;
  assert.deepEqual(id, { status: 'closed', headHash: 'h' }); assert.ok(closedAt);
  assert.ok(!p.has(`loginIndex/${ANA}`) && !p.has(`identities/PJ1/logins/${ANA}`) && p.has('identities/PJ1/history/0'));
});

test('Drive files, sends and shares go; an organisation’s Drive and replies to other people stay', async () => {
  const w = everything(), p = w.world.dbs.prod;
  p.set('driveFiles/f', { ownerKey: `u_${ANA}`, key: `drive/u/${ANA}/f/v1` }); p.set('driveFiles/o', { ownerKey: 'o_org1', key: 'drive/o/org1/o/v1', uploadedBy: ANA });
  p.set('driveTransfers/t1', { ownerUid: ANA, files: [{ key: 'transfers/30d/t1/a' }, { key: 'transfers/30d/someoneElse/b' }] }); p.set(`driveUsage/u_${ANA}`, { liveBytes: 1 });
  p.set('ap_replies/r', { actorKey: `u_${ANA}`, postId: 'p1' }); p.set('ap_replies/s', { actorKey: `u_${BEN}`, postId: 'p2' }); p.set('ap_reactions/like__p1__x', { postId: 'p1' }); p.set('ap_reactions/like__p2__x', { postId: 'p2' });
  const x = await start(w); assert.equal(await finish(x), 'DONE', x.world.staff.join());
  for (const k of ['driveFiles/f', 'driveTransfers/t1', `driveUsage/u_${ANA}`, 'ap_replies/r', 'ap_reactions/like__p1__x']) assert.ok(!p.has(k), k);
  for (const k of ['driveFiles/o', 'ap_replies/s', 'ap_reactions/like__p2__x']) assert.ok(p.has(k), k);
  assert.ok(x.world.vault.includes(`drive/u/${ANA}/f/v1`) && x.world.vault.includes('transfers/30d/t1/a'));
  assert.ok(!x.world.vault.some(k => /someoneElse|org1/.test(k)));
});

test('pictures inside a sold book or a shared project are kept', async () => {
  const w = everything(), p = w.world.dbs.prod;
  p.set('albums/sold/telaVersions/v1', { bundleJson: `file:users/${ANA}/page.jpg` }); w.world.dbs.ops.set('coedit/duo/ops/1', { pic: `file:fabula/${ANA}/scene.jpg` });
  for (const f of [`users/${ANA}/page.jpg`, `fabula/${ANA}/scene.jpg`, `fabula/${ANA}/draft.jpg`]) w.world.files.add(f);
  const x = await start(w); assert.equal(await finish(x), 'DONE', x.world.staff.join());
  assert.ok(x.world.files.has(`users/${ANA}/page.jpg`) && x.world.files.has(`fabula/${ANA}/scene.jpg`) && !x.world.files.has(`fabula/${ANA}/draft.jpg`));
});

test('the receipt names nobody', async () => {
  const x = await start(); await finish(x);
  const [r] = x.world.receipts.values(), text = JSON.stringify(r);
  for (const s of [ANA, 'Ana', 'ana@example.com', BEN]) assert.ok(!text.includes(s), s);
  assert.ok(r.counts.posts === 1 && r.finishedAt > r.askedAt && r.keptBecause.length > 3);
  assert.deepEqual(x.world.mails.map(m => m.kind), ['ASKED', 'DONE']);
  assert.equal(x.world.requests.size, 0);
});

test('a crash at any point only delays it, and the result is the same', async () => {
  const good = await start(); await finish(good); const want = snap(good.world);
  const noTimes = (s: string) => s.replace(/"deletedAt":\d+/g, '').replace(/gone-code-\d+/g, 'gone');
  for (let at = 1; at < 400; at += 7) {
    const x = await start(); await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS;
    x.world.calls = 0; x.world.failAfter = at; await x.job.tick(ANA); x.world.failAfter = Infinity; x.world.clock += 200_000;
    assert.equal(await until(x.job, x.world, ['DONE', 'NEEDS_STAFF']), 'DONE', `crash at ${at}: ${x.world.staff}`);
    assert.equal(noTimes(snap(x.world)), noTimes(want), `crash at ${at}`);
  }
});

test('a server that dies holding the job is replaced once its hold runs out', async () => {
  const x = await start(); await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS; await x.job.tick(ANA, 20);
  x.world.requests.get(ANA)!.data.lease = x.world.clock + 600_000;
  assert.equal(await x.job.tick(ANA), 'BUSY');
  assert.equal(await until(x.job, x.world, ['DONE', 'NEEDS_STAFF']), 'DONE');
});

test('tiny steps give the same result', async () => {
  const a = await start(), b = await start(); await finish(a); assert.equal(await finish(b, 3), 'DONE');
  const f = (s: string) => s.replace(/"deletedAt":\d+/g, '').replace(/gone-code-\d+/g, 'gone');
  assert.equal(f(snap(b.world)), f(snap(a.world)));
});

test('a search that keeps failing never counts as finished', async () => {
  const x = await start(); await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS;
  x.world.failOn = (op, where) => op === 'find' && where === 'gameSaves';
  assert.equal(await until(x.job, x.world, ['DONE', 'NEEDS_STAFF']), 'NEEDS_STAFF');
  assert.ok(x.world.signIns.has(ANA) && x.world.receipts.size === 0 && x.world.staff.length === 1);
});

test('a kind of record nobody wrote a rule for stops it before anything is deleted', async () => {
  const w = everything(); w.world.dbs.ops.set('brandNewFeature/1', { uid: ANA });
  const x = await start(w), n = x.world.files.size;
  assert.equal(await finish(x), 'NEEDS_STAFF');
  assert.match(x.world.staff[0], /ops:brandNewFeature/);
  assert.ok(x.world.files.size === n && x.world.dbs.prod.has(`users/${ANA}`));
});

test('the last check finds the person under a field the rules did not expect', async () => {
  const w = everything(); w.world.dbs.prod.set('playlists/odd', { ownerId: 'x', creatorUid: ANA });
  const x = await start(w);
  assert.equal(await finish(x), 'NEEDS_STAFF');
  assert.match(x.world.staff[0], /playlists \(creatorUid\): 1/);
  assert.ok(x.world.signIns.has(ANA), 'the sign-in goes last');
});

test('old copies in the wrong database go too', async () => {
  const w = everything(); w.world.dbs.prod.set('gameSaves/old', { uid: ANA });
  const x = await start(w); assert.equal(await finish(x), 'DONE');
  assert.ok(!x.world.dbs.prod.has('gameSaves/old'));
});

test('owners, only leads, parents and children are stopped at the start', async () => {
  const kinds = async (f: (p: Map<string, any>) => void) => { const w = everything(); f(w.world.dbs.prod); const r = await createDeletionJob(w.deps).ask(ANA, '', false); assert.equal(w.world.requests.size, r.blockers.length ? 0 : 1); return r.blockers.map(b => b.kind); };
  assert.deepEqual(await kinds(() => {}), []);
  assert.deepEqual(await kinds(p => p.set('organizations/o', { creatorId: ANA, name: 'Grace' })), ['ORG']);
  assert.deepEqual(await kinds(p => { p.get('museionProjects/m')!.members[1].role = 'MEMBER'; }), ['MUSEION']);
  assert.deepEqual(await kinds(p => { p.get('museionProjects/m')!.members = [{ uid: ANA, role: 'LEAD' }]; }), [], 'a project of one has nobody to hand over to');
  assert.deepEqual(await kinds(p => { p.get(`users/${ANA}`)!.isChild = true; }), ['CHILD']);
  assert.deepEqual(await kinds(p => p.set(`users/${ANA}/private/profile`, { guardianUid: 'mum' })), ['CHILD'], 'kept in the private part of the profile');
  assert.deepEqual(await kinds(p => { p.get(`users/${ANA}`)!.childUids = ['kid']; }), ['PARENT']);
  assert.deepEqual(await kinds(p => p.set(`admins/${ANA}`, { uid: ANA, role: 'owner' })), ['STAFF']);
});

test('once deletion has begun it cannot be cancelled', async () => {
  const x = await start(); await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS;
  assert.equal(await x.job.tick(ANA, 2), 'RUNNING');
  assert.equal(await x.job.cancel(ANA), false);
});

test('the sign-in is locked first, and a late write from a phone that was still signed in goes too', async () => {
  const x = await start(); await until(x.job, x.world, ['WAITING']); x.world.clock += WAIT_MS;
  assert.equal(await x.job.tick(ANA, 5000), 'RUNNING');
  assert.ok(x.world.locked.has(ANA) && !x.world.dbs.prod.has(`users/${ANA}`));
  x.world.dbs.ops.set('gameSaves/late', { uid: ANA }); x.world.dbs.prod.set(`users/${ANA}/settings/late`, { a: 1 });
  assert.equal(await until(x.job, x.world, ['DONE', 'NEEDS_STAFF']), 'DONE');
  assert.ok(!x.world.dbs.ops.has('gameSaves/late') && !x.world.dbs.prod.has(`users/${ANA}/settings/late`));
});

test('two servers at once do not both work on it', async () => {
  const x = await start(), r = await Promise.all([x.job.tick(ANA), x.job.tick(ANA)]);
  assert.deepEqual(r.sort(), ['BUSY', 'WAITING']);
});

test('an address that was never proven is not used to find rows', async () => {
  const w = everything(), job = createDeletionJob(w.deps); await job.ask(ANA, 'ana@example.com', false);
  await until(job, w.world, ['WAITING']); w.world.clock += WAIT_MS; await until(job, w.world, ['DONE']);
  assert.ok(w.world.dbs.prod.has('loginIssues/l'));
});

test('counting changes nothing', async () => {
  const w = everything(), before = snap(w.world), c = await createDeletionJob(w.deps).count(ANA, 'ana@example.com');
  assert.equal(snap(w.world), before);
  assert.deepEqual([c.would['delete posts'], c.would['keep (sold) albums'], c.would['keep (shared) fabula_projects'], c.would['blank chat_rooms/messages'], c.plans, c.unknown], [1, 2, 1, 1, 2, []]);
});
