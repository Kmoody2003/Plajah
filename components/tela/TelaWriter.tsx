/**
 * TelaWriter — the word-processing device inside paper/screen frames (P0).
 *
 * Block-based contenteditable editing: every block has a stable id and a kind
 * (h1/h2/p/li); Enter splits into a new block, Backspace in an empty block
 * merges back, bold/italic via execCommand. Markdown-ish triggers ("# ",
 * "## ", "- " at the start of a block) retag it.
 *
 * Pristine-DOM discipline: serifed doc typography with font-optical-sizing,
 * text-wrap: pretty where supported, an opaque paper ground, and NO transforms
 * or will-change on the resting text layer — zoom is applied by the canvas to
 * the frame wrapper, never to this container itself.
 */
import { sanitizeRichText } from '../../services/tela/telaSecurity';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bold, BookHeart, CircleHelp, Feather, Italic, Heading1, Heading2, List, ListOrdered, Music2, Pilcrow, RemoveFormatting, StickyNote, TextQuote, Underline } from 'lucide-react';
import { useContextMenu, type MenuNode } from '../ui/ContextMenu';
import type { TelaBlock, TelaBlockKind, TelaTextSemanticKind, TelaWriterDevice } from '../../types';
import TextSurface from '../text/TextSurface';
import { createTextSystem, type TextSystem, type TextStory, type TextOp, type TextFrame, type TextRange, storyText, sliceStory } from '../../services/text';
import { writerDocumentOf, applyWriterEdit, applyLegacyBlocks, writerCoalesce } from './writer/writerModel';
import DocumentPageView, { documentNeedsPageView } from './writer/DocumentPageView';
import { deriveBlocks, documentEnv, pageFlourishSvg, readTheme, styleFlourishSvg, themedMargins, allStories, liveLayout, liveNotes } from '../../services/text/document';
import { ensureStoryResources, layoutStory, type StoryLayout } from '../../services/text/layout/flow';
import type { WriterOp } from '../../services/text/document/ops';
import { setParagraphStyle } from '../../services/text/model';
import { SCREENPLAY_STYLE_FOR, SCREENPLAY_TYPE_FOR } from '../../services/text/document/defaults';
import { cycleType } from '../../services/script/loreaScript';
import type { ScriptElementType, } from '../../types';
import { noteCaret, WRITER_CARET_EVENT } from './writer/caret';
import { CitePopup } from './writer/CiteAs';

/** Ask a script Writer to put the caret on a line and bring it into view (Tela script mode's scene list). */
export const WRITER_REVEAL_EVENT = 'tela:writer-reveal';

/** Screenplay elements on a script page's toolbar (Writer bound to a Lorea script — services/script/screenplay.ts). */
const SCRIPT_BAR: Array<[style: string, label: string, title: string]> = [
  ['script-scene', 'Scene', 'Scene heading — INT./EXT. PLACE - TIME'],
  ['script-action', 'Action', 'Action'],
  ['script-character', 'Character', 'Character name (Enter goes to dialogue)'],
  ['script-parenthetical', 'Paren', 'Parenthetical — (beat)'],
  ['script-dialogue', 'Dialogue', 'Dialogue'],
  ['script-transition', 'Transition', 'Transition — CUT TO:'],
  ['script-shot', 'Shot', 'Shot — CLOSE ON'],
];

