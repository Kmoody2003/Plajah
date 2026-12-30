import React, { useEffect, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { Button } from '../ui';
import { cancelOutletMembership, formatCents, getOutletMembership, joinOutlet, resumeOutletMembership, type OutletMembershipView, type TierSplit } from '../../services/journalist/outletClient';

interface Props {
  publicationId: string | null;
  /** The free preview the server sent (first paragraphs). */
  preview?: string;
  reason?: 'SIGNED_OUT' | 'NOT_MEMBER' | 'MEMBERSHIP_ENDED';
  signedIn: boolean;
  onSignIn?: () => void;
  /** On the outlet's own website rather than in place of a story. */
  page?: boolean;
}

/** Where every dollar of a membership goes. Shown before anyone pays (honest pricing). */
export const SplitLine: React.FC<{ split: TierSplit; outletName: string }> = ({ split, outletName }) => (
  <p className="text-[11px] opacity-70">
    {outletName} gets {formatCents(split.outletCents)} · Plajah {split.feePct ? `${formatCents(split.plajahFeeCents)} (${split.feePct}%)` : '$0 (fee waived)'} · card processing {formatCents(split.processingCents)}
  </p>
);

/** Shown in place of a members-only story's body: the preview, then the outlet's own tiers and prices. */
export const OutletJoinCard: React.FC<Props> = ({ publicationId, preview, reason, signedIn, onSignIn, page }) => {
  const [view, setView] = useState<OutletMembershipView | null | 'loading'>('loading');
  const [cycle, setCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    if (!publicationId) { setView(null); return; }
    getOutletMembership(publicationId).then(v => { if (live) setView(v); }).catch(() => { if (live) setView(null); });
    return () => { live = false; };
  }, [publicationId, signedIn]);

  const join = async (tierId: string) => {
    if (!publicationId) return;
    setBusy(tierId); setError('');
    const r = await joinOutlet(publicationId, tierId, cycle, `${window.location.pathname}${window.location.search}`.slice(0, 300));
    if (!r.ok) { setError(r.error || 'Could not start checkout'); setBusy(''); }
  };

  const v = view === 'loading' ? null : view;
  const anyAnnual = !!v?.tiers.some(t => t.annualCents);
  return (
    <section aria-label={page ? 'Membership' : 'Members-only story'} className="flex flex-col gap-5">
      {preview && (
        <div className="relative">
          {preview.split(/\n{2,}/).map((p, i) => <p key={i} className="text-lg leading-relaxed opacity-80 mb-4 whitespace-pre-wrap">{p}</p>)}
          <div aria-hidden className="absolute inset-x-0 bottom-0 h-16" style={{ background: 'linear-gradient(transparent, var(--pj-bg, #020202))' }} />
        </div>
      )}
      <div className="rounded-2xl p-5 flex flex-col gap-4" style={{ border: '1px solid var(--pj-border, rgba(255,255,255,.12))', background: 'var(--pj-glass-2, rgba(255,255,255,.04))' }}>
        {page ? <h2 className="text-3xl font-bold">Become a member</h2> : <p className="font-black uppercase tracking-widest text-xs flex items-center gap-2"><Lock size={13} /> Members-only story</p>}
        {view === 'loading' && <Loader2 className="animate-spin opacity-60" />}
        {view !== 'loading' && (!v || !v.tiers.length) && <p className="text-sm opacity-80">This story is for the outlet's members. The outlet has not opened memberships yet.</p>}
        {v && v.tiers.length > 0 && (
          <>
            <p className="text-sm">{reason === 'MEMBERSHIP_ENDED' ? `Your ${v.name} membership has ended. Rejoin to keep reading.` : page ? `Members of ${v.name} read every story.` : `Become a member of ${v.name} to read the whole story.`} Your money goes straight to {v.name}.</p>
            {anyAnnual && (
              <div className="flex gap-2 text-xs" role="radiogroup" aria-label="Billing">
                {(['MONTHLY', 'ANNUAL'] as const).map(c => (
                  <button key={c} type="button" role="radio" aria-checked={cycle === c} className={`pj-chip ${cycle === c ? 'pj-chip--selected' : ''}`} onClick={() => setCycle(c)}>{c === 'MONTHLY' ? 'Monthly' : 'Yearly'}</button>
                ))}
              </div>
            )}
            <ul className="grid gap-3 sm:grid-cols-2">
              {v.tiers.map(t => {
                const annual = cycle === 'ANNUAL' && t.annualCents && t.annualSplit;
                const split = annual ? t.annualSplit! : t.monthlySplit;
                const unavailable = cycle === 'ANNUAL' && !t.annualCents;
                return (
                  <li key={t.id} className="rounded-xl p-4 flex flex-col gap-2" style={{ border: '1px solid var(--pj-border, rgba(255,255,255,.12))' }}>
                    <p className="font-bold">{t.name}</p>
                    <p className="text-2xl font-black">{unavailable ? '—' : formatCents(split.priceCents)}<span className="text-xs font-normal opacity-70">{unavailable ? ' yearly not offered' : annual ? ' / year' : ' / month'}</span></p>
                    {t.trialDays > 0 && <p className="text-xs opacity-80">{t.trialDays}-day free trial for new members</p>}
                    {t.perks.length > 0 && <ul className="text-xs opacity-80 list-disc pl-4">{t.perks.map(p => <li key={p}>{p}</li>)}</ul>}
                    {!unavailable && <SplitLine split={split} outletName={v.name} />}
                    {signedIn
                      ? <Button size="sm" onClick={() => join(t.id)} disabled={!v.ready || unavailable || !!busy}>{busy === t.id ? 'Opening checkout…' : 'Become a member'}</Button>
                      : onSignIn ? <Button size="sm" onClick={onSignIn}>Sign in to join</Button> : <p className="text-xs opacity-80">Sign in to become a member.</p>}
                  </li>
                );
              })}
            </ul>
            {!v.ready && <p className="text-xs opacity-70">Memberships are paused until this outlet finishes setting up payouts.</p>}
            <p className="text-[11px] opacity-60">Cancel any time from the story page or your account. You keep access until the end of the period you paid for.</p>
          </>
        )}
        {error && <p className="text-sm" style={{ color: '#FF5C6C' }}>{error}</p>}
      </div>
    </section>
  );
};

/** For members: their membership, with cancel / resume in two taps (button, then confirm). */
export const OutletMembershipBadge: React.FC<{ publicationId: string }> = ({ publicationId }) => {
  const [view, setView] = useState<OutletMembershipView | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => getOutletMembership(publicationId).then(setView).catch(() => undefined);
  useEffect(() => { void load(); }, [publicationId]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = view?.mine;
  if (!mine || !mine.active) return null;
  const until = mine.renewsAt ? new Date(mine.renewsAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  return (
    <div className="text-xs flex flex-wrap items-center gap-2 opacity-80 mb-4">
      <span>{view!.name} member · {mine.tierName}{mine.cancelAtPeriodEnd ? ` · ends ${until}` : until ? ` · renews ${until}` : ''}</span>
      {!mine.cancelAtPeriodEnd && !confirm && <button type="button" className="underline" onClick={() => setConfirm(true)}>Cancel membership</button>}
      {confirm && (
        <span className="flex items-center gap-2">
          Cancel? You keep access until {until || 'the end of the period'}.
          <button type="button" className="underline font-bold" onClick={async () => { const r = await cancelOutletMembership(publicationId); setConfirm(false); setMsg(r.ok ? 'Cancelled.' : r.error || 'Could not cancel'); void load(); }}>Yes, cancel</button>
          <button type="button" className="underline" onClick={() => setConfirm(false)}>Keep it</button>
        </span>
      )}
      {mine.cancelAtPeriodEnd && <button type="button" className="underline" onClick={async () => { const r = await resumeOutletMembership(publicationId); setMsg(r.ok ? 'Membership resumed.' : r.error || 'Could not resume'); void load(); }}>Keep my membership</button>}
      {msg && <span role="status">{msg}</span>}
    </div>
  );
};
