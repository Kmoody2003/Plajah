// The first screen of research on Plajah: carry on, start, drop a file, or find something. Everything else is further down.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, ClipboardCheck, DraftingCompass, FlaskConical, Images, Plus, Search, Sigma, SquareFunction, Upload, UserSearch } from 'lucide-react';
import { Button, Input } from '../../ui';
import { openPlans } from '../../../services/build/launch';
import { museionApi, type Project } from '../../../services/museion/client';
import { HELP, STAGES, type ProjectCard, type RequestView, type Stage } from '../../../services/museion/project';
import { FIELDS } from '../../../data/museion/fields';
import { Problem, Stages, when } from '../research/parts';
import { TELL, TellPeople } from './Share';
import { openCompute, openDoc } from './tools';

export type Desk = 'stats' | 'images';
export interface HomeProps { uid?: string; onOpen: (id: string, p?: Project, tab?: string) => void; onStart: (how: 'new' | 'osf' | 'prism') => void; onPeople: () => void; onTool: (t: 'integrity' | 'review') => void; onDesk: (d: Desk, start?: { text?: string; files?: File[] }) => void; onExplore: () => void; onPrism: (f: File) => void }
const NAMES = Object.fromEntries(FIELDS.map(f => [f.id, f.label])) as Record<string, string>;
/** What to do next, in a few words, and the tab that does it. */
export const NEXT_UP: Record<Stage, [string, string]> = { QUESTION: ['Fix your plan', 'work'], PLAN: ['Fix your plan', 'work'], COLLECT: ['Bring in your readings', 'data'], ANALYSE: ['Write it up', 'write'], WRITE: ['Get it reviewed', 'share'], REVIEW: ['Share it', 'share'], SHARE: ['See the record', 'record'] };
type Hit = { title: string; line: string; go: () => void; words?: string };

