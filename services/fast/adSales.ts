// adSales — a station's own advertising: who bought what, which break each spot goes in, and whether it really aired.
//
// Pure: no network and no clock of its own. The server (routes/fastAds.ts) runs the same rules as the screen, so what a
// salesperson sees while typing an order is what is placed. A spot that has aired, or is about to, is never moved.
// Money is in whole cents, moments are UTC ms, times of day are seconds from the station's midnight, dates 'YYYY-MM-DD'.
import type { FastChannelSchedule } from '../../types';
import { scheduleGrid } from '../fastChannelTimeline';
import { secondsSinceZonedMidnight } from '../platformClock';
import { addDays, weekdayOf, zonedDateKey } from './voteSchedule';

export { addDays };
export interface Advertiser { id: string; name: string; /** What they sell. Two of the same kind are rivals. */ kind: string; person?: string; email?: string; phone?: string; address?: string; crmId?: string; billingId?: string }
export interface Spot { id: string; who: string; title: string; sec: number; /** Ad-ID, ISCI or the agency's own code. */ code?: string; video?: string; url?: string; from?: string; until?: string; off?: boolean }
export interface Line { id: string; spots: string[]; n: number; per: 'day' | 'week' | 'order'; /** 0 is Sunday. */ days: number[]; from: number; to: number; cents: number; /** Breaks somebody took it out of. */ not?: number[] }
export interface Order { id: string; no: string; who: string; name: string; state: 'draft' | 'on' | 'stopped'; first: string; last: string; lines: Line[]; agency?: { name: string; pct: number }; tax?: number; po?: string; /** Days to pay. */ terms: number }
export interface AdRules {
  /** Minutes between two rivals, and between two spots of one advertiser. Never in one break, whatever these say. */
  rival: number; same: number;
  /** Seconds of every break kept for the station itself. */
  leave: number;
  /** Kinds that may only air between these times. */
  late: { kinds: string[]; from: number; to: number };
  /** A spot that did not air gets a new place by itself, up to so many days after the order ends. */
  again: 'auto' | 'ask'; againDays: number;
}
export type Settled = { how: 'aired' | 'missed' | 'waived' | 'again'; by?: string; at: number; why?: string };
export interface Seller { name?: string; address?: string; email?: string; phone?: string; payTo?: string }
export interface Book { advertisers: Advertiser[]; spots: Spot[]; orders: Order[]; rules: AdRules; /** Decided by a person, by placement. */ settled: Record<string, Settled>; seller?: Seller; /** The CRM these advertisers live in (businessPages id). */ crm?: string }
export interface Placed { id: string; order: string; line: string; spot: string; /** When its break begins. */ brk: number; at: number; sec: number; cents: number; /** The spot it makes good. */ for?: string }
export interface Break { at: number; sec: number; slot: string; date: string; clock: number; show?: string }
/** What the playout server wrote down: when it was watching, and what it showed: [moment, seconds]. */
export interface Air { cover: Array<[number, number]>; aired: Record<string, [number, number]> }

export const RULES: AdRules = { rival: 15, same: 30, leave: 10, late: { kinds: ['Alcohol', 'Gambling'], from: 22 * 3600, to: 5 * 3600 }, again: 'auto', againDays: 14 };
export const KINDS = ['Alcohol', 'Cars', 'Clothing', 'Education', 'Entertainment', 'Food and drink', 'Gambling', 'Health', 'Home', 'Insurance', 'Law', 'Money', 'Phones and internet', 'Politics', 'Restaurants', 'Shops', 'Technology', 'Travel', 'Other'];
export const emptyBook = (): Book => ({ advertisers: [], spots: [], orders: [], rules: RULES, settled: {} });
export const NO_AIR: Air = { cover: [], aired: {} };
/** Nothing changes in a break this close to air: the playout server already has it. */
export const LOCK_MS = 10 * 60_000;
export const AHEAD_DAYS = 45;
const DAY = 86_400_000, WHOLE = 86_400;
const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const within = (t: number, from: number, to: number) => (from === to || (from === 0 && to >= WHOLE) ? true : from < to ? t >= from && t < to : t >= from || t < to);

