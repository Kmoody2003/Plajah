import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createFastLiveFeedRouter } from '../routes/fastLiveFeed';
import { verifyPublishToken } from '../services/livewire/token';
import { notForEverybody } from '../services/fast/publicFeed';
import { StillWatch } from '../services/fast/liveFeed';
import { buildRundown } from '../services/fast/playoutRundown';
import { addressTrouble, needs, placeText, readChannelKey, type State } from '../services/playout/controlRoom';

const cfg = { originHost: '10.0.0.1', cdnHost: 'cdn.example', secret: 'x'.repeat(40), pullSecret: 'p' };
async function run(f: (ask: (m: string, p: string, h?: any) => Promise<{ s: number; j: any }>, db: Map<string, any>, live: Set<string>) => Promise<void>) {
  const db = new Map<string, any>(), live = new Set<string>(); const app = express(); const pass = (_q: any, _s: any, n: any) => n();
  app.use(createFastLiveFeedRouter({
    limiter: pass, authMiddleware: (q: any, s: any, n: any) => { q.uid = q.headers['x-uid']; return q.uid ? n() : s.status(401).json({}); }, isAdmin: async (q) => q.uid === 'boss',
    read: async (_c, id) => db.get(id) ?? null, patch: async (_c, id, x) => { db.set(id, { ...db.get(id), ...x }); return true; },
    query: async () => [...db].filter(([, d]) => d.on).map(([id, data]) => ({ id, data })), config: () => cfg, isLive: async (_c, id) => live.has(id),
  }).router);
  const s = app.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r)); const at = `http://127.0.0.1:${(s.address() as any).port}`;
  try { await f(async (method, p, headers = {}) => { const r = await fetch(at + p, { method, headers }); return { s: r.status, j: await r.json() }; }, db, live); } finally { s.close(); s.closeAllConnections(); }
}

