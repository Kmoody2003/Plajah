// The way into research on Plajah: your projects, and the people who can help with them.
import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import { museionApi, type Project } from '../../../services/museion/client';
import { HELP, STAGES, type HelpKind, type Profile, type ProjectCard, type RequestView } from '../../../services/museion/project';
import { FIELDS } from '../../../data/museion/fields';
import { Badge, Page, Problem, Select, Tabs, when } from '../research/parts';
import { ProjectScreen } from './ProjectScreen';
import { PastProjects } from './Credit';
import { ComingSoonNote } from '../../ui/ComingSoonNote';
import { ImportOsf } from './ImportOsf';
import { ImportPrism } from './ImportPrism';
import { You } from './Campus';
import Home, { type Desk } from './ResearchHome';
import { ImageCheck } from './ImageCheck';
import ReviewerView from './ReviewerView';
import { savePlace, type ResearchStart } from '../../../services/museion/open';

const StatsDesk = React.lazy(() => import('../stats/StatsDesk'));
import '../home/museion.css';

const NAMES = Object.fromEntries(FIELDS.map(f => [f.id, f.label])) as Record<string, string>;
const split = (s: unknown) => String(s ?? '').split(',').map(x => x.trim()).filter(Boolean);
const stage = (s: string) => STAGES.find(x => x[0] === s)?.[1] ?? '';

const NewProject: React.FC<{ onMade: (p: Project) => void; onClose: () => void }> = ({ onMade, onClose }) => {
  const [field, setField] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <form className="mu-box mu-form" style={{ marginBottom: 20 }} onSubmit={async e => { e.preventDefault(); setErr(''); setBusy(true); const f = Object.fromEntries(new FormData(e.currentTarget)); try { onMade(await museionApi.start({ ...f, discipline: field })); } catch (x: any) { setErr(x.message); setBusy(false); } }}>
    <Input name="title" label="Name" placeholder="Bridge deck fatigue" required maxLength={200} autoFocus />
    <Textarea name="question" label="What do you want to find out?" rows={2} required maxLength={600} />
    <Select label="Field" value={field} onChange={setField} options={NAMES} placeholder="Choose a field" />
    <p className="mu-dim">It starts private. Only people you invite can see it.</p>
    <Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary" loading={busy}>Start</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
  </form>;
};
type How = 'new' | 'osf' | 'prism';
const Projects: React.FC<{ uid?: string; how?: How; prism?: File; onOpen: (id: string, p?: Project) => void }> = ({ uid, how, prism, onOpen }) => {
  const [mine, setMine] = useState<ProjectCard[] | null>(null), [open, setOpen] = useState<ProjectCard[] | null>(null), [err, setErr] = useState(''), [making, setMaking] = useState<false | How>(how ?? false), [code, setCode] = useState(''), [joinErr, setJoinErr] = useState('');
  useEffect(() => { let on = true; const bad = (e: any) => on && setErr(e.message); if (uid) museionApi.projects().then(r => on && setMine(r.projects), bad); museionApi.publicProjects().then(r => on && setOpen(r.projects), bad); return () => { on = false; }; }, [uid]);
  const card = (p: ProjectCard) => <div className="mu-line" key={p.id}><div><h3>{p.title}</h3><p className="mu-dim">{p.question}</p><p className="mu-dim" style={{ fontSize: 14 }}>{NAMES[p.discipline]} · {stage(p.stage)} · {p.people === 1 ? p.lead : `${p.lead} and ${p.people - 1} more`} · {when(p.updatedAt)}</p></div><Button onClick={() => onOpen(p.id)} aria-label={`Open ${p.title}`}>Open</Button></div>;
  return <>
    {!uid && <p>Sign in to start or join a project. Public projects are open to everyone.</p>}
    {uid && <><div className="mu-row" style={{ justifyContent: 'space-between', marginBottom: 14 }}><h2>Your projects</h2>{!making && <div className="mu-row"><Button onClick={() => setMaking('osf')}>Bring one from OSF</Button><Button onClick={() => setMaking('prism')}>Bring papers from Prism</Button><Button variant="primary" icon={<Plus />} onClick={() => setMaking('new')}>Start a project</Button></div>}</div>
      {(making === 'osf' || making === 'prism') && <div style={{ marginBottom: 14 }}><ComingSoonNote>Importing is new. Keep your original until you have checked the copy.</ComingSoonNote></div>}
      {making === 'osf' && <ImportOsf onMade={p => onOpen(p.project.id, p)} onClose={() => setMaking(false)} />}
      {making === 'prism' && <ImportPrism uid={uid} first={prism} onOpen={p => onOpen(p.project.id, p)} onClose={() => { setMaking(false); museionApi.projects().then(r => setMine(r.projects), () => {}); }} />}
      {making === 'new' && <NewProject onMade={p => onOpen(p.project.id, p)} onClose={() => setMaking(false)} />}
      {mine?.map(card)}{mine?.length === 0 && !making && <p className="mu-dim">You have no projects yet. Start one, or join with a code from a colleague.</p>}
      <form className="mu-row" style={{ margin: '18px 0 0', alignItems: 'flex-end' }} onSubmit={async e => { e.preventDefault(); setJoinErr(''); if (!code.trim()) return setJoinErr('Type the code first.'); try { const p = await museionApi.join(code.trim()); onOpen(p.project.id, p); } catch (x: any) { setJoinErr(x.message); } }}><Input label="Join with a code" value={code} onChange={e => setCode(e.target.value)} /><Button type="submit">Join</Button></form><Problem>{joinErr}</Problem></>}
    <Problem>{err}</Problem>{uid && <PastProjects />}
    <h2 style={{ margin: '44px 0 12px' }}>Public projects</h2>{open?.map(card)}{open?.length === 0 && <p className="mu-dim">No public projects yet.</p>}
  </>;
};

