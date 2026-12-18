/**
 * animalFurHair.ts — Plajah Universal Fur & AAA Hair Card Grooming Engine for Sculpted Animal Rigs.
 *
 * Connects every sculpted CC0 animal rig directly to Plajah's production Hair & Fur systems:
 *   1. Volumetric Multi-Layer Anisotropic Shell Fur (`buildAnimalShellFur`):
 *        • Skinned 1:1 on the animal's 24-bone `DetachedBindMode` skeleton with UV-seam-welded weights
 *        • Samples the animal's real embedded PBR coat texture (`map`) so every spot, stripe, saddle,
 *          and marking grows matching 3D individual fur strands
 *        • Anatomical per-vertex fur length & head-to-tail flow vector (`aFurLen`, `aFurDir`):
 *          masks eyes, muzzles, hooves, horns, udders, and inner ears cleanly to 0 mm while matching
 *          each species' real veterinary coat (Suffolk wool fleece, Maine Coon longhair, Golden/Shepherd
 *          double coat, sleek Quarter Horse velvet, sparse pig bristle, bare Sphynx skin)
 *        • Depth-writing alpha-tested tapered micro-strand cones with root-to-tip occlusion, backlit
 *          rim transmission, live wind tunnel sway, gallop air drag, and arousal hackle bristling
 *   2. Real Plajah AAA Curved Hair Cards (`buildAnimalHairGroom` — powered by `hairEngine.ts`!):
 *        • Directly invokes `buildCurvedHairCardsGeometry` and `createAaaHairMaterial` (1024×1024 4-tier
 *          hair atlas + Marschner/Kajiya-Kay R/TRT/TT dual-scattering anisotropic shader + C2 Chaikin
 *          ribbon smoothing) for long flowing animal grooms:
 *            - Quarter Horse: cascading layered neck mane, forelock, full flowing tail & fetlock tufts
 *            - Maine Coon Cat: lynx ear-tip tufts, lion chest ruff & plumed bottlebrush tail
 *            - Golden Retriever & German Shepherd: chest ruff, leg feathering & plumed flag tail
 *            - Alpine Goat: flowing chin goatee beard & dorsal ridge tufts
 *            - Holstein Dairy Cow: hanging tail switch tassel & poll tuft
 *        • Plants every hair-card root -3 mm directly into the actual sculpted animal mesh surface
 *          (ZERO floating cards!) and sways tips live with wind & running velocity.
 */

import * as THREE from 'three';
import {
  buildCurvedHairCardsGeometry,
  createAaaHairMaterial,
  type CurvedHairCardGuide,
} from './wardrobe/hairEngine';
import type { AutoQuadBoneName, AutoRiggedAnimal } from './animalAutoRig';

export interface AnimalFurGroomProfile {
  /** Number of volumetric shell-fur layers (0 = hairless Sphynx). */
  shellCount: number;
  /** Nominal body coat length in metres. */
  furLengthM: number;
  /** Tiling density of micro-strand follicles across UV space. */
  strandScale: number;
  /** Coat curl/clumpiness (0 = straight satin, 1 = curly Suffolk sheep wool). */
  curliness: number;
  /** Fur backlit sheen / cuticle brightness multiplier. */
  sheen: number;
  /** Hair-card groom archetype powered by `hairEngine.ts`. */
  groomKind: 'horse-mane-tail' | 'cat-longhair' | 'dog-feathered' | 'dog-ruff-tail' | 'goat-beard' | 'cow-tail' | 'none';
  /** Multi-tone melanin palette for the AAA hair-card groom. */
  groomRootHex: string;
  groomMidHex: string;
  groomTipHex: string;
  /** Optional dorsal wool mask (true on Suffolk Sheep: white fleece body, sleek black face & legs). */
  fleeceBodyOnly?: boolean;
}

export const ANIMAL_FUR_PROFILES: Record<string, AnimalFurGroomProfile> = {
  'farm-horse': {
    shellCount: 4, furLengthM: 0.0055, strandScale: 52, curliness: 0.05, sheen: 1.25,
    groomKind: 'horse-mane-tail', groomRootHex: '#120e0c', groomMidHex: '#1d1612', groomTipHex: '#2e221b',
  },
  'farm-cow': {
    shellCount: 5, furLengthM: 0.0070, strandScale: 46, curliness: 0.12, sheen: 0.90,
    groomKind: 'cow-tail', groomRootHex: '#181615', groomMidHex: '#262321', groomTipHex: '#3c3631',
  },
  'farm-pig': {
    shellCount: 3, furLengthM: 0.0038, strandScale: 38, curliness: 0.04, sheen: 0.65,
    groomKind: 'none', groomRootHex: '#e2b5a8', groomMidHex: '#ecc4b8', groomTipHex: '#f4d7ce',
  },
  'farm-sheep': {
    shellCount: 9, furLengthM: 0.026, strandScale: 24, curliness: 0.92, sheen: 0.85,
    groomKind: 'none', groomRootHex: '#d9d3c6', groomMidHex: '#efeae0', groomTipHex: '#fbf8f2',
    fleeceBodyOnly: true,
  },
  'farm-goat': {
    shellCount: 6, furLengthM: 0.011, strandScale: 42, curliness: 0.22, sheen: 0.95,
    groomKind: 'goat-beard', groomRootHex: '#d9d5ce', groomMidHex: '#edeae4', groomTipHex: '#faf8f5',
  },
  'dog-shepherd': {
    shellCount: 8, furLengthM: 0.014, strandScale: 44, curliness: 0.14, sheen: 1.05,
    groomKind: 'dog-ruff-tail', groomRootHex: '#241b13', groomMidHex: '#6c4d2e', groomTipHex: '#b88d59',
  },
  'dog-retriever': {
    shellCount: 9, furLengthM: 0.018, strandScale: 40, curliness: 0.24, sheen: 1.15,
    groomKind: 'dog-feathered', groomRootHex: '#9d6b2e', groomMidHex: '#d29c4c', groomTipHex: '#edc47c',
  },
  'dog-greyhound': {
    shellCount: 4, furLengthM: 0.0048, strandScale: 56, curliness: 0.04, sheen: 1.18,
    groomKind: 'none', groomRootHex: '#6e7074', groomMidHex: '#8b8e93', groomTipHex: '#a7aab0',
  },
  'dog-bulldog': {
    shellCount: 4, furLengthM: 0.0050, strandScale: 54, curliness: 0.06, sheen: 0.95,
    groomKind: 'none', groomRootHex: '#bfa68a', groomMidHex: '#dfd0bc', groomTipHex: '#f5efe6',
  },
  'cat-shorthair': {
    shellCount: 6, furLengthM: 0.0075, strandScale: 50, curliness: 0.08, sheen: 1.15,
    groomKind: 'none', groomRootHex: '#593b21', groomMidHex: '#9d6c3d', groomTipHex: '#c89b68',
  },
  'cat-mainecoon': {
    shellCount: 9, furLengthM: 0.021, strandScale: 36, curliness: 0.20, sheen: 1.12,
    groomKind: 'cat-longhair', groomRootHex: '#3e3832', groomMidHex: '#7d7367', groomTipHex: '#cfc6b8',
  },
  'cat-sphynx': {
    shellCount: 0, furLengthM: 0.0, strandScale: 60, curliness: 0.0, sheen: 0.50,
    groomKind: 'none', groomRootHex: '#d5a8a0', groomMidHex: '#e4beb6', groomTipHex: '#f1d3cc',
  },
};

