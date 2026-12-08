import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, Shield, Settings2, ShoppingBag, Home, Sparkles, AlertCircle } from 'lucide-react';
import { auth, followUser, unfollowUser, isFollowing } from '../services/backendService';
import {
  cancelMembership,
  changeSanctuaryPlan,
  checkMembership,
  createOrUpdateSanctuary,
  fetchCreatorPayoutStatus,
  fetchMyPurchases,
  joinFreeBackstage,
  joinSanctuaryTier,
  listenToCreatorTiers,
  listenToSanctuary,
  listenToSanctuaryPledgeTotals,
  listenToSanctuaryPosts,
  likeSanctuaryPost,
  resumeSanctuaryMembership,
} from '../services/sanctuaryService';
import {
  backSanctuaryCampaign,
  purchaseSanctuaryUnlock,
  startSanctuaryTierCheckout,
} from '../services/stripeService';
import type { PitchDeck, UserProfile } from '../types';
import type {
  BackstageMembership,
  BackstagePayoutStatus,
  BackstagePost,
  BackstageSanctuary,
  BackstageTier,
} from '../services/sanctuary/backstageTypes';
import {
  calculateBackstageSplit,
  formatWholeOrExactUsd,
  hasAnyAnnualOption,
  isPostVisibleToViewer,
  resolveTierBillingPrice,
} from '../services/sanctuary/backstagePricing';
import { BACKSTAGE_TOKENS } from './sanctuary/SanctuaryIdentity';
import SanctuaryCampaignBanner from './sanctuary/SanctuaryCampaignBanner';
import SanctuaryCover from './sanctuary/SanctuaryCover';
import SanctuaryTierCard from './sanctuary/SanctuaryTierCard';
import SanctuaryInside from './sanctuary/SanctuaryInside';
import SanctuaryVault from './sanctuary/SanctuaryVault';
import BackstageBillingModal from './sanctuary/BackstageBillingModal';
import BackstagePostView from './sanctuary/BackstagePostView';
import BackstageCreatorDashboard from './sanctuary/BackstageCreatorDashboard';

interface SanctuaryViewProps {
  creatorId: string;
  creatorProfile?: UserProfile;
  currentUserProfile?: UserProfile;
  onBack?: () => void;
  isOwnProfile?: boolean;
  onCreatePitchDeck?: (deck: PitchDeck) => void;
}

const DEFAULT_FREE_PERKS = ['Public posts', 'Vote in open polls', 'Event announcements'];

