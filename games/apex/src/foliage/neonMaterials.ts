// games/apex/src/foliage/neonMaterials.ts
//
// ?neonfoliage=1 only. Instanced bark + spray materials for the Neon hero variants as EzTreeField draws them: unit-height
// geometry (heroTrees.unpackHero(..., neon=true)) scaled per instance to the planted height, with EzTreeField's shared
// IGN hand-over fade (uFadeStart/uFadeEnd measured from the player camera) and per-instance tint.
//
// Ports adapter.ts createFoliageBarkMaterial / createFoliageLeafMaterial (built for one un-instanced tree at native size)
// to that contract:
//   WebGL2  MeshStandardMaterial + onBeforeCompile (the adapter's GLSL, plus instancing + fade)
//   WebGPU  MeshStandardNodeMaterial built from createFoliageTslSpec: the same attributes (aCrownAo, aLeafThick, aPivot,
//           aWind), pivot wind, baked crown AO, thickness-weighted backlit SSS, rain wetness, alpha cutoff — lit by the
//           scene lights and Playkit GI like every other Apex node material.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  float,
  fract,
  length,
  max,
  min,
  mix,
  normalGeometry,
  normalViewGeometry,
  normalWorld,
  normalize,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { createFoliageTslSpec } from './adapter';
import type { FoliageVariantManifest } from './types';

// Static URLs so Vite fingerprints and emits every texture the Neon variants reference.
const TEXTURES: Record<string, URL> = {
  'textures/conifer_bark_col.png': new URL('./generated/textures/conifer_bark_col.png', import.meta.url),
  'textures/conifer_bark_nrm.png': new URL('./generated/textures/conifer_bark_nrm.png', import.meta.url),
  'textures/conifer_bark_rgh.png': new URL('./generated/textures/conifer_bark_rgh.png', import.meta.url),
  'textures/conifer_spray_col.png': new URL('./generated/textures/conifer_spray_col.png', import.meta.url),
  'textures/conifer_spray_nrm.png': new URL('./generated/textures/conifer_spray_nrm.png', import.meta.url),
  'textures/conifer_spray_rgh.png': new URL('./generated/textures/conifer_spray_rgh.png', import.meta.url),
  'textures/conifer_spray_thick.png': new URL('./generated/textures/conifer_spray_thick.png', import.meta.url),
  'textures/deciduous_bark_col.png': new URL('./generated/textures/deciduous_bark_col.png', import.meta.url),
  'textures/deciduous_bark_nrm.png': new URL('./generated/textures/deciduous_bark_nrm.png', import.meta.url),
  'textures/deciduous_bark_rgh.png': new URL('./generated/textures/deciduous_bark_rgh.png', import.meta.url),
  'textures/deciduous_spray_col.png': new URL('./generated/textures/deciduous_spray_col.png', import.meta.url),
  'textures/deciduous_spray_nrm.png': new URL('./generated/textures/deciduous_spray_nrm.png', import.meta.url),
  'textures/deciduous_spray_rgh.png': new URL('./generated/textures/deciduous_spray_rgh.png', import.meta.url),
  'textures/deciduous_spray_thick.png': new URL('./generated/textures/deciduous_spray_thick.png', import.meta.url),
};

const texCache = new Map<string, THREE.Texture>();
/** One shared texture per file (both variants of a species share bark + spray sets). Missing files keep a blank texture. */
export function neonTexture(rel: string, srgb: boolean, repeat: boolean): THREE.Texture {
  const key = rel + (srgb ? ':s' : ':l') + (repeat ? ':r' : ':c');
  let t = texCache.get(key);
  if (t) return t;
  const url = Object.hasOwn(TEXTURES, rel) ? TEXTURES[rel] : undefined;
  if (url && typeof Image !== 'undefined' && typeof document !== 'undefined') {
    t = new THREE.TextureLoader().load(url.href, undefined, undefined, () => console.warn('[Apex] Neon foliage texture unavailable', rel));
  } else {
    t = new THREE.Texture();
  }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

/** EzTreeField's shared uniforms for the WebGL path (same objects its ez-tree materials use). */
export interface NeonFadeUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uCam: { value: THREE.Vector3 };
  uFadeStart: { value: number };
  uFadeEnd: { value: number };
}

