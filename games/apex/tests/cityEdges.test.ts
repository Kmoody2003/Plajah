import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildCurbBuffers, curbMeshes, DOMES, GRASS, H, SLAB, type CurbLine } from '../src/cityCurbs';
import { bedIndex, buildTrench, type TrenchLine } from '../src/trench';

const REG = new URL('../../../public/games/apex/region/', import.meta.url);
const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(f, REG), 'utf8')) as T;
const edges = read<{ curbs: CurbLine[]; walls: number[][] }>('city_edges.json'), trench = read<{ lines: TrenchLine[] }>('trench.json').lines, streets = read<{ c: string; p: number[][]; n?: string }[]>('city_streets.json');
const HALF: Record<string, number> = { street: 4.25, arterial: 7, freeway: 6.25, ramp: 2.75 };

/** distance to the nearest carriageway edge: every street's centre line less its half width */
const grid = new Map<string, number[][]>();
for (const s of streets) for (let i = 1; i < s.p.length; i++) { const a = s.p[i - 1], b = s.p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 30)); const seen = new Set<string>(); for (let k = 0; k <= n; k++) for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const key = (Math.floor((a[0] + (b[0] - a[0]) * k / n) / 30) + u) + ',' + (Math.floor((a[1] + (b[1] - a[1]) * k / n) / 30) + v); if (seen.has(key)) continue; seen.add(key); let g = grid.get(key); if (!g) grid.set(key, (g = [])); g.push([a[0], a[1], b[0], b[1], HALF[s.c]]); } }
const edge = (x: number, z: number): number => { let d = 99; for (const [ax, az, bx, bz, h] of grid.get(Math.floor(x / 30) + ',' + Math.floor(z / 30)) ?? []) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t) - h); } return d; };

test('curbs lie on the exact edge of the carriageway, round the corners and nowhere else', () => {
  let n = 0, on = 0, corner = 0, bad = 0;
  for (const c of edges.curbs) for (let i = 0; i < c.p.length; i += 5) { const d = edge(c.p[i], c.p[i + 1]); n++; if (Math.abs(d) < 0.25) on++; else if (d > 0 && d < 3.2) corner++; else bad++; }
  console.log({ n, on, corner, bad });
  assert.ok(n > 20000); assert.ok(bad / n < 0.01, `${bad} of ${n} curb points off the street's edge`);
});

test('curbs do not zigzag: along a block the line turns only where the street does', () => {
  let len = 0, kinks = 0;
  for (const c of edges.curbs) for (let i = 5; i + 9 < c.p.length; i += 5) {
    const p = c.p, ax = p[i] - p[i - 5], az = p[i + 1] - p[i - 4], bx = p[i + 5] - p[i], bz = p[i + 6] - p[i + 1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); len += la;
    const turn = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)); if (la > 4 && lb > 4 && turn > 0.6) kinks++;
  }
  console.log('km', Math.round(len / 1000), 'hard kinks', kinks); assert.ok(kinks / (len / 1000) < 0.5);
});

const flat = { ground: () => 10, shift: () => 0 };
test('sidewalks are built like American ones: curb, grass strip in the neighbourhoods, ramps with tactile panels at the corners', () => {
  const { chunks, metres, ramps } = buildCurbBuffers(edges.curbs, flat); let tris = 0; const kinds = [0, 0, 0, 0];
  for (const m of curbMeshes(chunks, new THREE.MeshBasicMaterial())) {
    const p = m.geometry.getAttribute('position'), g = m.geometry.getAttribute('aG'); tris += m.geometry.index!.count / 3;
    for (let i = 0; i < p.count; i++) { assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))); kinds[g.getZ(i)]++; const y = p.getY(i) - 10; assert.ok(y > -0.1 && y < H + 0.25, `height ${y}`); }
  }
  console.log({ km: Math.round(metres / 1000), ramps, tris, chunks: chunks.size, kinds });
  assert.ok(ramps > 1500); assert.ok(kinds[SLAB] > 0 && kinds[DOMES] > 0 && kinds[GRASS] > 0); assert.ok(tris < 1_600_000);
});

const el = (): object => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getContext: () => new Proxy({}, { get: (_, k) => (k === 'canvas' ? {} : () => ({ width: 1, addColorStop() {} })), set: () => true }) });
Object.assign(globalThis, { document: { createElement: el, createElementNS: el } });
const bed = bedIndex(trench);
test('both directions of a freeway share one cut', () => {
  let joined = 0, all = 0;
  for (const l of trench) if (l.med && l.cut) l.xz.forEach((_, i) => { if (l.depth[i] < 3) return; all++; if (l.cut![i][l.med === 1 ? 0 : 1] > l.half + 4) joined++; });
  console.log({ joined, all }); assert.ok(joined / all > 0.7);
});

test('the freeway builds whole: floor under the lanes, walls up to the street, overpasses with their names', () => {
  const near = new Map<string, number[]>(); for (const w of edges.walls) for (let i = 0; i < w.length; i += 4) near.set(Math.floor(w[i] / 8) + ',' + Math.floor(w[i + 1] / 8), [w[i], w[i + 1]]);
  const reach = new Map<string, true>(); for (const l of trench) l.xz.forEach((p, i) => { if (l.depth[i] <= 1 || !l.cut) return; const q = l.xz[i + 1] ?? l.xz[i - 1], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, s = l.xz[i + 1] ? 1 : -1; for (let d = -l.cut[i][1]; d <= l.cut[i][0]; d += 2) for (const a of [0, 3]) reach.set(Math.floor((p[0] - dz / L * s * d + dx / L * a) / 3) + ',' + Math.floor((p[1] + dx / L * s * d + dz / L * a) / 3), true); });
  const t = buildTrench({ lines: trench, walls: edges.walls, ground: () => 100, hole: (x, z) => reach.has(Math.floor(x / 3) + ',' + Math.floor(z / 3)), crossings: streets.filter((s) => s.c === 'street' || s.c === 'arterial').map((s) => ({ half: HALF[s.c], p: s.p, n: s.n })) });
  let tris = 0; const names: Record<string, number> = {};
  t.group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const n = (m.geometry.index?.count ?? 0) / 3; tris += n; names[m.name] = n; const p = m.geometry.getAttribute('position'); for (let i = 0; i < p.count; i++) assert.ok(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i)), m.name); });
  console.log(names, { tris, over: t.overpasses, piers: t.piers, solids: t.solids.length });
  for (const k of ['trench-bed', 'trench-floor', 'trench-walls', 'trench-paint', 'trench-fence', 'trench-barriers', 'overpass-steel-girders']) assert.ok(names[k] > 0, k);
  let over = 0, n = 0; for (const l of trench) l.xz.forEach((p, i) => { if (l.depth[i] < 1) return; n++; if (bed.y(p[0], p[1]) - 0.13 > l.y[i] - 0.05) over++; }); assert.equal(over, 0, `floor above the lanes at ${over} of ${n}`);
});
