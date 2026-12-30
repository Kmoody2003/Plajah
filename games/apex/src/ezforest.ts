import { atlasMaps, TreeAtlasBatch, useAtlas } from './foliage/treeAtlas';
import { heroLevel, type HeroTree, type HeroLibrary } from './foliage/heroTrees';
import { flattenFronds, useFlatFronds } from '../../../playkit/world/strata/fronds';
import { GroveLight } from '../../../playkit/world/radiance/districtLight';
import type { StreetBounce } from '../../../playkit/lighting/streetBounce';
import { groveTint } from '../../../playkit/world/renderBudget';
import { InstanceClusters } from '../../../playkit/world/instanceClusters';
import { detailCost, surfaceVisibility } from '../../../playkit/world/viewDetail';
// The high-quality trees from Ravencrest and Era Clash, ported to this WebGL scene: real branch skeletons grown by ez-tree (pines, oaks, ash, aspen), the same
// bark scans (colour, normal, roughness) and painted leaf cards, swaying in the wind. They stand wherever the camera is within NEAR_R of a tree point (the
// forest, the street trees, the course verges); beyond that the photographic cards take over.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { NEAR_R, cardLodUniforms } from './trees';
import { buildPlaykitGrownTreeVariantMeshes } from '../../../playkit/world/architecturalForms';
import type { IndexedTriMesh } from '../../../services/gamestudio/compiler/schema';
import { uniform as tslUniform } from 'three/tsl';
import { createApexEzTreeTslMaterial } from './tsl/worldTsl';
import { getRegionTslContext } from './tsl/webgpuRuntime';
import { groveChanged, groveFade, groveTime, joinGrove } from './foliage/plantsInOne';
import { getDerivedLeafPbrMaps } from './botanicalTextures';
import { getBotanicalLeafPbrMaps } from '../../../services/vegetation/materials/botanicalPbr';
import { enhanceMaterialWithPlaykitGi } from '../../../playkit/render/liveLighting';
import { impostorRingEnabled, impostorRingRadius, neonFoliageEnabled } from './foliage/flags';
import { createNeonHeroMaterials } from './foliage/neonMaterials';
import { ImpostorRingField, impostorRingAssets, loadImpostorRingAssets, ringVariantId, setRingRadii, type RingAssets } from './foliage/impostorRingField';

function triMeshToWebGLGeo(m: IndexedTriMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
  if (m.normals) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.normals), 3));
  if (m.uvs) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uvs), 2));
  if (m.colors) {
    const stride = m.colors.length === (m.positions.length / 3) * 4 ? 4 : 3;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.colors), stride));
  }
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.indices), 1));
  if (!m.normals) g.computeVertexNormals();
  return g;
}

const TEX = '/games/ravencrest/assets/trees/';
const tl = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();
function tex(name: string, srgb: boolean): THREE.Texture {
  let t = cache.get(name);
  if (!t) {
    t = tl.load(TEX + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    cache.set(name, t);
  }
  return t;
}
type Src = { attributes: Record<string, { array: ArrayLike<number>; itemSize: number }>; index: { array: ArrayLike<number> } | null };
function copyGeo(src: Src): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) { const a = src.attributes[k]; if (a) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(a.array as ArrayLike<number>), a.itemSize)); }
  if (src.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(src.index.array as ArrayLike<number>), 1));
  return g;
}

