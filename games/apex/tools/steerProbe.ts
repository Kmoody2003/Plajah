// Steering probe: how each driving model turns at speed with a keyboard (binary steer), lift / cruise / brake held.
//   npx tsx games/apex/tools/steerProbe.ts [--cars kestrel,continental] [--key|--pad]
import { createCarState, setWorldBounds, stepCarPhysics, type CarInput, type CarState } from '../src/physics';
import { DRIVE_PRESETS, stepCarDynamics } from '../src/vehicleDynamics';
import { CAR_DEFS, stockSpec } from '../src/garage/catalog';
import type { CarSpec } from '../src/manufacturers';

const args = process.argv.slice(2);
const flag = (n: string, d?: string): string | undefined => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const cars = (flag('cars', 'kestrel,continental,apex_tcr') as string).split(',');
const analog = args.includes('--pad');
// --steering sim mirrors the in-game Steering: Simulation option (no steering limit, no counter-steer help); --sens 1.2 the sensitivity; --stick 0.6 a part-way stick
const rawSteering = flag('steering') === 'sim', sens = Number(flag('sens', '1')), stick = Number(flag('stick', '1'));
setWorldBounds(-1e7, 1e7, -1e7, 1e7);
const dt = 1 / 60, flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
type Model = 'classic' | 'arcade' | 'simulation';
function step(s: CarState, spec: CarSpec, i: CarInput, m: Model): void {
  if (m === 'classic') stepCarPhysics(s, spec, i, dt, flat, asphalt, []);
  else stepCarDynamics(s, spec, { ...i, steerSens: sens }, dt, flat, asphalt, [], rawSteering ? { ...DRIVE_PRESETS[m], steerLimit: false, counterSteer: 0 } : DRIVE_PRESETS[m]);
}
function atSpeed(spec: CarSpec, m: Model, v: number): CarState {
  const s = createCarState(0, 0, 0, 0);
  s.vel.set(0, 0, v); s.forwardSpeed = v; s.speedMps = v;
  for (let t = 0; t < 1.5; t += dt) { const e = v - s.forwardSpeed; step(s, spec, { throttle: Math.max(0, Math.min(1, e * 0.5 + 0.25)), brake: 0, steer: 0, handbrake: false }, m); }
  return s;
}
const deg = (r: number): number => Math.round((r * 180) / Math.PI);
for (const id of cars) {
  const def = CAR_DEFS.find((d) => d.id === id);
  if (!def) { console.log('no car', id); continue; }
  const spec = stockSpec(def);
  console.log(`\n== ${id} (${def.drivetrain}, ${def.kg} kg) ${analog ? 'pad' : 'keyboard'}`);
  console.log('model      mph  mode    r.15 r.3 r.6 (°/s) head1s  head2s  latG  slip°>10  endMph  steer°@1s');
  for (const m of ['classic', 'arcade', 'simulation'] as Model[]) {
    for (const mph of [40, 60, 80]) {
      const v = mph * 0.44704;
      for (const mode of (flag('modes', 'cruise,lift,brake,trail,power') as string).split(',')) {
        const s = atSpeed(spec, m, v);
        const y0 = s.yaw; let h1 = 0, latMax = 0, slipMax = 0, stMax = 0; const rs: number[] = [];
        for (let t = 0; t < 2; t += dt) {
          const e = v - s.forwardSpeed;
          const thr = mode === 'cruise' ? Math.max(0, Math.min(1, e * 0.5 + 0.3)) : mode === 'power' ? 1 : 0;
          const brk = mode === 'brake' ? 1 : mode === 'trail' ? (t < 0.8 ? 1 : 0) : 0;
          step(s, spec, { throttle: thr, brake: brk, steer: stick, handbrake: false, analogSteer: analog }, m);
          if (Math.abs(t - 1) < dt / 2) { h1 = s.yaw - y0; stMax = Math.abs(s.steerAngle ?? 0); }
          for (const tt of [0.15, 0.3, 0.6]) if (Math.abs(t - tt) < dt / 2) rs.push(deg(s.angularVel));
          latMax = Math.max(latMax, Math.abs(s.angularVel * s.speedMps) / 9.81);
          if (s.speedMps > 10) slipMax = Math.max(slipMax, Math.abs(Math.atan2(s.lateralSpeed, Math.abs(s.forwardSpeed))));
        }
        console.log(`${m.padEnd(10)} ${String(mph).padStart(3)}  ${mode.padEnd(6)} ${rs.map((x) => String(x).padStart(3)).join(' ')}        ${String(deg(h1)).padStart(6)}  ${String(deg(s.yaw - y0)).padStart(6)}  ${latMax.toFixed(2)}  ${String(deg(slipMax)).padStart(5)}  ${String(Math.round(s.speedMps / 0.44704)).padStart(6)}  ${String(deg(stMax)).padStart(6)}`);
      }
    }
  }
}
