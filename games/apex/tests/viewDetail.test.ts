import test from 'node:test';
import assert from 'node:assert/strict';
import { detailCost, surfaceVisibility } from '../../../playkit/world/viewDetail';

test('contact zone stays ahead of forward trees and top-down views remain radial', () => {
  assert.equal(detailCost(576, -24, 24), 576);
  assert.ok(detailCost(625, 25, 24) > 576);
  assert.equal(detailCost(3600, 0, 24), 3600);
  assert.ok(detailCost(3600, 60, 24) < detailCost(2500, -50, 24));
});
test('occlusion preserves more direct light than ambient fill', () => {
  for (const v of Object.values(surfaceVisibility)) {
    assert.ok(v.ambientFloor > 0 && v.directFloor <= 1 && v.directFloor >= v.ambientFloor);
  }
});

import { InstanceClusters } from '../../../playkit/world/instanceClusters';
test('cluster bounds preserve the exact visible circle across negative coordinates and seams', () => {
  const points = Array.from({ length: 4000 }, (_, i) => ({ x: i * 73 % 601 - 300, z: i * 37 % 571 - 285, i }));
  const grid = new InstanceClusters<typeof points[number]>();
  for (const p of points) grid.add(p);
  const out: (typeof points)[] = [];
  for (const [x,z,r] of [[0,0,260], [-80,80,64], [160,-160,80], [-300,-285,0], [9999,0,80]]) {
    grid.query(x,z,r,out);
    const inside = (p: typeof points[number]) => (p.x-x)**2 + (p.z-z)**2 <= r*r;
    assert.deepEqual(out.flat().filter(inside).map(p=>p.i).sort(), points.filter(inside).map(p=>p.i).sort());
  }
});
