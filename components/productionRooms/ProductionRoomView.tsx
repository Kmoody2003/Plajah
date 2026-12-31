// components/productionRooms/ProductionRoomView.tsx — Persistent Production Room Shell.
// Unifies 5 tabs over existing Plajah subsystems:
//   1. CHAT   — Dedicated persistent room chat (ChatWindow + HuddleBanner)
//   2. ASSETS — Scoped Platform Asset Manager + Content HQ Review (HqReviewPanel)
//   3. BOARD  — Tela-backed Collaborative Board (RoomBoardTab)
//   4. STAGE  — Reworked Elevate Live Discussion & Video/Audio Recorder (ProductionLiveStage)
//   5. PEOPLE — Visibility scoping, invites, roster sync, alert preferences & owner storage

import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, MessageSquare, FolderKanban, PenTool, Radio, Users,
  Lock, Globe, Building2, Bell, BellOff, Loader2, HardDrive,
} from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../../services/firebase';
import type { ChatRoom, ProductionRoom, ProductionRoomQuotaSummary, UserProfile } from '../../types';
import {
  fetchProductionRoomDetail,
  formatStorageBytes,
  setProductionRoomAlertPrefs,
  type ProductionRoomDetail,
  type ProductionRoomTab,
} from '../../services/productionRoomClient';
import ChatWindow from '../ChatWindow';
import RoomAssetsTab from './RoomAssetsTab';
import RoomScopePanel from './RoomScopePanel';

const RoomBoardTab = lazy(() => import('./RoomBoardTab'));
const ProductionLiveStage = lazy(() => import('./ProductionLiveStage'));

export interface ProductionRoomViewProps {
  roomId: string;
  initialTab?: ProductionRoomTab;
  initialItemId?: string | null;
  currentUserProfile?: UserProfile;
  onBack?: () => void;
}

