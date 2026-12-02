// Run the population sim headless (as the server will): build the city from the region data files and print a census, a day in one resident's life
// and this week's stories.   npx tsx games/apex/tools/life_census.ts [YYYY-MM-DD] [HH:MM]

import fs from 'node:fs';
import { lifeFromFiles, LIFE_FILES, dayIndex, DOW_NAME, dow, type LifeFiles } from '../src/life';
import { traitList } from '../src/life/register';

const dir = new URL('../../../public/games/apex/region/', import.meta.url);
const read = (n: string): unknown => { try { return JSON.parse(fs.readFileSync(new URL(n, dir), 'utf8')); } catch { return null; } };
const [city, streets, zones, riverfront, shoreline, userStreets] = LIFE_FILES.map(read);
const t0 = performance.now();
const life = lifeFromFiles({ city, streets, zones, riverfront, shoreline, userStreets } as LifeFiles);
const built = performance.now() - t0;
const R = life.reg;

const date = process.argv[2] ? new Date(process.argv[2] + 'T00:00:00Z') : new Date();
const [hh, mm] = (process.argv[3] ?? '17:30').split(':').map(Number);
const day = dayIndex(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())), minute = hh * 60 + mm;
const fmt = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

const roles: Record<string, number> = {}; for (const p of R.people) roles[p.role] = (roles[p.role] ?? 0) + 1;
const kinds: Record<string, number> = {}; for (const h of R.households) kinds[h.kind] = (kinds[h.kind] ?? 0) + 1;
console.log(`Built in ${Math.round(built)} ms: ${R.places.length} places, ${R.households.length} households, ${R.people.length} people`);
console.log('roles', roles); console.log('households', kinds);
console.log('extras', R.places.filter((p) => p.outdoor).reduce((a, p) => ({ ...a, [p.use]: (a[p.use as string] ?? 0) + 1 }), {} as Record<string, number>));
console.log(`\n${DOW_NAME[dow(day)]} ${date.toISOString().slice(0, 10)} ${fmt(minute)}: what the city is doing`, life.census(day, minute));

const p = R.people.find((x) => x.role === 'worker' && x.traits !== 0 && R.households[x.hh].kind === 'family') ?? R.people[0];
console.log(`\nA day for ${p.first} ${p.last}, ${p.age}, ${life.jobTitle(p)} (${traitList(p.traits).join(', ')}), ${R.places[R.households[p.hh].home].address}`);
for (const s of life.plan(p.id, day)) console.log(`  ${fmt(s.from)}–${fmt(s.to)}  ${life.doing({ person: p, seg: s, k: 0, x: 0, z: 0, outdoors: false })}`);

const st = life.storiesOn(day), byKind: Record<string, number> = {};
for (const s of st) byKind[s.kind] = (byKind[s.kind] ?? 0) + 1;
console.log(`\nThis week: ${st.length} stories`, byKind);
for (const b of life.beats(day, minute, 8)) console.log(`  ${DOW_NAME[dow(b.day)].slice(0, 3)} ${fmt(b.minute)}  ${b.text}`);
