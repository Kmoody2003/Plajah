// playkit/render/volumetricClouds.ts
//
// Playkit Volumetric Clouds (Step 4 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
//
// Real-time WebGPU / TSL volumetric cloud shell shared across all Playkit games:
//   - Curved planetary shell (R_E = 6,360 km, base ~1.2 km, top ~3.6 km) so clouds recede naturally to the horizon.
//   - Drawn at the far plane with hardware Early-Z depth test (`depthTest: true, depthWrite: false, transparent: true`)
//     so 100% of pixels behind buildings, roads, terrain, and cars skip the raymarch completely!
//   - Synchronized 1-to-1 with Step 1 `CloudShadeState` (drift offset, scale, base height, cover) so the clouds
//     drifting overhead match the moving cloud shadows gliding over land, towers, cars, and Step 3 sun shafts.
//   - Physically lit from Step 2 `PhysicalSky`: 2-octave multi-scatter Beer-Lambert + Beer-Powder edge glow +
//     dual-lobe Henyey-Greenstein silver linings + sunset alpenglow + seamless horizon aerial perspective.
//   - City light on cloud undersides at night (Kyba et al. 2011): local urban upward radiance + distant city horizon
//     domes illuminate cloud bases in warm urban amber, with silver moonlight rims and storm lightning cores.
//   - Off switch: `clouds.enabled = false` (or `?volclouds=0`) hides the mesh for 0.00 ms GPU cost.

import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fract,
  int,
  max,
  min,
  mix,
  modelViewProjection,
  normalize,
  positionLocal,
  screenCoordinate,
  select,
  sin,
  smoothstep,
  sqrt,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { cloudNoise3d } from './cloudNoise3d';
import { cloudLevel, type CloudShadeState } from './cloudShade';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export type VolumetricCloudTier = 'low' | 'medium' | 'high' | 'ultra';

export interface VolumetricCloudTierConfig {
  steps: number;
  lightSteps: number;
  detailOn: boolean;
}

/** Device-scaled raymarch budgets (uniform loop bounds so D3D/DXC never unrolls and stalls shader compile). */
export const VOLUMETRIC_CLOUD_TIERS: Record<VolumetricCloudTier, VolumetricCloudTierConfig> = {
  low: { steps: 16, lightSteps: 2, detailOn: false },
  medium: { steps: 22, lightSteps: 2, detailOn: true },
  high: { steps: 28, lightSteps: 3, detailOn: true },
  ultra: { steps: 40, lightSteps: 3, detailOn: true },
};

export interface VolumetricCloudUpdateParams {
  camera: THREE.Camera;
  /** Unit vector pointing toward the sun. */
  sunDir: THREE.Vector3;
  /** Direct sun colour × intensity (scene linear). */
  sunColor: THREE.Color;
  /** Sun visibility 0..1 (drops in overcast / night). */
  sunAmount?: number;
  /** Upper sky ambient fill (zenith / upper hemisphere). */
  ambientTop: THREE.Color;
  /** Lower sky / ground-bounce ambient fill (for realistic cloud undersides). */
  ambientBottom: THREE.Color;
  /** Horizon aerial perspective colour (from Step 2 PhysicalSky / fog) so distant clouds melt into the horizon. */
  horizonColor: THREE.Color;
  /** 0..1 overall cloud coverage (0.18 clear fair-weather, 0.45 partly, 0.85 overcast/storm). */
  coverage: number;
  /** 0..1 storm/rain cloud thickness & darkening. */
  darkness: number;
  /** 0..1 high wispy cirrus strength. */
  cirrus?: number;
  /** 0..1 night blend. */
  night: number;
  /** Unit direction toward the moon (for subtle cool silver rims on night clouds). */
  moonDir?: THREE.Vector3;
  /** 0..1 local overhead city light density (illuminates cloud undersides at night!). */
  cityLight?: number;
  /** Distant city horizon glow A: (dirX, dirZ, power). */
  cityGlowA?: THREE.Vector3;
  /** Distant city horizon glow B: (dirX, dirZ, power). */
  cityGlowB?: THREE.Vector3;
  /** 0..1 lightning flash illuminating storm cloud cores from inside. */
  flash?: number;
  /** 0..1 fog amount softening far horizon clouds. */
  fogAmount?: number;
  /** Step 1 CloudShadeState for exact 1-to-1 drift, scale, and base-height sync! */
  cloudShade?: CloudShadeState | null;
  /** Fallback wind drift (m/s) used when `cloudShade` is omitted. */
  dt?: number;
  windX?: number;
  windZ?: number;
  /** True in high map overview / underground interiors where sky clouds should hide cleanly. */
  hidden?: boolean;
}

