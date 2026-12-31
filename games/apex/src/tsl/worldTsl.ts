import { pickedPlant } from '../../../../playkit/render/plantField';
import { lightAsLeaf } from '../../../../playkit/render/leafLight';
import { surfaceVisibility } from '../../../../playkit/world/viewDetail';
// games/apex/src/tsl/worldTsl.ts
//
// Unified WebGPU / TSL ports of Apex's world environment custom shaders:
//   1. `createApexSkyTslMaterial` + `createApexCirrusTslMaterial` (`sky.ts`):
//      Equirectangular base/overcast/storm sky panoramas + animated sunlit silver-lining clouds +
//      sun disc & corona + night stars & moon + lightning flash + Rayleigh/Mie horizon haze.
//   2. `createApexWaterTslMaterial` (`water.ts`):
//      Flow-map advected dual-phase ripples + rotated open-lake swells + rain rings + Fresnel sky
//      reflection + sun glints & glitter + shoreline/rapids/whitecap foam + soft bank feathering.
//   3. `createApexTreeTslMaterial` + `createApexTreeCardLodTslMaterial` (`trees.ts`):
//      Instanced wind sway + hashed grazing leaf breakup + smooth near-radius card cross-fade.
//   4. `createApexGrassStrandTslMaterial` (`vegetation.ts` + `strandFurEngine.ts`):
//      Curved 3D multi-blade strand wind gust waves + 4-point car-wake/tire trample + chlorophyll
//      gradient + wet sheen + warm backlit SSS + Kajiya-Kay anisotropic blade highlight + Playkit SH9 GI.
//   5. `createApexIronportTerrainTslMaterial` (`region.ts` `applyTerrainDetail`):
//      Satellite albedo + `city_mask.png` asphalt/sidewalk/curb/trench-cutout + `landclass.png` +
//      Wine Country tulip rows + dark Lake Superior basalt cliffs & alpine snow + wet puddles (SSR-ready)
//      + Playkit SH9 GI bounce.

import * as THREE from 'three/webgpu';
import {
  abs, asin, atan, attribute, cameraFar, cameraPosition, cameraViewMatrix, clamp, color as tslColor, cos, cross, dFdx, dFdy, directionToFaceDirection, dot, exp, float, floor, fract, int, normalMap,
  instanceIndex, length, luminance, max, min, mix, modelWorldMatrix, mx_fractal_noise_float,
  normalLocal, normalView, normalViewGeometry, normalWorld, normalWorldGeometry, normalize, positionGeometry, positionLocal, positionView,
  positionViewDirection, positionWorld, pow, reflect, screenCoordinate, sin, smoothstep, sqrt, step,
  texture as tslTexture, transformNormalToView, uv, vec2, vec3, vec4, vertexColor, varying,
} from 'three/tsl';
import { frameUniform as uniform, frameUniformArray as uniformArray } from '../../../../playkit/render/frameUniform';
import { manyShape } from '../../../../playkit/render/manyShapes';
import { rippleSlopeNode, type WaveField } from '../../../../playkit/water/waves';
import {
  enhanceMaterialWithPlaykitGi,
  type PlaykitGiUniforms,
} from '../../../../playkit/render/liveLighting';
import {
  apexHeadlightSpotTsl,
  APEX_ASPHALT_OLD,
  tslPuddle,
  type ApexTslSharedUniforms,
} from './apexMaterialsTsl';
import { streetSample, walkSample } from './groundSurf';
import { sinkNear } from './groundCut';
import { cityDomeTsl, citySkyTsl, glowUniformValue, nightStarsTsl } from './nightSkyTsl';
import { samplePhysicalSkyTsl } from '../../../../playkit/render/physicalSkyTsl';
import type { SkyState } from '../sky';
import type { WaterState } from '../water';

