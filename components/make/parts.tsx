// components/make/parts.tsx — building blocks shared by the Thread, Spark Bar and Photos gallery.
import React, { useRef, useState } from 'react';
import { Mic, Plus, Play, Check, RotateCcw, Loader2, AlertTriangle, Cpu, Cloud } from 'lucide-react';
import { creditsLine, duration } from '../../services/make/money';
import { outputsOf, remakeDue } from '../../services/make/runner';
import { startListening, voiceSupport, type Listening } from '../../services/make/voice';
import type { MakeOutput, MakeRun, MakeStep, RunMode } from '../../services/make/types';

export const ink = { bg: '#020202', text: '#F5F3F7', muted: '#A9A3B3', line: 'rgba(255,255,255,0.08)', violet: '#8B5CF6', lilac: '#C4B5FD' };
export const brandGrad = 'linear-gradient(135deg,#8B5CF6,#E040FB)';

// ── run mode ──────────────────────────────────────────────────────────────────────────────────
const MODES: { id: RunMode; label: string }[] = [{ id: 'auto', label: 'Auto' }, { id: 'local', label: 'This PC' }, { id: 'cloud', label: 'Cloud' }];

export function ModeSwitch({ mode, onChange, compact }: { mode: RunMode; onChange: (m: RunMode) => void; compact?: boolean }) {
  return (
    <div role="group" aria-label="Where it runs" className="flex rounded-[10px] bg-white/[0.06] p-[3px] shrink-0">
      {MODES.map(m => (
        <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => onChange(m.id)}
          className={`rounded-lg px-3 ${compact ? 'h-7 text-xs' : 'h-[30px] text-[13px]'} transition-colors ${mode === m.id ? 'bg-white/[0.14] text-[#F5F3F7]' : 'text-[#A9A3B3] hover:text-white'}`}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

export const modeHint = (m: RunMode) => m === 'auto'
  ? 'Auto: free on your PC when it can, cloud only for what needs it. Always asks before spending.'
  : m === 'local' ? 'This PC: free and private. Some things can only be made in the cloud.' : 'Cloud: best quality, paid in credits. Always asks before spending.';

// ── mic ───────────────────────────────────────────────────────────────────────────────────────
export function MicButton({ onText, onPartial, size = 44 }: { onText: (t: string, by: 'device' | 'browser') => void; onPartial?: (t: string) => void; deviceVoice?: boolean; size?: number }) {
  const [on, setOn] = useState(false);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState('');
  const lis = useRef<Listening | null>(null);
  const by = voiceSupport();
  const start = () => {
    if (on || status) return;
    setErr('');
    const l = startListening({
      onPartial, onLevel: setLevel, onStatus: setStatus,
      onFinal: t => { setOn(false); setLevel(0); if (t) onText(t, l?.by ?? 'device'); },
      onError: m => { setErr(m); setOn(false); },
    });
    lis.current = l;
    if (l) setOn(true);
  };
  const stop = () => { lis.current?.stop(); setOn(false); };
  const busy = !on && !!status;
  return (
    <div className="relative shrink-0">
      <button type="button" aria-label={on ? 'Release to send' : busy ? status : 'Hold to talk'} aria-pressed={on}
        disabled={!by || busy}
        title={!by ? 'Voice needs a microphone' : by === 'device' ? 'Hold to talk. Turned into text on this device: private and free.' : 'Hold to talk. Your browser turns it into text.'}
        onPointerDown={e => { e.preventDefault(); start(); }} onPointerUp={stop} onPointerLeave={() => on && stop()}
        onKeyDown={e => { if ((e.key === ' ' || e.key === 'Enter') && !on) { e.preventDefault(); start(); } }}
        onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') stop(); }}
        className="rounded-full flex items-center justify-center text-white disabled:opacity-40"
        style={{ width: size, height: size, background: brandGrad, boxShadow: on ? `0 0 0 ${4 + level * 14}px rgba(224,64,251,0.25)` : undefined, transition: 'box-shadow 80ms' }}>
        {busy ? <Loader2 size={size * 0.4} className="animate-spin" /> : <Mic size={size * 0.4} />}
      </button>
      {(status || err) && <div role="status" className="absolute right-0 bottom-full mb-2 w-60 rounded-lg bg-black/90 border border-white/10 p-2 text-xs text-[#E7E3EC]">{err || status}</div>}
    </div>
  );
}

// ── composer ──────────────────────────────────────────────────────────────────────────────────
export function Composer({ onSend, mode, onMode, busy, deviceVoice, placeholder, onAttach }: {
  onSend: (t: string, voice?: 'device' | 'browser') => void; mode: RunMode; onMode: (m: RunMode) => void; busy?: boolean;
  deviceVoice?: boolean; placeholder?: string; onAttach?: () => void;
}) {
  const [text, setText] = useState('');
  const send = (t = text, voice?: 'device' | 'browser') => { if (!t.trim() || busy) return; onSend(t, voice); setText(''); };
  return (
    <form onSubmit={e => { e.preventDefault(); send(); }} className="rounded-[20px] bg-white/[0.05] border border-white/[0.12] pl-[18px] pr-3.5 pt-3.5 pb-3 flex flex-col gap-3">
      <label className="sr-only" htmlFor="make-ask">Tell Aria what to make</label>
      <input id="make-ask" value={text} onChange={e => setText(e.target.value)} autoComplete="off"
        placeholder={placeholder ?? 'Tell Aria what to make, or hold the mic and talk…'}
        className="bg-transparent outline-none text-[15px] text-[#F5F3F7] placeholder:text-[#8E879A] py-1" />
      <div className="flex items-center gap-2 flex-wrap">
        {onAttach && <button type="button" aria-label="Attach a photo or clip" onClick={onAttach} className="w-9 h-9 rounded-[10px] border border-white/[0.12] text-[#D6D1DD] flex items-center justify-center hover:bg-white/5"><Plus size={16} /></button>}
        <ModeSwitch mode={mode} onChange={onMode} />
        <span className="text-xs text-[#A9A3B3] flex-1 min-w-[160px]">{modeHint(mode)}</span>
        <MicButton deviceVoice={deviceVoice} onPartial={setText} onText={(t, by) => send(t, by)} />
      </div>
    </form>
  );
}

// ── plan card ─────────────────────────────────────────────────────────────────────────────────
function placePill(s: MakeStep) {
  if (s.blocked) return <span className="text-[#FDBA74] inline-flex items-center gap-1"><AlertTriangle size={13} />Can't run</span>;
  if (s.where === 'room') return <span>In this app</span>;
  if (s.where === 'local') return <span className="inline-flex items-center gap-1"><Cpu size={13} />This PC · free{s.estSeconds ? ` · ${duration(s.estSeconds)}` : ''}</span>;
  return <span className="inline-flex items-center gap-1"><Cloud size={13} />Cloud · {s.credits} credits{s.estSeconds ? ` · ${duration(s.estSeconds)}` : ''}</span>;
}

function StatusDot({ st, i }: { st: string; i: number }) {
  const base = 'w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0';
  if (st === 'running') return <span className={`${base} bg-[#8B5CF6]/30`}><Loader2 size={13} className="animate-spin" /></span>;
  if (st === 'done') return <span className={`${base} bg-emerald-400/20 text-emerald-300`}><Check size={13} /></span>;
  if (st === 'failed') return <span className={`${base} bg-orange-400/20 text-orange-300`}>!</span>;
  return <span className={`${base} bg-white/[0.08]`}>{i + 1}</span>;
}

export function OutputTile({ o, selected, onSelect, label, aspect }: { o: MakeOutput; selected?: boolean; onSelect?: () => void; label: string; aspect?: string }) {
  const ratio = (aspect ?? '16:9').replace(':', ' / ');
  if (o.mime.startsWith('audio')) {
    // Audio has its own controls, so it can't live inside a button: player + a separate Pick button.
    return (
      <div role="group" aria-label={label} className={`rounded-xl bg-white/[0.04] p-2.5 flex flex-col gap-2 ${selected ? 'outline outline-2 outline-offset-2 outline-[#C4B5FD]' : ''}`}>
        <div className="flex items-center justify-between text-[11px] text-white/80"><span>{o.where === 'local' ? 'This PC' : 'Cloud'}</span>{selected && <span className="text-[#C4B5FD]">Picked</span>}</div>
        <audio src={o.url} controls className="w-full h-8" draggable onDragStart={e => { e.dataTransfer.setData('application/x-plajah-make-output', JSON.stringify({ url: o.url })); e.dataTransfer.setData('text/uri-list', o.url); }} />
        {onSelect && <button type="button" aria-pressed={selected} onClick={onSelect} className="h-9 rounded-lg border border-white/[0.14] text-xs hover:bg-white/[0.06]">{selected ? 'Picked' : 'Pick this one'}</button>}
      </div>
    );
  }
  if (o.part) {
    // a code-built game part: what it is, what it costs, whether it passed, and the file
    const passed = o.part.checks.filter(c => c.ok).length;
    return (
      <div role="group" aria-label={label} className={`rounded-xl bg-white/[0.04] p-3 flex flex-col gap-1.5 text-xs ${selected ? 'outline outline-2 outline-offset-2 outline-[#C4B5FD]' : ''}`}>
        <div className="flex items-center justify-between text-white/90"><span className="font-medium">{o.part.name}</span><span className="text-white/60">This PC · free</span></div>
        <div className="text-white/70">{o.part.triangles.join(' / ')} triangles · {passed}/{o.part.checks.length} checks passed</div>
        <ul className="text-white/60 leading-5">{o.part.checks.map(c => <li key={c.label}>{c.ok ? '✓' : '✗'} {c.label}</li>)}</ul>
        <div className="flex gap-2 pt-1">
          <a href={o.url} download={`${o.part.id}.glb`} className="h-9 px-3 inline-flex items-center rounded-lg border border-white/[0.14] hover:bg-white/[0.06]">Download GLB</a>
          {onSelect && <button type="button" aria-pressed={selected} onClick={onSelect} className="h-9 px-3 rounded-lg border border-white/[0.14] hover:bg-white/[0.06]">{selected ? 'Picked' : 'Pick this one'}</button>}
        </div>
      </div>
    );
  }
  const media = o.mime.startsWith('video') ? <video src={o.url} muted loop autoPlay playsInline className="w-full h-full object-cover" />
    : <img src={o.url} alt={label} className="w-full h-full object-cover" />;
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={label}
      className={`relative rounded-xl overflow-hidden bg-white/[0.04] ${selected ? 'outline outline-2 outline-offset-2 outline-[#C4B5FD]' : 'hover:outline hover:outline-1 hover:outline-white/30'}`}
      style={{ aspectRatio: ratio }}>
      {media}
      <span className="absolute left-1.5 top-1.5 rounded-md bg-black/60 px-1.5 text-[11px] text-white/90">{o.where === 'local' ? 'This PC' : o.where === 'cloud' ? 'Cloud' : ''}</span>
    </button>
  );
}

export function PlanCard({ run, onRun, onContinue, onPick, onUse, useLabel, compact }: {
  run: MakeRun; onRun: () => void; onContinue: () => void; onPick: (stepId: string, i: number) => void;
  onUse?: (outs: MakeOutput[]) => void; useLabel?: string; compact?: boolean;
}) {
  const p = run.plan;
  const anyStarted = Object.values(run.status).some(s => s !== 'waiting');
  const running = Object.values(run.status).includes('running');
  const paused = anyStarted && !running && p.steps.some(s => run.status[s.id] === 'waiting');
  const finished = p.steps.every(s => run.status[s.id] === 'done');
  const failed = p.steps.some(s => run.status[s.id] === 'failed');
  const remakeFrom = finished ? remakeDue(run) : undefined;
  const remakeCredits = remakeFrom ? p.steps.slice(p.steps.indexOf(remakeFrom)).reduce((a, s) => a + (s.credits ?? 0), 0) : 0;
  const lastWithOutputs = [...p.steps].reverse().find(s => outputsOf(run, s.id).length);
  return (
    <div className="rounded-2xl bg-white/[0.04] border border-white/[0.09] overflow-hidden">
      {p.steps.map((s, i) => {
        const outs = outputsOf(run, s.id);
        const pickIdx = Math.min(run.picks[s.id] ?? 0, Math.max(0, outs.length - 1));
        return (
          <div key={s.id} className="border-b border-white/[0.06] last:border-b-0">
            <div className={`grid grid-cols-[28px_minmax(0,1fr)_auto] gap-3.5 items-center ${compact ? 'px-4 py-2.5' : 'px-[18px] py-3.5'}`}>
              <StatusDot st={run.status[s.id]} i={i} />
              <span className="text-sm text-[#F5F3F7]">{s.label}</span>
              <span className="text-[13px] text-[#A9A3B3] text-right">{placePill(s)}</span>
            </div>
            {s.blocked && <div className="px-[18px] pb-3 -mt-1 pl-[60px] text-[13px] text-[#FDBA74]">{s.blocked}</div>}
            {run.errors[s.id] && <div className="px-[18px] pb-3 -mt-1 pl-[60px] text-[13px] text-[#FDBA74]">{run.errors[s.id]}{s.where === 'cloud' ? ' Nothing was charged.' : ''}</div>}
            {outs.length > 0 && (
              <div className={`px-[18px] pb-3.5 pl-[60px] grid gap-2.5 ${outs.length > 1 ? (compact ? 'grid-cols-4' : 'grid-cols-4') : 'grid-cols-2'}`}>
                {outs.map((o, k) => (
                  <OutputTile key={o.url + k} o={o} aspect={s.aspect} label={`${s.label}, option ${k + 1}`}
                    selected={outs.length > 1 && k === pickIdx} onSelect={outs.length > 1 ? () => onPick(s.id, k) : undefined} />
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-3 px-[18px] py-3.5 bg-white/[0.03] flex-wrap">
        <span className="text-[13px] text-[#A9A3B3]">
          {p.blocked ? 'Fix the step above to run this plan.'
            : p.totalCredits > 0 ? <>Total: {creditsLine(p.totalCredits)}. Nothing is charged if a step fails.</>
            : 'Free: everything runs on this PC.'}
          {anyStarted && run.creditsSpent > 0 && <> · Spent {run.creditsSpent}</>}
        </span>
        <div className="flex gap-2">
          {!anyStarted && !p.blocked && (
            <button type="button" onClick={onRun} className="h-10 px-[18px] rounded-[10px] bg-[#8B5CF6] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#7C4DEB]"><Play size={14} />Run it</button>
          )}
          {running && <span className="h-10 px-3 inline-flex items-center gap-2 text-sm text-[#C4B5FD]"><Loader2 size={14} className="animate-spin" />Making…</span>}
          {(paused || failed) && !running && (
            <button type="button" onClick={onContinue} className="h-10 px-[18px] rounded-[10px] bg-[#8B5CF6] text-white text-sm font-semibold inline-flex items-center gap-2">
              {failed ? <><RotateCcw size={14} />Try again</> : <><Play size={14} />Continue with #{(run.picks[p.steps.find(s => run.status[s.id] === 'waiting')?.fromStep ?? ''] ?? 0) + 1}</>}
            </button>
          )}
          {remakeFrom && !running && (
            <button type="button" onClick={onContinue} className="h-10 px-4 rounded-[10px] border border-white/[0.14] text-sm text-[#F5F3F7] inline-flex items-center gap-2"><RotateCcw size={14} />Remake with this pick{remakeCredits ? ` · ${remakeCredits} credits` : ''}</button>
          )}
          {finished && onUse && lastWithOutputs && p.steps.at(-1)?.kind !== 'place' && (
            <button type="button" onClick={() => { const o = outputsOf(run, lastWithOutputs.id); onUse([o[Math.min(run.picks[lastWithOutputs.id] ?? 0, o.length - 1)]]); }}
              className="h-10 px-[18px] rounded-[10px] bg-white text-black text-sm font-semibold">{useLabel ?? 'Use'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
