// One field, four ways in: play with it, study it, see it in the museum, or join the research.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { ArrowRight, BookOpen, ExternalLink } from 'lucide-react';
import type { AppView } from '../../../types';
import { Button } from '../../ui';
import { fetchWiki, type MuseumFigure } from '../../MuseumHall';
import { resolveSimulators } from '../../labs/Simulators';
import { SIM_FIELDS, SIM_INFO } from '../../../services/build/sims/catalog';
import { codeCell } from '../../../services/compute/block';
import type { TelaComputeCell } from '../../../types';
import { SCIENCE_DISCIPLINES } from '../../../data/scienceDisciplines';
import { FIELDS, FIELD, type StudioTab } from '../../../data/museion/fields';
import { writingsOf } from '../../../data/museion/pioneerWritings';
import { FIRST_LOOK } from '../../../services/drawings/archive';
import { OPENSTAX_BOOKS, fetchArxivLatest, textbookToAlbum, type ArxivPaper, type OpenStaxBook } from '../../../services/labsApiService';
import { searchArtifacts, type Artifact } from '../../../services/artifactsService';
import { museionApi } from '../../../services/museion/client';
import { HELP, type ProjectCard, type RequestView } from '../../../services/museion/project';
import { Tabs, safeUrl } from '../research/parts';

const SimStage = lazy(() => import('../../build/sims/SimStage'));
const Formulas = lazy(() => import('./Formulas'));
const BookReader = lazy(() => import('../../BookReader'));
const DrawingsLibrary = lazy(() => import('../../drawings/DrawingsLibrary'));
const TABS: [StudioTab, string][] = [['explore', 'Explore'], ['study', 'Study'], ['museum', 'Museum'], ['research', 'Research']];
/** Loads for the current field only; an answer for a field you have left is dropped. */
function useLoad<T>(load: () => Promise<T>, deps: unknown[]): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => { let on = true; setV(undefined); load().then(x => on && setV(x), () => on && setV(null)); return () => { on = false; }; }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}
const Quiet: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="mu-dim" style={{ padding: '14px 0' }}>{children}</p>;

const Face: React.FC<{ f: MuseumFigure; onOpen: () => void }> = ({ f, onOpen }) => {
  const w = useLoad(() => fetchWiki(f.wikiSlug), [f.wikiSlug]), src = f.imageUrl || w?.thumb;
  return <button className="mu-card" onClick={onOpen}>
    {src ? <img src={src} alt="" loading="lazy" style={{ aspectRatio: '1', objectPosition: '50% 20%' }} /> : <span className="mu-blank" style={{ aspectRatio: '1', font: '800 40px Outfit, sans-serif' }} aria-hidden>{f.name[0]}</span>}
    <div><b>{f.name}</b><p className="mu-dim" style={{ fontSize: 14 }}>{f.years}{writingsOf(f.wikiSlug).length ? ' · writings to read' : ''}</p></div>
  </button>;
};

export interface StudioProps {
  field: string; tab: StudioTab; /** simulator to open first */ sim?: string; onField: (id: string) => void; onTab: (t: StudioTab) => void;
  onOpenStudio: (id: string) => void; onFigure: (f: MuseumFigure, field: string) => void; onResearch: (o?: { project?: string; people?: boolean }) => void; onNavigate: (v: AppView) => void; currentUser?: any;
  /** put this in the Compute section and run it */ onCompute: (cells: TelaComputeCell[]) => void;
}
export const FieldStudio: React.FC<StudioProps> = p => {
  const f = FIELD[p.field], data = SCIENCE_DISCIPLINES[p.field], name = f.label;
  return <div className="mu-studio">
    <div className="mu-rail" role="group" aria-label="Fields">
      {FIELDS.map(x => <button key={x.id} aria-pressed={x.id === f.id} onClick={() => p.onField(x.id)}><i style={{ background: x.color }} />{x.label}</button>)}
    </div>
    <div style={{ minWidth: 0 }}>
      <div className="mu-row" style={{ justifyContent: 'space-between', marginBottom: 18, gap: 16 }}>
        <div style={{ flex: '1 1 320px' }}><h2>{name}</h2><p className="mu-dim" style={{ marginTop: 6, maxWidth: '60ch' }}>{data?.tagline ?? f.line}</p></div>
        <Button iconRight={<ArrowRight />} onClick={() => p.onOpenStudio(f.id)}>Open the full studio</Button>
      </div>
      <Tabs label={`${name}: ways in`} items={TABS} value={p.tab} onChange={p.onTab} />
      <div role="tabpanel" aria-label={TABS.find(t => t[0] === p.tab)![1]} key={`${f.id}-${p.tab}-${p.sim ?? ''}`}>
        {p.tab === 'explore' && <Explore {...p} />}
        {p.tab === 'study' && <Study {...p} />}
        {p.tab === 'museum' && <Museum {...p} />}
        {p.tab === 'research' && <Research {...p} />}
      </div>
    </div>
  </div>;
};

