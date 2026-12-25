// Plays a table's moments as its view changes. One hook covers vs-CPU and online play.
import { useEffect, useRef } from 'react';
import { playSfx } from '../../../services/gamerNet/sfx/parlorSfx';
import { tableCues, type CueSpot } from '../../../services/gamerNet/sfx/tableCues';
import { clearCues, cue } from './TableFx';

const SPOT: Record<string, string> = {
  moved: '.pb-moved', tile: '.dm-new', pot: '[data-testid="pot"]', board: '.pk-board', discard: '[data-testid="discard"]', spread: '.tk-spreads:not(:empty) .tk-spread:last-child', felt: '.vt-felt',
};
const at = (s?: CueSpot) => (s?.startsWith('gone') ? () => { const g = document.querySelectorAll('.pb-gone'); return g[Math.min(Number(s.slice(4)), g.length - 1)] ?? document.querySelector('.pb-moved'); } : SPOT[s ?? 'felt']);
const seat = { me: '.pk-seat:last-child, .dm-table > .ps:last-of-type', them: '.pk-seat' };

export function useTableMoments(o: {
  game: string;
  view: string;            // '' while no table is open
  me: number;
  onBeat: boolean;         // rhythm play: sounds answer the tap at once
  myTurn: boolean;
  pingTurn: boolean;       // online: chime when it becomes your move
  result: 'win' | 'lose' | 'tie' | null;
  resultKey: string;       // changes once per finished game
  winText: string;         // '' when something else announces the win
}) {
  const prev = useRef('');
  useEffect(() => {
    const before = prev.current;
    prev.current = o.view;
    if (!o.view) { clearCues(); return; }
    if (!before) { playSfx('shuffle'); playSfx('deal', 0.55); return; }
    for (const c of tableCues(o.game, before, o.view, o.me, o.onBeat)) {
      cue(c.moment ?? null, at(c.spot), { delay: c.at, text: c.text, pitch: c.pitch, amount: c.amount, sound: c.sound, foot: c.spot === 'moved' || !!c.spot?.startsWith('gone'), to: c.toSeat ? seat[c.toSeat] : undefined });
    }
  }, [o.game, o.view]); // eslint-disable-line react-hooks/exhaustive-deps

  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (o.pingTurn && o.myTurn && !wasMyTurn.current) playSfx('turn', 0.25);
    wasMyTurn.current = o.myTurn;
  }, [o.myTurn, o.pingTurn]);

  const scored = useRef('');
  useEffect(() => {
    if (!o.result || !o.resultKey || scored.current === o.resultKey) return;
    scored.current = o.resultKey;
    if (o.result === 'win') cue('win', '.pb, .vt', { delay: 900, text: o.winText || undefined });
    else playSfx(o.result, 0.9);
  }, [o.result, o.resultKey]); // eslint-disable-line react-hooks/exhaustive-deps
}
