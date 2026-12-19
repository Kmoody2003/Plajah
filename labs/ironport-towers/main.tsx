// labs/ironport-towers/main.tsx
// Standalone Photoreal 3D Showcase for ALL 200 Plajah-built Ironport Towers (IPT-001 .. IPT-200):
//   - Detroit x NYC Classics & Modern (100)
//   - Singapore & Modern China Glass-and-Steel (50)
//   - Modern London, Europe & Transatlantic Art Deco (50)
// Rendered with real 2K photographic PBR maps (/games/apex/tex/bld/tex-shared-*),
// real equirectangular photographic skyboxes (sky2_clear.jpg / sky2_golden.jpg),
// world-space weathering, 3D interior room parallax, per-pane glass waviness,
// Subterranean Foundations X-Ray, 4 Grand Circuit Construction Sites, and Council Studio.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import './lab.css';
import ArchitectureCouncilPanel from '../../components/architecture/ArchitectureCouncilPanel';
import { getIronportTowerCatalog325, type PlajahTowerSpec } from '../../services/architecture/ironportTowerCatalog';
import { buildPartSingleLod, type BuiltPart } from '../../playkit/parts/build';
import { primGeometry } from '../../playkit/parts/three';
import {
  createPhotorealWebGLArchMaterials,
  loadPhotorealSkyEnv,
} from '../../playkit/parts/photorealArchMaterials';
import { buildIronportConstructionSites, type ConstructionSiteSpec } from '../../games/apex/src/ironportConstructionSites';

type LayoutMode =
  | 'all325_skyline'
  | 'cathedrals_25'
  | 'deco_gothic_100'
  | 'sg_cn_50'
  | 'ldn_eu_50'
  | 'det_nyc_100'
  | 'all325_grid'
  | 'styles32';

type LightingMode = 'day' | 'golden' | 'night';
type CamPreset = 'overview' | 'street' | 'aerial' | 'subterranean' | 'construction';

function normGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  return g;
}

interface TowerPlacement {
  spec: PlajahTowerSpec;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  h: number;
}

function buildSkylineCluster(specs: PlajahTowerSpec[], cols: number, rows: number, step = 58): TowerPlacement[] {
  const sortedByH = [...specs].sort((a, b) => b.approxHeightM - a.approxHeightM);
  const slots: Array<{ x: number; z: number; dist: number; rotY: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const aveX = Math.floor(c / 2) * 14;
      const aveZ = Math.floor(r / 2) * 14;
      const x = (c - (cols - 1) * 0.5) * step + aveX - Math.floor(cols / 4) * 14;
      const z = (r - (rows - 1) * 0.5) * step + aveZ - Math.floor(rows / 4) * 14;
      const dist = Math.hypot(x * 0.85, z * 1.12);
      const rotY = ((r + c) % 4) * (Math.PI / 2);
      slots.push({ x, z, dist, rotY });
    }
  }
  slots.sort((a, b) => a.dist - b.dist);
  return sortedByH.map((spec, idx) => {
    const s = slots[idx];
    const p = spec.recipe.params as Record<string, any>;
    return {
      spec,
      x: s.x,
      z: s.z,
      rotY: s.rotY,
      w: Number(p.width ?? 30),
      d: Number(p.depth ?? 28),
      h: spec.approxHeightM,
    };
  });
}

