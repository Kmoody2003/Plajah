// One screenplay: Lorea's screenwriter ⇄ Tela's Writer.
//   npx tsx --test tests/screenplay.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptElement } from '../types';
import {
  blocksToScriptElements, classifyLine, isScriptWriter, scriptElementsToBlocks, scriptToFountain, scriptToTelaWriter, starterScript,
} from '../services/script/screenplay';
import { deriveBlocks, reconcileStory, storyFromBlocks } from '../services/text/document/blocks';
import { SCREENPLAY_GALLERY, writerStyleSheet } from '../services/text/document/defaults';
import { INCH } from '../services/text/document/types';

const ELS: ScriptElement[] = [
  { id: 'e1', type: 'SCENE_HEADING', text: 'INT. HARBOR - NIGHT', revColor: 'BLUE' },
  { id: 'e2', type: 'ACTION', text: 'Fog rolls in. Mara waits.' },
  { id: 'e3', type: 'CHARACTER', text: 'MARA', linkedCharId: 'char_mara' },
  { id: 'e4', type: 'PARENTHETICAL', text: '(quietly)' },
  { id: 'e5', type: 'DIALOGUE', text: 'He’s late. <Again> & again.', notes: 'tighten' },
  { id: 'e6', type: 'TRANSITION', text: 'CUT TO:' },
];

test('Lorea elements become styled Tela paragraphs and come back unchanged', () => {
  const blocks = scriptElementsToBlocks(ELS);
  const story = storyFromBlocks(blocks);
  assert.deepEqual(story.paragraphs.map(p => p.styleId),
    ['script-scene', 'script-action', 'script-character', 'script-parenthetical', 'script-dialogue', 'script-transition']);
  const derived = deriveBlocks(story);
  assert.equal(derived[0].kind, 'h2', 'scenes outline like headings for other readers');
  assert.equal(derived[4].domainBlockKind, 'SCRIPT:DIALOGUE');
  const back = blocksToScriptElements(derived, ELS);
  assert.deepEqual(back, ELS, 'ids, types, text, revision colour, notes and character links survive');
});

test('changing a paragraph style in Tela changes the element type in Lorea', () => {
  const story = storyFromBlocks(scriptElementsToBlocks(ELS));
  story.paragraphs[1] = { ...story.paragraphs[1], styleId: 'script-shot' };
  const back = blocksToScriptElements(deriveBlocks(story), ELS);
  assert.equal(back[1].type, 'SHOT');
  assert.equal(back[1].id, 'e2');
});

test('a line split in Tela (Enter copies the meta) becomes its own element with a stable id', () => {
  const story = storyFromBlocks(scriptElementsToBlocks(ELS));
  const dup = { ...story.paragraphs[4], id: 'p_new', runs: [{ text: 'Second line.' }] };
  story.paragraphs.splice(5, 0, dup);
  const once = blocksToScriptElements(deriveBlocks(story), ELS);
  assert.equal(once[4].id, 'e5');
  assert.equal(once[5].id, 'tw_p_new');
  assert.equal(once[5].type, 'DIALOGUE');
  const twice = blocksToScriptElements(deriveBlocks(story), once);
  assert.deepEqual(twice.map(e => e.id), once.map(e => e.id), 'saving again keeps the same ids');
  assert.equal(scriptElementsToBlocks(once)[5].id, 'p_new', 'and Lorea → Tela lands on the same paragraph');
});

test('a type changed in Lorea restyles the paragraph Tela already has', () => {
  const story = storyFromBlocks(scriptElementsToBlocks(ELS));
  const changed = ELS.map(e => (e.id === 'e2' ? { ...e, type: 'NOTE' as const } : e));
  const next = reconcileStory(story, scriptElementsToBlocks(changed));
  assert.equal(next.paragraphs[1].styleId, 'script-note');
  assert.equal(next.paragraphs[0], story.paragraphs[0], 'untouched paragraphs are kept as they were');
});

test('untagged text is read like Fountain', () => {
  assert.equal(classifyLine('EXT. ROOFTOP - DAWN', null), 'SCENE_HEADING');
  assert.equal(classifyLine('int. kitchen - day', null), 'SCENE_HEADING');
  assert.equal(classifyLine('ELI', 'ACTION'), 'CHARACTER');
  assert.equal(classifyLine('Where were you?', 'CHARACTER'), 'DIALOGUE');
  assert.equal(classifyLine('(beat)', 'CHARACTER'), 'PARENTHETICAL');
  assert.equal(classifyLine('SMASH CUT TO:', 'DIALOGUE'), 'TRANSITION');
  assert.equal(classifyLine('She runs.', 'DIALOGUE'), 'ACTION');
  const els = blocksToScriptElements([{ id: 'a', kind: 'p', text: 'INT. CAR - NIGHT' }, { id: 'b', kind: 'p', text: 'ELI' }, { id: 'c', kind: 'p', text: 'Drive.' }]);
  assert.deepEqual(els.map(e => e.type), ['SCENE_HEADING', 'CHARACTER', 'DIALOGUE']);
});

