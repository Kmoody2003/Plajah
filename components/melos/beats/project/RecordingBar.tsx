// The recording stage at the head of a channel strip: is the instrument being "recorded" through
// a modelled microphone, on what source, and through whose signal chain.
//
// Every channel shows it. It stays OFF (no device in the chain, zero cost) until you switch it on,
// pick a chain, or a mix template / instrument preset brings one in. The devices it adds are
// ordinary inserts: drag them anywhere in the chain afterwards.

import React, { useMemo, useState } from 'react';
import { Mic, Power } from 'lucide-react';
import type { FxInstance } from '../../../../services/melos/beats/fx/devices';
import { MIC_MODELS, MIC_SOURCES, micPlaceName } from '../../../../services/melos/beats/fx/micModels';
import { applyChain, chainChoices, currentChain, defaultMic, markInModel } from '../../../../services/melos/beats/fx/recordingChains';

interface Props {
  instances: FxInstance[];
  onChange: (next: FxInstance[]) => void;
  /** The source guessed from the channel's instrument (MIC_SOURCES index). */
  source: number;
  /** The instrument places its own mics (fx/inModelMic.ts): chains built here are set to
   *  "Placed in: Model", so placement, distance and the far pair happen inside the model. */
  inModel?: boolean;
}

const GOLD = '#C9A66B';

export const RecordingBar: React.FC<Props> = ({ instances, onChange, source: guessed, inModel }) => {
  // A newly built chain on an instrument with its own mic geometry places its mic in the model;
  // after that the device's "Placed in" knob is the user's.
  const build = (next: FxInstance[]) => onChange(inModel ? markInModel(next) : next);
  const mic = instances.find((i) => i.type === 'micsim');
  const [pickedSource, setPickedSource] = useState<number | null>(null);
  const source = Math.round(mic?.params.source ?? pickedSource ?? guessed);
  const chain = currentChain(instances);
  const choices = useMemo(() => chainChoices(source), [source]);
  const note = choices.find((c) => c.id === chain)?.note;
  const live = !!mic && mic.on;

  const setSource = (s: number) => {
    setPickedSource(s);
    // A chain was built for the old source: rebuild it for the new one; a lone mic just moves.
    if (chain && chain !== 'strip') build(applyChain(instances, chain, s));
    else if (mic) onChange(instances.map((i) => (i.id === mic.id ? { ...i, params: { ...i.params, source: s, place: Math.min(3, i.params.place ?? 0) } } : i)));
  };
  const toggle = () => {
    if (!mic) build([...defaultMic(source), ...instances]);
    else onChange(instances.map((i) => (i.id === mic.id ? { ...i, on: !i.on } : i)));
  };

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-[10px] border px-2 py-1.5" style={{ borderColor: live ? `${GOLD}66` : 'rgba(255,255,255,0.1)', background: live ? `${GOLD}12` : 'rgba(255,255,255,0.02)' }}>
      <button onClick={toggle} className="w-6 h-6 grid place-items-center rounded-md" style={{ color: live ? GOLD : 'rgba(255,255,255,0.3)' }} aria-label={live ? 'Turn the mic off' : 'Record through a mic'} title={live ? 'Mic on — click to bypass' : 'Off — click to record this channel through a modelled mic'}>
        <Power size={12} />
      </button>
      <Mic size={12} style={{ color: live ? GOLD : 'rgba(255,255,255,0.35)' }} />
      <span className="text-[10px] font-extrabold tracking-[0.16em] uppercase" style={{ color: live ? GOLD : 'rgba(255,255,255,0.4)' }}>Recording</span>
      <span className="text-[10px] text-white/45 truncate max-w-[220px]">
        {mic ? `${MIC_MODELS[Math.round(mic.params.micA ?? 2)]?.name ?? 'Mic'} · ${micPlaceName(source, mic.params.place ?? 0)}${(mic.params.inModel ?? 0) > 0.5 ? ' · in the instrument' : ''}${mic.on ? '' : ' (bypassed)'}` : 'Off: the instrument goes straight to the strip'}
      </span>
      <select
        aria-label="What is being recorded"
        value={source}
        onChange={(e) => setSource(Number(e.target.value))}
        className="ml-auto h-6 max-w-[160px] rounded-md border border-white/10 bg-black/30 px-1.5 text-[9.5px] text-white/70"
        title="The source the mic is placed on"
      >
        {MIC_SOURCES.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
      </select>
      <select
        aria-label="Signal chain"
        value={chain && chain !== 'strip' ? chain : ''}
        onChange={(e) => { if (e.target.value) build(applyChain(instances, e.target.value, source)); }}
        className="h-6 max-w-[210px] rounded-md border border-white/10 bg-black/30 px-1.5 text-[9.5px] text-white/70"
        title="Load a placement setup or an Engineer Council chain (replaces the previous chain, keeps your own devices)"
      >
        <option value="">Signal chain…</option>
        {(['Placement', 'Engineer Council'] as const).map((g) => (
          <optgroup key={g} label={g}>
            {choices.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id} title={c.note}>{c.label}</option>)}
          </optgroup>
        ))}
      </select>
      {note && <div className="basis-full text-[9.5px] text-white/40 leading-snug pl-8">{note}</div>}
    </div>
  );
};
