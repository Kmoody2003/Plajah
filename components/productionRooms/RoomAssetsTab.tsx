// components/productionRooms/RoomAssetsTab.tsx — Scoped Platform Asset Manager + Content HQ Review
// embedded directly inside a Production Room. Every upload runs against the room owner's existing
// allocated Content HQ storage quota, passes malware scanning, fires real-time team content alerts,
// and opens the full HqReviewPanel (timecoded video/audio comments, versions, approvals, rights).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload, Search, Film, Music, Image as ImageIcon, FileText, File as FileIcon,
  HardDrive, Loader2, ShieldAlert, ShieldCheck, Clock, Link2, Radio, CheckCircle2,
  FolderOpen, Plus, X, Unlink,
} from 'lucide-react';
import type { OrgAsset } from '../../services/orgAssets';
import { listHqAssets } from '../../services/orgAssets';
import type { ProductionRoom, ProductionRoomQuotaSummary } from '../../types';
import {
  formatStorageBytes,
  linkAssetToProductionRoom,
  listProductionRoomAssets,
  uploadProductionRoomFile,
} from '../../services/productionRoomClient';
import HqReviewPanel from '../HqReviewPanel';

type FilterKind = 'ALL' | 'video' | 'audio' | 'image' | 'doc' | 'RECORDINGS';

function kindIcon(kind: OrgAsset['kind'], cls = 'w-5 h-5') {
  if (kind === 'video') return <Film className={cls} />;
  if (kind === 'audio') return <Music className={cls} />;
  if (kind === 'image') return <ImageIcon className={cls} />;
  if (kind === 'pdf' || kind === 'doc') return <FileText className={cls} />;
  return <FileIcon className={cls} />;
}

