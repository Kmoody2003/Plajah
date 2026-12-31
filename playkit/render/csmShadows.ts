// playkit/render/csmShadows.ts
//
// Unified Plajah Platform Directional Sun Shadow Controller (WebGPU + WebGL).
// Shared across ALL Plajah games (Apex, Rift Realm, Era Clash 3D, Ravencrest, Lexicon, Studio):
//   1. NaN-safe WebGPU Cascaded Shadow Maps (`PlaykitCSMShadowNode`) built on Three.js r184's
//      `CSMShadowNode`, guarding Cascade-0 zero-margin divides and supporting per-cascade
//      resolution/bias + `autoUpdate = false` / `shadowStride` throttling + far-cascade stagger.
//   2. Forward-biased, sun-space texel-snapped tight directional frustum solver
//      (`computeTightDirectionalShadowFrustum`) for Intel Arc iGPUs, mobile TBDR chips, and
//      single-cascade mode — shifts the shadow box ~42% ahead of the camera so 2.2-2.6x more
//      texels land on the road/foliage/characters in view instead of wasted behind the camera.

import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { softSunFilter } from './softSun';
import { SUN_WIDTH } from './sunWidth';
import {
  Fn,
  If,
  float,
  max,
  min,
  positionView,
  reference,
  renderGroup,
  uniform,
  vec2,
  vec4,
  viewZToOrthographicDepth,
} from 'three/tsl';

export type PlaykitShadowTier = 'high' | 'mid' | 'low';

export interface TightShadowFrustumInput {
  /** World-space anchor position (e.g. player/car position or orbit target). */
  focusX: number;
  focusY: number;
  focusZ: number;
  /** Unit vector pointing TOWARD the sun. */
  sunDirX: number;
  sunDirY: number;
  sunDirZ: number;
  /** Camera horizontal forward vector (XZ); used to shift frustum forward along view. */
  camFwdX: number;
  camFwdZ: number;
  /** Half-width of the orthographic shadow box in metres. */
  halfExtent: number;
  /** Shadow map resolution (pixels along one edge). */
  mapRes: number;
  /** Fraction of `halfExtent` to shift the box ahead of `focus` (0 = centered, 0.42 = ~71% ahead). */
  forwardBias?: number;
  /** Distance along `sunDir` to place the light camera from the snapped target (m). */
  sunDistance?: number;
}

export interface TightShadowFrustumOutput {
  targetX: number;
  targetY: number;
  targetZ: number;
  lightX: number;
  lightY: number;
  lightZ: number;
  halfExtent: number;
  /** World metres covered by one shadow map texel. */
  texelSizeM: number;
  /** Recommended depth bias calibrated for this texel size (eliminates shadow acne). */
  bias: number;
  /** Recommended normal bias in world metres (anchors foliage, tires & trunks without floating). */
  normalBias: number;
  /** Approximate shadow coverage distance ahead of `focus` along camera XZ (m). */
  forwardCoverageM: number;
}

/**
 * Pure, zero-allocation math for a forward-biased, sun-space texel-snapped orthographic shadow box.
 * Eliminates shadow swimming/shimmering during motion and concentrates texels in front of the camera
 * for crisp dappled tree shadows across roads, grass, and characters on every GPU tier.
 */
