// components/productionRooms/ProductionRoomPicker.tsx — Reusable launcher & multi-room switcher
// embedded inside User Hub, Organization (Elevate), Small Business, Department, and Classroom views.
// Ensures the entity's default Production Room is ON by default (private & invite-only) and lets
// leads spin up additional project-specific Production Rooms under the same scope.

import React, { useCallback, useEffect, useState } from 'react';
import { Clapperboard, Plus, Lock, Users, Building2, Globe, Radio, Loader2, ArrowRight, X } from 'lucide-react';
import type {
  ProductionRoom,
  ProductionRoomOwnerKind,
  ProductionRoomSubgroupKind,
  ProductionRoomVisibility,
  UserProfile,
} from '../../types';
import {
  createProductionRoom,
  ensureDefaultProductionRoom,
  listScopeProductionRooms,
} from '../../services/productionRoomClient';
import ProductionRoomView from './ProductionRoomView';

export interface ProductionRoomPickerProps {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  ownerLabel?: string;
  subgroupKind?: ProductionRoomSubgroupKind;
  subgroupId?: string;
  subgroupLabel?: string;
  canCreate?: boolean;
  currentUserProfile?: UserProfile;
  /** Compact inline mode opens the room in a full overlay; embedded mode renders inline inside a tab. */
  mode?: 'embedded' | 'card';
}

function visIcon(v: ProductionRoomVisibility) {
  if (v === 'PUBLIC') return <Globe className="w-3 h-3 text-emerald-300" />;
  if (v === 'ORG_MEMBERS') return <Building2 className="w-3 h-3 text-sky-300" />;
  if (v === 'SUBGROUP') return <Users className="w-3 h-3 text-cyan-300" />;
  return <Lock className="w-3 h-3 text-white/60" />;
}

