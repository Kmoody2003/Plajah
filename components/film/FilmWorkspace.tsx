// Plajah Film — production books (docs/film-production-books.md). The Film workspace's money room:
// budget, cost report, spend, ledger and crew access for productions the signed-in person is on.
// A production is owned by a person or a business, not an Elevate org. The same books open from a
// Tela Grid through filmBooksSource.ts. Plajah records money; it never holds or moves it.
//
// Mount: <FilmWorkspace initialProductionId? /> (the Film workspace shell decides where; this file has no routing).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import './filmBooks.css';
import FilmBooks, { type FilmBooksActions, type FilmBooksState } from './FilmBooks';
import { FilmLedgerPanel } from './FilmLedgerPanel';
import { PLAJAH_FEATURE_CHART, SUGGESTED_FRINGES, commitmentsToSpend, filmSpendEntry, payFromOptions, sampleProduction, spendFromBooks, type BudgetVersion, type Production } from '../../services/film';
import type { FilmCommitment, FilmCosting } from '../../services/film/posting';
import {
  FILM_ROLE_LABEL, addCommitment, canEditFilm, canManageMembers, closeCommitment, closeFilmPeriod, createProduction, listCommitments, listMyProductions,
  listSnapshots, loadFilmBooks, postFilmEntry, reverseFilmEntry, roleOf, saveProduction, saveSnapshot, setMember, toProduction,
  type FilmOwner, type FilmProductionDoc, type FilmRole, type FilmSnapshot,
} from '../../services/film/store';
import type { Books } from '../../services/books';
import { auth, opsDb } from '../../services/firebase';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function thisWeek(): { from: string; to: string } {
  const d = new Date(); const day = (d.getDay() + 6) % 7;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return { from: iso(mon), to: iso(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)) };
}
export const blankBudget = (): BudgetVersion => ({
  id: 'v1', name: 'Budget v1', status: 'DRAFT', lines: [], fringeSets: SUGGESTED_FRINGES.map(s => ({ ...s, parts: s.parts.map(p => ({ ...p })) })),
  contingencyPct: 10, contingencyBase: 'BTL', bondPct: 0, globals: { shootDays: 20, prepWeeks: 6, postWeeks: 12 },
});

