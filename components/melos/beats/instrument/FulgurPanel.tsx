// FULGUR — physically modeled electric guitar: strings, pick and fret hand, magnetic pickups and
// their tone circuit, then a pedal, a tube amp solved from its Electronics Lab schematic, the
// cabinet, mics and room. Auditioned on a fretboard, not a keyboard.

import React, { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import {
  FG,
  FULGUR_AMPS,
  FULGUR_BODIES,
  FULGUR_CABS,
  FULGUR_COILS,
  FULGUR_MICS,
  FULGUR_PEDALS,
  FULGUR_PICKUPS,
} from '../../../../services/melos/instruments/fulgur/params';
import {
  FULGUR_CATEGORY_LABELS,
  FULGUR_CATEGORY_ORDER,
  FULGUR_MACRO_LABELS,
  FULGUR_MACRO_ORDER,
  FULGUR_PRESETS,
  type FulgurCategory,
  type FulgurMacro,
} from '../../../../services/melos/instruments/fulgur/presets';
import {
  applyFulgurPatch,
  applyFulgurPreset,
  deserializeFulgurPatch,
  serializeFulgurPatch,
  type FulgurPatch,
} from '../../../../services/melos/instruments/fulgur/patch';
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

const ACCENT = '#EF4444';
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const FRETS = 16; // open + 15
const INLAYS = new Set([3, 5, 7, 9, 12, 15]);

/** Fretboard tunings. The engine plays any pitch on the right string gauge, so tuning is only
 *  where the audition frets sit — drop tunings for the heavy presets. */
const TUNINGS: Array<{ name: string; strings: number[] }> = [
  { name: 'Standard E', strings: [40, 45, 50, 55, 59, 64] },
  { name: 'Drop D', strings: [38, 45, 50, 55, 59, 64] },
  { name: 'D standard', strings: [38, 43, 48, 53, 57, 62] },
  { name: 'Drop C', strings: [36, 43, 48, 53, 57, 62] },
  { name: 'Drop B', strings: [35, 42, 47, 52, 56, 61] },
  { name: '7-string B', strings: [35, 40, 45, 50, 55, 59, 64] },
];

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

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
    <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">{title}</span>
    {children}
  </div>
);

