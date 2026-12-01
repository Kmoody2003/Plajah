// Lorea — the screenplay service. Lorea owns what a script IS (formats, revision colours, beat sheets, scenes,
// cast, page count, how elements follow each other, how Aria helps); Tela is where it is written
// (components/tela script mode). Pure: no Firebase, no DOM. Store: ./scriptStore.ts. Tela binding: ./screenplay.ts.

import type { RevisionColor, ScriptBeat, ScriptElement, ScriptElementType, ScriptFormat } from '../../types';

export const FORMAT_LABELS: Record<ScriptFormat, string> = {
  FEATURE_FILM: 'Feature Film', TV_PILOT: 'TV Pilot', TV_EPISODE: 'TV Episode', SHORT_FILM: 'Short Film',
  WEB_SERIES: 'Web Series', STAGE_PLAY: 'Stage Play', AUDIO_DRAMA: 'Audio Drama',
};
export const SCRIPT_FORMATS = Object.keys(FORMAT_LABELS) as ScriptFormat[];

export const ELEMENT_LABELS: Record<ScriptElementType, string> = {
  SCENE_HEADING: 'Scene Heading', ACTION: 'Action', CHARACTER: 'Character', DIALOGUE: 'Dialogue', PARENTHETICAL: 'Parenthetical',
  TRANSITION: 'Transition', SHOT: 'Shot', SECTION: 'Section', NOTE: 'Note',
};

/** The industry shooting-script revision ladder. */
export const REVISION_COLORS: { id: RevisionColor; hex: string; label: string }[] = [
  { id: 'WHITE', hex: '#ffffff', label: 'White (WFR)' },
  { id: 'BLUE', hex: '#93c5fd', label: 'Blue (1st Rev)' },
  { id: 'PINK', hex: '#f9a8d4', label: 'Pink (2nd Rev)' },
  { id: 'YELLOW', hex: '#fde047', label: 'Yellow (3rd Rev)' },
  { id: 'GREEN', hex: '#86efac', label: 'Green (4th Rev)' },
  { id: 'GOLDENROD', hex: '#fbbf24', label: 'Goldenrod (5th Rev)' },
];

