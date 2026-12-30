import assert from 'node:assert/strict';
import test from 'node:test';
import { Csl, pageRange } from '../services/museion/csl';
import { createShelf } from '../services/museion/styleShelf';
import { putStyle, toCsl } from '../services/museion/styles';
import { citeAll, plainBits } from '../services/museion/cite';
import type { Ref } from '../services/museion/refs';
import { addList, cite, keysIn, setStyle, sourcesOf, tidy } from '../services/tela/citations';
import { applyTelaOp, type TelaOp } from '../components/tela/telaOps';
import { deviceFromDocument, writerDocumentOf } from '../components/tela/writer/writerModel';
import { documentParts } from '../services/text/document';
import { paragraphText } from '../services/text/model';
import type { TelaDoc, TelaWriterDevice } from '../types';

// Small styles written for this test, not taken from the library.
const T = (n: string, t: string, f = '') => `<term name="${n}"${f ? ` form="${f}"` : ''}>${t}</term>`, LOCALE = `<locale xmlns="x" xml:lang="en-US"><style-options punctuation-in-quote="true"/><date form="text"><date-part name="month" suffix=" "/><date-part name="day" suffix=", "/><date-part name="year"/></date><terms>${T('and', 'and')}${T('et-al', 'et al.')}${T('no date', 'n.d.', 'short')}${T('ibid', 'ibid.')}${T('open-quote', '“')}${T('close-quote', '”')}${T('page-range-delimiter', '–')}</terms></locale>`;
const NAME = '<macro name="who"><names variable="author"><name form="short" and="text" initialize-with=". "/><substitute><text variable="title"/></substitute></names></macro>';
export const NAMES_STYLE = `<style xmlns="x" class="in-text" version="1.0" page-range-format="minimal"><info><title>Trial names</title></info>${NAME}
<citation et-al-min="3" et-al-use-first="1" disambiguate-add-names="true" disambiguate-add-givenname="true" disambiguate-add-year-suffix="true" collapse="year" cite-group-delimiter=", "><layout prefix="(" suffix=")" delimiter="; "><group delimiter=" "><text macro="who"/><date variable="issued"><date-part name="year"/></date></group></layout></citation>
<bibliography><sort><key macro="who"/><key variable="issued"/></sort><layout suffix="."><group delimiter=". "><names variable="author"><name name-as-sort-order="first" and="text" initialize-with=". " delimiter-precedes-last="always"/></names><date variable="issued"><date-part name="year"/></date><text variable="title" quotes="true"/><group delimiter=" "><text variable="container-title" form="short" font-style="italic"/><text variable="volume" font-weight="bold"/></group><choose><if type="book"><text variable="publisher"/></if><else><text variable="page"/></else></choose></group></layout></bibliography></style>`;
export const NOTE_STYLE = `<style xmlns="x" class="note" version="1.0"><info><title>Trial notes</title></info>${NAME}<citation><layout suffix="." delimiter="; "><choose><if position="ibid"><text term="ibid"/></if><else-if position="subsequent"><text macro="who"/></else-if><else><group delimiter=", "><names variable="author"/><text variable="title" font-style="italic"/><date variable="issued"><date-part name="year"/></date></group></else></choose></layout></citation><bibliography><sort><key variable="author"/></sort><layout suffix="."><names variable="author"><name name-as-sort-order="first"/></names><text variable="title" prefix=", "/></layout></bibliography></style>`;
const NUMBER_STYLE = `<style xmlns="x" class="in-text" version="1.0"><info><title>Trial numbers</title></info><citation collapse="citation-number"><sort><key variable="citation-number"/></sort><layout vertical-align="sup" delimiter=","><text variable="citation-number"/></layout></citation><bibliography second-field-align="flush"><layout><text variable="citation-number" suffix="."/><text variable="title"/></layout></bibliography></style>`;

const ref = (key: string, authors: string[], year: number | undefined, title: string, more: Partial<Ref> = {}): Ref => ({ key, type: 'JOURNAL', title, authors, year, journal: 'Journal of Trials', journalShort: 'J. Trials', volume: '7', pages: '737-738', ...more });
const A = ref('a', ['Watson, James D.', 'Crick, Francis'], 1953, 'A structure'), B = ref('b', ['Smith, Ann', 'Lee, Bo', 'Ode, Cy'], 2020, 'One'), C = ref('c', ['Smith, Ann', 'Pak, Di', 'Ode, Cy'], 2020, 'Two'), D = ref('d', ['Watson, James D.', 'Crick, Francis'], 1953, 'More'), E = ref('e', ['van der Berg, Anna-Marie'], undefined, 'Undated', { type: 'BOOK', journal: undefined, volume: undefined, publisher: 'Trial Press' });
putStyle('csl:names', new Csl(NAMES_STYLE, [LOCALE])); putStyle('csl:numbers', new Csl(NUMBER_STYLE, [LOCALE]));
const bits = (r: Ref[], s: string) => citeAll(r, r.map(x => x.key), s).list.map(l => plainBits(l.bits));

