// The population sim's query side: where is everyone right now. Stateless over time: a person's day is planDay(register, person, day) plus any story
// stops, so "where is X at 14:20 on day 340" is a pure function the server and every client answer the same way. Coarse state (who is at which place)
// is cheap and can be served; the game asks only about the places near the player and draws the people there.

import { isHome, type Use } from './buildings';
import { buildRegister, traitList, type Person, type Place, type Register, type RegisterInput } from './register';
import { planDay, dow, DOW_NAME, type Act, type Seg, type Stop } from './schedule';
import { storiesForWeek, weekOf, type Beat, type Story } from './stories';

export interface Whereabouts { person: Person; seg: Seg; /** 0..1 through a travel leg */ k: number; x: number; z: number; outdoors: boolean }

const JOB_TITLE: Partial<Record<string, string[]>> = {
  office: ['analyst', 'accountant', 'designer', 'engineer', 'manager', 'paralegal', 'developer', 'clerk'], hotel: ['front desk', 'housekeeper', 'concierge', 'chef'],
  shop: ['sales associate', 'store manager', 'stock clerk'], service: ['teller', 'stylist', 'clerk'], food: ['cook', 'server', 'barista', 'baker'], grocery: ['cashier', 'butcher', 'stock clerk'],
  auto: ['mechanic', 'service writer'], gas: ['attendant'], industrial: ['machinist', 'welder', 'forklift driver', 'foreman', 'shipping clerk'], farm: ['farmhand'],
  school: ['teacher', 'custodian', 'principal', 'counsellor'], daycare: ['childcare worker'], church: ['pastor', 'office manager'], library: ['librarian'], community: ['coordinator'],
  clinic: ['nurse', 'doctor', 'pharmacist', 'technician', 'receptionist'], emergency: ['firefighter', 'police officer', 'dispatcher'], gym: ['trainer'], arena: ['usher', 'stagehand', 'concessions'],
  marina: ['dock hand', 'boat mechanic'], senior: ['caregiver', 'nurse'], dorm: ['residence advisor'],
};
export const ACT_TEXT: Record<Act, string> = {
  sleep: 'asleep', home: 'at home', work: 'at work', school: 'at school', daycare: 'at daycare', lunch: 'on lunch', grocery: 'getting groceries', shop: 'shopping', eat: 'eating out',
  sport: 'playing ball', park: 'at the park', fishing: 'fishing', church: 'at church', gym: 'at the gym', visit: 'visiting friends', study: 'at the library', travel: 'on the way', story: '',
};

export class LifeSim {
  readonly reg: Register;
  /** place id -> people who might be there (home, work, school, lunch, haunts, friends' homes) */
  private maybe = new Map<number, number[]>();
  private plans = new Map<string, Seg[]>();
  private weeks = new Map<number, { stories: Story[]; byPerson: Map<number, Story[]>; byPlace: Map<number, Set<number>> }>();

  constructor(input: RegisterInput | Register) {
    this.reg = 'people' in input ? input : buildRegister(input);
    const add = (pl: number, pid: number): void => { if (pl < 0) return; const a = this.maybe.get(pl); if (a) { if (a[a.length - 1] !== pid) a.push(pid); } else this.maybe.set(pl, [pid]); };
    for (const p of this.reg.people) {
      const hh = this.reg.households[p.hh], H = hh.haunts;
      add(hh.home, p.id); add(p.work, p.id); add(p.school, p.id); add(p.lunch, p.id);
      for (const v of Object.values(H)) add(v, p.id);
      for (const f of hh.friends) add(this.reg.households[f].home, p.id);
    }
  }

  get people(): Person[] { return this.reg.people; }
  get places(): Place[] { return this.reg.places; }

  private week(day: number) {
    const w = weekOf(day);
    let e = this.weeks.get(w);
    if (!e) {
      const stories = storiesForWeek(this.reg, day), byPerson = new Map<number, Story[]>(), byPlace = new Map<number, Set<number>>();
      for (const s of stories) for (const [pid, days] of s.stops) {
        const a = byPerson.get(pid) ?? []; a.push(s); byPerson.set(pid, a);
        for (const sts of days.values()) for (const st of sts) { const b = byPlace.get(st.place) ?? new Set(); b.add(pid); byPlace.set(st.place, b); }
      }
      e = { stories, byPerson, byPlace };
      this.weeks.set(w, e);
      if (this.weeks.size > 3) this.weeks.delete(this.weeks.keys().next().value as number);
    }
    return e;
  }