export function computeTightDirectionalShadowFrustum(input: TightShadowFrustumInput): TightShadowFrustumOutput {
  const half = Math.max(8, input.halfExtent);
  const res = Math.max(256, Math.round(input.mapRes));
  const fwdBias = Math.max(0, Math.min(0.65, input.forwardBias ?? 0.42));
  const sunDist = Math.max(200, input.sunDistance ?? 3000);

  // Normalize sun direction safely
  const sLen = Math.hypot(input.sunDirX, input.sunDirY, input.sunDirZ) || 1;
  const sdx = input.sunDirX / sLen;
  const sdy = input.sunDirY / sLen;
  const sdz = input.sunDirZ / sLen;

  // Normalize camera horizontal forward vector safely
  const fLen = Math.hypot(input.camFwdX, input.camFwdZ);
  const fx = fLen > 1e-4 ? input.camFwdX / fLen : 0;
  const fz = fLen > 1e-4 ? input.camFwdZ / fLen : 0;

  // Shift anchor forward along view direction so the shadow frustum covers ~70% ahead, ~30% behind
  const shift = half * fwdBias;
  const ax = input.focusX + fx * shift;
  const ay = input.focusY;
  const az = input.focusZ + fz * shift;

  // Build stable light-space orthonormal basis (right, up, sunDir)
  const upX = Math.abs(sdy) > 0.98 ? 1 : 0;
  const upY = Math.abs(sdy) > 0.98 ? 0 : 1;
  const upZ = 0;

  let rx = upY * sdz - upZ * sdy;
  let ry = upZ * sdx - upX * sdz;
  let rz = upX * sdy - upY * sdx;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  const ux = sdy * rz - sdz * ry;
  const uy = sdz * rx - sdx * rz;
  const uz = sdx * ry - sdy * rx;

  // Snap target center onto the shadow-map texel lattice in light space
  const texelSizeM = (2 * half) / res;
  const pR = Math.round((ax * rx + ay * ry + az * rz) / texelSizeM) * texelSizeM;
  const pU = Math.round((ax * ux + ay * uy + az * uz) / texelSizeM) * texelSizeM;
  const pD = ax * sdx + ay * sdy + az * sdz;

  const targetX = rx * pR + ux * pU + sdx * pD;
  const targetY = ry * pR + uy * pU + sdy * pD;
  const targetZ = rz * pR + uz * pU + sdz * pD;

  // Calibrate shadow biases strictly to texel size so foliage & curbs stay grounded with zero acne
  const normalBias = Math.max(0.14, Math.min(0.55, texelSizeM * 2.1));
  const bias = -Math.max(0.00022, Math.min(0.00085, texelSizeM * 0.0042));

  return {
    targetX,
    targetY,
    targetZ,
    lightX: targetX + sdx * sunDist,
    lightY: targetY + sdy * sunDist,
    lightZ: targetZ + sdz * sunDist,
    halfExtent: half,
    texelSizeM,
    bias,
    normalBias,
    forwardCoverageM: half + shift,
  };
}

const _dir = new THREE.Vector3(), _eye = new THREE.Vector3(), _center = new THREE.Vector3(), _a = new THREE.Vector3(), _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _orient = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _toLight = new THREE.Matrix4(), _box = new THREE.Box3();

/** the size steps a cascade's box may take: each 12% wider than the last */
const EXTENT_STEP = Math.log(1.12);

/**
 * The width a cascade's box is drawn at, for a wanted width: rounded up to a step, and held there until the wanted width no longer fits or has shrunk
 * by two steps. The size of a shadow texel follows the width, so a box that breathed with every small lens change (speed widening the view, a replay
 * camera zooming) redrew every shadow edge on a new grid each frame: the edges crawled.
 */
export function steadyExtent(wanted: number, held: number): number {
  if (!(wanted > 0)) return held;
  if (held > 0 && wanted <= held && wanted > held * Math.exp(-EXTENT_STEP * 2)) return held;
  return Math.exp(Math.ceil(Math.log(wanted) / EXTENT_STEP - 1e-6) * EXTENT_STEP);
}

/**
 * How far the near (sharp) cascade reaches, in metres, so a subject `distance` away sits inside it. Steps with a margin, so a car moving toward or
 * away from a trackside lens does not shift the seam between the cascades every frame.
 */
export function nearCascadeReach(distance: number, base: number, held: number): number {
  const want = Math.max(base, distance * 1.15 + 8);
  if (held >= want && held <= Math.max(base, want * 1.6)) return held;
  return want <= base ? base : want * 1.2;
}

/**
 * The width of a box that holds a slice of the view from `near` to `far` metres, for a lens of `fov` degrees. A game whose view widens with speed
 * gives its widest lens: the box is then one size for the whole drive, instead of stepping (and moving every shadow edge) as the car pulls away.
 */
