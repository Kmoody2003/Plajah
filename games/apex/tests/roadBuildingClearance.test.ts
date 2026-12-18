import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadNetWorld } from './netWorld';
import { buildIronworksDistrict } from '../src/ironworksDistrict';
import { buildParkingLots } from '../src/parkingLots';

// Lightweight DOM shim so Three.js TextureLoader/canvas helpers in district builders run headlessly in Node.
if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as { document: unknown }).document = {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
    createElement: () => ({
      width: 64,
      height: 64,
      getContext: () => ({
        fillRect() {}, strokeRect() {}, fillText() {}, beginPath() {}, moveTo() {}, lineTo() {},
        stroke() {}, fill() {}, arc() {}, createLinearGradient: () => ({ addColorStop() {} }),
        drawImage() {}, save() {}, restore() {}, translate() {}, rotate() {},
      }),
      style: {},
    }),
  };
}

const ROOT = fileURLToPath(new URL('../../../public/games/apex/region/', import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(ROOT + f, 'utf8')) as T;

const ROAD_HALF: Record<string, number> = {
  freeway: 10, highway: 6.5, arterial: 6.5, ramp: 4, collector: 4.5, rural: 3.6, street: 4.25, lane: 2.6, drive: 2, service: 3,
};
const CLOSED = new Set([
  'ironport_grand_circuit', 'ironworks_industrial_circuit', 'harbor_circuit', 'civic_circuit',
  'great_lakes_cliff_raceway', 'superior_range_circuit', 'escarpment_circuit',
]);

function buildRoadFootIndex() {
  const nw = loadNetWorld();
  const region = read<{ coastal_highway?: { xz?: number[][] }; circuits?: Record<string, { xz?: number[][] }> }>('region.json');
  const shoreHw = read<{ xz?: number[][] }>('shoreline_highway.json');
  const lumina = read<{ roads?: { xz: number[][]; half?: number }[] }>('lumina_roads.json');
  const trench = read<{ lines?: { xz: number[][]; half?: number }[] }>('trench.json');

  const RF = 32;
  const grid = new Map<number, number[]>();
  const seg: number[] = [];

  const line = (pts: number[][], ext: number, closed = false, kind = 0): void => {
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], si = seg.length;
      seg.push(a[0], a[1], b[0], b[1], ext, kind);
      for (let cx = Math.floor((Math.min(a[0], b[0]) - ext) / RF); cx <= Math.floor((Math.max(a[0], b[0]) + ext) / RF); cx++) {
        for (let cz = Math.floor((Math.min(a[1], b[1]) - ext) / RF); cz <= Math.floor((Math.max(a[1], b[1]) + ext) / RF); cz++) {
          const k = cx * 65536 + cz;
          const l = grid.get(k);
          if (l) l.push(si); else grid.set(k, [si]);
        }
      }
    }
  };

  for (const r of nw.roads) {
    const half = r.half ?? ROAD_HALF[r.cls] ?? 3.6;
    const kind = r.cls === 'drive' ? 2 : (r.city && r.cls === 'street') ? 1 : 0;
    line(r.pts, r.city ? half + 0.6 : r.cls === 'drive' ? half + 0.3 : half + 2.2, false, kind);
  }
  for (const r of lumina.roads ?? []) line(r.xz, (r.half ?? 4.5) + 2.2);
  if (shoreHw.xz?.length) line(shoreHw.xz, 6.4 + 2.2);
  if (region.coastal_highway?.xz?.length) line(region.coastal_highway.xz, 6.4 + 2.2);
  for (const l of trench.lines ?? []) if (l.xz.length > 1) line(l.xz, (l.half ?? 10) + 2.5);
  for (const [id, c] of Object.entries(region.circuits ?? {})) {
    if (c?.xz && c.xz.length > 1) {
      const hw = id === 'pinewood_rally_stage' ? 4
        : (id === 'ironworks_industrial_circuit' || id === 'harbor_circuit' || id === 'civic_circuit') ? 7.5
          : id === 'great_lakes_cliff_raceway' ? 7 : 6;
      line(c.xz, hw + 1.6, CLOSED.has(id));
    }
  }

  const onRoadFoot = (x: number, z: number, pad = 0, noDrives = true, majorOnly = false): boolean => {
    const cr = pad > 0 ? Math.ceil(pad / RF) : 0;
    const cx0 = Math.floor(x / RF), cz0 = Math.floor(z / RF);
    for (let dx = -cr; dx <= cr; dx++) {
      for (let dz = -cr; dz <= cr; dz++) {
        const l = grid.get((cx0 + dx) * 65536 + (cz0 + dz));
        if (!l) continue;
        for (const si of l) {
          const kind = seg[si + 5];
          if (noDrives && kind === 2) continue;
          if (majorOnly && kind === 1) continue;
          const ax = seg[si], az = seg[si + 1], ex = seg[si + 2] - ax, ez = seg[si + 3] - az;
          const L2 = ex * ex + ez * ez || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
          if (Math.hypot(ax + ex * t - x, az + ez * t - z) < seg[si + 4] + pad) return true;
        }
      }
    }
    return false;
  };

  const boxOnRoadFoot = (x: number, z: number, hw: number, hd: number, rot: number, pad = 0, majorOnly = false): boolean => {
    const c = Math.cos(rot), sn = Math.sin(rot);
    const nx = Math.max(2, Math.ceil((hw * 2) / 3)), nz = Math.max(2, Math.ceil((hd * 2) / 3));
    for (let ix = 0; ix <= nx; ix++) {
      for (let iz = 0; iz <= nz; iz++) {
        const lx = (ix / nx - 0.5) * hw * 2, lz = (iz / nz - 0.5) * hd * 2;
        if (onRoadFoot(x + lx * c + lz * sn, z - lx * sn + lz * c, pad, true, majorOnly)) return true;
      }
    }
    return false;
  };

  return { nw, onRoadFoot, boxOnRoadFoot };
}

