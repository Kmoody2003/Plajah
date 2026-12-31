import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Maximize2, Minimize2, X } from 'lucide-react';
import { auth } from '../../services/backendService';
import { attachGameSaveBridge } from '../../services/gameSaves';
import type { GameLive } from '../../services/gameLive';
import {
  detectMobileBrowserClient,
  isGameFullscreen,
  onGameFullscreenChange,
  PlajahAndroidRuntimeBridge,
  setGameFullscreen,
} from '../../playkit/platform/mobileStandard';

/**
 * A first-party game served from /games/<name>/play as its own page (for example Apex Elohim, the racing game).
 * Full-screen iframe with a mobile-safe fullscreen & exit bar; the game can post { type: 'plajah.exit' } to leave
 * or { type: 'plajah.fullscreen.set', want } to toggle fullscreen on the host container.
 */
export default function IframeGameFrame({ src, title, onExit, gameId }: { src: string; title: string; onExit: () => void; gameId?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const live = useRef<GameLive | null>(null);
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
    } catch { /* fall through to shared controller */ }
    const active = await setGameFullscreen(want, { lockLandscape });
    setFsActive(active);
    frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active }, window.location.origin);
  }, []);

  const handleExit = useCallback(() => {
    if (isGameFullscreen()) void applyHostFullscreen(false);
    onExit();
  }, [applyHostFullscreen, onExit]);

  // Track viewport size so mobile touch controls at bottom-right never collide with host Exit/Fullscreen buttons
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
    const forwardRuntimeEvent = (eventName: string) => (ev: Event) => {
      const detail = (ev as CustomEvent).detail ?? {};
      try {
        frame.current?.contentWindow?.postMessage({ type: 'plajah.runtime.event', eventName, detail }, window.location.origin);
      } catch { /* ignore cross-origin */ }
    };
    const onMemPressure = forwardRuntimeEvent('plajah:memory-pressure');
    const onThermalChange = forwardRuntimeEvent('plajah:thermal-change');
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        try {
          frame.current?.contentWindow?.postMessage({ type: 'plajah.runtime.event', eventName: 'plajah:memory-pressure', detail: { severity: 'moderate' } }, window.location.origin);
        } catch { /* ignore */ }
      }
    };
    window.addEventListener('plajah:memory-pressure', onMemPressure);
    window.addEventListener('plajah:thermal-change', onThermalChange);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('plajah:memory-pressure', onMemPressure);
      window.removeEventListener('plajah:thermal-change', onThermalChange);
      document.removeEventListener('visibilitychange', onVisChange);
      offFs();
    };
  }, []);

  // Cloud save: the game asks this page to load and store its progress (services/gameSaves.ts). Attached before the iframe loads so the game's first message is heard.
  useEffect(() => {
    if (!gameId) return;
    let origin = window.location.origin;
    try { origin = new URL(src, window.location.href).origin; } catch { /* keep the page origin */ }
    return attachGameSaveBridge({ gameId, userId: auth.currentUser?.uid ?? null, gameOrigin: origin, frame: () => frame.current?.contentWindow ?? null });
  }, [gameId, src]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: string; want?: boolean; lockLandscape?: boolean } | null;
      if (d?.type === 'plajah.exit' || d?.type === 'ravencrest:exit' || d?.type === 'eraclash3d:exit') handleExit();
      if (d?.type === 'plajah.fullscreen.set') {
        void applyHostFullscreen(Boolean(d.want), d.lockLandscape);
      } else if (d?.type === 'plajah.fullscreen.toggle') {
        void applyHostFullscreen(!isGameFullscreen(), d.lockLandscape);
      }
      // Online play (realtime races): the same-origin game asks for the player's Firebase ID token to call /api/gamer/rt.
      if (d?.type === 'plajah.gamerToken.request') {
        const target = frame.current?.contentWindow;
        void (auth.currentUser?.getIdToken() ?? Promise.resolve(null)).catch(() => null)
          .then(token => target?.postMessage({ type: 'plajah.gamerToken', token }, window.location.origin));
      }
      // One-press streaming (playkit/live/dock.ts): this page owns the account, so it makes and ends the Reello stream; the game sends the picture.
      if (d?.type === 'plajah.live.start') {
        const ask = e.data as { id?: string; title?: string }, target = frame.current?.contentWindow;
        void (async () => {
          try {
            const { startGameLive } = await import('../../services/gameLive');
            await live.current?.end();
            live.current = await startGameLive({ title: String(ask.title ?? title), gameId: gameId ?? title });
            if (!frame.current) { void live.current.end(); return; }                 // the player left while it was starting
            target?.postMessage({ type: 'plajah.live.start.reply', id: ask.id, streamId: live.current.streamId }, window.location.origin);
          } catch (err) { target?.postMessage({ type: 'plajah.live.start.reply', id: ask.id, error: err instanceof Error ? err.message : 'The stream could not start.' }, window.location.origin); }
        })();
      } else if (d?.type === 'plajah.live.end') { void live.current?.end(); live.current = null; }
      // The game's broadcast intro calls the signed-in player by their Plajah name (null for a guest; the game then uses its own driver name).
      if (d?.type === 'plajah.player.request') {
        frame.current?.contentWindow?.postMessage({ type: 'plajah.player', name: auth.currentUser?.displayName ?? null }, window.location.origin);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [applyHostFullscreen, handleExit, gameId, title]);
  useEffect(() => () => { void live.current?.end(); live.current = null; }, []);   // leaving the game ends its stream

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // The whole Plajah app stays mounted under this overlay and fights the game for the one main thread and the compositor: take it out of layout and paint while the game runs.
    const root = document.getElementById('root');
    const prevDisplay = root?.style.display ?? '';
    if (root) root.style.display = 'none';
    return () => { document.body.style.overflow = prev; if (root) root.style.display = prevDisplay; };
  }, []);

  return createPortal(
    <div ref={wrap} className="fixed inset-0 z-[10000] bg-black">
      <iframe
        ref={frame}
        title={title}
        src={src}
        className="absolute inset-0 w-full h-full border-0"
        allow="fullscreen; autoplay; gamepad; xr-spatial-tracking; microphone; camera; display-capture; clipboard-read; clipboard-write; web-share"
        allowFullScreen
        onLoad={() => {
          frame.current?.focus();
          frame.current?.contentWindow?.postMessage({ type: 'plajah.fullscreen.state', active: isGameFullscreen() }, window.location.origin);
        }}
      />
      {isMobileUi ? (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5"
          style={{ top: 'env(safe-area-inset-top, 0px)' }}
        >
          {mobileBarOpen ? (
            <div className="mt-1.5 flex items-center gap-1.5 rounded-full bg-black/88 backdrop-blur-md border border-white/22 px-2 py-1 shadow-xl">
              <button
                type="button"
                onClick={() => { void applyHostFullscreen(!fsActive, true); setMobileBarOpen(false); }}
                aria-label={fsActive ? 'Exit full screen' : 'Full screen'}
                className="flex items-center gap-1.5 min-h-[38px] px-3 rounded-full text-[11px] font-semibold tracking-wider uppercase text-cyan-200 bg-cyan-500/15 border border-cyan-400/35 active:scale-95"
              >
                {fsActive ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{fsActive ? 'Window' : 'Full Screen'}</span>
              </button>
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleExit()}
                className="flex items-center gap-1 min-h-[38px] px-2.5 rounded-full text-[11px] font-semibold tracking-wider uppercase text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 active:scale-95"
              >
                <ExternalLink size={13} />
                <span>Tab</span>
              </a>
              <button
                type="button"
                onClick={handleExit}
                title={'Exit ' + title}
                className="flex items-center gap-1 min-h-[38px] px-3 rounded-full text-[11px] font-semibold tracking-wider uppercase text-amber-100 bg-amber-500/15 border border-amber-400/35 active:scale-95"
              >
                <X size={14} />
                <span>Exit</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileBarOpen(false)}
                aria-label="Hide bar"
                className="min-w-[34px] min-h-[38px] px-2 rounded-full text-xs text-white/70 active:text-white"
              >
                ▴
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMobileBarOpen(true)}
              aria-label="Game window, full screen, and exit options"
              className="flex items-center gap-1.5 px-3 py-0.5 min-h-[22px] rounded-b-xl bg-black/58 backdrop-blur-sm border-x border-b border-white/18 text-[9px] font-semibold tracking-[0.14em] uppercase text-white/75 active:bg-black/88 active:text-white"
            >
              {fsActive ? <Minimize2 size={10} /> : <Maximize2 size={10} />}
              <span>MENU</span>
              <span className="opacity-45">·</span>
              <X size={10} />
            </button>
          )}
        </div>
      ) : (
        <div
          className="absolute bottom-3 right-3 z-20 flex items-center gap-2"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => handleExit()}
            title="Open in its own isolated browser tab for best CPU & GPU framerate"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-emerald-200 hover:bg-black/90 hover:text-white rounded border border-emerald-400/30"
          >
            <ExternalLink size={13} />
            <span>Pop Out · Best FPS</span>
          </a>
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
            title={'Exit ' + title}
            className="px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-amber-100 hover:bg-black/90 hover:text-white rounded border border-amber-500/30"
          >
            Exit ✕
          </button>
        </div>
      )}
    </div>,
    document.body
  );
}
