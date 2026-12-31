/**
 * Spreadsheet files → Tela Grid cells, through SheetJS.
 *
 * Covers what the hand-rolled .xlsx reader in TelaView can't: legacy binary .xls (Excel 97–2003),
 * .xlsb, .xlsm, OpenDocument .ods and Apple .numbers, plus every sheet of a workbook, not just the
 * first. Cells carry values the way the Grid stores them: numbers as plain numbers (so Grid formulas
 * can use them), dates as ISO text, TRUE/FALSE, and Excel errors as shown.
 */

import { CANVAS_BRAND } from '../telaBrand';
export const SHEET_EXTENSIONS = ['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'fods', 'numbers'] as const;
export const SHEET_ACCEPT = SHEET_EXTENSIONS.map(e => `.${e}`).join(',');
export const isSheetFile = (name: string) => (SHEET_EXTENSIONS as readonly string[]).includes((name.toLowerCase().split('.').pop() || '').trim());

export interface ImportedSheet {
  name: string;
  cells: Record<string, string>;
  rows: number;
  cols: number;
}

/** Keep sheets sane on a canvas: a 1M-row export would freeze the page. */
const MAX_ROWS = 5000;
const MAX_COLS = 200;

const colLetter = (c: number): string => { let s = ''; c += 1; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
// Binary floats (0.07 → 7.000000000000001E-2): 15 significant digits is what Excel itself shows.
const tidyNumber = (n: number) => String(Number(n.toPrecision(15)));
// SheetJS 0.20 hands back spreadsheet dates as UTC wall-clock times, so read them in UTC; local
// getters would shift every date by the viewer's timezone (15 March → 14 March 20:00 in Detroit).
const isoDate = (d: Date): string => {
  const iso = d.toISOString();
  const hasTime = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds();
  return d.getUTCFullYear() <= 1900 && d.getUTCMonth() === 0 && d.getUTCDate() <= 1 && hasTime ? iso.slice(11, 16) // a time with no date
    : hasTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
};

export async function readSpreadsheet(buf: ArrayBuffer): Promise<{ sheets: ImportedSheet[]; truncated: boolean }> {
  const XLSX = await import('xlsx');
  let wb;
  try {
    wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true, cellNF: false, cellStyles: false, dense: false });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/password|encrypt/i.test(msg)) throw new Error('This spreadsheet is password-protected. Open it in Excel, remove the password, and import it again.');
    throw new Error(`${CANVAS_BRAND} couldn’t read this spreadsheet (${msg}).`);
  }
  const sheets: ImportedSheet[] = [];
  let truncated = false;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS - 1);
    const lastCol = Math.min(range.e.c, range.s.c + MAX_COLS - 1);
    if (lastRow < range.e.r || lastCol < range.e.c) truncated = true;
    const cells: Record<string, string> = {};
    let maxR = -1, maxC = -1;
    for (let r = range.s.r; r <= lastRow; r++) {
      for (let c = range.s.c; c <= lastCol; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (!cell || cell.v == null || cell.t === 'z') continue;
        let val: string;
        if (cell.t === 'n') val = tidyNumber(cell.v as number);
        else if (cell.t === 'd') val = cell.v instanceof Date ? isoDate(cell.v) : String(cell.v);
        else if (cell.t === 'b') val = cell.v ? 'TRUE' : 'FALSE';
        else if (cell.t === 'e') val = cell.w || '#ERROR';
        else val = String(cell.v);
        if (val === '') continue;
        // Same address as in Excel, so references people already know (B7, D12) still point right.
        cells[`${colLetter(c)}${r + 1}`] = val;
        maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
      }
    }
    if (maxR < 0) continue; // empty sheet
    sheets.push({ name, cells, rows: Math.max(8, maxR + 3), cols: Math.max(6, maxC + 2) });
  }
  return { sheets, truncated };
}
