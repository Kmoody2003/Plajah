import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { Group } from 'three/webgpu';

export type XrHandSide = 'left' | 'right';
export type XrHandSourceMode = 'none' | 'controller' | 'hand';
export type XrActiveDevice = 'controllers' | 'hands' | 'gamepad' | 'desktop';

export interface XrHandInputState {
  side: XrHandSide;
  active: boolean;
  mode: XrHandSourceMode;
  /** World-space pointer ray origin. */
  aimOrigin: Vector3;
  /** World-space unit pointer ray direction. */
  aimDirection: Vector3;
  /** World-space palm / grip position (for grabbing steering wheel or props). */
  gripPosition: Vector3;
  /** World-space grip orientation. */
  gripQuaternion: Quaternion;
  /** World-space index fingertip position (for direct touch poke on UI/dash). */
  indexTipPosition: Vector3;
  /** World-space thumb tip position. */
  thumbTipPosition: Vector3;
  /** True when joint poses are fresh this frame. */
  hasTipPose: boolean;
  /** Continuous pinch strength in [0, 1]. */
  pinchStrength: number;
  /** Hysteresis-stabilized pinch boolean (no flicker). */
  pinchActive: boolean;
  /** Rising edge of pinch this frame. */
  pinchJustPressed: boolean;
  /** Falling edge of pinch this frame. */
  pinchJustReleased: boolean;
  /** Hysteresis-stabilized grab / fist / grip squeeze boolean. */
  grabActive: boolean;
  /** Rising edge of grab this frame. */
  grabJustPressed: boolean;
  /** Falling edge of grab this frame. */
  grabJustReleased: boolean;
  /** Analog trigger [0, 1] (or pinchStrength when hands-only). */
  trigger: number;
  /** Analog grip squeeze [0, 1] (or grab strength when hands-only). */
  squeeze: number;
  /** Thumbstick X [-1, 1] (right positive). */
  stickX: number;
  /** Thumbstick Y [-1, 1] (forward/up positive). */
  stickY: number;
  /** Primary button (A on right / X on left). */
  buttonPrimary: boolean;
  buttonPrimaryJustPressed: boolean;
  /** Secondary button (B on right / Y on left). */
  buttonSecondary: boolean;
  buttonSecondaryJustPressed: boolean;
  /** Thumbstick click. */
  stickPressed: boolean;
  /** Raw WebXR input source (for haptics). */
  inputSource: XRInputSource | null;
  /** Seconds since this hand was last tracked (0 while tracked). */
  trackingLostSec: number;
}

export interface XrGamepadState {
  connected: boolean;
  leftStickX: number;
  leftStickY: number;
  rightStickX: number;
  rightStickY: number;
  rt: number;
  lt: number;
  a: boolean;
  aJustPressed: boolean;
  b: boolean;
  bJustPressed: boolean;
  x: boolean;
  y: boolean;
  start: boolean;
  startJustPressed: boolean;
  dpadX: number;
  dpadY: number;
  dpadJustPressedX: number;
  dpadJustPressedY: number;
}

export interface XrDesktopInputState {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  recenterPressed: boolean;
  menuJustPressed: boolean;
}

export interface XrInputFrame {
  activeDevice: XrActiveDevice;
  left: XrHandInputState;
  right: XrHandInputState;
  gamepad: XrGamepadState;
  desktop: XrDesktopInputState;
  /** True when user held recenter input (stick click or dual pinch or R key) for >= 1.0 s. */
  recenterTriggered: boolean;
  /** Progress [0, 1] of the 1-second recenter hold. */
  recenterHoldProgress: number;
}

/**
 * Pure two-threshold hysteresis helper so pinch / grab states never flicker near the boundary.
 * When `engageBelow` is true (distance in metres), engages at <= onThreshold and releases at >= offThreshold.
 * When `engageBelow` is false (strength in [0,1]), engages at >= onThreshold and releases at <= offThreshold.
 */
export function updateHysteresis(
  wasActive: boolean,
  value: number,
  onThreshold: number,
  offThreshold: number,
  engageBelow = false,
): boolean {
  if (!Number.isFinite(value)) return false;
  if (engageBelow) {
    return wasActive ? value < offThreshold : value <= onThreshold;
  }
  return wasActive ? value > offThreshold : value >= onThreshold;
}

/**
 * Maps thumb-to-index tip distance (metres) to normalized pinch strength in [0, 1].
 */
