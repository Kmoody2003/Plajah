// Tela script mode — where Lorea screenplays are written. Lorea is the service (the script record, formats,
// beats, cast, worlds, coverage, greenlight); Tela is the canvas. When a Tela doc holds a Lorea script,
// TelaView shows this focused workspace instead of the full canvas: the real Tela Writer page in the middle,
// Lorea's panels around it, everything unrelated to a screenplay closed. "All tools" opens the full canvas.
//
// Data: the page is a Writer bound to scripts/{id} (services/script/screenplay.ts) — edits go through
// TelaView's ops (WRITER_EDIT / SET_WRITER_BLOCKS), which sync the lines to Lorea. Script details (title
// page, format, logline, beats, world) are patched straight to Lorea (services/script/scriptStore.ts).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BookOpen, Check, ChevronLeft, Copy, Download, FileText, Film, Globe, Layers, LayoutGrid, List, MapPin, Plus,
  Mic, Redo2, RefreshCw, Search, Sparkles, Star, Undo2, Upload, User, Users, Zap,
} from 'lucide-react';
import TelaWriter, { WRITER_REVEAL_EVENT } from '../TelaWriter';
import type { WriterOp } from '../../../services/text/document/ops';
import type { RevisionColor, ScriptData, ScriptElement, ScriptElementType, ScriptFormat, TelaBlock, TelaDoc } from '../../../types';
import { blockIdFor, blocksToScriptElements, classifyLine, newElementId, scriptElementsToBlocks, scriptToFountain, type ScriptWriter } from '../../../services/script/screenplay';
import {
  assistPrompt, beatsFor, castOf, ELEMENT_LABELS, estimatePages, FORMAT_LABELS, isEpisodic, lineSuggestions, linesFromText, REVISION_COLORS,
  sceneAt, scenesOf, screenplayPrintHtml, SCRIPT_FORMATS, type LineSuggestion, type ScriptAssist,
} from '../../../services/script/loreaScript';
import { fetchScript, patchScript } from '../../../services/script/scriptStore';
import { patchScriptLines, scriptLinesFor } from '../../../services/telaDomainAdapters';
import { useAriaSurface } from '../../../services/aria/useAriaSurface';
import { auth } from '../../../services/firebase';
import './scriptMode.css';
import { CANVAS_BRAND } from '../../../services/tela/telaBrand';

const TableRead = React.lazy(() => import('./TableRead'));
type WorldPerson = { id: string; name: string; imageUrl?: string };
type WorldPlace = { id: string; title: string };

/** The linked world's characters and places (Cast, World, autocomplete). */
function useWorld(worldId?: string): { characters: WorldPerson[]; places: WorldPlace[] } {
  const [characters, setCharacters] = useState<WorldPerson[]>([]);
  const [places, setPlaces] = useState<WorldPlace[]>([]);
  useEffect(() => {
    setCharacters([]); setPlaces([]);
    if (!worldId) return;
    let live = true;
    void import('../../../services/backendService').then(async m => {
      const [c, l] = await Promise.all([m.fetchWorldCharacters(worldId, false).catch(() => []), m.fetchWorldLore(worldId, false).catch(() => [])]);
      if (!live) return;
      setCharacters((c as any[]).map(x => ({ id: x.id, name: x.name, imageUrl: x.imageUrl })));
      setPlaces((l as any[]).filter(x => x.type === 'LOCATION' || x.type === 'ENVIRONMENT').map(x => ({ id: x.id, title: x.title })));
    }).catch(() => {});
    return () => { live = false; };
  }, [worldId]);
  return { characters, places };
}

type Meta = Pick<ScriptData, 'format' | 'titlePage' | 'logline' | 'synopsis' | 'beats' | 'linkedWorldId' | 'currentRevisionColor'>;
const BLANK_META: Meta = { format: 'FEATURE_FILM', titlePage: { title: '', writtenBy: '', draftDate: '' }, logline: '', synopsis: '', beats: [], currentRevisionColor: 'WHITE' };

export interface TelaScriptModeProps {
  doc: TelaDoc;
  writer: ScriptWriter;
  saveLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTitle: (title: string) => void;
  onWriterEdit: (ops: WriterOp[]) => void;
  onChangeBlocks: (blocks: TelaBlock[]) => void;
  onBack?: () => void;
  backLabel?: string;
  /** Open the full Tela canvas (boards, art, everything) on this same document. */
  onAllTools: () => void;
}