/** WebGPU path: EzTreeField's TSL uniforms + the region's foliage uniforms (uCam, uWet, uSunDir, uSunCol) and Playkit GI. */
export interface NeonNodeUniforms {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  uTime: any; uWind: any; uFadeStart: any; uFadeEnd: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fU: { uCam: any; uWet: any; uSunDir: any; uSunCol: any };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gi?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  enhanceGi?: (mat: any, gi: any, opts: { detailStrength: number; giBounceStrength: number }) => unknown;
}

export interface NeonHeroMaterials { bark: THREE.Material; leaf: THREE.Material }

// ---------------------------------------------------------------------------------------------------------------------
// WebGL2
// ---------------------------------------------------------------------------------------------------------------------

/** Neon's pivot wind (adapter.makeWindVertexPatch) for unit-height instanced geometry: computed in native metres, applied in unit space. */
const GLSL_HEAD = `
attribute float aCrownAo; attribute float aLeafThick; attribute vec3 aPivot; attribute vec4 aWind;
uniform float uTime, uWind, uFadeStart, uFadeEnd, uNeonH;
uniform vec3 uCam;
varying float vCrownAo; varying float vLeafThick; varying float vTreeFade; varying vec2 vLeafUv;`;
const GLSL_WIND = `
vCrownAo = aCrownAo; vLeafThick = aLeafThick; vLeafUv = uv; vTreeFade = 1.0;
#ifdef USE_INSTANCING
  vec3 nRoot = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
  vTreeFade = smoothstep(uFadeEnd, uFadeStart, distance(uCam.xz, nRoot.xz));
  float nSc = max(0.01, length(instanceMatrix[1].xyz));
  float nTreePh = fract(sin(dot(nRoot.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
#else
  float nSc = uNeonH; float nTreePh = 0.0;
#endif
{
  vec3 nP = transformed * uNeonH;
  vec3 nRel = (transformed - aPivot) * uNeonH;
  float nPh = aWind.z + nTreePh;
  float gust = sin(uTime * 1.15 + nPh * 0.65) * 0.65 + sin(uTime * 0.48 + nPh * 1.3) * 0.35;
  float branchSway = sin(uTime * 2.15 + nPh * 1.7 + nP.y * 0.14);
  float leafFlutter = sin(uTime * 5.8 + nP.x * 2.3 + nP.z * 2.7 + nPh);
  float trunkAmp = uWind * 0.42 * aWind.x;
  vec3 nD = vec3(gust * trunkAmp, 0.0, gust * trunkAmp * 0.58);
  float limbAmp = uWind * 0.085 * min(2.2, aWind.y * 0.7 + aWind.w * 0.55);
  nD.x += branchSway * limbAmp + nRel.y * branchSway * 0.012 * uWind * min(1.5, aWind.w);
  nD.z += cos(uTime * 1.85 + nPh * 1.2) * limbAmp * 0.75;
  nD += objectNormal * (leafFlutter * uWind * 0.065 * aLeafThick);
  transformed += nD / nSc;
}`;
const GLSL_DITHER = `#include <clipping_planes_fragment>
if (vTreeFade <= 0.005) discard;
if (vTreeFade < 0.995) {
  float treeIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (treeIgn > vTreeFade) discard;
}`;

