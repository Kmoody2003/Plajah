// One screenplay for Plajah. Lorea's screenwriter (components/ScriptWritingStudio.tsx) owns the record —
// ScriptData in Firestore scripts/{id} — and Tela's Writer binds to it the same way it binds Chora lyrics
// (TelaDomainBinding provider 'LOREA', entity 'SCRIPT'). Each ScriptElement is one Writer paragraph whose
// style is the element type (script-scene, script-character… in services/text/document/defaults.ts); the
// block keeps the element id in `domainBlockId` and the type in `domainBlockKind: 'SCRIPT:<TYPE>'`, so edits
// in either place land in the same script with ids, revision colours, notes and character links intact.
//
// Pure: no Firebase. Store: services/script/scriptStore.ts. Tela wiring: services/telaDomainAdapters.ts.

import type { ScriptData, ScriptElement, ScriptElementType, ScriptFormat, TelaBlock, TelaDomainBinding, TelaWriterDevice } from '../../types';
import { documentParts, newSection, pageSetup, SCREENPLAY_GALLERY, SCREENPLAY_MARGINS, SCRIPT_KIND_PREFIX, writerStyleSheet } from '../text/document/defaults';
import type { WriterTheme } from '../text/document/theme';
import type { WriterDocumentParts } from '../text/document/types';
import { storyFromBlocks } from '../text/document/blocks';

export const SCRIPT_TYPES: ScriptElementType[] = ['SCENE_HEADING', 'ACTION', 'CHARACTER', 'DIALOGUE', 'PARENTHETICAL', 'TRANSITION', 'SHOT', 'SECTION', 'NOTE'];
const TYPES = new Set<string>(SCRIPT_TYPES);

