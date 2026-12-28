// Personal movie locker: watch position, finding a title again, private library + signed links, deleting.
// Run: npx tsx --test tests/personalLocker.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import express from 'express';
import type { AddressInfo } from 'node:net';

import { isInProgress, isRealPosition, resumeTarget, withoutInventedPosition } from '../services/watchPosition';
import { findWatchedTitle, type ResumeSources } from '../services/resumeLookup';
import { bunnyPrivateConfig, bunnyStreamConfig, type BunnyPrivateConfig, type BunnyStreamConfig } from '../services/bunnyStream/core';
import { deleteVideoIfPresent, signedPlayback, tusUploadAuth, verifyWebhook, type BunnyVideo } from '../services/bunnyStream/server';
import { lockerDocFields, lockerGuids, lockerPlaybackPatch, hostedStreamUrl } from '../services/video/playback';
import { bunnyWebhookHandler, createBunnyStreamRouter, finishedLockerPatch, type HostedVideoRecord } from '../routes/bunnyStream';

const GUID = '3f2b8c1e-9a4d-4e6f-b2a1-0c9d8e7f6a5b';
const ENV = {
  BUNNY_STREAM_ENABLED: '1', BUNNY_STREAM_LIBRARY_ID: '111', BUNNY_STREAM_API_KEY: 'shared-key', BUNNY_STREAM_READONLY_KEY: 'shared-ro', BUNNY_STREAM_CDN_HOST: 'vz-shared.b-cdn.net',
  BUNNY_PRIVATE_LIBRARY_ID: '222', BUNNY_PRIVATE_API_KEY: 'private-key', BUNNY_PRIVATE_READONLY_KEY: 'private-ro', BUNNY_PRIVATE_CDN_HOST: 'vz-private.b-cdn.net', BUNNY_PRIVATE_TOKEN_KEY: 'token-key',
};
const SHARED = bunnyStreamConfig(ENV) as BunnyStreamConfig;
const PRIVATE = bunnyPrivateConfig(ENV) as BunnyPrivateConfig;

// ── 1. Position ─────────────────────────────────────────────────────────────

test('position: only numbers from a started player are saved', () => {
  assert.ok(isRealPosition(12, 5400));
  assert.ok(!isRealPosition(0, 5400) && !isRealPosition(12, NaN) && !isRealPosition(12, Infinity) && !isRealPosition(NaN, 10));
});

test('position: resume mid-film; start over when barely begun or at the end', () => {
  assert.equal(resumeTarget(1800, 5400), 1800);
  assert.equal(resumeTarget(3, 5400), 0);
  assert.equal(resumeTarget(5390, 5400), 0);
  assert.equal(resumeTarget(1800, NaN), 0);
});

test('position: the old invented 60 of 5400 is read as "opened", real entries are untouched', () => {
  const fake = withoutInventedPosition({ positionSec: 60, durationSec: 5400 });
  assert.deepEqual(fake, { positionSec: 0, durationSec: 0, positionUnknown: true });
  assert.ok(isInProgress(fake), 'still findable in Continue Watching');
  const real = { positionSec: 60, durationSec: 5400.3 };
  assert.equal(withoutInventedPosition(real), real);
  assert.ok(!isInProgress({ positionSec: 5300, durationSec: 5400, completed: true }));
});

// ── 2. Finding the title again ──────────────────────────────────────────────

const sources = (hit: Partial<Record<keyof ResumeSources, any>>, asked: string[] = []): ResumeSources => {
  const f = (k: keyof ResumeSources) => async (id: string) => { asked.push(`${k}:${id}`); if (hit[k] instanceof Error) throw hit[k]; return hit[k] ?? null; };
  return { personal: f('personal'), video: f('video'), album: f('album'), archive: f('archive') };
};

test('resume lookup: a locker id is found in the locker, and never asked for in public collections', async () => {
  const asked: string[] = [];
  assert.deepEqual(await findWatchedTitle('pvid_abc', sources({ personal: { id: 'pvid_abc' } }, asked)), { kind: 'ITEM', item: { id: 'pvid_abc' } });
  assert.equal(await findWatchedTitle('pvid_gone', sources({ video: { id: 'x' } }, asked)), null);
  assert.deepEqual(asked, ['personal:pvid_abc', 'personal:pvid_gone']);
});

