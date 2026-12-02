import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBody, boxContact, resolve, stepBodies, kinetic, restitution, type Body } from '../src/destruction/rigid';
import { campbellCrush, campbellEnergy, crushPlane, splitByRegions, CrushLedger, zoneOf, DERBY_PARTS } from '../src/destruction/crush';
import { Shrapnel, Kind } from '../src/destruction/shrapnel';
import { DerbyGame } from '../src/venues/derbyGame';

const momentum = (bs: Body[]): [number, number] => [bs.reduce((s, b) => s + b.m * b.vx, 0), bs.reduce((s, b) => s + b.m * b.vz, 0)];
const angMom = (bs: Body[]): number => bs.reduce((s, b) => s + b.I * b.w + b.m * (b.z * b.vx - b.x * b.vz), 0);

test('a head-on hit conserves momentum, loses energy, and the cars bounce apart slowly', () => {
  const a = makeBody(0, 0, -2.69, 0), b = makeBody(1, 0, 2.69, Math.PI);
  a.vz = 8; b.vz = -8;
  const M = boxContact(a, b)!;
  assert.ok(M, 'the noses overlap');
  assert.ok(Math.abs(M.nz - 1) < 1e-9, 'normal from a to b');
  const p0 = momentum([a, b]), L0 = angMom([a, b]), E0 = kinetic(a) + kinetic(b);
  const imp = resolve(a, b, M)!;
  const p1 = momentum([a, b]), L1 = angMom([a, b]);
  assert.ok(Math.abs(p1[0] - p0[0]) < 1e-6 && Math.abs(p1[1] - p0[1]) < 1e-6, 'linear momentum');
  assert.ok(Math.abs(L1 - L0) < 1e-3 * Math.max(1, Math.abs(L0)), `angular momentum ${L0} -> ${L1}`);
  const e = restitution(16);
  assert.ok(Math.abs((b.vz - a.vz) - e * 16) < 0.05, `separation ${b.vz - a.vz} vs e*closing ${e * 16}`);
  assert.ok(kinetic(a) + kinetic(b) < E0 * 0.1, 'most of the energy goes into the crush');
  // the impact's energy is what the planar motion lost
  assert.ok(Math.abs(imp.energy - (E0 - kinetic(a) - kinetic(b))) / E0 < 0.02, `${imp.energy} vs ${E0 - kinetic(a) - kinetic(b)}`);
  assert.ok(Math.abs(imp.closing - 16) < 1e-6);
});

test('an off-centre T-bone spins the struck car and shoves it sideways', () => {
  // a drives up +Z into b's left flank near b's tail; b faces +X (its left is -Z, facing a)
  const b = makeBody(1, 0, 0, Math.PI / 2), a = makeBody(0, -1.6, -0.92 - 2.69, 0);
  a.vz = 10;
  const M = boxContact(a, b)!;
  assert.ok(M, 'contact');
  resolve(a, b, M);
  assert.ok(b.vz > 2, `b shoved along a's travel (${b.vz})`);
  assert.ok(Math.abs(b.w) > 0.3, `b spins (${b.w})`);
  // hit behind its centre from the -Z side: the tail goes +Z, the nose swings toward -Z, i.e. yaw grows (forward turns from +X toward -Z... yaw > pi/2)
  assert.ok(b.w > 0, 'the tail is pushed away, the car rotates about its centre the right way');
  assert.ok(a.vz < 10 && a.vz > 0, 'the striker keeps going, slower');
  // a centred hit does not spin it
  const b2 = makeBody(1, 0, 0, Math.PI / 2), a2 = makeBody(0, 0, -0.92 - 2.69, 0);
  a2.vz = 10; resolve(a2, b2, boxContact(a2, b2)!);
  assert.ok(Math.abs(b2.w) < 0.05, `centred: ${b2.w}`);
});

test('friction at the contact: a glancing scrape drags the struck car along, capped by mu * normal impulse', () => {
  const a = makeBody(0, 0, 0, 0), b = makeBody(1, 1.83, 0.5, 0);
  a.vx = 1.5; a.vz = 12;                                                         // closing sideways slowly while sliding past fast
  const imp = resolve(a, b, boxContact(a, b)!)!;
  assert.ok(imp.jt <= 0.45 * imp.jn + 1e-6, 'Coulomb cap');
  assert.ok(b.vz > 0.05, `dragged forward (${b.vz})`);
});

