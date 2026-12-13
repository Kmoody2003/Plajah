// Plajah 3D Asset Lab (docs/plajah-3d-asset-pipeline.md §7): the phase-1 proof of the home-grown asset pipeline.
//   Materials — the tiled PBR library generated in code (px/m and generation time per set)
//   Building  — a building recipe read off an Ironport design sheet: LODs, baked facade impostor, sheet-vs-build score
//   Trees     — the urban species grown by services/vegetation: near / coarse / impostor
//   Block     — a street: buildings + sidewalks + street trees, the scene that drops into Apex
// Everything is built in the page. Headless hooks on window.assetLab (scripts/asset-lab-shots.mjs).
//   npx vite --config parts-lab.vite.config.mjs → http://127.0.0.1:4394/asset-lab.html
import * as THREE from 'three/webgpu';
import { color, float, mix, positionLocal, smoothstep } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MATERIAL_DEFS, type MaterialId } from '../../playkit/materials/texgen';
import { materialMaps, materialSet } from '../../playkit/materials/library';
import { tiledMaterial } from '../../playkit/materials/tsl';
import { buildPart, type BuiltPart } from '../../playkit/parts/build';
import { validatePart } from '../../playkit/parts/validate';
import { partObject } from '../../playkit/parts/three';
import { archMaterialMaker, bakeFacadeImpostor, partTextureSets } from '../../playkit/parts/architecture';
import { buildCityBlock, type CityBlock, type Lot } from '../../playkit/parts/block';
import { layStreetFurniture } from '../../playkit/parts/street';
import { IRONPORT_SHEETS, type SheetRecipe } from '../../playkit/parts/sheets/ironport';
import type { PartRecipe } from '../../playkit/parts/types';
import { Forest, type TreeSpot } from '../../services/vegetation/trees/forest';
import { syncLeafLight } from '../../services/vegetation/trees/material';
import { URBAN_TREES, prepareUrbanTrees } from '../../services/vegetation/catalog/urban';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const qs = new URLSearchParams(location.search);
const TIER = (qs.get('tier') === 'low' ? 'low' : 'high') as 'low' | 'high';

// ── renderer, sky, sun ─────────────────────────────────────────────────────────────────────
const view = document.getElementById('view')!;
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 4000);
camera.position.set(30, 14, 38);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 6, 0);
controls.enableDamping = true;

// sky: a clear midday dome (the reference stills' light: high sun, blue zenith, pale horizon)
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
const up: N = positionLocal.normalize().y;
skyMat.colorNode = mix(mix(color(0xc4d3de), color(0x4f86c6), smoothstep(float(0.0), float(0.55), up)), color(0x77756c), smoothstep(float(0.0), float(-0.15), up));
const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), skyMat);
sky.name = 'sky';
const envScene = new THREE.Scene(); envScene.add(sky.clone());
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(envScene as N, 0.02, 0.1, 4000).texture; // far must reach the 1800 m sky dome
scene.environmentIntensity = 1.0;
scene.add(sky);
const sun = new THREE.DirectionalLight(0xfff4e6, 3.2);
sun.position.set(-60, 90, 45);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xc9dcf0, 0x6b6558, 0.35));

