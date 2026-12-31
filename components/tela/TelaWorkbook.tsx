/**
 * TelaWorkbook — the Grid device's full spreadsheet UI (wave 2, S1).
 *
 * The canvas grid kit in ./grid (paint, axis, selection, fill handle, formula
 * assist) on top of the sheet engine (services/tela/sheet). Every edit is a
 * pure sheet op that returns a new Workbook; the component hands it to
 * `onWorkbook`, which the Tela canvas turns into one GRID_WORKBOOK op (one
 * undo step in the document history, with the bounded legacy `cells` view
 * refreshed for older readers). Nothing here owns workbook state: the device
 * prop is the truth, so co-editing, undo and cloud sync keep working.
 *
 * S1 scope: canvas grid with frozen panes, multi-range selection, keyboard
 * navigation, in-cell + formula-bar editing with ref colouring and function
 * autocomplete, clipboard (Excel / Sheets HTML), fill handle, column resize,
 * sheet tabs, a formatting toolbar, insert/delete rows and columns, freeze,
 * merge, xlsx export. See docs/tela-sheets-parity.md §12.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TelaGridDevice } from '../../types';
import {
  addSheet, clearRange, copyToClipboard, deleteCols, deleteRows, deleteSheet, exportXlsx, forEachCell, freezePanes, getCell,
  getStyleAt, insertCols, insertRows, mergeAt as sheetMergeAt, mergeCells, moveRange, numberToText, parseClipboard, parseRange,
  pasteClipboard, rangeToA1, renameSheet, setColWidths, setCellInput, setNumberFormat, setStyle, suggestFunctions, toA1,
  unmergeCells, validateSheetName, evaluateConditionalFormats, CellError, fromStored, engineSource, listOptions, validateValue, textToNumber,
  setFilter, setRowHeights, setRowsHidden, setColsHidden, sortRange, setProtection, writeCells,
  type BorderSide, type Cell, type CfVisual, type FindMatch, type Scalar, type Sheet, type Workbook,
} from '../../services/tela/sheet';
import { FindPanel, NamesPanel, CfPanel, DvPanel, FilterMenu, ContextMenu, type MenuItem } from './grid/WorkbookPanels';
import { BooksPanel } from './grid/BooksPanel';
import { Axis } from './grid/axis';
import { idAt, indexOfId } from '../../services/tela/sheet/identity';
import type { GridCursor, GridPeer } from './grid/peers';
import { paintGrid, geometry, rangeRect, type CellReader, type Overlay } from './grid/paint';
import {
  addRange, currentRegion, extendTo, lastRange, navigate, selectAll, selectCell, selectCols, selectRows, single,
  type NavContext, type Pos, type Rect, type Selection,
} from './grid/selection';
import { applyFill, filledArea, planFill, type FillPlan } from './grid/fillHandle';
import { refSpans, identAtCaret, fnContext, sigArgs, activeArg, autoClose } from './grid/formulaAssist';
import { deviceWorkbook, engineFor, legacyView, pinEngine, onEngineSettled, type GridLinkContext } from './grid/runtime';

export interface WorkbookCommit { label: string; cells: Record<string, string>; rows: number; cols: number }

interface Props {
  device: TelaGridDevice;
  readOnly?: boolean;
  formulaContext?: GridLinkContext;
  /** One call per user edit: the new workbook plus the refreshed legacy view. */
  onWorkbook?: (wb: Workbook, commit: WorkbookCommit) => void;
  /** Collaborators' cursors on this Grid (stable row/col ids). */
  peers?: GridPeer[];
  /** Report this person's cursor to collaborators. */
  onCursor?: (c: GridCursor | null) => void;
  /** Document owners (and solo documents) can unprotect sheets. */
  canUnprotect?: boolean;
}

const HEADER_W = 46, HEADER_H = 22, DEF_COL = 100, DEF_ROW = 22;
const MIN_ROWS = 1000, MIN_COLS = 26;

const NUM_FORMATS: { label: string; code: string }[] = [
  { label: 'General', code: 'General' },
  { label: 'Number', code: '#,##0.00' },
  { label: 'Whole number', code: '#,##0' },
  { label: 'Currency', code: '$#,##0.00' },
  { label: 'Accounting', code: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)' },
  { label: 'Percent', code: '0.00%' },
  { label: 'Scientific', code: '0.00E+00' },
  { label: 'Date', code: 'yyyy-mm-dd' },
  { label: 'Time', code: 'h:mm AM/PM' },
  { label: 'Text', code: '@' },
];

/** What the user typed into a cell, for the editor and the formula bar. */
export function cellInputText(cell: Cell | undefined): string {
  if (!cell) return '';
  if (cell.f !== undefined && cell.f !== '') return `=${cell.f}`;
  const v = cell.v as Scalar | { e: string } | { $: string } | undefined;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return numberToText(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof CellError) return v.code;
  if (typeof v === 'object' && '$' in v) { const r = fromStored(v as never); return r instanceof CellError ? r.code : String(r); } // money, quantity, value ± σ
  if (typeof v === 'object' && 'e' in v) return v.e; // stored error literal
  return String(v);
}

function usedExtent(sheet: Sheet): { r2: number; c2: number } {
  let r2 = -1, c2 = -1;
  forEachCell(sheet.cells, (r, c) => { if (r > r2) r2 = r; if (c > c2) c2 = c; });
  return { r2, c2 };
}

function activeSheetOf(wb: Workbook, wanted?: string): Sheet {
  return wb.sheets.find(s => s.id === wanted) ?? wb.sheets.find(s => s.id === wb.activeSheet) ?? wb.sheets[0];
}

const btn: React.CSSProperties = {
  height: 26, minWidth: 26, padding: '0 7px', border: '1px solid transparent', borderRadius: 6, background: 'transparent',
  color: '#3B3149', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
};
const btnOn: React.CSSProperties = { ...btn, background: '#EADCF5', border: '1px solid #D3BCE6', color: '#5A007F' };
const sep = <span style={{ width: 1, height: 18, background: '#E1DBE9', margin: '0 4px' }} />;

type Drag =
  | { kind: 'select'; extend: boolean }
  | { kind: 'rows'; from: number }
  | { kind: 'cols'; from: number }
  | { kind: 'fill'; plan: FillPlan }
  | { kind: 'resizeCol'; col: number; startX: number; startW: number; w: number }
  | { kind: 'resizeRow'; row: number; startY: number; startH: number; h: number };

interface EditState { row: number; col: number; text: string; source: 'cell' | 'bar'; caret?: number }