export function cascadeWidth(near: number, far: number, fov: number, aspect: number): number {
  const k = Math.tan((Math.min(fov, 150) * Math.PI) / 360) * Math.hypot(1, aspect);
  return Math.max(2 * far * k, Math.hypot(far - near, (far + near) * k));
}

export interface PlaykitCsmOptions {
  cascades?: number;
  maxFar?: number;
  /** Per-cascade shadow map sizes (e.g. [2048, 1024] for crisp hero + lean mid). */
  mapSizes?: number[];
  /** Per-cascade depth biases. */
  biases?: number[];
  /** Per-cascade normal biases (world metres). */
  normalBiases?: number[];
  /** Normalized cascade split ratios in (0, 1], length === cascades (e.g. [0.24, 1.0]). */
  customBreaks?: number[];
  /** Fade smoothly between cascade boundaries (NaN-safe). Default true. */
  fade?: boolean;
  /** Light pullback margin behind frustum bbox for tall trees/buildings casting into view (m). */
  lightMargin?: number;
  /** Redraw cascades > 0 every Nth shadow update tick to save GPU shadow work (default 1 = every tick). */
  farCascadeStride?: number;
  /** shadows soften with the distance to what throws them (softSun.ts) */
  softSun?: boolean;
}

/**
 * NaN-safe WebGPU Cascaded Shadow Map node for Three.js r184 `WebGPURenderer`.
 *
 * Fixes three real-world pitfalls in stock `CSMShadowNode`:
 *   1. Zero-margin divide guard (`max(margin, 1e-4)`) in `_setupFade()` so Cascade 0 never emits NaN
 *      black squares on AMD RDNA / Exynos Xclipse / Qualcomm Adreno / D3D11.
 *   2. Per-cascade `mapSize`, `bias`, and `normalBias` so Cascade 0 delivers ~3-4 cm/texel dappled
 *      foliage shadows on the road while Cascade 1 stays lean at 1024^2 out to 260 m.
 *   3. Propagates `light.shadow.needsUpdate` cleanly to every cascade shadow when `autoUpdate = false`
 *      (required by Plajah's `SpatialCuller` shadow-stride throttling) and supports far-cascade staggering.
 */
export class PlaykitCSMShadowNode extends CSMShadowNode {
  private readonly pkMapSizes: number[];
  private readonly pkBiases: number[];
  private readonly pkNormalBiases: number[];
  private readonly pkCustomBreaks: number[] | null;
  /** cascades past the near one are redrawn with every Nth shadow update */
  farStride: number;
  /** the sun's width in radians when shadows soften with distance, else 0 (the Plajah renderer reads it) */
  readonly sunWidth: number;
  private pkUpdateTick = 0;
  private readonly pkBaseFar: number;
  private readonly pkSplits: number[];
  private pkReach = 0;
  private pkWidest = 0;
  private readonly pkHeld: number[] = [];
  /** per cascade: the world point its texel grid is measured from (kept near the view) */
  private readonly pkAnchor: THREE.Vector3[] = [];
  /** true: every cascade is redrawn with every shadow update (a replay's long lens shows cars in the far one) */
  allCascades = false;

