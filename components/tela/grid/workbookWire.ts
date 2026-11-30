// workbookWire — Grid workbooks on the co-editing wire.
//
// Live co-editing and the cloud three-way merge work on a document where every Grid workbook is
// in sync form (services/tela/sheet/syncForm.ts: rows, columns and references keyed by stable ids),
// so concurrent inserts, deletes and cell edits merge by identity. The editor keeps the index form.
// docToWire / docFromWire convert at that boundary; both are cached per workbook object, so a
// one-cell edit re-encodes one row, and unchanged devices pass through untouched.

import type { TelaDoc, TelaDevice } from '../../../types';
import { fromSync, isSyncWorkbook, toSync, type SyncWorkbook } from '../../../services/tela/sheet/syncForm';
import type { Workbook } from '../../../services/tela/sheet';

const toWireCache = new WeakMap<Workbook, SyncWorkbook>();
const fromWireCache = new WeakMap<SyncWorkbook, Workbook>();

export function workbookToWire(wb: Workbook): SyncWorkbook {
  let s = toWireCache.get(wb);
  if (!s) { s = toSync(wb); toWireCache.set(wb, s); fromWireCache.set(s, wb); }
  return s;
}

export function workbookFromWire(s: SyncWorkbook): Workbook {
  let wb = fromWireCache.get(s);
  if (!wb) { wb = fromSync(s); fromWireCache.set(s, wb); toWireCache.set(wb, s); }
  return wb;
}

function mapGrids(doc: TelaDoc, fn: (d: Extract<TelaDevice, { type: 'GRID' }>) => Extract<TelaDevice, { type: 'GRID' }>): TelaDoc {
  let devices: TelaDoc['devices'] | null = null;
  for (const [id, d] of Object.entries(doc.devices ?? {})) {
    if (!d || d.type !== 'GRID' || !d.workbook) continue;
    const n = fn(d);
    if (n !== d) { devices ??= { ...doc.devices }; devices[id] = n; }
  }
  return devices ? { ...doc, devices } : doc;
}

/** The document as co-editing sees it: Grid workbooks in sync form. */
export function docToWire(doc: TelaDoc): TelaDoc {
  return mapGrids(doc, d => (isSyncWorkbook(d.workbook) ? d : { ...d, workbook: workbookToWire(d.workbook!) as unknown as Workbook }));
}

/** Back to the editor's form after a merge, restore or undo. */
export function docFromWire(doc: TelaDoc): TelaDoc {
  return mapGrids(doc, d => (isSyncWorkbook(d.workbook) ? { ...d, workbook: workbookFromWire(d.workbook as unknown as SyncWorkbook) } : d));
}
