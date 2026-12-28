// weekPlan — a channel's week as a person thinks of it: shows on days, at times, with the rules that fill it.
//
// A schedule is stored as slots (segments, breaks, filler). Here a show is ONE block with its breaks inside, every
// block knows the second it starts, and empty time is what lies between blocks. Written back, a day is always
// exactly 24 hours: empty time becomes Plajah FM, so a hole is never silence and nothing after it moves.
// Pure: no network, no clock of its own. Times are seconds from the station's midnight; dates 'YYYY-MM-DD'.
import type { FastChannelSchedule, FastChannelSlot } from '../../types';
import { DAY_SEC, daySlotsOn, sanitizeScheduleForPlayout, slotDurationSec } from '../fastChannelTimeline';
import { addDays, seededRandom, segmentStarts, weekdayOf } from './voteSchedule';

export { DAY_SEC, addDays, weekdayOf };
export type PlanSlot = FastChannelSlot & { voteRoundId?: string; voteSlotId?: string; videoStartSec?: number; commercialFree?: boolean; planStart?: number; planFill?: boolean; /** The series this is an episode of, and whether it is its first run (1) or a repeat (2). */ planSeries?: string; planRun?: 1 | 2 };
export interface Film { id: string; title: string; sec: number; url: string; thumb?: string; tags: string[]; adFree?: boolean; publicDomain?: boolean; replay?: boolean; /** Its length is a guess. */ unsure?: boolean }
export interface Ads { breakSec: number; everySec: number }

export interface Block {
  key: string; kind: 'show' | 'live' | 'music' | 'break'; id?: string; title: string; thumb?: string;
  start: number; sec: number;
  /** The programme itself, without its breaks. */
  film: number; breaks: number;
  /** Has to begin at this second; what lies before it gives way. */
  pin?: number;
  /** Decided somewhere else and never moved here. */
  fixed?: 'vote' | 'live';
  /** The same list going round again, on a channel that loops. */
  again?: boolean;
  /** An episode of this series; run 2 is a repeat. */
  series?: string; run?: 1 | 2;
  /** Put here by the rules, and why. */
  why?: string;
  slots: PlanSlot[];
}
export interface Day { date: string; blocks: Block[]; /** Where it comes from: this date alone, this weekday, or the list for every day. */ from: 'date' | 'weekday' | 'every' }

// ---- reading
const isAd = (s: PlanSlot) => s.type === 'AD_BREAK';
const voteOf = (s: PlanSlot) => s.voteRoundId || s.voteSlotId;
const isFill = (s: PlanSlot) => s.type === 'FM_BLOCK' && !voteOf(s) && (s.planFill || /_(fill|pad)$/.test(s.id));
const sum = (l: PlanSlot[]) => l.reduce((n, s) => n + slotDurationSec(s), 0);

function finish(b: Block): Block {
  const film = b.slots.filter((s) => !isAd(s) && s.type !== 'BUMPER');
  return { ...b, sec: sum(b.slots), film: b.fixed === 'vote' ? sum(b.slots) : sum(film), breaks: b.slots.filter(isAd).length };
}

/** A list of slots as blocks. Breaks and idents belong to the show before them, so they travel with it. */
export function blocksOf(slots: PlanSlot[], date: string): Block[] {
  const out: Block[] = []; let t = 0, cur: Block | null = null;
  const open = (s: PlanSlot, kind: Block['kind'], title: string, extra: Partial<Block> = {}) => { cur = { key: `${date}|${out.length}|${s.id}`, kind, title, start: t, sec: 0, film: 0, breaks: 0, slots: [], ...(s.planStart != null && t >= s.planStart && t - s.planStart < 4 * 3600 ? { pin: s.planStart } : {}), ...(s.planSeries ? { series: s.planSeries, run: s.planRun ?? 1 } : {}), ...extra }; out.push(cur); };
  for (const s of slots) {
    const c = cur as Block | null, last = c?.slots[c.slots.length - 1];
    if (isFill(s)) cur = null;
    else if (voteOf(s)) { if (!(c?.fixed === 'vote' && voteOf(last!) === voteOf(s))) open(s, 'show', s.videoTitle || 'Fan Vote', { fixed: 'vote', id: s.videoId, thumb: s.videoThumbnail, pin: t }); }
    else if (isAd(s) || s.type === 'BUMPER') { if (!c || c.fixed === 'vote') open(s, 'break', isAd(s) ? 'Advert break' : s.bumperTitle || 'Station ident'); }
    else if (s.type === 'LIVE_INTERRUPT') open(s, 'live', s.liveSourceTitle || s.videoTitle || 'Live', { fixed: 'live', pin: t });
    else if (s.type === 'FM_BLOCK' || s.type === 'GENERATIVE') open(s, 'music', s.videoTitle || 'Plajah FM');
    else {
      const seg = c?.kind === 'show' && !c.fixed ? [...c.slots].reverse().find((x) => !isAd(x) && x.type !== 'BUMPER') : undefined;
      const goesOn = seg && s.videoId && seg.videoId === s.videoId && (s.videoStartSec || 0) > 0 && Math.abs((s.videoStartSec || 0) - (seg.videoStartSec || 0) - slotDurationSec(seg)) < 2;
      if (!goesOn) open(s, 'show', s.videoTitle || 'Programme', { id: s.videoId, thumb: s.videoThumbnail });
    }
    if (cur) (cur as Block).slots.push(s);
    t += slotDurationSec(s);
  }
  return out.map(finish);
}