/** Every advert break between two moments, and the show it is in. */
export function breaksOf(schedule: FastChannelSchedule, fromMs: number, untilMs: number): Break[] {
  const tz = schedule.timezone || 'UTC'; const out: Break[] = []; let show: string | undefined;
  for (const { slot, startMs, stopMs } of scheduleGrid(schedule, fromMs, untilMs)) {
    if (!slot) continue;
    if (slot.type !== 'AD_BREAK') { show = slot.videoTitle || slot.liveSourceTitle || show; continue; }
    // A break half over at `fromMs` keeps its own beginning, which is its name.
    out.push({ at: Math.round(startMs), sec: Math.round((stopMs - startMs) / 1000), slot: slot.id, date: zonedDateKey(startMs, tz), clock: Math.round(secondsSinceZonedMidnight(startMs, tz)), show });
  }
  return out;
}

// ---- did it air
export type Verdict = 'coming' | 'aired' | 'short' | 'missed' | 'waived' | 'unknown';
export const startOf = (p: Placed) => p.brk + p.at * 1000;
/** The server's own record comes first: a person can only speak for a time it was not watching, or say that a spot does not count. */
export function verdict(p: Placed, air: Air, settled: Book['settled'], now: number): Verdict {
  const s = settled[p.id]; const a = startOf(p), z = a + p.sec * 1000;
  if (s?.how === 'waived') return 'waived'; if (z > now) return 'coming'; if (s?.how === 'missed') return 'missed';
  const real = air.aired[p.id]; if (real) return real[1] >= p.sec - 1 ? 'aired' : 'short';
  if (air.cover.some(([x, y]) => x <= a && y >= z + 5000)) return 'missed';
  if (s?.how === 'aired') return 'aired';
  return z > now - 15 * 60_000 ? 'coming' : 'unknown';
}
export const didNot = (v: Verdict) => v === 'missed' || v === 'short';
export function mergeAir(a: Air, b: Air): Air {
  const l = [...a.cover, ...b.cover].filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0]); const cover: Array<[number, number]> = [];
  for (const [x, y] of l) { const t = cover[cover.length - 1]; if (t && x <= t[1] + 1000) t[1] = Math.max(t[1], y); else cover.push([x, y]); }
  const aired = { ...a.aired }; for (const [k, v] of Object.entries(b.aired)) if (!aired[k] || v[1] > aired[k][1]) aired[k] = v;
  return { cover, aired };
}

// ---- placing
/** The days of a flight a line may use. */
const dayCount = (l: Line, first: string, last: string) => { let n = 0; for (let d = first; d <= last && n < 800; d = addDays(d, 1)) if (l.days.includes(weekdayOf(d))) n++; return n; };
/** Which promise a date belongs to, how much is promised in it, and from when to when it runs. */
function promise(l: Line, o: Order, date: string): { key: string; n: number; first: string; last: string } {
  if (l.per === 'day') return { key: date, n: l.n, first: date, last: date };
  if (l.per === 'order') return { key: 'all', n: l.n, first: o.first, last: o.last };
  const w = Math.floor(daysFrom(o.first, date) / 7), first = addDays(o.first, w * 7), end = addDays(first, 6), last = end < o.last ? end : o.last;
  const all = l.days.length || 1; return { key: `w${w}`, n: Math.max(1, Math.round((l.n * dayCount(l, first, last)) / all)), first, last };
}
/** How many spots a line comes to, start to end. */
export function spotsIn(l: Line, o: Pick<Order, 'first' | 'last'>): number {
  if (l.per === 'order') return l.n; if (l.per === 'day') return l.n * dayCount(l, o.first, o.last);
  let n = 0; for (let d = o.first; d <= o.last; d = addDays(d, 7)) { const p = promise(l, o as Order, d); if (dayCount(l, p.first, p.last)) n += p.n; } return n;
}
export const worth = (o: Pick<Order, 'first' | 'last' | 'lines'>) => o.lines.reduce((n, l) => n + spotsIn(l, o) * l.cents, 0);

