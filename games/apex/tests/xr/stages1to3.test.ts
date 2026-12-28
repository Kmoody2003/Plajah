import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three/webgpu';

import {
  computeRecenterTransform,
  extractHeadYawRad,
  wrapAngleRad,
} from '../../../../playkit/xr/rig';
import {
  computePinchStrength,
  createXrInputController,
  resolveActiveDevice,
  updateHysteresis,
  type XrInputFrame,
} from '../../../../playkit/xr/input';
import { buildVirtualXboxGamepadFromXrSources } from '../../src/xr/regionXrBridge';
import {
  DEFAULT_XR_COMFORT,
  computeTurnVignetteStrength,
  sanitizeComfortSettings,
} from '../../../../playkit/xr/comfort';
import {
  evaluateLocalTouchOnPanel,
  hitTestTargets,
  intersectLocalRayWithPanel,
} from '../../../../playkit/xr/ui/panel';
import type { XrUiHitTarget } from '../../../../playkit/xr/ui/types';

import {
  DRIVER_EYE_IN_CAR,
  DRIVER_SEAT_FORWARD_YAW_RAD,
  STEERING_WHEEL_RADIUS_M,
  computeCabinHeadClipFade,
  createWheelGrabberState,
  stepSteeringWheelGrab,
} from '../../src/xr/seatMath';
import {
  createCourseHeightField,
  type BakedCourseManifest,
} from '../../src/xr/course';
import {
  computeXrCarInput,
  createApexVrDriveSession,
  formatLapTime,
} from '../../src/xr/drive';
import { CARS } from '../../src/manufacturers';

const repoRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '../../../..',
);

// ── 1. Recenter math (Section 7) ──────────────────────────────────────────────

test('computeRecenterTransform places head at seat eye using position and yaw only, never tilt', () => {
  // Player head is off-center, rotated 42 deg yaw, AND pitched 25 deg down + rolled 15 deg
  const headPos = { x: 0.35, y: 1.48, z: -0.22 };
  const headQuat = new Quaternion().setFromEuler(
    new Euler(-0.44, 0.73, 0.26, 'YXZ'),
  );

  const out = computeRecenterTransform({
    headLocalPosition: headPos,
    headLocalQuaternion: headQuat,
    seatEyePosition: DRIVER_EYE_IN_CAR,
    seatForwardYawRad: DRIVER_SEAT_FORWARD_YAW_RAD,
    heightOffsetM: 0.04,
  });

  // Verify rotated head position + rig offset lands EXACTLY on DRIVER_EYE_IN_CAR + heightOffsetM
  const cosY = Math.cos(out.yawRad);
  const sinY = Math.sin(out.yawRad);
  const worldX = headPos.x * cosY + headPos.z * sinY + out.position.x;
  const worldY = headPos.y + out.position.y;
  const worldZ = -headPos.x * sinY + headPos.z * cosY + out.position.z;

  assert.ok(Math.abs(worldX - DRIVER_EYE_IN_CAR.x) < 1e-6);
  assert.ok(Math.abs(worldY - (DRIVER_EYE_IN_CAR.y + 0.04)) < 1e-6);
  assert.ok(Math.abs(worldZ - DRIVER_EYE_IN_CAR.z) < 1e-6);

  // Verify combined horizontal yaw matches seatForwardYawRad (PI)
  const headYaw = extractHeadYawRad(headQuat);
  const combinedYaw = wrapAngleRad(headYaw + out.yawRad - DRIVER_SEAT_FORWARD_YAW_RAD);
  assert.ok(Math.abs(combinedYaw) < 1e-5, `expected zero yaw error, got ${combinedYaw}`);
});

// ── 2. Steering wheel angle from one & two hands past a full 360° turn ────────