/** What the channel does on one date, exactly as the player will do it. */
export function dayOf(schedule: FastChannelSchedule, date: string): Day {
  const wd = weekdayOf(date); const from: Day['from'] = schedule.dateSlots?.[date]?.length ? 'date' : schedule.weeklySlots?.[wd]?.length ? 'weekday' : 'every';
  const slots = sanitizeScheduleForPlayout(daySlotsOn(schedule, date, wd).filter((s) => !!s && typeof s === 'object')) as PlanSlot[];
  const one = blocksOf(slots, date), len = sum(slots); const blocks = one.filter((b) => b.start + b.sec <= DAY_SEC);
  // A list shorter than the day goes round again; the round that would cross midnight stops at its last whole show.
  if (!schedule.midnightAnchored && len >= 60) for (let n = 1, t = len; t < DAY_SEC; t += len, n++) for (const b of one) if (t + b.start + b.sec <= DAY_SEC) blocks.push({ ...b, key: `${b.key}~${n}`, start: t + b.start, ...(b.pin != null ? { pin: t + b.start } : {}), again: true });
  return { date, blocks, from };
}

// ---- times and changes
const order = (l: Block[]) => [...l].sort((a, b) => a.start - b.start || (a.pin != null ? 1 : 0) - (b.pin != null ? 1 : 0));
/** Later shows give way to earlier ones. A pinned show goes back to its own time as soon as there is room. */
export function settle(blocks: Block[]): Block[] { let t = 0; return order(blocks).map((b) => { const start = Math.max(t, b.pin ?? b.start); t = start + b.sec; return start === b.start ? b : { ...b, start }; }); }

export interface Hole { start: number; sec: number }
export function holes(blocks: Block[], least = 1): Hole[] {
  const out: Hole[] = []; let t = 0;
  for (const b of [...blocks, { start: DAY_SEC, sec: 0 }]) { if (b.start - t >= least) out.push({ start: t, sec: b.start - t }); t = Math.max(t, b.start + b.sec); }
  return out;
}
/** Where a show dropped at `at` would go: against the nearest edge if one is near, never inside another show. */
export function snap(blocks: Block[], at: number, near = 600): number {
  const over = blocks.find((b) => at > b.start && at < b.start + b.sec);
  if (over) return at < over.start + over.sec / 2 && !(over.pin != null && over.fixed) ? over.start : over.start + over.sec;
  const edges = [0, ...blocks.map((b) => b.start + b.sec)].filter((e) => e <= at); const e = Math.max(...edges);
  return at - e <= near ? e : Math.round(at / 300) * 300;
}
/** Put a block in at that second. What is in the way moves later, as far as it must. */
export function place(blocks: Block[], b: Block, at: number): Block[] {
  const { pin, ...rest } = b; const rest2 = blocks.filter((x) => x.key !== b.key);
  // Goes before whatever begins at the same second.
  return settle([...rest2.map((x) => (x.start === at && x.pin == null ? { ...x, start: at + 0.5 } : x)), { ...rest, start: at, ...(pin != null ? { pin: at } : {}) }]).map((x) => (Number.isInteger(x.start) ? x : { ...x, start: Math.ceil(x.start) }));
}
export const remove = (blocks: Block[], key: string) => blocks.filter((b) => b.key !== key);
/** Everything after this empty stretch moves up, until the next show with a time of its own. */
export function closeUp(blocks: Block[], hole: Hole): Block[] {
  let go = true; return settle(blocks.map((b) => { if (b.start < hole.start + hole.sec) return b; if (b.pin != null) go = false; return go ? { ...b, start: b.start - hole.sec } : b; }));
}

