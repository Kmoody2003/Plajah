// games/apex/src/foliage/adapter.ts
//
// Switchable runtime adapter for Neon foliage assets (version 1).
// Integrators wire this into region.ts / ezforest.ts behind a feature flag —
// leaving the existing fallback untouched when disabled.
//
// Features:
//   - Zero-copy BufferGeometry unpacking from versioned .bin + FoliageManifest.
//   - WebGL2 PBR shaders (MeshStandardMaterial + onBeforeCompile) with:
//       * Baked canopy-core AO (deep dark interior foliage).
//       * Per-vertex leaf thickness + sun-direction backlit SSS translucency.
//       * Hierarchical pivot-based wind sway (trunk -> limb -> fluttering tips).
//       * Rain wetness darkening + glossy cuticle roughness shift.
//   - Relightable 8x8 hemi-octahedral impostor material (LOD3, 2 tris per tree).
//   - Distance-based LOD selection with hysteresis deadband.
//   - Declarative WebGPU/TSL material spec descriptor (`createFoliageTslSpec`).

import * as THREE from 'three';
import {
  FOLIAGE_VERSION,
  type FoliageImpostorManifest,
  type FoliageLodManifest,
  type FoliageManifest,
  type FoliageMeshBufferRange,
  type FoliageVariantManifest,
  type FoliageWeatherState,
} from './types';

export interface FoliageRuntimeHandle {
  readonly group: THREE.Group;
  readonly variant: FoliageVariantManifest;
  readonly lodObjects: readonly THREE.Object3D[];
  readonly barkMaterial: THREE.MeshStandardMaterial;
  readonly leafMaterial: THREE.MeshStandardMaterial;
  readonly impostorMaterial?: THREE.ShaderMaterial;
  readonly activeLod: () => 0 | 1 | 2 | 3;
  readonly setForcedLod: (lod: 0 | 1 | 2 | 3 | null) => void;
  readonly setWeather: (weather: FoliageWeatherState) => void;
  readonly update: (timeSec: number, cameraPos: THREE.Vector3, treeWorldPos?: THREE.Vector3) => 0 | 1 | 2 | 3;
  readonly dispose: () => void;
}

export interface FoliageLodHysteresisState {
  currentLod: 0 | 1 | 2 | 3;
}

/** Shared weather preset for clear dry golden-afternoon sunlight. */
export const SUN_WEATHER_PRESET: FoliageWeatherState = {
  wetness: 0.0,
  windStrength: 0.35,
  sunDirection: [-0.52, 0.56, 0.64],
  sunColor: [2.65, 2.32, 1.88],
  skyColor: [0.58, 0.78, 1.08],
  groundColor: [0.22, 0.26, 0.16],
  fogColor: [0.64, 0.74, 0.88],
  fogDensity: 0.0014,
};

/** Shared weather preset for wet rainy overcast forest (matching wet race reference). */
export const RAIN_WEATHER_PRESET: FoliageWeatherState = {
  wetness: 1.0,
  windStrength: 0.95,
  sunDirection: [-0.30, 0.78, 0.55],
  sunColor: [1.15, 1.28, 1.44],
  skyColor: [0.58, 0.68, 0.80],
  groundColor: [0.22, 0.26, 0.24],
  fogColor: [0.46, 0.52, 0.58],
  fogDensity: 0.0052,
};

/** Validate manifest version and basic world conventions before loading. */
export function validateFoliageManifest(manifest: FoliageManifest): void {
  if (manifest.version !== FOLIAGE_VERSION) {
    throw new Error(`Unsupported foliage manifest version: ${String((manifest as { version?: unknown }).version)}`);
  }
  if (manifest.units !== 'meters' || manifest.upAxis !== 'Y' || manifest.colorSpace !== 'linear-srgb') {
    throw new Error('Foliage manifest must use meters, Y-up, linear-srgb conventions');
  }
}

/**
 * Unpack one mesh buffer range (`bark` or `leaves`) from the variant's binary blob
 * into a ready-to-render `THREE.BufferGeometry` carrying AO, thickness, pivot, and wind.
 */
