// Chora Modular — the ensemble editor (docs/chora-modular-spec.md §5).
//
// Two faces of one ensemble:
//   • the front panel: macro knobs, starter picker, a small keyboard to audition;
//   • the patch canvas: modules as boxes with ports, cables drawn port-to-port, an inspector for
//     the selected module's parameters (a step grid for the sequencer) or the selected cable.
// Poly modules carry a badge and feedback cables are dashed — both from analyzeEnsemble, the TS
// mirror of the Rust compile, so the canvas shows what the engine will actually do.
//
// Pure UI: every edit is handed to `onChange(next, what)`. The host decides how it reaches the
// engine (an instrument track via applyModularPatch, an FX instance via FxInstance.data).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, ClipboardPaste, Plus, Trash2, Waypoints, X } from 'lucide-react';
import {
  MODULE_KINDS, externalSpecs, type ModuleCategory, type ModuleKindSpec, type ParamSpec, type SignalKind,
} from '../../../../services/melos/instruments/modular/catalog';
import {
  addModule, analyzeEnsemble, connect, disconnect, ensembleShareCode, moveModule, paramsOf, parseShareCode,
  removeModule, setCableAmount, setMacroValue, setParam, specOf, validateEnsemble, type Ensemble, type ModuleNode, type PortRef,
} from '../../../../services/melos/instruments/modular/patch';

export type EnsembleChange = 'param' | 'macro' | 'move' | 'structure' | 'replace';

export interface ModularCanvasProps {
  ensemble: Ensemble;
  onChange: (next: Ensemble, what: EnsembleChange) => void;
  /** Starters offered in the picker (same mode as the ensemble). */
  starters: readonly Ensemble[];
  /** Optional shelves for the picker (each starter in one group); flat list when absent. */
  groups?: readonly { label: string; ensembles: readonly Ensemble[] }[];
  /** Blank ensemble for "New". */
  onNew?: () => Ensemble;
  /** Instrument mode: audition keys. */
  onNoteOn?: (note: number, velocity: number) => void;
  onNoteOff?: (note: number) => void;
  /** FX mode: macro values live on the device (m1..m8), not in the ensemble. */
  macroValues?: number[];
  onMacro?: (index: number, value: number) => void;
  maxMacros?: number;
  height?: number;
}

// ── geometry ────────────────────────────────────────────────────────────────
const W = 150;
const HEAD = 26;
const ROW = 17;
const PAD = 6;
const boxHeight = (s: ModuleKindSpec) => HEAD + Math.max(s.ins.length, s.outs.length, 1) * ROW + PAD;
const inPos = (m: ModuleNode, i: number) => ({ x: m.x, y: m.y + HEAD + i * ROW + ROW / 2 });
const outPos = (m: ModuleNode, i: number) => ({ x: m.x + W, y: m.y + HEAD + i * ROW + ROW / 2 });

export const SIGNAL_COLOR: Record<SignalKind, string> = {
  audio: '#2DD4BF',
  pitch: '#A78BFA',
  gate: '#F472B6',
  cv: '#FBBF24',
};

const CATEGORY_LABEL: Record<ModuleCategory, string> = {
  io: 'In / Out', source: 'Sources', filter: 'Filters', modulation: 'Modulation', sequencer: 'Sequencers',
  math: 'Utility', effect: 'Effects', engine: 'Engines',
};
const CATEGORY_ORDER: ModuleCategory[] = ['source', 'filter', 'modulation', 'sequencer', 'math', 'effect', 'engine', 'io'];

function cablePath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
}

function fmt(p: ParamSpec, v: number): string {
  if (p.options) return p.options[Math.round(v)] ?? String(v);
  const abs = Math.abs(v);
  const s = p.step && p.step >= 1 ? String(Math.round(v)) : abs >= 1000 ? `${(v / 1000).toFixed(1)}k` : abs >= 100 ? v.toFixed(0) : abs >= 10 ? v.toFixed(1) : v.toFixed(2);
  return p.unit ? `${s} ${p.unit}` : s;
}

// slider position ↔ value, honouring exp curves (Hz, ms)
function toSlider(p: ParamSpec, v: number): number {
  if (p.curve === 'exp' && p.min > 0) return Math.log(v / p.min) / Math.log(p.max / p.min);
  return (v - p.min) / (p.max - p.min || 1);
}
function fromSlider(p: ParamSpec, t: number): number {
  let v = p.curve === 'exp' && p.min > 0 ? p.min * Math.pow(p.max / p.min, t) : p.min + t * (p.max - p.min);
  if (p.step) v = Math.round(v / p.step) * p.step;
  return Math.max(p.min, Math.min(p.max, v));
}

