// The real Live TV+ players for 8.3 and 8.4, without the app around them.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PulsePlayer from '../../components/tv/PulsePlayer';
import OpusPlayer from '../../components/tv/OpusPlayer';

function Lab() {
  const [ch, setCh] = useState(new URLSearchParams(location.search).get('ch') === 'opus' ? 'opus' : 'pulse');
  const [muted, setMuted] = useState(false);
  return (
    <div className="fixed inset-0 text-white">
      {ch === 'pulse' ? <PulsePlayer muted={muted} /> : <OpusPlayer muted={muted} />}
      <div className="absolute top-3 left-3 flex gap-2 z-10">
        {['pulse', 'opus'].map((id) => <button key={id} onClick={() => setCh(id)} className="px-3 py-1.5 rounded-full bg-black/60 text-[12px]">{id === 'pulse' ? '8.3 Pulse' : '8.4 Opus'}</button>)}
        <button onClick={() => setMuted((m) => !m)} className="px-3 py-1.5 rounded-full bg-black/60 text-[12px]">{muted ? 'Sound on' : 'Mute'}</button>
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Lab />);