export function decodeFoliageGeometry(
  bin: ArrayBuffer,
  range: FoliageMeshBufferRange,
): THREE.BufferGeometry {
  const base = range.byteOffset;
  const v = range.vertexCount;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, base + range.posOffset, v * 3).slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, base + range.nrmOffset, v * 3).slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, base + range.uvOffset, v * 2).slice(), 2));
  g.setAttribute('aCrownAo', new THREE.BufferAttribute(new Float32Array(bin, base + range.aoOffset, v).slice(), 1));
  g.setAttribute('aLeafThick', new THREE.BufferAttribute(new Float32Array(bin, base + range.thickOffset, v).slice(), 1));
  g.setAttribute('aPivot', new THREE.BufferAttribute(new Float32Array(bin, base + range.pivotOffset, v * 3).slice(), 3));
  g.setAttribute('aWind', new THREE.BufferAttribute(new Float32Array(bin, base + range.windOffset, v * 4).slice(), 4));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, base + range.idxOffset, range.indexCount).slice(), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * Hysteresis-stabilized distance LOD selector matching manifest distance bands.
 * Default band deadband = 10% prevents popping/thrashing at LOD transitions.
 */
export function selectFoliageLod(
  distanceM: number,
  variant: FoliageVariantManifest,
  state?: FoliageLodHysteresisState,
  hysteresisFrac = 0.1,
): 0 | 1 | 2 | 3 {
  const hasImp = Boolean(variant.impostor);
  const d01 = variant.lods[0].maxDistanceM;
  const d12 = variant.lods[1].maxDistanceM;
  const d23 = variant.lods[2].maxDistanceM;

  if (!state) {
    if (distanceM < d01) return 0;
    if (distanceM < d12) return 1;
    if (!hasImp || distanceM < d23) return 2;
    return 3;
  }

  let cur = state.currentLod;
  const up = 1 + Math.max(0, hysteresisFrac);
  const down = 1 - Math.max(0, hysteresisFrac);
  if (cur === 0 && distanceM > d01 * up) cur = 1;
  if (cur === 1) {
    if (distanceM < d01 * down) cur = 0;
    else if (distanceM > d12 * up) cur = 2;
  }
  if (cur === 2) {
    if (distanceM < d12 * down) cur = 1;
    else if (hasImp && distanceM > d23 * up) cur = 3;
  }
  if (cur === 3) {
    if (!hasImp || distanceM < d23 * down) cur = 2;
  }
  state.currentLod = cur;
  return cur;
}

export interface FoliageSharedUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uWet: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
}

function makeWindVertexPatch(): string {
  return `
    vec3 wPos = transformed;
    float wTrunk = aWind.x;
    float wFlex = aWind.y;
    float wPhase = aWind.z;
    float wOwn = aWind.w;
    float gust = sin(uTime * 1.15 + wPhase * 0.65) * 0.65 + sin(uTime * 0.48 + wPhase * 1.3) * 0.35;
    float branchSway = sin(uTime * 2.15 + wPhase * 1.7 + wPos.y * 0.14);
    float leafFlutter = sin(uTime * 5.8 + wPos.x * 2.3 + wPos.z * 2.7 + wPhase);
    vec3 rel = wPos - aPivot;
    float trunkAmp = uWind * 0.42 * wTrunk;
    wPos.x += gust * trunkAmp;
    wPos.z += gust * trunkAmp * 0.58;
    float limbAmp = uWind * 0.085 * min(2.2, wFlex * 0.7 + wOwn * 0.55);
    wPos.x += branchSway * limbAmp + rel.y * branchSway * 0.012 * uWind * min(1.5, wOwn);
    wPos.z += cos(uTime * 1.85 + wPhase * 1.2) * limbAmp * 0.75;
    wPos += normal * (leafFlutter * uWind * 0.065 * aLeafThick);
    transformed = wPos;
  `;
}

