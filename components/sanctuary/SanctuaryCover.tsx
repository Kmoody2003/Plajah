import React, { useState } from 'react';
import {
  ChevronLeft, Check, Heart, Settings, Share2, Lock, Shield,
} from 'lucide-react';
import { UserProfile } from '../../types';
import type { BackstageMembership, BackstageSanctuary } from '../../services/sanctuary/backstageTypes';
import { BACKSTAGE_TOKENS, SANCTUARY_THEME } from './SanctuaryIdentity';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

interface Props {
  sanctuary: BackstageSanctuary | null;
  creatorProfile?: UserProfile;
  creatorId: string;
  sanctuaryName: string;
  memberCount: number;
  postCount?: number;
  tierCount: number;
  monthlyTotal: number | null;
  isOwner?: boolean;
  membership: BackstageMembership | null;
  following: boolean;
  followBusy: boolean;
  onFollow: () => void;
  onJoinClick: () => void;
  onManageMembership: () => void;
  onOwnerConsole: () => void;
  onBack?: () => void;
}

const SanctuaryCover: React.FC<Props> = ({
  sanctuary,
  creatorProfile,
  creatorId,
  sanctuaryName,
  memberCount,
  postCount = 0,
  tierCount,
  monthlyTotal,
  isOwner,
  membership,
  following,
  followBusy,
  onFollow,
  onJoinClick,
  onManageMembership,
  onOwnerConsole,
  onBack,
}) => {
  const [copied, setCopied] = useState(false);
  const cover = sanctuary?.coverUrl || sanctuary?.bannerUrl;
  const avatar =
    sanctuary?.avatarUrl ||
    creatorProfile?.photoURL ||
    `https://api.dicebear.com/7.x/avataaars/svg?seed=${creatorId}`;
  const displayName = creatorProfile?.displayName || sanctuary?.ownerName || sanctuaryName;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || '')
    .join('') || 'B';
  const category = sanctuary?.category || 'Creator';

  const handleShare = async () => {
    const url = `${window.location.origin}/?sanctuary=${encodeURIComponent(creatorId)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: sanctuaryName, url });
      } else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="relative">
      {/* Top breadcrumb bar */}
      <div
        className="flex items-center justify-between px-4 sm:px-8 h-14 border-b"
        style={{ borderColor: BACKSTAGE_TOKENS.border, background: BACKSTAGE_TOKENS.bg }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              aria-label="Back"
              className="min-w-[44px] min-h-[44px] -ml-2 inline-flex items-center justify-center rounded-full transition-colors"
              style={{ color: BACKSTAGE_TOKENS.text }}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <span
            className="font-[family-name:var(--font-display)] font-extrabold text-base tracking-tight shrink-0"
            style={{ color: BACKSTAGE_TOKENS.text }}
          >
            Plajah
          </span>
          <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>/</span>
          <span className="text-sm font-semibold truncate" style={{ color: BACKSTAGE_TOKENS.muted }}>
            Backstage
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleShare}
            className="min-h-[40px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            style={{
              background: BACKSTAGE_TOKENS.glass2,
              border: `1px solid ${BACKSTAGE_TOKENS.border}`,
              color: BACKSTAGE_TOKENS.text,
            }}
          >
            {copied ? <Check size={14} style={{ color: BACKSTAGE_TOKENS.success }} /> : <Share2 size={14} />}
            <span>{copied ? 'Link copied' : 'Share'}</span>
          </button>
          {isOwner && (
            <button
              onClick={onOwnerConsole}
              className="min-h-[40px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              style={{
                background: BACKSTAGE_TOKENS.glass2,
                border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                color: BACKSTAGE_TOKENS.text,
              }}
            >
              <Settings size={14} />
              <span>Studio</span>
            </button>
          )}
        </div>
      </div>

      {/* Full-bleed cover band */}
      <div
        className="h-40 sm:h-56 md:h-64 relative overflow-hidden"
        style={{ background: SANCTUARY_THEME.heroGradient }}
      >
        {cover ? (
          <>
            <img src={cover} className="absolute inset-0 w-full h-full object-cover" alt="" />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(to top, rgba(0,0,0,0.48) 0%, rgba(0,0,0,0.10) 55%, transparent 100%)',
              }}
            />
          </>
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 70% 90% at 20% 25%, rgba(107,0,153,0.34), transparent 65%), radial-gradient(ellipse 65% 80% at 80% 70%, rgba(212,0,85,0.26), transparent 65%)',
            }}
          />
        )}
      </div>

      {/* Identity band (matches Claude's Join board) */}
      <div className="max-w-6xl mx-auto px-4 sm:px-8 pb-2">
        <div className="flex flex-col md:flex-row md:items-end gap-4 sm:gap-6 -mt-12 sm:-mt-14 relative">
          {/* Circular overlapping avatar */}
          <div
            className="w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32 rounded-full overflow-hidden shrink-0 flex items-center justify-center shadow-lg"
            style={{
              border: `4px solid ${BACKSTAGE_TOKENS.bg}`,
              background: 'linear-gradient(135deg, #6B0099, #D40055)',
            }}
          >
            {avatar ? (
              <img src={avatar} className="w-full h-full object-cover" alt={displayName} />
            ) : (
              <span className="font-[family-name:var(--font-display)] font-bold text-3xl text-white">
                {initials}
              </span>
            )}
          </div>

          {/* Creator identity copy */}
          <div className="min-w-0 flex-1 pb-1 space-y-1.5">
            <div
              className="text-xs font-bold uppercase tracking-[0.16em] flex items-center gap-2"
              style={{ color: BACKSTAGE_TOKENS.eyebrow }}
            >
              <span>Backstage · {category}</span>
              {sanctuary?.visibility === 'PRIVATE' && (
                <span className="inline-flex items-center gap-1">
                  <Lock size={11} /> Private
                </span>
              )}
            </div>

            <h1
              className="font-[family-name:var(--font-display)] font-bold text-3xl sm:text-4xl tracking-tight leading-[1.08] truncate"
              style={{ color: BACKSTAGE_TOKENS.text }}
            >
              {sanctuaryName}
            </h1>

            {(sanctuary?.tagline || sanctuary?.about) && (
              <p
                className="text-[15px] leading-relaxed max-w-2xl"
                style={{ color: BACKSTAGE_TOKENS.text2 }}
              >
                {sanctuary.tagline || sanctuary.about}
              </p>
            )}

            <p className="text-sm flex flex-wrap items-center gap-x-2 gap-y-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
              <span>{memberCount.toLocaleString()} {memberCount === 1 ? 'member' : 'members'}</span>
              <span>·</span>
              <span>{postCount} {postCount === 1 ? 'post' : 'posts'}</span>
              {tierCount > 0 && (
                <>
                  <span>·</span>
                  <span>{tierCount} {tierCount === 1 ? 'tier' : 'tiers'}</span>
                </>
              )}
              {sanctuary?.location && (
                <>
                  <span>·</span>
                  <span>{sanctuary.location}</span>
                </>
              )}
              {monthlyTotal != null && monthlyTotal > 0 && (
                <>
                  <span>·</span>
                  <span className="font-semibold" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                    {money(monthlyTotal)}/mo
                  </span>
                </>
              )}
            </p>
          </div>

          {/* Right action buttons (no duplicate primary gradient button on the hero so tier card keeps the single primary CTA) */}
          <div className="flex flex-wrap items-center gap-2.5 pb-1 shrink-0">
            {isOwner ? (
              <button
                onClick={onOwnerConsole}
                className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                style={{
                  background: BACKSTAGE_TOKENS.glass2,
                  border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                  color: BACKSTAGE_TOKENS.text,
                }}
              >
                <Settings size={15} />
                <span>Manage Backstage</span>
              </button>
            ) : (
              <>
                {membership ? (
                  <button
                    onClick={onManageMembership}
                    className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                    style={{
                      background: BACKSTAGE_TOKENS.glass2,
                      border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                      color: BACKSTAGE_TOKENS.text,
                    }}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: membership.tierColor || BACKSTAGE_TOKENS.magenta }}
                    />
                    <span>{membership.tierName || 'Member'}</span>
                    <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>· Manage</span>
                  </button>
                ) : (
                  <button
                    onClick={onJoinClick}
                    className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                    style={{
                      background: BACKSTAGE_TOKENS.glass2,
                      border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                      color: BACKSTAGE_TOKENS.text,
                    }}
                  >
                    <Shield size={15} />
                    <span>See memberships</span>
                  </button>
                )}

                <button
                  onClick={onFollow}
                  disabled={followBusy}
                  className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                  style={{
                    background: following ? BACKSTAGE_TOKENS.glass3 : BACKSTAGE_TOKENS.surface,
                    border: `1px solid ${following ? BACKSTAGE_TOKENS.borderStrong : BACKSTAGE_TOKENS.border}`,
                    color: BACKSTAGE_TOKENS.text,
                  }}
                >
                  {following ? (
                    <>
                      <Check size={15} style={{ color: BACKSTAGE_TOKENS.success }} />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <Heart size={15} />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SanctuaryCover;
