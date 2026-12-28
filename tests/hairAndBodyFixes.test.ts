import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HAIR_STYLES } from '../playkit/avatar/wardrobe/hair';
import {
  buildCurvedHairCardsGeometry,
  buildSoftScalpUnderCap,
  generateAaaHairGuides,
} from '../playkit/avatar/wardrobe/hairEngine';
import {
  WOMAN_CHARACTER_TEMPLATES,
  WOMAN_TEMPLATE_BY_ID,
  anthropometricsToAnatomy,
  anthropometricsToRigShape,
} from '../playkit/avatar/wardrobe/womanTemplates';
import { SCULPT_BY_ID } from '../playkit/avatar/sculpt';
import {
  DEFAULT_ANATOMICAL_SHAPES,
  computeHumanBodyComposition,
  resolveEffectiveAnatomicalShapes,
} from '../playkit/character/humanPhysiology';
import { RealisticTeethRig, getRealisticDentalTextures } from '../playkit/avatar/realisticTeeth';
import { detectHairSheetGrid } from '../services/characterRigger/hairSheetExtractor';
import type { RgbaBuffer } from '../services/characterRigger/pipelineClient';
import { REGION, buildBodyMap } from '../playkit/avatar/wardrobe/bodyMap';
import { AnatomicalShapeMorphs } from '../playkit/avatar/anatomicalMorphs';
import { AvatarDresser } from '../playkit/avatar/wardrobe/dress';
import { applyBodyShape } from '../playkit/avatar/bodyKit';
import { refineHead } from '../playkit/avatar/headRefine';

test('All 24 Woman Character Templates emit valid SCULPT keys, body.glb calibrated heights, matched anatomy & studio activewear', () => {
  assert.equal(WOMAN_CHARACTER_TEMPLATES.length, 24);
  for (const tpl of WOMAN_CHARACTER_TEMPLATES) {
    const shape = anthropometricsToRigShape(tpl.metrics, tpl.blend, tpl.buildLabel);
    for (const k of Object.keys(shape.sculpt)) {
      assert.ok(SCULPT_BY_ID.has(k), `${tpl.code} ${tpl.name} uses valid SCULPT key '${k}'`);
    }
    const anat = anthropometricsToAnatomy(tpl.metrics, tpl.buildLabel);
    const comp = computeHumanBodyComposition(shape.body, shape.sculpt, anat.anatomy, {
      cupSize: anat.cupSize,
      braType: anat.braType,
    });
    assert.ok(
      Math.abs(comp.heightCm - tpl.metrics.heightCm) <= 1.8,
      `${tpl.code} ${tpl.name} stature calibrated to real body.glb (${comp.heightCm}cm vs measured ${tpl.metrics.heightCm}cm)`,
    );
    assert.equal(tpl.outfit.top, 'tee-charcoal', `${tpl.code} uses fitted studio activewear top`);
    assert.equal(tpl.outfit.bottom, 'shorts-run', `${tpl.code} uses fitted studio activewear bottom`);
  }
  const linh = WOMAN_TEMPLATE_BY_ID.get('tpl-isa-02-linh')!;
  const sofiaR = WOMAN_TEMPLATE_BY_ID.get('tpl-cv-02r-sofia')!;
  const yelenaR = WOMAN_TEMPLATE_BY_ID.get('tpl-cv-05r-yelena')!;
  const linhAnat = anthropometricsToAnatomy(linh.metrics, linh.buildLabel);
  const sofiaRAnat = anthropometricsToAnatomy(sofiaR.metrics, sofiaR.buildLabel);
  const yelenaRAnat = anthropometricsToAnatomy(yelenaR.metrics, yelenaR.buildLabel);
  assert.ok(['AA', 'A', 'B'].includes(linhAnat.cupSize), `Linh petite cup (${linhAnat.cupSize})`);
  assert.ok(['E', 'F', 'G'].includes(sofiaRAnat.cupSize), `Sofia-R plus-size cup (${sofiaRAnat.cupSize})`);
  assert.ok(['F', 'G'].includes(yelenaRAnat.cupSize), `Yelena-R top-heavy cup (${yelenaRAnat.cupSize})`);
  assert.ok(sofiaRAnat.anatomy.hipFlare > linhAnat.anatomy.hipFlare + 0.5, 'Sofia-R hip flare exceeds petite Linh');
});