/**
 * Pure physics helper (Kyba et al. 2011): overcast clouds reflect upward city light back to the ground,
 * amplifying night sky luminance up to ~3x in rural zones and ~9x inside dense cities.
 * Returns the linear night-sky amplification factor (>= 1.0) for telemetry and Step 5 cloud-glow ground fill.
 */
export function computeCloudNightSkyFactor(
  cityLight: number,
  coverage: number,
  darkness: number,
  nightK: number,
): number {
  const n = Math.max(0, Math.min(1, nightK));
  if (n <= 0.01) return 1.0;
  const c = Math.max(0, Math.min(1, coverage));
  const city = Math.max(0, Math.min(1, cityLight));
  const d = Math.max(0, Math.min(1, darkness));
  // Smooth onset above 25% cloud cover; dense low storm clouds reflect slightly less back down than mid-level stratocumulus
  const deck = c * c * (3 - 2 * c);
  const maxAmp = 1.0 + (2.0 + 7.2 * city) * (1.0 - 0.18 * d);
  return 1.0 + (maxAmp - 1.0) * deck * n;
}

/** Pure helper mapping Step 1 CloudShadeState + weather coverage into volumetric deck parameters. */
export function cloudDeckFromShade(
  shade: CloudShadeState | null | undefined,
  weatherCoverage: number,
): { baseM: number; topM: number; offsetX: number; offsetZ: number; invSize: number; shadeLevel: number; syncWeight: number } {
  const baseM = shade ? Math.max(900, Math.min(2200, shade.height)) : 1250;
  const cov = Math.max(0, Math.min(1, weatherCoverage));
  const thickness = 1750 + cov * 1150; // fair-weather cumulus ~1.9 km thick, deep overcast/storm ~2.9 km
  return {
    baseM,
    topM: baseM + thickness,
    offsetX: shade ? shade.x : 0,
    offsetZ: shade ? shade.z : 0,
    invSize: shade ? 1 / Math.max(200, shade.size) : 1 / 950,
    shadeLevel: shade ? cloudLevel(shade.cover) : cloudLevel(cov),
    syncWeight: shade && shade.depth > 0.02 ? 1 : 0,
  };
}

const PLANET_RADIUS = 6_360_000;

export class VolumetricClouds {
  /** Off switch (per docs/PLAYKIT_LIGHT_AND_CAMERA.md): false hides mesh cleanly for 0.00 ms GPU cost. */
  enabled = true;
  readonly tier: VolumetricCloudTier;
  readonly mesh: THREE.Mesh;
  readonly stats = { steps: 0, lightSteps: 0, active: false, noiseBuildMs: 0, nightSkyAmp: 1.0 };

