// A seat in a music venue (games: Apex's Opus halls and Blue Lantern rooms): the channel's own player,
// full screen and nothing else, opened at /?venueTv=opus|blue-lantern by the game's seat overlay.
// Same player, same clock, same picture and sound as the channel on Plajah TV.
// Esc asks the game (the parent frame) to take you out of your seat.

import React, { useEffect } from 'react';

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
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden' }}>
      <React.Suspense fallback={<div style={{ width: '100%', height: '100%', background: '#000' }} />}>
        {channel === 'opus' ? <OpusPlayer muted={false} /> : <JazzPlayer muted={false} />}
      </React.Suspense>
    </div>
  );
};

export default TvVenueEmbed;
