// Solo card games (Solitaire, Blackjack): the same Grand Parlor shell as the table games, with How to Play and a
// coach toggle. Results go to the player's Gamer Ledger as local play (never rated). Blackjack uses play chips only.
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { GraduationCap, Lightbulb, Palette, Volume2, VolumeX } from 'lucide-react';
import { gamer, isSignedIn } from '../../../services/gamerNet/client';
import { isNewTo } from '../../../services/gamerNet/howto';
import HowToPlay from '../howto/HowToPlay';
import { VenueBackdrop } from '../cards/VenueBackdrop';
import { SpotButton, SpotDialog, SpotFrame, inPlace, type SpotId } from './PlaySpots';
import ParlorLocker from '../cards/ParlorLocker';
import { recordParlor, useNitro, useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import TableFx, { cue } from './TableFx';
import { NitroBurst, NitroToggle } from '../cards/NitroBurst';
import { startParlorSync } from '../../../services/gamerNet/cosmetics/cloud';
import { playSfx, setSfxRoom, useSfxPrefs } from '../../../services/gamerNet/sfx/parlorSfx';

const SolitaireGame = lazy(() => import('../solo/SolitaireGame'));
const BlackjackGame = lazy(() => import('../solo/BlackjackGame'));

export const SOLO_GAMES: Record<string, { title: string; blurb: string; glyph: string }> = {
  solitaire: { title: 'Solitaire', blurb: 'Klondike · Draw 1 or Draw 3 · unlimited undo', glyph: '🂡' },
  blackjack: { title: 'Blackjack', blurb: 'Beat the dealer to 21 · play chips only, no real money', glyph: '🂮' },
};

export default function SoloTable({ gameId, onExit }: { gameId: string; onExit(): void }) {
  const g = SOLO_GAMES[gameId];
  const [learn, setLearn] = useState(() => isNewTo(gameId));
  const [coach, setCoach] = useState(() => isNewTo(gameId));
  const [locker, setLocker] = useState(false);
  const [spots, setSpots] = useState(false);
  const [spot, setSpot] = useState<SpotId | null>(null);
  const closeSpots = useCallback(() => setSpots(false), []);
  const look = useParlorLook();
  useEffect(() => { startParlorSync(); }, []);
  useEffect(() => { setSfxRoom(look.venue.id); }, [look.venue.id]);
  const hands = useRef(0);
  const [nitro, setNitro] = useNitro();
  const [burst, setBurst] = useState('');
  const wins = useRef(0);
  const [sfx, setSfx] = useSfxPrefs();
  const onResult = (r: 'win' | 'loss' | 'draw') => {
    // A Solitaire deal is a whole game; Blackjack hands are quick, so five hands count as one Parlor play.
    if (r === 'win') setBurst(`win-${++wins.current}`);
    if (gameId === 'blackjack') { if (r === 'win') cue('pot', '.vt-felt'); else playSfx(r === 'loss' ? 'nope' : 'tie', 0.1); }
    else if (r === 'win') cue('win', '.vt', { text: nitro ? undefined : 'Solved' });
    else playSfx(r === 'loss' ? 'lose' : 'tie', 0.3);
    if (gameId !== 'blackjack') recordParlor(r === 'win' ? 'win' : 'play');
    else if (++hands.current % 5 === 0) recordParlor('play');
    if (isSignedIn()) void gamer.local(gameId, r, 'local');
  };
  if (!g) return null;
  return (
    <div className={`parlor-touch relative min-h-full w-full overflow-x-hidden bg-gradient-to-b from-[#07110e] via-[#070e12] to-[#05080f] text-white${nitro ? ' nitro' : ''}`} data-testid={`solo-${gameId}`}>
      <TableFx />
      {nitro && <NitroBurst fire={burst} title={gameId === 'solitaire' ? 'SOLVED!' : 'WINNER'} />}
      <VenueBackdrop venue={look.venue} className="pointer-events-none fixed inset-0 z-0" />
      <header className="relative z-10 flex items-center gap-2 border-b border-amber-400/20 bg-black/45 py-2 pl-2.5 pr-14 sm:pr-16 parlor-head pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-md sm:gap-3 sm:px-4 sm:py-3">
        <button type="button" onClick={onExit} aria-label="Back to games" className="tap-chip shrink-0 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-sm font-semibold transition hover:bg-white/15 sm:px-3">←<span className="hidden sm:inline"> Games</span></button>
        <div className="flex shrink-0 items-center gap-2.5 lg:min-w-0 lg:shrink">
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-500/25 to-emerald-600/20 text-xl text-amber-200 sm:flex">{g.glyph}</span>
          <div className="min-w-0">
            <h1 className="text-[14px] leading-tight max-sm:max-w-[4.7rem] sm:whitespace-nowrap font-bold tracking-tight text-amber-50 sm:text-lg">{g.title}</h1>
            <p className="hidden truncate text-xs text-white/60 lg:block">{g.blurb}</p>
          </div>
        </div>
        <div className="ml-auto flex min-w-0 shrink items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:shrink-0 sm:gap-2 sm:overflow-visible [&::-webkit-scrollbar]:hidden">
          <button type="button" onClick={() => setLearn(true)} data-testid="howto-open" className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-100 hover:bg-amber-400/25"><GraduationCap size={14} /><span className="hidden sm:inline">How to play</span></button>
          <button type="button" onClick={() => setCoach(v => !v)} aria-pressed={coach} data-testid="coach-toggle" className={`tap-chip pt-toggle inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-bold `}><Lightbulb size={14} /><span className="hidden sm:inline">Coach {coach ? 'on' : 'off'}</span></button>
          <button type="button" onClick={() => setSfx({ on: !sfx.on })} aria-pressed={sfx.on} aria-label={sfx.on ? 'Mute table sounds' : 'Turn table sounds on'} data-testid="sfx-toggle" className={`tap-chip pt-toggle inline-flex items-center border px-2 py-1 text-xs font-bold `}>{sfx.on ? <Volume2 size={14} /> : <VolumeX size={14} />}</button>
          <NitroToggle on={nitro} onChange={setNitro} />
          {!inPlace() && <SpotButton onClick={() => setSpots(true)} />}
          <button type="button" onClick={() => setLocker(true)} data-testid="style-open" title="Decks and tables" className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-100 hover:bg-amber-500/25"><Palette size={14} /><span className="hidden sm:inline">Style</span></button>
        </div>
      </header>
      <div className="relative z-10 px-2 pt-2 sm:p-5">
        <Suspense fallback={<p className="p-8 text-center text-white/60">Shuffling…</p>}>
          {gameId === 'solitaire' ? <SolitaireGame coach={coach} onResult={onResult} /> : <BlackjackGame coach={coach} onResult={onResult} />}
        </Suspense>
      </div>
      {spots && <SpotDialog venue={look.venue} onClose={closeSpots} onPick={id => { setSpots(false); setSpot(id); }} />}
      {spot && <SpotFrame spot={spot} game={gameId} title={g.title} onExit={() => setSpot(null)} />}
      {locker && <ParlorLocker onClose={() => setLocker(false)} />}
      {learn && <HowToPlay gameId={gameId} onClose={() => setLearn(false)} onPractice={() => setCoach(true)} />}
    </div>
  );
}
