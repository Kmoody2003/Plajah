import React, { useState } from 'react';
import { X, Check, AlertTriangle, ArrowRightLeft, Calendar, RotateCcw } from 'lucide-react';
import type { BackstageMembership, BackstageTier } from '../../services/sanctuary/backstageTypes';
import {
  calculateBackstageSplit,
  formatWholeOrExactUsd,
  getSeatAvailability,
  resolveTierBillingPrice,
} from '../../services/sanctuary/backstagePricing';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  open: boolean;
  creatorName: string;
  membership: BackstageMembership;
  tiers: BackstageTier[];
  hasPlajahPlus: boolean;
  onClose: () => void;
  onChangePlan: (targetTierId: string, billingCycle: 'MONTHLY' | 'ANNUAL') => Promise<void>;
  onCancel: () => Promise<void>;
  onResume: () => Promise<void>;
}

const BackstageBillingModal: React.FC<Props> = ({
  open,
  creatorName,
  membership,
  tiers,
  hasPlajahPlus,
  onClose,
  onChangePlan,
  onCancel,
  onResume,
}) => {
  const [selectedTierId, setSelectedTierId] = useState(membership.tierId);
  const [selectedCycle, setSelectedCycle] = useState<'MONTHLY' | 'ANNUAL'>(membership.billingCycle || 'MONTHLY');
  const [confirmCancelStep, setConfirmCancelStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  if (!open) return null;

  const activeTiers = tiers.filter(t => t.isActive !== false && !t.archived);
  const currentTier = tiers.find(t => t.id === membership.tierId);
  const chosenTier = activeTiers.find(t => t.id === selectedTierId) || currentTier;

  const chosenHasAnnual = Boolean(chosenTier && (Number(chosenTier.price) || 0) > 0 && Number(chosenTier.annualPrice) > 0);
  const effectiveCycle: 'MONTHLY' | 'ANNUAL' = selectedCycle === 'ANNUAL' && chosenHasAnnual ? 'ANNUAL' : 'MONTHLY';
  const resolved = chosenTier ? resolveTierBillingPrice(chosenTier, effectiveCycle) : null;
  const split = resolved && resolved.amountDollars > 0
    ? calculateBackstageSplit(resolved.amountDollars, hasPlajahPlus, creatorName)
    : null;

  const isSamePlan = selectedTierId === membership.tierId && effectiveCycle === (membership.billingCycle || 'MONTHLY');
  const endDateLabel = membership.renewsAt
    ? new Date(membership.renewsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : 'the end of your billing period';

  const handleApplyChange = async () => {
    if (isSamePlan || !chosenTier) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onChangePlan(chosenTier.id, effectiveCycle);
      setNotice(`Updated to ${chosenTier.name} (${effectiveCycle === 'ANNUAL' ? 'Yearly' : 'Monthly'}).`);
    } catch (err: any) {
      setError(err?.message || 'Could not update membership right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    setBusy(true);
    setError('');
    try {
      await onCancel();
      setConfirmCancelStep(false);
      setNotice(
        membership.stripeSubscriptionId
          ? `Cancellation scheduled — you keep full access until ${endDateLabel}.`
          : 'Your free membership has been cancelled.',
      );
    } catch (err: any) {
      setError(err?.message || 'Could not cancel membership.');
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    setError('');
    try {
      await onResume();
      setNotice('Auto-renewal restored. Your membership stays active.');
    } catch (err: any) {
      setError(err?.message || 'Could not restore membership.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[520] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manage membership"
        onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-6 space-y-5"
        style={{
          background: BACKSTAGE_TOKENS.bg,
          border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
          boxShadow: BACKSTAGE_TOKENS.elev3,
          color: BACKSTAGE_TOKENS.text,
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
              Your membership
            </p>
            <h2 className="font-[family-name:var(--font-display)] font-bold text-2xl mt-0.5">
              {membership.tierName || 'Member'}
            </h2>
            <p className="text-sm mt-1" style={{ color: BACKSTAGE_TOKENS.muted }}>
              {membership.cancelAtPeriodEnd
                ? `Ends on ${endDateLabel} · access continues until then`
                : membership.renewsAt
                  ? `${membership.billingCycle === 'ANNUAL' ? 'Yearly' : 'Monthly'} · renews ${endDateLabel}`
                  : 'Free membership · always $0'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center"
            style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text }}
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl text-sm font-medium" style={{ background: 'var(--pj-danger-soft)', color: BACKSTAGE_TOKENS.danger }}>
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-2xl text-sm font-medium flex items-center gap-2" style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}>
            <Check size={16} /> <span>{notice}</span>
          </div>
        )}

        {/* Resume banner if cancelling at period end */}
        {membership.cancelAtPeriodEnd && membership.stripeSubscriptionId && (
          <div
            className="p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            style={{ background: 'var(--pj-warning-soft)', border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
          >
            <div className="text-sm">
              <p className="font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>Scheduled to cancel</p>
              <p className="text-xs" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                You still have full access until {endDateLabel}.
              </p>
            </div>
            <button
              onClick={handleResume}
              disabled={busy}
              className="min-h-[44px] px-4 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              style={{
                background: BACKSTAGE_TOKENS.bg,
                border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                color: BACKSTAGE_TOKENS.text,
              }}
            >
              <RotateCcw size={14} /> Keep membership
            </button>
          </div>
        )}

        {/* Upgrade / Downgrade / Switch billing */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-[0.14em] flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.faint }}>
              <ArrowRightLeft size={13} /> Change tier or billing
            </span>
          </div>

          <div className="space-y-2">
            {activeTiers.map(t => {
              const seats = getSeatAvailability(t);
              const selected = selectedTierId === t.id;
              const isCurrent = membership.tierId === t.id;
              const disabledTier = seats.soldOut && !isCurrent;
              return (
                <button
                  key={t.id}
                  type="button"
                  disabled={disabledTier}
                  onClick={() => {
                    setSelectedTierId(t.id);
                    if (!(Number(t.annualPrice) > 0)) setSelectedCycle('MONTHLY');
                  }}
                  className="w-full text-left p-3.5 rounded-2xl flex items-center justify-between gap-3 transition-all disabled:opacity-45"
                  style={{
                    background: selected ? BACKSTAGE_TOKENS.glass2 : BACKSTAGE_TOKENS.surface,
                    border: selected
                      ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
                      : `1px solid ${BACKSTAGE_TOKENS.border}`,
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: t.color || BACKSTAGE_TOKENS.magenta }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <span className="truncate">{t.name}</span>
                        {isCurrent && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass3, color: BACKSTAGE_TOKENS.muted }}>
                            Current
                          </span>
                        )}
                      </div>
                      <p className="text-xs truncate" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        {seats.limited ? seats.label : t.description || 'Members-only access'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-[family-name:var(--font-display)] font-bold text-base tabular-nums">
                      {t.price > 0 ? `${formatWholeOrExactUsd(t.price)}/mo` : 'Free'}
                    </div>
                    {Number(t.annualPrice) > 0 && (
                      <div className="text-[11px]" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        or {formatWholeOrExactUsd(Number(t.annualPrice))}/yr
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Monthly / Yearly switcher — ONLY shown if creator set an exact annualPrice on chosen tier */}
          {chosenHasAnnual && chosenTier && (
            <div
              className="flex items-center justify-between gap-2 p-1.5 rounded-full"
              style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            >
              <button
                type="button"
                onClick={() => setSelectedCycle('MONTHLY')}
                className="flex-1 min-h-[40px] rounded-full text-sm font-semibold transition-all"
                style={
                  effectiveCycle === 'MONTHLY'
                    ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                    : { color: BACKSTAGE_TOKENS.muted }
                }
              >
                Monthly · {formatWholeOrExactUsd(chosenTier.price)}/mo
              </button>
              <button
                type="button"
                onClick={() => setSelectedCycle('ANNUAL')}
                className="flex-1 min-h-[40px] rounded-full text-sm font-semibold transition-all"
                style={
                  effectiveCycle === 'ANNUAL'
                    ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                    : { color: BACKSTAGE_TOKENS.muted }
                }
              >
                Yearly · {formatWholeOrExactUsd(Number(chosenTier.annualPrice))}/yr
              </button>
            </div>
          )}

          {split && (
            <p className="text-xs leading-relaxed px-3 py-2.5 rounded-xl" style={{ background: BACKSTAGE_TOKENS.glass1, color: BACKSTAGE_TOKENS.muted }}>
              {split.summaryLine}
            </p>
          )}

          {!isSamePlan && (
            <button
              data-keep-dark="true"
              onClick={handleApplyChange}
              disabled={busy}
              className="w-full min-h-[48px] rounded-full text-[15px] font-bold transition-all disabled:opacity-45"
              style={{
                background: BACKSTAGE_TOKENS.gradBrand,
                color: '#FFFFFF',
                boxShadow: BACKSTAGE_TOKENS.glowBrand,
              }}
            >
              {busy
                ? 'Updating plan…'
                : `Confirm switch to ${chosenTier?.name} (${effectiveCycle === 'ANNUAL' ? 'Yearly' : 'Monthly'})`}
            </button>
          )}
        </div>

        {/* 2-tap Cancel */}
        {!membership.cancelAtPeriodEnd && (
          <div className="pt-4 border-t space-y-3" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
            {!confirmCancelStep ? (
              <button
                type="button"
                onClick={() => setConfirmCancelStep(true)}
                className="w-full min-h-[44px] rounded-full text-sm font-semibold transition-colors"
                style={{
                  background: 'transparent',
                  border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                  color: BACKSTAGE_TOKENS.danger,
                }}
              >
                Cancel membership
              </button>
            ) : (
              <div
                className="p-4 rounded-2xl space-y-3"
                style={{ background: 'var(--pj-danger-soft)', border: `1px solid ${BACKSTAGE_TOKENS.danger}` }}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={18} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.danger }} />
                  <div className="text-sm">
                    <p className="font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>
                      Confirm cancellation?
                    </p>
                    <p className="text-xs mt-1 leading-relaxed flex items-center gap-1" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                      <Calendar size={12} className="shrink-0" />
                      {membership.stripeSubscriptionId
                        ? `You won't be billed again. Your access stays open through ${endDateLabel}.`
                        : 'Your free membership ends immediately and you can rejoin any time.'}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmCancelStep(false)}
                    className="flex-1 min-h-[44px] rounded-full text-sm font-semibold"
                    style={{
                      background: BACKSTAGE_TOKENS.bg,
                      border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                      color: BACKSTAGE_TOKENS.text,
                    }}
                  >
                    Keep it
                  </button>
                  <button
                    type="button"
                    data-keep-dark="true"
                    disabled={busy}
                    onClick={handleConfirmCancel}
                    className="flex-1 min-h-[44px] rounded-full text-sm font-bold text-white disabled:opacity-45"
                    style={{ background: BACKSTAGE_TOKENS.danger }}
                  >
                    {busy ? 'Cancelling…' : 'Confirm cancel'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BackstageBillingModal;
