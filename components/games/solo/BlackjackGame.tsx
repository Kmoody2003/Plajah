// Blackjack — solo play area. Play chips only: no real money, nothing to buy. The parent page supplies the
// header, back button and background; this renders only the table, bets and actions.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { playSfxSeq, playSfx } from '../../../services/gamerNet/sfx/parlorSfx';
import { blackjackSfx, solitaireSfx } from '../../../services/gamerNet/sfx/tableSfx';
import * as B from '../../../services/gamerNet/games/solo/blackjack';
import { newSeed } from '../../../services/gamerNet/games/rng';
import PlayingCard from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';

export interface BlackjackGameProps { coach?: boolean; onResult?(r: 'win' | 'loss' | 'draw'): void }

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const ACTION_LABEL: Record<B.Action, string> = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split' };

// isolate: each card is its own layer, so a covered card's corner index never shows through the card on top.
const OVERLAP = 'isolate -ml-7 sm:-ml-8';

const CHIP_STYLE: Record<number, string> = {
  10: 'from-slate-100 to-slate-300 text-slate-900 border-slate-400',
  25: 'from-emerald-400 to-emerald-700 text-white border-emerald-200',
  100: 'from-slate-700 to-slate-950 text-amber-200 border-amber-300/70',
  500: 'from-violet-500 to-violet-900 text-amber-100 border-amber-300',
};

const btn = 'rounded-xl px-3.5 py-2 text-sm font-bold transition shadow-sm disabled:opacity-35 disabled:cursor-not-allowed';
const ghost = `${btn} border border-white/15 bg-white/10 text-white hover:bg-white/20`;
const gold = `${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 hover:brightness-105`;

function resultText(h: B.BJHand): { text: string; cls: string } {
  switch (h.result) {
    case 'blackjack': return { text: `Blackjack! +${fmt(h.net)}`, cls: 'bg-amber-400 text-slate-950' };
    case 'win': return { text: `Win +${fmt(h.net)}`, cls: 'bg-emerald-500 text-white' };
    case 'lose': return { text: `Lose −${fmt(-h.net)}`, cls: 'bg-rose-600 text-white' };
    case 'push': return { text: 'Push', cls: 'bg-slate-500 text-white' };
    default: return { text: '', cls: '' };
  }
}

