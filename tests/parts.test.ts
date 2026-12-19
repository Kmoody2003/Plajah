// Code-built game parts (playkit/parts) and Make's code route (services/make/parts.ts).
// Run: npm run test:parts
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { FAMILIES, getFamily } from '../playkit/parts/registry';
import { buildPart, defaultRecipe, fitDraws, normalizeParams, weld } from '../playkit/parts/build';
import { validatePart, openEdges, degenerateTris, shellVolume } from '../playkit/parts/validate';
import { exportGlb, makeManifest, readGlbJson, MANIFEST_FORMAT } from '../playkit/parts/export';
import { BUDGETS, LOD_SHARE } from '../playkit/parts/budget';
import { bevelBox, lathe, loft, piece, sweep, earClip } from '../playkit/parts/mesh';
import { circle, seeded } from '../playkit/parts/math';
import { partObject, setGroupAngle } from '../playkit/parts/three';
import { parsePartRequest, wantsPart, makePart, withParts, familyFor } from '../services/make/parts';
import { ruleParse, parsePlanJson, revisePlan } from '../services/make/planner';
import { routePlan } from '../services/make/route';
import { newRun, runPlan, type Executors } from '../services/make/runner';
import { NO_LOCAL } from '../services/make/types';
import type { GpuTier, PartRecipe } from '../playkit/parts/types';

const REQUEST = 'rune-etched bone dagger, 40 cm, Void Stalker tier';

test('every family builds and passes every check at its defaults, on both GPU tiers', () => {
  assert.equal(FAMILIES.length, 11);
  for (const f of FAMILIES) for (const tier of ['low', 'high'] as GpuTier[]) {
    const part = buildPart(defaultRecipe(f.id, 3), { tier });
    const r = validatePart(part);
    assert.ok(r.ok, `${f.id}/${tier}: ${r.checks.filter(c => !c.ok).map(c => `${c.id}: ${c.detail}`).join(' | ')}`);
    assert.ok(part.lods[0].draws <= BUDGETS[part.budgetClass][tier].draws);
  }
});

test('4 weapon families, 2 cosmetic, 3 prop', () => {
  const by = (c: string) => FAMILIES.filter(f => f.category === c).map(f => f.id);
  assert.deepEqual(by('weapon'), ['blade', 'haft', 'bow', 'focus']);
  assert.deepEqual(by('cosmetic'), ['pauldron', 'clasp']);
  assert.deepEqual(by('prop'), ['chest', 'lantern', 'street_furniture']);
});

test('building roofs and street corners: every combination stays closed and in budget', () => {
  const fam = getFamily('building')!;
  const base = defaultRecipe('building', 7).params;
  for (const roof of ['flat', 'gable', 'gable_front', 'mansard']) for (const corner of ['square', 'chamfer', 'round']) for (const [width, depth, floors] of [[24, 16, 4], [9, 14, 3], [40, 30, 9]]) {
    for (const tier of ['low', 'high'] as GpuTier[]) {
      const params = { ...base, roof, corner, width, depth, floors, rooftop: roof === 'flat' ? 'water_tank' : 'chimneys', cornerSide: corner === 'round' ? 'left' : 'both' };
      const part = buildPart({ family: fam.id, params, seed: 11 }, { tier });
      const r = validatePart(part, { determinism: false });
      assert.ok(r.ok, `${roof}/${corner}/${width}x${depth}x${floors}/${tier}: ${r.checks.filter(c => !c.ok).map(c => `${c.id}: ${c.detail}`).join(' | ')}`);
      if (roof !== 'flat') assert.ok(part.bounds.max[1] > (part.recipe.params.groundH as number) + (floors - 1) * (part.recipe.params.floorH as number) + 1, `${roof} rises above the walls`);
    }
  }
});

test('every street furniture kind, short and long, both paints, validates on both tiers', () => {
  for (const kind of ['bench', 'bin', 'hydrant', 'bollard', 'news_box', 'parking_meter', 'bus_shelter', 'bike_rack']) for (const length of [0.6, 1.8, 6]) for (const backrest of [true, false]) for (const tier of ['low', 'high'] as GpuTier[]) {
    const part = buildPart({ family: 'street_furniture', params: { kind, length, paint: backrest ? 'green' : 'red', backrest }, seed: 3 }, { tier });
    const r = validatePart(part, { determinism: false });
    assert.ok(r.ok, `${kind}/${length}/${backrest}/${tier}: ${r.checks.filter(c => !c.ok).map(c => `${c.id}: ${c.detail}`).join(' | ')}`);
  }
});

