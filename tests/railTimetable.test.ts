// Apex railway timetable (games/apex/src/sim/timetable.ts + TrainSim): trains run to clock times, boards list them, a clock jump re-places them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutRail, TrainSim } from '../games/apex/src/sim/rail';
import { DAY, clockText, lineCode } from '../games/apex/src/sim/timetable';

const net = () => layoutRail([
  { id: 'M', kind: 'double', pts: [[0, 0], [4000, 0], [9000, 0]], service: 'passenger', name: 'Lakeshore Main Line' },
  { id: 'B', kind: 'single', pts: [[0, 3000], [7000, 3000]], service: 'mixed', name: 'Port Branch' },
], [
  { id: 'a', kind: 'station', x: 3000, z: 20 }, { id: 'b', kind: 'halt', x: 6000, z: -20 },
  { id: 'c', kind: 'station', x: 3500, z: 3000 }, { id: 'y', kind: 'freight', x: 5200, z: 3000 },
], () => 10, null);

test('the day timetable: every trip calls in order, arrives before it leaves, codes and clock text', () => {
  const sim = new TrainSim(net(), 1, 8 * 3600);
  const day = sim.tripsOn(0);
  assert.ok(day.length > 150, `trips ${day.length}`);
  for (const t of day) {
    for (let k = 0; k < t.calls.length; k++) {
      assert.ok(t.arr[k] <= t.dep[k], 'arrives before it leaves');
      if (k) assert.ok(t.arr[k] > t.dep[k - 1], 'time moves on');
    }
    assert.ok(t.kind === 'passenger' || t.line === 1, 'freight only on the mixed line');
  }
  assert.equal(lineCode('Lakeshore Main Line'), 'LM');
  assert.equal(clockText(DAY + 8 * 3600 + 5 * 60), '08:05');
  // peak service is more frequent than night
  const fromA = (h0: number, h1: number) => day.filter((t) => t.line === 0 && t.dir === 1 && t.dep[0] >= h0 * 3600 && t.dep[0] < h1 * 3600).length;
  assert.ok(fromA(7, 9) > fromA(1, 3), 'peak > night');
});

test('trains keep to time: none leaves early, delays stay small, and single track never doubles up', () => {
  const sim = new TrainSim(net(), 1, 6.5 * 3600);
  let maxLate = 0, early = 0, deps = 0;
  const seen = new Map<number, number>();
  for (let i = 0; i < 2 * 3600 * 2; i++) {
    sim.step(0.5);
    for (const t of sim.trains) {
      if (!t.trip) continue;
      const key = t.trip.id * 100 + t.k;
      if (t.state === 'run' && !seen.has(key)) {
        seen.set(key, 1); deps++;
        if (sim.now < t.trip.dep[t.k] - 1) early++;
        maxLate = Math.max(maxLate, sim.now - t.trip.dep[t.k]);
      }
      if (t.state === 'run' && sim.net.lines[t.line].kind === 'single') {
        const others = sim.trains.filter((o) => o !== t && o.line === t.line && o.state === 'run' && Math.min(o.at, o.to) === Math.min(t.at, t.to));
        assert.equal(others.length, 0, 'two trains in one single-track block');
      }
      assert.ok(t.s >= -1 && t.s <= sim.net.lines[t.line].profile.len + 1, 'on the line');
    }
  }
  assert.ok(deps > 40, `departures ${deps}`);
  assert.equal(early, 0, 'no train leaves before its time');
  assert.ok(maxLate < 240, `worst delay ${maxLate.toFixed(0)} s`);
});

test('the departure board: soonest first, the boarding train is the one at the platform, gone trains drop off', () => {
  const sim = new TrainSim(net(), 1, 8 * 3600);
  let boarded = false;
  for (let i = 0; i < 3600; i++) {
    sim.step(1);
    const d = sim.departures('a', 6);
    for (let k = 1; k < d.length; k++) assert.ok(d[k].expected >= d[k - 1].expected);
    for (const x of d) {
      assert.ok(x.dest !== 'a');
      if (x.status === 'boarding') {
        boarded = true;
        assert.ok(x.train && x.train.state !== 'run', 'standing');
        assert.ok(Math.abs(x.train!.s - sim.net.lines[0].stops[x.trip.calls[x.call]].s) < 80, 'at the platform');
      }
    }
  }
  assert.ok(boarded, 'saw a train boarding');
  assert.ok(sim.stations().find((s) => s.id === 'a'));
});

test('a clock jump puts every train where the timetable has it, and they carry on from there', () => {
  const a = new TrainSim(net(), 1, 9 * 3600);
  for (let i = 0; i < 1200; i++) a.step(0.5);
  const b = new TrainSim(net(), 1, 6 * 3600);
  b.jumpTo(a.now);
  // the same trips are under way, and each train is near its twin (the twin drove there; this one was placed from the timetable)
  const ids = (s: TrainSim) => s.trains.filter((t) => t.trip).map((t) => t.trip!.id).sort();
  const common = ids(a).filter((x) => ids(b).includes(x));
  assert.ok(common.length >= Math.min(ids(a).length, ids(b).length) - 1, `common trips ${common.length} of ${ids(a).length}/${ids(b).length}`);
  for (const id of common) {
    const ta = a.trains.find((t) => t.trip?.id === id)!, tb = b.trains.find((t) => t.trip?.id === id)!;
    assert.ok(Math.abs(ta.s - tb.s) < 450, `trip ${id}: ${ta.s.toFixed(0)} vs ${tb.s.toFixed(0)}`);
  }
  for (let i = 0; i < 600; i++) b.step(0.5);
  assert.ok(b.trains.length > 0);
});