export function computePinchStrength(
  distanceMetres: number,
  closeM = 0.014,
  openM = 0.062,
): number {
  if (!Number.isFinite(distanceMetres)) return 0;
  const t = (openM - distanceMetres) / Math.max(1e-4, openM - closeM);
  return Math.max(0, Math.min(1, t));
}

/**
 * Picks the currently active input device class based on live hardware signals.
 * Allows instant mid-session switching between controllers, hands, gamepad, and desktop.
 */
export function resolveActiveDevice(signals: {
  leftMode: XrHandSourceMode;
  rightMode: XrHandSourceMode;
  gamepadActive: boolean;
  previous: XrActiveDevice;
}): XrActiveDevice {
  const hasController =
    signals.leftMode === 'controller' || signals.rightMode === 'controller';
  const hasHand = signals.leftMode === 'hand' || signals.rightMode === 'hand';
  if (hasController) return 'controllers';
  if (hasHand) return 'hands';
  if (signals.gamepadActive) return 'gamepad';
  return signals.previous === 'gamepad' ? 'desktop' : signals.previous;
}

function createEmptyHand(side: XrHandSide): XrHandInputState {
  return {
    side,
    active: false,
    mode: 'none',
    aimOrigin: new Vector3(),
    aimDirection: new Vector3(0, 0, -1),
    gripPosition: new Vector3(),
    gripQuaternion: new Quaternion(),
    indexTipPosition: new Vector3(),
    thumbTipPosition: new Vector3(),
    hasTipPose: false,
    pinchStrength: 0,
    pinchActive: false,
    pinchJustPressed: false,
    pinchJustReleased: false,
    grabActive: false,
    grabJustPressed: false,
    grabJustReleased: false,
    trigger: 0,
    squeeze: 0,
    stickX: 0,
    stickY: 0,
    buttonPrimary: false,
    buttonPrimaryJustPressed: false,
    buttonSecondary: false,
    buttonSecondaryJustPressed: false,
    stickPressed: false,
    inputSource: null,
    trackingLostSec: 999,
  };
}

function createEmptyGamepad(): XrGamepadState {
  return {
    connected: false,
    leftStickX: 0,
    leftStickY: 0,
    rightStickX: 0,
    rightStickY: 0,
    rt: 0,
    lt: 0,
    a: false,
    aJustPressed: false,
    b: false,
    bJustPressed: false,
    x: false,
    y: false,
    start: false,
    startJustPressed: false,
    dpadX: 0,
    dpadY: 0,
    dpadJustPressedX: 0,
    dpadJustPressedY: 0,
  };
}

/**
 * Scores an `XRInputSource` so physical motion controllers (Touch Plus / OpenXR)
 * ALWAYS win over optical hand-tracking sources (`generic-hand-select-grasp`),
 * even on Meta Quest Browser 158+ multimodal sessions where optical hands expose a
 * minimal 1-2 button `gamepad` (`axes: []`) and may appear BEFORE the controllers
 * in `session.inputSources`!
 */
export function scoreXrInputSource(src: XRInputSource | null | undefined): number {
  if (!src) return -1;
  const gp = src.gamepad;
  const axesLen = gp?.axes?.length ?? 0;
  const btnsLen = gp?.buttons?.length ?? 0;
  const hasHand = Boolean((src as XRInputSource & { hand?: XRHand }).hand);
  const profiles = Array.isArray(src.profiles) ? src.profiles : [];
  const isGenericHandProfile =
    profiles.length > 0 && profiles.every((p) => p.includes('hand'));

  // Physical Touch Plus / OpenXR controller (has thumbstick/touchpad axes and >= 3 buttons)
  if (gp && axesLen >= 2 && btnsLen >= 4) {
    return hasHand ? 92 : 100;
  }
  if (gp && axesLen >= 2) {
    return hasHand ? 82 : 88;
  }
  if (gp && !hasHand && !isGenericHandProfile && btnsLen >= 3) {
    return 76;
  }
  if (gp && !hasHand && !isGenericHandProfile && btnsLen >= 1) {
    return 60;
  }
  // Pure optical hand tracking (may still have a 1-2 button pinch/grasp gamepad with 0 axes)
  if (hasHand || isGenericHandProfile) {
    return 25;
  }
  return gp ? 40 : 10;
}

export function isPhysicalControllerSource(
  src: XRInputSource | null | undefined,
): boolean {
  return scoreXrInputSource(src) >= 55;
}