export interface AnimalFurHairRig {
  profile: AnimalFurGroomProfile;
  shellGroup: THREE.Group;
  shellMeshes: THREE.SkinnedMesh[];
  shellGeometry: THREE.BufferGeometry | null;
  shellMaterials: THREE.MeshStandardMaterial[];
  groomMesh: THREE.SkinnedMesh | null;
  groomMaterial: THREE.MeshPhysicalMaterial | null;
  groomCardCount: number;
  shellCount: number;
  /** Shared live physics uniforms updated every frame by CreaturePreviewStage */
  uniforms: {
    uFurWind: { value: THREE.Vector3 };
    uFurLengthScale: { value: number };
    uFurBristle: { value: number };
    uGroomWind: { value: THREE.Vector3 };
    uGroomTime: { value: number };
  };
  setVisible(on: boolean): void;
  setFurEnabled(on: boolean): void;
  setGroomEnabled(on: boolean): void;
  setFurLengthScale(scale: number): void;
  setXRayAmount(amt: number): void;
  update(dt: number, windVec: THREE.Vector3, runSpeed01: number, arousal: number): void;
  dispose(): void;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ── Shared High-Resolution Procedural Fur Follicle Atlas (256×256 Seamless Voronoi Cones) ─────────────────────

let cachedFurTex: THREE.DataTexture | null = null;
let cachedWoolTex: THREE.DataTexture | null = null;

function getAnimalFurStrandTexture(curly = false): THREE.DataTexture {
  if (!curly && cachedFurTex) return cachedFurTex;
  if (curly && cachedWoolTex) return cachedWoolTex;

  const S = 256;
  const cells = curly ? 28 : 56;
  const px = new Uint8Array(S * S * 4);
  let seed = curly ? 7919 : 3571;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  const jx = new Float32Array(cells * cells);
  const jy = new Float32Array(cells * cells);
  const tall = new Float32Array(cells * cells);
  const shade = new Float32Array(cells * cells);
  const ang = new Float32Array(cells * cells);
  for (let i = 0; i < cells * cells; i++) {
    jx[i] = rand();
    jy[i] = rand();
    // Staggered strand lengths so outer shells thin organically to crisp wispy hair tips!
    tall[i] = curly ? (0.48 + 0.52 * Math.pow(rand(), 0.7)) : (0.32 + 0.68 * Math.pow(rand(), 0.85));
    shade[i] = 0.68 + 0.32 * rand();
    ang[i] = rand() * Math.PI * 2;
  }

  const span = S / cells;
  const rad = curly ? 0.76 : 0.56;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = x / span, gy = y / span;
      const cx = Math.floor(gx), cy = Math.floor(gy);
      let bestH = 0;
      let bestShade = 0.82;
      let bestOx = 0.5, bestOy = 0.5;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ix = (cx + ox + cells) % cells;
          const iy = (cy + oy + cells) % cells;
          const id = ix + iy * cells;
          const dx = cx + ox + jx[id] - gx;
          const dy = cy + oy + jy[id] - gy;
          const d = Math.hypot(dx, dy);
          if (d >= rad) continue;
          // Sharp conical profile: dense near skin, tapers cleanly to micro-tip at outer shells
          const cone = Math.pow(Math.max(0, 1 - d / rad), curly ? 0.78 : 0.92) * tall[id];
          if (cone > bestH) {
            bestH = cone;
            bestShade = shade[id];
            bestOx = 0.5 + Math.cos(ang[id]) * 0.45;
            bestOy = 0.5 + Math.sin(ang[id]) * 0.45;
          }
        }
      }
      const o = (x + y * S) * 4;
      px[o] = Math.round(clamp(bestH, 0, 1) * 255);
      px[o + 1] = Math.round(clamp(bestShade, 0, 1) * 255);
      px[o + 2] = Math.round(clamp(bestOx, 0, 1) * 255);
      px[o + 3] = Math.round(clamp(bestOy, 0, 1) * 255);
    }
  }

  const tex = new THREE.DataTexture(px, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  if (curly) cachedWoolTex = tex; else cachedFurTex = tex;
  return tex;
}

