import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Career, emptyCareer, ME, rivalSkill, qualiRatio } from '../src/career/career';
import { RIVALS, SERIES, POINTS, FIELD, RIVAL_BY_ID } from '../src/career/series';
import { FestTour, emptyTour, seasonFor, weekOf, levelFor, LEVEL_XP, disciplineOf } from '../src/garage/festTour';

const car = (pi: number) => ({ uid: 'car1', carId: 'continental', pi, name: 'Test' });

test('series ladder: five tiers on real circuits, licences on a circuit of the game', () => {
  assert.equal(SERIES.length, 5);
  SERIES.forEach((s, i) => { assert.equal(s.tier, i + 1); assert.ok(s.rounds.length >= 4); assert.ok(s.maxPi > s.minPi); });
  assert.equal(new Set(RIVALS.map((r) => r.id)).size, RIVALS.length);
});

test('entering needs the licence, the tier below and a car in the PI band', () => {
  const c = new Career(emptyCareer());
  assert.match(c.blocker('club', car(510))!, /Club Licence/);
  assert.match(c.blocker('touring', car(650))!, /top 3/);
  const lic = c.licenceRun('club', 100, 80, 1);                 // 1.25x par = silver, bronze needed
  assert.ok(lic.passed, lic.text);
  assert.match(c.blocker('club', car(650))!, /outside/);
  assert.equal(c.blocker('club', car(510)), null);
  const slow = c.licenceRun('touring', 200, 80, 0);
  assert.equal(slow.passed, false);
});

test('a season: grid from qualifying, points, standings, offers at the end', () => {
  const c = new Career(emptyCareer());
  c.licenceRun('club', 90, 80, 0);
  const e = c.enter('club', car(510));
  assert.ok(e.ok); assert.equal(e.fee, SERIES[0].entry);
  assert.equal(c.season!.entrants.length, FIELD - 1);
  // no practice lap: back of the grid
  const g0 = c.grid(80)!;
  assert.equal(g0.grid[g0.grid.length - 1], ME);
  // a fast practice lap: pole
  c.practiceLap('riverwalk_arts_short_course', 'car1', 80 * 1.02);
  const g = c.grid(80, 6)!;
  assert.equal(g.grid[0], ME);
  assert.equal(g.onTrack.length, 6); assert.equal(g.playerSlot, 0); assert.equal(g.drivers.length, 5);
  assert.equal(g.laps, 6);
  const rounds = SERIES[0].rounds.length;
  let out = null;
  for (let i = 0; i < rounds; i++) {
    const plan = c.grid(80, 6)!;
    out = c.recordRound(plan, [ME, ...plan.onTrack.filter((x) => x !== ME)])!;
    assert.ok(out.pos >= 1 && out.pos <= FIELD);
  }
  assert.ok(out!.seasonOver);
  assert.equal(c.season, null);
  assert.equal(c.save.history.length, 1);
  const h = c.save.history[0];
  assert.ok(h.points >= 0 && h.points <= POINTS[0] * rounds);
  assert.ok(c.save.offers.length >= 1);
});

test('the on-track finishing order is kept in the full classification', () => {
  const c = new Career(emptyCareer());
  c.licenceRun('club', 90, 80, 0); c.enter('club', car(510));
  c.practiceLap('riverwalk_arts_short_course', 'car1', 80 * 1.2);
  const plan = c.grid(80, 6)!;
  const order = [...plan.onTrack].reverse();
  c.recordRound(plan, order);
  const full = c.season!.results[0].order.filter((id) => plan.onTrack.includes(id));
  assert.deepEqual(full, order);
});

