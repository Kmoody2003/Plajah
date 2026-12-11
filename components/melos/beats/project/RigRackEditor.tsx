// The Rig Rack — a full-size, Guitar Rig–style rack view (services/melos/beats/fx/rigRack.ts).
//
// Left: the component browser (stomps, amps, cabinets, studio rack FX, routing) — drag a unit onto
// the rack, or click to add it at the end. Centre: the rack itself, hardware units top to bottom
// in signal order; a Split shows its two lanes side by side with a crossfader. Top: named rigs,
// input / output / mix, and eight macros — press a macro's link button, then the ⊕ on any knob in
// the rack to put that knob on the macro.
//
// Controlled: every edit re-encodes the whole rack and calls onReplace(params) — replace, not
// merge, so the keys of a removed unit never linger in the doc.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, Link2, Plus, Power, Search, Trash2, X } from 'lucide-react';
import type { FxNode, FxParamSpec } from '../../../../services/melos/beats/fx/devices';
import {
  RIG_MACROS, RIG_MODULES, SPLIT_CODE, assignMacro, decodeRig, effectiveParams, encodeRig, insertModule,
  macroLabel, moduleKnobs, moveSlot, patchSlot, removeSlot, rigGroups, rigModule, unassignMacro,
  type RigDoc, type RigModuleDef, type RigModuleKind, type RigRackDevice, type RigSlot,
} from '../../../../services/melos/beats/fx/rigRack';
import { RIG_CATEGORY_LABEL, rigPresets, type RigCategory } from '../../../../services/melos/beats/fx/rigPresets';
import { Knob } from '../shared/Knob';

const MACRO_COLORS = ['#F2B544', '#FF7A45', '#FF4F8B', '#C08CFF', '#59C3FF', '#3DDC97', '#B5E655', '#E0E0E0'];
const KIND_LABEL: Record<RigModuleKind, string> = { stomp: 'Stomp boxes', amp: 'Amps', cab: 'Cabinets', rack: 'Studio rack', routing: 'Routing' };
const KIND_ORDER: RigModuleKind[] = ['stomp', 'amp', 'cab', 'rack', 'routing'];
const XFADE: FxParamSpec = { key: 'xfade', label: 'A ⇄ B', min: 0, max: 1, default: 0.5 };

interface Props {
  params: Record<string, number>;
  onReplace: (params: Record<string, number>) => void;
  /** The live RigRackDevice (FxChainHost.nodeOf) — for the meters. */
  node?: FxNode;
  onClose?: () => void;
}

// Drag payload: dataTransfer can't be read during dragover, so the payload rides here.
type Drag = { kind: 'new'; code: number } | { kind: 'move'; id: number };
let drag: Drag | null = null;

const fmt = (sp: FxParamSpec, v: number) => (sp.format ? sp.format(v) : `${v.toFixed(sp.step === 1 ? 0 : Math.abs(v) >= 100 ? 0 : 1)}${sp.unit ? ` ${sp.unit}` : ''}`);
/** A stepped param with named values reads better as a selector than a knob. */
const isChoice = (sp: FxParamSpec) => sp.step === 1 && !!sp.format && sp.max - sp.min <= 12 && sp.max - sp.min >= 1;

// ── meters: one rAF loop writes widths straight into the DOM (no React renders at 60 Hz) ──
function useMeters(rack: RigRackDevice | undefined) {
  const els = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!rack) return;
    let raf = 0;
    const buf = new Float32Array(1024);
    const level = (a?: AnalyserNode) => {
      if (!a) return 0;
      a.getFloatTimeDomainData(buf);
      let p = 0;
      for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i]));
      const db = 20 * Math.log10(p + 1e-9);
      return Math.max(0, Math.min(1, (db + 60) / 60));
    };
    const tick = () => {
      for (const [key, el] of els.current) {
        const a = key === 'in' ? rack.pre : key === 'out' ? rack.post : rack.slotNode(Number(key))?.post;
        const v = level(a);
        el.style.width = `${Math.round(v * 100)}%`;
        el.style.background = v > 0.95 ? '#FF4F4F' : v > 0.8 ? '#F2B544' : '#3DDC97';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rack]);
  return (key: string) => (el: HTMLElement | null) => { if (el) els.current.set(key, el); else els.current.delete(key); };
}

