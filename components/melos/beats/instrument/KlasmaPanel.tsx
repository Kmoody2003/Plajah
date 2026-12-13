// KLASMA — glitch / bass machine. Synth half: growls, wobbles, reese, neuro, vowels, stabs, ear
// candy through OTT and width. Slicer half: drop a loop, pick a program, hear it chopped.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import {
  KL,
  ARP_RATES,
  GLITCH_RATES,
  KLASMA_ARP_MODES,
  KLASMA_BANKS,
  KLASMA_CHORDS,
  KLASMA_DISTS,
  KLASMA_FX_MODES,
  KLASMA_ENGINES,
  KLASMA_FILTERS,
  KLASMA_STEREO,
  KLASMA_WOB_SHAPES,
  WOB_RATES,
} from '../../../../services/melos/instruments/klasma/params';
import {
  KLASMA_CATEGORY_LABELS,
  KLASMA_CATEGORY_ORDER,
  KLASMA_GENRE_LABELS,
  KLASMA_MACRO_LABELS,
  KLASMA_MACRO_ORDER,
  KLASMA_PRESETS,
  type KlasmaCategory,
  type KlasmaGenre,
  type KlasmaMacro,
} from '../../../../services/melos/instruments/klasma/presets';
import {
  applyKlasmaPatch,
  applyKlasmaPreset,
  deserializeKlasmaPatch,
  serializeKlasmaPatch,
  type KlasmaPatch,
} from '../../../../services/melos/instruments/klasma/patch';
import { KlasmaSlicer } from '../../../../services/melos/instruments/klasma/slicer';
import { SLICER_CATEGORY_LABELS, SLICER_PROGRAMS } from '../../../../services/melos/instruments/klasma/slicerPrograms';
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

const ACCENT = '#A3E635';
const chip = (on: boolean) =>
  on
    ? { borderColor: ACCENT, background: `${ACCENT}2B`, color: '#fff' }
    : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' };
const SELECT = 'h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[11px] text-white outline-none';
const PADS = [0, 3, 5, 7, 10, 12, 15, 17];