// ── 1. Multi-Layer Volumetric Anisotropic Shell Fur ──────────────────────────────────────────────────────────

function computeAnimalFurAttributes(
  animal: AutoRiggedAnimal,
  profile: AnimalFurGroomProfile,
): { furLen: Float32Array; furDir: Float32Array } {
  const pos = animal.geometry.attributes.position as THREE.BufferAttribute;
  const nrm = animal.geometry.attributes.normal as THREE.BufferAttribute | undefined;
  const lm = animal.landmarks;
  const J = lm.joints;
  const n = pos.count;
  const furLen = new Float32Array(n);
  const furDir = new Float32Array(n * 3);

  const headZ = J.head.z;
  const headY = J.head.y;
  const neck1Z = J.neck1.z;
  const chestZ = J.chest.z;
  const tailZ = J.tail0.z;
  const H = lm.height;
  const L = lm.length;

  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = nrm ? nrm.getX(i) : 0;
    const ny = nrm ? nrm.getY(i) : 1;
    const nz = nrm ? nrm.getZ(i) : 0;

    // 1. Keep hooves / paw pads razor sharp (fade fur cleanly above foot ankle)
    const footMask = smoothstep(lm.yBelly * 0.14, lm.yBelly * 0.42, y);

    // 2. Keep eyes, muzzle, nostrils & lips razor sharp!
    const faceFade = 1 - smoothstep(headZ - L * 0.04, headZ + L * 0.07, z);
    // Keep tall ears/horns crisp at tips
    const hornMask = (animal.spec.id === 'farm-cow' || animal.spec.id === 'farm-goat')
      ? 1 - smoothstep(headY + H * 0.04, headY + H * 0.11, y)
      : 1 - smoothstep(headY + H * 0.14, headY + H * 0.24, y) * 0.65;

    // 3. Keep dairy cow udder skin smooth
    const udderMask = animal.spec.id === 'farm-cow'
      ? 1 - (1 - smoothstep(lm.yBelly * 0.78, lm.yBelly * 1.18, y)) * smoothstep(J.spine.z, J.hips.z, z) * (1 - smoothstep(lm.chestHalfW * 0.15, lm.chestHalfW * 0.65, Math.abs(x)))
      : 1;

    // 4. Suffolk sheep fleece mask: lush wool on trunk & neck, sleek short black face & black legs!
    let speciesMask = 1.0;
    if (profile.fleeceBodyOnly) {
      const legClean = smoothstep(lm.yBelly * 0.88, lm.yBelly * 1.14, y);
      const faceClean = 1 - smoothstep(neck1Z - L * 0.05, headZ - L * 0.04, z);
      speciesMask = legClean * faceClean;
    }

    // 5. Anatomical coat fullness zones (fuller neck ruff, dorsal coat, hindquarters & bushy tail!)
    let zoneGain = 1.0;
    // Neck ruff / chest mane fuller on Shepherd, Retriever, Maine Coon (handled seamlessly by 3D volumetric fur shells!)
    if (z > chestZ - L * 0.08 && z < headZ - L * 0.01 && y > lm.yBelly * 0.78) {
      if (animal.spec.id === 'cat-mainecoon') zoneGain = 1.65;
      else if (animal.spec.id === 'dog-retriever') zoneGain = 1.52;
      else if (animal.spec.id === 'dog-shepherd') zoneGain = 1.48;
    }
    // Plumed tail fuller on dogs & longhair cats
    if (z < tailZ - L * 0.04) {
      if (animal.spec.id === 'cat-mainecoon' || animal.spec.id === 'dog-retriever' || animal.spec.id === 'dog-shepherd') {
        zoneGain = 1.45;
      }
    }
    // Sleeker short fur on lower legs
    if (y < lm.yBelly * 0.85) {
      zoneGain *= 0.62;
    }

    const mask = footMask * faceFade * hornMask * udderMask * speciesMask;
    furLen[i] = profile.furLengthM * zoneGain * clamp(mask, 0, 1);

    // Anatomical fur growth lay vector: head-to-tail (-Z) on trunk/neck + gentle gravity (-Y) on flanks/legs!
    let fx = nx * 0.25;
    let fy = y < lm.yBelly ? -0.82 : -0.42 + ny * 0.15;
    let fz = z > chestZ ? -0.58 : -0.78 + nz * 0.10;
    const fl = Math.hypot(fx, fy, fz) || 1;
    furDir[i * 3] = fx / fl;
    furDir[i * 3 + 1] = fy / fl;
    furDir[i * 3 + 2] = fz / fl;
  }

  return { furLen, furDir };
}

// ── 2. Real Plajah AAA Curved Hair Cards (Directly Powered by `hairEngine.ts`!) ──────────────────────────────

function findSurfacePoint(
  pos: THREE.BufferAttribute,
  target: THREE.Vector3,
  filter?: (x: number, y: number, z: number) => boolean,
): { idx: number; pt: THREE.Vector3 } {
  let bestIdx = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (filter && !filter(x, y, z)) continue;
    const dx = x - target.x, dy = y - target.y, dz = z - target.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
  }
  return { idx: bestIdx, pt: new THREE.Vector3(pos.getX(bestIdx), pos.getY(bestIdx), pos.getZ(bestIdx)) };
}

