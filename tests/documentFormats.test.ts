// Document format compatibility: every reader and writer in services/text/formats.
// Run: npm run test:formats   (Word-made fixtures + Word verification: scripts/tela/formats/*.ps1)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { SAMPLE_COLUMN_CHART, SAMPLE_PIE_CHART, SAMPLE_SMARTART } from '../scripts/tela/formats/graphicsSamples';
import { emfToSvg, metafileToSvg } from '../services/text/formats/metafile';
import { chartToSvg, smartArtToSvg } from '../services/text/formats/officeChart';
import { applyWriterOps } from '../services/text/document/ops';
import { cellPos, insertRow } from '../services/text/document/tables';
import { createWriterDocument, pageSetup, newSection } from '../services/text/document/defaults';
import type { WriterDocument } from '../services/text/document/types';
import { type Paragraph, type TextStory, newId, paragraphText } from '../services/text/model';
import {
  EXPORT_FORMATS, exportDocument, importDocumentFile, sniffDocument, importHtml, importMarkdown, importRtf, importText,
} from '../services/text/formats';
import { imageRun, noteNumberRun, noteRefRun, newMedia, OBJ } from '../services/text/formats/common';
import { parseHtml, parseXml, textOf } from '../services/text/formats/xml';

// A 1×1 PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

const P = (text: string, extra: Partial<Paragraph> = {}): Paragraph => ({ id: newId(), runs: [{ text }], ...extra });
const S = (ps: Paragraph[]): TextStory => ({ id: newId('s'), paragraphs: ps });

/** A document that uses everything the formats can carry. */
function richDoc(): WriterDocument {
  const media = newMedia(PNG, 'image/png', 40, 30, 'A dot');
  const line = { width: 1, color: '#000000', style: 'single' as const };
  const cell = (t: string, extra = {}) => ({ id: newId('c'), story: S([P(t, { styleId: 'table-text' })]), ...extra });
  const paragraphs: Paragraph[] = [
    P('Quarterly Report', { styleId: 'title' }),
    P('Summary', { styleId: 'h1' }),
    { id: newId(), runs: [
      { text: 'Plain, ' }, { text: 'bold', attrs: { fontWeight: 700 } }, { text: ', ' }, { text: 'italic', attrs: { fontStyle: 'italic' } },
      { text: ', ' }, { text: 'link', attrs: { href: 'https://example.com/a?b=1&c=2' } }, { text: ' and café — “quotes” ✓ 日本語 😀' },
      noteRefRun('fn-1', 'footnote'), { text: '.' },
    ] },
    P('Bullets', { styleId: 'h2' }),
    P('First bullet', { attrs: { list: { kind: 'bullet', level: 1, listId: 'bullets' } } }),
    P('Nested bullet', { attrs: { list: { kind: 'bullet', level: 2, listId: 'bullets' } } }),
    P('First number', { attrs: { list: { kind: 'number', level: 1, listId: 'numbers' } } }),
    P('Second number', { attrs: { list: { kind: 'number', level: 1, listId: 'numbers' } } }),
    { id: newId(), runs: [{ text: 'Picture: ' }, imageRun(media.id, 40, 30)] },
    { id: newId(), runs: [{ text: '' }], table: {
      id: newId('t'), columns: [200, 200, 200], borders: { top: line, bottom: line, left: line, right: line, insideH: line, insideV: line },
      rows: [
        { id: newId('r'), header: true, cells: [cell('Name'), cell('Role'), cell('Notes')] },
        { id: newId('r'), cells: [cell('Ada'), cell('Engineer'), cell('Spans', { rowSpan: 2 })] },
        { id: newId('r'), cells: [cell('Grace', { colSpan: 2 }), cell('', { vMerged: true })] },
      ],
    } },
    P('After the table & <angle> "quotes".', { attrs: { align: 'center' } }),
    P('New page.', { attrs: { startOn: 'next-frame' } }),
  ];
  const doc = createWriterDocument(S(paragraphs), {
    media: { [media.id]: media },
    notes: { 'fn-1': { id: 'fn-1', kind: 'footnote', story: S([{ id: newId(), styleId: 'footnote', runs: [noteNumberRun('fn-1', 'footnote'), { text: ' The footnote.' }] }]) } },
    sections: [newSection(pageSetup('a4', 'portrait'))],
    properties: { title: 'Quarterly Report' },
  });
  return doc;
}

