// components/architecture/ArchitectureCouncilPanel.tsx
//
// Plajah Platform Architecture Council & 100-Tower Ironport Library Showcase.
// Brings together Plajah's entire native architectural & 3D stack in one interactive studio:
//   - 100 bespoke Detroit x NYC showcase towers (IPT-001 .. IPT-100)
//   - Live Three.js 3D viewport built directly via playkit/parts/families/tower.ts with Subterranean X-Ray Cutaway
//   - 6-Director Architecture Council deliberation + Terra/Ironport Zoning Envelope evaluator
//   - Live SVG CAD Floor Plan preview (services/cad/towerCadBuilder.ts + dxf.ts drawingToSvg)
//   - Native one-click exports: glTF 2.0 (.glb), ISO 16739-1 IFC4 (.ifc), AutoCAD DXF (.dxf), Plajah Build Studio (.json)

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Building2,
  Compass,
  Download,
  Eye,
  FileCode2,
  Layers,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { buildPart } from '../../playkit/parts/build';
import { primGeometry } from '../../playkit/parts/three';
import {
  createPhotorealWebGLArchMaterials,
  loadPhotorealSkyEnv,
} from '../../playkit/parts/photorealArchMaterials';
import {
  deliberateCatalogTower,
  getIronportTowerCatalog325,
  type PlajahTowerSpec,
  type TowerCollection,
} from '../../services/architecture/ironportTowerCatalog';
import { getIndustrialCatalog200, type PlajahIndustrialSpec } from '../../services/architecture/industrialCatalog';
import { getCulturalCatalog80, type PlajahCulturalSpec } from '../../services/architecture/culturalCatalog';

type ExtendedCollection = 'all' | TowerCollection | 'industrial_100' | 'warehouse_port_rail_100' | 'cultural_80';
interface UnifiedLabEntry {
  kind: 'tower' | 'industrial' | 'cultural';
  id: string;
  collection: Exclude<ExtendedCollection, 'all'>;
  name: string;
  badge: string;
  subtitle: string;
  metaRight: string;
  searchBlob: string;
  recipe: PartRecipe;
  tower?: PlajahTowerSpec;
  industrial?: PlajahIndustrialSpec;
  cultural?: PlajahCulturalSpec;
}
import {
  ARCH_COUNCIL_DIRECTORS,
  deliberateTowerSite,
  type ArchitectureCouncilDeliberation,
} from '../../services/architecture/architectureCouncil';
import {
  IRONPORT_ZONING_DISTRICTS,
  type IronportDistrictCode,
} from '../../services/architecture/ironportZoning';
import {
  buildTowerCadBundle,
  exportTowerToDxf,
  exportTowerToIfc4,
} from '../../services/cad/towerCadBuilder';
import { drawingToSvg } from '../../services/cad/dxf';
import {
  exportTowerToBuildStudioProject,
  exportTowerToGlb,
} from '../../services/argilla/archTowerModeler';
import type { PartRecipe } from '../../playkit/parts/types';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STYLE_LABELS: Record<string, string> = {
  all: 'All 32 Styles',
  detroit_art_deco: 'Detroit Art Deco',
  detroit_beaux_arts: 'Detroit Beaux-Arts',
  detroit_albert_kahn: 'Albert Kahn Daylight',
  detroit_modern_revival: 'Modern Detroit Revival',
  nyc_prewar_setback: 'NYC Prewar Setback',
  nyc_midtown_curtain: 'NYC Midtown Curtain',
  nyc_supertall_taper: 'NYC Tapered Supertall',
  nyc_slender_pencil: 'NYC Slender Pencil',
  nyc_diagrid_tech: 'NYC Diagrid Tech',
  nyc_cast_iron_loft: 'NYC Cast-Iron Loft',
  nyc_brutalist_civic: 'Brutalist Civic',
  nyc_cantilever_mixed: 'Cantilever Sky-Terrace',
  sg_biophilic_sky_garden: 'Singapore Biophilic Sky-Garden',
  sg_skybridge_twin: 'Marina Skybridge Twin',
  cn_twisting_supertall: 'China Twisting Helical Supertall',
  cn_lattice_megatall: 'China Diamond-Lattice Megatall',
  cn_stepped_tech_campus: 'China Tech Sky-Campus',
  ldn_tapered_shard: 'London Crystalline Shard',
  ldn_diagrid_gherkin: 'London Ovoid Diagrid',
  ldn_structural_exoskeleton: 'London Steel Exoskeleton',
  eu_haussmann_modern: 'European Marble & Mansard',
  eu_art_deco_cathedral: 'Transatlantic Art Deco Cathedral',
  gothic_1920s_cathedral_tower: '1920s Neo-Gothic Cathedral Tower',
  gothic_1930s_collegiate_spire: '1920s–30s Collegiate Gothic Spire',
  deco_1920s_chrysler_crown: '1920s Chrysler Sunburst Art Deco',
  deco_1920s_black_gold_radiator: '1920s Black & Gold Art Deco',
  deco_1930s_rockefeller_slab: '1930s Limestone Deco Slab',
  deco_1940s_streamline_monument: '1940s Streamline Monumental Deco',
  cathedral_french_high_gothic: 'Catholic Cathedral · French High Gothic',
  cathedral_german_twin_spire: 'Catholic Cathedral · Twin-Spire Gothic',
  cathedral_italian_duomo_dome: 'Catholic Cathedral · Italian Marble Duomo',
  cathedral_romanesque_basilica: 'Catholic Cathedral · Romanesque Basilica',
};

