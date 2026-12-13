import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growTree } from '../services/vegetation/trees/grow';
import { profileAt, validateSpecies } from '../services/vegetation/species';
import { measureTree } from '../services/vegetation/fromArt/profile';
import { CYBER_FOREST_TREES, CF_BLUE } from '../services/vegetation/catalog/cyberForest';

test('species in the Cyber Forest catalog are valid', () => {
  for (const s of CYBER_FOREST_TREES) assert.deepEqual(validateSpecies(s), [], s.id);
});

test('growTree is deterministic and stays inside the crown hull', () => {
  const a = growTree(CF_BLUE, 3, { scale: 1 }), b = growTree(CF_BLUE, 3, { scale: 1 });
  assert.equal(a.nodes.length, b.nodes.length);
  assert.deepEqual(a.nodes.slice(0, 50).map((n) => [n.x, n.y, n.z]), b.nodes.slice(0, 50).map((n) => [n.x, n.y, n.z]));
  assert.ok(a.nodes.length > 200, `grew ${a.nodes.length} nodes`);
  assert.ok(a.leaves.length > 80, `${a.leaves.length} leaves`);
  const H = CF_BLUE.height;
  // crown nodes stay within the profile (plus a step of slack) about the crown centre
  let outside = 0, crown = 0;
  for (const n of a.nodes) {
    if (n.root || n.y < CF_BLUE.trunk.crownBase * H) continue;
    crown++;
    const r = profileAt(CF_BLUE.crown.profile, n.y / H) * H + CF_BLUE.crown.step * 2 + 1;
    const d = Math.hypot(n.x - a.crownCenter.x, (n.z - a.crownCenter.z) / CF_BLUE.crown.depthScale);
    if (d > r) outside++;
  }
  assert.ok(outside / Math.max(1, crown) < 0.05, `${outside}/${crown} crown nodes outside the hull`);
  assert.ok(a.height > H * 0.8 && a.height < H * 1.1, `height ${a.height}`);
});

test('pipe-model radii never grow toward the tips, and the trunk base has the species radius', () => {
  const t = growTree(CF_BLUE, 9, { scale: 1 });
  assert.ok(Math.abs(t.nodes[0].radius - CF_BLUE.trunk.radius) < 1e-6);
  for (const n of t.nodes) if (n.parent >= 0 && !n.root) assert.ok(n.radius <= t.nodes[n.parent].radius + 1e-9);
  // orders: the trunk is order 0, limbs come off it
  assert.ok(t.nodes.some((n) => n.order >= 2));
});

test('measureTree reads a synthetic tree: trunk below, round crown above', () => {
  const W = 200, H = 300, data = new Uint8Array(W * H * 4);
  const set = (x: number, y: number) => { data[(x + y * W) * 4 + 3] = 255; };
  for (let y = 180; y < 300; y++) for (let x = 92; x < 108; x++) set(x, y);              // trunk 16 px wide
  for (let y = 0; y < 200; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 100, y - 100) < 90) set(x, y); // crown
  const m = measureTree({ data, width: W, height: H });
  assert.ok(m.crownBase > 0.25 && m.crownBase < 0.45, `crownBase ${m.crownBase}`);
  const widest = Math.max(...m.profile.map((p) => p.r));
  assert.ok(Math.abs(widest - 90 / 300) < 0.03, `widest ${widest}`);
  assert.ok(Math.abs(m.lean) < 0.02);
});

test('art score: a grown tree scored against its own silhouette is perfect; catalog species are valid', async () => {
  const { silhouette, compare } = await import('../services/vegetation/fromArt/score');
  const { CYBER_FOREST_TREES, CF_GREAT_OAK, CF_PLATFORM_OAK } = await import('../services/vegetation/catalog/cyberForest');
  const sk = growTree(CYBER_FOREST_TREES[0], 3, { scale: 1 });
  const g = silhouette(sk, 'front');
  assert.ok(g.v.some((x) => x > 0.5));
  assert.equal(compare(g, g).score, 1);
  for (const sp of [...CYBER_FOREST_TREES, CF_GREAT_OAK, CF_PLATFORM_OAK]) assert.deepEqual(validateSpecies(sp), [], sp.id);
  // crowns that ride in another trunk: no roots, and the trunk stays on its axis
  const oak = growTree(CF_GREAT_OAK, 1, { scale: 1 });
  assert.ok(oak.nodes.every((n) => !n.root));
  assert.ok(oak.nodes.filter((n) => n.order === 0 && n.y < 20).every((n) => Math.hypot(n.x, n.z) < 0.01));
});