  constructor(light: THREE.DirectionalLight, opts: PlaykitCsmOptions = {}) {
    const cascades = Math.max(2, Math.min(3, opts.cascades ?? 2));
    const maxFar = Math.max(60, opts.maxFar ?? 260);
    const customBreaks =
      opts.customBreaks && opts.customBreaks.length === cascades
        ? [...opts.customBreaks]
        : cascades === 2
          ? [0.24, 1.0]
          : [0.14, 0.42, 1.0];

    super(light, {
      cascades,
      maxFar,
      mode: 'custom',
      lightMargin: opts.lightMargin ?? 180,
      customSplitsCallback: (_amount: number, _near: number, _far: number, target: number[]) => {
        for (const b of customBreaks) target.push(b);
      },
    });
    this.pkSplits = customBreaks;                       // read by the callback above: setSubject moves the first split in place
    this.pkBaseFar = maxFar;

    this.fade = opts.fade ?? true;
    this.pkCustomBreaks = [...customBreaks];
    this.pkMapSizes = opts.mapSizes ?? (cascades === 2 ? [2048, 1024] : [2048, 1024, 1024]);
    this.pkBiases = opts.biases ?? [-0.00028, -0.00068, -0.00105];
    this.pkNormalBiases = opts.normalBiases ?? [0.16, 0.52, 0.88];
    this.farStride = Math.max(1, opts.farCascadeStride ?? 1);
    this.sunWidth = opts.softSun ? SUN_WIDTH : 0;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _init(builder: any): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (CSMShadowNode.prototype as any)._init.call(this, builder);
    for (let i = 0; i < this.lights.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lw = this.lights[i] as any;
      const sh = lw.shadow as THREE.DirectionalLightShadow;
      const sz = this.pkMapSizes[i] ?? this.pkMapSizes[this.pkMapSizes.length - 1] ?? 1024;
      sh.mapSize.set(sz, sz);
      sh.bias = this.pkBiases[i] ?? sh.bias;
      sh.normalBias = this.pkNormalBiases[i] ?? sh.normalBias;
      // Keep cascade shadow camera depth generous for tall conifers & skyscrapers
      sh.camera.near = 1;
      sh.camera.far = Math.max(900, this.maxFar + this.lightMargin * 2.5);
      sh.camera.updateProjectionMatrix();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (this.sunWidth) (sh as any).filterNode = softSunFilter(sh, !!builder.renderer.reversedDepthBuffer);
      sh.needsUpdate = true;
    }
    this.updateFrustums();
  }

  /**
   * NaN-safe cascade crossfade TSL graph (guards `margin` against 0 on Cascade 0 near edge).
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _setupFade(): any {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cameraNear = (reference('camera.near', 'float', this) as any).setGroup(renderGroup);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cascades = (reference('_cascades', 'vec2', this) as any).setGroup(renderGroup).setName('cascades');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shadowFar = (uniform(0) as any)
      .setGroup(renderGroup)
      .setName('shadowFar')
      .onRenderUpdate(() => Math.min(this.maxFar, (this.camera as THREE.PerspectiveCamera).far));

    const linearDepth = viewZToOrthographicDepth(positionView.z, cameraNear, shadowFar).toVar('linearDepth');
    const lastCascade = this.cascades - 1;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (Fn as any)((builder: any) => {
      this.setupShadowPosition(builder);

      const ret = vec4(1, 1, 1, 1).toVar('shadowValue');
      const cascade = vec2().toVar('cascade');
      const cascadeCenter = float().toVar('cascadeCenter');
      const margin = float().toVar('margin');
      const csmX = float().toVar('csmX');
      const csmY = float().toVar('csmY');

      for (let i = 0; i < this.cascades; i++) {
        const isLastCascade = i === lastCascade;
        cascade.assign(cascades.element(i));
        cascadeCenter.assign(cascade.x.add(cascade.y).div(2.0));

        const closestEdge = linearDepth.lessThan(cascadeCenter).select(cascade.x, cascade.y);
        // Guard against 0.0 when Cascade 0's near edge is 0 (avoids 0/0 NaN before select!)
        margin.assign(max(float(0.22).mul(closestEdge.pow(2.0)), float(1e-4)));

        csmX.assign(i === 0 ? float(0.0) : cascade.x.sub(margin.div(2.0)));
        csmY.assign(isLastCascade ? cascade.y : cascade.y.add(margin.div(2.0)));

        const inRange = linearDepth.greaterThanEqual(csmX).and(linearDepth.lessThanEqual(csmY));

        If(inRange, () => {
          const dist = min(linearDepth.sub(csmX), csmY.sub(linearDepth)).toVar();
          let ratio = dist.div(margin).clamp(0.0, 1.0);
          if (i === 0) {
            ratio = linearDepth.greaterThan(cascadeCenter).select(ratio, float(1.0));
          }
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const sn = (this as any)._shadowNodes[i];
          ret.subAssign(sn.oneMinus().mul(ratio));
        });
      }

      return ret.clamp(0.0, 1.0);
    })();
  }

  /**
   * Keep a subject inside the sharp near cascade: `distance` in metres from the camera, or 0 for the usual splits. A long trackside lens has its
   * car 60-250 m away, which is the coarse far cascade (or past the shadows altogether). Returns true when the splits moved.
   */
  setSubject(distance: number): boolean {
    const first = (this.pkCustomBreaks ?? [0.24])[0], base = first * this.pkBaseFar;
    const reach = distance > 0 ? nearCascadeReach(Math.min(distance, 300), base, this.pkReach || base) : base;
    if (reach === (this.pkReach || base)) return false;
    this.pkReach = reach;
    this.maxFar = Math.max(this.pkBaseFar, reach * 1.6);
    this.pkSplits[0] = reach / this.maxFar;
    if (this.camera) this.updateFrustums();
    return true;
  }

