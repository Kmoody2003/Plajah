// Card-back artwork for each deck skin. Pure SVG at 50×70 so it stays crisp at any size and costs nothing to
// render. Colours come from the skin; tier 3 ("Living") animates through CSS classes in cards.css.
import React from 'react';
import type { DeckSkin } from '../../../services/gamerNet/cosmetics/catalog';

const uid = (() => { let n = 0; return () => `cb${++n}`; })();

export default React.memo(CardBack);
function CardBack({ skin }: { skin: DeckSkin }) {
  const id = React.useMemo(uid, []);
  const { back1: a, back2: b, accent: g } = skin.ink;
  const frame = <rect x="3" y="3" width="44" height="64" rx="3.2" fill="none" stroke={g} strokeOpacity=".75" strokeWidth=".7" />;
  let art: React.ReactNode;
  switch (skin.back) {
    case 'deco':
      art = (<>
        <defs><radialGradient id={`${id}f`} cx="50%" cy="100%" r="90%"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient></defs>
        <rect width="50" height="70" fill={`url(#${id}f)`} />
        <g className="pcb-rays" stroke={g} strokeWidth=".45" strokeOpacity=".8">
          {Array.from({ length: 19 }, (_, i) => { const t = (Math.PI * (i + 1)) / 20; return <line key={i} x1="25" y1="62" x2={25 - Math.cos(t) * 40} y2={62 - Math.sin(t) * 40} />; })}
        </g>
        {[10, 16, 22].map(r => <path key={r} d={`M${25 - r} 62 A${r} ${r} 0 0 1 ${25 + r} 62`} fill="none" stroke={g} strokeWidth=".6" />)}
        <path d="M25 8 L31 14 L25 20 L19 14Z" fill={g} opacity=".9" />
        <rect x="5.5" y="5.5" width="39" height="59" rx="1.5" fill="none" stroke={g} strokeOpacity=".5" strokeWidth=".4" strokeDasharray="1.4 .8" />
        {frame}
      </>);
      break;
    case 'ink':
      art = (<>
        <defs>
          <radialGradient id={`${id}w`} cx="35%" cy="30%" r="80%"><stop offset="0" stopColor="#6b6b6b" stopOpacity=".55" /><stop offset=".55" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>
          <filter id={`${id}r`}><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .18 0" /><feComposite in2="SourceGraphic" operator="in" /></filter>
        </defs>
        <rect width="50" height="70" fill={`url(#${id}w)`} />
        <rect width="50" height="70" fill="#fff" filter={`url(#${id}r)`} />
        <path className="pcb-brush" d="M6 48 C14 40, 22 52, 30 44 S 42 36, 46 40" stroke="#d9d4c7" strokeOpacity=".55" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M8 22 C16 18, 20 26, 28 22" stroke="#d9d4c7" strokeOpacity=".25" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <rect x="31" y="52" width="10" height="10" rx="1" fill={skin.ink.red} />
        <text x="36" y="59.6" textAnchor="middle" fontSize="7" fontFamily="Georgia, serif" fontWeight="700" fill="#f3eee2">P</text>
      </>);
      break;
    case 'rose':
      art = (<>
        <rect width="50" height="70" fill={b} />
        <g className="pcb-rose" transform="translate(25 35)">
          {Array.from({ length: 12 }, (_, i) => (
            <g key={i} transform={`rotate(${i * 30})`}>
              <path d="M0 -6 Q5 -13 0 -20 Q-5 -13 0 -6Z" fill={['#c0263d', '#2f62d0', '#e0a526', '#2f8f5b'][i % 4]} fillOpacity=".85" stroke={g} strokeWidth=".35" />
              <circle cy="-23" r="2.2" fill={['#6a3fc9', '#c0263d', '#2f62d0'][i % 3]} fillOpacity=".8" stroke="#d8c78a" strokeWidth=".3" />
            </g>
          ))}
          <circle r="5.5" fill="#e0a526" fillOpacity=".9" stroke="#d8c78a" strokeWidth=".5" />
          <circle r="2.4" fill="#c0263d" />
          <circle r="24.5" fill="none" stroke="#d8c78a" strokeWidth=".6" />
        </g>
        <rect width="50" height="70" fill="none" stroke="#d8c78a" strokeWidth="3" strokeOpacity=".35" />
        {frame}
      </>);
      break;
    case 'chrome':
      art = (<>
        <defs>
          <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5d6670" /><stop offset=".35" stopColor="#d9dee3" /><stop offset=".5" stopColor="#7a838c" /><stop offset=".7" stopColor="#c9cfd5" /><stop offset="1" stopColor="#3b4249" /></linearGradient>
          <pattern id={`${id}b`} width="1.2" height="70" patternUnits="userSpaceOnUse"><rect width=".6" height="70" fill="#fff" opacity=".06" /></pattern>
        </defs>
        <rect width="50" height="70" fill={a} />
        <rect x="6" y="6" width="38" height="58" rx="4" fill={`url(#${id}m)`} />
        <rect x="6" y="6" width="38" height="58" rx="4" fill={`url(#${id}b)`} />
        {Array.from({ length: 7 }, (_, i) => <rect key={i} x="10" y={22 + i * 3.6} width="30" height="1.6" rx=".8" fill={b} opacity=".85" />)}
        <path d="M6 14 H44 M6 56 H44" stroke={skin.ink.red} strokeWidth=".8" />
        <circle className="pcb-glint" cx="14" cy="11" r="1.4" fill="#fff" />
      </>);
      break;
    case 'botanica':
      art = (<>
        <rect width="50" height="70" fill={a} />
        <rect x="4" y="4" width="42" height="62" rx="2" fill={b} fillOpacity=".55" />
        {[-1, 1].map(s => (
          <g key={s} transform={`translate(25 35) scale(${s} 1)`} stroke="#d9c98f" strokeWidth=".45" fill="none" strokeOpacity=".85">
            <path d="M0 26 C2 12, 4 -4, 0 -26" />
            {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${0.6 + i * 0.25} ${20 - i * 5} q 9 -2 12 -${7 - i * 0.4}`} />)}
          </g>
        ))}
        <circle cx="25" cy="35" r="3" fill={skin.ink.red} fillOpacity=".85" />
        {frame}
      </>);
      break;
    case 'neon':
      art = (<>
        <rect width="50" height="70" fill={b} />
        <g stroke="#ff3fae" strokeOpacity=".5" strokeWidth=".35">{Array.from({ length: 9 }, (_, i) => <line key={i} x1="25" y1="34" x2={-20 + i * 11.25} y2="70" />)}</g>
        <g className="pcb-grid" stroke="#5ff3ff" strokeOpacity=".45" strokeWidth=".3">{Array.from({ length: 6 }, (_, i) => <line key={i} x1="0" x2="50" y1={38 + i * i * 1.1 + i * 1.5} y2={38 + i * i * 1.1 + i * 1.5} />)}</g>
        <circle cx="25" cy="24" r="10" fill="none" stroke="#ff3fae" strokeWidth="1" className="pcb-neon" />
        <circle cx="25" cy="24" r="10" fill="#ff3fae" fillOpacity=".08" />
        <rect x="3" y="3" width="44" height="64" rx="3.2" fill="none" stroke="#5ff3ff" strokeWidth=".7" className="pcb-neon" />
      </>);
      break;
    case 'aurora':
      art = (<>
        <defs><linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2b1b6b" /><stop offset=".3" stopColor="#1f7a8c" /><stop offset=".55" stopColor="#7d3cc8" /><stop offset=".8" stopColor="#13406b" /><stop offset="1" stopColor="#3d1466" />
        </linearGradient></defs>
        <rect width="50" height="70" fill={`url(#${id}a)`} className="pcb-aurora" />
        {[0, 1, 2].map(i => <path key={i} className="pcb-wave" d={`M-5 ${22 + i * 12} C10 ${14 + i * 12}, 25 ${30 + i * 12}, 55 ${18 + i * 12}`} stroke={['#7ef9d1', '#b388ff', '#7fd4ff'][i]} strokeOpacity=".55" strokeWidth="1.2" fill="none" />)}
        <path d="M25 26 l2.2 6.8 7.1 0 -5.8 4.2 2.2 6.8 -5.7 -4.2 -5.7 4.2 2.2 -6.8 -5.8 -4.2 7.1 0z" fill="#fff" fillOpacity=".85" />
        {frame}
      </>);
      break;
    default:
      art = (<>
        <defs>
          <radialGradient id={`${id}p`} cx="50%" cy="45%" r="75%"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></radialGradient>
          <pattern id={`${id}l`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0 H5 M0 0 V5" stroke={g} strokeOpacity=".22" strokeWidth=".35" /></pattern>
        </defs>
        <rect width="50" height="70" fill={`url(#${id}p)`} />
        <rect x="6" y="6" width="38" height="58" rx="2" fill={`url(#${id}l)`} />
        <ellipse cx="25" cy="35" rx="9" ry="12" fill={b} stroke={g} strokeWidth=".7" />
        <text x="25" y="39.5" textAnchor="middle" fontSize="12" fontFamily="Georgia, 'Times New Roman', serif" fontStyle="italic" fill={g}>P</text>
        {frame}
        <rect x="5" y="5" width="40" height="60" rx="2.4" fill="none" stroke={g} strokeOpacity=".4" strokeWidth=".35" />
      </>);
  }
  return <svg className="pc-backart" viewBox="0 0 50 70" preserveAspectRatio="none" aria-hidden="true">{art}</svg>;
}