function flat(s: TextStory): string {
  return s.paragraphs.map(p => (p.table ? p.table.rows.map(r => r.cells.map(c => flat(c.story)).join('|')).join('/') : paragraphText(p).replace(new RegExp(OBJ, 'g'), ''))).join('\n');
}
function stats(d: WriterDocument) {
  let tables = 0, images = 0, links = 0, bullets = 0, numbers = 0, headings = 0;
  for (const p of d.story.paragraphs) {
    if (p.table) { tables++; continue; }
    if (/^h\d$|^title$/.test(p.styleId || '')) headings++;
    if (p.attrs?.list?.kind === 'bullet') bullets++;
    if (p.attrs?.list?.kind === 'number') numbers++;
    for (const r of p.runs) { if (r.attrs?.object && !r.attrs.field) images++; if (r.attrs?.href) links++; }
  }
  return { tables, images, links, bullets, numbers, headings, notes: Object.keys(d.notes).length };
}

for (const f of EXPORT_FORMATS) {
  test(`round trip through .${f.ext} keeps the words`, async () => {
    const doc = richDoc();
    const out = await exportDocument(doc, f.format);
    assert.ok(out.bytes.length > 50, 'exported something');
    assert.equal(out.fileName, `Quarterly Report.${f.ext}`);
    const back = importDocumentFile(out.fileName, out.bytes).doc;
    const text = flat(back.story);
    for (const w of ['Quarterly Report', 'Summary', 'bold', 'italic', 'café', '日本語', '😀', 'First bullet', 'Nested bullet', 'Second number', 'Ada', 'Grace', 'After the table & <angle> "quotes".', 'New page.']) {
      assert.ok(text.includes(w), `.${f.ext} kept "${w}"\n${text}`);
    }
  });
}

for (const fmt of ['docx', 'odt', 'rtf', 'html'] as const) {
  test(`round trip through .${fmt} keeps structure`, async () => {
    const doc = richDoc();
    const back = importDocumentFile(`x.${fmt}`, (await exportDocument(doc, fmt)).bytes).doc;
    const a = stats(doc), b = stats(back);
    assert.equal(b.tables, 1, 'table');
    assert.equal(b.images, 1, 'picture');
    assert.ok(b.bullets >= 2 && b.numbers >= 2, `lists ${JSON.stringify(b)}`);
    if (fmt !== 'html') assert.equal(b.notes, 1, 'footnote');
    if (fmt !== 'rtf') assert.ok(b.headings >= 2, 'headings');
    assert.ok(b.links >= 1, 'hyperlink');
    const t = back.story.paragraphs.find(p => p.table)!.table!;
    assert.equal(t.rows.length, 3);
    for (const r of t.rows) assert.equal(r.cells.reduce((n, c) => n + (c.colSpan || 1), 0), t.columns.length, `row covers the grid in .${fmt}`);
    void a;
  });
}

test('docx keeps page size, title and bold', async () => {
  const back = importDocumentFile('x.docx', (await exportDocument(richDoc(), 'docx')).bytes).doc;
  assert.equal(back.sections[0].setup.size, 'a4');
  assert.equal(back.properties?.title, 'Quarterly Report');
  const runs = back.story.paragraphs[2].runs;
  assert.ok(runs.some(r => r.text === 'bold' && (r.attrs?.fontWeight ?? 0) >= 700));
  assert.ok(back.story.paragraphs.some(p => p.attrs?.startOn === 'next-frame'), 'page break');
});

test('sniffs by content, not by name', () => {
  const rtf = strToU8('{\\rtf1\\ansi Hello\\par}');
  assert.equal(sniffDocument('letter.doc', rtf), 'rtf');
  assert.equal(sniffDocument('page.doc', strToU8('<html><body><p>Hi</p></body></html>')), 'html');
  assert.equal(sniffDocument('old.doc', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])), 'doc-binary');
  assert.equal(sniffDocument('scan.docx', strToU8('%PDF-1.7')), 'pdf');
  const pages = zipSync({ 'Index/Document.iwa': strToU8('x') });
  assert.equal(sniffDocument('a.pages', pages), 'pages');
  assert.equal(importDocumentFile('letter.doc', rtf).format, 'rtf');
});

