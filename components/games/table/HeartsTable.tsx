// The Hearts table: four seats, every player for themselves. Pass 3 cards, then avoid hearts and the Q♠.
// Same felt, seats and cards as the partnership table (TrickFelt).
import React, { useMemo, useState } from 'react';
import HandFan from '../cards/HandFan';
import type { Play } from '../../../services/gamerNet/games/cards';
import { legalCards, trickPoints, passTarget, TARGET, QS } from '../../../services/gamerNet/games/hearts';
import { Card } from './CardTable';
import TrickFelt, { useTrickMotion } from './TrickFelt';
import { logText } from './Seats';
import type { BoardProps } from './TableGame';

const DIR_TEXT: Record<string, string> = { left: 'to the left', right: 'to the right', across: 'across', hold: 'to nobody' };

export default function HeartsTable({ state, you, myTurn, names, onMove }: BoardProps) {
  const t = JSON.parse(state) as any;
  const rel = (p: number) => (p - you + 4) % 4; // 0 you, 1 left, 2 across, 3 right
  const name = (p: number) => (rel(p) === 0 ? 'You' : p < 2 && names[p] !== 'CPU' ? names[p] : ['You', 'Left', 'Across', 'Right'][rel(p)]);
  const hand: string[] = t.hands[you] ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const legal = useMemo(() => (t.phase === 'play' && myTurn ? legalCards(hand, t.trick, t.trickNo === 0, t.broken) : []), [state, myTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  const passing = t.phase === 'pass' && myTurn && !t.passed?.[you];
  const gotNow: string[] = t.trickNo === 0 && t.phase === 'play' ? t.got?.[you] ?? [] : [];

  const motion = useTrickMotion(t.trick as Play[], t.last as Play[] | null, t.lastWinner, () => false);

  const clickCard = (c: string) => {
    if (passing) { setPicked(x => (x.includes(c) ? x.filter(y => y !== c) : x.length < 3 ? [...x, c] : x)); return; }
    if (t.phase === 'play' && legal.includes(c)) onMove({ play: c });
  };
  const clickable = (c: string) => passing || (myTurn && t.phase === 'play' && legal.includes(c));

  const lastPts = t.last ? trickPoints((t.last as Play[]).map(x => x.c)) : 0;
  const lastHand = t.lastHand && (t.phase !== 'play' || (t.trickNo === 0 && !t.trick.length))
    ? t.lastHand.moon !== null ? `${name(t.lastHand.moon)} shot the moon. Everyone else took 26.` : [0, 1, 2, 3].map(p => `${name(p)} +${t.lastHand.points[p]}`).join(', ')
    : '';
  const controls = passing && !motion.busy ? (
    <div className="pt-panel" data-testid="pass-row">
      <h3>Pass 3 cards {DIR_TEXT[t.pass]}<small>To {name(passTarget(you, t.pass))} ({picked.length} of 3 chosen)</small></h3>
      <button type="button" disabled={picked.length !== 3} onClick={() => { onMove({ pass: picked }); setPicked([]); }} className="pt-gold" data-testid="pass-btn">Pass these cards</button>
    </div>
  ) : null;

  return (
    <div className="pt-play" data-testid="hearts-table">
      <div className="pt-bar" data-testid="scores">
        <span className="flex flex-wrap items-center gap-x-4">
          {[0, 1, 2, 3].map(r => { const p = (you + r) % 4; return <span key={p} className={`pt-score ${r === 0 ? 'pt-mine' : ''}`}>{name(p)} <b>{t.scores[p]}</b></span>; })}
        </span>
        <span className="pt-note max-sm:hidden">Ends at {TARGET}, low score wins · Hand {t.handNo}</span>
        <span className={`pt-trump ${t.broken ? 'pt-red' : 'pt-none'}`}><i>♥</i>{t.broken ? 'Broken' : 'Not broken'}</span>
      </div>
      <TrickFelt you={you} motion={motion} controls={controls}
        seats={[0, 1, 2, 3].map(p => ({ p, name: name(p), kind: rel(p) !== 0 && (p >= 2 || names[p] === 'CPU') ? 'cpu' : undefined, count: t.counts?.[p] ?? 0, active: t.turn === p && !t.over && !motion.busy, tags: [t.taken?.[p] ? <span key="t" title="Points this hand">♥ {t.taken[p]}</span> : null] }))}
        last={t.phase === 'play' ? t.last : null} lastLabel={t.last ? `Last trick: ${name(t.lastWinner)}${lastPts ? ` took ${lastPts}` : ''}` : undefined}
        centre={t.phase === 'pass' ? `Waiting for ${name(t.turn)} to pass…` : gotNow.length ? <><span>Passed to you</span><span className="flex gap-1.5">{gotNow.map(c => <Card key={c} c={c} small />)}</span></> : myTurn ? 'Your lead' : null} />
      <HandFan>
        {hand.map(c => (
          <span key={c} className="relative">
            <Card c={c} raised={picked.includes(c) || (gotNow.includes(c) && !myTurn)} dim={myTurn && t.phase === 'play' && !legal.includes(c)} onClick={clickable(c) ? () => clickCard(c) : undefined} />
            {c === QS && <span className="pointer-events-none absolute -right-1 -top-1 z-10 rounded-full bg-rose-600 px-1 text-[10px] font-black text-white">13</span>}
          </span>
        ))}
      </HandFan>
      {lastHand && <p className="pt-log" data-testid="last-hand">Last hand: {lastHand}</p>}
      <div className="pt-log" data-testid="log">{(t.log as string[]).slice(-3).map((l, i) => <span key={i}>{logText(l, name)}</span>)}</div>
    </div>
  );
}