let made = 0;
/** A film as a block: its breaks inside it, and one after it. */
export function showOf(f: Film, ads: Ads, date: string, start: number): Block {
  const brk = f.adFree ? 0 : Math.min(180, ads.breakSec); const len = Math.max(1, Math.ceil(f.sec)); const id = `w_${date}_${(made++).toString(36)}_${Date.now().toString(36)}`;
  const starts = segmentStarts(len, { breakSec: brk, midrollEverySec: ads.everySec }, !!f.adFree); const slots: PlanSlot[] = []; const ad = (n: string): PlanSlot => ({ id: `${id}_${n}`, type: 'AD_BREAK', order: 0, adDurationSeconds: brk });
  starts.forEach((at, i) => {
    if (i) slots.push(ad(`m${i}`));
    slots.push({ id: `${id}_s${i}`, type: f.publicDomain ? 'PUBLIC_DOMAIN' : 'VIDEO', order: 0, videoId: f.id, videoUrl: f.url, videoTitle: f.title, videoThumbnail: f.thumb, videoDurationSeconds: (starts[i + 1] ?? len) - at, ...(at ? { videoStartSec: at } : {}), ...(f.publicDomain ? { isPublicDomain: true } : {}), ...(f.adFree ? { commercialFree: true } : {}), ...(f.replay ? { isReplay: true, bugLabel: 'REPLAY' } : {}) });
  });
  if (brk) slots.push(ad('a'));
  return finish({ key: id, kind: 'show', id: f.id, title: f.title, thumb: f.thumb, start, sec: 0, film: 0, breaks: 0, slots });
}
/** The same block for another place: new names, no time of its own. */
export function copyOf(b: Block, date: string, start: number): Block { const id = `c_${date}_${(made++).toString(36)}_${Date.now().toString(36)}`; const { pin, why, again, ...x } = b; return { ...x, key: id, start, slots: b.slots.map((s, i) => { const { planStart, ...r } = s; return { ...r, id: `${id}_${i}` }; }) }; }

/** Back to slots. Always exactly one day long; a show that would run past midnight is left out, as the player would. */
export function slotsOf(day: Day): PlanSlot[] {
  const out: PlanSlot[] = []; let t = 0, n = 0;
  const fill = (sec: number) => { const l = out[out.length - 1]; if (sec <= 0) return; if (l && isFill(l)) l.videoDurationSeconds = (l.videoDurationSeconds || 0) + sec; else out.push({ id: `${day.date}_${n++}_fill`, type: 'FM_BLOCK', order: 0, videoTitle: 'Plajah FM', videoDurationSeconds: sec, planFill: true }); t += sec; };
  for (const b of settle(day.blocks)) {
    if (b.start + b.sec > DAY_SEC) continue;
    // Two seconds is the shortest filler a player believes.
    if (b.start - t > 1) fill(b.start - t);
    b.slots.forEach((s, i) => {
      const last = out[out.length - 1]; const d = slotDurationSec(s);
      // Players drop a break that follows filler or another break. Same length, so that nothing after it moves.
      if (isAd(s) && last && (last.type === 'FM_BLOCK' || isAd(last)) && !voteOf(s)) { fill(d); return; }
      const { planStart, ...r } = s; out.push({ ...r, ...(b.again ? { id: `${s.id}~${n++}` } : {}), ...(i === 0 && b.pin != null && !b.fixed ? { planStart: b.pin } : {}) }); t += d;
    });
  }
  if (DAY_SEC - t > 1) fill(DAY_SEC - t);
  return out.map((s, i) => ({ ...s, order: i }));
}

// ---- rules
export interface Part { id: string; name: string; days: number[]; from: number; to: number; /** Only films with one of these. Empty: anything. */ tags: string[]; minSec?: number; maxSec?: number }
export interface FilmRule { tags?: string[]; /** First and last date it may air. */ first?: string; last?: string; /** Airings bought, counted from `first`. */ runs?: number; /** Only between these times. */ from?: number; to?: number; never?: boolean; adFree?: boolean; /** What it is called in other playout systems. */ house?: string }
export interface Rules { /** Hours before a film returns. */ restHours: number; /** Not two of a kind in a row. */ vary: boolean; /** Films begin on these minutes: 0 for back to back. */ round: number; ads: Ads; parts: Part[]; films: Record<string, FilmRule>; series?: Series[] }
/** Films that belong together and air in order. */
export interface Series { id: string; name: string; /** Its films, first episode first. */ eps: string[]; /** Weekdays it airs on. */ days: number[]; at: number; /** Episodes each time. */ count: number; end: 'stop' | 'loop'; /** Its films air nowhere else. */ only: boolean; /** Again so many days later, at this time. */ rerun?: { after: number; at: number }; /** Somebody said which episode comes next, at this moment. */ next?: { ep: string; since: number } }
export const RULES: Rules = { restHours: 72, vary: true, round: 0, ads: { breakSec: 60, everySec: 1500 }, parts: [], films: {} };

