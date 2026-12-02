// Mini-stories: small arcs that play out across a week among the residents. Each is chosen by a deterministic roll per household (or person) per week,
// adds stops to the people in it (so you can find them there in the world) and writes beats: the lines a neighbour, the Journal or a local news
// feed can tell. Same register + same week = the same stories everywhere.

import { DAY0, dow, DOW_NAME } from './schedule';
import type { Stop } from './schedule';
import { h01, hash } from './rng';
import { TRAIT, type Person, type Register } from './register';

export type StoryKind = 'birthday' | 'rivalry' | 'carTrouble' | 'jobHunt' | 'yardSale' | 'dateNight' | 'fishingTrip' | 'potluck';
export interface Beat { day: number; minute: number; text: string }
export interface Story {
  id: string; kind: StoryKind; title: string; week: number;
  people: number[]; households: number[];
  /** stops by person and day: personId -> day -> stops */
  stops: Map<number, Map<number, Stop[]>>;
  beats: Beat[];
}

const full = (p: Person): string => `${p.first} ${p.last}`;
/** the first day (Monday) of the week holding `day` */
export const weekOf = (day: number): number => day - dow(day);

function mk(kind: StoryKind, id: string, title: string, week: number): Story { return { id, kind, title, week, people: [], households: [], stops: new Map(), beats: [] }; }
function addStop(s: Story, pid: number, day: number, st: Stop): void {
  if (!s.people.includes(pid)) s.people.push(pid);
  let m = s.stops.get(pid); if (!m) { m = new Map(); s.stops.set(pid, m); }
  const a = m.get(day) ?? []; a.push({ ...st, story: s.id }); m.set(day, a);
}

