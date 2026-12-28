// Apex's compiled woods: every tree of the map (forest, verges, parks, yards), decided once by the World Compiler (planForest in region.ts, with the whole city standing)
// and brought in cell by cell by Playkit's level loader. region.ts keeps the live planting for when there is no pack, or one made from other map data.
//   compile:  npm run compile:apex-world      off:  ?worldpack=0
import { openStream } from '../../../playkit/stream/streamPack';
import { openLevel, type LevelManifest } from '../../../playkit/world/compiler/levelLoader';
import type { StreamPack } from '../../../playkit/stream/streamPack';
import type { LayerPlan } from '../../../playkit/world/compiler/compileLevel';
import type { PlaceSpec } from '../../../playkit/world/compiler/placeInstances';
import type { Block } from '../../../playkit/world/compiler/blockCodec';

declare const __WORLD_KEY__: string;
/** big enough that a cell's cards of one kind are one draw, as the live planting has them */
export const WOODS_CELL = 1800;
export const TREE_COLUMNS = ['x', 'z', 'conifer', 'k', 's', 'y', 'kind', 'h', 'verge', 'lean'];
/** the turn and the tone each card gets from where it stands: the same sums as addTreeCards */
export const cardPlacing = (aspect: number[], as: number[] | undefined, yScale: number): PlaceSpec => ({ table: 'trees', aspect, as, yScale, sink: 0.04, turn: { a: 7.3, b: 3.1, m: 6.283 }, tone: { a: 13.1, b: 5.7, m: 1, low: 0.8, span: 0.3 } });

export interface WoodsPlan { rows: number[][]; kinds: string[] }
export const woodsLayer = (p: WoodsPlan): LayerPlan => ({ tables: { trees: { names: TREE_COLUMNS, rows: p.rows } }, info: { kinds: p.kinds } });

let opened: Promise<{ pack: StreamPack; level: LevelManifest } | null> | null = null;
export function openWorldPack(): Promise<{ pack: StreamPack; level: LevelManifest } | null> {
  return opened ??= (async () => {
    if (new URLSearchParams(location.search).get('worldpack') === '0') return null;
    // the development server answers with the key of the map data as it is on disk now; a build carries the key it was made with
    const key = import.meta.env.DEV ? await fetch('/__world-key').then((r) => (r.ok ? r.text() : '')).catch(() => '') : typeof __WORLD_KEY__ === 'string' ? __WORLD_KEY__ : '';
    if (!key) return null;
    const pack = await openStream('/games/apex/world/stream.json', { background: false }); if (!pack) return null;
    const level = await openLevel(pack, { gameId: 'apex', level: 'ironport', key });
    return level ? { pack, level } : null;
  })().catch((e) => { console.warn('[world pack]', e); return null; });
}

/** a cell's trees as the points the tree fields, the replay director and the car's collisions take: [x, z, conifer, k, s] */
export function treePoints(b: Block, leanOnly: boolean): { pts: number[][]; y: ArrayLike<number>; verge: boolean[]; ys: number[] } {
  const t = b.trees, c = t.columns, pts: number[][] = [], verge: boolean[] = [], ys: number[] = [];
  for (let i = 0; i < t.count; i++) { if (leanOnly && !c.lean[i]) continue; pts.push([c.x[i], c.z[i], c.conifer[i], c.k[i], c.s[i]]); verge.push(!!c.verge[i]); ys.push(c.y[i]); }
  return { pts, y: c.y, verge, ys };
}
