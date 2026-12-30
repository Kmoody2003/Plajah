// Museion's front page: pioneers, sixteen fields, questions that cross them, the museum, and a way into real research.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AppView } from '../../../types';
import { Button } from '../../ui';
import type { MuseumFigure } from '../../MuseumHall';
import { FIELD, FIELDS, QUESTIONS, TOUCHES, type StudioTab } from '../../../data/museion/fields';
import type { Writing } from '../../../data/museion/pioneerWritings';
import { BLUEPRINTS, blueprintImage } from '../../../data/blueprintArchive';
import { fromBlueprint } from '../../../services/drawings/archive';
import { DrawingViewer } from '../../drawings/DrawingViewer';
import { museionApi } from '../../../services/museion/client';
import { HELP, type RequestView } from '../../../services/museion/project';
import { FieldStudio } from './FieldStudio';
import { PioneerReader } from './PioneerReader';
import { PIONEERS, PioneerShowcase } from './PioneerShowcase';
import { ComputeBand, type Ask } from './ComputeBand';
import type { TelaComputeCell } from '../../../types';
import './museion.css';

export interface HomeProps {
  currentUser?: any; onNavigate: (v: AppView) => void; onOpenStudio: (id: string) => void; onFigure: (f: MuseumFigure, field: string) => void;
  onResearch: (o?: { project?: string; people?: boolean }) => void; onTool: (t: 'integrity' | 'review') => void;
}

/** Follow a question from field to field, or pick any field off the map. */
const Questions: React.FC<{ onGo: (field: string, tab: StudioTab, sim?: string) => void }> = ({ onGo }) => {
  const [n, setN] = useState(0), [seen, setSeen] = useState<Set<string>>(new Set()), q = QUESTIONS[n];
  const order = q.stops.map(s => s.field as string), at = (id: string) => FIELD[id].map.join(' ');
  return <div className="mu-split">
    <div style={{ flex: '2 1 340px', minWidth: 0 }}>
      <h2>Follow a question</h2>
      <div className="mu-row" role="group" aria-label="Questions" style={{ margin: '18px 0' }}>{QUESTIONS.map((x, i) => <Button key={x.q} variant={i === n ? 'secondary' : 'ghost'} aria-pressed={i === n} onClick={() => setN(i)}>{x.q}</Button>)}</div>
      <p className="mu-dim">{q.line}</p>
      <ol className="mu-list" style={{ marginTop: 10 }}>{q.stops.map((s, i) => { const k = `${n}.${i}`; return <li key={k} className="mu-line">
        <div><h3>{i + 1}. {s.text}</h3><p className="mu-dim" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><i style={{ width: 10, height: 10, borderRadius: 99, background: FIELD[s.field].color }} />{s.where}{seen.has(k) ? ' · visited' : ''}</p></div>
        <Button aria-label={`Go to stop ${i + 1}: ${s.text}`} onClick={() => { setSeen(new Set(seen).add(k)); onGo(s.field, s.tab, s.sim); }}>Go</Button>
      </li>; })}</ol>
    </div>
    <div className="mu-map" role="group" aria-label="Map of the sixteen fields">
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={TOUCHES.map(([a, b]) => `M${at(a)}L${at(b)}`).join('')} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <path d={`M${order.map(at).join('L')}`} fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {FIELDS.map(f => { const k = order.indexOf(f.id); return <button key={f.id} className="mu-node" style={{ left: `${f.map[0]}%`, top: `${f.map[1]}%`, opacity: k < 0 ? 0.72 : 1 }} onClick={() => onGo(f.id, 'explore')}><b aria-hidden style={{ background: f.color }}>{k < 0 ? '' : k + 1}</b>{f.label}</button>; })}
    </div>
  </div>;
};

