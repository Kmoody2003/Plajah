// Kings, queens and jacks: drawn double-ended court figures. Robes take the deck's inks and accent, so every skin
// recolours them; each suit is its own family of faces.
import React, { memo } from 'react';

const GLYPH: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const LOOK: Record<string, { skin: string; shade: string; hair: string }> = {
  S: { skin: '#9a6340', shade: '#74452a', hair: '#1c1512' },
  H: { skin: '#eec39c', shade: '#cf9468', hair: '#a2602a' },
  D: { skin: '#d09a68', shade: '#a87245', hair: '#3b2417' },
  C: { skin: '#6d452e', shade: '#4d2e1d', hair: '#14100e' },
};
const INK = '#1a1420';

function Face({ s, brow = 0 }: { s: string; brow?: number }) {
  const l = LOOK[s];
  return (
    <g>
      <path d="M29.6 29 L29.6 35 Q33 38 36.4 35 L36.4 29Z" fill={l.shade} />
      <path d="M25.6 19.5 Q25.3 27.6 29 31 Q33 34.2 37 31 Q40.7 27.6 40.4 19.5 Q39.6 13.6 33 13.6 Q26.4 13.6 25.6 19.5Z" fill={l.skin} />
      <path d="M36.6 15 Q40.2 17 40.4 20.5 Q40.5 27.6 37 31 Q35.4 32.4 33.8 32.6 Q38.4 26 36.6 15Z" fill={l.shade} opacity=".45" />
      <g fill="none" stroke={INK} strokeLinecap="round" strokeWidth=".75">
        <path d={`M27.9 ${20.4 - brow} q1.6 -1.1 3.3 -.2 M34.9 ${20.2 - brow} q1.7 -.9 3.3 .2`} />
        <path d="M33.2 21.6 l-.9 4 q.7 .6 1.6 .3" strokeWidth=".6" />
      </g>
      <path d="M28 22.5 q1.5 -1.3 3.1 0 q-1.6 .9 -3.1 0Z M35 22.5 q1.5 -1.3 3.1 0 q-1.6 .9 -3.1 0Z" fill="#fff" />
      <circle cx="29.7" cy="22.4" r=".72" fill={INK} /><circle cx="36.6" cy="22.4" r=".72" fill={INK} />
      <path d="M30.8 28.4 q1.1 -.7 2.2 -.1 q1.1 -.6 2.2 .1 q-2.2 1.7 -4.4 0Z" fill="#9c2f38" />
    </g>
  );
}

