// Shared Blue Lantern 3D Club / Alley venue builder.
// Uses the real baked Blue Lantern PBR surface maps (/venues/blue-lantern/tex/) and HDR room reflections
// (/venues/blue-lantern/pool-room/env.webp), WebGPU renderer with automatic WebGL2 fallback, and Plajah
// Mobile-First 60 FPS DPR/viewport governance.

import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import {
  classifySiliconProfile,
  computeBudgetedPixelRatio,
  installMobileViewportStandard,
  ThermalFrameGovernor,
} from '../../platform/mobileStandard';

const CLUB_BASE = '/venues/blue-lantern';
const POSTER_ASPECT = 512 / 744;

export interface VenueConfig {
  gameId: string;
  /** Room interior dimensions in meters */
  width: number;
  length: number;
  height: number;
  /** Floor Y level relative to the game origin (e.g. -0.76 when y=0 is tabletop, or 0 for alleys) */
  floorY: number;
  /** Center Z offset of the room relative to origin */
  centerZ?: number;
  /** Theme flavor */
  mood: 'club' | 'lounge' | 'alley';
  /** Include the Blue Lantern neon arch on the far wall (-Z) */
  archOnFarWall?: boolean;
  /** Optional posters to hang */
  posters?: boolean;
  /** Optional chalkboard on the side wall */
  chalkboard?: { title: string; subtitle: string; x: number; y: number; z: number; ry: number };
  /** Overhead key spotlight positions */
  overheadLamps?: Array<{ x: number; y: number; z: number; shadeColor?: number; intensity?: number }>;
}

export interface ParlorMaterials {
  brick: THREE.MeshStandardMaterial;
  darkWood: THREE.MeshStandardMaterial;
  tableWood: THREE.MeshStandardMaterial;
  boards: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  velvet: THREE.MeshStandardMaterial;
  lacquer: THREE.MeshStandardMaterial;
  walnutTex: THREE.CanvasTexture;
}

export interface ParlorVenueHandle {
  renderer: THREE.WebGLRenderer | GPU.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  roomGroup: THREE.Group;
  materials: ParlorMaterials;
  governor: ThermalFrameGovernor;
  canvas: HTMLCanvasElement;
  updateChalkboard: (names: [string, string], score: [number, number], note?: string) => void;
  resize: () => void;
  render: () => void;
  dispose: () => void;
}

