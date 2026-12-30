import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readTiff, shrink, windowInk } from '../services/drawings/tiff';
import { from, fromLoc, fromNasa, fromSmithsonian } from '../services/drawings/archive';
import { parseLaunch } from '../services/build/launch';

// A 203 x 150 drawing packed by another program (libtiff), so the reader is held to someone else's writing of the format.
const G4 = 'SUkqAC4BAAAwGSKHcmu9h7eG9h7eGHt4b2Ht4b2Ht4b2Ht4IyEgb///nBnAyAv2H+3+G/2H+3+G/2H+3+G/2H+3+GH+3+G/2GQy0ftkG4z8NhB/sMED/bT/DYQf7DT/bT/Daf7F/t/hv9P9P//T/T///9P//T/yFHLHLHNZcf/rBGHQIw//9AgX4/p+l6TI4N/8ccWzAZ/8jvBBEdEeh///84//+lwbX+IiIj///////7X////7X/+1///7f7f9/sqWH+03+0G/2mH+03+0G/2mH+03+GEGH+03+DBBv8MJh/kCxDf4hv9h/t/hv9h/t/hv9h/t/hv9h/t/hh/t/hv4j///IZAaWbD28N7D28MPbw3sPbw3sPbw3sPbw3sPbww9vDew9vDew7w4AIAIMAAABAwABAAAAywAAAAEBAwABAAAAlgAAAAIBAwABAAAAAQAAAAMBAwABAAAABAAAAAYBAwABAAAAAQAAABEBBAABAAAACAAAABYBAwABAAAAlgAAABcBBAABAAAAJgEAABoBBQABAAAAxAEAABsBBQABAAAAzAEAABwBAwABAAAAAQAAACgBAwABAAAAAgAAAAAAAACQAQAAAQAAAJABAAABAAAA';
test('a Group 4 scan opens pixel for pixel, and a damaged one never hangs', () => {
  const b = new Uint8Array(Buffer.from(G4, 'base64')), s = readTiff(b); assert.deepEqual([s.w, s.h, s.dpi], [203, 150, 400]);
  let bits = ''; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) bits += s.bits[y * s.stride + (x >> 3)] >> (7 - (x & 7)) & 1; assert.equal(createHash('sha256').update(bits).digest('hex'), '18c35109a18acbc2a507ce525d6fe0c31ee808636f0faa87eb292d0bf43a3db7');
  shrink(s); const a = windowInk(s, 60, 40, 60, 60, 6, 6); assert.ok(a[14] > 240 && a[0] < 200, 'the disc is dark in the middle');
  for (let i = 0; i < 200; i++) { const c = b.slice(); c[8 + (i * 37) % 200] ^= 1 << (i & 7); try { readTiff(c); } catch (e) { assert.ok(e instanceof Error); } } assert.throws(() => readTiff(new Uint8Array(40)), /not a TIFF/);
});
test('Library of Congress records become sheets with their credit, and photographs do not', () => {
  const r = (x: object = {}) => ({ pk: 'al0274.sheet.00002a', title: 'HABS ALA,40-MOULT,1- (sheet 2 of 13) - Lawrence County Courthouse, Moulton, AL', medium: '19 x 24 in. (B size)', call_number: 'HABS ALA,40-MOULT,1-', image: { full: '//evil.example/x.jpg', thumb: 'https://tile.loc.gov/a.jpg' }, ...x }), ok = r({ image: { full: 'https://tile.loc.gov/storage-services/service/pnp/habshaer/al/al0200/al0274/sheet/00002r.jpg', thumb: 'https://tile.loc.gov/t.jpg' } });
  const d = fromLoc(ok)!; assert.equal(d.title, 'Sheet 2 of 13'); assert.equal(d.subject, 'Lawrence County Courthouse, Moulton, AL'); assert.deepEqual(d.paper, [19, 24]); assert.match(d.full!, /\/master\/.*00002a\.tif$/); assert.match(d.credit, /Library of Congress/); assert.equal(d.survey, 'HABS');
  assert.equal(fromLoc(r()), null, 'a picture from anywhere else is refused'); assert.equal(fromLoc({ ...ok, pk: 'al0274.photos.00002p' }), null); assert.equal(fromLoc(null), null);
});
test('only free and cleared NASA reports are shown, and Smithsonian files are grouped by object', () => {
  const r = { id: 19710001, title: 'Wing', distribution: 'PUBLIC', copyright: { determinationType: 'GOV_PUBLIC_USE_PERMITTED' }, exportControl: { isExportControl: 'NO', ear: 'NO', itar: 'NO' }, downloads: [{ links: { pdf: '/api/citations/19710001/downloads/a.pdf' } }] };
  assert.equal(fromNasa(r)!.full, 'https://ntrs.nasa.gov/api/citations/19710001/downloads/a.pdf'); assert.equal(fromNasa({ ...r, exportControl: { ...r.exportControl, itar: 'YES' } }), null); assert.equal(fromNasa({ ...r, copyright: {} }), null);
  const id = '3d_package:01234567-89ab-cdef-0123-456789abcdef', f = (uri: string, x: object) => ({ title: 'Flyer', content: { model_url: id, uri: `https://3d-api.si.edu/${uri}`, ...x } }), s = fromSmithsonian([f('t.jpg', { quality: 'Low' }), f('m.glb', { usage: 'Download3D', file_type: 'glb' }), f('d-draco.glb', { usage: 'Download3D', file_type: 'glb' })]); assert.equal(s.length, 1); assert.match(s[0].model!, /m\.glb$/);
});
test('a drawing sent to Build may only point at the archives', () => {
  assert.equal(from('https://loc.gov.evil.example/x', 'loc.gov'), undefined); assert.equal(from('http://loc.gov/x', 'loc.gov'), undefined); assert.equal(from('javascript:alert(1)', 'loc.gov'), undefined);
  const l = parseLaunch({ room: 'cad', drawing: { name: 'A', full: 'https://tile.loc.gov/a.tif', image: 'https://evil.example/a.jpg', credit: 'c', rights: 'r', pageUrl: 'https://www.loc.gov/x' } })!; assert.equal(l.drawing!.full, 'https://tile.loc.gov/a.tif'); assert.equal(l.drawing!.image, undefined); assert.equal(parseLaunch({ room: 'cad', drawing: { name: 'A', full: 'https://evil.example/a.tif' } })!.drawing, undefined);
});
