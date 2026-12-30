// Review a building or model with other people: issues that travel as BCF, a client's rules (IDS), and what changed
// since an earlier version.
import React, { useMemo, useRef, useState } from 'react';
import { Check, Download, FileUp, GitCompare, ListChecks, MessageSquarePlus, RotateCcw, Send } from 'lucide-react';
import type { CadElement, CadModel } from '../../services/cad/model';
import { newId, readBcf, writeBcf, type Issue, type IssueCamera } from '../../services/cad/bcf';
import { checkIds, readIds, type IdsSpec } from '../../services/cad/ids';
import { compareModels, type DrawingChanges, type ModelChanges } from '../../services/cad/compare';
import { field, Head, Say } from './panels';

const MARK = { pass: ['Pass', '#6ee7b7'], fail: ['Fail', '#fca5a5'], 'not checked': ['Not checked', '#fcd34d'], 'nothing to check': ['Nothing to check', '#a8a3b3'] } as const;
const part = (e: CadElement) => `${e.name || e.cls.replace(/^Ifc/, '')}`;
export interface ReviewPanelProps {
  /** The model in 3D: the file itself, or the plan built up. */ solid: CadModel | null; issues: Issue[]; onIssues: (list: Issue[]) => void;
  /** GlobalIds of what is picked now, and what to call it. */ picked: { parts: string[]; name: string }; look: () => Promise<{ camera?: IssueCamera; picture?: Uint8Array }>;
  onGo: (i: Issue) => void; onPart: (guid: string) => void; onFile: (name: string, data: BlobPart, type: string) => void;
  /** Reads an earlier version: a plan is compared line by line, a model part by part. */ onCompare: (f: File) => Promise<{ drawing?: DrawingChanges; model?: ModelChanges }>; onClearCompare: () => void; name: string;
}
export const ReviewPanel: React.FC<ReviewPanelProps> = p => {
  const [title, setTitle] = useState(''), [text, setText] = useState(''), [who, setWho] = useState(() => { try { return localStorage.getItem('plajah.cad.author') ?? ''; } catch { return ''; } }), [open, setOpen] = useState(''), [reply, setReply] = useState(''), [say, setSay] = useState('');
  const [rules, setRules] = useState<{ title: string; specs: IdsSpec[] } | null>(null), [diff, setDiff] = useState<{ name: string; drawing?: DrawingChanges; model?: ModelChanges } | null>(null), bcf = useRef<HTMLInputElement>(null), ids = useRef<HTMLInputElement>(null), old = useRef<HTMLInputElement>(null);
  const results = useMemo(() => (rules && p.solid ? checkIds(p.solid, rules.specs) : null), [rules, p.solid]), me = () => { try { localStorage.setItem('plajah.cad.author', who.trim()); } catch { /* storage blocked */ } return who.trim() || 'Reviewer'; };
  const tryTo = async (f: () => Promise<string | void> | string | void) => { setSay(''); try { const said = await f(); setSay(typeof said === 'string' ? said : ''); } catch (e) { setSay(e instanceof Error ? e.message : 'That file could not be read.'); } };
  const add = () => tryTo(async () => { if (!title.trim()) return; p.onIssues([...p.issues, { id: newId(), title: title.trim(), text: text.trim(), status: 'Open', kind: 'Issue', by: me(), at: new Date().toISOString(), parts: p.picked.parts, replies: [], ...(await p.look()) }]); setTitle(''); setText(''); });
  const one = (i: Issue) => p.onIssues(p.issues.map(x => (x.id === i.id ? i : x))), day = (s: string) => new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return <div className="px-1 pb-3" data-testid="cad-review">
    <Head>Issues</Head>
    {!p.issues.length && <Say>Note what needs fixing and send it to an architect or engineer. It opens on the same wall in Revit, Archicad, Navisworks and other tools that read BCF.</Say>}
    {p.issues.map(i => <div key={i.id} className="rounded-lg mb-1.5" style={{ background: 'rgba(255,255,255,.04)' }}>
      <button className="w-full text-left p-2" aria-expanded={open === i.id} onClick={() => { setOpen(open === i.id ? '' : i.id); setReply(''); if (open !== i.id) p.onGo(i); }}><span className="block text-[13px] font-semibold text-white" style={{ textDecoration: i.status === 'Closed' ? 'line-through' : undefined }}>{i.title}</span><span className="text-[11px]" style={{ color: 'rgba(255,255,255,.55)' }}>{[i.status, i.by, day(i.at), i.parts.length ? `${i.parts.length} ${i.parts.length > 1 ? 'parts' : 'part'}` : ''].filter(Boolean).join(', ')}</span></button>
      {open === i.id && <div className="px-2 pb-2 text-[12px]">{i.text && <p className="mb-2 whitespace-pre-wrap">{i.text}</p>}{i.replies.map(r => <p key={r.id} className="mb-1.5 whitespace-pre-wrap"><b>{r.by}</b> {r.text}</p>)}
        <form className="flex gap-1" onSubmit={e => { e.preventDefault(); if (!reply.trim()) return; one({ ...i, replies: [...i.replies, { id: newId(), by: me(), at: new Date().toISOString(), text: reply.trim() }] }); setReply(''); }}><input className={`${field} flex-1`} aria-label="Reply" placeholder="Reply" value={reply} onChange={e => setReply(e.target.value)}/><button className="cad-btn" aria-label="Send reply" disabled={!reply.trim()}><Send size={14}/></button></form>
        <button className="cad-btn mt-1.5" onClick={() => one({ ...i, status: i.status === 'Open' ? 'Closed' : 'Open' })}>{i.status === 'Open' ? <><Check size={14}/>Close it</> : <><RotateCcw size={14}/>Open it again</>}</button></div>}
    </div>)}
    <form className="grid gap-1.5 mt-2" onSubmit={e => { e.preventDefault(); void add(); }}>
      <input className={field} aria-label="What needs fixing" placeholder="What needs fixing" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} data-testid="cad-issue-title"/>
      <textarea className={`${field} py-1.5`} style={{ height: 56 }} aria-label="Details" placeholder="Details" value={text} onChange={e => setText(e.target.value)}/>
      <input className={field} aria-label="Your name" placeholder="Your name" value={who} maxLength={80} onChange={e => setWho(e.target.value)}/>
      <Say>{p.picked.parts.length ? `About ${p.picked.name}.` : 'Pick a wall or part first to attach it.'}</Say>
      <button className="cad-btn justify-center" disabled={!title.trim()} data-testid="cad-issue-add"><MessageSquarePlus size={14}/>Add issue</button>
    </form>
    <div className="flex gap-1.5 mt-2"><button className="cad-btn flex-1 justify-center" onClick={() => bcf.current?.click()}><FileUp size={14}/>Open BCF</button><button className="cad-btn flex-1 justify-center" disabled={!p.issues.length} data-testid="cad-bcf" onClick={() => p.onFile(`${p.name}.bcf`, writeBcf(p.issues, p.name) as BlobPart, 'application/octet-stream')}><Download size={14}/>Save BCF</button></div>
    <Head>Client rules</Head>
    {!results && <Say>Check the model against an IDS file, the open format for what a client needs a model to say.</Say>}
    {rules && !p.solid && <Say warn>Draw walls or open an IFC model to check these rules.</Say>}
    {results && <><p className="text-[12px] font-semibold text-white px-1 mb-1">{rules!.title}</p>{results.map((r, i) => <details key={i} className="rounded-lg mb-1.5 p-2 text-[12px]" style={{ background: 'rgba(255,255,255,.04)' }}><summary className="cursor-pointer"><b style={{ color: MARK[r.verdict][1] }}>{MARK[r.verdict][0]}</b> {r.name}{r.applies ? `, ${r.passed} of ${r.applies}` : ''}</summary>
      {r.notChecked.length > 0 && <Say warn>This model cannot answer: {r.notChecked.join('; ')}. Open its IFC file, or check that by hand.</Say>}
      {r.fails.slice(0, 100).map((f, j) => <button key={j} className="block w-full text-left py-1 hover:underline" onClick={() => f.element.guid && p.onPart(f.element.guid)}>{part(f.element)}: {f.why}</button>)}{r.verdict === 'fail' && !r.fails.length && <Say>The model has none of these, and the rule needs at least one.</Say>}</details>)}</>}
    <button className="cad-btn w-full justify-center" onClick={() => ids.current?.click()} data-testid="cad-ids"><ListChecks size={14}/>{rules ? 'Open other rules' : 'Open an IDS file'}</button>
    <Head>What changed</Head>
    {diff ? <><Say>Since {diff.name}</Say>
      {diff.drawing && <><p className="px-1 text-[13px]"><b style={{ color: '#34d399' }}>{diff.drawing.added.length} new</b>, <b style={{ color: '#f87171' }}>{diff.drawing.removed.length} gone</b>, {diff.drawing.same} the same</p><Say>New lines are green on the plan. Lines that are gone are dashed red.</Say></>}
      {diff.model && (['added', 'removed'] as const).map(k => diff.model![k].length > 0 && <details key={k} className="px-1 text-[12px] mb-1"><summary className="cursor-pointer">{diff.model![k].length} {k === 'added' ? 'new' : 'gone'}</summary>{diff.model![k].slice(0, 200).map(e => <button key={e.id} className="block text-left hover:underline" disabled={k === 'removed'} onClick={() => e.guid && p.onPart(e.guid)}>{part(e)}</button>)}</details>)}
      {diff.model && <><details className="px-1 text-[12px] mb-1"><summary className="cursor-pointer">{diff.model.changed.length} changed</summary>{diff.model.changed.slice(0, 200).map(c => <button key={c.element.id} className="block text-left hover:underline" onClick={() => c.element.guid && p.onPart(c.element.guid)}>{part(c.element)}: {c.what.join(', ')}</button>)}</details><Say>{diff.model.same} the same</Say></>}
      <button className="cad-btn w-full justify-center" onClick={() => { setDiff(null); p.onClearCompare(); }}>Stop comparing</button></>
      : <><Say>Open an earlier version of this file to see what is new, gone or moved.</Say><button className="cad-btn w-full justify-center" onClick={() => old.current?.click()} data-testid="cad-compare"><GitCompare size={14}/>Open an earlier version</button></>}
    {say && <p role="status" className="px-1 py-2 text-[12px]" style={{ color: '#fcd34d' }}>{say}</p>}
    <input ref={bcf} type="file" accept=".bcf,.bcfzip,.zip" className="hidden" data-testid="cad-bcf-input" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void tryTo(async () => { const got = readBcf(new Uint8Array(await f.arrayBuffer())), was = new Set(got.map(i => i.id)); p.onIssues([...p.issues.filter(i => !was.has(i.id)), ...got]); return `${got.length} ${got.length === 1 ? 'issue' : 'issues'} from ${f.name}.`; }); }}/>
    <input ref={ids} type="file" accept=".ids,.xml" className="hidden" data-testid="cad-ids-input" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void tryTo(async () => { if (f.size > 20_000_000) throw new Error('This IDS file is too large.'); setRules(readIds(await f.text())); }); }}/>
    <input ref={old} type="file" className="hidden" data-testid="cad-compare-input" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void tryTo(async () => { setDiff({ name: f.name, ...(await p.onCompare(f)) }); }); }}/>
  </div>;
};
export default ReviewPanel;