type BeatTemplate = Omit<ScriptBeat, 'id' | 'sceneElementId'>;
export const SAVE_THE_CAT_BEATS: BeatTemplate[] = [
  { label: 'Opening Image', description: 'A snapshot of the hero’s flawed world before the journey begins.', pageTarget: 1, actNumber: 1, beatType: 'OPENING_IMAGE', color: '#6366f1' },
  { label: 'Theme Stated', description: 'Someone tells the hero (obliquely) what the story is about.', pageTarget: 5, actNumber: 1, beatType: 'THEME_STATED', color: '#8b5cf6' },
  { label: 'Set-Up', description: 'Introduce all the characters and establish the hero’s world.', pageTarget: 10, actNumber: 1, beatType: 'SETUP', color: '#a78bfa' },
  { label: 'Catalyst', description: 'Something happens that changes the hero’s world forever.', pageTarget: 12, actNumber: 1, beatType: 'CATALYST', color: '#f59e0b' },
  { label: 'Debate', description: 'The hero resists the change. Should I go? Should I stay?', pageTarget: 20, actNumber: 1, beatType: 'DEBATE', color: '#ef4444' },
  { label: 'Break Into Two', description: 'The hero makes a choice to enter the upside-down world.', pageTarget: 25, actNumber: 2, beatType: 'BREAK_INTO_TWO', color: '#f97316' },
  { label: 'B Story', description: 'A new character or relationship is introduced (often the love story).', pageTarget: 30, actNumber: 2, beatType: 'B_STORY', color: '#84cc16' },
  { label: 'Fun and Games', description: 'The “promise of the premise.” The movie is really cooking.', pageTarget: 45, actNumber: 2, beatType: 'FUN_AND_GAMES', color: '#22c55e' },
  { label: 'Midpoint', description: 'A false victory or false defeat. Stakes are raised.', pageTarget: 55, actNumber: 2, beatType: 'MIDPOINT', color: '#06b6d4' },
  { label: 'Bad Guys Close In', description: 'The hero’s plan falls apart. External/internal forces converge.', pageTarget: 70, actNumber: 2, beatType: 'BAD_GUYS', color: '#3b82f6' },
  { label: 'All Is Lost', description: 'The worst moment. The hero has lost everything.', pageTarget: 75, actNumber: 2, beatType: 'ALL_IS_LOST', color: '#ef4444' },
  { label: 'Dark Night of Soul', description: 'The hero wallows in defeat. What went wrong?', pageTarget: 80, actNumber: 2, beatType: 'DARK_NIGHT', color: '#6b7280' },
  { label: 'Break Into Three', description: 'The hero discovers a new solution by combining A and B stories.', pageTarget: 85, actNumber: 3, beatType: 'BREAK_INTO_THREE', color: '#f59e0b' },
  { label: 'Finale', description: 'The hero executes the new plan, defeats the villain, changes.', pageTarget: 95, actNumber: 3, beatType: 'FINALE', color: '#FF8C00' },
  { label: 'Final Image', description: 'Mirror of the opening image — the hero’s transformed world.', pageTarget: 100, actNumber: 3, beatType: 'FINAL_IMAGE', color: '#6366f1' },
];
export const TV_BEATS: BeatTemplate[] = [
  { label: 'Cold Open / Teaser', description: 'Grab the audience before the title card.', pageTarget: 4, actNumber: 1, beatType: 'COLD_OPEN', color: '#6366f1' },
  { label: 'Act One Setup', description: 'Establish the episode’s world and problem.', pageTarget: 12, actNumber: 1, beatType: 'ACT_ONE', color: '#8b5cf6' },
  { label: 'Act One Break', description: 'First act-out on a cliffhanger.', pageTarget: 17, actNumber: 1, beatType: 'ACT_ONE_OUT', color: '#f59e0b' },
  { label: 'Act Two Rise', description: 'Problem complicates, stakes escalate.', pageTarget: 25, actNumber: 2, beatType: 'ACT_TWO', color: '#22c55e' },
  { label: 'Midpoint', description: 'Big revelation or reversal.', pageTarget: 28, actNumber: 2, beatType: 'MIDPOINT', color: '#06b6d4' },
  { label: 'Act Two Break', description: 'Second act-out — all seems lost.', pageTarget: 33, actNumber: 2, beatType: 'ACT_TWO_OUT', color: '#ef4444' },
  { label: 'Act Three', description: 'Build to climax, resolve A and B stories.', pageTarget: 40, actNumber: 3, beatType: 'ACT_THREE', color: '#f97316' },
  { label: 'Tag', description: 'Brief coda / button that closes the episode.', pageTarget: 44, actNumber: 3, beatType: 'TAG', color: '#84cc16' },
];
export const isEpisodic = (f: ScriptFormat) => f === 'TV_PILOT' || f === 'TV_EPISODE' || f === 'WEB_SERIES';
/** A fresh beat sheet for a format (Save the Cat for features, act breaks for TV). */
export function beatsFor(format: ScriptFormat, makeId: () => string = () => Math.random().toString(36).slice(2, 10)): ScriptBeat[] {
  return (isEpisodic(format) ? TV_BEATS : SAVE_THE_CAT_BEATS).map(b => ({ ...b, id: makeId() }));
}

// ── reading a script ─────────────────────────────────────────────────────────────────────────────
const LINES_PER_PAGE = 55;
/** Pages at a minute a page. */
export function estimatePages(elements: ScriptElement[]): number {
  let lines = 0;
  for (const el of elements) {
    if (el.type === 'SCENE_HEADING' || el.type === 'TRANSITION') { lines += 2; continue; }
    if (el.type === 'SECTION' || el.type === 'NOTE') continue;
    const perLine = el.type === 'ACTION' ? 60 : 35;
    lines += Math.max(1, Math.ceil((el.text.length || 1) / perLine)) + 1;
  }
  return Math.max(1, Math.round(lines / LINES_PER_PAGE));
}

export function sceneLabel(text: string): { intExt: string; location: string; time: string } {
  const m = text.match(/^(INT|EXT|INT\.\/EXT|EXT\.\/INT|I\/E)[.\s]+(.+?)\s*[-–—]\s*(.+)$/i);
  if (m) return { intExt: m[1].toUpperCase(), location: m[2].trim(), time: m[3].trim() };
  return { intExt: '', location: text.trim(), time: '' };
}

