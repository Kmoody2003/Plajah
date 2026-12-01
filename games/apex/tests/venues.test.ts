import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { designOval, ovalY, ovalGate, type OvalSpec } from '../src/venues/oval';
import { designMoto, supercrossLoop, type MotoSpec } from '../src/venues/moto';
import { WallSet, roundedRect, samplePath } from '../src/venues/geom';
import { DerbyGame } from '../src/venues/derbyGame';
import { TruckPull } from '../src/venues/truckPull';

const venues = JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/venues.json', import.meta.url), 'utf8')) as { oval: OvalSpec; moto: MotoSpec[]; derby: { x: number; z: number; w: number; d: number }[]; arena: { x: number; z: number; rot: number; w: number; d: number } };
const deg = (r: number): number => r * 180 / Math.PI;

test('the speedway is a closed 1.5-mile class oval, counter-clockwise, banked 6 to 24 degrees with no step in the banking', () => {
  const D = designOval(venues.oval, 10);
  const n = D.P.length;
  assert.ok(D.length > 2300 && D.length < 2700, `length ${D.length}`);
  const gap = Math.hypot(D.P[0].x - D.P[n - 1].x, D.P[0].z - D.P[n - 1].z);
  assert.ok(gap < 3, `closes (${gap.toFixed(2)} m)`);
  const b = D.bank.map(deg);
  assert.ok(Math.abs(Math.max(...b) - 24) < 0.2 && Math.abs(Math.min(...b) - 6) < 0.6, `banking ${Math.min(...b).toFixed(1)}..${Math.max(...b).toFixed(1)}`);
  const step = Math.max(...b.map((v, i) => Math.abs(v - b[(i + 1) % n])));
  assert.ok(step < 0.6, `banking changes ${step.toFixed(2)} deg per 2 m at most`);
  // the infield is on the driver's left: in the game's frame, facing +z the left is +x, which is -n
  for (const i of [0, n >> 2, n >> 1, (3 * n) >> 2]) {
    const p = D.P[i], toC = (D.centre.x - p.x) * p.nx + (D.centre.z - p.z) * p.nz;
    assert.ok(toC < 0, `infield along -n at ${i}`);
  }
  // the main grandstand's straight (s = 0) faces south, toward +z: its crowd looks north to the range
  assert.ok(D.P[0].nz > D.P[n >> 1].nz, 'front stretch outside faces south');
  const [g0, g1] = ovalGate(D);
  assert.ok(g0 > n / 2 && g1 < n, 'the service gate is on the back stretch');
});

test('the banking rises from the apron to the wall; the apron is near flat', () => {
  const D = designOval(venues.oval, 10);
  const turn = D.bank.indexOf(Math.max(...D.bank));
  const ys = [-D.half - D.apron, -D.half, 0, D.half].map((w) => ovalY(D, turn, w));
  assert.ok(ys[0] < ys[1] && ys[1] < ys[2] && ys[2] < ys[3], ys.join(','));
  assert.ok(ys[1] - ys[0] < 0.2, 'apron rise under 20 cm');
  assert.ok(Math.abs((ys[3] - ys[1]) / (2 * D.half) - Math.tan(D.bank[turn])) < 1e-6, 'banking slope = tan(bank)');
});

test('each motocross course is a closed loop with jumps on its straights and berms in its tight turns, graded under 25 %', () => {
  for (const m of venues.moto) {
    const D = designMoto(m, (x, z) => 50 + 10 * Math.sin(x / 90) * Math.cos(z / 120));
    const n = D.P.length;
    assert.ok(n * 2 > 1400, `${m.id} length ${n * 2}`);
    assert.ok(D.features.length >= 4, `${m.id} has ${D.features.length} features`);
    const maxGrade = Math.max(...D.base.map((y, i) => Math.abs(D.base[(i + 1) % n] - y) / 2));
    assert.ok(maxGrade <= 0.245, `${m.id} max grade ${maxGrade.toFixed(3)}`);
    assert.ok(D.berm.some((b) => Math.abs(b) > 0.1), `${m.id} has berms`);
    assert.ok(D.feat.slice(0, 8).every((f) => f === 0), `${m.id}: nothing on the start gate`);
    assert.ok(Math.max(...D.feat) <= 2.01, 'jumps under 2 m');
  }
});

