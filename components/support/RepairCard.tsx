// components/support/RepairCard.tsx — the Fixer inside the Aria chat (services/support/repairs.ts).
// RepairOfferCard: Aria's offer with its dry run. The person picks a target if needed, reads exactly what
//   changes, and taps Fix it. Nothing changes before that tap.
// RepairHistory: repairs made on this ticket, each with Undo while the person may still undo it.
import React, { useState } from 'react';
import { Check, Loader2, RotateCcw, Wrench } from 'lucide-react';
import type { SupportClient } from '../../services/support/supportClient';
import type { RepairOffer, TicketRepairView, TicketView } from '../../services/support/supportTypes';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };

interface Props {
  client: SupportClient;
  ticketId: string;
  offer: RepairOffer;
  onTicket: (t: TicketView) => void;
  onError: (e: string) => void;
  /** After a repair applies: the chat asks "Did that fix it?". */
  onApplied?: () => void;
}

export function RepairOfferCard({ client, ticketId, offer, onTicket, onError, onApplied }: Props) {
  const [busy, setBusy] = useState<'' | 'pick' | 'apply' | 'no'>('');
  const p = offer.preview;
  const needsPick = !!p.targets?.length && !p.target;

  const refresh = async () => { const r = await client.ticket(ticketId); if (r.ok) onTicket(r.ticket); };
  const pick = async (target: string) => {
    setBusy('pick'); onError('');
    const r = await client.repairPreview(ticketId, offer.repairId, target || undefined);
    if (r.ok) onTicket(r.ticket); else onError(r.error);
    setBusy('');
  };
  const apply = async () => {
    setBusy('apply'); onError('');
    const r = await client.repairApply(ticketId, offer.repairId, p.changes, p.target);
    if (r.ok) { onTicket(r.ticket); onApplied?.(); }
    else { onError(r.error); await refresh(); } // a 409 carries a new dry run: show it before anything else
    setBusy('');
  };
  const no = async () => {
    setBusy('no');
    const r = await client.repairDismiss(ticketId);
    if (r.ok) onTicket(r.ticket); else onError(r.error);
    setBusy('');
  };

  return (
    <div className="ml-8 rounded-2xl p-3.5 space-y-2.5" style={glass} aria-label="Repair Aria can make">
      <p className="text-[12px] font-bold inline-flex items-center gap-1.5"><Wrench size={13} style={{ color: 'var(--pj-magenta)' }} /> {offer.title}</p>
      {needsPick ? (
        <div className="space-y-1.5">
          <p className="text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>In your Drive trash:</p>
          {p.targets!.map(t => (
            <button key={t.id} type="button" disabled={!!busy} onClick={() => pick(t.id)}
              className="w-full text-left rounded-xl px-3 py-2 text-[12px] disabled:opacity-50" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text)' }}>
              <span className="font-semibold block truncate">{t.label}</span>
              {t.detail && <span className="text-[10.5px]" style={{ color: 'var(--pj-text-faint)' }}>{t.detail}</span>}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p className="text-[11px] font-semibold" style={{ color: 'var(--pj-text-muted)' }}>What will change:</p>
          <ul className="space-y-1 text-[12px] leading-snug list-disc pl-4" style={{ color: 'var(--pj-text)' }}>
            {p.changes.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
          {p.target && p.targets && p.targets.length > 1 && (
            <button type="button" disabled={!!busy} onClick={() => pick('')} className="text-[11px] font-semibold underline disabled:opacity-50" style={{ color: 'var(--pj-text-muted)' }}>
              Pick something else
            </button>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2 pt-0.5">
        {!needsPick && (
          <button type="button" onClick={apply} disabled={!!busy} className="h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50" style={onBrand}>
            {busy === 'apply' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Fix it
          </button>
        )}
        <button type="button" onClick={no} disabled={!!busy} className="h-8 px-3 rounded-full text-[12px] font-semibold disabled:opacity-50" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text)' }}>
          No thanks
        </button>
        {busy === 'pick' && <Loader2 size={14} className="animate-spin self-center" style={{ color: 'var(--pj-text-faint)' }} />}
      </div>
      <p className="text-[10.5px] leading-snug" style={{ color: 'var(--pj-text-faint)' }}>Only your own account. You can undo it from this ticket for 30 days.</p>
    </div>
  );
}

export function RepairHistory({ client, ticketId, repairs, onTicket, onError }: { client: SupportClient; ticketId: string; repairs: TicketRepairView[]; onTicket: (t: TicketView) => void; onError: (e: string) => void }) {
  const [busy, setBusy] = useState('');
  const undo = async (rid: string) => {
    setBusy(rid); onError('');
    const r = await client.repairUndo(ticketId, rid);
    if (r.ok) onTicket(r.ticket); else onError(r.error);
    setBusy('');
  };
  return (
    <div className="ml-8 rounded-2xl p-3 space-y-2" style={glass} aria-label="Changes made on this ticket">
      <p className="text-[11px] font-semibold" style={{ color: 'var(--pj-text-muted)' }}>Changes made on this ticket</p>
      {repairs.map(r => (
        <div key={r.id} className="flex items-start gap-2 text-[12px]">
          <div className="flex-1 min-w-0">
            <p className={r.status === 'undone' ? 'line-through opacity-60' : ''}>{r.result}</p>
            <p className="text-[10.5px]" style={{ color: 'var(--pj-text-faint)' }}>
              {new Date(r.appliedAt).toLocaleDateString()} · {r.status === 'undone' ? `Undone${r.undoneBy === 'owner' ? ' by Plajah' : ''}` : 'Applied'}
            </p>
          </div>
          {r.canUndo && (
            <button type="button" onClick={() => undo(r.id)} disabled={!!busy} className="h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text)' }}>
              {busy === r.id ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />} Undo
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