test('draw fitting never folds a material into an atlas one (signs, posters keep their own UVs)', () => {
  for (const s of ['b35-woodward-row', 'g07-mixed-use', 'g02-brick-office', 'g10-corner-office']) for (const tier of ['low', 'high'] as GpuTier[]) for (const roof of ['flat', 'mansard', 'gable']) {
    const base = defaultRecipe('building', 1);
    const part = buildPart({ ...base, params: { ...base.params, roof, base: 'storefront', awning: 'red', rooftop: 'water_tank', wall: s.startsWith('g02') ? 'brick_red' : 'limestone' } }, { tier });
    for (const [from, to] of Object.entries(part.remaps)) assert.ok(!['b_sign', 'b_ad_panel'].includes(to), `${s}/${tier}/${roof}: ${from} folded into atlas ${to}`);
  }
});

test('random recipes stay closed, in budget, socketed and symmetric (seeded fuzz)', () => {
  const rnd = seeded(2026);
  for (const f of FAMILIES) for (let i = 0; i < 18; i++) {
    const params: Record<string, number | string | boolean> = {};
    for (const d of f.params) params[d.key] = d.kind === 'number' ? d.min + rnd() * (d.max - d.min) : d.kind === 'choice' ? d.options[Math.floor(rnd() * d.options.length)] : rnd() < 0.5;
    const tier: GpuTier = i % 2 ? 'high' : 'low';
    const part = buildPart({ family: f.id, params, seed: i }, { tier });
    const r = validatePart(part, { determinism: false });
    assert.ok(r.ok, `${f.id} ${JSON.stringify(part.recipe.params)}: ${r.checks.filter(c => !c.ok).map(c => `${c.id}: ${c.detail}`).join(' | ')}`);
  }
});

test('deterministic: same recipe, same hash; params and seed change it', () => {
  const r: PartRecipe = { family: 'blade', params: { runes: 6, palette: 'stalker' }, seed: 11 };
  const a = buildPart(r), b = buildPart(JSON.parse(JSON.stringify(r)));
  assert.equal(a.hash, b.hash);
  assert.match(a.hash, /^[0-9a-f]{16}$/);
  assert.notEqual(buildPart({ ...r, seed: 12 }).hash, a.hash, 'runes are seeded');
  assert.notEqual(buildPart({ ...r, params: { ...r.params, length: 0.5 } }).hash, a.hash);
  assert.notEqual(buildPart(r, { tier: 'high' }).hash, a.hash, 'the tier is part of the identity');
  // and the GLB bytes are identical too
  assert.deepEqual(exportGlb(a), exportGlb(b));
});

test('params are clamped, snapped and filled; unknown keys dropped', () => {
  const fam = getFamily('blade')!;
  const p = normalizeParams(fam, { length: 9, width: 0.0311, shape: 'spiral', bogus: 1, fuller: 'yes' as unknown as boolean });
  assert.equal(p.length, 1.8);
  assert.equal(p.width, 0.03);
  assert.equal(p.shape, 'leaf');
  assert.equal(p.fuller, true);
  assert.ok(!('bogus' in p));
});

test('the checks catch holes, slivers and inside-out shells', () => {
  const box = weld(piece('box', 'steel', bevelBox(0.1, 0.1, 0.1, 0.01)));
  assert.equal(openEdges(box), 0);
  assert.ok(shellVolume(box) > 0);
  const holed = { ...box, indices: box.indices.slice(3) };
  assert.ok(openEdges(holed) > 0, 'a missing triangle opens edges');
  const flipped = { ...box, indices: Uint32Array.from(box.indices, (_v, i) => box.indices[i - (i % 3) + [0, 2, 1][i % 3]]) };
  assert.ok(shellVolume(flipped) < 0, 'reversed winding has negative volume');
  const sliver = { ...box, indices: Uint32Array.from([...box.indices, 0, 0, 1]) };
  assert.equal(degenerateTris(sliver), 1);
});

