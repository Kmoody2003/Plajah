// games/apex/src/tsl/apexPostTsl.ts
//
// Preserves ALL of Plajah Motorsport: Apex's signature cinematic post-processing craft on top of
// the unified Playkit WebGPU post stack (`playkit/render/unifiedPost.ts`), so zero Apex features
// are lost during migration:
//   1. `createApexPostStage`: Pluggable `stylize` stage for `createPlaykitPostPipeline`:
//      - Vanishing-point radial speed blur + high-speed peripheral chromatic aberration
//      - `LensRain` spherical refractive water droplets on the camera lens (`lensRain.ts`)
//        with Snell refraction (IOR 1.333), droplet edge shading, and specular sparkle
//      - Photographic clarity micro-vibrance + fine dynamic film grain
//      - TSL film/tape lens modes (`silent`, `grindhouse`, `vhs`, `found`, `night`)
//   2. `getApexCinematicLutTexture`: Converts any LUT from Plajah's `CINEMATIC_LUTS`
//      (`services/color/cinematicLutLibrary.ts`) into a 17^3 `THREE.Data3DTexture` for WebGPU `lut3D`.

import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, exp, float, fract, getViewPosition, length, luminance, max, min, mix, normalize,
  perspectiveDepthToViewZ, pow, rtt, sin, smoothstep, sqrt, step, texture, uniform,
  uv, vec2, vec3, vec4,
} from 'three/tsl';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { CINEMATIC_LUTS, type CinematicLut } from '../../../../services/color/cinematicLutLibrary';
import type { GameLens } from '../grade';
import type { LensRain } from '../lensRain';
import type { PlaykitStylizeContext } from '../../../../playkit/render/manuscriptLook';

const LENS_MODE_INDEX: Record<GameLens, number> = {
  none: 0,
  silent: 1,
  grindhouse: 2,
  vhs: 3,
  found: 4,
  night: 5,
};

const apexLutCache = new Map<string, THREE.Data3DTexture>();

