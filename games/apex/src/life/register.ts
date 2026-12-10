// The city register: every building a place with an address, every home's households, every resident with an age, a role, a job or a school, traits,
// a birthday, friends and the places they go. Built in one deterministic pass from the city's own data (city.json buildings, city_streets.json names,
// extra places like parks, courts and fishing water), so the server and every client build the same city. No three.js.

import { classify, isHome, jobsFor, shiftsFor, unitsFor, type Use } from './buildings';
import { FIRST, LAST, LANES } from './names';
import { hash, Rng } from './rng';
import { lifePlaceName } from '../sim/halcyon';

export interface BuildingIn { slug: string; x: number; z: number; w: number; d: number; h: number; rotY: number; bx?: number; bz?: number }
export interface StreetIn { n: string; p: number[][] }
export type ExtraKind = 'park' | 'court' | 'fishing' | 'field';
export interface ExtraIn { kind: ExtraKind; x: number; z: number; name: string }
export interface RegisterInput { buildings: BuildingIn[]; streets: StreetIn[]; extras?: ExtraIn[]; seed?: string }

export type PlaceUse = Use | ExtraKind;
export interface Place {
  id: number; key: string; use: PlaceUse; label: string; name: string; address: string;
  x: number; z: number;
  /** the door: where people go in and out (the footprint edge facing the street) */
  door: [number, number];
  units: number; jobs: number; staff: number; shifts: [number, number][];
  outdoor: boolean;
  /** the building's footprint and rotation (buildings only): what the interiors are generated from */
  slug?: string; w?: number; d?: number; h?: number; rot?: number;
}

export type Role = 'child' | 'student' | 'worker' | 'home' | 'retired';
export const TRAIT = { SPORTY: 1, CHURCH: 2, FOODIE: 4, HOMEBODY: 8, NIGHT: 16, SHOPPER: 32, OUTDOORS: 64, SOCIAL: 128, READER: 256 } as const;
export const TRAIT_NAMES: [number, string][] = [[1, 'sporty'], [2, 'churchgoer'], [4, 'foodie'], [8, 'homebody'], [16, 'night owl'], [32, 'shopper'], [64, 'outdoorsy'], [128, 'social'], [256, 'bookworm']];

export interface Person {
  id: number; hh: number; first: string; last: string; age: number; role: Role;
  /** workplace or school place id, -1 none */
  work: number; shift: number; school: number;
  /** food place near work for lunch */
  lunch: number;
  traits: number;
  /** day of the year, 0..364 */
  birthday: number;
}
export interface Haunts { grocery: number; food: number; park: number; court: number; church: number; gym: number; fishing: number; library: number; shop: number; gas: number }
export interface Household { id: number; home: number; unit: number; kind: HouseholdKind; members: number[]; friends: number[]; haunts: Haunts; name: string }
export type HouseholdKind = 'single' | 'couple' | 'family' | 'singleParent' | 'seniors' | 'roommates' | 'students';

export interface Register { places: Place[]; households: Household[]; people: Person[]; seed: string }

const OUTDOOR: PlaceUse[] = ['park', 'court', 'fishing', 'field'];
const KIND_W: Record<'house' | 'apartments', [HouseholdKind, number][]> = {
  house: [['single', 0.15], ['couple', 0.25], ['family', 0.38], ['singleParent', 0.1], ['seniors', 0.12]],
  apartments: [['single', 0.38], ['couple', 0.27], ['family', 0.15], ['singleParent', 0.08], ['seniors', 0.07], ['roommates', 0.05]],
};

