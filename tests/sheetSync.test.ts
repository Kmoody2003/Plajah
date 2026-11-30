import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addSheet, createWorkbook, deleteCols, deleteRows, getCellA1, insertCols, insertRows, renameSheet, setCellInput, setCellInputs, setColWidths, type Workbook,
} from '../services/tela/sheet';
import { fromSync, isSyncWorkbook, toSync, type SyncWorkbook } from '../services/tela/sheet/syncForm';
import { merge3Json } from '../services/coedit/crdt';

const S = (wb: Workbook, i = 0) => wb.sheets[i].id;
const cell = (wb: Workbook, a1: string, i = 0) => getCellA1(wb.sheets[i].cells, a1);
const f = (wb: Workbook, a1: string, i = 0) => cell(wb, a1, i)?.f;
const v = (wb: Workbook, a1: string, i = 0) => cell(wb, a1, i)?.v;

function base(): Workbook {
  const wb = createWorkbook();
  return setCellInputs(wb, S(wb), [
    ['A1', 'Name'], ['B1', 'Amount'],
    ['A2', 'Rent'], ['B2', '1200'],
    ['A3', 'Food'], ['B3', '400'],
    ['A4', 'Fuel'], ['B4', '150'],
    ['A5', 'Total'], ['B5', '=SUM(B2:B4)'],
  ]).workbook;
}

/** Two people edit the same base; the co-editing merge runs on the sync form. */
function merge(b: Workbook, mine: Workbook, theirs: Workbook): Workbook {
  const m = merge3Json<SyncWorkbook>(toSync(b), toSync(mine), toSync(theirs)).merged;
  assert.ok(isSyncWorkbook(m));
  return fromSync(m);
}

describe('sheet sync form', () => {
  it('round-trips a workbook unchanged (values, formulas, sizes)', () => {
    let wb = base();
    wb = setColWidths(wb, S(wb), [1], 140).workbook;
    wb = addSheet(wb, 'Notes').workbook;
    wb = setCellInput(wb, S(wb, 1), 'A1', '=Sheet1!B5*2').workbook;
    const back = fromSync(toSync(wb));
    for (const a1 of ['A1', 'B2', 'B5', 'A5']) assert.deepEqual(cell(back, a1), cell(wb, a1), a1);
    assert.equal(f(back, 'A1', 1), 'Sheet1!B5*2');
    assert.equal(back.sheets[0].colWidths?.[1], 140);
  });

  it('a cell typed while someone inserts rows above lands on the same row', () => {
    const b = base();
    const ins = insertRows(b, S(b), 1, 2).workbook;            // two rows above "Rent"
    const edit = setCellInput(b, S(b), 'B3', '450').workbook;    // Food: 400 → 450
    const m = merge(b, ins, edit);
    assert.equal(v(m, 'A5'), 'Food');
    assert.equal(v(m, 'B5'), 450);
    assert.equal(cell(m, 'B3'), undefined, 'the inserted rows stay empty');
    assert.equal(f(m, 'B7'), 'SUM(B4:B6)');
  });

  it('a formula typed during an insert keeps pointing at the cells its author meant', () => {
    const b = base();
    const ins = insertRows(b, S(b), 0, 1).workbook;            // header moves to row 2
    const edit = setCellInput(b, S(b), 'C3', '=B3/B5').workbook; // Food share of total
    const m = merge(b, edit, ins);
    assert.equal(v(m, 'A4'), 'Food');
    assert.equal(f(m, 'C4'), 'B4/B6');
  });

  it('two people inserting at the same place both keep their rows', () => {
    const b = base();
    let a = insertRows(b, S(b), 2, 1).workbook; a = setCellInput(a, S(a), 'A3', 'Water').workbook;
    let c = insertRows(b, S(b), 2, 1).workbook; c = setCellInput(c, S(c), 'A3', 'Phone').workbook;
    const m = merge(b, a, c);
    const names = [2, 3, 4, 5].map(r => v(m, `A${r}`));
    assert.equal(names[0], 'Rent');
    assert.deepEqual([...names.slice(1, 3)].sort(), ['Phone', 'Water']);
    assert.equal(names[3], 'Food');
    assert.equal(f(m, 'B7'), 'SUM(B2:B6)');
  });

  it('a reference to a row someone deleted becomes #REF!', () => {
    const b = base();
    const del = deleteRows(b, S(b), 3, 1).workbook;            // delete "Fuel" (row 4)
    const edit = setCellInput(b, S(b), 'D1', '=B4').workbook;    // meanwhile someone points at Fuel
    const m = merge(b, del, edit);
    assert.equal(v(m, 'A4'), 'Total');
    assert.match(f(m, 'D1') ?? '', /#REF!/);
  });

  it('columns follow the same rules', () => {
    const b = base();
    const ins = insertCols(b, S(b), 1, 1).workbook;            // new column B
    const edit = setCellInput(b, S(b), 'B2', '1250').workbook;
    const m = merge(b, ins, edit);
    assert.equal(v(m, 'C2'), 1250);
    assert.equal(cell(m, 'B2'), undefined);
    const del = deleteCols(b, S(b), 0, 1).workbook;
    const m2 = merge(b, del, setCellInput(b, S(b), 'B4', '175').workbook);
    assert.equal(v(m2, 'A4'), 175);
  });

  it('cross-sheet references survive a concurrent sheet rename', () => {
    let b = base();
    b = addSheet(b, 'Report').workbook;
    const edit = setCellInput(b, S(b, 1), 'A1', '=Sheet1!B5').workbook;
    const ren = renameSheet(b, S(b), 'Budget').workbook;
    const m = merge(b, ren, edit);
    assert.equal(m.sheets[0].name, 'Budget');
    assert.equal(f(m, 'A1', 1), 'Budget!B5');
  });

  it('the same cell edited by two people keeps one whole formula, never a splice', () => {
    const b = base();
    const a = setCellInput(b, S(b), 'B5', '=SUM(B2:B3) + 1').workbook;
    const c = setCellInput(b, S(b), 'B5', '=SUM(B2:B4) * 2').workbook;
    const m = merge(b, a, c);
    assert.ok(['SUM(B2:B3)+1', 'SUM(B2:B4)*2'].includes(f(m, 'B5') ?? ''), f(m, 'B5'));
  });

  it('long text cells are whole values too', () => {
    const b0 = base();
    const b = setCellInput(b0, S(b0), 'A7', 'monthly household budget').workbook;
    const a = setCellInput(b, S(b), 'A7', 'monthly household budget draft').workbook;
    const c = setCellInput(b, S(b), 'A7', 'yearly household budget').workbook;
    const m = merge(b, a, c);
    assert.ok(['monthly household budget draft', 'yearly household budget'].includes(String(v(m, 'A7'))));
  });

  it('row ids stay unique after deletes and later growth', () => {
    let wb = base();
    wb = deleteRows(wb, S(wb), 0, 2).workbook;
    wb = setCellInput(wb, S(wb), 'A200', 'far away').workbook;
    const sync = toSync(wb);
    const ids = sync.sheets[0].rows.map(r => r.id);
    assert.equal(new Set(ids).size, ids.length);
    const back = fromSync(sync);
    assert.equal(v(back, 'A200'), 'far away');
    assert.equal(v(back, 'A1'), 'Food');
  });
});
