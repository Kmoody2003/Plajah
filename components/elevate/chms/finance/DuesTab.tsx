// DuesTab — membership dues: plan (tiers / fair share / voluntary), one commitment per household per dues year,
// and live balances read from gifts to the dues fund (services/duesCore). No separate billing ledger to drift.
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Loader2, Plus, ShieldCheck, Trash2, Wand2 } from 'lucide-react';
import { DEFAULT_PLANS, SCHEDULE_LABEL, duesRollup, duesStatus, duesYearOf, duesYearRange, suggestedDues, type DuesAssignment, type DuesModel, type DuesPlan, type DuesSchedule } from '../../../../services/duesCore';
import { listDues, saveDues, saveDuesPlan, setDuesStatus } from '../../../../services/faithService';
import { traditionOf } from '../../../../services/faithTraditions';
import { todayStr, toCsv, downloadText, money } from '../../../../services/chmsFinanceReports';
import { card, field, fieldSm, btnPrimary, btnGhost, heading, label, Stat, Pill, useAction, Busy, type TabProps } from './shared';

const defaultPlanFor = (org: TabProps['org']): DuesPlan => {
  const k = traditionOf(org)?.key;
  const base = k === 'jewish' ? DEFAULT_PLANS.synagogue : k === 'muslim' ? DEFAULT_PLANS.masjid : DEFAULT_PLANS.temple;
  const fund = (org.givingFunds || []).find(f => f.name === base.fundName) ? base.fundName : (org.givingFunds || [])[0]?.name || base.fundName;
  return { ...base, fundName: fund };
};

