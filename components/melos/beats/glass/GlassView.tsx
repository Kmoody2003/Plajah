// The Glass view: Chora Studio's pattern workflow, in MEKA's look (MEKA's panels, titles, knobs,
// browser and piano roll, not copies). Browser on the left; the playlist on top, where patterns
// are painted onto tracks; the channel rack and the piano roll below it, both editing the
// pattern picked in the playlist. Same document, same engine as MEKA and the Timeline:
// a Glass channel is a MEKA pad, a painted clip is a Timeline clip, MEKA's scenes are the
// playlist's song sections, and switching views mid-playback touches no audio.

import React, { useRef, useState } from 'react';
import type { GrooveDoc, Pattern } from '../../../../services/melos/beats/grooveDoc';
import type { MelosSampleRef } from '../melosSamples';
import type { LibraryAction } from '../LibraryMenu';
import { groupColor, groupLetter, patternGroup } from '../../../../services/melos/beats/songSections';
import { ChannelRack } from './ChannelRack';
import { Playlist, patternDragProps } from './Playlist';
import { StepGraphEditor } from './StepGraphEditor';
import { StepFxPanel } from './StepFxPanel';
import { BrowserRail } from '../machine/BrowserRail';
import { PitchRoll } from '../machine/PitchRoll';
import { PanelTitle } from '../machine/PanelTitle';
import { SURFACE_CELL, SURFACE_RAISED } from '../theme';

interface GlassViewProps {
  doc: GrooveDoc;
  pattern: Pattern;
  selectedPad: number;
  beats: number;
  running: boolean;
  playMode: 'pattern' | 'song';
  onSelectPad: (i: number) => void;
  onMutate: (fn: (d: GrooveDoc) => void, opts?: { coalesce?: string }) => void;
  /** Pick the pattern the rack, roll and playlist brush work on (shared with MEKA's top bar). */
  onPickPattern: (id: string) => void;
  /** Add an instrument straight from Glass — it lands as a rack channel. */
  onAddInstrument?: () => void;
  /** Open an instrument's window from a rack row. */
  onOpenInstrument?: (trackId: string) => void;
  // MEKA's browser, as MEKA mounts it.
  onLoadSampleFile: (padIdx: number, file: File) => void;
  melosSamples?: MelosSampleRef[];
  onLoadMelosSample?: (padIdx: number, ref: MelosSampleRef) => void;
  onPickInstrumentForPad?: (padIdx: number) => void;
  onEditPadInstrument?: (padIdx: number) => void;
  libraryActions?: LibraryAction[];
  /** Phone and narrow screens: one column — playlist, rack, roll, then the browser folded away. */
  compact?: boolean;
}