test('a journal style lays out citations and the list, and tells like works apart', () => {
  const all = [A, B, C, D, E], c = citeAll(all, all.map(r => r.key), 'csl:names');
  assert.equal(c.text(['a']), '(Watson and Crick 1953a)'); assert.equal(c.text(['a', 'd']), '(Watson and Crick 1953a, 1953b)'); assert.equal(c.text(['b']), '(Smith, Lee, et al. 2020)'); assert.equal(c.text(['c', 'e']), '(Smith, Pak, et al. 2020; van der Berg)'); assert.equal(c.text(['gone']), '(?)');
  assert.deepEqual(bits([A, E], 'csl:names'), ['Berg, A.-M. van der. “Undated.” Trial Press.', 'Watson, J. D., and F. Crick. 1953. “A structure.” J. Trials 7. 737–8.'].sort((x, y) => x.localeCompare(y, 'en', { sensitivity: 'base' })));
  const l = citeAll([A], ['a'], 'csl:names').list[0].bits; assert.deepEqual([l.find(b => b.i)?.t, l.find(b => b.b)?.t], ['J. Trials', '7']);
});
test('raised numbers close up into ranges', () => { const c = citeAll([A, B, C, D], ['a', 'b', 'c', 'd'], 'csl:numbers'); assert.equal(c.raised, true); assert.equal(c.text(['c', 'a', 'b']), '1–3'); assert.equal(c.text(['d', 'a']), '1,4'); assert.equal(plainBits(c.list[1].bits), '2. One'); });
test('page ranges shorten the way each style asks', () => { for (const [how, want] of [['minimal', '321–8'], ['minimal-two', '321–28'], ['chicago', '321–28'], ['expanded', '321–328'], [undefined, '321–328']] as const) assert.equal(pageRange('321-328', how), want); assert.equal(pageRange('100-104', 'chicago'), '100–104'); assert.equal(pageRange('e1234', 'minimal'), 'e1234'); });
test('particles, organisations and chapters reach the style as what they are', () => { const o = toCsl(ref('x', ["d'Arcy, Jo", 'World Health Organization', 'King, Martin, Jr.'], 1999, 'T', { type: 'BOOK' })) as any; assert.equal(o.type, 'chapter'); assert.deepEqual(o.author, [{ family: 'Arcy', given: 'Jo', 'non-dropping-particle': "d'" }, { literal: 'World Health Organization' }, { family: 'King', given: 'Martin', suffix: 'Jr.' }]); });
test('a broken or foreign file is refused', () => { for (const x of ['', '<html/>', '<style><info><title>t</title></info></style>', '<style>']) assert.throws(() => new Csl(x)); });
test('the shelf finds journals, follows a journal to its parent, and fetches each file once', async () => {
  const seen: string[] = [], files: Record<string, string> = { '/styles/master/dependent/trial-letters.csl': '<style default-locale="de"><info><title>Trial Letters &amp; Notes</title><link href="http://www.zotero.org/styles/trial" rel="independent-parent"/></info></style>', '/styles/master/trial.csl': NAMES_STYLE, '/locales/master/locales-en-US.xml': LOCALE, '/locales/master/locales-de-DE.xml': '<locale/>' };
  const shelf = createShelf(async u => { seen.push(u); if (u.includes('zotero')) return { ok: true, status: 200, text: async () => JSON.stringify([{ title: 'Trial Letters & Notes', name: 'trial-letters', dependent: 1, categories: { format: 'author-date', fields: ['physics'] } }, { title: 'Trial', name: 'trial', dependent: 0, categories: { format: 'note' } }, { title: 'Bad', name: '../x', dependent: 0 }]) }; const k = Object.keys(files).find(f => u.endsWith(f)); return { ok: !!k, status: k ? 200 : 404, text: async () => files[k!] }; });
  assert.deepEqual((await shelf.find('trial')).map(s => [s.id, s.how]), [['trial', 'notes'], ['trial-letters', 'names']]); assert.equal((await shelf.find('letters and'))[0].id, 'trial-letters'); assert.deepEqual(await shelf.find(' '), []);
  const f = await shelf.file('trial-letters'); assert.equal(f!.title, 'Trial Letters & Notes'); assert.equal(f!.lang, 'de'); assert.equal(f!.locales.length, 2); const n = seen.length; await shelf.file('trial-letters'); assert.equal(seen.length, n); assert.equal(await shelf.file('../../etc'), null); assert.equal(await shelf.file('none-such'), null);
});

