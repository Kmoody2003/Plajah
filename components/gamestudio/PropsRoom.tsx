// The Props room (plan phase E): every way we make props for our own games, in one code-free place.
//   From a photo  → the photo→3D loop as a job, refined round by round until it matches the photo
//   From a sheet  → a sheet of drawings built into a painted model (Tela 3D on this PC)
//   Sculpt it     → the Plajah 3D sculpting studio, saving straight to the library
//   From a kit    → trees grown from the Studio's own species rules (block-out shapes for now)
// Everything lands in the library with where it came from and how close it is to the art.

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Box, Camera, Check, FileImage, Hammer, ImagePlus, Loader2, Shapes, Sparkles, Square, TreePine } from 'lucide-react';
import { applyJobEvent, cancelJob, startJob, watchJob, type GetToken } from '../../services/gamestudio/jobs/client';
import type { JobRecord } from '../../services/gamestudio/jobs/queue';
import { assetFileUrl, listAssets, uploadAsset, uploadSource } from '../../services/gamestudio/library/client';
import { latest, type Asset } from '../../services/gamestudio/library/schema';
import { KIT_PIECES } from '../../services/gamestudio/props/kits';
import { ModelPreview } from './ModelPreview';
import { ENGINE_BRAND } from '../../services/tela/telaBrand';

const ArgillaStudio = React.lazy(() => import('../argilla/ArgillaStudio'));
type Level = 'simple' | 'pro';
type Way = 'photo' | 'sheet' | 'sculpt' | 'kit';
const C = { panel: '#15131d', panel2: '#1a1724', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', ok: '#4ade80', bad: '#f87171' };
const WAYS: { id: Way; title: string; blurb: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'photo', title: 'From a photo', blurb: 'Snap something real. It becomes a 3D prop, refined until it matches the photo.', icon: Camera },
  { id: 'sheet', title: 'From a sheet', blurb: 'Drop concept art with the views drawn. It’s built and painted from them.', icon: FileImage },
  { id: 'sculpt', title: 'Sculpt it', blurb: 'Shape it yourself in clay, or model it with faces and edges.', icon: Shapes },
  { id: 'kit', title: 'From a kit', blurb: 'Grow a tree from our own species rules, to block out a level fast.', icon: TreePine },
];
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function PropsRoom({ getToken, level }: { getToken: GetToken; level: Level }) {
  const [way, setWay] = useState<Way>('photo');
  const [recent, setRecent] = useState<Asset[]>([]);
  const [made, setMade] = useState<Asset | null>(null);
  const refresh = () => listAssets(getToken, { kind: 'prop' }).then(r => setRecent(r.assets.slice(0, 12))).catch(() => {});
  useEffect(() => { refresh(); }, []);
  const saved = (a: Asset) => { setMade(a); refresh(); };

  return <div className="flex-1 min-h-0 overflow-auto" data-testid="gs-props">
    <div className="max-w-[1100px] mx-auto p-5 space-y-5">
      <header>
        <div className="text-[11px] font-bold tracking-[.16em] uppercase" style={{ color: C.accent }}>Props</div>
        <h2 className="text-[28px] font-black tracking-tight" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>Make a prop</h2>
        <p className="text-[13px]" style={{ color: C.dim }}>Four ways in. Whatever you make goes to the library, ready to place in a level.</p>
      </header>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))' }} role="tablist" aria-label="How to make it">
        {WAYS.map(w => { const I = w.icon; const on = w.id === way; return <button key={w.id} role="tab" aria-selected={on} onClick={() => { setWay(w.id); setMade(null); }} className="text-left p-3.5 rounded-2xl" style={{ background: on ? 'rgba(56,189,248,.10)' : C.panel, border: `1px solid ${on ? C.accent : C.line}` }} data-testid={`gs-props-way-${w.id}`}>
          <div className="flex items-center gap-2 text-[14px] font-bold"><span className="w-8 h-8 rounded-xl grid place-items-center" style={{ background: 'rgba(56,189,248,.14)', color: C.accent }}><I size={16}/></span>{w.title}</div>
          <p className="mt-1.5 text-[12px] leading-snug" style={{ color: C.dim }}>{w.blurb}</p>
        </button>; })}
      </div>

      <section className="p-4 rounded-2xl" style={{ background: C.panel2, border: `1px solid ${C.line}` }}>
        {way === 'photo' && <FromPhoto getToken={getToken} level={level} onSaved={saved}/>}
        {way === 'sheet' && <FromSheet getToken={getToken} onSaved={saved}/>}
        {way === 'sculpt' && <Sculpt getToken={getToken} onSaved={saved}/>}
        {way === 'kit' && <FromKit getToken={getToken} onSaved={saved}/>}
      </section>

      {made && <p className="text-[13px] flex items-center gap-2" style={{ color: C.ok }} data-testid="gs-props-saved"><Check size={15}/>{made.name} is in the library (v{latest(made)?.n}).</p>}

      {recent.length > 0 && <section>
        <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Recent props</h3>
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))' }}>
          {recent.map(a => <div key={a.id} className="p-2 rounded-xl" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
            <ModelPreview url={assetFileUrl(a.id)} getToken={getToken} height={130}/>
            <div className="mt-1.5 text-[12.5px] font-semibold truncate">{a.name}</div>
            <div className="text-[11px]" style={{ color: C.dim }}>{a.source.pipeline}{latest(a)?.score !== undefined ? ` · ${latest(a)!.score}%` : ''}</div>
          </div>)}
        </div>
      </section>}
    </div>
  </div>;
}