export interface Airing { id: string; at: number; series?: string; run?: 1 | 2 }
/** Seconds since a fixed day, for comparing across dates. */
export const abs = (date: string, sec: number) => Date.parse(`${date}T00:00:00Z`) / 1000 + sec;
export const airingsOf = (days: Day[]): Airing[] => days.flatMap((d) => d.blocks.filter((b) => b.id && b.kind === 'show').map((b) => ({ id: b.id!, at: abs(d.date, b.start), ...(b.series ? { series: b.series, run: b.run } : {}) })));
const within = (t: number, from: number, to: number) => (from <= to ? t >= from && t < to : t >= from || t < to);
export function partAt(parts: Part[], wd: number, t: number): Part | undefined { return parts.find((p) => (p.days.includes(wd) && within(t, p.from, p.to) && (p.from <= p.to || t >= p.from)) || (p.from > p.to && t < p.to && p.days.includes((wd + 6) % 7))); }
export const tagsOf = (f: Film | undefined, r: Rules) => (f ? r.films[f.id]?.tags ?? f.tags : []).map((t) => t.toLowerCase());
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const ago = (sec: number) => (sec < 5400 ? plural(Math.max(1, Math.round(sec / 60)), 'minute') : sec < 48 * 3600 ? plural(Math.round(sec / 3600), 'hour') : plural(Math.floor(sec / 86400), 'day'));
export const at12 = (t: number) => { const m = Math.round((((t % DAY_SEC) + DAY_SEC) % DAY_SEC) / 60) % 1440; return `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`; };

/** What a rule forbids outright on this date at this time, in words; '' if nothing. */
export function forbids(f: { id: string; sec?: number }, rules: Rules, date: string, start: number, used: number): string {
  const r = rules.films[f.id]; if (!r) return '';
  if (r.never) return 'is kept off the channel';
  if (r.first && date < r.first) return `may not air before ${r.first}`;
  if (r.last && date > r.last) return `may not air after ${r.last}`;
  if (r.runs != null && used >= r.runs) return `has used all ${plural(r.runs, 'airing')}`;
  if (r.from != null && r.to != null && !within(start, r.from, r.to)) return `may only air between ${at12(r.from)} and ${at12(r.to)}`;
  return '';
}