/** a view-space direction turned toward the viewer on back faces (DoubleSide); typed loosely like the other TSL helpers here */
/** leaves lit by playkit's leafLight.ts, inside the lighting; `?leaflight=0`: the glow painted on, as before */
export const LEAF_LIGHT = typeof location === 'undefined' || !/[?&]leaflight=0/.test(location.search);
/** the sky's and the ground's light on a leaf's far side, as strong as the bounce light on its near one */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const leafSky = (gi: PlaykitGiUniforms | undefined): { up: any; down: any } | undefined => gi && { up: gi.uGiUpper.rgb.mul(0.24), down: gi.uGiLower.rgb.mul(0.24) };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function faceToViewer(n: any): any {
  return directionToFaceDirection(n);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tslHash21(p: any): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q: any = fract(p.mul(vec2(123.34, 456.21)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = q.add(dot(q, q.add(45.32)));
  return fract(r.x.mul(r.y));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tslNoise2(p: any): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const i: any = floor(p);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f: any = fract(p);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const u: any = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = tslHash21(i);
  const b = tslHash21(i.add(vec2(1.0, 0.0)));
  const c = tslHash21(i.add(vec2(0.0, 1.0)));
  const d = tslHash21(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// =============================================================================
// 1. SKY DOME + CIRRUS (TSL port of `sky.ts`)
// =============================================================================

export interface ApexSkyTslHandle {
  material: THREE.MeshBasicNodeMaterial;
  setBaseTexture(t: THREE.Texture): void;
  setNextTexture(t: THREE.Texture): void;
  setBaseBlend(blend: number): void;
  setOvercastTexture(t: THREE.Texture): void;
  setStormTexture(t: THREE.Texture): void;
  setNightOvercastTexture(t: THREE.Texture): void;
  setNightStormTexture(t: THREE.Texture): void;
  /** which of the base / next panoramas is the clear night (it gives way to city light; a photograph the player picked does not) */
  setEyeNight(base: boolean, next: boolean): void;
  setPhysicalSkyTexture(t: THREE.Texture): void;
  setMoonDir(v: THREE.Vector3): void;
  update(dt: number, st: SkyState): void;
  /** review hook: the dome's live uniforms (detail noise, physical sky mix) for A/B in scripts */
  debug: Record<string, { value: unknown }>;
}

export function createApexSkyTslMaterial(placeholder?: THREE.Texture): ApexSkyTslHandle {
  const blank = placeholder ?? (() => {
    const d = new THREE.DataTexture(new Uint8Array([120, 160, 220, 255]), 1, 1);
    d.needsUpdate = true;
    return d;
  })();

  const baseTexNode = tslTexture(blank);
  const nextTexNode = tslTexture(blank);
  const overTexNode = tslTexture(blank);
  const stormTexNode = tslTexture(blank);
  const nightOverTexNode = tslTexture(blank);
  const nightStormTexNode = tslTexture(blank);
  const blankHalf = new THREE.DataTexture(
    new Uint16Array([
      THREE.DataUtils.toHalfFloat(0.25),
      THREE.DataUtils.toHalfFloat(0.45),
      THREE.DataUtils.toHalfFloat(0.85),
      THREE.DataUtils.toHalfFloat(1.0),
    ]),
    1,
    1,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  blankHalf.minFilter = THREE.LinearFilter;
  blankHalf.magFilter = THREE.LinearFilter;
  blankHalf.needsUpdate = true;
  const physSkyTexNode = tslTexture(blankHalf);

  const uBaseBlend = uniform(0);
  const uMixOver = uniform(0);
  const uMixStorm = uniform(0);
  const uSunAmt = uniform(1);
  const uNight = uniform(0);
  const uTime = uniform(0);
  const uFogAmt = uniform(0);
  const uDark = uniform(0);
  const uFlash = uniform(0);
  // Step 2 (physicalSky.ts): 1 = Hillaire Sky-View LUT physical atmosphere, 0 = legacy panorama/ramp (?physsky=0 off switch)
  const uPhysLutOn = uniform(0);
  // 1 = preserve photographic cloud formations relit over the physical sky, 0 = pure physical sky dome (?skyphoto=0)
  const uPhotoClouds = uniform(1);
  // 0: the procedural cloud 'detail' on top of the panorama drew faceted diagonal streaks across clear skies (tslHash21 is correlated
  // on integer cells, and at this scale its value-noise cells read as flat planes). The photographic panorama already holds the clouds.
  const uDetail = uniform(0);
  // the procedural sky mixed over the panorama: 1 as always, 0 for a panorama that is itself the light (showcaseStretch.ts)
  const uPhysK = uniform(1);
  // a clear high sun: the photograph alone, as bright against the sunlit ground as a real sky is (see SkyState.clearDay)
  const uClearDay = uniform(0), uClearSky = uniform(0.52);
  const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  const uSunCol = uniform(new THREE.Color(1, 0.9, 0.7));
  const uFog = uniform(new THREE.Color(0.7, 0.8, 0.9));
  const uMoonDir = uniform(new THREE.Vector3(0.45, 0.62, -0.64).normalize());

  // city light: how washed out the sky is here, which of the two panoramas is the clear night, and the glow of two cities on the horizon
  const uCity = uniform(0);
  const uEyeBase = uniform(0);
  const uEyeNext = uniform(0);
  const uGlowA = uniform(glowUniformValue());
  const uGlowB = uniform(glowUniformValue());

  const dir = normalize(positionLocal);
  const eqU = atan(dir.z, dir.x).mul(0.15915494).add(0.5);
  const eqV = asin(clamp(dir.y, -1.0, 1.0)).mul(0.31830989).add(0.5);
  const eqUv = vec2(eqU, eqV);

  const nightWeatherK = smoothstep(float(0.32), float(0.82), uNight);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const citySky: any = citySkyTsl(dir);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = mix(baseTexNode.sample(eqUv).rgb, citySky, uEyeBase.mul(uCity));
  col = mix(col, mix(nextTexNode.sample(eqUv).rgb, citySky, uEyeNext.mul(uCity)), uBaseBlend);
  const overSample = mix(overTexNode.sample(eqUv).rgb, nightOverTexNode.sample(eqUv).rgb, nightWeatherK);
  const stormSample = mix(stormTexNode.sample(eqUv).rgb, nightStormTexNode.sample(eqUv).rgb, nightWeatherK);
  const photoOver = uMixOver.mul(uPhotoClouds);
  const photoStorm = uMixStorm.mul(uPhotoClouds);
  col = mix(col, overSample, photoOver);
  col = mix(col, stormSample, photoStorm);

  // Physical Rayleigh-Mie solar sky grounding matching true sun elevation, color temperature & exposure.
  // Preserve 88% of user's real photographic night panoramas (Milky Way, Moonlit Clouds, Aurora, Urban Night Clouds & Night Lightning)!
  const up = max(dir.y, float(0.0));
  const sunEl = clamp(uSunDir.y, -0.35, 1.0);
  const notNight = float(1.0).sub(nightWeatherK);
  const dayFactor = smoothstep(float(-0.08), float(0.24), sunEl).mul(notNight);
  const goldenFactor = smoothstep(float(-0.04), float(0.08), sunEl).mul(float(1.0).sub(smoothstep(float(0.22), float(0.46), sunEl))).mul(notNight);
  const twilightFactor = smoothstep(float(-0.22), float(-0.02), sunEl).mul(float(1.0).sub(smoothstep(float(0.02), float(0.16), sunEl))).mul(notNight);
  const sd = max(dot(dir, uSunDir), float(1e-4));

  const zenithDay = mix(vec3(0.12, 0.30, 0.68), vec3(0.075, 0.23, 0.65), smoothstep(float(0.15), float(0.7), sunEl));
  const zenithGold = vec3(0.11, 0.21, 0.48);
  const zenithNight = vec3(0.006, 0.012, 0.032);
  const physZenith = mix(mix(zenithNight, mix(zenithDay, zenithGold, goldenFactor.mul(0.78)), dayFactor), vec3(0.05, 0.09, 0.22), twilightFactor.mul(0.65));

  const horizDay = mix(vec3(0.64, 0.78, 0.94), vec3(0.54, 0.72, 0.92), smoothstep(float(0.2), float(0.7), sunEl));
  const horizGold = vec3(1.00, 0.54, 0.24);
  const horizTwil = vec3(0.42, 0.28, 0.44);
  const horizNight = vec3(0.020, 0.032, 0.064);
  const physHoriz = mix(mix(horizNight, mix(horizDay, horizGold, goldenFactor.mul(0.90)), dayFactor), horizTwil, twilightFactor.mul(0.75));
  const physSkyBase = mix(physHoriz, physZenith, pow(max(up, float(1e-4)), float(0.46)));
  const physSky = physSkyBase.add(
    uSunCol.mul(pow(sd, float(5.0))).mul(float(1.0).sub(smoothstep(float(0.0), float(0.44), up)))
      .mul(float(0.26).add(goldenFactor.mul(0.62))).mul(dayFactor).mul(float(1.0).sub(uMixOver.mul(0.82))),
  );
  const photoCol = col;
  const photoLum = luminance(photoCol);
  const physMix = mix(float(0.32).add(goldenFactor.mul(0.24)), float(0.10), nightWeatherK).mul(float(1.0).sub(uMixOver.mul(0.65))).mul(uPhysK);
  let legacyCol = mix(photoCol, physSky, physMix.mul(float(1.0).sub(uClearDay)));
  legacyCol = legacyCol.mul(mix(mix(float(1.0), float(1.10), dayFactor.mul(float(1.0).sub(uMixOver.mul(0.75))).mul(float(1.0).sub(uNight))), uClearSky, uClearDay));
  // Keep night sky panorama crisp & luminous (Milky Way, Aurora, Moonlit clouds & lightning)
  legacyCol = legacyCol.mul(mix(float(1.0), float(1.15), nightWeatherK));

  // Step 2: Hillaire (2020) physical sky from 64x32 Sky-View LUT (1 bilinear tap, exact horizon & twilight ozone physics!)
  const lutSky = samplePhysicalSkyTsl(physSkyTexNode, dir, uSunDir);
  // Separate bright low-saturation photographic clouds from blue panorama sky so clear sky is 100% physical LUT while clouds stay crisp
  const pMax = max(photoCol.r, max(photoCol.g, photoCol.b));
  const pMin = min(photoCol.r, min(photoCol.g, photoCol.b));
  const pSat = pMax.sub(pMin).div(max(pMax, float(0.05)));
  const pCloud = smoothstep(float(0.30), float(0.72), photoLum)
    .mul(float(1.0).sub(smoothstep(float(0.20), float(0.56), pSat)))
    .mul(smoothstep(float(0.01), float(0.14), dir.y));
  const cloudRelit = lutSky.mul(0.42).add(uSunCol.mul(0.62).add(lutSky.mul(0.48)).mul(photoLum));
  const overDeckW = max(uMixOver, uMixStorm);
  let physLutCol = mix(lutSky, cloudRelit, pCloud.mul(uPhotoClouds).mul(0.84).mul(float(1.0).sub(overDeckW.mul(0.75))));
  // Weather overcast/storm panoramas blend over the physical sky while inheriting its physical luminance
  const overDeckLit = photoCol.mul(clamp(luminance(lutSky).mul(1.08), float(0.28), float(1.35)));
  physLutCol = mix(physLutCol, overDeckLit, overDeckW.mul(0.80).mul(uPhotoClouds));
  // Night transitions cleanly to the user's real Milky Way / Aurora / Moonlit clouds panorama
  physLutCol = mix(physLutCol, photoCol.mul(1.15), nightWeatherK.mul(0.92));

  col = mix(legacyCol, physLutCol, uPhysLutOn.mul(uPhysK));

  const lum = luminance(col);
  const cloudy = smoothstep(float(0.26), float(0.76), lum.add(float(1.0).sub(uSunAmt).mul(0.14)));

  // Daytime cloud projection micro-structure (disabled at night so photographic Milky Way / Aurora / Night clouds never get muddied!)
  const cp2 = dir.xz.div(up.add(0.18)).mul(1.7).add(vec2(uTime.mul(0.012), uTime.mul(0.006)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const n1: any = tslNoise2(cp2).mul(0.65).add(tslNoise2(cp2.mul(2.4).add(3.7)).mul(0.35));
  const detailMask = smoothstep(float(-0.02), float(0.16), dir.y).mul(uDetail).mul(notNight);
  col = col.mul(float(1.0).add(detailMask.mul(n1.sub(0.5).mul(0.88)).mul(cloudy.add(0.22))));
  col = mix(col, col.mul(float(0.86).add(smoothstep(float(0.34), float(0.66), n1).mul(0.44))), detailMask.mul(0.45).mul(cloudy));

  const silver = pow(sd, float(6.0)).mul(float(0.35).add(smoothstep(float(0.38), float(0.78), n1).mul(0.65))).mul(cloudy).mul(detailMask);
  const alpenglow = goldenFactor.mul(smoothstep(float(0.35), float(0.74), n1)).mul(float(1.0).sub(smoothstep(float(0.05), float(0.55), up))).mul(detailMask);
  col = col.add(uSunCol.mul(silver.mul(0.56).add(alpenglow.mul(0.30))).mul(uSunAmt).mul(float(1.0).sub(uNight)).mul(float(1.0).sub(uMixOver.mul(0.72))));

  // Sun disc + corona glow (physical mode already has Mie aureole in LUT, so keep crisp solar disc + tight corona!)
  const disc = smoothstep(float(0.99935), float(0.99975), sd);
  const coronaScale = mix(float(1.0), float(0.38), uPhysLutOn);
  const glow = pow(sd, float(120.0)).mul(0.68).mul(coronaScale).add(pow(sd, float(14.0)).mul(0.22).add(pow(sd, float(3.0)).mul(0.07)).mul(float(1.0).sub(uClearDay.mul(0.8))).mul(float(1.0).sub(uPhysLutOn.mul(0.85))));
  const vis = uSunAmt.mul(float(1.0).sub(uMixOver.mul(0.88)));
  col = col.add(uSunCol.mul(disc.mul(10.5).add(glow.mul(2.5))).mul(vis).mul(float(1.0).sub(uNight)));

  // Stars as the eye sees them (nightSkyTsl.ts). When 3D volumetric clouds are active (uPhotoClouds=0), stars stay behind the 3D clouds so gaps reveal real stars!
  const starVis = smoothstep(float(0.55), float(0.94), uNight)
    .mul(float(1.0).sub(photoOver))
    .mul(float(1.0).sub(photoStorm));
  const eyeNight = mix(uEyeBase, uEyeNext, uBaseBlend);
  col = col.add(nightStarsTsl(dir, uCity, uTime).mul(starVis).mul(mix(float(0.35), float(1.0), eyeNight)));

  const md = max(dot(dir, uMoonDir), float(1e-4));
  const moonGlow = smoothstep(float(0.9994), float(0.99985), md).mul(1.8)
    .add(pow(md, float(180.0)).mul(0.28))
    .add(pow(md, float(12.0)).mul(0.05));
  col = col.add(vec3(0.88, 0.93, 1.0).mul(moonGlow).mul(uNight).mul(float(1.0).sub(photoOver.mul(0.88))).mul(float(1.0).sub(photoStorm)));

  // Weather darkening + lightning flash
  col = col.mul(float(1.0).sub(uDark.mul(0.30).mul(notNight)));
  col = col.add(vec3(0.62, 0.72, 1.0).mul(uFlash).mul(cloudy.mul(0.9).add(0.25)));

  // Rayleigh + Mie horizon aerial perspective (in physical LUT mode, clear horizon scatter already lives in lutSky!)
  const hzBase = clamp(float(1.0).sub(clamp(dir.y, 0.0, 1.0)), 0.0, 1.0);
  const hz2 = hzBase.mul(hzBase);
  const hz = hz2.mul(hz2);
  const sd3 = sd.mul(sd).mul(sd);
  const sd12 = sd3.mul(sd3).mul(sd3).mul(sd3);
  const mieHz = clamp(sd3.mul(0.30).add(sd12.mul(0.58)), 0.0, 0.86).mul(vis).mul(float(1.0).sub(uNight)).mul(float(1.0).sub(uClearDay.mul(0.75)));
  const hzCol = mix(uFog, uSunCol.mul(1.22), mieHz);
  const hzWeight = mix(float(0.34).add(uFogAmt.mul(0.66)), float(0.08).add(uFogAmt.mul(0.84)), uPhysLutOn);
  col = mix(col, hzCol, clamp(hz.mul(hzWeight), 0.0, 1.0));
  col = col.add(cityDomeTsl(dir, uGlowA).add(cityDomeTsl(dir, uGlowB)).mul(nightWeatherK).mul(float(1.0).sub(uMixOver.mul(0.6))));
  col = mix(col, mix(hzCol, lutSky, uPhysLutOn.mul(float(1.0).sub(uFogAmt)).mul(notNight)), smoothstep(float(0.0), float(-0.10), dir.y));

  const mat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    transparent: false,
  });
  mat.colorNode = col;

  let elapsed = 0;
  return {
    material: mat,
    setBaseTexture(t: THREE.Texture) { baseTexNode.value = t; },
    setNextTexture(t: THREE.Texture) { nextTexNode.value = t; },
    setBaseBlend(blend: number) { uBaseBlend.value = Math.max(0, Math.min(1, blend)); },
    setOvercastTexture(t: THREE.Texture) { overTexNode.value = t; },
    setStormTexture(t: THREE.Texture) { stormTexNode.value = t; },
    setNightOvercastTexture(t: THREE.Texture) { nightOverTexNode.value = t; },
    setNightStormTexture(t: THREE.Texture) { nightStormTexNode.value = t; },
    setEyeNight(base: boolean, next: boolean) { uEyeBase.value = base ? 1 : 0; uEyeNext.value = next ? 1 : 0; },
    setPhysicalSkyTexture(t: THREE.Texture) { physSkyTexNode.value = t; },
    setMoonDir(v: THREE.Vector3) { uMoonDir.value.copy(v).normalize(); },
    debug: { uClearSky, uDetail, uSunAmt, uFogAmt, uMixOver, uPhysK, uPhysLutOn, uPhotoClouds, uCity, uGlowA, uGlowB, uEyeBase } as unknown as Record<string, { value: unknown }>,
    update(dt: number, st: SkyState) {
      elapsed += dt;
      uTime.value = elapsed;
      uSunDir.value.copy(st.sunDir);
      uSunCol.value.copy(st.sunCol);
      uSunAmt.value = st.sunAmt;
      uClearDay.value = st.clearDay ?? 0;
      uNight.value = st.night;
      uFog.value.copy(st.fog);
      uFogAmt.value = st.fogAmt;
      uMixOver.value = st.mixOver;
      uMixStorm.value = st.mixStorm;
      uDark.value = st.dark;
      uFlash.value = st.flash;
      uCity.value = st.city ?? 0;
      uPhysLutOn.value = st.physLutOn ?? 0;
      uPhotoClouds.value = st.photoClouds ?? 1;
      if (st.glowA) uGlowA.value.copy(st.glowA); else uGlowA.value.z = 0;
      if (st.glowB) uGlowB.value.copy(st.glowB); else uGlowB.value.z = 0;
    },
  };
}

/** High wispy cirrus cloud layer with smooth radial horizon fade & dynamic day/sunset/night tinting (TSL port of `sky.ts` cirrus). */
export function createApexCirrusTslMaterial(cirrusTex: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const uTint = uniform(new THREE.Color(1, 1, 1));
  const uOp = uniform(1.0);
  mat.userData.uTint = uTint;
  mat.userData.uOp = uOp;
  const texSample = tslTexture(cirrusTex, uv());
  const radial = smoothstep(float(1.0), float(0.25), length(uv().mul(2.0).sub(1.0)));
  mat.colorNode = texSample.rgb.mul(uTint);
  mat.opacityNode = texSample.a.mul(radial).mul(uOp);
  return mat;
}

// =============================================================================
// 2. FLOW-ADVECTED LAKE & RIVER WATER (TSL port of `water.ts`)
// =============================================================================

export interface ApexWaterTslOptions {
  normalTex: THREE.Texture;
  flowTex?: THREE.Texture;
  carveTex?: THREE.Texture;
  skyTex?: THREE.Texture;
  region: THREE.Vector4; // (x0, z0, rw, rh)
  edge: THREE.Vector2;
  /** Era Clash's Gerstner waves on the lake and river (waterPhysics.ts): the mesh is a camera-following grid displaced by them */
  swell?: ApexWaterSwell;
}

/** the waves drawn on the water: the same field the cars, the walker and the wake feel on the CPU */
export interface ApexWaterSwell {
  field: WaveField;
  /** the grid mesh's world origin (it follows the camera; the rest position of a vertex is positionLocal.xz + origin.xz) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  origin: any;
  /** the old water plane's footprint (x0, z0, x1, z1): nothing is drawn outside it */
  clip: THREE.Vector4;
  /** the swell's strength from the carved depth, the same formula as the CPU (waterPhysics.ts swellAmp) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  amp: (depthAt: (xz: any) => any, xz: any) => any;
}

export interface ApexWaterTslHandle {
  material: THREE.MeshBasicNodeMaterial;
  setFlowTexture(t: THREE.Texture): void;
  setSkyTexture(t: THREE.Texture): void;
  update(dt: number, s: WaterState): void;
}

export function createApexWaterTslMaterial(opts: ApexWaterTslOptions): ApexWaterTslHandle {
  const blankFlow = opts.flowTex ?? (() => {
    const d = new THREE.DataTexture(new Uint8Array([128, 128, 255, 0]), 1, 1);
    d.needsUpdate = true;
    return d;
  })();
  const blankCarve = opts.carveTex ?? (() => {
    const d = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    d.needsUpdate = true;
    return d;
  })();
  const blankSky = opts.skyTex ?? (() => {
    const d = new THREE.DataTexture(new Uint8Array([140, 168, 204, 255]), 1, 1);
    d.needsUpdate = true;
    return d;
  })();

  const flowTexNode = tslTexture(blankFlow);
  const carveTexNode = tslTexture(blankCarve);
  const skyTexNode = tslTexture(blankSky);

  const uTime = uniform(0);
  const uSunAmt = uniform(1);
  const uWind = uniform(0.25);
  const uRain = uniform(0);
  const uFogNear = uniform(9000);
  const uFogFar = uniform(42000);
  const uMapFade = uniform(0);
  const uSkyDim = uniform(1);
  const uHaveSky = uniform(opts.skyTex ? 1 : 0);
  const uStorm = uniform(0);
  const uGlint = uniform(0.45);
  const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  const uSunCol = uniform(new THREE.Color(1, 1, 1));
  const uFog = uniform(new THREE.Color(0.7, 0.8, 0.9));
  const uRegion = uniform(opts.region.clone());
  const uEdge = uniform(opts.edge.clone());
  const uWindDir = uniform(new THREE.Vector2(0.8, 0.25).normalize());

  const wp = positionWorld.xz;
  const fuv = wp.sub(uRegion.xy).div(uRegion.zw);
  const inside = fuv.x.greaterThan(0.0).and(fuv.x.lessThan(1.0)).and(fuv.y.greaterThan(0.0)).and(fuv.y.lessThan(1.0));
  const fuvC = clamp(fuv, 0.0, 1.0);
  // past the map's edge the water carries on as it was there and deepens to open lake over 1.8 km (it changed colour along a ruled line)
  const off = smoothstep(float(0.0), float(1800.0), length(fuv.sub(fuvC).mul(uRegion.zw)));
  const fl = mix(flowTexNode.sample(fuvC), vec4(0.5, 0.5, 1.0, 0.0), off);
  const cv = mix(carveTexNode.sample(fuvC), vec4(0.0, 0.0, 0.0, 0.0), off);
  const flow = fl.rg.sub(0.5).mul(4.4);
  const rawDep = max(fl.b, cv.b);
  const dep = max(rawDep.mul(rawDep).mul(12.0), inside.select(float(0.0), float(3.0)));
  const shore = fl.a.mul(float(1.0).sub(cv.a.mul(0.92)));
  const spd = length(flow);

  const riverFallback = vec2(-0.38, 0.92);
  const windDrift = uWindDir.mul(float(0.95).add(uWind.mul(1.45)));
  const baseCur = spd.greaterThan(0.18).select(
    flow.mul(1.35),
    mix(windDrift, riverFallback.mul(1.55), smoothstep(float(8.5), float(2.2), dep).mul(float(1.0).sub(off))),
  );
  const cur = baseCur.add(uWindDir.mul(float(0.42).add(uWind.mul(0.85))).mul(float(1.0).sub(smoothstep(float(0.4), float(1.8), spd))));
  const curSpd = length(cur);
  const curDir = cur.div(max(curSpd, float(0.001)));
  const curPerp = vec2(curDir.y.negate(), curDir.x);

  const T = float(3.2);
  const ph0 = fract(uTime.div(T));
  const ph1 = fract(uTime.div(T).add(0.5));
  const wgt = abs(ph0.mul(2.0).sub(1.0));

  // Nothing periodic may be turned by the current's direction at a pixel: positions are kilometres from the origin, so a direction that changes by a
  // hair from one metre to the next swings the phase by whole waves and draws fingerprint rings. The current carries the texture; the wind, one
  // direction everywhere, turns the wave trains.
  const a0 = wp.div(9.5).sub(cur.mul(ph0).mul(T).div(9.5));
  const a1 = wp.div(9.5).sub(cur.mul(ph1).mul(T).div(9.5));
  const b0 = wp.div(3.1).sub(cur.mul(1.45).mul(ph0).mul(T).div(3.1)).add(vec2(0.37, 0.11));
  const b1 = wp.div(3.1).sub(cur.mul(1.45).mul(ph1).mul(T).div(3.1)).add(vec2(0.37, 0.11));

  const wpR = vec2(wp.x.mul(0.8).sub(wp.y.mul(0.6)), wp.x.mul(0.6).add(wp.y.mul(0.8)));
  const wpR2 = vec2(wp.x.mul(-0.53).add(wp.y.mul(0.85)), wp.x.mul(-0.85).sub(wp.y.mul(0.53)));
  // (nor may anything drift by current x time: neighbours part company for ever, and the water tears itself up the longer the game runs)
  const c0 = wpR.div(26.0).sub(uWindDir.mul(1.9).mul(uTime).div(26.0)).add(vec2(0.19, 0.63));
  const c1 = wpR2.div(64.0).sub(uWindDir.mul(2.3).mul(uTime).div(64.0)).add(vec2(0.47, 0.29));

  const ta0 = tslTexture(opts.normalTex, a0);
  const ta1 = tslTexture(opts.normalTex, a1);
  const nA = mix(ta0.xyz, ta1.xyz, wgt).mul(2.0).sub(1.0);
  const nB = mix(tslTexture(opts.normalTex, b0).xyz, tslTexture(opts.normalTex, b1).xyz, wgt).mul(2.0).sub(1.0);
  const tc0 = tslTexture(opts.normalTex, c0);
  const tc1 = tslTexture(opts.normalTex, c1);
  const nC = tc0.xyz.mul(2.0).sub(1.0).mul(0.58).add(tc1.xyz.mul(2.0).sub(1.0).mul(0.42));

  const swellDir = vec2(uWindDir.x.mul(0.82).sub(uWindDir.y.mul(0.57)), uWindDir.x.mul(0.57).add(uWindDir.y.mul(0.82)));   // 35 degrees off the wind
  const swell1 = dot(wp, swellDir).mul(0.19).sub(uTime.mul(1.75));
  const swell2 = dot(wp, uWindDir).mul(0.11).sub(uTime.mul(float(1.25).add(uWind.mul(1.15))));
  const openLakeMask = smoothstep(float(2.2), float(9.0), dep);
  const dirWave = swellDir.mul(cos(swell1).mul(0.024)).add(uWindDir.mul(cos(swell2).mul(0.018))).mul(openLakeMask);

  const toCam = cameraPosition.sub(positionWorld);
  const dist = length(toCam);
  const nearFade = float(1.0).sub(smoothstep(float(140.0), float(580.0), dist));
  const midFade = float(1.0).sub(smoothstep(float(550.0), float(2800.0), dist).mul(0.68));
  const choppy = float(0.36).add(uWind.mul(1.10)).add(curSpd.mul(0.22)).add(uRain.mul(0.28));
  // 12-17 (Era Clash look): the tiling noise map is only the fine texture now (it read as blobby, wave-less water); the shape comes
  // from coherent wave trains: the Gerstner swell below and short analytic wind ripples running with the wind and the current
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let slope: any = nA.xy.mul(0.4).mul(nearFade).add(nB.xy.mul(0.32).mul(nearFade)).add(nC.xy.mul(0.5).mul(midFade)).mul(choppy).add(dirWave.mul(midFade).mul(0.7));
  const rippleDir = atan(uWindDir.x, uWindDir.y);
  // real wind ripples come in patches and wander: bend the trains by a couple of metres (a fixed amount, so nothing runs away) and let gusts raise and drop
  // them. Seen flat, a pixel covers far more water than its distance says: fade by the footprint, or the trains beat with the pixel grid as rings.
  const rwp = wp.add(vec2(tslNoise2(wp.div(13.0)), tslNoise2(wp.div(13.0).add(41.7))).sub(0.5).mul(5.0)).add(vec2(tslNoise2(wp.div(4.1).add(9.3)), tslNoise2(wp.div(4.1).add(71.1))).sub(0.5).mul(1.1));
  const gust = tslNoise2(wp.div(27.0).sub(uWindDir.mul(uTime).mul(0.06))).mul(0.65).add(tslNoise2(wp.div(7.0).add(17.0)).mul(0.35));
  const footD = dist.mul(clamp(dist.mul(0.22).div(max(abs(toCam.y), float(0.5))), 1.0, 6.0));
  slope = slope.add(rippleSlopeNode(rwp, rippleDir, uTime, float(0.55).add(uWind.mul(0.9)).add(uStorm.mul(0.4)).add(min(curSpd, float(2.0)).mul(0.15)).mul(smoothstep(float(0.22), float(0.78), gust).mul(0.85).add(0.12)), footD));

  // Raindrop ripple rings
  const rg = wp.mul(0.55);
  const rId = floor(rg);
  const rF = fract(rg).sub(0.5);
  const rT = fract(uTime.mul(0.85).add(tslHash21(rId)));
  const rDist = length(rF);
  const ring = smoothstep(float(0.045), float(0.0), abs(rDist.sub(rT.mul(0.46))))
    .mul(float(1.0).sub(rT))
    .mul(step(tslHash21(rId.add(7.0)), uRain))
    .mul(smoothstep(float(0.01), float(0.04), uRain));
  slope = slope.add(normalize(rF.add(vec2(1e-4, 1e-4))).mul(ring).mul(0.9));

  // the Gerstner swell (vertex-displaced; its slope here, every wave, the short ones fading with distance)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let swellVert: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let crestH: any = null;
  if (opts.swell) {
    const sw = opts.swell;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const depthAt = (xz: any): any => {
      const u = xz.sub(uRegion.xy).div(uRegion.zw);
      const ins = u.x.greaterThan(0.0).and(u.x.lessThan(1.0)).and(u.y.greaterThan(0.0)).and(u.y.lessThan(1.0));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b = (tslTexture(blankCarve, clamp(u, 0.0, 1.0)) as any).level(float(0)).b;   // the vertex stage: an explicit level
      return ins.select(b.mul(b).mul(12.0), float(12.0));
    };
    const rest = positionLocal.xz.add(sw.origin.xz);
    const A = sw.amp(depthAt, rest);
    const disp = sw.field.displaceNode(rest, A, length(rest.sub(cameraPosition.xz)));
    swellVert = positionLocal.add(disp);
    slope = slope.add(sw.field.slopeNode(varying(rest, 'vApexSwellRest'), varying(A, 'vApexSwellA'), dist));
    // the crest height, normalised (~-1 trough … +1 crest), for Era Clash's light-through-the-crest scatter
    crestH = varying(disp.y.div(A.mul(sw.field.uSwell).mul(0.63).add(0.03)), 'vApexSwellH');
  }

  const N = normalize(vec3(slope.x, float(1.0), slope.y));
  const V = toCam.div(max(dist, float(1e-4)));
  const ndv = clamp(dot(N, V), 0.0, 1.0);
  const omN = float(1.0).sub(ndv);
  const omN2 = omN.mul(omN);
  const F = float(0.02).add(omN2.mul(omN2).mul(omN).mul(0.98));

  const Rraw = reflect(V.negate(), N);
  const R = vec3(Rraw.x, abs(Rraw.y).mul(0.98).add(0.02), Rraw.z);
  const skyUv = vec2(atan(R.z, R.x).mul(0.15915494).add(0.5), asin(clamp(R.y, -1.0, 1.0)).mul(0.31830989).add(0.5));
  const skyRaw = mix(vec3(0.55, 0.65, 0.78), skyTexNode.sample(skyUv).rgb, step(float(0.5), uHaveSky)).mul(uSkyDim);
  // narrow and sheltered water (a river, a harbour basin, near a bank) mirrors its banks low on the horizon, not open sky:
  // darken the grazing reflection there toward a dim land tone (open lake water keeps its sky horizon)
  const lightK = float(0.35).add(max(uSunAmt, float(0.12)).mul(0.75));
  const landK = max(smoothstep(float(0.4), float(0.95), shore), float(1.0).sub(smoothstep(float(2.5), float(9.0), dep))).mul(float(1.0).sub(off));
  const skyCol = mix(skyRaw, vec3(0.045, 0.055, 0.04).mul(lightK).add(skyRaw.mul(0.25)), float(1.0).sub(smoothstep(float(0.025), float(0.2), R.y)).mul(landK).mul(0.6));

  // 12-17 (Era Clash look): water is dark — its colour comes from what it reflects. The body was a bright self-lit teal (~8× Era Clash's
  // deep sea once lit), which read as painted water. Now: Era Clash's near-black deep, a jade/olive shallow, and the light through the
  // crests — wave faces turned to the viewer glow bottle green (ocean.ts's scatter)
  const tdeep = float(1.0).sub(exp(dep.mul(-0.45)));
  const shallow = mix(vec3(0.030, 0.085, 0.075), vec3(0.050, 0.064, 0.036), smoothstep(float(0.15), float(0.8), spd));
  const deep = vec3(0.004, 0.020, 0.032);
  const crest = crestH ? smoothstep(float(0.1), float(0.95), crestH) : float(0.25);
  const facing = max(dot(N.xz, V.xz.negate()), float(0.0));
  const scatter = clamp(crest.mul(0.55).add(facing.mul(1.6)), 0.0, 1.0).mul(float(1.0).sub(F.mul(0.6)));
  let body = mix(mix(shallow, deep, tdeep), vec3(0.018, 0.095, 0.085), scatter.mul(0.7)).mul(lightK);
  const nds = clamp(dot(N, uSunDir), 0.0, 1.0);
  body = body.add(uSunCol.mul(nds.mul(nds).mul(nds)).mul(0.05).mul(float(1.0).sub(tdeep)).mul(uSunAmt));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = mix(body, skyCol, F);
  const rs = max(dot(R, uSunDir), float(1e-4));
  const tw = tslTexture(opts.normalTex, wp.div(1.3).add(uWindDir.mul(uTime).mul(0.12))).a
    .mul(tslTexture(opts.normalTex, wp.div(0.7).sub(uWindDir.mul(uTime).mul(0.2)).add(0.31)).a);
  const glintDetail = float(1).sub(smoothstep(float(45), float(320), dist));
  const spBase = pow(rs, mix(float(105), mix(float(650), float(230), uGlint), glintDetail))
    .mul(mix(float(0.68), mix(float(4.5), float(2.6), uGlint), glintDetail))
    .add(pow(rs, float(70.0)).mul(0.28).mul(float(1.0).add(uGlint.mul(0.4))))
    .add(glintDetail.mul(uGlint).mul(pow(rs, float(28.0))).mul(smoothstep(float(0.3), float(0.9), tw.mul(2.2))).mul(1.6).mul(step(float(0.45), rs)));
  const sp = min(spBase, float(2.4));
  col = col.add(uSunCol.mul(sp).mul(max(uSunAmt, uGlint.mul(0.7))).mul(float(1.0).sub(uStorm.mul(0.7))));

  // Organic foam: animated shoreline lap waves + downstream current streaks + wind whitecaps
  const hSw = tc0.a.mul(0.58).add(tc1.a.mul(0.42));
  const hh = mix(ta0.a, ta1.a, wgt).mul(float(0.35).add(hSw.mul(0.85)));
  const lapWave = sin(uTime.mul(2.35).sub(shore.mul(14.0)).add(hSw.mul(6.0))).mul(0.5).add(0.5);
  const bank = smoothstep(float(0.56), float(1.0), shore).mul(smoothstep(float(0.28), float(0.76), hh.add(lapWave.mul(0.26)).add(float(1.0).sub(dep).mul(0.1))));
  const streakTex = tslTexture(opts.normalTex, vec2(dot(wp, curPerp).div(7.5), dot(wp, curDir).div(42.0).sub(uTime.mul(1.2).div(42.0)))).a;
  const currentStreak = smoothstep(float(0.75), float(1.9), curSpd).mul(smoothstep(float(0.66), float(0.90), streakTex.mul(float(0.65).add(hSw.mul(0.55))))).mul(0.26).mul(midFade);
  const fast = smoothstep(float(0.95), float(1.55), curSpd).mul(smoothstep(float(0.48), float(0.82), hh)).mul(0.55);
  const caps = smoothstep(float(0.48), float(1.0), uWind.add(uStorm.mul(0.4))).mul(smoothstep(float(0.66), float(0.90), hh)).mul(0.78).mul(midFade);
  const foam = clamp(bank.add(fast).add(caps).add(currentStreak), 0.0, 1.0);
  col = mix(col, vec3(0.88, 0.92, 0.94).mul(float(0.5).add(max(uSunAmt, float(0.2)).mul(0.5))), foam.mul(0.85));

  const fg = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uFog, fg);
  // Past the edge of the map there is no ground under the water, and the water writes no depth: the haze pass (aerialPerspective.ts) takes it for sky, and the
  // open sea stood as a dark line on the horizon. It hazes itself there, by the same sum (not on the map view, which has no haze).
  const hazeH = max(cameraPosition.y.sub(positionWorld.y), float(4.0)).div(410.0);
  const seaHaze = float(1.0).sub(exp(min(dist, float(12000.0)).mul(0.000157).mul(uRain.mul(1.4).add(1.0)).mul(float(1.0).sub(exp(hazeH.negate())).div(hazeH)).negate()));
  // On the map the lake's floor is 72 m down at its deepest: far out on a long low view it lies past the far plane, nothing is behind the water there either, and it hazes itself too
  const floorAt = cameraFar.div(float(72.0).div(max(toCam.y, float(1.0))).add(1.0)), farFloor = smoothstep(floorAt.mul(0.8), floorAt, positionView.z.negate()).mul(step(float(10.0), dep));
  col = mix(col, uFog, inside.select(farFloor, float(1.0)).mul(seaHaze).mul(float(1.0).sub(uMapFade)));

  // Inland border fades (keep open lake west & northwest, zero apron sticking out behind east/south land borders)
  const eastBoundary = float(1.0).sub(smoothstep(float(0.992), float(1.003), fuv.x));
  // the strait runs on past the south edge west of x = -804 (0.451 of the width); east of that the edge is land
  const southBoundary = float(1.0).sub(smoothstep(float(0.992), float(1.003), fuv.y).mul(smoothstep(float(0.447), float(0.453), fuv.x)));
  const neBoundary = float(1.0).sub(smoothstep(float(0.68), float(0.78), fuv.x).mul(float(1.0).sub(smoothstep(float(-0.015), float(0.006), fuv.y))));
  const mapEdgeDist = min(
    uEdge.x.sub(abs(wp.x.sub(uRegion.x.add(uRegion.z.mul(0.5))))),
    uEdge.y.sub(abs(wp.y.sub(uRegion.y.add(uRegion.w.mul(0.5))))),
  );
  const edgeAlpha = mix(float(1.0), smoothstep(float(0.0), float(1300.0), mapEdgeDist), uMapFade);
  // the water has body: light is absorbed within a metre or two (a clear lake shows its bed at the margin, not under 2 m of water)
  const absorb = float(1.0).sub(exp(dep.mul(-1.1)));
  const alpha = clamp(max(absorb, float(0.38)).add(F.mul(0.35)).add(foam.mul(0.5)), 0.0, 0.985)
    .mul(smoothstep(float(0.02), float(0.90), dep.add(inside.select(float(0.0), float(1.0)))))
    .mul(eastBoundary).mul(southBoundary).mul(neBoundary)
    .mul(edgeAlpha)
    // the open lake ends where its bed (20 m down, 'lake-bed-apron') meets the far plane, not after it: water with nothing behind it misses the haze and drew a dark line on the horizon
    .mul(inside.select(float(1.0), step(positionView.z.negate().mul(float(22.0).div(max(toCam.y, float(1.0))).add(1.0)), cameraFar.mul(0.999))))
    .mul(opts.swell ? step(float(opts.swell.clip.x), wp.x).mul(step(wp.x, float(opts.swell.clip.z))).mul(step(float(opts.swell.clip.y), wp.y)).mul(step(wp.y, float(opts.swell.clip.w))) : float(1.0));

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  mat.colorNode = col;
  mat.opacityNode = alpha;
  if (swellVert) mat.positionNode = swellVert;

  let elapsed = 0;
  return {
    material: mat,
    setFlowTexture(t: THREE.Texture) { flowTexNode.value = t; },
    setSkyTexture(t: THREE.Texture) { skyTexNode.value = t; uHaveSky.value = 1; },
    update(dt: number, s: WaterState) {
      elapsed += dt;
      uTime.value = elapsed;
      uSunDir.value.copy(s.sunDir);
      uSunCol.value.copy(s.sunCol);
      uSunAmt.value = s.sunAmt;
      uWind.value = s.wind;
      uRain.value = s.rain;
      uStorm.value = s.storm;
      uFog.value.copy(s.fog);
      uFogNear.value = s.fogNear;
      uFogFar.value = s.fogFar;
      uSkyDim.value = s.skyDim;
      uGlint.value = s.glint ?? 0;
      uMapFade.value = s.mapFade;
    },
  };
}

// =============================================================================
// 3. TREES & CURVED-BLADE GRASS STRANDS (TSL ports of `trees.ts` & `vegetation.ts`)
// =============================================================================

export interface ApexFoliageUniforms {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTime: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uWind: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uWet: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uNearR: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uSunDir: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uSunCol: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uCam: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uCarVel: any;
  trailVecs: THREE.Vector4[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTrails: any;
}

/** one Vector4 per vegetation species' fade bands, shared by its material (GLSL or TSL) and by Vegetation, which moves the fade-out end in to
 *  wherever the species really stops (its instance cap, its quality-scaled radius), so the last plants dissolve instead of ending in a hard edge */
const liveFades = new WeakMap<readonly number[], THREE.Vector4>();
export function liveFadeVec(fade: readonly number[]): THREE.Vector4 {
  let v = liveFades.get(fade);
  if (!v) { v = new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]); liveFades.set(fade, v); }
  return v;
}

export function createApexFoliageUniforms(nearR = 181): ApexFoliageUniforms {
  const trailVecs = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0));
  return {
    uTime: uniform(0),
    uWind: uniform(0.32),
    uWet: uniform(0),
    uNearR: uniform(nearR),
    uSunDir: uniform(new THREE.Vector3(-0.6, 0.7, -0.35).normalize()),
    uSunCol: uniform(new THREE.Color(1.0, 0.94, 0.84)),
    uCam: uniform(new THREE.Vector3()),
    uCarVel: uniform(new THREE.Vector3()),
    trailVecs,
    uTrails: uniformArray(trailVecs, 'vec4'),
  };
}

/** TSL port of `TreeField` 3D tree material (wind sway + leaf-edge hashed cutout + Playkit SH9 GI). */
export function createApexTreeTslMaterial(
  fU: ApexFoliageUniforms,
  gi?: PlaykitGiUniforms,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: 0.5,
  });

  // World-stable phase per tree instance using world origin column + instanceIndex fallback
  const h01 = clamp(positionLocal.y.div(17.0), 0.0, 1.0);
  const sw = fU.uWind.mul(h01).mul(h01).mul(0.9);
  const idxPhase = float(instanceIndex).mul(0.37);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dx: any = sin(fU.uTime.mul(1.5).add(idxPhase).add(positionLocal.y.mul(0.3))).mul(sw)
    .add(sin(fU.uTime.mul(3.1).add(positionLocal.z.mul(1.7)).add(idxPhase.mul(1.4))).mul(sw).mul(0.25));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dz: any = cos(fU.uTime.mul(1.2).add(idxPhase.mul(0.8))).mul(sw).mul(0.7);
  mat.positionNode = positionLocal.add(vec3(dx, float(0.0), dz));

  // Hashed foliage silhouette breakup where surface turns away from the camera
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aLeaf: any = attribute('aLeaf', 'float');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const edge: any = float(1.0).sub(abs(dot(normalize(normalView), normalize(positionViewDirection))));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lh = (p: any): any => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const n = lh(floor(positionLocal.mul(3.2))).mul(0.6).add(lh(floor(positionLocal.mul(7.5)).add(3.0)).mul(0.4));
  const leafKeep = aLeaf.greaterThan(0.5).select(n.greaterThanEqual(edge.mul(edge).mul(0.9).add(0.04)).select(float(1.0), float(0.0)), float(1.0));
  mat.opacityNode = leafKeep;
  mat.colorNode = vertexColor().rgb;

  if (gi) {
    enhanceMaterialWithPlaykitGi(mat, gi, { detailStrength: 0, giBounceStrength: 0.06 });
  }
  return mat;
}