export type Why = 'full' | 'rival' | 'same' | 'late' | 'none' | 'spot';
export const WHY: Record<Why, string> = { full: 'the breaks in that time are full', rival: 'a rival is too close in the breaks that are left', same: 'its own spots would come too close together', late: 'this kind may only air late at night', none: 'there are no breaks in that time', spot: 'its spot has no dates that fit' };
export interface Short { order: string; line: string; n: number; why: Why }
export interface Plan { placed: Placed[]; short: Short[]; /** Spots that did not air and still need a new place. */ owed: string[] }

/** What did not air and has no new place yet, by the first spot it was. */
export function owedOf(book: Book, placed: Placed[], air: Air, now: number): Placed[] {
  const root = new Map<string, { p: Placed; open: boolean }>();
  for (const p of placed) { const v = verdict(p, air, book.settled, now); const k = p.for ?? p.id; const r = root.get(k); const open = didNot(v); if (!r) root.set(k, { p, open }); else { r.open = r.open && open; if (!p.for) r.p = p; } }
  return [...root.values()].filter((r) => r.open && book.orders.some((o) => o.id === r.p.order && o.state === 'on')).map((r) => r.p);
}

/**
 * A break for every spot that is promised. What was placed before stays where it is as long as it still may be there.
 * `breaks` should begin a few hours back, so that a rival who has just aired counts too.
 */