export const MuseionHome: React.FC<HomeProps> = p => {
  const [stage, setStage] = useState(''), [field, setField] = useState<string>(PIONEERS[0].field), [tab, setTab] = useState<StudioTab>('explore');
  const [sim, setSim] = useState('');
  const [reading, setReading] = useState<{ w: Writing; author: string } | null>(null), [asks, setAsks] = useState<RequestView[] | null>(null);
  const studio = useRef<HTMLElement>(null), museum = useRef<HTMLElement>(null), compute = useRef<HTMLElement>(null), part = useRef<HTMLElement>(null);
  const jump = (r: React.RefObject<HTMLElement | null>) => r.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const go = (id: string, t: StudioTab, s = '') => { setField(id); setTab(t); setSim(s); jump(studio); };
  const [ask, setAsk] = useState<Ask | null>(null), solve = (cells: TelaComputeCell[]) => { setAsk({ cells, n: Date.now() }); jump(compute); };
  const pick = useCallback((id: string) => { setStage(id); if (id) { setField(id); setSim(''); } }, []);
  useEffect(() => { let on = true; museionApi.requests().then(r => on && setAsks(r.requests), () => on && setAsks([])); return () => { on = false; }; }, []);
  const [sheet, setSheet] = useState(false);
  const drawing = BLUEPRINTS[Math.floor(Date.now() / 604_800_000) % BLUEPRINTS.length];
  return <div className="mu">
    <nav className="mu-nav" aria-label="Museion">
      <span className="mu-word">Museion</span>
      <button onClick={() => go(field, 'explore')}>Fields</button><button onClick={() => go(field, 'study')}>Study</button><button onClick={() => jump(compute)}>Compute</button><button onClick={() => jump(museum)}>Museum</button><button onClick={() => jump(part)}>Take part</button><button onClick={() => p.onResearch()}>Research</button>
    </nav>
    <PioneerShowcase field={stage} onField={pick} paused={!!reading} onFigure={p.onFigure} onRead={(w, author) => setReading({ w, author })} onStudio={() => jump(studio)} onSim={(id, s) => go(id, 'explore', s)} />

    <section className="mu-band mu-tint" ref={compute} aria-label="Simulate and compute"><ComputeBand uid={p.currentUser?.uid} ask={ask} /></section>

    <section className="mu-band" ref={studio} aria-label="Field studio"><FieldStudio {...p} onCompute={solve} field={field} tab={tab} sim={sim} onField={id => { setField(id); setSim(''); }} onTab={setTab} /></section>

    <section className="mu-band mu-tint" aria-label="Follow a question"><Questions onGo={go} /></section>

    <section className="mu-band" ref={museum} aria-label="In the museum this week"><div className="mu-split" style={{ alignItems: 'center' }}>
      <img src={blueprintImage(drawing, 1280)} alt={`Measured drawing: ${drawing.title}`} loading="lazy" style={{ flex: '2 1 460px', minWidth: 0, width: '100%', maxHeight: 460, objectFit: 'contain', background: '#f4f1ea', borderRadius: 4 }} />
      <div style={{ flex: '1 1 300px', minWidth: 0 }}><h2>In the museum this week</h2><h3 style={{ margin: '16px 0 6px' }}>{drawing.title}</h3><p className="mu-dim">{drawing.blurb}</p>
        <div className="mu-row" style={{ marginTop: 20 }}><Button onClick={() => setSheet(true)}>Open the drawing</Button><Button variant="ghost" onClick={() => go('architecture', 'museum')}>More drawings</Button></div></div>
    </div></section>

    <section className="mu-band mu-tint" ref={part} aria-label="Take part"><div className="mu-split">
      <div style={{ flex: '3 1 420px', minWidth: 0 }}><h2 style={{ marginBottom: 14 }}>Take part</h2>
        {asks?.slice(0, 5).map(a => <div className="mu-line" key={a.id}><div><h3>{a.title}</h3><p className="mu-dim">{FIELD[a.discipline]?.label ?? 'Any field'} · {a.name} is looking for: {HELP[a.kind].toLowerCase()}</p></div><Button onClick={() => p.onResearch({ people: true })}>{a.kind === 'QUESTION' ? 'Answer' : 'Help'}</Button></div>)}
        {asks?.length === 0 && <p className="mu-dim">Nobody is asking for help right now. Ask a question and people who know the field can answer.</p>}
      </div>
      <div style={{ flex: '2 1 300px', minWidth: 0 }}><h2 style={{ marginBottom: 14 }}>Ask a scholar</h2><p className="mu-dim">Any question, any level. Answers are public, with the name of the person who wrote them.</p><Button style={{ marginTop: 18 }} onClick={() => p.onResearch({ people: true })}>Ask your question</Button></div>
    </div></section>

    <section className="mu-band" aria-label="Run your research here"><div className="mu-split">
      <div style={{ flex: '2 1 380px', minWidth: 0 }}><h2>Run your research here</h2><p style={{ margin: '14px 0 20px', maxWidth: '52ch', fontSize: 18 }}>Fix your plan, connect instruments, work as a team, and keep a record anyone can check. For university labs, companies and people working alone.</p><Button variant="primary" size="lg" onClick={() => p.onResearch()}>Open your research</Button></div>
      <div style={{ flex: '3 1 420px', minWidth: 0 }}>
        <div className="mu-line"><div><h3>Integrity Desk</h3><p className="mu-dim">Find invented references, statistics that don’t add up, and data that looks generated.</p></div><Button onClick={() => p.onTool('integrity')}>Check a paper</Button></div>
        <div className="mu-line"><div><h3>Peer Review</h3><p className="mu-dim">Submit work, review someone else’s, or report what happened when you repeated a study.</p></div><Button onClick={() => p.onTool('review')}>Open Peer Review</Button></div>
      </div>
    </div></section>
    {sheet && <DrawingViewer drawing={fromBlueprint(drawing)!} onClose={() => setSheet(false)} />}
    {reading && <PioneerReader work={reading.w} author={reading.author} currentUser={p.currentUser} onClose={() => setReading(null)} />}
  </div>;
};
export default MuseionHome;
