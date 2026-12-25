// Where the depressed freeways and their ramps come back up to the street: the road reaches it where the cut in the ground ends, and nothing stands across a lane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadNetWorld } from './netWorld';
import { buildTrench, surfaceTrenchEnds, type TrenchLine } from '../src/trench';
import { planJeffersonTunnel } from '../src/civil/jeffersonTunnel';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL('../../../public/games/apex/region/' + f, import.meta.url), 'utf8')) as T;
const raw = read<{ lines: TrenchLine[] }>('trench.json').lines, walls = read<{ walls: number[][] }>('city_edges.json').walls, HG = loadNetWorld({ repair: true, regrade: true }).heights;
const g = (x: number, z: number): number => {
  const px = (x - HG.ox) / HG.mpp + HG.W / 2, py = (z - HG.oz) / HG.mpp + HG.H / 2, i = Math.floor(px / 2), j = Math.floor(py / 2), u = px / 2 - i, v = py / 2 - j, h = (a: number, b: number): number => HG.h[b * 2 * HG.W + a * 2];
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1); return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
};
(globalThis as Record<string, unknown>).document ??= (() => { const el = (): unknown => ({ width: 0, height: 0, style: {}, getContext: () => new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} })), set: () => true }) }); return { createElement: el, createElementNS: el }; })();
const lines = surfaceTrenchEnds(raw, g), m = new THREE.MeshStandardMaterial();
const t = buildTrench({ lines, walls, ground: g, hole: () => false, roadMaterial: m, laneMaterial: m, portals: planJeffersonTunnel(lines)!.portals } as never);

test('the last climb reaches the street where the cut ends, at a grade a freeway can have', () => {
  let ends = 0, worst = 0, steep = 0, at = '';
  lines.forEach((l, k) => { for (let i = 1; i < l.xz.length; i++) {
    const a = raw[k].depth[i - 1] > 1, b = raw[k].depth[i] > 1;
    if (a !== b) { const e = a ? i - 1 : i, d = Math.abs(g(l.xz[e][0], l.xz[e][1]) - l.y[e]); ends++; if (d > worst) { worst = d; at = `${k} ${l.c} ${l.xz[e]}`; } }
    if (a && b) { const L = Math.hypot(l.xz[i][0] - l.xz[i - 1][0], l.xz[i][1] - l.xz[i - 1][1]), s = Math.abs(l.y[i] - l.y[i - 1]) / L, s0 = Math.abs(raw[k].y[i] - raw[k].y[i - 1]) / L; if (L > 2 && s > steep && l.y[i] !== raw[k].y[i]) { steep = s; console.log('grade', (s * 100).toFixed(1), 'was', (s0 * 100).toFixed(1), k, l.c, l.xz[i].map(Math.round).join()); } }
  } });
  console.log(ends, 'ends; worst step', worst.toFixed(2), 'm at', at); assert.ok(worst < 0.3);
});
test('nothing stands across a lane', () => {
  const C = 20, S = new Map<string, typeof t.solids>(); for (const s of t.solids) { const k = Math.floor(s.x / C) + ',' + Math.floor(s.z / C); (S.get(k) ?? S.set(k, []).get(k)!).push(s); }
  // the walls as drawn: every upright quad, in plan
  type Q = { a: number[]; b: number[]; lo: number; up: number }; const W = new Map<string, Q[]>(); let quads = 0;
  t.group.traverse((o) => { const q = o as THREE.Mesh; if (!q.isMesh || !/wall/.test(q.name) || /floor/.test(q.name)) return; const P = q.geometry.getAttribute('position'), I = q.geometry.index!;
    for (let i = 0; i < I.count; i += 3) { const v = [0, 1, 2].map((d) => { const k = I.getX(i + d); return [P.getX(k), P.getY(k), P.getZ(k)]; }), y = v.map((p) => p[1]); if (Math.max(...y) - Math.min(...y) < 0.3) continue;
      let a = v[0], b = v[1]; for (const [p, r] of [[v[0], v[2]], [v[1], v[2]]]) if (Math.hypot(p[0] - r[0], p[2] - r[2]) > Math.hypot(a[0] - b[0], a[2] - b[2])) { a = p; b = r; }
      quads++; const k = Math.floor((a[0] + b[0]) / 2 / C) + ',' + Math.floor((a[2] + b[2]) / 2 / C); (W.get(k) ?? W.set(k, []).get(k)!).push({ a: [a[0], a[2]], b: [b[0], b[2]], lo: Math.min(...y), up: Math.max(...y) }); } });
  const cross = (a: number[], b: number[], c: number[], d: number[]): boolean => { const o = (p: number[], q: number[], r: number[]): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
  const bad = new Map<string, string>();
  lines.forEach((l, k) => { for (const off of l.c === 'ramp' ? [-1.2, 0, 1.2] : [-4.4, 0, 4.4]) for (let i = 1; i < l.xz.length; i++) {
    const a = l.xz[i - 1], b = l.xz[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * off, nz = (b[0] - a[0]) / L * off, p = [a[0] + nx, a[1] + nz], q = [b[0] + nx, b[1] + nz], y = Math.max((l.y[i - 1] + l.y[i]) / 2, raw[k].depth[i] <= 1 && raw[k].depth[i - 1] <= 1 ? (g(p[0], p[1]) + g(q[0], q[1])) / 2 : -1e9), cx = Math.floor(p[0] / C), cz = Math.floor(p[1] / C);
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const key = cx + u + ',' + (cz + v);
      for (const w of W.get(key) ?? []) if (w.up > y + 0.35 && w.lo < y + 1.6 && cross(p, q, w.a, w.b)) bad.set(`${k} wall`, `${l.c} ${b.map(Math.round)} top +${(w.up - y).toFixed(1)}`);
      for (const s of S.get(key) ?? []) if (s.y1 > y + 0.3 && s.y0 < y + 1.4) for (const f of [0.25, 0.75]) { const dx = p[0] + (q[0] - p[0]) * f - s.x, dz = p[1] + (q[1] - p[1]) * f - s.z, e = dx * Math.sin(s.rot) + dz * Math.cos(s.rot), c = dx * Math.cos(s.rot) - dz * Math.sin(s.rot); if (Math.abs(e) < s.hd + 0.6 && Math.abs(c) < s.hw + 0.6) bad.set(`${k} solid`, `${l.c} ${b.map(Math.round)} lane ${off}`); } }
  } });
  console.log(quads, 'wall faces,', t.solids.length, 'solids;', bad.size, 'across a lane'); for (const [k, v] of [...bad].slice(0, 40)) console.log(' ', k, v); assert.equal(bad.size, 0);
});
