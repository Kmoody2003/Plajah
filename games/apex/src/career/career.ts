// Apex Career: licences, championship seasons, qualifying, points, prize money and team contracts. Pure logic over a small save record
// (saved with the garage), so every rule is testable. The game feeds it finished runs; it answers with what the race meant for the season.
//
//   Licence    each series needs its licence: a run on the test circuit whose best lap reaches the medal (vs the ideal-line par), with few hits.
//   Enter      a season in a series, with a car whose PI is in the series' band. A privateer pays the entry; a contracted team pays it and a salary per round.
//   Qualify    your grid slot comes from your best lap at the circuit in your entry car (set it in practice: any drive of the circuit counts).
//              Rivals' laps come from their pace, the series' tier and a little form, seeded per round, so a season is the same if replayed.
//   Race       the drivers on track finish where they finish; drivers the race view could not fit (a lean 6-car grid) are placed by simulation.
//   Season end champion bonus, reputation, and offers from teams for next season.
import { medalFor } from '../garage/progress';
import type { Medal } from '../garage/parts';
import { FIELD, POINTS, RIVALS, RIVAL_BY_ID, SERIES, SERIES_BY_ID, TEAMS, TEAM_BY_ID, CIRCUIT_NAMES, type Rival, type Series } from './series';

export const ME = 'me';
const MEDAL_RANK: Record<Medal, number> = { bronze: 1, silver: 2, gold: 3, elohim: 4 };

export interface Contract { team: string; series: string; salary: number; /** championship position the team expects */ target: number; /** offered by the story campaign: kept across season ends until signed */ story?: boolean }
export interface RoundResult { circuit: string; grid: string[]; order: string[]; onTrack: string[]; pos: number; points: Record<string, number> }
export interface Season { series: string; no: number; carUid: string; carId: string; round: number; entrants: string[]; points: Record<string, number>; results: RoundResult[]; team: string | null; earned: number }
export interface SeasonSummary { series: string; no: number; pos: number; points: number; wins: number; podiums: number; champion: string; team: string | null }
export interface Armed { kind: 'licence' | 'round'; series: string; circuit: string; round?: number }

export interface CareerSave {
  v: 1;
  licences: Record<string, Medal>;
  season: Season | null;
  history: SeasonSummary[];
  contract: Contract | null;
  offers: Contract[];
  /** best lap per circuit and car uid: "circuit|uid" */
  laps: Record<string, number>;
  armed: Armed | null;
  rep: number;
  seasons: number;
}
export const emptyCareer = (): CareerSave => ({ v: 1, licences: {}, season: null, history: [], contract: null, offers: [], laps: {}, armed: null, rep: 0, seasons: 0 });

export interface EntryCar { uid: string; carId: string; pi: number; name: string }
export interface Standing { id: string; name: string; team: string; points: number; wins: number; podiums: number; pos: number; isMe: boolean }
export interface GridPlan { grid: string[]; quali: Record<string, number | null>; onTrack: string[]; playerSlot: number; drivers: { id: string; name: string; paintHex: number; basePace: number }[]; laps: number }
export interface Pay { label: string; credits: number }
export interface RoundOutcome { series: string; order: string[]; pos: number; points: number; pay: Pay[]; champPos: number; gap: number; lines: string[]; seasonOver: boolean; summary?: SeasonSummary }
export interface LicenceOutcome { passed: boolean; medal: Medal | null; need: Medal; text: string }

/** a small seeded random: the same season replays the same */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** a rival's skill 0..1 in a series: raw pace, lifted by the tier (the grid in the Apex Championship is faster than the Club Cup's) */
export function rivalSkill(r: Rival, tier: number): number { return Math.max(0, Math.min(1, 0.06 + 0.14 * (tier - 1) + 0.42 * r.pace)); }
/** the racing AI's basePace for that skill (racingAI SKILL_LO..SKILL_HI) */
export const basePaceFor = (skill: number): number => 0.88 + (1.015 - 0.88) * skill;
/** a rival's qualifying lap, as a multiple of the circuit's ideal-line par: 1.32x for the slowest, 1.08x for the best */
export const qualiRatio = (skill: number): number => 1.32 - 0.24 * skill;

