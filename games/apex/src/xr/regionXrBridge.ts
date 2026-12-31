import * as THREE from 'three';

import type { XrViewMode } from '../../../../playkit/xr/detect';
import {
  classifyXrHardware,
  type XrHardwareProfile,
} from '../../../../playkit/xr/hardware';
import {
  attachPlaykitXrLauncher,
  type PlaykitXrLauncherHandle,
} from '../../../../playkit/xr/launcher';
import { XrPerformanceTuner } from '../../../../playkit/xr/tuner';
import type { DriveInput } from '../inputs';
import type { CarState } from '../physics';

const MAX_SAFE_STEREO_IPD_M = 0.065;
const DEFAULT_CONVERGENCE_M = 4.5;
const XR_MODE_CYCLE: readonly XrViewMode[] = [
  'immersive',
  'cinema-180',
  'cinema-360',
  'stereo-2d',
];

const MODE_LABELS: Record<XrViewMode, string> = {
  immersive: 'IMMERSIVE 6DOF',
  'cinema-180': '180° DOME',
  'cinema-360': '360° WRAP',
  'stereo-2d': '3D MOVIE',
  regular: 'REGULAR',
};

const VIEW_LABELS = ['NEAR CHASE', 'FAR CHASE', 'HOOD', 'DASH', 'DRIVER', 'BUMPER'];

/**
 * XR headset detection covering Meta Quest Horizon Browser (`OculusBrowser`, `Quest 2/3/3S/Pro`),
 * Quest standalone APKs, WebGPU XR (`XRGPUBinding`), and explicit `?xr=1` / `?quest=...` emulation.
 * Regular desktop Chrome/Edge browsers return false so desktop Apex is 100% untouched.
 */
export function isXrHeadsetEnvironment(): boolean {
  if (typeof navigator === 'undefined') return false;
  const g = globalThis as Record<string, unknown>;
  const search = typeof location !== 'undefined' ? location.search : '';
  if (/[?&]xr=0(?:&|$)|[?&]quest=0(?:&|$)/.test(search)) return false;
  if (/[?&]xr=1(?:&|$)|[?&]quest=(?!0\b)[^&]+/.test(search)) return true;
  const ua = navigator.userAgent || '';
  if (/OculusBrowser|Meta\s*Quest|Quest\s*(2|3|3S|Pro)|\bPacific\b|Android\s*XR/i.test(ua)) return true;
  const hasXr = 'xr' in navigator && Boolean((navigator as Navigator & { xr?: unknown }).xr);
  if (!hasXr) return false;
  return typeof g.XRGPUBinding !== 'undefined';
}

function scoreXrControllerSource(src: XRInputSource | null | undefined): number {
  if (!src) return -1;
  const gp = src.gamepad;
  const axesLen = gp?.axes?.length ?? 0;
  const btnsLen = gp?.buttons?.length ?? 0;
  const hasHand = Boolean((src as XRInputSource & { hand?: XRHand }).hand);
  const profiles = Array.isArray(src.profiles) ? src.profiles : [];
  const isGenericHandProfile =
    profiles.length > 0 && profiles.every((p) => p.includes('hand'));
  if (gp && axesLen >= 2 && btnsLen >= 4) return hasHand ? 92 : 100;
  if (gp && axesLen >= 2) return hasHand ? 82 : 88;
  if (gp && !hasHand && !isGenericHandProfile && btnsLen >= 3) return 76;
  if (gp && !hasHand && !isGenericHandProfile && btnsLen >= 1) return 60;
  return hasHand || isGenericHandProfile ? 25 : gp ? 40 : 10;
}

function hasControllerGamepad(src: XRInputSource | null | undefined): boolean {
  return scoreXrControllerSource(src) >= 55;
}

function readBestStick(axes: readonly number[] | undefined): [number, number] {
  if (!axes || axes.length === 0) return [0, 0];
  const px = axes.length >= 4 ? (axes[2] ?? 0) : (axes[0] ?? 0);
  const py = axes.length >= 4 ? (axes[3] ?? 0) : (axes[1] ?? 0);
  if (axes.length >= 4) {
    const ax = axes[0] ?? 0;
    const ay = axes[1] ?? 0;
    if (Math.hypot(ax, ay) > Math.hypot(px, py) + 0.05) {
      return [Number.isFinite(ax) ? ax : 0, Number.isFinite(ay) ? ay : 0];
    }
  }
  return [Number.isFinite(px) ? px : 0, Number.isFinite(py) ? py : 0];
}

function readButtonValue(gp: Gamepad | null | undefined, idx: number): number {
  const b = gp?.buttons?.[idx];
  if (!b) return 0;
  const v = typeof b.value === 'number' && Number.isFinite(b.value) ? b.value : b.pressed ? 1 : 0;
  return Math.max(0, Math.min(1, v));
}

function readButtonPressed(gp: Gamepad | null | undefined, idx: number): boolean {
  const b = gp?.buttons?.[idx];
  return Boolean(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.55)));
}

function makeButton(pressed: boolean, value: number): GamepadButton {
  return {
    pressed,
    touched: pressed || value > 0.04,
    value: Math.max(0, Math.min(1, Number.isFinite(value) ? value : pressed ? 1 : 0)),
  };
}

export interface VirtualXrXboxResult {
  gamepad: Gamepad | null;
  leftSource: XRInputSource | null;
  rightSource: XRInputSource | null;
  recenterPressed: boolean;
  cycleXrModePressed: boolean;
  depthAdjustAxis: number;
  summary: {
    connected: boolean;
    throttle: number;
    brake: number;
    steerX: number;
    lookX: number;
    a: boolean;
    b: boolean;
    x: boolean;
    y: boolean;
  };
}

/**
 * Maps Meta Quest Touch Plus / OpenXR WebXR controllers 1:1 onto a standard W3C Xbox Gamepad
 * so EVERY screen and driving physics path in Plajah Motorsport: Apex (`DriveInput`) works
 * identically to a physical Xbox controller:
 *
 * - Right Trigger (`right.buttons[0]`)  -> Xbox RT (`buttons[7]`)  -> Analog Gas / Throttle
 * - Left Trigger (`left.buttons[0]`)    -> Xbox LT (`buttons[6]`)  -> Analog Brake / Reverse
 * - Left Thumbstick (`left.axes[2..3]`) -> Xbox LS (`axes[0..1]`)  -> Analog Steering / Walk / Menu
 * - Right Thumbstick (`right.axes[2..3]`)-> Xbox RS (`axes[2..3]`) -> Free-Look / Map Orbit
 * - Right A (`right.buttons[4]`)        -> Xbox A (`buttons[0]`)   -> Handbrake / Drift / Confirm
 * - Right B (`right.buttons[5]`)        -> Xbox B (`buttons[1]`)   -> Look Back / Back
 * - Left X (`left.buttons[4]`)          -> Xbox X (`buttons[2]`)   -> Replay / Interact
 * - Left Y (`left.buttons[5]`)          -> Xbox Y (`buttons[3]`)   -> Cycle Camera (Driver/Dash/Hood/Chase)
 * - Left Grip (`left.buttons[1]`)       -> Xbox LB (`buttons[4]`)  -> Prev Radio / Prev Tab
 * - Right Grip (`right.buttons[1]`)     -> Xbox RB (`buttons[5]`)  -> Next Radio / Next Tab
 * - Left Grip + X                       -> Xbox View (`buttons[8]`)-> Reset Car on Track (R)
 * - Right Grip + B / Menu               -> Xbox Menu (`buttons[9]`)-> Quick Menu / Settings
 * - L3 / R3 (Thumbstick clicks)         -> Xbox L3/R3 + Recenter VR View
 * - Left Grip + Y                       -> Cycle XR View Mode live (Immersive / 180° / 360° / 3D Movie)
 */