test('every failure is a sentence a person can act on', () => {
  const cases: [string, Uint8Array][] = [
    ['old.doc', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4])],
    ['a.pages', zipSync({ 'Index/Document.iwa': strToU8('x') })],
    ['broken.docx', Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9, 9])],
    ['empty.docx', zipSync({ 'hello.txt': strToU8('x') })],
  ];
  for (const [name, bytes] of cases) {
    assert.throws(() => importDocumentFile(name, bytes), (e: Error) => e.message.length > 20 && !/undefined|null|TypeError/.test(e.message), name);
  }
});

test('Google Docs HTML: class styles, lst-kix levels, footnotes', () => {
  const html = `<html><head><meta content="text/html; charset=UTF-8" http-equiv="content-type"><style>.c1{font-weight:700}.c2{font-style:italic}.c3{color:#ff0000}.title{font-size:26pt}</style></head>
  <body class="doc-content"><p class="c0 title"><span>My Title</span></p><h1 class="c4"><span>Heading</span></h1>
  <p class="c0"><span class="c1">Bold</span><span> and </span><span class="c2 c3">red italic</span><sup><a href="#ftnt1" id="ftnt_ref1">[1]</a></sup></p>
  <ul class="c5 lst-kix_abc-0 start"><li class="c0 li-bullet-0"><span>One</span></li></ul><ul class="c5 lst-kix_abc-1 start"><li class="c0 li-bullet-0"><span>Nested</span></li></ul>
  <hr class="c6"><div><p class="c7"><a href="#ftnt_ref1" id="ftnt1">[1]</a><span class="c8">&nbsp;The note.</span></p></div></body></html>`;
  const d = importHtml(html).doc;
  const ps = d.story.paragraphs;
  assert.equal(ps[0].styleId, 'title');
  assert.equal(ps[1].styleId, 'h1');
  assert.ok(ps[2].runs.some(r => r.text === 'Bold' && r.attrs?.fontWeight === 700));
  assert.ok(ps[2].runs.some(r => r.text === 'red italic' && r.attrs?.color === '#ff0000' && r.attrs?.fontStyle === 'italic'));
  assert.ok(ps[2].runs.some(r => r.attrs?.field?.kind === 'noteRef'), 'footnote reference');
  assert.equal(Object.keys(d.notes).length, 1);
  assert.match(flat(Object.values(d.notes)[0].story), /The note\./);
  const lis = ps.filter(p => p.attrs?.list);
  assert.deepEqual(lis.map(p => p.attrs!.list!.level), [1, 2]);
  assert.ok(!flat(d.story).includes('The note.'), 'note text left the body');
});

test('HTML: forgiving parser, entities, tables with spans, scripts dropped', () => {
  const d = importHtml(`<P>Unclosed <B>bold<BR>line<p>Second &mdash; &copy; &#x1F600;<script>alert(1)</script>
  <table border=1><tr><th colspan=2>Head<tr><td rowspan=2>A<td>B<tr><td>C</table><img src="javascript:x">`).doc;
  const text = flat(d.story);
  assert.match(text, /Unclosed bold\u2028line/);
  assert.match(text, /Second — © 😀/);
  assert.ok(!text.includes('alert'));
  const t = d.story.paragraphs.find(p => p.table)!.table!;
  assert.equal(t.columns.length, 2);
  assert.equal(t.rows[1].cells[0].rowSpan, 2);
  assert.equal(t.rows[2].cells[0].vMerged, true);
  assert.equal(Object.keys(d.media).length, 0, 'javascript: image ignored');
});

test('Markdown: headings, lists, tables, code, links, footnotes, tasks', () => {
  const md = '---\ntitle: "Notes"\n---\n# One\n\nSome **bold** and *it* and `code` and [a link](https://x.y).[^n]\n\n- a\n  - b\n1. c\n2. d\n\n| H1 | H2 |\n|---|:-:|\n| x | y |\n\n```js\nlet a = 1 < 2;\n```\n\n> quoted\n\n- [x] done\n\n[^n]: The note.\n';
  const d = importMarkdown(md).doc;
  assert.equal(d.properties?.title, 'Notes');
  const ps = d.story.paragraphs;
  assert.equal(ps[0].styleId, 'h1');
  assert.ok(ps[1].runs.some(r => r.text === 'bold' && r.attrs?.fontWeight === 700));
  assert.ok(ps[1].runs.some(r => r.attrs?.href === 'https://x.y'));
  assert.deepEqual(ps.filter(p => p.attrs?.list).map(p => `${p.attrs!.list!.kind}${p.attrs!.list!.level}`).slice(0, 4), ['bullet1', 'bullet2', 'number1', 'number1']);
  assert.ok(ps.some(p => p.table));
  assert.ok(ps.some(p => p.styleId === 'code' && paragraphText(p).includes('let a = 1 < 2;')));
  assert.ok(ps.some(p => p.styleId === 'quote'));
  assert.ok(flat(d.story).includes('☑ done'));
});

