// A resident's day: a list of stops (where, from when to when, doing what) worked out from their role, job, school, traits, the day of the week and a
// per-day roll, with the travel between stops filled in. A pure function of (register, person, day): the server and every client get the same day.

import { weekdaysOnly, type Use } from './buildings';
import { h01 } from './rng';
import { TRAIT, type Person, type Register } from './register';

export type Act = 'sleep' | 'home' | 'work' | 'school' | 'daycare' | 'lunch' | 'grocery' | 'shop' | 'eat' | 'sport' | 'park' | 'fishing' | 'church' | 'gym' | 'visit' | 'study' | 'travel' | 'story';
export interface Stop { place: number; from: number; to: number; act: Act; label?: string; story?: string }
/** a travel stop also says where it set out from */
export interface Seg extends Stop { fromPlace?: number }

export const DAY0 = Date.UTC(2026, 0, 1);                                              // day 0: Thursday 1 January 2026
export const dayIndex = (ms: number): number => Math.floor((ms - DAY0) / 86400000);
/** 0 Monday .. 6 Sunday */
export const dow = (day: number): number => ((day + 3) % 7 + 7) % 7;
export const isWeekend = (day: number): boolean => dow(day) >= 5;
export const DOW_NAME = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** the calendar month (1-12) of a day */
export const monthOf = (day: number): number => new Date(DAY0 + day * 86400000).getUTCMonth() + 1;
/** how keen people are to be outdoors in a month on the upper Great Lakes: winter keeps them in */
export const OUTDOOR_SEASON = [0, 0.18, 0.2, 0.45, 0.7, 0.95, 1, 1, 1, 0.9, 0.7, 0.4, 0.2];
/** sunset (minutes) by month, roughly, for the latitude */
export const SUNSET = [0, 17 * 60 + 15, 18 * 60, 19 * 60 + 40, 20 * 60 + 20, 21 * 60, 21 * 60 + 15, 21 * 60 + 10, 20 * 60 + 30, 19 * 60 + 30, 18 * 60 + 30, 17 * 60 + 10, 17 * 60];

/** does this person work on this day (shops and the like give two days off a week by person) */
export function worksOn(reg: Register, p: Person, day: number): boolean {
  if (p.work < 0) return false;
  const w = reg.places[p.work];
  if (weekdaysOnly(w.use as Use)) return !isWeekend(day);
  const off1 = p.id % 7, off2 = (p.id * 3 + 2) % 7;
  return dow(day) !== off1 && dow(day) !== off2;
}

/** travel minutes between two places: walk under 900 m, drive beyond */
export function travelMin(reg: Register, a: number, b: number): number {
  if (a === b || a < 0 || b < 0) return 0;
  const A = reg.places[a], B = reg.places[b], d = Math.hypot(A.x - B.x, A.z - B.z);
  return Math.max(2, Math.min(55, Math.round(d < 900 ? d / 1.35 / 60 : 4 + d / 10 / 60)));
}