test('resume lookup: videos, then albums, then the archive; one failing source does not stop it', async () => {
  assert.equal((await findWatchedTitle('vid_1-main', sources({ video: { id: 'vid_1' } })))!.kind, 'ITEM');
  assert.deepEqual(await findWatchedTitle('a1', sources({ video: new Error('denied'), album: { id: 'a1' } })), { kind: 'ITEM', item: { id: 'a1' } });
  assert.equal((await findWatchedTitle('arch', sources({ archive: { identifier: 'arch' } })))!.kind, 'ARCHIVE');
});

// ── 3 + 5. Config, signing, stored fields ───────────────────────────────────

test('private config: complete and separate from the shared library, or off', () => {
  assert.equal(PRIVATE.libraryId, '222');
  assert.equal(PRIVATE.tokenKey, 'token-key');
  assert.equal(bunnyPrivateConfig({ ...ENV, BUNNY_PRIVATE_TOKEN_KEY: '' }), null);
  assert.equal(bunnyPrivateConfig({ ...ENV, BUNNY_PRIVATE_LIBRARY_ID: '111' }), null, 'same library = not private');
  assert.equal(bunnyPrivateConfig({ ...ENV, BUNNY_STREAM_ENABLED: '' }), null);
});

test("signed link: Bunny's HS256 directory token, scoped to one film, carried by relative segment requests", () => {
  const s = signedPlayback(PRIVATE, GUID, 3600, 1_000_000);
  const token = 'HS256-' + createHmac('sha256', 'token-key').update(`/${GUID}/`).update('1003600').update(`token_path=/${GUID}/`).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(s.hlsUrl, `https://vz-private.b-cdn.net/bcdn_token=${token}&token_path=%2F${GUID}%2F&expires=1003600/${GUID}/playlist.m3u8`);
  assert.equal(s.expiresAt, 1_003_600_000);
  assert.ok(new URL('720p/video0.ts', s.hlsUrl).href.includes(token));
  assert.ok(!JSON.stringify(s).includes('token-key'));
  assert.throws(() => signedPlayback(PRIVATE, '../x'));
});

test('a private film stores its id only: no player can build an unsigned address from it', () => {
  const d = lockerDocFields(GUID);
  assert.equal(d.privateVideoId, GUID);
  assert.equal(hostedStreamUrl(d as any), '');
  assert.ok(!JSON.stringify(finishedLockerPatch('vz-private.b-cdn.net', GUID, true, {}, { width: 1, height: 1, length: 60 })).includes('b-cdn'));
  assert.match(String(finishedLockerPatch('vz-shared.b-cdn.net', GUID, false, {}, { width: 1, height: 1, length: 60 }).url), /playlist\.m3u8$/);
});

test('player fields: processing ends when the locker doc is finished; private films wait for the signed link', () => {
  assert.equal(hostedStreamUrl(lockerPlaybackPatch({ url: '', muxUploadId: `bunny:${GUID}` })), '');
  assert.equal(hostedStreamUrl(lockerPlaybackPatch({ bunnyVideoId: GUID, bunnyCdnHost: 'h.b-cdn.net', url: 'x' })), `https://h.b-cdn.net/${GUID}/playlist.m3u8`);
  assert.equal(lockerPlaybackPatch({ privateVideoId: GUID }).url, '');
  assert.equal(hostedStreamUrl(lockerPlaybackPatch({ privateVideoId: GUID }, 'https://signed/p.m3u8')), 'https://signed/p.m3u8');
  assert.deepEqual(lockerGuids({ bunnyVideoId: GUID, muxUploadId: `bunny:${GUID}` }), [GUID]);
  assert.deepEqual(lockerGuids({ bunnyVideoId: 'nope', muxUploadId: 'mux123' }), []);
});

test('delete at Bunny: already gone is fine, any other failure is not', async () => {
  const reply = (status: number) => (async () => new Response('{}', { status })) as any;
  await deleteVideoIfPresent(PRIVATE, GUID, reply(404));
  await deleteVideoIfPresent(PRIVATE, GUID, reply(200));
  await assert.rejects(deleteVideoIfPresent(PRIVATE, GUID, reply(500)));
});

// ── Routes with a fake Bunny and database ───────────────────────────────────

const rec = (o: Partial<HostedVideoRecord> = {}): HostedVideoRecord => ({ provider: 'bunny', ownerUid: 'u1', title: 't', state: 'ready', createdAt: 1, updatedAt: 1, ...o });