/** a uniform grid of point ids for nearest-of-kind lookups */
class Grid {
  private m = new Map<number, number[]>();
  constructor(private cell: number) {}
  private k(cx: number, cz: number): number { return (cx + 4096) * 8192 + (cz + 4096); }
  add(id: number, x: number, z: number): void { const k = this.k(Math.floor(x / this.cell), Math.floor(z / this.cell)); const a = this.m.get(k); if (a) a.push(id); else this.m.set(k, [id]); }
  /** the nearest id passing `ok`, searching rings out to `maxRings` */
  nearest(x: number, z: number, pos: (id: number) => [number, number], maxRings = 12, ok?: (id: number) => boolean): number {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= maxRings; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        for (const id of this.m.get(this.k(cx + a, cz + b)) ?? []) {
          if (ok && !ok(id)) continue;
          const [px, pz] = pos(id), d = (px - x) ** 2 + (pz - z) ** 2;
          if (d < bd) { bd = d; best = id; }
        }
      }
      if (best >= 0 && Math.sqrt(bd) < r * this.cell) break;                         // nothing in a further ring can be nearer
    }
    return best;
  }
  within(x: number, z: number, rad: number): number[] {
    const out: number[] = [], r = Math.ceil(rad / this.cell), cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const id of this.m.get(this.k(cx + a, cz + b)) ?? []) out.push(id);
    return out;
  }
}

/** street segments for addresses: the nearest named street, the distance along it and the side */
function streetIndex(streets: StreetIn[]) {
  const segs: { s: number; ax: number; az: number; bx: number; bz: number; at: number }[] = [];
  const g = new Grid(100);
  streets.forEach((st, si) => {
    if (!st.n || st.p.length < 2) return;
    let run = 0;
    for (let i = 1; i < st.p.length; i++) {
      const [ax, az] = st.p[i - 1], [bx, bz] = st.p[i], L = Math.hypot(bx - ax, bz - az);
      const id = segs.length; segs.push({ s: si, ax, az, bx, bz, at: run }); run += L;
      for (let k = 0; k <= Math.ceil(L / 80); k++) { const t = Math.min(1, k * 80 / Math.max(L, 1)); g.add(id, ax + (bx - ax) * t, az + (bz - az) * t); }
    }
  });
  return (x: number, z: number): { name: string; number: number; px: number; pz: number } | null => {
    let best: { name: string; number: number; px: number; pz: number } | null = null, bd = 90 * 90;
    for (const id of new Set(g.within(x, z, 100))) {
      const s = segs[id], dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2)), px = s.ax + dx * t, pz = s.az + dz * t, d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < bd) {
        bd = d;
        const side = dx * (z - s.az) - dz * (x - s.ax) > 0 ? 1 : 0;
        const along = s.at + Math.sqrt(L2) * t;
        best = { name: streets[s.s].n, number: 100 + Math.floor(along / 9) * 2 + side, px, pz };
      }
    }
    return best;
  };
}

