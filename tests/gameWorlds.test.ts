// Games ↔ Plajah Worlds (services/gameWorldBridge.ts, routes/gameWorlds.ts, scripts/seedElohimWorld.ts).
// npm run test:game-worlds
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  DRAFT_CANON_TAG, LIVE_TIMELINE_ID, applyKitToStory, campaignTimelineId, festivalToWorld, gameDocId, isDraftText,
  ledgerMilestones, milestonesFromRollups, publishGameEntries, storeProductsToPayload, storyToWorldPayload,
  syncGameToWorld, worldEventsToPayload, worldShelf, worldToStudioKit, castRoleFor, loadWorldForStudio, mergePayloads,
} from '../services/gameWorldBridge';
import { createGameWorldsRouter, memoryWorldStore } from '../routes/gameWorlds';
import { validateGameStory, type GameStory } from '../services/gamestudio/story/schema';
import { RAVENCREST_STORY } from '../services/gamestudio/story/samples/ravencrest';
import { buildElohimSeed, mdSection, plain, summarize } from '../scripts/seedElohimWorld';
import { PLAJAH_GAMES_CATALOG } from '../data/plajahGamesCatalog';
import { LEGEND_OF_ELOHIM_WORLD_ID } from '../data/officialWorlds';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 'w1';
const freshStore = () => memoryWorldStore({ [`worlds/${W}`]: { id: W, name: 'Test World', creatorId: 'u1' } });
const docsIn = (s: ReturnType<typeof memoryWorldStore>, col: string) => [...s.docs].filter(([p]) => p.startsWith(`worlds/${W}/${col}/`)).map(([, d]) => d);

// ── games → Worlds ────────────────────────────────────────────────────────────

test('a Studio story becomes characters, places, items and ordered campaign beats', () => {
  const p = storyToWorldPayload(RAVENCREST_STORY, 'ravencrest');
  assert.equal(p.characters!.length, RAVENCREST_STORY.cast.filter(c => !c.worldRef).length);
  assert.equal(p.lore!.filter(l => l.type === 'LOCATION').length, RAVENCREST_STORY.places.length);
  assert.equal(p.lore!.filter(l => l.type === 'ITEM').length, RAVENCREST_STORY.items.length);
  const levels = RAVENCREST_STORY.chapters.flatMap(c => c.levels);
  assert.equal(p.timeline!.length, levels.length);
  assert.deepEqual(p.timeline!.map(e => e.year), levels.map((_, i) => i + 1), 'year = play order');
  assert.ok(p.timeline!.every(e => e.timelineId === campaignTimelineId('ravencrest')));
  assert.equal(p.timelines![0].id, campaignTimelineId('ravencrest'));
  const ids = [...p.characters!, ...p.lore!, ...p.timeline!].map(x => x.refId);
  assert.equal(new Set(ids).size, ids.length, 'refIds are unique');
});

test('cast and places that came from the world are linked, never copied back', () => {
  const s: GameStory = structuredClone(RAVENCREST_STORY);
  s.cast[0].worldRef = 'char-from-world';
  s.places[0].worldRef = 'loc-from-world';
  const p = storyToWorldPayload(s, 'ravencrest');
  assert.ok(!p.characters!.some(c => c.name === s.cast[0].name));
  assert.ok(!p.lore!.some(l => l.title === s.places[0].name));
  const lvl = p.timeline!.find(e => e.locationRef === 'world:loc-from-world');
  assert.ok(lvl, 'a level in that place points at the world entry');
});

