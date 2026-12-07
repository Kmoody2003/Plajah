// Chora Discover lab entry. Fixture Plajah albums + live Audius. Tabs: Discover, Radio, Artist.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ChoraDiscover from '../../components/chora/ChoraDiscover';
import JourneyBuilder from '../../components/chora/JourneyBuilder';
import ArtistElsewhere, { socialLinksFrom } from '../../components/chora/ArtistElsewhere';
import { fetchAudiusFeaturedArtists, fetchAudiusTrendingPlaylists, type AudiusArtist, type AudiusPlaylist } from '../../services/audiusService';
import { played, onPlayed } from './playerStub';

const nativeAlbum = (id: string, artist: string, title: string, genre: string, bpms: number[]) => ({
  id, ownerId: `uid_${artist.replace(/\W/g, '')}`, title, artist, genre, coverImage: '', description: '', createdAt: Date.now(), themeColor: '#6B0099', type: 'MUSIC',
  tracks: bpms.map((bpm, i) => ({ id: `${id}_t${i}`, title: `${title} ${i + 1}`, artist, genre, url: `https://example.invalid/${id}_${i}.mp3`, duration: 200 + i * 15, audioAnalysis: { bpm } })),
});
const ALBUMS: any[] = [
  nativeAlbum('a1', 'Nia Vale', 'Velvet Hours', 'R&B/Soul', [72, 84, 90, 68]),
  nativeAlbum('a2', 'D-Lux 313', 'Woodward Nights', 'Hip-Hop/Rap', [92, 140, 88, 150]),
  nativeAlbum('a3', 'Sable Choir', 'Sunday Light', 'Gospel', [76, 104, 120]),
  nativeAlbum('a4', 'Kairo', 'Neon Drift', 'Electronic', [122, 128, 174]),
];

const App: React.FC = () => {
  const [tab, setTab] = useState<'DISCOVER' | 'RADIO' | 'ARTIST'>('DISCOVER');
  const [playlists, setPlaylists] = useState<AudiusPlaylist[]>([]);
  const [artist, setArtist] = useState<AudiusArtist | null>(null);
  const [, bump] = useState(0);
  useEffect(() => onPlayed(() => bump(x => x + 1)), []);
  useEffect(() => {
    fetchAudiusTrendingPlaylists(8).then(setPlaylists);
    fetchAudiusFeaturedArtists(12).then(a => setArtist(a.find(x => x.instagramHandle || x.twitterHandle || x.website) || a[0] || null));
  }, []);
  const last = played[0];
  return (
    <div style={{ minHeight: '100vh', background: '#020202' }}>
      <nav aria-label="Lab views" className="flex gap-2 p-4 sticky top-0 z-10" style={{ background: 'rgba(2,2,2,0.9)' }}>
        {(['DISCOVER', 'RADIO', 'ARTIST'] as const).map(t => (
          <button key={t} type="button" onClick={() => setTab(t)} className="h-[34px] px-4 rounded-full text-sm font-bold"
            style={tab === t ? { background: '#fff', color: '#020202' } : { background: 'rgba(255,255,255,0.07)', color: '#fff' }}>{t}</button>
        ))}
        {last && <span id="last-played" className="ml-auto self-center text-xs text-white/70">Playing “{last.album}”: {last.tracks} songs, {last.native} Plajah</span>}
      </nav>
      {tab === 'DISCOVER' && (
        <ChoraDiscover albums={ALBUMS} curatedPlaylists={[]} audiusPlaylists={playlists}
          onSelectAlbum={a => console.log('[lab] open album', a.title)} onVisitUser={u => console.log('[lab] visit', u)}
          onPlayAudiusPlaylist={p => console.log('[lab] play playlist', p.title)} onOpenTab={t => (t === 'RADIO' ? setTab('RADIO') : console.log('[lab] tab', t))}
          onOpenConservatory={() => console.log('[lab] conservatory')} onNavigate={v => console.log('[lab] navigate', v)} />
      )}
      {tab === 'RADIO' && <div className="px-4 sm:px-6 lg:px-12 pt-6"><JourneyBuilder albums={ALBUMS} onSelectAlbum={a => console.log('[lab] open', a.title)} /></div>}
      {tab === 'ARTIST' && artist && (
        <div className="px-4 sm:px-6 lg:px-12 pt-6">
          <h1 className="text-white text-3xl font-black mb-4">{artist.name}</h1>
          <ArtistElsewhere artistName={artist.name} socials={socialLinksFrom(artist)} latestAlbum="Latest Album" audiusUserId={artist.id} inCollection />
        </div>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
