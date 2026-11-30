// syncForm — the workbook as co-editing sees it: keyed by stable row/column ids, not positions.
//
// toSync(wb) → SyncWorkbook, fromSync(s) → Workbook. The live co-editing merge
// (services/coedit/crdt.ts) and the cloud three-way merge run on the sync form, so:
//   • rows and columns are id-keyed lists ({ id }[]): an insert or delete is one list op, and two
//     people inserting at once both keep their lines;
//   • cells are keyed cells[rowId][colId]: a cell edit made while someone else inserted rows above
//     still lands on the same cell;
//   • formula references are stored by id too (the formula text becomes a template with
//     placeholders plus a ref table, one string so it merges as one value), so "=A5" typed while
//     someone inserts a row above becomes "=A6", exactly as if the insert had happened first.
//     A reference to a row or column that someone deleted becomes #REF!, as in Excel.
// Row heights, column widths and hidden lines are keyed by id as well. Sheet metadata that names
// ranges (merges, conditional formats, validation, tables, filters, defined names) stays in A1
// form and merges last-writer-wins.
//
// Conversion is cached per row object and id list, so converting a big workbook after a one-cell
// edit only re-encodes that row.

import { parseFormula } from './parser';
import { mapNode, type Node, type RangeNode, type RefNode } from './ast';
import { toFormula } from './serialize';
import { idAt, indexMap, indexOfId, materialise, type Axis } from './identity';
import type { Cell, CellGrid, Sheet, Workbook } from './model';

export const SYNC_MARK = 'tela.sheet.sync/1';

export interface SyncLine { id: string }
export interface SyncSheet extends Omit<Sheet, 'cells' | 'rowHeights' | 'colWidths' | 'hiddenRows' | 'hiddenCols' | 'filteredRows' | 'rowIds' | 'colIds'> {
  rows: SyncLine[];
  cols: SyncLine[];
  cells: Record<string, Record<string, Cell>>;
  rowHeights?: Record<string, number>;
  colWidths?: Record<string, number>;
  hiddenRows?: string[];
  hiddenCols?: string[];
  filteredRows?: string[];
}
export interface SyncWorkbook extends Omit<Workbook, 'sheets'> { $sync: typeof SYNC_MARK; sheets: SyncSheet[] }

export const isSyncWorkbook = (x: unknown): x is SyncWorkbook => !!x && typeof x === 'object' && (x as { $sync?: string }).$sync === SYNC_MARK;

/** Lines kept past the last used one, so nearby empty lines have stable ids too. */
const MARGIN = 64;

// ── Formula encoding ─────────────────────────────────────────────────────────

/** One reference in a sync formula. Sheets by id; rows/cols by line id. */
interface SyncRef {
  k: 'ref' | 'range';
  s?: string; s2?: string;         // sheet ids (absent = host sheet)
  sn?: string; s2n?: string;       // names of sheets outside this workbook (other Grids): kept as text
  r?: string; c?: string; r2?: string; c2?: string;
  a: string;                       // abs flags: ref "rc" / range "rcRC" as 0/1
  kind?: 'cols' | 'rows';
  spill?: 1;
}
const SEP = '\u0001';
const PH = (i: number) => `__TSR${i}__`;
const PH_RE = /^__TSR(\d+)__$/;

interface Ctx { byName: Map<string, Sheet>; byId: Map<string, Sheet>; host: Sheet }

function sheetFor(ctx: Ctx, name?: string): Sheet | null {
  if (name === undefined) return ctx.host;
  return ctx.byName.get(name.toLowerCase()) ?? null;
}

/** Encode a formula's refs by id. Returns the formula unchanged when it has no cell refs. */
export function encodeFormula(f: string, ctx: Ctx): string {
  let ast: Node;
  try { ast = parseFormula(f); } catch { return f; }
  const refs: SyncRef[] = [];
  const out = mapNode(ast, n => {
    if (n.t !== 'ref' && n.t !== 'range') return n;
    const sh = sheetFor(ctx, n.sheet);
    const sh2 = n.sheet2 !== undefined ? sheetFor(ctx, n.sheet2) : null;
    if (!sh || (n.sheet2 !== undefined && !sh2)) {
      // A reference outside this workbook (another Grid on the canvas): ids don't apply.
      const r: SyncRef = { k: n.t, sn: n.sheet, s2n: n.sheet2, a: '' };
      return encodePlain(n, r, refs);
    }
    const r: SyncRef = { k: n.t, a: '' };
    if (n.sheet !== undefined) r.s = sh.id;
    if (sh2) r.s2 = sh2.id;
    if (n.t === 'ref') {
      r.r = idAt(sh, 'row', n.row); r.c = idAt(sh, 'col', n.col);
      r.a = `${+n.rowAbs}${+n.colAbs}`;
      if (n.spill) r.spill = 1;
    } else {
      r.a = `${+n.r1Abs}${+n.c1Abs}${+n.r2Abs}${+n.c2Abs}`;
      if (n.kind !== 'rows') { r.c = idAt(sh, 'col', n.c1); r.c2 = idAt(sh, 'col', n.c2); }
      if (n.kind !== 'cols') { r.r = idAt(sh, 'row', n.r1); r.r2 = idAt(sh, 'row', n.r2); }
      if (n.kind !== 'cells') r.kind = n.kind;
    }
    refs.push(r);
    return { t: 'name', name: PH(refs.length - 1) } as Node;
  });
  if (!refs.length) return f;
  return `${toFormula(out)}${SEP}${JSON.stringify(refs)}`;
}

