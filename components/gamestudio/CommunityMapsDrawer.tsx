// components/gamestudio/CommunityMapsDrawer.tsx
//
// Wave 1.5 Slide-over Drawer for 1-Click Arena/Course Publishing & Community Map Browsing.
// Lets creators publish Rift Realm Multiplayer Arenas & Kith Kart courses (`userMade: true`),
// copy shareable ?mapId= links, and jump straight into remixing or hosting multiplayer rooms.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Globe2, Link2, Play, RefreshCw, Sparkles, Trash2, UploadCloud, X } from 'lucide-react';
import type { GameProject } from '../../services/gamestudio/schema';
import { checkPublishable, isFirstPartyProject } from '../../services/gamestudio/userTemplates';
import {
  buildPublishedMapShareUrl,
  fetchCommunityMap,
  listCommunityMaps,
  listMyCommunityMaps,
  publishCommunityMap,
  unpublishCommunityMap,
  type CommunityMapCard,
} from '../../services/gamestudio/communityMapsClient';

export interface CommunityMapsDrawerProps {
  project: GameProject;
  getToken: () => Promise<string | null>;
  onClose: () => void;
  onLoadProject: (project: GameProject, opts?: { hostRoom?: boolean; label?: string }) => void;
  onStartCreatorArena: () => void;
}

type ShelfTab = 'rift-realm-mp' | 'kith-circuit' | 'mine';