test('a hard side hit lifts and leans the struck car, then the suspension settles it', () => {
  const b = makeBody(1, 0, 0, Math.PI / 2), a = makeBody(0, 0, -0.92 - 2.69 + 0.02, 0);
  a.vz = 14;
  for (let k = 0; k < 120; k++) stepBodies([a, b], 1 / 120, null);
  const peakSeen = { roll: 0 };
  const b2 = makeBody(1, 0, 0, Math.PI / 2), a2 = makeBody(0, 0, -0.92 - 2.69 + 0.02, 0);
  a2.vz = 14;
  for (let k = 0; k < 600; k++) { stepBodies([a2, b2], 1 / 120, null); peakSeen.roll = Math.max(peakSeen.roll, Math.abs(b2.roll)); }
  assert.ok(peakSeen.roll > 0.004, `it leans (${peakSeen.roll})`);
  assert.ok(Math.abs(b2.roll) < 0.02 && b2.heave < 0.01, 'and settles back on its wheels');
  assert.ok(Math.hypot(b2.vx, b2.vz) < Math.hypot(b.vx, b.vz) + 1, 'the tyres scrub its slide off');
});

test('Campbell crush: more energy folds deeper with diminishing returns; nose stiffer than door; capped', () => {
  const c1 = campbellCrush(15000, 1.5, 'front'), c2 = campbellCrush(60000, 1.5, 'front');
  assert.ok(c1 > 0.05 && c1 < 0.2, `15 kJ nose ${c1}`);
  assert.ok(c2 > c1 && c2 < c1 * 4, `4x energy, less than 4x crush: ${c2}`);
  assert.ok(campbellCrush(15000, 1.2, 'left') > campbellCrush(15000, 1.2, 'front'), 'a door folds further than a nose');
  assert.equal(campbellCrush(1e9, 1.5, 'front'), 0.85);
  assert.ok(Math.abs(campbellEnergy(c1, 1.5, 'front') - 15000) < 1, 'energy and crush invert');
  assert.equal(zoneOf(0, 1), 'front'); assert.equal(zoneOf(1, 0.2), 'left'); assert.equal(zoneOf(-1, -0.3), 'right'); assert.equal(zoneOf(0.5, -1), 'rear');
});

test('the crush plane folds the struck face back to the plane, leaves deeper metal alone, and is cumulative', () => {
  // a grid of vertices on a nose face (z = 2.7) plus a row deeper inside (z = 1.5)
  const pts: number[] = [];
  for (let x = -0.9; x <= 0.9001; x += 0.1) for (let y = 0.2; y <= 1.0001; y += 0.1) { pts.push(x, y, 2.7); pts.push(x, y, 1.5); }
  const pos = Float32Array.from(pts);
  const args = { px: 0, py: 0.55, pz: 2.7, dx: 0, dy: 0, dz: -1, depth: 0.2, radius: 0.6, buckle: 0 };
  const moved = crushPlane(pos, args);
  assert.ok(moved > 10, `${moved} moved`);
  let centre = 0, edgeMax = 0;
  for (let o = 0; o < pos.length; o += 3) {
    const x = pos[o], y = pos[o + 1], z = pos[o + 2], deep = Math.abs(pts[o + 2] - 1.5) < 1e-6;
    if (deep) { assert.equal(z, pts[o + 2], 'deep vertices untouched'); continue; }
    const r2 = x * x + ((y - 0.55) * 1.3) ** 2;
    const D = r2 < 0.36 ? 0.2 * (1 - r2 / 0.36) ** 2 : 0;
    assert.ok(Math.abs((2.7 - z) - D) < 2e-4, `on the plane at r2=${r2.toFixed(3)}: ${(2.7 - z).toFixed(4)} vs ${D.toFixed(4)}`);
    if (Math.abs(x) < 1e-6 && Math.abs(y - 0.6) < 0.051) centre = 2.7 - z;
    if (Math.abs(x) > 0.75) edgeMax = Math.max(edgeMax, 2.7 - z);
  }
  assert.ok(centre > 0.15, `the middle folds ~0.2 m (${centre})`);
  assert.equal(edgeMax, 0, 'outside the patch nothing moves');
  // a second, deeper hit at the same spot pushes further; the same depth again changes nothing
  const before = Float32Array.from(pos);
  assert.equal(crushPlane(pos, args), 0, 'idempotent at the same depth');
  assert.deepEqual(pos, before);
  crushPlane(pos, { ...args, depth: 0.35 });
  assert.ok(pos[pts.findIndex((_, i) => i % 3 === 0 && Math.abs(pts[i]) < 1e-6 && Math.abs(pts[i + 1] - 0.6) < 0.051 && pts[i + 2] === 2.7) + 2] < 2.7 - 0.3, 'deeper');
});