/** External refs keep their positions; store the node itself. */
function encodePlain(n: RefNode | RangeNode, r: SyncRef, refs: SyncRef[]): Node {
  (r as SyncRef & { n?: RefNode | RangeNode }).n = n;
  refs.push(r);
  return { t: 'name', name: PH(refs.length - 1) } as Node;
}

export function decodeFormula(f: string, ctx: Ctx, lookups: Lookups): string {
  const i = f.indexOf(SEP);
  if (i < 0) return f;
  const template = f.slice(0, i);
  let refs: (SyncRef & { n?: RefNode | RangeNode })[];
  try { refs = JSON.parse(f.slice(i + 1)); } catch { return template; }
  let ast: Node;
  try { ast = parseFormula(template); } catch { return template; }
  const out = mapNode(ast, n => {
    if (n.t !== 'name') return n;
    const m = PH_RE.exec(n.name); if (!m) return n;
    const r = refs[Number(m[1])]; if (!r) return { t: 'refErr' } as Node;
    if (r.n) return r.n;
    const sh = r.s ? ctx.byId.get(r.s) : ctx.host;
    const sh2 = r.s2 ? ctx.byId.get(r.s2) : undefined;
    if (!sh || (r.s2 && !sh2)) return { t: 'refErr' } as Node;
    const sheet = r.s ? sh.name : undefined;
    const sheet2 = sh2?.name;
    const row = (id?: string) => (id === undefined ? 0 : lookups.index(sh, 'row', id));
    const col = (id?: string) => (id === undefined ? 0 : lookups.index(sh, 'col', id));
    const flags = r.a.split('').map(ch => ch === '1');
    if (r.k === 'ref') {
      const rr = row(r.r), cc = col(r.c);
      if (rr < 0 || cc < 0) return { t: 'refErr', sheet } as Node;
      const node: RefNode = { t: 'ref', row: rr, col: cc, rowAbs: flags[0], colAbs: flags[1] };
      if (sheet !== undefined) node.sheet = sheet;
      if (sheet2 !== undefined) node.sheet2 = sheet2;
      if (r.spill) node.spill = true;
      return node;
    }
    const kind = r.kind ?? 'cells';
    let r1 = kind === 'cols' ? 0 : row(r.r), r2 = kind === 'cols' ? 0 : row(r.r2);
    let c1 = kind === 'rows' ? 0 : col(r.c), c2 = kind === 'rows' ? 0 : col(r.c2);
    if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return { t: 'refErr', sheet } as Node;
    if (r1 > r2) [r1, r2] = [r2, r1];
    if (c1 > c2) [c1, c2] = [c2, c1];
    const node: RangeNode = { t: 'range', r1, c1, r2, c2, r1Abs: flags[0], c1Abs: flags[1], r2Abs: flags[2], c2Abs: flags[3], kind };
    if (sheet !== undefined) node.sheet = sheet;
    if (sheet2 !== undefined) node.sheet2 = sheet2;
    return node;
  });
  try { return toFormula(out); } catch { return template; }
}

// ── Lookups ──────────────────────────────────────────────────────────────────

interface Lookups { index(sh: Sheet, axis: Axis, id: string): number }
function makeLookups(): Lookups {
  return {
    index: (sh, axis, id) => {
      const list = (axis === 'row' ? sh.rowIds : sh.colIds) ?? [];
      return indexOfId(sh, axis, id, indexMap(list));
    },
  };
}

// ── Workbook conversion ──────────────────────────────────────────────────────

