import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  Object3D,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  TextureLoader,
  Vector2,
  Vector3,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import { clamp, color, dot, mix, normalWorld, pow, uniform, vec3 } from 'three/tsl';

import {
  createXrComfortOverlay,
  loadComfortSettings,
  saveComfortSettings,
  type XrComfortSettings,
} from '../../../../playkit/xr/comfort';
import type { HeadsetDetectionResult, XrViewMode } from '../../../../playkit/xr/detect';
import { maybeInstallXrEmulator, type XrEmulatorHandle } from '../../../../playkit/xr/emulate';
import { createXrHandsVisuals } from '../../../../playkit/xr/hands';
import { createXrHapticsController } from '../../../../playkit/xr/haptics';
import type { XrHardwareProfile } from '../../../../playkit/xr/hardware';
import { createXrInputController } from '../../../../playkit/xr/input';
import { attachPlaykitXrLauncher } from '../../../../playkit/xr/launcher';
import {
  XrMetricsTracker,
  createXrStatusPanel,
  shouldShowXrStats,
  type XrMetricsSnapshot,
} from '../../../../playkit/xr/metrics';
import { createXrRenderer, type XrRendererHandle } from '../../../../playkit/xr/renderer';
import { createXrRig } from '../../../../playkit/xr/rig';
import { createXrSessionController, type XrSessionController } from '../../../../playkit/xr/session';
import type { XrSupport } from '../../../../playkit/xr/support';
import {
  XrPerformanceTuner,
  computeFlatPixelRatio,
  type XrTunerState,
} from '../../../../playkit/xr/tuner';
import { createXrUiManager } from '../../../../playkit/xr/ui';
import { createXrViewModeStage } from '../../../../playkit/xr/viewModes';

import { loadVintnersValeCourse, type LoadedVrCourse } from './course';
import {
  createApexVrDriveSession,
  type ApexVrDriveSession,
  type LapTimingState,
} from './drive';
import {
  buildVrInfotainmentSnapshot,
  createApexVrMenus,
  type ApexVrExperienceMode,
} from './menu';
import {
  DRIVER_EYE_IN_CAR,
  DRIVER_SEAT_FORWARD_YAW_RAD,
  computeCabinHeadClipFade,
  loadApexXrCar,
  type ApexXrCarHandle,
  type CarBudgetReport,
} from './seat';
import { createApexVrAudioAndHaptics } from './sound';

export interface PlajahXrDebugHandle {
  ready: boolean;
  support: XrSupport;
  detection: HeadsetDetectionResult;
  hardwareProfile: XrHardwareProfile;
  rendererHandle: XrRendererHandle;
  sessionController: XrSessionController;
  emulator: XrEmulatorHandle | null;
  boxCount: number;
  enter: (mode?: 'immersive-vr' | 'immersive-ar') => Promise<void>;
  exit: () => Promise<void>;
  setViewMode: (mode: XrViewMode) => Promise<void>;
  setDepthStrength: (strength: number) => void;
  setExperience: (mode: ApexVrExperienceMode) => void;
  recenter: () => void;
  resetGrid: () => void;
  getMetrics: () => XrMetricsSnapshot;
  getTunerState: () => XrTunerState;
  getState: () => {
    backend: string;
    requestedBackend: string;
    threeRevision: string;
    usesExtraTarget: boolean;
    multiviewRequested: boolean;
    multiviewActive: boolean;
    webgpuSkippedFrames: number;
    webgpuRecoveryCount: number;
    chipClass: string;
    isQualcommXr: boolean;
    isHeadsetCapable: boolean;
    viewMode: XrViewMode;
    depthStrength: number;
    tunerLevel: number;
    state: string;
    isPresenting: boolean;
    isPaused: boolean;
    enterCount: number;
    exitCount: number;
    enabledFeatures: readonly string[];
    emulatorPreset: string | null;
    errorCount: number;
    experience: ApexVrExperienceMode;
    carReady: boolean;
    courseReady: boolean;
    carBudget: CarBudgetReport | null;
    courseDraws: number;
    courseTriangles: number;
    activeDevice: string;
    speedMph: number;
    rpm: number;
    gear: number;
    lapState: LapTimingState | null;
  };
  getErrors: () => readonly string[];
  getInputDebug?: () => Record<string, unknown>;
}

declare global {
  interface Window {
    __plajahXr?: PlajahXrDebugHandle;
  }
}

const BOX_COUNT = 100;
const BASE_FAR_PLANE = 1800;

function parseInitialExperience(search: string): ApexVrExperienceMode {
  const params = new URLSearchParams(search);
  const raw = (params.get('scene') ?? '').trim().toLowerCase();
  if (raw === 'stage0' || raw === 'boxes') return 'stage0';
  if (raw === 'lobby') return 'lobby';
  if (raw === 'cockpit' || raw === 'car') return 'cockpit';
  return 'drive';
}

function createFloorTexture(maxAnisotropy: number): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#1b1726';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#2d2642';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.strokeStyle = '#241e35';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  }

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(24, 24);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  return tex;
}

function buildRoomsAndSky(maxAnisotropy: number) {
  const scene = new Scene();

  // Dynamic TSL sky dome: switches smoothly between Plajah Studio twilight (lobby/stage0)
  // and Dry-Daylight Vineyard Sky (Vintner's Vale drive/cockpit) with ZERO shader rebuild!
  const uDaylightMix = uniform(1.0);
  const upFactor = clamp(normalWorld.y.mul(0.85).add(0.15), 0.0, 1.0);
  const groundFactor = clamp(normalWorld.y.mul(-4.0), 0.0, 1.0);

  // Studio twilight sky
  const studioSky = mix(color(0x211a34), color(0x0b0a18), upFactor);
  const studioFinal = mix(studioSky, color(0x110e1a), groundFactor);

  // Dry-daylight Vintner's Vale vineyard sky + crisp solar disc glow
  const sunDir = vec3(0.48, 0.56, 0.67);
  const sunAmt = pow(clamp(dot(normalWorld, sunDir), 0.0, 1.0), 36.0);
  const daySkyBase = mix(color(0xdacbb0), color(0x2d6cb5), pow(upFactor, 0.72));
  const daySky = daySkyBase.add(color(0xfff1d0).mul(sunAmt.mul(0.85)));
  const dayFinal = mix(daySky, color(0x4c5934), groundFactor);

  const proceduralSkyNode = mix(studioFinal, dayFinal, uDaylightMix);
  scene.backgroundNode = proceduralSkyNode;

  // Near plane 0.1 m per Section 5.4 (wheel & door never clip); far plane 1800 m for valley hills
  const camera = new PerspectiveCamera(
    68,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    BASE_FAR_PLANE,
  );

  // Baked-style golden-hour light rig matching real Apex (sky2_golden): warm sun + rich sky/ground fill
  const hemi = new HemisphereLight(0xffe7c8, 0x3b4430, 1.18);
  scene.add(hemi);

  const sun = new DirectionalLight(0xffe8c2, 2.65);
  sun.position.set(58, 42, 68);
  scene.add(sun);

  // Lobby / Stage 0 Studio Room group
  const studioGroup = new Group();
  studioGroup.name = 'PlajahXrStudioRoom';
  scene.add(studioGroup);

  const floorTex = createFloorTexture(maxAnisotropy);
  const floorGeo = new PlaneGeometry(48, 48);
  const floorMat = new MeshStandardNodeMaterial({
    map: floorTex,
    roughness: 0.86,
    metalness: 0.06,
  });
  const floor = new Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.name = 'StudioFloor';
  studioGroup.add(floor);

  // Stage 0 100 instanced boxes (kept in its own group so Stage 0 proof room is always 1 click away)
  const stage0BoxesGroup = new Group();
  stage0BoxesGroup.name = 'Stage0ProofBoxesGroup';
  studioGroup.add(stage0BoxesGroup);

  const boxGeo = new BoxGeometry(0.55, 0.55, 0.55);
  const boxMat = new MeshStandardNodeMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.18,
  });
  const instancedBoxes = new InstancedMesh(boxGeo, boxMat, BOX_COUNT);
  instancedBoxes.name = 'Stage0InstancedBoxes';

  const palette = [
    new Color(0x6b0099),
    new Color(0xd40055),
    new Color(0xff8c00),
    new Color(0x00daf3),
    new Color(0x9b88c4),
  ];

  const dummy = new Object3D();
  const ringCounts = [24, 34, 42];
  const ringRadii = [3.8, 6.6, 10.0];
  let idx = 0;

  for (let r = 0; r < ringCounts.length; r++) {
    const count = ringCounts[r];
    const radius = ringRadii[r];
    for (let i = 0; i < count && idx < BOX_COUNT; i++) {
      const frac = i / count;
      const angle = frac * Math.PI * 2 + r * 0.21;
      const x = Math.sin(angle) * radius;
      const z = -Math.cos(angle) * radius;
      const inPanelCorridor = r === 0 && z < -2.4 && Math.abs(x) < 1.3;
      const yBase = inPanelCorridor ? 0.35 : 0.35 + (idx % 5) * 0.45;
      const scaleY = inPanelCorridor ? 0.65 : 0.7 + ((idx * 7) % 5) * 0.32;

      dummy.position.set(x, yBase + (scaleY * 0.55) / 2 - 0.275, z);
      dummy.rotation.set(0, angle + (idx % 3) * 0.25, 0);
      dummy.scale.set(1, scaleY, 1);
      dummy.updateMatrix();
      instancedBoxes.setMatrixAt(idx, dummy.matrix);
      instancedBoxes.setColorAt(idx, palette[idx % palette.length]);
      idx += 1;
    }
  }
  instancedBoxes.instanceMatrix.needsUpdate = true;
  if (instancedBoxes.instanceColor) instancedBoxes.instanceColor.needsUpdate = true;
  stage0BoxesGroup.add(instancedBoxes);

  return {
    scene,
    camera,
    hemi,
    sun,
    uDaylightMix,
    proceduralSkyNode,
    studioGroup,
    stage0BoxesGroup,
    instancedBoxes,
  };
}