/** pictures in layers: every point says which one it wears (playkit/render/manyShapes.ts), so all kinds go in one draw */
export interface ApexPlantLayers { map: THREE.Texture; normalMap?: THREE.Texture; roughnessMap?: THREE.Texture; /** the tint of each layer */ colors?: number[] }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wornLayer = (): any => int(manyShape().x.add(0.5));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fromLayer = (t: THREE.Texture): any => (tslTexture(t, uv().mul(manyShape().zw)) as any).depth(wornLayer());

/** TSL port of `cardLod` distant tree sprite cross-fade with physical backlit SSS, wrap-diffuse & two-hemisphere indirect canopy lighting! */
export function createApexTreeCardLodTslMaterial(
  map: THREE.Texture | ApexPlantLayers,
  fU: ApexFoliageUniforms,
  gi?: PlaykitGiUniforms,
): THREE.MeshStandardNodeMaterial {
  const one = (map as THREE.Texture).isTexture ? map as THREE.Texture : null;
  const mat = new THREE.MeshStandardNodeMaterial({
    map: one,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: 0.50,
  });
  const distXZ = length(positionWorld.xz.sub(fU.uCam.xz));
  const cardFade = smoothstep(fU.uNearR.sub(12.0), fU.uNearR.add(14.0), distXZ);
  const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
  const texS = one ? tslTexture(one, uv()) : fromLayer((map as ApexPlantLayers).map);
  const ditherKeep = cardFade.greaterThan(0.995).select(float(1.0), ign.greaterThanEqual(float(1.0).sub(cardFade)).select(float(1.0), float(0.0)));
  const fLum = luminance(texS.rgb);
  const cardH = clamp(uv().y, 0.0, 1.0);
  const crownDepth = mix(float(0.36), float(0.84), smoothstep(float(0.08), float(0.88), cardH));
  const crownCol = mix(vec3(fLum, fLum, fLum), texS.rgb, 1.12).mul(vec3(0.40, 0.52, 0.32)).mul(float(1.0).sub(fU.uWet.mul(0.22)));
  const col = crownCol.mul(crownDepth);

  // Restrained, strictly backlit canopy SSS (no front-lit clear-sky glow)
  const viewW = normalize(cameraPosition.sub(positionWorld));
  const sunDirW = fU.uSunDir;
  const dayK = clamp(sunDirW.y.mul(4.5), 0.0, 1.0).mul(float(1.0).sub(fU.uWet.mul(0.35)));
  const backRaw = clamp(dot(viewW, sunDirW.negate()), 0.0, 1.0);
  const backPow4 = backRaw.mul(backRaw).mul(backRaw).mul(backRaw);
  const sss = col.mul(vec3(1.05, 1.14, 0.42)).mul(fU.uSunCol).mul(backPow4.mul(0.06)).mul(float(0.25).add(cardH.mul(0.75))).mul(dayK);

  mat.colorNode = col;
  // Balanced upward normal bias so distant cards stay naturally lit under clear zenith sun instead of overexposing
  mat.normalNode = normalize(mix(normalView, cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz, 0.42));
  mat.roughnessNode = mix(float(0.92), float(0.80), cardH).mul(float(1.0).sub(fU.uWet.mul(0.35)));
  // a whole crown on one card: little comes through it, and only when the sun stands behind
  if (LEAF_LIGHT) lightAsLeaf(mat, { colour: crownCol, open: crownDepth, thick: float(1.9), wet: fU.uWet, side: positionViewDirection, sky: leafSky(gi) });
  else mat.emissiveNode = clamp(sss, vec3(0.0, 0.0, 0.0), vec3(0.25, 0.25, 0.25));
  mat.opacityNode = step(float(0.70), texS.a).mul(ditherKeep).mul(step(float(0.005), cardFade));
  if (gi) {
    enhanceMaterialWithPlaykitGi(mat, gi, { detailStrength: 0, giBounceStrength: 0.03 });
  }
  return mat;
}

