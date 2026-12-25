// A seat in a music venue (games: Apex's Opus halls and Blue Lantern rooms): the channel's own player,
// full screen and nothing else, opened at /?venueTv=opus|blue-lantern by the game's seat overlay.
// Same player, same clock, same picture and sound as the channel on Plajah TV.
// Esc asks the game (the parent frame) to take you out of your seat.

//
// &ear=1 (Blue Lantern): the sound alone, for a booth in the game's own room. It starts at &level= (0..1), the game turns it up and down
// (plajah-venue-level), and it tells the game which moment of the channel is being heard (plajah-venue-heard) so the band on the stand matches.

import React, { useEffect, useMemo, useState } from 'react';

const OpusPlayer = React.lazy(() => import('./OpusPlayer'));
const JazzPlayer = React.lazy(() => import('./JazzPlayer'));

const TvVenueEmbed: React.FC<{ channel: string }> = ({ channel }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && window.parent !== window) window.parent.postMessage({ type: 'plajah-venue-leave' }, '*');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const ear = useMemo(() => new URLSearchParams(location.search).get('ear') === '1' && channel === 'blue-lantern', [channel]);
  const [level, setLevel] = useState(() => { const v = Number(new URLSearchParams(location.search).get('level') ?? 0.4); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.4; });
  useEffect(() => {
    if (!ear) return;
    const hear = (e: MessageEvent): void => {
      const m = e.data as { type?: string; level?: number } | null;
      if (e.source === window.parent && m?.type === 'plajah-venue-level' && Number.isFinite(m.level)) setLevel(Math.min(1, Math.max(0, m.level!)));
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, [ear]);
  if (ear) return <React.Suspense fallback={null}><JazzPlayer ear={{ level, onHeard: (h) => { if (window.parent !== window) window.parent.postMessage({ type: 'plajah-venue-heard', ...h }, '*'); } }} /></React.Suspense>;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden' }}>
      <React.Suspense fallback={<div style={{ width: '100%', height: '100%', background: '#000' }} />}>
        {channel === 'opus' ? <OpusPlayer muted={false} /> : <JazzPlayer muted={false} />}
      </React.Suspense>
    </div>
  );
};

export default TvVenueEmbed;
