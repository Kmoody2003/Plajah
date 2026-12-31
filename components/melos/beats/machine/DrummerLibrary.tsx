// MEKA's drummer library: pick a style family, a groove and the drummer who plays it, and they
// perform it into the current Group as a 4-, 8- or 16-bar phrase — their swing, push and lean,
// accents and ghost notes, hat work, fills at the end of the phrase and a crash after. The kit can
// be the style's era kit (drum-machine or early-sampler character, instant), the recorded MEKA kit
// that suits it, or whatever kit is already in the Group (the default). "Another take" plays it
// again, differently. Preview is a mode: once on, every groove you move to (click, or the arrow
// keys) plays at once, on the kit loaded in MEKA unless you pick the era or recorded kit. Adding
// asks where it goes: new patterns, or into the current pattern with a copy of what it held.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Drum, Play, RefreshCw, Square, X } from 'lucide-react';
import { DRUMMER_PRESETS, drummerPreviewPattern, type DrummerPreset } from '../../../../services/melos/beats/drummers/library';
import { STYLE_FAMILIES } from '../../../../services/melos/beats/drummers/styles';
import { eraKitById } from '../../../../services/melos/beats/drummers/eraKits';
import { startAudition, type Audition } from '../../../../services/melos/beats/drummers/audition';
import { previewModeOn, setPreviewMode } from '../../../../services/melos/beats/drummers/kitAudition';
import type { PresetPlacement } from '../../../../services/melos/beats/presetPlacement';
import type { StyleFamilyId } from '../../../../services/melos/beats/drummers/performer';
import { DrumPatternThumb } from '../PatternThumb';

const ACCENT = '#FFB86B';
const RECORDED_NAME: Record<string, string> = {
  swirly: 'Swirly Kit', 'big-rusty': 'Big Rusty Kit', unruly: 'Unruly Kit', naked: 'Naked Kit', drskit: 'DRS Kit', gogodze: 'Gogodze 73',
};

export type DrummerKitChoice = 'era' | 'recorded' | 'keep';
export interface DrummerChoice { preset: DrummerPreset; kit: DrummerKitChoice; bars: 4 | 8 | 16; bpm: number; seed: number; setTempo: boolean; placement?: PresetPlacement }

const previews = new Map<string, ReturnType<typeof drummerPreviewPattern>>();
const preview = (p: DrummerPreset) => { let v = previews.get(p.id); if (!v) { v = drummerPreviewPattern(p); previews.set(p.id, v); } return v; };

interface DrummerLibraryProps {
  group: string;
  busy?: string | null;
  onApply: (c: DrummerChoice) => void;
  onClose: () => void;
  /** Preview on the kit loaded in MEKA (the Group's own pads). */
  onPreviewKit?: (preset: DrummerPreset, bpm: number, bars: number) => Audition;
  /** The current pattern's name when a preset can replace it (it's in this Group), else null. */
  replaceName?: string | null;
}

