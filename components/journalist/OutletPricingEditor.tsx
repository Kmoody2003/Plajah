import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, Surface } from '../ui';
import { formatCents, getOutletMembership, saveOutletTiers, type OutletMembershipView } from '../../services/journalist/outletClient';
import { MAX_TIERS, MAX_TRIAL_DAYS } from '../../services/journalist/paywallCore';
import { saleBreakdown } from '../../services/payments/saleFees';

interface Row { id?: string; name: string; monthly: string; annual: string; trialDays: string; perks: string }

const toRow = (t: OutletMembershipView['tiers'][number]): Row => ({
  id: t.id, name: t.name, monthly: (t.monthlyCents / 100).toFixed(2), annual: t.annualCents ? (t.annualCents / 100).toFixed(2) : '', trialDays: String(t.trialDays || 0), perks: t.perks.join('\n'),
});
const dollarsToCents = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };

/** The outlet sets its own membership prices. Saved by the server, which validates them; readers pay the outlet directly. */
export const OutletPricingEditor: React.FC<{ publicationId: string; outletName: string }> = ({ publicationId, outletName }) => {
  const [view, setView] = useState<OutletMembershipView | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [problems, setProblems] = useState<Array<{ tier: number; field: string; message: string }>>([]);

  const load = () => getOutletMembership(publicationId).then(v => { setView(v); setRows(v?.tiers.map(toRow) || []); });
  useEffect(() => { setMsg(null); setProblems([]); void load(); }, [publicationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The split preview uses the fee the server will charge: 0% when the outlet already shows a waived fee.
  const feeWaived = !!view?.tiers[0] && view.tiers[0].monthlySplit.feePct === 0;
  const set = (i: number, patch: Partial<Row>) => setRows(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const save = async () => {
    setSaving(true); setMsg(null); setProblems([]);
    const r = await saveOutletTiers(publicationId, rows.map(r => ({
      id: r.id, name: r.name, monthlyCents: dollarsToCents(r.monthly), annualCents: r.annual.trim() ? dollarsToCents(r.annual) : undefined,
      trialDays: Number(r.trialDays) || 0, perks: r.perks.split('\n').map(s => s.trim()).filter(Boolean),
    })));
    setSaving(false);
    if (r.ok) { setMsg({ ok: true, text: 'Prices saved. New members pay these prices; current members keep theirs until they change tier.' }); void load(); }
    else { setMsg({ ok: false, text: r.error || 'Could not save' }); setProblems(r.problems || []); }
  };
  const problemFor = (i: number, f: string) => problems.find(p => p.tier === i && p.field === f)?.message;

  if (view && !view.canManage) return <p className="text-xs opacity-70">Only the outlet owner or its org staff can set membership prices.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs opacity-80">Set up to {MAX_TIERS} tiers. Readers pay {outletName} directly through Stripe; Plajah never holds the money. Plajah's fee is 5% (0% with Plajah+), plus card processing.</p>
      {view && !view.ready && view.tiers.length > 0 && <p className="text-xs" style={{ color: '#FF8C00' }}>Memberships are paused until payouts are set up for this outlet (org finance settings, or your own payout account).</p>}
      {rows.map((r, i) => {
        const m = dollarsToCents(r.monthly);
        const fees = m ? saleBreakdown(m, feeWaived) : null;
        return (
          <Surface key={r.id || `new${i}`} level={2} className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2 items-end">
              <Input label="Tier name" value={r.name} onChange={e => set(i, { name: e.target.value })} className="flex-1 min-w-[160px]" error={problemFor(i, 'name')} />
              <Input label="Monthly ($)" inputMode="decimal" value={r.monthly} onChange={e => set(i, { monthly: e.target.value })} className="w-28" error={problemFor(i, 'monthlyCents')} />
              <Input label="Yearly ($, optional)" inputMode="decimal" value={r.annual} onChange={e => set(i, { annual: e.target.value })} className="w-36" error={problemFor(i, 'annualCents')} />
              <Input label={`Free trial (0–${MAX_TRIAL_DAYS} days)`} inputMode="numeric" value={r.trialDays} onChange={e => set(i, { trialDays: e.target.value })} className="w-40" error={problemFor(i, 'trialDays')} />
              <Button size="sm" variant="danger-quiet" iconOnly aria-label={`Remove tier ${r.name || i + 1}`} onClick={() => setRows(rs => rs.filter((_, k) => k !== i))}><Trash2 /></Button>
            </div>
            <label className="flex flex-col gap-1 text-sm">What members get (one per line)
              <textarea className="pj-input" rows={2} value={r.perks} onChange={e => set(i, { perks: e.target.value })} placeholder={'Every members-only story\nThe weekly newsletter'} />
            </label>
            {fees && <p className="text-[11px] opacity-70">On {formatCents(m)} a month: {outletName} gets {formatCents(fees.sellerCents)} · Plajah {formatCents(fees.platformFeeCents)} · card processing {formatCents(fees.processingCents)}</p>}
          </Surface>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {rows.length < MAX_TIERS && <Button variant="secondary" icon={<Plus />} onClick={() => setRows(rs => [...rs, { name: rs.length ? '' : 'Member', monthly: '', annual: '', trialDays: '0', perks: '' }])}>Add tier</Button>}
        <Button variant="primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save prices'}</Button>
      </div>
      {msg && <p role="status" className="text-xs" style={{ color: msg.ok ? '#06D6A0' : '#FF5C6C' }}>{msg.text}</p>}
    </div>
  );
};

export default OutletPricingEditor;