export class Career {
  constructor(private s: CareerSave, private persist: () => void = () => undefined) {}
  get save(): CareerSave { return this.s; }
  get season(): Season | null { return this.s.season; }
  series(id: string): Series | undefined { return SERIES_BY_ID[id]; }

  // ---------- licences ----------
  hasLicence(seriesId: string): boolean {
    const se = SERIES_BY_ID[seriesId], m = this.s.licences[seriesId];
    return !!se && !!m && MEDAL_RANK[m] >= MEDAL_RANK[se.licence.medal];
  }
  /** a series is open once the one below it has been finished in the top 3, or won outright once (tier 1 is always open) */
  unlocked(seriesId: string): boolean {
    const se = SERIES_BY_ID[seriesId]; if (!se) return false;
    if (se.tier === 1) return true;
    const below = SERIES.find((x) => x.tier === se.tier - 1);
    return !!below && this.s.history.some((h) => h.series === below.id && h.pos <= 3);
  }
  /** what stands between the player and entering a series */
  blocker(seriesId: string, car: EntryCar | null): string | null {
    const se = SERIES_BY_ID[seriesId]; if (!se) return 'Unknown series';
    if (this.s.season) return `You are mid-season in the ${SERIES_BY_ID[this.s.season.series]?.name}`;
    if (!this.unlocked(seriesId)) return `Finish top 3 in the ${SERIES.find((x) => x.tier === se.tier - 1)?.name} first`;
    if (!this.hasLicence(seriesId)) return `Needs the ${se.licence.name}`;
    if (!car) return 'Choose a car in the garage';
    if (car.pi < se.minPi || car.pi > se.maxPi) return `Car PI ${Math.round(car.pi)} is outside ${se.minPi}–${se.maxPi}`;
    return null;
  }
  armLicence(seriesId: string): Armed | null {
    const se = SERIES_BY_ID[seriesId]; if (!se) return null;
    this.s.armed = { kind: 'licence', series: seriesId, circuit: se.licence.circuit }; this.persist();
    return this.s.armed;
  }
  /** a licence test run finished */
  licenceRun(seriesId: string, bestLapSec: number, parSec: number, hits: number): LicenceOutcome {
    const se = SERIES_BY_ID[seriesId];
    const medal = medalFor(bestLapSec, parSec) ?? null, need = se.licence.medal;
    const passed = !!medal && MEDAL_RANK[medal] >= MEDAL_RANK[need] && hits <= se.licence.maxHits;
    const prev = this.s.licences[seriesId];
    if (medal && (!prev || MEDAL_RANK[medal] > MEDAL_RANK[prev]) && hits <= se.licence.maxHits) this.s.licences[seriesId] = medal;
    if (passed && !prev) this.s.rep += 10 * se.tier;
    this.s.armed = null; this.persist();
    const why = !medal ? 'the lap was too slow for any medal' : MEDAL_RANK[medal] < MEDAL_RANK[need] ? `a ${medal} lap, ${need} needed` : `${hits} contacts, at most ${se.licence.maxHits} allowed`;
    return { passed, medal, need, text: passed ? `${se.licence.name} granted (${medal} lap)` : `${se.licence.name} not granted: ${why}` };
  }

