// Layers: folders (groups), clipping masks, linked layers and linked copies.
// Run: npm run test:layers
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TelaDoc, TelaVectorDevice, TelaVectorObject } from '../types';
import { expandSelection, layerCommand, linkPartners, moveToFolder, nestFolder, reconcileVectorEdit } from '../services/tela/studio/linking';
import { layerTree } from '../services/tela/studio/structure';
import { applyTelaOp } from '../components/tela/telaOps';
import { graphicsLayerDevice } from '../components/tela/import/graphicsLayer';

const rect = (id: string, x = 0, y = 0, extra: Partial<TelaVectorObject> = {}): TelaVectorObject => ({ id, kind: 'RECT', x, y, w: 40, h: 30, fill: '#336699', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1, ...extra });

function docWith(objects: TelaVectorObject[], studio?: TelaVectorDevice['studio']): TelaDoc {
  const dev: TelaVectorDevice = { id: 'v1', type: 'VECTOR', width: 800, height: 600, objects, ...(studio ? { studio } : {}) };
  return { id: 'd', ownerId: 'u', title: 't', frames: [], devices: { v1: dev }, bindings: [], createdAt: 0, updatedAt: 0 } as TelaDoc;
}
const dev = (d: TelaDoc) => d.devices.v1 as TelaVectorDevice;
const at = (d: TelaDoc, id: string) => dev(d).objects.find(o => o.id === id)!;
const edit = (d: TelaDoc, r: NonNullable<ReturnType<typeof layerCommand>>) => applyTelaOp(d, { type: 'EDIT_VECTOR_DEVICE', deviceId: 'v1', objects: r.objects, studio: r.studio, label: r.label });

test('Ctrl+G makes a folder; nested folders build a tree; Ungroup removes one level', () => {
  let d = docWith([rect('a'), rect('b'), rect('c'), rect('d')]);
  d = edit(d, layerCommand('group', dev(d).objects, dev(d).studio, ['a', 'b'])!);
  const g1 = at(d, 'a').groupId!;
  assert.equal(at(d, 'b').groupId, g1);
  d = edit(d, layerCommand('group', dev(d).objects, dev(d).studio, ['a', 'b', 'c'])!);
  const tree = layerTree(dev(d).objects, dev(d).studio!.groups!);
  const outer = tree.find(n => n.type === 'group')!;
  assert.equal(outer.type, 'group');
  assert.ok(outer.type === 'group' && outer.children.some(c => c.type === 'group'), 'inner folder nested in outer');
  // A click on any member selects the whole outer folder; direct selection reaches one object.
  assert.deepEqual(expandSelection(dev(d).objects, ['a'], dev(d).studio!.groups!).sort(), ['a', 'b', 'c']);
  assert.deepEqual(expandSelection(dev(d).objects, ['a'], dev(d).studio!.groups!, { direct: true }), ['a']);
  d = edit(d, layerCommand('ungroup', dev(d).objects, dev(d).studio, ['a'])!);
  assert.equal(at(d, 'c').groupId, undefined, 'outer folder released');
  assert.equal(at(d, 'a').groupId, g1, 'inner folder kept');
});

test('clipping mask: the top layer clips the rest; release undoes it', () => {
  let d = docWith([rect('photo', 0, 0, { w: 200, h: 200 }), { ...rect('mask', 50, 50), kind: 'ELLIPSE' }]);
  const r = layerCommand('clip', dev(d).objects, dev(d).studio, ['photo', 'mask']);
  assert.ok(r, 'clip made');
  d = edit(d, r!);
  assert.ok(at(d, 'photo').geom?.clip?.d, 'photo clipped');
  assert.equal(at(d, 'mask').studio?.clipMask, true);
  d = edit(d, layerCommand('release', dev(d).objects, dev(d).studio, ['photo'])!);
  assert.ok(!at(d, 'photo').geom?.clip, 'released');
});

test('linked layers move together but stay separate layers', () => {
  let d = docWith([rect('a', 0, 0), rect('b', 100, 0), rect('c', 200, 0)]);
  d = edit(d, layerCommand('link', dev(d).objects, dev(d).studio, ['a', 'b'])!);
  assert.ok(at(d, 'a').linkId && at(d, 'a').linkId === at(d, 'b').linkId);
  assert.equal(at(d, 'a').groupId, undefined, 'no folder');
  assert.deepEqual(linkPartners(dev(d).objects, ['a']).sort(), ['a', 'b']);
  assert.deepEqual(expandSelection(dev(d).objects, ['b'], {}).sort(), ['a', 'b']);
  // Moving one (drag, arrow key, inspector) moves its partner by the same amount.
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: 'a', patch: { x: 10, y: 5 } });
  assert.deepEqual([at(d, 'b').x, at(d, 'b').y], [110, 5]);
  assert.deepEqual([at(d, 'c').x, at(d, 'c').y], [200, 0], 'unlinked layer stays');
  // Recolouring one does not recolour the other.
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: 'a', patch: { fill: '#ff0000' } });
  assert.equal(at(d, 'b').fill, '#336699');
  d = edit(d, layerCommand('unlink', dev(d).objects, dev(d).studio, ['a'])!);
  assert.equal(at(d, 'a').linkId, undefined);
  assert.equal(at(d, 'b').linkId, undefined, 'a chain of one dissolves');
});

