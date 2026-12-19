import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildPart } from '../../../playkit/parts/build';
import { primGeometry } from '../../../playkit/parts/three';
import { createPhotorealWebGLArchMaterials, loadPhotorealSkyEnv } from '../../../playkit/parts/photorealArchMaterials';
import type { PartRecipe } from '../../../playkit/parts/types';
import { getIronportTowerCatalog325 } from '../../../services/architecture/ironportTowerCatalog';
import { getIndustrialCatalog200 } from '../../../services/architecture/industrialCatalog';
import { getCulturalCatalog80 } from '../../../services/architecture/culturalCatalog';

type LabGroup =
  | 'all'
  | 'detroit_nyc'
  | 'singapore_china'
  | 'london_europe_deco'
  | 'deco_gothic_1920s_40s'
  | 'catholic_cathedrals'
  | 'industrial_100'
  | 'warehouse_port_rail_100'
  | 'cultural_80';

interface LabModel {
  id: string;
  group: Exclude<LabGroup, 'all'>;
  groupLabel: string;
  badge: string;
  name: string;
  meta: string;
  detail: string;
  disableCrownLed: boolean;
  recipe: PartRecipe;
}

function loadAllModels(): LabModel[] {
  const out: LabModel[] = [];

  for (const t of getIronportTowerCatalog325()) {
    const colLabel = t.collection === 'catholic_cathedrals'
      ? 'Cathedral'
      : t.collection === 'deco_gothic_1920s_40s'
        ? '1920s–40s Deco/Gothic'
        : t.collection === 'singapore_china'
          ? 'Singapore/China'
          : t.collection === 'london_europe_deco'
            ? 'London/EU/Deco'
            : 'Detroit×NYC';
    out.push({
      id: t.id,
      group: t.collection,
      groupLabel: colLabel,
      badge: t.district,
      name: t.name,
      meta: `${t.era} · ${t.recipe.params.floors}F · ${Math.round(t.structural.totalHeightM + Number(t.recipe.params.spireH || 0))}m`,
      detail: `${t.neighborhood} · ${t.tagline} · B${t.recipe.params.basementLevels} foundation`,
      disableCrownLed: false,
      recipe: t.recipe,
    });
  }

  for (const ind of getIndustrialCatalog200()) {
    const isWhs = ind.collection === 'warehouse_port_rail_100';
    out.push({
      id: ind.id,
      group: ind.collection,
      groupLabel: isWhs ? 'Warehouse/Port/Rail' : 'Industrial',
      badge: ind.zone.replace(/_/g, ' '),
      name: ind.name,
      meta: `${ind.archetype.replace(/_/g, ' ')} · ${ind.w}×${ind.d}m · ~${ind.approxHeightM}m`,
      detail: `Preferred district: ${ind.preferredDistrict} · Photoreal corrugated/concrete/brick/steel closed shell`,
      disableCrownLed: true,
      recipe: ind.recipe,
    });
  }

  for (const cul of getCulturalCatalog80()) {
    out.push({
      id: cul.id,
      group: 'cultural_80',
      groupLabel: 'Arts & Culture',
      badge: cul.sector.replace(/_/g, ' '),
      name: cul.name,
      meta: `${cul.archetype.replace(/_/g, ' ')} · ${cul.w}×${cul.d}×${cul.h}m`,
      detail: `Civic Riverfront sector: ${cul.sector.replace(/_/g, ' ')} · Mediterranean limestone, timber, bronze & glass`,
      disableCrownLed: true,
      recipe: cul.recipe,
    });
  }

  return out;
}

const MODELS = loadAllModels();
const TABS: Array<[LabGroup, string, boolean?]> = [
  ['all', `All Models (${MODELS.length})`, true],
  ['industrial_100', 'Industrial (100)'],
  ['warehouse_port_rail_100', 'Warehouse / Port (100)'],
  ['cultural_80', 'Arts & Culture (80)'],
  ['catholic_cathedrals', 'Cathedrals (25)'],
  ['deco_gothic_1920s_40s', '1920s–40s Deco (100)'],
  ['detroit_nyc', 'Detroit × NYC (100)'],
  ['singapore_china', 'SG / China (50)'],
  ['london_europe_deco', 'London / EU (50)'],
];