/** Create PBR bark material with rain darkening, damp specular sheen, contact AO, and pivot wind. */
export function createFoliageBarkMaterial(
  textures: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture },
  shared: FoliageSharedUniforms,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: textures.map,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.uniforms.uWind = shared.uWind;
    sh.uniforms.uWet = shared.uWet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCrownAo; attribute float aLeafThick; attribute vec3 aPivot; attribute vec4 aWind;\nuniform float uTime, uWind;\nvarying float vCrownAo;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCrownAo = aCrownAo;\n${makeWindVertexPatch()}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet;\nvarying float vCrownAo;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Darken root collar & inner-canopy bark + rainwater saturation darkening
        diffuseColor.rgb *= vCrownAo * mix(1.0, 0.56, uWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Wet bark sheen drops roughness sharply along rainwater streaks
        roughnessFactor = mix(roughnessFactor, max(0.28, roughnessFactor * 0.42), uWet);`);
  };
  mat.customProgramCacheKey = () => 'apex-neon-bark-v1';
  return mat;
}

/** Create PBR leaf/needle spray material with baked interior AO, leaf-thickness backlit SSS, wind, and rain sheen. */
export function createFoliageLeafMaterial(
  textures: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; thicknessMap?: THREE.Texture },
  shared: FoliageSharedUniforms,
  alphaTest = 0.38,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: textures.map,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: textures.roughnessMap,
    // Keep dry leaves velvety/waxy (eliminates grazing GGX fireflies on DoubleSide cards).
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.55,
    alphaTest,
    transparent: false,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime;
    sh.uniforms.uWind = shared.uWind;
    sh.uniforms.uWet = shared.uWet;
    sh.uniforms.uSunDir = shared.uSunDir;
    sh.uniforms.uSunColor = shared.uSunColor;
    sh.uniforms.uThickMap = { value: textures.thicknessMap ?? null };
    sh.uniforms.uHasThickMap = { value: textures.thicknessMap ? 1.0 : 0.0 };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCrownAo; attribute float aLeafThick; attribute vec3 aPivot; attribute vec4 aWind;\nuniform float uTime, uWind;\nvarying float vCrownAo; varying float vLeafThick; varying vec3 vWorldPos; varying vec2 vLeafUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCrownAo = aCrownAo; vLeafThick = aLeafThick; vLeafUv = uv;\n${makeWindVertexPatch()}\nvec4 wP4 = modelMatrix * vec4(transformed, 1.0);\nvWorldPos = wP4.xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet, uHasThickMap;\nuniform sampler2D uThickMap;\nuniform vec3 uSunDir;\nuniform vec3 uSunColor;\nvarying float vCrownAo; varying float vLeafThick; varying vec3 vWorldPos; varying vec2 vLeafUv;')
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        // Keep smoothed outward crown normal on backfaces seen through branch gaps (never flip black)
        #ifdef DOUBLE_SIDED
        normal *= faceDirection;
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Deep dramatic canopy interior AO (matches wet race reference contrast) without crushing shade black
        float aoShade = mix(0.36, 1.0, smoothstep(0.18, 0.96, vCrownAo));
        diffuseColor.rgb *= aoShade * mix(1.0, 0.80, uWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Dry leaves stay velvety/waxy (0.62..0.88); rain slicks the cuticle for smooth glints (0.36..0.52)
        roughnessFactor = max(0.62, roughnessFactor);
        roughnessFactor = mix(roughnessFactor, max(0.36, roughnessFactor * 0.58), uWet);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Dampen grazing plastic specular glints on DoubleSide cards in dry sun while keeping wet rain sheen
        reflectedLight.directSpecular *= mix(0.20, 0.68, uWet);
        // Thickness-weighted backlit subsurface scattering when viewing sun through thin outer leaves
        vec3 vDir = normalize(cameraPosition - vWorldPos);
        float texThick = uHasThickMap > 0.5 ? texture2D(uThickMap, vLeafUv).r : 0.65;
        float thinness = clamp(vLeafThick * texThick, 0.0, 1.0);
        float backSun = pow(clamp(dot(vDir, -normalize(uSunDir)), 0.0, 1.0), 3.2);
        vec3 sssTint = diffuseColor.rgb * vec3(1.18, 1.32, 0.48);
        reflectedLight.directDiffuse += sssTint * uSunColor * backSun * thinness * (0.34 * (1.0 - 0.65 * uWet));`);
  };
  mat.customProgramCacheKey = () => 'apex-neon-leaf-v1';
  return mat;
}

