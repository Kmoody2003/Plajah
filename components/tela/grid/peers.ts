// peers — Grid cursors shared with collaborators through co-editing presence.
// A cursor names its cell by stable row/col ids (services/tela/sheet/identity.ts), so it stays on
// the right cell while someone inserts or deletes rows above it.

export interface GridCursor { deviceId: string; sheetId: string; rowId: string; colId: string }
export interface GridPeer extends GridCursor { key: string; name: string; color: string }

/** Presence selection id for a cursor (ids never contain ':'). */
export const cursorSelId = (c: GridCursor) => `grid:${c.deviceId}:${c.sheetId}:${c.rowId}:${c.colId}`;
export function parseCursorSelId(id: string): GridCursor | null {
  const m = /^grid:([^:]+):([^:]+):([^:]+):([^:]+)$/.exec(id);
  return m ? { deviceId: m[1], sheetId: m[2], rowId: m[3], colId: m[4] } : null;
}
