// Chora Sound & Preset Audition Gallery — browse, filter, and live-audition all 1,013+ presets
// across all 14 Chora instruments using any connected hardware MIDI controller, QWERTY keyboard,
// on-screen piano, or looping MIDI Scoring / Rock / Metal / Nu-Metal progressions.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Search, Play, Square, Shuffle, ChevronLeft, ChevronRight, Star, Volume2,
  OctagonX, Radio, RefreshCw, Plus, Sparkles, Music2, Check, Sliders,
} from 'lucide-react';
import type { ArrangeTrack, InstrumentType } from '../../../../services/melos/beats/grooveDoc';
import {
  AUDITION_ENGINES, AUDITION_ENGINE_MAP, AUDITION_VIBES,
  auditionEngineCounts, filterAuditionPresets, getAuditionCatalog,
  type AuditionPresetItem, type AuditionVibe,
} from '../../../../services/melos/beats/presetAuditionCatalog';
import { PresetAuditionHost } from '../../../../services/melos/beats/engine/presetAuditionHost';
import { coverCss, accentFor } from '../../../../services/melos/instruments/presetArt';
import {
  ensureMidi, midiStatus, noteMidiRouted, refreshMidi, subscribeMidi,
  type BeatsMidiEvent, type MidiDeviceInfo,
} from '../../../../services/melos/midiInput';
import { CHORDS, CHORD_FAMILIES, NOTE_NAMES_SHARP, chordFamily } from '../../../../services/melos/theory';
import { MIDI_GENRES, MIDI_GENRE_LABELS, MIDI_PRESETS } from '../../../../services/melos/midiPresets';
import { SELECT, SURFACE } from '../theme';

const FAVORITES_KEY = 'chora.auditionGallery.favorites.v1';

const QWERTY_OFFSETS: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7,
  KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18,
  KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24,
};

export const QUICK_CHORD_STAMPS: Array<{ id: string | null; label: string }> = [
  { id: null, label: '1-Key' },
  { id: 'pow', label: '5' },
  { id: 'drop5', label: 'Drop5' },
  { id: 'pow-b2', label: '5♭2' },
  { id: 'pow-b5', label: '5♭5' },
  { id: 'min', label: 'm' },
  { id: 'maj', label: 'Maj' },
  { id: 'min9', label: 'm9' },
  { id: 'maj9', label: 'maj9' },
  { id: 'jazz-so-what', label: 'SoWhat' },
];

