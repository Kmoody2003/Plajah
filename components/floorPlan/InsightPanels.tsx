import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle, Download, Upload, Users, Wand2 } from 'lucide-react';
import { FIXTURES, PRICES_ASOF, type FixtureCategory } from '../../services/floorPlan/fixtures';
import { buildBom, budgetContext, budgetSwaps, bomCsv, type BomCategory } from '../../services/floorPlan/materials';
import { escortCards, mealCounts, parseGuestCsv, solveSeating, type Guest, type SeatingResult } from '../../services/floorPlan/seating';
import type { CheckReport, Issue } from '../../services/floorPlan/validate';
import type { Mismatch } from '../../services/floorPlan/integrity';
import type { FloorPlan } from '../../services/floorPlan/model';
import { Btn, Empty, Section, Stat, download, inputCls, usd } from './ui';

// ── Library ──────────────────────────────────────────────────────────────────────────────────────────────────

const CATS: { key: FixtureCategory; label: string }[] = [
  { key: 'TABLE', label: 'Tables' }, { key: 'CHAIR', label: 'Chairs' }, { key: 'STAGE', label: 'Staging' }, { key: 'DANCE', label: 'Dance' },
  { key: 'BAR', label: 'Bars' }, { key: 'SERVICE', label: 'Service' }, { key: 'LOUNGE', label: 'Lounge' }, { key: 'AV', label: 'AV & entertainment' },
  { key: 'CEREMONY', label: 'Ceremony' }, { key: 'DECOR', label: 'Décor' }, { key: 'UTILITY', label: 'Utility' },
];

export function LibraryPanel({ armed, onArm }: { armed: string | null; onArm: (id: string | null) => void }) {
  const [q, setQ] = useState('');
  const list = FIXTURES.filter(f => !q || f.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <input className={inputCls} placeholder="Search 60+ rentals…" value={q} onChange={e => setQ(e.target.value)} />
      <p className="text-[10px] text-white/40">Pick an item, then click the plan to place it. It snaps to the nearest spot that keeps aisles and exits clear. Sizes are real; prices are {PRICES_ASOF} US rental ranges.</p>
      {CATS.map(c => {
        const items = list.filter(f => f.category === c.key); if (!items.length) return null;
        return (
          <Section key={c.key} title={c.label}>
            <div className="grid grid-cols-2 gap-1.5">
              {items.map(f => (
                <button key={f.id} type="button" onClick={() => onArm(armed === f.id ? null : f.id)} className={`rounded-lg border p-2 text-left transition ${armed === f.id ? 'border-[#FF8C00] bg-[#FF8C00]/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'}`}>
                  <div className="flex items-center gap-2"><span className={`h-4 w-4 shrink-0 border border-black/40 ${f.shape === 'ROUND' ? 'rounded-full' : 'rounded-sm'}`} style={{ background: f.color }} /><span className="text-[11px] font-semibold text-white/90 leading-tight">{f.name}</span></div>
                  <div className="mt-1 text-[10px] text-white/40">{f.shape === 'ROUND' ? `${f.w * 12}" ⌀` : `${f.w}×${f.d} ft`}{f.seats ? ` · ${f.seats} seats` : ''} · {f.pricePerSqFt ? `$${f.pricePerSqFt[1]}/sq ft` : `$${f.price[1]}`}</div>
                </button>
              ))}
            </div>
          </Section>
        );
      })}
    </div>
  );
}

// ── Rule check ───────────────────────────────────────────────────────────────────────────────────────────────

const SEV_ICON = { ERROR: <XCircle size={13} className="text-red-400 shrink-0" />, WARN: <AlertTriangle size={13} className="text-amber-400 shrink-0" />, INFO: <Info size={13} className="text-sky-300 shrink-0" />, PASS: <CheckCircle2 size={13} className="text-emerald-400 shrink-0" /> };

export interface Consistency { fingerprint: string; mismatches: Mismatch[]; repairs: string[]; errors: string[] }

