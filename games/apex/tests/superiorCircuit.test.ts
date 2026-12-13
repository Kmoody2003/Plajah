// The Superior Range Circuit: Glacier Pass meets the coast highway in a T (not a merge), the lap is stitched without repeated points, and the rivals'
// racing line stays defined when a circuit does carry a repeated point.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

type Road = { name: string; half: number; xz: number[][]; y: number[] };
const roads = (JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/scenic_roads.json', import.meta.url), 'utf8')) as { roads: Road[] }).roads;
const hw = roads.find((r) => r.name === 'Superior Coast Highway')!, gp = roads.find((r) => r.name === 'Glacier Pass')!;
const dmin = (p: number[], xz: number[][]): number => Math.min(...xz.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
const heading = (a: number[], b: number[]): number => Math.atan2(b[0] - a[0], b[1] - a[1]);
const turn = (a: number, b: number): number => Math.abs(((b - a) * 180 / Math.PI + 540) % 360 - 180);

/** the lap as region.ts stitches it */
function lap(): { xz: number[][]; j: number; g: number } {
  const j0 = gp.xz[0];
  let j = 0, best = 1e18;
  hw.xz.forEach((p, i) => { const d = (p[0] - j0[0]) ** 2 + (p[1] - j0[1]) ** 2; if (d < best) { best = d; j = i; } });
  const g = Math.min(hw.xz.length - 1, j + 40);
  return { xz: [...hw.xz.slice(g), ...gp.xz.slice(0, -1).reverse(), ...hw.xz.slice(j + 1, g)], j, g };
}

test('Superior Range: Glacier Pass leaves the highway square on, at its height, and never runs beside it or crosses it', () => {
  const { j } = lap();
  assert.ok(dmin(gp.xz[0], hw.xz) < 0.5, 'the pass starts on the highway line');
  assert.ok(Math.abs(gp.y[0] - hw.y[j]) < 0.05, 'at the highway height');
  const a = turn(heading(hw.xz[j - 2], hw.xz[j + 2]), heading(gp.xz[0], gp.xz[3]));
  assert.ok(a > 60 && a < 120, `a T junction, not a merge (${a.toFixed(0)} deg)`);
  for (let i = 12; i < gp.xz.length - 40; i++) assert.ok(dmin(gp.xz[i], hw.xz) > 30, `the pass is clear of the highway at sample ${i}`);
});

test('Superior Range: the lap has no repeated point and no U-turn, and the grid is clear of the junction', () => {
  const { xz, j, g } = lap();
  const N = xz.length;
  for (let i = 0; i < N; i++) { const a = xz[i], b = xz[(i + 1) % N]; assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5, `segment ${i} has length`); }
  for (let i = 0; i < N; i++) assert.ok(turn(heading(xz[i], xz[(i + 1) % N]), heading(xz[(i + 10) % N], xz[(i + 11) % N])) < 160, `no U-turn at ${i}`);
  assert.ok((g - j) * 4 >= 150, 'the grid (up to 60 m behind the line) is 150 m+ past the T');
});

test('racing AI: a circuit with a repeated point still has a defined racing line', async () => {
  const THREE = await import('three');
  const { CompetitionEngine } = await import('../src/racingAI');
  const { CARS } = await import('../src/manufacturers');
  const pts: InstanceType<typeof THREE.Vector3>[] = [];
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * 400, 0, Math.sin(a) * 250)); }
  pts.push(pts[0].clone());                                         // closing point repeated
  pts.splice(10, 0, pts[10].clone());                               // and one inside
  const eng = new CompetitionEngine();
  const grid = eng.createGrid(pts, [CARS.kestrel, CARS.aurelia], () => 0, { totalLaps: 1, includePlayer: false, totalCars: 6 });
  for (const r of grid) for (const v of [r.state.pos.x, r.state.pos.z, r.state.yaw]) assert.ok(Number.isFinite(v), `${r.id} starts at a defined place and heading`);
});
