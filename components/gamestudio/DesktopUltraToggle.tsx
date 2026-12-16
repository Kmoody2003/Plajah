// components/gamestudio/DesktopUltraToggle.tsx
//
// Desktop Ultra Phase A3 WinUI Hardware Pill inside GameStudioRoom.
// Automatically probes WinUI 3 DXGI GPU capabilities (VRAM, DXR Tier, Mesh Shaders,
// Streamline/FSR3/XeSS availability) and lets Plajah Desktop users toggle native
// DX12/Vulkan Desktop Ultra acceleration in one click. Renders nothing in standard web browsers.

import React, { useEffect, useState } from 'react';
import { Monitor, Zap } from 'lucide-react';
import { selectDesktopUpscaler } from '../../playkit/core/engine';
import { PlaykitDesktopUltraBridge, type NativePlaykitStatus } from '../../playkit/platform/bridge';
import { launchDesktopUltraOrFallback } from '../../services/gamePackages/desktopUltraDownloader';

export interface DesktopUltraToggleProps {
  gameId: string;
  onNotice?: (msg: string) => void;
}

export function DesktopUltraToggle({ gameId, onNotice }: DesktopUltraToggleProps) {
  const [status, setStatus] = useState<NativePlaykitStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const isDesktop = PlaykitDesktopUltraBridge.isWinUiDesktop();

  useEffect(() => {
    if (!isDesktop) return;
    let alive = true;
    void PlaykitDesktopUltraBridge.queryStatus().then((st) => {
      if (alive) setStatus(st);
    });
    return () => { alive = false; };
  }, [isDesktop]);

  if (!isDesktop || !status) return null;

  const upscaler = status.gpu ? selectDesktopUpscaler(status.gpu) : 'taau';
  const gpuLabel = status.gpu
    ? `${status.gpu.adapterName} · ${upscaler.toUpperCase()}${status.gpu.raytracingTier >= 10 ? ' · DXR' : ''}`
    : upscaler.toUpperCase();

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (status.running) {
        PlaykitDesktopUltraBridge.stop();
        const next = await PlaykitDesktopUltraBridge.queryStatus();
        setStatus({ ...next, running: false });
        onNotice?.('Switched back to WebGPU viewport.');
      } else {
        const res = await launchDesktopUltraOrFallback({
          gameId,
          packageDir: '',
          width: window.innerWidth,
          height: window.innerHeight,
        });
        setStatus({ ...res.status, running: res.mode === 'native-desktop-ultra' });
        onNotice?.(res.reason);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      onClick={() => void toggle()}
      disabled={busy}
      className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[11.5px] font-semibold transition-colors disabled:opacity-50"
      style={{
        background: status.running ? 'rgba(74, 222, 128, 0.2)' : 'rgba(168, 85, 247, 0.16)',
        border: `1px solid ${status.running ? 'rgba(74, 222, 128, 0.55)' : 'rgba(168, 85, 247, 0.45)'}`,
        color: status.running ? '#bbf7d0' : '#f3e8ff',
      }}
      title={
        status.installed
          ? `Desktop Ultra Native Runtime (${gpuLabel})`
          : `Detected ${gpuLabel} — native runtime not installed yet (WebGPU fallback active)`
      }
      data-testid="gs-desktop-ultra-toggle"
    >
      {status.running ? <Zap size={13} /> : <Monitor size={13} />}
      <span>{status.running ? `Ultra · ${upscaler.toUpperCase()}` : 'Desktop Ultra'}</span>
    </button>
  );
}