let activeGroup: LabGroup = 'all';
let searchText = '';
let selectedId = new URLSearchParams(location.search).get('id') || 'IND-001';
let todMode: 'noon' | 'golden' | 'night' = 'noon';
let xray = false;
let spin = true;
let lodIdx: 0 | 1 | 2 = 0;

const viewport = document.getElementById('viewport')!;
const tabsEl = document.getElementById('tabs')!;
const listEl = document.getElementById('list')!;
const countEl = document.getElementById('count')!;
const searchEl = document.getElementById('search') as HTMLInputElement;
const infoSub = document.getElementById('infoSub')!;
const infoTitle = document.getElementById('infoTitle')!;
const infoMeta = document.getElementById('infoMeta')!;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.4, 2400);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

const hemi = new THREE.HemisphereLight(0xe4f1ff, 0x52565e, 0.8);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff6e8, 2.8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
scene.add(sun);
const rim = new THREE.DirectionalLight(0x8ec2ff, 0.5);
rim.position.set(-140, 95, -140);
scene.add(rim);

const groundMat = new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.9, metalness: 0.04 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(280, 56, 0x3b587f, 0x2a3342);
grid.position.y = 0.04;
scene.add(grid);

let modelRoot = new THREE.Group();
scene.add(modelRoot);
let disposeSky: (() => void) | null = null;
let currentMats: ReturnType<typeof createPhotorealWebGLArchMaterials> | null = null;
let currentDisposables: Array<THREE.BufferGeometry | THREE.Material> = [];

function applyLighting() {
  const isGold = todMode === 'golden';
  const isNight = todMode === 'night';
  scene.background = new THREE.Color(isNight ? 0x0b1220 : isGold ? 0x2b3648 : 0x72a3d4);
  scene.fog = new THREE.FogExp2(isNight ? 0x0d1526 : isGold ? 0x3e4b62 : 0x99bce0, 0.0008);
  renderer.toneMappingExposure = isNight ? 1.15 : isGold ? 1.08 : 1.02;
  hemi.color.setHex(isNight ? 0x45608a : isGold ? 0xd8e4fb : 0xe4f1ff);
  hemi.groundColor.setHex(isNight ? 0x161c28 : isGold ? 0x483b32 : 0x52565e);
  hemi.intensity = isNight ? 0.34 : isGold ? 0.65 : 0.80;
  sun.color.setHex(isNight ? 0x6f94d6 : isGold ? 0xffc682 : 0xfff8ec);
  sun.intensity = isNight ? 0.55 : isGold ? 3.1 : 2.9;
  sun.position.set(150, isNight ? 130 : isGold ? 82 : 210, 150);
  groundMat.color.setHex(isNight ? 0x1e2430 : isGold ? 0x444750 : 0x5a606a);
  currentMats?.setAtmosphere?.(isNight ? 1.0 : isGold ? 0.25 : 0.02, 0.0, 0.0);

  void loadPhotorealSkyEnv(renderer, isGold || isNight, '/games/apex/tex/').then((sky) => {
    disposeSky?.();
    disposeSky = sky.dispose;
    scene.environment = sky.envMap;
    if (!isNight) scene.background = sky.bgTex;
    scene.backgroundBlurriness = 0.03;
  });
}