test('linked copies: edit one, every copy updates; moving a copy moves only that copy', () => {
  let d = docWith([rect('logo', 10, 10)]);
  const r = layerCommand('copy', dev(d).objects, dev(d).studio, ['logo'])!;
  d = edit(d, r);
  const copies = dev(d).objects.filter(o => o.studio?.symbol);
  assert.equal(copies.length, 2);
  const [first, second] = copies;
  assert.equal(second.x - first.x, 24, 'copy placed beside the original');
  // Recolour the second copy: the first follows.
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: second.id, patch: { fill: '#00aa00' } });
  const after = dev(d).objects.filter(o => o.studio?.symbol);
  assert.ok(after.every(o => o.fill === '#00aa00'), 'every copy recoloured');
  // Move one copy: the other stays put, and a later edit doesn't snap the moved one back.
  const moved = after[1];
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: moved.id, patch: { x: moved.x + 100 } });
  const afterMove = dev(d).objects.filter(o => o.studio?.symbol);
  assert.equal(afterMove[0].x, after[0].x, 'other copy unmoved');
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: afterMove[0].id, patch: { fill: '#123456' } });
  const final = dev(d).objects.filter(o => o.studio?.symbol);
  assert.equal(final[1].x, moved.x + 100, 'moved copy stays where it was put');
  assert.ok(final.every(o => o.fill === '#123456'));
  // Break the link: edits stop spreading.
  d = edit(d, layerCommand('breakCopy', dev(d).objects, dev(d).studio, [final[0].id])!);
  const loose = dev(d).objects.find(o => o.id === final[0].id) ?? dev(d).objects[0];
  d = applyTelaOp(d, { type: 'UPDATE_VECTOR_OBJECT', deviceId: 'v1', objectId: loose.id, patch: { fill: '#ffffff' } });
  assert.notEqual(dev(d).objects.find(o => o.studio?.symbol)?.fill, '#ffffff');
});

test('Layers panel drag: into a folder, out again, folders into folders (no cycles)', () => {
  let objects = [rect('a'), rect('b'), rect('c')];
  let groups: Record<string, { id: string; name?: string; parent?: string }> = { g1: { id: 'g1', name: 'One' }, g2: { id: 'g2', name: 'Two' } };
  objects = moveToFolder(objects, groups, ['a'], 'g1');
  objects = moveToFolder(objects, groups, ['b'], 'g1');
  assert.deepEqual(objects.filter(o => o.groupId === 'g1').map(o => o.id), ['a', 'b']);
  objects = moveToFolder(objects, groups, ['a'], null);
  assert.equal(objects.find(o => o.id === 'a')!.groupId, undefined);
  groups = nestFolder(groups, 'g2', 'g1');
  assert.equal(groups.g2.parent, 'g1');
  assert.equal(nestFolder(groups, 'g1', 'g2'), groups, 'refuses a folder inside its own child');
});

test('reconcile is a no-op for documents without links or copies', () => {
  const prev = [rect('a')], next = [{ ...rect('a'), x: 5 }];
  assert.equal(reconcileVectorEdit(prev, next, ['a'], undefined).objects, next);
});

test('imported SmartArt arrives as one folder of editable shapes', () => {
  let n = 0;
  const uid = (p: string) => `${p}_${++n}`;
  const media = { id: 'm1', src: 'data:image/svg+xml;base64,PHN2Zy8+', width: 300, height: 100, mime: 'image/svg+xml', origin: { kind: 'smartart' as const, shapes: [
    { prst: 'rect', x: 0, y: 0, w: 140, h: 100, fill: '#4472c4', stroke: 'none', text: 'Plan', fontSize: 14, color: '#ffffff' },
    { prst: 'chevron', x: 160, y: 0, w: 140, h: 100, fill: '#ed7d31', stroke: 'none', text: 'Build', fontSize: 14, color: '#ffffff' },
  ] } };
  const chart = { id: 'm2', src: 'data:image/svg+xml;base64,PHN2Zy8+', width: 400, height: 200, mime: 'image/svg+xml', origin: { kind: 'chart' as const } };
  const d = graphicsLayerDevice(816, 1056, [{ page: 0, x: 96, y: 200, w: 300, h: 100, media }, { page: 0, x: 96, y: 400, w: 400, h: 200, media: chart }], uid);
  const groups = d.studio?.groups ?? {};
  assert.equal(Object.keys(groups).length, 1, 'one folder for the SmartArt');
  const folder = Object.values(groups)[0];
  assert.match(folder.name ?? '', /^SmartArt · Plan/);
  const inFolder = d.objects.filter(o => o.groupId === folder.id);
  assert.deepEqual(inFolder.map(o => o.kind), ['RECT', 'TEXT', 'PATH', 'TEXT']);
  const chartObj = d.objects.find(o => o.kind === 'IMAGE')!;
  assert.equal(chartObj.groupId, undefined, 'a chart is one picture, no folder');
  assert.equal(chartObj.objectLabel, 'Chart');
});
