import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { listZip } from '../services/museion/zipRead';
import { copyPrism, prismEntry, readPaper, readPrism } from '../services/museion/prism';
import { mergeRefs, readBib, readRefs, toBib, toRis } from '../services/museion/refs';
import { mathText, readTex } from '../services/museion/tex';
import { importHtml } from '../services/text/formats/html';
import { paragraphText } from '../services/text/model';

const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
function zip(files: Record<string, string | Buffer>, o: { zip64?: boolean; poison?: RegExp } = {}): File {
  const body: Buffer[] = [], dir: Buffer[] = []; let at = 0, n = 0;
  for (const [name, v] of Object.entries(files)) { const raw = Buffer.from(v as any), d = o.poison?.test(name) ? Buffer.from('not deflate at all') : deflateRawSync(raw), nm = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const big = Buffer.alloc(o.zip64 ? 28 : 0); if (o.zip64) { big.writeUInt16LE(1, 0); big.writeUInt16LE(24, 2); big.writeBigUInt64LE(BigInt(raw.length), 4); big.writeBigUInt64LE(BigInt(d.length), 12); big.writeBigUInt64LE(BigInt(at), 20); }
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE((46 << 9) | (12 << 5) | 3, 14); c.writeUInt32LE(crc(raw), 16); c.writeUInt32LE(o.zip64 ? 0xffffffff : d.length, 20); c.writeUInt32LE(o.zip64 ? 0xffffffff : raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt16LE(big.length, 30); c.writeUInt32LE(o.zip64 ? 0xffffffff : at, 42); body.push(h, nm, d); dir.push(c, nm, big); at += 30 + nm.length + d.length; n++; }
  const cd = Buffer.concat(dir), tail: Buffer[] = []; if (o.zip64) { const z = Buffer.alloc(56), l = Buffer.alloc(20); z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4); z.writeBigUInt64LE(BigInt(n), 24); z.writeBigUInt64LE(BigInt(n), 32); z.writeBigUInt64LE(BigInt(cd.length), 40); z.writeBigUInt64LE(BigInt(at), 48); l.writeUInt32LE(0x07064b50, 0); l.writeBigUInt64LE(BigInt(at + cd.length), 8); tail.push(z, l); }
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(o.zip64 ? 0xffff : n, 8); e.writeUInt16LE(o.zip64 ? 0xffff : n, 10); e.writeUInt32LE(o.zip64 ? 0xffffffff : cd.length, 12); e.writeUInt32LE(o.zip64 ? 0xffffffff : at, 16); return new File([Buffer.concat([...body, cd, ...tail, e])], 'export.zip');
}
const TEX = String.raw`\documentclass{article}
\usepackage{amsmath}
\newcommand{\R}{\mathbb{R}} \newcommand{\norm}[1]{\lVert #1 \rVert}
\title{Tides in a Small Harbour\thanks{Funded by nobody}}
\author{Ana Garc\'ia\textsuperscript{1} \and J\"urgen M{\"u}ller \and Li Wei}
\begin{document}
\maketitle
\begin{abstract}We measured the tide for 30 days. % secret remark
It rose 1.2\,m.\end{abstract}
\section{Introduction}\label{sec:intro}
Tides matter \cite{doodson1921}. As \citet{pugh2014} show, see Section~\ref{sec:intro} and Figure~\ref{fig:t}. Unknown \cite{ghost}.\footnote{A note about \emph{harbours}.}
Let $x \in \R$ with $\norm{x}^2 \leq 4$ and 50\% of it.
\input{parts/method}
\begin{equation}\label{eq:h} h(t) = A \cos(\omega t + \phi) \end{equation}
\begin{align} a &= \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} \end{align}
\begin{figure}\centering\includegraphics[width=.8\textwidth]{figs/tide}\caption{Height by hour, $n=720$.}\label{fig:t}\end{figure}
\begin{table}\caption{Peaks}\begin{tabular}{lr}\toprule Day & Height (m) \\ \midrule 1 & 1.2 \\ 2 & 1.3 \\ \bottomrule\end{tabular}\end{table}
\begin{itemize}\item First \item Second with \textbf{bold}\end{itemize}
\bibliography{refs}
\end{document}
\section{Never shown}`;
const BIB = String.raw`@string{prs = "Proceedings of the Royal Society A"}
@article{doodson1921, author = {Doodson, Arthur Thomas}, title = {The harmonic development of the tide-generating potential}, journal = prs, volume = 100, number = {704}, pages = {305--329}, year = 1921, doi = {10.1098/rspa.1921.0088}}
@comment{ignore me}
@book{pugh2014, author = "David Pugh and Philip Woodworth", title = {Sea-Level Science}, publisher = {Cambridge University Press}, year = {2014}}
@misc{vaswani, author={Vaswani, Ashish and others}, title={Attention Is All You Need}, eprint={1706.03762}, archivePrefix={arXiv}, year={2017}}`;
const FILES = { 'main.tex': TEX, 'parts/method.tex': '\\subsection{Method} We used a \\texttt{gauge}.', 'refs.bib': BIB, 'figs/tide.png': Buffer.from([137, 80, 78, 71]), 'conversation.json': '[]' };
const under = (d: string, f: Record<string, any>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [`${d}/${k}`, v]));

