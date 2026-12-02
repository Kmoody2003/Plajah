// BooksPanel — accounting inside a Grid workbook (services/books). Set up books from a template,
// write and post journal entries (debits must equal credits), manage the chart of accounts, close
// periods, check the audit seal, and add statement sheets that stay live (=BALANCE.SHEET() …).
// Every change is one workbook commit, so undo, co-editing and cloud history cover the books too.

import React, { useEffect, useMemo, useState } from 'react';
import {
  addAccount, balances, booksFromTemplate, closePeriod, closedThrough, deleteDraft, entryTotals, newBooksId, postEntry, reopenLastPeriod,
  reverseEntry, saveDraft, TEMPLATE_LABELS, validateEntry, verifyChain,
  type AccountType, type Books, type BooksKind, type JournalEntry, type JournalLine,
} from '../../../services/books';
import { addSheet, setCellInputs, minorDigits, Money, type Workbook } from '../../../services/tela/sheet';
import { getFilmBooksSource, getOrgBooksSource, linkedBooksStatus, onLinkedBooks, refreshLinkedBooks } from './runtime';
import { booksLinkKey, booksLinkName } from '../../../services/books/model';

type Commit = (next: Workbook, label: string) => void;

const C = { line: '#E3DCEB', muted: '#6E6480', fg: '#1B1523', accent: '#7A1FB0', soft: '#F1E6F8', ok: '#1E7A46', bad: '#B3261E' };
const panel: React.CSSProperties = {
  position: 'absolute', top: 8, right: 22, zIndex: 40, width: 470, maxHeight: 'calc(100% - 16px)', overflowY: 'auto', background: '#FFFFFF',
  border: `1px solid ${C.line}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(40,20,60,0.18)', padding: 12, fontSize: 12, color: C.fg, userSelect: 'text',
};
const input: React.CSSProperties = { height: 26, border: `1px solid ${C.line}`, borderRadius: 6, padding: '0 7px', fontSize: 12, color: C.fg, background: '#FFFFFF', minWidth: 0, boxSizing: 'border-box' };
const small: React.CSSProperties = { height: 26, padding: '0 10px', borderRadius: 6, border: `1px solid ${C.line}`, background: '#FFFFFF', color: C.fg, fontSize: 12, fontWeight: 600, cursor: 'pointer' };
const primary: React.CSSProperties = { ...small, background: C.accent, borderColor: C.accent, color: '#FFFFFF' };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.04em' };
const stop = (e: React.KeyboardEvent) => e.stopPropagation();
/** Today in the person's own time zone (toISOString would give tomorrow's date on a US evening). */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function fmt(minor: number, cur: string) { return new Money(minor, cur).text(); }
function toMinor(text: string, cur: string): number | null {
  const t = text.replace(/[,\s$€£¥₦]/g, '');
  if (!t) return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10 ** minorDigits(cur));
}

// ── Setup ────────────────────────────────────────────────────────────────────

/** Live statement sheets next to the ledger (or the linked org books). */
function withStatementSheets(w0: Workbook, np: boolean): Workbook {
  let w = w0;
  const sheets: [string, [string, string][]][] = [
    ['Trial Balance', [['A1', '=TRIAL.BALANCE()']]],
    [np ? 'Activities' : 'Income Statement', [['A1', np ? '=STATEMENT.ACTIVITIES()' : '=INCOME.STATEMENT()']]],
    ['Balance Sheet', [['A1', '=BALANCE.SHEET()'], ['D1', '=BOOKS.VERIFY()']]],
    ['Cash Flow', [['A1', '=CASH.FLOW()']]],
  ];
  for (const [title, cells] of sheets) {
    if (w.sheets.some(s => s.name === title)) continue;
    w = addSheet(w, title).workbook;
    const sh = w.sheets[w.sheets.length - 1];
    w = setCellInputs(w, sh.id, cells).workbook;
    w = { ...w, sheets: w.sheets.map(s => (s.id === sh.id ? { ...s, colWidths: { 0: 300, 1: 150, 2: 150, 3: 150 } } : s)) };
  }
  return w;
}

/** Link the workbook to an organization's Elevate Books (one set of books per org, read live). */
function LinkOrg({ wb, commit }: { wb: Workbook; commit: Commit }) {
  const src = getOrgBooksSource();
  const [orgs, setOrgs] = useState<{ id: string; name: string }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!src) return;
    let live = true;
    src.listOrgs().then(o => { if (live) setOrgs(o); }, e => { if (live) { setOrgs([]); setErr(e instanceof Error ? e.message : 'Couldn’t list your organizations.'); } });
    return () => { live = false; };
  }, [src]);
  if (!src) return null;
  return (
    <div style={{ display: 'grid', gap: 6, padding: 10, border: `1px solid ${C.line}`, borderRadius: 8, background: '#FCFBFE' }} data-testid="books-link">
      <span style={label}>Your organization’s books</span>
      <p style={{ margin: 0, color: C.muted }}>Churches and nonprofits keep one set of books in Elevate, where gifts, Stripe payouts, bank matching and budgets already post. Link this workbook to report from them live. Nothing is copied into the document; each viewer sees the figures only if Elevate lets them.</p>
      {orgs === null ? <span style={{ color: C.muted }}>Looking for organizations you can see the books of…</span>
        : orgs.length === 0 ? <span style={{ color: C.muted }}>{err || 'You don’t have accounting access in any organization. A finance lead can grant “View accounting” in Elevate.'}</span>
        : orgs.map(o => (
          <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{o.name}</span>
            <button type="button" style={primary} onClick={() => { void refreshLinkedBooks(o.id); commit(withStatementSheets({ ...wb, books: undefined, booksLink: { kind: 'elevate', orgId: o.id, orgName: o.name } }, true), `Link ${o.name} books`); }}>Link</button>
          </div>
        ))}
    </div>
  );
}

/** Link the workbook to a film production's books (docs/film-production-books.md): the same books the
 *  production's Film workspace keeps. Nothing is copied; each viewer sees them only as a production member. */
function LinkFilm({ wb, commit }: { wb: Workbook; commit: Commit }) {
  const src = getFilmBooksSource();
  const [list, setList] = useState<{ id: string; title: string; owner?: string }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!src) return;
    let live = true;
    src.listProductions().then(p => { if (live) setList(p); }, e => { if (live) { setList([]); setErr(e instanceof Error ? e.message : 'Couldn’t list your productions.'); } });
    return () => { live = false; };
  }, [src]);
  if (!src) return null;
  return (
    <div style={{ display: 'grid', gap: 6, padding: 10, border: `1px solid ${C.line}`, borderRadius: 8, background: '#FCFBFE' }} data-testid="books-link-film">
      <span style={label}>Film production</span>
      <p style={{ margin: 0, color: C.muted }}>A production’s budget, cost report and ledger live in its Film workspace. Link this workbook to build reports from the same books.</p>
      {list === null ? <span style={{ color: C.muted }}>Looking for your productions…</span>
        : list.length === 0 ? <span style={{ color: C.muted }}>{err || 'You aren’t on any production yet. Start one in Plajah Film, or ask its producer to add you.'}</span>
        : list.map(p => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{p.title}{p.owner ? <span style={{ color: C.muted }}> · {p.owner}</span> : null}</span>
            <button type="button" style={primary} onClick={() => { void refreshLinkedBooks(`film:${p.id}`); commit(withStatementSheets({ ...wb, books: undefined, booksLink: { kind: 'film', productionId: p.id, title: p.title } }, false), `Link ${p.title} books`); }}>Link</button>
          </div>
        ))}
    </div>
  );
}

function Setup({ wb, commit }: { wb: Workbook; commit: Commit }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BooksKind>('church');
  const [cur, setCur] = useState('USD');
  const [month, setMonth] = useState(1);
  const create = () => {
    const books = booksFromTemplate(kind, name.trim() || 'Our books', cur, month);
    commit(withStatementSheets({ ...wb, books, booksLink: undefined }, kind === 'church' || kind === 'nonprofit'), 'Set up Books');
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <LinkOrg wb={wb} commit={commit} />
      <LinkFilm wb={wb} commit={commit} />
      <span style={label}>Or keep books in this workbook</span>
      <p style={{ margin: 0, color: C.muted }}>For yourself, a creator business or a small business without Elevate. Books keep a real double-entry ledger in this workbook: entries must balance, posted entries are sealed against tampering, and statements stay live as you post.</p>
      <span style={label}>Organization</span>
      <input aria-label="Organization name" style={input} placeholder="Grace Fellowship" value={name} onChange={e => setName(e.target.value)} />
      <span style={label}>Starter chart of accounts</span>
      <select aria-label="Template" style={input} value={kind} onChange={e => setKind(e.target.value as BooksKind)}>
        {(Object.keys(TEMPLATE_LABELS) as BooksKind[]).map(k => <option key={k} value={k}>{TEMPLATE_LABELS[k]}</option>)}
      </select>
      <div style={{ display: 'flex', gap: 8 }}>
        <label style={{ flex: 1, display: 'grid', gap: 4 }}><span style={label}>Currency</span>
          <input aria-label="Currency" style={input} value={cur} maxLength={3} onChange={e => setCur(e.target.value.toUpperCase())} /></label>
        <label style={{ flex: 1, display: 'grid', gap: 4 }}><span style={label}>Fiscal year starts</span>
          <select aria-label="Fiscal year start" style={input} value={month} onChange={e => setMonth(Number(e.target.value))}>
            {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select></label>
      </div>
      <div><button type="button" style={primary} onClick={create} disabled={!/^[A-Z]{3}$/.test(cur)}>Set up Books</button></div>
      <p style={{ margin: 0, color: C.muted, fontSize: 11 }}>Preview tool: check results with a qualified professional before relying on them or filing anything.</p>
    </div>
  );
}

// ── Journal ──────────────────────────────────────────────────────────────────

interface LineDraft { id: string; account: string; debit: string; credit: string; restricted?: boolean; memo?: string }
const blankLine = (): LineDraft => ({ id: newBooksId('jl'), account: '', debit: '', credit: '' });

function EntryForm({ books, onSave, onCancel, initial }: { books: Books; onSave: (e: JournalEntry, post: boolean) => string | null; onCancel: () => void; initial?: JournalEntry }) {
  const cur = books.entity.currency;
  const d = minorDigits(cur);
  const [date, setDate] = useState(initial?.date ?? today());
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [ref, setRef] = useState(initial?.ref ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => initial
    ? initial.lines.map(l => ({ id: l.id, account: l.account, debit: l.debit ? (l.debit / 10 ** d).toFixed(d) : '', credit: l.credit ? (l.credit / 10 ** d).toFixed(d) : '', restricted: l.restricted, memo: l.memo }))
    : [blankLine(), blankLine()]);
  const [err, setErr] = useState('');
  const np = books.entity.kind === 'church' || books.entity.kind === 'nonprofit';
  const accounts = books.accounts.filter(a => !a.inactive);

  const parsed = lines.map(l => ({ ...l, dr: toMinor(l.debit, cur), cr: toMinor(l.credit, cur) }));
  const dr = parsed.reduce((s, l) => s + (l.dr ?? 0), 0), cr = parsed.reduce((s, l) => s + (l.cr ?? 0), 0);
  const diff = dr - cr;

  const build = (): JournalEntry | null => {
    if (parsed.some(l => l.dr === null || l.cr === null)) { setErr('Amounts must be positive numbers.'); return null; }
    const used = parsed.filter(l => l.account || l.dr || l.cr);
    const jl: JournalLine[] = used.map(l => ({ id: l.id, account: l.account, debit: l.dr ?? 0, credit: l.cr ?? 0, ...(l.memo ? { memo: l.memo } : {}), ...(l.restricted !== undefined ? { restricted: l.restricted } : {}) }));
    return { id: initial?.id ?? newBooksId('je'), date, memo: memo.trim() || 'Journal entry', ...(ref.trim() ? { ref: ref.trim() } : {}), lines: jl, status: 'draft' };
  };
  const submit = (post: boolean) => { const e = build(); if (!e) return; const r = onSave(e, post); setErr(r ?? ''); };
  const set = (i: number, patch: Partial<LineDraft>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  // Typing a debit clears that line's credit and vice versa; Tab on the last line adds one.
  return (
    <div style={{ display: 'grid', gap: 8, border: `1px solid ${C.line}`, borderRadius: 8, padding: 10, background: '#FCFBFE' }} data-testid="books-entry">
      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr 90px', gap: 6 }}>
        <input aria-label="Date" type="date" style={input} value={date} onChange={e => setDate(e.target.value)} />
        <input aria-label="Memo" style={input} placeholder="What happened (Sunday offering, rent…)" value={memo} onChange={e => setMemo(e.target.value)} />
        <input aria-label="Reference" style={input} placeholder="Ref / check #" value={ref} onChange={e => setRef(e.target.value)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: np ? '1fr 86px 86px 26px 20px' : '1fr 90px 90px 20px', gap: 4, alignItems: 'center' }}>
        <span style={label}>Account</span><span style={{ ...label, textAlign: 'right' }}>Debit</span><span style={{ ...label, textAlign: 'right' }}>Credit</span>
        {np && <span style={label} title="Donor-restricted">R</span>}<span />
        {lines.map((l, i) => (
          <React.Fragment key={l.id}>
            <select aria-label={`Line ${i + 1} account`} style={input} value={l.account} onChange={e => set(i, { account: e.target.value })}>
              <option value="">Choose account…</option>
              {(['asset', 'liability', 'equity', 'income', 'expense'] as AccountType[]).map(t => (
                <optgroup key={t} label={t[0].toUpperCase() + t.slice(1)}>
                  {accounts.filter(a => a.type === t).map(a => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}
                </optgroup>
              ))}
            </select>
            <input aria-label={`Line ${i + 1} debit`} inputMode="decimal" style={{ ...input, textAlign: 'right' }} value={l.debit} onChange={e => set(i, { debit: e.target.value, ...(e.target.value ? { credit: '' } : {}) })} />
            <input aria-label={`Line ${i + 1} credit`} inputMode="decimal" style={{ ...input, textAlign: 'right' }} value={l.credit} onChange={e => set(i, { credit: e.target.value, ...(e.target.value ? { debit: '' } : {}) })}
              onKeyDown={e => { if (e.key === 'Tab' && !e.shiftKey && i === lines.length - 1) setLines(ls => [...ls, blankLine()]); }} />
            {np && <input aria-label={`Line ${i + 1} donor restricted`} type="checkbox" title="Donor-restricted" checked={l.restricted ?? books.accounts.find(a => a.id === l.account)?.restricted ?? false} onChange={e => set(i, { restricted: e.target.checked })} />}
            <button type="button" aria-label={`Remove line ${i + 1}`} disabled={lines.length <= 2} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))} style={{ border: 'none', background: 'transparent', color: C.muted, cursor: 'pointer' }}>×</button>
          </React.Fragment>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" style={small} onClick={() => setLines(ls => [...ls, blankLine()])}>Add line</button>
        <span style={{ flex: 1 }} />
        <span style={{ fontVariantNumeric: 'tabular-nums', color: diff === 0 && dr > 0 ? C.ok : C.bad, fontWeight: 600 }} data-testid="books-balance">
          {diff === 0 ? (dr > 0 ? `Balanced · ${fmt(dr, cur)}` : 'Enter amounts') : `Off by ${fmt(Math.abs(diff), cur)} (${diff > 0 ? 'more debits' : 'more credits'})`}
        </span>
      </div>
      {err && <div role="alert" style={{ color: C.bad }}>{err}</div>}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button type="button" style={small} onClick={onCancel}>Cancel</button>
        <button type="button" style={small} onClick={() => submit(false)}>Save draft</button>
        <button type="button" style={primary} onClick={() => submit(true)} disabled={diff !== 0 || dr === 0}>Post</button>
      </div>
    </div>
  );
}

function Journal({ books, apply, by }: { books: Books; apply: (b: Books, label: string) => string | null; by?: string }) {
  const [editing, setEditing] = useState<JournalEntry | 'new' | null>(null);
  const [q, setQ] = useState('');
  const cur = books.entity.currency;
  const list = useMemo(() => [...books.entries].sort((a, b) => b.date.localeCompare(a.date) || (b.seq ?? 1e9) - (a.seq ?? 1e9))
    .filter(e => !q || `${e.memo} ${e.ref ?? ''} ${e.date}`.toLowerCase().includes(q.toLowerCase())).slice(0, 200), [books.entries, q]);
  const onSave = (e: JournalEntry, post: boolean): string | null => {
    const s = saveDraft(books, e); if (!s.ok) return s.error;
    if (!post) { const r = apply(s.value, 'Save draft entry'); if (!r) setEditing(null); return r; }
    const problems = validateEntry(s.value, e); if (problems.length) return problems.join(' ');
    const p = postEntry(s.value, e.id, by); if (!p.ok) return p.error;
    const r = apply(p.value, 'Post entry'); if (!r) setEditing(null); return r;
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {editing ? <EntryForm books={books} initial={editing === 'new' ? undefined : editing} onSave={onSave} onCancel={() => setEditing(null)} />
        : <div style={{ display: 'flex', gap: 6 }}><button type="button" style={primary} onClick={() => setEditing('new')} data-testid="books-new">New entry</button><input aria-label="Search entries" style={{ ...input, flex: 1 }} placeholder="Search memo, ref or date" value={q} onChange={e => setQ(e.target.value)} /></div>}
      <div style={{ display: 'grid', gap: 4 }}>
        {list.length === 0 && <div style={{ color: C.muted }}>No entries yet. Record the opening balance first: debit each bank account, credit net assets or owner’s equity.</div>}
        {list.map(e => {
          const t = entryTotals(e);
          const reversed = books.entries.some(x => x.reverses === e.id);
          return (
            <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '78px 1fr auto auto', gap: 8, alignItems: 'center', padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 6, opacity: reversed ? 0.6 : 1 }}>
              <span style={{ fontVariantNumeric: 'tabular-nums', color: C.muted }}>{e.date}</span>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={e.lines.map(l => `${books.accounts.find(a => a.id === l.account)?.name ?? '?'} ${l.debit ? 'Dr ' + fmt(l.debit, cur) : 'Cr ' + fmt(l.credit, cur)}`).join('\n')}>
                {e.memo}{e.ref ? <span style={{ color: C.muted }}> · {e.ref}</span> : null}{reversed ? <span style={{ color: C.muted }}> · reversed</span> : null}
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t.debit, cur)}</span>
              <span style={{ display: 'flex', gap: 4 }}>
                {e.status === 'draft' ? (<>
                  <span style={{ fontSize: 10, fontWeight: 700, color: '#8A5A00', background: '#FBF0D9', borderRadius: 999, padding: '1px 7px' }}>Draft</span>
                  <button type="button" style={small} onClick={() => setEditing(e)}>Edit</button>
                  <button type="button" style={small} onClick={() => { const r = deleteDraft(books, e.id); if (r.ok) apply(r.value, 'Delete draft'); }}>Delete</button>
                </>) : (<>
                  <span title={`Sealed #${e.seq} · ${e.hash?.slice(0, 12)}…`} style={{ fontSize: 10, fontWeight: 700, color: C.ok, background: '#E3F4EA', borderRadius: 999, padding: '1px 7px' }}>Posted</span>
                  {!e.reverses && !reversed && <button type="button" style={small} onClick={() => { const r = reverseEntry(books, e.id, today(), by); const msg = r.ok ? apply(r.value, 'Reverse entry') : r.error; if (msg) window.alert(msg); }}>Reverse</button>}
                </>)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Accounts ─────────────────────────────────────────────────────────────────

