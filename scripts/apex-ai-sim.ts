// Apex rival pace, offline: runs the race AI (games/apex/src/racingAI.ts, or the old one with --before) on a circuit's real race spline, flat-out
// for a few laps with nobody else on track, and prints each car's lap times. Ground height follows the spline (nearest sample); the surface is asphalt
// everywhere (the game's grass verges are not modelled). The spline comes from scripts/apex-ai-laps.mjs (D:/plajah-tmp/apex-ai/<circuit>-spline.json).
// It also runs the player's hero car (Kestrel Sovereign GT-R) as a reference: at the limit (a perfect lap) and at 95% grip / 92% braking (a clean lap
// by a good player).
// usage (repo root): npx tsx scripts/apex-ai-sim.ts <spline.json> [--before] [--level medium] [--cars 6] [--laps 3] [--model classic]
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import { CompetitionEngine, AI_LEVELS, type AiLevel } from '../games/apex/src/racingAI';
import { CompetitionEngine as OldEngine } from './_ai_before/racingAI';
import { CARS, type CarSpec } from '../games/apex/src/manufacturers';
import { CAR_BY_ID, stockSpec } from '../games/apex/src/garage/catalog';
import type { DriveModelId } from '../games/apex/src/vehicleDynamics';
import { createCarState } from '../games/apex/src/physics';

const args = process.argv.slice(2);
const opt = (k: string, d: string): string => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const file = args[0], before = args.includes('--before');
const level = opt('level', 'medium') as AiLevel, cars = +opt('cars', '6'), laps = +opt('laps', '3'), model = opt('model', 'classic') as DriveModelId;
const sp = JSON.parse(fs.readFileSync(file, 'utf8')) as { circuit: string; pts: [number, number, number][] };
const halfWidth = sp.circuit === 'ironport_grand_circuit' ? 5.4 : 4.2;
const pts = sp.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
// ground: the nearest spline sample's height (10 m buckets)
const cell = new Map<string, number[]>();
pts.forEach((p, i) => { const k = `${Math.floor(p.x / 10)},${Math.floor(p.z / 10)}`; (cell.get(k) ?? cell.set(k, []).get(k)!).push(i); });
let lastI = 0;
const ground = (x: number, z: number): number => {
  const cx = Math.floor(x / 10), cz = Math.floor(z / 10);
  let best = 1e18, bi = lastI;
  for (let r = 0; r <= 3 && best === 1e18; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    for (const i of cell.get(`${cx + a},${cz + b}`) ?? []) { const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (d < best) { best = d; bi = i; } }
  }
  lastI = bi;
  return pts[bi].y;
};
const asphalt = (): 'asphalt' => 'asphalt';

// the same field region.ts builds (raceField.ts), without loading the scan-car module
const POOL = ['vanguard', 'aurelia', 'solstice_r', 'helios', 'solstice', 'veloce', 'voltstrike', 'kestrel', 'kuronuma', 'sidewinder', 'corsair', 'apex_tcr', 'zephyr_emotion', 'ironhide', 'stratos_wrc', 'terracorsa', 'legacy_gtr', 'continental'];
function field(n: number, pi: number, above: number): string[] {
  const c = pi + 25, p = POOL.filter((id) => CAR_BY_ID[id].pi <= pi + above && !['rally', 'buggy', 'truck', 'suv'].includes(CAR_BY_ID[id].archetype)).sort((a, b) => Math.abs(CAR_BY_ID[a].pi - c) - Math.abs(CAR_BY_ID[b].pi - c) || a.localeCompare(b)).slice(0, n);
  p.sort((a, b) => CAR_BY_ID[b].pi - CAR_BY_ID[a].pi);
  for (let i = 1; i + 1 < p.length; i += 2) [p[i], p[i + 1]] = [p[i + 1], p[i]];
  return Array.from({ length: n }, (_, i) => p[i % p.length]);
}

function run(engine: CompetitionEngine | OldEngine, specs: CarSpec[], n: number, lvl?: AiLevel, solo = false): { name: string; car: string; laps: number[] }[] {
  // solo: one car on track (the grid needs two: the second slot is a parked "player" far off the circuit)
  const parked = solo ? createCarState(1e6, 0, 1e6, 0) : undefined;
  const opts = { totalLaps: 99, includePlayer: solo, totalCars: n, driveModel: model, level: lvl, halfWidth } as Parameters<CompetitionEngine['createGrid']>[3];
  engine.createGrid(pts, specs, ground, opts);
  const dt = 1 / 60, out = engine.racers.map((r) => ({ name: r.driverName, car: r.carName, laps: [] as number[], seen: null as number | null }));
  let t = 0;
  for (let k = 0; k < 3 / dt; k++) engine.step(dt, t, ground, asphalt, [], parked, true);   // the lights
  for (; t < 60 * 30; t += dt) {
    engine.step(dt, t, ground, asphalt, [], parked, false);
    engine.racers.forEach((r, i) => { if (r.lastLapSec !== null && r.lastLapSec !== out[i].seen) { out[i].seen = r.lastLapSec; out[i].laps.push(+r.lastLapSec.toFixed(2)); } });
    if (out.every((o, i) => o.laps.length >= laps || engine.racers[i].isPlayer)) break;
  }
  return out;
}
const fmt = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const best = (l: number[]): number => (l.length > 1 ? Math.min(...l.slice(1)) : l[0] ?? NaN);
const nAi = cars - 1;
console.log(`${sp.circuit}  model ${model}  ${before ? 'BEFORE (old AI, Kestrel/Aurelia only)' : `AFTER  level ${level}`}  ${nAi} rivals`);
const rows = before
  ? run(new OldEngine(), [CARS.kestrel, CARS.aurelia], nAi)
  : run(new CompetitionEngine(), field(nAi, 840, AI_LEVELS[level].above).map((id) => stockSpec(CAR_BY_ID[id])), nAi, level);
for (const r of rows.sort((a, b) => best(a.laps) - best(b.laps))) console.log(`  ${r.name.padEnd(13)} ${r.car.padEnd(28)} laps ${r.laps.map(fmt).join('  ')}   best flying ${fmt(best(r.laps))}`);
// the player's reference laps in the hero car
(AI_LEVELS as Record<string, (typeof AI_LEVELS)['medium']>).limit = { label: 'limit', lat: [1, 1], brake: [1, 1], mistakes: 0 };
(AI_LEVELS as Record<string, (typeof AI_LEVELS)['medium']>).clean = { label: 'clean', lat: [0.95, 0.95], brake: [0.92, 0.92], mistakes: 0 };
for (const lv of ['limit', 'clean']) {
  const r = run(new CompetitionEngine(), [stockSpec(CAR_BY_ID.kestrel)], 2, lv as AiLevel, true)[0];
  console.log(`  REF hero ${lv.padEnd(6)} ${r.car.padEnd(28)} laps ${r.laps.map(fmt).join('  ')}   best flying ${fmt(best(r.laps))}`);
}
