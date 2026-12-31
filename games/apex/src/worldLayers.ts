// What Apex's compiled level holds besides the woods (woodsPack.ts): the city's kerbs and sidewalks (curbStrips.ts), the town's walks (townStreets.ts), and the town's
// placements (parked cars, the reference scenes' dressing), which are few enough to be one block for the whole map. Pure data, no three.js.
import type { LayerPlan } from '../../../playkit/world/compiler/compileLevel';
import type { Block, Table } from '../../../playkit/world/compiler/blockCodec';
import type { LevelLayer } from '../../../playkit/world/compiler/levelLoader';
import { MESH_TABLES, meshRows, type RawMesh } from '../../../playkit/world/compiler/bakedMesh';
import { KERB_TABLES } from './curbStrips';

type Ground = (x: number, z: number) => number;
type Item = Record<string, number>;
/** heights of the ground at some of the layer's places, so a game whose ground is another one (a phone's coarser grid, new earthworks) sees that the layer does not fit it */
export function probeOf(places: readonly (readonly number[])[], ground: Ground, n = 60): number[][] {
  const step = Math.max(1, Math.floor(places.length / n)), out: number[][] = [];
  for (let i = 0; i < places.length; i += step) { const [x, z] = places[i]; out.push([x, z, Math.round(ground(x, z) * 1000) / 1000]); } return out;
}
export function fitsGround(layer: LevelLayer | undefined, ground: Ground): boolean {
  const p = layer?.info?.probe as number[][] | undefined; if (!p?.length) return false;
  return p.filter(([x, z, y]) => !(Math.abs(ground(x, z) - y) <= 0.03)).length <= p.length * 0.05;
}

export const kerbLayer = (cells: Record<string, { places: number[][] }>, ground: Ground, km: number): LayerPlan =>
  ({ tables: { places: { names: KERB_TABLES.places, rows: [] } }, cells, info: { probe: probeOf(Object.values(cells).flatMap((c) => c.places), ground), km } });

/** the districts' kerbs, as one block: cars drive on them, so the surface grid wants them all at once */
export const districtKerbLayer = (cells: Record<string, { places: number[][] }>, ground: Ground): LayerPlan => {
  const rows = Object.values(cells).flatMap((c) => c.places); return { whole: true, tables: { places: { names: KERB_TABLES.places, rows } }, info: { probe: probeOf(rows, ground) } };
};

/** the cell a finished mesh belongs to: the one its first corner stands in */
export const meshCell = (pos: ArrayLike<number>, cell: number): string => Math.floor(pos[0] / cell) + ',' + Math.floor(pos[2] / cell);
export function walkLayer(pieces: readonly RawMesh[], cell: number): LayerPlan {
  const by = new Map<string, RawMesh[]>(); for (const p of pieces) { const id = meshCell(p.pos, cell); (by.get(id) ?? (by.set(id, []), by.get(id)!)).push(p); }
  return { tables: Object.fromEntries(Object.entries(MESH_TABLES).map(([t, names]) => [t, { names, rows: [] }])), cells: Object.fromEntries([...by].map(([id, l]) => [id, meshRows(l)])) };
}

export interface TownPlan { /** x, z, x, z: where the walks run, so nothing is planted on them */ points: ArrayLike<number>; cars: Item[]; dressing: Record<string, Item[]> }
export function townLayer(p: TownPlan, ground: Ground): LayerPlan {
  const pts: number[][] = []; for (let i = 0; i < p.points.length; i += 2) pts.push([p.points[i], p.points[i + 1]]);
  const tables: LayerPlan['tables'] = { points: { names: ['x', 'z'], rows: pts } };
  for (const [n, list] of [['cars', p.cars] as const, ...Object.entries(p.dressing).map(([k, l]) => ['dress:' + k, l] as const)]) {
    const names = Object.keys(list[0] ?? { x: 0, z: 0 }); tables[n] = { names, rows: list.map((it) => names.map((k) => it[k])) };
  }
  return { whole: true, tables, info: { probe: probeOf(pts, ground) } };
}
function items(t: Table): Item[] { const c = Object.entries(t.columns), out = new Array<Item>(t.count); for (let i = 0; i < t.count; i++) { const it: Item = {}; for (const [n, col] of c) it[n] = col[i]; out[i] = it; } return out; }
export function townPlan(b: Block): TownPlan {
  const { x, z } = b.points.columns, points = new Float64Array(b.points.count * 2); for (let i = 0; i < b.points.count; i++) { points[i * 2] = x[i]; points[i * 2 + 1] = z[i]; }
  return { points, cars: items(b.cars), dressing: Object.fromEntries(Object.entries(b).filter(([n]) => n.startsWith('dress:')).map(([n, t]) => [n.slice(6), items(t)])) };
}

export interface StreetObjectRecord { kind: string; x: number; z: number; y?: number; rot: number }
const DEFAULT_STREET_KINDS = ['bin', 'news', 'cabinet', 'bench', 'racks', 'tub', 'meter', 'shelter'] as const;
/** trackside / footway street objects compiled into spatial cells for zero-main-thread planning at runtime */
export function streetObjectsLayer(list: readonly StreetObjectRecord[], itemY: Ground, probeGround: Ground, kinds: readonly string[] = DEFAULT_STREET_KINDS): LayerPlan {
  const rows = list.map((t) => [
    Math.round(t.x * 100) / 100,
    Math.round(t.z * 100) / 100,
    Math.round((t.y ?? itemY(t.x, t.z)) * 1000) / 1000,
    Math.round(t.rot * 10000) / 10000,
    Math.max(0, kinds.indexOf(t.kind)),
  ]);
  return { tables: { items: { names: ['x', 'z', 'y', 'rot', 'kind'], rows } }, info: { kinds: [...kinds], probe: probeOf(rows, probeGround) } };
}
export function streetObjectsFromBlock(b: Block, kinds: readonly string[] = DEFAULT_STREET_KINDS): StreetObjectRecord[] {
  const t = b.items; if (!t || !t.count) return [];
  const { x, z, y, rot, kind } = t.columns, out = new Array<StreetObjectRecord>(t.count);
  for (let i = 0; i < t.count; i++) out[i] = { kind: kinds[kind[i]] ?? kinds[0], x: x[i], z: z[i], y: y[i], rot: rot[i] };
  return out;
}
