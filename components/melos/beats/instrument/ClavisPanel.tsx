// CLAVIS — Flagship Physically-Modeled Acoustic Pianos, Historical Clavier,
// Cathedral & Baroque Pipe Organs, and Classic Tonewheel (Hammond B3) & Combo Organs.

import React, { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import {
  CL,
  CLAVIS_DRAWBAR_IDS,
  CLAVIS_DRAWBAR_LABELS,
  CLAVIS_ENGINES,
  CLAVIS_ROTARY_MODES,
  clavisModelsForEngine,
} from '../../../../services/melos/instruments/clavis/params';
import {
  CLAVIS_CATEGORY_LABELS,
  CLAVIS_CATEGORY_ORDER,
  CLAVIS_MACRO_LABELS,
  CLAVIS_MACRO_ORDER,
  CLAVIS_PRESETS,
  type ClavisCategory,
  type ClavisMacro,
} from '../../../../services/melos/instruments/clavis/presets';
import {
  applyClavisPatch,
  applyClavisPreset,
  deserializeClavisPatch,
  serializeClavisPatch,
  type ClavisPatch,
} from '../../../../services/melos/instruments/clavis/patch';
import { Knob } from '../shared/Knob';
import { SURFACE, SURFACE_RAISED } from '../theme';
import { InstrumentBandSeat } from './InstrumentBandSeat';
import { PANEL_SEAT_INTROS } from '../../../../services/melos/beats/band/live/lineAudio';

interface Props {
  doc: GrooveDoc;
  track: ArrangeTrack;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  onClose: () => void;
  embedded?: boolean;
}

const ACCENT = '#EAB308';

const KEYS = [
  { semi: 0, label: 'C', black: false },
  { semi: 1, label: 'C#', black: true },
  { semi: 2, label: 'D', black: false },
  { semi: 3, label: 'D#', black: true },
  { semi: 4, label: 'E', black: false },
  { semi: 5, label: 'F', black: false },
  { semi: 6, label: 'F#', black: true },
  { semi: 7, label: 'G', black: false },
  { semi: 8, label: 'G#', black: true },
  { semi: 9, label: 'A', black: false },
  { semi: 10, label: 'A#', black: true },
  { semi: 11, label: 'B', black: false },
  { semi: 12, label: 'C', black: false },
  { semi: 13, label: 'C#', black: true },
  { semi: 14, label: 'D', black: false },
  { semi: 15, label: 'D#', black: true },
  { semi: 16, label: 'E', black: false },
  { semi: 17, label: 'F', black: false },
  { semi: 18, label: 'F#', black: true },
  { semi: 19, label: 'G', black: false },
  { semi: 20, label: 'G#', black: true },
  { semi: 21, label: 'A', black: false },
  { semi: 22, label: 'A#', black: true },
  { semi: 23, label: 'B', black: false },
  { semi: 24, label: 'C', black: false },
];

export const ClavisPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const [catFilter, setCatFilter] = useState<ClavisCategory | 'all'>('all');
  const [baseOctave, setBaseOctave] = useState(4);
  const [heldNote, setHeldNote] = useState<number | null>(null);

  const patch = deserializeClavisPatch(track.instrument?.patch);
  const clavisOrgan = ['organ', 'pipe', 'combo'].includes(CLAVIS_PRESETS.find((x) => x.id === patch.presetId)?.category ?? '');
  const engineIdx = Math.round(patch.params[CL.ENGINE] ?? 0);
  const modelIdx = Math.round(patch.params[CL.MODEL] ?? 0);
  const models = clavisModelsForEngine(engineIdx);
  const pedalOn = (patch.params[CL.PEDAL] ?? 0) > 0.5;
  const rotaryOn = (patch.params[CL.ROTARY_ON] ?? 0) > 0.5;
  const rotaryMode = Math.round(patch.params[CL.ROTARY_FAST] ?? 0);

  const pushPatch = useCallback(
    (p: ClavisPatch) => {
      const engine = BeatsEngine.get();
      const inst = engine.getInstrument(track.id);
      if (inst) {
        applyClavisPatch(inst, p);
        return;
      }
      const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
      if (t) {
        void engine.ensureInstrument(t).then((i) => {
          if (i) applyClavisPatch(i, p);
        });
      }
    },
    [track.id],
  );

  const updatePatch = useCallback(
    (mutate: (next: ClavisPatch) => void) => {
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = deserializeClavisPatch(t.instrument.patch);
        mutate(next);
        t.instrument.patch = serializeClavisPatch(next);
        pushPatch(next);
      });
    },
    [onMutate, pushPatch, track.id],
  );

  const setParam = useCallback(
    (id: number, value: number) => {
      updatePatch((next) => {
        next.params[id] = value;
      });
    },
    [updatePatch],
  );

  const setMacro = useCallback(
    (macro: ClavisMacro, value: number) => {
      updatePatch((next) => {
        next.macros[macro] = value;
      });
    },
    [updatePatch],
  );

  const choosePreset = useCallback(
    (presetId: string) => {
      const preset = CLAVIS_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = applyClavisPreset(deserializeClavisPatch(t.instrument.patch), preset);
        t.instrument.patch = serializeClavisPatch(next);
        t.instrument.presetName = preset.name;
        t.name = preset.name;
        syncPadWithTrack(d, track.id);
        pushPatch(next);
      });
    },
    [onMutate, pushPatch, track.id],
  );

  const noteOn = useCallback(
    (midi: number) => {
      setHeldNote(midi);
      const engine = BeatsEngine.get();
      void engine.init().then(() => {
        const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
        if (!t) return;
        void engine.ensureInstrument(t).then((inst) => {
          inst?.noteOn(midi, 0.84);
        });
      });
    },
    [track.id],
  );

  const noteOff = useCallback(
    (midi: number) => {
      setHeldNote((prev) => (prev === midi ? null : prev));
      BeatsEngine.get().getInstrument(track.id)?.noteOff(midi);
    },
    [track.id],
  );

  const visiblePresets =
    catFilter === 'all' ? CLAVIS_PRESETS : CLAVIS_PRESETS.filter((p) => p.category === catFilter);

  return (
    <div className="flex flex-col h-full min-h-0" style={{ background: SURFACE }}>
      <div
        className="flex items-center gap-3 px-4 h-12 flex-none border-b border-white/10"
        style={{ background: SURFACE_RAISED }}
      >
        <span className="font-black text-[11px] tracking-[0.16em]" style={{ color: ACCENT }}>
          CLAVIS
        </span>
        <span className="text-white/25">·</span>
        <span className="text-[12px] font-semibold text-white truncate max-w-[46%]">{patch.name}</span>
        <span className="text-[10px] text-white/40 hidden sm:inline">
          Acoustic Pianos, Pipe Organs &amp; Tonewheel Organs
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setParam(CL.PEDAL, pedalOn ? 0 : 1)}
          className="h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition"
          style={
            pedalOn
              ? { borderColor: ACCENT, background: `${ACCENT}33`, color: '#fff' }
              : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.6)' }
          }
          title="Hold piano damper sustain pedal"
        >
          {pedalOn ? 'Pedal Down' : 'Sustain Pedal'}
        </button>
        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 grid place-items-center rounded-lg border border-white/10 text-white/45 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4 [&>*]:shrink-0">
        {/* Category & Preset Bank */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setCatFilter('all')}
              className="h-6 px-2.5 rounded-md text-[10px] font-semibold border"
              style={
                catFilter === 'all'
                  ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
                  : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }
              }
            >
              All ({CLAVIS_PRESETS.length})
            </button>
            {CLAVIS_CATEGORY_ORDER.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCatFilter(c)}
                className="h-6 px-2.5 rounded-md text-[10px] font-semibold border"
                style={
                  catFilter === c
                    ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
                    : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }
                }
              >
                {CLAVIS_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {visiblePresets.map((preset) => {
              const active = preset.id === patch.presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => choosePreset(preset.id)}
                  title={preset.description}
                  className="h-7 px-2.5 rounded-lg text-[10px] whitespace-nowrap border transition shrink-0"
                  style={
                    active
                      ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff', fontWeight: 700 }
                      : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.68)' }
                  }
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
          {patch.description && <p className="text-[11px] text-white/50 leading-relaxed">{patch.description}</p>}
        </div>

        {/* Physical Engine & Model Selector */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Physical Engine</span>
            <div className="flex gap-1.5 flex-wrap">
              {CLAVIS_ENGINES.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    updatePatch((next) => {
                      next.params[CL.ENGINE] = idx;
                      next.params[CL.MODEL] = 0;
                    })
                  }
                  className="h-7 px-2.5 rounded-lg text-[10px] font-semibold border"
                  style={
                    engineIdx === idx
                      ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
                      : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Instrument Voicing</span>
            <select
              value={Math.min(modelIdx, models.length - 1)}
              onChange={(e) => setParam(CL.MODEL, Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none"
            >
              {models.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Macro Performance Row */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">Performance Controls</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 justify-items-center">
            {CLAVIS_MACRO_ORDER.map((m) => (
              <Knob
                key={m}
                label={CLAVIS_MACRO_LABELS[m]}
                value={patch.macros[m]}
                min={0}
                max={1}
                color={ACCENT}
                onChange={(v) => setMacro(m, v)}
              />
            ))}
          </div>
        </div>

        {/* Engine-Specific Physical Sculpting */}
        {engineIdx === 0 ? (
          <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
            <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">
              Acoustic Piano Physics — Hammers, Strings &amp; Sitka Spruce Soundboard
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
              <Knob label="Hammer" value={patch.params[CL.HAMMER] ?? 0.54} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.HAMMER, v)} />
              <Knob label="Lid Open" value={patch.params[CL.LID] ?? 0.85} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.LID, v)} />
              <Knob label="Soundboard" value={patch.params[CL.BODY] ?? 0.72} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.BODY, v)} />
              <Knob label="Sympathetic" value={patch.params[CL.SYMPATHETIC] ?? 0.52} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.SYMPATHETIC, v)} />
              <Knob label="Duplex" value={patch.params[CL.DUPLEX] ?? 0.38} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.DUPLEX, v)} />
              <Knob label="Unison" value={patch.params[CL.UNISON] ?? 0.34} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.UNISON, v)} />
              <Knob label="Key Thump" value={patch.params[CL.KEY_NOISE] ?? 0.22} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.KEY_NOISE, v)} />
              <Knob label="Sustain" value={patch.params[CL.DECAY] ?? 0.68} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.DECAY, v)} />
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">
                {engineIdx === 1 ? 'Pipe Organ Footages & Stops' : 'Tonewheel 9-Drawbar Console & Leslie 122'}
              </span>
              {engineIdx === 2 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setParam(CL.ROTARY_ON, rotaryOn ? 0 : 1)}
                    className="h-6 px-2.5 rounded-md text-[10px] font-bold border"
                    style={
                      rotaryOn
                        ? { borderColor: ACCENT, background: `${ACCENT}33`, color: '#fff' }
                        : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.5)' }
                    }
                  >
                    Leslie {rotaryOn ? 'ON' : 'OFF'}
                  </button>
                  {CLAVIS_ROTARY_MODES.map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setParam(CL.ROTARY_FAST, idx)}
                      className="h-6 px-2 rounded-md text-[10px] border"
                      style={
                        rotaryMode === idx && rotaryOn
                          ? { borderColor: '#38BDF8', background: 'rgba(56,189,248,0.22)', color: '#fff' }
                          : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' }
                      }
                    >
                      {lbl.split(' ')[0]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-9 gap-2">
              {CLAVIS_DRAWBAR_IDS.map((pid, idx) => {
                const v = patch.params[pid] ?? 0;
                return (
                  <div key={pid} className="flex flex-col items-center gap-1">
                    <span className="text-[9px] font-mono text-white/55">{Math.round(v * 8)}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={v}
                      onChange={(e) => setParam(pid, Number(e.target.value))}
                      className="h-20 accent-amber-400"
                      style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                    />
                    <span className="text-[9px] font-semibold text-white/70">{CLAVIS_DRAWBAR_LABELS[idx]}</span>
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-3 justify-items-center pt-1">
              <Knob label={engineIdx === 1 ? 'Chiff' : 'Key Click'} value={patch.params[CL.KEY_NOISE] ?? 0.35} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.KEY_NOISE, v)} />
              <Knob label={engineIdx === 1 ? 'Posaune Reed' : 'Tube Drive'} value={patch.params[engineIdx === 1 ? CL.PERC : CL.DRIVE] ?? 0.25} min={0} max={1} color={ACCENT} onChange={(v) => setParam(engineIdx === 1 ? CL.PERC : CL.DRIVE, v)} />
              <Knob label="Scanner Vib" value={patch.params[CL.VIBRATO] ?? 0.2} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.VIBRATO, v)} />
              <Knob label="Swell" value={patch.params[CL.SWELL] ?? 0.85} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.SWELL, v)} />
              <Knob label="Width" value={patch.params[CL.WIDTH] ?? 0.72} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.WIDTH, v)} />
              <Knob label="Age / Drift" value={patch.params[CL.AGE] ?? 0.3} min={0} max={1} color={ACCENT} onChange={(v) => setParam(CL.AGE, v)} />
            </div>
          </div>
        )}

        {/* Playable Audition Keyboard */}
        <div className="p-3 rounded-xl border border-white/10 bg-black/30 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">
              Audition Keyboard (C{baseOctave}–C{baseOctave + 2})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setBaseOctave((o) => Math.max(1, o - 1))}
                className="h-6 px-2 rounded bg-white/10 text-[10px] text-white/80 hover:bg-white/20"
              >
                Oct −
              </button>
              <button
                type="button"
                onClick={() => setBaseOctave((o) => Math.min(6, o + 1))}
                className="h-6 px-2 rounded bg-white/10 text-[10px] text-white/80 hover:bg-white/20"
              >
                Oct +
              </button>
            </div>
          </div>
          <div className="flex gap-0.5 h-16 select-none">
            {KEYS.map((k) => {
              const midi = (baseOctave + 1) * 12 + k.semi;
              const active = heldNote === midi;
              return (
                <button
                  key={k.semi}
                  type="button"
                  onPointerDown={() => noteOn(midi)}
                  onPointerUp={() => noteOff(midi)}
                  onPointerLeave={() => {
                    if (heldNote === midi) noteOff(midi);
                  }}
                  className="flex-1 rounded-b-md border transition text-[8px] flex items-end justify-center pb-1 font-mono"
                  style={
                    k.black
                      ? {
                          height: '62%',
                          background: active ? ACCENT : '#18181b',
                          borderColor: 'rgba(255,255,255,0.18)',
                          color: active ? '#000' : 'rgba(255,255,255,0.55)',
                        }
                      : {
                          height: '100%',
                          background: active ? ACCENT : '#e4e4e7',
                          borderColor: 'rgba(0,0,0,0.35)',
                          color: '#18181b',
                        }
                  }
                >
                  {k.semi % 12 === 0 ? `C${baseOctave + Math.floor(k.semi / 12)}` : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <InstrumentBandSeat
        instrument="clavis"
        playerId={clavisOrgan ? 'hez' : 'theo'}
        loreId={clavisOrgan ? 'organ' : 'piano'}
        role={clavisOrgan ? 'Session Band organ · live' : 'Session Band piano · live'}
        intro={PANEL_SEAT_INTROS.clavis}
        screenText={`CLAVIS · ${patch.name}`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        defaultNote={60}
      />
    </div>
  );
};
