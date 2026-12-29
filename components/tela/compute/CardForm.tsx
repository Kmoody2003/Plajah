// The form over a template cell: its formula and the numbers you can change. Changing one rewrites that line of the cell.
import React, { useEffect, useState } from 'react';
import Katex from '../../labs/Katex';
import type { Card, Input } from '../../../services/compute/controls';

// Ranges that cover several powers of ten move by powers, so small values stay reachable.
const wide = (i: Extract<Input, { kind: 'number' }>) => i.min > 0 && i.max / i.min > 500;
const toBar = (i: Extract<Input, { kind: 'number' }>, v: number) => (wide(i) ? Math.log(Math.max(i.min, Math.min(i.max, v)) / i.min) / Math.log(i.max / i.min) * 1000 : v);
const fromBar = (i: Extract<Input, { kind: 'number' }>, b: number) => (wide(i) ? Number((i.min * (i.max / i.min) ** (b / 1000)).toPrecision(3)) : Number(b.toPrecision(12)));
/** Holds what is being typed, and passes it on once it can be read. */
const Typed: React.FC<{ id: string; value: string; label: string; readOnly?: boolean; long?: boolean; onValue: (v: string) => void }> = ({ id, value, label, readOnly, long, onValue }) => {
  const [t, setT] = useState(value); useEffect(() => { setT(value); }, [value]);
  return <input id={id} aria-label={label} className={long ? 'cx-field cx-long' : 'cx-field'} inputMode={long ? 'text' : 'decimal'} value={t} readOnly={readOnly} onChange={e => { setT(e.target.value); onValue(e.target.value); }} onBlur={() => setT(value)} onPointerDown={e => e.stopPropagation()} />;
};
export const CardForm: React.FC<{ card: Card; cell: string; readOnly?: boolean; onSet: (i: Input, v: string) => void }> = ({ card, cell, readOnly, onSet }) => <div className="cx-card">
  {card.title && <h3>{card.title}</h3>}
  {card.tex && <div className="cx-tex"><Katex latex={card.tex} /></div>}
  <div className="cx-inputs">{card.inputs.map(i => { const id = `${cell}-${i.name}`; return <div key={i.name} className={`cx-input${i.kind === 'list' || i.kind === 'text' ? ' cx-whole' : ''}`}>
    <label htmlFor={id}>{i.label}{i.kind === 'list' && i.unit ? <span>, {i.unit}</span> : null}</label>
    {i.kind === 'choice' ? <select id={id} className="cx-field cx-long" value={i.value} disabled={readOnly} onChange={e => onSet(i, e.target.value)}>{i.options.map(o => <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}</select>
      : i.kind === 'number' ? <><span className="cx-num-row"><Typed id={id} label={`${i.label}${i.unit ? `, ${i.unit}` : ''}`} value={String(i.value)} readOnly={readOnly} onValue={v => onSet(i, v)} />{i.unit && <span>{i.unit}</span>}</span>
        {!readOnly && <input type="range" aria-label={`${i.label} slider`} aria-valuetext={`${i.value} ${i.unit}`} min={wide(i) ? 0 : i.min} max={wide(i) ? 1000 : i.max} step={wide(i) ? 1 : i.step} value={toBar(i, i.value)} onChange={e => onSet(i, String(fromBar(i, Number(e.target.value))))} onPointerDown={e => e.stopPropagation()} />}</>
      : <Typed id={id} label={i.label} long value={i.value} readOnly={readOnly} onValue={v => onSet(i, v)} />}
  </div>; })}</div>
</div>;
