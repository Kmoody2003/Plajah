// AI race test on the real circuits (centre lines, half-widths and barrier faces as region.ts builds them), headless, flat ground.
// For each circuit and driving model: lap times, unfinished cars, wall hits, time crawling (< 3 m/s after the launch), stuck resets,
// and the spots (25 m cells) where hits and crawls bunch up.
//   npx tsx games/apex/tools/aiRaceCircuits.ts [--laps 2] [--only ironport,civic] [--models classic,arcade,simulation] [--cars 8]
//   ids: ironport cliff ironworks harbor civic superior escarpment
//   FOLDS=1 lists centre-line kinks over 60°; GEO=x,z prints the AI spline (curvature, line, planned speed) round a spot;
//   TRACE=x,z,r prints every car within r m of a spot each 0.1 s (TRACE=x,z,0,t: every frame for 0.1 s from race time t)
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import { CompetitionEngine } from '../src/racingAI';
import { CAR_DEFS, stockSpec } from '../src/garage/catalog';
import type { DriveModelId } from '../src/vehicleDynamics';
import { smoothClosedPath } from '../src/circuitSmooth';
import { designCliffTrack, TRACK_HALF } from '../src/circuits/cliffTrack';
import { superiorRangeLap, escarpmentLap } from '../src/superiorLap';
import { joinRoadEnds, type JoinRoad } from '../src/civil/roadJoin';
import { setWorldBounds } from '../src/physics';

setWorldBounds(-1e5, 1e5, -1e5, 1e5);                               // the game sets them from the height grid; the default box snaps far cars back

const args = process.argv.slice(2);
const arg = (k: string, d: string): string => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const LAPS = Number(arg('--laps', '2')) || 2;
const ONLY = arg('--only', '');
const MODELS = arg('--models', 'classic,arcade,simulation').split(',') as DriveModelId[];
const NCARS = Number(arg('--cars', '8')) || 8;
const TR = process.env.TRACE ? process.env.TRACE.split(',').map(Number) : null;   // TRACE=x,z,radius prints every car near that spot
const BARRIER_FACE = 6.45;                                          // region.ts
const R = (f: string): any => JSON.parse(fs.readFileSync(new URL(`../../../public/games/apex/region/${f}`, import.meta.url), 'utf8'));

function densify(xz: number[][], step: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < xz.length; i++) {
    const a = xz[i], b = xz[(i + 1) % xz.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.25) continue;
    const k = Math.max(1, Math.round(len / step));
    for (let j = 0; j < k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
  }
  return out;
}

interface Course { id: string; xz: number[][]; half: number; face: number }
function courses(): Course[] {
  const meta = R('region.json'), out: Course[] = [];
  { const c = meta.circuits.ironport_grand_circuit, sm = smoothClosedPath(c.xz, c.y, 12, 6); let P = densify(sm.xz, 6); P = [...P.slice(15), ...P.slice(0, 15)]; out.push({ id: 'ironport', xz: P, half: 5.5, face: BARRIER_FACE }); }
  { const d = designCliffTrack(meta.circuits.great_lakes_cliff_raceway); out.push({ id: 'cliff', xz: d.pts.map((p) => [p.x, p.z]), half: TRACK_HALF, face: 8.05 }); }
  { const j = R('industrial_circuit.json'); out.push({ id: 'ironworks', xz: smoothClosedPath(j.xz, undefined, j.grade ? 16 : 26, 6).xz, half: 6.2, face: BARRIER_FACE }); }
  { const j = R('harbor_circuit.json'); out.push({ id: 'harbor', xz: smoothClosedPath(j.xz, undefined, 16, 6).xz, half: 6.2, face: BARRIER_FACE }); }
  { const j = R('civic_circuit.json'); out.push({ id: 'civic', xz: smoothClosedPath(j.xz, undefined, 18, 6).xz, half: 6.2, face: BARRIER_FACE }); }
  const roads = R('scenic_roads.json').roads as { name: string; xz: number[][]; y: number[] }[];
  joinRoadEnds(roads as JoinRoad[], { gap: 8, minTurn: 60, radius: 16 });   // as region.ts does before it stitches the laps (the Superior north switchback)
  const road = (n: string) => roads.find((r) => r.name === n)!;
  { const { xz } = superiorRangeLap(road('Superior Coast Highway'), road('Glacier Pass')); out.push({ id: 'superior', xz: densify(xz, 6), half: 4.0, face: 4.4 }); }
  {
    const { xz } = escarpmentLap(road('Finger Lake Loop'), road('Escarpment Road'), road('Escarpment Crest Road'));
    out.push({ id: 'escarpment', xz: densify(xz, 6), half: 4.0, face: 4.4 });
  }
  return out.filter((c) => !ONLY || ONLY.split(',').includes(c.id));
}

