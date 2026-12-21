import test from 'node:test';
import assert from 'node:assert/strict';
import { ProbeGrid, type ProbeGridMeta } from '../src/probeGrid';
import { bakeIrradianceProbes, type BakeLightSource } from '../../../services/gamestudio/compiler/lightBaker';
import { RadianceSample } from '../../../playkit/world/radianceSample';
import {
  BAND_DIRS, boxOccluder, evalFlatSH, localBands, openSkyReference, sampleLocal, newLocalSample, type Box, type RGB,
} from '../../../playkit/world/radiance/localRadiance';
import { RadianceCache } from '../../../playkit/world/radiance/radianceCache';

// ---- a small real bake: ground, a 40 m tower, a closed 10 m room; sun low from the west ----------------------------------------
const TOWER: Box = { min: [20, 0, -10], max: [30, 40, 30] };
const ROOM: Box = { min: [3, 0, 16], max: [14, 10, 29] };

function boxTris(b: Box, pos: number[], idx: number[]): void {
  const v0 = pos.length / 3, [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  for (const [x, y, z] of [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]) pos.push(x, y, z);
  for (const [a, b2, c, d] of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) idx.push(v0 + a, v0 + b2, v0 + c, v0 + a, v0 + c, v0 + d);
}

function toHalf(v: number): number {
  if (Number.isNaN(v)) return 0x7e00;
  const f = new Float32Array([v]), u = new Uint32Array(f.buffer)[0];
  const s = (u >> 16) & 0x8000, e = ((u >> 23) & 0xff) - 127 + 15, m = u & 0x7fffff;
  if (e <= 0) return s;
  if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | Math.round(m / 8192);
}

const NX = 23, NZ = 9, LAYERS = [1.5, 6, 20], ORIGIN: [number, number, number] = [-20, 0, -10], SP = 5;
const SUN: BakeLightSource = { kind: 'directional', vec: [-1, 0.7, 0], color: [1, 1, 1], intensity: Math.PI };

function bakeScene(): ProbeGrid {
  const pos: number[] = [-200, 0, -200, 250, 0, -200, 250, 0, 200, -200, 0, 200], idx: number[] = [0, 2, 1, 0, 3, 2];
  boxTris(TOWER, pos, idx); boxTris(ROOM, pos, idx);
  const sceneMesh = { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
  const probePositions: { id: string; position: [number, number, number] }[] = [];
  for (let l = 0; l < LAYERS.length; l++) for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    probePositions.push({ id: `${l}.${z}.${x}`, position: [ORIGIN[0] + x * SP, LAYERS[l], ORIGIN[2] + z * SP] });
  }
  const sky = bakeIrradianceProbes({ sceneMesh, probePositions, lights: [], raysPerProbe: 64 });
  const sun = bakeIrradianceProbes({ sceneMesh, probePositions, lights: [SUN], skyColor: [0, 0, 0], groundColor: [0, 0, 0], raysPerProbe: 64 });
  const n = probePositions.length, groundBytes = NX * NZ * 4, probeOffset = groundBytes;
  const buf = new ArrayBuffer(probeOffset + n * 54 * 2);
  const dv = new DataView(buf, probeOffset);
  for (let p = 0; p < n; p++) for (let i = 0; i < 9; i++) for (let c = 0; c < 3; c++) {
    dv.setUint16((p * 54 + i * 3 + c) * 2, toHalf(sky.probes[p].sh[i][c]), true);
    dv.setUint16((p * 54 + 27 + i * 3 + c) * 2, toHalf(sun.probes[p].sh[i][c]), true);
  }
  const meta: ProbeGridMeta = { version: 1, encoding: 'sh2-rgb-f16-x2', layerMode: 'terrain', origin: ORIGIN, spacing: [SP, null, SP], layers: LAYERS, dims: [NX, LAYERS.length, NZ], groundBytes, probeOffset, sunDir: [-1, 0.7, 0] };
  return new ProbeGrid(meta, buf);
}

const grid = bakeScene();
const ONE: RGB = [1, 1, 1];
const luma = (b: Float32Array, band: number) => 0.2126 * b[band * 3] + 0.7152 * b[band * 3 + 1] + 0.0722 * b[band * 3 + 2];

test('without options the local blend is the same trilinear sample the game uses today', () => {
  const s = sampleLocal(grid, 12.3, 4.1, 7.7, {}, newLocalSample());
  const ref = grid.sampleSH(12.3, 4.1, 7.7, [1, 1, 1], [0, 0, 0], [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  for (let i = 0; i < 9; i++) for (let c = 0; c < 3; c++) assert.ok(Math.abs(s.sky[i * 3 + c] - ref[i][c]) < 1e-6);
  assert.ok(Math.abs(s.coverage - 1) < 1e-9);
});

test('the precomputed band weights give exactly what evaluateSH9 gives', () => {
  const sky: RGB = [0.9, 1, 1.2], sun: RGB = [1.3, 1.1, 0.7];
  const fast = new Float32Array(9);
  const r = localBands(grid, 17, 4, 12, sky, sun, {}, fast);
  const s = sampleLocal(grid, 17, 4, 12, {}, newLocalSample());
  for (let b = 0; b < 3; b++) for (let c = 0; c < 3; c++) {
    let e = 0, ref = 0;
    for (const d of BAND_DIRS[b]) {
      e += evalFlatSH(s.sky, 0, d)[c] * sky[c] + evalFlatSH(s.sun, 0, d)[c] * sun[c];
      const o = openSkyReference(grid, d); ref += o.sky[c] * sky[c] + o.sun[c] * sun[c];
    }
    const want = 1 + (Math.min(2, Math.max(0.2, e / ref)) - 1) * r.weight;
    assert.ok(Math.abs(fast[b * 3 + c] - want) < 1e-5, `band ${b} ch ${c}: ${fast[b * 3 + c]} vs ${want}`);
  }
});

test('two neighbouring facades: the one in the tower shadow gets less bounce than the sunlit one (one focus sample cannot)', () => {
  const facing: RGB = [0, 0, 1];
  const lit = new Float32Array(9), shade = new Float32Array(9);
  localBands(grid, 10, 3, 5, ONE, ONE, { normal: facing }, lit);
  localBands(grid, 40, 3, 5, ONE, ONE, { normal: facing }, shade);
  // ground bounce (down) and horizon both drop in the shadow
  assert.ok(luma(shade, 1) < luma(lit, 1) * 0.85, `down: shade ${luma(shade, 1)} vs lit ${luma(lit, 1)}`);
  assert.ok(luma(shade, 2) < luma(lit, 2) * 0.9, `horizon: shade ${luma(shade, 2)} vs lit ${luma(lit, 2)}`);
  // today's path: one sample at the focus, the same answer for both facades
  const focus = new RadianceSample();
  focus.update(grid, 25, 4.8, 5, ONE, ONE);
  const a = focus.irradiance([0, -1, 0]), b = focus.irradiance([0, -1, 0]);
  assert.deepEqual(a, b);
  for (const v of [...lit, ...shade]) assert.ok(v >= 0.2 && v <= 2);
});

test('no light leaks through a wall: probes inside a closed room drop out of an outside facade', () => {
  const room = boxOccluder([ROOM, TOWER]);
  const out: RGB = [-1, 0, 0];
  const naive = new Float32Array(9), fixed = new Float32Array(9), truth = new Float32Array(9);
  localBands(grid, 2.4, 3, 22.5, ONE, ONE, {}, naive);                                   // plain trilinear: half the weight on probes inside the room
  localBands(grid, 2.4, 3, 22.5, ONE, ONE, { normal: out, occluder: room }, fixed);
  localBands(grid, 0, 3, 22.5, ONE, ONE, {}, truth);                                       // the outside probe column itself
  for (const band of [0, 2]) {
    const n = Math.abs(luma(naive, band) - luma(truth, band)), f = Math.abs(luma(fixed, band) - luma(truth, band));
    assert.ok(n > 0.08, `band ${band}: the naive blend should visibly leak (${n})`);
    assert.ok(f < n * 0.2, `band ${band}: leak ${f} not under a fifth of ${n}`);
  }
});

test('night and dusk: zero light stays neutral; a dead sun leaves only the sky set', () => {
  const night = new Float32Array(9), dusk = new Float32Array(9);
  localBands(grid, 40, 3, 5, [0, 0, 0], [0, 0, 0], {}, night);
  for (const v of night) assert.equal(v, 1);
  localBands(grid, 40, 3, 5, ONE, [0, 0, 0], {}, dusk);
  for (const v of dusk) { assert.ok(Number.isFinite(v)); assert.ok(v >= 0.2 && v <= 2); }
  const day = new Float32Array(9);
  localBands(grid, 40, 3, 5, ONE, ONE, {}, day);
  assert.notDeepEqual([...dusk], [...day]);                                                   // the sun bounce really is a separate set
});

test('tunnels: below the terrain the grid steps aside and reports enclosed', () => {
  const deep = new Float32Array(9), shallow = new Float32Array(9), open = new Float32Array(9);
  const r = localBands(grid, 40, -6, 5, ONE, ONE, {}, deep);
  assert.equal(r.enclosed, true); assert.equal(r.weight, 0);
  for (const v of deep) assert.equal(v, 1);
  const rs = localBands(grid, 40, -1.5, 5, ONE, ONE, {}, shallow);                           // 1.5 m down: half faded
  const ro = localBands(grid, 40, 3, 5, ONE, ONE, {}, open);
  assert.ok(rs.weight > 0 && rs.weight < ro.weight);
});

test('missing probes are skipped and the rest renormalised', () => {
  const g2 = bakeScene();
  const before = new Float32Array(9), after = new Float32Array(9);
  localBands(g2, 41, 3, 6, ONE, ONE, {}, before);
  const base = ((0 * NZ + 3) * NX + 12) * 54;                                                 // layer 0, z=5, x=40
  for (let i = 0; i < 54; i++) g2.sh[base + i] = NaN;
  const r = localBands(g2, 41, 3, 6, ONE, ONE, {}, after);
  for (const v of after) assert.ok(Number.isFinite(v));
  assert.ok(r.weight < 1 && r.weight > 0.5);
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(after[i] - before[i]) < 0.35);
});

test('grid edges and outside fade to neutral', () => {
  const b = new Float32Array(9);
  assert.equal(localBands(grid, ORIGIN[0], 3, 5, ONE, ONE, {}, b).weight, 0);
  for (const v of b) assert.equal(v, 1);
  assert.equal(localBands(grid, -500, 3, 5, ONE, ONE, {}, b).weight, 0);
  const near = localBands(grid, ORIGIN[0] + 2.5, 3, 5, ONE, ONE, {}, b).weight;
  const core = localBands(grid, 10, 3, 5, ONE, ONE, {}, b).weight;
  assert.ok(near > 0 && near < core);
});

test('cache: a per-frame budget, nearest first, and no re-sampling when nothing changed', () => {
  const c = new RadianceCache(boxOccluder([ROOM, TOWER]));
  c.addGrid(grid);
  for (let i = 0; i < 40; i++) c.add(`b${i}`, -15 + i * 2.4, 3, 5);
  assert.equal(c.pending, 40);
  assert.equal(c.step(-15, 5, 6), 6);
  for (let i = 0; i < 6; i++) assert.equal(c.get(`b${i}`)!.samples, 1);                      // the six nearest the camera
  assert.equal(c.get('b39')!.samples, 0);
  while (c.pending) c.step(-15, 5, 6);
  assert.equal(c.step(-15, 5, 6), 0);
  c.setLighting([1.01, 1, 1], [1, 1, 1]);                                                      // under the 1/32 step: nothing
  assert.equal(c.pending, 0);
  c.setLighting([1, 1, 1], [0.6, 0.5, 0.4]);                                                   // dusk: everything again
  assert.equal(c.pending, 40);
  while (c.pending) c.step(0, 5, 10);
  c.move('b3', 50, 3, 5);
  assert.equal(c.pending, 1);
  c.remove('b3');
  assert.equal(c.pending, 0);
  for (let i = 0; i < 40; i++) { const it = c.get(`b${i}`); if (it) assert.ok(it.samples <= 2); }
});