function harness(o: { uid?: string; admin?: boolean; privateOn?: boolean; bunnyFails?: boolean; readFails?: boolean; usedElsewhere?: boolean } = {}) {
  const hosted = new Map<string, HostedVideoRecord>();
  const docs = new Map<string, Record<string, any>>();
  const calls: string[] = [];
  const finished: string[] = [];
  const video: BunnyVideo = { guid: GUID, title: 't', status: 4, length: 90, width: 1920, height: 1080, availableResolutions: '720p', encodeProgress: 100 };
  const base = {
    config: () => SHARED, privateConfig: () => (o.privateOn === false ? null : PRIVATE), sign: (c: BunnyPrivateConfig, g: string) => signedPlayback(c, g),
    store: {
      get: async (g: string) => hosted.get(g) ?? null,
      set: async (g: string, r: HostedVideoRecord) => { hosted.set(g, r); return true; },
      patch: async (g: string, f: Partial<HostedVideoRecord>) => { hosted.set(g, { ...hosted.get(g)!, ...f }); return true; },
    },
    api: {
      createVideo: async (c: BunnyStreamConfig) => { calls.push(`create:${c.libraryId}`); return video; },
      getVideo: async (c: BunnyStreamConfig) => { calls.push(`get:${c.libraryId}`); return video; },
      tusUploadAuth: (c: BunnyStreamConfig, g: string) => tusUploadAuth(c, g),
    },
  };
  const auth: express.RequestHandler = (req, _res, next) => { (req as any).uid = o.uid; next(); };
  const app = express();
  app.post('/hook', express.raw({ type: '*/*' }), bunnyWebhookHandler({ ...base, verify: verifyWebhook, onReady: async (c, g, _v, r) => { finished.push(`${c.libraryId}:${r.ownerUid}`); } }));
  app.use('/v', express.json(), createBunnyStreamRouter({
    ...base, uploadGuards: [auth], readGuards: [auth], isAdmin: async () => !!o.admin,
    locker: {
      getDoc: async id => { if (o.readFails) throw new Error('firestore down'); return docs.get(id) ?? null; },
      getHosted: async g => hosted.get(g) ?? null,
      usedElsewhere: async () => !!o.usedElsewhere,
      deleteDoc: async id => { calls.push(`doc:${id}`); return docs.delete(id); },
      deleteVideo: async (c, g) => { if (o.bunnyFails) throw new Error('HTTP 500'); calls.push(`bunny:${c.libraryId}:${g}`); },
    },
  }));
  const server = app.listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { hosted, docs, calls, finished, url, close: () => server.close() };
}
async function using(o: Parameters<typeof harness>[0], f: (h: ReturnType<typeof harness>) => Promise<void>) { const h = harness(o); try { await f(h); } finally { h.close(); } }
const post = (u: string, body: unknown) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const del = (h: { url: string }, id = 'pvid_1') => fetch(`${h.url}/v/locker/${id}`, { method: 'DELETE' });

test('upload: private goes to the private library without an address; refused, not downgraded, when that is off', async () => {
  await using({ uid: 'u1' }, async h => {
    assert.equal((await (await fetch(`${h.url}/v/provider`)).json()).privateReady, true);
    const j = await (await post(`${h.url}/v/bunny/uploads`, { title: 'Mine', private: true })).json();
    assert.deepEqual(h.calls, ['create:222']);
    assert.equal(j.tus.headers.LibraryId, '222');
    assert.ok(!('playback' in j));
    assert.equal(h.hosted.get(GUID)!.library, 'private');
  });
  await using({ uid: 'u1', privateOn: false }, async h => {
    assert.ok(!('privateReady' in (await (await fetch(`${h.url}/v/provider`)).json())));
    assert.equal((await post(`${h.url}/v/bunny/uploads`, { private: true })).status, 503);
    assert.deepEqual(h.calls, []);
  });
});

test('status: a private film reports its state from its own library, without an address', () => using({ uid: 'u1' }, async h => {
  h.hosted.set(GUID, rec({ library: 'private', state: 'processing' }));
  const j = await (await fetch(`${h.url}/v/bunny/videos/${GUID}`)).json();
  assert.equal(j.state, 'ready'); assert.equal(j.library, 'private');
  assert.ok(!j.hlsUrl && !j.mp4Url);
  assert.deepEqual(h.calls, ['get:222']);
}));

