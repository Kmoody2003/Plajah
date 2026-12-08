// Draws one How to Play visual (cards, a trick, chess/checkers/tic-tac-toe boards, domino tiles). When `onPick` is
// set, every item is tappable; `marked` shows a tapped item as right (green) or wrong (red).
import React from 'react';
import type { Visual } from '../../../services/gamerNet/howto';
import PlayingCard from '../cards/PlayingCard';

const GLYPH: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

export interface PickState { onPick?(id: string): void; marked?: Record<string, 'right' | 'wrong'> }

const ring = (m?: 'right' | 'wrong') => (m === 'right' ? 'ring-4 ring-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.55)]' : m === 'wrong' ? 'ring-4 ring-rose-500 opacity-70' : '');

export function MiniCard({ c, onPick, mark }: { c: string; onPick?(): void; mark?: 'right' | 'wrong' }) {
  return <PlayingCard c={c} size="sm" onClick={onPick} mark={mark} />;
}

const PIECES: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
function ChessMini({ fen, marks, pick }: { fen: string; marks?: string[]; pick: PickState }) {
  const rows = fen.split(' ')[0].split('/');
  const cells: { sq: string; p: string; dark: boolean }[] = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { for (let k = 0; k < Number(ch); k++, f++) cells.push({ sq: 'abcdefgh'[f] + (8 - r), p: '', dark: (r + f) % 2 === 1 }); }
      else { cells.push({ sq: 'abcdefgh'[f] + (8 - r), p: ch, dark: (r + f) % 2 === 1 }); f++; }
    }
  });
  return (
    <div className="mx-auto grid w-full max-w-[18rem] grid-cols-8 overflow-hidden rounded-lg border-4 border-[#3d2112] shadow-xl" data-testid="howto-chess">
      {cells.map(({ sq, p, dark }) => {
        const m = pick.marked?.[sq];
        const glow = marks?.includes(sq);
        return (
          <button key={sq} type="button" disabled={!pick.onPick} onClick={() => pick.onPick?.(sq)} aria-label={`${sq}${p ? ' ' + p : ''}`}
            className={`relative flex aspect-square items-center justify-center text-[1.35rem] leading-none sm:text-2xl ${dark ? 'bg-[#b58863]' : 'bg-[#f0d9b5]'} ${p && p === p.toUpperCase() ? 'text-white [text-shadow:0_0_2px_#000,0_1px_2px_#000]' : 'text-slate-900'} ${pick.onPick ? 'cursor-pointer hover:brightness-110' : ''}`}>
            {glow && <span className="absolute inset-0 bg-amber-300/45" />}
            {m && <span className={`absolute inset-0 ${m === 'right' ? 'bg-emerald-400/60' : 'bg-rose-500/55'}`} />}
            <span className="relative">{PIECES[p] ?? ''}</span>
          </button>
        );
      })}
    </div>
  );
}

