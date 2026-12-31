// tuttoRefinements.test.ts — unit tests verifying Tutto workflow refinements:
// 1. PSD text box edit retires geom.textPreview & stale geom.glyphs (no revert on blur)
// 2. Photoshop-style Layer Effects (LayerStyleSpec) & Copy/Paste/Clear Layer Style
// 3. Precise relative layer reordering & folder nesting with auto-expand
// 4. Layered Photoshop (.psd) and PDF-compatible Adobe Illustrator (.ai) save-back export
import test from 'node:test';
import assert from 'node:assert/strict';
import { readPsd } from 'ag-psd';
import { PDFDocument } from 'pdf-lib';

import type { TelaDoc, TelaImageLayer, TelaVectorDevice, TelaVectorObject } from '../types';
import {
  clearImageLayerStyle,
  clearVectorLayerStyle,
  copyImageLayerStyle,
  copyVectorLayerStyle,
  countVectorEffects,
  DEFAULT_LAYER_EFFECTS,
  getVectorLayerStyle,
  pasteImageLayerStyle,
  pasteVectorLayerStyle,
  patchVectorLayerStyle,
  retireTextPreviewOnEdit,
} from '../services/tela/layerStyleUtils';
import { moveRelative, moveRelativeToGroup } from '../services/tela/studio/structure';
import { applyTelaOp } from '../components/tela/telaOps';
import { exportVectorToAiBytes, exportVectorToPsdBytes } from '../services/tela/export/adobeExport';
import { telaVectorSvg } from '../services/telaPageExport';
import { objectToSvg } from '../services/tela/geometry/serialize';

function makeVectorObj(overrides: Partial<TelaVectorObject> = {}): TelaVectorObject {
  return {
    id: overrides.id ?? 'obj_1',
    kind: overrides.kind ?? 'RECT',
    x: 40,
    y: 40,
    w: 200,
    h: 100,
    fill: '#6B0099',
    stroke: 'none',
    strokeWidth: 0,
    rotation: 0,
    opacity: 1,
    ...overrides,
  };
}

test('PSD text edit retires geom.textPreview and stale glyphs across text and style edits', () => {
  const psdText = makeVectorObj({
    id: 'psd_txt',
    kind: 'TEXT',
    w: 480,
    text: 'Original PSD Heading',
    fontSize: 24,
    fill: '#111111',
    geom: {
      v: 1,
      imported: true,
      textPreview: {
        src: 'data:image/png;base64,iVBORw0KGgo=',
        dx: 0,
        dy: 0,
        w: 200,
        h: 48,
        base: { w: 200, h: 48 },
      },
      glyphs: [{ d: 'M0 0L10 10Z', fill: '#111111' }],
    },
  });

  // 1. Direct helper strips textPreview and stale glyphs when text changes
  const patch1 = retireTextPreviewOnEdit(psdText, { text: 'Edited Heading' });
  assert.equal(patch1.geom?.textPreview, undefined);
  assert.equal(patch1.geom?.glyphs, undefined);

  // 2. Styling change (e.g. turning off background or changing alignment) also retires textPreview
  const patch2 = retireTextPreviewOnEdit(psdText, { backgroundColor: 'transparent', textAlign: 'center' });
  assert.equal(patch2.geom?.textPreview, undefined);

  // 3. Moving position only (x/y) keeps the pristine PSD raster preview intact!
  const movePatch = retireTextPreviewOnEdit(psdText, { x: 80, y: 90 });
  assert.equal(movePatch.geom, undefined);

  // 4. Full reducer path UPDATE_VECTOR_OBJECT retires textPreview so serializer renders edited text
  const dev: TelaVectorDevice = { id: 'vec_1', type: 'VECTOR', width: 800, height: 600, objects: [psdText] };
  const doc: TelaDoc = {
    id: 'doc_1',
    title: 'PSD Test',
    createdAt: 1,
    updatedAt: 1,
    frames: [{ id: 'f1', kind: 'BOARD', preset: 'FREE', x: 0, y: 0, w: 800, h: 600, deviceIds: ['vec_1'], label: 'PSD' }],
    devices: { vec_1: dev },
  };
  const updatedDoc = applyTelaOp(doc, {
    type: 'UPDATE_VECTOR_OBJECT',
    deviceId: 'vec_1',
    objectId: 'psd_txt',
    patch: { text: 'Updated Live Text', blocks: [{ id: 'b1', kind: 'p', text: 'Updated Live Text' }] },
  });
  const afterObj = (updatedDoc.devices.vec_1 as TelaVectorDevice).objects[0];
  assert.equal(afterObj.geom?.textPreview, undefined);
  const svg = objectToSvg(afterObj);
  assert.ok(svg.includes('Updated Live Text'), 'Serialized SVG must show newly edited text, not cached PSD image');
  assert.ok(!svg.includes('Original PSD Heading'), 'Old PSD text must not remain');
  assert.ok(!svg.includes('data:image/png;base64,iVBORw0KGgo='), 'Cached PSD bitmap must not be rendered after edit');
});