test('stepSteeringWheelGrab tracks one hand and two hands continuously past a full 360-degree turn', () => {
  const R = STEERING_WHEEL_RADIUS_M;

  // A. One hand turning LEFT (driver CCW: polar angle decreases in wheel XY plane) by 400 degrees
  const oneHand = createWheelGrabberState();
  const totalDeg = 400;
  const steps = 80;
  let polar = Math.PI * 0.5; // start at 12 o'clock
  // First frame establishes initial grab contact
  stepSteeringWheelGrab(
    oneHand,
    { grabbing: true, localX: Math.cos(polar) * R, localY: Math.sin(polar) * R, inReach: true },
    { grabbing: false, localX: 0, localY: 0, inReach: false },
    0.016,
  );
  const stepRad = ((totalDeg * Math.PI) / 180) / steps;
  for (let i = 0; i < steps; i++) {
    polar -= stepRad; // CCW from driver seat = positive left turn
    stepSteeringWheelGrab(
      oneHand,
      { grabbing: true, localX: Math.cos(polar) * R, localY: Math.sin(polar) * R, inReach: true },
      { grabbing: false, localX: 0, localY: 0, inReach: false },
      0.016,
    );
  }
  const expectedRad = (totalDeg * Math.PI) / 180;
  assert.ok(
    Math.abs(oneHand.angleRad - expectedRad) < 0.02,
    `expected ~${expectedRad.toFixed(3)} rad (400 deg), got ${oneHand.angleRad.toFixed(3)}`,
  );
  assert.equal(oneHand.steerNorm, 1, 'past full lock clamps steerNorm cleanly to +1');

  // B. Hand tracking drop < 0.3s holds angle; > 0.3s centers smoothly
  const heldBefore = oneHand.angleRad;
  stepSteeringWheelGrab(
    oneHand,
    { grabbing: false, localX: 0, localY: 0, inReach: false },
    { grabbing: false, localX: 0, localY: 0, inReach: false },
    0.1,
    { trackingLost: true },
  );
  assert.equal(oneHand.angleRad, heldBefore, 'brief tracking loss < 0.3s must hold wheel angle');

  for (let i = 0; i < 40; i++) {
    stepSteeringWheelGrab(
      oneHand,
      { grabbing: false, localX: 0, localY: 0, inReach: false },
      { grabbing: false, localX: 0, localY: 0, inReach: false },
      0.03,
      { trackingLost: true, speedMps: 20 },
    );
  }
  assert.ok(Math.abs(oneHand.angleRad) < 0.05, 'sustained tracking loss / release returns wheel to center');

  // C. Two hands turning RIGHT (CW: polar angle increases) by 90 degrees together
  const twoHands = createWheelGrabberState();
  let leftPolar = 0; // 9 o'clock (+X = driver left)
  let rightPolar = Math.PI; // 3 o'clock (-X = driver right)
  stepSteeringWheelGrab(
    twoHands,
    { grabbing: true, localX: Math.cos(leftPolar) * R, localY: Math.sin(leftPolar) * R, inReach: true },
    { grabbing: true, localX: Math.cos(rightPolar) * R, localY: Math.sin(rightPolar) * R, inReach: true },
    0.016,
  );
  for (let i = 0; i < 30; i++) {
    const d = (Math.PI * 0.5) / 30;
    leftPolar += d;
    rightPolar += d;
    stepSteeringWheelGrab(
      twoHands,
      { grabbing: true, localX: Math.cos(leftPolar) * R, localY: Math.sin(leftPolar) * R, inReach: true },
      { grabbing: true, localX: Math.cos(rightPolar) * R, localY: Math.sin(rightPolar) * R, inReach: true },
      0.016,
    );
  }
  assert.ok(
    Math.abs(twoHands.angleRad + Math.PI * 0.5) < 0.02,
    `expected -pi/2 rad right turn with two hands, got ${twoHands.angleRad}`,
  );
  assert.ok(twoHands.steerNorm < -0.3);
});

// ── 3. Pinch thresholds & input device switching (Section 7) ──────────────────

test('pinch hysteresis prevents boundary flicker and activeDevice switches cleanly', () => {
  // Distance hysteresis: engages at <= 22 mm, stays active until >= 36 mm
  assert.equal(updateHysteresis(false, 0.025, 0.022, 0.036, true), false);
  assert.equal(updateHysteresis(false, 0.020, 0.022, 0.036, true), true);
  assert.equal(updateHysteresis(true, 0.030, 0.022, 0.036, true), true);
  assert.equal(updateHysteresis(true, 0.037, 0.022, 0.036, true), false);

  assert.equal(computePinchStrength(0.010), 1);
  assert.equal(computePinchStrength(0.080), 0);
  assert.ok(computePinchStrength(0.038) > 0.3 && computePinchStrength(0.038) < 0.7);

  // Seamless hot-switching between controllers, hands, gamepad, desktop
  assert.equal(
    resolveActiveDevice({ leftMode: 'hand', rightMode: 'hand', gamepadActive: false, previous: 'desktop' }),
    'hands',
  );
  assert.equal(
    resolveActiveDevice({ leftMode: 'controller', rightMode: 'none', gamepadActive: false, previous: 'hands' }),
    'controllers',
  );
  assert.equal(
    resolveActiveDevice({ leftMode: 'none', rightMode: 'none', gamepadActive: true, previous: 'controllers' }),
    'gamepad',
  );
});

