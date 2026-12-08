import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare, Calendar, Radio, Mic, Users, Lock, ChevronRight, Clock, Check, Folder, ShoppingBag,
} from 'lucide-react';
import type { SanctuaryEvent, Club } from '../../types';
import type {
  BackstageCollection,
  BackstageMembership,
  BackstagePost,
  BackstageSanctuary,
  BackstageTier,
} from '../../services/sanctuary/backstageTypes';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/backendService';
import { openClubRoom } from '../../services/halloween/pumpkinPatchClub';
import {
  hasAccess,
  listenToSanctuaryChat,
  listenToSanctuaryEvents,
  rsvpSanctuaryEvent,
} from '../../services/sanctuaryService';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';
import SanctuaryFeed from './SanctuaryFeed';
import SanctuaryChat from './SanctuaryChat';
import SanctuaryEvents from './SanctuaryEvents';

const EVENT_ICON: Record<SanctuaryEvent['type'], React.ReactNode> = {
  LIVESTREAM: <Radio size={14} />,
  AMA: <Mic size={14} />,
  WATCH_PARTY: <Users size={14} />,
  LISTENING: <Radio size={14} />,
  CALL: <Mic size={14} />,
};

interface Props {
  sanctuaryId: string;
  sanctuary?: BackstageSanctuary | null;
  creatorName?: string;
  isOwner?: boolean;
  membership: BackstageMembership | null;
  tiers: BackstageTier[];
  purchasedIds: Set<string>;
  onPurchased: (id: string) => void;
  onJoinClick: () => void;
  onManageMembership?: () => void;
  onOpenVault?: () => void;
  onOpenPost?: (post: BackstagePost, unlocked: boolean) => void;
  onCollectionsChanged?: (next: BackstageCollection[]) => void;
  onPostsCountChange?: (count: number) => void;
}