const inline = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
const plain = (html: string) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');
let seq = 0;
export const newElementId = () => `el_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The element type a Tela block carries, if it is a screenplay line. */
export function blockScriptType(b: Pick<TelaBlock, 'domainBlockKind'>): ScriptElementType | null {
  const k = b.domainBlockKind;
  if (!k || !k.startsWith(SCRIPT_KIND_PREFIX)) return null;
  const t = k.slice(SCRIPT_KIND_PREFIX.length);
  return TYPES.has(t) ? (t as ScriptElementType) : null;
}

/**
 * What a line typed without a style is (pasted text, a line typed in plain Tela) — Fountain's rules:
 * INT./EXT. → scene; (…) → parenthetical; ALL CAPS ending "TO:" → transition; after a character or
 * parenthetical → dialogue; a short ALL CAPS line → character; anything else → action.
 */
export function classifyLine(text: string, prev: ScriptElementType | null): ScriptElementType {
  const t = text.trim();
  if (/^(INT|EXT|EST|INT\.?\/EXT|I\/E)[.\s]/i.test(t)) return 'SCENE_HEADING';
  if (/^\(.*\)$/.test(t)) return 'PARENTHETICAL';
  const caps = t === t.toUpperCase() && /[A-Z]/.test(t);
  if (caps && (/TO:$/.test(t) || /^FADE (IN|OUT)/.test(t))) return 'TRANSITION';
  if (prev === 'CHARACTER' || prev === 'PARENTHETICAL') return 'DIALOGUE';
  if (caps && t.length <= 38 && !/[.!?]$/.test(t.replace(/\(.*\)$/, '').trim())) return 'CHARACTER';
  return 'ACTION';
}

/** A line first typed in Tela keeps its paragraph's id ('tw_<paragraph>'), so ids are stable both ways. */
const TELA_LINE = 'tw_';
/** The Tela paragraph id an element lives in. */
export const blockIdFor = (elId: string) => (elId.startsWith(TELA_LINE) ? elId.slice(TELA_LINE.length) : `blk_${safe(elId)}`);

/** Lorea elements → Tela Writer blocks (styled by type, ids kept). */
export function scriptElementsToBlocks(elements: ScriptElement[]): TelaBlock[] {
  const out = elements.map(el => ({
    id: blockIdFor(el.id),
    kind: (el.type === 'SCENE_HEADING' || el.type === 'SECTION' ? 'h2' : 'p') as TelaBlock['kind'],
    text: inline(el.text ?? ''),
    domainBlockId: el.id,
    domainBlockKind: SCRIPT_KIND_PREFIX + el.type,
    ...(el.locked ? { domainBlockLocked: true } : {}),
  }));
  return out.length ? out : [{ id: `blk_${newElementId()}`, kind: 'h2', text: '', domainBlockKind: `${SCRIPT_KIND_PREFIX}SCENE_HEADING` }];
}

/**
 * Tela Writer blocks → Lorea elements. Ids, revision colours, notes and character links come back from
 * `prior` (the script as it was); a paragraph split in Tela (Enter copies the id) gets a fresh id.
 */
export function blocksToScriptElements(blocks: TelaBlock[], prior: ScriptElement[] = []): ScriptElement[] {
  const before = new Map(prior.map(e => [e.id, e]));
  const seen = new Set<string>();
  const out: ScriptElement[] = [];
  let prev: ScriptElementType | null = null;
  for (const b of blocks) {
    const text = plain(b.text ?? '');
    const type = blockScriptType(b) ?? (text.trim() ? classifyLine(text, prev) : prev === 'CHARACTER' ? 'DIALOGUE' : 'ACTION');
    // Enter in Tela copies the paragraph meta, so a split line repeats the id: the later one becomes its own line.
    let id = b.domainBlockId && !seen.has(b.domainBlockId) ? b.domainBlockId : `${TELA_LINE}${b.id}`;
    if (seen.has(id)) id = newElementId();
    seen.add(id);
    const old = before.get(id);
    const el: ScriptElement = { ...(old ?? {}), id, type, text };
    if (b.domainBlockLocked) el.locked = true;
    out.push(el);
    prev = type;
  }
  return out;
}

export function scriptBinding(script: Pick<ScriptData, 'id' | 'titlePage'>): TelaDomainBinding {
  return { provider: 'LOREA', entity: 'SCRIPT', direction: 'BIDIRECTIONAL', recordId: script.id, field: 'elements', label: `${script.titlePage?.title || 'Untitled'} · screenplay` };
}

/**
 * The script page's theme. Tela's Writer draws a page with the document's own stylesheet and true page
 * margins only when the page has a theme (components/tela/TelaWriter.tsx); this one is plain white paper
 * with no flourishes — it exists so the screenplay styles and the 1.5" binding margin apply.
 */
export const SCREENPLAY_THEME: WriterTheme = {
  id: 'screenplay', name: 'Screenplay',
  palette: { paper: '#ffffff', ink: '#111111', muted: '#555555', accent: '#6B0099', accent2: '#D40055' },
  page: { minMargins: { top: 1, right: 1, bottom: 1, left: 1.5 } },
  styles: {},
};

/** Page parts for a script: screenplay theme, margins and styles (older saved pages get any styles they lack). */
export function screenplayParts(existing?: WriterDocumentParts): WriterDocumentParts {
  if (!existing) return documentParts({ theme: SCREENPLAY_THEME, sections: [newSection(pageSetup('letter', 'portrait', { margins: SCREENPLAY_MARGINS }))] });
  const builtin = writerStyleSheet().paragraph;
  const missing = SCREENPLAY_GALLERY.filter(id => !existing.styles?.paragraph?.[id]);
  return {
    ...existing,
    theme: existing.theme ?? SCREENPLAY_THEME,
    ...(missing.length && existing.styles ? { styles: { ...existing.styles, paragraph: { ...existing.styles.paragraph, ...Object.fromEntries(missing.map(id => [id, builtin[id]])) } } } : {}),
  };
}

/** A Tela Writer bound to a Lorea script. Pass the existing device to keep its page setup and rich story. */
export function scriptToTelaWriter(script: ScriptData, existing?: TelaWriterDevice, newDeviceId = `dev_${Math.random().toString(36).slice(2, 10)}`): TelaWriterDevice {
  const blocks = scriptElementsToBlocks(script.elements ?? []);
  // Existing: the Writer reconciles its story with the new blocks, keeping rich formatting where lines are unchanged.
  if (existing) return { ...existing, blocks, domainBinding: scriptBinding(script), ...(existing.document ? { document: screenplayParts(existing.document) } : {}) };
  return {
    id: newDeviceId, type: 'WRITER', mode: 'DOCUMENT', blocks, story: storyFromBlocks(blocks),
    document: screenplayParts(),
    domainBinding: scriptBinding(script),
  };
}

export type ScriptWriter = TelaWriterDevice & { domainBinding: TelaDomainBinding & { provider: 'LOREA'; entity: 'SCRIPT'; recordId: string } };
export function isScriptWriter(d: unknown): d is ScriptWriter {
  const w = d as TelaWriterDevice | undefined;
  return !!w && w.type === 'WRITER' && w.domainBinding?.provider === 'LOREA' && w.domainBinding.entity === 'SCRIPT' && !!w.domainBinding.recordId;
}

/** A blank screenplay: one scene heading and an action line to start typing in. */
export function blankScript(opts: { id?: string; title?: string; ownerId?: string; format?: ScriptFormat; linkedWorldId?: string; now?: number }): ScriptData {
  const s = starterScript({ ...opts, title: opts.title || 'Untitled screenplay' });
  return { ...s, elements: [{ id: newElementId(), type: 'SCENE_HEADING', text: 'INT. LOCATION - DAY' }, { id: newElementId(), type: 'ACTION', text: '' }], ...(opts.linkedWorldId ? { linkedWorldId: opts.linkedWorldId } : {}) };
}

/** A new script with a page already started (Plan, "new screenplay" in Tela). */
export function starterScript(opts: { id?: string; title: string; ownerId?: string; characters?: string[]; notes?: string; format?: ScriptFormat; logline?: string; now?: number }): ScriptData {
  const now = opts.now ?? Date.now();
  const cast = (opts.characters?.length ? opts.characters : ['Hero']).map(c => c.toUpperCase());
  const el = (type: ScriptElementType, text: string): ScriptElement => ({ id: newElementId(), type, text });
  const elements: ScriptElement[] = [
    ...(opts.notes ? [el('NOTE', opts.notes.slice(0, 2000))] : []),
    el('SCENE_HEADING', 'INT. LOCATION - DAY'),
    el('ACTION', `We meet ${cast[0]}.`),
    el('CHARACTER', cast[0]), el('DIALOGUE', 'First line.'),
    ...(cast[1] ? [el('CHARACTER', cast[1]), el('DIALOGUE', 'Reply.')] : []),
    el('TRANSITION', 'CUT TO:'),
  ];
  const d = new Date(now);
  return {
    id: opts.id ?? `scr_${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    format: opts.format ?? 'FEATURE_FILM',
    ...(opts.logline ? { logline: opts.logline } : {}),
    titlePage: { title: opts.title, writtenBy: '', draftDate: d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
    elements, beats: [],
    ...(opts.ownerId ? { ownerId: opts.ownerId } : {}),
    createdAt: now, updatedAt: now,
  };
}

/** Plain-text Fountain (export, Fabula hand-off). */
export function scriptToFountain(script: Pick<ScriptData, 'elements' | 'titlePage'>): string {
  const lines: string[] = [`Title: ${script.titlePage?.title ?? ''}`, ''];
  for (const e of script.elements ?? []) {
    const t = e.text ?? '';
    switch (e.type) {
      case 'SCENE_HEADING': lines.push('', /^(INT|EXT|EST|I\/E)/i.test(t) ? t.toUpperCase() : `.${t.toUpperCase()}`); break;
      case 'CHARACTER': lines.push('', t.toUpperCase()); break;
      case 'DIALOGUE': case 'PARENTHETICAL': lines.push(t); break;
      case 'TRANSITION': lines.push('', `> ${t.toUpperCase()}`); break;
      case 'SECTION': lines.push('', `# ${t}`); break;
      case 'NOTE': lines.push('', `[[${t}]]`); break;
      case 'SHOT': lines.push('', `!${t.toUpperCase()}`); break;
      default: lines.push('', t);
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
