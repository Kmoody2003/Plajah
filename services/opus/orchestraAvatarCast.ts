// Opus 8.4 — Playkit Character Designer Orchestra Cast, Concert Wardrobe & Live IK Poser.
//
// Hydrates real Plajah Character Designer avatars (`playkit/avatar/*`, `playkit/head/*`,
// `/games/apex/avatar/body.glb`, delighted photographic heads in `/games/apex/avatar/heads/*.webp`,
// photographic body skins, real-size eyes, subsurface scattering + expression wrinkles + blood flow,
// AvatarDresser garments & hair, ContractPoser two-bone IK, and live FACS FaceDriver!) onto the
// Opus 8.4 Concert Hall stage!

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ContractPoser } from '../../playkit/avatar/avatarPoser';
import { DEFAULT_AVATAR, applyBodyShape } from '../../playkit/avatar/bodyKit';
import { applyEyeLook } from '../../playkit/avatar/eyeMaterial';
import { FaceDriver } from '../../playkit/avatar/faceDriver';
import { refineHead } from '../../playkit/avatar/headRefine';
import { fitSkeleton, type BoneDeltas } from '../../playkit/avatar/skeletonFit';
import { HEAD_BASE_URL, SKIN_BASE_URL, applySkinTexture } from '../../playkit/avatar/skinMaterial';
import { LOOKS, LOOK_BY_ID, type Look, type OutfitSelection } from '../../playkit/avatar/wardrobe/catalog';
import { AvatarDresser } from '../../playkit/avatar/wardrobe/dress';
import { warmAaaHairAtlas } from '../../playkit/avatar/wardrobe/hairEngine';
import {
  buildDetailedBow,
  buildDetailedCelloOrBass,
  buildDetailedFlute,
  buildDetailedFrenchHorn,
  buildDetailedTrombone,
  buildDetailedTrumpet,
  buildDetailedTuba,
  buildDetailedViolin,
  buildDetailedWoodwind,
  type InstrumentMaterialPack,
  type SharedInstrumentGeos,
} from './instrumentModels3D';
import { mergeFurShellLayers, mergeSkinnedSameLook } from './stageBatching';
import type { EmotionalStyle, MdCoachingKind } from '../jazz/virtualBandDirector';
import type { OpusRigId } from './types';

const BODY_URL = '/games/apex/avatar/body.glb';
const KIT_URL = '/games/apex/avatar/kit.json';

export type PlaykitMusicianRole =
  | 'violin'
  | 'cello'
  | 'bass'
  | 'flute'
  | 'woodwind'
  | 'horn'
  | 'trumpet'
  | 'trombone'
  | 'tuba'
  | 'piano'
  | 'harp'
  | 'timpani'
  | 'percussion'
  | 'choir'
  | 'conductor';

/**
 * Hero-ordered Character Designer look roster:
 *   • Indices 0..9 are the 10 full photographic delighted turntable-head looks (`lookHeads.json`),
 *     placed front-and-center on Conductor, Concert Grand Pianist, Concertmaster, Principal Cello,
 *     Principal Viola, Violin I/II front desks, and Principal Horn & Trumpet!
 *   • Indices 10..33 cover the remaining 24 fitted Character Designer looks — zero clones across
 *     the entire foreground symphony!
 */
export const ORCHESTRA_PLAYKIT_LOOK_IDS: readonly string[] = [
  // 10 Photographic Delighted Turntable-Head Hero Looks (lookHeads.json)
  'elder-gent',   // 0 — Maestro Conductor (silver hair, spectacles, delighted photo head)
  'counsel',      // 1 — Concert Grand Pianist (featured in Cam 5 Piano Close-Up)
  'city-woman',   // 2 — Concertmaster Violin I (front-most chair in Cam 3 & Cam 7!)
  'suit',         // 3 — Violin I #2
  'maker',        // 4 — Violin I #3
  'outdoorsman',  // 5 — Principal Cello (featured in Cam 4 Soloist Close-Up!)
  'grandmother',  // 6 — Principal Viola
  'trainer',      // 7 — Principal Violin II
  'biker',        // 8 — Principal French Horn
  'weekend-dad',  // 9 — Principal Trumpet
  // 24 Fitted Character Designer Looks (all dressed in Symphony Concert Black)
  'executive',
  'craftsman',
  'minimal',
  'architect',
  'doctor',
  'artist',
  'worker',
  'young-male',
  'field-jacket',
  'weekend',
  'smart-casual',
  'character-woman',
  'character-f1',
  'character-f2',
  'character-m1',
  'runner-f',
  'athletic-woman',
  'athletic-casual',
  'game-avatar',
  'asset-sheet',
  'character-sheet',
  'race-day',
  'race-day-f',
  'pit-crew',
];

const CONCERT_ALLOWED_GEAR = new Set([
  'eyw-octagon',
  'eyw-round-black',
  'eyw-round-rose',
  'eyw-browline',
  'eyw-tortoise',
  'eyw-clear',
  'eyw-navy',
  'earrings-pearl',
  'earrings-gold',
  'watch-steel',
  'watch-gold',
  'watch-black',
]);

/**
 * Static body/sculpt/likeness/soft morph prefixes baked into vertex positions on cast musicians.
 * Every remaining channel (all 37 ARKit/FACS face channels + rigCorrectives) stays LIVE on the
 * body mesh so every Blue Lantern and Opus musician wears the complete Plajah Head Rig!
 */
const STATIC_MORPH_PREFIX = /^(body_|sculpt_|soft_)/;
function isStaticMorph(name: string): boolean {
  return name === 'likeness' || STATIC_MORPH_PREFIX.test(name);
}

interface AvatarTemplate {
  scene: THREE.Group;
  bones: BoneDeltas | null;
}

let templatePromise: Promise<AvatarTemplate | null> | null = null;

/** Load `/games/apex/avatar/body.glb` + `kit.json` once and refine the head topology once globally. */
export function loadOrchestraAvatarTemplate(): Promise<AvatarTemplate | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!templatePromise) {
    templatePromise = (async () => {
      const [gltf, kit] = await Promise.all([
        new GLTFLoader().loadAsync(BODY_URL),
        fetch(KIT_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      gltf.scene.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        if (m.morphTargetInfluences) m.morphTargetInfluences.fill(0);
      });
      gltf.scene.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (m.isSkinnedMesh && (m.geometry.getAttribute('_region') || m.geometry.getAttribute('_REGION'))) {
          refineHead(m, 1);
        }
      });
      return {
        scene: gltf.scene as THREE.Group,
        bones: (kit?.bones ?? null) as BoneDeltas | null,
      };
    })().catch((err) => {
      console.warn('[opus-avatar] Could not load Character Designer body kit:', err);
      return null;
    });
  }
  return templatePromise;
}

const PHOTO_HEAD_IDS_MALE = ['suit', 'biker', 'weekend-dad', 'outdoorsman', 'elder-gent'] as const;
const PHOTO_HEAD_IDS_FEMALE = ['counsel', 'maker', 'trainer', 'grandmother', 'city-woman'] as const;

/**
 * Upgrade any Character Designer look that lacks a turntable photographic head (`!look.head`) so
 * EVERY musician on Blue Lantern 8.9 and Opus 8.4 wears the refined Plajah Head Rig (delighted
 * `.webp` face texture, real eyeballs, expression wrinkles, facial blood flow & 37 FACS channels)
 * instead of an old untextured procedural face — while keeping their distinct body, hair & wardrobe!
 */
export function upgradeLookToPhotoHeadRig(
  base: Look,
  slotIndex: number,
  excludeHeadId?: string,
): Look {
  if (base.head) return base;
  const isFem = (base.body.sex ?? 0.5) < 0.5;
  const rawPool = isFem ? PHOTO_HEAD_IDS_FEMALE : PHOTO_HEAD_IDS_MALE;
  const pool = excludeHeadId ? rawPool.filter((id) => id !== excludeHeadId) : rawPool;
  const donorId = pool[Math.abs(slotIndex) % pool.length] ?? rawPool[0];
  const donor = LOOK_BY_ID.get(donorId);
  if (!donor?.head) return base;
  return {
    ...base,
    skin: donor.skin,
    iris: base.iris ?? donor.iris,
    head: donor.head,
    likeness: donor.likeness ?? base.likeness,
    faceTint: undefined,
    outfit: {
      ...base.outfit,
      // Photo head textures already include realistic brows & facial hair shading; keep 3D hair & gear distinct!
      beard: 'none',
      brows: 'none',
    },
  };
}