export const FulgurPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const [catFilter, setCatFilter] = useState<FulgurCategory | 'all'>('all');
  const [heldNote, setHeldNote] = useState<number | null>(null);
  const [velocity, setVelocity] = useState(0.75);

  const patch = deserializeFulgurPatch(track.instrument?.patch);
  const p = (id: number, d: number) => patch.params[id] ?? d;
  const amp = Math.round(p(FG.AMP, 1));
  const pedal = Math.round(p(FG.PEDAL, 0));
  const doubled = p(FG.DOUBLE, 0) > 0.5;
  const [tuning, setTuning] = useState(() => (FULGUR_PRESETS.find((x) => x.id === patch.presetId)?.category === 'numetal' ? 4 : 0));
  const strings = TUNINGS[tuning]!.strings;

  const pushPatch = useCallback(
    (next: FulgurPatch) => {
      const engine = BeatsEngine.get();
      const inst = engine.getInstrument(track.id);
      if (inst) {
        applyFulgurPatch(inst, next);
        return;
      }
      const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
      if (t) {
        void engine.ensureInstrument(t).then((i) => {
          if (i) applyFulgurPatch(i, next);
        });
      }
    },
    [track.id],
  );

  const updatePatch = useCallback(
    (mutate: (next: FulgurPatch) => void) => {
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = deserializeFulgurPatch(t.instrument.patch);
        mutate(next);
        t.instrument.patch = serializeFulgurPatch(next);
        pushPatch(next);
      });
    },
    [onMutate, pushPatch, track.id],
  );

  const setParam = useCallback((id: number, value: number) => updatePatch((next) => { next.params[id] = value; }), [updatePatch]);
  const setMacro = useCallback((m: FulgurMacro, value: number) => updatePatch((next) => { next.macros[m] = value; }), [updatePatch]);

  const choosePreset = useCallback(
    (presetId: string) => {
      const preset = FULGUR_PRESETS.find((x) => x.id === presetId);
      if (!preset) return;
      onMutate((d) => {
        const t = d.arrangement.find((x) => x.id === track.id);
        if (!t?.instrument) return;
        const next = applyFulgurPreset(deserializeFulgurPatch(t.instrument.patch), preset);
        t.instrument.patch = serializeFulgurPatch(next);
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
    (c: FulgurCategory) => {
      setCatFilter(c);
      const current = FULGUR_PRESETS.find((x) => x.id === patch.presetId);
      if (current?.category === c) return;
      const first = FULGUR_PRESETS.find((x) => x.category === c);
      if (first) choosePreset(first.id);
    },
    [choosePreset, patch.presetId],
  );

  const visiblePresets = catFilter === 'all' ? FULGUR_PRESETS : FULGUR_PRESETS.filter((x) => x.category === catFilter);
  const knob = (label: string, id: number, d: number, color = ACCENT) => (
    <Knob key={label} label={label} value={p(id, d)} min={0} max={1} color={color} onChange={(v) => setParam(id, v)} />
  );
  // controls the front panel owns: these write the macro, which is what reaches the engine
  const mknob = (label: string, m: FulgurMacro, color = ACCENT) => (
    <Knob key={label} label={label} value={patch.macros[m]} min={0} max={1} color={color} onChange={(v) => setMacro(m, v)} />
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
        <span className="font-black text-[11px] tracking-[0.16em]" style={{ color: ACCENT }}>FULGUR</span>
        <span className="text-white/25">·</span>
        <span className="text-[12px] font-semibold text-white truncate max-w-[40%]">{patch.name}</span>
        <span className="text-[10px] text-white/40 hidden sm:inline">Physical electric guitar &amp; tube amp</span>
        <span className="flex-1" />
        {toggle('Double-track', doubled, FG.DOUBLE)}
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
              All ({FULGUR_PRESETS.length})
            </button>
            {FULGUR_CATEGORY_ORDER.map((c) => (
              <button key={c} type="button" onClick={() => chooseStyle(c)} className="h-6 px-2.5 rounded-md text-[10px] font-semibold border" style={chip(catFilter === c)}>
                {FULGUR_CATEGORY_LABELS[c]}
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

        {/* The guitar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <Select label="Pickups" value={p(FG.COILS, 2)} options={FULGUR_COILS} onChange={(v) => setParam(FG.COILS, v)} />
          <Select label="Switch" value={p(FG.PICKUP, 4)} options={FULGUR_PICKUPS} onChange={(v) => setParam(FG.PICKUP, v)} />
          <Select label="Body" value={p(FG.BODY, 1)} options={FULGUR_BODIES} onChange={(v) => setParam(FG.BODY, v)} />
          <Select label="Amp" value={amp} options={FULGUR_AMPS} onChange={(v) => setParam(FG.AMP, v)} />
        </div>

        {/* Front panel macros */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">Front Panel</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 justify-items-center">
            {FULGUR_MACRO_ORDER.map((m) => (
              <Knob key={m} label={FULGUR_MACRO_LABELS[m]} value={patch.macros[m]} min={0} max={1} color={ACCENT} onChange={(v) => setMacro(m, v)} />
            ))}
          </div>
        </div>

        <Section title="Strings &amp; Hands">
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Dead ↔ Fresh', FG.STRINGS, 0.75)}
            {knob('Sustain', FG.SUSTAIN, 0.6)}
            {knob('Pick Hard', FG.ATTACK, 0.6)}
            {knob('Pick Pos', FG.PICK_POS, 0.35)}
            {knob('Pick ↔ Fingers', FG.FINGERS, 0)}
            {knob('Fret Mute', FG.DEAD, 0)}
            {knob('Pinch Harm', FG.PINCH, 0)}
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Fret Buzz', FG.BUZZ, 0.2)}
            {knob('Vibrato', FG.VIBRATO, 0.5)}
            {knob('Tone Pot', FG.TONE, 1)}
            {knob('Volume Pot', FG.VOLUME, 1)}
          </div>
        </Section>

        {amp !== 5 && (
          <Section title="Pedal">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <Select label="Pedal" value={pedal} options={FULGUR_PEDALS} onChange={(v) => setParam(FG.PEDAL, v)} />
              {pedal > 0 && (
                <div className="flex gap-3 justify-center">
                  {knob(pedal === 2 ? 'Fuzz' : 'Drive', FG.PEDAL_DRIVE, 0.5, '#F59E0B')}
                  {knob('Level', FG.PEDAL_LEVEL, 0.6, '#F59E0B')}
                </div>
              )}
            </div>
          </Section>
        )}

        {amp !== 5 && (
          <Section title={`${FULGUR_AMPS[amp] ?? 'Amp'} — tube circuit`}>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
              {mknob(amp === 1 || amp === 3 ? 'Gain' : 'Volume', 'gain', '#F59E0B')}
              {knob('Bass', FG.BASS, 0.5, '#60A5FA')}
              {knob('Middle', FG.MID, 0.5, '#60A5FA')}
              {knob('Treble', FG.TREBLE, 0.5, '#60A5FA')}
              {(amp === 1 || amp === 3) && knob('Presence', FG.PRESENCE, 0.5, '#60A5FA')}
              {amp === 2 && knob('Cut', FG.CUT, 0.3, '#60A5FA')}
              {knob('Master', FG.MASTER, 0.75, '#F59E0B')}
              {knob('Noise Gate', FG.GATE, 0)}
            </div>
          </Section>
        )}

        {amp !== 5 && (
          <Section title="Cabinet, Mics &amp; Room">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
              <div className="grid grid-cols-2 gap-3">
                <Select label="Cabinet" value={p(FG.CAB, 0)} options={FULGUR_CABS} onChange={(v) => setParam(FG.CAB, v)} />
                <Select label="Mic" value={p(FG.MIC, 0)} options={FULGUR_MICS} onChange={(v) => setParam(FG.MIC, v)} />
              </div>
              <div className="flex gap-3 justify-center">
                {knob('Cap ↔ Edge', FG.MIC_POS, 0.3)}
                {mknob('Room Mic', 'room')}
              </div>
            </div>
          </Section>
        )}

        <Section title="Output">
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {mknob('Width', 'width')}
            {knob('Low Cut', FG.LOW_CUT, 0.25)}
            {knob('High Cut', FG.HIGH_CUT, 0.15)}
            {knob('Output', FG.OUTPUT, 0.7)}
          </div>
        </Section>

        {/* Fretboard audition */}
        <div className="p-3 rounded-xl border border-white/10 bg-black/30 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Fretboard — tap a fret to play</span>
            <select
              value={tuning}
              onChange={(e) => setTuning(Number(e.target.value))}
              aria-label="Fretboard tuning"
              className="h-7 px-2 rounded-lg bg-black/50 border border-white/15 text-[10px] text-white outline-none"
            >
              {TUNINGS.map((t, i) => <option key={t.name} value={i}>{t.name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-[10px] text-white/50">
              Velocity
              <input type="range" min={0.05} max={1} step={0.01} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} className="w-24 accent-red-500" />
            </label>
          </div>
          <div className="overflow-x-auto">
            <div className="flex flex-col gap-0.5 min-w-[560px] select-none">
              {[...strings].reverse().map((open, si) => (
                <div key={`${si}-${open}`} className="flex gap-0.5 h-8">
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
                          background: on ? ACCENT : f === 0 ? '#27272a' : '#2b1d12',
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
                    {f === 0 ? 'open' : INLAYS.has(f) ? (f === 12 ? '••' : '•') : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <InstrumentBandSeat
        instrument="fulgur"
        playerId="rosa"
        loreId="guitar"
        role="Session Band electric guitar · live"
        intro={PANEL_SEAT_INTROS.fulgur}
        screenText={`FULGUR · ${patch.name}`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        defaultNote={52}
      />
    </div>
  );
};