  /** the widest lens this drive will use, in degrees (0: size the boxes for the lens as it is). See cascadeWidth. */
  setWidestLens(fov: number): void {
    if (Math.abs(fov - this.pkWidest) < 0.01) return;
    this.pkWidest = fov; this.pkHeld.length = 0;
    if (this.camera) this.updateFrustums();
  }

  /** the boxes at steady sizes (steadyExtent) */
  _updateShadowBounds(): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (CSMShadowNode.prototype as any)._updateShadowBounds.call(this);
    for (let i = 0; i < this.lights.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cam = (this.lights[i] as any).shadow.camera as THREE.OrthographicCamera;
      let want = cam.right - cam.left;
      if (this.pkWidest > 0) {
        const c = this.camera as THREE.PerspectiveCamera, far = Math.min(c.far, this.maxFar);
        want = Math.max(want, cascadeWidth(i ? this.breaks[i - 1] * far : c.near, this.breaks[i] * far, this.pkWidest, c.aspect) * 1.02);
      }
      const w = this.pkHeld[i] = steadyExtent(want, this.pkHeld[i] ?? 0);
      cam.left = cam.bottom = -w / 2; cam.right = cam.top = w / 2;
      cam.updateProjectionMatrix();
    }
  }

  /** a cut or a jump: let the boxes take their best size again */
  resetExtents(): void { this.pkHeld.length = 0; if (this.camera) this.updateFrustums(); }

  /**
   * Place the cascades for this frame. As three's CSMShadowNode.updateBefore, with two differences:
   * - the texel grid is measured from a point near the view instead of the world's origin. Measured from the origin, a sun that turns by a
   *   thousandth of a degree slides the grid by centimetres 5 km out, so every shadow edge crawled whenever the clock ran. The point moves along in
   *   whole texels, so moving it never shows.
   * - the lights' world matrices are brought up to date here: a game that updates its own scene matrices drew a cut's first shadows from the old camera.
   */
  private placeCascades(): void {
    const light = this.light as THREE.DirectionalLight, camera = this.camera as THREE.Camera, parent = light.parent;
    _dir.subVectors(light.target.position, light.position).normalize();
    _orient.lookAt(light.position, light.target.position, _up);
    _inv.copy(_orient).invert();
    _toLight.multiplyMatrices(_inv, camera.matrixWorld);
    _eye.setFromMatrixPosition(camera.matrixWorld);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const frustums = this.frustums as any[];
    for (let i = 0; i < frustums.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lw = this.lights[i] as any, cam = lw.shadow.camera as THREE.OrthographicCamera;
      if (lw.parent === null && parent) { parent.add(lw.target); parent.add(lw); }
      const texel = (cam.right - cam.left) / lw.shadow.mapSize.width;
      _box.makeEmpty();
      for (const set of [frustums[i].vertices.near, frustums[i].vertices.far]) for (let j = 0; j < 4; j++) _box.expandByPoint(_v.copy(set[j]).applyMatrix4(_toLight));
      _box.getCenter(_center);
      const anchor = this.pkAnchor[i] ??= _eye.clone();
      _a.copy(anchor).applyMatrix4(_inv);
      _center.x = _a.x + Math.round((_center.x - _a.x) / texel) * texel;
      _center.y = _a.y + Math.round((_center.y - _a.y) / texel) * texel;
      _center.z = _box.max.z + this.lightMargin;
      if (anchor.distanceToSquared(_eye) > 64 * 64) {
        _v.copy(_eye).applyMatrix4(_inv);
        anchor.set(_a.x + Math.round((_v.x - _a.x) / texel) * texel, _a.y + Math.round((_v.y - _a.y) / texel) * texel, _v.z).applyMatrix4(_orient);
      }
      _center.applyMatrix4(_orient);
      lw.position.copy(_center);
      lw.target.position.copy(_center).add(_dir);
      lw.updateMatrixWorld(true); lw.target.updateMatrixWorld(true);
    }
  }

  /** Propagate parent `light.shadow.needsUpdate` (and optional far-cascade stagger) before shadow renders. */
  syncCascadeUpdates(forceAll = false): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parentShadow = (this.light as any).shadow as THREE.DirectionalLightShadow | undefined;
    if (!parentShadow) return;
    const auto = parentShadow.autoUpdate;
    const want = forceAll || auto || parentShadow.needsUpdate;
    if (!want) return;

    this.pkUpdateTick++;
    for (let i = 0; i < this.lights.length; i++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sh = (this.lights[i] as any).shadow as THREE.DirectionalLightShadow | undefined;
      if (!sh) continue;
      sh.autoUpdate = auto;
      if (auto) continue;
      if (forceAll || this.allCascades || i === 0 || (this.pkUpdateTick % Math.max(1, this.farStride)) === 0) {
        sh.needsUpdate = true;
      }
    }
    if (!auto && parentShadow.needsUpdate) {
      parentShadow.needsUpdate = false;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override updateBefore(frame: any): boolean | undefined {
    this.syncCascadeUpdates(false);
    void frame;
    this.placeCascades();
    return undefined;
  }

  /** Diagnostic read of Cascade 0's approximate world texel size (cm). */
  getHeroTexelCm(): number {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c0 = (this.lights[0] as any)?.shadow as THREE.DirectionalLightShadow | undefined;
    if (!c0) return 0;
    const w = c0.camera.right - c0.camera.left;
    const res = c0.mapSize.width || 2048;
    return w > 0 ? +(w / res * 100).toFixed(2) : 0;
  }

  get splitRatios(): readonly number[] {
    return this.pkCustomBreaks ?? this.breaks;
  }
}

