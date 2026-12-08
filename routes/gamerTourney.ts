// Plajah Gamer Network — ranks, ladders and tournaments. Mounted by createGamerRouter at /api/gamer/tourney.
// Pure logic lives in services/gamerNet/tourney/ (ranks.ts, pairing.ts, tourney.ts); this file only stores
// tournament docs (CAS, like matches) and turns pairings into refereed matches through the gamer router.
//
//   GET    /tourney?status=&game=           tournaments, soonest/newest first → { tourneys }
//   GET    /tourney/ranks/:uid              every game's rank + Dedication + titles/rewards → { ranks, dedication, titles, rewards, tourneys }
//   GET    /tourney/ladder?game=X&limit=50  top ranked players in a game (active ranks only) → { game, players }
//   POST   /tourney                         create (platform admin) → { tourney }
//   GET    /tourney/:id                     one tournament (+ my entry / eligibility when signed in) → { tourney, me }
//   POST   /tourney/:id/register            sign up (gates: kidsOk, min rank, min Dedication) → { tourney, me }
//   POST   /tourney/:id/unregister          withdraw before the start → { tourney, me }
//   POST   /tourney/:id/start               start now (admin) → { tourney }
//   POST   /tourney/:id/cancel              cancel (admin) → { tourney }
//   GET    /tourney/:id/me                  my current pairing + match id → { status, round, rounds, pairing, opponent, matchId, seat, bye, result }
//   GET    /tourney/:id/standings           live / final standings → { status, round, rounds, standings }
//
// Reads of a tournament also move it along: they start it once its start time has passed, apply expired move
// clocks to the round's matches (a no-show forfeits), close a finished round and pair the next. A tournament
// match reports its result to the tournament from the match settle step (onMatchSettled), exactly once: the
// pairing's result is written inside a CAS only while it is still empty.

import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { casUpdate } from '../services/casCore';
import type { GamerStore } from '../services/gamerNet/store';
import type { GamerEventBody, GamerEntry } from '../services/gamerNet/ledger';
import { emptyFold, type GamerFold } from '../services/gamerNet/score';
import { START_RATING } from '../services/gamerNet/rating';
import { gameRules } from '../services/gamerNet/registry';
import type { MatchDoc } from '../services/gamerNet/match';
import { rankFor, ranksOf, dedicationOf, heldTier, isTier, tierIndex } from '../services/gamerNet/tourney/ranks';
import * as T from '../services/gamerNet/tourney/tourney';

export interface TourneyDeps {
  store: GamerStore;
  now: () => number;
  needUid(req: Request, res: Response): Promise<string | null>;
  uidOf(req: Request): Promise<string | null>;
  isAdmin?(uid: string): Promise<boolean>;
  /** The caller's gamer profile, created on first use. */
  profile(uid: string): Promise<Record<string, any> | null>;
  appendEvent(uid: string, body: GamerEventBody): Promise<{ entry: GamerEntry; fold: GamerFold } | null>;
  /** Create a rated, refereed match (seat0 opens) tagged with the tournament. Idempotent on id. */
  createMatch(p: { id: string; game: string; seat0: string; seat1: string; tourneyId: string; round: number }): Promise<boolean>;
  /** Read a match, applying an expired move clock first (which settles it). Null when it doesn't exist. */
  pokeMatch(id: string): Promise<MatchDoc | null>;
  /** The gamer router calls hook.settled(doc) once a tournament match has settled. */
  hook: { settled?: (doc: MatchDoc) => Promise<void> };
}

const TOURNEYS = 'gamerTourneys', PROFILES = 'gamerProfiles';
const s = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