// ---- what is wrong
export interface Trouble { date: string; key?: string; /** act: will go wrong on air, or breaks a hard rule. look: worth knowing. */ level: 'act' | 'look'; kind: 'late' | 'midnight' | 'hole' | 'rule' | 'soon' | 'alike' | 'length' | 'order'; text: string; hole?: Hole }
export function check(days: Day[], rules: Rules, films: Film[], other: Airing[] = []): Trouble[] {
  const out: Trouble[] = []; const lib = new Map(films.map((f) => [f.id, f])); const all = [...other, ...airingsOf(days)].sort((a, b) => a.at - b.at);
  const plays = new Map<string, number[]>(); for (const a of all) plays.set(a.id, [...(plays.get(a.id) ?? []), a.at]);
  for (const d of [...days].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    let before: Block | null = null, t = 0;
    for (const b of d.blocks) {
      if (b.pin != null && b.start > b.pin) out.push({ date: d.date, key: b.key, level: 'act', kind: 'late', text: `${b.title} starts ${ago(b.start - b.pin)} late: ${before?.title ?? 'the show before it'} runs over.` });
      if (b.start + b.sec > DAY_SEC) out.push({ date: d.date, key: b.key, level: 'act', kind: 'midnight', text: `${b.title} would run ${ago(b.start + b.sec - DAY_SEC)} past midnight, so it will not air.` });
      if (b.kind === 'show' && !b.fixed && b.id) {
        const f = lib.get(b.id), now = abs(d.date, b.start), list = plays.get(b.id) ?? []; const first = rules.films[b.id]?.first; const since = first ? abs(first, 0) : -Infinity;
        const no = forbids({ id: b.id }, rules, d.date, b.start, list.filter((x) => x < now && x >= since).length); if (no) out.push({ date: d.date, key: b.key, level: 'act', kind: 'rule', text: `${b.title} ${no}.` });
        const last = list.filter((x) => x < now).pop(); if (rules.restHours && last != null && now - last < rules.restHours * 3600 && !b.again && b.run !== 2) out.push({ date: d.date, key: b.key, level: 'look', kind: 'soon', text: `${b.title} returns after ${ago(now - last)}.` });
        if (rules.vary && before?.kind === 'show' && before.id && before.id !== b.id && !(b.series && b.series === before.series)) { const mine = tagsOf(f, rules), same = tagsOf(lib.get(before.id), rules).find((x) => mine.includes(x)); if (same) out.push({ date: d.date, key: b.key, level: 'look', kind: 'alike', text: `${before.title} and ${b.title} are both ${same}, one after the other.` }); }
        const s = b.run === 1 ? rules.series?.find((x) => x.id === b.series) : undefined; if (s) { const n = nextUp(s, now, all), i = s.eps.indexOf(b.id); if (i >= 0 && n !== i) out.push({ date: d.date, key: b.key, level: 'look', kind: 'order', text: n < 0 ? `${s.name} is over, but ${b.title} airs again.` : `${b.title} is episode ${i + 1} of ${s.name}. Episode ${n + 1} should come first.` }); }
        if (f?.unsure) out.push({ date: d.date, key: b.key, level: 'look', kind: 'length', text: `The length of ${b.title} is not known yet, so times after it may be off.` });
      }
      before = b; t = b.start + b.sec;
    }
    for (const h of holes(d.blocks, 300)) out.push({ date: d.date, level: 'look', kind: 'hole', hole: h, text: `Nothing is planned for ${ago(h.sec)} from ${at12(h.start)}. Plajah FM plays.` });
  }
  return out;
}

/** Which episode comes at this moment, counted from 0, by what aired before it; -1: the series is over. */
export function nextUp(s: Series, at: number, airings: Airing[]): number {
  let l: Airing | undefined; for (const a of airings) if (a.series === s.id && a.run === 1 && a.at < at && (!l || a.at > l.at) && s.eps.includes(a.id)) l = a;
  if (s.next && at >= s.next.since && (!l || l.at < s.next.since)) return Math.max(0, s.eps.indexOf(s.next.ep)); const n = l ? s.eps.indexOf(l.id) + 1 : 0; return n < s.eps.length ? n : s.end === 'loop' && s.eps.length ? 0 : -1;
}

// ---- filling it
export interface FillOptions { films: Film[]; rules: Rules; /** Airings outside these days, before and after. */ other: Airing[]; /** Also replace shows nobody pinned. */ redo?: boolean; /** Nothing that has begun by then changes: a date and a second. */ now?: { date: string; sec: number }; seed?: string }
export interface Filled { days: Day[]; /** Shows put in. */ added: number; /** Shows that return sooner than asked. */ early: number; /** Seconds still empty (stretches of five minutes or more). */ empty: number; /** One plain sentence when the library is too small for the rules. */ short: string }
interface State { t: number; cost: number; prev: State | null; film?: Film; start: number; gap: number; early?: boolean }

const KEEP = 5, TRY = 40;
/** Rules a film must meet here, or null. Otherwise how unwelcome it is, and how long since the nearest other airing. */
function fits(f: Film, tags: string[], date: string, start: number, rules: Rules, p: Part | undefined, plays: Map<string, number[]>, s: State | null, day0: number): { cost: number; gap: number; early: boolean } | null {
  if (p) { if (p.minSec && f.sec < p.minSec) return null; if (p.maxSec && f.sec > p.maxSec) return null; if (p.tags.length && !p.tags.some((t) => tags.includes(t.toLowerCase()))) return null; }
  const now = day0 + start; const list = plays.get(f.id) ?? []; let gap = Infinity, used = 0; const own = rules.films[f.id], since = own?.first ? abs(own.first, 0) : -Infinity;
  // Every airing counts against what was bought, later ones too: they are already promised.
  for (const x of list) { gap = Math.min(gap, Math.abs(now - x)); if (x >= since) used++; }
  for (let q = s; q?.film; q = q.prev) if (q.film.id === f.id) { gap = Math.min(gap, start - q.start); used++; }
  if (own && forbids(f, rules, date, start, used)) return null;
  const rest = rules.restHours * 3600, early = gap < rest;
  return { gap, early, cost: 6 + (early ? 30 + 130 * (1 - gap / rest) : 0) + 20 * Math.max(0, 1 - gap / (14 * 86400)) + Math.min(10, list.length * 2) };
}

