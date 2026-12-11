// Glass's playlist: pick a pattern, paint it onto tracks as clips. It is the same arrangement
// the Timeline edits and song mode plays (services/melos/beats/playlist.ts), so a clip painted
// here is already a Timeline clip; MEKA's scenes show as song sections along the top and write
// the Group tracks. Audio, instrument and vocal clips sit on their tracks too (edit them in the
// Timeline). Left-click or drag on an empty bar paints; right-click a painted clip erases it;
// left-click a clip picks its pattern for the rack and roll.

import React, { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { ArrangeTrack, GrooveDoc, Pattern } from '../../../../services/melos/beats/grooveDoc';
import { addPatternTrack, erasePlaylistClip, paintPatternClip, playlistBars } from '../../../../services/melos/beats/playlist';
import { groupColor, patternGroup, sectionSpans } from '../../../../services/melos/beats/songSections';
import { PLAYHEAD, SURFACE_CELL, SURFACE_RAISED } from '../theme';
import { PanelTitle } from '../machine/PanelTitle';

const MIN_BAR_W = 32;
const LABEL_W = 116;
const LANE_H = 30;
const DRAG_TYPE = 'application/x-chora-pattern';

interface PlaylistProps {
  doc: GrooveDoc;
  activePattern: Pattern;
  beats: number;
  running: boolean;
  playMode: 'pattern' | 'song';
  onPickPattern: (id: string) => void;
  onMutate: (fn: (d: GrooveDoc) => void, opts?: { coalesce?: string }) => void;
}

/** Lets other panels (the browser's pattern list) drag a pattern onto the playlist. */
export const patternDragProps = (id: string) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, id); e.dataTransfer.effectAllowed = 'copy'; },
});