function CheckersMini({ board, marks, pick }: { board: string; marks?: number[]; pick: PickState }) {
  return (
    <div className="mx-auto grid w-full max-w-[18rem] grid-cols-8 overflow-hidden rounded-lg border-4 border-[#3d2112] shadow-xl" data-testid="howto-checkers">
      {[...board].map((ch, i) => {
        const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
        const m = pick.marked?.[String(i)];
        return (
          <button key={i} type="button" disabled={!pick.onPick || !dark} onClick={() => pick.onPick?.(String(i))} aria-label={`square ${i}`}
            className={`relative flex aspect-square items-center justify-center ${dark ? 'bg-[#2f4a3a]' : 'bg-[#e8dcc0]'} ${pick.onPick && dark ? 'cursor-pointer hover:brightness-125' : ''}`}>
            {marks?.includes(i) && <span className="absolute inset-0 bg-amber-300/40" />}
            {m && <span className={`absolute inset-0 ${m === 'right' ? 'bg-emerald-400/60' : 'bg-rose-500/55'}`} />}
            {ch !== '.' && (
              <span className={`relative flex h-[78%] w-[78%] items-center justify-center rounded-full border-2 text-[10px] font-black shadow-md ${ch.toLowerCase() === 'b' ? 'border-slate-500 bg-slate-900 text-amber-300' : 'border-rose-300 bg-rose-600 text-amber-100'}`}>
                {ch === 'B' || ch === 'R' ? '♛' : ''}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function TttMini({ board, marks, pick }: { board: string; marks?: number[]; pick: PickState }) {
  return (
    <div className="mx-auto grid w-48 grid-cols-3 gap-1.5" data-testid="howto-ttt">
      {[...board].map((ch, i) => {
        const m = pick.marked?.[String(i)];
        return (
          <button key={i} type="button" disabled={!pick.onPick || ch !== '-'} onClick={() => pick.onPick?.(String(i))} aria-label={`cell ${i + 1}`}
            className={`flex aspect-square items-center justify-center rounded-xl border border-cyan-300/25 bg-slate-900/80 text-3xl font-black ${ch === 'X' ? 'text-cyan-300' : 'text-fuchsia-300'} ${marks?.includes(i) ? 'ring-2 ring-amber-300' : ''} ${ring(m)} ${pick.onPick && ch === '-' ? 'cursor-pointer hover:bg-slate-800' : ''}`}>
            {ch === '-' ? '' : ch}
          </button>
        );
      })}
    </div>
  );
}

const PIP: Record<number, number[]> = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const Half = ({ n }: { n: number }) => (
  <span className="grid h-9 w-9 grid-cols-3 grid-rows-3 p-1">
    {Array.from({ length: 9 }, (_, i) => <span key={i} className={`m-auto h-1.5 w-1.5 rounded-full ${PIP[n]?.includes(i) ? 'bg-slate-900' : ''}`} />)}
  </span>
);
function Tile({ t, pick }: { t: string; pick: PickState }) {
  const [a, b] = t.split('-').map(Number);
  const Tag = pick.onPick ? 'button' : 'div';
  return (
    <Tag {...(pick.onPick ? { type: 'button', onClick: () => pick.onPick!(t) } : {})} data-tile={t} aria-label={`tile ${a}-${b}`}
      className={`flex items-center rounded-lg border border-stone-400 bg-gradient-to-b from-[#fffdf5] to-[#e9e0c8] shadow-md ${pick.onPick ? 'cursor-pointer hover:-translate-y-1' : ''} ${ring(pick.marked?.[t])}`}>
      <Half n={a} /><span className="h-7 w-px bg-stone-500" /><Half n={b} />
    </Tag>
  );
}

export default function LessonVisual({ v, pick = {} }: { v: Visual; pick?: PickState }) {
  const cardsRow = (cards: string[]) => (
    <div className="flex flex-wrap justify-center gap-1.5">
      {cards.map(c => <MiniCard key={c} c={c} onPick={pick.onPick ? () => pick.onPick!(c) : undefined} mark={pick.marked?.[c]} />)}
    </div>
  );
  switch (v.kind) {
    case 'cards':
      return <div className="flex flex-col items-center gap-1.5">{v.label && <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">{v.label}</span>}{cardsRow(v.cards)}</div>;
    case 'groups':
      return (
        <div className="flex flex-wrap justify-center gap-3">
          {v.groups.map(g => (
            <div key={g.label} className="flex flex-col items-center gap-1.5 rounded-xl border border-white/10 bg-black/25 p-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">{g.label}</span>
              <div className="flex gap-1">{g.cards.map(c => <MiniCard key={c} c={c} onPick={pick.onPick ? () => pick.onPick!(c) : undefined} mark={pick.marked?.[c]} />)}</div>
            </div>
          ))}
        </div>
      );
    case 'trick':
      return (
        <div className="mx-auto flex max-w-md flex-col items-center gap-2 rounded-[28px] border-4 border-[#3d2112] bg-[radial-gradient(ellipse_at_center,#147052_0%,#0b4d37_70%,#062c20_100%)] px-3 py-3">
          <div className="flex flex-wrap justify-center gap-2.5">
            {v.plays.map((p, i) => (
              <div key={p.who} className="flex flex-col items-center gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-100/85">{i === 0 ? `${p.who} · led` : p.who}</span>
                <MiniCard c={p.c} />
              </div>
            ))}
          </div>
          {(v.trump || v.note) && (
            <span className="text-xs font-semibold text-amber-100/80">
              {v.trump ? `Trump: ${GLYPH[v.trump] ? `${GLYPH[v.trump]} ${({ S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' } as Record<string, string>)[v.trump]}` : v.trump}` : ''}{v.trump && v.note ? ' · ' : ''}{v.note}
            </span>
          )}
        </div>
      );
    case 'chess': return <ChessMini fen={v.fen} marks={v.marks} pick={pick} />;
    case 'checkers': return <CheckersMini board={v.board} marks={v.marks} pick={pick} />;
    case 'ttt': return <TttMini board={v.board} marks={v.marks} pick={pick} />;
    case 'tiles':
      return (
        <div className="flex flex-col items-center gap-1.5">
          {v.label && <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">{v.label}</span>}
          <div className={`flex flex-wrap justify-center ${v.line ? 'gap-0.5' : 'gap-2'}`}>{v.tiles.map(t => <Tile key={t} t={t} pick={pick} />)}</div>
        </div>
      );
  }
}