/** every story running in the week that holds `day` (Monday..Sunday) */
export function storiesForWeek(reg: Register, day: number): Story[] {
  const w0 = weekOf(day), wk = Math.floor(w0 / 7), out: Story[] = [];
  const sat = w0 + 5, sun = w0 + 6, P = reg.people, H = reg.households, PL = reg.places;
  const roll = (...k: (string | number)[]): number => h01(reg.seed, 'story', wk, ...k);
  const doy = (d: number): number => ((d % 365) + 365) % 365;
  for (const hh of H) {
    const home = PL[hh.home], members = hh.members.map((m) => P[m]);
    // a birthday this week: a party at home on Saturday afternoon, the friends come round
    for (const p of members) {
      const bd = p.birthday; let inWeek = false;
      for (let d = w0; d <= sun; d++) if (doy(d) === bd) inWeek = true;
      if (!inWeek || (p.age >= 18 && roll('bd', p.id) > 0.4)) continue;
      const turning = p.age + 1;
      const s = mk('birthday', `bd-${p.id}-${wk}`, `${p.first} turns ${turning}`, wk);
      s.households.push(hh.id, ...hh.friends);
      for (const m of hh.members) addStop(s, m, sat, { place: hh.home, from: 15 * 60, to: 19 * 60, act: 'story', label: `${p.first}'s birthday party` });
      for (const f of hh.friends) for (const m of H[f].members.slice(0, 3)) addStop(s, m, sat, { place: hh.home, from: 15 * 60 + 20, to: 18 * 60 + 30, act: 'story', label: `${p.first}'s birthday party` });
      s.beats.push({ day: sat, minute: 15 * 60, text: `Balloons on the porch at ${home.address}: ${full(p)} is turning ${turning}.` });
      out.push(s);
    }
    // a pickup rivalry at the court: Monday, Wednesday, Friday evenings; the score is rolled game by game
    if (hh.haunts.court >= 0) for (const p of members) {
      if (!(p.traits & TRAIT.SPORTY) || p.age < 12 || p.age > 45 || roll('riv', p.id) > 0.035) continue;
      const rivals = H[hh.friends[0] ?? hh.id]?.members.map((m) => P[m]).filter((q) => q.id !== p.id && q.age >= 12 && q.age <= 50) ?? [];
      const q = rivals.length ? rivals[hash(reg.seed, 'rival', p.id, wk) % rivals.length] : null;
      if (!q) continue;
      const court = PL[hh.haunts.court];
      const s = mk('rivalry', `riv-${p.id}-${wk}`, `${p.first} vs ${q.first} at ${court.name}`, wk);
      s.households.push(hh.id, q.hh);
      let a = 0, b = 0;
      [0, 2, 4].forEach((k, g) => {
        const d = w0 + k;
        addStop(s, p.id, d, { place: court.id, from: 18 * 60, to: 19 * 60 + 30, act: 'story', label: `one-on-one with ${q.first}` });
        addStop(s, q.id, d, { place: court.id, from: 18 * 60, to: 19 * 60 + 30, act: 'story', label: `one-on-one with ${p.first}` });
        if (roll('game', p.id, g) < 0.5) a++; else b++;
        s.beats.push({ day: d, minute: 19 * 60 + 30, text: g === 0 ? `${full(p)} called out ${full(q)} at ${court.name}. ${a > b ? p.first : q.first} takes game one.` : g === 1 ? `Rematch at ${court.name}: ${a === b ? 'all square, 1–1' : `${a > b ? p.first : q.first} leads 2–0`}.` : `Game three ${a === b ? 'never happened' : 'is done'}: ${a > b ? p.first : q.first} wins the week ${Math.max(a, b)}–${Math.min(a, b)}. ${a > b ? q.first : p.first} wants another go next week.` });
      });
      out.push(s);
    }
    for (const p of members) {
      // the car will not start: late on Tuesday, the shop on Wednesday, back on Thursday
      if (p.role === 'worker' && p.work >= 0 && roll('car', p.id) < 0.015) {
        const shop = nearestOf(reg, 'auto', home.x, home.z);
        if (shop >= 0) {
          const s = mk('carTrouble', `car-${p.id}-${wk}`, `${p.first}'s car won't start`, wk);
          s.households.push(hh.id);
          addStop(s, p.id, w0 + 2, { place: shop, from: 12 * 60, to: 12 * 60 + 45, act: 'story', label: 'dropping the car at the shop' });
          addStop(s, p.id, w0 + 3, { place: shop, from: 17 * 60 + 30, to: 18 * 60, act: 'story', label: 'picking the car up' });
          s.beats.push({ day: w0 + 1, minute: 8 * 60, text: `${full(p)}'s car would not start this morning. Late for work at ${PL[p.work].name}.` });
          s.beats.push({ day: w0 + 3, minute: 18 * 60, text: `${p.first} got the car back from ${PL[shop].name}. ${roll('bill', p.id) < 0.5 ? 'Just the battery.' : 'The bill hurt.'}` });
          out.push(s);
        }
      }
      // looking for work: an interview on Tuesday, the answer on Friday
      if (p.role === 'home' && p.age < 60 && roll('job', p.id) < 0.06) {
        const office = nearestOf(reg, roll('jk', p.id) < 0.5 ? 'office' : 'shop', home.x + (roll('jx', p.id) - 0.5) * 3000, home.z + (roll('jz', p.id) - 0.5) * 3000);
        if (office >= 0) {
          const ok = roll('hired', p.id) < 0.55;
          const s = mk('jobHunt', `job-${p.id}-${wk}`, `${p.first} has an interview`, wk);
          s.households.push(hh.id);
          addStop(s, p.id, w0 + 1, { place: office, from: 10 * 60, to: 11 * 60, act: 'story', label: 'job interview' });
          s.beats.push({ day: w0 + 1, minute: 11 * 60, text: `${full(p)} had an interview at ${PL[office].name}.` });
          s.beats.push({ day: w0 + 4, minute: 16 * 60, text: ok ? `${p.first} got the job at ${PL[office].name}! Starts next month.` : `No luck for ${p.first} at ${PL[office].name}. Back to the listings.` });
          out.push(s);
        }
      }
      // date night on Friday
      if (p.age >= 21 && p.age <= 45 && hh.kind === 'single' && hh.haunts.food >= 0 && roll('date', p.id) < 0.03) {
        const f = H[hh.friends[0] ?? -1];
        const q = f?.members.map((m) => P[m]).find((x) => x.age >= 21 && Math.abs(x.age - p.age) < 12 && reg.households[x.hh].kind === 'single');
        if (q) {
          const s = mk('dateNight', `date-${p.id}-${wk}`, `${p.first} and ${q.first}: dinner`, wk);
          s.households.push(hh.id, q.hh);
          for (const who of [p, q]) addStop(s, who.id, w0 + 4, { place: hh.haunts.food, from: 19 * 60, to: 21 * 60 + 30, act: 'story', label: `dinner with ${(who === p ? q : p).first}` });
          s.beats.push({ day: w0 + 4, minute: 21 * 60 + 30, text: `Spotted at ${PL[hh.haunts.food].name}: ${full(p)} and ${full(q)}, a table for two. ${roll('date2', p.id) < 0.5 ? 'They stayed till closing.' : 'Polite handshake at the door.'}` });
          out.push(s);
        }
      }
    }
    // a yard sale on Saturday morning, the neighbours drop by
    if (home.use === 'house' && roll('yard', hh.id) < 0.015) {
      const s = mk('yardSale', `yard-${hh.id}-${wk}`, `Yard sale at ${home.address}`, wk);
      s.households.push(hh.id, ...hh.friends);
      for (const m of hh.members) if (P[m].age >= 10) addStop(s, m, sat, { place: hh.home, from: 8 * 60, to: 13 * 60, act: 'story', label: 'yard sale' });
      for (const f of hh.friends) { const m = H[f].members[0]; if (m !== undefined) addStop(s, m, sat, { place: hh.home, from: 9 * 60 + 30, to: 10 * 60 + 15, act: 'story', label: 'browsing a yard sale' }); }
      s.beats.push({ day: sat, minute: 8 * 60, text: `${hh.name}: yard sale at ${home.address}, everything must go.` });
      out.push(s);
    }
    // a parent takes the kids fishing at dawn on Saturday
    if (hh.haunts.fishing >= 0 && (hh.kind === 'family' || hh.kind === 'singleParent')) {
      const parent = members.find((p) => p.age >= 21 && (p.traits & TRAIT.OUTDOORS));
      if (parent && roll('fishtrip', hh.id) < 0.06) {
        const spot = PL[hh.haunts.fishing];
        const s = mk('fishingTrip', `fish-${hh.id}-${wk}`, `${parent.first} takes the kids fishing`, wk);
        s.households.push(hh.id);
        for (const p of members) if (p === parent || (p.age >= 5 && p.age < 18)) addStop(s, p.id, sat, { place: spot.id, from: 6 * 60, to: 10 * 60, act: 'story', label: 'family fishing trip' });
        s.beats.push({ day: sat, minute: 10 * 60, text: `${full(parent)} and the kids were out at ${spot.name} at dawn. ${roll('fishres', hh.id) < 0.6 ? 'They came back with a bucket of perch.' : 'Nothing biting, but nobody minded.'}` });
        out.push(s);
      }
    }
  }
  // first Sunday of the month: a potluck after the service at each church
  if (new Date(DAY0 + sun * 86400000).getUTCDate() <= 7) {
    const byChurch = new Map<number, number[]>();
    for (const p of P) if (p.traits & TRAIT.CHURCH) { const c = H[p.hh].haunts.church; if (c >= 0) { const a = byChurch.get(c) ?? []; a.push(p.id); byChurch.set(c, a); } }
    for (const [c, ids] of byChurch) {
      const s = mk('potluck', `pot-${c}-${wk}`, `Potluck at ${PL[c].name}`, wk);
      for (const id of ids) addStop(s, id, sun, { place: c, from: 11 * 60 + 30, to: 14 * 60, act: 'story', label: 'church potluck' });
      s.households.push(...new Set(ids.map((i) => P[i].hh)));
      s.beats.push({ day: sun, minute: 14 * 60, text: `${PL[c].name} potluck: ${ids.length} came, ${['the mac and cheese ran out first', 'three kinds of pierogi', 'somebody brought a whole brisket', 'the kids ran the dessert table'][hash(reg.seed, c, wk) % 4]}.` });
      out.push(s);
    }
  }
  return out;
}

const nearestCache = new WeakMap<Register, Map<string, { x: number; z: number; id: number }[]>>();
function nearestOf(reg: Register, use: string, x: number, z: number): number {
  let m = nearestCache.get(reg); if (!m) { m = new Map(); nearestCache.set(reg, m); }
  let list = m.get(use); if (!list) { list = reg.places.filter((p) => p.use === use).map((p) => ({ x: p.x, z: p.z, id: p.id })); m.set(use, list); }
  let best = -1, bd = Infinity;
  for (const p of list) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p.id; } }
  return best;
}

export const describeDay = (day: number): string => DOW_NAME[dow(day)];