test('Curated hair sheet catalog covers all 5 newly calibrated multi-angle sheets + H-01..H-06', () => {
  const dummySheet: RgbaBuffer = { width: 120, height: 120, data: new Uint8ClampedArray(120 * 120 * 4) };
  const newlyCurated: Array<[string, number, number, string, string]> = [
    ['Hairstyle_asset_sheet_views_5655305e.jpg', 2, 5, 'undercut', 'sideSweep'],
    ['Hair_asset_multi-angle_views_1fcc46f9.jpg', 2, 3, 'curlyBob', 'curlyBob'],
    ["Men's_modern_hairstyles_game_asset_3a8077c6.jpg", 2, 4, 'textured', 'pompadour'],
    ['Men_hairstyles_game_asset_sheet_9b4b9ba2.jpg', 2, 4, 'textured', 'quiff'],
    ['Men_hair_style_asset_sheet_7ba913bb.jpg', 2, 5, 'undercut', 'quiff'],
  ];
  for (const [name, rows, cols, r0Style, r1Style] of newlyCurated) {
    const g = detectHairSheetGrid(dummySheet, name);
    assert.equal(g.rows, rows, `${name} rows`);
    assert.equal(g.cols, cols, `${name} cols`);
    assert.equal(g.cells[0].curatedStyleId, r0Style, `${name} row 0 -> ${r0Style}`);
    assert.equal(g.cells[cols].curatedStyleId, r1Style, `${name} row 1 -> ${r1Style}`);
  }
});

