// Apex physics, step 1: the test-track baseline of today's car physics (src/physics.ts), before anything changes.
// Every car in the garage drives the same standard tests on a flat, endless asphalt pad, headless, at a fixed step:
//   straight line: 0-100, 0-200, quarter mile, top speed   braking: 100-0, 200-0, peak g
//   cornering: steady-state lateral g at 60/100/150 km/h, sideslip   transient: step-steer yaw response, lift-off, power-on, handbrake
//   step-rate dependence (the same car at 30/60/120/240 Hz) and the cost of one physics step.
// It only measures. The numbers become the "before" column that the new tyre/suspension model is judged against.
//
//   npx tsx games/apex/tools/physicsBaseline.ts [--cars kestrel,aurelia] [--hz 60] [--out docs/apex-elohim]
import fs from 'node:fs';
import path from 'node:path';
import { createCarState, setWorldBounds, stepCarPhysics, type CarInput, type CarState } from '../src/physics';
import { DRIVE_PRESETS, NO_ASSISTS, SIM_ASSISTS, stepCarDynamics, type DynAssists } from '../src/vehicleDynamics';
import { CAR_DEFS, classFor, stockSpec, type CarDef } from '../src/garage/catalog';
import { ratings } from '../src/garage/build';
import type { CarSpec } from '../src/manufacturers';

