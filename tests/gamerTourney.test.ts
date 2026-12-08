// Gamer Network ranks, Dedication and tournaments: pure pairing/standings/ranks, and a full Swiss event
// through the real router with bots playing every match over the match move route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { memoryGamerStore } from '../services/gamerNet/store';
import { createGamerRouter } from '../routes/gamerNet';
import { tableGame } from '../services/gamerNet/games/table';
import { applyEvent, emptyFold, emptyStats } from '../services/gamerNet/score';
import { makeEntry, GENESIS } from '../services/gamerNet/ledger';
import {
  bracketOrder, elimFirstRound, elimNextRound, elimStandings, pairSwiss, seedByRating, swissRounds, swissStandings,
  type Entrant, type Pairing,
} from '../services/gamerNet/tourney/pairing';
import { dedicationOf, meetsTier, PLACEMENT_GAMES, rankFor, tierFor } from '../services/gamerNet/tourney/ranks';
import * as T from '../services/gamerNet/tourney/tourney';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 7, 12);
const ent = (uid: string, rating = 1200, seed = 0): Entrant => ({ uid, name: uid, rating, seed, joinedAt: seed });
const field = (n: number) => seedByRating(Array.from({ length: n }, (_, i) => ent(`p${i + 1}`, 1600 - i * 10)));
const key = (p: Pairing) => [p.a, p.b].sort().join('|');

// ── ranks ────────────────────────────────────────────────────────────────────────────
test('ranks: tiers from rating, placement first, inactive after 30 days', () => {
  assert.deepEqual([1000, 1149, 1150, 1299, 1300, 1450, 1600, 1799, 1800, 2400].map(tierFor),
    ['Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Diamond', 'Grandmaster', 'Grandmaster']);
  const g = { ...emptyStats(), rating: 1460, rated: PLACEMENT_GAMES - 1, lastAt: NOW - DAY };
  const placing = rankFor('spades', g, NOW);
  assert.equal(placing.status, 'placement'); assert.equal(placing.placementLeft, 1); assert.equal(placing.tier, null);
  const held = rankFor('spades', { ...g, rated: PLACEMENT_GAMES }, NOW);
  assert.equal(held.status, 'active'); assert.equal(held.tier, 'Platinum');
  assert.ok(meetsTier(held, 'Gold')); assert.ok(meetsTier(held, 'Platinum')); assert.ok(!meetsTier(held, 'Diamond'));
  const stale = rankFor('spades', { ...g, rated: 40, lastAt: NOW - 31 * DAY }, NOW);
  assert.equal(stale.status, 'inactive'); assert.ok(!meetsTier(stale, 'Bronze'), 'an inactive rank passes no gate');
  assert.equal(rankFor('spades', { ...g, rated: 40, lastAt: 0 }, NOW).status, 'inactive', 'no timestamp yet → inactive');
});

test('dedication: rewards days and a daily run over raw volume', () => {
  const day = (i: number) => new Date(NOW - i * DAY).toISOString().slice(0, 10);
  assert.deepEqual(dedicationOf({}, NOW), { score: 0, games30: 0, days30: 0, dayStreak: 0 });
  // 60 games crammed into one day: volume is capped, consistency is not there.
  const binge = dedicationOf({ [day(0)]: 60 }, NOW);
  assert.equal(binge.games30, 60); assert.equal(binge.days30, 1); assert.equal(binge.dayStreak, 1);
  assert.equal(binge.score, Math.round(30 + 45 / 20 + 25 / 7));
  // Two games a day for 20 days straight, last played yesterday: the run still counts.
  const steady = dedicationOf(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [day(i + 1), 2])), NOW);
  assert.equal(steady.days30, 20); assert.equal(steady.dayStreak, 20); assert.equal(steady.score, 100);
  assert.ok(steady.score > binge.score);
  // Days older than 30 don't count.
  assert.equal(dedicationOf({ [day(31)]: 5 }, NOW).score, 0);
});

