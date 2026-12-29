// The front of Museion. A pioneer takes the stage every nine seconds, until you take over.
import React, { useEffect, useMemo, useState } from 'react';
import { SHOWCASE, FIELD, FIELDS } from '../../../data/museion/fields';
import { SCIENCE_DISCIPLINES } from '../../../data/scienceDisciplines';
import { writingsOf, type Writing } from '../../../data/museion/pioneerWritings';
import type { MuseumFigure } from '../../MuseumHall';
import { describe } from './PioneerReader';
import { LINE_ART } from './lineArt';

export const PIONEERS = SHOWCASE.flatMap(s => { const figure = SCIENCE_DISCIPLINES[s.field]?.figures.find(f => f.wikiSlug === s.wikiSlug); return figure ? [{ ...s, figure }] : []; });
const EVERY = 9000;

export const PioneerShowcase: React.FC<{
  field: string; onField: (id: string) => void; onSim: (field: string, sim: string) => void;
  onFigure: (f: MuseumFigure, field: string) => void; onRead: (w: Writing, author: string) => void; onStudio: () => void; paused?: boolean;
}> = ({ field, onField, onSim, onFigure, onRead, onStudio, paused }) => {
  const [i, setI] = useState(() => Math.floor(Date.now() / 86_400_000) % PIONEERS.length); // a different person opens each day
  const [turning, setTurning] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  // A field nobody on stage works in shows the field itself. '' = follow the pioneer.
  const w = PIONEERS[i], alone = !!field && field !== w.field, f = FIELD[alone ? field : w.field], works = useMemo(() => writingsOf(w.wikiSlug), [w]);
  useEffect(() => {
    if (!turning || paused) return;
    const t = setInterval(() => { if (!document.hidden) setI(x => (x + 1) % PIONEERS.length); }, EVERY);
    return () => clearInterval(t);
  }, [turning, paused]);
  const show = (n: number) => { setTurning(false); onField(''); setI((n + PIONEERS.length) % PIONEERS.length); };
  const choose = (id: string) => { setTurning(false); const n = PIONEERS.findIndex(p => p.field === id); if (n >= 0) setI(n); onField(id); };
  const art = LINE_ART[w.wikiSlug];
  return <section className="mu-band mu-hero" style={{ background: f.color }} aria-label="Pioneers and fields" onFocusCapture={e => { if ((e.target as HTMLElement).matches(':focus-visible')) setTurning(false); }}>
    <div className="mu-split" style={{ alignItems: 'center', minHeight: 'min(560px, 62vh)' }}>
      <div style={{ flex: '3 1 440px', minWidth: 0 }} aria-live={turning ? 'off' : 'polite'}>
        <p style={{ font: '700 18px Outfit, sans-serif' }}>{alone ? f.label : `${f.label} · ${w.figure.years ?? ''}`}</p>
        <h1 className="mu-name" style={{ margin: '10px 0 14px' }}>{alone ? f.head : w.figure.name}</h1>
        <p style={{ fontSize: 22, lineHeight: 1.35, maxWidth: '34ch' }}>{alone ? f.line : w.line}</p>
        {!alone && <p style={{ margin: '8px 0 0', maxWidth: '50ch' }}>{w.legacy}</p>}
        <div className="mu-row" style={{ marginTop: 22 }}>
          {alone
            ? <button className="mu-dark" onClick={onStudio}>Step inside</button>
            : <><button className="mu-dark" onClick={() => onFigure(w.figure, w.field)}>Meet {w.figure.name.split(' ').pop()}</button></>}
          <button className="mu-chip" onClick={() => show(i - 1)}>Previous</button>
          <button className="mu-chip" onClick={() => { if (!turning) onField(''); setTurning(!turning); }}>{turning ? 'Pause' : 'Play'}</button>
          <button className="mu-chip" onClick={() => show(i + 1)}>Next</button>
        </div>
      </div>
      {!alone && <div style={{ flex: '2 1 320px', minWidth: 0 }}>
        <svg viewBox="0 0 300 300" role="img" aria-label={`Line drawing of ${art.of}`} style={{ width: '100%', maxWidth: 'min(330px, 64vw)', display: 'block', margin: '0 auto 8px' }}><path d={art.d} fill="none" stroke="#12080a" strokeWidth={2.5} strokeLinejoin="round" /></svg>
        {works.slice(0, w.sim ? 2 : 3).map(x => <div className="mu-ink" key={x.id}><span><b style={{ fontWeight: 600 }}>{x.title}</b><br /><span style={{ fontSize: 14 }}>{describe(x)}</span></span><button className="mu-dark" onClick={() => { setTurning(false); onRead(x, w.figure.name); }} aria-label={`Read ${x.title}`}>Read it</button></div>)}
        {w.sim && <div className="mu-ink"><b style={{ fontWeight: 600 }}>{w.sim.label}</b><button className="mu-dark" onClick={() => { setTurning(false); onSim(w.field, w.sim!.id); }} aria-label={`Try it: ${w.sim.label}`}>Try it</button></div>}
        {w.note && <p className="mu-ink">{w.note}</p>}
      </div>}
    </div>
    <div className="mu-chips" role="group" aria-label="Choose a field" style={{ marginTop: 32 }}>
      {FIELDS.map(x => <button key={x.id} className="mu-chip" aria-pressed={x.id === f.id} onClick={() => choose(x.id)}>{x.label}</button>)}
    </div>
  </section>;
};
