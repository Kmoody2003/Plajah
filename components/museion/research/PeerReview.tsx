// Peer Review: find work that needs reviewers, read a paper with its whole history, review it, repeat it, or ask
// the author a question. Everything shown comes from routes/museion.ts.
import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileCheck2, Plus } from 'lucide-react';
import { Button, Input, Surface, Textarea } from '../../ui';
import { museionApi, type Seal } from '../../../services/museion/client';
import { saveFile } from '../workspace/saveFile';
import { digestOf, firstBreak } from '../../../services/museion/ledger';
import {
  CONCERNS, CRITERIA, DISCIPLINES, KINDS, OUTCOMES, VERDICTS,
  type ContributorRecord, type Criterion, type Mark, type PaperCard, type PaperView, type Reply, type Standing, type Version,
} from '../../../services/museion/review';
import { Badge, muted, Page, Problem, safeUrl, Select, Tabs, when, whenExact, type Tone } from './parts';

const STAGE: Record<Standing['stage'], Tone> = { REVIEWED: 'good', IN_REVIEW: 'info', AWAITING: 'quiet', CHANGES_ASKED: 'warn', WITHDRAWN: 'bad' };
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
const body: React.CSSProperties = { margin: '6px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: 720 };
const grid: React.CSSProperties = { display: 'grid', gap: 16 };

const StandingBadges: React.FC<{ s: Standing }> = ({ s }) => {
  const { CONFIRMED: c, PARTIAL: p, FAILED: f } = s.replications;
  return <>
    <Badge tone={STAGE[s.stage]}>{s.label}</Badge>
    {!!c && <Badge tone="good">Repeated {c}×</Badge>}
    {!!p && <Badge tone="warn">Partly repeated {p}×</Badge>}
    {!!f && <Badge tone="bad">Different result {f}×</Badge>}
    {!!s.openQuestions && <Badge tone="warn">{s.openQuestions} open question{s.openQuestions > 1 ? 's' : ''}</Badge>}
  </>;
};

/** One form at a time, with its own error and busy state. */
const Form: React.FC<{ title: string; note?: string; submit: string; onSubmit: () => Promise<void>; onCancel?: () => void; children: React.ReactNode }> = ({ title, note, submit, onSubmit, onCancel, children }) => {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  return <Surface as="form" onSubmit={async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(''); try { await onSubmit(); } catch (x: any) { setErr(x.message); setBusy(false); } }}>
    <h2 className="type-title-lg" style={{ margin: 0 }}>{title}</h2>
    {note && <p className="type-body-md" style={{ ...muted, margin: '6px 0 0', maxWidth: 640 }}>{note}</p>}
    <div style={{ ...grid, marginTop: 18 }}>{children}</div>
    <Problem>{err}</Problem>
    <div style={{ ...row, marginTop: 18 }}><Button type="submit" variant="primary" loading={busy}>{submit}</Button>{onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}</div>
  </Surface>;
};
const Signed: React.FC<{ value: boolean; onChange: (v: boolean) => void; what: string }> = ({ value, onChange, what }) => (
  <label className="type-body-md" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
    <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} style={{ width: 20, height: 20, marginTop: 2, accentColor: 'var(--pj-magenta)' }} />
    <span>Show my name on this {what}<span className="type-body-sm" style={{ ...muted, display: 'block' }}>If you turn this off, neither the author nor readers see who you are. Plajah keeps your account on file to handle abuse. Leave out details that identify you.</span></span>
  </label>
);
const useFields = <T extends object>(init: T) => { const [f, set] = useState(init); return [f, (k: keyof T) => (e: React.ChangeEvent<any> | string | boolean) => set(p => ({ ...p, [k]: typeof e === 'object' ? e.target.value : e }))] as const; };