  // ---------- seasons ----------
  /** the eleven rivals in a series: the drivers whose pace suits its tier, with one or two from either side */
  entrantsFor(seriesId: string, no: number): string[] {
    const se = SERIES_BY_ID[seriesId];
    const want = 0.15 + 0.2 * (se.tier - 1);                        // tier 1 races the slower half, tier 5 the fastest
    const rnd = seeded(hash(seriesId) ^ no);
    const key = new Map(RIVALS.map((r) => [r.id, Math.abs(r.pace - want - 0.25) + rnd() * 0.08]));   // closest pace to the tier's, a little shuffled
    return [...RIVALS].sort((a, b) => key.get(a.id)! - key.get(b.id)!).slice(0, FIELD - 1).map((r) => r.id);
  }
  enter(seriesId: string, car: EntryCar): { ok: boolean; reason?: string; fee: number } {
    const b = this.blocker(seriesId, car); if (b) return { ok: false, reason: b, fee: 0 };
    const team = this.s.contract?.series === seriesId ? this.s.contract.team : null;
    this.s.seasons++;
    this.s.season = { series: seriesId, no: this.s.seasons, carUid: car.uid, carId: car.carId, round: 0, entrants: this.entrantsFor(seriesId, this.s.seasons), points: {}, results: [], team, earned: 0 };
    this.s.offers = []; this.persist();
    return { ok: true, fee: team ? 0 : SERIES_BY_ID[seriesId].entry };
  }
  /** leave the season (no refund); it is not recorded as finished */
  retire(): void { if (!this.s.season) return; this.s.season = null; this.s.armed = null; if (this.s.contract) this.s.contract = null; this.persist(); }
  nextRound(): { index: number; circuit: string; laps: number; name: string } | null {
    const se = this.s.season; if (!se) return null;
    const r = SERIES_BY_ID[se.series].rounds[se.round]; if (!r) return null;
    return { index: se.round, circuit: r.circuit, laps: r.laps, name: CIRCUIT_NAMES[r.circuit] ?? r.circuit };
  }

  /** every run at a circuit is practice: the best lap in the entry car is the qualifying lap */
  practiceLap(circuit: string, carUid: string, lapSec: number): boolean {
    if (!(lapSec > 0)) return false;
    const k = `${circuit}|${carUid}`, prev = this.s.laps[k];
    if (prev !== undefined && prev <= lapSec) return false;
    this.s.laps[k] = lapSec; this.persist(); return true;
  }
  bestLap(circuit: string, carUid: string): number | null { return this.s.laps[`${circuit}|${carUid}`] ?? null; }

  /** the grid for the next round, and which drivers go on track (`slots` cars fit in the race view) */
  grid(parSec: number, slots = FIELD): GridPlan | null {
    const se = this.s.season, nr = this.nextRound(); if (!se || !nr) return null;
    const tier = SERIES_BY_ID[se.series].tier;
    const rnd = seeded(hash(se.series + nr.circuit) ^ (se.no * 131 + nr.index));
    const quali: Record<string, number | null> = {};
    for (const id of se.entrants) quali[id] = parSec * qualiRatio(rivalSkill(RIVAL_BY_ID[id], tier)) * (1 + (rnd() - 0.5) * (RIVAL_BY_ID[id].style === 'qualifier' ? 0.006 : 0.016) - (RIVAL_BY_ID[id].style === 'qualifier' ? 0.004 : 0));
    quali[ME] = this.bestLap(nr.circuit, se.carUid);
    const grid = [...se.entrants, ME].sort((a, b) => (quali[a] ?? Infinity) - (quali[b] ?? Infinity));
    // on track: the player and the rivals nearest the player's grid slot
    const n = Math.max(2, Math.min(FIELD, slots)), at = grid.indexOf(ME);
    let lo = Math.max(0, Math.min(at - Math.floor((n - 1) / 2), grid.length - n));
    const onTrack = grid.slice(lo, lo + n);
    const playerSlot = onTrack.indexOf(ME);
    const drivers = onTrack.filter((id) => id !== ME).map((id) => { const r = RIVAL_BY_ID[id]; return { id, name: r.short, paintHex: r.paint, basePace: basePaceFor(rivalSkill(r, tier)) }; });
    return { grid, quali, onTrack, playerSlot, drivers, laps: nr.laps };
  }
  armRound(): Armed | null {
    const se = this.s.season, nr = this.nextRound(); if (!se || !nr) return null;
    this.s.armed = { kind: 'round', series: se.series, circuit: nr.circuit, round: nr.index }; this.persist();
    return this.s.armed;
  }
  disarm(): void { if (this.s.armed) { this.s.armed = null; this.persist(); } }

