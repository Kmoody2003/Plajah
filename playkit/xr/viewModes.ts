import {
  BackSide,
  CubeCamera,
  CubeRenderTarget,
  CylinderGeometry,
  DoubleSide,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  RenderTarget,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  Texture,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu';
import type { CoordinateSystem, CubeTexture, WebGPURenderer } from 'three/webgpu';
import {
  Fn,
  builtin,
  cameraIndex,
  clamp,
  color,
  cubeTexture,
  float,
  mix,
  normalLocal,
  normalWorld,
  texture,
  uniform,
  uv,
  varying,
  vec2,
} from 'three/tsl';

import type { XrViewMode } from './detect';
import type { XrHardwareProfile } from './hardware';

export interface OffAxisStereoParams {
  /** Base camera world position. */
  position: Vector3;
  /** Base camera world quaternion (or direction basis derived from matrixWorld). */
  matrixWorld: Matrix4;
  /** Vertical field of view in degrees. */
  fovDeg: number;
  /** Viewport width / height aspect ratio. */
  aspect: number;
  near: number;
  far: number;
  /** Depth strength in [0, 1]. 0 = flat 2D, 0.65 = 3D movie cinema default, 1.0 = deep stereo. */
  depthStrength: number;
  /** Distance from camera to the zero-parallax screen plane in metres. Default: 4.5 m. */
  convergenceDistanceM?: number;
  /** The renderer's depth range (renderer.coordinateSystem); WebGL's when left out. */
  coordinateSystem?: CoordinateSystem;
  /** Maximum physical eye separation in metres (clamped to <= 0.065 m for vergence comfort). */
  maxEyeSeparationM?: number;
}

export interface StereoCameraPair {
  left: PerspectiveCamera;
  right: PerspectiveCamera;
  eyeSeparationM: number;
  convergenceDistanceM: number;
}

/** Comfort-capped maximum inter-ocular distance for virtual 3D-movie stereo windows. */
export const MAX_SAFE_STEREO_IPD_M = 0.065;
export const DEFAULT_CONVERGENCE_DISTANCE_M = 4.5;

const _rightAxis = new Vector3();

/**
 * Computes true off-axis (asymmetric frustum) stereoscopic left/right cameras
 * converged at `convergenceDistanceM` — the exact projection math used in 3D cinema
 * (zero toe-in keystone distortion, natural screen-plane zero parallax, gentle pop-out
 * for near objects and deep window recession for far objects).
 */
export function computeOffAxisStereoCameras(
  params: OffAxisStereoParams,
  outLeft = new PerspectiveCamera(),
  outRight = new PerspectiveCamera(),
): StereoCameraPair {
  const depthStrength = Math.min(1, Math.max(0, Number.isFinite(params.depthStrength) ? params.depthStrength : 0.65));
  const maxIpd = Math.min(
    MAX_SAFE_STEREO_IPD_M,
    Math.max(0, params.maxEyeSeparationM ?? MAX_SAFE_STEREO_IPD_M),
  );
  const eyeSeparationM = maxIpd * depthStrength;
  const halfIpd = eyeSeparationM * 0.5;
  const convergenceDistanceM = Math.max(
    params.near * 2,
    params.convergenceDistanceM ?? DEFAULT_CONVERGENCE_DISTANCE_M,
  );

  const fovRad = (params.fovDeg * Math.PI) / 180;
  const halfH = params.near * Math.tan(fovRad * 0.5);
  const halfW = halfH * Math.max(0.1, params.aspect);
  const frustumShift = (halfIpd * params.near) / convergenceDistanceM;

  // Camera right vector from column 0 of matrixWorld
  _rightAxis.setFromMatrixColumn(params.matrixWorld, 0).normalize();

  // Position left (-halfIpd) and right (+halfIpd) cameras with parallel viewing axes (no toe-in!)
  outLeft.matrixWorld.copy(params.matrixWorld);
  outLeft.position.copy(params.position).addScaledVector(_rightAxis, -halfIpd);
  outLeft.quaternion.setFromRotationMatrix(params.matrixWorld);
  outLeft.scale.set(1, 1, 1);
  outLeft.coordinateSystem = outRight.coordinateSystem = params.coordinateSystem ?? outLeft.coordinateSystem;
  outLeft.near = params.near;
  outLeft.far = params.far;
  outLeft.fov = params.fovDeg;
  outLeft.aspect = params.aspect;
  // Left camera sits at -halfIpd, so world point (0, 0, -conv) is at +halfIpd in left eye space:
  // shift frustum +frustumShift so (0, 0, -conv) lands at NDC x = 0.
  outLeft.projectionMatrix.makePerspective(
    -halfW + frustumShift,
    halfW + frustumShift,
    halfH,
    -halfH,
    params.near,
    params.far,
    params.coordinateSystem,
  );
  outLeft.projectionMatrixInverse.copy(outLeft.projectionMatrix).invert();
  outLeft.updateMatrixWorld(true);

  outRight.matrixWorld.copy(params.matrixWorld);
  outRight.position.copy(params.position).addScaledVector(_rightAxis, halfIpd);
  outRight.quaternion.setFromRotationMatrix(params.matrixWorld);
  outRight.scale.set(1, 1, 1);
  outRight.near = params.near;
  outRight.far = params.far;
  outRight.fov = params.fovDeg;
  outRight.aspect = params.aspect;
  outRight.projectionMatrix.makePerspective(
    -halfW - frustumShift,
    halfW - frustumShift,
    halfH,
    -halfH,
    params.near,
    params.far,
    params.coordinateSystem,
  );
  outRight.projectionMatrixInverse.copy(outRight.projectionMatrix).invert();
  outRight.updateMatrixWorld(true);

  return {
    left: outLeft,
    right: outRight,
    eyeSeparationM,
    convergenceDistanceM,
  };
}

export interface XrViewModeStageOptions {
  hardwareProfile?: XrHardwareProfile;
  initialMode?: XrViewMode;
  /** Stereoscopic 3D-movie depth strength in [0, 1]. Default: 0.65. */
  depthStrength?: number;
  /** Distance from viewer to the floating 3D-movie screen (metres, >= 2.5 m comfort floor). Default: 2.85 m. */
  screenDistanceM?: number;
  /** Width of the floating 3D-movie screen in metres. Default: 3.2 m (16:9 -> 1.8 m tall). */
  screenWidthM?: number;
  /** Radius of the 180° curved panoramic screen in metres (>= 2.5 m). Default: 2.85 m. */
  dome180RadiusM?: number;
}

export interface XrViewModeStage {
  readonly mode: XrViewMode;
  readonly depthStrength: number;
  readonly cinemaScale: number;
  readonly theaterScene: Scene;
  readonly leftTarget: RenderTarget;
  readonly rightTarget: RenderTarget;
  readonly cubeTarget: CubeRenderTarget;
  setMode: (mode: XrViewMode) => void;
  setDepthStrength: (strength: number) => void;
  /** Dynamic target resolution scale [0.65, 1.0] driven by XrPerformanceTuner mid-session. */
  setCinemaScale: (scale: number) => void;
  /** Attach an optional 2D canvas/image texture so 2D games get 3D-movie relief depth. */
  set2DSource: (tex: Texture | null) => void;
  /** Attach an optional external equirectangular 360° texture/video (skips live CubeCamera capture). */
  setExternal360Texture: (tex: Texture | null) => void;
  /**
   * Renders one frame of `worldScene` according to the active viewing mode:
   * - `regular` / `immersive`: renders `worldScene` directly (0 extra passes).
   * - `stereo-2d`: renders off-axis stereo pair into offscreen targets and draws the floating 3D movie theater.
   * - `cinema-180`: renders wide stereo pair onto the 180° wraparound curved cinema dome.
   * - `cinema-360`: updates live 360° cube capture (chip-throttled faces/frame) and draws the surrounding 360° dome.
   */
  render: (
    renderer: WebGPURenderer,
    worldScene: Scene,
    worldCamera: PerspectiveCamera,
    options?: { isPresenting?: boolean; is2DOnly?: boolean },
  ) => void;
  /** Pre-compile all theater / 180 / 360 shaders at startup so mode switches build zero shaders live. */
  precompile: (renderer: WebGPURenderer, camera: PerspectiveCamera) => Promise<void>;
  dispose: () => void;
}

function makeStereoEyeIsRightNode() {
  // Single TSL eye-selector working across WebGPU (`cameraIndex`), WebGL2 (`cameraIndex`),
  // AND WebGL2 `OVR_multiview2` (`gl_ViewID_OVR` passed to fragment via varying).
  const builderFn = Fn(
    ((builder: { camera?: { isMultiViewCamera?: boolean } }) =>
      builder?.camera?.isMultiViewCamera
        ? varying(builtin('gl_ViewID_OVR'), 'v_xrViewEyeId')
        : cameraIndex) as unknown as Parameters<typeof Fn>[0],
  ).once() as unknown as () => typeof cameraIndex;
  return float(builderFn()).greaterThan(0.5);
}

/**
 * Creates the multi-mode XR viewing stage usable by any Playkit 3D or 2D game.
 * Supports: Immersive (6DoF), 180° Curved, 360° Surround, 2D + 3D Depth (3D movie), and Regular.
 */
export function createXrViewModeStage(
  options: XrViewModeStageOptions = {},
): XrViewModeStage {
  const hw = options.hardwareProfile;
  const baseEyeW = hw?.cinema.stereoEyeWidth ?? 1280;
  const baseEyeH = hw?.cinema.stereoEyeHeight ?? 720;
  const cubeSize = hw?.cinema.cube360FaceSize ?? 384;
  const facesPerFrame = hw?.cinema.cube360FacesPerFrame ?? 2;

  let activeMode: XrViewMode = options.initialMode ?? 'immersive';
  let depthStrength = Math.min(
    1,
    Math.max(0, options.depthStrength ?? hw?.cinema.defaultDepthStrength ?? 0.65),
  );
  let cinemaScale = 1.0;

  const screenDist = Math.max(2.5, options.screenDistanceM ?? 2.85);
  const screenW = Math.max(1.8, options.screenWidthM ?? 3.2);
  const screenH = screenW * (9 / 16);
  const dome180Radius = Math.max(2.5, options.dome180RadiusM ?? 2.85);

  const rtOpts = {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    format: RGBAFormat,
    type: UnsignedByteType,
    generateMipmaps: false,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  };

  const leftTarget = new RenderTarget(baseEyeW, baseEyeH, rtOpts);
  const rightTarget = new RenderTarget(baseEyeW, baseEyeH, rtOpts);
  const cubeTarget = new CubeRenderTarget(cubeSize, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
  });
  const cubeCamera = new CubeCamera(0.1, 200, cubeTarget);
  let cubeInitialized = false;
  let cubeFaceCursor = 0;

  const leftCam = new PerspectiveCamera();
  const rightCam = new PerspectiveCamera();

  // Calm, dark Plajah theater room (stays rock-steady while head tracks -> zero vection!)
  const theaterScene = new Scene();
  const skyT = clamp(normalWorld.y.mul(0.8).add(0.2), 0.0, 1.0);
  theaterScene.backgroundNode = mix(color(0x0c0916), color(0x05040a), skyT);

  // Subtle dark theater floor so the player feels grounded (Stillness comfort principle)
  const theaterFloorGeo = new PlaneGeometry(24, 24);
  const theaterFloorMat = new MeshBasicNodeMaterial({
    color: 0x100c1c,
    toneMapped: false,
  });
  const theaterFloor = new Mesh(theaterFloorGeo, theaterFloorMat);
  theaterFloor.rotation.x = -Math.PI / 2;
  theaterFloor.position.y = 0;
  theaterFloor.name = 'PlajahXrTheaterFloor';
  theaterScene.add(theaterFloor);

  // Thin glowing Plajah cinema bezel around the floating 3D-movie screen
  const frameGeo = new PlaneGeometry(screenW + 0.08, screenH + 0.08);
  const frameMat = new MeshBasicNodeMaterial({
    color: 0x3b2658,
    toneMapped: false,
  });
  const screenFrame = new Mesh(frameGeo, frameMat);
  screenFrame.position.set(0, 1.55, -(screenDist + 0.012));
  screenFrame.name = 'PlajahXrCinemaFrame';
  theaterScene.add(screenFrame);

  // ── 1. Floating 3D-Movie Screen (`stereo-2d`) ───────────────────────────────
  const isRightEye = makeStereoEyeIsRightNode();
  const u2DDepthShift = uniform(0.0);
  const uUse2DRelief = uniform(0.0);

  let external2DTexture: Texture | null = null;
  let external360Texture: Texture | null = null;

  // a picture this renderer drew has its top row first; a loaded picture or canvas has not (2026-12-28: without this the dome and the film screen were upside down)
  const uOwnPicture = uniform(1.0);
  const baseUvNode = vec2(uv().x, mix(uv().y, float(1.0).sub(uv().y), uOwnPicture));
  const eyeSignNode = isRightEye.select(float(1.0), float(-1.0));
  const leftMainTexNode = texture(leftTarget.texture, baseUvNode);
  const rightMainTexNode = texture(rightTarget.texture, baseUvNode);

  // Compute subtle 2.5D relief UV shift from leftMainTexNode luminance + vertical depth cue
  const reliefLum = leftMainTexNode.r
    .mul(0.299)
    .add(leftMainTexNode.g.mul(0.587))
    .add(leftMainTexNode.b.mul(0.114));
  const reliefWeight = reliefLum
    .mul(0.65)
    .add(float(1.0).sub(uv().y).mul(0.35))
    .sub(0.45);
  const shiftedU = clamp(
    baseUvNode.x.add(eyeSignNode.mul(reliefWeight).mul(u2DDepthShift)),
    0.0,
    1.0,
  );
  const leftReliefTexNode = texture(
    leftTarget.texture,
    vec2(shiftedU, baseUvNode.y),
  );

  // True off-axis stereo for 3D games; 2.5D relief disparity for flat 2D canvases
  const stereoScreenColor = mix(
    isRightEye.select(rightMainTexNode, leftMainTexNode),
    leftReliefTexNode,
    uUse2DRelief,
  );

  const stereoScreenMat = new MeshBasicNodeMaterial({
    toneMapped: false,
  });
  stereoScreenMat.colorNode = stereoScreenColor;
  // Already tone-mapped + sRGB-encoded by the world pass (no double gamma!)
  stereoScreenMat.userData.bypassOutputTransform = true;

  const screenGeo = new PlaneGeometry(screenW, screenH);
  const stereoScreenMesh = new Mesh(screenGeo, stereoScreenMat);
  stereoScreenMesh.position.set(0, 1.55, -screenDist);
  stereoScreenMesh.name = 'PlajahXrStereo2DScreen';
  theaterScene.add(stereoScreenMesh);

  // ── 2. 180° Curved Wraparound Dome (`cinema-180`) ───────────────────────────
  // Open-ended cylinder spanning 180° (Math.PI) directly in front of the player (-Z).
  // CylinderGeometry theta=0 is +Z, so thetaStart = Math.PI/2 .. 3*Math.PI/2 wraps centered on -Z.
  const dome180Height = 2.65;
  const dome180Geo = new CylinderGeometry(
    dome180Radius,
    dome180Radius,
    dome180Height,
    48,
    1,
    true,
    Math.PI * 0.5,
    Math.PI,
  );
  // Flip horizontal UV inside cylinder so left-to-right matches the viewer's perspective
  const uvAttr = dome180Geo.getAttribute('uv');
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setX(i, 1 - uvAttr.getX(i));
  }
  uvAttr.needsUpdate = true;

  const dome180Mat = new MeshBasicNodeMaterial({
    side: BackSide,
    toneMapped: false,
  });
  dome180Mat.colorNode = stereoScreenColor;
  dome180Mat.userData.bypassOutputTransform = true;

  const dome180Mesh = new Mesh(dome180Geo, dome180Mat);
  dome180Mesh.position.set(0, 1.55, 0);
  dome180Mesh.name = 'PlajahXrDome180';
  theaterScene.add(dome180Mesh);

  // ── 3. 360° Full Surround Sphere (`cinema-360`) ─────────────────────────────
  const dome360Geo = new SphereGeometry(18, 40, 28);
  const dome360CubeMat = new MeshBasicNodeMaterial({
    side: BackSide,
    toneMapped: false,
  });
  dome360CubeMat.colorNode = cubeTexture(
    cubeTarget.texture as unknown as CubeTexture,
    normalLocal,                                                          // the way the player looks; the opposite put the ground overhead (2026-12-28)
  );
  dome360CubeMat.userData.bypassOutputTransform = true;

  const dome360EquirectMat = new MeshBasicNodeMaterial({
    side: BackSide,
    toneMapped: false,
  });

  const dome360Mesh = new Mesh(dome360Geo, dome360CubeMat);
  dome360Mesh.position.set(0, 1.55, 0);
  dome360Mesh.name = 'PlajahXrDome360';
  theaterScene.add(dome360Mesh);

  // Keep reference to DoubleSide clean if unused
  void DoubleSide;

  const syncVisibility = () => {
    const isStereo2D = activeMode === 'stereo-2d';
    const is180 = activeMode === 'cinema-180';
    const is360 = activeMode === 'cinema-360';

    stereoScreenMesh.visible = isStereo2D;
    screenFrame.visible = isStereo2D;
    dome180Mesh.visible = is180;
    dome360Mesh.visible = is360;
    theaterFloor.visible = isStereo2D || is180;

    u2DDepthShift.value = 0.011 * depthStrength;
  };
  syncVisibility();

  const updateTargetSize = () => {
    const w = Math.max(320, Math.round(baseEyeW * cinemaScale));
    const h = Math.max(180, Math.round(baseEyeH * cinemaScale));
    if (leftTarget.width !== w || leftTarget.height !== h) {
      leftTarget.setSize(w, h);
      rightTarget.setSize(w, h);
    }
  };

  const renderCube360 = (
    renderer: WebGPURenderer,
    worldScene: Scene,
    worldCamera: PerspectiveCamera,
  ) => {
    if (external360Texture) return;
    worldCamera.updateMatrixWorld();
    cubeCamera.position.setFromMatrixPosition(worldCamera.matrixWorld);
    cubeCamera.updateMatrixWorld(true);

    if (!cubeInitialized || facesPerFrame >= 6) {
      cubeCamera.update(renderer, worldScene);
      cubeInitialized = true;
      return;
    }

    // Qualcomm XR TBDR optimization: update 2 cube faces per frame round-robin
    // after initial full capture so 360° surround stays live at 72 Hz.
    const prevTarget = renderer.getRenderTarget();
    const prevFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;

    const faceCams = cubeCamera.children as PerspectiveCamera[];
    for (let i = 0; i < facesPerFrame; i++) {
      const faceIdx = (cubeFaceCursor + i) % 6;
      renderer.setRenderTarget(cubeTarget, faceIdx, 0);
      renderer.render(worldScene, faceCams[faceIdx]);
    }
    cubeFaceCursor = (cubeFaceCursor + facesPerFrame) % 6;

    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    renderer.xr.enabled = prevXr;
  };

  return {
    get mode() {
      return activeMode;
    },
    get depthStrength() {
      return depthStrength;
    },
    get cinemaScale() {
      return cinemaScale;
    },
    theaterScene,
    leftTarget,
    rightTarget,
    cubeTarget,
    setMode(mode: XrViewMode) {
      activeMode = mode;
      if (mode === 'cinema-360') {
        cubeInitialized = false;
      }
      syncVisibility();
    },
    setDepthStrength(strength: number) {
      depthStrength = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0.65));
      u2DDepthShift.value = 0.011 * depthStrength;
    },
    setCinemaScale(scale: number) {
      const clamped = Math.min(1.0, Math.max(0.65, Number.isFinite(scale) ? scale : 1.0));
      if (Math.abs(clamped - cinemaScale) < 0.01) return;
      cinemaScale = clamped;
      updateTargetSize();
    },
    set2DSource(tex: Texture | null) {
      external2DTexture = tex;
      if (tex) {
        tex.colorSpace = SRGBColorSpace;
        leftMainTexNode.value = tex;
        leftReliefTexNode.value = tex;
        uUse2DRelief.value = 1.0;
        uOwnPicture.value = 0.0;
        stereoScreenMat.userData.bypassOutputTransform = false;
        dome180Mat.userData.bypassOutputTransform = false;
      } else {
        uOwnPicture.value = 1.0;
        leftMainTexNode.value = leftTarget.texture;
        leftReliefTexNode.value = leftTarget.texture;
        uUse2DRelief.value = 0.0;
        stereoScreenMat.userData.bypassOutputTransform = true;
        dome180Mat.userData.bypassOutputTransform = true;
      }
    },
    setExternal360Texture(tex: Texture | null) {
      external360Texture = tex;
      if (tex) {
        tex.colorSpace = SRGBColorSpace;
        dome360EquirectMat.map = tex;
        dome360EquirectMat.needsUpdate = true;
        dome360Mesh.material = dome360EquirectMat;
      } else {
        dome360Mesh.material = dome360CubeMat;
      }
    },
    render(renderer, worldScene, worldCamera, renderOpts) {
      // Direct path: full 6DoF Immersive VR or Regular flat screen -> ZERO extra passes!
      if (activeMode === 'regular' || activeMode === 'immersive') {
        renderer.render(worldScene, worldCamera);
        return;
      }

      const is2DOnly = Boolean(renderOpts?.is2DOnly || external2DTexture);

      if (activeMode === 'cinema-360') {
        renderCube360(renderer, worldScene, worldCamera);
        renderer.render(theaterScene, worldCamera);
        return;
      }

      // `stereo-2d` (3D movie screen) or `cinema-180` (180° curved dome)
      if (!is2DOnly) {
        uUse2DRelief.value = 0.0;
        worldCamera.updateMatrixWorld();

        const is180 = activeMode === 'cinema-180';
        const fovDeg = is180 ? 82 : worldCamera.fov;
        const aspect = is180 ? 2.15 : screenW / screenH;
        const worldPos = new Vector3().setFromMatrixPosition(worldCamera.matrixWorld);

        computeOffAxisStereoCameras(
          {
            position: worldPos,
            matrixWorld: worldCamera.matrixWorld,
            coordinateSystem: renderer.coordinateSystem,
            fovDeg,
            aspect,
            near: worldCamera.near,
            far: worldCamera.far,
            depthStrength,
            convergenceDistanceM: DEFAULT_CONVERGENCE_DISTANCE_M,
          },
          leftCam,
          rightCam,
        );

        const prevTarget = renderer.getRenderTarget();
        const prevXr = renderer.xr.enabled;
        renderer.xr.enabled = false;

        renderer.setRenderTarget(leftTarget);
        renderer.render(worldScene, leftCam);

        if (depthStrength > 0.001) {
          renderer.setRenderTarget(rightTarget);
          renderer.render(worldScene, rightCam);
        } else {
          // Depth off: copy-free reuse by rendering same view only once when 2D flat requested
          renderer.setRenderTarget(rightTarget);
          renderer.render(worldScene, leftCam);
        }

        renderer.setRenderTarget(prevTarget);
        renderer.xr.enabled = prevXr;
      }

      renderer.render(theaterScene, worldCamera);
    },
    async precompile(renderer, camera) {
      stereoScreenMesh.visible = true;
      screenFrame.visible = true;
      dome180Mesh.visible = true;
      dome360Mesh.visible = true;
      theaterFloor.visible = true;
      try {
        await renderer.compileAsync(theaterScene, camera);
      } finally {
        syncVisibility();
      }
    },
    dispose() {
      leftTarget.dispose();
      rightTarget.dispose();
      cubeTarget.dispose();
      theaterFloorGeo.dispose();
      theaterFloorMat.dispose();
      frameGeo.dispose();
      frameMat.dispose();
      screenGeo.dispose();
      stereoScreenMat.dispose();
      dome180Geo.dispose();
      dome180Mat.dispose();
      dome360Geo.dispose();
      dome360CubeMat.dispose();
      dome360EquirectMat.dispose();
    },
  };
}