/** Pick a Character Designer `Look` for a musician seat (100% upgraded to photographic Head Rigs!). */
export function pickOrchestraLook(slotIndex: number, excludeHeadId?: string): Look {
  const id = ORCHESTRA_PLAYKIT_LOOK_IDS[slotIndex % ORCHESTRA_PLAYKIT_LOOK_IDS.length];
  const base = LOOK_BY_ID.get(id) ?? LOOKS[slotIndex % LOOKS.length]!;
  return upgradeLookToPhotoHeadRig(base, slotIndex, excludeHeadId);
}

/** Transform any Character Designer `Look` into formal Symphony Concert Black while preserving identity. */
export function buildSymphonyConcertOutfit(
  look: Look,
  role: PlaykitMusicianRole,
  slotIndex: number,
): OutfitSelection {
  const isFem = (look.body.sex ?? 0.5) < 0.5;
  const keptGear = (look.outfit.gear ?? []).filter((g) => CONCERT_ALLOWED_GEAR.has(g));
  if (isFem && !keptGear.some((g) => g.startsWith('earrings-')) && slotIndex % 2 === 0) {
    keptGear.push('earrings-pearl');
  }
  if (!isFem && role === 'conductor' && !keptGear.some((g) => g.startsWith('eyw-'))) {
    keptGear.push('eyw-octagon');
  }

  if (role === 'choir') {
    return {
      top: isFem ? 'polo-burgundy' : 'shirt-white',
      outer: 'blazer-black',
      bottom: 'trousers-black',
      feet: isFem ? 'heel-black' : 'loafer-black',
      hair: look.outfit.hair,
      hairColor: look.outfit.hairColor,
      beard: look.outfit.beard,
      brows: look.outfit.brows,
      gear: keptGear,
    };
  }

  if (isFem) {
    const variant = slotIndex % 3;
    return {
      top: variant === 0 ? 'shirt-white' : variant === 1 ? 'blouse-linen' : 'turtle-charcoal',
      outer: 'blazer-black',
      // Formal full-length black concert trousers for all seated/standing symphony musicians
      // (avoids mini-skirt ride-up when seated on concert chairs).
      bottom: 'trousers-black',
      feet: variant === 2 ? 'loafer-black' : 'heel-black',
      hair: look.outfit.hair,
      hairColor: look.outfit.hairColor,
      beard: 'none',
      brows: look.outfit.brows,
      gear: keptGear,
    };
  }

  return {
    top: role === 'conductor' || slotIndex % 4 !== 3 ? 'shirt-white' : 'ls-black',
    outer: 'blazer-black',
    bottom: 'trousers-black',
    feet: 'loafer-black',
    hair: look.outfit.hair,
    hairColor: look.outfit.hairColor,
    beard: look.outfit.beard,
    brows: look.outfit.brows,
    gear: keptGear,
  };
}

/**
 * Bake static body/sculpt/likeness morph weights into the vertex position buffer and drop
 * unneeded morph channels so 25–35 full Playkit Character Designer avatars run smoothly at 60 fps
 * with minimal GPU morph-texture VRAM while keeping full live FACS facial expressions!
 */
function bakeStaticMorphsAndSlimFace(mesh: THREE.Mesh, keepLiveFace: boolean): void {
  const g = mesh.geometry;
  const dict = mesh.morphTargetDictionary;
  const inf = mesh.morphTargetInfluences;
  const morphPos = g.morphAttributes.position as THREE.BufferAttribute[] | undefined;
  if (!dict || !inf || !morphPos || morphPos.length === 0) return;

  const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array;
  const vLen = posArr.length;

  const nextPosAttrs: THREE.BufferAttribute[] = [];
  const nextDict: Record<string, number> = {};
  const nextInf: number[] = [];
  let bakedAny = false;

  for (const [name, idx] of Object.entries(dict)) {
    const attr = morphPos[idx];
    if (!attr) continue;
    const w = inf[idx] ?? 0;

    if (keepLiveFace && !isStaticMorph(name)) {
      nextDict[name] = nextPosAttrs.length;
      nextPosAttrs.push(attr);
      nextInf.push(w);
    } else if (Math.abs(w) > 1e-5) {
      const mArr = attr.array as ArrayLike<number>;
      const lim = Math.min(vLen, mArr.length);
      for (let i = 0; i < lim; i++) {
        posArr[i] += mArr[i] * w;
      }
      bakedAny = true;
    }
  }

  posAttr.needsUpdate = true;
  // Recompute smooth normals on baked garments so shaped jackets/trousers shade cleanly without T-pose facet seams
  if (bakedAny && !keepLiveFace) {
    g.computeVertexNormals();
  }
  if (nextPosAttrs.length > 0) {
    g.morphAttributes.position = nextPosAttrs;
    delete g.morphAttributes.normal;
    mesh.morphTargetDictionary = nextDict;
    mesh.morphTargetInfluences = nextInf;
  } else {
    delete g.morphAttributes.position;
    delete g.morphAttributes.normal;
    mesh.morphTargetDictionary = undefined;
    mesh.morphTargetInfluences = undefined;
  }
  g.morphTargetsRelative = true;
  g.boundingSphere = null;
  g.boundingBox = null;
}

export interface PlaykitMusicianInstance {
  lookId: string;
  lookName: string;
  role: PlaykitMusicianRole;
  rigId: OpusRigId | 'conductor';
  seated: boolean;
  isHero: boolean;
  container: THREE.Group;
  avatarScene: THREE.Group;
  bodyMesh: THREE.SkinnedMesh;
  dresser: AvatarDresser;
  poser: ContractPoser;
  face: FaceDriver;
  /** Instrument mounted to the avatar's chest/root or instrument rig. */
  instrument?: THREE.Object3D;
  /** Pernambuco bow aligned live between rightHand frog and string bridge contact! */
  bow?: THREE.Object3D;
  /** Movable trombone outer brass slide group! */
  slideProp?: THREE.Object3D;
  /** Conductor baton or percussion mallets held in hands! */
  rightHandProp?: THREE.Object3D;
  leftHandProp?: THREE.Object3D;
  /** Cached lookAt world target for FaceDriver gaze. */
  gazeTarget: THREE.Vector3;
  dispose: () => void;
}

export interface PlaykitPoseFrame {
  t: number;
  dt: number;
  beatPh: number;
  energy: number;
  active: boolean;
  applauding: boolean;
  phase: number;
  smoothFingerPos: number;
  smoothBowPos: number;
  smoothSlideExt: number;
  smoothLeftPianoX: number;
  smoothRightPianoX: number;
  smoothTimpaniYaw: number;
  leftPress: number;
  rightPress: number;
  pizzPluck: number;
  spiccatoBounce: number;
  vibrato: number;
  leftStrike: number;
  rightStrike: number;
  conductorFocusYaw: number;
  leadNoteMidi: number | null;
  /** Live spotlight / solo flag for deeper soulful immersion & eye squint. */
  isFeatured?: boolean;
  /** True when this musician is currently serving as Musical Director (MD) coaching the band. */
  isMd?: boolean;
  /** Active Musical Director coaching cue driving nods, smiles, brows & posture. */
  mdCueKind?: MdCoachingKind | null;
  /** Active MD cue emotional intensity (0..1). */
  mdCueIntensity?: number;
  /** Individual virtual musician temperament on stage. */
  emotionalStyle?: EmotionalStyle;
  /** Pitch-accurate trumpet/cornet 3-valve fingering flags (1 = depressed) & string index (0..3). */
  activeValves?: [number, number, number];
  activeStringIndex?: number;
  stringPluckAmp?: number;
  /** 0..1: laying out with nothing to play for a while (a jazz band between parts). A wind player takes the horn off the lips and
   *  holds it low, and everyone listens and moves with the beat. Unset (the concert hall) keeps the instrument at the ready. */
  rest?: number;
  /** Laying out: turn of the body toward whoever this player is listening to (radians, + = to the player's left). */
  restYaw?: number;
  /** 0..1 just before an entry: the breath a player takes with the instrument already up. */
  breathIn?: number;
}

// Reusable scratch vectors (zero per-frame GC churn!)
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _pelvis = new THREE.Vector3();
const _rootPos = new THREE.Vector3();
const _handL = new THREE.Vector3();
const _handR = new THREE.Vector3();
const _footL = new THREE.Vector3();
const _footR = new THREE.Vector3();
const _poleL = new THREE.Vector3();
const _poleR = new THREE.Vector3();
const _kneePole = new THREE.Vector3(0, 1, 0.55);
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _restA = new THREE.Vector3();
const _bowDir = new THREE.Vector3();
const _bowQ = new THREE.Quaternion();
const _negX = new THREE.Vector3(-1, 0, 0);
const _tmpQuat = new THREE.Quaternion();