test('RTF: unicode, code page, tables in order, lists, links', () => {
  const rtf = '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss Arial;}{\\f1 Times New Roman;}}{\\colortbl;\\red255\\green0\\blue0;}'
    + '\\pard\\qc\\b Title\\b0\\par\\pard caf\\\'e9 \\u8212? \\cf1 red\\cf0  {\\field{\\*\\fldinst HYPERLINK "https://a.b"}{\\fldrslt link}}\\par'
    + '\\trowd\\cellx2000\\cellx4000\\pard\\intbl A\\cell B\\cell\\row\\pard After\\par'
    + '\\pard\\li720\\fi-360 {\\listtext\\pard\\plain \\u8226?\\tab}Bullet\\par}';
  const d = importRtf(rtf).doc;
  const ps = d.story.paragraphs;
  assert.equal(paragraphText(ps[0]), 'Title');
  assert.equal(ps[0].attrs?.align, 'center');
  assert.ok(ps[0].runs[0].attrs?.fontWeight === 700);
  assert.match(paragraphText(ps[1]), /café — red link/);
  assert.ok(ps[1].runs.some(r => r.text === 'red' && r.attrs?.color === '#ff0000'));
  assert.ok(ps[1].runs.some(r => r.attrs?.href === 'https://a.b'));
  assert.ok(ps[2].table, 'table sits between its paragraphs');
  assert.equal(paragraphText(ps[3]), 'After');
  assert.equal(ps[4].attrs?.list?.kind, 'bullet');
});

test('plain text: one paragraph per line; hard-wrapped prose rejoined', () => {
  assert.equal(importText('a\nb\nc').doc.story.paragraphs.length, 3);
  const wrapped = Array.from({ length: 8 }, (_, i) => 'This is a long hard wrapped line of prose number ' + i + ' that goes on.').join('\n') + '\n\nNext paragraph that is also quite long and wraps around here.\n';
  const ps = importText(wrapped).doc.story.paragraphs;
  assert.equal(ps.length, 2);
});

test('XML reader survives what real files carry', () => {
  const el = parseXml('\ufeff<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><r a=\'1 > 0\'><![CDATA[<raw>]]>&unknown;&#169;<x/></r>');
  assert.equal(el.attrs.a, '1 > 0');
  assert.equal(textOf(el), '<raw>&unknown;©');
  const h = parseHtml('<ul><li>a<li>b<ul><li>c</ul><li>d</ul>');
  const lis = (function count(e: any): number { return (e.name === 'li' ? 1 : 0) + (e.children || []).filter((c: any) => typeof c !== 'string').reduce((n: number, c: any) => n + count(c), 0); })(h);
  assert.equal(lis, 4);
});

test('docx writer escapes and strips characters Word rejects', async () => {
  const doc = createWriterDocument(S([P('Bell\u0007 and form\u000c feed & <tags>')]));
  const out = await exportDocument(doc, 'docx');
  const back = importDocumentFile('x.docx', out.bytes).doc;
  assert.equal(paragraphText(back.story.paragraphs[0]), 'Bell and form feed & <tags>');
});

test('large documents import quickly', async () => {
  const ps = Array.from({ length: 5000 }, (_, i) => P(`Paragraph ${i} with some words in it to make it realistic.`, i % 50 === 0 ? { styleId: 'h2' } : {}));
  const doc = createWriterDocument(S(ps));
  const bytes = (await exportDocument(doc, 'docx')).bytes;
  const t0 = performance.now();
  const back = importDocumentFile('big.docx', bytes).doc;
  const ms = performance.now() - t0;
  assert.equal(back.story.paragraphs.length, 5000);
  assert.ok(ms < 4000, `5,000 paragraphs imported in ${Math.round(ms)} ms`);
});