test('fold: rated results record lastAt + activity; TOURNEY_RESULT adds a title and reward, never points', () => {
  const body = (seq: number, b: any) => makeEntry({ uid: 'u', source: 'first-party', key: `k${seq}`, ...b }, seq, GENESIS);
  let f = emptyFold();
  f = applyEvent(f, body(1, { event: 'MATCH_RESULT', at: NOW - 2 * DAY, game: 'spades', result: 'win', rated: true, ratingAfter: 1220, opponentUid: 'v' }));
  f = applyEvent(f, body(2, { event: 'MATCH_RESULT', at: NOW, game: 'spades', result: 'loss', rated: true, ratingAfter: 1205, opponentUid: 'v' }));
  f = applyEvent(f, body(3, { event: 'MATCH_RESULT', at: NOW, game: 'spades', result: 'win', rated: false, opponentUid: 'v' }));
  assert.equal(f.games.spades.lastAt, NOW);
  assert.equal(Object.values(f.activity!).reduce((a, b) => a + b, 0), 2, 'unrated games are not activity');
  const before = { play: f.play, achievements: f.achievements };
  f = applyEvent(f, body(4, { event: 'TOURNEY_RESULT', at: NOW, game: 'spades', tourneyId: 't1', rank: 1, players: 8, title: 'Spades Champion — Dec 2026', rewardId: 'tourney-spades-champion' }));
  assert.deepEqual(f.titles, ['Spades Champion — Dec 2026']); assert.deepEqual(f.rewards, ['tourney-spades-champion']); assert.equal(f.tourneys, 1);
  assert.deepEqual({ play: f.play, achievements: f.achievements }, before);
  // Old activity days fall out of the window as new rated games arrive.
  f = applyEvent(f, body(5, { event: 'MATCH_RESULT', at: NOW + 60 * DAY, game: 'spades', result: 'win', rated: true, ratingAfter: 1230, opponentUid: 'v' }));
  assert.deepEqual(Object.keys(f.activity!), [new Date(NOW + 60 * DAY).toISOString().slice(0, 10)]);
});

// ── Swiss ────────────────────────────────────────────────────────────────────────────
/** Play a whole Swiss event in memory: the higher-rated side always wins. */
function runSwiss(players: Entrant[], rounds: number): Pairing[] {
  const rating = new Map(players.map(p => [p.uid, p.rating]));
  let all: Pairing[] = [];
  for (let r = 1; r <= rounds; r++) {
    const round = pairSwiss(players, all, r).map(p => (p.result ? p : { ...p, result: ((rating.get(p.a)! >= rating.get(p.b)!) ? 'a' : 'b') as Pairing['result'] }));
    all = [...all, ...round];
  }
  return all;
}

test('swiss: default rounds, every round pairs everyone once, never a rematch', () => {
  assert.deepEqual([2, 3, 4, 5, 8, 9, 16, 17].map(swissRounds), [1, 2, 2, 3, 3, 4, 4, 5]);
  for (const n of [4, 6, 8, 12, 16]) {
    const players = field(n);
    const rounds = n - 1 >= 5 ? 5 : n - 1;
    const all = runSwiss(players, rounds);
    const seen = new Set<string>();
    for (const p of all.filter(x => x.b)) { assert.ok(!seen.has(key(p)), `rematch ${key(p)} with ${n} players`); seen.add(key(p)); }
    for (let r = 1; r <= rounds; r++) {
      const uids = all.filter(p => p.round === r).flatMap(p => [p.a, p.b]).filter(Boolean);
      assert.equal(new Set(uids).size, n, `round ${r}: everyone plays once`);
    }
  }
});

test('swiss: round 2 pairs inside score groups', () => {
  const players = field(8);
  const r1 = pairSwiss(players, [], 1).map(p => ({ ...p, result: 'a' as const }));
  const winners = new Set(r1.map(p => p.a));
  const r2 = pairSwiss(players, r1, 2);
  for (const p of r2) assert.equal(winners.has(p.a), winners.has(p.b), 'winners meet winners');
});