/** Set by a page that is already in use while musicians walk on (a game's table): each figure is dressed a few milliseconds at a time, `rest` between them.
 *  Left alone, a figure is made in one go (0.5-1.5 s), as behind a loading screen. */
export const musicianPace: { rest: (() => Promise<void>) | null } = { rest: null };

/** Build ONE fully-dressed, photorealistic Playkit Character Designer musician with attached 3D instrument! */
export async function createPlaykitMusicianAvatar(opts: {
  rigId: OpusRigId | 'conductor';
  role: PlaykitMusicianRole;
  seated: boolean;
  slotIndex: number;
  isHero: boolean;
  mats: InstrumentMaterialPack;
  instrGeos: SharedInstrumentGeos;
  /** a particular person instead of the slot's (e.g. a featured singer) */
  look?: Look;
  /** their own clothes instead of concert black */
  outfit?: OutfitSelection;
  /** optional head-look id to exclude from fallback head upgrades (e.g. 'city-woman' for Vesper Hale) */
  excludeHeadId?: string;
}): Promise<PlaykitMusicianInstance | null> {
  const tpl = await loadOrchestraAvatarTemplate();
  if (!tpl) return null;

  const look = opts.look
    ? upgradeLookToPhotoHeadRig(opts.look, opts.slotIndex, opts.excludeHeadId)
    : pickOrchestraLook(opts.slotIndex, opts.excludeHeadId);
  const avatarScene = cloneSkinned(tpl.scene) as THREE.Group;

  // Give EVERY musician their own independent skin & eye materials (never stomp other musicians!)
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: look.skin,
    roughness: 0.52,
    sheen: 0.32,
    sheenRoughness: 0.62,
    specularIntensity: 0.44,
  });
  skinMat.sheenColor.set(look.skin).offsetHSL(0, 0.1, 0.12);

  let bodyMesh: THREE.SkinnedMesh | null = null;
  const eyes: THREE.Mesh[] = [];
  const meshes: THREE.Mesh[] = [];

  avatarScene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = opts.isHero;
    m.receiveShadow = true;
    m.frustumCulled = false;
    if (m.morphTargetDictionary) {
      m.morphTargetInfluences = new Array(Object.keys(m.morphTargetDictionary).length).fill(0);
      meshes.push(m);
    }
    if (/^Eye/.test(m.name) || /^Eye/.test(m.parent?.name ?? '')) {
      // Clear cloned eye material so `applyEyeLook` creates a unique material + gaze uniform per musician!
      m.material = new THREE.MeshStandardMaterial({ color: 0xffffff });
      eyes.push(m);
    } else {
      m.material = skinMat;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh && (m.geometry.getAttribute('_region') || m.geometry.getAttribute('_REGION'))) {
        bodyMesh = m as THREE.SkinnedMesh;
      }
    }
  });

  if (!bodyMesh) return null;

  const sliders: Record<string, number> = {
    ...DEFAULT_AVATAR.sliders,
    ...look.body,
  };

  applyBodyShape(meshes, sliders, look.sculpt);
  fitSkeleton(avatarScene, sliders, tpl.bones);

  const dresser = new AvatarDresser(avatarScene);
  dresser.setLikeness(look.likeness ?? null);
  dresser.hairShape = look.hairShape ?? null;
  dresser.paintedHair = look.head ? look.outfit.hair : null;
  dresser.staticShape = true;          // the shape is baked below (bakeStaticMorphsAndSlimFace)
  dresser.enableSoftBody = false;      // skip unused soft-body jiggle morphs on seated/playing musicians

  const concertOutfit = opts.outfit ?? buildSymphonyConcertOutfit(look, opts.role, opts.slotIndex);
  const rest = musicianPace.rest;
  if (rest) { await warmAaaHairAtlas(rest, 6); await rest(); await dresser.applyPaced(rest, 6, concertOutfit, look.skin, sliders); }
  else dresser.apply(concertOutfit, look.skin, sliders);
  if (!opts.isHero) {
    dresser.springs = null;
    dresser.cloth = null;
  }

  for (const dm of dresser.morphMeshes()) {
    if (!meshes.includes(dm)) meshes.push(dm);
  }
  applyBodyShape(meshes, sliders, look.sculpt);

  // Re-apply eye picture matched to the photo-placed real-size eyeballs!
  applyEyeLook(eyes, {
    iris: look.iris ?? '#5a3a22',
    sclera: look.head?.sclera ?? null,
  });

  // Load photographic body skin + delighted turntable head `.webp` + expression wrinkles + teeth + blood flow!
  if (dresser.map) {
    try {
      await applySkinTexture(
        dresser.map,
        sliders,
        look.skin,
        SKIN_BASE_URL,
        look.faceTint ?? null,
        look.head ?? null,
        HEAD_BASE_URL,
      );
    } catch (err) {
      console.warn(`[opus-avatar] Skin texture fallback for ${look.id}:`, err);
    }
  }

  // Bake static body/sculpt/likeness morphs and strip garment morph textures to keep GPU light & fast!
  avatarScene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    // Shadows from the big shapes only (body, clothes); eyes, soles, jewellery and hair layers add
    // draw calls to the shadow pass without a visible shadow.
    m.castShadow = opts.isHero && (m === bodyMesh || /^garment:/.test(m.name));
    m.receiveShadow = true;
    m.frustumCulled = false;
    bakeStaticMorphsAndSlimFace(m, m === bodyMesh);
  });
  // Hair, brow and beard fur shells: one draw per stack instead of one per layer (up to 32).
  mergeFurShellLayers(avatarScene);
  // Parts that look alike apart from colour (shoes, soles, collars, jewellery): one draw per look.
  mergeSkinnedSameLook(avatarScene, new Set<THREE.Object3D>([bodyMesh, ...eyes]));

  const container = new THREE.Group();
  container.name = `PlaykitMusician:${look.id}:${opts.rigId}`;
  container.add(avatarScene);

  const poser = new ContractPoser(avatarScene);
  const face = new FaceDriver(avatarScene, () => [bodyMesh!]);
  face.life = true;

  // Mount Museum-Grade Pure-Code 3D Orchestral Instruments directly in the musician's frame!
  let instrument: THREE.Object3D | undefined;
  let bow: THREE.Object3D | undefined;
  let slideProp: THREE.Object3D | undefined;
  let rightHandProp: THREE.Object3D | undefined;
  let leftHandProp: THREE.Object3D | undefined;

  if (opts.role === 'violin') {
    const vln = buildDetailedViolin(opts.mats, opts.instrGeos, opts.rigId === 'viola');
    container.add(vln);
    instrument = vln;
    const b = buildDetailedBow(opts.mats, 0.68);
    container.add(b);
    bow = b;
  } else if (opts.role === 'cello' || opts.role === 'bass') {
    const isBass = opts.role === 'bass';
    const cel = buildDetailedCelloOrBass(opts.mats, opts.instrGeos, isBass);
    if (isBass) {
      // Standing bassist: upright bass tilted gently beside left hip (+X)
      cel.position.set(0.32, 0.72, 0.24);
      cel.rotation.set(-0.12, -0.34, 0.14);
    } else {
      // Seated cellist: cello cradled between knees, neck passing left of neck (+X)
      cel.position.set(0.03, 0.64, 0.34);
      cel.rotation.set(-0.34, 0.06, -0.09);
    }
    container.add(cel);
    instrument = cel;
    const b = buildDetailedBow(opts.mats, 0.66);
    container.add(b);
    bow = b;
  } else if (opts.role === 'flute') {
    const fl = buildDetailedFlute(opts.mats);
    // Flip so lipPlate (-0.22) sits near center lips and tube extends to player's RIGHT (-X)!
    fl.rotation.y = Math.PI;
    container.add(fl);
    instrument = fl;
  } else if (opts.role === 'woodwind') {
    const isBassoon = opts.rigId === 'bassoon' || opts.rigId === 'contrabassoon';
    const ww = buildDetailedWoodwind(opts.mats, isBassoon);
    container.add(ww);
    instrument = ww;
  } else if (opts.role === 'horn') {
    const hn = buildDetailedFrenchHorn(opts.mats, opts.instrGeos);
    // Flip horizontally so flared bell points to player's RIGHT (-X) where right hand cups it!
    hn.scale.x = -1;
    container.add(hn);
    instrument = hn;
  } else if (opts.role === 'trumpet') {
    const trp = buildDetailedTrumpet(opts.mats, opts.instrGeos);
    container.add(trp);
    instrument = trp;
  } else if (opts.role === 'trombone') {
    const { group: tbn, slideGroup } = buildDetailedTrombone(opts.mats, opts.instrGeos);
    // Mirror X so rear gooseneck & bell rest cleanly over LEFT shoulder (+X) and slide is on RIGHT (-X)!
    tbn.scale.x = -1;
    container.add(tbn);
    instrument = tbn;
    slideProp = slideGroup;
  } else if (opts.role === 'tuba') {
    const tb = buildDetailedTuba(opts.mats, opts.instrGeos);
    container.add(tb);
    instrument = tb;
  } else if (opts.role === 'conductor') {
    const baton = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0052, 0.44, 6), opts.mats.ivory);
    shaft.rotation.x = Math.PI * 0.5;
    shaft.position.set(0, 0, 0.22);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.055, 6), opts.mats.woodMaple);
    handle.rotation.x = Math.PI * 0.5;
    handle.position.set(0, 0, 0.01);
    baton.add(shaft, handle);
    container.add(baton);
    rightHandProp = baton;
  } else if (opts.role === 'timpani' || opts.role === 'percussion') {
    const makeMallet = () => {
      const m = new THREE.Group();
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.36, 6), opts.mats.woodMaple);
      stick.rotation.x = Math.PI * 0.5;
      stick.position.set(0, 0, 0.17);
      const felt = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), opts.mats.ivory);
      felt.position.set(0, 0, 0.35);
      m.add(stick, felt);
      return m;
    };
    leftHandProp = makeMallet();
    rightHandProp = makeMallet();
    container.add(leftHandProp, rightHandProp);
  } else if (opts.role === 'choir') {
    const folder = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.30, 0.024), opts.mats.ebonyMatte);
    folder.rotation.x = -0.35;
    container.add(folder);
    instrument = folder;
  }

  const dispose = () => {
    face.release();
    dresser.clear();
    avatarScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const matsArr = Array.isArray(m.material) ? m.material : [m.material];
      for (const mt of matsArr) mt?.dispose?.();
    });
  };

  return {
    lookId: look.id,
    lookName: look.name,
    role: opts.role,
    rigId: opts.rigId,
    seated: opts.seated,
    isHero: opts.isHero,
    container,
    avatarScene,
    bodyMesh,
    dresser,
    poser,
    face,
    instrument,
    bow,
    slideProp,
    rightHandProp,
    leftHandProp,
    gazeTarget: new THREE.Vector3(),
    dispose,
  };
}

