import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, X } from 'lucide-react';
import { getPlatformInfo } from '../../hooks/usePlatform';
import {
  detectMobileBrowserClient,
  isGameFullscreen,
  onGameFullscreenChange,
  PlajahAndroidRuntimeBridge,
  setGameFullscreen,
} from '../../playkit/platform/mobileStandard';

/**
 * Era Clash: Tales of the Ages (3D Campaign) — standalone WebGPU / Three.js campaign
 * served at /games/era-clash/3d/play/index.html.
 */
export default function EraClash3DFrame({ onExit }: { onExit: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [fsActive, setFsActive] = useState<boolean>(() => isGameFullscreen());
  const [isMobileUi, setIsMobileUi] = useState<boolean>(() => {
    const c = detectMobileBrowserClient();
    return c.isMobile || (typeof window !== 'undefined' && window.innerWidth <= 900);
  });
  const [mobileBarOpen, setMobileBarOpen] = useState<boolean>(false);

  const applyHostFullscreen = useCallback(async (want: boolean, lockLandscape?: boolean) => {
    const el = wrap.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void }) | null;
    const client = detectMobileBrowserClient();
    if (client.isAndroidApp) {
      const ok = await PlajahAndroidRuntimeBridge.setImmersive(want, lockLandscape);
      if (ok) {
        setFsActive(want);
        frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active: want }, window.location.origin);
        return;
      }
    }
    try {
      if (want && el && typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen({ navigationUI: 'hide' });
        if (lockLandscape) {
          try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape'); } catch { /* optional */ }
        }
        setFsActive(true);
        frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active: true }, window.location.origin);
        return;
      }
    } catch { /* fall through */ }
    const active = await setGameFullscreen(want, { lockLandscape });
    setFsActive(active);
    frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active }, window.location.origin);
  }, []);

  const handleExit = useCallback(() => {
    if (isGameFullscreen()) void applyHostFullscreen(false);
    onExit();
  }, [applyHostFullscreen, onExit]);

  useEffect(() => {
    const onResize = () => {
      const c = detectMobileBrowserClient();
      setIsMobileUi(c.isMobile || window.innerWidth <= 900);
    };
    window.addEventListener('resize', onResize, { passive: true });
    const offFs = onGameFullscreenChange((active) => {
      setFsActive(active);
      frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active }, window.location.origin);
    });
    return () => { window.removeEventListener('resize', onResize); offFs(); };
  }, []);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: string; want?: boolean; lockLandscape?: boolean } | null;
      if (d?.type === 'eraclash3d:exit' || d?.type === 'plajah.exit') handleExit();
      if (d?.type === 'plajah.fullscreen.set') {
        void applyHostFullscreen(Boolean(d.want), d.lockLandscape);
      } else if (d?.type === 'plajah.fullscreen.toggle') {
        void applyHostFullscreen(!isGameFullscreen(), d.lockLandscape);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [applyHostFullscreen, handleExit]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const playSrc = "/games/era-clash/3d/play/index.html" + (getPlatformInfo().isTV ? "?tv=1" : "");

  const handlePopOut = useCallback(() => {
    try {
      const opened = window.open(playSrc, '_blank', 'noopener,noreferrer');
      if (opened) handleExit();
    } catch { /* popup blocked — stay inline */ }
  }, [playSrc, handleExit]);

  return (
    <div ref={wrap} className="fixed inset-0 z-[10000] bg-black">
      <iframe
        ref={frame}
        title="Era Clash 3D Campaign"
        src={playSrc}
        className="absolute inset-0 w-full h-full border-0"
        allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write"
        allowFullScreen
        onLoad={() => {
          frame.current?.focus();
          frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active: isGameFullscreen() }, window.location.origin);
        }}
      />
      {isMobileUi ? (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 6px)' }}
        >
          {mobileBarOpen ? (
            <div className="flex items-center gap-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/20 px-2 py-1 shadow-lg">
              <button
                type="button"
                onClick={() => { void applyHostFullscreen(!fsActive, true); setMobileBarOpen(false); }}
                aria-label={fsActive ? 'Exit full screen' : 'Full screen'}
                className="flex items-center gap-1.5 min-h-[36px] px-3 rounded-full text-[11px] font-semibold tracking-wider uppercase text-cyan-200 bg-cyan-500/15 border border-cyan-400/35 active:scale-95"
              >
                {fsActive ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{fsActive ? 'Window' : 'Full Screen'}</span>
              </button>
              <button
                type="button"
                onClick={handleExit}
                title="Exit Era Clash 3D"
                className="flex items-center gap-1 min-h-[36px] px-3 rounded-full text-[11px] font-semibold tracking-wider uppercase text-amber-100 bg-amber-500/15 border border-amber-400/35 active:scale-95"
              >
                <X size={14} />
                <span>Exit</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileBarOpen(false)}
                aria-label="Hide bar"
                className="min-w-[32px] min-h-[36px] px-2 rounded-full text-xs text-white/65 active:text-white"
              >
                ▴
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMobileBarOpen(true)}
              aria-label="Game window & full screen options"
              className="flex items-center gap-1.5 px-3 py-1 min-h-[30px] rounded-full bg-black/55 backdrop-blur-sm border border-white/15 text-[10px] font-semibold tracking-widest uppercase text-white/75 active:bg-black/85 active:text-white"
            >
              {fsActive ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              <span>{fsActive ? 'FS' : 'Full Screen'}</span>
              <span className="opacity-50">·</span>
              <span>Exit</span>
            </button>
          )}
        </div>
      ) : (
        <div
          className="absolute bottom-3 right-3 z-20 flex items-center gap-2"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <button
            type="button"
            onClick={handlePopOut}
            title="Open Era Clash 3D in a dedicated browser tab for isolated CPU & GPU performance"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-emerald-100 hover:bg-black/90 hover:text-white rounded border border-emerald-400/35"
          >
            <ExternalLink size={13} />
            <span>Pop Out · Best FPS</span>
          </button>
          <button
            type="button"
            onClick={() => void applyHostFullscreen(!fsActive)}
            title={fsActive ? 'Exit Full Screen' : 'Full Screen'}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-cyan-100 hover:bg-black/90 hover:text-white rounded border border-cyan-400/30"
          >
            {fsActive ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{fsActive ? 'Window' : 'Full Screen'}</span>
          </button>
          <button
            type="button"
            onClick={handleExit}
            title="Exit Era Clash 3D"
            className="px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-amber-100 hover:bg-black/90 hover:text-white rounded border border-amber-500/30"
          >
            Exit ✕
          </button>
        </div>
      )}
    </div>
  );
}