export function CheckPanel({ report, onFocus, consistency }: { report: CheckReport; onFocus: (i: Issue) => void; consistency?: Consistency }) {
  const s = report.stats;
  return (
    <div className="space-y-4">
      {consistency && (
        <Section title="Consistency" right={<span className="font-mono text-[10px] text-white/40" title="Plan fingerprint — versions, exports and renders carry it">#{consistency.fingerprint}</span>}>
          <div className={`rounded-xl border p-2.5 text-[11px] ${consistency.mismatches.length || consistency.errors.length ? 'border-red-500/30 bg-red-500/5 text-red-200' : 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200'}`}>
            {consistency.mismatches.length === 0 && consistency.errors.length === 0
              ? 'One source of truth: crew sheet, materials list, Tutto document and 3D all match the plan.'
              : <ul className="space-y-0.5">{consistency.errors.map((e, k) => <li key={`e${k}`}>{e}</li>)}{consistency.mismatches.map((m, k) => <li key={k}>{m.artifact}: {m.detail} ({m.found} vs {m.expected})</li>)}</ul>}
          </div>
          {consistency.repairs.length > 0 && <p className="text-[10px] text-white/45">Auto-repaired on the last change: {consistency.repairs.slice(0, 3).join(' · ')}</p>}
        </Section>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Plan score" value={report.score} tone={report.score >= 90 ? 'good' : report.score >= 70 ? 'warn' : 'bad'} />
        <Stat label="Seats / guests" value={`${s.seats}/${s.guests}`} tone={s.seats >= s.guests ? 'good' : 'bad'} />
        <Stat label="Occupant load" value={`~${s.occupantLoad}`} tone={s.guests <= s.occupantLoad ? 'good' : 'bad'} />
        <Stat label="Exits" value={`${s.exitsAvailable}/${s.exitsRequired}`} tone={s.exitsAvailable >= s.exitsRequired ? 'good' : 'bad'} />
        <Stat label="Egress width" value={`${s.egressWidthIn}"`} tone={s.egressWidthIn >= s.egressWidthNeededIn ? 'good' : 'bad'} />
        <Stat label="36&quot; route" value={`${s.accessibleTables}/${s.tables}`} tone={s.accessibleTables === s.tables ? 'good' : 'warn'} />
      </div>
      <Section title="Findings">
        <ul className="space-y-1.5">
          {report.issues.map(i => (
            <li key={i.id}>
              <button type="button" onClick={() => onFocus(i)} className="w-full rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-left hover:bg-white/[0.06]">
                <div className="flex items-start gap-2">{SEV_ICON[i.severity]}<div><div className="text-[12px] font-semibold text-white/90">{i.title}</div><div className="text-[11px] leading-snug text-white/55">{i.detail}</div>{i.basis && <div className="mt-0.5 text-[10px] text-white/30">{i.basis}</div>}</div></div>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <p className="text-[10px] leading-relaxed text-white/35">Checks use NFPA 101 / IBC occupant loads and exits, ADA 2010 accessible routes (a real 36" path search), and pro planning ratios. They flag problems; the venue's posted occupancy and your fire marshal decide.</p>
    </div>
  );
}

// ── Materials & budget ───────────────────────────────────────────────────────────────────────────────────────

const CAT_LABEL: Record<BomCategory, string> = { FURNITURE: 'Furniture', SEATING: 'Seating', LINEN: 'Linens', TABLETOP: 'Tabletop', DECOR: 'Décor & florals', STAGING: 'Staging & dance floor', AV_LIGHTING: 'AV & lighting', LABOR: 'Event staff', FEES: 'Rental fees' };

export function MaterialsPanel({ plan, onChange, onHighlight }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; onHighlight: (ids: string[]) => void }) {
  const bom = useMemo(() => buildBom(plan), [plan]);
  const ctx = useMemo(() => budgetContext(plan), [plan]);
  const swaps = useMemo(() => (ctx.status === 'OVER' || ctx.status === 'TIGHT' || !plan.brief.budgetUsd ? budgetSwaps(plan).slice(0, 5) : []), [plan, ctx.status]);
  const ti = bom.tierIndex;
  const groups = new Map<BomCategory, typeof bom.lines>();
  for (const l of bom.lines) groups.set(l.category, [...(groups.get(l.category) || []), l]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Stat label={`Estimate · ${plan.brief.budgetTier.toLowerCase()}`} value={usd(bom.total)} />
        <Stat label="Per guest" value={usd(bom.perGuest)} />
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        {(['Economy', 'Standard', 'Premium'] as const).map((l, k) => <div key={l} className={`rounded-lg border px-1 py-1.5 ${k === ti ? 'border-[#FF8C00]/60 bg-[#FF8C00]/10' : 'border-white/10'}`}><div className="text-[9px] uppercase tracking-wider text-white/40">{l}</div><div className="text-[12px] font-bold text-white/85">{usd(bom.total3[k])}</div></div>)}
      </div>
      {plan.brief.budgetUsd > 0 && (
        <div className={`rounded-xl border p-2.5 text-[11px] ${ctx.status === 'ON_TRACK' ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : ctx.status === 'TIGHT' ? 'border-amber-500/30 bg-amber-500/5 text-amber-200' : 'border-red-500/30 bg-red-500/5 text-red-200'}`}>
          Rentals & décor {usd(ctx.total)} vs a typical {usd(ctx.benchmark)} (19% of your {usd(ctx.target)} budget: rentals 10% + florals 9%). {ctx.status === 'ON_TRACK' ? 'On track.' : ctx.status === 'TIGHT' ? 'Tight.' : 'Over — try the swaps below.'}
        </div>
      )}
      {swaps.length > 0 && (
        <Section title="Savings that keep the design">
          {swaps.map(s => (
            <div key={s.id} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2">
              <div className="flex-1"><div className="text-[12px] font-semibold text-white/90">{s.title}</div><div className="text-[10px] text-white/45">{s.detail}</div></div>
              <Btn onClick={() => onChange(s.apply(plan), s.title)}>−{usd(s.saves)}</Btn>
            </div>
          ))}
        </Section>
      )}
      {[...groups.entries()].map(([cat, lines]) => (
        <Section key={cat} title={CAT_LABEL[cat]} right={<span className="text-[10px] text-white/45">{usd(lines.reduce((n, l) => n + l.total3[ti], 0))}</span>}>
          <ul className="divide-y divide-white/[0.05]">
            {lines.map(l => (
              <li key={l.key} className="flex items-baseline gap-2 py-1.5 cursor-pointer" onMouseEnter={() => onHighlight(l.itemIds || [])} onMouseLeave={() => onHighlight([])}>
                <span className="w-12 shrink-0 text-right text-[12px] font-bold text-white">{l.qty.toLocaleString()}</span>
                <span className="flex-1 text-[11px] text-white/80">{l.name}<span className="block text-[10px] text-white/35">{l.unit}{l.note ? ` · ${l.note}` : ''}</span></span>
                <span className="text-[11px] text-white/60">{usd(l.total3[ti])}</span>
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <div className="space-y-1 rounded-xl border border-white/[0.07] p-2.5 text-[11px] text-white/60">
        <div className="flex justify-between"><span>Subtotal</span><span>{usd(bom.subtotal3[ti])}</span></div>
        <div className="flex justify-between"><span>Sales tax ({(bom.region.salesTax * 100).toFixed(2)}%, {bom.region.label})</span><span>{usd(bom.tax3[ti])}</span></div>
        <div className="flex justify-between"><span>Contingency (10%)</span><span>{usd(bom.contingency3[ti])}</span></div>
        <div className="flex justify-between font-bold text-white"><span>Total{plan.brief.budgetTier === 'LUXURY' ? ' (luxury uplift)' : ''}</span><span>{usd(bom.total)}</span></div>
      </div>
      <Btn className="w-full" onClick={() => download(`${plan.brief.title.replace(/\W+/g, '_')}_materials.csv`, bomCsv(plan, bom), 'text/csv')}><Download size={12} /> Rental order CSV</Btn>
      <p className="text-[10px] leading-relaxed text-white/35">Planning estimates from {bom.asOf} US rental price lists × your region's index; not quotes. Counts come from the plan, so they update as you edit.</p>
    </div>
  );
}

// ── Seating ──────────────────────────────────────────────────────────────────────────────────────────────────

export const SAMPLE_GUESTS = `First,Last,Party,Group,Meal,VIP,Access,Avoid
Ava,Harper,Harper,Bride family,Beef,yes,,
Noah,Harper,Harper,Bride family,Fish,yes,,
Grace,Harper,Grandma,Bride family,Veg,yes,yes,
Liam,Lee,Lee,Groom family,Beef,yes,,
Mia,Lee,Lee,Groom family,Chicken,yes,,
Ethan,Brooks,Brooks,College friends,Beef,,,Jake Moore
Zoe,Brooks,Brooks,College friends,Veg,,,
Jake,Moore,Moore,College friends,Beef,,,Ethan Brooks
Lily,Chen,Chen,Work,Fish,,,
Omar,Diaz,Diaz,Work,Chicken,,,`;

export function SeatingPanel({ plan, guests, setGuests, result, setResult }: { plan: FloorPlan; guests: Guest[]; setGuests: (g: Guest[]) => void; result: SeatingResult | null; setResult: (r: SeatingResult | null) => void }) {
  const [text, setText] = useState('');
  const load = (csv: string) => { const g = parseGuestCsv(csv); setGuests(g); setResult(g.length ? solveSeating(plan, g) : null); };
  const byTable = useMemo(() => {
    const m = new Map<string, Guest[]>(); if (!result) return m;
    for (const g of guests) { const t = result.assign[g.id]; if (t) m.set(t, [...(m.get(t) || []), g]); }
    return m;
  }, [guests, result]);
  return (
    <div className="space-y-4">
      {!guests.length ? (
        <>
          <Empty>Import your guest list (Zola, The Knot, Excel or Sheets export). Columns we read: name or first/last, party/household, group/side, meal, VIP, access/wheelchair, avoid.</Empty>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 p-3 text-[11px] font-semibold text-white/70 hover:bg-white/[0.04]">
            <Upload size={13} /> Upload CSV
            <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) load(await f.text()); }} />
          </label>
          <textarea className={`${inputCls} h-28 font-mono`} placeholder="…or paste CSV here" value={text} onChange={e => setText(e.target.value)} />
          <div className="flex gap-2"><Btn kind="primary" disabled={!text.trim()} onClick={() => load(text)}>Seat guests</Btn><Btn onClick={() => { setText(SAMPLE_GUESTS); }}>Try a sample</Btn></div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Guests" value={guests.length} />
            <Stat label="Seated" value={guests.length - (result?.unseated.length || 0)} tone={result?.unseated.length ? 'warn' : 'good'} />
            <Stat label="Conflicts" value={result ? Math.floor(result.penalty / 1000) : 0} tone={result && result.penalty >= 1000 ? 'bad' : 'good'} />
          </div>
          {result?.notes.map((n, k) => <p key={k} className="text-[11px] text-amber-300">{n}</p>)}
          <div className="flex flex-wrap gap-2">
            <Btn kind="primary" onClick={() => setResult(solveSeating(plan, guests))}><Wand2 size={12} /> Re-seat</Btn>
            <Btn onClick={() => result && download('escort_cards.csv', 'Name,Table,Meal\n' + escortCards(plan, guests, result).map(r => `"${r.name}",${r.table},${r.meal}`).join('\n'), 'text/csv')}><Download size={12} /> Escort cards</Btn>
            <Btn onClick={() => result && download('caterer_meals.csv', 'Table,Meals\n' + mealCounts(plan, guests, result).map(r => `${r.table},"${Object.entries(r.meals).map(([m, n]) => `${n} ${m}`).join('; ')}"`).join('\n'), 'text/csv')}><Download size={12} /> Meal counts</Btn>
            <Btn kind="subtle" onClick={() => { setGuests([]); setResult(null); }}>Clear</Btn>
          </div>
          <Section title="By table">
            <ul className="space-y-1.5">
              {plan.items.filter(i => byTable.has(i.id)).sort((a, b) => (a.tableNumber ?? 0) - (b.tableNumber ?? 0)).map(t => (
                <li key={t.id} className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2">
                  <div className="flex justify-between text-[11px] font-bold text-white/85"><span><Users size={11} className="mr-1 inline" />{t.tableNumber ? `Table ${t.tableNumber}` : t.label}</span><span className="text-white/45">{byTable.get(t.id)!.length}/{t.seats}</span></div>
                  <div className="mt-1 text-[11px] leading-snug text-white/60">{byTable.get(t.id)!.map(g => `${g.name}${g.vip ? ' ★' : ''}${g.accessible ? ' ♿' : ''}`).join(', ')}</div>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