export default function TelaScriptMode(p: TelaScriptModeProps) {
  const scriptId = p.writer.domainBinding.recordId;
  const [meta, setMeta] = useState<Meta>(BLANK_META);
  const [lorea, setLorea] = useState<ScriptElement[]>([]);          // Lorea-only parts of lines (notes, revisions)
  const [caretPid, setCaretPid] = useState<string | null>(null);
  const [left, setLeft] = useState<'SCENES' | 'BEATS' | 'CAST' | 'WORLD'>('SCENES');
  const [right, setRight] = useState<'SCENE' | 'READ' | 'NOTES' | 'ARIA' | 'EXPORT'>('SCENE');

  // ── Lorea: load the script's details; save changes shortly after they stop ──
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Partial<Meta>>({});
  useEffect(() => {
    let live = true;
    void fetchScript(scriptId).then(s => {
      if (!live || !s) return;
      const m: Meta = { format: s.format ?? 'FEATURE_FILM', titlePage: { ...BLANK_META.titlePage, ...s.titlePage }, logline: s.logline ?? '', synopsis: s.synopsis ?? '', beats: s.beats?.length ? s.beats : beatsFor(s.format ?? 'FEATURE_FILM'), linkedWorldId: s.linkedWorldId, currentRevisionColor: s.currentRevisionColor ?? 'WHITE' };
      setMeta(m);
      if (!s.beats?.length) void patchScript(scriptId, { beats: m.beats });
    });
    void scriptLinesFor(scriptId).then(l => { if (live) setLorea(l); });
    return () => { live = false; };
  }, [scriptId]);
  const patchMeta = useCallback((patch: Partial<Meta>) => {
    setMeta(m => ({ ...m, ...patch }));
    pending.current = { ...pending.current, ...patch };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { const send = pending.current; pending.current = {}; void patchScript(scriptId, send); }, 700);
  }, [scriptId]);
  useEffect(() => () => { if (saveTimer.current) { clearTimeout(saveTimer.current); if (Object.keys(pending.current).length) void patchScript(scriptId, pending.current); } }, [scriptId]);

  // ── the lines, as Lorea sees them (live from the page) ──
  const elements = useMemo(() => blocksToScriptElements(p.writer.blocks, lorea), [p.writer.blocks, lorea]);
  const activeIndex = p.writer.blocks.findIndex(b => b.id === caretPid);
  const active = activeIndex >= 0 ? elements[activeIndex] : null;
  const scenes = useMemo(() => scenesOf(elements), [elements]);
  const scene = useMemo(() => sceneAt(elements, active?.id ?? null), [elements, active?.id]);
  const cast = useMemo(() => castOf(elements), [elements]);
  const pages = useMemo(() => estimatePages(elements), [elements]);
  const title = meta.titlePage.title || p.doc.title || 'Untitled screenplay';
  const world = useWorld(meta.linkedWorldId);
  // autocomplete for the line at the caret: names on a character cue, INT./EXT., places and times on a heading
  const suggestions = useMemo(() => lineSuggestions(active, {
    names: [...cast.map(c => c.name), ...world.characters.map(c => c.name)],
    places: [...scenes.map(s => s.location), ...world.places.map(l => l.title)],
  }), [active, cast, scenes, world]);

  const apply = useCallback((next: ScriptElement[]) => p.onChangeBlocks(scriptElementsToBlocks(next)), [p]);
  // element id → its paragraph is fixed (screenplay.ts), so a line added a moment ago can be revealed too
  const reveal = useCallback((elementId: string, offset?: number) => {
    window.dispatchEvent(new CustomEvent(WRITER_REVEAL_EVENT, { detail: { deviceId: p.writer.id, paragraphId: blockIdFor(elementId), offset } }));
  }, [p.writer.id]);
  const pickSuggestion = (s: LineSuggestion) => {
    if (!active) return;
    apply(elements.map(e => (e.id === active.id ? { ...e, text: s.text } : e)));
    setTimeout(() => reveal(active.id, s.text.length), 140);   // after the page has the new text
  };
  const insertAfter = useCallback((afterId: string | null, made: ScriptElement[]) => {
    const i = afterId ? elements.findIndex(e => e.id === afterId) : elements.length - 1;
    const next = [...elements.slice(0, i + 1), ...made, ...elements.slice(i + 1)];
    apply(next);
    setTimeout(() => reveal(made[made.length - 1].id), 80);
  }, [elements, apply, reveal]);
  const el = (type: ScriptElementType, text = ''): ScriptElement => ({ id: newElementId(), type, text });

  const setTitle = (t: string) => { p.onTitle(t); patchMeta({ titlePage: { ...meta.titlePage, title: t } }); };
  const markLorea = async (patch: (l: ScriptElement[]) => ScriptElement[]) => {
    // the lines as they are now (with any Tela edits), then the Lorea-only change
    const now = blocksToScriptElements(p.writer.blocks, await scriptLinesFor(scriptId));
    setLorea(await patchScriptLines(scriptId, () => patch(now)));
  };

  // ── Aria, the screenwriting partner (same actions Lorea's screenwriter offered) ──
  useAriaSurface({
    surface: 'script-studio', domain: 'writing',
    title: `Writing screenplay: ${title}`,
    summary: `${FORMAT_LABELS[meta.format]}. ${scenes.length} scene(s), ${elements.length} elements. You are a screenwriting partner — write scenes, action, and dialogue in correct screenplay form.`,
    documentText: `${title}\n\n${elements.map(e => e.text).filter(Boolean).join('\n')}`,
    selection: active?.text || undefined,
    data: { format: meta.format, logline: meta.logline, activeElementId: active?.id ?? null, elements: elements.slice(-60).map(e => ({ id: e.id, type: e.type, text: (e.text || '').slice(0, 80) })) },
    actions: [
      { id: 'addSceneHeading', label: 'Add scene heading', description: 'Add a scene heading (slugline), e.g. "INT. KITCHEN - NIGHT".', params: { text: 'the slugline' } },
      { id: 'addAction', label: 'Add action', description: 'Add an action/description line.', params: { text: 'the action text' } },
      { id: 'addDialogue', label: 'Add dialogue', description: 'Add a character cue followed by their dialogue.', params: { character: 'the character name', text: 'what they say' } },
      { id: 'addElements', label: 'Write a passage/scene', description: 'Add a batch of screenplay elements: an array of {type,text}, type one of SCENE_HEADING, ACTION, CHARACTER, DIALOGUE, PARENTHETICAL, TRANSITION.', params: { elements: 'a JSON array of {type,text} in screenplay order' } },
      { id: 'rewriteElement', label: 'Rewrite an element', description: 'Replace the text of one element by its id.', params: { id: 'the element id', text: 'the new text' } },
      { id: 'setTitle', label: 'Set the title', description: 'Set or replace the screenplay title.', params: { text: 'the title' } },
    ],
    handlers: {
      addSceneHeading: ({ text }) => { const t = String(text ?? '').trim(); if (!t) return { ok: false, message: 'No heading text.' }; insertAfter(active?.id ?? null, [el('SCENE_HEADING', t)]); return { ok: true, message: 'Added a scene heading.' }; },
      addAction: ({ text }) => { const t = String(text ?? '').trim(); if (!t) return { ok: false, message: 'No action text.' }; insertAfter(active?.id ?? null, [el('ACTION', t)]); return { ok: true, message: 'Added an action line.' }; },
      addDialogue: ({ character, text }) => { const c = String(character ?? '').trim(), d = String(text ?? '').trim(); if (!c || !d) return { ok: false, message: 'Need both a character and a line.' }; insertAfter(active?.id ?? null, [el('CHARACTER', c.toUpperCase()), el('DIALOGUE', d)]); return { ok: true, message: `Added ${c}'s line.` }; },
      addElements: ({ elements: rows }) => {
        const made = (Array.isArray(rows) ? rows : []).map((r: any) => el(ELEMENT_LABELS[String(r?.type).toUpperCase() as ScriptElementType] ? String(r.type).toUpperCase() as ScriptElementType : 'ACTION', String(r?.text ?? '').trim())).filter(e => e.text);
        if (!made.length) return { ok: false, message: 'No elements to add.' };
        insertAfter(active?.id ?? null, made); return { ok: true, message: `Wrote ${made.length} lines.` };
      },
      rewriteElement: ({ id, text }) => { const i = elements.findIndex(e => e.id === String(id ?? '')); if (i < 0) return { ok: false, message: 'No element with that id.' }; apply(elements.map((e, j) => (j === i ? { ...e, text: String(text ?? '') } : e))); return { ok: true, message: 'Rewrote the element.' }; },
      setTitle: ({ text }) => { setTitle(String(text ?? '')); return { ok: true, message: 'Set the title.' }; },
    },
  }, [elements, meta, active?.id, title]);

  return (
    <div className="tsm" data-testid="tela-script-mode">
      <header className="tsm-head">
        {p.onBack && (
          <button type="button" className="tsm-back" onClick={p.onBack}>{p.backLabel ? <><ArrowLeft size={14} /> Back to {p.backLabel}</> : <ChevronLeft size={16} />}</button>
        )}
        <span className="tsm-mark" title={`${CANVAS_BRAND} · Lorea screenplay`}><Film size={14} /></span>
        <input className="tsm-title" value={title} onChange={e => setTitle(e.target.value)} aria-label="Screenplay title" />
        <span className="tsm-chip">{FORMAT_LABELS[meta.format]} · {pages} pp · {scenes.length} scenes</span>
        <span className="tsm-save" role="status">{p.saveLabel}</span>
        <span className="tsm-spacer" />
        <button type="button" className="tsm-icon" onClick={p.onUndo} disabled={!p.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 size={15} /></button>
        <button type="button" className="tsm-icon" onClick={p.onRedo} disabled={!p.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 size={15} /></button>
        <button type="button" className="tsm-ghost" onClick={() => printScript(meta, elements)}><FileText size={14} /> PDF</button>
        <button type="button" className="tsm-ghost" onClick={p.onAllTools} title={`Open the full ${CANVAS_BRAND} canvas on this document`}><LayoutGrid size={14} /> All tools</button>
      </header>

      <div className="tsm-body">
        <aside className="tsm-rail" aria-label="Screenplay">
          <Tabs<typeof left> value={left} onChange={setLeft} tabs={[['SCENES', 'Scenes', List], ['BEATS', 'Beats', Layers], ['CAST', 'Cast', Users], ['WORLD', 'World', Globe]]} />
          <div className="tsm-panel">
            {left === 'SCENES' && <ScenesPanel scenes={scenes} activeId={scene?.id ?? null} onJump={reveal}
              onNew={() => insertAfter(elements[elements.length - 1]?.id ?? null, [el('SCENE_HEADING')])} />}
            {left === 'BEATS' && <BeatsPanel meta={meta} scene={scene} onPatch={patchMeta} onJump={reveal} />}
            {left === 'CAST' && <CastPanel cast={cast} world={world.characters} />}
            {left === 'WORLD' && <WorldPanel scriptId={scriptId} meta={meta} onPatch={patchMeta} places={world.places} />}
          </div>
        </aside>

        <main className="tsm-desk">
          {/* always there, so the page doesn't jump when suggestions come and go */}
          <div className="tsm-suggest" role="listbox" aria-label={active?.type === 'CHARACTER' ? 'Characters' : 'Scene heading'}>
            {suggestions.length ? (
              <>
                <span>{active?.type === 'CHARACTER' ? 'Character' : 'Heading'}</span>
                {suggestions.map(s => (
                  <button key={s.kind + s.text} type="button" role="option" aria-selected={false} className={`is-${s.kind}`}
                    onMouseDown={e => e.preventDefault()} onClick={() => pickSuggestion(s)}>{s.label}</button>
                ))}
              </>
            ) : <em>Names and places show here on a character cue or a scene heading.</em>}
          </div>
          <PageFit>
            <TelaWriter device={p.writer} onWriterEdit={p.onWriterEdit} onChangeBlocks={p.onChangeBlocks} onCaretParagraph={setCaretPid} />
          </PageFit>
        </main>

        <aside className="tsm-rail tsm-rail-right" aria-label="Lorea">
          <Tabs<typeof right> value={right} onChange={setRight} tabs={[['SCENE', 'Scene', MapPin], ['READ', 'Read', Mic], ['NOTES', 'Notes', BookOpen], ['ARIA', 'Aria', Sparkles], ['EXPORT', 'Export', Download]]} />
          <div className="tsm-panel">
            {right === 'SCENE' && <ScenePanel scene={scene} heading={scene ? elements.find(e => e.id === scene.id) ?? null : null}
              onNote={note => scene && void markLorea(l => l.map(e => (e.id === scene.id ? { ...e, notes: note } : e)))} active={active} />}
            {right === 'READ' && <React.Suspense fallback={<p className="tsm-hint">Loading…</p>}><TableRead scriptId={scriptId} elements={elements} activeId={active?.id ?? null} onReveal={reveal} /></React.Suspense>}
            {right === 'NOTES' && <NotesPanel meta={meta} onPatch={patchMeta} />}
            {right === 'ARIA' && <AriaPanel meta={meta} elements={elements} activeId={active?.id ?? null} scriptId={scriptId}
              onInsert={text => { const made = linesFromText(text, classifyLine, newElementId); if (made.length) insertAfter(active?.id ?? null, made); }} />}
            {right === 'EXPORT' && <ExportPanel scriptId={scriptId} meta={meta} elements={elements} pages={pages} cast={cast.length} active={active}
              onPatch={patchMeta} onImport={(made, mode, docTitle) => { apply(mode === 'APPEND' ? [...elements, ...made] : made); if (mode === 'REPLACE' && docTitle && (!meta.titlePage.title || /^untitled/i.test(meta.titlePage.title))) setTitle(docTitle); }}
              onMarkRevision={color => active && void markLorea(l => l.map(e => (e.id === active.id ? { ...e, revColor: color } : e)))} />}
          </div>
        </aside>
      </div>
    </div>
  );
}

// ── pieces ─────────────────────────────────────────────────────────────────────────────────────────

function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: Array<[T, string, React.ComponentType<{ size?: number }>]> }) {
  return (
    <div className="tsm-tabs" role="tablist">
      {tabs.map(([id, label, Icon]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} className={value === id ? 'is-on' : ''} onClick={() => onChange(id)}><Icon size={13} />{label}</button>
      ))}
    </div>
  );
}