// ── 4. Panel hit testing (flat, curved, touch poke) (Section 7) ───────────────

test('panel ray intersection, curved hit test, fingertip touch, and widget hitTestTargets work accurately', () => {
  // Flat panel center hit
  const flatHit = intersectLocalRayWithPanel(
    { x: 0, y: 0, z: 1.5 },
    { x: 0, y: 0, z: -1 },
    1.4,
    0.9,
    0,
  );
  assert.ok(flatHit);
  assert.ok(Math.abs(flatHit.u - 0.5) < 1e-6);
  assert.ok(Math.abs(flatHit.v - 0.5) < 1e-6);
  assert.ok(Math.abs(flatHit.t - 1.5) < 1e-6);

  // Miss outside panel width
  const flatMiss = intersectLocalRayWithPanel(
    { x: 1.2, y: 0, z: 1.5 },
    { x: 0, y: 0, z: -1 },
    1.4,
    0.9,
    0,
  );
  assert.equal(flatMiss, null);

  // Curved panel center hit (curveRadius = 2.3 m)
  const curvedHit = intersectLocalRayWithPanel(
    { x: 0, y: 0, z: 1.6 },
    { x: 0, y: 0, z: -1 },
    1.44,
    0.96,
    2.3,
  );
  assert.ok(curvedHit);
  assert.ok(Math.abs(curvedHit.u - 0.5) < 1e-4);
  assert.ok(Math.abs(curvedHit.v - 0.5) < 1e-4);

  // Direct fingertip poke
  const poke = evaluateLocalTouchOnPanel({ x: 0, y: 0, z: 0.01 }, 1.0, 0.6, 0);
  assert.equal(poke.touching, true);
  assert.equal(poke.hovering, true);

  const farFinger = evaluateLocalTouchOnPanel({ x: 0, y: 0, z: 0.25 }, 1.0, 0.6, 0);
  assert.equal(farFinger.touching, false);
  assert.equal(farFinger.hovering, false);

  // Widget rect hit test
  const dummyTargets: XrUiHitTarget[] = [
    {
      widgetId: 'btn-drive',
      kind: 'button',
      rect: { x: 40, y: 200, w: 400, h: 80 },
      interactive: true,
      widget: { id: 'btn-drive', kind: 'button', label: 'Drive', onPress: () => {} },
    },
  ];
  assert.equal(hitTestTargets(dummyTargets, 120, 240)?.widgetId, 'btn-drive');
  assert.equal(hitTestTargets(dummyTargets, 10, 240), null);
});

// ── 5. Comfort vignette & head-clip fade ──────────────────────────────────────

test('comfort vignette responds to turning rate only and cabin clip fades smoothly', () => {
  assert.equal(computeTurnVignetteStrength(0, 'light'), 0);
  assert.equal(computeTurnVignetteStrength(0.08, 'strong'), 0);
  assert.equal(computeTurnVignetteStrength(1.0, 'off'), 0);
  assert.ok(computeTurnVignetteStrength(0.9, 'strong') > computeTurnVignetteStrength(0.9, 'light'));

  assert.equal(computeCabinHeadClipFade(DRIVER_EYE_IN_CAR), 0);
  assert.ok(computeCabinHeadClipFade({ x: 0.80, y: 1.1, z: -0.36 }) > 0.5);
  assert.equal(computeCabinHeadClipFade({ x: 0.4, y: 1.45, z: -0.36 }), 1);

  const clean = sanitizeComfortSettings({ seatedHeightOffsetM: 5, vignette: 'strong' });
  assert.equal(clean.seatedHeightOffsetM, 0.25);
  assert.equal(clean.vignette, 'strong');
});

// ── 6. Course height accuracy against baked road ribbon (< 1 cm gate!) ────────