test('grass + plant species are valid; plants grow deterministically with sane geometry', async () => {
  const { validateGrass, validatePlant } = await import('../services/vegetation/species');
  const { CYBER_FOREST_GRASS } = await import('../services/vegetation/catalog/cyberForestGrass');
  const { CYBER_FOREST_PLANTS } = await import('../services/vegetation/catalog/cyberForestPlants');
  const { buildPlant } = await import('../services/vegetation/plants/build');
  for (const g of CYBER_FOREST_GRASS) assert.deepEqual(validateGrass(g), [], g.id);
  for (const sp of CYBER_FOREST_PLANTS) {
    assert.deepEqual(validatePlant(sp), [], sp.id);
    const a = buildPlant(sp, 4), b = buildPlant(sp, 4);
    assert.deepEqual(a.position, b.position, `${sp.id} deterministic`);
    const nv = a.position.length / 3, tris = a.index.length / 3;
    assert.ok(tris > 50 && tris < 8000, `${sp.id}: ${tris} triangles`);
    assert.ok(a.index.every((i) => i < nv));
    assert.equal(a.sway.length, nv * 2);
    // vines hang DOWN from their origin: their extent is below it
    let top = 0; for (let i = 1; i < a.position.length; i += 3) top = Math.max(top, sp.form === 'vine' ? -a.position[i] : a.position[i]);
    assert.ok(top > sp.height * 0.4 && top < sp.height * 2, `${sp.id} height ${top}`);
    for (let i = 0; i < a.sway.length; i += 2) assert.ok(a.sway[i] >= 0 && a.sway[i] <= 1.2);
  }
});

test('fungi species are valid and grow deterministically with caps, gills and sane sizes', async () => {
  const { validateFungus } = await import('../services/vegetation/species');
  const { CYBER_FOREST_FUNGI } = await import('../services/vegetation/catalog/cyberForestFungi');
  const { buildFungus, capProfile } = await import('../services/vegetation/fungi/build');
  for (const sp of CYBER_FOREST_FUNGI) {
    assert.deepEqual(validateFungus(sp), [], sp.id);
    const a = buildFungus(sp, 2), b = buildFungus(sp, 2);
    assert.deepEqual(a.index, b.index, `${sp.id} deterministic`);
    const nv = a.position.length / 3;
    assert.ok(a.index.every((i) => i < nv), `${sp.id} indices`);
    assert.ok(a.position.every(Number.isFinite) && a.normal.every(Number.isFinite), `${sp.id} finite`);
    assert.ok(a.index.length / 3 < 20000, `${sp.id}: ${a.index.length / 3} triangles`);
    assert.ok(a.caps.length >= 1, `${sp.id} has caps`);
    if (sp.form === 'cap') assert.ok(a.height > sp.stem.height * 0.8 && a.height < (sp.stem.height + sp.cap.height) * 1.6, `${sp.id} height ${a.height}`);
  }
  // a bulb cap swells past its equator and tucks back in under it
  const bulb = CYBER_FOREST_FUNGI.find((s) => s.cap.bulb > 0)!;
  assert.ok(capProfile(bulb, 1)[1] < 0 && capProfile(bulb, 1)[0] < capProfile(bulb, 0.75)[0]);
});

