// components/productionRooms/RoomScopePanel.tsx — Visibility scoping, people/guest invites,
// roster sync, alert preferences, and owner storage quota breakdown for a Production Room.

import React, { useState } from 'react';
import {
  Lock, Users, Building2, Globe, UserPlus, Trash2, RefreshCw, Bell, BellOff,
  HardDrive, Shield, Search, Loader2, Check,
} from 'lucide-react';
import type {
  ProductionRoom,
  ProductionRoomAlertLevel,
  ProductionRoomMemberInfo,
  ProductionRoomQuotaSummary,
  ProductionRoomVisibility,
  UserProfile,
} from '../../types';
import { auth } from '../../services/firebase';
import { searchUserProfilesSafe } from '../../services/searchUsersSafe';
import {
  formatStorageBytes,
  inviteToProductionRoom,
  removeProductionRoomInvite,
  setProductionRoomAlertPrefs,
  syncProductionRoomRoster,
  updateProductionRoom,
} from '../../services/productionRoomClient';

export interface RoomScopePanelProps {
  room: ProductionRoom;
  members: ProductionRoomMemberInfo[];
  quota: ProductionRoomQuotaSummary | null;
  canManage: boolean;
  onUpdated: () => Promise<void> | void;
}

const VISIBILITY_OPTIONS: Array<{
  id: ProductionRoomVisibility;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  onlyWhen?: (room: ProductionRoom) => boolean;
}> = [
  {
    id: 'INVITE_ONLY',
    label: 'Private · Invite-Only',
    desc: 'Default. Only the owner, leads, and explicitly invited collaborators can enter or see assets.',
    icon: Lock,
  },
  {
    id: 'SUBGROUP',
    label: 'Subgroup Roster',
    desc: 'Everyone in this department or enrolled in this classroom automatically belongs to the room.',
    icon: Users,
    onlyWhen: r => r.subgroupKind === 'department' || r.subgroupKind === 'classroom',
  },
  {
    id: 'ORG_MEMBERS',
    label: 'Organization / Team',
    desc: 'All active members of this organization (or staff seats of this business) can collaborate here.',
    icon: Building2,
    onlyWhen: r => r.ownerScopeKind === 'org' || r.ownerScopeKind === 'business',
  },
  {
    id: 'PUBLIC',
    label: 'Public (View & Discuss)',
    desc: 'Anyone on Plajah can view and join live discussion. Uploading & recording stays limited to members.',
    icon: Globe,
  },
];

const SOURCE_STYLE: Record<string, string> = {
  OWNER: 'bg-small-orange/20 text-small-orange',
  LEAD: 'bg-amber-500/20 text-amber-300',
  DEPARTMENT: 'bg-cyan-500/20 text-cyan-300',
  CLASSROOM: 'bg-violet-500/20 text-violet-300',
  ORG: 'bg-emerald-500/20 text-emerald-300',
  BUSINESS_STAFF: 'bg-sky-500/20 text-sky-300',
  INVITED: 'bg-white/10 text-white/75',
};

