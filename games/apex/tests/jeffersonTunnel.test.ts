// The Lodge's tunnel under the race circuit's hill to I-375 (civil/jeffersonTunnel.ts): it joins both freeways, fits under the ground as drawn, and can be driven end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadNetWorld } from './netWorld';
import { BORE, belowHill, buildJeffersonTunnel, planJeffersonTunnel, setJeffersonTunnel, tunnelRoadY } from '../src/civil/jeffersonTunnel';
import type { TrenchLine } from '../src/trench';
import { buildRoadGraph } from '../src/sim/network';
import { featuresToSim } from '../src/sim/data';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL('../../../public/games/apex/region/' + f, import.meta.url), 'utf8')) as T;
const lines = read<{ lines: TrenchLine[] }>('trench.json').lines, streets = read<{ c: string; p: number[][]; n?: string }[]>('city_streets.json');
const t = planJeffersonTunnel(lines)!, HG = loadNetWorld({ repair: true, regrade: true }).heights;
const g = (x: number, z: number): number => {
  const px = (x - HG.ox) / HG.mpp + HG.W / 2, py = (z - HG.oz) / HG.mpp + HG.H / 2, i = Math.floor(px / 2), j = Math.floor(py / 2), u = px / 2 - i, v = py / 2 - j, h = (a: number, b: number): number => HG.h[b * 2 * HG.W + a * 2];
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1); return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
};
const ports = lines.filter((l) => l.port), endPt = (l: TrenchLine): number[] => { const i = l.port === 'end' ? l.xz.length - 1 : 0; return [l.xz[i][0], l.y[i], l.xz[i][1]]; };