// ── UI ────────────────────────────────────────────────────────────────────────────────────
const ui = document.getElementById('ui')!;
ui.innerHTML = `<h1>Plajah 3D Asset Lab</h1>
<div class="tabs">${['materials', 'building', 'trees', 'block'].map((m) => `<button data-m="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div>
<div id="opts"></div><div id="stats">loading…</div>`;
const opts = document.getElementById('opts')!, statsEl = document.getElementById('stats')!;
const setStats = (s: string) => { statsEl.textContent = s; };
ui.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => { b.onclick = () => void mode(b.dataset.m as Mode); });

type Mode = 'materials' | 'building' | 'trees' | 'block';
let content = new THREE.Group(); scene.add(content);
let forest: Forest | null = null, block: CityBlock | null = null, curLod: THREE.LOD | null = null, curPart: BuiltPart | null = null, impostor: THREE.Mesh | null = null;
let busy: Promise<unknown> = Promise.resolve();

function clear() {
  scene.remove(content);
  content.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.name !== 'keep') m.geometry?.dispose(); });
  content = new THREE.Group(); scene.add(content);
  forest = null; block?.dispose(); block = null; curLod = null; curPart = null; impostor = null;
  (document.getElementById('compare') as HTMLElement).style.display = 'none';
}

async function mode(m: Mode, arg?: string) {
  ui.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  clear(); opts.innerHTML = ''; setStats('building…');
  if (m === 'materials') busy = showMaterials();
  if (m === 'building') busy = showBuilding(arg ?? IRONPORT_SHEETS[1].id);
  if (m === 'trees') busy = showTrees();
  if (m === 'block') busy = showBlock();
  await busy;
}

// ── ground pieces ─────────────────────────────────────────────────────────────────────────
async function ground(size = 400) {
  const [asphalt, walk] = await Promise.all([materialMaps('asphalt', TIER), materialMaps('concrete_sidewalk', TIER)]);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), tiledMaterial(asphalt, { space: 'worldXZ' }));
  g.receiveShadow = true; content.add(g);
  return { asphalt, walk };
}

// ── materials ───────────────────────────────────────────────────────────────────────────
async function showMaterials() {
  const ids = Object.keys(MATERIAL_DEFS) as MaterialId[];
  const t0 = performance.now();
  const maps = await materialSet(ids, TIER);
  const rows: string[] = [];
  ids.forEach((id, i) => {
    const m = maps.get(id)!, def = MATERIAL_DEFS[id];
    const leaf = id === 'leaf';
    const mat = tiledMaterial(m, { macro: 0.2, alphaTest: leaf ? 0.4 : undefined, side: leaf ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: id === 'glass' ? 1.6 : 1 });
    // each swatch: a 2 m slab tilted toward the camera, with a sphere for the specular read
    const x = (i % 6) * 3 - 7.5, z = Math.floor(i / 6) * 3.4 - 3.4;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 0.1), mat);
    slab.position.set(x, 1.4, z); slab.rotation.x = -0.35; slab.castShadow = slab.receiveShadow = true;
    content.add(slab);
    rows.push(`${id.padEnd(18)} ${String(m.size).padStart(4)}px ${String(Math.round(m.density)).padStart(4)} px/m  ${m.ms ? m.ms + ' ms' : 'cached'}  ${def.tile.join('×')} m`);
  });
  const sphereMat = tiledMaterial(maps.get('brick_red')!, {});
  const s = new THREE.Mesh(new THREE.SphereGeometry(1.2, 64, 32), sphereMat); s.position.set(10.5, 1.4, 3.4); s.castShadow = true; content.add(s);
  await ground(80);
  camera.position.set(0, 7.5, 12); controls.target.set(0, 1, 0);
  setStats(`tier ${TIER}, ${ids.length} sets in ${Math.round(performance.now() - t0)} ms (cache or workers)\n` + rows.join('\n'));
}

// ── building ─────────────────────────────────────────────────────────────────────────────
async function showBuilding(id: string) {
  const sr = IRONPORT_SHEETS.find((s) => s.id === id) ?? IRONPORT_SHEETS[0];
  opts.innerHTML = `<label>Sheet</label><select id="sheetSel">${IRONPORT_SHEETS.map((s) => `<option value="${s.id}" ${s.id === sr.id ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
  <label>LOD</label><select id="lodSel"><option value="0">LOD0 full</option><option value="1">LOD1</option><option value="2">LOD2</option><option value="3">Facade impostor</option></select>
  <label><input type="checkbox" id="cmpChk" checked> Compare with the sheet</label>`;
  (document.getElementById('sheetSel') as HTMLSelectElement).onchange = (e) => void mode('building', (e.target as HTMLSelectElement).value);
  (document.getElementById('lodSel') as HTMLSelectElement).onchange = (e) => setLod(+(e.target as HTMLSelectElement).value);
  await ground();
  const t0 = performance.now();
  const part = buildPart(sr.recipe, { tier: TIER });
  const t1 = performance.now();
  const rep = validatePart(part, { determinism: false });
  const maps = await materialSet(partTextureSets([part]), TIER);
  const lod = partObject(part, THREE, { material: archMaterialMaker(maps) as N }) as THREE.LOD;
  lod.autoUpdate = false;
  content.add(lod);
  curLod = lod; curPart = part;
  const [W, H] = [part.bounds.max[0] - part.bounds.min[0], part.bounds.max[1] - part.bounds.min[1]];
  camera.position.set(W * 0.55, H * 0.45, W * 1.05 + 12); controls.target.set(0, H * 0.4, 0);
  setLod(0);
  const tb = performance.now();
  const imp = await bakeFacadeImpostor(renderer, lod.levels[0].object, part.bounds);
  impostor = new THREE.Mesh(imp.geometry, imp.material); impostor.castShadow = true; impostor.visible = false; content.add(impostor);
  const bakeMs = performance.now() - tb;
  setStats([
    sr.name, part.name, `hash ${part.hash.slice(0, 12)}`,
    `build ${Math.round(t1 - t0)} ms · impostor bake ${Math.round(bakeMs)} ms (${imp.density.toFixed(1)} px/m)`,
    `triangles ${part.lods.map((l) => l.triangles).join(' / ')} / 10`, `draws ${part.lods.map((l) => l.draws).join(' / ')} / 1`,
    `checks: ${rep.ok ? 'all pass' : rep.checks.filter((c) => !c.ok).map((c) => c.label).join(', ')}`,
    `not drawn yet: ${sr.missing.join('; ')}`,
  ].join('\n'));
  if ((document.getElementById('cmpChk') as HTMLInputElement).checked) await compareSheet(sr, part);
}

function setLod(n: number) {
  if (!curLod) return;
  curLod.levels.forEach((l, i) => { l.object.visible = i === n; });
  if (impostor) impostor.visible = n === 3;
}

// ── sheet vs build: front elevation, orthographic, scored ─────────────────────────────────────
async function renderElevation(part: BuiltPart, obj: THREE.Object3D, wPx: number): Promise<HTMLCanvasElement> {
  const { min, max } = part.bounds, W = max[0] - min[0], H = max[1] - min[1];
  wPx = Math.ceil(wPx / 64) * 64;                       // GPU readback rows are 256-byte aligned
  const hPx = Math.round((wPx * H) / W);
  const cam = new THREE.OrthographicCamera(min[0], max[0], max[1], min[1], 0.1, 500);
  cam.position.set(0, 0, max[2] + 100); cam.lookAt(0, 0, max[2]); cam.updateMatrixWorld();
  const rt = new THREE.RenderTarget(wPx, hPx, { colorSpace: THREE.SRGBColorSpace } as N);
  const es = new THREE.Scene(); es.environment = scene.environment; es.environmentIntensity = 1.1;
  es.background = new THREE.Color(0xe4e2dc);
  const l = new THREE.DirectionalLight(0xffffff, 2.2); l.position.set(-30, 40, 80); es.add(l, new THREE.HemisphereLight(0xffffff, 0xbbb6aa, 0.9));
  const parent = obj.parent; es.add(obj);
  renderer.setRenderTarget(rt); renderer.render(es, cam); renderer.setRenderTarget(null);
  parent?.add(obj);
  const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, wPx, hPx) as Uint8Array;
  rt.dispose();
  const c = document.createElement('canvas'); c.width = wPx; c.height = hPx;
  const id = c.getContext('2d')!.createImageData(wPx, hPx); id.data.set(px); c.getContext('2d')!.putImageData(id, 0, 0);
  return c;
}