/** Interactive Three.js 3D architectural inspector with real 2K photographic PBR + skybox reflections + Subterranean X-Ray */
function Tower3DPreview({
  recipe,
  xraySubterranean,
  lodIdx,
  goldenHour,
}: {
  recipe: PartRecipe;
  xraySubterranean: boolean;
  lodIdx: 0 | 1 | 2;
  goldenHour: boolean;
}) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let cancelled = false;

    const w = Math.max(320, el.clientWidth || 540);
    const h = Math.max(300, el.clientHeight || 420);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(goldenHour ? 0x263248 : 0x6ea0d4);
    scene.fog = new THREE.FogExp2(goldenHour ? 0x3b4860 : 0x9ac0e5, 0.00075);

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 2000);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = goldenHour ? 1.08 : 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    let disposeSky: (() => void) | null = null;
    void loadPhotorealSkyEnv(renderer, goldenHour, '/games/apex/tex/').then((sky) => {
      if (cancelled) { sky.dispose(); return; }
      disposeSky = sky.dispose;
      scene.environment = sky.envMap;
      scene.background = sky.bgTex;
      scene.backgroundBlurriness = 0.03;
    });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    const hemi = new THREE.HemisphereLight(goldenHour ? 0xd2e1fa : 0xe4f1ff, goldenHour ? 0x453930 : 0x52565e, goldenHour ? 0.65 : 0.78);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(goldenHour ? 0xffc682 : 0xfff8ec, goldenHour ? 3.15 : 2.9);
    sun.position.set(140, goldenHour ? 86 : 210, 150);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 680;
    sun.shadow.camera.left = -140;
    sun.shadow.camera.right = 140;
    sun.shadow.camera.top = 340;
    sun.shadow.camera.bottom = -90;
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(goldenHour ? 0x7cb0f0 : 0x9ec8f8, 0.45);
    rim.position.set(-130, 95, -140);
    scene.add(rim);

    const gradeMat = new THREE.MeshStandardMaterial({
      color: goldenHour ? 0x3b404a : 0x585e68,
      roughness: 0.90,
      metalness: 0.04,
      transparent: xraySubterranean,
      opacity: xraySubterranean ? 0.28 : 1.0,
    });
    const grade = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), gradeMat);
    grade.rotation.x = -Math.PI / 2;
    grade.receiveShadow = true;
    scene.add(grade);

    const grid = new THREE.GridHelper(200, 40, goldenHour ? 0x60a5fa : 0x38527a, goldenHour ? 0x263142 : 0x4b5c72);
    grid.position.y = 0.06;
    scene.add(grid);

    const built = buildPart({ ...recipe, params: { ...recipe.params, includeSubterranean: true } }, { tier: 'high' });
    const lod = built.lods[Math.min(lodIdx, built.lods.length - 1)];
    const towerGroup = new THREE.Group();
    const disposables: Array<THREE.BufferGeometry | THREE.Material> = [grade.geometry, gradeMat];

    const photorealMats = createPhotorealWebGLArchMaterials({
      texBase: '/games/apex/tex/bld/',
      nightK: goldenHour ? 0.28 : 0.02,
      envScale: 1.05,
    });
    photorealMats.setXrayFade(xraySubterranean);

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

    for (const prim of lod.prims) {
      const isSub = prim.group === 'subterranean';
      if (isSub && !xraySubterranean) continue;
      const geo = primGeometry(prim, THREE) as THREE.BufferGeometry;
      disposables.push(geo);
      const pm = built.materials.find((x) => x.id === prim.mat);
      const mat = isSub ? getSubMat(prim.mat) : photorealMats.getMaterial(prim.mat, pm);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSub;
      mesh.receiveShadow = !isSub;
      towerGroup.add(mesh);
    }
    scene.add(towerGroup);

    const hMax = Math.max(12, built.bounds.max[1]);
    const hMin = xraySubterranean ? Math.min(0, built.bounds.min[1]) : 0;
    const bx = built.bounds.max[0] - built.bounds.min[0];
    const bz = built.bounds.max[2] - built.bounds.min[2];
    const span = Math.max(18, hMax - hMin, bx, bz);
    const yMid = (hMax + hMin) * 0.46;
    const dist = Math.max(30, span * 1.65);
    camera.position.set(dist * 0.68, yMid + dist * 0.24, dist * 0.74);
    controls.target.set(0, yMid, 0);
    controls.update();

    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      towerGroup.rotation.y += 0.0022;
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    const onResize = () => {
      if (!mountRef.current) return;
      const nw = Math.max(320, mountRef.current.clientWidth);
      const nh = Math.max(300, mountRef.current.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      photorealMats.dispose();
      disposeSky?.();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [recipe, xraySubterranean, lodIdx, goldenHour]);

  return <div ref={mountRef} className="h-[420px] w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0d1320]" />;
}