export interface ScriptScene { id: string; num: number; text: string; intExt: string; location: string; time: string; index: number; end: number }
export function scenesOf(elements: ScriptElement[]): ScriptScene[] {
  const out: ScriptScene[] = [];
  elements.forEach((e, i) => { if (e.type === 'SCENE_HEADING') out.push({ id: e.id, num: out.length + 1, text: e.text, ...sceneLabel(e.text), index: i, end: elements.length }); });
  out.forEach((s, k) => { s.end = out[k + 1]?.index ?? elements.length; });
  return out;
}
/** The scene an element sits in. */
export function sceneAt(elements: ScriptElement[], elementId: string | null): ScriptScene | null {
  const i = elements.findIndex(e => e.id === elementId);
  if (i < 0) return null;
  return scenesOf(elements).filter(s => s.index <= i).pop() ?? null;
}

export interface CastMember { name: string; lines: number; scenes: number }
/** Everyone with a character cue, most lines first. "MARA (V.O.)" counts as MARA. */
export function castOf(elements: ScriptElement[]): CastMember[] {
  const scenes = scenesOf(elements);
  const by = new Map<string, { lines: number; scenes: Set<number> }>();
  elements.forEach((e, i) => {
    if (e.type !== 'CHARACTER') return;
    const name = e.text.replace(/\(.*?\)/g, '').trim().toUpperCase();
    if (!name) return;
    const row = by.get(name) ?? { lines: 0, scenes: new Set<number>() };
    row.lines++;
    const sc = scenes.filter(s => s.index <= i).pop();
    if (sc) row.scenes.add(sc.num);
    by.set(name, row);
  });
  return [...by.entries()].map(([name, r]) => ({ name, lines: r.lines, scenes: r.scenes.size })).sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name));
}

// ── writing order (Lorea's rules; Tela's paragraph styles follow them) ────────────────────────────
const TAB_NEXT: Partial<Record<ScriptElementType, ScriptElementType>> = { ACTION: 'CHARACTER', CHARACTER: 'PARENTHETICAL', PARENTHETICAL: 'TRANSITION', TRANSITION: 'SCENE_HEADING', SCENE_HEADING: 'ACTION', DIALOGUE: 'ACTION', SHOT: 'ACTION' };
const TAB_PREV: Partial<Record<ScriptElementType, ScriptElementType>> = { CHARACTER: 'ACTION', PARENTHETICAL: 'CHARACTER', TRANSITION: 'PARENTHETICAL', SCENE_HEADING: 'TRANSITION' };
/** Tab cycles the line's element; Shift+Tab goes back. */
export function cycleType(type: ScriptElementType, back = false): ScriptElementType {
  return (back ? TAB_PREV[type] : TAB_NEXT[type]) ?? (back ? type : 'ACTION');
}

