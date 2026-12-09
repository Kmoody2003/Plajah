import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rotate, dayIndex, gameSpotlightCards, choraPlaylistCard, reelloPickCard, cinemaPickCard, loreaReadCard, teachInviteCard,
  sneakPeekCard, museumPieceCard, conservatoryEarCard, factoidCard, INTERVALS, SNEAK_PEEKS, describeRoute, midiToHz,
} from '../services/feedSpotlightCore';
import { interleaveCards, filterCards, FEED_CARD_KINDS, FEED_CARD_LABELS, type FeedCardItem } from '../services/feedCardsCore';
import { EXPERIENCE_VIEWS } from '../src/lib/launchTarget';
import { EDU_FACTOIDS } from '../data/eduFactoids';

const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);
const DAY = 86_400_000;

test('rotate is stable within a day, moves the next day, never repeats', () => {
  const xs = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(rotate(xs, 3, 2), rotate(xs, 3, 2));
  assert.notDeepEqual(rotate(xs, 3, 2), rotate(xs, 4, 2));
  assert.equal(new Set(rotate(xs, 7, 5)).size, 5);
  assert.deepEqual(rotate([], 1, 3), []);
  assert.equal(rotate(xs, -4, 1).length, 1);
});

test('game cards skip games without art and carry Play now data', () => {
  const games = [
    { id: 'g1', title: 'One', thumbnailUrl: '/a.webp' },
    { id: 'g2', title: 'Two' },
    { id: 'g3', title: 'Three', thumbnailUrl: '/c.webp', capturePending: true },
    { id: 'g4', title: 'Four', thumbnailUrl: '/d.webp', commercial: { tagline: 'Go' } },
  ];
  const cards = gameSpotlightCards(games, NOW, 2);
  assert.equal(cards.length, 2);
  assert.deepEqual(new Set(cards.map(c => c.kind === 'GAME_SPOTLIGHT' && c.data.gameId)), new Set(['g1', 'g4']));
});

test('the two daily games are never two versions of the same game', () => {
  const games = [
    { id: 'ec2', title: 'Era Clash: 2D Arcade Fighter', thumbnailUrl: '/a' },
    { id: 'ec3', title: 'Era Clash: 3D Arena', thumbnailUrl: '/b' },
    { id: 'rv', title: 'Ravencrest', thumbnailUrl: '/c' },
    { id: 'rr', title: 'Rift Realm', thumbnailUrl: '/d' },
    { id: 'lx', title: 'Lexicon', thumbnailUrl: '/e' },
  ];
  for (let d = 0; d < 30; d++) {
    const cards = gameSpotlightCards(games, NOW + d * DAY, 2);
    assert.equal(cards.length, 2);
    const fams = cards.map(c => (c.kind === 'GAME_SPOTLIGHT' ? c.data.title.split(':')[0] : ''));
    assert.notEqual(fams[0], fams[1], `day ${d}`);
  }
});

test('Chora card prefers a real curated playlist, else falls back to the moment', () => {
  const moment = { id: 'season', label: 'Winter warmers', sub: 'Seasonal', art: '/chora/moments/winter-warmers.webp', tint: 'x' };
  const thin = [{ id: 'p0', title: 'Thin', coverImage: '/x', tracks: [1] }];
  const fallback = choraPlaylistCard(thin, moment, NOW)!;
  assert.equal(fallback.kind, 'CHORA_PLAYLIST');
  assert.equal(fallback.kind === 'CHORA_PLAYLIST' && fallback.data.playlistId, undefined);
  const real = choraPlaylistCard([...thin, { id: 'p1', title: 'Sunday Soul', coverImage: '/c', tracks: [1, 2, 3, 4], authorName: 'Ada' }], moment, NOW)!;
  assert.equal(real.kind === 'CHORA_PLAYLIST' && real.data.playlistId, 'p1');
  assert.equal(choraPlaylistCard([], null, NOW), null);
});

test('Reello pick: newest public with a thumbnail, private never shown', () => {
  const v = [
    { id: 'old', title: 'Old', thumbnailUrl: '/o', timestamp: NOW - 5 * DAY },
    { id: 'priv', title: 'Private', thumbnailUrl: '/p', timestamp: NOW, isPrivate: true },
    { id: 'nothumb', title: 'No thumb', timestamp: NOW },
  ];
  const c = reelloPickCard(v, NOW)!;
  assert.equal(c.kind === 'REELLO_PICK' && c.data.videoId, 'old');
  assert.equal(reelloPickCard(v, NOW, new Set(['old'])), null);
});

test('Cinema, Lorea, museum and factoid builders need art/text and return null when empty', () => {
  assert.equal(cinemaPickCard([], NOW), null);
  assert.equal(cinemaPickCard([{ identifier: 'f', title: 'Film', thumbnailUrl: '/f', description: 'x'.repeat(400) }], NOW)!.kind, 'CINEMA_PICK');
  assert.equal(loreaReadCard([{ id: 'b', title: 'Draft', coverImage: '/b', isDraft: true }], NOW), null);
  assert.equal(loreaReadCard([{ id: 'b', title: 'Book', coverImage: '/b', artist: 'Ann' }], NOW)!.kind, 'LOREA_READ');
  assert.equal(museumPieceCard([{ id: 'm', title: 'Vase', source: 'artic' }], 'vase', s => s, NOW), null);
  const m = museumPieceCard([{ id: 'm', title: 'Vase', source: 'artic', imageUrl: '/i' }], 'vase', () => 'Art Institute of Chicago', NOW)!;
  assert.equal(m.kind === 'MUSEUM_PIECE' && m.data.sourceLabel, 'Art Institute of Chicago');
  assert.equal(factoidCard(EDU_FACTOIDS, NOW)!.kind, 'FACTOID');
});

