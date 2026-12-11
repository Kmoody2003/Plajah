// VOX — the physical-model voice in Chora Studio. A singer is described as a person (voice type,
// age, height, lungs, support, training) and sung solo, as a small group, a choir or a 48-voice
// massive choir. The gallery auditions the VOX presets, the throat view shows this singer's tube
// shaped for the vowel with its resonances marked on the live spectrum (and the whistle pitch on
// overtone singing), and the keyboard / run pad sings what you play.
//
// VOX renders whole phrases offline (services/melos/instruments/voice), so a key press renders a
// held note on a worker and plays it — a fraction of a second for one voice, longer for a choir.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Play, Square, Circle, Trash2, Mic2 } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { syncPadWithTrack } from '../../../../services/melos/beats/instrumentFactory';
import { liveBus, now as liveNow } from '../../../../services/melos/beats/band/live/events';
import { VOICE_SR, type Vowel, type VoiceMotion } from '../../../../services/melos/instruments/voice/engine';
import { VoxPool } from '../../../../services/melos/instruments/voice/voxPool';
import { VoxLive } from '../../../../services/melos/instruments/voice/voxLiveClient';
import {
  FACH_LABEL, FEMALE_FACH, MALE_FACH, GROUP_LABEL, GROUP_SIZE, ORNAMENT_LABEL, STYLE_LABEL, VOWEL_LABEL, VOX_GALLERY,
  cardVoice, defaultHeight, deserializeVoxPatch, formantTargets, galleryVoices, midiHz, newVoxPatch, overtoneMarks,
  languageLine, lineRender, liveSingers, patchVoice, phraseRender, presetRender, serializeVoxPatch, setCardSex, throatShape,
  type OvertoneMark, type VoxCard, type VoxGroup, type VoxOrnament, type VoxPatch, type VoxPhrase, type VoxRender, type VoxStyle,
} from '../../../../services/melos/instruments/voice/voxStudio';
import type { Fach } from '../../../../services/melos/instruments/voice/singer';
import { ACCENTS, ACCENT_BY_ID } from '../../../../services/melos/instruments/voice/accents';
import { InstrumentBandSeat } from './InstrumentBandSeat';
import { VoxBodyView, type BodyClock } from './VoxBodyView';

interface Props {
  doc: GrooveDoc;
  track: ArrangeTrack;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  onClose: () => void;
  embedded?: boolean;
}

const ACCENT = '#F472B6';
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const noteName = (m: number) => `${NAMES[((Math.round(m) % 12) + 12) % 12]}${Math.floor(Math.round(m) / 12) - 1}`;
const hzMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const KEYS = Array.from({ length: 25 }, (_, i) => i);
const BLACK = new Set([1, 3, 6, 8, 10]);
const VOWELS: Vowel[] = ['a', 'e', 'i', 'o', 'u', 'y', 'm'];
const ORNAMENTS: VoxOrnament[] = ['none', 'scoop', 'fall', 'gamaka', 'shake', 'andolan'];
const STYLES: VoxStyle[] = ['legato', 'staccato', 'marcato', 'tenuto', 'accent'];
const GROUPS: VoxGroup[] = ['solo', 'small', 'choir', 'massive'];

/** One shared pool for every open VOX panel. */
let sharedPool: VoxPool | null = null;
const pool = () => (sharedPool ??= new VoxPool());

type Playing = { kind: 'preset' | 'phrase'; id: string; startedAt: number; marks: OvertoneMark[]; seconds: number } | null;

const Slider: React.FC<{ label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void; disabled?: boolean }> =
  ({ label, value, min, max, step, show, onChange, disabled }) => (
    <label className="flex flex-col gap-1" style={{ opacity: disabled ? 0.45 : 1 }}>
      <span className="flex justify-between text-[11px]" style={{ color: 'var(--on-surface-variant, rgba(255,255,255,0.7))' }}>
        <span>{label}</span><span className="font-mono" style={{ color: ACCENT }}>{show}</span>
      </span>
      <input type="range" className="pj-range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </label>
  );

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode; title?: string }> = ({ on, onClick, children, title }) => (
  <button type="button" title={title} onClick={onClick} className={`pj-chip${on ? ' pj-chip--selected' : ''}`} aria-pressed={on}>{children}</button>
);

