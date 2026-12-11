// GRAVIS — physically modeled electric bass: strings, hands, frets, pickups and their circuit,
// preamp, compressor, drive, amp and cabinet. Auditioned on a fretboard, not a keyboard.

import React, { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import {
  GV,
  GRAVIS_AMPS,
  GRAVIS_CABS,
  GRAVIS_PICKUPS,
  GRAVIS_PREAMPS,
  GRAVIS_TECHNIQUES,
  GRAVIS_TUNINGS,
} from '../../../../services/melos/instruments/gravis/params';
import {
  GRAVIS_CATEGORY_LABELS,
  GRAVIS_CATEGORY_ORDER,
  GRAVIS_MACRO_LABELS,
  GRAVIS_MACRO_ORDER,
  GRAVIS_PRESETS,
  type GravisCategory,
  type GravisMacro,
} from '../../../../services/melos/instruments/gravis/presets';
import {
  applyGravisPatch,
  applyGravisPreset,
  deserializeGravisPatch,
  serializeGravisPatch,
  type GravisPatch,
} from '../../../../services/melos/instruments/gravis/patch';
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

const ACCENT = '#F97316';
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const FRETS = 13; // open + 12
const INLAYS = new Set([3, 5, 7, 9, 12]);

/** Open-string MIDI notes per GV.TUNING — mirrors `tuning()` in rust/plajah-audio/src/gravis.rs. */
function openStrings(t: number): number[] {
  switch (Math.round(t)) {
    case 1: return [23, 28, 33, 38, 43];
    case 2: return [26, 33, 38, 43];
    case 3: return [23, 28, 33, 38];
    case 4: return [21, 28, 33, 38, 43];
    default: return [28, 33, 38, 43];
  }
}

const noteName = (m: number) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

const chip = (on: boolean) =>
  on
    ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
    : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.55)' };

const Select: React.FC<{ label: string; value: number; options: readonly string[]; onChange: (v: number) => void }> = ({ label, value, options, onChange }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">{label}</span>
    <select
      value={Math.max(0, Math.min(Math.round(value), options.length - 1))}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none"
    >
      {options.map((name, idx) => (
        <option key={name} value={idx}>{name}</option>
      ))}
    </select>
  </label>
);

