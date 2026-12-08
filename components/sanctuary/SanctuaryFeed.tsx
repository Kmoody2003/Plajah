import React, { useEffect, useMemo, useState } from 'react';
import {
  Heart, Lock, Trash2, MessageSquare, Bookmark, ExternalLink, Clock, FileEdit, Folder,
  CheckCircle2,
} from 'lucide-react';
import type {
  BackstageCollection,
  BackstageFeedFilter,
  BackstageMembership,
  BackstagePost,
  BackstageSanctuary,
  BackstageTier,
} from '../../services/sanctuary/backstageTypes';
import {
  deleteSanctuaryPost,
  hasAccess,
  likeSanctuaryPost,
  listenToSanctuaryPosts,
  updateSanctuaryPost,
} from '../../services/sanctuaryService';
import {
  formatWholeOrExactUsd,
  isPostVisibleToViewer,
  resolveWelcomeNote,
} from '../../services/sanctuary/backstagePricing';
import { purchaseSanctuaryUnlock } from '../../services/stripeService';
import { useGatedMedia } from './useGatedMedia';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';
import BackstagePollCard from './BackstagePollCard';
import BackstagePostComments from './BackstagePostComments';
import BackstagePostComposer from './BackstagePostComposer';

interface Props {
  sanctuaryId: string;
  sanctuary?: BackstageSanctuary | null;
  creatorName?: string;
  isOwner?: boolean;
  membership?: BackstageMembership | null;
  tiers?: BackstageTier[];
  purchasedIds: Set<string>;
  onPurchased: (itemId: string) => void;
  onOpenPost?: (post: BackstagePost, unlocked: boolean) => void;
  onUpgradeClick?: () => void;
  onCollectionsChanged?: (next: BackstageCollection[]) => void;
  onPostsCountChange?: (count: number) => void;
  hideComposer?: boolean;
}

const PostAttachment: React.FC<{ postId: string; attachment: { type: string; url: string; title?: string } }> = ({
  postId,
  attachment: a,
}) => {
  const url = useGatedMedia('sanctuaryPosts', postId, a.url);
  if (!url) return null;
  if (a.type === 'VIDEO') {
    return <video src={url} controls playsInline className="w-full max-h-[420px] object-contain bg-black" />;
  }
  if (a.type === 'AUDIO') {
    return (
      <div className="p-4" style={{ background: BACKSTAGE_TOKENS.glass2 }}>
        <audio src={url} controls className="w-full" />
      </div>
    );
  }
  return <img src={url} className="w-full max-h-[420px] object-cover" alt={a.title || ''} loading="lazy" />;
};

const FILTER_PILLS: Array<{ id: BackstageFeedFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'AUDIO', label: 'Audio' },
  { id: 'VIDEO', label: 'Video' },
  { id: 'POLLS', label: 'Polls' },
  { id: 'LINKS', label: 'Links' },
  { id: 'MY_TIER', label: 'Just my tier' },
];