test('ear game: three distinct choices, the answer is the real interval', () => {
  for (let d = 0; d < 40; d++) {
    const c = conservatoryEarCard(NOW + d * DAY);
    assert.equal(c.kind, 'CONSERVATORY_EAR');
    if (c.kind !== 'CONSERVATORY_EAR') continue;
    assert.equal(c.data.choices.length, 3);
    assert.equal(new Set(c.data.choices).size, 3);
    const named = INTERVALS.find(i => i.name === c.data.choices[c.data.answer])!;
    assert.equal(named.semitones, c.data.semitones);
  }
  assert.ok(Math.abs(midiToHz(69) - 440) < 1e-9);
});

test('every sneak peek routes somewhere real', () => {
  const navTargets = new Set(['LIVE_HUB', 'CREATOR_COURSES']);
  for (const p of SNEAK_PEEKS) {
    const r = p.route;
    if ('slug' in r) assert.ok(EXPERIENCE_VIEWS[r.slug], `${p.peekId} → unknown slug ${r.slug}`);
    else if ('navigate' in r) assert.ok(navTargets.has(r.navigate), `${p.peekId} → ${describeRoute(r)}`);
  }
  assert.equal(sneakPeekCard(NOW).kind, 'SNEAK_PEEK');
  for (const s of ['games', 'chora', 'museum', 'conservatory', 'labs']) assert.ok(EXPERIENCE_VIEWS[s], s);
});

test('every new kind has a label (Feed controls can mute it) and mutes apply', () => {
  for (const k of FEED_CARD_KINDS) assert.ok(FEED_CARD_LABELS[k], k);
  const cards: FeedCardItem[] = [teachInviteCard(NOW), sneakPeekCard(NOW), conservatoryEarCard(NOW)];
  assert.deepEqual(filterCards(cards, { mutedKinds: ['SNEAK_PEEK'] }).map(c => c.kind), ['TEACH_INVITE', 'CONSERVATORY_EAR']);
});

test('spotlight cards weave into a short feed without touching each other', () => {
  const posts = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}` }));
  const cards: FeedCardItem[] = [
    ...gameSpotlightCards([{ id: 'g1', title: 'G', thumbnailUrl: '/g' }, { id: 'g2', title: 'H', thumbnailUrl: '/h' }], NOW, 2),
    teachInviteCard(NOW), sneakPeekCard(NOW), conservatoryEarCard(NOW), factoidCard(EDU_FACTOIDS, NOW)!,
  ];
  const out = interleaveCards(posts, cards, { firstCardAfter: 2, gaps: [4, 5, 6] });
  assert.equal(out[0].type, 'post');
  const cardIdx = out.map((e, i) => (e.type === 'card' ? i : -1)).filter(i => i >= 0);
  assert.equal(cardIdx.length, cards.length);
  for (let i = 1; i < cardIdx.length; i++) assert.ok(cardIdx[i] - cardIdx[i - 1] > 1);
  // the two game cards never sit back to back
  const kinds = out.filter(e => e.type === 'card').map(e => (e as any).card.kind);
  for (let i = 1; i < kinds.length; i++) assert.ok(!(kinds[i] === 'GAME_SPOTLIGHT' && kinds[i - 1] === 'GAME_SPOTLIGHT'));
  assert.equal(dayIndex(NOW), Math.floor(NOW / DAY));
});

import { weaveExternalEntries, roundRobinByNetwork } from '../services/feedMerge';

test('outside posts weave evenly between Plajah posts, networks taking turns', () => {
  const ext = (protocol: string, i: number, t: number) => ({ protocol, uri: `${protocol}-${i}`, createdAt: t } as any);
  // Network posts are all newer than the Plajah posts — the case that used to clump at the top.
  const external = [
    ...[0, 1, 2, 3].map(i => ext('audius', i, NOW - i)),
    ...[0, 1, 2].map(i => ext('bluesky', i, NOW - 10 - i)),
    ext('threads', 0, NOW - 50),
  ];
  const rr = roundRobinByNetwork(external).map(p => p.protocol);
  for (let i = 1; i < 6; i++) assert.notEqual(rr[i], rr[i - 1], rr.join(','));
  const entries: { type: string; key: string }[] = [
    { type: 'post', key: 'p1' }, { type: 'post', key: 'p2' }, { type: 'card', key: 'c1' }, { type: 'post', key: 'p3' }, { type: 'post', key: 'p4' },
  ];
  const out = weaveExternalEntries(entries, external);
  const types = out.map(e => e.type);
  assert.equal(types[0], 'post');
  // never two outside posts in a row while Plajah posts remain
  const firstTail = types.lastIndexOf('post');
  for (let i = 1; i <= firstTail; i++) assert.ok(!(types[i] === 'external' && types[i - 1] === 'external'), types.join(','));
  assert.equal(out.filter(e => e.type === 'external').length, external.length);
  // stable prefix: appending more Plajah posts doesn't move what's already placed
  const more = weaveExternalEntries([...entries, { type: 'post', key: 'p5' }], external);
  assert.deepEqual(more.slice(0, 8).map(e => e.key), out.slice(0, 8).map(e => e.key));
  // Following: every second post
  const following = weaveExternalEntries(entries, external, { every: 2, tail: 0 });
  assert.equal(following.filter(e => e.type === 'external').length, 2);
});