export function plan(book: Book, had: Placed[], breaks: Break[], air: Air, now: number, tz: string, id: () => string): Plan {
  const lock = now + LOCK_MS, R = book.rules; const orders = new Map(book.orders.map((o) => [o.id, o])), spots = new Map(book.spots.map((s) => [s.id, s])), kinds = new Map(book.advertisers.map((a) => [a.id, a.kind]));
  const at = new Map(breaks.map((b, i) => [b.at, i])); const inside: Placed[][] = breaks.map(() => []); const used = breaks.map(() => 0); const until = breaks.length ? breaks[breaks.length - 1].date : '';
  const lineOf = (p: Placed) => orders.get(p.order)?.lines.find((l) => l.id === p.line);
  const count = new Map<string, number>(); const bump = (k: string) => count.set(k, (count.get(k) ?? 0) + 1); const got = (k: string) => count.get(k) ?? 0;
  const clocks = new Map<string, number[]>(); const uses = new Map<string, number>();
  const put = (p: Placed, i: number | undefined, date: string) => {
    if (i != null) { inside[i].push(p); used[i] += p.sec; } if (p.for) return;
    const o = orders.get(p.order), l = lineOf(p); if (!o || !l) return; bump(`${p.line}|${promise(l, o, date).key}`); bump(`${p.line}|on|${date}`); if (i != null) { const c = clocks.get(p.line) ?? []; c.push(breaks[i].clock); clocks.set(p.line, c.slice(-40)); } uses.set(`${p.line}|${p.spot}`, (uses.get(`${p.line}|${p.spot}`) ?? 0) + 1);
  };
  /** May this advertiser be in this break? */
  const no = (i: number, who: string, sec: number): Why | null => {
    if (used[i] + sec > breaks[i].sec - R.leave) return 'full'; const kind = kinds.get(who) || 'Other'; const far = Math.max(R.rival, R.same) * 60_000;
    if (R.late.kinds.includes(kind) && !within(breaks[i].clock, R.late.from, R.late.to)) return 'late';
    for (const step of [-1, 1]) for (let j = step < 0 ? i : i + 1; j >= 0 && j < breaks.length && Math.abs(breaks[j].at - breaks[i].at) <= far; j += step) for (const p of inside[j]) {
      const w = orders.get(p.order)?.who; const gap = Math.abs(breaks[j].at - breaks[i].at);
      if (w === who) { if (j === i || gap < R.same * 60_000) return 'same'; } else if (kind !== 'Other' && kinds.get(w ?? '') === kind && (j === i || gap < R.rival * 60_000)) return 'rival';
    }
    return null;
  };
  const inTime = (l: Line, b: Break) => l.days.includes(weekdayOf(b.date)) && within(b.clock, l.from, l.to) && !l.not?.includes(b.at);
  const good = (s: Spot | undefined, date: string) => !!s && !s.off && s.sec > 0 && (!s.from || date >= s.from) && (!s.until || date <= s.until);
  /** What of a promise is due by the last day we can see. */
  const due = (l: Line, p: ReturnType<typeof promise>) => { if (p.last <= until) return p.n; const all = dayCount(l, p.first, p.last); return all ? Math.ceil((p.n * dayCount(l, p.first, until)) / all) : 0; };

  // What has aired or is about to stays, whatever has changed since.
  const placed: Placed[] = []; const zone = (ms: number) => { const i = at.get(ms); return i != null ? breaks[i].date : zonedDateKey(ms, tz); }; const today = zone(now);
  const old = [...had].sort((a, b) => a.brk - b.brk || a.at - b.at);
  for (const p of old) if (p.brk < lock) { placed.push(p); put(p, at.get(p.brk), zone(p.brk)); }
  const owed = owedOf(book, placed, air, now); const owedIds = new Set(owed.filter((p) => R.again === 'auto' || book.settled[p.id]?.how === 'again').map((p) => p.id));
  const againUntil = (p: Placed, o: Order) => { const e = addDays(zone(p.brk), R.againDays), f = addDays(o.last, R.againDays); return e > f ? e : f; };
  for (const p of old) {
    if (p.brk < lock) continue; const o = orders.get(p.order), l = lineOf(p), i = at.get(p.brk); if (!o || !l || i == null || o.state !== 'on') continue; const b = breaks[i];
    const s = spots.get(p.spot); if (!good(s, b.date) || !inTime(l, b) || (!p.for && !l.spots.includes(p.spot)) || s!.sec !== p.sec || no(i, o.who, p.sec)) continue;
    if (p.for) { if (!owedIds.has(p.for) || b.date > againUntil(p, o)) continue; owedIds.delete(p.for); }
    else { if (b.date < o.first || b.date > o.last) continue; const pr = promise(l, o, b.date); if (got(`${l.id}|${pr.key}`) >= due(l, pr)) continue; }
    const q = { ...p, cents: p.for ? p.cents : l.cents }; placed.push(q); put(q, i, b.date);
  }

  const short: Short[] = []; const tally = (w: Map<Why, number>): Why => [...w].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none';
  /** The best of these breaks for one more spot of a line, or why there is none. */
  const best = (o: Order, l: Line, list: number[], spotIds: string[]): { i: number; spot: Spot } | Why => {
    const why = new Map<Why, number>(); let top: { i: number; spot: Spot; cost: number } | null = null; const mine = clocks.get(l.id) ?? [];
    for (const i of list) {
      const b = breaks[i]; const can = spotIds.map((x) => spots.get(x)).filter((s): s is Spot => good(s, b.date)).sort((x, y) => (uses.get(`${l.id}|${x.id}`) ?? 0) - (uses.get(`${l.id}|${y.id}`) ?? 0));
      if (!can.length) { why.set('spot', (why.get('spot') ?? 0) + 1); continue; }
      const spot = can.find((s) => !no(i, o.who, s.sec)); if (!spot) { const w = no(i, o.who, can[0].sec)!; why.set(w, (why.get(w) ?? 0) + 1); continue; }
      // Different times on different days, room left for others, and its own spots far apart.
      const near = mine.filter((c) => Math.abs(c - b.clock) < 1800).length; let own = 6 * 3600; for (let j = i - 1; j >= 0 && breaks[i].at - breaks[j].at < own * 1000; j--) if (inside[j].some((p) => p.line === l.id)) own = (breaks[i].at - breaks[j].at) / 1000; for (let j = i + 1; j < breaks.length && breaks[j].at - breaks[i].at < own * 1000; j++) if (inside[j].some((p) => p.line === l.id)) own = (breaks[j].at - breaks[i].at) / 1000;
      const cost = near * 0.5 + (used[i] / Math.max(1, b.sec)) * 0.8 + (1 - own / (6 * 3600)) * 1.5 + (((b.at / 1000) * 2654435761) % 997) / 9970; if (!top || cost < top.cost) top = { i, spot, cost };
    }
    return top ?? tally(why);
  };
  const add = (o: Order, l: Line, i: number, spot: Spot, more: Partial<Placed> = {}) => { const p: Placed = { id: id(), order: o.id, line: l.id, spot: spot.id, brk: breaks[i].at, at: 0, sec: spot.sec, cents: l.cents, ...more }; placed.push(p); put(p, i, breaks[i].date); };

  // Those with the fewest places to go choose first; then who pays most for a second.
  const jobs: Array<{ o: Order; l: Line; pr: ReturnType<typeof promise>; list: number[]; need: number; tight: number }> = [];
  for (const o of book.orders) if (o.state === 'on') for (const l of o.lines) {
    const by = new Map<string, { pr: ReturnType<typeof promise>; list: number[] }>();
    // A day with no break at all is still promised.
    for (let d = o.first > today ? o.first : today; d <= o.last && d <= until; d = addDays(d, 1)) if (l.days.includes(weekdayOf(d))) { const pr = promise(l, o, d); if (!by.has(pr.key)) by.set(pr.key, { pr, list: [] }); }
    breaks.forEach((b, i) => { if (b.at >= lock && b.date >= o.first && b.date <= o.last && inTime(l, b)) by.get(promise(l, o, b.date).key)?.list.push(i); });
    for (const { pr, list } of by.values()) { const need = due(l, pr) - got(`${l.id}|${pr.key}`); if (need > 0) jobs.push({ o, l, pr, list, need, tight: need / Math.max(1, list.length) }); }
  }
  jobs.sort((a, b) => b.tight - a.tight || b.l.cents - a.l.cents || a.l.id.localeCompare(b.l.id) || a.pr.first.localeCompare(b.pr.first));
  for (const { o, l, list, need } of jobs) {
    const days = new Map<string, number[]>(); for (const i of list) { const d = breaks[i].date; const x = days.get(d); if (x) x.push(i); else days.set(d, [i]); }
    let left = need; const why = new Map<Why, number>();
    while (left > 0 && days.size) {
      const [d, x] = [...days].sort((a, b) => got(`${l.id}|on|${a[0]}`) - got(`${l.id}|on|${b[0]}`) || a[0].localeCompare(b[0]))[0];
      const r = best(o, l, x, l.spots); if (typeof r === 'string') { why.set(r, (why.get(r) ?? 0) + x.length); days.delete(d); continue; } add(o, l, r.i, r.spot); left--;
    }
    if (left > 0) { const s = short.find((x) => x.line === l.id); if (s) s.n += left; else short.push({ order: o.id, line: l.id, n: left, why: tally(why) }); }
  }
  // A new place for what did not air: the same days and times, as soon as there is room.
  const still: string[] = [];
  for (const p of owed) {
    if (!owedIds.has(p.id)) { if (R.again === 'ask' && book.settled[p.id]?.how !== 'again') still.push(p.id); continue; }
    const o = orders.get(p.order), l = lineOf(p); if (!o || !l) continue; const end = againUntil(p, o); let done = false;
    const days = new Map<string, number[]>(); breaks.forEach((b, i) => { if (b.at >= lock && b.date <= end && inTime(l, b)) days.set(b.date, [...(days.get(b.date) ?? []), i]); });
    for (const x of days.values()) { const r = best(o, l, x, [...new Set([p.spot, ...l.spots])]); if (typeof r !== 'string') { add(o, l, r.i, r.spot, { for: p.id, cents: p.cents }); done = true; break; } }
    if (!done) still.push(p.id);
  }
  // One after another from the top of the break; what is locked keeps its second.
  inside.forEach((l, i) => { if (breaks[i].at < lock) return; let t = 0; for (const p of l) { p.at = t; t += p.sec; } });
  return { placed: placed.sort((a, b) => a.brk - b.brk || a.at - b.at), short, owed: still };
}

