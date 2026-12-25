// How a board, a piece and a domino look, shared by the live tables and the How to Play lessons. The art is
// pre-rendered (scripts/parlor-art): one board image, one sprite per piece, a domino atlas.
import React, { useLayoutEffect, useRef, useState } from 'react';
import type { TrackedPiece } from '../../../playkit/tabletop/pieceMotion';
import { fitTilt } from '../../../playkit/tabletop/tableTilt';
import './parlor.css';

const ART = '/games/parlor/art';
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export interface Sq { id: string | number; label: string; last?: boolean; live?: boolean; sel?: boolean; check?: boolean; dot?: boolean; take?: boolean; /** Lesson feedback. */ mark?: 'glow' | 'right' | 'wrong' }

// the board's art was drawn from a chair, so its squares are 0.82 as tall as they are wide: lying on a table it is stretched back to a true square and tilted for real
const LIE = { aspect: 0.965, edge: 0.05, stand: 0.075 };
/** The space a board lies in, on the table of a place (the train, a club booth): it gives the board its size, its tilt and its perspective. */
function LyingBoard({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [fit, setFit] = useState<React.CSSProperties>({});
  useLayoutEffect(() => {
    const el = ref.current!, read = () => {
      const f = fitTilt({ width: el.clientWidth, height: el.clientHeight, ...LIE });
      el.style.perspective = `${f.perspective}px`; el.style.perspectiveOrigin = `50% ${f.eye}px`; setFit({ '--s': `${f.size}px`, '--tilt': `${f.tilt}deg` } as React.CSSProperties);
    };
    read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect();
  }, []);
  return <div className="pb-stage" ref={ref} style={fit}>{children}</div>;
}

/** The shared board: art, 64 tappable squares, and the pieces standing on it. `flip` seats you on the far side. */
export function BoardArt({ kind, testId, flip, squares, pieces, path, turnNo, up, hints, onTap, img, coords, children, lying }: {
  kind: 'chess' | 'checkers'; testId: string; flip: boolean; squares: Sq[]; pieces: TrackedPiece[]; path: number[]; turnNo: number;
  up?: number; hints?: Set<number>; onTap?(cell: number): void; img(code: string): string; coords?: boolean; children?: React.ReactNode;
  /** it lies on the table of a place, in perspective, with the pieces standing on it */ lying?: boolean;
}) {
  const show = (cell: number) => (flip ? 63 - cell : cell);
  const at = (cell: number) => { const d = show(cell); return `translate(${(d % 8) * 100}%, ${Math.floor(d / 8) * 100}%)`; };
  const layer = useRef<HTMLDivElement>(null);
  const to = path[path.length - 1];
  // A multi-jump follows its real path over the board instead of cutting the corner.
  useLayoutEffect(() => {
    if (path.length < 3 || calm()) return;
    const el = layer.current?.querySelector<HTMLElement>(`[data-cell="${to}"]:not(.pb-gone)`);
    el?.animate?.(path.map(c => ({ transform: at(c) })), { duration: 260 * (path.length - 1), easing: 'ease-in-out' });
  }, [turnNo]); // eslint-disable-line react-hooks/exhaustive-deps
  // A standing piece hides part of the square behind it. A tap on the piece is a tap on the piece, unless the square behind is somewhere the picked-up piece can go.
  const tapPiece = (e: React.MouseEvent, cell: number) => {
    const under = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.classList.contains('pb-sq')), behind = under ? squares.findIndex(s => String(s.id) === (under as HTMLElement).dataset.sq) : -1;
    onTap?.(behind >= 0 && (squares[behind].dot || squares[behind].take) && !squares[cell].take ? behind : cell);
  };
  const board = (
    <div className={`pb${lying ? ' pb-lying' : ''}`} style={lying ? undefined : { containerType: 'inline-size' }}>
      {lying && <><span className="pb-shade" /><span className="pb-front" /></>}
      <img className="pb-img" src={`${ART}/board-${kind}.webp`} alt="" draggable={false} />
      {coords && Array.from({ length: 8 }, (_, i) => (
        <React.Fragment key={i}>
          <span className="pb-coord" style={{ left: `${8.93 + (i + 0.5) * (82.14 / 8)}%`, top: '91.2%' }}>{(flip ? 'hgfedcba' : 'abcdefgh')[i]}</span>
          <span className="pb-coord" style={{ left: '5.6%', top: `${10.06 + (i + 0.5) * (77.83 / 8)}%` }}>{flip ? i + 1 : 8 - i}</span>
        </React.Fragment>
      ))}
      <div className="pb-area">
        <div className="pb-grid" data-testid={testId}>
          {squares.map((_, d) => {
            const cell = show(d), s = squares[cell];
            return (
              <button key={s.id} type="button" data-sq={s.id} data-last={s.last ? '1' : undefined} aria-label={s.label} onClick={() => onTap?.(cell)} disabled={!onTap}
                className={`pb-sq${s.live ? ' pb-live' : ''}${s.sel ? ' pb-sel' : ''}${s.check ? ' pb-check' : ''}${s.mark ? ` pb-${s.mark}` : ''}`}>
                {s.dot && <span className="pb-dot" />}
                {s.take && <span className="pb-take" />}
                {hints?.has(cell) && !s.sel && <span className="pb-hint" />}
              </button>
            );
          })}
        </div>
        <div ref={layer} className={`pb-pieces pb-${kind}`} aria-hidden="true">
          {pieces.map(p => {
            const moved = !p.gone && p.cell === to && path.length > 1;
            return (
              <span key={p.id} data-cell={p.cell} style={{ transform: at(p.cell), zIndex: Math.floor(show(p.cell) / 8) * 2 + (p.gone ? 0 : 1) }}
                className={`pb-pc${p.gone ? ' pb-gone' : ''}${moved ? ` pb-moved${turnNo % 2 ? ' pb-alt' : ''}` : ''}${up === p.cell ? ' pb-up' : ''}`}>
                {lying
                  ? <span className="pb-bill"><span className="pb-hop"><img data-piece="" src={img(p.code)} alt="" draggable={false} /></span>{onTap && !p.gone && <span className="pb-body" onClick={e => tapPiece(e, p.cell)} />}</span>
                  : <span className="pb-hop"><img data-piece="" src={img(p.code)} alt="" draggable={false} /></span>}
              </span>
            );
          })}
        </div>
        {children}
      </div>
    </div>
  );
  return lying ? <LyingBoard>{board}</LyingBoard> : board;
}