export const DrummerLibrary: React.FC<DrummerLibraryProps> = ({ group, busy, onApply, onClose, onPreviewKit, replaceName }) => {
  const [family, setFamily] = useState<StyleFamilyId>('hiphop');
  const list = useMemo(() => DRUMMER_PRESETS.filter((p) => p.family.id === family), [family]);
  const [presetId, setPresetId] = useState(list[0]?.id ?? '');
  const preset = list.find((p) => p.id === presetId) ?? list[0];
  const [kit, setKit] = useState<DrummerKitChoice>('keep');
  const [bars, setBars] = useState<4 | 8 | 16 | 0>(0); // 0 = the drummer's own phrase
  const [bpm, setBpm] = useState<number | null>(null);
  const [setTempo, setSetTempo] = useState(true);
  const era = preset ? eraKitById(preset.kit) : undefined;
  const kitChoice: DrummerKitChoice = kit === 'recorded' && !preset?.recorded ? 'era' : kit;
  const tempo = preset ? Math.max(preset.tempo[0], Math.min(preset.tempo[1], bpm ?? preset.bpm)) : 120;
  const phrase = preset ? (bars || Math.max(4, preset.drummer.fills.every)) as 4 | 8 | 16 : 4;
  // Preview mode: while it's on, whatever groove is selected plays, and moving to another (or
  // changing kit, tempo or phrase) switches straight to it. It stays on between visits.
  const audition = useRef<{ a: Audition; key: string } | null>(null);
  const [previewing, setPreviewing] = useState(previewModeOn());
  const stopAudio = () => { const cur = audition.current; audition.current = null; cur?.a.stop(); };
  const playKey = preset ? `${preset.id}|${tempo}|${phrase}|${kitChoice}` : '';
  useEffect(() => {
    if (!previewing || !preset) { stopAudio(); return; }
    if (audition.current?.key === playKey) return;
    stopAudio();
    const a = kitChoice === 'keep' && onPreviewKit ? onPreviewKit(preset, tempo, phrase) : startAudition(preset, tempo, phrase);
    audition.current = { a, key: playKey };
  }, [previewing, playKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { audition.current?.a.stop(); audition.current = null; }, []);
  const togglePreview = () => { const on = !previewing; setPreviewMode(on); setPreviewing(on); };
  const apply = (placement: PresetPlacement) => { stopAudio(); if (preset) onApply({ preset, kit: kitChoice, bars: phrase, bpm: tempo, seed: (Math.random() * 2 ** 31) | 0, setTempo, placement }); };
  // Up/down arrows step through the list (and preview each one when preview is on).
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { rootRef.current?.focus(); }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    const i = Math.max(0, list.findIndex((p) => p.id === preset?.id));
    const next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    setPresetId(next.id); setBpm(null);
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-preset="${next.id}"]`)?.scrollIntoView({ block: 'nearest' }));
  };

  const chip = (on: boolean) => (on ? { background: `${ACCENT}33`, borderColor: ACCENT, color: '#fff' } : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.55)' });

  return (
    <div ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown} className="absolute z-50 top-7 right-0 w-[460px] max-w-[94vw] rounded-xl border border-white/12 bg-[#0c0d12] shadow-2xl p-2.5 flex flex-col gap-2 outline-none" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5">
        <Drum size={12} style={{ color: ACCENT }} />
        <span className="text-[11px] font-bold text-white">Drummers</span>
        <span className="text-[9.5px] text-white/40">{DRUMMER_PRESETS.length} grooves, each played by a drummer with their own feel</span>
        <button onClick={() => { stopAudio(); onClose(); }} className="ml-auto w-5 h-5 grid place-items-center rounded-md text-white/40 hover:text-white" aria-label="Close"><X size={11} /></button>
      </div>

      <div className="flex flex-wrap gap-1">
        {STYLE_FAMILIES.map((f) => (
          <button key={f.id} title={f.blurb} onClick={() => { setFamily(f.id); setPresetId(''); setBpm(null); }} className="h-5 px-2 rounded-full text-[9.5px] border" style={chip(family === f.id)}>{f.name}</button>
        ))}
      </div>

      <div ref={listRef} className="max-h-56 overflow-y-auto flex flex-col gap-0.5 pr-1">
        {list.map((p) => (
          <button key={p.id} data-preset={p.id} onClick={() => { setPresetId(p.id); setBpm(null); }}
            className="text-left rounded-lg px-2 py-1.5 border transition"
            style={p.id === preset?.id ? { background: `${ACCENT}1f`, borderColor: `${ACCENT}aa` } : { borderColor: 'transparent' }}>
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-semibold text-white">{p.groove.name}</span>
              <span className="text-[10px] text-white/70">· {p.drummer.name}</span>
              <span className="ml-auto text-[9px] font-mono text-white/40">{p.tempo[0]}–{p.tempo[1]} BPM</span>
            </div>
            {p.id === preset?.id && (
              <>
                <DrumPatternThumb pattern={preview(p)} bpm={p.bpm} style={{ margin: '4px 0' }} />
                <p className="text-[10px] leading-snug text-white/55 m-0">{p.groove.hint}</p>
                <p className="text-[10px] leading-snug m-0 mt-0.5" style={{ color: `${ACCENT}dd` }}>{p.drummer.name}: {p.drummer.blurb}</p>
              </>
            )}
          </button>
        ))}
      </div>

      {preset && (
        <div className="grid grid-cols-[52px_1fr] gap-x-2 gap-y-1.5 items-center">
          <span className="text-[9px] uppercase tracking-wider text-white/40">Kit</span>
          <div className="flex flex-wrap gap-1">
            <button title="Play it on the kit loaded in MEKA (this Group's pads) — nothing about your sounds changes" onClick={() => setKit('keep')} className="h-5 px-2 rounded-md text-[9.5px] border" style={chip(kitChoice === 'keep')}>My kit (loaded in MEKA)</button>
            <button title={`${era?.blurb ?? ''} Adding it loads this kit into the Group.`} onClick={() => setKit('era')} className="h-5 px-2 rounded-md text-[9.5px] border" style={chip(kitChoice === 'era')}>{era?.name ?? 'Era kit'}</button>
            {preset.recorded && <button title="A recorded MEKA kit: velocity layers and round robins" onClick={() => setKit('recorded')} className="h-5 px-2 rounded-md text-[9.5px] border" style={chip(kitChoice === 'recorded')}>{RECORDED_NAME[preset.recorded] ?? preset.recorded} (recorded)</button>}
          </div>
          <span className="text-[9px] uppercase tracking-wider text-white/40">Phrase</span>
          <div className="flex flex-wrap items-center gap-1">
            <button onClick={() => setBars(0)} className="h-5 px-2 rounded-md text-[9.5px] border" style={chip(bars === 0)}>Their fills ({Math.max(4, preset.drummer.fills.every)} bars)</button>
            {([4, 8, 16] as const).map((b) => <button key={b} onClick={() => setBars(b)} className="h-5 px-2 rounded-md text-[9.5px] border" style={chip(bars === b)}>{b}</button>)}
          </div>
          <span className="text-[9px] uppercase tracking-wider text-white/40">Tempo</span>
          <div className="flex items-center gap-2">
            <input type="range" min={preset.tempo[0]} max={preset.tempo[1]} value={tempo} onChange={(e) => setBpm(Number(e.target.value))} className="flex-1 accent-[#FFB86B]" />
            <span className="text-[10px] font-mono text-white/70 w-14">{tempo} BPM</span>
            <label className="flex items-center gap-1 text-[9.5px] text-white/50">
              <input type="checkbox" checked={setTempo} onChange={(e) => setSetTempo(e.target.checked)} className="accent-[#FFB86B]" /> Set tempo
            </label>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <button onClick={togglePreview} disabled={!preset} aria-pressed={previewing} title={previewing ? 'Preview is on: every groove you move to plays. Click to turn it off' : 'Turn preview on: each groove plays as you move through them (arrow keys work too)'} className="h-7 px-2.5 rounded-lg text-[10.5px] font-bold border flex items-center gap-1 disabled:opacity-50" style={previewing ? { background: `${ACCENT}33`, borderColor: ACCENT, color: '#fff' } : { borderColor: `${ACCENT}aa`, color: ACCENT }}>
          {previewing ? <Square size={10} /> : <Play size={10} />} {previewing ? 'Preview on' : 'Preview'}
        </button>
        <button onClick={() => apply('new')} disabled={!!busy} title={`Adds it to Group ${group} as new pattern(s); your current pattern is untouched`} className="h-7 px-3 rounded-lg text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50" style={{ background: ACCENT, color: '#000' }}>
          <Drum size={11} /> Add as new pattern
        </button>
        <button onClick={() => apply('replace')} disabled={!!busy || !replaceName} title={replaceName ? `Puts it into "${replaceName}" (scenes and clips using it play the new groove); "${replaceName} (before)" keeps what it had` : `The current pattern isn't in Group ${group}`} className="h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border flex items-center gap-1 disabled:opacity-40 max-w-[170px]" style={{ borderColor: `${ACCENT}aa`, color: ACCENT }}>
          <span className="truncate">Replace {replaceName ?? 'current'}</span>
        </button>
        <button onClick={() => apply('new')} disabled={!!busy} title="Same choice, a new performance, as new pattern(s)" className="h-7 w-7 rounded-lg border border-white/15 text-white/70 hover:text-white grid place-items-center disabled:opacity-50" aria-label="Another take">
          <RefreshCw size={10} />
        </button>
      </div>
      <div className="text-[9px] text-white/35 leading-tight -mt-1">
        {busy ?? `Replacing keeps a copy of the old pattern ("… (before)"), so nothing is lost. 4-bar patterns, the fill in the last; swing is in the playing, so project swing goes to 0.`}
      </div>
    </div>
  );
};
