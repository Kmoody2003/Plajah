// The tunnel registry: depth inside the tube (0 at and beyond the portals, 1 thirty metres in), the tube's footprint and the cutting's (no vegetation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerTunnelFootprint, tunnelDepth, inTunnelTube, inTunnelCut, TunnelEye } from '../src/tunnelKit';

// a straight 200 m tunnel along +x at y = 10, rings every 5 m
const rings = Array.from({ length: 41 }, (_, i) => ({ x: 1000 + i * 5, y: 10, z: 500, nx: 0, nz: 1 }));
registerTunnelFootprint({ id: 'test', rings, footHalf: 40, wallHalf: 8.9, wallH: 3, rise: 3.4 });

test('depth: 0 outside the portals, ramps to 1 thirty metres in, 0 above the rock', () => {
  assert.equal(tunnelDepth(990, 11, 500), 0);
  assert.equal(tunnelDepth(1000, 11, 500), 0);
  assert.ok(tunnelDepth(1015, 11, 500) > 0.3 && tunnelDepth(1015, 11, 500) < 0.7);
  assert.equal(tunnelDepth(1100, 11, 500), 1);
  assert.equal(tunnelDepth(1100, 30, 500), 0);            // over the mountain
  assert.equal(tunnelDepth(1100, 11, 520), 0);            // beside the tube, in the rock
});
test('tube and cutting footprints', () => {
  assert.ok(inTunnelTube(1100, 503));
  assert.ok(!inTunnelTube(1100, 515));
  assert.ok(inTunnelCut(1100, 535));
  assert.ok(!inTunnelCut(1100, 545));
  assert.ok(!inTunnelCut(900, 500));
});
test('the eye opens slowly going in and closes fast coming out', () => {
  const eye = new TunnelEye(1.35);
  let g = 1;
  for (let i = 0; i < 30; i++) g = eye.step(1 / 60, 1);    // half a second in
  assert.ok(g > 1 && g < 2 ** 0.6, `half a second in: ${g}`);
  for (let i = 0; i < 300; i++) g = eye.step(1 / 60, 1);
  assert.ok(g > 2 ** 1.2);
  for (let i = 0; i < 60; i++) g = eye.step(1 / 60, 0);    // a second out
  assert.ok(g < 2 ** 0.15, `a second out: ${g}`);
});