export const chessImg = (code: string) => `${ART}/chess-${code}.webp`;
export const checkerImg = (code: string) => `${ART}/checker-${code}.webp`;
/** Rules letter ('b' man, 'B' king, 'r', 'R', '.') to sprite name. */
export const checkerCode = (ch: string) => (ch === '.' ? '' : `${ch.toUpperCase()}${ch === ch.toUpperCase() ? 'k' : 'm'}`);

const half = (n: number, row: number): React.CSSProperties => ({ backgroundPosition: `${(n / 6) * 100}% ${(row / 3) * 100}%` });

/** One tile. Upright: `a` on top. Lying down: `a` on the left. */
export function DominoTile({ a, b, upright, unit, onClick, className = '' }: { a: number; b: number; upright?: boolean; unit?: number; onClick?(): void; className?: string }) {
  const props = {
    className: `dm${upright ? ' dm-v' : ''} ${className}`, 'data-tile': `${Math.min(a, b)}-${Math.max(a, b)}`, 'data-piece': '', 'aria-label': `${a}-${b} domino`,
    style: unit ? { '--u': `${unit}px` } as React.CSSProperties : undefined,
  };
  const body = <><span className="dm-half" style={half(a, upright ? 0 : 2)} /><span className="dm-half" style={half(b, upright ? 1 : 3)} /></>;
  return onClick ? <button type="button" data-ok="" onClick={onClick} {...props}>{body}</button> : <span role="img" {...props}>{body}</span>;
}
