// Tela workbook lab: the Grid device's full workbook UI on a sample workbook, no sign-in, no Firebase.
//   npx vite --config tela-grid-lab.vite.config.mjs  ->  http://127.0.0.1:3306/tela-grid-lab.html
// The lab keeps its own undo stack of workbooks, the way the Tela canvas keeps document history.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import TelaWorkbook, { type WorkbookCommit } from '../../components/tela/TelaWorkbook';
import { idAt } from '../../services/tela/sheet/identity';
import type { GridPeer } from '../../components/tela/grid/peers';
import { registerOrgBooksSource } from '../../components/tela/grid/runtime';
import { booksFromElevate, type ElevateJournal } from '../../services/books';

// A pretend organization's Elevate Books (in the app this comes from Firestore with the viewer's access).
registerOrgBooksSource({
  listOrgs: async () => [{ id: 'lab_org', name: 'Grace Fellowship (sample)' }],
  load: async () => {
    await new Promise(r => setTimeout(r, 400));
    const acct = (id: string, code: string, name: string, type: 'ASSET' | 'NET_ASSET' | 'REVENUE' | 'EXPENSE', subtype?: string) => ({ id, code, name, type, subtype, active: true });
    const J = (id: string, date: string, memo: string, lines: ElevateJournal['lines'], kind: string): ElevateJournal => ({ id, date, memo, lines, status: 'POSTED', source: { kind }, createdAt: Date.parse(date) });
    const journals: ElevateJournal[] = [J('o', '2026-01-01', 'Opening balance', [{ accountId: 'cash', debit: 18500, credit: 0 }, { accountId: 'naw', debit: 0, credit: 18500 }], 'OPENING')];
    for (let m = 1; m <= 11; m++) {
      const d = `2026-${String(m).padStart(2, '0')}`;
      journals.push(J(`g${m}`, `${d}-08`, 'Online giving', [{ accountId: 'stripe', debit: 9200, credit: 0 }, { accountId: 'contrib', debit: 0, credit: 9200, fundId: 'general' }], 'CONTRIBUTION'));
      journals.push(J(`b${m}`, `${d}-12`, 'Building fund gifts', [{ accountId: 'stripe', debit: 1500, credit: 0 }, { accountId: 'contrib', debit: 0, credit: 1500, fundId: 'building' }], 'CONTRIBUTION'));
      journals.push(J(`f${m}`, `${d}-12`, 'Stripe fees', [{ accountId: 'fees', debit: 312.4, credit: 0 }, { accountId: 'stripe', debit: 0, credit: 312.4 }], 'FEE'));
      journals.push(J(`p${m}`, `${d}-15`, 'Stripe payout', [{ accountId: 'cash', debit: 10387.6, credit: 0 }, { accountId: 'stripe', debit: 0, credit: 10387.6 }], 'PAYOUT'));
      journals.push(J(`s${m}`, `${d}-20`, 'Staff payroll', [{ accountId: 'salaries', debit: 6800, credit: 0 }, { accountId: 'cash', debit: 0, credit: 6800 }], 'EXPENSE'));
    }
    journals.push(J('roof', '2026-10-02', 'Roof repair', [{ accountId: 'repairs', debit: 9000, credit: 0, fundId: 'building' }, { accountId: 'cash', debit: 0, credit: 9000 }], 'EXPENSE'));
    return booksFromElevate({
      accounts: [acct('cash', '1000', 'Operating Checking', 'ASSET', 'cash'), acct('stripe', '1050', 'Stripe Clearing', 'ASSET', 'clearing'), acct('naw', '3000', 'Net Assets — Without Donor Restrictions', 'NET_ASSET', 'unrestricted'), acct('nar', '3100', 'Net Assets — With Donor Restrictions', 'NET_ASSET', 'restricted'), acct('contrib', '4000', 'Contributions', 'REVENUE', 'giving'), acct('salaries', '5000', 'Salaries & Wages', 'EXPENSE'), acct('repairs', '5350', 'Building Repairs', 'EXPENSE'), acct('fees', '5900', 'Online Giving Fees', 'EXPENSE')],
      journals, loadedAt: Date.now(),
    }, { id: 'lab_org', name: 'Grace Fellowship (sample)', kind: 'church', funds: [{ id: 'general', name: 'General' }, { id: 'building', name: 'Building', restricted: true }] });
  },
  openFinanceHub: () => window.alert('In the app this opens the organization in Elevate.'),
});
import type { TelaGridDevice } from '../../types';
import {
  addConditionalFormat, addSheet, createWorkbook, importXlsx, insertRows, renameSheet, setCellInputs, setNumberFormat, setStyle, freezePanes, type Workbook,
} from '../../services/tela/sheet';