// ── Graphics: charts, SmartArt, metafiles, SVG in Word exports ────────────────────────────────

/** A minimal Word package: one paragraph per drawing, with the parts and relationships Word writes. */
function docxWith(drawings: { xml: string; parts: Record<string, string | Uint8Array>; rels: string }[]): Uint8Array {
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"';
  const body = drawings.map(d => `<w:p><w:r>${d.xml}</w:r></w:p>`).join('');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${drawings.map(d => d.rels).join('')}</Relationships>`),
  };
  for (const d of drawings) for (const [k, v] of Object.entries(d.parts)) files[k] = typeof v === 'string' ? strToU8(v) : v;
  return zipSync(files);
}
const inline = (graphic: string, cx = 4572000, cy = 2743200) => `<w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="g"/><a:graphic>${graphic}</a:graphic></wp:inline></w:drawing>`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const svgOf = (src: string) => new TextDecoder().decode(Uint8Array.from(atob(src.split(',')[1]), c => c.charCodeAt(0)));

test('charts draw from the values Word saves with them', () => {
  const col = chartToSvg(SAMPLE_COLUMN_CHART, 480, 288)!;
  assert.match(col, /Quarterly giving/);
  assert.equal((col.match(/<rect x=/g) || []).length, 8 + 2, '8 bars + 2 legend keys');
  const pie = chartToSvg(SAMPLE_PIE_CHART, 400, 288)!;
  assert.equal((pie.match(/<path /g) || []).length, 4);
  assert.match(pie, /59%/);
  const bytes = docxWith([{ xml: inline('<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rIdC1"/></a:graphicData>'), parts: { 'word/charts/chart1.xml': SAMPLE_COLUMN_CHART }, rels: `<Relationship Id="rIdC1" Type="${REL}/chart" Target="charts/chart1.xml"/>` }]);
  const d = importDocumentFile('chart.docx', bytes).doc;
  const media = Object.values(d.media);
  assert.equal(media.length, 1);
  assert.equal(media[0].mime, 'image/svg+xml');
  assert.match(svgOf(media[0].src), /Quarterly giving/);
  assert.ok(d.story.paragraphs[0].runs.some(r => r.attrs?.object?.id === media[0].id), 'chart sits inline where Word had it');
});

test('SmartArt draws from its saved layout', () => {
  const svg = smartArtToSvg(SAMPLE_SMARTART, 480, 200)!;
  for (const w of ['Plan', 'Build', 'Launch', 'Measure', 'Improve']) assert.ok(svg.includes(`>${w}<`), w);
  const data = '<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><dgm:ptLst><dgm:pt modelId="1"><dgm:t><a:p><a:r><a:t>Plan</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst><dgm:extLst><a:ext uri="x"><dsp:dataModelExt relId="rIdD5" minVer="x"/></a:ext></dgm:extLst></dgm:dataModel>';
  const bytes = docxWith([{ xml: inline('<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds r:dm="rIdD1" r:lo="rIdD2" r:qs="rIdD3" r:cs="rIdD4"/></a:graphicData>', 4572000, 1905000), parts: { 'word/diagrams/data1.xml': data, 'word/diagrams/drawing1.xml': SAMPLE_SMARTART }, rels: `<Relationship Id="rIdD1" Type="${REL}/diagramData" Target="diagrams/data1.xml"/><Relationship Id="rIdD5" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing1.xml"/>` }]);
  const m = Object.values(importDocumentFile('smartart.docx', bytes).doc.media)[0];
  assert.ok(m && svgOf(m.src).includes('>Improve<'));
});

test('EMF pictures become SVG (shapes and text)', () => {
  const emf = new Uint8Array(readFileSync(new URL('./fixtures/shapes.emf', import.meta.url)));
  const r = emfToSvg(emf)!;
  assert.ok(r.width > 250 && r.height > 120, `size ${r.width}x${r.height}`);
  assert.match(r.svg, />EMF</);
  assert.match(r.svg, /fill="#4682b4"/i, 'steel-blue rectangle');
  assert.match(r.svg, /stroke="#006400"/i, 'dark-green line');
  assert.equal(newMedia(emf, 'image/emf', 300, 160).mime, 'image/svg+xml', 'converted on import');
  assert.equal(metafileToSvg(PNG), null, 'not a metafile');
});