export function CommunityMapsDrawer({
  project,
  getToken,
  onClose,
  onLoadProject,
  onStartCreatorArena,
}: CommunityMapsDrawerProps) {
  const [tab, setTab] = useState<ShelfTab>(project.runtime.game === 'kith-circuit' ? 'kith-circuit' : 'rift-realm-mp');
  const [title, setTitle] = useState(project.name);
  const [desc, setDesc] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [items, setItems] = useState<CommunityMapCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pubCheck = useMemo(() => checkPublishable(project), [project]);
  const isFirstParty = isFirstPartyProject(project);

  const refresh = useCallback(async (target: ShelfTab = tab) => {
    setLoading(true);
    setErr(null);
    try {
      const list = target === 'mine'
        ? await listMyCommunityMaps(getToken)
        : await listCommunityMaps(target);
      setItems(list);
    } catch (e: any) {
      setErr(String(e?.message || e));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [getToken, tab]);

  useEffect(() => {
    void refresh(tab);
  }, [tab, refresh]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pubCheck.ok || publishing) return;
    setPublishing(true);
    setErr(null);
    try {
      const res = await publishCommunityMap(getToken, project, { title: title.trim() || project.name, description: desc.trim() });
      setPublishedUrl(res.shareUrl);
      await refresh(tab);
    } catch (ex: any) {
      setErr(String(ex?.message || ex));
    } finally {
      setPublishing(false);
    }
  };

  const openMap = async (card: CommunityMapCard, hostRoom: boolean) => {
    setErr(null);
    try {
      const full = await fetchCommunityMap(card.id, getToken);
      if (!full.project) throw new Error('This map has no saved project body.');
      onLoadProject(full.project, { hostRoom, label: card.title });
      onClose();
    } catch (ex: any) {
      setErr(String(ex?.message || ex));
    }
  };

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch { /* clipboard blocked */ }
  };

  const removeMine = async (card: CommunityMapCard) => {
    setErr(null);
    try {
      await unpublishCommunityMap(getToken, card.id);
      await refresh('mine');
    } catch (ex: any) {
      setErr(String(ex?.message || ex));
    }
  };

  return (
    <div
      className="fixed inset-y-0 right-0 z-40 w-[390px] max-w-full flex flex-col shadow-2xl"
      style={{ background: '#11101a', borderLeft: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.9)' }}
      data-testid="gs-community-maps-drawer"
    >
      <div className="flex items-center justify-between px-4 h-12 shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div className="flex items-center gap-2 font-bold text-[13.5px]">
          <Globe2 size={16} className="text-sky-400" />
          <span>Community Maps &amp; Publish</span>
        </div>
        <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 text-white/70" aria-label="Close" data-testid="gs-maps-close">
          <X size={16} />
        </button>
      </div>

      {/* Publish Current Project */}
      <div className="p-3.5 shrink-0 space-y-2.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', background: 'rgba(56,189,248,0.05)' }}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">Publish Your Creation</span>
          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-white/10 text-white/70">{project.runtime.game}</span>
        </div>

        {isFirstParty ? (
          <div className="p-2.5 rounded-xl text-[12px] space-y-2" style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)' }}>
            <p className="text-amber-100 leading-snug">
              First-party Plajah campaigns stay locked. Start a <strong>Rift Realm · Multiplayer Arena</strong> to vibe-build and publish community maps with friends.
            </p>
            <button
              onClick={onStartCreatorArena}
              className="w-full h-8 rounded-lg text-[12px] font-bold bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center gap-1.5"
              data-testid="gs-maps-start-arena"
            >
              <Sparkles size={13} /> Start Community Rift Arena
            </button>
          </div>
        ) : (
          <form onSubmit={handlePublish} className="space-y-2" data-testid="gs-maps-publish-form">
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Arena or course title"
              maxLength={80}
              className="w-full h-8 px-2.5 rounded-lg text-[12.5px] bg-black/40 border border-white/10 text-white outline-none"
              data-testid="gs-maps-title"
            />
            <input
              value={desc}
              onChange={e => setDesc(e.target.value)}
              placeholder="Short vibe note (e.g. lunar gravity tower duel)"
              maxLength={200}
              className="w-full h-8 px-2.5 rounded-lg text-[12px] bg-black/40 border border-white/10 text-white/90 outline-none"
              data-testid="gs-maps-desc"
            />
            {!pubCheck.ok && (
              <p className="text-[11.5px] text-amber-300 leading-snug">{pubCheck.errors[0]}</p>
            )}
            <button
              type="submit"
              disabled={!pubCheck.ok || publishing}
              className="w-full h-8 rounded-lg text-[12.5px] font-bold bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-40 flex items-center justify-center gap-1.5"
              data-testid="gs-maps-publish-btn"
            >
              <UploadCloud size={14} /> {publishing ? 'Publishing…' : 'Publish as Player-Created Map'}
            </button>
          </form>
        )}

        {publishedUrl && (
          <div className="flex items-center gap-1.5 p-2 rounded-lg text-[11.5px] bg-emerald-500/15 border border-emerald-400/35 text-emerald-100" data-testid="gs-maps-published-banner">
            <span className="truncate flex-1">Published! Share link ready</span>
            <button
              onClick={() => void copyLink('published', publishedUrl)}
              className="px-2 py-0.5 rounded bg-emerald-400/20 hover:bg-emerald-400/30 font-semibold flex items-center gap-1"
            >
              {copiedId === 'published' ? <Check size={11} /> : <Copy size={11} />}
              {copiedId === 'published' ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      {/* Browse Tabs */}
      <div className="flex items-center gap-1 px-3 py-2 shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        {([
          ['rift-realm-mp', 'Rift Arenas'],
          ['kith-circuit', 'Kith Courses'],
          ['mine', 'My Maps'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="flex-1 h-7 rounded-lg text-[12px] font-semibold"
            style={{
              background: tab === id ? 'rgba(56,189,248,0.18)' : 'transparent',
              border: `1px solid ${tab === id ? '#38bdf8' : 'rgba(255,255,255,0.08)'}`,
            }}
            data-testid={`gs-maps-tab-${id}`}
          >
            {label}
          </button>
        ))}
        <button onClick={() => void refresh(tab)} className="h-7 w-7 grid place-items-center rounded-lg hover:bg-white/10 text-white/70" title="Refresh">
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Shelf List */}
      <div className="flex-1 overflow-auto p-3 space-y-2" data-testid="gs-maps-list">
        {err && <div className="p-2 rounded-lg text-[12px] bg-red-500/15 border border-red-400/35 text-red-200">{err}</div>}
        {!loading && items.length === 0 && !err && (
          <p className="text-[12px] text-white/50 text-center py-6">
            {tab === 'mine' ? 'You have not published any maps yet.' : 'No community maps published in this category yet — be the first!'}
          </p>
        )}
        {items.map(card => {
          const shareUrl = buildPublishedMapShareUrl(card.id);
          return (
            <div key={card.id} className="p-2.5 rounded-xl space-y-2" style={{ background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.09)' }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold truncate">{card.title}</div>
                  <div className="text-[11px] text-white/55">
                    by {card.ownerName} · <span className="text-sky-300">Player-Created</span>
                    {card.status === 'unpublished' && <span className="ml-1 text-amber-300">(Unpublished)</span>}
                  </div>
                </div>
                <button
                  onClick={() => void copyLink(card.id, shareUrl)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white/70"
                  title="Copy share link"
                >
                  {copiedId === card.id ? <Check size={12} className="text-emerald-400" /> : <Link2 size={12} />}
                </button>
              </div>
              {card.description && <p className="text-[11.5px] text-white/70 leading-snug">{card.description}</p>}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => void openMap(card, false)}
                  className="flex-1 h-7 rounded-lg text-[11.5px] font-semibold bg-white/10 hover:bg-white/20 flex items-center justify-center gap-1"
                >
                  <Play size={11} /> Play / Remix
                </button>
                <button
                  onClick={() => void openMap(card, true)}
                  className="flex-1 h-7 rounded-lg text-[11.5px] font-semibold bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/35 text-sky-100 flex items-center justify-center gap-1"
                >
                  <Sparkles size={11} /> Host MP Room
                </button>
                {tab === 'mine' && card.status !== 'unpublished' && (
                  <button
                    onClick={() => void removeMine(card)}
                    className="h-7 w-7 grid place-items-center rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300"
                    title="Unpublish map"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
