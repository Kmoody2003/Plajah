// ProgressionBrowser — unified MIDI Scoring & Chord Progression Library.
//
// Two tabs:
//   1. MIDI Scoring Presets (138 chromatic, rhythmically voiced progressions organized by
//      Genre, Emotion, Era, and Style across Nu-Metal, Metal, Rock, Cinema, Jazz, Blues,
//      EDM, Hip-Hop, R&B & Classical — insertable as styled rhythm OR clean block chords).
//   2. Diatonic Progressions (56 scale-degree progressions from progressionRepo).
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Music2, Plus, Sparkles } from 'lucide-react';
import { allProgressions, progressionsByGenre, searchProgressions, genreFacets, tagsFor, type Genre } from '../../../../services/melos/progressionRepo';
import { progressionChords } from '../../../../services/melos/composition/progressionToClip';
import {
  MIDI_EMOTION_LABELS,
  MIDI_ERA_LABELS,
  MIDI_GENRE_LABELS,
  MIDI_PRESETS,
  filterMidiPresets,
  midiPresetChordSymbols,
  midiPresetFacets,
  type MidiEmotion,
  type MidiEra,
  type MidiGenre,
} from '../../../../services/melos/midiPresets';

const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

interface Props {
  /** Insert a diatonic progression from progressionRepo. */
  onInsert: (progId: string, rootPc: number, seventh: boolean) => void;
  /** Insert a chromatic MIDI scoring preset (with optional block-chord override). */
  onInsertMidiPreset?: (presetId: string, rootPc: number, blockMode: boolean) => void;
  onClose: () => void;
  /** Track or clip name shown in the header. */
  target?: string;
  /** Default root key (0=C..11=B). */
  initialRootPc?: number;
}