export const VoxPanel: React.FC<Props> = ({ track, onMutate, onClose, embedded }) => {
  const patch: VoxPatch = deserializeVoxPatch(track.instrument?.patch) ?? newVoxPatch();
  const { card, phrase } = patch;
  const voice = useMemo(() => cardVoice(card), [card]);
  const playParams = useMemo(() => patchVoice(patch), [patch.presetId, card]); // eslint-disable-line react-hooks/exhaustive-deps
  const [octave, setOctave] = useState(() => Math.max(2, Math.min(5, Math.floor(hzMidi(voice.center) / 12) - 1)));
  const [recording, setRecording] = useState(false);
  const [run, setRun] = useState<number[]>([]);
  const [busy, setBusy] = useState<{ label: string; done: number; total: number } | null>(null);
  const [playing, setPlaying] = useState<Playing>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveOn, setLiveOn] = useState(true);
  const [liveKey, setLiveKey] = useState<number | null>(null);
  const liveRef = useRef<VoxLive | null>(null);
  const liveKeyRef = useRef<number | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const specRef = useRef<HTMLCanvasElement | null>(null);
  const motionRef = useRef<VoiceMotion | null>(null);
  const playingRef = useRef<Playing>(null);
  playingRef.current = playing;

  const commit = useCallback((next: VoxPatch, rename?: string) => {
    onMutate((d) => {
      const t = d.arrangement.find((x) => x.id === track.id);
      if (!t || !t.instrument) return;
      t.instrument.type = 'vox';
      t.instrument.patch = serializeVoxPatch(next);
      if (rename) { t.instrument.presetName = rename; t.name = rename; syncPadWithTrack(d, track.id); }
    });
  }, [onMutate, track.id]);

  // editing the person means singing as that person (leaves any picked gallery voice)
  const setCard = (c: Partial<VoxCard>) => {
    liveBus.emit({ kind: 'param', instrument: 'vox', trackId: track.id, at: liveNow(), paramId: 0 });
    const nc = { ...card, ...c };
    // group size and core keep a picked gallery voice; anything about the body replaces it
    const keep = Object.keys(c).every((k) => k === 'group' || k === 'core');
    const name = `VOX · ${FACH_LABEL[nc.fach]}${nc.group === 'solo' ? '' : ` · ${GROUP_SIZE[nc.group]}`}`;
    commit({ ...patch, card: nc, presetId: keep ? patch.presetId : undefined, name: keep ? patch.name : name }, keep ? undefined : name);
  };
  const setPhrase = (p: Partial<VoxPhrase>) => commit({ ...patch, phrase: { ...phrase, ...p } });

  // ── audio ──
  const ensureCtx = () => {
    if (!ctxRef.current) {
      // the voice is computed at 44.1 kHz; a context at the same rate plays it (and the live
      // worklet) with no resampling
      let ctx: AudioContext;
      try { ctx = new AudioContext({ sampleRate: VOICE_SR }); } catch { ctx = new AudioContext(); }
      const an = ctx.createAnalyser();
      an.fftSize = 4096; an.smoothingTimeConstant = 0.55; an.minDecibels = -100; an.maxDecibels = -10;
      an.connect(ctx.destination);
      ctxRef.current = ctx; analyserRef.current = an;
    }
    void ctxRef.current.resume();
    return ctxRef.current;
  };
  const stop = useCallback(() => {
    try { srcRef.current?.stop(); } catch { /* already stopped */ }
    srcRef.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => () => { stop(); liveRef.current?.dispose(); liveRef.current = null; void ctxRef.current?.close(); }, [stop]);

  // ── live voice: the physical core in the audio thread, played from the keys ──
  // keyed on content: the patch is re-read from the doc each render, and rebuilding the singers
  // mid-note would cut the live voice off
  const singerKey = JSON.stringify([patch.presetId, card, phrase.vibrato, phrase.accent, phrase.tradition]);
  const singers = useMemo(() => liveSingers(patch), [singerKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const ensureLive = async (): Promise<VoxLive | null> => {
    if (liveRef.current) return liveRef.current;
    const ctx = ensureCtx();
    try {
      const lv = await VoxLive.create(ctx, analyserRef.current!);
      lv.configure(singers, phrase.ornament, phrase.style);
      liveRef.current = lv;
      return lv;
    } catch (e) { setError(`Live voice unavailable: ${String(e)}`); setLiveOn(false); return null; }
  };
  useEffect(() => { liveRef.current?.configure(singers, phrase.ornament, phrase.style); }, [singers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { liveRef.current?.setStyle(phrase.ornament, phrase.style); }, [phrase.ornament, phrase.style]);
  const liveDown = (m: number) => {
    if (recording) setRun((x) => [...x, m].slice(-32));
    stop();
    liveKeyRef.current = m; setLiveKey(m);
    liveBus.emit({ kind: 'param', instrument: 'vox', trackId: track.id, at: liveNow(), paramId: 1 });
    // the first press loads the worklet: sing only if the key is still down when it is ready
    void ensureLive().then((lv) => { if (liveKeyRef.current === m) lv?.noteOn((m - 60) * 100, 0.8, phrase.vowel); });
  };
  const liveUp = useCallback(() => {
    if (liveKeyRef.current === null) return;
    liveKeyRef.current = null; setLiveKey(null);
    liveRef.current?.noteOff();
  }, []);
  useEffect(() => {
    window.addEventListener('pointerup', liveUp);
    window.addEventListener('pointercancel', liveUp);
    return () => { window.removeEventListener('pointerup', liveUp); window.removeEventListener('pointercancel', liveUp); };
  }, [liveUp]);

  const playRender = async (r: VoxRender, kind: 'preset' | 'phrase', id: string, label: string, marks: OvertoneMark[]) => {
    const ctx = ensureCtx();
    setError(null);
    setBusy({ label, done: 0, total: r.jobs.length });
    const rendering = pool().render(r.jobs, r.seconds, (done, total) => setBusy({ label, done, total }));
    // the body view follows the lead singer
    const motion = r.jobs.length ? pool().motion(r.jobs[0], r.seconds).catch(() => null) : Promise.resolve(null);
    const [out, mo] = await Promise.all([rendering, motion]);
    setBusy(null);
    if (!out) return; // superseded by a newer render
    stop();
    const buf = ctx.createBuffer(2, out[0].length, VOICE_SR);
    buf.copyToChannel(out[0], 0); buf.copyToChannel(out[1], 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(analyserRef.current!);
    src.onended = () => { if (srcRef.current === src) { srcRef.current = null; setPlaying(null); } };
    motionRef.current = mo;
    src.start();
    srcRef.current = src;
    setPlaying({ kind, id, startedAt: ctx.currentTime, marks, seconds: r.seconds });
  };

  const audition = (id: string) => {
    if (playing?.kind === 'preset' && playing.id === id) { stop(); return; }
    const p = VOX_GALLERY.find((x) => x.id === id);
    if (!p) return;
    const marks = overtoneMarks(p.notes(), p.params);
    void playRender(presetRender(p, card.core), 'preset', id, `${p.name} · ${galleryVoices(p)} voice${galleryVoices(p) > 1 ? 's' : ''}`, marks).catch((e) => { setBusy(null); setError(String(e)); });
  };
  const usePreset = (id: string) => {
    const p = VOX_GALLERY.find((x) => x.id === id);
    if (!p) return;
    liveBus.emit({ kind: 'preset', instrument: 'vox', trackId: track.id, at: liveNow(), presetId: p.id, presetName: p.name });
    commit({ ...patch, presetId: p.id, name: p.name }, p.name);
  };
  const sing = (notes: number[], label: string) => {
    if (!notes.length) return;
    const r = phraseRender(patch, notes);
    void playRender(r, 'phrase', 'phrase', label, []).catch((e) => { setBusy(null); setError(String(e)); });
  };
  const singLine = () => {
    if (playing?.id === 'line') { stop(); return; }
    const r = lineRender(patch);
    const line = languageLine(patch);
    if (!r || !line) return;
    void playRender(r, 'phrase', 'line', `${ACCENT_BY_ID[line.id]?.name ?? line.id} line · ${GROUP_LABEL[card.group]}`, []).catch((e) => { setBusy(null); setError(String(e)); });
  };
  const pressKey = (m: number) => {
    if (recording) setRun((x) => [...x, m].slice(-32));
    sing([m], `${noteName(m)} · ${GROUP_LABEL[card.group]}`);
  };

  // ── throat view: the tube for the vowel, and the live spectrum with its resonances ──
  // while a gallery voice auditions, the view follows that voice (its body and its vowel)
  const auditioned = playing?.kind === 'preset' ? VOX_GALLERY.find((p) => p.id === playing.id) : undefined;
  const viewParams = useMemo(() => (auditioned ? (auditioned.ensemble ? auditioned.ensemble()[0].params : auditioned.params) : playParams), [auditioned, playParams]);
  const viewVowel: Vowel = (auditioned?.params.vowel as Vowel | undefined) ?? phrase.vowel;
  const shape = useMemo(() => {
    try { return throatShape(viewVowel, viewParams); } catch { return null; }
  }, [viewVowel, viewParams]);
  const formants = useMemo(() => formantTargets(viewVowel, viewParams), [viewVowel, viewParams]);

  // the body view reads the playback clock and the lead singer's motion every frame
  const bodyClock = useMemo<BodyClock>(() => ({
    live: () => { const lv = liveRef.current; return lv && lv.sounding && lv.frame && !playingRef.current ? lv.frame : null; },
    time: () => { const pl = playingRef.current, ctx = ctxRef.current; return pl && ctx ? ctx.currentTime - pl.startedAt : null; },
    motion: () => (playingRef.current ? motionRef.current : null),
  }), []);

  useEffect(() => {
    const cv = specRef.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const W = cv.width, H = cv.height, fMax = 5500;
    const xOf = (hz: number) => (hz / fMax) * W;
    let raf = 0;
    const data = new Float32Array(2048);
    const draw = () => {
      g.clearRect(0, 0, W, H);
      g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1;
      for (let k = 1; k <= 5; k++) { g.beginPath(); g.moveTo(xOf(k * 1000), 0); g.lineTo(xOf(k * 1000), H); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = '9px system-ui';
      for (let k = 1; k <= 5; k++) g.fillText(`${k}k`, xOf(k * 1000) + 2, H - 3);
      const an = analyserRef.current, ctx = ctxRef.current, pl = playingRef.current;
      if (an && ctx && pl) {
        an.getFloatFrequencyData(data);
        const binHz = ctx.sampleRate / an.fftSize;
        g.beginPath();
        for (let b = 1; b * binHz < fMax && b < data.length; b++) {
          const y = H - ((Math.max(-100, data[b]) + 100) / 90) * (H - 10);
          if (b === 1) g.moveTo(xOf(b * binHz), y); else g.lineTo(xOf(b * binHz), y);
        }
        g.strokeStyle = 'rgba(0,218,243,0.9)'; g.lineWidth = 1.2; g.stroke();
      }
      // this body's resonances for the vowel
      formants.forEach((f, k) => {
        if (f > fMax) return;
        g.strokeStyle = 'rgba(208,188,255,0.75)'; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(xOf(f), 14); g.lineTo(xOf(f), H - 12); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#D0BCFF'; g.fillText(`F${k + 1}`, xOf(f) + 2, 11);
      });
      // overtone singing: the second pitch, the whistle at harmonic h
      if (pl && ctx && pl.marks.length) {
        const t = ctx.currentTime - pl.startedAt;
        const m = pl.marks.find((x) => t >= x.t0 && t <= x.t1);
        if (m && m.hz < fMax) {
          g.strokeStyle = '#FF8C00'; g.lineWidth = 2;
          g.beginPath(); g.moveTo(xOf(m.hz), 18); g.lineTo(xOf(m.hz), H - 12); g.stroke();
          g.fillStyle = '#FF8C00'; g.font = 'bold 10px system-ui';
          g.fillText(`whistle h${m.h} · ${Math.round(m.hz)} Hz · ${noteName(hzMidi(m.hz))}`, Math.min(W - 150, xOf(m.hz) + 4), 26);
        }
      }
      if (pl) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [formants, playing]);

  const fachs: Fach[] = card.female ? FEMALE_FACH : MALE_FACH;
  const presetPicked = patch.presetId ? VOX_GALLERY.find((p) => p.id === patch.presetId) : undefined;
  const loM = hzMidi(voice.lo), hiM = hzMidi(voice.hi);

  const body = (
    <div className="flex flex-col gap-3 p-4 text-white overflow-y-auto h-full" style={{ background: 'var(--bg-color, #020202)' }}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="pj-eyebrow" style={{ color: ACCENT }}>VOX · physical-model voice</p>
          <h2 className="text-lg font-black">{patch.name}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <Chip on={card.core === 'formant'} onClick={() => setCard({ core: 'formant' })} title="The formant core: tuned and settled">Formant core</Chip>
          <Chip on={card.core === 'physical'} onClick={() => setCard({ core: 'physical' })} title="Folds, air and a waveguide throat (new, set 5)">Physical core</Chip>
          {!embedded && <button onClick={onClose} aria-label="Close" className="pj-btn pj-btn--ghost pj-btn--sm pj-btn--icon"><X size={16} /></button>}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {/* ── singer card ── */}
        <section className="pj-surface p-3 flex flex-col gap-2.5" aria-label="Singer">
          <div className="flex items-center justify-between">
            <span className="pj-eyebrow">The singer</span>
            <div className="flex gap-1">
              <Chip on={card.female} onClick={() => setCard(setCardSex(card, true))}>Woman</Chip>
              <Chip on={!card.female} onClick={() => setCard(setCardSex(card, false))}>Man</Chip>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {fachs.map((f) => (
              <Chip key={f} on={card.fach === f} onClick={() => setCard({ fach: f, heightCm: f === 'treble' || card.fach === 'treble' ? defaultHeight(card.female, f) : card.heightCm, age: f === 'treble' ? 10 : card.fach === 'treble' ? 30 : card.age })}>{FACH_LABEL[f]}</Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            <Slider label="Age" value={card.age} min={card.fach === 'treble' ? 7 : 16} max={card.fach === 'treble' ? 12 : 90} step={1} show={`${card.age} yrs`} onChange={(v) => setCard({ age: v })} />
            <Slider label="Height" value={card.heightCm} min={card.fach === 'treble' ? 115 : 145} max={card.fach === 'treble' ? 160 : 205} step={1} show={`${card.heightCm} cm`} onChange={(v) => setCard({ heightCm: v })} />
            <Slider label="Lungs (vital capacity)" value={card.lungsL > 0 ? card.lungsL : voice.vitalCapacityL} min={1.2} max={7} step={0.1}
              show={card.lungsL > 0 ? `${card.lungsL.toFixed(1)} L` : `${voice.vitalCapacityL.toFixed(1)} L · auto`} onChange={(v) => setCard({ lungsL: v })} />
            <Slider label="Breath support" value={card.support} min={0} max={1} step={0.01} show={`${Math.round(card.support * 100)}%`} onChange={(v) => setCard({ support: v })} />
            <Slider label="Training" value={card.training} min={0} max={1} step={0.01} show={card.training < 0.3 ? 'untrained' : card.training < 0.7 ? 'amateur' : 'professional'} onChange={(v) => setCard({ training: v })} />
            <div className="flex flex-col gap-1 text-[11px]" style={{ color: 'var(--on-surface-variant, rgba(255,255,255,0.7))' }}>
              <span>Body readout</span>
              <span className="font-mono text-white/85">{noteName(loM)}–{noteName(hiM)} · throat {voice.vtlCm.toFixed(1)} cm</span>
              {card.lungsL > 0 && <button type="button" className="pj-btn pj-btn--ghost pj-btn--xs self-start" onClick={() => setCard({ lungsL: 0 })}>Lungs: auto</button>}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className="pj-eyebrow">How many sing</span>
            <div className="flex flex-wrap gap-1">
              {GROUPS.map((gk) => <Chip key={gk} on={card.group === gk} onClick={() => setCard({ group: gk })}>{GROUP_LABEL[gk]}</Chip>)}
            </div>
          </div>
          {presetPicked && (
            <div className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[11px]" style={{ background: 'var(--pj-orange-soft)', color: 'var(--pj-orange)' }}>
              <span>Playing with the “{presetPicked.name}” voice</span>
              <button type="button" className="pj-btn pj-btn--ghost pj-btn--xs" onClick={() => commit({ ...patch, presetId: undefined, name: `VOX · ${FACH_LABEL[card.fach]}` }, `VOX · ${FACH_LABEL[card.fach]}`)}>Use my singer</button>
            </div>
          )}
        </section>

        {/* ── throat / tract view ── */}
        <section className="pj-surface p-3 flex flex-col gap-2" aria-label="Throat and spectrum">
          <div className="flex items-center justify-between">
            <span className="pj-eyebrow">Body · throat · resonances</span>
            <span className="text-[10px] text-white/45">{formants.slice(0, 3).map((f, k) => `F${k + 1} ${Math.round(f)}`).join(' · ')}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] items-start">
            <VoxBodyView clock={bodyClock} restAreas={shape?.areas ?? null} restPosture={shape?.posture ?? null} lengthCm={shape?.lengthCm ?? voice.vtlCm} female={card.female}
              training={card.training} restHz={voice.center} accent={ACCENT}
              label={auditioned ? (galleryVoices(auditioned) > 1 ? 'lead singer' : auditioned.name) : card.group !== 'solo' ? 'lead singer' : undefined} />
            <div className="flex flex-col gap-2">
              <canvas ref={specRef} width={420} height={220} className="w-full h-[220px] rounded-lg" style={{ background: 'rgba(0,0,0,0.45)' }} />
              <div className="flex flex-wrap gap-1 items-center">
                <span className="text-[10px] text-white/45 mr-1">Vowel</span>
                {VOWELS.map((v) => <Chip key={v} on={phrase.vowel === v} onClick={() => { liveRef.current?.setVowel(v); setPhrase({ vowel: v }); }}>{VOWEL_LABEL[v] ?? v}</Chip>)}
              </div>
              <p className="text-[10.5px] text-white/45 leading-snug">The body is drawn from the same tube the voice sings through: the tongue, jaw and lips move because the engine's throat moves. The larynx rises with pitch, the velum drops for nasals, and the lungs empty as the note uses the air.</p>
            </div>
          </div>
        </section>
      </div>

      {/* ── preset gallery ── */}
      <section className="pj-surface p-3 flex flex-col gap-2" aria-label="Presets">
        <div className="flex items-center justify-between">
          <span className="pj-eyebrow">Voices and groups</span>
          <span className="text-[10px] text-white/45">Audition plays the opening ten seconds · {card.core === 'physical' ? 'physical core' : 'formant core'}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {VOX_GALLERY.map((p) => {
            const n = galleryVoices(p);
            const on = playing?.kind === 'preset' && playing.id === p.id;
            const picked = patch.presetId === p.id;
            return (
              <div key={p.id} className="pj-surface pj-surface--2 p-2.5 flex flex-col gap-1.5" style={picked ? { borderColor: 'var(--pj-orange)' } : undefined}>
                <div className="flex items-start justify-between gap-1">
                  <span className="text-[12px] font-semibold leading-tight">{p.name}</span>
                  {n > 1 && <span className="pj-chip pj-chip--brand" style={{ height: 18, fontSize: 10 }}>{n}</span>}
                </div>
                <p className="text-[10.5px] text-white/50 leading-snug line-clamp-2" title={p.blurb}>{p.blurb}</p>
                <div className="flex gap-1 mt-auto">
                  <button type="button" className={`pj-btn pj-btn--xs ${on ? 'pj-btn--accent' : 'pj-btn--secondary'}`} onClick={() => audition(p.id)} aria-label={`Audition ${p.name}`}>
                    {on ? <Square size={11} /> : <Play size={11} />}{on ? 'Stop' : 'Audition'}
                  </button>
                  <button type="button" className={`pj-btn pj-btn--xs ${picked ? 'pj-btn--success' : 'pj-btn--ghost'}`} onClick={() => usePreset(p.id)}>{picked ? 'In use' : 'Use'}</button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── phrase controls ── */}
      <section className="pj-surface p-3 grid gap-3 md:grid-cols-[1fr_1.4fr]" aria-label="Phrase">
        <div className="flex flex-col gap-2">
          <span className="pj-eyebrow">The phrase</span>
          <Slider label="Breath length" value={phrase.breathS} min={0.5} max={8} step={0.1} show={`${phrase.breathS.toFixed(1)} s`} onChange={(v) => setPhrase({ breathS: v })} />
          <Slider label="Vibrato" value={phrase.vibrato} min={0} max={2} step={0.05} show={phrase.vibrato === 0 ? 'straight tone' : `${Math.round(phrase.vibrato * 100)}%`} onChange={(v) => setPhrase({ vibrato: v })} />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] text-white/45 w-20">Ornament</span>
            {ORNAMENTS.map((o) => <Chip key={o} on={phrase.ornament === o} onClick={() => setPhrase({ ornament: o })}>{ORNAMENT_LABEL[o]}</Chip>)}
          </div>
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] text-white/45 w-20">Articulation</span>
            {STYLES.map((s) => <Chip key={s} on={phrase.style === s} onClick={() => setPhrase({ style: s })}>{STYLE_LABEL[s]}</Chip>)}
          </div>
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] text-white/45 w-20">Language</span>
            {ACCENTS.map((a) => <Chip key={a.id} on={(phrase.accent ?? 'neutral') === a.id} onClick={() => setPhrase({ accent: a.id === 'neutral' ? undefined : a.id })}>{a.name}</Chip>)}
          </div>
          {(() => {
            const a = ACCENT_BY_ID[phrase.accent ?? 'neutral'];
            if (!a) return null;
            const line = languageLine(patch);
            const lineOn = playing?.id === 'line';
            return (
              <>
                <p className="text-[10px] text-white/55 leading-snug">
                  {a.blurb}{a.tradition ? ` Often sung as ${a.tradition.label.toLowerCase()}.` : ''}
                  {a.id !== 'neutral' ? ' Held notes take the vowel colour; the full accent (consonants too) applies to sung words.' : ''}
                </p>
                {(a.tradition || line) && (
                  <div className="flex flex-wrap gap-1.5 items-center">
                    {a.tradition && (
                      <Chip on={!!phrase.tradition} onClick={() => setPhrase({ tradition: !phrase.tradition })}
                        title={`Sing the way ${a.tradition.label.toLowerCase()} singers do: their breath, vibrato, nasal colour, glides and ornaments. The body stays this singer's.`}>
                        Sing it as {a.tradition.label}
                      </Chip>
                    )}
                    {line && (
                      <button type="button" className={`pj-btn pj-btn--xs ${lineOn ? 'pj-btn--accent' : 'pj-btn--secondary'}`} onClick={singLine}
                        title={`${line.text}: sung in ${a.name}, in its own rhythm, scale and ornaments`}>
                        {lineOn ? <Square size={11} /> : <Play size={11} />}{lineOn ? 'Stop' : 'Hear the line'}
                      </button>
                    )}
                    {line && <span className="text-[10px] text-white/45 italic truncate max-w-[280px]" title={line.text}>“{line.text}”</span>}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </section>

      {/* ── play it ── */}
      <section className="pj-surface p-3 flex flex-col gap-2" aria-label="Play">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="pj-eyebrow">Sing it</span>
          <div className="flex items-center gap-1.5">
            <Chip on={liveOn} onClick={() => setLiveOn((x) => !x)} title="Live: the voice sings while you hold a key (physical core, in the audio thread). Off: each key renders a held breath.">Live</Chip>
            <button type="button" className="pj-btn pj-btn--ghost pj-btn--xs" onClick={() => setOctave((o) => Math.max(1, o - 1))}>−</button>
            <span className="text-[11px] font-mono w-7 text-center">C{octave}</span>
            <button type="button" className="pj-btn pj-btn--ghost pj-btn--xs" onClick={() => setOctave((o) => Math.min(6, o + 1))}>+</button>
            <button type="button" className={`pj-btn pj-btn--xs ${recording ? 'pj-btn--danger-quiet' : 'pj-btn--outline'}`} onClick={() => setRecording((r) => !r)} aria-pressed={recording}>
              <Circle size={10} fill={recording ? 'currentColor' : 'none'} />{recording ? 'Recording run' : 'Record a run'}
            </button>
            <button type="button" className="pj-btn pj-btn--primary pj-btn--xs" disabled={!run.length} onClick={() => sing(run, `Run of ${run.length} · ${GROUP_LABEL[card.group]}`)}>
              <Mic2 size={11} />Sing run
            </button>
            <button type="button" className="pj-btn pj-btn--ghost pj-btn--xs pj-btn--icon" aria-label="Clear run" disabled={!run.length} onClick={() => setRun([])}><Trash2 size={12} /></button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 min-h-[22px] items-center">
          {run.length === 0
            ? <span className="text-[10.5px] text-white/40">{recording ? 'Tap keys: each one joins the run, sung on one breath.' : liveOn
                ? `Hold a key to sing; slide across keys to glide.${GROUP_SIZE[card.group] > 3 ? ' Live plays the front three voices of the group; Sing run renders all of them.' : ''}`
                : 'Tap a key to hear it held for one breath. Record a run to sing a line.'}</span>
            : run.map((m, i) => <span key={i} className="pj-chip" style={{ height: 20, fontSize: 10.5 }}>{noteName(m)}</span>)}
        </div>
        <div className="flex h-20 select-none touch-none" role="group" aria-label="Keyboard">
          {KEYS.map((k) => {
            const m = (octave + 1) * 12 + k;
            const black = BLACK.has(k % 12);
            const inRange = m >= loM - 0.5 && m <= hiM + 0.5;
            return (
              <button key={k} type="button" aria-label={`Sing ${noteName(m)}`} aria-pressed={liveKey === m}
                onPointerDown={(e) => {
                  if (!liveOn) { pressKey(m); return; }
                  try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* not captured */ } // a drag slides to the next key
                  liveDown(m);
                }}
                onPointerEnter={(e) => { if (liveOn && (e.buttons & 1) && liveKeyRef.current !== null && liveKeyRef.current !== m) liveDown(m); }}
                className={black ? 'w-[3%] -mx-[1.5%] z-10 h-[62%] bg-black border border-white/20 rounded-b' : 'flex-1 border border-black/30 rounded-b flex items-end justify-center pb-1 text-[9px] text-black/50'}
                style={liveKey === m ? { background: ACCENT } : black ? undefined : { background: inRange ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.55)' }}>
                {!black && k % 12 === 0 ? noteName(m) : null}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 text-[11px] min-h-[18px]">
          {busy && (
            <>
              <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--pj-glass-2, rgba(255,255,255,0.08))' }}>
                <div className="h-full" style={{ width: `${busy.total ? (100 * busy.done) / busy.total : 0}%`, background: ACCENT, transition: 'width 120ms' }} />
              </div>
              <span className="text-white/60">Rendering {busy.label} {busy.total > 1 ? `· ${busy.done}/${busy.total} voices` : ''}</span>
            </>
          )}
          {!busy && playing && <><span className="text-white/60">Playing · {playing.seconds.toFixed(0)} s</span><button type="button" className="pj-btn pj-btn--ghost pj-btn--xs" onClick={stop}><Square size={10} />Stop</button></>}
          {!busy && !playing && <span className="text-white/40">Lighter keys are inside this singer's range ({noteName(loM)}–{noteName(hiM)}); {midiHz(hiM) > 0 ? 'outside it the voice strains or weakens, as a real one does.' : ''}</span>}
          {error && <span style={{ color: 'var(--pj-danger)' }}>{error}</span>}
        </div>
      </section>

      <InstrumentBandSeat
        instrument="vox"
        playerId="elena"
        loreId="orchestra"
        role="Session Band choir · live"
        intro="A voice is a person: the folds, the breath and the throat they were born with. Give me a singer and I will place them in the choir."
        screenText={`The learner has VOX open on "${patch.name}" (${FACH_LABEL[card.fach]}, ${card.age}, ${card.heightCm} cm, ${GROUP_LABEL[card.group]}).`}
        accent={ACCENT}
        track={track}
        presetName={patch.name}
        playStep={(_s, _v, note) => sing([60 + (note ?? 0)], 'demo')}
        collapsible
        defaultCollapsed
      />
    </div>
  );

  if (embedded) return body;
  return (
    <div className="fixed inset-y-0 right-0 z-[1200] w-full max-w-[1040px] flex flex-col border-l shadow-2xl" style={{ borderColor: 'var(--pj-border, rgba(255,255,255,0.1))' }}>{body}</div>
  );
};