export const GravisPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const [catFilter, setCatFilter] = useState<GravisCategory | 'all'>('all');
  const [heldNote, setHeldNote] = useState<number | null>(null);
  const [velocity, setVelocity] = useState(0.8);

  const patch = deserializeGravisPatch(track.instrument?.patch);
  const p = (id: number, d: number) => patch.params[id] ?? d;
  const pickup = Math.round(p(GV.PICKUP, 0));
  const preamp = Math.round(p(GV.PREAMP, 0));
  const active = preamp > 0 || pickup === 2;
  const threeBand = preamp === 2 || (pickup === 2 && preamp !== 1);
  const fretless = p(GV.FRETLESS, 0) > 0.5;
  const legato = p(GV.LEGATO, 0) > 0.5;
  const strings = openStrings(p(GV.TUNING, 0));

  const pushPatch = useCallback(
    (next: GravisPatch) => {
      const engine = BeatsEngine.get();
      const inst = engine.getInstrument(track.id);
      if (inst) {
        applyGravisPatch(inst, next);
        return;
      }
      const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
      if (t) {
        void engine.ensureInstrument(t).then((i) => {
          if (i) applyGravisPatch(i, next);
        });
      }
    },
    [track.id],
  );

  const updatePatch = useCallback(
    (mutate: (next: GravisPatch) => void) => {
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = deserializeGravisPatch(t.instrument.patch);
        mutate(next);
        t.instrument.patch = serializeGravisPatch(next);
        pushPatch(next);
      });
    },
    [onMutate, pushPatch, track.id],
  );

  const setParam = useCallback((id: number, value: number) => updatePatch((next) => { next.params[id] = value; }), [updatePatch]);
  const setMacro = useCallback((m: GravisMacro, value: number) => updatePatch((next) => { next.macros[m] = value; }), [updatePatch]);

  const choosePreset = useCallback(
    (presetId: string) => {
      const preset = GRAVIS_PRESETS.find((x) => x.id === presetId);
      if (!preset) return;
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = applyGravisPreset(deserializeGravisPatch(t.instrument.patch), preset);
        t.instrument.patch = serializeGravisPatch(next);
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
          inst?.noteOn(midi, velocity);
        });
      });
    },
    [track.id, velocity],
  );

  const noteOff = useCallback(
    (midi: number) => {
      setHeldNote((prev) => (prev === midi ? null : prev));
      BeatsEngine.get().getInstrument(track.id)?.noteOff(midi);
    },
    [track.id],
  );

  // A style chip reads like a sound, so it plays like one: it filters the list and, unless the
  // current preset already belongs to that style, loads the style's first preset.
  const chooseStyle = useCallback(
    (c: GravisCategory) => {
      setCatFilter(c);
      const current = GRAVIS_PRESETS.find((x) => x.id === patch.presetId);
      if (current?.category === c) return;
      const first = GRAVIS_PRESETS.find((x) => x.category === c);
      if (first) choosePreset(first.id);
    },
    [choosePreset, patch.presetId],
  );

  const visiblePresets = catFilter === 'all' ? GRAVIS_PRESETS : GRAVIS_PRESETS.filter((x) => x.category === catFilter);
  const knob = (label: string, id: number, d: number, color = ACCENT) => (
    <Knob key={label} label={label} value={p(id, d)} min={0} max={1} color={color} onChange={(v) => setParam(id, v)} />
  );
  const toggle = (label: string, on: boolean, id: number) => (
    <button
      type="button"
      onClick={() => setParam(id, on ? 0 : 1)}
      aria-pressed={on}
      className="h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition"
      style={on ? { borderColor: ACCENT, background: `${ACCENT}33`, color: '#fff' } : { borderColor: 'rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.6)' }}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col h-full min-h-0" style={{ background: SURFACE }}>
      <div className="flex items-center gap-3 px-4 h-12 flex-none border-b border-white/10" style={{ background: SURFACE_RAISED }}>
        <span className="font-black text-[11px] tracking-[0.16em]" style={{ color: ACCENT }}>GRAVIS</span>
        <span className="text-white/25">·</span>
        <span className="text-[12px] font-semibold text-white truncate max-w-[40%]">{patch.name}</span>
        <span className="text-[10px] text-white/40 hidden sm:inline">Physical electric bass</span>
        <span className="flex-1" />
        {toggle('Fretless', fretless, GV.FRETLESS)}
        {toggle('Legato', legato, GV.LEGATO)}
        {!embedded && (
          <button type="button" onClick={onClose} aria-label="Close" className="w-7 h-7 grid place-items-center rounded-lg border border-white/10 text-white/45 hover:text-white">
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4 [&>*]:shrink-0">
        {/* Presets */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40 mr-1">Style</span>
            <button type="button" onClick={() => setCatFilter('all')} className="h-6 px-2.5 rounded-md text-[10px] font-semibold border" style={chip(catFilter === 'all')}>
              All ({GRAVIS_PRESETS.length})
            </button>
            {GRAVIS_CATEGORY_ORDER.map((c) => (
              <button key={c} type="button" onClick={() => chooseStyle(c)} className="h-6 px-2.5 rounded-md text-[10px] font-semibold border" style={chip(catFilter === c)}>
                {GRAVIS_CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {visiblePresets.map((preset) => {
              const on = preset.id === patch.presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => choosePreset(preset.id)}
                  title={preset.description}
                  className="h-7 px-2.5 rounded-lg text-[10px] whitespace-nowrap border transition shrink-0"
                  style={on ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff', fontWeight: 700 } : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.68)' }}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
          {patch.description && <p className="text-[11px] text-white/50 leading-relaxed">{patch.description}</p>}
        </div>

        {/* The instrument */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <Select label="Pickups" value={pickup} options={GRAVIS_PICKUPS} onChange={(v) => setParam(GV.PICKUP, v)} />
          <Select label="Tuning" value={p(GV.TUNING, 0)} options={GRAVIS_TUNINGS} onChange={(v) => setParam(GV.TUNING, v)} />
          <Select label="Playing" value={p(GV.TECHNIQUE, 0)} options={GRAVIS_TECHNIQUES} onChange={(v) => setParam(GV.TECHNIQUE, v)} />
          <Select label="Electronics" value={preamp} options={GRAVIS_PREAMPS} onChange={(v) => setParam(GV.PREAMP, v)} />
        </div>

        {/* Front panel macros */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">Front Panel</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 justify-items-center">
            {GRAVIS_MACRO_ORDER.map((m) => (
              <Knob key={m} label={GRAVIS_MACRO_LABELS[m]} value={patch.macros[m]} min={0} max={1} color={ACCENT} onChange={(v) => setMacro(m, v)} />
            ))}
          </div>
        </div>

        {/* Strings & hands */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Strings &amp; Hands</span>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Flat ↔ Round', GV.STRINGS, 1)}
            {knob('String Age', GV.STRING_AGE, 0.25)}
            {knob('Pluck Pos', GV.PLUCK_POS, 0.45)}
            {knob('Finger Soft', GV.FINGER, 0.5)}
            {knob('Action', GV.ACTION, 0.5)}
            {knob('Sustain', GV.SUSTAIN, 0.5)}
            {knob('Palm Mute', GV.MUTE, 0)}
            {knob('Ghost Notes', GV.GHOST, 0.3)}
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Slide Time', GV.SLIDE, 0)}
            {knob('Neck Position', GV.POSITION, 0)}
            {knob('Dead Spot', GV.DEADSPOT, 0.4)}
            {knob('Finger Noise', GV.NOISE, 0.4)}
            {knob('Vel Sens', GV.VEL_SENS, 0.8)}
          </div>
        </div>

        {/* Pickups & circuit */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">
            Pickups &amp; {active ? (threeBand ? 'Active 3-Band Preamp' : 'Active 2-Band Preamp') : 'Passive Tone Circuit'}
          </span>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {pickup === 1 && knob('Neck ↔ Bridge', GV.PICKUP_BLEND, 0.5)}
            {knob('Pickup Height', GV.PICKUP_HEIGHT, 0.5)}
            {knob('Aperture', GV.APERTURE, 0.5)}
            {!active && knob('Tone Pot', GV.TONE, 0.8)}
            {active && knob('Bass', GV.EQ_BASS, 0.5, '#60A5FA')}
            {active && threeBand && knob('Mid', GV.EQ_MID, 0.5, '#60A5FA')}
            {active && threeBand && knob('Mid Freq', GV.EQ_MID_FREQ, 0.4, '#60A5FA')}
            {active && knob('Treble', GV.EQ_TREBLE, 0.5, '#60A5FA')}
          </div>
        </div>

        {/* Amp & cab (compressor, blend and drive are on the front panel) */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.02] items-end">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Amp" value={p(GV.AMP_TYPE, 0)} options={GRAVIS_AMPS} onChange={(v) => setParam(GV.AMP_TYPE, v)} />
            <Select label="Cabinet" value={p(GV.CAB, 1)} options={GRAVIS_CABS} onChange={(v) => setParam(GV.CAB, v)} />
          </div>
          <div className="flex gap-3 justify-center">
            {knob('Amp Gain', GV.AMP_GAIN, 0.3, '#F59E0B')}
            {knob('Vintage ↔ Modern', GV.AMP_TONE, 0.4, '#F59E0B')}
          </div>
        </div>

        {/* Fretboard audition */}
        <div className="p-3 rounded-xl border border-white/10 bg-black/30 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Fretboard — tap a fret to play</span>
            <label className="flex items-center gap-2 text-[10px] text-white/50">
              Velocity
              <input type="range" min={0.05} max={1} step={0.01} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} className="w-24 accent-orange-500" />
            </label>
          </div>
          <div className="overflow-x-auto">
            <div className="flex flex-col gap-0.5 min-w-[560px] select-none">
              {[...strings].reverse().map((open) => (
                <div key={open} className="flex gap-0.5 h-8">
                  {Array.from({ length: FRETS }, (_, f) => {
                    const midi = open + f;
                    const on = heldNote === midi;
                    return (
                      <button
                        key={f}
                        type="button"
                        aria-label={`${noteName(midi)}, fret ${f}`}
                        onPointerDown={() => noteOn(midi)}
                        onPointerUp={() => noteOff(midi)}
                        onPointerLeave={() => { if (heldNote === midi) noteOff(midi); }}
                        className="flex-1 rounded border text-[9px] font-mono transition"
                        style={{
                          flexGrow: f === 0 ? 0.8 : 1.25 - f * 0.025,
                          background: on ? ACCENT : f === 0 ? '#27272a' : fretless ? '#3b2a1e' : '#2b1d12',
                          borderColor: f === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.1)',
                          color: on ? '#000' : 'rgba(255,255,255,0.7)',
                        }}
                      >
                        {noteName(midi)}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="flex gap-0.5 text-[8px] text-white/30 font-mono">
                {Array.from({ length: FRETS }, (_, f) => (
                  <span key={f} className="flex-1 text-center" style={{ flexGrow: f === 0 ? 0.8 : 1.25 - f * 0.025 }}>
                    {f === 0 ? 'open' : fretless ? '' : INLAYS.has(f) ? (f === 12 ? '••' : '•') : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <InstrumentBandSeat
        instrument="gravis"
        playerId="dwayne"
        loreId="bass"
        role="Session Band electric bass · live"
        intro={PANEL_SEAT_INTROS.gravis}
        screenText={`GRAVIS · ${patch.name} · ${fretless ? 'fretless' : 'fretted'}, ${active ? 'active' : 'passive'} pickups, ${strings.length} strings`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        defaultNote={36}
      />
    </div>
  );
};