test('play link: the owner only, not strangers, admins or signed-out visitors', async () => {
  const play = (h: { url: string }) => fetch(`${h.url}/v/bunny/videos/${GUID}/play`);
  await using({ uid: 'u1' }, async h => {
    h.hosted.set(GUID, rec({ library: 'private' }));
    const r = await play(h);
    assert.match((await r.json()).hlsUrl, /bcdn_token=HS256-/);
    assert.match(r.headers.get('cache-control')!, /no-store/);
  });
  for (const o of [{ uid: 'u2' }, { uid: 'boss', admin: true }]) await using(o, async h => { h.hosted.set(GUID, rec({ library: 'private' })); assert.equal((await play(h)).status, 404); });
  await using({}, async h => { h.hosted.set(GUID, rec({ library: 'private' })); assert.equal((await play(h)).status, 401); });
  await using({ uid: 'u1' }, async h => { h.hosted.set(GUID, rec()); assert.equal((await play(h)).status, 404, 'shared-library films have no signed link'); });
});

test('delete: hosted copy in the right library first, then the record', async () => {
  await using({ uid: 'u1' }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u1', privateVideoId: GUID }); h.hosted.set(GUID, rec({ library: 'private' }));
    assert.deepEqual(await (await del(h)).json(), { ok: true, hosted: 'deleted' });
    assert.deepEqual(h.calls, [`bunny:222:${GUID}`, 'doc:pvid_1']);
    assert.equal(h.hosted.get(GUID)!.state, 'deleted');
  });
  await using({ uid: 'u1' }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u1', muxUploadId: `bunny:${GUID}` }); h.hosted.set(GUID, rec({ state: 'uploading' }));
    await del(h);
    assert.deepEqual(h.calls, [`bunny:111:${GUID}`, 'doc:pvid_1'], 'older film, still uploading, shared library');
  });
});

test("delete: never someone else's film, even when named in the caller's own record", async () => {
  await using({ uid: 'u2' }, async h => { h.docs.set('pvid_1', { ownerId: 'u1', bunnyVideoId: GUID }); assert.equal((await del(h)).status, 404); assert.deepEqual(h.calls, []); });
  await using({ uid: 'u2' }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u2', bunnyVideoId: GUID }); h.hosted.set(GUID, rec({ ownerUid: 'u1' }));
    assert.equal((await del(h)).status, 403); assert.deepEqual(h.calls, []);
  });
  await using({}, async h => assert.equal((await del(h)).status, 401));
});

test('delete: when Bunny or the database fails, the record stays for another try', async () => {
  for (const o of [{ bunnyFails: true }, { readFails: true }]) await using({ uid: 'u1', ...o }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u1', bunnyVideoId: GUID }); h.hosted.set(GUID, rec());
    assert.equal((await del(h)).status, 502);
    assert.ok(h.docs.has('pvid_1'));
  });
});

test('delete: a copy the owner also published, or with no owner record, is kept and reported', async () => {
  await using({ uid: 'u1', usedElsewhere: true }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u1', bunnyVideoId: GUID }); h.hosted.set(GUID, rec());
    assert.equal((await (await del(h)).json()).hosted, 'kept-in-use');
  });
  await using({ uid: 'u1' }, async h => {
    h.docs.set('pvid_1', { ownerId: 'u1', bunnyVideoId: GUID });
    assert.equal((await (await del(h)).json()).hosted, 'kept-no-owner-record');
    assert.deepEqual(h.calls, ['doc:pvid_1']);
  });
});

test('webhook: the private library is recognised by its own key and finishes its film', () => using({}, async h => {
  h.hosted.set(GUID, rec({ library: 'private', state: 'processing' }));
  const send = (lib: number, key: string) => {
    const body = JSON.stringify({ VideoLibraryId: lib, VideoGuid: GUID, Status: 3 });
    return fetch(`${h.url}/hook`, { method: 'POST', body, headers: { 'x-bunnystream-signature-version': 'v1', 'x-bunnystream-signature-algorithm': 'hmac-sha256', 'x-bunnystream-signature': createHmac('sha256', key).update(body).digest('hex') } });
  };
  assert.equal((await send(222, 'wrong')).status, 401);
  assert.equal((await (await send(222, 'shared-ro')).json()).ignored, 'library', 'one library cannot speak for the other');
  assert.equal((await send(222, 'private-ro')).status, 200);
  assert.deepEqual(h.calls, ['get:222']);
  assert.deepEqual(h.finished, ['222:u1']);
}));