/** the stops a person means to make (no travel yet) */
function intentions(reg: Register, p: Person, day: number): Stop[] {
  const hh = reg.households[p.hh], H = hh.haunts, home = hh.home, d = dow(day), wk = isWeekend(day);
  const r = (k: string): number => h01(reg.seed, p.id, day, k);
  const has = (t: number): boolean => (p.traits & t) !== 0;
  const mon = monthOf(day), season = OUTDOOR_SEASON[mon], dusk = SUNSET[mon];
  /** an outdoor plan starting at `t`: less likely in winter, and not after dark */
  const outside = (t: number): number => (t > dusk ? 0.15 : 1) * season;
  const s: Stop[] = [];
  const add = (place: number, from: number, to: number, act: Act, label?: string): void => { if (place >= 0 && to > from) s.push({ place, from: Math.round(from), to: Math.round(to), act, label }); };
  const wake = (has(TRAIT.NIGHT) ? 8.5 * 60 : 6.5 * 60) + r('wake') * 50;
  // yesterday's night shift ends this morning
  if (p.role === 'worker' && worksOn(reg, p, day - 1)) { const sh = reg.places[p.work].shifts[p.shift]; if (sh && sh[1] > 1440) add(p.work, 0, sh[1] - 1440, 'work'); }
  let free = wake;                                                                     // when the day's own plans can start
  switch (p.role) {
    case 'worker': {
      if (worksOn(reg, p, day)) {
        const sh = reg.places[p.work].shifts[p.shift] ?? [540, 1020];
        const start = sh[0] + Math.round((r('late') - 0.5) * 10), end = Math.min(1440, sh[1]);
        if (sh[1] <= 1440) {
          const lunch = p.lunch >= 0 && end - start >= 420 && r('lunch') < 0.35;
          if (lunch) { const m = start + (end - start) / 2 - 15; add(p.work, start, m, 'work'); add(p.lunch, m + 5, m + 35, 'lunch'); add(p.work, m + 40, end, 'work'); }
          else add(p.work, start, end, 'work');
          free = end;
          // a fill-up on the way home now and then (drivers only: work more than a walk away)
          if (H.gas >= 0 && end < 1380 && r('fuel') < 0.025) { const W = reg.places[p.work], hm = reg.places[home]; if (Math.hypot(W.x - hm.x, W.z - hm.z) > 900) { add(H.gas, end + 10, end + 20, 'shop', 'filling up'); free = end + 20; } }
        } else { add(p.work, start, 1440, 'work'); free = 0; }                          // the night shift starts tonight
      }
      break;
    }
    case 'student':
      if (!wk && p.school >= 0) { const coll = p.age >= 18; const a = coll ? 600 + r('class') * 120 : 465, b = coll ? a + 240 + r('len') * 120 : 915; add(p.school, a, b, 'school'); free = b; }
      break;
    case 'child':
      if (!wk && p.school >= 0 && hh.members.some((m) => reg.people[m].role === 'worker')) { add(p.school, 480, 1020, 'daycare'); free = 1440; }
      else free = 1440;                                                                // the little ones stay with family
      break;
  }
  // free time: the evening (or the whole day when not working)
  const dayOff = free === wake;
  const slot = (start: number, len: number, place: number, act: Act, label?: string): number => { add(place, start, start + len, act, label); return start + len; };
  if (free > 0 && free < 1380 && p.role !== 'child') {
    let t = Math.max(free + 20, dayOff ? wake + 60 + r('out') * 90 : free + 20);
    if (has(TRAIT.CHURCH) && d === 6 && H.church >= 0) t = Math.max(t, slot(10 * 60, 90, H.church, 'church'));
    if (has(TRAIT.CHURCH) && d === 2 && H.church >= 0 && r('midweek') < 0.4) t = Math.max(t, slot(19 * 60, 75, H.church, 'church', 'midweek service'));
    // the household's shopping is done by one adult a day (picked per day), not by everyone
    const adults = hh.members.filter((m) => reg.people[m].age >= 18);
    const shopper = adults.length ? adults[Math.floor(h01(reg.seed, hh.id, day, 'shopper') * adults.length)] === p.id : false;
    if (shopper && dayOff && H.grocery >= 0 && r('groc') < (wk ? 0.45 : 0.3)) t = slot(t, 30 + r('gl') * 25, H.grocery, 'grocery') + 15;
    else if (shopper && !dayOff && H.grocery >= 0 && r('groc') < 0.15) t = slot(t, 25, H.grocery, 'grocery') + 10;
    if (has(TRAIT.SPORTY) && r('sport') < (p.role === 'student' ? 0.55 : 0.4) && t < 20.5 * 60) {
      const courtOk = H.court >= 0 && r('season') < outside(t);                         // in the cold or the dark, the gym
      const court = courtOk && (r('which') < 0.6 || H.gym < 0) ? H.court : H.gym;
      if (court >= 0) t = slot(t, 60 + r('sl') * 45, court, court === H.court ? 'sport' : 'gym', court === H.court ? 'pickup basketball' : undefined) + 10;
    }
    if (has(TRAIT.OUTDOORS) && H.fishing >= 0 && r('fish') < (wk ? 0.2 : 0.07) * Math.max(season, 0.12)) {   // a few hardy ones fish through the ice
      const dawn = wk && r('dawn') < 0.35;
      if (dawn) add(H.fishing, 5.5 * 60, 9 * 60, 'fishing'); else if (t < dusk - 60) t = slot(t, Math.min(90 + r('fl') * 60, dusk - t), H.fishing, 'fishing') + 10;
    }
    if (has(TRAIT.FOODIE) && H.food >= 0 && r('eat') < 0.3 && t < 21 * 60) t = slot(Math.max(t, 18 * 60), 60, H.food, 'eat') + 10;
    if (has(TRAIT.SHOPPER) && H.shop >= 0 && r('shop') < (dayOff ? 0.5 : 0.2) && t < 19 * 60) t = slot(t, 45, H.shop, 'shop') + 10;
    if (has(TRAIT.READER) && H.library >= 0 && r('lib') < 0.25 && t < 18 * 60) t = slot(t, 70, H.library, 'study') + 10;
    if (has(TRAIT.SOCIAL) && hh.friends.length && r('visit') < (wk ? 0.45 : 0.2) && t < 21 * 60) {
      const f = reg.households[hh.friends[Math.floor(r('who') * hh.friends.length)]];
      t = slot(Math.max(t, 18.5 * 60), 120, f.home, 'visit', f.name) + 10;
    }
    if (p.role === 'retired' && H.park >= 0 && r('walk') < 0.5 * Math.max(season, 0.3)) slot(Math.max(wake + 90, 9 * 60), 60, H.park, 'park', 'morning walk');
    if (!has(TRAIT.HOMEBODY) && H.park >= 0 && wk && r('park') < 0.25 * outside(t) && t < dusk - 75) slot(t, 75, H.park, 'park');
  }
  // children go where a parent goes at the weekend: the park with the family
  if (p.role === 'child' && wk && H.park >= 0 && h01(reg.seed, hh.id, day, 'family-park') < 0.4 * season) add(H.park, 14 * 60, 16 * 60, 'park', 'with family');
  return s;
}