export default function ArchitectureCouncilPanel({
  accent = '#B08968',
  initialTowerId = 'IPT-001',
}: {
  accent?: string;
  initialTowerId?: string;
}) {
  const towerCatalog = useMemo(() => getIronportTowerCatalog325(), []);
  const allEntries = useMemo<UnifiedLabEntry[]>(() => {
    const out: UnifiedLabEntry[] = towerCatalog.map((t) => ({
      kind: 'tower',
      id: t.id,
      collection: t.collection,
      name: t.name,
      badge: t.district,
      subtitle: t.era,
      metaRight: `${t.recipe.params.floors}F · ${t.structural.totalHeightM + Number(t.recipe.params.spireH || 0)}m · B${t.recipe.params.basementLevels}`,
      searchBlob: `${t.id} ${t.name} ${t.neighborhood} ${t.era} ${t.tagline} ${t.style}`.toLowerCase(),
      recipe: t.recipe,
      tower: t,
    }));
    for (const ind of getIndustrialCatalog200()) {
      out.push({
        kind: 'industrial',
        id: ind.id,
        collection: ind.collection,
        name: ind.name,
        badge: ind.zone.replace(/_/g, ' '),
        subtitle: ind.archetype.replace(/_/g, ' '),
        metaRight: `${ind.w}×${ind.d}m · ~${ind.approxHeightM}m`,
        searchBlob: `${ind.id} ${ind.name} ${ind.zone} ${ind.archetype} ${ind.preferredDistrict}`.toLowerCase(),
        recipe: ind.recipe,
        industrial: ind,
      });
    }
    for (const cul of getCulturalCatalog80()) {
      out.push({
        kind: 'cultural',
        id: cul.id,
        collection: 'cultural_80',
        name: cul.name,
        badge: cul.sector.replace(/_/g, ' '),
        subtitle: cul.archetype.replace(/_/g, ' '),
        metaRight: `${cul.w}×${cul.d}×${cul.h}m`,
        searchBlob: `${cul.id} ${cul.name} ${cul.sector} ${cul.archetype} riverfront arts culture`.toLowerCase(),
        recipe: cul.recipe,
        cultural: cul,
      });
    }
    return out;
  }, [towerCatalog]);
  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<ExtendedCollection>('all');
  const [styleFilter, setStyleFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>(initialTowerId);
  const [xray, setXray] = useState(true);
  const [golden, setGolden] = useState(true);
  const [lodIdx, setLodIdx] = useState<0 | 1 | 2>(0);
  const [subTab, setSubTab] = useState<'council' | 'cad' | 'planner'>('council');

  // Custom Architecture Council Urban Planner form state
  const [planDistrict, setPlanDistrict] = useState<IronportDistrictCode>('B5-NYC');
  const [planW, setPlanW] = useState(38);
  const [planD, setPlanD] = useState(32);
  const [planTargetH, setPlanTargetH] = useState(195);
  const [planTransitDist, setPlanTransitDist] = useState(140);
  const [customDelib, setCustomDelib] = useState<ArchitectureCouncilDeliberation | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEntries.filter((e) => {
      if (collectionFilter !== 'all' && e.collection !== collectionFilter) return false;
      if (styleFilter !== 'all') {
        if (!e.tower || e.tower.style !== styleFilter) return false;
      }
      if (districtFilter !== 'all') {
        if (!e.tower || e.tower.district !== districtFilter) return false;
      }
      if (!q) return true;
      return e.searchBlob.includes(q);
    });
  }, [allEntries, search, collectionFilter, styleFilter, districtFilter]);

  const selectedEntry: UnifiedLabEntry = useMemo(
    () => allEntries.find((e) => e.id === selectedId) ?? allEntries[0],
    [allEntries, selectedId],
  );
  const selected: PlajahTowerSpec = selectedEntry.tower ?? towerCatalog[0];

  const activeDelib = useMemo(
    () => (subTab === 'planner' && customDelib ? customDelib : deliberateCatalogTower(selected)),
    [subTab, customDelib, selected],
  );

  const activeRecipe = subTab === 'planner' && customDelib ? customDelib.recipe : selectedEntry.recipe;
  const activeName = subTab === 'planner' && customDelib ? `Council Permit ${customDelib.parcelId}` : selectedEntry.name;
  const activeId = subTab === 'planner' && customDelib ? customDelib.parcelId : selectedEntry.id;

  const cadBundle = useMemo(
    () => buildTowerCadBundle({
      id: activeId,
      name: activeName,
      district: activeDelib.district,
      recipe: activeRecipe,
      floorPlan: activeDelib.floorPlan,
    }),
    [activeId, activeName, activeDelib],
  );

  const cadSvg = useMemo(
    () => drawingToSvg(cadBundle.plan2D, { width: 520, background: '#090e18' }),
    [cadBundle],
  );

  const handleConveneCustom = () => {
    const d = deliberateTowerSite({
      brief: {
        parcelId: `IP-CUSTOM-${Math.floor(100 + Math.random() * 899)}`,
        district: planDistrict,
        lotWidthM: planW,
        lotDepthM: planD,
        targetHeightM: planTargetH,
        transitDistM: planTransitDist,
        circuitDistM: 45,
      },
      seed: Date.now() % 999999,
    });
    setCustomDelib(d);
    setSubTab('planner');
  };

  const handleExportGlb = () => {
    const { glb } = exportTowerToGlb(activeRecipe, 'high');
    downloadBlob(new Blob([glb], { type: 'model/gltf-binary' }), `${activeId.toLowerCase()}.glb`);
  };
  const handleExportIfc = () => {
    const ifc = exportTowerToIfc4({ id: activeId, name: activeName, district: activeDelib.district, recipe: activeRecipe, floorPlan: activeDelib.floorPlan });
    downloadBlob(new Blob([ifc], { type: 'application/x-step' }), `${activeId.toLowerCase()}.ifc`);
  };
  const handleExportDxf = () => {
    const dxf = exportTowerToDxf({ id: activeId, name: activeName, district: activeDelib.district, recipe: activeRecipe, floorPlan: activeDelib.floorPlan });
    downloadBlob(new Blob([dxf], { type: 'application/dxf' }), `${activeId.toLowerCase()}.dxf`);
  };
  const handleExportBuildStudio = () => {
    const proj = exportTowerToBuildStudioProject(activeName, activeRecipe, 500);
    downloadBlob(new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' }), `${activeId.toLowerCase()}-plajah-build.json`);
  };

  return (
    <div className="space-y-4">
      {/* Banner highlighting Plajah native toolchain */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[9px] font-black uppercase tracking-[0.25em]" style={{ color: accent }}>
              Plajah Architecture Council · Urban Planner · 605-Model Full World Library
            </div>
            <h3 className="mt-1 text-lg font-black text-white">
              Ironport 605-Model Architectural Foundry
            </h3>
            <p className="mt-0.5 text-xs text-white/55">
              300 towers + 25 Catholic Cathedrals + 100 Industrial Facilities + 100 Warehouse/Logistics/Port/Rail buildings + 80 Arts &amp; Culture Riverfront buildings — built natively on Plajah.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-emerald-300">605 Unique Models</span>
            <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-sky-300">Towers · Industrial · Port · Cultural</span>
            <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-amber-300">GLB · IFC4 · DXF · Build Studio</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Sidebar: 325-Model Searchable Catalog */}
        <div className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.02] p-3 lg:col-span-4">
          <div className="mb-2 grid grid-cols-2 gap-1 text-[10px] font-bold">
            {([
              ['all', 'All 605'],
              ['industrial_100', 'Industrial (100)'],
              ['warehouse_port_rail_100', 'Warehouses / Port (100)'],
              ['cultural_80', 'Arts & Culture (80)'],
              ['catholic_cathedrals', 'Catholic Cathedrals (25)'],
              ['deco_gothic_1920s_40s', '1920s–40s Deco/Gothic (100)'],
              ['detroit_nyc', 'Detroit × NYC (100)'],
              ['singapore_china', 'Singapore / China (50)'],
              ['london_europe_deco', 'London / EU / Deco (50)'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setCollectionFilter(key)}
                className={`rounded-lg px-2 py-1.5 text-left transition ${
                  collectionFilter === key
                    ? 'bg-amber-500 text-black'
                    : 'border border-white/10 bg-black/30 text-white/75 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-white/35" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search 605 models (Shard, IND-001, WHS-001, CUL-001, Opera)…"
              className="w-full rounded-xl border border-white/10 bg-black/35 py-2 pl-8 pr-3 text-xs text-white outline-none focus:border-white/30"
            />
          </div>
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            <select
              value={styleFilter}
              onChange={(e) => setStyleFilter(e.target.value)}
              className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11px] text-white/80 outline-none"
            >
              {Object.entries(STYLE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11px] text-white/80 outline-none"
            >
              <option value="all">All 6 Zoning Districts</option>
              {Object.values(IRONPORT_ZONING_DISTRICTS).map((d) => (
                <option key={d.code} value={d.code}>{d.code} · {d.name.split(' ')[0]}</option>
              ))}
            </select>
          </div>
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/40">
            Showing {filtered.length} of {allEntries.length} Plajah-Built Models
          </div>
          <div className="max-h-[560px] space-y-1.5 overflow-y-auto pr-1">
            {filtered.map((t) => {
              const active = t.id === selectedEntry.id && subTab !== 'planner';
              return (
                <button
                  key={t.id}
                  onClick={() => { setSelectedId(t.id); if (subTab === 'planner') setSubTab('council'); }}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition-all ${
                    active
                      ? 'border-amber-400/60 bg-amber-500/15'
                      : 'border-white/8 bg-white/[0.02] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-amber-300">{t.id}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-white/70">{t.badge}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs font-black text-white">{t.name}</div>
                  <div className="mt-0.5 flex items-center justify-between text-[10px] text-white/50">
                    <span className="truncate pr-2">{t.subtitle}</span>
                    <span className="shrink-0">{t.metaRight}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Main Stage: 3D Viewer + Council Deliberation + CAD Floor Plan + Exports */}
        <div className="space-y-3 lg:col-span-8">
          {/* 3D Controls & Export Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setXray((v) => !v)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                  xray ? 'border-sky-400/60 bg-sky-500/20 text-sky-200' : 'border-white/10 bg-white/5 text-white/60'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {xray ? 'Subterranean X-Ray: ON' : 'Subterranean X-Ray: OFF'}
              </button>
              <button
                onClick={() => setGolden((v) => !v)}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-white/75 hover:bg-white/10"
              >
                {golden ? 'Golden Hour' : 'Dry Noon'}
              </button>
              {([0, 1, 2] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => setLodIdx(l)}
                  className={`rounded-lg border px-2 py-1.5 text-[10px] font-black ${
                    lodIdx === l ? 'border-amber-400/60 bg-amber-400/20 text-amber-200' : 'border-white/10 bg-white/5 text-white/50'
                  }`}
                >
                  LOD{l}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button onClick={handleExportGlb} className="flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-[10px] font-black text-sky-200 hover:bg-sky-500/30">
                <Download className="h-3 w-3" /> GLB
              </button>
              <button onClick={handleExportIfc} className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-[10px] font-black text-emerald-200 hover:bg-emerald-500/30">
                <FileCode2 className="h-3 w-3" /> IFC4
              </button>
              <button onClick={handleExportDxf} className="flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-[10px] font-black text-amber-200 hover:bg-amber-500/30">
                <Compass className="h-3 w-3" /> DXF
              </button>
              <button onClick={handleExportBuildStudio} className="flex items-center gap-1 rounded-lg bg-purple-500/20 px-2.5 py-1.5 text-[10px] font-black text-purple-200 hover:bg-purple-500/30">
                <Wrench className="h-3 w-3" /> Build 1:500
              </button>
            </div>
          </div>

          <Tower3DPreview
            recipe={activeRecipe}
            xraySubterranean={xray}
            lodIdx={lodIdx}
            goldenHour={golden}
          />

          {/* Sub-tabs: Architecture Council | CAD Floor Plan & Subterranean | Urban Planner Convene */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'council', label: '6-Director Architecture Council', icon: ShieldCheck },
              { id: 'cad', label: 'CAD Floor Plan & Foundations', icon: Layers },
              { id: 'planner', label: 'Urban Planner & Zoning Studio', icon: Sparkles },
            ].map((t) => {
              const Icon = t.icon;
              const on = subTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id as typeof subTab)}
                  className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider ${
                    on ? 'border-amber-400 bg-amber-400 text-black' : 'border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/[0.07]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {subTab === 'council' && (
            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                    {activeId} · {activeDelib.district} · {activeDelib.zoning.district.name}
                  </div>
                  <h4 className="text-base font-black text-white">{activeName}</h4>
                  <p className="mt-1 text-xs text-white/65">{activeDelib.synthesisSummary}</p>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase text-white/45">Height</div>
                    <div className="text-sm font-black text-white">{activeDelib.structuralReport.totalHeightM + Number(activeRecipe.params.spireH || 0)}m</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase text-white/45">Caissons</div>
                    <div className="text-sm font-black text-sky-300">-{activeDelib.structuralReport.caissonDepthM}m</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5">
                    <div className="text-[9px] uppercase text-white/45">Wind H/δ</div>
                    <div className="text-sm font-black text-emerald-300">{activeDelib.structuralReport.tipDriftRatio}</div>
                  </div>
                </div>
              </div>

              <div className="grid gap-2 md:grid-cols-2">
                {activeDelib.votes.map((v) => {
                  const dir = ARCH_COUNCIL_DIRECTORS.find((d) => d.id === v.directorId);
                  return (
                    <div key={v.directorId} className="rounded-xl border border-white/8 bg-black/25 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-white">{v.directorName}</span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-black text-amber-300">{v.stance}</span>
                      </div>
                      <div className="text-[10px] text-white/40">{dir?.title}</div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-white/75">{v.directive}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {subTab === 'cad' && (
            <div className="grid gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:grid-cols-2">
              <div>
                <div className="mb-2 text-[10px] font-black uppercase tracking-widest text-sky-300">
                  Plajah CAD/BIM Ground Lobby, Core & Caisson Grid (SVG)
                </div>
                <div
                  className="overflow-hidden rounded-xl border border-white/10 bg-[#090e18] p-2"
                  dangerouslySetInnerHTML={{ __html: cadSvg }}
                />
              </div>
              <div className="space-y-2.5 text-xs text-white/75">
                <div className="rounded-xl border border-white/8 bg-black/30 p-3">
                  <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">Subterranean Engineering</div>
                  <ul className="mt-1.5 space-y-1 text-[11px]">
                    <li>• Slurry Retaining Wall + {activeDelib.structuralReport.basementLevels} Basement Levels</li>
                    <li>• Reinforced Concrete Mat Slab: {activeDelib.structuralReport.matSlabThicknessM} m thick</li>
                    <li>• {activeDelib.structuralReport.caissonCount} Drilled Bedrock Caissons ({activeDelib.structuralReport.caissonDiameterM} m Ø to -{activeDelib.structuralReport.caissonDepthM} m)</li>
                    <li>• ASCE 7-16 LRFD Governing Load: {activeDelib.structuralReport.factoredGravityMN} MN · Core Buckling SF {activeDelib.structuralReport.coreBucklingSafetyFactor}</li>
                  </ul>
                </div>
                <div className="rounded-xl border border-white/8 bg-black/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-widest text-emerald-300">Free-Explore Interior Floor Plan</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">CAD Ready · Phase 2</span>
                  </div>
                  <div className="mt-1.5 text-[11px]">
                    <div className="font-bold text-white/90">Lobby Zones:</div>
                    <div className="text-white/60">{activeDelib.floorPlan.lobbyZones.join(' · ')}</div>
                    <div className="mt-1.5 font-bold text-white/90">Typical Floor ({activeDelib.floorPlan.coreWidthM}×{activeDelib.floorPlan.coreDepthM}m Core, {activeDelib.floorPlan.elevatorShafts} Lifts):</div>
                    <div className="text-white/60">{activeDelib.floorPlan.typicalFloorZones.join(' · ')}</div>
                    <div className="mt-1.5 font-bold text-white/90">Subterranean Vaults:</div>
                    <div className="text-white/60">{activeDelib.floorPlan.subterraneanZones.join(' · ')}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {subTab === 'planner' && (
            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex items-center gap-2 text-xs font-black text-white">
                <Building2 className="h-4 w-4 text-amber-300" />
                Convene Architecture Council + Urban Planner on a Custom Parcel
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-[11px] text-white/65">
                  Zoning District
                  <select
                    value={planDistrict}
                    onChange={(e) => setPlanDistrict(e.target.value as IronportDistrictCode)}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white"
                  >
                    {Object.values(IRONPORT_ZONING_DISTRICTS).map((d) => (
                      <option key={d.code} value={d.code}>{d.code} ({d.maxHeightM}m max)</option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] text-white/65">
                  Lot Width (m)
                  <input type="number" min={16} max={74} value={planW} onChange={(e) => setPlanW(Number(e.target.value) || 34)} className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white" />
                </label>
                <label className="text-[11px] text-white/65">
                  Lot Depth (m)
                  <input type="number" min={16} max={64} value={planD} onChange={(e) => setPlanD(Number(e.target.value) || 30)} className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white" />
                </label>
                <label className="text-[11px] text-white/65">
                  Target Height (m)
                  <input type="number" min={35} max={360} value={planTargetH} onChange={(e) => setPlanTargetH(Number(e.target.value) || 160)} className="mt-1 w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-2 text-xs text-white" />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-white/65">
                  Distance to Ironport Metro Station (m):
                  <input type="number" min={20} max={1000} value={planTransitDist} onChange={(e) => setPlanTransitDist(Number(e.target.value) || 200)} className="w-24 rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-xs text-white" />
                </label>
                <button
                  onClick={handleConveneCustom}
                  className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black text-black"
                  style={{ background: accent }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Convene Council & Generate Unique Tower
                </button>
              </div>
              <div className="rounded-xl border border-white/8 bg-black/30 p-3 text-[11px] text-white/70">
                <div className="font-bold text-amber-300">Active Zoning Compliance Notes:</div>
                {activeDelib.zoning.notes.map((n, i) => (
                  <div key={i} className="mt-0.5">• {n}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