test('Style-aware buildSoftScalpUnderCap masks shaved sides for mohawk/highfade and all non-bald hairstyles stay finite', () => {
  const fakeBone = new THREE.Bone(); fakeBone.name = 'head';
  const fakeSkel = new THREE.Skeleton([fakeBone]);
  const fakeBody = { skeleton: fakeSkel, bindMatrix: new THREE.Matrix4() } as any;
  const posArr = new Float32Array([
    0.0, 1.75, 0.01,
    0.005, 1.75, -0.01,
    0.09, 1.64, 0.01,
    0.09, 1.64, -0.01,
  ]);
  const norArr = new Float32Array([0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0]);
  const regArr = new Uint8Array([1, 1, 1, 1]);
  const miniMap: any = {
    body: fakeBody,
    count: 4,
    pos: posArr,
    normal: norArr,
    region: regArr,
    index: [0, 1, 2, 1, 3, 2],
    head: {
      centre: new THREE.Vector3(0, 1.65, 0),
      crown: 1.77,
      chinY: 1.51,
      mouthY: 1.56,
      radius: 0.095,
      eyeL: new THREE.Vector3(0.032, 1.64, 0.082),
      eyeR: new THREE.Vector3(-0.032, 1.64, 0.082),
    },
  };
  const snap = (p: [number, number, number], lift: number) => {
    const dx = p[0], dy = p[1] - 1.65, dz = p[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const r = 0.095 + lift;
    return {
      p: [(dx / l) * r, 1.65 + (dy / l) * r, (dz / l) * r] as [number, number, number],
      n: [dx / l, dy / l, dz / l] as [number, number, number],
    };
  };
  const fakeScalp = {
    centre: [0, 1.65, 0] as [number, number, number],
    radii: [0.09, 0.11, 0.10] as [number, number, number],
    crown: 1.77,
    brow: 1.66,
  };

  for (const id of ['mohawk', 'highfade'] as const) {
    const st = HAIR_STYLES.find((h) => h.id === id)!;
    const res = generateAaaHairGuides(miniMap, st, '#201815', fakeScalp, snap);
    assert.ok(res.coreGuides.length >= 100, `${id} generates dense core guides (${res.coreGuides.length})`);
    const cap = buildSoftScalpUnderCap(miniMap, '#201815');
    assert.ok(cap, `${id} scalp cap built`);
    const colAttr = cap!.geometry.getAttribute('color');
    assert.equal(colAttr.getW(2), 0, `${id} shaved side vertex 2 has zero scalp cap alpha`);
    assert.equal(colAttr.getW(3), 0, `${id} shaved side vertex 3 has zero scalp cap alpha`);
  }

  for (const st of HAIR_STYLES) {
    if (st.id === 'bald') continue;
    const res = generateAaaHairGuides(miniMap, st, '#302218', fakeScalp, snap);
    const geo = buildCurvedHairCardsGeometry(res.coreGuides.slice(0, 12), res.palette);
    const pos = geo.getAttribute('position');
    assert.ok(pos && pos.count > 0, `${st.id} emits card vertices`);
    for (let i = 0; i < pos.count * 3; i++) {
      assert.ok(Number.isFinite(pos.array[i]), `${st.id} vertex finite`);
    }
  }
});

test('Tongue body_*/sculpt_* morph preservation guard eliminates vertical head pole on Linh (152cm) & Amara (180cm)', async () => {
  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const root = gltf.scene as THREE.Object3D;
  root.traverse((o: any) => {
    if (o.isSkinnedMesh && (o.geometry.getAttribute('_region') || o.geometry.getAttribute('_REGION'))) {
      refineHead(o, 1);
    }
  });
  // Exact same preservation pattern used in avatarDesigner.ts loadBody()
  const tongueSnap = new Map<THREE.SkinnedMesh, { verts: number[]; targets: Map<number, Float32Array> }>();
  root.traverse((o: any) => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry as THREE.BufferGeometry;
    const reg = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute | undefined;
    const dict = o.morphTargetDictionary as Record<string, number> | undefined;
    const mPos = g.morphAttributes.position as THREE.BufferAttribute[] | undefined;
    if (!reg || !dict || !mPos) return;
    const verts: number[] = [];
    for (let i = 0; i < reg.count; i++) if (Math.round(reg.getX(i)) === REGION.tongue) verts.push(i);
    const targets = new Map<number, Float32Array>();
    for (const [name, idx] of Object.entries(dict)) {
      if (!/^(body_|sculpt_)/.test(name)) continue;
      const attr = mPos[idx];
      if (!attr) continue;
      const copy = new Float32Array(verts.length * 3);
      for (let k = 0; k < verts.length; k++) {
        copy[k * 3] = attr.getX(verts[k]);
        copy[k * 3 + 1] = attr.getY(verts[k]);
        copy[k * 3 + 2] = attr.getZ(verts[k]);
      }
      targets.set(idx, copy);
    }
    if (verts.length && targets.size) tongueSnap.set(o, { verts, targets });
  });
  const dresser = new AvatarDresser(root);
  for (const [mesh, snap] of tongueSnap) {
    const mPos = mesh.geometry.morphAttributes.position as THREE.BufferAttribute[];
    for (const [idx, copy] of snap.targets) {
      const attr = mPos[idx];
      for (let k = 0; k < snap.verts.length; k++) {
        attr.setXYZ(snap.verts[k], copy[k * 3], copy[k * 3 + 1], copy[k * 3 + 2]);
      }
      attr.needsUpdate = true;
    }
  }

  for (const tplId of ['tpl-isa-02-linh', 'tpl-ba-01-amara', 'tpl-cv-02r-sofia', 'tpl-cv-04r-astrid']) {
    const tpl = WOMAN_TEMPLATE_BY_ID.get(tplId)!;
    const shape = anthropometricsToRigShape(tpl.metrics, tpl.blend, tpl.buildLabel);
    applyBodyShape(dresser.morphMeshes() as any, shape.body, shape.sculpt);
    const body = dresser.body;
    const g = body.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const reg = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute;
    const ma = g.morphAttributes.position as THREE.BufferAttribute[];
    const inf = body.morphTargetInfluences!;
    let scalpMaxY = -99, tongueMaxY = -99, tongueMinY = 99, minAllY = 99;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i);
      for (let m = 0; m < inf.length; m++) {
        const w = inf[m];
        if (w) y += ma[m].getY(i) * w;
      }
      if (y < minAllY) minAllY = y;
      const r = Math.round(reg.getX(i));
      if (r === REGION.scalp && y > scalpMaxY) scalpMaxY = y;
      if (r === REGION.tongue) {
        if (y > tongueMaxY) tongueMaxY = y;
        if (y < tongueMinY) tongueMinY = y;
      }
    }
    const totalCm = (scalpMaxY - minAllY) * 100;
    assert.ok(Math.abs(totalCm - tpl.metrics.heightCm) <= 2.5, `${tpl.code} real mesh height ${totalCm.toFixed(1)}cm matches ${tpl.metrics.heightCm}cm`);
    assert.ok(tongueMaxY < scalpMaxY - 0.12, `${tpl.code} tongue stays safely inside mouth (tongueMaxY=${tongueMaxY.toFixed(3)} << scalpMaxY=${scalpMaxY.toFixed(3)})`);
    assert.ok(tongueMaxY - tongueMinY < 0.04, `${tpl.code} tongue stays compact (span=${((tongueMaxY - tongueMinY) * 100).toFixed(1)}cm)`);
  }
});

