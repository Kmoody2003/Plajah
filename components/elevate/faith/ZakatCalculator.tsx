// ZakatCalculator — the donor-facing calculator on a masjid's page. Shows its assumptions, flags a stale metal
// price, and hands the result to the give flow as a gift to the Zakat fund (money goes straight to the masjid).
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, X } from 'lucide-react';
import type { Organization } from '../../../types';
import { calculateZakat, pricesAreStale, zakatAlFitr, ZAKAT_ASSET_LABELS, GOLD_NISAB_GRAMS, SILVER_NISAB_GRAMS, type ZakatAssets } from '../../../services/zakatCore';

const usd = (x: number) => `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ZakatCalculator: React.FC<{ org: Organization; onGive: (amount: number, fund: string) => void; onClose: () => void }> = ({ org, onGive, onClose }) => {
  const z = org.faithSettings?.zakat || {};
  const basis = z.nisabBasis || 'silver';
  const [assets, setAssets] = useState<ZakatAssets>({});
  const [debts, setDebts] = useState(0);
  const [people, setPeople] = useState(1);
  const r = useMemo(() => calculateZakat(assets, { dueNow: debts }, basis, { goldPerGram: z.goldPerGram, silverPerGram: z.silverPerGram }), [assets, debts, basis, z.goldPerGram, z.silverPerGram]);
  const fitr = z.fitrPerPerson ? zakatAlFitr(people, z.fitrPerPerson) : 0;
  const stale = pricesAreStale(z.pricesUpdatedAt);
  const num = (v: string) => { const n = Number(v.replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : 0; };
  const field = 'w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-emerald-400/60 tabular-nums';
  return (
    <div className="fixed inset-0 z-[300] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#07140f] border border-white/10 p-5 text-white" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 mb-1"><Calculator size={16} className="text-emerald-300" /><h3 className="font-black text-lg flex-1">Zakat calculator</h3><button onClick={onClose} className="text-white/40 hover:text-white" aria-label="Close"><X size={18} /></button></div>
        <p className="text-[11px] text-white/50 mb-4">Enter what you've held for a full lunar year. Nothing you type leaves this screen.</p>
        <div className="space-y-2">
          {(Object.keys(ZAKAT_ASSET_LABELS) as (keyof ZakatAssets)[]).map(k => (
            <label key={k} className="flex items-center gap-3"><span className="flex-1 text-[12px] text-white/75">{ZAKAT_ASSET_LABELS[k]}</span><input inputMode="decimal" placeholder="0" className={`${field} max-w-[140px]`} onChange={e => setAssets(a => ({ ...a, [k]: num(e.target.value) }))} /></label>
          ))}
          <label className="flex items-center gap-3 pt-2 border-t border-white/10"><span className="flex-1 text-[12px] text-white/75">Debts due now (bills, card balances, the next 12 months of loan payments)</span><input inputMode="decimal" placeholder="0" className={`${field} max-w-[140px]`} onChange={e => setDebts(num(e.target.value))} /></label>
        </div>
        <div className="mt-4 rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-1 text-[12px]">
          <div className="flex justify-between"><span className="text-white/60">Zakatable wealth</span><span className="font-bold tabular-nums">{usd(r.zakatable)}</span></div>
          <div className="flex justify-between"><span className="text-white/60">Nisab ({basis === 'gold' ? `${GOLD_NISAB_GRAMS} g gold` : `${SILVER_NISAB_GRAMS} g silver`})</span><span className="font-bold tabular-nums">{r.nisab === null ? 'not set' : usd(r.nisab)}</span></div>
          <div className="flex justify-between text-base pt-2"><span className="font-black">Zakat due (2.5%)</span><span className="font-black tabular-nums text-emerald-300">{usd(r.zakatDue)}</span></div>
          {r.meetsNisab === false && <p className="text-[11px] text-white/55">Below the nisab, so no zakat is due. Sadaqah is always welcome.</p>}
          {(r.nisab === null || stale) && <p className="text-[11px] text-amber-300 flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{r.nisab === null ? 'The masjid hasn\'t set a nisab price yet, so the threshold isn\'t checked.' : `Metal prices were last updated ${new Date(z.pricesUpdatedAt!).toLocaleDateString()}.`}</p>}
        </div>
        <button disabled={r.zakatDue < 1} onClick={() => onGive(Math.round(r.zakatDue * 100) / 100, 'Zakat')} className="mt-4 w-full py-3.5 rounded-full bg-emerald-400 text-black font-black text-xs uppercase tracking-widest disabled:opacity-30">Give {usd(r.zakatDue)} as zakat</button>
        {z.fitrPerPerson ? (
          <div className="mt-5 pt-4 border-t border-white/10">
            <p className="text-sm font-black">Zakat al-Fitr</p>
            <p className="text-[11px] text-white/50 mb-2">{usd(z.fitrPerPerson)} per person in your household, paid before the Eid prayer.</p>
            <div className="flex gap-2 items-center"><input type="number" min={1} value={people} onChange={e => setPeople(Math.max(1, Number(e.target.value) || 1))} className={`${field} max-w-[90px]`} /><span className="text-[12px] text-white/60 flex-1">people</span>
              <button onClick={() => onGive(fitr, 'Zakat al-Fitr')} className="px-4 py-2.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-black uppercase tracking-widest">Give {usd(fitr)}</button></div>
          </div>
        ) : null}
        <p className="text-[10px] text-white/35 mt-4">Scholars differ on jewelry, retirement accounts and debts. This follows a common majority view; ask your imam about your situation.</p>
      </div>
    </div>
  );
};

export default ZakatCalculator;