test('Ironworks and Harbor districts place zero buildings or concrete pads on any road or highway', () => {
  const { nw, onRoadFoot, boxOnRoadFoot } = buildRoadFootIndex();
  const indRaw = read<{ xz: number[][]; sectors: Record<string, number[]> }>('industrial_circuit.json');
  const iw = buildIronworksDistrict({
    route: indRaw.xz,
    sectors: indRaw.sectors,
    ground: nw.hAt,
    water: (x, z) => nw.hAt(x, z) < 2.5,
    blocked: (x, z, r) => onRoadFoot(x, z, r, true),
  });
  assert.ok(iw.lots.length >= 25, `expected Ironworks to still populate industrial lots, got ${iw.lots.length}`);
  for (const lot of iw.lots) {
    const rot = Math.atan2(lot.s, lot.c);
    assert.equal(boxOnRoadFoot(lot.x, lot.z, lot.hw, lot.hd, rot, 0), false, `Ironworks lot at (${Math.round(lot.x)}, ${Math.round(lot.z)}) overlaps a road/highway`);
  }
});

test('city.json filter and parking lot filter leave zero generic buildings or parking lots on roads/highways', () => {
  const { onRoadFoot, boxOnRoadFoot } = buildRoadFootIndex();
  const city = read<{ items: { kind: string; slug: string; x: number; z: number; bx?: number; bz?: number; w: number; d: number; rotY: number }[] }>('city.json');
  const kept = city.items.filter((it) => {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
    const inset = it.kind === 'hero' ? 1.5 : 0.4;
    return !boxOnRoadFoot(cx, cz, Math.max(0.5, it.w / 2 - inset), Math.max(0.5, it.d / 2 - inset), it.rotY ?? 0, 0, it.kind === 'hero');
  });
  assert.ok(kept.length > city.items.length - 150, `unexpectedly dropped too many city buildings: ${city.items.length - kept.length}`);
  for (const heroSlug of ['ironport-towers', 'city-hall', 'central-station', 'museum-of-art']) {
    assert.ok(kept.some((it) => it.slug === heroSlug), `downtown hero landmark ${heroSlug} preserved`);
  }
  assert.equal(kept.some((it) => it.slug === 'ironworks-ruins'), false, 'ironworks-ruins overlapping 5 city arterials is removed');
  for (const it of kept) {
    const cx = it.bx ?? it.x, cz = it.bz ?? it.z;
    const inset = it.kind === 'hero' ? 1.5 : 0.4;
    assert.equal(boxOnRoadFoot(cx, cz, Math.max(0.5, it.w / 2 - inset), Math.max(0.5, it.d / 2 - inset), it.rotY ?? 0, 0, it.kind === 'hero'), false);
  }

  const rawLots = read<number[][]>('parking_lots.json');
  const cleanLots = rawLots.filter(([x, z, w, d, rot]) => !boxOnRoadFoot(x, z, w / 2, d / 2, rot, 0.5));
  const built = buildParkingLots(cleanLots, () => 10, (x, z) => onRoadFoot(x, z, 1.5, true));
  for (const [x, z, w, d, rot] of cleanLots) {
    assert.equal(boxOnRoadFoot(x, z, w / 2, d / 2, rot, 0), false);
  }
  for (const c of built.cars) {
    assert.equal(onRoadFoot(c.x, c.z, 1.0, true), false);
  }
});

test('multi-cell pad search catches roads across 32 m cell boundaries', () => {
  const { nw, onRoadFoot } = buildRoadFootIndex();
  const highway = nw.roads.find((r) => r.cls === 'highway' && r.pts[0][0] === 5055 && r.pts[0][1] === -3891);
  assert.ok(highway && highway.pts.length >= 2, 'northeast highway present in road network');
  const a = highway.pts[0], b = highway.pts[1];
  const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
  assert.equal(onRoadFoot(mx, mz, 0, true), true);
  // Query 34 m away (guaranteed to cross an RF = 32 m cell boundary) with pad = 40 m
  assert.equal(onRoadFoot(mx + 34, mz, 40, true), true);
  assert.equal(onRoadFoot(mx - 34, mz, 40, true), true);
  assert.equal(onRoadFoot(mx, mz + 34, 40, true), true);
  assert.equal(onRoadFoot(mx, mz - 34, 40, true), true);
});