/** TSL port of `EzTreeField` (`ezforest.ts`) with physical normal-distorted SSS, wrap-diffuse, waxy leaf cuticle specular & two-hemisphere indirect lighting! */
export function createApexEzTreeTslMaterial(opts: {
  kind: 'bark' | 'leaf';
  map: THREE.Texture;
  normalMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
  colorHex: number;
  roughness: number;
  alphaTest?: number;
  /** True when leaf geometry carries baked per-vertex crown AO in `color.r` (Plajah grown trees). */
  hasVertexAo?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTime: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uWind: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uFadeStart: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uFadeEnd: any;
  fU: ApexFoliageUniforms;
  gi?: PlaykitGiUniforms;
  /** all kinds of bark, or of leaves, in one draw: `map`, `normalMap`, `colorHex` and `hasVertexAo` then come from the layer and the point */
  layers?: ApexPlantLayers;
}): THREE.MeshStandardNodeMaterial {
  const isLeaf = opts.kind === 'leaf', L = opts.layers;
  const mat = new THREE.MeshStandardNodeMaterial({
    map: L ? null : opts.map,
    normalMap: L ? null : opts.normalMap ?? null,
    roughness: opts.roughness,
    metalness: 0,
    side: isLeaf ? THREE.DoubleSide : THREE.FrontSide,
    alphaTest: isLeaf ? (opts.alphaTest ?? 0.35) : 0.5,
    alphaToCoverage: isLeaf,
  });
  if (opts.normalMap) {
    mat.normalScale.set(isLeaf ? 1.15 : 1.50, isLeaf ? 1.15 : 1.50);
  }

  const h01 = clamp(positionLocal.y, 0.0, 1.2);
  // World-space stable tree phase (derived from root world XZ so trees never jump wind phase or color when instances repack!)
  const treeWorldXZ = modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)).xz;
  const treeHash = fract(sin(dot(treeWorldXZ, vec2(12.9898, 78.233))).mul(43758.5453));
  const idxPhase = treeHash.mul(6.2831);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sw: any = opts.uWind.mul(h01).mul(h01).mul(0.048);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gust: any = sin(opts.uTime.mul(1.35).add(idxPhase).add(positionLocal.y.mul(2.6)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const flutter: any = isLeaf
    ? sin(opts.uTime.mul(4.4).add(positionLocal.x.mul(32.0)).add(positionLocal.z.mul(38.0)).add(idxPhase)).mul(0.32)
    : float(0.0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dx: any = gust.add(flutter).mul(sw);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dz: any = cos(opts.uTime.mul(1.10).add(idxPhase.mul(0.8))).mul(sw).mul(0.72).add(flutter.mul(sw).mul(0.45));
  mat.positionNode = positionLocal.add(vec3(dx, float(0.0), dz));

  // Keep mat.normalMap active when attached; only apply gentle sky-bias fallback if no normalMap is provided.
  const upV = cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  if (isLeaf && !opts.normalMap) {
    mat.normalNode = normalize(normalView.mul(0.68).add(upV.mul(0.42)));
  }

  // CRITICAL: measure LOD fade from main player camera (`opts.fU.uCam`), NOT `cameraPosition`!
  // During the directional shadow pass `cameraPosition` is the sun camera 3000 m away — measuring from
  // `uCam` keeps near-corridor trees 100% opaque in the shadow pass so they cast crisp dappled road shadows!
  const distXZ = length(positionWorld.xz.sub(opts.fU.uCam.xz));
  const treeFade = smoothstep(opts.uFadeEnd, opts.uFadeStart, distXZ);
  const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
  const fadeKeep = treeFade.greaterThan(0.995).select(float(1.0), ign.lessThanEqual(treeFade).select(float(1.0), float(0.0)));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const texS: any = L ? fromLayer(L.map) : tslTexture(opts.map, uv());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseC: any = L?.colors ? uniformArray(L.colors.map((c) => new THREE.Color(c)), 'color').element(wornLayer()) : tslColor(opts.colorHex);
  if (L?.normalMap) mat.normalNode = normalMap(fromLayer(L.normalMap), vec2(isLeaf ? 1.15 : 1.50));
  // the tree's own unit-height geometry (positionLocal is already instanced, i.e. metres in the world, so it clamped to 1 everywhere)
  const pG = positionGeometry;
  const treeH = clamp(pG.y, 0.0, 1.0);
  const viewW = normalize(cameraPosition.sub(positionWorld));
  const sunDirW = opts.fU.uSunDir;
  const nW = normalWorld;
  const skyUp = clamp(nW.y.mul(0.5).add(0.5), 0.0, 1.0);

  if (isLeaf) {
    // Volumetric crown AO: blends baked per-frond botanical AO (when present) with radial 3D shell depth
    // so inner boughs & undersides drop into rich dark olive-pine shadow while sunlit tips pop crisp!
    const crownAO = clamp(length(pG.sub(vec3(0.0, 0.56, 0.0)).mul(vec3(2.2, 1.6, 2.2))), 0.0, 1.0);
    const radialCavity = smoothstep(float(0.10), float(0.95), crownAO.mul(0.66).add(treeH.mul(0.34)));
    const cavity = L ? manyShape().y.lessThan(-0.5).select(radialCavity, clamp(mix(radialCavity, manyShape().y, float(0.62)), 0.34, 1.0)) : opts.hasVertexAo
      ? clamp(mix(radialCavity, vertexColor().r, float(0.62)), 0.34, 1.0)
      : radialCavity;
    const autumnAccent = smoothstep(float(0.89), float(0.99), treeHash);
    // Natural photographic forest greens (cool spruce/fir to warm sunlit olive, zero neon wash & zero black crush!)
    const greenTint = mix(vec3(0.86, 0.98, 0.84), vec3(1.08, 1.00, 0.78), treeHash);
    const tint = mix(greenTint, vec3(1.24, 0.82, 0.44), autumnAccent.mul(0.32));
    const leafLum = luminance(texS.rgb);
    const satLeaf = mix(vec3(leafLum, leafLum, leafLum), texS.rgb, float(1.08));
    const leafThick = clamp(leafLum.mul(1.35), 0.28, 1.0);
    const leafCol = satLeaf.mul(baseC).mul(tint).mul(float(1.0).sub(opts.fU.uWet.mul(0.22)));
    const shaded = leafCol.mul(mix(float(surfaceVisibility.canopy.directFloor * 0.76), float(0.76), cavity));

    // Strictly sun-backlit SSS + tiny underside transmission (zero unshadowed front-lit emissive glow in clear daylight!)
    const dayK = clamp(sunDirW.y.mul(4.5), 0.0, 1.0).mul(float(1.0).sub(opts.fU.uWet.mul(0.35)));
    const backRaw = clamp(dot(viewW, sunDirW.negate().add(nW.mul(0.25))), 0.0, 1.0);
    const back2 = backRaw.mul(backRaw);
    const backSss = back2.mul(back2);
    const sssGlow = shaded.mul(vec3(1.04, 1.14, 0.42)).mul(opts.fU.uSunCol)
      .mul(backSss.mul(0.16)).mul(leafThick).mul(cavity).mul(dayK);

    // Subtle waxy leaf cuticle specular at grazing sun angles (mostly visible when wet)
    const omN = float(1.0).sub(clamp(abs(dot(nW, viewW)), 0.01, 1.0));
    const omN2 = omN.mul(omN);
    const fres = omN2.mul(omN2).mul(float(0.008).add(opts.fU.uWet.mul(0.09))).mul(cavity);
    const cutSpec = mix(shaded.mul(1.05), opts.fU.uSunCol, 0.35).mul(fres).mul(dayK);

    // Restrained underside transmission so shaded leaves keep depth without glowing lime-green
    const sunV = cameraViewMatrix.mul(vec4(sunDirW, 0.0)).xyz;
    const faceV = faceToViewer(normalViewGeometry);
    const transK = clamp(dot(faceV.negate(), sunV).mul(0.65).add(0.35), 0.0, 1.0);
    const transmit = shaded.mul(vec3(0.88, 1.02, 0.48)).mul(opts.fU.uSunCol)
      .mul(transK.mul(0.045)).mul(float(0.40).add(leafThick.mul(0.60))).mul(cavity).mul(dayK);

    mat.aoNode = mix(float(surfaceVisibility.canopy.ambientFloor), float(1), cavity);
    mat.colorNode = shaded;
    if (opts.roughnessMap || L?.roughnessMap) {
      const rSamp = L?.roughnessMap ? fromLayer(L.roughnessMap).r : tslTexture(opts.roughnessMap!, uv()).r;
      mat.roughnessNode = clamp(mix(float(0.72), float(0.95), rSamp).mul(float(1.0).sub(opts.fU.uWet.mul(0.42))), 0.32, 0.96);
    } else {
      mat.roughnessNode = clamp(mix(float(0.88), float(0.74), leafThick).mul(float(1.0).sub(opts.fU.uWet.mul(0.42))), 0.32, 0.94);
    }
    if (LEAF_LIGHT) lightAsLeaf(mat, { colour: leafCol, open: mix(float(0.55), float(1.0), cavity), thick: mix(float(1.35), float(0.9), leafThick), wet: opts.fU.uWet, side: faceV, sun: sunDirW, sky: leafSky(opts.gi) });
    else mat.emissiveNode = clamp(sssGlow.add(cutSpec).add(transmit), vec3(0.0, 0.0, 0.0), vec3(0.38, 0.38, 0.38));
    mat.opacityNode = texS.a.mul(fadeKeep).mul(step(float(0.005), treeFade));
  } else {
    // Rich furrowed bark with grounded root collar AO + damp moss on lower trunks (zero milky lift!)
    const rootAO = mix(float(0.54), float(1.0), smoothstep(float(0.0), float(0.15), treeH));
    const mossMask = clamp(smoothstep(float(0.22), float(0.02), treeH).mul(0.52).add(smoothstep(float(0.52), float(0.88), nW.y).mul(0.28)), 0.0, 0.58);
    const barkCol = mix(texS.rgb.mul(baseC), vec3(0.16, 0.22, 0.10), mossMask.mul(0.44))
      .mul(rootAO).mul(float(1.0).sub(opts.fU.uWet.mul(0.28)));
    mat.colorNode = barkCol;
    mat.roughnessNode = clamp(float(opts.roughness).mul(float(1.0).sub(opts.fU.uWet.mul(0.48))), 0.28, 0.96);
    mat.emissiveNode = barkCol.mul(vec3(0.04, 0.04, 0.03)).mul(float(1.0).sub(skyUp));
    mat.opacityNode = fadeKeep.mul(step(float(0.005), treeFade));
  }

  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: isLeaf ? 0.025 : 0.06 });
  }
  return mat;
}

/**
 * TSL port of `Vegetation.strandMaterial` + `STRAND_WIND_TRAMPLE_GLSL`:
 * Genuine curved 3D tapered grass strands & farm crops at 100% CONSTANT HEIGHT (zero height-popping!),
 * botanical midrib blade shading, physical normal-distorted backlit SSS, two-hemisphere indirect lighting,
 * rolling wind gust waves, 4-point car wake/tire trample, and Kajiya-Kay waxy cuticle sheen!
 */
