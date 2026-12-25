// Chora Fest progression, the long arc (on top of fest.ts, which pays Fest Points and opens outposts):
//
//   Disciplines  six tracks the player levels up by playing: Road Racing, Street Scene, Dirt & Rally, Skills, Showcase, Culture (the music venues).
//                Each has 10 levels; every level pays credits, levels 5 and 10 hand over a car that suits the discipline.
//   Season       a weekly playlist (Thaw, Heatwave, Harvest, Frost in turn): six challenges drawn for the week, the same for everyone, from the
//                calendar alone (no server). 3 done pays credits, 6 done pays more and the season's car.
//   Finale       opens when every outpost is open and the six disciplines add up to level 24; winning it is the festival's ending.
// Pure logic over a small save record (saved with the garage).
export type Discipline = 'road' | 'street' | 'dirt' | 'skill' | 'showcase' | 'culture';
export const DISCIPLINES: { id: Discipline; name: string; color: string; how: string; archetypes: string[] }[] = [
  { id: 'road', name: 'Road Racing', color: '#00daf3', how: 'Races on the road and mountain courses, scenic roads end to end', archetypes: ['gt', 'track'] },
  { id: 'street', name: 'Street Scene', color: '#ff8c00', how: 'Races on the city\'s street circuits', archetypes: ['touring', 'muscle'] },
  { id: 'dirt', name: 'Dirt & Rally', color: '#d40055', how: 'The Pinewood stage and off-road driving', archetypes: ['rally', 'buggy'] },
  { id: 'skill', name: 'Skills', color: '#ffd166', how: 'PR stunt stars and drift, air and near-miss chains', archetypes: ['muscle', 'classic'] },
  { id: 'showcase', name: 'Showcase', color: '#ff2d9a', how: 'Finding festival sites, opening sets and the Finale', archetypes: ['gt', 'ev'] },
  { id: 'culture', name: 'Culture', color: '#7bd88f', how: 'Live shows at the Opus halls and Blue Lantern clubs', archetypes: ['classic', 'ev'] },
];
/** total discipline XP to reach each level (index = level) */
export const LEVEL_XP = [0, 300, 800, 1500, 2400, 3500, 4800, 6300, 8000, 10000, 12500];
export const MAX_DISC_LEVEL = 10;
export const levelFor = (xp: number): number => { let l = 0; while (l < MAX_DISC_LEVEL && xp >= LEVEL_XP[l + 1]) l++; return l; };

export const STREET = new Set(['ironport_grand_circuit', 'ironworks_industrial_circuit', 'harbor_district_circuit', 'civic_riverfront_circuit', 'riverwalk_arts_short_course', 'lumina_night_street_circuit', 'lumina_bay_bridge_loop', 'belle_isle_street_circuit', 'belle_isle_heritage_course']);
export const MOUNTAIN = new Set(['superior_range_circuit', 'escarpment_circuit']);
export const disciplineOf = (circuit: string): Discipline => (circuit === 'pinewood_rally_stage' ? 'dirt' : STREET.has(circuit) ? 'street' : 'road');

/** what happened, fed in by the game */
export type TourEvent =
  | { kind: 'race'; circuit: string; pos: number; field: number; career?: boolean; finale?: boolean }
  | { kind: 'stars'; n: number }
  | { kind: 'chain'; fp: number }
  | { kind: 'road' }
  | { kind: 'site' }
  | { kind: 'opening' }
  | { kind: 'show'; channel: 'opus' | 'blue-lantern'; key: string }
  | { kind: 'venue' }
  | { kind: 'km'; km: number }
  | { kind: 'offroad'; km: number };

export interface TourSave {
  xp: Record<Discipline, number>;
  /** the levels already paid, per discipline */
  paid: Record<Discipline, number>;
  week: number;
  /** progress per season challenge id, this week */
  prog: Record<string, number>;
  /** season reward tiers claimed this week (0, 1 = three done, 2 = all six) */
  claimed: number;
  /** live shows already counted (channel + hour) */
  shows: string[];
  finaleWon: boolean;
}
const zero = (): Record<Discipline, number> => ({ road: 0, street: 0, dirt: 0, skill: 0, showcase: 0, culture: 0 });
export const emptyTour = (): TourSave => ({ xp: zero(), paid: zero(), week: -1, prog: {}, claimed: 0, shows: [], finaleWon: false });

export interface TourReward { label: string; credits?: number; car?: string /* archetype pick: resolved by the caller */; archetype?: string; carTier?: 'mid' | 'top' }
export interface TourOutcome { xp: Partial<Record<Discipline, number>>; fp: number; levelUps: { d: Discipline; level: number }[]; rewards: TourReward[]; season: { id: string; title: string; done: boolean }[]; lines: string[] }