function visibilityBadge(v: ProductionRoom['visibility']) {
  if (v === 'PUBLIC') return { label: 'Public', icon: Globe, cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' };
  if (v === 'ORG_MEMBERS') return { label: 'Org / Team', icon: Building2, cls: 'bg-sky-500/15 text-sky-300 border-sky-400/30' };
  if (v === 'SUBGROUP') return { label: 'Scoped Group', icon: Users, cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30' };
  return { label: 'Invite-Only', icon: Lock, cls: 'bg-white/10 text-white/75 border-white/15' };
}

export const ProductionRoomView: React.FC<ProductionRoomViewProps> = ({
  roomId,
  initialTab = 'CHAT',
  initialItemId = null,
  currentUserProfile,
  onBack,
}) => {
  const [tab, setTab] = useState<ProductionRoomTab>(initialTab);
  const [focusItemId, setFocusItemId] = useState<string | null>(initialItemId);
  const [stagePreset, setStagePreset] = useState<'VIDEO' | 'AUDIO' | 'SOLO_RECORD' | null>(null);
  const [detail, setDetail] = useState<ProductionRoomDetail | null>(null);
  const [chatRoom, setChatRoom] = useState<ChatRoom | null>(null);
  const [quota, setQuota] = useState<ProductionRoomQuotaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { setTab(initialTab); }, [initialTab, roomId]);
  useEffect(() => { setFocusItemId(initialItemId); }, [initialItemId, roomId]);

  const loadDetail = useCallback(async () => {
    setError('');
    try {
      const d = await fetchProductionRoomDetail(roomId);
      setDetail(d);
      setQuota(d.quota);
    } catch (e: any) {
      setError(e?.message || 'Could not open this Production Room.');
    } finally {
      setLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    setLoading(true);
    void loadDetail();
  }, [loadDetail]);

  // Live subscription to room metadata (active live sessions, last activity, visibility, boards)
  useEffect(() => {
    if (!roomId) return;
    return onSnapshot(
      doc(db, 'productionRooms', roomId),
      snap => {
        if (!snap.exists()) return;
        const next = { ...(snap.data() as any), id: snap.id } as ProductionRoom;
        setDetail(prev => (prev ? { ...prev, room: next } : prev));
      },
      () => { /* server detail fetch remains source of truth */ },
    );
  }, [roomId]);

  // Live subscription to the linked chat_rooms document
  const chatRoomId = detail?.room.chatRoomId;
  useEffect(() => {
    if (!chatRoomId) { setChatRoom(null); return; }
    return onSnapshot(
      doc(db, 'chat_rooms', chatRoomId),
      snap => {
        if (snap.exists()) setChatRoom({ ...(snap.data() as any), id: snap.id } as ChatRoom);
      },
      () => {},
    );
  }, [chatRoomId]);

  const myUid = auth.currentUser?.uid || '';
  const room = detail?.room || null;
  const myAlertLevel = (room?.alertPrefs && room.alertPrefs[myUid]) || 'ALL';

  const quickToggleMute = async () => {
    if (!room) return;
    const next = myAlertLevel === 'MUTED' ? 'ALL' : 'MUTED';
    try {
      const res = await setProductionRoomAlertPrefs(room.id, next);
      setDetail(prev => (prev ? { ...prev, room: { ...prev.room, alertPrefs: res.alertPrefs } } : prev));
    } catch { /* ignore */ }
  };

  if (loading && !room) {
    return (
      <div className="h-full min-h-[420px] bg-[#0a0a10] text-white flex items-center justify-center gap-2 text-xs text-white/60">
        <Loader2 className="w-4 h-4 animate-spin text-small-orange" /> Opening Production Room...
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="h-full min-h-[420px] bg-[#0a0a10] text-white flex flex-col items-center justify-center p-6 text-center gap-3">
        <Lock className="w-8 h-8 text-small-orange" />
        <p className="text-sm font-bold">{error}</p>
        {onBack && (
          <button type="button" onClick={onBack} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold">
            Go Back
          </button>
        )}
      </div>
    );
  }

  if (!room || !detail) return null;

  const vis = visibilityBadge(room.visibility);
  const VisIcon = vis.icon;
  const scopeTrail = [
    room.ownerLabel || (room.ownerScopeKind === 'user' ? 'Personal' : room.ownerScopeKind === 'business' ? 'Business' : 'Organization'),
    room.subgroupLabel || (room.subgroupKind !== 'none' ? room.subgroupKind : ''),
  ].filter(Boolean).join(' › ');

  const TABS: Array<{ id: ProductionRoomTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }> = [
    { id: 'CHAT', label: 'Chat', icon: MessageSquare },
    { id: 'ASSETS', label: 'Assets & Review', icon: FolderKanban },
    { id: 'BOARD', label: 'Tutto Board', icon: PenTool, badge: detail.boards.length > 1 ? String(detail.boards.length) : undefined },
    { id: 'STAGE', label: 'Studio & Live', icon: Radio, badge: room.activeSession ? 'LIVE' : undefined },
    { id: 'PEOPLE', label: 'People & Scope', icon: Users, badge: String(room.memberUids?.length || 1) },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0a0a10] text-white">
      {/* Studio Header */}
      <header className="shrink-0 px-4 py-3 border-b border-white/10 bg-[#11111a] flex flex-wrap items-center gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-white/80"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-base font-black tracking-tight truncate">{room.title}</h2>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${vis.cls}`}>
              <VisIcon className="w-3 h-3" /> {vis.label}
            </span>
            {room.activeSession && (
              <button
                type="button"
                onClick={() => setTab('STAGE')}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-black uppercase tracking-wider animate-pulse"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                {room.activeSession.recording ? 'Recording' : 'Live'} · {room.activeSession.hostName}
              </button>
            )}
          </div>
          <p className="text-[11px] text-white/45 truncate mt-0.5">
            {scopeTrail}
            {room.lastActivitySummary ? ` · ${room.lastActivitySummary}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {quota && (
            <button
              type="button"
              onClick={() => setTab('ASSETS')}
              title="Room storage runs against the owner's allocated Content HQ storage"
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 text-[11px] text-white/70 hover:bg-white/10"
            >
              <HardDrive className="w-3.5 h-3.5 text-small-orange" />
              <span>{formatStorageBytes(quota.roomBytes)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void quickToggleMute()}
            title={myAlertLevel === 'MUTED' ? 'Unmute team content alerts' : 'Mute team content alerts'}
            className={`p-2 rounded-xl border transition-colors ${
              myAlertLevel === 'MUTED'
                ? 'bg-white/[0.04] border-white/10 text-white/40 hover:text-white'
                : 'bg-small-orange/15 border-small-orange/30 text-small-orange hover:bg-small-orange/25'
            }`}
          >
            {myAlertLevel === 'MUTED' ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
          </button>
          {detail.canManage && (
            <button
              type="button"
              onClick={() => setTab('PEOPLE')}
              className="px-3 py-1.5 rounded-xl bg-small-orange text-black text-xs font-black hover:brightness-110"
            >
              Scope & Invite
            </button>
          )}
        </div>
      </header>

      {/* Tab Rail */}
      <nav className="shrink-0 px-4 py-2 border-b border-white/10 bg-[#0d0d15] flex items-center gap-1.5 overflow-x-auto">
        {TABS.map(t => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                active
                  ? 'bg-small-orange text-black shadow-lg shadow-small-orange/20'
                  : 'bg-white/[0.04] text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {t.badge && (
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                  t.badge === 'LIVE'
                    ? (active ? 'bg-black/20 text-black' : 'bg-rose-500 text-white')
                    : (active ? 'bg-black/15 text-black' : 'bg-white/10 text-white/75')
                }`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Active Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {tab === 'CHAT' && (
          chatRoom ? (
            <ChatWindow
              room={chatRoom}
              currentUserProfile={currentUserProfile}
              readOnly={!detail.canCollaborate}
              onOpenCollab={boardId => {
                setFocusItemId(boardId);
                setTab('BOARD');
              }}
              onStartVideo={() => {
                setStagePreset('VIDEO');
                setTab('STAGE');
              }}
              onStartAudio={() => {
                setStagePreset('AUDIO');
                setTab('STAGE');
              }}
            />
          ) : (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-white/50">
              <Loader2 className="w-4 h-4 animate-spin" /> Connecting to room chat...
            </div>
          )
        )}

        {tab === 'ASSETS' && (
          <RoomAssetsTab
            room={room}
            canCollaborate={detail.canCollaborate}
            initialAssetId={focusItemId}
            onQuotaChange={setQuota}
            onOpenStage={() => {
              setStagePreset('SOLO_RECORD');
              setTab('STAGE');
            }}
          />
        )}

        {tab === 'BOARD' && (
          <Suspense fallback={<div className="h-full flex items-center justify-center text-xs text-white/50"><Loader2 className="w-4 h-4 animate-spin mr-2" /> Opening Tutto board...</div>}>
            <RoomBoardTab
              room={room}
              boards={detail.boards}
              canCollaborate={detail.canCollaborate}
              initialBoardId={focusItemId}
              onBoardsChanged={() => { void loadDetail(); }}
            />
          </Suspense>
        )}

        {tab === 'STAGE' && (
          <Suspense fallback={<div className="h-full flex items-center justify-center text-xs text-white/50"><Loader2 className="w-4 h-4 animate-spin mr-2" /> Opening Production Studio...</div>}>
            <ProductionLiveStage
              room={room}
              canCollaborate={detail.canCollaborate}
              canManage={detail.canManage}
              quota={quota}
              initialMode={stagePreset || undefined}
              onRecordingSaved={assetId => {
                setFocusItemId(assetId);
                setTab('ASSETS');
                void loadDetail();
              }}
            />
          </Suspense>
        )}

        {tab === 'PEOPLE' && (
          <RoomScopePanel
            room={room}
            members={detail.members}
            quota={quota}
            canManage={detail.canManage}
            onUpdated={loadDetail}
          />
        )}
      </div>
    </div>
  );
};

export default ProductionRoomView;
