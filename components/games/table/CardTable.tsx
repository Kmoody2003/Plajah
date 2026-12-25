// The partnership card table for Spades, Euchre and Bid Whist: score bar, four seats round the felt (TrickFelt),
// the bidding panels, and your hand. Keeps all data-* hooks intact.
import React, { useMemo, useState } from 'react';
import HandFan from '../cards/HandFan';
import { legalPlays, sortHand, SUIT_GLYPH, SUIT_NAME, SUITS, type Play, type TrickRules } from '../../../services/gamerNet/games/cards';
import * as SP from '../../../services/gamerNet/games/spades';
import * as EU from '../../../services/gamerNet/games/euchre';
import * as BW from '../../../services/gamerNet/games/bidWhist';
import type { BoardProps } from './TableGame';
import PlayingCard from '../cards/PlayingCard';
import TrickFelt, { useTrickMotion } from './TrickFelt';
import { logText } from './Seats';

const label = (c: string) => (c === 'BJ' ? 'Big ★' : c === 'LJ' ? 'Little ★' : `${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]]}`);

export function Card({ c, onClick, dim, raised, small }: { c: string; onClick?(): void; dim?: boolean; raised?: boolean; small?: boolean }) {
  return <PlayingCard c={c} size={small ? 'sm' : 'md'} onClick={onClick} dim={dim} raised={raised} />;
}

const bidText = (b: { n: number; mode: string }) => `${b.n} ${b.mode === 'up' ? 'uptown' : b.mode === 'down' ? 'downtown' : 'no trump'}`;
const isRed = (s: string) => s === 'H' || s === 'D';

function rulesOf(game: string, t: any): TrickRules {
  if (game === 'spades') return SP.R;
  if (game === 'euchre') return EU.rulesFor(t.trump);
  return BW.rulesFor(t.bid?.mode ?? 'up', t.trump);
}

