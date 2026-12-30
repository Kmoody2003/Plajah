// How quickly and how evenly the car answers its driver, in every driving model and at every frame rate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRIVE_PRESETS, stepCarDynamics } from '../src/vehicleDynamics';
import { createCarState, heldFilter, stepCarPhysics, type CarInput, type CarState } from '../src/physics';
import { CARS } from '../src/manufacturers';

const spec = CARS.kestrel, flat = () => 0, road = () => 'asphalt' as const;
type Mode = 'classic' | 'arcade' | 'simulation';
const MODES: Mode[] = ['classic', 'arcade', 'simulation'];
const step = (s: CarState, i: CarInput, dt: number, m: Mode): void => {
  if (m === 'classic') stepCarPhysics(s, spec, i, dt, flat, road, []); else stepCarDynamics(s, spec, i, dt, flat, road, [], DRIVE_PRESETS[m]);
};
const rolling = (kmh: number, m: Mode): CarState => {
  const s = createCarState(0, 0, 0, 0); s.vel.z = kmh / 3.6;
  for (let k = 0; k < 30; k++) step(s, { throttle: 0.3, brake: 0, steer: 0, handbrake: false }, 1 / 60, m);
  return s;
};
const pad = (o: Partial<CarInput>): CarInput => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, analogSteer: true, analogPedals: true, steerSens: 1, ...o });
const slide = (s: CarState): number => { const h = Math.atan2(s.vel.x, s.vel.z) - s.yaw; return Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) * 57.3; };

test('the front wheels follow the stick within 50 ms', () => {
  for (const m of MODES) for (const kmh of [60, 130, 200]) {
    const s = rolling(kmh, m), a: number[] = [];
    for (let k = 0; k < 24; k++) { step(s, pad({ throttle: 0.2, steer: 1 }), 1 / 60, m); a.push(Math.abs(s.steerAngle)); }
    const at = (a.findIndex((x) => x > 0.8 * Math.max(...a)) + 1) / 60;
    assert.ok(at <= 0.0501, `${m} ${kmh}: ${at}`);
  }
});

test('the same half second of steering and braking ends in the same place at 30, 60 and 120 fps', () => {
  for (const m of MODES) for (const analog of [true, false]) {
    const yaw = [30, 60, 120].map((fps) => { const s = rolling(120, m); for (let k = 0; k < fps / 2; k++) step(s, pad({ steer: 0.95, brake: 0.4, analogSteer: analog, analogPedals: analog }), 1 / fps, m); return s.yaw; });
    assert.ok(Math.max(...yaw) - Math.min(...yaw) < 0.035, `${m} ${analog}: ${yaw}`);
  }
});

test('a key pressed late in a long frame counts from when it went down', () => {
  // 25 ms of key at the end of a 50 ms frame turns the wheel as far as 25 ms of key in short frames
  let short = 0; for (let k = 0; k < 5; k++) short = heldFilter(short, 1, 34, 34, 0.005);
  assert.ok(Math.abs(heldFilter(0, 1, 34, 34, 0.05, 0.5) - short) < 1e-6);
  for (const m of ['arcade', 'simulation'] as const) {
    const a = rolling(100, m), b = rolling(100, m);
    step(a, { ...pad({ steer: 1, analogSteer: false }), steerHeld: 0.5 }, 1 / 30, m);
    step(b, { ...pad({ steer: 0.5, analogSteer: false }) }, 1 / 30, m);                 // what the game used to send
    assert.ok(a.steerAngle > 0 && a.steerAngle !== b.steerAngle);
  }
});

test('half the stick is about half the corner, and the tail stays in line', () => {
  for (const m of ['arcade', 'simulation'] as const) for (const kmh of [80, 130, 180]) {
    const rate = (st: number, brake = 0): [number, number] => { const s = rolling(kmh, m); let sl = 0, r = 0; for (let k = 0; k < 60; k++) { step(s, pad({ throttle: brake ? 0 : 0.3, brake, steer: st }), 1 / 60, m); sl = Math.max(sl, slide(s)); if (k === 24) r = Math.abs(s.angularVel); } return [r, sl]; };
    const [full, slFull] = rate(1), [half] = rate(0.5), [, slBrake] = rate(0.8, 0.8);
    assert.ok(half / full > 0.4 && half / full < 0.75, `${m} ${kmh}: half ${half} full ${full}`);
    assert.ok(slFull < 10 && slBrake < 12, `${m} ${kmh}: slides ${slFull} ${slBrake}`);
  }
});

test('the brake pedal is even: every tenth of the pedal adds braking', () => {
  for (const m of MODES) {
    const g = [0.2, 0.4, 0.6, 0.8].map((b) => { const s = rolling(140, m), v = s.speedMps; for (let k = 0; k < 24; k++) step(s, pad({ brake: b }), 1 / 60, m); return v - s.speedMps; });
    for (let i = 1; i < g.length; i++) assert.ok(g[i] - g[i - 1] > 0.1 * g[3], `${m}: ${g}`);
  }
});

test('the handbrake still throws the car into a drift that power holds', () => {
  const s = rolling(90, 'arcade'); let held = 0;
  for (let k = 0; k < 25; k++) step(s, pad({ throttle: 0.6, steer: 1, handbrake: true }), 1 / 60, 'arcade');
  for (let k = 0; k < 40; k++) { step(s, pad({ throttle: 1, steer: 0.4 }), 1 / 60, 'arcade'); if (slide(s) > 10) held++; }
  assert.ok(held > 20, `drift held for ${held} frames`);
});

test('arcade brakes into a corner about as surely as classic, and stops turning when the stick is let go', () => {
  const into = (m: Mode, kmh: number, st: number): [number, number, number] => {
    const s = rolling(kmh, m), v0 = s.speedMps; let sl = 0;
    for (let k = 0; k < 60; k++) { step(s, pad({ brake: Math.min(1, (k + 1) / 6), steer: k < 6 ? 0 : st }), 1 / 60, m); if (s.speedMps > 10) sl = Math.max(sl, slide(s)); }
    return [v0 - s.speedMps, Math.abs(s.pos.x), sl];
  };
  for (const kmh of [80, 120, 200]) for (const st of [0.6, 1]) {
    const [vc, xc] = into('classic', kmh, st), [va, xa, sl] = into('arcade', kmh, st);
    assert.ok(va > 0.78 * vc, `${kmh} ${st}: loses ${va} against ${vc} m/s`);
    assert.ok(xa > 0.85 * xc && sl < 7, `${kmh} ${st}: moves ${xa} against ${xc} m, slides ${sl}`);
  }
  for (const kmh of [60, 120, 200]) {
    const s = rolling(kmh, 'arcade'); for (let k = 0; k < 48; k++) step(s, pad({ throttle: 0.35, steer: 1 }), 1 / 60, 'arcade');
    const full = s.angularVel; for (let k = 0; k < 24; k++) step(s, pad({ throttle: 0.35 }), 1 / 60, 'arcade');
    assert.ok(Math.abs(s.angularVel / full) < 0.1, `${kmh}: still turning at ${s.angularVel / full} of the corner after 0.4 s`);
  }
});
