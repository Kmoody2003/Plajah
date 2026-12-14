// The Characters room = Character Forge (plan phase D; memory game_studio_suite_direction). A guided, code-free
// screen over the same Forge the CLI runs: pick or start a character from its art, watch each stage build it,
// see how close it is to the art (the 95% bar), turn it on a turntable, and it lands in the library.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Hammer, ImagePlus, Loader2, Plus, RotateCcw, Sparkles, Square, UserRound } from 'lucide-react';
import { applyJobEvent, cancelJob, startJob, watchJob, type GetToken } from '../../services/gamestudio/jobs/client';
import type { JobRecord } from '../../services/gamestudio/jobs/queue';
import { authedObjectUrl, createForge, fileToDataUrl, forgeArtUrl, forgeCharacter, forgeKits, listForge } from '../../services/gamestudio/library/client';
import type { ForgeCharacterState } from '../../services/gamestudio/forge/state';
import { FORGE_STEPS } from '../../services/gamestudio/forge/steps';
import { ModelPreview } from './ModelPreview';
import { CharacterRiggerWorkspace } from '../avatar/designer/CharacterRiggerWorkspace';
import type { PlajahCharacterDoc } from '../../playkit/character/holisticRig';

type Level = 'simple' | 'pro';
const C = { panel: '#15131d', panel2: '#1a1724', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', ok: '#4ade80', warn: '#fcd34d', bad: '#f87171' };

export function CharactersRoom({ getToken, level }: { getToken: GetToken; level: Level }) {
  const [mode, setMode] = useState<'rigger' | 'forge'>('forge');
  const [savedHolistic, setSavedHolistic] = useState<PlajahCharacterDoc | null>(null);
  const [chars, setChars] = useState<ForgeCharacterState[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reload = () => listForge(getToken).then(cs => { setChars(cs); setError(null); if (!selId && cs[0]) setSelId(cs[0].id); }).catch(e => setError(e.message));
  useEffect(() => { reload(); }, []);
  const sel = chars?.find(c => c.id === selId) ?? null;

  return <div className="flex-1 min-h-0 flex flex-col" data-testid="gs-characters">
    <div className="px-4 py-2 flex items-center gap-2 shrink-0" style={{ background: C.panel, borderBottom: `1px solid ${C.line}` }}>
      <div className="inline-flex p-0.5 rounded-xl gap-1" style={{ background: 'rgba(255,255,255,.04)', border: `1px solid ${C.line}` }} role="tablist" aria-label="Character workspace mode">
        <button
          role="tab"
          aria-selected={mode === 'rigger'}
          onClick={() => setMode('rigger')}
          className="h-8 px-3 rounded-lg text-[12px] font-bold flex items-center gap-1.5"
          style={{
            background: mode === 'rigger' ? 'linear-gradient(95deg,#0ea5e9,#6366f1)' : 'transparent',
            color: mode === 'rigger' ? '#fff' : C.dim,
          }}
          data-testid="gs-char-mode-rigger"
        >
          <Sparkles size={13}/>Holistic Character Rigger (3D/2D · Cloth · Voice)
        </button>
        <button
          role="tab"
          aria-selected={mode === 'forge'}
          onClick={() => setMode('forge')}
          className="h-8 px-3 rounded-lg text-[12px] font-bold flex items-center gap-1.5"
          style={{
            background: mode === 'forge' ? 'rgba(56,189,248,.16)' : 'transparent',
            color: mode === 'forge' ? C.text : C.dim,
          }}
          data-testid="gs-char-mode-forge"
        >
          <Hammer size={13}/>Forge Batch Pipeline (95% Art Gate)
        </button>
      </div>
      <div className="flex-1"/>
      {savedHolistic && (
        <span className="text-[11.5px] px-2.5 py-1 rounded-full" style={{ background: 'rgba(74,222,128,.12)', color: C.ok, border: '1px solid rgba(74,222,128,.28)' }}>
          Saved rig: {savedHolistic.name} ({savedHolistic.wardrobe.garments.length} cloth · {savedHolistic.voice.ttsProvider})
        </span>
      )}
    </div>

    {mode === 'rigger' ? (
      <div className="flex-1 min-h-0 p-3 flex">
        <CharacterRiggerWorkspace
          context="forge"
          role={level === 'pro' ? 'creator' : 'player'}
          initialTab="capture"
          onSaved={(doc) => setSavedHolistic(doc)}
          className="flex-1 h-full"
        />
      </div>
    ) : (
      <div className="flex-1 min-h-0 flex">
        <aside className="w-[248px] shrink-0 flex flex-col min-h-0" style={{ background: C.panel, borderRight: `1px solid ${C.line}` }}>
      <div className="p-3 flex items-center gap-2">
        <h2 className="text-[13px] font-bold flex-1">Characters</h2>
        <button onClick={() => { setCreating(true); setSelId(null); }} className="h-8 px-2.5 rounded-lg flex items-center gap-1 text-[12px] font-semibold" style={{ background: 'rgba(56,189,248,.14)', border: `1px solid ${C.accent}` }} data-testid="gs-char-new"><Plus size={13}/>New</button>
      </div>
      <div className="flex-1 overflow-auto px-2 pb-2 space-y-1">
        {!chars && !error && <p className="px-2 text-[12px] flex items-center gap-2" style={{ color: C.dim }}><Loader2 size={13} className="animate-spin"/>Loading…</p>}
        {chars?.map(c => <button key={c.id} onClick={() => { setSelId(c.id); setCreating(false); }} className="w-full text-left p-2 rounded-lg flex items-center gap-2.5" style={{ background: c.id === selId ? 'rgba(56,189,248,.12)' : 'transparent', border: `1px solid ${c.id === selId ? C.accent : 'transparent'}` }} data-testid={`gs-char-${c.id}`}>
          <ArtThumb getToken={getToken} url={c.artReady.portrait ? forgeArtUrl(c.id, 'portrait') : null} size={36}/>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold truncate">{c.name}</div>
            <div className="text-[11px]" style={{ color: C.dim }}>{c.report?.overall !== undefined ? `${c.report.overall}% like the art` : 'Not scored yet'} · {c.stagesDone.length}/9</div>
          </div>
        </button>)}
      </div>
    </aside>
    <main className="flex-1 min-w-0 overflow-auto">
      {error && <p className="m-4 text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert" data-testid="gs-char-error">{error}</p>}
      {creating ? <NewCharacter getToken={getToken} existing={chars?.map(c => c.id) ?? []} onCancel={() => setCreating(false)} onCreated={c => { setCreating(false); setChars(cs => [...(cs ?? []), c]); setSelId(c.id); }}/>
        : sel ? <ForgeCharacter key={sel.id} c={sel} getToken={getToken} level={level} onOpenRigger={() => setMode('rigger')} onChanged={c => setChars(cs => cs?.map(x => x.id === c.id ? c : x) ?? null)}/>
        : chars && <div className="h-full grid place-items-center p-8 text-center" style={{ color: C.dim }}><div><UserRound size={28} className="mx-auto mb-3"/>Pick a character, start a new one from art, or switch to the <b>Holistic Character Rigger</b> above for 1-shot 3D/2D + Plajah Build cloth + voice rigging.</div></div>}
    </main>
    </div>
    )}
  </div>;
}

function ArtThumb({ getToken, url, size, label }: { getToken: GetToken; url: string | null; size: number | string; label?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let u = ''; let live = true; if (url) authedObjectUrl(getToken, url).then(x => { u = x; if (live) setSrc(x); }).catch(() => {}); return () => { live = false; if (u) URL.revokeObjectURL(u); }; }, [url]);
  const box = typeof size === 'number' ? { width: size, height: size } : { width: '100%', height: size };
  return <div className="shrink-0 rounded-lg overflow-hidden grid place-items-center" style={{ ...box, background: 'rgba(255,255,255,.04)', border: `1px solid ${C.line}` }}>
    {src ? <img src={src} alt={label ?? ''} className="w-full h-full object-contain"/> : <UserRound size={typeof size === 'number' ? size * 0.45 : 22} style={{ color: C.dim }}/>}
  </div>;
}

function ForgeCharacter({ c, getToken, level, onOpenRigger, onChanged }: { c: ForgeCharacterState; getToken: GetToken; level: Level; onOpenRigger: () => void; onChanged: (c: ForgeCharacterState) => void }) {
  const [job, setJob] = useState<JobRecord | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [modelKey, setModelKey] = useState(c.model.updatedAt ?? 0);
  const w = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => w.current?.stop(), []);
  const active = job && (job.status === 'running' || job.status === 'queued');
  const pro = level === 'pro';

  const run = async (opts: { stages?: string[]; force?: boolean } = {}) => {
    setErr(null);
    try {
      const j = await startJob(getToken, 'forge.run', { character: c.id, stages: opts.stages ?? [], force: !!opts.force });
      setJob(j); w.current?.stop();
      w.current = watchJob(getToken, j.id, e => setJob(prev => {
        const next = applyJobEvent(prev ?? undefined, e) ?? null;
        if (next && e.type === 'status' && next.status === 'done') forgeCharacter(getToken, c.id).then(nc => { onChanged(nc); setModelKey(nc.model.updatedAt ?? Date.now()); }).catch(() => {});
        return next;
      }));
    } catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); }
  };

  const stageState = (id: string) => job?.status === 'running' && job.progress.stage === id ? 'running' : c.stagesDone.includes(id) ? 'done' : 'todo';
  const overall = c.report?.overall;
  const pct = overall !== undefined ? Math.min(100, overall) : 0;

  return <div className="max-w-[1100px] mx-auto p-5 space-y-5" data-testid={`gs-forge-${c.id}`}>
    <header className="flex flex-wrap items-end gap-4">
      <div className="flex-1 min-w-[240px]">
        <div className="text-[11px] font-bold tracking-[.16em] uppercase" style={{ color: C.accent }}>Character Forge</div>
        <h2 className="text-[28px] font-black tracking-tight" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>{c.name}</h2>
        <p className="text-[13px]" style={{ color: C.dim }}>Outfit: {c.kit}{c.note ? ` · ${c.note}` : ''}</p>
      </div>
      <div className="flex gap-2">
        <button onClick={onOpenRigger} className="h-10 px-3.5 rounded-xl flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ background: 'rgba(56,189,248,.12)', border: `1px solid ${C.accent}`, color: C.text }} data-testid="gs-forge-open-rigger"><Sparkles size={13}/>Edit in Holistic Rigger</button>
        {active ? <button onClick={() => job && cancelJob(getToken, job.id)} className="h-10 px-4 rounded-xl flex items-center gap-2 text-[13px] font-semibold" style={{ border: `1px solid ${C.line}` }} data-testid="gs-forge-stop"><Square size={13}/>Stop</button>
          : <button onClick={() => run()} disabled={!c.artReady.portrait || !c.artReady.turnaround} className="h-10 px-5 rounded-xl flex items-center gap-2 text-[14px] font-bold disabled:opacity-40" style={{ background: 'linear-gradient(95deg,#0ea5e9,#6366f1)', color: '#fff' }} data-testid="gs-forge-build"><Hammer size={15}/>{c.stagesDone.length ? 'Update the character' : 'Build the character'}</button>}
        {pro && !active && <button onClick={() => run({ force: true })} className="h-10 px-3 rounded-xl flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ border: `1px solid ${C.line}` }} title="Run every stage again, even ones whose inputs haven't changed" data-testid="gs-forge-force"><RotateCcw size={13}/>Rebuild all</button>}
      </div>
    </header>
    {err && <p className="text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert">{err}</p>}

    <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)' }}>
      <section className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {(['portrait', 'turnaround', 'flatLay'] as const).map(k => <figure key={k} className="space-y-1">
            <ArtThumb getToken={getToken} url={c.artReady[k] ? forgeArtUrl(c.id, k) : null} size={150} label={k}/>
            <figcaption className="text-[11px] text-center" style={{ color: c.artReady[k] ? C.dim : k === 'flatLay' ? C.dim : C.warn }}>{k === 'portrait' ? 'Portrait' : k === 'turnaround' ? 'Turnaround' : 'Outfit flat-lay'}{!c.artReady[k] && (k === 'flatLay' ? ' (optional)' : ' missing')}</figcaption>
          </figure>)}
        </div>
        {c.model.exists ? <ModelPreview key={modelKey} url={`/api/gamestudio/forge/${c.id}/model`} getToken={getToken} height={320} testid="gs-forge-preview"/>
          : <div className="h-[320px] rounded-xl grid place-items-center text-[13px] text-center px-6" style={{ background: C.panel, border: `1px dashed ${C.line}`, color: C.dim }}>No model yet. Press Build and the Forge makes one from the art.</div>}
      </section>

      <section className="space-y-3">
        <div className="p-4 rounded-xl" style={{ background: C.panel, border: `1px solid ${C.line}` }} data-testid="gs-forge-score">
          <div className="flex items-baseline gap-2">
            <span className="text-[38px] font-black leading-none tabular-nums" style={{ fontFamily: 'Outfit, Inter, sans-serif', color: overall !== undefined && overall >= 95 ? C.ok : C.text }}>{overall !== undefined ? `${overall}%` : '—'}</span>
            <span className="text-[12.5px]" style={{ color: C.dim }}>like the art · goal 95%</span>
          </div>
          <div className="mt-2 h-2 rounded-full relative" style={{ background: 'rgba(255,255,255,.08)' }}>
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: overall !== undefined && overall >= 95 ? C.ok : 'linear-gradient(90deg,#0ea5e9,#6366f1)' }}/>
            <div className="absolute top-[-3px] bottom-[-3px] w-[2px]" style={{ left: '95%', background: C.ok }} title="95% goal"/>
          </div>
          {c.report?.gates.length ? <ul className="mt-3 space-y-1.5 text-[12.5px]">{c.report.gates.map(g => <li key={g.gate} className="flex gap-2">
            <span style={{ color: g.met ? C.ok : C.warn }}>{g.met ? <Check size={14}/> : '•'}</span>
            <span className="flex-1">{g.gate.replace(/\s*\(.*\)$/, '')}</span>
            <span className="tabular-nums" style={{ color: C.dim }}>{g.now} / {g.target}</span>
          </li>)}</ul> : <p className="mt-2 text-[12px]" style={{ color: C.dim }}>Scored after the last stage runs.</p>}
          {c.report?.date && <p className="mt-2 text-[11px]" style={{ color: C.dim }}>Last scored {c.report.date}</p>}
        </div>

        <ol className="space-y-1.5" data-testid="gs-forge-stages">
          {FORGE_STEPS.map((s, i) => { const st = stageState(s.id); return <li key={s.id} className="p-2.5 rounded-lg flex items-center gap-3" style={{ background: st === 'running' ? 'rgba(56,189,248,.10)' : C.panel, border: `1px solid ${st === 'running' ? C.accent : C.line}` }} data-testid={`gs-stage-${s.id}`}>
            <span className="w-6 h-6 shrink-0 rounded-full grid place-items-center text-[11px] font-black" style={{ background: st === 'done' ? 'rgba(74,222,128,.16)' : 'rgba(255,255,255,.06)', color: st === 'done' ? C.ok : C.dim }}>{st === 'done' ? <Check size={13}/> : st === 'running' ? <Loader2 size={13} className="animate-spin" style={{ color: C.accent }}/> : i + 1}</span>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold">{s.title}</div>
              <div className="text-[11.5px] leading-snug" style={{ color: C.dim }}>{st === 'running' && job?.progress.note ? job.progress.note : s.what[level]}</div>
            </div>
            {pro && !active && <button onClick={() => run({ stages: [s.id], force: true })} className="h-7 px-2 rounded-md text-[11px] font-semibold shrink-0" style={{ border: `1px solid ${C.line}` }} title={`Run only "${s.title}"`} data-testid={`gs-stage-run-${s.id}`}>Redo</button>}
          </li>; })}
        </ol>

        {job && <div className="p-3 rounded-xl space-y-2" style={{ background: C.panel2, border: `1px solid ${job.status === 'failed' ? C.bad : C.line}` }} data-testid="gs-forge-job">
          <div className="flex items-center gap-2 text-[12.5px]">
            <span className="font-semibold flex-1">{job.status === 'queued' ? 'Waiting for the graphics card…' : job.status === 'running' ? `Building · ${job.progress.stage ?? 'starting'}` : job.status === 'done' ? 'Built' : job.status === 'cancelled' ? 'Stopped' : 'Stopped with a problem'}</span>
            <span className="tabular-nums" style={{ color: C.dim }}>{job.progress.pct ?? 0}%</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.07)' }}><div className="h-full" style={{ width: `${job.progress.pct ?? 2}%`, background: job.status === 'failed' ? C.bad : job.status === 'done' ? C.ok : C.accent, transition: 'width .4s' }}/></div>
          {job.error && <p className="text-[12px]" style={{ color: '#fecaca' }}>{job.error}</p>}
          {job.status === 'done' && <p className="text-[12px]" style={{ color: C.ok }} data-testid="gs-forge-saved">{job.libraryIds?.length ? 'Saved to the library.' : job.libraryNote ?? 'Done.'}</p>}
          <button onClick={() => setShowLog(v => !v)} className="text-[11.5px] flex items-center gap-1" style={{ color: C.dim }}>{showLog ? <ChevronDown size={12}/> : <ChevronRight size={12}/>}{showLog ? 'Hide' : 'Show'} what the Forge is saying</button>
          {showLog && <pre className="p-2 rounded-md text-[10.5px] leading-snug max-h-[180px] overflow-auto whitespace-pre-wrap break-all" style={{ background: 'rgba(0,0,0,.35)', color: C.dim }}>{job.log.slice(-80).join('\n') || 'Nothing yet.'}</pre>}
        </div>}
      </section>
    </div>
  </div>;
}