function sampleWorkbook(): Workbook {
  let wb = createWorkbook();
  const s1 = wb.sheets[0].id;
  wb = renameSheet(wb, s1, 'Budget').workbook;
  wb = setCellInputs(wb, s1, [
    ['A1', 'Ministry budget 2027'],
    ['A3', 'Line'], ['B3', 'Q1'], ['C3', 'Q2'], ['D3', 'Q3'], ['E3', 'Q4'], ['F3', 'Total'], ['G3', 'Share'],
    ['A4', 'Outreach'], ['B4', '1200'], ['C4', '1350'], ['D4', '1100'], ['E4', '1800'],
    ['A5', 'Youth'], ['B5', '800'], ['C5', '950'], ['D5', '1400'], ['E5', '900'],
    ['A6', 'Music'], ['B6', '600'], ['C6', '640'], ['D6', '700'], ['E6', '1200'],
    ['A7', 'Facilities'], ['B7', '3100'], ['C7', '2900'], ['D7', '3300'], ['E7', '3500'],
    ['A8', 'Total'],
    ['F4', '=SUM(B4:E4)'], ['F5', '=SUM(B5:E5)'], ['F6', '=SUM(B6:E6)'], ['F7', '=SUM(B7:E7)'],
    ['B8', '=SUM(B4:B7)'], ['C8', '=SUM(C4:C7)'], ['D8', '=SUM(D4:D7)'], ['E8', '=SUM(E4:E7)'], ['F8', '=SUM(F4:F7)'],
    ['G4', '=F4/$F$8'], ['G5', '=F5/$F$8'], ['G6', '=F6/$F$8'], ['G7', '=F7/$F$8'],
    ['A10', 'Top lines'], ['A11', '=SORTBY(A4:A7,F4:F7,-1)'], ['B11', '=SORT(F4:F7,,-1)'],
  ]).workbook;
  wb = setStyle(wb, s1, ['A1'], { font: { bold: true, size: 14, color: '#5A007F' } }).workbook;
  wb = setStyle(wb, s1, ['A3:G3', 'A8:G8'], { font: { bold: true }, fill: { color: '#F1E8F8' } }).workbook;
  wb = setNumberFormat(wb, s1, ['B4:F8', 'B11:B14'], '$#,##0').workbook;
  wb = setNumberFormat(wb, s1, ['G4:G7'], '0.0%').workbook;
  wb = addConditionalFormat(wb, s1, { ranges: 'F4:F7', rule: { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: '#9B5DE5' } }).workbook;
  wb = addConditionalFormat(wb, s1, { ranges: 'G4:G7', rule: { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], colors: ['#FFFFFF', '#C9A3E6'] } }).workbook;
  wb = freezePanes(wb, s1, 3, 1).workbook;
  const out = addSheet(wb, 'Math');
  wb = out.workbook;
  const s2 = wb.sheets[1].id;
  wb = setCellInputs(wb, s2, [
    ['A1', 'x'], ['B1', 'sin(x)'], ['C1', 'Matrix'], ['D1', ''],
    ['A2', '=SEQUENCE(12,1,0,PI()/6)'], ['B2', '=SIN(A2#)'],
    ['C2', '2'], ['D2', '1'], ['C3', '1'], ['D3', '3'],
    ['C5', 'Inverse'], ['C6', '=MINVERSE(C2:D3)'],
    ['F1', 'LAMBDA'], ['F2', '=LET(sq,LAMBDA(n,n*n),MAP(SEQUENCE(5),sq))'],
  ]).workbook;
  return { ...wb, activeSheet: s1 };
}