const SanctuaryFeed: React.FC<Props> = ({
  sanctuaryId,
  sanctuary,
  creatorName = 'Creator',
  isOwner,
  membership,
  tiers = [],
  purchasedIds,
  onOpenPost,
  onUpgradeClick,
  onCollectionsChanged,
  onPostsCountChange,
  hideComposer,
}) => {
  const [posts, setPosts] = useState<BackstagePost[]>([]);
  const [filter, setFilter] = useState<BackstageFeedFilter>('ALL');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [unlocking, setUnlocking] = useState('');
  const uid = auth.currentUser?.uid;

  useEffect(() => {
    return listenToSanctuaryPosts(sanctuaryId, list => {
      setPosts(list);
      const published = list.filter(p => isPostVisibleToViewer(p, Date.now(), false)).length;
      onPostsCountChange?.(published);
    });
  }, [sanctuaryId]);

  const ctx = useMemo(
    () => ({ isOwner, membership, purchasedItemIds: purchasedIds }),
    [isOwner, membership, purchasedIds],
  );
  const collections = sanctuary?.collections || [];
  const activeTier = useMemo(() => tiers.find(t => t.id === membership?.tierId) || null, [tiers, membership?.tierId]);

  const welcomeText = useMemo(() => {
    if (!membership || isOwner) return null;
    const isFree = !activeTier || (Number(activeTier.price) || 0) <= 0;
    return resolveWelcomeNote(activeTier, sanctuary, membership.memberName || auth.currentUser?.displayName || 'Friend', isFree);
  }, [membership, isOwner, activeTier, sanctuary]);

  const visiblePosts = useMemo(() => {
    const now = Date.now();
    return posts.filter(p => {
      if (!isPostVisibleToViewer(p, now, !!isOwner)) return false;
      if (selectedCollectionId && p.collectionId !== selectedCollectionId) return false;
      if (filter === 'AUDIO') {
        return p.mediaKind === 'AUDIO' || p.attachments?.some(a => a.type === 'AUDIO');
      }
      if (filter === 'VIDEO') {
        return p.mediaKind === 'VIDEO' || p.attachments?.some(a => a.type === 'VIDEO');
      }
      if (filter === 'POLLS') {
        return p.mediaKind === 'POLL' || Boolean(p.poll);
      }
      if (filter === 'LINKS') {
        return p.mediaKind === 'LINK' || Boolean(p.linkUrl);
      }
      if (filter === 'MY_TIER') {
        return hasAccess({ accessType: p.accessType, requiredTierIds: p.requiredTierIds }, p.id, ctx);
      }
      return true;
    });
  }, [posts, isOwner, selectedCollectionId, filter, ctx]);

  const toggleSave = (postId: string) => {
    setSavedIds(prev => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const unlockPost = async (p: BackstagePost) => {
    setUnlocking(p.id);
    try {
      await purchaseSanctuaryUnlock({
        creatorId: sanctuaryId,
        itemId: p.id,
        itemType: 'POST',
        itemTitle: p.title || 'Backstage post',
        price: p.oneTimePrice || 0,
      });
    } catch {
      setUnlocking('');
    }
  };

  const publishNow = async (postId: string) => {
    await updateSanctuaryPost(postId, { status: 'PUBLISHED', scheduledAt: undefined, timestamp: Date.now() });
  };

  return (
    <div className="space-y-5">
      {/* Per-tier welcome note card (matches Claude's Feed board) */}
      {welcomeText && (
        <article
          className="p-6 rounded-[24px] space-y-2.5"
          style={{
            background: BACKSTAGE_TOKENS.surface,
            border: `1px solid ${BACKSTAGE_TOKENS.border}`,
            boxShadow: BACKSTAGE_TOKENS.elev2,
          }}
        >
          <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
            Welcome note · {membership?.tierName || 'Member'}
          </span>
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap" style={{ color: BACKSTAGE_TOKENS.text2 }}>
            {welcomeText}
          </p>
          {collections.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setSelectedCollectionId(collections[0].id)}
                className="min-h-[40px] px-4 rounded-full text-sm font-semibold"
                style={{
                  border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                  color: BACKSTAGE_TOKENS.text,
                }}
              >
                Open {collections[0].title}
              </button>
            </div>
          )}
        </article>
      )}

      {/* Upgraded Post Composer for owner */}
      {isOwner && !hideComposer && (
        <BackstagePostComposer
          sanctuaryId={sanctuaryId}
          tiers={tiers}
          collections={collections}
          onCollectionsChanged={onCollectionsChanged}
        />
      )}

      {/* Collection filter pills (if collections exist) */}
      {collections.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedCollectionId('')}
            className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold shrink-0 inline-flex items-center gap-1.5"
            style={
              !selectedCollectionId
                ? { background: BACKSTAGE_TOKENS.glass3, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
            }
          >
            <Folder size={13} /> All collections
          </button>
          {collections.map(col => {
            const active = selectedCollectionId === col.id;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => setSelectedCollectionId(active ? '' : col.id)}
                className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold shrink-0"
                style={
                  active
                    ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                    : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                }
              >
                {col.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Content type filter pills */}
      <div role="group" aria-label="Filter posts" className="flex items-center gap-2 flex-wrap">
        {FILTER_PILLS.map(f => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className="min-h-[36px] px-4 rounded-full text-[13px] font-semibold transition-all"
              style={
                active
                  ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                  : { background: 'transparent', border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
              }
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Feed stream */}
      {visiblePosts.length === 0 ? (
        <div
          className="py-14 px-6 text-center rounded-[24px]"
          style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
        >
          <p className="font-[family-name:var(--font-display)] font-semibold text-lg" style={{ color: BACKSTAGE_TOKENS.text }}>
            No posts match this view yet
          </p>
          <p className="text-sm mt-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
            {isOwner ? 'Publish your first post, poll, or audio drop above.' : `New drops from ${creatorName} appear here first.`}
          </p>
        </div>
      ) : (
        visiblePosts.map(p => {
          const unlocked = hasAccess({ accessType: p.accessType, requiredTierIds: p.requiredTierIds }, p.id, ctx);
          const liked = Boolean(uid && p.likes?.includes(uid));
          const saved = savedIds.has(p.id);
          const requiredTier = p.requiredTierIds?.length
            ? tiers.find(t => p.requiredTierIds!.includes(t.id))
            : null;
          const collection = collections.find(c => c.id === p.collectionId);
          const isDraft = p.status === 'DRAFT';
          const isScheduled = p.status === 'SCHEDULED' && (p.scheduledAt || 0) > Date.now();
          const commentsOpen = Boolean(expandedComments[p.id]);

          // Compact locked-tier teaser card (matches Claude's Feed board)
          if (!unlocked && !p.poll?.allowPublicVote) {
            return (
              <article
                key={p.id}
                className="rounded-[24px] p-5 flex flex-col sm:flex-row gap-4 sm:items-center"
                style={{
                  background: BACKSTAGE_TOKENS.surface,
                  border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                  boxShadow: BACKSTAGE_TOKENS.elev2,
                }}
              >
                <div
                  className="w-full sm:w-32 h-28 sm:h-24 rounded-2xl shrink-0 flex items-center justify-center"
                  style={{ background: BACKSTAGE_TOKENS.glass3 }}
                >
                  <Lock size={22} style={{ color: BACKSTAGE_TOKENS.text }} />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <span className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.faint }}>
                    {requiredTier ? requiredTier.name : p.accessType === 'ONE_TIME' ? 'À la carte drop' : 'Members only'}
                    {p.mediaKind ? ` · ${p.mediaKind.charAt(0) + p.mediaKind.slice(1).toLowerCase()}` : ''}
                    {collection ? ` · ${collection.title}` : ''}
                  </span>
                  <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
                    {p.title || 'Members-only drop'}
                  </h3>
                  <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    {p.teaserText ||
                      (p.oneTimePrice
                        ? `Join a tier or unlock this post for ${formatWholeOrExactUsd(p.oneTimePrice)}.`
                        : requiredTier
                          ? `Available for ${requiredTier.name} (${formatWholeOrExactUsd(requiredTier.price)}/mo) and up.`
                          : 'Join Backstage to unlock the full post and discussion.')}
                  </p>
                </div>
                <div className="flex sm:flex-col gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => (onOpenPost ? onOpenPost(p, false) : p.accessType === 'ONE_TIME' ? unlockPost(p) : onUpgradeClick?.())}
                    disabled={unlocking === p.id}
                    className="min-h-[42px] px-4 rounded-full text-sm font-semibold whitespace-nowrap"
                    style={{
                      border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                      color: BACKSTAGE_TOKENS.text,
                    }}
                  >
                    {unlocking === p.id ? 'Opening…' : 'See options'}
                  </button>
                </div>
              </article>
            );
          }

          return (
            <article
              key={p.id}
              className="rounded-[24px] overflow-hidden"
              style={{
                background: BACKSTAGE_TOKENS.surface,
                border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                boxShadow: BACKSTAGE_TOKENS.elev2,
              }}
            >
              {/* Post header */}
              <div className="p-5 pb-3 flex items-center gap-3">
                <img
                  src={p.authorPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${p.authorId}`}
                  alt={p.authorName}
                  className="w-9 h-9 rounded-full object-cover shrink-0"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate" style={{ color: BACKSTAGE_TOKENS.text }}>
                    {p.authorName}
                  </div>
                  <div className="text-xs flex flex-wrap items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.faint }}>
                    <span>{requiredTier ? requiredTier.name : p.accessType === 'FREE' ? 'Public' : 'Members'}</span>
                    {p.mediaKind && <span>· {p.mediaKind.charAt(0) + p.mediaKind.slice(1).toLowerCase()}</span>}
                    {collection && <span>· {collection.title}</span>}
                    <span>· {new Date(p.timestamp).toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Status / Access pill */}
                {isDraft ? (
                  <span className="text-xs font-semibold px-3 py-1 rounded-full inline-flex items-center gap-1" style={{ background: 'var(--pj-warning-soft)', color: BACKSTAGE_TOKENS.warning }}>
                    <FileEdit size={12} /> Draft
                  </span>
                ) : isScheduled ? (
                  <span className="text-xs font-semibold px-3 py-1 rounded-full inline-flex items-center gap-1" style={{ background: 'var(--pj-info-soft)', color: 'var(--pj-info)' }}>
                    <Clock size={12} /> {new Date(p.scheduledAt!).toLocaleDateString()}
                  </span>
                ) : (
                  <span className="text-xs font-semibold px-3 py-1 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}>
                    {p.accessType === 'FREE' ? 'Free' : 'Unlocked'}
                  </span>
                )}
              </div>

              {/* Attachments */}
              {unlocked && p.attachments && p.attachments.length > 0 && (
                <div className="space-y-2">
                  {p.attachments.map((att, i) => (
                    <PostAttachment key={i} postId={p.id} attachment={att} />
                  ))}
                </div>
              )}

              {/* Body + Poll + Link */}
              <div className="p-5 pt-3 space-y-3">
                {p.title && (
                  <button
                    type="button"
                    onClick={() => onOpenPost?.(p, unlocked)}
                    className="text-left block w-full font-[family-name:var(--font-display)] font-semibold text-xl leading-snug hover:underline"
                    style={{ color: BACKSTAGE_TOKENS.text }}
                  >
                    {p.title}
                  </button>
                )}

                {unlocked && p.content && (
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap" style={{ color: BACKSTAGE_TOKENS.text2 }}>
                    {p.content}
                  </p>
                )}

                {unlocked && p.linkUrl && (
                  <a
                    href={p.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full text-sm font-semibold"
                    style={{
                      background: BACKSTAGE_TOKENS.glass2,
                      border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                      color: BACKSTAGE_TOKENS.text,
                    }}
                  >
                    <ExternalLink size={14} /> {p.linkTitle || p.linkUrl}
                  </a>
                )}

                {p.poll && (
                  <BackstagePollCard
                    postId={p.id}
                    poll={p.poll}
                    canVote={unlocked || Boolean(p.poll.allowPublicVote)}
                    onLockedVoteClick={onUpgradeClick}
                  />
                )}

                {/* Draft / Scheduled owner publish shortcut */}
                {isOwner && (isDraft || isScheduled) && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => publishNow(p.id)}
                      className="min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                      style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}
                    >
                      <CheckCircle2 size={14} /> Publish now
                    </button>
                  </div>
                )}

                {/* Footer bar */}
                <div className="flex items-center gap-5 pt-2 text-[13px]" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  <button
                    type="button"
                    onClick={() => uid && likeSanctuaryPost(p.id, !liked)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 font-medium transition-colors"
                    style={{ color: liked ? BACKSTAGE_TOKENS.magenta : BACKSTAGE_TOKENS.faint }}
                  >
                    <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                    <span className="tabular-nums">{p.likes?.length || 0}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExpandedComments(prev => ({ ...prev, [p.id]: !prev[p.id] }))}
                    className="min-h-[36px] inline-flex items-center gap-1.5 font-medium transition-colors"
                    style={{ color: commentsOpen ? BACKSTAGE_TOKENS.text : BACKSTAGE_TOKENS.faint }}
                  >
                    <MessageSquare size={15} />
                    <span>{p.commentCount || 0} comments</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleSave(p.id)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 font-medium transition-colors"
                    style={{ color: saved ? BACKSTAGE_TOKENS.eyebrow : BACKSTAGE_TOKENS.faint }}
                  >
                    <Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />
                    <span>{saved ? 'Saved' : 'Save'}</span>
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => deleteSanctuaryPost(p.id)}
                      aria-label="Delete post"
                      className="ml-auto min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full"
                      style={{ color: BACKSTAGE_TOKENS.faint }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>

                {commentsOpen && (
                  <BackstagePostComments
                    postId={p.id}
                    sanctuaryId={sanctuaryId}
                    isOwner={isOwner}
                    canComment={unlocked}
                  />
                )}
              </div>
            </article>
          );
        })
      )}
    </div>
  );
};

export default SanctuaryFeed;
