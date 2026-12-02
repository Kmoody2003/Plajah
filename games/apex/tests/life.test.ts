import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classify, unitsFor } from '../src/life/buildings';
import { buildRegister, type BuildingIn } from '../src/life/register';
import { LifeSim } from '../src/life/lifeSim';
import { dayIndex, dow, worksOn } from '../src/life/schedule';
import { lifeFromFiles, LIFE_FILES, type LifeFiles } from '../src/life';
import { hash } from '../src/life/rng';

test('building models map to uses: houses, apartments, shops, schools, churches, landmarks', () => {
  assert.equal(classify('tudor-house').use, 'house');
  assert.equal(classify('maple-triplex').use, 'house');
  assert.equal(unitsFor('maple-triplex', 'house', 12, 14, 11), 3);
  assert.equal(classify('congress-court-tower').use, 'apartments');
  assert.equal(classify('grand-river-house').use, 'apartments');
  assert.equal(classify('riverbend-senior-house').use, 'senior');
  assert.equal(classify('larned-house-hotel').use, 'hotel');
  assert.equal(classify('neighborhood-diner').use, 'food');
  assert.equal(classify('fire-station').use, 'emergency');
  assert.equal(classify('opera-house').use, 'arena');
  assert.equal(classify('old-cathedral').use, 'church');
  assert.equal(classify('little-acorns-daycare').use, 'daycare');
});

/** a small town: a street of houses, an apartment block, an office, a diner, a grocery, a school, a church, a park and a fishing spot */
function town(): LifeSim {
  const b: BuildingIn[] = [];
  for (let i = 0; i < 30; i++) b.push({ slug: i % 3 ? 'tudor-house' : 'duplex', x: i * 25, z: 20, w: 12, d: 14, h: 9, rotY: 0 });
  b.push({ slug: 'sibley-apartments', x: 300, z: -40, w: 30, d: 30, h: 30, rotY: 0 });
  const work: [string, number, number][] = [['cass-avenue-offices', 900, 0], ['neighborhood-diner', 400, -30], ['corner-grocery', 200, -30], ['elementary-school', 600, 60], ['suburban-church', 100, 80], ['auto-repair-shop', 700, -30], ['ironworks-foundry', 1500, 300], ['little-acorns-daycare', 450, 60], ['library-branch', 520, 80], ['ironworks-fitness-center', 800, 60]];
  for (const [slug, x, z] of work) b.push({ slug, x, z, w: 40, d: 30, h: 12, rotY: 0 });
  return new LifeSim(buildRegister({
    buildings: b, streets: [{ n: 'Russell St', p: [[-50, 0], [1600, 0]] }],
    extras: [{ kind: 'park', x: 350, z: 120, name: 'Russell Park' }, { kind: 'court', x: 360, z: 120, name: 'Russell Park court' }, { kind: 'fishing', x: 0, z: 400, name: 'Riverfront' }],
    seed: 'test-town',
  }));
}

test('the register: addresses on the street, households in every home, a job for most adults, school for the kids', () => {
  const L = town(), R = L.reg;
  const house = R.places.find((p) => p.use === 'house')!;
  assert.match(house.address, /^\d+ Russell St$/);
  assert.ok(R.households.length > 30, `${R.households.length} households`);
  const workers = R.people.filter((p) => p.role === 'worker');
  assert.ok(workers.length > 20 && workers.every((p) => p.work >= 0 && R.places[p.work].jobs > 0));
  assert.ok(R.people.filter((p) => p.role === 'student' && p.age < 18).every((p) => p.school >= 0 && R.places[p.school].use === 'school'));
  assert.ok(R.households.every((h) => h.members.length > 0 && h.haunts.grocery >= 0));
  assert.ok(R.households.some((h) => h.kind === 'family' && h.members.some((m) => R.people[m].age < 18)), 'families with children');
});