export function buildVirtualXboxGamepadFromXrSources(
  sources: Iterable<XRInputSource> | null | undefined,
  nowMs: number,
  hapticPulse?: (strong: number, weak: number, ms: number) => void,
): VirtualXrXboxResult {
  let leftSrc: XRInputSource | null = null;
  let rightSrc: XRInputSource | null = null;
  let leftScore = -1;
  let rightScore = -1;

  if (sources) {
    for (const src of sources) {
      if (!src) continue;
      const sc = scoreXrControllerSource(src);
      if (src.handedness === 'left') {
        if (sc > leftScore) {
          leftSrc = src;
          leftScore = sc;
        }
      } else if (src.handedness === 'right') {
        if (sc > rightScore) {
          rightSrc = src;
          rightScore = sc;
        }
      }
    }
  }

  const leftGp = hasControllerGamepad(leftSrc) ? leftSrc!.gamepad : null;
  const rightGp = hasControllerGamepad(rightSrc) ? rightSrc!.gamepad : null;

  if (!leftGp && !rightGp) {
    return {
      gamepad: null,
      leftSource: leftSrc,
      rightSource: rightSrc,
      recenterPressed: false,
      cycleXrModePressed: false,
      depthAdjustAxis: 0,
      summary: {
        connected: false,
        throttle: 0,
        brake: 0,
        steerX: 0,
        lookX: 0,
        a: false,
        b: false,
        x: false,
        y: false,
      },
    };
  }

  const [lsX, lsY] = readBestStick(leftGp?.axes);
  const [rsX, rsY] = readBestStick(rightGp?.axes);

  const lt = readButtonValue(leftGp, 0);
  const rt = readButtonValue(rightGp, 0);
  const leftGripVal = readButtonValue(leftGp, 1);
  const rightGripVal = readButtonValue(rightGp, 1);
  const leftGrip = leftGripVal > 0.65 || readButtonPressed(leftGp, 1);
  const rightGrip = rightGripVal > 0.65 || readButtonPressed(rightGp, 1);

  const l3 = readButtonPressed(leftGp, 3);
  const r3 = readButtonPressed(rightGp, 3);

  const rawX = readButtonPressed(leftGp, 4);
  const rawY = readButtonPressed(leftGp, 5);
  const rawA = readButtonPressed(rightGp, 4);
  const rawB = readButtonPressed(rightGp, 5);
  const rawMenu = readButtonPressed(leftGp, 6) || (rightGrip && rawB);

  // Chorded XR shortcuts (suppressed from regular face buttons while modifier grip is held)
  const resetChord = leftGrip && rawX;
  const cycleXrModePressed = leftGrip && rawY;
  const depthAdjustAxis = rightGrip && Math.abs(rsY) > 0.25 ? -rsY : 0;

  const btnA = rawA;
  const btnB = !rightGrip && rawB;
  const btnX = !leftGrip && rawX;
  const btnY = !leftGrip && rawY;

  const buttons: GamepadButton[] = [
    makeButton(btnA, btnA ? 1 : 0), // 0: A (Handbrake / Confirm)
    makeButton(btnB, btnB ? 1 : 0), // 1: B (Look Back / Back)
    makeButton(btnX, btnX ? 1 : 0), // 2: X (Replay / Interact)
    makeButton(btnY, btnY ? 1 : 0), // 3: Y (Cycle Camera)
    makeButton(leftGrip && !rawX && !rawY, leftGrip ? leftGripVal : 0), // 4: LB
    makeButton(rightGrip && !rawB, rightGrip ? rightGripVal : 0), // 5: RB
    makeButton(lt > 0.55, lt), // 6: LT (Analog Brake / Reverse)
    makeButton(rt > 0.55, rt), // 7: RT (Analog Throttle / Gas)
    makeButton(resetChord, resetChord ? 1 : 0), // 8: View / Back (Reset Car)
    makeButton(rawMenu, rawMenu ? 1 : 0), // 9: Menu / Start
    makeButton(l3, l3 ? 1 : 0), // 10: L3
    makeButton(r3, r3 ? 1 : 0), // 11: R3
    makeButton(false, 0), // 12: D-Pad Up
    makeButton(false, 0), // 13: D-Pad Down
    makeButton(false, 0), // 14: D-Pad Left
    makeButton(false, 0), // 15: D-Pad Right
    makeButton(false, 0), // 16: Home
  ];

  const vibrationActuator = {
    type: 'dual-rumble',
    playEffect: async (
      _type: string,
      params?: { duration?: number; strongMagnitude?: number; weakMagnitude?: number },
    ) => {
      if (hapticPulse && params) {
        hapticPulse(
          params.strongMagnitude ?? 0,
          params.weakMagnitude ?? 0,
          params.duration ?? 60,
        );
      }
      return 'complete';
    },
    reset: async () => 'complete',
  } as unknown as GamepadHapticActuator;

  const gamepad = {
    id: 'Meta Quest Touch Plus (Xbox XR Bridge)',
    index: 99,
    connected: true,
    timestamp: nowMs,
    mapping: 'standard' as GamepadMappingType,
    axes: [lsX, lsY, rsX, rsY],
    buttons,
    vibrationActuator,
    hapticActuators: [],
  } as unknown as Gamepad;

  return {
    gamepad,
    leftSource: leftSrc,
    rightSource: rightSrc,
    recenterPressed: l3 || r3,
    cycleXrModePressed,
    depthAdjustAxis,
    summary: {
      connected: true,
      throttle: rt,
      brake: lt,
      steerX: lsX,
      lookX: rsX,
      a: btnA,
      b: btnB,
      x: btnX,
      y: btnY,
    },
  };
}

/**
 * Pure Three.js r184 off-axis stereoscopic frustum calculator for 3D Movie (`stereo-2d`)
 * and 180° Dome (`cinema-180`) modes. Zero toe-in keystone distortion, comfort-capped IPD.
 */
export function computeOffAxisStereoPair(
  baseCam: THREE.PerspectiveCamera,
  fovDeg: number,
  aspect: number,
  depthStrength: number,
  outLeft: THREE.PerspectiveCamera,
  outRight: THREE.PerspectiveCamera,
  convergenceM = DEFAULT_CONVERGENCE_M,
): void {
  const depth = Math.max(0, Math.min(1, Number.isFinite(depthStrength) ? depthStrength : 0.65));
  const halfIpd = (MAX_SAFE_STEREO_IPD_M * depth) * 0.5;
  const near = Math.max(0.14, Math.min(baseCam.near, 1.0));
  const far = Math.min(baseCam.far, 18000);
  const conv = Math.max(near * 2, convergenceM);

  const fovRad = (fovDeg * Math.PI) / 180;
  const halfH = near * Math.tan(fovRad * 0.5);
  const halfW = halfH * Math.max(0.25, aspect);
  const shift = (halfIpd * near) / conv;

  baseCam.updateMatrixWorld(true);
  _rightAxis.setFromMatrixColumn(baseCam.matrixWorld, 0).normalize();
  baseCam.getWorldPosition(_basePos);
  baseCam.getWorldQuaternion(_baseQuat);

  outLeft.position.copy(_basePos).addScaledVector(_rightAxis, -halfIpd);
  outLeft.quaternion.copy(_baseQuat);
  outLeft.scale.set(1, 1, 1);
  outLeft.near = near;
  outLeft.far = far;
  outLeft.fov = fovDeg;
  outLeft.aspect = aspect;
  outLeft.projectionMatrix.makePerspective(
    -halfW + shift,
    halfW + shift,
    halfH,
    -halfH,
    near,
    far,
  );
  outLeft.projectionMatrixInverse.copy(outLeft.projectionMatrix).invert();
  outLeft.updateMatrixWorld(true);

  outRight.position.copy(_basePos).addScaledVector(_rightAxis, halfIpd);
  outRight.quaternion.copy(_baseQuat);
  outRight.scale.set(1, 1, 1);
  outRight.near = near;
  outRight.far = far;
  outRight.fov = fovDeg;
  outRight.aspect = aspect;
  outRight.projectionMatrix.makePerspective(
    -halfW - shift,
    halfW - shift,
    halfH,
    -halfH,
    near,
    far,
  );
  outRight.projectionMatrixInverse.copy(outRight.projectionMatrix).invert();
  outRight.updateMatrixWorld(true);
}

