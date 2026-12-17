// components/gamestudio/GamePackagesDrawer.tsx
//
// Phase 4A — Unified Game Packages & Storage Manager Drawer (Windows Desktop Ultra, Android APK, iOS, Web).
// Displays detected native hardware runtime (WinUI DX12/Vulkan, Android Vulkan/ASTC, iOS Metal/ASTC,
// or WebGPU), lists all 5 flagship 3D Plajah games, and lets users install, delta-patch, or clear
// zero-egress Backblaze B2 HQ packages with live progress bars.

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, HardDrive, RefreshCw, Trash2, X } from 'lucide-react';
import { PlaykitDesktopUltraBridge, type NativePlaykitStatus } from '../../playkit/platform/bridge';
import {
  detectMobileNativeRuntime,
  syncMobileGamePackage,
  type NativePackageStorageBridge,
} from '../../services/gamePackages/mobileNativePipeline';
import {
  downloadAndVerifyGamePackage,
  type DownloadProgress,
} from '../../services/gamePackages/desktopUltraDownloader';
import { CapacitorPackageChunkStore } from '../../services/gamePackages/mobileNativePipeline';
import type { PackagePlatform } from '../../services/gamePackages/manifest';

export interface FlagshipPackageEntry {
  gameId: string;
  title: string;
  subtitle: string;
  defaultBuild: number;
  estSizeMb: number;
}

export const FLAGSHIP_GAME_PACKAGES: readonly FlagshipPackageEntry[] = [
  { gameId: 'apex', title: 'Plajah Motorsport: Apex', subtitle: 'Open-world Ironport & Coastal Circuits · 2K/4K PBR + DXR', defaultBuild: 1, estSizeMb: 420 },
  { gameId: 'rift-realm', title: 'Vesselbound / Rift Realm', subtitle: '5 Arenas & Soul Vessels · TSL WebGPU + Desktop Ultra', defaultBuild: 1, estSizeMb: 310 },
  { gameId: 'era-clash-3d', title: 'Era Clash 3D', subtitle: '6 Historical Eras · Hi-Res Cast & Prologue Voice Pack', defaultBuild: 1, estSizeMb: 280 },
  { gameId: 'ravencrest', title: 'Ravencrest', subtitle: 'Dark Fantasy Realms · 2K Masonry & Foliage Pack', defaultBuild: 1, estSizeMb: 260 },
  { gameId: 'lexicon', title: 'Lexicon: The Unwriting', subtitle: 'Glossa Hollow & Temple of Numerals · HQ Pack', defaultBuild: 1, estSizeMb: 190 },
];

export interface GamePackagesDrawerProps {
  getToken: () => Promise<string | null>;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

interface RowState {
  installed: boolean;
  diskMb: number;
  busy: boolean;
  progress: DownloadProgress | null;
  error: string | null;
}

function getCapacitorPackagesPlugin(): (NativePackageStorageBridge & {
  getInstalledBundle?: (args: { gameId: string }) => Promise<any>;
  clearUpdates?: (args: { gameId: string }) => Promise<any>;
}) | null {
  if (typeof window === 'undefined') return null;
  const plugins = (window as any).Capacitor?.Plugins;
  return plugins?.PlajahGamePackages ?? null;
}

export function GamePackagesDrawer({ getToken, onClose, onNotice }: GamePackagesDrawerProps) {
  const mobileRt = detectMobileNativeRuntime();
  const isWinUi = PlaykitDesktopUltraBridge.isWinUiDesktop();
  const [desktopStatus, setDesktopStatus] = useState<NativePlaykitStatus | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(
      FLAGSHIP_GAME_PACKAGES.map(g => [
        g.gameId,
        { installed: false, diskMb: 0, busy: false, progress: null, error: null },
      ]),
    ),
  );

  const activePlatform: PackagePlatform = isWinUi
    ? 'win-x64'
    : mobileRt.platform === 'ios-arm64'
      ? 'ios-arm64'
      : 'android-arm64';

  const platformBadge = isWinUi
    ? `Windows Desktop · ${desktopStatus?.gpu?.adapterName || 'DX12 / Vulkan'}`
    : mobileRt.isNativeMobileApp
      ? `${mobileRt.platform === 'ios-arm64' ? 'iOS' : 'Android'} · ${mobileRt.graphicsApi.toUpperCase()} / ASTC`
      : 'Browser WebGPU · Zero-Egress Cache';

  const refreshAll = async () => {
    if (isWinUi) {
      const st = await PlaykitDesktopUltraBridge.queryStatus();
      setDesktopStatus(st);
    }
    const plugin = getCapacitorPackagesPlugin();
    if (!plugin?.getInstalledBundle) return;
    for (const entry of FLAGSHIP_GAME_PACKAGES) {
      try {
        const info = await plugin.getInstalledBundle({ gameId: entry.gameId });
        setRows(prev => ({
          ...prev,
          [entry.gameId]: {
            ...prev[entry.gameId],
            installed: Boolean(info?.installedUpdate || info?.bundledInApk),
            diskMb: Math.round(((info?.diskBytes ?? 0) / (1024 * 1024)) * 10) / 10,
          },
        }));
      } catch { /* ignore */ }
    }
  };

  useEffect(() => {
    void refreshAll();
  }, []);

