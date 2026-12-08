import React from 'react';
import { Check, MessageSquare, Shield } from 'lucide-react';
import type { BackstageMembership, BackstageTier } from '../../services/sanctuary/backstageTypes';
import {
  formatWholeOrExactUsd,
  getSeatAvailability,
  resolveTierBillingPrice,
} from '../../services/sanctuary/backstagePricing';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  tier: BackstageTier;
  billingCycle?: 'MONTHLY' | 'ANNUAL';
  membership: BackstageMembership | null;
  anyActiveMembership?: BackstageMembership | null;
  featured?: boolean;
  isLoading?: boolean;
  payoutsReady?: boolean;
  onJoin: (tier: BackstageTier, billingCycle: 'MONTHLY' | 'ANNUAL') => void;
  onManage: (membership: BackstageMembership) => void;
}

const SanctuaryTierCard: React.FC<Props> = ({
  tier,
  billingCycle = 'MONTHLY',
  membership,
  anyActiveMembership,
  featured,
  isLoading,
  payoutsReady = true,
  onJoin,
  onManage,
}) => {
  const isMemberOfThisTier = !!membership && membership.tierId === tier.id;
  const isFree = (Number(tier.price) || 0) <= 0;
  const seats = getSeatAvailability(tier);

  const hasAnnual = !isFree && Number(tier.annualPrice) > 0;
  const effectiveCycle: 'MONTHLY' | 'ANNUAL' = billingCycle === 'ANNUAL' && hasAnnual ? 'ANNUAL' : 'MONTHLY';
  const resolved = resolveTierBillingPrice(tier, effectiveCycle);
  const annualInfo = hasAnnual ? resolveTierBillingPrice(tier, 'ANNUAL') : null;

  const isUpgradeOrSwitch = !!anyActiveMembership && !isMemberOfThisTier;
  const paidBlocked = !isFree && !payoutsReady;
  const disabled = isLoading || (seats.soldOut && !isMemberOfThisTier) || paidBlocked;

  const tagLabel = seats.limited
    ? seats.label
    : featured
      ? 'Most joined'
      : tier.freeTrialDays && tier.freeTrialDays > 0 && !isFree
        ? `${tier.freeTrialDays}-day free trial`
        : null;

  const ctaText = isMemberOfThisTier
    ? 'Manage membership'
    : seats.soldOut
      ? 'Sold out'
      : paidBlocked
        ? 'Payouts pending'
        : isFree
          ? 'Join free'
          : isUpgradeOrSwitch
            ? `Switch to ${tier.name}`
            : `Join ${tier.name}`;

  const usePrimaryGradient = Boolean(featured && !isMemberOfThisTier && !disabled);

  return (
    <article
      className="relative rounded-[24px] p-6 flex flex-col gap-4 transition-all"
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: featured && !isMemberOfThisTier
          ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
          : isMemberOfThisTier
            ? `1.5px solid ${tier.color || BACKSTAGE_TOKENS.magenta}`
            : `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
      }}
    >
      {/* Top row: tier dot + badge pill */}
      <div className="flex items-center justify-between min-h-[26px] gap-2">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: isFree ? BACKSTAGE_TOKENS.faint : tier.color || BACKSTAGE_TOKENS.magenta }}
        />
        {isMemberOfThisTier ? (
          <span
            className="text-[11px] font-bold px-2.5 py-1 rounded-full"
            style={{
              background: 'var(--pj-success-soft)',
              color: BACKSTAGE_TOKENS.success,
            }}
          >
            Your tier
          </span>
        ) : tagLabel ? (
          <span
            className="text-[11px] font-bold px-2.5 py-1 rounded-full truncate"
            style={{
              background: seats.soldOut ? 'var(--pj-danger-soft)' : BACKSTAGE_TOKENS.glass2,
              color: seats.soldOut ? BACKSTAGE_TOKENS.danger : BACKSTAGE_TOKENS.text,
            }}
          >
            {tagLabel}
          </span>
        ) : null}
      </div>

      {/* Name + price */}
      <div className="flex flex-col gap-1">
        <h3
          className="font-[family-name:var(--font-display)] font-semibold text-xl leading-snug"
          style={{ color: BACKSTAGE_TOKENS.text }}
        >
          {tier.name}
        </h3>

        <div className="flex items-baseline gap-1">
          <span
            className="font-[family-name:var(--font-display)] font-bold text-[34px] leading-tight tabular-nums"
            style={{ color: BACKSTAGE_TOKENS.text }}
          >
            {isFree ? '$0' : formatWholeOrExactUsd(resolved.amountDollars)}
          </span>
          {!isFree && (
            <span className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>
              /{effectiveCycle === 'ANNUAL' ? 'year' : 'month'}
            </span>
          )}
        </div>

        <p className="text-[13px] min-h-[20px]" style={{ color: BACKSTAGE_TOKENS.faint }}>
          {isFree ? (
            'Always free'
          ) : effectiveCycle === 'ANNUAL' && annualInfo?.valid ? (
            <>
              {formatWholeOrExactUsd(annualInfo.equivalentMonthly)}/mo billed yearly
              {annualInfo.annualSavingsPct > 0 ? ` · save ${annualInfo.annualSavingsPct}%` : ''}
            </>
          ) : hasAnnual && annualInfo?.valid ? (
            <>or {formatWholeOrExactUsd(annualInfo.amountDollars)} a year</>
          ) : (
            'Billed monthly · cancel any time'
          )}
        </p>
      </div>

      {/* Description */}
      {tier.description && (
        <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.text2 }}>
          {tier.description}
        </p>
      )}

      {/* Perks */}
      <ul className="space-y-2.5 flex-1 m-0 p-0 list-none">
        {(tier.benefits || []).filter(b => b.trim()).map((benefit, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
            <Check size={16} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.success }} />
            <span>{benefit}</span>
          </li>
        ))}
        {tier.hasPrivateChat && (
          <li className="flex items-start gap-2.5 text-sm leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
            <MessageSquare size={15} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.success }} />
            <span>Private tier lounge room</span>
          </li>
        )}
        {tier.hasMemberBadge && !isFree && (
          <li className="flex items-start gap-2.5 text-sm leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
            <Shield size={15} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.success }} />
            <span>Member badge in comments & lounge</span>
          </li>
        )}
      </ul>

      {/* Action button (>=44px touch target) */}
      {isMemberOfThisTier && membership ? (
        <div className="space-y-1.5 pt-1">
          <button
            onClick={() => onManage(membership)}
            className="w-full min-h-[48px] px-5 rounded-full text-[15px] font-semibold transition-all"
            style={{
              background: BACKSTAGE_TOKENS.glass2,
              border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
              color: BACKSTAGE_TOKENS.text,
            }}
          >
            Manage membership
          </button>
          {membership.cancelAtPeriodEnd && membership.renewsAt > 0 && (
            <p className="text-center text-xs" style={{ color: BACKSTAGE_TOKENS.warning }}>
              Cancels {new Date(membership.renewsAt).toLocaleDateString()}
            </p>
          )}
        </div>
      ) : (
        <button
          data-keep-dark={usePrimaryGradient ? 'true' : undefined}
          onClick={() => onJoin(tier, effectiveCycle)}
          disabled={disabled}
          className="w-full min-h-[48px] px-5 rounded-full text-[15px] font-bold transition-all active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed"
          style={
            usePrimaryGradient
              ? {
                  background: BACKSTAGE_TOKENS.gradBrand,
                  color: '#FFFFFF',
                  boxShadow: BACKSTAGE_TOKENS.glowBrand,
                }
              : {
                  background: 'transparent',
                  border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                  color: BACKSTAGE_TOKENS.text,
                }
          }
        >
          {isLoading ? 'Opening…' : ctaText}
        </button>
      )}
    </article>
  );
};

export default SanctuaryTierCard;