function readAnalogButton(
  btns: readonly GamepadButton[],
  idx: number,
): number {
  const b = btns[idx];
  if (!b) return 0;
  const v = typeof b.value === 'number' && Number.isFinite(b.value) ? b.value : 0;
  return Math.max(0, Math.min(1, Math.max(v, b.pressed ? 1 : 0)));
}

function readDigitalButton(
  btns: readonly GamepadButton[],
  idx: number,
): boolean {
  const b = btns[idx];
  if (!b) return false;
  return Boolean(b.pressed || (typeof b.value === 'number' && b.value > 0.55));
}

function readBestStickAxes(axes: readonly number[]): { x: number; y: number } {
  const primaryX = axes.length >= 4 ? (axes[2] ?? 0) : (axes[0] ?? 0);
  const primaryY = axes.length >= 4 ? (axes[3] ?? 0) : (axes[1] ?? 0);
  if (axes.length >= 4) {
    const altX = axes[0] ?? 0;
    const altY = axes[1] ?? 0;
    if (Math.hypot(altX, altY) > Math.hypot(primaryX, primaryY) + 0.05) {
      return { x: altX, y: altY };
    }
  }
  return { x: primaryX, y: primaryY };
}

function deadzone(val: number, dz = 0.12): number {
  if (!Number.isFinite(val)) return 0;
  const a = Math.abs(val);
  if (a <= dz) return 0;
  return Math.sign(val) * ((a - dz) / (1 - dz));
}

export interface XrInputController {
  readonly state: XrInputFrame;
  update: (
    dtSec: number,
    frame: XRFrame | undefined,
    referenceSpace: XRReferenceSpace | null,
    rigOffsetWorldMatrix: Matrix4,
    session: XRSession | null,
  ) => XrInputFrame;
  dispose: () => void;
}

const _matPose = new Matrix4();
const _matWorld = new Matrix4();
const _posTmp = new Vector3();
const _quatTmp = new Quaternion();
const _scaleTmp = new Vector3();
const _dirTmp = new Vector3();
const _wristPos = new Vector3();
const _middleTipPos = new Vector3();

/**
 * Unified WebXR + Gamepad + Desktop input reader.
 * Works identically on Meta Quest 3S (controllers + hands), Android XR (hands-only),
 * Bluetooth gamepads, and desktop keyboard preview.
 */