test('photoreal botanical forest catalog validates and conifer whorl grower produces tiered boughs with baked AO', async () => {
  const { validateGrass, validatePlant } = await import('../services/vegetation/species');
  const {
    PHOTOREAL_FOREST_TREES,
    PHOTOREAL_CONIFERS,
    PHOTOREAL_UNDERSTORY_GRASS,
    PHOTOREAL_UNDERSTORY_PLANTS,
    PNW_DOUGLAS_FIR,
  } = await import('../services/vegetation/catalog/photorealForest');
  const { buildPlaykitGrownTreeVariantMeshes } = await import('../playkit/world/architecturalForms');

  for (const sp of PHOTOREAL_FOREST_TREES) assert.deepEqual(validateSpecies(sp), [], sp.id);
  for (const gr of PHOTOREAL_UNDERSTORY_GRASS) assert.deepEqual(validateGrass(gr), [], gr.id);
  for (const pl of PHOTOREAL_UNDERSTORY_PLANTS) assert.deepEqual(validatePlant(pl), [], pl.id);

  // Conifer whorl determinism, pipe-model monotonicity, bough-aligned fronds & baked crown AO
  for (const sp of PHOTOREAL_CONIFERS) {
    const a = growTree(sp, 42, { scale: 1 });
    const b = growTree(sp, 42, { scale: 1 });
    assert.equal(a.nodes.length, b.nodes.length, `${sp.id} node count deterministic`);
    assert.equal(a.leaves.length, b.leaves.length, `${sp.id} leaf count deterministic`);
    assert.ok(a.nodes.length > 180, `${sp.id} grew ${a.nodes.length} nodes`);
    assert.ok(a.leaves.length > 180, `${sp.id} grew ${a.leaves.length} fronds`);
    assert.ok(Math.abs(a.nodes[0].radius - sp.trunk.radius) < 1e-6, `${sp.id} base trunk radius`);
    for (const n of a.nodes) {
      if (n.parent >= 0 && !n.root) assert.ok(n.radius <= a.nodes[n.parent].radius + 1e-9, `${sp.id} monotonic radius`);
    }
    // Conifer fronds carry bough alignment vectors and baked crown AO in [0.28, 1]
    assert.ok(a.leaves.every((lf) => lf.dirX !== undefined && lf.ao !== undefined && lf.ao >= 0.28 && lf.ao <= 1.0), `${sp.id} frond dir & AO`);
  }

  // Arched 3D botanical frond geometry emitted by renderer-agnostic Playkit builder
  const firMesh = buildPlaykitGrownTreeVariantMeshes(PNW_DOUGLAS_FIR.id, 107, 200);
  assert.ok(firMesh && firMesh.conifer);
  assert.ok(firMesh.bark.positions.every(Number.isFinite) && firMesh.leaves.positions.every(Number.isFinite));
  assert.ok(firMesh.leaves.colors && firMesh.leaves.colors.length === firMesh.leaves.positions.length, 'baked vertex crown AO colors');
  // 6 vertices / 4 triangles per arched conifer frond
  assert.equal(firMesh.leaves.positions.length % 18, 0, '6 vertices per arched conifer frond');
  assert.equal(firMesh.leaves.indices.length % 12, 0, '4 triangles (12 indices) per arched conifer frond');
});

test('Playkit tight directional shadow frustum biases forward and snaps stably onto sun-space texels', async () => {
  const { computeTightDirectionalShadowFrustum } = await import('../playkit/render/csmShadows');
  const base = {
    focusX: 100, focusY: 12, focusZ: -200,
    sunDirX: -0.48, sunDirY: 0.74, sunDirZ: -0.46,
    camFwdX: 0, camFwdZ: -1,
    halfExtent: 78, mapRes: 1536, forwardBias: 0.42,
  };
  const fr = computeTightDirectionalShadowFrustum(base);
  // Forward coverage exceeds halfExtent by forwardBias (~110 m ahead of camera!)
  assert.ok(fr.forwardCoverageM > 108 && fr.forwardCoverageM < 114, `forwardCoverageM=${fr.forwardCoverageM}`);
  assert.ok(fr.targetZ < base.focusZ - 25, 'target shifted forward along -Z camera heading');
  assert.ok(fr.texelSizeM > 0.09 && fr.texelSizeM < 0.11, `texelSizeM=${fr.texelSizeM}`);
  assert.ok(fr.normalBias >= 0.14 && fr.normalBias <= 0.35, `normalBias=${fr.normalBias}`);
  assert.ok(fr.bias < 0 && fr.bias > -0.001, `bias=${fr.bias}`);

  // Sub-texel jitter perpendicular to sun should snap to the exact same light-space target (zero shadow crawl)
  const fr2 = computeTightDirectionalShadowFrustum({ ...base, focusX: 100.01, focusZ: -200.01 });
  assert.ok(Math.hypot(fr2.targetX - fr.targetX, fr2.targetY - fr.targetY, fr2.targetZ - fr.targetZ) < 0.05);
});