export default function CardTable({ game, state, you, myTurn, names, onMove }: BoardProps) {
  const t = JSON.parse(state) as any;
  const R = rulesOf(game, t);
  const rel = (p: number) => (p - you + 4) % 4; // 0 you, 1 left, 2 partner, 3 right
  // The other human goes by their name; CPU seats by where they sit.
  const name = (p: number) => (rel(p) === 0 ? 'You' : p < 2 && names[p] !== 'CPU' ? names[p] : ['You', 'Left', 'Partner', 'Right'][rel(p)]);
  const hand: string[] = useMemo(() => sortHand(t.hands[you] ?? [], R), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const legal = t.phase === 'play' && myTurn ? legalPlays(hand, t.trick, R, game === 'spades' ? (c: string) => t.broken || c[1] !== 'S' : undefined) : [];
  const [picked, setPicked] = useState<string[]>([]);
  const [trumpPick, setTrumpPick] = useState<string>('');
  const us = you % 2, them = 1 - us;

  const motion = useTrickMotion(t.trick as Play[], t.last as Play[] | null, t.lastWinner, p => p % 2 === us);
  const tags = (p: number): React.ReactNode[] => {
    const bid = t.bids?.[p];
    const playing = t.phase === 'play';
    const out: React.ReactNode[] = [];
    if (game === 'spades' && bid !== null && bid !== undefined) out.push(playing ? `Won ${t.won[p]}, bid ${bid === 0 ? 'nil' : bid}` : bid === 0 ? 'Bid nil' : `Bid ${bid}`);
    if (game === 'bidwhist' && !playing && bid) out.push(bid === 'pass' ? 'Pass' : `Bid ${bidText(bid)}`);
    if (game === 'bidwhist' && playing && t.bidder === p) out.push(`Bid ${bidText(t.bid)}`);
    if (game === 'euchre' && playing && t.maker === p) out.push('Called');
    if (game !== 'spades' && playing && t.won?.[p]) out.push(`${t.won[p]} won`);
    return out;
  };

  // ───────────── phase controls
  let controls: React.ReactNode = null;
  if (!myTurn || motion.busy) controls = null;
  else if (game === 'spades' && t.phase === 'bid') {
    controls = (
      <div className="pt-panel" data-testid="bid-row">
        <h3>How many tricks will you take?</h3>
        <div className="pt-row max-w-[352px]">
          {Array.from({ length: 14 }, (_, n) => <button key={n} type="button" onClick={() => onMove({ bid: n })} className="pt-num" title={n === 0 ? 'Nil: take no tricks at all' : undefined}>{n === 0 ? 'Nil' : n}</button>)}
        </div>
      </div>
    );
  } else if (game === 'euchre' && t.phase === 'call1') {
    controls = (
      <div className="pt-panel" data-testid="call-row">
        <h3>Make {SUIT_NAME[t.upcard[1]].toLowerCase()} trump?</h3>
        <Card c={t.upcard} />
        <div className="pt-row">
          <button type="button" onClick={() => onMove({ call: 'order' })} className="pt-gold">{t.dealer === you ? 'Pick it up' : 'Order it up'}</button>
          <button type="button" onClick={() => onMove({ call: 'pass' })} className="pt-ghost">Pass</button>
        </div>
      </div>
    );
  } else if (game === 'euchre' && t.phase === 'call2') {
    controls = (
      <div className="pt-panel" data-testid="call-row">
        <h3>Name trump{t.dealer === you && <small>Everyone passed, so the dealer must choose</small>}</h3>
        <div className="pt-row">
          {SUITS.filter(s => s !== t.upcard[1]).map(s => <button key={s} type="button" onClick={() => onMove({ call: s })} className={`pt-num pt-wide ${isRed(s) ? 'pt-suit-red' : ''}`}>{SUIT_GLYPH[s]} {SUIT_NAME[s]}</button>)}
          {t.dealer !== you && <button type="button" onClick={() => onMove({ call: 'pass' })} className="pt-ghost">Pass</button>}
        </div>
      </div>
    );
  } else if (game === 'euchre' && t.phase === 'discard') {
    controls = <div className="pt-panel"><h3>You picked up the {label(t.upcard)}<small>Tap a card in your hand to discard it</small></h3></div>;
  } else if (game === 'bidwhist' && t.phase === 'bid') {
    const bids = (t.bids as any[]).filter(b => b && b !== 'pass');
    const top = bids.reduce((m: number, b: any) => Math.max(m, b.n * 2 + (b.mode === 'no' ? 1 : 0)), 0);
    const stuck = t.dealer === you && !bids.length;
    controls = (
      <div className="pt-panel" data-testid="bid-row">
        <h3>Your bid{stuck && <small>Everyone passed, so the dealer must bid</small>}</h3>
        <div className="pt-bids">
          {(['up', 'down', 'no'] as const).map(mode => (
            <React.Fragment key={mode}>
              <span>{mode === 'up' ? 'Uptown' : mode === 'down' ? 'Downtown' : 'No trump'}</span>
              {[3, 4, 5, 6, 7].map(n => <button key={n} type="button" disabled={n * 2 + (mode === 'no' ? 1 : 0) <= top} onClick={() => onMove({ bid: { n, mode } })} className="pt-num">{n}</button>)}
            </React.Fragment>
          ))}
        </div>
        {!stuck && <button type="button" onClick={() => onMove({ bid: 'pass' })} className="pt-ghost">Pass</button>}
      </div>
    );
  } else if (game === 'bidwhist' && t.phase === 'kitty') {
    const needTrump = t.bid?.mode !== 'no';
    controls = (
      <div className="pt-panel" data-testid="kitty-row">
        <h3>You won the bid at {bidText(t.bid)}<small>Tap 6 cards to lay away{needTrump ? ', then name trump' : ''} ({picked.length} of 6)</small></h3>
        <div className="pt-row">
          {needTrump && SUITS.map(s => <button key={s} type="button" aria-label={SUIT_NAME[s]} onClick={() => setTrumpPick(s)} className={`pt-num text-xl ${isRed(s) ? 'pt-suit-red' : ''} ${trumpPick === s ? 'pt-pick' : ''}`}>{SUIT_GLYPH[s]}</button>)}
          <button type="button" disabled={picked.length !== 6 || (needTrump && !trumpPick)} onClick={() => { onMove({ discard: picked, trump: needTrump ? trumpPick : null }); setPicked([]); setTrumpPick(''); }} className="pt-gold">Lay away</button>
        </div>
      </div>
    );
  }

  const clickCard = (c: string) => {
    if (!myTurn) return;
    if (t.phase === 'play' && legal.includes(c)) onMove({ play: c });
    else if (game === 'euchre' && t.phase === 'discard') onMove({ discard: c });
    else if (game === 'bidwhist' && t.phase === 'kitty') setPicked(p => (p.includes(c) ? p.filter(x => x !== c) : p.length < 6 ? [...p, c] : p));
  };
  const clickable = (c: string) => myTurn && ((t.phase === 'play' && legal.includes(c)) || (game === 'euchre' && t.phase === 'discard') || (game === 'bidwhist' && t.phase === 'kitty'));
  const target = game === 'spades' ? SP.TARGET : game === 'euchre' ? EU.TARGET : BW.TARGET;

  const trump = game === 'spades' ? 'S' : t.trump;
  const bags = (s: number) => (game === 'spades' && t.bags[s] ? <span className="pt-note">{t.bags[s]} bag{t.bags[s] === 1 ? '' : 's'}</span> : null);

  return (
    <div className="pt-play">
      <div className="pt-bar">
        <span className="flex items-center gap-4">
          <span className="pt-score pt-mine">Us <b>{t.scores[us]}</b>{bags(us)}</span>
          <span className="pt-score">Them <b>{t.scores[them]}</b>{bags(them)}</span>
        </span>
        <span className="pt-note max-sm:hidden">First to {target} · Hand {t.handNo}</span>
        <span className={`pt-trump ${!trump ? 'pt-none' : isRed(trump) ? 'pt-red' : ''}`}>{trump ? <><i>{SUIT_GLYPH[trump]}</i>{SUIT_NAME[trump]}<span className="max-sm:hidden">trump</span></> : game === 'bidwhist' && t.bid?.mode === 'no' ? 'No trump' : 'Trump not set'}</span>
      </div>
      <TrickFelt you={you} motion={motion} controls={controls} testId="card-table"
        seats={[0, 1, 2, 3].map(p => ({ p, name: name(p), kind: rel(p) === 2 ? 'mate' : rel(p) !== 0 && (p >= 2 || names[p] === 'CPU') ? 'cpu' : undefined, count: t.counts?.[p] ?? 0, active: t.turn === p && !motion.busy, dealer: t.dealer === p, tags: tags(p) }))}
        last={t.phase === 'play' ? t.last : null} lastLabel={t.last ? `Last trick: ${name(t.lastWinner)}` : undefined}
        centre={game === 'euchre' && (t.phase === 'call1' || t.phase === 'call2') ? <><span>Turned up</span><Card c={t.upcard} /></> : t.phase === 'play' && myTurn ? 'Your lead' : null} />
      <HandFan>
        {hand.map(c => <Card key={c} c={c} raised={picked.includes(c)} dim={myTurn && t.phase === 'play' && !legal.includes(c)} onClick={clickable(c) ? () => clickCard(c) : undefined} />)}
      </HandFan>
      <div className="pt-log" data-testid="log">{(t.log as string[]).slice(-3).map((l, i) => <span key={i}>{logText(l, name)}</span>)}</div>
    </div>
  );
}