test('sync is re-runnable: second run updates in place, no duplicates, entries stay private', async () => {
  const store = freshStore();
  const payload = storyToWorldPayload(RAVENCREST_STORY, 'ravencrest');
  const a = await syncGameToWorld(store, W, 'ravencrest', payload, { now: () => 1 });
  assert.ok(a.created.characters > 0 && a.created.lore > 0 && a.created.timeline > 0);
  assert.equal(a.created.timelines, 1);
  const count = store.docs.size;
  const b = await syncGameToWorld(store, W, 'ravencrest', payload, { now: () => 2 });
  assert.equal(store.docs.size, count, 'no new docs on a re-run');
  assert.deepEqual(b.created, { characters: 0, lore: 0, timeline: 0, timelines: 0 });
  assert.equal(b.updated.characters, a.created.characters);
  for (const d of [...docsIn(store, 'characters'), ...docsIn(store, 'lore'), ...docsIn(store, 'timeline')]) {
    assert.equal(d.isPublished, false);
    assert.equal(d.sourceApp, 'GAME');
    assert.equal(d.sourceProjectId, 'ravencrest');
    assert.equal(d.id, gameDocId(d.sourceRefId), 'deterministic id');
  }
  assert.deepEqual(a.unresolvedLinks, []);
  // links resolve to real doc ids
  const ev = docsIn(store, 'timeline').find(e => e.linkedCharacterIds?.length);
  assert.ok(ev && ev.linkedCharacterIds.every((id: string) => store.docs.has(`worlds/${W}/characters/${id}`)));
});

test('sync never rewrites a discarded entry, never blanks text, and refuses a missing world', async () => {
  const store = freshStore();
  const one = { characters: [{ refId: 'g:hero', name: 'Hero', bio: 'First bio' }], lore: [{ refId: 'g:keep', title: 'Keep', content: 'Text', type: 'ITEM' as const }] };
  await syncGameToWorld(store, W, 'g', one);
  const charPath = `worlds/${W}/characters/${gameDocId('g:hero')}`;
  const lorePath = `worlds/${W}/lore/${gameDocId('g:keep')}`;
  await store.patch(lorePath, { discarded: true, discardedReason: 'merged_into:x' });
  const r = await syncGameToWorld(store, W, 'g', { characters: [{ refId: 'g:hero', name: 'Hero', bio: '' }], lore: [{ refId: 'g:keep', title: 'Changed', type: 'ITEM' }] });
  assert.equal(store.docs.get(charPath)!.bio, 'First bio', 'empty text does not blank the world');
  assert.equal(store.docs.get(lorePath)!.title, 'Keep', 'discarded entry untouched');
  assert.equal(r.skippedDiscarded, 1);
  await assert.rejects(syncGameToWorld(store, 'nope', 'g', one), /does not exist/);
  await assert.rejects(syncGameToWorld(store, '../x', 'g', one), /Bad world id/);
});

test('placeholder and proposed text is tagged draft canon; publishing leaves drafts private', async () => {
  assert.ok(isDraftText('[Placeholder: his origin. Story by Kenne.]'));
  assert.ok(isDraftText('the Tehom Lance (proposed)'));
  assert.ok(!isDraftText('Named titans are not decided yet.'), 'canon that names an open question is still canon');
  const store = freshStore();
  await syncGameToWorld(store, W, 'g', {
    characters: [{ refId: 'g:a', name: 'Canon', bio: 'Written by the author.' }, { refId: 'g:b', name: 'Slot', bio: '[Placeholder: origin]' }],
    lore: [{ refId: 'g:c', title: 'Flagged', type: 'ITEM', draft: true }],
  });
  const tags = (ref: string, col = 'characters') => store.docs.get(`worlds/${W}/${col}/${gameDocId(ref)}`)!.tags as string[];
  assert.ok(!tags('g:a').includes(DRAFT_CANON_TAG));
  assert.ok(tags('g:b').includes(DRAFT_CANON_TAG));
  assert.ok(tags('g:c', 'lore').includes(DRAFT_CANON_TAG));
  assert.equal(await publishGameEntries(store, W, 'g'), 1, 'only the canon entry');
  assert.equal(await publishGameEntries(store, W, 'g', { includeDraft: true }), 2);
  assert.equal(await publishGameEntries(store, W, 'other-game', { includeDraft: true }), 0);
});