const Meter: React.FC<{ bind: (el: HTMLElement | null) => void; wide?: boolean }> = ({ bind, wide }) => (
  <div className={`${wide ? 'w-24' : 'w-14'} h-1.5 rounded-full bg-black/60 overflow-hidden border border-white/5`}>
    <div ref={bind} className="h-full w-0 transition-[width] duration-75" />
  </div>
);

export const RigRackEditor: React.FC<Props> = ({ params, onReplace, node, onClose }) => {
  const doc = useMemo(() => decodeRig(params), [params]);
  const presets = useMemo(() => rigPresets(), []);
  const [presetId, setPresetId] = useState<string | null>(() => presets.find((p) => sameRig(p.params, params))?.id ?? null);
  // params can change from outside (undo, a collaborator, automation, the card's picker): name the
  // rig they now are, if they are one
  useEffect(() => { setPresetId(presets.find((p) => sameRig(p.params, params))?.id ?? null); }, [params, presets]);
  const [learn, setLearn] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [over, setOver] = useState<string | null>(null);
  const rack = node as RigRackDevice | undefined;
  const meter = useMeters(rack && 'slotNode' in rack ? rack : undefined);

  const commit = (next: RigDoc, keepPreset = false) => { if (!keepPreset) setPresetId(null); onReplace(encodeRig(next)); };
  const loadPreset = (id: string) => {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    setPresetId(id);
    setLearn(null);
    onReplace(p.params);
  };
  const stepPreset = (dir: 1 | -1) => {
    const i = presets.findIndex((p) => p.id === presetId);
    loadPreset(presets[(i + dir + presets.length) % presets.length].id);
  };

  // knob → macro: which macro (if any) drives this knob
  const macroOf = (id: number, key: string) => {
    for (let m = 0; m < RIG_MACROS.length; m++) {
      const t = doc.targets[m].find((x) => x.id === id && x.key === key);
      if (t) return { m, t };
    }
    return null;
  };

  const setKnob = (slot: RigSlot, sp: FxParamSpec, v: number) => {
    const val = sp.step === 1 ? Math.round(v) : v;
    const mac = macroOf(slot.id, sp.key);
    if (mac) {
      // a knob on a macro moves the macro (and with it everything else on that macro)
      const span = mac.t.hi - mac.t.lo;
      const mv = span === 0 ? 0.5 : Math.max(0, Math.min(1, (val - mac.t.lo) / span));
      commit({ ...doc, macros: doc.macros.map((x, i) => (i === mac.m ? mv : x)) });
      return;
    }
    commit(patchSlot(doc, slot.id, (s) => ({ ...s, params: { ...s.params, [sp.key]: val } })));
  };

  const assign = (slot: RigSlot, sp: FxParamSpec) => {
    if (learn === null) return;
    const cur = effectiveParams(doc, slot)[sp.key] ?? sp.default;
    const next = assignMacro(doc, learn, { id: slot.id, key: sp.key, lo: sp.min, hi: sp.max });
    // the first target sets the macro where the knob already is, so assigning changes nothing audible
    if (doc.targets[learn].length === 0) next.macros = next.macros.map((x, i) => (i === learn ? (cur - sp.min) / ((sp.max - sp.min) || 1) : x));
    commit(next);
  };

  // ── drop handling ──
  const dropAt = (at: number, lane: 0 | 1 | 2) => {
    const d = drag;
    drag = null;
    setOver(null);
    if (!d) return;
    if (d.kind === 'new') commit(insertModule(doc, d.code, at, lane));
    else commit(moveSlot(doc, d.id, at, lane));
  };
  const zone = (key: string, at: number, lane: 0 | 1 | 2, big = false) => (
    <div
      key={key}
      onDragOver={(e) => { if (!drag) return; if (drag.kind === 'new' && drag.code === SPLIT_CODE && lane !== 0) return; e.preventDefault(); e.dataTransfer.dropEffect = drag.kind === 'new' ? 'copy' : 'move'; if (over !== key) setOver(key); }}
      onDragLeave={() => { if (over === key) setOver(null); }}
      onDrop={(e) => { e.preventDefault(); dropAt(at, lane); }}
      className={`rounded-md transition-all ${over === key ? 'h-10 my-1 border-2 border-dashed border-[#F2B544] bg-[#F2B544]/10' : big ? 'h-16 border border-dashed border-white/10 grid place-items-center text-[10px] text-white/30' : 'h-2'}`}
    >{big && over !== key ? 'Drop a unit here' : null}</div>
  );

  const indexOf = (id: number) => doc.slots.findIndex((s) => s.id === id);
  /** Index just past a split's block (its last lane slot). */
  const endOfSplit = (id: number) => { let i = indexOf(id) + 1; while (i < doc.slots.length && doc.slots[i].lane !== 0) i++; return i; };

  // ── one hardware unit ──
  const unit = (slot: RigSlot) => {
    const def = rigModule(slot.code)!;
    const eff = effectiveParams(doc, slot);
    const knobs = moduleKnobs(def);
    const choices = knobs.filter(isChoice);
    const dials = knobs.filter((k) => !isChoice(k));
    return (
      <div
        key={slot.id}
        className="relative rounded-lg border shadow-[0_2px_0_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.06)]"
        style={{ background: `linear-gradient(180deg, ${def.face} 0%, #0d0d10 140%)`, borderColor: slot.on ? `${def.accent}55` : 'rgba(255,255,255,0.08)', opacity: slot.on ? 1 : 0.55 }}
        data-testid={`rig-unit-${def.id}`}
      >
        {/* rack ears + screws */}
        <span className="absolute left-1.5 top-1.5 w-1.5 h-1.5 rounded-full bg-white/15" />
        <span className="absolute right-1.5 top-1.5 w-1.5 h-1.5 rounded-full bg-white/15" />
        <span className="absolute left-0 top-3 bottom-3 w-[3px] rounded-r" style={{ background: def.accent }} />
        <div
          className="flex items-center gap-2 pl-4 pr-2 pt-1.5 pb-1 cursor-grab active:cursor-grabbing"
          draggable
          onDragStart={(e) => { drag = { kind: 'move', id: slot.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `rig-slot:${slot.id}`); }}
          onDragEnd={() => { drag = null; setOver(null); }}
          title="Drag to move this unit"
        >
          <GripVertical size={12} className="text-white/25 flex-none" />
          <button
            onClick={() => commit(patchSlot(doc, slot.id, (s) => ({ ...s, on: !s.on })))}
            className="w-4 h-4 rounded-full grid place-items-center flex-none"
            style={{ background: slot.on ? def.accent : '#222', boxShadow: slot.on ? `0 0 8px ${def.accent}` : 'none' }}
            aria-label={slot.on ? `Bypass ${def.label}` : `Enable ${def.label}`}
          ><Power size={9} className="text-black/70" /></button>
          <span className="text-[12px] font-extrabold tracking-wide text-white/90 truncate">{def.label}</span>
          <span className="text-[8.5px] uppercase tracking-[0.18em] text-white/30 hidden md:inline truncate">{def.blurb}</span>
          <span className="ml-auto flex items-center gap-2">
            <Meter bind={meter(String(slot.id))} />
            <button onClick={() => commit(removeSlot(doc, slot.id))} className="w-5 h-5 grid place-items-center rounded text-white/25 hover:text-[#EF4444]" aria-label={`Remove ${def.label}`}><Trash2 size={11} /></button>
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2 pl-5 pr-3 pb-2.5">
          {choices.map((sp) => (
            <label key={sp.key} className="flex flex-col gap-0.5">
              <span className="text-[8.5px] uppercase tracking-[0.14em] text-white/35">{sp.label}</span>
              <select
                value={Math.round(eff[sp.key] ?? sp.default)}
                onChange={(e) => setKnob(slot, sp, Number(e.target.value))}
                className="h-7 rounded-md bg-black/55 border border-white/10 text-[11px] text-white/85 px-1.5 outline-none"
                style={{ borderColor: `${def.accent}44` }}
              >
                {Array.from({ length: sp.max - sp.min + 1 }, (_, i) => sp.min + i).map((v) => <option key={v} value={v}>{fmt(sp, v)}</option>)}
              </select>
            </label>
          ))}
          {dials.map((sp) => {
            const mac = macroOf(slot.id, sp.key);
            return (
              <div key={sp.key} className="relative">
                <Knob
                  label={sp.label}
                  value={eff[sp.key] ?? sp.default}
                  min={sp.min} max={sp.max} step={sp.step} defaultValue={sp.default}
                  color={mac ? MACRO_COLORS[mac.m] : def.accent}
                  size={36}
                  format={(v) => fmt(sp, v)}
                  onChange={(v) => setKnob(slot, sp, v)}
                  mod={mac ? [{ depth: (mac.t.hi - mac.t.lo) / ((sp.max - sp.min) || 1), color: MACRO_COLORS[mac.m] }] : undefined}
                />
                {mac && <span className="absolute -top-1 -right-1 text-[7.5px] font-black px-1 rounded" style={{ background: MACRO_COLORS[mac.m], color: '#111' }}>M{mac.m + 1}</span>}
                {learn !== null && (
                  <button
                    onClick={() => assign(slot, sp)}
                    className="absolute inset-0 rounded-lg grid place-items-center bg-black/40 hover:bg-black/20 border-2 border-dashed"
                    style={{ borderColor: MACRO_COLORS[learn] }}
                    aria-label={`Assign ${def.label} ${sp.label} to macro ${learn + 1}`}
                  ><Plus size={14} style={{ color: MACRO_COLORS[learn] }} /></button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const splitUnit = (slot: RigSlot, a: RigSlot[], b: RigSlot[]) => {
    const def = rigModule(SPLIT_CODE)!;
    const mode = Math.round(slot.params.mode ?? 0);
    const x = effectiveParams(doc, slot).xfade ?? 0.5;
    const knobs = moduleKnobs(def).filter((k) => k.key !== 'mode' && k.key !== 'xfade' && (k.key !== 'freq' || mode === 1));
    const end = endOfSplit(slot.id);
    const lane = (n: 1 | 2, list: RigSlot[]) => (
      <div className="flex-1 min-w-0 rounded-md bg-black/25 border border-white/[0.06] p-1.5">
        <div className="text-[9px] font-black tracking-[0.2em] mb-1" style={{ color: def.accent }}>{n === 1 ? (mode === 1 ? 'A · LOWS' : mode === 2 ? 'A · LEFT' : 'LANE A') : (mode === 1 ? 'B · HIGHS' : mode === 2 ? 'B · RIGHT' : 'LANE B')}</div>
        {list.map((s) => (
          <React.Fragment key={s.id}>
            {zone(`l${n}-${s.id}`, indexOf(s.id), n)}
            {unit(s)}
          </React.Fragment>
        ))}
        {zone(`l${n}-end-${slot.id}`, end, n, list.length === 0)}
      </div>
    );
    return (
      <div key={slot.id} className="rounded-lg border p-2" style={{ background: `linear-gradient(180deg, ${def.face}, #0c0b10)`, borderColor: `${def.accent}55`, opacity: slot.on ? 1 : 0.6 }} data-testid="rig-unit-split">
        <div
          className="flex items-center gap-2 mb-2 cursor-grab"
          draggable
          onDragStart={(e) => { drag = { kind: 'move', id: slot.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `rig-slot:${slot.id}`); }}
          onDragEnd={() => { drag = null; setOver(null); }}
        >
          <GripVertical size={12} className="text-white/25" />
          <button onClick={() => commit(patchSlot(doc, slot.id, (s) => ({ ...s, on: !s.on })))} className="w-4 h-4 rounded-full grid place-items-center" style={{ background: slot.on ? def.accent : '#222' }} aria-label={slot.on ? 'Bypass split' : 'Enable split'}><Power size={9} className="text-black/70" /></button>
          <span className="text-[12px] font-extrabold text-white/90">Split</span>
          <select
            value={mode}
            onChange={(e) => commit(patchSlot(doc, slot.id, (s) => ({ ...s, params: { ...s.params, mode: Number(e.target.value) } })))}
            className="h-6 rounded-md bg-black/55 border border-white/10 text-[10.5px] text-white/85 px-1.5"
          >
            <option value={0}>Parallel</option><option value={1}>Crossover</option><option value={2}>Left / Right</option>
          </select>
          {/* the crossfader */}
          <div className="flex items-center gap-1.5 ml-2 flex-1 max-w-[280px]">
            <span className="text-[9px] font-black text-white/50">A</span>
            <input
              type="range" min={0} max={1} step={0.001} value={x}
              onChange={(e) => setKnob(slot, XFADE, Number(e.target.value))}
              onDoubleClick={() => setKnob(slot, XFADE, 0.5)}
              className="flex-1 accent-[#C08CFF]"
              aria-label="Crossfade lane A to lane B"
            />
            <span className="text-[9px] font-black text-white/50">B</span>
            {learn !== null && (
              <button onClick={() => assign(slot, XFADE)} className="text-[9px] px-1.5 rounded border border-dashed" style={{ borderColor: MACRO_COLORS[learn], color: MACRO_COLORS[learn] }}>⊕</button>
            )}
          </div>
          <button onClick={() => commit(removeSlot(doc, slot.id))} className="ml-auto w-5 h-5 grid place-items-center rounded text-white/25 hover:text-[#EF4444]" aria-label="Remove split and its lanes"><Trash2 size={11} /></button>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-2 mb-2 pl-5">
          {knobs.map((sp) => (
            <Knob key={sp.key} label={sp.label} value={slot.params[sp.key] ?? sp.default} min={sp.min} max={sp.max} defaultValue={sp.default} color={def.accent} size={30} format={(v) => fmt(sp, v)} onChange={(v) => setKnob(slot, sp, v)} />
          ))}
        </div>
        <div className="flex gap-2">{lane(1, a)}{lane(2, b)}</div>
      </div>
    );
  };

  // ── browser ──
  const q = query.trim().toLowerCase();
  const browse = KIND_ORDER.map((k) => [k, RIG_MODULES.filter((m) => m.kind === k && (!q || m.label.toLowerCase().includes(q) || m.blurb.toLowerCase().includes(q)))] as [RigModuleKind, RigModuleDef[]]).filter(([, l]) => l.length);

  const groups = rigGroups(doc);
  const byCat = (Object.keys(RIG_CATEGORY_LABEL) as RigCategory[]).map((c) => [c, presets.filter((p) => p.category === c)] as const);

  return (
    <div className="flex flex-col h-full min-h-0 text-white select-none" style={{ background: 'radial-gradient(120% 80% at 50% 0%, #1b1712 0%, #0b0a0c 60%)' }} data-testid="rig-rack-editor">
      {/* ── top bar ── */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-black/30 flex-wrap">
        <span className="text-[13px] font-black tracking-[0.28em]" style={{ color: '#F2B544' }}>RIG RACK</span>
        <div className="flex items-center gap-1">
          <button onClick={() => stepPreset(-1)} className="w-6 h-7 grid place-items-center rounded-md bg-white/5 hover:bg-white/10" aria-label="Previous rig"><ChevronLeft size={13} /></button>
          <select
            value={presetId ?? ''}
            onChange={(e) => loadPreset(e.target.value)}
            className="h-7 min-w-[200px] rounded-md bg-black/60 border border-[#F2B544]/40 text-[12px] font-semibold text-white px-2"
            aria-label="Rig preset"
          >
            <option value="" disabled>{presetId ? '' : 'Custom rig'}</option>
            {byCat.map(([c, list]) => (
              <optgroup key={c} label={RIG_CATEGORY_LABEL[c]}>
                {list.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </optgroup>
            ))}
          </select>
          <button onClick={() => stepPreset(1)} className="w-6 h-7 grid place-items-center rounded-md bg-white/5 hover:bg-white/10" aria-label="Next rig"><ChevronRight size={13} /></button>
        </div>
        <span className="text-[10px] text-white/40 max-w-[320px] truncate">{presets.find((p) => p.id === presetId)?.blurb ?? 'Edited — pick a rig to start over'}</span>
        <div className="ml-auto flex items-end gap-3">
          <div className="flex flex-col items-center gap-1"><span className="text-[8px] uppercase tracking-[0.2em] text-white/35">In</span><Meter bind={meter('in')} wide /></div>
          <Knob label="Input" value={doc.input} min={-24} max={24} defaultValue={0} color="#F2B544" size={32} format={(v) => `${v.toFixed(1)} dB`} onChange={(v) => commit({ ...doc, input: v }, true)} />
          <Knob label="Output" value={doc.output} min={-24} max={24} defaultValue={0} color="#F2B544" size={32} format={(v) => `${v.toFixed(1)} dB`} onChange={(v) => commit({ ...doc, output: v }, true)} />
          <Knob label="Mix" value={doc.mix} min={0} max={100} defaultValue={100} color="#F2B544" size={32} format={(v) => `${Math.round(v)}%`} onChange={(v) => commit({ ...doc, mix: v }, true)} />
          <div className="flex flex-col items-center gap-1"><span className="text-[8px] uppercase tracking-[0.2em] text-white/35">Out</span><Meter bind={meter('out')} wide /></div>
          {onClose && <button onClick={onClose} className="w-7 h-7 grid place-items-center rounded-md bg-white/5 hover:bg-white/15" aria-label="Close rack"><X size={14} /></button>}
        </div>
      </div>

      {/* ── macros ── */}
      <div className="flex items-start gap-2 px-4 py-2 border-b border-white/10 bg-black/20 overflow-x-auto">
        {RIG_MACROS.map((k, m) => (
          <div key={k} className="flex flex-col items-center gap-1 w-[92px] flex-none rounded-lg py-1.5" style={{ background: learn === m ? `${MACRO_COLORS[m]}22` : 'transparent', outline: learn === m ? `1px solid ${MACRO_COLORS[m]}` : 'none' }}>
            <Knob label={macroLabel(doc, m)} value={doc.macros[m]} min={0} max={1} defaultValue={0.5} color={MACRO_COLORS[m]} size={34} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => commit({ ...doc, macros: doc.macros.map((x, i) => (i === m ? v : x)) }, true)} />
            <div className="flex items-center gap-1">
              <button
                onClick={() => setLearn(learn === m ? null : m)}
                className="h-5 px-1.5 rounded text-[9px] font-bold flex items-center gap-0.5"
                style={{ background: learn === m ? MACRO_COLORS[m] : 'rgba(255,255,255,0.06)', color: learn === m ? '#111' : 'rgba(255,255,255,0.55)' }}
                aria-label={`Assign knobs to macro ${m + 1}`}
              ><Link2 size={9} /> {doc.targets[m].length || ''}</button>
              {doc.targets[m].length > 0 && learn === m && (
                <button onClick={() => commit({ ...doc, targets: doc.targets.map((t, i) => (i === m ? [] : t)) }, true)} className="h-5 px-1 rounded text-[9px] text-white/50 hover:text-[#EF4444]" aria-label={`Clear macro ${m + 1}`}>clear</button>
              )}
            </div>
            {learn === m && doc.targets[m].map((t) => {
              const s = doc.slots.find((x) => x.id === t.id);
              const d = s && rigModule(s.code);
              return d ? (
                <button key={`${t.id}-${t.key}`} onClick={() => commit(unassignMacro(doc, m, t.id, t.key), true)} className="text-[8.5px] text-white/60 hover:text-[#EF4444] truncate max-w-[88px]" title="Remove from macro">× {d.label.split(' ')[0]} {t.key}</button>
              ) : null;
            })}
          </div>
        ))}
        {learn !== null && <div className="self-center text-[10.5px] text-white/70 ml-2">Click <b style={{ color: MACRO_COLORS[learn] }}>⊕</b> on any knob in the rack to put it on Macro {learn + 1}. Click the link again when done.</div>}
      </div>

      {/* ── browser + rack ── */}
      <div className="flex-1 min-h-0 flex">
        <aside className="w-[230px] flex-none border-r border-white/10 bg-black/30 flex flex-col min-h-0">
          <div className="p-2 border-b border-white/[0.06]">
            <div className="flex items-center gap-1.5 h-7 rounded-md bg-black/50 border border-white/10 px-2">
              <Search size={11} className="text-white/35" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a unit…" className="flex-1 bg-transparent text-[11px] outline-none text-white placeholder:text-white/30" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-3">
            {browse.map(([k, list]) => (
              <div key={k}>
                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35 mb-1">{KIND_LABEL[k]}</div>
                <div className="space-y-1">
                  {list.map((m) => (
                    <div
                      key={m.code}
                      draggable
                      onDragStart={(e) => { drag = { kind: 'new', code: m.code }; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', `rig-module:${m.id}`); }}
                      onDragEnd={() => { drag = null; setOver(null); }}
                      onClick={() => commit(insertModule(doc, m.code, doc.slots.length))}
                      className="group flex items-center gap-2 px-2 py-1.5 rounded-md border border-white/[0.06] hover:border-white/20 cursor-grab active:cursor-grabbing"
                      style={{ background: `linear-gradient(90deg, ${m.face}, transparent)` }}
                      title={`${m.blurb} — drag onto the rack, or click to add at the end`}
                      data-testid={`rig-browse-${m.id}`}
                    >
                      <span className="w-2 h-2 rounded-full flex-none" style={{ background: m.accent }} />
                      <span className="text-[11px] font-semibold text-white/85 truncate">{m.label}</span>
                      <Plus size={11} className="ml-auto text-white/20 group-hover:text-white/70" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-y-auto px-5 py-3" style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent 0, transparent 14px, rgba(255,255,255,0.015) 14px, rgba(255,255,255,0.015) 15px)' }}>
          <div className="max-w-[980px] mx-auto">
            <div className="text-[9px] font-black tracking-[0.24em] text-white/30 mb-1 flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#3DDC97]" /> INPUT</div>
            {groups.length === 0 && zone('empty', 0, 0, true)}
            {groups.map((g) => (
              <React.Fragment key={g.slot.id}>
                {zone(`m-${g.slot.id}`, indexOf(g.slot.id), 0)}
                {g.kind === 'series' ? unit(g.slot) : splitUnit(g.slot, g.a, g.b)}
              </React.Fragment>
            ))}
            {groups.length > 0 && zone('m-end', doc.slots.length, 0)}
            <div className="text-[9px] font-black tracking-[0.24em] text-white/30 mt-1 flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#F2B544]" /> OUTPUT · {doc.slots.length} unit{doc.slots.length === 1 ? '' : 's'}</div>
          </div>
        </main>
      </div>
    </div>
  );
};

/** Same rack, ignoring the order keys were written in. */
/** The same rig, whatever its performance knobs (In, Out, Mix and the macros) are set to. */
const PERFORMANCE_KEYS = new Set<string>(['input', 'output', 'mix', ...RIG_MACROS]);
function sameRig(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a).filter((k) => !PERFORMANCE_KEYS.has(k)), kb = Object.keys(b).filter((k) => !PERFORMANCE_KEYS.has(k));
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Math.abs((a[k] ?? NaN) - (b[k] ?? NaN)) < 1e-9);
}

/** The compact card shown inside a track's insert strip: rig, chain, macros, and Open. */
export const RigRackCard: React.FC<{ params: Record<string, number>; onReplace: (p: Record<string, number>) => void; onOpen: () => void; color: string }> = ({ params, onReplace, onOpen, color }) => {
  const doc = useMemo(() => decodeRig(params), [params]);
  const presets = useMemo(() => rigPresets(), []);
  const current = presets.find((p) => sameRig(p.params, params));
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <select
          value={current?.id ?? ''}
          onChange={(e) => { const p = presets.find((x) => x.id === e.target.value); if (p) onReplace(p.params); }}
          className="flex-1 min-w-0 h-7 rounded-md bg-black/50 border border-white/10 text-[11px] text-white/85 px-1.5"
          aria-label="Rig preset"
        >
          <option value="" disabled>Custom rig</option>
          {(Object.keys(RIG_CATEGORY_LABEL) as RigCategory[]).map((c) => (
            <optgroup key={c} label={RIG_CATEGORY_LABEL[c]}>
              {presets.filter((p) => p.category === c).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </optgroup>
          ))}
        </select>
        <button onClick={onOpen} className="h-7 px-3 rounded-md text-[11px] font-bold text-black" style={{ background: color }}>Open rack</button>
      </div>
      <div className="flex flex-wrap gap-1">
        {doc.slots.map((s) => {
          const d = rigModule(s.code);
          return d ? <span key={s.id} className="text-[9px] px-1.5 py-0.5 rounded border" style={{ borderColor: `${d.accent}55`, color: s.on ? d.accent : 'rgba(255,255,255,0.3)', marginLeft: s.lane ? 8 : 0 }}>{s.lane ? (s.lane === 1 ? 'A·' : 'B·') : ''}{d.label}</span> : null;
        })}
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-2">
        {RIG_MACROS.map((k, m) => doc.targets[m].length > 0 && (
          <Knob key={k} label={macroLabel(doc, m)} value={doc.macros[m]} min={0} max={1} defaultValue={0.5} color={MACRO_COLORS[m]} size={30} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onReplace(encodeRig({ ...doc, macros: doc.macros.map((x, i) => (i === m ? v : x)) }))} />
        ))}
      </div>
    </div>
  );
};