export const RoomScopePanel: React.FC<RoomScopePanelProps> = ({
  room,
  members,
  quota,
  canManage,
  onUpdated,
}) => {
  const myUid = auth.currentUser?.uid || '';
  const myAlertLevel: ProductionRoomAlertLevel = (room.alertPrefs && room.alertPrefs[myUid]) || 'ALL';

  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  // Invite search state
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<UserProfile[]>([]);
  const [searching, setSearching] = useState(false);

  const runSearch = async (q: string) => {
    setQueryText(q);
    if (q.trim().length < 2) { setResults([]); return; }
    setSearching(true);
    try {
      const found = await searchUserProfilesSafe(q.trim(), 10);
      setResults(found);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const changeVisibility = async (visibility: ProductionRoomVisibility) => {
    if (!canManage || visibility === room.visibility) return;
    setBusy('vis'); setError(''); setNote('');
    try {
      await updateProductionRoom(room.id, { visibility });
      setNote(`Room access updated to ${VISIBILITY_OPTIONS.find(v => v.id === visibility)?.label}.`);
      await onUpdated();
    } catch (e: any) {
      setError(e?.message || 'Could not update visibility.');
    } finally {
      setBusy('');
    }
  };

  const inviteUser = async (uid: string) => {
    if (!canManage) return;
    setBusy(`inv:${uid}`); setError(''); setNote('');
    try {
      await inviteToProductionRoom(room.id, [uid]);
      setQueryText('');
      setResults([]);
      setNote('Collaborator added and notified.');
      await onUpdated();
    } catch (e: any) {
      setError(e?.message || 'Could not invite user.');
    } finally {
      setBusy('');
    }
  };

  const removeInvite = async (targetUid: string) => {
    if (!canManage) return;
    setBusy(`rm:${targetUid}`); setError(''); setNote('');
    try {
      await removeProductionRoomInvite(room.id, targetUid);
      setNote('Invite removed.');
      await onUpdated();
    } catch (e: any) {
      setError(e?.message || 'Could not remove collaborator.');
    } finally {
      setBusy('');
    }
  };

  const syncRoster = async () => {
    setBusy('sync'); setError(''); setNote('');
    try {
      await syncProductionRoomRoster(room.id);
      setNote('Roster synced with current organization / classroom membership.');
      await onUpdated();
    } catch (e: any) {
      setError(e?.message || 'Roster sync failed.');
    } finally {
      setBusy('');
    }
  };

  const changeAlerts = async (level: ProductionRoomAlertLevel) => {
    setBusy('alerts'); setError(''); setNote('');
    try {
      await setProductionRoomAlertPrefs(room.id, level);
      setNote('Alert preferences saved.');
      await onUpdated();
    } catch (e: any) {
      setError(e?.message || 'Could not save alert settings.');
    } finally {
      setBusy('');
    }
  };

  const visibleOptions = VISIBILITY_OPTIONS.filter(o => !o.onlyWhen || o.onlyWhen(room));
  const memberSet = new Set(room.memberUids || []);

  return (
    <div className="h-full overflow-y-auto p-4 lg:p-6 space-y-6 max-w-4xl mx-auto">
      {error && <div role="alert" className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">{error}</div>}
      {note && <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200">{note}</div>}

      {/* 1. Visibility & Scoping */}
      <section className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white">Room Access & Scoping</h3>
            <p className="text-xs text-white/50 mt-0.5">
              Private and invite-only by default. Widen to your department, classroom, organization, or public whenever ready.
            </p>
          </div>
          {!canManage && (
            <span className="px-2.5 py-1 rounded-full bg-white/5 text-[10px] font-bold text-white/50">Lead-managed</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {visibleOptions.map(opt => {
            const active = room.visibility === opt.id;
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!canManage || !!busy}
                onClick={() => void changeVisibility(opt.id)}
                className={`text-left p-3.5 rounded-2xl border transition-all ${
                  active
                    ? 'border-small-orange bg-small-orange/10'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06] disabled:opacity-60'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Icon className={`w-4 h-4 ${active ? 'text-small-orange' : 'text-white/55'}`} />
                  <span>{opt.label}</span>
                  {active && <Check className="w-3.5 h-3.5 text-small-orange ml-auto" />}
                </div>
                <p className="text-[11px] text-white/55 mt-1.5 leading-snug">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Invite Collaborators (internal or external guests) */}
      {canManage && (
        <section className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-3">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-small-orange" /> Invite Collaborators
            </h3>
            <p className="text-xs text-white/50 mt-0.5">
              Invited people (including external guests) can chat, upload, record, edit the Tutto board, and review inside this room only—isolated from the rest of your org.
            </p>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-white/35 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={queryText}
              onChange={e => void runSearch(e.target.value)}
              placeholder="Search people by name or handle..."
              className="w-full pl-9 pr-4 py-2.5 rounded-2xl bg-black/40 border border-white/10 text-xs text-white placeholder:text-white/35 outline-none focus:border-small-orange/60"
            />
            {searching && <Loader2 className="w-4 h-4 animate-spin text-white/50 absolute right-3 top-1/2 -translate-y-1/2" />}
          </div>
          {results.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {results.map(u => {
                const uid = u.uid || (u as any).id;
                const already = memberSet.has(uid);
                return (
                  <div key={uid} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10">
                    {u.photoURL ? (
                      <img src={u.photoURL} alt="" className="w-7 h-7 rounded-full object-cover" />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-white/10 grid place-items-center text-[10px] font-bold text-white/70">
                        {(u.displayName || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{u.displayName || 'Plajah Member'}</p>
                      {(u as any).handle && <p className="text-[10px] text-white/45">@{(u as any).handle}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={already || busy === `inv:${uid}`}
                      onClick={() => void inviteUser(uid)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold ${
                        already ? 'bg-white/10 text-white/45' : 'bg-small-orange text-black hover:brightness-110'
                      }`}
                    >
                      {already ? 'In room' : busy === `inv:${uid}` ? 'Adding...' : 'Invite'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 3. Active Members Roster */}
      <section className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white">Room Members ({members.length})</h3>
            <p className="text-xs text-white/50 mt-0.5">Automatically stays in sync with your org, department, business, or classroom roster.</p>
          </div>
          <button
            type="button"
            disabled={busy === 'sync'}
            onClick={() => void syncRoster()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-[11px] font-bold text-white/80"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} /> Sync Roster
          </button>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {members.map(m => {
            const isExplicitInvite = (room.invitedUids || []).includes(m.uid);
            return (
              <div key={m.uid} className="py-2.5 flex items-center gap-3">
                {m.photoURL ? (
                  <img src={m.photoURL} alt="" className="w-8 h-8 rounded-full object-cover" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-white/10 grid place-items-center text-xs font-bold text-white/70">
                    {m.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white truncate">
                    {m.displayName} {m.uid === myUid ? <span className="text-white/40 font-normal">(You)</span> : null}
                  </p>
                  <div className="flex items-center gap-1 flex-wrap mt-1">
                    {m.sources.map(src => (
                      <span key={src} className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${SOURCE_STYLE[src] || 'bg-white/10 text-white/60'}`}>
                        {src.replace('_', ' ')}
                      </span>
                    ))}
                  </div>
                </div>
                {canManage && isExplicitInvite && m.uid !== room.ownerUid && (
                  <button
                    type="button"
                    disabled={busy === `rm:${m.uid}`}
                    onClick={() => void removeInvite(m.uid)}
                    className="p-2 rounded-xl text-white/45 hover:text-rose-300 hover:bg-rose-500/10"
                    title="Remove invited collaborator"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Team Content Alerts + Storage Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            {myAlertLevel === 'MUTED' ? <BellOff className="w-4 h-4 text-white/45" /> : <Bell className="w-4 h-4 text-small-orange" />}
            Your Content Alerts
          </h3>
          <p className="text-xs text-white/50">
            Get notified when teammates upload assets, save recordings, share Tutto board checkpoints, or request reviews.
          </p>
          <div className="flex flex-col gap-1.5">
            {([
              ['ALL', 'All new content & activity'],
              ['MENTIONS_AND_REVIEWS', 'Review requests & invites only'],
              ['MUTED', 'Mute this room'],
            ] as Array<[ProductionRoomAlertLevel, string]>).map(([lvl, lbl]) => (
              <button
                key={lvl}
                type="button"
                disabled={busy === 'alerts'}
                onClick={() => void changeAlerts(lvl)}
                className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  myAlertLevel === lvl ? 'border-small-orange bg-small-orange/15 text-white' : 'border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/[0.07]'
                }`}
              >
                <span>{lbl}</span>
                {myAlertLevel === lvl && <Check className="w-3.5 h-3.5 text-small-orange" />}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-small-orange" /> Allocated Storage
          </h3>
          <p className="text-xs text-white/50">
            Files and studio recordings in this room count against the owning{' '}
            {room.ownerScopeKind === 'user' ? 'account' : room.ownerScopeKind === 'business' ? 'business owner' : 'organization'}&apos;s existing Content HQ storage allocation.
          </p>
          {quota && (
            <div className="space-y-2 pt-1 text-xs">
              <div className="flex justify-between text-white/75">
                <span>This room</span>
                <strong>{formatStorageBytes(quota.roomBytes)}</strong>
              </div>
              <div className="flex justify-between text-white/75">
                <span>Total {room.ownerScopeKind} Content HQ used</span>
                <strong>{formatStorageBytes(quota.usedBytes)}</strong>
              </div>
              <div className="flex justify-between text-white/55">
                <span>Total allocated cap</span>
                <span>{quota.capBytes > 0 ? formatStorageBytes(quota.capBytes) : 'Unlimited / Plan-managed'}</span>
              </div>
            </div>
          )}
          <div className="pt-1 flex items-center gap-2 text-[11px] text-white/45">
            <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Private room files stay isolated from non-member org admins and staff.</span>
          </div>
        </section>
      </div>
    </div>
  );
};

export default RoomScopePanel;
