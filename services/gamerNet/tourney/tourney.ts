// Tournament lifecycle — pure. scheduled → open (registration) → running (round by round) → finished,
// or cancelled when too few sign up. The server keeps one doc per tournament in gamerTourneys and only
// changes it through these functions inside a compare-and-swap, like matches (services/gamerNet/match.ts).
//
// Rewards are never money: no entry fees, no cash or crypto prizes (platform rule: Plajah holds no money).
// The winner gets a title on their profile and a tournament-only deck-skin id, both written to the ledger
// as a TOURNEY_RESULT event; every finisher gets a TOURNEY_RESULT with their place.

import {
  elimFirstRound, elimNextRound, elimRounds, elimStandings, pairSwiss, seedByRating, swissRounds, swissStandings,
  type Entrant, type Pairing, type PairResult, type Standing,
} from './pairing';
import { isTier, meetsTier, type Rank, type Tier } from './ranks';

export type TourneyFormat = 'swiss' | 'elim';
export type TourneyStatus = 'scheduled' | 'open' | 'running' | 'finished' | 'cancelled';

export interface TourneyDoc {
  id: string;
  game: string;
  gameTitle: string;
  name: string;
  format: TourneyFormat;
  /** Swiss: rounds to play (0 = ceil(log2(players)), fixed at the start). Elimination: set at the start. */
  rounds: number;
  status: TourneyStatus;
  opensAt: number;
  startsAt: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  v: number;
  /** Children may only enter events flagged kidsOk. */
  kidsOk: boolean;
  minPlayers: number;
  maxPlayers: number;
  /** "Dedicated players only": a held, active rank of at least minTier in this game, and Dedication ≥ minDedication. */
  gate: { minTier: Tier | ''; minDedication: number };
  reward: { title: string; rewardId: string };
  entrants: Entrant[];
  /** Current round (0 before the start). */
  round: number;
  pairings: Pairing[];
  standings: Standing[];
  startedAt: number;
  finishedAt: number;
  /** TOURNEY_RESULT events written for every finisher. */
  awarded: boolean;
  cancelReason?: string;
}

export const LIMITS = { minPlayers: 2, maxPlayers: 128, maxRounds: 12 } as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };

