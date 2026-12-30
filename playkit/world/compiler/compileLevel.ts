// playkit/world/compiler/compileLevel.ts
//
// The other half of the level loader: takes what a game's builders decided (tables of rows) and cuts it into blocks by cell. Pure; the tool that drives the game and writes
// the pack is scripts/games/compileWorld.mjs.
import { encodeBlock, tableOf } from './blockCodec';
import { levelPath, manifestPath, type LevelManifest } from './levelLoader';

export interface LayerPlan { /** table name -> its columns and rows; the first two columns are x and z */ tables: Record<string, { names: string[]; rows: number[][] }>;
  /** the game cut its own cells (`tables` then only names the columns): cell -> table -> rows */ cells?: Record<string, Record<string, number[][]>>;
  /** one block for the whole level */ whole?: boolean;
  info?: Record<string, unknown> }

export function compileLevel(head: Pick<LevelManifest, 'gameId' | 'level' | 'key' | 'inputs' | 'code' | 'cellSize'>, layers: Record<string, LayerPlan>): { manifest: LevelManifest; files: Map<string, Uint8Array> } {
  const manifest: LevelManifest = { schema: 1, ...head, layers: {} }, files = new Map<string, Uint8Array>(), S = head.cellSize;
  for (const [name, plan] of Object.entries(layers)) {
    const cells = new Map<string, Record<string, number[][]>>(Object.entries(plan.cells ?? {}));
    if (plan.whole) cells.set('all', Object.fromEntries(Object.entries(plan.tables).map(([t, { rows }]) => [t, rows])));
    else if (!plan.cells) for (const [t, { names, rows }] of Object.entries(plan.tables)) {
      if (names[0] !== 'x' || names[1] !== 'z') throw new Error(`${name}.${t}: the first two columns must be x and z`);
      for (const r of rows) { const id = Math.floor(r[0] / S) + ',' + Math.floor(r[1] / S); let c = cells.get(id); if (!c) cells.set(id, c = {}); (c[t] ??= []).push(r); }
    }
    const layer = manifest.layers[name] = { cells: {} as LevelManifest['layers'][string]['cells'], ...(plan.info ? { info: plan.info } : {}) };
    for (const [id, tables] of [...cells].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const [i, j] = id.split(',').map(Number), n = Object.values(tables).reduce((a, r) => a + r.length, 0); if (!plan.whole && !Number.isFinite(i + j)) throw new Error(`${name}: ${id} is not a cell`);
      layer.cells[id] = plan.whole ? { x: 0, z: 0, n, everywhere: true } : { x: (i + 0.5) * S, z: (j + 0.5) * S, n };
      files.set(levelPath(head, name, id), encodeBlock(Object.fromEntries(Object.entries(plan.tables).map(([t, { names }]) => [t, tableOf(tables[t] ?? [], names)]))));
    }
  }
  files.set(manifestPath(head.gameId, head.level), new TextEncoder().encode(JSON.stringify(manifest)));
  return { manifest, files };
}