/** Per row object: its encoded form for a given id-list generation. */
const rowCache = new WeakMap<object, { key: string; out: Record<string, Cell> }>();
const gens = new WeakMap<object, number>();
let genCounter = 0;
const gen = (o: object | undefined) => { if (!o) return 0; let g = gens.get(o); if (g === undefined) { g = ++genCounter; gens.set(o, g); } return g; };

function usedExtent(cells: CellGrid): { r: number; c: number } {
  let r = -1, c = -1;
  for (const rk in cells) { const ri = +rk; if (ri > r) r = ri; for (const ck in cells[rk]) { const ci = +ck; if (ci > c) c = ci; } }
  return { r, c };
}

/** Materialised id lists, reused while the stored list, base and length are unchanged. */
const NO_IDS: string[] = [];
const matCache = new WeakMap<string[], Map<string, { ids: string[]; base: number }>>();
function stableMaterialise(sh: Sheet, axis: Axis, len: number): { ids: string[]; base: number } {
  const list = (axis === 'row' ? sh.rowIds : sh.colIds) ?? NO_IDS;
  const base = (axis === 'row' ? sh.rowIdBase : sh.colIdBase) ?? 0;
  if (len <= list.length) return { ids: list, base };
  // Round up so typing a few rows further down doesn't re-key the whole sheet each time.
  const want = Math.ceil(len / MARGIN) * MARGIN;
  let m = matCache.get(list); if (!m) { m = new Map(); matCache.set(list, m); }
  const key = `${base}|${want}`;
  let hit = m.get(key);
  if (!hit) { hit = materialise(sh, axis, want); m.set(key, hit); }
  return hit;
}

const linesCache = new WeakMap<string[], SyncLine[]>();
function linesOf(ids: string[]): SyncLine[] {
  let l = linesCache.get(ids);
  if (!l) { l = ids.map(id => ({ id })); linesCache.set(ids, l); dedupeCache.set(l, ids); }
  return l;
}

export function toSync(wb: Workbook): SyncWorkbook {
  // Materialise ids so every used line (plus a margin) has an explicit, stable id.
  const sheets = wb.sheets.map(sh => {
    const u = usedExtent(sh.cells);
    const rr = stableMaterialise(sh, 'row', u.r + 1 + MARGIN), cc = stableMaterialise(sh, 'col', u.c + 1 + MARGIN);
    if (rr.ids === sh.rowIds && cc.ids === sh.colIds) return sh;
    return { ...sh, rowIds: rr.ids, rowIdBase: rr.base, colIds: cc.ids, colIdBase: cc.base };
  });
  const byId = new Map(sheets.map(s => [s.id, s]));
  const byName = new Map(sheets.map(s => [s.name.toLowerCase(), s]));
  const idsKey = sheets.map(s => `${gen(s.rowIds)}.${gen(s.colIds)}.${s.name}`).join('|');
  const out: SyncSheet[] = sheets.map(sh => {
    const ctx: Ctx = { byId, byName, host: sh };
    const rowIds = sh.rowIds!, colIds = sh.colIds!;
    const cells: Record<string, Record<string, Cell>> = {};
    for (const rk in sh.cells) {
      const row = sh.cells[rk];
      const key = `${idsKey}#${sh.id}`;
      const hit = rowCache.get(row);
      let enc: Record<string, Cell>;
      if (hit && hit.key === key) enc = hit.out;
      else {
        enc = {};
        for (const ck in row) {
          const c = row[ck];
          enc[idAt(sh, 'col', +ck)] = c.f ? { ...c, f: encodeFormula(c.f, ctx) } : c;
        }
        rowCache.set(row, { key, out: enc });
      }
      cells[idAt(sh, 'row', +rk)] = enc;
    }
    const byIdx = (m: Record<string, number> | undefined, axis: Axis) => {
      if (!m) return undefined;
      const o: Record<string, number> = {};
      for (const k in m) o[idAt(sh, axis, +k)] = m[k];
      return o;
    };
    const ids = (l: number[] | undefined, axis: Axis) => (l ? l.map(i => idAt(sh, axis, i)) : undefined);
    const { rowIds: _r, colIds: _c, cells: _cells, rowHeights, colWidths, hiddenRows, hiddenCols, filteredRows, ...rest } = sh;
    void _r; void _c; void _cells;
    const s: SyncSheet = { ...rest, rows: linesOf(rowIds), cols: linesOf(colIds), cells };
    const rh = byIdx(rowHeights, 'row'); if (rh) s.rowHeights = rh;
    const cw = byIdx(colWidths, 'col'); if (cw) s.colWidths = cw;
    const hr = ids(hiddenRows, 'row'); if (hr) s.hiddenRows = hr;
    const hc = ids(hiddenCols, 'col'); if (hc) s.hiddenCols = hc;
    const fr = ids(filteredRows, 'row'); if (fr) s.filteredRows = fr;
    return s;
  });
  return { ...wb, $sync: SYNC_MARK, sheets: out };
}

