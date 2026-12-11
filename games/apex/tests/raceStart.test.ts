// The race start: the grid, the lights and the first 10 s, on the real Superior Range lap (stitched from two scenic roads, as region.ts
// builds it) and on a plain loop. Cars must stand in their slots facing down the road, launch straight in their grid lanes, never leave the
// road, and never touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three/webgpu';
import { CompetitionEngine, LAUNCH_HOLD_S, type RacerEntry } from '../src/racingAI';
import { CARS } from '../src/manufacturers';
import { superiorRangeLap } from '../src/superiorLap';
import { createCarState, setWorldBounds, type CarState } from '../src/physics';

// the game sets the world's edges from the height grid (region.ts); the physics' built-in defaults predate the north and would snap Superior Range cars away
setWorldBounds(-40000, 40000, -40000, 40000);

const ROADS = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../../public/games/apex/region/scenic_roads.json');

/** the Superior Range lap as region.ts builds it (superiorLap.ts), densified to ~6 m as region.ts's densify does */
function superiorLap(): THREE.Vector3[] | null {
  if (!fs.existsSync(ROADS)) return null;
  const roads = JSON.parse(fs.readFileSync(ROADS, 'utf8')).roads as { name: string; xz: number[][]; y: number[] }[];
  const hw = roads.find((r) => r.name === 'Superior Coast Highway'), gp = roads.find((r) => r.name === 'Glacier Pass');
  if (!hw || !gp) return null;
  const { xz, y } = superiorRangeLap(hw, gp);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < xz.length; i++) {
    const a = xz[i], b = xz[(i + 1) % xz.length], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let q = 0; q < k; q++) { const t = q / k; pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, y[i] + (y[(i + 1) % xz.length] - y[i]) * t, a[1] + (b[1] - a[1]) * t)); }
  }
  return pts;
}

/** a 2 km loop with its closing point repeated (the shape of data that broke the Superior Range grid) */
function loopWithRepeatedEnd(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 200; i++) { const a = (i / 200) * Math.PI * 2; pts.push(new THREE.Vector3(Math.sin(a) * 420, 0, Math.cos(a) * 220)); }
  return pts;                                                     // i = 200 repeats i = 0
}

const wrap = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
type Eng = CompetitionEngine & { projectToSpline(x: number, z: number, t?: number): { t: number; lateralOffset: number }; sampleAtT(t: number): { tanX: number; tanZ: number } };
const trackYawAt = (c: Eng, r: RacerEntry, st: CarState): { yawErr: number; lat: number } => {
  const p = c.projectToSpline(st.pos.x, st.pos.z, r.splineT), s = c.sampleAtT(p.t);
  return { yawErr: wrap(st.yaw - Math.atan2(s.tanX, s.tanZ)), lat: p.lateralOffset };
};