export function createApexGrassStrandTslMaterial(
  fade: [number, number, number, number],
  fU: ApexFoliageUniforms,
  gi?: PlaykitGiUniforms,
  xzSpread = 1.0,
  picked = false,
  slimmest = 0.3,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.56,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: picked ? 0 : 0.5,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const card: any = picked ? pickedPlant() : null;   // plantField.ts: the graphics card chose this plant and its fade
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aPos: any = card ? card.pos : attribute('aPos', 'vec3');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aRS: any = card ? vec2(card.turn, card.size) : attribute('aRS', 'vec2');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aCol: any = card ? card.tint : attribute('aCol', 'vec3');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aBlade: any = attribute('aBlade', 'vec4');
  const uFade = uniform(liveFadeVec(fade));
  const uSpread = float(xzSpread);

  const vd = length(aPos.xz.sub(fU.uCam.xz));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vfade: any = card ? card.fade : smoothstep(uFade.x, uFade.y, vd).mul(float(1.0).sub(smoothstep(uFade.z, uFade.w, vd)));
  const vr = aRS.x;
  const vc = cos(vr);
  const vs = sin(vr);

  // Keep grass 100% constant height across its ring (ZERO height sprouting/popping — pure IGN dither crossfade!)
  const alive = step(float(0.002), vfade);
  // Picked plants: a blade is as slim as a real one near the eye and wider with the distance, so it never falls under a pixel and shimmers; and it comes and goes by its
  // width, never by holes in it, so the card can skip every blade that stands behind another (with holes it had to colour them all)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wide: any = card ? clamp(vd.div(18.0), slimmest, 1.0).mul(vfade) : float(1.0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const slimmed: any = card ? positionLocal.xz.add((attribute('aSide', 'vec2') as any).mul(wide.sub(1.0))) : positionLocal.xz;
  const vp = vec3(slimmed.x.mul(uSpread), positionLocal.y, slimmed.y.mul(uSpread)).mul(aRS.y).mul(alive);
  const rotP = vec3(vp.x.mul(vc).add(vp.z.mul(vs)), vp.y, vp.x.negate().mul(vs).add(vp.z.mul(vc)));
  const hFrac = aBlade.x;
  const phase = aBlade.y;
  const widthSide = aBlade.z;
  const leanAmt = aBlade.w;
  const h2 = hFrac.mul(hFrac);

  const macroWave = sin(fU.uTime.mul(1.65).sub(aPos.x.mul(0.11)).sub(aPos.z.mul(0.085)));
  const gustWave = sin(fU.uTime.mul(2.85).sub(aPos.x.mul(0.27)).add(aPos.z.mul(0.19)).add(phase.mul(3.14)));
  const micro = sin(fU.uTime.mul(5.8).add(phase.mul(6.2831)).add(aPos.x.mul(0.9))).mul(0.18);
  const gustAmt = float(0.45).add(macroWave.mul(0.55)).mul(fU.uWind).mul(float(0.65).add(leanAmt.mul(0.35)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bendX: any = macroWave.mul(0.62).add(gustWave.mul(0.32)).add(micro).mul(gustAmt).mul(0.34).mul(h2).mul(alive);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bendZ: any = cos(fU.uTime.mul(1.45).sub(aPos.z.mul(0.10)).sub(aPos.x.mul(0.06))).mul(0.55)
    .add(gustWave.mul(0.25)).mul(gustAmt).mul(0.24).mul(h2).mul(alive);

  // Unrolled 4-point car wake/tire trample
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let trample: any = vec2(0.0, 0.0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let flatten: any = float(0.0);
  for (let i = 0; i < 4; i++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tr: any = fU.uTrails.element(i);
    const rad = tr.w;
    const diff = aPos.xz.sub(tr.xz);
    const d = length(diff);
    const active = rad.greaterThan(0.01).and(d.lessThan(rad));
    const k = clamp(float(1.0).sub(d.div(max(rad, float(0.01)))), 0.0, 1.0);
    const k2 = k.mul(k);
    const pushDir = d.greaterThan(0.02).select(diff.div(max(d, float(0.001))), vec2(1.0, 0.0));
    const wake = normalize(pushDir.mul(0.72).add(fU.uCarVel.xz.mul(0.025)).add(vec2(1e-4, 1e-4)));
    trample = trample.add(active.select(wake.mul(k2).mul(0.85), vec2(0.0, 0.0)));
    flatten = max(flatten, active.select(k2.mul(0.78), float(0.0)));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const horiz: any = length(vec2(bendX, bendZ)).add(length(trample).mul(0.45));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const yDrop: any = min(float(0.32), horiz.mul(0.35).mul(hFrac));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const yScale: any = max(float(0.22), float(1.0).sub(flatten.mul(0.65).mul(hFrac)).sub(yDrop));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dxPos: any = rotP.x.add(bendX).add(trample.x.mul(hFrac).mul(0.55));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dzPos: any = rotP.z.add(bendZ).add(trample.y.mul(hFrac).mul(0.55));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dyPos: any = rotP.y.mul(yScale);
  mat.positionNode = vec3(dxPos, dyPos, dzPos).add(aPos);
  // normalNode is a VIEW-space normal: the blade's rotated object normal must be taken to view space and turned toward the viewer (it was
  // handed over in object space, so the meadow's shading swung with the camera's heading), then leant a little toward the sky so the
  // sward lights as one surface with the ground instead of a field of random dark blades
  const bladeSide = faceToViewer(transformNormalToView(vec3(
    normalLocal.x.mul(vc).add(normalLocal.z.mul(vs)),
    normalLocal.y,
    normalLocal.x.negate().mul(vs).add(normalLocal.z.mul(vc)),
  )));
  mat.normalNode = normalize(bladeSide.add(cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz.mul(0.45)));
  // world-position colour patches (computed per vertex from the plant's root, so they cost nothing per pixel): drier straw-green swathes,
  // lusher dark-green hollows and clump-to-clump brightness, so verges and meadows stop reading as one flat green
  const patchN = tslNoise2(aPos.xz.div(9.0)).mul(0.6).add(tslNoise2(aPos.xz.div(31.0)).mul(0.4));
  const clumpN = tslNoise2(aPos.xz.div(1.7));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const patchMul: any = mix(vec3(0.82, 1.0, 0.80), vec3(1.16, 1.03, 0.66), smoothstep(float(0.30), float(0.78), patchN))
    .mul(float(0.84).add(clumpN.mul(0.30))).toVarying('vGrassPatch');

  // Fragment: IGN screen-door LOD + botanical midrib shading + deep soil root AO + physical SSS + indirect bounce + Kajiya-Kay cuticle sheen
  const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
  const ditherKeep = vfade.greaterThan(0.995).select(float(1.0), ign.lessThanEqual(vfade).select(float(1.0), float(0.0)));
  if (!card) mat.opacityNode = ditherKeep.mul(step(float(0.005), vfade));

  const h = clamp(hFrac, 0.0, 1.0);
  const dryTint = smoothstep(float(0.74), float(0.98), phase);
  // Central blade midrib ridge & subtle chlorophyll striation across blade width
  const midRib = float(1.0).sub(abs(widthSide));
  const ribShade = float(0.86).add(midRib.mul(0.22));
  const rootTone = aCol.mul(vec3(0.32, 0.30, 0.20));
  const midTone = aCol.mul(mix(vec3(0.92, 0.94, 0.66), vec3(1.08, 0.96, 0.60), dryTint.mul(0.65)));
  const tipTone = aCol.mul(mix(vec3(1.08, 1.04, 0.70), vec3(1.20, 1.04, 0.66), dryTint));
  const grad = mix(mix(rootTone, midTone, smoothstep(float(0.0), float(0.42), h)), tipTone, smoothstep(float(0.42), float(1.0), h));
  const dapple = float(0.84).add(sin(positionWorld.x.mul(0.055).add(sin(positionWorld.z.mul(0.042)).mul(2.1))).mul(0.22));
  const rootAO = float(0.26).add(smoothstep(float(0.0), float(0.68), h).mul(0.74));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let bladeCol: any = grad.mul(ribShade).mul(dapple).mul(patchMul).mul(float(1.0).sub(fU.uWet.mul(0.28)));
  // a grass leaf reflects about a third as much blue as green, never a tenth: without it a near meadow is lime
  if (card) bladeCol = mix(vec3(dot(bladeCol, vec3(0.2126, 0.7152, 0.0722))), bladeCol, 0.78);
  const baseCol = bladeCol.mul(rootAO);

  // Physical normal-distorted backlit Subsurface Scattering + rich grounded meadow bounce (keeps lush chlorophyll contrast!)
  const viewW = normalize(cameraPosition.sub(positionWorld));
  const sunDirW = fU.uSunDir;
  const nW = normalWorld;
  const backRaw = clamp(dot(viewW, sunDirW.negate().add(nW.mul(0.28))), 0.0, 1.0);
  const back = backRaw.mul(backRaw).mul(backRaw);
  const wrapL = clamp(dot(nW, sunDirW).add(0.35).mul(0.68), 0.0, 1.0);
  const sss = baseCol.mul(vec3(1.22, 1.40, 0.38)).mul(fU.uSunCol).mul(back.mul(0.48).add(wrapL.mul(0.05))).mul(h).mul(h);
  const indirectBounce = baseCol.mul(mix(vec3(0.07, 0.10, 0.04), vec3(0.05, 0.08, 0.10), h)).mul(rootAO);

  // Kajiya-Kay waxy grass cuticle glint along blade axis (subtle when dry, glossy when wet)
  const halfW = normalize(sunDirW.add(viewW));
  const sinTH2 = max(float(1e-4), float(1.0).sub(halfW.y.mul(halfW.y)));
  const sh4 = sinTH2.mul(sinTH2);
  const sheen = sh4.mul(sh4).mul(float(0.06).add(fU.uWet.mul(0.24))).mul(h).mul(float(0.70).add(midRib.mul(0.30)));

  mat.colorNode = baseCol;
  mat.roughnessNode = clamp(mix(float(0.78), float(0.34), h).mul(float(1.0).sub(fU.uWet.mul(0.50))), 0.14, 0.88);
  if (LEAF_LIGHT) lightAsLeaf(mat, { colour: bladeCol, open: rootAO, thick: float(0.85), vein: smoothstep(float(0.72), float(0.95), midRib).mul(0.6), wet: fU.uWet, side: normalize(bladeSide), sun: fU.uSunDir, sky: leafSky(gi) });
  else mat.emissiveNode = sss.add(indirectBounce).add(fU.uSunCol.mul(sheen));

  if (gi) {
    enhanceMaterialWithPlaykitGi(mat, gi, { detailStrength: 0, giBounceStrength: 0.22 });
  }
  return mat;
}

/** TSL port of `Vegetation.material()` for instanced leafy shrubs, woodland ferns, wildflowers & mossy rocks with full SSS + indirect lighting! */
export function createApexVegClusterTslMaterial(opts: {
  fade: [number, number, number, number];
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  alphaTest?: number;
  wind: number;
  rough: number;
  isFoliage?: boolean;
  picked?: boolean;
  fU: ApexFoliageUniforms;
  gi?: PlaykitGiUniforms;
}): THREE.MeshStandardNodeMaterial {
  const isFoliage = opts.isFoliage ?? (opts.wind > 0.001);
  // Keep tangent-space normalMap on solid rocks; skip perturbNormal2Arb on alpha-tested DoubleSide foliage cards for fast WebGPU shader compile & crisp spherical shading
  const useNormalMap = !isFoliage && !!opts.normalMap;
  const mat = new THREE.MeshStandardNodeMaterial({
    map: opts.map ?? null,
    normalMap: useNormalMap ? opts.normalMap! : null,
    alphaTest: opts.alphaTest ?? 0.45,
    side: THREE.DoubleSide,
    roughness: opts.rough,
    metalness: 0,
  });
  if (useNormalMap) {
    mat.normalScale.set(1.4, 1.4);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const card: any = opts.picked ? pickedPlant() : null;   // plantField.ts: the graphics card chose this plant and its fade
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aPos: any = card ? card.pos : attribute('aPos', 'vec3');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aRS: any = card ? vec2(card.turn, card.size) : attribute('aRS', 'vec2');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aCol: any = card ? card.tint : attribute('aCol', 'vec3');
  const uFade = uniform(liveFadeVec(opts.fade));
  const uWindAmt = float(opts.wind);

  const vd = length(aPos.xz.sub(opts.fU.uCam.xz));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vfade: any = card ? card.fade : smoothstep(uFade.x, uFade.y, vd).mul(float(1.0).sub(smoothstep(uFade.z, uFade.w, vd)));
  const alive = step(float(0.002), vfade);
  const vr = aRS.x;
  const vc = cos(vr);
  const vs = sin(vr);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vp0: any = positionLocal.mul(aRS.y).mul(alive);
  const vh = positionLocal.y;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vsw: any = opts.fU.uWind.mul(uWindAmt).mul(vh).mul(vh).mul(aRS.y).mul(alive);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wx: any = sin(opts.fU.uTime.mul(2.1).add(aPos.x.mul(0.9)).add(aPos.z.mul(0.6)))
    .add(sin(opts.fU.uTime.mul(5.3).add(aPos.x.mul(2.3))).mul(0.25)).mul(vsw);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wz: any = cos(opts.fU.uTime.mul(1.7).add(aPos.z.mul(0.8)).add(aPos.x.mul(0.4))).mul(vsw).mul(0.6);
  const vp = vec3(vp0.x.add(wx), vp0.y, vp0.z.add(wz));
  mat.positionNode = vec3(vp.x.mul(vc).add(vp.z.mul(vs)), vp.y, vp.x.negate().mul(vs).add(vp.z.mul(vc))).add(aPos);
  if (!useNormalMap) {
    // normalNode is VIEW space: take the rotated object normal there and face it toward the viewer (it was used raw, in object space)
    mat.normalNode = normalize(faceToViewer(transformNormalToView(vec3(
      normalLocal.x.mul(vc).add(normalLocal.z.mul(vs)),
      normalLocal.y,
      normalLocal.x.negate().mul(vs).add(normalLocal.z.mul(vc)),
    ))));
  }

  const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
  const ditherKeep = vfade.greaterThan(0.995).select(float(1.0), ign.lessThanEqual(vfade).select(float(1.0), float(0.0)));
  const viewW = normalize(cameraPosition.sub(positionWorld));
  const sunDirW = opts.fU.uSunDir;
  const nW = normalWorld;
  const skyUp = clamp(nW.y.mul(0.5).add(0.5), 0.0, 1.0);
  const plantH = clamp(positionLocal.y, 0.0, 1.0);

  if (opts.map) {
    const texS = tslTexture(opts.map, uv());
    if (isFoliage) {
      // Bottom-to-top plant cavity AO + natural foliage depth
      const cavity = float(0.42).add(smoothstep(float(0.0), float(0.75), plantH).mul(0.58));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let leaf: any = texS.rgb.mul(aCol);
      // no leaf is more than about twice as green as it is red: the painted pictures reach four times, neon in clear sun. Petals are left as they are
      leaf = vec3(leaf.r, min(leaf.g, max(leaf.r, leaf.b).mul(1.85).add(0.004)), leaf.b);
      leaf = leaf.mul(float(1.0).sub(opts.fU.uWet.mul(0.26)));
      const baseCol = leaf.mul(cavity);
      const leafThick = clamp(luminance(texS.rgb).mul(1.35), 0.25, 1.0);

      // Physical normal-distorted backlit Subsurface Scattering + wrap-diffuse sun transmission (rich emerald-gold!)
      const backRaw = clamp(dot(viewW, sunDirW.negate().add(nW.mul(0.30))), 0.0, 1.0);
      const backSss = backRaw.mul(backRaw).mul(backRaw);
      const wrapDiff = clamp(dot(nW, sunDirW).add(0.36).mul(0.66), 0.0, 1.0);
      const sss = baseCol.mul(vec3(1.26, 1.20, 0.42)).mul(opts.fU.uSunCol)
        .mul(backSss.mul(0.46).add(wrapDiff.mul(0.06))).mul(leafThick);

      // Subtle two-hemisphere indirect bounce + waxy cuticle glint
      const indirect = baseCol.mul(mix(vec3(0.08, 0.12, 0.05), vec3(0.05, 0.08, 0.11), skyUp)).mul(cavity);
      const omN = float(1.0).sub(clamp(abs(dot(nW, viewW)), 0.01, 1.0));
      const omN2 = omN.mul(omN);
      const fres = omN2.mul(omN2).mul(float(0.03).add(opts.fU.uWet.mul(0.16))).mul(cavity);
      const cutSpec = mix(baseCol.mul(1.3), opts.fU.uSunCol, 0.42).mul(fres);

      mat.colorNode = baseCol;
      if (opts.roughnessMap) {
        mat.roughnessNode = clamp(tslTexture(opts.roughnessMap, uv()).r.mul(0.84).mul(float(1.0).sub(opts.fU.uWet.mul(0.52))), 0.15, 0.86);
      } else {
        mat.roughnessNode = clamp(mix(float(0.60), float(0.36), leafThick).mul(float(1.0).sub(opts.fU.uWet.mul(0.52))), 0.15, 0.84);
      }
      if (LEAF_LIGHT) lightAsLeaf(mat, { colour: leaf, open: cavity, thick: mix(float(1.2), float(0.75), leafThick), wet: opts.fU.uWet, sun: sunDirW, sky: leafSky(opts.gi) });
      else mat.emissiveNode = sss.add(indirect).add(cutSpec);
      mat.opacityNode = texS.a.mul(ditherKeep).mul(step(float(0.005), vfade));
    } else {
      // Field stones & coastal rocks with top-facing woodland moss cap + damp rain sheen
      const moss = smoothstep(float(0.55), float(0.86), nW.y).mul(0.52);
      const rockCol = mix(texS.rgb.mul(aCol), vec3(0.14, 0.24, 0.10), moss).mul(float(1.0).sub(opts.fU.uWet.mul(0.32)));
      mat.colorNode = rockCol;
      mat.roughnessNode = clamp(float(opts.rough).mul(float(1.0).sub(opts.fU.uWet.mul(0.58))), 0.18, 0.96);
      mat.opacityNode = texS.a.mul(ditherKeep).mul(step(float(0.005), vfade));
    }
  } else {
    mat.colorNode = aCol.mul(float(1.0).sub(opts.fU.uWet.mul(0.28)));
    mat.opacityNode = ditherKeep.mul(step(float(0.005), vfade));
  }
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: isFoliage ? 0.24 : 0.14 });
  }
  return mat;
}

// =============================================================================
// 3b. ROAD SHOULDERS / GRAVEL ROADS (scenicRoads.ts `gravel`; WebGL twin in shoulderMaterial.ts)
// =============================================================================

/** Unpaved roads and road-side gravel from the scanned soil (cliffSurfaces.ts). 'road' reads uv (0..1 across, metres / 8 along) and paints the ruts that
 *  dirtRoad.ts shapes: packed, tread-marked wheel tracks, loose stone on the crown and in the windrows, rivulets washed down the road, ragged grass at the
 *  edges. Rain darkens it, turns the tracks to slick mud and, as water collects, stands in them. 'verge' is the loose stone and soil alone, with no uv. */
export function createApexDirtRoadTslMaterial(opts: {
  kind: 'road' | 'verge'; dirt: THREE.Texture; grass: THREE.Texture; groundNrm: THREE.Texture;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wet?: any; pool?: any; gi?: PlaykitGiUniforms; polygonOffsetFactor: number; polygonOffsetUnits: number;
}): THREE.MeshStandardNodeMaterial {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const po = opts.polygonOffsetFactor !== 0 || opts.polygonOffsetUnits !== 0;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, polygonOffset: po, polygonOffsetFactor: opts.polygonOffsetFactor, polygonOffsetUnits: opts.polygonOffsetUnits });
  const xz = positionWorld.xz, camD = length(positionWorld.sub(cameraPosition));
  const near = float(1.0).sub(smoothstep(float(18.0), float(80.0), camD));
  const rot = vec2(dot(xz, vec2(0.799, 0.602)), dot(xz, vec2(-0.602, 0.799)));
  const big = tslNoise2(xz.div(47.0)), mid = tslNoise2(xz.div(9.0)), fine = tslNoise2(xz.div(1.7));
  const wet: any = opts.wet ? clamp(opts.wet, 0.0, 1.0) : float(0.0), pool: any = opts.pool ? clamp(opts.pool, 0.0, 1.0) : float(0.0);
  const dUv = xz.div(3.1);
  const soil = mix(tslTexture(opts.dirt, dUv).rgb, tslTexture(opts.dirt, rot.div(11.0).add(0.37)).rgb, 0.4).mul(mix(vec3(0.94, 0.92, 0.90), vec3(1.20, 1.13, 1.02), big));
  const chip = clamp(luminance(tslTexture(opts.dirt, rot.div(0.9)).rgb).div(0.1087), 0.35, 2.1);
  const stone = mix(vec3(0.200, 0.186, 0.162), soil, 0.35).mul(mix(float(1.0), chip, near.mul(0.8)));
  let col: any, rough: any = float(0.95), bump: any = float(1.0), water: any = float(0.0), slope: any = vec2(0.0, 0.0);
  if (opts.kind === 'verge') {
    col = mix(stone, soil, smoothstep(float(0.35), float(0.75), mid.mul(0.6).add(fine.mul(0.4)))).mul(float(0.88).add(fine.mul(0.24)));
    col = col.mul(float(1.0).sub(wet.mul(0.42))); rough = float(0.95).sub(wet.mul(0.30));
  } else {
    // the same line the geometry follows (dirtRoad.ts: dirtWander, RUT_T)
    const s = uv().y.mul(8.0), t = uv().x.sub(0.5).mul(2.0), at = abs(t);
    const wander = sin(s.mul(0.11)).mul(0.045).add(sin(s.mul(0.043).add(1.3)).mul(0.035)).mul(float(1.0).sub(smoothstep(float(0.7), float(1.0), at)));
    const u = t.sub(wander), off = abs(u).sub(0.32), ragged = fine.sub(0.5).mul(0.05);
    const track = float(1.0).sub(smoothstep(float(0.055), float(0.15), abs(off.add(ragged))));
    const loose = clamp(smoothstep(float(0.30), float(0.70), fine.mul(0.55).add(mid.mul(0.45))).add(smoothstep(float(0.60), float(0.78), at).mul(0.5)), 0.0, 1.0).mul(float(1.0).sub(track));
    col = mix(soil, stone, loose.mul(0.8)).mul(float(0.90).add(fine.mul(0.20)));
    col = mix(col, soil.mul(vec3(1.24, 1.18, 1.08)), track.mul(0.7).mul(float(1.0).sub(wet)));       // packed and dusty where the wheels run
    // rivulets: thin channels washed along the road, meandering; ridge = the channel's line
    const rx = t.mul(1.9).add(tslNoise2(vec2(s.div(9.0), t.mul(0.9))).mul(1.8)).add(mid.sub(0.5).mul(0.7)).add(fine.sub(0.5).mul(0.22));
    const rv = abs(fract(rx).sub(0.5)), riv = float(1.0).sub(smoothstep(float(0.01), float(0.03).add(fine.mul(0.09)), rv)).mul(smoothstep(float(0.48), float(0.78), tslNoise2(vec2(s.div(7.0), t.mul(2.0).add(5.0))))).mul(float(0.45).add(chip.mul(0.3))).mul(float(1.0).sub(track.mul(0.8)));
    col = col.mul(float(1.0).sub(riv.mul(0.20)));
    // tread: the lugs' print across the packed tracks, broken up, sharpest in mud
    const tread = sin(s.mul(39.0).add(abs(off).mul(70.0))), print = track.mul(near).mul(smoothstep(float(0.35), float(0.65), tslNoise2(vec2(s.div(5.0), u.mul(3.0))))).mul(float(0.35).add(wet.mul(0.65)));
    col = col.mul(float(1.0).add(tread.mul(print).mul(0.10)));
    const g = tslTexture(opts.grass, xz.div(2.6)).rgb, grassC = mix(g, vec3(luminance(g)).mul(vec3(1.55, 1.32, 0.72)), big.mul(0.5).add(0.25));
    const edge = smoothstep(float(0.84), float(1.02), at.add(fine.sub(0.5).mul(0.42)).add(mid.sub(0.5).mul(0.34)).add(chip.sub(1.0).mul(0.05)));
    const mane = float(1.0).sub(smoothstep(float(0.03), float(0.13), abs(u.add(fine.sub(0.5).mul(0.14))))).mul(smoothstep(float(0.55), float(0.72), big.mul(0.5).add(mid.mul(0.5))));
    const grassW = clamp(edge.mul(0.9).add(mane.mul(0.55)), 0.0, 0.92);
    // rain: the soil goes dark and brown, the tracks to slick mud, and standing water fills the low runs of the ruts and the odd hollow
    const mud = wet.mul(clamp(track.mul(0.85).add(smoothstep(float(0.45), float(0.75), mid).mul(0.6)).add(riv.mul(0.5)), 0.0, 1.0));
    col = col.mul(mix(vec3(1.0, 1.0, 1.0), vec3(0.52, 0.48, 0.44), wet));
    col = mix(col, vec3(0.062, 0.043, 0.028).mul(float(0.8).add(fine.mul(0.4))), mud.mul(0.72));
    col = mix(col, grassC.mul(float(1.0).sub(wet.mul(0.28))), grassW);
    // puddles, not canals: each fills a low run of a rut some metres long, with a ragged shore that follows the soil
    const low = track.mul(0.42).add(tslNoise2(vec2(s.div(3.4), u.sign().mul(3.0))).mul(0.85)).add(mid.mul(0.16)).add(fine.sub(0.5).mul(0.16)).sub(chip.sub(1.0).mul(0.05));
    water = smoothstep(float(1.07), float(1.13), low.add(pool.mul(0.22))).mul(smoothstep(float(0.04), float(0.25), pool)).mul(float(1.0).sub(grassW));
    col = mix(col, vec3(0.095, 0.070, 0.046), water.mul(0.9));       // silt held in the water: brown, not black
    rough = float(0.96).sub(track.mul(0.08)).sub(wet.mul(0.22)).sub(mud.mul(0.34));
    rough = mix(rough, float(0.05), water);
    bump = float(1.0).sub(track.mul(0.45)).mul(float(1.0).sub(mud.mul(0.35)));
    // the shape finer than the mesh: channel walls and tread ribs, as slopes across and along the road
    slope = vec2(fract(rx).sub(0.5).sign().mul(riv).mul(smoothstep(float(0.0), float(0.05), rv)).mul(0.30), cos(s.mul(39.0).add(abs(off).mul(70.0))).mul(print).mul(0.27)).mul(near);
  }
  const dry = float(1.0).sub(water);
  mat.colorNode = col;
  mat.roughnessNode = clamp(rough, 0.04, 0.98);
  mat.positionNode = sinkNear();                                       // it gives way under the soft ground near the car (tyreGround.ts)
  const nT = tslTexture(opts.groundNrm, dUv).zw.mul(2.0).sub(1.0).mul(bump).mul(float(1.0).sub(smoothstep(float(60.0), float(260.0), camD)));
  const chipN = tslTexture(opts.groundNrm, rot.div(0.8)).zw.mul(2.0).sub(1.0).mul(bump).mul(near).mul(0.7);
  let bent: any = vec3(nT.x.mul(1.1).add(chipN.x), 0.0, nT.y.mul(1.1).add(chipN.y));
  if (opts.kind === 'road') {
    // across and along in world space, from how the uv runs over the screen
    const px = dFdx(positionWorld), py = dFdy(positionWorld), ux = dFdx(uv()), uy = dFdy(uv());
    const across = normalize(px.mul(uy.y).sub(py.mul(ux.y)).mul(ux.x.mul(uy.y).sub(uy.x.mul(ux.y)).sign()).add(vec3(1e-7, 0.0, 0.0)));
    const alongN = normalize(cross(across, normalWorldGeometry).add(vec3(1e-7, 0.0, 0.0)));
    bent = bent.sub(across.mul(slope.x)).sub(alongN.mul(slope.y));
  }
  mat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(mix(normalWorldGeometry, vec3(0.0, 1.0, 0.0), water.mul(0.8)).add(bent.mul(dry))), 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
  if (opts.gi) enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: 0.18, localRadiance: false });
  return mat;
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