export function fromSync(s: SyncWorkbook): Workbook {
  // First pass: id lists, so formulas can resolve refs into any sheet.
  const shells: Sheet[] = s.sheets.map(ss => {
    const { rows, cols, cells: _c, rowHeights: _rh, colWidths: _cw, hiddenRows: _hr, hiddenCols: _hc, filteredRows: _fr, ...rest } = ss;
    void _c; void _rh; void _cw; void _hr; void _hc; void _fr;
    const rowIds = dedupeCached(rows), colIds = dedupeCached(cols);
    // The implicit-id base is derived from the merged list, never trusted as a merged number:
    // two devices that each materialised a different number of ids must not reuse one.
    return { ...(rest as Omit<Sheet, 'cells'>), cells: {}, rowIds, colIds, rowIdBase: safeBase(rowIds, ss.rowIdBase), colIdBase: safeBase(colIds, ss.colIdBase) } as Sheet;
  });
  const byId = new Map(shells.map(sh => [sh.id, sh]));
  const byName = new Map(shells.map(sh => [sh.name.toLowerCase(), sh]));
  const lookups = makeLookups();
  const idsKey = shells.map(sh => `${gen(sh.rowIds)}.${gen(sh.colIds)}.${sh.rowIdBase}.${sh.colIdBase}.${sh.name}`).join('|');
  const sheets = s.sheets.map((ss, i) => {
    const sh = shells[i];
    const ctx: Ctx = { byId, byName, host: sh };
    const cells: CellGrid = {};
    const key = `${idsKey}#${sh.id}`;
    for (const rid in ss.cells) {
      const ri = lookups.index(sh, 'row', rid);
      if (ri < 0) continue; // its row was deleted by someone else
      const row = ss.cells[rid];
      const hit = decodeCache.get(row);
      if (hit && hit.key === key) { cells[ri] = hit.out; continue; }
      const out: Record<string, Cell> = {};
      for (const cid in row) {
        const ci = lookups.index(sh, 'col', cid);
        if (ci < 0) continue;
        const c = row[cid];
        out[ci] = c.f && c.f.includes(SEP) ? { ...c, f: decodeFormula(c.f, ctx, lookups) } : c;
      }
      decodeCache.set(row, { key, out });
      cells[ri] = out;
    }
    const back = (m: Record<string, number> | undefined, axis: Axis) => {
      if (!m) return undefined;
      const o: Record<string, number> = {};
      for (const id in m) { const k = lookups.index(sh, axis, id); if (k >= 0) o[k] = m[id]; }
      return o;
    };
    const list = (l: string[] | undefined, axis: Axis) => (l ? l.map(id => lookups.index(sh, axis, id)).filter(k => k >= 0).sort((a, b) => a - b) : undefined);
    const out: Sheet = { ...sh, cells };
    const rh = back(ss.rowHeights, 'row'); if (rh) out.rowHeights = rh;
    const cw = back(ss.colWidths, 'col'); if (cw) out.colWidths = cw;
    const hr = list(ss.hiddenRows, 'row'); if (hr) out.hiddenRows = hr;
    const hc = list(ss.hiddenCols, 'col'); if (hc) out.hiddenCols = hc;
    const fr = list(ss.filteredRows, 'row'); if (fr) out.filteredRows = fr;
    return out;
  });
  const { $sync: _m, sheets: _s, ...rest } = s;
  void _m; void _s;
  return { ...(rest as Omit<Workbook, 'sheets'>), sheets };
}

function safeBase(ids: string[], stored: number | undefined): number {
  let max = -1;
  for (const id of ids) { const m = /^t(\d+)$/.exec(id); if (m && +m[1] > max) max = +m[1]; }
  return Math.max(stored ?? 0, max + 1);
}

const decodeCache = new WeakMap<object, { key: string; out: Record<string, Cell> }>();
const dedupeCache = new WeakMap<SyncLine[], string[]>();
function dedupeCached(lines: SyncLine[] | undefined): string[] {
  if (!lines) return [];
  let d = dedupeCache.get(lines);
  if (!d) { d = dedupe(lines); dedupeCache.set(lines, d); }
  return d;
}

function dedupe(lines: SyncLine[] | undefined): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const l of lines ?? []) if (l && typeof l.id === 'string' && !seen.has(l.id)) { seen.add(l.id); out.push(l.id); }
  return out;
}