function Drop({ id, file, onFile, title, hint, height = 220 }: { id: string; file: File | null; onFile: (f: File) => void; title: string; hint: string; height?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!file) { setUrl(null); return; } const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file]);
  return <label htmlFor={id} className="block cursor-pointer" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f && /image\/(png|jpe?g)/.test(f.type)) onFile(f); }}>
    <div className="rounded-xl overflow-hidden grid place-items-center text-center" style={{ height, background: C.panel, border: `1px dashed ${file ? C.accent : C.line}` }}>
      {url ? <img src={url} alt={title} className="w-full h-full object-contain"/> : <div className="px-3" style={{ color: C.dim }}><ImagePlus size={24} className="mx-auto mb-2"/><div className="text-[13px] font-semibold" style={{ color: C.text }}>{title}</div><div className="text-[11.5px] mt-0.5">{hint}</div></div>}
    </div>
    <input id={id} type="file" accept="image/png,image/jpeg" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }}/>
  </label>;
}

const Field = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) =>
  <label htmlFor={id} className="block"><span className="text-[12px] font-semibold">{label}</span><div className="mt-1">{children}</div></label>;
const input = 'w-full h-9 px-3 rounded-lg text-[13px] outline-none';
const inputStyle = { background: C.panel, border: `1px solid ${C.line}`, color: C.text } as const;
const Go = ({ busy, disabled, children, onClick, testid }: { busy?: boolean; disabled?: boolean; children: React.ReactNode; onClick: () => void; testid: string }) =>
  <button type="button" onClick={onClick} disabled={disabled || busy} className="h-10 px-5 rounded-xl text-[14px] font-bold flex items-center gap-2 disabled:opacity-40" style={{ background: 'linear-gradient(95deg,#0ea5e9,#6366f1)', color: '#fff' }} data-testid={testid}>{busy ? <Loader2 size={15} className="animate-spin"/> : <Hammer size={15}/>}{children}</button>;
const Problem = ({ text }: { text: string | null }) => text ? <p className="text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert">{text}</p> : null;