function webglMaterials(variant: FoliageVariantManifest, u: NeonFadeUniforms): NeonHeroMaterials {
  const spec = createFoliageTslSpec(variant);
  const bt = variant.textures.bark, lt = variant.textures.leaves;
  const uNeonH = { value: variant.bounds.heightM };
  const bark = new THREE.MeshStandardMaterial({
    map: neonTexture(bt.albedo, true, true),
    normalMap: neonTexture(bt.normal, false, true),
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: neonTexture(bt.roughness, false, true),
    roughness: 0.92,
    metalness: 0,
  });
  bark.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: u.uTime, uWind: u.uWind, uCam: u.uCam, uFadeStart: u.uFadeStart, uFadeEnd: u.uFadeEnd, uNeonH });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + GLSL_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + GLSL_WIND);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCrownAo; varying float vTreeFade;')
      .replace('#include <clipping_planes_fragment>', GLSL_DITHER)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Neon bark: root collar + inner-canopy contact AO
        diffuseColor.rgb *= max(0.3, vCrownAo);`);
  };
  bark.customProgramCacheKey = () => 'apex-neon-ez-bark-v1';

  const thick: any = lt.thickness ? neonTexture(lt.thickness, false, false) : null;
  const leaf = new THREE.MeshStandardMaterial({
    map: neonTexture(lt.albedo, true, false),
    normalMap: neonTexture(lt.normal, false, false),
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: neonTexture(lt.roughness, false, false),
    roughness: 1.0,
    metalness: 0,
    envMapIntensity: 0.55,
    alphaTest: spec.alphaTest,
    side: THREE.DoubleSide,
  });
  leaf.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uTime: u.uTime, uWind: u.uWind, uCam: u.uCam, uFadeStart: u.uFadeStart, uFadeEnd: u.uFadeEnd, uNeonH,
      uThickMap: { value: thick }, uHasThick: { value: thick ? 1 : 0 },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + GLSL_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + GLSL_WIND);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHasThick; uniform sampler2D uThickMap;\nvarying float vCrownAo; varying float vLeafThick; varying float vTreeFade; varying vec2 vLeafUv;')
      .replace('#include <clipping_planes_fragment>', GLSL_DITHER)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // smoothed outward crown normal on back faces seen through branch gaps (never flip black)
        #ifdef DOUBLE_SIDED
        normal *= faceDirection;
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // deep canopy-interior AO without crushing shade to black
        diffuseColor.rgb *= mix(0.36, 1.0, smoothstep(0.18, 0.96, vCrownAo));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = max(0.62, roughnessFactor);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // dry leaves: no plastic grazing glints on double-sided cards
        reflectedLight.directSpecular *= 0.20;
        reflectedLight.indirectDiffuse *= mix(0.45, 1.0, vCrownAo);
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 lDir = directionalLights[0].direction;
          float backSun = pow(clamp(dot(normalize(vViewPosition), -lDir), 0.0, 1.0), 3.2);
          float texThick = uHasThick > 0.5 ? texture2D(uThickMap, vLeafUv).r : 0.65;
          float thin = clamp(vLeafThick * texThick, 0.0, 1.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.18, 1.32, 0.48) * directionalLights[0].color * backSun * thin * 0.18;
        }
        #endif`);
  };
  leaf.customProgramCacheKey = () => 'apex-neon-ez-leaf-v1';
  return { bark, leaf };
}

