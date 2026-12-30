// Which tools a document wants beside it. Works from the words on the page, on the person's own device: nothing is sent anywhere.
import type { TelaDoc } from '../../types';

export type ToolSetId = 'everyday' | 'creative' | 'teaching' | 'research' | 'maths' | 'science' | 'engineering';
export type ToolId =
  | 'spreadsheet' | 'chart' | 'form' | 'notes' | 'templates' | 'screenplay' | 'lyrics' | 'poetry' | 'comic' | 'design' | 'question' | 'lessons'
  | 'cite' | 'latex' | 'stats' | 'sample' | 'refcheck' | 'pictures' | 'ailabel' | 'equation' | 'solve' | 'symbols' | 'formulas' | 'python' | 'sequence' | 'blocks' | 'assembly' | 'circuit' | 'compute' | 'library';
export interface ToolSet { id: ToolSetId; name: string; /** what a person would say they are doing */ says: string; tools: ToolId[] }

export const TOOL_NAMES: Record<ToolId, [name: string, does: string]> = {
  spreadsheet: ['Spreadsheet', 'Rows, columns and formulas'], chart: ['Chart', 'Draw a chart from numbers'], form: ['Form', 'Questions people can fill in'], notes: ['Notes', 'A page for quick notes'], templates: ['Templates', 'Start from a finished layout'],
  screenplay: ['Screenplay', 'Scenes, dialogue and the Lorea desk'], lyrics: ['Lyrics', 'Verses, chorus and bridge'], poetry: ['Poetry', 'A page set for verse'], comic: ['Comic page', 'Panels and speech balloons'], design: ['Design page', 'Shapes, type and layers'],
  question: ['Interactive question', 'Readers answer on the page'], lessons: ['Classwork', 'Assign, collect and mark'],
  cite: ['Cite', 'Add a source. Numbers and the list update themselves'], latex: ['Save as LaTeX', 'The .tex, the .bib and the pictures, zipped'], stats: ['Test and fit', 'Compare groups, fit a curve, survival'], sample: ['Sample size', 'How many you need before you start'], refcheck: ['Check references', 'Find ones that are wrong, missing or retracted'], pictures: ['Check pictures', 'Look for copied or edited areas'], ailabel: ['AI statement', 'Say what AI did and who checked it'],
  equation: ['Equation', 'Type it, see it, place it in the line'], solve: ['Solve', 'Exact algebra with the steps shown'], symbols: ['Symbols', 'Greek, arrows, units and operators'], formulas: ['Formulas', 'Ready to run, by field'], python: ['Python and R', 'Run code beside your writing'], sequence: ['DNA and sequences', 'Open FASTA, GenBank and AB1 files'], blocks: ['Block diagram', 'Join blocks and run the system'], assembly: ['Assembly', 'Parts that fit together, with standard parts'], circuit: ['Circuit', 'Draw it and simulate it'], compute: ['Compute', 'Live maths with sliders'], library: ['Drawings', 'Public schematics and plans'],
};
export const TOOL_SETS: ToolSet[] = [
  { id: 'everyday', name: 'Everyday', says: 'Letters, plans, reports', tools: ['spreadsheet', 'chart', 'form', 'notes', 'templates'] },
  { id: 'creative', name: 'Creative', says: 'Scripts, songs, comics, design', tools: ['screenplay', 'lyrics', 'poetry', 'comic', 'design'] },
  { id: 'teaching', name: 'Teaching', says: 'Lessons, worksheets, quizzes', tools: ['question', 'form', 'lessons', 'equation', 'chart'] },
  { id: 'research', name: 'Research', says: 'Papers, theses, reviews', tools: ['cite', 'stats', 'sample', 'equation', 'refcheck', 'latex', 'pictures', 'ailabel', 'python', 'symbols'] },
  { id: 'maths', name: 'Maths', says: 'Proofs, homework, models', tools: ['equation', 'solve', 'symbols', 'compute', 'formulas', 'spreadsheet', 'cite', 'latex'] },
  { id: 'science', name: 'Science', says: 'Lab reports, protocols, data', tools: ['formulas', 'stats', 'equation', 'sequence', 'symbols', 'cite', 'python', 'sample', 'chart'] },
  { id: 'engineering', name: 'Engineering', says: 'Specs, calculations, designs', tools: ['formulas', 'blocks', 'assembly', 'circuit', 'equation', 'compute', 'library', 'symbols', 'spreadsheet'] },
];
export const TOOL_SET = Object.fromEntries(TOOL_SETS.map(s => [s.id, s])) as Record<ToolSetId, ToolSet>;