const TelaWorkbook: React.FC<Props> = ({ device, readOnly, formulaContext, onWorkbook, peers, onCursor, canUnprotect = true }) => {
  const wb = deviceWorkbook(device);
  const [sheetId, setSheetId] = useState<string>(() => activeSheetOf(wb).id);
  const sheet = activeSheetOf(wb, sheetId);
  useEffect(() => { if (sheet.id !== sheetId) setSheetId(sheet.id); }, [sheet.id, sheetId]);

  const engine = engineFor(device, formulaContext);
  const [, setSettled] = useState(0);
  useEffect(() => {
    const release = pinEngine(device.id);
    const off = onEngineSettled(device.id, () => setSettled(n => n + 1));
    return () => { off(); release(); };
  }, [device.id]);

  const [sel, setSel] = useState<Selection>(() => single(0, 0));
  const [edit, setEdit] = useState<EditState | null>(null);
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [copyRect, setCopyRect] = useState<{ rect: Rect; sheetId: string; cut: boolean } | null>(null);
  const [fillPreview, setFillPreview] = useState<Rect | null>(null);
  const [resizeGhost, setResizeGhost] = useState<{ col: number; w: number } | null>(null);
  const [rowGhost, setRowGhost] = useState<{ row: number; h: number } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string; error?: string } | null>(null);
  const [acIndex, setAcIndex] = useState(0);
  const [panel, setPanel] = useState<null | 'find' | 'replace' | 'names' | 'cf' | 'dv' | 'books'>(null);
  const [findHits, setFindHits] = useState<FindMatch[]>([]);
  const [filterMenu, setFilterMenu] = useState<{ col: number; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: 'cells' | 'rows' | 'cols' } | null>(null);
  const [dvOpen, setDvOpen] = useState(false);
  const [notice, setNotice] = useState<{ title: string; message: string; tone: 'error' | 'info' } | null>(null);
  const [noteEdit, setNoteEdit] = useState<{ row: number; col: number; text: string } | null>(null);
  const [hoverNote, setHoverNote] = useState<{ row: number; col: number } | null>(null);
  const autoScrollRef = useRef<{ timer: number; dx: number; dy: number; x: number; y: number } | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const focusRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<Drag | null>(null);
  /** Screen pixels per layout pixel (the Tela canvas zoom); 1 outside a zoomed canvas. */
  const screenScale = useCallback(() => { const el = hostRef.current; if (!el || !el.offsetWidth) return 1; const k = el.getBoundingClientRect().width / el.offsetWidth; return Number.isFinite(k) && k > 0 ? k : 1; }, []);

  // ── Layout ─────────────────────────────────────────────────────────────────
  const used = useMemo(() => usedExtent(sheet), [sheet]);
  const rowCount = Math.max(MIN_ROWS, sheet.rowCount ?? 0, used.r2 + 200);
  const colCount = Math.max(MIN_COLS, sheet.colCount ?? 0, used.c2 + 10);
  const colWidths = useMemo(() => {
    if (!resizeGhost) return sheet.colWidths;
    return { ...(sheet.colWidths ?? {}), [resizeGhost.col]: resizeGhost.w };
  }, [sheet.colWidths, resizeGhost]);
  const rowHeights = useMemo(() => (rowGhost ? { ...(sheet.rowHeights ?? {}), [rowGhost.row]: rowGhost.h } : sheet.rowHeights), [sheet.rowHeights, rowGhost]);
  const rows = useMemo(() => new Axis(rowCount, sheet.defaultRowHeight ?? DEF_ROW, rowHeights, [...(sheet.hiddenRows ?? []), ...(sheet.filteredRows ?? [])]), [rowCount, sheet.defaultRowHeight, rowHeights, sheet.hiddenRows, sheet.filteredRows]);
  const cols = useMemo(() => new Axis(colCount, sheet.defaultColWidth ?? DEF_COL, colWidths, sheet.hiddenCols), [colCount, sheet.defaultColWidth, colWidths, sheet.hiddenCols]);
  const frozenRows = sheet.freeze?.rows ?? 0, frozenCols = sheet.freeze?.cols ?? 0;
  const merges = useMemo(() => (sheet.merges ?? []).map(m => parseRange(m)).filter((r): r is Rect => !!r), [sheet.merges]);
  const mergeAtFn = useCallback((r: number, c: number) => merges.find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) ?? null, [merges]);

  const geoParams = { rows, cols, headerW: HEADER_W, headerH: HEADER_H, scrollX: scroll.x, scrollY: scroll.y, frozenRows, frozenCols, width: size.w, height: size.h };
  const geo = geometry(geoParams);

  const sheetIndex = engine.sheetIndexOf(sheet.id);
  const navCtx: NavContext = useMemo(() => ({
    maxRow: rowCount - 1, maxCol: colCount - 1,
    isBlank: (r, c) => { const v = engine.getValue(sheetIndex, r, c); return v === null || v === undefined || v === ''; },
    rowHidden: r => rows.isHidden(r), colHidden: c => cols.isHidden(c),
    mergeAt: mergeAtFn,
    pageRows: Math.max(1, Math.floor((size.h - HEADER_H) / (sheet.defaultRowHeight ?? DEF_ROW)) - 1),
    pageCols: 8,
    usedEnd: { row: Math.max(0, used.r2), col: Math.max(0, used.c2) },
    home: { row: frozenRows, col: frozenCols },
  }), [rowCount, colCount, engine, sheetIndex, rows, cols, mergeAtFn, size.h, sheet.defaultRowHeight, used, frozenRows, frozenCols]);

  // ── Commit ─────────────────────────────────────────────────────────────────
  const commit = useCallback((next: Workbook, label: string) => {
    if (readOnly || !onWorkbook || next === wb) return;
    const eng = engineFor({ ...device, workbook: next }, formulaContext);
    const lv = legacyView(eng, next);
    onWorkbook(next, { label, cells: lv.cells, rows: lv.rows, cols: lv.cols });
  }, [readOnly, onWorkbook, wb, device, formulaContext]);

  // ── Size ───────────────────────────────────────────────────────────────────
  useLayoutEffect(() => {
    const el = hostRef.current; if (!el) return;
    // Layout size, not screen size: the Tela canvas zooms frames with a CSS transform.
    const ro = new ResizeObserver(() => { setSize({ w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Paint ──────────────────────────────────────────────────────────────────
  const editRefs = useMemo(() => (edit && edit.text.startsWith('=') ? refSpans(edit.text) : []), [edit]);
  useLayoutEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    // Render at the zoomed screen resolution so text stays sharp when the canvas is zoomed in.
    const dpr = Math.min(4, (window.devicePixelRatio || 1) * Math.max(0.5, screenScale()));
    if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
      canvas.width = Math.round(size.w * dpr); canvas.height = Math.round(size.h * dpr);
    }
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reader: CellReader = {
      value: (r, c) => engine.getValue(sheetIndex, r, c),
      numFmt: (r, c) => { const cell = getCell(sheet.cells, r, c); return cell?.s ? wb.styles[cell.s]?.numFmt : undefined; },
    };
    let cf = new Map<string, CfVisual>();
    if (sheet.conditionalFormats?.length) {
      const vr = geo.visRows, vc = geo.visCols;
      const r1 = Math.min(vr[0] ?? 0, 0), r2 = vr[vr.length - 1] ?? 0, c1 = 0, c2 = vc[vc.length - 1] ?? 0;
      try { cf = evaluateConditionalFormats(engine, wb, sheet.id, { r1, c1, r2, c2 }); } catch { /* bad rule: draw without CF */ }
    }
    const info = engine.getCellInfo(sheetIndex, sel.active.row, sel.active.col);
    const spillAnchor = info.spillAnchor ?? (info.spill ? sel.active : null);
    const spillArea = spillAnchor ? engine.getCellInfo(sheetIndex, spillAnchor.row, spillAnchor.col).spill ?? null : null;
    const overlay: Overlay = {
      refs: [
        ...editRefs.filter(s => s.range).map(s => ({ range: s.range!, color: s.color, sheetMatch: !s.sheet || s.sheet.toLowerCase() === sheet.name.toLowerCase() })),
        ...peerCells.map(p => ({ range: { r1: p.row, c1: p.col, r2: p.row, c2: p.col }, color: p.color, sheetMatch: true })),
      ],
      spill: spillArea ? { r1: spillArea.r1, c1: spillArea.c1, r2: spillArea.r2, c2: spillArea.c2 } : null,
      copy: copyRect && copyRect.sheetId === sheet.id ? copyRect.rect : null,
      fillPreview,
      editing: edit && edit.source === 'cell' ? { row: edit.row, col: edit.col } : null,
      findHits: findHits.length ? new Set(findHits.filter(h => h.sheetId === sheet.id).map(h => h.a1)) : undefined,
    };
    const fr = sheet.filter ? parseRange(sheet.filter.range) : null;
    const filter = fr && sheet.filter ? { row: fr.r1, c1: fr.c1, c2: fr.c2, active: new Set(sheet.filter.columns.map(c => c.col)) } : null;
    const tables = (sheet.tables ?? []).map(t => { const r = parseRange(t.range); return r ? { range: r, header: t.headerRow !== false, style: t.style } : null; }).filter((t): t is { range: Rect; header: boolean; style: string | undefined } => !!t);
    paintGrid({
      ctx, width: size.w, height: size.h, wb, sheet, reader, rows, cols, headerW: HEADER_W, headerH: HEADER_H, zoom: 1,
      scrollX: scroll.x, scrollY: scroll.y, frozenRows, frozenCols, selection: sel, cf, merges, showGrid: sheet.showGridLines !== false,
      overlay, tables, readOnly, filter,
    });
  });

  // ── Hit testing ────────────────────────────────────────────────────────────
  const hit = useCallback((clientX: number, clientY: number) => {
    const host = hostRef.current!.getBoundingClientRect();
    const k = screenScale();
    const x = (clientX - host.left) / k, y = (clientY - host.top) / k;
    // Live scroll offsets: the auto-scroll timer moves the scroller between renders.
    const sx = scrollerRef.current?.scrollLeft ?? scroll.x, sy = scrollerRef.current?.scrollTop ?? scroll.y;
    const fr = Math.min(frozenRows, rows.count), fc = Math.min(frozenCols, cols.count);
    const FH = rows.offsetOf(fr), FW = cols.offsetOf(fc);
    const rowAt = (py: number) => (py - HEADER_H < FH ? rows.indexAt(py - HEADER_H) : rows.indexAt(py - HEADER_H - FH + rows.offsetOf(fr) + sy));
    const colAt = (px: number) => (px - HEADER_W < FW ? cols.indexAt(px - HEADER_W) : cols.indexAt(px - HEADER_W - FW + cols.offsetOf(fc) + sx));
    return { x, y, inColHeader: y < HEADER_H, inRowHeader: x < HEADER_W, row: rowAt(Math.max(HEADER_H, y)), col: colAt(Math.max(HEADER_W, x)) };
  }, [frozenRows, frozenCols, rows, cols, scroll]);

  const selRect = lastRange(sel);

  // Sheet protection (Excel semantics: guards against accidental edits; roles are the real access control).
  const allowRects = useMemo(() => (sheet.protection?.allow ?? '').split(/\s+/).map(r => parseRange(r)).filter((r): r is Rect => !!r), [sheet.protection]);
  const canEditRects = useCallback((touched?: Rect[] | 'any') => {
    if (!sheet.protection || touched === 'any') return true;
    return !!touched && touched.length > 0 && touched.every(r => allowRects.some(a => r.r1 >= a.r1 && r.r2 <= a.r2 && r.c1 >= a.c1 && r.c2 <= a.c2));
  }, [sheet.protection, allowRects]);
  const tellProtected = useCallback(() => setNotice({
    title: 'This sheet is protected',
    message: canUnprotect ? 'Unprotect it from the right-click menu to change it.' + (allowRects.length ? ' The unlocked cells can still be edited.' : '') : 'Only the document owner can unprotect it.' + (allowRects.length ? ' You can edit the unlocked cells.' : ''),
    tone: 'info',
  }), [canUnprotect, allowRects.length]);

  // ── Collaborators ──────────────────────────────────────────────────────────
  // Report my cursor by stable ids, so it stays on the right cell while others insert rows.
  const cursorKey = `${sheet.id}:${idAt(sheet, 'row', sel.active.row)}:${idAt(sheet, 'col', sel.active.col)}`;
  const onCursorRef = useRef(onCursor);
  onCursorRef.current = onCursor;
  // Only after the person moves in this grid: several grids on one canvas shouldn't all claim the cursor.
  const firstCursor = useRef(true);
  useEffect(() => {
    if (firstCursor.current) { firstCursor.current = false; return; }
    const [sid, rowId, colId] = cursorKey.split(':');
    onCursorRef.current?.({ deviceId: device.id, sheetId: sid, rowId, colId });
  }, [cursorKey, device.id]);
  useEffect(() => () => onCursorRef.current?.(null), []);
  const peerCells = useMemo(() => (peers ?? []).filter(p => p.sheetId === sheet.id).map(p => {
    const row = indexOfId(sheet, 'row', p.rowId), col = indexOfId(sheet, 'col', p.colId);
    return row < 0 || col < 0 ? null : { ...p, row, col };
  }).filter((p): p is NonNullable<typeof p> => !!p), [peers, sheet]);
  const selScreen = rangeRect(geo, rows, cols, selRect);
  const fillHandleAt = { x: selScreen.x + selScreen.w, y: selScreen.y + selScreen.h };

  // ── Keep the active cell in view ───────────────────────────────────────────
  const reveal = useCallback((p: Pos) => {
    const sc = scrollerRef.current; if (!sc) return;
    const fr = Math.min(frozenRows, rows.count), fc = Math.min(frozenCols, cols.count);
    const FH = rows.offsetOf(fr), FW = cols.offsetOf(fc);
    const viewH = size.h - HEADER_H - FH, viewW = size.w - HEADER_W - FW;
    if (p.row >= fr) {
      const top = rows.offsetOf(p.row) - rows.offsetOf(fr), bottom = top + rows.sizeOf(p.row);
      if (top < sc.scrollTop) sc.scrollTop = top; else if (bottom > sc.scrollTop + viewH) sc.scrollTop = bottom - viewH;
    }
    if (p.col >= fc) {
      const left = cols.offsetOf(p.col) - cols.offsetOf(fc), right = left + cols.sizeOf(p.col);
      if (left < sc.scrollLeft) sc.scrollLeft = left; else if (right > sc.scrollLeft + viewW) sc.scrollLeft = Math.max(0, right - viewW);
    }
  }, [frozenRows, frozenCols, rows, cols, size]);

  const setSelection = useCallback((s: Selection, show = true) => { setSel(s); if (show) reveal(s.active); }, [reveal]);

  // ── Editing ────────────────────────────────────────────────────────────────
  const activeCell = getCell(sheet.cells, sel.active.row, sel.active.col);
  const activeInput = cellInputText(activeCell);
  const beginEdit = useCallback((text?: string, source: 'cell' | 'bar' = 'cell') => {
    if (readOnly) return;
    if (!canEditRects([{ r1: sel.active.row, c1: sel.active.col, r2: sel.active.row, c2: sel.active.col }])) { tellProtected(); return; }
    const t = text ?? cellInputText(getCell(sheet.cells, sel.active.row, sel.active.col));
    setEdit({ row: sel.active.row, col: sel.active.col, text: t, source, caret: t.length });
    setAcIndex(0);
  }, [readOnly, sheet.cells, sel.active, canEditRects, tellProtected]);

  useEffect(() => {
    if (!edit) return;
    const el = edit.source === 'cell' ? editorRef.current : barRef.current;
    if (el && document.activeElement !== el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); }
  }, [edit?.source, edit?.row, edit?.col]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishEdit = useCallback((move: 'down' | 'up' | 'right' | 'left' | null, cancel = false) => {
    if (!edit) return;
    const { row, col } = edit;
    if (!cancel) {
      const text = edit.text.startsWith('=') ? autoClose(edit.text) : edit.text;
      if (!text.startsWith('=') && sheet.dataValidations?.length) {
        const value: Scalar = text === '' ? null : textToNumber(text) ?? (/^(true|false)$/i.test(text) ? /^t/i.test(text) : text);
        const v = validateValue(engine, wb, sheet.id, row, col, value);
        if (!v.ok) {
          const title = v.title || 'This value isn’t allowed here';
          const message = v.message || 'It doesn’t meet the data-validation rule for this cell.';
          if (!v.style || v.style === 'stop') { setNotice({ title, message, tone: 'error' }); return; }
          if (v.style === 'warning' && !window.confirm(`${title}\n\n${message}\n\nKeep this value?`)) return;
          if (v.style === 'information') setNotice({ title, message, tone: 'info' });
        }
      }
      setNotice(null);
      if (text !== cellInputText(getCell(sheet.cells, row, col))) {
        try { commit(setCellInput(wb, sheet.id, { row, col }, text).workbook, 'Edit cell'); } catch { /* invalid input: keep old value */ }
      }
    }
    setEdit(null);
    const base = single(row, col);
    const key = move === 'down' ? 'Enter' : move === 'up' ? 'Enter' : move === 'right' ? 'Tab' : move === 'left' ? 'Tab' : null;
    const s0 = sel.active.row === row && sel.active.col === col ? sel : base;
    const next = key ? navigate(s0, { key, shift: move === 'up' || move === 'left' }, navCtx) : null;
    setSelection(next ?? s0);
    setTimeout(() => focusRef.current?.focus());
  }, [edit, sheet, wb, commit, sel, navCtx, setSelection, engine]);

  // Function autocomplete for the active editor text.
  const ac = useMemo(() => {
    if (!edit || !edit.text.startsWith('=')) return null;
    const caret = edit.caret ?? edit.text.length;
    const id = identAtCaret(edit.text, caret);
    if (id && id.prefix.length >= 1 && /^[A-Za-z]/.test(id.prefix)) {
      const items = suggestFunctions(id.prefix).slice(0, 8);
      if (items.length) return { kind: 'list' as const, items, id };
    }
    const fc = fnContext(edit.text, caret);
    if (fc) {
      const info = suggestFunctions(fc.name).find(f => f.name.toUpperCase() === fc.name.toUpperCase());
      if (info) return { kind: 'sig' as const, info, arg: activeArg(info.sig, fc.argIndex), args: sigArgs(info.sig) };
    }
    return null;
  }, [edit]);

  const acceptSuggestion = useCallback((name: string) => {
    if (!edit || !ac || ac.kind !== 'list') return;
    const { start, end } = ac.id;
    const text = `${edit.text.slice(0, start)}${name}(${edit.text.slice(end)}`;
    const caret = start + name.length + 1;
    setEdit({ ...edit, text, caret });
    setTimeout(() => { const el = edit.source === 'cell' ? editorRef.current : barRef.current; el?.focus(); el?.setSelectionRange(caret, caret); });
  }, [edit, ac]);

  const onEditorKey = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    e.stopPropagation();
    if (ac?.kind === 'list') {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAcIndex(i => (i + 1) % ac.items.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAcIndex(i => (i - 1 + ac.items.length) % ac.items.length); return; }
      if (e.key === 'Tab') { e.preventDefault(); acceptSuggestion(ac.items[Math.min(acIndex, ac.items.length - 1)].name); return; }
    }
    if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); finishEdit(e.shiftKey ? 'up' : 'down'); return; }
    if (e.key === 'Enter' && e.altKey && edit) { e.preventDefault(); const el = e.currentTarget; const p = el.selectionStart ?? edit.text.length; setEdit({ ...edit, text: `${edit.text.slice(0, p)}\n${edit.text.slice(p)}`, caret: p + 1 }); return; }
    if (e.key === 'Tab') { e.preventDefault(); finishEdit(e.shiftKey ? 'left' : 'right'); return; }
    if (e.key === 'Escape') { e.preventDefault(); setNotice(null); finishEdit(null, true); return; }
  };
  const onEditorChange = (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!edit) return;
    setEdit({ ...edit, text: e.target.value, caret: e.target.selectionStart ?? e.target.value.length });
    setAcIndex(0);
  };
  const onEditorSelect = (e: React.SyntheticEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!edit) return;
    const c = (e.currentTarget as HTMLInputElement).selectionStart ?? edit.text.length;
    if (c !== edit.caret) setEdit({ ...edit, caret: c });
  };

  // ── Range helpers ──────────────────────────────────────────────────────────
  const ranges = sel.ranges.map(r => rangeToA1(r));
  /** `touched`: the cells an op changes (protected sheets allow edits only inside unlocked ranges); 'any' skips the check. */
  const applyOp = useCallback((fn: (w: Workbook) => { workbook: Workbook } | Workbook, label: string, touched?: Rect[] | 'any') => {
    if (readOnly) return;
    if (!canEditRects(touched)) { tellProtected(); return; }
    try { const out = fn(wb); commit('sheets' in out && 'styles' in out ? (out as Workbook) : (out as { workbook: Workbook }).workbook, label); } catch (err) { console.warn('[TelaWorkbook]', label, err); }
  }, [readOnly, wb, commit, canEditRects, tellProtected]);
  const guardedCommit = useCallback((next: Workbook, label: string) => { if (sheet.protection) { tellProtected(); return; } commit(next, label); }, [sheet.protection, commit, tellProtected]);

  const activeStyle = getStyleAt(wb, sheet.id, sel.active);
  // Style patches deep-merge (null removes a key), so each control patches only its own property.
  const toggleFont = (k: 'bold' | 'italic' | 'underline' | 'strike') => applyOp(w => setStyle(w, sheet.id, ranges, { font: { [k]: activeStyle.font?.[k] ? null : true } }), 'Format cells', sel.ranges);
  const setAlign = (h: 'left' | 'center' | 'right') => applyOp(w => setStyle(w, sheet.id, ranges, { align: { h: activeStyle.align?.h === h ? null : h } }), 'Align', sel.ranges);
  const toggleWrap = () => applyOp(w => setStyle(w, sheet.id, ranges, { align: { wrap: activeStyle.align?.wrap ? null : true } }), 'Wrap text', sel.ranges);
  const setFill = (color: string | null) => applyOp(w => setStyle(w, sheet.id, ranges, { fill: color ? { color } : null }), 'Fill colour', sel.ranges);
  const setTextColor = (color: string) => applyOp(w => setStyle(w, sheet.id, ranges, { font: { color } }), 'Text colour', sel.ranges);
  const setFontSize = (size: number) => applyOp(w => setStyle(w, sheet.id, ranges, { font: { size } }), 'Font size', sel.ranges);
  const setBorders = (mode: string) => {
    const thin: BorderSide = { style: 'thin', color: '#5E5470' };
    const thick: BorderSide = { style: 'medium', color: '#1B1523' };
    applyOp(w => {
      let out = w;
      for (const r of sel.ranges) {
        const all = rangeToA1(r);
        if (mode === 'none') { out = setStyle(out, sheet.id, all, { borders: null }).workbook; continue; }
        if (mode === 'all') { out = setStyle(out, sheet.id, all, { borders: { top: thin, right: thin, bottom: thin, left: thin } }).workbook; continue; }
        const edge = (rr: Rect, side: 'top' | 'right' | 'bottom' | 'left', b: BorderSide) => { out = setStyle(out, sheet.id, rangeToA1(rr), { borders: { [side]: b } }).workbook; };
        if (mode === 'outside' || mode === 'top') edge({ ...r, r2: r.r1 }, 'top', thin);
        if (mode === 'outside' || mode === 'bottom') edge({ ...r, r1: r.r2 }, 'bottom', thin);
        if (mode === 'thickBottom') edge({ ...r, r1: r.r2 }, 'bottom', thick);
        if (mode === 'outside') { edge({ ...r, c2: r.c1 }, 'left', thin); edge({ ...r, c1: r.c2 }, 'right', thin); }
      }
      return out;
    }, 'Borders', sel.ranges);
  };
  const setFmt = (code: string) => applyOp(w => setNumberFormat(w, sheet.id, ranges, code), 'Number format', sel.ranges);
  const mergedHere = sheetMergeAt(sheet, sel.active.row, sel.active.col);
  const toggleMerge = () => applyOp(w => (mergedHere ? unmergeCells(w, sheet.id, rangeToA1(mergedHere)) : mergeCells(w, sheet.id, rangeToA1(selRect))), mergedHere ? 'Unmerge' : 'Merge cells');
  const setFreeze = (mode: string) => {
    const [r, c] = mode === 'none' ? [0, 0] : mode === 'row' ? [1, 0] : mode === 'col' ? [0, 1] : mode === 'both' ? [1, 1] : [sel.active.row, sel.active.col];
    applyOp(w => freezePanes(w, sheet.id, r, c), 'Freeze panes');
  };
  const insRows = (below: boolean) => applyOp(w => insertRows(w, sheet.id, below ? selRect.r2 + 1 : selRect.r1, selRect.r2 - selRect.r1 + 1), 'Insert rows');
  const delRows = () => applyOp(w => deleteRows(w, sheet.id, selRect.r1, selRect.r2 - selRect.r1 + 1), 'Delete rows');
  const insCols = (right: boolean) => applyOp(w => insertCols(w, sheet.id, right ? selRect.c2 + 1 : selRect.c1, selRect.c2 - selRect.c1 + 1), 'Insert columns');
  const delCols = () => applyOp(w => deleteCols(w, sheet.id, selRect.c1, selRect.c2 - selRect.c1 + 1), 'Delete columns');
  const clearSel = (what: 'contents' | 'formats' | 'all' = 'contents') => applyOp(w => sel.ranges.reduce((acc, r) => clearRange(acc, sheet.id, rangeToA1(r), what).workbook, w), what === 'formats' ? 'Clear formats' : 'Clear', sel.ranges);
  const src = useMemo(() => engineSource(engine), [engine]);
  /** The block a sort / filter acts on: the selection, or the data region around a single cell (Excel). */
  const workRange = (): Rect => (sel.ranges.length === 1 && (selRect.r1 !== selRect.r2 || selRect.c1 !== selRect.c2) ? selRect : currentRegion(sel.active, navCtx));
  const toggleFilter = () => {
    if (sheet.filter) { applyOp(w => setFilter(w, sheet.id, null, src), 'Remove filter'); return; }
    const r = workRange();
    applyOp(w => setFilter(w, sheet.id, { range: rangeToA1(r), columns: [] }, src), 'Filter');
  };
  const sortBy = (descending: boolean) => {
    const fr = sheet.filter ? parseRange(sheet.filter.range) : null;
    if (fr && sel.active.row >= fr.r1 && sel.active.row <= fr.r2 && sel.active.col >= fr.c1 && sel.active.col <= fr.c2) {
      applyOp(w => sortRange(w, sheet.id, rangeToA1({ ...fr, r1: fr.r1 + 1 }), [{ col: sel.active.col, descending }], { values: src }), descending ? 'Sort Z to A' : 'Sort A to Z');
      return;
    }
    const r = workRange();
    // A text first row over a numeric second row reads as a header row.
    const first = engine.getValue(sheetIndex, r.r1, sel.active.col), second = engine.getValue(sheetIndex, r.r1 + 1, sel.active.col);
    const header = r.r2 > r.r1 && typeof first === 'string' && typeof second !== 'string';
    applyOp(w => sortRange(w, sheet.id, rangeToA1(r), [{ col: sel.active.col, descending }], { hasHeader: header, values: src }), descending ? 'Sort Z to A' : 'Sort A to Z');
  };
  const rowsOf = (r: Rect) => Array.from({ length: r.r2 - r.r1 + 1 }, (_, i) => r.r1 + i);
  const colsOf = (r: Rect) => Array.from({ length: r.c2 - r.c1 + 1 }, (_, i) => r.c1 + i);
  const hideRows = (hidden: boolean) => {
    const r = hidden ? selRect : { ...selRect, r1: Math.max(0, selRect.r1 - 1), r2: selRect.r2 + 1 };
    applyOp(w => setRowsHidden(w, sheet.id, rowsOf(r), hidden), hidden ? 'Hide rows' : 'Unhide rows');
  };
  const hideCols = (hidden: boolean) => {
    const r = hidden ? selRect : { ...selRect, c1: Math.max(0, selRect.c1 - 1), c2: selRect.c2 + 1 };
    applyOp(w => setColsHidden(w, sheet.id, colsOf(r), hidden), hidden ? 'Hide columns' : 'Unhide columns');
  };
  /** The block a paste writes, for the protection check. */
  const pasteRect = (clip: { rows: unknown[][] }): Rect => ({ r1: sel.active.row, c1: sel.active.col, r2: sel.active.row + Math.max(1, clip.rows.length) - 1, c2: sel.active.col + Math.max(1, ...clip.rows.map(r => r.length)) - 1 });
  const [copiedCellStyle, setCopiedCellStyle] = useState<typeof activeStyle | null>(null);
  const pasteFromSystem = async (mode: 'all' | 'values' = 'all') => {
    try {
      const text = await navigator.clipboard.readText();
      const clip = parseClipboard({ text }, sel.active);
      applyOp(w => pasteClipboard(w, sheet.id, sel.active, clip, mode), mode === 'values' ? 'Paste values' : 'Paste', [pasteRect(clip)]);
    } catch { setNotice({ title: 'Paste from the menu isn’t available here', message: 'Press Ctrl+V to paste.', tone: 'info' }); }
  };
  const copyCellStyle = () => {
    setCopiedCellStyle(JSON.parse(JSON.stringify(activeStyle)));
  };
  const pasteCellStyle = () => {
    if (!copiedCellStyle) return;
    applyOp(w => setStyle(w, sheet.id, ranges, copiedCellStyle as any), 'Paste cell formatting', sel.ranges);
  };
  const copyViaMenu = (cut: boolean) => { focusRef.current?.focus(); const ok = document.execCommand(cut ? 'cut' : 'copy'); if (!ok) setNotice({ title: 'Copy from the menu isn’t available here', message: `Press Ctrl+${cut ? 'X' : 'C'}.`, tone: 'info' }); };
  const dvOptions = !readOnly ? listOptions(engine, wb, sheet.id, sel.active.row, sel.active.col) : null;
  const pickOption = (v: string) => { setDvOpen(false); applyOp(w => setCellInput(w, sheet.id, sel.active, v), 'Choose from list', [single(sel.active.row, sel.active.col).ranges[0]]); focusRef.current?.focus(); };

  const exportFile = () => {
    try {
      const bytes = exportXlsx(wb, { engine });
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(sheet.name || 'Workbook').replace(/[\\/:*?"<>|]+/g, '_')}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (err) { console.warn('[TelaWorkbook] export', err); }
  };

  // ── Keyboard (grid focused, not editing) ───────────────────────────────────
  const onGridKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (edit) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;
    // Document-level shortcuts (undo/redo/save) belong to the Tela canvas.
    if (ctrl && ['z', 'y', 's', 'o', 'c', 'x', 'v'].includes(k.toLowerCase())) return;
    if (ctrl && (k.toLowerCase() === 'f' || (k.toLowerCase() === 'h' && !readOnly))) { e.preventDefault(); e.stopPropagation(); setPanel(k.toLowerCase() === 'f' ? 'find' : 'replace'); return; }
    if (e.altKey && k === 'ArrowDown' && dvOptions) { e.preventDefault(); e.stopPropagation(); setDvOpen(true); return; }
    if (ctrl && e.shiftKey && k.toLowerCase() === 'l' && !readOnly) { e.preventDefault(); e.stopPropagation(); toggleFilter(); return; }
    if (ctrl && !readOnly && ['b', 'i', 'u'].includes(k.toLowerCase())) { e.preventDefault(); e.stopPropagation(); toggleFont(k.toLowerCase() === 'b' ? 'bold' : k.toLowerCase() === 'i' ? 'italic' : 'underline'); return; }
    const next = navigate(sel, { key: k, shift: e.shiftKey, ctrl, alt: e.altKey }, navCtx);
    if (next) { e.preventDefault(); e.stopPropagation(); setSelection(next); return; }
    if (readOnly) return;
    if (k === 'F2') { e.preventDefault(); e.stopPropagation(); beginEdit(); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); e.stopPropagation(); clearSel(); return; }
    if (k === 'Escape' && (menu || dvOpen || filterMenu || notice)) { e.stopPropagation(); closeMenus(); setNotice(null); return; }
    if (k === 'Escape' && copyRect) { e.stopPropagation(); setCopyRect(null); return; }
    if (!ctrl && !e.altKey && k.length === 1) { e.preventDefault(); e.stopPropagation(); beginEdit(k); }
  };

  // ── Clipboard ──────────────────────────────────────────────────────────────
  const onCopy = (e: React.ClipboardEvent, cut = false) => {
    if (edit) return;
    e.preventDefault();
    const out = copyToClipboard(engine, wb, sheet.id, rangeToA1(selRect));
    e.clipboardData.setData('text/plain', out.tsv);
    e.clipboardData.setData('text/html', out.html);
    setCopyRect({ rect: selRect, sheetId: sheet.id, cut });
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (edit || readOnly) return;
    e.preventDefault();
    if (copyRect?.cut) {
      applyOp(w => moveRange(w, copyRect.sheetId, rangeToA1(copyRect.rect), sheet.id, sel.active), 'Move', copyRect.sheetId === sheet.id ? [copyRect.rect, { r1: sel.active.row, c1: sel.active.col, r2: sel.active.row + copyRect.rect.r2 - copyRect.rect.r1, c2: sel.active.col + copyRect.rect.c2 - copyRect.rect.c1 }] : undefined);
      setCopyRect(null);
      return;
    }
    const clip = parseClipboard({ html: e.clipboardData.getData('text/html') || undefined, text: e.clipboardData.getData('text/plain') }, sel.active);
    applyOp(w => pasteClipboard(w, sheet.id, sel.active, clip, 'all'), 'Paste', [pasteRect(clip)]);
  };

  // ── Pointer ────────────────────────────────────────────────────────────────
  const colEdgeAt = (x: number): number | null => {
    for (const c of [...geo.frozenColList, ...geo.visCols]) {
      const right = geo.colX(c) + cols.sizeOf(c);
      if (Math.abs(x - right) <= 4) return c;
    }
    return null;
  };

  const rowEdgeAt = (y: number): number | null => {
    for (const r of [...geo.frozenRowList, ...geo.visRows]) {
      const bottom = geo.rowY(r) + rows.sizeOf(r);
      if (Math.abs(y - bottom) <= 3) return r;
    }
    return null;
  };
  /** Filter dropdown button of the filter header row under (x, y), if any. */
  const filterButtonAt = (h: { x: number; y: number; row: number; col: number; inColHeader: boolean; inRowHeader: boolean }): number | null => {
    if (!sheet.filter || h.inColHeader || h.inRowHeader) return null;
    const fr = parseRange(sheet.filter.range);
    if (!fr || h.row !== fr.r1 || h.col < fr.c1 || h.col > fr.c2) return null;
    const right = geo.colX(h.col) + cols.sizeOf(h.col);
    return h.x >= right - 20 && h.x <= right ? h.col : null;
  };
  const closeMenus = () => { setMenu(null); setFilterMenu(null); setDvOpen(false); };

  /** Drag tracking, re-run by the auto-scroll timer while the pointer is outside the grid. */
  const dragUpdate = (clientX: number, clientY: number) => {
    const d = dragRef.current; if (!d) return;
    const h = hit(clientX, clientY);
    if (d.kind === 'resizeCol') { const w = Math.max(12, d.startW + (clientX - d.startX) / screenScale()); d.w = w; setResizeGhost({ col: d.col, w }); return; }
    if (d.kind === 'resizeRow') { const v = Math.max(6, d.startH + (clientY - d.startY) / screenScale()); d.h = v; setRowGhost({ row: d.row, h: v }); return; }
    if (d.kind === 'select') { setSel(s => extendTo(s, h.row, h.col, navCtx)); return; }
    if (d.kind === 'rows') { setSel(selectRows(d.from, h.row, colCount - 1)); return; }
    if (d.kind === 'cols') { setSel(selectCols(d.from, h.col, rowCount - 1)); return; }
    if (d.kind === 'fill') {
      const plan = planFill(selRect, { row: h.row, col: h.col }, rowCount - 1, colCount - 1);
      d.plan = plan;
      setFillPreview(plan.kind === 'extend' ? plan.target : plan.kind === 'clear' ? plan.keep : null);
    }
  };
  const dragUpdateRef = useRef(dragUpdate);
  dragUpdateRef.current = dragUpdate;
  const stopAutoScroll = () => { const a = autoScrollRef.current; if (a) { window.clearInterval(a.timer); autoScrollRef.current = null; } };
  useEffect(() => stopAutoScroll, []);
  const autoScroll = (clientX: number, clientY: number) => {
    const d = dragRef.current; const host = hostRef.current; const sc = scrollerRef.current;
    if (!d || !host || !sc || d.kind === 'resizeCol' || d.kind === 'resizeRow') { stopAutoScroll(); return; }
    const r = host.getBoundingClientRect();
    const k = screenScale();
    const right = r.left + sc.clientWidth * k, bottom = r.top + sc.clientHeight * k;
    const left = r.left + HEADER_W * k, top = r.top + HEADER_H * k;
    const dx = clientX > right ? Math.min(60, (clientX - right) / k) : clientX < left && d.kind !== 'rows' ? -Math.min(60, (left - clientX) / k) : 0;
    const dy = clientY > bottom ? Math.min(60, (clientY - bottom) / k) : clientY < top && d.kind !== 'cols' ? -Math.min(60, (top - clientY) / k) : 0;
    if (!dx && !dy) { stopAutoScroll(); return; }
    if (autoScrollRef.current) { Object.assign(autoScrollRef.current, { dx, dy, x: clientX, y: clientY }); return; }
    const state = { timer: 0, dx, dy, x: clientX, y: clientY };
    state.timer = window.setInterval(() => {
      const s = scrollerRef.current; if (!s || !dragRef.current) { stopAutoScroll(); return; }
      s.scrollLeft += state.dx; s.scrollTop += state.dy;
      dragUpdateRef.current(state.x, state.y);
    }, 40);
    autoScrollRef.current = state;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const h = hit(e.clientX, e.clientY);
    // Click on the scrollbar area: let the scroller handle it.
    const sc = scrollerRef.current!;
    if (h.x > sc.clientWidth || h.y > sc.clientHeight) return;
    closeMenus();
    if (edit) {
      // Clicking a cell while typing a formula inserts its reference (Excel's point mode).
      if (edit.text.startsWith('=') && !h.inColHeader && !h.inRowHeader) {
        e.preventDefault();
        const caret = edit.caret ?? edit.text.length;
        const ref = toA1(h.row, h.col);
        const text = edit.text.slice(0, caret) + ref + edit.text.slice(caret);
        setEdit({ ...edit, text, caret: caret + ref.length });
        return;
      }
      finishEdit(null);
    }
    focusRef.current?.focus();
    const fcol = filterButtonAt(h);
    if (fcol !== null) {
      const x = Math.max(4, Math.min(size.w - 260, geo.colX(fcol) + cols.sizeOf(fcol) - 250));
      setFilterMenu({ col: fcol, x, y: geo.rowY(h.row) + rows.sizeOf(h.row) + 2 });
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (h.inColHeader && h.inRowHeader) { setSelection(selectAll(rowCount - 1, colCount - 1), false); return; }
    if (h.inColHeader) {
      const edge = readOnly ? null : colEdgeAt(h.x);
      if (edge !== null) { dragRef.current = { kind: 'resizeCol', col: edge, startX: e.clientX, startW: cols.sizeOf(edge), w: cols.sizeOf(edge) }; return; }
      setSelection(selectCols(e.shiftKey ? sel.anchor.col : h.col, h.col, rowCount - 1), false);
      dragRef.current = { kind: 'cols', from: e.shiftKey ? sel.anchor.col : h.col };
      return;
    }
    if (h.inRowHeader) {
      const edge = readOnly ? null : rowEdgeAt(h.y);
      if (edge !== null) { dragRef.current = { kind: 'resizeRow', row: edge, startY: e.clientY, startH: rows.sizeOf(edge), h: rows.sizeOf(edge) }; return; }
      setSelection(selectRows(e.shiftKey ? sel.anchor.row : h.row, h.row, colCount - 1), false);
      dragRef.current = { kind: 'rows', from: e.shiftKey ? sel.anchor.row : h.row };
      return;
    }
    if (!readOnly && Math.abs(h.x - fillHandleAt.x) <= 5 && Math.abs(h.y - fillHandleAt.y) <= 5) {
      dragRef.current = { kind: 'fill', plan: { kind: 'none' } };
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const next = e.shiftKey ? extendTo(sel, h.row, h.col, navCtx) : ctrl ? addRange(sel, h.row, h.col, navCtx) : selectCell(h.row, h.col, navCtx);
    setSelection(next, false);
    dragRef.current = { kind: 'select', extend: true };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) {
      // Cursor hints: resize edges, fill handle, filter buttons.
      if (!hostRef.current) return;
      const h = hit(e.clientX, e.clientY);
      const noted = !h.inColHeader && !h.inRowHeader && getCell(sheet.cells, h.row, h.col)?.note ? { row: h.row, col: h.col } : null;
      if ((noted?.row ?? -1) !== (hoverNote?.row ?? -1) || (noted?.col ?? -1) !== (hoverNote?.col ?? -1)) setHoverNote(noted);
      const cur = !readOnly && h.inColHeader && !h.inRowHeader && colEdgeAt(h.x) !== null ? 'col-resize'
        : !readOnly && h.inRowHeader && !h.inColHeader && rowEdgeAt(h.y) !== null ? 'row-resize'
        : filterButtonAt(h) !== null ? 'pointer'
        : !readOnly && Math.abs(h.x - fillHandleAt.x) <= 5 && Math.abs(h.y - fillHandleAt.y) <= 5 ? 'crosshair' : 'cell';
      (e.currentTarget as HTMLElement).style.cursor = cur;
      return;
    }
    dragUpdate(e.clientX, e.clientY);
    autoScroll(e.clientX, e.clientY);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    stopAutoScroll();
    const d = dragRef.current; dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!d) return;
    if (d.kind === 'resizeCol') {
      setResizeGhost(null);
      if (d.w !== d.startW) applyOp(w => setColWidths(w, sheet.id, sel.ranges.some(r => r.r1 === 0 && r.r2 === rowCount - 1 && d.col >= r.c1 && d.col <= r.c2) ? colsOf(selRect) : [d.col], d.w), 'Column width');
      return;
    }
    if (d.kind === 'resizeRow') {
      setRowGhost(null);
      if (d.h !== d.startH) applyOp(w => setRowHeights(w, sheet.id, sel.ranges.some(r => r.c1 === 0 && r.c2 === colCount - 1 && d.row >= r.r1 && d.row <= r.r2) ? rowsOf(selRect) : [d.row], d.h), 'Row height');
      return;
    }
    if (d.kind === 'fill') {
      setFillPreview(null);
      if (d.plan.kind === 'none') return;
      const plan = d.plan;
      applyOp(w => applyFill(w, sheet.id, plan, e.ctrlKey ? 'copy' : 'series'), 'Fill', [plan.kind === 'extend' ? plan.target : plan.source]);
      const area = plan.kind === 'extend' ? plan.target : plan.keep;
      setSel({ ranges: [area], active: sel.active, anchor: { row: area.r1, col: area.c1 } });
      void filledArea;
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const h = hit(e.clientX, e.clientY);
    if (h.inColHeader || h.inRowHeader || readOnly || filterButtonAt(h) !== null) return;
    setSel(selectCell(h.row, h.col, navCtx));
    if (!canEditRects([{ r1: h.row, c1: h.col, r2: h.row, c2: h.col }])) { tellProtected(); return; }
    setEdit({ row: h.row, col: h.col, text: cellInputText(getCell(sheet.cells, h.row, h.col)), source: 'cell' });
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (edit) finishEdit(null);
    const h = hit(e.clientX, e.clientY);
    const kind = h.inColHeader && !h.inRowHeader ? 'cols' : h.inRowHeader && !h.inColHeader ? 'rows' : 'cells';
    const inside = sel.ranges.some(r => h.row >= r.r1 && h.row <= r.r2 && h.col >= r.c1 && h.col <= r.c2);
    if (!inside) {
      if (kind === 'cols') setSel(selectCols(h.col, h.col, rowCount - 1));
      else if (kind === 'rows') setSel(selectRows(h.row, h.row, colCount - 1));
      else setSel(selectCell(h.row, h.col, navCtx));
    }
    setFilterMenu(null); setDvOpen(false);
    setMenu({ x: Math.max(4, Math.min(size.w - 220, h.x)), y: Math.max(4, Math.min(size.h - 220, h.y)), kind });
    focusRef.current?.focus();
  };

  // ── Notes + protection ─────────────────────────────────────────────────────
  const activeNote = getCell(sheet.cells, sel.active.row, sel.active.col)?.note;
  const openNote = () => { if (readOnly) return; setNoteEdit({ row: sel.active.row, col: sel.active.col, text: activeNote ?? '' }); };
  const saveNote = (row: number, col: number, text: string) => {
    const t = text.trim();
    applyOp(w => {
      const sh = w.sheets.find(x => x.id === sheet.id)!;
      const next: Cell = { ...(getCell(sh.cells, row, col) ?? {}) };
      if (t) next.note = t; else delete next.note;
      return writeCells(w, sheet.id, [[toA1(row, col), Object.keys(next).length ? next : undefined]], t ? 'Note' : 'Delete note');
    }, t ? 'Note' : 'Delete note', [{ r1: row, c1: col, r2: row, c2: col }]);
  };
  const protect = (exceptSelection: boolean) => applyOp(w => setProtection(w, sheet.id, { ...(exceptSelection ? { allow: ranges.join(' ') } : {}), at: Date.now() }), 'Protect sheet', 'any');
  const unprotect = () => (canUnprotect ? applyOp(w => setProtection(w, sheet.id, null), 'Unprotect sheet', 'any') : tellProtected());

  const menuItems = (kind: 'cells' | 'rows' | 'cols'): MenuItem[] => {
    const ro = !!readOnly;
    const items: MenuItem[] = [
      { label: 'Cut', hint: 'Ctrl+X', onSelect: () => copyViaMenu(true), disabled: ro },
      { label: 'Copy', hint: 'Ctrl+C', onSelect: () => copyViaMenu(false) },
      { label: 'Paste', hint: 'Ctrl+V', onSelect: () => void pasteFromSystem('all'), disabled: ro },
      { label: 'Paste values only', hint: 'Ctrl+Shift+V', onSelect: () => void pasteFromSystem('values'), disabled: ro },
      { label: '', separator: true },
      { label: 'Copy formatting (Format Painter)', onSelect: copyCellStyle },
      { label: 'Paste formatting', onSelect: pasteCellStyle, disabled: ro || !copiedCellStyle },
      { label: mergedHere ? 'Unmerge cells' : 'Merge cells', onSelect: toggleMerge, disabled: ro },
      { label: activeStyle.align?.wrap ? 'Disable text wrap' : 'Wrap text', onSelect: toggleWrap, disabled: ro },
      { label: '', separator: true },
    ];
    if (kind !== 'cols') items.push({ label: 'Insert row above', onSelect: () => insRows(false), disabled: ro }, { label: 'Insert row below', onSelect: () => insRows(true), disabled: ro });
    if (kind !== 'rows') items.push({ label: 'Insert column left', onSelect: () => insCols(false), disabled: ro }, { label: 'Insert column right', onSelect: () => insCols(true), disabled: ro });
    if (kind !== 'cols') items.push({ label: 'Delete rows', onSelect: delRows, disabled: ro });
    if (kind !== 'rows') items.push({ label: 'Delete columns', onSelect: delCols, disabled: ro });
    items.push({ label: '', separator: true });
    if (kind === 'rows') items.push({ label: 'Hide rows', onSelect: () => hideRows(true), disabled: ro }, { label: 'Unhide rows', onSelect: () => hideRows(false), disabled: ro });
    if (kind === 'cols') items.push({ label: 'Hide columns', onSelect: () => hideCols(true), disabled: ro }, { label: 'Unhide columns', onSelect: () => hideCols(false), disabled: ro });
    items.push(
      { label: 'Clear contents', hint: 'Del', onSelect: () => clearSel('contents'), disabled: ro },
      { label: 'Clear formats', onSelect: () => clearSel('formats'), disabled: ro },
      { label: '', separator: true },
      { label: 'Sort A → Z', onSelect: () => sortBy(false), disabled: ro },
      { label: 'Sort Z → A', onSelect: () => sortBy(true), disabled: ro },
      { label: sheet.filter ? 'Remove filter' : 'Filter', hint: 'Ctrl+Shift+L', onSelect: toggleFilter, disabled: ro },
      { label: 'Freeze up to here', onSelect: () => setFreeze('sel'), disabled: ro },
      { label: '', separator: true },
      { label: 'Conditional formatting…', onSelect: () => setPanel('cf'), disabled: ro },
      { label: 'Data validation…', onSelect: () => setPanel('dv'), disabled: ro },
      { label: 'Define name…', onSelect: () => setPanel('names'), disabled: ro },
    );
    if (kind === 'cells') {
      items.push({ label: '', separator: true }, { label: activeNote ? 'Edit note…' : 'Add note…', onSelect: openNote, disabled: ro });
      if (activeNote) items.push({ label: 'Delete note', onSelect: () => saveNote(sel.active.row, sel.active.col, ''), disabled: ro });
    }
    items.push({ label: '', separator: true });
    if (sheet.protection) items.push({ label: 'Unprotect sheet', onSelect: unprotect, disabled: ro || !canUnprotect, hint: canUnprotect ? undefined : 'Owner only' });
    else items.push({ label: 'Protect sheet', onSelect: () => protect(false), disabled: ro }, { label: 'Protect sheet except selection', onSelect: () => protect(true), disabled: ro });
    return items;
  };

  // ── Sheet tabs ─────────────────────────────────────────────────────────────
  const switchSheet = (id: string) => { if (edit) finishEdit(null); setSheetId(id); setSel(single(0, 0)); setScroll({ x: 0, y: 0 }); if (scrollerRef.current) { scrollerRef.current.scrollTop = 0; scrollerRef.current.scrollLeft = 0; } };
  const newSheet = () => {
    if (readOnly) return;
    const out = addSheet(wb);
    commit(out.workbook, 'Add sheet');
    const added = out.workbook.sheets.find(s => !wb.sheets.some(o => o.id === s.id));
    if (added) switchSheet(added.id);
  };
  const commitRename = () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    const cur = wb.sheets.find(s => s.id === renaming.id);
    if (!cur || name === cur.name || !name) { setRenaming(null); return; }
    const err = validateSheetName(wb, name, renaming.id);
    if (err) { setRenaming({ ...renaming, error: err }); return; }
    applyOp(w => renameSheet(w, renaming.id, name), 'Rename sheet', 'any');
    setRenaming(null);
  };
  const removeSheet = (id: string) => {
    if (readOnly || wb.sheets.length < 2) return;
    const name = wb.sheets.find(s => s.id === id)?.name ?? 'this sheet';
    if (!window.confirm(`Delete ${name}? Undo brings it back.`)) return;
    applyOp(w => deleteSheet(w, id), 'Delete sheet', 'any');
    if (id === sheet.id) setSheetId(wb.sheets.find(s => s.id !== id)!.id);
  };

  // ── Editor geometry ────────────────────────────────────────────────────────
  const editRect = edit && edit.source === 'cell' ? rangeRect(geo, rows, cols, mergeAtFn(edit.row, edit.col) ?? { r1: edit.row, c1: edit.col, r2: edit.row, c2: edit.col }) : null;
  const totalW = cols.total - cols.offsetOf(Math.min(frozenCols, cols.count)) + HEADER_W + cols.offsetOf(Math.min(frozenCols, cols.count));
  const totalH = rows.total - rows.offsetOf(Math.min(frozenRows, rows.count)) + HEADER_H + rows.offsetOf(Math.min(frozenRows, rows.count));
  const nameBox = sel.ranges.length === 1 && (selRect.r1 !== selRect.r2 || selRect.c1 !== selRect.c2) ? rangeToA1(selRect) : toA1(sel.active.row, sel.active.col);
  const barText = edit ? edit.text : activeInput;
  const visibleSheets = wb.sheets.filter(s => !s.hidden);
  const fmtNow = activeStyle.numFmt ?? 'General';

  const acBox = ac && edit ? (
    <div data-testid="tela-wb-autocomplete" style={{ position: 'absolute', zIndex: 30, left: edit.source === 'cell' && editRect ? editRect.x : 80, top: edit.source === 'cell' && editRect ? editRect.y + editRect.h + 2 : 2, minWidth: 240, maxWidth: 380, background: '#FFFFFF', border: '1px solid #D9D2E4', borderRadius: 8, boxShadow: '0 8px 24px rgba(40,20,60,0.16)', padding: 4, fontSize: 12, color: '#1B1523' }}>
      {ac.kind === 'list' ? ac.items.map((f, i) => (
        <div key={f.name} onPointerDown={ev => { ev.preventDefault(); acceptSuggestion(f.name); }} style={{ padding: '4px 8px', borderRadius: 5, cursor: 'pointer', background: i === acIndex ? '#F0E6F8' : 'transparent' }}>
          <div style={{ fontWeight: 700, fontFamily: 'ui-monospace, Consolas, monospace' }}>{f.name}</div>
          {i === acIndex && <div style={{ color: '#6E6480', marginTop: 2 }}>{f.desc}</div>}
        </div>
      )) : (
        <div style={{ padding: '4px 8px', fontFamily: 'ui-monospace, Consolas, monospace' }}>
          {ac.info.name}(
          {ac.args.map((a, i) => <span key={i} style={{ fontWeight: i === ac.arg ? 800 : 400, color: i === ac.arg ? '#5A007F' : '#3B3149' }}>{i ? ', ' : ''}{a}</span>)}
          )
          <div style={{ fontFamily: 'inherit', color: '#6E6480', marginTop: 3 }}>{ac.info.desc}</div>
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="tela-workbook" data-testid="tela-workbook" style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: '#FFFFFF', color: '#1B1523', fontFamily: '"Inter", "Segoe UI", Roboto, system-ui, sans-serif', fontSize: 12, userSelect: 'none', minHeight: 160 }}>
      {!readOnly && (
        <div role="toolbar" aria-label="Sheet formatting" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, padding: '4px 6px', borderBottom: '1px solid #E6E1EC', background: '#FAF8FC' }}>
          <button type="button" title="Bold (Ctrl+B)" style={activeStyle.font?.bold ? btnOn : btn} onClick={() => toggleFont('bold')}><b>B</b></button>
          <button type="button" title="Italic (Ctrl+I)" style={activeStyle.font?.italic ? btnOn : btn} onClick={() => toggleFont('italic')}><i>I</i></button>
          <button type="button" title="Underline (Ctrl+U)" style={activeStyle.font?.underline ? btnOn : btn} onClick={() => toggleFont('underline')}><u>U</u></button>
          <button type="button" title="Strikethrough" style={activeStyle.font?.strike ? btnOn : btn} onClick={() => toggleFont('strike')}><s>S</s></button>
          {sep}
          <label title="Text colour" style={{ ...btn, position: 'relative' }}>A<span style={{ position: 'absolute', left: 6, right: 6, bottom: 3, height: 3, background: activeStyle.font?.color ?? '#1B1523' }} />
            <input aria-label="Text colour" type="color" value={activeStyle.font?.color ?? '#1B1523'} onChange={e => setTextColor(e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} /></label>
          <label title="Fill colour" style={{ ...btn, position: 'relative' }}>◧<span style={{ position: 'absolute', left: 6, right: 6, bottom: 3, height: 3, background: activeStyle.fill?.color ?? '#FFFFFF', outline: '1px solid #D9D2E4' }} />
            <input aria-label="Fill colour" type="color" value={activeStyle.fill?.color ?? '#FFFFFF'} onChange={e => setFill(e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} /></label>
          <button type="button" title="No fill" style={btn} onClick={() => setFill(null)}>⌀</button>
          {sep}
          <button type="button" title="Align left" style={activeStyle.align?.h === 'left' ? btnOn : btn} onClick={() => setAlign('left')}>⟸</button>
          <button type="button" title="Align centre" style={activeStyle.align?.h === 'center' ? btnOn : btn} onClick={() => setAlign('center')}>≡</button>
          <button type="button" title="Align right" style={activeStyle.align?.h === 'right' ? btnOn : btn} onClick={() => setAlign('right')}>⟹</button>
          <button type="button" title="Wrap text" style={activeStyle.align?.wrap ? btnOn : btn} onClick={toggleWrap}>Wrap</button>
          <button type="button" title={mergedHere ? 'Unmerge cells' : 'Merge cells'} style={mergedHere ? btnOn : btn} onClick={toggleMerge}>Merge</button>
          {sep}
          <select aria-label="Number format" value={NUM_FORMATS.some(f => f.code === fmtNow) ? fmtNow : '__custom'} onChange={e => e.target.value !== '__custom' && setFmt(e.target.value)} style={{ height: 26, borderRadius: 6, border: '1px solid #DDD6E6', fontSize: 12, background: '#FFFFFF', color: '#1B1523' }}>
            {NUM_FORMATS.map(f => <option key={f.code} value={f.code}>{f.label}</option>)}
            {!NUM_FORMATS.some(f => f.code === fmtNow) && <option value="__custom">Custom: {fmtNow}</option>}
          </select>
          {sep}
          <select aria-label="Freeze" value="" onChange={e => { if (e.target.value) setFreeze(e.target.value); }} style={{ height: 26, borderRadius: 6, border: '1px solid #DDD6E6', fontSize: 12, background: '#FFFFFF', color: '#1B1523' }}>
            <option value="">Freeze…</option>
            <option value="none">No freeze</option>
            <option value="row">Top row</option>
            <option value="col">First column</option>
            <option value="both">Top row + first column</option>
            <option value="sel">Up to the selected cell</option>
          </select>
          <select aria-label="Rows and columns" value="" onChange={e => { const v = e.target.value; if (v === 'ra') insRows(false); if (v === 'rb') insRows(true); if (v === 'rd') delRows(); if (v === 'cl') insCols(false); if (v === 'cr') insCols(true); if (v === 'cd') delCols(); }} style={{ height: 26, borderRadius: 6, border: '1px solid #DDD6E6', fontSize: 12, background: '#FFFFFF', color: '#1B1523' }}>
            <option value="">Rows & columns…</option>
            <option value="ra">Insert row above</option>
            <option value="rb">Insert row below</option>
            <option value="rd">Delete rows</option>
            <option value="cl">Insert column left</option>
            <option value="cr">Insert column right</option>
            <option value="cd">Delete columns</option>
          </select>
          {sep}
          <select aria-label="Font size" value={String(activeStyle.font?.size ?? 11)} onChange={e => setFontSize(Number(e.target.value))} style={{ height: 26, width: 58, borderRadius: 6, border: '1px solid #DDD6E6', fontSize: 12, background: '#FFFFFF', color: '#1B1523' }}>
            {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].map(n => <option key={n} value={n}>{n}</option>)}
            {![8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48].includes(activeStyle.font?.size ?? 11) && <option value={activeStyle.font?.size}>{activeStyle.font?.size}</option>}
          </select>
          <select aria-label="Borders" value="" onChange={e => { if (e.target.value) setBorders(e.target.value); }} style={{ height: 26, borderRadius: 6, border: '1px solid #DDD6E6', fontSize: 12, background: '#FFFFFF', color: '#1B1523' }}>
            <option value="">Borders…</option>
            <option value="all">All borders</option>
            <option value="outside">Outside border</option>
            <option value="top">Top border</option>
            <option value="bottom">Bottom border</option>
            <option value="thickBottom">Thick bottom border</option>
            <option value="none">No border</option>
          </select>
          {sep}
          <button type="button" title="Sort A to Z" style={btn} onClick={() => sortBy(false)}>A→Z</button>
          <button type="button" title="Sort Z to A" style={btn} onClick={() => sortBy(true)}>Z→A</button>
          <button type="button" title="Filter (Ctrl+Shift+L)" data-testid="tela-wb-filter" style={sheet.filter ? btnOn : btn} onClick={toggleFilter}>Filter</button>
          {sep}
          <button type="button" title="Find and replace (Ctrl+F, Ctrl+H)" style={panel === 'find' || panel === 'replace' ? btnOn : btn} onClick={() => setPanel(p => (p === 'find' || p === 'replace' ? null : 'find'))}>Find</button>
          <button type="button" title="Named ranges" style={panel === 'names' ? btnOn : btn} onClick={() => setPanel(p => (p === 'names' ? null : 'names'))}>Names</button>
          <button type="button" title="Conditional formatting" style={panel === 'cf' ? btnOn : btn} onClick={() => setPanel(p => (p === 'cf' ? null : 'cf'))}>Rules</button>
          <button type="button" title="Data validation" style={panel === 'dv' ? btnOn : btn} onClick={() => setPanel(p => (p === 'dv' ? null : 'dv'))}>Validation</button>
          {sep}
          <button type="button" title="Books: journal, accounts, statements and audit" data-testid="tela-wb-books" style={panel === 'books' ? btnOn : btn} onClick={() => setPanel(p => (p === 'books' ? null : 'books'))}>Books</button>
          <span style={{ flex: 1 }} />
          <button type="button" title="Download as Excel (.xlsx)" style={btn} onClick={exportFile} data-testid="tela-wb-export">Export .xlsx</button>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'stretch', borderBottom: '1px solid #E6E1EC', height: 28, position: 'relative' }}>
        <div aria-label="Selected cell" data-testid="tela-wb-namebox" style={{ width: 84, display: 'flex', alignItems: 'center', padding: '0 8px', borderRight: '1px solid #E6E1EC', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, color: '#3B3149' }}>{nameBox}</div>
        <div style={{ width: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8A7F9B', fontStyle: 'italic', fontFamily: 'Georgia, serif' }}>fx</div>
        <input ref={barRef} data-testid="tela-wb-formula" data-tela-undo="native" aria-label="Formula bar" readOnly={readOnly}
          value={barText}
          onFocus={() => { if (!edit && !readOnly) beginEdit(undefined, 'bar'); }}
          onChange={e => { if (!edit) beginEdit(e.target.value, 'bar'); else onEditorChange(e); }}
          onKeyDown={onEditorKey} onSelect={onEditorSelect}
          onBlur={() => { if (edit?.source === 'bar') finishEdit(null); }}
          style={{ flex: 1, border: 'none', outline: 'none', padding: '0 8px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, color: '#1B1523', background: 'transparent', userSelect: 'text' }} />
        {edit?.source === 'bar' && acBox}
      </div>

      <div ref={hostRef} style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
        <div ref={el => { scrollerRef.current = el; focusRef.current = el; }} data-testid="tela-wb-grid"
          tabIndex={0} role="grid" aria-label={`${sheet.name}, ${toA1(sel.active.row, sel.active.col)}: ${activeInput || 'empty'}`} aria-rowcount={rowCount} aria-colcount={colCount}
          onKeyDown={onGridKey} onCopy={e => onCopy(e)} onCut={e => onCopy(e, true)} onPaste={onPaste}
          onScroll={e => { const t = e.currentTarget; setScroll({ x: t.scrollLeft, y: t.scrollTop }); }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onDoubleClick={onDoubleClick} onContextMenu={onContextMenu} onPointerLeave={() => setHoverNote(null)}
          style={{ position: 'absolute', inset: 0, overflow: 'auto', cursor: 'cell', outline: 'none' }}>
          <div style={{ width: totalW, height: totalH }} />
        </div>
        {editRect && edit && (
          <textarea ref={editorRef} data-testid="tela-wb-editor" data-tela-undo="native" aria-label={`Edit ${toA1(edit.row, edit.col)}`}
            value={edit.text} onChange={onEditorChange} onKeyDown={onEditorKey} onSelect={onEditorSelect} spellCheck={false}
            style={{
              position: 'absolute', zIndex: 20, left: editRect.x - 1, top: editRect.y - 1, minWidth: editRect.w + 2, width: Math.max(editRect.w + 2, Math.min(480, edit.text.length * 7.4 + 16)),
              height: Math.max(editRect.h + 2, (edit.text.split('\n').length) * 16 + 6), resize: 'none', border: '2px solid #7A1FB0', outline: 'none', padding: '2px 4px',
              fontFamily: 'inherit', fontSize: 12, lineHeight: '16px', color: '#1B1523', background: '#FFFFFF', boxShadow: '0 2px 10px rgba(60,20,90,0.18)', userSelect: 'text', overflow: 'hidden', whiteSpace: 'pre',
            }} />
        )}
        {edit?.source === 'cell' && acBox}
        {dvOptions && !edit && (() => {
          const r = rangeRect(geo, rows, cols, mergeAtFn(sel.active.row, sel.active.col) ?? { r1: sel.active.row, c1: sel.active.col, r2: sel.active.row, c2: sel.active.col });
          if (r.x + r.w < HEADER_W || r.y + r.h < HEADER_H || r.x > size.w || r.y > size.h) return null;
          return (
            <>
              <button type="button" aria-label="Choose from list" title="Choose from list (Alt+↓)" data-testid="tela-wb-dvbutton"
                onPointerDown={e => { e.stopPropagation(); e.preventDefault(); setDvOpen(o => !o); }}
                style={{ position: 'absolute', zIndex: 15, left: r.x + r.w + 1, top: r.y, width: 18, height: r.h, border: '1px solid #CDBFE0', borderRadius: 3, background: '#FFFFFF', color: '#5A007F', fontSize: 10, cursor: 'pointer', padding: 0 }}>▾</button>
              {dvOpen && (
                <div role="listbox" aria-label="Choices" data-testid="tela-wb-dvlist" onPointerDown={e => e.stopPropagation()}
                  style={{ position: 'absolute', zIndex: 45, left: r.x, top: r.y + r.h + 2, minWidth: Math.max(120, r.w), maxHeight: 220, overflowY: 'auto', background: '#FFFFFF', border: '1px solid #D9D2E4', borderRadius: 8, boxShadow: '0 8px 24px rgba(40,20,60,0.16)', padding: 4 }}>
                  {dvOptions.length === 0 && <div style={{ padding: '4px 8px', color: '#6E6480' }}>No choices</div>}
                  {dvOptions.map(o => (
                    <button key={o} type="button" role="option" aria-selected={activeInput === o} onClick={() => pickOption(o)}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '4px 8px', border: 'none', borderRadius: 5, background: activeInput === o ? '#F0E6F8' : 'transparent', color: '#1B1523', fontSize: 12, cursor: 'pointer' }}>{o}</button>
                  ))}
                </div>
              )}
            </>
          );
        })()}
        {peerCells.map(p => {
          const r = rangeRect(geo, rows, cols, { r1: p.row, c1: p.col, r2: p.row, c2: p.col });
          if (r.x + r.w < HEADER_W || r.y + r.h < HEADER_H || r.x > size.w || r.y > size.h) return null;
          return <div key={p.key} data-testid="tela-wb-peer" style={{ position: 'absolute', zIndex: 14, left: r.x, top: Math.max(0, r.y - 15), padding: '0 5px', height: 14, lineHeight: '14px', borderRadius: '3px 3px 3px 0', background: p.color, color: '#FFFFFF', fontSize: 10, fontWeight: 700, pointerEvents: 'none', whiteSpace: 'nowrap' }}>{p.name.split(' ')[0]}</div>;
        })}
        {hoverNote && !noteEdit && (() => {
          const note = getCell(sheet.cells, hoverNote.row, hoverNote.col)?.note; if (!note) return null;
          const r = rangeRect(geo, rows, cols, { r1: hoverNote.row, c1: hoverNote.col, r2: hoverNote.row, c2: hoverNote.col });
          return <div role="note" data-testid="tela-wb-note" style={{ position: 'absolute', zIndex: 42, left: Math.min(size.w - 230, r.x + r.w + 6), top: Math.max(4, r.y), width: 220, padding: '8px 10px', background: '#FFFBE6', border: '1px solid #E8D98A', borderRadius: 6, boxShadow: '0 6px 18px rgba(40,20,60,0.14)', fontSize: 12, color: '#1B1523', whiteSpace: 'pre-wrap', pointerEvents: 'none' }}>{note}</div>;
        })()}
        {noteEdit && (() => {
          const r = rangeRect(geo, rows, cols, { r1: noteEdit.row, c1: noteEdit.col, r2: noteEdit.row, c2: noteEdit.col });
          const close = () => { setNoteEdit(null); focusRef.current?.focus(); };
          return (
            <div role="dialog" aria-label={`Note on ${toA1(noteEdit.row, noteEdit.col)}`} data-testid="tela-wb-noteedit" onPointerDown={e => e.stopPropagation()}
              style={{ position: 'absolute', zIndex: 44, left: Math.max(4, Math.min(size.w - 250, r.x + r.w + 6)), top: Math.max(4, Math.min(size.h - 160, r.y)), width: 240, padding: 8, background: '#FFFBE6', border: '1px solid #E8D98A', borderRadius: 8, boxShadow: '0 10px 28px rgba(40,20,60,0.18)' }}>
              <textarea autoFocus data-tela-undo="native" aria-label="Note" value={noteEdit.text} onChange={e => setNoteEdit({ ...noteEdit, text: e.target.value })}
                onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') close(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { saveNote(noteEdit.row, noteEdit.col, noteEdit.text); close(); } }}
                style={{ width: '100%', boxSizing: 'border-box', height: 84, resize: 'vertical', border: '1px solid #E8D98A', borderRadius: 5, padding: 6, fontSize: 12, fontFamily: 'inherit', background: '#FFFFFF', color: '#1B1523', userSelect: 'text' }} />
              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', marginTop: 6 }}>
                <button type="button" style={btn} onClick={close}>Cancel</button>
                <button type="button" style={btnOn} onClick={() => { saveNote(noteEdit.row, noteEdit.col, noteEdit.text); close(); }}>Save note</button>
              </div>
            </div>
          );
        })()}
        {notice && (
          <div role={notice.tone === 'error' ? 'alert' : 'status'} data-testid="tela-wb-notice"
            style={{ position: 'absolute', zIndex: 46, left: 12, bottom: 12, maxWidth: 360, padding: '10px 12px', borderRadius: 8, background: notice.tone === 'error' ? '#FDECEC' : '#F1E8F8', border: `1px solid ${notice.tone === 'error' ? '#F2B8B5' : '#DCCDE9'}`, color: '#1B1523', fontSize: 12, boxShadow: '0 6px 18px rgba(40,20,60,0.12)' }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{notice.title}</div>
            <div>{notice.message}</div>
            {notice.tone === 'error' && edit && <div style={{ marginTop: 4, color: '#6E6480' }}>Change the value, or press Esc to cancel.</div>}
            <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} style={{ position: 'absolute', top: 4, right: 6, border: 'none', background: 'transparent', cursor: 'pointer', color: '#6E6480' }}>×</button>
          </div>
        )}
        {filterMenu && sheet.filter && (
          <FilterMenu key={`${sheet.id}:${filterMenu.col}`} wb={wb} engine={engine} sheet={sheet} col={filterMenu.col} x={filterMenu.x} y={filterMenu.y} commit={guardedCommit} onClose={() => { setFilterMenu(null); focusRef.current?.focus(); }} />
        )}
        {menu && <ContextMenu x={menu.x} y={menu.y} maxHeight={Math.max(160, size.h - menu.y - 8)} items={menuItems(menu.kind)} onClose={() => { setMenu(null); focusRef.current?.focus(); }} />}
        {(panel === 'find' || panel === 'replace') && (
          <FindPanel wb={wb} engine={engine} sheet={sheet} replaceMode={panel === 'replace' && !readOnly} commit={commit}
            onHits={setFindHits}
            onGo={m => { if (m.sheetId !== sheet.id) setSheetId(m.sheetId); const s = single(m.row, m.col); setSel(s); setTimeout(() => reveal(s.active)); }}
            onClose={() => { setPanel(null); setFindHits([]); focusRef.current?.focus(); }} />
        )}
        {panel === 'names' && (
          <NamesPanel wb={wb} sheet={sheet} selRect={selRect} commit={commit}
            onGo={(_s, ref) => {
              const m = ref.match(/^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/);
              const target = m ? wb.sheets.find(x => x.name.toLowerCase() === (m[1] ?? m[2]).replace(/''/g, "'").toLowerCase()) : sheet;
              const r = parseRange((m ? m[3] : ref).replace(/\$/g, ''));
              if (!target || !r) return;
              if (target.id !== sheet.id) setSheetId(target.id);
              setSel({ ranges: [r], active: { row: r.r1, col: r.c1 }, anchor: { row: r.r1, col: r.c1 } });
              setTimeout(() => reveal({ row: r.r1, col: r.c1 }));
            }}
            onClose={() => { setPanel(null); focusRef.current?.focus(); }} />
        )}
        {panel === 'cf' && !readOnly && <CfPanel wb={wb} sheet={sheet} ranges={ranges} commit={guardedCommit} onClose={() => { setPanel(null); focusRef.current?.focus(); }} />}
        {panel === 'books' && <BooksPanel wb={wb} commit={commit} readOnly={readOnly} canReopen={canUnprotect} onClose={() => { setPanel(null); focusRef.current?.focus(); }} />}
        {panel === 'dv' && !readOnly && <DvPanel wb={wb} sheet={sheet} ranges={ranges} commit={guardedCommit} onClose={() => { setPanel(null); focusRef.current?.focus(); }} />}
      </div>

      <div role="tablist" aria-label="Sheets" style={{ display: 'flex', alignItems: 'center', gap: 2, height: 30, padding: '0 6px', borderTop: '1px solid #E6E1EC', background: '#FAF8FC', overflowX: 'auto' }}>
        {!readOnly && <button type="button" title="Add sheet" data-testid="tela-wb-addsheet" style={{ ...btn, fontSize: 15 }} onClick={newSheet}>+</button>}
        {visibleSheets.map(s => {
          const on = s.id === sheet.id;
          if (renaming?.id === s.id) {
            return (
              <span key={s.id} style={{ display: 'inline-flex', flexDirection: 'column' }}>
                <input autoFocus aria-label="Sheet name" value={renaming.name} onChange={e => setRenaming({ id: s.id, name: e.target.value })}
                  onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(null); }} onBlur={commitRename}
                  style={{ height: 22, width: Math.max(70, renaming.name.length * 8), fontSize: 12, border: `1px solid ${renaming.error ? '#C81E3A' : '#7A1FB0'}`, borderRadius: 4, padding: '0 6px' }} title={renaming.error} />
              </span>
            );
          }
          return (
            <span key={s.id} role="tab" aria-selected={on} onClick={() => switchSheet(s.id)} onDoubleClick={() => !readOnly && setRenaming({ id: s.id, name: s.name })}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 24, padding: '0 10px', borderRadius: 6, cursor: 'pointer', fontWeight: on ? 700 : 500, color: on ? '#5A007F' : '#5E5470', background: on ? '#FFFFFF' : 'transparent', borderTop: `1px solid ${on ? '#DCCDE9' : 'transparent'}`, borderLeft: `1px solid ${on ? '#DCCDE9' : 'transparent'}`, borderRight: `1px solid ${on ? '#DCCDE9' : 'transparent'}`, borderBottom: s.tabColor ? `3px solid ${s.tabColor}` : `1px solid ${on ? '#DCCDE9' : 'transparent'}`, whiteSpace: 'nowrap' }}>
              {s.name}
              {s.protection && <span title="Protected sheet" aria-label="Protected" style={{ fontSize: 10 }}>🔒</span>}
              {on && !readOnly && wb.sheets.length > 1 && <button type="button" aria-label={`Delete ${s.name}`} title="Delete sheet" onClick={ev => { ev.stopPropagation(); removeSheet(s.id); }} style={{ border: 'none', background: 'transparent', color: '#9A8FAA', cursor: 'pointer', fontSize: 12, padding: 0 }}>×</button>}
            </span>
          );
        })}
        <span style={{ flex: 1 }} />
        <SelectionStats engine={engine} sheetIndex={sheetIndex} sel={sel} />
      </div>
    </div>
  );
};

/** Sum / average / count of the selection, like Excel's status bar. */
const SelectionStats: React.FC<{ engine: ReturnType<typeof engineFor>; sheetIndex: number; sel: Selection }> = ({ engine, sheetIndex, sel }) => {
  let sum = 0, count = 0, nums = 0, cells = 0;
  outer: for (const r of sel.ranges) {
    for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) {
      if (++cells > 200_000) break outer;
      const v = engine.getValue(sheetIndex, row, col);
      if (v === null || v === undefined || v === '') continue;
      count++;
      if (typeof v === 'number') { sum += v; nums++; }
    }
  }
  if (count < 2) return null;
  const f = (n: number) => numberToText(Math.round(n * 1e10) / 1e10);
  return (
    <span data-testid="tela-wb-stats" style={{ color: '#5E5470', fontSize: 11.5, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
      {nums > 0 && <>Sum {f(sum)} · Average {f(sum / nums)} · </>}Count {count}
    </span>
  );
};

export default TelaWorkbook;
