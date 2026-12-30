import assert from 'node:assert/strict';
import test from 'node:test';
import { choose, decide, guessSet, NO_PREFS, readPrefs, TOOL_NAMES, TOOL_SETS } from '../services/tela/toolSets';
import { citeAll, plainBits, runsOf, STYLES } from '../services/museion/cite';
import { addList, cite, setStyle, sourcesOf, tidy } from '../services/tela/citations';
import { equationAt, equationRuns, putRuns } from '../services/tela/equation';
import { askedFor, matching } from '../components/tela/writer/CiteAs';
import { toLatex } from '../services/tela/toLatex';
import { fromCrossref } from '../services/museion/lookup';
import { applyTelaOp, type TelaOp } from '../components/tela/telaOps';
import { writerDocumentOf } from '../components/tela/writer/writerModel';
import { joinPagesIntoDocument } from '../components/tela/import/documentPages';
import { insertText, paragraphText, type TextStory } from '../services/text/model';
import { storyDiff } from '../services/text/document/ops';
import type { Ref } from '../services/museion/refs';
import type { TelaDoc, TelaWriterDevice } from '../types';

const A: Ref = { key: 'watson1953', type: 'JOURNAL', title: 'Molecular Structure of Nucleic Acids', authors: ['Watson, James D.', 'Crick, Francis H. C.'], year: 1953, journal: 'Nature', volume: '171', issue: '4356', pages: '737-738', doi: '10.1038/171737a0' };
const B: Ref = { key: 'smith2020a', type: 'JOURNAL', title: 'First thing', authors: ['Smith, Ann', 'Lee, Bo', 'Ode, Cy', 'Pak, Di'], year: 2020, journal: 'Cell', volume: '1', pages: '1-9' }, C: Ref = { ...B, key: 'smith2020b', title: 'Second thing' }, D: Ref = { key: 'knuth', type: 'BOOK', title: 'The Art of Computer Programming', authors: ['Knuth, Donald E.'], year: 1968, publisher: 'Addison-Wesley' };
const of = (d: TelaWriterDevice) => writerDocumentOf(d).story, body = (d: TelaDoc, i = 0) => of(d.devices[`w${i}`] as TelaWriterDevice), words = (d: TelaDoc, i = 0) => body(d, i).paragraphs.map(paragraphText);
const make = (...pages: Array<Array<[string, string]>>): TelaDoc => ({ id: 'd', ownerId: 'u', title: 'Trial <A> & B', frames: pages.map((_, i) => ({ id: `f${i}`, kind: 'PAPER', preset: 'LETTER', x: 0, y: i * 2000, w: 816, h: 1056, deviceIds: [`w${i}`] })), devices: Object.fromEntries(pages.map((p, i) => [`w${i}`, { id: `w${i}`, type: 'WRITER', blocks: p.map(([kind, text], j) => ({ id: `p${i}_${j}`, kind, text })) }])), createdAt: 0, updatedAt: 0 }) as unknown as TelaDoc;
const run = (d: TelaDoc, op: TelaOp | null) => (op ? applyTelaOp(d, op) : d), at = (p: string, offset: number) => ({ paragraphId: p, offset });