test('telemetry rollups become aggregate milestones (nested Firestore shape, no player data)', () => {
  const rollups = [
    { day: '2026-11-20', lvl: { ch1: { done: 3, start: 9 }, other: { done: 4 } }, ev: { boss_down: 2 }, install: 'device-xyz' },
    { day: '2026-11-21', 'lvl.ch1.done': 2, 'lvl.ch2.done': 1, dim: { chapter_end: { result: { win: 5 } } } },
  ];
  const p = milestonesFromRollups('rift-realm', rollups, { gameTitle: 'VESSELBOUND', levelNames: { ch1: 'Chapter 1' } });
  const by = new Map(p.timeline!.map(e => [e.refId, e]));
  assert.ok(!by.has('live:rift-realm:level:other'), 'the "other" bucket is not a level');
  const ch1 = by.get('live:rift-realm:level:ch1')!;
  assert.match(ch1.title, /Chapter 1 cleared/);
  assert.match(ch1.description!, /5 clears/);
  assert.match(ch1.description!, /First on 2026-11-20/);
  assert.equal(ch1.year, 2026);
  assert.ok(by.get('live:rift-realm:boss')!.description!.includes('2 boss defeats'));
  assert.ok(by.get('live:rift-realm:chapter_win'));
  assert.ok(p.timeline!.every(e => e.timelineId === LIVE_TIMELINE_ID));
  assert.ok(!JSON.stringify(p).includes('device-xyz'));
});

test('ledger milestones count achievements and live games without naming players', () => {
  const p = ledgerMilestones('sketch-rush', [
    { event: 'LIVE_GAME', game: 'sketch-rush', at: Date.UTC(2026, 10, 1), players: 6, uid: 'secret-uid' } as any,
    { event: 'LIVE_GAME', game: 'sketch-rush', at: Date.UTC(2026, 10, 3), players: 4 },
    { event: 'ACHIEVEMENT', game: 'sketch-rush', at: Date.UTC(2026, 10, 2), achievementId: 'first-win' },
    { event: 'ACHIEVEMENT', game: 'other', at: Date.UTC(2026, 10, 2), achievementId: 'first-win' },
  ], { gameTitle: 'Sketch Rush', achievementNames: { 'first-win': 'First Win' } });
  assert.equal(p.timeline!.length, 2);
  assert.match(p.timeline!.find(e => e.refId.endsWith('live_games'))!.description!, /2 live games .* 10 seats/);
  assert.match(p.timeline!.find(e => e.refId.includes('ach:'))!.title, /"First Win" earned/);
  assert.ok(!JSON.stringify(p).includes('secret-uid'));
});

test('festival sites, world events and store products land on the world', async () => {
  const fest = festivalToWorld('apex-elohim', [{ id: 'main', name: 'Halcyon Shores', kind: 'main', stage: 'Main Stage on the water', x: -6670, z: 2984.6 }]);
  assert.equal(fest.lore![0].title, 'Chora Fest: Halcyon Shores');
  assert.deepEqual(fest.lore![0].coordinates, { x: -6670, y: 2985, description: 'Game world metres (x, z)' });
  const ev = worldEventsToPayload('apex-elohim', [
    { id: 'chora-fest:main:opening', kind: 'festival', title: 'Chora Fest opens at Halcyon Shores', at: Date.UTC(2026, 11, 1), placeRef: 'apex-elohim:festival:main' },
    { id: 'bad', kind: 'world', title: '', at: 1 },
  ]);
  assert.equal(ev.timeline!.length, 1);
  const products = [
    { id: 'p1', title: 'Vessel tee', price: 25, worldId: W, isActive: true },
    { id: 'p2', title: 'Draft hoodie', worldId: W, isActive: false },
    { id: 'p3', title: 'Other world mug', worldId: 'w2' },
  ];
  assert.deepEqual(worldShelf(products, W).map(p => p.id), ['p1']);
  const store = freshStore();
  const r = await syncGameToWorld(store, W, 'apex-elohim', mergePayloads(fest, ev, storeProductsToPayload(products, W)));
  assert.deepEqual(r.unresolvedLinks, []);
  const opening = docsIn(store, 'timeline')[0];
  assert.equal(opening.locationRef, gameDocId('apex-elohim:festival:main'), 'event placed at the festival site');
  assert.ok(docsIn(store, 'lore').some(l => l.title === 'Vessel tee' && l.content.includes('$25.00') && l.tags.includes('store')));
});

// ── Worlds → Studio ──────────────────────────────────────────────────────────

