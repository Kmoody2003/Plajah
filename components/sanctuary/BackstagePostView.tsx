import React, { useMemo, useState } from 'react';
import {
  X, Lock, Play, Pause, Heart, ExternalLink, MessageSquare, Shield,
} from 'lucide-react';
import type {
  BackstageCollection,
  BackstagePost,
  BackstageTier,
} from '../../services/sanctuary/backstageTypes';
import {
  calculateBackstageSplit,
  formatWholeOrExactUsd,
} from '../../services/sanctuary/backstagePricing';
import { useGatedMedia } from './useGatedMedia';
import BackstagePollCard from './BackstagePollCard';
import BackstagePostComments from './BackstagePostComments';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  post: BackstagePost;
  creatorName: string;
  sanctuaryName: string;
  isOwner?: boolean;
  unlocked: boolean;
  tiers: BackstageTier[];
  hasPlajahPlus: boolean;
  collections: BackstageCollection[];
  collectionPosts: BackstagePost[];
  onClose: () => void;
  onJoinTier: (tier: BackstageTier) => void;
  onUnlockOnce: (post: BackstagePost) => Promise<void>;
  onSelectPost?: (post: BackstagePost) => void;
  onLike?: (post: BackstagePost) => void;
  liked?: boolean;
}

const WAVE_BARS = Array.from({ length: 40 }, (_, i) => {
  const h = 8 + Math.round(Math.abs(Math.sin(i * 0.7) * 18 + Math.cos(i * 1.3) * 8));
  return Math.min(34, h);
});

const UnlockedAttachment: React.FC<{ postId: string; attachment: { type: string; url: string; title?: string } }> = ({
  postId,
  attachment,
}) => {
  const resolvedUrl = useGatedMedia('sanctuaryPosts', postId, attachment.url);
  if (!resolvedUrl) {
    return (
      <div className="h-48 rounded-2xl animate-pulse" style={{ background: BACKSTAGE_TOKENS.glass2 }} />
    );
  }
  if (attachment.type === 'VIDEO') {
    return <video src={resolvedUrl} controls playsInline className="w-full max-h-[480px] rounded-2xl bg-black" />;
  }
  if (attachment.type === 'AUDIO') {
    return (
      <div className="p-4 rounded-2xl" style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}>
        <audio src={resolvedUrl} controls className="w-full" />
      </div>
    );
  }
  return <img src={resolvedUrl} alt={attachment.title || ''} className="w-full max-h-[520px] object-cover rounded-2xl" />;
};

