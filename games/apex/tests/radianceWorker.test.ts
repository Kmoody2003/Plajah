// The radiance worker path must fill the map exactly as the main-thread path does, survive cells changing owner mid-flight, and fall
// back to the main thread when the worker dies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ProbeGrid, ProbeGridSet, type ProbeGridMeta } from '../src/probeGrid';
import { bakeIrradianceProbes } from '../../../services/gamestudio/compiler/lightBaker';
import { StreetBounce, type StreetGridMeta } from '../../../playkit/lighting/streetBounce';
import { RadianceMap, STREET_SAMPLE_HEIGHT } from '../../../playkit/world/radiance/radianceMap';
import { StreetCellSampler } from '../../../playkit/world/radiance/streetCell';
import { DistrictLight } from '../../../playkit/world/radiance/districtLight';
import { gridGroundAt } from '../../../playkit/world/radiance/localRadiance';
import { RadianceFeed, type FeedPort } from '../../../playkit/world/radiance/radianceFeed';
import type { RadianceWorkerIn, RadianceWorkerOut } from '../../../playkit/world/radiance/radianceWorker';

// the real Ironport street bounce grid, and a small real probe bake (ground + one tower) placed inside it
const streetMeta: StreetGridMeta = JSON.parse(readFileSync('public/games/apex/region/ironport-bounce.json', 'utf8'));
const street = new StreetBounce(streetMeta, Uint8Array.from(readFileSync('public/games/apex/region/ironport-bounce.bin')));
const OX = streetMeta.origin[0] + streetMeta.spacing * (streetMeta.width >> 1), OZ = streetMeta.origin[1] + streetMeta.spacing * (streetMeta.depth >> 1);