test('two bores join the Lodge to I-375 with no gap or step', () => {
  assert.equal(ports.length, 4); assert.equal(t.bores.length, 2);
  for (const b of t.bores) for (const e of [b.rows[0], b.rows[b.rows.length - 1]]) assert.ok(ports.some((l) => { const p = endPt(l); return Math.hypot(p[0] - e[0], p[2] - e[2]) < 0.01 && Math.abs(p[1] - e[1]) < 0.01; }));
  const len = t.bores.map((b) => b.rows.reduce((s, r, i) => s + (i ? Math.hypot(r[0] - b.rows[i - 1][0], r[2] - b.rows[i - 1][2]) : 0), 0)); console.log('lengths', len.map((v) => Math.round(v)).join(' '), 'm');
});
test('the grade and the bends are a freeway\'s', () => {
  let steep = 0, bend = 0, kink = 0;
  for (const b of t.bores) b.rows.forEach((r, i) => { if (!i) return; const p = b.rows[i - 1], L = Math.hypot(r[0] - p[0], r[2] - p[2]), s = (r[1] - p[1]) / L; steep = Math.max(steep, Math.abs(s)); const q = b.rows[i + 1]; if (!q) return; const M = Math.hypot(q[0] - r[0], q[2] - r[2]); kink = Math.max(kink, Math.abs((q[1] - r[1]) / M - s)); bend = Math.max(bend, Math.abs(Math.asin(((r[0] - p[0]) * (q[2] - r[2]) - (r[2] - p[2]) * (q[0] - r[0])) / L / M)) / M); });
  console.log('steepest', (steep * 100).toFixed(1), '% change of grade', (kink * 100).toFixed(1), '% tightest radius', Math.round(1 / bend), 'm'); assert.ok(steep < 0.055 && kink < 0.03 && 1 / bend > 150);
});
test('the ground stands clear over it, and the bores clear of each other', () => {
  let least = 1e9, at = ''; for (const b of t.bores) for (const r of b.rings.slice(1, -1)) for (const o of [-8, -4, 0, 4, 8]) { const c = g(r.x + r.nx * o, r.z + r.nz * o) - (r.y + BORE.wallH + BORE.rise * Math.sqrt(1 - (o / 8) ** 2)); if (c < least) { least = c; at = `${r.x.toFixed(0)},${r.z.toFixed(0)}`; } }
  let gap = 1e9; for (const p of t.bores[0].rings) gap = Math.min(gap, Math.min(...t.bores[1].rings.map((q) => Math.hypot(p.x - q.x, p.z - q.z))) - 16);
  console.log('least cover', least.toFixed(2), 'm at', at, '; rock between', gap.toFixed(2), 'm'); assert.ok(least > 0.6 && gap > 0.8);
});
test('the headwalls stand no wider than the cut, and clear of Griswold Street', () => {
  const seg = (x: number, z: number, a: number[], b: number[]): number => { const dx = b[0] - a[0], dz = b[1] - a[1], f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * f, z - a[1] - dz * f); };
  const rim = 6.25 + 2.4;                                                            // bake_city_edges.py: the lanes' half width and the shoulder
  for (const p of t.portals) for (const k of [0, 1]) assert.ok(p.half - Math.abs(p.u[k]) - rim < 0.7, `${p.half} past ${p.u[k]}`);
  const north = t.portals[0]; for (let u = -north.half; u <= north.half; u += 1) assert.ok(seg(north.x - north.tz * u, north.z + north.tx * u, [5512.6, 871.1], [5544.4, 883.9]) > 4.25 + 1.5, 'in Griswold Street');
});
test('a car drives through both bores in every lane, and the hill above stays the hill', () => {
  (globalThis as Record<string, unknown>).document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} })), set: () => true }) }) };
  setJeffersonTunnel(t); const m = new THREE.MeshStandardMaterial(), B = buildJeffersonTunnel(t, { ground: g, stone: m });
  let tris = 0; B.group.traverse((o) => { const q = o as THREE.Mesh; if (!q.isMesh) return; const P = q.geometry.getAttribute('position'); for (let i = 0; i < P.count; i++) assert.ok(Number.isFinite(P.getX(i) + P.getY(i) + P.getZ(i)), q.name); tris += (q.geometry.index?.count ?? P.count) / 3; });
  console.log('tunnel', B.group.children.length, 'meshes', Math.round(tris / 1000), 'k triangles', B.solids.length, 'solids');
  for (const b of t.bores) for (const off of [-4.4, 0, 4.4]) b.rows.forEach((r, i) => { if (!i) return; const p = b.rows[i - 1]; for (let f = 0; f < 1; f += 0.25) {
    const x = p[0] + (r[0] - p[0]) * f + r[3] * off, z = p[2] + (r[2] - p[2]) * f + r[4] * off, y = p[1] + (r[1] - p[1]) * f;
    for (const s of B.solids) { const dx = x - s.x, dz = z - s.z, a = dx * Math.sin(s.rot) + dz * Math.cos(s.rot), c = dx * Math.cos(s.rot) - dz * Math.sin(s.rot); assert.ok(!(Math.abs(a) < s.hd + 0.9 && Math.abs(c) < s.hw + 0.9 && y + 1.5 > s.y0 && y < s.y1), `something solid in lane ${off} at ${x.toFixed(0)},${z.toFixed(0)}`); }
    if (i > 2 && i < b.rows.length - 2) { assert.ok(Math.abs(tunnelRoadY(x, z)! - y) < 0.1); assert.ok(belowHill(x, y + 0.5, z) && !belowHill(x, g(x, z), z), `level at ${x.toFixed(0)},${z.toFixed(0)}`); }
  } });
  // the drawn road is under the car all the way (a ray down onto it)
  const ray = new THREE.Raycaster(), roads = B.surfaces.filter((s) => s.name.startsWith('tunnel-road')); let miss = 0; for (const b of t.bores) for (const r of b.rows.slice(1, -1)) { ray.set(new THREE.Vector3(r[0], r[1] + 2, r[2]), new THREE.Vector3(0, -1, 0)); if (Math.abs((ray.intersectObjects(roads)[0]?.point.y ?? -99) - r[1] - 0.05) > 0.02) miss++; } assert.equal(miss, 0);
});
test('traffic can run from the Lodge through to I-375', () => {
  const under = t.bores.map((b) => ({ id: b.id, half: 6.25, pts: b.rows.filter((_, i, a) => i % 4 === 0 || i === a.length - 1).map((r) => [r[0], r[2]]) }));
  const graph = buildRoadGraph(featuresToSim(null as never, { city: streets.filter((s) => s.p.some((p) => p[0] > 5000 && p[0] < 5900 && p[1] > 600 && p[1] < 1950)), under }).roads);
  for (const id of ['jefferson-south', 'jefferson-north']) { const E = graph.edges.filter((e) => e.road === id); assert.ok(E.length > 0, id); for (const e of [t.bores.find((b) => b.id === id)!.rows[0], t.bores.find((b) => b.id === id)!.rows.at(-1)!]) { const n = graph.nodes.findIndex((q) => Math.hypot(q.x - e[0], q.z - e[2]) < 1.5); assert.ok(n >= 0, id + ' end'); const at = graph.edges.filter((q) => q.a === n || q.b === n); assert.ok(at.some((q) => q.road !== id), `${id} joins nothing at ${e[0]},${e[2]}`); } }
});
