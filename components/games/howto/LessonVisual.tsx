// Draws one How to Play visual (cards, a trick, chess/checkers/tic-tac-toe boards, domino tiles). When `onPick` is
// set, every item is tappable; `marked` shows a tapped item as right (green) or wrong (red).
import React from 'react';
import type { Visual } from '../../../services/gamerNet/howto';
import PlayingCard from '../cards/PlayingCard';
import { BoardArt, checkerCode, checkerImg, chessImg, DominoTile } from '../table/BoardArt';

const GLYPH: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

export interface PickState { onPick?(id: string): void; marked?: Record<string, 'right' | 'wrong'> }

const ring = (m?: 'right' | 'wrong') => (m === 'right' ? 'ring-4 ring-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.55)]' : m === 'wrong' ? 'ring-4 ring-rose-500 opacity-70' : '');

export function MiniCard({ c, onPick, mark }: { c: string; onPick?(): void; mark?: 'right' | 'wrong' }) {
  return <PlayingCard c={c} size="sm" onClick={onPick} mark={mark} />;
}

const still = (codes: string[]) => codes.flatMap((code, cell) => (code ? [{ id: cell, code, cell }] : []));

function ChessMini({ fen, marks, pick }: { fen: string; marks?: string[]; pick: PickState }) {
  const codes = fen.split(' ')[0].split('/').flatMap(row => [...row].flatMap(ch => (/\d/.test(ch) ? Array<string>(Number(ch)).fill('') : [`${ch === ch.toUpperCase() ? 'w' : 'b'}${ch.toLowerCase()}`])));
  const squares = codes.map((code, i) => { const id = `${'abcdefgh'[i % 8]}${8 - Math.floor(i / 8)}`; return { id, label: `${id}${code ? ` ${code}` : ''}`, live: !!pick.onPick, mark: pick.marked?.[id] ?? (marks?.includes(id) ? 'glow' as const : undefined) }; });
  return <div className="mx-auto w-full max-w-[25rem]"><BoardArt kind="chess" testId="howto-chess" flip={false} squares={squares} pieces={still(codes)} path={[]} turnNo={0} onTap={pick.onPick ? c => pick.onPick!(squares[c].id) : undefined} img={chessImg} coords /></div>;
}

function CheckersMini({ board, marks, pick }: { board: string; marks?: number[]; pick: PickState }) {
  const codes = [...board].map(checkerCode);
  const dark = (i: number) => (Math.floor(i / 8) + (i % 8)) % 2 === 1;
  const squares = codes.map((code, i) => ({ id: i, label: `square ${i}${code ? ` ${code}` : ''}`, live: !!pick.onPick && dark(i), mark: pick.marked?.[String(i)] ?? (marks?.includes(i) ? 'glow' as const : undefined) }));
  return <div className="mx-auto w-full max-w-[25rem]"><BoardArt kind="checkers" testId="howto-checkers" flip={false} squares={squares} pieces={still(codes)} path={[]} turnNo={0} onTap={pick.onPick ? c => { if (dark(c)) pick.onPick!(String(c)); } : undefined} img={checkerImg} /></div>;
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

function Tile({ t, pick }: { t: string; pick: PickState }) {
  const [a, b] = t.split('-').map(Number);
  return <DominoTile a={a} b={b} unit={40} onClick={pick.onPick ? () => pick.onPick!(t) : undefined} className={`transition-transform ${pick.onPick ? 'cursor-pointer hover:-translate-y-1' : ''} ${ring(pick.marked?.[t])}`} />;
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
          <div className={`flex flex-wrap justify-center ${v.line ? 'gap-px' : 'gap-2.5'} pb-2`}>{v.tiles.map(t => <Tile key={t} t={t} pick={pick} />)}</div>
        </div>
      );
  }
}