/** Gravel shoulder & unpaved road surface: grit and pebble speckle, darker packed-dirt patches, grass creeping in at the strip edges (uv.x 0/1),
 *  roughness and a small normal tilt from the same world-position noise. Material only: the strip geometry is untouched. */
export function createApexShoulderTslMaterial(opts: {
  colorHex: number;
  polygonOffsetFactor: number;
  polygonOffsetUnits: number;
  gi?: PlaykitGiUniforms;
}): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.95,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: opts.polygonOffsetFactor,
    polygonOffsetUnits: opts.polygonOffsetUnits,
  });
  const wp = positionWorld.xz;
  const camD = length(positionWorld.sub(cameraPosition));
  const nearK = float(1.0).sub(smoothstep(float(25.0), float(140.0), camD));          // fine grit only where it can resolve (no shimmer far off)
  const patch = tslNoise2(wp.div(5.5)).mul(0.65).add(tslNoise2(wp.div(17.0)).mul(0.35));
  const clump = tslNoise2(wp.div(1.1));
  const grit = tslNoise2(wp.mul(3.3));
  const pebble = tslHash21(floor(wp.div(0.11)));
  const base = tslColor(opts.colorHex);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = base.mul(float(0.80).add(clump.mul(0.34)));
  // light and dark stones in the grit, fading with distance into the mean tone
  col = col.mul(float(1.0).add(pebble.sub(0.5).mul(0.42).add(grit.sub(0.5).mul(0.22)).mul(nearK)));
  // packed dark earth in the wheel-worn patches
  const dirtK = smoothstep(float(0.55), float(0.82), patch).mul(0.65);
  col = mix(col, vec3(0.105, 0.080, 0.058).mul(float(0.85).add(clump.mul(0.3))), dirtK);
  // verge grass creeping over both strip edges, broken up by the patch noise
  const edge = abs(uv().x.mul(2.0).sub(1.0));
  const grassK = smoothstep(float(0.62), float(1.0), edge.mul(0.75).add(tslNoise2(wp.div(2.4)).mul(0.45))).mul(0.7);
  col = mix(col, mix(vec3(0.075, 0.115, 0.042), vec3(0.13, 0.15, 0.06), clump), grassK);
  mat.colorNode = col;
  mat.roughnessNode = clamp(mix(float(0.86), float(1.0), clump).sub(grassK.mul(0.08)), 0.6, 1.0);
  // a little world-space relief from the clump noise's slope (finite difference), in view space for normalNode
  const e = float(0.35);
  const dX = tslNoise2(wp.add(vec2(e, 0.0)).div(1.1)).sub(clump);
  const dZ = tslNoise2(wp.add(vec2(0.0, e)).div(1.1)).sub(clump);
  const tiltV = cameraViewMatrix.mul(vec4(dX.mul(-0.9), float(0.0), dZ.mul(-0.9), 0.0)).xyz.mul(float(0.35).add(nearK.mul(0.65)));
  mat.normalNode = normalize(normalView.add(tiltV));
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: 0.16 });
  }
  return mat;
}

// =============================================================================
// 4. FULL IRONPORT TERRAIN (TSL port of `applyTerrainDetail` in `region.ts`)
// =============================================================================

export interface ApexIronportTerrainTslOptions {
  albedoMap: THREE.Texture;
  maskMap: THREE.Texture;
  classMap: THREE.Texture;
  asphaltMap: THREE.Texture;
  paveMap: THREE.Texture;
  grassMap?: THREE.Texture;
  forestMap?: THREE.Texture;
  /** photo-scanned cliff albedo (sRGB, repeat): the mountains' rock faces, projected three ways */
  rockMap?: THREE.Texture;
  maskVec: THREE.Vector4;
  terrSize: THREE.Vector2;
  terrOrigin: THREE.Vector2;
  edge: THREE.Vector2;
  shared?: ApexTslSharedUniforms;
  gi?: PlaykitGiUniforms;
  /** Lean iGPU shader: cuts 23 procedural noise calls -> 4 while sampling real tiled grass/forest/asphalt/pave textures! */
  leanMode?: boolean;
  /** hero tex (north-star.md section 7, full shader only): streets and sidewalks at real-world scale (asphalt 2 m, 4 slabs of 1.7 m)
   *  with their own normal and roughness maps. Omit for the old colour-only tiling. */
  heroGround?: boolean;
  /** Cliff Raceway ground (cliffSurfaces.ts): scanned grass / dirt / rock blended by slope and land class, triplanar rock on the steep faces, inside `zone`
   *  (min x, min z, max x, max z in world metres) and fading to the plain terrain over `fade` m past it. Only the tiles near the raceway use this variant. */
  /** `meadow`: the map's own grass map (already bound), the colour base; the `grass` scan adds near-field blade detail over it */
  cliffSurf?: { grass: THREE.Texture; meadow?: THREE.Texture; grassMeanLum: number; dirt: THREE.Texture; rock: THREE.Texture; groundNrm: THREE.Texture; rockNrma: THREE.Texture; rockMeanLum: number; zone: THREE.Vector4; fade: number;
    /** a road's verge (showcaseStretch.ts): metres from its centreline (R x DIST_RANGE) over `rect` (x0, z0, width, depth); gravel, packed dirt and dry grass follow it */
    verge?: { dist: THREE.Texture; rect: THREE.Vector4; half: number } };
  /** share another handle's weather / map-fade uniforms (the Cliff variant follows the main terrain's) */
  reuseUniforms?: { uWet: unknown; uPool: unknown; uMapFade: unknown };
}

/**
 * The Cliff Raceway ground layer: grass on the flat, soil on the cut banks and in drifts, bleached gravel where the land class is beach, and the scanned cliff
 * rock projected three ways on anything steeper than ~42 degrees. Two scales of each ground scan (the second turned 37 degrees) and 230 m / 70 m / 19 m value
 * noise for colour drift, so no repeat lines up across a hillside. Returns the zone weight `k`, the colour, roughness and a world-space normal offset.
 * Five textures (the albedos, grass+dirt normals packed in one, rock normal+roughness+occlusion in one): WebGPU allows 16 a stage.
 * `lean`: one scale per scan and no rock roughness/occlusion (the iGPU tiers).
 */
/** The road's verge from its distance map: loose gravel along the asphalt, packed dirt past it, dry grass out to ~9 m, each edge wandering in scallops so no
 *  line runs parallel to the road. All weights 0..1, 0 outside the map. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function vergeWeights(v: { dist: THREE.Texture; rect: THREE.Vector4; half: number }, xz: any, mid: any): { gravel: any; dirt: any; dry: any; edge: any } {
  const uRect = uniform(v.rect);
  const q = xz.sub(uRect.xy).div(uRect.zw);
  const inside = step(float(0.0), q.x).mul(step(q.x, float(1.0))).mul(step(float(0.0), q.y)).mul(step(q.y, float(1.0)));
  const d = tslTexture(v.dist, clamp(q, 0.0, 1.0)).r.mul(24.0).sub(v.half);                // metres past the asphalt's edge (24 = DIST_RANGE)
  const lobe = tslNoise2(xz.div(2.7)).mul(0.6).add(tslNoise2(xz.div(0.8)).mul(0.4)).sub(0.5);
  const g = d.add(lobe.mul(1.5)), s = d.add(lobe.mul(2.6)).add(mid.sub(0.5).mul(1.6));
  const gravel = float(1.0).sub(smoothstep(float(0.9), float(1.9), g)).mul(inside);
  const dirt = float(1.0).sub(smoothstep(float(1.7), float(3.6), s)).mul(0.9).mul(inside);
  const dry = float(1.0).sub(smoothstep(float(2.5), float(10.0), s)).mul(inside);
  const edge = float(1.0).sub(smoothstep(float(0.0), float(0.5), d.add(lobe.mul(0.25)))).mul(inside);
  return { gravel, dirt, dry, edge };
}

/** The shoulder strip of the showcase stretch: the same ground function as the terrain beside it, in the same world coordinates, so the strip's outer edge
 *  has nothing to line up. */
export function createApexStretchShoulderTslMaterial(opts: { cliffSurf: NonNullable<ApexIronportTerrainTslOptions['cliffSurf']>; gi?: PlaykitGiUniforms; polygonOffsetFactor: number; polygonOffsetUnits: number }): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: opts.polygonOffsetFactor, polygonOffsetUnits: opts.polygonOffsetUnits });
  const wp = positionWorld, n = normalWorldGeometry;
  const g = cliffGroundLayer(opts.cliffSurf, wp, n, length(wp.sub(cameraPosition)), float(0.0), vec3(0.16, 0.155, 0.15), false);
  mat.colorNode = g.col;
  mat.roughnessNode = clamp(g.rough, 0.04, 0.98);
  mat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(n.add(g.pert)), 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
  if (opts.gi) enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: 0.18, localRadiance: false });
  return mat;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cliffGroundLayer(cs: NonNullable<ApexIronportTerrainTslOptions['cliffSurf']>, wp: any, smoothN: any, camD: any, fSand: any, rockTint: any, lean: boolean): { k: any; col: any; rough: any; pert: any } {
  const uZone = uniform(cs.zone);
  const ox = max(max(uZone.x.sub(wp.x), wp.x.sub(uZone.z)), 0.0);
  const oz = max(max(uZone.y.sub(wp.z), wp.z.sub(uZone.w)), 0.0);
  const k = float(1.0).sub(smoothstep(float(0.0), float(cs.fade), length(vec2(ox, oz))));
  const xz = wp.xz;
  const big = tslNoise2(xz.div(230.0)).mul(0.6).add(tslNoise2(xz.div(70.0)).mul(0.4));
  const mid = tslNoise2(xz.div(19.0));
  const slope = float(1.0).sub(smoothN.y);
  // rock from ~42 degrees, soil on the 22-38 degree banks and in drifts on the flat, gravel where the land class is beach
  const rockW = smoothstep(float(0.24), float(0.40), slope.add(mid.sub(0.5).mul(0.12)));
  const bankW = smoothstep(float(0.07), float(0.20), slope.add(big.sub(0.5).mul(0.08)));
  const patchW = smoothstep(float(0.64), float(0.84), mid.mul(0.6).add(big.mul(0.4)));
  const verge = cs.verge ? vergeWeights(cs.verge, xz, mid) : null;
  // the verge's packed dirt joins the bank and drift soil; rock keeps the sheer faces, never the roadside
  const dirtW = clamp(verge ? max(max(bankW, patchW.mul(0.7)), verge.dirt) : max(bankW, patchW.mul(0.7)), 0.0, 1.0).mul(float(1.0).sub(rockW));
  const sandW = clamp(fSand.mul(1.4), 0.0, 1.0).mul(float(1.0).sub(rockW));
  const rot = vec2(dot(xz, vec2(0.799, 0.602)), dot(xz, vec2(-0.602, 0.799)));
  const gUv = xz.div(2.6), dUv = xz.div(3.1);
  const g1 = tslTexture(cs.grass, gUv).rgb;
  // a second, rotated read at another scale on every tier (one fetch): it breaks the 2.6 m repeat that reads as a lawn from the road
  const gScan = mix(g1, tslTexture(cs.grass, rot.div(9.3)).rgb, smoothstep(float(0.3), float(0.7), mid).mul(0.6));
  // the lawn scan alone reads as a mown verge: its light and shade (and a quarter of its hue) ride over the map's own meadow grass,
  // which keeps the dry stalks and clover of the rest of the region; the meadow map is already bound, so this is one fetch, no new binding
  const gCol = cs.meadow
    ? mix(tslTexture(cs.meadow, xz.div(5.6)).rgb.mul(clamp(luminance(gScan).div(cs.grassMeanLum), 0.35, 2.2)), gScan, 0.25)
    : gScan;
  const d1 = tslTexture(cs.dirt, dUv).rgb;
  const dCol = lean ? d1 : mix(d1, tslTexture(cs.dirt, rot.div(11.0).add(0.37)).rgb, 0.4);
  // the grass scan is a lush lawn: the macro noise dries and browns it in drifts, like a lakeside verge in late summer
  const dryN = smoothstep(float(0.45), float(0.8), big.mul(0.55).add(mid.mul(0.45)));
  const dryW = verge ? clamp(dryN.add(verge.dry.mul(1.5)), 0.0, 2.4) : dryN;
  const grassC = mix(gCol.mul(mix(vec3(0.66, 0.80, 0.74), vec3(0.98, 0.95, 0.70), big)),
    vec3(luminance(gCol)).mul(vec3(1.55, 1.32, 0.72)), dryW.mul(0.3)).mul(float(0.78).add(mid.mul(0.4)));
  const dirtC = dCol.mul(mix(vec3(0.82, 0.84, 0.88), vec3(1.05, 0.98, 0.90), big));
  const sandC = mix(vec3(luminance(dCol)), dCol, 0.45).mul(vec3(2.0, 1.92, 1.78));
  // rock: the scan's light and shade over the painted basalt tint, part of the scan's own sandstone hue (Pictured Rocks) let through
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t0: any = abs(smoothN), t1: any = t0.mul(t0).mul(t0).mul(t0);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const triN: any = t1.div(max(float(1e-4), t1.x.add(t1.y).add(t1.z)));
  const RS = 1 / 7.5;
  const uvX = wp.zy.mul(RS), uvY = xz.mul(RS).add(0.21), uvZ = wp.xy.mul(RS).add(0.53);
  const rTex = tslTexture(cs.rock, uvX).rgb.mul(triN.x).add(tslTexture(cs.rock, uvY).rgb.mul(triN.y)).add(tslTexture(cs.rock, uvZ).rgb.mul(triN.z));
  const rockC = mix(rockTint.mul(luminance(rTex).div(cs.rockMeanLum)).mul(1.1), rTex.mul(0.8), 0.4);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let col: any = mix(mix(grassC, dirtC, dirtW), sandC, sandW);
  col = mix(col, rockC, rockW);
  // loose stone along the asphalt: the soil scan at a stone's scale, its hue mostly taken out, light and dark chippings where they can resolve
  if (verge) {
    const chip = luminance(tslTexture(cs.dirt, rot.div(0.9)).rgb).div(0.1087);
    const stoneC = mix(vec3(0.185, 0.176, 0.160), dCol, 0.30).mul(mix(float(1.0), clamp(chip, 0.35, 2.1), float(0.85).mul(float(1.0).sub(smoothstep(float(20.0), float(90.0), camD)))));
    col = mix(col, stoneC.mul(float(0.86).add(mid.mul(0.24))), verge.gravel);
    // tyre-swept grit and rubber dust darken the first hand's width at the asphalt's edge
    col = col.mul(float(1.0).sub(verge.edge.mul(0.32)));
  }
  // normals: planar on the ground, triplanar on the rock (whiteout-style offsets in world space), faded out with distance where they would only alias
  const near = float(1.0).sub(smoothstep(float(90.0), float(420.0), camD));
  const gN = tslTexture(cs.groundNrm, gUv).xy.mul(2.0).sub(1.0);
  const dN = tslTexture(cs.groundNrm, dUv).zw.mul(2.0).sub(1.0);
  const groundN = mix(gN, dN, verge ? max(max(dirtW, sandW), verge.gravel) : max(dirtW, sandW));
  const rX = tslTexture(cs.rockNrma, uvX), rY = tslTexture(cs.rockNrma, uvY), rZ = tslTexture(cs.rockNrma, uvZ);
  const nX = rX.xy.mul(2.0).sub(1.0), nY = rY.xy.mul(2.0).sub(1.0), nZ = rZ.xy.mul(2.0).sub(1.0);
  const rockP = vec3(0.0, nX.y, nX.x).mul(triN.x).add(vec3(nY.x, 0.0, nY.y).mul(triN.y)).add(vec3(nZ.x, nZ.y, 0.0).mul(triN.z));
  const pert = mix(vec3(groundN.x, 0.0, groundN.y).mul(0.9), rockP.mul(1.25), rockW).mul(near).mul(k);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rough: any = mix(float(0.93), float(0.96), dirtW);
  if (lean) rough = mix(rough, float(0.86), rockW);
  else {
    // the packed rock map's roughness (B) and occlusion (A), from the same three reads as its normal
    const rRA = rX.zw.mul(triN.x).add(rY.zw.mul(triN.y)).add(rZ.zw.mul(triN.z));
    rough = mix(rough, rRA.x, rockW);
    col = col.mul(mix(float(1.0), rRA.y, rockW.mul(0.8)));
  }
  return { k, col, rough, pert };
}

export interface ApexIronportTerrainTslHandle {
  material: THREE.MeshStandardNodeMaterial;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uniforms: { uWet: any; uPool: any; uMapFade: any };
  setMaskTexture: (tex: THREE.Texture) => void;
}

function makeFallbackMaskTex(): THREE.DataTexture {
  const dt = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  dt.flipY = false;
  dt.colorSpace = THREE.NoColorSpace;
  dt.needsUpdate = true;
  return dt;
}

/**
 * Full WebGPU/TSL Ironport terrain material preserving:
 *   - Satellite albedo + `city_mask.png` trench cutout, asphalt roads, tiled sidewalks & curbs
 *   - `landclass.png` sand/meadow/forest/farmland detail + Wine Country tulip beds
 *   - Lake Superior basalt/granite oblique cliff strata + moss ledges + alpine snow sparkle
 *   - Localized wet-road puddles (roughness 0.05) ready for `unifiedPost.ts` SSR + Playkit SH9 GI!
 */
