// Film Production Books workspace (spec docs/film-production-books.md, slice F1):
// Top sheet · Budget detail · Cost report · Spend. Controlled component — the host owns the state
// (lab: in memory; app: the production's own sealed ledger via FilmWorkspace). Switches to phone layout under 720px of its own width.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import './filmBooks.css';
import {
  PHASES, SERIES, accountTotals, costReport, lineFringe, lineSubtotal, spendImpact, topSheet, usdCents, CONTINGENCY,
  type BudgetLine, type BudgetTransfer, type CostReport, type CostReportRow, type Phase, type Production, type Series, type SpendEntry, type Unit,
} from '../../services/film';

export interface FilmBooksState {
  production: Production;
  spend: SpendEntry[];
  transfers: BudgetTransfer[];
  etc: Record<string, number>;
  period: { from: string; to: string };
}
/** Host hooks. Without them (the lab) everything edits `state` in memory; with them (the Film workspace) spend
 *  posts to the ledger, POs save as commitments and weeks can be frozen. */
export interface FilmBooksActions {
  postSpend?: (e: { date: string; acct: string; phase: Phase; amountCents: number; vendor?: string; poId?: string; payFrom: string }) => Promise<void>;
  addPO?: (e: { date: string; acct: string; phase: Phase; amountCents: number; vendor?: string; number: string }) => Promise<void>;
  closePO?: (number: string) => Promise<void>;
  /** "Paid from" choices for spend (bank/cash, Accounts Payable, Petty Cash Floats). */
  payFrom?: { id: string; label: string }[];
  freezeWeek?: (weekEnding: string, rep: CostReport) => Promise<void>;
  snapshots?: { weekEnding: string; totals: { revised: number; costToDate: number; efc: number; variance: number } }[];
  /** VIEW_ACCOUNTING: nothing editable. */
  readOnly?: boolean;
}
type Tab = 'top' | 'budget' | 'cost' | 'spend' | string;
/** Host-supplied tabs after the built-in four (the Film workspace adds Ledger and Crew). */
export interface FilmBooksExtraTab { id: string; label: string; render: (ctx: { compact: boolean; rep: CostReport }) => React.ReactNode }
const TABS: { id: Tab; label: string }[] = [{ id: 'top', label: 'Top sheet' }, { id: 'budget', label: 'Budget' }, { id: 'cost', label: 'Cost report' }, { id: 'spend', label: 'Spend' }];
const UNITS: Unit[] = ['day', 'week', 'month', 'hour', 'flat', 'allow'];
const $ = (c: number) => usdCents(c);
const pctTxt = (p: number) => (Number.isFinite(p) ? `${Math.round(p * 100)}%` : '—');
const toCents = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const rid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const today = () => new Date().toISOString().slice(0, 10);

function useCompact(ref: React.RefObject<HTMLElement | null>, at = 720) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setCompact(e.contentRect.width < at));
    ro.observe(el); return () => ro.disconnect();
  }, [ref, at]);
  return compact;
}

