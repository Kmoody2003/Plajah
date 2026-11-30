// Production — Film Production Books inside the Elevate Books (spec docs/film-production-books.md, slice F2).
// A production's budget lives in filmProductions; spend posts to this org's ledger tagged with the production
// and film account, so the cost report reads straight from the journals (reversals net out). POs are commitments.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Plus } from 'lucide-react';
import FilmBooks, { type FilmBooksActions, type FilmBooksState } from '../../../film/FilmBooks';
import {
  PLAJAH_FEATURE_CHART, SUGGESTED_FRINGES, commitmentsToSpend, sampleProduction, spendFromJournals, FILM_GL,
  type BudgetVersion, type Production,
} from '../../../../services/film';
import {
  addCommitment, closeCommitment, createProduction, listCommitments, listProductions, listSnapshots, postFilmSpend, saveProduction, saveSnapshot, toProduction,
  type FilmProductionDoc, type FilmSnapshot,
} from '../../../../services/film/store';
import type { FilmCommitment, FilmCosting } from '../../../../services/film/posting';
import { accountDocId } from '../../../../services/acctPosting';
import { Loading, btnPrimary, card, field, label as labelCls, useBooks } from './shared';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function thisWeek(): { from: string; to: string } {
  const d = new Date(); const day = (d.getDay() + 6) % 7;   // Monday = 0
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return { from: iso(mon), to: iso(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)) };
}
const blankBudget = (): BudgetVersion => ({
  id: 'v1', name: 'Budget v1', status: 'DRAFT', lines: [], fringeSets: SUGGESTED_FRINGES.map(s => ({ ...s, parts: s.parts.map(p => ({ ...p })) })),
  contingencyPct: 10, contingencyBase: 'BTL', bondPct: 0, globals: { shootDays: 20, prepWeeks: 6, postWeeks: 12 },
});

