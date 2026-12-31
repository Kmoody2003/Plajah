/**
 * BeatsMobileShell — Responsive Chora Studio Shell for:
 *   1. Phone Portrait (`phone-portrait`, < 640px portrait):
 *      MEKA 16-Pad Grid, Glass Instruments (XY Morph Pad + 8 knobs + 2-oct Touch Keyboard),
 *      Step Sequencer (16-step matrix + per-step graph + All Pads lanes), Keys, Song, Mix.
 *   2. Phone Landscape (`phone-landscape`, max-height <= 520px landscape):
 *      Left vertical icon rail + sticky mini-transport + Arranger Timeline side-by-side
 *      with compact touch Mixer faders.
 *   3. Foldable Open (`foldable`, ~760px–1024px square/two-pane or Android foldable hinge):
 *      Two-pane Arranger (left) + Hinge Divider + active MEKA Pads / Steps / Glass / Mixer (right).
 *
 * Follows Plajah's two-tier Melos rule:
 *   - Chrome adapts reactively to Dark & Light themes.
 *   - Instrument slabs (pads, steps, knobs, XY glass, piano keys, mixer faders) stay matte #0A0A0D
 *     in every skin via `data-keep-dark="true"` + `.pj-dark-stage`.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Square, Circle, ChevronLeft, ChevronRight, Grid2x2, BarChart3,
  Piano, ListMusic, SlidersHorizontal, Waves, Repeat, Plus, Wifi, VolumeX, Sparkles,
} from 'lucide-react';
import type { ArrangeTrack, GrooveDoc, Pattern } from '../../../../services/melos/beats/grooveDoc';
import { GROUP_NAMES } from '../../../../services/melos/beats/grooveDoc';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { docKey, keyLabel } from '../../../../services/melos/beats/songKey';
import {
  fromUnit, instrumentMacros, soundPages, toUnit, writeInstrumentMacro,
} from '../../../../services/melos/beats/controlPages';
import { pushTrackPatch } from '../../../../services/melos/beats/presetHub';
import {
  chordLabel, chordSemis, keyLabelFor, keySemi, type PadMode,
} from '../../../../services/melos/beats/padModes';
import { groupLabel } from '../../../../services/melos/beats/kits/applyKit';
import { groupPatterns, newGroupPattern, padGroup, patternGroup } from '../../../../services/melos/beats/songSections';
import {
  computeTouchVelocity,
  type StudioLayoutMode,
} from '../../../../services/melos/wirelessStudioLink';
import type { MelosSampleRef } from '../melosSamples';
import { PitchRoll } from '../machine/PitchRoll';
import { GlassView } from '../glass/GlassView';
import type { LibraryAction } from '../LibraryMenu';
import { MixerView } from '../mixer/MixerView';
import { TimelineView } from '../timeline/TimelineView';
import {
  DARK_CHROME, GROUP_COLORS, LIGHT_CHROME, readIsLightChrome, type StudioChromePalette,
} from '../theme';

type PortraitMode = 'pads' | 'steps' | 'glass' | 'keys' | 'song' | 'mix';
type FoldRightPane = 'pads' | 'steps' | 'glass' | 'mixer';
type StepParamLane = 'velocity' | 'pitch' | 'chance' | 'gate';

const REPEAT_STEPS = [
  { label: 'Repeat Off', beats: 0 },
  { label: 'Repeat 1/8', beats: 0.5 },
  { label: 'Repeat 1/16', beats: 0.25 },
  { label: 'Repeat 1/32', beats: 0.125 },
];

const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23];
const BLACK_KEYS: Array<{ afterWhiteIdx: number; semi: number }> = [
  { afterWhiteIdx: 0, semi: 1 },
  { afterWhiteIdx: 1, semi: 3 },
  { afterWhiteIdx: 3, semi: 6 },
  { afterWhiteIdx: 4, semi: 8 },
  { afterWhiteIdx: 5, semi: 10 },
  { afterWhiteIdx: 7, semi: 13 },
  { afterWhiteIdx: 8, semi: 15 },
  { afterWhiteIdx: 10, semi: 18 },
  { afterWhiteIdx: 11, semi: 20 },
  { afterWhiteIdx: 12, semi: 22 },
];

function useChromePalette(): StudioChromePalette {
  const [light, setLight] = useState<boolean>(() => readIsLightChrome());
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setLight(readIsLightChrome());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return light ? LIGHT_CHROME : DARK_CHROME;
}

function fmtBarClock(beats: number): string {
  const b = Math.max(0, beats);
  const bar = Math.floor(b / 4) + 1;
  const beat = Math.floor(b % 4) + 1;
  const six = Math.floor((b % 1) * 4) + 1;
  return `${String(bar).padStart(3, '0')}.${beat}.${six}`;
}

export interface BeatsMobileProps {
  doc: GrooveDoc;
  pattern?: Pattern;
  selectedPad: number;
  beats: number;
  running: boolean;
  suspended: boolean;
  frame: number;
  playMode: 'pattern' | 'song';
  meters: { groups: number[]; master: number; sends: number[] };
  limiterReduction: number;
  recording: boolean;
  layoutMode?: StudioLayoutMode;
  onMutate: (fn: (d: GrooveDoc) => void, opts?: { coalesce?: string }) => void;
  onSelectPad: (i: number) => void;
  onSelectPattern?: (patternId: string) => void;
  onPlay: () => void;
  onStop: () => void;
  onToggleRecord: () => void;
  onSetPlayMode: (m: 'pattern' | 'song') => void;
  onPlayFrom: (fromBeats: number) => void;
  onBounce?: () => void;
  busy?: string | null;
  onLoadSampleFile: (padIdx: number, file: File) => void;
  melosSamples?: MelosSampleRef[];
  onLoadMelosSample?: (padIdx: number, ref: MelosSampleRef) => void;
  onOpenInstrument?: (id: string) => void;
  onAddInstrument?: (dest?: 'meka' | 'track') => void;
  /** The Glass pattern workflow's browser (same as desktop Glass). */
  onPickInstrumentForPad?: (padIdx: number) => void;
  onEditPadInstrument?: (padIdx: number) => void;
  libraryActions?: LibraryAction[];
  onOpenSoundGallery?: () => void;
  onOpenRemote?: () => void;
  remoteConnectedCount?: number;
  remoteRttMs?: number | null;
  onClose?: () => void;
  hideClose?: boolean;
  embedded?: boolean;
  headerSlot?: React.ReactNode;
  headerRef?: React.Ref<HTMLDivElement>;
}

/** Compact touch rotary knob for matte #0A0A0D instrument slabs (drag vertically). */
const TouchKnob: React.FC<{
  label: string;
  displayValue: string;
  fraction: number; // 0..1
  color: string;
  size?: number;
  onChangeUnit: (nextUnit: number) => void;
}> = ({ label, displayValue, fraction, color, size = 44, onChangeUnit }) => {
  const dragRef = useRef<{ startY: number; startFrac: number } | null>(null);
  const clamped = Math.max(0, Math.min(1, fraction));
  const deg = Math.round(clamped * 270);
  const inner = Math.max(26, size - 10);

  return (
    <div
      className="flex flex-col items-center gap-1 select-none cursor-ns-resize"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        dragRef.current = { startY: e.clientY, startFrac: clamped };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const delta = (dragRef.current.startY - e.clientY) / 110;
        onChangeUnit(Math.max(0, Math.min(1, dragRef.current.startFrac + delta)));
      }}
      onPointerUp={() => { dragRef.current = null; }}
      onPointerCancel={() => { dragRef.current = null; }}
    >
      <div
        className="rounded-full grid place-items-center"
        style={{
          width: size,
          height: size,
          background: `conic-gradient(from 225deg, ${color} 0 ${deg}deg, rgba(255,255,255,0.12) 0 270deg, transparent 0)`,
        }}
      >
        <div
          className="rounded-full grid place-items-center text-[10px] font-semibold text-white tabular-nums"
          style={{ width: inner, height: inner, background: '#17171C' }}
        >
          {displayValue}
        </div>
      </div>
      <span className="text-[11px] text-white/65 truncate max-w-full">{label}</span>
    </div>
  );
};

