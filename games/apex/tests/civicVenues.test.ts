import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { loadNetWorld } from './netWorld';

// the library's materials load textures and paint canvases: a small DOM stand-in lets the pieces build under node
{
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => k === 'getImageData' || k === 'createImageData' ? (w = 1, h = 1) => ({ data: new Uint8ClampedArray(4 * Math.max(1, w) * Math.max(1, h)), width: w, height: h })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => undefined })
      : k === 'measureText' ? () => ({ width: 10 }) : () => undefined,
    set: () => true,
  });
  const el = (): Record<string, unknown> => ({ style: {}, width: 1, height: 1, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined, getContext: () => ctx });
  (globalThis as Record<string, unknown>).document ??= { createElement: el, createElementNS: (_ns: string, _n: string) => el() };
  (globalThis as Record<string, unknown>).Image ??= class { onload: unknown = null; onerror: unknown = null; src = ''; };
}
const { buildCivicRiverfront } = await import('../src/civicDistrict');

const ROOT = fileURLToPath(new URL('../../../public/games/apex/region/', import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(ROOT + f, 'utf8')) as T;
const HALF: Record<string, number> = { freeway: 10, highway: 6.4, arterial: 7, ramp: 4.2, street: 4.25, rural: 3.6, lane: 2.6, drive: 2, collector: 4.5, service: 3 };

/** the civic riverfront on the real map: the network as the tests build it, the civic circuit, city.json's buildings */
function world() {
  const nw = loadNetWorld();
  const civ = read<{ xz: number[][] }>('civic_circuit.json').xz;
  const lines: { pts: number[][]; ext: number; pub: boolean; half: number }[] = nw.roads.map((r) => {
    const half = r.half ?? HALF[r.cls] ?? 3.6;
    return { pts: r.pts, ext: r.city ? half + 0.6 : r.cls === 'drive' ? half + 0.3 : half + 2.2, pub: !['freeway', 'ramp', 'highway', 'drive'].includes(r.cls), half };
  });
  lines.push({ pts: civ, ext: 7.5 + 1.6, pub: true, half: 7.5 });
  const near = (x: number, z: number, pts: number[][]): [number, number, number] => {
    let best: [number, number, number] = [Infinity, 0, 0];
    for (let i = 0; i + 1 < pts.length; i++) {
      const ax = pts[i][0], az = pts[i][1], ex = pts[i + 1][0] - ax, ez = pts[i + 1][1] - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
      const px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z); if (d < best[0]) best = [d, px, pz];
    }
    return best;
  };
  // only the lines near the east bank matter: keep the search small
  const local = lines.filter((l) => l.pts.some((p) => p[0] > 4300 && p[0] < 7600 && p[1] > -3200 && p[1] < 2400));
  const onRoad = (x: number, z: number, pad = 0): boolean => local.some((l) => near(x, z, l.pts)[0] < l.ext + pad);
  const items = read<{ items: { x: number; z: number; w: number; d: number; bx?: number; bz?: number; rotY: number }[] }>('city.json').items.filter((it) => (it.bx ?? it.x) > 4200 && (it.bx ?? it.x) < 7700);
  const inBuilding = (x: number, z: number, m: number): boolean => items.some((it) => {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z, dx = x - cx, dz = z - cz, c = Math.cos(it.rotY), s = Math.sin(it.rotY), u = dx * c - dz * s, v = dx * s + dz * c;
    return Math.abs(u) < it.w / 2 + m && Math.abs(v) < it.d / 2 + m;
  });
  const water = (x: number, z: number): boolean => nw.hAt(x, z) < 1.2;   // the game's own water line for the riverfront
  const road = (x: number, z: number): { x: number; z: number; half: number } | null => {
    let best: { x: number; z: number; half: number } | null = null, bd = 700;
    for (const l of local) if (l.pub) { const [d, px, pz] = near(x, z, l.pts); if (d < bd) { bd = d; best = { x: px, z: pz, half: l.half }; } }
    return best;
  };
  return { nw, onRoad, inBuilding, water, road };
}

test('the opera hall and the marina get lots joined to the road network, a forecourt and planting, all clear of roads, buildings and water', () => {
  const w = world();
  const plan = read<Parameters<typeof buildCivicRiverfront>[0]['plan']>('civic_riverfront.json');
  const d = buildCivicRiverfront({
    plan, ground: w.nw.hAt, water: w.water,
    blocked: (x, z, r) => w.onRoad(x, z, r) || w.inBuilding(x, z, r),
    solid: (x, z, r) => w.inBuilding(x, z, r), road: w.road,
  });
  const c = d.counts;
  console.log(JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith('venue')))));
  assert.ok(d.spots['opera hall'], 'the opera hall stands');
  assert.ok(d.spots['opera parking'], 'the opera hall has a lot');
  assert.ok((c['venue access road m'] ?? 0) > 20, 'an access road reaches the network');
  assert.ok(!c['venue opera parking: not connected'], 'the opera lot is connected');
  assert.ok(d.spots['opera forecourt'], 'the opera hall has its forecourt');
  assert.ok((c['venue lawn m2'] ?? 0) > 2000, 'lawns round the hall');
  assert.ok(d.trees.length > 30, `trees planted (${d.trees.length})`);
  assert.ok(d.spots.harbourmaster, 'the marina has its harbourmaster');
  assert.ok((c['venue gangway'] ?? 0) >= 3, 'gangways down to the pontoons');
  for (const l of d.lots) {
    const [x, z, lw, ld, rot] = l, cs = Math.cos(rot), sn = Math.sin(rot);
    for (let a = -lw / 2; a <= lw / 2; a += 4) for (let b = -ld / 2; b <= ld / 2; b += 4) {
      const px = x + a * cs + b * sn, pz = z - a * sn + b * cs;
      assert.ok(!w.onRoad(px, pz) && !w.inBuilding(px, pz, 0) && !w.water(px, pz), `lot at (${Math.round(x)}, ${Math.round(z)}) is clear at (${Math.round(px)}, ${Math.round(pz)})`);
    }
  }
  for (const t of d.trees) assert.ok(!w.onRoad(t[0], t[1]) && !w.water(t[0], t[1]) && !w.inBuilding(t[0], t[1], 0), `tree at (${Math.round(t[0])}, ${Math.round(t[1])}) is clear`);
  // the access roads: every vertex off the water and out of every building
  const road = d.group.getObjectByName('civic-venue-road') as THREE.Mesh | undefined;
  assert.ok(road, 'the access road mesh exists');
  const p = road.geometry.getAttribute('position');
  for (let i = 0; i < p.count; i += 3) assert.ok(!w.water(p.getX(i), p.getZ(i)) && !w.inBuilding(p.getX(i), p.getZ(i), 0), `access road clear at (${Math.round(p.getX(i))}, ${Math.round(p.getZ(i))})`);
});