const ProductionTab: React.FC = () => {
  const { org, books, canManage, reload, toast } = useBooks();
  const [list, setList] = useState<FilmProductionDoc[] | null>(null);
  const [cur, setCur] = useState<FilmProductionDoc | null>(null);
  const [pos, setPos] = useState<FilmCommitment[]>([]);
  const [snaps, setSnaps] = useState<FilmSnapshot[]>([]);
  const [period, setPeriod] = useState(thisWeek);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    listProductions(org.id).then(r => { if (!live) return; setList(r); setCur(c => c || r[0] || null); setCreating(r.length === 0); })
      .catch(e => { if (live) { setList([]); toast(`Could not load productions: ${e?.code || e?.message || 'permission denied'}`, 'bad'); } });
    return () => { live = false; };
  }, [org.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSide = useCallback(async (d: FilmProductionDoc) => {
    const [c, s] = await Promise.all([listCommitments(org.id, d.id).catch(() => []), listSnapshots(org.id, d.id).catch(() => [])]);
    setPos(c); setSnaps(s);
  }, [org.id]);
  useEffect(() => { if (cur) loadSide(cur); }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Budget / transfers / ETC edits: show at once, save after a short pause.
  const pending = useRef<{ doc: FilmProductionDoc; patch: Partial<FilmProductionDoc> } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    const p = pending.current; pending.current = null; if (!p) return;
    try { const saved = await saveProduction(p.doc, p.patch as any); setList(l => (l || []).map(x => (x.id === saved.id ? saved : x))); }
    catch (e: any) { toast(`Not saved: ${e?.message || 'permission denied'}`, 'bad'); }
  }, [toast]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void flush(); }, [flush]);

  const state: FilmBooksState | null = useMemo(() => cur && ({
    production: toProduction(cur),
    spend: [...spendFromJournals(books.journals, cur.id), ...commitmentsToSpend(pos)],
    transfers: cur.transfers || [], etc: cur.etc || {}, period,
  }), [cur, books.journals, pos, period]);

  const onChange = (next: FilmBooksState) => {
    if (!cur) return;
    if (next.period !== period) setPeriod(next.period);
    const patch: Partial<FilmProductionDoc> = {};
    if (next.production.budget !== cur.budget) patch.budget = next.production.budget;
    if (next.transfers !== cur.transfers) patch.transfers = next.transfers;
    if (next.etc !== cur.etc) patch.etc = next.etc;
    if (!Object.keys(patch).length || !canManage) return;
    const doc = { ...cur, ...patch };
    setCur(doc);
    // Base = the doc as last saved; patches merge until the save runs.
    pending.current = { doc: pending.current?.doc || cur, patch: { ...(pending.current?.patch || {}), ...patch } };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, 800);
  };

  const ap = books.sys.ACCOUNTS_PAYABLE;
  const payFrom = useMemo(() => {
    const cash = books.accounts.filter(a => a.active !== false && a.type === 'ASSET' && a.subtype === 'cash' && a.code !== FILM_GL.floats);
    return [
      ...cash.map(a => ({ id: a.id, label: `${a.code} ${a.name} (paid now)` })),
      ...(ap ? [{ id: ap, label: 'Accounts Payable (bill — pay later)' }] : []),
      { id: accountDocId(org.id, FILM_GL.floats), label: `${FILM_GL.floats} Petty Cash Floats (crew receipt)` },
    ];
  }, [books.accounts, ap, org.id]);

  const actions: FilmBooksActions | undefined = cur ? {
    readOnly: !canManage, payFrom,
    postSpend: async e => {
      const r = await postFilmSpend({ orgId: org.id, productionId: cur.id, costing: cur.costing, date: e.date, filmAcct: e.acct, phase: e.phase, amountCents: e.amountCents, creditAccountId: e.payFrom, isBill: e.payFrom === ap, vendor: e.vendor, poId: e.poId });
      toast(r.created ? 'Posted to the books.' : 'Already posted.');
      await reload();
    },
    addPO: async e => {
      await addCommitment({ orgId: org.id, productionId: cur.id, number: e.number, acct: e.acct, phase: e.phase, vendor: e.vendor || 'Vendor', amountCents: e.amountCents, date: e.date });
      toast(`${e.number} added.`); await loadSide(cur);
    },
    closePO: async number => { const c = pos.find(p => p.number === number); if (c) { await closeCommitment(c); toast(`${number} closed.`); await loadSide(cur); } },
    freezeWeek: async (weekEnding, rep) => { await saveSnapshot(org.id, cur.id, weekEnding, rep); toast(`Week ending ${weekEnding} frozen.`); await loadSide(cur); },
    snapshots: snaps.map(s => ({ weekEnding: s.weekEnding, totals: s.totals })),
  } : undefined;

  if (!list) return <Loading />;
  if (creating || !cur) return <NewProduction canManage={canManage} hasAny={list.length > 0} onCancel={() => setCreating(false)} onCreate={async i => {
    try {
      const d = await createProduction(org.id, i);
      setList(l => [d, ...(l || [])]); setCur(d); setCreating(false); toast(`${d.title} created. Film accounts were added to your chart.`);
      await reload();
    } catch (e: any) { toast(`Could not create: ${e?.message || 'permission denied'}`, 'bad'); }
  }} />;

  const picker = (
    <div className="fb-row">
      <select className="fb-in" style={{ width: 'auto', maxWidth: 200 }} value={cur.id} aria-label="Production" onChange={e => { void flush(); setCur(list.find(x => x.id === e.target.value) || cur); }}>
        {list.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
      {canManage && cur.budget.status === 'DRAFT' && <button className="fb-btn" onClick={() => onChange({ ...state!, production: { ...state!.production, budget: { ...cur.budget, status: 'LOCKED', name: cur.budget.name.replace(/^Budget/, 'Locked budget') } } })} title="The cost report compares against the locked budget">Lock budget</button>}
      {canManage && <button className="fb-btn" onClick={() => setCreating(true)} aria-label="New production"><Plus size={14} /></button>}
    </div>
  );
  return (
    <div style={{ height: 'min(82vh, 920px)', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
      <FilmBooks key={cur.id} state={state!} onChange={onChange} actions={actions} headerRight={picker} initialTab={cur.budget.lines.length ? 'cost' : 'budget'} />
    </div>
  );
};

const NewProduction: React.FC<{ canManage: boolean; hasAny: boolean; onCancel: () => void; onCreate: (i: { title: string; format: Production['format']; state?: string; costing: FilmCosting; budget: BudgetVersion }) => Promise<void> }> = ({ canManage, hasAny, onCancel, onCreate }) => {
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<Production['format']>('FEATURE');
  const [st, setSt] = useState('MI');
  const [costing, setCosting] = useState<FilmCosting>('CAPITALIZE');
  const [start, setStart] = useState<'blank' | 'example'>('blank');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCosting(format === 'FEATURE' || format === 'EPISODIC' ? 'CAPITALIZE' : 'EXPENSE'); }, [format]);
  if (!canManage) return <p className="text-xs text-white/40 py-8 text-center">No productions yet. Someone on the finance team can start one here.</p>;
  return (
    <div className={`${card} max-w-xl`}>
      <h3 className="text-base font-black text-white flex items-center gap-2 mb-1"><Clapperboard size={16} className="text-small-orange" />Start a production</h3>
      <p className="text-[11px] text-white/50 mb-4">Budget, cost report and spend for a film, posted to these Books. Plajah never holds production money; you pay vendors and crew directly.</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2"><span className={labelCls}>Title</span><input className={field} value={title} onChange={e => setTitle(e.target.value)} placeholder="Working title" /></label>
        <label><span className={labelCls}>Format</span>
          <select className={field} value={format} onChange={e => setFormat(e.target.value as Production['format'])}>
            <option value="FEATURE">Feature</option><option value="SHORT">Short / micro-budget</option><option value="DOC">Documentary</option><option value="EPISODIC">Episodic</option><option value="COMMERCIAL">Commercial / music video</option>
          </select>
        </label>
        <label><span className={labelCls}>Main shooting state</span>
          <select className={field} value={st} onChange={e => setSt(e.target.value)}><option value="MI">Michigan</option><option value="GA">Georgia</option><option value="CA">California</option><option value="">Other / not sure</option></select>
        </label>
        <label className="col-span-2"><span className={labelCls}>Record production costs as</span>
          <select className={field} value={costing} onChange={e => setCosting(e.target.value as FilmCosting)}>
            <option value="CAPITALIZE">An asset while you make it (Film Costs — In Production) — usual for features</option>
            <option value="EXPENSE">Expenses as they happen (Film Production Costs) — simpler for shorts</option>
          </select>
        </label>
        <label className="col-span-2"><span className={labelCls}>Start from</span>
          <select className={field} value={start} onChange={e => setStart(e.target.value as 'blank' | 'example')}>
            <option value="blank">Empty Plajah Feature Chart ({PLAJAH_FEATURE_CHART.length} accounts)</option>
            <option value="example">Example budget (a fictional $1.4M feature) to edit</option>
          </select>
        </label>
      </div>
      <div className="flex gap-2 justify-end mt-4">
        {hasAny && <button className="px-4 py-2 rounded-full text-xs font-bold text-white/60 hover:text-white" onClick={onCancel}>Cancel</button>}
        <button className={btnPrimary} disabled={busy || !title.trim()} onClick={async () => { setBusy(true); try { await onCreate({ title, format, state: st || undefined, costing, budget: start === 'example' ? { ...sampleProduction().budget, status: 'DRAFT', name: 'Budget v1' } : blankBudget() }); } finally { setBusy(false); } }}>
          {busy ? 'Creating…' : 'Create production'}
        </button>
      </div>
    </div>
  );
};

export default ProductionTab;