  storiesOn(day: number): Story[] { return this.week(day).stories; }
  /** the story beats that have happened by (day, minute) this week, newest first */
  beats(day: number, minute: number, limit = 20): (Beat & { story: Story })[] {
    const out: (Beat & { story: Story })[] = [];
    for (const s of this.week(day).stories) for (const b of s.beats) if (b.day < day || (b.day === day && b.minute <= minute)) out.push({ ...b, story: s });
    return out.sort((a, b) => b.day - a.day || b.minute - a.minute).slice(0, limit);
  }

  plan(pid: number, day: number): Seg[] {
    const key = pid + ':' + day;
    let p = this.plans.get(key);
    if (!p) {
      const extra: Stop[] = [];
      for (const s of this.week(day).byPerson.get(pid) ?? []) extra.push(...(s.stops.get(pid)?.get(day) ?? []));
      p = planDay(this.reg, this.reg.people[pid], day, extra);
      this.plans.set(key, p);
      if (this.plans.size > 20000) { let n = 0; for (const k of this.plans.keys()) { this.plans.delete(k); if (++n > 5000) break; } }
    }
    return p;
  }

  where(pid: number, day: number, minute: number): Whereabouts {
    const segs = this.plan(pid, day), m = Math.max(0, Math.min(1439.99, minute));
    const seg = segs.find((s) => m >= s.from && m < s.to) ?? segs[segs.length - 1];
    const P = this.reg.places, to = P[seg.place];
    let x = to.door[0], z = to.door[1], k = 1;
    if (seg.act === 'travel' && seg.fromPlace !== undefined) {
      const fr = P[seg.fromPlace]; k = (m - seg.from) / Math.max(1, seg.to - seg.from);
      x = fr.door[0] + (to.door[0] - fr.door[0]) * k; z = fr.door[1] + (to.door[1] - fr.door[1]) * k;
    }
    const outdoors = seg.act === 'travel' || to.outdoor || (seg.act === 'story' && /yard sale/.test(seg.label ?? ''));
    return { person: this.reg.people[pid], seg, k, x, z, outdoors };
  }

  /** who is at a place right now */
  at(placeId: number, day: number, minute: number): Whereabouts[] {
    const cands = new Set(this.maybe.get(placeId) ?? []);
    for (const pid of this.week(day).byPlace.get(placeId) ?? []) cands.add(pid);
    const out: Whereabouts[] = [];
    for (const pid of cands) { const w = this.where(pid, day, minute); if (w.seg.place === placeId && w.seg.act !== 'travel') out.push(w); }
    return out;
  }