export const newBlockId = () => `blk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export const makeBlock = (kind: TelaBlockKind = 'p', text = ''): TelaBlock =>
  ({ id: newBlockId(), kind, text });

/** Strip everything but the inline formatting we persist. */
function sanitizeInline(html: string): string {
  return html
    .replace(/<(?!\/?(strong|em|b|i|br|code)\b)[^>]*>/gi, '')
    .replace(/<(b)(\s[^>]*)?>/gi, '<strong>').replace(/<\/b>/gi, '</strong>')
    .replace(/<(i)(\s[^>]*)?>/gi, '<em>').replace(/<\/i>/gi, '</em>');
}

const isEmptyHtml = (html: string) =>
  !html.replace(/<br\s*\/?>/gi, '').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').trim();

// ── One block ────────────────────────────────────────────────────────────────

const BLOCK_STYLE: Record<TelaBlockKind, React.CSSProperties> = {
  h1: { fontSize: '2em', fontWeight: 700, lineHeight: 1.2, margin: '0 0 0.45em', letterSpacing: '-0.015em' },
  h2: { fontSize: '1.45em', fontWeight: 700, lineHeight: 1.25, margin: '1em 0 0.35em', letterSpacing: '-0.01em' },
  p:  { fontSize: '1em', lineHeight: 1.62, margin: '0 0 0.85em' },
  li: { fontSize: '1em', lineHeight: 1.62, margin: '0 0 0.3em 1.4em', display: 'list-item', listStyle: 'disc outside' },
  ol: { fontSize: '1em', lineHeight: 1.62, margin: '0 0 0.3em 1.5em', display: 'list-item', listStyle: 'decimal outside' },
  quote: { fontSize: '1em', lineHeight: 1.62, margin: '0.4em 0 0.85em', paddingLeft: '14px', borderLeft: '3px solid #6B0099', fontStyle: 'italic', color: '#4A3D5C' },
};

interface BlockElProps {
  block: TelaBlock;
  readOnly?: boolean;
  onInput: (id: string, html: string) => void;
  onKeyDown: (e: React.KeyboardEvent, id: string, el: HTMLElement) => void;
  onFocus: (id: string) => void;
  registerEl: (id: string, el: HTMLElement | null) => void;
}

const BlockEl = React.memo<BlockElProps>(({ block, readOnly, onInput, onKeyDown, onFocus, registerEl }) => {
  const ref = useRef<HTMLDivElement>(null);
  const semantic = block.textRole || block.semanticSpans?.at(-1)?.kind;
  const semanticColor = semantic === 'LYRIC' ? '#FF8C00' : semantic === 'POETRY' ? '#D40055' : semantic === 'JOURNAL' ? '#6B0099' : semantic === 'NOTE' ? '#2563EB' : '#705D76';

  // Only push model → DOM when they differ (typing round-trips are already equal,
  // so this never clobbers the caret mid-edit).
  useEffect(() => {
    const el = ref.current;
    const safe = sanitizeRichText(block.text);
    if (el && el.innerHTML !== safe) el.innerHTML = safe;
  }, [block.text]);

  return (
    <div style={{ position: 'relative' }} title={block.semanticSpans?.length ? block.semanticSpans.map(span => `${span.kind.toLowerCase()}: “${span.text}”`).join('\n') : undefined}>
      {semantic && <span contentEditable={false} style={{ position: 'absolute', left: -56, top: 2, width: 48, overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right', color: semanticColor, fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: 8, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', pointerEvents: 'none' }}>{block.semanticLabel || semantic}</span>}
      <div
        ref={el => { (ref as any).current = el; registerEl(block.id, el); }}
        contentEditable={!readOnly}
        suppressContentEditableWarning
        data-block-id={block.id}
        onInput={e => onInput(block.id, (e.target as HTMLElement).innerHTML)}
        onKeyDown={e => { if (ref.current) onKeyDown(e, block.id, ref.current); }}
        onFocus={() => onFocus(block.id)}
        spellCheck
        style={{ ...BLOCK_STYLE[block.kind], outline: 'none', minHeight: '1em', wordBreak: 'break-word', borderLeft: semantic ? `2px solid ${semanticColor}42` : undefined, paddingLeft: semantic ? 8 : undefined }}
      />
    </div>
  );
}, (a, b) => a.block.id === b.block.id && a.block.kind === b.block.kind && a.block.text === b.block.text && a.block.textRole === b.block.textRole && a.block.semanticLabel === b.block.semanticLabel && JSON.stringify(a.block.semanticSpans || []) === JSON.stringify(b.block.semanticSpans || []) && a.readOnly === b.readOnly);
BlockEl.displayName = 'TelaWriterBlock';

// ── Caret helpers ─────────────────────────────────────────────────────────────

function caretAtStart(el: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
  return isEmptyHtml(rangeHtml(r));
}

function rangeHtml(r: Range): string {
  const div = document.createElement('div');
  div.appendChild(r.cloneContents());
  return div.innerHTML;
}

/** Split the block's DOM at the caret; returns [beforeHtml, afterHtml]. */
function splitAtCaret(el: HTMLElement): [string, string] {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return [el.innerHTML, ''];
  const caret = sel.getRangeAt(0);
  const before = caret.cloneRange();
  before.selectNodeContents(el);
  before.setEnd(caret.startContainer, caret.startOffset);
  const after = caret.cloneRange();
  after.selectNodeContents(el);
  after.setStart(caret.startContainer, caret.startOffset);
  return [rangeHtml(before), rangeHtml(after)];
}

function placeCaret(el: HTMLElement, atEnd: boolean) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(!atEnd);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

// ── The device ────────────────────────────────────────────────────────────────

interface TelaWriterProps {
  /** Script pages: the paragraph the caret is on (Tela script mode follows it). */
  onCaretParagraph?: (paragraphId: string | null) => void;
  device: TelaWriterDevice;
  /** Ops-shaped block-list replacement — the whole ordered id list at once. */
  onChangeBlocks: (blocks: TelaBlock[]) => void;
  onWriterEdit?: (ops: WriterOp[]) => void;
  readOnly?: boolean;
  onSelectionChange?: (selection: TelaWriterSelection | null) => void;
  onTurnSelectionInto?: (selection: TelaWriterSelection, kind: 'QUESTION' | 'INSTRUCTION') => void;
}

export interface TelaWriterSelection {
  deviceId: string;
  blockId: string;
  text: string;
  startOffset: number;
  endOffset: number;
}

let sharedTextSystemPromise: Promise<TextSystem> | null = null;
export function getSharedTextSystem(): Promise<TextSystem> {
  if (!sharedTextSystemPromise) {
    sharedTextSystemPromise = createTextSystem({ preload: ['Source Serif 4', 'EB Garamond', 'Playfair Display', 'Inter'] });
  }
  return sharedTextSystemPromise;
}

const TelaWriter: React.FC<TelaWriterProps> = ({ device, onChangeBlocks, onWriterEdit, readOnly, onSelectionChange, onTurnSelectionInto, onCaretParagraph }) => {
  const [engineMode, setEngineMode] = useState<'platform' | 'blocks'>('platform');
  const [system, setSystem] = useState<TextSystem | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [selectionTool, setSelectionTool] = useState<{ selection: TelaWriterSelection; x: number; y: number; context?: boolean } | null>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const pendingFocus = useRef<{ id: string; atEnd: boolean } | null>(null);
  // Live mirror of blocks so rapid keydowns act on the latest content.
  const blocksRef = useRef(device.blocks);
  blocksRef.current = device.blocks;

  useEffect(() => {
    let live = true;
    getSharedTextSystem()
      .then(sys => { if (live) setSystem(sys); })
      .catch(err => {
        console.warn('[TelaWriter] text engine fallback to blocks:', err);
        if (live) setEngineMode('blocks');
      });
    return () => { live = false; };
  }, []);

  const doc = useMemo(() => writerDocumentOf(device), [device]);
  const isScript = device.domainBinding?.provider === 'LOREA' && device.domainBinding.entity === 'SCRIPT';
  const [caretParagraph, setCaretParagraph] = useState<string | null>(null);
  const [scriptSel, setScriptSel] = useState<TextRange | undefined>(undefined);   // script pages: controlled so a scene can be revealed
  const pageRef = useRef<HTMLDivElement | null>(null);
  // Ordinary pages: held here so a tool beside the page (cite, equation, symbol) knows where the caret was and can move it on.
  const [caretSel, setCaretSel] = useState<TextRange | undefined>(undefined);
  useEffect(() => {
    if (isScript || readOnly) return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ deviceId: string; at: TextRange['focus'] }>).detail;
      if (d?.deviceId !== device.id) return;
      setCaretSel({ anchor: d.at, focus: d.at });
      setTimeout(() => pageRef.current?.querySelector('textarea')?.focus({ preventScroll: true }), 30);
    };
    window.addEventListener(WRITER_CARET_EVENT, h);
    return () => window.removeEventListener(WRITER_CARET_EVENT, h);
  }, [isScript, readOnly, device.id]);
  useEffect(() => { if (isScript) onCaretParagraph?.(caretParagraph); }, [isScript, caretParagraph, onCaretParagraph]);
  useEffect(() => {
    if (!isScript) return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ deviceId: string; paragraphId: string; offset?: number }>).detail;
      if (!d || d.deviceId !== device.id) return;
      const pos = { paragraphId: d.paragraphId, offset: Math.max(0, d.offset ?? 0) };
      setScriptSel({ anchor: pos, focus: pos });
      setCaretParagraph(d.paragraphId);
      // the engine's input sits at the caret: focusing it scrolls the line into view
      setTimeout(() => { const ta = pageRef.current?.querySelector('textarea'); if (ta) { ta.focus({ preventScroll: true }); ta.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }, 60);
    };
    window.addEventListener(WRITER_REVEAL_EVENT, h);
    return () => window.removeEventListener(WRITER_REVEAL_EVENT, h);
  }, [isScript, device.id]);

  // A themed page (services/tela/docTemplates) is drawn at true page size with the document's
  // own stylesheet, page setup (margins, columns) and flourishes. Plain pages keep the classic
  // fixed text block, so documents made before themes look exactly as they did.
  const theme = useMemo(() => readTheme(doc.theme), [doc.theme]);
  // Imported documents (services/text/formats) also draw at their own page size and stylesheet.
  const ownPage = !!theme || !!doc.source;
  const [editImported, setEditImported] = useState(false);
  const themedSystem = useMemo<TextSystem | null>(() => {
    if (!system || !ownPage) return null;
    const env = documentEnv(system, doc);
    return { ...system, env, sheet: doc.styles, ensure: story => ensureStoryResources(env, story), layout: (story, fr, o) => layoutStory(env, story, fr, o) };
  }, [system, doc.styles, ownPage]);
  const setup = doc.sections[0]?.setup;
  const pageBox = useMemo(() => {
    if (!ownPage || !setup) return null;
    const m = theme ? themedMargins(theme, setup.margins) : setup.margins;
    return { width: setup.width, height: setup.height, content: { x: m.left + (setup.margins.gutter || 0), y: m.top, width: setup.width - m.left - m.right - (setup.margins.gutter || 0), height: setup.height - m.top - m.bottom } };
  }, [theme, setup, ownPage]);
  const [themedLayout, setThemedLayout] = useState<StoryLayout | null>(null);
  const pageArt = useMemo(() => (theme && pageBox ? pageFlourishSvg(theme, pageBox) : ''), [theme, pageBox]);
  const wordArt = useMemo(() => (theme && themedLayout ? styleFlourishSvg(theme, themedLayout, doc.story, doc.styles.defaultParagraph) : ''), [theme, themedLayout, doc.story, doc.styles]);

  // Footnotes: their numbers in the text, and the notes themselves at the foot of the page.
  const hasNotes = Object.keys(doc.notes).length > 0, base = themedSystem ?? system;
  const [noteFonts, setNoteFonts] = useState(0);
  useEffect(() => { if (!hasNotes || !base) return; let live = true; void ensureStoryResources({ ...base.env, sheet: doc.styles }, { id: 'all', paragraphs: allStories(doc).flatMap(s => s.paragraphs.filter(p => !p.table)) }).then(() => { if (live) setNoteFonts(v => v + 1); }); return () => { live = false; }; }, [base, hasNotes, doc.notes]);
  const surface = useMemo<TextSystem | null>(() => (base ? { ...base, layout: (story, fr) => liveLayout(base, doc, story, fr) } : null), [base, doc.notes, doc.settings]);
  const notes = useMemo(() => (hasNotes && base ? liveNotes(base, doc, pageBox?.content ?? { x: 72, y: 64, width: 672, height: 928 }) : null), [base, hasNotes, doc, pageBox, noteFonts]);
  const noteRoom = notes?.height ?? 0;

  const frames = useMemo<TextFrame[]>(() => pageBox && setup ? [{
    id: 'body', ...pageBox.content, height: pageBox.content.height - noteRoom,
    columns: Math.max(1, setup.columns?.count || 1), gutter: setup.columns?.gap,
  }] : [{
    id: 'body',
    x: 72,
    y: 64,
    width: 672,
    height: 928 - noteRoom,
  }], [pageBox, setup, noteRoom]);

  const handleEngineChange = useCallback((nextStory: TextStory, textOps: TextOp[]) => {
    const ops: WriterOp[] = [{ type: 'text', target: { kind: 'body' }, ops: textOps }];
    if (onWriterEdit) {
      onWriterEdit(ops);
    }
    onChangeBlocks(deriveBlocks(nextStory));
  }, [onWriterEdit, onChangeBlocks]);

  const registerEl = useCallback((id: string, el: HTMLElement | null) => {
    if (el) els.current.set(id, el); else els.current.delete(id);
  }, []);

  useEffect(() => {
    if (!pendingFocus.current) return;
    const { id, atEnd } = pendingFocus.current;
    const el = els.current.get(id);
    if (el) { el.focus(); placeCaret(el, atEnd); pendingFocus.current = null; }
  });

  const handleInput = useCallback((id: string, html: string) => {
    const blocks = blocksRef.current;
    const i = blocks.findIndex(b => b.id === id);
    if (i < 0) return;
    let next = [...blocks];
    const clean = sanitizeInline(html);
    // Markdown-ish retag triggers at the start of a block.
    const plain = clean.replace(/<[^>]+>/g, '');
    const trigger = plain.match(/^(#{1,2}|-)\s/);
    if (trigger && blocks[i].kind === 'p') {
      const kind: TelaBlockKind = trigger[1] === '#' ? 'h1' : trigger[1] === '##' ? 'h2' : 'li';
      const stripped = clean.replace(/^(#{1,2}|-)\s/, '');
      next[i] = { ...blocks[i], kind, text: stripped };
      const el = els.current.get(id);
      if (el) { el.innerHTML = stripped; placeCaret(el, true); }
    } else {
      next[i] = { ...blocks[i], text: clean };
    }
    onChangeBlocks(next);
  }, [onChangeBlocks]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent, id: string, el: HTMLElement) => {
    const blocks = blocksRef.current;
    const i = blocks.findIndex(b => b.id === id);
    if (i < 0) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const [before, after] = splitAtCaret(el);
      // A new li continues the list; everything else continues as a paragraph.
      const nextKind: TelaBlockKind = blocks[i].kind === 'li' && !isEmptyHtml(el.innerHTML) ? 'li' : 'p';
      const fresh = makeBlock(nextKind, sanitizeInline(after));
      const next = [...blocks];
      next[i] = { ...blocks[i], text: sanitizeInline(before) };
      next.splice(i + 1, 0, fresh);
      pendingFocus.current = { id: fresh.id, atEnd: false };
      onChangeBlocks(next);
      return;
    }

    if (e.key === 'Backspace') {
      const empty = isEmptyHtml(el.innerHTML);
      if (empty && i > 0) {
        // Empty block → remove it, land at the end of the previous block.
        e.preventDefault();
        const next = blocks.filter(b => b.id !== id);
        pendingFocus.current = { id: blocks[i - 1].id, atEnd: true };
        onChangeBlocks(next);
        return;
      }
      if (!empty && i > 0 && caretAtStart(el)) {
        // Caret at the very start → merge this block into the previous one.
        e.preventDefault();
        const prev = blocks[i - 1];
        const merged = { ...prev, text: sanitizeInline(prev.text + el.innerHTML) };
        const next = [...blocks];
        next[i - 1] = merged;
        next.splice(i, 1);
        pendingFocus.current = { id: prev.id, atEnd: true };
        onChangeBlocks(next);
        return;
      }
      if (empty && i === 0 && blocks[i].kind !== 'p') {
        // Backspace on a lone empty heading/li demotes it to a paragraph.
        e.preventDefault();
        const next = [...blocks];
        next[i] = { ...blocks[i], kind: 'p' };
        onChangeBlocks(next);
      }
      return;
    }

    // Bold / italic (execCommand still works everywhere for this, and keeps P0 pragmatic).
    if ((e.metaKey || e.ctrlKey) && (e.key === 'b' || e.key === 'i')) {
      e.preventDefault();
      document.execCommand(e.key === 'b' ? 'bold' : 'italic');
      handleInput(id, el.innerHTML);
    }
  }, [onChangeBlocks, handleInput]);

  const setKind = useCallback((kind: TelaBlockKind) => {
    const blocks = blocksRef.current;
    const id = focusedId ?? blocks[blocks.length - 1]?.id;
    const i = blocks.findIndex(b => b.id === id);
    if (i < 0) return;
    const next = [...blocks];
    next[i] = { ...next[i], kind };
    pendingFocus.current = { id: next[i].id, atEnd: true };
    onChangeBlocks(next);
  }, [focusedId, onChangeBlocks]);

  // Script pages: the element of the caret's line is its paragraph style (Lorea gets the type from it).
  const caretStyle = isScript ? doc.story.paragraphs.find(p => p.id === caretParagraph)?.styleId : undefined;
  // Lorea's keys: Tab cycles the line's element (Action → Character → Paren → Transition → Scene), Shift+Tab goes back.
  const onScriptKey = (e: React.KeyboardEvent) => {
    if (!isScript || readOnly || e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = (caretStyle && SCREENPLAY_TYPE_FOR[caretStyle]) as ScriptElementType | undefined;
    e.preventDefault(); e.stopPropagation();
    const next = SCREENPLAY_STYLE_FOR[cycleType(cur ?? 'ACTION', e.shiftKey)];
    if (next) setScriptElement(next);
  };
  const setScriptElement = (styleId: string) => {
    const id = caretParagraph ?? doc.story.paragraphs[doc.story.paragraphs.length - 1]?.id;
    if (!id || readOnly) return;
    const op: TextOp = { type: 'setParagraphStyle', paragraphIds: [id], styleId };
    handleEngineChange(setParagraphStyle(doc.story, [id], styleId), [op]);
  };

  const exec = useCallback((cmd: 'bold' | 'italic' | 'underline' | 'removeFormat') => {
    document.execCommand(cmd);
    const id = focusedId;
    const el = id ? els.current.get(id) : null;
    if (id && el) handleInput(id, el.innerHTML);
  }, [focusedId, handleInput]);

  const clearBlockFormatting = useCallback(() => {
    const blocks = blocksRef.current;
    const id = focusedId ?? blocks[blocks.length - 1]?.id;
    const i = blocks.findIndex(b => b.id === id);
    if (i < 0) return;
    const plain = (els.current.get(blocks[i].id)?.innerText ?? blocks[i].text.replace(/<[^>]+>/g, ''));
    const next = [...blocks];
    next[i] = { id: blocks[i].id, kind: 'p', text: plain };
    onChangeBlocks(next);
  }, [focusedId, onChangeBlocks]);

  const writerContextMenu = useContextMenu<{ hasSelection: boolean; selectedText: string }>(ctx => {
    const items: MenuNode<{ hasSelection: boolean; selectedText: string }>[] = [
      { kind: 'header', label: 'Document Text' },
      {
        id: 'cut',
        label: 'Cut',
        shortcut: 'Ctrl+X',
        disabled: readOnly || !ctx.hasSelection,
        onSelect: () => {
          if (ctx.selectedText) navigator.clipboard?.writeText(ctx.selectedText).catch(() => {});
          document.execCommand('cut');
          const el = focusedId ? els.current.get(focusedId) : null;
          if (focusedId && el) handleInput(focusedId, el.innerHTML);
        },
      },
      {
        id: 'copy',
        label: 'Copy',
        shortcut: 'Ctrl+C',
        disabled: !ctx.hasSelection,
        onSelect: () => {
          if (ctx.selectedText) navigator.clipboard?.writeText(ctx.selectedText).catch(() => {});
          else document.execCommand('copy');
        },
      },
      {
        id: 'paste-plain',
        label: 'Paste Plain Text',
        shortcut: 'Ctrl+Shift+V',
        disabled: readOnly,
        onSelect: () => {
          navigator.clipboard?.readText().then(txt => {
            if (!txt) return;
            document.execCommand('insertText', false, txt);
            const el = focusedId ? els.current.get(focusedId) : null;
            if (focusedId && el) handleInput(focusedId, el.innerHTML);
          }).catch(() => {});
        },
      },
      {
        id: 'select-all',
        label: 'Select All',
        shortcut: 'Ctrl+A',
        onSelect: () => document.execCommand('selectAll'),
      },
      { kind: 'separator' },
      {
        id: 'format',
        label: 'Font Style',
        disabled: readOnly,
        submenu: [
          { id: 'bold', label: 'Bold', shortcut: 'Ctrl+B', onSelect: () => exec('bold') },
          { id: 'italic', label: 'Italic', shortcut: 'Ctrl+I', onSelect: () => exec('italic') },
          { id: 'underline', label: 'Underline', shortcut: 'Ctrl+U', onSelect: () => exec('underline') },
          { id: 'clear-inline', label: 'Clear Formatting', onSelect: clearBlockFormatting },
        ],
      },
      {
        id: 'paragraph',
        label: 'Paragraph Role',
        disabled: readOnly,
        submenu: [
          { id: 'role-p', label: 'Body Paragraph', checked: focusedKind === 'p', onSelect: () => setKind('p') },
          { id: 'role-h1', label: 'Heading 1', checked: focusedKind === 'h1', onSelect: () => setKind('h1') },
          { id: 'role-h2', label: 'Heading 2', checked: focusedKind === 'h2', onSelect: () => setKind('h2') },
          { id: 'role-li', label: 'Bullet List', checked: focusedKind === 'li', onSelect: () => setKind(focusedKind === 'li' ? 'p' : 'li') },
          { id: 'role-ol', label: 'Numbered List', checked: focusedKind === 'ol', onSelect: () => setKind(focusedKind === 'ol' ? 'p' : 'ol') },
          { id: 'role-quote', label: 'Block Quote', checked: focusedKind === 'quote', onSelect: () => setKind(focusedKind === 'quote' ? 'p' : 'quote') },
        ],
      },
      { id: 'clear-fmt', label: 'Clear Formatting', disabled: readOnly, onSelect: clearBlockFormatting },
    ];
    return items;
  });

  const captureSelection = useCallback((anchor?: { x: number; y: number; context?: boolean }) => {
    if (readOnly) return;
    const selected = window.getSelection();
    if (!selected || selected.rangeCount === 0 || selected.isCollapsed) { setSelectionTool(null); onSelectionChange?.(null); return; }
    const range = selected.getRangeAt(0);
    const node = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE ? range.commonAncestorContainer as Element : range.commonAncestorContainer.parentElement;
    const blockEl = node?.closest?.('[data-block-id]') as HTMLElement | null;
    const text = selected.toString().replace(/\s+/g, ' ').trim();
    if (!blockEl || !text) { setSelectionTool(null); onSelectionChange?.(null); return; }
    const before = range.cloneRange(); before.selectNodeContents(blockEl); before.setEnd(range.startContainer, range.startOffset);
    const startOffset = before.toString().length;
    const selection: TelaWriterSelection = { deviceId: device.id, blockId: blockEl.dataset.blockId!, text, startOffset, endOffset: startOffset + selected.toString().length };
    const box = range.getBoundingClientRect();
    setSelectionTool({ selection, x: clampToViewport(anchor?.x ?? box.left + box.width / 2, 230), y: Math.max(12, anchor?.y ?? box.top - 48), context: anchor?.context });
    onSelectionChange?.(selection);
  }, [device.id, onSelectionChange, readOnly]);

  const defineSemantic = useCallback((selection: TelaWriterSelection, kind: TelaTextSemanticKind) => {
    const blocks = blocksRef.current;
    const index = blocks.findIndex(block => block.id === selection.blockId);
    if (index < 0) return;
    const block = blocks[index];
    const wholeText = (els.current.get(block.id)?.innerText || block.text.replace(/<[^>]+>/g, '')).trim();
    const coversBlock = selection.text.trim() === wholeText;
    const span = { id: newBlockId(), kind, startOffset: selection.startOffset, endOffset: selection.endOffset, text: selection.text, createdAt: Date.now() };
    const next = [...blocks];
    next[index] = {
      ...block,
      ...(coversBlock ? { textRole: kind, semanticLabel: kind === 'LYRIC' ? 'Lyric' : kind === 'POETRY' ? 'Poetry' : kind === 'JOURNAL' ? 'Journal' : kind === 'NOTE' ? 'Note' : 'Quote' } : {}),
      semanticSpans: [...(block.semanticSpans || []).filter(existing => existing.startOffset !== span.startOffset || existing.endOffset !== span.endOffset), span],
    };
    onChangeBlocks(next);
    setSelectionTool(null);
    onSelectionChange?.(null);
  }, [onChangeBlocks, onSelectionChange]);

  const focusedKind = device.blocks.find(b => b.id === focusedId)?.kind;

  const toolBtn = (active: boolean): React.CSSProperties => ({
    display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: 7,
    border: 'none', cursor: 'pointer',
    background: active ? 'var(--pj-purple-soft, rgba(107,0,153,0.16))' : 'transparent',
    color: active ? 'var(--pj-purple, #6B0099)' : '#6E6480',
  });

  return (
    <div className="tela-writer" style={{ position: 'relative', height: '100%' }}>
      {/* Formatting strip — chrome, not paper; hidden while read-only/printing. */}
      {!readOnly && (
        <div
          className="tela-writer-tools"
          onMouseDown={e => e.preventDefault() /* keep the text selection */}
          style={{
            position: 'absolute', top: 6, right: 10, zIndex: 3,
            display: 'flex', alignItems: 'center', gap: 4, padding: 3,
            background: '#F5F2F8', border: '1px solid #E3DEEA', borderRadius: 9,
            opacity: focusedId || engineMode === 'platform' ? 1 : 0.45, transition: 'opacity 160ms',
          }}
        >
          {editImported && documentNeedsPageView(doc) && (
            <button type="button" title="Back to the full page with its tables (click a cell to edit it)" onClick={() => setEditImported(false)}
              style={{ height: 24, padding: '0 8px', borderRadius: 6, fontSize: 10, fontWeight: 800, border: '1px solid #E3DEEA', cursor: 'pointer', background: '#fff', color: '#4a3d5c' }}>
              Show tables
            </button>
          )}
          <span style={{ width: 1, height: 16, background: '#E3DEEA', margin: '0 2px' }} />
          {isScript && engineMode === 'platform' ? SCRIPT_BAR.map(([style, label, title]) => (
            <button key={style} title={title} data-script-element={SCREENPLAY_TYPE_FOR[style]} onMouseDown={e => e.preventDefault()} onClick={() => setScriptElement(style)}
              style={{ ...toolBtn(caretStyle === style), width: 'auto', padding: '0 7px', font: '700 10.5px "Courier Prime", ui-monospace, monospace' }}>{label}</button>
          )) : (
            <>
              <button title="Heading 1 (# )" style={toolBtn(focusedKind === 'h1')} onClick={() => setKind('h1')}><Heading1 size={14} /></button>
              <button title="Heading 2 (## )" style={toolBtn(focusedKind === 'h2')} onClick={() => setKind('h2')}><Heading2 size={14} /></button>
              <button title="Paragraph" style={toolBtn(focusedKind === 'p')} onClick={() => setKind('p')}><Pilcrow size={14} /></button>
              <button title="Bullet list (- )" style={toolBtn(focusedKind === 'li')} onClick={() => setKind(focusedKind === 'li' ? 'p' : 'li')}><List size={14} /></button>
              <button title="Numbered list" style={toolBtn(focusedKind === 'ol')} onClick={() => setKind(focusedKind === 'ol' ? 'p' : 'ol')}><ListOrdered size={14} /></button>
              <button title="Quote" style={toolBtn(focusedKind === 'quote')} onClick={() => setKind(focusedKind === 'quote' ? 'p' : 'quote')}><TextQuote size={14} /></button>
            </>
          )}
          <span style={{ width: 1, height: 16, background: '#E3DEEA', margin: '0 2px' }} />
          <button title="Bold (Ctrl+B)" style={toolBtn(false)} onClick={() => exec('bold')}><Bold size={14} /></button>
          <button title="Italic (Ctrl+I)" style={toolBtn(false)} onClick={() => exec('italic')}><Italic size={14} /></button>
          <button title="Underline (Ctrl+U)" style={toolBtn(false)} onClick={() => exec('underline')}><Underline size={14} /></button>
          <button title="Clear formatting" style={toolBtn(false)} onClick={clearBlockFormatting}><RemoveFormatting size={14} /></button>
        </div>
      )}

      {/* The text layer: opaque paper, serifed, no transform / will-change at rest. */}
      {engineMode === 'platform' && system && !editImported && documentNeedsPageView(doc) ? (
        <DocumentPageView system={system} doc={doc} readOnly={readOnly} onWriterEdit={onWriterEdit} onEdit={readOnly ? undefined : () => setEditImported(true)} />
      ) : engineMode === 'platform' && system ? (
        <div
          ref={pageRef}
          onKeyDownCapture={isScript ? onScriptKey : undefined}
          className="tela-writer-page tela-writer-page-engine"
          style={{
            height: '100%',
            overflowY: 'visible',
            background: theme ? theme.palette.paper : '#FFFFFF',
            color: '#1B1523',
            cursor: readOnly ? 'default' : 'text',
            padding: ownPage ? 0 : '24px 32px',
          }}
          data-doc-theme={theme?.id}
        >
          <TextSurface
            system={surface ?? system}
            story={doc.story}
            frames={frames}
            readOnly={readOnly}
            onChange={handleEngineChange}
            selection={isScript ? scriptSel : caretSel}
            onSelectionChange={isScript ? r => { setScriptSel(r); setCaretParagraph(r.focus.paragraphId); } : readOnly ? undefined : r => { setCaretSel(r); noteCaret(device.id, r); }}
            showFrames={false}
            style={{ minHeight: '100%' }}
            viewBox={pageBox ? [0, 0, pageBox.width, pageBox.height] : noteRoom ? [64, 56, 688, 944] : undefined}
            onLayout={theme ? setThemedLayout : undefined}
            underlay={theme || notes ? <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: pageArt + wordArt + (notes?.svg ?? '') }} /> : undefined}
          />
        </div>
      ) : (
        <div
          className="tela-writer-page"
          style={{
            height: '100%',
            overflowY: 'visible',
            background: '#FFFFFF',            // opaque ground — never composited translucently
            color: '#1B1523',
            fontFamily: '"Source Serif 4", "Source Serif Pro", Georgia, "Times New Roman", serif',
            fontOpticalSizing: 'auto',
            textWrap: 'pretty',               // ignored where unsupported — graceful
            fontSize: 17,
            padding: '64px 72px',
            cursor: readOnly ? 'default' : 'text',
          } as React.CSSProperties}
          onClick={e => {
            // Clicking the empty paper below the last block puts the caret there.
            if (readOnly || e.target !== e.currentTarget) return;
            const last = blocksRef.current[blocksRef.current.length - 1];
            const el = last && els.current.get(last.id);
            if (el) { el.focus(); placeCaret(el, true); }
          }}
          onPointerUp={() => setTimeout(captureSelection, 0)}
          onKeyUp={() => setTimeout(captureSelection, 0)}
          onContextMenu={event => {
            if (readOnly) return;
            event.preventDefault();
            event.stopPropagation();
            const selected = window.getSelection();
            const selectedText = selected && !selected.isCollapsed ? selected.toString() : '';
            if (selectedText.trim()) captureSelection({ x: event.clientX, y: event.clientY, context: true });
            writerContextMenu.openAt(event.clientX, event.clientY, { hasSelection: !!selectedText.trim(), selectedText });
          }}
        >
          {device.blocks.map(b => (
            <BlockEl
              key={b.id}
              block={b}
              readOnly={readOnly}
              onInput={handleInput}
              onKeyDown={handleKeyDown}
              onFocus={setFocusedId}
              registerEl={registerEl}
            />
          ))}
        </div>
      )}
      {writerContextMenu.node}
      {!readOnly && !isScript && engineMode === 'platform' && <CitePopup deviceId={device.id} story={doc.story} at={caretSel?.focus} page={pageRef} />}
      {!readOnly && selectionTool && createPortal(
        <div onMouseDown={event => event.preventDefault()} style={{ position: 'fixed', left: selectionTool.x, top: selectionTool.y, transform: 'translateX(-50%)', zIndex: 420, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 3, maxWidth: 460, padding: 4, borderRadius: 11, background: 'rgba(20,13,32,.97)', border: '1px solid rgba(255,255,255,.14)', boxShadow: '0 12px 36px rgba(0,0,0,.35)' }}>
          {onTurnSelectionInto && <><button type="button" onClick={() => onTurnSelectionInto(selectionTool.selection, 'QUESTION')} style={{ display: 'flex', alignItems: 'center', gap: 5, height: 30, padding: '0 9px', border: 0, borderRadius: 8, color: '#fff', background: 'linear-gradient(135deg,#6B0099,#D40055)', fontSize: 10.5, fontWeight: 800, cursor: 'pointer' }}><CircleHelp size={13}/> Question</button>
          <button type="button" onClick={() => onTurnSelectionInto(selectionTool.selection, 'INSTRUCTION')} style={{ display: 'flex', alignItems: 'center', gap: 5, height: 30, padding: '0 9px', border: 0, borderRadius: 8, color: '#D9CFE4', background: 'rgba(255,255,255,.07)', fontSize: 10.5, fontWeight: 800, cursor: 'pointer' }}><TextQuote size={13}/> Instruction</button></>}
          <button type="button" onClick={() => defineSemantic(selectionTool.selection, 'LYRIC')} style={semanticButton('#FF8C00')}><Music2 size={13}/> Lyric</button>
          <button type="button" onClick={() => defineSemantic(selectionTool.selection, 'POETRY')} style={semanticButton('#FF6B9D')}><Feather size={13}/> Poetry</button>
          <button type="button" onClick={() => defineSemantic(selectionTool.selection, 'NOTE')} style={semanticButton('#8EC5FF')}><StickyNote size={13}/> Note</button>
          <button type="button" onClick={() => defineSemantic(selectionTool.selection, 'JOURNAL')} style={semanticButton('#D0BCFF')}><BookHeart size={13}/> Journal</button>
        </div>,
        document.body,
      )}
    </div>
  );
};

function clampToViewport(value: number, padding: number) {
  if (typeof window === 'undefined') return value;
  return Math.max(padding, Math.min(window.innerWidth - padding, value));
}

function semanticButton(color: string): React.CSSProperties {
  return { display: 'flex', alignItems: 'center', gap: 5, height: 30, padding: '0 9px', border: '1px solid rgba(255,255,255,.09)', borderRadius: 8, color, background: 'rgba(255,255,255,.055)', fontSize: 10.5, fontWeight: 800, cursor: 'pointer' };
}

export default TelaWriter;