interface Variant { seed?: number; distant?: THREE.BufferGeometry; error?: number; conifer: boolean; bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null; barkType: string; leafType: string; width: number; hasVertexAo?: boolean }
const PRESETS: [boolean, string, number][] = [
  [false, 'Oak Medium', 61], [false, 'Ash Medium', 71], [false, 'Aspen Medium', 83],
];
let VARIANTS: Variant[] | null = null;
function makeVariants(): Variant[] {
  if (VARIANTS) return VARIANTS;
  VARIANTS = [];
  const isMidGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';

  // 1) Primary photoreal botanical pool from Plajah's unified `services/vegetation/` platform:
  //    Tiered Conifer Whorl Grower (Douglas Fir, Nordic Spruce, Western Cedar) + Space-Colonization
  //    Broadleaves (Great Lakes Oak, Silver Birch, Forest Ash) with 3D arched fronds & baked Crown AO!
  const PLAYKIT_APEX_SPECIES: Array<[string, number, number]> = isMidGpu
    ? [
        ['pnw-douglas-fir', 107, 130],
        ['nordic-spruce', 211, 118],
        ['western-cedar', 313, 124],
        ['great-lakes-oak', 409, 120],
        ['silver-birch', 521, 110],
      ]
    : [
        ['pnw-douglas-fir', 107, 195],
        ['pnw-douglas-fir', 193, 185],
        ['nordic-spruce', 211, 175],
        ['western-cedar', 313, 185],
        ['great-lakes-oak', 409, 170],
        ['forest-ash', 463, 165],
        ['silver-birch', 521, 150],
      ];
  for (const [speciesId, seed, maxCards] of PLAYKIT_APEX_SPECIES) {
    try {
      const grown = buildPlaykitGrownTreeVariantMeshes(speciesId, seed, maxCards);
      if (!grown) continue;
      const leaves = triMeshToWebGLGeo(grown.leaves);
      const flat = typeof location !== 'undefined' && new URLSearchParams(location.search).get('treeLod') === '0'
        ? undefined : flattenFronds(grown.leaves.positions, grown.leaves.indices);
      let distant: THREE.BufferGeometry | undefined;
      if (flat) {
        distant = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(leaves.attributes)) distant.setAttribute(name, attr);
        distant.setIndex(new THREE.BufferAttribute(flat.index, 1));
      }
      VARIANTS.push({
        seed, conifer: grown.conifer,
        bark: triMeshToWebGLGeo(grown.bark),
        leaves, distant, error: flat?.error,
        barkType: grown.barkType,
        leafType: grown.leafType,
        width: grown.widthRatio,
        hasVertexAo: Boolean(grown.leaves.colors),
      });
    } catch (e) { console.warn('[trees] playkit species failed', speciesId, e); }
  }

  // 2) Secondary deciduous variety from ez-tree (preserving full branching detail without 1.92x blobby leaf inflation)
  const activePresets: [boolean, string, number][] = isMidGpu
    ? [[false, 'Oak Medium', 61]]
    : PRESETS;
  for (const [conifer, preset, seed] of activePresets) {
    try {
      const t = new Tree();
      t.loadPreset(preset);
      t.options.seed = seed;
      const o = t.options as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      // Keep natural 3-level branch structure & crisp normal-sized leaf sprays (no blobby 2-level 1.92x inflation!)
      if (o.branch.sections) {
        for (const k of Object.keys(o.branch.sections)) o.branch.sections[k] = Math.max(3, Math.round(o.branch.sections[k] * 0.65));
      }
      if (o.branch.segments) {
        for (const k of Object.keys(o.branch.segments)) o.branch.segments[k] = Math.max(4, Math.round(o.branch.segments[k] * 0.58));
      }
      if (o.leaves) {
        o.leaves.count = Math.max(24, Math.round(o.leaves.count * 1.12));
        if (typeof o.leaves.size === 'number') o.leaves.size *= 1.12;
      }
      t.generate();
      const bark = copyGeo(t.branchesMesh.geometry as unknown as Src);
      const hasLeaves = (t.leavesMesh.geometry as THREE.BufferGeometry).attributes.position?.count > 0;
      const leaves = hasLeaves ? copyGeo(t.leavesMesh.geometry as unknown as Src) : null;
      const box = new THREE.Box3().setFromBufferAttribute(bark.attributes.position as THREE.BufferAttribute);
      if (leaves) box.union(new THREE.Box3().setFromBufferAttribute(leaves.attributes.position as THREE.BufferAttribute));
      const h = box.max.y - box.min.y;
      for (const g of [bark, leaves]) { if (!g) continue; g.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2); g.scale(1 / h, 1 / h, 1 / h); }
      t.branchesMesh.geometry.dispose(); t.leavesMesh.geometry.dispose();
      VARIANTS.push({ conifer, bark, leaves, barkType: o.bark.type === 'oak' || o.bark.type === 'willow' ? 'oak' : o.bark.type === 'birch' ? 'birch' : 'pine', leafType: o.leaves?.type ?? 'oak', width: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / h, hasVertexAo: false });
    } catch (e) { console.warn('[trees] variant failed', preset, e); }
  }
  return VARIANTS;
}

// Bright photographic color calibration for pre-colored scanned botanical sheets (pine/oak/ash/aspen_color.png).
// Multiplying an already-green scan by a dark hex crushes reflectance to charcoal-black; keep tints near-white subtle!
const LEAF_GREEN: Record<string, number> = { pine: 0xd0e2be, oak: 0xd8e4bc, ash: 0xd2e0b8, aspen: 0xe6ecc2 };

// One card/3D hand-over ring shared by EVERY tree field. The sprite cards (forest and street trees share card materials and one uNearR) dissolve inside
// the ring, so the ring must never reach past what ANY field has actually drawn in 3D: it is the smallest drawn envelope of all fields, minus a lag buffer
// for the distance the camera covers between instance refreshes. Before this, only the forest field set the ring; in the city the street-tree field hit its
// instance cap well inside it, so street trees between the two radii had neither a card nor a 3D tree and blinked in and out as the cap shifted.
const ENV_BAND = 26;           // width of the dithered cross-fade (card band uNearR-12..uNearR+14, 3D band E-26..E)
const ENV_LAG = 12;            // camera travel allowed between instance refreshes (update() refreshes at least every 10 m)
const ENV_MIN = 60;
const liveFields = new Set<EzTreeField>();
let envelope = NEAR_R;
// ?impostorRing=1: Neon impostors own [envelope, ringFar]; the cards' ring is pushed out to ringFar (complementary fades both ends).
// The cards move only once EVERY live field has filled its ring, and come back in to the smallest ring any field actually drew.
let ringWanted = false;
let ringOuterR = 640;
function syncEnvelope(): void {
  let target = Infinity;
  for (const f of liveFields) target = Math.min(target, f.coverR);
  if (!Number.isFinite(target)) return;
  target = Math.max(ENV_MIN, target);
  // shrink at once (never leave a hole), grow gently (no visible jump of the hand-over ring)
  envelope = target < envelope ? target : envelope + (target - envelope) * 0.35;
  let cardNear = envelope - 14;
  if (ringWanted) {
    let live = liveFields.size > 0, reach = ringOuterR;
    for (const f of liveFields) { if (!f.ringLive) live = false; else reach = Math.min(reach, f.ringReach); }
    const far = Math.max(envelope + ENV_BAND, reach) - 14;
    setRingRadii(envelope - 14, far);
    if (live) cardNear = far;
  }
  cardLodUniforms.uNearR.value = cardNear;
  const tslCtx = getRegionTslContext();
  if (tslCtx) tslCtx.foliage.uNearR.value = cardNear;
  for (const f of liveFields) f.setFade(envelope - ENV_BAND, envelope);
}
const RING_STEP = 24;          // camera travel between impostor-ring refreshes (the ring's selection is padded by this on both edges)
const RING_CAP = 12000;        // most impostors one field draws (all variants); dense fields hand back to cards earlier instead of leaving holes
/** leaf: an optional per-tree leaf colour (hex), e.g. a street in autumn; it multiplies the leaf material like the usual tint */
interface Pt { atlas?: boolean; heroLod?: number; flat?: boolean; patch?: readonly [number, number, number]; x: number; z: number; conifer: boolean; k: number; s: number; leaf?: number; ry?: number; rex?: number }

