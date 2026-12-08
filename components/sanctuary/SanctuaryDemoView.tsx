import React, { useState } from 'react';
import { ChevronLeft, Check, Heart, Lock, Shield } from 'lucide-react';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';
import SanctuaryCampaignBanner from './SanctuaryCampaignBanner';
import BackstagePollCard from './BackstagePollCard';
import DemoRibbon from '../DemoRibbon';
import { DEMO_SANCTUARY, DEMO_SANCTUARY_TIERS, DEMO_SANCTUARY_POSTS } from '../../data/demoShowcase';
import { calculateBackstageSplit } from '../../services/sanctuary/backstagePricing';
import type { BackstagePoll } from '../../services/sanctuary/backstageTypes';

const DEMO_POLL: BackstagePoll = {
  question: 'Which song opens the album?',
  options: [
    { id: 'gh', label: 'Golden Hour', votes: 308 },
    { id: 'nb', label: 'Northbound', votes: 199 },
    { id: 'pm', label: 'Paper Moons', votes: 135 },
  ],
  voterChoices: {},
  allowPublicVote: true,
};

const SanctuaryDemoView: React.FC<{ onBack?: () => void; onCreate: () => void }> = ({ onBack, onCreate }) => {
  const s = DEMO_SANCTUARY;
  const [billing, setBilling] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [notice, setNotice] = useState('');
  const showDemoNotice = () =>
    setNotice('This is an interactive preview. Launch your own Backstage to accept direct-to-creator memberships and unlocks.');

  const featuredTier = DEMO_SANCTUARY_TIERS[1] || DEMO_SANCTUARY_TIERS[0];
  const sampleSplit = calculateBackstageSplit(featuredTier?.price || 15, false, s.ownerName || 'the creator');

  return (
    <div
      className="h-full overflow-y-auto scrollbar-hide"
      style={{ background: BACKSTAGE_TOKENS.bg, color: BACKSTAGE_TOKENS.text }}
    >
      <DemoRibbon label="Backstage" accent="#D40055" ctaText="Create your Backstage" onCreate={onCreate} />

      <div className="relative">
        <div
          className="h-44 sm:h-56 relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.3), rgba(212,0,85,0.22))' }}
        >
          {s.bannerUrl && <img src={s.bannerUrl} className="absolute inset-0 w-full h-full object-cover opacity-50" alt="" />}
          {onBack && (
            <button
              type="button"
              data-keep-dark="true"
              onClick={onBack}
              className="absolute top-4 left-4 min-h-[40px] px-4 rounded-full bg-black/55 backdrop-blur-md text-white inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <ChevronLeft size={15} /> Back
            </button>
          )}
        </div>

        <div className="max-w-5xl mx-auto px-4 sm:px-8 pb-16 space-y-10">
          {/* Identity */}
          <div className="flex flex-col sm:flex-row sm:items-end gap-4 -mt-12 relative">
            <div
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden shrink-0 shadow-lg"
              style={{ border: `4px solid ${BACKSTAGE_TOKENS.bg}` }}
            >
              <img src={s.avatarUrl} className="w-full h-full object-cover" alt={s.name} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                Backstage · Demo
              </span>
              <h1 className="font-[family-name:var(--font-display)] font-bold text-3xl sm:text-4xl truncate">
                {s.name}
              </h1>
              <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>
                {s.memberCount.toLocaleString()} members · {DEMO_SANCTUARY_TIERS.length} tiers
              </p>
            </div>
          </div>

          {s.tagline && (
            <p className="text-base leading-relaxed max-w-2xl -mt-5" style={{ color: BACKSTAGE_TOKENS.text2 }}>
              {s.tagline}
            </p>
          )}

          {notice && (
            <div
              className="p-4 rounded-2xl text-sm flex items-center justify-between gap-3"
              style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}` }}
            >
              <span>{notice}</span>
              <button type="button" onClick={onCreate} className="text-xs font-bold underline shrink-0">
                Create yours
              </button>
            </div>
          )}

          {/* Tiers */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                  Choose your seat
                </span>
                <h2 className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-3xl mt-0.5">
                  Memberships
                </h2>
              </div>
              <div
                className="inline-flex p-1 rounded-full"
                style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
              >
                {(['MONTHLY', 'ANNUAL'] as const).map(cycle => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBilling(cycle)}
                    className="min-h-[36px] px-4 rounded-full text-xs font-semibold"
                    style={
                      billing === cycle
                        ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                        : { color: BACKSTAGE_TOKENS.muted }
                    }
                  >
                    {cycle === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
              {DEMO_SANCTUARY_TIERS.map((t, idx) => {
                const isFeatured = idx === 1;
                const priceShown = billing === 'ANNUAL' && t.annualPrice ? t.annualPrice : t.price;
                return (
                  <article
                    key={t.id}
                    className="rounded-[24px] p-6 flex flex-col gap-4"
                    style={{
                      background: BACKSTAGE_TOKENS.surface,
                      border: isFeatured
                        ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
                        : `1px solid ${BACKSTAGE_TOKENS.border}`,
                      boxShadow: BACKSTAGE_TOKENS.elev2,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: t.color }} />
                      {isFeatured && (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass2 }}>
                          Most joined
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="font-[family-name:var(--font-display)] font-semibold text-xl">{t.name}</h3>
                      <div className="flex items-baseline gap-1 mt-1">
                        <span className="font-[family-name:var(--font-display)] font-bold text-3xl tabular-nums">${priceShown}</span>
                        <span className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>/{billing === 'ANNUAL' && t.annualPrice ? 'year' : 'month'}</span>
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>{t.description}</p>
                    <ul className="space-y-2 flex-1 m-0 p-0 list-none">
                      {t.benefits.slice(0, 4).map((b, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          <Check size={15} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.success }} />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      data-keep-dark={isFeatured ? 'true' : undefined}
                      onClick={showDemoNotice}
                      className="w-full min-h-[46px] rounded-full text-sm font-bold"
                      style={
                        isFeatured
                          ? { background: BACKSTAGE_TOKENS.gradBrand, color: '#FFFFFF', boxShadow: BACKSTAGE_TOKENS.glowBrand }
                          : { border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                      }
                    >
                      Join {t.name}
                    </button>
                  </article>
                );
              })}
            </div>

            <div className="p-4 rounded-2xl flex items-start gap-3 text-sm" style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}>
              <Shield size={18} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.text }} />
              <p className="m-0 leading-relaxed">
                <strong style={{ color: BACKSTAGE_TOKENS.text }}>Paid straight to the creator.</strong> {sampleSplit.summaryLine}. Cancel any time in two taps.
              </p>
            </div>
          </section>

          {/* Interactive poll + posts preview */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <article
              className="rounded-[24px] p-5"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
            >
              <BackstagePollCard postId="demo-poll" poll={DEMO_POLL} canVote isDemo />
            </article>

            <div className="space-y-4">
              {DEMO_SANCTUARY_POSTS.slice(0, 2).map(p => {
                const open = p.accessType === 'FREE';
                return (
                  <article
                    key={p.id}
                    className="rounded-[24px] p-5 space-y-2.5"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
                  >
                    <div className="flex items-center justify-between text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                      <span className="font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>{p.authorName}</span>
                      <span>{open ? 'Public' : 'Members only'}</span>
                    </div>
                    {open ? (
                      <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.text2 }}>{p.content}</p>
                    ) : (
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-sm inline-flex items-center gap-2" style={{ color: BACKSTAGE_TOKENS.muted }}>
                          <Lock size={14} /> Locked for members
                        </span>
                        <button
                          type="button"
                          onClick={showDemoNotice}
                          className="min-h-[38px] px-4 rounded-full text-xs font-semibold"
                          style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                        >
                          See options
                        </button>
                      </div>
                    )}
                    <div className="text-xs inline-flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.faint }}>
                      <Heart size={13} /> {p.likes?.length || 0}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {s.campaign && (
            <SanctuaryCampaignBanner sanctuary={s} isOwner={false} onContribute={async () => showDemoNotice()} onSave={async () => {}} />
          )}

          {/* Create CTA */}
          <div
            className="rounded-[28px] p-7 text-center space-y-3"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
          >
            <h3 className="font-[family-name:var(--font-display)] font-bold text-2xl">Launch your own Backstage</h3>
            <p className="text-sm max-w-md mx-auto leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
              Set tiers, publish gated drops and polls, and settle memberships directly to your Stripe account.
            </p>
            <button
              type="button"
              onClick={onCreate}
              className="min-h-[46px] px-7 rounded-full text-sm font-bold"
              style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
            >
              Create your Backstage
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SanctuaryDemoView;
