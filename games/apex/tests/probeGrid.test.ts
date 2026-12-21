import test from 'node:test';
import assert from 'node:assert/strict';
import { ProbeGrid, ProbeGridSet, type ProbeGridMeta } from '../src/probeGrid';

// float32 -> float16 (round to nearest; fine for test values)
function toHalf(v: number): number {
  const f = new Float32Array([v]), u = new Uint32Array(f.buffer)[0];
  const s = (u >> 16) & 0x8000, e = ((u >> 23) & 0xff) - 127 + 15, m = u & 0x7fffff;
  if (e <= 0) return s;
  if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | Math.round(m / 8192);
}

/** 2x2x2 grid, 8 m spacing, layers 0.5 / 3 m, ground at y=10; DC-only SH: sky = skyByLayer[l], sunBounce = bounce (sky x skyRgb + bounce x sunRgb at runtime) */
function makeGrid(skyByLayer: [number, number], bounce: number): ProbeGrid {
  const nx = 2, ny = 2, nz = 2, groundBytes = nx * nz * 4, probeOffset = groundBytes;
  const buf = new ArrayBuffer(probeOffset + nx * ny * nz * 54 * 2);
  new Float32Array(buf, 0, nx * nz).fill(10);
  const dv = new DataView(buf, probeOffset);
  for (let l = 0; l < ny; l++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const base = ((l * nz + z) * nx + x) * 54;
    for (let ch = 0; ch < 3; ch++) {
      dv.setUint16((base + ch) * 2, toHalf(skyByLayer[l]), true);          // sky c0
      dv.setUint16((base + 27 + ch) * 2, toHalf(bounce), true);            // sunBounce c0
    }
  }
  const meta: ProbeGridMeta = { version: 1, encoding: 'sh2-rgb-f16-x2', layerMode: 'terrain', origin: [100, 0, 200], spacing: [8, null, 8], layers: [0.5, 3], dims: [nx, ny, nz], groundBytes, probeOffset, sunDir: [0, 1, 0] };
  return new ProbeGrid(meta, buf);
}

const DC = 0.282095 * Math.PI;   // irradiance from a DC-only SH coefficient of 1

test('probe grid decodes f16 SH and adds the sun bounce scaled by the live sun', () => {
  const g = makeGrid([1, 1], 0.5);
  const e = g.irradiance(104, 10.5, 204, [0, 1, 0], [1, 1, 1], [2, 1, 0]);
  assert.ok(Math.abs(e[0] - DC * (1 + 0.5 * 2)) < 1e-3);
  assert.ok(Math.abs(e[1] - DC * (1 + 0.5 * 1)) < 1e-3);
  assert.ok(Math.abs(e[2] - DC * 1) < 1e-3);
});

test('the sky set scales by the live sky colour', () => {
  const g = makeGrid([1, 1], 0);
  const e = g.irradiance(104, 10.5, 204, [0, 1, 0], [0.5, 1, 2], [0, 0, 0]);
  assert.ok(Math.abs(e[0] - DC * 0.5) < 1e-3 && Math.abs(e[2] - DC * 2) < 1e-3);
});

test('layers are heights above the column ground, interpolated between', () => {
  const g = makeGrid([1, 3], 0);
  const at = (y: number) => g.irradiance(104, y, 204, [0, 1, 0], [1, 1, 1], [0, 0, 0])[0] / DC;
  assert.ok(Math.abs(at(10.5) - 1) < 1e-3);          // 0.5 m above ground: layer 0
  assert.ok(Math.abs(at(13) - 3) < 1e-3);            // 3 m: layer 1
  assert.ok(Math.abs(at(11.75) - 2) < 1e-3);         // halfway
  assert.ok(Math.abs(at(40) - 3) < 1e-3);            // above the top layer: clamped
});

test('grid set finds the block and fades at its edge', () => {
  const set = new ProbeGridSet();
  set.add(makeGrid([1, 1], 0));
  assert.equal(set.at(50, 50), null);
  const mid = set.at(104, 204)!;
  assert.ok(mid && mid.weight > 0.4);
  assert.equal(set.at(100, 204)!.weight, 0);
});

import { RadianceSample } from '../../../playkit/world/radianceSample';
test('one interpolation for six directions, invalidated on movement, source and light changes', () => {
  const grid = makeGrid([0.2,1], 0.4), sample = new RadianceSample();
  const rgb: [number,number,number] = [1,1,1];
  let calls = 0;
  const source = { sampleSH(...args: Parameters<ProbeGrid['sampleSH']>) { calls++; return grid.sampleSH(...args); } };
  for (const n of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]] as [number,number,number][]) {
    sample.update(source,104,11,204,rgb,rgb);
    assert.deepEqual(sample.irradiance(n),grid.irradiance(104,11,204,n,rgb,rgb));
  }
  assert.equal(calls,1);
  rgb[0] = 0.5;
  sample.update(source,104,11,204,rgb,rgb);
  sample.update(source,104,12,204,rgb,rgb);
  sample.update({...source},104,12,204,rgb,rgb);
  sample.invalidate();
  assert.throws(()=>sample.irradiance(rgb));
  assert.equal(calls,4);
});