const Ask: React.FC<{ r: RequestView; uid?: string; onChange: (r: RequestView) => void }> = ({ r, uid, onChange }) => {
  const [open, setOpen] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [people, setPeople] = useState<Awaited<ReturnType<typeof museionApi.matches>>['people'] | null>(null), q = r.kind === 'QUESTION';
  const run = async (f: () => Promise<void>) => { setErr(''); setBusy(true); try { await f(); } catch (x: any) { setErr(x.message); } setBusy(false); };
  return <article style={{ borderTop: '1px solid var(--pj-border)', padding: '18px 0' }}>
    <div className="mu-row" style={{ marginBottom: 8 }}><Badge tone="info">{HELP[r.kind]}</Badge>{r.state === 'CLOSED' && <Badge>Closed</Badge>}<span className="mu-dim">{NAMES[r.discipline]}</span></div>
    <h3>{r.title}</h3><p style={{ margin: '6px 0', maxWidth: '68ch', whiteSpace: 'pre-wrap' }}>{r.detail}</p>
    <p className="mu-dim" style={{ fontSize: 14 }}>{r.mine ? 'You' : r.name}, {when(r.at)}{r.projectTitle ? ` · for ${r.projectTitle}` : ''}{r.skills.length ? ` · ${r.skills.join(', ')}` : ''}</p>
    {r.answers.map(a => <div key={a.id} className="mu-box" style={{ marginTop: 12 }}><p style={{ whiteSpace: 'pre-wrap' }}>{a.text}</p><p className="mu-dim" style={{ fontSize: 14, marginTop: 6 }}>{a.mine ? 'You' : a.name}, {when(a.at)}</p></div>)}
    {!q && !r.mine && r.answerCount > r.answers.length && <p className="mu-dim" style={{ marginTop: 8 }}>{r.answerCount} {r.answerCount === 1 ? 'offer' : 'offers'} so far, seen only by {r.name}.</p>}
    <div className="mu-row" style={{ marginTop: 12 }}>
      {uid && !r.mine && r.state === 'OPEN' && !open && <Button onClick={() => setOpen(true)}>{q ? 'Answer' : 'Offer to help'}</Button>}
      {r.mine && r.state === 'OPEN' && <>{!q && <Button loading={busy && !people} onClick={() => run(async () => setPeople((await museionApi.matches(r.id)).people))}>Find people who fit</Button>}<Button variant="ghost" onClick={() => run(async () => onChange((await museionApi.close(r.id)).request))}>Close it</Button></>}
    </div>
    {people && <div style={{ marginTop: 12 }}>{people.length ? people.map(p => <div className="mu-line" key={p.uid}><div><b>{p.name}</b><p className="mu-dim">{[p.headline, p.place].filter(Boolean).join(' · ')}</p></div><div className="mu-row">{p.reasons.map(x => <Badge key={x}>{x}</Badge>)}</div></div>) : <p className="mu-dim">Nobody who offers this fits yet. Your request stays open for people to find.</p>}</div>}
    {open && <form className="mu-form" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); const text = String(new FormData(e.currentTarget).get('text')); void run(async () => { onChange((await museionApi.answer(r.id, text)).request); setOpen(false); }); }}><Textarea name="text" label={q ? 'Your answer' : 'How can you help?'} hint={q ? 'Public, with your name' : `Only ${r.name} will see this`} rows={3} required autoFocus /><div className="mu-row"><Button type="submit" loading={busy}>Send</Button><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div></form>}
    <Problem>{err}</Problem>
  </article>;
};
const Checks: React.FC<{ legend: string; options: Record<string, string>; value: string[]; onChange: (v: string[]) => void }> = ({ legend, options, value, onChange }) => <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ fontWeight: 600, marginBottom: 6 }}>{legend}</legend><div className="mu-row">{Object.entries(options).map(([k, l]) => <Button key={k} variant={value.includes(k) ? 'secondary' : 'ghost'} aria-pressed={value.includes(k)} onClick={() => onChange(value.includes(k) ? value.filter(x => x !== k) : [...value, k])}>{value.includes(k) ? '✓ ' : ''}{l}</Button>)}</div></fieldset>;