export const Playlist: React.FC<PlaylistProps> = ({ doc, activePattern, beats, running, playMode, onPickPattern, onMutate }) => {
  const bars = playlistBars(doc);
  const tracks = doc.arrangement.filter((t) => !t.padOwned && !t.isFolder);
  const spans = sectionSpans(doc);
  const scenes = new Map((doc.scenes ?? []).map((s) => [s.id, s]));
  const patColor = (p?: Pattern) => (p ? groupColor(doc, patternGroup(p)) : '#888');
  const gesture = useRef<string | null>(null);
  // Touch screens have no right-click: an Erase brush makes a tap on a clip remove it.
  const [erasing, setErasing] = useState(false);
  // Bars stretch to fill the panel; past that the playlist scrolls sideways.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const BAR_W = Math.max(MIN_BAR_W, Math.floor((width - LABEL_W - 4) / bars));

  const barAt = (e: React.PointerEvent | React.DragEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.floor((e.clientX - r.left) / BAR_W));
  };

  const paintAt = (trackId: string, bar: number, patternId: string, key: string) =>
    onMutate((d) => { paintPatternClip(d, trackId, bar * 4, patternId); }, { coalesce: key });

  const onLaneDown = (e: React.PointerEvent<HTMLDivElement>, track: ArrangeTrack) => {
    if (e.button !== 0 || erasing || track.kind !== 'pattern' || track.foreign) return;
    const lane = e.currentTarget;
    const key = `playlist-paint-${Date.now()}`;
    gesture.current = key;
    let last = -1;
    // Every bar between the last pointer sample and this one, so a fast drag leaves no gaps
    // (paintPatternClip skips bars a longer pattern already covers).
    const paint = (bar: number) => {
      if (bar === last) return;
      const from = last < 0 ? bar : last + Math.sign(bar - last);
      last = bar;
      const lo = Math.min(from, bar), hi = Math.max(from, bar);
      onMutate((d) => { for (let b = lo; b <= hi; b++) paintPatternClip(d, track.id, b * 4, activePattern.id); }, { coalesce: key });
    };
    paint(barAt(e, lane));
    const move = (ev: PointerEvent) => paint(Math.max(0, Math.floor((ev.clientX - lane.getBoundingClientRect().left) / BAR_W)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); gesture.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const playX = running && playMode === 'song' ? (beats / 4) * BAR_W : -1;

  return (
    <section aria-label="Playlist" className="rounded-[20px] border border-white/10 p-3 flex flex-col gap-2 min-w-0 select-none" style={{ background: SURFACE_RAISED }}>
      <div className="flex items-center gap-2 flex-wrap">
        <PanelTitle>Playlist <span className="font-semibold normal-case tracking-normal text-white/40">· arrange patterns</span></PanelTitle>
        <span className="text-[10px] text-white/35">{playMode === 'song' ? 'Song mode plays this' : 'switch to SONG to play it'} · the Timeline shows the same clips</span>
        <span className="flex-1" />
        <div className="flex rounded-md border border-white/10 overflow-hidden" role="group" aria-label="Playlist brush">
          {([['paint', 'Paint'], ['erase', 'Erase']] as const).map(([k, label]) => {
            const on = (k === 'erase') === erasing;
            return (
              <button key={k} onClick={() => setErasing(k === 'erase')} aria-pressed={on}
                className="h-6 px-2 text-[10.5px] font-semibold"
                style={on ? { background: k === 'erase' ? 'rgba(255,77,140,0.18)' : 'rgba(0,218,243,0.14)', color: k === 'erase' ? '#FF4D8C' : '#00DAF3' } : { color: 'rgba(255,255,255,0.45)' }}>{label}</button>
            );
          })}
        </div>
        <span className="text-[10px] text-white/45">{erasing ? 'tap a clip to erase it' : 'Paint with'}</span>
        {doc.patterns.map((p) => {
          const on = p.id === activePattern.id;
          const col = patColor(p);
          return (
            <button key={p.id} onClick={() => { setErasing(false); onPickPattern(p.id); }} {...patternDragProps(p.id)}
              aria-pressed={on} title={`${p.name} — click to paint with it (and edit it in the rack), or drag it onto a track`}
              className="h-6 px-2 rounded-md text-[10.5px] font-semibold border max-w-[120px] truncate"
              style={on ? { background: col, borderColor: col, color: '#0A0A0D' } : { borderColor: `${col}88`, color: col, background: 'transparent' }}>{p.name}</button>
          );
        })}
      </div>

      <div ref={scrollRef} className="overflow-x-auto pb-1">
        <div style={{ width: LABEL_W + bars * BAR_W }} className="relative">
          {/* Song sections: MEKA's scenes in song order. */}
          {spans.length > 0 && (
            <div className="flex items-center h-5 mb-1">
              <span className="text-[9px] uppercase tracking-[0.12em] text-white/35 font-semibold" style={{ width: LABEL_W }}>Scenes</span>
              <div className="relative flex-1 h-full">
                {spans.map((sp) => {
                  const sc = scenes.get(sp.section.sceneId);
                  return (
                    <span key={sp.section.id} title={`${sp.section.name || sc?.name || 'Scene'} — ${sp.section.bars} bars (from MEKA's song)`}
                      className="absolute top-0 bottom-0 rounded-[4px] px-1.5 text-[9.5px] font-semibold truncate flex items-center"
                      style={{ left: (sp.startBeats / 4) * BAR_W, width: (sp.lengthBeats / 4) * BAR_W - 2, background: `${sc?.color || '#D0BCFF'}33`, color: sc?.color || '#D0BCFF' }}>
                      {sp.section.name || sc?.name || 'Scene'}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          {/* Ruler */}
          <div className="flex h-4">
            <span style={{ width: LABEL_W }} />
            {Array.from({ length: bars }, (_, b) => (
              <span key={b} className="text-[9px] font-mono text-white/35 border-l border-white/10 pl-[3px]" style={{ width: BAR_W }}>{b + 1}</span>
            ))}
          </div>
          {/* Tracks */}
          <div className="relative flex flex-col gap-[3px]">
            {tracks.map((track) => {
              const paintable = track.kind === 'pattern' && !track.foreign;
              const auto = track.automationLanes?.length ?? 0;
              return (
                <div key={track.id} className="flex items-center" style={{ height: LANE_H }}>
                  <span className="flex items-center gap-1.5 text-[11px] text-white/75 pr-2 min-w-0" style={{ width: LABEL_W }} title={track.name}>
                    <span className="w-[9px] h-[9px] rounded-full flex-none" style={{ background: track.mute ? 'transparent' : track.color, border: `2px solid ${track.color}` }} />
                    <span className="truncate">{track.name}</span>
                    {track.kind !== 'pattern' && <span className="text-[8.5px] uppercase text-white/30 flex-none">{track.kind === 'instrument' ? 'midi' : track.kind}</span>}
                    {auto > 0 && <span className="text-[8.5px] flex-none" style={{ color: '#FCD34D' }} title={`${auto} automation lane${auto > 1 ? 's' : ''} — edit them in the Timeline`}>∿{auto}</span>}
                  </span>
                  <div
                    className={`relative h-full flex-1 rounded-[5px] ${paintable && !erasing ? 'cursor-crosshair' : ''}`}
                    style={{ touchAction: 'pan-y', background: `repeating-linear-gradient(90deg, ${SURFACE_CELL} 0 ${BAR_W * 4}px, #1D1D24 ${BAR_W * 4}px ${BAR_W * 8}px)` }}
                    onPointerDown={(e) => onLaneDown(e, track)}
                    onDragOver={(e) => { if (paintable && e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
                    onDrop={(e) => {
                      const id = e.dataTransfer.getData(DRAG_TYPE);
                      if (!paintable || !id) return;
                      e.preventDefault();
                      onPickPattern(id);
                      paintAt(track.id, barAt(e, e.currentTarget), id, `playlist-drop-${Date.now()}`);
                    }}
                    aria-label={paintable ? `${track.name}: click or drag to paint ${activePattern.name}` : `${track.name} (${track.kind})`}
                  >
                    {track.clips.map((clip) => {
                      const pat = clip.patternId ? doc.patterns.find((p) => p.id === clip.patternId) : undefined;
                      const col = pat ? patColor(pat) : clip.audio ? '#06D6A0' : track.kind === 'instrument' ? '#A78BFA' : track.color;
                      const left = (clip.startBeats / 4) * BAR_W;
                      if (left >= bars * BAR_W) return null;
                      const label = pat?.name || clip.name || clip.audio?.name || (clip.notes ? `${clip.notes.length} notes` : 'Clip');
                      const fromScene = !!clip.sectionId;
                      return (
                        <button key={clip.id}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            if (erasing) { if (!fromScene && pat) onMutate((d) => { erasePlaylistClip(d, track.id, clip.id); }); return; }
                            if (pat) onPickPattern(pat.id);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            if (!fromScene) onMutate((d) => { erasePlaylistClip(d, track.id, clip.id); });
                          }}
                          title={fromScene ? `${label} — from a MEKA scene; change it in the scenes` : pat ? `${label} — click to edit this pattern · right-click to erase` : `${label} — edit it in the Timeline`}
                          className="absolute top-[2px] bottom-[2px] rounded-[4px] px-1.5 text-[10px] font-semibold truncate text-left border"
                          style={{ left, width: Math.max(6, (clip.lengthBeats / 4) * BAR_W - 2), background: `${col}${fromScene ? '26' : '3A'}`, borderColor: col, borderStyle: fromScene ? 'dashed' : 'solid', color: col }}
                        >{label}</button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {playX >= 0 && (
              <span className="absolute top-[-2px] bottom-[-2px] w-[2px] pointer-events-none z-10" style={{ left: LABEL_W + playX, background: PLAYHEAD, boxShadow: `0 0 8px ${PLAYHEAD}` }} />
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={() => onMutate((d) => { addPatternTrack(d, d.patterns.find((p) => p.id === activePattern.id)); })}
          className="h-6 px-2.5 rounded-md border border-dashed border-white/20 text-[10.5px] text-white/60 hover:text-white hover:border-white/40 flex items-center gap-1">
          <Plus size={12} /> Pattern track
        </button>
        <span className="text-[10px] text-white/30">click or drag on a bar to paint · right-click a clip (or use Erase) to erase it · dashed clips come from MEKA scenes</span>
      </div>
    </section>
  );
};