/** The 80 most rested films, and the 40 most rested of every kind some part of the day asks for. */
const shortlist = (parts: Part[], tags: Map<string, string[]>) => { let all = 0; const n = new Map<string, number>(); return (f: Film) => { let yes = all++ < 80; for (const p of parts) if (p.tags.some((t) => tags.get(f.id)!.includes(t.toLowerCase()))) { const k = n.get(p.id) ?? 0; if (k < 40) { n.set(p.id, k + 1); yes = true; } } return yes; }; };
/** Fill the empty time by the rules. The best of many ways through each stretch, not the first film that fits. */
export function fill(days: Day[], o: FillOptions): Filled { const g = filling(days, o); for (;;) { const x = g.next(); if (x.done) return x.value; } }
/** The same, letting go of the screen after every stretch. */
export async function fillSoftly(days: Day[], o: FillOptions, rest = () => new Promise<void>((r) => setTimeout(r, 0))): Promise<Filled> { const g = filling(days, o); for (;;) { const x = g.next(); if (x.done) return x.value; await rest(); } }
function* filling(days: Day[], o: FillOptions): Generator<void, Filled> {
  const rnd = seededRandom(o.seed ?? 'plan'); const whim = new Map(o.films.map((f) => [f.id, rnd() * 8])); const { rules } = o; const tags = new Map(o.films.map((f) => [f.id, tagsOf(f, rules)]));
  const started = (d: string) => (!o.now || d > o.now.date ? 0 : d < o.now.date ? DAY_SEC : o.now.sec);
  const keep = (d: Day) => d.blocks.filter((b) => !o.redo || b.fixed || b.pin != null || b.kind !== 'show' || b.start < started(d.date));
  const plan = [...days].sort((a, b) => (a.date < b.date ? -1 : 1)).map((d) => ({ ...d, blocks: keep(d) })); const own = new Set(rules.series?.flatMap((s) => (s.only ? s.eps : [])) ?? []); const films = o.films.filter((f) => f.sec >= 60 && f.url && !own.has(f.id));
  const plays = new Map<string, number[]>(); const note = (a: Airing) => { const l = plays.get(a.id); if (l) l.push(a.at); else plays.set(a.id, [a.at]); }; [...o.other, ...airingsOf(plan)].forEach(note);
  let added = 0, early = 0, empty = 0; const cost = new Map(films.map((f) => { const b = showOf(f, rules.films[f.id]?.adFree ? { breakSec: 0, everySec: 0 } : rules.ads, 'x', 0); return [f.id, b.sec]; }));
  const usable = films.filter((f) => !plan.every((d) => forbids(f, { ...rules, films: { ...rules.films, [f.id]: { ...rules.films[f.id], from: undefined, to: undefined, runs: undefined } } }, d.date, 0, 0)));
  /** Parts of the day with fewer films than they need. Their films are saved for them, not spent at other times. */
  const thin = rules.parts.filter((p) => p.tags.length).map((p) => ({ p, have: usable.filter((f) => p.tags.some((t) => tags.get(f.id)!.includes(t.toLowerCase()))).reduce((n, f) => n + cost.get(f.id)!, 0), need: ((p.to > p.from ? p.to : p.to + DAY_SEC) - p.from) * Math.max(1, Math.min(p.days.length, plan.length, Math.ceil(rules.restHours / 24))) })).filter((x) => x.have < x.need);
  const saved = new Set(usable.filter((f) => thin.some(({ p }) => p.tags.some((t) => tags.get(f.id)!.includes(t.toLowerCase())))).map((f) => f.id));
  for (const d of plan) {
    const day0 = abs(d.date, 0), from = started(d.date);
    for (const h of holes(d.blocks, 60)) {
      const a = Math.max(h.start, from), end = h.start + h.sec; if (end - a < 60) continue;
      const before = d.blocks.filter((b) => b.start + b.sec <= a).pop(), after = d.blocks.find((b) => b.start >= end); const kin = (x: string | undefined, f: Film) => { const t = rules.vary && x ? tags.get(x) : undefined; return !!t?.length && tags.get(f.id)!.some((y) => t.includes(y)); };
      const near = new Map(films.map((f) => [f.id, Math.min(...(plays.get(f.id) ?? []).map((x) => Math.abs(x - day0 - a)), 1e9)])); const wd = weekdayOf(d.date);
      const today = rules.parts.filter((p) => p.days.includes(wd) || (p.from > p.to && p.days.includes((wd + 6) % 7)));
      const best = [...films].sort((x, y) => near.get(y.id)! - near.get(x.id)! || (whim.get(x.id)! - whim.get(y.id)!)).filter(shortlist(today.filter((p) => p.tags.length), tags));
      // Where the kind of film asked for may begin or end: the places to go on from when nothing suits.
      const edges = [...today.flatMap((p) => [p.from, p.to]), ...films.flatMap((f) => { const r = rules.films[f.id]; return r?.from != null ? [r.from] : []; })].sort((x, y) => x - y);
      // A film that begins just before the family hour must not play through it: past ten minutes, a gap is better.
      const hours = today.filter((p) => p.tags.length).flatMap((p) => [...(p.days.includes(wd) ? [{ p, from: p.from, to: p.to > p.from ? p.to : DAY_SEC }] : []), ...(p.from > p.to && p.days.includes((wd + 6) % 7) ? [{ p, from: 0, to: p.to }] : [])]);
      const over = (f: Film, s: number, e: number) => { let x = 0; for (const h of hours) if (s < h.from && e > h.from + 600 && !h.p.tags.some((t) => tags.get(f.id)!.includes(t.toLowerCase()))) x += ((Math.min(e, h.to) - h.from - 600) / 60) * 6 + 10; return x; };
      const slot = (t: number) => { if (!rules.round) return t; const g = rules.round * 60; return Math.ceil(t / g) * g; };
      const at = new Map<number, State[]>(); const todo: number[] = []; const put = (s: State) => { const k = Math.floor(s.t / 60); let l = at.get(k); if (l && l.length === KEEP && l[KEEP - 1].cost <= s.cost) return; if (!l) { at.set(k, (l = [])); let i = todo.length; while (i && todo[i - 1] < k) i--; todo.splice(i, 0, k); } l.push(s); l.sort((x, y) => x.cost - y.cost); if (l.length > KEEP) l.length = KEEP; };
      put({ t: a, cost: 0, prev: null, start: a, gap: 0 }); let win: State | null = null, score = Infinity;
      for (let n = 0; todo.length && n < 1600; n++) for (const s of at.get(todo.pop()!)!) {
        const left = end - s.t; const c = s.cost + (left < 90 ? 0 : (left / 60) * 4.5 + 4) /* an empty hour is worse than any early return, better than one film twice running */; const start = slot(s.t), part = partAt(rules.parts, wd, start); let any = 0;
        const lastId = s.film?.id ?? before?.id;
        for (const f of best) {
          const len = cost.get(f.id)!; if (start + len > end) continue;
          const v = fits(f, tags.get(f.id)!, d.date, start, rules, part, plays, s, day0); if (!v) continue;
          let x = v.cost + whim.get(f.id)!; if (saved.has(f.id) && !part?.tags.length) x += 120; if (f.id === lastId) x += 2000; else if (kin(lastId, f)) x += 45; if (start + len > end - 90 && after?.id) { if (after.id === f.id) x += 2000; else if (kin(after.id, f)) x += 45; }
          put({ t: start + len, cost: s.cost + over(f, start, start + len) + x * Math.max(0.35, len / 3600) + (start - s.t) / 600, prev: s, film: f, start, gap: v.gap, early: v.early }); if (++any >= TRY) break;
        }
        if (c < score) { score = c; win = s; }
        // Nothing suits here, or too little does: leave a gap and go on, so that one thin hour never empties the day after it.
        if ((any === 0 && left > 1200) || (part?.tags.length && any < TRY)) { const to = Math.min(any ? Infinity : s.t + 900, edges.find((x) => x > s.t) ?? Infinity); if (to < end) put({ ...s, t: to, cost: s.cost + ((to - s.t) / 60) * 4.5 + 1 }); }
      }
      const chosen: State[] = []; for (let s = win; s?.film; s = s.prev) chosen.unshift(s);
      for (const s of chosen) {
        const f = s.film!; const b = showOf(f, rules.films[f.id]?.adFree ? { breakSec: 0, everySec: 0 } : rules.ads, d.date, s.start);
        b.why = !Number.isFinite(s.gap) ? 'Not aired in the time we can see' : s.early ? `Only ${ago(s.gap)} from another airing: nothing better fits here` : `${ago(s.gap)} from its nearest other airing`;
        d.blocks.push(b); note({ id: f.id, at: day0 + s.start }); added++; if (s.early) early++;
      }
      d.blocks = order(d.blocks); yield;
    }
    empty += holes(d.blocks, 300).filter((h) => h.start + h.sec > from).reduce((n, h) => n + h.sec, 0);
  }
  // How long one pass through the library lasts, against how long it has to last.
  const hours = usable.reduce((n, f) => n + cost.get(f.id)!, 0) / 3600;
  const short = early && hours < rules.restHours ? `Your library fills ${Math.round(hours)} hours. Resting every film for ${ago(rules.restHours * 3600)} needs ${rules.restHours} hours of films, so some return sooner.` : empty > 1800 && thin[0] ? `You have ${thin[0].have ? `${ago(thin[0].have)} of films` : 'nothing'} for ${thin[0].p.name}, so some of it stays empty.` : '';
  return { days: plan, added, early, empty, short };
}

