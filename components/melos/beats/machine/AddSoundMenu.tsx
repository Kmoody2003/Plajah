// "Add sound" — what an empty pad offers when you tap it: a synth Kick, Snare, Hat, Clap, Tom or
// Perc in one click (from the era kits' voices), a sample from disk, or an instrument. Picking a
// preset puts it on the pad and plays it, so you can walk the list by ear; the pad keeps the last
// one you picked when the menu closes.

import React, { useEffect, useRef, useState } from 'react';
import { AudioWaveform, Piano, X } from 'lucide-react';
import { DRUM_ENGINES, ENGINE_PAD_NAME, drumSynthPresetsFor, type DrumSynthPreset } from '../../../../services/melos/beats/drumSynthPresets';
import type { DrumEngine } from '../../../../services/melos/beats/drumSynth';

const ACCENT = '#FF8C00';

export const AddSoundMenu: React.FC<{
  padLabel: string;
  /** Put this preset on the pad (and audition it). */
  onPick: (p: DrumSynthPreset) => void;
  onSample?: () => void;
  onInstrument?: () => void;
  onClose: () => void;
}> = ({ padLabel, onPick, onSample, onInstrument, onClose }) => {
  const [engine, setEngine] = useState<DrumEngine>('kick');
  const [picked, setPicked] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const t = window.setTimeout(() => window.addEventListener('pointerdown', away), 0);
    window.addEventListener('keydown', esc);
    return () => { window.clearTimeout(t); window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc); };
  }, [onClose]);
  const list = drumSynthPresetsFor(engine);
  const pick = (p: DrumSynthPreset) => { setPicked(p.id); onPick(p); };

  return (
    <div ref={ref} className="absolute z-40 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] max-w-[92vw] rounded-xl border border-white/12 bg-[#0c0d12] shadow-2xl p-2.5 flex flex-col gap-2"
      onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label={`Add a sound to ${padLabel}`}>
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-bold text-white">Add sound</span>
        <span className="text-[9.5px] text-white/40">{padLabel}</span>
        <button onClick={onClose} className="ml-auto w-5 h-5 grid place-items-center rounded-md text-white/40 hover:text-white" aria-label="Close"><X size={11} /></button>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {DRUM_ENGINES.map((e) => (
          <button key={e} onClick={() => { setEngine(e); const first = drumSynthPresetsFor(e)[0]; if (first) pick(first); }}
            className="h-7 rounded-md text-[10px] font-semibold border"
            style={engine === e ? { background: `${ACCENT}33`, borderColor: ACCENT, color: '#fff' } : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }}
          >{ENGINE_PAD_NAME[e]}</button>
        ))}
      </div>
      <div className="max-h-44 overflow-y-auto flex flex-col gap-0.5 pr-1">
        {list.map((p) => (
          <button key={p.id} onClick={() => pick(p)} className="text-left rounded-md px-2 py-1 flex items-center gap-2 border"
            style={picked === p.id ? { background: `${ACCENT}1f`, borderColor: `${ACCENT}aa` } : { borderColor: 'transparent' }}>
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: p.kitColor }} />
            <span className="text-[11px] text-white">{p.padName}</span>
            <span className="text-[9.5px] text-white/40 ml-auto">{p.kit}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 pt-1 border-t border-white/[0.07]">
        {onSample && <button onClick={() => { onClose(); onSample(); }} className="h-6 px-2 rounded-md text-[10px] border border-white/12 text-white/60 hover:text-white flex items-center gap-1"><AudioWaveform size={10} /> Sample…</button>}
        {onInstrument && <button onClick={() => { onClose(); onInstrument(); }} className="h-6 px-2 rounded-md text-[10px] border border-white/12 text-white/60 hover:text-white flex items-center gap-1"><Piano size={10} /> Instrument…</button>}
        <button onClick={onClose} disabled={!picked} className="ml-auto h-6 px-2.5 rounded-md text-[10px] font-bold disabled:opacity-40" style={{ background: ACCENT, color: '#000' }}>Done</button>
      </div>
    </div>
  );
};