const Lab: React.FC = () => {
  const [device, setDevice] = useState<TelaGridDevice>(() => ({ id: 'lab_grid', type: 'GRID', rows: 20, cols: 10, cells: {}, workbook: sampleWorkbook() }));
  const past = useRef<Workbook[]>([]); const future = useRef<Workbook[]>([]);
  const [log, setLog] = useState<string[]>([]);
  // The Tela canvas zooms frames with a CSS transform; the lab can do the same to test hit-testing.
  const [zoom, setZoom] = useState(1);
  // A pretend collaborator parked on Budget!C6 (Music, Q2), addressed by stable ids like real presence.
  const [peer] = useState<GridPeer>(() => {
    const sh = device.workbook!.sheets[0];
    return { key: 'ada', name: 'Ada Lovelace', color: '#0E9F6E', deviceId: 'lab_grid', sheetId: sh.id, rowId: idAt(sh, 'row', 5), colId: idAt(sh, 'col', 2) };
  });
  const [myCursor, setMyCursor] = useState('');

  const onWorkbook = useCallback((wb: Workbook, c: WorkbookCommit) => {
    setDevice(d => { past.current.push(d.workbook!); future.current = []; return { ...d, workbook: wb, cells: c.cells, rows: c.rows, cols: c.cols }; });
    setLog(l => [`${c.label} · legacy cells ${Object.keys(c.cells).length}`, ...l].slice(0, 8));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if ((k !== 'z' && k !== 'y') || (e.target as HTMLElement)?.closest?.('[data-tela-undo="native"]')) return;
      e.preventDefault();
      const redo = k === 'y' || e.shiftKey;
      setDevice(d => {
        const from = redo ? future.current : past.current, to = redo ? past.current : future.current;
        const wb = from.pop(); if (!wb) return d;
        to.push(d.workbook!);
        return { ...d, workbook: wb };
      });
      setLog(l => [redo ? 'Redo' : 'Undo', ...l].slice(0, 8));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onFile = async (f: File) => {
    const { workbook, warnings } = importXlsx(new Uint8Array(await f.arrayBuffer()));
    past.current.push(device.workbook!);
    setDevice(d => ({ ...d, workbook }));
    setLog(l => [`Imported ${f.name}: ${workbook.sheets.length} sheet(s), ${warnings.length} warning(s)`, ...l].slice(0, 8));
  };

  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto 1fr auto', height: '100vh', fontFamily: 'Inter, Segoe UI, system-ui, sans-serif', background: '#EFEAF4' }}>
      <header style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 14px' }}>
        <strong style={{ color: '#3B2252' }}>Tela workbook lab</strong>
        <label style={{ fontSize: 12 }}>Open .xlsx <input data-testid="lab-xlsx" type="file" accept=".xlsx,.xlsm" onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); }} /></label>
        <label style={{ fontSize: 12 }}>Canvas zoom <select data-testid="lab-zoom" value={zoom} onChange={e => setZoom(Number(e.target.value))}>{[0.6, 0.8, 1, 1.25, 1.5].map(z => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}</select></label>
        <button type="button" data-testid="lab-peer-insert" onClick={() => { const wb = device.workbook!; const out = insertRows(wb, wb.sheets[0].id, 3, 2); onWorkbook(out.workbook, { label: 'Ada inserted 2 rows', cells: device.cells, rows: device.rows, cols: device.cols }); }}>Ada inserts 2 rows above her</button>
        <span data-testid="lab-cursor" style={{ fontSize: 11, color: '#6E6480', fontFamily: 'ui-monospace, Consolas, monospace' }}>{myCursor}</span>
      </header>
      <main style={{ margin: '0 14px', border: '1px solid #D8CFE3', borderRadius: 10, overflow: 'hidden', background: '#fff', minHeight: 0 }}>
        <div style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
          <TelaWorkbook device={device} onWorkbook={onWorkbook} peers={[peer]} onCursor={c => setMyCursor(c ? `me: ${c.sheetId.slice(0, 6)} ${c.rowId}/${c.colId}` : '')} />
        </div>
      </main>
      <footer data-testid="lab-log" style={{ padding: '6px 14px', fontSize: 11.5, color: '#5E5470', fontFamily: 'ui-monospace, Consolas, monospace' }}>{log.join('  |  ') || 'No edits yet.'}</footer>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Lab />);