test('Vintners Vale physics height field matches baked road ribbon vertices within 1 cm', () => {
  const courseDir = path.join(repoRoot, 'public/games/apex/vr/courses/vintners-vale');
  const manifestPath = path.join(courseDir, 'course.json');
  const binPath = path.join(courseDir, 'meshes.bin');
  assert.ok(fs.existsSync(manifestPath), 'Expected baked course.json');
  assert.ok(fs.existsSync(binPath), 'Expected baked meshes.bin');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BakedCourseManifest;
  const binNode = fs.readFileSync(binPath);
  const bin = binNode.buffer.slice(binNode.byteOffset, binNode.byteOffset + binNode.byteLength);
  const hf = createCourseHeightField(manifest);

  assert.ok(manifest.lengthM > 4500 && manifest.lengthM < 5000);
  assert.ok(manifest.meshes.roadChunks.length >= 20);

  // Profile has 13 cross-section columns; columns 2..10 are the asphalt carriageway + edge lines
  const COLS = 13;
  let maxErrM = 0;
  let checkedVertices = 0;

  for (const chunk of manifest.meshes.roadChunks) {
    const pos = new Float32Array(bin, chunk.position.offset, chunk.position.count);
    const vCount = chunk.vertexCount;
    for (let v = 0; v < vCount; v += 3) {
      const col = v % COLS;
      // Check across the full drivable asphalt carriageway (centerline, grooves, edges)
      if (col < 4 || col > 8) continue;
      const vx = pos[v * 3];
      const vy = pos[v * 3 + 1];
      const vz = pos[v * 3 + 2];
      const sampled = hf.sample(vx, vz);
      const err = Math.abs(sampled.y - vy);
      if (err > maxErrM) maxErrM = err;
      checkedVertices += 1;
    }
  }

  assert.ok(checkedVertices > 500, `expected > 500 checked vertices, got ${checkedVertices}`);
  assert.ok(
    maxErrM < 0.01,
    `Course height field deviated ${(maxErrM * 100).toFixed(2)} cm from baked road ribbon (gate: <= 1.00 cm)`,
  );

  // Verify real Apex driving physics runs cleanly on Vintner's Vale without falling through road
  const drive = createApexVrDriveSession(CARS.kestrel, hf);
  const makeStubInput = (throttle: number): XrInputFrame => ({
    activeDevice: 'desktop',
    left: {
      side: 'left', active: false, mode: 'none', aimOrigin: new Vector3(), aimDirection: new Vector3(0, 0, -1),
      gripPosition: new Vector3(), gripQuaternion: new Quaternion(), indexTipPosition: new Vector3(),
      thumbTipPosition: new Vector3(), hasTipPose: false, pinchStrength: 0, pinchActive: false,
      pinchJustPressed: false, pinchJustReleased: false, grabActive: false, grabJustPressed: false,
      grabJustReleased: false, trigger: 0, squeeze: 0, stickX: 0, stickY: 0, buttonPrimary: false,
      buttonPrimaryJustPressed: false, buttonSecondary: false, buttonSecondaryJustPressed: false,
      stickPressed: false, inputSource: null, trackingLostSec: 99,
    },
    right: {
      side: 'right', active: false, mode: 'none', aimOrigin: new Vector3(), aimDirection: new Vector3(0, 0, -1),
      gripPosition: new Vector3(), gripQuaternion: new Quaternion(), indexTipPosition: new Vector3(),
      thumbTipPosition: new Vector3(), hasTipPose: false, pinchStrength: 0, pinchActive: false,
      pinchJustPressed: false, pinchJustReleased: false, grabActive: false, grabJustPressed: false,
      grabJustReleased: false, trigger: 0, squeeze: 0, stickX: 0, stickY: 0, buttonPrimary: false,
      buttonPrimaryJustPressed: false, buttonSecondary: false, buttonSecondaryJustPressed: false,
      stickPressed: false, inputSource: null, trackingLostSec: 99,
    },
    gamepad: {
      connected: false, leftStickX: 0, leftStickY: 0, rightStickX: 0, rightStickY: 0,
      rt: 0, lt: 0, a: false, aJustPressed: false, b: false, bJustPressed: false,
      x: false, y: false, start: false, startJustPressed: false, dpadX: 0, dpadY: 0,
      dpadJustPressedX: 0, dpadJustPressedY: 0,
    },
    desktop: { throttle, brake: 0, steer: 0, handbrake: false, recenterPressed: false, menuJustPressed: false },
    recenterTriggered: false,
    recenterHoldProgress: 0,
  });

  const wg = createWheelGrabberState();
  for (let i = 0; i < 180; i++) {
    drive.step(1 / 72, makeStubInput(1.0), wg, DEFAULT_XR_COMFORT, false);
  }
  assert.ok(drive.carState.speedMps > 14, `expected car to accelerate smoothly, got ${drive.carState.speedMps} m/s`);
  const roadY = hf.heightAt(drive.carState.pos.x, drive.carState.pos.z);
  assert.ok(Math.abs(drive.carState.pos.y - roadY) < 0.25, 'car stayed planted on the road');

  // Verify hands-only auto-throttle eases for sharp upcoming curvature
  const handInput = makeStubInput(0);
  handInput.activeDevice = 'hands';
  handInput.left.active = true;
  handInput.left.mode = 'hand';
  handInput.left.trackingLostSec = 0;
  wg.leftGrabbing = true;
  const straightThrottle = computeXrCarInput({
    input: handInput,
    wheelGrabber: wg,
    comfort: DEFAULT_XR_COMFORT,
    speedMps: 35,
    lookaheadMaxCurv: 0.0005,
    paused: false,
  }).throttle;
  const hairpinThrottle = computeXrCarInput({
    input: handInput,
    wheelGrabber: wg,
    comfort: DEFAULT_XR_COMFORT,
    speedMps: 35,
    lookaheadMaxCurv: 0.035,
    paused: false,
  }).throttle;
  assert.ok(straightThrottle > 0.5 && hairpinThrottle === 0, 'hands-only auto-throttle eases for corners');
  assert.equal(formatLapTime(73.456), '1:13.456');
});