function FromPhoto({ getToken, level, onSaved }: { getToken: GetToken; level: Level; onSaved: (a: Asset) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [subject, setSubject] = useState('');
  const [rounds, setRounds] = useState(5);
  const [job, setJob] = useState<JobRecord | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const w = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => w.current?.stop(), []);
  const active = job && (job.status === 'queued' || job.status === 'running');
  const go = async () => {
    if (!file) return;
    setErr(null); setScores([]);
    try {
      const name = slugify(subject || file.name.replace(/\.[^.]+$/, '')) || 'prop';
      const photo = await uploadSource(getToken, file, name);
      const j = await startJob(getToken, 'props.photo', { photo, name: `${name}-${Date.now().toString(36)}`, subject, rounds });
      setJob(j); w.current?.stop();
      w.current = watchJob(getToken, j.id, e => {
        if (e.type === 'progress' && e.progress.score !== undefined) setScores(s => s[s.length - 1] === e.progress.score ? s : [...s, e.progress.score!]);
        setJob(prev => {
          const next = applyJobEvent(prev ?? undefined, e) ?? null;
          if (next?.status === 'done' && next.libraryIds?.[0]) listAssets(getToken, { kind: 'prop' }).then(r => { const a = r.assets.find(x => x.id === next.libraryIds![0]); if (a) onSaved(a); });
          return next;
        });
      });
    } catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); }
  };
  return <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }} data-testid="gs-props-photo">
    <div className="space-y-3">
      <Drop id="gs-props-photo-file" file={file} onFile={setFile} title="Drop a photo" hint="One object, filling most of the frame, on a plain background if you can"/>
      <Field id="gs-props-subject" label="What is it?"><input id="gs-props-subject" value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. a stone shrine lantern" className={input} style={inputStyle}/></Field>
      {level === 'pro' && <Field id="gs-props-rounds" label={`Refine rounds · ${rounds}`}><input id="gs-props-rounds" type="range" min={1} max={8} value={rounds} onChange={e => setRounds(Number(e.target.value))} className="w-full"/></Field>}
      <div className="flex gap-2">
        {active ? <button onClick={() => job && cancelJob(getToken, job.id)} className="h-10 px-4 rounded-xl flex items-center gap-2 text-[13px] font-semibold" style={{ border: `1px solid ${C.line}` }}><Square size={13}/>Stop</button>
          : <Go onClick={go} disabled={!file} testid="gs-props-photo-go">Make the prop</Go>}
      </div>
      <Problem text={err ?? job?.error ?? null}/>
    </div>
    <div className="space-y-3">
      {job ? <>
        <div className="flex items-baseline gap-2"><span className="text-[34px] font-black tabular-nums" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>{job.progress.score !== undefined ? `${job.progress.score}%` : '—'}</span><span className="text-[12.5px]" style={{ color: C.dim }}>like the photo · goal 95%</span></div>
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.07)' }}><div className="h-full" style={{ width: `${job.progress.pct ?? 3}%`, background: job.status === 'failed' ? C.bad : job.status === 'done' ? C.ok : C.accent, transition: 'width .4s' }}/></div>
        <p className="text-[12.5px]" style={{ color: C.dim }}>{job.status === 'queued' ? 'Waiting for the graphics card…' : job.progress.note ?? 'Cutting it out and scanning the shape…'}</p>
        {scores.length > 1 && <p className="text-[12px] tabular-nums" style={{ color: C.dim }}>Rounds: {scores.map(s => `${s}%`).join(' → ')}</p>}
        {job.status === 'done' && job.libraryIds?.[0] && <ModelPreview url={assetFileUrl(job.libraryIds[0])} getToken={getToken} height={260} testid="gs-props-photo-preview"/>}
        {job.status === 'done' && !job.libraryIds?.length && <p className="text-[12.5px]" style={{ color: '#fde68a' }}>{job.libraryNote ?? 'Finished, but no model came out.'}</p>}
      </> : <div className="h-full min-h-[220px] rounded-xl grid place-items-center text-center px-6 text-[13px]" style={{ border: `1px dashed ${C.line}`, color: C.dim }}>The prop appears here, with how close each round gets to your photo.</div>}
    </div>
  </div>;
}

