// The production's ledger (Tela Books format): every posted entry with its film tag, the seal-chain check,
// reversals (the only correction) and period close. Used by the Film workspace and the lab.
import React, { useMemo, useState } from 'react';
import { verifyChain, type Books, type JournalEntry } from '../../services/books';
import { usdCents } from '../../services/film';

export function FilmLedgerPanel({ books, canPost, onReverse, onClose }: {
  books: Books; canPost: boolean;
  onReverse?: (e: JournalEntry, date: string) => Promise<void>;
  onClose?: (through: string) => Promise<void>;
}) {
  const chain = useMemo(() => verifyChain(books), [books]);
  const closed = books.closes.reduce<string>((m, c) => (c.through > m ? c.through : m), '');
  const reversed = useMemo(() => new Set(books.entries.map(e => e.reverses).filter(Boolean) as string[]), [books.entries]);
  const name = (id: string) => { const a = books.accounts.find(x => x.id === id); return a ? `${a.number} ${a.name}` : id; };
  const [through, setThrough] = useState('');
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); setErr(''); try { await fn(); } catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setBusy(''); } };
  const todayIso = new Date().toISOString().slice(0, 10);
  const posted = [...books.entries].filter(e => e.status === 'posted').sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
  return (
    <div className="fb-grid2 fb-wide-left">
      <div className="fb-card fb-pad">
        <div className="fb-row" style={{ marginBottom: 8 }}><h3 style={{ fontSize: 15 }}>Ledger</h3><div className="fb-spacer" /><span className="dim">{posted.length} entries</span></div>
        {err && <div className="fb-warn">{err}</div>}
        {posted.length === 0 && <p className="dim">Nothing posted yet. Spend you post appears here as a sealed entry.</p>}
        <div className="fb-list">
          {posted.slice(0, 300).map(e => {
            const amt = e.lines.reduce((s, l) => s + l.debit, 0);
            const tag = e.lines.find(l => l.film)?.film;
            return (
              <div key={e.id} className="fb-li" style={{ gridTemplateColumns: '78px 1fr auto auto', alignItems: 'start' }}>
                <span className="dim">{e.date}</span>
                <span>
                  {tag && <span className={`tag ${tag.po ? 'po' : ''}`} style={{ marginRight: 6 }}>{tag.acct}{tag.po ? ` · ${tag.po}` : ''}</span>}
                  {e.memo}
                  <div className="faint" style={{ fontSize: 11, marginTop: 2 }}>{e.lines.map(l => `${l.debit ? 'Dr' : 'Cr'} ${name(l.account)}`).join(' · ')} · #{e.seq}</div>
                </span>
                <span className="num">{usdCents(amt, { cents: true })}</span>
                {canPost && onReverse && !e.reverses && !reversed.has(e.id)
                  ? <button className="fb-btn" style={{ height: 26 }} disabled={!!busy} onClick={() => { if (window.confirm(`Reverse “${e.memo}”? A reversing entry is posted today; the original stays on record.`)) void run(e.id, () => onReverse(e, todayIso > closed ? todayIso : e.date)); }}>{busy === e.id ? '…' : 'Reverse'}</button>
                  : <span className="faint" style={{ fontSize: 11 }}>{e.reverses ? 'reversal' : reversed.has(e.id) ? 'reversed' : ''}</span>}
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}>Audit seal</h3>
          <p className={chain.ok ? 'ok' : 'over'} style={{ margin: 0 }}>{chain.ok ? `All ${chain.posted} entries match their seals.` : `${chain.altered.length} altered, ${chain.broken.length} out of chain — investigate before closing.`}</p>
          {chain.head && <p className="fb-note" style={{ wordBreak: 'break-all' }}>Chain head {chain.head.slice(0, 24)}…</p>}
          <p className="fb-note">Each posted entry is sealed onto a SHA-256 chain, so later edits or deletions show up here and in the audit export.</p>
        </div>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}>Period close</h3>
          <p className="dim" style={{ marginTop: 0 }}>{closed ? `Closed through ${closed}. Nothing can post on or before that date.` : 'No period closed yet.'}</p>
          {canPost && onClose && (
            <div className="fb-row">
              <input className="fb-in" type="date" value={through} onChange={e => setThrough(e.target.value)} aria-label="Close through" style={{ width: 160 }} />
              <button className="fb-btn" disabled={!through || through <= closed || !!busy} onClick={() => void run('close', () => onClose(through))}>{busy === 'close' ? 'Closing…' : 'Close through'}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