const King = ({ s }: { s: string }) => {
  const h = LOOK[s].hair;
  return (
    <>
      <path d="M24.4 17 Q21 25 22.4 33 L43.6 33 Q45 25 41.6 17Z" fill={h} />
      <Robe />
      {/* ermine collar */}
      <path d="M15 43 Q22 34 28 34 L33 41 L38 34 Q44 34 51 43 L46 47 Q40 41 37 40 L33 46 L29 40 Q26 41 20 47Z" fill="#fbf5e6" stroke={INK} strokeWidth=".5" />
      <path d="M21.4 40.6 l.5 1.6 M26 37.6 l.5 1.6 M40 37.6 l-.5 1.6 M44.6 40.6 l-.5 1.6 M33 42.6 v1.6" stroke={INK} strokeWidth="1" strokeLinecap="round" />
      <Face s={s} brow={.3} />
      <path d="M25.9 23.5 Q25.6 33.5 33 38.6 Q40.4 33.5 40.1 23.5 Q39 27.6 36.4 27.2 Q33 26 29.6 27.2 Q27 27.6 25.9 23.5Z" fill={h} />
      <path d="M31 29.3 q2 1 4 0" stroke="#9c2f38" strokeWidth="1" fill="none" strokeLinecap="round" />
      <path d="M29.6 30 q.6 3 2 5 M33 31 v6 M36.4 30 q-.6 3 -2 5" stroke="#fff" strokeOpacity=".22" strokeWidth=".6" fill="none" />
      {/* crown */}
      <path d="M23.4 16.4 L21.4 5.4 L27.4 9.8 L33 2.8 L38.6 9.8 L44.6 5.4 L42.6 16.4 Q33 13.4 23.4 16.4Z" fill="var(--pc-accent)" stroke={INK} strokeWidth=".6" strokeLinejoin="round" />
      <path d="M23.4 16.4 Q33 13.4 42.6 16.4 L42.2 18.6 Q33 15.8 23.8 18.6Z" fill="currentColor" stroke={INK} strokeWidth=".5" />
      <g fill="#fff6d8" stroke={INK} strokeWidth=".35"><circle cx="21.4" cy="5" r="1.4" /><circle cx="33" cy="2.6" r="1.6" /><circle cx="44.6" cy="5" r="1.4" /></g>
      <path d="M33 8 l1.7 2.4 -1.7 2.4 -1.7 -2.4Z" fill="var(--pc-red)" />
      {/* sword */}
      <g transform="translate(55.5 0)"><path d="M-1.7 30 L-1.7 6 L0 2 L1.7 6 L1.7 30Z" fill="#e8edf2" stroke={INK} strokeWidth=".5" /><path d="M0 5 V30" stroke="#8b97a5" strokeWidth=".5" /><path d="M-5.6 30 h11.2 v2.4 h-11.2Z" fill="var(--pc-accent)" stroke={INK} strokeWidth=".5" /><path d="M-1.3 32.4 h2.6 v8 h-2.6Z" fill="var(--pc-red)" stroke={INK} strokeWidth=".4" /></g>
      <circle cx="55.3" cy="37.6" r="3.2" fill={LOOK[s].skin} stroke={INK} strokeWidth=".5" />
    </>
  );
};

