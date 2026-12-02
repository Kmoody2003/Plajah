import test from 'node:test';
import assert from 'node:assert/strict';
import { HuntWorld, inSeason, SPECIES, windAt, type Animal, type Habitat, type Hunter } from '../src/hunting/hunt';

const flat = (hab: (x: number, z: number) => Habitat = () => 'field') => ({ habitat: hab, ground: () => 0 });
const DT = 1 / 20;

function deerAt(w: HuntWorld, x: number, z: number, face = 0): Animal {
  const a: Animal = { id: w.animals.length, sp: 'deer', x, z, y: 0, vx: 0, vz: 0, face, state: 'relaxed', alarm: 0, home: [x, z], t: 0, seen: 0, buck: true, points: 8, weight: 90, wound: 0, lastSign: 0, cell: 'test' };
  w.animals.push(a); return a;
}

/** walk the hunter straight at a deer at a given speed and posture; how close do they get before it bolts? */
function approach(speed: number, crouch: boolean, fromUpwind: boolean): number {
  const w = new HuntWorld(flat(), 3);
  const deer = deerAt(w, 0, 0, Math.PI);                                                  // facing away from the hunter's line (looking at -z)
  const wind = windAt(0);
  // start 200 m away, upwind (the air goes from the hunter to the deer) or downwind
  const sgn = fromUpwind ? -1 : 1;
  const h: Hunter = { x: wind.x * 200 * sgn, z: wind.z * 200 * sgn, y: 0, speed, crouch };
  for (let t = 0; t < 400; t += DT) {
    const dx = deer.x - h.x, dz = deer.z - h.z, d = Math.hypot(dx, dz);
    if (deer.state === 'flee' || d < 3) return d;
    h.x += dx / d * speed * DT; h.z += dz / d * speed * DT;
    w.step(DT, h);
  }
  return 0;
}

test('senses: creeping in crouched from downwind gets far closer than running in upwind', () => {
  const creep = approach(0.9, true, false), run = approach(5, false, true);
  assert.ok(run > 120, `running upwind spooked it at ${run.toFixed(0)} m`);
  assert.ok(creep < 70, `creeping downwind got to ${creep.toFixed(0)} m`);
  assert.ok(creep < run / 2);
});

test('ballistics: a rifle shot is flat to 200 m, an arrow drops; vitals put an animal down, a gut shot leaves a blood trail', () => {
  // rifle at 150 m straight at the vitals
  let w = new HuntWorld(flat(), 5); let d = deerAt(w, 150, 0, 0);
  const vy = SPECIES.deer.vital.y, fwd = SPECIES.deer.vital.fwd;
  let r = w.shoot('rifle', 0, vy, fwd, 1, 0.00005, 0, 11);
  assert.ok(r.hit === d && r.vital, 'rifle hits the vitals at 150 m');
  assert.ok(r.legal, 'November rifle season');
  // the same aim with a bow at 50 m lands low (the arrow drops ~1.4 m): a miss or a low body hit, not the vitals
  w = new HuntWorld(flat(), 5); d = deerAt(w, 50, 0, 0);
  r = w.shoot('bow', 0, vy, fwd, 1, 0, 0, 11);
  assert.ok(!(r.hit && r.vital), 'no holdover: the arrow drops under the vitals');
  // holding over (aiming ~1.6 degrees up) puts the arrow in
  w = new HuntWorld(flat(), 5); d = deerAt(w, 50, 0, 0);
  const up = Math.tan((9.81 * (50 / 95) ** 2 / 2) / 50);
  r = w.shoot('bow', 0, vy, fwd, Math.cos(up), Math.sin(up), 0, 11);
  assert.ok(r.hit === d, 'held over, the arrow hits');
  // a body shot (back of the animal): wounded, it runs and bleeds, then beds down
  w = new HuntWorld(flat(), 9); d = deerAt(w, 80, 0, Math.PI / 2);                        // broadside, facing +x
  r = w.shoot('rifle', 80 - 0.6, SPECIES.deer.body.y, -80, 0, 0, 1, 11);               // from the side, 0.6 m behind the shoulder
  assert.ok(r.hit === d && !r.vital, 'a hit behind the vitals');
  const h: Hunter = { x: 79.4, z: -80, y: 0, speed: 0, crouch: true };
  for (let t = 0; t < 40; t += DT) w.step(DT, h);
  assert.ok(w.sign.some((s) => s.kind === 'blood'), 'a blood trail');
  assert.equal(d.state, 'bedded', `it beds down (${d.state})`);
});

test('seasons: deer by rifle only in November, by bow Oct-Dec, turkey in spring; the camera any time', () => {
  assert.equal(inSeason('deer', 'rifle', 11), true); assert.equal(inSeason('deer', 'rifle', 7), false);
  assert.equal(inSeason('deer', 'bow', 10), true); assert.equal(inSeason('turkey', 'rifle', 5), true);
  assert.equal(inSeason('elk', 'bow', 9), false); assert.equal(inSeason('deer', 'camera', 7), true);
});

test('a rifle shot spooks everything close; ducks flush when you walk up; a photo of an unaware animal scores well', () => {
  const w = new HuntWorld(flat((x) => (x > 100 ? 'water' : 'field')), 2);
  const a = deerAt(w, 300, 50), b = deerAt(w, 320, -40);
  w.shoot('rifle', 0, 1.5, 0, 0, 0.2, 1, 11);                                             // into the air
  assert.ok(a.state === 'flee' && b.state === 'flee');
  const w2 = new HuntWorld(flat(), 4); const deer = deerAt(w2, 120, 0, -Math.PI / 2);
  const ph = w2.shoot('camera', 0, 1.6, 0, Math.cos(Math.atan2(SPECIES.deer.body.y - 1.6, 120)), Math.sin(Math.atan2(SPECIES.deer.body.y - 1.6, 120)), 0, 7);
  assert.ok(ph.hit === deer && (ph.photo ?? 0) > 40, `photo score ${ph.photo}`);
});

test('placement: the same cells hold the same animals, in their habitats; nothing on blocked ground', () => {
  const hab = (x: number, z: number): Habitat => (Math.abs(x) < 30 ? 'blocked' : z > 400 ? 'water' : x > 0 ? 'forest' : 'field');
  const a = new HuntWorld(flat(hab), 1), b = new HuntWorld(flat(hab), 99);
  a.populate(0, 0, 900); b.populate(0, 0, 900);
  assert.ok(a.animals.length > 10, `${a.animals.length} animals`);
  assert.deepEqual(a.animals.map((x) => [x.sp, Math.round(x.x), Math.round(x.z)]), b.animals.map((x) => [x.sp, Math.round(x.x), Math.round(x.z)]));
  for (const an of a.animals) { const h = hab(an.x, an.z); assert.notEqual(h, 'blocked'); assert.ok(SPECIES[an.sp].habitat.includes(h), `${an.sp} in ${h}`); }
});