  const installGame = async (entry: FlagshipPackageEntry) => {
    setRows(prev => ({ ...prev, [entry.gameId]: { ...prev[entry.gameId], busy: true, error: null, progress: null } }));
    try {
      const plugin = getCapacitorPackagesPlugin();
      const onProgress = (p: DownloadProgress) => {
        setRows(prev => ({ ...prev, [entry.gameId]: { ...prev[entry.gameId], progress: p } }));
      };
      let bytesDownloaded = 0;
      if (mobileRt.isNativeMobileApp) {
        const res = await syncMobileGamePackage({
          gameId: entry.gameId,
          build: entry.defaultBuild,
          platformOverride: activePlatform,
          getToken,
          nativeBridge: plugin,
          onProgress,
        });
        bytesDownloaded = res.download.bytesDownloaded;
      } else {
        const store = new CapacitorPackageChunkStore(entry.gameId, plugin);
        const res = await downloadAndVerifyGamePackage({
          gameId: entry.gameId,
          platform: activePlatform,
          build: entry.defaultBuild,
          getToken,
          store,
          onProgress,
        });
        bytesDownloaded = res.bytesDownloaded;
      }
      setRows(prev => ({
        ...prev,
        [entry.gameId]: {
          installed: true,
          diskMb: Math.max(prev[entry.gameId].diskMb, Math.round((bytesDownloaded / (1024 * 1024)) * 10) / 10),
          busy: false,
          progress: null,
          error: null,
        },
      }));
      onNotice?.(`${entry.title} HQ package verified & ready.`);
    } catch (e: any) {
      const msg = String(e?.message || e);
      setRows(prev => ({ ...prev, [entry.gameId]: { ...prev[entry.gameId], busy: false, error: msg } }));
    }
  };

  const clearGame = async (entry: FlagshipPackageEntry) => {
    const plugin = getCapacitorPackagesPlugin();
    try {
      await plugin?.clearUpdates?.({ gameId: entry.gameId });
    } catch { /* ignore */ }
    setRows(prev => ({
      ...prev,
      [entry.gameId]: { installed: false, diskMb: 0, busy: false, progress: null, error: null },
    }));
    onNotice?.(`Cleared local package cache for ${entry.title}.`);
  };

  return (
    <aside
      className="w-[380px] max-w-[92vw] h-full flex flex-col border-l text-white"
      style={{ background: '#11101a', borderColor: 'rgba(255,255,255,0.1)' }}
      data-testid="gs-packages-drawer"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
        <div className="flex items-center gap-2 min-w-0">
          <HardDrive size={16} className="text-sky-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-[13.5px] font-bold truncate">Native HQ Game Packages</div>
            <div className="text-[11px] text-white/55 truncate">{platformBadge}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => void refreshAll()}
            className="p-1.5 rounded-lg hover:bg-white/10 text-white/70"
            title="Refresh installed storage"
          >
            <RefreshCw size={14} />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-white/70"
            title="Close Storage Manager"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-3 space-y-2.5">
        <div className="p-2.5 rounded-xl text-[11.5px] text-white/70 leading-relaxed" style={{ background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.22)' }}>
          Packages stream directly from Backblaze B2 in SHA-256 verified 32 MB chunks with Ed25519 manifest signatures. Updates reuse unchanged chunks so patches stay tiny.
        </div>

        {FLAGSHIP_GAME_PACKAGES.map(entry => {
          const st = rows[entry.gameId];
          const pct = st.progress && st.progress.totalBytes > 0
            ? Math.min(100, Math.round((st.progress.bytesDownloaded / st.progress.totalBytes) * 100))
            : st.progress?.phase === 'complete' ? 100 : 0;

          return (
            <div
              key={entry.gameId}
              className="p-3 rounded-xl space-y-2"
              style={{ background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.08)' }}
              data-testid={`gs-pkg-${entry.gameId}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold flex items-center gap-1.5">
                    <span className="truncate">{entry.title}</span>
                    {st.installed && <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-white/55 leading-snug mt-0.5">{entry.subtitle}</div>
                </div>
                <span className="shrink-0 text-[10.5px] font-mono text-white/50">
                  {st.installed && st.diskMb > 0 ? `${st.diskMb} MB` : `~${entry.estSizeMb} MB`}
                </span>
              </div>

              {st.progress && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10.5px] text-sky-200">
                    <span>{st.progress.phase.replace('-', ' ')}</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-sky-400 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}

              {st.error && (
                <div className="text-[11px] text-amber-300 leading-snug">{st.error}</div>
              )}

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  disabled={st.busy}
                  onClick={() => void installGame(entry)}
                  className="flex-1 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-100 flex items-center justify-center gap-1.5 disabled:opacity-45"
                  data-testid={`gs-pkg-install-${entry.gameId}`}
                >
                  <Download size={12} />
                  {st.busy ? 'Verifying…' : st.installed ? 'Check / Delta Update' : 'Install HQ Pack'}
                </button>
                {st.installed && (
                  <button
                    disabled={st.busy}
                    onClick={() => void clearGame(entry)}
                    className="h-7 px-2 rounded-lg text-[11px] bg-white/5 hover:bg-red-500/20 text-white/70 hover:text-red-200 flex items-center gap-1"
                    title="Clear local package cache"
                    data-testid={`gs-pkg-clear-${entry.gameId}`}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