const BackstagePostView: React.FC<Props> = ({
  post,
  creatorName,
  sanctuaryName,
  isOwner,
  unlocked,
  tiers,
  hasPlajahPlus,
  collections,
  collectionPosts,
  onClose,
  onJoinTier,
  onUnlockOnce,
  onSelectPost,
  onLike,
  liked,
}) => {
  const qualifyingTiers = useMemo(() => {
    const activePaid = tiers.filter(t => t.isActive !== false && !t.archived && (Number(t.price) || 0) > 0);
    if (post.requiredTierIds && post.requiredTierIds.length > 0) {
      const matched = activePaid.filter(t => post.requiredTierIds!.includes(t.id));
      if (matched.length > 0) return matched;
    }
    return activePaid;
  }, [tiers, post.requiredTierIds]);

  const recommendedTier = qualifyingTiers[0] || null;
  const hasOneTime = (Number(post.oneTimePrice) || 0) > 0;
  const [unlockMode, setUnlockMode] = useState<'TIER' | 'ONCE'>(recommendedTier ? 'TIER' : 'ONCE');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [commentCount, setCommentCount] = useState(post.commentCount || 0);

  const activePrice = unlockMode === 'ONCE' && hasOneTime
    ? Number(post.oneTimePrice)
    : recommendedTier?.price || 0;
  const split = activePrice > 0 ? calculateBackstageSplit(activePrice, hasPlajahPlus, creatorName) : null;

  const collection = collections.find(c => c.id === post.collectionId);
  const related = collectionPosts.filter(p => p.id !== post.id).slice(0, 4);

  const handleUnlockCta = async () => {
    setBusy(true);
    try {
      if (unlockMode === 'ONCE' && hasOneTime) {
        await onUnlockOnce(post);
      } else if (recommendedTier) {
        onJoinTier(recommendedTier);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[510] overflow-y-auto"
      style={{ background: BACKSTAGE_TOKENS.bg, color: BACKSTAGE_TOKENS.text }}
    >
      {/* Top header matching Claude's Post board */}
      <header
        className="sticky top-0 z-10 flex items-center justify-between px-4 sm:px-8 h-16 border-b backdrop-blur-md"
        style={{ borderColor: BACKSTAGE_TOKENS.border, background: BACKSTAGE_TOKENS.bg }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-[family-name:var(--font-display)] font-extrabold text-lg">Plajah</span>
          <span style={{ color: BACKSTAGE_TOKENS.faint }}>/</span>
          <button
            type="button"
            onClick={onClose}
            className="text-sm font-semibold truncate hover:underline"
            style={{ color: BACKSTAGE_TOKENS.muted }}
          >
            {sanctuaryName}
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] px-4 rounded-full text-sm font-semibold inline-flex items-center gap-1.5"
          style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
        >
          <X size={16} /> Close
        </button>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 flex flex-col lg:flex-row gap-8 items-start">
        {/* Main post column */}
        <main className="flex-1 min-w-0 w-full space-y-6">
          {/* Author row */}
          <div className="flex items-center gap-3">
            <img
              src={post.authorPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${post.authorId}`}
              alt={post.authorName}
              className="w-11 h-11 rounded-full object-cover"
              style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            />
            <div>
              <div className="text-[15px] font-semibold">{post.authorName}</div>
              <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                {new Date(post.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                {post.mediaKind ? ` · ${post.mediaKind.charAt(0) + post.mediaKind.slice(1).toLowerCase()}` : ''}
                {recommendedTier ? ` · ${recommendedTier.name} and up` : ''}
              </div>
            </div>
          </div>

          {/* Eyebrow + Title + Teaser */}
          <div className="space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
              {unlocked ? (collection ? collection.title : 'Backstage post') : 'Members only'}
            </span>
            {post.title && (
              <h1 className="font-[family-name:var(--font-display)] font-bold text-3xl sm:text-4xl leading-[1.1] tracking-tight">
                {post.title}
              </h1>
            )}
            {!unlocked && post.teaserText && (
              <p className="text-base sm:text-[17px] leading-relaxed" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                {post.teaserText}
              </p>
            )}
          </div>

          {/* Unlocked vs Locked body */}
          {unlocked ? (
            <div className="space-y-5">
              {post.content && (
                <p className="text-base leading-relaxed whitespace-pre-wrap" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                  {post.content}
                </p>
              )}
              {post.attachments?.map((att, i) => (
                <UnlockedAttachment key={i} postId={post.id} attachment={att} />
              ))}
              {post.linkUrl && (
                <a
                  href={post.linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full text-sm font-semibold"
                  style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  <ExternalLink size={15} /> {post.linkTitle || post.linkUrl}
                </a>
              )}
              {post.poll && (
                <div className="p-5 rounded-[24px]" style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}>
                  <BackstagePollCard postId={post.id} poll={post.poll} canVote />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Optional 30s audio preview player (matches Claude's Post board) */}
              {(post.mediaKind === 'AUDIO' || post.previewUrl) && (
                <section
                  aria-label="Preview player"
                  className="p-5 rounded-[24px] flex items-center gap-4"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewPlaying(p => !p)}
                    aria-label={previewPlaying ? 'Pause preview' : 'Play 30-second preview'}
                    className="w-14 h-14 rounded-full inline-flex items-center justify-center shrink-0"
                    style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
                  >
                    {previewPlaying ? <Pause size={20} /> : <Play size={20} />}
                  </button>
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">Free preview · first 30 seconds</span>
                      <span className="tabular-nums" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        {previewPlaying ? '0:12' : '0:00'} / {post.durationLabel || '3:42'}
                      </span>
                    </div>
                    <div className="flex items-center gap-[3px] h-9">
                      {WAVE_BARS.map((h, idx) => (
                        <span
                          key={idx}
                          className="flex-1 rounded-sm"
                          style={{
                            height: `${h}px`,
                            background: idx < (previewPlaying ? 12 : 5) ? BACKSTAGE_TOKENS.eyebrow : BACKSTAGE_TOKENS.borderStrong,
                          }}
                        />
                      ))}
                    </div>
                    {post.previewUrl && previewPlaying && (
                      <audio src={post.previewUrl} autoPlay controls className="w-full h-8 mt-1" />
                    )}
                  </div>
                </section>
              )}

              {/* Blurred locked preview box */}
              <section
                className="relative rounded-[24px] overflow-hidden"
                style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, background: BACKSTAGE_TOKENS.surface }}
              >
                <div className="p-7 space-y-3.5 opacity-40 blur-[6px] select-none pointer-events-none" aria-hidden="true">
                  <div className="h-3.5 w-11/12 rounded-full" style={{ background: BACKSTAGE_TOKENS.faint }} />
                  <div className="h-3.5 w-5/6 rounded-full" style={{ background: BACKSTAGE_TOKENS.faint }} />
                  <div className="h-3.5 w-4/5 rounded-full" style={{ background: BACKSTAGE_TOKENS.faint }} />
                  <div className="h-40 rounded-2xl" style={{ background: BACKSTAGE_TOKENS.glass3 }} />
                  <div className="h-3.5 w-2/3 rounded-full" style={{ background: BACKSTAGE_TOKENS.faint }} />
                </div>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center gap-2.5 p-6">
                  <span
                    className="w-14 h-14 rounded-full inline-flex items-center justify-center"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}` }}
                  >
                    <Lock size={20} style={{ color: BACKSTAGE_TOKENS.text }} />
                  </span>
                  <p className="font-[family-name:var(--font-display)] font-semibold text-lg">
                    {recommendedTier
                      ? `The rest is for ${recommendedTier.name} members`
                      : 'Unlock to see the full post'}
                  </p>
                  <p className="text-sm max-w-sm" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    Full release notes, gated downloads, and member discussion inside.
                  </p>
                </div>
              </section>
            </div>
          )}

          {/* Reactions & Comments */}
          <section
            className="rounded-[24px] p-5"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-sm" style={{ color: BACKSTAGE_TOKENS.muted }}>
                <MessageSquare size={16} />
                <span>
                  <strong style={{ color: BACKSTAGE_TOKENS.text }}>{commentCount} {commentCount === 1 ? 'comment' : 'comments'}</strong>
                  {!unlocked && ' · members can read and reply'}
                </span>
              </div>
              {onLike && (
                <button
                  type="button"
                  onClick={() => onLike(post)}
                  className="min-h-[38px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold"
                  style={{
                    background: BACKSTAGE_TOKENS.glass2,
                    color: liked ? BACKSTAGE_TOKENS.magenta : BACKSTAGE_TOKENS.muted,
                  }}
                >
                  <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                  <span>{post.likes?.length || 0}</span>
                </button>
              )}
            </div>

            {unlocked && (
              <BackstagePostComments
                postId={post.id}
                sanctuaryId={post.sanctuaryId}
                isOwner={isOwner}
                canComment={unlocked}
                onCountChange={setCommentCount}
              />
            )}
          </section>
        </main>

        {/* Right sticky sidebar: Unlock card (if locked) + Collection rail */}
        <aside className="w-full lg:w-[360px] shrink-0 space-y-4 lg:sticky lg:top-24">
          {!unlocked && (recommendedTier || hasOneTime) && (
            <section
              className="p-6 rounded-[28px] space-y-4"
              style={{
                background: BACKSTAGE_TOKENS.surface,
                border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                boxShadow: BACKSTAGE_TOKENS.elev3,
              }}
            >
              <h2 className="font-[family-name:var(--font-display)] font-semibold text-xl">
                Unlock this post
              </h2>

              {recommendedTier && (
                <label
                  className="flex gap-3.5 p-4 rounded-2xl cursor-pointer transition-all"
                  style={{
                    border:
                      unlockMode === 'TIER'
                        ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
                        : `1px solid ${BACKSTAGE_TOKENS.border}`,
                    background: unlockMode === 'TIER' ? 'var(--pj-magenta-soft)' : 'transparent',
                  }}
                >
                  <input
                    type="radio"
                    name="unlock-mode"
                    checked={unlockMode === 'TIER'}
                    onChange={() => setUnlockMode('TIER')}
                    className="accent-[#D40055] w-4 h-4 mt-1 shrink-0"
                  />
                  <span className="flex flex-col gap-1">
                    <span className="text-[15px] font-semibold">
                      {recommendedTier.name} · {formatWholeOrExactUsd(recommendedTier.price)}/month
                    </span>
                    <span className="text-xs leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                      This post plus the full members feed, polls, events, and lounge.
                    </span>
                  </span>
                </label>
              )}

              {hasOneTime && (
                <label
                  className="flex gap-3.5 p-4 rounded-2xl cursor-pointer transition-all"
                  style={{
                    border:
                      unlockMode === 'ONCE'
                        ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
                        : `1px solid ${BACKSTAGE_TOKENS.border}`,
                    background: unlockMode === 'ONCE' ? 'var(--pj-magenta-soft)' : 'transparent',
                  }}
                >
                  <input
                    type="radio"
                    name="unlock-mode"
                    checked={unlockMode === 'ONCE'}
                    onChange={() => setUnlockMode('ONCE')}
                    className="accent-[#D40055] w-4 h-4 mt-1 shrink-0"
                  />
                  <span className="flex flex-col gap-1">
                    <span className="text-[15px] font-semibold">
                      Just this post · {formatWholeOrExactUsd(Number(post.oneTimePrice))} once
                    </span>
                    <span className="text-xs leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                      Yours to keep. No recurring membership.
                    </span>
                  </span>
                </label>
              )}

              <button
                type="button"
                data-keep-dark="true"
                disabled={busy}
                onClick={handleUnlockCta}
                className="w-full min-h-[50px] rounded-full text-[15px] font-bold transition-all active:scale-[0.98] disabled:opacity-45"
                style={{
                  background: BACKSTAGE_TOKENS.gradBrand,
                  color: '#FFFFFF',
                  boxShadow: BACKSTAGE_TOKENS.glowBrand,
                }}
              >
                {busy
                  ? 'Opening checkout…'
                  : unlockMode === 'ONCE' && hasOneTime
                    ? `Unlock for ${formatWholeOrExactUsd(Number(post.oneTimePrice))}`
                    : recommendedTier
                      ? `Join ${recommendedTier.name}`
                      : 'Unlock post'}
              </button>

              {split && (
                <p className="text-xs leading-relaxed flex items-start gap-2" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  <Shield size={14} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.text2 }} />
                  <span>Paid straight to {creatorName}: {split.shortLine}. Cancel any time.</span>
                </p>
              )}
            </section>
          )}

          {collection && related.length > 0 && (
            <section
              className="p-5 rounded-[24px] space-y-3"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
            >
              <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                In this collection · {collection.title}
              </span>
              <div className="space-y-2.5">
                {related.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPost?.(item)}
                    className="w-full text-left flex items-center gap-3 p-2 rounded-xl transition-colors"
                    style={{ background: BACKSTAGE_TOKENS.glass1 }}
                  >
                    <div
                      className="w-11 h-11 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold"
                      style={{ background: BACKSTAGE_TOKENS.glass3, color: BACKSTAGE_TOKENS.muted }}
                    >
                      {(item.mediaKind || 'POST').slice(0, 3)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{item.title || item.content.slice(0, 42) || 'Untitled'}</div>
                      <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        {new Date(item.timestamp).toLocaleDateString()}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};

export default BackstagePostView;