test('Word export keeps SVG pictures with a PNG fallback (svgBlip)', async () => {
  const m = newMedia(new TextEncoder().encode(chartToSvg(SAMPLE_PIE_CHART, 400, 288)!), 'image/svg+xml', 400, 288);
  const doc = createWriterDocument(S([{ id: newId(), runs: [{ text: 'Chart: ' }, imageRun(m.id, 400, 288)] }]), { media: { [m.id]: m } });
  const bytes = (await exportDocument(doc, 'docx')).bytes;
  const files = unzipSync(bytes);
  const names = Object.keys(files);
  assert.ok(names.some(n => n.endsWith('.svg')) && names.some(n => /media\/image\d+\.png$/.test(n)));
  assert.match(strFromU8(files['word/document.xml']), /asvg:svgBlip/);
  assert.match(strFromU8(files['[Content_Types].xml']), /Extension="svg" ContentType="image\/svg\+xml"/);
  assert.equal(Object.keys(importDocumentFile('x.docx', bytes).doc.media).length >= 1, true);
});

test('floating pictures keep their anchor and position through Word', async () => {
  const m = newMedia(PNG, 'image/png', 120, 80);
  const pid = newId();
  const doc = createWriterDocument(S([{ id: pid, runs: [{ text: 'Anchor paragraph' }] }, P('Next')]), {
    media: { [m.id]: m },
    floats: { f1: { id: 'f1', mediaId: m.id, anchorParagraphId: pid, relativeTo: 'page', x: 300, y: 200, width: 120, height: 80, wrap: 'square' } },
  });
  const back = importDocumentFile('x.docx', (await exportDocument(doc, 'docx')).bytes).doc;
  const floats = Object.values(back.floats);
  assert.equal(floats.length, 1);
  assert.equal(floats[0].anchorParagraphId, back.story.paragraphs[0].id);
  assert.ok(Math.abs(floats[0].x - 300) < 1 && Math.abs(floats[0].y - 200) < 1, `at ${floats[0].x},${floats[0].y}`);
  assert.equal(paragraphText(back.story.paragraphs[0]), 'Anchor paragraph', 'placeholder removed');
});

test('a page graphics layer exports as floating pictures (shapes drawn as one SVG)', async () => {
  const { layerToFloats } = await import('../components/tela/import/documentPages');
  const objs = [
    { id: 'a', kind: 'IMAGE', x: 50, y: 60, w: 120, h: 80, fill: 'none', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1, sourceImageSrc: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}` },
    { id: 'b', kind: 'RECT', x: 100, y: 300, w: 80, h: 40, fill: '#4472c4', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 },
    { id: 'c', kind: 'TEXT', x: 104, y: 310, w: 72, h: 20, fill: '#ffffff', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1, text: 'Plan', fontSize: 14, textAlign: 'center' },
  ] as any[];
  const out = layerToFloats(objs, 'p1');
  assert.equal(out.length, 2);
  assert.equal(out[1].media.mime, 'image/svg+xml');
  assert.match(svgOf(out[1].media.src), />Plan</);
  assert.deepEqual([out[1].float.x, out[1].float.y], [100, 300]);
});

test('table cells edit as their own stories; rows insert as one paragraph op', () => {
  const doc = richDoc();
  const tp = doc.story.paragraphs.find(p => p.table)!;
  const t = tp.table!;
  const cell = t.rows[1].cells[0];
  let next = applyWriterOps(doc, [{ type: 'text', target: { kind: 'cell', tableId: tp.id, rowId: t.rows[1].id, cellId: cell.id }, ops: [{ type: 'insertText', at: { paragraphId: cell.story.paragraphs[0].id, offset: 3 }, text: ' Lovelace' }] }]);
  const tbl = () => next.story.paragraphs.find(p => p.id === tp.id)!.table!;
  assert.equal(paragraphText(tbl().rows[1].cells[0].story.paragraphs[0]), 'Ada Lovelace');
  const pos = cellPos(tbl(), cell.id)!;
  next = applyWriterOps(next, [{ type: 'text', target: { kind: 'body' }, ops: [{ type: 'replaceParagraph', paragraph: { ...tp, table: insertRow(tbl(), pos.row, true) } }] }]);
  assert.equal(tbl().rows.length, 4);
});
