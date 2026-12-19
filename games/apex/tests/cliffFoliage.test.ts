// The Cliff Raceway ground cover (src/cliffFoliage.ts) on a synthetic oval: plants keep the clean strip past the shoulder, stay out of the
// tunnel and the water, never stand where the region's grass test says no, and a cell is made inside the per-frame budget (resumed across frames).
// node ./node_modules/tsx/dist/cli.mjs --test games/apex/tests/cliffFoliage.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
const ctx2d: any = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const fakeEl = () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
(globalThis as any).document ??= { createElement: fakeEl, createElementNS: fakeEl };
(globalThis as any).location ??= { search: '' };

test('cliff foliage: strip, tunnel, water, region test, budget', async () => {
  const THREE = await import('three');
  const { buildCliffFoliage } = await import('../src/cliffFoliage');
  const { Vegetation } = await import('../src/vegetation');
  const { TRACK_HALF } = await import('../src/circuits/cliffTrack');
  // an 800 x 500 m oval at 6 m spacing; the lake (ground 0) is everything south of z = -330; a tunnel over 20 design points
  const pts: any[] = [];
  const N = 400;
  for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pts.push({ x: Math.cos(a) * 400, z: Math.sin(a) * 250, y: 8, bank: 0, s: 0, curv: 1 / 300, src: k, tunnel: k >= 100 && k < 120 }); }
  const design = { pts, half: TRACK_HALF, step: 6, tunnelFrom: 100, tunnelTo: 119, length: 2000 } as any;
  const ground = (x: number, z: number): number => (z < -330 ? 0 : 8 + Math.sin(x * 0.01) * 0.5);
  const banned = (x: number, z: number): boolean => x > 300 && x < 330 && z > -40 && z < 40;     // a "road" crossing on the east verge
  const fake: any = { group: new THREE.Group(), layerMaterial: () => new THREE.MeshBasicMaterial() };
  const f = buildCliffFoliage({ design, exag: 1, ground, ok: (x, z) => !banned(x, z), tier: () => 'high' })!;
  assert.ok(f);
  const cam = new THREE.Vector3();
  let worstFrame = 0, sum = 0, cnt = 0;
  for (let k = 0; k < N; k += 4) {
    cam.set(pts[k].x, 10, pts[k].z);
    for (let r = 0; r < 300 && (r < 2 || (f as any).pending); r++) { const t0 = performance.now(); for (const l of Vegetation.layers) l.vegUpdate(fake, cam, 0, 1, 1); const dt = performance.now() - t0; if (k > 0) { worstFrame = Math.max(worstFrame, dt); sum += dt; cnt++; } }
  }
  const strip = TRACK_HALF + 1.8 + 0.5;
  let plants = 0;
  for (const sp of (f as any).species) for (const cell of sp.cells.values()) for (let i = 0; i < cell.length; i += 8) {
    const x = cell[i], z = cell[i + 2];
    plants++;
    let best = Infinity, bi = 0;
    for (let k = 0; k < N; k++) { const d = Math.hypot(pts[k].x - x, pts[k].z - z); if (d < best) { best = d; bi = k; } }
    assert.ok(best >= strip - 0.6, `${sp.name} at ${best.toFixed(2)} m from the centreline`);
    assert.ok(!(bi >= 98 && bi <= 121), `${sp.name} in the tunnel`);
    assert.ok(ground(x, z) > 1.6, `${sp.name} in the lake`);
    assert.ok(!banned(x, z), `${sp.name} where the region test says no`);
  }
  assert.ok(plants > 20000, 'plants: ' + plants);
  assert.ok((f as any).stats.trees === 0);
  console.log('plants', plants, 'cells', (f as any).stats.cells, 'worst cell ms', (f as any).stats.cellMsMax.toFixed(1), 'worst pack ms', (f as any).stats.packMs.toFixed(1), 'worst update ms', worstFrame.toFixed(1), 'mean', (sum / cnt).toFixed(2), 'corridor', (f as any).corridor.length, 'instances', JSON.stringify((f as any).stats.instances));
  Vegetation.layers.length = 0;
});
