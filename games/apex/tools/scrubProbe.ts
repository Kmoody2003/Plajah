// How loud would the tyre screech be? the audio's scrub value (audio.ts) over a 2 s corner, per driving model
import { createCarState, setWorldBounds, stepCarPhysics } from '../src/physics';
import { DRIVE_PRESETS, stepCarDynamics } from '../src/vehicleDynamics';
import { CAR_DEFS, stockSpec } from '../src/garage/catalog';
setWorldBounds(-1e7, 1e7, -1e7, 1e7);
const dt = 1 / 60, flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
const spec = stockSpec(CAR_DEFS.find((d) => d.id === 'kestrel')!);
for (const m of ['classic', 'arcade', 'simulation'] as const) for (const mph of [30, 50, 70]) for (const mode of ['corner', 'brake', 'power'] as const) {
  const s = createCarState(0, 0, 0, 0); const v = mph * 0.44704; s.vel.set(0, 0, v); s.forwardSpeed = v; s.speedMps = v;
  const step = (thr: number, brk: number, st: number): void => m === 'classic' ? stepCarPhysics(s, spec, { throttle: thr, brake: brk, steer: st, handbrake: false }, dt, flat, asphalt, []) : stepCarDynamics(s, spec, { throttle: thr, brake: brk, steer: st, handbrake: false, analogSteer: true }, dt, flat, asphalt, [], DRIVE_PRESETS[m]);
  for (let t = 0; t < 1.5; t += dt) step(Math.max(0, Math.min(1, (v - s.forwardSpeed) * 0.5 + 0.25)), 0, 0);
  let maxScrub = 0, sum = 0, n = 0, maxSlip = 0, maxLat = 0;
  for (let t = 0; t < 2; t += dt) {
    step(mode === 'power' ? 1 : mode === 'corner' ? Math.max(0, Math.min(1, (v - s.forwardSpeed) * 0.5 + 0.3)) : 0, mode === 'brake' ? 1 : 0, 0.8);
    const ms = Math.max(...s.wheelSlip), lat = Math.abs(s.lateralSpeed);
    const slide = Math.min(1, Math.max(0, (ms - 0.085) / 0.65, (lat - 1.7) / 4.2));
    const rolling = Math.min(1, Math.max(0, (s.speedMps - 2) / 7));
    const scrub = Math.max(0, rolling * (s.isDrifting ? 0.95 : slide));
    maxScrub = Math.max(maxScrub, scrub); sum += scrub; n++; maxSlip = Math.max(maxSlip, ms); maxLat = Math.max(maxLat, lat);
  }
  console.log(`${m.padEnd(10)} ${mph} ${mode.padEnd(6)} scrub max ${maxScrub.toFixed(2)} avg ${(sum / n).toFixed(2)}  wheelSlip max ${maxSlip.toFixed(2)}  lat ${maxLat.toFixed(1)} m/s`);
}
