// Apex water physics (waterPhysics.ts): a car meeting water — the drag of wading, the flank drag of a slide, floating and sinking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApexWater, APEX_WATER_LEVEL } from '../src/waterPhysics';

const bed = (d: number) => new ApexWater({ terrain: () => APEX_WATER_LEVEL - d, ground: () => APEX_WATER_LEVEL - d, webgpu: false });
const car = (vx: number, vz: number) => ({ x: 0, y: -5, z: 0, yaw: 0, vel: { x: vx, z: vz }, throttle: 0, brake: 0, airborne: false });

test('dry ground: the water does nothing', () => {
  const w = new ApexWater({ terrain: () => 5, ground: () => 5, webgpu: false });
  const c = car(0, 20); c.y = 5;
  const o = w.carStep(1 / 60, c);
  assert.equal(o.depth, 0); assert.equal(c.vel.z, 20);
});

test('wading: deeper water holds the car harder', () => {
  const lose = (d: number) => { const w = bed(d), c = car(0, 20); c.y = APEX_WATER_LEVEL - d; for (let i = 0; i < 30; i++) w.carStep(1 / 60, c); return 20 - c.vel.z; };
  const shallow = lose(0.15), deep = lose(0.6);
  assert.ok(shallow > 0.5, `a ford slows the car (${shallow})`);
  assert.ok(deep > shallow * 1.4, `deeper is much slower going (${deep} vs ${shallow})`);
});

test('a slide through water is scrubbed off faster than forward speed', () => {
  const w = bed(0.4), c = car(10, 10); c.y = APEX_WATER_LEVEL - 0.4;
  for (let i = 0; i < 20; i++) w.carStep(1 / 60, c);
  assert.ok(Math.abs(c.vel.x) < Math.abs(c.vel.z) * 0.8, `sideways ${c.vel.x.toFixed(2)} vs forward ${c.vel.z.toFixed(2)}`);
});

test('deep water floats the car, then it sinks and is put back', () => {
  const w = bed(3), c = car(0, 2); c.y = APEX_WATER_LEVEL - 3;
  let floated = 0, sunk = false;
  for (let i = 0; i < 60 * 12 && !sunk; i++) { const o = w.carStep(1 / 60, c); floated = Math.max(floated, o.float); sunk = o.sunk; }
  assert.ok(floated > 0.9, `afloat (${floated})`);
  assert.ok(sunk, 'sinks within the sink time');
});