// ---------- the weekly season ----------
export const SEASONS = ['Thaw', 'Heatwave', 'Harvest', 'Frost'] as const;
const WEEK_MS = 7 * 86400e3, EPOCH = Date.UTC(2026, 0, 5);              // a Monday: seasons turn on Monday 00:00 UTC
export const weekOf = (ms: number): number => Math.floor((ms - EPOCH) / WEEK_MS);
export const weekStart = (w: number): number => EPOCH + w * WEEK_MS;

export interface SeasonChallenge { id: string; title: string; target: number; test: (e: TourEvent, featured: Discipline) => number }
export const CHALLENGE_POOL: SeasonChallenge[] = [
  { id: 'win_street', title: 'Win a race on a street circuit', target: 1, test: (e) => (e.kind === 'race' && STREET.has(e.circuit) && e.pos === 1 ? 1 : 0) },
  { id: 'podiums', title: 'Finish on the podium three times', target: 3, test: (e) => (e.kind === 'race' && e.pos <= 3 ? 1 : 0) },
  { id: 'mountain', title: 'Finish a race on a mountain circuit', target: 1, test: (e) => (e.kind === 'race' && MOUNTAIN.has(e.circuit) ? 1 : 0) },
  { id: 'rally', title: 'Finish the Pinewood Rally Stage', target: 1, test: (e) => (e.kind === 'race' && e.circuit === 'pinewood_rally_stage' ? 1 : 0) },
  { id: 'career', title: 'Race a round of your career championship', target: 1, test: (e) => (e.kind === 'race' && e.career ? 1 : 0) },
  { id: 'stars', title: 'Earn 6 stars on PR stunts', target: 6, test: (e) => (e.kind === 'stars' ? e.n : 0) },
  { id: 'chain', title: 'Bank a 1,500 FP skill chain', target: 1, test: (e) => (e.kind === 'chain' && e.fp >= 1500 ? 1 : 0) },
  { id: 'opus', title: 'Watch a live Opus concert in its hall', target: 1, test: (e) => (e.kind === 'show' && e.channel === 'opus' ? 1 : 0) },
  { id: 'jazz', title: 'Catch a Blue Lantern set in its club', target: 1, test: (e) => (e.kind === 'show' && e.channel === 'blue-lantern' ? 1 : 0) },
  { id: 'road', title: 'Drive a scenic road end to end', target: 1, test: (e) => (e.kind === 'road' ? 1 : 0) },
  { id: 'km', title: 'Drive 80 km', target: 80, test: (e) => (e.kind === 'km' ? e.km : 0) },
  { id: 'offroad', title: 'Drive 15 km off the road', target: 15, test: (e) => (e.kind === 'offroad' ? e.km : 0) },
  { id: 'featured', title: 'Earn 1,000 XP in the featured discipline', target: 1000, test: () => 0 },   // counted from discipline XP below
];