function FromSheet({ getToken, onSaved }: { getToken: GetToken; onSaved: (a: Asset) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [stage, setStage] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; glb: Blob; overlap: number; warnings: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const build = async () => {
    if (!file) return;
    setBusy(true); setErr(null); setResult(null); setStage('Waking up the 3D engine on this PC…');
    try {
      const t3 = await import('../../services/tela/tela3dService');
      const st = await t3.ensureTela3d();
      if (!st.online) throw new Error(`The 3D engine on this PC (${ENGINE_BRAND} 3D) isn’t running. Start the Plajah desktop app or the local server and try again.`);
      const { buildFromSheet } = await import('../../services/argilla/understand/sheetBuild');
      const out = await buildFromSheet(file, { onStage: s => setStage(s) });
      // overlap is per view (front/side/back); the room shows their mean.
      const views = Object.values(out.overlap ?? {});
      const overlap = views.length ? views.reduce((a, b) => a + b, 0) / views.length : 0;
      setResult({ url: URL.createObjectURL(out.glb), glb: out.glb, overlap, warnings: out.warnings ?? [] });
      setStage(null);
    } catch (e: any) { setErr(e.message ?? String(e)); setStage(null); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!result) return;
    try { onSaved(await uploadAsset(getToken, { kind: 'prop', name: name.trim() || file?.name.replace(/\.[^.]+$/, '') || 'Prop from a sheet', glb: result.glb, pipeline: 'sheet-to-prop', score: Math.round((result.overlap <= 1 ? result.overlap * 100 : result.overlap) * 10) / 10, tags: ['sheet'] })); }
    catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); }
  };
  return <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }} data-testid="gs-props-sheet">
    <div className="space-y-3">
      <Drop id="gs-props-sheet-file" file={file} onFile={setFile} title="Drop a sheet of drawings" hint="Front, side and back views of one object"/>
      <Field id="gs-props-sheet-name" label="Name"><input id="gs-props-sheet-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Watchtower brazier" className={input} style={inputStyle}/></Field>
      <Go onClick={build} busy={busy} disabled={!file} testid="gs-props-sheet-go">Build it from the sheet</Go>
      <Problem text={err}/>
    </div>
    <div className="space-y-3">
      {stage && <p className="text-[12.5px] flex items-center gap-2" style={{ color: C.dim }}><Loader2 size={14} className="animate-spin"/>{stage}</p>}
      {result ? <>
        <ModelPreview url={result.url} getToken={getToken} height={260} testid="gs-props-sheet-preview"/>
        <p className="text-[12.5px]" style={{ color: C.dim }}>Matches the drawings {Math.round(result.overlap <= 1 ? result.overlap * 100 : result.overlap)}%.{result.warnings.length ? ` ${result.warnings.join(' ')}` : ''}</p>
        <button onClick={save} className="h-9 px-4 rounded-xl text-[13px] font-semibold flex items-center gap-1.5" style={{ background: 'rgba(74,222,128,.14)', border: `1px solid ${C.ok}` }} data-testid="gs-props-sheet-save"><Check size={14}/>Save to library</button>
      </> : !stage && <div className="h-full min-h-[220px] rounded-xl grid place-items-center text-center px-6 text-[13px]" style={{ border: `1px dashed ${C.line}`, color: C.dim }}>The views are found, the shape is built from them, then it’s painted from your drawing.</div>}
    </div>
  </div>;
}

function Sculpt({ getToken, onSaved }: { getToken: GetToken; onSaved: (a: Asset) => void }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return <div className="flex flex-wrap items-center gap-6" data-testid="gs-props-sculpt">
    <div className="flex-1 min-w-[260px] space-y-2">
      <h3 className="text-[16px] font-bold">Sculpt or model it yourself</h3>
      <p className="text-[13px] leading-relaxed" style={{ color: C.dim }}>The Plajah 3D studio opens over the Studio: push and pull clay, or switch to modelling with faces and edges. Start from a picture or a sentence if you like. When it looks right, press <b style={{ color: C.text }}>Save to library</b>.</p>
      <Problem text={err}/>
    </div>
    <button onClick={() => setOpen(true)} className="h-11 px-5 rounded-xl text-[14px] font-bold flex items-center gap-2" style={{ background: 'linear-gradient(95deg,#a855f7,#ec4899)', color: '#fff' }} data-testid="gs-props-sculpt-open"><Sparkles size={15}/>Open the sculpting studio</button>
    {open && <Suspense fallback={<div className="fixed inset-0 z-[60] grid place-items-center text-sm" style={{ background: '#0b0a0f', color: C.dim }}>Opening the sculpting studio…</div>}>
      <ArgillaStudio sendLabel="Save to library" onClose={() => setOpen(false)}
        onSendToTela={async (glb, name) => { try { onSaved(await uploadAsset(getToken, { kind: 'prop', name: name || 'Sculpted prop', glb, pipeline: 'sculpt', tags: ['sculpt'] })); } catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); } }}/>
    </Suspense>}
  </div>;
}