const Home: React.FC<HomeProps> = o => {
  const { uid } = o, [review, setReview] = useState<{ title: string; from: string }[]>([]), [mine, setMine] = useState<ProjectCard[] | null>(null), [open, setOpen] = useState<ProjectCard[]>([]), [asks, setAsks] = useState<RequestView[]>([]), [docs, setDocs] = useState<{ id: string; title: string; updatedAt: number }[]>([]), [err, setErr] = useState(''), [find, setFind] = useState(''), [over, setOver] = useState(false), [busy, setBusy] = useState(''), pick = useRef<HTMLInputElement>(null);
  useEffect(() => { let on = true; if (uid) museionApi.asks().then(r => on && setReview(r.asks), () => {}); return () => { on = false; }; }, [uid]);
  useEffect(() => {
    let on = true; if (uid) museionApi.projects().then(r => on && setMine(r.projects), e => on && (setMine([]), setErr(e.message))); museionApi.publicProjects().then(r => on && setOpen(r.projects), () => {}); museionApi.requests().then(r => on && setAsks(r.requests.filter(x => x.state === 'OPEN')), () => {});
    if (uid) import('../../../services/telaStore').then(m => m.listTelaDocs()).then(d => on && setDocs(d.map(({ id, title, updatedAt }) => ({ id, title, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt)), () => {}); return () => { on = false; };
  }, [uid]);
  const compute = () => void openCompute(uid ?? '', 'Compute').catch(e => setErr(e.message));
  const file = async (files: File[]) => {
    const f = files[0]; if (!f) return; setErr(''); setBusy(f.name); const n = f.name.toLowerCase();
    try {
      if (/\.(csv|tsv|xlsx|xlsm)$/.test(n)) o.onDesk('stats', { files: [f] });
      else if (files.every(x => x.type.startsWith('image/')) || /\.pdf$/.test(n)) o.onDesk('images', { files });
      else if (/\.(ipynb|m)$/.test(n)) { if (f.size > 40_000_000) throw new Error('This file is over 40 MB. Clear its saved results in Jupyter, then try again.'); const { importNotebook } = await import('../../../services/compute/importNotebook'), made = importNotebook(f.name, await f.text()); await openCompute(uid ?? '', made.title, made.cells); }
      else if (/\.(zip|tex)$/.test(n)) { if (!uid) throw new Error('Sign in first, so the project has someone to belong to.'); o.onPrism(f); }
      else if (/\.(bib|ris|nbib)$/.test(n)) throw new Error('Open the project these belong to, choose Write, then Add references.');
      else throw new Error('That kind of file can’t be opened from here. Try a spreadsheet, notebook, picture, PDF, or a zip of a LaTeX paper.');
    } catch (e: any) { setErr(e.message); } setBusy('');
  };
  const tools: (Hit & { Icon: typeof Plus })[] = [
    { title: 'Test and fit', line: 'Compare groups, fit curves, survival', words: 'statistics t test anova regression kaplan meier p value graphpad curve dose', Icon: Sigma, go: () => o.onDesk('stats') },
    { title: 'Compute', line: 'Formulas, charts, Python and R', words: 'code python r matlab jupyter notebook solve simulate calculate', Icon: SquareFunction, go: compute },
    { title: 'Check a paper', line: 'References, statistics and raw data', words: 'integrity retraction references doi fabricated', Icon: ClipboardCheck, go: () => o.onTool('integrity') },
    { title: 'Pictures used twice', line: 'Compare figures before you submit', words: 'image duplicate western blot figure check', Icon: Images, go: () => o.onDesk('images') },
    { title: 'Peer Review', line: 'Get reviewed, or review others', words: 'referee submit preprint', Icon: BookMarked, go: () => o.onTool('review') },
    { title: 'Check drawings', line: 'Plans, survey and specs, side by side', words: 'blueprint architecture building schematic civil review clash drainage snow cost read drawing learn', Icon: DraftingCompass, go: () => openPlans() },
    { title: 'Find people', line: 'Ask a question or find a partner', words: 'collaborator help reviewer volunteer', Icon: UserSearch, go: o.onPeople },
  ];
  const q = find.trim().toLowerCase(), hits = useMemo<{ kind: string; list: Hit[] }[]>(() => {
    if (q.length < 2) return []; const has = (...s: (string | undefined)[]) => q.split(/\s+/).every(w => s.some(x => x?.toLowerCase().includes(w)));
    return [{ kind: 'Your projects', list: (mine ?? []).filter(p => has(p.title, p.question, NAMES[p.discipline])).map(p => ({ title: p.title, line: p.question, go: () => o.onOpen(p.id) })) }, { kind: 'Tools', list: [...tools, ...TELL.map(t => ({ title: t.title, line: t.line, go: () => t.go() }))].filter(t => has(t.title, t.line, (t as Hit).words)) },
      { kind: 'Your documents', list: docs.filter(d => has(d.title)).map(d => ({ title: d.title, line: when(d.updatedAt), go: () => openDoc(d.id) })) }, { kind: 'Public projects', list: open.filter(p => has(p.title, p.question, p.lead, NAMES[p.discipline])).map(p => ({ title: p.title, line: `Led by ${p.lead}`, go: () => o.onOpen(p.id) })) },
      { kind: 'Questions and requests', list: asks.filter(a => has(a.title, a.detail, a.name, a.skills.join(' '))).map(a => ({ title: a.title, line: `${a.name}, ${HELP[a.kind].toLowerCase()}`, go: o.onPeople })) }].flatMap(g => (g.list.length ? [{ ...g, list: g.list.slice(0, 6) }] : []));
  }, [q, mine, docs, open, asks]); // eslint-disable-line react-hooks/exhaustive-deps
  const first = mine?.[0];
  return <div onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={e => { if (e.currentTarget === e.target) setOver(false); }} onDrop={e => { e.preventDefault(); setOver(false); void file([...e.dataTransfer.files]); }}>
    <div className="mu-find"><Search aria-hidden size={18} /><Input label="Find anything" value={find} onChange={e => setFind(e.target.value)} placeholder="A project, a tool, a person’s question" /></div>
    {q.length > 1 ? <div role="region" aria-label="What was found" aria-live="polite">{hits.map(g => <section key={g.kind} style={{ marginTop: 22 }}><h2 className="mu-h3">{g.kind}</h2>{g.list.map((h, i) => <div className="mu-line" key={i}><div><b>{h.title}</b><p className="mu-dim">{h.line}</p></div><Button onClick={h.go} aria-label={`Open ${h.title}`}>Open</Button></div>)}</section>)}{!hits.length && <p style={{ marginTop: 22 }}>Nothing found. You can <button className="mu-link" onClick={o.onPeople}>ask other researchers</button>.</p>}</div> : <>
      {first ? <section className="mu-now"><p className="mu-dim">Pick up where you left off</p><h2>{first.title}</h2><p>{first.question}</p>
          <div style={{ margin: '18px 0' }}><Stages items={STAGES} now={first.stage} /></div>
          <div className="mu-row"><Button variant="primary" onClick={() => o.onOpen(first.id, undefined, NEXT_UP[first.stage][1])}>{NEXT_UP[first.stage][0]}</Button><Button onClick={() => o.onOpen(first.id)}>Open the project</Button></div></section>
        : (!uid || mine) && <section className="mu-now"><h2>{uid ? 'Start your first project' : 'Your research, in one place'}</h2><p style={{ maxWidth: '56ch' }}>Plan it, run it, write it up and share it, with a record of who did what that nobody can erase.</p><div className="mu-row" style={{ marginTop: 16 }}>{uid ? <><Button variant="primary" icon={<Plus />} onClick={() => o.onStart('new')}>Start a project</Button><Button onClick={() => o.onStart('osf')}>Bring one from OSF</Button><Button onClick={() => o.onStart('prism')}>Bring papers from Prism</Button></> : <p>Sign in to start a project. The tools below are open to everyone.</p>}</div></section>}
      {(mine?.length ?? 0) > 1 && <section style={{ marginTop: 28 }}>{mine!.slice(1, 5).map(p => <div className="mu-line" key={p.id}><div><b>{p.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>{STAGES.find(s => s[0] === p.stage)?.[1]} · {when(p.updatedAt)}</p></div><Button onClick={() => o.onOpen(p.id)} aria-label={`Open ${p.title}`}>Open</Button></div>)}</section>}
      {!!mine?.length && <div className="mu-row" style={{ marginTop: 18 }}><Button icon={<Plus />} onClick={() => o.onStart('new')}>Start another project</Button></div>}
      {review.length > 0 && <div className="mu-line" style={{ marginTop: 22 }}><div><b>{review.length === 1 ? `${review[0].from} asked you to review a paper` : `${review.length} papers are waiting for your review`}</b><p className="mu-dim">{review[0].title}</p></div><Button onClick={() => o.onTool('review')}>See it</Button></div>}
      <div className={`mu-drop${over ? ' is-over' : ''}`}><Upload aria-hidden size={20} /><div style={{ flex: '1 1 260px' }}><b>{over ? 'Let go to open it' : 'Start with a file'}</b><p className="mu-dim">A spreadsheet, notebook, picture, PDF, or a zipped LaTeX paper. It opens in the right tool, on this device.</p></div><input ref={pick} type="file" hidden multiple accept=".csv,.tsv,.xlsx,.xlsm,.ipynb,.m,.zip,.tex,.bib,.ris,.pdf,image/*" onChange={e => { void file([...(e.target.files ?? [])]); e.target.value = ''; }} /><Button loading={!!busy} onClick={() => pick.current?.click()}>Choose a file</Button></div>
      <Problem>{err}</Problem>
      <section style={{ marginTop: 40 }}><h2>Do one thing</h2><div className="mu-doors">{tools.map(({ title, line, Icon, go }) => <button key={title} className="mu-box" onClick={go}><Icon aria-hidden size={20} /><b>{title}</b><span className="mu-dim">{line}</span></button>)}</div></section>
      <section style={{ marginTop: 40 }}><h2>Tell people about your research</h2><TellPeople /></section>
      <section style={{ marginTop: 40 }}><h2>Look around</h2>{asks.slice(0, 3).map(a => <div className="mu-line" key={a.id}><div><b>{a.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>{a.name} is looking for: {HELP[a.kind].toLowerCase()}</p></div><Button variant="ghost" onClick={o.onPeople}>See it</Button></div>)}{open.filter(p => !mine?.some(m => m.id === p.id)).slice(0, 3).map(p => <div className="mu-line" key={p.id}><div><b>{p.title}</b><p className="mu-dim" style={{ fontSize: 14 }}>Public project, led by {p.lead}</p></div><Button variant="ghost" onClick={() => o.onOpen(p.id)}>See it</Button></div>)}
        <div className="mu-row" style={{ marginTop: 16 }}><Button icon={<FlaskConical />} onClick={o.onExplore}>Explore the 16 fields, simulations and museum</Button></div></section></>}
  </div>;
};
export default Home;