test('a footnote style puts citations in real footnotes, shortens repeats, and gives the text back when you switch', () => {
  putStyle('csl:notes', new Csl(NOTE_STYLE, [LOCALE])); const w = deviceFromDocument({ id: 'w', type: 'WRITER', x: 0, y: 0, width: 800, height: 1000, blocks: [] } as unknown as TelaWriterDevice, { ...documentParts(), story: { id: 's', paragraphs: ['First claim.', 'Second claim.', 'Third claim.'].map((t, i) => ({ id: `p${i}`, runs: [{ text: t }] })) } } as never);
  let d = { id: 'd', ownerId: 'u', title: 'T', frames: [{ id: 'f', kind: 'PAPER', deviceIds: ['w'] }], devices: { w } } as unknown as TelaDoc; const doc = () => writerDocumentOf(d.devices.w as TelaWriterDevice), of = (x: TelaWriterDevice) => writerDocumentOf(x).story, run = (op: TelaOp | null) => { if (op) d = applyTelaOp(d, op); }, body = () => doc().story.paragraphs.map(paragraphText), notes = () => doc().story.paragraphs.flatMap(p => p.runs.flatMap(r => (r.attrs?.field?.kind === 'noteRef' ? [doc().notes[r.attrs.field.id].story.paragraphs.map(paragraphText).join('').replace('\uFFFC', '').trim()] : [])));
  run(cite(d, of, [A], { deviceId: 'w', at: { paragraphId: 'p0', offset: 12 } }).op); assert.equal(body()[0], 'First claim.(Watson & Crick, 1953)');
  run(setStyle(d, of, 'csl:notes', 'Trial notes').op); assert.equal(sourcesOf(d).styleName, 'Trial notes'); assert.equal(body()[0], 'First claim.\uFFFC'); assert.deepEqual(notes(), ['James D. Watson, Francis Crick, A structure, 1953.']);
  let c = cite(d, of, [B], { deviceId: 'w', at: { paragraphId: 'p1', offset: 13 } }); run(c.op); assert.equal(c.caret!.offset, 14); run(cite(d, of, [B], { deviceId: 'w', at: { paragraphId: 'p2', offset: 12 } }).op); assert.deepEqual(notes().slice(1), ['Ann Smith, Bo Lee, Cy Ode, One, 2020.', 'Ibid.']); assert.equal(tidy(d, of).op, null);
  c = cite(d, of, [A], { deviceId: 'w', at: { paragraphId: 'p2', offset: 13 } }); run(c.op); assert.equal(Object.keys(doc().notes).length, 3); assert.equal(notes()[2], 'Ibid.; Watson and Crick.'); assert.deepEqual(keysIn(d, of), ['a', 'b']);
  run(addList(d, of).op); assert.deepEqual(body().slice(-2), ['Smith, Ann, Bo Lee, Cy Ode, One.', 'Watson, James D., Francis Crick, A structure.']);
  // Words added to a footnote by hand keep it a footnote.
  const id = Object.keys(doc().notes)[1], n = doc().notes[id]; run({ type: 'WRITER_EDIT', deviceId: 'w', ops: [{ type: 'set', key: 'notes', id, value: { ...n, story: { ...n.story, paragraphs: n.story.paragraphs.map(p => ({ ...p, runs: [...p.runs, { text: ' See also my own data.' }] })) } } }] } as unknown as TelaOp);
  run(setStyle(d, of, 'apa').op); assert.equal(sourcesOf(d).styleName, undefined); assert.equal(body()[0], 'First claim.(Watson & Crick, 1953)'); assert.equal(Object.keys(doc().notes).length, 1); assert.match(notes()[0], /^\(Smith et al\., 2020\) See also my own data\.$/); assert.match(body()[2], /^Third claim\.\(/);
  // A style that has not arrived yet changes nothing.
  const was = body(); run(setStyle(d, of, 'csl:not-here', 'Later').op); assert.deepEqual(body(), was);
});
