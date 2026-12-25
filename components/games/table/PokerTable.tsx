// Heads-up Texas Hold'em table — PLAY CHIPS ONLY (no real money, nothing to buy). Actions come from legalFor() in the shared rules module, so the bar only
// offers moves the referee accepts.
import React, { useEffect, useMemo, useState } from 'react';
import PlayingCard from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import * as HE from '../../../services/gamerNet/games/holdem';
import type { BoardProps } from './TableGame';
import { ChipStack } from './Chips';
import { logText, SeatDisc } from './Seats';
import './parlor.css';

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
  const logLine = (s: string) => logText(s, name);
  const lh = t.lastHand;
  const showdown = lh && lh.ended === 'showdown' && lh.hands;
  // The opponent's cards stay down, except the finished hand's showdown when the match is over.
  const revealThem = t.over && showdown ? lh!.hands![them] : null;

  const plate = (p: 0 | 1) => (
    <div className={`tt-plate${t.turn === p && !t.over ? ' ps-on' : ''}`}>
      <SeatDisc name={name(p)} kind={name(p) === 'CPU' ? 'cpu' : undefined} />
      <span className="ps-name">{name(p)}</span>
      <b className="pk-stack">{t.stacks[p].toLocaleString()}</b>
      {t.button === p && <span title="Dealer button (small blind)" className="tt-dealer">D</span>}
    </div>
  );
  const bet = (p: 0 | 1) => <div className="pk-bet">{t.bets[p] > 0 && <ChipStack n={t.bets[p]} label="Bet" />}</div>;

  return (
    <div className="pt-play" data-testid="poker-table">
      <div className="pt-bar">
        <span className="pt-note">Hand {t.handNo} · Blinds {t.sb}/{t.bb}<span className="max-sm:hidden">, rising in {HE.handsUntilRaise(t.handNo)} hand{HE.handsUntilRaise(t.handNo) === 1 ? '' : 's'}</span></span>
        <span className="pt-trump pt-none">Play chips only</span>
      </div>

      <div className="tt">
        <FeltTable venue={look.venue} shape="oval" className="w-full">
          <div className="pk-felt">
            <div className="pk-seat">
              {plate(them)}
              <div className="flex gap-1.5">
                {revealThem ? revealThem.map(c => <PlayingCard key={c} c={c} size="sm" />) : [0, 1].map(i => <span key={`${t.handNo}-${i}`} className="pk-deal" style={{ '--i': i, '--fy': '90px' } as React.CSSProperties}><PlayingCard c="AS" faceDown size="sm" /></span>)}
              </div>
            </div>
            {bet(them)}
            <div className="pk-mid">
              <div className="pk-board" data-testid="board">
                {[0, 1, 2, 3, 4].map(i => (t.board[i] ? <span key={t.board[i]} className="pk-deal" style={{ '--i': i < 3 ? i : 0, '--fy': '-120px' } as React.CSSProperties}><PlayingCard c={t.board[i]} size="md" /></span> : <span key={i} className="pk-slot" />))}
              </div>
              <div data-testid="pot" className="pk-pot"><ChipStack n={pot} label="Pot" /></div>
            </div>
            {bet(you)}
            <div className="pk-seat">
              <div className="pk-hole">{hole.map((c, i) => <span key={c} className="pk-deal" style={{ '--i': i, '--fy': '-160px' } as React.CSSProperties}><PlayingCard c={c} size="lg" /></span>)}</div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {plate(you)}
                {best && <span className="pk-best" data-testid="best-hand">{best.name}</span>}
              </div>
            </div>
          </div>
        </FeltTable>
        {lh && (
          <div className="pk-last" data-testid="hand-result">
            <b>{logLine(lh.text)}</b>
            {showdown && [you, them].map(p => (
              <span key={p} className="pk-show">
                <span>{name(p)}<small>{lh.names![p]}</small></span>
                {lh.hands![p].map(c => <PlayingCard key={c} c={c} size="xs" glow={lh.winners.includes(p as 0 | 1)} />)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="pk-actions">
        {myTurn && !t.over && (
          <div className="pt-row" data-testid="action-bar">
            {!L.canCheck && <button type="button" onClick={() => onMove({ act: 'fold' })} className="pt-ghost pk-fold">Fold</button>}
            {L.canCheck
              ? <button type="button" onClick={() => onMove({ act: 'check' })} className="pt-ghost">Check</button>
              : <button type="button" onClick={() => onMove({ act: 'call' })} className="pt-ghost">Call {L.callAmt}{t.stacks[you] <= L.toCall ? ' (all-in)' : ''}</button>}
            {aggr && <button type="button" onClick={() => send(to)} className="pt-gold min-w-[7.5rem]">{to >= L.maxTo ? 'All-in' : `${L.canBet ? 'Bet' : 'Raise to'} ${to}`}</button>}
            {aggr && (
              <span className="pk-size">
                <input type="range" min={L.minTo} max={L.maxTo} step={1} value={to} onChange={e => setTo(clamp(Number(e.target.value)))} aria-label="Bet size" />
                <button type="button" onClick={() => setTo(potTo(0.5))}>½ pot</button>
                <button type="button" onClick={() => setTo(potTo(1))}>Pot</button>
                <button type="button" onClick={() => setTo(L.maxTo)}>Max</button>
              </span>
            )}
          </div>
        )}
        {!myTurn && !t.over && <p className="pt-log">Waiting for {name(t.turn)}…</p>}
        {t.over && <p className="text-center text-base font-bold text-amber-200">{t.over.winner === you ? 'You won every chip!' : `${name(t.over.winner)} won every chip.`}</p>}
      </div>
      <div className="pt-log" data-testid="log">{t.log.slice(-3).map((l, i) => <span key={i}>{logLine(l)}</span>)}</div>
    </div>
  );
}
