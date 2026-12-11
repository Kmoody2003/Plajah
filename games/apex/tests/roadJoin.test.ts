import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinRoadEnds, type JoinRoad } from '../src/civil/roadJoin';

/** the tightest radius along a polyline (each point's circumradius with its neighbours, as degrees of turn per metre) and the biggest gap between points */
function worst(src: number[][]): { degPerM: number; gap: number } {
  let degPerM = 0, gap = 0;
  for (let i = 1; i < src.length; i++) gap = Math.max(gap, Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]));
  // resampled every metre, each point's circle through the points 3 m either side (uneven point spacing doesn't read as a kink)
  const xz: number[][] = [src[0]];
  for (let i = 1; i < src.length; i++) { const a = src[i - 1], b = src[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 1; t <= L; t += 1) xz.push([a[0] + (b[0] - a[0]) * (t / L), a[1] + (b[1] - a[1]) * (t / L)]); }
  for (let i = 3; i + 3 < xz.length; i++) {
    const a = xz[i - 3], b = xz[i], c = xz[i + 3];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
    if (ab < 0.3 || bc < 0.3) continue;
    const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    if (area2 < 1e-9) continue;
    const R = (ab * bc * ca) / (2 * area2);
    degPerM = Math.max(degPerM, 180 / Math.PI / R);
  }
  return { degPerM, gap };
}

test('two road ends meeting in a V become one switchback: both end on the same point, and the turn is a drivable radius', () => {
  // A comes north-east into (0,0); B leaves west from it (stored ending at the joint, from the west)
  const A: JoinRoad = { xz: [], y: [], bank: [] }, B: JoinRoad = { xz: [], y: [], bank: [] };
  for (let s = 120; s >= 0; s -= 4) { A.xz.push([-s * 0.6, s * 0.8]); A.y.push(70); A.bank!.push(0); }
  for (let s = 120; s >= 0; s -= 4) { B.xz.push([-s - 3, 0]); B.y.push(70 + s * 0.05); B.bank!.push(0); }
  const joins = joinRoadEnds([A, B], { radius: 16 });
  assert.equal(joins.length, 1);
  assert.ok(joins[0].turnDeg > 90, `turn ${joins[0].turnDeg}`);
  const ea = A.xz[A.xz.length - 1], eb = B.xz[B.xz.length - 1];
  assert.ok(Math.hypot(ea[0] - eb[0], ea[1] - eb[1]) < 1e-6, 'both end on the bend\'s middle');
  const lap = [...A.xz, ...[...B.xz].reverse().slice(1)];
  const w = worst(lap);
  assert.ok(w.degPerM < 360 / (2 * Math.PI * 12), `sharpest ${w.degPerM.toFixed(2)} deg/m: no tighter than a 12 m radius`);
  assert.equal(A.xz.length, A.y.length); assert.equal(B.xz.length, B.bank!.length);
});

test('ends that run on smoothly, or are far apart, are left alone', () => {
  const A: JoinRoad = { xz: [[-100, 0], [-50, 0], [0, 0]], y: [0, 0, 0] }, B: JoinRoad = { xz: [[100, 0], [50, 0], [1, 0]], y: [0, 0, 0] };
  assert.equal(joinRoadEnds([A, B]).length, 0);
  const C: JoinRoad = { xz: [[0, 100], [0, 50], [0, 20]], y: [0, 0, 0] };
  assert.equal(joinRoadEnds([A, C]).length, 0);
});

test('the Superior Range Circuit\'s north turn: the highway and Glacier Pass joined by a real hairpin', () => {
  const roads = (JSON.parse(readFileSync(new URL('../../../public/games/apex/region/scenic_roads.json', import.meta.url), 'utf8')) as { roads: (JoinRoad & { name: string })[] }).roads;
  const joins = joinRoadEnds(roads);
  const hw = roads.findIndex((r) => r.name === 'Superior Coast Highway'), gp = roads.findIndex((r) => r.name === 'Glacier Pass');
  const j = joins.find((q) => (q.a === hw && q.b === gp) || (q.a === gp && q.b === hw));
  assert.ok(j, `joined: ${JSON.stringify(joins)}`);
  const H = roads[hw], G = roads[gp];
  const lapTurn = [...H.xz.slice(-40), ...[...G.xz].reverse().slice(1, 40)];
  const w = worst(lapTurn);
  assert.ok(w.degPerM < 360 / (2 * Math.PI * 12), `sharpest ${w.degPerM.toFixed(2)} deg/m`);
  assert.ok(w.gap < 6, `point gap ${w.gap.toFixed(1)}`);
});
