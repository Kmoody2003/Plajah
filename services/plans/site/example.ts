// A made-up house on a made-up lot, so everything can be tried with no files. Its problems are deliberate: the back yard falls toward
// the back door, a nearly flat garage roof sits below a tall wall, a downpipe empties onto the front walk, a gas meter stands under a
// steep eave, a wide living room, and an upstairs wall with nothing beneath it.
import { emptyModel, type CadEntity2D, type WallOpening } from '../../cad/model';
import type { ProjectFacts, SitePoint } from '../types';
import type { V3 } from './ground';

const FLOOR = 100.38, bump = (x: number, y: number, cx: number, cy: number, r: number) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / r / r);
/** The lie of the land, m. */
export const exampleLand = (x: number, y: number) => (y < 14 ? 100.3 - 0.056 * Math.min(10, 14 - y) - 0.02 * Math.max(0, 4 - y) : y < 22 ? 100.3 + 0.005 * (y - 14) : 100.34 + 0.09 * (y - 22)) - (x < 14 ? 0.05 * Math.min(4, 14 - x) * (y < 20 ? 1 : 0) : x > 30.5 ? 0.05 * Math.min(4, x - 30.5) * (y < 18 ? 1 : 0) : 0) + 0.3 * bump(x, y, 10.6, 22, 2.6) + 0.3 * bump(x, y, 34, 21.6, 2.8) - 0.1 * bump(x, y, 18, 23.2, 2.2);
export function exampleFacts(): ProjectFacts {
  const m = emptyModel('Example house', 'dxf', 'plajah'); m.units = 'm'; m.is2D = true; m.levels = [{ id: 'L1', name: 'Ground floor', elevation: 0 }, { id: 'L2', name: 'Upstairs', elevation: 3 }]; let n = 0;
  const hole = (kind: WallOpening['kind'], at: number, width: number, sill: number, head: number): WallOpening => ({ id: `ex_o${++n}`, kind, at, width, sill, head }), win = (at: number, w = 1.5) => hole('window', at, w, 0.9, 2.1), door = (at: number, w = 0.95) => hole('door', at, w, 0, 2.1);
  const wall = (level: string, a: [number, number], b: [number, number], openings: WallOpening[] = [], thickness = 0.16) => m.entities.push({ type: 'wall', layer: 'A-WALL', level, uid: `ex_w${++n}`, a: [...a, 0], b: [...b, 0], thickness, height: level === 'L1' ? 2.7 : 2.6, openings, unitsPerMm: 0.001 } as CadEntity2D), tag = (level: string, x: number, y: number, name: string) => m.entities.push({ type: 'room', layer: 'A-ROOM', level, at: [x, y, 0], name, number: '', height: 0.2, unitsPerMm: 0.001 });
  const T = 0.08, x0 = 14 + T, x1 = 24 - T, y0 = 14 + T, y1 = 22 - T, gx = 30.5 - T, gy = 20.5 - T; // walls are drawn on their middle line
  wall('L1', [x0, y0], [x1, y0], [win(0.8, 1.4), door(3.1), win(5.4, 2.4)]); wall('L1', [x1, y0], [x1, gy], [door(4.4, 0.9)]); wall('L1', [x1, gy], [x1, y1]); wall('L1', [x1, y1], [x0, y1], [win(1.2, 2.4), door(5.2, 1.8), win(8, 1.2)]); wall('L1', [x0, y1], [x0, y0], [win(3, 1.2)]);
  wall('L1', [17.4, y0], [17.4, y1], [hole('opening', 3, 1.2, 0, 2.1)], 0.12); wall('L1', [x1, y0], [gx, y0], [door(0.7, 4.9)]); wall('L1', [gx, y0], [gx, gy], [win(2.5, 1)]); wall('L1', [gx, gy], [x1, gy]);
  wall('L2', [x0, y0], [x1, y0], [win(1, 1.4), win(4.3, 1.2), win(7.2, 1.4)]); wall('L2', [x1, y0], [x1, y1]); wall('L2', [x1, y1], [x0, y1], [win(1.2, 1.4), win(6.6, 1.4)]); wall('L2', [x0, y1], [x0, y0], [win(3.2, 1.2)]); wall('L2', [19.6, y0], [19.6, y1], [door(3.4, 0.85)], 0.12);
  tag('L1', 20.5, 18, 'Living'); tag('L1', 15.6, 18, 'Kitchen'); tag('L1', 27, 17, 'Garage'); tag('L2', 16.6, 18, 'Bedroom'); tag('L2', 21.8, 18, 'Bedroom 2');
  const e = FLOOR + 5.4, r = FLOOR + 7.6, g = (x: number) => FLOOR + 2.9 - 0.0125 * (x - 24), at = (x: number, y: number, z: number): V3 => [x, y, z];
  const points: SitePoint[] = [], put = (x: number, y: number) => { if (x > 13.95 && x < 24.05 && y > 13.95 && y < 22.05) return; if (x > 23.95 && x < 30.55 && y > 13.95 && y < 20.55) return; points.push({ x, y, z: Math.round(exampleLand(x, y) * 1000) / 1000, code: 'EG' }); }; for (let y = 0; y <= 36; y += 2) for (let x = 0; x <= 44; x += 2) put(x, y); for (let y = 21; y <= 27; y++) for (let x = 11; x <= 35; x++) if (x % 2 || y % 2) put(x, y);
  for (const [a, b] of [[[13.9, 13.9], [30.6, 13.9]], [[30.6, 13.9], [30.6, 20.6]], [[24.1, 20.6], [30.6, 20.6]], [[24.1, 20.6], [24.1, 22.1]], [[13.9, 22.1], [24.1, 22.1]], [[13.9, 13.9], [13.9, 22.1]]]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.ceil(L); for (let i = 0; i <= k; i++) put(a[0] + (b[0] - a[0]) * i / k, a[1] + (b[1] - a[1]) * i / k); }
  points.push({ x: 17.6, y: 13.85, z: 0, code: 'DS' }, { x: 14.3, y: 22.15, z: 0, code: 'DS' }, { x: 30.6, y: 14.4, z: 0, code: 'DS' }, { x: 21, y: 22.15, z: 0, code: 'GM' });
  const flat = (p: Array<[number, number]>) => [...p, p[0]].map(q => [q[0], q[1], 0] as V3);
  return {
    site: { points, lines: [{ code: 'WALK', pts: flat([[17, 0], [18.3, 0], [18.3, 14], [17, 14]]) }, { code: 'DRIVE', pts: flat([[24.6, 0], [30, 0], [30, 14], [24.6, 14]]) }], boundary: [[0, 0], [44, 0], [44, 36], [0, 36]], building: [[14, 14], [30.5, 14], [30.5, 20.5], [24, 20.5], [24, 22], [14, 22]], floor: { value: FLOOR, from: 'given' }, units: 'ft', datum: 'Example' },
    climate: { rain: { value: 75, from: 'given' }, snow: { value: 1.2, from: 'given' }, wind: { value: 51.4, from: 'given' }, cold: { value: -14, from: 'given' }, heating: { value: 3400, from: 'given' }, place: 'Example, 42.3, -83.1' }, model: m, storeys: 2, use: 'House',
    roof: { planes: [{ name: 'Main roof, front', pts: [at(13.6, 13.6, e), at(24.4, 13.6, e), at(24.4, 18, r), at(13.6, 18, r)] }, { name: 'Main roof, back', pts: [at(24.4, 22.4, e), at(13.6, 22.4, e), at(13.6, 18, r), at(24.4, 18, r)] }, { name: 'Garage roof', pts: [at(24, 13.6, g(24)), at(30.9, 13.6, g(30.9)), at(30.9, 20.9, g(30.9)), at(24, 20.9, g(24))] }] },
  };
}