test('swiss: odd fields give one bye per round, to a different player each time, scored as a win', () => {
  const players = field(5);
  const all = runSwiss(players, 4);
  const byes = all.filter(p => p.result === 'bye');
  assert.equal(byes.length, 4);
  assert.equal(new Set(byes.map(p => p.a)).size, 4, 'nobody gets a second bye while others have none');
  assert.equal(all.filter(p => p.round === 1 && p.result === 'bye')[0].a, 'p5', 'the lowest-placed player sits out first');
  const st = swissStandings(players, all);
  const b = st.find(s => s.uid === byes[0].a)!;
  assert.ok(b.byes === 1 && b.wins >= 1);
});

test('swiss: dropped players are never paired again', () => {
  const players = field(6).map(p => (p.uid === 'p3' ? { ...p, dropped: true } : p));
  const r = pairSwiss(players, [], 1);
  assert.ok(!r.some(p => p.a === 'p3' || p.b === 'p3'));
  assert.equal(r.filter(p => p.result === 'bye').length, 1);
});

test('swiss standings: points, then Buchholz, then head-to-head, then rating', () => {
  const E = ['A', 'B', 'C', 'D', 'E', 'F'].map((u, i) => ent(u, 1500 - i * 10, i + 1));
  const P = (round: number, a: string, b: string, result: Pairing['result']): Pairing => ({ round, table: 1, a, b, matchId: '', result });
  // A, B, C finish on 2 points. A's opponents scored more (Buchholz). B and C tie on Buchholz; C beat B.
  const pairings: Pairing[] = [
    P(1, 'A', 'D', 'a'), P(1, 'B', 'E', 'a'), P(1, 'C', 'F', 'a'),
    P(2, 'A', 'B', 'b'), P(2, 'C', 'D', 'a'), P(2, 'E', 'F', 'a'),
    P(3, 'A', 'E', 'a'), P(3, 'B', 'C', 'b'), P(3, 'D', 'F', 'a'),
  ];
  const st = swissStandings(E, pairings);
  const row = (u: string) => st.find(s => s.uid === u)!;
  assert.deepEqual([row('A').points, row('B').points, row('C').points, row('D').points, row('E').points, row('F').points], [2, 2, 3, 1, 1, 0]);
  assert.deepEqual([row('A').buchholz, row('B').buchholz, row('D').buchholz, row('E').buchholz], [4, 6, 5, 4]);
  assert.deepEqual(st.map(s => s.uid), ['C', 'B', 'A', 'D', 'E', 'F'], 'level on points → higher Buchholz first');
  // Round robin of four: level on points AND Buchholz, so the game between them decides — even against rating.
  const X = [ent('X', 1300, 2), ent('Y', 1400, 1), ent('Z', 1200, 4), ent('W', 1250, 3)];
  const h2h: Pairing[] = [P(1, 'X', 'Y', 'a'), P(1, 'Z', 'W', 'a'), P(2, 'Z', 'X', 'a'), P(2, 'Y', 'W', 'b'), P(3, 'W', 'X', 'a'), P(3, 'Y', 'Z', 'a')];
  const s2 = swissStandings(X, h2h);
  assert.deepEqual(s2.map(s => [s.uid, s.points, s.buchholz, s.h2h]), [['Z', 2, 4, 1], ['W', 2, 4, 0], ['X', 1, 5, 1], ['Y', 1, 5, 0]]);
  // Fully level (no game between them): rating.
  const L = [ent('L1', 1250, 2), ent('L2', 1350, 1)];
  const s3 = swissStandings(L, []);
  assert.equal(s3[0].uid, 'L2');
});