interface StartRun { maxGridDrift: number; maxYawErr5: number; maxLaneDrift5: number; maxLat10: number; minGap10: number; minV5: number }
/** grid, 3 s of red lights, then 10 s of racing at 60 Hz on flat ground; the player sits still in the back row (the worst case for the field) */
function runStart(pts: THREE.Vector3[], cars: number): StartRun {
  const c = new CompetitionEngine() as Eng;
  const grid = c.createGrid(pts, [CARS.kestrel, CARS.aurelia], () => 0, { totalLaps: 2, includePlayer: true, totalCars: cars });
  const me = grid.find((r) => r.isPlayer)!;
  const ps = createCarState(me.state.pos.x, 0, me.state.pos.z, me.state.yaw);
  const at0 = new Map(grid.map((r) => [r.id, { x: r.state.pos.x, z: r.state.pos.z, lane: r.laneOffset }]));
  const dt = 1 / 60, flat = (): number => 0, asphalt = (): 'asphalt' => 'asphalt';
  let maxGridDrift = 0;
  for (let t = 0; t < 3; t += dt) c.step(dt, t, flat, asphalt, [], ps, true);
  for (const r of grid) if (!r.isPlayer) maxGridDrift = Math.max(maxGridDrift, Math.hypot(r.state.pos.x - at0.get(r.id)!.x, r.state.pos.z - at0.get(r.id)!.z));
  let maxYawErr5 = 0, maxLaneDrift5 = 0, maxLat10 = 0, minGap10 = Infinity, minV5 = Infinity;
  for (let k = 1; k <= 600; k++) {
    c.step(dt, 3 + k * dt, flat, asphalt, [], ps, false);
    const ai = grid.filter((r) => !r.isPlayer);
    for (const r of ai) {
      const { yawErr, lat } = trackYawAt(c, r, r.state);
      if (k <= 300) maxYawErr5 = Math.max(maxYawErr5, Math.abs(yawErr));
      if (k * dt <= LAUNCH_HOLD_S) maxLaneDrift5 = Math.max(maxLaneDrift5, Math.abs(lat - at0.get(r.id)!.lane));
      maxLat10 = Math.max(maxLat10, Math.abs(lat));
    }
    if (k === 300) for (const r of ai) minV5 = Math.min(minV5, r.state.speedMps);
    for (let i = 0; i < grid.length; i++) for (let j = i + 1; j < grid.length; j++) {
      const a = grid[i].isPlayer ? ps : grid[i].state, b = grid[j].isPlayer ? ps : grid[j].state;
      minGap10 = Math.min(minGap10, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    }
  }
  return { maxGridDrift, maxYawErr5, maxLaneDrift5, maxLat10, minGap10, minV5 };
}

test('a closed lap whose last point repeats its first: no loop at the seam, the grid lines up down the road', () => {
  const c = new CompetitionEngine() as Eng;
  const grid = c.createGrid(loopWithRepeatedEnd(), [CARS.kestrel], () => 0, { includePlayer: true, totalCars: 6 });
  const s = (c as unknown as { samples: { tanX: number; tanZ: number }[] }).samples;
  for (let i = 0; i < s.length; i++) { const a = s[i], b = s[(i + 1) % s.length]; assert.ok(a.tanX * b.tanX + a.tanZ * b.tanZ > 0.9, `tangent flips at sample ${i}`); }
  for (const r of grid) assert.ok(Math.abs(trackYawAt(c, r, r.state).yawErr) < 0.05, `${r.id} faces the road`);
});

test('Superior Range lap: closed without repeating its first point, the grid clear of the Glacier Pass hairpin', (t) => {
  const pts = superiorLap();
  if (!pts) { t.skip('scenic_roads.json not checked out'); return; }
  assert.ok(pts[0].distanceTo(pts[pts.length - 1]) > 1, 'last point repeats the first');
  // 12 cars stand up to ~56 m back: everything within 70 m behind the line runs one way (no leg of the hairpin alongside)
  let d = 0;
  for (let i = pts.length - 1; i > 0 && d < 70; i--) {
    const a = pts[i - 1], b = pts[i], c0 = pts[0], c1 = pts[3];
    const dot = ((b.x - a.x) * (c1.x - c0.x) + (b.z - a.z) * (c1.z - c0.z)) / (Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(c1.x - c0.x, c1.z - c0.z));
    assert.ok(dot > 0.8, `the lap turns ${Math.acos(Math.max(-1, dot)).toFixed(2)} rad ${d.toFixed(0)} m behind the line`);
    d += Math.hypot(b.x - a.x, b.z - a.z);
  }
});

test('Superior Range grid: every slot faces down the road, rows 4-9 m apart in order, nobody overlapping', (t) => {
  const pts = superiorLap();
  if (!pts) { t.skip('scenic_roads.json not checked out'); return; }
  for (const n of [6, 12]) {
    const c = new CompetitionEngine() as Eng;
    const grid = c.createGrid(pts, [CARS.kestrel, CARS.aurelia], () => 0, { includePlayer: true, totalCars: n });
    for (const r of grid) assert.ok(Math.abs(trackYawAt(c, r, r.state).yawErr) < 0.2, `${n} cars: ${r.id} yaw off the road by ${trackYawAt(c, r, r.state).yawErr.toFixed(2)}`);
    for (let i = 0; i < grid.length; i++) for (let j = i + 1; j < grid.length; j++) {
      const d = grid[i].state.pos.distanceTo(grid[j].state.pos);
      assert.ok(d > 4, `${n} cars: ${grid[i].id} and ${grid[j].id} only ${d.toFixed(2)} m apart`);
    }
    // each slot is further back than the one before it (distance behind the line along the lap)
    for (let i = 1; i < grid.length; i++) assert.ok(grid[i].splineT < grid[i - 1].splineT, `${n} cars: slot ${i} not behind slot ${i - 1}`);
  }
});

for (const [name, lap] of [['a plain loop', loopWithRepeatedEnd], ['Superior Range', superiorLap]] as const) {
  for (const n of [6, 12]) {
    test(`${name}, ${n} cars: hold the grid through the lights, launch straight in lane through the hold, stay on the road and apart for 10 s`, (t) => {
      const pts = lap();
      if (!pts) { t.skip('scenic_roads.json not checked out'); return; }
      const r = runStart(pts, n);
      t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(2)]))));
      assert.ok(r.maxGridDrift < 0.01, `rolled ${r.maxGridDrift.toFixed(3)} m on the grid`);
      assert.ok(r.maxYawErr5 < 0.35, `heading ${r.maxYawErr5.toFixed(2)} rad off the road in the first 5 s`);
      assert.ok(r.maxLaneDrift5 < 1.2, `left its grid lane by ${r.maxLaneDrift5.toFixed(2)} m before the launch hold ended`);
      assert.ok(r.maxLat10 < 5.2, `${r.maxLat10.toFixed(2)} m off the centre line (road half width 5.2 m) in the first 10 s`);
      assert.ok(r.minGap10 > 2.2, `two cars came ${r.minGap10.toFixed(2)} m apart (centres)`);
      assert.ok(r.minV5 > 15, `a car was still at ${r.minV5.toFixed(1)} m/s 5 s after the lights`);
    });
  }
}