/** 0–100: aspect (25) + structure (50: floor and bay rhythm) + facade colour (25: mean Lab ΔE). */
export function elevationScore(a: HTMLCanvasElement, b: HTMLCanvasElement): { score: number; aspect: number; edges: number; colour: number } {
  const w = 192;
  const grab = (c: HTMLCanvasElement, h: number) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const x = t.getContext('2d')!; x.drawImage(c, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
  const ra = a.width / a.height, rb = b.width / b.height;
  const aspect = Math.max(0, 1 - Math.abs(Math.log(ra / rb)) * 2);
  const h = Math.round(w / ra);
  const A = grab(a, h), B = grab(b, h);
  const lum = (d: Uint8ClampedArray) => { const o = new Float32Array(w * h); for (let i = 0; i < w * h; i++) o[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]; return o; };
  // structure = the facade's rhythm: where the floors (horizontal edges, profiled down the height) and the bays
  // (vertical edges, profiled across the width) fall, compared with a small shift allowed — robust to the sheet's
  // line-art style and to a few pixels of crop error, which a pixel-by-pixel edge match is not
  const LA = lum(A), LB = lum(B);
  const prof = (L: Float32Array, rows: boolean) => {
    const n = rows ? h : w, o = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (rows) o[y] += Math.abs(L[i + w] - L[i - w]); else o[x] += Math.abs(L[i + 1] - L[i - 1]); }
    return o;
  };
  const corr = (p: Float32Array, q: Float32Array) => {
    let best = 0; const n = p.length, m = Math.round(n * 0.04);
    for (let sh = -m; sh <= m; sh++) {
      let mp = 0, mq = 0, c = 0;
      for (let i = 0; i < n; i++) { const j = i + sh; if (j < 0 || j >= n) continue; mp += p[i]; mq += q[j]; c++; }
      mp /= c; mq /= c;
      let num = 0, dp = 0, dq = 0;
      for (let i = 0; i < n; i++) { const j = i + sh; if (j < 0 || j >= n) continue; const x = p[i] - mp, y = q[j] - mq; num += x * y; dp += x * x; dq += y * y; }
      best = Math.max(best, num / Math.sqrt(dp * dq || 1));
    }
    return best;
  };
  const edges = Math.max(0, (corr(prof(LA, true), prof(LB, true)) + corr(prof(LA, false), prof(LB, false))) / 2);
  const lab = (r: number, g: number, bl: number) => { const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const R = f(r), G = f(g), Bv = f(bl); const X = (0.4124 * R + 0.3576 * G + 0.1805 * Bv) / 0.9505, Y = 0.2126 * R + 0.7152 * G + 0.0722 * Bv, Z = (0.0193 * R + 0.1192 * G + 0.9505 * Bv) / 1.089; const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116); return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))]; };
  const avg = (d: Uint8ClampedArray) => { let r = 0, g = 0, bl = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; } const n = d.length / 4; return lab(r / n, g / n, bl / n); };
  const la = avg(A), lb = avg(B);
  const colour = Math.max(0, 1 - Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]) / 40);
  return { score: Math.round(100 * (0.25 * aspect + 0.5 * edges + 0.25 * colour)), aspect, edges, colour };
}