function buildPlacements(catalog: PlajahTowerSpec[], layout: LayoutMode): TowerPlacement[] {
  if (layout === 'styles32') {
    const seen = new Set<string>();
    const picked: PlajahTowerSpec[] = [];
    for (const t of catalog) {
      if (!seen.has(t.style)) {
        seen.add(t.style);
        picked.push(t);
      }
    }
    return picked.map((spec, idx) => {
      const row = Math.floor(idx / 8);
      const col = idx % 8;
      const p = spec.recipe.params as Record<string, any>;
      return {
        spec,
        x: (col - 3.5) * 76 + (row % 2) * 18,
        z: (row - 1.5) * -92,
        rotY: spec.collection === 'catholic_cathedrals' ? 0 : ((idx % 2) * 0.12) - 0.06,
        w: Number(p.width ?? 30),
        d: Number(p.depth ?? 28),
        h: spec.approxHeightM,
      };
    });
  }

  if (layout === 'cathedrals_25') {
    // 5x5 Sacred Cathedral Plaza Showcase — generous 98 m spacing, all West Fronts facing +Z so every Rose Window, Portal & Spire shines!
    const cats = catalog.filter((t) => t.collection === 'catholic_cathedrals');
    const cols = 5;
    const rows = Math.ceil(cats.length / cols);
    const stepX = 94;
    const stepZ = 104;
    return cats.map((spec, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const p = spec.recipe.params as Record<string, any>;
      return {
        spec,
        x: (col - (cols - 1) * 0.5) * stepX,
        z: (row - (rows - 1) * 0.5) * stepZ,
        rotY: 0,
        w: Number(p.width ?? 48),
        d: Number(p.depth ?? 66),
        h: spec.approxHeightM,
      };
    });
  }

  if (layout === 'deco_gothic_100') {
    return buildSkylineCluster(catalog.filter((t) => t.collection === 'deco_gothic_1920s_40s'), 10, 10, 62);
  }
  if (layout === 'sg_cn_50') {
    return buildSkylineCluster(catalog.filter((t) => t.collection === 'singapore_china'), 10, 5, 64);
  }
  if (layout === 'ldn_eu_50') {
    return buildSkylineCluster(catalog.filter((t) => t.collection === 'london_europe_deco'), 10, 5, 64);
  }
  if (layout === 'det_nyc_100') {
    return buildSkylineCluster(catalog.filter((t) => t.collection === 'detroit_nyc'), 10, 10, 58);
  }

  if (layout === 'all325_grid') {
    const cols = 19;
    const rows = Math.ceil(catalog.length / cols);
    const step = 72;
    return catalog.map((spec, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const p = spec.recipe.params as Record<string, any>;
      return {
        spec,
        x: (col - (cols - 1) * 0.5) * step,
        z: (row - (rows - 1) * 0.5) * step,
        rotY: 0,
        w: Number(p.width ?? 30),
        d: Number(p.depth ?? 28),
        h: spec.approxHeightM,
      };
    });
  }

  // Default: 'all325_skyline' — ALL 325 UNIQUE MODELS densely packed Manhattan-style (19x18 = 342 slots, 52 m dense avenues)!
  return buildSkylineCluster(catalog, 19, 18, 52);
}

function getConstructionSpecs(layout: LayoutMode): ConstructionSiteSpec[] {
  const z = layout === 'styles32' ? 210
    : layout === 'cathedrals_25' ? 320
    : layout === 'sg_cn_50' || layout === 'ldn_eu_50' ? 235
    : layout === 'det_nyc_100' || layout === 'deco_gothic_100' ? 395
    : 685;
  const spread = layout === 'styles32' ? 95 : 120;
  return [
    { id: 'CONST-01', name: 'Woodward Gateway Excavation', stage: 'excavation_foundation', x: -1.5 * spread, z, w: 38, d: 32, rotY: 0, floorsTarget: 46, craneHeightM: 76, basementLevels: 4, excavationDepthM: 14.5 },
    { id: 'CONST-02', name: 'Financial Exchange Core Jump', stage: 'core_and_lower_steel', x: -0.5 * spread, z, w: 40, d: 34, rotY: 0, floorsTarget: 58, craneHeightM: 118, basementLevels: 4, excavationDepthM: 15.0 },
    { id: 'CONST-03', name: 'Midtown Steel Erection', stage: 'steel_superstructure', x: 0.5 * spread, z, w: 38, d: 32, rotY: 0, floorsTarget: 44, craneHeightM: 136, basementLevels: 3, excavationDepthM: 11.5 },
    { id: 'CONST-04', name: 'Riverfront Topping-Out Tower', stage: 'topping_out_glazing', x: 1.5 * spread, z, w: 40, d: 34, rotY: 0, floorsTarget: 52, craneHeightM: 162, basementLevels: 4, excavationDepthM: 14.0 },
  ];
}