function fitCamera(bounds: { min: [number, number, number]; max: [number, number, number] }) {
  const sx = bounds.max[0] - bounds.min[0];
  const sz = bounds.max[2] - bounds.min[2];
  const hMax = Math.max(8, bounds.max[1]);
  const hMin = xray ? Math.min(0, bounds.min[1]) : 0;
  const sy = Math.max(8, hMax - hMin);
  const radius = Math.max(sx, sz, sy) * 0.62;
  const dist = Math.max(24, radius * 2.35);
  const yMid = (hMax + hMin) * 0.45;
  camera.position.set(dist * 0.72, yMid + dist * 0.28, dist * 0.78);
  camera.near = Math.max(0.2, dist * 0.005);
  camera.far = Math.max(2000, dist * 16);
  camera.updateProjectionMatrix();
  controls.target.set(0, yMid, 0);
  controls.update();

  const sd = Math.max(45, radius * 2.4);
  sun.shadow.camera.left = -sd;
  sun.shadow.camera.right = sd;
  sun.shadow.camera.top = sd * 1.4;
  sun.shadow.camera.bottom = -sd * 0.6;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 900;
  sun.shadow.camera.updateProjectionMatrix();
}

let lastBounds = { min: [-20, 0, -20] as [number, number, number], max: [20, 30, 20] as [number, number, number] };

