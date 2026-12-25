// Pure helpers that let the boards move like real ones: which piece went where between two positions (so it can
// slide instead of teleport), and where each domino lies in a snaking chain that always fits its table.

export interface TrackedPiece { id: number; code: string; cell: number; /** Taken on this move: fades where it stood. */ gone?: boolean }

/** Carries piece identities from one position to the next. `next` is one code per cell ('' = empty). `path` is the
 *  last move's cells in order. Same piece on the same cell keeps its id; the mover follows the path; anything
 *  else pairs up by code (a castling rook), then by colour (a promotion, a crowning). */
export function trackPieces(prev: TrackedPiece[] | null, next: string[], path: number[] = [], same: (a: string, b: string) => boolean = (a, b) => a === b): TrackedPiece[] {
  const live = (prev ?? []).filter(p => !p.gone);
  let id = (prev ?? []).reduce((m, p) => Math.max(m, p.id), 0) + 1;
  const out: TrackedPiece[] = [];
  const free = new Map(live.map(p => [p.id, p]));
  const open = new Set<number>();
  next.forEach((code, cell) => { if (code) open.add(cell); });
  const take = (p: TrackedPiece, cell: number) => { out.push({ id: p.id, code: next[cell], cell }); free.delete(p.id); open.delete(cell); };
  const from = path[0], to = path[path.length - 1];
  const mover = path.length > 1 ? live.find(p => p.cell === from) : undefined;
  if (mover && open.has(to) && next[from] === '' && same(mover.code, next[to])) take(mover, to);
  for (const p of live) if (free.has(p.id) && open.has(p.cell) && next[p.cell] === p.code) take(p, p.cell);
  for (const exact of [true, false]) {
    for (const cell of [...open]) {
      const p = [...free.values()].find(x => (exact ? x.code === next[cell] : same(x.code, next[cell])));
      if (p) take(p, cell);
    }
  }
  for (const cell of open) out.push({ id: id++, code: next[cell], cell });
  // Only a capture leaves a ghost; a whole new game just replaces the set.
  if (free.size <= 12) for (const p of free.values()) out.push({ ...p, gone: true });
  return out.sort((a, b) => a.id - b.id);
}

export interface PlacedTile { key: string; /** Centre, in half-tile units. */ x: number; y: number; /** Pips on the left/top half and the right/bottom half as seen. */ a: number; b: number; upright: boolean }
export interface ChainLayout { tiles: PlacedTile[]; minX: number; minY: number; maxX: number; maxY: number }

const tileKey = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;

/** Lays the line out from its anchor tile: the right arm runs right then snakes down, the left arm runs left then
 *  snakes up. Doubles sit crossways. `reach` is how far a row may run from the centre. */
export function layChain(line: ReadonlyArray<readonly [number, number]>, anchor: number, reach: number): ChainLayout {
  const tiles: PlacedTile[] = [];
  if (!line.length) return { tiles, minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const at = Math.max(0, Math.min(line.length - 1, anchor));
  const [a0, b0] = line[at];
  tiles.push({ key: tileKey(a0, b0), x: 0, y: 0, a: a0, b: b0, upright: a0 === b0 });
  const half = a0 === b0 ? 0.5 : 1;
  /** near = the half that touches the chain so far. */
  const arm = (seq: [number, number][], sx: 1 | -1, sy: 1 | -1) => {
    let dir: number = sx, x = half * sx, y = 0, wasDouble = a0 === b0;
    for (let i = 0; i < seq.length; i++) {
      const [near, far] = seq[i], dbl = near === far;
      const len = dbl ? 1 : 2;
      if (!dbl && !wasDouble && (x + dir * len) * dir > reach) {
        // Turn: this tile stands under (or over) the last half, and the next row starts beneath it.
        const cx = x - dir * 0.5, cy = y + sy * 1.5;
        tiles.push({ key: tileKey(near, far), x: cx, y: cy, a: sy > 0 ? near : far, b: sy > 0 ? far : near, upright: true });
        y += sy * 3; dir = -dir;
        const n = seq[i + 1];
        if (n && n[0] === n[1]) {
          tiles.push({ key: tileKey(n[0], n[1]), x: cx, y, a: n[0], b: n[1], upright: false });
          x = cx + dir; i++; wasDouble = true;
        } else { x = cx - dir * 0.5; wasDouble = false; }
        continue;
      }
      tiles.push({ key: tileKey(near, far), x: x + (dir * len) / 2, y, a: dir > 0 ? near : far, b: dir > 0 ? far : near, upright: dbl });
      x += dir * len; wasDouble = dbl;
    }
  };
  arm(line.slice(at + 1).map(([a, b]) => [a, b]), 1, 1);
  arm(line.slice(0, at).reverse().map(([a, b]) => [b, a]), -1, -1);
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const t of tiles) {
    const hx = t.upright ? 0.5 : 1, hy = t.upright ? 1 : 0.5;
    minX = Math.min(minX, t.x - hx); maxX = Math.max(maxX, t.x + hx); minY = Math.min(minY, t.y - hy); maxY = Math.max(maxY, t.y + hy);
  }
  // Stable order: a tile's element must not be re-inserted when the line grows at the left, or it would re-land.
  tiles.sort((p, q) => (p.key < q.key ? -1 : 1));
  return { tiles, minX, minY, maxX, maxY };
}

/** The layout that shows the tiles largest in a w × h area (px per half-tile capped at `max`). */
export function fitChain(line: ReadonlyArray<readonly [number, number]>, anchor: number, w: number, h: number, max: number): { layout: ChainLayout; unit: number } {
  let best = { layout: layChain(line, anchor, 5), unit: 0 };
  for (let reach = 16; reach >= 3; reach--) {
    const layout = layChain(line, anchor, reach);
    const unit = Math.min(max, w / Math.max(1, layout.maxX - layout.minX), h / Math.max(1, layout.maxY - layout.minY));
    // Long straight rows first; fold only when that really shows bigger tiles, so the chain doesn't reflow every move.
    if (unit > best.unit * 1.04) best = { layout, unit };
  }
  return best;
}
