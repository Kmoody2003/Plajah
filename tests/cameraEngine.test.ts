import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
  PLAJAH_LENSES,
  SENSOR_FORMATS,
  PlajahCameraEngine,
  computeCameraEv100,
  computeCircleOfConfusionMm,
  computeCos4Vignette,
  computeDofBoundsM,
  computeHorizontalFovDeg,
  computeShutterExposureSec,
  computeVerticalFovDeg,
  starburstRayCount,
} from '../playkit/camera';

test('Lens & sensor optics compute exact FOV, thin-lens CoC, hyperfocal bounds, and cos^4 vignetting', () => {
  const ff = SENSOR_FORMATS['full-frame'];
  const lf65 = SENSOR_FORMATS['large-format-65'];

  // Full Frame 35 mm vertical FOV = 2 * atan(24 / 70) ≈ 37.85 deg
  const fov35 = computeVerticalFovDeg(35, ff.heightMm);
  assert.ok(Math.abs(fov35 - 37.85) < 0.1, `35mm FF vertical FOV mismatch: ${fov35}`);

  // Anamorphic 2x squeeze doubles effective horizontal field of view width
  const hSph = computeHorizontalFovDeg(50, ff.widthMm, 1.0);
  const hAna = computeHorizontalFovDeg(50, ff.widthMm, 2.0);
  assert.ok(hAna > hSph * 1.5, `Anamorphic 2x HFOV should strongly widen view: ${hSph} vs ${hAna}`);

  // Thin-lens Circle of Confusion = 0 at exact focus distance, larger at f/1.4 than f/8
  assert.equal(computeCircleOfConfusionMm(12, 12, 85, 1.8), 0);
  const cocWide = computeCircleOfConfusionMm(40, 12, 85, 1.8);
  const cocStopped = computeCircleOfConfusionMm(40, 12, 85, 8.0);
  assert.ok(cocWide > cocStopped * 4.0);

  // Hyperfocal distance scales inversely with f-stop
  const dof18 = computeDofBoundsM(10, 50, 1.8);
  const dof8 = computeDofBoundsM(10, 50, 8.0);
  assert.ok(dof18.hyperfocalM > dof8.hyperfocalM * 4);

  // cos^4 natural vignetting: 1.0 at screen center, darker at corners, stronger on wide 24mm than tele 85mm
  assert.equal(computeCos4Vignette(0, 24, ff, 0.3), 1);
  const vig24 = computeCos4Vignette(1.0, 24, ff, 0.3);
  const vig85 = computeCos4Vignette(1.0, 85, ff, 0.3);
  assert.ok(vig24 < vig85 && vig24 > 0.25);

  // Large Format 65mm sensor has lower noise floor than Full Frame
  assert.ok(lf65.noiseFloorScale < ff.noiseFloorScale);

  // Odd aperture blades produce 2*N starburst rays; even produce N rays
  assert.equal(starburstRayCount(8), 8);
  assert.equal(starburstRayCount(7), 14);
  assert.equal(starburstRayCount(9), 18);
});

test('Shutter angle, EV100 exposure math, VR safety guard, and off-switch behave cleanly', () => {
  // 180 deg cinema shutter at 60 fps = 1/120 s
  assert.ok(Math.abs(computeShutterExposureSec(180, 60) - 1 / 120) < 1e-6);
  // Sunny 16 rule check: f/16, 1/100 s, ISO 100 -> EV100 ≈ 14.64
  const evSunny = computeCameraEv100(16, 1 / 100, 100);
  assert.ok(evSunny > 14.5 && evSunny < 14.8, `EV100 sunny-16 check failed: ${evSunny}`);

  const camEngine = new PlajahCameraEngine({
    lens: 'plajah-anamorphic-50',
    sensor: 'large-format-65',
    look: 'plajah-sovereign',
  });
  camEngine.setShutterAngle(90);
  assert.equal(camEngine.shutterMotionScale, 0.5);
  camEngine.setShutterAngle(180);
  assert.equal(camEngine.shutterMotionScale, 1.0);

  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 10000);
  camera.position.set(0, 2, 10);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  // Normal view looking toward a low sun -> generates optical flare & anamorphic streak!
  camEngine.update({
    camera,
    dt: 1 / 60,
    aspect: 16 / 9,
    baseExposure: 1.0,
    sunDir: new THREE.Vector3(0.05, 0.12, -0.99).normalize(),
    sunColor: new THREE.Color(1.0, 0.72, 0.42),
    sunVisibility: 1.0,
    nightK: 0,
    vrMode: false,
  });
  const activeSnap = camEngine.getState();
  assert.ok(activeSnap.primaryFlarePower > 0.3, `Expected visible low-sun flare, got ${activeSnap.primaryFlarePower}`);
  assert.equal(camEngine.uniforms.uEnabled.value, 1);
  assert.equal(camEngine.uniforms.uVrMode.value, 0);
  assert.ok(camEngine.uniforms.uFlare0.value.w > 0.5, 'Anamorphic lens should enable horizontal streak');

  // VR safety rule: player VR eyes skip flare/starburst/grain/vignette automatically while keeping Color Science active!
  camEngine.update({
    camera,
    dt: 1 / 60,
    aspect: 16 / 9,
    baseExposure: 1.0,
    sunDir: new THREE.Vector3(0.05, 0.12, -0.99).normalize(),
    sunColor: new THREE.Color(1.0, 0.72, 0.42),
    sunVisibility: 1.0,
    nightK: 0,
    vrMode: true,
  });
  assert.equal(camEngine.getState().primaryFlarePower, 0);
  assert.equal(camEngine.uniforms.uVrMode.value, 1);
  assert.equal(camEngine.uniforms.color.uEnabled.value, 1);

  // Off switch (`?camera=0` / `enabled = false`) disables cleanly
  camEngine.enabled = false;
  camEngine.update({ camera, dt: 1 / 60, aspect: 16 / 9, baseExposure: 1.0, vrMode: false });
  assert.equal(camEngine.uniforms.uEnabled.value, 0);
  assert.equal(camEngine.uniforms.color.uEnabled.value, 0);
  assert.equal(camEngine.getState().primaryFlarePower, 0);
  assert.ok(Object.keys(PLAJAH_LENSES).length >= 6);
});