// ── Submitting ───────────────────────────────────────────────────────────────
interface NotebookLike { id: string; title: string; content: string; experiment?: { hypothesis: string; method: string; results: string; conclusion: string } }
function notebook(uid?: string): NotebookLike[] {
  try { return (JSON.parse(localStorage.getItem(`labsNotebook_${uid || 'guest'}`) || '[]') as NotebookLike[]).filter(e => e.title && (e.experiment || (e.content || '').length > 100)).slice(0, 50); } catch { return []; }
}
const fromNotebook = (e: NotebookLike) => (e.experiment ? [['Hypothesis', e.experiment.hypothesis], ['Method', e.experiment.method], ['Results', e.experiment.results], ['Conclusion', e.experiment.conclusion]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n\n') : e.content).slice(0, 8000);

const SubmitForm: React.FC<{ uid?: string; previous?: PaperView; onDone: (p: PaperView) => void; onCancel: () => void; onCheck: () => void }> = ({ uid, previous, onDone, onCancel, onCheck }) => {
  const last: Partial<Version> = previous?.versions[previous.versions.length - 1] ?? {};
  const [f, set] = useFields({ title: last.title ?? '', abstract: last.abstract ?? '', kind: '', discipline: '', coauthors: '', paperUrl: last.paperUrl ?? '', dataUrl: last.dataUrl ?? '', codeUrl: last.codeUrl ?? '', aiUse: last.aiUse ?? '', conflicts: last.conflicts ?? '', changes: '' });
  const [seals, setSeals] = useState<Seal[]>([]), [picked, setPicked] = useState<string[]>(last.seals ?? []), [notes] = useState(() => (previous ? [] : notebook(uid)));
  useEffect(() => { museionApi.seals().then(r => setSeals(r.seals)).catch(() => {}); }, []);
  const send = async () => {
    const b = { ...f, seals: picked, coauthors: f.coauthors.split(',').map(s => s.trim()).filter(Boolean) };
    onDone((previous ? await museionApi.version(previous.id, b) : await museionApi.submit(b)).paper);
  };
  return <Form title={previous ? 'Post a new version' : 'Submit your work'} submit={previous ? 'Post version' : 'Submit for review'} onSubmit={send} onCancel={onCancel}
    note={previous ? 'The old version and its reviews stay readable. Reviewers will be asked to look again.' : 'This is public as soon as you submit. Failed experiments and null results are welcome.'}>
    {!!notes.length && <Select label="Start from your Lab Notebook" value="" placeholder="Choose an entry" options={Object.fromEntries(notes.map(e => [e.id, e.title]))} onChange={id => { const e = notes.find(x => x.id === id); if (e) { set('title')(e.title); set('abstract')(fromNotebook(e)); } }} />}
    {!previous && <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Select label="Kind of work" value={f.kind} onChange={set('kind')} options={KINDS} placeholder="Choose" />
      <Select label="Field" value={f.discipline} onChange={set('discipline')} options={DISCIPLINES} placeholder="Choose" />
    </div>}
    <Input label="Title" value={f.title} onChange={set('title')} maxLength={300} />
    {!previous && <Input label="Co-authors" value={f.coauthors} onChange={set('coauthors')} placeholder="Separate names with commas" />}
    {previous && <Textarea label="What changed" rows={3} value={f.changes} onChange={set('changes')} />}
    <Textarea label="Summary" rows={8} value={f.abstract} onChange={set('abstract')} maxLength={8000} hint="What you asked, what you did, what you found, and how sure you are." />
    <Input label="Link to the full paper" type="url" value={f.paperUrl} onChange={set('paperUrl')} placeholder="https://" />
    <Input label="Link to the raw data" type="url" value={f.dataUrl} onChange={set('dataUrl')} placeholder="https://" hint="Papers with open data can be checked and repeated by others." />
    <Input label="Link to the code" type="url" value={f.codeUrl} onChange={set('codeUrl')} placeholder="https://" />
    {!!seals.length && <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="type-label-lg" style={{ marginBottom: 8 }}>Attach your sealed files</legend>
      {seals.slice(0, 20).map(s => <label key={s.sha256} className="type-body-md" style={{ display: 'flex', gap: 10, padding: '6px 0', cursor: 'pointer' }}><input type="checkbox" checked={picked.includes(s.sha256)} onChange={e => setPicked(p => (e.target.checked ? [...p, s.sha256] : p.filter(x => x !== s.sha256)))} style={{ width: 20, height: 20, accentColor: 'var(--pj-magenta)' }} /><span>{s.label} <span style={muted}>sealed {when(s.at)}</span></span></label>)}
    </fieldset>}
    <Textarea label="How AI was used" rows={2} value={f.aiUse} onChange={set('aiUse')} placeholder="For example: edited the wording. No AI in data or analysis. Or: None" />
    <Textarea label="Conflicts of interest" rows={2} value={f.conflicts} onChange={set('conflicts')} placeholder="Funding, employment, or personal ties. Or: None" />
    <p className="type-body-md" style={{ ...muted, margin: 0 }}>Before you submit, <button type="button" onClick={onCheck} style={{ background: 'none', border: 0, padding: 0, color: 'var(--text-primary)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>check your references and data</button>.</p>
  </Form>;
};

// ── Reviewer forms ───────────────────────────────────────────────────────────
const MARKS: Record<Mark, string> = { YES: 'Yes', PARTLY: 'Partly', NO: 'No', NOT_CHECKED: 'I did not check' };
const ReviewForm: React.FC<{ p: PaperView; onDone: (p: PaperView) => void; onCancel: () => void }> = ({ p, onDone, onCancel }) => {
  const [f, set] = useFields({ verdict: '', strengths: '', problems: '', conflicts: '', aiUse: '', signed: true });
  const [marks, setMarks] = useState<Partial<Record<Criterion, string>>>({});
  return <Form title="Write a review" submit="Post review" onCancel={onCancel} onSubmit={async () => onDone((await museionApi.review(p.id, { ...f, marks, version: p.versions.length })).paper)}
    note="Say only what you checked. “I did not check” is a good answer, because it tells readers what still needs eyes.">
    {(Object.keys(CRITERIA) as Criterion[]).map(k => <Select key={k} label={CRITERIA[k]} value={marks[k] ?? ''} onChange={v => setMarks(m => ({ ...m, [k]: v }))} options={MARKS} placeholder="Choose" />)}
    <Textarea label="What holds up" rows={4} value={f.strengths} onChange={set('strengths')} />
    <Textarea label="What needs work" rows={6} value={f.problems} onChange={set('problems')} hint="Point to the table, figure or line." />
    <Select label="Overall" value={f.verdict} onChange={set('verdict')} options={VERDICTS} placeholder="Choose" />
    <Input label="Your conflicts of interest" value={f.conflicts} onChange={set('conflicts')} placeholder="Or: None" />
    <Input label="How you used AI for this review" value={f.aiUse} onChange={set('aiUse')} placeholder="Or: None" />
    <Signed value={f.signed} onChange={set('signed')} what="review" />
  </Form>;
};
const ReplicationForm: React.FC<{ p: PaperView; onDone: (p: PaperView) => void; onCancel: () => void }> = ({ p, onDone, onCancel }) => {
  const [f, set] = useFields({ outcome: '', method: '', result: '', evidenceUrl: '', conflicts: '' });
  return <Form title="Report a replication" submit="Post replication" onCancel={onCancel} onSubmit={async () => onDone((await museionApi.replicate(p.id, f)).paper)} note="For when you ran the study or the analysis again. Your name is shown.">
    <Select label="What you found" value={f.outcome} onChange={set('outcome')} options={OUTCOMES} placeholder="Choose" />
    <Textarea label="What you did, and what you did differently" rows={5} value={f.method} onChange={set('method')} />
    <Textarea label="What you got" rows={4} value={f.result} onChange={set('result')} />
    <Input label="Link to your data or code" type="url" value={f.evidenceUrl} onChange={set('evidenceUrl')} placeholder="https://" />
    <Input label="Your conflicts of interest" value={f.conflicts} onChange={set('conflicts')} placeholder="Or: None" />
  </Form>;
};
const QuestionForm: React.FC<{ p: PaperView; onDone: (p: PaperView) => void; onCancel: () => void }> = ({ p, onDone, onCancel }) => {
  const [f, set] = useFields({ kind: '', text: '', evidenceUrl: '', signed: true });
  return <Form title="Ask the author a question" submit="Send question" onCancel={onCancel} onSubmit={async () => onDone((await museionApi.ask(p.id, f)).paper)}
    note="The author sees it first and has seven days to answer before it becomes public. Describe what you see and leave out why you think it happened.">
    <Select label="About" value={f.kind} onChange={set('kind')} options={CONCERNS} placeholder="Choose" />
    <Textarea label="Your question" rows={5} value={f.text} onChange={set('text')} placeholder="In Table 2, rows 5 to 13 repeat in rows 41 to 49. Were these measured twice?" />
    <Input label="Link to evidence" type="url" value={f.evidenceUrl} onChange={set('evidenceUrl')} placeholder="https://" />
    <Signed value={f.signed} onChange={set('signed')} what="question" />
  </Form>;
};

// ── A paper ──────────────────────────────────────────────────────────────────
const Answer: React.FC<{ reply?: Reply; canReply: boolean; onReply: (t: string) => Promise<void> }> = ({ reply, canReply, onReply }) => {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (reply) return <div style={{ marginTop: 14, paddingLeft: 14, borderLeft: '1px solid var(--pj-border-strong)' }}><p className="type-label-lg" style={{ margin: 0 }}>Author’s answer <span style={muted}>{when(reply.at)}</span></p><p className="type-body-md" style={body}>{reply.text}</p></div>;
  if (!canReply) return null;
  if (!open) return <div style={{ marginTop: 14 }}><Button size="sm" onClick={() => setOpen(true)}>Answer</Button></div>;
  return <div style={{ marginTop: 14 }}><Textarea label="Your answer" rows={4} value={text} onChange={e => setText(e.target.value)} hint="You can answer once. Post a new version to add more." /><Problem>{err}</Problem>
    <div style={{ ...row, marginTop: 10 }}><Button size="sm" variant="primary" loading={busy} onClick={async () => { setBusy(true); setErr(''); try { await onReply(text); } catch (e: any) { setErr(e.message); } setBusy(false); }}>Post answer</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div></div>;
};
/** Only the author sees this. People here said they would review; colleagues and co-authors are left out. */
const Reviewers: React.FC<{ id: string }> = ({ id }) => {
  const [people, setPeople] = useState<Awaited<ReturnType<typeof museionApi.reviewers>>['people'] | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState('');
  const go = async (what: string, f: () => ReturnType<typeof museionApi.reviewers>) => { setErr(''); setBusy(what); try { setPeople((await f()).people); } catch (e: any) { setErr(e.message); } setBusy(''); };
  return <Surface><h2 className="type-title-lg" style={{ margin: 0 }}>Find a reviewer</h2><p className="type-body-md" style={{ ...muted, margin: '6px 0 14px' }}>People who offered to review and know this subject. Your co-authors and anyone you share a project with are left out.</p>
    {!people && <Button loading={busy === 'find'} onClick={() => void go('find', () => museionApi.reviewers(id))}>Show who fits</Button>}
    {people?.length === 0 && <p className="type-body-md" style={{ margin: 0 }}>Nobody fits yet. Your paper stays open, and anyone here can review it.</p>}
    {people?.map(p => <div key={p.uid} style={{ borderTop: '1px solid var(--pj-border)', padding: '14px 0' }}><div style={{ ...row, justifyContent: 'space-between' }}><div style={{ flex: '1 1 240px' }}><strong>{p.name}</strong><p className="type-body-sm" style={{ ...muted, margin: '2px 0 0' }}>{[p.headline, p.place].filter(Boolean).join(' · ')}</p></div>{p.asked ? <Badge tone={p.asked.said ? 'quiet' : 'info'}>{p.asked.said ? 'Can’t do it this time' : `Asked ${when(p.asked.at)}`}</Badge> : <Button size="sm" loading={busy === p.uid} onClick={() => void go(p.uid, () => museionApi.askReviewer(id, p.uid))} aria-label={`Ask ${p.name} to review`}>Ask</Button>}</div><div style={{ ...row, marginTop: 8 }}>{p.reasons.map(x => <Badge key={x}>{x}</Badge>)}</div></div>)}<Problem>{err}</Problem></Surface>;
};
/** Authors who asked this person to review. */
const Asked: React.FC<{ uid?: string; onOpen: (id: string) => void }> = ({ uid, onOpen }) => {
  const [asks, setAsks] = useState<Awaited<ReturnType<typeof museionApi.asks>>['asks']>([]), [err, setErr] = useState(''); useEffect(() => { let on = true; if (uid) museionApi.asks().then(r => on && setAsks(r.asks), () => {}); return () => { on = false; }; }, [uid]); if (!asks.length) return null;
  return <Surface><h2 className="type-title-lg" style={{ margin: 0 }}>You have been asked to review</h2>{asks.map(a => <div key={a.paperId} style={{ ...row, justifyContent: 'space-between', borderTop: '1px solid var(--pj-border)', padding: '14px 0', marginTop: 12 }}><div style={{ flex: '1 1 240px' }}><strong>{a.title}</strong><p className="type-body-sm" style={{ ...muted, margin: '2px 0 0' }}>{a.from}, {when(a.at)}</p></div><div style={row}><Button size="sm" variant="primary" onClick={() => onOpen(a.paperId)} aria-label={`Read ${a.title}`}>Read it</Button><Button size="sm" variant="ghost" onClick={() => museionApi.declineAsk(a.paperId).then(() => setAsks(x => x.filter(y => y !== a)), e => setErr(e.message))} aria-label={`Say no to ${a.title}`}>Not this time</Button></div></div>)}<Problem>{err}</Problem></Surface>;
};
const LEDGER: Record<string, string> = { SUBMITTED: 'Submitted', NEW_VERSION: 'New version', REVIEW: 'Review', REPLICATION: 'Replication', QUESTION: 'Question', QUESTION_SETTLED: 'Question settled', AUTHOR_REPLY: 'Author answered', WITHDRAWN: 'Withdrawn', HIDDEN_BY_PLAJAH: 'Item hidden by Plajah', RESTORED_BY_PLAJAH: 'Item restored by Plajah' };
const History: React.FC<{ p: PaperView }> = ({ p }) => {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { let live = true; (async () => {
    const versions = p.ledger.filter(e => e.kind === 'SUBMITTED' || e.kind === 'NEW_VERSION');
    const same = await Promise.all(p.versions.map(async (v, i) => versions[i]?.digest === await digestOf(v)));
    const whole = (await firstBreak(p.ledger)) === -1;
    if (live) setOk(whole && same.every(Boolean));
  })(); return () => { live = false; }; }, [p]);
  return <Surface>
    <div style={{ ...row, justifyContent: 'space-between' }}><h2 className="type-title-lg" style={{ margin: 0 }}>History</h2>{ok !== null && <Badge tone={ok ? 'good' : 'bad'}>{ok ? 'Record is intact' : 'Record does not match'}</Badge>}</div>
    <p className="type-body-sm" style={{ ...muted, margin: '6px 0 0' }}>Each entry is locked to the one before it. Your browser just recalculated all {p.ledger.length}.</p>
    <ol style={{ listStyle: 'none', padding: 0, margin: '16px 0 0', display: 'grid', gap: 10 }}>{p.ledger.map(e => <li key={e.seq} className="type-body-md" title={e.hash}>{LEDGER[e.kind] ?? e.kind} by {e.by} <span className="type-body-sm" style={muted}>{whenExact(e.at)}</span></li>)}</ol>
  </Surface>;
};

const PaperPage: React.FC<{ id: string; uid?: string; onBack: () => void; onCheck: () => void; onPerson: (uid: string) => void }> = ({ id, uid, onBack, onCheck, onPerson }) => {
  const [p, setP] = useState<PaperView | null>(null), [err, setErr] = useState(''), [form, setForm] = useState<'review' | 'replicate' | 'ask' | 'version' | 'withdraw' | null>(null), [n, setN] = useState(0), [reason, setReason] = useState('');
  const load = useCallback(() => { setErr(''); museionApi.paper(id).then(r => { setP(r.paper); setN(r.paper.versions.length); }).catch(e => setErr(e.message)); }, [id]);
  useEffect(load, [load]);
  const update = (q: PaperView) => { setP(q); setN(q.versions.length); setForm(null); window.scrollTo?.({ top: 0 }); };
  if (!p) return <Page title="Paper" lead="" onBack={onBack}>{err ? <Surface><p role="alert" style={{ margin: '0 0 14px' }}>{err}</p><Button onClick={load}>Try again</Button></Surface> : <p style={muted}>Loading…</p>}</Page>;
  const v = p.versions[n - 1] ?? p.versions[p.versions.length - 1], latest = v.n === p.versions.length;
  const links = ([['Full paper', v.paperUrl], ['Raw data', v.dataUrl], ['Code', v.codeUrl]] as const).filter(([, u]) => safeUrl(u));
  const reviewed = p.reviews.some(r => r.mine && r.version === p.versions.length), repeated = p.replications.some(r => r.mine && r.version === p.versions.length);
  const reply = (on: 'reviews' | 'replications' | 'concerns', itemId: string) => async (t: string) => { setP((await museionApi.reply(p.id, on, itemId, t)).paper); };
  return <Page title={v.title} lead={[p.authorName, ...p.coauthors].join(', ')} onBack={onBack}>
    <div style={grid}>
      <div style={row}><Badge>{KINDS[p.kind]}</Badge><Badge>{DISCIPLINES[p.discipline] ?? p.discipline}</Badge><StandingBadges s={p.standing} /></div>
      {p.withdrawn && <Surface><h2 className="type-title-md" style={{ margin: 0 }}>Withdrawn {when(p.withdrawn.at)}</h2><p className="type-body-md" style={body}>{p.withdrawn.reason}</p></Surface>}
      <Surface>
        {p.versions.length > 1 && <div style={{ maxWidth: 280, marginBottom: 16 }}><Select label="Version" value={String(v.n)} onChange={x => setN(Number(x))} options={Object.fromEntries(p.versions.map(x => [x.n, `Version ${x.n}, ${when(x.at)}`]))} /></div>}
        {v.changes && <><h2 className="type-title-md" style={{ margin: 0 }}>What changed</h2><p className="type-body-md" style={{ ...body, marginBottom: 16 }}>{v.changes}</p></>}
        <h2 className="type-title-md" style={{ margin: 0 }}>Summary</h2><p className="type-body-lg" style={body}>{v.abstract}</p>
        {!!links.length && <div style={{ ...row, marginTop: 16 }}>{links.map(([l, u]) => <Button key={l} as="a" size="sm" href={safeUrl(u)} target="_blank" rel="noopener noreferrer" iconRight={<ExternalLink />}>{l}</Button>)}</div>}
        {!v.dataUrl && <p className="type-body-md" style={{ ...muted, margin: '16px 0 0' }}>The author has not shared raw data.</p>}
        <dl className="type-body-md" style={{ margin: '18px 0 0', display: 'grid', gap: 10 }}>
          <div><dt className="type-label-lg">How AI was used</dt><dd style={{ margin: 0, ...muted }}>{v.aiUse}</dd></div>
          <div><dt className="type-label-lg">Conflicts of interest</dt><dd style={{ margin: 0, ...muted }}>{v.conflicts}</dd></div>
          {!!v.seals?.length && <div><dt className="type-label-lg">Sealed files</dt>{v.seals.map(s => <SealLine key={s} hash={s} />)}</div>}
        </dl>
        <div style={{ marginTop: 16 }}><Button size="sm" variant="ghost" onClick={() => onPerson(p.authorId)}>See the author’s record</Button></div>
      </Surface>
      {!p.withdrawn && (form === 'review' ? <ReviewForm p={p} onDone={update} onCancel={() => setForm(null)} />
        : form === 'replicate' ? <ReplicationForm p={p} onDone={update} onCancel={() => setForm(null)} />
        : form === 'ask' ? <QuestionForm p={p} onDone={update} onCancel={() => setForm(null)} />
        : form === 'version' ? <SubmitForm uid={uid} previous={p} onDone={update} onCancel={() => setForm(null)} onCheck={onCheck} />
        : form === 'withdraw' ? <Form title="Withdraw this paper" submit="Withdraw paper" onCancel={() => setForm(null)} note="It stays readable, marked as withdrawn, with your reason. This can’t be undone." onSubmit={async () => update((await museionApi.withdraw(p.id, reason)).paper)}><Textarea label="Reason" rows={3} value={reason} onChange={e => setReason(e.target.value)} /></Form>
        : !uid ? <p className="type-body-md" style={{ margin: 0 }}>Sign in to review this paper.</p>
        : p.mine ? <div style={row}><Button onClick={() => setForm('version')}>Post a new version</Button><Button variant="ghost" onClick={() => setForm('withdraw')}>Withdraw</Button></div>
        : latest && <div style={row}>
          {!reviewed && <Button variant="primary" onClick={() => setForm('review')}>Review this paper</Button>}
          {!repeated && <Button onClick={() => setForm('replicate')}>Report a replication</Button>}
          <Button variant="ghost" onClick={() => setForm('ask')}>Ask a question</Button>
        </div>)}

      {p.mine && !p.withdrawn && <Reviewers id={p.id} />}
      {!!p.concerns.length && <Surface><h2 className="type-title-lg" style={{ margin: 0 }}>Questions</h2>{p.concerns.map(c => <article key={c.id} style={{ marginTop: 20 }}>
        <div style={row}><Badge tone={c.resolvedAt ? 'good' : c.reply ? 'info' : 'warn'}>{c.resolvedAt ? 'Settled' : c.reply ? 'Answered' : 'Waiting for the author'}</Badge><span className="type-label-lg">{CONCERNS[c.kind]}</span><span className="type-body-sm" style={muted}>{c.name}, version {c.version}, {when(c.at)}</span></div>
        {!c.isPublic && <p className="type-body-sm" style={{ ...muted, margin: '8px 0 0' }}>Only {c.mine ? 'you and the author' : 'you and the person who asked'} can see this. It becomes public when {c.mine ? 'the author answers' : 'you answer'}, or on {when(c.publicAt)}.</p>}
        <p className="type-body-md" style={body}>{c.text}</p>
        {safeUrl(c.evidenceUrl) && <a className="type-body-sm" style={{ color: 'var(--text-primary)' }} href={safeUrl(c.evidenceUrl)} target="_blank" rel="noopener noreferrer">Evidence</a>}
        <Answer reply={c.reply} canReply={p.mine} onReply={reply('concerns', c.id)} />
        {c.mine && !c.resolvedAt && <div style={{ marginTop: 12 }}><Button size="sm" variant="ghost" onClick={() => museionApi.settle(p.id, c.id).then(r => setP(r.paper)).catch(e => setErr(e.message))}>Mark as settled</Button></div>}
      </article>)}</Surface>}

      <Surface><h2 className="type-title-lg" style={{ margin: 0 }}>Reviews</h2>
        {!p.reviews.length && <p className="type-body-md" style={{ ...muted, margin: '6px 0 0' }}>No one has reviewed this yet.</p>}
        {[...p.reviews].reverse().map(r => <article key={r.id} style={{ marginTop: 20 }}>
          <div style={row}><Badge tone={r.verdict === 'SOUND' ? 'good' : r.verdict === 'MINOR' ? 'info' : r.verdict === 'MAJOR' ? 'warn' : 'bad'}>{VERDICTS[r.verdict]}</Badge><span className="type-label-lg">{r.name}</span><span className="type-body-sm" style={muted}>version {r.version}, {when(r.at)}</span></div>
          <ul className="type-body-sm" style={{ listStyle: 'none', padding: 0, margin: '12px 0 0', display: 'grid', gap: 4 }}>{(Object.keys(CRITERIA) as Criterion[]).map(k => <li key={k}>{CRITERIA[k]}: <strong>{MARKS[r.marks[k]]}</strong></li>)}</ul>
          <h3 className="type-label-lg" style={{ margin: '14px 0 0' }}>What holds up</h3><p className="type-body-md" style={body}>{r.strengths}</p>
          <h3 className="type-label-lg" style={{ margin: '14px 0 0' }}>What needs work</h3><p className="type-body-md" style={body}>{r.problems}</p>
          <p className="type-body-sm" style={{ ...muted, margin: '10px 0 0' }}>Conflicts: {r.conflicts}. AI use: {r.aiUse}.</p>
          <Answer reply={r.reply} canReply={p.mine} onReply={reply('reviews', r.id)} />
        </article>)}
      </Surface>
      {!!p.replications.length && <Surface><h2 className="type-title-lg" style={{ margin: 0 }}>Replications</h2>{[...p.replications].reverse().map(r => <article key={r.id} style={{ marginTop: 20 }}>
        <div style={row}><Badge tone={r.outcome === 'CONFIRMED' ? 'good' : r.outcome === 'FAILED' ? 'bad' : 'warn'}>{OUTCOMES[r.outcome]}</Badge><span className="type-label-lg">{r.name}</span><span className="type-body-sm" style={muted}>version {r.version}, {when(r.at)}</span></div>
        <h3 className="type-label-lg" style={{ margin: '14px 0 0' }}>What they did</h3><p className="type-body-md" style={body}>{r.method}</p>
        <h3 className="type-label-lg" style={{ margin: '14px 0 0' }}>What they got</h3><p className="type-body-md" style={body}>{r.result}</p>
        {safeUrl(r.evidenceUrl) && <a className="type-body-sm" style={{ color: 'var(--text-primary)' }} href={safeUrl(r.evidenceUrl)} target="_blank" rel="noopener noreferrer">Data or code</a>}
        <Answer reply={r.reply} canReply={p.mine} onReply={reply('replications', r.id)} />
      </article>)}</Surface>}
      <Problem>{err}</Problem>
      <History p={p} />
    </div>
  </Page>;
};
const SealLine: React.FC<{ hash: string }> = ({ hash }) => {
  const [s, setS] = useState<string>('');
  useEffect(() => { museionApi.verifySeal(hash).then(r => setS(r.seals[0] ? `Sealed ${whenExact(r.seals[0].at)} by ${r.seals[0].name}` : 'No seal on record for this fingerprint')).catch(() => setS('Could not be checked right now')); }, [hash]);
  return <dd style={{ margin: 0, ...muted }}>{s} <code title={hash}>{hash.slice(0, 12)}…</code></dd>;
};

/** A page to hand to an employer, journal or fund. Unsigned reviews are counted, never named. */
export function recordPage(r: ContributorRecord, now = Date.now()): string {
  const e = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const list = (t: string, items: { title: string; at: number; outcome?: string }[]) => (items.length ? `<h2>${t}</h2><ul>${items.map(x => `<li>${e(x.title)}, ${x.outcome ? `${e(OUTCOMES[x.outcome as keyof typeof OUTCOMES])}, ` : ''}${e(when(x.at))}</li>`).join('')}</ul>` : '');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Research record: ${e(r.name)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:42rem;margin:3rem auto;padding:0 1rem;color:#111;background:#fff}h1,h2{line-height:1.2}</style><h1>${e(r.name)}</h1><p>${r.papers} submitted, ${r.signedReviews.length + r.unsignedReviews} reviews written, ${r.replications.length} replications.</p>${r.unsignedReviews ? `<p>${r.unsignedReviews} of the reviews are unsigned, so they are counted but not listed.</p>` : ''}${list('Signed reviews', r.signedReviews)}${list('Replications', r.replications)}<p>Saved ${e(when(now))} from Museion on Plajah. A saved page can be edited, so check it against this person’s record in Peer Review.</p></html>`;
}

// ── Someone's record ─────────────────────────────────────────────────────────
const Person: React.FC<{ uid: string; onBack: () => void; onOpen: (id: string) => void }> = ({ uid, onBack, onOpen }) => {
  const [r, setR] = useState<ContributorRecord | null>(null), [err, setErr] = useState('');
  useEffect(() => { museionApi.person(uid).then(x => setR(x.person)).catch(e => setErr(e.message)); }, [uid]);
  return <Page title={r?.name || 'Research record'} lead="What this person has done on Museion. It is counted from the record and can’t be edited." onBack={onBack}>
    <Problem>{err}</Problem>
    {r && <div style={grid}>
      <Surface><p className="type-title-md" style={{ margin: 0 }}>{r.papers} submitted, {r.signedReviews.length + r.unsignedReviews} reviews written, {r.replications.length} replications</p>{!!r.unsignedReviews && <p className="type-body-sm" style={{ ...muted, margin: '6px 0 0' }}>{r.unsignedReviews} of the reviews are unsigned, so they are not listed.</p>}<Button size="sm" variant="secondary" style={{ marginTop: 12 }} onClick={() => saveFile('research-record.html', recordPage(r), 'text/html')}>Save this record</Button></Surface>
      {([['Signed reviews', r.signedReviews], ['Replications', r.replications]] as const).map(([t, items]) => !!items.length && <Surface key={t}><h2 className="type-title-md" style={{ margin: 0 }}>{t}</h2>{items.map((x, i) => <div key={i} style={{ marginTop: 10 }}><Button size="sm" variant="ghost" onClick={() => onOpen(x.paperId)}>{x.title}</Button> <span className="type-body-sm" style={muted}>{'outcome' in x ? `${OUTCOMES[x.outcome as keyof typeof OUTCOMES]}, ` : ''}{when(x.at)}</span></div>)}</Surface>)}
    </div>}
  </Page>;
};

// ── Front page ───────────────────────────────────────────────────────────────
type ListId = 'queue' | 'all' | 'mine';
const LISTS: readonly (readonly [ListId, string])[] = [['queue', 'Needs reviewers'], ['all', 'All work'], ['mine', 'Yours']];
const PeerReview: React.FC<{ onBack: () => void; uid?: string; onCheck: () => void; /** A paper id, or 'submit'. */ start?: string }> = ({ onBack, uid, onCheck, start }) => {
  const [list, setList] = useState<ListId>('queue'), [field, setField] = useState(''), [papers, setPapers] = useState<PaperCard[] | null>(null), [err, setErr] = useState('');
  const [open, setOpen] = useState<{ paper?: string; person?: string; submit?: boolean }>(!start ? {} : start === 'submit' ? { submit: !!uid } : { paper: start });
  const home = !open.paper && !open.person && !open.submit;
  const load = useCallback(() => { setErr(''); setPapers(null); let live = true; museionApi.papers({ discipline: field, queue: list === 'queue' }).then(r => live && setPapers(r.papers)).catch(e => live && setErr(e.message)); return () => { live = false; }; }, [field, list]);
  useEffect(() => (home ? load() : undefined), [home, load]);
  if (open.person) return <Person uid={open.person} onBack={() => setOpen({ paper: open.paper })} onOpen={paper => setOpen({ paper })} />;
  if (open.paper) return <PaperPage key={open.paper} id={open.paper} uid={uid} onBack={() => setOpen({})} onCheck={onCheck} onPerson={person => setOpen({ paper: open.paper, person })} />;
  if (open.submit) return <Page title="Submit your work" lead="Papers, datasets, study plans, replications, null results and field logs." onBack={() => setOpen({})}><SubmitForm uid={uid} onDone={p => setOpen({ paper: p.id })} onCancel={() => setOpen({})} onCheck={onCheck} /></Page>;
  const shown = papers?.filter(p => list !== 'mine' || p.mine);
  return <Page title="Peer Review" lead="Open review with a public history. See who checked the work, what they checked, and whether anyone got the same result." onBack={onBack}>
    <div style={{ marginBottom: 20 }}><Asked uid={uid} onOpen={paper => setOpen({ paper })} /></div>
    <div style={{ ...row, marginBottom: 20 }}>
      <Button variant="primary" icon={<Plus />} disabled={!uid} onClick={() => setOpen({ submit: true })}>Submit your work</Button>
      <Button icon={<FileCheck2 />} onClick={onCheck}>Open Integrity Desk</Button>
      {uid ? <Button variant="ghost" onClick={() => setOpen({ person: uid })}>Your record</Button> : <span className="type-body-md" style={muted}>Sign in to submit or review.</span>}
    </div>
    <Tabs<ListId> items={uid ? LISTS : LISTS.slice(0, 2)} value={list} onChange={setList} label="Which work to show" />
    <div style={{ maxWidth: 280, marginBottom: 20 }}><Select label="Field" value={field} onChange={setField} options={DISCIPLINES} placeholder="Every field" /></div>
    {err && <Surface><p role="alert" style={{ margin: '0 0 14px' }}>{err}</p><Button onClick={load}>Try again</Button></Surface>}
    {!err && !shown && <p style={muted}>Loading…</p>}
    {shown && !shown.length && <Surface><p className="type-body-lg" style={{ margin: 0 }}>{list === 'mine' ? 'You have not submitted anything yet.' : list === 'queue' ? 'Nothing is waiting for a reviewer here.' : 'No work here yet. Yours could be the first.'}</p></Surface>}
    <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>{shown?.map(p => <li key={p.id}>
      <button onClick={() => setOpen({ paper: p.id })} className="pj-surface" style={{ width: '100%', textAlign: 'left', padding: 20, cursor: 'pointer', color: 'var(--text-primary)' }}>
        <span className="type-title-md" style={{ display: 'block' }}>{p.title}</span>
        <span className="type-body-sm" style={{ ...muted, display: 'block', margin: '4px 0 12px' }}>{p.authorName}, {DISCIPLINES[p.discipline] ?? p.discipline}, {KINDS[p.kind].toLowerCase()}, {when(p.updatedAt)}</span>
        <span style={row}><StandingBadges s={p.standing} />{p.hasData && <Badge tone="info">Open data</Badge>}</span>
      </button>
    </li>)}</ul>
  </Page>;
};
export default PeerReview;