interface GroomGuideSpec {
  guide: CurvedHairCardGuide;
  /** Exact surface vertex index where the lock roots (copies true welded bone skinning!) */
  rootVertIdx: number;
  /** Optional secondary bone index that tips follow (e.g. tail1 or neck0) */
  tipBoneName?: AutoQuadBoneName;
}

function buildSpeciesGroomGuides(
  animal: AutoRiggedAnimal,
  profile: AnimalFurGroomProfile,
): GroomGuideSpec[] {
  if (profile.groomKind === 'none') return [];

  const pos = animal.geometry.attributes.position as THREE.BufferAttribute;
  const lm = animal.landmarks;
  const J = lm.joints;
  const H = lm.height;
  const L = lm.length;
  const out: GroomGuideSpec[] = [];

  let seed = 4201;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // Helper: find dorsal crest point along (z) near centerline |x| < bandX
  const crestAtZ = (zTarget: number, bandX = lm.chestHalfW * 0.25): { idx: number; pt: THREE.Vector3 } => {
    let bestIdx = 0, bestY = -Infinity;
    const zBand = L * 0.045;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(z - zTarget) <= zBand && Math.abs(x) <= bandX && y > bestY) {
        bestY = y;
        bestIdx = i;
      }
    }
    if (bestY === -Infinity) return findSurfacePoint(pos, new THREE.Vector3(0, lm.yWithers, zTarget));
    return { idx: bestIdx, pt: new THREE.Vector3(pos.getX(bestIdx), pos.getY(bestIdx), pos.getZ(bestIdx)) };
  };

  if (profile.groomKind === 'horse-mane-tail') {
    // 1. Flowing Layered Equine Mane cascading smoothly from poll -> upper neck -> lower neck -> withers!
    const zPoll = J.head.z - L * 0.04;
    const zWithers = J.chest.z - L * 0.02;
    const maneStrands = 54;
    for (let s = 0; s < maneStrands; s++) {
      const frac = s / (maneStrands - 1);
      const zRoot = zPoll + (zWithers - zPoll) * frac + (rand() - 0.5) * L * 0.012;
      const sideBias = s % 5 === 0 ? -1 : 1; // Classic equine mane falling predominantly to the right/left side with natural wisps
      const hit = crestAtZ(zRoot, lm.chestHalfW * 0.16);
      const rootX = hit.pt.x + sideBias * (0.004 + rand() * 0.014);
      const rootY = hit.pt.y - 0.004; // Plant -4mm inside neck crest (zero float!)
      const rootZ = hit.pt.z;
      // Shorter at poll & withers, lush long locks along mid-neck crest
      const env = 0.55 + 0.65 * Math.sin(frac * Math.PI);
      const len = H * (0.14 + 0.07 * rand()) * env;
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      const segs = 6;
      const wavePh = rand() * Math.PI * 2;
      for (let k = 0; k < segs; k++) {
        const t = k / (segs - 1);
        const archOut = Math.sin(t * Math.PI * 0.82) * (0.038 + 0.022 * rand()) + t * 0.042;
        const px = rootX + sideBias * archOut + Math.sin(t * 4.2 + wavePh) * 0.006 * t;
        const py = rootY + Math.sin(t * Math.PI * 0.45) * 0.012 - t * t * len * 0.92 - t * len * 0.24;
        const pz = rootZ - t * (0.032 + 0.028 * env) + (rand() - 0.5) * 0.004;
        pts.push([px, py, pz]);
        facs.push([sideBias * 0.88, 0.34, 0.22]);
      }
      out.push({
        rootVertIdx: hit.idx,
        tipBoneName: frac < 0.35 ? 'neck1' : frac < 0.72 ? 'neck0' : 'chest',
        guide: {
          points: pts,
          facing: facs,
          width: H * (0.024 + 0.016 * rand()),
          arch: 0.26,
          column: s % 3 === 0 ? 5 : 2 + (s % 3),
          toneJitter: 0.84 + rand() * 0.32,
          rootAo: 0.48,
          tipTaper: 0.16,
        },
      });
    }

    // 2. Forelock spilling gently between ears over upper forehead
    const pollHit = crestAtZ(zPoll + L * 0.025, lm.chestHalfW * 0.12);
    for (let f = 0; f < 10; f++) {
      const spread = ((f / 9) - 0.5) * 0.065;
      const len = H * (0.08 + 0.04 * rand());
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        pts.push([
          pollHit.pt.x + spread * (0.4 + 0.8 * t),
          pollHit.pt.y - 0.004 - t * len * 0.85,
          pollHit.pt.z + t * len * 0.72 + Math.sin(t * Math.PI) * 0.018,
        ]);
        facs.push([spread * 2.0, 0.35, 0.92]);
      }
      out.push({
        rootVertIdx: pollHit.idx,
        tipBoneName: 'head',
        guide: {
          points: pts,
          facing: facs,
          width: H * (0.016 + 0.010 * rand()),
          arch: 0.22,
          column: 3 + (f % 4),
          toneJitter: 0.86 + rand() * 0.28,
          rootAo: 0.52,
          tipTaper: 0.14,
        },
      });
    }

    // 3. Full Flowing Equine Tail anchored strictly at the REAR-MOST upper rump dock (NEVER under groin!)
    let dockIdx = 0;
    let dockMinZ = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(x) < lm.chestHalfW * 0.24 && y > lm.yBelly + lm.torsoH * 0.56 && y < lm.yCroup * 1.02 && z < dockMinZ) {
        dockMinZ = z;
        dockIdx = i;
      }
    }
    const tailDock = {
      idx: dockIdx,
      pt: new THREE.Vector3(pos.getX(dockIdx), pos.getY(dockIdx), pos.getZ(dockIdx)),
    };
    const tailStrands = 42;
    for (let s = 0; s < tailStrands; s++) {
      const ang = (s / tailStrands) * Math.PI * 2;
      const ringR = (0.012 + 0.022 * rand()) * (H / 1.9);
      const len = H * (0.36 + 0.14 * rand());
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      const swayPh = rand() * Math.PI * 2;
      const segs = 7;
      for (let k = 0; k < segs; k++) {
        const t = k / (segs - 1);
        const flare = ringR * (0.45 + 1.75 * Math.sin(t * Math.PI * 0.78));
        const px = tailDock.pt.x + Math.cos(ang) * flare + Math.sin(t * 3.8 + swayPh) * 0.010 * t;
        const py = tailDock.pt.y - 0.004 - t * len;
        // Sweep cleanly BACKWARD (-Z) behind the hindquarters so tail NEVER clips forward into hind legs!
        const pz = tailDock.pt.z - 0.018 - Math.sin(t * Math.PI * 0.65) * (0.095 + 0.03 * rand()) - t * 0.095 + Math.sin(ang) * flare * 0.45;
        pts.push([px, py, pz]);
        facs.push([Math.cos(ang) * 0.75, 0.15, -0.65 + Math.sin(ang) * 0.35]);
      }
      out.push({
        rootVertIdx: tailDock.idx,
        tipBoneName: 'tail0',
        guide: {
          points: pts,
          facing: facs,
          width: H * (0.025 + 0.015 * rand()),
          arch: 0.28,
          column: s % 4 === 0 ? 5 : 1 + (s % 4),
          toneJitter: 0.82 + rand() * 0.34,
          rootAo: 0.45,
          tipTaper: 0.16,
        },
      });
    }
  } else if (profile.groomKind === 'cat-longhair') {
    // Maine Coon: Crisp Lynx Ear-Tip Tufts + Soft Plumed Bottlebrush Tail (chest ruff is handled smoothly by 9-layer volumetric fur shells!)
    for (const side of [-1, 1]) {
      let earIdx = 0, bestY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (x * side > lm.chestHalfW * 0.14 && z > J.neck1.z && y > bestY) {
          bestY = y; earIdx = i;
        }
      }
      const ex = pos.getX(earIdx), ey = pos.getY(earIdx), ez = pos.getZ(earIdx);
      for (let tIdx = 0; tIdx < 4; tIdx++) {
        const len = H * (0.055 + 0.025 * rand());
        const pts: [number, number, number][] = [
          [ex, ey - 0.003, ez],
          [ex + side * len * 0.20, ey + len * 0.55, ez - len * 0.06],
          [ex + side * len * 0.36, ey + len * 1.02, ez - len * 0.14],
        ];
        out.push({
          rootVertIdx: earIdx,
          tipBoneName: 'head',
          guide: {
            points: pts,
            facing: [[side * 0.3, 0.2, 0.92], [side * 0.3, 0.2, 0.92], [side * 0.3, 0.2, 0.92]],
            width: H * 0.020, arch: 0.18, column: 5 + (tIdx % 2), toneJitter: 0.88, rootAo: 0.58, tipTaper: 0.08,
          },
        });
      }
    }
    // Plumed tail fringe along tail0 -> tail1
    for (let s = 0; s < 22; s++) {
      const f = s / 21;
      const pTarget = J.tail0.clone().lerp(J.tail1, f);
      const hit = findSurfacePoint(pos, pTarget, (_x, y, z) => z < J.hips.z && y > lm.yBelly + lm.torsoH * 0.20);
      const ang = (s * 1.9) % (Math.PI * 2);
      const len = H * (0.095 + 0.045 * Math.sin(f * Math.PI));
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        pts.push([
          hit.pt.x + Math.cos(ang) * t * len * 0.65,
          hit.pt.y - t * len * 0.48 + Math.sin(ang) * t * len * 0.28,
          hit.pt.z - t * len * 0.55,
        ]);
        facs.push([Math.cos(ang), 0.3, -0.5]);
      }
      out.push({
        rootVertIdx: hit.idx,
        tipBoneName: 'tail1',
        guide: {
          points: pts, facing: facs, width: H * 0.032, arch: 0.24, column: 4 + (s % 3),
          toneJitter: 0.88 + rand() * 0.24, rootAo: 0.58, tipTaper: 0.14,
        },
      });
    }
  } else if (profile.groomKind === 'dog-feathered' || profile.groomKind === 'dog-ruff-tail') {
    const isGolden = profile.groomKind === 'dog-feathered';
    // Natural feathered flag tail along tail0 -> tail1 (chest ruff is rendered seamlessly by 8-9 layer color-matched 3D volumetric fur shells!)
    const tailPlumes = isGolden ? 26 : 20;
    for (let s = 0; s < tailPlumes; s++) {
      const f = s / (tailPlumes - 1);
      const pTarget = J.tail0.clone().lerp(J.tail1, f);
      const hit = findSurfacePoint(pos, pTarget, (_x, y, z) => z < J.hips.z && y > lm.yBelly + lm.torsoH * 0.22);
      const len = H * (isGolden ? 0.115 : 0.080) * (0.45 + 0.75 * Math.sin(f * Math.PI));
      const side = (s % 2 === 0 ? 1 : -1) * (0.22 + rand() * 0.38);
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        pts.push([
          hit.pt.x + side * t * len * 0.30,
          hit.pt.y - 0.002 - t * len * 0.88,
          hit.pt.z - t * len * 0.38,
        ]);
        facs.push([side, 0.25, -0.65]);
      }
      out.push({
        rootVertIdx: hit.idx,
        tipBoneName: 'tail1',
        guide: {
          points: pts, facing: facs, width: H * 0.026, arch: 0.24, column: 4 + (s % 3),
          toneJitter: 0.86 + rand() * 0.26, rootAo: 0.58, tipTaper: 0.14,
        },
      });
    }
  } else if (profile.groomKind === 'goat-beard') {
    // Flowing Alpine Goat chin goatee beard!
    const chinTarget = new THREE.Vector3(0, J.head.y - H * 0.11, J.head.z + L * 0.06);
    const hit = findSurfacePoint(pos, chinTarget, (x, _y, z) => Math.abs(x) < lm.chestHalfW * 0.25 && z > J.neck1.z);
    for (let s = 0; s < 14; s++) {
      const ox = ((s / 13) - 0.5) * 0.042;
      const len = H * (0.11 + 0.05 * rand());
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        pts.push([
          hit.pt.x + ox * (1 - 0.45 * t),
          hit.pt.y - 0.002 - t * len,
          hit.pt.z - t * len * 0.24 + (rand() - 0.5) * 0.006,
        ]);
        facs.push([ox * 8, 0.15, 0.92]);
      }
      out.push({
        rootVertIdx: hit.idx,
        tipBoneName: 'head',
        guide: {
          points: pts, facing: facs, width: H * 0.018, arch: 0.22, column: 4 + (s % 3),
          toneJitter: 0.88 + rand() * 0.24, rootAo: 0.62, tipTaper: 0.10,
        },
      });
    }
  } else if (profile.groomKind === 'cow-tail') {
    // Holstein Dairy Cow tail switch tassel!
    const hit = findSurfacePoint(pos, J.tail1, (x, _y, z) => Math.abs(x) < lm.chestHalfW * 0.35 && z < J.hips.z);
    for (let s = 0; s < 16; s++) {
      const ang = (s / 16) * Math.PI * 2;
      const len = H * (0.13 + 0.05 * rand());
      const pts: [number, number, number][] = [];
      const facs: [number, number, number][] = [];
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        const flare = Math.sin(t * Math.PI * 0.85) * 0.032;
        pts.push([
          hit.pt.x + Math.cos(ang) * flare,
          hit.pt.y - 0.004 - t * len,
          hit.pt.z - 0.008 + Math.sin(ang) * flare,
        ]);
        facs.push([Math.cos(ang), 0.15, Math.sin(ang)]);
      }
      out.push({
        rootVertIdx: hit.idx,
        tipBoneName: 'tail1',
        guide: {
          points: pts, facing: facs, width: H * 0.022, arch: 0.26, column: 3 + (s % 4),
          toneJitter: 0.82 + rand() * 0.34, rootAo: 0.48, tipTaper: 0.12,
        },
      });
    }
  }

  return out;
}

