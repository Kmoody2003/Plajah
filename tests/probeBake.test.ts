import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeProbes, type ProbeBox } from '../playkit/lighting/probeBake';

const half = (u: number) => {
  const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 0x1f, m = u & 0x3ff;
  return e === 0 ? s * m * 2 ** -24 : s * (1 + m / 1024) * 2 ** (e - 15);
};
/** DC (band 0) of a probe's set, mean RGB. */
function dc(bin: ArrayBuffer, off: number, p: number, set: 0 | 1): number {
  const dv = new DataView(bin), base = off + p * 108 + set * 54;
  return (half(dv.getUint16(base, true)) + half(dv.getUint16(base + 2, true)) + half(dv.getUint16(base + 4, true))) / 3;
}

test('probe bake: format, open sky vs street canyon, sun bounce', async () => {
  // two 30 m slabs facing each other across a 16 m street along z, the sun high in the west (−x)
  const wall: Omit<ProbeBox, 'x'> = { y: 0, z: 0, hw: 10, hd: 60, h: 30, yaw: 0, albedo: [0.5, 0.5, 0.5] };
  const boxes: ProbeBox[] = [{ ...wall, x: -18 }, { ...wall, x: 18 }];
  const sun: [number, number, number] = [-0.6, 0.8, 0];
  const r = await bakeProbes({ boxes, ground: () => 0, sunDir: sun, min: [-64, -8], max: [64, 8], spacing: 8, layers: [0.5, 3], rays: 256 });
  const [nx, ny, nz] = r.json.dims;
  assert.equal(r.json.encoding, 'sh2-rgb-f16-x2');
  assert.equal(r.json.groundBytes, nx * nz * 4);
  assert.equal(r.bin.byteLength, r.json.probeOffset + nx * ny * nz * 108);
  const at = (x: number, layer: number) => (layer * nz + 1) * nx + Math.round((x + 64) / 8);
  const open = dc(r.bin, r.json.probeOffset, at(-64, 1), 0), street = dc(r.bin, r.json.probeOffset, at(0, 1), 0);
  assert.ok(open > 0 && street > 0, `sky light is positive (open ${open}, street ${street})`);
  assert.ok(street < open * 0.8, `the canyon sees less sky than open ground (${street} vs ${open})`);
  // in the street the east slab's west face is sunlit, so the street gets sun bounce; open ground far west sees little
  const sbStreet = dc(r.bin, r.json.probeOffset, at(0, 1), 1);
  assert.ok(sbStreet > 0.01, `sun bounce in the street (${sbStreet})`);
  // probes inside a slab were filled from outside neighbours (no black holes)
  assert.ok(r.stats.inside > 0);
  for (let p = 0; p < nx * ny * nz; p++) assert.ok(dc(r.bin, r.json.probeOffset, p, 0) > 0, `probe ${p} has sky light`);
});