export class EzTreeField {
  readonly group = new THREE.Group();
  count = 0;
  private grid = new InstanceClusters<Pt>();
  private nearby: Pt[][] = [];
  /** Near-corridor trees cast crisp alpha-tested dappled shadows (`shadowMeshes`); outer 3D trees skip shadow pass (`meshes`). */
  private lastFocal = 0;
  private lastStreet?: StreetBounce;
  private lastDaylight = 0;
  private lastCameraY = 0;
  private readyAtlases = 0;
  private sets: { v: Variant; atlas?: TreeAtlasBatch; hero?: HeroTree; buckets: THREE.InstancedMesh[][]; far?: THREE.InstancedMesh; farCount: number; shadowMeshes: THREE.InstancedMesh[]; meshes: THREE.InstancedMesh[] }[] = [];
  private last = new THREE.Vector2(1e9, 1e9);
  private accT = 0;
  private uTime = { value: 0 };
  private uWind = { value: 0.3 };
  private uCam = { value: new THREE.Vector3() };
  private uFadeStart = { value: NEAR_R - 26 };
  private uFadeEnd = { value: NEAR_R };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslU: { uTime: any; uWind: any; uFadeStart: any; uFadeEnd: any } | null = null;
  private cap = 360;
  private shadowCap = 96;
  private effRadius = NEAR_R;
  private effCap = 360;
  private effTotalCap = 720;
  private effShadowRadius = 86;
  private effShadowTotalCap = 140;
  /** radius inside which this field is guaranteed to have every tree drawn in 3D (minus the lag buffer); read by syncEnvelope */
  coverR = NEAR_R - ENV_LAG;
  private conIndices: number[] = [];
  private broIndices: number[] = [];
  private _fill: number[] = [];
  private _sFill: number[] = [];
  private _cands: { t: Pt; d2: number; si: number; cost: number; shadow: boolean }[] = [];
  private readonly shadowOrder: typeof this._cands = [];
  private readonly lastView = new THREE.Vector3();
  private _m4 = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _up = new THREE.Vector3(0, 1, 0);
  private _col = new THREE.Color();
  private groveLight = new GroveLight();
  private barkTint = new THREE.Color();
  private _pos = new THREE.Vector3();
  private _sc = new THREE.Vector3();
  /** ?impostorRing=1: this field's far ring (null until the baked atlases load; stays null if they fail, and the cards stay) */
  private ring: ImpostorRingField | null = null;
  private ringNearby: Pt[][] = [];
  private ringCands: { t: Pt; d2: number }[] = [];
  private readonly ringLast = new THREE.Vector2(1e9, 1e9);
  private ringEnv = 0;
  private ringCap = RING_CAP;
  /** true once this field's ring has been filled at least once (syncEnvelope only moves the cards when every field is live) */
  ringLive = false;
  /** how far this field's ring really reaches (its cap may stop it short of the outer radius) */
  ringReach = Infinity;

