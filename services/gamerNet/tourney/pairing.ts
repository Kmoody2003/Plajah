// Tournament pairing and standings — pure. Swiss (score groups, no rematches, one bye per player) and
// single elimination (seeded by rating, byes to the top seeds). The route layer stores the pairings on the
// tournament doc and turns each one into a refereed match; nothing here touches storage or the clock.

export interface Entrant {
  uid: string;
  name: string;
  /** Rating in the tournament's game when the event started (seeding and the last tiebreak). */
  rating: number;
  /** 1 = top seed. 0 until the event starts. */
  seed: number;
  joinedAt: number;
  isChild?: boolean;
  /** Withdrawn after a no-show: kept in the standings, never paired again. */
  dropped?: boolean;
}

/** '' open · 'a' / 'b' that side won · 'draw' · 'bye' (a advances / scores a win, b is empty). */
export type PairResult = '' | 'a' | 'b' | 'draw' | 'bye';
export interface Pairing {
  round: number;
  table: number;
  /** Seat 0 of the match. */
  a: string;
  /** Seat 1; '' for a bye. */
  b: string;
  /** The refereed match ('' for a bye). */
  matchId: string;
  result: PairResult;
  /** How it ended: line, draw, timeout, resign, noshow, bye. */
  reason?: string;
}

export const WIN = 1, DRAW = 0.5;

/** Points each side scored in a finished pairing. */
export function pointsOf(p: Pairing): Record<string, number> {
  switch (p.result) {
    case 'a': return { [p.a]: WIN, ...(p.b ? { [p.b]: 0 } : {}) };
    case 'b': return { [p.a]: 0, [p.b]: WIN };
    case 'draw': return { [p.a]: DRAW, [p.b]: DRAW };
    case 'bye': return { [p.a]: WIN };
    default: return {};
  }
}

export function scoreTable(pairings: ReadonlyArray<Pairing>): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of pairings) for (const [u, pts] of Object.entries(pointsOf(p))) m.set(u, (m.get(u) ?? 0) + pts);
  return m;
}

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

// ───────────────────────────────────────────── Swiss
export const swissRounds = (players: number) => Math.max(1, Math.ceil(Math.log2(Math.max(2, players))));

/**
 * Pairings for the next Swiss round. Players are ordered by score, then rating; each is paired with the
 * highest-placed opponent they have not met, backtracking when a choice would strand someone. With an odd
 * count, the lowest-placed player who has not had a bye sits out with a win. Only if no rematch-free
 * pairing exists at all (tiny fields late in an event) are rematches allowed.
 */
export function pairSwiss(entrants: ReadonlyArray<Entrant>, history: ReadonlyArray<Pairing>, round: number): Pairing[] {
  const active = entrants.filter(e => !e.dropped);
  const pts = scoreTable(history);
  const order = [...active].sort((x, y) => (pts.get(y.uid) ?? 0) - (pts.get(x.uid) ?? 0) || y.rating - x.rating || x.seed - y.seed).map(e => e.uid);
  const met = new Set(history.filter(p => p.b).map(p => pairKey(p.a, p.b)));
  const hadBye = new Set(history.filter(p => p.result === 'bye').map(p => p.a));
  const seat0 = new Map<string, number>();
  for (const p of history) if (p.b) { seat0.set(p.a, (seat0.get(p.a) ?? 0) + 1); seat0.set(p.b, (seat0.get(p.b) ?? 0) - 1); }

  let budget = 50_000;
  const solve = (list: string[], allowRematch: boolean): Array<[string, string]> | null => {
    if (!list.length) return [];
    if (--budget < 0) return null;
    const [first, ...rest] = list;
    for (let i = 0; i < rest.length; i++) {
      if (!allowRematch && met.has(pairKey(first, rest[i]))) continue;
      const sub = solve([...rest.slice(0, i), ...rest.slice(i + 1)], allowRematch);
      if (sub) return [[first, rest[i]], ...sub];
    }
    return null;
  };

  const attempt = (allowRematch: boolean): { bye: string; pairs: Array<[string, string]> } | null => {
    budget = 50_000;
    if (order.length % 2 === 0) { const pairs = solve(order, allowRematch); return pairs ? { bye: '', pairs } : null; }
    const byeFirst = [...order].reverse();
    const candidates = [...byeFirst.filter(u => !hadBye.has(u)), ...byeFirst.filter(u => hadBye.has(u))];
    for (const bye of candidates) {
      budget = 50_000;
      const pairs = solve(order.filter(u => u !== bye), allowRematch);
      if (pairs) return { bye, pairs };
    }
    return null;
  };
  const plan = attempt(false) ?? attempt(true) ?? { bye: order.length % 2 ? order[order.length - 1] : '', pairs: [] };

  const out: Pairing[] = plan.pairs.map(([x, y], i) => {
    // Seat 0 (who opens) goes to whoever has opened less; the higher-placed player on a tie.
    const [a, b] = (seat0.get(y) ?? 0) < (seat0.get(x) ?? 0) ? [y, x] : [x, y];
    return { round, table: i + 1, a, b, matchId: '', result: '' as PairResult };
  });
  if (plan.bye) out.push({ round, table: out.length + 1, a: plan.bye, b: '', matchId: '', result: 'bye', reason: 'bye' });
  return out;
}

