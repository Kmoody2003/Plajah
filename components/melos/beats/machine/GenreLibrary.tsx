// Genre drum patterns, browsed like the drummer library: pick one (click or arrow keys), hear it
// on the kit loaded in MEKA with Preview on (it stays on and follows you down the list), then add
// it as a new pattern or put it into the current one, which keeps a copy of what it had.

import React, { useEffect, useRef, useState } from 'react';
import { Play, Sparkles, Square, X } from 'lucide-react';
import { GENRE_PRESETS, type GenrePreset } from '../../../../services/melos/beats/genrePresets';
import { previewModeOn, setPreviewMode } from '../../../../services/melos/beats/drummers/kitAudition';
import type { Audition } from '../../../../services/melos/beats/drummers/audition';
import type { PresetPlacement } from '../../../../services/melos/beats/presetPlacement';
import type { Pattern } from '../../../../services/melos/beats/grooveDoc';
import { DrumPatternThumb } from '../PatternThumb';

const ACCENT = '#00DAF3';

interface GenreLibraryProps {
  /** One-bar thumbnail per preset (cached by the caller). */
  thumb: (g: GenrePreset) => Pattern;
  onPreviewKit: (g: GenrePreset) => Audition;
  onApply: (g: GenrePreset, placement: PresetPlacement) => void;
  /** Current pattern's name when it can take a genre pattern (it's in Group A), else null. */
  replaceName: string | null;
  onClose: () => void;
}

export const GenreLibrary: React.FC<GenreLibraryProps> = ({ thumb, onPreviewKit, onApply, replaceName, onClose }) => {
  const [id, setId] = useState(GENRE_PRESETS[0]?.id ?? '');
  const g = GENRE_PRESETS.find((x) => x.id === id) ?? GENRE_PRESETS[0];
  const [previewing, setPreviewing] = useState(previewModeOn());
  const audition = useRef<{ a: Audition; key: string } | null>(null);
  const stopAudio = () => { audition.current?.a.stop(); audition.current = null; };
  useEffect(() => {
    if (!previewing || !g) { stopAudio(); return; }
    if (audition.current?.key === g.id) return;
    stopAudio();
    audition.current = { a: onPreviewKit(g), key: g.id };
  }, [previewing, g?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopAudio(), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { rootRef.current?.focus(); }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = Math.max(0, GENRE_PRESETS.findIndex((x) => x.id === g?.id));
    const next = GENRE_PRESETS[Math.max(0, Math.min(GENRE_PRESETS.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    setId(next.id);
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-preset="${next.id}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  const apply = (placement: PresetPlacement) => { stopAudio(); if (g) onApply(g, placement); };

  return (
    <div ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}
      className="absolute z-50 top-7 right-0 w-[340px] max-w-[94vw] rounded-xl border border-white/12 bg-[#0c0d12] shadow-2xl p-2 flex flex-col gap-1.5 outline-none">
      <div className="flex items-center gap-1.5 px-1">
        <Sparkles size={11} style={{ color: ACCENT }} />
        <span className="text-[11px] font-bold text-white">Genre patterns</span>
        <button onClick={() => { stopAudio(); onClose(); }} className="ml-auto w-5 h-5 grid place-items-center rounded-md text-white/40 hover:text-white" aria-label="Close"><X size={11} /></button>
      </div>
      <div ref={listRef} className="max-h-72 overflow-y-auto flex flex-col gap-0.5 pr-1">
        {GENRE_PRESETS.map((x) => {
          const on = x.id === g?.id;
          return (
            <button key={x.id} data-preset={x.id} onClick={() => setId(x.id)} aria-pressed={on}
              className="w-full text-left px-2 py-1.5 rounded-lg border transition-colors"
              style={on ? { background: `${ACCENT}14`, borderColor: `${ACCENT}88` } : { borderColor: 'transparent' }}>
              {on && <DrumPatternThumb pattern={thumb(x)} bpm={x.bpm} style={{ marginBottom: 6 }} />}
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[12px] font-bold text-white">{x.name}</span>
                <span className="text-[9px] font-mono text-white/35 shrink-0">{x.bpm} BPM</span>
              </div>
              {on && <div className="text-[10px] text-white/45 leading-snug mt-0.5 px-1">{x.hint}</div>}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1">
        <button onClick={() => { const on = !previewing; setPreviewMode(on); setPreviewing(on); }} aria-pressed={previewing}
          title={previewing ? 'Preview is on: each pattern you move to plays on your kit. Click to turn it off' : 'Turn preview on: each pattern plays on the kit loaded in MEKA as you move through them (arrow keys work too)'}
          className="h-7 px-2 rounded-lg text-[10.5px] font-bold border flex items-center gap-1 whitespace-nowrap shrink-0"
          style={previewing ? { background: `${ACCENT}33`, borderColor: ACCENT, color: '#fff' } : { borderColor: `${ACCENT}aa`, color: ACCENT }}>
          {previewing ? <Square size={10} /> : <Play size={10} />} {previewing ? 'Preview on' : 'Preview'}
        </button>
        <button onClick={() => apply('new')} title="Adds it as a new pattern; your current pattern is untouched"
          className="h-7 px-2.5 rounded-lg text-[10.5px] font-bold whitespace-nowrap shrink-0" style={{ background: ACCENT, color: '#000' }}>Add as new</button>
        <button onClick={() => apply('replace')} disabled={!replaceName}
          title={replaceName ? `Puts it into "${replaceName}"; "${replaceName} (before)" keeps what it had` : 'Genre patterns play Group A; the current pattern is in another Group'}
          className="h-7 px-2 rounded-lg text-[10.5px] font-semibold border truncate min-w-0 flex-1 disabled:opacity-40" style={{ borderColor: `${ACCENT}aa`, color: ACCENT }}>
          Replace {replaceName ?? 'current'}
        </button>
      </div>
      <p className="text-[9px] text-white/35 leading-tight m-0 px-1">Replacing keeps a copy of the old pattern ("… (before)"). Sets the song's tempo and swing to the genre's.</p>
    </div>
  );
};