function wav(L: Float32Array, R: Float32Array, sr: number): Blob {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export const KlasmaPanel: React.FC<Props> = ({ doc, track, onMutate, onClose, embedded }) => {
  const [catFilter, setCatFilter] = useState<KlasmaCategory | 'all'>('all');
  const [genre, setGenre] = useState<KlasmaGenre | 'all'>('all');
  const [baseNote, setBaseNote] = useState(36);
  const patch = deserializeKlasmaPatch(track.instrument?.patch);
  const p = (id: number, d = 0) => patch.params[id] ?? d;

  const pushPatch = useCallback((next: KlasmaPatch) => {
    const engine = BeatsEngine.get();
    const inst = engine.getInstrument(track.id);
    if (inst) { applyKlasmaPatch(inst, next); return; }
    const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
    if (t) void engine.ensureInstrument(t).then((i) => { if (i) applyKlasmaPatch(i, next); });
  }, [track.id]);

  const updatePatch = useCallback((mutate: (next: KlasmaPatch) => void) => {
    onMutate((d) => {
      const t = d.arrangement.find((x) => x.id === track.id);
      if (!t?.instrument) return;
      const next = deserializeKlasmaPatch(t.instrument.patch);
      mutate(next);
      t.instrument.patch = serializeKlasmaPatch(next);
      pushPatch(next);
    });
  }, [onMutate, pushPatch, track.id]);

  const setParam = useCallback((id: number, value: number) => updatePatch((n) => { n.params[id] = value; }), [updatePatch]);
  const setMacro = useCallback((m: KlasmaMacro, value: number) => updatePatch((n) => { n.macros[m] = value; }), [updatePatch]);

  const choosePreset = useCallback((presetId: string) => {
    const preset = KLASMA_PRESETS.find((x) => x.id === presetId);
    if (!preset) return;
    onMutate((d) => {
      const t = d.arrangement.find((x) => x.id === track.id);
      if (!t?.instrument) return;
      const next = applyKlasmaPreset(deserializeKlasmaPatch(t.instrument.patch), preset);
      t.instrument.patch = serializeKlasmaPatch(next);
      t.instrument.presetName = preset.name;
      t.name = preset.name;
      syncPadWithTrack(d, track.id);
      pushPatch(next);
    });
    setBaseNote(preset.note);
  }, [onMutate, pushPatch, track.id]);

  const noteOn = useCallback((midi: number) => {
    const engine = BeatsEngine.get();
    void engine.init().then(() => {
      const t = engine.getDoc().arrangement.find((x) => x.id === track.id);
      if (t) void engine.ensureInstrument(t).then((inst) => inst?.noteOn(midi, 0.9));
    });
  }, [track.id]);
  const noteOff = useCallback((midi: number) => BeatsEngine.get().getInstrument(track.id)?.noteOff(midi), [track.id]);

  const visible = KLASMA_PRESETS.filter((x) => (catFilter === 'all' || x.category === catFilter) && (genre === 'all' || x.genres.includes(genre)));
  const rateKeys = Object.keys(WOB_RATES) as (keyof typeof WOB_RATES)[];
  const rateIdx = Math.max(0, rateKeys.findIndex((k) => Math.abs(WOB_RATES[k] - p(KL.WOB_RATE, 2)) < 1e-6));

  // ── Slicer ────────────────────────────────────────────────────────────────
  const slicerRef = useRef<KlasmaSlicer | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const [srcName, setSrcName] = useState<string | null>(null);
  const [slices, setSlices] = useState(0);
  const [srcBpm, setSrcBpm] = useState(0);
  const [programId, setProgramId] = useState(SLICER_PROGRAMS[0].id);
  const [sensitivity, setSensitivity] = useState(0.5);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastRender, setLastRender] = useState<{ L: Float32Array; R: Float32Array } | null>(null);
  useEffect(() => () => { slicerRef.current?.dispose(); playing.current?.stop(); void ctxRef.current?.close(); }, []);

  const ctx = () => (ctxRef.current ??= new AudioContext());
  const play = (L: Float32Array, R: Float32Array) => {
    const c = ctx();
    playing.current?.stop();
    const b = c.createBuffer(2, L.length, c.sampleRate);
    b.copyToChannel(L, 0); b.copyToChannel(R, 1);
    const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start();
    playing.current = s;
  };

  const loadFile = async (file: File) => {
    setBusy('Reading…');
    try {
      const c = ctx();
      const audio = await c.decodeAudioData(await file.arrayBuffer());
      slicerRef.current?.dispose();
      const sl = await KlasmaSlicer.create(c.sampleRate);
      sl.load(audio.getChannelData(0), audio.numberOfChannels > 1 ? audio.getChannelData(1) : undefined);
      sl.setSlicing({ mode: 'transient', sensitivity });
      slicerRef.current = sl;
      setSrcName(file.name); setSlices(sl.slices().length); setSrcBpm(sl.sourceBpm());
    } catch (e) {
      setSrcName(`Could not read ${file.name}: ${(e as Error).message}`);
    } finally { setBusy(null); }
  };

  const renderProgram = (andPlay = true) => {
    const sl = slicerRef.current;
    const prog = SLICER_PROGRAMS.find((x) => x.id === programId);
    if (!sl || !prog) return;
    sl.apply(prog, doc.bpm || prog.bpm);
    const [L, R] = sl.render((prog.length ?? prog.steps.length) * 2, 1500);
    setLastRender({ L, R });
    if (andPlay) play(L, R);
  };

  const resample = () => {
    const sl = slicerRef.current;
    const prog = SLICER_PROGRAMS.find((x) => x.id === programId);
    if (!sl || !prog) return;
    sl.apply(prog, doc.bpm || prog.bpm);
    sl.resample(prog.length ?? prog.steps.length);
    setSlices(sl.slices().length); setSrcBpm(sl.sourceBpm());
    setSrcName((n) => `${n?.replace(/ \(resampled.*$/, '')} (resampled: ${prog.name})`);
  };

  const download = () => {
    if (!lastRender) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(wav(lastRender.L, lastRender.R, ctx().sampleRate));
    a.download = `klasma-${programId}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const knob = (label: string, id: number, d: number, min = 0, max = 1, color = ACCENT) => (
    <Knob label={label} value={p(id, d)} min={min} max={max} color={color} onChange={(v) => setParam(id, v)} />
  );
  const select = (label: string, id: number, names: readonly string[]) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">{label}</span>
      <select value={Math.round(p(id))} onChange={(e) => setParam(id, Number(e.target.value))} className={SELECT}>
        {names.map((n, i) => <option key={n} value={i}>{n}</option>)}
      </select>
    </label>
  );

  return (
    <div className="flex flex-col h-full min-h-0" style={{ background: SURFACE }}>
      <div className="flex items-center gap-3 px-4 h-12 flex-none border-b border-white/10" style={{ background: SURFACE_RAISED }}>
        <span className="font-black text-[11px] tracking-[0.16em]" style={{ color: ACCENT }}>KLASMA</span>
        <span className="text-white/25">·</span>
        <span className="text-[12px] font-semibold text-white truncate max-w-[46%]">{patch.name}</span>
        <span className="text-[10px] text-white/40 hidden sm:inline">Growl, wobble, reese, neuro &amp; slicer</span>
        <span className="flex-1" />
        <button type="button" onClick={() => setParam(KL.MONO, p(KL.MONO) > 0.5 ? 0 : 1)} className="h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border" style={chip(p(KL.MONO) > 0.5)}>
          {p(KL.MONO) > 0.5 ? 'Mono legato' : 'Poly'}
        </button>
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
            <button type="button" onClick={() => setCatFilter('all')} className="h-6 px-2.5 rounded-md text-[10px] font-semibold border" style={chip(catFilter === 'all')}>All ({KLASMA_PRESETS.length})</button>
            {KLASMA_CATEGORY_ORDER.map((c) => (
              <button key={c} type="button" onClick={() => setCatFilter(c)} className="h-6 px-2.5 rounded-md text-[10px] font-semibold border" style={chip(catFilter === c)}>{KLASMA_CATEGORY_LABELS[c]}</button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" onClick={() => setGenre('all')} className="h-6 px-2 rounded-md text-[10px] border" style={chip(genre === 'all')}>Any genre</button>
            {(Object.keys(KLASMA_GENRE_LABELS) as KlasmaGenre[]).map((g) => (
              <button key={g} type="button" onClick={() => setGenre(g)} className="h-6 px-2 rounded-md text-[10px] border" style={chip(genre === g)}>{KLASMA_GENRE_LABELS[g]}</button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {visible.map((preset) => (
              <button key={preset.id} type="button" onClick={() => choosePreset(preset.id)} title={preset.description} className="h-7 px-2.5 rounded-lg text-[10px] whitespace-nowrap border shrink-0" style={chip(preset.id === patch.presetId)}>
                {preset.name}
              </button>
            ))}
          </div>
          {patch.description && <p className="text-[11px] text-white/50 leading-relaxed">{patch.description}</p>}
        </div>

        {/* Macros */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
          <div className="text-[9px] uppercase tracking-[0.16em] text-white/40 mb-3">Macros</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 justify-items-center">
            {KLASMA_MACRO_ORDER.map((m) => (
              <Knob key={m} label={KLASMA_MACRO_LABELS[m]} value={patch.macros[m]} min={0} max={1} color={ACCENT} onChange={(v) => setMacro(m, v)} />
            ))}
          </div>
        </div>

        {/* Oscillator */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {select('Engine', KL.ENGINE, KLASMA_ENGINES)}
            {select('Wavetable', KL.WT_BANK, KLASMA_BANKS)}
            {select('Filter', KL.FILTER_TYPE, KLASMA_FILTERS)}
            {select('Distortion', KL.DIST_TYPE, KLASMA_DISTS)}
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Table pos', KL.WT_POS, 0.66)}
            {knob('FM index', KL.FM_INDEX, 0, 0, 12, '#F59E0B')}
            {knob('FM ratio', KL.FM_RATIO, 1, 0.25, 8, '#F59E0B')}
            {knob('Feedback', KL.FM_FEEDBACK, 0, 0, 1, '#F59E0B')}
            {knob('Unison', KL.UNISON, 1, 1, 7)}
            {knob('Detune', KL.DETUNE, 0.2)}
            {knob('Vowel', KL.VOWEL, 0, 0, 1, '#F472B6')}
            {knob('Fold', KL.FOLD, 0)}
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('Cutoff', KL.CUTOFF, 0.75, 0, 1, '#38BDF8')}
            {knob('Reso', KL.RES, 0.2, 0, 1, '#38BDF8')}
            {knob('Env amt', KL.FENV_AMT, 0, -1, 1, '#38BDF8')}
            {knob('Drive', KL.DIST_DRIVE, 0, 0, 1, '#EF4444')}
            {knob('Sub', KL.SUB, 0.4)}
            {knob('Glide', KL.GLIDE, 0, 0, 0.5)}
            {knob('Release', KL.AMP_R, 0.12, 0.005, 3)}
            {knob('Level', KL.LEVEL, 0.8)}
          </div>
        </div>

        {/* Wobble */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Wobble</span>
            <select value={Math.round(p(KL.WOB_SHAPE))} onChange={(e) => setParam(KL.WOB_SHAPE, Number(e.target.value))} className={SELECT}>
              {KLASMA_WOB_SHAPES.map((n, i) => <option key={n} value={i}>{n}</option>)}
            </select>
            <div className="flex gap-1 flex-wrap">
              {rateKeys.map((k, i) => (
                <button key={k} type="button" onClick={() => { setParam(KL.WOB_SYNC, 1); setParam(KL.WOB_RATE, WOB_RATES[k]); }} className="h-6 px-2 rounded-md text-[10px] border" style={chip(p(KL.WOB_SYNC, 1) > 0.5 && i === rateIdx)}>{k}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-3 justify-items-center">
            {knob('Depth', KL.WOB_DEPTH, 0)}
            {knob('Smooth', KL.WOB_SMOOTH, 0.1)}
            {knob('Phaser', KL.PHASER, 0, 0, 1, '#C084FC')}
            {knob('Comb', KL.COMB, 0, 0, 1, '#C084FC')}
          </div>
        </div>

        {/* Arp, chords and ear candy */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Arp</span>
            <div className="flex gap-1 flex-wrap">
              {(Object.keys(ARP_RATES) as (keyof typeof ARP_RATES)[]).map((k) => (
                <button key={k} type="button" onClick={() => setParam(KL.ARP_RATE, ARP_RATES[k])} className="h-6 px-2 rounded-md text-[10px] border" style={chip(Math.abs(p(KL.ARP_RATE, 0) - ARP_RATES[k]) < 0.01)}>{k}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {select('Chord / arp notes', KL.CHORD, KLASMA_CHORDS)}
            {select('Arp order', KL.ARP_MODE, KLASMA_ARP_MODES)}
            {select('Ear-candy FX', KL.FX_MODE, KLASMA_FX_MODES)}
          </div>
          <div className="grid grid-cols-4 gap-3 justify-items-center">
            {knob('Octaves', KL.ARP_OCT, 1, 1, 4, '#22D3EE')}
            {knob('Gate', KL.ARP_GATE, 0.5, 0.05, 1, '#22D3EE')}
            {knob('FX time', KL.FX_TIME, 2, 0.1, 16)}
            {knob('Pitch env', KL.PENV_AMT, 0, -48, 48)}
          </div>
        </div>

        {/* Sheen + glitch */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Sheen &amp; glitch</span>
            <div className="flex gap-1 flex-wrap">
              {(Object.keys(GLITCH_RATES) as (keyof typeof GLITCH_RATES)[]).map((k) => (
                <button key={k} type="button" onClick={() => setParam(KL.GLITCH_RATE, GLITCH_RATES[k])} className="h-6 px-2 rounded-md text-[10px] border" style={chip(Math.abs(p(KL.GLITCH_RATE, 4) - GLITCH_RATES[k]) < 0.01)}>{k}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 justify-items-center">
            {knob('Air', KL.AIR, 0, 0, 1, '#FDE68A')}
            {knob('Shimmer', KL.SHIMMER, 0, 0, 1, '#A5B4FC')}
            {knob('Glitch', KL.GLITCH, 0, 0, 1, '#F472B6')}
          </div>
        </div>

        {/* Bus: OTT + width */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{select('Stereo', KL.STEREO_MODE, KLASMA_STEREO)}</div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 justify-items-center">
            {knob('OTT', KL.OTT_DEPTH, 0, 0, 1, '#F59E0B')}
            {knob('OTT time', KL.OTT_TIME, 0.5, 0, 1, '#F59E0B')}
            {knob('Upward', KL.OTT_UP, 1, 0, 1, '#F59E0B')}
            {knob('Downward', KL.OTT_DOWN, 1, 0, 1, '#F59E0B')}
            {knob('Width', KL.STEREO_AMT, 0)}
            {knob('Bass mono', KL.BASS_MONO, 120, 0, 400)}
            {knob('Bus drive', KL.BUS_DRIVE, 0, 0, 1, '#EF4444')}
            {knob('Clip', KL.BUS_CLIP, 1, 0, 1, '#EF4444')}
          </div>
        </div>

        {/* Audition pads */}
        <div className="p-3 rounded-xl border border-white/10 bg-black/30 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Play (root MIDI {baseNote})</span>
            <div className="flex gap-1">
              <button type="button" onClick={() => setBaseNote((n) => Math.max(12, n - 12))} className="h-6 px-2 rounded bg-white/10 text-[10px] text-white/80">Oct −</button>
              <button type="button" onClick={() => setBaseNote((n) => Math.min(84, n + 12))} className="h-6 px-2 rounded bg-white/10 text-[10px] text-white/80">Oct +</button>
            </div>
          </div>
          <div className="grid grid-cols-8 gap-1.5 select-none">
            {PADS.map((s) => (
              <button key={s} type="button" onPointerDown={() => noteOn(baseNote + s)} onPointerUp={() => noteOff(baseNote + s)} onPointerLeave={() => noteOff(baseNote + s)} className="h-12 rounded-lg border border-white/15 bg-white/[0.04] text-[10px] text-white/70 active:bg-lime-400/40">
                +{s}
              </button>
            ))}
          </div>
        </div>

        {/* Slicer */}
        <div className="p-3 rounded-xl border border-white/10 bg-white/[0.02] flex flex-col gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/40">Slicer</span>
            <label className="h-7 px-2.5 rounded-lg text-[10px] font-semibold border cursor-pointer grid place-items-center" style={chip(!!srcName)}>
              {srcName ? 'Change loop' : 'Drop in a loop'}
              <input type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadFile(f); }} />
            </label>
            {srcName && <span className="text-[10px] text-white/55 truncate max-w-[50%]">{srcName} · {slices} slices · {srcBpm.toFixed(1)} BPM</span>}
            {busy && <span className="text-[10px] text-white/55">{busy}</span>}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <select value={programId} onChange={(e) => setProgramId(e.target.value)} className={SELECT}>
              {Object.entries(SLICER_CATEGORY_LABELS).map(([cat, label]) => (
                <optgroup key={cat} label={label}>
                  {SLICER_PROGRAMS.filter((x) => x.category === cat).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </optgroup>
              ))}
            </select>
            <Knob label="Sensitivity" value={sensitivity} min={0} max={1} color={ACCENT} onChange={(v) => { setSensitivity(v); const sl = slicerRef.current; if (sl) { sl.setSlicing({ mode: 'transient', sensitivity: v }); setSlices(sl.slices().length); } }} />
            <button type="button" disabled={!srcName} onClick={() => renderProgram()} className="h-7 px-3 rounded-lg text-[10px] font-bold border disabled:opacity-40" style={chip(true)}>Chop &amp; play</button>
            <button type="button" disabled={!srcName} onClick={() => playing.current?.stop()} className="h-7 px-3 rounded-lg text-[10px] border disabled:opacity-40" style={chip(false)}>Stop</button>
            <button type="button" disabled={!srcName} onClick={resample} title="Bounce this program and make the bounce the new loop" className="h-7 px-3 rounded-lg text-[10px] border disabled:opacity-40" style={chip(false)}>Resample</button>
            <button type="button" disabled={!lastRender} onClick={download} className="h-7 px-3 rounded-lg text-[10px] border disabled:opacity-40" style={chip(false)}>Save WAV</button>
          </div>
          <p className="text-[10px] text-white/45">{SLICER_PROGRAMS.find((x) => x.id === programId)?.description} Plays at the song tempo ({doc.bpm || 120} BPM).</p>
        </div>
      </div>
      <InstrumentBandSeat
        instrument="klasma"
        playerId="dwayne"
        loreId="synthesizer"
        role="Session Band bass-music synth · live"
        intro={PANEL_SEAT_INTROS.klasma}
        screenText={`KLASMA · ${patch.name}`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        defaultNote={36}
      />
    </div>
  );
};
