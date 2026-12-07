// EnergyCurve: a journey's shape, drawn. The magenta line is the target curve; each dot is a song,
// lilac for Plajah Chora artists and cyan for Audius, so the mix reads at a glance.
import React from 'react';
import { curveAt, type JourneyShape, type JourneyCandidate } from '../../services/chora/journeyShape';

export const PLAJAH_DOT = '#D0BCFF';
export const AUDIUS_DOT = '#00DAF3';

interface Props {
  shape: JourneyShape;
  items?: JourneyCandidate[];
  /** Number of dots when no items are given (preview of a shape). */
  count?: number;
  base?: number;
  /** Drawing aspect: width / height. The curve scales with its container's width. */
  aspect?: number;
  labels?: boolean;
  className?: string;
}

const EnergyCurve: React.FC<Props> = ({ shape, items, count = 12, base = 0.5, aspect = 8, labels = true, className }) => {
  const W = 800, H = Math.round(W / aspect), pad = 12, floor = H - 8;
  const y = (e: number) => floor - Math.max(0, Math.min(1, e)) * (floor - pad);
  const n = items?.length || count;
  const pts = Array.from({ length: 60 }, (_, i) => {
    const t = i / 59;
    return `${(t * W).toFixed(1)},${y(curveAt(shape, t, base)).toFixed(1)}`;
  });
  const label = items
    ? `Energy curve: ${items.filter(i => i.native).length} Plajah Chora and ${items.filter(i => !i.native).length} Audius songs`
    : `Energy curve preview: ${shape}`;
  return (
    <div className={className}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={label}>
        <line x1="0" y1={floor} x2={W} y2={floor} stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        <polyline points={pts.join(' ')} fill="none" stroke="#D40055" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {Array.from({ length: n }, (_, i) => {
          const t = n === 1 ? 0 : i / (n - 1);
          const it = items?.[i];
          const e = it?.energy ?? curveAt(shape, t, base);
          return <circle key={i} cx={t * (W - 24) + 12} cy={y(e)} r="7" fill={it ? (it.native ? PLAJAH_DOT : AUDIUS_DOT) : 'rgba(255,255,255,0.35)'} />;
        })}
      </svg>
      {labels && (
        <div className="flex justify-between text-[11px] text-white/55 mt-1" aria-hidden="true">
          <span>Warm up</span><span>Peak</span><span>Land</span>
        </div>
      )}
    </div>
  );
};

export default EnergyCurve;
