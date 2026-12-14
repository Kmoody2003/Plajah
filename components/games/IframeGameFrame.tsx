import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../../services/backendService';
import { attachGameSaveBridge } from '../../services/gameSaves';

/**
 * A first-party game served from /games/<name>/play as its own page (for example Apex Elohim, the racing game).
 * Full-screen iframe with an exit button; the game can post { type: 'plajah.exit' } to leave.
 */
export default function IframeGameFrame({ src, title, onExit, gameId }: { src: string; title: string; onExit: () => void; gameId?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);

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
      const d = e.data as { type?: string } | null;
      if (d?.type === 'plajah.exit') onExit();
      // Online play (realtime races): the same-origin game asks for the player's Firebase ID token to call /api/gamer/rt.
      if (d?.type === 'plajah.gamerToken.request') {
        const target = frame.current?.contentWindow;
        void (auth.currentUser?.getIdToken() ?? Promise.resolve(null)).catch(() => null)
          .then(token => target?.postMessage({ type: 'plajah.gamerToken', token }, window.location.origin));
      }
      // The game's broadcast intro calls the signed-in player by their Plajah name (null for a guest; the game then uses its own driver name).
      if (d?.type === 'plajah.player.request') {
        frame.current?.contentWindow?.postMessage({ type: 'plajah.player', name: auth.currentUser?.displayName ?? null }, window.location.origin);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onExit]);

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
    <div className="fixed inset-0 z-[10000] bg-black">
      <iframe
        ref={frame}
        title={title}
        src={src}
        className="absolute inset-0 w-full h-full border-0"
        allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write"
        allowFullScreen
        onLoad={() => frame.current?.focus()}
      />
      <button
        onClick={onExit}
        title={'Exit ' + title}
        className="absolute bottom-3 right-3 px-3 py-1.5 text-xs tracking-widest uppercase bg-black/70 text-amber-100 hover:bg-black/90 hover:text-white rounded border border-amber-500/30"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        Exit ✕
      </button>
    </div>,
    document.body
  );
}
