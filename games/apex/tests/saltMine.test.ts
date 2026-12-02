import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMine, ceilAt, courseIndex, floorAt, inLagoon, MineRace, MineRivals, pushOut, sdfAt, speedProfile, surfaceAt, LAGOON } from '../src/mine/saltMine';

const m = buildMine();

test('the course runs through open workings all the way round with room either side, never through the lagoon', () => {
  const tight = m.course.xz.map((p, i) => ({ i, p, d: sdfAt(m, p[0], p[1]) })).filter((q) => q.d < 4.5);
  assert.equal(tight.length, 0, `tight spots: ${tight.slice(0, 6).map((q) => `${q.p.map(Math.round)}=${q.d.toFixed(1)}`).join(' ')}`);
  assert.ok(m.course.xz.every((p) => !inLagoon(p[0], p[1])));
  assert.ok(m.course.length > 900 && m.course.length < 2000, `lap ${m.course.length.toFixed(0)} m`);
  // the headroom is a car's height at least everywhere on the line
  assert.ok(m.course.xz.every((p) => ceilAt(p[0], p[1]) - floorAt(p[0], p[1]) > 6));
});

test('room and pillar: pillars are rock, the unused drifts are closed by berms, the course drifts are open', () => {
  assert.ok(sdfAt(m, 17, 17) < 0, 'a pillar');
  assert.ok(m.berms.length > 40, `${m.berms.length} berms`);
  for (const b of m.berms.slice(0, 20)) assert.ok(sdfAt(m, b.x, b.z) < 0, `berm at ${b.x},${b.z}`);
  assert.ok(sdfAt(m, 0, -102) > 6, 'the start straight');
});

test('the walls hold the car: a body pushed into a pillar comes back out to its radius', () => {
  const r = pushOut(m, 17 - 8.5, 0, 1.4);                     // just inside the face of the pillar at (17, 17)... beside the drift
  const q = pushOut(m, 10, 10, 1.4);
  assert.ok(sdfAt(m, q.x, q.z) >= 1.35, `out to ${sdfAt(m, q.x, q.z).toFixed(2)}`);
  assert.ok(q.n !== null);
  assert.equal(r.n === null || sdfAt(m, r.x, r.z) >= 1.35, true);
});

test('the lagoon cavern lies lower, the grotto up a ramp; paved start and haul yard, dirt elsewhere; crystals, geodes and machines', () => {
  assert.ok(floorAt(-116, 80) < -2.5 && floorAt(119, -82) > 1.5 && Math.abs(floorAt(0, -102)) < 0.3);
  assert.ok(floorAt(LAGOON.x, LAGOON.z) < LAGOON.level - 1, 'the lagoon is water over a deeper bed');
  assert.equal(surfaceAt(0, -102), 'paved'); assert.equal(surfaceAt(116, 95), 'paved'); assert.equal(surfaceAt(-170, 0), 'dirt');
  assert.ok(m.crystals.filter((c) => c.kind === 'glow').length > 60 && m.crystals.some((c) => c.kind === 'geode'));
  assert.ok(m.equip.filter((e) => e.kind === 'haul').length >= 3);
  assert.ok(m.hazards.some((h) => h.kind === 'truck') && m.hazards.some((h) => h.kind === 'saltfall'));
});

test('a race: three laps round the line finish with lap times; cutting across does not count a lap; driving backwards is called', () => {
  const race = new MineRace(m, 3), c = m.course.xz, n = c.length, i0 = courseIndex(m, m.start.x, m.start.z);
  const ev: string[] = [];
  const speed = 30, dt = 1 / 30, per = 2 / speed;                // 2 m samples at 30 m/s
  let t = 0;
  for (let lap = 0; lap < 3; lap++) for (let k = 0; k < n; k++) { const p = c[(i0 + k + 1) % n]; t += per; for (const e of race.step(per, p[0], p[1])) ev.push(e.kind); }
  void dt; void t;
  assert.equal(ev.filter((e) => e === 'lap').length, 3, ev.join(','));
  assert.ok(ev.includes('finish') && race.done);
  assert.ok(Math.abs(race.laps[1] - m.course.length / speed) < 1.5, `lap ${race.laps[1].toFixed(1)} s`);
  // a cheat: from the start straight straight to just before the line, no gates
  const cheat = new MineRace(m, 1); cheat.step(0.1, m.start.x, m.start.z);
  const before = c[(i0 - 10 + n) % n]; const ce: string[] = []; for (let k = 0; k < 30; k++) for (const e of cheat.step(0.1, before[0], before[1])) ce.push(e.kind);
  for (let k = 0; k < 20; k++) { const p = c[(i0 + k) % n]; for (const e of cheat.step(0.1, p[0], p[1])) ce.push(e.kind); }
  assert.ok(!ce.includes('lap'), ce.join(','));
  const back = new MineRace(m, 1); const be: string[] = [];
  for (let k = 0; k < 60; k++) { const p = c[(i0 + 200 - k) % n]; for (const e of back.step(0.1, p[0], p[1])) be.push(e.kind); }
  assert.ok(be.includes('wrong'), be.join(','));
});

test('rivals: a speed for every bend, three laps at a racing pace inside the workings, passing in the open and the order called right', () => {
  const prof = speedProfile(m);
  assert.ok(Math.min(...prof) > 6 && Math.max(...prof) <= 28, `${Math.min(...prof).toFixed(1)}..${Math.max(...prof).toFixed(1)} m/s`);
  const rv = new MineRivals(m, 3), dt = 1 / 30;
  let tightest = Infinity, mid = 0;
  const parked = { p: -7, lane: 0, v: 0 };                        // a player who never leaves the grid
  for (let k = 0; k < 30 * 400 && !rv.rivals.every((r) => r.done); k++) {
    rv.step(dt, parked);
    for (const r of rv.rivals) tightest = Math.min(tightest, sdfAt(m, r.x, r.z));
    if (k === 30 * 20) mid = rv.position(parked.p);
  }
  assert.ok(rv.rivals.every((r) => r.done), rv.rivals.map((r) => `${r.name} ${r.p.toFixed(0)}`).join(' '));
  for (const r of rv.rivals) { const lap = r.finishT / 3; assert.ok(lap > 35 && lap < 90, `${r.name} ${lap.toFixed(1)} s a lap`); }
  assert.ok(tightest > 1.2, `a rival came within ${tightest.toFixed(2)} m of the rock`);
  assert.equal(mid, 4, 'left on the grid: last');
  assert.equal(rv.position(1e9), 1 + 3, 'finished rivals are ahead of an unfinished player');
  assert.equal(rv.position(0, true, 1), 1, 'home before them all: first');
  // the race counts progress from the line: behind it at the start is below zero
  const race = new MineRace(m, 3), c = m.course.xz, n = c.length, i0 = courseIndex(m, m.start.x, m.start.z);
  race.step(0.1, c[(i0 - 3 + n) % n][0], c[(i0 - 3 + n) % n][1]); assert.ok(race.progress() < 0);
  for (let k = 0; k < 40; k++) race.step(0.1, c[(i0 + k) % n][0], c[(i0 + k) % n][1]);
  assert.ok(race.progress() > 60 && race.progress() < 90, `${race.progress()}`);
});