/** Procedural rich walnut wood-grain texture matching games/pool/src/table3d.ts */
export function buildWalnutTexture(tint = '#7a4a2c'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = tint;
  g.fillRect(0, 0, c.width, c.height);
  const TAU = Math.PI * 2;
  let s = 1337;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 420; i++) {
    const y = rand() * 256;
    const a = 1.5 + rand() * 5.5;
    const k = 1 + Math.floor(rand() * 3);
    const p = rand() * TAU;
    const dark = rand();
    g.strokeStyle =
      dark < 0.62
        ? `rgba(38,17,8,${0.06 + rand() * 0.16})`
        : `rgba(196,128,76,${0.04 + rand() * 0.1})`;
    g.lineWidth = 0.6 + rand() * rand() * 5;
    g.beginPath();
    for (let x = 0; x <= 1024; x += 24) {
      const u = x / 1024;
      const yy = y + a * Math.sin(u * TAU * k + p) + a * 0.35 * Math.sin(u * TAU * (k + 3) + p * 2);
      if (x) g.lineTo(x, yy);
      else g.moveTo(x, yy);
    }
    g.stroke();
  }
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = `rgba(24,10,4,${0.12 + rand() * 0.22})`;
    g.fillRect(rand() * 1024, rand() * 256, 5 + rand() * 22, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Paint a Blue Lantern wall chalkboard texture. */
function paintChalkboard(
  title: string,
  subtitle: string,
  names: [string, string],
  score: [number, number],
  note: string,
  old?: THREE.CanvasTexture,
): THREE.CanvasTexture {
  const c = (old?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
  c.width = 768;
  c.height = 480;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1b2224';
  g.fillRect(0, 0, c.width, c.height);
  let s = 17;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 65; i++) {
    g.strokeStyle = `rgba(220,226,222,${0.014 + r() * 0.03})`;
    g.lineWidth = 18 + r() * 44;
    g.beginPath();
    const x = r() * c.width;
    const y = r() * c.height;
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 90, y - 40 + r() * 80, x + (r() - 0.3) * 320, y + (r() - 0.5) * 120);
    g.stroke();
  }
  const word = (
    text: string,
    x: number,
    y: number,
    px: number,
    align: CanvasTextAlign = 'center',
    col = 'rgba(238,238,228,.88)',
  ) => {
    g.font = `italic 600 ${px}px "Segoe Print", "Bradley Hand", Georgia, serif`;
    g.textAlign = align;
    g.fillStyle = col;
    g.fillText(text, x, y);
  };
  word(title, 384, 68, 44, 'center', 'rgba(150,192,244,.92)');
  word(subtitle, 384, 114, 24, 'center', 'rgba(238,232,218,.8)');
  g.strokeStyle = 'rgba(235,235,225,.65)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(48, 138);
  g.lineTo(720, 136);
  g.moveTo(384, 154);
  g.lineTo(382, 388);
  g.stroke();

  word(names[0], 212, 204, 38);
  word(names[1], 556, 204, 38);
  word(String(score[0]), 212, 326, 98, 'center', 'rgba(244,214,140,.95)');
  word(String(score[1]), 556, 326, 98, 'center', 'rgba(244,214,140,.95)');
  word(note || 'Blue Lantern Club', 384, 446, 28, 'center', 'rgba(244,214,140,.88)');

  if (old) {
    old.needsUpdate = true;
    return old;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Build a classic Blue Lantern brass-and-glass overhead pendant fixture. */
export function buildPendantLamp(
  shadeColor = 0x0b4a2c,
  chainLength = 0.75,
  wideBar = false,
): THREE.Group {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({
    color: 0xd29c46,
    metalness: 0.88,
    roughness: 0.24,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: shadeColor,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 0.8,
    emissive: new THREE.Color(shadeColor).multiplyScalar(0.35),
    side: THREE.DoubleSide,
  });
  const opal = new THREE.MeshBasicMaterial({ color: 0xffdfad });
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfff5db });

  const shellPts = [
    [0.21, 0],
    [0.20, 0.02],
    [0.17, 0.06],
    [0.12, 0.11],
    [0.055, 0.145],
    [0.032, 0.17],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const shadeGeo = new THREE.LatheGeometry(shellPts, 28);
  const rimGeo = new THREE.TorusGeometry(0.208, 0.005, 8, 32).rotateX(Math.PI / 2);

  const offsets = wideBar ? [-0.62, 0, 0.62] : [0];
  for (const ox of offsets) {
    const shade = new THREE.Mesh(shadeGeo, glass);
    shade.position.set(ox, 0, 0);
    g.add(shade);

    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.185, 24), opal);
    inner.rotation.x = Math.PI / 2;
    inner.position.set(ox, 0.02, 0);
    g.add(inner);

    const b = new THREE.Mesh(new THREE.SphereGeometry(0.034, 16, 12), bulb);
    b.position.set(ox, 0.055, 0);
    g.add(b);

    const rim = new THREE.Mesh(rimGeo, brass);
    rim.position.set(ox, 0, 0);
    g.add(rim);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.036, 0.09, 16), brass);
    cap.position.set(ox, 0.2, 0);
    g.add(cap);
  }

  if (wideBar) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.56, 16), brass);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 0.26;
    g.add(bar);
    for (const sx of [-0.46, 0.46]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, chainLength, 10), brass);
      rod.position.set(sx, 0.26 + chainLength / 2, 0);
      g.add(rod);
    }
  } else {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, chainLength, 10), brass);
    rod.position.set(0, 0.22 + chainLength / 2, 0);
    g.add(rod);
  }

  return g;
}