test('Layer Effects (LayerStyleSpec) and Copy / Paste / Clear Layer Style work across vector and raster layers', () => {
  const srcRect = makeVectorObj({
    id: 'rect_src',
    fill: '#D40055',
    opacity: 0.9,
    blendMode: 'multiply',
    blur: 2,
  });
  const styledPatch = patchVectorLayerStyle(srcRect, {
    dropShadow: { ...DEFAULT_LAYER_EFFECTS.dropShadow, blur: 14 },
    outerGlow: { ...DEFAULT_LAYER_EFFECTS.outerGlow, color: '#00DAF3' },
    stroke: { ...DEFAULT_LAYER_EFFECTS.stroke, size: 4 },
  });
  const styledSrc: TelaVectorObject = { ...srcRect, ...styledPatch };
  assert.equal(countVectorEffects(styledSrc), 4); // dropShadow + outerGlow + stroke + blur
  assert.equal(getVectorLayerStyle(styledSrc).stroke?.size, 4);

  // Copy style and paste onto a different-colored rectangle — Photoshop behavior preserves target fill!
  const clip = copyVectorLayerStyle(styledSrc);
  const targetRect = makeVectorObj({ id: 'rect_tgt', fill: '#00DAF3' });
  const pastedPatch = pasteVectorLayerStyle(targetRect, clip, 'effects');
  const pastedTarget: TelaVectorObject = { ...targetRect, ...pastedPatch };
  assert.equal(pastedTarget.fill, '#00DAF3', 'Paste Layer Style preserves target fill');
  assert.equal(pastedTarget.blendMode, 'multiply');
  assert.equal(pastedTarget.opacity, 0.9);
  assert.equal(getVectorLayerStyle(pastedTarget).dropShadow?.blur, 14);
  assert.equal(getVectorLayerStyle(pastedTarget).outerGlow?.color, '#00DAF3');

  // Clear layer style removes all fx & resets blend/blur
  const cleared: TelaVectorObject = { ...pastedTarget, ...clearVectorLayerStyle(pastedTarget) };
  assert.equal(countVectorEffects(cleared), 0);
  assert.equal(cleared.blendMode, 'normal');

  // Cross-paste from vector style onto raster image layer
  const imgLayer: TelaImageLayer = {
    id: 'img_1',
    name: 'Photo',
    src: 'photo.png',
    x: 0,
    y: 0,
    scale: 1,
    opacity: 1,
    blend: 'normal',
    visible: true,
    adjust: { brightness: 1, contrast: 1, saturate: 1, exposure: 0, blur: 0 },
  };
  const pastedImg: TelaImageLayer = { ...imgLayer, ...pasteImageLayerStyle(imgLayer, clip) };
  assert.equal(pastedImg.blend, 'multiply');
  assert.equal(pastedImg.styles?.dropShadow?.blur, 14);
  const imgClip = copyImageLayerStyle(pastedImg);
  assert.equal(imgClip.layerStyle?.outerGlow?.color, '#00DAF3');
  const clearedImg: TelaImageLayer = { ...pastedImg, ...clearImageLayerStyle(pastedImg) };
  assert.equal(clearedImg.styles, undefined);
  assert.equal(clearedImg.blend, 'normal');
});

test('moveRelative and moveRelativeToGroup position layers above/below and auto-expand folders on nest', () => {
  // objects array is back-to-front (index 0 = bottom, last = top in Layers panel)
  const a = makeVectorObj({ id: 'a' });
  const b = makeVectorObj({ id: 'b' });
  const c = makeVectorObj({ id: 'c', groupId: 'grp1' });
  const d = makeVectorObj({ id: 'd' });
  const groups = { grp1: { id: 'grp1', name: 'Icons', collapsed: true } };

  // Drop 'a' visually ABOVE 'b' (higher z-index than 'b')
  const aboveB = moveRelative([a, b, c, d], ['a'], 'b', 'above', null);
  assert.deepEqual(aboveB.map(o => o.id), ['b', 'a', 'c', 'd']);

  // Drop 'd' visually BELOW 'b' (lower z-index than 'b')
  const belowB = moveRelative([a, b, c, d], ['d'], 'b', 'below', null);
  assert.deepEqual(belowB.map(o => o.id), ['a', 'd', 'b', 'c']);

  // Drop 'a' INSIDE collapsed folder 'grp1' -> assigns groupId and auto-opens folder!
  const nested = moveRelativeToGroup([a, b, c, d], groups, ['a'], 'grp1', 'inside');
  const movedA = nested.objects.find(o => o.id === 'a')!;
  assert.equal(movedA.groupId, 'grp1');
  assert.equal(nested.groups.grp1.collapsed, false, 'Folder auto-expands so nested contents cascade down');
});