  private readonly uSunDir = uniform(new THREE.Vector3(0.5, 0.55, -0.66).normalize());
  private readonly uSunCol = uniform(new THREE.Color(1, 0.96, 0.9));
  private readonly uSunAmt = uniform(1);
  private readonly uAmbTop = uniform(new THREE.Color(0.45, 0.62, 0.90));
  private readonly uAmbBot = uniform(new THREE.Color(0.24, 0.28, 0.36));
  private readonly uHorizCol = uniform(new THREE.Color(0.65, 0.77, 0.92));
  private readonly uCoverage = uniform(0.38);
  private readonly uDarkness = uniform(0);
  private readonly uCirrus = uniform(0.35);
  private readonly uNight = uniform(0);
  private readonly uMoonDir = uniform(new THREE.Vector3(0.45, 0.62, -0.64).normalize());
  private readonly uCityLight = uniform(0);
  private readonly uGlowA = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uGlowB = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uFlash = uniform(0);
  private readonly uFogAmt = uniform(0);
  private readonly uWind = uniform(new THREE.Vector2(0, 0));
  private readonly uCamY = uniform(20);
  private readonly uBaseM = uniform(1200);
  private readonly uTopM = uniform(3400);
  private readonly uShadeInvSize = uniform(1 / 950);
  private readonly uShadeLevel = uniform(0.56);
  private readonly uShadeSync = uniform(0);

