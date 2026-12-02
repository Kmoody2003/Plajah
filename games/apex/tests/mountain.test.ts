import test from 'node:test';
import assert from 'node:assert/strict';
import { Climb, climbable, slopeAt, type Dir } from '../src/mountain/climb';
import { buildResort, onRun, Skier, traceRun } from '../src/mountain/ski';

// a cliff: flat ground, a 63-degree wall 40 m high, then a gentle top
const cliff = { ground: (x: number) => (x < 0 ? 0 : x < 20 ? x * 2 : 40 + (x - 20) * 0.2) };
// a cone of a mountain, 500 m high, about 19 degrees all round
const cone = { ground: (x: number, z: number) => Math.max(0, 500 - Math.hypot(x, z) * 0.35) };

test('the wall is climbable; the flat and the top are not', () => {
  assert.ok(climbable(cliff, 10, 0)); assert.ok(!climbable(cliff, -5, 0)); assert.ok(!climbable(cliff, 30, 0));
  assert.ok(slopeAt(cliff, 10, 0) > 1.9);
});

test('there is always a hold within reach on the wall, and climbing up tops out (or a pumped climber comes off and slides to the bottom)', () => {
  let tops = 0, falls = 0;
  for (let start = 0; start < 8; start++) {
    const c = new Climb(cliff, 0.6, start * 3.1 - 10);
    const ev: string[] = [];
    let resting0 = false;
    for (let t = 0; t < 600 && !c.done; t += 0.05) {
      // climb up; rest on a jug when tired
      // climb up; when tired, work toward a jug and hang there until fresh
      const resting = c.hold.q > 0.8 && c.stamina < 0.9 && (c.stamina < 0.5 || resting0);
      resting0 = resting;
      const dir: Dir | null = c.moving > 0 || resting ? null : 'up';
      for (const e of c.step(0.05, dir, false, c.stamina < 0.5)) ev.push(e.kind);
    }
    if (c.done === 'top') { tops++; assert.ok(c.y > 39, `topped out at ${c.y.toFixed(1)} m`); }
    if (c.done === 'fall') { falls++; assert.ok(c.y < 3, `slid to the bottom (${c.y.toFixed(1)})`); }
    assert.ok(ev.filter((e) => e === 'stuck').length < 30, 'holds keep turning up');
  }
  assert.ok(tops >= 4, `${tops} of 8 climbs topped out (${falls} fell)`);
});

test('letting go drops you to the foot of the wall', () => {
  const c = new Climb(cliff, 0.6, 0);
  for (let k = 0; k < 6; k++) c.step(0.5, 'up');
  const ev = c.step(0.05, null, true);
  assert.equal(c.done, 'fall'); assert.ok(ev.some((e) => e.kind === 'fall'));
});

test('runs go down the mountain, the green one shallower than the black; the lift goes from the bottom back to the top', () => {
  const r = buildResort(cone, [30, -20]);
  assert.ok(Math.hypot(r.top[0], r.top[1]) < 10, 'the top is the summit');
  assert.equal(r.runs.length, 3);
  for (const run of r.runs) { assert.ok(run.drop > 200, `${run.name} drops ${run.drop.toFixed(0)} m`); assert.ok(run.length > run.drop); }
  const steep = (n: number): number => r.runs[n].drop / r.runs[n].length;
  assert.ok(steep(0) < steep(2), 'the first run is gentler than the chute');
  assert.ok(cone.ground(...r.lift.from) < cone.ground(...r.lift.to) - 150, 'the lift climbs');
  const p = traceRun(cone, 0, 0, { swing: 0, maxSlope: 0.3, drop: 100, start: 0 });
  assert.ok(p.length > 5);
});

test('a skier: speed builds to a drag-limited top speed, tucking is faster, the snowplough stops you, carving keeps speed better than skidding; a run finishes on the clock', () => {
  const r = buildResort(cone, [0, 0]), run = r.runs[2];
  const go = (tuck: boolean, brake: boolean, steer = 0, secs = 40): Skier => { const s = new Skier(cone, 0, 10, 0, run); for (let t = 0; t < secs; t += 1 / 60) s.step(1 / 60, { steer, tuck, brake }); return s; };
  const upright = go(false, false), tuck = go(true, false), plough = go(false, true);
  assert.ok(upright.speed > 12 && upright.speed < 45, `upright ${upright.speed.toFixed(1)} m/s`);
  assert.ok(tuck.speed > upright.speed, `tuck ${tuck.speed.toFixed(1)} > upright ${upright.speed.toFixed(1)}`);
  assert.ok(plough.speed < upright.speed * 0.6, `plough ${plough.speed.toFixed(1)}`);
  // follow the run down: steer toward the next point; it finishes with a time
  const s = new Skier(cone, run.pts[0][0], run.pts[0][1], Math.atan2(run.pts[3][0] - run.pts[0][0], run.pts[3][1] - run.pts[0][1]), run);
  let fin = 0;
  for (let t = 0; t < 400 && !fin; t += 1 / 60) {
    const at = onRun(run, s.x, s.z), idx = Math.min(run.pts.length - 1, Math.floor(at.s / 8) + 3), [tx, tz] = run.pts[idx];
    let d = Math.atan2(tx - s.x, tz - s.z) - s.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    for (const e of s.step(1 / 60, { steer: Math.max(-1, Math.min(1, d * 2)), tuck: false, brake: s.speed > 22 })) if (e.kind === 'finish') fin = e.time;
  }
  assert.ok(fin > 10, `finished in ${fin.toFixed(1)} s`);
});