function originBadge(asset: OrgAsset) {
  if (asset.productionAssetOrigin === 'RECORDING_VIDEO') {
    return { label: 'Video Take', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/30' };
  }
  if (asset.productionAssetOrigin === 'RECORDING_AUDIO') {
    return { label: 'Audio Take', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30' };
  }
  if (asset.productionAssetOrigin === 'TELA_EXPORT') {
    return { label: 'Tutto Export', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30' };
  }
  return null;
}

function statusPill(status?: OrgAsset['status']) {
  if (status === 'APPROVED') return { label: 'Approved', cls: 'bg-emerald-500/15 text-emerald-300' };
  if (status === 'IN_REVIEW') return { label: 'In Review', cls: 'bg-amber-500/15 text-amber-300' };
  if (status === 'CHANGES_REQUESTED') return { label: 'Changes Req', cls: 'bg-rose-500/15 text-rose-300' };
  if (status === 'DELIVERED') return { label: 'Delivered', cls: 'bg-sky-500/15 text-sky-300' };
  return { label: 'Draft', cls: 'bg-white/10 text-white/60' };
}

export interface RoomAssetsTabProps {
  room: ProductionRoom;
  canCollaborate: boolean;
  initialAssetId?: string | null;
  onQuotaChange?: (quota: ProductionRoomQuotaSummary) => void;
  onOpenStage?: () => void;
}

export const RoomAssetsTab: React.FC<RoomAssetsTabProps> = ({
  room,
  canCollaborate,
  initialAssetId,
  onQuotaChange,
  onOpenStage,
}) => {
  const [assets, setAssets] = useState<OrgAsset[]>([]);
  const [linkedAssets, setLinkedAssets] = useState<OrgAsset[]>([]);
  const [quota, setQuota] = useState<ProductionRoomQuotaSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKind>('ALL');
  const [selected, setSelected] = useState<OrgAsset | null>(null);
  const [uploading, setUploading] = useState<{ name: string; pct: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Link existing Content HQ asset modal
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [hqCatalog, setHqCatalog] = useState<OrgAsset[]>([]);
  const [hqLoading, setHqLoading] = useState(false);
  const [hqSearch, setHqSearch] = useState('');

  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await listProductionRoomAssets(room.id);
      setAssets(res.assets || []);
      setLinkedAssets(res.linkedAssets || []);
      setQuota(res.quota);
      onQuotaChange?.(res.quota);
      setSelected(prev => {
        const all = [...(res.assets || []), ...(res.linkedAssets || [])];
        if (prev) return all.find(a => a.id === prev.id) || null;
        if (initialAssetId) return all.find(a => a.id === initialAssetId) || null;
        return null;
      });
    } catch (e: any) {
      setError(e?.message || 'Could not load room assets.');
    } finally {
      setLoading(false);
    }
  }, [room.id, initialAssetId, onQuotaChange]);

  useEffect(() => { void load(); }, [load]);

  const handleFiles = async (fileList: FileList | File[]) => {
    if (!canCollaborate) return;
    const files = Array.from(fileList);
    if (!files.length) return;
    setError('');
    for (const file of files) {
      setUploading({ name: file.name, pct: 0 });
      try {
        await uploadProductionRoomFile(room.id, file, {
          origin: 'UPLOAD',
          onProgress: pct => setUploading({ name: file.name, pct: Math.round(pct) }),
        });
      } catch (e: any) {
        setError(e?.message || `Failed to upload ${file.name}`);
        break;
      }
    }
    setUploading(null);
    await load();
  };

  const openLinkModal = async () => {
    setShowLinkPicker(true);
    setHqLoading(true);
    try {
      const scope = room.ownerScopeKind === 'user'
        ? { kind: 'user' as const, id: room.ownerScopeId }
        : room.ownerScopeKind === 'business'
          ? { kind: 'business' as const, id: room.ownerScopeId }
          : { kind: 'org' as const, id: room.ownerScopeId };
      const rows = await listHqAssets(scope);
      setHqCatalog(rows.filter(a => !a.deletedAt && a.productionRoomId !== room.id));
    } catch {
      setHqCatalog([]);
    } finally {
      setHqLoading(false);
    }
  };

  const toggleLink = async (assetId: string, unlink = false) => {
    try {
      await linkAssetToProductionRoom(room.id, assetId, unlink);
      await load();
    } catch (e: any) {
      setError(e?.message || 'Could not link asset.');
    }
  };

  const allItems = useMemo(() => {
    const linkedIds = new Set(linkedAssets.map(a => a.id));
    return [
      ...assets.map(a => ({ asset: a, isLinked: false })),
      ...linkedAssets.filter(a => !assets.some(x => x.id === a.id)).map(a => ({ asset: a, isLinked: linkedIds.has(a.id) })),
    ];
  }, [assets, linkedAssets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter(({ asset }) => {
      if (filter === 'RECORDINGS' && asset.productionAssetOrigin !== 'RECORDING_VIDEO' && asset.productionAssetOrigin !== 'RECORDING_AUDIO') return false;
      if (filter === 'doc' && asset.kind !== 'doc' && asset.kind !== 'pdf') return false;
      if (filter !== 'ALL' && filter !== 'RECORDINGS' && filter !== 'doc' && asset.kind !== filter) return false;
      if (q && !asset.name.toLowerCase().includes(q) && !(asset.folder || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allItems, filter, search]);

  const pctUsed = quota && quota.capBytes > 0 ? Math.min(100, Math.round((quota.usedBytes / quota.capBytes) * 100)) : 0;

  return (
    <div
      className={`flex flex-col h-full min-h-0 relative ${dragOver ? 'ring-2 ring-inset ring-small-orange bg-small-orange/5' : ''}`}
      onDragOver={e => { if (canCollaborate) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        setDragOver(false);
        if (canCollaborate && e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
      }}
    >
      {/* Toolbar */}
      <div className="shrink-0 px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-2.5 bg-black/25">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-white/35 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search graphics, scripts, takes..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-white/35 outline-none focus:border-small-orange/60"
          />
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {([
            ['ALL', 'All'],
            ['RECORDINGS', 'Takes'],
            ['video', 'Video'],
            ['audio', 'Audio'],
            ['image', 'Graphics'],
            ['doc', 'Scripts & Docs'],
          ] as Array<[FilterKind, string]>).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
                filter === k ? 'bg-small-orange text-black' : 'bg-white/[0.06] text-white/65 hover:bg-white/12 hover:text-white'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          {onOpenStage && canCollaborate && (
            <button
              type="button"
              onClick={onOpenStage}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 hover:bg-rose-500/25 text-xs font-bold"
            >
              <Radio className="w-3.5 h-3.5" /> Record Take
            </button>
          )}
          {canCollaborate && (
            <>
              <button
                type="button"
                onClick={() => void openLinkModal()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/10 text-white/80 hover:bg-white/12 text-xs font-semibold"
                title="Link an existing Content HQ file without duplicating storage"
              >
                <Link2 className="w-3.5 h-3.5" /> Link HQ File
              </button>
              <button
                type="button"
                disabled={!!uploading}
                onClick={() => fileInput.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-small-orange text-black font-black text-xs hover:brightness-110 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" /> Upload
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                onChange={e => {
                  if (e.target.files?.length) void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* Owner storage bar & upload progress */}
      {quota && (
        <div className="shrink-0 px-4 py-2 border-b border-white/[0.07] bg-white/[0.02] flex flex-wrap items-center gap-3 text-[11px] text-white/60">
          <span className="flex items-center gap-1.5 font-semibold text-white/80">
            <HardDrive className="w-3.5 h-3.5 text-small-orange" />
            Room uses {formatStorageBytes(quota.roomBytes)}
          </span>
          <span className="text-white/40">·</span>
          <span>
            {room.ownerScopeKind === 'user' ? 'Owner' : room.ownerScopeKind === 'business' ? 'Business' : 'Org'} storage:{' '}
            <strong className="text-white/85">{formatStorageBytes(quota.usedBytes)}</strong>
            {quota.capBytes > 0 ? ` / ${formatStorageBytes(quota.capBytes)}` : ' (no cap)'}
          </span>
          {quota.capBytes > 0 && (
            <div className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${pctUsed >= 90 ? 'bg-rose-400' : pctUsed >= 75 ? 'bg-amber-400' : 'bg-small-orange'}`}
                style={{ width: `${pctUsed}%` }}
              />
            </div>
          )}
          <span className="ml-auto text-[10px] text-white/45">
            Click any asset to open Content HQ Review (timecoded comments, versions, approvals)
          </span>
        </div>
      )}

      {uploading && (
        <div className="shrink-0 px-4 py-2 bg-small-orange/15 border-b border-small-orange/30 flex items-center gap-3 text-xs text-white">
          <Loader2 className="w-4 h-4 animate-spin text-small-orange" />
          <span className="truncate flex-1">Uploading <strong>{uploading.name}</strong> ({uploading.pct}%) — scanning & notifying team...</span>
          <div className="w-28 h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div className="h-full bg-small-orange transition-all" style={{ width: `${uploading.pct}%` }} />
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="shrink-0 px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="p-1 hover:bg-white/10 rounded"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Asset Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {loading ? (
          <div className="h-48 flex items-center justify-center gap-2 text-xs text-white/50">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading Production Room assets...
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-64 rounded-3xl border border-dashed border-white/15 bg-white/[0.02] flex flex-col items-center justify-center text-center p-6 gap-3">
            <FolderOpen className="w-9 h-9 text-white/25" />
            <div>
              <p className="text-sm font-bold text-white/80">No production assets here yet</p>
              <p className="text-xs text-white/45 mt-1 max-w-md">
                Drop scripts, graphics, audio, or video files here—or record straight from the Studio tab. All assets count against the owner&apos;s existing storage allocation and include Content HQ review tools.
              </p>
            </div>
            {canCollaborate && (
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="px-4 py-2 rounded-xl bg-small-orange text-black text-xs font-black"
                >
                  Upload Files
                </button>
                {onOpenStage && (
                  <button
                    type="button"
                    onClick={onOpenStage}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold"
                  >
                    Open Studio Recorder
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map(({ asset, isLinked }) => {
              const badge = originBadge(asset);
              const pill = statusPill(asset.status);
              const scanBlocked = asset.scanStatus === 'PENDING' || asset.scanStatus === 'QUARANTINED';
              return (
                <div
                  key={asset.id}
                  onClick={() => setSelected(asset)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(asset); } }}
                  className="group rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-small-orange/45 p-3.5 transition-all cursor-pointer flex flex-col gap-2.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/[0.07] text-small-orange grid place-items-center shrink-0">
                      {kindIcon(asset.kind, 'w-5 h-5')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate" title={asset.name}>{asset.name}</p>
                      <p className="text-[11px] text-white/45 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>{formatStorageBytes(asset.sizeBytes)}</span>
                        {asset.versionCount && asset.versionCount > 1 && <span>· v{asset.versionCount}</span>}
                        {asset.recordingDurationSec ? <span>· {Math.floor(asset.recordingDurationSec / 60)}:{String(Math.round(asset.recordingDurationSec % 60)).padStart(2, '0')}</span> : null}
                      </p>
                    </div>
                    {isLinked && canCollaborate && (
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); void toggleLink(asset.id, true); }}
                        title="Unlink from room"
                        className="p-1.5 rounded-lg text-white/40 hover:text-rose-300 hover:bg-white/10"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                    <span className={`px-2 py-0.5 rounded-full font-bold ${pill.cls}`}>{pill.label}</span>
                    {badge && <span className={`px-2 py-0.5 rounded-full border font-semibold ${badge.cls}`}>{badge.label}</span>}
                    {isLinked && <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-semibold">Linked HQ</span>}
                    {scanBlocked ? (
                      <span className="ml-auto flex items-center gap-1 text-amber-300">
                        {asset.scanStatus === 'QUARANTINED' ? <ShieldAlert className="w-3 h-3 text-rose-400" /> : <Clock className="w-3 h-3" />}
                        {asset.scanStatus === 'QUARANTINED' ? 'Quarantined' : 'Scanning'}
                      </span>
                    ) : (
                      <span className="ml-auto flex items-center gap-1 text-emerald-300/80">
                        <ShieldCheck className="w-3 h-3" /> Review
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Embedded Content HQ Review Panel */}
      {selected && (
        <HqReviewPanel
          asset={selected}
          canEdit={canCollaborate}
          proEnabled
          onChanged={() => { void load(); }}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Link existing Content HQ Asset Modal */}
      {showLinkPicker && (
        <div className="fixed inset-0 z-[460] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-[#12121a] border border-white/15 p-5 flex flex-col gap-3 max-h-[80vh]">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white">Link existing Content HQ asset</h3>
                <p className="text-[11px] text-white/50">References the file inside this room without using extra storage.</p>
              </div>
              <button type="button" onClick={() => setShowLinkPicker(false)} className="p-1.5 rounded-xl hover:bg-white/10 text-white/70">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={hqSearch}
              onChange={e => setHqSearch(e.target.value)}
              placeholder="Filter your Content HQ files..."
              className="px-3 py-2 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white outline-none focus:border-small-orange/60"
            />
            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[160px]">
              {hqLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/50"><Loader2 className="w-4 h-4 animate-spin" /> Loading Content HQ...</div>
              ) : (
                hqCatalog
                  .filter(a => !hqSearch.trim() || a.name.toLowerCase().includes(hqSearch.trim().toLowerCase()))
                  .slice(0, 60)
                  .map(a => {
                    const already = linkedAssets.some(l => l.id === a.id);
                    return (
                      <div key={a.id} className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/5">
                        <span className="text-small-orange">{kindIcon(a.kind, 'w-4 h-4')}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{a.name}</p>
                          <p className="text-[10px] text-white/45">{formatStorageBytes(a.sizeBytes)}{a.folder ? ` · ${a.folder}` : ''}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggleLink(a.id, already)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                            already ? 'bg-emerald-500/20 text-emerald-300' : 'bg-small-orange text-black'
                          }`}
                        >
                          {already ? <><CheckCircle2 className="w-3 h-3" /> Linked</> : <><Plus className="w-3 h-3" /> Link</>}
                        </button>
                      </div>
                    );
                  })
              )}
              {!hqLoading && hqCatalog.length === 0 && (
                <p className="text-center text-xs text-white/45 py-10">No other Content HQ files found for this scope.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoomAssetsTab;