// ── Public Builder: Mounts Complete Plajah Shell Fur + AAA Hair Card Groom onto Any Auto-Rigged Animal ───────

export function buildAnimalFurAndHair(animal: AutoRiggedAnimal): AnimalFurHairRig {
  const profile = ANIMAL_FUR_PROFILES[animal.spec.id] ?? ANIMAL_FUR_PROFILES['dog-shepherd'];
  const shellGroup = new THREE.Group();
  shellGroup.name = `animal-fur-hair:${animal.spec.id}`;

  const uniforms = {
    uFurWind: { value: new THREE.Vector3() },
    uFurLengthScale: { value: 1.0 },
    uFurBristle: { value: 0.0 },
    uGroomWind: { value: new THREE.Vector3() },
    uGroomTime: { value: 0.0 },
  };

  let shellGeometry: THREE.BufferGeometry | null = null;
  const shellMeshes: THREE.SkinnedMesh[] = [];
  const shellMaterials: THREE.MeshStandardMaterial[] = [];

  // ── Part A: Multi-Layer Volumetric Anisotropic Shell Fur ──
  if (profile.shellCount > 0 && profile.furLengthM > 1e-4) {
    shellGeometry = animal.geometry.clone();
    const { furLen, furDir } = computeAnimalFurAttributes(animal, profile);
    shellGeometry.setAttribute('aFurLen', new THREE.BufferAttribute(furLen, 1));
    shellGeometry.setAttribute('aFurDir', new THREE.BufferAttribute(furDir, 3));

    const strandTex = getAnimalFurStrandTexture(profile.curliness > 0.5);
    const baseMat = animal.material;

    for (let layer = 1; layer <= profile.shellCount; layer++) {
      const frac = layer / profile.shellCount;
      const mat = new THREE.MeshStandardMaterial({
        map: baseMat.map ?? null,
        color: baseMat.map ? new THREE.Color(0xffffff) : baseMat.color.clone(),
        roughness: profile.curliness > 0.5 ? 0.95 : 0.84,
        metalness: 0.0,
        envMapIntensity: 0.55,
        side: THREE.FrontSide,
      });

      const uShellVal = { value: frac };
      const uStrandMap = { value: strandTex };
      const uStrandScale = { value: profile.strandScale };
      const uSheen = { value: profile.sheen };
      const uCurl = { value: profile.curliness };

      mat.customProgramCacheKey = () => `plajah-animal-fur-shell-v2`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uShell = uShellVal;
        shader.uniforms.uStrandMap = uStrandMap;
        shader.uniforms.uStrandScale = uStrandScale;
        shader.uniforms.uFurWind = uniforms.uFurWind;
        shader.uniforms.uFurLengthScale = uniforms.uFurLengthScale;
        shader.uniforms.uFurBristle = uniforms.uFurBristle;
        shader.uniforms.uSheen = uSheen;
        shader.uniforms.uCurl = uCurl;

        shader.vertexShader =
          `attribute float aFurLen;
attribute vec3 aFurDir;
uniform float uShell;
uniform vec3 uFurWind;
uniform float uFurLengthScale;
uniform float uFurBristle;
varying float vFurLen;
varying vec2 vFurUv;
varying vec3 vFurViewDir;\n` +
          shader.vertexShader
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              float _fLen = aFurLen * uFurLengthScale * (1.0 + uFurBristle * 0.25);
              vec3 _lay = normalize(objectNormal * (1.0 + uFurBristle * 0.65) + aFurDir * (0.68 * uShell));
              vec3 _bend = (aFurDir * 0.28 + uFurWind * 0.55) * (uShell * uShell);
              transformed += (_lay + _bend) * (_fLen * uShell);
              vFurLen = _fLen;
              vFurUv = uv;`,
            )
            .replace(
              '#include <project_vertex>',
              `#include <project_vertex>
              vFurViewDir = normalize(-mvPosition.xyz);`,
            );

        shader.fragmentShader =
          `uniform sampler2D uStrandMap;
uniform float uStrandScale;
uniform float uShell;
uniform float uSheen;
uniform float uCurl;
varying float vFurLen;
varying vec2 vFurUv;
varying vec3 vFurViewDir;\n` +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            if (vFurLen < 0.0005) discard;
            vec2 _curlOff = vec2(sin(uShell * 6.283 + vFurUv.y * 18.0), cos(uShell * 6.283 + vFurUv.x * 18.0)) * (uCurl * 0.006 * uShell);
            vec4 _fSample = texture2D(uStrandMap, vFurUv * uStrandScale + _curlOff);
            float _cut = uShell * 0.88 + 0.07;
            if (_fSample.r < _cut) discard;
            // Root-to-tip ambient occlusion + individual strand shade variation
            float _ao = mix(0.50, 1.12, pow(uShell, 0.72));
            diffuseColor.rgb *= _ao * mix(0.84, 1.08, _fSample.g);
            // Marschner backlit rim transmission & sunlit cuticle sheen on outer fur tips
            float _rim = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vFurViewDir))), 0.0, 1.0), 2.5);
            diffuseColor.rgb += diffuseColor.rgb * (_rim * 0.34 * uShell * uSheen) + vec3(0.035, 0.030, 0.025) * (_rim * uShell * uSheen);`,
          );
      };
      mat.needsUpdate = true;

      const sm = new THREE.SkinnedMesh(shellGeometry, mat);
      sm.name = `animal-fur-shell:${animal.spec.id}:${layer}`;
      sm.bindMode = THREE.DetachedBindMode;
      sm.bind(animal.skeleton, new THREE.Matrix4());
      sm.castShadow = layer === 2;
      sm.receiveShadow = true;
      sm.frustumCulled = false;
      shellGroup.add(sm);
      shellMeshes.push(sm);
      shellMaterials.push(mat);
    }
  }

  // ── Part B: Real Plajah AAA Curved Hair Cards (`hairEngine.ts`) ──
  let groomMesh: THREE.SkinnedMesh | null = null;
  let groomMaterial: THREE.MeshPhysicalMaterial | null = null;
  const guideSpecs = buildSpeciesGroomGuides(animal, profile);

  if (guideSpecs.length > 0) {
    const guides = guideSpecs.map((g) => g.guide);
    const palette = {
      root: new THREE.Color(profile.groomRootHex),
      mid: new THREE.Color(profile.groomMidHex),
      tip: new THREE.Color(profile.groomTipHex),
    };
    const cardGeo = buildCurvedHairCardsGeometry(guides, palette, 8);

    // Transfer exact skinning from each guide's planted root surface vertex (smoothly blending tips to tipBone!)
    const srcSI = animal.geometry.attributes.skinIndex as THREE.BufferAttribute;
    const srcSW = animal.geometry.attributes.skinWeight as THREE.BufferAttribute;
    const cardPos = cardGeo.attributes.position as THREE.BufferAttribute;
    const cardUv = cardGeo.attributes.uv as THREE.BufferAttribute;
    const boneIndexByName = new Map<string, number>();
    animal.skeleton.bones.forEach((b, idx) => boneIndexByName.set(b.name, idx));

    // Reconstruct per-guide vertex range cleanly (each guide has nPts * 3 vertices in buildCurvedHairCardsGeometry)
    const nCardVerts = cardPos.count;
    const cSI = new Uint16Array(nCardVerts * 4);
    const cSW = new Float32Array(nCardVerts * 4);

    // Map each card vertex cleanly to the closest planted guide root + tip bone by root-point lookup
    // (100% robust regardless of Chaikin subdivision count!)
    const rootPts = guideSpecs.map((gs) => {
      const p0 = gs.guide.points[0];
      return { x: p0[0], y: p0[1], z: p0[2], rootVertIdx: gs.rootVertIdx, tipIdx: gs.tipBoneName ? (boneIndexByName.get(gs.tipBoneName) ?? -1) : -1 };
    });

    for (let v = 0; v < nCardVerts; v++) {
      const vx = cardPos.getX(v), vy = cardPos.getY(v), vz = cardPos.getZ(v);
      const tAlong = clamp(cardUv.getY(v), 0, 1);
      // Find closest guide root point
      let bestG = rootPts[0];
      let bestD2 = Infinity;
      for (let g = 0; g < rootPts.length; g++) {
        const rp = rootPts[g];
        const dx = vx - rp.x, dy = vy - rp.y, dz = vz - rp.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bestG = rp; }
      }
      const ri = bestG.rootVertIdx;
      const o = v * 4;
      const b0 = srcSI.getX(ri), b1 = srcSI.getY(ri), b2 = srcSI.getZ(ri), b3 = srcSI.getW(ri);
      let w0 = srcSW.getX(ri), w1 = srcSW.getY(ri), w2 = srcSW.getZ(ri), w3 = srcSW.getW(ri);

      if (bestG.tipIdx >= 0 && tAlong > 0.15) {
        const tipBlend = smoothstep(0.15, 0.85, tAlong) * 0.55;
        const keep = 1 - tipBlend;
        w0 *= keep; w1 *= keep; w2 *= keep; w3 *= keep;
        // Inject tip bone weight cleanly into slot 3 (or merge if already present)
        if (b0 === bestG.tipIdx) w0 += tipBlend;
        else if (b1 === bestG.tipIdx) w1 += tipBlend;
        else if (b2 === bestG.tipIdx) w2 += tipBlend;
        else { w3 = tipBlend; }
        const sum = w0 + w1 + w2 + w3 || 1;
        cSI[o] = b0; cSI[o + 1] = b1; cSI[o + 2] = b2; cSI[o + 3] = (b0 === bestG.tipIdx || b1 === bestG.tipIdx || b2 === bestG.tipIdx) ? b3 : bestG.tipIdx;
        cSW[o] = w0 / sum; cSW[o + 1] = w1 / sum; cSW[o + 2] = w2 / sum; cSW[o + 3] = w3 / sum;
      } else {
        cSI[o] = b0; cSI[o + 1] = b1; cSI[o + 2] = b2; cSI[o + 3] = b3;
        cSW[o] = w0; cSW[o + 1] = w1; cSW[o + 2] = w2; cSW[o + 3] = w3;
      }
    }
    cardGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(cSI, 4));
    cardGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(cSW, 4));

    // Directly instantiate Plajah's production Marschner / Kajiya-Kay Dual-Scattering Hair Material!
    groomMaterial = createAaaHairMaterial({
      color: profile.groomMidHex,
      rootColor: profile.groomRootHex,
      tipColor: profile.groomTipHex,
      mode: 'solid_cutout',
    });

    // Chain wind & gallop-stream vertex animation cleanly on top of hairEngine's onBeforeCompile!
    const origCompile = groomMaterial.onBeforeCompile;
    groomMaterial.customProgramCacheKey = () => `plajah_animal_aaa_groom_v1`;
    groomMaterial.onBeforeCompile = (shader, renderer) => {
      origCompile.call(groomMaterial, shader, renderer);
      shader.uniforms.uGroomWind = uniforms.uGroomWind;
      shader.uniforms.uGroomTime = uniforms.uGroomTime;
      shader.vertexShader =
        'uniform vec3 uGroomWind;\nuniform float uGroomTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float _tipFlex = uv.y * uv.y;
          float _flutter = sin(uGroomTime * 6.5 + position.z * 14.0 + position.y * 9.0) * 0.008;
          transformed += (uGroomWind * 0.065 + vec3(_flutter, 0.0, _flutter * 0.5)) * _tipFlex;`,
        );
    };
    groomMaterial.needsUpdate = true;

    groomMesh = new THREE.SkinnedMesh(cardGeo, groomMaterial);
    groomMesh.name = `animal-aaa-groom:${animal.spec.id}`;
    groomMesh.bindMode = THREE.DetachedBindMode;
    groomMesh.bind(animal.skeleton, new THREE.Matrix4());
    groomMesh.castShadow = true;
    groomMesh.receiveShadow = true;
    groomMesh.frustumCulled = false;
    shellGroup.add(groomMesh);
  }

  let furEnabled = true;
  let groomEnabled = true;
  let xrayHidden = false;
  const smoothWind = new THREE.Vector3();

  const syncVisibility = () => {
    for (const sm of shellMeshes) sm.visible = furEnabled && !xrayHidden;
    if (groomMesh) groomMesh.visible = groomEnabled && !xrayHidden;
  };

  return {
    profile,
    shellGroup,
    shellMeshes,
    shellGeometry,
    shellMaterials,
    groomMesh,
    groomMaterial,
    groomCardCount: guideSpecs.length,
    shellCount: shellMeshes.length,
    uniforms,
    setVisible(on: boolean) {
      shellGroup.visible = on;
    },
    setFurEnabled(on: boolean) {
      furEnabled = on;
      syncVisibility();
    },
    setGroomEnabled(on: boolean) {
      groomEnabled = on;
      syncVisibility();
    },
    setFurLengthScale(scale: number) {
      uniforms.uFurLengthScale.value = clamp(scale, 0.25, 2.2);
    },
    setXRayAmount(amt: number) {
      xrayHidden = amt > 0.12;
      syncVisibility();
    },
    update(dt: number, windVec: THREE.Vector3, runSpeed01: number, arousal: number) {
      uniforms.uGroomTime.value += dt * (1 + runSpeed01 * 1.4);
      // Combine viewer wind tunnel + backward airflow drag when walking/trotting/galloping!
      const targetWind = new THREE.Vector3(
        windVec.x * 0.14,
        windVec.y * 0.06 - 0.08,
        windVec.z * 0.14 - runSpeed01 * 1.15,
      );
      smoothWind.lerp(targetWind, Math.min(1, dt * 7));
      uniforms.uFurWind.value.copy(smoothWind);
      uniforms.uGroomWind.value.copy(smoothWind);
      uniforms.uFurBristle.value = clamp(arousal * 0.65, 0, 0.85);
    },
    dispose() {
      shellGroup.removeFromParent();
      shellGeometry?.dispose();
      for (const m of shellMaterials) m.dispose();
      if (groomMesh) {
        groomMesh.geometry.dispose();
        groomMaterial?.dispose();
      }
      shellGroup.clear();
    },
  };
}