export function createXrInputController(
  _rigGroup?: Group,
): XrInputController {
  const state: XrInputFrame = {
    activeDevice: 'desktop',
    left: createEmptyHand('left'),
    right: createEmptyHand('right'),
    gamepad: createEmptyGamepad(),
    desktop: {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      recenterPressed: false,
      menuJustPressed: false,
    },
    recenterTriggered: false,
    recenterHoldProgress: 0,
  };

  // Keyboard tracking for desktop testing / fallback
  const keys = new Set<string>();
  let menuKeyQueued = false;
  let recenterHoldSec = 0;
  let recenterFiredThisHold = false;

  const onKeyDown = (ev: KeyboardEvent) => {
    const code = ev.code;
    if (!keys.has(code)) {
      if (code === 'Escape' || code === 'KeyM') {
        menuKeyQueued = true;
      }
    }
    keys.add(code);
  };
  const onKeyUp = (ev: KeyboardEvent) => {
    keys.delete(ev.code);
  };
  const onBlur = () => {
    keys.clear();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  }

  let prevGpA = false;
  let prevGpB = false;
  let prevGpStart = false;
  let prevDpadX = 0;
  let prevDpadY = 0;

  const updateHandFromSource = (
    hand: XrHandInputState,
    src: XRInputSource | null,
    dtSec: number,
    frame: XRFrame | undefined,
    refSpace: XRReferenceSpace | null,
    rigMatrix: Matrix4,
  ) => {
    const prevPinch = hand.pinchActive;
    const prevGrab = hand.grabActive;
    const prevPrimary = hand.buttonPrimary;
    const prevSecondary = hand.buttonSecondary;

    hand.pinchJustPressed = false;
    hand.pinchJustReleased = false;
    hand.grabJustPressed = false;
    hand.grabJustReleased = false;
    hand.buttonPrimaryJustPressed = false;
    hand.buttonSecondaryJustPressed = false;
    hand.inputSource = src;

    if (!src) {
      hand.active = false;
      hand.mode = 'none';
      hand.hasTipPose = false;
      hand.trackingLostSec = Math.min(999, hand.trackingLostSec + dtSec);
      if (hand.trackingLostSec > 0.3) {
        hand.pinchStrength = 0;
        hand.pinchActive = false;
        hand.grabActive = false;
        hand.trigger = 0;
        hand.squeeze = 0;
        hand.stickX = 0;
        hand.stickY = 0;
        hand.buttonPrimary = false;
        hand.buttonSecondary = false;
        hand.stickPressed = false;
      }
      return;
    }

    const xrHand = (src as XRInputSource & { hand?: XRHand }).hand;
    const isController = isPhysicalControllerSource(src);
    const isHandOnly = !isController && Boolean(xrHand);
    hand.mode = isHandOnly ? 'hand' : 'controller';
    hand.active = true;
    hand.trackingLostSec = 0;

    // 1. Target ray & grip poses -> world space (guarded so missing frame/refSpace NEVER blocks gamepad reading!)
    let rayPose: XRPose | null | undefined = null;
    if (frame && refSpace) {
      try {
        if (src.targetRaySpace) {
          rayPose = frame.getPose(src.targetRaySpace, refSpace);
        }
      } catch {
        rayPose = null;
      }
      if (rayPose) {
        _matPose.fromArray(rayPose.transform.matrix);
        _matWorld.multiplyMatrices(rigMatrix, _matPose);
        _matWorld.decompose(_posTmp, _quatTmp, _scaleTmp);
        hand.aimOrigin.copy(_posTmp);
        _dirTmp.set(0, 0, -1).applyQuaternion(_quatTmp).normalize();
        hand.aimDirection.copy(_dirTmp);
      }

      if (src.gripSpace) {
        let gripPose: XRPose | null | undefined = null;
        try {
          gripPose = frame.getPose(src.gripSpace, refSpace);
        } catch {
          gripPose = null;
        }
        if (gripPose) {
          _matPose.fromArray(gripPose.transform.matrix);
          _matWorld.multiplyMatrices(rigMatrix, _matPose);
          _matWorld.decompose(hand.gripPosition, hand.gripQuaternion, _scaleTmp);
        }
      } else if (rayPose) {
        hand.gripPosition.copy(hand.aimOrigin);
        hand.gripQuaternion.copy(_quatTmp);
      }
    }

    // 2. Read physical controller gamepad FIRST whenever present (NEVER requires frame/refSpace!).
    // On Meta Quest 3S (Browser 158+ multimodal input), Touch Plus controllers expose
    // `axes[2..3]` thumbstick + `buttons[0..5]` trigger/grip/stick/A-X/B-Y even when hand tracking is enabled.
    if (!isHandOnly) {
      const gp = src.gamepad;
      const btns = gp?.buttons ?? [];
      const axes = gp?.axes ?? [];

      hand.trigger = readAnalogButton(btns, 0);
      hand.squeeze = readAnalogButton(btns, 1);
      hand.pinchStrength = hand.trigger;
      hand.pinchActive = updateHysteresis(prevPinch, hand.trigger, 0.65, 0.35, false);
      hand.grabActive = updateHysteresis(prevGrab, hand.squeeze, 0.6, 0.3, false);

      // Thumbstick on axes[2..3] (xr-standard Touch Plus) with automatic fallback to axes[0..1]
      const stick = readBestStickAxes(axes);
      hand.stickX = deadzone(stick.x, 0.08);
      hand.stickY = deadzone(-stick.y, 0.08); // invert so pushing up is +1

      hand.stickPressed = readDigitalButton(btns, 3);
      hand.buttonPrimary = readDigitalButton(btns, 4);
      hand.buttonSecondary = readDigitalButton(btns, 5);

      // Virtual poke tip just in front of controller nose so controller can touch panels too
      hand.indexTipPosition
        .copy(hand.aimOrigin)
        .addScaledVector(hand.aimDirection, 0.045);
      hand.thumbTipPosition.copy(hand.gripPosition);
      hand.hasTipPose = Boolean(rayPose);
    } else if (xrHand && frame && refSpace && typeof frame.getJointPose === 'function') {
      const idxSpace = xrHand.get('index-finger-tip');
      const thumbSpace = xrHand.get('thumb-tip');
      const wristSpace = xrHand.get('wrist');
      const midSpace = xrHand.get('middle-finger-tip');

      const idxPose = idxSpace ? frame.getJointPose(idxSpace, refSpace) : null;
      const thumbPose = thumbSpace ? frame.getJointPose(thumbSpace, refSpace) : null;

      if (idxPose && thumbPose) {
        _matPose.fromArray(idxPose.transform.matrix);
        _matWorld.multiplyMatrices(rigMatrix, _matPose);
        hand.indexTipPosition.setFromMatrixPosition(_matWorld);

        _matPose.fromArray(thumbPose.transform.matrix);
        _matWorld.multiplyMatrices(rigMatrix, _matPose);
        hand.thumbTipPosition.setFromMatrixPosition(_matWorld);

        hand.hasTipPose = true;
        const pinchDist = hand.indexTipPosition.distanceTo(hand.thumbTipPosition);
        hand.pinchStrength = computePinchStrength(pinchDist, 0.015, 0.062);
        hand.pinchActive = updateHysteresis(prevPinch, pinchDist, 0.022, 0.036, true);
        hand.trigger = hand.pinchStrength;

        // Palm/wrist grip position + fist/curl grab detection
        if (wristSpace && midSpace) {
          const wPose = frame.getJointPose(wristSpace, refSpace);
          const mPose = frame.getJointPose(midSpace, refSpace);
          if (wPose && mPose) {
            _matPose.fromArray(wPose.transform.matrix);
            _matWorld.multiplyMatrices(rigMatrix, _matPose);
            _matWorld.decompose(_wristPos, hand.gripQuaternion, _scaleTmp);
            _matPose.fromArray(mPose.transform.matrix);
            _matWorld.multiplyMatrices(rigMatrix, _matPose);
            _middleTipPos.setFromMatrixPosition(_matWorld);
            // Palm center sits halfway from wrist toward curled fingers
            hand.gripPosition.copy(_wristPos).lerp(_middleTipPos, 0.45);
            const curlDist = _wristPos.distanceTo(_middleTipPos);
            const grabStrength = computePinchStrength(curlDist, 0.065, 0.145);
            hand.squeeze = Math.max(grabStrength, hand.pinchStrength * 0.85);
            // Allow EITHER fist curl OR pinch to grab the steering wheel cleanly in hands-only mode
            hand.grabActive =
              updateHysteresis(prevGrab, curlDist, 0.095, 0.125, true) ||
              hand.pinchActive;
          }
        } else {
          hand.gripPosition.copy(hand.indexTipPosition).lerp(hand.thumbTipPosition, 0.5);
          hand.squeeze = hand.pinchStrength;
          hand.grabActive = hand.pinchActive;
        }
      } else {
        hand.hasTipPose = false;
      }

      hand.stickX = 0;
      hand.stickY = 0;
      hand.buttonPrimary = false;
      hand.buttonSecondary = false;
      hand.stickPressed = false;
    }

    hand.pinchJustPressed = hand.pinchActive && !prevPinch;
    hand.pinchJustReleased = !hand.pinchActive && prevPinch;
    hand.grabJustPressed = hand.grabActive && !prevGrab;
    hand.grabJustReleased = !hand.grabActive && prevGrab;
    hand.buttonPrimaryJustPressed = hand.buttonPrimary && !prevPrimary;
    hand.buttonSecondaryJustPressed = hand.buttonSecondary && !prevSecondary;
  };

  const pollStandardGamepad = (): boolean => {
    const gpState = state.gamepad;
    gpState.aJustPressed = false;
    gpState.bJustPressed = false;
    gpState.startJustPressed = false;
    gpState.dpadJustPressedX = 0;
    gpState.dpadJustPressedY = 0;

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      gpState.connected = false;
      return false;
    }

    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const candidate = pads[i];
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }

    if (!pad) {
      gpState.connected = false;
      gpState.leftStickX = 0;
      gpState.leftStickY = 0;
      gpState.rightStickX = 0;
      gpState.rightStickY = 0;
      gpState.rt = 0;
      gpState.lt = 0;
      gpState.a = false;
      gpState.b = false;
      gpState.x = false;
      gpState.y = false;
      gpState.start = false;
      return false;
    }

    gpState.connected = true;
    gpState.leftStickX = deadzone(pad.axes[0] ?? 0, 0.12);
    gpState.leftStickY = deadzone(-(pad.axes[1] ?? 0), 0.12);
    gpState.rightStickX = deadzone(pad.axes[2] ?? 0, 0.12);
    gpState.rightStickY = deadzone(-(pad.axes[3] ?? 0), 0.12);
    gpState.lt = pad.buttons[6]?.value ?? 0;
    gpState.rt = pad.buttons[7]?.value ?? 0;
    gpState.a = Boolean(pad.buttons[0]?.pressed);
    gpState.b = Boolean(pad.buttons[1]?.pressed);
    gpState.x = Boolean(pad.buttons[2]?.pressed);
    gpState.y = Boolean(pad.buttons[3]?.pressed);
    gpState.start = Boolean(pad.buttons[9]?.pressed);

    const dpadX =
      (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);
    const dpadY =
      (pad.buttons[12]?.pressed ? 1 : 0) - (pad.buttons[13]?.pressed ? 1 : 0);
    gpState.dpadX = dpadX;
    gpState.dpadY = dpadY;

    gpState.aJustPressed = gpState.a && !prevGpA;
    gpState.bJustPressed = gpState.b && !prevGpB;
    gpState.startJustPressed = gpState.start && !prevGpStart;
    if (dpadX !== 0 && prevDpadX === 0) gpState.dpadJustPressedX = dpadX;
    if (dpadY !== 0 && prevDpadY === 0) gpState.dpadJustPressedY = dpadY;

    prevGpA = gpState.a;
    prevGpB = gpState.b;
    prevGpStart = gpState.start;
    prevDpadX = dpadX;
    prevDpadY = dpadY;

    return (
      Math.abs(gpState.leftStickX) > 0 ||
      Math.abs(gpState.leftStickY) > 0 ||
      gpState.rt > 0.05 ||
      gpState.lt > 0.05 ||
      gpState.a ||
      gpState.b ||
      gpState.start ||
      dpadX !== 0 ||
      dpadY !== 0
    );
  };

  return {
    state,
    update(dtSec, frame, referenceSpace, rigOffsetWorldMatrix, session) {
      let leftSrc: XRInputSource | null = null;
      let rightSrc: XRInputSource | null = null;
      let leftScore = -1;
      let rightScore = -1;
      let fallbackNoneSrc: XRInputSource | null = null;

      if (session && session.inputSources) {
        for (const src of session.inputSources) {
          if (!src) continue;
          const sc = scoreXrInputSource(src);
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
          } else if (sc >= 55 && !fallbackNoneSrc) {
            fallbackNoneSrc = src;
          }
        }
      }
      if (fallbackNoneSrc) {
        if (!rightSrc) rightSrc = fallbackNoneSrc;
        else if (!leftSrc) leftSrc = fallbackNoneSrc;
      }

      updateHandFromSource(
        state.left,
        leftSrc,
        dtSec,
        frame,
        referenceSpace,
        rigOffsetWorldMatrix,
      );
      updateHandFromSource(
        state.right,
        rightSrc,
        dtSec,
        frame,
        referenceSpace,
        rigOffsetWorldMatrix,
      );

      const gpActive = pollStandardGamepad();

      // Desktop keyboard preview controls
      const d = state.desktop;
      d.throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
      d.brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
      const steerL = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
      const steerR = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
      d.steer = steerL - steerR;
      d.handbrake = keys.has('Space');
      d.recenterPressed = keys.has('KeyR');
      d.menuJustPressed = menuKeyQueued;
      menuKeyQueued = false;

      state.activeDevice = resolveActiveDevice({
        leftMode: state.left.mode,
        rightMode: state.right.mode,
        gamepadActive: gpActive,
        previous: state.activeDevice,
      });

      // Seat-fit 1-second hold to recenter (stick press, dual hand pinch, gamepad Y, or R key)
      const holdingRecenter =
        state.left.stickPressed ||
        state.right.stickPressed ||
        (state.left.mode === 'hand' &&
          state.right.mode === 'hand' &&
          state.left.pinchActive &&
          state.right.pinchActive) ||
        state.gamepad.y ||
        d.recenterPressed;

      state.recenterTriggered = false;
      if (holdingRecenter) {
        recenterHoldSec += dtSec;
        state.recenterHoldProgress = Math.min(1, recenterHoldSec / 1.0);
        if (recenterHoldSec >= 1.0 && !recenterFiredThisHold) {
          state.recenterTriggered = true;
          recenterFiredThisHold = true;
        }
      } else {
        recenterHoldSec = 0;
        recenterFiredThisHold = false;
        state.recenterHoldProgress = 0;
      }

      return state;
    },
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      }
    },
  };
}