function midiNoteName(n: number): string {
  return `${NOTE_NAMES_SHARP[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

function loadFavorites(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveFavorites(favs: Set<string>): void {
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favs])); } catch { /* private mode */ }
}

interface PresetAuditionGalleryProps {
  initialBpm?: number;
  initialEngine?: 'all' | 'synths' | InstrumentType;
  /** Currently armed/open instrument track in the studio, if any (enables 1-click "Load on Track"). */
  activeTrack?: ArrangeTrack | null;
  onAddTrackWithPreset: (engine: InstrumentType, presetId: string, presetName: string) => void;
  onLoadIntoActiveTrack?: (presetId: string) => void;
  onClose: () => void;
}

export const PresetAuditionGallery: React.FC<PresetAuditionGalleryProps> = ({
  initialBpm = 124,
  initialEngine = 'synths',
  activeTrack,
  onAddTrackWithPreset,
  onLoadIntoActiveTrack,
  onClose,
}) => {
  const catalog = useMemo(() => getAuditionCatalog(), []);
  const engineCounts = useMemo(() => auditionEngineCounts(catalog), [catalog]);

  // Filter state
  const [engineFilter, setEngineFilter] = useState<'all' | 'synths' | InstrumentType>(initialEngine);
  const [vibeFilter, setVibeFilter] = useState<AuditionVibe | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavorites());
  const [visibleLimit, setVisibleLimit] = useState(120);

  // Audio / performance controls
  const [bpm, setBpm] = useState(Math.max(40, Math.min(240, Math.round(initialBpm))));
  const [volume, setVolume] = useState(0.88);
  const [autoPreviewOnSelect, setAutoPreviewOnSelect] = useState(true);
  const [chordStampId, setChordStampId] = useState<string | null>(null);
  const [baseOctave, setBaseOctave] = useState(3); // C3 = MIDI 48

  // Progression loop state
  const [loopMidiPresetId, setLoopMidiPresetId] = useState<string>(() => MIDI_PRESETS[0]?.id ?? '');
  const [loopRootPc, setLoopRootPc] = useState(2); // D (great for Nu-Metal / Rock / EDM / Cinema!)
  const [loopBlockMode, setLoopBlockMode] = useState(false);
  const [loopPlaying, setLoopPlaying] = useState(false);

  // Selection & live MIDI feedback
  const filtered = useMemo(
    () => filterAuditionPresets(catalog, {
      engine: engineFilter,
      vibe: vibeFilter,
      category: categoryFilter,
      query,
      favoritesOnly,
      favorites,
    }),
    [catalog, engineFilter, vibeFilter, categoryFilter, query, favoritesOnly, favorites],
  );

  const availableCategories = useMemo(() => {
    const base = filterAuditionPresets(catalog, {
      engine: engineFilter,
      vibe: vibeFilter,
      query,
      favoritesOnly,
      favorites,
    });
    return [...new Set(base.map((p) => p.category))];
  }, [catalog, engineFilter, vibeFilter, query, favoritesOnly, favorites]);

  const [selected, setSelected] = useState<AuditionPresetItem>(() => filtered[0] ?? catalog[0]!);
  const [loadingUid, setLoadingUid] = useState<string | null>(null);
  const [addedFlash, setAddedFlash] = useState<string | null>(null);
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>(() => midiStatus().connected);
  const [midiSupported, setMidiSupported] = useState<boolean>(() => midiStatus().supported);
  const [midiFlash, setMidiFlash] = useState(false);
  const [lastMidiInfo, setLastMidiInfo] = useState<string>('Hit any key on your MIDI controller');
  const [heldNotes, setHeldNotes] = useState<Set<number>>(() => new Set());
  const [modReadout, setModReadout] = useState(0);
  const [sustainOn, setSustainOn] = useState(false);

  const hostRef = useRef<PresetAuditionHost | null>(null);
  const scopeRef = useRef<HTMLCanvasElement | null>(null);
  const filteredRef = useRef(filtered);
  filteredRef.current = filtered;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const autoPreviewRef = useRef(autoPreviewOnSelect);
  autoPreviewRef.current = autoPreviewOnSelect;
  const loopPlayingRef = useRef(loopPlaying);
  loopPlayingRef.current = loopPlaying;
  const baseOctaveRef = useRef(baseOctave);
  baseOctaveRef.current = baseOctave;
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Boot audition audio host once and dispose cleanly on unmount
  useEffect(() => {
    const host = new PresetAuditionHost();
    host.setBpm(bpm);
    host.setVolume(volume);
    hostRef.current = host;
    void host.selectPreset(selectedRef.current);
    return () => {
      host.dispose();
      hostRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { hostRef.current?.setBpm(bpm); }, [bpm]);
  useEffect(() => { hostRef.current?.setVolume(volume); }, [volume]);
  useEffect(() => { hostRef.current?.setChordStamp(chordStampId); }, [chordStampId]);

  // Reset pagination when filters change
  useEffect(() => { setVisibleLimit(120); }, [engineFilter, vibeFilter, categoryFilter, query, favoritesOnly]);

  // Select and immediately arm a preset for MIDI playback
  const armPreset = useCallback((item: AuditionPresetItem, shouldPreview = autoPreviewRef.current) => {
    setSelected(item);
    setLoadingUid(item.uid);
    const host = hostRef.current;
    if (!host) return;
    void host.selectPreset(item).then((ok) => {
      setLoadingUid((prev) => (prev === item.uid ? null : prev));
      if (ok && shouldPreview && !loopPlayingRef.current) {
        host.playQuickPreview(item);
      }
    });
  }, []);

  const stepPreset = useCallback((delta: number) => {
    const list = filteredRef.current;
    if (!list.length) return;
    const curIdx = list.findIndex((x) => x.uid === selectedRef.current.uid);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
    armPreset(list[nextIdx]!);
  }, [armPreset]);

  const pickRandomPreset = useCallback(() => {
    const list = filteredRef.current;
    if (!list.length) return;
    const idx = Math.floor(Math.random() * list.length);
    armPreset(list[idx]!);
  }, [armPreset]);

  const toggleFavorite = useCallback((uid: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      saveFavorites(next);
      return next;
    });
  }, []);

  // Poll/refresh connected WebMIDI devices and listen for raw MIDI events directly
  const handleScanMidi = useCallback(async () => {
    const st = await refreshMidi();
    setMidiSupported(st.supported);
    setMidiDevices(st.connected);
  }, []);

  useEffect(() => {
    ensureMidi();
    const syncDevices = () => {
      const st = midiStatus();
      setMidiSupported(st.supported);
      setMidiDevices(st.connected);
    };
    syncDevices();
    const poll = setInterval(syncDevices, 2000);

    const pulseFlash = () => {
      setMidiFlash(true);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setMidiFlash(false), 140);
    };

    const unsub = subscribeMidi((ev: BeatsMidiEvent) => {
      const host = hostRef.current;
      if (!host) return;
      noteMidiRouted(ev.note);
      pulseFlash();
      syncDevices();

      if (ev.kind === 'noteon' && ev.note !== undefined) {
        const vel = ev.velocity ?? 100;
        host.noteOn(ev.note, vel);
        setHeldNotes((prev) => {
          const next = new Set(prev);
          next.add(ev.note!);
          return next;
        });
        setLastMidiInfo(`${midiNoteName(ev.note)} · vel ${vel} · ${ev.deviceName}`);
      } else if (ev.kind === 'noteoff' && ev.note !== undefined) {
        host.noteOff(ev.note);
        setHeldNotes((prev) => {
          if (!prev.has(ev.note!)) return prev;
          const next = new Set(prev);
          next.delete(ev.note!);
          return next;
        });
      } else if (ev.kind === 'pitchbend' && ev.bend !== undefined) {
        host.setPitchBend(ev.bend);
        setLastMidiInfo(`Pitch Bend ${(ev.bend * 100).toFixed(0)}% · ${ev.deviceName}`);
      } else if (ev.kind === 'aftertouch' && ev.value !== undefined) {
        const v = ev.value / 127;
        host.setModWheel(v);
        setModReadout(Math.round(v * 100));
      } else if (ev.kind === 'cc' && ev.cc !== undefined) {
        const val = ev.value ?? 0;
        if (ev.cc === 1) {
          const v = val / 127;
          host.setModWheel(v);
          setModReadout(Math.round(v * 100));
          setLastMidiInfo(`Mod Wheel ${Math.round(v * 100)}%`);
        } else if (ev.cc === 64) {
          const down = val >= 64;
          host.setSustain(down);
          setSustainOn(down);
          setLastMidiInfo(down ? 'Sustain Pedal DOWN' : 'Sustain Pedal UP');
        } else if (ev.cc === 123) {
          host.panic();
          setHeldNotes(new Set());
        }
      } else if (ev.kind === 'programchange' && ev.program !== undefined) {
        const list = filteredRef.current;
        if (list.length > 0) {
          const idx = ev.program % list.length;
          armPreset(list[idx]!, false);
          setLastMidiInfo(`Program #${ev.program + 1} → ${list[idx]!.name}`);
        }
      }
    });

    return () => {
      clearInterval(poll);
      unsub();
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, [armPreset]);

  // QWERTY playable keyboard + Arrow key preset stepping + Escape close
  useEffect(() => {
    const downCodes = new Map<string, number>();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); stepPreset(1); return; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); stepPreset(-1); return; }
      if (e.code === 'Minus' || e.code === 'BracketLeft') {
        e.preventDefault();
        setBaseOctave((o) => Math.max(1, o - 1));
        return;
      }
      if (e.code === 'Equal' || e.code === 'BracketRight') {
        e.preventDefault();
        setBaseOctave((o) => Math.min(6, o + 1));
        return;
      }
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const semi = QWERTY_OFFSETS[e.code];
      if (semi === undefined) return;
      e.preventDefault();
      const note = Math.max(0, Math.min(127, (baseOctaveRef.current + 1) * 12 + semi));
      downCodes.set(e.code, note);
      hostRef.current?.noteOn(note, 106);
      setHeldNotes((prev) => { const next = new Set(prev); next.add(note); return next; });
      setLastMidiInfo(`QWERTY ${midiNoteName(note)}`);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const note = downCodes.get(e.code);
      if (note === undefined) return;
      downCodes.delete(e.code);
      hostRef.current?.noteOff(note);
      setHeldNotes((prev) => {
        if (!prev.has(note)) return prev;
        const next = new Set(prev);
        next.delete(note);
        return next;
      });
    };
    const onBlur = () => {
      for (const note of downCodes.values()) hostRef.current?.noteOff(note);
      downCodes.clear();
      setHeldNotes(new Set());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onClose, stepPreset]);

  // Live 60 FPS oscilloscope canvas tapped from the audition Instrument
  useEffect(() => {
    const canvas = scopeRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const buf = new Float32Array(512);
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth || 300;
      const h = canvas.clientHeight || 64;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#07080C';
      ctx.fillRect(0, 0, w, h);

      // Subtle center line
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      const peak = hostRef.current?.readWaveform(buf) ?? 0;
      const accent = AUDITION_ENGINE_MAP.get(selectedRef.current.engine)?.accent ?? '#00DAF3';
      if (peak > 0.002) {
        let start = 0;
        for (let i = 1; i < 256; i++) {
          if (buf[i - 1]! <= 0 && buf[i]! > 0) { start = i; break; }
        }
        const span = Math.min(256, buf.length - start);
        const norm = Math.min(3.0, 0.85 / Math.max(0.14, peak));
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let x = 0; x < w; x++) {
          const idx = start + Math.min(span - 1, Math.floor((x / w) * span));
          const y = h / 2 - Math.tanh((buf[idx] ?? 0) * norm) * (h * 0.42);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Toggle MIDI Progression Preview Loop
  const toggleProgressionLoop = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    if (loopPlaying) {
      host.stopPreviewLoop();
      setLoopPlaying(false);
    } else if (loopMidiPresetId) {
      const ok = host.startMidiProgressionLoop(loopMidiPresetId, loopRootPc, loopBlockMode);
      setLoopPlaying(ok);
    }
  }, [loopPlaying, loopMidiPresetId, loopRootPc, loopBlockMode]);

  // Restart loop seamlessly if the user changes progression, key, or Styled/Block mode while playing
  useEffect(() => {
    if (!loopPlaying || !hostRef.current || !loopMidiPresetId) return;
    hostRef.current.startMidiProgressionLoop(loopMidiPresetId, loopRootPc, loopBlockMode);
  }, [loopMidiPresetId, loopRootPc, loopBlockMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddToSong = () => {
    onAddTrackWithPreset(selected.engine, selected.presetId, selected.name);
    setAddedFlash(`Added “${selected.name}” (${selected.engineLabel}) to Song`);
    setTimeout(() => setAddedFlash(null), 2200);
  };

  const canLoadOnActive = Boolean(
    onLoadIntoActiveTrack && activeTrack?.instrument && activeTrack.instrument.type === selected.engine,
  );
  const handleLoadOnActive = () => {
    if (!canLoadOnActive || !onLoadIntoActiveTrack) return;
    onLoadIntoActiveTrack(selected.presetId);
    setAddedFlash(`Loaded “${selected.name}” onto ${activeTrack?.name}`);
    setTimeout(() => setAddedFlash(null), 2200);
  };

  // Interactive 2.5-octave keyboard notes starting at C of baseOctave
  const pianoKeys = useMemo(() => {
    const start = (baseOctave + 1) * 12;
    const keys: Array<{ midi: number; black: boolean; label: string }> = [];
    const blacks = new Set([1, 3, 6, 8, 10]);
    for (let i = 0; i <= 28; i++) {
      const m = start + i;
      if (m > 120) break;
      const pc = m % 12;
      keys.push({ midi: m, black: blacks.has(pc), label: pc === 0 ? `C${Math.floor(m / 12) - 1}` : '' });
    }
    return keys;
  }, [baseOctave]);

  const whiteKeys = useMemo(() => pianoKeys.filter((k) => !k.black), [pianoKeys]);
  const selectedEngineMeta = AUDITION_ENGINE_MAP.get(selected.engine);
  const selectedAccent = selectedEngineMeta?.accent ?? SELECT;
  const visibleItems = filtered.slice(0, visibleLimit);

  const groupedMidiPresets = useMemo(() => {
    return MIDI_GENRES.map((g) => ({
      id: g,
      label: MIDI_GENRE_LABELS[g] ?? g,
      items: MIDI_PRESETS.filter((p) => p.genre === g),
    })).filter((g) => g.items.length > 0);
  }, []);

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-[#08090E]/96 backdrop-blur-xl text-white select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {/* ── TOP HEADER BAR ─────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-4 h-14 border-b border-white/10 bg-[#0B0C13] flex-none overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-xl grid place-items-center" style={{ background: 'linear-gradient(135deg, #00DAF3, #B84DFF)' }}>
            <Sparkles size={15} className="text-black" />
          </div>
          <div>
            <div className="text-[13px] font-black tracking-wide leading-tight">CHORA SOUND GALLERY</div>
            <div className="text-[10px] text-white/45 font-mono">{catalog.length.toLocaleString()} presets · 14 instruments · Live MIDI Ready</div>
          </div>
        </div>

        {/* Hardware MIDI status & live activity */}
        <div className="flex items-center gap-2 px-3 h-9 rounded-xl border border-white/10 bg-black/45 shrink-0">
          <span
            className="w-2.5 h-2.5 rounded-full transition-transform duration-75"
            style={{
              background: midiFlash ? '#00DAF3' : midiDevices.length > 0 ? '#10B981' : '#F59E0B',
              boxShadow: midiFlash ? '0 0 12px #00DAF3' : midiDevices.length > 0 ? '0 0 8px rgba(16,185,129,0.6)' : 'none',
              transform: midiFlash ? 'scale(1.3)' : 'scale(1)',
            }}
          />
          <div className="flex flex-col leading-tight max-w-[260px]">
            <span className="text-[10.5px] font-semibold text-white truncate">
              {midiDevices.length > 0
                ? `MIDI: ${midiDevices.map((d) => d.name).join(', ')}`
                : midiSupported
                  ? 'No MIDI controller plugged in (QWERTY & Piano active)'
                  : 'WebMIDI unavailable in this browser'}
            </span>
            <span className="text-[9.5px] font-mono text-[#00DAF3]/85 truncate">{lastMidiInfo}</span>
          </div>
          <button
            onClick={() => { void handleScanMidi(); }}
            title="Re-scan connected USB/Bluetooth MIDI controllers"
            className="h-6 px-2 rounded-lg border border-white/12 text-[9.5px] text-white/65 hover:text-white hover:bg-white/10 flex items-center gap-1"
          >
            <RefreshCw size={10} /> Scan
          </button>
        </div>

        <div className="flex-1 min-w-2" />

        {/* Auto-preview toggle */}
        <button
          onClick={() => setAutoPreviewOnSelect((v) => !v)}
          title="When ON, clicking a preset plays a short audition demo automatically. Turn OFF to hear sounds ONLY when you hit your MIDI controller."
          className={`h-8 px-2.5 rounded-lg text-[10.5px] font-semibold border flex items-center gap-1.5 shrink-0 transition-colors ${
            autoPreviewOnSelect
              ? 'border-[#00DAF3]/50 bg-[#00DAF3]/15 text-[#00DAF3]'
              : 'border-white/12 text-white/50 hover:text-white'
          }`}
        >
          <Radio size={12} /> Auto-Play: {autoPreviewOnSelect ? 'ON' : 'MIDI Only'}
        </button>

        {/* Audition BPM (drives Arp & Gated speeds) */}
        <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-white/10 bg-black/40 shrink-0" title="Audition BPM (controls Arpeggiator, Gate, Ghost Gate & Loop speeds)">
          <span className="text-[9.5px] font-mono text-white/45">BPM</span>
          <input
            type="number"
            min={40}
            max={240}
            value={bpm}
            onChange={(e) => setBpm(Math.max(40, Math.min(240, Number(e.target.value) || 124)))}
            className="w-11 bg-transparent font-mono text-[12px] font-bold text-white outline-none text-center"
          />
          {[90, 128, 140, 174].map((t) => (
            <button
              key={t}
              onClick={() => setBpm(t)}
              className={`px-1.5 h-5 rounded text-[9px] font-mono ${bpm === t ? 'bg-white/20 text-white' : 'text-white/40 hover:text-white'}`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Audition Volume */}
        <label className="flex items-center gap-1.5 px-2 h-8 rounded-lg border border-white/10 bg-black/40 shrink-0" title="Audition output volume">
          <Volume2 size={12} className="text-white/55" />
          <input
            type="range"
            min={0}
            max={120}
            value={Math.round(volume * 100)}
            onChange={(e) => setVolume(Number(e.target.value) / 100)}
            className="w-16 accent-[#00DAF3]"
          />
        </label>

        {/* Panic */}
        <button
          onClick={() => {
            hostRef.current?.panic();
            setLoopPlaying(false);
            setHeldNotes(new Set());
          }}
          title="All Notes Off (silence hanging voices)"
          className="h-8 px-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-[10.5px] font-semibold flex items-center gap-1 shrink-0"
        >
          <OctagonX size={12} /> Panic
        </button>

        <button
          onClick={onClose}
          aria-label="Close Sound Gallery"
          className="w-8 h-8 grid place-items-center rounded-lg border border-white/12 text-white/60 hover:text-white hover:bg-white/10 shrink-0"
        >
          <X size={15} />
        </button>
      </div>

      {/* ── ENGINE & VIBE FILTER BARS ──────────────────────────────────────────── */}
      <div className="px-4 py-2 border-b border-white/10 bg-[#0D0E16] flex flex-col gap-2 flex-none">
        {/* Row 1: All 14 Engines */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" style={{ scrollbarWidth: 'none' }}>
          <button
            onClick={() => { setEngineFilter('all'); setCategoryFilter(null); }}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition-colors ${
              engineFilter === 'all' ? 'border-[#00DAF3] bg-[#00DAF3]/20 text-white' : 'border-white/10 text-white/55 hover:text-white'
            }`}
          >
            All <span className="font-mono text-[9.5px] opacity-70">{engineCounts.all}</span>
          </button>
          <button
            onClick={() => { setEngineFilter('synths'); setCategoryFilter(null); }}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition-colors ${
              engineFilter === 'synths' ? 'border-[#B84DFF] bg-[#B84DFF]/25 text-white' : 'border-white/10 text-white/55 hover:text-white'
            }`}
          >
            All Synths <span className="font-mono text-[9.5px] opacity-70">{engineCounts.synths}</span>
          </button>
          <div className="w-px h-4 bg-white/12 mx-0.5 shrink-0" />
          {AUDITION_ENGINES.map((eng) => {
            const active = engineFilter === eng.id;
            return (
              <button
                key={eng.id}
                onClick={() => { setEngineFilter(eng.id); setCategoryFilter(null); }}
                title={eng.shortRole}
                className="h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition-colors flex items-center gap-1"
                style={active
                  ? { borderColor: eng.accent, background: `${eng.accent}2A`, color: '#fff' }
                  : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.58)' }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: eng.accent }} />
                {eng.label}
                <span className="font-mono text-[9px] opacity-65">{engineCounts[eng.id] ?? 0}</span>
              </button>
            );
          })}
        </div>

        {/* Row 2: Search + Quick Vibe Filters + Category + Nav */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/35" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search presets (trance gate, 808, numetal, arp, supersaw, brass...)"
              className="w-72 h-8 pl-8 pr-7 rounded-lg bg-black/50 border border-white/12 text-[11.5px] text-white outline-none focus:border-[#00DAF3]/60"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
              >
                <X size={11} />
              </button>
            )}
          </div>

          <button
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`h-7 px-2.5 rounded-lg text-[10px] font-semibold border flex items-center gap-1 ${
              favoritesOnly ? 'border-amber-400 bg-amber-400/20 text-amber-200' : 'border-white/10 text-white/50 hover:text-white'
            }`}
          >
            <Star size={11} fill={favoritesOnly ? 'currentColor' : 'none'} /> Favs ({favorites.size})
          </button>

          {AUDITION_VIBES.map((v) => {
            const active = vibeFilter === v.id;
            return (
              <button
                key={v.id}
                onClick={() => { setVibeFilter(active ? null : v.id); setCategoryFilter(null); }}
                className="h-7 px-2.5 rounded-lg text-[10px] font-semibold border transition-colors"
                style={active
                  ? { borderColor: v.color, background: `${v.color}2A`, color: '#fff' }
                  : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.55)' }}
              >
                {v.label}
              </button>
            );
          })}

          {availableCategories.length > 1 && availableCategories.length <= 24 && (
            <select
              value={categoryFilter ?? ''}
              onChange={(e) => setCategoryFilter(e.target.value || null)}
              className="h-7 px-2 rounded-lg bg-black/50 border border-white/12 text-[10.5px] text-white/80 outline-none"
            >
              <option value="">All Categories ({availableCategories.length})</option>
              {availableCategories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}

          <div className="flex-1" />

          <span className="font-mono text-[10.5px] text-white/45">
            {filtered.length} matching
          </span>
          <div className="flex items-center gap-1">
            <button onClick={() => stepPreset(-1)} title="Previous preset (← / ↑)" className="h-7 px-2 rounded-lg border border-white/12 text-white/70 hover:text-white hover:bg-white/10 flex items-center gap-1 text-[10px]">
              <ChevronLeft size={12} /> Prev
            </button>
            <button onClick={pickRandomPreset} title="Random sound from current filter" className="h-7 px-2.5 rounded-lg border border-[#B84DFF]/45 bg-[#B84DFF]/15 text-[#E4C6FF] hover:bg-[#B84DFF]/25 flex items-center gap-1 text-[10px] font-semibold">
              <Shuffle size={11} /> Random
            </button>
            <button onClick={() => stepPreset(1)} title="Next preset (→ / ↓)" className="h-7 px-2 rounded-lg border border-white/12 text-white/70 hover:text-white hover:bg-white/10 flex items-center gap-1 text-[10px]">
              Next <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* ── MAIN WORKSPACE: PRESET GRID + LIVE AUDITION STAGE ──────────────────── */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Preset Cards Grid */}
        <div className="flex-1 min-w-0 overflow-y-auto p-4">
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {visibleItems.map((item) => {
              const isSelected = selected.uid === item.uid;
              const isFav = favorites.has(item.uid);
              const engAccent = AUDITION_ENGINE_MAP.get(item.engine)?.accent ?? accentFor(item.category);
              return (
                <div
                  key={item.uid}
                  role="button"
                  tabIndex={0}
                  onClick={() => armPreset(item)}
                  onDoubleClick={() => {
                    armPreset(item, false);
                    onAddTrackWithPreset(item.engine, item.presetId, item.name);
                    setAddedFlash(`Added “${item.name}” (${item.engineLabel}) to Song`);
                    setTimeout(() => setAddedFlash(null), 2200);
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') armPreset(item); }}
                  className="group text-left rounded-2xl overflow-hidden border transition-all cursor-pointer flex flex-col"
                  style={{
                    borderColor: isSelected ? engAccent : 'rgba(255,255,255,0.09)',
                    background: isSelected ? '#151824' : '#111219',
                    boxShadow: isSelected ? `0 0 0 1px ${engAccent}, 0 10px 26px rgba(0,0,0,0.45)` : undefined,
                  }}
                >
                  {/* Cover art banner */}
                  <div className="relative h-14 px-2.5 py-2 flex items-start justify-between" style={{ background: coverCss(item.name, item.category) }}>
                    <div className="flex items-center gap-1 flex-wrap">
                      <span
                        className="font-mono text-[8.5px] font-black tracking-wider px-1.5 py-0.5 rounded"
                        style={{ background: 'rgba(0,0,0,0.62)', color: engAccent, backdropFilter: 'blur(4px)' }}
                      >
                        {item.engineLabel}
                      </span>
                      {item.hasArp && (
                        <span className="font-mono text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500/85 text-black">
                          ARP
                        </span>
                      )}
                      {item.hasGate && (
                        <span className="font-mono text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-400/90 text-black">
                          GATED
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); armPreset(item, true); }}
                        title="Audition quick demo"
                        className="w-6 h-6 rounded-full grid place-items-center bg-black/55 text-white/80 hover:text-[#00DAF3] hover:bg-black/80"
                      >
                        <Play size={10} fill="currentColor" />
                      </button>
                      <button
                        onClick={(e) => toggleFavorite(item.uid, e)}
                        title={isFav ? 'Remove favorite' : 'Favorite this preset'}
                        className="w-6 h-6 rounded-full grid place-items-center bg-black/55 hover:bg-black/80"
                        style={{ color: isFav ? '#FBBF24' : 'rgba(255,255,255,0.55)' }}
                      >
                        <Star size={10} fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>

                  {/* Card body */}
                  <div className="p-2.5 flex-1 flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="text-[12.5px] font-bold text-white leading-tight line-clamp-2" title={item.name}>
                        {item.name}
                      </span>
                      {isSelected && (
                        <span className="text-[8px] font-mono uppercase font-bold px-1.5 py-0.5 rounded shrink-0" style={{ background: `${engAccent}2C`, color: engAccent }}>
                          {loadingUid === item.uid ? 'LOAD' : 'LIVE'}
                        </span>
                      )}
                    </div>
                    <div className="text-[9.5px] font-mono text-white/45 truncate">{item.category}</div>
                    {item.description && (
                      <p className="text-[10.5px] leading-snug text-white/55 line-clamp-2 mt-0.5">{item.description}</p>
                    )}
                    <div className="flex gap-1 flex-wrap mt-auto pt-1.5">
                      {item.tags.slice(0, 3).map((t) => (
                        <span key={t} className="font-mono text-[8.5px] text-white/40 border border-white/10 rounded px-1.5 py-0.5 truncate max-w-[92px]">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filtered.length > visibleLimit && (
            <div className="flex justify-center py-5">
              <button
                onClick={() => setVisibleLimit((n) => n + 180)}
                className="h-9 px-5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-[11.5px] font-semibold text-white/80"
              >
                Show more ({filtered.length - visibleLimit} remaining)
              </button>
            </div>
          )}

          {!filtered.length && (
            <div className="py-20 text-center text-white/40 text-[13px]">
              No presets match your current filters. Try clearing search or picking another engine.
            </div>
          )}
        </div>

        {/* ── RIGHT INSPECTOR & LIVE AUDITION DECK ────────────────────────────── */}
        <div className="w-[340px] border-l border-white/10 bg-[#0B0C13] flex flex-col overflow-y-auto flex-none p-3.5 gap-3">
          {/* Armed Preset Card */}
          <div className="rounded-2xl border overflow-hidden" style={{ borderColor: `${selectedAccent}55`, background: SURFACE }}>
            <div className="h-16 px-3 py-2 flex items-end justify-between" style={{ background: coverCss(selected.name, selected.category) }}>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[10px] font-black px-2 py-0.5 rounded bg-black/65" style={{ color: selectedAccent }}>
                  {selected.engineLabel}
                </span>
                {selected.hasArp && <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-500 text-black">ARP ON</span>}
                {selected.hasGate && <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-400 text-black">GATE ON</span>}
              </div>
              <button
                onClick={(e) => toggleFavorite(selected.uid, e)}
                className="w-7 h-7 rounded-full grid place-items-center bg-black/60"
                style={{ color: favorites.has(selected.uid) ? '#FBBF24' : 'rgba(255,255,255,0.65)' }}
              >
                <Star size={13} fill={favorites.has(selected.uid) ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="p-3 flex flex-col gap-2">
              <div>
                <div className="text-[15px] font-bold text-white leading-tight">{selected.name}</div>
                <div className="text-[10.5px] font-mono text-white/45 mt-0.5">
                  {selected.category} · {selectedEngineMeta?.shortRole}
                </div>
              </div>
              {selected.description && (
                <p className="text-[11px] leading-relaxed text-white/65">{selected.description}</p>
              )}
              <div className="flex items-center gap-1.5 pt-1">
                <button
                  onClick={() => hostRef.current?.playQuickPreview(selected)}
                  className="flex-1 h-8 rounded-lg font-semibold text-[11px] flex items-center justify-center gap-1.5 text-black"
                  style={{ background: selectedAccent }}
                >
                  <Play size={12} fill="currentColor" /> Play Demo Phrase
                </button>
                <button
                  onClick={() => stepPreset(-1)}
                  title="Previous preset"
                  className="w-8 h-8 rounded-lg border border-white/12 grid place-items-center text-white/70 hover:text-white hover:bg-white/10"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  onClick={() => stepPreset(1)}
                  title="Next preset"
                  className="w-8 h-8 rounded-lg border border-white/12 grid place-items-center text-white/70 hover:text-white hover:bg-white/10"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>

          {/* Live Oscilloscope + Mod/Sustain Telemetry */}
          <div className="rounded-xl border border-white/10 bg-black/50 p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[9.5px] font-mono text-white/45 px-0.5">
              <span>LIVE OUTPUT SCOPE</span>
              <span>MOD {modReadout}% · {sustainOn ? 'SUS ON' : 'SUS OFF'}</span>
            </div>
            <canvas ref={scopeRef} className="w-full h-16 rounded-lg block" />
          </div>

          {/* One-Key MIDI Chord Stamp */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Sliders size={11} /> One-Key MIDI Chord Stamp
              </span>
              {chordStampId && (
                <button onClick={() => setChordStampId(null)} className="text-[9.5px] text-[#00DAF3] hover:underline">
                  Reset
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {QUICK_CHORD_STAMPS.map((q) => {
                const active = chordStampId === q.id;
                return (
                  <button
                    key={q.label}
                    onClick={() => setChordStampId(q.id)}
                    className={`h-6 px-2 rounded text-[10px] font-mono border transition-colors ${
                      active ? 'border-[#00DAF3] bg-[#00DAF3]/20 text-white font-bold' : 'border-white/10 text-white/55 hover:text-white'
                    }`}
                  >
                    {q.label}
                  </button>
                );
              })}
            </div>
            <select
              value={chordStampId ?? ''}
              onChange={(e) => setChordStampId(e.target.value || null)}
              className="h-7 px-2 rounded-lg bg-black/50 border border-white/12 text-[10.5px] text-white/85 outline-none"
            >
              <option value="">Direct MIDI Notes (As Played)</option>
              {CHORD_FAMILIES.map((fam) => (
                <optgroup key={fam.id} label={fam.name}>
                  {CHORDS.filter((c) => chordFamily(c) === fam.id).map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.symbol || 'maj'})</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Looping MIDI Scoring / Rock / Metal / Nu-Metal Progression Auditioner */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Music2 size={11} /> Audition With MIDI Progression
              </span>
              <span className="text-[9px] font-mono text-white/35">{MIDI_PRESETS.length} grooves</span>
            </div>
            <select
              value={loopMidiPresetId}
              onChange={(e) => setLoopMidiPresetId(e.target.value)}
              className="h-7 px-2 rounded-lg bg-black/50 border border-white/12 text-[10.5px] text-white/85 outline-none"
            >
              {groupedMidiPresets.map((grp) => (
                <optgroup key={grp.id} label={`${grp.label} (${grp.items.length})`}>
                  {grp.items.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} — {p.style}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <select
                value={loopRootPc}
                onChange={(e) => setLoopRootPc(Number(e.target.value))}
                title="Root key for audition loop"
                className="h-7 px-2 rounded-lg bg-black/50 border border-white/12 text-[10.5px] font-mono text-white outline-none"
              >
                {NOTE_NAMES_SHARP.map((n, pc) => <option key={n} value={pc}>Key: {n}</option>)}
              </select>
              <button
                onClick={() => setLoopBlockMode((v) => !v)}
                title="Styled plays genre rhythms (chug, gallop, jazz comp, ostinato); Block holds sustained chords (ideal for Arp & Gated synths)"
                className={`h-7 px-2 rounded-lg border text-[10px] font-semibold ${
                  loopBlockMode ? 'border-amber-400/50 bg-amber-400/15 text-amber-200' : 'border-white/12 text-white/60 hover:text-white'
                }`}
              >
                {loopBlockMode ? 'Block' : 'Styled'}
              </button>
              <button
                onClick={toggleProgressionLoop}
                className={`flex-1 h-7 rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1.5 ${
                  loopPlaying
                    ? 'bg-rose-500/25 border border-rose-400/60 text-rose-200'
                    : 'bg-[#00DAF3]/20 border border-[#00DAF3]/50 text-[#00DAF3] hover:bg-[#00DAF3]/30'
                }`}
              >
                {loopPlaying ? <><Square size={10} fill="currentColor" /> Stop Loop</> : <><Play size={10} fill="currentColor" /> Loop MIDI</>}
              </button>
            </div>
          </div>

          {/* Commit Selected Preset Into Song */}
          <div className="mt-auto flex flex-col gap-1.5 pt-1">
            {addedFlash && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-[10.5px] flex items-center gap-1.5">
                <Check size={12} /> {addedFlash}
              </div>
            )}
            <button
              onClick={handleAddToSong}
              className="w-full h-9 rounded-xl font-bold text-[11.5px] text-white flex items-center justify-center gap-1.5 shadow-lg"
              style={{ background: 'linear-gradient(135deg, #6B0099, #B84DFF)' }}
            >
              <Plus size={14} /> Add “{selected.name.slice(0, 20)}” to Song
            </button>
            {canLoadOnActive && (
              <button
                onClick={handleLoadOnActive}
                className="w-full h-8 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-white/85"
              >
                Load onto Active Track ({activeTrack?.name})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── BOTTOM LIVE 2.5-OCTAVE PIANO & MIDI MONITOR STRIP ──────────────────── */}
      <div className="h-[104px] border-t border-white/10 bg-[#07080C] px-4 py-2 flex items-center gap-3 flex-none">
        <div className="flex flex-col gap-1 shrink-0 w-36">
          <div className="text-[10px] font-black uppercase tracking-wider text-white/55">Live Keyboard</div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setBaseOctave((o) => Math.max(1, o - 1))}
              className="h-6 px-2 rounded border border-white/12 text-[10px] font-mono text-white/70 hover:text-white hover:bg-white/10"
            >
              Oct −
            </button>
            <span className="font-mono text-[11px] font-bold text-white px-1.5">C{baseOctave}</span>
            <button
              onClick={() => setBaseOctave((o) => Math.min(6, o + 1))}
              className="h-6 px-2 rounded border border-white/12 text-[10px] font-mono text-white/70 hover:text-white hover:bg-white/10"
            >
              Oct +
            </button>
          </div>
          <div className="text-[9px] text-white/35 leading-tight">
            MIDI keys, Z–M / Q–P, or click keys · ←/→ steps presets
          </div>
        </div>

        {/* Interactive Piano */}
        <div className="relative flex-1 h-full rounded-xl overflow-hidden border border-white/12 bg-black">
          <div className="flex h-full w-full">
            {whiteKeys.map((k) => {
              const down = heldNotes.has(k.midi);
              return (
                <button
                  key={k.midi}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    hostRef.current?.noteOn(k.midi, 108);
                    setHeldNotes((prev) => { const next = new Set(prev); next.add(k.midi); return next; });
                    setLastMidiInfo(`Key ${midiNoteName(k.midi)}`);
                  }}
                  onPointerUp={() => {
                    hostRef.current?.noteOff(k.midi);
                    setHeldNotes((prev) => { const next = new Set(prev); next.delete(k.midi); return next; });
                  }}
                  onPointerCancel={() => {
                    hostRef.current?.noteOff(k.midi);
                    setHeldNotes((prev) => { const next = new Set(prev); next.delete(k.midi); return next; });
                  }}
                  className="relative flex-1 h-full border-r border-black/35 flex items-end justify-center pb-1 transition-colors"
                  style={{
                    background: down ? selectedAccent : 'linear-gradient(180deg, #ECEEF5 0%, #D8DCE8 100%)',
                    color: down ? '#050608' : '#555A6E',
                  }}
                >
                  {k.label && <span className="font-mono text-[9px] font-bold">{k.label}</span>}
                </button>
              );
            })}
          </div>
          {/* Black keys positioned accurately over white key boundaries */}
          {pianoKeys.map((k) => {
            if (!k.black) return null;
            const whitesBefore = pianoKeys.filter((x) => !x.black && x.midi < k.midi).length;
            const leftPct = (whitesBefore / whiteKeys.length) * 100;
            const widthPct = (0.62 / whiteKeys.length) * 100;
            const down = heldNotes.has(k.midi);
            return (
              <button
                key={k.midi}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  hostRef.current?.noteOn(k.midi, 108);
                  setHeldNotes((prev) => { const next = new Set(prev); next.add(k.midi); return next; });
                  setLastMidiInfo(`Key ${midiNoteName(k.midi)}`);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  hostRef.current?.noteOff(k.midi);
                  setHeldNotes((prev) => { const next = new Set(prev); next.delete(k.midi); return next; });
                }}
                onPointerCancel={() => {
                  hostRef.current?.noteOff(k.midi);
                  setHeldNotes((prev) => { const next = new Set(prev); next.delete(k.midi); return next; });
                }}
                className="absolute top-0 h-[60%] rounded-b-md border border-black/80 shadow-md z-10 transition-colors"
                style={{
                  left: `${leftPct - widthPct / 2}%`,
                  width: `${widthPct}%`,
                  background: down ? selectedAccent : 'linear-gradient(180deg, #1E202B 0%, #0D0E14 100%)',
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
