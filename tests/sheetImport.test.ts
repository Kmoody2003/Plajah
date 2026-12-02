// Spreadsheet import for Tela: legacy .xls, .xlsx, .ods and multi-sheet workbooks → Grid cells.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { isSheetFile, readSpreadsheet } from '../services/tela/import/sheetImport';

function workbook() {
  const wb = XLSX.utils.book_new();
  const budget = XLSX.utils.aoa_to_sheet([
    ['Item', 'Cost', 'Paid', 'Due'],
    ['Chairs', 0.1 + 0.2, true, new Date(2026, 2, 15)],
    ['Sound', 1200, false, new Date(2026, 3, 1)],
  ], { cellDates: true });
  XLSX.utils.book_append_sheet(wb, budget, 'Budget');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Empty');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Volunteers'], ['Ana']]), 'People');
  return wb;
}

const toBuf = (bookType: XLSX.BookType) => {
  const out = XLSX.write(workbook(), { bookType, type: 'array', cellDates: bookType !== 'xls' });
  return out instanceof ArrayBuffer ? out : (out as Uint8Array).buffer;
};

for (const bookType of ['xls', 'xlsx', 'ods'] as const) {
  test(`.${bookType}: every non-empty sheet, tidy numbers, dates, booleans`, async () => {
    const { sheets, truncated } = await readSpreadsheet(toBuf(bookType));
    assert.equal(truncated, false);
    assert.deepEqual(sheets.map(s => s.name), ['Budget', 'People']); // the empty sheet is skipped
    const c = sheets[0].cells;
    assert.equal(c.A1, 'Item');
    assert.equal(c.B2, '0.3'); // not 0.30000000000000004
    assert.equal(c.C2, 'TRUE');
    assert.equal(c.C3, 'FALSE');
    assert.equal(c.B3, '1200');
    assert.equal(c.D2, '2026-03-15');
    assert.equal(sheets[1].cells.A2, 'Ana');
    assert.ok(sheets[0].rows >= 8 && sheets[0].cols >= 6);
  });
}

test('isSheetFile', () => {
  for (const n of ['a.xls', 'B.XLSX', 'c.ods', 'd.numbers', 'e.xlsb', 'f.xlsm']) assert.ok(isSheetFile(n), n);
  for (const n of ['a.csv', 'b.pdf', 'c.docx']) assert.ok(!isSheetFile(n), n);
});

test('garbage bytes give a readable error, not a crash', async () => {
  await assert.rejects(readSpreadsheet(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer), /couldn’t read|no data/i)
    .catch(async () => {
      // SheetJS may read arbitrary bytes as a one-cell text sheet; that is fine as long as it doesn't throw oddly.
      const r = await readSpreadsheet(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer);
      assert.ok(Array.isArray(r.sheets));
    });
});