  constructor(pts: number[][], private hAt: (x: number, z: number) => number, private exag: () => number, syncCardLod = true, private streetGrid?: () => StreetBounce | undefined, private daylight?: () => number, heroes?: HeroLibrary, private streetPlanting=false) {
    void syncCardLod;             // every field now takes part in the shared card hand-over ring (syncEnvelope)
    // these instances move with the camera: the static SpatialCuller / chunkInstanced must never index them (a stale bounding sphere hid whole tree sets)
    this.group.userData.dynamicInstanced = true;
    const variants = makeVariants();
    this.group.userData.heroCounts = [0,0,0];
    if (!variants.length) throw new Error('no tree variants');
    this.add(pts);
    const sway = (m: THREE.Material, key: string): void => {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.uTime; sh.uniforms.uWind = this.uWind; sh.uniforms.uCam = this.uCam;
        sh.uniforms.uFadeStart = this.uFadeStart; sh.uniforms.uFadeEnd = this.uFadeEnd;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime, uWind, uFadeStart, uFadeEnd;\nuniform vec3 uCam;\nvarying float vTreeH;\nvarying float vCrownAO;\nvarying float vTreeRand;\nvarying float vTreeFade;')
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          ${key === 'leaf'
            ? `// SpeedTree-style volumetric spherical crown normal smoothing: turns crossed leaf cards into lush sunlit 3D canopies
               vec3 crownCenter = vec3(0.0, 0.56, 0.0);
               vec3 crownOut = normalize(position - crownCenter + vec3(0.0, 0.14, 0.0));
               objectNormal = normalize(mix(objectNormal, crownOut, 0.72));`
            : ''}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTreeH = clamp(position.y, 0.0, 1.0);
          vCrownAO = clamp(length((position - vec3(0.0, 0.56, 0.0)) * vec3(2.2, 1.6, 2.2)), 0.0, 1.0);
          vTreeRand = 0.5;
          vTreeFade = 1.0;
          #ifdef USE_INSTANCING
          vec3 ib = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
          float camD = distance(uCam.xz, ib.xz);
          // Trees NEVER shrink or grow out of the ground: stay 100% full height and cross-fade via screen-door IGN dither at far LOD band!
          vTreeFade = smoothstep(uFadeEnd, uFadeStart, camD);
          vTreeRand = fract(sin(dot(ib.xz, vec2(12.9898, 78.233))) * 43758.5453);
          float sc = max(0.01, length(instanceMatrix[1].xyz));
          float h01 = clamp(position.y, 0.0, 1.2);
          float sw = uWind * h01 * h01 * 0.052 * sc;
          float gust = sin(uTime * 1.35 + ib.x * 0.045 + ib.z * 0.032 + position.y * 2.6);
          float flutter = ${key === 'leaf' ? 'sin(uTime * 4.4 + position.x * 32.0 + position.z * 38.0 + ib.z * 0.17) * 0.34' : '0.0'};
          transformed.x += (gust * sw + flutter * sw) / sc;
          transformed.z += (cos(uTime * 1.10 + ib.z * 0.048 + ib.x * 0.025) * sw * 0.72 + flutter * sw * 0.45) / sc;
          #endif`);
        const ditherClip = `#include <clipping_planes_fragment>
          if (vTreeFade <= 0.005) discard;
          if (vTreeFade < 0.995) {
            float treeIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (treeIgn > vTreeFade) discard;
          }`;
        if (key === 'leaf') {
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vTreeH; varying float vCrownAO; varying float vTreeRand; varying float vTreeFade;')
            .replace('#include <clipping_planes_fragment>', ditherClip)
            .replace('#include <color_fragment>', `#include <color_fragment>
            // Natural botanical variation per tree (warm sunlit olive vs deep forest emerald) + interior crown depth shading
            vec3 warmTint = vec3(1.06, 1.00, 0.80);
            vec3 coolTint = vec3(0.80, 0.96, 0.84);
            diffuseColor.rgb *= mix(coolTint, warmTint, vTreeRand) * mix(${surfaceVisibility.canopy.directFloor * 0.82}, 0.82, smoothstep(0.18, 0.95, vCrownAO * 0.65 + vTreeH * 0.35));`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            // The vertex normal here is the smoothed crown-out field, not the card's own facing, so a back face must NOT flip it: DOUBLE_SIDED
            // turned every card seen from its back (half of them, and most of them looking up from below) inward, into black slabs.
            // Undo that flip (the normal map's tilt rides along), then lean a little toward the sky like the distant cards.
            #ifdef DOUBLE_SIDED
            normal *= faceDirection;
            #endif
            normal = normalize(normal + normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * 0.35);`)
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            // Volumetric canopy interior AO + warm golden backlit leaf translucency
            float aoCrown = mix(${surfaceVisibility.canopy.ambientFloor}, 1.0, clamp(vCrownAO * 0.60 + vTreeH * 0.48, 0.0, 1.0));
            reflectedLight.indirectDiffuse *= aoCrown;
            #if NUM_DIR_LIGHTS > 0
            {
              vec3 lDir = directionalLights[0].direction;
              float backRaw = clamp(dot(normalize(vViewPosition), -lDir), 0.0, 1.0);
              float back = backRaw * backRaw * backRaw * backRaw;
              float topMask = 0.38 + 0.62 * vTreeH;
              vec3 sssTint = diffuseColor.rgb * vec3(1.08, 1.12, 0.50);
              reflectedLight.directDiffuse += sssTint * directionalLights[0].color * (0.09 * back) * topMask * aoCrown;
              // Restrained underside transmission so shadows stay rich natural green without glowing under clear daylight sun
              float transK = clamp(dot(-normal, lDir), 0.0, 1.0);
              reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.86, 1.00, 0.46) * directionalLights[0].color * (0.015 * transK);
            }
            #endif`);
        } else {
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vTreeH; varying float vCrownAO; varying float vTreeRand; varying float vTreeFade;')
            .replace('#include <clipping_planes_fragment>', ditherClip)
            .replace('#include <color_fragment>', `#include <color_fragment>
            // Root ground-contact moss/shadow darkening so tree bases anchor seamlessly into the grass & soil
            diffuseColor.rgb *= mix(0.56, 1.0, smoothstep(0.0, 0.14, vTreeH));`);
        }
      };
      m.customProgramCacheKey = () => 'ezsway-' + key + '-v7';
    };
    const tslCtx = getRegionTslContext();
    if (tslCtx) {
      this.tslU = {
        uTime: tslUniform(0),
        uWind: tslUniform(0.3),
        uFadeStart: tslUniform(NEAR_R - 26),
        uFadeEnd: tslUniform(NEAR_R),
      };
    }
    const barkMatByType = new Map<string, THREE.Material>();
    const leafMatByType = new Map<string, THREE.Material>();
    const neon = neonFoliageEnabled();
    for (const v of variants) {
      const hero = heroes?.get(v.seed ?? -1);
      // ?neonfoliage=1: the hero buckets draw with Neon's own bark/spray textures + materials (heroTrees kept its pivot/wind/thickness)
      const neonMats = neon && hero?.neon ? createNeonHeroMaterials(
        hero.neon,
        { uTime: this.uTime, uWind: this.uWind, uCam: this.uCam, uFadeStart: this.uFadeStart, uFadeEnd: this.uFadeEnd },
        tslCtx && this.tslU ? { ...this.tslU, fU: tslCtx.foliage, gi: tslCtx.gi, enhanceGi: enhanceMaterialWithPlaykitGi } : undefined,
      ) : undefined;
      const buckets: THREE.InstancedMesh[][] = [];
      let bm = barkMatByType.get(v.barkType);
      if (!bm) {
        if (tslCtx && this.tslU) {
          bm = createApexEzTreeTslMaterial({
            kind: 'bark',
            map: tex(`${v.barkType}_color_1k.jpg`, true),
            normalMap: tex(`${v.barkType}_normal_1k.jpg`, false),
            roughnessMap: tex(`${v.barkType}_roughness_1k.jpg`, false),
            colorHex: 0xd2c4b4,
            roughness: 0.92,
            uTime: this.tslU.uTime,
            uWind: this.tslU.uWind,
            uFadeStart: this.tslU.uFadeStart,
            uFadeEnd: this.tslU.uFadeEnd,
            fU: tslCtx.foliage,
            gi: tslCtx.gi,
          }) as unknown as THREE.Material;
        } else {
          const wbm = new THREE.MeshStandardMaterial({ map: tex(`${v.barkType}_color_1k.jpg`, true), normalMap: tex(`${v.barkType}_normal_1k.jpg`, false), normalScale: new THREE.Vector2(1.45, 1.45), roughnessMap: tex(`${v.barkType}_roughness_1k.jpg`, false), roughness: 0.92, metalness: 0, color: 0xd2c4b4 });
          sway(wbm, 'bark');
          bm = wbm;
        }
        barkMatByType.set(v.barkType, bm);
        bm.userData.grove = { kind: 'bark', type: v.barkType, map: tex(`${v.barkType}_color_1k.jpg`, true), normalMap: tex(`${v.barkType}_normal_1k.jpg`, false), color: 0xd2c4b4, own: false };
      }
      const shadowMeshes: THREE.InstancedMesh[] = [];
      const meshes: THREE.InstancedMesh[] = [];
      const mkim = (g: THREE.BufferGeometry, m: THREE.Material, castShadow: boolean, maxCount: number, out: THREE.InstancedMesh[]): THREE.InstancedMesh => {
        const im = new THREE.InstancedMesh(g, m, maxCount);
        // every planted tree is tinted: with the colours there from the start the shader is chosen once, so a warm-up behind the loading picture builds the right one
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3).fill(1), 3);
        im.count = 0; im.visible = false; im.frustumCulled = false;
        im.castShadow = castShadow; im.receiveShadow = true;
        im.userData.dynamicInstanced = true;
        this.group.add(im);
        joinGrove(im, m);
        out.push(im);
        return im;
      };
      if (!hero) {
        mkim(v.bark, bm, true, this.shadowCap, shadowMeshes);
        mkim(v.bark, bm, false, this.cap, meshes);
      }
      let far: THREE.InstancedMesh | undefined;
      if (v.leaves) {
        const leafKey = `${v.leafType}|${v.hasVertexAo ? 'ao' : 'noao'}`;
        let lm = leafMatByType.get(leafKey);
        if (!lm) {
          const leafUrl = TEX + `${v.leafType}_color.png`;
          if (tslCtx && this.tslU) {
            const botPbr = getBotanicalLeafPbrMaps(leafUrl, { size: 512, normalStrength: 2.7 });
            lm = createApexEzTreeTslMaterial({
              kind: 'leaf',
              map: botPbr.albedoMap as unknown as THREE.Texture,
              normalMap: botPbr.normalMap as unknown as THREE.Texture,
              roughnessMap: botPbr.roughnessMap as unknown as THREE.Texture,
              colorHex: LEAF_GREEN[v.leafType] ?? 0xd2e0bc,
              roughness: 0.84,
              alphaTest: 0.35,
              hasVertexAo: !!v.hasVertexAo,
              uTime: this.tslU.uTime,
              uWind: this.tslU.uWind,
              uFadeStart: this.tslU.uFadeStart,
              uFadeEnd: this.tslU.uFadeEnd,
              fU: tslCtx.foliage,
              gi: tslCtx.gi,
            }) as unknown as THREE.Material;
            lm.userData.grove = { kind: 'leaf', type: v.leafType, map: botPbr.albedoMap, normalMap: botPbr.normalMap, roughnessMap: botPbr.roughnessMap, color: LEAF_GREEN[v.leafType] ?? 0xd2e0bc, own: !!v.hasVertexAo };
          } else {
            const leafPbr = getDerivedLeafPbrMaps(leafUrl, 2.8);
            const wlm = new THREE.MeshStandardMaterial({
              map: tex(`${v.leafType}_color.png`, true),
              normalMap: leafPbr.normalMap,
              normalScale: new THREE.Vector2(1.25, 1.25),
              roughnessMap: leafPbr.roughnessMap,
              alphaTest: 0.38,
              side: THREE.DoubleSide,
              roughness: 0.84,
              metalness: 0,
              color: new THREE.Color(LEAF_GREEN[v.leafType] ?? 0x426234).multiplyScalar(0.82),
            });
            sway(wlm, 'leaf');
            lm = wlm;
          }
          leafMatByType.set(leafKey, lm);
        }
        if (hero) {
          // Keep shadow eligibility independent of the selected mesh level.
          for (const cast of [false,true]) for (const level of hero.levels) {
            const pair: THREE.InstancedMesh[] = [];
            const capacity = cast ? this.shadowCap : this.cap;
            mkim(level.bark, neonMats?.bark ?? bm, cast, capacity, pair);
            mkim(level.leaves, neonMats?.leaf ?? lm, cast, capacity, pair);
            buckets.push(pair);
          }
        } else {
          mkim(v.leaves, lm, true, this.shadowCap, shadowMeshes);
          mkim(v.leaves, lm, false, this.cap, meshes);
          if (v.distant) far = mkim(v.distant, lm, false, this.cap, []);
        }
      }
      const si = this.sets.length;
      if (v.conifer) this.conIndices.push(si); else this.broIndices.push(si);
      let atlas: TreeAtlasBatch | undefined;
      if (hero?.atlas && typeof Image !== 'undefined' && typeof location !== 'undefined' &&
          new URLSearchParams(location.search).get('treeAtlas') !== '0') {
        atlas = new TreeAtlasBatch(hero,atlasMaps(!v.conifer,hero.id),this.cap,
          { uCam:this.uCam,uFadeStart:this.uFadeStart,uFadeEnd:this.uFadeEnd },
          tslCtx && this.tslU ? {uCam:tslCtx.foliage.uCam,uFadeStart:this.tslU.uFadeStart,uFadeEnd:this.tslU.uFadeEnd} : undefined);
        this.group.add(atlas.mesh);
      }
      this.sets.push({ v, hero, atlas, buckets, shadowMeshes, meshes, far, farCount: 0 });
    }
    this._fill = this.sets.map(() => 0);
    this._sFill = this.sets.map(() => 0);
    this.group.frustumCulled = false;
    liveFields.add(this);
    if (impostorRingEnabled()) {
      ringWanted = true;
      ringOuterR = impostorRingRadius();
      this.ringCap = pts.length ? Math.min(RING_CAP, Math.max(256, pts.length)) : RING_CAP;
      const ready = impostorRingAssets();
      if (ready) this.buildRing(ready);
      else void loadImpostorRingAssets().then((a) => { if (a && !this.ring && liveFields.has(this)) this.buildRing(a); });
    }
  }

  /** more trees for this field (a cell of a compiled level); the next refresh draws them */
  add(pts: number[][]): void {
    for (const p of pts) this.grid.add({ x: p[0], z: p[1], conifer: !!p[2], k: p[3], s: p[4] ?? 1, leaf: p[5] });
    if (pts.length) this.last.set(1e9, 1e9);
  }

  private buildRing(a: RingAssets): void {
    const tslCtx = getRegionTslContext();
    this.ring = new ImpostorRingField(this.ringCap, a, tslCtx ? { uTime: tslCtx.foliage.uTime, uWind: tslCtx.foliage.uWind, uWet: tslCtx.foliage.uWet } : undefined);
    this.group.add(this.ring.group);
    this.ringLast.set(1e9, 1e9);
  }

  /** the far ring: every tree point between the 3D envelope and the outer radius as a baked impostor of its own variant */
  private refreshRing(cam: THREE.Vector3): void {
    const ring = this.ring!;
    this.ringLast.set(cam.x, cam.z);
    this.ringEnv = envelope;
    const outer = ringOuterR + 14 + RING_STEP, inner = Math.max(0, envelope - ENV_BAND - RING_STEP);
    const outer2 = outer * outer, inner2 = inner * inner;
    // pooled candidate records (a dense forest ring is thousands of trees; no garbage per refresh)
    const pool = this.ringCands;
    let n = 0;
    this.grid.query(cam.x, cam.z, outer, this.ringNearby);
    for (const a of this.ringNearby) for (let j = 0; j < a.length; j++) {
      const t = a[j], dx = t.x - cam.x, dz = t.z - cam.z, d2 = dx * dx + dz * dz;
      if (d2 < inner2 || d2 > outer2) continue;
      const c = pool[n] ??= { t, d2 };
      c.t = t; c.d2 = d2; n++;
    }
    const cands = pool;
    if (pool.length > n) pool.length = n;
    this.ringReach = Infinity;
    if (n > this.ringCap) {
      cands.sort((p, q) => p.d2 - q.d2);
      // the first tree left out bounds what this field covers; the cards come back in from there
      this.ringReach = Math.sqrt(cands[this.ringCap].d2) - RING_STEP;
      n = this.ringCap;
    }
    const oak = this.streetPlanting ? this.broIndices.find(i => this.sets[i].hero && this.sets[i].v.seed === 409) : undefined;
    const ex = this.exag();
    ring.begin();
    for (let i = 0; i < n; i++) {
      const t = cands[i].t;
      const hash = ((t.x * 31 + t.z * 17) % 1 + 1) % 1;
      const species = t.conifer ? this.conIndices : this.broIndices;
      // the same set update() would plant here, so the impostor is the tree that was standing there in 3D
      const si = !species.length ? undefined : oak !== undefined && !t.conifer && t.k < .32 ? oak : species[Math.floor(hash * species.length) % species.length];
      const id = ringVariantId(si === undefined ? undefined : this.sets[si].v.seed, t.conifer, hash, ring.has);
      if (!id) continue;
      if (t.rex !== ex || t.ry === undefined) { t.ry = this.hAt(t.x, t.z) * ex - 0.15; t.rex = ex; }
      const h = (t.conifer ? 19 + t.k * 13 : 12 + t.k * 7) * t.s;
      const patch = t.patch ??= groveTint(t.x, t.z);
      const tint = (0.82 + (((t.x * 13.1 + t.z * 5.7) % 1 + 1) % 1) * 0.30) * (patch[0] + patch[1] + patch[2]) / 3;
      ring.add(id, t.x, t.ry, t.z, h, (t.x * 7.3 + t.z * 3.1) % 6.283, tint);
    }
    ring.finish();
    const first = !this.ringLive;
    this.ringLive = true;
    if (first) syncEnvelope();
  }

  /** 3D trees: full inside `start`, dithered out by `end` (the complement of the card band) */
  setFade(start: number, end: number): void {
    const s = Math.max(0, start);
    this.uFadeStart.value = s; this.uFadeEnd.value = end;
    if (this.tslU) { this.tslU.uFadeStart.value = s; this.tslU.uFadeEnd.value = end; }
    groveFade(s, end);
  }

  setWind(w: number): void {
    this.uWind.value = w;
    if (this.tslU) this.tslU.uWind.value = w;
  }
  setQuality(scale: number): void {
    const s = Math.max(0.25, Math.min(1, scale));
    const nr = NEAR_R * (0.48 + 0.52 * s);
    // Global 3D tree budget across active variants (cards seamlessly fill beyond nr): lush nearby groves & street trees under iGPU triangle budget!
    const totalCap = s >= 0.90 ? 640 : Math.max(120, Math.round(80 + 240 * s));
    const nc = Math.min(this.cap, Math.max(28, Math.ceil(totalCap * 0.36)));
    // Near-corridor shadow-casting radius & budget (delivers crisp dappled highway shadows within GPU tier limits)
    const shR = s >= 0.90 ? 86 : s >= 0.55 ? 64 : 44;
    const shCap = s >= 0.90 ? 140 : s >= 0.55 ? 72 : 36;
    if (
      Math.abs(nr - this.effRadius) > 4 ||
      Math.abs(nc - this.effCap) > 12 ||
      Math.abs(totalCap - this.effTotalCap) > 20 ||
      Math.abs(shR - this.effShadowRadius) > 4
    ) {
      this.effRadius = nr;
      this.effCap = nc;
      this.effTotalCap = totalCap;
      this.effShadowRadius = shR;
      this.effShadowTotalCap = shCap;
      this.last.set(1e9, 1e9);
      // the next update() measures the real drawn envelope; until then never claim more than the new radius
      this.coverR = Math.min(this.coverR, nr - ENV_LAG);
      syncEnvelope();
    }
  }

  update(dt: number, cam: THREE.Vector3, view?: THREE.Vector3, focalPx = 0): void {
    this.uTime.value = groveTime(this, dt, this.uTime.value, this.uWind.value);   // (one clock for every field: they are drawn together)
    this.uCam.value.copy(cam);
    if (this.tslU) this.tslU.uTime.value = this.uTime.value;
    if (this.ring) {
      this.ring.tick(this.uTime.value, this.uWind.value);
      if (Math.hypot(cam.x - this.ringLast.x, cam.z - this.ringLast.y) > RING_STEP || Math.abs(envelope - this.ringEnv) > 6) this.refreshRing(cam);
    }
    this.accT += dt;
    const moved = Math.hypot(cam.x - this.last.x, cam.z - this.last.y);
    // Update immediately on first frame, then every 6.0 m / 280 ms (prevents WebGPU 54-mesh matrix upload stutter), and at least every 10 m of travel so
    // the instance set never lags the hand-over ring by more than ENV_LAG at speed
    const turned = view && this.accT >= 0.20 && this.lastView.distanceToSquared(view) > 0.12;
    const street = this.streetGrid?.(), daylight = this.daylight?.() ?? 0;
    const relight = street !== this.lastStreet || (street && Math.abs(daylight - this.lastDaylight) > 0.08 && this.accT > 0.5);
    const zoom = Math.abs(focalPx - this.lastFocal) > Math.max(1, this.lastFocal * 0.15) && this.accT > 0.2;
    let ready = 0;
    for (const set of this.sets) if (set.atlas?.maps.ready) ready++;
    const refreshAtlas = ready !== this.readyAtlases || (ready && Math.abs(cam.y-this.lastCameraY)>6);
    if (!refreshAtlas && !turned && !relight && !zoom && this.last.x < 1e8 && moved < 10.0 && (this.accT < 0.28 || moved < 6.0)) return;
    if (view) this.lastView.copy(view);
    this.accT = 0; this.last.set(cam.x, cam.z);
    this.lastCameraY = cam.y;
    this.readyAtlases = ready;
    this.lastStreet = street;
    this.lastDaylight = daylight;
    this.lastFocal = focalPx;
    this.groveLight.begin(street, cam.x, cam.z, daylight);
    const heroCounts: number[] = this.group.userData.heroCounts;
    heroCounts.fill(0);
    this.group.userData.atlasTrees = 0;
    for (const set of this.sets) {
      set.farCount = 0;
      if (set.atlas) set.atlas.mesh.count = 0;
      for (const pair of set.buckets) for (const im of pair) im.count = 0;
    }
    const R = this.effRadius, R2 = R * R, shR2 = this.effShadowRadius * this.effShadowRadius;
    this.grid.query(cam.x, cam.z, R, this.nearby);
    const con = this.conIndices, bro = this.broIndices;
    const oak = this.streetPlanting ? bro.find(i => this.sets[i].hero && this.sets[i].v.seed===409) : undefined;
    const fill = this._fill; fill.fill(0);
    const sFill = this._sFill; sFill.fill(0);
    const maxCap = this.effCap;
    const m4 = this._m4, q = this._q, up = this._up, col = this._col, pos = this._pos, sc = this._sc;
    const ex = this.exag();
    // Collect candidates within radius and sort nearest-first: guarantees nearby trees NEVER pop out or get evicted when grid cells shift!
    const cands = this._cands;
    cands.length = 0;
    const casters = this.shadowOrder;
    casters.length = 0;
    for (const a of this.nearby) {
      for (let j = 0; j < a.length; j++) {
        const t = a[j];
        const dx = t.x - cam.x, dz = t.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R2) continue;
        const pool = t.conifer ? con : bro;
        if (!pool.length) continue;
        const hash = ((t.x * 31 + t.z * 17) % 1 + 1) % 1;
        // Stable planting by site. Reserve room for other species and avoid
        // overfilling a single instance batch in dense downtown blocks.
        const si = oak!==undefined && !t.conifer && t.k<.32 ? oak : pool[Math.floor(hash * pool.length) % pool.length];
        const cost = view && d2 <= shR2 ? detailCost(d2, dx * view.x + dz * view.z, 24) : d2;
        const candidate = { t, d2, si, cost, shadow: false };
        cands.push(candidate);
        if (d2 <= shR2) casters.push(candidate);
      }
    }
    cands.sort((a, b) => a.d2 - b.d2);
    let total = 0;
    // Only reorder shadow detail. The card boundary requires radial geometry coverage.
    if (casters.length > this.effShadowTotalCap) casters.sort((a, b) => a.cost - b.cost);
    let remaining = this.effShadowTotalCap;
    for (const c of casters) {
      if (remaining === 0) break;
      if (sFill[c.si] >= this.shadowCap) continue;
      c.shadow = true;
      sFill[c.si]++;
      remaining--;
    }
    sFill.fill(0);
    let farthestDrawnD2 = R2;
    let cappedOut = false;
    for (let ci = 0; ci < cands.length; ci++) {
      const { t, d2, si } = cands[ci];
      if (total >= this.effTotalCap) {
        if (!cappedOut) { cappedOut = true; farthestDrawnD2 = d2; }
        break;
      }
      // Tall, majestic Pacific NW / Great Lakes conifer heights (20-34 m conifers, 12-20 m broadleaves)
      const h = (t.conifer ? 19 + t.k * 13 : 12 + t.k * 7) * t.s;
      q.setFromAxisAngle(up, (t.x * 7.3 + t.z * 3.1) % 6.283);
      pos.set(t.x, this.hAt(t.x, t.z) * ex - 0.15, t.z); sc.set(h, h, h);
      m4.compose(pos, q, sc);
      const tint = (0.82 + (((t.x * 13.1 + t.z * 5.7) % 1 + 1) % 1) * 0.30) * this.groveLight.factor(t.x, t.z, d2);

      const patch = t.patch ??= groveTint(t.x, t.z);
      const barkTint = this.barkTint.setScalar(tint);
      const foliage = t.leaf !== undefined ? col.setHex(t.leaf).multiplyScalar(tint) : col.setRGB(tint * patch[0], tint * patch[1], tint * patch[2]);
      // Route near-corridor trees into shadow-casting instanced meshes; distant trees into non-shadow meshes!
      const variant = this.sets[si];
      if (variant.hero) {
        const cast = cands[ci].shadow;
        if (!cast && fill[si] >= maxCap) {
          if (!cappedOut) { cappedOut = true; farthestDrawnD2 = d2; }
          continue;
        }
        if (cast) sFill[si]++; else fill[si]++;
        const zoom = focalPx > 0 ? Math.max(.65, Math.min(2, focalPx / 1000)) : 1;
        const atlas = variant.atlas;
        t.atlas = !!(atlas?.maps.ready && !cast && useAtlas(Math.sqrt(d2),zoom,variant.hero.atlas!.minDistanceM,!!t.atlas));
        if (atlas && t.atlas) {
          atlas.add(pos,h,(t.x * 7.3 + t.z * 3.1) % 6.283,cam,foliage);
          this.group.userData.atlasTrees++;
          total++;
          continue;
        }
        const lod = t.heroLod = heroLevel(variant.hero, Math.sqrt(d2) / zoom, t.heroLod);
        const pair = variant.buckets[lod + (cast ? 3 : 0)];
        for (const im of pair) {
          im.setMatrixAt(im.count, m4);
          im.setColorAt(im.count++, im === pair[0] ? barkTint : foliage);
        }
        heroCounts[lod]++;
        total++;
        continue;
      }
      if (cands[ci].shadow) {
        const idx = sFill[si];
        this.sets[si].shadowMeshes.forEach((im, mi) => {
          im.setMatrixAt(idx, m4);
          im.setColorAt(idx, mi > 0 ? foliage : barkTint);
        });
        sFill[si]++; total++;
      } else {
        if (fill[si] >= maxCap) {
          if (!cappedOut) { cappedOut = true; farthestDrawnD2 = d2; }
          continue;
        }
        const set = this.sets[si];
        const idx = fill[si]++;
        set.meshes[0].setMatrixAt(idx, m4);
        set.meshes[0].setColorAt(idx, barkTint);
        if (set.meshes[1]) {
          t.flat = !!set.far && useFlatFronds(Math.sqrt(d2), h, set.v.error!, focalPx, !!t.flat);
          const leaves = t.flat ? set.far! : set.meshes[1];
          const slot = t.flat ? set.farCount++ : idx - set.farCount;
          leaves.setMatrixAt(slot, m4);
          leaves.setColorAt(slot, foliage);
        }
        total++;
      }
    }
    // The true drawn envelope: every tree closer than the first one the caps skipped is in 3D. No 120 m floor (that claimed coverage the caps never drew,
    // leaving card-less, tree-less holes). The shared ring (syncEnvelope) takes the smallest envelope of all fields and drives cards + 3D fades together.
    const actualR = cappedOut ? Math.min(R, Math.sqrt(farthestDrawnD2)) : R;
    this.coverR = actualR - ENV_LAG;
    syncEnvelope();
    for (let i = 0; i < this.sets.length; i++) {
      this.sets[i].atlas?.finish();
      for (const pair of this.sets[i].buckets) for (const im of pair) {
        im.visible = im.count > 0;
        if (im.visible) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
      const scCount = sFill[i];
      for (const im of this.sets[i].shadowMeshes) {
        im.count = scCount;
        im.visible = scCount > 0;
        if (scCount > 0) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
      const set = this.sets[i];
      const far = set.far;
      if (far) {
        far.count = set.farCount;
        far.visible = far.count > 0;
        if (far.visible) {
          far.instanceMatrix.needsUpdate = true;
          if (far.instanceColor) far.instanceColor.needsUpdate = true;
        }
      }
      for (const im of set.meshes) {
        const c = im === set.meshes[0] ? fill[i] : fill[i] - set.farCount;
        im.count = c;
        im.visible = c > 0;
        if (c > 0) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
    }
    this.count = total; groveChanged();
    this.group.userData.flatTrees = this.sets.reduce((n,s) => n + s.farCount, 0);
  }
}