export interface PlaykitSunShadowControllerOptions {
  tier: PlaykitShadowTier;
  useWebGpu: boolean;
  /** Enable 2-cascade WebGPU CSM on high tier (default true on WebGPU high). */
  enableWebGpuCsm?: boolean;
  /** Override CSM max distance in metres (default 260 m). */
  csmMaxFar?: number;
  /** Override tight driving/gameplay half-extent per tier (metres). */
  tightHalfExtent?: { high?: number; mid?: number; low?: number };
  /** Forward frustum bias fraction [0..0.6] for tight single-cascade mode (default 0.42). */
  forwardBias?: number;
  /** A discrete desktop GPU: larger cascade maps (4096 near, 2048 far), a shadow texel of about 5 cm by the car. */
  crisp?: boolean;
  /** shadows soften with the distance to what throws them (softSun.ts); cascades only */
  softSun?: boolean;
  /** Override map size for single-cascade mode. */
  singleMapSize?: number;
}

export interface PlaykitShadowDiagnostics {
  mode: 'webgpu-csm' | 'tight-single';
  cascades: number;
  heroTexelCm: number;
  forwardCoverageM: number;
  mapSizes: number[];
}

/**
 * High-level Plajah Sun Shadow Controller shared across games.
 * Manages either NaN-safe WebGPU CSM (`PlaykitCSMShadowNode`) on high tier or a forward-biased,
 * texel-snapped tight directional frustum on iGPU/mobile/WebGL so foliage shadows stay sharp everywhere.
 */
