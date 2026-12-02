// Apex level crossings: the road meets the rails flush (roadGrade.ts gradeRoads `fixed`, sim/rail.ts levelCrossingPatches).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeRoads } from '../games/apex/src/roadGrade';
import { GRID } from '../games/apex/src/grid';

test('a country road over a level crossing holds the rail-panel height across the deck and ramps to it on curves', () => {
  const W = 200, H = 200, mpp = 2;
  const h = new Float32Array(W * H).fill(20);                    // flat country at 20 m
  // the track runs north-south through x = 0 on a bank: rail panel at 20.8 (0.8 m proud of the land, as the crossings were)
  const railY = 20.8;
  let prof: Float32Array | null = null;
  gradeRoads(h, W, H, mpp, [{ cls: 'rural', half: 3.6, design: true, xz: [[-190 + GRID.ox, GRID.oz], [190 + GRID.ox, GRID.oz]], onProfile: (p) => { prof = p; } }], () => false, undefined,
    [{ x: GRID.ox, z: GRID.oz, ax: 0, az: 1, along: 7, across: 7, y: railY, slope: 0 }]);
  assert.ok(prof);
  const pts = Array.from({ length: prof!.length / 3 }, (_, k) => ({ x: prof![k * 3] - GRID.ox, y: prof![k * 3 + 2] }));
  const onDeck = pts.filter((p) => Math.abs(p.x) <= 4);
  assert.ok(onDeck.length >= 1, 'a sample on the deck');
  for (const p of onDeck) assert.ok(Math.abs(p.y - railY) < 0.03, `flush with the rails at x=${p.x.toFixed(1)}: ${p.y.toFixed(3)}`);
  // no step: neighbouring 6 m samples within the rural grade cap, and far out the road is back on its own grade
  for (let i = 1; i < pts.length; i++) assert.ok(Math.abs(pts[i].y - pts[i - 1].y) / Math.max(0.5, pts[i].x - pts[i - 1].x) < 0.1, `grade at ${pts[i].x.toFixed(0)}`);
  const far = pts.filter((p) => Math.abs(p.x) > 150);
  for (const p of far) assert.ok(Math.abs(p.y - 20) < 0.6, `back down by ${p.x.toFixed(0)}: ${p.y.toFixed(2)}`);
});