function AllTowersShowcase({
  layout,
  lighting,
  xray,
  showConstruction,
  camPreset,
  selectedId,
  onSelectTower,
  onOpenInStudio,
}: {
  layout: LayoutMode;
  lighting: LightingMode;
  xray: boolean;
  showConstruction: boolean;
  camPreset: CamPreset;
  selectedId: string | null;
  onSelectTower: (id: string) => void;
  onOpenInStudio: (id: string) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const highlightRef = useRef<THREE.Mesh | null>(null);
  const lightingApiRef = useRef<((mode: LightingMode) => void) | null>(null);
  const initialLightingRef = useRef<LightingMode>(lighting);
  initialLightingRef.current = lighting;
  const catalog = useMemo(() => getIronportTowerCatalog325(), []);
  const placements = useMemo(() => buildPlacements(catalog, layout), [catalog, layout]);
  const [skyReady, setSkyReady] = useState(false);
  const [perfStats, setPerfStats] = useState({ towers: 0, draws: 0, tris: 0, buildMs: 0 });

  const selectedPlacement = useMemo(
    () => placements.find((p) => p.spec.id === selectedId) ?? null,
    [placements, selectedId],
  );

  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    const ring = highlightRef.current;
    if (!selectedPlacement || !ring) {
      if (ring) ring.visible = false;
      return;
    }
    ring.visible = true;
    ring.position.set(selectedPlacement.x, 0.4, selectedPlacement.z);
    const rad = Math.max(selectedPlacement.w, selectedPlacement.d) * 0.68;
    ring.scale.set(rad, rad, 1);
    if (cam && ctrl) {
      const dist = Math.max(105, selectedPlacement.h * 1.25);
      cam.position.set(
        selectedPlacement.x + dist * 0.65,
        Math.max(36, selectedPlacement.h * 0.52),
        selectedPlacement.z + dist * 0.78,
      );
      ctrl.target.set(selectedPlacement.x, selectedPlacement.h * 0.42, selectedPlacement.z);
      ctrl.update();
    }
  }, [selectedPlacement]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let cancelled = false;
    setSkyReady(false);
    (window as any).__ironportTexturesReady = false;
    const tBuild0 = performance.now();

    const w = Math.max(640, el.clientWidth || window.innerWidth);
    const h = Math.max(460, el.clientHeight || window.innerHeight - 56);

    let activeLighting: LightingMode = initialLightingRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x7cb0e0);
    scene.fog = new THREE.FogExp2(0xaac8e4, layout === 'styles32' || layout === 'cathedrals_25' ? 0.00032 : 0.00020);

    const camera = new THREE.PerspectiveCamera(40, w / h, 2, 6500);
    cameraRef.current = camera;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    let disposeSky: (() => void) | null = null;
    let skyReqId = 0;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxDistance = 3200;
    controlsRef.current = controls;

    // Calibrated dry-daylight / golden-hour / midnight-city architectural lighting rig (switches INSTANTLY in-place!)
    const hemi = new THREE.HemisphereLight(0xe4f2ff, 0x565a62, 0.85);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff8ec, 3.0);
    sun.position.set(560, 620, 480);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 80;
    sun.shadow.camera.far = 2800;
    const shExtent = layout === 'all325_skyline' || layout === 'all325_grid' ? 960 : 580;
    sun.shadow.camera.left = -shExtent;
    sun.shadow.camera.right = shExtent;
    sun.shadow.camera.top = shExtent;
    sun.shadow.camera.bottom = -shExtent;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0x95c4f8, 0.50);
    rim.position.set(-480, 220, -440);
    scene.add(rim);

    const disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture> = [];

    // Photographic dry-asphalt / urban plaza ground deck
    const texLoader = new THREE.TextureLoader();
    const asphaltTex = texLoader.load('/games/apex/tex/bld/ground_asphalt_dry_base.jpg');
    asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.repeat.set(65, 65);
    asphaltTex.colorSpace = THREE.SRGBColorSpace;
    asphaltTex.anisotropy = 8;
    const asphaltNrm = texLoader.load('/games/apex/tex/bld/ground_asphalt_dry_nrm.jpg');
    asphaltNrm.wrapS = asphaltNrm.wrapT = THREE.RepeatWrapping;
    asphaltNrm.repeat.set(65, 65);
    disposables.push(asphaltTex, asphaltNrm);

    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xb6bcc4,
      map: asphaltTex,
      normalMap: asphaltNrm,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.90,
      metalness: 0.04,
      transparent: xray,
      opacity: xray ? 0.24 : 1.0,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    disposables.push(ground.geometry, groundMat);

    // Selection highlight ring around clicked tower
    const ringGeo = new THREE.RingGeometry(0.92, 1.08, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.visible = false;
    scene.add(ringMesh);
    highlightRef.current = ringMesh;
    disposables.push(ringGeo, ringMat);

    // Build ALL towers in the current view and batch by shared photoreal 2K material!
    const pmLookup = new Map<string, BuiltPart['materials'][number]>();
    const aboveBuckets = new Map<string, THREE.BufferGeometry[]>();
    const subBuckets = new Map<string, THREE.BufferGeometry[]>();

    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);

    // Fast single-LOD builder (~3.5x faster loading!)
    // Full LOD0 for every view <= 125 models; in dense 325-model metropolis keep LOD0 on all 25 cathedrals + 110 tallest core landmarks and LOD1 on outer towers!
    for (let idx = 0; idx < placements.length; idx++) {
      const pl = placements[idx];
      const useLod1 = placements.length > 200 && pl.spec.collection !== 'catholic_cathedrals' && idx >= 110;
      const fast = buildPartSingleLod(
        { ...pl.spec.recipe, params: { ...pl.spec.recipe.params, includeSubterranean: xray } },
        { tier: 'high', lod: useLod1 ? 1 : 0 },
      );
      for (const pm of fast.materials) {
        if (!pmLookup.has(pm.id)) pmLookup.set(pm.id, pm);
      }

      q.setFromAxisAngle(up, pl.rotY);
      m4.compose(new THREE.Vector3(pl.x, 0, pl.z), q, one);

      for (const prim of fast.prims) {
        const isSub = prim.group === 'subterranean';
        if (isSub && !xray) continue;
        const g = normGeo(primGeometry(prim, THREE) as THREE.BufferGeometry);
        g.applyMatrix4(m4);
        const target = isSub ? subBuckets : aboveBuckets;
        let arr = target.get(prim.mat);
        if (!arr) { arr = []; target.set(prim.mat, arr); }
        arr.push(g);
      }
    }

    const photorealMats = createPhotorealWebGLArchMaterials({
      texBase: '/games/apex/tex/bld/',
      nightK: activeLighting === 'night' ? 1.0 : activeLighting === 'golden' ? 0.28 : 0.0,
      envScale: activeLighting === 'night' ? 0.55 : 1.08,
    });
    photorealMats.setXrayFade(xray);

    const applyLightingMode = (mode: LightingMode) => {
      activeLighting = mode;
      const gld = mode === 'golden';
      const ngt = mode === 'night';
      photorealMats.setNight(ngt ? 1.0 : gld ? 0.28 : 0.0);
      renderer.toneMappingExposure = ngt ? 1.22 : gld ? 1.08 : 1.04;
      scene.fog = new THREE.FogExp2(ngt ? 0x091122 : gld ? 0x8d827c : 0xaac8e4, layout === 'styles32' || layout === 'cathedrals_25' ? 0.00032 : 0.00020);
      hemi.color.setHex(ngt ? 0x2a467a : gld ? 0xd2e1fa : 0xe4f2ff);
      hemi.groundColor.setHex(ngt ? 0x1a1510 : gld ? 0x4d4036 : 0x565a62);
      hemi.intensity = ngt ? 0.38 : gld ? 0.68 : 0.85;
      sun.color.setHex(ngt ? 0x8ab0ed : gld ? 0xffc682 : 0xfff8ec);
      sun.intensity = ngt ? 0.52 : gld ? 3.25 : 3.0;
      sun.position.set(560, ngt ? 420 : gld ? 210 : 620, 480);
      rim.intensity = ngt ? 0.26 : 0.50;
      const reqId = ++skyReqId;
      void loadPhotorealSkyEnv(renderer, gld, '/games/apex/tex/', ngt).then((sky) => {
        if (cancelled || reqId !== skyReqId) { sky.dispose(); return; }
        disposeSky?.();
        disposeSky = sky.dispose;
        scene.environment = sky.envMap;
        scene.background = sky.bgTex;
        scene.backgroundBlurriness = 0.015;
        setSkyReady(true);
        (window as any).__ironportTexturesReady = true;
      });
    };
    lightingApiRef.current = applyLightingMode;
    applyLightingMode(activeLighting);

    const subMatMap = new Map<string, THREE.MeshStandardMaterial>();
    const getSubMat = (id: string) => {
      let m = subMatMap.get(id);
      if (!m) {
        m = new THREE.MeshStandardMaterial({
          color: id === 'b_granite' ? 0xf97316 : id === 'b_steel_frame' ? 0x38bdf8 : 0x60a5fa,
          emissive: id === 'b_granite' ? 0x7c2d12 : 0x0c4a6e,
          emissiveIntensity: 0.45,
          roughness: 0.5,
          metalness: 0.25,
        });
        subMatMap.set(id, m);
        disposables.push(m);
      }
      return m;
    };

    let drawCalls = 0;
    let totalTris = 0;

    for (const [matId, geos] of aboveBuckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      disposables.push(merged);
      const mesh = new THREE.Mesh(merged, photorealMats.getMaterial(matId, pmLookup.get(matId)));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      drawCalls++;
      totalTris += Math.round(merged.attributes.position.count / 3);
    }

    for (const [matId, geos] of subBuckets) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      disposables.push(merged);
      const mesh = new THREE.Mesh(merged, getSubMat(matId));
      scene.add(mesh);
      drawCalls++;
      totalTris += Math.round(merged.attributes.position.count / 3);
    }

    let constructionSys: ReturnType<typeof buildIronportConstructionSites> | null = null;
    if (showConstruction) {
      constructionSys = buildIronportConstructionSites(getConstructionSpecs(layout), () => 0);
      scene.add(constructionSys.group);
    }

    const buildMs = Math.round(performance.now() - tBuild0);
    setPerfStats({ towers: placements.length, draws: drawCalls, tris: totalTris, buildMs });

    // Click-to-select any tower
    let pointerDownXY = [0, 0];
    const onPointerDown = (e: PointerEvent) => { pointerDownXY = [e.clientX, e.clientY]; };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownXY[0], e.clientY - pointerDownXY[1]) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, camera);
      const box = new THREE.Box3();
      const hitPt = new THREE.Vector3();
      let best: { id: string; dist: number } | null = null;
      for (const pl of placements) {
        const hw = Math.max(pl.w, pl.d) * 0.55;
        box.min.set(pl.x - hw, -20, pl.z - hw);
        box.max.set(pl.x + hw, pl.h + 15, pl.z + hw);
        if (raycaster.ray.intersectBox(box, hitPt)) {
          const d = hitPt.distanceTo(camera.position);
          if (!best || d < best.dist) best = { id: pl.spec.id, dist: d };
        }
      }
      if (best) onSelectTower(best.id);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const setCamera = (preset: CamPreset) => {
      if (layout === 'styles32') {
        if (preset === 'overview') { camera.position.set(390, 175, 480); controls.target.set(0, 95, -90); }
        else if (preset === 'street') { camera.position.set(-85, 24, 155); controls.target.set(30, 82, -70); }
        else if (preset === 'aerial') { camera.position.set(320, 520, 460); controls.target.set(0, 60, -85); }
        else if (preset === 'subterranean') { camera.position.set(200, -24, 270); controls.target.set(0, 15, -75); }
        else if (preset === 'construction') { camera.position.set(165, 76, 390); controls.target.set(0, 42, 210); }
      } else if (layout === 'cathedrals_25') {
        if (preset === 'overview') { camera.position.set(285, 145, 425); controls.target.set(0, 48, 20); }
        else if (preset === 'street') { camera.position.set(42, 22, 315); controls.target.set(0, 44, 180); }
        else if (preset === 'aerial') { camera.position.set(240, 420, 420); controls.target.set(0, 35, 0); }
        else if (preset === 'subterranean') { camera.position.set(220, -24, 340); controls.target.set(0, 12, 0); }
        else if (preset === 'construction') { camera.position.set(175, 84, 525); controls.target.set(0, 44, 320); }
      } else if (layout === 'sg_cn_50' || layout === 'ldn_eu_50') {
        if (preset === 'overview') { camera.position.set(420, 195, 465); controls.target.set(0, 115, 0); }
        else if (preset === 'street') { camera.position.set(28, 22, 265); controls.target.set(0, 115, -20); }
        else if (preset === 'aerial') { camera.position.set(360, 480, 460); controls.target.set(0, 75, 0); }
        else if (preset === 'subterranean') { camera.position.set(250, -24, 340); controls.target.set(0, 14, 0); }
        else if (preset === 'construction') { camera.position.set(175, 84, 465); controls.target.set(0, 44, 235); }
      } else if (layout === 'det_nyc_100' || layout === 'deco_gothic_100') {
        if (preset === 'overview') { camera.position.set(485, 225, 610); controls.target.set(0, 102, -10); }
        else if (preset === 'street') { camera.position.set(28, 22, 365); controls.target.set(0, 110, -20); }
        else if (preset === 'aerial') { camera.position.set(440, 560, 540); controls.target.set(0, 68, 0); }
        else if (preset === 'subterranean') { camera.position.set(300, -26, 415); controls.target.set(0, 15, 0); }
        else if (preset === 'construction') { camera.position.set(185, 86, 630); controls.target.set(0, 48, 395); }
      } else if (layout === 'all325_grid') {
        if (preset === 'overview') { camera.position.set(840, 520, 960); controls.target.set(0, 85, 0); }
        else if (preset === 'street') { camera.position.set(-250, 28, 690); controls.target.set(140, 105, -80); }
        else if (preset === 'aerial') { camera.position.set(0, 1380, 920); controls.target.set(0, 40, 0); }
        else if (preset === 'subterranean') { camera.position.set(540, -36, 720); controls.target.set(0, 16, 0); }
        else if (preset === 'construction') { camera.position.set(200, 96, 945); controls.target.set(0, 48, 685); }
      } else {
        // 'all325_skyline' — Monumental 325-building Ironport Metropolis (300 Towers + 25 Great Catholic Cathedrals)!
        if (preset === 'overview') { camera.position.set(820, 325, 960); controls.target.set(0, 118, -10); }
        else if (preset === 'street') { camera.position.set(38, 24, 585); controls.target.set(0, 128, -20); }
        else if (preset === 'aerial') { camera.position.set(720, 860, 840); controls.target.set(0, 75, 0); }
        else if (preset === 'subterranean') { camera.position.set(520, -34, 680); controls.target.set(0, 15, 0); }
        else if (preset === 'construction') { camera.position.set(200, 96, 935); controls.target.set(0, 48, 685); }
      }
      controls.update();
    };
    setCamera(camPreset);

    (window as any).__ironportLabCam = (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => {
      camera.position.set(cx, cy, cz);
      controls.target.set(tx, ty, tz);
      controls.update();
    };

    let raf = 0;
    const t0 = performance.now();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (constructionSys) constructionSys.update((performance.now() - t0) * 0.001, activeLighting === 'night' ? 1.0 : activeLighting === 'golden' ? 0.28 : 0);
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    const onResize = () => {
      if (!mountRef.current) return;
      const nw = Math.max(640, mountRef.current.clientWidth);
      const nh = Math.max(460, mountRef.current.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelled = true;
      lightingApiRef.current = null;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      constructionSys?.dispose();
      controls.dispose();
      photorealMats.dispose();
      disposeSky?.();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [placements, layout, xray, showConstruction, camPreset]);

  useEffect(() => {
    lightingApiRef.current?.(lighting);
  }, [lighting]);

  return (
    <div className="relative h-[calc(100dvh-56px)] w-full">
      <div ref={mountRef} className="h-full w-full" />

      <div className="pointer-events-none absolute right-4 top-4 flex flex-col items-end gap-1.5">
        <div className="rounded-lg border border-white/15 bg-[#090d16]/85 px-3 py-1.5 text-[11px] text-white/90 backdrop-blur-md">
          <span className="font-bold text-amber-300">{perfStats.towers} Unique Models</span>
          <span className="text-white/55"> · </span>
          <span className="font-mono text-emerald-300">{perfStats.draws} draw calls</span>
          <span className="text-white/55"> · </span>
          <span className="font-mono text-sky-300">{Math.round(perfStats.tris / 1000)}k tris</span>
          <span className="text-white/55"> · </span>
          <span className="text-white/70">built in {perfStats.buildMs} ms</span>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#090d16]/75 px-3 py-1 text-[10px] text-white/75 backdrop-blur-md">
          {skyReady ? '2K Photographic PBR + Real Skybox Active' : 'Loading 2K Photographic PBR & Sky…'} · Click any tower to inspect · Drag to orbit
        </div>
      </div>

      <div className="absolute bottom-4 left-4 flex max-w-[490px] flex-col gap-2">
        {selectedPlacement && (
          <div className="rounded-xl border border-amber-400/40 bg-[#090d16]/90 p-3 text-xs shadow-xl backdrop-blur-md">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[11px] font-bold text-amber-300">
                  {selectedPlacement.spec.id} · {selectedPlacement.spec.district} · {selectedPlacement.spec.era}
                </div>
                <div className="mt-0.5 text-sm font-bold text-white">{selectedPlacement.spec.name}</div>
                <div className="mt-0.5 text-[11px] text-white/70">
                  {selectedPlacement.spec.style.replace(/_/g, ' ')} · {selectedPlacement.spec.approxHeightM} m ·{' '}
                  {(selectedPlacement.spec.recipe.params as any).floors}F ·{' '}
                  B{(selectedPlacement.spec.recipe.params as any).basementLevels ?? 3} + bedrock caissons
                </div>
              </div>
              <button
                onClick={() => onOpenInStudio(selectedPlacement.spec.id)}
                className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-semibold text-black hover:bg-amber-400"
              >
                Open CAD / Council
              </button>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#090d16]/85 px-3 py-2 text-xs backdrop-blur-md">
          <span className="shrink-0 font-semibold text-amber-300">Jump to Tower (1–{placements.length}):</span>
          <select
            value={selectedId ?? ''}
            onChange={(e) => onSelectTower(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#121826] px-2 py-1 text-xs text-white"
          >
            <option value="">Select any of the {placements.length} Ironport Towers…</option>
            {placements.map((pl) => (
              <option key={pl.spec.id} value={pl.spec.id}>
                {pl.spec.id} — {pl.spec.name} ({pl.spec.approxHeightM}m · {pl.spec.style.replace(/_/g, ' ')})
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

function App() {
  const params = new URLSearchParams(window.location.search);
  const [mode, setMode] = useState<'skyline' | 'studio'>(params.get('mode') === 'studio' ? 'studio' : 'skyline');
  const rawLayout = params.get('layout');
  const initialLayout: LayoutMode =
    rawLayout === 'all200_skyline' ? 'all325_skyline'
      : rawLayout === 'all200_grid' ? 'all325_grid'
      : rawLayout === 'styles22' ? 'styles32'
      : ((rawLayout as LayoutMode) || 'all325_skyline');
  const [layout, setLayout] = useState<LayoutMode>(initialLayout);
  const todParam = params.get('tod');
  const [lighting, setLighting] = useState<LightingMode>(
    todParam === 'night' ? 'night' : todParam === 'golden' ? 'golden' : 'day',
  );
  const [xray, setXray] = useState(params.get('xray') === '1');
  const [showConstruction, setShowConstruction] = useState(params.get('construction') !== '0');
  const [camPreset, setCamPreset] = useState<CamPreset>((params.get('cam') as CamPreset) || 'overview');
  const [selectedId, setSelectedId] = useState<string | null>(params.get('tower'));

  useEffect(() => {
    (window as any).__ironportSetState = (next: {
      mode?: 'skyline' | 'studio';
      layout?: LayoutMode;
      lighting?: LightingMode;
      goldenHour?: boolean;
      xray?: boolean;
      showConstruction?: boolean;
      camPreset?: CamPreset;
    }) => {
      if (next.mode !== undefined) setMode(next.mode);
      if (next.layout !== undefined) setLayout(next.layout);
      if (next.lighting !== undefined) setLighting(next.lighting);
      else if (next.goldenHour !== undefined) setLighting(next.goldenHour ? 'golden' : 'day');
      if (next.xray !== undefined) setXray(next.xray);
      if (next.showConstruction !== undefined) setShowConstruction(next.showConstruction);
      if (next.camPreset !== undefined) setCamPreset(next.camPreset);
    };
  }, []);

  return (
    <div className="min-h-dvh bg-[#0a0d14] text-slate-100">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0d121d] px-4 py-2">
        <div className="flex items-center gap-2.5 whitespace-nowrap">
          <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-xs font-bold tracking-wider text-amber-300">
            PLAJAH APEX · IRONPORT
          </span>
          <h1 className="text-sm font-semibold text-white">325 Photoreal Models · 300 Towers + 25 Catholic Cathedrals</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            onClick={() => setMode('skyline')}
            className={`rounded-lg px-3 py-1.5 font-medium ${mode === 'skyline' ? 'bg-amber-500 text-black' : 'bg-white/10 text-white/80 hover:bg-white/15'}`}
          >
            3D City Showcase
          </button>
          <button
            onClick={() => setMode('studio')}
            className={`rounded-lg px-3 py-1.5 font-medium ${mode === 'studio' ? 'bg-amber-500 text-black' : 'bg-white/10 text-white/80 hover:bg-white/15'}`}
          >
            325-Model Council Studio
          </button>
          {mode === 'skyline' && (
            <>
              <span className="mx-0.5 h-4 w-px bg-white/15" />
              <select
                value={layout}
                onChange={(e) => { setSelectedId(null); setLayout(e.target.value as LayoutMode); }}
                className="rounded-lg border border-amber-400/40 bg-[#151c2c] px-2.5 py-1.5 font-semibold text-amber-200"
              >
                <option value="all325_skyline">All 325 Models · Grand Metropolis</option>
                <option value="cathedrals_25">25 Great Catholic Cathedrals · Sacred Stonework</option>
                <option value="deco_gothic_100">1920s–1940s Art Deco &amp; Gothic Towers (100)</option>
                <option value="sg_cn_50">Singapore &amp; China Glass/Steel (50)</option>
                <option value="ldn_eu_50">London, Europe &amp; Art Deco (50)</option>
                <option value="det_nyc_100">Detroit × NYC Collection (100)</option>
                <option value="all325_grid">All 325 Models · Catalog Grid</option>
                <option value="styles32">All 32 Styles · Close-Up Strip</option>
              </select>
              <div className="flex overflow-hidden rounded-lg border border-white/15 bg-[#121826]">
                {(['day', 'golden', 'night'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setLighting(m)}
                    className={`px-2.5 py-1.5 font-medium transition ${
                      lighting === m
                        ? m === 'night'
                          ? 'bg-indigo-500 text-white'
                          : 'bg-amber-500 text-black'
                        : 'text-white/75 hover:bg-white/10'
                    }`}
                  >
                    {m === 'day' ? 'Daylight' : m === 'golden' ? 'Golden' : 'Night City'}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setXray((v) => !v)}
                className={`rounded-lg px-2.5 py-1.5 ${xray ? 'bg-sky-500 text-black font-semibold' : 'bg-white/10 text-white/85 hover:bg-white/15'}`}
              >
                Subterranean X-Ray
              </button>
              <button
                onClick={() => setShowConstruction((v) => !v)}
                className={`rounded-lg px-2.5 py-1.5 ${showConstruction ? 'bg-amber-400/25 text-amber-200 border border-amber-400/40' : 'bg-white/10 text-white/75'}`}
              >
                4 Construction Sites
              </button>
              <select
                value={camPreset}
                onChange={(e) => { setSelectedId(null); setCamPreset(e.target.value as CamPreset); }}
                className="rounded-lg border border-white/15 bg-[#121826] px-2 py-1.5 text-white"
              >
                <option value="overview">Wide Skyline</option>
                <option value="street">Street-Level Canyon</option>
                <option value="aerial">High Aerial</option>
                <option value="subterranean">Foundation X-Ray Cutaway</option>
                <option value="construction">4 Construction Sites</option>
              </select>
            </>
          )}
        </div>
      </header>
      {mode === 'skyline' ? (
        <AllTowersShowcase
          layout={layout}
          lighting={lighting}
          xray={xray}
          showConstruction={showConstruction}
          camPreset={camPreset}
          selectedId={selectedId}
          onSelectTower={setSelectedId}
          onOpenInStudio={(id) => { setSelectedId(id); setMode('studio'); }}
        />
      ) : (
        <div className="mx-auto max-w-[1520px] p-4">
          <ArchitectureCouncilPanel initialTowerId={selectedId ?? 'IPT-301'} />
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