test('OpenAI archive: only the Prism folder is opened, each project found, talks set apart', async () => {
  // The chats are unreadable on purpose: touching them would throw.
  const f = zip({ 'conversations.json': 'private', 'chat.html': 'private', ...under('Prism/Tides', FILES), 'Prism/Second paper/paper.tex': TEX, '__MACOSX/Prism/x': 'x' }, { poison: /^(conversations|chat)/ }), all = await readPrism(f);
  assert.deepEqual(all.map(p => p.name), ['Second paper', 'Tides']); assert.equal(all[1].files.length, 4); assert.equal(all[1].chats.length, 1);
  assert.equal((await readPrism(zip(under('user-data/Prism/Tides', FILES), { zip64: true })))[0].files.length, 4);
});
test('Other shapes: Overleaf zip, zips inside, one wrapped folder, plain folder, one .tex', async () => {
  const names = async (f: any) => (await readPrism(f)).map(p => [p.name, p.files.length]); const inner = Buffer.from(await zip(FILES).arrayBuffer());
  assert.deepEqual(await names(zip(FILES)), [['export', 4]]); assert.deepEqual(await names(zip({ 'Prism/Tides.zip': inner, 'conversations.json': '[]' })), [['Tides', 4]]); assert.deepEqual(await names(zip({ 'Tides/Tides.zip': inner, 'Prism/Tides/Tides.zip': inner })), [['Tides', 4]]);
  assert.deepEqual(await names(zip({ 'Prism.zip': Buffer.from(await zip(under('Tides', FILES)).arrayBuffer()), 'chat.html': '' })), [['Tides', 4]]); assert.deepEqual(await names(zip(under('My paper', FILES))), [['My paper', 4]]);
  const w = (p: string, t: string) => Object.assign(new File([t], p.split('/').pop()!), {}) as any, folder = Object.entries({ 'Tides/main.tex': TEX, 'Tides/refs.bib': BIB }).map(([k, v]) => { const f = w(k, v); Object.defineProperty(f, 'webkitRelativePath', { value: k }); return f; }); assert.deepEqual(await names(folder), [['Tides', 2]]); assert.deepEqual(await names(w('alone.tex', TEX)), [['alone', 1]]);
});
test('Bad files say what is wrong', async () => {
  await assert.rejects(readPrism(zip({ 'conversations.json': '[]', 'user.json': '{}' })), /no Prism folder/); await assert.rejects(readPrism(zip({ 'a.txt': 'x' })), /no LaTeX/); await assert.rejects(readPrism(new File(['hello'], 'x.zip')), /Choose the zip/);
  const whole = await zip(FILES).arrayBuffer(); await assert.rejects(readPrism(new File([whole.slice(0, 900)], 'x.zip')), /not a complete zip/);
  const evil = await listZip(zip({ '../../etc/passwd': 'x', '/abs/y': 'y' })); assert.deepEqual(evil.map(f => f.path), ['etc/passwd', 'abs/y']);
  // Says 3 bytes, unpacks to far more.
  const bomb = Buffer.from(await zip({ 'main.tex': 'a'.repeat(100000) }).arrayBuffer()), i = bomb.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); bomb.writeUInt32LE(3, i + 24); const [b] = await listZip(new File([bomb], 'b.zip')); await assert.rejects(b.open(), /damaged/);
});
test('The paper reads as a real document', async () => {
  const [p] = await readPrism(zip(FILES)), r = (await readPaper(p, async () => 'data:image/png;base64,iVBORw0KGgo='))!; assert.equal(r.main, 'main.tex'); assert.equal(r.title, 'Tides in a Small Harbour'); assert.deepEqual(r.authors, ['Ana García', 'Jürgen Müller', 'Li Wei']);
  assert.equal(r.abstract, 'We measured the tide for 30 days. It rose 1.2 m.'); assert.deepEqual(r.missing, ['ghost']); assert.deepEqual(r.blank, []); assert.deepEqual(r.pictures, ['figs/tide']); const h = r.html;
  for (const s of ['<h2>1 Introduction</h2>', '(Doodson, 1921)', 'Pugh and Woodworth (2014)', 'Section\u00a01', 'Figure\u00a01', '<h3>1.1 Method</h3>', '<code>gauge</code>', 'ℝ', '<sup>2</sup> ≤ 4', '50%', 'cos(<i>ω', '(1)', 'pmatrix', '<b>Figure 1.</b> Height by hour', '<b>Table 1.</b> Peaks', '<th>Height (m)</th>', '<li>Second with <b>bold</b></li>', '<h2>References</h2>', '100(704), 305–329']) assert.ok(h.includes(s), `missing: ${s}\n${h}`);
  assert.ok(!/secret|Never shown|\\(?!begin|end|\\)/.test(h.replace(/<pre>[\s\S]*?<\/pre>/g, '')), h); const doc = importHtml(h, {}).doc, t = doc.story.paragraphs.map(paragraphText).join('\n'); assert.ok(t.includes('Tides in a Small Harbour')); assert.ok(t.includes('1. A note about harbours.')); assert.equal(Object.keys(doc.media).length, 1); assert.ok(doc.story.paragraphs.some(x => x.table));
});
test('No .bib: the finished .bbl list is used; script in a paper stays text', async () => {
  const [p] = await readPrism(zip({ 'main.tex': '\\documentclass{article}\\begin{document}Hi <script>alert(1)</script>\\bibliography{x}\\end{document}', 'main.bbl': '\\begin{thebibliography}{1}\\bibitem{a} A. Smith. Old work. 1990.\\end{thebibliography}' })), r = (await readPaper(p))!; assert.match(r.html, /<h2>References<\/h2><p>A\. Smith\. Old work\. 1990\.<\/p>/); assert.ok(!r.html.includes('<script'));
});
test('Maths becomes text only when text is honest', () => {
  assert.equal(mathText('E = mc^2'), 'E = mc<sup>2</sup>'); assert.equal(mathText('\\frac{a+b}{2}'), '(a+b)/2'); assert.equal(mathText('\\sqrt{x}'), '√x'); assert.equal(mathText('\\mathbb{R}^n'), 'ℝ<sup>n</sup>'); for (const s of ['\\begin{matrix}1&2\\end{matrix}', '\\underbrace{x}_{y}', '\\mystery{x}']) assert.equal(mathText(s), null);
});
test('Shortcuts that call themselves, and unclosed braces, still end', () => { const t = Date.now(); for (const s of ['\\def\\a{\\a\\a}\\begin{document}\\a\\end{document}', '\\begin{document}\\textbf{never closed $x', '\\begin{document}\\begin{itemize}\\item a', `\\begin{document}${'{'.repeat(3000)}`]) readTex('m.tex', new Map([['m.tex', s]]), []); assert.ok(Date.now() - t < 5000); });
test('References: BibTeX, RIS, merging and round trips', () => {
  const r = readBib(BIB); assert.equal(r.length, 3); assert.equal(r[0].journal, 'Proceedings of the Royal Society A'); assert.equal(r[0].pages, '305–329'); assert.deepEqual(r[1].authors, ['Pugh, David', 'Woodworth, Philip']); assert.equal(r[2].arxivId, '1706.03762'); assert.equal(r[2].type, 'PREPRINT');
  assert.deepEqual(readRefs(toBib(r)).map(x => [x.key, x.title, x.authors, x.year]), r.map(x => [x.key, x.title, x.authors, x.year])); assert.deepEqual(readRefs(toRis(r)).map(x => [x.key, x.title, x.authors, x.year, x.doi]), r.map(x => [x.key, x.title, x.authors, x.year, x.doi]));
  const m = mergeRefs(r, [{ ...r[0], key: 'other' }, { key: 'pugh2014', type: 'BOOK', title: 'A different book altogether', authors: [] }]); assert.equal(m.known, 1); assert.equal(m.added[0].key, 'pugh2014a');
});
test('Copying keeps folders, fingerprints and authors, and reports what failed', async () => {
  const [p] = await readPrism(zip(under('Prism/Tides', FILES))), put: string[] = [], dirs: string[] = [], shelf = { room: async () => 1e9, folder: async (n: string, x: string | null) => { dirs.push(n); return `${x ?? ''}/${n}`; }, put: async (f: File, x: string) => { if (f.name === 'refs.bib') throw new Error('no luck'); put.push(`${x}/${f.name}`); } }, hash = async (b: ArrayBuffer) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex'), o = { signal: new AbortController().signal, hash };
  const r = await copyPrism(p, { title: 'Tides', authors: ['Ana García'] }, shelf, o); assert.deepEqual(dirs.sort(), ['Tides (from Prism)', 'figs', 'parts']); assert.ok(put.includes('/Tides (from Prism)/figs/tide.png')); assert.ok(!put.some(x => /conversation/.test(x))); assert.deepEqual(r.missed, [{ path: 'refs.bib', why: 'no luck' }]); assert.match(r.seal, /^[0-9a-f]{64}$/); assert.match(prismEntry(r.manifest, r.seal, 1), /Ana García[\s\S]*3 files[\s\S]*1 that could not/);
  assert.equal((await copyPrism(p, { title: 'T', authors: [] }, { ...shelf, put: async () => {} }, { ...o, chats: true })).manifest.files.length, 5); await assert.rejects(copyPrism(p, { title: 'T', authors: [] }, { ...shelf, room: async () => 3 }, o), /Drive has 3 bytes free/);
});