function showModel(id: string) {
  const m = MODELS.find((x) => x.id === id) ?? MODELS[0];
  selectedId = m.id;
  for (const d of currentDisposables) d.dispose();
  currentDisposables = [];
  currentMats?.dispose();
  modelRoot.clear();
  modelRoot.rotation.y = 0;

  groundMat.transparent = xray;
  groundMat.opacity = xray ? 0.26 : 1.0;
  groundMat.needsUpdate = true;

  const built = buildPart({ ...m.recipe, params: { ...m.recipe.params, includeSubterranean: true } }, { tier: 'high' });
  const lod = built.lods[Math.min(lodIdx, built.lods.length - 1)];
  const pMats = createPhotorealWebGLArchMaterials({
    texBase: '/games/apex/tex/bld/',
    nightK: todMode === 'night' ? 1.0 : todMode === 'golden' ? 0.25 : 0.02,
    envScale: 1.05,
  });
  pMats.setXrayFade(xray);
  currentMats = pMats;

  const subMats = new Map<string, THREE.MeshStandardMaterial>();
  let tris = 0;
  for (const prim of lod.prims) {
    const isSub = prim.group === 'subterranean';
    if (isSub && !xray) continue;
    const geo = primGeometry(prim, THREE) as THREE.BufferGeometry;
    currentDisposables.push(geo);
    tris += geo.index ? geo.index.count / 3 : (geo.getAttribute('position')?.count ?? 0) / 3;
    const pm = built.materials.find((x) => x.id === prim.mat);
    let mat: THREE.Material;
    if (isSub) {
      let sm = subMats.get(prim.mat);
      if (!sm) {
        sm = new THREE.MeshStandardMaterial({
          color: prim.mat === 'b_granite' ? 0xf97316 : 0x38bdf8,
          emissive: prim.mat === 'b_granite' ? 0x7c2d12 : 0x0c4a6e,
          emissiveIntensity: 0.45,
          roughness: 0.5,
        });
        subMats.set(prim.mat, sm);
        currentDisposables.push(sm);
      }
      mat = sm;
    } else {
      mat = pMats.getMaterial(prim.mat, pm);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !isSub;
    mesh.receiveShadow = !isSub;
    modelRoot.add(mesh);
  }

  lastBounds = { min: [...built.bounds.min] as [number, number, number], max: [...built.bounds.max] as [number, number, number] };
  fitCamera(lastBounds);
  infoSub.textContent = `${m.id} · ${m.groupLabel} · ${m.badge}`;
  infoTitle.textContent = m.name;
  infoMeta.textContent = `${m.meta} · ${Math.round(tris).toLocaleString()} tris (LOD${lodIdx}) — ${m.detail}`;
  renderList();
}

function getFiltered(): LabModel[] {
  const q = searchText.trim().toLowerCase();
  return MODELS.filter((m) => {
    if (activeGroup !== 'all' && m.group !== activeGroup) return false;
    if (!q) return true;
    return (
      m.id.toLowerCase().includes(q)
      || m.name.toLowerCase().includes(q)
      || m.badge.toLowerCase().includes(q)
      || m.meta.toLowerCase().includes(q)
      || m.detail.toLowerCase().includes(q)
    );
  });
}

function renderTabs() {
  tabsEl.innerHTML = '';
  for (const [key, label, wide] of TABS) {
    const b = document.createElement('button');
    b.className = `tab${wide ? ' wide' : ''}${activeGroup === key ? ' active' : ''}`;
    b.textContent = label;
    b.onclick = () => {
      activeGroup = key;
      const filt = getFiltered();
      if (filt.length && !filt.some((x) => x.id === selectedId)) showModel(filt[0].id);
      renderTabs();
      renderList();
    };
    tabsEl.appendChild(b);
  }
}

function renderList() {
  const filt = getFiltered();
  countEl.textContent = `Showing ${filt.length} of ${MODELS.length} Plajah-Built Models`;
  listEl.innerHTML = '';
  for (const m of filt) {
    const b = document.createElement('button');
    b.className = `item${m.id === selectedId ? ' active' : ''}`;
    b.innerHTML = `<div class="top"><span class="id">${m.id}</span><span class="tag">${m.groupLabel}</span></div><div class="name">${m.name}</div><div class="meta">${m.meta}</div>`;
    b.onclick = () => showModel(m.id);
    listEl.appendChild(b);
  }
}

searchEl.addEventListener('input', () => {
  searchText = searchEl.value;
  renderList();
});

const bindToggle = (id: string, fn: () => void) => document.getElementById(id)!.addEventListener('click', fn);
const setTodBtn = (mode: 'noon' | 'golden' | 'night') => {
  todMode = mode;
  document.getElementById('btnNoon')!.classList.toggle('active', mode === 'noon');
  document.getElementById('btnGolden')!.classList.toggle('active', mode === 'golden');
  document.getElementById('btnNight')!.classList.toggle('active', mode === 'night');
  applyLighting();
};
bindToggle('btnNoon', () => setTodBtn('noon'));
bindToggle('btnGolden', () => setTodBtn('golden'));
bindToggle('btnNight', () => setTodBtn('night'));
bindToggle('btnXray', () => {
  xray = !xray;
  document.getElementById('btnXray')!.classList.toggle('active', xray);
  showModel(selectedId);
});
bindToggle('btnSpin', () => {
  spin = !spin;
  document.getElementById('btnSpin')!.classList.toggle('active', spin);
});
([0, 1, 2] as const).forEach((l) => {
  bindToggle(`btnLod${l}`, () => {
    lodIdx = l;
    ([0, 1, 2] as const).forEach((k) => document.getElementById(`btnLod${k}`)!.classList.toggle('active', k === l));
    showModel(selectedId);
  });
});
bindToggle('btnReset', () => fitCamera(lastBounds));
const stepSel = (dir: number) => {
  const filt = getFiltered();
  if (!filt.length) return;
  const idx = Math.max(0, filt.findIndex((x) => x.id === selectedId));
  showModel(filt[(idx + dir + filt.length) % filt.length].id);
};
bindToggle('btnPrev', () => stepSel(-1));
bindToggle('btnNext', () => stepSel(1));

function resize() {
  const w = Math.max(320, viewport.clientWidth);
  const h = Math.max(240, viewport.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', resize);
resize();
applyLighting();
renderTabs();
showModel(selectedId);

// Expose helper for Playwright lab verification captures
(window as unknown as Record<string, unknown>).archLab = {
  total: MODELS.length,
  select: (id: string) => showModel(id),
  setGroup: (g: LabGroup) => { activeGroup = g; renderTabs(); renderList(); },
  setTod: (m: 'noon' | 'golden' | 'night') => setTodBtn(m),
  setXray: (v: boolean) => { xray = v; document.getElementById('btnXray')!.classList.toggle('active', v); showModel(selectedId); },
  setSpin: (v: boolean) => { spin = v; document.getElementById('btnSpin')!.classList.toggle('active', v); },
};

function tick() {
  requestAnimationFrame(tick);
  if (spin) modelRoot.rotation.y += 0.003;
  controls.update();
  renderer.render(scene, camera);
}
tick();
