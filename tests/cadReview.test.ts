import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Blob } from 'node:buffer';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { newDrawing, addEntities, wallsFrom } from '../services/cad/draft';
import { addLevel, withUids } from '../services/cad/levels';
import { bimTo3D } from '../services/cad/bim3d';
import { bestScale, drawSheets, pagesToPdf, pageToSvg, scaleLabel, type SheetInfo } from '../services/cad/sheets';
import { readXml } from '../services/cad/xml';
import { readBcf, writeBcf, type Issue } from '../services/cad/bcf';
import { checkIds, readIds } from '../services/cad/ids';
import { compareDrawings, compareModels } from '../services/cad/compare';
import { openCloud, sliceCloud, surveyCloud } from '../services/cad/cloud';
const near = (a: number, b: number, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const box = (w = 8000, d = 6000) => withUids(addEntities(newDrawing('House.dxf'), wallsFrom([[0, 0], [w, 0], [w, d], [0, d]], 200, 2700, 'A-WALL', 1, true)));
const info: SheetInfo = { paper: 'archD', ratio: 48, project: 'Maple House & Barn', address: '12 Maple St', title: 'Plan', drawnBy: 'A. Reader', date: '2026-12-29', number: 'A-101', north: 0, revisions: [{ mark: 'A', date: '2026-12-29', note: 'First issue' }] };

test('sheets are true to scale, one for each floor, and say what they were traced from', async () => {
  const u: any = { id: 's', name: 'x', px: [10, 10], at: [0, 0], perPx: 1, turn: 0, opacity: 1, visible: true, scaled: true, credit: 'Library of Congress, HABS PA-1', rights: '', pageUrl: '' };
  const m = { ...addLevel(box(), true).model, underlays: [u, { ...u, id: 't', credit: 'mine', own: true }] }, pages = drawSheets(m, info); assert.equal(pages.length, 2);
  const wall = pages[0].marks.filter(k => k.t === 'line' && k.w === 0.5).flatMap(k => (k as any).pts as number[][]); near(Math.max(...wall.map(p => p[0])) - Math.min(...wall.map(p => p[0])), 8200 / 48, 0.01);
  const words = (i: number) => pages[i].marks.filter(k => k.t === 'text').map(k => (k as any).text).join(' '); assert.match(words(0), /Library of Congress/); assert.ok(!words(0).includes('mine')); assert.match(words(1), /A-102/); assert.match(words(0), /1\/4/);
  assert.ok(pages[0].fits); const huge = drawSheets(box(90000, 60000), info)[0]; assert.equal(huge.fits, false); assert.ok(drawSheets(box(90000, 60000), { ...info, ratio: huge.suggest })[0].fits); assert.equal(bestScale(box(90000, 60000), 'archD'), huge.suggest); assert.match(scaleLabel(100, false), /1:100/);
  for (const p of pages) for (const k of p.marks) for (const q of k.t === 'text' ? [k.at] : k.pts) assert.ok(q[0] >= 0 && q[0] <= p.w && q[1] >= 0 && q[1] <= p.h);
  readXml(pageToSvg(pages[0])); const pdf = await PDFDocument.load(await pagesToPdf(drawSheets(m, { ...info, project: 'Дом 日本 House' }), 'x')); assert.equal(pdf.getPageCount(), 2); near(pdf.getPage(0).getWidth(), 36 * 72, 0.01); near(pdf.getPage(0).getHeight(), 24 * 72, 0.01);
});
test('issues go out as BCF 2.1 and come back whole', () => {
  const i: Issue = { id: '3f1c0e9a-0000-4000-8000-000000000001', title: 'Beam < duct & pipe', text: 'Lower the duct', status: 'Open', kind: 'Clash', by: 'Ana', at: '2026-12-29T10:00:00.000Z', parts: ['0abcdefghijklmnopqrstu'], replies: [{ id: 'r1', by: 'Bo', at: '2026-12-29T11:00:00.000Z', text: 'Done "today"' }], camera: { eye: [1, 2, 3], dir: [0, 1, 0], up: [0, 0, 1], fov: 60 } };
  const z = writeBcf([i, { ...i, id: 'two', status: 'Closed', parts: [], camera: undefined, replies: [], text: '' }], 'House'), back = readBcf(z); assert.deepEqual(back[0], i); assert.equal(back[1].status, 'Closed');
  const f = unzipSync(z); assert.match(strFromU8(f['bcf.version']), /VersionId="2.1"/); assert.ok(f[`${i.id}/viewpoint.bcfv`]);
  assert.throws(() => readBcf(zipSync({ 'a.txt': strToU8('x') })), /no issues/);
});
test('the XML reader takes real files and refuses broken ones', () => {
  const x = readXml('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY e "boom">]><b:a q="1 &amp; 2"><!-- c --><b:k/>&e;<![CDATA[<raw>]]>&#65;</b:a>'); assert.equal(x.name, 'a'); assert.equal(x.attrs.q, '1 & 2'); assert.equal(x.text, '&e;<raw>A');
  for (const bad of ['', 'hello', '<a>', '<a></b>', '<a/><', '<a b=c/>']) assert.throws(() => readXml(bad), undefined, bad);
});
const ids = (body: string, occurs = 'minOccurs="1" maxOccurs="unbounded"', on = '<ids:entity><ids:name><ids:simpleValue>IFCWALL</ids:simpleValue></ids:name></ids:entity>') => `<?xml version="1.0"?><ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema"><ids:info><ids:title>Client rules</ids:title></ids:info><ids:specifications><ids:specification name="Walls" ifcVersion="IFC4"><ids:applicability ${occurs}>${on}</ids:applicability><ids:requirements>${body}</ids:requirements></ids:specification></ids:specifications></ids:ids>`;
test('IDS rules: pass, fail, and never claim a pass for what was not checked', () => {
  const m = bimTo3D(box()), set = Object.keys(m.elements.find(e => e.cls === 'IfcWall')!.props)[0], prop = Object.keys(m.elements.find(e => e.cls === 'IfcWall')!.props[set])[0];
  const p = (s: string, n: string, v = '') => `<ids:property cardinality="required"><ids:propertySet><ids:simpleValue>${s}</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>${n}</ids:simpleValue></ids:baseName>${v}</ids:property>`, run = (x: string) => checkIds(m, readIds(x).specs)[0];
  assert.equal(run(ids(p(set, prop))).verdict, 'pass'); assert.equal(run(ids(p(set, prop))).applies, 4); const f = run(ids(p('Pset_WallCommon', 'NoSuchThing'))); assert.equal(f.verdict, 'fail'); assert.equal(f.fails.length, 4);
  assert.equal(run(ids('<ids:material/>')).verdict, 'not checked'); assert.equal(run(ids(p(set, prop), 'minOccurs="0" maxOccurs="0"')).verdict, 'fail'); assert.equal(run(ids('', 'minOccurs="0" maxOccurs="unbounded"', '<ids:classification/>')).verdict, 'not checked');
  assert.equal(run(ids('<ids:attribute><ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name><ids:value><xs:restriction base="xs:string"><xs:pattern value="Wall [0-9]+"/></xs:restriction></ids:value></ids:attribute>')).verdict, 'pass');
  assert.equal(run(ids('<ids:attribute><ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name><ids:value><xs:restriction base="xs:string"><xs:pattern value="(a+)+"/></xs:restriction></ids:value></ids:attribute>')).verdict, 'not checked');
  assert.equal(run(ids('', undefined, '<ids:entity><ids:name><ids:simpleValue>IFCPUMP</ids:simpleValue></ids:name></ids:entity>')).verdict, 'fail'); assert.throws(() => readIds('<a/>'), /not an IDS/);
});
test('version compare finds what was added, removed and changed', () => {
  const l = (a: number[], b: number[], layer = '0'): any => ({ type: 'line', layer, a: [...a, 0], b: [...b, 0] }), old = addEntities(newDrawing(), [l([0, 0], [10, 0]), l([0, 5], [10, 5]), l([1, 1], [2, 2])]), now = addEntities(newDrawing(), [l([10, 0], [0, 0], 'X'), l([0, 6], [10, 6]), l([1, 1], [2, 2])]);
  const c = compareDrawings(now, old); assert.deepEqual(c.added, [1]); assert.equal(c.removed.length, 1); assert.equal(c.same, 2);
  const a = box(), b = { ...a, entities: [{ ...(a.entities[0] as any), height: 3000 }, ...a.entities.slice(2)] }, m = compareModels(bimTo3D(b), bimTo3D(a)); assert.ok(m.removed.some(e => e.cls === 'IfcWall')); assert.ok(m.changed.some(x => x.element.cls === 'IfcWall' && x.what.includes('size'))); assert.equal(compareModels(bimTo3D(a), bimTo3D(a)).changed.length, 0);
});
test('a scan is cut at a height and lands at true size, whichever file it came in', async () => {
  // Four walls of a 6 x 4 m room and a dense floor.
  const pts: number[][] = []; for (let i = 0; i <= 600; i++) for (let z = 0; z <= 25; z++) pts.push([500 + i / 100, 200, 10 + z / 10], [500 + i / 100, 204, 10 + z / 10]); for (let i = 0; i <= 400; i++) for (let z = 0; z <= 25; z++) pts.push([500, 200 + i / 100, 10 + z / 10], [506, 200 + i / 100, 10 + z / 10]); for (let i = 0; i < 300; i++) for (let j = 0; j < 200; j++) pts.push([500 + i / 50, 200 + j / 50, 10]);
  const las = new DataView(new ArrayBuffer(227 + pts.length * 20)); 'LASF'.split('').forEach((c, i) => las.setUint8(i, c.charCodeAt(0))); las.setUint8(24, 1); las.setUint8(25, 2); las.setUint32(96, 227, true); las.setUint16(105, 20, true); las.setUint32(107, pts.length, true); [0.001, 0.001, 0.001, 500, 200, 0].forEach((v, i) => las.setFloat64(131 + i * 8, v, true)); pts.forEach((p, i) => [p[0] - 500, p[1] - 200, p[2]].forEach((v, k) => las.setInt32(227 + i * 20 + k * 4, Math.round(v * 1000), true)));
  const bin = new DataView(new ArrayBuffer(pts.length * 13)); pts.forEach((p, i) => p.forEach((v, k) => bin.setFloat32(i * 13 + 1 + k * 4, v, true)));
  const files: Array<[string, any]> = [['r.las', new Blob([las.buffer])], ['r.xyz', new Blob([pts.map(p => p.join(' ')).join('\n')])], ['r.ply', new Blob([`ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\nproperty uchar q\nproperty float x\nproperty float y\nproperty float z\nend_header\n`, bin.buffer])]];
  for (const [name, f] of files) {
    const c = await openCloud(f, name), s = await surveyCloud(c); assert.equal(s.points, pts.length, name); near(s.min[0], 500, 1e-3); near(s.max[1], 204, 1e-3); near(s.floor, 10, 0.02);
    const cut = await sliceCloud(c, s, 11.2, 0.05, undefined, 1000), cols: number[] = []; for (let i = 0; i < cut.ink.length; i++) if (cut.ink[i]) cols.push(i % cut.w); near((Math.max(...cols) - Math.min(...cols)) * cut.per, 6, 0.02); assert.equal(cut.ink[Math.floor(cut.h / 2) * cut.w + Math.floor(cut.w / 2)], 0);
    await assert.rejects(sliceCloud(c, s, 50, 0.1), /no points/);
  }
  las.setUint8(104, 0x81); await assert.rejects(openCloud(new Blob([las.buffer]) as any, 'a.las'), /how it was compressed/);
});
test('compressed LAZ scans give the same points as LAS, in the older and the layered form', async () => {
  const { openAsBlob } = await import('node:fs'); // written by laspy: several returns, times, colours and an extra field
  for (const f of ['f3', 'f7']) { const get = async (e: string) => { const out: number[] = []; await (await openCloud(await openAsBlob(`tests/fixtures/scans/${f}.${e}`) as any, `${f}.${e}`)).run((x, y, z) => out.push(x, y, z)); return out; }, a = await get('las'), b = await get('laz'); assert.equal(a.length, 780); assert.deepEqual(b, a, f); }
  const cut = (await openAsBlob('tests/fixtures/scans/f3.laz')).slice(0, 2500); await assert.rejects(async () => (await openCloud(cut as any, 'f3.laz')).run(() => {}), /damaged/);
});
/** An E57 file with one scan: a scaled whole number, a single and a double, over many packets that split values. */
function e57(points: number[][], round: boolean) {
  const n = points.length, bits = 23, step = 0.0001, streams = [new Uint8Array(Math.ceil(n * bits / 8)), new Uint8Array(n * 4), new Uint8Array(n * 8), new Uint8Array(Math.ceil(n / 4))], f = new DataView(streams[1].buffer), d = new DataView(streams[2].buffer);
  points.forEach((p, i) => { let v = Math.round(p[0] / step) + 4_000_000; for (let k = 0; k < bits; k++, v = Math.floor(v / 2)) if (v & 1) streams[0][(i * bits + k) >> 3] |= 1 << ((i * bits + k) & 7); f.setFloat32(i * 4, p[1], true); d.setFloat64(i * 8, p[2], true); if (i % 10 === 9) streams[3][i >> 2] |= 2 << ((i & 3) * 2); });
  const packets: number[][] = [], at = [0, 0, 0, 0], take = [37, 41, 83, 5]; while (at.some((o, i) => o < streams[i].length)) { const part = streams.map((s, i) => { const c = s.slice(at[i], at[i] + take[i]); at[i] += take[i]; return c; }), long = 14 + part.reduce((s, c) => s + c.length, 0), pad = (4 - long % 4) % 4; packets.push([1, 0, (long + pad - 1) & 255, (long + pad - 1) >> 8, 4, 0, ...part.flatMap(c => [c.length & 255, c.length >> 8]), ...part.flatMap(c => [...c]), ...new Array(pad).fill(0)]); }
  packets.splice(2, 0, [0, 0, 15, 0, ...new Array(12).fill(0)]); // an index packet to step over
  const data = packets.flat(), names = round ? ['sphericalAzimuth', 'sphericalRange', 'sphericalElevation', 'sphericalInvalidState'] : ['cartesianX', 'cartesianY', 'cartesianZ', 'cartesianInvalidState'], page = 1024, body = 1020, real = (l: number) => Math.floor(l / body) * page + l % body, xmlAt = 48 + 32 + data.length;
  const xml = `<?xml version="1.0"?><!-- a scan --><e57Root type="Structure"><guid type="String"><![CDATA[{a<b>}]]></guid><data3D type="Vector"><vectorChild type="Structure"><pose type="Structure"><rotation type="Structure"><w type="Float">0.7071067811865476</w><x type="Float"/><y type="Float"/><z type="Float">0.7071067811865476</z></rotation><translation type="Structure"><x type="Float">1e2</x><y type="Float">200</y></translation></pose><points type="CompressedVector" fileOffset="${real(48)}" recordCount="${n}"><prototype type="Structure"><${names[0]} type="ScaledInteger" minimum="-4000000" maximum="4000000" scale="${step}"/><${names[1]} type="Float" precision="single"/><${names[2]} type="Float"/><${names[3]} type="Integer" minimum="0" maximum="2"/></prototype><codecs type="Vector"/></points></vectorChild></data3D></e57Root>`, x = new TextEncoder().encode(xml), flat = new Uint8Array(xmlAt + x.length), v = new DataView(flat.buffer), pages = Math.ceil(flat.length / body), file = new Uint8Array(pages * page).fill(0xee);
  flat.set(new TextEncoder().encode('ASTM-E57')); [pages * page, real(xmlAt), x.length, page].forEach((q, i) => v.setBigUint64(16 + i * 8, BigInt(q), true)); flat[48] = 1; v.setBigUint64(56, BigInt(32 + data.length), true); v.setBigUint64(64, BigInt(real(80)), true); flat.set(data, 80); flat.set(x, xmlAt); for (let p = 0; p < pages; p++) file.set(flat.subarray(p * body, (p + 1) * body), p * page); return new Blob([file]);
}
test('E57 scans: packed fields, empty points, round coordinates, and the scanner’s own turn and place', async () => {
  const pts = Array.from({ length: 900 }, (_, i) => [Math.round((i * 0.37 % 12 - 3) * 1e4) / 1e4, Math.fround(1 + i * 0.011 % 4), i * 0.0031 - 0.7]), read = async (b: Blob) => { const out: number[][] = []; await (await openCloud(b as any, 'a.e57')).run((x, y, z) => out.push([x, y, z])); return out; }, keep = pts.filter((_, i) => i % 10 !== 9);
  const flat = await read(e57(pts, false)); assert.equal(flat.length, 810); flat.forEach((p, i) => { near(p[0], 100 - keep[i][1], 1e-6); near(p[1], 200 + keep[i][0], 1e-6); near(p[2], keep[i][2], 1e-9); });
  const ball = await read(e57(pts, true)); ball.forEach((p, i) => { const [az, r, el] = keep[i], x = r * Math.cos(el) * Math.cos(az), y = r * Math.cos(el) * Math.sin(az); near(p[0], 100 - y, 1e-6); near(p[1], 200 + x, 1e-6); near(p[2], r * Math.sin(el), 1e-6); });
  await assert.rejects(async () => (await openCloud(e57(pts, false).slice(0, 5000) as any, 'a.e57')).run(() => {}), /damaged/);
});
