// The tunnel registry: depth inside the tube (0 at and beyond the portals, 1 thirty metres in), the tube's footprint and the cutting's (no vegetation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerTunnelFootprint, tunnelDepth, inTunnelTube, inTunnelCut, TunnelEye, sealTunnelGround } from '../src/tunnelKit';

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
test('the ground in and beside the tube is lowered to its floor, nowhere else', () => {
  // a 6 m grid centred on (1100, 500): 101 x 101 cells, the hill 30 m up everywhere
  const W = 101, H = 101, mpp = 6, ox = 1100, oz = 500, h = new Float32Array(W * H).fill(40);
  const n = sealTunnelGround(h, W, H, mpp, ox, oz, 1, 18);
  const at = (x: number, z: number): number => h[Math.round((z - oz) / mpp + H / 2) * W + Math.round((x - ox) / mpp + W / 2)];
  assert.ok(n > 0);
  assert.ok(Math.abs(at(1100, 500) - 9.65) < 1e-4);       // the floor: road 10, less 0.35
  assert.ok(Math.abs(at(1100, 518) - 9.65) < 1e-4);       // ~21 m out: within wall 8.9 + 18
  assert.equal(at(1100, 536), 40);                         // ~33 m out: the hill
  assert.equal(at(980, 500), 40);                          // before the portal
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

test('a hairpin under the ridge: the ground goes under the lower leg, not the nearer upper one', () => {
  // two legs 16 m apart (the upper one 8 m higher) joined by a turn; a cell beside the lower leg is nearer the upper leg's centre line
  const rings: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
  for (let i = 0; i <= 40; i++) rings.push({ x: 3000 + i * 5, y: 10 + i * 0.1, z: 3000, nx: 0, nz: 1 });
  for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; rings.push({ x: 3200 + Math.sin(a) * 8, y: 14 + k * 0.1, z: 3008 - Math.cos(a) * 8, nx: -Math.sin(a), nz: Math.cos(a) }); }
  for (let i = 40; i >= 0; i--) rings.push({ x: 3000 + i * 5, y: 18 + (40 - i) * 0.1, z: 3016, nx: 0, nz: -1 });
  registerTunnelFootprint({ id: 'hairpin', rings, footHalf: 30, wallHalf: 5.6, wallH: 4.6, rise: 2.6 });
  const W = 201, H = 201, mpp = 2, ox = 3100, oz = 3008, h = new Float32Array(W * H).fill(60);
  sealTunnelGround(h, W, H, mpp, ox, oz, 1, 12);
  const at = (x: number, z: number): number => h[Math.round((z - oz) / mpp + H / 2) * W + Math.round((x - ox) / mpp + W / 2)];
  assert.ok(at(3100, 3010) <= 12 - 0.35 + 1e-3, `between the legs ${at(3100, 3010)}`);   // 10 m off the lower leg, 6 m off the upper
  assert.ok(at(3100, 3000) <= 12 - 0.35 + 1e-3);
});