test('every tool on offer has a name, and no set is bare', () => { for (const s of TOOL_SETS) { assert.ok(s.tools.length >= 5); for (const t of s.tools) assert.ok(TOOL_NAMES[t]); } });
test('it recognises what a page is, and stays quiet when unsure', () => {
  const g = (text: string, extra = {}) => guessSet({ text, ...extra })?.set ?? null;
  assert.equal(g('Participants were recruited after informed consent. We hypothesized that sleep improves recall. Findings from this cohort were statistically significant (p < 0.05), in line with Smith et al. The study has limitations.', { headings: ['Abstract', 'Methods', 'Results'] }), 'research');
  assert.equal(g('Add 5 µl of primer to each sample, then run the PCR. Incubate the solution at 37 degrees, centrifuge at 3000 rpm and check the protein by gel electrophoresis before the next reaction.'), 'science');
  assert.equal(g('Let f be a function. Suppose that the polynomial has a real root. The proof uses the derivative and the integral of f; the matrix converges if and only if every eigenvalue is small. This theorem follows from the lemma above.'), 'maths');
  assert.equal(g('The beam carries a load of 12 kN with a factor of safety of 2. Each bolt has a torque tolerance. The sensor and controller sit on the circuit, and the bill of materials lists every bearing and weld in the assembly.'), 'engineering');
  assert.equal(g('The learning objective for this lesson is fractions. Students complete the worksheet, show your work on each line, and the quiz is graded with the rubric for homework in the classroom tomorrow morning.'), 'teaching');
  assert.equal(g('Hi Sam, thanks for lunch on Friday. The kids loved the park and we should do it again when the weather is better. Tell your sister I said hello and that the cake was lovely, truly.'), null);
  assert.equal(g('My gran kept bees behind the house. In summer the whole garden hummed, and she would walk out in a veil that made her look like a bride, humming back at them until the light went.'), null);
  assert.equal(g('short'), null); assert.equal(guessSet({ text: '', script: true })?.set, 'creative');
});
test('it asks first, and only shows tools by itself once someone has used them', () => {
  const g = { set: 'research' as const, sure: true, because: '' }; assert.equal(decide(NO_PREFS, 'x', g).ask, g); assert.equal(decide(NO_PREFS, 'x', g).set, null);
  const p = choose(NO_PREFS, 'a', 'research'); assert.deepEqual([decide(p, 'x', g).set, decide(p, 'x', g).auto], ['research', true]); assert.equal(decide(p, 'x', { ...g, sure: false }).set, null);
  assert.equal(decide(choose(p, 'x', 'none'), 'x', g).hidden, true); assert.equal(decide(choose(p, 'x', 'maths'), 'x', g).set, 'maths');
  let q = p; for (let i = 0; i < 260; i++) q = choose(q, `d${i}`, 'maths'); assert.equal(Object.keys(q.docs).length, 200); assert.ok(q.docs.d259); assert.deepEqual(readPrefs({ docs: { a: 'nope', b: 'maths' }, used: ['maths', 'x', 'maths'] }), { docs: { b: 'maths' }, used: ['maths'] });
});

test('each style reads as its guide asks', () => {
  const line = (s: string, r = A) => plainBits(citeAll([r], [r.key], s).list[0].bits);
  assert.equal(line('apa'), 'Watson, J. D., & Crick, F. H. C. (1953). Molecular Structure of Nucleic Acids. Nature, 171(4356), 737–738. https://doi.org/10.1038/171737a0');
  assert.equal(line('vancouver'), '1. Watson JD, Crick FHC. Molecular Structure of Nucleic Acids. Nature. 1953;171(4356):737–738. https://doi.org/10.1038/171737a0');
  assert.equal(line('ieee'), '[1] J. D. Watson and F. H. C. Crick, “Molecular Structure of Nucleic Acids,” Nature, vol. 171, no. 4356, pp. 737–738, 1953, doi: 10.1038/171737a0.');
  assert.equal(line('mla'), 'Watson, James D., and Francis H. C. Crick. “Molecular Structure of Nucleic Acids.” Nature, vol. 171, no. 4356, 1953, pp. 737–738. https://doi.org/10.1038/171737a0.');
  assert.equal(line('chicago'), 'Watson, James D., and Francis H. C. Crick. 1953. “Molecular Structure of Nucleic Acids.” Nature 171 (4356): 737–738. https://doi.org/10.1038/171737a0.');
  assert.equal(line('nature'), '1. Watson, J. D. & Crick, F. H. C. Molecular Structure of Nucleic Acids. Nature 171, 737–738 (1953). https://doi.org/10.1038/171737a0');
  assert.equal(line('apa', D), 'Knuth, D. E. (1968). The Art of Computer Programming. Addison-Wesley.'.replace(/$/, ' '));
  for (const s of STYLES) for (const r of [A, B, D, { key: 'n', type: 'WEBSITE', title: 'No one wrote this', authors: [], url: 'https://example.org' } as Ref]) assert.ok(!/undefined|NaN|\.\.|  |,,/.test(line(s.id, r)), `${s.id}: ${line(s.id, r)}`);
});
test('numbers close up, and works that look alike are told apart', () => {
  assert.equal(runsOf([3, 1, 2, 7, 5, 6]), '1–3,5–7'); assert.equal(runsOf([2, 1]), '1,2');
  const c = citeAll([A, B, C], ['smith2020b', 'smith2020a', 'watson1953'], 'apa'); assert.equal(c.text(['smith2020a']), '(Smith et al., 2020a)'); assert.equal(c.text(['watson1953', 'smith2020b']), '(Smith et al., 2020b; Watson & Crick, 1953)');
  assert.equal(citeAll([A, B, C], ['smith2020b', 'watson1953', 'smith2020a'], 'ieee').text(['smith2020a', 'smith2020b', 'watson1953']), '[1–3]'); assert.equal(c.text(['gone']), '(?)');
});