/** the week's season: its name, featured discipline and six challenges, from the calendar alone */
export function seasonFor(week: number): { week: number; name: string; featured: Discipline; challenges: SeasonChallenge[]; startsMs: number; endsMs: number } {
  const name = SEASONS[((week % 4) + 4) % 4];
  const featured = DISCIPLINES[((week % 6) + 6) % 6].id;
  let a = (week * 2654435761) >>> 0;
  const rnd = (): number => { a = (Math.imul(a ^ (a >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return a / 4294967296; };
  const pool = CHALLENGE_POOL.filter((c) => c.id !== 'featured').map((c) => ({ c, k: rnd() })).sort((x, y) => x.k - y.k).map((x) => x.c);
  return { week, name, featured, challenges: [CHALLENGE_POOL.find((c) => c.id === 'featured')!, ...pool.slice(0, 5)], startsMs: weekStart(week), endsMs: weekStart(week + 1) };
}

/** credits for a level-up */
export const levelCredits = (level: number): number => 1500 * level;
export const SEASON_PAY = [0, 15000, 40000];

export class FestTour {
  constructor(private s: TourSave, private persist: () => void = () => undefined) {}
  get save(): TourSave { return this.s; }
  level(d: Discipline): number { return levelFor(this.s.xp[d]); }
  totalLevel(): number { return DISCIPLINES.reduce((n, d) => n + this.level(d.id), 0); }
  /** what XP to the next level, 0..1 */
  progress(d: Discipline): { level: number; into: number; need: number; frac: number } {
    const xp = this.s.xp[d], l = levelFor(xp);
    if (l >= MAX_DISC_LEVEL) return { level: l, into: 0, need: 0, frac: 1 };
    const into = xp - LEVEL_XP[l], need = LEVEL_XP[l + 1] - LEVEL_XP[l];
    return { level: l, into, need, frac: into / need };
  }
  finaleOpen(outpostsAllOpen: boolean): { open: boolean; why: string } {
    if (this.s.finaleWon) return { open: true, why: 'Finale won' };
    const lv = this.totalLevel();
    if (!outpostsAllOpen) return { open: false, why: 'Open every outpost' };
    if (lv < 24) return { open: false, why: `Disciplines at level ${lv} of 24` };
    return { open: true, why: 'The Finale is open' };
  }
  /** the current season, rolling the week over if it has turned */
  season(nowMs: number): ReturnType<typeof seasonFor> {
    const w = weekOf(nowMs);
    if (w !== this.s.week) { this.s.week = w; this.s.prog = {}; this.s.claimed = 0; this.s.shows = this.s.shows.slice(-24); this.persist(); }
    return seasonFor(w);
  }
  seasonDone(nowMs: number): { c: SeasonChallenge; v: number; done: boolean }[] {
    return this.season(nowMs).challenges.map((c) => { const v = this.s.prog[c.id] ?? 0; return { c, v, done: v >= c.target }; });
  }

  /** feed one event: discipline XP, Fest Points to pay, level-up and season rewards */
  feed(e: TourEvent, nowMs: number): TourOutcome {
    const out: TourOutcome = { xp: {}, fp: 0, levelUps: [], rewards: [], season: [], lines: [] };
    const se = this.season(nowMs);
    const add = (d: Discipline, xp: number): void => {
      xp = Math.round(xp * (d === se.featured ? 1.5 : 1));
      if (xp <= 0) return;
      const before = this.level(d);
      this.s.xp[d] += xp; out.xp[d] = (out.xp[d] ?? 0) + xp;
      if (d === se.featured) this.s.prog.featured = (this.s.prog.featured ?? 0) + xp;
      const after = this.level(d);
      for (let l = Math.max(before, this.s.paid[d]) + 1; l <= after; l++) {
        this.s.paid[d] = l;
        const dn = DISCIPLINES.find((x) => x.id === d)!;
        out.levelUps.push({ d, level: l });
        out.rewards.push({ label: `${dn.name} level ${l}`, credits: levelCredits(l) });
        if (l === 5 || l === 10) out.rewards.push({ label: `${dn.name} level ${l} car`, archetype: dn.archetypes[l === 5 ? 0 : 1], carTier: l === 5 ? 'mid' : 'top' });
        out.lines.push(`${dn.name} level ${l}`);
      }
    };
    switch (e.kind) {
      case 'race': {
        const beaten = Math.max(0, e.field - e.pos);
        add(e.finale ? 'showcase' : disciplineOf(e.circuit), (120 + 25 * beaten + (e.pos === 1 ? 120 : 0)) * (e.career ? 1.5 : 1));
        out.fp += 100 + 30 * beaten + (e.pos === 1 ? 150 : 0);
        if (e.finale && e.pos === 1 && !this.s.finaleWon) { this.s.finaleWon = true; out.rewards.push({ label: 'Chora Fest Finale won', credits: 100000 }); out.lines.push('You won the Chora Fest Finale'); }
        break;
      }
      case 'stars': add('skill', 70 * e.n); break;
      case 'chain': add('skill', Math.min(600, e.fp / 3)); break;
      case 'road': add('road', 250); break;
      case 'site': add('showcase', 120); break;
      case 'opening': add('showcase', 300); break;
      case 'venue': add('culture', 120); break;
      case 'show': {
        if (this.s.shows.includes(e.key)) break;                       // each live show counts once
        this.s.shows.push(e.key);
        add('culture', 350); out.fp += 200;
        break;
      }
      case 'km': break;
      case 'offroad': add('dirt', 40 * e.km); break;
    }
    // season challenges
    const before = this.seasonDone(nowMs).filter((x) => x.done).length;
    for (const c of se.challenges) {
      if (c.id === 'featured') continue;
      const v = c.test(e, se.featured);
      if (v > 0 && (this.s.prog[c.id] ?? 0) < c.target) this.s.prog[c.id] = Math.min(c.target, (this.s.prog[c.id] ?? 0) + v);
    }
    const now = this.seasonDone(nowMs);
    out.season = now.map((x) => ({ id: x.c.id, title: x.c.title, done: x.done }));
    const doneN = now.filter((x) => x.done).length;
    if (doneN > before) out.lines.push(`${se.name} Season: ${doneN} of 6 done`);
    if (doneN >= 3 && this.s.claimed < 1) { this.s.claimed = 1; out.rewards.push({ label: `${se.name} Season: 3 challenges`, credits: SEASON_PAY[1] }); }
    if (doneN >= 6 && this.s.claimed < 2) { this.s.claimed = 2; out.rewards.push({ label: `${se.name} Season complete`, credits: SEASON_PAY[2] }, { label: `${se.name} Season car`, archetype: DISCIPLINES.find((d) => d.id === se.featured)!.archetypes[0], carTier: 'top' }); }
    this.persist();
    return out;
  }
}