export const ProductionRoomPicker: React.FC<ProductionRoomPickerProps> = ({
  ownerScopeKind,
  ownerScopeId,
  ownerLabel,
  subgroupKind = 'none',
  subgroupId,
  subgroupLabel,
  canCreate = true,
  currentUserProfile,
  mode = 'embedded',
}) => {
  const [rooms, setRooms] = useState<ProductionRoom[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingDefault, setOpeningDefault] = useState(false);
  const [error, setError] = useState('');

  // Create extra room dialog
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newVis, setNewVis] = useState<ProductionRoomVisibility>('INVITE_ONLY');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    if (!ownerScopeId) return;
    setLoading(true);
    setError('');
    try {
      const list = await listScopeProductionRooms({ ownerScopeKind, ownerScopeId, subgroupKind, subgroupId });
      setRooms(list);
    } catch (e: any) {
      setError(e?.message || 'Could not load Production Rooms.');
    } finally {
      setLoading(false);
    }
  }, [ownerScopeKind, ownerScopeId, subgroupKind, subgroupId]);

  useEffect(() => { void load(); }, [load]);

  const openDefault = async () => {
    setOpeningDefault(true);
    setError('');
    try {
      const res = await ensureDefaultProductionRoom({
        ownerScopeKind,
        ownerScopeId,
        subgroupKind,
        subgroupId,
        ownerLabel,
        subgroupLabel,
      });
      setActiveRoomId(res.room.id);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Could not open default Production Room.');
    } finally {
      setOpeningDefault(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError('');
    try {
      const created = await createProductionRoom({
        ownerScopeKind,
        ownerScopeId,
        subgroupKind,
        subgroupId,
        ownerLabel,
        subgroupLabel,
        title: newTitle.trim(),
        description: newDesc.trim() || undefined,
        visibility: newVis,
      });
      setShowCreate(false);
      setNewTitle('');
      setNewDesc('');
      setNewVis('INVITE_ONLY');
      setActiveRoomId(created.id);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Could not create Production Room.');
    } finally {
      setCreating(false);
    }
  };

  if (activeRoomId) {
    if (mode === 'card') {
      return (
        <div className="fixed inset-0 z-[430] bg-[#0a0a10] flex flex-col">
          <ProductionRoomView
            roomId={activeRoomId}
            currentUserProfile={currentUserProfile}
            onBack={() => { setActiveRoomId(null); void load(); }}
          />
        </div>
      );
    }
    return (
      <div className="h-full min-h-[560px] rounded-3xl overflow-hidden border border-white/10">
        <ProductionRoomView
          roomId={activeRoomId}
          currentUserProfile={currentUserProfile}
          onBack={() => { setActiveRoomId(null); void load(); }}
        />
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white/[0.03] border border-white/10 p-5 text-white space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-small-orange/15 border border-small-orange/30 text-small-orange grid place-items-center shrink-0">
            <Clapperboard className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black tracking-tight">
              {subgroupLabel ? `${subgroupLabel} Production Rooms` : ownerLabel ? `${ownerLabel} Production Rooms` : 'Production Rooms'}
            </h3>
            <p className="text-[11px] text-white/50">
              Persistent room with dedicated chat, scoped Content HQ assets &amp; review, Tutto board, and live audio/video recording.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={openingDefault}
            onClick={() => void openDefault()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-small-orange text-black text-xs font-black hover:brightness-110 disabled:opacity-50"
          >
            {openingDefault ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
            Open Default Room
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.07] hover:bg-white/12 border border-white/10 text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> New Room
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading rooms...
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-2xl bg-black/25 border border-dashed border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-white/60">
            <strong className="text-white">Default Production Room is ready (Private · Invite-Only).</strong> Open it to start collaborating, recording takes, or inviting your team.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {rooms.map(r => (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveRoomId(r.id)}
              className="text-left p-3.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-small-orange/45 transition-all flex flex-col gap-1.5"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white truncate flex-1">{r.title}</span>
                {r.isDefault && <span className="px-1.5 py-0.5 rounded bg-small-orange/15 text-small-orange text-[9px] font-black uppercase">Default</span>}
                {r.activeSession && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[9px] font-black">
                    <Radio className="w-2.5 h-2.5" /> LIVE
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[10px] text-white/50">
                <span className="inline-flex items-center gap-1">{visIcon(r.visibility)} {r.visibility.replace('_', ' ')}</span>
                <span>·</span>
                <span>{r.memberUids?.length || 1} member{(r.memberUids?.length || 1) === 1 ? '' : 's'}</span>
              </div>
              {r.lastActivitySummary && (
                <p className="text-[11px] text-white/45 truncate">{r.lastActivitySummary}</p>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Create Extra Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-[470] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-3xl bg-[#12121b] border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-white">New Project Production Room</h4>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1.5 rounded-xl hover:bg-white/10 text-white/70">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-white/60">Room Title</label>
              <input
                required
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                placeholder="e.g. Easter Broadcast, Unit 3 Documentary, Fall Promo"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white outline-none focus:border-small-orange/60"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-white/60">Description (optional)</label>
              <textarea
                rows={2}
                value={newDesc}
                onChange={e => setNewDesc(e.target.value)}
                placeholder="What is this production working on?"
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white outline-none focus:border-small-orange/60 resize-none"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-white/60">Initial Access</label>
              <select
                value={newVis}
                onChange={e => setNewVis(e.target.value as ProductionRoomVisibility)}
                className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white outline-none focus:border-small-orange/60"
              >
                <option value="INVITE_ONLY">Private · Invite-Only (default)</option>
                {(subgroupKind === 'department' || subgroupKind === 'classroom') && (
                  <option value="SUBGROUP">Scoped to this {subgroupKind}</option>
                )}
                {(ownerScopeKind === 'org' || ownerScopeKind === 'business') && (
                  <option value="ORG_MEMBERS">All {ownerScopeKind === 'business' ? 'business staff' : 'org members'}</option>
                )}
                <option value="PUBLIC">Public (view &amp; discuss; members upload)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={creating || !newTitle.trim()} className="px-4 py-2 rounded-xl bg-small-orange text-black text-xs font-black disabled:opacity-50">
                {creating ? 'Creating...' : 'Create Room'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ProductionRoomPicker;