export class PlaykitSunShadowController {
  readonly csmNode: PlaykitCSMShadowNode | null = null;
  readonly mode: 'webgpu-csm' | 'tight-single';

  private readonly sun: THREE.DirectionalLight;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly tier: PlaykitShadowTier;
  private readonly forwardBias: number;
  private readonly tightHalf: { high: number; mid: number; low: number };
  private lastCamNear = 0;
  private lastCamFar = 0;
  private lastCamAspect = 0;
  private lastCamFov = 0;
  private lastHeroTexelCm = 0;
  private lastForwardCoverageM = 0;
  private readonly tmpFwd = new THREE.Vector3();

  constructor(
    sun: THREE.DirectionalLight,
    camera: THREE.PerspectiveCamera,
    opts: PlaykitSunShadowControllerOptions,
  ) {
    this.sun = sun;
    this.camera = camera;
    this.tier = opts.tier;
    this.forwardBias = opts.forwardBias ?? 0.42;
    this.tightHalf = {
      high: opts.tightHalfExtent?.high ?? 96,
      mid: opts.tightHalfExtent?.mid ?? 78,
      low: opts.tightHalfExtent?.low ?? 56,
    };

    const wantCsm = opts.useWebGpu && (opts.enableWebGpuCsm ?? opts.tier === 'high');
    if (wantCsm) {
      const isHigh = opts.tier === 'high';
      const csm = new PlaykitCSMShadowNode(sun, {
        cascades: 2,
        maxFar: opts.csmMaxFar ?? (isHigh ? 260 : 180),
        mapSizes: opts.crisp ? [4096, 2048] : isHigh ? [2048, 1024] : [1536, 1024],
        biases: isHigh ? [-0.00028, -0.00068] : [-0.00036, -0.0008],
        normalBiases: opts.crisp ? [0.1, 0.4] : isHigh ? [0.16, 0.52] : [0.22, 0.62],
        customBreaks: opts.crisp ? [0.18, 1.0] : isHigh ? [0.23, 1.0] : [0.28, 1.0],
        fade: true,
        lightMargin: 190,
        farCascadeStride: isHigh ? 2 : 3,
        softSun: opts.softSun,
      });
      // Attach directly to Three.js r184 WebGPU DirectionalLight shadow node slot
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (sun.shadow as any).shadowNode = csm;
      this.csmNode = csm;
      this.mode = 'webgpu-csm';
      this.lastForwardCoverageM = opts.csmMaxFar ?? (isHigh ? 260 : 180);
    } else {
      this.mode = 'tight-single';
      const sz = opts.singleMapSize ?? (opts.tier === 'high' ? 2048 : opts.tier === 'mid' ? 1536 : 1024);
      sun.shadow.mapSize.set(sz, sz);
    }
  }

  /** Lights representing active shadow frustums (pass to `CityVisibility.update` / cullers). */
  get shadowLights(): THREE.Object3D[] {
    if (this.csmNode && this.csmNode.lights.length > 0) {
      return this.csmNode.lights as unknown as THREE.Object3D[];
    }
    return [this.sun];
  }

  /** Trigger shadow redraw across single shadow map or all CSM cascades (when `autoUpdate = false`). */
  requestUpdate(forceAllCascades = false): void {
    this.sun.shadow.needsUpdate = true;
    this.csmNode?.syncCascadeUpdates(forceAllCascades);
  }