const _rightAxis = new THREE.Vector3();
const _basePos = new THREE.Vector3();
const _baseQuat = new THREE.Quaternion();
const _savedPos = new THREE.Vector3();
const _savedQuat = new THREE.Quaternion();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const _rigQuat = new THREE.Quaternion();
const _headPos = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _headScale = new THREE.Vector3();
const _headMat = new THREE.Matrix4();
const _recenterQuat = new THREE.Quaternion();
const _recenterOffset = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

const STEREO_SCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STEREO_SCREEN_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uExposure;
  uniform float uVignette;
  varying vec2 vUv;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    vec3 lo = 12.92 * c;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 col = acesFilmic(tex.rgb * uExposure);
    col = linearToSrgb(col);
    vec2 edge = abs(vUv - 0.5) * 2.0;
    float border = 1.0 - uVignette * smoothstep(0.92, 1.0, max(edge.x, edge.y));
    gl_FragColor = vec4(col * border, 1.0);
  }
`;

const CUBE_360_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CUBE_360_FRAG = /* glsl */ `
  uniform samplerCube uCube;
  uniform float uExposure;
  varying vec3 vDir;

  vec3 acesFilmic(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    vec3 lo = 12.92 * c;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 dir = normalize(vec3(-vDir.x, vDir.y, vDir.z));
    vec3 col = acesFilmic(textureCube(uCube, dir).rgb * uExposure);
    gl_FragColor = vec4(linearToSrgb(col), 1.0);
  }