/** Curl fingers naturally around a bow, neck, piano keys, sax keys, sticks, or baton in the hand's local frame. */
export function curlMusicianFingers(poser: ContractPoser, side: 'left' | 'right', amount: number): void {
  const hand = poser.bones.get(`${side}Hand`);
  if (!hand) return;
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    poser.resetBone(`${side}${f}Proximal`);
    poser.resetBone(`${side}${f}Intermediate`);
    poser.resetBone(`${side}${f}Distal`);
  }
  poser.resetBone(`${side}ThumbProximal`);
  poser.resetBone(`${side}ThumbDistal`);
  hand.updateWorldMatrix(true, false);
  hand.matrixWorld.decompose(_tmpA, _tmpQuat, _tmpB);
  const rootQuat = new THREE.Quaternion();
  poser.root.matrixWorld.decompose(_tmpA, rootQuat, _tmpB);
  _tmpQuat.premultiply(rootQuat.invert());
  const axis = Z_AXIS.clone().applyQuaternion(_tmpQuat);
  const sign = side === 'left' ? -1 : 1;
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    poser.turn(`${side}${f}Proximal`, axis, sign * amount * 1.05);
    poser.turn(`${side}${f}Intermediate`, axis, sign * amount * 0.90);
    poser.turn(`${side}${f}Distal`, axis, sign * amount * 0.62);
  }
  poser.turn(`${side}ThumbProximal`, axis, sign * amount * 0.50);
  poser.turn(`${side}ThumbDistal`, axis, sign * amount * 0.40);
}

/**
 * Pose a Playkit Character Designer musician every frame using real two-bone IK (`ContractPoser`),
 * instrument-accurate kinematics from live MIDI notes, and live FACS facial expressions (`FaceDriver`)!
 */