/** Other films for one place, best first. */
export function instead(days: Day[], date: string, b: Block, o: FillOptions, most = 8): Array<{ film: Film; gap: number; early: boolean; over: number }> {
  const d = days.find((x) => x.date === date)!; const rest = days.map((x) => (x === d ? { ...x, blocks: remove(x.blocks, b.key) } : x)); const plays = new Map<string, number[]>(); for (const a of [...o.other, ...airingsOf(rest)]) plays.set(a.id, [...(plays.get(a.id) ?? []), a.at]);
  const next = d.blocks.find((x) => x.start > b.start); const room = (next ? next.start : DAY_SEC) - b.start; const out: Array<{ film: Film; gap: number; early: boolean; over: number; c: number }> = [];
  for (const f of o.films) { if (f.id === b.id || f.sec < 60) continue; const v = fits(f, tagsOf(f, o.rules), date, b.start, o.rules, partAt(o.rules.parts, weekdayOf(date), b.start), plays, null, abs(date, 0)); if (!v) continue; const len = showOf(f, o.rules.films[f.id]?.adFree ? { breakSec: 0, everySec: 0 } : o.rules.ads, date, 0).sec; const over = Math.max(0, len - room); out.push({ film: f, gap: v.gap, early: v.early, over, c: v.cost + Math.abs(room - len) / 60 + (over ? 200 : 0) }); }
  return out.sort((x, y) => x.c - y.c).slice(0, most).map(({ c, ...x }) => x);
}

