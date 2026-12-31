import React, { useEffect, useRef, useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import { auth } from '../../services/backendService';
import type { GameLive } from '../../services/gameLive';
import type { LiveDock } from '../../playkit/live/dock';
import { ComingSoonNote } from '../ui/ComingSoonNote';

/**
 * Stream any game on this computer: pick its window, and it goes to Reello with the same one-press setup Playkit games use.
 * The picture is captured by the browser or the Plajah app, so the game needs nothing installed.
 */
export default function StreamAnyGame({ onAdvanced }: { onAdvanced?: () => void }) {
  const slot = useRef<HTMLSpanElement>(null);
  const [can] = useState(() => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia);
  useEffect(() => {
    if (!can) return;
    let dock: LiveDock | null = null, live: GameLive | null = null, gone = false;
    void import('../../playkit/live/dock').then(({ LiveDock }) => {
      if (gone || !slot.current) return;
      dock = new LiveDock({
        gameId: 'pc-window', gameName: 'PC game', getToken: async () => (await auth.currentUser?.getIdToken()) ?? null,
        pick: async () => {
          const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60, max: 60 }, width: { max: 1920 }, height: { max: 1080 } }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, selfBrowserSurface: 'exclude', systemAudio: 'include' } as DisplayMediaStreamOptions);
          const picture = s.getVideoTracks()[0]; picture.contentHint = 'motion';
          return { picture, sound: s.getAudioTracks()[0] ?? null };
        },
        host: {
          start: async title => { const { startGameLive } = await import('../../services/gameLive'); live = await startGameLive({ title, gameId: 'pc-window' }); return live.streamId; },
          end: () => { void live?.end(); live = null; },
        },
      });
      slot.current.append(dock.liveBtn);
    });
    return () => { gone = true; dock?.dispose(); void live?.end(); };
  }, [can]);

  return (
    <section aria-label="Stream any PC game" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, padding: '14px 18px', margin: '0 0 16px', borderRadius: 18, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.12)', color: '#fff' }}>
      <MonitorPlay size={22} aria-hidden />
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <strong style={{ display: 'block', fontSize: 15 }}>Stream any game on this PC</strong>
        <span style={{ fontSize: 13, color: 'rgba(255,255,255,.7)' }}>{can ? 'Start your game, press Stream and pick its window. To send its sound too, share the whole screen and turn on “Also share system audio”.' : 'This needs a computer with Chrome, Edge or the Plajah app.'}</span>
      </div>
      <ComingSoonNote>Streams are public on Reello. This is still being tested.</ComingSoonNote>
      <span ref={slot} />
      {onAdvanced && <button type="button" onClick={onAdvanced} style={{ minHeight: 34, padding: '6px 12px', borderRadius: 999, border: '1px solid rgba(255,255,255,.2)', background: 'transparent', color: '#fff', fontSize: 12, fontWeight: 700 }}>Advanced: video switcher</button>}
    </section>
  );
}