/** The page at true size, scaled to fit the desk. */
function PageFit({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setZoom(Math.min(1.25, Math.max(0.45, (el.clientWidth - 48) / 816))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="tsm-fit">
      <div className="tsm-page" style={{ zoom }}>{children}</div>
    </div>
  );
}

function ScenesPanel({ scenes, activeId, onJump, onNew }: { scenes: ReturnType<typeof scenesOf>; activeId: string | null; onJump: (id: string) => void; onNew: () => void }) {
  const [q, setQ] = useState('');
  const list = scenes.filter(s => !q || s.text.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <label className="tsm-search"><Search size={12} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search scenes" /></label>
      <ol className="tsm-list">
        {list.map(s => (
          <li key={s.id}>
            <button type="button" className={`tsm-scene${s.id === activeId ? ' is-on' : ''}`} onClick={() => onJump(s.id)}>
              <span className="tsm-num">{s.num}</span>
              <span className="tsm-scene-text"><b>{s.intExt || 'SCENE'}</b> {s.location || 'Untitled'}<small>{s.time}</small></span>
            </button>
          </li>
        ))}
        {!scenes.length && <li className="tsm-empty">No scenes yet. Type INT. or EXT. on a line, or add one.</li>}
      </ol>
      <button type="button" className="tsm-add" onClick={onNew}><Plus size={13} /> New scene</button>
    </>
  );
}

function BeatsPanel({ meta, scene, onPatch, onJump }: { meta: Meta; scene: ReturnType<typeof sceneAt>; onPatch: (p: Partial<Meta>) => void; onJump: (id: string) => void }) {
  return (
    <>
      <p className="tsm-eyebrow">{isEpisodic(meta.format) ? 'TV structure' : 'Save the Cat'}</p>
      <ol className="tsm-list">
        {meta.beats.map((b, i) => (
          <li key={b.id} className="tsm-beat">
            <span className="tsm-dot" style={{ background: b.color ?? '#888' }} />
            <span className="tsm-beat-text"><b>{b.label}</b>{b.pageTarget ? <small>p.{b.pageTarget}</small> : null}<em>{b.description}</em></span>
            {b.sceneElementId
              ? <button type="button" className="tsm-link" onClick={() => onJump(b.sceneElementId!)} title="Go to the scene"><Check size={12} /></button>
              : scene && <button type="button" className="tsm-link" onClick={() => onPatch({ beats: meta.beats.map((x, j) => (j === i ? { ...x, sceneElementId: scene.id } : x)) })} title={`Link to scene ${scene.num}`}><Plus size={12} /></button>}
          </li>
        ))}
      </ol>
    </>
  );
}

function CastPanel({ cast, world }: { cast: ReturnType<typeof castOf>; world: WorldPerson[] }) {
  const pic = (name: string) => world.find(w => w.name.toUpperCase() === name)?.imageUrl;
  return (
    <>
      <p className="tsm-eyebrow">{cast.length} speaking</p>
      <ol className="tsm-list">
        {cast.map(c => (
          <li key={c.name} className="tsm-person">
            <span className="tsm-face">{pic(c.name) ? <img src={pic(c.name)} alt="" /> : <User size={12} />}</span>
            <span><b>{c.name}</b><small>{c.lines} line{c.lines === 1 ? '' : 's'} · {c.scenes} scene{c.scenes === 1 ? '' : 's'}</small></span>
          </li>
        ))}
        {world.filter(w => !cast.some(c => c.name === w.name.toUpperCase())).map(w => (
          <li key={w.id} className="tsm-person is-world"><span className="tsm-face">{w.imageUrl ? <img src={w.imageUrl} alt="" /> : <Globe size={12} />}</span><span><b>{w.name.toUpperCase()}</b><small>In the world, not on the page yet</small></span></li>
        ))}
      </ol>
    </>
  );
}

function WorldPanel({ scriptId, meta, onPatch, places }: { scriptId: string; meta: Meta; onPatch: (p: Partial<Meta>) => void; places: WorldPlace[] }) {
  const [worlds, setWorlds] = useState<Array<{ id: string; name: string; coverImage?: string }>>([]);
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    const uid = auth.currentUser?.uid; if (!uid) return;
    void import('../../../services/backendService').then(m => m.fetchUserWorlds(uid)).then(w => setWorlds(w as any[])).catch(() => {});
  }, []);
  const linked = worlds.find(w => w.id === meta.linkedWorldId);
  if (!meta.linkedWorldId) return (
    <>
      <p className="tsm-eyebrow">Link a world</p>
      <label className="tsm-search"><Search size={12} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search your worlds" /></label>
      <ol className="tsm-list">
        {worlds.filter(w => !q || w.name.toLowerCase().includes(q.toLowerCase())).map(w => (
          <li key={w.id}><button type="button" className="tsm-scene" onClick={() => onPatch({ linkedWorldId: w.id })}><span className="tsm-face">{w.coverImage ? <img src={w.coverImage} alt="" /> : <Globe size={12} />}</span><span className="tsm-scene-text">{w.name}</span></button></li>
        ))}
        {!worlds.length && <li className="tsm-empty">No worlds yet. Make one in Worlds to bring its characters and places here.</li>}
      </ol>
    </>
  );
  return (
    <>
      <div className="tsm-card">{linked?.coverImage && <img src={linked.coverImage} alt="" />}<b>{linked?.name ?? 'Linked world'}</b><small>{places.length} places</small></div>
      {places.length > 0 && <><p className="tsm-eyebrow">Places</p><ol className="tsm-list">{places.slice(0, 12).map(l => <li key={l.id} className="tsm-place"><MapPin size={11} /> {l.title}</li>)}</ol></>}
      <p className="tsm-eyebrow">Add to the world timeline</p>
      <input className="tsm-input" value={year} onChange={e => setYear(e.target.value)} placeholder="In-world year" inputMode="numeric" />
      <button type="button" className="tsm-cta" disabled={!year || busy} onClick={async () => {
        setBusy(true);
        try {
          const m = await import('../../../services/backendService');
          await m.createTimelineEvent({ worldId: meta.linkedWorldId, title: meta.titlePage.title, year: parseInt(year, 10) || 0, description: meta.logline || meta.synopsis || '', linkedAssetIds: [scriptId], tags: [FORMAT_LABELS[meta.format]] } as any);
          setYear(''); setNote('Added to the timeline.');
        } catch { setNote('That did not save. Try again.'); } finally { setBusy(false); }
      }}>{busy ? <RefreshCw size={13} className="tsm-spin" /> : <Plus size={13} />} Add event</button>
      {note && <p className="tsm-hint" role="status">{note}</p>}
      <button type="button" className="tsm-quiet" onClick={() => onPatch({ linkedWorldId: undefined })}>Unlink world</button>
    </>
  );
}

