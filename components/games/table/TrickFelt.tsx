// The four-seat table under Spades, Euchre, Bid Whist and Hearts: name plates, cards played from each seat one
// after another, and the finished trick held for a beat, then swept to whoever won it.
import React, { useEffect, useRef, useState } from 'react';
import type { Play } from '../../../services/gamerNet/games/cards';
import { trickSteps, type TrickFrame } from '../../../playkit/tabletop/trickMotion';
import PlayingCard from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import { SeatDisc } from './Seats';
import { cue } from './TableFx';
import './parlor.css';

const isWild = (c: string) => c[0] === 'J' || c === 'BJ' || c === 'LJ';

/** Each card is heard as it lands, at the seat it came from; the trick rings when it is won. */
function trickCue(f: TrickFrame, before: number, mine: (p: number) => boolean) {
  const top = f.cards[f.cards.length - 1];
  if (f.sweep) { cue(null, '.tt-trick', { sound: 'sweep' }); return; }
  if (f.winner === null) {
    if (f.cards.length > before) {
      const queen = top.c === 'QS' && !!document.querySelector('[data-testid="hearts-table"]');
      cue(queen ? 'omen' : 'card', '.tt-card:last-child', { delay: 170, text: queen ? 'The queen of spades' : undefined });
    }
    return;
  }
  // Won off-suit means trump. Jacks and jokers can change suit, so those are left unsaid rather than misnamed.
  const won = f.cards.find(x => x.p === f.winner), led = f.cards[0];
  const trumped = !!won && !isWild(won.c) && !isWild(led.c) && won.c[1] !== led.c[1];
  if (mine(f.winner)) cue(trumped ? 'trump' : 'trick', '.tt-trick', { delay: 120, text: trumped ? 'Trumped' : undefined });
  else if (trumped) cue('banner', '.tt-trick', { delay: 120, text: 'Trumped', sound: 'trump', pitch: 0.75 });
}

/** Plays the difference between two states as a short sequence. A newer state cuts the old sequence short. */
export function useTrickMotion(trick: Play[], last: Play[] | null, lastWinner: number, mine: (seat: number) => boolean): TrickFrame & { busy: boolean } {
  const [frame, setFrame] = useState<TrickFrame>({ cards: trick, winner: null, sweep: false });
  const [busy, setBusy] = useState(false);
  const prev = useRef({ trick, last: JSON.stringify(last) });
  const key = JSON.stringify([trick, last]);
  useEffect(() => {
    const was = prev.current, now = JSON.stringify(last);
    prev.current = { trick, last: now };
    const steps = trickSteps(was.trick, trick, now !== was.last ? last : null, lastWinner);
    if (!steps.length) { setFrame({ cards: trick, winner: null, sweep: false }); setBusy(false); return; }
    const quick = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let at = 0, shown = was.trick.length;
    setBusy(steps.length > 1);
    steps.forEach((s, i) => {
      at += quick ? Math.min(s.wait, 500) : s.wait;
      const run = () => { setFrame(s.frame); trickCue(s.frame, shown, mine); shown = s.frame.cards.length; if (i === steps.length - 1) setBusy(false); };
      if (at === 0) run(); else timers.push(setTimeout(run, at));
    });
    return () => timers.forEach(clearTimeout);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...frame, busy };
}

export interface TrickSeat { p: number; name: string; kind?: 'cpu' | 'mate'; count: number; active: boolean; dealer?: boolean; tags: React.ReactNode[] }

/** A little fan of face-down cards in front of a seat. */
const BackFan = React.memo(({ n }: { n: number }) => {
  const k = Math.min(n, 9);
  return (
    <span className="tt-fan" aria-label={`${n} cards`}>
      {Array.from({ length: k }, (_, i) => <span key={i} style={{ '--o': i - (k - 1) / 2 } as React.CSSProperties}><PlayingCard c="AS" faceDown size="xs" /></span>)}
    </span>
  );
});

export default function TrickFelt({ you, seats, motion, last, lastLabel, controls, centre, testId }: {
  you: number; seats: TrickSeat[]; motion: TrickFrame & { busy: boolean }; last?: Play[] | null; lastLabel?: string;
  /** Your bidding or passing panel: over the felt on wide screens, under it on phones. */ controls?: React.ReactNode; centre?: React.ReactNode; testId?: string;
}) {
  const look = useParlorLook();
  const rel = (p: number) => (p - you + 4) % 4;
  return (
    <div className={`tt${controls ? ' tt-asking' : ''}`}>
      <FeltTable venue={look.venue} className="w-full">
        <div className="tt-felt" data-testid={testId}>
          {seats.map(s => (
            <div key={s.p} className={`tt-seat tt-r${rel(s.p)}${s.active ? ' tt-on' : ''}`}>
              <div className={`tt-plate${s.active ? ' ps-on' : ''}`}>
                <SeatDisc name={s.name} kind={s.kind} />
                <span className="ps-name">{s.name}</span>
                {s.dealer && <span className="tt-dealer" title="Dealer">D</span>}
              </div>
              {s.tags.filter(Boolean).length > 0 && <div className="tt-tags">{s.tags.filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</div>}
              {rel(s.p) !== 0 && s.count > 0 && <BackFan n={s.count} />}
            </div>
          ))}
          <div className={`tt-trick${motion.sweep ? ` tt-to${rel(motion.winner ?? 0)}` : ''}`} aria-live="off">
            {motion.cards.map((x, i) => <span key={x.c} className={`tt-card tt-c${rel(x.p)}`} style={{ zIndex: i + 1 }}><PlayingCard c={x.c} size="md" glow={motion.winner === x.p && !motion.sweep} /></span>)}
          </div>
          {!motion.cards.length && !controls && centre && <div className="tt-centre">{centre}</div>}
          {last && last.length > 0 && <div className="tt-last"><span>{lastLabel}</span><span className="flex">{last.map(x => <PlayingCard key={x.c} c={x.c} size="xs" />)}</span></div>}
        </div>
      </FeltTable>
      {controls && <div className="tt-controls">{controls}</div>}
    </div>
  );
}