/** Convert a Plajah platform `CinematicLut` (`services/color/cinematicLutLibrary.ts`) into a 17^3 Data3DTexture for WebGPU `lut3D`. */
export function getApexCinematicLutTexture(id: string): THREE.Data3DTexture | null {
  const cached = apexLutCache.get(id);
  if (cached) return cached;
  const spec: CinematicLut | undefined = CINEMATIC_LUTS.find((l) => l.id === id);
  if (!spec) return null;
  const S = 17;
  const data = new Uint8Array(S * S * S * 4);
  let i = 0;
  for (let b = 0; b < S; b++) {
    for (let g = 0; g < S; g++) {
      for (let r = 0; r < S; r++) {
        const [R, G, B] = spec.rgbTransfer(r / (S - 1), g / (S - 1), b / (S - 1));
        data[i++] = Math.round(Math.min(1, Math.max(0, R)) * 255);
        data[i++] = Math.round(Math.min(1, Math.max(0, G)) * 255);
        data[i++] = Math.round(Math.min(1, Math.max(0, B)) * 255);
        data[i++] = 255;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  apexLutCache.set(id, tex);
  return tex;
}

export interface ApexPostStageHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stylize(ctx: PlaykitStylizeContext): any;
  /** after TRAA: the CAS sharpen and the grain on the resolved image (stylize then leaves them out); pass as the pipeline's `finish` */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  finish(resolved: any): any;
  update(opts: {
    dt: number;
    speed01: number;
    /** the vanishing-point streak at the screen edges, uv offset (speedFeel.ts per view); default 0.026 x speed01 */
    streak?: number;
    aspect: number;
    lens?: GameLens;
    lensRain?: LensRain | null;
    /** the lens's dust film and splats (surfaceFx.ts LensDirt): rgb albedo, a coverage */
    lensDirt?: { texture: THREE.Texture; amount: number } | null;
    vibrance?: number;
    grain?: number;
    hazeOn?: boolean;
    hazeDensity?: number;
    /** where the aerial perspective starts (m), how much of the colour it may take at most, and how far it leans to the sun colour */
    hazeStart?: number;
    hazeCap?: number;
    hazeSun?: number;
    mistBoost?: number;
    /** 0..1: how much blue skylight tints the shadows (0 indoors) */
    coolShadows?: number;
    fogColor?: THREE.Color;
    sunColor?: THREE.Color;
    sunDir?: THREE.Vector3;
    dofStrength?: number;
    dofFocus?: number;
    dofFarStart?: number;
    camNear?: number;
    camFar?: number;
    invWidth?: number;
    invHeight?: number;
    sharpness?: number;
    /** the render camera: per-pixel camera motion blur reprojects every pixel into last frame's view */
    camera?: THREE.Camera;
    /** the player car's world matrix: pixels inside its box move with the camera and stay sharp (null = no car) */
    carMatrix?: THREE.Matrix4 | null;
    /** its half width, height and half length, when it is not a car (the railway coach) */
    carBox?: THREE.Vector3 | null;
    /** fraction of a frame the shutter is open (0 = no motion blur, 0.5 = a 180-degree film shutter) */
    motion?: number;
    /** near depth of field: everything closer than `dofNear` m goes soft (the dash in the Driver view), by `dofNearStrength` 0..1 */
    dofNear?: number;
    dofNearStrength?: number;
    /** widest blur, pixels at the internal resolution */
    dofMaxPx?: number;
    /** the camera cut (replay shot change, view change): no motion blur on this frame */
    cut?: boolean;
    /** barrel distortion (the replay's action cam fisheye), 0 = off */
    barrel?: number;
  }): void;
}

/**
 * Create the composable Apex cinematic post-processing stage for `playkit/render/unifiedPost.ts`.
 * Plug into `createPlaykitPostPipeline(renderer, scene, camera, { stylize: apexPost.stylize })`.
 * Pass `{ mobileTbdr: true }` on Qualcomm Adreno / Mali / Exynos / Apple mobile WebGPU to run a
 * single-tap fused TBDR pass (zero 5-tap CAS neighbor fetches, zero MRT copies, <= 1.4 ms GPU!).
 */
export function createApexPostStage(stageOpts?: { mobileTbdr?: boolean; edgeAa?: boolean }): ApexPostStageHandle {
  const mobileTbdr = Boolean(stageOpts?.mobileTbdr);
  const edgeAa = Boolean(stageOpts?.edgeAa);
  const uSpeed = uniform(0);
  const uStreak = uniform(0);
  const uTime = uniform(0);
  const uAspect = uniform(16 / 9);
  const uVibrance = uniform(0.12);
  const uGrain = uniform(0.006);
  const uLensMode = uniform(0);
  const uInvRes = uniform(new THREE.Vector2(1 / 1280, 1 / 720));
  const uSharpness = uniform(0.42);
  /** 1: stylize sharpens and adds grain (no TRAA); 0: finish() does both after TRAA */
  const uPreAa = uniform(1);

  // Depth-based Rayleigh/Mie Aerial Haze + Valley Mist + Optical Depth of Field
  const uHazeOn = uniform(1);
  const uHazeDensity = uniform(0.00018);
  const uMistBoost = uniform(0.28);
  const uCool = uniform(1);                       // sky-blue in the shadows: 1 outdoors, 0 under ground, where no sky fills them
  const uHazeStart = uniform(380);
  const uHazeCap = uniform(0.38);
  const uHazeSun = uniform(0);
  const uFogCol = uniform(new THREE.Color(0xbcd0e2));
  const uSunCol = uniform(new THREE.Color(1.0, 0.92, 0.78));
  const uDofStrength = uniform(0.14);
  const uDofFarStart = uniform(240);
  const uCamNear = uniform(0.5);
  const uCamFar = uniform(24000);

  // water on the lens / windscreen (lensRain.ts): rg = drop normal, a = coverage
  const waterBlank = new THREE.DataTexture(new Uint8Array([128, 128, 0, 0]), 1, 1);
  waterBlank.needsUpdate = true;
  const waterTex = texture(waterBlank);
  const uWaterOn = uniform(0);
  const uWaterRefr = uniform(0.05);
  const uWaterBlur = uniform(0.006);
  // camera motion blur (depth reprojection) and focus-distance depth of field
  const uInvProj = uniform(new THREE.Matrix4());
  const uCamWorld = uniform(new THREE.Matrix4());
  const uPrevViewProj = uniform(new THREE.Matrix4());
  const uCarInv = uniform(new THREE.Matrix4());
  const uCarOn = uniform(0);
  const uCarBox = uniform(new THREE.Vector3(1.15, 1.7, 2.6));                        // its half width, its height, its half length
  const uMotion = uniform(0);
  const uDofNear = uniform(0);
  const uDofNearStr = uniform(0);
  const uDofMaxPx = uniform(2.5);
  const prevViewProj = new THREE.Matrix4(), curViewProj = new THREE.Matrix4(), viewInv = new THREE.Matrix4();
  const prevCamPos = new THREE.Vector3(), prevCamDir = new THREE.Vector3(), camPos = new THREE.Vector3(), camDir = new THREE.Vector3();
  let havePrev = false;
  const dirtBlank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  dirtBlank.needsUpdate = true;
  const dirtTex = texture(dirtBlank);
  const uLensDirtOn = uniform(0);
  // the replay's action cam fisheye: barrel distortion as a warp of the screen uv (a few ALU ops; 0 = the identity)
  const uBarrel = uniform(0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const barrelUv = (k: any): any => {
    const raw = uv();
    const d = raw.sub(vec2(0.5, 0.5));
    const da = vec2(d.x.mul(uAspect), d.y);
    const rMax = uAspect.mul(uAspect).mul(0.25).add(0.25);
    return vec2(0.5, 0.5).add(d.mul(float(1.0).add(k.mul(dot(da, da))).div(float(1.0).add(k.mul(rMax)))));
  };

  let elapsed = 0;

  return {
    stylize(ctx: PlaykitStylizeContext) {
      // Zero-RTT fast path: when AO/SSR/bloom are off (iGPU / Adreno TBDR 2-pass mode), sample scenePass `ctx.sourceTex`
      // directly with ZERO full-res intermediate RTT copy pass! Falls back to rtt() when upstream MRT/bloom exists.
      uPreAa.value = 1;                                        // finish() turns this off when TRAA takes the sharpen and grain
      const isDirect = Boolean(ctx.sourceTex);
      const srcTex = ctx.sourceTex ?? (ctx.internalRtt ? ctx.internalRtt(vec4(ctx.color, float(1.0))) : rtt(vec4(ctx.color, float(1.0)) as never));   // lean tiers: baked at the scene pass's size, not a full output-size pass
      const uv0 = barrelUv(uBarrel.mul(uPreAa));                // with TRAA the fisheye goes on in finish(), after the resolve
      const center = vec2(0.5, 0.56);
      const delta = uv0.sub(center);
      const rd = length(vec2(delta.x.mul(uAspect), delta.y));

      // Ultra-lean Qualcomm Adreno / MediaTek Mali / Exynos / Intel Arc single-tap fused post pass:
      // 1 color tap + 1 depth tap (zero 4-neighbor CAS fetches, zero LensRain unrolled refractions)
      // while preserving deep filmic shadow toe, cool-shadow / warm-highlight grade, clean far haze & vibrance!
      if (mobileTbdr) {
        // edge AA for the lean desktop path (iGPU low tier had none: jaggy, crawling fences, cables, kerbs and lane lines). FXAA runs at the scene
        // pass's own (internal) size into one RTT, before the bilinear upscale: a third of the output's pixels, and the upscale then smooths the
        // resolved edge instead of magnifying a stair.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const aaTex: any = edgeAa && isDirect && ctx.internalRtt ? ctx.internalRtt(fxaa(srcTex)) : srcTex;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let col: any = clamp(aaTex.sample(uv0).rgb, vec3(0.0, 0.0, 0.0), vec3(4.0, 4.0, 4.0));
        if (isDirect) {
          const sl = luminance(col);
          // Crisp shadow anchor (removes milky low-end lift without crushing golden-hour dry asphalt) + cool-shadow / warm-sun split
          const toeScale = mix(float(0.90), float(1.03), smoothstep(float(0.02), float(0.30), sl));
          col = col.mul(toeScale);
          col = mix(col.mul(mix(vec3(1, 1, 1), vec3(0.91, 0.96, 1.07), uCool)), col, smoothstep(float(0.04), float(0.46), sl));
          col = mix(col, col.mul(vec3(1.06, 1.00, 0.88)), smoothstep(float(0.14), float(0.68), sl).mul(0.075));
        }
        if (ctx.depth) {
          const rawZ = ctx.depth.sample(uv0).r;
          const linDist = max(float(0.0), perspectiveDepthToViewZ(rawZ, uCamNear, uCamFar).negate());
          // the sky leaves the depth at 1. (0.99992 here took everything past about 6 km for sky: far hills stood clear and bright behind a hazy city, 2026-12-27)
          const isSky = step(float(0.9999999), rawZ);
          // Keep 0..380 m foreground racing corridor & buildings razor-crisp on dry days; start Rayleigh perspective smoothly beyond 380 m
          const distEff = max(float(0.0), linDist.sub(uHazeStart));
          const hazeOpt = float(1.0).sub(exp(distEff.negate().mul(uHazeDensity).mul(float(0.36).add(uMistBoost.mul(0.24)))));
          const horizonBand = float(1.0).sub(smoothstep(float(0.20), float(0.86), uv0.y));
          const mistCol = mix(uFogCol, uSunCol.mul(0.96), clamp(uMistBoost.mul(0.30).add(uHazeSun).mul(horizonBand), 0.0, 0.38));
          const hazeAmt = clamp(hazeOpt.mul(uHazeCap.mul(0.895)), 0.0, uHazeCap.mul(0.947)).mul(float(1.0).sub(isSky)).mul(uHazeOn);
          col = mix(col, mistCol, hazeAmt);
        }
        // Subtle speed peripheral vignette boost + gentle optical framing & clarity vibrance at zero extra texture taps
        const speedEdge = smoothstep(float(0.28), float(0.88), rd).mul(float(0.04).add(uSpeed.mul(0.10)));
        col = col.mul(float(1.0).sub(speedEdge));
        const luma = luminance(col);
        const sat = max(col.r, max(col.g, col.b)).sub(min(col.r, min(col.g, col.b)));
        col = mix(vec3(luma, luma, luma), col, float(1.0).add(uVibrance.mul(float(1.0).sub(clamp(sat.mul(1.4), 0.0, 1.0)))));
        {
          // lens water, one refracted tap (no sheet blur on the lean path)
          const w = waterTex.sample(uv0);
          const n2 = w.rg.sub(0.5);
          const ruv = clamp(uv0.sub(vec2(n2.x, n2.y.negate()).mul(uWaterRefr)), 0.002, 0.998);
          const curve = clamp(length(n2).mul(2.2), 0.0, 1.0);
          const wc = srcTex.sample(ruv).rgb.mul(float(1.0).sub(smoothstep(float(0.55), float(1.0), curve).mul(0.32)));
          col = mix(col, wc, clamp(w.a, 0.0, 1.0).mul(uWaterOn));
        }
        return vec4(col, float(1.0));
      }

      // Linear view depth using Three's native perspectiveDepthToViewZ (handles WebGPU [0..1] & reversed-Z cleanly)
      const rawZ = ctx.depth ? ctx.depth.sample(uv0).r : float(1.0);
      const linDist = max(float(0.0), perspectiveDepthToViewZ(rawZ, uCamNear, uCamFar).negate());
      const isSky = step(float(0.9999999), rawZ);

      // 0. 5-Tap AMD CAS (Contrast-Adaptive Sharpening, luma-weighted to prevent chroma ringing)
      const s0 = srcTex.sample(uv0).rgb;
      const cN = srcTex.sample(clamp(uv0.add(vec2(float(0.0), uInvRes.y)), 0.001, 0.999)).rgb;
      const cS = srcTex.sample(clamp(uv0.sub(vec2(float(0.0), uInvRes.y)), 0.001, 0.999)).rgb;
      const cE = srcTex.sample(clamp(uv0.add(vec2(uInvRes.x, float(0.0))), 0.001, 0.999)).rgb;
      const cW = srcTex.sample(clamp(uv0.sub(vec2(uInvRes.x, float(0.0))), 0.001, 0.999)).rgb;
      const mnL = min(s0.g, min(min(cN.g, cS.g), min(cE.g, cW.g)));
      const mxL = max(s0.g, max(max(cN.g, cS.g), max(cE.g, cW.g)));
      const casAmp = sqrt(clamp(min(mnL, float(2.0).sub(mxL)).div(max(mxL, float(1e-4))), 0.0, 1.0));
      const casW = casAmp.mul(uSharpness).mul(uPreAa).mul(-0.20);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let sharp0: any = clamp(
        s0.add(cN.add(cS).add(cE).add(cW).mul(casW)).div(max(float(1.0).add(casW.mul(4.0)), float(0.25))),
        vec3(0.0, 0.0, 0.0),
        vec3(24.0, 24.0, 24.0),
      );
      if (isDirect) {
        // Apply Playkit's cool shadow lift + warm highlight filmic grade inline (zero extra RTT pass!)
        const sl = luminance(sharp0);
        sharp0 = mix(sharp0.mul(mix(vec3(1, 1, 1), vec3(0.94, 0.98, 1.05), uCool)), sharp0, smoothstep(float(0.05), float(0.5), sl));
        sharp0 = mix(sharp0, sharp0.mul(vec3(1.05, 1.0, 0.88)), smoothstep(float(0.10), float(0.65), sl).mul(0.04));
      }

      // 1. Camera motion blur: every pixel is put back where it was a frame ago (its depth, this frame's camera, last frame's camera) and
      // smeared along that path over the open shutter. The player car (and the cockpit inside it) rides with the camera, so pixels inside
      // its box are left sharp. The box starts just above the road (the car's origin is at its wheels' feet): it used to reach 0.4 m under it, so a
      // rectangle of asphalt round the car and past the bumper stayed sharp too, a hard-edged dark panel trailing the car. Five taps centred on the pixel; capped so a hard turn never smears the frame into mush.
      const viewP = getViewPosition(uv0, rawZ, uInvProj);
      const worldP = uCamWorld.mul(vec4(viewP, float(1.0)));
      const prevClip = uPrevViewProj.mul(vec4(worldP.xyz, float(1.0)));
      const pw = max(prevClip.w, float(1e-4));
      const prevUv = vec2(prevClip.x.div(pw).mul(0.5).add(0.5), float(1.0).sub(prevClip.y.div(pw).mul(0.5).add(0.5)));
      const carL = uCarInv.mul(vec4(worldP.xyz, float(1.0)));
      const inCar = step(abs(carL.x), uCarBox.x).mul(step(abs(carL.z), uCarBox.z)).mul(step(carL.y, uCarBox.y)).mul(smoothstep(float(0.06), float(0.2), carL.y)).mul(uCarOn);
      // Attenuate pre-TRAA motion blur on distant skyscrapers (> 45 m) and sky so turning never causes dark double-ghosting trails on buildings!
      const nearBlurMask = float(1.0).sub(smoothstep(float(45.0), float(160.0), linDist)).mul(float(1.0).sub(isSky));
      const velRaw = uv0.sub(prevUv).mul(uMotion).mul(nearBlurMask).mul(float(1.0).sub(inCar)).mul(step(float(0.0), prevClip.w));
      const velLen = length(vec2(velRaw.x.mul(uAspect), velRaw.y));
      const vel = velRaw.mul(min(float(1.0), float(0.016).div(max(velLen, float(1e-5)))));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let mbAcc: any = s0.mul(0.2);
      for (const t of [-0.5, -0.25, 0.25, 0.5]) mbAcc = mbAcc.add(srcTex.sample(clamp(uv0.add(vel.mul(t)), 0.001, 0.999)).rgb.mul(0.2));
      const mbMix = smoothstep(float(0.0006), float(0.004), min(velLen, float(0.016)));
      const sharpMb = mix(sharp0, mbAcc, mbMix);
      // 1b. The vanishing-point speed streak at the edges of a chase view + high-speed peripheral chromatic aberration (reuses CAS cE/cW)
      const amt = uStreak.mul(smoothstep(float(0.2), float(0.8), rd));
      const ca = uSpeed.mul(0.0012).mul(rd);
      const s1 = srcTex.sample(clamp(uv0.sub(delta.mul(amt)), 0.001, 0.999)).rgb;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const blurRgb: any = mix(sharpMb, sharpMb.mul(0.55).add(s1.mul(0.45)), smoothstep(float(0.0008), float(0.007), amt));

      const caMix = smoothstep(float(0.0004), float(0.002), ca).mul(0.28);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let col: any = vec3(mix(blurRgb.r, cE.r, caMix), blurRgb.g, mix(blurRgb.b, cW.b, caMix));

      // 1c. Depth of field: a circle of confusion from the focus distance. Beyond `uDofFarStart` the background softens toward a few
      // pixels (a long lens on the car in a replay, the far city behind a chase car); nearer than `uDofNear` goes soft too (the dash and
      // pillars when the eye is on the road). Six taps on a golden-angle disc sized by the pixel's own blur.
      const farCoc = smoothstep(uDofFarStart, uDofFarStart.mul(3.5), linDist).mul(float(1.0).sub(isSky.mul(0.4)));
      const nearCoc = float(1.0).sub(smoothstep(uDofNear.mul(0.45), uDofNear, linDist)).mul(uDofNearStr).mul(step(float(0.01), uDofNear));
      const coc = clamp(max(farCoc.mul(uDofStrength.mul(3.0)), nearCoc), 0.0, 1.0);
      const rad = vec2(uInvRes.x, uInvRes.y).mul(coc.mul(uDofMaxPx));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let dAcc: any = vec3(0.0, 0.0, 0.0);
      for (let k = 0; k < 6; k++) {
        const a = k * 2.39996 + 0.4, r = Math.sqrt((k + 0.5) / 6);
        dAcc = dAcc.add(srcTex.sample(clamp(uv0.add(rad.mul(vec2(Math.cos(a) * r, Math.sin(a) * r))), 0.001, 0.999)).rgb);
      }
      col = mix(col, dAcc.div(6.0), smoothstep(float(0.04), float(0.45), coc));

      // 1c. Subtle Far-Horizon Rayleigh Aerial Perspective (starts beyond 380 m so 0..380 m stays rich & contrasty, never double-fogging scene.fog!)
      const distEff = max(float(0.0), linDist.sub(uHazeStart));
      const hazeOpt = float(1.0).sub(exp(distEff.negate().mul(uHazeDensity).mul(float(0.36).add(uMistBoost.mul(0.24)))));
      const horizonBand = float(1.0).sub(smoothstep(float(0.20), float(0.86), uv0.y));
      const mistCol = mix(uFogCol, uSunCol.mul(0.96), clamp(uMistBoost.mul(0.30).add(uHazeSun).mul(horizonBand), 0.0, 0.38));
      const hazeAmt = clamp(hazeOpt.mul(uHazeCap.mul(0.947)), 0.0, uHazeCap).mul(float(1.0).sub(isSky)).mul(uHazeOn);
      col = mix(col, mistCol, hazeAmt);

      // 2. Water on the lens / windscreen (lensRain.ts): refraction + 2-tap diagonal sheet blur (2x cheaper than 4-tap on high tier)
      {
        const w = waterTex.sample(uv0);
        const n2 = w.rg.sub(0.5);
        const curve = clamp(length(n2).mul(2.2), 0.0, 1.0);
        const ruv = clamp(uv0.sub(vec2(n2.x, n2.y.negate()).mul(uWaterRefr)), 0.002, 0.998);
        const refr = srcTex.sample(ruv).rgb;
        const b = uWaterBlur.mul(float(1.0).sub(curve.mul(0.6)));
        const bl = srcTex.sample(clamp(ruv.add(vec2(b, b.mul(0.6))), 0.002, 0.998)).rgb
          .add(srcTex.sample(clamp(ruv.sub(vec2(b, b.mul(0.6))), 0.002, 0.998)).rgb).mul(0.5);
        const lumW = luminance(col);
        const n3 = normalize(vec3(n2.x.mul(2.4), n2.y.mul(2.4), float(0.55)));
        const glint = pow(max(float(0.0), dot(n3, normalize(vec3(-0.32, 0.62, 0.72)))), float(48.0))
          .mul(float(0.32).add(min(lumW, float(1.5)).mul(0.55)));
        const glint2 = pow(max(float(0.0), dot(n3, normalize(vec3(0.45, -0.5, 0.74)))), float(18.0)).mul(0.14);
        const rimDark = smoothstep(float(0.50), float(0.96), curve).mul(0.24);
        const rimSpec = smoothstep(float(0.65), float(0.98), curve).mul(min(lumW, float(1.0))).mul(0.16);   // the scene's own light on the rim (it was a fixed blue: neon rings at night)
        const wc = mix(refr, bl, float(1.0).sub(curve).mul(0.82)).mul(float(1.0).sub(rimDark)).add(vec3(glint.add(glint2).add(rimSpec)));
        col = mix(col, wc, clamp(w.a, 0.0, 1.0).mul(uWaterOn));
      }

      // 2b. Lens dirt (surfaceFx.ts): one tap. Dirt on the glass is lit by the scene behind it; bright light scatters through a dust film.
      {
        const dd = dirtTex.sample(uv0);
        const dl = luminance(col);
        const pale = smoothstep(float(0.28), float(0.5), max(dd.r, max(dd.g, dd.b)));
        const lit = dd.rgb.mul(mix(float(0.35).add(min(dl, float(2.0)).mul(0.35)), float(0.3).add(min(dl, float(2.0)).mul(1.15)), pale));
        const da = clamp(dd.a, 0.0, 1.0).mul(uLensDirtOn);
        col = mix(col, lit, da).add(dd.rgb.mul(da).mul(smoothstep(float(0.7), float(2.2), dl)).mul(0.45));
      }

      // 3. Photographic clarity micro-vibrance + fine dynamic film grain
      const luma = luminance(col);
      const sat = max(col.r, max(col.g, col.b)).sub(min(col.r, min(col.g, col.b)));
      col = mix(vec3(luma, luma, luma), col, float(1.0).add(uVibrance.mul(float(1.0).sub(clamp(sat.mul(1.4), 0.0, 1.0)))));
      const grain = fract(sin(dot(uv0.mul(1000.0).add(uTime), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      col = col.add(grain.mul(uGrain).mul(uPreAa));

      // 4. Optional Plajah film/tape lens looks (1=silent, 2=grindhouse, 3=vhs, 4=found, 5=night vision)
      const gL = luminance(col);
      // Silent film: warm sepia monochrome + flicker + fine scratches
      const flicker = float(0.92).add(sin(uTime.mul(27.0)).mul(0.08));
      const scratch = smoothstep(float(0.996), float(1.0), fract(sin(uv0.x.mul(173.0).add(uTime.mul(13.0))).mul(43758.5)));
      const silentCol = vec3(1.12, 0.96, 0.74).mul(pow(max(gL, float(1e-4)), float(1.12))).mul(flicker).add(scratch.mul(0.18));

      // Grindhouse: warm pushed midtones, crushed teal blacks, dirty grain
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cr: any = max(col.r, float(1e-4));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cg: any = max(col.g, float(1e-4));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cb: any = max(col.b, float(1e-4));
      const grindCol = vec3(
        pow(cr, float(0.92)).mul(1.10),
        pow(cg, float(1.06)).mul(0.96),
        pow(cb, float(1.18)).mul(0.84),
      ).add(grain.mul(0.045));

      // VHS camcorder: scanlines + horizontal chroma bleed + tape noise (reuses CAS neighbors -> zero extra fetches!)
      const scan = float(0.90).add(sin(uv0.y.mul(720.0)).mul(0.10));
      const vhsCol = vec3(cE.r, col.g, cW.b).mul(scan).add(grain.mul(0.03));

      // Found footage: slight handheld edge exposure + cool camcorder cast + sharp grain
      const foundCol = col.mul(vec3(0.94, 1.0, 1.04)).add(grain.mul(0.025));

      // Night vision: phosphor green luminance amplification + scanline reticle glow
      const nvAmp = clamp(pow(max(gL.mul(2.4), float(1e-4)), float(0.75)), 0.0, 1.6);
      const nvCol = vec3(0.16, 1.05, 0.30).mul(nvAmp).mul(scan).add(grain.mul(0.06));

      col = abs(uLensMode.sub(1.0)).lessThan(0.25).select(silentCol, col);
      col = abs(uLensMode.sub(2.0)).lessThan(0.25).select(grindCol, col);
      col = abs(uLensMode.sub(3.0)).lessThan(0.25).select(vhsCol, col);
      col = abs(uLensMode.sub(4.0)).lessThan(0.25).select(foundCol, col);
      col = abs(uLensMode.sub(5.0)).lessThan(0.25).select(nvCol, col);

      return vec4(col, float(1.0));
    },

    finish(resolved) {
      // the same luma-weighted 5-tap CAS, on the TRAA-resolved image (a touch lighter: TRAA's own resolve is already crisp), then the grain
      uPreAa.value = 0;
      const uv0 = barrelUv(uBarrel);
      const s0 = resolved.sample(uv0).rgb;
      const cN = resolved.sample(clamp(uv0.add(vec2(float(0.0), uInvRes.y)), 0.001, 0.999)).rgb;
      const cS = resolved.sample(clamp(uv0.sub(vec2(float(0.0), uInvRes.y)), 0.001, 0.999)).rgb;
      const cE = resolved.sample(clamp(uv0.add(vec2(uInvRes.x, float(0.0))), 0.001, 0.999)).rgb;
      const cW = resolved.sample(clamp(uv0.sub(vec2(uInvRes.x, float(0.0))), 0.001, 0.999)).rgb;
      const mnL = min(s0.g, min(min(cN.g, cS.g), min(cE.g, cW.g)));
      const mxL = max(s0.g, max(max(cN.g, cS.g), max(cE.g, cW.g)));
      const amp = sqrt(clamp(min(mnL, float(2.0).sub(mxL)).div(max(mxL, float(1e-4))), 0.0, 1.0));
      const w = amp.mul(uSharpness).mul(-0.16);
      let col = clamp(s0.add(cN.add(cS).add(cE).add(cW).mul(w)).div(max(float(1.0).add(w.mul(4.0)), float(0.25))), vec3(0.0, 0.0, 0.0), vec3(24.0, 24.0, 24.0));
      const grain = fract(sin(dot(uv0.mul(1000.0).add(uTime), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      col = col.add(grain.mul(uGrain));
      return vec4(col, float(1.0));
    },

    update(opts) {
      elapsed += opts.dt;
      uTime.value = elapsed;
      uSpeed.value = Math.max(0, Math.min(1, opts.speed01));
      uStreak.value = Math.max(0, Math.min(0.06, opts.streak ?? 0.026 * uSpeed.value));
      uAspect.value = Math.max(0.3, opts.aspect);
      if (opts.vibrance !== undefined) uVibrance.value = opts.vibrance;
      if (opts.grain !== undefined) uGrain.value = opts.grain;
      if (opts.lens !== undefined) uLensMode.value = LENS_MODE_INDEX[opts.lens] ?? 0;
      if (opts.hazeOn !== undefined) uHazeOn.value = opts.hazeOn ? 1 : 0;
      if (opts.hazeDensity !== undefined) uHazeDensity.value = opts.hazeDensity;
      if (opts.hazeStart !== undefined) uHazeStart.value = opts.hazeStart;
      if (opts.hazeCap !== undefined) uHazeCap.value = opts.hazeCap;
      if (opts.hazeSun !== undefined) uHazeSun.value = opts.hazeSun;
      if (opts.mistBoost !== undefined) uMistBoost.value = opts.mistBoost;
      if (opts.coolShadows !== undefined) uCool.value = opts.coolShadows;
      if (opts.fogColor) uFogCol.value.copy(opts.fogColor);
      if (opts.sunColor) uSunCol.value.copy(opts.sunColor);
      if (opts.dofStrength !== undefined) uDofStrength.value = opts.dofStrength;
      if (opts.dofFarStart !== undefined) uDofFarStart.value = opts.dofFarStart;
      if (opts.camNear !== undefined) uCamNear.value = Math.max(0.05, opts.camNear);
      if (opts.camFar !== undefined) uCamFar.value = Math.max(100, opts.camFar);
      if (opts.invWidth !== undefined && opts.invHeight !== undefined) {
        uInvRes.value.set(opts.invWidth, opts.invHeight);
      }
      if (opts.sharpness !== undefined) uSharpness.value = opts.sharpness;

      if (opts.lensRain && opts.lensRain.amount > 0) {
        waterTex.value = opts.lensRain.texture; uWaterOn.value = 1;
        uWaterRefr.value = opts.lensRain.uniforms.uLensRefr.value; uWaterBlur.value = opts.lensRain.uniforms.uLensBlur.value;
      } else uWaterOn.value = 0;
      if (opts.dofNear !== undefined) uDofNear.value = opts.dofNear;
      if (opts.dofNearStrength !== undefined) uDofNearStr.value = opts.dofNearStrength;
      if (opts.dofMaxPx !== undefined) uDofMaxPx.value = opts.dofMaxPx;
      if (opts.carMatrix) { uCarInv.value.copy(opts.carMatrix).invert(); uCarOn.value = 1; if (opts.carBox) uCarBox.value.copy(opts.carBox); else uCarBox.value.set(1.15, 1.7, 2.6); } else uCarOn.value = 0;
      const cam = opts.camera as THREE.PerspectiveCamera | undefined;
      if (cam) {
        cam.updateMatrixWorld();
        viewInv.copy(cam.matrixWorld).invert();
        curViewProj.multiplyMatrices(cam.projectionMatrix, viewInv);
        uInvProj.value.copy(cam.projectionMatrixInverse);
        uCamWorld.value.copy(cam.matrixWorld);
        camPos.setFromMatrixPosition(cam.matrixWorld);
        camDir.set(0, 0, -1).transformDirection(cam.matrixWorld);
        // a cut (or a teleport, or a snap of the view) has no "last frame" to blur from
        const cut = !havePrev || !!opts.cut || camPos.distanceToSquared(prevCamPos) > 12 * 12 || camDir.dot(prevCamDir) < 0.82;
        uPrevViewProj.value.copy(cut ? curViewProj : prevViewProj);
        // a frame at 30 fps covers twice the motion of one at 60: blur by shutter time, not by frame
        uMotion.value = Math.max(0, opts.motion ?? 0) * Math.min(1.6, (1 / 60) / Math.max(1 / 240, opts.dt || 1 / 60));
        prevViewProj.copy(curViewProj); prevCamPos.copy(camPos); prevCamDir.copy(camDir); havePrev = true;
      } else uMotion.value = 0;
      uBarrel.value = Math.max(0, Math.min(0.6, opts.barrel ?? 0));
      if (opts.lensDirt && opts.lensDirt.amount > 0) { dirtTex.value = opts.lensDirt.texture; uLensDirtOn.value = 1; }
      else uLensDirtOn.value = 0;
    },
  };
}