function ScenePanel({ scene, heading, onNote, active }: { scene: ReturnType<typeof sceneAt>; heading: ScriptElement | null; onNote: (n: string) => void; active: ScriptElement | null }) {
  const [note, setNote] = useState(heading?.notes ?? '');
  useEffect(() => setNote(heading?.notes ?? ''), [heading?.id, heading?.notes]);
  return (
    <>
      <p className="tsm-eyebrow">This line</p>
      <p className="tsm-hint">{active ? ELEMENT_LABELS[active.type] : 'Click into the page.'}{active?.revColor && active.revColor !== 'WHITE' ? ` · ${active.revColor.toLowerCase()} revision` : ''}</p>
      <p className="tsm-eyebrow">Scene</p>
      {scene ? (
        <>
          <dl className="tsm-dl"><dt>Scene</dt><dd>{scene.num}</dd><dt>Int / Ext</dt><dd>{scene.intExt || '—'}</dd><dt>Place</dt><dd>{scene.location || '—'}</dd><dt>Time</dt><dd>{scene.time || '—'}</dd></dl>
          <textarea className="tsm-input" rows={5} value={note} onChange={e => setNote(e.target.value)} onBlur={() => note !== (heading?.notes ?? '') && onNote(note)} placeholder="Scene notes (kept in Lorea, not on the page)" />
        </>
      ) : <p className="tsm-hint">Put the caret inside a scene.</p>}
      <p className="tsm-eyebrow">Keys</p>
      <dl className="tsm-dl tsm-keys"><dt>Enter</dt><dd>Next element</dd><dt>Tab</dt><dd>Change element</dd><dt>Shift+Tab</dt><dd>Change back</dd></dl>
    </>
  );
}

