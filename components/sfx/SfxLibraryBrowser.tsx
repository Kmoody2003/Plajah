/**
 * components/sfx/SfxLibraryBrowser.tsx — Massive Open-Source, Plajah Essentials & My Library Browser.
 *
 * Unifies:
 *   1. Plajah Essentials (260+ instant zero-download UCS presets across all 16 categories)
 *   2. Federated Open-Source Web Search (Wikimedia Commons CC0/PD/CC-BY, Internet Archive NASA/NPS/PD,
 *      Openverse CC0, plus optional user BYOK Freesound v2)
 *   3. My Library (OPFS/IndexedDB local WAV/AIFF/FLAC/MP3/OGG multi-file & folder importer with BWF metadata)
 *   4. Curated Open-Source CC0 Downloadable Packs & Rights Cue-Sheet Export
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  ExternalLink,
  FolderUp,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Play,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  getEssentialsVault,
  searchEssentialsVault,
} from '../../services/sfx/essentialsVault';
import {
  importFilesToLocalLibrary,
  listLocalLibraryAssets,
  removeLocalLibraryAsset,
} from '../../services/sfx/localLibraryStore';
import {
  CURATED_CC0_OPEN_PACKS,
  OPEN_SFX_SOURCES,
  searchOpenSfxLibrary,
} from '../../services/sfx/openLibrarySources';
import { buildAttributionCueSheet, describeRightsBadge } from '../../services/sfx/rights';
import { UCS_CATEGORIES } from '../../services/sfx/ucsTaxonomy';
import type { SfxLibraryAsset, UcsCategoryId } from '../../services/sfx/types';

type LibraryTab = 'essentials' | 'open-web' | 'my-library' | 'cc0-packs';

interface SfxLibraryBrowserProps {
  onAuditionAsset: (asset: SfxLibraryAsset) => void;
  onLoadAssetPreset: (asset: SfxLibraryAsset) => void;
  onAddAssetAsLayer: (asset: SfxLibraryAsset) => void;
  onCloneAssetInKera: (asset: SfxLibraryAsset) => void;
}

const BADGE_STYLE: Record<string, string> = {
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  cyan: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  rose: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  slate: 'bg-white/10 text-white/65 border-white/20',
};

export const SfxLibraryBrowser: React.FC<SfxLibraryBrowserProps> = ({
  onAuditionAsset,
  onLoadAssetPreset,
  onAddAssetAsLayer,
  onCloneAssetInKera,
}) => {
  const [tab, setTab] = useState<LibraryTab>('essentials');
  const [category, setCategory] = useState<UcsCategoryId | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [cc0Only, setCc0Only] = useState(true);

  // Open Web federated results
  const [openResults, setOpenResults] = useState<SfxLibraryAsset[]>([]);
  const [openLoading, setOpenLoading] = useState(false);
  const [openWarnings, setOpenWarnings] = useState<string[]>([]);
  const [openError, setOpenError] = useState<string | null>(null);

  // My Library (local OPFS/IDB imports)
  const [myAssets, setMyAssets] = useState<SfxLibraryAsset[]>(() => listLocalLibraryAssets());
  const [importNote, setImportNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totalEssentials = useMemo(() => getEssentialsVault().length, []);

  const essentialsList = useMemo(
    () => searchEssentialsVault({ query, category, limit: 140 }),
    [query, category],
  );

  const filteredMyAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return myAssets.filter((a) => {
      if (category !== 'ALL' && a.category !== category) return false;
      if (!q) return true;
      return `${a.title} ${a.description} ${a.tags.join(' ')}`.toLowerCase().includes(q);
    });
  }, [myAssets, query, category]);

  const runOpenSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim() || (category !== 'ALL' ? category.toLowerCase() : 'rain thunder');
    setOpenLoading(true);
    setOpenError(null);
    setOpenWarnings([]);
    try {
      const res = await searchOpenSfxLibrary({
        query: q,
        category,
        cc0Only,
        limit: 20,
      });
      setOpenResults(res.results);
      setOpenWarnings(res.warnings || []);
    } catch (err: any) {
      setOpenError(err?.message || 'Could not reach federated open SFX search.');
    } finally {
      setOpenLoading(false);
    }
  };

  const handleImportFiles = async (files: FileList | File[]) => {
    setImportNote('Importing & indexing audio with Broadcast Wave + UCS tags…');
    try {
      const res = await importFilesToLocalLibrary(files);
      setMyAssets(listLocalLibraryAssets());
      setImportNote(
        `Imported ${res.added.length} sound${res.added.length === 1 ? '' : 's'}${res.skippedDuplicates ? ` (${res.skippedDuplicates} duplicates skipped)` : ''}.`,
      );
    } catch (err: any) {
      setImportNote(`Import failed: ${err?.message || 'error'}`);
    }
  };

  const displayedList =
    tab === 'essentials' ? essentialsList : tab === 'open-web' ? openResults : filteredMyAssets;

  const copyCueSheet = () => {
    const text = buildAttributionCueSheet(displayedList.slice(0, 40));
    void navigator.clipboard?.writeText(text).catch(() => {});
    setImportNote('Copied Rights & Attribution Cue Sheet to clipboard.');
  };

  return (
    <div className="space-y-3">
      {/* Top Source Switcher + Search Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl border border-white/12 bg-black/40 p-0.5">
          {([
            ['essentials', `Plajah Essentials (${totalEssentials})`, Sparkles],
            ['open-web', 'Open Web CC0 / PD (1M+)', Globe],
            ['my-library', `My Library (${myAssets.length})`, HardDrive],
            ['cc0-packs', 'Bulk CC0 Packs', FolderUp],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="h-7 px-2.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 transition-colors"
              style={
                tab === id
                  ? { background: '#00DAF3', color: '#041A20' }
                  : { color: 'rgba(255,255,255,0.65)' }
              }
            >
              <Icon size={11} /> {label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-[200px] flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-2.5 top-2 text-white/40" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && tab === 'open-web') void runOpenSearch();
              }}
              placeholder={
                tab === 'open-web'
                  ? 'Search Wikimedia, Internet Archive, NASA & Openverse (e.g. "rain", "crowd", "punch", "subway")…'
                  : 'Filter by title, material, environment or tag…'
              }
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0B0B11] border border-white/15 text-[11.5px] text-white placeholder:text-white/35 outline-none focus:border-[#00DAF3]"
            />
          </div>
          {tab === 'open-web' && (
            <>
              <label className="flex items-center gap-1 text-[10.5px] text-white/65 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cc0Only}
                  onChange={(e) => setCc0Only(e.target.checked)}
                  className="accent-emerald-400"
                />
                CC0/PD Only
              </label>
              <button
                type="button"
                disabled={openLoading}
                onClick={() => void runOpenSearch()}
                className="h-8 px-3 rounded-lg bg-[#00DAF3] text-black font-bold text-[11px] flex items-center gap-1.5 shrink-0"
              >
                {openLoading ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />} Search Web
              </button>
            </>
          )}
          {tab === 'my-library' && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-3 rounded-lg bg-[#FF8C00] text-black font-bold text-[11px] flex items-center gap-1.5 shrink-0"
            >
              <FolderUp size={12} /> Import WAV / Audio
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".wav,.aiff,.aif,.flac,.mp3,.ogg,.m4a,audio/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void handleImportFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={copyCueSheet}
            title="Copy Rights & Attribution Cue Sheet for current results"
            className="h-8 px-2.5 rounded-lg border border-white/12 text-white/60 hover:text-white text-[10.5px] flex items-center gap-1 shrink-0"
          >
            <Copy size={11} /> Cue Sheet
          </button>
        </div>
      </div>

      {/* 16 UCS Category Pills */}
      {tab !== 'cc0-packs' && (
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setCategory('ALL')}
            className="h-6 px-2.5 rounded-md text-[10px] font-bold border"
            style={
              category === 'ALL'
                ? { background: 'rgba(255,255,255,0.16)', color: '#fff', borderColor: 'rgba(255,255,255,0.35)' }
                : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }
            }
          >
            ALL UCS
          </button>
          {UCS_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className="h-6 px-2 rounded-md text-[10px] font-semibold border transition-colors"
              style={
                category === c.id
                  ? { background: `${c.accent}28`, color: c.accent, borderColor: `${c.accent}88` }
                  : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.55)' }
              }
              title={c.description}
            >
              {c.shortName}
            </button>
          ))}
        </div>
      )}

      {importNote && (
        <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-1.5">
          {importNote}
        </div>
      )}
      {openError && (
        <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-1.5">
          {openError}
        </div>
      )}
      {openWarnings.length > 0 && (
        <div className="text-[10.5px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-1.5">
          {openWarnings.join(' · ')}
        </div>
      )}

      {/* Curated Open-Source CC0 Packs Directory */}
      {tab === 'cc0-packs' ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-white/10 bg-[#0B0B11] p-3 text-[11px] text-white/70 leading-relaxed">
            Plajah indexes <strong className="text-white">verified open-source CC0 &amp; Public Domain sound collections</strong> without bundling unverified third-party commercial packs. Search Wikimedia/Archive/Openverse live in <strong>Open Web</strong>, or download any CC0 pack below and bulk-index 10,000+ sounds via{' '}
            <code className="text-[#00DAF3]">npx tsx scripts/sfx/ingestOpenSfxLibrary.ts --dir &lt;folder&gt; --license CC0</code>{' '}
            or drag them into <strong>My Library</strong>.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {CURATED_CC0_OPEN_PACKS.map((pk) => (
              <div key={pk.id} className="rounded-xl border border-white/12 bg-[#0E0E15] p-3 flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-white">{pk.name}</div>
                    <div className="text-[10px] text-white/50">
                      {pk.author} · {pk.approxCount}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                    {pk.license}
                  </span>
                </div>
                <p className="text-[10.5px] text-white/60 leading-relaxed">{pk.notes}</p>
                <div className="flex items-center justify-between pt-1">
                  <div className="flex flex-wrap gap-1">
                    {pk.categories.map((c) => (
                      <span key={c} className="px-1.5 py-0.5 rounded bg-white/5 text-[9px] font-mono text-white/50">
                        {c}
                      </span>
                    ))}
                  </div>
                  <a
                    href={pk.homepageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10.5px] font-semibold text-[#00DAF3] hover:underline flex items-center gap-1"
                  >
                    Open Source <ExternalLink size={10} />
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {OPEN_SFX_SOURCES.map((s) => (
              <div key={s.id} className="rounded-lg border border-white/10 bg-black/30 p-2.5 text-[10px]">
                <div className="font-bold text-white">{s.name}</div>
                <div className="text-[#00DAF3] font-mono text-[9.5px]">{s.approxCatalogSize}</div>
                <div className="text-white/45 mt-1">{s.licenses}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Results Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[340px] overflow-y-auto pr-1">
          {tab === 'open-web' && !openLoading && displayedList.length === 0 && (
            <div className="col-span-full rounded-xl border border-white/10 bg-[#0B0B11] p-6 text-center space-y-2">
              <div className="text-[12px] font-semibold text-white">
                Search 1,000,000+ Open-Source Real Recordings (Wikimedia · Internet Archive · NASA · Openverse)
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {['thunder rain', 'subway train', 'crowd applause', 'heavy door slam', 'ocean waves', 'forest birds', 'footsteps gravel'].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      void runOpenSearch(q);
                    }}
                    className="h-7 px-2.5 rounded-full border border-[#00DAF3]/35 bg-[#00DAF3]/10 text-[#7EE8FA] text-[10.5px] font-semibold"
                  >
                    Try “{q}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {displayedList.map((asset) => {
            const badge = describeRightsBadge(asset.rights);
            return (
              <div
                key={asset.id}
                className="rounded-xl border border-white/10 bg-[#0D0D14] hover:border-white/25 p-2.5 flex flex-col gap-1.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-bold text-white truncate" title={asset.title}>
                      {asset.title}
                    </div>
                    <div className="text-[9.5px] font-mono text-white/45">
                      {asset.category} · {asset.subcategory} · {asset.durationSec.toFixed(1)}s · {asset.format.toUpperCase()}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold border shrink-0 ${BADGE_STYLE[badge.tone]}`}
                    title={badge.tooltip}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="text-[10px] text-white/50 line-clamp-1">{asset.description}</div>

                <div className="flex items-center gap-1.5 pt-1 mt-auto">
                  <button
                    type="button"
                    onClick={() => onAuditionAsset(asset)}
                    className="h-6 px-2 rounded-md bg-[#00DAF3]/18 hover:bg-[#00DAF3]/30 text-[#00DAF3] text-[10px] font-bold flex items-center gap-1"
                  >
                    <Play size={10} /> Play
                  </button>
                  {asset.format === 'procedural' && (
                    <button
                      type="button"
                      onClick={() => onLoadAssetPreset(asset)}
                      className="h-6 px-2 rounded-md bg-white/[0.08] hover:bg-white/15 text-white text-[10px] font-semibold"
                    >
                      Open XY
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onAddAssetAsLayer(asset)}
                    className="h-6 px-2 rounded-md border border-white/12 hover:bg-white/10 text-white/80 text-[10px] font-semibold flex items-center gap-1"
                    title="Add to active 4–16 layer stack"
                  >
                    <Layers size={10} /> + Layer
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloneAssetInKera(asset)}
                    className="h-6 px-2 rounded-md border border-[#B84DFF]/40 bg-[#B84DFF]/12 hover:bg-[#B84DFF]/25 text-[#E0B8FF] text-[10px] font-semibold flex items-center gap-1 ml-auto"
                    title="Analyze Acoustic DNA & generate infinite cloned variations with KERA"
                  >
                    <Wand2 size={10} /> Clone
                  </button>
                  {tab === 'my-library' && (
                    <button
                      type="button"
                      onClick={() => setMyAssets(removeLocalLibraryAsset(asset.id))}
                      className="w-6 h-6 grid place-items-center rounded-md text-white/35 hover:text-rose-400"
                      title="Remove from My Library"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
