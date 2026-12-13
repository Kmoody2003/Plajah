// ELEKTRA — Separate Flagship Physically-Modeled Classic Electric Keys:
// Fender Rhodes Mk I / Suitcase 73, Wurlitzer 200A, Hohner Clavinet D6,
// Yamaha CP-70 / CP-80 Electric Grand, and Hohner Pianet N.

import React, { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import {
  EL,
  ELEKTRA_CABS,
  ELEKTRA_MODELS,
  elektraPickupLabels,
} from '../../../../services/melos/instruments/elektra/params';
import {
  ELEKTRA_CATEGORY_LABELS,
  ELEKTRA_CATEGORY_ORDER,
  ELEKTRA_MACRO_LABELS,
  ELEKTRA_MACRO_ORDER,
  ELEKTRA_PRESETS,
  syncElektraFxMacro,
  type ElektraCategory,
  type ElektraMacro,
} from '../../../../services/melos/instruments/elektra/presets';
import {
  applyElektraPatch,
  applyElektraPreset,
  deserializeElektraPatch,
  serializeElektraPatch,
  type ElektraPatch,
} from '../../../../services/melos/instruments/elektra/patch';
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

const ACCENT = '#38BDF8';

const KEYS = [
  { semi: 0, black: false },
  { semi: 1, black: true },
  { semi: 2, black: false },
  { semi: 3, black: true },
  { semi: 4, black: false },
  { semi: 5, black: false },
  { semi: 6, black: true },
  { semi: 7, black: false },
  { semi: 8, black: true },
  { semi: 9, black: false },
  { semi: 10, black: true },
  { semi: 11, black: false },
  { semi: 12, black: false },
  { semi: 13, black: true },
  { semi: 14, black: false },
  { semi: 15, black: true },
  { semi: 16, black: false },
  { semi: 17, black: false },
  { semi: 18, black: true },
  { semi: 19, black: false },
  { semi: 20, black: true },
  { semi: 21, black: false },
  { semi: 22, black: true },
  { semi: 23, black: false },
  { semi: 24, black: false },
];

export const ElektraPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const [catFilter, setCatFilter] = useState<ElektraCategory | 'all'>('all');
  const [baseOctave, setBaseOctave] = useState(4);
  const [heldNote, setHeldNote] = useState<number | null>(null);

  const patch = deserializeElektraPatch(track.instrument?.patch);
  const modelIdx = Math.round(patch.params[EL.MODEL] ?? 0);
  const pickupMode = Math.round(patch.params[EL.PICKUP_MODE] ?? 0);
  const cabIdx = Math.round(patch.params[EL.CAB] ?? 1);
  const stereoTrem = (patch.params[EL.TREM_STEREO] ?? 1) > 0.5;
  const pedalOn = (patch.params[EL.PEDAL] ?? 0) > 0.5;
  const pickupLabels = elektraPickupLabels(modelIdx);

  const pushPatch = useCallback(
    (p: ElektraPatch) => {
      const engine = BeatsEngine.get();
      const inst = engine.getInstrument(track.id);
      if (inst) {
        applyElektraPatch(inst, p);
        return;
      }
      const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
      if (t) {
        void engine.ensureInstrument(t).then((i) => {
          if (i) applyElektraPatch(i, p);
        });
      }
    },
    [track.id],
  );

  const updatePatch = useCallback(
    (mutate: (next: ElektraPatch) => void) => {
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = deserializeElektraPatch(t.instrument.patch);
        mutate(next);
        t.instrument.patch = serializeElektraPatch(next);
        pushPatch(next);
      });
    },
    [onMutate, pushPatch, track.id],
  );

  const setParam = useCallback(
    (id: number, value: number) => {
      updatePatch((next) => {
        next.params[id] = value;
        // The FX macro overwrites the effect it targets; keep it equal to the knob just moved.
        if (id === EL.WAH || id === EL.PHASER || id === EL.CHORUS || id === EL.MODEL) syncElektraFxMacro(next.params, next.macros);
      });
    },
    [updatePatch],
  );

  const setMacro = useCallback(
    (macro: ElektraMacro, value: number) => {
      updatePatch((next) => {
        next.macros[macro] = value;
      });
    },
    [updatePatch],
  );

  const choosePreset = useCallback(
    (presetId: string) => {
      const preset = ELEKTRA_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = applyElektraPreset(deserializeElektraPatch(t.instrument.patch), preset);
        t.instrument.patch = serializeElektraPatch(next);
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
    catFilter === 'all' ? ELEKTRA_PRESETS : ELEKTRA_PRESETS.filter((p) => p.category === catFilter);

  return (
    <div className="flex flex-col h-full min-h-0" style={{ background: SURFACE }}>
      <div
        className="flex items-center gap-3 px-4 h-12 flex-none border-b border-white/10"
        style={{ background: SURFACE_RAISED }}
      >
        <span className="font-black text-[11px] tracking-[0.16em]" style={{ color: ACCENT }}>
          ELEKTRA
        </span>
        <span className="text-white/25">·</span>
        <span className="text-[12px] font-semibold text-white truncate max-w-[46%]">{patch.name}</span>
        <span className="text-[10px] text-white/40 hidden sm:inline">
          Rhodes, Wurlitzer 200A, Clavinet D6, CP-70 &amp; Pianet N
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setParam(EL.PEDAL, pedalOn ? 0 : 1)}
          className="h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition"
          style={
            pedalOn
              ? { borderColor: ACCENT, background: `${ACCENT}33`, color: '#fff' }
              : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.6)' }
          }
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
              All ({ELEKTRA_PRESETS.length})
            </button>
            {ELEKTRA_CATEGORY_ORDER.map((c) => (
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
                {ELEKTRA_CATEGORY_LABELS[c]}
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

        {/* Classic Electric Keys Model, Pickup & Cabinet Matrix */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Electromechanical Model</span>
            <select
              value={Math.min(modelIdx, ELEKTRA_MODELS.length - 1)}
              onChange={(e) => setParam(EL.MODEL, Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none"
            >
              {ELEKTRA_MODELS.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Pickup Voicing / Switch</span>
            <select
              value={Math.min(pickupMode, 3)}
              onChange={(e) => setParam(EL.PICKUP_MODE, Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none"
            >
              {pickupLabels.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Amp &amp; Speaker Cabinet</span>
            <select
              value={Math.min(cabIdx, ELEKTRA_CABS.length - 1)}
              onChange={(e) => setParam(EL.CAB, Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none"
            >
              {ELEKTRA_CABS.map((name, idx) => (
                <option key={name} value={idx}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Performance Macros */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">Performance Controls</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 justify-items-center">
            {ELEKTRA_MACRO_ORDER.map((m) => (
              <Knob
                key={m}
                label={ELEKTRA_MACRO_LABELS[m]}
                value={patch.macros[m]}
                min={0}
                max={1}
                color={ACCENT}
                onChange={(v) => setMacro(m, v)}
              />
            ))}
          </div>
        </div>

        {/* Physical Tine / Reed / Stompbox Rack */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">
              Electromechanical Voice &amp; Vintage FX Rack
            </span>
            <button
              type="button"
              onClick={() => setParam(EL.TREM_STEREO, stereoTrem ? 0 : 1)}
              className="h-6 px-2.5 rounded-md text-[10px] font-semibold border"
              style={
                stereoTrem
                  ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
                  : { borderColor: '#F59E0B', background: 'rgba(245,158,11,0.2)', color: '#fff' }
              }
            >
              {stereoTrem ? 'Suitcase Stereo Autopan' : 'Wurlitzer Mono Vibrato'}
            </button>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            <Knob label="Tine/Bell" value={patch.params[EL.TINE] ?? 0.54} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.TINE, v)} />
            <Knob label="Bark" value={patch.params[EL.BARK] ?? 0.48} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.BARK, v)} />
            <Knob label="Hammer" value={patch.params[EL.HAMMER] ?? 0.48} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.HAMMER, v)} />
            <Knob label={modelIdx === 2 ? 'Mute Bar' : 'Sustain'} value={patch.params[modelIdx === 2 ? EL.DAMP : EL.DECAY] ?? 0.5} min={0} max={1} color={ACCENT} onChange={(v) => setParam(modelIdx === 2 ? EL.DAMP : EL.DECAY, v)} />
            <Knob label="Auto-Wah" value={patch.params[EL.WAH] ?? 0} min={0} max={1} color="#F59E0B" onChange={(v) => setParam(EL.WAH, v)} />
            <Knob label="Phaser" value={patch.params[EL.PHASER] ?? 0} min={0} max={1} color="#C084FC" onChange={(v) => setParam(EL.PHASER, v)} />
            <Knob label="BBD Chorus" value={patch.params[EL.CHORUS] ?? 0.14} min={0} max={1} color="#34D399" onChange={(v) => setParam(EL.CHORUS, v)} />
            <Knob label="Trem Rate" value={patch.params[EL.TREM_RATE] ?? 0.34} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.TREM_RATE, v)} />
          </div>
          <div className="grid grid-cols-4 gap-3 justify-items-center pt-1">
            <Knob label="Bass EQ" value={patch.params[EL.BASS] ?? 0.54} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.BASS, v)} />
            <Knob label="Treble EQ" value={patch.params[EL.TREBLE] ?? 0.56} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.TREBLE, v)} />
            <Knob label="Key Thump" value={patch.params[EL.KEY_NOISE] ?? 0.22} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.KEY_NOISE, v)} />
            <Knob label="Vintage Age" value={patch.params[EL.AGE] ?? 0.28} min={0} max={1} color={ACCENT} onChange={(v) => setParam(EL.AGE, v)} />
          </div>
        </div>

        {/* Audition Keyboard */}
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
        instrument="elektra"
        playerId="theo"
        loreId="tine-electric-piano"
        role="Session Band electric piano · live"
        intro={PANEL_SEAT_INTROS.elektra}
        screenText={`ELEKTRA · ${patch.name}`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        defaultNote={60}
      />
    </div>
  );
};