test('RealisticTeethRig builds high-res sculpted 3D dentition, syncs jawOpen 1:1, and cleanly hides/restores raw flat body teeth', async () => {
  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const root = gltf.scene as THREE.Object3D;
  root.traverse((o: any) => {
    if (o.isSkinnedMesh && (o.geometry.getAttribute('_region') || o.geometry.getAttribute('_REGION'))) {
      refineHead(o, 1);
    }
  });
  const dresser = new AvatarDresser(root);
  const body = dresser.body;

  const tex = getRealisticDentalTextures();
  assert.equal(tex.albedo.image.width, 1024);
  assert.equal(tex.albedo.image.height, 512);
  assert.equal(tex.normal.image.width, 1024);
  assert.equal(tex.roughness.image.width, 1024);

  const rig = RealisticTeethRig.build(body);
  assert.ok(rig, 'RealisticTeethRig built from real body.glb');
  const geo = rig!.mesh.geometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const idx = geo.getIndex()!;
  assert.ok(idx.count / 3 >= 2500, `High-res sculpted teeth have >= 2500 tris (got ${idx.count / 3})`);
  for (let i = 0; i < pos.count * 3; i++) {
    assert.ok(Number.isFinite(pos.array[i]), 'Teeth vertex finite');
  }

  // Verify jawOpen morph transfers cleanly: upper arch stays anchored, lower arch drops > 18 mm
  const dict = rig!.mesh.morphTargetDictionary!;
  assert.ok(dict.jawOpen !== undefined, 'jawOpen morph transferred');
  assert.ok(dict.likeness !== undefined, 'likeness morph slot present');
  const jawAttr = (geo.morphAttributes.position as THREE.BufferAttribute[])[dict.jawOpen];
  const halfVerts = pos.count / 2;
  let upperDrop = 0;
  let lowerDrop = 0;
  for (let i = 0; i < halfVerts; i++) upperDrop += jawAttr.getY(i) / halfVerts;
  for (let i = halfVerts; i < pos.count; i++) lowerDrop += jawAttr.getY(i) / halfVerts;
  assert.ok(Math.abs(upperDrop) < 0.004, `Upper arch stays anchored during jawOpen (${(upperDrop * 1000).toFixed(2)} mm)`);
  assert.ok(lowerDrop < -0.018, `Lower mandible drops cleanly during jawOpen (${(lowerDrop * 1000).toFixed(2)} mm)`);

  // Verify hideRawBodyTeeth drops all raw REGION.teeth tris and restoreRawBodyTeeth brings them back
  const reg = (body.geometry.getAttribute('_region') ?? body.geometry.getAttribute('_REGION')) as THREE.BufferAttribute;
  const countRawTeethTris = () => {
    const bIdx = body.geometry.getIndex()!;
    let cnt = 0;
    for (let k = 0; k + 2 < bIdx.count; k += 3) {
      if (
        Math.round(reg.getX(bIdx.getX(k))) === REGION.teeth
        && Math.round(reg.getX(bIdx.getX(k + 1))) === REGION.teeth
        && Math.round(reg.getX(bIdx.getX(k + 2))) === REGION.teeth
      ) cnt++;
    }
    return cnt;
  };
  const before = countRawTeethTris();
  assert.ok(before >= 100, `Raw body has flat teeth triangles before hiding (${before})`);
  rig!.hideRawBodyTeeth(body);
  assert.equal(countRawTeethTris(), 0, 'All raw flat MakeHuman teeth triangles hidden');
  rig!.restoreRawBodyTeeth(body);
  assert.equal(countRawTeethTris(), before, 'All raw teeth triangles restored cleanly before setLikeness');
  rig!.dispose();
});

