// The underground stations: the baked light belongs to the geometry the game draws, stairs and doors are the right size, every face looks into the room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BAKED, bentPart, tubeLight } from '../src/structures/subwayStation';
import { LM_SIZE, ST, buildSubwayKit, mirrored, type SubwayMat } from '../src/structures/subwayKit';

const kit = buildSubwayKit(), names = Object.keys(kit.mats) as SubwayMat[];
test('the light map was baked from this geometry (tools/subway: export, bake, pack)', () => {
  const j = JSON.parse(readFileSync(new URL('../../../public/games/apex/tex/subway/station.json', import.meta.url), 'utf8'));
  assert.equal(kit.hash, j.hash); assert.deepEqual({ ...BAKED }, { hash: j.hash, rows: j.rows, range: j.range, room: j.room });
  assert.ok(kit.rows <= j.rows && j.rows <= LM_SIZE, `${kit.rows} rows`);
});
test('stairs climb the way people do', () => {
  const r = (ST.mezz.y - ST.yP) / ST.stair.risers; assert.ok(r > 0.15 && r < 0.18, `riser ${r}`); assert.ok(2 * r + ST.stair.tread > 0.59 && 2 * r + ST.stair.tread < 0.66);
  assert.ok(ST.mezz.under - ST.yP > 2.4, 'headroom on the platform'); assert.ok(ST.yC - ST.mezz.y > 2.2, 'headroom on the mezzanine'); assert.ok(ST.mezz.under > 4.5, 'trains pass under it');
});
test('triangles face the way their normals say, on both halves', () => {
  for (const n of names) for (const k of [kit.mats[n], mirrored(n, kit.mats[n])]) for (let i = 0; i < k.idx.length; i += 3) {
    const p = [0, 1, 2].map((j) => k.pos.slice(k.idx[i + j] * 3, k.idx[i + j] * 3 + 3)), u = p[1].map((v, a) => v - p[0][a]), w = p[2].map((v, a) => v - p[0][a]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], q = k.idx[i] * 3; if (Math.hypot(...c) < 1e-7) continue;
    assert.ok(c[0] * k.nor[q] + c[1] * k.nor[q + 1] + c[2] * k.nor[q + 2] > 0, `${n} triangle ${i / 3}`);
  }
});
test('nothing stands in the way of a train', () => {
  for (const n of names) { const p = kit.mats[n].pos; for (let i = 0; i < p.length; i += 3) assert.ok(!(p[i] > 0.95 && p[i] < 3.9 && p[i + 1] > 0.35 && p[i + 1] < 4.2 && Math.abs(p[i + 2]) < 49.9), `${n} at ${p.slice(i, i + 3)}`); }
});
test('bent to a straight level track, a part keeps its shape', () => {
  const P = { pts: Array.from({ length: 21 }, (_, i) => [0, i * 10]), y: Array(21).fill(5) } as never, g = bentPart(kit.mats.tile, P, 10, [0, 5, 100]), a = g.getAttribute('position').array, b = kit.mats.tile.pos;
  for (let i = 0; i < b.length; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-3);
});
test('a tunnel is brightest by its lamps and never black', () => {
  const at = (s: number): number => tubeLight(6.4, 2.5, s, -1, 0, 6.4, () => true); assert.ok(at(7.5) >= 0.012); assert.ok(Math.max(at(0), at(15)) > at(7.5));
});
test('a station near the camera is really put into the scene, every part of it', async () => {
  const { buildSubwayStations, subwayParts } = await import('../src/structures/subwayStation');
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 40 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
  const el = (): unknown => { const on: Record<string, (() => void)[]> = {}; return { width: 0, height: 0, getContext: () => ctx, addEventListener: (n: string, f: () => void) => { (on[n] ??= []).push(f); }, removeEventListener() {}, set src(_v: string) { queueMicrotask(() => on.load?.forEach((f) => f.call(this))); } }; };
  Object.assign(globalThis, { document: { createElement: el, createElementNS: el } });
  const P = { pts: Array.from({ length: 21 }, (_, i) => [0, i * 10]), y: Array(21).fill(5) }, line = { index: 0, name: 'Ironport Crosstown', city: true, tracks: 2, trackSpacing: 4, profile: P, stops: [{ name: 'Test', s: 100, kind: 'station' }] } as never;
  const st = buildSubwayStations([{ line, i: 10, name: 'Test' }], [line]), cam = { x: 5, y: 7, z: 100 } as never;
  for (let k = 0; k < 20 && !st.group.children.length; k++) { st.update(cam); await new Promise((r) => setTimeout(r, 5)); }
  st.update(cam); const g = st.group.children[0]; assert.ok(g?.visible, 'the station is there and shown'); assert.equal(g.children.length, subwayParts().size);
  st.update({ x: 5, y: 30, z: 100 } as never); assert.ok(!g.visible, 'not drawn from the street');
});
