// The railway and every road that crosses it, planned, carved and graded as region.ts does it (country roads and city streets), for measuring how far each
// gated level crossing's road is from the rails.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { driveSteepness, settleDrives } from '../src/civil/driveGrade';
import { GRID } from '../src/grid';
import { corridor, gradeRoads, type GradeClass, type GradeRoad } from '../src/roadGrade';
import { carveRail, clearTrack } from '../src/sim/carve';
import { buildRoadGraph } from '../src/sim/network';
import { layoutRail, levelCrossingPatches, openTrackNear, overpassPatches, railCorridors, type Crossing, type RailNetwork } from '../src/sim/rail';
import { featuresToSim, type UserMapData } from '../src/sim/data';
import { carveScenicRoads, scenicSurfaceY, scenicCorridors, type ScenicRoad } from '../src/scenicRoads';
import { loadNetWorld, sampler } from './netWorld';

const read = <T>(f: string): T => JSON.parse(readFileSync(fileURLToPath(new URL('../../../public/games/apex/region/' + f, import.meta.url)), 'utf8')) as T;
const lumina = (): ScenicRoad[] => { try { return read<{ roads: ScenicRoad[] }>('lumina_roads.json').roads; } catch { return []; } };
export interface CrossingGrade { id: number; x: number; z: number; cls: string; railY: number; /** natural ground there before the grade pass */ groundY: number; /** the graded road's surface nearest the crossing */ roadY: number; /** road minus rail */ gap: number; patched: boolean; steep: number }

export function railGrades(): { crossings: Crossing[]; grades: CrossingGrade[]; profs: Float32Array[]; natural: (x: number, z: number) => number; ground: (x: number, z: number) => number; drives: { xz: number[][]; steep: number }[]; fit: ReturnType<typeof settleDrives>; net: RailNetwork; roads: { xz: number[][]; half: number; cls: string }[] } {
  const w = loadNetWorld(), g = w.heights; GRID.ox = g.ox; GRID.oz = g.oz;
  const natural = sampler({ ...g, h: g.h.slice() });
  const scenic = read<{ roads: ScenicRoad[] }>('scenic_roads.json').roads, all = [...scenic, ...lumina()];
  const fixed = scenic.map((r, i) => ({ id: 'scenic' + i, cls: r.speed >= 80 ? 'highway' : 'collector', pts: r.xz.map((q) => [q[0], q[1]] as [number, number]), half: r.half }));
  const data = featuresToSim(read<UserMapData>('user_map.json'), { country: [{ roads: w.country }], city: w.city, shoreline: null } as never);
  const net = layoutRail(data.rails, data.stations, w.hAt, buildRoadGraph(data.roads), buildRoadGraph(fixed as never), (x, z) => scenicSurfaceY(scenic, x, z));
  carveRail(g.h, g.W, g.H, g.mpp, net.lines.map((l) => ({ profile: l.profile, double: l.kind === 'double' })));
  const flat = carveScenicRoads(g.h, g.W, g.H, g.mpp, all);
  const patches = levelCrossingPatches(net), profs: Float32Array[] = [];
  const roads: GradeRoad[] = w.country.map((r) => {
    const cls: GradeClass = r.kind === 'drive' ? 'drive' : r.kind === 'dirt' || r.trail ? 'lane' : r.ramp || r.boulevard ? 'highway' : r.half === 10 ? 'freeway' : r.half === 6.4 ? 'highway' : r.town ? 'street' : 'rural';
    return { xz: r.xz, half: r.half ?? 3.6, cls, design: cls !== 'drive', over: (r as { over?: GradeRoad['over'] }).over, onProfile: cls !== 'drive' ? (p) => { profs.push(p); } : undefined };
  });
  const W8: Record<string, number> = { street: 8.5, arterial: 14, freeway: 12.5, ramp: 5.5 };
  for (const r of w.city) roads.push({ xz: r.p, half: (W8[r.c] ?? 8.5) / 2, cls: r.c === 'freeway' ? 'freeway' : r.c === 'street' ? 'street' : 'highway' });
  const ground = net.crossings.map((c) => w.hAt(c.x, c.z));
  gradeRoads(g.h, g.W, g.H, g.mpp, roads, corridor([...scenicCorridors(all), ...railCorridors(net)]), flat, [...overpassPatches(net), ...patches]);
  const drives = roads.filter((r) => r.cls === 'drive').map((r) => ({ kind: 'drive', xz: r.xz, half: r.half }));
  const grid = { heights: g.h, W: g.W, H: g.H, mpp: g.mpp, ox: g.ox, oz: g.oz };
  clearTrack(g.h, g.W, g.H, g.mpp, net.lines.map((l) => ({ profile: l.profile, double: l.kind === 'double', city: l.city })), net.roadGap);
  const fit = settleDrives(grid, drives, [...roads.filter((r) => r.cls !== 'drive'), ...all].map((r) => ({ xz: r.xz, half: r.half })), read<number[][]>('parking_lots.json'), (x, z, r) => openTrackNear(net, x, z, r));
  clearTrack(g.h, g.W, g.H, g.mpp, net.lines.map((l) => ({ profile: l.profile, double: l.kind === 'double', city: l.city })), net.roadGap);
  const grades = net.crossings.filter((c) => c.level).map((c) => {
    let bd = 6, y = w.hAt(c.x, c.z), steep = 0;
    for (const p of profs) for (let i = 0; i + 5 < p.length; i += 3) {
      const ex = p[i + 3] - p[i], ez = p[i + 4] - p[i + 1], L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((c.x - p[i]) * ex + (c.z - p[i + 1]) * ez) / L2)), d = Math.hypot(p[i] + ex * t - c.x, p[i + 1] + ez * t - c.z);
      if (d < bd && Math.abs(ex * c.rx + ez * c.rz) / Math.sqrt(L2) > 0.9) { bd = d; y = p[i + 2] + (p[i + 5] - p[i + 2]) * t; steep = 0; for (let k = Math.max(0, i - 60); k <= Math.min(p.length - 6, i + 60); k += 3) steep = Math.max(steep, Math.abs(p[k + 5] - p[k + 2]) / (Math.hypot(p[k + 3] - p[k], p[k + 4] - p[k + 1]) || 1)); }
    }
    return { id: c.id, x: c.x, z: c.z, cls: c.roadClass, railY: c.railY, groundY: ground[c.id], roadY: y, gap: y - c.railY, patched: patches.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 0.5), steep };
  });
  return { crossings: net.crossings, grades, profs, natural, ground: w.hAt, drives: drives.filter((d) => !fit.drop.has(d)).map((d) => ({ xz: d.xz, steep: driveSteepness(grid, d.xz) })), fit, net, roads: [...roads.map((r) => ({ xz: r.xz, half: r.half, cls: r.cls as string })), ...all.map((r) => ({ xz: r.xz, half: r.half, cls: 'scenic:' + r.name }))] };
}
