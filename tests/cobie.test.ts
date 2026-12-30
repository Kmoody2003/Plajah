import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { newDrawing, addEntities } from '../services/cad/draft';
import { addOpening } from '../services/cad/walls';
import { ensureBlockAndLayer, itemById, defaultParams, makeBlock } from '../services/cad/library';
import { addLevel, withUids } from '../services/cad/levels';
import { cobieSheets, emptyHandover, gather, missing, readHandover } from '../services/cad/cobie';
import { column, writeXlsx } from '../services/cad/xlsx';
import { writeIfc } from '../services/cad/ifcWrite';

const wall = (a: number[], b: number[]) => ({ type: 'wall' as const, layer: 'A-WALL', a: [a[0], a[1], 0] as [number, number, number], b: [b[0], b[1], 0] as [number, number, number], thickness: 100, height: 2700, openings: [], unitsPerMm: 1 });
export const plan = () => {
  let m = addEntities(newDrawing('Clinic.dxf', 'mm'), [wall([0, 0], [8000, 0]), wall([8000, 0], [8000, 4000]), wall([8000, 4000], [0, 4000]), wall([0, 4000], [0, 0]), wall([4000, 0], [4000, 4000])] as never);
  const put = (i: number, item: string, at: [number, number]) => { const it = itemById(item)!, p = defaultParams(it), e = addOpening(m.entities[i] as never, at, { kind: it.category === 'Doors' ? 'door' : 'window', width: 900, item, params: p } as never)!; m = { ...m, entities: m.entities.map((x, j) => (j === i ? e : x)) }; };
  put(4, 'door-single', [4000, 1000]); put(0, 'window-fixed', [1500, 0]);
  const it = itemById('wc')!, b = makeBlock(it, defaultParams(it), 'mm'); m = ensureBlockAndLayer(m, b, it.layer); return addEntities(m, [{ type: 'insert', layer: it.layer, block: b.name, at: [1500, 2000, 0], scale: [1, 1, 1], rotation: 0 }] as never);
};
const rows = (m: ReturnType<typeof plan>, name: string, h = emptyHandover(m)) => { const s = cobieSheets(m, h, new Date('2026-01-02T03:04:05Z')).find(x => x.name === name)!; return s.rows.map(r => Object.fromEntries(s.head.map((k, i) => [k, r[i]]))); };
test('COBie: rooms, doors, windows and fittings land in the right room with the ids the IFC file uses', () => {
  const m = plan(), space = rows(m, 'Space'), part = rows(m, 'Component'), ifc = writeIfc(m); assert.equal(space.length, 2); assert.equal(space[0].NetArea, +(3.9 * 3.9).toFixed(2)); assert.equal(space[0].UsableHeight, 2700);
  const door = part.find(p => p.Description === 'Door')!, win = part.find(p => p.Description === 'Window')!; assert.equal(String(door.Space).split(',').length, 2, 'a door joins two rooms'); assert.equal(String(win.Space).split(',').length, 1);
  for (const r of [door, win, ...space]) assert.ok(ifc.includes(String(r.ExtIdentifier)), `${r.Name} is not in the IFC file`); assert.equal(part.length, 3); assert.ok(part.some(p => p.ExtObject === 'Library item' && p.Space !== 'n/a'));
  assert.deepEqual(rows(m, 'Type').map(t => t.Manufacturer), ['n/a', 'n/a', 'n/a']); assert.equal(rows(m, 'System').length, 3);
});
test('COBie: every name is used once, every link points at a row, and all 18 sheets are there', () => {
  let m = plan(); m = { ...m, entities: [...m.entities] }; const up = withUids(addLevel(m, true).model), all = cobieSheets(up, emptyHandover(up)); assert.equal(all.length, 18); const get = (n: string) => rows(up, n); assert.equal(new Set(get('Component').map(c => c.ExtIdentifier)).size, get('Component').length); const twin = { ...m, entities: [...m.entities, { ...(m.entities[4] as any), uid: undefined }] }, ids = withUids(twin).entities.flatMap(e => (e.type === 'wall' ? e.openings.map(o => o.id) : [])); assert.equal(ids.length, 3); assert.equal(new Set(ids).size, 3, 'a copied door gets an id of its own'); assert.equal(get('Floor').length, 2);
  for (const n of ['Floor', 'Space', 'Type', 'Component', 'System']) { const l = get(n).map(r => String(r.Name).toLowerCase()); assert.equal(new Set(l).size, l.length, n); } const has = (n: string) => new Set(get(n).map(r => r.Name)), floors = has('Floor'), spaces = has('Space'), types = has('Type'), parts = has('Component');
  for (const s of get('Space')) assert.ok(floors.has(s.FloorName)); for (const c of get('Component')) { assert.ok(types.has(c.TypeName)); if (c.Space !== 'n/a') for (const s of String(c.Space).split(',')) assert.ok(spaces.has(s), s); } for (const s of get('System')) for (const c of String(s.ComponentNames).split(',')) assert.ok(parts.has(c), c); for (const a of get('Attribute')) assert.ok(parts.has(a.RowName));
});
test('COBie: blanks are named, details are kept, and a damaged save is ignored', () => {
  const m = plan(), h = emptyHandover(m); assert.ok(missing(m, h).some(x => /email/.test(x))); assert.ok(missing(m, h).some(x => /Maker and model for 3 of 3/.test(x))); const k = gather(m).types[0].key; h.types[k] = { maker: 'Acme & Co', model: 'X<1>', warranty: 2 }; h.email = 'a@b.org'; h.company = 'B';
  const t = rows(m, 'Type', h)[0]; assert.equal(t.Manufacturer, 'Acme & Co'); assert.equal(t.WarrantyDurationParts, 2); assert.equal(t.WarrantyDurationUnit, 'year'); assert.equal(rows(m, 'Contact', h)[0].CreatedBy, 'a@b.org'); assert.deepEqual(readHandover({ ...m, meta: { ...m.meta, handover: JSON.stringify(h) } }), h); assert.equal(readHandover({ ...m, meta: { ...m.meta, handover: '{oops' } }).facility, 'Clinic'); assert.equal(readHandover({ ...m, meta: { ...m.meta, handover: '{"facility":7}' } }).facility, 'Clinic');
  const f = unzipSync(writeXlsx(cobieSheets(m, h))), type = strFromU8(f['xl/worksheets/sheet6.xml']); assert.match(type, /Acme &amp; Co/); assert.match(type, /X&lt;1&gt;/); assert.equal(column(0), 'A'); assert.equal(column(26), 'AA'); assert.equal(column(701), 'ZZ');
});
