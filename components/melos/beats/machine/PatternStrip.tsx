// The pattern strip over MEKA's pads — make a pattern and put it in a scene in one move.
//
//   Patterns: the current Group's patterns. Click one to play and edit it; when a scene is the
//   target, the click also puts that pattern in the scene for this Group. Double-click to rename.
//   New / Duplicate / Vary each make a pattern, select it and (with a target) drop it in the scene.
//   Scene: which scene picks write into. "New scene" starts one from what's playing now and
//   targets it, so building a chorus is: New scene → pick (or make) the chorus patterns.

import React, { useState } from 'react';
import { Copy, Plus, Shuffle, X } from 'lucide-react';
import type { GrooveDoc } from '../../../../services/melos/beats/grooveDoc';
import { addScene, groupLetter, groupPatterns, newGroupPattern } from '../../../../services/melos/beats/songSections';
import { assignToScene, duplicatePattern, makeVariation, scenesUsing } from '../../../../services/melos/beats/arrangeBridges';
import { SELECT, SURFACE_CELL } from '../theme';

interface Props {
  doc: GrooveDoc;
  group: number;
  groupTint: string;
  activePatternId: string;
  choice: Record<number, string | undefined>;
  targetSceneId: string | null;
  onTargetScene: (id: string | null) => void;
  onPickPattern: (id: string) => void;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
}

export const PatternStrip: React.FC<Props> = ({ doc, group, groupTint, activePatternId, choice, targetSceneId, onTargetScene, onPickPattern, onMutate }) => {
  const list = groupPatterns(doc, group);
  const scenes = doc.scenes ?? [];
  const target = scenes.find((s) => s.id === targetSceneId) ?? null;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [text, setText] = useState('');
  const G = groupLetter(group);

  /** Make a pattern with `make`, select it, and put it in the target scene. */
  const makeAndPick = (make: (d: GrooveDoc) => string | undefined) => {
    let id: string | undefined;
    onMutate((d) => {
      id = make(d);
      if (id && target) assignToScene(d, target.id, group, id);
    });
    if (id) onPickPattern(id);
  };
  const pick = (id: string) => {
    onPickPattern(id);
    if (target && target.slots[group] !== id) onMutate((d) => assignToScene(d, target.id, group, id));
  };
  const btn = 'h-7 px-2 rounded-lg border text-[11px] flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors';

  return (
    <div className="flex flex-col gap-1.5" aria-label="Patterns and scenes">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] shrink-0 w-[74px]" style={{ color: groupTint }}>Patterns · {G}</span>
        <div className="flex items-center gap-1 overflow-x-auto flex-1 min-w-0 py-0.5" style={{ scrollbarWidth: 'none' }}>
          {list.map((p) => {
            const on = p.id === activePatternId;
            const inScenes = scenesUsing(doc, p.id);
            return renaming === p.id ? (
              <input key={p.id} autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Pattern name"
                onBlur={() => { const n = text.trim(); if (n) onMutate((d) => { const x = d.patterns.find((q) => q.id === p.id); if (x) x.name = n.slice(0, 32); }); setRenaming(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                className="h-7 w-24 px-2 rounded-lg bg-black/40 border border-white/25 text-[11px] text-white outline-none" />
            ) : (
              <button key={p.id} onClick={() => pick(p.id)} onDoubleClick={() => { setText(p.name); setRenaming(p.id); }}
                title={`${p.name}${target ? ` — click to play it and put it in ${target.name}` : ' — click to play and edit it'} · double-click to rename${inScenes.length ? ` · in ${inScenes.map((s) => s.name).join(', ')}` : ''}`}
                className={`${btn} max-w-[150px]`}
                style={on
                  ? { background: `${groupTint}2E`, borderColor: groupTint, color: '#fff', fontWeight: 600 }
                  : { borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }}>
                <span className="truncate">{p.name}</span>
                {inScenes.length > 0 && (
                  <span className="flex gap-[2px] ml-0.5" aria-hidden>
                    {inScenes.slice(0, 4).map((s) => <span key={s.id} className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button onClick={() => makeAndPick((d) => newGroupPattern(d, group).id)} className={btn} style={{ borderColor: 'rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.75)', background: SURFACE_CELL }}
          title={`A new empty pattern for Group ${G}${target ? `, straight into ${target.name}` : ''}`}><Plus size={11} /> New</button>
        <button onClick={() => makeAndPick((d) => duplicatePattern(d, activePatternId)?.id)} className={btn} style={{ borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.65)' }}
          title={`Copy this pattern to edit by hand${target ? `, into ${target.name}` : ''}`}><Copy size={11} /> Duplicate</button>
        <button onClick={() => makeAndPick((d) => makeVariation(d, activePatternId, 'vary')?.id)} className={btn} style={{ borderColor: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.65)' }}
          title={`Same groove, new detail (hats, a moved kick, a ghost snare)${target ? `, into ${target.name}` : ''}`}><Shuffle size={11} /> Vary</button>
      </div>

      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-white/45 shrink-0 w-[74px]">Into scene</span>
        <div className="flex items-center gap-1 overflow-x-auto flex-1 min-w-0 py-0.5" style={{ scrollbarWidth: 'none' }}>
          <button onClick={() => onTargetScene(null)} className={btn}
            style={!target ? { borderColor: `${SELECT}88`, color: '#fff', background: `${SELECT}22` } : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }}
            title="Picking patterns only changes what plays now">Off</button>
          {scenes.map((s) => {
            const on = s.id === targetSceneId;
            const slot = s.slots[group];
            const slotName = slot ? doc.patterns.find((p) => p.id === slot)?.name : null;
            return (
              <button key={s.id} onClick={() => onTargetScene(on ? null : s.id)} className={btn}
                title={`${on ? 'Writing into' : 'Write into'} ${s.name} — Group ${G} plays ${slotName ?? 'nothing'} there`}
                style={on ? { borderColor: s.color, color: '#fff', background: `${s.color}30` } : { borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)' }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />{s.name}
                <span className="text-white/40 font-mono text-[10px]">{G}:{slotName ?? '—'}</span>
              </button>
            );
          })}
          <button onClick={() => { let id = ''; onMutate((d) => { id = addScene(d, choice).id; }); if (id) onTargetScene(id); }} className={btn}
            style={{ borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed', color: 'rgba(255,255,255,0.7)' }}
            title="A new scene that starts from what every Group plays now. Picks then write into it."><Plus size={11} /> New scene</button>
          {target && target.slots[group] && (
            <button onClick={() => onMutate((d) => assignToScene(d, target.id, group, null))} className={btn}
              style={{ borderColor: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.5)' }}
              title={`Group ${G} plays nothing in ${target.name}`}><X size={11} /> Silence {G} here</button>
          )}
        </div>
      </div>
    </div>
  );
};
