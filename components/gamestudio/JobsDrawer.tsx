// Studio jobs drawer: start any pipeline job (Character Forge, rigging, cut-outs, KTX2) and watch it run
// live. This is the admin console over services/gamestudio/jobs; the Characters, Props and Motion rooms
// wrap the same jobs in their own step-by-step screens.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Loader2, Play, Square, X, ChevronDown, ChevronRight, Zap } from 'lucide-react';
import { applyJobEvent, cancelJob, listJobKinds, listJobs, startJob, watchJob, type GetToken, type JobKindInfo } from '../../services/gamestudio/jobs/client';
import type { JobRecord } from '../../services/gamestudio/jobs/queue';

const C = { bg: '#100e16', panel: '#15131d', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', ok: '#4ade80', bad: '#f87171', warn: '#fcd34d' };
const ROOM_NAME: Record<string, string> = { characters: 'Characters', props: 'Props', motion: 'Motion', world: 'World', any: 'Any room' };
const STATUS_COLOR: Record<string, string> = { queued: C.dim, running: C.accent, done: C.ok, failed: C.bad, cancelled: C.warn };
const STATUS_TEXT: Record<string, string> = { queued: 'Waiting', running: 'Running', done: 'Done', failed: 'Stopped with a problem', cancelled: 'Stopped' };

export function JobsDrawer({ getToken, onClose, onCount }: { getToken: GetToken; onClose: () => void; onCount?: (running: number) => void }) {
  const [kinds, setKinds] = useState<JobKindInfo[] | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<JobKindInfo | null>(null);
  const watchers = useRef(new Map<string, { stop: () => void }>());

  const watch = (id: string) => {
    if (watchers.current.has(id)) return;
    watchers.current.set(id, watchJob(getToken, id, e => setJobs(list => list.map(j => j.id === ('id' in e ? e.id : e.job.id) ? applyJobEvent(j, e)! : j))));
  };

  useEffect(() => {
    let live = true;
    listJobKinds(getToken).then(k => live && setKinds(k)).catch(e => live && setError(e.message));
    listJobs(getToken).then(js => { if (!live) return; setJobs(js); js.filter(j => j.status === 'queued' || j.status === 'running').forEach(j => watch(j.id)); }).catch(() => { /* kinds error says why */ });
    return () => { live = false; watchers.current.forEach(w => w.stop()); watchers.current.clear(); };
  }, []);

  const running = jobs.filter(j => j.status === 'running' || j.status === 'queued').length;
  useEffect(() => { onCount?.(running); }, [running]);

  const byRoom = useMemo(() => {
    const m = new Map<string, JobKindInfo[]>();
    for (const k of kinds ?? []) m.set(k.room, [...(m.get(k.room) ?? []), k]);
    return [...m.entries()];
  }, [kinds]);

  const start = async (kind: JobKindInfo, inputs: Record<string, unknown>) => {
    const j = await startJob(getToken, kind.id, inputs);
    setJobs(list => [j, ...list]);
    watch(j.id);
    setForm(null);
  };

  return <aside className="absolute right-0 top-0 bottom-0 w-[420px] max-w-full flex flex-col z-20" style={{ background: C.bg, borderLeft: `1px solid ${C.line}`, boxShadow: '-20px 0 40px rgba(0,0,0,.4)' }} data-testid="gs-jobs">
    <header className="h-12 shrink-0 flex items-center gap-2 px-3" style={{ borderBottom: `1px solid ${C.line}` }}>
      <Cpu size={16} style={{ color: C.accent }}/><h2 className="text-[14px] font-bold flex-1">Studio jobs</h2>
      <button onClick={onClose} aria-label="Close jobs" className="h-8 w-8 grid place-items-center rounded-lg" style={{ border: `1px solid ${C.line}` }}><X size={15}/></button>
    </header>
    <div className="flex-1 overflow-auto p-3 space-y-4">
      {error && <p className="text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert" data-testid="gs-jobs-error">{error}</p>}

      {form ? <JobForm kind={form} onCancel={() => setForm(null)} onStart={start}/>
        : kinds && <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Run a job</h3>
          {byRoom.map(([room, ks]) => <div key={room} className="mb-3">
            <div className="text-[11.5px] font-semibold mb-1" style={{ color: C.dim }}>{ROOM_NAME[room] ?? room}</div>
            {ks.map(k => <button key={k.id} onClick={() => setForm(k)} className="w-full text-left p-2.5 mb-1.5 rounded-lg" style={{ background: C.panel, border: `1px solid ${C.line}` }} data-testid={`gs-job-kind-${k.id}`}>
              <div className="flex items-center gap-2 text-[13px] font-semibold">{k.title}{k.gpu && <span className="ml-auto flex items-center gap-1 text-[10px] font-bold uppercase" style={{ color: C.warn }}><Zap size={11}/>GPU</span>}</div>
              <div className="text-[11.5px] leading-snug mt-0.5" style={{ color: C.dim }}>{k.blurb}</div>
            </button>)}
          </div>)}
        </section>}
      {!kinds && !error && <p className="text-[12.5px] flex items-center gap-2" style={{ color: C.dim }}><Loader2 size={14} className="animate-spin"/>Loading jobs…</p>}

      {jobs.length > 0 && <section>
        <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Recent</h3>
        {jobs.map(j => <JobRow key={j.id} j={j} onCancel={() => cancelJob(getToken, j.id).catch(e => setError(e.message))}/>)}
      </section>}
    </div>
  </aside>;
}

function JobRow({ j, onCancel }: { j: JobRecord; onCancel: () => void }) {
  const [open, setOpen] = useState(j.status === 'failed');
  const pct = j.progress.pct ?? (j.status === 'done' ? 100 : undefined);
  const active = j.status === 'running' || j.status === 'queued';
  const what = j.inputs.character ?? j.inputs.name ?? (typeof j.inputs.out === 'string' ? j.inputs.out.split(/[\\/]/).pop() : undefined);
  return <div className="mb-2 p-2.5 rounded-lg" style={{ background: C.panel, border: `1px solid ${j.status === 'failed' ? 'rgba(248,113,113,.4)' : C.line}` }} data-testid={`gs-job-${j.id}`}>
    <div className="flex items-center gap-2">
      <button onClick={() => setOpen(o => !o)} aria-label={open ? 'Hide log' : 'Show log'} style={{ color: C.dim }}>{open ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}</button>
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold truncate">{j.title}{what ? ` · ${what}` : ''}</div>
        <div className="text-[11.5px]" style={{ color: STATUS_COLOR[j.status] }} data-testid="gs-job-status">{STATUS_TEXT[j.status]}{j.progress.stage ? ` · ${j.progress.stage}` : ''}{j.progress.score !== undefined ? ` · score ${j.progress.score}%` : ''}</div>
      </div>
      {active && <button onClick={onCancel} className="h-7 px-2 rounded-md flex items-center gap-1 text-[11.5px] font-semibold" style={{ border: `1px solid ${C.line}` }} data-testid="gs-job-cancel"><Square size={11}/>Stop</button>}
    </div>
    {(active || pct !== undefined) && <div className="mt-2 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.07)' }}>
      <div className={pct === undefined ? 'h-full w-1/3 animate-pulse' : 'h-full'} style={{ width: pct === undefined ? undefined : `${pct}%`, background: STATUS_COLOR[j.status], transition: 'width .3s' }}/>
    </div>}
    {j.error && <p className="mt-2 text-[12px]" style={{ color: '#fecaca' }}>{j.error}</p>}
    {j.outputs.length > 0 && <ul className="mt-2 text-[11.5px]" style={{ color: C.dim }}>{j.outputs.map(o => <li key={o.path}>{o.label}: <span className="font-mono break-all" style={{ color: C.text }}>{o.path}</span></li>)}</ul>}
    {open && j.log.length > 0 && <pre className="mt-2 p-2 rounded-md text-[10.5px] leading-snug max-h-[200px] overflow-auto whitespace-pre-wrap break-all" style={{ background: 'rgba(0,0,0,.35)', color: C.dim }} data-testid="gs-job-log">{j.log.slice(-60).join('\n')}</pre>}
  </div>;
}

function JobForm({ kind, onCancel, onStart }: { kind: JobKindInfo; onCancel: () => void; onStart: (k: JobKindInfo, inputs: Record<string, unknown>) => Promise<void> }) {
  const [vals, setVals] = useState<Record<string, any>>(() => Object.fromEntries(kind.inputs.map(i => [i.key, i.default ?? (i.type === 'choices' ? [] : i.type === 'bool' ? false : '')])));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setVals(x => ({ ...x, [k]: v }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErrors([]);
    try { await onStart(kind, vals); } catch (err: any) { setErrors(err.errors ?? [err.message]); } finally { setBusy(false); }
  };
  const field = 'w-full h-9 px-2.5 rounded-lg text-[13px] outline-none';
  const fs = { background: C.panel, border: `1px solid ${C.line}`, color: C.text };
  return <form onSubmit={submit} className="space-y-3" data-testid="gs-job-form">
    <div><h3 className="text-[15px] font-bold">{kind.title}</h3><p className="text-[12px] mt-0.5" style={{ color: C.dim }}>{kind.blurb}</p></div>
    {kind.inputs.map(i => <label key={i.key} className="block" htmlFor={`gs-job-${kind.id}-${i.key}`}>
      <span className="text-[12px] font-semibold">{i.label}{i.required && <span style={{ color: C.accent }}> *</span>}</span>
      {i.type === 'bool' ? <span className="flex items-center gap-2 mt-1"><input id={`gs-job-${kind.id}-${i.key}`} type="checkbox" checked={!!vals[i.key]} onChange={e => set(i.key, e.target.checked)}/><span className="text-[12px]" style={{ color: C.dim }}>Yes</span></span>
        : i.type === 'choice' ? <select id={`gs-job-${kind.id}-${i.key}`} value={vals[i.key] ?? ''} onChange={e => set(i.key, e.target.value)} className={`${field} mt-1`} style={fs}>
            <option value="">Pick…</option>{(i.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}</select>
        : i.type === 'choices' ? <div className="mt-1 flex flex-wrap gap-1">{(i.options ?? []).map(o => { const on = (vals[i.key] as string[]).includes(o); return <button type="button" key={o} onClick={() => set(i.key, on ? (vals[i.key] as string[]).filter(x => x !== o) : [...vals[i.key], o])} className="h-7 px-2.5 rounded-full text-[11.5px] font-semibold" style={{ background: on ? 'rgba(56,189,248,.16)' : 'transparent', border: `1px solid ${on ? C.accent : C.line}` }}>{o}</button>; })}</div>
        : <input id={`gs-job-${kind.id}-${i.key}`} value={Array.isArray(vals[i.key]) ? vals[i.key].join(' ') : vals[i.key] ?? ''} onChange={e => set(i.key, e.target.value)} className={`${field} mt-1 ${i.type === 'path' ? 'font-mono text-[12px]' : ''}`} style={fs}
            placeholder={i.type === 'path' ? 'C:\\Users\\Kenne\\plajah\\… or D:\\plajah-tmp\\…' : i.count ? `${i.count} numbers` : ''}/>}
      {i.help && <span className="block text-[11px] mt-0.5" style={{ color: C.dim }}>{i.help}</span>}
    </label>)}
    {errors.length > 0 && <ul className="text-[12px] p-2 rounded-lg space-y-0.5" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert">{errors.map(e => <li key={e}>{e}</li>)}</ul>}
    <div className="flex gap-2">
      <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-50" style={{ background: 'rgba(56,189,248,.18)', border: `1px solid ${C.accent}` }} data-testid="gs-job-start">{busy ? <Loader2 size={14} className="animate-spin"/> : <Play size={13}/>}Start</button>
      <button type="button" onClick={onCancel} className="h-9 px-3 rounded-lg text-[13px]" style={{ border: `1px solid ${C.line}` }}>Back</button>
    </div>
  </form>;
}