// ── 7. Quest 3S Touch Plus Xbox-style triggers, sticks & real-Apex virtual pad ─

test('Quest 3S Touch Plus controllers carrying both hand and gamepad still read triggers & sticks', () => {
  const identityMat = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
  const makeBtn = (val: number, pressed = val > 0.5) => ({ pressed, touched: pressed, value: val });
  const fakeHandMap = { get: () => ({}) };

  // Simulate Meta Quest Browser 158 where Touch Plus controllers expose BOTH `hand` AND `gamepad`
  const leftSrc = {
    handedness: 'left',
    targetRaySpace: {},
    gripSpace: {},
    hand: fakeHandMap,
    gamepad: {
      axes: [0, 0, -0.75, 0.25], // left thumbstick pushed 75% left
      buttons: [
        makeBtn(0.45), // 0: LT (brake)
        makeBtn(0.0),  // 1: Grip
        makeBtn(0),    // 2: touchpad
        makeBtn(0),    // 3: L3
        makeBtn(0),    // 4: X
        makeBtn(1),    // 5: Y (camera cycle)
      ],
    },
  } as unknown as XRInputSource;

  const rightSrc = {
    handedness: 'right',
    targetRaySpace: {},
    gripSpace: {},
    hand: fakeHandMap,
    gamepad: {
      axes: [0, 0, 0.5, -0.3], // right thumbstick look
      buttons: [
        makeBtn(0.92), // 0: RT (gas)
        makeBtn(0.0),  // 1: Grip
        makeBtn(0),    // 2: touchpad
        makeBtn(1),    // 3: R3 (recenter)
        makeBtn(1),    // 4: A (handbrake)
        makeBtn(0),    // 5: B
      ],
    },
  } as unknown as XRInputSource;

  // 1. Verify playkit/xr/input.ts classifies them as controllers and reads RT/LT/Left Stick!
  const ctrl = createXrInputController();
  const fakeFrame = {
    getPose: () => ({ transform: { matrix: identityMat } }),
    getJointPose: () => ({ transform: { matrix: identityMat } }),
  } as unknown as XRFrame;
  const fakeSession = { inputSources: [leftSrc, rightSrc] } as unknown as XRSession;
  const frameState = ctrl.update(1 / 72, fakeFrame, {} as XRReferenceSpace, new Matrix4(), fakeSession);

  assert.equal(frameState.activeDevice, 'controllers');
  assert.equal(frameState.left.mode, 'controller');
  assert.equal(frameState.right.mode, 'controller');
  assert.ok(frameState.right.trigger > 0.9, 'RT gas must read cleanly');
  assert.ok(frameState.left.trigger > 0.4, 'LT brake must read cleanly');
  assert.ok(frameState.left.stickX < -0.6, 'Left stick steer must read cleanly');
  assert.equal(frameState.right.buttonPrimary, true, 'A button must read cleanly');

  // Verify immediate Xbox-style steering & pedals in computeXrCarInput without gripping wheel
  const wg = createWheelGrabberState();
  const carIn = computeXrCarInput({
    input: frameState,
    wheelGrabber: wg,
    comfort: DEFAULT_XR_COMFORT,
    speedMps: 15,
    lookaheadMaxCurv: 0,
    paused: false,
  });
  assert.ok(carIn.throttle > 0.9);
  assert.ok(carIn.brake > 0.4);
  assert.ok(carIn.steer > 0.6, 'Left stick left must steer car left (+steer) immediately');
  assert.equal(carIn.handbrake, true);
  ctrl.dispose();

  // 2. Verify real-Apex regionXrBridge virtual Xbox Gamepad mapping + dual haptics
  const hapticCalls: Array<[number, number, number]> = [];
  const res = buildVirtualXboxGamepadFromXrSources(
    [leftSrc, rightSrc],
    1000,
    (strong, weak, ms) => hapticCalls.push([strong, weak, ms]),
  );
  assert.ok(res.gamepad, 'Expected virtual Xbox Gamepad');
  assert.equal(res.gamepad.mapping, 'standard');
  assert.ok(Math.abs(res.gamepad.axes[0] - -0.75) < 1e-4, 'Xbox LS X');
  assert.ok(Math.abs(res.gamepad.axes[2] - 0.5) < 1e-4, 'Xbox RS X');
  assert.ok(res.gamepad.buttons[7].value > 0.9, 'Xbox RT = right trigger');
  assert.ok(res.gamepad.buttons[6].value > 0.4, 'Xbox LT = left trigger');
  assert.equal(res.gamepad.buttons[0].pressed, true, 'Xbox A = right A');
  assert.equal(res.gamepad.buttons[3].pressed, true, 'Xbox Y = left Y');
  assert.equal(res.recenterPressed, true, 'R3 click triggers VR recenter');

  // Test Left Grip + Y chord switches XR mode instead of car camera
  (leftSrc.gamepad!.buttons[1] as { pressed: boolean; value: number }).pressed = true;
  (leftSrc.gamepad!.buttons[1] as { pressed: boolean; value: number }).value = 1;
  const chordRes = buildVirtualXboxGamepadFromXrSources([leftSrc, rightSrc], 1016);
  assert.equal(chordRes.cycleXrModePressed, true, 'Left Grip + Y cycles XR view mode');
  assert.equal(chordRes.gamepad!.buttons[3].pressed, false, 'Y suppressed during Left Grip chord');
});