export interface Standing {
  place: number;
  uid: string;
  name: string;
  points: number;
  /** Sum of the points of every opponent faced (byes add nothing). */
  buchholz: number;
  /** Points scored against the players tied on points and Buchholz. */
  h2h: number;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  byes: number;
  dropped?: boolean;
  /** Single elimination: the round this player went out in (0 = champion / still in). */
  outRound?: number;
}

function records(entrants: ReadonlyArray<Entrant>, pairings: ReadonlyArray<Pairing>) {
  const pts = scoreTable(pairings);
  const rec = new Map(entrants.map(e => [e.uid, { wins: 0, losses: 0, draws: 0, byes: 0, opps: [] as string[] }]));
  for (const p of pairings) {
    if (!p.result) continue;
    const ra = rec.get(p.a), rb = p.b ? rec.get(p.b) : undefined;
    if (p.result === 'bye') { if (ra) { ra.byes++; ra.wins++; } continue; }
    ra?.opps.push(p.b); rb?.opps.push(p.a);
    if (p.result === 'draw') { if (ra) ra.draws++; if (rb) rb.draws++; }
    else if (p.result === 'a') { if (ra) ra.wins++; if (rb) rb.losses++; }
    else if (p.result === 'b') { if (rb) rb.wins++; if (ra) ra.losses++; }
  }
  return { pts, rec };
}

/** Swiss standings: points, then Buchholz, then head-to-head among the tied, then rating (then seed). */
export function swissStandings(entrants: ReadonlyArray<Entrant>, pairings: ReadonlyArray<Pairing>): Standing[] {
  const { pts, rec } = records(entrants, pairings);
  const rows: Standing[] = entrants.map(e => {
    const r = rec.get(e.uid)!;
    return {
      place: 0, uid: e.uid, name: e.name, points: pts.get(e.uid) ?? 0, buchholz: r.opps.reduce((a, o) => a + (pts.get(o) ?? 0), 0), h2h: 0,
      rating: e.rating, wins: r.wins, losses: r.losses, draws: r.draws, byes: r.byes, ...(e.dropped ? { dropped: true } : {}),
    };
  });
  // Head-to-head inside each group tied on points and Buchholz.
  const groups = new Map<string, Standing[]>();
  for (const s of rows) { const k = `${s.points}|${s.buchholz}`; groups.set(k, [...(groups.get(k) ?? []), s]); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const ids = new Set(g.map(s => s.uid));
    for (const p of pairings) {
      if (!p.b || !ids.has(p.a) || !ids.has(p.b)) continue;
      for (const [u, v] of Object.entries(pointsOf(p))) { const s = g.find(x => x.uid === u); if (s) s.h2h += v; }
    }
  }
  const seed = new Map(entrants.map(e => [e.uid, e.seed]));
  rows.sort((x, y) => y.points - x.points || y.buchholz - x.buchholz || y.h2h - x.h2h || y.rating - x.rating || (seed.get(x.uid) ?? 0) - (seed.get(y.uid) ?? 0));
  rows.forEach((s, i) => { s.place = i + 1; });
  return rows;
}