function Accounts({ books, apply, readOnly }: { books: Books; apply: (b: Books, label: string) => string | null; readOnly?: boolean }) {
  const bal = useMemo(() => balances(books), [books]);
  const [num, setNum] = useState(''); const [name, setName] = useState(''); const [type, setType] = useState<AccountType>('expense');
  const [err, setErr] = useState('');
  const add = () => {
    const r = addAccount(books, { number: num, name, type, subtype: type === 'asset' ? 'current_asset' : type === 'liability' ? 'current_liability' : type === 'equity' ? 'equity' : type === 'income' ? 'revenue' : 'expense' });
    if (!r.ok) { setErr(r.error); return; }
    const m = apply(r.value, `Add account ${num}`); setErr(m ?? ''); if (!m) { setNum(''); setName(''); }
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {!readOnly && <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr 100px auto', gap: 6 }}>
        <input aria-label="Account number" style={input} placeholder="5650" value={num} onChange={e => setNum(e.target.value)} />
        <input aria-label="Account name" style={input} placeholder="Name" value={name} onChange={e => setName(e.target.value)} />
        <select aria-label="Account type" style={input} value={type} onChange={e => setType(e.target.value as AccountType)}>
          {(['asset', 'liability', 'equity', 'income', 'expense'] as AccountType[]).map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <button type="button" style={primary} onClick={add}>Add</button>
      </div>}
      {err && <div role="alert" style={{ color: C.bad }}>{err}</div>}
      <div style={{ display: 'grid', gap: 2 }}>
        {books.accounts.map(a => (
          <div key={a.id} style={{ display: 'grid', gridTemplateColumns: '52px 1fr auto', gap: 8, padding: '3px 6px', borderBottom: `1px solid ${C.line}`, color: a.inactive ? C.muted : C.fg }}>
            <span style={{ fontVariantNumeric: 'tabular-nums', color: C.muted }}>{a.number}</span>
            <span>{a.name}{a.restricted ? <span style={{ color: C.muted }}> · restricted</span> : null}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{bal.get(a.id) ? fmt(bal.get(a.id)!, books.entity.currency) : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Close + audit ────────────────────────────────────────────────────────────

function CloseAudit({ books, apply, canReopen, by }: { books: Books; apply: (b: Books, label: string) => string | null; canReopen: boolean; by?: string }) {
  const [through, setThrough] = useState('');
  const [err, setErr] = useState('');
  const closed = closedThrough(books);
  const report = useMemo(() => verifyChain(books), [books]);
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={label}>Period close</span>
        <div>{closed ? <>Closed through <b>{closed}</b>. Entries can’t be dated on or before it.</> : 'No periods closed yet.'}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input aria-label="Close through" type="date" style={input} value={through} onChange={e => setThrough(e.target.value)} />
          <button type="button" style={primary} onClick={() => { const r = closePeriod(books, through, by); const m = r.ok ? apply(r.value, `Close through ${through}`) : r.error; setErr(m ?? ''); }}>Close period</button>
          {closed && <button type="button" style={small} disabled={!canReopen} title={canReopen ? undefined : 'Only the document owner can reopen'} onClick={() => { const r = reopenLastPeriod(books); if (r.ok) apply(r.value, 'Reopen period'); }}>Reopen last</button>}
        </div>
        {err && <div role="alert" style={{ color: C.bad }}>{err}</div>}
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={label}>Audit seal</span>
        <div data-testid="books-audit" style={{ padding: '8px 10px', borderRadius: 8, background: report.ok ? '#E3F4EA' : '#FBE4E2', color: report.ok ? C.ok : C.bad, fontWeight: 600 }}>
          {report.ok ? `Verified: ${report.posted} posted entries, every seal and chain link intact.` : `Not verified: ${report.altered.length} altered entr${report.altered.length === 1 ? 'y' : 'ies'}, ${report.broken.length} broken link${report.broken.length === 1 ? '' : 's'}.`}
        </div>
        <div style={{ color: C.muted }}>Each posted entry is sealed with a SHA-256 hash that also covers the previous seal, so changing or deleting a posted entry later shows here. Chain head {report.head ? report.head.slice(0, 16) + '…' : '—'}.</div>
      </div>
    </div>
  );
}

// ── Linked organization books (read-only) ──

function Linked({ wb, commit, readOnly }: { wb: Workbook; commit: Commit; readOnly?: boolean }) {
  const link = wb.booksLink!;
  const key = booksLinkKey(link);
  const film = link.kind === 'film' ? link : null;
  const [, tick] = useState(0);
  useEffect(() => onLinkedBooks(() => tick(n => n + 1)), []);
  const st = linkedBooksStatus(key);
  const books = st.books;
  const [tab, setTab] = useState<'journal' | 'accounts' | 'about'>('journal');
  const src = getOrgBooksSource();
  const fsrc = getFilmBooksSource();
  const orgName = booksLinkName(link) ?? (film ? 'the production' : 'the organization');
  return (
    <div style={{ display: 'grid', gap: 8 }} data-testid="books-linked">
      <div style={{ padding: '8px 10px', borderRadius: 8, background: st.error ? '#FBE4E2' : C.soft, color: st.error ? C.bad : '#3B2252' }}>
        {st.error ? st.error
          : st.loading && !books ? `Loading ${orgName}’s books…`
          : books ? <>Live from {film ? 'the production’s books' : 'Elevate Books'} · {books.source?.journals ?? books.entries.length} journals · loaded {new Date(st.at).toLocaleTimeString()}{st.loading ? ' · refreshing…' : ''}</> : 'Not loaded yet.'}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={small} onClick={() => void refreshLinkedBooks(key)} data-testid="books-refresh">Refresh</button>
        {!film && src?.openFinanceHub && <button type="button" style={small} onClick={() => src.openFinanceHub!(key)}>Open in Elevate</button>}
        {film && fsrc?.openProduction && <button type="button" style={small} onClick={() => fsrc.openProduction!(film.productionId)}>Open production</button>}
        <span style={{ flex: 1 }} />
        {!readOnly && <button type="button" style={small} onClick={() => { if (window.confirm(`Unlink ${orgName}’s books? The statement sheets will show #N/A until you link again.`)) commit({ ...wb, booksLink: undefined }, 'Unlink books'); }}>Unlink</button>}
      </div>
      <p style={{ margin: 0, color: C.muted }}>{film
        ? 'Budget, spend, purchase orders and period close are managed in the production’s Film workspace. Here the statements read its ledger live; nothing is stored in this document.'
        : 'Entries, Stripe and bank feeds, period close and budgets are managed in Elevate’s Finance Hub. Here the statements read them live; nothing is stored in this document.'}</p>
      {books && (<>
        <div role="tablist" style={{ display: 'flex', gap: 4 }}>
          {([['journal', 'Journal'], ['accounts', 'Accounts'], ['about', 'Audit']] as const).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={tab === k ? { ...small, background: C.soft, borderColor: '#D3BCE6', color: '#5A007F' } : small}>{t}</button>
          ))}
        </div>
        {tab === 'journal' && (
          <div style={{ display: 'grid', gap: 3 }}>
            {[...books.entries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 150).map(e => (
              <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '78px 1fr auto', gap: 8, padding: '4px 6px', borderBottom: `1px solid ${C.line}` }}>
                <span style={{ color: C.muted, fontVariantNumeric: 'tabular-nums' }}>{e.date}</span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.memo}{e.source ? <span style={{ color: C.muted }}> · {e.source.kind.toLowerCase().replace(/_/g, ' ')}</span> : null}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(entryTotals(e).debit, books.entity.currency)}</span>
              </div>
            ))}
          </div>
        )}
        {tab === 'accounts' && <Accounts books={books} apply={() => 'Accounts are managed in Elevate.'} readOnly />}
        {tab === 'about' && (
          <div style={{ display: 'grid', gap: 6 }}>
            <div>Elevate keeps journals append-only: corrections are reversals and every change is in the organization’s audit log.</div>
            <div>These statements were computed from snapshot <code style={{ fontSize: 11 }}>{books.source?.fingerprint.slice(0, 32)}…</code>. Quote it with a report so anyone with access can confirm the books said the same thing.</div>
          </div>
        )}
      </>)}
    </div>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function BooksPanel({ wb, commit, onClose, readOnly, canReopen, by }: { wb: Workbook; commit: Commit; onClose: () => void; readOnly?: boolean; canReopen: boolean; by?: string }) {
  const [tab, setTab] = useState<'journal' | 'accounts' | 'close'>('journal');
  const books = wb.books;
  const apply = (b: Books, labelText: string): string | null => { if (readOnly) return 'This document is read-only.'; commit({ ...wb, books: b }, labelText); return null; };
  return (
    <div style={panel} onKeyDown={stop} onPointerDown={e => e.stopPropagation()} data-testid="books-panel">
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10, gap: 8 }}>
        <strong style={{ fontSize: 13.5 }}>{wb.booksLink ? `${booksLinkName(wb.booksLink) ?? (wb.booksLink.kind === 'film' ? 'Production' : 'Organization')} books` : books ? books.entity.name : 'Books'}</strong>
        {books && !wb.booksLink && <span style={{ color: C.muted }}>{TEMPLATE_LABELS[books.entity.kind]} · {books.entity.currency}</span>}
        <span style={{ flex: 1 }} />
        <button type="button" aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'transparent', fontSize: 16, color: C.muted, cursor: 'pointer' }}>×</button>
      </div>
      {wb.booksLink ? <Linked wb={wb} commit={commit} readOnly={readOnly} /> : !books ? <Setup wb={wb} commit={commit} /> : (
        <>
          <div role="tablist" style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
            {([['journal', 'Journal'], ['accounts', 'Accounts'], ['close', 'Close & audit']] as const).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={tab === k ? { ...small, background: C.soft, borderColor: '#D3BCE6', color: '#5A007F' } : small}>{t}</button>
            ))}
          </div>
          {tab === 'journal' && <Journal books={books} apply={apply} by={by} />}
          {tab === 'accounts' && <Accounts books={books} apply={apply} />}
          {tab === 'close' && <CloseAudit books={books} apply={apply} canReopen={canReopen} by={by} />}
          <p style={{ margin: '10px 0 0', color: C.muted, fontSize: 11 }}>Preview tool. Not tax, legal or accounting advice. Have a qualified professional check your work before you rely on it or file anything.</p>
        </>
      )}
    </div>
  );
}
