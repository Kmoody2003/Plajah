// One research project: what to do next, its live data, the team, and a record anyone can check.
import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import { museionApi, type Project } from '../../../services/museion/client';
import { firstBreak, type LedgerEntry } from '../../../services/museion/ledger';
import { proofHolds, type PublicProof } from '../../../services/ledger/publicProof';
import { LINKS, LOGS, ROLES, STAGES, type Stage } from '../../../services/museion/project';
import { FIELD } from '../../../data/museion/fields';
import { Badge, Page, Problem, Select, Tabs, safeUrl, when, whenExact } from '../research/parts';
import { LiveCanvas } from './LiveCanvas';
import { computeDocsOf, keepInNotebook, myNotes, noteText, openCompute, openDoc, openPlan, openPlanDocument } from './tools';

type P = Project['project'];
type Tab = 'work' | 'data' | 'team' | 'record';
const NEXT: Record<Stage, [string, string, Tab, string]> = {
  QUESTION: ['Fix your plan', 'Say what you expect and what would prove you wrong.', 'work', 'Write the plan'],
  PLAN: ['Fix your plan', 'Say what you expect, and what would prove you wrong, before any data arrives.', 'work', 'Write the plan'],
  COLLECT: ['Bring in your readings', 'Connect an instrument, use a public feed, or type them in. Then make a figure.', 'data', 'Open live data'],
  ANALYSE: ['Write it up', 'Write in Tutto or anywhere you like, then link the draft here so the team works from one copy.', 'work', 'Link the draft'],
  WRITE: ['Ask for a review', 'Submit it to Peer Review, then link the paper here.', 'work', 'Link the paper'],
  REVIEW: ['Share the project', 'Make it public, so readers can check your plan, readings and figures.', 'team', 'Sharing'],
  SHARE: ['This project is public', 'Anyone can check its plan, readings, figures and record.', 'record', 'See the record'],
};
/** A form that sends its fields, reports trouble in place, and clears itself when it worked. */
const Send: React.FC<{ go: (f: any) => Promise<unknown>; label: string; children: React.ReactNode; primary?: boolean }> = ({ go, label, children, primary }) => {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <form className="mu-form" onSubmit={async e => {
    e.preventDefault(); const el = e.currentTarget; setErr(''); setBusy(true);
    try { await go(Object.fromEntries(new FormData(el))); el.reset(); } catch (x: any) { setErr(x?.message || 'Something went wrong. Try again.'); }
    setBusy(false);
  }}>{children}<Problem>{err}</Problem><div><Button type="submit" variant={primary ? 'primary' : 'secondary'} loading={busy}>{label}</Button></div></form>;
};
type Act = (what: string, b: object) => Promise<P>;