// ---- an order at a glance
export interface Progress { all: number; aired: number; coming: number; missed: number; unknown: number; made: number; waived: number }
export function progress(o: Order, placed: Placed[], air: Air, settled: Book['settled'], now: number): Progress {
  const r: Progress = { all: o.lines.reduce((n, l) => n + spotsIn(l, o), 0), aired: 0, coming: 0, missed: 0, unknown: 0, made: 0, waived: 0 };
  for (const p of placed) if (p.order === o.id) { const v = verdict(p, air, settled, now); if (v === 'aired') { r.aired++; if (p.for) r.made++; } else if (v === 'coming') r.coming++; else if (v === 'unknown') r.unknown++; else if (v === 'waived') r.waived++; else r.missed++; }
  return r;
}

/** What is wrong with an order, in words, or null. */
export function orderTrouble(o: Order, book: Book): string | null {
  if (!book.advertisers.some((a) => a.id === o.who)) return 'Choose who it is for.'; if (!o.name.trim()) return 'Give the order a name.';
  if (!/^\d{4}-\d\d-\d\d$/.test(o.first) || !/^\d{4}-\d\d-\d\d$/.test(o.last)) return 'Choose the first and the last day.'; if (o.last < o.first) return 'The last day is before the first.'; if (daysFrom(o.first, o.last) > 730) return 'An order can run for two years at most.';
  if (!o.lines.length) return 'Say how many spots, and when.';
  for (const l of o.lines) {
    if (!l.spots.length || l.spots.some((s) => book.spots.find((x) => x.id === s)?.who !== o.who)) return 'Choose which spot to run.'; if (!(Number.isInteger(l.n) && l.n > 0 && l.n <= 2000)) return 'Say how many spots, from 1 to 2,000.'; if (!l.days.length) return 'Choose at least one day of the week.';
    if (!Number.isSafeInteger(l.cents) || l.cents < 0 || l.cents > 1e9) return 'Put in a price for one spot. Nothing is fine for a free one.'; if (!spotsIn(l, o)) return 'None of those days of the week are between the first and the last day.';
  }
  if (o.agency && !(o.agency.pct >= 0 && o.agency.pct <= 50)) return 'The agency’s share can be 0 to 50 percent.'; if (o.tax != null && !(o.tax >= 0 && o.tax <= 50)) return 'Tax can be 0 to 50 percent.';
  return null;
}

