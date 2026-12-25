// Games lab entry: ?view=hub shows the gamer card + leaderboards, ?view=concourse the Games home + game pages
// (Concourse layout, ?game=<catalog id> opens a page), ?view=tv the television screen, otherwise Cyber Tic Tac Toe.
//   npx vite --config games-lab.vite.config.mjs  ->  http://127.0.0.1:3234/?as=alice
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import CyberTicTacToe from '../../components/games/CyberTicTacToe';
import GamerHub from '../../components/games/GamerHub';
import GamesConcourse from '../../components/games/concourse/GamesConcourse';
import GameDetailPage from '../../components/games/GameDetailPage';
import { useConcourseFont, logPlay } from '../../components/games/concourse/shared';
import { getPlajahGameById, type PlajahGameEntry } from '../../data/plajahGamesCatalog';
import { gamer, failed, type GamerProfile } from '../../services/gamerNet/client';
import GamesTvView from '../../components/tv/GamesTvView';
import { setPartyMatchOpener, ensurePartyDock } from '../../components/games/together/PartyDock';
import { MatchPanel, GX_CSS } from '../../components/games/social/GameParts';

// Party matches open in a lab sheet (the app uses the game overlay instead).
function PartyMatchSheet() {
  const [id, setId] = useState<string | null>(null);
  React.useEffect(() => { setPartyMatchOpener(m => setId(m.id)); ensurePartyDock(); }, []);
  if (!id) return null;
  return (
    <div style={{ position: 'fixed', right: 14, top: 14, width: 360, maxHeight: '92vh', overflowY: 'auto', zIndex: 50, background: '#070814', borderRadius: 20, padding: 12, border: '1px solid rgba(0,240,255,.3)' }} data-testid="party-match">
      <style>{GX_CSS}</style>
      <MatchPanel key={id} matchId={id} onLeave={() => setId(null)} onNext={setId} />
    </div>
  );
}
import TableGame from '../../components/games/table/TableGame';
import VenueTable from '../../components/games/table/VenueTable';

function ConcourseLab() {
  useConcourseFont();
  const [page, setPage] = useState<PlajahGameEntry | null>(() => getPlajahGameById(new URLSearchParams(location.search).get('game') || '') ?? null);
  const [me, setMe] = useState<GamerProfile | null>(null);
  const [said, setSaid] = useState('');
  React.useEffect(() => { void gamer.me().then(r => { if (!failed(r)) setMe(r.profile); }); }, []);
  const play = (g: PlajahGameEntry) => { logPlay(g); setSaid(`Launch: ${g.title} (${g.launch.type})`); };
  return (
    <div className="gcx" style={{ height: '100dvh', overflowY: 'auto' }}>
      <header className="gcx-bar"><div className="gcx-wrap"><button type="button" className="gcx-mark" onClick={() => setPage(null)}><i />Plajah <b>Games</b></button><span style={{ marginLeft: 'auto', color: 'var(--gx-mint)', fontSize: 13 }} data-testid="said">{said}</span></div></header>
      <div className="gcx-wrap">
        {page ? <GameDetailPage game={page} onBack={() => setPage(null)} onPlayNow={play} />
          : <GamesConcourse profile={me} onOpenGame={setPage} onPlay={play} onHostLive={() => setSaid('Host live')} onOpenPassport={() => setSaid('Passport')} onOpenLeaderboards={() => setSaid('Leaderboards')} />}
      </div>
    </div>
  );
}

function Lab() {
  const v = new URLSearchParams(location.search).get('view');
  const [view, setView] = useState(v === 'hub' ? 'hub' : v === 'concourse' ? 'concourse' : 'game');
  // ?view=table&game=chess|checkers|dominoes|spades|euchre|bidwhist — the table games.
  if (v === 'table') return <div style={{ height: '100dvh', overflowY: 'auto' }}><TableGame gameId={new URLSearchParams(location.search).get('game') || 'chess'} onExit={() => location.assign(`?as=${new URLSearchParams(location.search).get('as') || ''}&view=hub`)} /></div>;
  if (new URLSearchParams(location.search).get('view') === 'tv') return <GamesTvView userProfile={null} />;   // the television screen (?tv=1 forces TV mode)
  if (view === 'concourse') return <ConcourseLab />;
  if (view === 'hub') return <div style={{ padding: 16 }}><button onClick={() => setView('game')} style={{ marginBottom: 12 }}>← Game</button><GamerHub /></div>;
  return <CyberTicTacToe onExit={() => setView('hub')} onOpenLeaderboard={() => setView('hub')} />;
}
// ?venueTable=train — the games as Apex's observation car lays them on its table (see-through).
const onTrain = new URLSearchParams(location.search).get('venueTable');
// ?venueTv=blue-lantern&ear=1 — the channel's player as the game's venues open it.
const venueTv = new URLSearchParams(location.search).get('venueTv');
const TvVenueEmbed = React.lazy(() => import('../../components/tv/TvVenueEmbed'));
createRoot(document.getElementById('root')!).render(venueTv ? <React.Suspense fallback={null}><TvVenueEmbed channel={venueTv} /></React.Suspense> : onTrain ? <VenueTable venue={onTrain} game={new URLSearchParams(location.search).get('game') ?? undefined} /> : <><Lab /><PartyMatchSheet /></>);