export default function ProgressionBrowser({ onInsert, onInsertMidiPreset, onClose, target, initialRootPc = 0 }: Props) {
  const [tab, setTab] = useState<'midi' | 'diatonic'>(onInsertMidiPreset ? 'midi' : 'diatonic');
  const [rootPc, setRootPc] = useState(initialRootPc);
  const [query, setQuery] = useState('');

  // Tab 1: MIDI Scoring Presets state
  const [midiGenre, setMidiGenre] = useState<MidiGenre | 'all'>('all');
  const [midiEmotion, setMidiEmotion] = useState<MidiEmotion | 'all'>('all');
  const [midiEra, setMidiEra] = useState<MidiEra | 'all'>('all');
  const [blockMode, setBlockMode] = useState(false);
  const midiFacets = useMemo(() => midiPresetFacets(), []);

  const midiList = useMemo(
    () => filterMidiPresets({ genre: midiGenre, emotion: midiEmotion, era: midiEra, query }),
    [midiGenre, midiEmotion, midiEra, query],
  );

  // Tab 2: Diatonic Progressions state
  const [genre, setGenre] = useState<Genre | 'all'>('all');
  const [seventh, setSeventh] = useState(false);
  const facets = useMemo(() => genreFacets(), []);

  const diatonicList = useMemo(() => {
    return query.trim() ? searchProgressions(query) : (genre === 'all' ? allProgressions() : progressionsByGenre(genre));
  }, [genre, query]);

  return createPortal(
    <div className="fixed inset-0 z-[220] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/75 backdrop-blur-md" />
      <div className="relative w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#100e16] border border-white/10 rounded-3xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-white/8 gap-3">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.35em] text-white/30">
              MIDI Scoring &amp; Chord Library{target ? ` · ${target}` : ''}
            </p>
            <h3 className="text-base font-black tracking-tight text-white">
              Insert MIDI presets &amp; chord progressions
            </h3>
          </div>
          {onInsertMidiPreset && (
            <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] border border-white/10 p-0.5 shrink-0">
              <button
                onClick={() => setTab('midi')}
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors ${
                  tab === 'midi' ? 'bg-[#8B5CFF] text-white' : 'text-white/50 hover:text-white'
                }`}
              >
                <Sparkles size={11} /> Scoring &amp; Rock/Metal ({MIDI_PRESETS.length})
              </button>
              <button
                onClick={() => setTab('diatonic')}
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors ${
                  tab === 'diatonic' ? 'bg-[#8B5CFF] text-white' : 'text-white/50 hover:text-white'
                }`}
              >
                Diatonic ({allProgressions().length})
              </button>
            </div>
          )}
          <button onClick={onClose} className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-white/70 shrink-0"><X size={15} /></button>
        </div>

        {/* Controls: key + mode toggle + search */}
        <div className="px-6 py-3 border-b border-white/8 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-[9px] font-black uppercase tracking-widest text-white/30 mr-1">Key</span>
            <select value={rootPc} onChange={(e) => setRootPc(+e.target.value)}
              className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none focus:border-[#8B5CFF]/60">
              {KEYS.map((k, i) => <option key={k} value={i} className="bg-[#100e16]">{k}</option>)}
            </select>
          </div>

          {tab === 'midi' ? (
            <>
              <button
                onClick={() => setBlockMode((v) => !v)}
                title="Switch between the preset's signature rhythm pattern (chugs, comping, arps) or clean sustained block chords for painting"
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-colors ${
                  blockMode ? 'bg-[#00DAF3]/15 border-[#00DAF3]/50 text-[#00DAF3]' : 'bg-[#8B5CFF]/20 border-[#8B5CFF]/55 text-[#D0BCFF]'
                }`}
              >
                {blockMode ? 'Block Chords' : 'Styled Pattern'}
              </button>
              <select
                aria-label="Filter by Emotion"
                value={midiEmotion}
                onChange={(e) => setMidiEmotion(e.target.value as MidiEmotion | 'all')}
                className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-white/85 outline-none focus:border-[#8B5CFF]/60"
              >
                <option value="all" className="bg-[#100e16]">All Emotions</option>
                {midiFacets.emotions.map((em) => (
                  <option key={em.emotion} value={em.emotion} className="bg-[#100e16]">
                    {em.label} ({em.count})
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by Era"
                value={midiEra}
                onChange={(e) => setMidiEra(e.target.value as MidiEra | 'all')}
                className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-white/85 outline-none focus:border-[#8B5CFF]/60"
              >
                <option value="all" className="bg-[#100e16]">All Eras</option>
                {midiFacets.eras.map((er) => (
                  <option key={er.era} value={er.era} className="bg-[#100e16]">
                    {er.label} ({er.count})
                  </option>
                ))}
              </select>
            </>
          ) : (
            <button onClick={() => setSeventh((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-colors ${seventh ? 'bg-[#8B5CFF]/20 border-[#8B5CFF]/60 text-[#D0BCFF]' : 'border-white/10 text-white/50 hover:text-white'}`}>
              {seventh ? '7th chords' : 'Triads'}
            </button>
          )}

          <div className="relative flex-1 min-w-[140px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/25" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === 'midi' ? 'Search nu-metal, deftones, noir, bebop, dark…' : 'Search progressions…'}
              className="w-full bg-white/5 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs font-medium text-white placeholder:text-white/25 outline-none focus:border-[#8B5CFF]/60" />
          </div>
        </div>

        {/* Genre facets */}
        {tab === 'midi' ? (
          <div className="px-6 py-2.5 border-b border-white/8 flex flex-wrap gap-1.5">
            <button onClick={() => setMidiGenre('all')}
              className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${midiGenre === 'all' ? 'bg-white text-black border-white' : 'border-white/12 text-white/45 hover:text-white'}`}>
              All <span className="opacity-55">{MIDI_PRESETS.length}</span>
            </button>
            {midiFacets.genres.map((f) => (
              <button key={f.genre} onClick={() => setMidiGenre(f.genre)}
                className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${midiGenre === f.genre ? 'bg-[#8B5CFF] text-white border-[#8B5CFF]' : 'border-white/12 text-white/45 hover:text-white'}`}>
                {f.label} <span className="opacity-55">{f.count}</span>
              </button>
            ))}
          </div>
        ) : !query.trim() && (
          <div className="px-6 py-2.5 border-b border-white/8 flex flex-wrap gap-1.5">
            <button onClick={() => setGenre('all')}
              className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${genre === 'all' ? 'bg-white text-black border-white' : 'border-white/12 text-white/45 hover:text-white'}`}>All</button>
            {facets.map((f) => (
              <button key={f.genre} onClick={() => setGenre(f.genre)}
                className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${genre === f.genre ? 'bg-[#8B5CFF] text-white border-[#8B5CFF]' : 'border-white/12 text-white/45 hover:text-white'}`}>
                {f.genre} <span className="opacity-50">{f.count}</span>
              </button>
            ))}
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-2">
          {tab === 'midi' ? (
            midiList.length === 0 ? (
              <div className="py-16 text-center text-white/25"><Music2 size={28} className="mx-auto mb-3" /><p className="text-[10px] font-black uppercase tracking-widest">No MIDI scoring presets match</p></div>
            ) : midiList.map((preset) => {
              const symbols = midiPresetChordSymbols(preset, rootPc);
              return (
                <button
                  key={preset.id}
                  onClick={() => {
                    onInsertMidiPreset?.(preset.id, rootPc, blockMode);
                    onClose();
                  }}
                  className="group w-full text-left px-3 py-3 rounded-2xl hover:bg-white/[0.05] border border-transparent hover:border-white/10 transition-colors flex items-start gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-black text-white tracking-tight">{preset.name}</span>
                      <span className="text-[8px] font-black uppercase tracking-widest text-[#D0BCFF] bg-[#8B5CFF]/15 border border-[#8B5CFF]/30 rounded-full px-1.5 py-0.5">
                        {MIDI_GENRE_LABELS[preset.genre]}
                      </span>
                      <span className="text-[8px] font-bold uppercase tracking-wider text-[#00DAF3]/80 bg-[#00DAF3]/10 border border-[#00DAF3]/25 rounded-full px-1.5 py-0.5">
                        {preset.style}
                      </span>
                      <span className="text-[8px] font-mono text-white/45 bg-white/[0.04] border border-white/10 rounded-full px-1.5 py-0.5">
                        {MIDI_ERA_LABELS[preset.era]} · {preset.bpm} BPM
                      </span>
                      {preset.emotions.map((em) => (
                        <span key={em} className="text-[8px] font-bold uppercase tracking-wider text-amber-300/80 bg-amber-400/10 border border-amber-400/20 rounded-full px-1.5 py-0.5">
                          {MIDI_EMOTION_LABELS[em]}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-white/45 mt-1 leading-snug">{preset.description}</p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {symbols.slice(0, 12).map((sym, i) => (
                        <span key={i} className="text-[10px] font-mono font-bold text-white/80 bg-white/[0.05] border border-white/10 rounded px-1.5 py-0.5">{sym}</span>
                      ))}
                      {symbols.length > 12 && <span className="text-[10px] text-white/35 px-1">+{symbols.length - 12}</span>}
                    </div>
                  </div>
                  <span className="shrink-0 mt-1 w-8 h-8 rounded-full grid place-items-center bg-white/5 text-white/30 group-hover:bg-[#8B5CFF] group-hover:text-white transition-colors"><Plus size={15} /></span>
                </button>
              );
            })
          ) : diatonicList.length === 0 ? (
            <div className="py-16 text-center text-white/25"><Music2 size={28} className="mx-auto mb-3" /><p className="text-[10px] font-black uppercase tracking-widest">No progressions match</p></div>
          ) : diatonicList.map((p) => {
            const chords = progressionChords(p.id, rootPc, seventh);
            return (
              <button key={p.id} onClick={() => { onInsert(p.id, rootPc, seventh); onClose(); }}
                className="group w-full text-left px-3 py-3 rounded-2xl hover:bg-white/[0.05] border border-transparent hover:border-white/10 transition-colors flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-white tracking-tight">{p.name}</span>
                    {tagsFor(p.id).slice(0, 3).map((g) => <span key={g} className="text-[8px] font-black uppercase tracking-widest text-[#D0BCFF]/70 bg-[#8B5CFF]/10 border border-[#8B5CFF]/25 rounded-full px-1.5 py-0.5">{g}</span>)}
                    <span className="text-[8px] font-black uppercase tracking-widest text-white/25">{p.mode}</span>
                  </div>
                  <p className="text-[11px] text-white/45 mt-0.5 leading-snug">{p.character}</p>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {chords.map((c, i) => <span key={i} className="text-[10px] font-mono font-bold text-white/70 bg-white/[0.04] border border-white/8 rounded px-1.5 py-0.5">{c.symbol}</span>)}
                  </div>
                </div>
                <span className="shrink-0 mt-1 w-8 h-8 rounded-full grid place-items-center bg-white/5 text-white/30 group-hover:bg-[#8B5CFF] group-hover:text-white transition-colors"><Plus size={15} /></span>
              </button>
            );
          })}
        </div>
        <div className="px-6 py-2.5 border-t border-white/8 text-center">
          <p className="text-[9px] font-bold text-white/25 uppercase tracking-widest">
            {tab === 'midi'
              ? 'Inserts chromatic MIDI chords with styled rhythm or sustained blocks · paint & edit freely in the piano roll'
              : 'Inserts one bar per chord at the playhead · edit in the piano roll after'}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
