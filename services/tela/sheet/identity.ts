// identity — stable row and column ids, so co-editing merges by identity instead of position.
//
// The engine addresses cells by index (cells[row][col], A1 refs). Two people editing at once
// break that: if one inserts a row while the other types into row 5, "row 5" means different
// rows on each device. So every row and column also has an id that never changes while it lives.
// The sync form (syncForm.ts) keys cells and references by these ids, and the co-editing merge
// works on that form.
//
// Most rows never move, so ids are implicit until the first insert or delete: index i has id
// `t${base + i - ids.length}` past the end of the stored list. Ids are deterministic from the
// stored state (list + base), so every device computes the same id for the same row. When a
// structural edit happens, the list is first materialised far enough to cover every used row
// (each entry keeps the implicit id it already had, and `base` moves past them, so implicit ids
// never collide with stored ones), then new ids are spliced in or deleted ones removed.

import type { Sheet } from './model';

export type Axis = 'row' | 'col';

const listOf = (sh: Sheet, axis: Axis) => (axis === 'row' ? sh.rowIds : sh.colIds) ?? [];
const baseOf = (sh: Sheet, axis: Axis) => (axis === 'row' ? sh.rowIdBase : sh.colIdBase) ?? 0;

/** Id of line i on an axis. */
export function idAt(sh: Sheet, axis: Axis, i: number): string {
  const list = listOf(sh, axis);
  return i < list.length ? list[i] : `t${baseOf(sh, axis) + i - list.length}`;
}

/** Ids stored + materialised up to `len` lines (pure: returns the new list and base). */
export function materialise(sh: Sheet, axis: Axis, len: number): { ids: string[]; base: number } {
  const list = listOf(sh, axis);
  const base = baseOf(sh, axis);
  if (len <= list.length) return { ids: list, base };
  const ids = list.slice();
  for (let i = list.length; i < len; i++) ids.push(`t${base + i - list.length}`);
  return { ids, base: base + (len - list.length) };
}

let counter = 0;
/** A new line id: random enough that two people inserting at once never pick the same one. */
export function newLineId(): string {
  counter = (counter + 1) % 1_000_000;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `n${Date.now().toString(36)}${counter.toString(36)}${rnd}`;
}

/** Index of an id, or -1. Implicit ids resolve arithmetically. */
export function indexOfId(sh: Sheet, axis: Axis, id: string, lookup?: Map<string, number>): number {
  const list = listOf(sh, axis);
  const m = lookup ?? indexMap(list);
  const hit = m.get(id);
  if (hit !== undefined) return hit;
  const t = /^t(\d+)$/.exec(id);
  if (!t) return -1;
  const k = Number(t[1]) - baseOf(sh, axis);
  return k >= 0 ? list.length + k : -1;
}

const maps = new WeakMap<string[], Map<string, number>>();
export function indexMap(list: string[]): Map<string, number> {
  let m = maps.get(list);
  if (!m) { m = new Map(list.map((id, i) => [id, i])); maps.set(list, m); }
  return m;
}

/**
 * Update a sheet's ids for an insert or delete of `count` lines at `at`. `used` is the number of
 * lines in use (the list is materialised past it first, so every used line keeps its id).
 */
export function shiftIds(sh: Sheet, axis: Axis, kind: 'insert' | 'delete', at: number, count: number, used: number): Pick<Sheet, 'rowIds' | 'rowIdBase'> | Pick<Sheet, 'colIds' | 'colIdBase'> {
  const { ids, base } = materialise(sh, axis, Math.max(used, at + (kind === 'delete' ? count : 0)) + 1);
  const next = ids.slice();
  if (kind === 'insert') next.splice(at, 0, ...Array.from({ length: count }, newLineId));
  else next.splice(at, count);
  return axis === 'row' ? { rowIds: next, rowIdBase: base } : { colIds: next, colIdBase: base };
}