function NotesPanel({ meta, onPatch }: { meta: Meta; onPatch: (p: Partial<Meta>) => void }) {
  const tp = meta.titlePage;
  const setTp = (k: keyof typeof tp, v: string) => onPatch({ titlePage: { ...tp, [k]: v } });
  return (
    <>
      <p className="tsm-eyebrow">Format</p>
      <select className="tsm-input" value={meta.format} onChange={e => onPatch({ format: e.target.value as ScriptFormat })}>{SCRIPT_FORMATS.map(f => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}</select>
      <p className="tsm-eyebrow">Logline</p>
      <textarea className="tsm-input" rows={3} value={meta.logline ?? ''} onChange={e => onPatch({ logline: e.target.value })} placeholder="One sentence: who, what they want, what stands in the way." />
      <p className="tsm-eyebrow">Synopsis</p>
      <textarea className="tsm-input" rows={6} value={meta.synopsis ?? ''} onChange={e => onPatch({ synopsis: e.target.value })} placeholder="A short paragraph." />
      <p className="tsm-eyebrow">Title page</p>
      <input className="tsm-input" value={tp.writtenBy ?? ''} onChange={e => setTp('writtenBy', e.target.value)} placeholder="Written by" />
      <input className="tsm-input" value={tp.basedOn ?? ''} onChange={e => setTp('basedOn', e.target.value)} placeholder="Based on (optional)" />
      <input className="tsm-input" value={tp.draftDate ?? ''} onChange={e => setTp('draftDate', e.target.value)} placeholder="Draft date" />
      <textarea className="tsm-input" rows={3} value={tp.contact ?? ''} onChange={e => setTp('contact', e.target.value)} placeholder="Contact" />
    </>
  );
}

function AriaPanel({ meta, elements, activeId, scriptId, onInsert }: { meta: Meta; elements: ScriptElement[]; activeId: string | null; scriptId: string; onInsert: (text: string) => void }) {
  const [busy, setBusy] = useState<ScriptAssist | null>(null);
  const [out, setOut] = useState('');
  const run = async (mode: ScriptAssist) => {
    setBusy(mode); setOut('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/agent/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ sessionId: `script-ai-${scriptId}`, message: assistPrompt(mode, { format: meta.format, title: meta.titlePage.title, writtenBy: meta.titlePage.writtenBy, logline: meta.logline, synopsis: meta.synopsis, elements, activeId }) }),
      });
      const j = await r.json().catch(() => ({}));
      setOut(j.reply || j.message || (r.ok ? '' : 'Aria could not answer. Try again.'));
    } catch { setOut('Aria could not be reached. Check your connection.'); } finally { setBusy(null); }
  };
  const btn = (mode: ScriptAssist, label: string, Icon: React.ComponentType<{ size?: number }>) => (
    <button type="button" className="tsm-tile" disabled={!!busy} onClick={() => void run(mode)}>{busy === mode ? <RefreshCw size={13} className="tsm-spin" /> : <Icon size={13} />}{label}</button>
  );
  return (
    <>
      <p className="tsm-eyebrow">Aria</p>
      <div className="tsm-tiles">{btn('CONTINUE', 'Continue the scene', Zap)}{btn('REWRITE', 'Sharpen dialogue', Sparkles)}{btn('LOGLINE', 'Loglines', Star)}{btn('COVERAGE', 'Coverage', FileText)}</div>
      {out && (
        <>
          <div className="tsm-out">{out}</div>
          <div className="tsm-row"><button type="button" className="tsm-cta" onClick={() => { onInsert(out); setOut(''); }}><Plus size={13} /> Insert after this line</button><button type="button" className="tsm-quiet" onClick={() => setOut('')}>Clear</button></div>
        </>
      )}
      <p className="tsm-hint">You can also ask Aria in the chat to write a scene — she writes straight onto this page.</p>
    </>
  );
}

