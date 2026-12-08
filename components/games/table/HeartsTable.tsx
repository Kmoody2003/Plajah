// The Hearts table: four seats, every player for themselves. Pass 3 cards, then avoid hearts and the Q♠.
// Same Grand Parlor felt and cards as the partnership table (CardTable).
import React, { useMemo, useState } from 'react';
import HandFan from '../cards/HandFan';
import type { Play } from '../../../services/gamerNet/games/cards';
import { legalCards, trickPoints, passTarget, TARGET, QS } from '../../../services/gamerNet/games/hearts';
import { Card, Back } from './CardTable';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import type { BoardProps } from './TableGame';

const btn = 'rounded-xl px-3.5 py-1.5 text-sm font-bold transition shadow-sm';
const DIR_TEXT: Record<string, string> = { left: 'to the left', right: 'to the right', across: 'across', hold: '— hold hand, no pass' };

export default function HeartsTable({ state, you, myTurn, names, onMove }: BoardProps) {
  const look = useParlorLook();
  const t = JSON.parse(state) as any;
  const rel = (p: number) => (p - you + 4) % 4; // 0 you, 1 left, 2 across, 3 right
  const name = (p: number) => (rel(p) === 0 ? 'You' : p < 2 ? names[p] : ['You', 'Left', 'Across', 'Right'][rel(p)]);
  const hand: string[] = t.hands[you] ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const legal = useMemo(() => (t.phase === 'play' && myTurn ? legalCards(hand, t.trick, t.trickNo === 0, t.broken) : []), [state, myTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  const passing = t.phase === 'pass' && myTurn && !t.passed?.[you];
  const gotNow: string[] = t.trickNo === 0 && t.phase === 'play' ? t.got?.[you] ?? [] : [];

  const Spot = ({ p, cls }: { p: number; cls: string }) => {
    const play = (t.trick as Play[]).find(x => x.p === p);
    const active = t.turn === p && !t.over;
    return (
      <div className={`absolute flex flex-col items-center gap-1 ${cls}`}>
        <div className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold backdrop-blur-md ${active ? 'border-amber-300/70 bg-amber-400/25 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.35)]' : 'border-white/15 bg-black/45 text-white/80'}`}>
          <span>{name(p)}{p >= 2 ? ' · CPU' : ''}</span>
          <span className="rounded-full bg-black/40 px-1.5 text-[10px] font-bold text-rose-200" title="Points this hand">♥ {t.taken?.[p] ?? 0}</span>
        </div>
        {rel(p) !== 0 && <Back n={t.counts?.[p] ?? 0} />}
        {play && <Card c={play.c} small />}
      </div>
    );
  };

  const clickCard = (c: string) => {
    if (passing) { setPicked(x => (x.includes(c) ? x.filter(y => y !== c) : x.length < 3 ? [...x, c] : x)); return; }
    if (t.phase === 'play' && legal.includes(c)) onMove({ play: c });
  };
  const clickable = (c: string) => passing || (myTurn && t.phase === 'play' && legal.includes(c));
  const ptsInTrick = trickPoints((t.trick as Play[]).map(x => x.c));

  return (
    <div className="mx-auto max-w-4xl" data-testid="hearts-table">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-400/25 bg-black/45 px-4 py-2.5 text-sm shadow-lg backdrop-blur-md" data-testid="scores">
        <span className="flex flex-wrap items-center gap-1.5">
          {[0, 1, 2, 3].map(r => { const p = (you + r) % 4; return (
            <span key={p} className={`rounded-lg px-2.5 py-0.5 ${r === 0 ? 'bg-emerald-500/15 text-emerald-200' : 'bg-white/5 text-white/80'}`}>{name(p)} <b className={r === 0 ? 'text-emerald-300' : 'text-white'}>{t.scores[p]}</b></span>
          ); })}
        </span>
        <span className="text-xs font-semibold uppercase tracking-wider text-white/65">Game ends at {TARGET} · low score wins · Hand {t.handNo}</span>
        <span className={`rounded-full border px-3 py-0.5 text-xs font-bold ${t.broken ? 'border-rose-400/50 bg-rose-500/20 text-rose-100' : 'border-white/15 bg-white/5 text-white/60'}`}>{t.broken ? '♥ Hearts broken' : '♥ Not broken'}</span>
      </div>

      <FeltTable venue={look.venue} className="max-w-2xl">
        <div className="relative h-[clamp(240px,calc(100dvh-430px),440px)] sm:h-[clamp(320px,calc(100dvh-470px),520px)]">
          <Spot p={(you + 2) % 4} cls="left-1/2 top-3 -translate-x-1/2" />
          <Spot p={(you + 1) % 4} cls="left-3 top-1/2 -translate-y-1/2" />
          <Spot p={(you + 3) % 4} cls="right-3 top-1/2 -translate-y-1/2" />
          <Spot p={you} cls="bottom-3 left-1/2 -translate-x-1/2" />
          {t.trick.length > 0 && ptsInTrick > 0 && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/45 px-3 py-1 text-xs font-bold text-rose-200">{ptsInTrick} pt{ptsInTrick > 1 ? 's' : ''} in this trick</div>
          )}
          {t.last && !t.trick.length && t.phase === 'play' && (
            <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-black/35 px-3 py-2 backdrop-blur-sm">
              <span className="text-[11px] font-semibold text-amber-200">Last trick · {name(t.lastWinner)}{trickPoints((t.last as Play[]).map(x => x.c)) ? ` took ${trickPoints((t.last as Play[]).map(x => x.c))}` : ''}</span>
              <div className="flex gap-1">{(t.last as Play[]).map(x => <Card key={x.c} c={x.c} small />)}</div>
            </div>
          )}
          {t.phase === 'pass' && !passing && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-black/40 px-4 py-2 text-center text-sm text-amber-100">Waiting for {name(t.turn)} to pass…</div>
          )}
        </div>
      </FeltTable>

      <div className="mt-3 min-h-[44px]">
        {passing && (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-amber-400/30 bg-black/45 p-3 text-center backdrop-blur-md" data-testid="pass-row">
            <p className="text-sm text-amber-100">Pick 3 cards to pass {DIR_TEXT[t.pass]} ({name(passTarget(you, t.pass))}). ({picked.length}/3)</p>
            <button type="button" disabled={picked.length !== 3} onClick={() => { onMove({ pass: picked }); setPicked([]); }} className={`${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 disabled:opacity-40`} data-testid="pass-btn">Pass 3 cards</button>
          </div>
        )}
        {gotNow.length > 0 && !passing && (
          <p className="text-center text-xs text-amber-100/80">You received {gotNow.map(c => `${c[0] === 'T' ? '10' : c[0]}${({ S: '♠', H: '♥', D: '♦', C: '♣' } as Record<string, string>)[c[1]]}`).join(', ')} in the pass.</p>
        )}
      </div>
      <HandFan>
        {hand.map(c => (
          <span key={c} className="relative">
            <Card c={c} raised={picked.includes(c) || (gotNow.includes(c) && !myTurn)} dim={myTurn && t.phase === 'play' && !legal.includes(c)} onClick={clickable(c) ? () => clickCard(c) : undefined} />
            {c === QS && <span className="pointer-events-none absolute -right-1 -top-1 z-10 rounded-full bg-rose-600 px-1 text-[9px] font-black text-white">13</span>}
          </span>
        ))}
      </HandFan>
      {t.lastHand && t.phase !== 'play' || (t.lastHand && t.trickNo === 0 && !t.trick.length) ? (
        <p className="mt-2 text-center text-xs text-white/70" data-testid="last-hand">
          Last hand: {t.lastHand.moon !== null ? `${name(t.lastHand.moon)} shot the moon — everyone else took 26.` : [0, 1, 2, 3].map(p => `${name(p)} ${t.lastHand.points[p]}`).join(' · ')}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-white/60" data-testid="log">
        {(t.log as string[]).slice(-4).map((l, i) => <span key={i}>{l.replace(/\{(\d)\}/g, (_, d) => name(Number(d)))}</span>)}
      </div>
      {!myTurn && !t.over && t.phase === 'play' && <p className="mt-2 text-center text-sm font-medium text-amber-100/65">Waiting for {name(t.turn)}…</p>}
    </div>
  );
}