  /**
   * a career round finished. `onTrackOrder`: the finishing order of the drivers who were on track (rival ids and ME). Drivers who were not on
   * track are placed by simulation: each gets a race score (skill and a seeded roll), the on-track drivers take the best scores of theirs in the
   * order they finished, and everyone is sorted by score.
   */
  recordRound(plan: GridPlan, onTrackOrder: string[], dnf = false): RoundOutcome | null {
    const se = this.s.season, nr = this.nextRound(); if (!se || !nr) return null;
    const series = SERIES_BY_ID[se.series], tier = series.tier;
    const rnd = seeded(hash(nr.circuit + se.series) ^ (se.no * 977 + nr.index * 31));
    const score = (id: string): number => {
      if (id === ME) return 0.5;
      const r = RIVAL_BY_ID[id], sk = rivalSkill(r, tier);
      return sk + (rnd() - 0.5) * (r.style === 'racecraft' || r.style === 'clean' ? 0.18 : 0.3) - (r.style === 'aggressive' && rnd() < 0.08 ? 0.5 : 0);
    };
    const all = [...se.entrants, ME];
    const sc: Record<string, number> = {};
    for (const id of all) sc[id] = score(id);
    const order0 = onTrackOrder.filter((id) => plan.onTrack.includes(id));
    for (const id of plan.onTrack) if (!order0.includes(id)) order0.push(id);              // anyone missing from the order finished behind
    if (dnf) { const i = order0.indexOf(ME); if (i >= 0) { order0.splice(i, 1); order0.push(ME); } }
    // the on-track drivers keep their finishing order: they share out their own scores (the player's is the mean of theirs), best first
    const riv = order0.filter((x) => x !== ME);
    sc[ME] = riv.length ? riv.reduce((n, x) => n + sc[x], 0) / riv.length : 0.5;
    const tScores = order0.map((id) => sc[id]).sort((a, b) => b - a);
    order0.forEach((id, i) => { sc[id] = tScores[i]; });
    if (dnf) sc[ME] = -9;
    // keep on-track relative order strictly
    for (let i = 1; i < order0.length; i++) if (sc[order0[i]] >= sc[order0[i - 1]]) sc[order0[i]] = sc[order0[i - 1]] - 1e-4;
    const order = all.sort((a, b) => sc[b] - sc[a]);
    const points: Record<string, number> = {};
    order.forEach((id, i) => { const p = POINTS[i] ?? 0; if (p) { points[id] = p; se.points[id] = (se.points[id] ?? 0) + p; } });
    const pos = order.indexOf(ME) + 1;
    se.results.push({ circuit: nr.circuit, grid: plan.grid, order, onTrack: plan.onTrack, pos, points });
    se.round++;
    const pay: Pay[] = [];
    const prize = dnf ? 0 : series.prize[pos - 1] ?? 0;
    if (prize) pay.push({ label: `${series.name} prize, P${pos}`, credits: prize });
    const team = se.team ? TEAM_BY_ID[se.team] : null;
    if (team) pay.push({ label: `${team.name} salary`, credits: Math.round(team.salary) });
    se.earned += pay.reduce((n, p) => n + p.credits, 0);
    this.s.rep += Math.max(0, 11 - pos) * tier;
    const st = this.standings();
    const me = st.find((x) => x.isMe)!;
    const gap = st[0].isMe ? me.points - (st[1]?.points ?? 0) : st[0].points - me.points;
    const lines = [
      dnf ? `Round ${nr.index + 1}, ${nr.name}: did not finish` : `Round ${nr.index + 1}, ${nr.name}: P${pos} of ${all.length}${points[ME] ? `, +${points[ME]} pts` : ''}`,
      st[0].isMe ? `Championship: leading by ${gap} pts` : `Championship: P${me.pos}, ${gap} pts behind ${st[0].name}`,
    ];
    const out: RoundOutcome = { series: se.series, order: [...order], pos, points: points[ME] ?? 0, pay, champPos: me.pos, gap, lines, seasonOver: false };
    if (se.round >= series.rounds.length) {
      out.seasonOver = true;
      out.summary = this.endSeason();
      const s = out.summary;
      lines.push(s.pos === 1 ? `${series.name} CHAMPION` : `Season over: P${s.pos} in the ${series.name}`);
      if (s.pos === 1) pay.push({ label: `${series.name} champion`, credits: series.champBonus });
      else if (s.pos <= 3) pay.push({ label: `Championship P${s.pos}`, credits: Math.round(series.champBonus * (s.pos === 2 ? 0.4 : 0.2)) });
    }
    this.s.armed = null; this.persist();
    return out;
  }