const DuesTab: React.FC<TabProps> = ({ org, snap, canManage, setOrg }) => {
  const [plan, setPlan] = useState<DuesPlan>(() => org.financeSettings?.duesPlan || defaultPlanFor(org));
  const hasPlan = !!org.financeSettings?.duesPlan;
  const [editing, setEditing] = useState(!hasPlan);
  const today = todayStr();
  const [year, setYear] = useState(() => duesYearOf(today, plan.yearStartMonth));
  const [rows, setRows] = useState<DuesAssignment[] | null>(null);
  const save = useAction(); const bulk = useAction();
  const load = () => listDues(org.id, year).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, [org.id, year]); // eslint-disable-line react-hooks/exhaustive-deps

  const gifts = useMemo(() => snap.ledger.map(r => ({ householdId: r.householdId || (r.personId ? snap.idx.byId.get(r.personId)?.householdId : undefined), personId: r.personId, fundName: r.fundName, amount: r.amount, date: r.date, status: r.status })), [snap]);
  const withStatus = useMemo(() => (rows || []).map(a => ({ a, s: duesStatus(a, gifts, plan, today) })).sort((x, y) => (y.s.pastDue - x.s.pastDue) || x.a.name.localeCompare(y.a.name)), [rows, gifts, plan, today]);
  const roll = duesRollup(withStatus);
  const range = duesYearRange(year, plan.yearStartMonth);
  const assigned = new Set((rows || []).map(r => r.householdId || r.personId));
  const unassigned = snap.households.filter(h => !assigned.has(h.id));
  const linkedFor = (householdId?: string) => snap.people.filter(p => p.householdId && p.householdId === householdId && p.linkedUid).map(p => p.linkedUid!);

  const savePlan = () => save.run(async () => { setOrg(await saveDuesPlan(org, plan)); setEditing(false); });
  const defaultAmount = () => plan.model === 'FIXED' ? plan.tiers?.[0]?.amount || 0 : plan.model === 'VOLUNTARY' ? plan.suggested || 0 : plan.fairShareFloor || 0;
  const assignAll = () => bulk.run(async () => {
    for (const h of unassigned) {
      await saveDues({ orgId: org.id, householdId: h.id, name: h.name, linkedUids: linkedFor(h.id), duesYear: year, model: plan.model, tierKey: plan.model === 'FIXED' ? plan.tiers?.[0]?.key : undefined, amount: defaultAmount(), addOns: (plan.addOns || []).filter(x => !x.optional).map(({ key, label: l, amount }) => ({ key, label: l, amount })), schedule: plan.schedules[0] || 'ANNUAL', status: 'ACTIVE' });
    }
    await load();
  });
  const patchRow = (a: DuesAssignment, p: Partial<DuesAssignment>) => save.run(async () => { await saveDues({ ...a, ...p }); await load(); });

  const exportCsv = () => downloadText(`dues-${range.label}.csv`, toCsv(['Household', 'Model', 'Tier', 'Schedule', 'Commitment', 'Paid', 'Balance', 'Past due', 'Next due', 'Status', 'Reduced'],
    withStatus.map(({ a, s }) => [a.name, a.model, a.tierKey || '', SCHEDULE_LABEL[a.schedule], s.total, s.paid, s.balance, s.pastDue, s.nextDue ? `${s.nextDue.due} ${s.nextDue.amount}` : '', s.state, a.reduced ? 'yes' : ''])));

  if (!rows) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-white/30" /></div>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={`Committed · ${range.label}`} value={money(roll.committed)} sub={`${roll.households} households`} />
        <Stat label="Collected" value={money(roll.paid)} sub={`${Math.round(roll.collectionRate * 100)}% of commitments`} tone={roll.collectionRate >= 0.5 ? 'ok' : undefined} />
        <Stat label="Outstanding" value={money(roll.outstanding)} sub={`${roll.reduced} reduced (confidential)`} />
        <Stat label="Past due" value={money(roll.pastDue)} sub={`${roll.pastDueHouseholds} households`} tone={roll.pastDueHouseholds ? 'warn' : undefined} />
      </div>

      <div className={`${card} p-5`}>
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h3 className={`${heading} !mb-0`}>Dues plan</h3>
          {canManage && !editing && <button onClick={() => setEditing(true)} className={btnGhost}>Edit plan</button>}
        </div>
        {!editing ? (
          <p className="text-xs text-white/70">{plan.model === 'FIXED' ? `Tiers: ${(plan.tiers || []).map(t => `${t.label} ${money(t.amount)}`).join(' · ')}` : plan.model === 'FAIR_SHARE' ? `Fair share: ${plan.fairSharePct}% of household income, ${money(plan.fairShareFloor || 0)} to ${money(plan.fairShareCap || 0)}` : `Voluntary, suggested ${money(plan.suggested || 0)}`} · paid into <b>{plan.fundName}</b> · year starts {new Date(2000, plan.yearStartMonth - 1, 1).toLocaleString('en-US', { month: 'long' })} · {plan.schedules.map(s => SCHEDULE_LABEL[s]).join(', ')}{plan.addOns?.length ? ` · add-ons: ${plan.addOns.map(a => `${a.label} ${money(a.amount)}`).join(', ')}` : ''}</p>
        ) : (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <div><p className={label}>Model</p><select value={plan.model} onChange={e => setPlan({ ...plan, model: e.target.value as DuesModel })} className={field}><option value="FIXED">Fixed tiers</option><option value="FAIR_SHARE">Fair share (% of income)</option><option value="VOLUNTARY">Voluntary / sustaining</option></select></div>
              <div><p className={label}>Paid into fund</p><select value={plan.fundName} onChange={e => setPlan({ ...plan, fundName: e.target.value })} className={field}>{[plan.fundName, ...(org.givingFunds || []).map(f => f.name)].filter((v, i, a) => a.indexOf(v) === i).map(n => <option key={n}>{n}</option>)}</select></div>
              <div><p className={label}>Dues year starts</p><select value={plan.yearStartMonth} onChange={e => setPlan({ ...plan, yearStartMonth: Number(e.target.value) })} className={field}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2000, i, 1).toLocaleString('en-US', { month: 'long' })}</option>)}</select></div>
            </div>
            {plan.model === 'FIXED' && (
              <div className="space-y-2">
                {(plan.tiers || []).map((t, i) => (
                  <div key={t.key} className="flex gap-2 items-center">
                    <input value={t.label} onChange={e => setPlan({ ...plan, tiers: plan.tiers!.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} className={fieldSm} />
                    <input type="number" value={t.amount} onChange={e => setPlan({ ...plan, tiers: plan.tiers!.map((x, j) => j === i ? { ...x, amount: Number(e.target.value) || 0 } : x) })} className={`${fieldSm} w-28`} />
                    <button onClick={() => setPlan({ ...plan, tiers: plan.tiers!.filter((_, j) => j !== i) })} className="text-white/30 hover:text-red-400"><Trash2 size={13} /></button>
                  </div>
                ))}
                <button onClick={() => setPlan({ ...plan, tiers: [...(plan.tiers || []), { key: `t${Date.now().toString(36)}`, label: 'New tier', amount: 0 }] })} className={btnGhost}><Plus size={12} /> Tier</button>
              </div>
            )}
            {plan.model === 'FAIR_SHARE' && (
              <div className="grid grid-cols-3 gap-3">
                <div><p className={label}>% of income</p><input type="number" step="0.1" value={plan.fairSharePct || ''} onChange={e => setPlan({ ...plan, fairSharePct: Number(e.target.value) })} className={field} /></div>
                <div><p className={label}>Minimum</p><input type="number" value={plan.fairShareFloor || ''} onChange={e => setPlan({ ...plan, fairShareFloor: Number(e.target.value) })} className={field} /></div>
                <div><p className={label}>Maximum</p><input type="number" value={plan.fairShareCap || ''} onChange={e => setPlan({ ...plan, fairShareCap: Number(e.target.value) })} className={field} /></div>
              </div>
            )}
            {plan.model === 'VOLUNTARY' && <div className="max-w-xs"><p className={label}>Suggested amount</p><input type="number" value={plan.suggested || ''} onChange={e => setPlan({ ...plan, suggested: Number(e.target.value) })} className={field} /></div>}
            <div className="flex flex-wrap gap-3 text-[12px] text-white/70">{(Object.keys(SCHEDULE_LABEL) as DuesSchedule[]).map(s => <label key={s} className="flex items-center gap-1.5"><input type="checkbox" checked={plan.schedules.includes(s)} onChange={e => setPlan({ ...plan, schedules: e.target.checked ? [...plan.schedules, s] : plan.schedules.filter(x => x !== s) })} />{SCHEDULE_LABEL[s]}</label>)}</div>
            <div className="flex gap-2"><button onClick={savePlan} disabled={save.busy || !plan.schedules.length} className={btnPrimary}><Busy on={save.busy}><Check size={12} /> Save plan</Busy></button>{hasPlan && <button onClick={() => setEditing(false)} className={btnGhost}>Cancel</button>}</div>
          </div>
        )}
      </div>

      <div className={`${card} p-5`}>
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <div className="flex items-center gap-2"><h3 className={`${heading} !mb-0`}>Households · {range.label}</h3>
            <select value={year} onChange={e => setYear(Number(e.target.value))} className={fieldSm}>{[year - 1, year, year + 1].map(y => <option key={y} value={y}>{duesYearRange(y, plan.yearStartMonth).label}</option>)}</select></div>
          <div className="flex gap-2">
            {canManage && unassigned.length > 0 && hasPlan && <button onClick={assignAll} disabled={bulk.busy} className={btnGhost}><Busy on={bulk.busy}><Wand2 size={12} /> Assign {unassigned.length} households</Busy></button>}
            <button onClick={exportCsv} className={btnGhost}><Download size={12} /> CSV</button>
          </div>
        </div>
        {!hasPlan && <p className="text-xs text-white/50">Save a plan first.</p>}
        {withStatus.length === 0 && hasPlan && <p className="text-xs text-white/45 py-4 text-center">No dues set for this year yet. Assign households to start.</p>}
        <div className="space-y-1.5">
          {withStatus.map(({ a, s }) => (
            <div key={a.id} className="grid grid-cols-[1fr,auto] md:grid-cols-[1.4fr,1fr,0.8fr,0.8fr,auto] gap-2 items-center px-3 py-2.5 rounded-2xl bg-white/[0.035] text-xs">
              <div className="min-w-0"><p className="font-bold text-white truncate">{a.name}{a.reduced && <ShieldCheck size={11} className="inline ml-1 text-sky-300" aria-label="Reduced" />}</p><p className="text-[10px] text-white/40">{a.tierKey ? plan.tiers?.find(t => t.key === a.tierKey)?.label : a.model === 'FAIR_SHARE' ? 'Fair share' : 'Voluntary'} · {SCHEDULE_LABEL[a.schedule]}</p></div>
              <div className="hidden md:flex items-center gap-1.5">
                {canManage ? <input type="number" defaultValue={a.amount} onBlur={e => { const v = Number(e.target.value); if (v !== a.amount && v >= 0) patchRow(a, { amount: v }); }} className={`${fieldSm} w-24`} /> : <span className="tabular-nums">{money(a.amount)}</span>}
                {canManage && <select value={a.schedule} onChange={e => patchRow(a, { schedule: e.target.value as DuesSchedule })} className={fieldSm}>{plan.schedules.map(x => <option key={x} value={x}>{SCHEDULE_LABEL[x]}</option>)}</select>}
              </div>
              <div className="hidden md:block tabular-nums text-white/75">{money(s.paid)} <span className="text-white/35">of {money(s.total)}</span></div>
              <div className="hidden md:block">{s.nextDue && s.state !== 'PAID' ? <span className="text-white/55 tabular-nums">{money(s.nextDue.amount)} · {s.nextDue.due.slice(5)}</span> : <span className="text-white/30">—</span>}</div>
              <div className="flex items-center gap-1.5 justify-end">
                <Pill tone={s.state === 'PAID' ? 'ok' : s.state === 'PAST_DUE' ? 'bad' : s.state === 'WAIVED' ? 'info' : 'warn'}>{s.state === 'PAST_DUE' ? `${money(s.pastDue)} past due` : s.state.toLowerCase()}</Pill>
                {canManage && <button onClick={() => patchRow(a, { reduced: !a.reduced })} title="Mark a confidential reduction (no reason is stored)" className={`text-[9px] font-black uppercase ${a.reduced ? 'text-sky-300' : 'text-white/30'}`}>Reduced</button>}
                {canManage && a.status !== 'WAIVED' && <button onClick={() => save.run(async () => { await setDuesStatus(a.id, 'WAIVED'); await load(); })} className="text-[9px] font-black uppercase text-white/30 hover:text-white">Waive</button>}
              </div>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-white/35 mt-3">Paid = gifts to {plan.fundName} by the household between {range.from} and {range.to}. Members see their own balance in My Giving; reasons for reductions are never stored.</p>
      </div>
      {plan.model === 'FAIR_SHARE' && <FairShareHelper plan={plan} />}
    </div>
  );
};

const FairShareHelper: React.FC<{ plan: DuesPlan }> = ({ plan }) => {
  const [income, setIncome] = useState('');
  const v = suggestedDues(plan, { income: Number(income) || 0 });
  return (
    <div className={`${card} p-5`}>
      <h3 className={heading}>Fair-share helper</h3>
      <div className="flex gap-3 items-center flex-wrap"><input value={income} onChange={e => setIncome(e.target.value)} placeholder="Household income" className={`${fieldSm} w-48`} inputMode="numeric" /><span className="text-sm text-white">{v !== null ? <>suggested <b>{money(v)}</b> a year · {money(Math.round((v / 12) * 100) / 100)}/month</> : 'Enter an income'}</span></div>
      <p className="text-[10px] text-white/35 mt-2">For conversations with families. Incomes aren't saved anywhere.</p>
    </div>
  );
};

export default DuesTab;