function NewCharacter({ getToken, existing, onCancel, onCreated }: { getToken: GetToken; existing: string[]; onCancel: () => void; onCreated: (c: ForgeCharacterState) => void }) {
  const [kits, setKits] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [kit, setKit] = useState('');
  const [height, setHeight] = useState(1.74);
  const [build, setBuild] = useState(1);
  const [img, setImg] = useState<{ portrait?: string; turnaround?: string; flatLay?: string }>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { forgeKits(getToken).then(setKits).catch(e => setErrors([e.message])); }, []);
  const id = useMemo(() => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40), [name]);
  const pick = (k: 'portrait' | 'turnaround' | 'flatLay') => async (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) { const u = await fileToDataUrl(f); setImg(x => ({ ...x, [k]: u })); } };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErrors([]);
    try { onCreated(await createForge(getToken, { id, name, kit, body: { height, build }, images: img as any })); }
    catch (err: any) { setErrors(err.errors ?? [err.message]); } finally { setBusy(false); }
  };
  const drop = (k: 'portrait' | 'turnaround' | 'flatLay', title: string, hint: string) => <label htmlFor={`gs-new-${k}`} className="block cursor-pointer">
    <div className="h-[170px] rounded-xl overflow-hidden grid place-items-center text-center" style={{ background: C.panel, border: `1px dashed ${img[k] ? C.accent : C.line}` }}>
      {img[k] ? <img src={img[k]} alt={title} className="w-full h-full object-contain"/> : <div className="px-3" style={{ color: C.dim }}><ImagePlus size={22} className="mx-auto mb-2"/><div className="text-[12.5px] font-semibold" style={{ color: C.text }}>{title}</div><div className="text-[11px] mt-0.5">{hint}</div></div>}
    </div>
    <input id={`gs-new-${k}`} type="file" accept="image/png,image/jpeg" className="sr-only" onChange={pick(k)}/>
  </label>;
  return <form onSubmit={submit} className="max-w-[860px] mx-auto p-6 space-y-5" data-testid="gs-char-form">
    <div><div className="text-[11px] font-bold tracking-[.16em] uppercase" style={{ color: C.accent }}>New character</div>
      <h2 className="text-[26px] font-black tracking-tight" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>Start from the art</h2>
      <p className="text-[13px] mt-1" style={{ color: C.dim }}>The Forge reads the turnaround's front, side and back, builds the body and outfit, then fits and paints them until they match.</p></div>
    <div className="grid grid-cols-3 gap-3">
      {drop('portrait', 'Portrait', 'A clear front view of the face')}
      {drop('turnaround', 'Turnaround', 'Front, side and back in one image')}
      {drop('flatLay', 'Outfit flat-lay', 'Optional: the outfit laid out')}
    </div>
    <div className="grid grid-cols-2 gap-4">
      <label className="block" htmlFor="gs-new-name"><span className="text-[12px] font-semibold">Name</span>
        <input id="gs-new-name" value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full h-9 px-3 rounded-lg text-[13px] outline-none" style={{ background: C.panel, border: `1px solid ${C.line}`, color: C.text }} placeholder="e.g. Old Fisherman"/>
        {id && <span className="text-[11px]" style={{ color: existing.includes(id) ? C.bad : C.dim }}>id: {id}{existing.includes(id) ? ' (already taken)' : ''}</span>}</label>
      <label className="block" htmlFor="gs-new-kit"><span className="text-[12px] font-semibold">Outfit to start from</span>
        <select id="gs-new-kit" value={kit} onChange={e => setKit(e.target.value)} className="mt-1 w-full h-9 px-2 rounded-lg text-[13px] outline-none" style={{ background: C.panel, border: `1px solid ${C.line}`, color: C.text }}>
          <option value="">Pick…</option>{kits.map(k => <option key={k} value={k}>{k}</option>)}</select></label>
      <label className="block" htmlFor="gs-new-height"><span className="text-[12px] font-semibold">Height · {height.toFixed(2)} m</span>
        <input id="gs-new-height" type="range" min={1.4} max={2.1} step={0.01} value={height} onChange={e => setHeight(Number(e.target.value))} className="w-full mt-2"/></label>
      <label className="block" htmlFor="gs-new-build"><span className="text-[12px] font-semibold">Build · {build < 0.9 ? 'slight' : build > 1.1 ? 'broad' : 'average'}</span>
        <input id="gs-new-build" type="range" min={0.75} max={1.3} step={0.01} value={build} onChange={e => setBuild(Number(e.target.value))} className="w-full mt-2"/></label>
    </div>
    {errors.length > 0 && <ul className="text-[12.5px] p-3 rounded-lg space-y-0.5" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert">{errors.map(x => <li key={x}>{x}</li>)}</ul>}
    <div className="flex gap-2">
      <button type="submit" disabled={busy} className="h-10 px-5 rounded-xl text-[14px] font-bold flex items-center gap-2 disabled:opacity-50" style={{ background: 'linear-gradient(95deg,#0ea5e9,#6366f1)', color: '#fff' }} data-testid="gs-new-save">{busy && <Loader2 size={14} className="animate-spin"/>}Create character</button>
      <button type="button" onClick={onCancel} className="h-10 px-4 rounded-xl text-[13px]" style={{ border: `1px solid ${C.line}` }}>Cancel</button>
    </div>
  </form>;
}