/** what the business is, read off its model, for names like "Grand River Hardware" */
const SLUG_NOUN: [RegExp, string][] = [
  [/pet-store/, 'Pets'], [/spirits/, 'Spirits'], [/hardware/, 'Hardware'], [/strip-mall/, 'Plaza'], [/department-store/, 'Department Store'], [/retail-block/, 'Shops'],
  [/laundromat/, 'Laundromat'], [/barber/, 'Barbers'], [/salon/, 'Nails & Beauty'], [/bank|savings/, 'Savings Bank'], [/post-office/, 'Post Office'],
  [/auto-repair/, 'Auto Repair'], [/tire/, 'Tire & Brake'], [/car-wash/, 'Car Wash'], [/gas-station/, 'Gas'], [/fuel-dock/, 'Fuel Dock'],
  [/pharmacy/, 'Pharmacy'], [/vet/, 'Animal Clinic'], [/medical/, 'Medical Center'], [/fire-station/, 'Fire Station'], [/precinct|substation/, 'Police Station'],
  [/foundry/, 'Foundry'], [/machine-shop/, 'Machine Works'], [/warehouse|distribution/, 'Distribution'], [/storage/, 'Storage'], [/depot/, 'Depot'], [/chemical/, 'Chemical'],
  [/garden-center/, 'Garden Center'], [/farm-stand/, 'Farm Stand'], [/cider-mill/, 'Cider Mill'], [/general-store/, 'General Store'],
  [/hotel/, 'Hotel'], [/boat-works/, 'Boat Works'], [/marina/, 'Marina'], [/community-center/, 'Community Center'], [/library/, 'Library'],
];
const placeName = (use: PlaceUse, label: string, street: string, rng: Rng, slug = ''): string => {
  const st = street.replace(/ (St|Ave|Rd|Blvd|Dr|Ln|Way|Ct|Pl)$/, '');
  const noun = SLUG_NOUN.find(([re]) => re.test(slug))?.[1];
  if (noun && use !== 'food' && use !== 'grocery') return `${st} ${noun}`;
  switch (use) {
    case 'airport': return lifePlaceName(slug) ?? `${st} ${label}`;
    case 'food': return `${rng.pick(['The ', '', ''])}${st} ${rng.pick(['Diner', 'Café', 'Grill', 'Kitchen', 'Coney', 'Bakery', 'Pizza'])}`;
    case 'grocery': return `${st} ${rng.pick(['Market', 'Grocery', 'Fresh Foods'])}`;
    case 'church': return `${rng.pick(['St. Anne', 'Grace', 'Second Baptist', 'Holy Trinity', 'Mount Zion', 'St. Hyacinth', 'New Hope'])} ${rng.pick(['Church', 'Chapel'])}`;
    case 'school': return label === 'College' ? 'Ironport University' : `${st} ${rng.pick(['Elementary', 'Academy'])}`;
    case 'gym': return `${st} Fitness`;
    default: return `${st} ${label}`;
  }
};