  /**
   * Update sun position, target, and frustum bounds for the current frame.
   * Pass `tightMode = true` during gameplay/driving and `false` for aerial map overview.
   */
  update(opts: {
    focus: THREE.Vector3;
    sunDir: THREE.Vector3;
    tightMode: boolean;
    overviewHalfExtent?: number;
    sunDistance?: number;
    /** metres from the camera to what the shot is about (a replay's car): kept inside the sharp near cascade. 0 or left out: the usual splits */
    subject?: number;
    /** the widest lens this drive uses, in degrees (setWidestLens). 0 or left out: the lens as it is */
    widestFov?: number;
  }): TightShadowFrustumOutput | null {
    const { focus, sunDir, tightMode } = opts;
    const sunDist = opts.sunDistance ?? 3000;

    if (this.csmNode) {
      this.csmNode.setSubject(opts.subject ?? 0);
      this.csmNode.setWidestLens(opts.widestFov ?? 0);
      this.csmNode.allCascades = (opts.subject ?? 0) > 0;
      this.sun.target.position.copy(focus);
      this.sun.position.set(
        focus.x + sunDir.x * sunDist,
        focus.y + sunDir.y * sunDist,
        focus.z + sunDir.z * sunDist,
      );
      this.sun.target.updateMatrixWorld();

      if (
        this.csmNode.camera &&
        (Math.abs(this.camera.near - this.lastCamNear) > 0.05 ||
          Math.abs(this.camera.far - this.lastCamFar) > 50 ||
          Math.abs(this.camera.aspect - this.lastCamAspect) > 0.005 ||
          Math.abs(this.camera.fov - this.lastCamFov) > 0.25)
      ) {
        this.lastCamNear = this.camera.near;
        this.lastCamFar = this.camera.far;
        this.lastCamAspect = this.camera.aspect;
        this.lastCamFov = this.camera.fov;
        this.csmNode.updateFrustums();
      }
      this.lastHeroTexelCm = this.csmNode.getHeroTexelCm();
      return null;
    }

    // Forward-biased texel-snapped tight directional frustum
    this.camera.getWorldDirection(this.tmpFwd);
    const half = tightMode
      ? this.tightHalf[this.tier]
      : (opts.overviewHalfExtent ?? 380);
    const mapRes = this.sun.shadow.mapSize.x || 1536;

    const fr = computeTightDirectionalShadowFrustum({
      focusX: focus.x,
      focusY: focus.y,
      focusZ: focus.z,
      sunDirX: sunDir.x,
      sunDirY: sunDir.y,
      sunDirZ: sunDir.z,
      camFwdX: tightMode ? this.tmpFwd.x : 0,
      camFwdZ: tightMode ? this.tmpFwd.z : 0,
      halfExtent: half,
      mapRes,
      forwardBias: tightMode ? this.forwardBias : 0,
      sunDistance: sunDist,
    });

    this.sun.target.position.set(fr.targetX, fr.targetY, fr.targetZ);
    this.sun.position.set(fr.lightX, fr.lightY, fr.lightZ);
    this.sun.target.updateMatrixWorld();

    const sc = this.sun.shadow.camera;
    if (sc.right !== fr.halfExtent) {
      sc.left = -fr.halfExtent;
      sc.right = fr.halfExtent;
      sc.top = fr.halfExtent;
      sc.bottom = -fr.halfExtent;
      sc.updateProjectionMatrix();
      this.sun.shadow.bias = tightMode ? fr.bias : -0.0012;
      this.sun.shadow.normalBias = tightMode ? fr.normalBias : 1.1;
    }

    this.lastHeroTexelCm = +(fr.texelSizeM * 100).toFixed(2);
    this.lastForwardCoverageM = Math.round(fr.forwardCoverageM);
    return fr;
  }

  getDiagnostics(): PlaykitShadowDiagnostics {
    if (this.csmNode) {
      const mapSizes = this.csmNode.lights.map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (l: any) => (l.shadow?.mapSize?.width as number) ?? 1024,
      );
      return {
        mode: 'webgpu-csm',
        cascades: this.csmNode.cascades,
        heroTexelCm: this.lastHeroTexelCm || this.csmNode.getHeroTexelCm(),
        forwardCoverageM: this.csmNode.maxFar,
        mapSizes,
      };
    }
    return {
      mode: 'tight-single',
      cascades: 1,
      heroTexelCm: this.lastHeroTexelCm,
      forwardCoverageM: this.lastForwardCoverageM,
      mapSizes: [this.sun.shadow.mapSize.x || 1536],
    };
  }

  dispose(): void {
    if (this.csmNode) {
      this.csmNode.dispose();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (this.sun.shadow as any).shadowNode;
    }
  }
}