test('only the owner or an admin gets a key, and the key itself is not kept', () => run(async (ask, db) => {
  assert.equal((await ask('POST', '/api/fast/ch1/live-feed/key')).s, 401);
  assert.equal((await ask('POST', '/api/fast/ch1/live-feed/key', { 'x-uid': 'other' })).s, 403);
  assert.equal(db.size, 0);
  const a = await ask('POST', '/api/fast/ch1/live-feed/key', { 'x-uid': 'ch1' }); assert.equal(a.s, 200);
  assert.ok(!JSON.stringify([...db]).includes(a.j.key)); assert.equal((await ask('POST', '/api/fast/ch1/live-feed/key', { 'x-uid': 'boss' })).s, 200);
  // The first key stopped working when the second was made.
  assert.equal((await ask('GET', '/api/fast/ch1/live-feed/ticket', { authorization: `Bearer ${a.j.key}` })).s, 403);
}));
test('a ticket lets the server send this channel and no other', () => run(async (ask) => {
  const { j } = await ask('POST', '/api/fast/ch1/live-feed/key', { 'x-uid': 'ch1' }); await ask('POST', '/api/fast/ch2/live-feed/key', { 'x-uid': 'ch2' }); const auth = { authorization: `Bearer ${j.key}` };
  const t = await ask('GET', '/api/fast/ch1/live-feed/ticket', auth); assert.equal(t.s, 200); const u = new URL(t.j.url.replace('rtmp', 'http')); assert.equal(u.pathname, '/live/fast_ch1/src');
  assert.equal(verifyPublishToken(u.searchParams.get('pass')!, cfg.secret)?.streamId, 'fast_ch1'); assert.equal(t.j.check, 'https://cdn.example/live/fast_ch1/src/index.m3u8');
  assert.equal((await ask('GET', '/api/fast/ch2/live-feed/ticket', auth)).s, 403); assert.equal((await ask('GET', '/api/fast/ch1/live-feed/ticket')).s, 401);
  await ask('DELETE', '/api/fast/ch1/live-feed/key', { 'x-uid': 'ch1' }); assert.equal((await ask('GET', '/api/fast/ch1/live-feed/ticket', auth)).s, 403);
}));
test('viewers are only told about feeds that are really there', () => run(async (ask, _db, live) => {
  live.add('fast_ch1'); live.add('fast_ch3'); await ask('POST', '/api/fast/ch1/live-feed/key', { 'x-uid': 'ch1' }); await ask('POST', '/api/fast/ch2/live-feed/key', { 'x-uid': 'ch2' });
  assert.deepEqual((await ask('GET', '/api/fast/live-feeds')).j.feeds, [{ ownerId: 'ch1', url: 'https://cdn.example/live/fast_ch1/src/index.m3u8' }]);
}));
test('held films and members only videos stay out of a feed for everybody', () => {
  const s = (o: any) => ({ id: 'x', type: 'VIDEO', order: 0, ...o }); assert.equal(notForEverybody(s({ videoId: 'ia-night-of-living-dead-1968' })), 'held film');
  assert.equal(notForEverybody(s({ videoUrl: 'https://f.example/films/lang-m-1931/master.m3u8' })), 'held film'); assert.equal(notForEverybody(s({ videoId: 'v1' }), new Set(['v1'])), 'members only'); assert.equal(notForEverybody(s({ videoId: 'v2', videoUrl: 'https://x/%zz.mp4' })), null);
  const sched: any = { userId: 'o', timezone: 'America/Detroit', slots: [s({ id: 'a', videoId: 'lang-m-1931', videoUrl: 'https://x/a.mp4', videoTitle: 'M', videoDurationSeconds: 1800 }), s({ id: 'b', videoId: 'ok', videoUrl: 'https://x/b.mp4', videoTitle: 'B', videoDurationSeconds: 1800 })] };
  const o = { fromMs: Date.UTC(2026, 11, 27, 12), hours: 3, file: () => ({ path: 'D:/f.mp4', seconds: 1800 }) }; assert.ok(buildRundown(sched, o).rundown.items.some((i) => i.title === 'M'));
  const { rundown, gaps } = buildRundown(sched, { ...o, keepOut: (x) => notForEverybody(x) }); assert.ok(rundown.items.length > 0 && rundown.items.every((i) => i.title === 'B')); assert.ok(gaps.some((g) => g.why === 'held film' && g.title === 'M'));
});
test('a picture that stands still is given up, a paused one is not', () => {
  const w = new StillWatch(14_000); assert.equal(w.look(1, false, 1000), false); assert.equal(w.look(1, false, 14_000), false); assert.equal(w.look(1, false, 15_100), true);
  const p = new StillWatch(14_000); p.look(1, true, 1000); assert.equal(p.look(1, true, 90_000), false); assert.equal(p.look(1, false, 91_000), false); assert.equal(p.look(2, false, 120_000), false);
});
test('the control room says what is wrong with a place in plain words', () => {
  const k = readChannelKey(` ch_1.plf_${'a'.repeat(43)} `); assert.equal(k?.url, 'https://plajah.com/api/fast/ch_1/live-feed/ticket'); assert.equal(readChannelKey('nonsense'), null);
  assert.equal(addressTrouble('srt://1.2.3.4:9000'), null); assert.match(addressTrouble('https://youtube.com')!, /web page/);
  const place = (o: any) => ({ id: 'y', name: 'YouTube', kind: 'address', url: 'rtmps://x', key: true, on: true, ...o }); assert.equal(placeText(place({ state: 'on', since: 0 }), true, 7_200_000).text, 'On air for 2 h');
  const feed = { on: true, height: 720, fps: 30, kbps: 3000, spare: true, encoders: [true, true], blank: false, behind_ms: 3000, to: [place({ state: 'waiting', why: 'it refused the stream key', tries: 2 })] };
  const s = { now: 1e12, showing: 'item', players: [{ up: false }, { up: false }], screen: false, filler: 'ok', broken: null, ends: null, list: [], files: null, feed } as unknown as State;
  assert.deepEqual(needs(s).map((n) => [n.level, n.title, n.text]), [['act', 'YouTube is not getting the channel', 'It refused the stream key. Put in the right key.']]);
  assert.equal(needs({ ...s, feed: { ...feed, blank: true, to: [place({ state: 'on' })] } } as any)[0].title, 'The live feed shows plain blue');
});
