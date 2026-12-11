// MEKA's arranger — Maschine's Ideas → Song, laid out across the top of the machine.
//
//   Scenes (Ideas): each captures the pattern every Group is playing. Click = launch (all Groups
//   switch at the next bar); "+ Scene" captures what's playing now. Drag a scene onto the song.
//   Song: the scenes in order, each for N bars, drawn to scale on a bar ruler with one lane per
//   Group underneath, so you can see what every Group plays in every section. Drag a section to
//   reorder it, drag its right edge to change its length. These sections BUILD the Timeline —
//   one track per Group, one clip per section (songSections.syncSongFromSections).

import React, { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import type { GrooveDoc, Scene } from '../../../../services/melos/beats/grooveDoc';
import { BANK_LETTERS } from '../../../../services/melos/beats/grooveDoc';
import {
  addScene, addSection, deleteScene, moveSection, patternGroup, removeSection, scenePatternIds,
  sectionSpans, slotsFromChoice, syncSongFromSections,
} from '../../../../services/melos/beats/songSections';
import { groupLabel } from '../../../../services/melos/beats/kits/applyKit';
import { fillsBeforeChanges } from '../../../../services/melos/beats/arrangeBridges';
import { BeatsEngine } from '../../../../services/melos/beats/engine/BeatsEngine';
import { useContextMenu } from '../../../ui/ContextMenu';
import { PLAYHEAD, SELECT, SURFACE, SURFACE_CELL } from '../theme';
import { PanelTitle } from './PanelTitle';

interface Props {
  doc: GrooveDoc;
  choice: Record<number, string | undefined>;
  onLaunchScene: (scene: Scene) => void;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  groupTint: (bank: number) => string;
  beats: number;
  running: boolean;
  playMode: 'pattern' | 'song';
  onOpenTimeline?: () => void;
  /** The selected scene — also where the pad view's pattern picks go (PatternStrip). */
  selScene?: string | null;
  onSelScene?: (id: string | null) => void;
}

const LABEL_W = 112;
const MIN_BARS = 16; // the ruler always shows at least this much song

export const SongArranger: React.FC<Props> = ({ doc, choice, onLaunchScene, onMutate, groupTint, beats, running, playMode, onOpenTimeline, selScene: selSceneProp, onSelScene }) => {
  const scenes = doc.scenes ?? [];
  const spans = sectionSpans(doc);
  const songBars = spans.reduce((n, s) => n + s.section.bars, 0);
  const rulerBars = Math.max(MIN_BARS, Math.ceil((songBars + 4) / 4) * 4);
  const songBeats = spans.length ? spans[spans.length - 1].startBeats + spans[spans.length - 1].lengthBeats : 0;
  const [selSceneLocal, setSelSceneLocal] = useState<string | null>(null);
  const selScene = selSceneProp !== undefined ? selSceneProp : selSceneLocal;
  const setSelScene = (id: string | null) => { if (onSelScene) onSelScene(id); else setSelSceneLocal(id); };
  const [selSection, setSelSection] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [nameText, setNameText] = useState('');
  const [resize, setResize] = useState<{ id: string; bars: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const playing = new Set(BeatsEngine.get().playingPatternIds());
  // A launched scene waits for the next bar line; its chip shows that until it starts.
  const queued = running ? BeatsEngine.get().queuedPatternId() : null;

  // Groups that play in at least one scene get a lane; with no scenes yet, show the first one.
  const lanes = useMemo(() => {
    const used = new Set<number>();
    for (const sc of scenes) for (const [g, pid] of Object.entries(sc.slots)) if (pid) used.add(Number(g));
    if (!used.size) used.add(0);
    return [...used].sort((a, b) => a - b);
  }, [scenes]);

  const sceneMenu = useContextMenu<string>((id) => {
    const sc = scenes.find((s) => s.id === id);
    if (!sc) return [];
    return [
      { kind: 'header', label: sc.name },
      { id: 'add', label: 'Add to the end of the song', onSelect: () => onMutate((d) => { addSection(d, id); }) },
      { id: 'update', label: 'Update from what’s playing', onSelect: () => onMutate((d) => {
        const s = d.scenes?.find((x) => x.id === id);
        if (!s) return;
        s.slots = slotsFromChoice(d, choice);
        syncSongFromSections(d);
      }) },
      { id: 'rename', label: 'Rename', onSelect: () => { setNameText(sc.name); setRenaming(id); } },
      { kind: 'separator' },
      { id: 'del', label: 'Delete scene (and its song sections)', danger: true, onSelect: () => onMutate((d) => deleteScene(d, id)) },
    ];
  });

  const barsOf = (id: string, bars: number) => (resize?.id === id ? resize.bars : bars);
  const barPx = () => {
    const w = trackRef.current?.getBoundingClientRect().width ?? 0;
    return w > 0 ? w / rulerBars : 24;
  };
  const sectionIdx = selSection ? (doc.sections ?? []).findIndex((s) => s.id === selSection) : -1;
  const editSection = (fn: (d: GrooveDoc, i: number) => void) => onMutate((d) => {
    const i = (d.sections ?? []).findIndex((s) => s.id === selSection);
    if (i >= 0) fn(d, i);
  });

  // Drop target index from the pointer's x over the song row.
  const indexAt = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r) return spans.length;
    const bar = (clientX - r.left) / barPx();
    let acc = 0;
    for (let i = 0; i < spans.length; i++) {
      const b = spans[i].section.bars;
      if (bar < acc + b / 2) return i;
      acc += b;
    }
    return spans.length;
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const at = indexAt(e.clientX);
    setDropAt(null);
    const sceneId = e.dataTransfer.getData('application/x-meka-scene');
    const fromSec = e.dataTransfer.getData('application/x-meka-section');
    if (sceneId) onMutate((d) => { addSection(d, sceneId, undefined, at); });
    else if (fromSec) onMutate((d) => {
      const from = (d.sections ?? []).findIndex((s) => s.id === fromSec);
      if (from >= 0) moveSection(d, from, at > from ? at - 1 : at);
    });
  };

  const playX = running && playMode === 'song' && songBeats > 0 && beats >= 0 && beats < songBeats
    ? (() => {
        const sp = spans.find((s) => beats >= s.startBeats && beats < s.startBeats + s.lengthBeats);
        if (!sp) return null;
        return (sp.startBar + ((beats - sp.startBeats) / sp.lengthBeats) * sp.section.bars) / rulerBars;
      })()
    : null;

  const cell = (bars: number): React.CSSProperties => ({ width: `${(bars / rulerBars) * 100}%` });

  return (
    <section aria-label="Arrange" className="rounded-[20px] border border-white/10 p-3 flex flex-col gap-2" style={{ background: '#111116' }}>
      {sceneMenu.node}
      <div className="flex flex-wrap items-center gap-2">
        <PanelTitle n={4}>Arrange</PanelTitle>
        <span className="text-[10.5px] text-white/45">Scenes become sections. Drag a scene onto the song; drag a section’s right edge to change its length.</span>
        <div className="flex-1" />
        {sectionIdx >= 0 && (
          <div className="flex items-center gap-0.5 mr-1" aria-label="Selected section">
            <button onClick={() => editSection((d, i) => moveSection(d, i, i - 1))} className="w-6 h-6 grid place-items-center rounded-md text-white/50 hover:text-white hover:bg-white/10" aria-label="Move section earlier"><ChevronLeft size={12} /></button>
            <button onClick={() => editSection((d, i) => moveSection(d, i, i + 1))} className="w-6 h-6 grid place-items-center rounded-md text-white/50 hover:text-white hover:bg-white/10" aria-label="Move section later"><ChevronRight size={12} /></button>
            <button onClick={() => editSection((d, i) => { const s = d.sections![i]; s.bars = Math.max(1, s.bars - 1); syncSongFromSections(d); })} className="w-6 h-6 grid place-items-center rounded-md text-white/50 hover:text-white hover:bg-white/10" aria-label="Fewer bars"><Minus size={11} /></button>
            <button onClick={() => editSection((d, i) => { const s = d.sections![i]; s.bars = Math.min(256, s.bars + 1); syncSongFromSections(d); })} className="w-6 h-6 grid place-items-center rounded-md text-white/50 hover:text-white hover:bg-white/10" aria-label="More bars"><Plus size={11} /></button>
            <button onClick={() => { const id = selSection!; onMutate((d) => removeSection(d, id)); setSelSection(null); }} className="w-6 h-6 grid place-items-center rounded-md text-white/50 hover:text-[#EF4444] hover:bg-white/10" aria-label="Remove section"><X size={11} /></button>
          </div>
        )}
        {spans.length > 1 && (
          <button
            onClick={() => { let n = 0; onMutate((d) => { n = fillsBeforeChanges(d, 0); }); setNote(n ? `Added ${n} fill${n > 1 ? 's' : ''}` : 'Every change already has a fill'); window.setTimeout(() => setNote(''), 2500); }}
            className="h-7 px-2.5 rounded-lg text-[11px] border border-white/12 text-white/75 hover:text-white hover:bg-white/10"
            title="A drum fill on Group A's last bar before every change of scene"
          >Fills before changes</button>
        )}
        {note && <span className="text-[10.5px] text-white/60" role="status">{note}</span>}
        {onOpenTimeline && (
          <button onClick={onOpenTimeline} className="h-7 px-2.5 rounded-lg text-[11px] border border-white/15 text-white/80 hover:text-white hover:bg-white/10" style={{ background: SURFACE_CELL }}
            title="The same song, every track, in the Timeline">Open in Timeline</button>
        )}
      </div>

      {/* Scenes — the ideas you arrange. */}
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-white/45 shrink-0" style={{ width: LABEL_W }}>Scenes</span>
        <div className="flex items-center gap-1 overflow-x-auto flex-1 min-w-0 py-0.5" style={{ scrollbarWidth: 'none' }}>
          {scenes.map((sc) => {
            const ids = scenePatternIds(doc, sc);
            const live = ids.length > 0 && ids.every((id) => playing.has(id));
            const waiting = !live && !!queued && ids.includes(queued);
            const picked = ids.length > 0 && ids.every((id) => {
              const p = doc.patterns.find((x) => x.id === id);
              return p && choice[patternGroup(p)] === id;
            });
            return renaming === sc.id ? (
              <input key={sc.id} autoFocus value={nameText} onChange={(e) => setNameText(e.target.value)}
                onBlur={() => { const n = nameText.trim(); if (n) onMutate((d) => { const s = d.scenes?.find((x) => x.id === sc.id); if (s) s.name = n.slice(0, 32); }); setRenaming(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                className="h-7 w-28 px-2 rounded-lg bg-black/40 border border-white/25 text-[11px] text-white outline-none" aria-label="Scene name" />
            ) : (
              <button
                key={sc.id}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData('application/x-meka-scene', sc.id); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => { setSelScene(sc.id); onLaunchScene(sc); }}
                onDoubleClick={() => { setNameText(sc.name); setRenaming(sc.id); }}
                onContextMenu={sceneMenu.bind(sc.id).onContextMenu}
                title={`${sc.name} — ${running ? 'click to launch at the next bar' : 'click to select (plays from the next bar once the transport runs)'} · pattern picks in the pad view go into the selected scene · drag onto the song · double-click to rename · right-click for more`}
                className="h-7 px-2.5 rounded-lg text-[11px] border shrink-0 whitespace-nowrap transition-colors cursor-grab active:cursor-grabbing"
                style={{
                  color: live || picked ? '#fff' : 'rgba(255,255,255,0.6)',
                  borderColor: selScene === sc.id ? SELECT : picked ? `${sc.color}aa` : 'rgba(255,255,255,0.12)',
                  borderStyle: waiting ? 'dashed' : 'solid',
                  background: live ? `${sc.color}38` : selScene === sc.id ? `${SELECT}22` : 'transparent',
                  boxShadow: live ? `0 0 10px ${sc.color}55` : 'none',
                }}
              ><span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle" style={{ background: sc.color }} />{sc.name}{waiting && <span className="ml-1.5 text-[9px] font-mono text-white/55">next bar</span>}</button>
            );
          })}
          <button
            onClick={() => { let made = ''; onMutate((d) => { made = addScene(d, choice).id; }); if (made) setSelScene(made); }}
            className="h-7 px-2 rounded-lg border border-dashed border-white/15 text-white/55 hover:text-white text-[11px] flex items-center gap-1 shrink-0"
            title="Capture what every Group is playing as a new scene"
          ><Plus size={11} /> Scene</button>
          {scenes.length > 0 && (
            <button
              onClick={() => {
                const sid = selScene && scenes.some((s) => s.id === selScene) ? selScene : scenes[scenes.length - 1]?.id;
                if (sid) onMutate((d) => { addSection(d, sid); });
              }}
              className="h-7 px-2 rounded-lg border border-white/12 text-white/55 hover:text-white text-[11px] flex items-center gap-1 shrink-0"
              title="Add the selected scene to the end of the song"
            ><Plus size={11} /> Add to song</button>
          )}
        </div>
      </div>

      {/* Song — sections to scale over a bar ruler, Group lanes under them. */}
      <div className="overflow-x-auto" style={{ scrollbarWidth: 'thin' }}>
        <div className="flex flex-col gap-1" style={{ minWidth: LABEL_W + rulerBars * 18 }}>
          <div className="flex items-end h-4">
            <span className="shrink-0 text-[9px] font-mono text-white/35" style={{ width: LABEL_W }}>BAR</span>
            <div className="relative flex-1 h-full">
              {Array.from({ length: rulerBars / 4 }, (_, i) => (
                <span key={i} className="absolute top-0 text-[9px] font-mono" style={{ left: `${((i * 4) / rulerBars) * 100}%`, color: i % 2 === 0 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.4)' }}>{i * 4 + 1}</span>
              ))}
            </div>
          </div>

          <div className="flex items-stretch">
            <span className="shrink-0 self-center text-[9px] font-extrabold uppercase tracking-[0.12em] text-white/45" style={{ width: LABEL_W }}>Song</span>
            <div
              ref={trackRef}
              className="relative flex-1 flex gap-0 h-8 rounded-md"
              style={{ background: SURFACE }}
              onDragOver={(e) => { e.preventDefault(); setDropAt(indexAt(e.clientX)); }}
              onDragLeave={() => setDropAt(null)}
              onDrop={onDrop}
            >
              {spans.length === 0 && (
                <span className="absolute inset-0 flex items-center px-3 text-[11px] text-white/35">
                  {scenes.length ? 'Drag a scene here, or pick one and press “Add to song”' : 'Capture a scene first (“+ Scene”), then build the song from scenes'}
                </span>
              )}
              {spans.map(({ section, startBar }, i) => {
                const sc = scenes.find((s) => s.id === section.sceneId);
                const sel = section.id === selSection;
                const bars = barsOf(section.id, section.bars);
                const color = sc?.color ?? '#888';
                return (
                  <div key={section.id} className="relative h-full p-[1px]" style={cell(bars)}>
                    {dropAt === i && <span className="absolute -left-[2px] top-0 bottom-0 w-[3px] rounded" style={{ background: SELECT }} />}
                    <button
                      draggable
                      onDragStart={(e) => { e.dataTransfer.setData('application/x-meka-section', section.id); e.dataTransfer.effectAllowed = 'move'; }}
                      onClick={() => setSelSection(sel ? null : section.id)}
                      title={`${sc?.name ?? '?'} · bar ${startBar + 1} · ${section.bars} bar${section.bars > 1 ? 's' : ''} — drag to move`}
                      className="w-full h-full rounded-md text-left text-[11px] text-white px-2 flex items-center gap-1.5 overflow-hidden whitespace-nowrap cursor-grab active:cursor-grabbing"
                      style={{ background: sel ? `${SELECT}38` : `${color}2e`, border: `1px solid ${sel ? SELECT : `${color}99`}` }}
                    >
                      <span className="font-bold truncate">{section.name || sc?.name || '?'}</span>
                      <span className="text-white/55 font-mono text-[10px] shrink-0">{bars}</span>
                    </button>
                    {/* Right edge: drag to change length (snaps to whole bars). */}
                    <span
                      role="separator"
                      aria-label={`Length of ${sc?.name ?? 'section'}: ${bars} bars`}
                      className="absolute top-0 right-0 w-2 h-full cursor-ew-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.target as HTMLElement).setPointerCapture(e.pointerId);
                        const x0 = e.clientX, b0 = section.bars, px = barPx();
                        const move = (ev: PointerEvent) => setResize({ id: section.id, bars: Math.max(1, Math.min(256, b0 + Math.round((ev.clientX - x0) / px))) });
                        const up = (ev: PointerEvent) => {
                          window.removeEventListener('pointermove', move);
                          window.removeEventListener('pointerup', up);
                          const nb = Math.max(1, Math.min(256, b0 + Math.round((ev.clientX - x0) / px)));
                          setResize(null);
                          if (nb !== b0) onMutate((d) => { const s = d.sections?.find((x) => x.id === section.id); if (s) { s.bars = nb; syncSongFromSections(d); } });
                        };
                        window.addEventListener('pointermove', move);
                        window.addEventListener('pointerup', up);
                      }}
                    />
                  </div>
                );
              })}
              {dropAt === spans.length && spans.length > 0 && <span className="w-[3px] rounded" style={{ background: SELECT }} />}
              {playX !== null && <span aria-hidden className="absolute top-[-4px] bottom-[-4px] w-[2px] pointer-events-none" style={{ left: `${playX * 100}%`, background: PLAYHEAD, boxShadow: `0 0 8px ${PLAYHEAD}` }} />}
            </div>
          </div>

          {lanes.map((g) => {
            const tint = groupTint(g);
            return (
              <div key={g} className="flex items-stretch">
                <span className="shrink-0 flex items-center gap-1.5 text-[11px] text-white/75 truncate pr-2" style={{ width: LABEL_W }} title={groupLabel(doc, g)}>
                  <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: tint }} />
                  <span className="font-bold" style={{ color: tint }}>{BANK_LETTERS[g]}</span>
                  <span className="truncate">{doc.groupMeta?.[g]?.name ?? ''}</span>
                </span>
                <div className="relative flex-1 flex h-6">
                  {spans.map(({ section }) => {
                    const sc = scenes.find((s) => s.id === section.sceneId);
                    const pid = sc?.slots[g];
                    const pat = pid ? doc.patterns.find((p) => p.id === pid) : undefined;
                    return (
                      <div key={section.id} className="h-full p-[1px]" style={cell(barsOf(section.id, section.bars))}>
                        {pat ? (
                          <div className="h-full rounded-[5px] px-1.5 flex items-center text-[10.5px] text-white/90 whitespace-nowrap overflow-hidden"
                            style={{ background: `${tint}30`, border: `1px solid ${tint}80` }} title={`${BANK_LETTERS[g]} plays ${pat.name}`}>{pat.name}</div>
                        ) : (
                          <div className="h-full rounded-[5px] border border-dashed border-white/[0.07]" title={`${BANK_LETTERS[g]} is silent here`} />
                        )}
                      </div>
                    );
                  })}
                  {playX !== null && <span aria-hidden className="absolute top-0 bottom-0 w-[2px] pointer-events-none" style={{ left: `${playX * 100}%`, background: PLAYHEAD }} />}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