const W = (s: string) => s.split(',').map(x => x.trim());
/** Words that belong to one kind of writing, and phrases that nearly settle it. */
const WORDS: Record<ToolSetId, { weak: string[]; strong: string[] }> = {
  everyday: { weak: W('meeting, agenda, budget, invoice, schedule, deadline, client, regards, sincerely, minutes, quarter, proposal'), strong: W('action items, dear sir, kind regards, to whom it may concern, meeting minutes') },
  creative: { weak: W('chorus, verse, bridge, scene, dialogue, character, stanza, protagonist, narrator, lyric, panel, plot'), strong: W('int\\., ext\\., cut to:, fade in:, pre-chorus, \\[chorus\\], \\[verse') },
  teaching: { weak: W('students, lesson, worksheet, grade, quiz, homework, classroom, rubric, pupils, vocabulary, curriculum'), strong: W('learning objective, learning objectives, name: _+, multiple choice, show your work, lesson plan, exit ticket') },
  research: { weak: W('study, hypothesis, literature, participants, findings, methodology, abstract, significant, cohort, analysis, dataset, limitations, prior work, reviewers'), strong: W('et al\\., p < 0, p = 0, doi\\.org, confidence interval, we hypothesi[sz]e, informed consent, conflicts? of interest, inclusion criteria, systematic review, related work, statistically significant') },
  maths: { weak: W('proof, theorem, integral, derivative, matrix, equation, polynomial, vector, converges, function, algebra, lemma, eigenvalue, prime'), strong: W('q\\.e\\.d, let [a-z] be, if and only if, suppose that, solve for, proof\\., corollary, there exists') },
  science: { weak: W('enzyme, protein, cells, molecule, solution, buffer, temperature, species, reaction, sample, primer, gene, titration, velocity, isotope, centrifuge, incubate, specimen, wavelength, catalyst, fossil'), strong: W('pcr, \\d+ ?(?:µ|μ|u)l, \\d+ ?m[lM]\\b, \\d+ ?rpm, lab report, in vitro, in vivo, gel electrophoresis, \\bph \\d, mol/l, crispr, spectrometry') },
  engineering: { weak: W('load, torque, voltage, tolerance, beam, circuit, material, stress, assembly, sensor, controller, bearing, weld, prototype, specification, actuator, stiffness, bolt'), strong: W('factor of safety, \\d+ ?(?:kn|mpa|n·m|nm|kw|psi)\\b, free body, bill of materials, requirements? specification, design review, pid control, finite element, transfer function, duty cycle') },
};
const COMPILED = Object.entries(WORDS).map(([id, w]) => ({ id: id as ToolSetId, weak: new RegExp(`(?<![\\p{L}])(?:${w.weak.join('|')})(?![\\p{L}])`, 'giu'), strong: new RegExp(`(?<![\\p{L}])(?:${w.strong.join('|')})`, 'giu') }));
/** Section headings papers share, whatever the field. */
const PAPER = /^\s*(?:\d+\.?\s*)?(abstract|introduction|background|methods?|materials and methods|results|discussion|conclusions?|references|bibliography|acknowledge?ments)\s*$/i;