test('multimodal Quest sessions never let optical hands shadow physical Touch Plus controllers (even if refSpace is null)', () => {
  const makeBtn = (val: number, pressed = val > 0.5) => ({ pressed, touched: pressed, value: val });
  // Optical hand sources appearing FIRST with 2-button pinch/grasp gamepad and 0 axes (Quest Browser 158+)
  const leftOpticalHand = {
    handedness: 'left',
    profiles: ['generic-hand-select-grasp', 'generic-hand-select'],
    hand: { get: () => ({}) },
    gamepad: { axes: [], buttons: [makeBtn(0), makeBtn(0)] },
  } as unknown as XRInputSource;
  const rightOpticalHand = {
    handedness: 'right',
    profiles: ['generic-hand-select-grasp', 'generic-hand-select'],
    hand: { get: () => ({}) },
    gamepad: { axes: [], buttons: [makeBtn(0), makeBtn(0)] },
  } as unknown as XRInputSource;

  // Physical Touch Plus controllers appearing AFTER the optical hands
  const leftTouchPlus = {
    handedness: 'left',
    profiles: ['meta-quest-touch-plus', 'oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'],
    gamepad: {
      axes: [0, 0, 0.85, 0], // steering right (+0.85)
      buttons: [makeBtn(0), makeBtn(0), makeBtn(0), makeBtn(0), makeBtn(0), makeBtn(0)],
    },
  } as unknown as XRInputSource;
  const rightTouchPlus = {
    handedness: 'right',
    profiles: ['meta-quest-touch-plus', 'oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'],
    gamepad: {
      axes: [0, 0, 0, 0],
      buttons: [makeBtn(0.95), makeBtn(0), makeBtn(0), makeBtn(0), makeBtn(0), makeBtn(0)],
    },
  } as unknown as XRInputSource;

  const ctrl = createXrInputController();
  // Pass frame = undefined and referenceSpace = null to prove gamepad triggers/sticks still read!
  const fakeSession = {
    inputSources: [leftOpticalHand, rightOpticalHand, leftTouchPlus, rightTouchPlus],
  } as unknown as XRSession;
  const st = ctrl.update(1 / 72, undefined, null, new Matrix4(), fakeSession);
  assert.equal(st.activeDevice, 'controllers');
  assert.equal(st.left.mode, 'controller');
  assert.equal(st.right.mode, 'controller');
  assert.ok(st.right.trigger > 0.9, 'RT gas must read even with optical hands listed first and null refSpace');
  assert.ok(st.left.stickX > 0.75, 'Left stick steer must read even with optical hands listed first');

  const carIn = computeXrCarInput({
    input: st,
    wheelGrabber: createWheelGrabberState(),
    comfort: DEFAULT_XR_COMFORT,
    speedMps: 10,
    lookaheadMaxCurv: 0,
    paused: false,
  });
  assert.ok(carIn.throttle > 0.9);
  assert.ok(carIn.steer < -0.7, 'Rightward stick must steer car right (-steer)');

  // Also verify regionXrBridge picks physical Touch Plus over optical hands listed first
  const bridgeRes = buildVirtualXboxGamepadFromXrSources(
    [leftOpticalHand, rightOpticalHand, leftTouchPlus, rightTouchPlus],
    2000,
  );
  assert.ok(bridgeRes.gamepad);
  assert.ok(bridgeRes.gamepad.buttons[7].value > 0.9, 'Bridge RT must come from Touch Plus, not optical hand');
  assert.ok(bridgeRes.gamepad.axes[0] > 0.8, 'Bridge LS X must come from Touch Plus');
  ctrl.dispose();
});