const MyProfile: React.FC = () => {
  const [p, setP] = useState<Partial<Profile> | null>(null), [fields, setFields] = useState<string[]>([]), [helps, setHelps] = useState<string[]>([]), [on, setOn] = useState(true), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  useEffect(() => { let live = true; museionApi.profile().then(({ profile: x }) => { if (!live) return; setP(x ?? {}); if (x) { setFields(x.disciplines); setHelps(x.helps); setOn(x.open === 'YES'); } }, e => live && setErr(e.message)); return () => { live = false; }; }, []);
  if (!p) return <Problem>{err}</Problem>;
  return <form className="mu-form" style={{ maxWidth: 640 }} onSubmit={async e => { e.preventDefault(); setErr(''); setMsg(''); const f = Object.fromEntries(new FormData(e.currentTarget)); try { await museionApi.saveProfile({ headline: f.headline, place: f.place, skills: split(f.skills), disciplines: fields, helps, open: on }); setMsg('Saved.'); } catch (x: any) { setErr(x.message); } }}>
    <p className="mu-dim">When someone asks for help you offer, they see your name, this line and why you fit. Nothing else is shown.</p>
    <Input name="headline" label="One line about your work" defaultValue={p.headline} placeholder="Fatigue testing of welded steel" required maxLength={160} /><Input name="place" label="Where you work (optional)" defaultValue={p.place} maxLength={120} />
    <Checks legend="Fields" options={NAMES} value={fields} onChange={v => setFields(v.slice(0, 6))} />
    <Input name="skills" label="Skills" hint="Separate with commas" defaultValue={p.skills?.join(', ')} />
    <Checks legend="I can offer" options={{ COLLABORATOR: 'Working together', REVIEWER: 'Reviewing', REPLICATION: 'Repeating studies', EQUIPMENT: 'Equipment or lab time', DATA: 'Data', VOLUNTEERS: 'Volunteering' } satisfies Partial<Record<HelpKind, string>>} value={helps} onChange={setHelps} />
    <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--pj-magenta)' }} />Let researchers find me</label>
    <Problem>{err}</Problem><div className="mu-row"><Button type="submit" variant="primary">Save</Button><span role="status">{msg}</span></div>
  </form>;
};
const People: React.FC<{ uid?: string }> = ({ uid }) => {
  const [rows, setRows] = useState<RequestView[] | null>(null), [err, setErr] = useState(''), [kind, setKind] = useState(''), [making, setMaking] = useState(false), [need, setNeed] = useState('QUESTION'), [field, setField] = useState(''), [formErr, setFormErr] = useState(''), [mine, setMine] = useState<ProjectCard[]>([]), [project, setProject] = useState('');
  const load = useCallback(() => { setErr(''); museionApi.requests({ kind }).then(r => setRows(r.requests), e => setErr(e.message)); }, [kind]);
  useEffect(load, [load]);
  useEffect(() => { if (uid) museionApi.projects().then(r => setMine(r.projects.filter(p => p.role !== 'OBSERVER')), () => {}); }, [uid]);
  return <>
    <div className="mu-row" style={{ justifyContent: 'space-between', marginBottom: 16 }}><h2>Questions and requests</h2>{uid && !making && <Button variant="primary" icon={<Plus />} onClick={() => setMaking(true)}>Ask</Button>}</div>
    {!uid && <p>Sign in to ask or answer.</p>}
    {making && <form className="mu-box mu-form" style={{ marginBottom: 20 }} onSubmit={async e => { e.preventDefault(); setFormErr(''); const f = Object.fromEntries(new FormData(e.currentTarget)); try { await museionApi.request({ kind: need, discipline: field, title: f.title, detail: f.detail, skills: split(f.skills), projectId: project || undefined }); setMaking(false); setKind(''); load(); } catch (x: any) { setFormErr(x.message); } }}>
      <Select label="What do you need?" value={need} onChange={setNeed} options={HELP} /><Select label="Field" value={field} onChange={setField} options={NAMES} placeholder="Choose a field" />
      <Input name="title" label={need === 'QUESTION' ? 'Your question' : 'In a few words'} required maxLength={160} /><Textarea name="detail" label="A bit more" hint="Everyone can read this" rows={3} required />
      {need !== 'QUESTION' && <><Input name="skills" label="Skills that would help" hint="Separate with commas" />{mine.length > 0 && <Select label="For a project (optional)" value={project} onChange={setProject} options={{ '': 'None', ...Object.fromEntries(mine.map(p => [p.id, p.title])) }} />}</>}
      <Problem>{formErr}</Problem><div className="mu-row"><Button type="submit" variant="primary">Post it</Button><Button variant="ghost" onClick={() => setMaking(false)}>Cancel</Button></div>
    </form>}
    <div style={{ maxWidth: 320, marginBottom: 14 }}><Select label="Show" value={kind} onChange={setKind} options={{ '': 'Everything', ...HELP }} /></div>
    <Problem>{err}</Problem>
    {rows?.map(r => <Ask key={r.id} r={r} uid={uid} onChange={x => setRows(rows.map(y => (y.id === x.id ? x : y)))} />)}
    {rows?.length === 0 && <p className="mu-dim">Nothing here yet.</p>}
  </>;
};