  constructor(opts: { tier?: VolumetricCloudTier; reversedDepth?: boolean } = {}) {
    this.tier = opts.tier ?? 'high';
    const cfg = VOLUMETRIC_CLOUD_TIERS[this.tier];
    const { shape, detail, buildMs } = cloudNoise3d();
    this.stats.steps = cfg.steps;
    this.stats.lightSteps = cfg.lightSteps;
    this.stats.noiseBuildMs = Math.round(buildMs);

    // Uniform loop counts prevent D3D11/DXC loop unrolling (which stalled compile for 2+ min with constant bounds)
    const uSteps = (uniform as N)(cfg.steps, 'int');
    const uLight = (uniform as N)(cfg.lightSteps, 'int');
    const uDetailOn = uniform(cfg.detailOn ? 1 : 0);

    const remap = (v: N, a: N, b: N, c: N, d: N): N =>
      float(c).add(float(v).sub(a).div(float(b).sub(a).max(1e-4)).mul(float(d).sub(c)));
    const finite = (x: N, fb: N): N => select(x.equal(x), x, fb);
    const S3 = (t: THREE.Data3DTexture, p: N): N => texture3D(t, p).level(float(0));

    // Smooth 2D value noise matching playkit/render/cloudShade.ts macro pattern so cloud gaps line up with ground shade!
    const hash2 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
    const noise2 = (p: N): N => {
      const i = p.floor();
      const f = p.sub(i);
      const u = f.mul(f).mul(float(3).sub(f.mul(2)));
      return mix(
        mix(hash2(i), hash2(i.add(vec2(1, 0))), u.x),
        mix(hash2(i.add(vec2(0, 1))), hash2(i.add(vec2(1, 1))), u.x),
        u.y,
      );
    };

    const uWind = this.uWind;
    const uCoverage = this.uCoverage;
    const uDarkness = this.uDarkness;
    const uBaseM = this.uBaseM;
    const uTopM = this.uTopM;
    const uShadeInvSize = this.uShadeInvSize;
    const uShadeLevel = this.uShadeLevel;
    const uShadeSync = this.uShadeSync;

    /** Broad macro coverage at drifted cloud point q, synced with Step 1 cloudShade. */
    const evalCoverage = Fn(([q]: N[]) => {
      const weatherMap: N = S3(shape, vec3(q.x.mul(1 / 32000), 0.37, q.z.mul(1 / 32000))).g;
      const sq = q.xz.mul(uShadeInvSize.mul(0.42));
      const shadeN = noise2(sq).mul(0.65).add(noise2(sq.mul(2.1).add(vec2(17.3, 5.1))).mul(0.35));
      const shadePatch = smoothstep(uShadeLevel.sub(0.22), uShadeLevel.add(0.22), shadeN);
      const freeCov = clamp(uCoverage.add(weatherMap.sub(0.5).mul(0.78)), 0, 1);
      return clamp(mix(freeCov, mix(uCoverage.mul(0.45), min(float(0.95), uCoverage.add(0.38)), shadePatch), uShadeSync.mul(0.30)), 0, 1);
    });

    /** Fast 1-tap cumulus base density shared by view march (pre-detail) and sun light-march! */
    const sampleBaseDensity = Fn(([q, h, syncedCov]: N[]) => {
      // Horizontally broad cumulus aspect ratio (6.8 km wide x 2.0 km tall) prevents vertical curtain stretching!
      const s: N = S3(shape, vec3(q.x.mul(1 / 6800), q.y.mul(1 / 2000), q.z.mul(1 / 6800)));
      const wf = s.g.mul(0.625).add(s.b.mul(0.25)).add(s.a.mul(0.125));
      const base = remap(s.r, wf.sub(1), 1, 0, 1);
      // Authentic cumulus vertical anvil/puff profile: flat gently-broken base, rounded cauliflower towers rising with coverage
      const baseRound = smoothstep(0.0, 0.14, h);
      const topRound = float(1).sub(smoothstep(mix(float(0.32), float(0.84), syncedCov), float(1.0), h));
      return remap(base.mul(baseRound).mul(topRound), float(1).sub(syncedCov), 1, 0, 1).mul(syncedCov);
    });

    const hg = (c: N, g: number): N =>
      float((1 - g * g) / (4 * Math.PI)).div(float(1 + g * g).sub(c.mul(2 * g)).max(0.04).pow(1.5));

    const uSunDir = this.uSunDir;
    const uSunCol = this.uSunCol;
    const uSunAmt = this.uSunAmt;
    const uAmbTop = this.uAmbTop;
    const uAmbBot = this.uAmbBot;
    const uHorizCol = this.uHorizCol;
    const uCirrus = this.uCirrus;
    const uNight = this.uNight;
    const uMoonDir = this.uMoonDir;
    const uCityLight = this.uCityLight;
    const uGlowA = this.uGlowA;
    const uGlowB = this.uGlowB;
    const uFlash = this.uFlash;
    const uFogAmt = this.uFogAmt;
    const uCamY = this.uCamY;

    const marchClouds = Fn(() => {
      // Unrotated camera-centered box: positionLocal is the exact world ray direction with full float32 precision!
      const dir = normalize(positionLocal).toVar();
      const result = vec4(0, 0, 0, 0).toVar();
      If(dir.y.greaterThan(-0.005), () => {
        // Numerically exact rationalized spherical-shell intersection (zero float32 cancellation at any elevation 0..90 deg!)
        const invRe2 = float(2.0 / PLANET_RADIUS);
        const k = max(dir.y, float(0.001));
        const dh0 = max(float(0.0), uBaseM.sub(uCamY));
        const dh1 = max(float(50.0), uTopM.sub(uCamY));
        const t0 = dh0.mul(2.0).div(k.add(sqrt(k.mul(k).add(dh0.mul(invRe2)))));
        const t1Raw = dh1.mul(2.0).div(k.add(sqrt(k.mul(k).add(dh1.mul(invRe2)))));
        const t1 = min(t1Raw, t0.add(20000.0));
        const len = max(float(20.0), t1.sub(t0));
        const dt = len.div(float(uSteps));

        // Interleaved Gradient Noise (IGN) eliminates underside stipple grain cleanly under TRAA!
        const jitter = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
        const t = t0.add(dt.mul(jitter)).toVar();
        const thickness = max(float(100), uTopM.sub(uBaseM));
        const curvK = float(1.0).sub(dir.y.mul(dir.y)).div(float(2.0 * PLANET_RADIUS));

        const T = float(1).toVar();
        const col = vec3(0).toVar();
        const cosSun = dot(dir, uSunDir);
        // Dual-lobe Henyey-Greenstein: bright forward silver-lining toward the sun + soft back-scatter glow opposite sun
        const phase = mix(hg(cosSun, 0.68), hg(cosSun, -0.24), 0.34).mul(4 * Math.PI);
        const cosMoon = dot(dir, uMoonDir);
        const moonPhase = mix(hg(cosMoon, 0.55), float(0.12), 0.45).mul(2.5);
        const ext = mix(float(0.022), float(0.040), uDarkness);
        const dayVis = float(1).sub(uNight).mul(uSunAmt);
        const sunEl = max(uSunDir.y, float(0));
        const sunsetK = smoothstep(float(0.34), float(0.03), sunEl).mul(dayVis);
        const warmSunCol = mix(uSunCol, vec3(1.0, 0.44, 0.16).mul(max(uSunCol.r, float(0.85))), sunsetK.mul(0.58));

        // Directional city glow domes on cloud undersides at night (Kyba et al. urban skyglow reflection!)
        const dirH = normalize(vec2(dir.x, dir.z).add(vec2(1e-5, 0)));
        const domeA = smoothstep(float(0.30), float(0.95), dot(dirH, uGlowA.xy)).mul(uGlowA.z);
        const domeB = smoothstep(float(0.30), float(0.95), dot(dirH, uGlowB.xy)).mul(uGlowB.z);
        const urbanUp = uCityLight.mul(0.85).add(domeA.add(domeB).mul(0.95)).mul(uNight);
        // Moody urban sodium/amber underglow (sculpted by density crevices so overcast clouds keep dramatic dark cores!)
        const cityCol = vec3(0.96, 0.54, 0.28).mul(urbanUp).mul(mix(float(0.16), float(0.34), uCoverage));

        (Loop as N)({ start: int(0), end: uSteps, type: 'int', condition: '<' }, () => {
          // Exact float32 planetary altitude: y_cam + dir.y * t + t^2*(1-dir.y^2)/(2*R_E)
          const alt = uCamY.add(dir.y.mul(t)).add(t.mul(t).mul(curvK));
          const wpX = cameraPosition.x.add(dir.x.mul(t));
          const wpZ = cameraPosition.z.add(dir.z.mul(t));
          const h = clamp(alt.sub(uBaseM).div(thickness), 0, 1);
          const q = vec3(wpX.sub(uWind.x), alt, wpZ.sub(uWind.y));
          const syncedCov = evalCoverage(q);
          const base = sampleBaseDensity(q, h, syncedCov);
          If(base.greaterThan(0.002), () => {
            const d = base.toVar();
            If(uDetailOn.greaterThan(0.5), () => {
              // Two-octave 3D Worley cauliflower erosion on view ray only (light march uses fast 1-tap base density!)
              const dn1: N = S3(detail, vec3(q.x.mul(1 / 860), q.y.mul(1 / 620), q.z.mul(1 / 860)));
              const dn2: N = S3(detail, vec3(q.x.mul(1 / 420).add(0.31), q.y.mul(1 / 360).add(0.17), q.z.mul(1 / 420).add(0.53)));
              const df = dn1.r.mul(0.50).add(dn1.g.mul(0.22)).add(dn2.r.mul(0.28));
              const dm = mix(df, float(1).sub(df), clamp(h.mul(2.8), 0, 1));
              const erodeAmt = mix(float(0.56), float(0.44), uDarkness);
              d.assign(max(remap(base, dm.mul(erodeAmt), 1, 0, 1), 0));
            });
            If(d.greaterThan(0.005), () => {
              // Fast 1-tap-per-step sun light-march (reuses macro syncedCov & skips detail volume -> ~3x faster GPU shader!)
              const lt = float(0).toVar();
              (Loop as N)({ start: int(0), end: uLight, type: 'int', condition: '<', name: 'j' }, ({ j }: N) => {
                const stepD = float(j).add(1).mul(220);
                const lq = q.add(uSunDir.mul(stepD));
                lt.addAssign(max(sampleBaseDensity(lq, clamp(lq.y.sub(uBaseM).div(thickness), 0, 1), syncedCov), 0).mul(172));
              });
              // 2-octave Nubis/Wrenninge multi-scattering: creamy sunlit cumulus tops + crisp luminous silver rims!
              const beer1 = exp(lt.mul(ext).negate());
              const beer2 = exp(lt.mul(ext).mul(0.24).negate()).mul(0.55);
              const powder = float(1).sub(exp(lt.mul(ext).mul(1.7).negate())).mul(0.45).add(0.55);
              const directSun = warmSunCol.mul(beer1.add(beer2).mul(powder).mul(phase)).mul(dayVis).mul(float(1).sub(uDarkness.mul(0.72)));

              // Warm alpenglow catching cloud undersides & sunlit edges during golden hour & sunset
              const alpen = vec3(1.0, 0.42, 0.16).mul(sunsetK.mul(0.42).mul(exp(h.mul(-1.8))).mul(beer2));

              // Sky ambient fill: cool blue-grey shaded bases transitioning to crisp bright sky-lit crowns
              const skyOccl = exp(lt.mul(ext).mul(-0.10)).mul(0.68).add(0.32);
              const amb = mix(uAmbBot, uAmbTop, h.pow(0.55)).mul(skyOccl).mul(float(1).sub(uDarkness.mul(0.50))).mul(float(1).sub(uNight.mul(0.86)));

              // Night lighting: turbulent dark midnight cloud cores + warm amber city light carving cloud crevices & bases!
              const baseFace = exp(h.mul(-3.6));
              const crevice = float(0.26).add(float(0.74).mul(exp(d.mul(-4.5))));
              const nightCore = vec3(0.014, 0.018, 0.032).mul(uNight);
              const cityBounce = cityCol.mul(baseFace).mul(crevice).mul(float(1).sub(uDarkness.mul(0.18)));
              const moonLit = vec3(0.52, 0.66, 0.92).mul(0.055).mul(uNight).mul(moonPhase).mul(h.mul(0.75).add(0.25)).mul(float(1).sub(uDarkness.mul(0.65)));

              // Storm lightning illuminating thick cloud cores from inside
              const lightning = vec3(0.68, 0.78, 1.0).mul(uFlash).mul(float(0.65).add(d.mul(1.4)));

              const sampleLight = directSun.add(alpen).add(amb).add(nightCore).add(cityBounce).add(moonLit).add(lightning);
              const sT = exp(d.mul(ext).mul(dt).negate());
              col.addAssign(T.mul(float(1).sub(sT)).mul(sampleLight));
              T.assign(finite(clamp(T.mul(sT), 0, 1), float(0)));
            });
          });
          t.addAssign(dt);
          If(T.lessThan(0.025), () => { Break(); });
        });

        // High-altitude wispy cirrus layer (~8.5 km, backlit at sunset, faint at night)
        const tc = float(8500).sub(uCamY).div(dir.y.max(0.025));
        const pc = dir.xz.mul(tc).add(cameraPosition.xz).sub(uWind.mul(1.8));
        const c1: N = S3(shape, vec3(pc.x.mul(1 / 40000), 0.71, pc.y.mul(1 / 12000)));
        const c2: N = S3(shape, vec3(pc.x.mul(1 / 9500), 0.23, pc.y.mul(1 / 3200)));
        const cw = smoothstep(0.52, 0.84, c1.g.mul(0.72).add(c2.g.mul(0.28)))
          .mul(uCirrus)
          .mul(smoothstep(0.03, 0.20, dir.y))
          .mul(float(1).sub(uDarkness.mul(0.7)));
        const cirCol = uSunCol.mul(0.62).add(uAmbTop.mul(0.58)).mul(dayVis).add(vec3(0.14, 0.18, 0.28).mul(uNight));
        const ca = cw.mul(0.45);
        const rgbTotal = col.add(T.mul(ca).mul(cirCol));
        const alphaTotal = float(1).sub(T.mul(float(1).sub(ca)));

        // Horizon aerial perspective: distant clouds melt smoothly into Step 2 PhysicalSky horizon colour!
        // Uses view elevation dir.y only (avoids D3D shader compiler hazard with loop-derived t0).
        const horizFade = smoothstep(float(0.0), float(0.16), dir.y);
        const aerialMix = float(1).sub(smoothstep(float(0.02), float(0.24).add(uFogAmt.mul(0.18)), dir.y));
        const unpremul = clamp(rgbTotal.div(alphaTotal.max(0.001)), 0, 36);
        const finalRgb = mix(unpremul, uHorizCol, aerialMix.mul(0.78));
        result.assign(vec4(finalRgb, clamp(alphaTotal.mul(horizFade), 0, 1)));
      });
      return result;
    })();

    const mat = new THREE.MeshBasicNodeMaterial();
    mat.side = THREE.BackSide;
    mat.depthWrite = false;
    mat.depthTest = true;
    mat.transparent = true;
    mat.fog = false;
    mat.depthFunc = opts.reversedDepth ? THREE.GreaterEqualDepth : THREE.LessEqualDepth;
    // Pin sky box just inside the far plane (0.999995*w prevents D3D11 far-plane float clip while keeping Early-Z active!)
    const isRev = Boolean(opts.reversedDepth);
    mat.vertexNode = Fn(() => {
      const p: N = (modelViewProjection as N).toVar();
      p.z.assign(isRev ? float(0.00001) : p.w.mul(0.999995));
      return p;
    })();
    // Keep colour and opacity derived from the single raymarch node (avoids D3D alpha=1 discard bug)
    mat.colorNode = vec4(marchClouds.rgb, 1.0);
    mat.opacityNode = marchClouds.a;

    // Centered on camera each frame at 500 m radius for full float32 ray precision anywhere on a 10+ km map
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    mesh.scale.setScalar(500);
    mesh.frustumCulled = false;
    mesh.renderOrder = -50;
    mesh.name = 'playkit-volumetric-clouds';
    this.mesh = mesh;
  }

