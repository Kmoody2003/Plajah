// Heads-up Texas Hold'em table — PLAY CHIPS ONLY (no real money, nothing to buy). Same Grand Parlor felt, linen
// cards and brass accents as CardTable. Actions come from legalFor() in the shared rules module, so the bar only
// offers moves the referee accepts.
import React, { useEffect, useMemo, useState } from 'react';
import PlayingCard from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import * as HE from '../../../services/gamerNet/games/holdem';
import type { BoardProps } from './TableGame';

const Slot = ({ small }: { small?: boolean }) => <span className={`inline-block shrink-0 rounded-xl border-2 border-dashed border-white/15 ${small ? 'h-[4.48rem] w-[3.2rem]' : 'h-[5.6rem] w-16 sm:h-[6.3rem] sm:w-[4.5rem]'}`} />;
const Chips = ({ n }: { n: number }) => <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/50 bg-black/50 px-2 py-0.5 text-xs font-bold text-amber-200"><span className="h-2.5 w-2.5 rounded-full border border-amber-200 bg-amber-500" />{n.toLocaleString()}</span>;
const btn = 'rounded-xl px-3 py-1.5 text-sm font-bold transition shadow-sm disabled:cursor-not-allowed disabled:opacity-40';

export default function PokerTable({ state, you, myTurn, names, onMove }: BoardProps) {
  const look = useParlorLook();
  const t = JSON.parse(state) as HE.HoldemState;
  const them = (1 - you) as 0 | 1;
  const name = (p: number) => (p === you ? 'You' : names[p] || 'Opponent');
  const hole = t.hands[you] ?? [];
  const L = HE.legalFor(t, you);
  const pot = HE.potOf(t);
  const best = useMemo(() => (hole.length ? HE.bestHand([...hole, ...t.board]) : null), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const aggr = L.canBet || L.canRaise;
  const [to, setTo] = useState(L.minTo);
  useEffect(() => { setTo(L.minTo); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (x: number) => Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
  const facing = Math.max(t.bets[0], t.bets[1]);
  // Pot-sized raise target: call first, then add the fraction of the pot after the call.
  const potTo = (f: number) => clamp((L.canBet ? t.bets[you] : facing) + (pot + L.toCall) * f);
  const send = (amount: number) => {
    if (amount >= L.maxTo) onMove({ act: 'allin' });
    else onMove({ act: L.canBet ? 'bet' : 'raise', to: amount });
  };
  const logLine = (s: string) => s.replace(/\{(\d)\}/g, (_, d) => name(Number(d)));
  const lh = t.lastHand;
  const showdown = lh && lh.ended === 'showdown' && lh.hands;
  // The opponent's cards stay down, except the finished hand's showdown when the match is over.
  const revealThem = t.over && showdown ? lh!.hands![them] : null;

  const Seat = ({ p }: { p: 0 | 1 }) => (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${t.turn === p && !t.over ? 'border-amber-300/70 bg-amber-400/25 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.35)]' : 'border-white/15 bg-black/45 text-white/80'}`}>{name(p)}</span>
        {t.button === p && <span title="Dealer button (small blind)" className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-b from-amber-200 to-amber-400 text-[10px] font-black text-slate-950 shadow">D</span>}
        <Chips n={t.stacks[p]} />
      </div>
      {t.bets[p] > 0 && <span className="text-[11px] font-semibold text-amber-100/80">bet {t.bets[p]}</span>}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl" data-testid="poker-table">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-black/45 px-4 py-2.5 text-sm shadow-lg backdrop-blur-md">
        <span className="text-xs font-semibold uppercase tracking-wider text-white/65">Hand {t.handNo} · Blinds {t.sb}/{t.bb} · raise in {HE.handsUntilRaise(t.handNo)}</span>
        <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-0.5 text-xs font-bold text-amber-200">Play chips only</span>
      </div>

      {lh && (
        <div className="mb-3 rounded-2xl border border-amber-300/30 bg-gradient-to-r from-amber-500/15 via-black/40 to-amber-500/15 px-4 py-2 text-center text-sm text-amber-50 backdrop-blur-md" data-testid="hand-result">
          <div className="font-bold">Hand {lh.handNo}: {logLine(lh.text)}</div>
          {showdown && (
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-3">
              {[you, them].map(p => (
                <span key={p} className="flex items-center gap-1 text-xs">
                  <b>{name(p)}</b>
                  {lh.hands![p].map(c => <PlayingCard key={c} c={c} size="sm" glow={lh.winners.includes(p as 0 | 1)} />)}
                  <span className="text-amber-100/80">{lh.names![p]}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <FeltTable venue={look.venue} shape="oval" className="max-w-2xl">
        <div className="relative flex flex-col items-center gap-3 px-3 py-4 sm:px-6">
          <Seat p={them} />
          <div className="flex gap-1.5">
            {revealThem ? revealThem.map(c => <PlayingCard key={c} c={c} size="sm" />) : <><PlayingCard c="AS" faceDown size="sm" /><PlayingCard c="AS" faceDown size="sm" /></>}
          </div>
          <div className="flex flex-wrap justify-center gap-1.5" data-testid="board">
            {[0, 1, 2, 3, 4].map(i => (t.board[i] ? <PlayingCard key={t.board[i]} c={t.board[i]} size="sm" /> : <Slot key={i} small />))}
          </div>
          <div data-testid="pot" className="rounded-full border border-amber-300/40 bg-black/45 px-3 py-0.5 text-sm font-bold text-amber-100">Pot {pot.toLocaleString()}</div>
          <div className="flex gap-2">{hole.map(c => <PlayingCard key={c} c={c} size="md" />)}</div>
          {best && <div className="text-sm font-semibold text-emerald-200" data-testid="best-hand">You have: {best.name}</div>}
          <Seat p={you} />
        </div>
      </FeltTable>

      {myTurn && !t.over && (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-amber-400/25 bg-black/45 p-3 backdrop-blur-md" data-testid="action-bar">
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => onMove({ act: 'fold' })} disabled={L.canCheck} className={`${btn} border border-rose-300/40 bg-rose-500/20 text-rose-100 hover:bg-rose-500/35`}>Fold</button>
            {L.canCheck
              ? <button type="button" onClick={() => onMove({ act: 'check' })} className={`${btn} border border-white/15 bg-white/10 hover:bg-white/20`}>Check</button>
              : <button type="button" onClick={() => onMove({ act: 'call' })} className={`${btn} border border-white/15 bg-white/10 hover:bg-white/20`}>Call {L.callAmt}{t.stacks[you] <= L.toCall ? ' (all-in)' : ''}</button>}
            {aggr && <button type="button" onClick={() => send(to)} className={`${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 hover:brightness-105`}>{to >= L.maxTo ? 'All-in' : `${L.canBet ? 'Bet' : 'Raise to'} ${to}`}</button>}
          </div>
          {aggr && (
            <div className="flex w-full max-w-md flex-col gap-1.5">
              <input type="range" min={L.minTo} max={L.maxTo} step={1} value={to} onChange={e => setTo(clamp(Number(e.target.value)))} aria-label="Bet size" className="w-full accent-amber-400" />
              <div className="flex flex-wrap justify-center gap-1.5">
                <button type="button" onClick={() => setTo(potTo(0.5))} className={`${btn} border border-white/15 bg-white/10 px-2.5 text-xs`}>½ pot</button>
                <button type="button" onClick={() => setTo(potTo(1))} className={`${btn} border border-white/15 bg-white/10 px-2.5 text-xs`}>Pot</button>
                <button type="button" onClick={() => setTo(L.maxTo)} className={`${btn} border border-amber-300/40 bg-amber-500/20 px-2.5 text-xs text-amber-100`}>All-in</button>
              </div>
            </div>
          )}
        </div>
      )}
      {!myTurn && !t.over && <p className="mt-3 text-center text-sm font-medium text-amber-100/65">Waiting for {name(t.turn)}…</p>}
      {t.over && <p className="mt-3 text-center text-base font-bold text-amber-200">{t.over.winner === you ? 'You won every chip!' : `${name(t.over.winner)} won every chip.`}</p>}
      <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-white/60" data-testid="log">
        {t.log.slice(-5).map((l, i) => <span key={i}>{logLine(l)}</span>)}
      </div>
    </div>
  );
}