test('primitives are watertight: loft caps, lathe poles, sweep tips, ear-clipped concave caps', () => {
  const shells = [
    lathe([[0, 0], [0.1, 0.02], [0.05, 0.2], [0, 0.25]], 12),
    sweep([[0, 0, 0], [0, 0.5, 0.05], [0, 1, 0.2]], (i) => i === 2 ? [[0, 0]] : circle(8, 0.05)),
    loft([[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0.5, 0.4, 0], [0, 1, 0]].map(p => p as [number, number, number]), [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0.5, 0.4, 1], [0, 1, 1]].map(p => p as [number, number, number])]),
  ];
  for (const s of shells) { const w = weld(piece('s', 'steel', s)); assert.equal(openEdges(w), 0); assert.ok(shellVolume(w) > 0); assert.equal(degenerateTris(w), 0); }
  assert.equal(earClip([[0, 0], [2, 0], [2, 2], [1, 0.5], [0, 2]]).length, 3);
});

test('draw fitting folds gem into glow and trim into the main metal', () => {
  const tris = new Map([['steel', 900], ['gold', 80], ['leather', 200], ['glow_stalker', 120], ['gem_stalker', 16]]);
  const remaps = fitDraws(tris, 3);
  assert.equal(remaps.gem_stalker, 'glow_stalker');
  assert.equal(remaps.gold, 'steel');
  assert.equal(new Set([...tris.keys()].map(k => remaps[k] ?? k)).size, 3);
});

test('LODs get lighter and stay inside their share of the budget', () => {
  for (const f of FAMILIES) {
    const part = buildPart(defaultRecipe(f.id));
    const b = BUDGETS[part.budgetClass].low;
    part.lods.forEach((l, i) => assert.ok(l.triangles <= b.triangles * LOD_SHARE[i], `${f.id} LOD${i}`));
    assert.ok(part.lods[2].triangles < part.lods[0].triangles, f.id);
  }
});

test('sockets: blades have grip/sheath/tip; a greatsword is two-handed; frames are unit quaternions', () => {
  const dagger = buildPart({ family: 'blade', params: { length: 0.35 }, seed: 1 });
  assert.deepEqual(dagger.sockets.map(s => s.name), ['grip', 'sheath', 'hip', 'tip']);
  const grip = dagger.sockets[0];
  assert.deepEqual(grip.quat.map(v => Math.round(v * 1e6) / 1e6), [0, 0, 0, 1]);
  const great = buildPart({ family: 'blade', params: { length: 1.5, grip: 0.3 }, seed: 1 });
  assert.ok(great.sockets.some(s => s.kind === 'grip_off'));
  assert.ok(great.sockets.some(s => s.kind === 'back'));
  assert.equal(great.budgetClass, 'large');
  for (const s of great.sockets) assert.ok(Math.abs(Math.hypot(...s.quat) - 1) < 1e-9);
  const tip = great.sockets.find(s => s.name === 'tip')!;
  assert.ok(Math.abs(tip.pos[1] - great.bounds.max[1]) < 0.01, 'tip socket at the blade tip');
});

test('GLB: valid container, MSFT_lod, socket nodes, moving lid pivoted at its socket', () => {
  const { manifest, glb, part } = makePart({ family: 'chest', params: { style: 'chest', bands: 2 }, seed: 1 });
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67);
  assert.equal(dv.getUint32(8, true), glb.byteLength);
  assert.equal(glb.byteLength % 4, 0);
  const json = readGlbJson(glb);
  assert.equal(json.asset.version, '2.0');
  assert.ok(json.extensionsUsed.includes('MSFT_lod'));
  const lod0 = json.nodes.find((n: any) => n.name === 'LOD0');
  assert.equal(lod0.extensions.MSFT_lod.ids.length, 2);
  const lid = json.nodes.find((n: any) => n.name === 'lid');
  assert.deepEqual(lid.translation, part.sockets.find(s => s.name === 'lid')!.pos);
  assert.ok(json.nodes.some((n: any) => n.name === 'socket_ground' && n.extras.socket === 'ground'));
  assert.equal(json.nodes.find((n: any) => n.name === 'part').extras.plajahPart.hash, part.hash);
  // index count per LOD matches the build
  const tris = (meshName: string) => json.meshes.filter((m: any) => m.name === meshName || m.name.endsWith(`_${meshName}`)).flatMap((m: any) => m.primitives).reduce((s: number, p: any) => s + json.accessors[p.indices].count / 3, 0);
  assert.equal(tris('LOD0'), part.lods[0].triangles);
  assert.equal(manifest.format, MANIFEST_FORMAT);
  assert.equal(manifest.id, `chest-${part.hash.slice(0, 12)}`);
  assert.deepEqual(manifest.groups.map(g => g.name), ['lid']);
});