// ---------------------------------------------------------------------------------------------------------------------
// WebGPU / TSL
// ---------------------------------------------------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
function nodeMaterials(variant: FoliageVariantManifest, u: NeonNodeUniforms): NeonHeroMaterials {
  const spec = createFoliageTslSpec(variant);
  const bt = variant.textures.bark, lt = variant.textures.leaves;
  const H = float(variant.bounds.heightM);

  // Neon pivot wind. positionLocal is already instanced (world metres) when positionNode runs, so the displacement —
  // authored in metres — is added there directly; positionGeometry is the unit-height tree. Gust phase travels through
  // world space so neighbouring trees never sway in lockstep.
  // (TSL node typings are loose in this three/@types pairing; typed `any` like worldTsl.ts)
  const aCrownAo: any = attribute('aCrownAo', 'float');
  const aLeafThick: any = attribute('aLeafThick', 'float');
  const aPivot: any = attribute('aPivot', 'vec3');
  const aWind: any = attribute('aWind', 'vec4');
  const pLocal: any = positionLocal;
  const pG: any = positionGeometry.mul(H);
  const rel: any = positionGeometry.sub(aPivot).mul(H);
  const ph: any = aWind.z.add(dot(pLocal.xz, vec2(0.045, 0.032)));
  const t: any = u.uTime, w: any = u.uWind;
  const gust: any = sin(t.mul(1.15).add(ph.mul(0.65))).mul(0.65).add(sin(t.mul(0.48).add(ph.mul(1.3))).mul(0.35));
  const branchSway: any = sin(t.mul(2.15).add(ph.mul(1.7)).add(pG.y.mul(0.14)));
  const flutter: any = sin(t.mul(5.8).add(pG.x.mul(2.3)).add(pG.z.mul(2.7)).add(ph));
  const trunkAmp: any = w.mul(0.42).mul(aWind.x);
  const limbAmp: any = w.mul(0.085).mul(min(float(2.2), aWind.y.mul(0.7).add(aWind.w.mul(0.55))));
  const dx: any = gust.mul(trunkAmp).add(branchSway.mul(limbAmp)).add(rel.y.mul(branchSway).mul(0.012).mul(w).mul(min(float(1.5), aWind.w)));
  const dz: any = gust.mul(trunkAmp).mul(0.58).add(cos(t.mul(1.85).add(ph.mul(1.2))).mul(limbAmp).mul(0.75));
  const flut: any = normalGeometry.mul(flutter.mul(w).mul(0.065).mul(aLeafThick));
  const windPos = pLocal.add(vec3(dx, float(0), dz)).add(flut);

  // EzTreeField hand-over: measured from the PLAYER camera (fU.uCam), so shadow passes keep near trees solid.
  const treeFade: any = smoothstep(u.uFadeEnd, u.uFadeStart, length((positionWorld as any).xz.sub(u.fU.uCam.xz)));
  const ign: any = fract(float(52.9829189).mul(fract(dot((screenCoordinate as any).xy, vec2(0.06711056, 0.00583715)))));
  const keep = treeFade.greaterThan(0.995).select(float(1), ign.lessThanEqual(treeFade).select(float(1), float(0))).mul(step(float(0.005), treeFade));

  const wet: any = u.fU.uWet;
  const sunDirW: any = u.fU.uSunDir;
  const dayK = clamp(sunDirW.y.mul(4.5), 0.0, 1.0);

  // ---- bark
  const bark = new MeshStandardNodeMaterial({
    normalMap: neonTexture(bt.normal, false, true),
    roughness: 0.92,
    metalness: 0,
    alphaTest: 0.5,
  });
  bark.normalScale.set(1.15, 1.15);
  bark.positionNode = windPos;
  const bCol: any = texture(neonTexture(bt.albedo, true, true), uv());
  // rainwater saturation darkening + baked contact AO
  bark.colorNode = bCol.rgb.mul(max(float(0.3), aCrownAo)).mul(mix(float(1), float(0.56), wet));
  const bR: any = texture(neonTexture(bt.roughness, false, true), uv()).r;
  bark.roughnessNode = mix(bR, max(float(0.28), bR.mul(0.42)), wet);
  bark.opacityNode = keep;

  // ---- spray / needles
  const lCol: any = texture(neonTexture(lt.albedo, true, false), uv());
  const leaf = new MeshStandardNodeMaterial({
    roughness: 1.0,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: spec.alphaTest,
    alphaToCoverage: true,
  });
  leaf.positionNode = windPos;
  // Smoothed outward crown normal on both faces (never flipped black on back faces), leaning slightly to the sky.
  const upV = cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  leaf.normalNode = normalize(normalViewGeometry.add(upV.mul(0.18)));
  const ao = mix(float(0.36), float(1), smoothstep(float(0.18), float(0.96), aCrownAo));
  const albedo = lCol.rgb.mul(ao).mul(mix(float(1), float(0.8), wet));
  leaf.colorNode = albedo;
  leaf.aoNode = mix(float(0.45), float(1), aCrownAo);
  const lR: any = texture(neonTexture(lt.roughness, false, false), uv()).r;
  const lRough = max(float(0.62), lR);
  leaf.roughnessNode = mix(lRough, max(float(0.36), lRough.mul(0.58)), wet);
  // thickness-weighted backlit SSS when the sun shines through thin outer sprays (Neon: 0.34 * (1 - 0.65 wet))
  const thick: any = lt.thickness ? texture(neonTexture(lt.thickness, false, false), uv()).r : float(0.65);
  const thin = clamp(aLeafThick.mul(thick), 0.0, 1.0);
  const viewW = normalize(cameraPosition.sub(positionWorld));
  const backSun = pow(clamp(dot(viewW, sunDirW.negate().add(normalWorld.mul(0.2))), 0.0, 1.0), float(3.2));
  const sss = albedo.mul(vec3(1.18, 1.32, 0.48)).mul(u.fU.uSunCol)
    .mul(backSun.mul(thin).mul(0.2).mul(float(1).sub(wet.mul(0.65)))).mul(dayK);
  leaf.emissiveNode = clamp(sss, vec3(0, 0, 0), vec3(0.4, 0.4, 0.4));
  leaf.opacityNode = lCol.a.mul(keep);

  if (u.gi && u.enhanceGi) {
    u.enhanceGi(bark, u.gi, { detailStrength: 0, giBounceStrength: 0.06 });
    u.enhanceGi(leaf, u.gi, { detailStrength: 0, giBounceStrength: 0.025 });
  }
  return { bark: bark as unknown as THREE.Material, leaf: leaf as unknown as THREE.Material };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Neon bark + spray materials for one variant: node materials when `node` is given (WebGPU), GLSL-patched otherwise. */
export function createNeonHeroMaterials(variant: FoliageVariantManifest, webgl: NeonFadeUniforms, node?: NeonNodeUniforms): NeonHeroMaterials {
  return node ? nodeMaterials(variant, node) : webglMaterials(variant, webgl);
}