/** "Spades Champion — Dec 2026". */
export const championTitle = (gameTitle: string, at: number) => { const d = new Date(at); return `${gameTitle} Champion — ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** The tournament-only deck skin a champion unlocks (the locker UI maps ids to art). */
export const defaultRewardId = (game: string) => `tourney-${game}-champion`;

export interface CreateInput {
  game?: unknown; name?: unknown; format?: unknown; rounds?: unknown; opensAt?: unknown; startsAt?: unknown;
  kidsOk?: unknown; minPlayers?: unknown; maxPlayers?: unknown; gate?: { minTier?: unknown; minDedication?: unknown };
  reward?: { title?: unknown; rewardId?: unknown };
}

export function newTourney(p: { id: string; game: string; gameTitle: string; by: string; now: number; input: CreateInput }): TourneyDoc | { error: string } {
  const i = p.input;
  const format: TourneyFormat = i.format === 'elim' ? 'elim' : 'swiss';
  const startsAt = Number(i.startsAt) || p.now + 3600_000;
  const opensAt = i.opensAt === undefined ? p.now : Number(i.opensAt) || p.now;
  if (opensAt > startsAt) return { error: 'Registration must open before the start' };
  const minTier = i.gate?.minTier;
  if (minTier !== undefined && minTier !== '' && !isTier(minTier)) return { error: 'Unknown rank tier' };
  const minPlayers = int(i.minPlayers, LIMITS.minPlayers, LIMITS.maxPlayers, LIMITS.minPlayers);
  const maxPlayers = int(i.maxPlayers, minPlayers, LIMITS.maxPlayers, 64);
  const rewardId = clean(i.reward?.rewardId, 60).replace(/[^\w-]/g, '') || defaultRewardId(p.game);
  return {
    id: p.id, game: p.game, gameTitle: p.gameTitle, name: clean(i.name, 80) || `${p.gameTitle} ${format === 'swiss' ? 'Swiss' : 'Knockout'}`,
    format, rounds: format === 'swiss' ? int(i.rounds, 0, LIMITS.maxRounds, 0) : 0, status: 'scheduled', opensAt, startsAt,
    createdBy: p.by, createdAt: p.now, updatedAt: p.now, v: 1, kidsOk: i.kidsOk === true, minPlayers, maxPlayers,
    gate: { minTier: isTier(minTier) ? minTier : '', minDedication: int(i.gate?.minDedication, 0, 100, 0) },
    reward: { title: clean(i.reward?.title, 80) || championTitle(p.gameTitle, startsAt), rewardId },
    entrants: [], round: 0, pairings: [], standings: [], startedAt: 0, finishedAt: 0, awarded: false,
  };
}

/** The status as of `now`: a scheduled event whose registration window has opened reads as open. */
export const statusAt = (d: TourneyDoc, now: number): TourneyStatus => (d.status === 'scheduled' && now >= d.opensAt ? 'open' : d.status);
export const dueToStart = (d: TourneyDoc, now: number) => (d.status === 'scheduled' || d.status === 'open') && now >= d.startsAt;

export type Step = { ok: true; doc: TourneyDoc } | { ok: false; error: string; status: number };
const bump = (d: TourneyDoc, now: number, patch: Partial<TourneyDoc>): TourneyDoc => ({ ...d, ...patch, v: d.v + 1, updatedAt: now });

export interface Applicant { uid: string; name: string; rating: number; isChild: boolean; rank: Rank; dedication: number }

/** Why this player can't enter (null = they can). Also used to show eligibility before signing up. */
export function entryProblem(d: TourneyDoc, a: Applicant, now: number): string | null {
  const st = statusAt(d, now);
  if (st === 'scheduled') return 'Registration has not opened yet';
  if (st !== 'open') return 'Registration is closed';
  if (a.isChild && !d.kidsOk) return 'This tournament is for adults';
  if (d.gate.minTier && !meetsTier(a.rank, d.gate.minTier)) return `Needs an active ${d.gate.minTier} rank or higher in ${d.gameTitle}`;
  if (a.dedication < d.gate.minDedication) return `Needs a Dedication score of ${d.gate.minDedication}`;
  if (d.entrants.length >= d.maxPlayers) return 'This tournament is full';
  return null;
}

export function register(d: TourneyDoc, a: Applicant, now: number): Step {
  if (d.entrants.some(e => e.uid === a.uid)) return { ok: true, doc: d };
  const why = entryProblem(d, a, now); if (why) return { ok: false, error: why, status: 409 };
  const e: Entrant = { uid: a.uid, name: a.isChild ? 'Player' : a.name, rating: a.rating, seed: 0, joinedAt: now, ...(a.isChild ? { isChild: true } : {}) };
  return { ok: true, doc: bump(d, now, { status: 'open', entrants: [...d.entrants, e] }) };
}

export function unregister(d: TourneyDoc, uid: string, now: number): Step {
  const st = statusAt(d, now);
  if (st !== 'open' && st !== 'scheduled') return { ok: false, error: 'The tournament has started', status: 409 };
  if (!d.entrants.some(e => e.uid === uid)) return { ok: true, doc: d };
  return { ok: true, doc: bump(d, now, { entrants: d.entrants.filter(e => e.uid !== uid) }) };
}

const withIds = (ps: Pairing[], newId: () => string) => ps.map(p => (p.b && !p.matchId ? { ...p, matchId: newId() } : p));

/** Start now: seed by rating, fix the round count, pair round 1. Too few players → cancelled. */
export function start(d: TourneyDoc, now: number, newId: () => string): Step {
  if (d.status === 'running' || d.status === 'finished' || d.status === 'cancelled') return { ok: false, error: 'Already started', status: 409 };
  if (d.entrants.length < d.minPlayers) return { ok: true, doc: bump(d, now, { status: 'cancelled', cancelReason: `Needed ${d.minPlayers} players`, finishedAt: now }) };
  const entrants = seedByRating(d.entrants);
  const rounds = d.format === 'swiss' ? Math.min(d.rounds || swissRounds(entrants.length), entrants.length - 1 || 1) : elimRounds(entrants.length);
  const first = d.format === 'swiss' ? pairSwiss(entrants, [], 1) : elimFirstRound(entrants);
  const pairings = withIds(first, newId);
  return { ok: true, doc: bump(d, now, { status: 'running', entrants, rounds, round: 1, pairings, startedAt: now, standings: standingsOf({ ...d, entrants, pairings }) }) };
}

export const standingsOf = (d: Pick<TourneyDoc, 'format' | 'entrants' | 'pairings'>): Standing[] =>
  d.format === 'swiss' ? swissStandings(d.entrants, d.pairings) : elimStandings(d.entrants, d.pairings);

export interface MatchOutcome { matchId: string; winnerUid: string; draw: boolean; reason: string; moves: number }

/** Record a finished match once. Null when there is nothing to change (unknown match, or already recorded). */
export function record(d: TourneyDoc, o: MatchOutcome, now: number): TourneyDoc | null {
  if (d.status !== 'running') return null;
  const i = d.pairings.findIndex(p => p.matchId === o.matchId);
  if (i < 0 || d.pairings[i].result) return null;
  const p = d.pairings[i];
  const result: PairResult = o.draw || !o.winnerUid ? 'draw' : o.winnerUid === p.a ? 'a' : o.winnerUid === p.b ? 'b' : 'draw';
  // A clock that ran out on a player who never made a move (seat 0: no moves at all; seat 1: at most the
  // opener's): a no-show. They lose and, in Swiss, are withdrawn from later rounds (they stay in the standings).
  const noShow = o.reason === 'timeout' && (result === 'a' ? o.moves <= 1 : result === 'b' ? o.moves === 0 : false);
  const loser = result === 'a' ? p.b : result === 'b' ? p.a : '';
  const pairings = d.pairings.map((x, j) => (j === i ? { ...x, result, reason: noShow ? 'noshow' : o.reason } : x));
  const entrants = noShow && d.format === 'swiss' ? d.entrants.map(e => (e.uid === loser ? { ...e, dropped: true } : e)) : d.entrants;
  return bump(d, now, { pairings, entrants, standings: standingsOf({ ...d, entrants, pairings }) });
}

const current = (d: TourneyDoc) => d.pairings.filter(p => p.round === d.round);
export const roundDone = (d: TourneyDoc) => d.status === 'running' && current(d).every(p => !!p.result);

/** Close the current round once every pairing has a result: pair the next round, or finish. Null when not ready. */
export function closeRound(d: TourneyDoc, now: number, newId: () => string): TourneyDoc | null {
  if (!roundDone(d)) return null;
  const finish = () => bump(d, now, { status: 'finished', finishedAt: now, standings: standingsOf(d) });
  if (d.format === 'elim') {
    const seed = new Map(d.entrants.map(e => [e.uid, e.seed]));
    const next = elimNextRound(current(d), u => seed.get(u) ?? 1e9);
    if (!next.length) return finish();
    const pairings = [...d.pairings, ...withIds(next, newId)];
    return bump(d, now, { round: d.round + 1, pairings, standings: standingsOf({ ...d, pairings }) });
  }
  if (d.round >= d.rounds || d.entrants.filter(e => !e.dropped).length < 2) return finish();
  const pairings = [...d.pairings, ...withIds(pairSwiss(d.entrants, d.pairings, d.round + 1), newId)];
  return bump(d, now, { round: d.round + 1, pairings, standings: standingsOf({ ...d, pairings }) });
}

export function cancel(d: TourneyDoc, now: number, reason: string): Step {
  if (d.status === 'finished' || d.status === 'cancelled') return { ok: false, error: 'Already over', status: 409 };
  return { ok: true, doc: bump(d, now, { status: 'cancelled', cancelReason: reason || 'Cancelled by the organiser', finishedAt: now }) };
}

/** A player's pairing in the current round ('' fields when they have none). */
export function pairingFor(d: TourneyDoc, uid: string): { pairing: Pairing | null; opponent: string; seat: number } {
  const p = current(d).find(x => x.a === uid || x.b === uid) ?? null;
  if (!p) return { pairing: null, opponent: '', seat: -1 };
  return { pairing: p, opponent: p.a === uid ? p.b : p.a, seat: p.a === uid ? 0 : 1 };
}