test('the GLB loads in three.js GLTFLoader with the same triangles and sockets', async () => {
  const { glb, part } = makePart({ family: 'lantern', params: {}, seed: 1 });
  const gltf: any = await new Promise((ok, bad) => new GLTFLoader().parse(glb.slice().buffer, '', ok, bad));
  let tris = 0;
  gltf.scene.getObjectByName('LOD0').traverse((o: any) => { if (o.isMesh) tris += o.geometry.index.count / 3; });
  assert.equal(tris, part.lods[0].triangles);
  for (const s of part.sockets) assert.ok(gltf.scene.getObjectByName(`socket_${s.name}`), s.name);
  assert.ok(gltf.scene.getObjectByName('handle'), 'moving handle node');
  assert.equal(gltf.scenes.length, 2, 'LOD1/LOD2 reachable without MSFT_lod');
});

test('three adapter: a LOD with three levels, shared materials, sockets, a swinging handle', () => {
  const part = buildPart(defaultRecipe('lantern'));
  const obj = partObject(part, THREE);
  assert.equal(obj.levels.length, 3);
  assert.ok(obj.getObjectByName('socket_light'));
  const again = partObject(part, THREE);
  const matOf = (o: any) => { let m: any; o.traverse((x: any) => { if (!m && x.isMesh) m = x.material; }); return m; };
  assert.equal(matOf(obj), matOf(again), 'materials are shared across parts');
  setGroupAngle(obj, 'handle', 0.7);
  const handles: any[] = []; obj.traverse((o: any) => { if (o.name === 'handle') handles.push(o); });
  assert.equal(handles.length, 3);
  assert.ok(handles.every(h => Math.abs(h.rotation.x - 0.7) < 1e-9));
});

test(`request words → recipe: "${REQUEST}"`, () => {
  const r = parsePartRequest(REQUEST)!;
  assert.equal(r.family.id, 'blade');
  assert.equal(r.recipe.params.blade, 'bone');
  assert.equal(r.recipe.params.length, 0.4);
  assert.equal(r.recipe.params.palette, 'stalker');
  assert.ok(Number(r.recipe.params.runes) >= 4);
  assert.match(r.notes.join(' '), /no item tiers/);
  assert.equal(parsePartRequest(REQUEST)!.recipe.seed, r.recipe.seed, 'same words, same seed');
  assert.match(r.label, /Bone (dagger|shortsword), 40 cm/);

  assert.equal(familyFor('a hexagonal lantern, 30 cm'), getFamily('lantern'));
  const lan = parsePartRequest('a hexagonal lantern, 30 cm')!;
  assert.equal(lan.recipe.params.style, 'hex');
  assert.equal(lan.recipe.params.height, 0.3);
  assert.equal(parsePartRequest('bearded axe 70cm')!.recipe.params.head, 'bearded');
  assert.equal(parsePartRequest('oak longbow')!.recipe.params.style, 'longbow');
  assert.equal(parsePartRequest('a crystal wand')!.recipe.params.head, 'crystal');
  assert.equal(parsePartRequest('star amulet for the game')!.recipe.params.style, 'amulet');
  assert.equal(parsePartRequest('a sunset over the sea'), null);
});

test('part or picture: "image of a dagger" stays an image; sizes, 3D words and the Studio make parts', () => {
  assert.equal(wantsPart('an image of a dagger'), false);
  assert.equal(wantsPart('poster with a sword'), false);
  assert.equal(wantsPart(REQUEST), true);
  assert.equal(wantsPart('3d lantern prop'), true);
  assert.equal(wantsPart('lantern', 'studio'), true);
  assert.equal(wantsPart('lantern'), false, 'a bare noun in Photos is still a picture');
});

