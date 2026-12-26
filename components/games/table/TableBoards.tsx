// Chess, checkers and dominoes. The boards and pieces are pre-rendered art (scripts/parlor-art) seen from a
// player's chair; pieces slide, captures lift away, and the domino chain snakes to fit its felt. Each board still
// only offers moves the shared rules allow and keeps its data-* hooks.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import './parlor.css';
import * as CK from '../../../services/gamerNet/games/checkers';
import * as DM from '../../../services/gamerNet/games/dominoes';
import { fitChain, trackPieces, type TrackedPiece } from '../../../playkit/tabletop/pieceMotion';
import type { BoardProps } from './TableGame';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import { playSfx } from '../../../services/gamerNet/sfx/parlorSfx';
import { toCell } from '../../../services/gamerNet/rhythm/checkersGroove';
import { GrooveHud, GrooveLayer, useGrooveSession } from './RhythmCheckers';
import { SeatBar, seatName } from './Seats';
import { inPlace } from './PlaySpots';
import { BoardArt, checkerCode, checkerImg, chessImg, DominoTile, type Sq } from './BoardArt';

/** Piece identities across positions, so React moves the same element and the browser animates it. */
function useTracked(key: string, codes: string[], path: number[], same: (a: string, b: string) => boolean): TrackedPiece[] {
  const mem = useRef<{ key: string; pieces: TrackedPiece[] } | null>(null);
  return useMemo(() => {
    if (mem.current?.key !== key) mem.current = { key, pieces: trackPieces(mem.current?.pieces ?? null, codes, path, same) };
    return mem.current.pieces;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ── chess ────────────────────────────────────────────────────────────────────────
const cellOf = (sq: string) => (8 - Number(sq[1])) * 8 + 'abcdefgh'.indexOf(sq[0]);
const sqOf = (cell: number) => `${'abcdefgh'[cell % 8]}${8 - Math.floor(cell / 8)}`;
const PIECE_NAME: Record<string, string> = { p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king' };
const FULL: Record<string, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const sameColour = (a: string, b: string) => a[0] === b[0];

export function ChessBoard({ state, you, myTurn, names, onMove }: BoardProps) {
  const st = JSON.parse(state) as { moves: string[]; fen: string };
  const c = useMemo(() => new Chess(st.fen), [st.fen]);
  const [sel, setSel] = useState<string | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => { setSel(null); setPromo(null); }, [st.fen]);
  const targets = useMemo(() => (sel ? c.moves({ square: sel as Square, verbose: true }).map(m => m.to as string) : []), [sel, c]);
  const last = st.moves.at(-1);
  const codes = useMemo(() => c.board().flat().map(p => (p ? `${p.color}${p.type}` : '')), [c]);
  const path = last ? [cellOf(last.slice(0, 2)), cellOf(last.slice(2, 4))] : [];
  const pieces = useTracked(st.fen, codes, path, sameColour);
  const turnSeat = c.turn() === 'w' ? 0 : 1;
  const mine = you === 0 ? 'w' : 'b';
  const inCheck = c.inCheck();
  const lost = (color: string) => ['q', 'r', 'b', 'n', 'p'].flatMap(t => Array.from({ length: Math.max(0, FULL[t] - codes.filter(x => x === color + t).length) }, () => color + t));
  const seat = (s: number) => {
    const taken = lost(s === 0 ? 'b' : 'w'), check = inCheck && turnSeat === s;
    return <SeatBar name={seatName(names, s, you)} sub={s === 0 ? 'White' : 'Black'} active={turnSeat === s && !c.isGameOver()} chip={check ? (c.isCheckmate() ? 'Checkmate' : 'Check') : undefined} alert={check}
      tray={<span className="ps-tray" aria-label={taken.length ? `Captured ${taken.length}` : undefined}>{taken.map((x, i) => <img key={i} src={chessImg(x)} alt="" />)}</span>} />;
  };
  const tap = (cell: number) => {
    if (!myTurn) return;
    const sq = sqOf(cell);
    if (sel && targets.includes(sq)) {
      if (c.get(sel as Square)?.type === 'p' && (sq[1] === '8' || sq[1] === '1')) { setPromo({ from: sel, to: sq }); return; }
      onMove({ from: sel, to: sq }); setSel(null); return;
    }
    const pick = codes[cell]?.[0] === mine && sq !== sel ? sq : null;
    if (pick) playSfx('tick');
    setSel(pick);
  };
  const squares: Sq[] = codes.map((code, cell) => {
    const id = sqOf(cell), hit = targets.includes(id);
    return {
      id, label: `${id}${code ? ` ${code[0] === 'w' ? 'white' : 'black'} ${PIECE_NAME[code[1]]}` : ''}`,
      last: path.includes(cell), live: myTurn && (hit || code[0] === mine), sel: sel === id,
      check: inCheck && code === `${c.turn()}k`, dot: hit && !code, take: hit && !!code,
    };
  });
  return (
    <div className={`pb-wrap${inPlace() ? ' pb-placed' : ''}`}>
      {seat(1 - you)}
      <div className="relative">
        <BoardArt lying={inPlace()} kind="chess" testId="chess-board" flip={you === 1} squares={squares} pieces={pieces} path={path} turnNo={st.moves.length} up={sel ? cellOf(sel) : undefined} onTap={tap} img={chessImg} coords />
        {promo && (
          <div className="pb-promo" data-testid="promotion" role="dialog" aria-label="Choose a promotion" onClick={() => setPromo(null)}>
            <div className="pb-promo-box" onClick={e => e.stopPropagation()}>
              <span className="text-sm font-bold text-amber-100">Promote to</span>
              <span className="flex gap-2">
                {(['q', 'r', 'b', 'n'] as const).map(k => (
                  <button key={k} type="button" aria-label={PIECE_NAME[k]} onClick={() => { onMove({ ...promo, promotion: k }); setPromo(null); setSel(null); }}><img src={chessImg(mine + k)} alt="" /></button>
                ))}
              </span>
            </div>
          </div>
        )}
      </div>
      {seat(you)}
    </div>
  );
}

// ── checkers ─────────────────────────────────────────────────────────────────────
export function CheckersBoard({ state, you, myTurn, names, onMove, rhythm }: BoardProps) {
  const st = JSON.parse(state) as CK.CheckersState;
  const legal = useMemo(() => CK.legalMoves(st), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const landings = useMemo(() => (myTurn ? [...new Set(legal.map(m => m[m.length - 1]))].map(sq => toCell(sq, you)) : []), [legal, myTurn, you]);
  const groove = useGrooveSession(rhythm, landings);
  const [path, setPath] = useState<number[]>([]);
  useEffect(() => { setPath([]); }, [state]);
  const nextSteps = path.length ? legal.filter(m => m.length > path.length && path.every((x, i) => m[i] === x)).map(m => m[path.length]) : [];
  const starts = new Set(legal.map(m => m[0]));
  const codes = useMemo(() => [...st.b].map(checkerCode), [st.b]);
  const last = st.last ?? [];
  const pieces = useTracked(`${st.plies}|${st.b}`, codes, last, sameColour);
  const mustJump = legal.length > 0 && Math.abs(legal[0][0] - legal[0][1]) > 9 && myTurn;
  const seat = (s: number) => {
    const foe = s === 0 ? 'R' : 'B', n = 12 - codes.filter(x => x[0] === foe).length;
    return <SeatBar name={seatName(names, s, you)} sub={s === 0 ? 'Black' : 'Red'} active={st.t === s && legal.length > 0} chip={s === you && mustJump ? 'Must jump' : undefined}
      tray={<span className="ps-tray ps-tray-ck" aria-label={n ? `Captured ${n}` : undefined}>{Array.from({ length: Math.max(0, n) }, (_, i) => <img key={i} src={checkerImg(`${foe}m`)} alt="" />)}</span>} />;
  };
  const tap = (sq: number) => {
    if (!myTurn) return;
    if (path.length && nextSteps.includes(sq)) {
      const np = [...path, sq];
      const exact = legal.filter(m => m.length === np.length && m.every((x, i) => x === np[i]));
      const longer = legal.filter(m => m.length > np.length && np.every((x, i) => m[i] === x));
      if (exact.length && !longer.length) {
        if (groove) groove.judge(toCell(sq, you), Math.abs(np[0] - np[1]) > 9 ? np.length - 1 : 0);
        onMove(np); setPath([]);
      } else { playSfx('tick'); setPath(np); }
      return;
    }
    if (starts.has(sq) && path[0] !== sq) playSfx('tick');
    setPath(starts.has(sq) && path[0] !== sq ? [sq] : []);
  };
  const squares: Sq[] = codes.map((code, cell) => ({
    id: cell, label: `row ${Math.floor(cell / 8) + 1} column ${(cell % 8) + 1}${code ? ` ${code[0] === 'B' ? 'black' : 'red'}${code[1] === 'k' ? ' king' : ''}` : ''}`,
    last: last.includes(cell), live: myTurn && (nextSteps.includes(cell) || starts.has(cell)), sel: path.includes(cell), dot: nextSteps.includes(cell),
  }));
  return (
    <div className={`pb-wrap${inPlace() ? ' pb-placed' : ''}`} style={rhythm ? { '--pb-chrome': '262px' } as React.CSSProperties : undefined}>
      {rhythm && <GrooveHud session={groove} rhythm={rhythm} />}
      {seat(1 - you)}
      <BoardArt lying={inPlace()} kind="checkers" testId="checkers-board" flip={you === 1} squares={squares} pieces={pieces} path={last} turnNo={st.plies} up={path[0]} hints={myTurn && !path.length ? starts : undefined} onTap={tap} img={checkerImg}>
        {groove && !rhythm?.ended && <div className="pointer-events-none absolute inset-0 z-50"><GrooveLayer session={groove} myTurn={myTurn} /></div>}
      </BoardArt>
      {seat(you)}
    </div>
  );
}

// ── dominoes ─────────────────────────────────────────────────────────────────────
export function DominoTable({ state, you, myTurn, names, onMove }: BoardProps) {
  const look = useParlorLook();
  const st = JSON.parse(state) as DM.DominoState & { counts: number[]; boneCount: number };
  const hand = st.hands[you] ?? [];
  const them = 1 - you;
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { setSel(null); }, [state]);
  const playable = (t: string) => DM.playableEnds(st.line, t);
  const anyPlay = hand.some(t => playable(t).length);
  const choose = (t: string) => {
    const ends = playable(t);
    if (!myTurn || !ends.length) return;
    // One double on the table looks the same from both sides, so there is nothing to choose.
    if (ends.length === 1 || st.line.length === 0 || (st.line.length === 1 && st.line[0][0] === st.line[0][1])) { onMove({ play: t, end: ends[0] }); setSel(null); return; }
    playSfx('tick');
    setSel(sel === t ? null : t);
  };

  // The chain grows from its first tile, which stays put at the centre.
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 300 });
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const read = () => setSize(s => (Math.abs(s.w - el.clientWidth) + Math.abs(s.h - el.clientHeight) > 2 ? { w: el.clientWidth, h: el.clientHeight } : s));
    read();
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const keyOf = ([a, b]: readonly [number, number] | number[]) => `${Math.min(a, b)}-${Math.max(a, b)}`;
  const first = useRef(''); const seen = useRef<{ keys: string[]; fresh: string }>({ keys: [], fresh: '' });
  const keys = st.line.map(t => keyOf(t));
  if (keys.length === 1) first.current = keys[0];
  if (keys.join() !== seen.current.keys.join()) seen.current = { keys, fresh: keys.find(k => !seen.current.keys.includes(k)) ?? '' };
  const anchor = keys.includes(first.current) ? keys.indexOf(first.current) : Math.floor(keys.length / 2);
  const { layout, unit } = useMemo(() => fitChain(st.line, anchor, size.w, size.h, inPlace() ? 70 : 56), [state, anchor, size]); // eslint-disable-line react-hooks/exhaustive-deps
  const cx = (layout.minX + layout.maxX) / 2, cy = (layout.minY + layout.maxY) / 2;
  const theirs = st.counts?.[them] ?? 0;

  return (
    <div className="dm-table">
      <SeatBar name={seatName(names, them, you)} sub={`${theirs} tile${theirs === 1 ? '' : 's'} left`} active={st.turn === them && !st.over} chip={`${st.scores[them]} pts`}
        tray={<span className="ps-tray gap-1" aria-hidden="true">{Array.from({ length: Math.min(theirs, 14) }, (_, i) => <span key={i} className={`dm-back${i > 6 ? ' max-sm:hidden' : ''}`} />)}</span>} />
      <FeltTable venue={look.venue} shape="rect" className="w-full">
        <div className="dm-felt">
          <span className="dm-info left-4">Boneyard {st.boneCount ?? 0}</span>
          <span className="dm-info right-4">First to {DM.TARGET}</span>
          <div className="dm-line" ref={area} data-testid="domino-line">
            {!st.line.length && <span className="absolute inset-0 grid place-items-center text-base font-semibold text-amber-50/75">{myTurn ? 'Lead any tile' : 'Waiting for the opening tile…'}</span>}
            {layout.tiles.map(t => {
              const w = (t.upright ? 1 : 2) * unit, h = (t.upright ? 2 : 1) * unit;
              return (
                <span key={t.key} className={`dm-on${t.key === seen.current.fresh ? ' dm-new' : ''}`} style={{ transform: `translate(${((t.x - cx) * unit - w / 2).toFixed(1)}px, ${((t.y - cy) * unit - h / 2).toFixed(1)}px)`, '--from': st.turn === you ? '-80px' : '80px' } as React.CSSProperties}>
                  <DominoTile a={t.a} b={t.b} upright={t.upright} unit={unit - 1} />
                </span>
              );
            })}
          </div>
          {sel && (
            <div className="pt-callout">
              <button type="button" className="pt-gold" onClick={() => { onMove({ play: sel, end: 'L' }); setSel(null); }}>◀ Left end ({st.line[0][0]})</button>
              <button type="button" className="pt-gold" onClick={() => { onMove({ play: sel, end: 'R' }); setSel(null); }}>Right end ({st.line[st.line.length - 1][1]}) ▶</button>
            </div>
          )}
          {myTurn && !anyPlay && (
            <div className="pt-callout">
              {st.boneCount
                ? <button type="button" className="pt-gold" onClick={() => onMove({ draw: true })} data-testid="draw">Draw a tile</button>
                : <button type="button" className="pt-gold" onClick={() => onMove({ pass: true })} data-testid="pass">No play: pass</button>}
            </div>
          )}
        </div>
      </FeltTable>
      <SeatBar name={seatName(names, you, you)} sub={st.lastHand ? `Last hand: ${st.lastHand.winner === null ? 'blocked, even' : `${names[st.lastHand.winner]} +${st.lastHand.points}${st.lastHand.blocked ? ', blocked' : ''}`}` : myTurn ? 'Your move' : 'Waiting'} active={st.turn === you && !st.over} chip={`${st.scores[you]} pts`} />
      <div className="hand-dock hand-dock-sticky">
        <div className="dm-hand" data-testid="domino-hand">
          {hand.map(t => { const [a, b] = DM.tileOf(t); const ok = myTurn && playable(t).length > 0; return <DominoTile key={t} a={a} b={b} upright className={`${sel === t ? 'dm-sel' : ''}${myTurn && !ok ? ' dm-dim' : ''}`} onClick={ok ? () => choose(t) : undefined} />; })}
        </div>
      </div>
      <div className="hand-spacer" aria-hidden="true" style={{ height: 'calc(8rem + env(safe-area-inset-bottom))' }} />
    </div>
  );
}
