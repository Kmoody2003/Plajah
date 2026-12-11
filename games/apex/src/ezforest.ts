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
import { getDerivedLeafPbrMaps } from './botanicalTextures';

function triMeshToWebGLGeo(m: IndexedTriMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
  if (m.normals) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.normals), 3));
  if (m.uvs) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uvs), 2));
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

interface Variant { conifer: boolean; bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null; barkType: string; leafType: string; width: number }
const PRESETS: [boolean, string, number][] = [
  [true, 'Pine Large', 11], [true, 'Pine Medium', 37],
  [false, 'Oak Medium', 61], [false, 'Ash Medium', 71], [false, 'Aspen Medium', 83],
];
let VARIANTS: Variant[] | null = null;
function makeVariants(): Variant[] {
  if (VARIANTS) return VARIANTS;
  VARIANTS = [];
  const isMidGpu = typeof window !== 'undefined' && (window as unknown as { perfTier?: string }).perfTier !== 'high';
  const activePresets: [boolean, string, number][] = isMidGpu
    ? [[true, 'Pine Large', 11], [false, 'Oak Medium', 61], [false, 'Ash Medium', 71]]
    : PRESETS;
  for (const [conifer, preset, seed] of activePresets) {
    try {
      const t = new Tree();
      t.loadPreset(preset);
      t.options.seed = seed;
      const o = t.options as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      // Keep bark trunk/boughs lean (low tube segments) while preserving FULL lush leafy canopies:
      // ez-tree spawns leaves ONLY on the terminal branch level, so when clamping levels 3->2 we boost leaf count & size to keep crowns thick!
      const origLevels = typeof o.branch.levels === 'number' ? o.branch.levels : 2;
      const clampedLevels = Math.min(origLevels, 2);
      if (typeof o.branch.levels === 'number') o.branch.levels = clampedLevels;
      if (o.branch.children) {
        for (const k of Object.keys(o.branch.children)) {
          o.branch.children[k] = Math.max(3, Math.round(o.branch.children[k] * (origLevels > clampedLevels ? 0.82 : 0.72)));
        }
      }
      for (const k of Object.keys(o.branch.sections)) o.branch.sections[k] = Math.max(2, Math.round(o.branch.sections[k] * 0.48));
      for (const k of Object.keys(o.branch.segments)) o.branch.segments[k] = Math.max(3, Math.round(o.branch.segments[k] * 0.42));
      if (o.leaves) {
        const levelBoost = origLevels > clampedLevels ? 1.85 : 1.05;
        o.leaves.count = Math.max(22, Math.round(o.leaves.count * levelBoost));
        if (typeof o.leaves.size === 'number') o.leaves.size *= origLevels > clampedLevels ? 1.92 : 1.38;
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
      VARIANTS.push({ conifer, bark, leaves, barkType: o.bark.type === 'oak' || o.bark.type === 'willow' ? 'oak' : o.bark.type === 'birch' ? 'birch' : 'pine', leafType: o.leaves?.type ?? 'oak', width: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / h });
    } catch (e) { console.warn('[trees] variant failed', preset, e); }
  }
  // Fold in Plajah's own Space-Colonization botanical species (with 3D crown normal transfer!)
  // so Apex's Great Lakes forests share the unified Plajah vegetation catalog alongside ez-tree!
  const PLAYKIT_APEX_SPECIES: Array<[string, number]> = isMidGpu
    ? [['nordic-spruce', 107], ['fable-ancient-oak', 307], ['autumn-maple', 409]]
    : [
        ['nordic-spruce', 107],
        ['coastal-windswept-cedar', 211],
        ['fable-ancient-oak', 307],
        ['autumn-maple', 409],
      ];
  for (const [speciesId, seed] of PLAYKIT_APEX_SPECIES) {
    try {
      const grown = buildPlaykitGrownTreeVariantMeshes(speciesId, seed, 78);
      if (!grown) continue;
      VARIANTS.push({
        conifer: grown.conifer,
        bark: triMeshToWebGLGeo(grown.bark),
        leaves: triMeshToWebGLGeo(grown.leaves),
        barkType: grown.barkType,
        leafType: grown.leafType,
        width: grown.widthRatio,
      });
    } catch (e) { console.warn('[trees] playkit species failed', speciesId, e); }
  }
  return VARIANTS;
}

const LEAF_GREEN: Record<string, number> = { pine: 0x265c28, oak: 0x347222, ash: 0x3c7d26, aspen: 0x4e892a };

// One card/3D hand-over ring shared by EVERY tree field. The sprite cards (forest and street trees share card materials and one uNearR) dissolve inside
// the ring, so the ring must never reach past what ANY field has actually drawn in 3D: it is the smallest drawn envelope of all fields, minus a lag buffer
// for the distance the camera covers between instance refreshes. Before this, only the forest field set the ring; in the city the street-tree field hit its
// instance cap well inside it, so street trees between the two radii had neither a card nor a 3D tree and blinked in and out as the cap shifted.
const ENV_BAND = 26;           // width of the dithered cross-fade (card band uNearR-12..uNearR+14, 3D band E-26..E)
const ENV_LAG = 12;            // camera travel allowed between instance refreshes (update() refreshes at least every 10 m)
const ENV_MIN = 60;
const liveFields = new Set<EzTreeField>();
let envelope = NEAR_R;
function syncEnvelope(): void {
  let target = Infinity;
  for (const f of liveFields) target = Math.min(target, f.coverR);
  if (!Number.isFinite(target)) return;
  target = Math.max(ENV_MIN, target);
  // shrink at once (never leave a hole), grow gently (no visible jump of the hand-over ring)
  envelope = target < envelope ? target : envelope + (target - envelope) * 0.35;
  cardLodUniforms.uNearR.value = envelope - 14;
  const tslCtx = getRegionTslContext();
  if (tslCtx) tslCtx.foliage.uNearR.value = envelope - 14;
  for (const f of liveFields) f.setFade(envelope - ENV_BAND, envelope);
}
/** leaf: an optional per-tree leaf colour (hex), e.g. a street in autumn; it multiplies the leaf material like the usual tint */
interface Pt { x: number; z: number; conifer: boolean; k: number; s: number; leaf?: number }

export class EzTreeField {
  readonly group = new THREE.Group();
  count = 0;
  private grid = new Map<number, Pt[]>();
  private cell = 80;
  private sets: { v: Variant; meshes: THREE.InstancedMesh[] }[] = [];
  private last = new THREE.Vector2(1e9, 1e9);
  private accT = 0;
  private uTime = { value: 0 };
  private uWind = { value: 0.3 };
  private uFadeStart = { value: NEAR_R - 26 };
  private uFadeEnd = { value: NEAR_R };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private tslU: { uTime: any; uWind: any; uFadeStart: any; uFadeEnd: any } | null = null;
  private cap = 360;
  private effRadius = NEAR_R;
  private effCap = 360;
  private effTotalCap = 720;
  /** radius inside which this field is guaranteed to have every tree drawn in 3D (minus the lag buffer); read by syncEnvelope */
  coverR = NEAR_R - ENV_LAG;
  private conIndices: number[] = [];
  private broIndices: number[] = [];
  private _fill: number[] = [];
  private _cands: { t: Pt; d2: number; si: number }[] = [];
  private _m4 = new THREE.Matrix4();
  private _q = new THREE.Quaternion();
  private _up = new THREE.Vector3(0, 1, 0);
  private _col = new THREE.Color();
  private _pos = new THREE.Vector3();
  private _sc = new THREE.Vector3();

  constructor(pts: number[][], private hAt: (x: number, z: number) => number, private exag: () => number, syncCardLod = true) {
    void syncCardLod;             // every field now takes part in the shared card hand-over ring (syncEnvelope)
    // these instances move with the camera: the static SpatialCuller / chunkInstanced must never index them (a stale bounding sphere hid whole tree sets)
    this.group.userData.dynamicInstanced = true;
    const variants = makeVariants();
    if (!variants.length) throw new Error('no tree variants');
    for (const p of pts) {
      const k = Math.floor(p[0] / this.cell) * 4096 + Math.floor(p[1] / this.cell);
      let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); }
      a.push({ x: p[0], z: p[1], conifer: !!p[2], k: p[3], s: p[4] ?? 1, leaf: p[5] });
    }
    const sway = (m: THREE.Material, key: string): void => {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.uTime; sh.uniforms.uWind = this.uWind;
        sh.uniforms.uFadeStart = this.uFadeStart; sh.uniforms.uFadeEnd = this.uFadeEnd;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime, uWind, uFadeStart, uFadeEnd;\nvarying float vTreeH;\nvarying float vCrownAO;\nvarying float vTreeRand;\nvarying float vTreeFade;')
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
          float camD = distance(cameraPosition.xz, ib.xz);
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
            vec3 warmTint = vec3(1.10, 1.04, 0.84);
            vec3 coolTint = vec3(0.84, 1.02, 0.90);
            diffuseColor.rgb *= mix(coolTint, warmTint, vTreeRand) * mix(0.74, 1.12, smoothstep(0.18, 0.95, vCrownAO * 0.65 + vTreeH * 0.35));`)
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
            float aoCrown = mix(0.64, 1.04, clamp(vCrownAO * 0.60 + vTreeH * 0.48, 0.0, 1.0));
            reflectedLight.indirectDiffuse *= aoCrown;
            #if NUM_DIR_LIGHTS > 0
            {
              vec3 lDir = directionalLights[0].direction;
              float backRaw = clamp(dot(normalize(vViewPosition), -lDir), 0.0, 1.0);
              float back = backRaw * backRaw * backRaw;
              float topMask = 0.38 + 0.62 * vTreeH;
              vec3 sssTint = diffuseColor.rgb * vec3(1.32, 1.24, 0.62);
              reflectedLight.directDiffuse += sssTint * directionalLights[0].color * (0.08 + 0.56 * back) * topMask * aoCrown;
              // diffuse transmission through the leaf: the side facing away from the sun (the crown's underside seen from the road) glows
              // yellow-green with light passed through, plus a small daylight floor, so no leaf goes near-black
              float transK = clamp(dot(-normal, lDir), 0.0, 1.0);
              reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.95, 1.12, 0.52) * directionalLights[0].color * (0.03 + 0.12 * transK);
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
      m.customProgramCacheKey = () => 'ezsway-' + key + '-v6';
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
    for (const v of variants) {
      let bm = barkMatByType.get(v.barkType);
      if (!bm) {
        if (tslCtx && this.tslU) {
          bm = createApexEzTreeTslMaterial({
            kind: 'bark',
            map: tex(`${v.barkType}_color_1k.jpg`, true),
            normalMap: tex(`${v.barkType}_normal_1k.jpg`, false),
            roughnessMap: tex(`${v.barkType}_roughness_1k.jpg`, false),
            colorHex: 0xa69e94,
            roughness: 0.92,
            uTime: this.tslU.uTime,
            uWind: this.tslU.uWind,
            uFadeStart: this.tslU.uFadeStart,
            uFadeEnd: this.tslU.uFadeEnd,
            fU: tslCtx.foliage,
            gi: tslCtx.gi,
          }) as unknown as THREE.Material;
        } else {
          const wbm = new THREE.MeshStandardMaterial({ map: tex(`${v.barkType}_color_1k.jpg`, true), normalMap: tex(`${v.barkType}_normal_1k.jpg`, false), normalScale: new THREE.Vector2(1.45, 1.45), roughnessMap: tex(`${v.barkType}_roughness_1k.jpg`, false), roughness: 0.92, metalness: 0, color: 0xa69e94 });
          sway(wbm, 'bark');
          bm = wbm;
        }
        barkMatByType.set(v.barkType, bm);
      }
      const meshes: THREE.InstancedMesh[] = [];
      const mkim = (g: THREE.BufferGeometry, m: THREE.Material): THREE.InstancedMesh => { const im = new THREE.InstancedMesh(g, m, this.cap); im.count = 0; im.visible = false; im.frustumCulled = false; im.castShadow = false; im.userData.dynamicInstanced = true; this.group.add(im); meshes.push(im); return im; };
      mkim(v.bark, bm);
      if (v.leaves) {
        let lm = leafMatByType.get(v.leafType);
        if (!lm) {
          const leafUrl = TEX + `${v.leafType}_color.png`;
          const leafPbr = getDerivedLeafPbrMaps(leafUrl, 2.8);
          if (tslCtx && this.tslU) {
            lm = createApexEzTreeTslMaterial({
              kind: 'leaf',
              map: tex(`${v.leafType}_color.png`, true),
              roughnessMap: leafPbr.roughnessMap,
              colorHex: LEAF_GREEN[v.leafType] ?? 0x3d722a,
              roughness: 0.52,
              alphaTest: 0.36,
              uTime: this.tslU.uTime,
              uWind: this.tslU.uWind,
              uFadeStart: this.tslU.uFadeStart,
              uFadeEnd: this.tslU.uFadeEnd,
              fU: tslCtx.foliage,
              gi: tslCtx.gi,
            }) as unknown as THREE.Material;
          } else {
            const wlm = new THREE.MeshStandardMaterial({
              map: tex(`${v.leafType}_color.png`, true),
              normalMap: leafPbr.normalMap,
              normalScale: new THREE.Vector2(1.3, 1.3),
              roughnessMap: leafPbr.roughnessMap,
              alphaTest: 0.36,
              side: THREE.DoubleSide,
              roughness: 0.56,
              metalness: 0,
              color: new THREE.Color(LEAF_GREEN[v.leafType] ?? 0x3d722a).multiplyScalar(1.85),
            });
            sway(wlm, 'leaf');
            lm = wlm;
          }
          leafMatByType.set(v.leafType, lm);
        }
        mkim(v.leaves, lm);
      }
      const si = this.sets.length;
      if (v.conifer) this.conIndices.push(si); else this.broIndices.push(si);
      this.sets.push({ v, meshes });
    }
    this._fill = this.sets.map(() => 0);
    this.group.frustumCulled = false;
    liveFields.add(this);
  }

  /** 3D trees: full inside `start`, dithered out by `end` (the complement of the card band) */
  setFade(start: number, end: number): void {
    const s = Math.max(0, start);
    this.uFadeStart.value = s; this.uFadeEnd.value = end;
    if (this.tslU) { this.tslU.uFadeStart.value = s; this.tslU.uFadeEnd.value = end; }
  }

  setWind(w: number): void {
    this.uWind.value = w;
    if (this.tslU) this.tslU.uWind.value = w;
  }
  setQuality(scale: number): void {
    const s = Math.max(0.25, Math.min(1, scale));
    const nr = NEAR_R * (0.48 + 0.52 * s);
    // Global 3D tree budget across active variants (cards seamlessly fill beyond nr): lush nearby groves & street trees under iGPU triangle budget!
    const totalCap = s >= 0.90 ? 640 : Math.max(105, Math.round(70 + 220 * s));
    const nc = Math.min(this.cap, Math.max(24, Math.ceil(totalCap * 0.36)));
    if (Math.abs(nr - this.effRadius) > 4 || Math.abs(nc - this.effCap) > 12 || Math.abs(totalCap - this.effTotalCap) > 20) {
      this.effRadius = nr;
      this.effCap = nc;
      this.effTotalCap = totalCap;
      this.last.set(1e9, 1e9);
      // the next update() measures the real drawn envelope; until then never claim more than the new radius
      this.coverR = Math.min(this.coverR, nr - ENV_LAG);
      syncEnvelope();
    }
  }

  update(dt: number, cam: THREE.Vector3): void {
    this.uTime.value += dt;
    if (this.tslU) this.tslU.uTime.value = this.uTime.value;
    this.accT += dt;
    const moved = Math.hypot(cam.x - this.last.x, cam.z - this.last.y);
    // Update immediately on first frame, then every 6.0 m / 280 ms (prevents WebGPU 54-mesh matrix upload stutter), and at least every 10 m of travel so
    // the instance set never lags the hand-over ring by more than ENV_LAG at speed
    if (this.last.x < 1e8 && moved < 10.0 && (this.accT < 0.28 || moved < 6.0)) return;
    this.accT = 0; this.last.set(cam.x, cam.z);
    const R = this.effRadius, R2 = R * R, c0 = Math.floor((cam.x - R) / this.cell), c1 = Math.floor((cam.x + R) / this.cell), d0 = Math.floor((cam.z - R) / this.cell), d1 = Math.floor((cam.z + R) / this.cell);
    const con = this.conIndices, bro = this.broIndices;
    const fill = this._fill; fill.fill(0);
    const maxCap = this.effCap;
    const m4 = this._m4, q = this._q, up = this._up, col = this._col, pos = this._pos, sc = this._sc;
    const ex = this.exag();
    // Collect candidates within radius and sort nearest-first: guarantees nearby trees NEVER pop out or get evicted when grid cells shift!
    const cands = this._cands;
    cands.length = 0;
    for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
      const a = this.grid.get(cx * 4096 + cz); if (!a) continue;
      for (let j = 0; j < a.length; j++) {
        const t = a[j];
        const dx = t.x - cam.x, dz = t.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R2) continue;
        const pool = t.conifer ? con : bro;
        if (!pool.length) continue;
        const hash = ((t.x * 31 + t.z * 17) % 1 + 1) % 1;
        const si = pool[Math.floor(hash * pool.length) % pool.length];
        cands.push({ t, d2, si });
      }
    }
    cands.sort((a, b) => a.d2 - b.d2);
    let total = 0;
    let farthestDrawnD2 = R2;
    let cappedOut = false;
    for (let ci = 0; ci < cands.length; ci++) {
      const { t, d2, si } = cands[ci];
      if (total >= this.effTotalCap) {
        if (!cappedOut) { cappedOut = true; farthestDrawnD2 = d2; }
        break;
      }
      if (fill[si] >= maxCap) {
        if (!cappedOut) { cappedOut = true; farthestDrawnD2 = d2; }
        continue;
      }
      const h = (t.conifer ? 14 + t.k * 8 : 10 + t.k * 6) * t.s;
      q.setFromAxisAngle(up, (t.x * 7.3 + t.z * 3.1) % 6.283);
      pos.set(t.x, this.hAt(t.x, t.z) * ex - 0.1, t.z); sc.set(h, h, h);
      m4.compose(pos, q, sc);
      const tint = 0.8 + (((t.x * 13.1 + t.z * 5.7) % 1 + 1) % 1) * 0.35;
      const idx = fill[si];
      this.sets[si].meshes.forEach((im, mi) => { im.setMatrixAt(idx, m4); im.setColorAt(idx, mi > 0 && t.leaf !== undefined ? col.setHex(t.leaf).multiplyScalar(tint) : col.setScalar(tint)); });
      fill[si]++; total++;
    }
    // The true drawn envelope: every tree closer than the first one the caps skipped is in 3D. No 120 m floor (that claimed coverage the caps never drew,
    // leaving card-less, tree-less holes). The shared ring (syncEnvelope) takes the smallest envelope of all fields and drives cards + 3D fades together.
    const actualR = cappedOut ? Math.min(R, Math.sqrt(farthestDrawnD2)) : R;
    this.coverR = actualR - ENV_LAG;
    syncEnvelope();
    for (let i = 0; i < this.sets.length; i++) {
      const c = fill[i];
      for (const im of this.sets[i].meshes) {
        im.count = c;
        im.visible = c > 0;
        if (c > 0) {
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
        }
      }
    }
    this.count = total;
  }
}