export default function BlackjackGame({ coach = false, onResult }: BlackjackGameProps) {
  const look = useParlorLook();
  const [s, setS] = useState<B.BJState>(() => B.newShoe(newSeed()));
  const [pending, setPending] = useState(0);
  const [shuffling, setShuffling] = useState(false);
  const [reveal, setReveal] = useState(2);
  const prevS = useRef<B.BJState | null>(null);
  useEffect(() => { const names = blackjackSfx(prevS.current, s); prevS.current = s; if (names.length) playSfxSeq(names, 0.08); }, [s]);
  const lastReveal = useRef(reveal);
  useEffect(() => { if (reveal > lastReveal.current && reveal >= 2) playSfx('card'); lastReveal.current = reveal; }, [reveal]);
  useEffect(() => { if (shuffling) playSfx('shuffle'); }, [shuffling]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const reported = useRef(0);
  const sRef = useRef(s);
  sRef.current = s;

  const legal = B.legalActions(s);
  const active = s.phase === 'player' ? s.hands[s.active] : null;
  const advice = useMemo(
    () => (active ? B.basicStrategy(active.cards, s.dealer[0], legal.includes('double'), legal.includes('split')) : null),
    [s], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Dealer reveal: turn the hole card, then one drawn card at a time.
  const revealing = s.phase === 'done' && reveal < s.dealer.length;
  useEffect(() => {
    if (!revealing) return;
    const id = setTimeout(() => setReveal(r => r + 1), reveal < 2 ? 350 : 500);
    return () => clearTimeout(id);
  }, [revealing, reveal]);
  const settledShown = s.phase === 'done' && !revealing;

  // Report each settled round once.
  useEffect(() => {
    if (settledShown && s.round > 0 && reported.current !== s.round) {
      reported.current = s.round;
      onResult?.(B.roundOutcome(s));
    }
  }, [settledShown, s, onResult]);

  const doDeal = (bet: number) => {
    const n = B.startRound(sRef.current, bet);
    if (!n) return;
    setS(n);
    setPending(0);
    setReveal(n.phase === 'done' ? 1 : 2);
    setFeedback(null);
  };
  const deal = (bet: number) => {
    if (shuffling || s.phase === 'player' || bet < B.MIN_BET || bet > s.chips) return;
    if (B.needsShuffle(s)) {
      setShuffling(true);
      setTimeout(() => { doDeal(bet); setShuffling(false); }, 1000);
    } else doDeal(bet);
  };

  const onAct = (a: B.Action) => {
    if (!legal.includes(a)) return;
    if (coach && advice) {
      setFeedback(advice.action === a
        ? { ok: true, text: `${ACTION_LABEL[a]} matched basic strategy.` }
        : { ok: false, text: `Basic strategy says ${ACTION_LABEL[advice.action]}. ${advice.why}` });
    }
    const n = B.act(s, a);
    if (!n) return;
    setS(n);
    if (n.phase === 'done') setReveal(1);
  };

  const betting = s.phase !== 'player' && !revealing;
  const room = Math.min(B.MAX_BET, s.chips);
  const addChip = (v: number) => setPending(p => (p + v <= room ? p + v : p));
  const broke = betting && s.chips < B.MIN_BET;

  // Dealer cards to draw: hole card face down while you play.
  // During the reveal: up card always shown, hole card flips at step 2, drawn cards appear one by one.
  const dealerCards = s.dealer.map((c, i) => {
    const done = s.phase === 'done';
    if (i >= 2 && !(done && reveal > i)) return null;
    const faceUp = i === 0 || (done && reveal >= 2);
    return <PlayingCard key={i} c={c} size="md" faceDown={!faceUp} className={i === 0 ? 'isolate' : OVERLAP} />;
  });
  const dealerShown = s.phase === 'done' ? s.dealer.slice(0, Math.max(reveal, 1)) : s.dealer.slice(0, 1);
  const dealerLabel = s.dealer.length ? (s.phase === 'done' ? B.totalLabel(dealerShown) : `Shows ${B.cardValue(s.dealer[0]) === 11 ? 'A' : B.cardValue(s.dealer[0])}`) : '';

  return (
    <div className="mx-auto w-full max-w-3xl select-none" data-testid="blackjack">
      {/* Chips bar */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-black/45 px-4 py-2.5 text-sm shadow-lg backdrop-blur-md">
        <span className="flex items-center gap-2 font-semibold text-amber-100">
          <span className="inline-block h-4 w-4 rounded-full border-2 border-amber-300 bg-gradient-to-br from-violet-500 to-violet-900" />
          Chips <b className="tabular-nums text-amber-300" data-testid="bj-chips">{fmt(s.chips)}</b>
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">Play chips only · no real money</span>
        <span className="text-xs text-white/60">Blackjack pays 3 to 2 · Dealer stands on all 17s</span>
      </div>

      {/* Table */}
      <FeltTable venue={look.venue} shape="oval">
        <div className="relative p-3 sm:p-5">
          {/* Dealer */}
          <div className="relative flex flex-col items-center gap-2" data-testid="bj-dealer">
            <span className="rounded-full border border-white/15 bg-black/45 px-3 py-0.5 text-xs font-semibold text-white/85">
              Dealer{dealerLabel ? ` · ${dealerLabel}` : ''}
            </span>
            <div className="flex min-h-24 items-center sm:min-h-28">{dealerCards}</div>
          </div>

          <div className="relative my-3 text-center text-[10px] font-bold uppercase tracking-[0.2em] text-amber-200/45 sm:text-xs">
            Blackjack pays 3 to 2 · Dealer must stand on all 17s
          </div>
          {shuffling && (
            <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-amber-300/50 bg-black/70 px-5 py-2 text-sm font-bold text-amber-200 shadow-lg" data-testid="bj-shuffling">
              Shuffling…
            </div>
          )}

          {/* Player hands */}
          <div className="relative flex min-h-[9rem] flex-wrap items-start justify-center gap-4 sm:gap-8" data-testid="bj-hands">
            {s.hands.length === 0 && <p className="self-center text-sm text-amber-100/60">Place a bet to start.</p>}
            {s.hands.map((h, i) => {
              const isActive = s.phase === 'player' && i === s.active;
              const r = settledShown ? resultText(h) : null;
              return (
                <div key={i} className={`flex flex-col items-center gap-1.5 rounded-2xl p-2 ${isActive && s.hands.length > 1 ? 'bg-amber-400/10 ring-2 ring-amber-300/70' : ''}`} data-testid={`bj-hand-${i}`}>
                  <div className="flex items-center">{h.cards.map((c, j) => <PlayingCard key={j} c={c} size="md" className={j === 0 ? 'isolate' : OVERLAP} />)}</div>
                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-semibold">
                    <span className="rounded-full bg-black/50 px-2.5 py-0.5 text-white" data-testid={`bj-total-${i}`}>{B.totalLabel(h.cards, h.split)}</span>
                    <span className="rounded-full bg-black/35 px-2 py-0.5 text-amber-200">Bet {fmt(h.bet)}{h.doubled ? ' · doubled' : ''}</span>
                    {r?.text && <span className={`rounded-full px-2.5 py-0.5 font-bold ${r.cls}`} data-testid={`bj-result-${i}`}>{r.text}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {settledShown && s.hands.length > 1 && (
            <p className="relative mt-2 text-center text-sm font-bold text-amber-200" data-testid="bj-round-net">
              Round: {s.net > 0 ? `+${fmt(s.net)}` : s.net < 0 ? `−${fmt(-s.net)}` : 'even'}
            </p>
          )}
        </div>
      </FeltTable>

      {/* Actions */}
      {s.phase === 'player' && (
        <div className="mt-3 flex flex-wrap justify-center gap-2" data-testid="bj-actions">
          {(['hit', 'stand', 'double', 'split'] as const).map(a => (
            <button
              key={a}
              type="button"
              data-testid={`bj-${a}`}
              disabled={!legal.includes(a)}
              onClick={() => onAct(a)}
              className={`${a === 'hit' || a === 'stand' ? gold : ghost} min-w-[5rem] ${coach && advice?.action === a ? 'ring-2 ring-emerald-300' : ''}`}
            >
              {ACTION_LABEL[a]}
            </button>
          ))}
        </div>
      )}

      {/* Coach */}
      {coach && (advice || feedback) && (
        <div className="mt-2.5 space-y-1.5" data-testid="bj-coach">
          {feedback && (
            <p className={`rounded-xl border px-3 py-1.5 text-center text-sm font-medium ${feedback.ok ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-100' : 'border-amber-400/30 bg-amber-500/15 text-amber-100'}`} data-testid="bj-coach-feedback">
              {feedback.text}
            </p>
          )}
          {advice && s.phase === 'player' && (
            <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 text-center text-sm text-emerald-100" data-testid="bj-coach-advice">
              <b className="text-emerald-300">Coach:</b> {advice.why}
            </p>
          )}
        </div>
      )}

      {/* Betting */}
      {betting && (
        <div className="mt-3 flex flex-col items-center gap-2.5 rounded-2xl border border-white/10 bg-black/35 p-3 backdrop-blur-md" data-testid="bj-betting">
          {broke ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-sm text-amber-100">You're out of chips. They're free — top up and keep playing.</p>
              <button type="button" className={gold} onClick={() => { setS(B.refill(s)); setPending(0); }} data-testid="bj-refill">Refill to 1,000</button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-100">
                Bet <b className="min-w-[3ch] tabular-nums text-amber-300" data-testid="bj-bet">{fmt(pending)}</b>
                <span className="text-xs font-normal text-white/50">(10 – 500)</span>
              </div>
              <div className="flex flex-wrap justify-center gap-2.5">
                {B.CHIP_VALUES.map(v => (
                  <button
                    key={v}
                    type="button"
                    data-testid={`bj-chip-${v}`}
                    disabled={shuffling || pending + v > room}
                    onClick={() => addChip(v)}
                    className={`flex h-12 w-12 items-center justify-center rounded-full border-[3px] border-dashed bg-gradient-to-br text-sm font-black shadow-[0_4px_10px_rgba(0,0,0,0.5)] transition hover:-translate-y-0.5 disabled:opacity-35 sm:h-14 sm:w-14 ${CHIP_STYLE[v]}`}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className={ghost} disabled={!pending || shuffling} onClick={() => setPending(0)} data-testid="bj-clear">Clear</button>
                <button type="button" className={gold} disabled={pending < B.MIN_BET || shuffling} onClick={() => deal(pending)} data-testid="bj-deal">Deal</button>
                {s.lastBet > 0 && (
                  <button type="button" className={ghost} disabled={shuffling || s.lastBet > s.chips} onClick={() => deal(s.lastBet)} data-testid="bj-rebet">
                    Rebet {fmt(s.lastBet)}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