  /** Update every uniform and snap the shell around the camera (zero per-frame heap allocations). */
  update(p: VolumetricCloudUpdateParams): void {
    const active = this.enabled && !p.hidden && (p.coverage > 0.015 || (p.cirrus ?? 0) > 0.02);
    this.mesh.visible = active;
    this.stats.active = active;
    this.stats.nightSkyAmp = computeCloudNightSkyFactor(p.cityLight ?? 0, p.coverage, p.darkness, p.night);
    if (!active) return;

    this.mesh.position.copy(p.camera.position);
    this.uCamY.value = Math.max(0, p.camera.position.y);
    this.uSunDir.value.copy(p.sunDir);
    this.uSunCol.value.copy(p.sunColor);
    this.uSunAmt.value = Math.max(0, Math.min(1, p.sunAmount ?? 1));
    this.uAmbTop.value.copy(p.ambientTop);
    this.uAmbBot.value.copy(p.ambientBottom);
    this.uHorizCol.value.copy(p.horizonColor);
    this.uCoverage.value = Math.max(0, Math.min(1, p.coverage));
    this.uDarkness.value = Math.max(0, Math.min(1, p.darkness));
    this.uCirrus.value = Math.max(0, Math.min(1, p.cirrus ?? 0.35));
    this.uNight.value = Math.max(0, Math.min(1, p.night));
    if (p.moonDir) this.uMoonDir.value.copy(p.moonDir).normalize();
    this.uCityLight.value = Math.max(0, Math.min(1, p.cityLight ?? 0));
    if (p.cityGlowA) this.uGlowA.value.copy(p.cityGlowA);
    else this.uGlowA.value.set(1, 0, 0);
    if (p.cityGlowB) this.uGlowB.value.copy(p.cityGlowB);
    else this.uGlowB.value.set(0, 1, 0);
    this.uFlash.value = Math.max(0, p.flash ?? 0);
    this.uFogAmt.value = Math.max(0, Math.min(1, p.fogAmount ?? 0));

    const deck = cloudDeckFromShade(p.cloudShade, p.coverage);
    this.uBaseM.value = deck.baseM;
    this.uTopM.value = deck.topM;
    this.uShadeInvSize.value = deck.invSize;
    this.uShadeLevel.value = deck.shadeLevel;
    this.uShadeSync.value = deck.syncWeight;

    if (p.cloudShade) {
      this.uWind.value.set(deck.offsetX, deck.offsetZ);
    } else if (p.dt) {
      this.uWind.value.x += (p.windX ?? 10) * p.dt;
      this.uWind.value.y += (p.windZ ?? 4) * p.dt;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