function toHalf(v: number): number {
  if (Number.isNaN(v)) return 0x7e00;
  const u = new Uint32Array(new Float32Array([v]).buffer)[0];
  const s = (u >> 16) & 0x8000, e = ((u >> 23) & 0xff) - 127 + 15, m = u & 0x7fffff;
  if (e <= 0) return s;
  if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | Math.round(m / 8192);
}
function bake(): ProbeGrid {
  const NX = 13, NZ = 13, LAYERS = [1.5, 6, 20], SP = 6, origin: [number, number, number] = [OX, 0, OZ];
  const pos = [OX - 200, 0, OZ - 200, OX + 300, 0, OZ - 200, OX + 300, 0, OZ + 300, OX - 200, 0, OZ + 300], idx = [0, 2, 1, 0, 3, 2];
  const [x0, z0, x1, z1, y1] = [OX + 30, OZ + 30, OX + 42, OZ + 50, 40], v0 = 4;
  for (const [x, y, z] of [[x0, 0, z0], [x1, 0, z0], [x1, y1, z0], [x0, y1, z0], [x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [x0, y1, z1]]) pos.push(x, y, z);
  for (const [a, b, c, d] of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) idx.push(v0 + a, v0 + b, v0 + c, v0 + a, v0 + c, v0 + d);
  const sceneMesh = { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
  const probePositions: { id: string; position: [number, number, number] }[] = [];
  for (let l = 0; l < 3; l++) for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) probePositions.push({ id: `${l}.${z}.${x}`, position: [OX + x * SP, LAYERS[l], OZ + z * SP] });
  const sky = bakeIrradianceProbes({ sceneMesh, probePositions, lights: [], raysPerProbe: 32 });
  const sun = bakeIrradianceProbes({ sceneMesh, probePositions, lights: [{ kind: 'directional', vec: [-1, 0.7, 0], color: [1, 1, 1], intensity: Math.PI }], skyColor: [0, 0, 0], groundColor: [0, 0, 0], raysPerProbe: 32 });
  const n = probePositions.length, groundBytes = NX * NZ * 4, buf = new ArrayBuffer(groundBytes + n * 108), dv = new DataView(buf, groundBytes);
  for (let p = 0; p < n; p++) for (let i = 0; i < 9; i++) for (let c = 0; c < 3; c++) {
    dv.setUint16((p * 54 + i * 3 + c) * 2, toHalf(sky.probes[p].sh[i][c]), true);
    dv.setUint16((p * 54 + 27 + i * 3 + c) * 2, toHalf(sun.probes[p].sh[i][c]), true);
  }
  const meta: ProbeGridMeta = { version: 1, encoding: 'sh2-rgb-f16-x2', layerMode: 'terrain', origin, spacing: [SP, null, SP], layers: LAYERS, dims: [NX, 3, NZ], groundBytes, probeOffset: groundBytes, sunDir: [-1, 0.7, 0] };
  return new ProbeGrid(meta, buf);
}
const grid = bake();

/** the worker module, run in-process: messages go through structuredClone like a real worker's */
async function inProcessPort(): Promise<FeedPort & { kill(): void }> {
  const port = { onmessage: null, onerror: null } as unknown as FeedPort & { kill(): void; dead?: boolean };
  const fakeSelf = { postMessage: (out: RadianceWorkerOut) => queueMicrotask(() => { if (!port.dead) port.onmessage?.({ data: structuredClone(out) } as MessageEvent<RadianceWorkerOut>); }) } as { postMessage: unknown; onmessage?: (ev: MessageEvent<RadianceWorkerIn>) => void };
  (globalThis as unknown as { self: unknown }).self = fakeSelf;
  await import(`../../../playkit/world/radiance/radianceWorker.ts?${Math.random()}`);
  const handler = fakeSelf.onmessage!;
  port.postMessage = (msg: RadianceWorkerIn) => { const copy = structuredClone(msg); queueMicrotask(() => { if (!port.dead) handler({ data: copy } as MessageEvent<RadianceWorkerIn>); }); };
  port.terminate = () => { port.dead = true; };
  port.kill = () => { port.dead = true; port.onerror?.(new Error('boom')); };
  return port;
}
const settle = () => new Promise(r => setTimeout(r, 0));

test('the shared cell sampler is the blend the game used (ProbeGridSet + DistrictLight + street bounce)', () => {
  const cells = new StreetCellSampler(); cells.street = street; cells.grids.push(grid); cells.daylight = 0.8;
  const set = new ProbeGridSet(); set.add(grid);
  const dl = new DistrictLight(), st = new Float32Array(9), a = new Float32Array(9);
  for (const [x, z] of [[OX + 10, OZ + 10], [OX + 36, OZ + 24], [OX + 71, OZ + 71], [OX - 40, OZ + 5], [OX + 500, OZ - 300]]) {
    cells.sample(x, z, a);
    if (!street.sample(x, z, 0.8, st)) st.fill(1);
    const hit = set.at(x, z);
    const ref = hit ? dl.sample(hit.grid, x, gridGroundAt(hit.grid, x, z) + STREET_SAMPLE_HEIGHT, z, 0.8, st) : st;
    for (let i = 0; i < 9; i++) assert.equal(a[i], ref[i], `(${x}, ${z}) band ${i}`);
  }
});

test('worker-filled map equals the main-thread map, bit for bit', async () => {
  const main = new StreetCellSampler(); main.street = street; main.grids.push(grid); main.daylight = 0.65;
  const ref = new RadianceMap(48, 4, (x, z, o) => main.sample(x, z, o));
  ref.recentre(OX + 40, OZ + 40);
  while (ref.pending) ref.step(256);

  const feed = new RadianceFeed(await inProcessPort());
  feed.setStreet(street); feed.addGrid(grid);
  const map = new RadianceMap(48, 4, () => { throw Error('main thread must not sample'); });
  map.recentre(OX + 40, OZ + 40);
  for (let i = 0; i < 400 && (map.pending || feed.busy); i++) { feed.pump(map, 0.65); await settle(); }
  assert.equal(map.pending, 0);
  assert.equal(feed.landed, 48 * 48);
  assert.ok(feed.cellsPerMs > 0);
  assert.deepEqual(map.data, ref.data);
  assert.ok(map.data.some(v => v !== 1), 'the map holds real lighting, not just neutral');
  feed.dispose();
});

test('cells that change owner in flight are dropped and re-sampled; a dead worker hands back to the main thread', async () => {
  const main = new StreetCellSampler(); main.street = street; main.daylight = 1;
  const port = await inProcessPort();
  const feed = new RadianceFeed(port);
  feed.setStreet(street);
  const map = new RadianceMap(32, 4, (x, z, o) => main.sample(x, z, o));
  map.recentre(OX, OZ);
  feed.pump(map, 1);
  map.recentre(OX + 400, OZ);                   // every cell changes owner before the answers land
  await settle(); await settle();
  assert.equal(feed.landed, 0);
  assert.equal(map.pending, 32 * 32);
  feed.pump(map, 1);
  port.kill();                                  // dies with a batch in flight
  assert.equal(feed.alive, false);
  assert.equal(map.pending, 32 * 32, 'in-flight cells are queued again');
  while (map.pending) map.stepFor(50);          // the main-thread fallback finishes the map
  assert.ok(map.data.some(v => v !== 1));
});