/** Build a subtle additive warm halo sprite for sconces and lamps. */
function makeGlowTexture(rgb: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, `rgba(${rgb}, 0.85)`);
  grad.addColorStop(0.35, `rgba(${rgb}, 0.28)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function loadTexSafe(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  rx = 1,
  ry = 1,
): Promise<THREE.Texture | null> {
  return loader
    .loadAsync(url)
    .then((t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = 8;
      return t;
    })
    .catch(() => null);
}

/** Create the full Blue Lantern room, lighting, PBR materials, and responsive WebGPU/WebGL2 renderer. */
export async function createParlorVenue(
  host: HTMLElement,
  cfg: VenueConfig,
): Promise<ParlorVenueHandle> {
  const profile = classifySiliconProfile();
  const governor = new ThermalFrameGovernor(profile);
  const uninstallViewport = installMobileViewportStandard({ gameId: cfg.gameId, governor });

  let renderer: THREE.WebGLRenderer | GPU.WebGPURenderer;
  try {
    const gpu = new GPU.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    await gpu.init();
    renderer = gpu;
  } catch {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  }

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = cfg.mood === 'alley' ? 1.18 : 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const canvas = renderer.domElement;
  canvas.className = 'view';
  canvas.tabIndex = 0;
  host.prepend(canvas);

  const lens = document.createElement('div');
  lens.className = 'lens';
  canvas.after(lens);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(cfg.mood === 'lounge' ? 0x070912 : 0x0a0706);
  scene.fog = new THREE.FogExp2(cfg.mood === 'lounge' ? 0x080a14 : 0x0d0907, 0.028);

  const camera = new THREE.PerspectiveCamera(46, 1, 0.05, 60);

  const loader = new THREE.TextureLoader();
  const envUrl =
    cfg.mood === 'lounge'
      ? `${CLUB_BASE}/crescent-dance-hall/env.webp`
      : `${CLUB_BASE}/pool-room/env.webp`;

  const [envTex, brickA, brickN, darkA, boardsA, boardsN, tableA, leatherA, posterA] =
    await Promise.all([
      loader
        .loadAsync(envUrl)
        .then((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.mapping = THREE.EquirectangularReflectionMapping;
          return t;
        })
        .catch(() => null),
      loadTexSafe(loader, `${CLUB_BASE}/tex/brick_a.webp`, true, 4.5, 1.4),
      loadTexSafe(loader, `${CLUB_BASE}/tex/brick_n.webp`, false, 4.5, 1.4),
      loadTexSafe(loader, `${CLUB_BASE}/tex/darkWood_a.webp`, true, 4, 1),
      loadTexSafe(loader, `${CLUB_BASE}/tex/boards_a.webp`, true, 4, 4),
      loadTexSafe(loader, `${CLUB_BASE}/tex/boards_n.webp`, false, 4, 4),
      loadTexSafe(loader, `${CLUB_BASE}/tex/tableTop_a.webp`, true, 2, 2),
      loadTexSafe(loader, `${CLUB_BASE}/tex/leather_a.webp`, true, 2, 2),
      loader
        .loadAsync(`${CLUB_BASE}/tex/poster_a.webp`)
        .then((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 8;
          return t;
        })
        .catch(() => null),
    ]);

  if (envTex) {
    scene.environment = envTex;
    scene.environmentIntensity = cfg.mood === 'lounge' ? 0.62 : 0.72;
  }

  const walnutTex = buildWalnutTexture();

  const materials: ParlorMaterials = {
    brick: new THREE.MeshStandardMaterial({
      color: 0xd6b9a8,
      map: brickA ?? undefined,
      bumpMap: brickN ?? undefined,
      bumpScale: 0.035,
      roughness: 0.86,
      metalness: 0.04,
    }),
    darkWood: new THREE.MeshStandardMaterial({
      color: 0x5c341d,
      map: darkA ?? walnutTex,
      roughness: 0.42,
      metalness: 0.06,
    }),
    tableWood: new THREE.MeshStandardMaterial({
      color: 0x7b4524,
      map: tableA ?? walnutTex,
      roughness: 0.24,
      metalness: 0.08,
    }),
    boards: new THREE.MeshStandardMaterial({
      color: 0x7a4e30,
      map: boardsA ?? walnutTex,
      bumpMap: boardsN ?? undefined,
      bumpScale: 0.015,
      roughness: 0.36,
      metalness: 0.05,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xd49c44,
      roughness: 0.24,
      metalness: 0.88,
    }),
    leather: new THREE.MeshStandardMaterial({
      color: 0x451814,
      map: leatherA ?? undefined,
      roughness: 0.56,
      metalness: 0.05,
    }),
    velvet: new THREE.MeshStandardMaterial({
      color: 0x5a0d18,
      roughness: 0.92,
      metalness: 0.02,
    }),
    lacquer: new THREE.MeshStandardMaterial({
      color: 0x161214,
      roughness: 0.18,
      metalness: 0.14,
    }),
    walnutTex,
  };

  // ---- Build the Blue Lantern architectural shell ----
  const roomGroup = new THREE.Group();
  const W = cfg.width;
  const L = cfg.length;
  const H = cfg.height;
  const fy = cfg.floorY;
  const cz = cfg.centerZ ?? 0;
  const dadoH = 1.18;

  // Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), materials.boards);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, fy, cz);
  floor.receiveShadow = true;
  roomGroup.add(floor);

  // Ceiling + beams
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x1a1513, roughness: 0.92 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, L), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, fy + H, cz);
  roomGroup.add(ceil);

  const beamCount = Math.max(3, Math.floor(L / 2.0));
  for (let i = 0; i < beamCount; i++) {
    const bz = cz - L / 2 + ((i + 0.5) / beamCount) * L;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(W, 0.18, 0.16), materials.darkWood);
    beam.position.set(0, fy + H - 0.09, bz);
    roomGroup.add(beam);
  }

  // Helper to build a wainscoting + brick + cornice wall
  const buildWall = (
    span: number,
    posX: number,
    posZ: number,
    ry: number,
    hasPosters: boolean,
    posterSeed: number,
  ) => {
    const wg = new THREE.Group();
    wg.position.set(posX, fy, posZ);
    wg.rotation.y = ry;

    // Lower walnut dado
    const dado = new THREE.Mesh(new THREE.BoxGeometry(span, dadoH, 0.08), materials.darkWood);
    dado.position.set(0, dadoH / 2, -0.04);
    dado.receiveShadow = true;
    wg.add(dado);

    // Raised wainscot panels
    const panelCount = Math.max(2, Math.round(span / 0.92));
    const pw = span / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const px = -span / 2 + (i + 0.5) * pw;
      const inset = new THREE.Mesh(
        new THREE.BoxGeometry(pw - 0.22, dadoH - 0.42, 0.025),
        materials.tableWood,
      );
      inset.position.set(px, 0.58, 0.01);
      wg.add(inset);
    }

    // Brass dado rail + cornice
    const dadoRail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.045, 0.06), materials.darkWood);
    dadoRail.position.set(0, dadoH, 0.02);
    wg.add(dadoRail);

    const brassTrim = new THREE.Mesh(new THREE.BoxGeometry(span, 0.014, 0.065), materials.brass);
    brassTrim.position.set(0, dadoH + 0.028, 0.024);
    wg.add(brassTrim);

    const upperH = H - dadoH;
    const brickWall = new THREE.Mesh(new THREE.PlaneGeometry(span, upperH), materials.brick);
    brickWall.position.set(0, dadoH + upperH / 2, 0);
    brickWall.receiveShadow = true;
    wg.add(brickWall);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(span, 0.16, 0.14), materials.darkWood);
    cornice.position.set(0, H - 0.08, 0.05);
    wg.add(cornice);

    // Art Deco wall sconces + framed posters
    const glowTex = makeGlowTexture('255,178,94');
    const sconceGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.48,
    });
    const amberGlass = new THREE.MeshBasicMaterial({ color: 0xffd28e });

    const slots = Math.max(2, Math.floor(span / 2.6));
    for (let i = 0; i < slots; i++) {
      const sx = -span / 2 + ((i + 0.5) / slots) * span;
      // Sconce
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.12), materials.brass);
      base.position.set(sx, 2.02, 0.06);
      wg.add(base);
      const fan = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.05, 0.18, 12, 1, false, 0, Math.PI),
        amberGlass,
      );
      fan.rotation.y = -Math.PI / 2;
      fan.position.set(sx, 2.13, 0.06);
      wg.add(fan);
      const spr = new THREE.Sprite(sconceGlowMat);
      spr.position.set(sx, 2.18, 0.14);
      spr.scale.set(1.15, 1.15, 1);
      wg.add(spr);

      // Poster between sconces
      if (hasPosters && posterA && i < slots - 1) {
        const px = sx + span / (slots * 2);
        const pH = 0.96;
        const pW = pH * POSTER_ASPECT;
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(pW + 0.08, pH + 0.08, 0.03),
          materials.lacquer,
        );
        frame.position.set(px, 2.06, 0.015);
        wg.add(frame);

        const idx = (posterSeed + i) % 8;
        const col = idx % 4;
        const row = Math.floor(idx / 4);
        const pGeo = new THREE.PlaneGeometry(pW, pH);
        const uv = pGeo.attributes.uv;
        const u0 = (col + 0.01) / 4;
        const u1 = (col + 0.99) / 4;
        // poster_a has top row at v=[0.5, 1] with flipY=true
        const vTop = 1 - (row + 0.01) / 2;
        const vBot = 1 - (row + 0.99) / 2;
        uv.setXY(0, u0, vTop);
        uv.setXY(1, u1, vTop);
        uv.setXY(2, u0, vBot);
        uv.setXY(3, u1, vBot);
        const pMat = new THREE.MeshStandardMaterial({ map: posterA, roughness: 0.45 });
        const poster = new THREE.Mesh(pGeo, pMat);
        poster.position.set(px, 2.06, 0.034);
        wg.add(poster);
      }
    }

    roomGroup.add(wg);
  };

  buildWall(W, 0, cz - L / 2, 0, cfg.posters !== false && !cfg.archOnFarWall, 0);
  buildWall(W, 0, cz + L / 2, Math.PI, cfg.posters !== false, 4);
  buildWall(L, -W / 2, cz, Math.PI / 2, cfg.posters !== false, 2);
  buildWall(L, W / 2, cz, -Math.PI / 2, cfg.posters !== false, 6);

  // Signature Blue Lantern glowing neon archway on the far wall
  if (cfg.archOnFarWall !== false) {
    const archGroup = new THREE.Group();
    archGroup.position.set(0, fy, cz - L / 2 + 0.04);

    // Dark recessed club portal behind the arch
    const recess = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 2.8),
      new THREE.MeshBasicMaterial({ color: 0x0b0f1b }),
    );
    recess.position.set(0, 1.4, 0.01);
    archGroup.add(recess);

    // Warm golden stage backdrop glow inside the arch
    const stageGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowTexture(cfg.mood === 'lounge' ? '92,168,255' : '255,190,104'),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.55,
      }),
    );
    stageGlow.position.set(0, 1.45, 0.04);
    stageGlow.scale.set(3.4, 2.6, 1);
    archGroup.add(stageGlow);

    // Arched mahogany surround + signature cobalt-blue neon ring
    const archRadius = 1.62;
    const neonMat = new THREE.MeshBasicMaterial({
      color: cfg.mood === 'lounge' ? 0x54c6ff : 0x76b8ff,
    });
    const neonArc = new THREE.Mesh(
      new THREE.TorusGeometry(archRadius, 0.022, 10, 48, Math.PI),
      neonMat,
    );
    neonArc.position.set(0, 1.52, 0.06);
    archGroup.add(neonArc);

    const innerGoldArc = new THREE.Mesh(
      new THREE.TorusGeometry(archRadius - 0.14, 0.016, 8, 40, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0xf4c46a }),
    );
    innerGoldArc.position.set(0, 1.52, 0.05);
    archGroup.add(innerGoldArc);

    // Side pillars + crimson velvet drapes
    for (const sx of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 1.62, 0.14),
        materials.darkWood,
      );
      pillar.position.set(sx * archRadius, 0.81, 0.06);
      archGroup.add(pillar);

      const drape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.24, 2.55, 12),
        materials.velvet,
      );
      drape.position.set(sx * (archRadius - 0.22), 1.32, 0.08);
      drape.scale.set(0.85, 1, 0.45);
      archGroup.add(drape);
    }

    roomGroup.add(archGroup);
  }

  // Optional wall chalkboard
  let chalkTex: THREE.CanvasTexture | null = null;
  const chalkTitle = cfg.chalkboard?.title ?? 'Blue Lantern';
  const chalkSub = cfg.chalkboard?.subtitle ?? 'Club Score';
  if (cfg.chalkboard) {
    const cb = cfg.chalkboard;
    chalkTex = paintChalkboard(chalkTitle, chalkSub, ['You', 'House'], [0, 0], 'Winner stays on');
    const frame = new THREE.Group();
    frame.position.set(cb.x, cb.y, cb.z);
    frame.rotation.y = cb.ry;
    const outer = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.96, 0.04), materials.tableWood);
    frame.add(outer);
    const slate = new THREE.Mesh(
      new THREE.PlaneGeometry(1.36, 0.84),
      new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.85 }),
    );
    slate.position.z = 0.022;
    frame.add(slate);
    roomGroup.add(frame);
  }

  // ---- Lighting rig: warm overhead fixture pool + club fill + subtle blue rim ----
  scene.add(new THREE.HemisphereLight(0xffdfb8, 0x261a14, cfg.mood === 'lounge' ? 0.65 : 0.72));

  const lamps = cfg.overheadLamps ?? [{ x: 0, y: 1.55, z: 0, shadeColor: 0x0b4a2c, intensity: 14 }];
  lamps.forEach((l, idx) => {
    const chainLen = Math.max(0.25, fy + H - (l.y + 0.24));
    const fixture = buildPendantLamp(l.shadeColor ?? 0x0b4a2c, chainLen, idx === 0 && lamps.length === 1);
    fixture.position.set(l.x, l.y, l.z);
    roomGroup.add(fixture);

    const spot = new THREE.SpotLight(0xffe1b5, l.intensity ?? 18, 16, Math.PI * 0.42, 0.55, 1.35);
    spot.position.set(l.x, l.y + 0.02, l.z);
    spot.target.position.set(l.x, fy, l.z);
    if (idx === 0) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0004;
      spot.shadow.normalBias = 0.015;
    }
    scene.add(spot, spot.target);
  });

  // Cool Blue Lantern rim accent from the far arch
  const archRim = new THREE.DirectionalLight(0x88baff, cfg.mood === 'lounge' ? 0.75 : 0.45);
  archRim.position.set(0, fy + 2.4, cz - L / 2 + 0.6);
  scene.add(archRim);

  // Warm key directional light for crisp silhouettes & shadows
  const keyDir = new THREE.DirectionalLight(0xffe7c6, 0.85);
  keyDir.position.set(1.8, fy + 3.4, cz + 2.2);
  scene.add(keyDir);

  scene.add(roomGroup);

  const resize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = computeBudgetedPixelRatio(
      w,
      h,
      window.devicePixelRatio || 1,
      profile.gpu.maxRenderPixels,
      profile.gpu.maxPixelRatio,
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  const onTrim = governor.onMemoryPressure(() => {
    THREE.Cache.clear();
  });

  return {
    renderer,
    scene,
    camera,
    roomGroup,
    materials,
    governor,
    canvas,
    updateChalkboard(names, score, note = '') {
      if (chalkTex) paintChalkboard(chalkTitle, chalkSub, names, score, note, chalkTex);
    },
    resize,
    render() {
      renderer.render(scene, camera);
    },
    dispose() {
      window.removeEventListener('resize', resize);
      onTrim();
      uninstallViewport();
      renderer.dispose();
    },
  };
}
