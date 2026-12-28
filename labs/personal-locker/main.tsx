// The real locker, film page, players and Continue Watching service on lab data. See vite.config.mjs.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { GlobalPlayerProvider } from '../../contexts/GlobalPlayerContext';
import { FediverseProvider } from '../../contexts/FediverseContext';
import PersonalVideoLocker from '../../components/PersonalVideoLocker';
import MoviesTVView from '../../components/MoviesTVView';
import MovieUXView from '../../components/MovieUXView';
import { auth, fetchPersonalVideoById, fetchProjectFromCloud, fetchVideoById } from '../../services/backendService';
import { getContinueWatching, type WatchEntry } from '../../services/watchHistoryService';
import { findWatchedTitle } from '../../services/resumeLookup';

// ?cinema = the whole Cinema page as people see it (its My Library tab holds the locker).
const CINEMA = new URLSearchParams(location.search).has('cinema');

function Lab() {
  const [film, setFilm] = useState<any>(null);
  const [rows, setRows] = useState<WatchEntry[]>([]);
  useEffect(() => { if (!film) getContinueWatching('TALEO').then(setRows); }, [film]);
  const resume = async (id: string) => {
    const m = await findWatchedTitle(id, { personal: fetchPersonalVideoById, video: fetchVideoById, album: fetchProjectFromCloud, archive: async () => null });
    if (m?.kind === 'ITEM') setFilm(m.item);
  };
  if (film) return <MovieUXView item={film} onBack={() => setFilm(null)} onVisitUser={() => {}} currentUser={auth.currentUser} />;
  if (CINEMA) return <MoviesTVView onBack={() => {}} onSelectMovie={setFilm} />;
  return (
    <div className="min-h-screen bg-black text-white p-8">
      <h2>Continue Watching</h2>
      <ul>{rows.map(e => <li key={e.id}><button onClick={() => resume(e.id)}>Resume {e.title} {e.positionUnknown ? '(opened)' : `${Math.round(e.positionSec)} / ${Math.round(e.durationSec)} s`}</button></li>)}</ul>
      <button onClick={() => setFilm({ id: 'embed_1', ownerId: 'kofa-lab', title: 'Embed film', url: '', embedUrl: '/lab/embed', timestamp: 1 })}>Open embed film</button>
      <PersonalVideoLocker onPlay={setFilm} />
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<FediverseProvider><GlobalPlayerProvider><Lab /></GlobalPlayerProvider></FediverseProvider>);
