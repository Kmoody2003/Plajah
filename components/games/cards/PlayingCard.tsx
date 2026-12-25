// The one playing card for every Plajah card game (Spades, Euchre, Bid Whist, Hearts, Tunk, Hold'em, Blackjack,
// Solitaire, How to Play). Real pip layouts, court-card art, jokers, the equipped deck skin and its tier
// (Standard / Gilded / Living). Keeps the data-card hook the tests and lessons rely on.
import React from 'react';
import StillArt from './StillArt';
import './cards.css';
import CardBack from './CardBack';
import CourtArt, { JokerArt } from './CourtArt';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import type { DeckSkin, SkinTier } from '../../../services/gamerNet/cosmetics/catalog';

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';
const GLYPH: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME: Record<string, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const RANK_NAME: Record<string, string> = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: '10' };

// Classic pip positions in a 100×100 art box: [x, y]. Pips below the middle print upside down, like a real deck.
const L = 26, C = 50, R = 74;
const PIPS: Record<string, [number, number][]> = {
  '2': [[C, 10], [C, 90]],
  '3': [[C, 10], [C, 50], [C, 90]],
  '4': [[L, 10], [R, 10], [L, 90], [R, 90]],
  '5': [[L, 10], [R, 10], [C, 50], [L, 90], [R, 90]],
  '6': [[L, 10], [R, 10], [L, 50], [R, 50], [L, 90], [R, 90]],
  '7': [[L, 10], [R, 10], [C, 30], [L, 50], [R, 50], [L, 90], [R, 90]],
  '8': [[L, 10], [R, 10], [C, 30], [L, 50], [R, 50], [C, 70], [L, 90], [R, 90]],
  '9': [[L, 10], [R, 10], [L, 37], [R, 37], [C, 50], [L, 63], [R, 63], [L, 90], [R, 90]],
  T: [[L, 10], [R, 10], [C, 24], [L, 37], [R, 37], [L, 63], [R, 63], [C, 76], [L, 90], [R, 90]],
};

export interface PlayingCardProps {
  c: string;
  size?: CardSize;
  faceDown?: boolean;
  onClick?(): void;
  dim?: boolean;
  raised?: boolean;
  /** Lesson feedback ring. */
  mark?: 'right' | 'wrong';
  /** Soft highlight (coach suggestion, a card you just received). */
  glow?: boolean;
  /** Override the equipped skin (locker previews). */
  skin?: DeckSkin;
  tier?: SkinTier;
  className?: string;
  title?: string;
  /** Extra attributes for test hooks. */
  testId?: string;
}

/** A printed face never changes, so it is drawn once per card. */
const Face = React.memo(FaceArt);
function FaceArt({ c, size, skinId }: { c: string; size: CardSize; skinId: string }) {
  const joker = c === 'BJ' || c === 'LJ';
  if (joker) {
    return (
      <>
        <span className="pc-corner tl pc-jk">{size === 'xs' ? <b>★</b> : 'JOKER'}</span>
        <span className="pc-art pc-joker"><StillArt id={`${skinId} ${c}`} className="pc-joker-fig"><JokerArt /></StillArt><span className="pc-joker-word">{c === 'BJ' ? 'Big' : 'Little'}</span></span>
        <span className="pc-corner br pc-jk">JOKER</span>
      </>
    );
  }
  const r = c[0], s = c[1], g = GLYPH[s];
  const rank = r === 'T' ? '10' : r;
  const court = r === 'J' || r === 'Q' || r === 'K';
  const pips = size === 'md' || size === 'lg';
  return (
    <>
      <span className="pc-corner tl"><b className={r === 'T' ? 'ten' : undefined}>{rank}</b><i>{g}</i></span>
      {court ? (
        <span className="pc-art pc-court">
          <span className="pc-court-frame">
            {size === 'xs' ? <span className="pc-court-letter">{r}</span> : <StillArt id={`${skinId} ${c}`} className="pc-court-fig" fit="cover"><CourtArt r={r} s={s} /></StillArt>}
          </span>
        </span>
      ) : r === 'A' ? (
        <span className="pc-art pc-ace"><span className="pc-ace-ring" /><span className="pc-ace-suit">{g}</span></span>
      ) : pips ? (
        <span className="pc-art pc-pips">
          {PIPS[r].map(([x, y], i) => <span key={i} className={`pc-pip${y > 50 ? ' flip' : ''}`} style={{ left: `${x}%`, top: `${y}%` }}>{g}</span>)}
        </span>
      ) : (
        <span className="pc-art pc-ace"><span className="pc-ace-suit small">{g}</span></span>
      )}
      <span className="pc-corner br"><b className={r === 'T' ? 'ten' : undefined}>{rank}</b><i>{g}</i></span>
    </>
  );
}

export default function PlayingCard({ c, size = 'md', faceDown, onClick, dim, raised, mark, glow, skin, tier, className = '', title, testId }: PlayingCardProps) {
  const look = useParlorLook();
  const sk = skin ?? look.skin;
  const t = tier ?? (skin ? 1 : look.tier);
  const red = c[1] === 'H' || c[1] === 'D' || c === 'BJ';
  const label = faceDown ? 'Face-down card' : c === 'BJ' ? 'Big joker' : c === 'LJ' ? 'Little joker' : `${RANK_NAME[c[0]] ?? c[0]} of ${SUIT_NAME[c[1]]}`;
  const vars = {
    '--pc-black': sk.ink.black, '--pc-red': sk.ink.red, '--pc-face': sk.ink.face, '--pc-edge': sk.ink.faceEdge, '--pc-accent': sk.ink.accent,
    '--pc-back1': sk.ink.back1, '--pc-back2': sk.ink.back2,
  } as React.CSSProperties;
  const cls = [
    'pc', `pc-${size}`, `pc-skin-${sk.id}`, `pc-court-${sk.court}`, `pc-tier${t}`, sk.dark ? 'pc-dark' : '',
    faceDown ? 'pc-down' : red ? 'pc-red' : 'pc-black', onClick ? 'pc-live' : '', dim ? 'pc-dim' : '', raised ? 'pc-raised' : '',
    mark ? `pc-mark-${mark}` : '', glow ? 'pc-glow' : '', className,
  ].filter(Boolean).join(' ');
  const body = !faceDown ? <Face c={c} size={size} skinId={sk.id} /> : t >= 3 ? <CardBack skin={sk} /> : <StillArt id={`${sk.id} back`} className="pc-backart"><CardBack skin={sk} /></StillArt>;
  const sheen = t >= 2 ? <span className="pc-sheen" aria-hidden="true" /> : null;
  if (onClick) {
    return <button type="button" className={cls} style={vars} onClick={onClick} data-card={faceDown ? undefined : c} aria-label={label} title={title} data-testid={testId}>{body}{sheen}</button>;
  }
  return <div className={cls} style={vars} data-card={faceDown ? undefined : c} role="img" aria-label={label} title={title} data-testid={testId}>{body}{sheen}</div>;
}

/** A small stack of backs with a count — opponents' hands and the stock. */
export function CardStack({ n, size = 'xs', label }: { n: number; size?: CardSize; label?: string }) {
  return (
    <span className="pc-stack" aria-label={label ?? `${n} cards`}>
      <span className="pc-stack-cards">
        {n > 2 && <PlayingCard c="AS" faceDown size={size} className="pc-stack-2" />}
        {n > 1 && <PlayingCard c="AS" faceDown size={size} className="pc-stack-1" />}
        {n > 0 && <PlayingCard c="AS" faceDown size={size} />}
      </span>
      <span className="pc-stack-n">× {n}</span>
    </span>
  );
}