async function compareSheet(sr: SheetRecipe, part: BuiltPart) {
  const img = new Image(); img.src = '/ironport-assets/' + sr.sheet; await img.decode().catch(() => null);
  const [x, y, w, h] = sr.front;
  const sheet = document.getElementById('cmpSheet') as HTMLCanvasElement;
  sheet.width = w; sheet.height = h; sheet.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, w, h);
  const lod0 = curLod!.levels[0].object;
  const was = lod0.visible; lod0.visible = true;
  const el = await renderElevation(part, lod0, w);
  lod0.visible = was;
  const out = document.getElementById('cmpBuild') as HTMLCanvasElement;
  out.width = el.width; out.height = el.height; out.getContext('2d')!.drawImage(el, 0, 0);
  const s = elevationScore(sheet, el);
  const box = document.getElementById('compare') as HTMLElement; box.style.display = 'block';
  (box.querySelector('.score') as HTMLElement).textContent = `Sheet vs build: ${s.score}/100  (aspect ${(s.aspect * 100).toFixed(0)}, structure ${(s.edges * 100).toFixed(0)}, colour ${(s.colour * 100).toFixed(0)})`;
  lastScore = { id: sr.id, ...s };
}
let lastScore: Record<string, unknown> | null = null;

// ── trees ───────────────────────────────────────────────────────────────────────────────
async function showTrees() {
  await ground(600);
  await prepareUrbanTrees(TIER);
  const spots: TreeSpot[] = [];
  // a row of each species near, and a grove far out so the impostors show
  URBAN_TREES.forEach((_, si) => { for (let k = 0; k < 3; k++) spots.push({ x: -14 + k * 14, y: 0, z: -si * 16, yaw: k * 1.7 + si, species: si, scale: 0.9 + 0.1 * k }); });
  for (let i = 0; i < 90; i++) spots.push({ x: -120 + (i % 15) * 17, y: 0, z: -170 - Math.floor(i / 15) * 18, yaw: i * 2.3, species: i % 3, scale: 0.85 + ((i * 37) % 10) / 30 });
  const t0 = performance.now();
  forest = new Forest(URBAN_TREES, spots, { shadows: true, variants: 2 });
  content.add(forest.group);
  const t1 = performance.now();
  await forest.bake(renderer, { environment: scene.environment, envIntensity: 0.9 });
  camera.position.set(4, 3, 26); controls.target.set(0, 6, -14);
  setStats(`urban species: ${URBAN_TREES.map((s) => s.name).join(', ')}\ngrow+mesh ${Math.round(t1 - t0)} ms · impostor bake ${Math.round(performance.now() - t1)} ms\n${spots.length} trees`);
}