const SanctuaryInside: React.FC<Props> = ({
  sanctuaryId,
  sanctuary,
  creatorName = 'Creator',
  isOwner,
  membership,
  tiers,
  purchasedIds,
  onPurchased,
  onJoinClick,
  onManageMembership,
  onOpenVault,
  onOpenPost,
  onCollectionsChanged,
  onPostsCountChange,
}) => {
  const [events, setEvents] = useState<SanctuaryEvent[]>([]);
  const [recentChat, setRecentChat] = useState<Array<{ id: string; senderName: string; content: string }>>([]);
  const [subTab, setSubTab] = useState<'FEED' | 'COLLECTIONS' | 'LOUNGE' | 'EVENTS'>('FEED');
  const [linkedClubs, setLinkedClubs] = useState<Club[]>([]);
  const uid = auth.currentUser?.uid;

  useEffect(() => listenToSanctuaryEvents(sanctuaryId, setEvents), [sanctuaryId]);

  const canChat = Boolean(isOwner || membership);
  useEffect(() => {
    if (!canChat) return;
    return listenToSanctuaryChat(sanctuaryId, msgs => {
      setRecentChat(msgs.slice(-3).map(m => ({ id: m.id, senderName: m.senderName, content: m.content })));
    });
  }, [sanctuaryId, canChat]);

  useEffect(() => {
    let live = true;
    getDocs(query(collection(db, 'clubs'), where('sanctuaryId', '==', sanctuaryId), where('isOfficial', '==', true)))
      .then(snap => {
        if (live) setLinkedClubs(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Club, 'id'>) })));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [sanctuaryId]);

  const ctx = useMemo(
    () => ({ isOwner, membership, purchasedItemIds: purchasedIds }),
    [isOwner, membership, purchasedIds],
  );
  const nextEvent = useMemo(
    () => events.filter(e => e.scheduledAt >= Date.now() - 3600_000).sort((a, b) => a.scheduledAt - b.scheduledAt)[0],
    [events],
  );
  const collections = sanctuary?.collections || [];
  const activeTier = useMemo(() => tiers.find(t => t.id === membership?.tierId) || null, [tiers, membership?.tierId]);
  const hasAnnualSwitch = Boolean(
    membership && membership.billingCycle !== 'ANNUAL' && activeTier && Number(activeTier.annualPrice) > 0,
  );

  const navItems: Array<{ id: typeof subTab; label: string; count?: string }> = [
    { id: 'FEED', label: 'Posts' },
    { id: 'COLLECTIONS', label: 'Collections', count: collections.length ? String(collections.length) : undefined },
    { id: 'LOUNGE', label: 'Lounge' },
    { id: 'EVENTS', label: 'Events', count: events.length ? String(events.length) : undefined },
  ];

  return (
    <div className="flex flex-col lg:flex-row gap-7 items-start">
      {/* Main column */}
      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Sub-navigation pill rail */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
          {navItems.map(item => {
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className="min-h-[42px] px-4 rounded-full text-sm font-semibold shrink-0 inline-flex items-center gap-2 transition-all"
                style={
                  active
                    ? { background: BACKSTAGE_TOKENS.glass3, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                    : { background: 'transparent', border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                }
              >
                <span>{item.label}</span>
                {item.count && <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>{item.count}</span>}
              </button>
            );
          })}
        </div>

        {subTab === 'FEED' && (
          <SanctuaryFeed
            sanctuaryId={sanctuaryId}
            sanctuary={sanctuary}
            creatorName={creatorName}
            isOwner={isOwner}
            membership={membership}
            tiers={tiers}
            purchasedIds={purchasedIds}
            onPurchased={onPurchased}
            onOpenPost={onOpenPost}
            onUpgradeClick={onJoinClick}
            onCollectionsChanged={onCollectionsChanged}
            onPostsCountChange={onPostsCountChange}
          />
        )}

        {subTab === 'COLLECTIONS' && (
          <div className="space-y-4">
            {collections.length === 0 ? (
              <div
                className="p-10 rounded-[24px] text-center"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
              >
                <Folder size={28} className="mx-auto mb-2" style={{ color: BACKSTAGE_TOKENS.faint }} />
                <p className="font-[family-name:var(--font-display)] font-semibold text-lg" style={{ color: BACKSTAGE_TOKENS.text }}>
                  No collections yet
                </p>
                <p className="text-sm mt-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  {isOwner ? 'Group related demos, tutorials, or episodes into collections in Studio or the post composer.' : 'Series and albums organized by the creator will appear here.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {collections.map(col => (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => setSubTab('FEED')}
                    className="text-left p-5 rounded-[24px] space-y-2 transition-all"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
                  >
                    <span className="text-xs font-bold uppercase tracking-[0.14em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                      Collection
                    </span>
                    <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg" style={{ color: BACKSTAGE_TOKENS.text }}>
                      {col.title}
                    </h3>
                    {col.description && (
                      <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                        {col.description}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'LOUNGE' && (
          <SanctuaryChat
            sanctuaryId={sanctuaryId}
            canChat={canChat}
            lockReason={tiers.length ? 'Join a tier to enter the lounge' : 'Members-only lounge'}
            channels={[
              { id: undefined, label: 'Members Lounge', canAccess: canChat },
              ...tiers
                .filter(t => t.hasPrivateChat && !t.archived)
                .map(t => ({
                  id: t.id,
                  label: t.name,
                  canAccess: Boolean(isOwner || membership?.tierId === t.id),
                })),
            ]}
          />
        )}

        {subTab === 'EVENTS' && (
          <SanctuaryEvents
            sanctuaryId={sanctuaryId}
            isOwner={isOwner}
            membership={membership}
            purchasedIds={purchasedIds}
          />
        )}

        {/* Official linked clubs */}
        {linkedClubs.map(club => (
          <section key={club.id} className="space-y-3 pt-2">
            <div className="flex items-baseline justify-between">
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg" style={{ color: BACKSTAGE_TOKENS.text }}>
                {club.name}
              </h3>
              <span className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.faint }}>Official club</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(club.channels ?? []).filter(c => c.type !== 'EVENTS').map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => openClubRoom(club.id, c.id)}
                  className="text-left rounded-2xl px-4 py-3.5 min-h-[52px] flex items-center gap-3 transition-colors"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                >
                  <MessageSquare size={16} style={{ color: BACKSTAGE_TOKENS.eyebrow }} className="shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate" style={{ color: BACKSTAGE_TOKENS.text }}>{c.name}</div>
                    {c.description && <div className="text-xs truncate" style={{ color: BACKSTAGE_TOKENS.faint }}>{c.description}</div>}
                  </div>
                  <ChevronRight size={15} style={{ color: BACKSTAGE_TOKENS.faint }} className="shrink-0" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Right sidebar matching Claude's Feed board */}
      <aside className="w-full lg:w-[300px] shrink-0 space-y-4">
        {/* Your membership card */}
        {membership && !isOwner && (
          <section
            className="p-5 rounded-[24px] space-y-3"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
          >
            <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
              Your membership
            </span>
            <div className="flex items-center gap-2.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: membership.tierColor || BACKSTAGE_TOKENS.magenta }}
              />
              <span className="font-[family-name:var(--font-display)] font-semibold text-lg" style={{ color: BACKSTAGE_TOKENS.text }}>
                {membership.tierName || 'Member'}
              </span>
            </div>
            <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
              {activeTier && activeTier.price > 0
                ? `$${activeTier.price} a month`
                : 'Free tier'}
              {membership.renewsAt
                ? ` · ${membership.cancelAtPeriodEnd ? 'ends' : 'renews'} ${new Date(membership.renewsAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
                : ''}
              <br />
              Member since {new Date(membership.startedAt || Date.now()).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onManageMembership}
                className="min-h-[40px] px-4 rounded-full text-xs font-semibold"
                style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
              >
                Manage
              </button>
              {hasAnnualSwitch && (
                <button
                  type="button"
                  onClick={onManageMembership}
                  className="min-h-[40px] px-4 rounded-full text-xs font-semibold"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
                >
                  Switch to yearly
                </button>
              )}
            </div>
          </section>
        )}

        {/* Next event card */}
        {nextEvent && (() => {
          const open = hasAccess({ accessType: nextEvent.accessType, requiredTierIds: nextEvent.requiredTierIds }, nextEvent.id, ctx);
          const going = Boolean(uid && nextEvent.attendeeIds?.includes(uid));
          return (
            <section
              className="p-5 rounded-[24px] space-y-2.5"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
            >
              <span className="text-xs font-bold uppercase tracking-[0.16em] inline-flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                {EVENT_ICON[nextEvent.type]} Next up
              </span>
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-base leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
                {nextEvent.title}
              </h3>
              <p className="text-xs flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.muted }}>
                <Clock size={12} />
                {new Date(nextEvent.scheduledAt).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                {' · '}
                {nextEvent.attendeeIds?.length || 0} going
              </p>
              {open ? (
                <button
                  type="button"
                  onClick={() => rsvpSanctuaryEvent(nextEvent.id, !going)}
                  className="w-full min-h-[42px] rounded-full text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                  style={
                    going
                      ? { background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }
                      : { border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                  }
                >
                  {going ? <><Check size={14} /> I'm going</> : 'RSVP'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onJoinClick}
                  className="w-full min-h-[42px] rounded-full text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  <Lock size={13} /> Join to attend
                </button>
              )}
            </section>
          );
        })()}

        {/* Lounge preview card */}
        <section
          className="p-5 rounded-[24px] space-y-3"
          style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
              Lounge
            </span>
            <span className="text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.success }}>
              {canChat ? 'Open' : 'Members'}
            </span>
          </div>
          {canChat && recentChat.length > 0 ? (
            <div className="space-y-2">
              {recentChat.map(m => (
                <p key={m.id} className="text-sm leading-snug line-clamp-2" style={{ color: BACKSTAGE_TOKENS.muted }}>
                  <strong style={{ color: BACKSTAGE_TOKENS.text }}>{m.senderName}</strong> {m.content}
                </p>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
              Real-time chat with {creatorName} and the Backstage community.
            </p>
          )}
          <button
            type="button"
            onClick={() => (canChat ? setSubTab('LOUNGE') : onJoinClick())}
            className="text-sm font-semibold inline-flex items-center gap-1 min-h-[36px]"
            style={{ color: BACKSTAGE_TOKENS.text }}
          >
            {canChat ? 'Open the lounge' : 'Join to enter lounge'} <ChevronRight size={14} />
          </button>
        </section>

        {/* Shop & Vault card */}
        {onOpenVault && (
          <button
            type="button"
            onClick={onOpenVault}
            className="w-full text-left p-5 rounded-[24px] flex items-center gap-3.5 transition-all"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
          >
            <div
              className="w-12 h-12 rounded-2xl shrink-0 flex items-center justify-center"
              style={{ background: BACKSTAGE_TOKENS.glass3, color: BACKSTAGE_TOKENS.eyebrow }}
            >
              <ShoppingBag size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-xs block" style={{ color: BACKSTAGE_TOKENS.faint }}>
                Shop & Vault{sanctuary?.memberShopDiscountPct ? ` · members ${sanctuary.memberShopDiscountPct}% off` : ''}
              </span>
              <span className="font-[family-name:var(--font-display)] font-semibold text-base block truncate" style={{ color: BACKSTAGE_TOKENS.text }}>
                Browse digital drops & perks
              </span>
            </div>
            <ChevronRight size={16} style={{ color: BACKSTAGE_TOKENS.faint }} />
          </button>
        )}
      </aside>
    </div>
  );
};

export default SanctuaryInside;