export interface Guess { set: ToolSetId; /** true once it is plain enough to act on without asking */ sure: boolean; because: string }
export interface Page { text: string; headings?: string[]; /** what the document already holds */ cites?: number; equations?: number; script?: boolean }
export function guessSet(p: Page): Guess | null {
  if (p.script) return { set: 'creative', sure: true, because: 'it is a script' };
  const text = p.text.slice(0, 60_000), n = (text.match(/[\p{L}\d]+/gu) ?? []).length; if (n < 25 && !p.cites && !p.equations) return null;
  const heads = new Set((p.headings ?? []).filter(h => PAPER.test(h)).map(h => h.trim().toLowerCase())), found = new Map<ToolSetId, string[]>();
  const score = COMPILED.map(c => { const weak = new Set((text.match(c.weak) ?? []).map(x => x.toLowerCase())), strong = new Set((text.match(c.strong) ?? []).map(x => x.toLowerCase())); found.set(c.id, [...strong, ...weak].slice(0, 3)); let s = weak.size + strong.size * 2.5; if (c.id === 'research') s += heads.size * 1.6 + Math.min(6, (p.cites ?? 0) * 3); if (c.id === 'maths') s += Math.min(7, (p.equations ?? 0) * 2); return { id: c.id, s }; }).sort((a, b) => b.s - a.s);
  const [a, b] = score; if (a.s < 3.5 || a.s < b.s * 1.2) return null;
  const words = found.get(a.id)!, because = a.id === 'research' && heads.size > 1 ? `it has ${[...heads].slice(0, 2).join(' and ')} sections` : a.id === 'research' && p.cites ? 'it cites sources' : a.id === 'maths' && p.equations ? 'it has equations' : `it mentions ${words.slice(0, 2).join(' and ')}`;
  return { set: a.id, sure: a.s >= 8 && a.s >= b.s * 1.6, because };
}
/** What the detector reads from a document. */
export function pageOf(doc: TelaDoc): Page {
  let text = '', cites = 0, equations = 0, script = false; const headings: string[] = [];
  for (const f of doc.frames) for (const id of f.deviceIds) { const d = doc.devices[id]; if (d?.type === 'COMPUTE') equations++; if (d?.type !== 'WRITER') continue; if (d.domainBinding?.provider === 'LOREA' && d.domainBinding.entity === 'SCRIPT') script = true;
    for (const b of d.blocks) { if (text.length > 60_000) break; const t = b.text.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'); if (b.kind === 'h1' || b.kind === 'h2') headings.push(t); text += `${t}\n`; }
    for (const p of d.story?.paragraphs ?? []) for (const r of p.runs) { if (r.attrs?.cite) cites++; if (r.attrs?.tex) equations++; } }
  return { text, headings, cites, equations, script };
}

// ── What someone chose, per document and across devices ──
export interface ToolPrefs { /** document to set; 'none' means they asked for the row to stay away */ docs: Record<string, ToolSetId | 'none'>; /** sets they have used, most recent first */ used: ToolSetId[] }
export const NO_PREFS: ToolPrefs = { docs: {}, used: [] };
const KEEP = 200, ok = (s: unknown): s is ToolSetId => typeof s === 'string' && s in TOOL_SET;
export function readPrefs(v: unknown): ToolPrefs { const o = (v ?? {}) as Partial<ToolPrefs>, docs: ToolPrefs['docs'] = {}; for (const [k, s] of Object.entries(o.docs && typeof o.docs === 'object' ? o.docs : {}).slice(-KEEP)) if (s === 'none' || ok(s)) docs[k] = s; return { docs, used: Array.isArray(o.used) ? [...new Set(o.used.filter(ok))] : [] }; }
export function choose(p: ToolPrefs, docId: string, set: ToolSetId | 'none'): ToolPrefs { const { [docId]: _, ...rest } = p.docs; return { docs: Object.fromEntries([...Object.entries(rest).slice(1 - KEEP), [docId, set]]), used: set === 'none' ? p.used : [set, ...p.used.filter(x => x !== set)] }; }
/** Show the tools outright only when the page is plain about it and the person has used that set before; otherwise ask. */
export function decide(p: ToolPrefs, docId: string, g: Guess | null): { set: ToolSetId | null; ask: Guess | null; auto: boolean; hidden: boolean } { const c = p.docs[docId]; if (c === 'none') return { set: null, ask: null, auto: false, hidden: true }; if (c) return { set: c, ask: null, auto: false, hidden: false }; if (g?.sure && p.used.includes(g.set)) return { set: g.set, ask: g, auto: true, hidden: false }; return { set: null, ask: g, auto: false, hidden: false }; }
