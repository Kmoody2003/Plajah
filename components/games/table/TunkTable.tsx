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

const btn = 'rounded-xl px-3.5 py-1.5 text-sm font-bold transition shadow-sm disabled:cursor-not-allowed disabled:opacity-40';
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
  const logLine = (s: string) => s.replace(/\{(\d)\}/g, (_, d) => name(Number(d)));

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

  const SpreadRow = ({ owner }: { owner: 0 | 1 }) => {
    const list = t.spreads.map((sp, i) => ({ sp, i })).filter(x => x.sp.owner === owner);
    return (
      <div className="flex min-h-[3.75rem] flex-wrap items-center justify-center gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-100/60">{owner === you ? 'Your spreads' : `${name(owner)}'s spreads`}</span>
        {!list.length && <span className="text-xs text-white/35">none yet</span>}
        {list.map(({ sp, i }) => (
          <button
            key={i}
            type="button"
            data-testid={`spread-${i}`}
            onClick={hittable(sp) ? () => tapSpread(i) : undefined}
            disabled={!hittable(sp)}
            className={`flex -space-x-5 rounded-xl p-1 transition ${hittable(sp) ? 'ring-2 ring-emerald-300 bg-emerald-400/15 hover:bg-emerald-400/25' : ''}`}
            title={hittable(sp) ? `Hit with ${TK.cardLabel(live[0])}` : undefined}
          >
            {sp.cards.map(c => <span key={c} className="pointer-events-none"><PlayingCard c={c} size="xs" className="isolate" /></span>)}
          </button>
        ))}
      </div>
    );
  };

  let prompt = '';
  if (t.over) prompt = t.over.winner === you ? 'You won the match!' : `${name(t.over.winner)} won the match.`;
  else if (!myTurn) prompt = t.tunker === you ? `You tunked — ${name(them)} gets one last turn…` : `Waiting for ${name(t.turn)}…`;
  else if (start) prompt = t.tunker === them ? `${name(them)} tunked! Last turn: draw, then play and discard.` : 'Draw from the stock or take the top discard — or TUNK.';
  else if (live.length === 0) prompt = 'Select cards to lay a spread, one card then a glowing spread to hit, or one card to discard.';
  else if (live.length === 1) prompt = noThrowBack ? "You can't throw back the card you just took." : `Discard the ${TK.cardLabel(live[0])}, or tap a glowing spread to hit.`;
  else prompt = spreadReady ? `Lay down ${live.map(TK.cardLabel).join(' ')}.` : 'Not a spread yet — 3+ of a rank, or 3+ in a row of one suit (ace low).';

  return (
    <div className="mx-auto max-w-4xl" data-testid="tunk-table">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-black/45 px-4 py-2.5 text-sm shadow-lg backdrop-blur-md">
        <span className="flex items-center gap-2">
          <span className="rounded-lg bg-emerald-500/15 px-2.5 py-0.5 text-emerald-200">You <b className="text-emerald-300">{t.scores[you]}</b></span>
          <span className="text-white/35">vs</span>
          <span className="rounded-lg bg-rose-500/15 px-2.5 py-0.5 text-rose-200">{name(them)} <b className="text-rose-300">{t.scores[them]}</b></span>
        </span>
        <span className="text-xs font-semibold uppercase tracking-wider text-white/65">To {TK.TARGET} · Round {t.roundNo}</span>
        <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-0.5 text-xs font-bold text-amber-200" data-testid="hand-total">Your hand: {total}</span>
      </div>

      {lr && (
        <div className="mb-3 rounded-2xl border border-amber-300/30 bg-gradient-to-r from-amber-500/15 via-black/40 to-amber-500/15 px-4 py-2 text-center text-sm text-amber-50 backdrop-blur-md" data-testid="round-result">
          <div className="font-bold">
            Round {t.over ? t.roundNo : t.roundNo - 1}: {lr.winner === null ? 'no score — redeal' : `${name(lr.winner)} +${lr.points}`} <span className="font-normal text-amber-100/75">· {lrWhy}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-amber-100/80">
            {[you, them].map(p => (
              <span key={p} className="flex flex-wrap items-center gap-1">
                <b>{name(p)}</b>{lr.tunker === p ? ' (tunked)' : ''}: {lr.hands[p].length ? lr.hands[p].map(TK.cardLabel).join(' ') : 'out'} = {lr.totals[p]}
              </span>
            ))}
          </div>
        </div>
      )}

      <FeltTable venue={look.venue} shape="oval" className="max-w-2xl">
        <div className="relative flex flex-col gap-2 px-3 py-4 sm:px-6">
          <div className="flex items-center justify-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${t.turn === them && !t.over ? 'border-amber-300/70 bg-amber-400/25 text-amber-100' : 'border-white/15 bg-black/45 text-white/80'}`}>
              {name(them)}{t.dealer === them ? ' · D' : ''}{t.tunker === them ? ' · TUNKED' : ''}{t.locked[them] ? ' · locked' : ''}
            </span>
            <CardStack n={t.counts?.[them] ?? t.hands[them]?.length ?? 0} size="xs" label={`${name(them)} holds ${t.counts?.[them] ?? t.hands[them]?.length ?? 0} cards`} />
          </div>
          <SpreadRow owner={them} />
          <div className="flex items-center justify-center gap-6 py-1">
            <div className="flex flex-col items-center gap-1" data-testid="stock">
              <PlayingCard c="AS" faceDown size="md" onClick={start ? () => onMove({ draw: 'stock' }) : undefined} glow={start} title="Draw from the stock" />
              <span className="text-[11px] font-semibold text-amber-100/70">Stock · {stockCount}</span>
            </div>
            <div className="flex flex-col items-center gap-1" data-testid="discard">
              {top ? <PlayingCard c={top} size="md" onClick={start ? () => onMove({ draw: 'discard' }) : undefined} title="Take the top discard" /> : <div className="h-[5.6rem] w-16 rounded-xl border-2 border-dashed border-white/20 sm:h-[6.3rem] sm:w-[4.5rem]" />}
              <span className="text-[11px] font-semibold text-amber-100/70">Discard</span>
            </div>
          </div>
          <SpreadRow owner={you} />
        </div>
      </FeltTable>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/40 p-2.5 backdrop-blur-md" data-testid="tunk-controls">
        <p className="w-full text-center text-sm font-medium text-amber-100/85">{prompt}</p>
        {start && (
          <button type="button" data-testid="tunk-btn" disabled={!canTunk} onClick={() => onMove({ tunk: true })} title={tunkWhy || `Tunk with ${total}`}
            className={`${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 hover:brightness-105`}>
            TUNK{canTunk ? ` (${total})` : ''}
          </button>
        )}
        {start && !canTunk && tunkWhy && <span className="text-xs font-semibold text-amber-300">{tunkWhy}</span>}
        {main && <button type="button" disabled={!spreadReady} onClick={lay} className={`${btn} border border-emerald-300/50 bg-emerald-500/25 text-emerald-50 hover:bg-emerald-500/40`}>Lay down spread</button>}
        {main && <button type="button" data-testid="discard-btn" disabled={live.length !== 1 || noThrowBack} onClick={discard} className={`${btn} border border-white/15 bg-white/10 hover:bg-white/20`}>Discard{live.length === 1 ? ` ${TK.cardLabel(live[0])}` : ''}</button>}
        {main && live.length > 0 && <button type="button" onClick={() => setPicked([])} className={`${btn} border border-white/10 bg-transparent text-white/70 hover:bg-white/10`}>Clear</button>}
      </div>

      <HandFan>
        {hand.map(c => <PlayingCard key={c} c={c} size="md" raised={live.includes(c)} onClick={main ? () => tapCard(c) : undefined} title={`${TK.cardValue(c)} pt`} />)}
      </HandFan>
      <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-white/60" data-testid="log">
        {t.log.slice(-5).map((l, i) => <span key={i}>{logLine(l)}</span>)}
      </div>
    </div>
  );
}