type Tab = 'home' | 'projects' | 'people' | 'me' | 'campus';
const Workspace: React.FC<{ uid?: string; start?: ResearchStart; onBack: () => void; onTool: (t: 'integrity' | 'review') => void }> = ({ uid, start, onBack, onTool }) => {
  const [open, setOpen] = useState<{ id: string; p?: Project; tab?: string } | null>(start?.project ? { id: start.project, tab: start.tab } : null), [tab, setTab] = useState<Tab>(start?.people ? 'people' : start?.join ? 'projects' : 'home');
  const [how, setHow] = useState<{ k: How; file?: File; n: number } | null>(null), [desk, setDesk] = useState<{ d: Desk; files?: File[] } | null>(null);
  useEffect(() => { const away = () => savePlace(), names = ['plajah:openTela', 'plajah:openPlan', 'plajah:openArticleEditor', 'plajah:openPublicationStudio', 'plajah:open-podcast-studio', 'plajah:open-experience']; for (const n of names) window.addEventListener(n, away); return () => { for (const n of names) window.removeEventListener(n, away); }; }, []);
  useEffect(() => { document.getElementById('root')?.querySelector('.mu')?.scrollIntoView?.({ block: 'start' }); }, [open?.id, desk?.d]);
  if (start?.review) return <ReviewerView token={start.review} onBack={onBack} />;
  if (open) return <ProjectScreen key={open.id} id={open.id} first={open.p} startTab={open.tab} onBack={() => setOpen(null)} />;
  if (desk) return <div className="mu mu-wide"><Page title={desk.d === 'stats' ? 'Test and fit' : 'Pictures used twice'} lead={desk.d === 'stats' ? 'Compare groups, fit a curve or chart survival. Your data stays on this device.' : 'Check your figures before someone else does.'} onBack={() => setDesk(null)}>{desk.d === 'stats' ? <React.Suspense fallback={<p className="mu-dim">Loading…</p>}><StatsDesk uid={uid} first={desk.files?.[0]} /></React.Suspense> : <ImageCheck start={desk.files} />}</Page></div>;
  const go = (id: string, p?: Project, t?: string) => setOpen({ id, p, tab: t }), begin = (k: How, file?: File) => { setHow({ k, file, n: Date.now() }); setTab('projects'); };
  const tabs: [Tab, string][] = [['home', 'Home'], ['projects', 'Projects'], ['people', 'Ask and help'], ...(uid ? [['me', 'What I offer'], ['campus', 'You and your campus']] as [Tab, string][] : [])];
  return <div className="mu"><Page title="Research" lead="Plan it, run it and prove it, with people from any university, company or kitchen table." onBack={onBack}>
    <Tabs<Tab> label="Research" items={tabs} value={tab} onChange={t => { setHow(null); setTab(t); }} />
    <div role="tabpanel">{tab === 'home' && <Home uid={uid} onOpen={go} onStart={begin} onPrism={f => begin('prism', f)} onPeople={() => setTab('people')} onTool={onTool} onDesk={(d, s) => setDesk({ d, files: s?.files })} onExplore={onBack} />}{tab === 'projects' && <Projects key={how?.n} how={how?.k} prism={how?.file} uid={uid} onOpen={go} />}{tab === 'people' && <People uid={uid} />}{tab === 'me' && <MyProfile />}{tab === 'campus' && <You onOpen={id => go(id)} />}</div>
  </Page></div>;
};
export default Workspace;