// ---- compare and publish
export interface Change { date: string; kind: 'new' | 'gone' | 'moved'; title: string; start: number; was?: number }
export function compare(before: Day[], after: Day[]): Change[] {
  const out: Change[] = [];
  for (const b of after) {
    const old = [...(before.find((x) => x.date === b.date)?.blocks ?? [])].filter((x) => x.kind !== 'break'), now = b.blocks.filter((x) => x.kind !== 'break'); const name = (x: Block) => x.id || x.title;
    const left = now.filter((x) => { const i = old.findIndex((y) => name(y) === name(x) && y.start === x.start); if (i >= 0) old.splice(i, 1); return i < 0; });
    for (const x of left) { const i = old.findIndex((y) => name(y) === name(x)); if (i >= 0) out.push({ date: b.date, kind: 'moved', title: x.title, start: x.start, was: old.splice(i, 1)[0].start }); else out.push({ date: b.date, kind: 'new', title: x.title, start: x.start }); }
    for (const x of old) out.push({ date: b.date, kind: 'gone', title: x.title, start: x.start });
  }
  return out.sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
}

/** One document holds a channel's schedule, and the database takes a megabyte at most. */
export const ROOM = 900_000;
/** The schedule with these days in it: for their dates alone, or for their weekdays from now on. */
export function publish(latest: FastChannelSchedule, days: Day[], how: 'dates' | 'weekly', today: string): FastChannelSchedule {
  const dateSlots = Object.fromEntries(Object.entries(latest.dateSlots ?? {}).filter(([k]) => k >= addDays(today, -1))); const weeklySlots = { ...(latest.weeklySlots ?? {}) };
  for (const d of days) { const s = slotsOf(d); if (how === 'dates') dateSlots[d.date] = s; else { weeklySlots[weekdayOf(d.date)] = s; delete dateSlots[d.date]; } }
  const next: FastChannelSchedule = { ...latest, autoGenerated: false, dateSlots }; if (how === 'weekly' || latest.weeklySlots) next.weeklySlots = weeklySlots;
  const size = new TextEncoder().encode(JSON.stringify(next)).length; if (size > ROOM) throw new Error('That is more than one schedule can hold. Publish fewer days at a time, or make it the plan for every week.');
  return next;
}