/** Writing, tasks and sums live in Tutto and Plan. These open the same documents those apps do. */
const Tools: React.FC<{ p: P; uid: string }> = ({ p, uid }) => {
  const [docs, setDocs] = useState<{ id: string; title: string; updatedAt: number }[]>([]), [err, setErr] = useState(''), [busy, setBusy] = useState('');
  useEffect(() => { let on = true; computeDocsOf(p.id).then(d => on && setDocs(d), () => {}); return () => { on = false; }; }, [p.id]);
  const go = async (what: string, f: () => Promise<void>) => { setErr(''); setBusy(what); try { await f(); } catch (e: any) { setErr(e?.message || 'That did not open. Try again.'); } setBusy(''); };
  return <section style={{ marginBottom: 36 }}><h2>Work on it</h2>
    <div className="mu-line"><div><b>Project document</b><p className="mu-dim">The brief and the task list, as one page in Tutto.</p></div><Button loading={busy === 'doc'} onClick={() => void go('doc', () => openPlanDocument(p.planId!))}>Open in Tutto</Button></div>
    <div className="mu-line"><div><b>Compute</b><p className="mu-dim">Solve, chart and simulate, with this project’s live readings by name.</p></div><Button loading={busy === 'sum'} onClick={() => void go('sum', () => openCompute(uid, `${p.title}: Compute`, undefined, { id: p.id, title: p.title }))}>New Compute</Button></div>
    {docs.slice(0, 5).map(d => <div className="mu-line" key={d.id}><div><b>{d.title}</b><p className="mu-dim">Compute, changed {when(d.updatedAt)}</p></div><Button variant="ghost" onClick={() => openDoc(d.id)}>Open</Button></div>)}
    <Problem>{err}</Problem>
  </section>;
};
const day = (ymd: string) => new Date(`${ymd}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const Todo: React.FC<{ p: P; act: Act }> = ({ p, act }) => {
  const [err, setErr] = useState(''), send = (b: object) => { setErr(''); act('tasks', b).catch(e => setErr(e.message)); };
  return <>
    <div className="mu-row" style={{ justifyContent: 'space-between' }}><h2>To do</h2>{p.planId && <Button variant="ghost" onClick={() => openPlan(p.planId!)}>Open in Plan</Button>}</div>
    {p.tasks === null && <p className="mu-dim" style={{ margin: '10px 0' }}>Plan is not answering, so tasks can’t be shown right now.</p>}
    {p.tasks?.length === 0 && <p className="mu-dim" style={{ margin: '10px 0' }}>Tasks you add here also show in Plan, and on the Today list of whoever they are for.</p>}
    <ul className="mu-list" style={{ margin: '10px 0' }}>{p.tasks?.map(t => <li key={t.id} className="mu-line" style={{ flexWrap: 'nowrap', padding: '4px 0' }}><label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={t.done} onChange={e => send({ id: t.id, done: e.target.checked })} style={{ width: 20, height: 20, flex: 'none', accentColor: 'var(--pj-magenta)' }} /><span><span style={{ textDecoration: t.done ? 'line-through' : undefined }}>{t.text}</span><span className="mu-dim" style={{ display: 'block', fontSize: 14 }}>{[t.who, t.due && `due ${day(t.due)}`, t.status === 'doing' && 'in progress', t.status === 'waiting' && 'waiting'].filter(Boolean).join(' · ')}</span></span></label><Button variant="ghost" aria-label={`Remove ${t.text}`} onClick={() => send({ id: t.id, remove: true })}>Remove</Button></li>)}</ul>
    <Problem>{err}</Problem>
    <Send label="Add" go={f => act('tasks', f)}><Input name="text" label="New task" required /><Input name="who" label="Who (optional)" list="mu-team" /><Input name="due" label="Due (optional)" type="date" /><datalist id="mu-team">{p.members.map((m, i) => <option key={i} value={m.name} />)}</datalist></Send>
  </>;
};
const LabLog: React.FC<{ p: P; uid: string; act: Act }> = ({ p, uid, act }) => {
  const [kind, setKind] = useState('NOTE'), [text, setText] = useState(''), [keep, setKeep] = useState(true), [from, setFrom] = useState(''), notes = myNotes(uid, p);
  return <>
    <h2 style={{ marginTop: 40 }}>Lab log</h2>
    <div style={{ margin: '14px 0' }}><Send label="Add to the log" go={async () => { const next = await act('logs', { text, kind }); if (keep && !from) keepInNotebook(uid, next); setText(''); setFrom(''); }}>
      <Select label="Kind" value={kind} onChange={setKind} options={LOGS} />
      {notes.length > 0 && <Select label="Start from my notebook (optional)" value={from} onChange={id => { setFrom(id); const n = notes.find(x => x.id === id); if (n) setText(noteText(n)); }} options={{ '': 'None', ...Object.fromEntries(notes.map(n => [n.id, (n.title || n.content).slice(0, 60)])) }} />}
      <Textarea name="text" label="What happened?" rows={3} required maxLength={4000} value={text} onChange={e => setText(e.target.value)} />
      {!from && <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--pj-magenta)' }} />Keep a copy in my notebook</label>}
      <p className="mu-dim" style={{ fontSize: 14 }}>The team can read the log, and entries can’t be changed. Your notebook stays private.</p>
    </Send></div>
    {[...p.logs].reverse().slice(0, 30).map(l => <div key={l.id} className="mu-line"><div><b>{LOGS[l.kind]}</b><p style={{ whiteSpace: 'pre-wrap' }}>{l.text}</p><p className="mu-dim" style={{ fontSize: 14 }}>{l.by}, {whenExact(l.at)}</p></div></div>)}
  </>;
};

const Work: React.FC<{ p: P; can: boolean; act: Act }> = ({ p, can, act }) => {
  const plan = p.plans[p.plans.length - 1], [editing, setEditing] = useState(false), uid = p.members.find(m => m.me)?.uid ?? '', [link, setLink] = useState('DRAFT');
  return <div className="mu-split">
    <section style={{ flex: '3 1 420px', minWidth: 0 }}>
      {can && <Tools p={p} uid={uid} />}
      <h2>Research plan</h2>
      {plan && !editing && <div style={{ marginTop: 12 }}>
        <Badge tone={plan.beforeData ? 'good' : 'warn'}>{plan.beforeData ? 'Fixed before any data arrived' : 'Fixed after data had arrived'}</Badge>
        <dl style={{ margin: '14px 0 0', display: 'grid', gap: 12 }}>{([['We expect', plan.expected], ['We are wrong if', plan.wrongIf], ['How we will do it', plan.method], ['Why it changed', plan.why]] as const).filter(x => x[1]).map(([k, v]) => <div key={k}><dt style={{ fontWeight: 700 }}>{k}</dt><dd style={{ margin: '2px 0 0', whiteSpace: 'pre-wrap', maxWidth: '68ch' }}>{v}</dd></div>)}</dl>
        <p className="mu-dim" style={{ marginTop: 12 }}>Version {plan.v}, by {plan.by}, {whenExact(plan.at)}{p.plans.length > 1 ? '. Earlier versions are kept in the record.' : ''}</p>
        {can && <Button style={{ marginTop: 12 }} onClick={() => setEditing(true)}>Change the plan</Button>}
      </div>}
      {!plan && !can && <p className="mu-dim" style={{ marginTop: 10 }}>No plan has been fixed.</p>}
      {can && (!plan || editing) && <div style={{ marginTop: 14 }}><Send label={plan ? 'Fix the new version' : 'Fix this plan'} primary go={async f => { await act('plan', f); setEditing(false); }}>
        <Textarea name="expected" label="What do you expect to find?" rows={2} required defaultValue={plan?.expected} />
        <Textarea name="wrongIf" label="What would show you are wrong?" rows={2} required defaultValue={plan?.wrongIf} />
        <Textarea name="method" label="How will you do it?" hint="Samples, controls, instruments and the test you will use" rows={5} required defaultValue={plan?.method} />
        {plan && <Textarea name="why" label="Why is it changing?" rows={2} required />}
        <p className="mu-dim">Once fixed, a version can’t be edited. You can add a new one and say why.</p>
      </Send></div>}
      {(can || p.links.length > 0) && <h2 style={{ marginTop: 40 }}>Drafts, code and papers</h2>}
      {p.links.map(l => <div className="mu-line" key={l.id}><div><b>{l.label}</b><p className="mu-dim">{LINKS[l.kind]} · {l.by}, {when(l.at)}</p></div><Button as="a" variant="ghost" href={safeUrl(l.url)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>Open</Button></div>)}
      {can && <div style={{ marginTop: 14 }}><Send label="Link it" go={f => act('links', { ...f, kind: link })}><Select label="What is it?" value={link} onChange={setLink} options={LINKS} /><Input name="label" label="Name" required /><Input name="url" label="Web address" type="url" placeholder="https://" required /></Send></div>}
    </section>
    {can && <section style={{ flex: '2 1 300px', minWidth: 0 }}>
      <Todo p={p} act={act} />
      <LabLog p={p} uid={uid} act={act} />
    </section>}
  </div>;
};

const Team: React.FC<{ p: P; act: Act }> = ({ p, act }) => {
  const [err, setErr] = useState(''), [sure, setSure] = useState(''), lead = p.role === 'LEAD', run = (w: string, b: object) => { setErr(''); setSure(''); act(w, b).catch(e => setErr(e.message)); };
  return <div className="mu-split">
    <section style={{ flex: '3 1 400px', minWidth: 0 }}><h2 style={{ marginBottom: 10 }}>People</h2>
      {p.members.map((m, i) => <div className="mu-line" key={m.uid ?? i}><div><b>{m.name}{m.me ? ' (you)' : ''}</b><p className="mu-dim">{ROLES[m.role]}, since {when(m.at)}</p></div>
        {lead && m.uid && !m.me && <div className="mu-row"><Select label={`Role for ${m.name}`} value={m.role} onChange={role => run('members', { uid: m.uid, role })} options={ROLES} />{sure === m.uid ? <Button variant="danger" onClick={() => run('members', { uid: m.uid, remove: true })}>Yes, remove</Button> : <Button variant="ghost" onClick={() => setSure(m.uid!)}>Remove</Button>}</div>}</div>)}
      <Problem>{err}</Problem>
    </section>
    {lead && <section style={{ flex: '2 1 300px', minWidth: 0 }}>
      <h2>Invite</h2><p className="mu-dim" style={{ margin: '10px 0' }}>Anyone with this code can join and see everything in the project.</p>
      <code className="mu-code" style={{ fontSize: 18 }}>{p.inviteCode}</code>
      <div className="mu-row" style={{ marginTop: 10 }}><Button onClick={() => navigator.clipboard?.writeText(p.inviteCode ?? '')}>Copy the code</Button><Button variant="ghost" onClick={() => run('invite', {})}>Make a new one</Button></div>
      <h2 style={{ marginTop: 36 }}>Sharing</h2>
      <p className="mu-dim" style={{ margin: '10px 0' }}>{p.visibility === 'PUBLIC' ? 'Anyone can see the plan, readings, figures, links, team names and record. Tasks and notes stay with the team.' : 'Only the team can see this project. Making it public shows the plan, readings, figures, links, team names and record. Tasks and notes stay with the team.'}</p>
      <Button onClick={() => run('visibility', { public: p.visibility !== 'PUBLIC' })}>{p.visibility === 'PUBLIC' ? 'Make it private' : 'Make it public'}</Button>
    </section>}
  </div>;
};

const DID: Record<string, string> = { STARTED: 'started the project', PLAN_FIXED: 'fixed the plan', PLAN_CHANGED: 'changed the plan', NOTE: 'added a note', DECISION: 'recorded a decision', PROBLEM: 'reported a problem', LINKED: 'linked something', SOURCE_CONNECTED: 'connected a source', SOURCE_STOPPED: 'stopped a source', SOURCE_RESTARTED: 'started a source again', KEY_REPLACED: 'replaced an instrument key', FIGURE_MADE: 'made a figure', JOINED: 'joined', LEFT: 'removed a person', ROLE: 'changed a role', MADE_PUBLIC: 'made the project public', MADE_PRIVATE: 'made the project private' };
const Entry: React.FC<{ e: LedgerEntry }> = ({ e }) => {
  const [proof, setProof] = useState<PublicProof | null | undefined>(undefined), [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const look = async () => { setBusy(true); setErr(''); try { const { proof: x } = await museionApi.proof(e.hash); setOk(!!x && (await proofHolds(x))); setProof(x); } catch (x: any) { setErr(x.message); } setBusy(false); };
  const n = proof?.epoch?.n;
  return <li className="mu-line"><div><b>{e.by} {DID[e.kind] ?? e.kind.toLowerCase().replaceAll('_', ' ')}</b><p className="mu-dim" style={{ fontSize: 14 }}>{whenExact(e.at)}</p></div>
    {proof === undefined && <Button loading={busy} onClick={look} aria-label={`Check the public proof: ${e.by} ${DID[e.kind] ?? ''}`}>Check the proof</Button>}
    {err && <Badge tone="warn">{err}</Badge>}
    {proof === null && <Badge>No public proof</Badge>}
    {proof?.state === 'OPEN' && <Badge>Waiting for the next hourly timestamp</Badge>}
    {proof?.epoch && !ok && <Badge tone="bad">The proof does not match</Badge>}
    {proof?.epoch && ok && <div className="mu-row">{proof.state === 'CONFIRMED' ? <Badge tone="good">In Bitcoin block {proof.epoch.block!.height.toLocaleString()}, {when(proof.epoch.block!.time)}</Badge> : <Badge tone="info">Sent, waiting for Bitcoin</Badge>}
      <Button as="a" variant="ghost" href={`/api/museion/epochs/${n}/file`} download>Proof file</Button><Button as="a" variant="ghost" href={`/api/museion/epochs/${n}/ots`} download>Timestamp</Button></div>}
  </li>;
};
const Record: React.FC<{ p: P }> = ({ p }) => {
  const [broke, setBroke] = useState<number | null>(null);
  useEffect(() => { let on = true; firstBreak(p.ledger).then(x => on && setBroke(x)); return () => { on = false; }; }, [p.ledger]);
  return <><h2>Record</h2>
    <p style={{ margin: '12px 0 14px', maxWidth: '66ch' }}>Each entry is locked to the one before it. About once an hour, a fingerprint of new entries is timestamped in Bitcoin, so not even Plajah can change them unseen. No names or data leave Plajah.</p>
    {broke !== null && (broke < 0 ? <Badge tone="good">Record unbroken, checked in your browser</Badge> : <Badge tone="bad">Entry {broke + 1} was changed</Badge>)}
    <p className="mu-dim" style={{ margin: '14px 0', maxWidth: '66ch' }}>This proves when something was recorded and that it has not changed since. It does not prove the work is right. Peer Review and repeat studies are for that.</p>
    <ol className="mu-list">{[...p.ledger].reverse().map(e => <Entry key={e.hash} e={e} />)}</ol>
  </>;
};

export const ProjectScreen: React.FC<{ id: string; onBack: () => void; first?: Project | null }> = ({ id, onBack, first }) => {
  const [got, setGot] = useState<Project | null>(first ?? null), [err, setErr] = useState(''), [tab, setTab] = useState<Tab>('work');
  useEffect(() => { let on = true; museionApi.project(id).then(r => on && setGot(r), e => on && setErr(e.message)); return () => { on = false; }; }, [id]);
  if (!got) return <Page title="Project" lead={err ? '' : 'Loading…'} onBack={onBack}><Problem>{err}</Problem></Page>;
  const p = got.project, can = p.role === 'LEAD' || p.role === 'MEMBER', now = STAGES.findIndex(s => s[0] === p.stage), next = NEXT[p.stage];
  const act: Act = async (what, b) => { const r = await museionApi.act(id, what, b); setGot(r); return r.project; };
  return <div className="mu mu-wide"><Page title={p.title} lead={p.question} onBack={onBack}>
    <div className="mu-row" style={{ margin: '-8px 0 24px' }}><Badge>{FIELD[p.discipline]?.label ?? 'Other'}</Badge><Badge tone={p.visibility === 'PUBLIC' ? 'good' : 'quiet'}>{p.visibility === 'PUBLIC' ? 'Public' : 'Private to the team'}</Badge></div>
    <ol className="mu-list mu-stages" aria-label="Stages">{STAGES.map(([k, l], i) => <li key={k} data-on={i <= now ? '' : undefined} aria-current={i === now ? 'step' : undefined}>{l}</li>)}</ol>
    {can && <div className="mu-line" style={{ borderTop: 0, margin: '18px 0 26px', padding: 0 }}><div><h3>{next[0]}</h3><p className="mu-dim">{next[1]}</p></div>{tab !== next[2] && <Button onClick={() => setTab(next[2])}>{next[3]}</Button>}</div>}
    <Tabs<Tab> label="Project" items={[['work', 'Plan and work'], ['data', 'Live data'], ['team', 'Team'], ['record', 'Record']] as const} value={tab} onChange={setTab} />
    <div role="tabpanel">
      {tab === 'work' && <Work p={p} can={can} act={act} />}
      {tab === 'data' && <LiveCanvas p={p} can={can} onProject={setGot} />}
      {tab === 'team' && <Team p={p} act={act} />}
      {tab === 'record' && <Record p={p} />}
    </div>
  </Page></div>;
};
