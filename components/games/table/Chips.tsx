// Play chips drawn in CSS: a single chip and a little stack that grows with the amount. Never real money.
import React from 'react';
import './parlor.css';

const DENOM: [number, string][] = [[500, 'violet'], [100, 'black'], [25, 'green'], [5, 'red'], [1, 'white']];

export const Chip = ({ kind = 'red', className = '' }: { kind?: string; className?: string }) => <span className={`ch ch-${kind} ${className}`} aria-hidden="true" />;

export function ChipStack({ n, label }: { n: number; label?: string }) {
  const kinds: string[] = [];
  let left = Math.round(n);
  for (const [v, k] of DENOM) while (left >= v && kinds.length < 7) { kinds.push(k); left -= v; }
  return (
    <span className="ch-pile">
      <span className="ch-stack" style={{ height: 20 + kinds.length * 4 }}>{kinds.map((k, i) => <span key={i} style={{ bottom: i * 4 }}><Chip kind={k} /></span>)}</span>
      <b>{label ? <small>{label} </small> : null}{n.toLocaleString()}</b>
    </span>
  );
}