// ── a small drag knob ───────────────────────────────────────────────────────
function Knob({ value, onChange, label, color = '#2DD4BF', size = 46 }: { value: number; onChange: (v: number) => void; label: string; color?: string; size?: number }) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const r = size / 2 - 4;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  const ang = a0 + (a1 - a0) * value;
  const arc = (from: number, to: number) => {
    const p = (a: number) => `${size / 2 + r * Math.cos(a)},${size / 2 + r * Math.sin(a)}`;
    return `M${p(from)} A${r},${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
  };
  return (
    <div className="flex flex-col items-center gap-1 select-none" style={{ width: size + 18 }}>
      <svg
        width={size} height={size} className="cursor-ns-resize touch-none"
        role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(value.toFixed(3))} tabIndex={0}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') { ev.preventDefault(); onChange(Math.min(1, value + 0.02)); }
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') { ev.preventDefault(); onChange(Math.max(0, value - 0.02)); }
        }}
        onPointerDown={(ev) => { (ev.target as Element).setPointerCapture(ev.pointerId); drag.current = { y: ev.clientY, v: value }; }}
        onPointerMove={(ev) => {
          if (!drag.current) return;
          const k = ev.shiftKey ? 0.001 : 0.005;
          onChange(Math.max(0, Math.min(1, drag.current.v + (drag.current.y - ev.clientY) * k)));
        }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => onChange(0.5)}
      >
        <path d={arc(a0, a1)} stroke="rgba(255,255,255,0.12)" strokeWidth={4} fill="none" strokeLinecap="round" />
        {value > 0.001 && <path d={arc(a0, ang)} stroke={color} strokeWidth={4} fill="none" strokeLinecap="round" />}
        <circle cx={size / 2} cy={size / 2} r={r - 7} fill="#151a22" stroke="rgba(255,255,255,0.1)" />
        <line x1={size / 2} y1={size / 2} x2={size / 2 + (r - 9) * Math.cos(ang)} y2={size / 2 + (r - 9) * Math.sin(ang)} stroke="#fff" strokeWidth={2} strokeLinecap="round" />
      </svg>
      <div className="text-[10px] leading-tight text-white/70 text-center truncate w-full" title={label}>{label}</div>
    </div>
  );
}

// ── param slider row (inspector) ────────────────────────────────────────────
function ParamRow({ p, value, onChange }: { p: ParamSpec; value: number; onChange: (v: number) => void }) {
  if (p.options) {
    return (
      <label className="flex items-center gap-2 text-[11px]">
        <span className="w-20 shrink-0 text-white/60 truncate">{p.label}</span>
        <select
          className="flex-1 bg-[#10141b] border border-white/10 rounded px-1.5 py-0.5 text-white/90"
          value={Math.round(value)} onChange={(ev) => onChange(Number(ev.target.value))}
        >
          {p.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
        </select>
      </label>
    );
  }
  return (
    <label className="flex items-center gap-2 text-[11px]">
      <span className="w-20 shrink-0 text-white/60 truncate" title={p.label}>{p.label}</span>
      <input
        type="range" min={0} max={1} step={0.001} value={toSlider(p, value)}
        onChange={(ev) => onChange(fromSlider(p, Number(ev.target.value)))}
        onDoubleClick={() => onChange(p.default)}
        className="flex-1 accent-teal-400 h-1"
        aria-label={p.label}
      />
      <span className="w-16 text-right tabular-nums text-white/80">{fmt(p, value)}</span>
    </label>
  );
}

// the sequencer's 16 steps as a grid: note (drag) + gate (click)
function StepGrid({ m, spec, onParam }: { m: ModuleNode; spec: ModuleKindSpec; onParam: (i: number, v: number) => void }) {
  const vals = paramsOf(m);
  const noteAt = spec.params.findIndex((p) => p.key === 'n0');
  const gateAt = spec.params.findIndex((p) => p.key === 'g0');
  const len = Math.round(vals[spec.params.findIndex((p) => p.key === 'length')] ?? 16);
  const drag = useRef<{ i: number; y: number; v: number } | null>(null);
  if (noteAt < 0 || gateAt < 0) return null;
  return (
    <div className="mt-2">
      <div className="text-[10px] uppercase tracking-wider text-white/40 mb-1">Steps — drag a bar for the note, click the dot for the gate</div>
      <div className="grid grid-cols-16 gap-[3px]" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
        {Array.from({ length: 16 }, (_, i) => {
          const n = vals[noteAt + i];
          const gate = vals[gateAt + i];
          const on = i < len;
          return (
            <div key={i} className={`flex flex-col items-center gap-1 ${on ? '' : 'opacity-30'}`}>
              <div
                className="relative w-full h-16 rounded bg-white/5 cursor-ns-resize touch-none"
                onPointerDown={(ev) => { (ev.target as Element).setPointerCapture(ev.pointerId); drag.current = { i, y: ev.clientY, v: n }; }}
                onPointerMove={(ev) => { if (drag.current?.i === i) onParam(noteAt + i, Math.max(-24, Math.min(24, Math.round(drag.current.v + (drag.current.y - ev.clientY) / 4)))); }}
                onPointerUp={() => { drag.current = null; }}
                title={`Step ${i + 1}: ${n > 0 ? '+' : ''}${n} st`}
              >
                <div className="absolute left-0 right-0 bg-teal-400/80 rounded-sm" style={{ bottom: `${((n + 24) / 48) * 100}%`, height: 3 }} />
                <div className="absolute left-0 right-0 top-1/2 border-t border-white/10" />
              </div>
              <button
                type="button" aria-label={`Gate ${i + 1}`}
                className={`w-3 h-3 rounded-full border ${gate > 0.5 ? 'bg-pink-400 border-pink-300' : 'border-white/30'}`}
                onClick={() => onParam(gateAt + i, gate > 0.5 ? 0 : 1)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// bind one of the selected module's params to a front-panel macro (new or existing)
function BindRow({ e, m, spec, params, maxMacros, onChange }: {
  e: Ensemble; m: ModuleNode; spec: ModuleKindSpec; params: ParamSpec[]; maxMacros: number;
  onChange: (next: Ensemble, what: EnsembleChange) => void;
}) {
  const [param, setParamKey] = useState(params[0]?.key ?? '');
  const [macro, setMacro] = useState(-1);
  const p = params.find((x) => x.key === param) ?? params[0];
  if (!p) return null;
  const idx = spec.params.indexOf(p);
  const canNew = e.macros.length < maxMacros;
  const bind = () => {
    const binding = { module: m.id, param: idx, min: p.min, max: p.max, curve: p.options || (p.step ?? 0) >= 1 ? 'step' as const : p.curve === 'exp' ? 'exp' as const : 'lin' as const };
    if (macro < 0) {
      if (!canNew) return;
      const t = Math.max(0, Math.min(1, toSlider(p, paramsOf(m)[idx])));
      onChange({ ...e, macros: [...e.macros, { label: p.label, value: t, bindings: [binding] }] }, 'structure');
    } else {
      onChange({
        ...e,
        macros: e.macros.map((mac, i) => (i === macro ? { ...mac, bindings: [...mac.bindings.filter((b) => !(b.module === m.id && b.param === idx)), binding] } : mac)),
      }, 'structure');
    }
  };
  return (
    <div className="mt-3 pt-2 border-t border-white/10 flex flex-col gap-1.5">
      <div className="text-[10px] uppercase tracking-wider text-white/40">Front panel</div>
      <div className="flex items-center gap-1 text-[11px]">
        <select aria-label="Parameter to bind" className="flex-1 min-w-0 bg-[#10141b] border border-white/10 rounded px-1 py-0.5" value={p.key} onChange={(ev) => setParamKey(ev.target.value)}>
          {params.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        <span className="text-white/40">→</span>
        <select aria-label="Macro" className="w-24 bg-[#10141b] border border-white/10 rounded px-1 py-0.5" value={macro} onChange={(ev) => setMacro(Number(ev.target.value))}>
          {canNew && <option value={-1}>New macro</option>}
          {e.macros.slice(0, maxMacros).map((mac, i) => <option key={i} value={i}>{mac.label}</option>)}
        </select>
        <button type="button" onClick={bind} disabled={macro < 0 && !canNew}
          className="h-6 px-2 rounded bg-teal-500/80 text-black font-semibold disabled:opacity-40">Bind</button>
      </div>
    </div>
  );
}

// ── the component ───────────────────────────────────────────────────────────
interface Pending { from: PortRef; dir: 'out' | 'in'; x: number; y: number }

export const ModularCanvas: React.FC<ModularCanvasProps> = ({
  ensemble: e, onChange, starters, groups, onNew, onNoteOn, onNoteOff, macroValues, onMacro, maxMacros = 16, height = 460,
}) => {
  const [selected, setSelected] = useState<{ kind: 'module' | 'cable'; id: string } | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; ox: number; oy: number } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [menu, setMenu] = useState(false);
  const [share, setShare] = useState<string | null>(null);
  const [shareError, setShareError] = useState('');
  const [held, setHeld] = useState<Set<number>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);
  const eRef = useRef(e);
  eRef.current = e;

  const analysis = useMemo(() => analyzeEnsemble(e), [e]);
  const issues = useMemo(() => validateEnsemble(e).filter((i) => i.level === 'error'), [e]);
  const byId = useMemo(() => new Map(e.modules.map((m) => [m.id, m])), [e.modules]);
  const pos = useCallback((m: ModuleNode): ModuleNode => (drag && drag.id === m.id ? { ...m, x: drag.ox + drag.dx, y: drag.oy + drag.dy } : m), [drag]);

  const canvasSize = useMemo(() => {
    let w = 900, h = height;
    for (const m of e.modules) { const s = specOf(m); w = Math.max(w, m.x + W + 120); h = Math.max(h, m.y + (s ? boxHeight(s) : 60) + 80); }
    return { w, h };
  }, [e.modules, height]);

  const local = useCallback((ev: { clientX: number; clientY: number }) => {
    const r = scroller.current!.getBoundingClientRect();
    return { x: ev.clientX - r.left + scroller.current!.scrollLeft, y: ev.clientY - r.top + scroller.current!.scrollTop };
  }, []);

  // keyboard: Delete removes the selection
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!selected || (ev.key !== 'Delete' && ev.key !== 'Backspace')) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      if (selected.kind === 'cable') onChange(disconnect(eRef.current, selected.id), 'structure');
      else if (selected.id !== 'out') onChange(removeModule(eRef.current, selected.id), 'structure');
      setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, onChange]);

  const finishCable = useCallback((ev: React.PointerEvent | PointerEvent, p: Pending) => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
    const port = el?.closest('[data-port]') as HTMLElement | null;
    if (!port) return;
    const [mod, dir, idx] = (port.dataset.port ?? '').split('|');
    if (!mod || dir === p.dir) return;
    const other: PortRef = { module: mod, port: Number(idx) };
    const from = p.dir === 'out' ? p.from : other;
    const to = p.dir === 'out' ? other : p.from;
    try {
      const r = connect(eRef.current, from, to);
      onChange(r.ensemble, 'structure');
      setSelected({ kind: 'cable', id: r.id });
    } catch { /* invalid port — ignore */ }
  }, [onChange]);

  const addKind = (spec: ModuleKindSpec) => {
    const s = scroller.current;
    const x = Math.round((s ? s.scrollLeft + s.clientWidth / 2 : 300) - W / 2 + (Math.random() * 40 - 20));
    const y = Math.round((s ? s.scrollTop + s.clientHeight / 3 : 150) + (Math.random() * 40 - 20));
    const ext = spec.kind >= 200 ? { device: (spec as { device?: string }).device } : {};
    const r = addModule(e, spec.kind, Math.max(10, x), Math.max(10, y), ext);
    onChange(r.ensemble, 'structure');
    setSelected({ kind: 'module', id: r.id });
    setMenu(false);
  };

  const menuGroups = useMemo(() => {
    const all = [...MODULE_KINDS, ...(e.mode === 'fx' ? externalSpecs() : [])];
    return CATEGORY_ORDER.map((c) => ({
      c,
      kinds: all.filter((k) => k.category === c && !(k.name === 'out') && !(e.mode === 'fx' ? k.name === 'noteIn' : k.name === 'audioIn')),
    })).filter((g) => g.kinds.length);
  }, [e.mode]);

  const macros = e.macros.slice(0, maxMacros);
  const macroVal = (i: number) => (macroValues ? macroValues[i] ?? 0.5 : e.macros[i]?.value ?? 0);
  const setMacro = (i: number, v: number) => {
    if (onMacro) onMacro(i, v);
    else onChange(setMacroValue(e, i, v), 'macro');
  };

  const selModule = selected?.kind === 'module' ? byId.get(selected.id) : undefined;
  const selSpec = selModule ? specOf(selModule) : undefined;
  const selCable = selected?.kind === 'cable' ? e.cables.find((c) => c.id === selected.id) : undefined;

  // keys
  const keyDown = (n: number) => { if (!onNoteOn || held.has(n)) return; onNoteOn(n, 100); setHeld((h) => new Set(h).add(n)); };
  const keyUp = (n: number) => { if (!held.has(n)) return; onNoteOff?.(n); setHeld((h) => { const x = new Set(h); x.delete(n); return x; }); };

  return (
    <div className="flex flex-col gap-2 text-white select-none" data-modular-canvas>
      {/* ── front panel ── */}
      <div className="rounded-xl border border-white/10 bg-[#0d1117] p-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: e.color ?? '#14B8A6' }} />
          <div className="font-semibold text-[13px]">{e.name}</div>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-white/50 uppercase tracking-wider">{e.mode === 'fx' ? 'Effect' : `${e.voices} voice${e.voices === 1 ? '' : 's'}`}</span>
          <div className="flex-1" />
          <select
            aria-label="Starter ensemble"
            className="bg-[#10141b] border border-white/10 rounded-lg px-2 py-1 text-[11px]"
            value={starters.some((s) => s.id === e.id) ? e.id : ''}
            onChange={(ev) => {
              const s = starters.find((x) => x.id === ev.target.value);
              if (s) { onChange(JSON.parse(JSON.stringify(s)) as Ensemble, 'replace'); setSelected(null); }
              else if (ev.target.value === '__new' && onNew) { onChange(onNew(), 'replace'); setSelected(null); }
            }}
          >
            {!starters.some((s) => s.id === e.id) && <option value="">{e.name} (edited)</option>}
            {groups
              ? groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.ensembles.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))
              : starters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            {onNew && <option value="__new">New blank ensemble</option>}
          </select>
          {e.mode === 'instrument' && (
            <label className="flex items-center gap-1 text-[11px] text-white/60">
              Voices
              <input
                type="number" min={1} max={16} value={e.voices}
                onChange={(ev) => onChange({ ...e, voices: Math.max(1, Math.min(16, Math.round(Number(ev.target.value) || 1))) }, 'structure')}
                className="w-12 bg-[#10141b] border border-white/10 rounded px-1 py-0.5 text-white"
              />
            </label>
          )}
          <button type="button" className="h-7 px-2 rounded-lg border border-white/10 text-[11px] flex items-center gap-1 hover:bg-white/5"
            onClick={() => { setShare(ensembleShareCode(e)); setShareError(''); }}>
            <Copy size={12} /> Share
          </button>
          <button type="button" className="h-7 px-2 rounded-lg border border-white/10 text-[11px] flex items-center gap-1 hover:bg-white/5"
            onClick={() => { setShare(''); setShareError(''); }}>
            <ClipboardPaste size={12} /> Paste
          </button>
        </div>
        {e.description && <div className="text-[11px] text-white/50">{e.description}</div>}
        {share !== null && (
          <div className="flex items-center gap-2">
            <input
              aria-label="Share code"
              className="flex-1 bg-[#10141b] border border-white/10 rounded px-2 py-1 text-[11px] font-mono"
              value={share} placeholder="Paste a PJE1. share code" onChange={(ev) => setShare(ev.target.value)}
              onFocus={(ev) => ev.target.select()}
            />
            <button type="button" className="h-7 px-2 rounded-lg bg-teal-500/80 text-black text-[11px] font-semibold"
              onClick={() => {
                if (share && share === ensembleShareCode(e)) { void navigator.clipboard?.writeText(share); setShare(null); return; }
                try {
                  const next = parseShareCode(share ?? '');
                  if (next.mode !== e.mode) throw new Error(`that is ${next.mode === 'fx' ? 'an effect' : 'an instrument'} ensemble`);
                  onChange(next, 'replace'); setShare(null);
                } catch (err) { setShareError(String((err as Error).message ?? err)); }
              }}>
              {share && share === ensembleShareCode(e) ? 'Copy' : 'Load'}
            </button>
            <button type="button" aria-label="Close share" onClick={() => setShare(null)} className="text-white/40 hover:text-white"><X size={14} /></button>
          </div>
        )}
        {shareError && <div className="text-[11px] text-rose-300">{shareError}</div>}
        <div className="flex flex-wrap gap-1">
          {macros.length === 0 && <div className="text-[11px] text-white/40">No macros yet — bind a module parameter from the inspector.</div>}
          {macros.map((mac, i) => (
            <Knob key={i} label={mac.label} value={macroVal(i)} onChange={(v) => setMacro(i, v)} color={e.color ?? '#2DD4BF'} />
          ))}
        </div>
        {onNoteOn && (
          <div className="flex h-12 select-none touch-none" onPointerLeave={() => held.forEach(keyUp)}>
            {Array.from({ length: 25 }, (_, i) => 48 + i).map((n) => {
              const black = [1, 3, 6, 8, 10].includes(n % 12);
              return (
                <div
                  key={n}
                  role="button" aria-label={`Note ${n}`}
                  className={`${black ? 'w-4 -mx-2 z-10 h-8 bg-[#111] border-black' : 'flex-1 bg-white/90 border-black/30'} border rounded-b ${held.has(n) ? '!bg-teal-400' : ''}`}
                  onPointerDown={(ev) => { (ev.target as Element).releasePointerCapture?.(ev.pointerId); keyDown(n); }}
                  onPointerUp={() => keyUp(n)}
                  onPointerEnter={(ev) => { if (ev.buttons) keyDown(n); }}
                  onPointerOut={() => keyUp(n)}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* ── canvas + inspector ── */}
      <div className="flex gap-2" style={{ height }}>
        <div className="relative flex-1 rounded-xl border border-white/10 bg-[#080b10] overflow-hidden">
          <div className="absolute top-2 left-2 z-20 flex items-center gap-2">
            <button type="button" onClick={() => setMenu((x) => !x)}
              className="h-7 px-2.5 rounded-lg bg-teal-500/90 text-black text-[11px] font-semibold flex items-center gap-1 shadow">
              <Plus size={12} /> Module
            </button>
            <span className="text-[10px] text-white/40 hidden md:inline">Drag from a port to a port to patch · click a cable to select · Delete removes</span>
          </div>
          {menu && (
            <div className="absolute top-11 left-2 z-30 w-[420px] max-h-[80%] overflow-auto rounded-xl border border-white/10 bg-[#0f141b] p-2 shadow-2xl">
              {menuGroups.map((g) => (
                <div key={g.c} className="mb-2">
                  <div className="text-[10px] uppercase tracking-wider text-white/40 px-1 mb-1">{CATEGORY_LABEL[g.c]}</div>
                  <div className="grid grid-cols-2 gap-1">
                    {g.kinds.map((k) => (
                      <button key={k.kind} type="button" onClick={() => addKind(k)}
                        className="text-left px-2 py-1.5 rounded-lg hover:bg-white/5 border border-transparent hover:border-white/10" title={k.blurb}>
                        <div className="text-[12px] font-medium">{k.label}</div>
                        <div className="text-[10px] text-white/45 line-clamp-2">{k.blurb}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div
            ref={scroller}
            className="absolute inset-0 overflow-auto"
            style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '20px 20px' }}
            onPointerDown={(ev) => { if (ev.target === ev.currentTarget || (ev.target as Element).tagName === 'svg') { setSelected(null); setMenu(false); } }}
            onPointerMove={(ev) => {
              if (pending) { const p = local(ev); setPending({ ...pending, x: p.x, y: p.y }); }
            }}
            onPointerUp={(ev) => { if (pending) { finishCable(ev, pending); setPending(null); } }}
          >
            <div className="relative" style={{ width: canvasSize.w, height: canvasSize.h }}>
              <svg className="absolute inset-0" width={canvasSize.w} height={canvasSize.h}>
                {e.cables.map((c) => {
                  const a = byId.get(c.from.module), b = byId.get(c.to.module);
                  if (!a || !b) return null;
                  const sa = specOf(a);
                  const sig = sa?.outs[c.from.port]?.signal ?? 'cv';
                  const fb = analysis.feedback.has(c.id);
                  const sel = selected?.kind === 'cable' && selected.id === c.id;
                  const d = cablePath(outPos(pos(a), c.from.port), inPos(pos(b), c.to.port));
                  return (
                    <g key={c.id}>
                      <path d={d} stroke="transparent" strokeWidth={12} fill="none" className="cursor-pointer"
                        onPointerDown={(ev) => { ev.stopPropagation(); setSelected({ kind: 'cable', id: c.id }); }}
                        onDoubleClick={() => { onChange(disconnect(e, c.id), 'structure'); setSelected(null); }} />
                      <path d={d} stroke={SIGNAL_COLOR[sig]} strokeOpacity={sel ? 1 : 0.75} strokeWidth={sel ? 3.5 : 2.2} fill="none"
                        strokeDasharray={fb ? '6 4' : undefined} pointerEvents="none" />
                    </g>
                  );
                })}
                {pending && (() => {
                  const m = byId.get(pending.from.module);
                  if (!m) return null;
                  const p = pending.dir === 'out' ? outPos(pos(m), pending.from.port) : inPos(pos(m), pending.from.port);
                  return <path d={pending.dir === 'out' ? cablePath(p, pending) : cablePath(pending, p)} stroke="#fff" strokeOpacity={0.6} strokeWidth={2} fill="none" strokeDasharray="3 3" pointerEvents="none" />;
                })()}
              </svg>
              {e.modules.map((m0) => {
                const m = pos(m0);
                const s = specOf(m);
                if (!s) {
                  return (
                    <div key={m.id} className="absolute rounded-lg border border-rose-400/50 bg-rose-950/60 text-[11px] p-2" style={{ left: m.x, top: m.y, width: W }}>
                      Missing engine {m.device ?? m.kind}
                    </div>
                  );
                }
                const sel = selected?.kind === 'module' && selected.id === m.id;
                const poly = e.voices > 1 && analysis.poly.has(m.id);
                return (
                  <div
                    key={m.id}
                    className={`absolute rounded-lg border bg-[#121821] shadow-lg ${sel ? 'border-teal-300' : 'border-white/12'}`}
                    style={{ left: m.x, top: m.y, width: W, height: boxHeight(s), borderColor: sel ? undefined : 'rgba(255,255,255,0.12)' }}
                    onPointerDown={(ev) => { ev.stopPropagation(); setSelected({ kind: 'module', id: m.id }); setMenu(false); }}
                  >
                    <div
                      className="flex items-center gap-1 px-2 rounded-t-lg cursor-grab active:cursor-grabbing touch-none"
                      style={{ height: HEAD, background: s.category === 'io' ? 'rgba(45,212,191,0.15)' : s.category === 'engine' ? 'rgba(239,68,68,0.15)' : 'rgba(255,255,255,0.05)' }}
                      onPointerDown={(ev) => { (ev.target as Element).setPointerCapture(ev.pointerId); const p = local(ev); setDrag({ id: m.id, dx: 0, dy: 0, ox: m0.x - p.x, oy: m0.y - p.y }); }}
                      onPointerMove={(ev) => { if (drag?.id === m.id) { const p = local(ev); setDrag({ ...drag, dx: p.x, dy: p.y }); } }}
                      onPointerUp={() => {
                        if (drag?.id === m.id) {
                          const nx = Math.max(0, Math.round(drag.ox + drag.dx)), ny = Math.max(0, Math.round(drag.oy + drag.dy));
                          setDrag(null);
                          if (drag.dx !== 0 || drag.dy !== 0) onChange(moveModule(e, m.id, nx, ny), 'move');
                        }
                      }}
                    >
                      <span className="text-[11.5px] font-semibold truncate flex-1">{m.label ?? s.label}</span>
                      {poly && <span className="text-[9px] px-1 rounded bg-violet-500/30 text-violet-200" title="One copy per voice">POLY</span>}
                    </div>
                    {s.ins.map((p, i) => (
                      <div key={`i${i}`} className="absolute left-0 flex items-center text-[10px] text-white/70" style={{ top: HEAD + i * ROW, height: ROW }}>
                        <span
                          data-port={`${m.id}|in|${i}`}
                          className="w-3 h-3 -ml-1.5 rounded-full border-2 bg-[#080b10] cursor-crosshair hover:scale-125 transition-transform"
                          style={{ borderColor: SIGNAL_COLOR[p.signal] }}
                          title={`${p.label} (${p.signal})`}
                          onPointerDown={(ev) => { ev.stopPropagation(); const q = local(ev); setPending({ from: { module: m.id, port: i }, dir: 'in', x: q.x, y: q.y }); }}
                        />
                        <span className="ml-1.5">{p.label}</span>
                      </div>
                    ))}
                    {s.outs.map((p, i) => (
                      <div key={`o${i}`} className="absolute right-0 flex items-center text-[10px] text-white/70" style={{ top: HEAD + i * ROW, height: ROW }}>
                        <span className="mr-1.5">{p.label}</span>
                        <span
                          data-port={`${m.id}|out|${i}`}
                          className="w-3 h-3 -mr-1.5 rounded-full cursor-crosshair hover:scale-125 transition-transform"
                          style={{ background: SIGNAL_COLOR[p.signal] }}
                          title={`${p.label} (${p.signal})`}
                          onPointerDown={(ev) => { ev.stopPropagation(); const q = local(ev); setPending({ from: { module: m.id, port: i }, dir: 'out', x: q.x, y: q.y }); }}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="absolute bottom-2 left-2 flex items-center gap-3 text-[10px] text-white/45 pointer-events-none">
            {(Object.keys(SIGNAL_COLOR) as SignalKind[]).map((k) => (
              <span key={k} className="flex items-center gap-1"><span className="w-3 h-[3px] rounded" style={{ background: SIGNAL_COLOR[k] }} />{k}</span>
            ))}
            <span className="flex items-center gap-1"><Waypoints size={11} /> dashed = feedback (32-sample delay)</span>
          </div>
          {issues.length > 0 && (
            <div className="absolute bottom-2 right-2 max-w-[50%] text-[10px] text-rose-200 bg-rose-950/70 border border-rose-400/30 rounded px-2 py-1">{issues[0].message}</div>
          )}
        </div>

        {/* inspector */}
        <div className="w-[300px] shrink-0 rounded-xl border border-white/10 bg-[#0d1117] p-3 overflow-auto">
          {!selModule && !selCable && (
            <div className="text-[11px] text-white/50 leading-relaxed">
              <div className="text-white/80 font-semibold text-[12px] mb-1">Inspector</div>
              Select a module to set its knobs, or a cable to set how much of it gets through.
              <div className="mt-3 text-white/40">{e.modules.length} modules · {e.cables.length} cables · {e.voices > 1 ? analysis.poly.size : 0} poly</div>
            </div>
          )}
          {selModule && selSpec && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <div className="font-semibold text-[13px] flex-1 truncate">{selModule.label ?? selSpec.label}</div>
                {selModule.id !== 'out' && (
                  <button type="button" aria-label="Delete module" className="text-white/40 hover:text-rose-300"
                    onClick={() => { onChange(removeModule(e, selModule.id), 'structure'); setSelected(null); }}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className="text-[10.5px] text-white/50 mb-1">{selSpec.blurb}</div>
              {selSpec.voicing === 'auto' && e.mode === 'instrument' && (
                <label className="flex items-center gap-2 text-[11px] mb-1">
                  <span className="w-20 text-white/60">Voicing</span>
                  <select className="flex-1 bg-[#10141b] border border-white/10 rounded px-1.5 py-0.5"
                    value={selModule.voice ?? 'auto'}
                    onChange={(ev) => onChange({ ...e, modules: e.modules.map((m) => (m.id === selModule.id ? { ...m, voice: ev.target.value as ModuleNode['voice'] } : m)) }, 'structure')}>
                    <option value="auto">Auto ({analysis.poly.has(selModule.id) ? 'poly' : 'mono'})</option>
                    <option value="poly">Poly</option>
                    <option value="mono">Mono</option>
                  </select>
                </label>
              )}
              {(() => {
                const vals = paramsOf(selModule);
                const isSeq = selSpec.name === 'stepSeq';
                const shown = isSeq ? selSpec.params.filter((p) => !/^[ng]\d+$/.test(p.key)) : selSpec.params;
                return (
                  <>
                    {shown.map((p) => {
                      const idx = selSpec.params.indexOf(p);
                      const bound = e.macros.findIndex((mac) => mac.bindings.some((b) => b.module === selModule.id && b.param === idx));
                      return (
                        <div key={p.key} className="relative">
                          <ParamRow p={p} value={vals[idx]} onChange={(v) => onChange(setParam(e, selModule.id, idx, v), 'param')} />
                          {bound >= 0 && <span className="absolute -left-2 top-1 w-1 h-3 rounded bg-teal-400" title={`On macro “${e.macros[bound].label}”`} />}
                        </div>
                      );
                    })}
                    {isSeq && <StepGrid m={selModule} spec={selSpec} onParam={(i, v) => onChange(setParam(e, selModule.id, i, v), 'param')} />}
                    {shown.length > 0 && <BindRow e={e} m={selModule} spec={selSpec} params={shown} maxMacros={maxMacros} onChange={onChange} />}
                  </>
                );
              })()}
            </div>
          )}
          {selCable && (() => {
            const a = byId.get(selCable.from.module), b = byId.get(selCable.to.module);
            const sa = a && specOf(a), sb = b && specOf(b);
            return (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="font-semibold text-[13px] flex-1">Cable</div>
                  <button type="button" aria-label="Delete cable" className="text-white/40 hover:text-rose-300"
                    onClick={() => { onChange(disconnect(e, selCable.id), 'structure'); setSelected(null); }}>
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="text-[11px] text-white/60">
                  {(a?.label ?? sa?.label) ?? '?'} · {sa?.outs[selCable.from.port]?.label} → {(b?.label ?? sb?.label) ?? '?'} · {sb?.ins[selCable.to.port]?.label}
                </div>
                {analysis.feedback.has(selCable.id) && <div className="text-[10.5px] text-amber-200/80">Feedback cable: it closes a loop, so it arrives 32 samples late.</div>}
                <label className="flex items-center gap-2 text-[11px]">
                  <span className="w-16 text-white/60">Amount</span>
                  <input type="range" min={-4} max={4} step={0.01} value={selCable.amount} className="flex-1 accent-teal-400"
                    onChange={(ev) => onChange(setCableAmount(e, selCable.id, Number(ev.target.value)), 'param')}
                    onDoubleClick={() => onChange(setCableAmount(e, selCable.id, 1), 'param')} aria-label="Cable amount" />
                  <span className="w-10 text-right tabular-nums">{selCable.amount.toFixed(2)}</span>
                </label>
                <div className="text-[10px] text-white/40">Scale in the input's unit — semitones for pitch and cutoff. Double-click resets to 1.</div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