const Explore: React.FC<StudioProps> = p => {
  const f = FIELD[p.field], built = SIM_FIELDS[p.field] ?? [], small = resolveSimulators(SCIENCE_DISCIPLINES[p.field]?.simulators ?? f.sims);
  // Build's own simulations first, then the field's smaller ones.
  const all = [...built.map(id => ({ id: id as string, label: SIM_INFO[id].title })), ...small.map(s => ({ id: s.id, label: s.entry.label }))], [on, setOn] = useState(() => (all.some(s => s.id === p.sim) ? p.sim! : all[0]?.id));
  const rig = built.find(x => x === on), sim = small.find(s => s.id === on);
  return <>
    {!all.length && <div className="mu-line"><div><h3>{p.field === 'combat' ? 'Walk through the atlas' : 'Walk through the eras'}</h3><p className="mu-dim">{f.line}</p></div><Button variant="primary" onClick={() => p.onOpenStudio(f.id)}>Start</Button></div>}
    {all.length > 1 && <div className="mu-row" role="group" aria-label="Simulators" style={{ marginBottom: 14 }}>{all.map(s => <Button key={s.id} variant={s.id === on ? 'secondary' : 'ghost'} aria-pressed={s.id === on} onClick={() => setOn(s.id)}>{s.label}</Button>)}</div>}
    {rig && <Suspense fallback={<Quiet>Building the simulation…</Quiet>}><SimStage key={rig} start={rig} onCompute={code => p.onCompute([codeCell(code)])} /></Suspense>}
    {!rig && sim && <sim.entry.Component accent={f.color} />}
    <h3 style={{ margin: '36px 0 14px' }}>{p.field === 'archaeology' ? 'Dating and other tools' : 'Formulas and tools'}</h3>
    <Suspense fallback={<Quiet>Loading the formulas…</Quiet>}><Formulas field={p.field} uid={p.currentUser?.uid} onCompute={p.onCompute} /></Suspense>
  </>;
};

const Study: React.FC<StudioProps> = p => {
  const data = SCIENCE_DISCIPLINES[p.field], [book, setBook] = useState<OpenStaxBook | null>(null);
  const subject = { neuroscience: 'neuroscience', data: 'data', history: 'history', archaeology: 'history' }[p.field] ?? data?.openStaxSubject;
  const books = OPENSTAX_BOOKS.filter(b => b.subject === subject).slice(0, 3);
  if (book) return <div className="mu-reader"><Suspense fallback={<p style={{ margin: 'auto' }}>Opening the book…</p>}><div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}><BookReader book={textbookToAlbum(book)} onBack={() => setBook(null)} currentUser={p.currentUser} /></div></Suspense></div>;
  return <>
    {data?.concepts.slice(0, 4).map(c => <div className="mu-line" key={c.id}><div><h3>{c.name}</h3><p className="mu-dim" style={{ maxWidth: '68ch' }}>{c.blurb}</p></div></div>)}
    {data && <div className="mu-line"><div><h3>{data.concepts.length} ideas, {data.laws.length} laws and a timeline</h3><p className="mu-dim">In the full {data.label} studio</p></div><Button onClick={() => p.onOpenStudio(p.field)}>See them all</Button></div>}
    {books.map(b => <div className="mu-line" key={b.id}><div><h3>{b.title}</h3><p className="mu-dim">Free OpenStax textbook</p></div><Button icon={<BookOpen />} onClick={() => setBook(b)} aria-label={`Read ${b.title}`}>Read</Button></div>)}
    <div className="mu-line"><div><h3>Take a class</h3><p className="mu-dim">With a teacher, in Plajah Academia</p></div><Button onClick={() => p.onNavigate('CLASSROOMS' as AppView)}>Browse classes</Button></div>
  </>;
};

