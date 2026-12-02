import React from 'react';
import { Play, AlertTriangle } from 'lucide-react';
import { PLAJAH_GAMES_CATALOG, type PlajahGameEntry } from '../../data/plajahGamesCatalog';

/**
 * GameRailCard — one Plajah game in the side-pillar ad rotation.
 *
 * Every game we ship is still in development, so the card always carries an "Early development"
 * warning. "Play now" hands the game id to GamesView (requestPlayGame) and the app opens Games,
 * which launches it straight away instead of stopping on the detail page.
 */

/** sessionStorage key GamesView reads on mount; the event covers a GamesView that is already open. */
export const PLAY_GAME_KEY = 'plajah.playGame';
export const PLAY_GAME_EVENT = 'plajah:play-game';

export function requestPlayGame(id: string): void {
  try { sessionStorage.setItem(PLAY_GAME_KEY, id); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(PLAY_GAME_EVENT, { detail: id }));
}

/** Takes (and clears) a pending Play now request, if any. */
export function takePendingPlayGame(): string | null {
  try {
    const id = sessionStorage.getItem(PLAY_GAME_KEY);
    if (id) sessionStorage.removeItem(PLAY_GAME_KEY);
    return id;
  } catch { return null; }
}

/** Games with real artwork, in a different order each day so the whole catalog gets airtime. */
export function railGames(daySeed = Math.floor(Date.now() / 86400000)): PlajahGameEntry[] {
  const games = PLAJAH_GAMES_CATALOG.filter(g => g.thumbnailUrl && !g.capturePending);
  if (!games.length) return [];
  const start = daySeed % games.length;
  return [...games.slice(start), ...games.slice(0, start)];
}

interface Props {
  game: PlajahGameEntry;
  onPlay: (game: PlajahGameEntry) => void;
  dotCount?: number;
  dotIdx?: number;
}

const GameRailCard: React.FC<Props> = ({ game, onPlay, dotCount = 0, dotIdx = 0 }) => (
  <div className="absolute inset-0 overflow-hidden bg-black">
    <img src={game.thumbnailUrl} alt="" aria-hidden
      className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl brightness-50 saturate-125" />
    <img src={game.thumbnailUrl} alt={game.title}
      className="absolute inset-x-0 top-0 w-full h-[62%] object-cover" />
    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-transparent" />

    <div className="absolute top-3 left-3 right-3 flex items-center gap-2">
      <span className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-[8px] font-black uppercase tracking-widest text-white/70 border border-white/15">Plajah Games</span>
    </div>

    <div className="absolute inset-x-0 bottom-0 px-3 pb-7 pt-3">
      <div className="mb-2 flex items-start gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1.5 backdrop-blur-sm">
        <AlertTriangle size={11} className="mt-[1px] shrink-0 text-amber-300" />
        <p className="text-[9px] leading-snug text-amber-100">
          <span className="font-black uppercase tracking-widest">Early development.</span> Expect bugs, missing pieces and big changes.
        </p>
      </div>
      <p className="text-white font-black text-base leading-tight line-clamp-2">{game.title}</p>
      <p className="text-white/60 text-[10px] leading-snug line-clamp-2 mt-0.5 mb-2.5">{game.subtitle}</p>
      <button
        type="button"
        onClick={() => onPlay(game)}
        className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-black text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-transform"
        style={{ background: game.accentColor || '#ff8c00' }}
      ><Play size={12} fill="currentColor" /> Play now</button>
    </div>

    {dotCount > 1 && (
      <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5 pointer-events-none">
        {Array.from({ length: Math.min(dotCount, 7) }).map((_, i) => (
          <span key={i} className="rounded-full transition-all duration-300"
            style={{ width: i === dotIdx % Math.min(dotCount, 7) ? '16px' : '5px', height: '5px', background: i === dotIdx % Math.min(dotCount, 7) ? '#ff8c00' : 'rgba(255,255,255,0.2)' }} />
        ))}
      </div>
    )}
  </div>
);

export default GameRailCard;