export const GlassView: React.FC<GlassViewProps> = (p) => {
  const rollRef = useRef<HTMLElement>(null);
  const [railWide, setRailWide] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const pad = p.doc.kit[p.selectedPad];
  const openRoll = (padIdx: number) => {
    p.onSelectPad(padIdx);
    requestAnimationFrame(() => rollRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  const browserBody = (
    <>
      <div>
        <p className="text-[9px] uppercase tracking-[0.14em] text-white/40 font-semibold mb-1">Project patterns</p>
        <div className="flex flex-col gap-[2px] max-h-[160px] overflow-y-auto pr-1">
          {p.doc.patterns.map((pat) => {
            const on = pat.id === p.pattern.id;
            const col = groupColor(p.doc, patternGroup(pat));
            return (
              <button key={pat.id} onClick={() => p.onPickPattern(pat.id)} {...patternDragProps(pat.id)}
                title="Click to edit it · drag onto a playlist track to paint it"
                className="h-6 px-1.5 rounded-md text-[11px] flex items-center gap-1.5 text-left border"
                style={on ? { background: '#2A1A25', borderColor: '#D40055', color: '#fff' } : { background: 'transparent', borderColor: 'transparent', color: 'rgba(255,255,255,0.7)' }}>
                <span className="w-[7px] h-[7px] rounded-[2px] flex-none" style={{ background: col }} />
                <span className="truncate flex-1">{pat.name}</span>
                <span className="text-[9px] font-mono text-white/30">{groupLetter(patternGroup(pat))} · {pat.length / 16} bar{pat.length > 16 ? 's' : ''}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col border-t border-white/[0.07] pt-2">
        <BrowserRail
          doc={p.doc} selectedPad={p.selectedPad} onSelectPad={p.onSelectPad} onMutate={p.onMutate}
          onLoadSampleFile={p.onLoadSampleFile} melosSamples={p.melosSamples} onLoadMelosSample={p.onLoadMelosSample}
          onPickInstrumentForPad={p.onPickInstrumentForPad} onEditPadInstrument={p.onEditPadInstrument}
          bank={patternGroup(p.pattern)} onWideChange={setRailWide} libraryActions={p.libraryActions}
        />
      </div>
    </>
  );

  const rack = (
    <ChannelRack
      doc={p.doc} pattern={p.pattern} selectedPad={p.selectedPad} beats={p.beats} running={p.running} playMode={p.playMode}
      onSelectPad={p.onSelectPad} onMutate={p.onMutate} onOpenInstrument={p.onOpenInstrument}
      onOpenPianoRoll={openRoll} onAddChannel={p.onAddInstrument} compact={p.compact}
    />
  );
  const roll = (style: React.CSSProperties) => (
    <section ref={rollRef} aria-label="Piano roll" className="rounded-[20px] border border-white/10 p-3 flex flex-col gap-2 min-w-0"
      style={{ background: SURFACE_RAISED, ...style }}>
      <PanelTitle>Piano roll <span className="font-semibold normal-case tracking-normal" style={{ color: pad?.color || '#D0BCFF' }}>· {pad?.name || 'pick a channel'}</span></PanelTitle>
      {pad && (
        <PitchRoll doc={p.doc} pattern={p.pattern} selectedPad={p.selectedPad} beats={p.beats} running={p.running}
          playMode={p.playMode} onMutate={p.onMutate} />
      )}
    </section>
  );
  const fold = (label: string, open: boolean, toggle: () => void, body: React.ReactNode) => (
    <section className="rounded-[20px] border border-white/10 p-3 flex flex-col gap-2 min-w-0" style={{ background: SURFACE_RAISED }}>
      <button onClick={toggle} aria-expanded={open}
        className="self-start flex items-center gap-2 h-6 px-2 rounded-md border border-white/10 text-[11px] text-white/70 hover:text-white" style={{ background: SURFACE_CELL }}>
        {open ? '▾' : '▸'} {label}
      </button>
      {open && body}
    </section>
  );
  const more = fold(`Step graph and step effects · ${pad?.name ?? ''}`, moreOpen, () => setMoreOpen((v) => !v), (
    <>
      <StepGraphEditor doc={p.doc} pattern={p.pattern} padIdx={p.selectedPad} onMutate={p.onMutate} />
      <StepFxPanel doc={p.doc} pattern={p.pattern} padIdx={p.selectedPad} onMutate={p.onMutate} />
    </>
  ));
  const playlist = (
    <Playlist doc={p.doc} activePattern={p.pattern} beats={p.beats} running={p.running} playMode={p.playMode}
      onPickPattern={p.onPickPattern} onMutate={p.onMutate} />
  );

  if (p.compact) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
        {playlist}
        {rack}
        {roll({})}
        {fold('Browser · patterns and sounds', browserOpen, () => setBrowserOpen((v) => !v), (
          <div className="flex flex-col gap-2" style={{ minHeight: 420 }}>{browserBody}</div>
        ))}
        {more}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3 flex gap-3 items-start">
      {/* Browser: this project's patterns (drag onto the playlist), then MEKA's sound browser. */}
      <aside aria-label="Browser" className="rounded-[20px] border border-white/10 p-3 flex flex-col gap-2 sticky top-0"
        style={{ background: SURFACE_RAISED, flex: `0 0 ${railWide ? 320 : 236}px`, minHeight: 560 }}>
        <PanelTitle>Browser</PanelTitle>
        {browserBody}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col gap-3">
        {playlist}

        <div className="flex flex-wrap gap-3 items-start">
          <div className="min-w-0" style={{ flex: '1 1 540px' }}>{rack}</div>
          {/* The piano roll: MEKA's roll with the shared note tools, on the selected channel. */}
          {roll({ flex: '1 1 520px' })}
        </div>

        {/* The per-step graph and step effects, folded away until needed. */}
        {more}
      </div>
    </div>
  );
};