const SanctuaryView: React.FC<SanctuaryViewProps> = ({
  creatorId,
  creatorProfile,
  onBack,
  isOwnProfile,
  onCreatePitchDeck,
}) => {
  const [tiers, setTiers] = useState<BackstageTier[]>([]);
  const [tiersLoaded, setTiersLoaded] = useState(false);
  const [myMembership, setMyMembership] = useState<BackstageMembership | null>(null);
  const [sanctuary, setSanctuary] = useState<BackstageSanctuary | null>(null);
  const [posts, setPosts] = useState<BackstagePost[]>([]);
  const [purchasedIds, setPurchasedIds] = useState<Set<string>>(new Set());
  const [pledgeStats, setPledgeStats] = useState({ raised: 0, backers: 0 });
  const [payoutStatus, setPayoutStatus] = useState<BackstagePayoutStatus>({
    payoutsEnabled: true,
    connectAccountReady: true,
    hasPlajahPlus: false,
    feePct: 5,
    route: 'direct',
  });

  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [isLoadingJoin, setIsLoadingJoin] = useState(false);
  const [view, setView] = useState<'HOME' | 'FEED' | 'VAULT' | 'MANAGE'>('HOME');
  const [joinError, setJoinError] = useState('');
  const [showSuccess, setShowSuccess] = useState('');
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [openedPost, setOpenedPost] = useState<{ post: BackstagePost; unlocked: boolean } | null>(null);
  const [postCount, setPostCount] = useState(0);
  const tiersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = listenToCreatorTiers(creatorId, t => {
      setTiers(t);
      setTiersLoaded(true);
    });
    return unsub;
  }, [creatorId]);

  useEffect(() => {
    return listenToSanctuaryPosts(creatorId, list => {
      setPosts(list);
      setPostCount(list.filter(p => isPostVisibleToViewer(p, Date.now(), false)).length);
    });
  }, [creatorId]);

  useEffect(() => {
    fetchCreatorPayoutStatus(creatorId).then(setPayoutStatus).catch(() => {});
  }, [creatorId]);

  useEffect(() => {
    if (!auth.currentUser) return;
    checkMembership(creatorId)
      .then(setMyMembership)
      .catch(err => console.warn('[sanctuary] check membership:', err.message));
    fetchMyPurchases(creatorId)
      .then(ps => setPurchasedIds(new Set(ps.map(p => p.itemId))))
      .catch(() => {});
  }, [creatorId]);

  useEffect(() => {
    if (!auth.currentUser || isOwnProfile) return;
    isFollowing(creatorId).then(setFollowing).catch(() => {});
  }, [creatorId, isOwnProfile]);

  useEffect(() => {
    const unsub = listenToSanctuary(creatorId, s => {
      setSanctuary(s);
      if (!s && isOwnProfile && auth.currentUser?.uid === creatorId) {
        createOrUpdateSanctuary({
          ownerId: creatorId,
          ownerName: creatorProfile?.displayName || auth.currentUser.displayName || 'Creator',
          ownerPhoto: creatorProfile?.photoURL,
          freeTierEnabled: true,
        }).catch(() => {});
      }
    });
    return unsub;
  }, [creatorId, isOwnProfile, creatorProfile]);

  useEffect(() => listenToSanctuaryPledgeTotals(creatorId, setPledgeStats), [creatorId]);

  const toggleFollow = async () => {
    if (!auth.currentUser) {
      setJoinError('Sign in to follow this creator.');
      return;
    }
    setFollowBusy(true);
    const next = !following;
    setFollowing(next);
    try {
      await (next ? followUser(creatorId) : unfollowUser(creatorId));
    } catch {
      setFollowing(!next);
    } finally {
      setFollowBusy(false);
    }
  };

  const contribute = async (amount: number) => {
    await backSanctuaryCampaign({
      sanctuaryId: creatorId,
      creatorId,
      amount,
      campaignTitle: sanctuary?.campaign?.title,
      kind: sanctuary?.campaign?.kind ?? 'PROJECT',
    });
  };

  const saveSanctuary = async (patch: Partial<BackstageSanctuary>) => {
    await createOrUpdateSanctuary({ ownerId: creatorId, ...patch });
  };

  const displaySanctuary = sanctuary?.campaign
    ? {
        ...sanctuary,
        campaign: {
          ...sanctuary.campaign,
          raisedAmount: (sanctuary.campaign.raisedAmount || 0) + pledgeStats.raised,
          backerCount: (sanctuary.campaign.backerCount || 0) + pledgeStats.backers,
        },
      }
    : sanctuary;

  const visibleTiers = useMemo(() => tiers.filter(t => t.isActive !== false && !t.archived), [tiers]);

  // First-class Free tier: either the creator's $0 tier doc OR a virtual Free tier when enabled
  const hasExplicitFreeTier = visibleTiers.some(t => (Number(t.price) || 0) === 0);
  const displayTiers = useMemo<BackstageTier[]>(() => {
    if (hasExplicitFreeTier || sanctuary?.freeTierEnabled === false) return visibleTiers;
    const virtualFree: BackstageTier = {
      id: `free_${creatorId}`,
      creatorId,
      name: 'Free',
      description: 'Follow along and see what is public.',
      price: 0,
      color: '#64748B',
      iconEmoji: '✨',
      benefits: sanctuary?.freeTierPerks?.length ? sanctuary.freeTierPerks : DEFAULT_FREE_PERKS,
      hasPrivateChat: false,
      hasMemberBadge: false,
      memberCount: 0,
      isActive: true,
      sortOrder: -1,
      createdAt: 0,
      isFreeTier: true,
      welcomeNote: sanctuary?.freeTierWelcomeNote,
    };
    return [virtualFree, ...visibleTiers];
  }, [visibleTiers, hasExplicitFreeTier, sanctuary, creatorId]);

  const anyAnnualConfigured = useMemo(() => hasAnyAnnualOption(visibleTiers), [visibleTiers]);
  const activeCycle: 'MONTHLY' | 'ANNUAL' = anyAnnualConfigured ? billingCycle : 'MONTHLY';

  const featuredTierId = useMemo(() => {
    const paid = visibleTiers.filter(t => (Number(t.price) || 0) > 0);
    if (paid.length === 0) return null;
    const top = [...paid].sort((a, b) => b.memberCount - a.memberCount)[0];
    if (top && top.memberCount > 0) return top.id;
    return paid[Math.floor((paid.length - 1) / 2)].id;
  }, [visibleTiers]);

  const featuredTier = useMemo(
    () => visibleTiers.find(t => t.id === featuredTierId) || visibleTiers.find(t => t.price > 0) || null,
    [visibleTiers, featuredTierId],
  );

  const creatorShortName =
    creatorProfile?.displayName?.split(/\s+/)[0] ||
    sanctuary?.ownerName?.split(/\s+/)[0] ||
    'the creator';
  const sanctuaryName = sanctuary?.name || `${creatorProfile?.displayName || 'Creator'} Backstage`;
  const memberCount = sanctuary?.memberCount || tiers.reduce((s, t) => s + t.memberCount, 0);
  const monthlyTotal = sanctuary?.showMonthlyTotal
    ? tiers.reduce((s, t) => s + t.price * t.memberCount, 0)
    : null;

  const splitTier = featuredTier || visibleTiers.find(t => t.price > 0) || null;
  const splitPriceInfo = splitTier
    ? resolveTierBillingPrice(splitTier, activeCycle === 'ANNUAL' && Number(splitTier.annualPrice) > 0 ? 'ANNUAL' : 'MONTHLY')
    : null;
  const transparentSplit =
    splitPriceInfo && splitPriceInfo.valid && splitPriceInfo.amountDollars > 0
      ? calculateBackstageSplit(splitPriceInfo.amountDollars, payoutStatus.hasPlajahPlus, creatorShortName)
      : null;

  const handleJoin = async (tier: BackstageTier, cycle: 'MONTHLY' | 'ANNUAL') => {
    if (!auth.currentUser) {
      setJoinError('Sign in to join this Backstage.');
      return;
    }
    setIsLoadingJoin(true);
    setJoinError('');
    try {
      // Existing member switching tiers goes through /api/sanctuary/change-plan
      if (myMembership && myMembership.tierId !== tier.id) {
        const res = await changeSanctuaryPlan({
          creatorId,
          targetTierId: tier.id.startsWith('free_') ? 'free' : tier.id,
          billingCycle: cycle,
        });
        if (res.mode === 'checkout') return;
        const refreshed = await checkMembership(creatorId);
        setMyMembership(refreshed);
        setShowSuccess(`Switched to ${tier.name}.`);
        setTimeout(() => setShowSuccess(''), 4500);
        return;
      }

      if ((Number(tier.price) || 0) > 0) {
        const effectiveCycle: 'MONTHLY' | 'ANNUAL' =
          cycle === 'ANNUAL' && Number(tier.annualPrice) > 0 ? 'ANNUAL' : 'MONTHLY';
        await startSanctuaryTierCheckout({
          tierId: tier.id,
          creatorId,
          tierName: tier.name,
          tierColor: tier.color,
          monthlyPrice: tier.price,
          annualPrice: tier.annualPrice,
          billingCycle: effectiveCycle,
        });
        return;
      }

      // Free tier join (either real $0 tier doc or implicit sanctuary free tier)
      if (tier.id.startsWith('free_')) {
        await joinFreeBackstage(creatorId, 'free');
      } else {
        await joinSanctuaryTier(tier, 'MONTHLY');
      }
      const updated = await checkMembership(creatorId);
      setMyMembership(updated);
      setShowSuccess('Welcome to Backstage — your access is unlocked.');
      setTimeout(() => setShowSuccess(''), 4500);
    } catch (err: any) {
      setJoinError(err?.message || 'Could not complete membership right now.');
    } finally {
      setIsLoadingJoin(false);
    }
  };

  const handleChangePlan = async (targetTierId: string, cycle: 'MONTHLY' | 'ANNUAL') => {
    const res = await changeSanctuaryPlan({
      creatorId,
      targetTierId: targetTierId.startsWith('free_') ? 'free' : targetTierId,
      billingCycle: cycle,
    });
    if (res.mode === 'checkout') return;
    const updated = await checkMembership(creatorId);
    setMyMembership(updated);
  };

  const handleCancel = async () => {
    const res = await cancelMembership(creatorId);
    setMyMembership(res.status === 'ACTIVE' ? await checkMembership(creatorId) : null);
  };

  const handleResume = async () => {
    await resumeSanctuaryMembership(creatorId);
    setMyMembership(await checkMembership(creatorId));
  };

  const onPurchased = (id: string) => setPurchasedIds(prev => new Set(prev).add(id));

  const scrollToTiers = () => {
    setView('HOME');
    requestAnimationFrame(() => tiersRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (!tiersLoaded) {
    return (
      <div className="h-full overflow-y-auto scrollbar-hide animate-pulse" style={{ background: BACKSTAGE_TOKENS.bg }}>
        <div className="h-52" style={{ background: BACKSTAGE_TOKENS.glass2 }} />
        <div className="max-w-6xl mx-auto px-6 -mt-12 space-y-6">
          <div className="w-28 h-28 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass3, border: `4px solid ${BACKSTAGE_TOKENS.bg}` }} />
          <div className="h-8 w-64 rounded-xl" style={{ background: BACKSTAGE_TOKENS.glass2 }} />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[0, 1, 2].map(i => (
              <div key={i} className="h-72 rounded-[24px]" style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Full Creator Studio Dashboard view
  if (view === 'MANAGE' && isOwnProfile) {
    return (
      <div className="h-full overflow-y-auto scrollbar-hide" style={{ background: BACKSTAGE_TOKENS.bg, color: BACKSTAGE_TOKENS.text }}>
        <BackstageCreatorDashboard
          creatorId={creatorId}
          creatorProfile={creatorProfile}
          sanctuary={sanctuary}
          payoutStatus={payoutStatus}
          onViewAsMember={() => setView('HOME')}
          onCreatePitchDeck={onCreatePitchDeck}
        />
      </div>
    );
  }

  return (
    <div
      className="h-full overflow-y-auto scrollbar-hide pb-24 sm:pb-12"
      style={{ background: BACKSTAGE_TOKENS.bg, color: BACKSTAGE_TOKENS.text }}
    >
      {/* 1 · Hero Cover + Identity */}
      <SanctuaryCover
        sanctuary={sanctuary}
        creatorProfile={creatorProfile}
        creatorId={creatorId}
        sanctuaryName={sanctuaryName}
        memberCount={memberCount}
        postCount={postCount}
        tierCount={visibleTiers.length}
        monthlyTotal={monthlyTotal}
        isOwner={isOwnProfile}
        membership={myMembership}
        following={following}
        followBusy={followBusy}
        onFollow={toggleFollow}
        onJoinClick={scrollToTiers}
        onManageMembership={() => setBillingModalOpen(true)}
        onOwnerConsole={() => setView('MANAGE')}
        onBack={onBack}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-6 space-y-8">
        {joinError && (
          <div
            className="p-4 rounded-2xl text-sm font-medium flex items-center gap-2.5"
            style={{ background: 'var(--pj-danger-soft)', color: BACKSTAGE_TOKENS.danger }}
          >
            <AlertCircle size={16} className="shrink-0" />
            <span>{joinError}</span>
          </div>
        )}

        <AnimatePresence>
          {showSuccess && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="flex items-center gap-2 px-4 py-3.5 rounded-2xl text-sm font-semibold"
              style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}
            >
              <Check size={16} /> {showSuccess}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Horizontal pill navigation bar (>=44px touch targets on 390px phone) */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
          {([
            { id: 'HOME', label: myMembership ? 'Memberships' : 'Join', icon: Home },
            { id: 'FEED', label: 'Posts & Lounge', icon: Sparkles },
            { id: 'VAULT', label: 'Shop & Vault', icon: ShoppingBag },
            ...(isOwnProfile ? [{ id: 'MANAGE' as const, label: 'Studio', icon: Settings2 }] : []),
          ] as const).map(({ id, label, icon: Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className="shrink-0 min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2 transition-all"
                style={
                  active
                    ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                    : { background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                }
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* ── HOME / JOIN VIEW ───────────────────────────────────────────────── */}
        {view === 'HOME' && (
          <div className="space-y-12">
            {/* Tiers section */}
            <section ref={tiersRef} className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                    {myMembership ? 'Your seat' : 'Choose your seat'}
                  </span>
                  <h2 className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-3xl tracking-tight">
                    Memberships
                  </h2>
                </div>

                {/* Exact Monthly / Yearly switcher — ONLY rendered when creator configured an annualPrice */}
                {anyAnnualConfigured && (
                  <div
                    role="group"
                    aria-label="Billing interval"
                    className="inline-flex p-1 rounded-full"
                    style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                  >
                    <button
                      type="button"
                      onClick={() => setBillingCycle('MONTHLY')}
                      className="min-h-[38px] px-4 rounded-full text-xs font-semibold transition-all"
                      style={
                        activeCycle === 'MONTHLY'
                          ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                          : { color: BACKSTAGE_TOKENS.muted }
                      }
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('ANNUAL')}
                      className="min-h-[38px] px-4 rounded-full text-xs font-semibold transition-all"
                      style={
                        activeCycle === 'ANNUAL'
                          ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                          : { color: BACKSTAGE_TOKENS.muted }
                      }
                    >
                      Yearly
                    </button>
                  </div>
                )}
              </div>

              {!payoutStatus.payoutsEnabled && visibleTiers.some(t => t.price > 0) && (
                <div
                  className="p-4 rounded-2xl flex items-start gap-3 text-sm"
                  style={{ background: 'var(--pj-warning-soft)', border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text2 }}
                >
                  <AlertCircle size={18} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.warning }} />
                  <p className="m-0 leading-relaxed">
                    {isOwnProfile
                      ? 'Paid tiers are paused until you connect Stripe payouts in Studio → Payouts. Visitors can still join your free tier.'
                      : `${creatorShortName} is finishing Stripe Connect payout setup — paid tiers will open as soon as payouts are active. You can join free or follow now.`}
                  </p>
                </div>
              )}

              {displayTiers.length === 0 ? (
                <div
                  className="py-16 px-6 text-center rounded-[28px] space-y-3"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
                >
                  <p className="font-[family-name:var(--font-display)] font-semibold text-lg">
                    This Backstage is just getting started
                  </p>
                  <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    {isOwnProfile ? 'Open Studio to set up your membership tiers.' : 'Follow to be notified when membership opens.'}
                  </p>
                  {isOwnProfile && (
                    <button
                      type="button"
                      data-keep-dark="true"
                      onClick={() => setView('MANAGE')}
                      className="min-h-[44px] px-6 rounded-full text-sm font-bold text-white"
                      style={{ background: BACKSTAGE_TOKENS.gradBrand, boxShadow: BACKSTAGE_TOKENS.glowBrand }}
                    >
                      Set up tiers
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className={`grid grid-cols-1 md:grid-cols-2 ${
                    displayTiers.length >= 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'
                  } gap-4 items-stretch`}
                >
                  {displayTiers.map(tier => (
                    <SanctuaryTierCard
                      key={tier.id}
                      tier={tier}
                      billingCycle={activeCycle}
                      membership={myMembership?.tierId === tier.id ? myMembership : null}
                      anyActiveMembership={myMembership}
                      featured={!myMembership && tier.id === featuredTierId}
                      isLoading={isLoadingJoin}
                      payoutsReady={payoutStatus.payoutsEnabled}
                      onJoin={handleJoin}
                      onManage={() => setBillingModalOpen(true)}
                    />
                  ))}
                </div>
              )}

              {/* Transparent direct-to-creator split readout bar (matches Claude's Join board) */}
              {transparentSplit && splitTier && (
                <div
                  className="flex items-start sm:items-center gap-3.5 px-5 py-4 rounded-2xl"
                  style={{ background: BACKSTAGE_TOKENS.glass2 }}
                >
                  <Shield size={20} className="shrink-0 mt-0.5 sm:mt-0" style={{ color: BACKSTAGE_TOKENS.text }} />
                  <p className="m-0 text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    <strong style={{ color: BACKSTAGE_TOKENS.text }}>Paid straight to {creatorShortName}.</strong>{' '}
                    On {splitTier.name}: {transparentSplit.summaryLine}. Cancel any time in two taps — you keep access to the end of the period.
                  </p>
                </div>
              )}
            </section>

            {/* Campaign banner */}
            {displaySanctuary && (displaySanctuary.campaign?.isActive || isOwnProfile) && (
              <SanctuaryCampaignBanner
                sanctuary={displaySanctuary}
                isOwner={isOwnProfile}
                onContribute={contribute}
                onSave={saveSanctuary}
              />
            )}

            {/* Inside Backstage feed + sidebar */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                    A look inside
                  </span>
                  <h2 className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-3xl mt-0.5">
                    Recent in Backstage
                  </h2>
                </div>
                {postCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setView('FEED')}
                    className="text-sm font-semibold underline"
                    style={{ color: BACKSTAGE_TOKENS.text }}
                  >
                    See all {postCount} {postCount === 1 ? 'post' : 'posts'}
                  </button>
                )}
              </div>

              <SanctuaryInside
                sanctuaryId={creatorId}
                sanctuary={sanctuary}
                creatorName={creatorShortName}
                isOwner={isOwnProfile}
                membership={myMembership}
                tiers={visibleTiers}
                purchasedIds={purchasedIds}
                onPurchased={onPurchased}
                onJoinClick={scrollToTiers}
                onManageMembership={() => setBillingModalOpen(true)}
                onOpenVault={() => setView('VAULT')}
                onOpenPost={(post, unlocked) => setOpenedPost({ post, unlocked })}
                onCollectionsChanged={next => setSanctuary(prev => (prev ? { ...prev, collections: next } : prev))}
                onPostsCountChange={setPostCount}
              />
            </section>
          </div>
        )}

        {/* ── DEDICATED FEED VIEW ────────────────────────────────────────────── */}
        {view === 'FEED' && (
          <SanctuaryInside
            sanctuaryId={creatorId}
            sanctuary={sanctuary}
            creatorName={creatorShortName}
            isOwner={isOwnProfile}
            membership={myMembership}
            tiers={visibleTiers}
            purchasedIds={purchasedIds}
            onPurchased={onPurchased}
            onJoinClick={scrollToTiers}
            onManageMembership={() => setBillingModalOpen(true)}
            onOpenVault={() => setView('VAULT')}
            onOpenPost={(post, unlocked) => setOpenedPost({ post, unlocked })}
            onCollectionsChanged={next => setSanctuary(prev => (prev ? { ...prev, collections: next } : prev))}
            onPostsCountChange={setPostCount}
          />
        )}

        {/* ── SHOP & VAULT VIEW ──────────────────────────────────────────────── */}
        {view === 'VAULT' && (
          <SanctuaryVault
            sanctuaryId={creatorId}
            isOwner={isOwnProfile}
            membership={myMembership}
            purchasedIds={purchasedIds}
            memberDiscountPct={sanctuary?.memberShopDiscountPct || 0}
            onPurchased={onPurchased}
          />
        )}
      </div>

      {/* Mobile 390px sticky bottom Join CTA for visitors */}
      {!isOwnProfile && !myMembership && featuredTier && (
        <div
          className="sm:hidden fixed bottom-0 inset-x-0 z-40 px-4 py-3 border-t backdrop-blur-xl flex items-center justify-between gap-3"
          style={{ background: BACKSTAGE_TOKENS.bg, borderColor: BACKSTAGE_TOKENS.border }}
        >
          <div className="min-w-0">
            <div className="text-xs truncate" style={{ color: BACKSTAGE_TOKENS.faint }}>{featuredTier.name}</div>
            <div className="font-[family-name:var(--font-display)] font-bold text-base tabular-nums">
              {formatWholeOrExactUsd(featuredTier.price)}/mo
            </div>
          </div>
          <button
            type="button"
            data-keep-dark="true"
            onClick={scrollToTiers}
            className="min-h-[44px] px-6 rounded-full text-sm font-bold text-white shrink-0"
            style={{ background: BACKSTAGE_TOKENS.gradBrand, boxShadow: BACKSTAGE_TOKENS.glowBrand }}
          >
            Join Backstage
          </button>
        </div>
      )}

      {/* Self-serve Billing Modal (Upgrade / Downgrade / Yearly / 2-tap Cancel) */}
      {myMembership && (
        <BackstageBillingModal
          open={billingModalOpen}
          creatorName={creatorShortName}
          membership={myMembership}
          tiers={displayTiers}
          hasPlajahPlus={payoutStatus.hasPlajahPlus}
          onClose={() => setBillingModalOpen(false)}
          onChangePlan={handleChangePlan}
          onCancel={handleCancel}
          onResume={handleResume}
        />
      )}

      {/* Gated Post Detail View (matches Claude's Post board) */}
      {openedPost && (
        <BackstagePostView
          post={openedPost.post}
          creatorName={creatorShortName}
          sanctuaryName={sanctuaryName}
          isOwner={isOwnProfile}
          unlocked={openedPost.unlocked}
          tiers={visibleTiers}
          hasPlajahPlus={payoutStatus.hasPlajahPlus}
          collections={sanctuary?.collections || []}
          collectionPosts={
            openedPost.post.collectionId
              ? posts.filter(p => p.collectionId === openedPost.post.collectionId)
              : []
          }
          onClose={() => setOpenedPost(null)}
          onJoinTier={tier => {
            setOpenedPost(null);
            handleJoin(tier, activeCycle);
          }}
          onUnlockOnce={async post => {
            await purchaseSanctuaryUnlock({
              creatorId,
              itemId: post.id,
              itemType: 'POST',
              itemTitle: post.title || 'Backstage post',
              price: post.oneTimePrice || 0,
            });
          }}
          onSelectPost={nextPost =>
            setOpenedPost({
              post: nextPost,
              unlocked: isOwnProfile || nextPost.accessType === 'FREE' || Boolean(myMembership),
            })
          }
          onLike={post => {
            const uid = auth.currentUser?.uid;
            if (!uid) return;
            const liked = Boolean(post.likes?.includes(uid));
            likeSanctuaryPost(post.id, !liked);
          }}
          liked={Boolean(auth.currentUser?.uid && openedPost.post.likes?.includes(auth.currentUser.uid))}
        />
      )}
    </div>
  );
};

export default SanctuaryView;