  standings(): Standing[] {
    const se = this.s.season ?? null; if (!se) return [];
    const ids = [...se.entrants, ME];
    const wins = (id: string): number => se.results.filter((r) => r.order[0] === id).length;
    const pods = (id: string): number => se.results.filter((r) => r.order.indexOf(id) < 3).length;
    const best = (id: string): number => Math.min(99, ...se.results.map((r) => r.order.indexOf(id) + 1));
    const rows = ids.map((id) => ({ id, name: id === ME ? 'You' : RIVAL_BY_ID[id].name, team: id === ME ? (se.team ? TEAM_BY_ID[se.team].name : 'Privateer') : TEAM_BY_ID[RIVAL_BY_ID[id].team]?.name ?? 'Privateer', points: se.points[id] ?? 0, wins: wins(id), podiums: pods(id), pos: 0, isMe: id === ME }));
    rows.sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || best(a.id) - best(b.id));
    rows.forEach((r, i) => { r.pos = i + 1; });
    return rows;
  }

  /** close the season: history, reputation, and next season's offers */
  private endSeason(): SeasonSummary {
    const se = this.s.season!, series = SERIES_BY_ID[se.series], st = this.standings(), me = st.find((x) => x.isMe)!;
    const sum: SeasonSummary = { series: se.series, no: se.no, pos: me.pos, points: me.points, wins: me.wins, podiums: me.podiums, champion: st[0].isMe ? 'You' : st[0].name, team: se.team };
    this.s.history.push(sum);
    this.s.rep += [60, 35, 20][me.pos - 1] ?? 0;
    this.s.offers = [...this.offersFor(series, me.pos), ...this.s.offers.filter((o) => o.story)].filter((c, i, a) => a.findIndex((d) => d.team === c.team && d.series === c.series) === i);
    if (this.s.contract && this.s.contract.series === se.series) this.s.contract = null;   // one-season deals
    this.s.season = null;
    return sum;
  }
  /** who calls after a season: top 3 moves up a tier; top 6 stays with a better team; below that, the club teams still call */
  offersFor(series: Series, pos: number): Contract[] {
    const up = SERIES.find((x) => x.tier === series.tier + 1);
    const out: Contract[] = [];
    const make = (se: Series, t: (typeof TEAMS)[number], target: number): Contract => ({ team: t.id, series: se.id, salary: Math.round(t.salary * (1 + 0.15 * Math.max(0, se.tier - t.tier))), target });
    if (pos <= 3 && up) for (const t of TEAMS.filter((t) => t.tier <= up.tier && t.tier >= up.tier - 1).slice(-2)) out.push(make(up, t, pos === 1 ? 3 : 5));
    if (pos <= 6) for (const t of TEAMS.filter((t) => t.tier <= series.tier && t.tier >= series.tier - 1).slice(-2)) out.push(make(series, t, 3));
    if (!out.length) { const t = TEAMS.filter((t) => t.tier <= series.tier)[0]; if (t) out.push(make(series, t, 6)); }
    return out.filter((c, i) => out.findIndex((d) => d.team === c.team && d.series === c.series) === i).slice(0, 3);
  }
  /** add an offer from outside the championship (the story campaign); ignored if the same team already offers that series */
  addOffer(c: Contract): boolean {
    if (this.s.offers.some((o) => o.team === c.team && o.series === c.series)) return false;
    this.s.offers.push(c); this.persist(); return true;
  }
  sign(i: number): Contract | null {
    const c = this.s.offers[i]; if (!c || this.s.season) return null;
    this.s.contract = c; this.s.offers = this.s.offers.filter((o, j) => o.story && j !== i); this.persist(); return c;
  }
}

export const seriesName = (id: string): string => SERIES_BY_ID[id]?.name ?? id;
export const circuitName = (id: string): string => CIRCUIT_NAMES[id] ?? id;