export function createTourneyRouter(deps: TourneyDeps): Router {
  const { store, now } = deps;
  const r = Router();
  const admin = async (uid: string) => (await (deps.isAdmin?.(uid) ?? Promise.resolve(false)).catch(() => false)) === true;
  const load = async (id: string) => (await store.get(TOURNEYS, id)) as T.TourneyDoc | null;

  /** Advance a tournament through a pure step inside a CAS. Returns the doc written, or null (no change / gone). */
  async function change(id: string, fn: (d: T.TourneyDoc) => T.TourneyDoc | null): Promise<T.TourneyDoc | null> {
    const box: { doc: T.TourneyDoc | null } = { doc: null };
    const out = await casUpdate(store.cas(TOURNEYS), id, cur => {
      box.doc = null;
      if (!cur) return { abort: true, result: null };
      const next = fn(cur as T.TourneyDoc);
      if (!next || next === cur) return { abort: true, result: null };
      box.doc = next;
      return { patch: next as unknown as Record<string, any>, result: null };
    });
    return out.ok ? box.doc : null;
  }

  /** Make sure every open pairing of the current round has its match (idempotent: createOnce). */
  async function ensureMatches(d: T.TourneyDoc): Promise<void> {
    if (d.status !== 'running') return;
    await Promise.all(d.pairings.filter(p => p.round === d.round && !p.result && p.matchId && p.b)
      .map(p => deps.createMatch({ id: p.matchId, game: d.game, seat0: p.a, seat1: p.b, tourneyId: d.id, round: p.round })));
  }

  const outcomeOf = (m: MatchDoc): T.MatchOutcome => ({
    matchId: m.id, winnerUid: m.winnerSeat === null || m.winnerSeat === undefined ? '' : m.players[m.winnerSeat] ?? '',
    draw: m.winnerSeat === null || m.winnerSeat === undefined, reason: String(m.endReason ?? ''), moves: m.moves,
  });

  /** Write TOURNEY_RESULT for every finisher (idempotent per player: key tourney:<id>), then mark it awarded. */
  async function award(d: T.TourneyDoc): Promise<void> {
    if (d.status !== 'finished' || d.awarded) return;
    const n = d.standings.length;
    for (const st of d.standings) {
      const champ = st.place === 1;
      await deps.appendEvent(st.uid, {
        event: 'TOURNEY_RESULT', uid: st.uid, at: d.finishedAt, key: `tourney:${d.id}`, source: 'first-party', game: d.game,
        tourneyId: d.id, rank: st.place, players: n, note: d.name,
        ...(champ ? { title: d.reward.title, rewardId: d.reward.rewardId } : {}),
      });
    }
    await change(d.id, cur => (cur.awarded ? null : { ...cur, awarded: true, v: cur.v + 1, updatedAt: now() }));
  }

  const startStep = (cur: T.TourneyDoc): T.TourneyDoc | null => { const st = T.start(cur, now(), randomUUID); return st.ok ? st.doc : null; };

  /**
   * Move a tournament along: auto-start when due, (poke) apply expired clocks to this round's matches and pick
   * up finished ones, close the round / pair the next, award a finished event. Safe to call from anywhere and
   * concurrently: every transition is a CAS on the doc and a no-op once done.
   */
  async function advance(id: string, poke: boolean): Promise<T.TourneyDoc | null> {
    for (let pass = 0; pass < 8; pass++) {
      const d = await load(id); if (!d) return null;
      if (T.dueToStart(d, now())) {
        const started = await change(id, cur => (T.dueToStart(cur, now()) ? startStep(cur) : null));
        if (started) await ensureMatches(started);
        continue;
      }
      if (d.status === 'running') {
        if (poke) {
          for (const p of d.pairings.filter(x => x.round === d.round && !x.result && x.matchId)) {
            const m = await deps.pokeMatch(p.matchId);
            if (!m) { await ensureMatches(d); continue; }
            if (m.status === 'done') await change(id, cur => T.record(cur, outcomeOf(m), now()));
          }
        }
        const closed = await change(id, cur => T.closeRound(cur, now(), randomUUID));
        if (closed) { await ensureMatches(closed); continue; }
        return (await load(id)) ?? d;
      }
      if (d.status === 'finished' && !d.awarded) { await award(d); return (await load(id)) ?? d; }
      return d;
    }
    return load(id);
  }

  deps.hook.settled = async (m: MatchDoc) => {
    if (!m.tourneyId || m.status !== 'done') return;
    const written = await change(m.tourneyId, cur => T.record(cur, outcomeOf(m), now()));
    if (written) await advance(m.tourneyId, false);
  };

  const publicDoc = (d: T.TourneyDoc) => ({
    ...d, status: T.statusAt(d, now()),
    entrants: d.entrants.map(e => ({ ...e, name: e.isChild ? 'Player' : e.name })),
    standings: d.standings.map(x => ({ ...x, name: d.entrants.find(e => e.uid === x.uid)?.isChild ? 'Player' : x.name })),
    players: d.entrants.length, serverNow: now(),
  });

  async function applicant(uid: string, game: string): Promise<T.Applicant | null> {
    const p = await deps.profile(uid); if (!p) return null;
    const fold: GamerFold = p.fold ?? emptyFold();
    const rank = rankFor(game, fold.games?.[game], now());
    return { uid, name: String(p.name || 'Player'), rating: fold.games?.[game]?.rating ?? START_RATING, isChild: p.isChild === true, rank, dedication: dedicationOf(fold.activity, now()).score };
  }

  const meView = (d: T.TourneyDoc, uid: string, a: T.Applicant | null) => ({
    registered: d.entrants.some(e => e.uid === uid),
    eligible: a ? !T.entryProblem({ ...d, entrants: d.entrants.filter(e => e.uid !== uid) }, a, now()) : false,
    problem: a ? T.entryProblem({ ...d, entrants: d.entrants.filter(e => e.uid !== uid) }, a, now()) ?? '' : 'No gamer profile',
    rank: a ? { status: a.rank.status, tier: heldTier(a.rank), rating: a.rank.rating, placementLeft: a.rank.placementLeft } : null,
    dedication: a?.dedication ?? 0,
  });

  // ───────────────────────────────────────────── ranks + ladder
  r.get('/ranks/:uid', async (req, res) => {
    const uid = s(req.params.uid, 128);
    const p = await store.get(PROFILES, uid);
    if (!p) { res.status(404).json({ error: 'No gamer profile yet' }); return; }
    const fold: GamerFold = p.fold ?? emptyFold();
    const { ranks, dedication } = ranksOf(fold, now());
    res.json({ uid, name: p.public === false ? 'Player' : p.name, ranks, dedication, titles: fold.titles ?? [], rewards: fold.rewards ?? [], tourneys: fold.tourneys ?? 0 });
  });

  r.get('/ladder', async (req, res) => {
    const game = s(req.query.game, 20);
    if (!gameRules(game)) { res.status(400).json({ error: 'Unknown game' }); return; }
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    const tier = isTier(req.query.tier) ? req.query.tier : null;
    const field = `ratings.${game}`;
    // Same index as /leaderboard (a <= bound + order on one field). Over-fetch: inactive and placement ranks drop out.
    const rows = await store.query(PROFILES, [{ field, value: 1e9, op: 'LESS_THAN_OR_EQUAL' }], Math.min(500, limit * 5), { field, direction: 'DESCENDING' });
    const t = now();
    const players = rows.map(x => x.data).filter(p => p.public !== false)
      .map(p => ({ p, rank: rankFor(game, p.fold?.games?.[game], t) }))
      .filter(x => x.rank.status === 'active' && (!tier || tierIndex(x.rank.tier!) >= tierIndex(tier)))
      .slice(0, limit)
      .map(({ p, rank }, i) => {
        const g = p.fold?.games?.[game] ?? {};
        return { place: i + 1, uid: p.uid, name: p.name, photo: p.photo || '', tier: rank.tier, rating: rank.rating, rated: rank.rated, wins: g.wins ?? 0, losses: g.losses ?? 0, draws: g.draws ?? 0, lastAt: rank.lastAt, dedication: dedicationOf(p.fold?.activity, t).score };
      });
    res.json({ game, players });
  });

  // ───────────────────────────────────────────── tournaments
  r.get('/', async (req, res) => {
    const status = s(req.query.status, 12), game = s(req.query.game, 20);
    const rows = await store.query(TOURNEYS, [{ field: 'startsAt', value: 1e15, op: 'LESS_THAN_OR_EQUAL' }], 100, { field: 'startsAt', direction: 'DESCENDING' });
    const t = now();
    const list = rows.map(x => x.data as T.TourneyDoc)
      .filter(d => (!game || d.game === game) && (!status || T.statusAt(d, t) === status))
      .map(d => ({ id: d.id, name: d.name, game: d.game, gameTitle: d.gameTitle, format: d.format, status: T.statusAt(d, t), opensAt: d.opensAt, startsAt: d.startsAt, players: d.entrants.length, maxPlayers: d.maxPlayers, round: d.round, rounds: d.rounds, kidsOk: d.kidsOk, gate: d.gate, reward: d.reward }));
    res.json({ tourneys: list, serverNow: t });
  });

  r.post('/', async (req, res) => {
    const uid = await deps.needUid(req, res); if (!uid) return;
    if (!(await admin(uid))) { res.status(403).json({ error: 'Only platform admins can create tournaments for now' }); return; }
    const game = s(req.body?.game, 20); const rules = gameRules(game);
    if (!rules) { res.status(400).json({ error: 'Unknown game' }); return; }
    const doc = T.newTourney({ id: randomUUID(), game, gameTitle: rules.title, by: uid, now: now(), input: req.body ?? {} });
    if ('error' in doc) { res.status(400).json({ error: doc.error }); return; }
    if ((await store.createOnce(TOURNEYS, doc.id, doc as unknown as Record<string, unknown>)) !== 'created') { res.status(503).json({ error: 'Could not create the tournament' }); return; }
    res.json({ tourney: publicDoc(doc) });
  });

  r.get('/:id', async (req, res) => {
    const d = await advance(s(req.params.id, 64), true);
    if (!d) { res.status(404).json({ error: 'Tournament not found' }); return; }
    const uid = await deps.uidOf(req);
    res.json({ tourney: publicDoc(d), me: uid ? meView(d, uid, await applicant(uid, d.game)) : null });
  });

  const entry = (kind: 'register' | 'unregister') => async (req: Request, res: Response) => {
    const uid = await deps.needUid(req, res); if (!uid) return;
    const id = s(req.params.id, 64);
    const d0 = await load(id); if (!d0) { res.status(404).json({ error: 'Tournament not found' }); return; }
    const a = await applicant(uid, d0.game);
    if (!a) { res.status(503).json({ error: 'Profile store unavailable' }); return; }
    const box: { err: { error: string; status: number } | null } = { err: null };
    const out = await casUpdate(store.cas(TOURNEYS), id, cur => {
      box.err = null;
      if (!cur) { box.err = { error: 'Tournament not found', status: 404 }; return { abort: true, result: null }; }
      const st = kind === 'register' ? T.register(cur as T.TourneyDoc, a, now()) : T.unregister(cur as T.TourneyDoc, uid, now());
      if (st.ok === false) { box.err = { error: st.error, status: st.status }; return { abort: true, result: null }; }
      if (st.doc === cur) return { abort: true, result: null };
      return { patch: st.doc as unknown as Record<string, any>, result: null };
    });
    if (box.err) { res.status(box.err.status).json({ error: box.err.error }); return; }
    if (!out.ok && 'reason' in out && out.reason !== 'ABORT') { res.status(503).json({ error: 'The tournament is busy — try again' }); return; }
    const d = (await load(id))!;
    res.json({ tourney: publicDoc(d), me: meView(d, uid, a) });
  };
  r.post('/:id/register', entry('register'));
  r.post('/:id/unregister', entry('unregister'));

  r.post('/:id/start', async (req, res) => {
    const uid = await deps.needUid(req, res); if (!uid) return;
    if (!(await admin(uid))) { res.status(403).json({ error: 'Only platform admins can start tournaments' }); return; }
    const id = s(req.params.id, 64);
    const d0 = await load(id); if (!d0) { res.status(404).json({ error: 'Tournament not found' }); return; }
    const started = await change(id, startStep);
    if (!started) { res.status(409).json({ error: 'Already started or over' }); return; }
    await ensureMatches(started);
    const d = await advance(id, false);
    res.json({ tourney: publicDoc(d ?? started) });
  });

  r.post('/:id/cancel', async (req, res) => {
    const uid = await deps.needUid(req, res); if (!uid) return;
    if (!(await admin(uid))) { res.status(403).json({ error: 'Only platform admins can cancel tournaments' }); return; }
    const id = s(req.params.id, 64);
    const done = await change(id, cur => { const st = T.cancel(cur, now(), s(req.body?.reason, 200)); return st.ok ? st.doc : null; });
    if (!done) { res.status(409).json({ error: 'Not found or already over' }); return; }
    res.json({ tourney: publicDoc(done) });
  });

  r.get('/:id/me', async (req, res) => {
    const uid = await deps.needUid(req, res); if (!uid) return;
    const d = await advance(s(req.params.id, 64), true);
    if (!d) { res.status(404).json({ error: 'Tournament not found' }); return; }
    const { pairing, opponent, seat } = T.pairingFor(d, uid);
    const opp = d.entrants.find(e => e.uid === opponent);
    const mine = d.entrants.find(e => e.uid === uid);
    res.json({
      status: T.statusAt(d, now()), round: d.round, rounds: d.rounds, registered: !!mine, dropped: !!mine?.dropped,
      pairing, matchId: pairing?.matchId ?? '', seat, bye: pairing?.result === 'bye', result: pairing?.result ?? '',
      opponent: opp ? { uid: opp.uid, name: opp.isChild ? 'Player' : opp.name, rating: opp.rating, seed: opp.seed } : null,
      place: d.standings.find(x => x.uid === uid)?.place ?? 0, serverNow: now(),
    });
  });

  r.get('/:id/standings', async (req, res) => {
    const d = await advance(s(req.params.id, 64), true);
    if (!d) { res.status(404).json({ error: 'Tournament not found' }); return; }
    const v = publicDoc(d);
    res.json({ status: v.status, round: d.round, rounds: d.rounds, format: d.format, standings: v.standings, reward: d.reward, awarded: d.awarded });
  });

  return r;
}