export const BeatsMobileShell: React.FC<BeatsMobileProps> = (p) => {
  const pal = useChromePalette();
  const layoutMode: StudioLayoutMode = p.layoutMode ?? 'phone-portrait';
  const [mode, setMode] = useState<PortraitMode>('pads');
  const [foldRight, setFoldRight] = useState<FoldRightPane>('pads');
  const [foldArrMode, setFoldArrMode] = useState<'timeline' | 'clips'>('timeline');
  const [landscapeMixerOpen, setLandscapeMixerOpen] = useState(true);
  const [landscapeCenter, setLandscapeCenter] = useState<'song' | 'pads' | 'steps' | 'glass'>('song');

  // MEKA pad performance state
  const [padMode, setPadMode] = useState<PadMode>('pads');
  const [repeatIdx, setRepeatIdx] = useState(0);
  const [knobPageIdx, setKnobPageIdx] = useState(0);
  const [lastVelocity, setLastVelocity] = useState<{ pad: number; vel: number }>({ pad: p.selectedPad, vel: 112 });
  const [stepLane, setStepLane] = useState<StepParamLane>('velocity');

  // Glass instrument performance state
  const instrumentTracks = useMemo(
    () => p.doc.arrangement.filter((t) => t.kind === 'instrument' && !t.padOwned),
    [p.doc.arrangement],
  );
  const [selectedGlassTrackId, setSelectedGlassTrackId] = useState<string | null>(
    () => instrumentTracks[0]?.id ?? null,
  );
  const activeGlassTrack: ArrangeTrack | null = useMemo(
    () => instrumentTracks.find((t) => t.id === selectedGlassTrackId) ?? instrumentTracks[0] ?? null,
    [instrumentTracks, selectedGlassTrackId],
  );
  const [glassOctave, setGlassOctave] = useState(3);
  const [glassScaleLock, setGlassScaleLock] = useState(true);
  const [glassChordsOn, setGlassChordsOn] = useState(false);
  // Glass on a phone: the pattern workflow (playlist, channel rack, piano roll) like desktop,
  // with the touch instrument (XY pad + keys) one tap away.
  const [glassSurface, setGlassSurface] = useState<'patterns' | 'play'>('patterns');
  const [morphXY, setMorphXY] = useState<{ x: number; y: number }>({ x: 0.62, y: 0.64 });
  const [heldKeys, setHeldKeys] = useState<Record<number, boolean>>({});
  const heldPadPointers = useRef<Map<number, { padIdx: number; semis?: number[] }>>(new Map());
  const heldKeyPointers = useRef<Map<number, { notes: number[]; track: ArrangeTrack | null }>>(new Map());

  const bank = Math.floor(p.selectedPad / 16);
  const basePad = bank * 16;
  const pattern = p.pattern ?? p.doc.patterns[0];
  const songKey = docKey(p.doc);
  const songKeyText = songKey ? keyLabel(songKey) : 'F minor';
  const engine = BeatsEngine.get();

  // Sync Note Repeat into BeatsEngine
  useEffect(() => {
    const rate = REPEAT_STEPS[repeatIdx].beats;
    engine.setNoteRepeat(rate > 0 ? { on: true, rateBeats: rate } : { on: false });
  }, [engine, repeatIdx]);

  // Sound control pages for the selected pad (4 knobs on phone portrait, 8 knobs on foldable)
  const pages = useMemo(() => soundPages(p.doc, p.selectedPad), [p.doc, p.selectedPad]);
  const safeKnobPage = pages[knobPageIdx % Math.max(1, pages.length)] ?? pages[0];

  const padDownHandler = useCallback((padIdx: number, e: React.PointerEvent) => {
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const pad = p.doc.kit[padIdx];
    const cellIdx = padIdx - basePad;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const yRatio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    const velCalc = computeTouchVelocity({
      yRatio,
      pressure: e.pressure,
      pointerType: e.pointerType,
      mode: 'pressure',
      curve: 'medium',
    });
    const vel = padMode === 'vel16'
      ? Math.max(8, Math.round(((cellIdx + 1) / 16) * 127))
      : velCalc.velocity;

    setLastVelocity({ pad: padIdx, vel });

    if (pad?.empty && padMode === 'pads') {
      p.onSelectPad(padIdx);
      p.onAddInstrument?.('meka');
      return;
    }

    const targetPad = padMode === 'pads' ? padIdx : p.selectedPad;
    if (padMode === 'keys' || padMode === 'chords') {
      const selPad = p.doc.kit[p.selectedPad];
      const baseNote = selPad?.source === 'instrument' ? (selPad.instrumentNote ?? 60) + (selPad.pitchSemis || 0) : null;
      const semis = padMode === 'keys'
        ? [keySemi(cellIdx, { key: songKey, scaleLock: true, octave: 0, baseNote })]
        : chordSemis(cellIdx, { key: songKey, kind: 'triad', octave: 0, baseNote });
      heldPadPointers.current.set(e.pointerId, { padIdx: targetPad, semis });
      void engine.init().then(() => {
        for (const semi of semis) engine.padDownPitched(targetPad, vel, semi, semis.length > 1);
      });
      return;
    }

    heldPadPointers.current.set(e.pointerId, { padIdx: targetPad });
    void engine.init().then(() => engine.padDown(targetPad, vel));
    if (padMode === 'pads') p.onSelectPad(padIdx);
  }, [basePad, engine, p, padMode, songKey]);

  const padUpHandler = useCallback((e: React.PointerEvent) => {
    const held = heldPadPointers.current.get(e.pointerId);
    if (!held) return;
    heldPadPointers.current.delete(e.pointerId);
    if (held.semis) {
      for (const semi of held.semis) engine.padNoteUp(held.padIdx, semi);
    } else {
      engine.padUp(held.padIdx);
    }
  }, [engine]);

  // Glass Morph XY drag drives active track macros (0=Cutoff/Pos, 3=Space/Bloom) + ModWheel
  const driveMorphXY = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / Math.max(1, r.height)));
    setMorphXY({ x: nx, y: ny });
    if (activeGlassTrack) {
      engine.setInstrumentModWheel(activeGlassTrack, ny);
      let how0: 'live' | 'reload' | null = null;
      let how3: 'live' | 'reload' | null = null;
      p.onMutate((d) => {
        how0 = writeInstrumentMacro(d, activeGlassTrack.id, 0, nx);
        how3 = writeInstrumentMacro(d, activeGlassTrack.id, 3, ny);
      });
      if (how0 === 'live') engine.getInstrument(activeGlassTrack.id)?.setMacro(0, nx);
      if (how3 === 'live') engine.getInstrument(activeGlassTrack.id)?.setMacro(3, ny);
      if (how0 === 'reload' || how3 === 'reload') pushTrackPatch(activeGlassTrack.id);
    } else {
      p.onMutate((d) => {
        const pad = d.kit[p.selectedPad];
        if (!pad) return;
        if (pad.filter.type === 'off') pad.filter.type = 'lowpass';
        pad.filter.cutoff = Math.round(120 * Math.pow(18000 / 120, nx));
        const sends = [...(pad.sends ?? [0, 0])];
        sends[0] = Math.round(ny * 100) / 100;
        pad.sends = sends;
      });
    }
  }, [activeGlassTrack, engine, p]);

  // Touch Piano Keyboard (2 octaves, multi-touch safe)
  const keyDown = useCallback((midiNote: number, e: React.PointerEvent) => {
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const notes = glassChordsOn ? [midiNote, midiNote + 3, midiNote + 7] : [midiNote];
    heldKeyPointers.current.set(e.pointerId, { notes, track: activeGlassTrack });
    setHeldKeys((prev) => {
      const next = { ...prev };
      for (const n of notes) next[n] = true;
      return next;
    });
    if (activeGlassTrack) {
      void engine.init().then(() => {
        if (engine.getInstrument(activeGlassTrack.id)) {
          for (const n of notes) engine.instrumentNoteOn(activeGlassTrack, n, 104);
        } else {
          void engine.ensureInstrument(activeGlassTrack).then((inst) => {
            if (!inst) return;
            for (const n of notes) engine.instrumentNoteOn(activeGlassTrack, n, 104);
          });
        }
      });
    } else {
      void engine.init().then(() => {
        for (const n of notes) engine.padDownPitched(p.selectedPad, 104, n - 60, notes.length > 1);
      });
    }
  }, [activeGlassTrack, engine, glassChordsOn, p.selectedPad]);

  const keyUp = useCallback((e: React.PointerEvent) => {
    const held = heldKeyPointers.current.get(e.pointerId);
    if (!held) return;
    heldKeyPointers.current.delete(e.pointerId);
    setHeldKeys((prev) => {
      const next = { ...prev };
      for (const n of held.notes) delete next[n];
      return next;
    });
    if (held.track) {
      for (const n of held.notes) engine.instrumentNoteOff(held.track, n);
    } else {
      for (const n of held.notes) engine.padNoteUp(p.selectedPad, n - 60);
    }
  }, [engine, p.selectedPad]);

  const toggleStep = useCallback((stepIdx: number) => {
    if (!pattern) return;
    p.onMutate((d) => {
      const pat = d.patterns.find((x) => x.id === pattern.id);
      if (!pat) return;
      const row = (pat.steps[p.selectedPad] ??= {});
      if (row[stepIdx]) delete row[stepIdx];
      else row[stepIdx] = { v: 108 };
    });
  }, [p, pattern]);

  const editStepGraph = useCallback((stepIdx: number, frac01: number) => {
    if (!pattern) return;
    const f = Math.max(0.05, Math.min(1, frac01));
    p.onMutate((d) => {
      const pat = d.patterns.find((x) => x.id === pattern.id);
      if (!pat) return;
      const row = (pat.steps[p.selectedPad] ??= {});
      const step = (row[stepIdx] ??= { v: 100 });
      if (stepLane === 'velocity') step.v = Math.max(1, Math.min(127, Math.round(f * 127)));
      else if (stepLane === 'pitch') step.pitch = Math.round((f * 2 - 1) * 12);
      else if (stepLane === 'chance') step.p = Math.round(f * 100) / 100;
      else step.rel = Math.round(f * 100) / 100;
    });
  }, [p, pattern, stepLane]);

  // Pair / 2nd Screen pill (reused in Portrait, Landscape & Foldable headers)
  const pairPill = p.onOpenRemote ? (
    <button
      onClick={p.onOpenRemote}
      className="min-h-[34px] px-3 rounded-full text-[12px] font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
      style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
      title="Pair wireless MEKA MIDI pads or Second-Screen Companion"
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ background: (p.remoteConnectedCount ?? 0) > 0 ? pal.ok : pal.cyan }}
      />
      {(p.remoteConnectedCount ?? 0) > 0
        ? `Linked${p.remoteRttMs != null ? ` · ${Math.round(p.remoteRttMs)}ms` : ''}`
        : 'Pair / 2nd'}
    </button>
  ) : null;

  // Shared 16-Pad Matte Slab renderer (used in Portrait Pads, Landscape Pads, and Foldable right pane)
  const renderMekaPadGrid = (compact = false) => {
    const now = performance.now();
    const selPad = p.doc.kit[p.selectedPad];
    const baseNote = selPad?.source === 'instrument' ? (selPad.instrumentNote ?? 60) + (selPad.pitchSemis || 0) : null;
    return (
      <div
        data-keep-dark="true"
        className="pj-dark-stage grid grid-cols-4 gap-2 w-full"
        role="group"
        aria-label="MEKA 16-Pad Grid"
      >
        {Array.from({ length: 16 }, (_, cell) => {
          const rowFromTop = Math.floor(cell / 4);
          const col = cell % 4;
          const padIdx = basePad + (3 - rowFromTop) * 4 + col;
          const pad = p.doc.kit[padIdx];
          if (!pad) return <div key={cell} />;
          const cellIdx = padIdx - basePad;
          const lit = now - (engine.lastHit[padIdx] || 0) < 170;
          const selected = padIdx === p.selectedPad;
          const label = padMode === 'keys'
            ? keyLabelFor(keySemi(cellIdx, { key: songKey, scaleLock: true, octave: 0, baseNote }), baseNote)
            : padMode === 'chords'
              ? chordLabel(cellIdx, { key: songKey, kind: 'triad' })
              : padMode === 'vel16'
                ? `${Math.max(8, Math.round(((cellIdx + 1) / 16) * 127))}`
                : pad.empty
                  ? '+ Add'
                  : pad.name;
          return (
            <button
              key={cell}
              onPointerDown={(e) => padDownHandler(padIdx, e)}
              onPointerUp={padUpHandler}
              onPointerCancel={padUpHandler}
              className={`rounded-[18px] flex flex-col justify-between items-start p-2 text-left transition-transform active:scale-[0.97] ${compact ? 'h-[76px]' : 'aspect-square'}`}
              style={{
                touchAction: 'none',
                background: lit
                  ? 'linear-gradient(160deg, rgba(255,140,0,0.95), rgba(212,0,85,0.85))'
                  : selected
                    ? 'linear-gradient(160deg, rgba(255,140,0,0.34), #111116)'
                    : '#111116',
                border: selected || lit
                  ? '1px solid rgba(255,255,255,0.72)'
                  : pad.empty
                    ? '1px dashed rgba(255,255,255,0.14)'
                    : '1px solid rgba(255,255,255,0.12)',
                boxShadow: lit
                  ? '0 0 0 3px rgba(255,140,0,0.25), 0 10px 26px rgba(212,0,85,0.35)'
                  : 'none',
                opacity: pad.mute ? 0.42 : 1,
                color: '#fff',
              }}
            >
              <div className="w-full flex items-center justify-between">
                <span className="text-[10px] font-bold tabular-nums" style={{ color: lit ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.5)' }}>
                  {String(cellIdx + 1).padStart(2, '0')}
                </span>
                {(pad.mute || pad.solo) && (
                  <span className="text-[9px] font-bold" style={{ color: pad.solo ? '#00DAF3' : '#F59E0B' }}>
                    {pad.solo ? 'S' : 'M'}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-semibold leading-tight line-clamp-2 text-white/88">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderGlass = (compactInstrument: boolean) => (
    <div className="flex flex-col gap-2 min-h-0 flex-1 py-2">
      <div role="group" aria-label="Glass surface" className="flex self-start rounded-full p-[3px]" style={{ background: pal.g1, border: `1px solid ${pal.bd}` }}>
        {([['patterns', 'Patterns'], ['play', 'Play']] as const).map(([k, label]) => {
          const on = glassSurface === k;
          return (
            <button key={k} onClick={() => setGlassSurface(k)} aria-pressed={on}
              className="h-7 px-3.5 rounded-full text-[12px] font-semibold"
              style={on ? { background: 'rgba(0,218,243,0.16)', color: pal.cyan } : { color: pal.fg2 }}>{label}</button>
          );
        })}
      </div>
      {glassSurface === 'patterns' && pattern ? (
        <GlassView
          compact
          doc={p.doc}
          pattern={pattern}
          selectedPad={p.selectedPad}
          beats={p.beats}
          running={p.running}
          playMode={p.playMode}
          onSelectPad={p.onSelectPad}
          onMutate={p.onMutate}
          onPickPattern={(id) => p.onSelectPattern?.(id)}
          onAddInstrument={p.onAddInstrument ? () => p.onAddInstrument?.('meka') : undefined}
          onOpenInstrument={p.onOpenInstrument}
          onLoadSampleFile={p.onLoadSampleFile}
          melosSamples={p.melosSamples}
          onLoadMelosSample={p.onLoadMelosSample}
          onPickInstrumentForPad={p.onPickInstrumentForPad}
          onEditPadInstrument={p.onEditPadInstrument}
          libraryActions={p.libraryActions}
        />
      ) : renderGlassInstrument(compactInstrument)}
    </div>
  );

  // Shared Glass Instrument surface (XY Morph Pad + 8 Knobs + 2-Oct Touch Keyboard)
  const renderGlassInstrument = (compact = false) => {
    const macros = instrumentMacros(activeGlassTrack ?? undefined);
    const defaultKnobs = [
      { label: 'Cutoff', value: morphXY.x },
      { label: 'Reso', value: 0.24 },
      { label: 'Attack', value: 0.32 },
      { label: 'Space', value: morphXY.y },
      { label: 'Detune', value: 0.38 },
      { label: 'Chorus', value: 0.42 },
      { label: 'Release', value: 0.65 },
      { label: 'Drive', value: 0.12 },
    ];
    const shownKnobs = Array.from({ length: 8 }, (_, i) => macros[i] ?? defaultKnobs[i]);
    const instTitle = activeGlassTrack?.instrument?.presetName || activeGlassTrack?.name || 'Glasshouse Pad';
    const instEyebrow = activeGlassTrack?.instrument?.type
      ? `${activeGlassTrack.instrument.type.toUpperCase()} · SYNTH`
      : 'VELA · WAVETABLE';
    const baseMidi = (glassOctave + 1) * 12;

    return (
      <div className="flex flex-col gap-2.5 pb-4">
        {/* Horizontal instrument rack pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' }}>
          {instrumentTracks.map((tr) => {
            const on = tr.id === activeGlassTrack?.id;
            return (
              <button
                key={tr.id}
                onClick={() => setSelectedGlassTrackId(tr.id)}
                className="flex-none min-h-[36px] px-3 rounded-full text-[12px] flex items-center gap-1.5"
                style={{
                  background: on ? pal.g3 : pal.g1,
                  border: `1px solid ${on ? pal.bd2 : pal.bd}`,
                  color: pal.fg,
                  fontWeight: on ? 700 : 600,
                }}
              >
                <span className="w-2 h-2 rounded-[3px]" style={{ background: tr.color || '#00DAF3' }} />
                {tr.name}
              </button>
            );
          })}
          {p.onAddInstrument && (
            <button
              aria-label="Add instrument"
              onClick={() => p.onAddInstrument?.('track')}
              className="flex-none w-9 h-9 rounded-full grid place-items-center"
              style={{ border: `1px dashed ${pal.bd2}`, background: 'transparent', color: pal.fg2 }}
            >
              <Plus size={15} />
            </button>
          )}
        </div>

        {/* Instrument title + Presets / Edit pills */}
        <div className="flex items-end gap-2 px-0.5">
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
              {instEyebrow}
            </div>
            <div className="text-[22px] font-extrabold tracking-tight truncate" style={{ fontFamily: 'Outfit, sans-serif' }}>
              {instTitle}
            </div>
          </div>
          {p.onOpenSoundGallery && (
            <button
              onClick={p.onOpenSoundGallery}
              className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold"
              style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
            >
              Presets
            </button>
          )}
          {activeGlassTrack && p.onOpenInstrument && (
            <button
              onClick={() => p.onOpenInstrument?.(activeGlassTrack.id)}
              className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold"
              style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
            >
              Edit
            </button>
          )}
        </div>

        {/* Matte #0A0A0D XY Macro Glass Morph Pad */}
        <div
          data-keep-dark="true"
          onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); driveMorphXY(e); }}
          onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) driveMorphXY(e); }}
          className={`pj-dark-stage relative rounded-[24px] overflow-hidden cursor-crosshair ${compact ? 'h-[146px]' : 'h-[196px]'}`}
          style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
          aria-label="Glass XY Morph Pad"
        >
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(170px 130px at ${Math.round(morphXY.x * 100)}% ${Math.round((1 - morphXY.y) * 100)}%, rgba(0,218,243,0.38), transparent 70%), radial-gradient(200px 140px at 30% 72%, rgba(107,0,153,0.45), transparent 70%)`,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: 'linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)',
              backgroundSize: '42px 40px',
            }}
          />
          <div
            className="absolute w-[30px] h-[30px] -ml-[15px] -mt-[15px] rounded-full border-2 border-white pointer-events-none"
            style={{
              left: `${(morphXY.x * 100).toFixed(1)}%`,
              top: `${((1 - morphXY.y) * 100).toFixed(1)}%`,
              boxShadow: '0 0 0 6px rgba(0,218,243,0.22), 0 0 24px rgba(0,218,243,0.72)',
            }}
          />
          <span className="absolute left-3 top-2.5 text-[10px] font-bold tracking-[0.3em] text-white/60">MORPH</span>
          <span className="absolute right-3 bottom-2.5 text-[11px] tabular-nums text-white/65">
            X Position {Math.round(morphXY.x * 100)} · Y Bloom {Math.round(morphXY.y * 100)}
          </span>
        </div>

        {/* 8 Macro Knobs inside Matte #0A0A0D Slab */}
        <div
          data-keep-dark="true"
          className="pj-dark-stage p-2.5 rounded-[24px] grid grid-cols-4 gap-y-2.5 gap-x-1"
          style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
        >
          {shownKnobs.map((k, idx) => (
            <TouchKnob
              key={`${k.label}-${idx}`}
              label={k.label}
              displayValue={`${Math.round(k.value * 100)}%`}
              fraction={k.value}
              color="#00DAF3"
              size={compact ? 38 : 42}
              onChangeUnit={(u) => {
                if (idx === 0) setMorphXY((m) => ({ ...m, x: u }));
                if (idx === 3) setMorphXY((m) => ({ ...m, y: u }));
                if (!activeGlassTrack) return;
                let how: 'live' | 'reload' | null = null;
                p.onMutate((d) => { how = writeInstrumentMacro(d, activeGlassTrack.id, idx, u); });
                if (how === 'live') engine.getInstrument(activeGlassTrack.id)?.setMacro(idx, u);
                else if (how === 'reload') pushTrackPatch(activeGlassTrack.id);
              }}
            />
          ))}
        </div>

        {/* Octave + Scale + Chords pills */}
        <div className="flex items-center gap-1.5">
          <button
            aria-label="Octave down"
            onClick={() => setGlassOctave((o) => Math.max(1, o - 1))}
            className="w-10 h-10 rounded-full font-bold"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            −
          </button>
          <span className="text-[12px] font-bold tabular-nums px-1" style={{ color: pal.fg2 }}>
            C{glassOctave}–B{glassOctave + 1}
          </span>
          <button
            aria-label="Octave up"
            onClick={() => setGlassOctave((o) => Math.min(6, o + 1))}
            className="w-10 h-10 rounded-full font-bold"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            +
          </button>
          <span className="flex-1" />
          <button
            onClick={() => setGlassScaleLock((v) => !v)}
            className="min-h-[38px] px-3 rounded-full text-[12px] font-bold"
            style={{
              background: glassScaleLock ? 'rgba(0,218,243,0.14)' : pal.g1,
              border: `1px solid ${glassScaleLock ? 'rgba(0,218,243,0.55)' : pal.bd}`,
              color: glassScaleLock ? pal.cyan : pal.fg2,
            }}
          >
            Scale {songKeyText}
          </button>
          <button
            onClick={() => setGlassChordsOn((v) => !v)}
            className="min-h-[38px] px-3 rounded-full text-[12px] font-semibold"
            style={{
              background: glassChordsOn ? pal.g3 : pal.g1,
              border: `1px solid ${glassChordsOn ? pal.bd2 : pal.bd}`,
              color: glassChordsOn ? pal.fg : pal.fg2,
            }}
          >
            Chords
          </button>
        </div>

        {/* 2-Octave Multi-Touch Piano Keyboard inside Matte #0A0A0D Slab */}
        <div
          data-keep-dark="true"
          className="pj-dark-stage relative h-[126px] rounded-[16px] overflow-hidden"
          style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
          aria-label="Glass Touch Keyboard"
        >
          <div className="absolute inset-0 grid grid-cols-14 gap-[2px] p-[2px]" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
            {WHITE_OFFSETS.map((semi, i) => {
              const midi = baseMidi + semi;
              const isHeld = !!heldKeys[midi];
              return (
                <button
                  key={midi}
                  onPointerDown={(e) => keyDown(midi, e)}
                  onPointerUp={keyUp}
                  onPointerCancel={keyUp}
                  className="rounded-b-[8px] flex items-end justify-center pb-1.5 text-[9px] font-semibold border-0"
                  style={{
                    touchAction: 'none',
                    background: isHeld ? 'linear-gradient(180deg, #E9FBFF, #00DAF3)' : '#ECECEF',
                    color: '#3A3A44',
                  }}
                >
                  {i % 7 === 0 ? `C${glassOctave + i / 7}` : ''}
                </button>
              );
            })}
          </div>
          {BLACK_KEYS.map((bk) => {
            const midi = baseMidi + bk.semi;
            const isHeld = !!heldKeys[midi];
            const leftPct = ((bk.afterWhiteIdx + 1) * (100 / 14) - 2.3).toFixed(2);
            return (
              <button
                key={midi}
                onPointerDown={(e) => keyDown(midi, e)}
                onPointerUp={keyUp}
                onPointerCancel={keyUp}
                aria-label={`MIDI note ${midi}`}
                className="absolute top-[2px] h-[58%] rounded-b-[6px] border-0 z-10"
                style={{
                  touchAction: 'none',
                  left: `${leftPct}%`,
                  width: '4.6%',
                  background: isHeld ? '#00A7BA' : '#141418',
                }}
              />
            );
          })}
        </div>
      </div>
    );
  };

  // Shared Compact Arranger Timeline (used in Landscape + Foldable Left Pane)
  const renderCompactArranger = (compactRowH: number) => {
    const visibleTracks = p.doc.arrangement.filter((t) => !t.padOwned && !t.isFolder).slice(0, 8);
    const totalBars = 16;
    const pct = (beatsPos: number) => `${Math.max(0, Math.min(100, (beatsPos / (totalBars * 4)) * 100)).toFixed(2)}%`;
    const playPct = pct(p.beats);
    const sections = (p.doc.sectionMarkers?.length
      ? p.doc.sectionMarkers.map((m) => ({ id: m.id, n: m.title, startBeats: m.startBeats, bg: m.color }))
      : [
          { id: 's1', n: 'Intro', startBeats: 0, bg: '#6B0099' },
          { id: 's2', n: 'Verse', startBeats: 16, bg: '#6B0099' },
          { id: 's3', n: 'Pre', startBeats: 40, bg: '#6B0099' },
          { id: 's4', n: 'Chorus', startBeats: 48, bg: '#D40055' },
        ]);

    return (
      <div className="flex-1 min-h-0 flex" style={{ borderTop: `1px solid ${pal.bd}` }}>
        {/* Track headers */}
        <div className="w-[108px] flex-none overflow-y-auto" style={{ borderRight: `1px solid ${pal.bd}` }}>
          <div className="h-[30px]" style={{ borderBottom: `1px solid ${pal.bd}` }} />
          {visibleTracks.map((tr) => (
            <div
              key={tr.id}
              className="px-2 flex flex-col justify-center gap-1 box-border"
              style={{ height: compactRowH, borderBottom: `1px solid ${pal.bd}`, background: tr.armed ? pal.g3 : 'transparent' }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: tr.color || '#FF8C00' }} />
                <span className="text-[11px] font-semibold truncate">{tr.name}</span>
              </div>
              {compactRowH >= 56 && (
                <div className="flex gap-1">
                  <button
                    onClick={() => p.onMutate((d) => { const x = d.arrangement.find((t) => t.id === tr.id); if (x) x.mute = !x.mute; })}
                    className="w-5 h-[18px] rounded-[6px] text-[9px] font-bold border-0"
                    style={{ background: tr.mute ? '#F59E0B' : pal.g3, color: tr.mute ? '#140800' : pal.fg2 }}
                  >
                    M
                  </button>
                  <button
                    onClick={() => p.onMutate((d) => { const x = d.arrangement.find((t) => t.id === tr.id); if (x) x.solo = !x.solo; })}
                    className="w-5 h-[18px] rounded-[6px] text-[9px] font-bold border-0"
                    style={{ background: tr.solo ? '#00DAF3' : pal.g3, color: tr.solo ? '#051518' : pal.fg2 }}
                  >
                    S
                  </button>
                  {tr.kind === 'instrument' && (
                    <button
                      onClick={() => p.onMutate((d) => { for (const x of d.arrangement) if (x.kind === 'instrument') x.armed = x.id === tr.id; })}
                      className="w-5 h-[18px] rounded-[6px] text-[9px] font-bold border-0"
                      style={{ background: tr.armed ? '#EF4444' : pal.g3, color: tr.armed ? '#fff' : pal.fg2 }}
                    >
                      R
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Lanes + Ruler + Clips + Playhead */}
        <div
          className="flex-1 min-w-0 relative overflow-y-auto cursor-pointer"
          style={{ background: pal.lane }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            p.onPlayFrom(Math.floor(frac * totalBars) * 4);
          }}
        >
          {/* Ruler / Sections */}
          <div className="h-[30px] relative box-border" style={{ borderBottom: `1px solid ${pal.bd}` }}>
            {sections.map((s) => (
              <span
                key={s.id}
                className="absolute top-1.5 h-[18px] px-2 rounded-full text-[10px] font-bold text-white leading-[18px]"
                style={{ left: pct(s.startBeats), background: s.bg }}
              >
                {s.n}
              </span>
            ))}
          </div>

          {visibleTracks.map((tr, i) => (
            <div
              key={tr.id}
              className="relative box-border"
              style={{
                height: compactRowH,
                borderBottom: `1px solid ${pal.bd}`,
                background: i % 2 === 1 ? pal.lane2 : 'transparent',
              }}
            >
              {tr.clips.map((c) => {
                const col = c.color || tr.color || '#FF8C00';
                return (
                  <div
                    key={c.id}
                    className="absolute top-1.5 bottom-1.5 rounded-[10px] px-2 py-0.5 text-[10px] font-semibold text-white truncate"
                    style={{
                      left: pct(c.startBeats),
                      width: pct(c.lengthBeats),
                      background: `linear-gradient(180deg, ${col}cc, ${col}55)`,
                      border: `1px solid ${col}`,
                    }}
                  >
                    {c.name || tr.name}
                  </div>
                );
              })}
            </div>
          ))}

          {/* Live Cyan Playhead */}
          <div
            className="absolute top-0 bottom-0 w-[2px] pointer-events-none"
            style={{ left: playPct, background: '#00DAF3', boxShadow: '0 0 10px rgba(0,218,243,0.75)' }}
          />
        </div>
      </div>
    );
  };

  // Shared Compact Mixer Strips (used in Landscape right aside)
  const renderCompactMixerStrips = () => {
    const strips = [
      ...p.doc.mixer.groups.slice(0, 4).map((g, i) => ({
        id: `group:${i}`,
        label: p.doc.groupMeta?.[i]?.name || GROUP_NAMES[i],
        gainDb: g.gainDb,
        mute: !!g.mute,
        solo: !!g.solo,
        level: p.meters.groups[i] ?? 0,
        isMaster: false,
        groupIdx: i,
      })),
      {
        id: 'master',
        label: 'Master',
        gainDb: p.doc.mixer.master.gainDb,
        mute: false,
        solo: false,
        level: p.meters.master ?? 0,
        isMaster: true,
        groupIdx: -1,
      },
    ];

    return (
      <div data-keep-dark="true" className="pj-dark-stage flex-1 grid grid-cols-5 gap-1.5 min-h-0">
        {strips.map((st) => {
          const norm = Math.max(0, Math.min(1, (st.gainDb + 48) / 54));
          const lvl = Math.round(Math.max(0, Math.min(1, st.level)) * 100);
          const onDragFader = (e: React.PointerEvent<HTMLDivElement>) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(1, rect.height)));
            const db = Math.round((-48 + frac * 54) * 10) / 10;
            p.onMutate((d) => {
              if (st.isMaster) d.mixer.master.gainDb = db;
              else if (d.mixer.groups[st.groupIdx]) d.mixer.groups[st.groupIdx].gainDb = db;
            });
          };
          return (
            <div
              key={st.id}
              className="rounded-[16px] py-2 flex flex-col items-center gap-1.5"
              style={{
                background: '#0A0A0D',
                border: `1px solid ${st.solo ? 'rgba(0,218,243,0.6)' : 'rgba(255,255,255,0.12)'}`,
              }}
            >
              <div
                onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onDragFader(e); }}
                onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) onDragFader(e); }}
                className="flex-1 w-full relative flex justify-center gap-1 cursor-ns-resize"
                style={{ touchAction: 'none' }}
              >
                <div className="w-[5px] rounded-full bg-white/10 relative overflow-hidden">
                  <div
                    className="absolute left-0 right-0 bottom-0"
                    style={{
                      height: `${st.mute ? 0 : lvl}%`,
                      background: 'linear-gradient(0deg, #06D6A0, #06D6A0 70%, #FF8C00)',
                    }}
                  />
                </div>
                <div className="w-[5px] rounded-full bg-white/10" />
                <div
                  className="absolute left-1/2 -translate-x-1/2 w-6 h-3 rounded-[5px] bg-[#E9E9EE] shadow-md pointer-events-none"
                  style={{ bottom: `${Math.round(norm * 80)}%` }}
                />
              </div>
              {!st.isMaster ? (
                <div className="flex gap-1">
                  <button
                    onClick={() => p.onMutate((d) => { const g = d.mixer.groups[st.groupIdx]; if (g) g.mute = !g.mute; })}
                    className="w-4 h-4 rounded-[5px] text-[8px] font-bold border-0 grid place-items-center"
                    style={{ background: st.mute ? '#F59E0B' : 'rgba(255,255,255,0.1)', color: st.mute ? '#140800' : '#fff' }}
                  >
                    M
                  </button>
                  <button
                    onClick={() => p.onMutate((d) => { const g = d.mixer.groups[st.groupIdx]; if (g) g.solo = !g.solo; })}
                    className="w-4 h-4 rounded-[5px] text-[8px] font-bold border-0 grid place-items-center"
                    style={{ background: st.solo ? '#00DAF3' : 'rgba(255,255,255,0.1)', color: st.solo ? '#051518' : 'rgba(255,255,255,0.75)' }}
                  >
                    S
                  </button>
                </div>
              ) : (
                <span className="text-[8px] font-bold text-[#06D6A0]">OUT</span>
              )}
              <span className="text-[9px] font-semibold text-white/75 truncate max-w-[36px]">{st.label}</span>
            </div>
          );
        })}
      </div>
    );
  };

  // ── LAYOUT A: PHONE LANDSCAPE (Landscape.dc.html / LandscapeLight.dc.html) ──
  if (layoutMode === 'phone-landscape') {
    const loopOn = !!p.doc.loop?.on;
    return (
      <div
        className={`${p.embedded ? 'absolute inset-0' : 'fixed inset-0 z-[100]'} flex overflow-hidden select-none`}
        style={{ background: pal.bg, color: pal.fg, fontFamily: 'Inter, system-ui, sans-serif' }}
      >
        {/* Left slim mode rail */}
        <nav
          aria-label="Studio modes"
          className="w-[64px] flex-none flex flex-col items-center gap-1.5 py-2.5 pl-1"
          style={{ borderRight: `1px solid ${pal.bd}`, background: pal.g1 }}
        >
          {!p.hideClose && (
            <button
              onClick={p.onClose}
              aria-label="Back to Plajah"
              className="w-11 h-11 rounded-full grid place-items-center mb-1"
              style={{ border: `1px solid ${pal.bd}`, color: pal.fg2, background: 'transparent' }}
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {([
            { id: 'pads', label: 'Pads', icon: <Grid2x2 size={19} /> },
            { id: 'steps', label: 'Steps', icon: <BarChart3 size={19} /> },
            { id: 'glass', label: 'Glass', icon: <Waves size={19} /> },
            { id: 'song', label: 'Song', icon: <ListMusic size={19} /> },
          ] as const).map((item) => {
            const active = landscapeCenter === item.id;
            return (
              <button
                key={item.id}
                aria-label={item.label}
                onClick={() => setLandscapeCenter(item.id)}
                className="w-11 h-11 rounded-full grid place-items-center border-0"
                style={{
                  color: active ? pal.cyan : pal.fg3,
                  background: active ? pal.g3 : 'transparent',
                }}
              >
                {item.icon}
              </button>
            );
          })}
          <span className="flex-1" />
          <button
            aria-label="Toggle compact mixer"
            onClick={() => setLandscapeMixerOpen((v) => !v)}
            className="w-11 h-11 rounded-full grid place-items-center"
            style={{
              color: landscapeMixerOpen ? pal.cyan : pal.fg2,
              border: `1px solid ${landscapeMixerOpen ? pal.cyan : pal.bd2}`,
              background: landscapeMixerOpen ? 'rgba(0,218,243,0.12)' : 'transparent',
            }}
          >
            <SlidersHorizontal size={18} />
          </button>
        </nav>

        {/* Center column: Sticky Mini-Transport + Arranger / Active Instrument */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div
            ref={p.headerRef}
            className="h-[50px] flex-none flex items-center gap-2 px-3"
            style={{ borderBottom: `1px solid ${pal.bd}` }}
          >
            <button
              aria-label={p.running ? 'Stop' : 'Play'}
              onClick={p.running ? p.onStop : p.onPlay}
              className="w-[46px] h-[38px] rounded-full grid place-items-center border-0 shrink-0"
              style={{ background: '#FF8C00', color: '#140800' }}
            >
              {p.running ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            </button>
            <button
              aria-label="Record"
              onClick={p.onToggleRecord}
              className="w-[38px] h-[38px] rounded-full grid place-items-center shrink-0"
              style={{
                background: p.recording ? 'rgba(239,68,68,0.18)' : pal.g1,
                border: `1px solid ${p.recording ? '#EF4444' : pal.bd2}`,
                color: '#EF4444',
              }}
            >
              <Circle size={12} fill="currentColor" />
            </button>
            <button
              aria-label="Loop"
              onClick={() => p.onMutate((d) => { const prev = d.loop ?? { on: false, startBeats: 0, endBeats: 16 }; d.loop = { ...prev, on: !prev.on }; })}
              className="w-[38px] h-[38px] rounded-full grid place-items-center shrink-0"
              style={{
                background: loopOn ? 'rgba(0,218,243,0.14)' : pal.g1,
                border: `1px solid ${loopOn ? 'rgba(0,218,243,0.55)' : pal.bd}`,
                color: loopOn ? pal.cyan : pal.fg2,
              }}
            >
              <Repeat size={14} />
            </button>
            <span className="text-[16px] font-bold tabular-nums ml-1">{fmtBarClock(p.beats)}</span>
            <span className="text-[12px] hidden sm:inline truncate" style={{ color: pal.fg3 }}>
              {Math.round(p.doc.bpm)} BPM · 4/4 · {songKeyText}
            </span>
            <span className="flex-1" />
            {pairPill}
            <span className="text-[13px] font-extrabold truncate max-w-[110px]" style={{ fontFamily: 'Outfit, sans-serif' }}>
              {p.doc.name || 'Night Drive'}
            </span>
            {p.onBounce && (
              <button
                onClick={p.onBounce}
                disabled={!!p.busy}
                className="h-[36px] px-3.5 rounded-full text-[12px] font-bold text-white border-0 shrink-0 disabled:opacity-50"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  background: 'linear-gradient(135deg, #6B0099, #D40055)',
                  boxShadow: '0 6px 22px rgba(212,0,85,0.34)',
                }}
              >
                {p.busy ? 'Rendering…' : 'Bounce'}
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {landscapeCenter === 'song' && renderCompactArranger(44)}
            {landscapeCenter === 'pads' && (
              <div className="flex-1 overflow-y-auto p-3 max-w-[520px] mx-auto w-full">
                {renderMekaPadGrid(true)}
              </div>
            )}
            {landscapeCenter === 'steps' && pattern && (
              <div className="flex-1 overflow-y-auto p-3">
                <div data-keep-dark="true" className="pj-dark-stage p-2.5 rounded-[20px] bg-[#0A0A0D] border border-white/12 grid grid-cols-8 gap-1.5">
                  {Array.from({ length: 16 }, (_, i) => {
                    const step = pattern.steps[p.selectedPad]?.[i];
                    return (
                      <button
                        key={i}
                        onClick={() => toggleStep(i)}
                        className="h-11 rounded-xl text-[11px] font-semibold text-white/75"
                        style={{
                          background: step ? 'linear-gradient(170deg, rgba(212,0,85,0.85), #2A0816)' : i % 4 === 0 ? '#1B1B21' : '#141418',
                          border: step ? '1px solid rgba(212,0,85,0.7)' : '1px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {landscapeCenter === 'glass' && (
              <div className="flex-1 overflow-y-auto px-2 flex flex-col">{renderGlass(true)}</div>
            )}
          </div>
        </div>

        {/* Right Side-by-Side Compact Mixer */}
        {landscapeMixerOpen && (
          <aside
            aria-label="Mixer"
            className="w-[232px] flex-none flex flex-col p-2.5 box-border"
            style={{ borderLeft: `1px solid ${pal.bd}`, background: pal.g1 }}
          >
            <div className="flex items-center mb-2">
              <span className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                MIXER
              </span>
              <span className="flex-1" />
              <span className="text-[11px]" style={{ color: pal.fg3 }}>drag faders</span>
            </div>
            {renderCompactMixerStrips()}
          </aside>
        )}
      </div>
    );
  }

  // ── LAYOUT B: FOLDABLE OPEN TWO-PANE (Fold.dc.html / FoldLight.dc.html) ───
  if (layoutMode === 'foldable') {
    const playStep = p.running && p.playMode === 'pattern' && pattern
      ? ((Math.floor(p.beats / 0.25) % pattern.length) + pattern.length) % pattern.length
      : -1;
    const row = pattern?.steps[p.selectedPad] || {};

    return (
      <div
        className={`${p.embedded ? 'absolute inset-0' : 'fixed inset-0 z-[100]'} flex flex-col overflow-hidden select-none`}
        style={{ background: `${pal.washPurple}, ${pal.bg}`, color: pal.fg, fontFamily: 'Inter, system-ui, sans-serif' }}
      >
        {/* Top 60px Foldable Studio Header */}
        <div
          ref={p.headerRef}
          className="h-[60px] flex-none flex items-center gap-2.5 px-4"
          style={{ borderBottom: `1px solid ${pal.bd}` }}
        >
          {!p.hideClose && (
            <button
              onClick={p.onClose}
              aria-label="Back to Plajah"
              className="w-10 h-10 rounded-full grid place-items-center shrink-0"
              style={{ border: `1px solid ${pal.bd}`, background: pal.g1, color: pal.fg2 }}
            >
              <ChevronLeft size={17} />
            </button>
          )}
          <span className="text-[14px] font-extrabold tracking-[0.04em] shrink-0" style={{ fontFamily: 'Outfit, sans-serif' }}>
            <span style={{ background: 'linear-gradient(135deg,#B84DFF,#D40055)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
              CHORA
            </span>{' '}
            STUDIO
          </span>
          <span className="text-[13px] truncate max-w-[140px]" style={{ color: pal.fg3 }}>
            {p.doc.name || 'Night Drive'}
          </span>
          <span className="flex-1" />
          <button
            aria-label={p.running ? 'Stop' : 'Play'}
            onClick={p.running ? p.onStop : p.onPlay}
            className="w-[50px] h-[40px] rounded-full grid place-items-center border-0 shrink-0"
            style={{ background: '#FF8C00', color: '#140800' }}
          >
            {p.running ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>
          <button
            aria-label="Record"
            onClick={p.onToggleRecord}
            className="w-[40px] h-[40px] rounded-full grid place-items-center shrink-0"
            style={{
              background: p.recording ? 'rgba(239,68,68,0.18)' : pal.g1,
              border: `1px solid ${p.recording ? '#EF4444' : pal.bd2}`,
              color: '#EF4444',
            }}
          >
            <Circle size={13} fill="currentColor" />
          </button>
          <span className="text-[18px] font-bold tabular-nums w-[88px] text-center">{fmtBarClock(p.beats)}</span>
          <span className="text-[12px] hidden md:inline whitespace-nowrap" style={{ color: pal.fg3 }}>
            {Math.round(p.doc.bpm)} BPM · {songKeyText}
          </span>
          <span className="flex-1" />
          {pairPill}
          {p.headerSlot}
          {p.onBounce && (
            <button
              onClick={p.onBounce}
              disabled={!!p.busy}
              className="h-[38px] px-4 rounded-full text-[13px] font-bold text-white border-0 shrink-0 disabled:opacity-50"
              style={{
                fontFamily: 'Outfit, sans-serif',
                background: 'linear-gradient(135deg, #6B0099, #D40055)',
                boxShadow: '0 6px 22px rgba(212,0,85,0.34)',
              }}
            >
              {p.busy ? 'Rendering…' : 'Bounce'}
            </button>
          )}
        </div>

        {/* Two-Pane Body across the Hinge */}
        <div className="flex-1 min-h-0 flex flex-row">
          {/* Left Pane: Arranger */}
          <section aria-label="Arranger" className="flex-1 min-w-0 flex flex-col pt-3">
            <div className="flex items-center px-4 pb-2 gap-2">
              <span className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                ARRANGER
              </span>
              <span className="flex-1" />
              <button
                onClick={() => setFoldArrMode('timeline')}
                className="h-8 px-3 rounded-full text-[12px] border-0"
                style={{
                  background: foldArrMode === 'timeline' ? pal.g3 : 'transparent',
                  color: foldArrMode === 'timeline' ? pal.fg : pal.fg3,
                  fontWeight: foldArrMode === 'timeline' ? 700 : 600,
                }}
              >
                Timeline
              </button>
              <button
                onClick={() => setFoldArrMode('clips')}
                className="h-8 px-3 rounded-full text-[12px] border-0"
                style={{
                  background: foldArrMode === 'clips' ? pal.g3 : 'transparent',
                  color: foldArrMode === 'clips' ? pal.fg : pal.fg3,
                  fontWeight: foldArrMode === 'clips' ? 700 : 600,
                }}
              >
                Full
              </button>
            </div>
            {foldArrMode === 'timeline' ? (
              renderCompactArranger(68)
            ) : (
              pattern && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <TimelineView
                    doc={p.doc}
                    activePattern={pattern}
                    beats={p.beats}
                    running={p.running}
                    playMode={p.playMode}
                    meters={p.meters}
                    onMutate={p.onMutate}
                    onPlayFrom={p.onPlayFrom}
                    onOpenInstrument={p.onOpenInstrument}
                    onAddInstrument={p.onAddInstrument}
                  />
                </div>
              )
            )}
          </section>

          {/* Foldable Hinge Divider */}
          <div
            aria-hidden="true"
            className="w-[22px] flex-none flex items-center justify-center"
            style={{ background: pal.hinge }}
          >
            <div className="w-[2px] h-[60%] rounded-full" style={{ background: pal.bd2 }} />
          </div>

          {/* Right Pane: Active MEKA Pads / Steps / Glass Instrument / Mixer */}
          <section aria-label="Instrument" className="flex-1 min-w-0 flex flex-col p-3.5 gap-2.5 overflow-y-auto">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                MEKA · GROUP {GROUP_NAMES[bank] || 'A'}
              </span>
              <span className="flex-1" />
              {([
                { id: 'pads', label: 'Pads' },
                { id: 'steps', label: 'Steps' },
                { id: 'glass', label: 'Glass' },
                { id: 'mixer', label: 'Mixer' },
              ] as const).map((tab) => {
                const active = foldRight === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setFoldRight(tab.id)}
                    className="h-8 px-3 rounded-full text-[12px] border-0"
                    style={{
                      background: active ? pal.g3 : 'transparent',
                      color: active ? pal.fg : pal.fg3,
                      fontWeight: active ? 700 : 600,
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {foldRight === 'pads' && (
              <>
                {/* 8-Knob Matte Slab */}
                <div
                  data-keep-dark="true"
                  className="pj-dark-stage p-2.5 rounded-[22px] grid grid-cols-8 gap-1"
                  style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  {(safeKnobPage?.params ?? []).slice(0, 8).map((param, idx) => {
                    if (!param) {
                      return (
                        <div key={idx} className="flex flex-col items-center justify-center opacity-25">
                          <div className="w-9 h-9 rounded-full bg-white/10" />
                          <span className="text-[9px] text-white/40 mt-1">—</span>
                        </div>
                      );
                    }
                    const val = param.get(p.doc);
                    return (
                      <TouchKnob
                        key={param.id}
                        label={param.label}
                        displayValue={param.format(val)}
                        fraction={toUnit(param, val)}
                        color="#FF8C00"
                        size={36}
                        onChangeUnit={(u) => p.onMutate((d) => param.set(d, fromUnit(param, u)))}
                      />
                    );
                  })}
                </div>

                {/* 16 Velocity Pads */}
                {renderMekaPadGrid(true)}

                {/* 16-Step Mini Strip */}
                <div
                  data-keep-dark="true"
                  className="pj-dark-stage grid grid-cols-16 gap-1 p-2 rounded-[16px]"
                  style={{
                    gridTemplateColumns: 'repeat(16, minmax(0, 1fr))',
                    background: '#0A0A0D',
                    border: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  {Array.from({ length: 16 }, (_, i) => {
                    const hit = !!row[i];
                    const isHead = playStep === i;
                    return (
                      <button
                        key={i}
                        onClick={() => toggleStep(i)}
                        aria-label={`Step ${i + 1}`}
                        className="h-7 rounded-[6px] border-0"
                        style={{
                          background: hit
                            ? '#D40055'
                            : isHead
                              ? 'rgba(0,218,243,0.4)'
                              : i % 4 === 0
                                ? 'rgba(255,255,255,0.12)'
                                : 'rgba(255,255,255,0.06)',
                        }}
                      />
                    );
                  })}
                </div>
              </>
            )}

            {foldRight === 'steps' && pattern && (
              <div className="flex flex-col gap-3">
                <div data-keep-dark="true" className="pj-dark-stage p-3 rounded-[22px] bg-[#0A0A0D] border border-white/12 grid grid-cols-8 gap-2">
                  {Array.from({ length: 16 }, (_, i) => {
                    const st = row[i];
                    const isHead = playStep === i;
                    return (
                      <button
                        key={i}
                        onClick={() => toggleStep(i)}
                        className="h-12 rounded-xl text-[11px] font-semibold text-white/75"
                        style={{
                          background: st ? 'linear-gradient(170deg, rgba(212,0,85,0.85), #2A0816)' : i % 4 === 0 ? '#1B1B21' : '#141418',
                          border: isHead ? '1px solid #00DAF3' : st ? '1px solid rgba(212,0,85,0.75)' : '1px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
                <PitchRoll doc={p.doc} pattern={pattern} selectedPad={p.selectedPad} beats={p.beats} running={p.running} playMode={p.playMode} onMutate={p.onMutate} />
              </div>
            )}

            {foldRight === 'glass' && renderGlass(true)}

            {foldRight === 'mixer' && (
              <div className="flex-1 min-h-0 flex flex-col">{renderCompactMixerStrips()}</div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // ── LAYOUT C: PHONE PORTRAIT (Main / Glass / Steps — Dark & Light) ────────
  const wash = mode === 'glass' ? pal.washCyan : mode === 'steps' ? pal.washMagenta : pal.washPurple;
  const groupPats = groupPatterns(p.doc, padGroup(p.selectedPad));
  const selPad = p.doc.kit[p.selectedPad];
  const playStep = p.running && p.playMode === 'pattern' && pattern
    ? ((Math.floor(p.beats / 0.25) % pattern.length) + pattern.length) % pattern.length
    : -1;

  return (
    <div
      className={`${p.embedded ? 'absolute inset-0' : 'fixed inset-0 z-[100]'} flex flex-col overflow-hidden select-none`}
      style={{
        background: `${wash}, ${pal.bg}`,
        color: pal.fg,
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* Compact Phone Portrait Top Appbar */}
      <div
        ref={p.headerRef}
        className="flex items-center gap-2 px-3.5 pt-3 pb-2 shrink-0"
      >
        {!p.hideClose && (
          <button
            onClick={p.onClose}
            aria-label="Back to Plajah"
            className="w-10 h-10 rounded-full grid place-items-center shrink-0"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            <ChevronLeft size={17} />
          </button>
        )}
        <div className="flex flex-col leading-tight flex-1 min-w-0">
          <span className="text-[13px] font-extrabold tracking-[0.04em]" style={{ fontFamily: 'Outfit, sans-serif' }}>
            <span style={{ background: 'linear-gradient(135deg,#B84DFF,#D40055)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
              CHORA
            </span>{' '}
            STUDIO
          </span>
          <span className="text-[12px] truncate" style={{ color: pal.fg3 }}>
            {p.doc.name || 'Night Drive'} · {Math.round(p.doc.bpm)} BPM · {mode === 'steps' ? `swing ${Math.round(p.doc.swing * 100)}%` : songKeyText}
          </span>
        </div>
        {mode === 'pads' ? (
          pairPill
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              aria-label={p.running ? 'Stop' : 'Play'}
              onClick={p.running ? p.onStop : p.onPlay}
              className="w-11 h-9 rounded-full grid place-items-center border-0"
              style={p.running ? { background: pal.g2, color: pal.fg, border: `1px solid ${pal.bd2}` } : { background: '#FF8C00', color: '#140800' }}
            >
              {p.running ? <Square size={12} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
            </button>
            <span className="text-[13px] font-bold tabular-nums" style={{ color: mode === 'steps' ? pal.cyan : pal.fg }}>
              {fmtBarClock(p.beats).slice(0, 5)}
            </span>
          </div>
        )}
        {p.headerSlot}
      </div>

      {p.suspended && (
        <button
          onClick={p.onPlay}
          className="mx-3.5 mb-1.5 min-h-[36px] px-3 rounded-full text-[12px] font-semibold bg-[#FF8C00]/15 text-[#FF8C00] border border-[#FF8C00]/45 animate-pulse"
        >
          Tap to enable audio
        </button>
      )}

      {/* Focused Mode Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5">
        {/* ── MODE 1: MEKA 16-PAD GRID (Main.dc.html / PadsLight.dc.html) ── */}
        {mode === 'pads' && (
          <div className="flex flex-col gap-2.5 pb-4">
            {/* Transport strip */}
            <div className="flex items-center gap-2 py-1">
              <button
                aria-label={p.running ? 'Stop' : 'Play'}
                onClick={p.running ? p.onStop : p.onPlay}
                className="w-[52px] h-[44px] rounded-full grid place-items-center border-0 shrink-0"
                style={{ background: '#FF8C00', color: '#140800' }}
              >
                {p.running ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
              </button>
              <button
                aria-label="Record"
                onClick={p.onToggleRecord}
                className="w-[44px] h-[44px] rounded-full grid place-items-center shrink-0"
                style={{
                  background: p.recording ? 'rgba(239,68,68,0.18)' : pal.g1,
                  border: `1px solid ${p.recording ? '#EF4444' : pal.bd2}`,
                  color: '#EF4444',
                }}
              >
                <Circle size={14} fill="currentColor" />
              </button>
              <div className="flex flex-col items-center px-1.5">
                <span className="text-[18px] font-bold tabular-nums leading-tight">{fmtBarClock(p.beats)}</span>
                <span className="text-[9px] tracking-[0.2em]" style={{ color: pal.fg3 }}>BAR · BEAT</span>
              </div>
              <span className="flex-1" />
              <div
                className="flex gap-0.5 p-1 rounded-full"
                style={{ background: pal.g2, border: `1px solid ${pal.bd}` }}
              >
                <button
                  onClick={() => p.onSetPlayMode('pattern')}
                  className="h-8 px-3 rounded-full text-[12px] border-0"
                  style={{
                    background: p.playMode === 'pattern' ? pal.g3 : 'transparent',
                    color: p.playMode === 'pattern' ? pal.fg : pal.fg3,
                    fontWeight: p.playMode === 'pattern' ? 700 : 600,
                  }}
                >
                  Pattern
                </button>
                <button
                  onClick={() => p.onSetPlayMode('song')}
                  className="h-8 px-3 rounded-full text-[12px] border-0"
                  style={{
                    background: p.playMode === 'song' ? pal.g3 : 'transparent',
                    color: p.playMode === 'song' ? pal.fg : pal.fg3,
                    fontWeight: p.playMode === 'song' ? 700 : 600,
                  }}
                >
                  Song
                </button>
              </div>
            </div>

            {/* Group A/B/C/D pills + Kit Eyebrow */}
            <div className="flex items-center gap-1.5">
              {(['A', 'B', 'C', 'D'] as const).map((letter, idx) => {
                const active = bank === idx;
                const c = GROUP_COLORS[idx];
                return (
                  <button
                    key={letter}
                    onClick={() => p.onSelectPad(idx * 16 + (p.selectedPad % 16))}
                    className="h-9 min-w-[44px] px-3 rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5"
                    style={{
                      fontFamily: 'Outfit, sans-serif',
                      background: active ? `${c}29` : pal.g1,
                      border: `1px solid ${active ? `${c}99` : pal.bd}`,
                      color: pal.fg,
                    }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ background: c }} />
                    {letter}
                  </button>
                );
              })}
              <span className="flex-1" />
              <span className="text-[10px] font-bold tracking-[0.38em] uppercase truncate max-w-[110px]" style={{ color: pal.eyebrow }}>
                {groupLabel(p.doc, bank)}
              </span>
            </div>

            {/* Matte #0A0A0D 4-Knob Sound Macro Card */}
            <div
              data-keep-dark="true"
              className="pj-dark-stage p-3 rounded-[24px] flex flex-col gap-2"
              style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
            >
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold tracking-[0.32em] text-[#FF8C00]">
                  SOUND · PAD {p.selectedPad + 1}
                </span>
                <span className="flex-1" />
                <button
                  onClick={() => setKnobPageIdx((i) => (i + 1) % Math.max(1, pages.length))}
                  className="text-[11px] text-white/60 hover:text-white bg-transparent border-0"
                >
                  {selPad?.name || 'Pad'} · {safeKnobPage?.label || 'Page'} ({(knobPageIdx % Math.max(1, pages.length)) + 1}/{Math.max(1, pages.length)})
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(safeKnobPage?.params ?? []).slice(0, 4).map((param, idx) => {
                  if (!param) return <div key={idx} className="h-[60px]" />;
                  const val = param.get(p.doc);
                  return (
                    <TouchKnob
                      key={param.id}
                      label={param.label}
                      displayValue={param.format(val)}
                      fraction={toUnit(param, val)}
                      color="#FF8C00"
                      size={44}
                      onChangeUnit={(u) => p.onMutate((d) => param.set(d, fromUnit(param, u)))}
                    />
                  );
                })}
              </div>
            </div>

            {/* 4×4 Velocity-Sensitive MEKA Pads */}
            {renderMekaPadGrid(false)}

            {/* Pad Mode + Note Repeat + Swing Pills */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {([
                { id: 'pads', label: 'Pads' },
                { id: 'keys', label: 'Keys' },
                { id: 'chords', label: 'Chords' },
                { id: 'vel16', label: '16 Vel' },
              ] as const).map((pm) => {
                const active = padMode === pm.id;
                return (
                  <button
                    key={pm.id}
                    onClick={() => setPadMode(pm.id)}
                    className="min-h-[38px] px-3 rounded-full text-[12px]"
                    style={{
                      background: active ? pal.g3 : pal.g1,
                      border: `1px solid ${active ? pal.bd2 : pal.bd}`,
                      color: active ? pal.fg : pal.fg2,
                      fontWeight: active ? 700 : 600,
                    }}
                  >
                    {pm.label}
                  </button>
                );
              })}
              <span className="flex-1" />
              <button
                onClick={() => p.onMutate((d) => { d.swing = d.swing >= 0.6 ? 0 : Math.round((d.swing + 0.15) * 100) / 100; })}
                className="min-h-[38px] px-3 rounded-full text-[12px] font-semibold"
                style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
              >
                Swing {Math.round(p.doc.swing * 100)}%
              </button>
              <button
                onClick={() => setRepeatIdx((i) => (i + 1) % REPEAT_STEPS.length)}
                className="min-h-[38px] px-3 rounded-full text-[12px] font-bold"
                style={{
                  background: repeatIdx > 0 ? 'rgba(255,140,0,0.14)' : pal.g1,
                  border: `1px solid ${repeatIdx > 0 ? 'rgba(255,140,0,0.55)' : pal.bd}`,
                  color: repeatIdx > 0 ? pal.eyebrow : pal.fg2,
                }}
              >
                {REPEAT_STEPS[repeatIdx].label}
              </button>
            </div>
            <div className="text-[12px] px-0.5" style={{ color: pal.fg3 }}>
              Pad {lastVelocity.pad + 1} · velocity {lastVelocity.vel} — press deeper or nearer the top edge to hit harder
            </div>
          </div>
        )}

        {/* ── MODE 2: STEP SEQUENCER (Steps.dc.html / StepsLight.dc.html) ── */}
        {mode === 'steps' && pattern && (
          <div className="flex flex-col gap-2.5 pb-4">
            {/* Pattern pills + Bar length */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' }}>
              {groupPats.map((pt) => {
                const active = pt.id === pattern.id;
                return (
                  <button
                    key={pt.id}
                    onClick={() => p.onSelectPattern?.(pt.id)}
                    className="flex-none min-h-[36px] px-3.5 rounded-full text-[12px]"
                    style={{
                      background: active ? pal.g3 : pal.g1,
                      border: `1px solid ${active ? pal.bd2 : pal.bd}`,
                      color: active ? pal.fg : pal.fg2,
                      fontWeight: active ? 700 : 600,
                    }}
                  >
                    {pt.name}
                  </button>
                );
              })}
              <button
                aria-label="New pattern"
                onClick={() => {
                  let id = '';
                  p.onMutate((d) => { id = newGroupPattern(d, padGroup(p.selectedPad)).id; });
                  if (id) p.onSelectPattern?.(id);
                }}
                className="flex-none w-9 h-9 rounded-full font-bold"
                style={{ border: `1px dashed ${pal.bd2}`, background: 'transparent', color: pal.fg2 }}
              >
                +
              </button>
              <span className="flex-1" />
              <button
                onClick={() => {
                  const lens: Array<16 | 32 | 48 | 64> = [16, 32, 48, 64];
                  const next = lens[(lens.indexOf(pattern.length) + 1) % lens.length];
                  p.onMutate((d) => { const x = d.patterns.find((pt) => pt.id === pattern.id); if (x) x.length = next; });
                }}
                className="flex-none min-h-[36px] px-3 rounded-full text-[12px] font-semibold"
                style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
              >
                {pattern.length / 16} bar{pattern.length > 16 ? 's' : ''}
              </button>
            </div>

            {/* Selected Pad header + prev/next + mute/accent */}
            <div className="flex items-end gap-2 px-0.5">
              <div className="flex-1 min-w-0">
                <div className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                  PAD {String((p.selectedPad % 16) + 1).padStart(2, '0')} · GROUP {GROUP_NAMES[bank] || 'A'}
                </div>
                <div className="text-[22px] font-extrabold tracking-tight truncate" style={{ fontFamily: 'Outfit, sans-serif' }}>
                  {selPad?.name || `Pad ${p.selectedPad + 1}`}
                </div>
              </div>
              <button
                aria-label="Mute selected pad"
                onClick={() => p.onMutate((d) => { const pad = d.kit[p.selectedPad]; if (pad) pad.mute = !pad.mute; })}
                className="w-10 h-10 rounded-full grid place-items-center"
                style={{
                  background: selPad?.mute ? 'rgba(245,158,11,0.2)' : pal.g1,
                  border: `1px solid ${selPad?.mute ? '#F59E0B' : pal.bd}`,
                  color: selPad?.mute ? '#F59E0B' : pal.fg2,
                }}
              >
                <VolumeX size={15} />
              </button>
              <button
                aria-label="Previous pad"
                onClick={() => p.onSelectPad(basePad + ((p.selectedPad - basePad + 15) % 16))}
                className="w-10 h-10 rounded-full grid place-items-center"
                style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                aria-label="Next pad"
                onClick={() => p.onSelectPad(basePad + ((p.selectedPad - basePad + 1) % 16))}
                className="w-10 h-10 rounded-full grid place-items-center"
                style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* 16-Step Tactile Touch Matrix (8×2, 44px+ buttons) */}
            <div
              data-keep-dark="true"
              className="pj-dark-stage p-2.5 rounded-[24px] grid grid-cols-8 gap-1.5"
              style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
            >
              {Array.from({ length: 16 }, (_, i) => {
                const st = pattern.steps[p.selectedPad]?.[i];
                const v = st?.v ?? 0;
                const isHead = playStep === i;
                return (
                  <button
                    key={i}
                    onClick={() => toggleStep(i)}
                    aria-label={`Step ${i + 1}`}
                    className="h-[46px] rounded-[12px] flex items-end justify-center pb-1 text-[10px] font-semibold text-white/65"
                    style={{
                      background: v
                        ? `linear-gradient(170deg, rgba(212,0,85,${(0.35 + v / 200).toFixed(2)}), #2A0816)`
                        : i % 4 === 0
                          ? '#1B1B21'
                          : '#141418',
                      border: isHead
                        ? '1px solid #00DAF3'
                        : v
                          ? '1px solid rgba(212,0,85,0.72)'
                          : '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>

            {/* Step Parameter Graph Switcher + Interactive 16-Bar Graph */}
            <div className="flex gap-1">
              {([
                { id: 'velocity', label: 'Velocity' },
                { id: 'pitch', label: 'Pitch' },
                { id: 'chance', label: 'Chance' },
                { id: 'gate', label: 'Gate' },
              ] as const).map((lane) => {
                const active = stepLane === lane.id;
                return (
                  <button
                    key={lane.id}
                    onClick={() => setStepLane(lane.id)}
                    className="h-8 px-3 rounded-full text-[12px] border-0"
                    style={{
                      background: active ? pal.g3 : 'transparent',
                      color: active ? pal.fg : pal.fg3,
                      fontWeight: active ? 700 : 600,
                    }}
                  >
                    {lane.label}
                  </button>
                );
              })}
            </div>
            <div
              data-keep-dark="true"
              className="pj-dark-stage h-[86px] p-2.5 rounded-[16px] grid gap-[3px] items-end"
              style={{
                gridTemplateColumns: 'repeat(16, minmax(0, 1fr))',
                background: '#0A0A0D',
                border: '1px solid rgba(255,255,255,0.12)',
                touchAction: 'none',
              }}
            >
              {Array.from({ length: 16 }, (_, i) => {
                const st = pattern.steps[p.selectedPad]?.[i];
                const frac = !st
                  ? 0.06
                  : stepLane === 'velocity'
                    ? st.v / 127
                    : stepLane === 'pitch'
                      ? ((st.pitch ?? 0) + 12) / 24
                      : stepLane === 'chance'
                        ? (st.p ?? 1)
                        : (st.rel ?? 0.5);
                const applyBar = (e: React.PointerEvent<HTMLDivElement>) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  editStepGraph(i, 1 - (e.clientY - r.top) / Math.max(1, r.height));
                };
                return (
                  <div
                    key={i}
                    onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); applyBar(e); }}
                    onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) applyBar(e); }}
                    className="h-full flex items-end cursor-ns-resize"
                  >
                    <div
                      className="w-full rounded-t-[4px] rounded-b-[2px]"
                      style={{
                        height: `${Math.max(8, Math.round(frac * 100))}%`,
                        background: st ? (stepLane === 'velocity' ? '#D40055' : '#00DAF3') : 'rgba(255,255,255,0.12)',
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* ALL PADS Overview Matrix (tap a row to edit, quick mute per lane) */}
            <div className="flex items-center px-0.5 pt-1">
              <span className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                ALL PADS
              </span>
              <span className="flex-1" />
              <span className="text-[11px]" style={{ color: pal.fg3 }}>tap a row to edit</span>
            </div>
            <div
              data-keep-dark="true"
              className="pj-dark-stage p-2.5 rounded-[20px] flex flex-col gap-1.5"
              style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
            >
              {p.doc.kit.slice(basePad, basePad + 16).filter((k) => !k.empty).slice(0, 8).map((padItem) => {
                const idx = p.doc.kit.indexOf(padItem);
                const isSel = idx === p.selectedPad;
                const rowSteps = pattern.steps[idx] || {};
                const rowColor = GROUP_COLORS[padItem.group % GROUP_COLORS.length];
                return (
                  <div key={padItem.id} className="flex items-center gap-2">
                    <button
                      onClick={() => p.onMutate((d) => { const k = d.kit[idx]; if (k) k.mute = !k.mute; })}
                      className="w-6 h-6 rounded-md text-[9px] font-bold border-0 shrink-0"
                      style={{ background: padItem.mute ? '#F59E0B' : 'rgba(255,255,255,0.08)', color: padItem.mute ? '#140800' : 'rgba(255,255,255,0.55)' }}
                      title={`Mute ${padItem.name}`}
                    >
                      M
                    </button>
                    <button
                      onClick={() => p.onSelectPad(idx)}
                      className="flex-1 flex items-center gap-2 text-left bg-transparent border-0 p-0 min-w-0"
                    >
                      <span
                        className="w-[70px] text-[11px] truncate shrink-0"
                        style={{ color: isSel ? '#fff' : 'rgba(255,255,255,0.62)', fontWeight: isSel ? 700 : 500 }}
                      >
                        {padItem.name}
                      </span>
                      <div className="flex-1 grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
                        {Array.from({ length: 16 }, (_, s) => (
                          <div
                            key={s}
                            className="h-3.5 rounded-[3px]"
                            style={{
                              background: rowSteps[s]
                                ? rowColor
                                : s === playStep
                                  ? 'rgba(0,218,243,0.28)'
                                  : s % 4 === 0
                                    ? 'rgba(255,255,255,0.1)'
                                    : 'rgba(255,255,255,0.05)',
                            }}
                          />
                        ))}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── MODE 3: GLASS INSTRUMENTS (Glass.dc.html / GlassLight.dc.html) ── */}
        {mode === 'glass' && <div className="-mx-2 flex flex-col">{renderGlass(false)}</div>}

        {/* ── MODE 4: KEYS (PitchRoll) ── */}
        {mode === 'keys' && pattern && (
          <div className="h-full py-2">
            <PitchRoll doc={p.doc} pattern={pattern} selectedPad={p.selectedPad} beats={p.beats} running={p.running} playMode={p.playMode} onMutate={p.onMutate} />
          </div>
        )}

        {/* ── MODE 5: SONG (TimelineView) ── */}
        {mode === 'song' && pattern && (
          <div className="h-full -mx-3.5 overflow-hidden">
            <TimelineView
              doc={p.doc}
              activePattern={pattern}
              beats={p.beats}
              running={p.running}
              playMode={p.playMode}
              meters={p.meters}
              onMutate={p.onMutate}
              onPlayFrom={p.onPlayFrom}
              onOpenInstrument={p.onOpenInstrument}
              onAddInstrument={p.onAddInstrument}
            />
          </div>
        )}

        {/* ── MODE 6: MIX (MixerView) ── */}
        {mode === 'mix' && (
          <div className="h-full -mx-3.5 overflow-hidden">
            <MixerView
              doc={p.doc}
              meters={p.meters}
              limiterReduction={p.limiterReduction}
              selectedPad={p.selectedPad}
              onSelectPad={p.onSelectPad}
              onMutate={p.onMutate}
            />
          </div>
        )}
      </div>

      {/* Bottom 6-Tab Mode Dock (matching Claude's Main/Glass/Steps boards, >=48px touch height) */}
      <nav
        aria-label="Studio modes"
        className="grid grid-cols-6 shrink-0 px-1 pt-1.5 pb-[max(14px,env(safe-area-inset-bottom))]"
        style={{ borderTop: `1px solid ${pal.bd}`, background: pal.dock }}
      >
        {([
          { id: 'pads', label: 'Pads', icon: <Grid2x2 size={19} /> },
          { id: 'steps', label: 'Steps', icon: <BarChart3 size={19} /> },
          { id: 'glass', label: 'Glass', icon: <Waves size={19} /> },
          { id: 'keys', label: 'Keys', icon: <Piano size={19} /> },
          { id: 'song', label: 'Song', icon: <ListMusic size={19} /> },
          { id: 'mix', label: 'Mix', icon: <SlidersHorizontal size={19} /> },
        ] as Array<{ id: PortraitMode; label: string; icon: React.ReactNode }>).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              className="min-h-[48px] flex flex-col items-center justify-center gap-1 bg-transparent border-0 text-[11px]"
              style={{ color: active ? pal.cyan : pal.fg3, fontWeight: active ? 700 : 600 }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