test('mesh split: each triangle goes to the region holding its centroid', () => {
  // two quads: one on the bumper (z 2.6), one on the roof
  const pos = [-0.5, 0.4, 2.6, 0.5, 0.4, 2.6, 0.5, 0.7, 2.6, -0.5, 0.7, 2.6, -0.5, 1.5, 0, 0.5, 1.5, 0, 0.5, 1.5, 0.5, -0.5, 1.5, 0.5];
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const s = splitByRegions(pos, idx, DERBY_PARTS.map((p) => p.region));
  assert.equal(s.body.length, 6, 'the roof stays');
  assert.equal(s.parts[0].tris, 2, 'the bumper splits off');
  assert.deepEqual(Array.from(s.parts[0].src), [0, 1, 2, 3]);
  assert.deepEqual(Array.from(s.parts[0].index), [0, 1, 2, 0, 2, 3]);
  assert.ok(Math.abs(s.parts[0].pos[2] - 2.6) < 1e-6);
});

test('the crush ledger bends panels with the crush and tears them off', () => {
  const L = new CrushLedger();
  const hood = L.parts.find((p) => p.spec.name === 'hood')!, bumper = L.parts.find((p) => p.spec.name === 'bumperF')!;
  const r1 = L.add('front', 20000, 1.5);
  assert.ok(r1.added > 0 && hood.attached && hood.bend !== 0, 'a hit bends the hood');
  let torn = 0;
  for (let k = 0; k < 12; k++) torn += L.add('front', 40000, 1.5).torn.length;
  assert.ok(!bumper.attached && !hood.attached && torn >= 2, 'enough hits tear the bumper and the hood off');
  assert.ok(L.crush.front <= 0.85 && L.total() > 0.2);
  assert.ok(L.parts.find((p) => p.spec.name === 'trunk')!.attached, 'the trunk is untouched by nose hits');
});

test('shrapnel flies, bounces, settles flat and never goes through the floor, the wall or a car', () => {
  const S = new Shrapnel(120, 3);
  const car = makeBody(0, 3, 0, 0);
  const wall = (x: number): { d: number; nx: number; nz: number } => ({ d: x - 8, nx: -1, nz: 0 });     // a barrier at x = 8
  const n = S.burst(0, 0.7, 0, 1, 0, 0, 0, 14, [0xff0000, 0x0000ff]);
  assert.ok(n > 15, `${n} pieces`);
  S.spawn({ kind: Kind.Part, x: 0, y: 1, z: 0, vx: 2, vy: 3, vz: 0, size: 1.4, mass: 18, color: 0xff0000 }, 5);
  let maxY = 0;
  for (let k = 0; k < 120 * 8; k++) {
    S.step(1 / 120, () => 0, wall, 1.3, [car]);
    for (let i = 0; i < S.n; i++) {
      maxY = Math.max(maxY, S.py[i]);
      assert.ok(S.py[i] >= -1e-3, 'above the floor');
      if (S.py[i] < 1.2) assert.ok(S.px[i] <= 8 + 1e-3, 'inside the barrier');
      const dx = S.px[i] - car.x, dz = S.pz[i] - car.z;
      if (S.py[i] < 1.3) assert.ok(!(Math.abs(dx) < 0.92 - 0.01 && Math.abs(dz) < 2.7 - 0.01), 'not inside the car');
    }
  }
  assert.ok(maxY > 1.2, 'pieces fly up');
  assert.equal(S.awake(), 0, 'everything settles within 8 s');
  const part = Array.from({ length: S.n }, (_, i) => i).find((i) => S.tag[i] === 5)!;
  assert.ok(Math.abs(Math.sin(S.rx[part])) < 1e-6 && Math.abs(Math.sin(S.rz[part])) < 1e-6, 'the panel lies flat');
});