// ── single elimination ───────────────────────────────────────────────────────────────
test('elimination: seeded bracket, byes for top seeds, higher seed wins a draw, standings by round out', () => {
  assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(bracketOrder(4), [1, 4, 2, 3]);
  const players = field(6); // seeds p1..p6
  const r1 = elimFirstRound(players);
  assert.equal(r1.length, 4);
  const byes = r1.filter(p => p.result === 'bye').map(p => p.a).sort();
  assert.deepEqual(byes, ['p1', 'p2'], 'the top two seeds skip round 1');
  assert.deepEqual(r1.filter(p => p.b).map(key).sort(), ['p3|p6', 'p4|p5']);
  const seedOf = (u: string) => players.find(p => p.uid === u)!.seed;
  const done1 = r1.map(p => (p.result ? p : { ...p, result: (p.a === 'p4' ? 'draw' : 'b') as Pairing['result'] }));
  const r2 = elimNextRound(done1, seedOf);
  assert.equal(r2.length, 2);
  assert.deepEqual(r2.map(key).sort(), ['p1|p4', 'p2|p6'], 'p4 (higher seed) goes through the draw; p6 upset p3');
  const done2 = r2.map(p => ({ ...p, result: 'a' as const }));
  const r3 = elimNextRound(done2, seedOf);
  assert.equal(r3.length, 1); assert.equal(key(r3[0]), 'p1|p2');
  const final = [{ ...r3[0], result: 'b' as const }];
  assert.deepEqual(elimNextRound(final, seedOf), [], 'the final is the last round');
  const st = elimStandings(players, [...done1, ...done2, ...final]);
  const place = (u: string) => st.find(s => s.uid === u)!.place;
  assert.equal(st[0].uid, r3[0].b); assert.equal(place(r3[0].a), 2);
  assert.equal(place('p4'), 3); assert.equal(place('p6'), 3);
  assert.equal(place('p3'), 5); assert.equal(place('p5'), 5);
});

// ── lifecycle (pure) ─────────────────────────────────────────────────────────────────
test('lifecycle: gates, start, results recorded once, a no-show is withdrawn', () => {
  let n = 0; const id = () => `m${++n}`;
  const made = T.newTourney({ id: 't', game: 'checkers', gameTitle: 'Checkers', by: 'admin', now: NOW, input: { startsAt: NOW + DAY, gate: { minTier: 'Gold', minDedication: 20 } } });
  assert.ok(!('error' in made)); let d = made as T.TourneyDoc;
  assert.equal(d.reward.title, 'Checkers Champion — Dec 2026'); assert.equal(d.reward.rewardId, 'tourney-checkers-champion');
  const gold = rankFor('checkers', { ...emptyStats(), rating: 1320, rated: 12, lastAt: NOW - DAY }, NOW);
  const silver = rankFor('checkers', { ...emptyStats(), rating: 1200, rated: 12, lastAt: NOW - DAY }, NOW);
  const app = (uid: string, rank = gold, dedication = 50, isChild = false): T.Applicant => ({ uid, name: uid, rating: rank.rating, isChild, rank, dedication });
  assert.match(T.entryProblem(d, app('s', silver), NOW)!, /Gold/);
  assert.match(T.entryProblem(d, app('lazy', gold, 5), NOW)!, /Dedication/);
  assert.match(T.entryProblem(d, app('kid', gold, 50, true), NOW)!, /adults/);
  for (const u of ['a', 'b', 'c', 'd']) { const st = T.register(d, app(u), NOW); assert.ok(st.ok); d = (st as any).doc; }
  assert.equal(T.statusAt(d, NOW), 'open');
  const started = T.start(d, NOW + DAY, id); assert.ok(started.ok); d = (started as any).doc;
  assert.equal(d.status, 'running'); assert.equal(d.rounds, 2); assert.equal(d.round, 1);
  assert.ok(!T.register(d, app('late'), NOW + DAY).ok, 'registration closes at the start');
  const [p1, p2] = d.pairings;
  // p1: seat 1 timed out after only the opener moved → no-show, withdrawn.
  const once = T.record(d, { matchId: p1.matchId, winnerUid: p1.a, draw: false, reason: 'timeout', moves: 1 }, NOW + DAY)!;
  assert.equal(once.pairings[0].result, 'a'); assert.equal(once.pairings[0].reason, 'noshow');
  assert.ok(once.entrants.find(e => e.uid === p1.b)!.dropped);
  assert.equal(T.record(once, { matchId: p1.matchId, winnerUid: p1.b, draw: false, reason: 'line', moves: 30 }, NOW + DAY), null, 'a result is written once');
  assert.equal(T.closeRound(once, NOW + DAY, id), null, 'round still open');
  d = T.record(once, { matchId: p2.matchId, winnerUid: '', draw: true, reason: 'draw', moves: 80 }, NOW + DAY)!;
  d = T.closeRound(d, NOW + DAY, id)!;
  assert.equal(d.round, 2);
  const r2 = d.pairings.filter(p => p.round === 2);
  assert.equal(r2.length, 2); assert.ok(r2.some(p => p.result === 'bye'), '3 active players → a bye');
  assert.ok(!r2.some(p => p.a === p1.b || p.b === p1.b));
});