test('a day is continuous from midnight to midnight, travel goes between real places, and workers are at work on their shift', () => {
  const L = town(), R = L.reg;
  for (let day = 330; day < 344; day++) for (const p of R.people) {
    const segs = L.plan(p.id, day);
    assert.equal(segs[0].from, 0); assert.equal(segs[segs.length - 1].to, 1440);
    for (let i = 1; i < segs.length; i++) assert.ok(Math.abs(segs[i].from - segs[i - 1].to) < 1e-6, `gap for ${p.id} on ${day} at ${segs[i].from}`);
    for (const s of segs) if (s.act === 'travel') assert.ok(s.fromPlace !== undefined && s.fromPlace !== s.place);
    if (p.role === 'worker' && worksOn(R, p, day)) {
      const sh = R.places[p.work].shifts[p.shift];
      if (sh[1] <= 1440) { const mid = (sh[0] + sh[1]) / 2 + 60; const w = L.where(p.id, day, mid); assert.ok(w.seg.place === p.work || w.seg.act === 'lunch' || w.seg.act === 'travel' || w.seg.act === 'story', `${p.first} on ${day} at ${mid}: ${w.seg.act}`); }
    }
  }
  // nobody at the office at 3 am on a Sunday; most people asleep
  const sunday = [330, 331, 332, 333, 334, 335, 336].find((d) => dow(d) === 6)!;
  const off = R.places.find((p) => p.use === 'office')!;
  assert.equal(L.at(off.id, sunday, 180).length, 0);
  const census = L.census(sunday, 180, 10000);
  assert.ok((census.sleep ?? 0) > R.people.length * 0.8, JSON.stringify(census));
});

test('stories put people where the story says: a party, a court, a shop', () => {
  const L = town();
  let found = 0;
  for (let w = 0; w < 10; w++) {
    const day = 336 + w * 7;
    for (const s of L.storiesOn(day)) for (const [pid, days] of s.stops) for (const [d, sts] of days) for (const st of sts) {
      const who = L.where(pid, d, st.from + 5);
      if (who.seg.place === st.place && who.seg.story === s.id) found++;
    }
  }
  assert.ok(found > 10, `${found} story stops honoured`);
});

test('the same files build the same city twice (server and client agree), fast enough for a worker', () => {
  const dir = new URL('../../../public/games/apex/region/', import.meta.url);
  const read = (n: string): unknown => { try { return JSON.parse(fs.readFileSync(new URL(n, dir), 'utf8')); } catch { return null; } };
  const files = Object.fromEntries(LIFE_FILES.map((n, i) => [['city', 'streets', 'zones', 'riverfront', 'shoreline', 'userStreets'][i], read(n)])) as unknown as LifeFiles;
  const t0 = performance.now();
  const a = lifeFromFiles(files);
  const ms = performance.now() - t0;
  const b = lifeFromFiles(files);
  const sig = (L: LifeSim): number => hash(L.reg.people.length, ...L.reg.people.filter((_, i) => i % 97 === 0).map((p) => `${p.first}${p.last}${p.age}${p.work}${p.school}`));
  assert.equal(sig(a), sig(b));
  assert.ok(a.reg.people.length > 30000, `${a.reg.people.length} people`);
  assert.ok(ms < 6000, `built in ${Math.round(ms)} ms`);
  const day = dayIndex(Date.UTC(2026, 11, 2));
  const p = a.reg.people[1234];
  assert.deepEqual(a.plan(p.id, day), b.plan(p.id, day));
  // the stats look like a city: most at work mid-morning on a weekday, most home at 3 am
  const am = a.census(day, 10 * 60 + 30), night = a.census(day, 180);
  assert.ok((am.work ?? 0) + (am.school ?? 0) + (am.daycare ?? 0) > a.reg.people.length * 0.45, JSON.stringify(am));
  assert.ok((night.sleep ?? 0) > a.reg.people.length * 0.75, JSON.stringify(night));
});