test('Transparent default SVG export omits forced white background unless explicit', () => {
  const transparentDev: TelaVectorDevice = {
    id: 'v_t',
    type: 'VECTOR',
    width: 400,
    height: 300,
    objects: [makeVectorObj({ id: 'r1' })],
  };
  const svgTransparent = telaVectorSvg(transparentDev, { transparent: true });
  assert.ok(!svgTransparent.includes('fill="#fff"'), 'Transparent SVG export should not inject solid white background rect');

  const svgOpaque = telaVectorSvg(transparentDev, { transparent: false });
  assert.ok(svgOpaque.includes('fill="#fff"'), 'Explicit non-transparent export includes white background');
});

test('Layered Photoshop (.psd) and Illustrator (.ai) save-back produce valid files', async () => {
  const styledRect: TelaVectorObject = {
    ...makeVectorObj({ id: 'r1', objectLabel: 'Hero Card', groupId: 'g1', fill: '#6B0099' }),
    ...patchVectorLayerStyle(makeVectorObj({ id: 'r1' }), {
      dropShadow: { ...DEFAULT_LAYER_EFFECTS.dropShadow, blur: 10 },
    }),
  };
  const textLayer = makeVectorObj({
    id: 't1',
    kind: 'TEXT',
    objectLabel: 'Headline',
    text: 'Tutto Export Ready',
    fontSize: 28,
    fill: '#1B1523',
    x: 40,
    y: 160,
    w: 320,
    h: 60,
  });
  const device: TelaVectorDevice = {
    id: 'vec_exp',
    type: 'VECTOR',
    name: 'Poster',
    width: 600,
    height: 400,
    objects: [styledRect, textLayer],
    studio: {
      v: 1,
      groups: { g1: { id: 'g1', name: 'Cards', collapsed: false } },
    },
  };

  // 1. Layered PSD round-trip via ag-psd
  const psdBytes = await exportVectorToPsdBytes(device, { transparent: true });
  assert.ok(psdBytes.length > 100);
  // PSD magic header "8BPS"
  assert.equal(String.fromCharCode(psdBytes[0], psdBytes[1], psdBytes[2], psdBytes[3]), '8BPS');
  const parsed = readPsd(psdBytes, { skipLayerImageData: true, skipCompositeImageData: true });
  assert.equal(parsed.width, 600);
  assert.equal(parsed.height, 400);
  assert.ok(parsed.children && parsed.children.length === 2, 'Expected Cards folder + Headline layer');
  const cardsFolder = parsed.children.find(c => c.name === 'Cards');
  assert.ok(cardsFolder?.children?.length === 1, 'Folder contains Hero Card');
  assert.equal(cardsFolder.children[0].name, 'Hero Card');
  assert.ok(cardsFolder.children[0].effects?.dropShadow?.length, 'PSD preserves Drop Shadow layer effect');
  const headlineLayer = parsed.children.find(c => c.name === 'Headline');
  assert.ok(headlineLayer?.text?.text.includes('Tutto Export Ready'), 'PSD preserves text layer metadata');

  // 2. PDF-compatible Adobe Illustrator (.ai) export
  const aiBytes = await exportVectorToAiBytes(device, { title: 'Poster', transparent: true });
  assert.ok(aiBytes.length > 200);
  const header = String.fromCharCode(aiBytes[0], aiBytes[1], aiBytes[2], aiBytes[3], aiBytes[4]);
  assert.equal(header, '%PDF-', '.ai file must be a valid PDF-compatible Illustrator document');
  const pdf = await PDFDocument.load(aiBytes);
  assert.equal(pdf.getPageCount(), 1);
  const page = pdf.getPage(0);
  assert.deepEqual(page.getSize(), { width: 600, height: 400 });
  assert.ok((pdf.getCreator() || '').includes('Adobe Illustrator'));
});