const worldFixture = () => ({
  world: { id: W, name: 'Test World' },
  characters: [
    { id: 'c1', worldId: W, name: 'Jack Thorne', bio: 'Deputy', role: 'Protagonist', imageUrl: 'jack.png', tags: [], appearanceAt: [], gallery: ['jack2.png'] },
    { id: 'c2', worldId: W, name: 'Dracula', bio: 'The Count', role: 'Act II boss', imageUrl: '', tags: [], appearanceAt: [] },
    { id: 'c3', worldId: W, name: 'Gone', bio: '', role: '', imageUrl: '', tags: [], appearanceAt: [], discarded: true },
    { id: 'c4', worldId: W, name: 'Echo', bio: '', role: '', imageUrl: '', tags: [], appearanceAt: [], sourceApp: 'GAME' as const, sourceProjectId: 'ravencrest' },
  ],
  lore: [
    { id: 'l1', worldId: W, title: 'Ashmoor', content: 'A town that stopped asking for help', type: 'LOCATION' as const, tags: [], conflictsDetected: [] },
    { id: 'l2', worldId: W, title: 'Blessed crossbow', content: '[Placeholder: look]', type: 'ITEM' as const, tags: [], conflictsDetected: [] },
    { id: 'l3', worldId: W, title: 'Werewolf', content: 'Roads at night', type: 'CREATURE' as const, tags: [], conflictsDetected: [] },
    { id: 'l4', worldId: W, title: 'Shop tee', content: '', type: 'ITEM' as const, tags: ['store'], conflictsDetected: [] },
  ],
  events: [
    { id: 'e2', worldId: W, timelineId: 'main', title: 'The Count escapes', description: '', year: 5, significance: 'PIVOTAL' as const, linkedCharacterIds: ['c2'], locationRef: 'l1' },
    { id: 'e1', worldId: W, timelineId: 'main', title: 'The downing', description: '', year: 1 },
    { id: 'e3', worldId: W, timelineId: 'main', title: 'Liberation', description: '', year: 9 },
    { id: 'e9', worldId: W, timelineId: LIVE_TIMELINE_ID, title: 'Chapter 1 cleared', description: '', year: 2026 },
  ],
});

test('a world becomes Studio cast, Forge seeds, level and prop briefs, and campaign beats', () => {
  const f = worldFixture();
  const kit = worldToStudioKit(f.world, f.characters, f.lore, f.events, { excludeGameRefsFrom: 'ravencrest' });
  assert.deepEqual(kit.source, { kind: 'world', worldId: W, ref: `worlds/${W}` });
  assert.deepEqual(kit.cast.map(c => [c.name, c.role, c.worldRef]), [['Jack Thorne', 'hero', 'c1'], ['Dracula', 'boss', 'c2'], ['Werewolf', 'enemy', 'l3']]);
  assert.deepEqual(kit.forgeSeeds[0].referenceImages, ['jack.png', 'jack2.png']);
  assert.deepEqual(kit.levelBriefs.map(b => b.place), ['Ashmoor']);
  assert.deepEqual(kit.propBriefs.map(b => [b.name, b.draft]), [['Blessed crossbow', true]], 'store items are not props; placeholder text is draft');
  assert.deepEqual(kit.beats.map(b => [b.title, b.beat]), [['The downing', 'hook'], ['The Count escapes', 'climax'], ['Liberation', 'resolution']]);
  assert.deepEqual(kit.beats[1].castRefs, ['w-c2']);
  assert.equal(kit.beats[1].placeRef, 'w-l1');
  assert.ok(!kit.beats.some(b => b.title === 'Chapter 1 cleared'), 'play history is not story');
  assert.equal(castRoleFor('Radio handler'), 'ally');
});

test('pulling a world into a story twice refreshes instead of duplicating, and the story still validates', () => {
  const f = worldFixture();
  const kit = worldToStudioKit(f.world, f.characters, f.lore, f.events);
  const once = applyKitToStory(RAVENCREST_STORY, kit);
  const twice = applyKitToStory(once, kit);
  assert.equal(twice.cast.length, once.cast.length);
  assert.equal(twice.places.length, once.places.length);
  assert.equal(once.cast.length, RAVENCREST_STORY.cast.length + kit.cast.length);
  assert.equal(once.source.worldId, W);
  assert.ok(validateGameStory(twice).ok);
  const renamed = applyKitToStory(once, { ...kit, cast: kit.cast.map(c => c.worldRef === 'c1' ? { ...c, name: 'Jack T.' } : c) });
  assert.ok(renamed.cast.some(c => c.worldRef === 'c1' && c.name === 'Jack T.'));
  const picked = applyKitToStory(RAVENCREST_STORY, kit, { cast: ['c2'], places: [], items: [] });
  assert.equal(picked.cast.length, RAVENCREST_STORY.cast.length + 1);
});

