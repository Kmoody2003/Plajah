// Film Production Books lab: the workspace on example data, desktop and phone side by side, sharing one state.
//   npx vite --config film-books-lab.vite.config.mjs -> http://127.0.0.1:3256/film-books-lab.html
// "Ledger mode" drives the same actions the Film workspace uses, against an in-memory production ledger
// (Tela Books format): spend → filmSpendEntry → sealFilmEntry → spendFromBooks → cost report; POs as
// commitments; reversals; period close; weekly freeze.
// Example data only (a fictional feature). window.__film exposes { state, journals, reset() } for checks.
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/plajah-ds.css';
import FilmBooks, { type FilmBooksActions, type FilmBooksState } from '../../components/film/FilmBooks';
import { FilmLedgerPanel } from '../../components/film/FilmLedgerPanel';
import {
  booksOf, commitmentsToSpend, filmReversal, filmSpendEntry, newFilmLedger, payFromOptions, sampleProduction, sampleSpend, sealFilmEntry, spendFromBooks,
  type FilmCommitment, type FilmLedgerMeta,
} from '../../services/film';
import type { JournalEntry } from '../../services/books';

/** Post through the same seal as the store's transaction (in memory). */
function seal(meta: FilmLedgerMeta, entries: JournalEntry[], draft: JournalEntry): { meta: FilmLedgerMeta; entries: JournalEntry[] } {
  if (entries.some(e => e.id === draft.id)) return { meta, entries };
  const r = sealFilmEntry(meta, draft, 'lab');
  if (!r.ok) throw new Error(r.error);
  return { meta: { ...meta, head: r.value.head }, entries: [...entries, r.value.entry] };
}
const fresh = (): FilmBooksState => {
  const s = sampleSpend();
  return { production: sampleProduction(), spend: s.spend, transfers: s.transfers, etc: s.etc, period: { from: '2026-09-14', to: '2026-09-20' } };
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

function Lab() {
  const [state, setState] = useState<FilmBooksState>(fresh);
  const [phone, setPhone] = useState(true);
  const [ledger, setLedger] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [ledgerBook, setLedgerBook] = useState<{ meta: FilmLedgerMeta; entries: JournalEntry[] }>(() => ({ meta: newFilmLedger('Northbound'), entries: [] }));
  const journals = ledgerBook.entries;
  const [pos, setPos] = useState<FilmCommitment[]>([]);
  const [snaps, setSnaps] = useState<NonNullable<FilmBooksActions['snapshots']>>([]);

  // Ledger mode: the sample's actuals become journals and its POs commitments, like a real org's Books.
  useEffect(() => {
    if (!ledger) return;
    const s = fresh();
    let lb = { meta: newFilmLedger(s.production.title), entries: [] as JournalEntry[] };
    for (const e of s.spend.filter(x => x.kind === 'ACTUAL')) lb = seal(lb.meta, lb.entries, filmSpendEntry(lb.meta, { id: e.id, costing: 'CAPITALIZE', date: e.date, filmAcct: e.acct, phase: e.phase, amountCents: e.amountCents, creditAccountId: 'a1000', vendor: e.vendor, poId: e.poId }, 'lab'));
    setLedgerBook(lb);
    setPos(s.spend.filter(e => e.kind === 'PO').map(e => ({ id: `c_${e.id}`, number: e.id, acct: e.acct, phase: e.phase, vendor: e.vendor || '', amountCents: e.amountCents, date: e.date, status: 'OPEN' as const, createdBy: 'lab', createdAt: 1 })));
    setSnaps([]);
  }, [ledger]);

  const view: FilmBooksState = useMemo(() => (ledger
    ? { ...state, spend: [...spendFromBooks(journals), ...commitmentsToSpend(pos)] }
    : state), [ledger, state, journals, pos]);

  const actions: FilmBooksActions | undefined = ledger ? {
    readOnly,
    payFrom: payFromOptions(ledgerBook.meta),
    postSpend: async e => {
      await wait(250);
      setLedgerBook(seal(ledgerBook.meta, ledgerBook.entries, filmSpendEntry(ledgerBook.meta, { costing: 'CAPITALIZE', date: e.date, filmAcct: e.acct, phase: e.phase, amountCents: e.amountCents, creditAccountId: e.payFrom, vendor: e.vendor, poId: e.poId }, 'lab')));
    },
    addPO: async e => { await wait(200); setPos(p => [...p, { id: `c_${e.number}`, number: e.number, acct: e.acct, phase: e.phase, vendor: e.vendor || 'Vendor', amountCents: e.amountCents, date: e.date, status: 'OPEN', createdBy: 'lab', createdAt: Date.now() }]); },
    closePO: async n => { await wait(150); setPos(p => p.map(c => (c.number === n ? { ...c, status: 'CLOSED' } : c))); },
    freezeWeek: async (weekEnding, rep) => { await wait(200); const t = rep.negativeCost; setSnaps(s => [...s.filter(x => x.weekEnding !== weekEnding), { weekEnding, totals: { revised: t.revised, costToDate: t.costToDate, efc: t.efc, variance: t.variance } }].sort((a, b) => a.weekEnding.localeCompare(b.weekEnding))); },
    snapshots: snaps,
  } : undefined;

  const books = useMemo(() => booksOf(state.production.title, ledgerBook.meta, ledgerBook.entries), [state.production.title, ledgerBook]);
  const ledgerTab = ledger ? [{ id: 'ledger', label: 'Ledger', render: () => <FilmLedgerPanel books={books} canPost={!readOnly}
    onReverse={async (e: JournalEntry, date: string) => { await wait(150); setLedgerBook(seal(ledgerBook.meta, ledgerBook.entries, filmReversal(e, date, 'lab'))); }}
    onClose={async (through: string) => { await wait(150); setLedgerBook(lb => ({ ...lb, meta: { ...lb.meta, closes: [...lb.meta.closes, { id: `c${Date.now()}`, through, at: Date.now() }] } })); }} /> }] : [];
  useEffect(() => { (window as any).__film = { state: view, journals, books, pos, snaps, reset: () => { setState(fresh()); setLedger(false); } }; }, [view, journals, books, pos, snaps]);
  const onChange = (next: FilmBooksState) => setState(ledger ? { ...next, spend: state.spend } : next);

  const chk = (l: string, v: boolean, set: (b: boolean) => void, title?: string) => (
    <label title={title} style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.7)' }}><input type="checkbox" checked={v} onChange={e => set(e.target.checked)} /> {l}</label>
  );
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#020202', color: '#fff', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: 12, flexWrap: 'wrap' }}>
        <b style={{ fontFamily: 'Outfit, sans-serif', fontSize: 13 }}>Film Production Books · lab</b>
        <span style={{ color: 'rgba(255,255,255,0.5)' }}>Example data — a fictional feature. Nothing is saved.</span>
        <span style={{ flex: 1 }} />
        {chk('Ledger mode', ledger, setLedger, 'Spend posts sealed entries to the production’s own ledger (as in the Film workspace) and the cost report reads them back')}
        {ledger && chk('View only', readOnly, setReadOnly)}
        {chk('Phone frame', phone, setPhone)}
        {ledger && <span style={{ color: 'rgba(255,255,255,0.5)' }}>{journals.length} journals · {pos.length} POs</span>}
        <button onClick={() => { setState(fresh()); setLedger(false); }} style={{ background: 'rgba(255,255,255,0.06)', color: '#fff', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 999, padding: '4px 12px', cursor: 'pointer' }}>Reset</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 18, padding: phone ? 14 : 0 }}>
        <div data-pane="desktop" style={{ flex: 1, minWidth: 0, borderRadius: phone ? 18 : 0, overflow: 'hidden', border: phone ? '1px solid rgba(255,255,255,0.08)' : 0 }}>
          <FilmBooks state={view} onChange={onChange} actions={actions} initialTab="cost" extraTabs={ledgerTab} />
        </div>
        {phone && (
          <div data-pane="phone" style={{ width: 390, height: 'min(844px, 100%)', flex: '0 0 390px', borderRadius: 44, border: '10px solid #17171a', boxShadow: '0 30px 60px -12px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.06)', overflow: 'hidden', alignSelf: 'center', display: 'flex', flexDirection: 'column', background: '#020202' }}>
            <div style={{ height: 30, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 22px', fontSize: 12, fontWeight: 600 }}><span>9:41</span><span style={{ width: 90, height: 22, borderRadius: 999, background: '#000' }} /><span>5G</span></div>
            <div style={{ flex: 1, minHeight: 0 }}><FilmBooks state={view} onChange={onChange} actions={actions} initialTab="cost" extraTabs={ledgerTab} /></div>
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