const args = process.argv.slice(2);
const flag = (n: string, d?: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const HZ = Number(flag('hz', '60'));
const OUT = path.resolve(flag('out', 'docs/apex-elohim')!);
const only = flag('cars')?.split(',');
const MODEL = flag('model', 'arcade') as 'arcade' | 'sim';
// --preset arcade|simulation (the in-game driving models) or --assists on|off (step 2's ABS+TCS+steer limit, or nothing)
const PRESET = flag('preset') as keyof typeof DRIVE_PRESETS | undefined;
const ASSISTS: DynAssists = PRESET ? DRIVE_PRESETS[PRESET] : flag('assists', 'on') === 'off' ? NO_ASSISTS : SIM_ASSISTS;
const LABEL = PRESET ?? (ASSISTS === NO_ASSISTS ? 'assists off' : 'assists on');
const FILE = flag('file', MODEL === 'arcade' ? 'physics-baseline.json' : PRESET ? `physics-${PRESET}.json` : `physics-sim${ASSISTS === NO_ASSISTS ? '-noassist' : ''}.json`)!;
setWorldBounds(-1e7, 1e7, -1e7, 1e7);

const KMH = 1 / 3.6;
const G = 9.81;
const flat = (): number => 0;
const asphalt = (): 'asphalt' => 'asphalt';
const NONE: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
type Ctl = (s: CarState, t: number) => CarInput;

function fresh(spec: CarSpec, dt: number): CarState {
  const s = createCarState(0, 0, 0, Math.PI / 2);
  for (let t = 0; t < 1; t += dt) step(s, spec, NONE, dt);   // settle on the springs
  return s;
}
function step(s: CarState, spec: CarSpec, i: CarInput, dt: number): void {
  if (MODEL === 'sim') stepCarDynamics(s, spec, i, dt, flat, asphalt, [], ASSISTS);
  else stepCarPhysics(s, spec, i, dt, flat, asphalt, []);
}
const yawRate = (s: CarState): number => s.angularVel;
const sideslipDeg = (s: CarState): number => (s.speedMps > 3 ? (Math.atan2(s.lateralSpeed, Math.abs(s.forwardSpeed)) * 180) / Math.PI : 0);

/** throttle/brake PI that holds a speed (the steering is the test's) */
function cruise(target: number): (s: CarState, dt: number) => { throttle: number; brake: number } {
  let integ = 0;
  return (s, dt) => {
    const e = target - s.forwardSpeed;
    integ = Math.max(-2, Math.min(4, integ + e * dt));
    const u = e * 0.6 + integ * 0.4;
    return { throttle: Math.max(0, Math.min(1, u)), brake: Math.max(0, Math.min(1, -u * 0.5 - 0.1)) };
  };
}

/** drive flat out from rest to a speed (or until the time runs out) */
function runUp(spec: CarSpec, dt: number, to: number, maxT = 90): { s: CarState; t: number } {
  const s = fresh(spec, dt);
  let t = 0;
  while (s.forwardSpeed < to && t < maxT) { step(s, spec, { ...NONE, throttle: 1 }, dt); t += dt; }
  return { s, t };
}

function straight(spec: CarSpec, dt: number) {
  const s = fresh(spec, dt);
  let t = 0, dist = 0, t100: number | null = null, t200: number | null = null, qmT: number | null = null, qmV = 0;
  const hist: number[] = [];
  while (t < 150) {
    step(s, spec, { ...NONE, throttle: 1 }, dt); t += dt; dist += s.forwardSpeed * dt;
    if (t100 === null && s.forwardSpeed >= 100 * KMH) t100 = t;
    if (t200 === null && s.forwardSpeed >= 200 * KMH) t200 = t;
    if (qmT === null && dist >= 402.336) { qmT = t; qmV = s.forwardSpeed; }
    hist.push(s.forwardSpeed);
    const back = Math.round(3 / dt);
    if (qmT !== null && hist.length > back && s.forwardSpeed - hist[hist.length - 1 - back] < 0.01) break;   // under 0.0033 m/s² for 3 s: flat out
  }
  return { t100, t200, qmT, qmKmh: qmV / KMH, topKmh: s.forwardSpeed / KMH, specTopKmh: spec.topSpeedMps / KMH };
}

function braking(spec: CarSpec, dt: number, fromKmh: number) {
  const r = runUp(spec, dt, fromKmh * KMH);
  if (r.s.forwardSpeed < fromKmh * KMH) return null;
  const s = r.s;
  let d = 0, t = 0, peak = 0, prev = s.forwardSpeed;
  while (s.forwardSpeed > 0.3 && t < 20) {
    step(s, spec, { ...NONE, brake: 1 }, dt); t += dt; d += s.forwardSpeed * dt;
    if (s.forwardSpeed > 3) peak = Math.max(peak, (prev - s.forwardSpeed) / dt / G);   // above walking pace: the last frame's stop is not a deceleration
    prev = s.forwardSpeed;
  }
  return { m: d, t, peakG: peak };
}

/** hold a speed with a fixed steer for long enough to settle; lateral g = v x yaw rate */
function steady(spec: CarSpec, dt: number, kmh: number, steer: number, hold = 6) {
  const r = runUp(spec, dt, kmh * KMH);
  if (r.s.forwardSpeed < kmh * KMH) return null;
  const s = r.s, cc = cruise(kmh * KMH);
  let t = 0, latG = 0, slip = 0, n = 0, v = 0;
  while (t < hold) {
    const p = cc(s, dt);
    step(s, spec, { ...NONE, ...p, steer }, dt); t += dt;
    if (t > hold - 2) { latG += Math.abs(s.forwardSpeed * yawRate(s)) / G; slip += Math.abs(sideslipDeg(s)); v += s.forwardSpeed; n++; }
  }
  if (slip / n > 15) return { latG: null, sideslipDeg: slip / n, kmh: v / n / KMH, radiusM: null, spun: true };   // it spun: v x yaw rate is no longer a lateral g
  return { latG: latG / n, sideslipDeg: slip / n, kmh: v / n / KMH, radiusM: (v / n) / Math.max(1e-6, (latG / n) * G / (v / n)), spun: false };
}

/** step steer at 100 km/h: time to 90% of the final yaw rate and the overshoot */
function stepSteer(spec: CarSpec, dt: number, amount = 0.3) {
  const r = runUp(spec, dt, 100 * KMH);
  const s = r.s, cc = cruise(100 * KMH);
  for (let t = 0; t < 1; t += dt) step(s, spec, { ...NONE, ...cc(s, dt) }, dt);
  const ys: number[] = [];
  for (let t = 0; t < 4; t += dt) { step(s, spec, { ...NONE, ...cc(s, dt), steer: amount }, dt); ys.push(Math.abs(yawRate(s))); }
  const fin = ys.slice(-Math.round(0.5 / dt)).reduce((a, b) => a + b, 0) / Math.round(0.5 / dt);
  const i90 = ys.findIndex((y) => y >= fin * 0.9);
  // the crossing interpolated between frames, so cars are not lumped into 1/60 s bins
  const t90 = i90 < 0 ? null : i90 === 0 ? dt : (i90 + (fin * 0.9 - ys[i90 - 1]) / Math.max(1e-9, ys[i90] - ys[i90 - 1])) * dt;
  const peak = Math.max(...ys);
  return { t90, overshootPct: (peak / Math.max(1e-6, fin) - 1) * 100, finalDegS: (fin * 180) / Math.PI };
}

/** a steady 100 km/h corner, then a change of pedal: lift-off (sim cars tuck in), floor it (RWD steps out), or the handbrake */
function transient(spec: CarSpec, dt: number, kind: 'lift' | 'power' | 'handbrake', kmh: number, steer: number) {
  const r = runUp(spec, dt, kmh * KMH);
  if (r.s.forwardSpeed < kmh * KMH) return null;
  const s = r.s, cc = cruise(kmh * KMH);
  for (let t = 0; t < 4; t += dt) step(s, spec, { ...NONE, ...cc(s, dt), steer }, dt);
  const y0 = Math.abs(yawRate(s)), slip0 = Math.abs(sideslipDeg(s));
  let yPeak = y0, slipPeak = slip0;
  for (let t = 0; t < 1.5; t += dt) {
    const i: CarInput = kind === 'lift' ? { ...NONE, steer } : kind === 'power' ? { ...NONE, throttle: 1, steer } : { ...NONE, ...cc(s, dt), steer, handbrake: t < 1 };
    step(s, spec, i, dt);
    yPeak = Math.max(yPeak, Math.abs(yawRate(s))); slipPeak = Math.max(slipPeak, Math.abs(sideslipDeg(s)));
  }
  return { yawGainPct: (yPeak / Math.max(1e-6, y0) - 1) * 100, sideslip0: slip0, sideslipPeak: slipPeak };
}

function carRow(def: CarDef) {
  const spec = stockSpec(def), dt = 1 / HZ;
  const st = straight(spec, dt);
  const b100 = braking(spec, dt, 100), b200 = braking(spec, dt, 200);
  const lat = Object.fromEntries([60, 100, 150].map((k) => [k, steady(spec, dt, k, 1)]));
  return {
    id: def.id, name: `${def.make} ${def.name}`, cls: classFor(def.pi), pi: def.pi, dt: def.drivetrain, arch: def.archetype, hp: def.hp, kg: def.kg,
    grip: spec.corneringGrip, aero: spec.aeroDownforce,
    claimed0100: ratings(spec).zeroTo100,
    ...st,
    brake100m: b100?.m ?? null, brake100g: b100?.peakG ?? null, brake200m: b200?.m ?? null,
    lat60: lat[60]?.latG ?? null, lat100: lat[100]?.latG ?? null, lat150: lat[150]?.latG ?? null, spun: [60, 100, 150].filter((k) => lat[k]?.spun), slip100: lat[100]?.sideslipDeg ?? null, radius100: lat[100]?.radiusM ?? null,
    step: stepSteer(spec, dt),
    lift: transient(spec, dt, 'lift', 100, 0.5),
    power: transient(spec, dt, 'power', 60, 0.5),
    hand: transient(spec, dt, 'handbrake', 80, 0.5),
  };
}

function rateDependence(def: CarDef) {
  const spec = stockSpec(def);
  return [30, 60, 120, 240].map((hz) => {
    const dt = 1 / hz;
    return { hz, t100: straight(spec, dt).t100, brake100m: braking(spec, dt, 100)?.m ?? null, lat100: steady(spec, dt, 100, 1)?.latG ?? null, step: stepSteer(spec, dt) };
  });
}

function cost(def: CarDef): number {
  const spec = stockSpec(def), dt = 1 / 60, s = fresh(spec, dt);
  const N = 200_000, t0 = performance.now();
  for (let i = 0; i < N; i++) step(s, spec, { throttle: 0.7, brake: 0, steer: Math.sin(i * 0.002) * 0.6, handbrake: false }, dt);
  return ((performance.now() - t0) * 1000) / N;
}

const defs = CAR_DEFS.filter((d) => !only || only.includes(d.id));
const t0 = Date.now();
const rows = defs.map(carRow);
const hero = CAR_DEFS.find((d) => d.id === 'kestrel')!;
const rates = rateDependence(hero);
const usPerStep = cost(hero);
fs.mkdirSync(OUT, { recursive: true });
const result = { at: new Date().toISOString(), hz: HZ, physics: MODEL === 'sim' ? `games/apex/src/vehicleDynamics.ts (${LABEL})` : 'games/apex/src/physics.ts (stepCarPhysics)', cars: rows, rateDependence: { car: 'kestrel', runs: rates }, usPerStep };
fs.writeFileSync(path.join(OUT, FILE), JSON.stringify(result, null, 1));
console.log(`${rows.length} cars in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${usPerStep.toFixed(2)} µs per step -> ${path.join(OUT, FILE)}`);