function FromKit({ getToken, onSaved }: { getToken: GetToken; onSaved: (a: Asset) => void }) {
  const [pick, setPick] = useState(KIT_PIECES[0].id);
  const [seed, setSeed] = useState(1);
  const [made, setMade] = useState<{ url: string; glb: Blob; name: string; tris: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => { if (made) URL.revokeObjectURL(made.url); }, [made]);
  const piece = KIT_PIECES.find(p => p.id === pick)!;
  const make = async () => {
    setBusy(true); setErr(null);
    try {
      const [{ buildKitPiece }, { meshToGlb }] = await Promise.all([import('../../services/gamestudio/props/kits'), import('../../services/argilla/document')]);
      const p = buildKitPiece(pick, seed);
      const glb = await meshToGlb(p.mesh, p.name);
      setMade({ url: URL.createObjectURL(glb), glb, name: p.name, tris: p.mesh.indices.length / 3 });
    } catch (e: any) { setErr(e.message ?? String(e)); } finally { setBusy(false); }
  };
  const groups = [...new Set(KIT_PIECES.map(p => p.group))];
  return <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }} data-testid="gs-props-kit">
    <div className="space-y-3">
      {groups.map(g => <div key={g}>
        <div className="text-[11px] font-bold tracking-[.14em] uppercase mb-1.5" style={{ color: C.dim }}>{g}</div>
        <div className="flex flex-wrap gap-1.5">{KIT_PIECES.filter(p => p.group === g).map(p => <button key={p.id} onClick={() => { setPick(p.id); setMade(null); }} aria-pressed={p.id === pick} className="h-8 px-3 rounded-full text-[12px] font-semibold" style={{ background: p.id === pick ? 'rgba(56,189,248,.16)' : 'transparent', border: `1px solid ${p.id === pick ? C.accent : C.line}` }} data-testid={`gs-kit-${p.id}`}>{p.name}</button>)}</div>
      </div>)}
      <p className="text-[12.5px]" style={{ color: C.dim }}>{piece.blurb}</p>
      {piece.group === 'Trees and plants' && <Field id="gs-kit-seed" label={`Seed · ${seed}`}><input id="gs-kit-seed" type="range" min={1} max={50} value={seed} onChange={e => { setSeed(Number(e.target.value)); setMade(null); }} className="w-full"/></Field>}
      <Go onClick={make} busy={busy} testid="gs-kit-make">{piece.group === 'Trees and plants' ? 'Grow it' : 'Build it'}</Go>
      <Problem text={err}/>
    </div>
    <div className="space-y-3">
      {made ? <>
        <ModelPreview url={made.url} getToken={getToken} height={260} testid="gs-kit-preview"/>
        <p className="text-[12px]" style={{ color: C.dim }}>{(made.tris / 1000).toFixed(1)}k triangles</p>
        <button onClick={async () => { try { onSaved(await uploadAsset(getToken, { kind: 'prop', name: made.name, glb: made.glb, pipeline: 'kit', tags: ['kit', piece.group === 'Trees and plants' ? 'tree' : 'hard-surface'], settings: { piece: pick, seed } })); } catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); } }} className="h-9 px-4 rounded-xl text-[13px] font-semibold flex items-center gap-1.5" style={{ background: 'rgba(74,222,128,.14)', border: `1px solid ${C.ok}` }} data-testid="gs-kit-save"><Check size={14}/>Save to library</button>
      </> : <div className="h-full min-h-[220px] rounded-xl grid place-items-center text-center px-6 text-[13px]" style={{ border: `1px dashed ${C.line}`, color: C.dim }}><div><Box size={22} className="mx-auto mb-2"/>Pick a tree and grow it. Every seed grows a different one.</div></div>}
    </div>
  </div>;
}