export default function FilmWorkspace({ initialProductionId }: { initialProductionId?: string }) {
  const uid = auth.currentUser?.uid || '';
  const [list, setList] = useState<FilmProductionDoc[] | null>(null);
  const [cur, setCur] = useState<FilmProductionDoc | null>(null);
  const [books, setBooks] = useState<Books | null>(null);
  const [pos, setPos] = useState<FilmCommitment[]>([]);
  const [snaps, setSnaps] = useState<FilmSnapshot[]>([]);
  const [period, setPeriod] = useState(thisWeek);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const say = (t: string, bad?: boolean) => { setMsg({ t, bad }); setTimeout(() => setMsg(m => (m?.t === t ? null : m)), bad ? 7000 : 3500); };

  useEffect(() => {
    if (!uid) { setList([]); return; }
    let live = true;
    listMyProductions(uid).then(r => { if (!live) return; setList(r); setCur(r.find(x => x.id === initialProductionId) || r[0] || null); setCreating(r.length === 0); })
      .catch(e => { if (live) { setList([]); say(`Could not load productions: ${e?.code || e?.message}`, true); } });
    return () => { live = false; };
  }, [uid, initialProductionId]);

  const reloadBooks = useCallback(async (id: string) => {
    const [b, c, s] = await Promise.all([loadFilmBooks(id), listCommitments(id).catch(() => []), listSnapshots(id).catch(() => [])]);
    setCur(b.doc); setBooks(b.books); setPos(c); setSnaps(s);
  }, []);
  useEffect(() => { if (cur) reloadBooks(cur.id).catch(e => say(e?.message || 'Could not load the books.', true)); }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Budget / transfers / ETC edits show at once and save after a short pause.
  const pending = useRef<{ doc: FilmProductionDoc; patch: Partial<FilmProductionDoc> } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    const p = pending.current; pending.current = null; if (!p) return;
    try { await saveProduction(p.doc, p.patch as any); } catch (e: any) { say(`Not saved: ${e?.message || 'permission denied'}`, true); }
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void flush(); }, [flush]);

  const role = cur ? roleOf(cur, uid) : '';
  const editor = canEditFilm(role);
  const state: FilmBooksState | null = useMemo(() => cur && ({
    production: toProduction(cur),
    spend: [...spendFromBooks(books?.entries || []), ...commitmentsToSpend(pos)],
    transfers: cur.transfers || [], etc: cur.etc || {}, period,
  }), [cur, books, pos, period]);

  const onChange = (next: FilmBooksState) => {
    if (!cur) return;
    if (next.period !== period) setPeriod(next.period);
    const patch: Partial<FilmProductionDoc> = {};
    if (next.production.budget !== cur.budget) patch.budget = next.production.budget;
    if (next.transfers !== cur.transfers) patch.transfers = next.transfers;
    if (next.etc !== cur.etc) patch.etc = next.etc;
    if (!Object.keys(patch).length || !editor) return;
    setCur({ ...cur, ...patch });
    pending.current = { doc: pending.current?.doc || cur, patch: { ...(pending.current?.patch || {}), ...patch } };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 800);
  };

  const actions: FilmBooksActions | undefined = cur ? {
    readOnly: !editor, payFrom: payFromOptions(cur.ledger),
    postSpend: async e => {
      const r = await postFilmEntry(cur.id, filmSpendEntry(cur.ledger, { costing: cur.costing, date: e.date, filmAcct: e.acct, phase: e.phase, amountCents: e.amountCents, creditAccountId: e.payFrom, vendor: e.vendor, poId: e.poId }, uid));
      say(r.created ? 'Posted to the production’s books.' : 'Already posted.'); await reloadBooks(cur.id);
    },
    addPO: async e => { await addCommitment(cur.id, { number: e.number, acct: e.acct, phase: e.phase, vendor: e.vendor || 'Vendor', amountCents: e.amountCents, date: e.date }); say(`${e.number} added.`); await reloadBooks(cur.id); },
    closePO: async n => { const c = pos.find(p => p.number === n); if (c) { await closeCommitment(cur.id, c); say(`${n} closed.`); await reloadBooks(cur.id); } },
    freezeWeek: async (w, rep) => { await saveSnapshot(cur.id, w, rep); say(`Week ending ${w} frozen.`); await reloadBooks(cur.id); },
    snapshots: snaps.map(s => ({ weekEnding: s.weekEnding, totals: s.totals })),
  } : undefined;

  if (!uid) return <div className="fb" style={{ padding: 24 }}><p className="dim">Sign in to see your productions.</p></div>;
  if (!list) return <div className="fb" style={{ padding: 24 }}><p className="dim">Loading productions…</p></div>;
  if (creating || !cur) return (
    <NewProduction hasAny={list.length > 0} onCancel={() => setCreating(false)} onCreate={async i => {
      const d = await createProduction(i);
      setList(l => [d, ...(l || [])]); setCur(d); setCreating(false); say(`${d.title} is ready.`);
    }} />
  );

  const picker = (
    <div className="fb-row">
      <select className="fb-in" style={{ width: 'auto', maxWidth: 200 }} value={cur.id} aria-label="Production" onChange={e => { void flush(); setBooks(null); setCur(list.find(x => x.id === e.target.value) || cur); }}>
        {list.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      {editor && cur.budget.status === 'DRAFT' && <button className="fb-btn" title="The cost report compares against the locked budget" onClick={() => onChange({ ...state!, production: { ...state!.production, budget: { ...cur.budget, status: 'LOCKED', name: cur.budget.name.replace(/^Budget/, 'Locked budget') } } })}>Lock budget</button>}
      <button className="fb-btn" onClick={() => setCreating(true)} aria-label="New production">+ New</button>
    </div>
  );
  return (
    <div style={{ height: '100%', minHeight: 560, display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <FilmBooks key={cur.id} state={state!} onChange={onChange} actions={actions} headerRight={picker} initialTab={cur.budget.lines.length ? 'cost' : 'budget'}
        extraTabs={[
          { id: 'ledger', label: 'Ledger', render: () => (books ? <FilmLedgerPanel books={books} canPost={editor}
              onReverse={async (e, date) => { await reverseFilmEntry(cur.id, e, date); say('Reversed.'); await reloadBooks(cur.id); }}
              onClose={async through => { const d = await closeFilmPeriod(cur, through); setCur(d); say(`Closed through ${through}.`); await reloadBooks(cur.id); }} /> : <p className="dim">Loading the ledger…</p>) },
          { id: 'crew', label: 'Crew access', render: () => <CrewPanel d={cur} onChange={setCur} say={say} /> },
        ]} />
      {msg && <div role="status" style={{ position: 'absolute', left: '50%', bottom: 18, transform: 'translateX(-50%)', padding: '8px 16px', borderRadius: 999, background: msg.bad ? 'rgba(127,29,29,0.95)' : 'rgba(20,20,24,0.95)', border: `1px solid ${msg.bad ? 'rgba(239,68,68,0.45)' : 'rgba(6,214,160,0.35)'}`, color: '#fff', fontSize: 12, fontWeight: 600 }}>{msg.t}</div>}
    </div>
  );
}

const ROLES: FilmRole[] = ['PRODUCER', 'LINE_PRODUCER', 'ACCOUNTANT', 'DEPT_HEAD', 'VIEWER'];
function CrewPanel({ d, onChange, say }: { d: FilmProductionDoc; onChange: (d: FilmProductionDoc) => void; say: (t: string, bad?: boolean) => void }) {
  const me = auth.currentUser?.uid || '';
  const owner = canManageMembers(roleOf(d, me));
  const [uid, setUid] = useState(''); const [name, setName] = useState(''); const [role, setRole] = useState<FilmRole>('VIEWER');
  const apply = async (u: string, r: FilmRole | null, n?: string) => { try { onChange(await setMember(d, u, r, n)); say(r ? 'Saved.' : 'Removed.'); } catch (e: any) { say(e?.message || 'Not saved.', true); } };
  return (
    <div className="fb-grid2">
      <div className="fb-card fb-pad">
        <h3 style={{ fontSize: 15, marginBottom: 4 }}>Who can see these books</h3>
        <p className="dim" style={{ marginTop: 0 }}>Owned by {d.owner.name} ({d.owner.kind === 'BUSINESS' ? 'business' : 'person'}). No seats: add the whole crew.</p>
        <div className="fb-list">
          {d.memberUids.map(u => (
            <div key={u} className="fb-li" style={{ gridTemplateColumns: '1fr auto auto' }}>
              <span>{d.memberNames?.[u] || u}{u === me ? <span className="faint"> · you</span> : null}</span>
              {owner && d.roles[u] !== 'OWNER'
                ? <select className="fb-in" style={{ width: 'auto' }} value={d.roles[u]} onChange={e => void apply(u, e.target.value as FilmRole)}>{ROLES.map(r => <option key={r} value={r}>{FILM_ROLE_LABEL[r]}</option>)}</select>
                : <span className="dim">{FILM_ROLE_LABEL[d.roles[u]]}</span>}
              {owner && d.roles[u] !== 'OWNER' ? <button className="fb-btn" style={{ height: 28 }} onClick={() => void apply(u, null)}>Remove</button> : <span />}
            </div>
          ))}
        </div>
      </div>
      <div className="fb-card fb-pad">
        <h3 style={{ fontSize: 15, marginBottom: 8 }}>Add someone</h3>
        {!owner ? <p className="dim">Only the owner adds people.</p> : (<>
          <div className="fb-form">
            <label className="full">Plajah user id<input className="fb-in" value={uid} onChange={e => setUid(e.target.value.trim())} placeholder="From their profile" /></label>
            <label>Name<input className="fb-in" value={name} onChange={e => setName(e.target.value)} /></label>
            <label>Role<select className="fb-in" value={role} onChange={e => setRole(e.target.value as FilmRole)}>{ROLES.map(r => <option key={r} value={r}>{FILM_ROLE_LABEL[r]}</option>)}</select></label>
          </div>
          <div className="fb-row" style={{ marginTop: 10 }}><div className="fb-spacer" /><button className="fb-btn cta" disabled={!uid} onClick={() => { void apply(uid, role, name.trim() || undefined); setUid(''); setName(''); }}>Add</button></div>
          <p className="fb-note">Producers, the line producer and the accountant can edit the budget and post; department heads and view-only members can read. People search and invites come with the Film workspace shell.</p>
        </>)}
      </div>
    </div>
  );
}

function NewProduction({ hasAny, onCancel, onCreate }: { hasAny: boolean; onCancel: () => void; onCreate: (i: { title: string; format: Production['format']; state?: string; costing: FilmCosting; budget: BudgetVersion; owner: FilmOwner; myName?: string }) => Promise<void> }) {
  const u = auth.currentUser;
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<Production['format']>('FEATURE');
  const [st, setSt] = useState('MI');
  const [costing, setCosting] = useState<FilmCosting>('CAPITALIZE');
  const [start, setStart] = useState<'blank' | 'example'>('blank');
  const [biz, setBiz] = useState<{ id: string; name: string } | null>(null);
  const [ownerKind, setOwnerKind] = useState<'USER' | 'BUSINESS'>('USER');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setCosting(format === 'FEATURE' || format === 'EPISODIC' ? 'CAPITALIZE' : 'EXPENSE'); }, [format]);
  useEffect(() => {
    if (!u) return;
    getDoc(doc(opsDb, 'businesses', u.uid)).then(s => { if (s.exists()) { const x = s.data() as any; setBiz({ id: u.uid, name: x.name || x.businessName || 'My business' }); } }).catch(() => {});
  }, [u]);
  const me = u?.displayName || u?.email || 'Me';
  return (
    <div className="fb" style={{ padding: 18, overflow: 'auto' }}>
      <div className="fb-card fb-pad" style={{ maxWidth: 560 }}>
        <h1 style={{ fontSize: 20, marginBottom: 4 }}>Start a production</h1>
        <p className="dim" style={{ marginTop: 0 }}>Budget, cost report, spend and a sealed ledger for one film. Plajah never holds production money; you pay vendors and crew directly.</p>
        <div className="fb-form">
          <label className="full">Title<input className="fb-in" value={title} onChange={e => setTitle(e.target.value)} placeholder="Working title" /></label>
          <label>Format
            <select className="fb-in" value={format} onChange={e => setFormat(e.target.value as Production['format'])}>
              <option value="FEATURE">Feature</option><option value="SHORT">Short / micro-budget</option><option value="DOC">Documentary</option><option value="EPISODIC">Episodic</option><option value="COMMERCIAL">Commercial / music video</option>
            </select>
          </label>
          <label>Main shooting state
            <select className="fb-in" value={st} onChange={e => setSt(e.target.value)}><option value="MI">Michigan</option><option value="GA">Georgia</option><option value="CA">California</option><option value="">Other / not sure</option></select>
          </label>
          <label className="full">Books belong to
            <select className="fb-in" value={ownerKind} onChange={e => setOwnerKind(e.target.value as 'USER' | 'BUSINESS')}>
              <option value="USER">Me ({me})</option>
              {biz && <option value="BUSINESS">{biz.name} (my business)</option>}
            </select>
          </label>
          <label className="full">Record production costs as
            <select className="fb-in" value={costing} onChange={e => setCosting(e.target.value as FilmCosting)}>
              <option value="CAPITALIZE">An asset while you make it (Film costs — in production) — usual for features</option>
              <option value="EXPENSE">Expenses as they happen — simpler for shorts</option>
            </select>
          </label>
          <label className="full">Start from
            <select className="fb-in" value={start} onChange={e => setStart(e.target.value as 'blank' | 'example')}>
              <option value="blank">Empty Plajah Feature Chart ({PLAJAH_FEATURE_CHART.length} accounts)</option>
              <option value="example">Example budget (a fictional $1.4M feature) to edit</option>
            </select>
          </label>
        </div>
        {err && <div className="fb-warn" style={{ marginTop: 10 }}>{err}</div>}
        <div className="fb-row" style={{ marginTop: 14 }}>
          <div className="fb-spacer" />
          {hasAny && <button className="fb-btn" onClick={onCancel}>Cancel</button>}
          <button className="fb-btn cta" disabled={busy || !title.trim() || !u} onClick={async () => {
            setBusy(true); setErr('');
            try {
              await onCreate({ title, format, state: st || undefined, costing, myName: me,
                owner: ownerKind === 'BUSINESS' && biz ? { kind: 'BUSINESS', id: biz.id, name: biz.name } : { kind: 'USER', id: u!.uid, name: me },
                budget: start === 'example' ? { ...sampleProduction().budget, status: 'DRAFT', name: 'Budget v1' } : blankBudget() });
            } catch (e: any) { setErr(e?.message || 'Could not create.'); } finally { setBusy(false); }
          }}>{busy ? 'Creating…' : 'Create production'}</button>
        </div>
      </div>
    </div>
  );
}