const Museum: React.FC<StudioProps> = p => {
  const f = FIELD[p.field], people = SCIENCE_DISCIPLINES[p.field]?.figures ?? [], drawings = p.field !== 'default' && p.field in FIRST_LOOK, shapes = ['architecture', 'engineering'].includes(p.field);
  // Those with something to read come first.
  const shown = [...people].sort((a, b) => Number(!!writingsOf(b.wikiSlug).length) - Number(!!writingsOf(a.wikiSlug).length)).slice(0, 8);
  const things = useLoad<Artifact[]>(() => searchArtifacts(f.objects, { limit: 8, sources: ['met', 'artic', 'cleveland'] }), [p.field]);
  return <>
    {shown.length > 0 && <><h3 style={{ marginBottom: 12 }}>People</h3><div className="mu-cards" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', marginBottom: 28 }}>{shown.map(x => <Face key={x.id} f={x} onOpen={() => p.onFigure(x, p.field)} />)}</div></>}
    {shapes && <><h3 style={{ marginBottom: 12 }}>Drawings from the archives</h3><div style={{ marginBottom: 36 }}><Suspense fallback={<Quiet>Opening the drawings…</Quiet>}><DrawingsLibrary key={p.field} field={p.field} /></Suspense></div></>}
    <h3 style={{ marginBottom: 12 }}>Objects from open collections</h3>
    {things === undefined && <Quiet>Asking the museums…</Quiet>}
    {(things === null || things?.length === 0) && <Quiet>The museums are not answering right now. Try again in a moment.</Quiet>}
    {!!things?.length && <div className="mu-cards">{things.slice(0, 8).map(a => <a key={a.id} className="mu-card" href={safeUrl(a.sourceUrl)} target="_blank" rel="noopener noreferrer"><img src={a.thumbUrl || a.imageUrl} alt="" loading="lazy" /><div><b>{a.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>{[a.culture, a.date].filter(Boolean).join(' · ')}</p></div></a>)}</div>}
    {drawings && !shapes && <><h3 style={{ margin: '36px 0 12px' }}>Drawings from the archives</h3><div style={{ marginBottom: 36 }}><Suspense fallback={<Quiet>Opening the drawings…</Quiet>}><DrawingsLibrary key={p.field} field={p.field} /></Suspense></div></>}
  </>;
};

const Research: React.FC<StudioProps> = p => {
  const cat = SCIENCE_DISCIPLINES[p.field]?.arXivCategory, name = FIELD[p.field].label;
  const projects = useLoad<ProjectCard[]>(async () => (await museionApi.publicProjects(p.field)).projects, [p.field]);
  const asks = useLoad<RequestView[]>(async () => (await museionApi.requests({ discipline: p.field })).requests, [p.field]);
  const papers = useLoad<ArxivPaper[]>(async () => (cat ? fetchArxivLatest(cat, 4) : []), [p.field]);
  return <>
    <div className="mu-row" style={{ marginBottom: 14 }}><Button variant="primary" onClick={() => p.onResearch()}>Start a project</Button><Button onClick={() => p.onResearch({ people: true })}>Find people</Button></div>
    {projects?.slice(0, 4).map(x => <div className="mu-line" key={x.id}><div><h3>{x.title}</h3><p className="mu-dim">{x.question}</p><p className="mu-dim" style={{ fontSize: 14 }}>Led by {x.lead}</p></div><Button onClick={() => p.onResearch({ project: x.id })}>See the project</Button></div>)}
    {asks?.slice(0, 4).map(x => <div className="mu-line" key={x.id}><div><h3>{x.title}</h3><p className="mu-dim">{x.name} is looking for: {HELP[x.kind].toLowerCase()}</p></div><Button onClick={() => p.onResearch({ people: true })}>Answer</Button></div>)}
    {projects?.length === 0 && asks?.length === 0 && <Quiet>No open {name} projects or requests yet. Yours can be the first.</Quiet>}
    {(projects === null || asks === null) && <Quiet>Projects could not be loaded. Check your connection and try again.</Quiet>}
    {!!papers?.length && <><h3 style={{ margin: '24px 0 4px' }}>New papers on arXiv</h3>{papers.map(x => <div className="mu-line" key={x.id}><div><b>{x.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>{x.authors.slice(0, 3).join(', ')}{x.authors.length > 3 ? ' and others' : ''}</p></div><Button as="a" variant="ghost" href={safeUrl(x.link)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>Read</Button></div>)}</>}
  </>;
};
