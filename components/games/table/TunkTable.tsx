// The Tunk table — two players, draw / spread / hit / discard, first to 100. Same Grand Parlor felt, linen cards
// and brass accents as CardTable. The board only offers moves the shared rules module (services/gamerNet/games/tunk)
// accepts; the server referees online matches with the same module.
import React, { useMemo, useState } from 'react';
import HandFan from '../cards/HandFan';
import PlayingCard, { CardStack } from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import * as TK from '../../../services/gamerNet/games/tunk';
import type { BoardProps } from './TableGame';
import { logText, SeatDisc } from './Seats';
import './parlor.css';

const sortHand = (h: string[]) => [...h].sort((a, b) => 'SHCD'.indexOf(a[1]) - 'SHCD'.indexOf(b[1]) || TK.runIdx(a) - TK.runIdx(b));

export default function TunkTable({ state, you, myTurn, names, onMove }: BoardProps) {
  const look = useParlorLook();
  const t = JSON.parse(state) as TK.TunkState & { stockCount?: number; counts?: number[] };
  const them = (1 - you) as 0 | 1;
  const name = (p: number) => (p === you ? 'You' : names[p] || 'Opponent');
  const hand = useMemo(() => sortHand(t.hands[you] ?? []), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<string[]>([]);
  const live = picked.filter(c => hand.includes(c));
  const total = TK.handTotal(hand);
  const stockCount = t.stockCount ?? t.stock.length;
  const top = t.discard[t.discard.length - 1];
  const start = myTurn && t.phase === 'start';
  const main = myTurn && t.phase === 'main';
  const canTunk = start && t.tunker === null && !t.locked[you];
  const tunkWhy = t.tunker !== null ? (t.tunker === you ? 'You tunked' : 'They already tunked') : t.locked[you] ? 'Locked — your spread was hit' : '';
  const spreadReady = live.length >= 3 && TK.spreadKind(live) !== null;
  const logLine = (s: string) => logText(s, name);

  const tapCard = (c: string) => {
    if (!main) return;
    setPicked(p => (p.includes(c) ? p.filter(x => x !== c) : [...p, c]));
  };
  const tapSpread = (i: number) => {
    if (!main || live.length !== 1) return;
    onMove({ hit: { card: live[0], spread: i } }); setPicked([]);
  };
  const discard = () => { if (main && live.length === 1) { onMove({ discard: live[0] }); setPicked([]); } };
  const lay = () => { if (spreadReady) { onMove({ spread: live }); setPicked([]); } };
  const hittable = (sp: TK.Spread) => main && live.length === 1 && TK.canHit(sp, live[0]);
  const noThrowBack = main && live.length === 1 && live[0] === t.drewDiscard && hand.length > 1;

  const lr = t.lastRound;
  const lrWhy = lr ? (lr.why === 'out' ? 'went out — double points' : lr.why === 'tunk' ? 'tunk showdown' : 'stock ran out') : '';

  const spreads = (owner: 0 | 1) => (
    <div className="tk-spreads">
      {t.spreads.map((sp, i) => ({ sp, i })).filter(x => x.sp.owner === owner).map(({ sp, i }) => (
        <button key={i} type="button" data-testid={`spread-${i}`} onClick={hittable(sp) ? () => tapSpread(i) : undefined} disabled={!hittable(sp)}
          className={`tk-spread${hittable(sp) ? ' tk-hit' : ''}`} title={hittable(sp) ? `Hit with ${TK.cardLabel(live[0])}` : undefined}>
          {sp.cards.map(c => <span key={c} className="pointer-events-none"><PlayingCard c={c} size="sm" className="isolate" /></span>)}
        </button>
      ))}
    </div>
  );

  let prompt = '';
  if (t.over) prompt = t.over.winner === you ? 'You won the match!' : `${name(t.over.winner)} won the match.`;
  else if (!myTurn) prompt = t.tunker === you ? `You tunked — ${name(them)} gets one last turn…` : `Waiting for ${name(t.turn)}…`;
  else if (start) prompt = t.tunker === them ? `${name(them)} tunked! Last turn: draw, then play and discard.` : 'Draw from the stock, take the top discard, or tunk.';
  else if (live.length === 0) prompt = 'Select cards to lay a spread, one card then a glowing spread to hit, or one card to discard.';
  else if (live.length === 1) prompt = noThrowBack ? "You can't throw back the card you just took." : `Discard the ${TK.cardLabel(live[0])}, or tap a glowing spread to hit.`;
  else prompt = spreadReady ? `Lay down ${live.map(TK.cardLabel).join(' ')}.` : 'Not a spread yet — 3+ of a rank, or 3+ in a row of one suit (ace low).';

  const theirs = t.counts?.[them] ?? t.hands[them]?.length ?? 0;
  const plate = (p: 0 | 1) => {
    const tags = [t.dealer === p && 'Dealer', t.tunker === p && 'Tunked', t.locked[p] && 'Locked'].filter(Boolean);
    return (
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className={`tt-plate${t.turn === p && !t.over ? ' ps-on' : ''}`}><SeatDisc name={name(p)} kind={name(p) === 'CPU' ? 'cpu' : undefined} /><span className="ps-name">{name(p)}</span></div>
        {tags.length > 0 && <div className="tt-tags">{tags.map(x => <span key={String(x)}>{x}</span>)}</div>}
      </div>
    );
  };
  return (
    <div className="pt-play" data-testid="tunk-table">
      <div className="pt-bar">
        <span className="flex items-center gap-4">
          <span className="pt-score pt-mine">You <b>{t.scores[you]}</b></span>
          <span className="pt-score">{name(them)} <b>{t.scores[them]}</b></span>
        </span>
        <span className="pt-note max-sm:hidden">First to {TK.TARGET} · Round {t.roundNo}</span>
        <span className="pt-trump pt-none" data-testid="hand-total">Your hand: {total}</span>
      </div>

      {lr && (
        <div className="tk-result" data-testid="round-result">
          <b>Round {t.over ? t.roundNo : t.roundNo - 1}: {lr.winner === null ? 'no score, redeal' : `${name(lr.winner)} +${lr.points}`}</b> <span>({lrWhy.replace(' — ', ', ')})</span>
          {[you, them].map(p => <span key={p} className="tk-res">{name(p)}{lr.tunker === p ? ' (tunked)' : ''}: {lr.hands[p].length ? lr.hands[p].map(TK.cardLabel).join(' ') : 'out'} = {lr.totals[p]}</span>)}
        </div>
      )}

      <FeltTable venue={look.venue} shape="oval" className="w-full" fit>
        <div className="tk-felt">
          <div className="flex items-center gap-3">
            {plate(them)}
            <CardStack n={theirs} size="xs" label={`${name(them)} holds ${theirs} cards`} />
          </div>
          {spreads(them)}
          <div className="tk-piles">
            <div className="tk-pile" data-testid="stock">
              <PlayingCard c="AS" faceDown size="lg" onClick={start ? () => onMove({ draw: 'stock' }) : undefined} glow={start} title="Draw from the stock" className={stockCount > 1 ? 'tk-deck' : ''} />
              <span>Stock {stockCount}</span>
            </div>
            <div className="tk-pile" data-testid="discard">
              {top ? <span key={top} className="pk-deal" style={{ '--i': 0, '--fy': myTurn ? '-120px' : '140px' } as React.CSSProperties}><PlayingCard c={top} size="lg" onClick={start ? () => onMove({ draw: 'discard' }) : undefined} title="Take the top discard" /></span> : <span className="pk-slot tk-slot" />}
              <span>Discard</span>
            </div>
          </div>
          {spreads(you)}
          {plate(you)}
        </div>
      </FeltTable>

      <div className="tk-controls" data-testid="tunk-controls">
        <p>{prompt}</p>
        <div className="pt-row">
          {start && <button type="button" data-testid="tunk-btn" disabled={!canTunk} onClick={() => onMove({ tunk: true })} title={tunkWhy || `Tunk with ${total}`} className="pt-gold">Tunk{canTunk ? ` with ${total}` : ''}</button>}
          {start && !canTunk && tunkWhy && <span className="pt-note">{tunkWhy.replace(' — ', ': ')}</span>}
          {main && <button type="button" disabled={!spreadReady} onClick={lay} className="pt-gold">Lay down spread</button>}
          {main && <button type="button" data-testid="discard-btn" disabled={live.length !== 1 || noThrowBack} onClick={discard} className="pt-ghost">Discard{live.length === 1 ? ` ${TK.cardLabel(live[0])}` : ''}</button>}
          {main && live.length > 0 && <button type="button" onClick={() => setPicked([])} className="pt-ghost">Clear</button>}
        </div>
      </div>

      <HandFan>
        {hand.map(c => <PlayingCard key={c} c={c} size="md" raised={live.includes(c)} onClick={main ? () => tapCard(c) : undefined} title={`${TK.cardValue(c)} pt`} />)}
      </HandFan>
      <div className="pt-log" data-testid="log">{t.log.slice(-3).map((l, i) => <span key={i}>{logLine(l)}</span>)}</div>
    </div>
  );
}