export function posePlaykitMusician(av: PlaykitMusicianInstance, f: PlaykitPoseFrame): void {
  const { poser, face, role, seated } = av;
  poser.begin();

  const sway = Math.sin(f.t * 1.45 + f.phase) * (0.018 + f.energy * 0.052);
  const lean = f.active ? 0.045 + f.energy * 0.065 : 0.018;
  const rest = f.active ? 0 : Math.max(0, Math.min(1, f.rest ?? 0));
  // the instrument travels on an eased curve; the free hand lets go only once it is well down, and is back first on the way up
  const rs = rest * rest * (3 - 2 * rest);
  const late = Math.max(0, Math.min(1, (rest - 0.45) / 0.5));
  const lateS = late * late * (3 - 2 * late);
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const restYaw = (f.restYaw ?? 0) * rs;
  // a hand on a lowered horn: the grip's place on the instrument, turned with it about its mouthpiece
  const onHorn = (v: THREE.Vector3, px: number, py: number, pz: number, rx: number, ox: number, oy: number, oz: number): THREE.Vector3 =>
    v.set(px + ox, py + oy * Math.cos(rx) - oz * Math.sin(rx), pz + oy * Math.sin(rx) + oz * Math.cos(rx)).sub(_rootPos);

  // 1. Base seated vs standing posture (root space: +X = left, -X = right, +Z = forward, +Y = up!)
  if (seated) {
    const seatY = role === 'piano' ? 0.545 : 0.515;
    _pelvis.set(0, seatY, role === 'piano' ? 0.02 : 0.0);
    poser.turn('hips', X_AXIS, -0.06);
    poser.turn('spine', X_AXIS, lean - rs * 0.05);
    if (restYaw) poser.turn('spine', Y_AXIS, restYaw * 0.1);
    poser.turn('chest', Z_AXIS, sway);
    poser.turn('neck', X_AXIS, 0.05);

    const hipsPos = poser.pos('hips', _tmpA);
    _rootPos.copy(_pelvis).sub(hipsPos);
    av.avatarScene.position.copy(_rootPos);

    if (role === 'piano') {
      _footL.set(0.11, 0.08, 0.44).sub(_rootPos);
      _footR.set(-0.075, 0.105, 0.52).sub(_rootPos); // Right foot poised on brass damper pedal!
    } else if (role === 'cello') {
      // Wide knees cradling the spruce cello body!
      _footL.set(0.24, 0.08, 0.36).sub(_rootPos);
      _footR.set(-0.24, 0.08, 0.36).sub(_rootPos);
    } else {
      _footL.set(0.13, 0.08, 0.36).sub(_rootPos);
      _footR.set(-0.13, 0.08, 0.36).sub(_rootPos);
    }
    poser.ik('leftUpperLeg', 'leftLowerLeg', 'leftFoot', _footL, _kneePole);
    poser.ik('rightUpperLeg', 'rightLowerLeg', 'rightFoot', _footR, _kneePole);
    poser.turn('leftFoot', X_AXIS, -0.22);
    poser.turn('rightFoot', X_AXIS, -0.22);
  } else {
    av.avatarScene.position.set(0, 0, 0);
    _rootPos.set(0, 0, 0);
    if (role === 'conductor') {
      poser.turn('spine', Y_AXIS, f.conductorFocusYaw * 0.32);
      poser.turn('spine', X_AXIS, 0.05 + f.energy * 0.065 * Math.sin(f.beatPh * 0.5));
      poser.turn('chest', Z_AXIS, sway * 0.8);
    } else if (role === 'timpani' || role === 'percussion') {
      poser.turn('spine', Y_AXIS, f.smoothTimpaniYaw * 0.72);
      poser.turn('chest', X_AXIS, 0.08 + (f.leftStrike + f.rightStrike) * 0.04);
    } else {
      poser.turn('spine', X_AXIS, lean * 0.7);
      if (restYaw) poser.turn('spine', Y_AXIS, restYaw * 0.12);
      poser.turn('chest', Z_AXIS, sway * 0.85);
      if (rs > 0) {
        // standing and listening: the weight goes from one leg to the other, and a foot keeps the time
        poser.turn('hips', Z_AXIS, Math.sin(f.t * 0.23 + f.phase * 2.1) * 0.03 * rs);
        const tap = Math.max(0, Math.sin(f.beatPh + f.phase * 0.3));
        poser.turn(f.phase % 2 < 1 ? 'rightFoot' : 'leftFoot', X_AXIS, -tap * tap * (0.1 + f.energy * 0.1) * rs);
      }
    }
  }

  // Head & breathing upper-body emotional groove!
  const style = f.emotionalStyle ?? 'soulful-sway';
  const styleMult = style === 'fiery-expressive' ? 1.32 : style === 'soulful-sway' ? 1.15 : style === 'smiling-pocket' ? 1.08 : 0.82;
  const featBoost = f.isFeatured ? 1.25 : 1.0;
  const mdCue = f.mdCueKind ?? null;
  const mdAmt = f.mdCueIntensity ?? 0;
  // Natural rhythmic pocket nod (2 & 4 feel on groove, lyrical phrase lift on peaks) + MD coaching nods
  const beatNod = Math.sin(f.beatPh + f.phase * 0.4) * (0.045 + f.energy * 0.055) * styleMult;
  const mdNod = f.isMd && mdCue
    ? (mdCue === 'count-in' || mdCue === 'dig-in' || mdCue === 'open-up'
      ? Math.sin(f.beatPh * 2) * 0.085 * Math.max(0.45, mdAmt)
      : Math.sin(f.beatPh) * 0.055 * Math.max(0.4, mdAmt))
    : 0;
  const headPitch = f.active
    ? (role === 'piano' ? 0.20 + (f.leftPress + f.rightPress) * 0.03 + beatNod * 0.55 : 0.05 + beatNod * 0.75 + mdNod)
    : 0.03 + mdNod * 0.5 + rest * (0.02 + beatNod * 0.95);
  const headTilt = f.active
    ? Math.sin(f.t * 1.15 + f.phase) * (0.04 + f.energy * 0.075) * styleMult * featBoost
    : Math.sin(f.t * 0.6 + f.phase) * 0.025 + rest * Math.sin(f.beatPh * 0.5 + f.phase) * (0.03 + f.energy * 0.04);
  poser.turn('head', X_AXIS, headPitch);
  poser.turn('head', Z_AXIS, headTilt);
  // (the turn is mostly neck and head: the hands are on an instrument that stays in front of the body)
  if (restYaw) { poser.turn('neck', Y_AXIS, restYaw * 0.38); poser.turn('head', Y_AXIS, restYaw * 0.5); }
  // waiting for the next part: the shoulders ride the half-time pulse
  if (rest > 0) poser.turn('chest', Z_AXIS, Math.sin(f.beatPh * 0.5 + f.phase * 0.7) * (0.018 + f.energy * 0.03) * rest);
  // Subtle human breathing chest swell
  poser.turn('upperChest', X_AXIS, Math.sin(f.t * 1.7 + f.phase) * (0.014 + (f.active ? f.energy * 0.022 : 0)) - (f.breathIn ?? 0) * 0.07);

  // Measure live shoulder/head world-in-container reference heights after torso sway!
  const chestP = poser.pos('upperChest', _tmpA).add(_rootPos);
  const headP = poser.pos('head', _tmpB).add(_rootPos);
  const chinY = headP.y - 0.02;
  const mouthY = headP.y + 0.025;
  const mouthZ = headP.z + 0.13;

  // 2. Role-Specific Instrument Mounting + Clavicle-Engaged Two-Bone Arm IK!
  const solveArm = (side: 'left' | 'right', target: THREE.Vector3, pole: THREE.Vector3) => {
    poser.engageClavicle(side, target);
    poser.ik(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, target, pole);
  };
  let fingerCurlL = 0.55;
  let fingerCurlR = 0.55;
  const expr: Record<string, number> = {};
  // where a hand goes when it has let go of the instrument: on the thigh when seated, hanging by the leg when standing
  const hipsY = poser.pos('hips', _restA).y + _rootPos.y;
  const freeHand = (v: THREE.Vector3, side: 1 | -1): THREE.Vector3 =>
    (seated ? v.set(side * 0.15, hipsY + 0.14, 0.27) : v.set(side * 0.25, hipsY - 0.14, 0.05 + Math.sin(f.t * 0.9 + f.phase + side) * 0.012)).sub(_rootPos);
  const toFree = (v: THREE.Vector3, side: 1 | -1, k: number): void => { if (k > 0) v.lerp(freeHand(_restA, side), k); };

  if (role === 'violin') {
    // Violin tucked on LEFT collarbone (+X), neck pointing forward-left!
    const vPosX = chestP.x + 0.145;
    const vPosY = chinY - 0.035;
    const vPosZ = chestP.z + 0.24;
    // laying out: the fiddle comes off the shoulder and stands on the left knee, the bow hangs from the right hand
    const kneeY = hipsY + (seated ? 0.22 : 0.1);
    const vRx = mix(-0.10 + sway * 0.35, -1.22, rs), vRy = mix(0.36, 0.08, rs), vRz = mix(-0.22, 0, rs);
    const iX = mix(vPosX, 0.15, rs), iY = mix(vPosY, kneeY, rs), iZ = mix(vPosZ, 0.3, rs);
    if (av.instrument) {
      av.instrument.position.set(iX, iY, iZ);
      av.instrument.rotation.set(vRx, vRy, vRz);
    }
    // Left hand slides up/down ebony fingerboard (`fp: 0=low nut far out, 1=high bridge closer`)
    const fp = f.smoothFingerPos;
    const neckDist = 0.34 - fp * 0.14;
    const vib = f.vibrato * 0.18;
    _handL.set(
      vPosX + Math.sin(0.36) * neckDist + 0.02,
      vPosY + 0.01 + vib * 0.15,
      vPosZ + Math.cos(0.36) * neckDist,
    ).sub(_rootPos);
    if (rs > 0) _handL.lerp(_restA.set(iX + 0.02, kneeY + 0.25, 0.37).sub(_rootPos), rs);

    // Bridge contact point on strings & Right hand drawing bow perpendicularly across strings!
    const bridgeX = vPosX + Math.sin(0.36) * 0.05;
    const bridgeY = vPosY + 0.055 + f.spiccatoBounce * 0.14;
    const bridgeZ = vPosZ + Math.cos(0.36) * 0.05;
    const bowSweep = f.smoothBowPos; // -1..+1
    const frogX = bridgeX - 0.24 - bowSweep * 0.16 + f.pizzPluck * 0.14;
    const frogY = bridgeY - 0.04 - bowSweep * 0.08 + f.spiccatoBounce * 0.12;
    const frogZ = bridgeZ + 0.14 + bowSweep * 0.08;
    _handR.set(frogX, frogY, frogZ).sub(_rootPos);
    if (rs > 0) _handR.lerp(_restA.set(-0.2, hipsY + (seated ? 0.16 : -0.1), 0.26).sub(_rootPos), rs);

    _poleL.set(0.35, -0.95, 0.15);
    _poleR.set(-0.72, -0.68, -0.10);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    poser.turn('head', Y_AXIS, 0.22 * (1 - rs));
    poser.turn('head', Z_AXIS, 0.14 * (1 - rs));

    // Position the detailed Pernambuco horsehair bow so frog sits RIGHT IN rightHand and hair rides the bridge!
    if (av.bow) {
      const rWorld = poser.pos('rightHand', _tmpA).add(_rootPos);
      _bowDir.set(bridgeX - rWorld.x, bridgeY - rWorld.y, bridgeZ - rWorld.z).normalize();
      if (rs > 0) _bowDir.lerp(_restA.set(0.22, -0.45, 0.86), rs).normalize(); // tip toward the floor in front
      // In `buildDetailedBow`, frog is at +X (`+0.30`) and tip is at `-X` (`-0.34`), so `-X` points along `_bowDir`!
      _bowQ.setFromUnitVectors(_negX, _bowDir);
      av.bow.quaternion.copy(_bowQ);
      av.bow.position.copy(rWorld).addScaledVector(_bowDir, 0.29);
    }
    fingerCurlL = 0.72;
    fingerCurlR = 0.65;
    if (f.active) {
      expr.browInnerUp = Math.min(0.45, f.energy * 0.45);
      expr.eyeSquintLeft = expr.eyeSquintRight = Math.min(0.32, f.energy * 0.30);
    }
  } else if (role === 'cello' || role === 'bass') {
    const isBass = role === 'bass';
    const fp = f.smoothFingerPos;
    const vib = f.vibrato * 0.14;
    if (isBass) {
      _handL.set(0.26, 1.38 - fp * 0.34 + vib * 0.12, 0.26).sub(_rootPos);
      const bx = 0.22, by = 0.80, bz = 0.35;
      const frogX = bx - 0.34 - f.smoothBowPos * 0.16;
      const frogY = by - 0.02 + f.spiccatoBounce * 0.08;
      const frogZ = bz + 0.08;
      _handR.set(frogX, frogY, frogZ).sub(_rootPos);
      if (av.bow) {
        const rWorld = poser.pos('rightHand', _tmpA).add(_rootPos);
        _bowDir.set(bx - rWorld.x, by - rWorld.y, bz - rWorld.z).normalize();
        av.bow.quaternion.setFromUnitVectors(_negX, _bowDir);
        av.bow.position.copy(rWorld).addScaledVector(_bowDir, 0.28);
      }
    } else {
      // Cello fingerboard near left side of chest/neck (+X)
      _handL.set(0.11, 1.10 - fp * 0.28 + vib * 0.12, 0.24 + fp * 0.08).sub(_rootPos);
      const bx = 0.04, by = 0.68, bz = 0.44;
      const frogX = bx - 0.28 - f.smoothBowPos * 0.18 + f.pizzPluck * 0.16;
      const frogY = by + 0.02 + f.spiccatoBounce * 0.10;
      const frogZ = bz + 0.06;
      _handR.set(frogX, frogY, frogZ).sub(_rootPos);
      // laying out: the bow comes off the string and rests across the right knee, the left hand sits on the cello's shoulder
      if (rs > 0) {
        _handR.lerp(_restA.set(-0.27, hipsY + 0.13, 0.3).sub(_rootPos), rs);
        _handL.lerp(_restA.set(0.13, 0.99, 0.23).sub(_rootPos), rs);
      }
      if (av.bow) {
        const rWorld = poser.pos('rightHand', _tmpA).add(_rootPos);
        _bowDir.set(bx - rWorld.x, by - rWorld.y, bz - rWorld.z).normalize();
        if (rs > 0) _bowDir.lerp(_restA.set(0.3, -0.5, 0.8), rs).normalize();
        av.bow.quaternion.setFromUnitVectors(_negX, _bowDir);
        av.bow.position.copy(rWorld).addScaledVector(_bowDir, 0.28);
      }
    }
    _poleL.set(0.75, -0.45, -0.15);
    _poleR.set(-0.78, -0.55, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.browInnerUp = Math.min(0.42, f.energy * 0.42);
      expr.mouthPressLeft = expr.mouthPressRight = Math.min(0.25, f.energy * 0.22);
    }
  } else if (role === 'piano') {
    // Remember: `-pianoMidiToKeyX(midi)` places LOW Bass on `+X` (Left) and HIGH Treble on `-X` (Right)!
    const lx = Math.max(-0.08, Math.min(0.54, -f.smoothLeftPianoX));
    const rx = Math.max(-0.54, Math.min(0.08, -f.smoothRightPianoX));
    const centerShift = (lx + rx) * 0.5;
    poser.turn('chest', Z_AXIS, -centerShift * 0.28);
    poser.turn('head', Y_AXIS, centerShift * 0.42);

    _handL.set(lx, 0.815 - f.leftPress * 0.022, 0.34).sub(_rootPos);
    _handR.set(rx, 0.815 - f.rightPress * 0.022, 0.34).sub(_rootPos);
    // laying out: the hands come off the keys and rest in the lap
    if (rs > 0) {
      _handL.lerp(_restA.set(0.12, 0.665, 0.17).sub(_rootPos), rs);
      _handR.lerp(_restA.set(-0.12, 0.665, 0.17).sub(_rootPos), rs);
    }
    _poleL.set(0.55, -0.82, -0.25);
    _poleR.set(-0.55, -0.82, -0.25);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    fingerCurlL = 0.48 + f.leftPress * 0.32;
    fingerCurlR = 0.48 + f.rightPress * 0.32;
    if (f.active) {
      expr.browInnerUp = Math.min(0.50, f.energy * 0.48);
      expr.eyeSquintLeft = expr.eyeSquintRight = Math.min(0.28, f.energy * 0.26);
    }
  } else if (role === 'conductor') {
    const amp = f.active ? 0.35 + f.energy * 0.65 : 0.05;
    // Right hand (-X) sweeps authentic 4/4 orchestral baton pattern; Left hand (+X) shapes phrasing!
    _handR.set(
      -0.28 + Math.cos(f.beatPh * 0.5) * 0.22 * amp,
      1.34 + Math.sin(f.beatPh) * 0.24 * amp,
      0.44 + Math.sin(f.beatPh * 0.5) * 0.10 * amp,
    ).sub(_rootPos);
    _handL.set(
      0.30 + Math.sin(f.beatPh * 0.25) * 0.14 * amp,
      1.24 + f.energy * 0.26,
      0.38 + f.energy * 0.12,
    ).sub(_rootPos);
    _poleL.set(0.65, -0.70, -0.25);
    _poleR.set(-0.65, -0.70, -0.25);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);

    if (av.rightHandProp) {
      const rh = poser.pos('rightHand', _tmpA).add(_rootPos);
      av.rightHandProp.position.copy(rh);
      av.rightHandProp.rotation.set(
        -0.35 - Math.sin(f.beatPh + 0.4) * 0.45 * amp,
        -0.18 + Math.cos(f.beatPh * 0.5) * 0.35 * amp,
        0,
      );
    }
    if (f.active) {
      expr.browInnerUp = Math.min(0.55, f.energy * 0.55);
      expr.browDownLeft = expr.browDownRight = Math.min(0.35, f.energy * 0.35);
      expr.jawOpen = Math.min(0.18, f.energy * 0.16);
    }
  } else if (role === 'flute') {
    const breath = f.active ? Math.sin(f.t * 2.2 + f.phase) * 0.025 * f.energy : 0;
    const fluteDrop = seated ? 0.5 : 0.42;
    if (av.instrument) {
      // Lip plate sits right at the mouth, tube extends horizontally to player's RIGHT (-X)!
      // laying out: the flute comes down to rest across the lap (held low across the body when standing)
      av.instrument.position.set(-0.22 + rs * 0.1, mouthY - 0.015 + breath - rs * fluteDrop, mouthZ + 0.025 + rs * 0.04);
      av.instrument.rotation.set(0, Math.PI, 0.06 + rs * 0.12);
    }
    _handL.set(-0.08 + rs * 0.1, mouthY - 0.03 + breath - rs * fluteDrop, mouthZ + 0.03 + rs * 0.04).sub(_rootPos);
    _handR.set(-0.32 + rs * 0.1, mouthY - 0.05 + breath - rs * (fluteDrop + 0.03), mouthZ + 0.03 + rs * 0.04).sub(_rootPos);
    _poleL.set(0.45, -0.85, 0.10);
    _poleR.set(-0.70, -0.70, -0.10);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    poser.turn('head', Z_AXIS, -0.08);
    if (f.active) {
      expr.mouthPucker = 0.55;
      expr.mouthFunnel = 0.25;
      expr.mouthRollLower = 0.28;
    }
  } else if (role === 'woodwind') {
    const isBassoon = av.rigId === 'bassoon' || av.rigId === 'contrabassoon';
    const breath = f.active ? Math.sin(f.t * 2.2 + f.phase) * 0.025 * f.energy : 0;
    if (av.instrument) {
      // laying out: the reed leaves the mouth and the instrument is held upright in front of the chest
      av.instrument.position.set(isBassoon ? -0.12 : 0, mouthY - (isBassoon ? 0.32 : 0.26) + breath - rs * 0.3, mouthZ + 0.16 - rs * 0.03);
      av.instrument.rotation.set((isBassoon ? 0.20 : 0.58) - rs * 0.4, 0, isBassoon ? 0.14 : 0);
    }
    _handL.set(isBassoon ? -0.06 : 0.04, mouthY - 0.18 + breath - rs * 0.3, mouthZ + 0.15 - rs * 0.06).sub(_rootPos);
    _handR.set(isBassoon ? -0.15 : -0.04, mouthY - 0.34 + breath - rs * 0.3, mouthZ + 0.22 - rs * 0.15).sub(_rootPos);
    _poleL.set(0.65, -0.75, -0.10);
    _poleR.set(-0.65, -0.75, -0.10);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.mouthPucker = 0.48;
      expr.mouthPressLeft = expr.mouthPressRight = 0.38;
      expr.mouthRollUpper = 0.22;
      expr.mouthRollLower = 0.30;
    }
  } else if (role === 'trumpet') {
    const lift = f.active ? 0.015 + f.energy * 0.035 : 0;
    // In buildDetailedTrumpet, mouthpiece sits at local y = +0.026; offset -0.052 places it squarely on the lips!
    // laying out: the horn comes off the lips and is held at the chest, bell down
    // laying out: the horn comes right down to the belt in the left hand, bell at the floor; the right hand lets go
    const trpX = rs * 0.07;
    const trpY = mix(mouthY - 0.052 + lift * 0.35, chestP.y - (seated ? 0.3 : 0.36), rs), trpZ = mix(mouthZ + 0.16, chestP.z + 0.15, rs), trpRx = -lift * 1.1 + rs * 1.1;
    if (av.instrument) {
      av.instrument.position.set(trpX, trpY, trpZ);
      av.instrument.rotation.set(trpRx, 0, 0);
    }
    onHorn(_handL, trpX, trpY, trpZ, rs * 1.1, 0.05, -0.025, 0.03);
    onHorn(_handR, trpX, trpY, trpZ, rs * 1.1, -0.05, 0.012, 0.04);
    toFree(_handR, -1, lateS);
    _poleL.set(0.65, -0.70, -0.15);
    _poleR.set(-0.65, -0.70, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.mouthPressLeft = expr.mouthPressRight = 0.65;
      expr.mouthPucker = 0.35;
      expr.mouthRollUpper = 0.25;
      expr.mouthRollLower = 0.25;
      face.exertion = Math.min(0.65, f.energy * 0.65);
    }
  } else if (role === 'horn') {
    const lift = f.active ? 0.02 + f.energy * 0.04 : 0;
    if (av.instrument) {
      av.instrument.position.set(-0.04, mouthY - 0.16 + lift - rest * 0.2, mouthZ + 0.14);
      av.instrument.rotation.set(-lift, -0.22, 0);
    }
    _handL.set(0.08, mouthY - 0.15 + lift - rest * 0.2, mouthZ + 0.16).sub(_rootPos);
    _handR.set(-0.20, mouthY - 0.24 + lift - rest * 0.2, mouthZ + 0.10).sub(_rootPos);
    _poleL.set(0.65, -0.70, -0.15);
    _poleR.set(-0.65, -0.75, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.mouthPressLeft = expr.mouthPressRight = 0.55;
      expr.mouthRollLower = 0.24;
      face.exertion = Math.min(0.5, f.energy * 0.5);
    }
  } else if (role === 'trombone') {
    const lift = f.active ? 0.015 + f.energy * 0.035 : 0;
    // laying out: off the lips, the slide closed and pointing at the floor in front of the feet
    const tbnX = rs * 0.06;
    const tbnY = mix(mouthY - 0.048 + lift * 0.25, chestP.y - (seated ? 0.2 : 0.26), rs), tbnZ = mix(mouthZ + 0.12, chestP.z + 0.14, rs), tbnRx = rs * 1.22;
    if (av.instrument) {
      av.instrument.position.set(tbnX, tbnY, tbnZ);
      av.instrument.rotation.set(-lift * 1.0 + tbnRx, 0, 0);
    }
    const slideZ = f.smoothSlideExt * 0.44 * (1 - rs);
    if (av.slideProp) av.slideProp.position.z = slideZ;
    // Left hand supports bell brace (+X); Right hand physically grips & extends the brass slide (-X)!
    onHorn(_handL, tbnX, tbnY, tbnZ, tbnRx, 0.06, -0.02, 0.04);
    onHorn(_handR, tbnX, tbnY, tbnZ, tbnRx, -0.04, -0.02, 0.12 + slideZ);
    toFree(_handR, -1, lateS);
    _poleL.set(0.65, -0.72, -0.15);
    _poleR.set(-0.65, -0.72, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.mouthPressLeft = expr.mouthPressRight = 0.58;
      expr.mouthRollUpper = 0.22;
      face.exertion = Math.min(0.55, f.energy * 0.55);
    }
  } else if (role === 'tuba') {
    if (av.instrument) {
      av.instrument.position.set(0.02, chestP.y - 0.08, chestP.z + 0.26);
    }
    _handL.set(0.20, chestP.y - 0.08, chestP.z + 0.26).sub(_rootPos);
    _handR.set(-0.12, chestP.y - 0.04, chestP.z + 0.30).sub(_rootPos);
    toFree(_handR, -1, lateS); // laying out: the valve hand comes off and rests on the thigh
    _poleL.set(0.70, -0.65, -0.15);
    _poleR.set(-0.70, -0.65, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      expr.mouthPucker = 0.42;
      face.exertion = Math.min(0.6, f.energy * 0.6);
    }
  } else if (role === 'harp') {
    const pitchNorm = f.leadNoteMidi != null ? Math.max(0, Math.min(1, (f.leadNoteMidi - 36) / 60)) : 0.5;
    const sweepZ = 0.24 + (pitchNorm - 0.5) * 0.16;
    const sweepY = 0.96 + (pitchNorm - 0.5) * 0.24;
    _handL.set(0.14, sweepY - 0.06, sweepZ + 0.06).sub(_rootPos);
    _handR.set(-0.14, sweepY + 0.04, sweepZ).sub(_rootPos);
    _poleL.set(0.72, -0.58, -0.15);
    _poleR.set(-0.72, -0.58, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    fingerCurlL = 0.35;
    fingerCurlR = 0.35;
  } else if (role === 'timpani' || role === 'percussion') {
    _handL.set(0.18, 1.06 + (1 - f.leftStrike) * 0.20, 0.42).sub(_rootPos);
    _handR.set(-0.18, 1.06 + (1 - f.rightStrike) * 0.20, 0.42).sub(_rootPos);
    _poleL.set(0.65, -0.70, -0.20);
    _poleR.set(-0.65, -0.70, -0.20);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (av.leftHandProp) {
      av.leftHandProp.position.copy(poser.pos('leftHand', _tmpA).add(_rootPos));
      av.leftHandProp.rotation.set(0.28 + f.leftStrike * 0.55, 0.08, 0);
    }
    if (av.rightHandProp) {
      av.rightHandProp.position.copy(poser.pos('rightHand', _tmpA).add(_rootPos));
      av.rightHandProp.rotation.set(0.28 + f.rightStrike * 0.55, -0.08, 0);
    }
  } else if (role === 'choir') {
    const lift = f.active ? 0.04 + f.energy * 0.06 : 0;
    if (av.instrument) {
      av.instrument.position.set(0, 1.12 + lift, 0.32);
    }
    _handL.set(0.14, 1.08 + lift, 0.30).sub(_rootPos);
    _handR.set(-0.14, 1.08 + lift, 0.30).sub(_rootPos);
    _poleL.set(0.65, -0.72, -0.15);
    _poleR.set(-0.65, -0.72, -0.15);
    solveArm('left', _handL, _poleL);
    solveArm('right', _handR, _poleR);
    if (f.active) {
      const sing = 0.25 + f.energy * 0.55;
      expr.jawOpen = sing * 0.72;
      expr.mouthFunnel = sing * 0.45;
      expr.mouthLowerDownLeft = expr.mouthLowerDownRight = sing * 0.32;
      expr.browInnerUp = sing * 0.35;
    }
  }

  curlMusicianFingers(poser, 'left', fingerCurlL);
  curlMusicianFingers(poser, 'right', fingerCurlR);

  // 2b. Deep Human Emotional Performance Engine across all 37 live ARKit/FACS channels + facial flush!
  const cl01 = (v: number) => Math.max(0, Math.min(1, v));
  const mergeE = (key: string, val: number) => {
    const v = cl01(val);
    if (v > (expr[key] ?? 0)) expr[key] = v;
  };
  const isWindOrBrass = role === 'trumpet' || role === 'horn' || role === 'trombone' || role === 'tuba' || role === 'flute' || role === 'woodwind';
  const highNoteHeat = f.leadNoteMidi != null ? cl01((f.leadNoteMidi - 64) / 22) : 0;
  const soulWave = 0.5 + 0.5 * Math.sin(f.t * 1.65 + f.phase * 1.3);
  const emotionDrive = f.active ? cl01((0.28 + f.energy * 0.72) * styleMult * featBoost) : 0;

  if (f.active && !f.applauding) {
    // Soulful brow yearning & eye immersion on expressive phrases and solo climaxes
    mergeE('browInnerUp', emotionDrive * (0.34 + highNoteHeat * 0.36 + soulWave * 0.16));
    mergeE('eyeSquintLeft', emotionDrive * (0.24 + highNoteHeat * 0.34));
    mergeE('eyeSquintRight', emotionDrive * (0.24 + highNoteHeat * 0.34));
    mergeE('cheekSquintLeft', emotionDrive * (0.18 + highNoteHeat * 0.24));
    mergeE('cheekSquintRight', emotionDrive * (0.18 + highNoteHeat * 0.24));

    // Closed-eyes soulful immersion during heartfelt lyrical swells or deep ballad solos
    const eyesClose = (f.isFeatured || style === 'soulful-sway') && f.energy > 0.38 && soulWave > 0.58
      ? cl01((soulWave - 0.58) * 1.65 * (0.45 + highNoteHeat * 0.55))
      : 0;
    if (eyesClose > 0.05) {
      mergeE('eyeBlinkLeft', eyesClose * 0.78);
      mergeE('eyeBlinkRight', eyesClose * 0.78);
    }

    // Authentic jazz "stank face" / intense concentration on greasy bends, fiery solos, and high climaxes!
    const peakIntensity = cl01((f.energy - 0.52) * 1.9 + highNoteHeat * 0.45 + (mdCue === 'dig-in' || mdCue === 'open-up' ? 0.25 : 0));
    if (peakIntensity > 0.08 && (style === 'fiery-expressive' || f.isFeatured || mdCue === 'dig-in')) {
      mergeE('browDownLeft', peakIntensity * 0.46);
      mergeE('browDownRight', peakIntensity * 0.46);
      mergeE('noseSneerLeft', peakIntensity * 0.42);
      mergeE('noseSneerRight', peakIntensity * 0.42);
    }

    if (isWindOrBrass) {
      // Authentic brass/woodwind embouchure pressure + cheek puff on soaring loud peaks + facial blood flush!
      mergeE('cheekPuff', cl01((f.energy * 0.38 + highNoteHeat * 0.32) * (role === 'trumpet' || role === 'tuba' ? 0.85 : 0.45)));
      face.exertion = Math.max(face.exertion, cl01(f.energy * 0.52 + highNoteHeat * 0.36));
    } else {
      // Non-wind players breathe, smile in the pocket, and softly mouth/hum along with fierce phrases!
      const pocketGrin = style === 'smiling-pocket' || mdCue === 'trade-glances' || mdCue === 'open-up'
        ? cl01(0.32 + f.energy * 0.34 + mdAmt * 0.28)
        : cl01(0.10 + (1 - highNoteHeat) * 0.16);
      mergeE('mouthSmileLeft', pocketGrin);
      mergeE('mouthSmileRight', pocketGrin);
      if (role === 'percussion' || role === 'timpani' || role === 'piano' || role === 'bass') {
        mergeE('jawOpen', cl01(peakIntensity * 0.24 + (mdCue === 'dig-in' ? 0.14 : 0)));
      }
      face.exertion = Math.max(face.exertion, cl01(f.energy * 0.36 + peakIntensity * 0.30));
    }

    // Musical Director (MD) explicit coaching expressions: inviting smile, lifted brows, eye-contact grin!
    if (f.isMd && mdCue) {
      const m = Math.max(0.45, mdAmt);
      if (mdCue === 'trade-glances' || mdCue === 'open-up' || mdCue === 'count-in') {
        mergeE('browOuterUpLeft', 0.52 * m);
        mergeE('browOuterUpRight', 0.52 * m);
        if (!isWindOrBrass) {
          mergeE('mouthSmileLeft', 0.68 * m);
          mergeE('mouthSmileRight', 0.68 * m);
          mergeE('cheekSquintLeft', 0.42 * m);
          mergeE('cheekSquintRight', 0.42 * m);
        }
      } else if (mdCue === 'dig-in') {
        mergeE('browOuterUpLeft', 0.44 * m);
        mergeE('browOuterUpRight', 0.44 * m);
        mergeE('eyeWideLeft', 0.30 * m);
        mergeE('eyeWideRight', 0.30 * m);
        if (!isWindOrBrass) mergeE('jawOpen', 0.26 * m);
      } else if (mdCue === 'bring-it-down' || mdCue === 'lay-back') {
        mergeE('browInnerUp', 0.48 * m);
        mergeE('eyeSquintLeft', 0.38 * m);
        mergeE('eyeSquintRight', 0.38 * m);
      }
    }
  }

  // Warm proud smile during hall applause!
  if (f.applauding) {
    expr.mouthSmileLeft = 0.72;
    expr.mouthSmileRight = 0.72;
    expr.cheekSquintLeft = 0.42;
    expr.cheekSquintRight = 0.42;
    expr.browOuterUpLeft = 0.28;
    expr.browOuterUpRight = 0.28;
    face.exertion = 0.25;
  } else if (!f.active) {
    // Relaxed attentive listening smile when resting in the band
    expr.mouthSmileLeft = 0.14;
    expr.mouthSmileRight = 0.14;
    face.exertion = 0;
  }
  if (rest > 0.5) {
    // enjoying what the others are playing
    expr.mouthSmileLeft = Math.max(expr.mouthSmileLeft ?? 0, 0.2 * rest);
    expr.mouthSmileRight = Math.max(expr.mouthSmileRight ?? 0, 0.2 * rest);
  }

  // 2c. Real-time Mechanical Instrument Sub-Part Simulation (Trumpet Valves, Bowed/Plucked Strings, Woodwind Keys)!
  if (av.instrument) {
    const ud = av.instrument.userData;
    const valves = ud.valveButtons as THREE.Object3D[] | undefined;
    if (valves && f.activeValves) {
      for (let v = 0; v < Math.min(3, valves.length); v++) {
        const baseY = (valves[v]!.userData.baseY as number | undefined) ?? valves[v]!.position.y;
        valves[v]!.userData.baseY = baseY;
        valves[v]!.position.y = baseY - (f.active ? f.activeValves[v] * 0.011 : 0);
      }
    }
    const strings = ud.strings as THREE.Object3D[] | undefined;
    if (strings && strings.length >= 4) {
      const idx = f.activeStringIndex ?? 0;
      const amp = f.active ? (f.stringPluckAmp ?? f.energy * 0.65) : 0;
      for (let s = 0; s < strings.length; s++) {
        const mesh = strings[s]!;
        const baseX = (mesh.userData.baseX as number | undefined) ?? mesh.position.x;
        mesh.userData.baseX = baseX;
        if (s === idx && amp > 0.02) {
          // Physical transverse standing-wave shimmer on the exact string being plucked or bowed!
          const vibHz = 52 + s * 14;
          mesh.position.x = baseX + Math.sin(f.t * vibHz + f.phase) * 0.0028 * amp;
          mesh.scale.x = 1 + amp * 1.15;
          mesh.scale.z = 1 + amp * 1.15;
        } else {
          mesh.position.x = baseX;
          mesh.scale.x = 1;
          mesh.scale.z = 1;
        }
      }
    }
    const keyCups = ud.keyCups as THREE.Object3D[] | undefined;
    if (keyCups && keyCups.length > 0 && f.leadNoteMidi != null && f.active) {
      // Real fingering wave across woodwind / flute keys mapped to sounding pitch class!
      const pc = ((Math.round(f.leadNoteMidi) % 12) + 12) % 12;
      for (let k = 0; k < keyCups.length; k++) {
        const cup = keyCups[k]!;
        const baseZ = (cup.userData.baseZ as number | undefined) ?? cup.position.z;
        const baseY = (cup.userData.baseY as number | undefined) ?? cup.position.y;
        cup.userData.baseZ = baseZ;
        cup.userData.baseY = baseY;
        const pressed = ((pc + k * 5) % 3) === 0 ? 1 : 0;
        if (role === 'flute') {
          cup.position.y = baseY - pressed * 0.004;
        } else {
          cup.position.z = baseZ - pressed * 0.004;
        }
      }
    }
  }

  // 3. Drive live FACS face (blinks, gaze, musical expression, skin wrinkles, blood flow) + hair springs!
  face.expression = expr;
  face.update(f.dt);
  if (av.isHero) {
    av.dresser.update(f.dt);
  }
}