test('citing puts it in the line, across pages, and renumbers what follows', () => {
  let d = make([['h1', 'A title'], ['p', 'It is known. More.']], [['p', 'Later work.']]);
  let c = cite(d, of, [B], { deviceId: 'w1', at: at('p1_0', 10) }); d = run(d, c.op); d = run(d, setStyle(d, of, 'ieee').op); assert.equal(words(d, 1)[0], 'Later work[1].');
  c = cite(d, of, [A], { deviceId: 'w0', at: at('p0_1', 11) }); d = run(d, c.op); assert.equal(words(d)[1], 'It is known[1]. More.'); assert.equal(words(d, 1)[0], 'Later work[2].'); assert.deepEqual(c.caret, at('p0_1', 14));
  c = cite(d, of, [B], { deviceId: 'w0', at: c.caret! }); d = run(d, c.op); assert.equal(words(d)[1], 'It is known[1,2]. More.');
  d = run(d, addList(d, of).op); assert.deepEqual(words(d, 1).slice(1).map(x => x.slice(0, 22)), ['References', '[1] J. D. Watson and F', '[2] A. Smith, B. Lee, ']); assert.equal(addList(d, of).op, null);
  d = run(d, setStyle(d, of, 'apa').op); assert.equal(words(d, 1)[0], 'Later work(Smith et al., 2020).'); assert.match(words(d, 1)[2], /^Smith, A\./); assert.equal(tidy(d, of).op, null); assert.equal(sourcesOf(d).refs.length, 2);
  // Cut the first citation out of the text: its list line goes with it.
  const w = d.devices.w0 as TelaWriterDevice, s = of(w), next: TextStory = { ...s, paragraphs: s.paragraphs.map(p => (p.id === 'p0_1' ? { ...p, runs: p.runs.filter(r => !r.attrs?.cite) } : p)) }; d = applyTelaOp(d, { type: 'WRITER_EDIT', deviceId: 'w0', ops: storyDiff({ kind: 'body' }, s, next) }); d = run(d, tidy(d, of).op); assert.equal(words(d, 1).length, 3); assert.match(words(d, 1)[2], /^Smith/);
});
test('typing after a raised number is ordinary text, and hand edits are kept', () => {
  let d = make([['p', 'Known']]); const c = cite(d, of, [A], { deviceId: 'w0', at: at('p0_0', 5) }); d = run(d, c.op); d = run(d, setStyle(d, of, 'nature').op); const s = body(d), r = insertText(s, at('p0_0', 6), ' and more'), runs = r.story.paragraphs[0].runs; assert.equal(runs.at(-1)!.text, ' and more'); assert.equal(runs.at(-1)!.attrs, undefined); assert.equal(runs[1].attrs!.position, 'super');
  d = run(d, addList(d, of).op); const t = body(d), last = t.paragraphs.at(-1)!, mine = { ...t, paragraphs: t.paragraphs.map(p => (p === last ? { ...p, runs: [{ ...p.runs[0], text: 'My own words. ' }, ...p.runs.slice(1)] } : p)) }; d = applyTelaOp(d, { type: 'WRITER_EDIT', deviceId: 'w0', ops: storyDiff({ kind: 'body' }, t, mine) }); d = run(d, setStyle(d, of, 'apa').op); assert.match(words(d).at(-1)!, /^My own words/);
});
test('what was typed to find a source is taken out', () => { let d = make([['p', 'As shown @wat today']]); const c = cite(d, of, [A], { deviceId: 'w0', at: at('p0_0', 13), cut: 4 }); d = run(d, c.op); assert.equal(words(d)[0], 'As shown (Watson & Crick, 1953) today'); });

