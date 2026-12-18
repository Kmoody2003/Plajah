import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPitRoad, pitFootprint, pitSection } from '../src/pitRoad';

/** a stadium oval: two 600 m straights joined by half circles of radius r, driven anticlockwise from the middle of the bottom straight */
function oval(len = 600, r = 120): { x: number; z: number }[] {
  const pts: { x: number; z: number }[] = [];
  for (let x = 0; x < len / 2; x += 10) pts.push({ x, z: 0 });
  for (let a = -Math.PI / 2; a < Math.PI / 2; a += 0.1) pts.push({ x: len / 2 + Math.cos(a) * r, z: r + Math.sin(a) * r });
  for (let x = len / 2; x > -len / 2; x -= 10) pts.push({ x, z: 2 * r });
  for (let a = Math.PI / 2; a < 1.5 * Math.PI; a += 0.1) pts.push({ x: -len / 2 + Math.cos(a) * r, z: r + Math.sin(a) * r });
  for (let x = -len / 2; x < 0; x += 10) pts.push({ x, z: 0 });
  return pts;
}
const flat = { groundH: () => 0, wet: () => false, blocked: () => false, bays: 10, minBays: 6, trackHalf: 7 };
const minDistToTrack = (route: { x: number; z: number }[], x: number, z: number): number => {
  let m = Infinity;
  for (let i = 1; i < route.length; i++) {
    const p = route[i - 1], q = route[i], dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / l2));
    m = Math.min(m, Math.hypot(p.x + dx * t - x, p.z + dz * t - z));
  }
  return m;
};

test('an oval gets its pit lane on the start straight, on the inside, clear of the track', () => {
  const route = oval();
  const plan = planPitRoad({ ...flat, route });
  assert.ok(plan, 'planned');
  assert.equal(plan!.inside, true);
  // inside of an anticlockwise loop driven along +x at z=0 is +z: the garages are at z > 0, on the straight
  const near = pitFootprint(plan!);
  assert.ok(near(0, 30, 0), 'garages behind the lane on the inside');
  assert.ok(!near(0, -30, 0), 'nothing on the outside');
  assert.ok(!near(0, 0, 0) && !near(150, 2, 0), 'nothing on the racing surface');
  for (const p of plan!.pts.slice(plan!.e0, plan!.e1 + 1)) assert.ok(Math.abs(p.z) < 1, 'the lane runs along the straight only');
});

test('never laid over another piece of track; no straight, no pit road', () => {
  // a second road 26 m inside the start straight: the inside is blocked, so the garages go outside, and never touch either road
  const route = oval();
  const inner = route.map((p) => ({ x: p.x, z: p.z }));
  const extra = [{ x: -400, z: 26 }, { x: 400, z: 26 }];
  const plan = planPitRoad({ ...flat, route: [...inner], blocked: (x, z) => minDistToTrack(extra, x, z) < 4 });
  assert.ok(plan && !plan.inside, 'moved to the outside');
  // a tight loop (no 160 m straight at the start) gets none
  const tight: { x: number; z: number }[] = [];
  for (let a = 0; a < Math.PI * 2; a += 0.05) tight.push({ x: Math.cos(a) * 90, z: Math.sin(a) * 90 });
  assert.equal(planPitRoad({ ...flat, route: tight }), null);
});

test('pit merges open at both ends and preserve the garage divider', () => {
  const plan = planPitRoad({...flat, route: oval()})!;
  for (const i of [plan.e0 + 5, plan.g0, plan.e1 - 5]) {
    const p = plan.pts[i];
    const section = pitSection(plan,p.x+p.hz*plan.side*7,p.z-p.hx*plan.side*7)!;
    assert.equal(section.merge, i!==plan.g0);
    assert.ok(section.outer > 7);
    assert.equal(pitSection(plan,p.x-p.hz*plan.side*7,p.z+p.hx*plan.side*7),undefined);
  }
});