// ---- what the playout server wrote down
/**
 * The as-run log of a channel (rust/plajah-playout, asrun/*.jsonl) as proof. Two players run in step and one of them is in
 * front: a spot counts for as long as the player in front was showing it, without the time its picture stood still.
 * `days` are the log files in order; time between files counts as watched, as the server writes until it is stopped.
 */
export function airFrom(days: string[][]): Air {
  const parts = new Map<string, Array<[number, number]>>(); const aired: Air['aired'] = {}; const cover = seenOnAir(days, (key, a, z, what) => { const m = /\/ad-([0-9a-z]+)@/.exec(key); if (!m || what.still) return; const l = parts.get(m[1]) ?? []; l.push([a, z]); parts.set(m[1], l); });
  // Pieces that touch or lie over each other are one showing.
  for (const [id, l] of parts) { l.sort((a, b) => a[0] - b[0]); let sum = 0, z = 0; for (const [a, b] of l) { const f = Math.max(a, z); if (b > f) sum += b - f; z = Math.max(z, b); } aired[id] = [l[0][0], Math.round(sum / 100) / 10]; }
  return { cover, aired };
}
/** Walks the log and tells every piece of time in which something was on air, adverts or not. `still`: on when the log ends. Returns the time it covers. */
export function seenOnAir(days: string[][], add: (key: string, from: number, to: number, what: { title?: string | null; path?: string | null; still?: boolean }) => void): Air['cover'] {
  type E = { utc_ms: number; by: string; ev: string; title?: string | null; path?: string | null; key?: string; front?: boolean | number; why?: string; player?: number; for_ms?: number }; const all: E[] = [];
  for (const f of days) for (const l of f) { try { const e = JSON.parse(l); if (e?.utc_ms) all.push(e); } catch { /* a line cut short by a power cut */ } }
  if (!all.length) return []; all.sort((a, b) => a.utc_ms - b.utc_ms);
  const cover: Air['cover'] = [[all[0].utc_ms, all[all.length - 1].utc_ms]]; const seat = (e: E) => String(e.by).split(':')[0]; const isPlayer = (s: string) => /^player\d/.test(s);
  // Without a screen the encoders of the live feed are the channel.
  const screens = all.some((e) => isPlayer(seat(e))); const counts = (s: string) => (screens ? isPlayer(s) : /^feed\d/.test(s));
  const on = new Map<string, { key: string; from: number; by: string; title?: string | null; path?: string | null }>(); let front: string | null = null, since = 0, stood = 0;
  const close = (s: string, z: number, still = false) => { const x = on.get(s); if (!x || screens && s !== front) return; const a = Math.max(x.from, screens ? since : 0), b = stood ? Math.min(z, stood) : z; if (b > a) add(x.key, a, b, { title: x.title, path: x.path, still }); };
  const lead = (s: string | null, t: number) => { if (s === front) return; if (front) close(front, t); front = s; since = t; stood = 0; };
  for (const e of all) {
    const s = seat(e), t = e.utc_ms;
    if (s === 'watchdog') {
      if (e.ev === 'watchdog' || e.ev === 'stopped') { for (const k of on.keys()) close(k, t); on.clear(); front = null; }
      // One of them died or hung: what it showed ended a moment before anybody noticed.
      else if (e.ev === 'fault' && e.player != null) { const k = e.player < 2 ? `player${e.player}` : `feed${e.player - 2}`; if (counts(k)) { close(k, t - Math.max(300, e.for_ms ?? 0)); on.delete(k); if (k === front) front = null; } }
      continue;
    }
    if (!counts(s)) continue; const x = on.get(s);
    if (e.ev === 'handover') { const quiet = /went quiet/.test(e.why ?? ''); if (quiet && front && front !== s && !stood) stood = t - 250; lead(quiet ? s : [...on.keys()].find((k) => k !== s) ?? null, t); continue; }
    if (e.front === true) lead(s, t);
    if (e.ev === 'fault' && s === front && /no new picture/.test(e.why ?? '')) { if (!stood) stood = t - 500; continue; }
    if (e.ev === 'on' && e.key) { if (x && x.key !== e.key) close(s, t); if (!x || x.key !== e.key || x.by !== e.by) on.set(s, { key: e.key, from: t, by: e.by, title: e.title, path: e.path }); if (s === front) stood = 0; }
    if (e.ev === 'off') { close(s, t); on.delete(s); if (s === front) stood = 0; }
  }
  for (const k of on.keys()) close(k, all[all.length - 1].utc_ms, true);
  return cover;
}
