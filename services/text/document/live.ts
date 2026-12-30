// Notes and other generated text in the typing view. The paged view numbers and draws them itself
// (./paginate, ./render); this gives the editor the same result from the same parts.
import type { TextSystem } from '../index';
import { layoutStory, type StoryLayout, type TextFrame } from '../layout/flow';
import type { LayoutEnv } from '../layout/paragraph';
import { layoutToSvgMarkup } from '../render/svg';
import { resolveParagraph, type TextStory } from '../model';
import { displayStory, type FieldContext, numberNotes } from './display';
import { shapeGenerated } from './render';
import type { WriterDocument } from './types';

/** Draws each number or reference where its placeholder sits. Offsets do not change, so the caret is right. */
function drawn(env: LayoutEnv, l: StoryLayout): StoryLayout {
  const lines = (ls: StoryLayout['lines']) => ls.map(line => (line.runs.some(r => r.attrs.object) ? { ...line, runs: line.runs.map(r => {
    const a = r.attrs; if (!a.object) return r; const sup = a.field?.kind === 'noteRef' || a.field?.kind === 'noteNumber';
    return (a.field && shapeGenerated(env, a, a.field.result ?? '', r.xs[0] ?? r.x, line.baseline, sup, r.paragraphId)) || { ...r, glyphs: [], xs: [], ys: [], clusters: [] };
  }) } : line));
  return { ...l, lines: lines(l.lines), frames: l.frames.map(f => ({ ...f, lines: lines(f.lines) })) };
}
const contextOf = (doc: WriterDocument, story: TextStory): FieldContext => { const n = numberNotes({ ...doc, story }); return { noteNumber: id => n.numberOf.get(id) ?? '?', pageOf: () => undefined, refText: () => undefined }; };

const has = new WeakMap<object, boolean>();
const hasObjects = (s: TextStory) => s.paragraphs.some(p => { let v = has.get(p); if (v === undefined) has.set(p, (v = p.runs.some(r => !!r.attrs?.object))); return v; });

/** Lays out what is being typed, with note numbers and references filled in. */
export function liveLayout(system: Pick<TextSystem, 'env' | 'layout'>, doc: WriterDocument, story: TextStory, frames: TextFrame[]): StoryLayout {
  if (!hasObjects(story)) return system.layout(story, frames);
  return drawn(system.env, system.layout(displayStory(system.env, story, 'all', contextOf(doc, story)), frames));
}

/** The footnotes at the foot of the page: a short rule, then each note. Nothing when there are none. */
export function liveNotes(system: Pick<TextSystem, 'env' | 'engine'>, doc: WriterDocument, box: { x: number; y: number; width: number; height: number }): { height: number; svg: string } | null {
  const ids = numberNotes(doc).footnotes; if (!ids.length) return null;
  const env: LayoutEnv = { ...system.env, sheet: doc.styles }, ctx = contextOf(doc, doc.story),
    // A plain page is set in the editor's own type, so its notes are too.
    face = system.env.sheet === doc.styles ? undefined : resolveParagraph(system.env.sheet, { id: '', runs: [] }).char.fontFamily,
    story = displayStory(env, { id: 'notes', paragraphs: ids.flatMap(id => doc.notes[id].story.paragraphs).map(p => (face ? { ...p, runs: p.runs.map(r => ({ ...r, attrs: { fontFamily: face, ...r.attrs } })) } : p)) }, 'all', ctx);
  const at = (y: number) => layoutStory(env, story, [{ id: 'notes', x: box.x, y, width: box.width, height: 1e5 }]), first = at(0), tall = Math.max(0, ...first.lines.map(l => l.bottom)), height = Math.min(tall + 18, box.height * 0.6), y = box.y + box.height - height;
  return { height, svg: `<path d="M${box.x} ${y + 6}h${box.width / 3}" stroke="#1B1523" stroke-opacity=".5" stroke-width=".8"/>${layoutToSvgMarkup(system.engine, drawn(env, at(y + 14)))}` };
}