test('lifecycle: too few players cancels at the start', () => {
  const d = T.newTourney({ id: 't', game: 'chess', gameTitle: 'Chess', by: 'admin', now: NOW, input: { startsAt: NOW, minPlayers: 4 } }) as T.TourneyDoc;
  const st = T.start(d, NOW, () => 'x');
  assert.ok(st.ok); assert.equal((st as any).doc.status, 'cancelled');
});

// ── through the router ───────────────────────────────────────────────────────────────
async function harness() {
  const store = memoryGamerStore();
  let clock = Date.UTC(2026, 11, 7, 15);
  const app = express(); app.use(express.json());
  app.use('/api/gamer', createGamerRouter({
    store, now: () => clock, verify: async t => (t.startsWith('tok-') ? t.slice(4) : null),
    userCard: async uid => ({ name: `Name ${uid}`, isChild: uid.startsWith('kid') }), isAdmin: async uid => uid === 'admin',
  }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/gamer`;
  const call = async (uid: string | null, method: string, path: string, body?: object) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer tok-${uid}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() as any };
  };
  return { store, call, now: () => clock, tick: (ms: number) => { clock += ms; }, close: () => server.close() };
}

test('router: admin-only create, gates, kids, unregister, auto-start when polled', async () => {
  const h = await harness();
  try {
    const startsAt = h.now() + 3600_000;
    assert.equal((await h.call('p1', 'POST', '/tourney', { game: 'checkers', startsAt })).status, 403);
    assert.equal((await h.call('admin', 'POST', '/tourney', { game: 'nope', startsAt })).status, 400);
    const gated = (await h.call('admin', 'POST', '/tourney', { game: 'checkers', startsAt, gate: { minTier: 'Gold' }, name: 'Dedicated only' })).json.tourney;
    const g = await h.call('p1', 'POST', `/tourney/${gated.id}/register`);
    assert.equal(g.status, 409); assert.match(g.json.error, /Gold/);
    const adults = (await h.call('admin', 'POST', '/tourney', { game: 'checkers', startsAt })).json.tourney;
    assert.equal((await h.call('kid1', 'POST', `/tourney/${adults.id}/register`)).status, 409);
    const kids = (await h.call('admin', 'POST', '/tourney', { game: 'checkers', startsAt, kidsOk: true, format: 'elim' })).json.tourney;
    const k = await h.call('kid1', 'POST', `/tourney/${kids.id}/register`);
    assert.equal(k.status, 200); assert.equal(k.json.me.registered, true);
    assert.equal(k.json.tourney.entrants[0].name, 'Player', 'children are never named');
    await h.call('p1', 'POST', `/tourney/${kids.id}/register`);
    await h.call('p2', 'POST', `/tourney/${kids.id}/register`);
    const un = await h.call('p2', 'POST', `/tourney/${kids.id}/unregister`);
    assert.equal(un.json.tourney.players, 2); assert.equal(un.json.me.registered, false);
    const list = (await h.call(null, 'GET', '/tourney?status=open')).json.tourneys;
    assert.equal(list.length, 3);
    // Not started before its time; started by the first read after it.
    assert.equal((await h.call(null, 'GET', `/tourney/${kids.id}`)).json.tourney.status, 'open');
    h.tick(3600_000 + 1);
    const live = (await h.call(null, 'GET', `/tourney/${kids.id}`)).json.tourney;
    assert.equal(live.status, 'running'); assert.equal(live.format, 'elim'); assert.equal(live.rounds, 1);
    const me = (await h.call('kid1', 'GET', `/tourney/${kids.id}/me`)).json;
    assert.ok(me.matchId); assert.equal(me.opponent.uid, 'p1');
    const m = (await h.call('kid1', 'GET', `/match/${me.matchId}`)).json.match;
    assert.equal(m.tourneyId, kids.id); assert.equal(m.rated, true); assert.equal(m.status, 'active');
    // An event nobody joined is cancelled when it comes due.
    assert.equal((await h.call(null, 'GET', `/tourney/${gated.id}`)).json.tourney.status, 'cancelled');
    assert.equal((await h.call('p1', 'POST', `/tourney/${adults.id}/start`)).status, 403);
  } finally { h.close(); }
});

test('router: an 8-player Swiss checkers event plays to the end — bots, a no-show, standings, ledger titles', async () => {
  const h = await harness();
  const g = tableGame('checkers')!;
  try {
    const t = (await h.call('admin', 'POST', '/tourney', { game: 'checkers', name: 'December Checkers Open', startsAt: h.now() + 60_000 })).json.tourney;
    assert.equal(t.status, 'open');
    const players = Array.from({ length: 8 }, (_, i) => `p${i + 1}`);
    for (const u of players) assert.equal((await h.call(u, 'POST', `/tourney/${t.id}/register`)).status, 200);
    const noShow = 'p8';
    const st = await h.call('admin', 'POST', `/tourney/${t.id}/start`);
    assert.equal(st.status, 200); assert.equal(st.json.tourney.status, 'running'); assert.equal(st.json.tourney.rounds, 3);

    let guard = 0, finished: any = null;
    while (guard++ < 20_000) {
      const tv = (await h.call(null, 'GET', `/tourney/${t.id}`)).json.tourney;
      if (tv.status === 'finished') { finished = tv; break; }
      let moved = 0;
      for (const u of players) {
        if (u === noShow) continue;
        const me = (await h.call(u, 'GET', `/tourney/${t.id}/me`)).json;
        if (!me.matchId || me.result) continue;
        const m = (await h.call(u, 'GET', `/match/${me.matchId}`)).json;
        if (m.match.status !== 'active' || g.seatToMove(m.match.state) !== m.you) continue;
        const r = await h.call(u, 'POST', `/match/${me.matchId}/move`, { move: g.botMove(m.match.state, m.you), v: m.match.v });
        assert.equal(r.status, 200, JSON.stringify(r.json));
        moved++; h.tick(500);
      }
      if (!moved) h.tick(61_000); // only the no-show's clock is left running
    }
    assert.ok(finished, 'tournament finished');
    assert.equal(finished.round, 3);
    const s = (await h.call(null, 'GET', `/tourney/${t.id}/standings`)).json;
    assert.equal(s.status, 'finished'); assert.equal(s.awarded, true);
    assert.equal(s.standings.length, 8);
    assert.deepEqual(s.standings.map((x: any) => x.place), [1, 2, 3, 4, 5, 6, 7, 8]);
    // 4 games a round (round 1: four matches; rounds 2–3: three matches + a bye) → 12 points handed out.
    assert.equal(s.standings.reduce((a: number, x: any) => a + x.points, 0), 12);
    for (let i = 1; i < s.standings.length; i++) assert.ok(s.standings[i - 1].points >= s.standings[i].points);
    // The no-show forfeited round 1 and was withdrawn: no later pairings, last place, zero points.
    const ns = s.standings.find((x: any) => x.uid === noShow);
    assert.equal(ns.points, 0); assert.equal(ns.dropped, true); assert.equal(ns.losses, 1);
    const pairs = finished.pairings as Pairing[];
    const nsPair = pairs.find(p => p.a === noShow || p.b === noShow)!;
    assert.equal(nsPair.reason, 'noshow');
    assert.equal(pairs.filter(p => p.a === noShow || p.b === noShow).length, 1);
    assert.equal(pairs.filter(p => p.result === 'bye').length, 2, 'rounds 2 and 3 each had a bye');
    const seen = new Set<string>();
    for (const p of pairs.filter(x => x.b)) { assert.ok(!seen.has(key(p)), 'no rematch'); seen.add(key(p)); }

    // Ledger: everyone has a TOURNEY_RESULT; the champion's carries the title and the reward id. Chains verify.
    const champ = s.standings[0].uid;
    for (const x of s.standings) {
      const hist = (await h.call(null, 'GET', `/history/${x.uid}?limit=100`)).json.entries;
      const ev = hist.filter((e: any) => e.event === 'TOURNEY_RESULT');
      assert.equal(ev.length, 1, `${x.uid}: one result`);
      assert.equal(ev[0].rank, x.place); assert.equal(ev[0].players, 8); assert.equal(ev[0].tourneyId, t.id);
      if (x.uid === champ) { assert.equal(ev[0].title, 'Checkers Champion — Dec 2026'); assert.equal(ev[0].rewardId, 'tourney-checkers-champion'); }
      else assert.equal(ev[0].title, undefined);
      // Each refereed tournament game hit the ledger exactly once.
      const games = hist.filter((e: any) => e.event === 'MATCH_RESULT').length;
      const played = pairs.filter(p => p.b && (p.a === x.uid || p.b === x.uid)).length;
      assert.equal(games, played, `${x.uid}: one MATCH_RESULT per tournament game`);
      assert.equal((await h.call(null, 'GET', `/verify/${x.uid}`)).json.chain.ok, true);
    }
    const ranks = (await h.call(null, 'GET', `/tourney/ranks/${champ}`)).json;
    assert.deepEqual(ranks.titles, ['Checkers Champion — Dec 2026']);
    assert.deepEqual(ranks.rewards, ['tourney-checkers-champion']);
    assert.equal(ranks.tourneys, 1);
    const ck = ranks.ranks.find((r: any) => r.game === 'checkers');
    assert.equal(ck.status, 'placement', 'three games is not enough to hold a rank');
    assert.ok(ranks.dedication.score > 0 && ranks.dedication.days30 === 1);
    // Polling a finished event again changes nothing and awards nothing twice.
    await h.call(null, 'GET', `/tourney/${t.id}/standings`);
    const again = (await h.call(null, 'GET', `/history/${champ}?limit=100`)).json.entries.filter((e: any) => e.event === 'TOURNEY_RESULT');
    assert.equal(again.length, 1);
  } finally { h.close(); }
});

test('router: ladder lists only active ranks, best first', async () => {
  const h = await harness();
  try {
    const profiles = h.store.cas('gamerProfiles');
    const mk = (uid: string, rating: number, rated: number, lastAt: number, pub = true) =>
      profiles.put(uid, { uid, name: uid, public: pub, ratings: { spades: rating }, fold: { ...emptyFold(), games: { spades: { ...emptyStats(), rating, rated, lastAt } } } }, null);
    const t = h.now();
    await mk('gm', 1850, 50, t - DAY);
    await mk('gold', 1320, 15, t - 2 * DAY);
    await mk('stale', 1900, 80, t - 40 * DAY);
    await mk('new', 1700, 4, t - DAY);
    await mk('kid', 1600, 30, t - DAY, false);
    const lad = (await h.call(null, 'GET', '/tourney/ladder?game=spades')).json.players;
    assert.deepEqual(lad.map((p: any) => [p.uid, p.tier]), [['gm', 'Grandmaster'], ['gold', 'Gold']]);
    const top = (await h.call(null, 'GET', '/tourney/ladder?game=spades&tier=Diamond')).json.players;
    assert.deepEqual(top.map((p: any) => p.uid), ['gm']);
    assert.equal((await h.call(null, 'GET', '/tourney/ladder?game=zzz')).status, 400);
    const r = (await h.call(null, 'GET', '/tourney/ranks/stale')).json;
    assert.equal(r.ranks[0].status, 'inactive'); assert.equal(r.ranks[0].tier, 'Grandmaster');
  } finally { h.close(); }
});