const ids = ['kestrel', 'aurelia', 'apex_tcr', 'sidewinder', 'continental', 'zephyr_emotion', 'ironhide', 'terracorsa'];
const specs = ids.map((id) => stockSpec(CAR_DEFS.find((d) => d.id === id)!));
const flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
const cell = (x: number, z: number): string => `${Math.round(x / 25) * 25},${Math.round(z / 25) * 25}`;

for (const c of courses()) {
  if (process.env.FOLDS) { const P = c.xz, n = P.length; for (let i = 0; i < n; i++) { const a = P[(i - 1 + n) % n], b = P[i], d = P[(i + 1) % n]; let dh = (Math.atan2(d[0] - b[0], d[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1])) * 180 / Math.PI; dh = ((dh + 540) % 360) - 180; if (Math.abs(dh) > 60) console.log(`  fold ${c.id} #${i} at ${b[0].toFixed(0)},${b[1].toFixed(0)} turn ${dh.toFixed(0)} deg`); } continue; }
  const pts = c.xz.map(([x, z]) => new THREE.Vector3(x, 0, z));
  for (const model of MODELS) {
    const eng = new CompetitionEngine();
    eng.trace = new Map();
    const racers = eng.createGrid(pts, specs, flat, { totalLaps: LAPS, includePlayer: false, totalCars: NCARS, driveModel: model, level: 'medium', halfWidth: c.half, barrierHalfWidth: c.face });
    if (process.env.GEO) { const [gx, gz] = process.env.GEO.split(',').map(Number), e = eng as any, t0 = e.projectToSpline(gx, gz).t; for (let d = -60; d <= 60; d += 4) { const tt = t0 + d / eng.circuitLength, sp = e.sampleAtT(tt); console.log(`   geo d ${d} at ${sp.pos.x.toFixed(1)},${sp.pos.z.toFixed(1)} yaw ${(Math.atan2(sp.tanX, sp.tanZ) * 180 / Math.PI).toFixed(1)} lineK ${e.lineAt(e.lineK, tt).toFixed(4)} lineOff ${e.lineAt(e.lineOff, tt).toFixed(2)} vprof ${e.profileAt(e.drivers.get(racers[0]).profile, tt).toFixed(1)}`); } continue; }
    const dt = 1 / 60, maxT = (eng.circuitLength / 22) * LAPS + 90;
    const revs = new Map<string, number>(), wall = new Map<string, number>(), slow = new Map<string, number>(), resets = new Map<string, number>(), spots = new Map<string, { w: number; s: number; r: number }>();
    const spot = (x: number, z: number) => { const k = cell(x, z); let s = spots.get(k); if (!s) spots.set(k, (s = { w: 0, s: 0, r: 0 })); return s; };
    let t = 0;
    for (; t < maxT && !racers.every((r) => r.finished); t += dt) {
      const before = racers.map((r) => [r.state.vel.x, r.state.vel.z]);
      eng.step(dt, t, flat, asphalt, [], undefined, false);
      racers.forEach((r, i) => {
        const s = r.state, v0 = Math.hypot(before[i][0], before[i][1]), v1 = Math.hypot(s.vel.x, s.vel.z);
        if (v0 > 10 && v1 < v0 * 0.86) { wall.set(r.id, (wall.get(r.id) ?? 0) + 1); spot(s.pos.x, s.pos.z).w++; }
        if (t > 6 && !r.finished && s.speedMps < 3) { slow.set(r.id, (slow.get(r.id) ?? 0) + dt); spot(s.pos.x, s.pos.z).s += dt; }
        if (TR && TR[3] && t > TR[3] && t < TR[3] + 0.1) { const e = eng as any, sp = e.sampleAtT(r.splineT); console.log(`     f ${t.toFixed(3)} ${r.id} pos ${s.pos.x.toFixed(2)},${s.pos.z.toFixed(2)} vAlong ${(s.vel.x * sp.tanX + s.vel.z * sp.tanZ).toFixed(2)} vLat ${(s.vel.x * sp.rightX + s.vel.z * sp.rightZ).toFixed(2)} yaw-track ${(((s.yaw - Math.atan2(sp.tanX, sp.tanZ)) * 180 / Math.PI + 540) % 360 - 180).toFixed(1)} angVel ${s.angularVel.toFixed(2)} steerAng ${s.steerAngle?.toFixed(3)} gear ${s.gear}`); }
        if (TR && Math.hypot(s.pos.x - TR[0], s.pos.z - TR[1]) < TR[2] && Math.round(t * 60) % 6 === 0) { const q = eng.trace!.get(r.id) as Record<string, number> | undefined; console.log(`   ${t.toFixed(1)} ${r.id} ${s.pos.x.toFixed(1)},${s.pos.z.toFixed(1)} sT ${r.splineT.toFixed(4)} v ${s.speedMps.toFixed(1)} lane ${r.laneOffset.toFixed(2)} yawErr ${q?.yawErr?.toFixed(2)} steer ${q?.steer?.toFixed(2)} th ${q?.throttle?.toFixed(2)} br ${q?.brake?.toFixed(2)} vT ${q?.vT?.toFixed(1)} dev ${q?.dev?.toFixed(2)}${eng.trace!.has(r.id + ':reset') ? ' RESET' : ''}`); }
        if (eng.trace!.has(r.id + ':reverse')) { eng.trace!.delete(r.id + ':reverse'); revs.set(r.id, (revs.get(r.id) ?? 0) + 1); }
        if (eng.trace!.has(r.id + ':reset')) { eng.trace!.delete(r.id + ':reset'); resets.set(r.id, (resets.get(r.id) ?? 0) + 1); spot(s.pos.x, s.pos.z).r++; }
      });
    }
    const fin = racers.filter((r) => r.finished).length;
    const best = racers.map((r) => r.bestLapSec).filter((x): x is number => x !== null);
    const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    console.log(`${c.id.padEnd(11)} ${model.padEnd(10)} len ${eng.circuitLength.toFixed(0)} m  finished ${fin}/${racers.length}  t ${t.toFixed(0)} s  best ${best.length ? Math.min(...best).toFixed(1) : '-'} avg ${best.length ? (best.reduce((a, b) => a + b, 0) / best.length).toFixed(1) : '-'}  wall ${sum(wall)}  crawl ${sum(slow).toFixed(1)} s  reverses ${sum(revs)}  resets ${sum(resets)}`);
    for (const r of racers) if (!r.finished) console.log(`    DNF ${r.id} ${r.carName} lap ${r.lap} t=${r.splineT.toFixed(3)} at ${r.state.pos.x.toFixed(0)},${r.state.pos.z.toFixed(0)} v ${r.state.speedMps.toFixed(1)}`);
    const hot = [...spots.entries()].filter(([, s]) => s.s > 2 || s.w >= 4 || s.r > 0).sort((a, b) => (b[1].s + b[1].w + b[1].r * 5) - (a[1].s + a[1].w + a[1].r * 5)).slice(0, 6);
    for (const [k, s] of hot) console.log(`    spot ${k.padEnd(12)} wall ${s.w}  crawl ${s.s.toFixed(1)} s  resets ${s.r}`);
  }
}
