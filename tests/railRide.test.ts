// Riding the train in Apex: the coach's baked light belongs to its model, and the seat follows the train.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COACH, buildCoachKit } from '../games/apex/src/railRide/coachKit';
import { bestTrains, boreBeside, coachAt, coachPose, openAir, RIDE_CAR } from '../games/apex/src/railRide/rideMath';
import { TrainSim, layoutRail } from '../games/apex/src/sim/rail';
import { featuresToSim } from '../games/apex/src/sim/data';
import { buildRoadGraph } from '../games/apex/src/sim/network';
import { TABLE_GAMES } from '../services/gamerNet/games/table';

const map = JSON.parse(fs.readFileSync('public/games/apex/region/user_map.json', 'utf8'));
const data = featuresToSim(map, { roads: [] } as never), net = layoutRail(data.rails, data.stations, (x, z) => 20 + Math.sin(x * 0.003) * 20 + Math.cos(z * 0.0027) * 25, buildRoadGraph([]), null);

describe('the observation car', () => {
  it('is the model its light was baked for', () => {
    const info = JSON.parse(fs.readFileSync('public/venues/observation-car/coach.json', 'utf8'));
    assert.equal(buildCoachKit().hash, info.hash);
    for (const f of ['lamps', 'day', 'env-lamps', 'env-day']) assert.ok(fs.statSync(`public/venues/observation-car/${f}.webp`).size > 5000);
    assert.ok(COACH.eye[1] > COACH.table.y);
  });
  it('offers every parlor and board game', () => { assert.deepEqual(TABLE_GAMES.map(g => g.id).sort(), ['bidwhist', 'checkers', 'chess', 'dominoes', 'euchre', 'hearts', 'holdem', 'spades', 'tunk']); });
});
describe('riding a train', () => {
  const sim = new TrainSim(net, 1, 9.3 * 3600);
  it('picks a passenger train on a country line, a scenic one first', () => {
    const b = bestTrains(net, sim.trains, sim.now); assert.ok(b.length > 0);
    for (const t of b) { assert.equal(t.kind, 'passenger'); assert.ok(!net.lines[t.line].city); }
    assert.equal(net.lines[b[0].line].scenic, true);
  });
  it('sits where the sim draws that car, and moves without jumps', () => {
    const q = { x: 0, z: 0, yaw: 0, y: 0 }, a = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, ids = bestTrains(net, sim.trains, sim.now).slice(0, 2); let seen = 0;
    for (const t of ids) { let last: { x: number; z: number; yaw: number } | null = null; const trip = t.trip!.id;
      for (let k = 0; k < 6000 && sim.trains.includes(t) && t.trip?.id === trip; k++) { sim.step(1 / 20); if (t.trip?.id !== trip) break; const P = net.lines[t.line].profile, s = coachAt(t); if (s < 10 || s > P.len - 10) { last = null; continue; }
        sim.place(t, (RIDE_CAR + 0.5) * t.carLen, q); coachPose(P, s, t.dir, t.lane, a); assert.ok(Math.hypot(a.x - q.x, a.z - q.z) < 1.2, String(Math.hypot(a.x - q.x, a.z - q.z))); assert.ok(Math.abs(a.y - q.y) < 0.5, String(Math.abs(a.y - q.y)));
        if (last) { assert.ok(Math.hypot(a.x - last.x, a.z - last.z) < 3, String(Math.hypot(a.x - last.x, a.z - last.z))); assert.ok(Math.abs(Math.atan2(Math.sin(a.yaw - last.yaw), Math.cos(a.yaw - last.yaw))) < 0.05, String(Math.abs(Math.atan2(Math.sin(a.yaw - last.yaw), Math.cos(a.yaw - last.yaw))))); } last = { x: a.x, z: a.z, yaw: a.yaw }; seen++; } }
    assert.ok(seen > 1000);
  });
  it('knows when a tunnel is alongside', () => {
    assert.equal(openAir(null), 1); assert.equal(openAir([-1e4, 1e4]), 0); assert.equal(openAir([0, 1e4]), 0.5);
    const line = net.lines.find(l => l.id === 'gen-rail-scenic')!, P = line.profile; let s = 0; while (!boreBeside(P, s, 1)) s += 5;
    const b = boreBeside(P, s, 1)!, r = boreBeside(P, s, -1)!; assert.ok(b[0] > 20); assert.equal(b[1], 1e4); assert.equal(r[0], -1e4); assert.ok(r[1] < -20, String(r[1]));
  });
});