function ExportPanel({ scriptId, meta, elements, pages, cast, active, onPatch, onImport, onMarkRevision }: {
  scriptId: string; meta: Meta; elements: ScriptElement[]; pages: number; cast: number; active: ScriptElement | null;
  onPatch: (p: Partial<Meta>) => void; onImport: (made: ScriptElement[], mode: 'REPLACE' | 'APPEND', title?: string) => void; onMarkRevision: (c: RevisionColor) => void;
}) {
  const [prods, setProds] = useState<Array<{ id: string; title: string }> | null>(null);
  const [prodId, setProdId] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'REPLACE' | 'APPEND'>('APPEND');
  const file = useRef<HTMLInputElement>(null);
  const data = (): ScriptData => ({ id: scriptId, ...meta, elements, pageCount: pages, ownerId: auth.currentUser?.uid });
  const fountain = () => scriptToFountain({ titlePage: meta.titlePage, elements });
  return (
    <>
      <div className="tsm-card is-brand">
        <b>Send to production</b><small>Lock this draft and send its scenes to Film Tools.</small>
        {prods && prods.length > 0 && <select className="tsm-input" value={prodId} onChange={e => setProdId(e.target.value)} aria-label="Production">{prods.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}</select>}
        <button type="button" className="tsm-cta" disabled={busy} onClick={async () => {
          const uid = auth.currentUser?.uid; if (!uid) { setMsg('Sign in to send this script to production.'); return; }
          setBusy(true); setMsg('');
          try {
            const m = await import('../../../services/filmProductionService');
            if (!prods) { const rows = (await m.fetchMyProductions(uid)).filter(r => r.status !== 'ARCHIVED'); setProds(rows); setProdId(rows[0]?.id ?? ''); if (!rows.length) setMsg('Create or join a film production first.'); return; }
            await m.greenlightScriptToProduction(prodId, data(), uid);
            setMsg(`Sent ${elements.filter(e => e.type === 'SCENE_HEADING').length} scenes to production.`);
          } catch (e) { setMsg(e instanceof Error ? e.message : 'That did not work.'); } finally { setBusy(false); }
        }}>{busy ? <RefreshCw size={13} className="tsm-spin" /> : prods?.length ? <Check size={13} /> : <Film size={13} />} {prods?.length ? 'Greenlight this draft' : 'Choose a production'}</button>
        {msg && <p className="tsm-hint" role="status">{msg}</p>}
      </div>
      <p className="tsm-eyebrow">Export</p>
      <button type="button" className="tsm-wide" onClick={() => printScript(meta, elements)}><FileText size={13} /> PDF (print layout)</button>
      <button type="button" className="tsm-wide" onClick={() => download(`${(meta.titlePage.title || 'screenplay').replace(/\s+/g, '_')}.fountain`, fountain())}><Download size={13} /> Fountain (.fountain)</button>
      <button type="button" className="tsm-wide" onClick={() => void navigator.clipboard.writeText(fountain())}><Copy size={13} /> Copy as Fountain</button>
      <p className="tsm-eyebrow">Import a draft</p>
      <div className="tsm-row">
        <select className="tsm-input" value={mode} onChange={e => setMode(e.target.value as 'REPLACE' | 'APPEND')} aria-label="Import mode"><option value="APPEND">Add to the end</option><option value="REPLACE">Replace the script</option></select>
        <button type="button" className="tsm-wide" onClick={() => file.current?.click()}><Upload size={13} /> Choose file</button>
      </div>
      <input ref={file} type="file" hidden accept=".txt,.text,.fountain,.md,.markdown,.docx,.pdf" onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        try {
          const m = await import('../../../services/documentImport');
          if (!m.isSupportedImport(f.name)) { setMsg('Use .docx, .pdf, .txt, .fountain or .md.'); return; }
          const { title, plainText } = await m.extractDocument(f);
          const made = m.screenplayFromText(plainText);
          if (!made.length) { setMsg('No readable text in that file.'); return; }
          onImport(made, mode, title);
          setMsg(`Imported ${made.length} lines.`);
        } catch (err) { setMsg(err instanceof Error ? err.message : 'Could not read that file.'); }
      }} />
      <p className="tsm-eyebrow">Revision</p>
      <div className="tsm-swatches">
        {REVISION_COLORS.map(c => (
          <button key={c.id} type="button" title={c.label} className={meta.currentRevisionColor === c.id ? 'is-on' : ''} onClick={() => onPatch({ currentRevisionColor: c.id })}><span style={{ background: c.hex }} />{c.id.charAt(0) + c.id.slice(1).toLowerCase()}</button>
        ))}
      </div>
      <button type="button" className="tsm-quiet" disabled={!active} onClick={() => onMarkRevision(meta.currentRevisionColor ?? 'WHITE')}>Mark this line {(meta.currentRevisionColor ?? 'WHITE').toLowerCase()}</button>
      <p className="tsm-eyebrow">Stats</p>
      <dl className="tsm-dl"><dt>Scenes</dt><dd>{elements.filter(e => e.type === 'SCENE_HEADING').length}</dd><dt>Pages</dt><dd>{pages}</dd><dt>Speaking parts</dt><dd>{cast}</dd><dt>Runtime</dt><dd>~{pages} min</dd></dl>
    </>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function printScript(meta: Meta, elements: ScriptElement[]) {
  const w = window.open('', '_blank', 'noopener=no,width=900,height=1100');
  if (!w) return;
  w.document.write(screenplayPrintHtml({ titlePage: meta.titlePage, elements }));
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* the person can print from the window */ } }, 600);
}