test('winning every round of a full grid wins the title and opens the next tier', () => {
  const c = new Career(emptyCareer());
  c.licenceRun('club', 85, 80, 0); c.enter('club', car(510));
  for (const r of SERIES[0].rounds) { c.practiceLap(r.circuit, 'car1', 1); }
  let out = null;
  while (c.season) { const plan = c.grid(80, 12)!; out = c.recordRound(plan, [ME, ...plan.onTrack.filter((x) => x !== ME)])!; }
  assert.equal(out!.summary!.pos, 1);
  assert.ok(out!.pay.some((p) => /champion/.test(p.label)));
  assert.ok(c.unlocked('touring'));
});

test('rivals get faster with the tier', () => {
  const r = RIVAL_BY_ID.okafor;
  assert.ok(rivalSkill(r, 5) > rivalSkill(r, 1));
  assert.ok(qualiRatio(1) < qualiRatio(0));
});

test('festival: discipline levels pay credits and cars, the week sets the season', () => {
  const t = new FestTour(emptyTour());
  const now = Date.UTC(2026, 11, 21, 12);
  const se = t.season(now);
  assert.equal(se.challenges.length, 6);
  assert.equal(seasonFor(weekOf(now)).name, se.name);
  assert.equal(disciplineOf('harbor_district_circuit'), 'street');
  assert.equal(disciplineOf('superior_range_circuit'), 'road');
  let ups = 0, cars = 0;
  for (let i = 0; i < 40; i++) { const o = t.feed({ kind: 'race', circuit: 'harbor_district_circuit', pos: 1, field: 12 }, now); ups += o.levelUps.length; cars += o.rewards.filter((r) => r.archetype).length; }
  assert.ok(t.level('street') >= 5, `street level ${t.level('street')}`);
  assert.equal(ups, t.level('street'));
  assert.ok(cars >= 1);
  assert.equal(levelFor(LEVEL_XP[3]), 3);
});

test('festival: a live show counts once; the season pays at 3 and 6', () => {
  const t = new FestTour(emptyTour());
  const now = Date.UTC(2026, 11, 21, 12);
  const a = t.feed({ kind: 'show', channel: 'opus', key: 'opus:1' }, now);
  const b = t.feed({ kind: 'show', channel: 'opus', key: 'opus:1' }, now);
  assert.ok((a.xp.culture ?? 0) > 0); assert.equal(b.xp.culture, undefined);
  const se = t.season(now);
  // drive every challenge home
  const evs = [
    { kind: 'race', circuit: 'harbor_district_circuit', pos: 1, field: 12, career: true }, { kind: 'race', circuit: 'superior_range_circuit', pos: 2, field: 12 },
    { kind: 'race', circuit: 'pinewood_rally_stage', pos: 3, field: 12 }, { kind: 'race', circuit: 'civic_riverfront_circuit', pos: 1, field: 12 },
    { kind: 'stars', n: 6 }, { kind: 'chain', fp: 2000 }, { kind: 'show', channel: 'blue-lantern', key: 'bl:1' }, { kind: 'show', channel: 'opus', key: 'opus:2' },
    { kind: 'road' }, { kind: 'km', km: 100 }, { kind: 'offroad', km: 20 },
  ] as const;
  const paid: string[] = [];
  for (let k = 0; k < 6; k++) for (const e of evs) paid.push(...t.feed(e as never, now).rewards.map((r) => r.label));
  const done = t.seasonDone(now).filter((x) => x.done).length;
  assert.equal(done, 6, t.seasonDone(now).map((x) => `${x.c.id}:${x.v}/${x.c.target}`).join(' '));
  assert.ok(paid.some((l) => l.includes(`${se.name} Season: 3`)));
  assert.ok(paid.some((l) => l.includes(`${se.name} Season complete`)));
});

test('festival: the finale needs every outpost and level 24', () => {
  const t = new FestTour(emptyTour());
  assert.equal(t.finaleOpen(false).open, false);
  assert.equal(t.finaleOpen(true).open, false);
  for (const d of ['road', 'street', 'dirt', 'skill', 'showcase', 'culture'] as const) t.save.xp[d] = LEVEL_XP[4];
  assert.equal(t.finaleOpen(true).open, true);
});