// ── Aria (screenwriting partner) ─────────────────────────────────────────────────────────────────
export type ScriptAssist = 'CONTINUE' | 'COVERAGE' | 'LOGLINE' | 'REWRITE';
export function screenplayText(elements: ScriptElement[]): string {
  return elements.map(e => {
    const t = (e.text || '').trim();
    if (!t) return '';
    if (e.type === 'SCENE_HEADING') return t.toUpperCase();
    if (e.type === 'CHARACTER') return `\n          ${t.toUpperCase()}`;
    if (e.type === 'PARENTHETICAL') return `        (${t.replace(/^\(|\)$/g, '')})`;
    if (e.type === 'DIALOGUE') return `     ${t}`;
    if (e.type === 'TRANSITION') return t.toUpperCase();
    return t;
  }).filter(Boolean).join('\n');
}
export function assistPrompt(mode: ScriptAssist, s: { format: ScriptFormat; title: string; writtenBy?: string; logline?: string; synopsis?: string; elements: ScriptElement[]; activeId: string | null }): string {
  const at = Math.max(0, s.elements.findIndex(e => e.id === s.activeId));
  const context = screenplayText(s.elements.slice(Math.max(0, at - 10), at + 1));
  const kind = FORMAT_LABELS[s.format];
  switch (mode) {
    case 'CONTINUE': return `You are a professional screenplay writer. Continue the scene naturally after this excerpt from a ${kind} script titled "${s.title}".\n\nSCRIPT SO FAR:\n${context}\n\nWrite the next 10–15 lines of screenplay in standard format (scene headings, action, dialogue). Be cinematic and true to the established tone.`;
    case 'COVERAGE': return `Write a professional script coverage note for this ${kind} titled "${s.title}"${s.writtenBy ? ` by ${s.writtenBy}` : ''}.\n\nLogline: ${s.logline || '[not provided]'}\nSynopsis: ${s.synopsis || '[not provided]'}\n\nProvide: LOGLINE evaluation (1 sentence), PREMISE strength, STRUCTURE assessment, CHARACTERS, DIALOGUE, MARKETABILITY, and a RECOMMENDATION (CONSIDER / PASS / RECOMMEND). Keep each section to 2-3 sentences.`;
    case 'LOGLINE': return `Write 3 logline options for a ${kind} with this synopsis: ${s.synopsis || s.elements.filter(e => e.type === 'ACTION').slice(0, 3).map(e => e.text).join(' ')}. Format as numbered list. Each logline should be one punchy sentence under 40 words with protagonist, conflict, and stakes.`;
    case 'REWRITE': return `Rewrite this screenplay dialogue exchange to be sharper and more cinematic. Keep character names and story beats identical, only improve the language:\n\n${context}`;
  }
}

/** Screenplay lines from Aria's plain-text answer (headings, cues, dialogue), for "Insert". */
export function linesFromText(text: string, classify: (t: string, prev: ScriptElementType | null) => ScriptElementType, makeId: () => string): ScriptElement[] {
  const out: ScriptElement[] = [];
  let prev: ScriptElementType | null = null;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const t = raw.trim();
    if (!t) { if (prev === 'DIALOGUE' || prev === 'PARENTHETICAL') prev = 'ACTION'; continue; }
    const type = classify(t, prev);
    out.push({ id: makeId(), type, text: t });
    prev = type;
  }
  return out;
}