/** fit stops into the day in order: drop clashes, fill the gaps with home, add the travel between them */
export function layOut(reg: Register, home: number, stops: Stop[]): Seg[] {
  const sorted = [...stops].sort((a, b) => a.from - b.from);
  const kept: Stop[] = [];
  // on a clash the stronger stop stays: work and school, then stories, then everything else
  const rank = (x: Stop): number => (x.act === 'work' || x.act === 'school' || x.act === 'daycare' ? 3 : x.story ? 2 : 1);
  for (const st of sorted) {
    let ok = true;
    while (kept.length) {
      const prev = kept[kept.length - 1];
      if (st.from >= prev.to + travelMin(reg, prev.place, st.place)) break;
      if (rank(st) > rank(prev)) kept.pop(); else { ok = false; break; }
    }
    if (ok) kept.push(st);
  }
  const out: Seg[] = [];
  let at = home, t = 0, lastAct: Act = 'home';
  const push = (sg: Seg): void => { if (sg.to > sg.from) out.push(sg); };
  for (const st of kept) {
    const tr = st.from === 0 ? 0 : travelMin(reg, at, st.place);                        // a stop from midnight (a night shift) was reached yesterday
    const leave = Math.max(t, st.from - tr);
    if (at === home) push({ place: home, from: t, to: leave, act: t === 0 || leave < 7 * 60 ? (t === 0 ? 'sleep' : 'home') : 'home' });
    else if (leave > t) push({ place: at, from: t, to: leave, act: lastAct });            // lingering where the last stop was
    if (tr > 0) push({ place: st.place, fromPlace: at, from: leave, to: leave + tr, act: 'travel' });
    push({ ...st, from: Math.max(st.from, leave + tr) });
    at = st.place; t = Math.max(st.to, leave + tr); lastAct = st.act;
  }
  if (at !== home) { const tr = travelMin(reg, at, home); push({ place: home, fromPlace: at, from: t, to: Math.min(1440, t + tr), act: 'travel' }); t = Math.min(1440, t + tr); }
  push({ place: home, from: t, to: 1440, act: t > 21 * 60 ? 'sleep' : 'home' });
  // time at home before 6:30 and after 23:00 is sleep
  const split = (sg: Seg, at: number, before: Act, after: Act): Seg[] => (sg.from < at && sg.to > at ? [{ ...sg, to: at, act: before }, { ...sg, from: at, act: after }] : [sg]);
  return out
    .flatMap((sg) => (sg.act === 'home' && sg.place === home ? split(sg, 23 * 60, 'home', 'sleep') : [sg]))
    .flatMap((sg) => (sg.act === 'home' && sg.place === home ? split(sg, 6.5 * 60, 'sleep', 'home') : [sg]))
    .map((sg) => (sg.act === 'home' && sg.place === home && sg.to <= 6.5 * 60 ? { ...sg, act: 'sleep' as Act } : sg));
}

export function planDay(reg: Register, p: Person, day: number, extra: Stop[] = []): Seg[] {
  let base = intentions(reg, p, day);
  const keep: Stop[] = [];
  for (const st of extra) {
    // work and school come first: a short story stop (a car at the shop, an interview) is fitted into the shift, a long one (a party) waits for another day
    const clash = base.filter((b) => (b.act === 'work' || b.act === 'school' || b.act === 'daycare') && b.from < st.to && st.from < b.to);
    if (!clash.length) { keep.push(st); continue; }
    if (st.to - st.from > 90) continue;
    for (const c of clash) {
      const tr = travelMin(reg, c.place, st.place);
      base = base.filter((b) => b !== c);
      if (st.from - tr - c.from > 10) base.push({ ...c, to: st.from - tr });
      if (c.to - (st.to + tr) > 10) base.push({ ...c, from: st.to + tr });
    }
    keep.push(st);
  }
  return layOut(reg, reg.households[p.hh].home, [...base, ...keep]);
}
