// A field of rivals races the game's own courses (region/district_roads.json, track_roads.json), headless, on their real line, height and width.
// Reports the lap, whether everybody finished, places changed on track, side-by-side time, slides, wall hits, the speed range and the longest flat-out run.
//   npx tsx games/apex/tools/courseRace.ts [course id, or part of one] [--laps 2]     WHERE=1 also prints where walls and slides happened
import fs from 'node:fs';
import * as THREE from 'three/webgpu';
import { CompetitionEngine } from '../src/racingAI';
import { setWorldBounds } from '../src/physics';
import { luminaCourseLines } from '../src/lumina/courses';
import { CAR_DEFS, stockSpec } from '../src/garage/catalog';
setWorldBounds(-1e5, 1e5, -1e5, 1e5);                               // the game sets them from the height grid
const A = process.argv.slice(2), LAPS = Number(A[A.indexOf('--laps') + 1]) || 2, R = new URL('../../../public/games/apex/region/', import.meta.url), J = (f: string): any => JSON.parse(fs.readFileSync(new URL(f, R), 'utf8'));
const lines = luminaCourseLines(J('lumina_roads.json').roads, [...J('district_roads.json').courses, ...J('track_roads.json').courses]);
const ids = ['kestrel', 'aurelia', 'apex_tcr', 'sidewinder', 'continental', 'zephyr_emotion', 'ironhide', 'terracorsa'], specs = ids.map((id) => stockSpec(CAR_DEFS.find((d) => d.id === id)!));
for (const c of lines) {
  if (A[0] && !A[0].startsWith('--') && !c.id.includes(A[0])) continue;
  const P: number[][] = c.xz.map((q, i) => [q[0], q[1], c.ys[i]]), pts = P.map((q) => new THREE.Vector3(q[0], q[2] ?? 0, q[1])), cells = new Map<string, number[]>(); P.forEach((q, i) => { const k = `${Math.floor(q[0] / 30)},${Math.floor(q[1] / 30)}`; (cells.get(k) ?? cells.set(k, []).get(k)!).push(i); });
  const h = (x: number, z: number): number => { let b = 1e9, y = 0; const X = Math.floor(x / 30), Z = Math.floor(z / 30); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of cells.get(`${X + i},${Z + j}`) ?? []) { const q = P[k], r = P[(k + 1) % P.length], ex = r[0] - q[0], ez = r[1] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * ex + (z - q[1]) * ez) / (ex * ex + ez * ez || 1))), d = (q[0] + ex * t - x) ** 2 + (q[1] + ez * t - z) ** 2; if (d < b) { b = d; y = (q[2] ?? 0) + ((r[2] ?? 0) - (q[2] ?? 0)) * t; } } return y; };
  const eng = new CompetitionEngine(), cars = eng.createGrid(pts, specs, h, { totalLaps: LAPS, includePlayer: false, totalCars: 8, driveModel: 'arcade', halfWidth: c.half, barrierHalfWidth: Math.min(9, c.face[0]) } as any), dt = 1 / 60;
  let t = 0, order = '', swaps = 0, near = 0, slides = 0, walls = 0, vmax = 0, vmin = 999, flat = 0, best = 0; const inS = new Set<string>();
  for (; t < 60 * 16 && !cars.every((r) => r.finished); t += dt) {
    const v0 = cars.map((r) => Math.hypot(r.state.vel.x, r.state.vel.z)); eng.step(dt, t, h, () => 'asphalt' as const, [], undefined, false);
    if (Math.round(t * 60) % 30 === 0 && t > 20) { const o = [...cars].sort((a: any, b: any) => (b.lap + b.totalProgress*0+b.splineT) - (a.lap + a.splineT)).map((r) => r.id).join(); if (order && o !== order) { const a = order.split(','), b = o.split(','); for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (b.indexOf(a[i]) > b.indexOf(a[j])) swaps++; } order = o; for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (cars[i].state.pos.distanceTo(cars[j].state.pos) < 7) near += 0.5; }
    cars.forEach((r, i) => { const s = r.state, v = Math.hypot(s.vel.x, s.vel.z), beta = Math.abs(Math.atan2(s.lateralSpeed, Math.max(1, Math.abs(s.forwardSpeed)))) * 57.3, sl = s.speedMps > 8 && beta > 25; if (sl && !inS.has(r.id)) { slides++; if (process.env.WHERE) console.log('  slide', r.id, Math.round(s.pos.x), Math.round(s.pos.z), t.toFixed(0)); } if (sl) inS.add(r.id); else inS.delete(r.id);
      if (v0[i] > 10 && v < v0[i] * 0.86) { walls++; if (process.env.WHERE) console.log('  wall', r.id, Math.round(s.pos.x), Math.round(s.pos.z), Math.round(v0[i] * 3.6)); } if (i === 1 && t > 15) { vmax = Math.max(vmax, v); vmin = Math.min(vmin, v); flat = v >= v0[i] - 0.002 ? flat + dt : 0; best = Math.max(best, flat); } });
  }
  console.log(`${c.id.padEnd(30)} finished ${cars.filter((r) => r.finished).length}/8  laps ${cars.map((r) => r.bestLapSec?.toFixed(0) ?? '-').join(' ')}  swaps ${swaps}  side by side ${near.toFixed(0)} s  slides ${slides}  walls ${walls}  ${(vmin * 3.6).toFixed(0)}-${(vmax * 3.6).toFixed(0)} km/h  longest full throttle ${best.toFixed(1)} s`);
}