// ── print ────────────────────────────────────────────────────────────────────────────────────────
const escHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** A print-ready screenplay page set (title page + industry layout), for "Save as PDF". */
export function screenplayPrintHtml(s: { titlePage: { title: string; writtenBy?: string; basedOn?: string; draftDate?: string; contact?: string }; elements: ScriptElement[] }): string {
  const tp = s.titlePage;
  const cls: Record<ScriptElementType, string> = { SCENE_HEADING: 'sc', ACTION: 'ac', CHARACTER: 'ch', DIALOGUE: 'di', PARENTHETICAL: 'pa', TRANSITION: 'tr', SHOT: 'sh', SECTION: 'se', NOTE: 'no' };
  const body = s.elements.filter(e => e.type !== 'NOTE' && e.type !== 'SECTION')
    .map(e => `<p class="${cls[e.type]}">${escHtml(e.text || '')}</p>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(tp.title || 'Screenplay')}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&display=swap">
<style>
@page { size: letter; margin: 1in 1in 1in 1.5in; }
body { font: 12pt/1 "Courier Prime", "Courier New", monospace; color: #111; margin: 0; }
.title { height: 9in; display: flex; flex-direction: column; justify-content: center; text-align: center; page-break-after: always; }
.title h1 { font: 700 12pt "Courier Prime", monospace; text-transform: uppercase; margin: 0 0 24pt; }
.title .contact { position: fixed; bottom: 0; left: 0; text-align: left; white-space: pre-line; }
p { margin: 0 0 12pt; white-space: pre-wrap; }
.sc { text-transform: uppercase; font-weight: 700; margin-top: 12pt; page-break-after: avoid; }
.ch { margin: 12pt 0 0 2.2in; text-transform: uppercase; page-break-after: avoid; }
.pa { margin: 0 2in 0 1.6in; page-break-after: avoid; }
.di { margin: 0 1.5in 12pt 1in; }
.tr { text-align: right; text-transform: uppercase; }
.sh { text-transform: uppercase; }
</style></head><body>
<div class="title"><h1>${escHtml(tp.title || 'Untitled')}</h1>${tp.writtenBy ? `<div>Written by</div><div style="margin-top:12pt">${escHtml(tp.writtenBy)}</div>` : ''}${tp.basedOn ? `<div style="margin-top:24pt">${escHtml(tp.basedOn)}</div>` : ''}${tp.contact || tp.draftDate ? `<div class="contact">${escHtml([tp.contact, tp.draftDate].filter(Boolean).join('\n'))}</div>` : ''}</div>
${body}
</body></html>`;
}

// ── Autocomplete (carried over from Lorea's screenwriter) ─────────────────────────────────────────────
// On a character cue: names from the page and the linked world, then extensions. On a scene heading:
// INT./EXT., then places from the page and the world, then the time of day.
export interface LineSuggestion { label: string; text: string; kind: 'prefix' | 'place' | 'time' | 'name' | 'ext' }
export const HEADING_PREFIXES = ['INT.', 'EXT.', 'INT./EXT.'];
export const HEADING_TIMES = ['DAY', 'NIGHT', 'DUSK', 'DAWN', 'CONTINUOUS', 'LATER', 'MOMENTS LATER'];
const CUE_EXTENSIONS = ['(V.O.)', '(O.S.)', "(CONT'D)"];
const uniq = (xs: string[]) => Array.from(new Set(xs.map(x => x.trim().toUpperCase()).filter(Boolean)));

export function lineSuggestions(el: Pick<ScriptElement, 'type' | 'text'> | null, pools: { names: string[]; places: string[] }, max = 6): LineSuggestion[] {
  if (!el) return [];
  const text = (el.text || '').toUpperCase();
  if (el.type === 'CHARACTER') {
    const q = text.trim();
    const names = uniq(pools.names);
    if (q && names.includes(q)) return CUE_EXTENSIONS.map(x => ({ label: x, text: `${q} ${x}`, kind: 'ext' as const }));
    if (/\(/.test(q)) return [];
    return names.filter(n => n !== q && n.startsWith(q)).slice(0, max).map(n => ({ label: n, text: n, kind: 'name' as const }));
  }
  if (el.type !== 'SCENE_HEADING') return [];
  const pre = text.match(/^(INT\.\/EXT\.|EXT\.\/INT\.|I\/E\.|INT\.|EXT\.|INT(?=\s)|EXT(?=\s))(\s+|$)/);   // 'EXT' alone is still being typed
  if (!pre) {
    const typed = text.trim();
    return HEADING_PREFIXES.filter(p => !typed || p.startsWith(typed)).map(p => ({ label: p, text: `${p} `, kind: 'prefix' as const }));
  }
  const prefix = pre[1].endsWith('.') || pre[1].includes('/') ? pre[1] : `${pre[1]}.`;
  const rest = text.slice(pre[0].length);
  const dash = rest.match(/^(.*?)\s*[-–—]\s*(.*)$/);
  if (!dash) {
    const loc = rest.trim();
    const places = uniq(pools.places).filter(p => p !== loc && p.startsWith(loc)).slice(0, max).map(p => ({ label: p, text: `${prefix} ${p} - `, kind: 'place' as const }));
    const times = loc ? HEADING_TIMES.slice(0, 4).map(t => ({ label: t, text: `${prefix} ${loc} - ${t}`, kind: 'time' as const })) : [];
    return [...places, ...times].slice(0, max + 2);
  }
  const [, loc, time] = dash;
  const t = time.trim();
  return HEADING_TIMES.filter(x => x !== t && x.startsWith(t)).slice(0, max).map(x => ({ label: x, text: `${prefix} ${loc.trim()} - ${x}`, kind: 'time' as const }));
}

// ── Table read ───────────────────────────────────────────────────────────────────────────────────────
export interface ReadCue { elementId: string; kind: 'dialogue' | 'narration'; speaker: string; text: string; parenthetical?: string }
export const NARRATOR = 'NARRATOR';
export const cueName = (text: string) => text.replace(/\(.*?\)/g, '').trim().toUpperCase();
const spokenHeading = (text: string) => {
  const { intExt, location, time } = sceneLabel(text);
  const ie = intExt.startsWith('INT') && intExt.includes('EXT') ? 'Interior, exterior' : intExt.startsWith('INT') ? 'Interior' : intExt.startsWith('EXT') ? 'Exterior' : '';
  const title = (x: string) => x.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (_, a, c) => a + c.toUpperCase());
  return [ie, title(location), title(time)].filter(Boolean).join('. ') + '.';
};

/** The lines a table read speaks, from `fromId` to the end of its scene (`scene`) or of the script. */
export function readCues(elements: ScriptElement[], opts: { fromId?: string | null; scope: 'scene' | 'script'; narrator: boolean }): ReadCue[] {
  let start = Math.max(0, opts.fromId ? elements.findIndex(e => e.id === opts.fromId) : 0);
  let end = elements.length;
  if (opts.scope === 'scene') {
    const sc = sceneAt(elements, elements[start]?.id ?? null) ?? scenesOf(elements)[0];
    if (sc) { start = sc.index; end = sc.end; }
  }
  // a dialogue line read on its own still needs its speaker
  let speaker = '', paren = '';
  for (let i = start - 1; i >= 0 && !speaker; i--) { const e = elements[i]; if (e.type === 'CHARACTER') speaker = cueName(e.text); else if (e.type !== 'DIALOGUE' && e.type !== 'PARENTHETICAL') break; }
  const out: ReadCue[] = [];
  for (let i = start; i < end; i++) {
    const e = elements[i];
    const text = (e.text || '').trim();
    if (e.type === 'CHARACTER') { speaker = cueName(text); paren = ''; continue; }
    if (e.type === 'PARENTHETICAL') { paren = text; continue; }
    if (!text) continue;
    if (e.type === 'DIALOGUE') {
      const spoken = text.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
      if (spoken) out.push({ elementId: e.id, kind: 'dialogue', speaker: speaker || 'SPEAKER', text: spoken, ...(paren ? { parenthetical: paren } : {}) });
      paren = '';
      continue;
    }
    speaker = ''; paren = '';
    if (!opts.narrator || e.type === 'NOTE' || e.type === 'SECTION') continue;
    out.push({ elementId: e.id, kind: 'narration', speaker: NARRATOR, text: e.type === 'SCENE_HEADING' ? spokenHeading(text) : text });
  }
  return out;
}

/** How a parenthetical colours the read (rate / pitch / volume, 1 = as written). */
export function deliveryFor(parenthetical?: string): { rate: number; pitch: number; volume: number } {
  const p = (parenthetical || '').toLowerCase();
  if (/whisper|quiet|softly|under (his|her|their) breath|murmur/.test(p)) return { rate: 0.9, pitch: 1, volume: 0.55 };
  if (/shout|yell|scream|furious|angr/.test(p)) return { rate: 1.08, pitch: 1.12, volume: 1 };
  if (/sad|tear|crying|broken|grief/.test(p)) return { rate: 0.85, pitch: 0.92, volume: 0.85 };
  if (/excit|laugh|bright|giddy/.test(p)) return { rate: 1.1, pitch: 1.1, volume: 1 };
  if (/slow|beat|hesitat|pause/.test(p)) return { rate: 0.85, pitch: 1, volume: 0.95 };
  return { rate: 1, pitch: 1, volume: 1 };
}

/** A voice for every speaker: the writer's picks first, then a steady spread over the voices the device has
 *  (the same speaker gets the same voice every read). The narrator keeps its own voice when it can. */
export function assignVoices(speakers: string[], voices: string[], picked: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (!voices.length) return out;
  const narrator = picked[NARRATOR] && voices.includes(picked[NARRATOR]) ? picked[NARRATOR] : voices[0];
  out[NARRATOR] = narrator;
  const pool = voices.length > 1 ? voices.filter(v => v !== narrator) : voices;
  const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const used = new Set<string>();
  for (const s of uniq(speakers)) {
    if (s === NARRATOR) continue;
    if (picked[s] && voices.includes(picked[s])) { out[s] = picked[s]; used.add(picked[s]); continue; }
    let k = hash(s) % pool.length;
    for (let n = 0; n < pool.length && used.has(pool[k]) && used.size < pool.length; n++) k = (k + 1) % pool.length;
    out[s] = pool[k]; used.add(pool[k]);
  }
  return out;
}