const Queen = ({ s }: { s: string }) => {
  const h = LOOK[s].hair;
  return (
    <>
      <path d="M33 9.6 Q22 10 21.4 21 Q21 31 17.6 38 Q25 41 28 36 L38 36 Q41 41 48.4 38 Q45 31 44.6 21 Q44 10 33 9.6Z" fill={h} />
      <Robe />
      <path d="M22 41 Q27 36 29.4 33.6 L33 45 L36.6 33.6 Q39 36 44 41 L38 50 L28 50Z" fill={LOOK[s].skin} />
      <path d="M22 41 Q27 45 33 46 Q39 45 44 41 L42.6 50 L23.4 50Z" fill="currentColor" stroke="var(--pc-accent)" strokeWidth=".9" />
      <Face s={s} brow={.8} />
      <path d="M25.6 21 Q26 14.6 33 14.2 Q40 14.6 40.4 21 Q38.8 16.6 33 16.8 Q27.2 16.6 25.6 21Z" fill={h} />
      <g fill="#fff6e4" stroke={INK} strokeWidth=".3">{[[27.6, 36.8], [30, 39], [33, 39.8], [36, 39], [38.4, 36.8]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.15" />)}</g>
      <circle cx="25" cy="27.4" r="1.1" fill="var(--pc-accent)" /><circle cx="41" cy="27.4" r="1.1" fill="var(--pc-accent)" />
      {/* tiara */}
      <path d="M23.6 14.6 Q25 8 28 9.8 Q29.4 4.6 33 3 Q36.6 4.6 38 9.8 Q41 8 42.4 14.6 Q33 9.6 23.6 14.6Z" fill="var(--pc-accent)" stroke={INK} strokeWidth=".6" strokeLinejoin="round" />
      <circle cx="33" cy="8" r="1.7" fill="var(--pc-red)" stroke={INK} strokeWidth=".3" /><circle cx="28.2" cy="10.4" r=".9" fill="#fff6d8" /><circle cx="37.8" cy="10.4" r=".9" fill="#fff6d8" />
      {/* rose */}
      <g transform="translate(9.6 0)"><path d="M0 24 Q1.6 32 .6 41" stroke="#3f7a4c" strokeWidth="1.2" fill="none" /><path d="M.8 31 q4.6 -3 5.4 -.2 q-2.6 2.4 -5.4 .2Z M.8 35 q-4.6 -2.6 -5.2 .2 q2.6 2.2 5.2 -.2Z" fill="#3f7a4c" />
        <circle cx="0" cy="20.4" r="5" fill="var(--pc-red)" stroke={INK} strokeWidth=".5" /><path d="M-3 20 q3 -4 6 0 M-2 22 q2.4 -3 4.2 .4 M-1 18.6 q1.4 -1 2.4 .4" stroke="#fff" strokeOpacity=".65" strokeWidth=".7" fill="none" /></g>
      <circle cx="10.4" cy="39.6" r="3" fill={LOOK[s].skin} stroke={INK} strokeWidth=".5" />
    </>
  );
};

const Jack = ({ s }: { s: string }) => {
  const h = LOOK[s].hair;
  return (
    <>
      <path d="M23.8 15 Q20.4 22 22.6 30.4 Q25 33 27.6 30 L38.4 30 Q41 33 43.4 30.4 Q45.6 22 42.2 15Z" fill={h} />
      <Robe slashed />
      <path d="M23 40 Q28 34 33 36 Q38 34 43 40 L39 44 L33 40 L27 44Z" fill="#fbf5e6" stroke={INK} strokeWidth=".5" />
      <Face s={s} brow={.5} />
      <path d="M25.6 21.4 Q26 15 33 15 Q40 15 40.4 21.4 Q36 17.6 31 18.2 Q27.4 18.6 25.6 21.4Z" fill={h} />
      {/* cap and feather */}
      <path d="M40 9.6 Q49 1.6 57.6 5.2 Q52.6 6 51.2 8.6 Q48.6 13.4 41.6 13.6Z" fill="var(--pc-accent)" stroke={INK} strokeWidth=".5" /><path d="M41.6 12 Q48 9 54.6 5.6" stroke={INK} strokeWidth=".45" fill="none" />
      <path d="M21.6 15 Q20.6 6 32 5.2 Q43.6 5.4 44.2 14.2 Q33 10.8 21.6 15Z" fill="currentColor" stroke={INK} strokeWidth=".6" />
      <path d="M20.8 15.6 Q33 10.2 45 14.6 L44.4 17.6 Q33 13.6 21.6 18.4Z" fill="var(--pc-accent)" stroke={INK} strokeWidth=".5" />
      {/* halberd */}
      <g transform="translate(9 0)"><path d="M-.9 4 h1.8 V50 h-1.8Z" fill="#8a5a34" stroke={INK} strokeWidth=".4" /><path d="M0 0 L2.2 7 L0 10 L-2.2 7Z" fill="#e8edf2" stroke={INK} strokeWidth=".5" /><path d="M.9 10 Q7.6 9.4 7.4 16.4 Q7.4 21 .9 20Z M-.9 12.4 L-5 15 L-.9 17.6Z" fill="#dfe6ec" stroke={INK} strokeWidth=".5" /></g>
      <circle cx="9.2" cy="37.4" r="3.1" fill={LOOK[s].skin} stroke={INK} strokeWidth=".5" />
    </>
  );
};

/** Shoulders and sleeves: the deck's suit ink, banded in the accent. */
function Robe({ slashed }: { slashed?: boolean }) {
  return (
    <g>
      <path d="M3 50 Q5 39 17 37 L28 33.6 L38 33.6 L49 37 Q61 39 63 50Z" fill="currentColor" stroke={INK} strokeWidth=".6" />
      <path d="M26 50 L28.6 36 L33 46 L37.4 36 L40 50Z" fill="var(--pc-accent)" />
      {slashed
        ? <path d="M9 42.6 l2 7.4 M14.6 39.4 l2.4 10.6 M20 38 l1.6 12 M57 42.6 l-2 7.4 M51.4 39.4 l-2.4 10.6 M46 38 l-1.6 12" stroke="var(--pc-accent)" strokeWidth="1.5" strokeLinecap="round" />
        : <g fill="none" stroke="var(--pc-accent)" strokeWidth="1"><path d="M6 45 Q12 41 20 41.6 M46 41.6 Q54 41 60 45" /><path d="M4.4 49 Q12 44.4 22 45.4 M44 45.4 Q54 44.4 61.6 49" strokeDasharray="1.8 1.6" /></g>}
    </g>
  );
}

const FIGURE = { K: King, Q: Queen, J: Jack } as Record<string, (p: { s: string }) => React.ReactElement>;

const CourtArt = memo(function CourtArt({ r, s }: { r: string; s: string }) {
  const Fig = FIGURE[r];
  // A nested <svg> clips its half without needing ids that would clash between cards.
  const halfFig = (
    <svg x="0" y="0" width="66" height="50" viewBox="0 0 66 50">
      <Fig s={s} />
      <text x={r === 'K' ? 7.4 : 58.4} y="12.6" textAnchor="middle" fontSize="12.5" fill="currentColor" fontFamily="system-ui, sans-serif">{GLYPH[s]}</text>
    </svg>
  );
  return (
    <svg className="pc-court-fig" viewBox="0 0 66 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {halfFig}
      <g transform="rotate(180 33 50)">{halfFig}</g>
      <path d="M0 50 H66" stroke="var(--pc-accent)" strokeWidth="1.3" />
    </svg>
  );
});
/** The jester. The big joker wears the deck's red, the little one its black. */
export const JokerArt = memo(function JokerArt() {
  const band = 'var(--pc-accent)';
  return (
    <svg className="pc-joker-fig" viewBox="0 0 66 78" aria-hidden="true">
      <path d="M8 78 Q10 58 24 54 L42 54 Q56 58 58 78Z" fill="currentColor" stroke={INK} strokeWidth=".7" />
      <path d="M33 78 V56 M20 78 L25 57 M46 78 L41 57" stroke={band} strokeWidth="2.4" />
      <path d="M13 58 L20 53 L24 60 L29 53 L33 61 L37 53 L42 60 L46 53 L53 58 L46 64 L40 62 L33 68 L26 62 L20 64Z" fill="#fbf5e6" stroke={INK} strokeWidth=".6" />
      <g transform="translate(-3.4 13) scale(1.1)"><Face s="D" brow={1.1} /><path d="M28.6 28.2 q4.4 4.2 8.8 0" stroke="#9c2f38" strokeWidth="1.1" fill="none" strokeLinecap="round" /></g>
      <path d="M24 32 Q20 14 6 17 Q2 18 3.4 25 Q12 21 17 34 Q20 38 25 35Z" fill="currentColor" stroke={INK} strokeWidth=".7" />
      <path d="M42 32 Q46 14 60 17 Q64 18 62.6 25 Q54 21 49 34 Q46 38 41 35Z" fill={band} stroke={INK} strokeWidth=".7" />
      <path d="M23.4 35 Q22 14 33 3 Q44 14 42.6 35 Q33 28 23.4 35Z" fill="#fbf5e6" stroke={INK} strokeWidth=".7" />
      <path d="M33 3 Q44 14 42.6 35 Q38 31.4 33 31Z" fill="currentColor" /><path d="M22.6 35.6 Q33 27.4 43.4 35.6 L42.8 38.6 Q33 31.6 23.2 38.6Z" fill={band} stroke={INK} strokeWidth=".5" />
      <g fill={band} stroke={INK} strokeWidth=".5"><circle cx="3.6" cy="26.4" r="3" /><circle cx="62.4" cy="26.4" r="3" /><circle cx="33" cy="3.4" r="3" /><circle cx="13" cy="59" r="2" /><circle cx="53" cy="59" r="2" /></g>
    </svg>
  );
});
export default CourtArt;