/**
 * Create WebGL2 relightable 8x8 hemi-octahedral impostor material (LOD3, 2 tris per tree).
 * Matches `services/vegetation/lod/impostor.ts` hemi-octahedral mapping and works
 * seamlessly in standard WebGL2 scenes without requiring WebGPU node compilation.
 */
export function createFoliageImpostorMaterialWebGL(
  meta: FoliageImpostorManifest,
  albedoMap: THREE.Texture,
  normalMap: THREE.Texture,
  shared: FoliageSharedUniforms,
  skyColor: THREE.Color,
  groundColor: THREE.Color,
  alphaTest = 0.36,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAlbedo: { value: albedoMap },
      uNormal: { value: normalMap },
      uFrames: { value: meta.frames },
      uRadius: { value: meta.radius },
      uCenterY: { value: meta.centerY },
      uAlphaTest: { value: alphaTest },
      uTime: shared.uTime,
      uWind: shared.uWind,
      uWet: shared.uWet,
      uSunDir: shared.uSunDir,
      uSunColor: shared.uSunColor,
      uSkyColor: { value: skyColor.clone() },
      uGroundColor: { value: groundColor.clone() },
    },
    vertexShader: /* glsl */ `
      uniform float uRadius, uCenterY, uTime, uWind;
      varying vec2 vLocalUv;
      varying vec3 vViewDirW;
      void main() {
        vLocalUv = uv;
        vec3 treeOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 center = treeOrigin + vec3(0.0, uCenterY, 0.0);
        vec3 toCam = normalize(cameraPosition - center);
        vViewDirW = toCam;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        if (length(right) < 1e-4) right = vec3(1.0, 0.0, 0.0);
        vec3 up = cross(toCam, right);
        float sway = sin(uTime * 1.1 + treeOrigin.x * 0.07 + treeOrigin.z * 0.05) * uWind * 0.24 * uv.y * uv.y;
        vec3 worldPos = center + right * (position.x * uRadius * 2.0 + sway) + up * (position.y * uRadius * 2.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAlbedo, uNormal;
      uniform float uFrames, uAlphaTest, uWet;
      uniform vec3 uSunDir, uSunColor, uSkyColor, uGroundColor;
      varying vec2 vLocalUv;
      varying vec3 vViewDirW;

      vec2 hemiOctEncode(vec3 d) {
        float y = max(0.0, d.y);
        float s = max(1e-4, abs(d.x) + y + abs(d.z));
        float px = d.x / s;
        float pz = d.z / s;
        return vec2((px + pz) * 0.5 + 0.5, (px - pz) * 0.5 + 0.5);
      }

      void main() {
        vec2 oct = hemiOctEncode(normalize(vViewDirW));
        vec2 cell = clamp(floor(oct * (uFrames - 1.0) + 0.5), vec2(0.0), vec2(uFrames - 1.0));
        // Keep a tiny inward pad so bilinear filtering never samples neighboring atlas cells.
        vec2 innerUv = clamp(vLocalUv, vec2(0.004), vec2(0.996));
        vec2 atlasUv = (cell + innerUv) / uFrames;
        vec4 col = texture2D(uAlbedo, atlasUv);
        if (col.a < uAlphaTest) discard;
        vec3 nL = normalize(texture2D(uNormal, atlasUv).rgb * 2.0 - 1.0);
        vec3 sunDir = normalize(uSunDir);
        // Physically normalized Lambertian diffuse (1/PI) matches MeshStandardMaterial brightness closely!
        float ndl = clamp(dot(nL, sunDir), 0.0, 1.0);
        float wrapNdl = clamp((dot(nL, sunDir) + 0.25) / 1.25, 0.0, 1.0);
        float hemi = clamp(nL.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 amb = mix(uGroundColor, uSkyColor, hemi) * 0.34;
        vec3 direct = uSunColor * (mix(ndl, wrapNdl, 0.35) * 0.22);
        float backSun = pow(clamp(dot(normalize(vViewDirW), -sunDir), 0.0, 1.0), 3.2);
        vec3 sss = uSunColor * backSun * 0.14 * vec3(1.1, 1.25, 0.5) * (1.0 - 0.65 * uWet);
        // Subtle specular sheen during rain only
        vec3 hVec = normalize(sunDir + normalize(vViewDirW));
        float spec = pow(clamp(dot(nL, hVec), 0.0, 1.0), mix(16.0, 42.0, uWet)) * mix(0.01, 0.10, uWet);
        vec3 albedo = col.rgb * mix(1.0, 0.80, uWet);
        vec3 lit = albedo * (amb + direct + sss) + uSunColor * spec * 0.32;
        gl_FragColor = vec4(lit, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });
}

/**
 * Declarative material descriptor for integrators wiring Neon assets into `tsl/worldTsl.ts`
 * (WebGPU `MeshStandardNodeMaterial`) without this module importing game runtime state.
 */
export function createFoliageTslSpec(variant: FoliageVariantManifest) {
  return {
    version: FOLIAGE_VERSION,
    variantId: variant.id,
    species: variant.species,
    attributes: ['position', 'normal', 'uv', 'aCrownAo', 'aLeafThick', 'aPivot', 'aWind'] as const,
    alphaTest: variant.textures.leaves.alphaCutoff ?? 0.38,
    supportsWetness: true,
    supportsThicknessSss: true,
    supportsPivotWind: true,
    impostorFrames: variant.impostor?.frames ?? 0,
  };
}

/**
 * Load a complete multi-LOD tree asset from its base directory URL (containing
 * `foliage-manifest.json`, `.bin`, and `textures/`). Returns switchable runtime handle.
 */
export async function loadFoliageRuntimeHandle(
  baseUrl: string,
  variant: FoliageVariantManifest,
  initialWeather: FoliageWeatherState = SUN_WEATHER_PRESET,
): Promise<FoliageRuntimeHandle> {
  const joinUrl = (rel: string) => `${baseUrl.replace(/\/$/, '')}/${rel.replace(/^\//, '')}`;
  const binRes = await fetch(joinUrl(variant.binaryFile));
  if (!binRes.ok) throw new Error(`Failed loading ${variant.binaryFile}: ${binRes.status}`);
  const bin = await binRes.arrayBuffer();

  const loader = new THREE.TextureLoader();
  const loadTex = (rel: string, srgb: boolean, wrap: boolean): Promise<THREE.Texture> =>
    new Promise((resolve, reject) => {
      loader.load(
        joinUrl(rel),
        (t) => {
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
          t.anisotropy = 4;
          resolve(t);
        },
        undefined,
        reject,
      );
    });

  const [bCol, bNrm, bRgh, lCol, lNrm, lRgh, lThick] = await Promise.all([
    loadTex(variant.textures.bark.albedo, true, true),
    loadTex(variant.textures.bark.normal, false, true),
    loadTex(variant.textures.bark.roughness, false, true),
    loadTex(variant.textures.leaves.albedo, true, false),
    loadTex(variant.textures.leaves.normal, false, false),
    loadTex(variant.textures.leaves.roughness, false, false),
    variant.textures.leaves.thickness ? loadTex(variant.textures.leaves.thickness, false, false) : Promise.resolve(undefined),
  ]);

  const shared: FoliageSharedUniforms = {
    uTime: { value: 0 },
    uWind: { value: initialWeather.windStrength },
    uWet: { value: initialWeather.wetness },
    uSunDir: { value: new THREE.Vector3(...initialWeather.sunDirection).normalize() },
    uSunColor: { value: new THREE.Color().setRGB(...initialWeather.sunColor) },
  };
  const barkMaterial = createFoliageBarkMaterial({ map: bCol, normalMap: bNrm, roughnessMap: bRgh }, shared);
  const leafMaterial = createFoliageLeafMaterial(
    { map: lCol, normalMap: lNrm, roughnessMap: lRgh, thicknessMap: lThick },
    shared,
    variant.textures.leaves.alphaCutoff ?? 0.38,
  );

  const group = new THREE.Group();
  group.name = `neon-foliage:${variant.id}`;
  const lodObjects: THREE.Object3D[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  for (const lodDef of variant.lods as readonly FoliageLodManifest[]) {
    const lodGrp = new THREE.Group();
    lodGrp.name = `${variant.id}:lod${lodDef.level}`;
    const bGeo = decodeFoliageGeometry(bin, lodDef.bark);
    const lGeo = decodeFoliageGeometry(bin, lodDef.leaves);
    geometries.push(bGeo, lGeo);
    const bMesh = new THREE.Mesh(bGeo, barkMaterial);
    bMesh.castShadow = lodDef.level <= 1;
    bMesh.receiveShadow = true;
    const lMesh = new THREE.Mesh(lGeo, leafMaterial);
    lMesh.castShadow = lodDef.level <= 1;
    lMesh.receiveShadow = true;
    lodGrp.add(bMesh, lMesh);
    lodGrp.visible = lodDef.level === 0;
    lodObjects.push(lodGrp);
    group.add(lodGrp);
  }

  let impostorMaterial: THREE.ShaderMaterial | undefined;
  let impAlbedo: THREE.Texture | undefined;
  let impNormal: THREE.Texture | undefined;
  if (variant.impostor) {
    [impAlbedo, impNormal] = await Promise.all([
      loadTex(variant.impostor.albedoFile, true, false),
      loadTex(variant.impostor.normalFile, false, false),
    ]);
    // Disable mip bleeding across atlas cells by clamping & using sharp linear-mip filter with cell padding.
    impAlbedo.generateMipmaps = false;
    impAlbedo.minFilter = THREE.LinearFilter;
    impNormal.generateMipmaps = false;
    impNormal.minFilter = THREE.LinearFilter;

    impostorMaterial = createFoliageImpostorMaterialWebGL(
      variant.impostor,
      impAlbedo,
      impNormal,
      shared,
      new THREE.Color().setRGB(...initialWeather.skyColor),
      new THREE.Color().setRGB(...initialWeather.groundColor),
    );
    const quadGeo = new THREE.PlaneGeometry(1, 1);
    geometries.push(quadGeo);
    const impMesh = new THREE.Mesh(quadGeo, impostorMaterial);
    impMesh.name = `${variant.id}:lod3-impostor`;
    impMesh.frustumCulled = false;
    impMesh.visible = false;
    lodObjects.push(impMesh);
    group.add(impMesh);
  }

  const lodState: FoliageLodHysteresisState = { currentLod: 0 };
  let forcedLod: 0 | 1 | 2 | 3 | null = null;
  let lastShown: 0 | 1 | 2 | 3 = 0;

  const setWeather = (w: FoliageWeatherState): void => {
    shared.uWet.value = w.wetness;
    shared.uWind.value = w.windStrength;
    shared.uSunDir.value.set(...w.sunDirection).normalize();
    shared.uSunColor.value.setRGB(...w.sunColor);
    if (impostorMaterial) {
      impostorMaterial.uniforms.uSkyColor.value.setRGB(...w.skyColor);
      impostorMaterial.uniforms.uGroundColor.value.setRGB(...w.groundColor);
    }
  };

  const applyLod = (lod: 0 | 1 | 2 | 3): void => {
    const safeLod = Math.min(lodObjects.length - 1, lod) as 0 | 1 | 2 | 3;
    lastShown = safeLod;
    for (let i = 0; i < lodObjects.length; i++) lodObjects[i].visible = i === safeLod;
  };

  const tmpPos = new THREE.Vector3();
  const update = (timeSec: number, cameraPos: THREE.Vector3, treeWorldPos?: THREE.Vector3): 0 | 1 | 2 | 3 => {
    shared.uTime.value = timeSec;
    if (forcedLod !== null) {
      applyLod(forcedLod);
      return lastShown;
    }
    const p = treeWorldPos ?? group.getWorldPosition(tmpPos);
    const d = cameraPos.distanceTo(p);
    const lod = selectFoliageLod(d, variant, lodState);
    applyLod(lod);
    return lastShown;
  };

  const dispose = (): void => {
    for (const g of geometries) g.dispose();
    barkMaterial.dispose();
    leafMaterial.dispose();
    impostorMaterial?.dispose();
    for (const t of [bCol, bNrm, bRgh, lCol, lNrm, lRgh, lThick, impAlbedo, impNormal]) t?.dispose();
  };

  return {
    group,
    variant,
    lodObjects,
    barkMaterial,
    leafMaterial,
    impostorMaterial,
    activeLod: () => lastShown,
    setForcedLod: (lod) => { forcedLod = lod; if (lod !== null) applyLod(lod); },
    setWeather,
    update,
    dispose,
  };
}