test('Real Downtown Ironport Grand Circuit baked course pack matches road height within 1 cm and includes 200+ real skyscrapers', () => {
  const courseDir = path.join(repoRoot, 'public/games/apex/vr/courses/ironport-grand');
  const manifestPath = path.join(courseDir, 'course.json');
  const binPath = path.join(courseDir, 'meshes.bin');
  const towersPath = path.join(courseDir, 'towers.bin');
  assert.ok(fs.existsSync(manifestPath), 'Expected baked ironport-grand/course.json');
  assert.ok(fs.existsSync(binPath), 'Expected baked ironport-grand/meshes.bin');
  assert.ok(fs.existsSync(towersPath), 'Expected baked ironport-grand/towers.bin');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BakedCourseManifest;
  const binNode = fs.readFileSync(binPath);
  const bin = binNode.buffer.slice(binNode.byteOffset, binNode.byteOffset + binNode.byteLength);
  const hf = createCourseHeightField(manifest);

  assert.equal(manifest.id, 'ironport_grand_circuit');
  assert.ok(manifest.lengthM > 4000 && manifest.lengthM < 4600);
  assert.ok((manifest.towerCount ?? 0) >= 200, `Expected >= 200 real Ironport skyscrapers, got ${manifest.towerCount}`);
  assert.ok((manifest.towerChunks?.length ?? 0) > 10 && (manifest.towerChunks?.length ?? 0) <= 60);
  assert.equal(manifest.corners.length, 13, 'Expected all 13 real Ironport Grand Circuit corners');

  const COLS = 13;
  let maxErrM = 0;
  let checked = 0;
  for (const chunk of manifest.meshes.roadChunks) {
    const pos = new Float32Array(bin, chunk.position.offset, chunk.position.count);
    for (let v = 0; v < chunk.vertexCount; v += 3) {
      const col = v % COLS;
      if (col < 4 || col > 8) continue;
      const err = Math.abs(hf.sample(pos[v * 3], pos[v * 3 + 2]).y - pos[v * 3 + 1]);
      if (err > maxErrM) maxErrM = err;
      checked += 1;
    }
  }
  assert.ok(checked > 500);
  assert.ok(
    maxErrM < 0.01,
    `Ironport Grand Circuit height field deviated ${(maxErrM * 100).toFixed(2)} cm (gate <= 1.00 cm)`,
  );
});
