// Every pad of the Group at once, one row each — the drum-machine view of a pattern. Click a cell
// to set or clear a hit, drag up/down on a lit cell for velocity (bright = loud, dim = ghost),
// click a row's name to select that pad. Patterns longer than one bar page by bar.

import React, { useRef, useState } from 'react';
import type { GrooveDoc, Pattern } from '../../../../services/melos/beats/grooveDoc';
import { patternGroup } from '../../../../services/melos/beats/songSections';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { ARMED, PLAYHEAD, SELECT, SURFACE, SURFACE_CELL } from '../theme';

interface Props {
  doc: GrooveDoc;
  pattern: Pattern;
  selectedPad: number;
  beats: number;
  running: boolean;
  playMode: 'pattern' | 'song';
  onSelectPad: (i: number) => void;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
}

export const DrumGrid: React.FC<Props> = ({ doc, pattern, selectedPad, beats, running, playMode, onSelectPad, onMutate }) => {
  const [page, setPage] = useState(0);
  const drag = useRef<{ pad: number; step: number; y: number; v: number; moved: boolean } | null>(null);
  const pages = Math.max(1, pattern.length / 16);
  const safePage = Math.min(page, pages - 1);
  const g = patternGroup(pattern);
  // The Group's sounding pads, top row of the pad grid first (as they sit on the pads).
  const pads = Array.from({ length: 16 }, (_, i) => g * 16 + i)
    .filter((i) => doc.kit[i] && !doc.kit[i].empty)
    .sort((a, b) => (Math.floor((b % 16) / 4) - Math.floor((a % 16) / 4)) || (a - b));
  const playStep = running && playMode === 'pattern' ? ((Math.floor(beats / 0.25) % pattern.length) + pattern.length) % pattern.length : -1;

  const setV = (pad: number, step: number, v: number | null) => onMutate((d) => {
    const p = d.patterns.find((x) => x.id === pattern.id);
    if (!p) return;
    const row = p.steps[pad] || (p.steps[pad] = {});
    if (v == null) delete row[step];
    else if (row[step]) row[step].v = v;
    else row[step] = { v };
  });

  if (!pads.length) {
    return <p className="text-[11px] text-white/40 py-6 text-center">No sounds in this Group yet. Tap an empty pad to add one.</p>;
  }

  return (
    <div className="select-none">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-[9px] font-mono uppercase tracking-[0.18em] text-white/35">All pads · {pattern.name}</span>
        <div className="flex-1" />
        {pages > 1 && Array.from({ length: pages }, (_, i) => (
          <button key={i} onClick={() => setPage(i)} className={`h-5 px-2 rounded text-[9px] font-mono ${i === safePage ? 'bg-white/15 text-white' : 'text-white/35 hover:text-white'}`}>bar {i + 1}</button>
        ))}
      </div>
      <div className="flex flex-col gap-[3px]">
        {pads.map((pad) => {
          const row = pattern.steps[pad] || {};
          const sel = pad === selectedPad;
          return (
            <div key={pad} className="grid items-center gap-[3px]" style={{ gridTemplateColumns: '92px repeat(16, minmax(0, 1fr))' }}>
              <button
                onClick={() => { onSelectPad(pad); const e = BeatsEngine.get(); void e.init().then(() => { e.padDown(pad, 100); setTimeout(() => e.padUp(pad), 120); }); }}
                className="h-[22px] text-left text-[11px] truncate px-1.5 rounded-md"
                style={sel ? { color: '#fff', background: `${SELECT}2e`, boxShadow: `inset 0 0 0 1px ${SELECT}` } : { color: 'rgba(255,255,255,0.7)' }}
                title={`${doc.kit[pad].name} — click to select and hear it`}
              >{doc.kit[pad].name}</button>
              {Array.from({ length: 16 }, (_, i) => {
                const step = safePage * 16 + i;
                const st = row[step];
                const head = playStep === step;
                const f = st ? st.v / 127 : 0;
                return (
                  <button
                    key={i}
                    aria-label={`${doc.kit[pad].name} step ${step + 1}${st ? ` velocity ${st.v}` : ''}`}
                    onPointerDown={(e) => {
                      (e.target as HTMLElement).setPointerCapture(e.pointerId);
                      drag.current = { pad, step, y: e.clientY, v: st?.v ?? 0, moved: false };
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d || d.pad !== pad || d.step !== step || !d.v) return;
                      const dv = Math.round((d.y - e.clientY) * 1.2);
                      if (Math.abs(dv) < 3) return;
                      d.moved = true;
                      setV(pad, step, Math.max(1, Math.min(127, d.v + dv)));
                    }}
                    onPointerUp={() => {
                      const d = drag.current;
                      drag.current = null;
                      if (d && !d.moved) setV(pad, step, st ? null : 100);
                    }}
                    className="h-[22px] rounded-[4px]"
                    style={{
                      background: st ? `rgba(255,140,0,${0.22 + f * 0.78})` : (i >> 2) % 2 === 0 ? SURFACE_CELL : SURFACE,
                      boxShadow: head ? `inset 0 0 0 1px ${PLAYHEAD}, 0 0 8px ${PLAYHEAD}55` : st && f > 0.85 ? `0 0 6px ${ARMED}55` : 'none',
                      touchAction: 'none',
                    }}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-[9px] text-white/25 text-center">click = set or clear · drag a lit cell up or down = velocity · bright = loud, dim = ghost</p>
    </div>
  );
};