export default function FilmBooks({ state, onChange, initialTab = 'top', actions, headerRight, extraTabs = [] }: { state: FilmBooksState; onChange: (next: FilmBooksState) => void; initialTab?: Tab; actions?: FilmBooksActions; headerRight?: React.ReactNode; extraTabs?: FilmBooksExtraTab[] }) {
  const root = useRef<HTMLDivElement>(null);
  const compact = useCompact(root);
  const [tab, setTab] = useState<Tab>(initialTab);
  const p = state.production;
  const top = useMemo(() => topSheet(p.budget, p.chart), [p]);
  const rep = useMemo(() => costReport({ production: p, spend: state.spend, transfers: state.transfers, etc: state.etc, period: state.period }), [p, state.spend, state.transfers, state.etc, state.period]);
  const setProduction = (production: Production) => onChange({ ...state, production });

  return (
    <div className="fb" ref={root} data-compact={compact || undefined}>
      <div className="fb-head">
        <div className="fb-title">
          <h1>{p.title}</h1>
          <div className="meta">{p.format === 'FEATURE' ? 'Feature' : p.format} · {p.state || 'US'} · {p.budget.name}{p.budget.status === 'LOCKED' ? ' (locked)' : ''}</div>
        </div>
        <div className="fb-spacer" />
        {rep.warnings.length > 0 && <span className="fb-chip warn" title={rep.warnings.join('\n')}>{rep.warnings.length} to review</span>}
        {actions?.readOnly && <span className="fb-chip">View only</span>}
        <span className="fb-chip">Preview</span>
        {headerRight}
      </div>
      <div className="fb-tabs" role="tablist">
        {[...TABS, ...extraTabs].map(t => <button key={t.id} role="tab" className="fb-tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="fb-body">
        {tab === 'cost' && <CostReportView state={state} rep={rep} compact={compact} onChange={onChange} actions={actions} />}
        <fieldset disabled={!!actions?.readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {tab === 'top' && <TopSheetView p={p} top={top} rep={rep} compact={compact} onProduction={setProduction} />}
          {tab === 'budget' && <BudgetView p={p} compact={compact} onProduction={setProduction} />}
          {tab === 'spend' && <SpendView state={state} rep={rep} onChange={onChange} actions={actions} />}
        </fieldset>
        {extraTabs.find(t => t.id === tab)?.render({ compact, rep })}
      </div>
    </div>
  );
}

// ── Top sheet ──────────────────────────────────────────────────────────────────
function TopSheetView({ p, top, rep, compact, onProduction }: { p: Production; top: ReturnType<typeof topSheet>; rep: CostReport; compact: boolean; onProduction: (p: Production) => void }) {
  const b = p.budget;
  const setBudget = (patch: Partial<typeof b>) => onProduction({ ...p, budget: { ...b, ...patch } });
  const maxPhase = Math.max(1, ...Object.values(top.byPhase));
  const neg = rep.negativeCost;
  return (
    <>
      <div className="fb-kpis">
        <Kpi k="Negative cost" v={$(top.grand)} s={`Direct ${$(top.direct)}`} />
        <Kpi k="Above-the-line" v={$(top.atl)} s={pctTxt(top.atl / Math.max(1, top.direct)) + ' of direct'} />
        <Kpi k="Cost to date" v={$(neg.costToDate)} s={`${pctTxt(neg.pctSpent)} of revised`} />
        <Kpi k="Estimated final" v={$(neg.efc)} s={neg.variance < 0 ? `${$(-neg.variance)} over` : `${$(neg.variance)} under`} tone={neg.variance < 0 ? 'over' : 'ok'} />
      </div>
      <div className="fb-grid2">
        <div className="fb-card fb-scroll">
          <table className="fb-table">
            <thead><tr><th>Series</th>{!compact && <th className="num">Fringes</th>}<th className="num">Total</th></tr></thead>
            <tbody>
              {top.series.filter(s => s.id !== 5000).map(s => (
                <tr key={s.id}><td><span className="dim">{s.id}</span>&nbsp; {s.label}</td>{!compact && <td className="num dim">{$(s.fringe)}</td>}<td className="num">{$(s.total)}</td></tr>
              ))}
              <tr className="series"><td>Total direct cost</td>{!compact && <td className="num">{$(top.fringeTotal - (top.series.find(s => s.id === 5000)?.fringe || 0))}</td>}<td className="num">{$(top.direct)}</td></tr>
              <tr>
                <td>
                  <div className="fb-row">Contingency
                    <input aria-label="Contingency percent" className="fb-in num" style={{ width: 56 }} type="number" min={0} step={0.5} value={b.contingencyPct} onChange={e => setBudget({ contingencyPct: Number(e.target.value) || 0 })} />%
                    <select aria-label="Contingency base" className="fb-in" style={{ width: 'auto' }} value={b.contingencyBase} onChange={e => setBudget({ contingencyBase: e.target.value as 'BTL' | 'DIRECT' })}>
                      <option value="BTL">of BTL</option><option value="DIRECT">of direct</option>
                    </select>
                  </div>
                </td>{!compact && <td />}<td className="num">{$(top.contingency)}</td>
              </tr>
              <tr>
                <td><div className="fb-row">Completion bond <input aria-label="Bond percent" className="fb-in num" style={{ width: 56 }} type="number" min={0} step={0.25} value={b.bondPct} onChange={e => setBudget({ bondPct: Number(e.target.value) || 0 })} />%</div></td>
                {!compact && <td />}<td className="num">{$(top.bond)}</td>
              </tr>
              <tr className="total"><td>Grand total</td>{!compact && <td />}<td className="num">{$(top.grand)}</td></tr>
              <tr><td className="dim">5000&nbsp; Distribution & marketing <span className="faint">(outside negative cost)</span></td>{!compact && <td />}<td className="num dim">{$(top.distribution)}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 14, marginBottom: 8 }}>By phase</h3>
          {PHASES.map(ph => (
            <div key={ph.id} className="fb-phase">
              <span className="dim">{ph.label}</span>
              <div className="fb-bar"><i style={{ width: `${(top.byPhase[ph.id] / maxPhase) * 100}%` }} /></div>
              <span className="num">{$(top.byPhase[ph.id])}</span>
            </div>
          ))}
          <h3 style={{ fontSize: 14, margin: '16px 0 8px' }}>Globals</h3>
          <div className="fb-form">
            {Object.entries(b.globals).map(([k, v]) => (
              <label key={k}>{k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}
                <input className="fb-in num" type="number" min={0} value={v} onChange={e => setBudget({ globals: { ...b.globals, [k]: Number(e.target.value) || 0 } })} />
              </label>
            ))}
          </div>
          <p className="fb-note">Lines tied to a global (for example catering per shoot day) re-price when it changes. Fringe rates are suggestions — enter your state unemployment, workers' comp and union rates.</p>
        </div>
      </div>
    </>
  );
}
function Kpi({ k, v, s, tone }: { k: string; v: string; s?: string; tone?: 'over' | 'ok' }) {
  return <div className="fb-card fb-kpi"><div className="k">{k}</div><div className={`v ${tone === 'over' ? 'over' : ''}`}>{v}</div>{s && <div className={`s ${tone || ''}`}>{s}</div>}</div>;
}

// ── Budget detail ──────────────────────────────────────────────────────────────
function BudgetView({ p, compact, onProduction }: { p: Production; compact: boolean; onProduction: (p: Production) => void }) {
  const totals = useMemo(() => accountTotals(p.budget, p.chart), [p]);
  const [sel, setSel] = useState<string | null>(compact ? null : '2700');
  const b = p.budget;
  const setLines = (lines: BudgetLine[]) => onProduction({ ...p, budget: { ...b, lines } });
  const patch = (id: string, q: Partial<BudgetLine>) => setLines(b.lines.map(l => (l.id === id ? { ...l, ...q } : l)));
  const lines = b.lines.filter(l => l.acct === sel);
  const acct = p.chart.find(a => a.code === sel);
  const add = () => sel && setLines([...b.lines, { id: rid('bl'), acct: sel, desc: 'New line', qty: 1, unit: 'flat', rateCents: 0, x: 1, phase: 'SHOOT', fringeSetId: acct?.labour ? 'nonunion' : undefined }]);
  const locked = b.status === 'LOCKED';

  const list = (
    <div className="fb-card fb-scroll" style={{ maxHeight: compact ? undefined : '70vh' }}>
      <table className="fb-table">
        <thead><tr><th>Acct</th><th>Description</th><th className="num">Total</th></tr></thead>
        <tbody>
          {SERIES.map(s => {
            const rows = totals.filter(t => t.series === s.id);
            return (
              <React.Fragment key={s.id}>
                <tr className="series"><td>{s.id}</td><td>{s.label}</td><td className="num">{$(rows.reduce((x, r) => x + r.total, 0))}</td></tr>
                {rows.map(r => (
                  <tr key={r.acct} className={`acct ${sel === r.acct ? 'sel' : ''}`} onClick={() => setSel(r.acct)}>
                    <td className="code">{r.acct}</td><td className={r.total ? '' : 'faint'}>{r.name}</td><td className={`num ${r.total ? '' : 'faint'}`}>{$(r.total)}</td>
                  </tr>
                ))}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const detail = sel && (
    <div className="fb-card fb-pad">
      {compact && <button className="fb-back" onClick={() => setSel(null)}>‹ All accounts</button>}
      <div className="fb-row" style={{ marginBottom: 10 }}>
        <h3 style={{ fontSize: 15 }}><span className="dim">{sel}</span> {acct?.name}</h3>
        <div className="fb-spacer" />
        <button className="fb-btn" onClick={add}>+ Line</button>
      </div>
      {locked && <p className="fb-note" style={{ marginTop: 0, marginBottom: 10 }}>This is the locked budget. In the app, edits go to a new revision and the cost report keeps comparing against the locked one; the lab edits in place so you can see the math.</p>}
      {lines.length === 0 && <p className="dim">No lines yet.</p>}
      {compact ? (
        <div className="fb-cards">
          {lines.map(l => (
            <div key={l.id} className="fb-card fb-sc">
              <input className="fb-in" value={l.desc} onChange={e => patch(l.id, { desc: e.target.value })} aria-label="Description" />
              <div className="fb-form" style={{ marginTop: 8 }}>
                <label>Qty<input className="fb-in num" type="number" value={l.qtyGlobal ? b.globals[l.qtyGlobal] : l.qty} disabled={!!l.qtyGlobal} onChange={e => patch(l.id, { qty: Number(e.target.value) || 0 })} /></label>
                <label>Rate<input key={l.rateCents} className="fb-in num" defaultValue={(l.rateCents / 100).toString()} onBlur={e => patch(l.id, { rateCents: toCents(e.target.value) })} /></label>
                <label>Phase<PhaseSelect v={l.phase} on={ph => patch(l.id, { phase: ph })} /></label>
                <label>Total<div className="fb-in num" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>{$(lineSubtotal(l, b.globals) + lineFringe(l, b.fringeSets, b.globals))}</div></label>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="fb-scroll">
          <table className="fb-table">
            <thead><tr><th>Description</th><th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">×</th><th>Fringe</th><th>Phase</th><th className="num">Fringe $</th><th className="num">Total</th></tr></thead>
            <tbody>
              {lines.map(l => {
                const sub = lineSubtotal(l, b.globals), fr = lineFringe(l, b.fringeSets, b.globals);
                return (
                  <tr key={l.id}>
                    <td style={{ minWidth: 180 }}><input className="fb-in" value={l.desc} onChange={e => patch(l.id, { desc: e.target.value })} aria-label="Description" /></td>
                    <td style={{ width: 70 }}><input className="fb-in num" type="number" title={l.qtyGlobal ? `Driven by ${l.qtyGlobal}` : ''} value={l.qtyGlobal ? b.globals[l.qtyGlobal] : l.qty} disabled={!!l.qtyGlobal} onChange={e => patch(l.id, { qty: Number(e.target.value) || 0 })} aria-label="Quantity" /></td>
                    <td style={{ width: 82 }}><select className="fb-in" value={l.unit} onChange={e => patch(l.id, { unit: e.target.value as Unit })} aria-label="Unit">{UNITS.map(u => <option key={u}>{u}</option>)}</select></td>
                    <td style={{ width: 100 }}><input key={l.rateCents} className="fb-in num" defaultValue={(l.rateCents / 100).toString()} onBlur={e => patch(l.id, { rateCents: toCents(e.target.value) })} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label="Rate" /></td>
                    <td style={{ width: 56 }}><input className="fb-in num" type="number" value={l.x} onChange={e => patch(l.id, { x: Number(e.target.value) || 0 })} aria-label="Multiplier" /></td>
                    <td style={{ width: 130 }}>
                      <select className="fb-in" value={l.fringeSetId || ''} onChange={e => patch(l.id, { fringeSetId: e.target.value || undefined })} aria-label="Fringe set">
                        <option value="">None</option>{b.fringeSets.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </td>
                    <td style={{ width: 120 }}><PhaseSelect v={l.phase} on={ph => patch(l.id, { phase: ph })} /></td>
                    <td className="num dim">{$(fr)}</td>
                    <td className="num">{$(sub + fr)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  if (compact) return sel ? <>{detail}</> : list;
  return <div className="fb-grid2" style={{ gridTemplateColumns: 'minmax(0, 0.8fr) minmax(0, 1.6fr)' }}>{list}{detail}</div>;
}
function PhaseSelect({ v, on }: { v: Phase; on: (p: Phase) => void }) {
  return <select className="fb-in" value={v} onChange={e => on(e.target.value as Phase)} aria-label="Phase">{PHASES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select>;
}

// ── Cost report ────────────────────────────────────────────────────────────────
function CostReportView({ state, rep, compact, onChange, actions }: { state: FilmBooksState; rep: CostReport; compact: boolean; onChange: (s: FilmBooksState) => void; actions?: FilmBooksActions }) {
  const [openSeries, setOpenSeries] = useState<Series | 'FEE' | null>(null);
  const [freezing, setFreezing] = useState(false);
  const snaps = actions?.snapshots || [];
  const last = [...snaps].filter(s => s.weekEnding < state.period.to).pop();
  const frozenNow = snaps.some(s => s.weekEnding === state.period.to);
  const freeze = async () => { if (!actions?.freezeWeek) return; setFreezing(true); try { await actions.freezeWeek(state.period.to, rep); } finally { setFreezing(false); } };
  const movement = last && (
    <span className="dim" style={{ fontSize: 12 }}>
      vs week ending {last.weekEnding}: est. final cost {rep.negativeCost.efc - last.totals.efc >= 0 ? '+' : '−'}{$(Math.abs(rep.negativeCost.efc - last.totals.efc))}, cost to date +{$(Math.max(0, rep.negativeCost.costToDate - last.totals.costToDate))}
    </span>
  );
  const freezeBtn = actions?.freezeWeek && !actions.readOnly && (
    <button className="fb-btn" disabled={freezing} onClick={freeze} title="Save this cost report as the record for the week ending on the period's last day">
      {freezing ? 'Saving…' : frozenNow ? `Re-freeze week ending ${state.period.to}` : `Freeze week ending ${state.period.to}`}
    </button>
  );
  const setEtc = (acct: string, raw: string) => {
    const etc = { ...state.etc };
    if (raw.trim() === '') delete etc[acct]; else etc[acct] = toCents(raw);
    onChange({ ...state, etc });
  };
  const etcInput = (r: CostReportRow) => (
    <input key={`${r.acct}:${r.etcAuto ? 'a' : r.etc}`} className={`fb-in num ${r.etcAuto ? 'auto' : ''}`} style={{ width: compact ? '100%' : 96 }} placeholder={(r.etc / 100).toFixed(0)}
      defaultValue={r.etcAuto ? '' : (r.etc / 100).toString()} title={r.etcAuto ? 'Auto: budget left. Type to set your own; clear to go back to auto.' : 'Set by you. Clear to go back to auto.'}
      disabled={!!actions?.readOnly} onBlur={e => setEtc(r.acct, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label={`Estimate to complete ${r.acct}`} />
  );
  const varCls = (v: number) => (v < 0 ? 'over' : '');
  const groups: { id: Series | 'FEE'; label: string; rows: CostReportRow[]; tot: Omit<CostReportRow, 'acct' | 'name' | 'series' | 'etcAuto'> }[] = [
    ...rep.series.filter(s => s.id !== 5000).map(s => ({ id: s.id as Series | 'FEE', label: `${s.id} ${s.label}`, rows: rep.rows.filter(r => r.series === s.id), tot: s })),
    { id: 'FEE', label: 'Contingency & fees', rows: rep.rows.filter(r => r.series === 'FEE'), tot: rep.fees },
  ];
  const n = rep.negativeCost;
  const period = (
    <div className="fb-row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
      <span className="dim">This period</span>
      <input className="fb-in" type="date" style={{ width: 150 }} value={state.period.from} onChange={e => onChange({ ...state, period: { ...state.period, from: e.target.value } })} aria-label="Period from" />
      <span className="faint">to</span>
      <input className="fb-in" type="date" style={{ width: 150 }} value={state.period.to} onChange={e => onChange({ ...state, period: { ...state.period, to: e.target.value } })} aria-label="Period to" />
      <div className="fb-spacer" />
      {movement}{freezeBtn}
    </div>
  );
  const warn = rep.warnings.length > 0 && <div className="fb-warn">{rep.warnings.map((w, i) => <span key={i}>⚠ {w}</span>)}</div>;

  if (compact) {
    const g = groups.find(x => x.id === openSeries);
    if (g) return (
      <>
        <button className="fb-back" onClick={() => setOpenSeries(null)}>‹ Cost report</button>
        <h3 style={{ fontSize: 16, marginBottom: 10 }}>{g.label}</h3>
        <div className="fb-cards">
          {g.rows.map(r => (
            <div key={r.acct} className="fb-card fb-sc">
              <div className="top"><h3><span className="dim">{r.acct}</span> {r.name}</h3><span className={`num ${varCls(r.variance)}`}>{r.variance < 0 ? '−' : '+'}{$(Math.abs(r.variance))}</span></div>
              <Bar r={r} />
              <div className="grid">
                <div><div className="k">Budget</div><div className="v">{$(r.revised)}</div></div>
                <div><div className="k">To date</div><div className="v">{$(r.actualToDate)}</div></div>
                <div><div className="k">Committed</div><div className="v">{$(r.committed)}</div></div>
                <div><div className="k">EFC</div><div className={`v ${varCls(r.variance)}`}>{$(r.efc)}</div></div>
                <div style={{ gridColumn: 'span 2' }}><div className="k">Estimate to complete {r.etcAuto ? '(auto)' : ''}</div>{etcInput(r)}</div>
              </div>
            </div>
          ))}
        </div>
      </>
    );
    return (
      <>
        {warn}
        {(movement || freezeBtn) && <div className="fb-row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>{movement}{freezeBtn}</div>}
        <div className="fb-card fb-sc" style={{ marginBottom: 10 }}>
          <div className="top"><h3>Total negative cost</h3><span className={`num ${varCls(n.variance)}`}>{n.variance < 0 ? `${$(-n.variance)} over` : `${$(n.variance)} under`}</span></div>
          <div className="grid"><div><div className="k">Budget</div><div className="v">{$(n.revised)}</div></div><div><div className="k">Cost to date</div><div className="v">{$(n.costToDate)}</div></div><div><div className="k">EFC</div><div className="v">{$(n.efc)}</div></div></div>
        </div>
        <div className="fb-cards">
          {groups.map(g => (
            <button key={String(g.id)} className="fb-card fb-sc" style={{ textAlign: 'left', color: '#fff', cursor: 'pointer', font: 'inherit' }} onClick={() => setOpenSeries(g.id)}>
              <div className="top"><h3>{g.label}</h3><span className={`num ${varCls(g.tot.variance)}`}>{g.tot.variance < 0 ? '−' : '+'}{$(Math.abs(g.tot.variance))} ›</span></div>
              <Bar r={g.tot} />
              <div className="grid"><div><div className="k">Budget</div><div className="v">{$(g.tot.revised)}</div></div><div><div className="k">Cost to date</div><div className="v">{$(g.tot.costToDate)}</div></div><div><div className="k">EFC</div><div className="v">{$(g.tot.efc)}</div></div></div>
            </button>
          ))}
        </div>
        <p className="fb-note">Distribution & marketing (outside negative cost): budget {$(rep.distribution.revised)}, cost to date {$(rep.distribution.costToDate)}.</p>
      </>
    );
  }

  const cells = (r: Omit<CostReportRow, 'acct' | 'name' | 'series' | 'etcAuto'>, etcCell: React.ReactNode) => (
    <>
      <td className="num">{$(r.budget)}</td>
      <td className={`num ${r.transfers ? '' : 'faint'}`}>{r.transfers ? (r.transfers > 0 ? '+' : '') + $(r.transfers) : '—'}</td>
      <td className="num">{$(r.actualPeriod)}</td>
      <td className="num">{$(r.actualToDate)}</td>
      <td className="num">{$(r.committed)}</td>
      <td className="num">{$(r.costToDate)}</td>
      <td className="num">{etcCell}</td>
      <td className="num">{$(r.efc)}</td>
      <td className={`num ${varCls(r.variance)}`}>{$(r.variance)}</td>
      <td style={{ width: 90 }}><Bar r={r} /></td>
    </>
  );
  return (
    <>
      {period}{warn}
      <div className="fb-card fb-scroll" style={{ maxHeight: '72vh' }}>
        <table className="fb-table">
          <thead><tr><th className="sticky-col">Acct</th><th>Description</th><th className="num">Budget</th><th className="num">Transfers</th><th className="num">This period</th><th className="num">Actual to date</th><th className="num">Committed</th><th className="num">Cost to date</th><th className="num">Est. to complete</th><th className="num">Est. final cost</th><th className="num">Variance</th><th>Spent</th></tr></thead>
          <tbody>
            {groups.map(g => (
              <React.Fragment key={String(g.id)}>
                {g.rows.map(r => <tr key={r.acct}><td className="code sticky-col">{r.acct === CONTINGENCY ? '—' : r.acct === 'BOND' ? '—' : r.acct}</td><td>{r.name}</td>{cells(r, etcInput(r))}</tr>)}
                <tr className="series"><td className="sticky-col" style={{ background: '#140a1c' }} /><td>{g.label}</td>{cells(g.tot, $(g.tot.etc))}</tr>
              </React.Fragment>
            ))}
            <tr className="total"><td className="sticky-col" style={{ background: '#151517' }} /><td>Total negative cost</td>{cells(n, $(n.etc))}</tr>
            {rep.rows.filter(r => r.series === 5000).map(r => <tr key={r.acct}><td className="code sticky-col">{r.acct}</td><td className="dim">{r.name}</td>{cells(r, etcInput(r))}</tr>)}
          </tbody>
        </table>
      </div>
      <p className="fb-note">Cost to date = actual + open purchase orders. Estimate to complete is "auto" (budget left) until you type your own; clear it to go back to auto. Estimated final cost = cost to date + estimate to complete. Variance is budget − estimated final cost; red means over.</p>
    </>
  );
}
function Bar({ r }: { r: { revised: number; actualToDate: number; costToDate: number; efc: number } }) {
  const whole = Math.max(r.revised, r.efc, 1);
  return (
    <div className={`fb-bar ${r.efc > r.revised ? 'over' : ''}`} title={`${pctTxt(r.costToDate / Math.max(1, r.revised))} of budget committed or spent`}>
      <b style={{ width: `${Math.min(100, (r.costToDate / whole) * 100)}%` }} />
      <i style={{ width: `${Math.min(100, (r.actualToDate / whole) * 100)}%` }} />
    </div>
  );
}

// ── Spend ──────────────────────────────────────────────────────────────────────
function SpendView({ state, rep, onChange, actions }: { state: FilmBooksState; rep: CostReport; onChange: (s: FilmBooksState) => void; actions?: FilmBooksActions }) {
  const p = state.production;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [payFrom, setPayFrom] = useState(actions?.payFrom?.[0]?.id || '');
  useEffect(() => { if (!payFrom && actions?.payFrom?.[0]) setPayFrom(actions.payFrom[0].id); }, [actions?.payFrom, payFrom]);
  const [kind, setKind] = useState<'ACTUAL' | 'PO'>('ACTUAL');
  const [acct, setAcct] = useState('2400');
  const [phase, setPhase] = useState<Phase>('SHOOT');
  const [date, setDate] = useState(state.period.to || today());
  const [vendor, setVendor] = useState('');
  const [amount, setAmount] = useState('');
  const [poId, setPoId] = useState('');
  const cents = toCents(amount);
  const impact = cents > 0 ? spendImpact(rep, acct, kind === 'ACTUAL' && poId ? Math.max(0, cents - (rep.openPOs.find(o => o.id === poId)?.open || 0)) : cents) : null;
  const posOnAcct = rep.openPOs.filter(o => o.acct === acct);
  const nextPo = `PO-${100 + state.spend.filter(s => s.kind === 'PO').length + 1}`;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await fn(); setAmount(''); setVendor(''); setPoId(''); } catch (e: any) { setErr(e?.message || 'Could not save.'); } finally { setBusy(false); }
  };
  const post = () => {
    if (cents <= 0 || busy) return;
    const base = { date, acct, phase, amountCents: cents, vendor: vendor.trim() || undefined };
    if (actions && kind === 'PO' && actions.addPO) return void run(() => actions.addPO!({ ...base, number: nextPo }));
    if (actions && kind === 'ACTUAL' && actions.postSpend) {
      if (!payFrom) { setErr('Choose what paid for it.'); return; }
      return void run(() => actions.postSpend!({ ...base, poId: poId || undefined, payFrom }));
    }
    const id = kind === 'PO' ? nextPo : rid('sp');
    onChange({ ...state, spend: [...state.spend, { id, ...base, kind, poId: kind === 'ACTUAL' && poId ? poId : undefined }] });
    setAmount(''); setVendor(''); setPoId('');
  };
  const closePO = (id: string) => (actions?.closePO
    ? void run(() => actions.closePO!(id))
    : onChange({ ...state, spend: state.spend.map(s => (s.id === id ? { ...s, poClosed: true } : s)) }));
  const [tAmt, setTAmt] = useState('');
  const [tTo, setTTo] = useState('2300');
  const cont = rep.rows.find(r => r.acct === CONTINGENCY);
  const transfer = () => {
    const c = toCents(tAmt); if (c <= 0) return;
    onChange({ ...state, transfers: [...state.transfers, { id: rid('bt'), date: today(), from: CONTINGENCY, to: tTo, amountCents: c, memo: 'Contingency draw' }] });
    setTAmt('');
  };
  const acctOptions = p.chart.map(a => <option key={a.code} value={a.code}>{a.code} {a.name}</option>);
  const recent = [...state.spend].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);

  return (
    <div className="fb-grid2">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="fb-card fb-pad">
          <div className="fb-row" style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: 15 }}>Enter spend</h3><div className="fb-spacer" />
            <div className="fb-seg" role="group" aria-label="Kind">
              <button aria-pressed={kind === 'ACTUAL'} onClick={() => setKind('ACTUAL')}>Invoice / expense</button>
              <button aria-pressed={kind === 'PO'} onClick={() => setKind('PO')}>Purchase order</button>
            </div>
          </div>
          <div className="fb-form">
            <label className="full">Account<select className="fb-in" value={acct} onChange={e => { setAcct(e.target.value); setPoId(''); }}>{acctOptions}</select></label>
            <label>Date<input className="fb-in" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            <label>Phase<PhaseSelect v={phase} on={setPhase} /></label>
            <label>Vendor<input className="fb-in" value={vendor} onChange={e => setVendor(e.target.value)} placeholder="Who is paid" /></label>
            <label>Amount<input className="fb-in num" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" onKeyDown={e => { if (e.key === 'Enter') post(); }} /></label>
            {kind === 'ACTUAL' && actions?.payFrom && (
              <label className="full">Paid from
                <select className="fb-in" value={payFrom} onChange={e => setPayFrom(e.target.value)}>{actions.payFrom.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              </label>
            )}
            {kind === 'ACTUAL' && posOnAcct.length > 0 && (
              <label className="full">Apply to purchase order
                <select className="fb-in" value={poId} onChange={e => setPoId(e.target.value)}>
                  <option value="">No PO</option>{posOnAcct.map(o => <option key={o.id} value={o.id}>{o.id} {o.vendor} — {$(o.open)} open</option>)}
                </select>
              </label>
            )}
          </div>
          {impact && (
            <div className={`fb-impact ${impact.overBudget ? 'bad' : ''}`}>
              <span className="dim">Account budget</span><span className="num">{$(impact.revised)}</span>
              <span className="dim">Cost to date after this</span><span className="num">{$(impact.costToDate)}</span>
              <span className="dim">Estimated final cost</span><span className="num">{$(impact.efc)}</span>
              <span>{impact.overBudget ? 'Over budget by' : 'Left after this'}</span><span className={`num ${impact.overBudget ? 'over' : 'ok'}`}>{$(Math.abs(impact.variance))}</span>
            </div>
          )}
          <div className="fb-row" style={{ marginTop: 12 }}>
            {err &&<span className="over" style={{ fontSize: 12 }}>{err}</span>}
            <div className="fb-spacer" />
            <button className="fb-btn cta" disabled={cents <= 0 || busy} onClick={post}>{busy ? 'Saving…' : kind === 'PO' ? `Add ${nextPo}` : actions?.postSpend ? 'Post to the books' : 'Post spend'}</button>
          </div>
          <p className="fb-note">{actions?.postSpend
            ? "Posts a sealed entry to this production's books, tagged to the account and phase. Purchase orders only count as committed; they are not ledger entries. Plajah never holds the money; you pay the vendor directly."
            : "The lab posts straight to the cost report. In the app this posts a sealed entry to the production's own books (department-head and line-producer approval come in a later slice). Plajah never holds the money; you pay the vendor directly."}</p>
        </div>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}>Draw on contingency</h3>
          <div className="dim" style={{ marginBottom: 10 }}>Contingency left: <b className="num" style={{ color: '#fff' }}>{$(cont?.revised || 0)}</b></div>
          <div className="fb-form">
            <label>To account<select className="fb-in" value={tTo} onChange={e => setTTo(e.target.value)}>{acctOptions}</select></label>
            <label>Amount<input className="fb-in num" inputMode="decimal" value={tAmt} onChange={e => setTAmt(e.target.value)} placeholder="0.00" /></label>
          </div>
          <div className="fb-row" style={{ marginTop: 10 }}><div className="fb-spacer" /><button className="fb-btn" disabled={toCents(tAmt) <= 0} onClick={transfer}>Transfer</button></div>
          {state.transfers.length > 0 && <div className="fb-list" style={{ marginTop: 8 }}>{state.transfers.map(t => <div key={t.id} className="fb-li"><span className="dim">{t.date.slice(5)}</span><span>Contingency → {t.to}{t.memo ? <span className="faint"> · {t.memo}</span> : null}</span><span className="num">{$(t.amountCents)}</span></div>)}</div>}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 15, marginBottom: 6 }}>Open purchase orders</h3>
          {rep.openPOs.length === 0 && <p className="dim">None open.</p>}
          <div className="fb-list">
            {rep.openPOs.map(o => (
              <div key={o.id} className="fb-li" style={{ gridTemplateColumns: '64px 1fr auto auto' }}>
                <span className="tag po">{o.id}</span>
                <span>{o.vendor} <span className="faint">· {o.acct} · {$(o.applied)} of {$(o.amount)} used</span></span>
                <span className="num">{$(o.open)}</span>
                <button className="fb-btn" style={{ height: 28 }} onClick={() => closePO(o.id)}>Close</button>
              </div>
            ))}
          </div>
        </div>
        <div className="fb-card fb-pad">
          <h3 style={{ fontSize: 15, marginBottom: 6 }}>Recent</h3>
          <div className="fb-list">
            {recent.map(s => (
              <div key={s.id} className="fb-li">
                <span className="dim">{s.date.slice(5)}</span>
                <span><span className={`tag ${s.kind === 'PO' ? 'po' : ''}`}>{s.kind === 'PO' ? s.id : s.acct}</span> {s.vendor || s.memo || '—'}{s.poId ? <span className="faint"> · on {s.poId}</span> : null}{s.poClosed ? <span className="faint"> · closed</span> : null}</span>
                <span className="num">{$(s.amountCents)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