test('LaTeX carries the real equation, the real citation and safe text', () => {
  let d = make([['h1', 'Heat &amp; light'], ['h2', 'Abstract'], ['p', 'Short.'], ['h2', 'Results_1'], ['p', 'It cost $5 &amp; 10% more, <strong>truly</strong> α.'], ['li', 'one'], ['li', 'two']]);
  d = run(d, cite(d, of, [{ ...A, key: 'watson, 1953' }], { deviceId: 'w0', at: at('p0_2', 5) }).op); d = run(d, addList(d, of).op);
  const s = body(d), next = insertText(s, at('p0_4', 0), 'E = mc2', { attrs: { tex: { src: 'E = mc^2', text: 'E = mc2' } } }).story; d = applyTelaOp(d, { type: 'WRITER_EDIT', deviceId: 'w0', ops: storyDiff({ kind: 'body' }, s, next) });
  const o = toLatex(joinPagesIntoDocument(d)!, d.title, d.sources); assert.match(o.tex, /\\title\{Heat \\& light\}/); assert.match(o.tex, /\\begin\{abstract\}\s+Short\\cite\{watson-1953\}\.\s+\\end\{abstract\}\s+\\section\{Results\\_1\}/); assert.match(o.tex, /\$E = mc\^2\$It cost \\\$5 \\& 10\\% more, \\textbf\{truly\} \$\\alpha\$\./); assert.match(o.tex, /\\begin\{itemize\}\n {2}\\item one\n {2}\\item two\n\\end\{itemize\}/);
  assert.equal(o.tex.match(/\\bibliography\{references\}/g)!.length, 1); assert.ok(!/\\(sub)?section\{References\}/.test(o.tex)); assert.match(o.bib, /@article\{watson-1953,/); assert.ok(!toLatex(joinPagesIntoDocument(make([['p', 'x']]))!, 't').tex.includes('bibliography'));
});
test('a Crossref record becomes a full source', () => assert.deepEqual(fromCrossref({ type: 'journal-article', DOI: '10.1/x', title: ['On <i>E. coli</i>'], author: [{ family: 'Ng', given: 'Li' }, { name: 'The Group' }], issued: { 'date-parts': [[2021, 4]] }, 'container-title': ['Cell'], volume: '3', page: '1-2', publisher: 'Elsevier' }), { key: 'ng2021', type: 'JOURNAL', title: 'On E. coli', authors: ['Ng, Li', 'The Group'], year: 2021, journal: 'Cell', volume: '3', pages: '1-2', doi: '10.1/x' }));
test('equations read as text, keep their LaTeX, and can be found again', () => {
  const words = (s: string) => equationRuns(s)?.map(r => r.text).join(''); assert.equal(words('E = mc^2'), 'E = mc2'); assert.equal(equationRuns('E = mc^2')!.at(-1)!.attrs!.position, 'super'); assert.equal(words('$$\\frac{a}{b}$$'), 'a/b');
  assert.equal(words('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'), '(a, b; c, d)'); assert.equal(words('\\begin{aligned} x &= 1 \\\\ y &= 2 \\end{aligned}'), 'x = 1\u2028y = 2'); assert.equal(words('\\frac{a}{b'), undefined); assert.equal(words('\\vec{v} = 0'), 'v = 0');
  const s: TextStory = { id: 's', paragraphs: [{ id: 'p', runs: [{ text: 'So  holds.' }] }] }, a = putRuns(s, at('p', 3), equationRuns('E = mc^2')!); assert.equal(paragraphText(a.story.paragraphs[0]), 'So E = mc2 holds.'); assert.deepEqual(a.caret, at('p', 10));
  const e = equationAt(a.story, a.caret)!; assert.deepEqual(e, { src: 'E = mc^2', from: 3, to: 10 }); assert.equal(equationAt(a.story, at('p', 1)), null); const b = putRuns(a.story, a.caret, equationRuns('x_1')!, e); assert.equal(paragraphText(b.story.paragraphs[0]), 'So x1 holds.');
});
test('@ and a name finds a source; an email or a pause does not', () => { const s = (t: string): TextStory => ({ id: 's', paragraphs: [{ id: 'p', runs: [{ text: t }] }] }), f = (t: string) => askedFor(s(t), at('p', t.length)); assert.deepEqual(f('See @wat'), { words: 'wat', cut: 4 }); assert.deepEqual(f('(@watson crick'), { words: 'watson crick', cut: 13 }); assert.equal(f('me@home'), null); assert.equal(f('@watson was a man who'), null); assert.deepEqual(matching([B, A], 'crick 1953').map(r => r.key), ['watson1953']); });
