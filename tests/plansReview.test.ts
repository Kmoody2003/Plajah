import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { exampleSheets } from '../services/plans/example';
import { crossCheck } from '../services/plans/crossCheck';
import { strokesFrom, wordsFrom } from '../services/plans/pdf';
import { identify } from '../services/plans/readSheet';
import { climateFrom, clashIssues, modelClashes, review, siteFrom } from '../services/plans/review';
import { build, placeBack } from '../services/plans/plans.worker';
import { emptyModel } from '../services/cad/model';

const all = exampleSheets();
test('the same set, written to a real PDF and read back, gives the same findings', async () => {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica); for (const s of all) { const p = pdf.addPage(s.paper), H = s.paper[1]; for (const [a, b, c, d, w] of s.strokes ?? []) p.drawLine({ start: { x: a, y: H - b }, end: { x: c, y: H - d }, thickness: w }); for (const w of s.words) { const h = w.turn ? w.w : w.h; p.drawText(w.t, w.turn ? { x: w.x + h, y: H - w.y - w.h, size: h / 0.72, font, rotate: degrees(90) } : { x: w.x, y: H - w.y - h, size: h / 0.72, font }); } }
  const js: any = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await js.getDocument({ data: await pdf.save(), verbosity: 0 }).promise, back = []; for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i), v = pg.getViewport({ scale: 1 }), words = wordsFrom((await pg.getTextContent()).items, v.transform), strokes = strokesFrom(await pg.getOperatorList(), js.OPS, v.transform); back.push(identify(words, [v.width, v.height], { file: all[i - 1].file, page: all[i - 1].page, id: all[i - 1].id, how: 'file', strokes })); }
  assert.deepEqual(back.map(s => s.number), all.map(s => s.number)); assert.ok(Math.abs(back[2].strokes!.length - all[2].strokes!.length) < 5); const names = (l: typeof all) => crossCheck(l).filter(i => i.level !== 'ok').map(i => i.title).sort(); assert.deepEqual(names(back), names(all));
});
test('weather and heights come from the sheets, and a guess is marked as one', () => { const c = climateFrom(all); assert.ok(Math.abs(c.snow.value - 25 * 0.04788) < 0.001); assert.ok(typeof c.snow.from === 'object' && c.snow.from.box); assert.ok(Math.abs(c.wind.value - 115 * 0.44704) < 0.01); assert.equal(c.rain.from, 'assumed'); assert.equal(climateFrom(all, { rain: 100 }).rain.from, 'given'); const s = siteFrom(all, []); assert.equal(s.from, 'C-101'); assert.ok(s.site!.points.length >= 11, `${s.site!.points.length}`); });
test('two models are checked against each other', async () => {
  const box = (id: string, cls: string, [x, y, z]: number[], [w, d, h]: number[]) => { const p: number[] = []; for (const c of [0, 1]) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) p.push(x + a * w, y + b * d, z + c * h); return { mesh: { id, name: id, positions: new Float32Array(p), indices: new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]) }, el: { id, cls, name: id, meshIds: [id], props: {} } }; }, model = (l: ReturnType<typeof box>[]) => { const m = emptyModel('t', 'ifc', 't'); m.units = 'mm'; m.meshes = l.map(b => b.mesh); m.elements = l.map(b => b.el); return m; };
  const hits = await modelClashes([{ file: 'Structure.ifc', trade: 'structure', model: model([box('Beam B1', 'IfcBeam', [0, 0, 2500], [6000, 200, 300]), box('Column', 'IfcColumn', [9000, 0, 0], [300, 300, 3000])]) }, { file: 'Ducts.ifc', trade: 'mechanical', model: model([box('Main duct', 'IfcDuctSegment', [2000, -1000, 2600], [400, 3000, 250]), box('Clear duct', 'IfcDuctSegment', [4000, -1000, 2000], [400, 3000, 250])]) }]); assert.equal(hits.length, 1); const [i] = clashIssues(hits); assert.equal(i.level, 'stop'); assert.match(i.title, /1 place where a (beam and a duct|duct and a beam)/);
});
test('walls that moved on another trade’s plan are pointed at on the right sheet', async () => {
  const e = all.find(s => s.number === 'E-101')!, x = 420 + 14 * 18, moved = { ...e, strokes: e.strokes!.map(s => (Math.abs(s[0] - x) < 5 && Math.abs(s[2] - x) < 5 && s[1] < 1181 && s[3] < 1181 ? [s[0] + 36, s[1], s[2] + 36, s[3], s[4]] : s) as any) }, set = [...all.filter(s => s !== e && s.number !== 'S-101'), moved], [same, off] = await Promise.all([build(all, {}), build(set, {})]);
  assert.deepEqual(same.drift.map(d => d.title), []); assert.ok(off.drift.some(d => d.title === 'A wall on E-101 is somewhere else on A-101'), JSON.stringify(off.drift.map(d => d.title))); const w = off.drift.find(d => /on E-101 is/.test(d.title))!.where[0]; assert.equal(w.sheet, moved.id); assert.ok(Math.abs(w.box![0] + w.box![2] / 2 - x - 36) < 12, `${w.box}`);
  const full = review(all, { model: same.built!.model, built: { from: placeBack(same.place) }, drift: same.drift }); for (const i of full.filter(i => i.topic === 'access')) { const b = i.where[0].box!; assert.ok(b[0] > 380 && b[0] < 1100 && b[1] > 700 && b[1] < 1210, `${i.title} ${b}`); }
});