// ───────────────────────────────────────────── single elimination
/** Seed order for a bracket of `size` (a power of two): 8 → [1,8,4,5,2,7,3,6], so 1 and 2 can only meet in the final. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) { const n = order.length * 2 + 1; order = order.flatMap(s => [s, n - s]); }
  return order.slice(0, Math.max(1, size));
}
export const bracketSize = (players: number) => 2 ** Math.ceil(Math.log2(Math.max(2, players)));
export const elimRounds = (players: number) => Math.log2(bracketSize(players));

/** Entrants (any order) → seeds by rating (then earliest sign-up). */
export function seedByRating(entrants: ReadonlyArray<Entrant>): Entrant[] {
  return [...entrants].sort((x, y) => y.rating - x.rating || x.joinedAt - y.joinedAt || (x.uid < y.uid ? -1 : 1)).map((e, i) => ({ ...e, seed: i + 1 }));
}

/** Round 1 of the bracket. Missing seeds are byes, which by construction fall to the top seeds. */
export function elimFirstRound(seeded: ReadonlyArray<Entrant>): Pairing[] {
  const bySeed = new Map(seeded.map(e => [e.seed, e.uid]));
  const order = bracketOrder(bracketSize(seeded.length));
  const out: Pairing[] = [];
  for (let i = 0; i < order.length; i += 2) {
    const x = bySeed.get(order[i]) ?? '', y = bySeed.get(order[i + 1]) ?? '';
    const [a, b] = x ? [x, y] : [y, x];
    out.push(b ? { round: 1, table: i / 2 + 1, a, b, matchId: '', result: '' } : { round: 1, table: i / 2 + 1, a, b: '', matchId: '', result: 'bye', reason: 'bye' });
  }
  return out;
}

/** Who goes through from a finished bracket pairing. A drawn game goes to the higher seed. */
export function advancer(p: Pairing, seedOf: (uid: string) => number): string {
  if (p.result === 'a' || p.result === 'bye') return p.a;
  if (p.result === 'b') return p.b;
  if (p.result === 'draw') return seedOf(p.a) <= seedOf(p.b) ? p.a : p.b;
  return '';
}

/** The next bracket round from a finished one: winners of tables 1+2, 3+4, … meet. Empty when it was the final. */
export function elimNextRound(prev: ReadonlyArray<Pairing>, seedOf: (uid: string) => number): Pairing[] {
  const sorted = [...prev].sort((x, y) => x.table - y.table);
  if (sorted.length <= 1) return [];
  const round = sorted[0].round + 1;
  const out: Pairing[] = [];
  for (let i = 0; i < sorted.length; i += 2) {
    const x = advancer(sorted[i], seedOf), y = sorted[i + 1] ? advancer(sorted[i + 1], seedOf) : '';
    const [a, b] = !x ? [y, ''] : !y ? [x, ''] : seedOf(x) <= seedOf(y) ? [x, y] : [y, x];
    out.push(b ? { round, table: i / 2 + 1, a, b, matchId: '', result: '' } : { round, table: i / 2 + 1, a, b: '', matchId: '', result: 'bye', reason: 'bye' });
  }
  return out;
}

/** Bracket standings: champion 1st, then by the round each player went out in (later is better); players out in
 *  the same round share a place and are listed by rating. */
export function elimStandings(entrants: ReadonlyArray<Entrant>, pairings: ReadonlyArray<Pairing>): Standing[] {
  const seed = new Map(entrants.map(e => [e.uid, e.seed]));
  const seedOf = (u: string) => seed.get(u) ?? 1e9;
  const out = new Map<string, number>(); // uid → round lost (absent = still in / champion)
  for (const p of pairings) {
    if (!p.result || p.result === 'bye' || !p.b) continue;
    const w = advancer(p, seedOf); const l = w === p.a ? p.b : p.a;
    out.set(l, p.round);
  }
  const { rec } = records(entrants, pairings);
  const rows: Standing[] = entrants.map(e => {
    const r = rec.get(e.uid)!;
    return { place: 0, uid: e.uid, name: e.name, points: r.wins + r.draws * DRAW, buchholz: 0, h2h: 0, rating: e.rating, wins: r.wins, losses: r.losses, draws: r.draws, byes: r.byes, outRound: out.get(e.uid) ?? 0, ...(e.dropped ? { dropped: true } : {}) };
  });
  const key = (s: Standing) => (s.outRound ? s.outRound : 1e6);
  rows.sort((x, y) => key(y) - key(x) || y.rating - x.rating || seedOf(x.uid) - seedOf(y.uid));
  let place = 0;
  rows.forEach((s, i) => { place = i > 0 && key(rows[i - 1]) === key(s) && s.outRound ? place : i + 1; s.place = place; });
  return rows;
}