test('shrapnel and the physics derby are deterministic from the seed', () => {
  const run = (): string => {
    const g = new DerbyGame({ cx: 0, cz: 0, rot: 0.3, hw: 52, hd: 33, r: 14 }, 7, 9, 600, { shards: 160 });
    const me = g.player;
    for (let t = 0; t < 20; t += 1 / 50) g.step(1 / 50, { x: me.x, z: me.z, yaw: me.yaw, v: 0 });
    const S = g.phys!.shrapnel;
    return JSON.stringify([g.cars.map((c) => [c.x.toFixed(4), c.z.toFixed(4), c.hp.toFixed(3)]), S.n, Array.from(S.px.slice(0, S.n)).map((v) => v.toFixed(3))]);
  };
  assert.equal(run(), run());
});

test('a physics derby: cars charge, trade hits, crush, shed panels and throw shrapnel; nobody leaves the bowl', () => {
  const g = new DerbyGame({ cx: 100, cz: -50, rot: 0.4, hw: 52, hd: 33, r: 14 }, 7, 42, 400, { shards: 200 });
  const me = g.player;
  let hits = 0, hard = 0, torn = 0, shards = 0, spins = 0;
  for (let t = 0; t < 400 && !g.over; t += 1 / 30) {
    for (const h of g.step(1 / 30, { x: me.x, z: me.z, yaw: me.yaw, v: 0 })) { hits++; if (h.severity > 6) hard++; }
    me.hp = 100;                                                               // the parked player is the target of the show: keep it in so the AI fight it out
    for (const e of g.phys!.drain()) torn += e.torn.length;
    shards = Math.max(shards, g.phys!.shrapnel.n);
    for (const b of g.phys!.bodies) if (Math.abs(b.w) > 1.5) spins++;
    for (const c of g.cars) { const w = g.wallPen(c.x, c.z, 0); assert.ok(w.d < 0.5, `car ${c.id} inside the bowl (${w.d})`); }
  }
  assert.ok(g.over && g.result, 'the derby ends');
  assert.ok(hits > 20 && hard > 5, `${hits} hits, ${hard} hard`);
  assert.ok(torn >= 3, `${torn} panels torn off`);
  assert.ok(shards > 40, `${shards} shards`);
  assert.ok(spins > 0, 'hits spin cars');
  assert.ok(g.phys!.ledgers.some((L) => L.crush.front > 0.2), 'noses fold');
  assert.ok(g.cars.filter((c) => !c.player && !c.alive).length >= 3, 'cars go out');
});

test('the player car is an external body: a rival hitting it pushes it back through playerOut', () => {
  const g = new DerbyGame({ cx: 0, cz: 0, rot: 0, hw: 52, hd: 33, r: 14 }, 1, 3, 100, {});
  const me = g.player, ai = g.cars[1];
  // put the AI right behind the player, driving at it
  const P = g.phys!;
  me.x = 0; me.z = 0; me.yaw = Math.PI / 2;
  P.bodies[1].x = -1.5; P.bodies[1].z = -3.6; P.bodies[1].yaw = 0; P.bodies[1].vz = 12; ai.x = -1.5; ai.z = -3.6; ai.yaw = 0;
  let out = null;
  for (let k = 0; k < 10 && !out; k++) { g.step(1 / 60, { x: 0, z: 0, yaw: Math.PI / 2, v: 0, vx: 0, vz: 0, w: 0 }); out = g.playerOut; }
  assert.ok(out, 'contact reported');
  assert.ok(out!.vz > 1, `pushed along the hit (${out!.vz})`);
  assert.ok(Math.abs(out!.w) > 0.1, `and spun (${out!.w})`);
});