test('Make: the request plans one free, local part step and runs to a checked GLB', async () => {
  const plan = ruleParse(REQUEST, { source: 'aria' });
  assert.deepEqual(plan.steps.map(s => s.kind), ['part']);
  assert.match(plan.reply, /from code on this device: free/);
  const priced = routePlan(plan, 'cloud', NO_LOCAL);
  assert.equal(priced.steps[0].where, 'local', 'a part runs here even in Cloud mode and on the web');
  assert.equal(priced.totalCredits, 0);
  assert.equal(priced.needsApproval, false);
  const made: string[] = [];
  const fail = async () => { throw new Error('should not be called'); };
  const executors: Executors = { local: withParts(fail, m => { made.push(m.manifest.id); }), cloud: fail };
  const run = await runPlan(newRun('r1', REQUEST, 'aria', priced, 1), { executors, ctx: { source: 'aria' }, approved: false });
  assert.equal(run.status.s1, 'done', run.errors.s1);
  const out = run.outputs[0];
  assert.equal(out.mime, 'model/gltf-binary');
  assert.ok(out.part && out.part.checks.every(c => c.ok));
  assert.deepEqual(made, [out.part!.id]);
  assert.equal(run.creditsSpent, 0);
});

test('Make: a model planner part step is clamped; an unknown family is refused', () => {
  const ok = parsePlanJson('{"title":"Axe","reply":"ok","steps":[{"id":"a","kind":"part","label":"axe","part":{"family":"haft","params":{"length":7,"head":"laser"}}}]}', { source: 'studio' })!;
  assert.equal(ok.steps[0].part!.params.length, 2);
  assert.equal(ok.steps[0].part!.params.head, 'axe');
  assert.equal(parsePlanJson('{"steps":[{"kind":"part","part":{"family":"spaceship"}}]}', { source: 'studio' }), null);
});

test('Make: "another take" re-seeds; "make it 60 cm" resizes', () => {
  const plan = ruleParse(REQUEST, { source: 'aria' });
  const seed = plan.steps[0].part!.seed;
  const a = revisePlan(plan, 'another take please');
  assert.equal(a.plan.steps[0].part!.seed, seed + 1);
  const b = revisePlan(plan, 'make it 60 cm');
  assert.equal(b.plan.steps[0].part!.params.length, 0.6);
  assert.ok(b.understood);
});

test('shelf: grouped Weapons → Cosmetics → Props, families in order, newest first; search and filters', async () => {
  const { groupShelf, shelfCounts, memoryShelf, shelfItem, familyOfId } = await import('../services/make/partShelf');
  const mk = (text: string, t: number) => {
    const req = parsePartRequest(text)!;
    const p = buildPart(req.recipe);
    return { ...shelfItem(`${p.family.id}-${p.hash.slice(0, 12)}`, p.name, t)!, recipe: p.recipe };
  };
  const items = [mk('hexagonal lantern 30 cm', 1), mk('bone dagger 40 cm 3d', 2), mk('greatsword 150 cm 3d', 5), mk('star amulet 3d', 3), mk('oak longbow 3d', 4)];
  const g = groupShelf(items);
  assert.deepEqual(g.map(x => x.label), ['Weapons', 'Cosmetics', 'Props']);
  assert.deepEqual(g[0].families.map(f => f.family), ['blade', 'bow']);
  assert.deepEqual(g[0].families[0].items.map(i => i.updatedAt), [5, 2], 'newest first');
  assert.deepEqual(groupShelf(items, { text: 'dagger' }).flatMap(x => x.families.flatMap(f => f.items.map(i => i.name))), [items[1].name]);
  assert.deepEqual(groupShelf(items, { category: 'prop' }).map(x => x.label), ['Props']);
  assert.equal(groupShelf(items, { text: 'cosmetics' })[0].label, 'Cosmetics');
  assert.deepEqual(shelfCounts(items).byCat, { all: 5, weapon: 3, prop: 1, cosmetic: 1 });
  assert.equal(familyOfId('blade-0123456789ab'), 'blade');
  assert.equal(shelfItem('spaceship-0123', 'x', 1), null, 'unknown families are left off the shelf');
  const shelf = memoryShelf(items);
  assert.equal((await shelf.list()).length, 5);
  assert.deepEqual((await shelf.load(items[1].id))!.recipe, items[1].recipe);
});