function getEl<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

async function boot(): Promise<void> {
  const errors: string[] = [];
  const recordError = (msg: string) => {
    errors.push(msg);
    const errEl = getEl<HTMLDivElement>('xr-error');
    if (errEl) {
      errEl.textContent = errors.slice(-4).join('\n');
      errEl.classList.add('visible');
    }
  };

  window.addEventListener('error', (ev) => {
    recordError(`window.error: ${ev.message}`);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    recordError(`unhandledrejection: ${String(ev.reason)}`);
  });

  // 1. Development emulator (stripped in production builds)
  let emulator: XrEmulatorHandle | null = null;
  try {
    emulator = await maybeInstallXrEmulator({ search: window.location.search });
  } catch (err) {
    recordError(`Emulator init failed: ${String(err)}`);
  }

  // 2. Auto-detect headset + Qualcomm XR / regular chip hardware profile
  let applyViewMode: (mode: XrViewMode, enterIfNeeded?: boolean) => Promise<void> =
    async () => {};
  let applyDepthStrength: (strength: number) => void = () => {};

  const launcherHandle = await attachPlaykitXrLauncher({
    supportsNative6DoF: true,
    search: window.location.search,
    alwaysShow: true,
    onSelectMode: (mode) => applyViewMode(mode, true),
    onDepthChange: (strength) => applyDepthStrength(strength),
  });

  const { detection } = launcherHandle;
  const { support, hardware } = detection;

  // 3. Create renderer once at startup (WebGPU via XRGPUBinding or WebGL2 via ?backend=webgl)
  const canvas = getEl<HTMLCanvasElement>('xr-canvas') ?? undefined;
  const rendererHandle = await createXrRenderer({
    canvas,
    search: window.location.search,
    hardwareProfile: hardware,
    inlineOutputTransform: true,
  });

  const { renderer } = rendererHandle;

  // 4. Performance governor (Qualcomm XR & regular chips)
  const tuner = new XrPerformanceTuner({
    profile: hardware,
    backend: rendererHandle.backend,
  });

  const applyFlatPixelBudget = () => {
    const dpr = computeFlatPixelRatio(
      window.innerWidth,
      window.innerHeight,
      window.devicePixelRatio || 1,
      hardware,
      tuner.state().level,
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  };

  window.addEventListener('plajah:thermal-change', (ev) => {
    const detail = (ev as CustomEvent<{ pressure?: number; headroom?: number }>).detail;
    if (typeof detail?.pressure === 'number') tuner.setThermalPressure(detail.pressure);
    else if (typeof detail?.headroom === 'number') tuner.setThermalPressure(detail.headroom);
  });

  applyFlatPixelBudget();

  // 5. Scene, player XR rig, comfort overlay, hands/controllers, haptics, and audio
  const {
    scene,
    camera,
    hemi,
    sun,
    uDaylightMix,
    proceduralSkyNode,
    studioGroup,
    stage0BoxesGroup,
    instancedBoxes,
  } = buildRoomsAndSky(hardware.tbdr.maxAnisotropy);

  // Load real Apex golden-hour sky panorama & PMREM reflections so the Kestrel Sovereign GT-R
  // clearcoat paint, chrome, glass, and Great Lakes water look identical to desktop Plajah Motorsport: Apex!
  const driveFog = new FogExp2(0xd8c3a5, 0.00042);
  let apexSkyTex: Texture | null = null;
  let apexEnvTex: Texture | null = null;

  const applyApexSkyToScene = (drivingVisuals: boolean) => {
    if (drivingVisuals && apexSkyTex) {
      scene.backgroundNode = null;
      scene.background = apexSkyTex;
      scene.fog = driveFog;
    } else {
      scene.background = null;
      scene.backgroundNode = proceduralSkyNode;
      scene.fog = null;
    }
    if (apexEnvTex) {
      scene.environment = apexEnvTex;
      scene.environmentIntensity = drivingVisuals ? 0.95 : 0.65;
    }
  };

  void new Promise<void>((resolve) => {
    try {
      const loader = new TextureLoader();
      loader.load(
        '/games/apex/tex/sky2_golden.jpg',
        (tex) => {
          tex.colorSpace = SRGBColorSpace;
          tex.mapping = EquirectangularReflectionMapping;
          apexSkyTex = tex;
          try {
            const pmrem = new PMREMGenerator(renderer);
            apexEnvTex = pmrem.fromEquirectangular(tex).texture;
            pmrem.dispose();
          } catch {
            apexEnvTex = tex;
          }
          applyApexSkyToScene(experience === 'drive' || experience === 'cockpit');
          resolve();
        },
        undefined,
        () => resolve(),
      );
    } catch {
      resolve();
    }
  });

  // Real Apex camera views cycled live via Y button (or C key): Driver Seat / Hood / Near Chase / Far Chase
  type ApexDriveCam = 'driver' | 'hood' | 'chase' | 'far-chase';
  const DRIVE_CAM_ORDER: readonly ApexDriveCam[] = ['driver', 'hood', 'chase', 'far-chase'];
  const DRIVE_CAM_LABELS: Record<ApexDriveCam, string> = {
    driver: 'DRIVER SEAT',
    hood: 'HOOD CAM',
    chase: 'NEAR CHASE',
    'far-chase': 'FAR CHASE',
  };
  const DRIVE_CAM_ANCHORS: Record<ApexDriveCam, { x: number; y: number; z: number }> = {
    driver: DRIVER_EYE_IN_CAR,
    hood: { x: 0, y: 1.24, z: 0.72 },
    chase: { x: 0, y: 2.28, z: -5.65 },
    'far-chase': { x: 0, y: 2.65, z: -7.45 },
  };
  let driveCam: ApexDriveCam = 'driver';
  const XR_MODE_ORDER: readonly XrViewMode[] = [
    'immersive',
    'cinema-180',
    'cinema-360',
    'stereo-2d',
  ];

  // Sleek 1-draw 3D Floating Apex Telemetry HUD strip (readable in Driver, Hood, Chase & 3D Movie!)
  const vrHudCanvas = document.createElement('canvas');
  vrHudCanvas.width = 768;
  vrHudCanvas.height = 136;
  const vrHudCtx = vrHudCanvas.getContext('2d');
  const vrHudTex = new CanvasTexture(vrHudCanvas);
  vrHudTex.colorSpace = SRGBColorSpace;
  vrHudTex.minFilter = LinearFilter;
  vrHudTex.magFilter = LinearFilter;
  const vrHudMat = new MeshBasicNodeMaterial({
    map: vrHudTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  vrHudMat.userData.bypassOutputTransform = true;
  const vrHudMesh = new Mesh(new PlaneGeometry(0.44, 0.078), vrHudMat);
  vrHudMesh.name = 'ApexVrTelemetryStrip';
  vrHudMesh.renderOrder = 998;
  vrHudMesh.frustumCulled = false;
  vrHudMesh.visible = false;
  let lastVrHudDrawMs = 0;

  const updateVrTelemetryStrip = (nowMs: number, posRank: number, totalCars: number) => {
    if (!vrHudCtx || !driveSession || nowMs - lastVrHudDrawMs < 95) return;
    lastVrHudDrawMs = nowMs;
    const cs = driveSession.carState;
    const lp = driveSession.lapState;
    const mph = Math.round(Math.abs(cs.forwardSpeed) * 2.23694);
    const gear = cs.forwardSpeed < -0.5 ? 'R' : cs.gear <= 0 ? 'N' : String(cs.gear);
    const rpmFrac = Math.max(0, Math.min(1, cs.rpm / Math.max(1000, carHandle?.spec.engine.redlineRpm ?? 8200)));
    const w = vrHudCanvas.width;
    const h = vrHudCanvas.height;

    vrHudCtx.clearRect(0, 0, w, h);
    vrHudCtx.fillStyle = 'rgba(11, 10, 20, 0.78)';
    vrHudCtx.strokeStyle = 'rgba(0, 218, 243, 0.55)';
    vrHudCtx.lineWidth = 2.5;
    vrHudCtx.beginPath();
    vrHudCtx.roundRect(6, 6, w - 12, h - 12, 20);
    vrHudCtx.fill();
    vrHudCtx.stroke();

    // RPM strip
    vrHudCtx.fillStyle = 'rgba(255,255,255,0.12)';
    vrHudCtx.fillRect(26, 16, w - 52, 8);
    const g = vrHudCtx.createLinearGradient(26, 0, w - 26, 0);
    g.addColorStop(0, '#00daf3');
    g.addColorStop(0.7, '#a855f7');
    g.addColorStop(1, '#ff3b6b');
    vrHudCtx.fillStyle = g;
    vrHudCtx.fillRect(26, 16, Math.round((w - 52) * rpmFrac), 8);

    // Speed + Gear
    vrHudCtx.fillStyle = '#ffffff';
    vrHudCtx.font = '800 50px system-ui, -apple-system, sans-serif';
    vrHudCtx.textAlign = 'left';
    vrHudCtx.textBaseline = 'middle';
    vrHudCtx.fillText(String(mph).padStart(3, ' '), 26, 70);
    vrHudCtx.fillStyle = '#9aa4bf';
    vrHudCtx.font = '700 17px system-ui, sans-serif';
    vrHudCtx.fillText('MPH', 134, 80);

    vrHudCtx.fillStyle = 'rgba(0, 218, 243, 0.18)';
    vrHudCtx.strokeStyle = '#00daf3';
    vrHudCtx.lineWidth = 2;
    vrHudCtx.beginPath();
    vrHudCtx.roundRect(196, 38, 52, 52, 11);
    vrHudCtx.fill();
    vrHudCtx.stroke();
    vrHudCtx.fillStyle = '#00daf3';
    vrHudCtx.font = '800 30px system-ui, sans-serif';
    vrHudCtx.textAlign = 'center';
    vrHudCtx.fillText(gear, 222, 66);

    // Race POS + LAP + Camera View
    vrHudCtx.textAlign = 'left';
    vrHudCtx.fillStyle = posRank === 1 ? '#ffd166' : '#f5f2fa';
    vrHudCtx.font = '800 22px system-ui, sans-serif';
    vrHudCtx.fillText(
      `POS ${posRank}/${totalCars}  ·  LAP ${lp.currentLap}/${lp.totalLaps}  ·  ${DRIVE_CAM_LABELS[driveCam]}`,
      268,
      54,
    );
    vrHudCtx.fillStyle = '#b8aecb';
    vrHudCtx.font = '600 15px system-ui, sans-serif';
    vrHudCtx.fillText(
      'RT Gas · LT Brake · LS Steer · A Drift · Y Cam · X Reset · B Menu · L-Grip+Y Mode',
      268,
      88,
    );

    vrHudTex.needsUpdate = true;
  };

  const rig = createXrRig('seated');
  scene.add(rig.root);
  rig.attach(camera);
  rig.root.add(vrHudMesh);

  const comfortOverlay = createXrComfortOverlay(camera);
  let comfortSettings: XrComfortSettings = loadComfortSettings();

  const haptics = createXrHapticsController(1.0);
  const inputCtrl = createXrInputController(rig.offset);
  const handsVisuals = createXrHandsVisuals(rig.root);
  const uiManager = createXrUiManager(haptics);
  const vrAudio = createApexVrAudioAndHaptics();

  const viewStage = createXrViewModeStage({
    hardwareProfile: hardware,
    initialMode: detection.initialMode,
  });

  const metrics = new XrMetricsTracker({ targetHz: hardware.budget.xrTargetHz });
  const detailedStats = shouldShowXrStats(window.location.search);

  // In-headset status panel (visible in Stage 0, Lobby, or whenever ?xrstats=1 is requested)
  const statusPanel = createXrStatusPanel({
    widthMetres: 1.12,
    heightMetres: 0.68,
    minRedrawIntervalMs: 250,
  });
  statusPanel.mesh.position.set(1.55, 1.52, -1.65);
  statusPanel.mesh.rotation.y = -0.55;
  scene.add(statusPanel.mesh);

  // 6. Experience state: Drive Vintner's Vale | Static Cockpit | Apex Lobby | Stage 0 Proof Room
  let experience: ApexVrExperienceMode = parseInitialExperience(window.location.search);
  let carHandle: ApexXrCarHandle | null = null;
  let courseHandle: LoadedVrCourse | null = null;
  let driveSession: ApexVrDriveSession | null = null;
  let pendingRecenterOnPresent = false;
  let paused = false;
  let currentModeLabel = 'preview';
  let lastDomUpdateMs = 0;
  let lastMenuSyncMs = 0;

  // Bind 2D HTML elements
  const overlayEl = getEl<HTMLDivElement>('xr-overlay');
  const subtitleEl = getEl<HTMLParagraphElement>('stat-subtitle');
  const backendEl = getEl<HTMLSpanElement>('stat-backend');
  const threeEl = getEl<HTMLSpanElement>('stat-three');
  const supportEl = getEl<HTMLSpanElement>('stat-support');
  const pipelineEl = getEl<HTMLSpanElement>('stat-pipeline');
  const chipEl = getEl<HTMLSpanElement>('stat-chip');
  const modeEl = getEl<HTMLSpanElement>('stat-mode');
  const fpsEl = getEl<HTMLSpanElement>('stat-fps');
  const drawsEl = getEl<HTMLSpanElement>('stat-draws');
  const enterBtn = getEl<HTMLButtonElement>('btn-enter-vr');
  const exitBtn = getEl<HTMLButtonElement>('btn-exit-vr');
  const expDriveBtn = getEl<HTMLButtonElement>('btn-exp-drive');
  const expLobbyBtn = getEl<HTMLButtonElement>('btn-exp-lobby');
  const expCockpitBtn = getEl<HTMLButtonElement>('btn-exp-cockpit');
  const recenterBtn = getEl<HTMLButtonElement>('btn-recenter');

  const updateDomHeader = () => {
    if (modeEl) modeEl.textContent = `${viewStage.mode} · ${experience}`;
    expDriveBtn?.classList.toggle('active', experience === 'drive');
    expLobbyBtn?.classList.toggle('active', experience === 'lobby');
    expCockpitBtn?.classList.toggle('active', experience === 'cockpit');
    if (subtitleEl) {
      if (experience === 'stage0') {
        subtitleEl.textContent = 'Stage 0 Proof Room · 100 instanced boxes · zero post-processing';
      } else if (!carHandle || !courseHandle) {
        subtitleEl.textContent = `Loading Apex VR (${carHandle ? 'car ready' : 'car…'} · ${courseHandle ? 'track ready' : 'Ironport Grand Circuit…'})`;
      } else {
        const km = (courseHandle.manifest.lengthM / 1000).toFixed(2);
        subtitleEl.textContent = `${carHandle.spec.manufacturer} ${carHandle.spec.model} · ${courseHandle.manifest.name} (${km} km)`;
      }
    }
  };

  if (backendEl) {
    backendEl.textContent =
      rendererHandle.backend === 'webgpu' ? 'WebGPU (XRGPUBinding)' : 'WebGL2';
    backendEl.classList.add(rendererHandle.backend);
  }
  if (threeEl) threeEl.textContent = `r${rendererHandle.threeRevision}`;
  if (supportEl) {
    const flags = [
      support.vr ? 'VR' : 'no-VR',
      support.ar ? 'AR' : 'no-AR',
      support.gpuBinding ? 'XRGPUBinding' : 'no-XRGPUBinding',
      support.hands ? 'Hands' : 'no-Hands',
    ];
    supportEl.textContent = emulator
      ? `${flags.join(' · ')} [${emulator.preset}]`
      : flags.join(' · ');
  }
  if (pipelineEl) {
    pipelineEl.textContent = `${hardware.tbdr.msaaSamples}x MSAA · extra target: ${rendererHandle.usesExtraTarget ? 'YES' : 'none'} · mv: ${rendererHandle.multiviewRequested ? 'on' : 'off'}`;
    if (!rendererHandle.usesExtraTarget) pipelineEl.classList.add('ok');
  }
  if (chipEl) {
    chipEl.textContent = `${hardware.chipClass}${hardware.isTbdr ? ' (TBDR)' : ''}`;
  }

  // Forward-declared helper to apply experience scene layout cleanly (always called on fade-to-black!)
  const syncDriveCameraLayout = () => {
    const isDriving = experience === 'drive';
    const isCockpit = experience === 'cockpit';
    const anchor = isDriving ? DRIVE_CAM_ANCHORS[driveCam] : DRIVER_EYE_IN_CAR;
    const seatedInCabin = isCockpit || (isDriving && driveCam === 'driver');
    if (carHandle) {
      carHandle.setSeatedInside(seatedInCabin);
    }
    if (sessionController.isPresenting) {
      rig.recenter(
        camera,
        anchor,
        DRIVER_SEAT_FORWARD_YAW_RAD,
        seatedInCabin ? comfortSettings.seatedHeightOffsetM : 0,
      );
    } else {
      rig.offset.position.set(
        anchor.x,
        anchor.y + (seatedInCabin ? comfortSettings.seatedHeightOffsetM : 0),
        anchor.z,
      );
      rig.offset.rotation.set(0, DRIVER_SEAT_FORWARD_YAW_RAD, 0);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
    }
    vrHudMesh.visible = isDriving;
    if (isDriving) {
      if (driveCam === 'driver') {
        // Upper-windshield visor HUD so Kestrel's real digital gauge cluster & GPS map stay 100% clear!
        vrHudMesh.position.set(anchor.x, anchor.y + 0.16, anchor.z + 0.96);
        vrHudMesh.rotation.set(-0.10, Math.PI, 0);
        vrHudMesh.scale.setScalar(0.56);
      } else {
        // Lower-right corner HUD so the Kestrel rear deck, taillights & downtown skyline stay 100% clear!
        vrHudMesh.position.set(anchor.x - 0.36, anchor.y - 0.30, anchor.z + 1.15);
        vrHudMesh.rotation.set(0.14, Math.PI + 0.18, 0);
        vrHudMesh.scale.setScalar(0.76);
      }
    }
  };

  const positionCameraAndSceneForExperience = (next: ApexVrExperienceMode) => {
    experience = next;
    const isDriving = next === 'drive';
    const isCockpit = next === 'cockpit';
    const isSeated = isDriving || isCockpit;
    const isStage0 = next === 'stage0';

    // Sky & daylight balance
    uDaylightMix.value = isDriving ? 1.0 : 0.0;
    applyApexSkyToScene(isDriving || isCockpit);
    hemi.intensity = isDriving ? 1.22 : 0.85;
    sun.intensity = isDriving ? 2.65 : 1.55;

    studioGroup.visible = !isDriving;
    stage0BoxesGroup.visible = isStage0;
    if (courseHandle) {
      courseHandle.group.visible = isDriving;
    }

    if (carHandle) {
      carHandle.root.visible = !isStage0;
      carHandle.setSeatedInside(isCockpit || (isDriving && driveCam === 'driver'));
      if (next === 'lobby') {
        // Park the Kestrel Sovereign GT-R angled dramatically in the lobby showroom!
        carHandle.root.position.set(1.55, 0, -3.45);
        carHandle.root.rotation.set(0, -0.58, 0);
      } else if (isCockpit) {
        carHandle.root.position.set(0, 0, 0);
        carHandle.root.rotation.set(0, 0, 0);
      } else if (isDriving && driveSession) {
        const cs = driveSession.carState;
        carHandle.root.position.copy(cs.pos);
        carHandle.root.rotation.set(cs.pitch, cs.yaw, cs.roll, 'YXZ');
      }
    }

    if (isSeated) {
      rig.setMode('seated');
      if (isCockpit) {
        rig.setRoomPose(0, 0, 0, 0);
      } else if (driveSession) {
        const cs = driveSession.carState;
        rig.followSeat({
          anchorPosition: cs.pos,
          anchorYawRad: cs.yaw,
          anchorPitchRad: cs.pitch,
          anchorRollRad: cs.roll,
          horizonHold: comfortSettings.horizonHold,
          dtSec: 0,
        });
      }

      syncDriveCameraLayout();

      // Mount pause panel comfortably over the hood/dash when opened inside the car
      menus.pausePanel.mesh.position.set(0.28, 1.08, 0.72);
      menus.pausePanel.mesh.rotation.set(-0.08, Math.PI, 0);
      if (menus.pausePanel.mesh.parent !== rig.root) {
        rig.root.add(menus.pausePanel.mesh);
      }
      // Status panel: hide while driving unless ?xrstats=1 is requested (keep view unobstructed!)
      statusPanel.mesh.visible = detailedStats;
      if (detailedStats) {
        if (statusPanel.mesh.parent !== rig.root) rig.root.add(statusPanel.mesh);
        statusPanel.mesh.position.set(-0.52, 1.32, 0.92);
        statusPanel.mesh.rotation.set(0.15, Math.PI + 0.25, 0);
        statusPanel.mesh.scale.setScalar(0.36);
      }
    } else {
      vrHudMesh.visible = false;
      rig.setMode('standing');
      rig.setRoomPose(0, 0, 0, 0);
      if (sessionController.isPresenting) {
        rig.recenter(camera, { x: 0, y: 1.6, z: 0 }, 0, 0);
      } else {
        rig.offset.position.set(0, 0, 0);
        rig.offset.rotation.set(0, 0, 0);
        camera.position.set(0, 1.6, 0);
        camera.rotation.set(0, 0, 0);
      }

      // Status panel visible in Stage 0 & Lobby so backend + Hz are immediately readable
      if (statusPanel.mesh.parent !== scene) scene.add(statusPanel.mesh);
      statusPanel.mesh.visible = true;
      statusPanel.mesh.scale.setScalar(1.0);
      if (isStage0) {
        statusPanel.mesh.position.set(0, 1.42, -1.9);
        statusPanel.mesh.rotation.set(0, 0, 0);
      } else {
        statusPanel.mesh.position.set(-1.35, 1.44, -1.78);
        statusPanel.mesh.rotation.set(0, 0.42, 0);
      }
    }

    updateDomHeader();
    syncMenus(metrics.snapshot());
  };

  const recenterNow = () => {
    if (experience === 'drive' || experience === 'cockpit') {
      syncDriveCameraLayout();
      menus.showToast(`${DRIVE_CAM_LABELS[driveCam]} recentered`, 'success');
    } else {
      if (sessionController.isPresenting) {
        rig.recenter(camera, { x: 0, y: 1.6, z: 0 }, 0, 0);
      }
      menus.showToast('View recentered', 'success');
    }
    haptics.playUiTone('confirm');
  };

  // Desktop keyboard shortcut C to cycle camera views (same as Xbox Y button in headset!)
  let camKeyQueued = false;
  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'KeyC' && !ev.repeat) camKeyQueued = true;
  });

  // 7. Interactive Plajah XR Menus (Lobby, Pause/Cockpit, Left Wrist)
  const menus = createApexVrMenus({
    onSelectExperience(next) {
      if (next === experience) return;
      void vrAudio.unlock().then(() => {
        haptics.setAudioContext(vrAudio.audioContext);
      });
      if (sessionController.isPresenting) {
        // Rule 1: never cut without a smooth fade to black
        comfortOverlay.fadeTransition(() => {
          positionCameraAndSceneForExperience(next);
        }, 0.22);
      } else {
        positionCameraAndSceneForExperience(next);
      }
    },
    onRecenter: recenterNow,
    onResetGrid() {
      driveSession?.resetToGrid();
      courseHandle?.resetRivals();
      menus.showToast('Reset to Start Grid', 'info');
    },
    onUpdateComfort(patch) {
      comfortSettings = { ...comfortSettings, ...patch };
      saveComfortSettings(comfortSettings);
      if (patch.seatedHeightOffsetM !== undefined) {
        recenterNow();
      }
      syncMenus(metrics.snapshot());
    },
    onSelectViewMode(mode) {
      void applyViewMode(mode, false);
    },
    onSetDepthStrength(strength) {
      applyDepthStrength(strength);
    },
    onTogglePauseMenu(open) {
      menus.setPauseOpen(open);
      haptics.playUiTone(open ? 'press' : 'release');
    },
  });

  scene.add(menus.lobbyPanel.mesh);
  scene.add(menus.wristPanel.mesh);
  uiManager.addPanel(menus.lobbyPanel);
  uiManager.addPanel(menus.pausePanel);
  uiManager.setWristPanel(menus.wristPanel, 'left');

  const syncMenus = (snap: XrMetricsSnapshot) => {
    const carBudgetText = carHandle
      ? `Car: ${carHandle.budget.meshCount + carHandle.budget.cockpitMeshes} meshes (${(carHandle.budget.triangles + carHandle.budget.cockpitTriangles).toLocaleString()} tris)`
      : 'Car: loading Kestrel Sovereign GT-R…';
    menus.sync({
      experience,
      comfort: comfortSettings,
      viewMode: viewStage.mode,
      depthStrength: viewStage.depthStrength,
      backend: rendererHandle.backend,
      chipLabel: hardware.label,
      fps: snap.fps,
      targetHz: snap.targetHz,
      drawCalls: snap.drawCalls,
      triangles: snap.triangles,
      carReady: Boolean(carHandle),
      courseReady: Boolean(courseHandle),
      carBudgetText,
      lapState: driveSession?.lapState ?? null,
    });
  };

  // 8. Session Controller owning the single renderer.setAnimationLoop
  const headInCarTmp = new Vector3();

  let prevStickClickRecenter = false;

  const sessionController = createXrSessionController({
    renderer,
    backend: rendererHandle.backend,
    referenceSpace: 'local-floor',
    onSessionStart(details) {
      currentModeLabel = details.mode;
      metrics.reset();
      rendererHandle.setFoveation(rendererHandle.foveation);
      if (details.frameRate !== null) {
        metrics.recordFrameRateChange(details.frameRate, performance.now());
      }
      pendingRecenterOnPresent = true;
      overlayEl?.classList.add('presenting');
      launcherHandle.setPresenting(true);
      if (exitBtn) exitBtn.style.display = 'inline-flex';
      if (enterBtn) enterBtn.disabled = true;
      void vrAudio.unlock().then(() => {
        haptics.setAudioContext(vrAudio.audioContext);
      });
    },
    onSessionEnd() {
      currentModeLabel = 'preview';
      paused = false;
      vrAudio.setMuted(false);
      haptics.setMuted(false);
      menus.setPauseOpen(false);
      metrics.resetFrameClock();
      overlayEl?.classList.remove('presenting');
      launcherHandle.setPresenting(false);
      const nextScale = tuner.state().recommendedNextSessionScale;
      rendererHandle.setRenderScale(nextScale);
      applyFlatPixelBudget();
      positionCameraAndSceneForExperience(experience);
      if (exitBtn) exitBtn.style.display = 'none';
      if (enterBtn) enterBtn.disabled = !support.vr;
    },
    onPause() {
      // Rule 3: pause game, mute audio, hide hands
      paused = true;
      vrAudio.setMuted(true);
      haptics.setMuted(true);
    },
    onResume() {
      // Rule 4: clean resume when headset goes back on
      paused = false;
      vrAudio.setMuted(false);
      haptics.setMuted(false);
      metrics.resetFrameClock();
    },
    onFrameRateChange(toHz) {
      metrics.recordFrameRateChange(toHz, performance.now());
    },
    onError(err) {
      recordError(`XR session error: ${err.message}`);
    },
    onFrame(info) {
      const cpuStart = performance.now();
      const dt = info.deltaSec;
      const isSystemPaused = paused || info.isPaused;
      const isMenuPaused = menus.isPauseOpen;

      // Auto-recenter on the very first tracked XR frame after entering a session
      if (pendingRecenterOnPresent && info.isPresenting) {
        pendingRecenterOnPresent = false;
        recenterNow();
      }

      // Read unified controllers / hands / gamepad / desktop input
      rig.offset.updateMatrixWorld(true);
      const refSpace = renderer.xr.getReferenceSpace();
      const input = inputCtrl.update(
        dt,
        info.frame,
        refSpace,
        rig.offset.matrixWorld,
        sessionController.session,
      );

      // Instant recenter on L3 / R3 stick click (or 1-second dual-pinch / R key hold)
      const stickClickedNow = input.left.stickPressed || input.right.stickPressed;
      if (input.recenterTriggered || (stickClickedNow && !prevStickClickRecenter)) {
        recenterNow();
      }
      prevStickClickRecenter = stickClickedNow;

      // 1:1 Xbox Quest Touch Plus buttons while driving:
      // - B (right secondary) / Start / M / Esc / Dash touch -> Cockpit Menu
      // - Y (left secondary) / C key -> Cycle Camera (Driver Seat / Hood / Near Chase / Far Chase)
      // - Left Grip + Y -> Cycle XR Viewing Mode live (Immersive / 180° / 360° / 3D Movie)
      // - X (left primary) -> Reset car & AI rivals to Start Grid
      const inCarMode = experience === 'drive' || experience === 'cockpit';
      const leftGripHeld = input.left.squeeze > 0.65;

      if (input.left.buttonSecondaryJustPressed && !isSystemPaused) {
        if (leftGripHeld) {
          const curIdx = XR_MODE_ORDER.indexOf(viewStage.mode);
          const nextMode = XR_MODE_ORDER[(curIdx + 1) % XR_MODE_ORDER.length];
          void applyViewMode(nextMode, false);
          menus.showToast(`View Mode: ${nextMode}`, 'info');
          haptics.playUiTone('confirm');
        } else if (experience === 'drive') {
          const nextCamIdx = (DRIVE_CAM_ORDER.indexOf(driveCam) + 1) % DRIVE_CAM_ORDER.length;
          driveCam = DRIVE_CAM_ORDER[nextCamIdx];
          syncDriveCameraLayout();
          menus.showToast(`Camera: ${DRIVE_CAM_LABELS[driveCam]}`, 'info');
          haptics.playUiTone('press');
        }
      }
      if (camKeyQueued) {
        camKeyQueued = false;
        if (experience === 'drive') {
          const nextCamIdx = (DRIVE_CAM_ORDER.indexOf(driveCam) + 1) % DRIVE_CAM_ORDER.length;
          driveCam = DRIVE_CAM_ORDER[nextCamIdx];
          syncDriveCameraLayout();
          menus.showToast(`Camera: ${DRIVE_CAM_LABELS[driveCam]}`, 'info');
        }
      }
      if (input.left.buttonPrimaryJustPressed && experience === 'drive' && !isMenuPaused && !isSystemPaused) {
        driveSession?.resetToGrid();
        courseHandle?.resetRivals();
        menus.showToast('Reset to Start Grid', 'info');
        haptics.playUiTone('press');
      }

      const menuPressed =
        input.right.buttonSecondaryJustPressed ||
        input.gamepad.startJustPressed ||
        input.desktop.menuJustPressed ||
        (inCarMode && !isMenuPaused && Boolean(carHandle?.checkDashScreenTap(input)));

      if (inCarMode && menuPressed && !isSystemPaused) {
        menus.setPauseOpen(!menus.isPauseOpen);
        haptics.playUiTone(menus.isPauseOpen ? 'press' : 'release');
      }

      // Snap turn in standing lobby / Stage 0
      if (!inCarMode && comfortSettings.snapTurnDeg > 0) {
        const snapStick = input.right.stickX;
        if (Math.abs(snapStick) > 0.72 && !snapTurnLatch) {
          snapTurnLatch = true;
          const rad = (comfortSettings.snapTurnDeg * Math.PI) / 180;
          rig.snapTurn(snapStick > 0 ? -rad : rad);
        } else if (Math.abs(snapStick) < 0.35) {
          snapTurnLatch = false;
        }
      }

      // Gentle motion in Stage 0 proof room
      if (experience === 'stage0' && !isSystemPaused) {
        instancedBoxes.rotation.y += dt * 0.08;
      }

      // Step Vintner's Vale driving physics + car cockpit + head-clip comfort
      let yawRate = 0;
      let headClipFade = 0;
      let wheelGrabHand: 'left' | 'right' | 'both' | null = null;

      if (carHandle) {
        if (experience === 'drive' && driveSession) {
          driveSession.step(
            dt,
            input,
            carHandle.wheelGrabber,
            comfortSettings,
            isSystemPaused || isMenuPaused,
          );
          courseHandle?.stepRivals(dt, isSystemPaused || isMenuPaused);

          const cs = driveSession.carState;
          yawRate = cs.angularVel;

          // Compute live race rank vs AI rival supercars
          const playerProgressM =
            driveSession.lapState.completedLaps * (courseHandle?.heightField.lengthM ?? 4753) +
            driveSession.lastGround.trackS;
          let posRank = 1;
          const rivals = courseHandle?.rivals ?? [];
          for (const rv of rivals) {
            if (rv.totalProgressM > playerProgressM) posRank += 1;
          }
          updateVrTelemetryStrip(cpuStart, posRank, rivals.length + 1);

          carHandle.root.position.copy(cs.pos);
          carHandle.root.rotation.set(cs.pitch, cs.yaw, cs.roll, 'YXZ');

          rig.followSeat({
            anchorPosition: cs.pos,
            anchorYawRad: cs.yaw,
            anchorPitchRad: cs.pitch,
            anchorRollRad: cs.roll,
            horizonHold: comfortSettings.horizonHold,
            dtSec: dt,
          });

          const infoSnap = buildVrInfotainmentSnapshot({
            spec: carHandle.spec,
            carState: cs,
            throttle: driveSession.lastInput.throttle,
            brake: driveSession.lastInput.brake,
            course: courseHandle?.heightField ?? null,
            courseName: courseHandle?.manifest.name ?? 'Ironport Grand Circuit',
            lapState: driveSession.lapState,
            accentHex: '#' + (carHandle.spec.accentHex & 0xffffff).toString(16).padStart(6, '0'),
          });

          const wheelState = carHandle.update({
            dtSec: dt,
            nowMs: cpuStart,
            input,
            wheelControlEnabled:
              !isMenuPaused &&
              (comfortSettings.steeringMode === 'wheel' ||
                input.activeDevice === 'hands'),
            speedMps: cs.forwardSpeed,
            steerAngleRad: cs.steerAngle,
            rpm: cs.rpm,
            gear: cs.forwardSpeed < -0.5 ? -1 : cs.gear,
            throttle: driveSession.lastInput.throttle,
            brake: driveSession.lastInput.brake,
            wheelCompression: cs.wheelCompression,
            infoSnapshot: infoSnap,
          });
          wheelGrabHand = wheelState.grabbingHand;

          if (driveSession.lapState.lapJustCompleted) {
            menus.showToast(
              `Lap ${driveSession.lapState.completedLaps} complete!`,
              'success',
            );
            haptics.playUiTone('confirm');
            haptics.pulse(input, 'both', 0.45, 90);
          }

          vrAudio.update({
            dtSec: dt,
            camera,
            carState: cs,
            spec: carHandle.spec,
            throttle: driveSession.lastInput.throttle,
            drivingActive: true,
            paused: isSystemPaused || isMenuPaused,
            course: courseHandle?.heightField ?? null,
            input,
            haptics,
            wheelGrabHand,
          });
        } else if (experience === 'cockpit') {
          const idleState = driveSession?.carState;
          const wheelState = carHandle.update({
            dtSec: dt,
            nowMs: cpuStart,
            input,
            wheelControlEnabled: !isMenuPaused,
            speedMps: 0,
            steerAngleRad: carHandle.wheelGrabber.steerNorm * 0.54,
            rpm: carHandle.spec.engine.idleRpm,
            gear: 0,
            throttle: 0,
            brake: 0,
            wheelCompression: [0, 0, 0, 0],
          });
          wheelGrabHand = wheelState.grabbingHand;
          if (idleState) {
            vrAudio.update({
              dtSec: dt,
              camera,
              carState: idleState,
              spec: carHandle.spec,
              throttle: 0,
              drivingActive: false,
              paused: true,
              course: null,
              input,
              haptics,
              wheelGrabHand: null,
            });
          }
        } else {
          // Lobby showroom idle spin on wheels = 0
          if (driveSession) {
            vrAudio.update({
              dtSec: dt,
              camera,
              carState: driveSession.carState,
              spec: carHandle.spec,
              throttle: 0,
              drivingActive: false,
              paused: true,
              course: null,
              input,
              haptics,
              wheelGrabHand: null,
            });
          }
        }

        // Section 5.4: leaning through door/roof fades to black only when seated inside the cabin
        if (inCarMode && (experience === 'cockpit' || driveCam === 'driver') && info.isPresenting) {
          rig.getHeadInRootFrame(camera, headInCarTmp);
          headClipFade = computeCabinHeadClipFade(headInCarTmp);
        }
      }

      // Comfort vignette (turning rate ONLY!) + cabin head-clip + fade transitions
      comfortOverlay.update(dt, yawRate, comfortSettings.vignette, headClipFade);

      // Update XR UI panels (Point + Touch + Pad)
      const allowUiRays = !inCarMode || menus.isPauseOpen || menus.wristPanel.mesh.visible;
      const uiRes = uiManager.update(dt, cpuStart, input, camera, allowUiRays);

      // Update tracked hands/controllers visuals (Rule 3: hidden when paused)
      handsVisuals.update({
        input,
        frame: info.frame,
        referenceSpace: refSpace,
        rigOffsetWorldMatrix: rig.offset.matrixWorld,
        isPaused: isSystemPaused,
        leftRay: wheelGrabHand === 'left' || wheelGrabHand === 'both' ? undefined : uiRes.leftRay,
        rightRay: wheelGrabHand === 'right' || wheelGrabHand === 'both' ? undefined : uiRes.rightRay,
      });

      // Render through active viewing mode (Immersive / 3D Movie / 180° / 360° / Regular)
      viewStage.render(renderer, scene, camera, {
        isPresenting: info.isPresenting,
      });

      const cpuEnd = performance.now();
      const renderInfo = renderer.info.render as {
        drawCalls?: number;
        calls?: number;
        triangles?: number;
      };
      const drawCalls =
        typeof renderInfo.drawCalls === 'number'
          ? renderInfo.drawCalls
          : (renderInfo.calls ?? 0);
      const triangles = renderInfo.triangles ?? 0;

      metrics.recordFrame({
        nowMs: info.timeMs,
        cpuMs: cpuEnd - cpuStart,
        drawCalls,
        triangles,
      });

      const snap = metrics.snapshot();

      // Dynamic Qualcomm XR / regular-chip frame governor
      if (dt > 0) {
        const action = tuner.step({
          nowMs: info.timeMs,
          frameMs: dt * 1000,
          targetHz: info.isPresenting ? snap.targetHz : hardware.budget.targetHz,
          isPresenting: info.isPresenting,
        });
        if (action.changed) {
          if (info.isPresenting) {
            rendererHandle.setFoveation(action.foveation);
          } else {
            applyFlatPixelBudget();
          }
          viewStage.setCinemaScale(action.cinemaScale);
          const nextFar = Math.max(420, BASE_FAR_PLANE * action.drawDistanceScale);
          if (Math.abs(camera.far - nextFar) > 5) {
            camera.far = nextFar;
            camera.updateProjectionMatrix();
          }
        }
      }

      if (statusPanel.mesh.visible) {
        statusPanel.update(
          {
            title:
              experience === 'stage0'
                ? 'PLAJAH XR · STAGE 0 PROOF'
                : 'PLAJAH MOTORSPORT: APEX VR',
            backend: rendererHandle.backend,
            requestedBackend: rendererHandle.requestedBackend,
            threeRevision: rendererHandle.threeRevision,
            mode: currentModeLabel,
            viewMode: viewStage.mode,
            chipLabel: hardware.chipClass,
            tunerLevel: tuner.state().level,
            presenting: info.isPresenting,
            multiview: rendererHandle.multiviewActive || rendererHandle.multiviewRequested,
            usesExtraTarget: rendererHandle.usesExtraTarget,
            renderScale: rendererHandle.renderScale,
            foveation: rendererHandle.foveation,
            enterCount: sessionController.enterCount,
            exitCount: sessionController.exitCount,
            metrics: snap,
            detailed: detailedStats,
          },
          cpuEnd,
        );
      }

      if (cpuEnd - lastMenuSyncMs >= 500 && (menus.isPauseOpen || !inCarMode)) {
        lastMenuSyncMs = cpuEnd;
        syncMenus(snap);
      }

      if (!info.isPresenting && cpuEnd - lastDomUpdateMs >= 250) {
        lastDomUpdateMs = cpuEnd;
        if (fpsEl) {
          fpsEl.textContent = `${snap.fps.toFixed(1)} Hz (${snap.avgFrameMs.toFixed(1)} ms)`;
        }
        if (drawsEl) {
          drawsEl.textContent = `${snap.drawCalls} draws · ${snap.triangles.toLocaleString()} tris`;
        }
      }
    },
  });

  let snapTurnLatch = false;

  applyViewMode = async (mode: XrViewMode, enterIfNeeded = false) => {
    const prevMode = viewStage.mode;
    viewStage.setMode(mode);
    launcherHandle.setActiveMode(mode);
    // In 3D Movie / 180° cinema, default to Near Chase (like real desktop Apex); in Immersive 6DoF, Driver's Seat!
    if (experience === 'drive' && prevMode !== mode) {
      if (mode === 'stereo-2d' || mode === 'cinema-180') {
        driveCam = 'chase';
        syncDriveCameraLayout();
      } else if (mode === 'immersive') {
        driveCam = 'driver';
        syncDriveCameraLayout();
      }
    }
    updateDomHeader();
    syncMenus(metrics.snapshot());

    if (mode === 'regular') {
      if (sessionController.isPresenting) {
        await sessionController.exit();
      }
      return;
    }

    if (enterIfNeeded && support.vr && !sessionController.isPresenting) {
      await sessionController.enter('immersive-vr');
    }
  };

  applyDepthStrength = (strength: number) => {
    viewStage.setDepthStrength(strength);
    launcherHandle.setDepthStrength(strength);
    syncMenus(metrics.snapshot());
  };

  // Start rendering IMMEDIATELY (Rule 2: never stall frames while car & track stream in!)
  positionCameraAndSceneForExperience(experience);
  try {
    await renderer.compileAsync(scene, camera);
    await viewStage.precompile(renderer, camera);
  } catch (err) {
    recordError(`Initial compileAsync warning: ${String(err)}`);
  }
  await sessionController.startLoop();

  // Desktop click-to-interact on 3D Lobby XR UI panels
  const pointerRaycaster = new Raycaster();
  const pointerNdc = new Vector2();
  renderer.domElement.addEventListener('pointerdown', (ev) => {
    if (sessionController.isPresenting) return;
    void vrAudio.unlock().then(() => haptics.setAudioContext(vrAudio.audioContext));
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    pointerRaycaster.setFromCamera(pointerNdc, camera);
    uiManager.clickWorldRay(
      pointerRaycaster.ray.origin,
      pointerRaycaster.ray.direction,
    );
  });

  // Load real Downtown Ironport Grand Circuit (default) or ?course=vintners-vale + Kestrel Sovereign GT-R
  const courseParam = new URLSearchParams(window.location.search).get('course');
  const courseUrl =
    courseParam === 'vintners-vale'
      ? '/games/apex/vr/courses/vintners-vale'
      : '/games/apex/vr/courses/ironport-grand';

  const loadApexAssets = async () => {
    const [courseRes, carRes] = await Promise.allSettled([
      loadVintnersValeCourse(courseUrl),
      loadApexXrCar({ hardware, carId: 'kestrel' }),
    ]);

    if (courseRes.status === 'fulfilled') {
      courseHandle = courseRes.value;
      scene.add(courseHandle.group);
    } else {
      recordError(`Course load warning: ${String(courseRes.reason)}`);
    }

    if (carRes.status === 'fulfilled') {
      carHandle = carRes.value;
      scene.add(carHandle.root);
    } else {
      recordError(`Apex car load warning: ${String(carRes.reason)}`);
    }

    if (carHandle && courseHandle) {
      driveSession = createApexVrDriveSession(
        carHandle.spec,
        courseHandle.heightField,
      );
    }

    // Re-apply active experience layout now that car + track are mounted
    positionCameraAndSceneForExperience(experience);

    // Pre-compile all car, cockpit, and Ironport Grand Circuit shaders once before driving (zero stalls!).
    // Never call compileAsync while actively presenting an XR WebGPU session because the external
    // XRRenderTarget depthStencil texture is only bound inside onAnimationFrame.
    if (!renderer.xr.isPresenting) {
      try {
        const prevCourseVis = courseHandle?.group.visible ?? false;
        const prevCarVis = carHandle?.root.visible ?? false;
        const prevCockpitVis = carHandle?.cockpit?.group.visible ?? false;
        if (courseHandle) courseHandle.group.visible = true;
        if (carHandle) carHandle.root.visible = true;
        if (carHandle?.cockpit) carHandle.cockpit.group.visible = true;

        await renderer.compileAsync(scene, camera);

        if (courseHandle) courseHandle.group.visible = prevCourseVis;
        if (carHandle) carHandle.root.visible = prevCarVis;
        if (carHandle?.cockpit) carHandle.cockpit.group.visible = prevCockpitVis;
      } catch {
        // ignore non-fatal compile prewarm errors
      }
    }

    menus.showToast(
      `${courseHandle?.manifest.name ?? 'Ironport Grand Circuit'} & Kestrel Sovereign ready!`,
      'success',
    );
    updateDomHeader();
    syncMenus(metrics.snapshot());
  };

  void loadApexAssets();

  // Wire 2D HTML controls
  window.addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    applyFlatPixelBudget();
  });

  if (enterBtn) {
    enterBtn.disabled = !support.vr;
    enterBtn.textContent = support.vr ? 'Enter VR & Drive' : 'WebXR VR Unavailable';
    enterBtn.addEventListener('click', () => {
      void vrAudio.unlock().then(() => haptics.setAudioContext(vrAudio.audioContext));
      const targetMode =
        viewStage.mode === 'regular' ? 'immersive' : viewStage.mode;
      void applyViewMode(targetMode, true).catch((err) => {
        recordError(`Enter VR failed: ${String(err)}`);
      });
    });
  }

  exitBtn?.addEventListener('click', () => void sessionController.exit());
  expDriveBtn?.addEventListener('click', () => {
    void vrAudio.unlock();
    positionCameraAndSceneForExperience('drive');
  });
  expLobbyBtn?.addEventListener('click', () =>
    positionCameraAndSceneForExperience('lobby'),
  );
  expCockpitBtn?.addEventListener('click', () =>
    positionCameraAndSceneForExperience('cockpit'),
  );
  recenterBtn?.addEventListener('click', recenterNow);

  window.__plajahXr = {
    ready: true,
    support,
    detection,
    hardwareProfile: hardware,
    rendererHandle,
    sessionController,
    emulator,
    boxCount: BOX_COUNT,
    enter: async (mode = 'immersive-vr') => {
      await sessionController.enter(mode);
    },
    exit: async () => {
      await sessionController.exit();
    },
    setViewMode: async (mode: XrViewMode) => {
      await applyViewMode(mode, false);
    },
    setDepthStrength: (strength: number) => {
      applyDepthStrength(strength);
    },
    setExperience: (mode: ApexVrExperienceMode) => {
      positionCameraAndSceneForExperience(mode);
    },
    recenter: recenterNow,
    resetGrid: () => {
      driveSession?.resetToGrid();
    },
    getMetrics: () => metrics.snapshot(),
    getTunerState: () =>
      tuner.state(
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio || 1,
      ),
    getState: () => ({
      backend: rendererHandle.backend,
      requestedBackend: rendererHandle.requestedBackend,
      threeRevision: rendererHandle.threeRevision,
      usesExtraTarget: rendererHandle.usesExtraTarget,
      multiviewRequested: rendererHandle.multiviewRequested,
      multiviewActive: rendererHandle.multiviewActive,
      webgpuSkippedFrames: rendererHandle.webgpuSkippedFrames,
      webgpuRecoveryCount: rendererHandle.webgpuRecoveryCount,
      chipClass: hardware.chipClass,
      isQualcommXr: hardware.isQualcommXr,
      isHeadsetCapable: detection.isHeadsetCapable,
      viewMode: viewStage.mode,
      depthStrength: viewStage.depthStrength,
      tunerLevel: tuner.state().level,
      state: sessionController.state,
      isPresenting: sessionController.isPresenting,
      isPaused: sessionController.isPaused,
      enterCount: sessionController.enterCount,
      exitCount: sessionController.exitCount,
      enabledFeatures: sessionController.enabledFeatures,
      emulatorPreset: emulator?.preset ?? null,
      errorCount: errors.length,
      experience,
      carReady: Boolean(carHandle),
      courseReady: Boolean(courseHandle),
      carBudget: carHandle?.budget ?? null,
      courseDraws: courseHandle?.drawCallEstimate ?? 0,
      courseTriangles: courseHandle?.triangleCount ?? 0,
      activeDevice: inputCtrl.state.activeDevice,
      speedMph: driveSession
        ? Math.round(Math.abs(driveSession.carState.forwardSpeed) * 2.23694)
        : 0,
      rpm: driveSession ? Math.round(driveSession.carState.rpm) : 0,
      gear: driveSession ? driveSession.carState.gear : 0,
      lapState: driveSession ? { ...driveSession.lapState } : null,
    }),
    getErrors: () => [...errors],
    getInputDebug: () => {
      const sess = sessionController.session;
      const rawSources: unknown[] = [];
      if (sess && sess.inputSources) {
        for (const s of sess.inputSources) {
          rawSources.push({
            handedness: s.handedness,
            profiles: Array.from(s.profiles ?? []),
            hasHand: Boolean((s as XRInputSource & { hand?: XRHand }).hand),
            axes: s.gamepad
              ? Array.from(s.gamepad.axes).map((v) => Number(Number(v ?? 0).toFixed(3)))
              : null,
            buttons: s.gamepad
              ? s.gamepad.buttons.map((b, i) => ({
                  i,
                  p: Boolean(b?.pressed),
                  v: Number(Number(b?.value ?? 0).toFixed(2)),
                }))
              : null,
          });
        }
      }
      const st = inputCtrl.state;
      return {
        presenting: sessionController.isPresenting,
        paused,
        menuPaused: menus.isPauseOpen,
        experience,
        driveCam,
        activeDevice: st.activeDevice,
        hasRefSpace: Boolean(renderer.xr.getReferenceSpace()),
        left: {
          active: st.left.active,
          mode: st.left.mode,
          trigger: Number(st.left.trigger.toFixed(3)),
          squeeze: Number(st.left.squeeze.toFixed(3)),
          stickX: Number(st.left.stickX.toFixed(3)),
          stickY: Number(st.left.stickY.toFixed(3)),
          btnPrimary: st.left.buttonPrimary,
          btnSecondary: st.left.buttonSecondary,
        },
        right: {
          active: st.right.active,
          mode: st.right.mode,
          trigger: Number(st.right.trigger.toFixed(3)),
          squeeze: Number(st.right.squeeze.toFixed(3)),
          stickX: Number(st.right.stickX.toFixed(3)),
          stickY: Number(st.right.stickY.toFixed(3)),
          btnPrimary: st.right.buttonPrimary,
          btnSecondary: st.right.buttonSecondary,
        },
        gamepad: {
          connected: st.gamepad.connected,
          rt: Number(st.gamepad.rt.toFixed(3)),
          lt: Number(st.gamepad.lt.toFixed(3)),
          leftStickX: Number(st.gamepad.leftStickX.toFixed(3)),
        },
        carInput: driveSession?.lastInput ?? null,
        rawSources,
      };
    },
  };
}

void boot();
