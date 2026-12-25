// The end of the sunken freeway (civil/hillWall.ts, civil/hillPark.ts): level service streets, an even grade up Griswold Street, and a park in front of the wall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadNetWorld } from './netWorld';
import { CLOSED_AT_HILL, planHillWall, toHillWall } from '../src/civil/hillWall';

const w = loadNetWorld({ repair: true, regrade: true }), HG = w.heights;
/** the surface the game draws: every second map pixel, two triangles a cell (region.ts meshH) */
const g = (x: number, z: number): number => {
  const px = (x - HG.ox) / HG.mpp + HG.W / 2, py = (z - HG.oz) / HG.mpp + HG.H / 2, i = Math.floor(px / 2), j = Math.floor(py / 2), u = px / 2 - i, v = py / 2 - j, h = (a: number, b: number): number => HG.h[b * 2 * HG.W + a * 2];
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1); return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
};
const wall = planHillWall(g);
const grade = (a: number[], b: number[]): number => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 6); let m = 0; for (let i = 0; i < n; i++) { const p = (k: number): number => g(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); m = Math.max(m, Math.abs(p(i + 1) - p(i)) / (L / n)); } return m; };

test('the streets that ran straight up the bank are closed', () => {
  const S = JSON.parse(readFileSync(new URL('../../../public/games/apex/region/city_streets.json', import.meta.url), 'utf8')) as { p: number[][] }[];
  for (const [a, b] of CLOSED_AT_HILL) assert.ok(!S.some((s) => Math.hypot(s.p[0][0] - a[0], s.p[0][1] - a[1]) < 2 && Math.hypot(s.p.at(-1)![0] - b[0], s.p.at(-1)![1] - b[1]) < 2), `${a} to ${b} still open`);
});
test('Griswold Street and the service drives have no step in them', () => {
  const G = grade([5512.6, 871.1], [5544.4, 883.9]), E = grade([5544.4, 883.9], [5618.3, 913.9]), a = grade([5558.4, 738.1], [5510.4, 855.3]), b = grade([5595.3, 762], [5552.5, 867.2]);
  console.log('grades %', [G, E, a, b].map((v) => (v * 100).toFixed(1)).join(' '));
  assert.ok(G < 0.06 && E < 0.125 && a < 0.06 && b < 0.06);
});
test('the wall holds the hill, four murals on it', () => {
  const n = wall.line.length / 4, tall = wall.top.map((t, i) => t - g(wall.line[i * 4] + wall.line[i * 4 + 2] * 1.2, wall.line[i * 4 + 1] + wall.line[i * 4 + 3] * 1.2));
  console.log('wall heights', tall.filter((_, i) => i % 4 === 0).map((v) => v.toFixed(1)).join(' '), 'murals', wall.murals.map((m) => `${(m.s1 - m.s0).toFixed(1)}x${(m.y1 - m.y0).toFixed(1)}`).join(' '));
  assert.equal(wall.murals.length, 4); assert.ok(Math.max(...tall) < 8.5 && tall[0] < 2.5 && tall[n - 1] < 2.5);
  for (let k = 1; k < 4; k++) assert.ok(wall.murals[k].s0 - wall.murals[k - 1].s1 > 2);
});
test('the plaza is flat right up to the wall, as drawn', () => {
  let lo = 1e9, hi = -1e9; for (let x = 5488; x < 5536; x += 2) for (let z = 880; z < 912; z += 2) { const q = toHillWall(x, z); if (q.sd < 0.3 || q.sd > 22 || q.u < 22) continue; const y = g(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  console.log('plaza from', lo.toFixed(2), 'to', hi.toFixed(2)); assert.ok(hi - lo < 0.5);
});
test('the park leaves Woodward Avenue on the hill as it was', () => {
  const was = loadNetWorld({ repair: true, regrade: true, park: false }).heights; let worst = 0;
  for (const [x, z] of [[5541.5, 960.5], [5527.9, 955], [5514.2, 949.4], [5502.4, 944.6], [5490.7, 939.9]]) { const i = Math.round((x - HG.ox) / HG.mpp + HG.W / 2), j = Math.round((z - HG.oz) / HG.mpp + HG.H / 2); worst = Math.max(worst, Math.abs(HG.h[j * HG.W + i] - was.h[j * was.W + i])); }
  assert.ok(worst < 0.3, `moved ${worst.toFixed(2)} m`);
});
test('the park is level, and everything in it is on the ground', async () => {
  (globalThis as Record<string, unknown>).document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? (_x: number, _y: number, a: number, b: number) => ({ data: new Uint8ClampedArray(a * b * 4) }) : k === 'createImageData' ? (a: number, b: number) => ({ data: new Uint8ClampedArray(a * b * 4) }) : () => undefined), set: () => true }) }), createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };
  const { buildHillPark } = await import('../src/civil/hillPark');
  const S = w.city.filter((s) => s.c === 'street' || s.c === 'arterial'), seg = (x: number, z: number, a: number[], b: number[]): number => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const m = new THREE.MeshStandardMaterial(), park = buildHillPark({ wall, ground: g, night: () => 0, walk: m, stone: m, free: (x, z) => !S.some((s) => s.p.some((p, i) => i > 0 && seg(x, z, s.p[i - 1], p) < (s.c === 'arterial' ? 7 : 4.25) + 4.4)) });
  let tris = 0, off = 0; park.group.traverse((o) => { const q = o as THREE.Mesh; if (!q.isMesh) return; const P = q.geometry.getAttribute('position'); tris += (q.geometry.index?.count ?? P.count) / 3 * ((q as THREE.InstancedMesh).count ?? 1); for (let i = 0; i < P.count * 3; i++) assert.ok(Number.isFinite(P.array[i]), q.name); if (q.name === 'hill-park-ground') for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - g(P.getX(i), P.getZ(i))) > 0.6) off++; });
  console.log('park', park.trees.length, 'trees', park.solids.length, 'solids', Math.round(tris / 1000), 'k triangles', park.group.children.map((c) => c.name).join(' '));
  assert.equal(off, 0); assert.ok(park.trees.length >= 10 && park.solids.length >= 10);
  for (const t of park.trees) assert.ok(!S.some((s) => s.p.some((p, i) => i > 0 && seg(t.x, t.z, s.p[i - 1], p) < 8)), 'a tree in the road');
});