test('round trip: what a game syncs comes back to another game as world material', async () => {
  const store = freshStore();
  await syncGameToWorld(store, W, 'ravencrest', storyToWorldPayload(RAVENCREST_STORY, 'ravencrest'));
  const w = (await loadWorldForStudio(store, W))!;
  const other = worldToStudioKit(w.world, w.characters, w.lore, w.events, { excludeGameRefsFrom: 'era-clash-3d' });
  assert.equal(other.cast.length, RAVENCREST_STORY.cast.length);
  const self = worldToStudioKit(w.world, w.characters, w.lore, w.events, { excludeGameRefsFrom: 'ravencrest' });
  assert.equal(self.cast.length, 0, 'a game does not get its own entries echoed back');
});

// ── Legend of Elohim seed ────────────────────────────────────────────────────

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

test('Elohim seed: canon is lifted verbatim from §0, never invented', () => {
  const seed = buildElohimSeed(ROOT);
  const doc = squash(plain(mdSection(readFileSync(path.join(ROOT, 'docs/rift-realm-campaign.md'), 'utf8'), '0')));
  const vb = seed.games.find(g => g.gameId === 'rift-realm')!.payload;
  const canon = vb.lore!.filter(l => l.refId.includes(':canon:'));
  assert.equal(canon.length, 6);
  for (const l of canon) {
    const body = squash(l.content!.split('\n\nSource:')[0].replace(/^- /gm, ''));
    for (const line of body.split(/(?<=\.) (?=[A-Z])/)) assert.ok(doc.includes(line.replace(/^- /, '')), `"${line.slice(0, 60)}…" is in §0`);
    assert.ok(!l.draft && !isDraftText(l.content), `${l.title} is canon, not draft`);
  }
  const stalker = vb.characters!.find(c => c.name === 'Void Stalker')!;
  assert.ok(isDraftText(stalker.bio), 'his origin is still a placeholder slot');
  assert.ok(vb.timeline!.every(e => e.draft), 'chapter titles are working titles');
  assert.ok(!vb.characters!.some(c => ['Lumen', 'Sylva', 'Pyre', 'Nyx'].includes(c.name)), 'vessels still in the forge are left out');
});