test('the supercross loop fits the arena floor and never runs into itself', () => {
  const A = venues.arena, P = samplePath(supercrossLoop(A.x, A.z, A.rot), 2);
  const c = Math.cos(A.rot), s = Math.sin(A.rot);
  for (const p of P) {
    const dx = p.x - A.x, dz = p.z - A.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
    assert.ok(Math.abs(lx) < A.w / 2 - 22 - 3 && Math.abs(lz) < A.d / 2 - 22 - 3, `inside the floor (${lx.toFixed(1)}, ${lz.toFixed(1)})`);
    assert.ok(lz < 42 - 4, 'clear of the pull lane');
  }
  const n = P.length;
  let closest = 1e9;
  for (let i = 0; i < n; i += 2) for (let j = i + 20; j < n - (i < 20 ? 20 - i : 0); j += 2) closest = Math.min(closest, Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z));
  assert.ok(closest > 9, `legs ${closest.toFixed(1)} m apart at the closest`);
  const D = designMoto({ id: 'sx', name: 'sx', kind: 'supercross', xz: P.map((p) => [p.x, p.z]) }, () => 0, { flat: 0, half: 3.4 });
  assert.ok(D.features.length >= 5, `${D.features.length} supercross features`);
});

test('the venue sites stand apart from each other', () => {
  const sites = [{ x: venues.oval.x, z: venues.oval.z, r: 700 }, ...venues.derby.map((b) => ({ x: b.x, z: b.z, r: 100 })), { x: venues.arena.x, z: venues.arena.z, r: 140 }];
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) assert.ok(Math.hypot(sites[i].x - sites[j].x, sites[i].z - sites[j].z) > sites[i].r + sites[j].r, `${i} vs ${j}`);
});

test('walls push a point back out the way it came in', () => {
  const ws = new WallSet();
  ws.add({ pts: roundedRect(0, 0, 0, 50, 30, 10), closed: true, top: 1, base: 0, half: 0.6 });
  const h = ws.hit(49.7, 0.5, 0);
  assert.ok(h.d > 0 && h.ux > 0.9, JSON.stringify(h));                               // from inside, into the wall is +x here
  assert.equal(ws.hit(0, 0.5, 0).d, 0);
  assert.equal(ws.hit(49.7, 3, 0).d, 0, 'a car jumping over the wall is not stopped by it');
});

test('derby damage: the nose hurts most, the tail least', () => {
  const car = { x: 0, z: 0, yaw: 0 };
  const nose = DerbyGame.damageFor(car, 0, 2, 10), side = DerbyGame.damageFor(car, 1, 0, 10), tail = DerbyGame.damageFor(car, 0, -2, 10);
  assert.ok(nose > side && side > tail && tail > 0, `${nose} ${side} ${tail}`);
  assert.equal(DerbyGame.damageFor(car, 0, 2, 1), 0, 'a nudge does nothing');
});

test('a derby with a parked player runs to an end with every AI car moving, hitting and going out', () => {
  const g = new DerbyGame({ cx: 100, cz: -50, rot: 0.4, hw: 52, hd: 33, r: 14 }, 7, 42, 600);
  const me = g.player;
  let hits = 0;
  for (let t = 0; t < 600 && !g.over; t += 1 / 30) {
    hits += g.step(1 / 30, { x: me.x, z: me.z, yaw: me.yaw, v: 0 }).length;
    for (const c of g.cars) { const w = g.wallPen(c.x, c.z, 0); assert.ok(w.d < 1.5, `car ${c.id} inside the bowl`); }
  }
  assert.ok(g.over && g.result, 'the derby ends');
  assert.ok(hits > 20, `${hits} hits`);
  assert.ok(g.cars.filter((c) => !c.player && !c.alive).length >= 3, 'cars go out');
});

test('the truck pull rewards feathering the throttle and momentum; nobody pulls 100 m from a standstill crawl', () => {
  const run = (throttleAt: (v: number) => number): number => {
    const p = new TruckPull(100);
    let v = 0;
    for (let t = 0; t < 60 && p.state !== 'done'; t += 1 / 60) {
      const th = throttleAt(v), traction = 0.85 * 9.81;
      const decel = p.step(1 / 60, v, th);
      v = Math.max(0, v + (Math.min(traction, th * 9) - decel) / 60);
      if (p.state === 'hitched' && t > 0.1 && v === 0) v = 0.31;
    }
    return p.result?.distance ?? p.distance;
  };
  const floored = run(() => 1), feathered = run((v) => (v < 2.2 ? 0.9 : 1));
  assert.ok(feathered > floored, `feathered ${feathered.toFixed(1)} m > floored ${floored.toFixed(1)} m`);
  assert.ok(feathered < 100, 'a steady pull runs out before the line: a full pull needs a run at it');
  const p = new TruckPull(100);
  assert.ok(p.dragDecel(100) > 9.81 * 0.85 * 1.2, 'the sled out-drags the tyres by the end');
});