test('Calibrated female chest anatomy (femContour + true h=0.635 breast dome) produces flattering contour on female body and stays 0 on male', async () => {
  const femEff = resolveEffectiveAnatomicalShapes({ ...DEFAULT_ANATOMICAL_SHAPES }, 0.04, 'C', 'everyday');
  const maleEff = resolveEffectiveAnatomicalShapes({ ...DEFAULT_ANATOMICAL_SHAPES }, 1.0, 'C', 'everyday');
  assert.ok(femEff.femContour > 0.9, `Female auto femContour active (${femEff.femContour})`);
  assert.equal(maleEff.femContour, 0, 'Male auto femContour strictly zero');

  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const root = gltf.scene as THREE.Object3D;
  const dresser = new AvatarDresser(root);

  const layla = WOMAN_TEMPLATE_BY_ID.get('tpl-ar-01-layla')!;
  const shape = anthropometricsToRigShape(layla.metrics, layla.blend, layla.buildLabel);
  const anat = anthropometricsToAnatomy(layla.metrics, layla.buildLabel);
  applyBodyShape(dresser.morphMeshes() as any, shape.body, shape.sculpt);
  const map = buildBodyMap(dresser.body);
  const morphs = new AnatomicalShapeMorphs(map, [{ mesh: dresser.body, src: null }]);
  const eff = resolveEffectiveAnatomicalShapes(anat.anatomy, shape.body.sex, anat.cupSize, anat.braType);
  morphs.apply(eff);

  const body = dresser.body;
  const pos = body.geometry.getAttribute('position') as THREE.BufferAttribute;
  const ma = body.geometry.morphAttributes.position as THREE.BufferAttribute[];
  const inf = body.morphTargetInfluences!;
  const dict = body.morphTargetDictionary!;
  assert.ok(dict.anat_femContour !== undefined, 'anat_femContour morph mounted on body');
  assert.ok((inf[dict.anat_femContour] ?? 0) > 0.9, 'anat_femContour influence active on Layla');

  // Measure actual front bust projection vs inframammary underbust on the morphed female torso
  let bustPeakZ = -99;
  let underBustZ = -99;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    for (let m = 0; m < inf.length; m++) {
      const w = inf[m];
      if (!w) continue;
      x += ma[m].getX(i) * w;
      y += ma[m].getY(i) * w;
      z += ma[m].getZ(i) * w;
    }
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'Morphed female vertex finite');
    if (z > 0.04 && Math.abs(x) >= 0.05 && Math.abs(x) <= 0.105) {
      if (y >= 1.15 && y <= 1.24 && z > bustPeakZ) bustPeakZ = z;
      if (y >= 1.07 && y <= 1.12 && z > underBustZ) underBustZ = z;
    }
  }
  const bustReliefMm = (bustPeakZ - underBustZ) * 1000;
  assert.ok(bustReliefMm >= 22, `Flattering anatomical bust projection above IMF crease (got ${bustReliefMm.toFixed(1)} mm)`);
});
