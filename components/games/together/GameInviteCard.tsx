// A game invite inside a chat bubble or a feed post: "<host> has invited you to play <game> with them
// on Plajah" and one big Join button. Join opens Games and seats you at that table; if the seat was
// taken or the invite expired, the server opens a fresh lobby for you in the same game.
import React, { useEffect, useState } from 'react';
import { Gamepad2, Loader2, Users } from 'lucide-react';
import { gameTitle, inviteLine, requestJoinGame } from '../../../services/gamerNet/gameInvite';
import { gamer, failed } from '../../../services/gamerNet/client';
import { OPEN_EXPERIENCE_EVENT } from '../../../services/social/launch';

const GLYPH: Record<string, string> = { chess: '♞', checkers: '⛀', dominoes: '🁫', spades: '♠', euchre: '♣', bidwhist: '♦', tunk: '🃏', holdem: '♠', hearts: '♥' };

type Peek = { game: string; host: string; open: boolean } | null;
const cache = new Map<string, Promise<Peek>>();
const peek = (code: string) => {
  // null = couldn't reach the server (assume the seat is open); open:false = full or expired (404).
  if (!cache.has(code)) cache.set(code, gamer.invitePeek(code).then(r => (!failed(r) ? { game: r.game, host: r.host, open: r.open } : r.httpStatus === 404 ? { game: '', host: '', open: false } : null)).catch(() => null));
  return cache.get(code)!;
};

/** Opens Games on this invite. Exported so links and notifications share the same path. */
export function joinGameInvite(code: string, game?: string): void {
  requestJoinGame(code, game);
  window.dispatchEvent(new CustomEvent(OPEN_EXPERIENCE_EVENT, { detail: { slug: 'games' } }));
}

export default function GameInviteCard({ code, game, host, mine, compact }: { code: string; game?: string; host?: string; mine?: boolean; compact?: boolean }) {
  const [info, setInfo] = useState<Peek | undefined>(undefined);
  const [going, setGoing] = useState(false);
  useEffect(() => { let alive = true; void peek(code).then(p => { if (alive) setInfo(p); }); return () => { alive = false; }; }, [code]);

  const g = info?.game || game || '';
  const who = info?.host || host || 'A friend';
  const open = info ? info.open : true;
  // A failed peek is cached; let a later render try again.
  useEffect(() => { if (info === null) cache.delete(code); }, [info, code]);
  const label = mine ? (open ? 'Open my table' : 'Play again') : open ? 'Join game' : 'Start a new table';

  return (
    <div className={`overflow-hidden rounded-2xl border border-amber-400/40 bg-gradient-to-br from-[#1a1206] via-[#0c1411] to-[#05080f] text-white shadow-lg ${compact ? 'w-[min(320px,76vw)]' : 'w-full'}`}
      onClick={e => e.stopPropagation()} data-testid="game-invite-card">
      <div className="flex items-center gap-3 p-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-gradient-to-br from-amber-500/30 to-emerald-600/20 text-2xl text-amber-200">{GLYPH[g] ?? '🎲'}</div>
        <div className="min-w-0">
          <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300/85">Game invite · {gameTitle(g)}</div>
          <p className="mt-0.5 text-sm font-semibold leading-snug text-white">{mine ? `You invited friends to play ${gameTitle(g)} with you on Plajah` : inviteLine(who, g)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-white/55">
            {info === undefined ? <><Loader2 size={11} className="animate-spin" /> Checking the table…</> : open ? <><Users size={11} /> {info ? 'Seat open' : 'Tap to sit down'} · friendly, not rated</> : 'That seat was taken — we\'ll open a new table for you'}
          </p>
        </div>
      </div>
      <button type="button" disabled={going} data-testid="game-invite-join"
        onClick={() => { setGoing(true); joinGameInvite(code, g); setTimeout(() => setGoing(false), 2500); }}
        className="flex min-h-[48px] w-full items-center justify-center gap-2 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 py-3 text-base font-black text-slate-950 transition active:brightness-95 disabled:opacity-70 [touch-action:manipulation]">
        {going ? <Loader2 size={18} className="animate-spin" /> : <Gamepad2 size={18} />} {label}
      </button>
    </div>
  );
}