export function createApexIronportTerrainTslMaterial(
  opts: ApexIronportTerrainTslOptions,
): ApexIronportTerrainTslHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ru = opts.reuseUniforms as any;
  const uWet0 = uniform(0), uPool0 = uniform(0), uMapFade0 = uniform(0);
  const uWet = (ru?.uWet ?? uWet0) as typeof uWet0;
  const uPool = (ru?.uPool ?? uPool0) as typeof uPool0;
  const uMapFade = (ru?.uMapFade ?? uMapFade0) as typeof uMapFade0;
  // Keep direct Vector references so async city_mask.json & terrain meta updates flow straight to GPU!
  const uMask = uniform(opts.maskVec);
  const uTerr = uniform(opts.terrSize);
  const uTerrO = uniform(opts.terrOrigin);
  const uEdge = uniform(opts.edge);

  const mat = new THREE.MeshStandardNodeMaterial({
    roughness: 0.95,
    metalness: 0.0,
    alphaTest: 0.5,
  });

  const initMask = opts.maskMap?.image ? opts.maskMap : makeFallbackMaskTex();
  const wp = positionWorld;
  const camD = length(wp.sub(cameraPosition));
  const muv = wp.xz.sub(uMask.xy).div(uMask.zw);
  const inMask = muv.x.greaterThan(0.0).and(muv.x.lessThan(1.0)).and(muv.y.greaterThan(0.0)).and(muv.y.lessThan(1.0));
  const maskTexNode = tslTexture(initMask, clamp(muv, 0.0, 1.0));
  const mk4 = inMask.select(maskTexNode, vec4(0.0, 0.0, 0.0, 1.0));
  const keepTrench = inMask.and(mk4.a.lessThan(0.5)).select(float(0.0), float(1.0));

  const road = inMask.select(smoothstep(float(0.42), float(0.58), mk4.r), float(0.0));
  const walk = inMask.select(smoothstep(float(0.42), float(0.58), mk4.g).mul(float(1.0).sub(road)), float(0.0));
  const kerb = float(1.0).sub(road).mul(inMask.select(smoothstep(float(0.08), float(0.38), mk4.r), float(0.0))).mul(walk);

  const satCol = tslTexture(opts.albedoMap, uv()).rgb;
  const smoothN = normalWorld.y.lessThan(0.0).select(normalWorld.negate(), normalWorld);
  // the scanned cliff projected from three sides at a scale `inv` (1 / metres per repeat), blended by the surface normal: no smearing down a rock face
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const triA = abs(smoothN) as any, triW = triA.mul(triA).mul(triA).mul(triA); const triN = triW.div(max(float(1e-4), triW.x.add(triW.y).add(triW.z)));
  // warped and tilted so the scan's bedding undulates and dips instead of repeating as level contour lines
  const rWarp = tslNoise2(wp.xz.div(65.0)).mul(14.0).add(tslNoise2(wp.xz.div(19.0)).mul(4.2));
  const rP = wp.add(vec3(rWarp.mul(0.7), rWarp.mul(0.9).add(wp.x.mul(0.11)).sub(wp.z.mul(0.07)), rWarp.mul(0.5)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const triRock = (map: THREE.Texture, inv: number, off: number): any => tslTexture(map, rP.zy.mul(inv).add(off)).rgb.mul(triN.x)
    .add(tslTexture(map, rP.xz.mul(inv).add(off)).rgb.mul(triN.y)).add(tslTexture(map, rP.xy.mul(inv).add(off)).rgb.mul(triN.z));
  // photo rock: the scanned cliff gives the light and shade only (it is orange sandstone; divided by its mean, 0.113 linear), the tint (the painted granite
  // and basalt) gives the colour; the mid scale carries the grain, the far scale breaks the tiling into ledges and buttresses
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const photoRock = (tint: any): any => {
    if (!opts.rockMap) return tint;
    const dMid = dot(triRock(opts.rockMap, 1 / 13, 0), vec3(0.333)).div(0.113);
    const dFar = dot(triRock(opts.rockMap, 1 / 97, 0.31), vec3(0.333)).div(0.113);
    return tint.mul(mix(float(1.0), dMid, 0.8)).mul(mix(float(1.0), dFar, 0.75)).mul(1.15);
  };
  const fade = float(1.0).sub(smoothstep(float(250.0), float(1500.0), camD));
  // Lean iGPU path: 4 cheap tslNoise2 calls + real tiled grass/forest/asphalt/pave textures -> photorealistic turf & soil with ~5x faster pixel shading!
  if (opts.leanMode) {
    const macro = tslNoise2(wp.xz.div(42.0));
    const micro = tslNoise2(wp.xz.div(3.2));
    const turfFine = tslNoise2(wp.xz.div(0.85));
    const luv0 = wp.xz.sub(uTerrO).div(uTerr).add(0.5), luv = vec2(luv0.x, float(1.0).sub(luv0.y));   // the picture loads bottom row first: without the turn the land classes lay mirrored north for south
    const lc = tslTexture(opts.classMap, clamp(luv, 0.0, 1.0)).rgb;
    // the shore was moved out when the raceway's cliffs were built and left the old beach up on the plateau: no sand there above a beach's height
      const fSand = lc.r.mul(float(1.0).sub(smoothstep(float(8.0), float(16.0), wp.y).mul(float(1.0).sub(smoothstep(float(-4900.0), float(-4500.0), wp.x))).mul(smoothstep(float(0.0), float(500.0), wp.z)).mul(float(1.0).sub(smoothstep(float(3200.0), float(3700.0), wp.z)))));
    const fForest = lc.g;
    // crops only on gentle ground inland: none on the island park, the Strait Point bluff, the sea cliffs or a hillside
      const fField = lc.b.mul(float(1.0).sub(smoothstep(float(7700.0), float(7900.0), wp.z))).mul(smoothstep(float(-4700.0), float(-4300.0), wp.x))
        .mul(float(1.0).sub(smoothstep(float(0.004), float(0.014), float(1.0).sub(smoothN.y))));
    const pId = floor(vec2(wp.x.div(260.0), wp.z.div(210.0)));
    const pHash = tslHash21(pId);
    const cropRow = sin(mix(wp.x, wp.z, step(float(0.5), pHash)).mul(1.65)).mul(0.08).add(0.95);
    const nearDetail = float(1.0).sub(smoothstep(float(85.0), float(420.0), camD));
    // Sample real PBR meadow grass & forest floor textures so hillsides and verges show organic blades, clover & soil grain (NEVER flat solid green!)
    const grassNearTex = opts.grassMap ? tslTexture(opts.grassMap, wp.xz.div(5.6)).rgb : vec3(0.24, 0.36, 0.14);
    const grassMacroTex = opts.grassMap ? tslTexture(opts.grassMap, wp.xz.div(24.0).add(vec2(0.37, 0.61))).rgb : grassNearTex;
    const grassPbr = mix(grassMacroTex, grassNearTex, nearDetail.mul(0.76).add(0.24))
      .mul(mix(vec3(0.76, 0.84, 0.68), vec3(1.14, 1.08, 0.88), macro))
      .mul(float(0.82).add(micro.mul(0.22)).add(turfFine.sub(0.5).mul(0.26).mul(nearDetail)));
    const forestPbr = (opts.forestMap ? tslTexture(opts.forestMap, wp.xz.div(6.2)).rgb : vec3(0.15, 0.22, 0.10))
      .mul(mix(vec3(0.68, 0.78, 0.62), vec3(1.06, 1.02, 0.86), macro))
      .mul(float(0.80).add(micro.mul(0.24)).add(turfFine.sub(0.5).mul(0.22).mul(nearDetail)));
    const pastureC = grassPbr.mul(vec3(0.96, 1.02, 0.90));
    const wheatC = mix(vec3(0.42, 0.37, 0.17), vec3(0.56, 0.48, 0.23), macro).mul(float(0.84).add(turfFine.mul(0.28).mul(nearDetail)));
    const soilC = mix(vec3(0.21, 0.16, 0.11), vec3(0.31, 0.24, 0.16), micro).mul(float(0.84).add(turfFine.mul(0.28).mul(nearDetail)));
    const farmC = mix(pastureC, mix(wheatC, soilC, smoothstep(float(0.68), float(0.86), pHash)), smoothstep(float(0.38), float(0.62), pHash)).mul(cropRow);
    // forest floor: leaf litter and needles sit around 0.1-0.15 linear albedo, a little warmer and brighter than the texture alone (was muddy under canopies)
    const forestC = mix(forestPbr, grassPbr.mul(vec3(0.66, 0.78, 0.58)), float(0.24)).mul(vec3(1.26, 1.20, 1.08));
    const sandC = mix(vec3(0.58, 0.50, 0.35), vec3(0.72, 0.64, 0.46), micro).mul(float(0.88).add(turfFine.mul(0.20).mul(nearDetail)));
    const meadowC = grassPbr;
    const biomeBase = mix(mix(mix(meadowC, farmC, clamp(fField.mul(1.25), 0.0, 1.0)), forestC, clamp(fForest.mul(1.25), 0.0, 1.0)), sandC, clamp(fSand.mul(1.35), 0.0, 1.0));
    // Weathered Great Lakes industrial grass & gravel/cinder scrub breakup inside Ironworks & Harbor Districts (0 extra texture taps!)
    const indBox1 = smoothstep(float(2320.0), float(2560.0), wp.x).mul(float(1.0).sub(smoothstep(float(4260.0), float(4480.0), wp.x)))
      .mul(smoothstep(float(-450.0), float(-210.0), wp.z)).mul(float(1.0).sub(smoothstep(float(1100.0), float(1320.0), wp.z)));
    const indBox2 = smoothstep(float(6620.0), float(6860.0), wp.x).mul(float(1.0).sub(smoothstep(float(7950.0), float(8180.0), wp.x)))
      .mul(smoothstep(float(-4040.0), float(-3810.0), wp.z)).mul(float(1.0).sub(smoothstep(float(-2160.0), float(-1930.0), wp.z)));
    const indZone = clamp(max(indBox1, indBox2), 0.0, 1.0);
    const indGrass = grassPbr.mul(vec3(0.84, 0.78, 0.56)).mul(float(0.84).add(micro.mul(0.26)));
    const indGrit = mix(vec3(0.18, 0.17, 0.155), vec3(0.29, 0.27, 0.24), micro).mul(float(0.84).add(turfFine.mul(0.32).mul(nearDetail)));
    const indScrub = mix(indGrass, indGrit, smoothstep(float(0.50), float(0.78), macro.mul(0.62).add(micro.mul(0.38))));
    const biomeInd = mix(biomeBase, indScrub, indZone.mul(0.86));
    const satLift = satCol.mul(float(1.0).add(macro.sub(0.5).mul(0.26).mul(fade)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // the satellite photo shows the canopy tops (near-black green) where the land class is forest: let less of it onto the forest floor
    let col: any = mix(biomeInd, satLift, float(0.18).mul(float(1.0).sub(clamp(fForest.mul(1.25), 0.0, 1.0).mul(0.5))).add(uMapFade.mul(0.26)));

    // Steep coastal basalt cliffs + alpine snow (reusing macro/micro + 1 strata noise)
    const slopeRaw = float(1.0).sub(smoothN.y);
    const altK = smoothstep(float(140.0), float(320.0), wp.y);   // high in the range rock starts on gentler slopes (see the full shader)
    const steep = smoothstep(mix(float(0.20), float(0.06), altK), mix(float(0.46), float(0.22), altK), slopeRaw);
    const lumB = luminance(col);
    const snowMask = smoothstep(float(0.68), float(0.88), lumB).mul(smoothstep(float(220.0), float(340.0), wp.y));
    const rockAmt = steep.mul(float(1.0).sub(snowMask)).mul(float(1.0).sub(road));
    const strata = tslNoise2(vec2(wp.y.mul(0.28).add(macro.mul(3.5)), wp.x.sub(wp.z).div(55.0)));
    const rockC = photoRock(mix(vec3(0.09, 0.095, 0.105), vec3(0.23, 0.22, 0.20), strata.mul(0.65).add(micro.mul(0.35)))
      .mul(clamp(lumB.div(0.32), 0.65, 1.05)));
    col = mix(col, rockC, rockAmt);
    const cliffL = opts.cliffSurf ? cliffGroundLayer(opts.cliffSurf, wp, smoothN, camD, fSand, rockC, true) : null;
    if (cliffL) col = mix(col, cliffL.col, cliffL.k.mul(float(1.0).sub(road)).mul(float(1.0).sub(snowMask)));

    // City sidewalks, curbs & asphalt roads (reusing single asphaltMap fetch + paveMap fetch)
    const paveTile = tslTexture(opts.paveMap, wp.xz.div(2.2)).rgb.mul(float(0.86).add(micro.mul(0.20)));
    col = mix(col, paveTile.mul(0.88), walk);
    col = mix(col, vec3(0.46, 0.45, 0.43).mul(float(0.84).add(micro.mul(0.26))), kerb);
    const asph = tslTexture(opts.asphaltMap, wp.xz.div(4.5)).rgb.mul(float(0.88).add(micro.mul(0.22)));
    col = mix(col, asph.mul(1.10), road);

    // puddles: the physics' smooth pockets (spray.ts puddleAt), the rim broken by the 3.2 m noise. Was a 42 m noise at 0.05 roughness: wide sheets of glass
    const gPud = APEX_ASPHALT_OLD ? smoothstep(float(0.56), float(0.72), macro).mul(uPool).mul(road)
      : smoothstep(float(0.25), float(0.65), tslPuddle(wp.xz, uPool, micro.sub(0.5).mul(0.06))).mul(road);
    const gWet = uWet.mul(max(road, walk.mul(0.7)));
    col = col.mul(float(1.0).sub(gWet.mul(0.26))).mul(float(1.0).sub(gPud.mul(0.30))).mul(float(1.0).sub(uWet.mul(0.14)));

    let rough = mix(float(0.94), float(0.72), rockAmt);
    if (cliffL) rough = mix(rough, cliffL.rough, cliffL.k);
    rough = mix(rough, float(0.45), snowMask);
    rough = mix(rough, float(0.84), road);
    if (APEX_ASPHALT_OLD) rough = mix(rough, float(0.42), gWet);
    else {
      // dry -> damp (a little smoother) -> a film in the low spots first (0.24-0.38, rougher far off where the aggregate isn't resolved)
      const gFilm = smoothstep(float(0.35), float(0.95), gWet), gT = float(1.0).sub(gFilm.mul(1.15));
      const gCover = smoothstep(gT.sub(0.18), gT.add(0.18), macro.mul(0.5).add(float(1.0).sub(micro).mul(0.5))).mul(smoothstep(float(0.0), float(0.15), gFilm));
      rough = rough.mul(float(1.0).sub(smoothstep(float(0.0), float(0.4), gWet).mul(0.12)));
      rough = mix(rough, float(0.24).add(micro.mul(0.14)).add(smoothstep(float(80.0), float(500.0), camD).mul(0.14)), gCover);
    }
    rough = mix(rough, float(0.05), gPud);

    const edgeFade = mix(
      float(1.0),
      smoothstep(float(0.0), float(1300.0), min(uEdge.x.sub(abs(wp.x.sub(uTerrO.x))), uEdge.y.sub(abs(wp.z.sub(uTerrO.y))))),
      uMapFade,
    );
    // Overview: use land cover and actual grade. Keep crags on steep terrain.
    const grade = smoothstep(float(0.035),float(0.24),slopeRaw);
    const atlas = mix(mix(biomeBase, satCol, 0.32), col, max(grade,road));
    col = mix(col,atlas,uMapFade);
    col = mix(vec3(0.031, 0.067, 0.110), col, edgeFade);

    void modelWorldMatrix; void positionView;
    if (cliffL) mat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(normalWorldGeometry.add(cliffL.pert.mul(float(1.0).sub(road)))), 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
    mat.colorNode = col;
    mat.roughnessNode = clamp(rough, 0.04, 0.98);
    mat.metalnessNode = mix(float(0.0), float(0.06), gPud);
    mat.opacityNode = keepTrench;
    if (opts.shared) {
      // 8-ALU zero-dynamic-light dual-beam headlight sweep so mobile night racing retains full desktop headlight clarity!
      mat.emissiveNode = apexHeadlightSpotTsl(opts.shared, col);
    }
    if (opts.gi) {
      enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0, giBounceStrength: 0.16, localRadiance: false });
    }
    return {
      material: mat,
      uniforms: { uWet, uPool, uMapFade },
      setMaskTexture: (tex: THREE.Texture) => { maskTexNode.value = tex; },
    };
  }
  const macro = tslNoise2(wp.xz.div(55.0)).mul(0.6).add(tslNoise2(wp.xz.div(17.0)).mul(0.4));
  const micro = tslNoise2(wp.xz.div(2.8)).mul(0.55).add(tslNoise2(wp.xz.div(0.85)).mul(0.45));

  // Biome-true procedural Michigan landscape + real tiled PBR meadow/forest textures!
  const luv0 = wp.xz.sub(uTerrO).div(uTerr).add(0.5), luv = vec2(luv0.x, float(1.0).sub(luv0.y));   // the picture loads bottom row first: without the turn the land classes lay mirrored north for south
  const lc = tslTexture(opts.classMap, clamp(luv, 0.0, 1.0)).rgb;
  // the shore was moved out when the raceway's cliffs were built and left the old beach up on the plateau: no sand there above a beach's height
      const fSand = lc.r.mul(float(1.0).sub(smoothstep(float(8.0), float(16.0), wp.y).mul(float(1.0).sub(smoothstep(float(-4900.0), float(-4500.0), wp.x))).mul(smoothstep(float(0.0), float(500.0), wp.z)).mul(float(1.0).sub(smoothstep(float(3200.0), float(3700.0), wp.z)))));
  const fForest = lc.g;
  // crops only on gentle ground inland: none on the island park, the Strait Point bluff, the sea cliffs or a hillside
      const fField = lc.b.mul(float(1.0).sub(smoothstep(float(7700.0), float(7900.0), wp.z))).mul(smoothstep(float(-4700.0), float(-4300.0), wp.x))
        .mul(float(1.0).sub(smoothstep(float(0.004), float(0.014), float(1.0).sub(smoothN.y))));
  const pId = floor(vec2(wp.x.div(260.0), wp.z.div(210.0)));
  const pHash = tslHash21(pId);
  const cropRow = sin(mix(wp.x, wp.z, step(float(0.5), pHash)).mul(1.65)).mul(0.08).add(0.96);
  const nearDetailHi = float(1.0).sub(smoothstep(float(95.0), float(460.0), camD));
  const grassPbrHi = (opts.grassMap ? mix(tslTexture(opts.grassMap, wp.xz.div(24.0)).rgb, tslTexture(opts.grassMap, wp.xz.div(5.6)).rgb, nearDetailHi.mul(0.78).add(0.22)) : mix(vec3(0.19, 0.34, 0.14), vec3(0.29, 0.44, 0.18), macro))
    .mul(mix(vec3(0.78, 0.85, 0.70), vec3(1.12, 1.07, 0.88), macro))
    .mul(float(0.84).add(micro.mul(0.30)));
  const forestPbrHi = (opts.forestMap ? tslTexture(opts.forestMap, wp.xz.div(6.2)).rgb : mix(vec3(0.11, 0.20, 0.09), vec3(0.19, 0.28, 0.13), macro))
    .mul(float(0.82).add(micro.mul(0.30)));
  const pastureC = grassPbrHi.mul(vec3(0.96, 1.02, 0.90));
  const wheatC = mix(vec3(0.46, 0.41, 0.20), vec3(0.58, 0.50, 0.25), macro);
  const soilC = mix(vec3(0.24, 0.19, 0.13), vec3(0.32, 0.25, 0.17), micro);
  const farmC = mix(pastureC, mix(wheatC, soilC, smoothstep(float(0.68), float(0.86), pHash)), smoothstep(float(0.38), float(0.62), pHash)).mul(cropRow);
  // forest floor: leaf litter and needles sit around 0.1-0.15 linear albedo, a little warmer and brighter than the texture alone (was muddy under canopies)
  const forestC = mix(forestPbrHi, grassPbrHi.mul(vec3(0.66, 0.78, 0.58)), float(0.24)).mul(vec3(1.26, 1.20, 1.08));
  const sandC = mix(vec3(0.62, 0.54, 0.38), vec3(0.74, 0.66, 0.48), micro);
  const meadowC = grassPbrHi;
  const biomeBase = mix(mix(mix(meadowC, farmC, clamp(fField.mul(1.25), 0.0, 1.0)), forestC, clamp(fForest.mul(1.25), 0.0, 1.0)), sandC, clamp(fSand.mul(1.35), 0.0, 1.0));
  const indBox1Hi = smoothstep(float(2320.0), float(2560.0), wp.x).mul(float(1.0).sub(smoothstep(float(4260.0), float(4480.0), wp.x)))
    .mul(smoothstep(float(-450.0), float(-210.0), wp.z)).mul(float(1.0).sub(smoothstep(float(1100.0), float(1320.0), wp.z)));
  const indBox2Hi = smoothstep(float(6620.0), float(6860.0), wp.x).mul(float(1.0).sub(smoothstep(float(7950.0), float(8180.0), wp.x)))
    .mul(smoothstep(float(-4040.0), float(-3810.0), wp.z)).mul(float(1.0).sub(smoothstep(float(-2160.0), float(-1930.0), wp.z)));
  const indZoneHi = clamp(max(indBox1Hi, indBox2Hi), 0.0, 1.0);
  const indGrassHi = grassPbrHi.mul(vec3(0.84, 0.78, 0.56)).mul(float(0.84).add(micro.mul(0.26)));
  const indGritHi = mix(vec3(0.18, 0.17, 0.155), vec3(0.29, 0.27, 0.24), micro);
  const biomeIndHi = mix(biomeBase, mix(indGrassHi, indGritHi, smoothstep(float(0.50), float(0.78), macro.mul(0.62).add(micro.mul(0.38)))), indZoneHi.mul(0.86));
  const satLift = satCol.mul(float(1.0).add(macro.sub(0.5).mul(0.28).mul(fade)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // the satellite photo shows the canopy tops (near-black green) where the land class is forest: let less of it onto the forest floor
  let col: any = mix(biomeIndHi, satLift, float(0.18).mul(float(1.0).sub(clamp(fForest.mul(1.25), 0.0, 1.0).mul(0.5))).add(uMapFade.mul(0.26)));

  // Wine Country tulip flower rows
  const chroma = max(satCol.r, max(satCol.g, satCol.b)).sub(min(satCol.r, min(satCol.g, satCol.b)));
  const isTulipZone = wp.z.lessThan(-4200.0).and(wp.y.lessThan(140.0))
    .and(chroma.greaterThan(0.18)).and(satCol.g.lessThan(max(satCol.r, satCol.b).mul(0.90)));
  const tNear = float(1.0).sub(smoothstep(float(120.0), float(680.0), camD)).mul(smoothstep(float(0.18), float(0.32), chroma));
  const tRow = sin(wp.x.mul(5.2).add(tslNoise2(wp.xz.div(18.0)).mul(1.6))).mul(0.5).add(0.5);
  const tBloom = smoothstep(float(0.26), float(0.72), tslNoise2(wp.xz.mul(3.1)).mul(0.65).add(tslNoise2(wp.xz.mul(9.5)).mul(0.35)));
  const tSpeck = tslNoise2(wp.xz.mul(12.0));
  const tulipCol = mix(vec3(0.05, 0.14, 0.04).mul(float(0.7).add(tSpeck.mul(0.5))), satCol.mul(float(0.78).add(tSpeck.mul(0.52))), tBloom.mul(float(0.28).add(tRow.mul(0.72))));
  col = mix(col, tulipCol, isTulipZone.select(tNear.mul(0.92), float(0.0)));

  // Dramatic dark Lake Superior basalt/granite coastal cliffs + mossy ledges
  const warpLo = tslNoise2(wp.xz.div(65.0)).mul(14.0).add(tslNoise2(wp.xz.div(19.0)).mul(4.2));
  const slopeRaw = float(1.0).sub(smoothN.y);
  // high in the range bare rock starts on gentler slopes (about 20 degrees at 320 m and up, against 37 at the coast): the 20-35 degree mountainsides
  // were left to the satellite photo, which stretches into a smooth tan smear at that height
  const altK = smoothstep(float(140.0), float(320.0), wp.y);
  const steep = smoothstep(mix(float(0.20), float(0.06), altK), mix(float(0.46), float(0.22), altK), slopeRaw.add(tslNoise2(wp.xz.div(24.0)).sub(0.5).mul(0.10)));
  const lumB = luminance(col);
  const snowMask = smoothstep(float(0.68), float(0.88), lumB).mul(smoothstep(float(220.0), float(340.0), wp.y));
  const rockAmt = steep.mul(float(1.0).sub(snowMask)).mul(float(1.0).sub(road));

  const yStrata = wp.y.mul(0.34).add(wp.x.mul(0.045)).sub(wp.z.mul(0.035)).add(warpLo);
  const strata = smoothstep(float(0.15), float(0.85), tslNoise2(vec2(yStrata.mul(0.85), wp.x.sub(wp.z).div(55.0))));
  const rockUv = vec2(wp.x.mul(0.75).add(wp.z.mul(0.66)), wp.y.mul(0.95));
  const crag = tslNoise2(rockUv.div(11.0));
  const vertCrack = tslNoise2(vec2(rockUv.x.div(3.4), rockUv.y.div(14.0).add(crag.mul(2.4))));
  const microF = tslNoise2(rockUv.div(2.2).add(4.1));
  const fissure = smoothstep(float(0.20), float(0.46), vertCrack.mul(0.62).add(microF.mul(0.38)));
  const blot = tslNoise2(vec2(wp.x.sub(wp.z), wp.y.mul(0.4)).div(28.0));
  let rockC = mix(
    vec3(0.085, 0.092, 0.102),
    mix(vec3(0.21, 0.21, 0.215), vec3(0.27, 0.21, 0.16), smoothstep(float(0.42), float(0.82), blot)),
    strata.mul(0.48).add(crag.mul(0.34)).add(microF.mul(0.18)),
  ).mul(float(0.48).add(fissure.mul(0.62))).mul(clamp(lumB.div(0.32), 0.62, 1.05));
  const mossK = smoothstep(float(0.54), float(0.78), smoothN.y.add(crag.sub(0.5).mul(0.22)))
    .mul(smoothstep(float(260.0), float(130.0), wp.y))
    .mul(float(1.0).sub(smoothstep(float(10.0), float(4.0), wp.y)));
  rockC = mix(photoRock(rockC), vec3(0.06, 0.10, 0.045), mossK.mul(0.55));
  col = mix(col, rockC, rockAmt);
  const cliffF = opts.cliffSurf ? cliffGroundLayer(opts.cliffSurf, wp, smoothN, camD, fSand, rockC, false) : null;
  if (cliffF) col = mix(col, cliffF.col, cliffF.k.mul(float(1.0).sub(road)).mul(float(1.0).sub(snowMask)));

  // City streets, concrete sidewalks, curbs & urban parcels/plazas/lawns beyond the track
  const urbanParcelMask = inMask.select(
    float(1.0).sub(clamp(road.add(walk), 0.0, 1.0)).mul(float(1.0).sub(smoothstep(float(280.0), float(1400.0), camD))),
    float(0.0),
  );
  // which of the two a lot is comes from the photo a few levels down: at full sharpness its grain made islands of grass in the paving
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const satSoft = (tslTexture(opts.albedoMap, uv()) as any).bias(float(4)).rgb;
  const softChroma = max(satSoft.r, max(satSoft.g, satSoft.b)).sub(min(satSoft.r, min(satSoft.g, satSoft.b)));
  const softGreen = clamp(satSoft.g.sub(max(satSoft.r, satSoft.b)).mul(6.5), 0.0, 1.0);
  const hardLot = smoothstep(float(0.11), float(0.04), softChroma).mul(float(1.0).sub(softGreen));
  const hgLot = opts.heroGround ? walkSample(wp.xz) : null;
  const lotGrid = fract(wp.xz.div(4.5));
  const lotSeam = float(1.0).sub(smoothstep(float(0.0), float(0.032), min(min(lotGrid.x, float(1.0).sub(lotGrid.x)), min(lotGrid.y, float(1.0).sub(lotGrid.y)))));
  const lotPave = tslTexture(opts.paveMap, wp.xz.div(3.6)).rgb
    .mul(float(0.86).add(tslNoise2(wp.xz.div(16.0)).mul(0.28)))
    .mul(float(1.0).sub(lotSeam.mul(0.22)));
  const parkStripe = sin(wp.x.mul(1.15).add(wp.z.mul(0.35))).mul(0.065).add(1.0);
  const parkGrain = float(0.84).add(tslNoise2(wp.xz.div(1.9)).mul(0.32));
  // a city lot is either lawn or hard ground, never a tint between the two: the photo says which, and the grass breaks up over the last half metre
  const lawnTex = mix(vec3(luminance(grassPbrHi)), grassPbrHi, float(0.78));   // the lit texture ran neon in full sun
  const lawn = lawnTex.mul(vec3(0.78, 0.76, 0.66)).mul(parkStripe).mul(parkGrain).mul(mix(float(0.86), float(1.12), clamp(luminance(satCol).mul(2.2), 0.0, 1.0)));
  // the edge: blades over concrete, a crisp ragged line close by, softened with distance so it cannot shimmer
  const edgeW = min(float(0.03).add(camD.mul(0.0012)), float(0.3));
  const hardK = smoothstep(float(0.5).sub(edgeW), float(0.5).add(edgeW), hardLot.sub(clamp(luminance(grassPbrHi).sub(0.10).mul(1.6), 0.0, 0.3)));
  const urbanCol = mix(lawn, hgLot ? hgLot.col.mul(0.80) : lotPave.mul(0.86), hardK);
  col = mix(col, urbanCol, urbanParcelMask.mul(0.96));

  const slabF = fract(wp.xz.div(1.7));
  const joint = float(1.0).sub(smoothstep(float(0.0), float(0.045), min(min(slabF.x, float(1.0).sub(slabF.x)), min(slabF.y, float(1.0).sub(slabF.y)))));
  const stain = float(0.84).add(tslNoise2(wp.xz.div(9.5)).mul(0.24));
  const HG = opts.heroGround;
  // hero tex: one sidewalk texture (4 x 4 slabs) per 6.8 m so its joints fall on the 1.7 m joint grid; asphalt aggregate at 2 m, its crack layer at 9 m
  const paveUv = wp.xz.div(1.7), asphUv = wp.xz.div(3.2), hgW = hgLot, hgS = HG ? streetSample(wp.xz) : null;
  const paveTile = hgW ? hgW.col.mul(0.91) : tslTexture(opts.paveMap, paveUv).rgb
    .mul(float(0.84).add(tslHash21(floor(wp.xz.div(1.7))).mul(0.20)))
    .mul(stain)
    .mul(float(1.0).sub(joint.mul(0.28).mul(float(1.0).sub(smoothstep(float(25.0), float(85.0), camD)))));
  col = mix(col, paveTile.mul(0.88), walk);

  const kerbCol = vec3(0.46, 0.45, 0.43)
    .mul(float(0.78).add(tslNoise2(wp.xz.div(0.85)).mul(0.34)))
    .mul(float(0.88).add(tslNoise2(wp.xz.div(3.1)).mul(0.20)));
  col = mix(col, kerbCol, kerb);

  const a1 = hgS ? hgS.col : tslTexture(opts.asphaltMap, asphUv).rgb;
  const a2 = hgS ? vec3(0.5, 0.5, 0.5) : tslTexture(opts.asphaltMap, wp.xz.div(12.5).add(0.37)).rgb;
  const cellN = tslHash21(floor(wp.xz.div(6.0)));
  const cellM = tslHash21(floor(wp.xz.div(23.0)));
  const asph = mix(a1, a1.mul(float(0.55).add(a2.mul(0.9))), 0.55)
    .mul(float(0.86).add(cellN.mul(0.18)))
    .mul(float(0.88).add(cellM.mul(0.18)))
    .mul(float(1.0).sub(smoothstep(float(0.78), float(0.98), cellN).mul(smoothstep(float(0.3), float(0.9), a2.r)).mul(0.22)));
  col = mix(col, asph.mul(1.12), road);

  // Localized road puddles (0.05 roughness so unifiedPost SSR mirrors skyscrapers & streetlights!)
  const pudMacro = tslNoise2(wp.xz.div(14.5)).mul(0.65).add(tslNoise2(wp.xz.div(5.2).add(7.3)).mul(0.35));
  // (12-17: the physics' puddles, as on the lean path and the race ribbon; the 14.5 m noise above stays for the old look only)
  const gPud = (APEX_ASPHALT_OLD ? smoothstep(float(0.54), float(0.70), pudMacro).mul(uPool)
    : smoothstep(float(0.25), float(0.65), tslPuddle(wp.xz, uPool, micro.sub(0.5).mul(0.06))))
    .mul(road).mul(float(1.0).sub(smoothstep(float(600.0), float(1400.0), camD)));
  const gWet = uWet.mul(max(road, walk.mul(0.7)));
  col = col.mul(float(1.0).sub(gWet.mul(0.26))).mul(float(1.0).sub(gPud.mul(0.30))).mul(float(1.0).sub(uWet.mul(0.14)));

  const rockR = mix(float(0.94), float(0.56), fissure.mul(float(0.35).add(blot.mul(0.65)))).mul(float(1.0).sub(uWet.mul(0.52)));
  let rough = mix(float(0.94), rockR, rockAmt);
  if (cliffF) rough = mix(rough, cliffF.rough, cliffF.k);
  rough = mix(rough, float(0.45), snowMask);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let heroNW: any = null;
  if (hgW && hgS) {
    // hero tex: roughness from the maps (asphalt 0.72-0.95, concrete 0.8-0.95) and a world-frame normal on streets and sidewalks (flat ground: u = x, v = z)
    rough = mix(rough, hgW.rough, walk);
    rough = mix(rough, hgS.rough, road);
    const tn: any = mix(hgW.n.mul(walk), hgS.n, road);
    // only streets and sidewalks, only near (the maps alias far away); everywhere else the geometry normal, untouched
    const k = clamp(road.add(walk), 0.0, 1.0).mul(float(1.0).sub(smoothstep(float(60.0), float(220.0), camD)));
    const nG = normalWorldGeometry;
    const nW = normalize(nG.add(vec3(tn.x, float(0.0), tn.y).mul(k)));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(nW, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
    heroNW = nW;
  } else {
    rough = mix(rough, float(0.84), road);
  }
  if (cliffF) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const baseN: any = heroNW ?? normalWorldGeometry, cliffNW: any = normalize(baseN.add(cliffF.pert.mul(float(1.0).sub(road))));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(cliffNW, 0.0)).xyz);   // world -> view (transformDirection(cameraViewMatrix) goes view -> world: the normal turned with the camera)
  }
  if (APEX_ASPHALT_OLD) rough = mix(rough, float(0.42), gWet);
  else {
    // dry -> damp -> a film in the low spots first, as on the lean path (the hero normal, when on, still breaks it up near)
    const gFilm = smoothstep(float(0.35), float(0.95), gWet), gT = float(1.0).sub(gFilm.mul(1.15));
    const gCover = smoothstep(gT.sub(0.18), gT.add(0.18), macro.mul(0.5).add(float(1.0).sub(micro).mul(0.5))).mul(smoothstep(float(0.0), float(0.15), gFilm));
    rough = rough.mul(float(1.0).sub(smoothstep(float(0.0), float(0.4), gWet).mul(0.12)));
    rough = mix(rough, float(0.24).add(micro.mul(0.14)).add(smoothstep(float(80.0), float(500.0), camD).mul(0.14)), gCover);
  }
  rough = mix(rough, float(0.05), gPud);

  const edgeFade = mix(
    float(1.0),
    smoothstep(float(0.0), float(1300.0), min(uEdge.x.sub(abs(wp.x.sub(uTerrO.x))), uEdge.y.sub(abs(wp.z.sub(uTerrO.y))))),
    uMapFade,
  );
  // Blend outer region rim smoothly into mapBackdrop navy (#08111c) in Map Overview so terrain stays 100% opaque (zero depth/sorting artifacts!)
  // Overview: use land cover and actual grade. Keep crags on steep terrain.
    const grade = smoothstep(float(0.035),float(0.24),slopeRaw);
    const atlas = mix(mix(biomeBase, satCol, 0.32), col, max(grade,road));
    col = mix(col,atlas,uMapFade);
    col = mix(vec3(0.031, 0.067, 0.110), col, edgeFade);

  // Keep classMap reference ready for future biome-array extension
  void opts.classMap; void uTerr; void modelWorldMatrix; void positionView;

  mat.colorNode = col;
  mat.roughnessNode = clamp(rough, 0.04, 0.98);
  mat.metalnessNode = mix(float(0.0), float(0.06), gPud);
  mat.opacityNode = keepTrench;
  if (opts.shared) {
    mat.emissiveNode = apexHeadlightSpotTsl(opts.shared, col);
  }

    // the terrain is at WebGPU's 16-texture limit: the per-place radiance texture pushed it over and the ground drew white (teaser bisect 12-21)
  if (opts.gi) {
    enhanceMaterialWithPlaykitGi(mat, opts.gi, { detailStrength: 0.14, detailTiling: 6.5, giBounceStrength: 0.18, localRadiance: false });
  }

  return {
    material: mat,
    uniforms: { uWet, uPool, uMapFade },
    setMaskTexture: (tex: THREE.Texture) => {
      maskTexNode.value = tex;
    },
  };
}
