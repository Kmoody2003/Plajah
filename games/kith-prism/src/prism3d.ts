// games/kith-prism/src/prism3d.ts
//
// Gorgeous 3D WebGPU / WebGL2 renderer for Kith Prism:
// - Celestial Kith Sanctuary arena with procedural Aurora Sky Dome, floating monolith rings & starlight fireflies
// - 4-Face Rotating 3D Prism Tower with glowing runic crystal core & beveled gem-faceted blocks
// - Translucent animated 3D Hexagonal Forcefield Energy Domes + radial timer rings
// - Canonical 3D Kith via makeCreature() + optional normalized rello.glb / chora.glb via kithGltfLoader()
// - Pulsing holographic "BRIDGE HERE" beacon + spinning Sanctuary Escape Portal vortex

import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { characterById } from '../../../components/kithParty/catalog';
import { makeCreature } from '../../../components/kithParty/creatures3d';
import { kithGltfLoader } from '../../../components/kithParty/kithGltf';
import {
  COLS_PER_FACE,
  FACES,
  ROWS,
  STAGES,
  TOTAL_COLS,
  getActiveShieldEmitters,
  getGhostCells,
  getPieceCells,
  type FreedKith,
  type GridCoord,
  type KithId,
  type PrismEvent,
  type PrismState,
} from '../../../playkit/physics/kithPrism';
import {
  ThermalFrameGovernor,
  classifySiliconProfile,
  computeAdaptiveFov,
  computeBudgetedPixelRatio,
  detectMobileBrowserClient,
  type MobileFirstProfile,
} from '../../../playkit/platform/mobileStandard';
import {
  CELL_SIZE,
  CORE_HALF,
  FACE_DIST,
  PrismFxSystem,
  TOWER_BASE_Y,
  prismCellToTowerLocal,
  shortestAngleDelta,
} from './fx3d';

// ── Procedural Canvas Textures (100% WebGPU + WebGL2 compatible!) ───────────

function makeAuroraSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0.0, '#070a1c');
  bg.addColorStop(0.32, '#11163b');
  bg.addColorStop(0.58, '#1e1d52');
  bg.addColorStop(0.78, '#2f2059');
  bg.addColorStop(0.92, '#4a2b5e');
  bg.addColorStop(1.0, '#18102b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Flowing Aurora ribbons (cyan, emerald, magenta, warm gold)
  const ribbons = [
    { y: 175, amp: 34, freq: 2, color: 'rgba(50, 238, 255, 0.22)', w: 68 },
    { y: 210, amp: 42, freq: 3, color: 'rgba(196, 107, 255, 0.20)', w: 76 },
    { y: 255, amp: 28, freq: 2, color: 'rgba(72, 245, 178, 0.16)', w: 54 },
    { y: 345, amp: 18, freq: 1, color: 'rgba(255, 176, 92, 0.18)', w: 80 },
  ];
  for (const rb of ribbons) {
    ctx.save();
    ctx.filter = 'blur(18px)';
    ctx.strokeStyle = rb.color;
    ctx.lineWidth = rb.w;
    ctx.beginPath();
    for (let x = 0; x <= 1024; x += 16) {
      const a = (x / 1024) * Math.PI * 2 * rb.freq;
      const y = rb.y + Math.sin(a) * rb.amp + Math.cos(a * 0.5) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Starfield
  let seed = 4291;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 420; i++) {
    const x = rand() * 1024;
    const y = rand() * 380;
    const r = 0.5 + rand() * 1.9;
    const alpha = 0.35 + rand() * 0.65;
    const tints = ['#ffffff', '#bff8ff', '#ffe8b8', '#f4c8ff'];
    ctx.fillStyle = tints[Math.floor(rand() * tints.length)];
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makePrismCoreGridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#131d42');
  bg.addColorStop(0.5, '#192252');
  bg.addColorStop(1, '#0e1430');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle diagonal crystal reflections
  ctx.fillStyle = 'rgba(92, 232, 255, 0.05)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(140, 0);
  ctx.lineTo(40, 512);
  ctx.lineTo(0, 512);
  ctx.closePath();
  ctx.fill();

  // 6 columns x 14 rows glowing runic alignment grid
  ctx.strokeStyle = 'rgba(104, 234, 255, 0.28)';
  ctx.lineWidth = 2;
  for (let col = 0; col <= COLS_PER_FACE; col++) {
    const x = (col / COLS_PER_FACE) * 256;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let row = 0; row <= ROWS; row++) {
    const y = (row / ROWS) * 512;
    ctx.strokeStyle = row % 4 === 0 ? 'rgba(255, 214, 112, 0.34)' : 'rgba(104, 234, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHexShieldTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Soft cyan translucent glow base
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(64, 255, 240, 0.34)');
  grad.addColorStop(0.5, 'rgba(46, 235, 255, 0.16)');
  grad.addColorStop(1, 'rgba(255, 230, 128, 0.32)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Crisp glowing honeycomb hex grid
  ctx.strokeStyle = 'rgba(164, 255, 250, 0.88)';
  ctx.lineWidth = 2.4;
  const r = 20;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);

  for (let row = -1; row < 12; row++) {
    for (let col = -1; col < 12; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  return tex;
}

function makeGemFacetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, 128, 128);

  // Diagonal crystal bevel sheen
  const g = ctx.createLinearGradient(0, 0, 128, 128);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#e8f4ff');
  g.addColorStop(0.55, '#c6d6ee');
  g.addColorStop(1, '#f4fbff');
  ctx.fillStyle = g;
  ctx.fillRect(10, 10, 108, 108);

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 112, 112);

  // Inner prism diamond facet
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(64, 18);
  ctx.lineTo(110, 64);
  ctx.lineTo(64, 110);
  ctx.lineTo(18, 64);
  ctx.closePath();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeveledBlockGeometry(size = 0.88, bevel = 0.08): THREE.BufferGeometry {
  const half = size * 0.5 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-half, -half);
  shape.lineTo(half, -half);
  shape.lineTo(half, half);
  shape.lineTo(-half, half);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: size - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.center();
  return geo;
}

// ── Cage Visual Assembly ────────────────────────────────────────────────────

interface CageVisual {
  group: THREE.Group;
  kithRoot: THREE.Group;
  kithId: KithId;
  barMat: THREE.MeshStandardMaterial;
  hpOrb2: THREE.Mesh;
}

interface FreedKithVisual {
  group: THREE.Group;
  kithRoot: THREE.Group;
  kithId: KithId;
  auraRing: THREE.Mesh;
  auraMat: THREE.MeshBasicMaterial;
  boostTrail: THREE.Mesh;
  boostMat: THREE.MeshBasicMaterial;
}

interface RendererLike {
  domElement: HTMLCanvasElement;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  setPixelRatio(ratio: number): void;
  setSize(w: number, h: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

export class Prism3DView {
  readonly renderer: RendererLike;
  readonly backendLabel: 'webgpu' | 'webgl2';
  readonly profile: MobileFirstProfile;
  readonly governor: ThermalFrameGovernor;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.2, 240);
  readonly fx: PrismFxSystem;

  private readonly towerGroup = new THREE.Group();
  private readonly skyDome: THREE.Mesh;
  private readonly monolithRingA: THREE.Mesh;
  private readonly monolithRingB: THREE.Mesh;
  private readonly obelisks: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
  private readonly fireflies: THREE.InstancedMesh;
  private readonly fireflyData: Array<{ angle: number; radius: number; y: number; speed: number; phase: number }> = [];

  // Grid blocks instanced mesh (1 draw call for all locked crystal/resonance blocks!)
  private readonly blockGeo: THREE.BufferGeometry;
  private readonly lockedInstanced: THREE.InstancedMesh;
  private readonly lockedCapacity = TOTAL_COLS * ROWS;

  // Special Forcefield emitter blocks & 3D Hexagonal Energy Shield Domes
  private readonly hexShieldTex: THREE.CanvasTexture;
  private readonly forcefieldBlockPool: Array<{ group: THREE.Group; core: THREE.Mesh; mat: THREE.MeshStandardMaterial }> = [];
  private readonly shieldDomePool: Array<{ group: THREE.Group; domeMat: THREE.MeshBasicMaterial; ring: THREE.Mesh }> = [];

  // Active falling piece (4 gem blocks) & ghost drop wireframe (4 cells)
  private readonly activePieceMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }> = [];
  private readonly ghostMeshes: Array<{ box: THREE.LineSegments; pad: THREE.Mesh; lineMat: THREE.LineBasicMaterial; padMat: THREE.MeshBasicMaterial }> = [];

  // Holographic "BRIDGE HERE" beacons
  private readonly beaconPool: Array<{ group: THREE.Group; chevron: THREE.Mesh; wireMat: THREE.LineBasicMaterial }> = [];

  // Pulsing golden 3D Tutorial Target guide boxes (up to 4 cells)
  private readonly tutTargetPool: Array<{ box: THREE.LineSegments; pad: THREE.Mesh; lineMat: THREE.LineBasicMaterial; padMat: THREE.MeshBasicMaterial }> = [];
  private tutorialTargets: GridCoord[] = [];

  // Sanctuary Escape Portal
  private readonly portalGroup = new THREE.Group();
  private readonly portalRingOuter: THREE.Mesh;
  private readonly portalRingInner: THREE.Mesh;
  private readonly portalDisc: THREE.Mesh;
  private readonly portalLight: THREE.PointLight;

  // Dynamic 3D Kith visuals (caged & freed)
  private readonly cageVisuals = new Map<string, CageVisual>();
  private readonly freedVisuals = new Map<string, FreedKithVisual>();
  private readonly glbTemplates = new Map<KithId, THREE.Group>();

  // Camera & Tower Spring Rotation State
  private currentTowerYaw = 0;
  private peekYaw = 0;
  private peekPitch = 0;
  private isDragging = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private lastViewportW = 1280;
  private lastViewportH = 720;
  private elapsed = 0;
  private lastStageAccent = '';
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly coreGlowMat: THREE.MeshStandardMaterial;
  private readonly rimLight: THREE.DirectionalLight;

  private constructor(
    renderer: RendererLike,
    backendLabel: 'webgpu' | 'webgl2',
    profile: MobileFirstProfile,
    container: HTMLElement,
  ) {
    this.renderer = renderer;
    this.backendLabel = backendLabel;
    this.profile = profile;
    this.governor = new ThermalFrameGovernor(profile);
    this.fx = new PrismFxSystem(profile.isMobile);

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const canvas = renderer.domElement;
    canvas.className = 'prism-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Kith Prism 3D rotating tower');
    container.prepend(canvas);

    this.scene.background = new THREE.Color(0x090b1d);
    this.scene.fog = new THREE.FogExp2(0x0d102a, 0.014);

    // ── Celestial Sky Dome ──────────────────────────────────────────────
    const skyTex = makeAuroraSkyTexture();
    const skyGeo = new THREE.SphereGeometry(95, 32, 20);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    // ── Sanctuary Lighting Rig ──────────────────────────────────────────
    const hemi = new THREE.HemisphereLight(0x88ebff, 0x26184a, 1.35);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff0d6, 2.35);
    keyLight.position.set(11, 20, 16);
    this.scene.add(keyLight);

    this.rimLight = new THREE.DirectionalLight(0xd968ff, 1.45);
    this.rimLight.position.set(-14, 13, -10);
    this.scene.add(this.rimLight);

    const underFill = new THREE.PointLight(0x32f0ff, 22, 32, 1.6);
    underFill.position.set(0, 1.2, 7.5);
    this.scene.add(underFill);

    // ── Floating Sanctuary Monolith Rings & Obelisks ────────────────────
    const stoneRingMat = new THREE.MeshStandardMaterial({
      color: 0x222952,
      roughness: 0.34,
      metalness: 0.72,
      emissive: 0x182b5c,
      emissiveIntensity: 0.55,
    });
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0x6b4410,
      emissiveIntensity: 0.45,
    });

    // Celestial Sanctuary monolith rings: one crowning halo gracefully behind the tower and one floating below the pedestal (never occluding the prism!)
    this.monolithRingA = new THREE.Mesh(new THREE.TorusGeometry(10.8, 0.26, 10, 64), stoneRingMat);
    this.monolithRingA.position.set(0, -1.65, 0);
    this.monolithRingA.rotation.set(Math.PI * 0.5, 0, 0);
    this.scene.add(this.monolithRingA);

    this.monolithRingB = new THREE.Mesh(new THREE.TorusGeometry(12.2, 0.18, 10, 64), goldTrimMat);
    this.monolithRingB.position.set(0, 8.2, -13.5);
    this.monolithRingB.rotation.set(0.18, -0.14, 0);
    this.scene.add(this.monolithRingB);

    const obeliskGeo = new THREE.OctahedronGeometry(1.15, 0);
    const obeliskMat = new THREE.MeshStandardMaterial({
      color: 0x2a3b74,
      roughness: 0.25,
      metalness: 0.55,
      emissive: 0x1b4570,
      emissiveIntensity: 0.5,
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const rad = 16.5 + (i % 2) * 4.5;
      const baseY = 3.5 + (i % 3) * 3.4;
      const m = new THREE.Mesh(obeliskGeo, obeliskMat);
      m.scale.set(0.65, 2.3 + (i % 2) * 0.8, 0.65);
      m.position.set(Math.sin(a) * rad, baseY, Math.cos(a) * rad);
      this.scene.add(m);
      this.obelisks.push({ mesh: m, baseY, phase: i * 1.1 });
    }

    // Drifting starlight fireflies (1 draw call!)
    const flyCount = profile.isMobile ? 64 : 120;
    const flyGeo = new THREE.OctahedronGeometry(0.09, 0);
    const flyMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.fireflies = new THREE.InstancedMesh(flyGeo, flyMat, flyCount);
    this.fireflies.frustumCulled = false;
    const flyPalette = [new THREE.Color('#66f7ff'), new THREE.Color('#ffe580'), new THREE.Color('#e28cff')];
    for (let i = 0; i < flyCount; i++) {
      this.fireflyData.push({
        angle: Math.random() * Math.PI * 2,
        radius: 6.2 + Math.random() * 14,
        y: Math.random() * 18,
        speed: 0.14 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
      });
      this.fireflies.setColorAt(i, flyPalette[i % flyPalette.length]);
    }
    if (this.fireflies.instanceColor) this.fireflies.instanceColor.needsUpdate = true;
    this.scene.add(this.fireflies);

    // ── The Rotating 3D Prism Tower ─────────────────────────────────────
    this.scene.add(this.towerGroup);
    this.towerGroup.add(this.fx.group);

    // Reflective obsidian & gold crystalline pedestal
    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 6.4, 1.35, 8),
      new THREE.MeshStandardMaterial({
        color: 0x161936,
        roughness: 0.22,
        metalness: 0.78,
        emissive: 0x0d1538,
        emissiveIntensity: 0.5,
      }),
    );
    pedBase.position.y = -0.7;
    this.towerGroup.add(pedBase);

    const pedRim = new THREE.Mesh(new THREE.TorusGeometry(4.95, 0.12, 8, 32), goldTrimMat);
    pedRim.rotation.x = Math.PI / 2;
    pedRim.position.y = 0.02;
    this.towerGroup.add(pedRim);

    const pedGlowRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.35, 0.06, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x3ef5ff, transparent: true, opacity: 0.85 }),
    );
    pedGlowRing.rotation.x = Math.PI / 2;
    pedGlowRing.position.y = 0.04;
    this.towerGroup.add(pedGlowRing);

    // Central translucent crystal spire core with runic 6x14 alignment grid
    const coreGridTex = makePrismCoreGridTexture();
    const coreHeight = ROWS * CELL_SIZE + 0.1;
    const coreMat = new THREE.MeshPhysicalMaterial({
      map: coreGridTex,
      color: 0x263468,
      emissive: 0x142c5c,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.35,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.94,
    });
    const coreBox = new THREE.Mesh(
      new THREE.BoxGeometry(CORE_HALF * 2, coreHeight, CORE_HALF * 2),
      coreMat,
    );
    coreBox.position.y = TOWER_BASE_Y + (ROWS - 1) * 0.5 * CELL_SIZE;
    this.towerGroup.add(coreBox);

    // Glowing inner crystal spine visible at top & seams
    this.coreGlowMat = new THREE.MeshStandardMaterial({
      color: 0x38f2ff,
      emissive: 0x28d6ff,
      emissiveIntensity: 1.5,
      roughness: 0.1,
      metalness: 0.1,
    });
    const crownCap = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), this.coreGlowMat);
    crownCap.scale.set(1.2, 0.7, 1.2);
    crownCap.position.y = TOWER_BASE_Y + ROWS * CELL_SIZE + 0.28;
    this.towerGroup.add(crownCap);

    // 4 Corner crystal bevel pillars so the 4 faces frame cleanly
    const pillarGeo = new THREE.CylinderGeometry(0.18, 0.18, coreHeight + 0.3, 6);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, goldTrimMat);
        pillar.position.set(sx * (CORE_HALF + 0.04), coreBox.position.y, sz * (CORE_HALF + 0.04));
        this.towerGroup.add(pillar);
      }
    }

    // ── Beveled Gem-Faceted Block Pool & Instanced Grid ─────────────────
    this.blockGeo = createBeveledBlockGeometry(0.9, 0.085);
    const facetTex = makeGemFacetTexture();

    const lockedMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: facetTex,
      roughness: 0.18,
      metalness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      emissive: 0x161b34,
      emissiveIntensity: 0.32,
    });
    this.lockedInstanced = new THREE.InstancedMesh(this.blockGeo, lockedMat, this.lockedCapacity);
    this.lockedInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lockedInstanced.frustumCulled = false;
    this.towerGroup.add(this.lockedInstanced);

    // Forcefield Emitter block pool (max 28 simultaneous emitters)
    this.hexShieldTex = makeHexShieldTexture();
    const diamondGeo = new THREE.OctahedronGeometry(0.28, 0);
    const diamondMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0 });
    for (let i = 0; i < 28; i++) {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0x2ef5e8,
        map: facetTex,
        emissive: 0x1de8d8,
        emissiveIntensity: 1.05,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.92,
      });
      const outer = new THREE.Mesh(this.blockGeo, mat);
      const core = new THREE.Mesh(diamondGeo, diamondMat);
      g.add(outer, core);
      g.visible = false;
      this.towerGroup.add(g);
      this.forcefieldBlockPool.push({ group: g, core, mat });
    }

    // 3D Translucent Hexagonal Energy Shield Domes (max 16 simultaneous emitter canopies)
    const domeGeo = new THREE.CylinderGeometry(1.55, 1.75, 4.6, 6, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
    const ringGeo = new THREE.TorusGeometry(0.68, 0.055, 6, 24);
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const domeMat = new THREE.MeshBasicMaterial({
        map: this.hexShieldTex,
        color: 0x3ef8f0,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dome = new THREE.Mesh(domeGeo, domeMat);
      dome.position.set(0, -0.8, 0.22);
      g.add(dome);

      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffe880,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.position.set(0, 0.56, 0.45);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);

      g.visible = false;
      this.towerGroup.add(g);
      this.shieldDomePool.push({ group: g, domeMat, ring });
    }

    // Active falling piece (4 blocks) + Ghost projection (4 wireframe boxes + landing pads)
    const ghostEdgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.92, 0.92, 0.92));
    const ghostPadGeo = new THREE.BoxGeometry(0.86, 0.86, 0.86);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x32e6ff,
        map: facetTex,
        emissive: 0x32e6ff,
        emissiveIntensity: 0.65,
        roughness: 0.14,
        metalness: 0.22,
      });
      const mesh = new THREE.Mesh(this.blockGeo, mat);
      mesh.visible = false;
      this.towerGroup.add(mesh);
      this.activePieceMeshes.push({ mesh, mat });

      const lineMat = new THREE.LineBasicMaterial({ color: 0x99f8ff, transparent: true, opacity: 0.9 });
      const box = new THREE.LineSegments(ghostEdgesGeo, lineMat);
      box.visible = false;
      this.towerGroup.add(box);

      const padMat = new THREE.MeshBasicMaterial({
        color: 0x55f0ff,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pad = new THREE.Mesh(ghostPadGeo, padMat);
      pad.visible = false;
      this.towerGroup.add(pad);

      this.ghostMeshes.push({ box, pad, lineMat, padMat });
    }

    // Golden 3D Interactive Tutorial Target highlight cells (4 boxes)
    const tutWireGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.96, 0.96));
    const tutPadGeo = new THREE.BoxGeometry(0.88, 0.88, 0.88);
    for (let i = 0; i < 4; i++) {
      const lineMat = new THREE.LineBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.96 });
      const box = new THREE.LineSegments(tutWireGeo, lineMat);
      box.visible = false;
      this.towerGroup.add(box);

      const padMat = new THREE.MeshBasicMaterial({
        color: 0xffd24a,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pad = new THREE.Mesh(tutPadGeo, padMat);
      pad.visible = false;
      this.towerGroup.add(pad);

      this.tutTargetPool.push({ box, pad, lineMat, padMat });
    }

    // Holographic "BRIDGE HERE" Beacons (up to 4 simultaneous freed Kith)
    const beaconWireGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.88, 0.88, 0.88));
    const chevGeo = new THREE.ConeGeometry(0.24, 0.42, 4);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const wireMat = new THREE.LineBasicMaterial({ color: 0x48ffe8, transparent: true, opacity: 0.95 });
      const wire = new THREE.LineSegments(beaconWireGeo, wireMat);
      const fill = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 0.82, 0.82),
        new THREE.MeshBasicMaterial({
          color: 0x36f5e8,
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const chevron = new THREE.Mesh(
        chevGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.95 }),
      );
      chevron.rotation.x = Math.PI;
      chevron.position.set(0, 0.85, 0.25);
      g.add(wire, fill, chevron);
      g.visible = false;
      this.towerGroup.add(g);
      this.beaconPool.push({ group: g, chevron, wireMat });
    }

    // ── Sanctuary Escape Portal Vortex ──────────────────────────────────
    const dais = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.18, 1.05),
      new THREE.MeshStandardMaterial({
        color: 0xffd559,
        emissive: 0xc27b10,
        emissiveIntensity: 0.7,
        roughness: 0.2,
        metalness: 0.75,
      }),
    );
    dais.position.set(0, -0.44, 0);
    this.portalGroup.add(dais);

    this.portalRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.085, 10, 28),
      new THREE.MeshStandardMaterial({
        color: 0xffe169,
        emissive: 0xffb830,
        emissiveIntensity: 1.5,
        roughness: 0.15,
        metalness: 0.75,
      }),
    );
    this.portalRingOuter.position.set(0, 0.12, 0.16);
    this.portalGroup.add(this.portalRingOuter);

    this.portalRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.39, 0.055, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x48f7ff, blending: THREE.AdditiveBlending }),
    );
    this.portalRingInner.position.set(0, 0.12, 0.16);
    this.portalGroup.add(this.portalRingInner);

    this.portalDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.38, 24),
      new THREE.MeshBasicMaterial({
        color: 0xc46bff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.portalDisc.position.set(0, 0.12, 0.15);
    this.portalGroup.add(this.portalDisc);

    this.portalLight = new THREE.PointLight(0xffd86b, 14, 12, 1.8);
    this.portalLight.position.set(0, 0.3, 0.85);
    this.portalGroup.add(this.portalLight);
    this.towerGroup.add(this.portalGroup);

    // ── Mouse / Touch Drag Orbit Peek ───────────────────────────────────
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.isDragging = true;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.peekYaw = Math.max(-0.95, Math.min(0.95, this.peekYaw + dx * 0.0065));
      this.peekPitch = Math.max(-0.28, Math.min(0.38, this.peekPitch + dy * 0.0045));
    });
    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    // Optional async GLB upgrade for Reello and Chora
    this.preloadCanonicalGlbs();
    this.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
  }

  static async create(container: HTMLElement): Promise<Prism3DView> {
    const client = detectMobileBrowserClient();
    const hasGpuApi = typeof navigator !== 'undefined' && 'gpu' in navigator;

    let renderer: RendererLike | null = null;
    let backend: 'webgpu' | 'webgl2' = 'webgl2';

    if (hasGpuApi) {
      try {
        const gpuRenderer = new GPU.WebGPURenderer({ antialias: true });
        await gpuRenderer.init();
        renderer = gpuRenderer as unknown as RendererLike;
        backend = 'webgpu';
      } catch {
        renderer = null;
      }
    }

    if (!renderer) {
      const glRenderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer = glRenderer;
      backend = 'webgl2';
    }

    const profile = classifySiliconProfile({
      isMobile: client.isMobile,
      isTv: client.isTv,
      isAndroidApp: client.isAndroidApp,
      hasWebGpu: backend === 'webgpu',
    });

    return new Prism3DView(renderer, backend, profile, container);
  }

  private preloadCanonicalGlbs(): void {
    if (typeof window === 'undefined') return;
    try {
      const loader = kithGltfLoader();
      for (const id of ['rello', 'chora'] as const) {
        loader.load(
          `/kith-party/models/${id}.glb`,
          (gltf) => {
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const size = new THREE.Vector3();
            box.getSize(size);
            const h = Math.max(0.01, size.y);
            const scale = 1.15 / h;
            root.scale.setScalar(scale);
            const scaledBox = new THREE.Box3().setFromObject(root);
            const center = new THREE.Vector3();
            scaledBox.getCenter(center);
            root.position.set(-center.x, -scaledBox.min.y, -center.z);
            const wrapper = new THREE.Group();
            wrapper.add(root);
            this.glbTemplates.set(id, wrapper);
          },
          undefined,
          () => {
            // Silently stay on procedural makeCreature() fallback
          },
        );
      }
    } catch {
      // Silently stay on procedural makeCreature() fallback
    }
  }

  private buildKithMesh(kithId: KithId): THREE.Group {
    const glb = this.glbTemplates.get(kithId);
    if (glb) {
      return glb.clone(true);
    }
    const creature = makeCreature(characterById(kithId));
    // Normalize creature height to ~1.12 units resting at y = 0
    const box = new THREE.Box3().setFromObject(creature);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = 1.12 / Math.max(0.2, size.y);
    creature.scale.setScalar(scale);
    creature.position.y = -box.min.y * scale;
    const holder = new THREE.Group();
    holder.add(creature);
    return holder;
  }

  private createCageVisual(kithId: KithId): CageVisual {
    const group = new THREE.Group();

    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x1a1029,
      roughness: 0.28,
      metalness: 0.8,
      emissive: 0x26082c,
      emissiveIntensity: 0.55,
    });
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xff2f75,
      emissive: 0xff1e64,
      emissiveIntensity: 1.9,
      roughness: 0.15,
      metalness: 0.2,
    });

    // Top & bottom obsidian cage plates
    const capGeo = new THREE.BoxGeometry(0.96, 0.11, 0.96);
    const topCap = new THREE.Mesh(capGeo, obsidianMat);
    topCap.position.y = 0.43;
    const botCap = new THREE.Mesh(capGeo, obsidianMat);
    botCap.position.y = -0.43;
    group.add(topCap, botCap);

    // 8 glowing crimson energy cage bars around the perimeter
    const barGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.82, 6);
    const barOffsets: Array<[number, number]> = [
      [-0.4, 0.4], [0, 0.42], [0.4, 0.4],
      [0.42, 0], [0.4, -0.4], [0, -0.42],
      [-0.4, -0.4], [-0.42, 0],
    ];
    for (const [bx, bz] of barOffsets) {
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(bx, 0, bz);
      group.add(bar);
    }

    // 2nd HP armored seal crystal above cage
    const hpOrb2 = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({ color: 0xff80b5 }),
    );
    hpOrb2.position.set(0, 0.58, 0.34);
    group.add(hpOrb2);

    const kithRoot = this.buildKithMesh(kithId);
    kithRoot.scale.setScalar(0.56);
    kithRoot.position.set(0, -0.36, 0.04);
    group.add(kithRoot);

    this.towerGroup.add(group);
    return { group, kithRoot, kithId, barMat, hpOrb2 };
  }

  private createFreedVisual(kithId: KithId): FreedKithVisual {
    const group = new THREE.Group();
    const kithRoot = this.buildKithMesh(kithId);
    kithRoot.scale.setScalar(0.68);
    kithRoot.position.y = -0.46;
    group.add(kithRoot);

    const auraMat = new THREE.MeshBasicMaterial({
      color: 0x32f5e8,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auraRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 24), auraMat);
    auraRing.rotation.x = Math.PI / 2;
    auraRing.position.y = -0.36;
    auraRing.visible = false;
    group.add(auraRing);

    const boostMat = new THREE.MeshBasicMaterial({
      color: 0xffe46b,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const boostTrail = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.04, 8, 24), boostMat);
    boostTrail.rotation.x = Math.PI / 2;
    boostTrail.position.y = -0.25;
    boostTrail.visible = false;
    group.add(boostTrail);

    this.towerGroup.add(group);
    return { group, kithRoot, kithId, auraRing, auraMat, boostTrail, boostMat };
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.lastViewportW = w;
    this.lastViewportH = h;
    const dpr = computeBudgetedPixelRatio(
      w,
      h,
      (window.devicePixelRatio || 1) * this.governor.scale,
      this.profile.gpu.maxRenderPixels,
      this.profile.gpu.maxPixelRatio,
    );
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = computeAdaptiveFov(44, aspect, 68);
    this.camera.updateProjectionMatrix();
  }

  setTutorialTargets(cells: GridCoord[]): void {
    this.tutorialTargets = cells;
  }

  syncAndRender(state: PrismState, events: PrismEvent[], dt: number, nowMs: number): void {
    this.elapsed += dt;

    // Thermal 60 FPS dynamic DPR scaling
    const newScale = this.governor.recordFrame(dt * 1000, nowMs);
    if (newScale !== null) {
      this.resize(this.lastViewportW, this.lastViewportH);
    }

    // Consume gameplay FX events
    if (events.length > 0) {
      this.fx.consumeEvents(events);
    }

    // Stage palette tinting for atmosphere
    const stage = STAGES[state.stageIndex] ?? STAGES[0];
    if (stage.accentColor !== this.lastStageAccent) {
      this.lastStageAccent = stage.accentColor;
      this.rimLight.color.set(stage.accentColor);
    }

    // Smooth 3D Tower Rotation toward activeFace (or gentle attract spin on title screen)
    if (state.phase === 'title') {
      this.currentTowerYaw += dt * 0.26;
    } else {
      const targetYaw = -state.activeFace * (Math.PI / 2);
      const delta = shortestAngleDelta(this.currentTowerYaw, targetYaw);
      this.currentTowerYaw += delta * Math.min(1, dt * 10.5);
    }

    // Gently spring mouse-drag peek back toward neutral when released
    if (!this.isDragging) {
      this.peekYaw *= Math.exp(-dt * 4.5);
      this.peekPitch *= Math.exp(-dt * 4.5);
    }
    this.towerGroup.rotation.y = this.currentTowerYaw + this.peekYaw;

    // Hero 3D angled camera framing (shows full 14-row crystal tower + adjacent 3D wrap face!) + trauma shake + zoom punch
    const shake = this.fx.shakeTrauma * this.fx.shakeTrauma * 0.34;
    const sx = shake > 0.001 ? (Math.sin(this.elapsed * 57) * 0.6 + Math.cos(this.elapsed * 91) * 0.4) * shake : 0;
    const sy = shake > 0.001 ? Math.cos(this.elapsed * 73) * shake : 0;
    const portraitBoost = this.camera.aspect < 0.85 ? 5.2 : this.camera.aspect < 1.1 ? 2.4 : 0;
    const baseDist = 24.4 + portraitBoost - this.fx.zoomPunch * 0.85;
    const heroYaw = 0.29 + Math.sin(this.elapsed * 0.45) * 0.025;
    const camX = Math.sin(heroYaw) * baseDist + sx;
    const camZ = Math.cos(heroYaw) * baseDist;
    const camY = 10.6 + this.peekPitch * 6.5 + sy;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 6.85, 0);

    // Animate Celestial Sanctuary ambiance
    this.skyDome.rotation.y = this.elapsed * 0.012;
    this.monolithRingA.rotation.z = this.elapsed * 0.11;
    this.monolithRingB.rotation.z = -this.elapsed * 0.075;
    for (const ob of this.obelisks) {
      ob.mesh.position.y = ob.baseY + Math.sin(this.elapsed * 0.9 + ob.phase) * 0.55;
      ob.mesh.rotation.y = this.elapsed * 0.3 + ob.phase;
    }

    for (let i = 0; i < this.fireflyData.length; i++) {
      const f = this.fireflyData[i];
      const y = (f.y + this.elapsed * f.speed * 1.4) % 18;
      const a = f.angle + this.elapsed * f.speed * 0.25;
      const s = 0.65 + Math.sin(this.elapsed * 3.5 + f.phase) * 0.35;
      this.dummy.position.set(Math.sin(a) * f.radius, y - 0.5, Math.cos(a) * f.radius);
      this.dummy.rotation.set(this.elapsed + f.phase, this.elapsed * 0.7, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.fireflies.setMatrixAt(i, this.dummy.matrix);
    }
    this.fireflies.instanceMatrix.needsUpdate = true;

    this.coreGlowMat.emissiveIntensity = 1.35 + Math.sin(this.elapsed * 3.2) * 0.35;
    this.hexShieldTex.offset.y = -this.elapsed * 0.42;
    this.hexShieldTex.offset.x = this.elapsed * 0.14;

    // ── Sync Locked Grid Blocks, Forcefield Emitters, and Caged Kith ────
    let instIdx = 0;
    let ffIdx = 0;
    const seenCages = new Set<string>();

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < TOTAL_COLS; c++) {
        const cell = state.grid[r][c];
        if (!cell) continue;

        const pose = prismCellToTowerLocal(c, r, 0);

        if (cell.kind === 'cage' && cell.cage && !cell.cage.rescued) {
          const cageKey = `${c},${r},${cell.cage.kithId}`;
          seenCages.add(cageKey);
          let vis = this.cageVisuals.get(cageKey);
          if (!vis) {
            vis = this.createCageVisual(cell.cage.kithId);
            this.cageVisuals.set(cageKey, vis);
          }
          const shiver = Math.sin(this.elapsed * 14 + c) * 0.045;
          vis.group.position.copy(pose.position);
          vis.group.rotation.y = pose.yaw;
          vis.kithRoot.position.x = shiver;
          vis.kithRoot.rotation.y = Math.sin(this.elapsed * 3.2 + r) * 0.22;
          vis.hpOrb2.visible = cell.cage.hp >= 2;
          vis.hpOrb2.rotation.y = this.elapsed * 2.5;
          const flash = cell.cage.hitFlash;
          vis.barMat.emissiveIntensity = 1.7 + flash * 3.5 + Math.sin(this.elapsed * 9 + c) * 0.3;
          vis.barMat.color.setHex(cell.cage.hp === 1 && cell.cage.maxHp === 2 ? 0xffa640 : 0xff2f75);
          continue;
        }

        if (cell.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0 && ffIdx < this.forcefieldBlockPool.length) {
          const fb = this.forcefieldBlockPool[ffIdx++];
          fb.group.visible = true;
          fb.group.position.copy(pose.position);
          fb.group.rotation.y = pose.yaw;
          fb.core.rotation.set(this.elapsed * 2.2, this.elapsed * 3.1, 0);
          const ratio = Math.min(1, (cell.shieldTimer ?? 0) / Math.max(1, cell.shieldMax ?? 10));
          const blink = ratio < 0.22 ? 0.5 + Math.abs(Math.sin(this.elapsed * 16)) * 0.7 : 1.0;
          fb.mat.emissiveIntensity = (0.95 + Math.sin(this.elapsed * 5 + c) * 0.25) * blink;
          continue;
        }

        // Standard crystal / resonance / expired forcefield block (1 InstancedMesh draw call!)
        this.dummy.position.copy(pose.position);
        this.dummy.rotation.set(0, pose.yaw, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.lockedInstanced.setMatrixAt(instIdx, this.dummy.matrix);
        this.tmpColor.set(cell.color);
        if (cell.kind === 'resonance') {
          const pulse = 0.14 * Math.sin(this.elapsed * 7 + c);
          this.tmpColor.offsetHSL(0, 0.05, pulse);
        }
        this.lockedInstanced.setColorAt(instIdx, this.tmpColor);
        instIdx++;
      }
    }

    this.lockedInstanced.count = instIdx;
    this.lockedInstanced.instanceMatrix.needsUpdate = true;
    if (this.lockedInstanced.instanceColor) this.lockedInstanced.instanceColor.needsUpdate = true;

    for (let i = ffIdx; i < this.forcefieldBlockPool.length; i++) {
      this.forcefieldBlockPool[i].group.visible = false;
    }

    // Remove broken cages
    for (const [key, vis] of this.cageVisuals.entries()) {
      if (!seenCages.has(key)) {
        this.towerGroup.remove(vis.group);
        this.cageVisuals.delete(key);
      }
    }

    // ── Sync 3D Hexagonal Forcefield Energy Shield Domes ────────────────
    const emitters = getActiveShieldEmitters(state);
    // Deduplicate domes by column so stacked Forcefield blocks share one clean glowing canopy
    const highestPerCol = new Map<number, (typeof emitters)[number]>();
    for (const em of emitters) {
      const prev = highestPerCol.get(em.col);
      if (!prev || em.row > prev.row) highestPerCol.set(em.col, em);
    }
    let domeIdx = 0;
    for (const em of highestPerCol.values()) {
      if (domeIdx >= this.shieldDomePool.length) break;
      const slot = this.shieldDomePool[domeIdx++];
      const pose = prismCellToTowerLocal(em.col, em.row, 0.18);
      const ratio = Math.min(1, em.remaining / Math.max(1, em.max));
      const coverHeight = Math.max(2.6, (em.row + 2.4) * CELL_SIZE);
      slot.group.visible = true;
      slot.group.position.copy(pose.position);
      slot.group.rotation.y = pose.yaw;
      const widthScale = em.radiusCols >= 2 ? 1.52 : 1.08;
      slot.group.scale.set(widthScale, coverHeight / 4.6, 1.0);
      const flicker = ratio < 0.2 ? 0.4 + Math.abs(Math.sin(this.elapsed * 18)) * 0.6 : 1.0;
      slot.domeMat.opacity = (0.34 + Math.sin(this.elapsed * 4.5 + em.col) * 0.08) * flicker;
      slot.ring.scale.setScalar(0.55 + ratio * 0.6);
      slot.ring.rotation.z = this.elapsed * 2.2;
    }
    for (let i = domeIdx; i < this.shieldDomePool.length; i++) {
      this.shieldDomePool[i].group.visible = false;
    }

    // ── Sync Active Piece & Ghost Drop Projection ───────────────────────
    if (state.activePiece && state.phase === 'playing') {
      const cells = getPieceCells(state.activePiece);
      const ghost = getGhostCells(state);
      const isFF = state.activePiece.kind === 'forcefield';
      const isRes = state.activePiece.kind === 'resonance';

      for (let i = 0; i < 4; i++) {
        const am = this.activePieceMeshes[i];
        const gm = this.ghostMeshes[i];
        const cell = cells[i];
        const gCell = ghost[i];

        if (cell) {
          const pose = prismCellToTowerLocal(cell.col, cell.row, 0.06);
          am.mesh.visible = true;
          am.mesh.position.copy(pose.position);
          am.mesh.rotation.y = pose.yaw;
          am.mat.color.set(state.activePiece.color);
          am.mat.emissive.set(isFF ? '#18c8d8' : isRes ? '#d84098' : state.activePiece.color);
          am.mat.emissiveIntensity = isFF
            ? 0.52 + Math.sin(this.elapsed * 9) * 0.16
            : isRes
              ? 0.55 + Math.sin(this.elapsed * 7) * 0.15
              : 0.32;
        } else {
          am.mesh.visible = false;
        }

        if (gCell && gCell.row < ROWS) {
          const gPose = prismCellToTowerLocal(gCell.col, gCell.row, 0.04);
          gm.box.visible = true;
          gm.pad.visible = true;
          gm.box.position.copy(gPose.position);
          gm.box.rotation.y = gPose.yaw;
          gm.pad.position.copy(gPose.position);
          gm.pad.rotation.y = gPose.yaw;
          gm.lineMat.color.set(isFF ? '#48fff2' : isRes ? '#ff9ee0' : state.activePiece.accent);
          gm.padMat.color.set(state.activePiece.color);
          gm.padMat.opacity = 0.14 + Math.sin(this.elapsed * 6) * 0.05;
        } else {
          gm.box.visible = false;
          gm.pad.visible = false;
        }
      }
    } else {
      for (let i = 0; i < 4; i++) {
        this.activePieceMeshes[i].mesh.visible = false;
        this.ghostMeshes[i].box.visible = false;
        this.ghostMeshes[i].pad.visible = false;
      }
    }

    // ── Sync Pulsing Golden 3D Tutorial Target Guides ───────────────────
    const tutPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6.5);
    for (let i = 0; i < this.tutTargetPool.length; i++) {
      const slot = this.tutTargetPool[i];
      const cell = this.tutorialTargets[i];
      if (cell) {
        const pose = prismCellToTowerLocal(cell.col, cell.row, 0.06);
        slot.box.visible = true;
        slot.pad.visible = true;
        slot.box.position.copy(pose.position);
        slot.box.rotation.y = pose.yaw;
        slot.pad.position.copy(pose.position);
        slot.pad.rotation.y = pose.yaw;
        slot.box.scale.setScalar(0.98 + tutPulse * 0.06);
        slot.padMat.opacity = 0.16 + tutPulse * 0.2;
        slot.lineMat.opacity = 0.72 + tutPulse * 0.28;
      } else {
        slot.box.visible = false;
        slot.pad.visible = false;
      }
    }

    // ── Sync Freed Autonomous 3D Kith & "BRIDGE HERE" Hologram Beacons ──
    const activeKithIds = new Set<string>();
    let beaconIdx = 0;

    for (const kith of state.freedKith) {
      if (kith.escaped) continue;
      activeKithIds.add(kith.id);
      let vis = this.freedVisuals.get(kith.id);
      if (!vis) {
        vis = this.createFreedVisual(kith.kithId);
        this.freedVisuals.set(kith.id, vis);
      }

      this.syncFreedKithVisual(kith, vis);

      if (kith.state === 'waiting-bridge' && kith.needCell && beaconIdx < this.beaconPool.length) {
        const b = this.beaconPool[beaconIdx++];
        const bp = prismCellToTowerLocal(kith.needCell.col, kith.needCell.row, 0.08);
        b.group.visible = true;
        b.group.position.copy(bp.position);
        b.group.rotation.y = bp.yaw;
        b.chevron.position.y = 0.88 + Math.sin(this.elapsed * 6.5) * 0.18;
        b.chevron.rotation.y = this.elapsed * 3.0;
        b.wireMat.opacity = 0.55 + Math.abs(Math.sin(this.elapsed * 5.2)) * 0.45;
      }
    }

    for (const [id, vis] of this.freedVisuals.entries()) {
      if (!activeKithIds.has(id)) {
        this.towerGroup.remove(vis.group);
        this.freedVisuals.delete(id);
      }
    }
    for (let i = beaconIdx; i < this.beaconPool.length; i++) {
      this.beaconPool[i].group.visible = false;
    }

    // ── Sync Sanctuary Escape Portal Vortex ─────────────────────────────
    const portalPose = prismCellToTowerLocal(state.portal.col, state.portal.row, 0.05);
    this.portalGroup.position.copy(portalPose.position);
    this.portalGroup.rotation.y = portalPose.yaw;
    this.portalRingOuter.rotation.z = this.elapsed * 1.45;
    this.portalRingInner.rotation.z = -this.elapsed * 2.6;
    this.portalRingInner.rotation.x = Math.sin(this.elapsed * 1.9) * 0.25;
    const pScale = 0.92 + Math.sin(this.elapsed * 4.2) * 0.1;
    this.portalDisc.scale.setScalar(pScale);
    this.portalLight.intensity = 12 + Math.sin(this.elapsed * 5) * 3;

    // ── Update 3D FX & Render Frame ─────────────────────────────────────
    this.fx.update(dt, this.elapsed, state.warden);
    this.renderer.render(this.scene, this.camera);
  }

  private syncFreedKithVisual(kith: FreedKith, vis: FreedKithVisual): void {
    const pose = prismCellToTowerLocal(kith.col, kith.row, 0.08);
    vis.group.position.copy(pose.position);
    vis.group.rotation.y = pose.yaw;

    if (kith.state === 'escaping') {
      const t = kith.escapeProgress;
      const swirlAngle = t * Math.PI * 5;
      vis.kithRoot.position.set(
        Math.cos(swirlAngle) * (1 - t) * 0.25,
        -0.4 + t * 0.75,
        Math.sin(swirlAngle) * (1 - t) * 0.25,
      );
      vis.kithRoot.rotation.y = swirlAngle;
      vis.kithRoot.scale.setScalar(Math.max(0.05, 0.68 * (1 - t * 0.85)));
      vis.auraRing.visible = true;
      vis.auraMat.color.setHex(0xffe880);
      vis.boostTrail.visible = false;
      return;
    }

    vis.kithRoot.scale.setScalar(0.68);
    const bounce =
      kith.state === 'walking'
        ? Math.abs(Math.sin(this.elapsed * 13)) * 0.16
        : kith.state === 'celebrating'
          ? Math.abs(Math.sin(this.elapsed * 16)) * 0.26
          : Math.sin(this.elapsed * 4.2) * 0.05;

    vis.kithRoot.position.set(0, -0.46 + bounce, 0.08);
    // Face left/right along the prism face when moving, or look playfully toward the player when waiting
    const targetFaceYaw =
      kith.state === 'waiting-bridge' || kith.state === 'celebrating'
        ? Math.sin(this.elapsed * 2.8) * 0.35
        : kith.facing > 0
          ? Math.PI * 0.38
          : -Math.PI * 0.38;
    vis.kithRoot.rotation.y = targetFaceYaw;
    vis.kithRoot.rotation.z = kith.state === 'walking' ? Math.sin(this.elapsed * 13) * 0.1 : 0;

    // Protective Forcefield aura ring
    vis.auraRing.visible = kith.isShielded || kith.shieldFlashTimer > 0;
    if (vis.auraRing.visible) {
      vis.auraMat.color.setHex(kith.shieldFlashTimer > 0 ? 0xffe880 : 0x32f5e8);
      vis.auraRing.rotation.z = this.elapsed * 3.5;
      vis.auraRing.scale.setScalar(1.0 + Math.sin(this.elapsed * 9) * 0.1);
    }

    // Golden speed surge halo from Phase Pulse
    vis.boostTrail.visible = kith.speedBoostTimer > 0;
    if (vis.boostTrail.visible) {
      vis.boostTrail.rotation.z = -this.elapsed * 5.0;
    }
  }

  dispose(): void {
    this.renderer.dispose();
  }
}

export { FACES };