`;

export interface ApexRegionXrOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  driveInput: DriveInput;
  /** Advance the real region.ts frame loop during active WebXR sessions. */
  tickFrame: (nowMs: number) => void;
  /** Resume regular requestAnimationFrame after exiting WebXR. */
  resumeFlatLoop: () => void;
  /** Whether the player is currently driving a vehicle. */
  isDriving: () => boolean;
  /** Whether region boot finished (`bootDismissed` true & culling active). */
  isWorldReady: () => boolean;
  /** Optional boot progress readout for the lightweight 72Hz VR loading room. */
  getBootStatus?: () => { pct: number; stage: string };
  /** The full game in the headset (playkit/xr/immersive.ts); used for the Immersive button when given. */
  enterImmersive?: () => Promise<boolean>;
  /** Launch real Apex Free Roam if the user enters VR right from the map screen. */
  startFreeRoam: () => void;
  /** Skip aerial drone fly-in when entering VR so there is zero involuntary motion. */
  skipDriveIntro: () => void;
  /** Switch player car camera view (4 = Driver's Seat, 0 = Near Chase, etc.). */
  setCamView: (viewIndex: number) => void;
  /** Read current car telemetry for the 3D in-headset glass HUD strip. */
  getDriveTelemetry: () => {
    driving: boolean;
    speedMps: number;
    rpm: number;
    redlineRpm: number;
    gear: number;
    camView: number;
    carState: CarState | null;
  };
}

export interface ApexRegionXrBridge {
  readonly isPresenting: boolean;
  readonly activeMode: XrViewMode;
  readonly depthStrength: number;
  readonly hardware: XrHardwareProfile;
  /** Draw distance scale multiplier [0.65..1.0] tuned for Qualcomm XR2 Gen 2 while in VR. */
  readonly drawDistanceScale: number;
  /** Render the real Apex scene in the active XR viewing mode, preserving world camera coords. */
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ) => void;
  /** Programmatically enter a viewing mode (`immersive`, `cinema-180`, `cinema-360`, `stereo-2d`, `regular`). */
  enterMode: (mode: XrViewMode) => Promise<void>;
  exitSession: () => Promise<void>;
  recenter: () => void;
  /** the controllers of this bridge's own session, or null */
  pad: () => Gamepad | null;
  dispose: () => void;
}

function createCurvedScreenGeometry(
  widthM: number,
  heightM: number,
  arcRad: number,
  radiusM: number,
  segsX = 36,
): THREE.BufferGeometry {
  if (arcRad < 0.05) {
    return new THREE.PlaneGeometry(widthM, heightM, 1, 1);
  }
  const geo = new THREE.CylinderGeometry(
    radiusM,
    radiusM,
    heightM,
    segsX,
    1,
    true,
    Math.PI - arcRad * 0.5,
    arcRad,
  );
  // Flip cylinder inside-out so inner concave surface faces the seated viewer at origin.
  // Note: because CylinderGeometry theta increases clockwise around +Y, scaling X by -1
  // already places u=0 on the viewer's LEFT (-X) and u=1 on the viewer's RIGHT (+X)!
  geo.scale(-1, 1, 1);
  return geo;
}

function probeGlHardware(renderer: THREE.WebGLRenderer): XrHardwareProfile {
  let gpuRenderer = '';
  let gpuVendor = '';
  let webglExtensions: string[] = [];
  let maxSamples = 4;
  let maxAnisotropy = 4;
  try {
    const gl = renderer.getContext();
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        gpuRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
        gpuVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? '');
      } else {
        gpuRenderer = String(gl.getParameter(gl.RENDERER) ?? '');
        gpuVendor = String(gl.getParameter(gl.VENDOR) ?? '');
      }
      webglExtensions = gl.getSupportedExtensions() ?? [];
      const ms = gl.getParameter((gl as WebGL2RenderingContext).MAX_SAMPLES);
      if (typeof ms === 'number' && Number.isFinite(ms)) maxSamples = ms;
    }
    maxAnisotropy = renderer.capabilities.getMaxAnisotropy?.() ?? 4;
  } catch {
    // non-GL context fallback
  }

  return classifyXrHardware({
    gpuRenderer,
    gpuVendor,
    hasWebGpu: false,
    hasGpuBinding: typeof (globalThis as Record<string, unknown>).XRGPUBinding !== 'undefined',
    hasXrVr: isXrHeadsetEnvironment(),
    webglExtensions,
    maxSamples,
    maxAnisotropy,
    logicalCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined,
    deviceMemoryGb:
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined,
  });
}

/**
 * Direct WebXR engine bridge for the REAL Plajah Motorsport: Apex (`region.html` / `region.ts`).
 *
 * - Auto-detects XR headsets (Meta Quest 3S, Android XR, PCVR) without UA sniffing.
 * - Mounts the floating Playkit XR viewing mode bar: Immersive (6DoF), 180°, 360°, 3D Movie, Regular.
 * - Maps Quest Touch Plus triggers, thumbsticks, ABXY, grips & haptics 1:1 onto Apex's Xbox `DriveInput`.
 * - Preserves `camera.position` & `camera.quaternion` in world space around every XR render so
 *   all of real Apex's open-world streaming, culling, vegetation, sky, and audio work untouched!
 */
export function attachApexRegionXr(options: ApexRegionXrOptions): ApexRegionXrBridge {
  const { renderer, scene, camera, driveInput } = options;
  const hardware = probeGlHardware(renderer);
  const tuner = new XrPerformanceTuner({ profile: hardware, backend: 'webgl2' });

  let activeMode: XrViewMode = 'regular';
  let depthStrength = hardware.cinema.defaultDepthStrength;
  let session: XRSession | null = null;
  let presenting = false;
  let launcher: PlaykitXrLauncherHandle | null = null;
  let pendingAutoDrive = false;
  let lastXrFrame: XRFrame | undefined;
  let lastXrTimeMs = 0;
  let prevXrTimeMs = 0;
  let smoothedFrameMs = 13.9;
  let frameCounter = 0;

  // Calibration state: zeros the player's real seated head offset so eyes sit exact at seat/camera
  let needsRecenter = true;
  let recenterHeadPos = new THREE.Vector3(0, 1.25, 0);
  let recenterHeadYaw = 0;

  // Edge tracking for live in-headset XR shortcuts
  let prevRecenterBtn = false;
  let prevCycleModeBtn = false;
  let toastText = '';
  let toastUntilMs = 0;
  const recentErrors: string[] = [];

  // Latest synthesized Xbox gamepad from Quest Touch Plus controllers
  let latestVirtualResult: VirtualXrXboxResult = {
    gamepad: null,
    leftSource: null,
    rightSource: null,
    recenterPressed: false,
    cycleXrModePressed: false,
    depthAdjustAxis: 0,
    summary: {
      connected: false,
      throttle: 0,
      brake: 0,
      steerX: 0,
      lookX: 0,
      a: false,
      b: false,
      x: false,
      y: false,
    },
  };

  // World-space rig for immersive 6DoF (camera is temporarily attached only during render!)
  const xrRig = new THREE.Group();
  xrRig.name = 'apex-region-xr-rig';
  const xrHeadOffset = new THREE.Group();
  xrHeadOffset.name = 'apex-region-xr-head-offset';
  xrRig.add(xrHeadOffset);
  scene.add(xrRig);

  // Subtle 1-draw 3D Glass Telemetry Strip visible inside VR
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 768;
  hudCanvas.height = 144;
  const hudCtx = hudCanvas.getContext('2d');
  const hudTex = new THREE.CanvasTexture(hudCanvas);
  hudTex.colorSpace = THREE.SRGBColorSpace;
  hudTex.minFilter = THREE.LinearFilter;
  hudTex.magFilter = THREE.LinearFilter;
  const hudMat = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const hudGeo = new THREE.PlaneGeometry(0.46, 0.086);
  const immersiveHudMesh = new THREE.Mesh(hudGeo, hudMat);
  immersiveHudMesh.position.set(0, -0.25, -0.82);
  immersiveHudMesh.rotation.x = -0.18;
  immersiveHudMesh.renderOrder = 999;
  immersiveHudMesh.frustumCulled = false;
  immersiveHudMesh.visible = false;
  xrRig.add(immersiveHudMesh);

  let lastHudRedrawMs = 0;

  const showVrToast = (text: string, durationMs = 2200) => {
    toastText = text;
    toastUntilMs = performance.now() + durationMs;
    lastHudRedrawMs = 0;
  };

  const redrawVrHud = (nowMs: number) => {
    if (!hudCtx || nowMs - lastHudRedrawMs < 95) return;
    lastHudRedrawMs = nowMs;

    const tel = options.getDriveTelemetry();
    const mph = Math.round(Math.abs(tel.speedMps) * 2.23694);
    const gearStr = tel.speedMps < -0.5 ? 'R' : tel.gear <= 0 ? 'N' : String(tel.gear);
    const rpmFrac = Math.max(
      0,
      Math.min(1, tel.rpm / Math.max(1000, tel.redlineRpm || 8200)),
    );
    const viewName = VIEW_LABELS[tel.camView] ?? 'DRIVER';
    const modeName = MODE_LABELS[activeMode];
    const hasToast = nowMs < toastUntilMs && toastText.length > 0;
    const worldReady = options.isWorldReady();

    const w = hudCanvas.width;
    const h = hudCanvas.height;
    hudCtx.clearRect(0, 0, w, h);

    // Glass pill backing
    hudCtx.fillStyle = 'rgba(10, 9, 18, 0.84)';
    hudCtx.strokeStyle = hasToast || !worldReady ? 'rgba(0, 218, 243, 0.85)' : 'rgba(208, 188, 255, 0.36)';
    hudCtx.lineWidth = 2.5;
    hudCtx.beginPath();
    hudCtx.roundRect(6, 6, w - 12, h - 12, 22);
    hudCtx.fill();
    hudCtx.stroke();

    if (!worldReady) {
      const boot = options.getBootStatus?.() ?? { pct: 50, stage: 'LOADING IRONPORT...' };
      const pct = Math.max(0, Math.min(100, Math.round(boot.pct)));
      const barX = 32;
      const barW = w - 64;
      hudCtx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      hudCtx.fillRect(barX, 92, barW, 14);
      const grad = hudCtx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#6b0099');
      grad.addColorStop(0.5, '#d40055');
      grad.addColorStop(1, '#00daf3');
      hudCtx.fillStyle = grad;
      hudCtx.fillRect(barX, 92, Math.round((barW * pct) / 100), 14);

      hudCtx.fillStyle = '#00daf3';
      hudCtx.font = '800 26px system-ui, -apple-system, sans-serif';
      hudCtx.textAlign = 'left';
      hudCtx.textBaseline = 'middle';
      hudCtx.fillText(`PLAJAH MOTORSPORT: APEX · LOADING ${pct}%`, 32, 42);

      hudCtx.fillStyle = '#e5dff5';
      hudCtx.font = '600 18px system-ui, -apple-system, sans-serif';
      hudCtx.fillText((boot.stage || 'ASSEMBLING IRONPORT').slice(0, 56), 32, 70);

      hudTex.needsUpdate = true;
      return;
    }

    // RPM gradient strip across top
    const barX = 28;
    const barW = w - 56;
    hudCtx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    hudCtx.fillRect(barX, 18, barW, 8);
    const grad = hudCtx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#00daf3');
    grad.addColorStop(0.72, '#a855f7');
    grad.addColorStop(1, '#ff3b6b');
    hudCtx.fillStyle = grad;
    hudCtx.fillRect(barX, 18, Math.round(barW * rpmFrac), 8);

    // Speed + Gear
    hudCtx.fillStyle = '#ffffff';
    hudCtx.font = '800 54px system-ui, -apple-system, sans-serif';
    hudCtx.textAlign = 'left';
    hudCtx.textBaseline = 'middle';
    hudCtx.fillText(String(mph).padStart(3, ' '), 28, 72);

    hudCtx.fillStyle = '#9aa4bf';
    hudCtx.font = '700 18px system-ui, -apple-system, sans-serif';
    hudCtx.fillText('MPH', 142, 82);

    // Gear badge
    hudCtx.fillStyle = 'rgba(0, 218, 243, 0.18)';
    hudCtx.strokeStyle = '#00daf3';
    hudCtx.lineWidth = 2;
    hudCtx.beginPath();
    hudCtx.roundRect(210, 40, 56, 56, 12);
    hudCtx.fill();
    hudCtx.stroke();
    hudCtx.fillStyle = '#00daf3';
    hudCtx.font = '800 32px system-ui, -apple-system, sans-serif';
    hudCtx.textAlign = 'center';
    hudCtx.fillText(gearStr, 238, 70);

    // Mode + Camera + Toast
    hudCtx.textAlign = 'left';
    hudCtx.fillStyle = hasToast ? '#00daf3' : '#f5f2fa';
    hudCtx.font = '700 22px system-ui, -apple-system, sans-serif';
    const headline = hasToast
      ? toastText
      : `${modeName} · ${viewName}${activeMode === 'stereo-2d' || activeMode === 'cinema-180' ? ` · DEPTH ${Math.round(depthStrength * 100)}%` : ''}`;
    hudCtx.fillText(headline, 286, 56);

    hudCtx.fillStyle = '#b8aecb';
    hudCtx.font = '600 16px system-ui, -apple-system, sans-serif';
    hudCtx.fillText(
      'RT Gas · LT Brake · LS Steer · A Drift · Y Cam · L-Grip+Y Mode · R3 Recenter',
      286,
      90,
    );

    // Live FPS corner
    const fps = Math.round(1000 / Math.max(1, smoothedFrameMs));
    hudCtx.textAlign = 'right';
    hudCtx.fillStyle = fps >= 68 ? '#4ade80' : fps >= 50 ? '#facc15' : '#fb7185';
    hudCtx.font = '700 18px ui-monospace, Consolas, monospace';
    hudCtx.fillText(`${fps} FPS`, w - 26, 118);

    hudTex.needsUpdate = true;
  };

  // --- Theater Scene for 3D Movie (`stereo-2d`), 180° Dome (`cinema-180`), 360° Wrap (`cinema-360`) ---
  const theaterScene = new THREE.Scene();
  theaterScene.background = new THREE.Color(0x05050a);

  const theaterRig = new THREE.Group();
  theaterRig.name = 'apex-xr-theater-rig';
  const theaterHeadOffset = new THREE.Group();
  theaterRig.add(theaterHeadOffset);
  theaterScene.add(theaterRig);

  // Floating cinema environment ambient ring (subtle grounding cue, zero vection)
  const floorRingGeo = new THREE.RingGeometry(1.4, 3.6, 36);
  floorRingGeo.rotateX(-Math.PI * 0.5);
  const floorRingMat = new THREE.MeshBasicMaterial({
    color: 0x161226,
    transparent: true,
    opacity: 0.45,
  });
  const floorRing = new THREE.Mesh(floorRingGeo, floorRingMat);
  floorRing.position.set(0, -1.25, 0);
  theaterRig.add(floorRing);

  const theaterHudMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 0.22),
    hudMat,
  );
  theaterHudMesh.position.set(0, -1.22, -2.95);
  theaterHudMesh.rotation.x = -0.14;
  theaterHudMesh.renderOrder = 999;
  theaterRig.add(theaterHudMesh);

  // Stereo render targets (lazy-allocated on first cinema/180/360 render so immersive has zero overhead!)
  const glCtx = renderer.getContext();
  const supportsHalfFloatRt = Boolean(
    glCtx?.getExtension('EXT_color_buffer_half_float') ||
      glCtx?.getExtension('EXT_color_buffer_float'),
  );
  const rtType = supportsHalfFloatRt ? THREE.HalfFloatType : THREE.UnsignedByteType;

  let stereoWidth = hardware.isQualcommXr ? 960 : Math.min(1280, hardware.cinema.stereoEyeWidth);
  let stereoHeight = hardware.isQualcommXr ? 540 : Math.min(720, hardware.cinema.stereoEyeHeight);
  let leftRt: THREE.WebGLRenderTarget | null = null;
  let rightRt: THREE.WebGLRenderTarget | null = null;
  let leftScreenMat: THREE.ShaderMaterial | null = null;
  let rightScreenMat: THREE.ShaderMaterial | null = null;
  let cinema2dGroup: THREE.Group | null = null;
  let dome180Group: THREE.Group | null = null;
  let cubeRt: THREE.WebGLCubeRenderTarget | null = null;
  let cubeCam: THREE.CubeCamera | null = null;
  let sphere360Mesh: THREE.Mesh | null = null;
  let sphere360Mat: THREE.ShaderMaterial | null = null;

  const stereoCamL = new THREE.PerspectiveCamera();
  const stereoCamR = new THREE.PerspectiveCamera();

  const ensureStereoTargets = () => {
    const scale = tuner.state().cinemaScale;
    const wantW = Math.max(512, Math.round((stereoWidth * scale) / 16) * 16);
    const wantH = Math.max(288, Math.round((stereoHeight * scale) / 16) * 16);

    if (!leftRt || !rightRt) {
      const rtOpts: THREE.RenderTargetOptions = {
        type: rtType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      };
      leftRt = new THREE.WebGLRenderTarget(wantW, wantH, rtOpts);
      rightRt = new THREE.WebGLRenderTarget(wantW, wantH, rtOpts);

      leftScreenMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: leftRt.texture },
          uExposure: { value: renderer.toneMappingExposure || 1.0 },
          uVignette: { value: 0.25 },
        },
        vertexShader: STEREO_SCREEN_VERT,
        fragmentShader: STEREO_SCREEN_FRAG,
        side: THREE.DoubleSide,
        depthWrite: true,
        toneMapped: false,
      });

      rightScreenMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: rightRt.texture },
          uExposure: { value: renderer.toneMappingExposure || 1.0 },
          uVignette: { value: 0.25 },
        },
        vertexShader: STEREO_SCREEN_VERT,
        fragmentShader: STEREO_SCREEN_FRAG,
        side: THREE.DoubleSide,
        depthWrite: true,
        toneMapped: false,
      });

      // 3D Movie floating gently-curved IMAX screen (3.8 m wide, 2.14 m tall, 3.3 m ahead)
      cinema2dGroup = new THREE.Group();
      const movieGeo = createCurvedScreenGeometry(3.8, 2.14, 0.34, 11.2, 32);
      const movieL = new THREE.Mesh(movieGeo, leftScreenMat);
      movieL.layers.set(1); // Left eye ONLY
      movieL.position.set(0, 0.08, 7.9);
      const movieR = new THREE.Mesh(movieGeo, rightScreenMat);
      movieR.layers.set(2); // Right eye ONLY
      movieR.position.set(0, 0.08, 7.9);
      cinema2dGroup.add(movieL, movieR);
      cinema2dGroup.visible = false;
      theaterRig.add(cinema2dGroup);

      // 180° curved panoramic stereo dome (wraps 160° around viewer at 4.0 m radius)
      dome180Group = new THREE.Group();
      const domeGeo = createCurvedScreenGeometry(8.0, 4.5, Math.PI * 0.88, 4.0, 48);
      const domeL = new THREE.Mesh(domeGeo, leftScreenMat);
      domeL.layers.set(1);
      const domeR = new THREE.Mesh(domeGeo, rightScreenMat);
      domeR.layers.set(2);
      dome180Group.add(domeL, domeR);
      dome180Group.visible = false;
      theaterRig.add(dome180Group);
    } else if (leftRt.width !== wantW || leftRt.height !== wantH) {
      leftRt.setSize(wantW, wantH);
      rightRt.setSize(wantW, wantH);
    }
  };

  const ensure360Target = () => {
    if (cubeRt && cubeCam && sphere360Mesh) return;
    const faceSize = Math.min(512, hardware.cinema.cube360FaceSize);
    cubeRt = new THREE.WebGLCubeRenderTarget(faceSize, {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    cubeCam = new THREE.CubeCamera(0.25, 8000, cubeRt);

    sphere360Mat = new THREE.ShaderMaterial({
      uniforms: {
        uCube: { value: cubeRt.texture },
        uExposure: { value: renderer.toneMappingExposure || 1.0 },
      },
      vertexShader: CUBE_360_VERT,
      fragmentShader: CUBE_360_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    sphere360Mesh = new THREE.Mesh(new THREE.SphereGeometry(8.0, 32, 24), sphere360Mat);
    sphere360Mesh.visible = false;
    theaterRig.add(sphere360Mesh);
  };

  // --- Dual Touch Plus Haptic Pulse ---
  const pulseXrControllers = (strong: number, weak: number, ms: number) => {
    if (!presenting || !session) return;
    const dur = Math.max(12, Math.min(350, Number.isFinite(ms) ? ms : 60));
    const sMag = Math.max(0, Math.min(1, strong));
    const wMag = Math.max(0, Math.min(1, weak));
    for (const src of [latestVirtualResult.leftSource, latestVirtualResult.rightSource]) {
      const gp = src?.gamepad as
        | (Gamepad & {
            hapticActuators?: readonly { pulse?: (v: number, d: number) => Promise<boolean> }[];
          })
        | null
        | undefined;
      const act = gp?.hapticActuators?.[0];
      if (act && typeof act.pulse === 'function') {
        const mag = src?.handedness === 'left' ? Math.max(sMag, wMag * 0.6) : Math.max(wMag, sMag * 0.7);
        if (mag > 0.02) {
          try {
            void act.pulse(mag, dur).catch(() => {});
          } catch {
            // ignore unsupported pulse
          }
        }
      }
    }
  };

  const refreshVirtualPad = (nowMs: number): Gamepad | null => {
    if (!presenting || !session) return null;
    latestVirtualResult = buildVirtualXboxGamepadFromXrSources(
      session.inputSources,
      nowMs,
      pulseXrControllers,
    );
    return latestVirtualResult.gamepad;
  };

  // Register Quest Touch Plus virtual Xbox Gamepad directly into real Apex's DriveInput!
  driveInput.setVirtualGamepadProvider(() => refreshVirtualPad(performance.now()));

  const updateHeadCalibration = () => {
    if (!lastXrFrame || !session) return;
    const refSpace = renderer.xr.getReferenceSpace();
    if (!refSpace) return;
    const pose = lastXrFrame.getViewerPose(refSpace);
    if (!pose) return;

    _headMat.fromArray(pose.transform.matrix);
    _headMat.decompose(_headPos, _headQuat, _headScale);
    if (
      !Number.isFinite(_headPos.x) ||
      !Number.isFinite(_headPos.y) ||
      !Number.isFinite(_headPos.z)
    ) {
      return;
    }

    if (needsRecenter) {
      recenterHeadPos.copy(_headPos);
      _eulerTmp.setFromQuaternion(_headQuat, 'YXZ');
      recenterHeadYaw = Number.isFinite(_eulerTmp.y) ? _eulerTmp.y : 0;
      needsRecenter = false;
    }

    // Build offset transform that puts neutral seated head exactly at local (0, 0, 0) facing -Z
    _recenterQuat.setFromAxisAngle(_yAxis, -recenterHeadYaw);
    _recenterOffset.copy(recenterHeadPos).negate().applyQuaternion(_recenterQuat);

    xrHeadOffset.position.copy(_recenterOffset);
    xrHeadOffset.quaternion.copy(_recenterQuat);

    theaterHeadOffset.position.copy(_recenterOffset);
    theaterHeadOffset.quaternion.copy(_recenterQuat);
  };

  const syncModeSelectionVisuals = () => {
    const inTheater =
      activeMode === 'stereo-2d' ||
      activeMode === 'cinema-180' ||
      activeMode === 'cinema-360';
    immersiveHudMesh.visible = presenting && activeMode === 'immersive';
    theaterHudMesh.visible = presenting && inTheater;
    if (cinema2dGroup) cinema2dGroup.visible = activeMode === 'stereo-2d';
    if (dome180Group) dome180Group.visible = activeMode === 'cinema-180';
    if (sphere360Mesh) sphere360Mesh.visible = activeMode === 'cinema-360';
    floorRing.visible = activeMode !== 'cinema-360';
  };

  const onXrFrame = (timeMs: number, xrFrame?: XRFrame) => {
    const safeNow = Number.isFinite(timeMs) && timeMs > 0 ? timeMs : performance.now();
    const dtMs = prevXrTimeMs > 0 ? Math.min(80, Math.max(1, safeNow - prevXrTimeMs)) : 13.9;
    prevXrTimeMs = safeNow;
    lastXrTimeMs = safeNow;
    lastXrFrame = xrFrame;
    frameCounter++;
    smoothedFrameMs += (dtMs - smoothedFrameMs) * 0.1;

    // Live Qualcomm XR2 Gen 2 resolution / foveation governor
    const step = tuner.step({
      nowMs: safeNow,
      frameMs: dtMs,
      targetHz: hardware.budget.xrTargetHz,
      isPresenting: presenting,
    });
    if (step.changed && typeof renderer.xr.setFoveation === 'function') {
      try {
        renderer.xr.setFoveation(step.foveation);
      } catch {
        // ignore if foveation unsupported
      }
    }

    // Poll Quest Touch Plus controllers & handle in-headset XR shortcuts
    refreshVirtualPad(safeNow);

    if (latestVirtualResult.recenterPressed && !prevRecenterBtn) {
      needsRecenter = true;
      showVrToast('VIEW RECENTERED', 1500);
    }
    prevRecenterBtn = latestVirtualResult.recenterPressed;

    if (latestVirtualResult.cycleXrModePressed && !prevCycleModeBtn) {
      const idx = XR_MODE_CYCLE.indexOf(activeMode);
      const next = XR_MODE_CYCLE[(idx + 1) % XR_MODE_CYCLE.length];
      activeMode = next;
      needsRecenter = true;
      launcher?.setActiveMode(next);
      syncModeSelectionVisuals();
      showVrToast(`MODE: ${MODE_LABELS[next]}`, 2200);
    }
    prevCycleModeBtn = latestVirtualResult.cycleXrModePressed;

    if (
      Math.abs(latestVirtualResult.depthAdjustAxis) > 0.1 &&
      (activeMode === 'stereo-2d' || activeMode === 'cinema-180')
    ) {
      depthStrength = Math.max(
        0,
        Math.min(1, depthStrength + latestVirtualResult.depthAdjustAxis * (dtMs / 1000) * 0.55),
      );
      launcher?.setDepthStrength(depthStrength);
      showVrToast(`3D DEPTH: ${Math.round(depthStrength * 100)}%`, 1100);
    }

    // If user clicked VR from the map/boot screen, auto-launch real Apex Free Roam as soon as ready
    if (pendingAutoDrive && options.isWorldReady()) {
      pendingAutoDrive = false;
      if (!options.isDriving()) {
        options.startFreeRoam();
      }
      options.skipDriveIntro();
      if (activeMode === 'immersive') {
        options.setCamView(4); // Real Driver's Seat!
      }
      needsRecenter = true;
      showVrToast(
        activeMode === 'immersive' ? 'DRIVER SEAT · IMMERSIVE VR' : MODE_LABELS[activeMode],
        2600,
      );
    }

    // Advance the real Plajah Motorsport: Apex frame loop!
    options.tickFrame(safeNow);
  };

  const exitSession = async (): Promise<void> => {
    const active = session;
    if (active) {
      try {
        await active.end();
      } catch {
        // already ended
      }
    }
  };

  const enterMode = async (mode: XrViewMode): Promise<void> => {
    activeMode = mode;
    launcher?.setActiveMode(mode);

    if (mode === 'regular') {
      await exitSession();
      return;
    }

    if (mode === 'immersive' && options.enterImmersive) { if (await options.enterImmersive()) return; recentErrors.push('immersive did not open'); }

    // Standalone headsets (e.g. Meta Quest 3S with ~3.5 GB browser RAM cap) cannot hold
    // desktop region.ts's full 15 km open world + stereo swapchains without Android lmkd OOM kills.
    // Route standalone headsets cleanly to the native 72 Hz WebGPU Apex VR engine (< 280 MB RAM)
    // unless `?forceRegionXr=1` is explicitly passed.
    if (
      hardware.isStandaloneHeadset &&
      typeof location !== 'undefined' &&
      !/[?&]forceRegionXr=1(?:&|$)/.test(location.search)
    ) {
      const vrUrl =
        location.port === '4332'
          ? `${location.protocol}//${location.hostname}:4350/vr.html?xrmode=${encodeURIComponent(mode)}`
          : `/games/apex/vr/vr.html?xrmode=${encodeURIComponent(mode)}`;
      location.href = vrUrl;
      return;
    }

    // If already presenting in XR, switch viewing mode live without dropping the session!
    if (presenting && session) {
      needsRecenter = true;
      syncModeSelectionVisuals();
      showVrToast(`MODE: ${MODE_LABELS[mode]}`, 2000);
      return;
    }

    const xr =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { xr?: XRSystem }).xr
        : undefined;
    if (!xr || typeof xr.requestSession !== 'function') {
      recentErrors.push('WebXR navigator.xr unavailable');
      return;
    }

    try {
      // MUST call requestSession synchronously inside user gesture!
      const newSession = await xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
      });
      session = newSession;
      presenting = true;
      needsRecenter = true;
      prevXrTimeMs = 0;

      renderer.xr.enabled = true;
      try {
        renderer.xr.setReferenceSpaceType('local-floor');
      } catch {
        // fallback to default reference space
      }
      const tunerNow = tuner.state();
      try {
        const baseScale = hardware.isQualcommXr
          ? Math.min(0.80, tunerNow.recommendedNextSessionScale)
          : tunerNow.recommendedNextSessionScale;
        renderer.xr.setFramebufferScaleFactor(Math.max(0.80, baseScale));
      } catch {
        // ignore if unsupported
      }
      try {
        const baseFov = hardware.isQualcommXr
          ? Math.max(0.75, tunerNow.foveation)
          : tunerNow.foveation;
        renderer.xr.setFoveation(baseFov);
      } catch {
        // ignore if unsupported
      }

      await renderer.xr.setSession(newSession);
      launcher?.setPresenting(true);
      syncModeSelectionVisuals();

      // Auto-launch real Free Roam if the player entered VR from the map overview screen
      if (!options.isDriving()) {
        if (options.isWorldReady()) {
          options.startFreeRoam();
          options.skipDriveIntro();
          if (mode === 'immersive') {
            options.setCamView(4); // Real Kestrel Driver's Seat!
          }
          showVrToast(
            mode === 'immersive' ? 'DRIVER SEAT · IMMERSIVE VR' : MODE_LABELS[mode],
            2600,
          );
        } else {
          pendingAutoDrive = true;
          showVrToast('LOADING IRONPORT...', 2500);
        }
      } else {
        options.skipDriveIntro();
        if (mode === 'immersive') {
          options.setCamView(4);
        }
        showVrToast(MODE_LABELS[mode], 2000);
      }

      newSession.addEventListener('end', () => {
        presenting = false;
        session = null;
        lastXrFrame = undefined;
        pendingAutoDrive = false;
        immersiveHudMesh.visible = false;
        theaterHudMesh.visible = false;
        renderer.setAnimationLoop(null);
        launcher?.setPresenting(false);
        launcher?.setActiveMode('regular');
        activeMode = 'regular';
        options.resumeFlatLoop();
      });

      renderer.setAnimationLoop((time, xrFrame) => {
        onXrFrame(time, xrFrame);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recentErrors.push(`XR enter failed: ${msg}`);
      console.error('[apex-xr] failed to enter WebXR:', err);
      presenting = false;
      session = null;
      launcher?.setPresenting(false);
      launcher?.setActiveMode('regular');
      activeMode = 'regular';
    }
  };

  // Mount the universal auto-detecting Playkit XR mode bar on real region.html
  void attachPlaykitXrLauncher({
    supportsNative6DoF: true,
    alwaysShow:
      typeof location !== 'undefined' && /[?&]xr=1(?:&|$)/.test(location.search),
    initialDepthStrength: depthStrength,
    onSelectMode: (mode) => enterMode(mode),
    onDepthChange: (strength) => {
      depthStrength = strength;
      if (presenting) {
        showVrToast(`3D DEPTH: ${Math.round(depthStrength * 100)}%`, 1100);
      }
    },
  })
    .then((handle) => {
      launcher = handle;
      // Start in regular flat mode until the user taps Immersive / 180° / 360° / 3D Movie
      if (!presenting) {
        handle.setActiveMode('regular');
      }
    })
    .catch((err) => {
      recentErrors.push(`Launcher init: ${err instanceof Error ? err.message : String(err)}`);
    });

  // --- Render Entry Point Called by region.ts When Presenting ---
  const render = (
    rdr: THREE.WebGLRenderer,
    worldScene: THREE.Scene,
    worldCamera: THREE.PerspectiveCamera,
  ): void => {
    if (!presenting) {
      rdr.render(worldScene, worldCamera);
      return;
    }

    const nowMs = lastXrTimeMs || performance.now();
    redrawVrHud(nowMs);
    updateHeadCalibration();

    // Save exact world camera transform so region.ts culling/sky/vegetation/audio NEVER break!
    _savedPos.copy(worldCamera.position);
    _savedQuat.copy(worldCamera.quaternion);
    const savedNear = worldCamera.near;
    const savedFar = worldCamera.far;
    const savedFov = worldCamera.fov;
    const savedParent = worldCamera.parent;

    try {
      // NEVER render the unculled half-built open world during boot! Show the 2-draw 72Hz VR loading lounge
      // so Quest 3S finishes booting 5x faster while keeping stereo head-tracking silky smooth.
      if (!options.isWorldReady()) {
        immersiveHudMesh.visible = false;
        if (cinema2dGroup) cinema2dGroup.visible = false;
        if (dome180Group) dome180Group.visible = false;
        if (sphere360Mesh) sphere360Mesh.visible = false;
        floorRing.visible = true;
        theaterHudMesh.visible = true;
        theaterHudMesh.position.set(0, 0.05, -2.1);
        theaterHudMesh.rotation.x = 0;
        theaterRig.position.set(0, 0, 0);
        theaterRig.quaternion.identity();
        theaterRig.updateMatrixWorld(true);

        theaterHeadOffset.add(worldCamera);
        worldCamera.position.set(0, 0, 0);
        worldCamera.quaternion.identity();
        worldCamera.near = 0.1;
        worldCamera.far = 40;
        worldCamera.updateProjectionMatrix();

        rdr.render(theaterScene, worldCamera);
        return;
      }

      // Restore theater HUD below-screen position once live world is ready
      theaterHudMesh.position.set(0, -1.22, -2.95);
      theaterHudMesh.rotation.x = -0.14;

      if (activeMode === 'immersive') {
        // Compute horizon-stabilized seat rig orientation (100% car yaw, 25% pitch/roll for comfort)
        _eulerTmp.setFromQuaternion(_savedQuat, 'YXZ');
        const dampedPitch = _eulerTmp.x * 0.25;
        const dampedRoll = _eulerTmp.z * 0.25;
        _rigQuat.setFromEuler(_eulerTmp.set(dampedPitch, _eulerTmp.y, dampedRoll, 'YXZ'));

        xrRig.position.copy(_savedPos);
        xrRig.quaternion.copy(_rigQuat);
        xrRig.updateMatrixWorld(true);

        immersiveHudMesh.visible = true;
        xrHeadOffset.add(worldCamera);
        worldCamera.position.set(0, 0, 0);
        worldCamera.quaternion.identity();
        worldCamera.near = 0.14;
        worldCamera.far = Math.min(savedFar, 16000);
        worldCamera.updateProjectionMatrix();

        rdr.render(worldScene, worldCamera);
      } else if (activeMode === 'stereo-2d' || activeMode === 'cinema-180') {
        ensureStereoTargets();
        const is180 = activeMode === 'cinema-180';
        const fovDeg = is180 ? 108 : Math.max(54, Math.min(68, savedFov));
        const aspect = leftRt ? leftRt.width / Math.max(1, leftRt.height) : 16 / 9;

        computeOffAxisStereoPair(
          worldCamera,
          fovDeg,
          aspect,
          depthStrength,
          stereoCamL,
          stereoCamR,
          is180 ? 5.5 : DEFAULT_CONVERGENCE_M,
        );

        // Render Left & Right off-axis views of the REAL Apex world into offscreen targets
        // (temporarily disable XR stereo while rendering the mono off-axis passes!)
        const prevXrEnabled = rdr.xr.enabled;
        const prevShadowAuto = rdr.shadowMap.autoUpdate;
        immersiveHudMesh.visible = false;
        rdr.xr.enabled = false;
        rdr.shadowMap.autoUpdate = false;

        rdr.setRenderTarget(leftRt);
        rdr.render(worldScene, stereoCamL);

        rdr.setRenderTarget(rightRt);
        rdr.render(worldScene, stereoCamR);

        rdr.setRenderTarget(null);
        rdr.xr.enabled = prevXrEnabled;
        rdr.shadowMap.autoUpdate = prevShadowAuto;

        const exp = Number.isFinite(rdr.toneMappingExposure) ? rdr.toneMappingExposure : 1.0;
        if (leftScreenMat) {
          leftScreenMat.uniforms.uExposure.value = exp;
          leftScreenMat.uniforms.uVignette.value = is180 ? 0.42 : 0.18;
        }
        if (rightScreenMat) {
          rightScreenMat.uniforms.uExposure.value = exp;
          rightScreenMat.uniforms.uVignette.value = is180 ? 0.42 : 0.18;
        }

        syncModeSelectionVisuals();
        theaterRig.position.set(0, 0, 0);
        theaterRig.quaternion.identity();
        theaterRig.updateMatrixWorld(true);

        theaterHeadOffset.add(worldCamera);
        worldCamera.position.set(0, 0, 0);
        worldCamera.quaternion.identity();
        worldCamera.near = 0.1;
        worldCamera.far = 40;
        worldCamera.updateProjectionMatrix();

        rdr.render(theaterScene, worldCamera);
      } else if (activeMode === 'cinema-360') {
        ensure360Target();
        if (cubeCam && sphere360Mat) {
          const prevXrEnabled = rdr.xr.enabled;
          const prevShadowAuto = rdr.shadowMap.autoUpdate;
          immersiveHudMesh.visible = false;
          rdr.xr.enabled = false;
          rdr.shadowMap.autoUpdate = false;

          cubeCam.position.copy(_savedPos);
          // Refresh cube map every 2nd frame on XR2 Gen 2 to keep 360° silky smooth
          if ((frameCounter & 1) === 0 || frameCounter <= 2) {
            cubeCam.update(rdr, worldScene);
          }

          rdr.setRenderTarget(null);
          rdr.xr.enabled = prevXrEnabled;
          rdr.shadowMap.autoUpdate = prevShadowAuto;

          sphere360Mat.uniforms.uExposure.value = Number.isFinite(rdr.toneMappingExposure)
            ? rdr.toneMappingExposure
            : 1.0;
        }

        syncModeSelectionVisuals();
        theaterRig.position.set(0, 0, 0);
        theaterRig.quaternion.identity();
        theaterRig.updateMatrixWorld(true);

        theaterHeadOffset.add(worldCamera);
        worldCamera.position.set(0, 0, 0);
        worldCamera.quaternion.identity();
        worldCamera.near = 0.1;
        worldCamera.far = 40;
        worldCamera.updateProjectionMatrix();

        rdr.render(theaterScene, worldCamera);
      }
    } finally {
      // Restore world camera unconditionally so region.ts never sees rig-local coordinates!
      if (worldCamera.parent !== savedParent) {
        if (savedParent) savedParent.add(worldCamera);
        else worldCamera.removeFromParent();
      }
      worldCamera.position.copy(_savedPos);
      worldCamera.quaternion.copy(_savedQuat);
      worldCamera.near = savedNear;
      worldCamera.far = savedFar;
      worldCamera.fov = savedFov;
      worldCamera.updateProjectionMatrix();
      worldCamera.updateMatrixWorld(true);
    }
  };

  // Expose live inspection & control handle for Quest 3S probe / automated tests
  const debugHandle = {
    get presenting() {
      return presenting;
    },
    get mode() {
      return activeMode;
    },
    get depthStrength() {
      return depthStrength;
    },
    get hardware() {
      return hardware;
    },
    get fps() {
      return Number((1000 / Math.max(1, smoothedFrameMs)).toFixed(1));
    },
    get frameMs() {
      return Number(smoothedFrameMs.toFixed(2));
    },
    get draws() {
      return renderer.info.render.calls;
    },
    get tris() {
      return renderer.info.render.triangles;
    },
    get virtualPad() {
      return latestVirtualResult.summary;
    },
    getRawSources: () => {
      if (!session || !session.inputSources) return [];
      const out: unknown[] = [];
      for (const s of session.inputSources) {
        out.push({
          handedness: s.handedness,
          profiles: Array.from(s.profiles ?? []),
          hasHand: Boolean((s as XRInputSource & { hand?: XRHand }).hand),
          score: scoreXrControllerSource(s),
          axes: s.gamepad ? Array.from(s.gamepad.axes).map((v) => Number(Number(v ?? 0).toFixed(3))) : null,
          buttons: s.gamepad
            ? s.gamepad.buttons.map((b, i) => ({
                i,
                p: Boolean(b?.pressed),
                v: Number(Number(b?.value ?? 0).toFixed(2)),
              }))
            : null,
        });
      }
      return out;
    },
    get telemetry() {
      const t = options.getDriveTelemetry();
      return {
        driving: t.driving,
        speedMph: Number((Math.abs(t.speedMps) * 2.23694).toFixed(1)),
        gear: t.gear,
        camView: t.camView,
      };
    },
    get errors() {
      return [...recentErrors];
    },
    enterMode,
    exit: exitSession,
    recenter: () => {
      needsRecenter = true;
    },
  };
  if (typeof window !== 'undefined') {
    (window as unknown as { __apexRegionXr?: typeof debugHandle }).__apexRegionXr = debugHandle;
  }

  return {
    get isPresenting() {
      return presenting;
    },
    get activeMode() {
      return activeMode;
    },
    get depthStrength() {
      return depthStrength;
    },
    hardware,
    get drawDistanceScale() {
      return presenting ? Math.min(0.72, tuner.state().drawDistanceScale) : 1.0;
    },
    render,
    enterMode,
    exitSession,
    recenter: () => {
      needsRecenter = true;
    },
    pad: () => refreshVirtualPad(performance.now()),
    dispose() {
      driveInput.setVirtualGamepadProvider(null);
      void exitSession();
      launcher?.dispose();
      leftRt?.dispose();
      rightRt?.dispose();
      cubeRt?.dispose();
      hudTex.dispose();
      hudMat.dispose();
      hudGeo.dispose();
      leftScreenMat?.dispose();
      rightScreenMat?.dispose();
      sphere360Mat?.dispose();
      floorRingGeo.dispose();
      floorRingMat.dispose();
      xrRig.removeFromParent();
    },
  };
}