test('Tela has the screenplay page: Courier, industry indents, Enter goes to the next element', () => {
  const sheet = writerStyleSheet();
  for (const id of SCREENPLAY_GALLERY) assert.ok(sheet.paragraph[id], id);
  assert.equal(sheet.paragraph['script-character'].para.indentStart, 2.2 * INCH);
  assert.equal(sheet.paragraph['script-dialogue'].para.indentStart, 1 * INCH);
  assert.equal(sheet.paragraph['script-character'].char.fontFamily, 'Courier Prime');
  assert.equal(sheet.paragraph['script-character'].next, 'script-dialogue');
  assert.equal(sheet.paragraph['script-scene'].next, 'script-action');
});

test('a bound Writer, a starter script and Fountain', () => {
  const s = starterScript({ id: 'scr_t', title: 'Night Harbor', characters: ['Mara', 'Eli'], notes: 'From the calendar' });
  assert.deepEqual(s.elements.map(e => e.type), ['NOTE', 'SCENE_HEADING', 'ACTION', 'CHARACTER', 'DIALOGUE', 'CHARACTER', 'DIALOGUE', 'TRANSITION']);
  assert.equal(s.elements[3].text, 'MARA');
  const w = scriptToTelaWriter(s);
  assert.ok(isScriptWriter(w));
  assert.equal(w.domainBinding!.recordId, 'scr_t');
  assert.equal(w.document!.sections[0].setup.margins.left, 1.5 * INCH);
  const again = scriptToTelaWriter({ ...s, elements: s.elements.slice(1) }, w);
  assert.equal(again.id, w.id, 'refreshing keeps the device');
  assert.equal(again.story, w.story, 'and its rich story (the Writer reconciles)');
  const f = scriptToFountain(s);
  assert.match(f, /^Title: Night Harbor/);
  assert.match(f, /\nMARA\nFirst line\./);
  assert.match(f, /> CUT TO:/);
});

test('Lorea service: scenes, cast, Tab order, Aria lines, print', async () => {
  const L = await import('../services/script/loreaScript');
  const els: ScriptElement[] = [
    { id: 'a', type: 'SCENE_HEADING', text: 'INT. HARBOR - NIGHT' }, { id: 'b', type: 'CHARACTER', text: 'MARA' }, { id: 'c', type: 'DIALOGUE', text: 'Late.' },
    { id: 'd', type: 'SCENE_HEADING', text: 'EXT. WALL - DAWN' }, { id: 'e', type: 'CHARACTER', text: 'MARA (V.O.)' }, { id: 'f', type: 'DIALOGUE', text: 'Again.' }, { id: 'g', type: 'CHARACTER', text: 'ELI' },
  ];
  const sc = L.scenesOf(els);
  assert.deepEqual(sc.map(s => [s.num, s.intExt, s.location, s.time]), [[1, 'INT', 'HARBOR', 'NIGHT'], [2, 'EXT', 'WALL', 'DAWN']]);
  assert.equal(L.sceneAt(els, 'f')!.num, 2);
  assert.deepEqual(L.castOf(els), [{ name: 'MARA', lines: 2, scenes: 2 }, { name: 'ELI', lines: 1, scenes: 1 }]);
  assert.equal(L.cycleType('ACTION'), 'CHARACTER');
  assert.equal(L.cycleType('CHARACTER', true), 'ACTION');
  assert.equal(L.beatsFor('TV_PILOT').length, 8);
  assert.equal(L.beatsFor('FEATURE_FILM').length, 15);
  let n = 0;
  const lines = L.linesFromText(['INT. CAR - NIGHT', '', 'ELI', 'Drive.', '', 'They go.'].join('\n'), classifyLine, () => `x${n++}`);
  assert.deepEqual(lines.map(l => l.type), ['SCENE_HEADING', 'CHARACTER', 'DIALOGUE', 'ACTION']);
  const html = L.screenplayPrintHtml({ titlePage: { title: 'Night <Harbor>', writtenBy: 'K' }, elements: els });
  assert.match(html, /Night &lt;Harbor&gt;/);
  assert.match(html, /class="ch">MARA/);
  assert.match(L.assistPrompt('CONTINUE', { format: 'SHORT_FILM', title: 'T', elements: els, activeId: 'c' }), /Short Film/);
});