export function buildRegister(inp: RegisterInput): Register {
  const seed = inp.seed ?? 'apex-1';
  const rng = new Rng(seed);
  const addr = streetIndex(inp.streets);
  const places: Place[] = [];
  const byUse = new Map<PlaceUse, Grid>();
  const gridFor = (u: PlaceUse): Grid => { let g = byUse.get(u); if (!g) { g = new Grid(300); byUse.set(u, g); } return g; };
  // ---- places: the buildings, then the extras ----
  for (const b of inp.buildings) {
    const cx = b.bx ?? b.x, cz = b.bz ?? b.z, { use, label } = classify(b.slug);
    if (use === 'parking' || use === 'ruin') continue;
    const a = addr(cx, cz);
    const key = `${b.slug}@${Math.round(cx)},${Math.round(cz)}`;
    const lane = LANES[hash(key) % LANES.length];
    const address = a ? `${a.number} ${a.name}` : `${100 + (hash(key, 'n') % 8900)} ${lane} Rd`;
    // the door: from the middle toward the street, stopped at the footprint edge
    let door: [number, number] = [cx, cz];
    if (a) { const dx = a.px - cx, dz = a.pz - cz, L = Math.hypot(dx, dz) || 1, r = Math.min(L, Math.min(b.w, b.d) / 2 + 0.6); door = [cx + dx / L * r, cz + dz / L * r]; }
    const units = isHome(use) ? unitsFor(b.slug, use, b.w, b.d, b.h) : 0;
    const jobs = jobsFor(use, b.w, b.d, b.h);
    const p: Place = { id: places.length, key, use, label, name: '', address, x: cx, z: cz, door, units, jobs, staff: 0, shifts: shiftsFor(use), outdoor: false, slug: b.slug, w: b.w, d: b.d, h: b.h, rot: b.rotY };
    p.name = isHome(use) ? address : placeName(use, label, a?.name ?? `${lane} Rd`, new Rng(key), b.slug);
    places.push(p); gridFor(use).add(p.id, cx, cz);
  }
  for (const e of inp.extras ?? []) {
    const p: Place = { id: places.length, key: `${e.kind}@${Math.round(e.x)},${Math.round(e.z)}`, use: e.kind, label: e.kind, name: e.name, address: e.name, x: e.x, z: e.z, door: [e.x, e.z], units: 0, jobs: 0, staff: 0, shifts: [], outdoor: OUTDOOR.includes(e.kind) };
    places.push(p); gridFor(e.kind).add(p.id, e.x, e.z);
  }
  const pos = (id: number): [number, number] => [places[id].x, places[id].z];
  // rare kinds (churches, libraries, parks) are scanned outright; common ones go through the grid
  const lists = new Map<PlaceUse, number[]>();
  for (const p of places) { const a = lists.get(p.use) ?? []; a.push(p.id); lists.set(p.use, a); }
  const near = (u: PlaceUse, x: number, z: number, rings = 12): number => {
    const l = lists.get(u); if (!l) return -1;
    if (l.length > 96) return byUse.get(u)?.nearest(x, z, pos, rings) ?? -1;
    let best = -1, bd = Infinity;
    for (const id of l) { const d = (places[id].x - x) ** 2 + (places[id].z - z) ** 2; if (d < bd) { bd = d; best = id; } }
    return best;
  };
  /** one of the k nearest (by a roll per home): spreads a neighbourhood over its courts, parks and fishing spots */
  const nearK = (u: PlaceUse, x: number, z: number, k: number, roll: number): number => {
    const l = lists.get(u); if (!l) return -1;
    const best = l.map((id) => ({ id, d: (places[id].x - x) ** 2 + (places[id].z - z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, k);
    return best.length ? best[Math.floor(roll * best.length) % best.length].id : -1;
  };
  const hauntCache = new Map<number, Haunts>();
  // balanced picks: each household takes the least busy (for its size) of its nearest few, so a tower block spreads over the neighbourhood's stores
  const load = new Map<number, number>(), kList = new Map<string, number[]>();
  const cap = (id: number): number => (places[id].outdoor ? 6 : Math.max(2, places[id].jobs));
  const nearBal = (u: PlaceUse, pl: Place, k: number, size: number): number => {
    const key = u + '|' + pl.id;
    let cands = kList.get(key);
    if (!cands) { const l = lists.get(u) ?? []; cands = l.map((id) => ({ id, d: (places[id].x - pl.x) ** 2 + (places[id].z - pl.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, k).map((c) => c.id); kList.set(key, cands); }
    let best = -1, bs = Infinity;
    for (const id of cands) { const dist = Math.hypot(places[id].x - pl.x, places[id].z - pl.z), sc = ((load.get(id) ?? 0) + size) / cap(id) * (1 + dist / 1500); if (sc < bs) { bs = sc; best = id; } }
    if (best >= 0) load.set(best, (load.get(best) ?? 0) + size);
    return best;
  };
  // ---- households and people ----
  const households: Household[] = [], people: Person[] = [];
  const homeGrid = new Grid(250);
  const mkPerson = (hh: number, last: string, age: number, r: Rng): Person => {
    const role: Role = age < 5 ? 'child' : age < 18 ? 'student' : age < 23 ? (r.chance(0.45) ? 'student' : 'worker') : age < 67 ? (r.chance(0.86) ? 'worker' : 'home') : 'retired';
    let traits = 0;
    const pool: [number, number][] = [[TRAIT.SPORTY, age < 30 ? 3 : 1], [TRAIT.CHURCH, age > 50 ? 2.2 : 1], [TRAIT.FOODIE, 1], [TRAIT.HOMEBODY, 1], [TRAIT.NIGHT, age > 17 && age < 40 ? 1.5 : 0.3], [TRAIT.SHOPPER, 1], [TRAIT.OUTDOORS, 1.2], [TRAIT.SOCIAL, 1.3], [TRAIT.READER, 0.8]];
    for (let k = 0; k < 2; k++) traits |= r.weighted(pool);
    if (age < 5) traits = 0;                                                           // too young to be a churchgoer or a night owl
    const p: Person = { id: people.length, hh, first: r.pick(FIRST), last, age, role, work: -1, shift: 0, school: -1, lunch: -1, traits, birthday: r.int(365) };
    people.push(p); return p;
  };
  for (const pl of places) {
    if (!isHome(pl.use as Use)) continue;
    for (let u = 0; u < pl.units; u++) {
      const r = new Rng(`${seed}|${pl.key}|${u}`);
      if (!r.chance(pl.use === 'house' ? 0.94 : 0.9)) continue;                          // empty unit
      const kind: HouseholdKind = pl.use === 'dorm' ? 'students' : pl.use === 'senior' ? 'seniors' : r.weighted(KIND_W[pl.use === 'house' ? 'house' : 'apartments']);
      const hh: Household = { id: households.length, home: pl.id, unit: u, kind, members: [], friends: [], haunts: { grocery: -1, food: -1, park: -1, court: -1, church: -1, gym: -1, fishing: -1, library: -1, shop: -1, gas: -1 }, name: '' };
      households.push(hh); homeGrid.add(hh.id, pl.x, pl.z);
      const last = r.pick(LAST), add = (age: number, ln = last): void => { hh.members.push(mkPerson(hh.id, ln, age, r).id); };
      const adult = (): number => 24 + r.int(40);
      switch (kind) {
        case 'single': add(19 + r.int(60)); break;
        case 'couple': { const a = adult(); add(a); add(Math.max(19, a + r.int(9) - 4), r.chance(0.3) ? r.pick(LAST) : last); break; }
        case 'family': { const a = 27 + r.int(22); add(a); add(Math.max(21, a + r.int(7) - 3), r.chance(0.2) ? r.pick(LAST) : last); for (let k = 1 + r.int(3); k > 0; k--) add(Math.max(0, Math.min(a - 18, r.int(18)))); break; }
        case 'singleParent': { const a = 24 + r.int(24); add(a); for (let k = 1 + r.int(2); k > 0; k--) add(Math.max(0, Math.min(a - 17, r.int(18)))); break; }
        case 'seniors': { const a = 67 + r.int(22); add(a); if (r.chance(0.55)) add(Math.max(62, a + r.int(7) - 3)); break; }
        case 'roommates': for (let k = 2 + r.int(2); k > 0; k--) add(22 + r.int(12), r.pick(LAST)); break;
        case 'students': for (let k = 1 + r.int(3); k > 0; k--) { const p = mkPerson(hh.id, r.pick(LAST), 18 + r.int(5), r); p.role = 'student'; hh.members.push(p.id); } break;
      }
      const lasts = [...new Set(hh.members.map((m) => people[m].last))];
      hh.name = kind === 'students' || kind === 'roommates' ? `${pl.address} roommates` : lasts.length === 1 ? `The ${lasts[0]} household` : `The ${lasts.join('–')} household`;
      hh.haunts = hauntCache.get(pl.id) ?? {
        grocery: -1, food: -1, park: nearK('park', pl.x, pl.z, 3, (hash(pl.key, 'park') % 1000) / 1000), court: nearK('court', pl.x, pl.z, 3, (hash(pl.key, 'court') % 1000) / 1000), church: near('church', pl.x, pl.z, 30),
        gym: near('gym', pl.x, pl.z, 20), fishing: nearK('fishing', pl.x, pl.z, 7, (hash(pl.key, 'fish') % 1000) / 1000), library: near('library', pl.x, pl.z, 30), shop: -1, gas: -1,
      };
      hauntCache.set(pl.id, hh.haunts);
      // the everyday stores per household, balanced (the building's shared haunts above stay for parks, churches and the like)
      const n = hh.members.length;
      hh.haunts = { ...hh.haunts, grocery: nearBal('grocery', pl, 8, n), food: nearBal('food', pl, 8, n), shop: nearBal('shop', pl, 8, n), gas: nearBal('gas', pl, 4, n) };
    }
  }
  // friends: one or two other households nearby
  for (const hh of households) {
    const pl = places[hh.home], r = new Rng(`${seed}|friends|${hh.id}`);
    const cands = homeGrid.within(pl.x, pl.z, 250);                                    // the 3x3 cells round home (no copy: picks skip yourself)
    for (let k = 1 + r.int(2), tries = 0; k > 0 && cands.length > 1 && tries < 8; tries++) { const o = cands[r.int(cands.length)]; if (o !== hh.id && !hh.friends.includes(o)) { hh.friends.push(o); k--; } }
  }
  // ---- jobs: every workplace staffed in proportion to its size; each worker takes the nearest of a few open positions ----
  const workers = people.filter((p) => p.role === 'worker');
  const workplaces = places.filter((p) => p.jobs > 0);
  const totalJobs = workplaces.reduce((a, p) => a + p.jobs, 0) || 1;
  // a minimum crew first, hired from the nearest homes: two a shift where the doors are always open, one elsewhere
  const ALWAYS = ['gas', 'food', 'grocery', 'clinic', 'emergency', 'hotel', 'senior'];
  const hired = new Map<number, number>();
  const takeJob = (p: Person, w: Place): void => { p.work = w.id; p.shift = (w.staff) % Math.max(1, w.shifts.length); w.staff++; p.lunch = near('food', w.x, w.z, 4); hired.set(w.id, (hired.get(w.id) ?? 0) + 1); };
  for (const w of workplaces) {
    const min = Math.min(Math.round(w.jobs * workers.length / totalJobs * 1.04) || 1, ALWAYS.includes(w.use) ? w.shifts.length * 2 : 1);
    let got = 0;
    for (const radius of [400, 1200, 3000, 8000]) {
      if (got >= min) break;
      for (const hid of homeGrid.within(w.x, w.z, radius)) {
        for (const m of households[hid].members) { const p = people[m]; if (got < min && p.role === 'worker' && p.work < 0) { takeJob(p, w); got++; } }
        if (got >= min) break;
      }
    }
  }
  const slots: number[] = [];
  for (const w of workplaces) { const n = Math.max(0, Math.round(w.jobs * workers.length / totalJobs * 1.04) - (hired.get(w.id) ?? 0)); for (let i = 0; i < n; i++) slots.push(w.id); }
  for (let i = slots.length - 1; i > 0; i--) { const j = rng.int(i + 1); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  for (const p of workers) {
    if (p.work >= 0) continue;                                                         // already on a crew
    if (!slots.length) { p.role = 'home'; continue; }
    const home = places[households[p.hh].home];
    let bi = -1, bd = Infinity;
    for (let k = 0; k < 6; k++) { const i = rng.int(slots.length), w = places[slots[i]], d = Math.hypot(w.x - home.x, w.z - home.z); if (d < bd) { bd = d; bi = i; } }
    const wid = slots[bi]; slots[bi] = slots[slots.length - 1]; slots.pop();
    const w = places[wid];
    p.work = wid; p.shift = hash(seed, 'shift', p.id) % Math.max(1, w.shifts.length); w.staff++;
    p.lunch = near('food', w.x, w.z, 4);
  }
  // schools and daycare
  const college = places.filter((p) => p.use === 'school' && p.label === 'College').map((p) => p.id);
  for (const p of people) {
    const home = places[households[p.hh].home];
    if (p.role === 'student') p.school = p.age >= 18 && college.length ? college[hash(seed, 'college', p.id) % college.length] : near('school', home.x, home.z, 40);
    else if (p.role === 'child' && p.age >= 1) p.school = near('daycare', home.x, home.z, 8);
  }
  return { places, households, people, seed };
}

export const traitList = (t: number): string[] => TRAIT_NAMES.filter(([b]) => t & b).map(([, n]) => n);
