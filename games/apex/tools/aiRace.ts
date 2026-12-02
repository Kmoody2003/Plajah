// AI race test: a field of rivals runs laps of a test circuit on each driving model (Classic / Arcade / Simulation), headless.
// Reports lap times, whether every car finished, how often a car slid past 25° (a spin or a big moment) and how often it hit the barrier.
//   npx tsx games/apex/tools/aiRace.ts [--laps 2]     (WHERE=1 prints where each slide and wall hit happened)
import * as THREE from 'three/webgpu';
import { CompetitionEngine } from '../src/racingAI';
import { CAR_DEFS, stockSpec } from '../src/garage/catalog';
import type { DriveModelId } from '../src/vehicleDynamics';

const args = process.argv.slice(2);
const LAPS = Number(args[args.indexOf('--laps') + 1] || 2) || 2;

// a 2.3 km circuit: two long straights, a fast sweeper, a 90° corner, a chicane and a hairpin
const ctrl: [number, number][] = [[0, 0], [0, 300], [40, 420], [160, 470], [300, 470], [330, 440], [330, 330], [345, 300], [330, 270], [330, 150], [300, 40], [380, 0], [380, -60], [320, -90], [60, -90], [0, -50]];
const pts = ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z));
const flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
const ids = ['kestrel', 'aurelia', 'apex_tcr', 'sidewinder', 'continental', 'zephyr_emotion', 'ironhide', 'terracorsa'];
const specs = ids.map((id) => stockSpec(CAR_DEFS.find((d) => d.id === id)!));

for (const model of ['classic', 'arcade', 'simulation'] as DriveModelId[]) {
  const eng = new CompetitionEngine();
  const racers = eng.createGrid(pts, specs, flat, { totalLaps: LAPS, includePlayer: false, totalCars: specs.length, driveModel: model });
  const dt = 1 / 60;
  const big = new Map<string, number>(), wall = new Map<string, number>(), inBig = new Map<string, boolean>();
  const t0 = performance.now();
  let t = 0;
  for (; t < 60 * 8 && !racers.every((r) => r.finished); t += dt) {
    const before = racers.map((r) => [r.state.vel.x, r.state.vel.z]);
    eng.step(dt, t, flat, asphalt, [], undefined, false);
    racers.forEach((r, i) => {
      const s = r.state, beta = Math.abs(Math.atan2(s.lateralSpeed, Math.max(1, Math.abs(s.forwardSpeed)))) * 180 / Math.PI;
      const sliding = s.speedMps > 8 && beta > 25;
      if (sliding && !inBig.get(r.id)) { big.set(r.id, (big.get(r.id) ?? 0) + 1); if (process.env.WHERE) console.log('   slide', model, r.id, s.pos.x.toFixed(0), s.pos.z.toFixed(0), (s.speedMps * 3.6).toFixed(0), 'km/h', t.toFixed(1)); }
      inBig.set(r.id, sliding);
      // the barrier clamp cuts speed by 12%+ in one frame on a flat track: count it as a wall hit
      const v0 = Math.hypot(before[i][0], before[i][1]), v1 = Math.hypot(s.vel.x, s.vel.z);
      if (v0 > 10 && v1 < v0 * 0.86) { wall.set(r.id, (wall.get(r.id) ?? 0) + 1); if (process.env.WHERE) console.log('   wall', model, r.id, s.pos.x.toFixed(0), s.pos.z.toFixed(0), (v0 * 3.6).toFixed(0), '->', (v1 * 3.6).toFixed(0), t.toFixed(1)); }
    });
  }
  const ms = performance.now() - t0;
  console.log(`\n${model}: ${t.toFixed(0)} s simulated in ${(ms / 1000).toFixed(1)} s (${(ms / (t / dt) / racers.length * 1000).toFixed(1)} µs per car-frame)`);
  for (const r of racers) {
    console.log(`  ${r.carName.padEnd(28)} ${r.finished ? 'finished' : `lap ${r.lap}  `} best ${r.bestLapSec?.toFixed(2) ?? '-'} s  slides ${big.get(r.id) ?? 0}  wall ${wall.get(r.id) ?? 0}`);
  }
}