test('Elohim seed: Era Clash, Ravencrest, Apex and Firstlight are all draft canon, ids unique', () => {
  const seed = buildElohimSeed(ROOT);
  for (const g of seed.games.filter(g => g.gameId !== 'rift-realm')) {
    for (const x of [...(g.payload.characters || []), ...(g.payload.lore || []), ...(g.payload.timeline || [])]) assert.ok(x.draft, `${g.gameId} ${x.refId} is draft`);
  }
  const refs = seed.games.flatMap(g => [...(g.payload.characters || []), ...(g.payload.lore || []), ...(g.payload.timeline || [])].map(x => x.refId));
  assert.equal(new Set(refs).size, refs.length);
  const rc = seed.games.find(g => g.gameId === 'ravencrest')!.payload;
  assert.ok(rc.characters!.some(c => c.name === 'Vesper Calloway, the Hexmother'));
  assert.ok(!rc.characters!.some(c => /Troll|Zombie|Survivors/.test(c.name)), 'group rows are lore, not characters');
  assert.ok(!JSON.stringify(seed).match(/Melvin|Lil' Boo|Pumpkin Patch war rig/), 'slice-only cast stays out of the campaign world');
  assert.equal(seed.world.id, LEGEND_OF_ELOHIM_WORLD_ID);
  assert.equal(seed.world.status, 'DRAFT');
  assert.equal(summarize(seed).length, 5);
});

test('Elohim seed writes cleanly and re-runs without duplicates', async () => {
  const seed = buildElohimSeed(ROOT);
  const store = memoryWorldStore({ [`worlds/${LEGEND_OF_ELOHIM_WORLD_ID}`]: { ...seed.world, creatorId: 'admin' } });
  const run = async () => { for (const g of seed.games) await syncGameToWorld(store, LEGEND_OF_ELOHIM_WORLD_ID, g.gameId, g.payload); };
  await run(); const n = store.docs.size; await run();
  assert.equal(store.docs.size, n);
  for (const [, d] of store.docs) if (d.sourceRefId) assert.equal(d.isPublished, false);
});

test('the five Elohim games carry the world id in the games catalog', () => {
  const linked = PLAJAH_GAMES_CATALOG.filter(g => g.worldId === LEGEND_OF_ELOHIM_WORLD_ID).map(g => g.id).sort();
  assert.deepEqual(linked, ['apex-elohim', 'era-clash-3d', 'firstlight', 'ravencrest', 'rift-realm']);
});

// ── admin routes ─────────────────────────────────────────────────────────────

async function serve(admin: boolean, extra: Partial<Parameters<typeof createGameWorldsRouter>[0]> = {}) {
  const store = freshStore();
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  app.use('/api/admin/game-worlds', createGameWorldsRouter({
    store, adminGate: [(_req, res, next) => admin ? next() : res.status(403).json({ error: 'admin only' })], now: () => Date.UTC(2026, 10, 28), ...extra,
  }));
  const server = await new Promise<import('node:http').Server>(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/game-worlds`;
  const call = (method: string, p: string, body?: unknown) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { store, call, close: () => new Promise(r => server.close(r)) };
}

test('routes: admin only', async () => {
  const s = await serve(false);
  try {
    assert.equal((await s.call('GET', '/games')).status, 403);
    assert.equal((await s.call('POST', `/worlds/${W}/sync/story`, { gameId: 'ravencrest', story: RAVENCREST_STORY })).status, 403);
    assert.equal(s.store.docs.size, 1, 'nothing written');
  } finally { await s.close(); }
});

test('routes: story sync, studio kit, publish, telemetry and validation', async () => {
  const s = await serve(true, {
    telemetryGet: async (_c, id) => id.endsWith('2026-11-27_s0') ? { lvl: { ch1: { done: 4 } } } : null,
  });
  try {
    const games = await (await s.call('GET', '/games')).json();
    assert.ok(games.games.some((g: any) => g.id === 'rift-realm' && g.worldId === LEGEND_OF_ELOHIM_WORLD_ID));
    assert.equal((await s.call('POST', `/worlds/${W}/sync/story`, { gameId: 'ravencrest', story: { title: 'bad' } })).status, 400);
    assert.equal((await s.call('POST', `/worlds/nope/sync/story`, { gameId: 'ravencrest', story: RAVENCREST_STORY })).status, 404);
    const rep = await (await s.call('POST', `/worlds/${W}/sync/story`, { gameId: 'ravencrest', story: RAVENCREST_STORY })).json();
    assert.ok(rep.created.characters > 0);
    const kit = await (await s.call('GET', `/worlds/${W}/studio-kit`)).json();
    assert.equal(kit.cast.length, RAVENCREST_STORY.cast.length);
    const own = await (await s.call('GET', `/worlds/${W}/studio-kit?game=ravencrest`)).json();
    assert.equal(own.cast.length, 0);
    const pub = await (await s.call('POST', `/worlds/${W}/publish`, { gameId: 'ravencrest' })).json();
    assert.ok(pub.published > 0);
    const tel = await (await s.call('POST', `/worlds/${W}/sync/telemetry`, { gameId: 'rift-realm', days: 7 })).json();
    assert.equal(tel.created.timeline, 1);
    assert.equal((await s.call('POST', `/worlds/${W}/sync/telemetry`, { gameId: 'kith-circuit-not-real' })).status, 400);
    assert.equal((await s.call('GET', `/worlds/${W}/shelf`)).status, 503, 'store lookup not wired in this test');
    const ev = await (await s.call('POST', `/worlds/${W}/sync/events`, { gameId: 'apex-elohim', events: [{ id: 'chora-fest:main:opening', kind: 'festival', title: 'Chora Fest opens', at: Date.UTC(2026, 11, 1) }, { id: 'x', kind: 'nope', title: 't', at: 1 }] })).json();
    assert.equal(ev.created.timeline, 1);
  } finally { await s.close(); }
});