  /** places within `r` of a point (a linear scan of a grid would be faster; the game asks a few times a second at most) */
  placesNear(x: number, z: number, r: number): Place[] {
    if (!this.grid) { this.grid = new Map(); for (const p of this.reg.places) { const k = Math.floor(p.x / 200) * 8192 + Math.floor(p.z / 200); const a = this.grid.get(k) ?? []; a.push(p.id); this.grid.set(k, a); } }
    const out: Place[] = [], R = Math.ceil(r / 200), cx = Math.floor(x / 200), cz = Math.floor(z / 200);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const id of this.grid.get((cx + a) * 8192 + cz + b) ?? []) { const p = this.reg.places[id]; if (Math.hypot(p.x - x, p.z - z) <= r) out.push(p); }
    return out;
  }
  private grid: Map<number, number[]> | null = null;

  /** everyone out of doors near a point: on the street between places, at the courts, the parks, the water, a yard sale; plus those at a door this minute */
  outdoorsNear(x: number, z: number, r: number, day: number, minute: number, limit = 40): Whereabouts[] {
    const seen = new Set<number>(), out: Whereabouts[] = [];
    for (const pl of this.placesNear(x, z, r + 400)) {
      const cands = new Set(this.maybe.get(pl.id) ?? []);
      for (const pid of this.week(day).byPlace.get(pl.id) ?? []) cands.add(pid);
      for (const pid of cands) {
        if (seen.has(pid)) continue; seen.add(pid);
        const w = this.where(pid, day, minute);
        const atDoor = w.seg.act !== 'travel' && (minute - w.seg.from < 1.5 || w.seg.to - minute < 1.5);
        if (!(w.outdoors || atDoor)) continue;
        if (Math.hypot(w.x - x, w.z - z) > r) continue;
        out.push(w);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  jobTitle(p: Person): string {
    if (p.role === 'retired') return 'retired';
    if (p.role === 'child') return p.age < 1 ? 'baby' : 'little one';
    if (p.role === 'student') return p.age >= 18 ? `student at ${this.reg.places[p.school]?.name ?? 'college'}` : `${p.age >= 14 ? 'high-school' : 'school'} student`;
    if (p.role === 'home' || p.work < 0) return 'between jobs';
    const w = this.reg.places[p.work], t = JOB_TITLE[w.use] ?? ['staff'];
    return `${t[p.id % t.length]} at ${w.name}`;
  }

  /** the card for a building: who lives or works there, and what they are up to right now */
  describe(placeId: number, day: number, minute: number): { title: string; sub: string; lines: string[]; now: string[]; news: string[] } {
    const pl = this.reg.places[placeId];
    const lines: string[] = [], now: string[] = [];
    if (isHome(pl.use as Use)) {
      const hhs = this.reg.households.filter((h) => h.home === placeId);
      for (const hh of hhs.slice(0, 6)) {
        lines.push(`<b>${hh.name}</b>${pl.units > 1 ? ` · unit ${hh.unit + 1}` : ''}`);
        for (const m of hh.members) { const p = this.reg.people[m]; lines.push(`${p.first} ${p.last}, ${p.age} · ${this.jobTitle(p)} · ${traitList(p.traits).join(', ')}`); }
      }
      if (hhs.length > 6) lines.push(`…and ${hhs.length - 6} more households`);
      if (!hhs.length) lines.push(pl.units ? 'Empty: for sale or for rent.' : '');
      for (const hh of hhs.slice(0, 6)) for (const m of hh.members) { const w = this.where(m, day, minute), p = w.person; now.push(`${p.first}: ${this.doing(w)}`); }
    } else {
      lines.push(`${pl.label} · ${pl.staff} staff`);
      const here = this.at(placeId, day, minute);
      now.push(here.length ? `${here.length} here now` : 'Nobody here right now');
      for (const w of here.slice(0, 8)) now.push(`${w.person.first} ${w.person.last}: ${this.doing(w)}`);
    }
    const ids = new Set(this.reg.households.filter((h) => h.home === placeId).flatMap((h) => h.members));
    const news = this.beats(day, minute, 50).filter((b) => b.story.people.some((p) => ids.has(p)) || b.text.includes(pl.name) || b.text.includes(pl.address)).slice(0, 4).map((b) => `${DOW_NAME[dow(b.day)]}: ${b.text}`);
    return { title: pl.name, sub: isHome(pl.use as Use) ? `${pl.label} · ${pl.units} ${pl.units === 1 ? 'home' : 'homes'}` : pl.address, lines, now, news };
  }

  doing(w: Whereabouts): string {
    const P = this.reg.places, s = w.seg;
    if (s.act === 'travel') return `on the way to ${P[s.place].use === 'house' || P[s.place].use === 'apartments' ? (s.place === this.reg.households[w.person.hh].home ? 'home' : P[s.place].name) : P[s.place].name}`;
    if (s.act === 'story' || s.label) return `${s.label ?? ''}${P[s.place] ? ` at ${P[s.place].name}` : ''}`;
    if (s.act === 'sleep' || s.act === 'home') return ACT_TEXT[s.act];
    return `${ACT_TEXT[s.act]} · ${P[s.place].name}`;
  }

  /** a headcount by what people are doing, for a census line */
  census(day: number, minute: number, sample = 4000): Record<string, number> {
    const out: Record<string, number> = {}, n = this.reg.people.length, step = Math.max(1, Math.floor(n / sample));
    for (let i = 0; i < n; i += step) { const a = this.where(i, day, minute).seg.act; out[a] = (out[a] ?? 0) + step; }
    return out;
  }
}
