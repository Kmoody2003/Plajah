// React glue: play the Parlor sounds for a table as its view changes. One hook covers vs-CPU and online play.
import { useEffect, useRef } from 'react';
import { playSfx, playSfxSeq } from './parlorSfx';
import { tableSfx } from './tableSfx';

export function useTableSfx(o: {
  game: string;
  view: string;            // '' while no table is open
  myTurn: boolean;
  pingTurn: boolean;       // online: chime when it becomes your move
  result: 'win' | 'lose' | 'tie' | null;
  resultKey: string;       // changes once per finished game
}) {
  const prev = useRef('');
  useEffect(() => {
    const before = prev.current;
    prev.current = o.view;
    if (!o.view || !before) { if (o.view && !before) playSfx('shuffle'); return; }
    const names = tableSfx(o.game, before, o.view);
    if (names.length) playSfxSeq(names, 0.08);
  }, [o.game, o.view]);

  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (o.pingTurn && o.myTurn && !wasMyTurn.current) playSfx('turn', 0.25);
    wasMyTurn.current = o.myTurn;
  }, [o.myTurn, o.pingTurn]);

  const scored = useRef('');
  useEffect(() => {
    if (!o.result || !o.resultKey || scored.current === o.resultKey) return;
    scored.current = o.resultKey;
    playSfx(o.result, 0.35);
  }, [o.result, o.resultKey]);
}