// ── block: a street ──────────────────────────────────────────────────────────────────────
const variant = (r: PartRecipe, seed: number, p: Record<string, unknown>): PartRecipe => ({ family: r.family, seed, params: { ...r.params, ...p } as PartRecipe['params'] });
async function showBlock() {
  const { walk } = await ground(900);
  const S = Object.fromEntries(IRONPORT_SHEETS.map((s) => [s.id, s.recipe]));
  // north side faces the street (-Z), south side faces +Z; widths pack lot by lot with party walls between
  const northSide: PartRecipe[] = [
    variant(S['b35-woodward-row'], 1, { rooftop: 'water_tank', roof: 'mansard' }),
    variant(S['b35-woodward-row'], 41, { wall: 'brick_buff', width: 22, floors: 5, awning: 'navy', cornice: 'classic', party: 'both', rooftop: 'chimneys', roof: 'gable', pitch: 34 }),
    variant(S['g07-mixed-use'], 2, { rooftop: 'penthouse' }),
    variant(S['g02-brick-office'], 3, { width: 36, floors: 8, party: 'left', rooftop: 'water_tank', corner: 'round', cornerSide: 'right', cornerSize: 5 }),
  ];
  const southSide: PartRecipe[] = [
    variant(S['g10-corner-office'], 4, { corner: 'chamfer', cornerSize: 3.5, cornerSide: 'both' }),
    variant(S['b35-woodward-row'], 42, { wall: 'stucco', width: 12, floors: 3, awning: 'red', cornice: 'simple', window: 'single', party: 'both', piers: false, rooftop: 'chimneys', roof: 'gable_front', pitch: 40 }),
    variant(S['g07-mixed-use'], 8, { wall: 'curtain', floors: 9, base: 'lobby', balconies: 'none', width: 30, party: 'both' }),
    variant(S['b35-woodward-row'], 43, { wall: 'brick_brown', width: 26, floors: 4, awning: 'charcoal', party: 'right', roof: 'mansard' }),
  ];
  const STREET = 7, CURB = 0.3, WALK = 5;
  const lots: Lot[] = [];
  const lay = (list: PartRecipe[], side: 1 | -1) => {
    let x = -70;
    for (const r of list) { const w = Number(r.params.width); lots.push({ recipe: r, x: x + w / 2, y: 0.15, z: side * (STREET + CURB + WALK), yaw: side > 0 ? Math.PI : 0 }); x += w + 0.05; }
  };
  lay(northSide, 1); lay(southSide, -1);
  // street trees in pits along both sidewalks (planned first: the furniture keeps clear of the pits)
  const spots: TreeSpot[] = [];
  for (let x = -64, i = 0; x < 60; x += 10, i++) for (const s of [1, -1]) spots.push({ x: x + (s > 0 ? 0 : 5), y: 0.15, z: s * (STREET + CURB + 1.4), yaw: i * 1.3 + s, species: i % 4 === 3 ? 2 : 0, scale: 0.85 + ((i * 7) % 5) * 0.05 });
  // street furniture along both kerbs, merged into the block with the buildings
  const furniture = layStreetFurniture([
    { pts: [[-70, STREET + CURB], [60, STREET + CURB]], side: 1, walk: WALK },
    { pts: [[-70, -(STREET + CURB)], [60, -(STREET + CURB)]], side: -1, walk: WALK },
  ], { y: () => 0.15, clear: (x, z, r) => spots.every((t) => Math.hypot(t.x - x, t.z - z) > 0.9 + r), busEvery: 90 });
  lots.push(...furniture);
  const t0 = performance.now();
  block = await buildCityBlock(renderer, lots, { tier: TIER });
  content.add(block.group);
  // sidewalks + curbs
  const walkMat = tiledMaterial(walk, { space: 'worldXZ' });
  const curbMat = tiledMaterial((await materialMaps('cast_stone', TIER)), { space: 'uv' });
  for (const s of [1, -1]) {
    const sw = new THREE.Mesh(new THREE.BoxGeometry(220, 0.15, WALK + 2), walkMat); sw.position.set(0, 0.075, s * (STREET + CURB + (WALK + 2) / 2)); sw.receiveShadow = true; content.add(sw);
    const cb = new THREE.Mesh(new THREE.BoxGeometry(220, 0.16, CURB), curbMat); cb.position.set(0, 0.08, s * (STREET + CURB / 2)); cb.receiveShadow = cb.castShadow = true; content.add(cb);
  }
  // lane paint: double yellow centre, white edge lines
  const paint = (c: number) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.6 });
  for (const [z, c] of [[-0.12, 0xe3b52a], [0.12, 0xe3b52a], [-STREET + 0.4, 0xeeeeee], [STREET - 0.4, 0xeeeeee]] as [number, number][]) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(220, 0.12).rotateX(-Math.PI / 2), paint(c)); l.position.set(0, 0.012, z); l.receiveShadow = true; content.add(l);
  }
  // street trees in pits along both sidewalks
  await prepareUrbanTrees(TIER);
  for (let i = 0; i < 60; i++) spots.push({ x: 90 + (i % 6) * 16, y: 0, z: -60 + Math.floor(i / 6) * 15, yaw: i, species: 1, scale: 1 });
  forest = new Forest(URBAN_TREES, spots, { shadows: true, variants: 3 });
  content.add(forest.group);
  await forest.bake(renderer, { environment: scene.environment, envIntensity: 0.9 });
  const pitMat = paint(0x2b2621);
  for (const sp of spots) if (sp.y > 0) { const pit = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.02, 1.4), pitMat); pit.position.set(sp.x, 0.155, sp.z); content.add(pit); }
  camera.position.set(-52, 2.2, -2.6); controls.target.set(-10, 3.5, 0.6);
  const st = block.stats;
  setStats(`block: ${st.buildings} buildings (${st.unique} recipes)\nnear ${st.trianglesNear} tris in ${st.draws} draws · far ${st.trianglesFar} tris\nbuild ${st.buildMs} ms · impostors ${st.bakeMs} ms · total ${Math.round(performance.now() - t0)} ms\n${spots.length} trees (urban species) · ${furniture.length} pieces of street furniture`);
}

// ── loop + hooks ─────────────────────────────────────────────────────────────────────────────
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  controls.update();
  forest?.update(camera, dt);
  block?.update(camera.position);
  syncLeafLight(sun);
  renderer.render(scene, camera);
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

(window as N).assetLab = {
  mode: (m: Mode, arg?: string) => mode(m, arg),
  lod: setLod,
  cam: (x: number, y: number, z: number, tx: number, ty: number, tz: number) => { camera.position.set(x, y, z); controls.target.set(tx, ty, tz); controls.update(); },
  shot: (on = true) => document.body.classList.toggle('shot', on),
  score: () => lastScore,
  stats: () => ({ text: statsEl.textContent, block: block?.stats, info: renderer.info.render }),
  backend: () => ((renderer.backend as N).isWebGPUBackend ? 'webgpu' : 'webgl2'),
  sheets: IRONPORT_SHEETS.map((s) => s.id),
  ready: true,
};
await mode((qs.get('mode') as Mode) || 'block', qs.get('sheet') ?? undefined);
