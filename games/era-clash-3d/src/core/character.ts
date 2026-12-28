// Jack Thorne: image-to-3D model from the supplied turnaround sheet (creation_3752922038),
// auto-rigged (24-joint humanoid), with locomotion retargeted from Mixamo-skeleton clips
// and the bushido combat set retargeted from the grindhouse survivor rig.
import * as THREE from 'three/webgpu';
import { mergeRig } from './mergeRig';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ktx2Ready } from './ktx2';
import { textureTier } from './materials';
import { bakeMove, MOVES } from './fightClips';
import { addPonytail, type Ponytail } from './hair';
import { forgeRig, findForgeExtras, type ForgeRig } from '../../../../playkit/character/forgeRig';
import { asNodeMaterial } from '../../../../playkit/character/dqSkinning';
import { addFaceCoords, livingSkinMaterial } from '../../../../playkit/character/livingSkin';
import { livingFigure } from '../../../../playkit/character/livingCast';
import { FaceDriver } from '../../../../playkit/avatar/faceDriver';
import { reachTwoBone, hiltPoint } from './hiltGrip';
import type { GuardPose } from '../moves';
import { fromFacs } from '../../../../playkit/head/faceRig';

// Jack: the Tripo/Meshy image-to-3D build (default — the user's pick; its texture's stray
// back-of-head face is painted out by scripts/ravencrest/fixJackHead.py). Meta Muse's contract
// build is available with ?jack=muse.
const MESHY_JACK = new URLSearchParams(location.search).get('jack') !== 'muse';
const JACK_URL = MESHY_JACK ? '/games/ravencrest/assets/characters/jack_thorne.glb' : '/games/ravencrest/assets/characters/muse/jack_thorne.glb';
// Fight-move roles (Meshy names) → contract skeleton names.
const CONTRACT_ALIAS: Record<string, string> = { Spine02: 'Spine', Spine01: 'Spine1', Spine: 'Spine2', neck: 'Neck' };
const ANIM_SOURCE_URL = '/models/halloween/base_rigs/Soldier.glb';
export const GRINDHOUSE_URL = '/models/halloween/grindhouse_survivors_and_monsters.glb';
const HEIGHT_M = 1.83;

// Jack bone → Mixamo bone. Meshy's spine runs Spine02 (lowest) → Spine01 → Spine.
const BONE_MAP: Record<string, string> = {
  Hips: 'Hips', Spine02: 'Spine', Spine01: 'Spine1', Spine: 'Spine2', neck: 'Neck', Head: 'Head',
  LeftShoulder: 'LeftShoulder', LeftArm: 'LeftArm', LeftForeArm: 'LeftForeArm', LeftHand: 'LeftHand',
  RightShoulder: 'RightShoulder', RightArm: 'RightArm', RightForeArm: 'RightForeArm', RightHand: 'RightHand',
  LeftUpLeg: 'LeftUpLeg', LeftLeg: 'LeftLeg', LeftFoot: 'LeftFoot', LeftToeBase: 'LeftToeBase',
  RightUpLeg: 'RightUpLeg', RightLeg: 'RightLeg', RightFoot: 'RightFoot', RightToeBase: 'RightToeBase',
};
// Child used to measure each bone's rest direction for pose alignment.
const DIR_CHILD: Record<string, string> = {
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand',
  RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
  RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
  Spine02: 'Spine01', Spine01: 'Spine', Spine: 'neck', neck: 'Head',
};

export type CombatMove = 'cleave' | 'sweep' | 'combo' | 'backhand' | 'kata' | 'throw' | 'ready'
  | 'jab' | 'hook' | 'frontKick' | 'roundhouse' | 'spinKick' | 'flipKick' | 'flipCleave';

export interface Character {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  play(name: 'idle' | 'walk' | 'run'): void;
  /** 1-D blend tree on ground speed: idle → walk → run, playback rate matched to speed. */
  setLocomotion(speed: number, walkSpeed: number, runSpeed: number): void;
  /** One-shot full-body move blended over locomotion; returns its duration in seconds. */
  act(name: CombatMove | string, speed?: number, warp?: { hit: number; toHit: number }): number;
  /** Add a one-shot (e.g. a motion-capture strike retargeted onto this skeleton). */
  addMove(name: string, clip: THREE.AnimationClip): void;
  /** The skinned model (retarget target). */
  model: THREE.Object3D;
  /** Cut the current one-shot (roll cancels a swing). */
  cancel(): void;
  /** The one-shot in progress (null when none). */
  readonly acting: { name: CombatMove | string; t: number; dur: number } | null;
  /** Right-hand bone (weapon socket). */
  hand: THREE.Object3D | null;
  /** Who this is (the fighting styles differ). */
  hero: Hero;
  /** Elise's simulated ponytail (set its `wind` from the weather). */
  hair?: Ponytail;
  /** Katana markers (trail sampling) and its steel (power glow). */
  blade: { base: THREE.Object3D; tip: THREE.Object3D; steel: THREE.MeshStandardNodeMaterial } | null;
  /** A Forge head's living face (blinks, expressions, the skin's wrinkles and blood): faceDriver.ts. */
  face?: FaceDriver;
  /** Character Forge rig (springs, correctives, twist, grips), when the model was built in the Forge. */
  forge?: ForgeRig;
  /** Foot plant: while `on` (on the ground, not rolling), a foot the motion sets down stays where it landed
   *  in the world (two-bone leg IK) until the body moves off it, then steps; `ground` is the floor height. */
  footLock?: { on: boolean; ground: number };
  /** A blow taken: the chest and neck snap away from `from` (world point) and spring back; 0…1. */
  hurt?(from: THREE.Vector3, amount: number): void;
  /** The guards (kamae) this fighter can hold: a captured pose each and the line its blade holds (model space). */
  setGuards(g: Record<string, { pose: GuardPose; blade: [number, number, number]; hand?: [number, number, number] }>): void;
  /** Hold a guard (eased in over ~0.25 s, the last one eased out), or none. */
  guard(name: string | null): void;
}

/** Bone-name match, ignoring Mixamo prefixes and GLTFLoader's de-duplication suffix (_1, _2…). */
export const findBone = (root: THREE.Object3D, name: string) => {
  let hit: THREE.Bone | undefined;
  root.traverse((o) => {
    if (hit || !(o as THREE.Bone).isBone) return;
    const n = o.name;
    if (n === name || n === `mixamorig:${name}` || n === `mixamorig${name}` || n.replace(/_\d+$/, '') === name) hit = o as THREE.Bone;
  });
  return hit;
};

const worldQuat = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
const worldPos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

// Rest pose = the bone transforms as loaded. (skeleton.pose() is wrong here: Meshy's root
// bone sits under a 0.01-scaled Armature node, and pose() re-applies that scale to the
// hips, shrinking the whole skeleton 100×.)
const REST = new WeakMap<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
export function snapshotRest(root: THREE.Object3D) {
  root.traverse((o) => { if ((o as THREE.Bone).isBone && !REST.has(o)) REST.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }); });
}
export function restPose(root: THREE.Object3D) {
  snapshotRest(root);
  root.traverse((o) => {
    const r = REST.get(o);
    if (r) { o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s); }
  });
  root.updateMatrixWorld(true);
}

/** How a source rig's bones line up with a target's. */
export interface RigSpec {
  /** target bone → source bone */
  map: Record<string, string>;
  /** target bone → target child used to measure its rest direction */
  dirChild: Record<string, string>;
  dstLegs: [string, string];
  srcLegs: [string, string];
  /** Bones with no dirChild inherit their mapped parent's alignment (hands of a fingerless source on a T-posed rig). */
  leafFollowsParent?: boolean;
  /**
   * The source's L/R names are mirrored relative to its mesh (the grindhouse rigs: "_L" bones
   * sit on the character's right). Motion is mirrored across the sagittal plane so each side
   * lands on the anatomically matching side (the katana stays in the right hand).
   */
  mirror?: boolean;
}

export const SOLDIER_TO_JACK: RigSpec = { map: BONE_MAP, dirChild: DIR_CHILD, dstLegs: ['LeftUpLeg', 'RightUpLeg'], srcLegs: ['LeftUpLeg', 'RightUpLeg'] };
export const GRIND_TO_JACK: RigSpec = {
  map: {
    Hips: 'Hips', Spine02: 'Spine', Spine01: 'Chest', neck: 'Neck', Head: 'Head',
    LeftArm: 'UpperArm_L', LeftForeArm: 'LowerArm_L', LeftHand: 'Hand_L',
    RightArm: 'UpperArm_R', RightForeArm: 'LowerArm_R', RightHand: 'Hand_R',
    LeftUpLeg: 'UpLeg_L', LeftLeg: 'LowLeg_L', LeftFoot: 'Foot_L',
    RightUpLeg: 'UpLeg_R', RightLeg: 'LowLeg_R', RightFoot: 'Foot_R',
  },
  dirChild: { ...DIR_CHILD, Spine01: 'neck' },
  dstLegs: ['LeftUpLeg', 'RightUpLeg'], srcLegs: ['UpLeg_L', 'UpLeg_R'], mirror: true,
};
const J17 = ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'UpperArm_L', 'LowerArm_L', 'Hand_L', 'UpperArm_R', 'LowerArm_R', 'Hand_R', 'UpLeg_L', 'LowLeg_L', 'Foot_L', 'UpLeg_R', 'LowLeg_R', 'Foot_R'];
/** Grindhouse 17-joint clips → the 17-joint monster/cast rigs (same names). */
export const GRIND_TO_RIG17: RigSpec = {
  map: Object.fromEntries(J17.map((n) => [n, n])),
  dirChild: { Spine: 'Chest', Chest: 'Neck', Neck: 'Head', UpperArm_L: 'LowerArm_L', LowerArm_L: 'Hand_L', UpperArm_R: 'LowerArm_R', LowerArm_R: 'Hand_R', UpLeg_L: 'LowLeg_L', LowLeg_L: 'Foot_L', UpLeg_R: 'LowLeg_R', LowLeg_R: 'Foot_R' },
  dstLegs: ['UpLeg_L', 'UpLeg_R'], srcLegs: ['UpLeg_L', 'UpLeg_R'], mirror: true,
};

/** CMU motion capture (DAZ-named FBX from the cgspeed BVH conversion) → the Muse contract skeleton. */
export const CMU_TO_CONTRACT: RigSpec = {
  map: {
    Hips: 'hip', Spine: 'abdomen', Spine2: 'chest', Neck: 'neck', Head: 'head',
    LeftShoulder: 'lCollar', LeftArm: 'lShldr', LeftForeArm: 'lForeArm', LeftHand: 'lHand',
    RightShoulder: 'rCollar', RightArm: 'rShldr', RightForeArm: 'rForeArm', RightHand: 'rHand',
    LeftUpLeg: 'lThigh', LeftLeg: 'lShin', LeftFoot: 'lFoot',
    RightUpLeg: 'rThigh', RightLeg: 'rShin', RightFoot: 'rFoot',
  },
  dirChild: {
    Spine: 'Spine2', Spine2: 'Neck', Neck: 'Head',
    LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand',
    RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot',
  },
  dstLegs: ['LeftUpLeg', 'RightUpLeg'], srcLegs: ['lThigh', 'rThigh'],
};

const mirrorQ = (q: THREE.Quaternion) => q.set(q.x, -q.y, -q.z, q.w);

/** A CMU capture (assets/mocap/<id>.fbx) retargeted onto a contract-skeleton model. */
async function mocapClip(model: THREE.Object3D, id: string, name: string): Promise<THREE.AnimationClip> {
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const fbx = await new FBXLoader().loadAsync(`/games/ravencrest/assets/mocap/${id}.fbx`);
  return retarget(model, fbx, fbx.animations[0], name, CMU_TO_CONTRACT);
}

/** Bake `clip` (on `src`) into a clip for `dst`, aligning rest poses bone by bone. */
export function retarget(dst: THREE.Object3D, src: THREE.Object3D, clip: THREE.AnimationClip, name: string, spec: RigSpec = SOLDIER_TO_JACK, fps = 30): THREE.AnimationClip {
  // Preserve dst's live animated pose if retarget() is called in background (e.g. cutParkour / useCapture)
  const savedDst = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
  dst.traverse((o) => { if ((o as THREE.Bone).isBone) savedDst.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }); });
  restPose(dst);
  restPose(src);
  const { map, dirChild, mirror } = spec;
  const pairs = Object.entries(map)
    .map(([t, s]) => ({ t: findBone(dst, t), s: findBone(src, s), tName: t }))
    .filter((p): p is { t: THREE.Bone; s: THREE.Bone; tName: string } => !!p.t && !!p.s);
  const mapped = new Map<THREE.Object3D, string>(pairs.map((p) => [p.t, p.tName]));

  // Facing compensation: rigs may face different ways (+Z vs -Z). Forward = (L hip − R hip) × up.
  const facing = (root: THREE.Object3D, [l, r]: [string, string], mir: boolean) => {
    const d = worldPos(findBone(root, l)!).sub(worldPos(findBone(root, r)!)).setY(0);
    if (mir) d.x = -d.x;
    return d.normalize().cross(new THREE.Vector3(0, 1, 0)).normalize();
  };
  // Pure yaw about +Y. (setFromUnitVectors picks an arbitrary axis for opposed vectors,
  // which flipped the rig upside-down about X and put Jack's face on the back of his head.)
  const fs = facing(src, spec.srcLegs, !!mirror), fd = facing(dst, spec.dstLegs, false);
  const F = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(fd.x, fd.z) - Math.atan2(fs.x, fs.z));
  const Finv = F.clone().invert();
  const Qs0 = new Map<string, THREE.Quaternion>();
  const Qt0 = new Map<string, THREE.Quaternion>();
  const align = new Map<string, THREE.Quaternion>();
  for (const { t, s, tName } of pairs) {
    Qs0.set(tName, worldQuat(s));
    Qt0.set(tName, worldQuat(t));
    const c = dirChild[tName];
    const tc = c && findBone(dst, c);
    const sc = c && map[c] && findBone(src, map[c]);
    if (tc && sc) {
      const dt = worldPos(tc).sub(worldPos(t)).normalize();
      const ds = worldPos(sc).sub(worldPos(s));
      if (mirror) ds.x = -ds.x;
      ds.normalize().applyQuaternion(F);
      align.set(tName, new THREE.Quaternion().setFromUnitVectors(dt, ds));
    } else align.set(tName, new THREE.Quaternion());
  }
  // A bone with nothing to aim by (a hand on a fingerless source) takes its mapped parent's re-aim: otherwise an A-posed
  // source's small wrist turn lands on a T-posed target and the hand stays bent out sideways.
  if (spec.leafFollowsParent) for (const { t, tName } of pairs) {
    if (dirChild[tName]) continue;
    let p = t.parent; while (p && !mapped.has(p)) p = p.parent;
    if (p) align.set(tName, align.get(mapped.get(p)!)!.clone());
  }
  const tHips = findBone(dst, 'Hips')!, sHips = findBone(src, spec.map.Hips ?? 'Hips')!;
  const sHip0 = worldPos(sHips);
  const tHip0Local = tHips.position.clone();
  tHips.parent!.updateWorldMatrix(true, false);
  const parentQInv = worldQuat(tHips.parent!).invert();
  const parentScale = tHips.parent!.getWorldScale(new THREE.Vector3());
  // Hip height above each rig's feet (rigs don't all stand at y = 0 in their files).
  const footY = (r: THREE.Object3D) => {
    const b = new THREE.Box3().setFromObject(r);
    if (!b.isEmpty()) return b.min.y;
    // Skeleton-only sources (CMU mocap FBX): the lowest bone stands in for the feet.
    let y = Infinity;
    r.traverse((o) => { if ((o as THREE.Bone).isBone) y = Math.min(y, worldPos(o).y); });
    return y;
  };
  const ratio = (worldPos(tHips).y - footY(dst)) / Math.max(1e-4, sHip0.y - footY(src));

  const mixer = new THREE.AnimationMixer(src);
  const action = mixer.clipAction(clip);
  action.play();
  const frames = Math.max(2, Math.round(clip.duration * fps));
  const times: number[] = [];
  const qTracks = new Map<string, number[]>(pairs.map((p) => [p.tName, []]));
  const hipTrack: number[] = [];
  const targetWorld = new Map<string, THREE.Quaternion>();
  // World rotation of any target bone this frame: mapped bones from the bake, unmapped ones
  // (Meshy's shoulders, the upper spine) ride on their nearest mapped ancestor at rest offset.
  const worldOf = (b: THREE.Object3D): THREE.Quaternion => {
    const n = mapped.get(b);
    if (n) return targetWorld.get(n)!;
    if (!(b as THREE.Bone).isBone || !b.parent) return worldQuat(b);
    return worldOf(b.parent).clone().multiply(b.quaternion);
  };

  for (let f = 0; f <= frames; f++) {
    const time = (f / frames) * clip.duration;
    times.push(time);
    mixer.setTime(time);
    src.updateMatrixWorld(true);
    for (const { s, tName } of pairs) {
      // Wt = F·(Ws·Ws0⁻¹)·F⁻¹ · align · Wt0  (source motion re-expressed in the target's facing)
      const deltaS = worldQuat(s).multiply(Qs0.get(tName)!.clone().invert());
      if (mirror) mirrorQ(deltaS);
      const wt = F.clone().multiply(deltaS).multiply(Finv).multiply(align.get(tName)!).multiply(Qt0.get(tName)!);
      targetWorld.set(tName, wt);
    }
    for (const { t, tName } of pairs) {
      const local = worldOf(t.parent!).clone().invert().multiply(targetWorld.get(tName)!);
      qTracks.get(tName)!.push(local.x, local.y, local.z, local.w);
    }
    // Hips: vertical bob + sway, scaled to the target, expressed in the hips' parent space.
    const delta = worldPos(sHips).sub(sHip0);
    if (mirror) delta.x = -delta.x;
    delta.multiplyScalar(ratio).applyQuaternion(F);
    delta.x = delta.x * 0.6; delta.z = 0; // in-place locomotion
    // Convert the world-space offset into the hips' parent space explicitly: Meshy
    // armatures are in centimetres (0.01 scale), so the parent's scale matters.
    const local = tHip0Local.clone().add(delta.applyQuaternion(parentQInv).divide(parentScale));
    hipTrack.push(local.x, local.y, local.z);
  }
  action.stop();
  mixer.uncacheRoot(src);
  restPose(src);
  // Restore dst's live animated transforms instead of snapping an in-game character back to bind pose
  for (const [o, tr] of savedDst) { o.position.copy(tr.p); o.quaternion.copy(tr.q); o.scale.copy(tr.s); }
  dst.updateMatrixWorld(true);

  const tracks: THREE.KeyframeTrack[] = pairs.map(({ t, tName }) => new THREE.QuaternionKeyframeTrack(`${t.name}.quaternion`, times, qTracks.get(tName)!));
  tracks.push(new THREE.VectorKeyframeTrack(`${tHips.name}.position`, times, hipTrack));
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

const glbCache = new Map<string, Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>>();
/** Shared GLB loads (Jack, the monsters and the cast all draw clips from the grindhouse file). */
const GPU_PACKED = /^\/games\/ravencrest\/assets\/(characters\/(?!muse\/)|vehicles\/|creatures\/)[^?]*\.glb$/;
/** Models with a `.web.glb` twin, made by scripts/games/packGlb.mjs (meshopt + WebP; nodes, names and extras kept). */
const WEB_PACKED = new Set([
  'samurai_v3', 'chen', 'roland', 'wako_ronin', 'wako_fujian', 'wako_veteran', 'wako_deckhand',
  'chieftain_v3', 'carpenter', 'chieftain', 'fisherman', 'knight', 'monk', 'peasant', 'raider', 'samurai', 'viking',
].map((n) => `/games/era-clash/3d/assets/characters/${n}.glb`));
/** The model in use as the hero keeps its full-size maps on every tier (the camera lives at Haru's shoulder);
 *  prefetchHero/loadJack register it before its parse. Sota's samurai.glb is the old Haru and an NPC now. */
const HERO_URLS = new Set<string>();
const LIVING = new URLSearchParams(location.search).get('living') !== '0';
/**
 * On the 1k texture tier (browsers, integrated GPUs) every other figure's maps are cut to 1024 px as the model loads:
 * the cast arrive with 2048² colour/normal/roughness sets, ~21 of them in the village, ~440 MB of GPU memory with
 * mips on a chip that shares system RAM (12-10: texture uploads failing and the device dropping out in Chrome).
 * Seen at arm's length at most, 1k holds up; the model's own files are untouched.
 */
async function shrinkMaps(root: THREE.Object3D, max = 1024) {
  const seen = new Set<THREE.Texture>(), jobs: Promise<void>[] = [];
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material; if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) for (const k in m) {
      const t = (m as unknown as Record<string, unknown>)[k] as THREE.Texture | undefined;
      if (!t?.isTexture || seen.has(t) || (t as THREE.CompressedTexture).isCompressedTexture) continue;
      seen.add(t);
      const img = t.image as ImageBitmap | HTMLImageElement | undefined;
      if (!img || !(img.width > max || img.height > max) || typeof createImageBitmap !== 'function') continue;
      const s = max / Math.max(img.width, img.height);
      jobs.push(createImageBitmap(img, { resizeWidth: Math.round(img.width * s), resizeHeight: Math.round(img.height * s), resizeQuality: 'high', imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
        .then((b) => { (img as ImageBitmap).close?.(); t.image = b; t.needsUpdate = true; }, () => {}));
    }
  });
  await Promise.all(jobs);
}
export function loadGLB(url: string) {
  // Starts downloading at once; parsing waits for the KTX2 transcoder (ktx2.ts), which needs the renderer.
  if (!glbCache.has(url)) {
    const M = THREE.DefaultLoadingManager;   // keeps the loading bar counting these downloads
    M.itemStart(url);
    // The game reads the KTX2-packaged copy (assets/gpu/, scripts/ravencrest/ktxGlb.py) when there is one.
    // Web-packed twin (meshopt geometry + WebP textures, about a sixth of the bytes) when there is one.
    const gpu = GPU_PACKED.test(url) ? url.replace('/games/ravencrest/assets/', '/games/ravencrest/assets/gpu/')
      : WEB_PACKED.has(url) ? url.replace(/\.glb$/, '.web.glb') : null;
    const get = (u: string) => fetch(u).then((r) => {
      if (!r.ok || /text\/html/.test(r.headers.get('content-type') ?? '')) throw new Error(`${r.status} ${u}`);
      return r.arrayBuffer();
    });
    const bytes = (gpu ? get(gpu).catch(() => get(url)) : get(url))
      .then((b) => { M.itemEnd(url); return b; }, (e) => { M.itemError(url); M.itemEnd(url); throw e; });
    const isMobileBrowser = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    glbCache.set(url, Promise.all([bytes, ktx2Ready]).then(([buf, ktx]) =>
      new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, url.slice(0, url.lastIndexOf('/') + 1))).then(async (g) => {
        if (isMobileBrowser) {
          // Mobile browsers share a tight ~300–450 MB tab ceiling: cap hero textures at 1024 px and all other cast at 512 px (4x less VRAM)
          await shrinkMaps(g.scene, HERO_URLS.has(url) ? 1024 : 512);
        } else if (textureTier() === '1k' && !HERO_URLS.has(url)) {
          await shrinkMaps(g.scene);
        }
        // the rig cast: 18-40 skinned pieces a figure become a handful (mergeRig.ts); the hero keeps his muscle shapes
        try { const r = mergeRig(g.scene, HERO_URLS.has(url)); if (r) console.info(`[eraclash3d] ${url.slice(url.lastIndexOf('/') + 1)}: ${r.before} pieces → ${r.after}`); } catch (e) { console.warn('[eraclash3d] merge', url, e); }
        // and its skin, eyes and hair the living ones, on shaders the whole cast shares (?living=0: as exported)
        if (LIVING) try { let rig = false; g.scene.traverse((o) => { rig ||= !!o.userData?.plajahRig; }); if (rig) livingFigure(g.scene); } catch (e) { console.warn('[eraclash3d] living', url, e); }
        snapshotRest(g.scene); return g;
      }));
  }
  return glbCache.get(url)!;
}

/** Procedural katana (the grindhouse sheets' bushido blade); local +Y runs up the blade. */
function katana(): THREE.Group & { userData: { base: THREE.Object3D; tip: THREE.Object3D; steel: THREE.MeshStandardNodeMaterial } } {
  const g = new THREE.Group() as THREE.Group & { userData: { base: THREE.Object3D; tip: THREE.Object3D; steel: THREE.MeshStandardNodeMaterial } };
  g.name = 'katana';
  const steel = new THREE.MeshStandardNodeMaterial({ color: 0xc9d1dc, roughness: 0.16, metalness: 1 });
  const wrap = new THREE.MeshStandardNodeMaterial({ color: 0x1a1210, roughness: 0.85 });
  const gold = new THREE.MeshStandardNodeMaterial({ color: 0x8a6a2a, roughness: 0.4, metalness: 1 });
  // Tapered blade with a shallow curve toward the back edge.
  const blade = new THREE.BoxGeometry(0.032, 0.76, 0.006, 1, 16, 1);
  const p = blade.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.38, t = y / 0.76;
    p.setX(i, p.getX(i) * (1 - t * 0.55) + t * t * 0.045);
    p.setY(i, y + 0.14);
  }
  blade.computeVertexNormals();
  g.add(new THREE.Mesh(blade, steel));
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 14), gold);
  guard.position.y = 0.135;
  g.add(guard);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.26, 8), wrap));
  g.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
  const base = new THREE.Object3D(); base.position.y = 0.17;
  const tip = new THREE.Object3D(); tip.position.y = 0.9;
  g.add(base, tip);
  g.userData = { base, tip, steel };
  return g;
}

/** The playable heroes (start menu): Jack (Tripo model, retargeted locomotion) or Elise (built from her
 *  sheet, contract skeleton, CMU motion-capture walk/run). */
export type Hero = 'jack' | 'elise' | 'haru';
const HEROES: Record<Hero, { url: string; height: number; name: string; mocap?: { walk: string; run: string } }> = {
  jack: { url: JACK_URL, height: HEIGHT_M, name: 'JackThorne' },
  elise: { url: '/games/ravencrest/assets/characters/elise.glb', height: 1.72, name: 'EliseCarter', mocap: { walk: '02_01', run: '02_03' } },
  haru: { url: '/games/era-clash/3d/assets/characters/samurai.glb', height: 1.74, name: 'Haru', mocap: { walk: '02_01', run: '02_03' } },
};

/** Start downloading a hero's model (and the shared locomotion rig) early; loadJack reuses the fetch. */
/** Start the hero's model (or the one `url` swaps in) and the animation source downloading before they are needed. */
export function prefetchHero(hero: Hero, url?: string) { HERO_URLS.add(url ?? HEROES[hero].url); loadGLB(url ?? HEROES[hero].url).catch(() => {}); loadGLB(ANIM_SOURCE_URL).catch(() => {}); }

/** One mesh of a model as the Forge means it to be drawn. A Forge model's materials become node materials now, before
 * anything keeps a reference to them (the blade's steel): its skinning and skin shading are node-built (dqSkinning.ts),
 * and three would otherwise convert them out of sight at draw time. Its face gets living skin (expression wrinkles,
 * blood, light through the ears; livingSkin.ts) placed by the head's landmarks. Strand cards of any model draw with
 * alpha to coverage, so the MSAA resolve fades each strand's edge (glTF's MASK can't say so). */
function dressForgeMesh(m: THREE.Mesh, forged: boolean) {
  if (forged) m.material = Array.isArray(m.material) ? m.material.map(asNodeMaterial) : asNodeMaterial(m.material);
  if (forged && !Array.isArray(m.material) && m.material.name === 'face_painted') {
    let n: THREE.Object3D | null = m; while (n && !n.userData.face?.landmarks) n = n.parent;
    const marks = n?.userData.face?.landmarks as number[] | undefined;
    if (marks) m.material = livingSkinMaterial(m.material, addFaceCoords(m.geometry, marks));
  }
  for (const hm of [m.material].flat() as THREE.Material[]) if (hm.name === 'hairCards' && hm.alphaTest > 0) { hm.alphaToCoverage = true; hm.needsUpdate = true; }
}
/** A Forge character that is not the hero (Lady Sayo in the opening): dressed as loadJack dresses Haru. True if forged. */
export function dressForgeModel(model: THREE.Object3D): boolean {
  const forged = !!findForgeExtras(model);
  model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) dressForgeMesh(m, forged); });
  return forged;
}

/** `url` swaps the hero's model (e.g. Haru v3 from the Character Forge); everything else is the hero's own. */
export async function loadJack(hero: Hero = 'jack', opts: { url?: string } = {}): Promise<Character> {
  const H = { ...HEROES[hero], ...(opts.url ? { url: opts.url } : {}) };
  HERO_URLS.add(H.url);
  const [jack, soldier] = await Promise.all([loadGLB(H.url), loadGLB(ANIM_SOURCE_URL)]);
  const model = jack.scene;
  // A Forge model carries real PBR (lacquer, silk, iron) and its own sword, springs and correctives.
  const forged = findForgeExtras(model);
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      dressForgeMesh(m, !!forged);
      if (forged) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      // Generated albedo has some baked light; keep it matte and slightly cooler like the sheet.
      mat.roughness = Math.max(mat.roughness ?? 0.8, 0.75);
      mat.metalness = 0;
    }
  });
  // Measured in bind pose (bones as loaded); Box3 accounts for skinning and the cm armature.
  const box = new THREE.Box3().setFromObject(model);
  const minY = forged ? 0 : box.min.y, height = forged ? forged.height : box.max.y - box.min.y;
  const s = H.height / height;
  model.scale.setScalar(s);
  model.position.y = -minY * s;
  const root = new THREE.Group();
  root.name = H.name;
  root.add(model);
  root.updateMatrixWorld(true);

  const contract = !!findBone(model, 'Spine2');
  const byName = (n: string) => soldier.animations.find((a) => a.name.toLowerCase() === n)!;
  const baked = (n: string) => jack.animations.find((a) => a.name === n);
  // Contract model: its own baked locomotion. Meshy model: retargeted from the Soldier rig.
  const clips = H.mocap ? {
    // Real captured locomotion (CMU), retargeted onto the contract skeleton.
    idle: baked('idle') ?? retarget(model, soldier.scene, byName('idle'), 'idle'),
    walk: await mocapClip(model, H.mocap.walk, 'walk'),
    run: await mocapClip(model, H.mocap.run, 'run'),
  } : contract && baked('idle') && baked('walk') && baked('run') ? {
    idle: baked('idle')!, walk: baked('walk')!, run: baked('run')!,
  } : {
    idle: retarget(model, soldier.scene, byName('idle'), 'idle'),
    walk: retarget(model, soldier.scene, byName('walk'), 'walk'),
    run: retarget(model, soldier.scene, byName('run'), 'run'),
  };
  // Combat moves: authored katana key poses baked onto Jack's own skeleton (fightClips.ts).
  // In the rest pose the blade points along the body's forward axis (+Z), see the mount below.
  // A Forge model's katana is already in its hand socket; its blade's rest direction is read from its markers.
  const ownBase = forged ? model.getObjectByName('katana_base') : undefined, ownTip = forged ? model.getObjectByName('katana_tip') : undefined;
  const bladeRest = ownBase && ownTip ? worldPos(ownTip).sub(worldPos(ownBase)).normalize() : new THREE.Vector3(0, 0, 1);
  const moves = Object.fromEntries(Object.entries(MOVES).map(([k, def]) => [k, bakeMove(model, k, def, bladeRest, contract ? CONTRACT_ALIAS : {})])) as Record<CombatMove, THREE.AnimationClip>;

  // Katana in the right hand: in the rest pose the blade points along the body's forward axis.
  const hand = findBone(model, 'RightHand') ?? null;
  let blade: Character['blade'] = null;
  if (ownBase && ownTip) {
    // the blade is in his hand: the sheathed hilt the art draws at the obi goes (the saya stays, empty)
    const sheathed = model.getObjectByName('katana_sheathed'); if (sheathed) sheathed.visible = false;
    let steel: THREE.MeshStandardNodeMaterial | null = null;
    model.getObjectByName('katana')?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardNodeMaterial | undefined;
      if (m && m.name === 'katana_steel') steel = m;
    });
    blade = { base: ownBase, tip: ownTip, steel: steel ?? new THREE.MeshStandardNodeMaterial() };
  } else if (hand) {
    const k = katana();
    blade = k.userData;
    hand.updateWorldMatrix(true, false);
    const hs = hand.getWorldScale(new THREE.Vector3()).x;
    k.scale.setScalar(1 / hs);
    const want = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); // +Y → +Z
    const hq = worldQuat(hand);
    k.quaternion.copy(hq.clone().invert().multiply(want));
    const fore = findBone(model, 'RightForeArm');
    const grip = fore ? worldPos(hand).sub(worldPos(fore)).normalize().multiplyScalar(0.07) : new THREE.Vector3();
    k.position.copy(grip.applyQuaternion(hq.clone().invert()).divideScalar(hs));
    hand.add(k);
  }

  // Elise's ponytail: the model only has it painted flat, so it's built and simulated (hair.ts).
  const headBone = findBone(model, 'Head');
  const hair = hero === 'elise' && headBone ? addPonytail(model, headBone, root) : undefined;

  const mixer = new THREE.AnimationMixer(model);
  const leftArm0 = (['LeftArm', 'LeftForeArm', 'LeftHand'] as const).map((n) => findBone(model, n));
  const leftArm = leftArm0.every(Boolean) ? (leftArm0 as THREE.Object3D[]) : null;
  const _hilt = new THREE.Vector3();
  const rightArm0 = (['RightArm', 'RightForeArm', 'RightHand'] as const).map((n) => findBone(model, n));
  const rightArm = rightArm0.every(Boolean) ? (rightArm0 as THREE.Object3D[]) : null;
  const forge = forged ? forgeRig(model) ?? undefined : undefined;
  // a living face: blinks, the eyes' small jumps, and the fight in it (faceDriver.ts → the ARKit shapes, livingSkin.ts)
  const faceMeshes: THREE.Mesh[] = [];
  if (forged) model.traverse((o) => { const fm = o as THREE.Mesh; if (fm.isMesh && fm.morphTargetDictionary?.eyeBlinkLeft !== undefined) faceMeshes.push(fm); });
  const face = faceMeshes.length ? new FaceDriver(model as unknown as never, () => faceMeshes as never) : undefined;
  // set: the grimace of a blow (brows down, lids tight, lips pressed, a hint of sneer); effort from the run
  const STRIKE = fromFacs({ AU4: 0.85, AU7: 0.7, AU24: 0.6, AU9: 0.25, AU17: 0.3 });
  let runShare = 0, lastStrike = 0;
  const actions = Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, mixer.clipAction(c)])) as Record<keyof typeof clips, THREE.AnimationAction>;
  const oneShots = Object.fromEntries(Object.entries(moves).map(([k, c]) => {
    const a = mixer.clipAction(c);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    return [k, a];
  })) as Record<CombatMove, THREE.AnimationAction>;
  // All three run continuously; weights come from speed so transitions are seamless.
  // Walk and run are phase-synced (same normalised time) to avoid foot pops in the cross-fade.
  for (const a of Object.values(actions)) { a.play(); a.setEffectiveWeight(0); }
  actions.idle.setEffectiveWeight(1);
  const w = { idle: 1, walk: 0, run: 0 };
  let manual: keyof typeof clips | null = null;
  let acting: { name: CombatMove | string; t: number; dur: number; a: THREE.AnimationAction; fadeIn: number; hitT: number; post: number; cut?: { t: number; w: number } } | null = null;
  /** The blow being cut away from when a new one starts: it fades out over a few frames instead of popping. */
  let leaving: { a: THREE.AnimationAction; w: number } | null = null;
  /**
   * Exaggeration (the animator's push on captured motion): during a blow every body bone's turn away from the stance it
   * started from is scaled up, so a cut or a punch travels further in the direction the capture already goes, and the
   * hips and spine wind and unwind with it. 12-10 filmstrips: the CMU cuts read as a small arm wave from behind.
   */
  const EX_BODY = /^(mixamorig:?)?(Spine\d?|Neck|(Left|Right)(Shoulder|Arm|ForeArm|Hand))$/;
  const EX_LEGS = /^(mixamorig:?)?(Hips|(Left|Right)(UpLeg|Leg))$/;
  // the trunk takes a third of the push (a full push folded him to the ground after the overhead cut); arms and legs all of it
  // Snapshot EVERY humanoid skeleton bone's clean rest pose and pre-procedural mixer pose so unkeyed bones
  // (like Spine1 in CMU clips, or LeftFoot/RightFoot after leg IK) can NEVER accumulate rotations or stick after fighting!
  const PROC_RE = /^(mixamorig:?)?(Hips|Spine\d?|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase))$/;
  const procBones: { b: THREE.Bone; restQ: THREE.Quaternion; plainQ: THREE.Quaternion; unkeyedReset: boolean }[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    if (!PROC_RE.test(o.name)) return;
    const r = REST.get(o);
    const restQ = r ? r.q.clone() : o.quaternion.clone();
    // CMU locomotion clips key Spine & Spine2 but NOT Spine1: reset Spine1 to bind rest before every mixer pass
    const unkeyedReset = /^(mixamorig:?)?Spine1$/.test(o.name);
    procBones.push({ b: o as THREE.Bone, restQ, plainQ: o.quaternion.clone(), unkeyedReset });
  });
  let procDirty = false;
  const exBones: { b: THREE.Object3D; leg: boolean; share: number }[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const trunk = /Spine|Neck|Hips/.test(o.name);
    if (EX_BODY.test(o.name)) exBones.push({ b: o, leg: false, share: trunk ? 0.33 : 1 });
    else if (EX_LEGS.test(o.name)) exBones.push({ b: o, leg: true, share: trunk ? 0.33 : 1 });
  });
  let exRef: THREE.Quaternion[] | null = null, exGain = 1, exLegs = false;
  const exPlain = exBones.map((e) => e.b.quaternion.clone());
  let exDirty = false;
  const validQ = (q: THREE.Quaternion) =>
    Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w) && q.lengthSq() > 1e-6;
  /**
   * Posture: the CMU walk retargeted onto Haru arches the chest ~20° back and lifts the chin ~35° (12-10 measure,
   * face direction against the bind pose); standing it's ~10°. After the mixer, the chest and face pitch are read
   * against the bind pose and eased toward a natural carriage (chest near upright, eyes level, a touch down), split
   * over chest, neck and head. Full while standing / walking / running, light under a strike. Undone before the
   * next mixer pass like the strike push, so it can't compound on bones no clip drives.
   */
  let skinned: THREE.SkinnedMesh | null = null;
  model.traverse((o) => { if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh; });
  const postNames = ['Spine2', 'Neck', 'Head'];
  const postBones = postNames.map((n) => findBone(model, n));
  const postBind = postBones.map((b) => {
    const sk = (skinned as THREE.SkinnedMesh | null)?.skeleton; const i = b && sk ? sk.bones.indexOf(b as THREE.Bone) : -1;
    if (!sk || i < 0) return null;
    const q = new THREE.Quaternion(); new THREE.Matrix4().copy(sk.boneInverses[i]).invert().decompose(new THREE.Vector3(), q, new THREE.Vector3());
    return q.invert();
  });
  const postOk = !!skinned && postBones.every((b, i) => b && postBind[i]);
  const postPlain = postBones.map((b) => (b ? b.quaternion.clone() : new THREE.Quaternion()));
  let postDirty = false;
  const _pq = new THREE.Quaternion(), _pm = new THREE.Quaternion(), _pf = new THREE.Vector3(), _px = new THREE.Vector3(), _pd = new THREE.Quaternion(), _pw = new THREE.Quaternion();
  const facePitch = (i: number) => {   // radians, + = facing up, relative to the bind pose
    (skinned as THREE.SkinnedMesh).getWorldQuaternion(_pm);
    postBones[i]!.getWorldQuaternion(_pq);
    _pq.premultiply(_pm.invert()).multiply(postBind[i]!);
    _pf.set(0, 0, 1).applyQuaternion(_pq);
    return Math.atan2(_pf.y, Math.hypot(_pf.x, _pf.z));
  };
  const pitchDown = (i: number, a: number) => {   // turn bone i forward-down by a (world axis: the model's right)
    const b = postBones[i]!; if (!b.parent || Math.abs(a) < 1e-4) return;
    (skinned as THREE.SkinnedMesh).getWorldQuaternion(_pm);
    _px.set(1, 0, 0).applyQuaternion(_pm);
    b.parent.getWorldQuaternion(_pw);
    _pd.setFromAxisAngle(_px, a);
    b.quaternion.premultiply(_pw.clone().invert().multiply(_pd).multiply(_pw));
    b.updateMatrixWorld(true);
  };
  const D2R = Math.PI / 180;
  const posture = (w: number) => {
    if (!postOk || w <= 0.01) return;
    for (let i = 0; i < 3; i++) postPlain[i].copy(postBones[i]!.quaternion);
    postDirty = true;
    const chest = facePitch(0);
    const cFix = THREE.MathUtils.clamp((chest - 4 * D2R) * 0.65, -12 * D2R, 22 * D2R) * w;
    pitchDown(0, cFix);
    const head = facePitch(2);
    const hFix = THREE.MathUtils.clamp(head - -4 * D2R, -15 * D2R, 40 * D2R) * w;
    pitchDown(1, hFix * 0.4);
    pitchDown(2, hFix * 0.6);
  };
  const _exD = new THREE.Quaternion(), _exI = new THREE.Quaternion();
  const EX_GAIN: Record<string, number> = { blade: 1.5, punch: 1.35, kick: 1.3 };
  const play = (name: keyof typeof clips) => { manual = name; };
  const extraShots: Record<string, THREE.AnimationAction> = {};
  const extraClips: Record<string, THREE.AnimationClip> = {};
  const addMove = (name: string, clip: THREE.AnimationClip) => {
    const a = mixer.clipAction(clip);
    a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
    extraShots[name] = a; extraClips[name] = clip;
  };
  // `warp`: the wind-up (clip start → the contact frame at fraction `hit`) is squeezed into `toHit` seconds,
  // then the follow-through plays at `speed`. A trained fighter's blow arrives before you see it coming.
  const act = (name: CombatMove | string, speed = 1, warp?: { hit: number; toHit: number }) => {
    const a = extraShots[name] ?? oneShots[name as CombatMove];
    if (!a) return 0;
    const chained = !!acting;
    if (acting) {
      if (leaving && leaving.a !== a) leaving.a.stop();
      if (acting.a !== a) leaving = { a: acting.a, w: acting.a.getEffectiveWeight() }; else leaving = null;
    }
    const len = (extraClips[name] ?? moves[name as CombatMove]).duration;
    a.reset();
    let dur = len / speed, hitT = 0, pre = speed;
    if (warp) { pre = Math.max(speed, (warp.hit * len) / warp.toHit); hitT = warp.toHit; dur = warp.toHit + ((1 - warp.hit) * len) / speed; }
    a.setEffectiveTimeScale(pre);
    a.setEffectiveWeight(0);
    a.play();
    // the stance this string started from (a chained blow keeps the first one's, so the push doesn't compound)
    if (!chained || !exRef) exRef = exPlain.map((q) => q.clone());
    const kind = String(name).split('_')[0];
    exGain = EX_GAIN[kind] ?? 1.3; exLegs = kind === 'kick';
    // a chained blow cross-fades out of the last one over ~70 ms (it used to pop in over 35 ms)
    acting = { name, t: 0, dur, a, fadeIn: chained ? 0.07 : 0.08, hitT, post: speed };
    return acting.dur;
  };
  // a cut blow lets go from the weight it has, over 160 ms (it used to drop to half in one frame)
  const cancel = () => { if (acting && !acting.cut) { acting.cut = { t: acting.t, w: acting.a.getEffectiveWeight() }; acting.dur = Math.min(acting.dur, acting.t + 0.16); } };
  const setLocomotion = (speed: number, walkSpeed: number, runSpeed: number) => {
    manual = null;
    let ti = 0, tw = 0, tr = 0;
    if (speed <= walkSpeed) { tw = THREE.MathUtils.smoothstep(speed, 0.05, walkSpeed); ti = 1 - tw; }
    else { tr = THREE.MathUtils.smoothstep(speed, walkSpeed, runSpeed); tw = 1 - tr; }
    const k = 0.2; // weight smoothing per frame
    runShare = tr;
    w.idle += (ti - w.idle) * k; w.walk += (tw - w.walk) * k; w.run += (tr - w.run) * k;
    // Natural clip speeds (Soldier rig): walk ≈1.45 m/s, run ≈4.3 m/s.
    const walkRate = THREE.MathUtils.clamp(speed / 1.45, 0.7, 1.6);
    const runRate = THREE.MathUtils.clamp(speed / 4.3, 0.75, 1.35);
    actions.walk.setEffectiveTimeScale(walkRate);
    actions.run.setEffectiveTimeScale(runRate);
    if (w.run > 0.05 && w.walk > 0.05) {
      const ph = actions.walk.time / clips.walk.duration;
      actions.run.time = ph * clips.run.duration;
    }
  };
  // ── Foot plant (two-bone leg IK, after every other layer): a foot the motion sets down near the floor is pinned at
  //    the spot it landed while the body lunges, turns and sways over it; past 0.3 m of stretch, or once the motion
  //    lifts it, it lets go and glides back onto the clip (a step). Haru only, two solves a frame. ──
  const legs = (['Left', 'Right'] as const).map((sd) => ({ up: findBone(model, `${sd}UpLeg`), knee: findBone(model, `${sd}Leg`), foot: findBone(model, `${sd}Foot`), lock: new THREE.Vector3(), locked: false, w: 0, yaw: 0 }))
    .filter((l) => l.up && l.knee && l.foot) as { up: THREE.Bone; knee: THREE.Bone; foot: THREE.Bone; lock: THREE.Vector3; locked: boolean; w: number; yaw: number }[];
  const footLock = { on: false, ground: 0 };
  let plantH = -1;
  const _iA = new THREE.Vector3(), _iB = new THREE.Vector3(), _iC = new THREE.Vector3(), _iT = new THREE.Vector3(), _iU = new THREE.Vector3(), _iP = new THREE.Vector3();
  const _iQf = new THREE.Quaternion(), _iQ = new THREE.Quaternion(), _iQp = new THREE.Quaternion(), _iQw = new THREE.Quaternion(), _iE = new THREE.Euler();
  const turnBone = (b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
    if (!Number.isFinite(from.x + from.y + from.z + to.x + to.y + to.z)) return;
    if (from.lengthSq() < 1e-6 || to.lengthSq() < 1e-6) return;
    from.normalize(); to.normalize();
    if (from.dot(to) < -0.995) return; // guard antiparallel 180° knee/hip flip
    _iQ.setFromUnitVectors(from, to);
    b.getWorldQuaternion(_iQw); b.parent!.getWorldQuaternion(_iQp);
    const nextQ = _iQp.invert().multiply(_iQ.multiply(_iQw)).normalize();
    if (!validQ(nextQ)) return;
    b.quaternion.copy(nextQ);
    b.updateMatrixWorld(true);
  };
  const plant = (dt: number) => {
    if (legs.length !== 2) return;
    root.getWorldQuaternion(_iQw); _iE.setFromQuaternion(_iQw, 'YXZ');
    const yaw = _iE.y;
    model.updateMatrixWorld(true);
    // the floor-contact height of a foot bone, learnt standing still
    if (footLock.on && !acting && w.idle > 0.9) {
      const h = Math.min(legs[0].foot.getWorldPosition(_iC).y, legs[1].foot.getWorldPosition(_iA).y) - footLock.ground;
      if (h > 0.01 && h < 0.25) plantH = plantH < 0 ? h : plantH + (h - plantH) * 0.1;
    }
    if (plantH < 0) return;
    for (const l of legs) {
      l.foot.getWorldPosition(_iC);
      const planted = footLock.on && _iC.y - footLock.ground < plantH + 0.07;
      if (planted && !l.locked && l.w < 0.02) { l.locked = true; l.lock.copy(_iC); l.yaw = yaw; }
      if (l.locked) {
        const dy = Math.abs(Math.atan2(Math.sin(yaw - l.yaw), Math.cos(yaw - l.yaw)));
        if (!planted || Math.hypot(_iC.x - l.lock.x, _iC.z - l.lock.z) > 0.3 || dy > 0.7) l.locked = false;
      }
      l.w = THREE.MathUtils.clamp(l.w + (l.locked ? dt / 0.05 : -dt / 0.12), 0, 1);
      if (l.w <= 0.001) continue;
      exDirty = true; procDirty = true;   // undone before the next mixer pass like the other layers
      _iT.set(l.lock.x, _iC.y, l.lock.z).lerp(_iC, 1 - l.w);
      l.foot.getWorldQuaternion(_iQf);
      l.up.getWorldPosition(_iA); l.knee.getWorldPosition(_iB);
      const a = _iA.distanceTo(_iB), b = _iB.distanceTo(_iC);
      if (a < 0.05 || b < 0.05) continue;
      _iU.copy(_iT).sub(_iA);
      const uLen = _iU.length();
      if (uLen < 1e-4) continue;
      const d = THREE.MathUtils.clamp(uLen, Math.abs(a - b) + 1e-3, (a + b) * 0.995);
      _iU.divideScalar(uLen);
      // the knee keeps the way the motion bent it
      _iP.copy(_iB).sub(_iA); _iP.addScaledVector(_iU, -_iP.dot(_iU));
      if (_iP.lengthSq() < 1e-5) _iP.set(Math.sin(yaw), 0, Math.cos(yaw));
      _iP.normalize();
      const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -0.999, 0.999);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      const J = _iP.multiplyScalar(a * sinA).addScaledVector(_iU, a * cosA).add(_iA);
      turnBone(l.up, _iB.clone().sub(_iA), J.clone().sub(_iA));
      l.knee.getWorldPosition(_iB); l.foot.getWorldPosition(_iC);
      turnBone(l.knee, _iC.clone().sub(_iB), _iU.multiplyScalar(d).add(_iA).sub(_iB));
      // the foot keeps its own world turn (no ankle twist off the IK)
      l.foot.parent!.getWorldQuaternion(_iQp);
      const fq = _iQp.invert().multiply(_iQf).normalize();
      if (validQ(fq)) { l.foot.quaternion.copy(fq); l.foot.updateMatrixWorld(true); }
    }
  };
  // ── A blow taken: a damped spring tips the chest and neck away from it (the clip underneath carries on) ──
  const hurtBones = ['Spine', 'Spine1', 'Spine2', 'Neck'].map((n) => findBone(model, n)).filter(Boolean) as THREE.Bone[];
  const HURT_W = [0.25, 0.3, 0.3, 0.15];
  const hurtS = { a: 0, v: 0, axis: new THREE.Vector3(1, 0, 0) };
  const hurt = (from: THREE.Vector3, amount: number) => {
    root.getWorldPosition(_iA);
    const away = _iA.sub(from).setY(0);
    if (away.lengthSq() < 1e-6) return;
    hurtS.axis.set(0, 1, 0).cross(away.normalize());
    hurtS.v += 9 + 9 * THREE.MathUtils.clamp(amount, 0, 1);
  };
  const applyHurt = (dt: number) => {
    const f = hurtS;
    if (Math.abs(f.a) < 1e-3 && Math.abs(f.v) < 1e-2) { f.a = 0; f.v = 0; return; }
    const h = Math.min(dt, 1 / 60);
    for (let t = 0; t < dt; t += h) { const s2 = Math.min(h, dt - t); f.v += (-170 * f.a - 14 * f.v) * s2; f.a += f.v * s2; }
    f.a = THREE.MathUtils.clamp(f.a, -0.55, 0.55);
    exDirty = true;
    for (let i = 0; i < hurtBones.length; i++) {
      const b = hurtBones[i]; if (!b.parent) continue;
      b.parent.getWorldQuaternion(_iQp);
      _iQ.setFromAxisAngle(f.axis, f.a * HURT_W[i]);
      b.quaternion.premultiply(_iQp.clone().invert().multiply(_iQ).multiply(_iQp));
    }
  };
  // ── Guard (kamae): the stance's held pose over locomotion. The trunk and arms hold it whenever no blow runs (a blow
  //    fades in from it and back out to it); the legs and hips take its depth only while he stands, so the walk and
  //    run stay their own. The sword hand turns the blade onto the guard's line; the left hand holds the hilt. ──
  const GUARD_UP = ['Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];
  const GUARD_LOW = ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  type Held = { up: [THREE.Object3D, THREE.Quaternion][]; low: [THREE.Object3D, THREE.Quaternion][]; hip: THREE.Vector3 | null; blade: THREE.Vector3; hand: THREE.Vector3 | null; w: number };
  const guards: Record<string, Held> = {};
  let guardOn: string | null = null;
  const hipsBone = findBone(model, 'Hips'), neckBone = findBone(model, 'Neck');
  const _gq = new THREE.Quaternion(), _gr = new THREE.Quaternion(), _gd = new THREE.Vector3(), _gb = new THREE.Vector3();
  // the head as the chest carries it in the bind pose (chest → head, world-relative): the neck's natural line
  const chestBone = findBone(model, 'Spine2') ?? findBone(model, 'Spine1');
  const headOnChest = (() => {
    if (!chestBone || !headBone) return null;
    model.updateMatrixWorld(true);
    return chestBone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(headBone.getWorldQuaternion(new THREE.Quaternion()));
  })();
  const neckOnChest = chestBone && neckBone ? (model.updateMatrixWorld(true), chestBone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(neckBone.getWorldQuaternion(new THREE.Quaternion()))) : null;
  /** Turn bone `b` in the world by the part `k` of the turn that would bring `ref`'s world rotation onto `target`. */
  const turnToward = (b: THREE.Object3D, ref: THREE.Object3D, target: THREE.Quaternion, k: number) => {
    ref.getWorldQuaternion(_gq); _gr.copy(target).multiply(_gq.invert());                 // the world turn still needed
    _gq.identity().slerp(_gr, k);
    b.getWorldQuaternion(_gr); b.parent!.getWorldQuaternion(_iQp);
    b.quaternion.copy(_iQp.invert().multiply(_gq).multiply(_gr)).normalize();
    b.updateMatrixWorld(true);
  };
  const setGuards = (g: Record<string, { pose: GuardPose; blade: [number, number, number]; hand?: [number, number, number] }>) => {
    const held = (names: string[], pose: GuardPose) => names.map((n) => findBone(model, n)).filter((b): b is THREE.Bone => !!b && !!pose.q[b.name])
      .map((b) => [b, new THREE.Quaternion().fromArray(pose.q[b.name])] as [THREE.Object3D, THREE.Quaternion]);
    for (const [k, v] of Object.entries(g)) guards[k] = { up: held(GUARD_UP, v.pose), low: held(GUARD_LOW, v.pose), hip: v.pose.hip ? new THREE.Vector3(...v.pose.hip) : null, blade: new THREE.Vector3(...v.blade).normalize(), hand: v.hand ? new THREE.Vector3(...v.hand) : null, w: guards[k]?.w ?? 0 };
  };
  const guard = (name: string | null) => { guardOn = name && guards[name] ? name : null; };
  /** Lay the guards over the pose; returns how much of a guard the arms now hold (for the hilt grip). */
  const applyGuards = (dt: number, ow: number) => {
    let held = 0;
    for (const [k, gd] of Object.entries(guards)) {
      gd.w = THREE.MathUtils.clamp(gd.w + (k === guardOn ? dt : -dt) / 0.25, 0, 1);
      if (gd.w <= 0.001) continue;
      const e = gd.w * gd.w * (3 - 2 * gd.w);                     // eased
      const up = e * (1 - ow), low = e * (1 - ow) * w.idle;
      for (const [b, q] of gd.up) b.quaternion.slerp(q, up);
      for (const [b, q] of gd.low) b.quaternion.slerp(q, low);
      // the stance's depth: only the hips' height in the world (the rigs' armatures differ in which local axis is up)
      if (hipsBone?.parent && gd.hip && low > 0.001) {
        hipsBone.parent.updateMatrixWorld(true);
        const cur = hipsBone.parent.localToWorld(_gb.copy(hipsBone.position)), want = hipsBone.parent.localToWorld(_gd.copy(gd.hip));
        cur.y += (want.y - cur.y) * low;
        hipsBone.position.copy(hipsBone.parent.worldToLocal(cur));
      }
      // the sword hand where the kamae holds it (model space; a one-camera capture leaves the hands off-centre)
      if (gd.hand && rightArm && up > 0.001) {
        model.updateMatrixWorld(true);
        reachTwoBone(rightArm[0], rightArm[1], rightArm[2], _gd.copy(gd.hand).applyMatrix4(root.matrixWorld), up);   // metres on the fighter's own ground frame
      }
      // the blade onto the guard's line (model space → world), turning the sword hand about its wrist
      if (blade && hand && up > 0.001) {
        model.updateMatrixWorld(true);
        blade.tip.getWorldPosition(_gd).sub(blade.base.getWorldPosition(_gb)).normalize();
        _gb.copy(gd.blade).transformDirection(model.matrixWorld);
        _gq.setFromUnitVectors(_gd, _gb); _gr.identity().slerp(_gq, up);
        hand.getWorldQuaternion(_gq); hand.parent!.getWorldQuaternion(_iQp);
        hand.quaternion.copy(_iQp.invert().multiply(_gr).multiply(_gq)).normalize();
      }
      held = Math.max(held, up);
    }
    // the head on the neck's own line: the idle's neck turn countered a chest twist the guard takes away, so over a
    // guard the neck and head go back to sitting on the chest as in the bind pose (the neck half,
    // the head the rest). Held to the chest, not the world: a world-level head kinked the neck 48° on the walk and
    // pushed it 9 cm sideways in jōdan.
    // And through a katana cut: the captures come from one camera, which never sees the neck, so the solve bent it
    // 50-85° off the chest mid-swing (the head 20-46°). The cut keeps the neck's own line; the trunk and arms are the capture's.
    const neckW = Math.max(held, acting && acting.name.startsWith('blade') ? ow : 0);
    if (neckW > 0.001 && neckBone && headBone && chestBone && headOnChest && neckOnChest) {
      model.updateMatrixWorld(true);
      const chestQ = chestBone.getWorldQuaternion(new THREE.Quaternion());
      turnToward(neckBone, neckBone, chestQ.clone().multiply(neckOnChest), neckW);   // the neck on the chest, as built
      turnToward(headBone, headBone, chestQ.multiply(headOnChest), neckW);           // the head on the neck
    }
    if (held > 0) procDirty = true;
    return held;
  };
  const origUpdate = mixer.update.bind(mixer);
  mixer.update = (dt: number) => {
    // A one-shot fades in over 80 ms and out over its last 180 ms; locomotion fills the rest.
    let ow = 0;
    if (acting) {
      acting.t += dt;
      if (acting.hitT && acting.t >= acting.hitT) { acting.a.setEffectiveTimeScale(acting.post); acting.hitT = 0; }
      // the tail blends back over 220 ms: the follow-through finishes before the stance returns
      ow = acting.cut ? acting.cut.w * THREE.MathUtils.clamp(1 - (acting.t - acting.cut.t) / 0.16, 0, 1)
        : THREE.MathUtils.clamp(Math.min(acting.t / acting.fadeIn, (acting.dur - acting.t) / 0.22), 0, 1);
      acting.a.setEffectiveWeight(ow);
      if (acting.t >= acting.dur) { acting.a.stop(); acting = null; ow = 0; }
    }
    let lw = 0;
    if (leaving) {
      leaving.w -= dt / 0.1;
      if (leaving.w <= 0 || (acting && leaving.a === acting.a)) { if (!acting || leaving.a !== acting.a) leaving.a.stop(); leaving = null; }
      else { lw = Math.min(leaving.w, 1 - ow); leaving.a.setEffectiveWeight(lw); }
    }
    ow = Math.min(1, ow + lw);
    if (manual) { // review/cutscene override
      for (const [k, a] of Object.entries(actions)) a.setEffectiveWeight(k === manual ? 1 - ow : 0);
    } else {
      actions.idle.setEffectiveWeight(w.idle * (1 - ow));
      actions.walk.setEffectiveWeight(w.walk * (1 - ow));
      actions.run.setEffectiveWeight(w.run * (1 - ow));
    }
    // Undo ALL previous-frame procedural layers (posture, strike exaggeration, hurt spring, leg IK, forge bearing)
    // AND reset unkeyed bones (Spine1) to clean bind rest BEFORE the mixer evaluates this frame!
    if (procDirty) {
      for (let i = 0; i < procBones.length; i++) {
        const pb = procBones[i];
        pb.b.quaternion.copy(pb.unkeyedReset ? pb.restQ : pb.plainQ);
      }
      procDirty = false;
    } else {
      for (let i = 0; i < procBones.length; i++) {
        if (procBones[i].unkeyedReset) procBones[i].b.quaternion.copy(procBones[i].restQ);
      }
    }
    if (postDirty) { for (let i = 0; i < 3; i++) postBones[i]!.quaternion.copy(postPlain[i]); postDirty = false; }
    if (exDirty) { for (let i = 0; i < exBones.length; i++) exBones[i].b.quaternion.copy(exPlain[i]); exDirty = false; }
    const r = origUpdate(dt);
    // Snapshot clean post-mixer pose for every humanoid bone (recover any non-finite bone immediately)
    for (let i = 0; i < procBones.length; i++) {
      const pb = procBones[i];
      if (!validQ(pb.b.quaternion)) pb.b.quaternion.copy(pb.restQ);
      pb.plainQ.copy(pb.b.quaternion);
    }
    for (let i = 0; i < exBones.length; i++) exPlain[i].copy(exBones[i].b.quaternion);
    if (!manual) { model.updateMatrixWorld(true); posture(1 - 0.7 * ow); }
    if (acting && exRef && ow > 0.01) {
      exDirty = true; procDirty = true;
      const k = 1 + (exGain - 1) * ow;
      for (let i = 0; i < exBones.length; i++) {
        const e = exBones[i];
        if (e.leg && !exLegs) continue;
        const q = e.b.quaternion, ref = exRef[i];
        if (!validQ(q) || !validQ(ref)) continue;
        _exD.copy(_exI.copy(ref).invert()).multiply(q).normalize();          // the turn the blow made from the stance
        if (_exD.w < 0) { _exD.x *= -1; _exD.y *= -1; _exD.z *= -1; _exD.w *= -1; }
        const ang = 2 * Math.acos(THREE.MathUtils.clamp(_exD.w, -1, 1));
        if (ang < 1e-3 || ang > Math.PI - 1e-3) continue;
        const s2 = Math.sin(ang / 2);
        if (s2 < 1e-4) continue;
        const extra = Math.min(ang * (k - 1) * e.share, e.share < 1 ? 0.18 : 0.52);   // at most ~10° on the trunk, ~30° on a limb
        const na = Math.min(Math.PI - 0.05, ang + extra);
        const sc = Math.sin(na / 2) / s2;
        _exD.set(_exD.x * sc, _exD.y * sc, _exD.z * sc, Math.cos(na / 2)).normalize();
        const outQ = _exI.copy(ref).multiply(_exD).normalize();
        if (validQ(outQ)) q.copy(outQ);
      }
    } else if (!acting) exRef = null;
    const guardHeld = manual ? 0 : applyGuards(dt, ow);
    // a cut's blade continues the arms (shoulders → hands): one camera never sees the wrists turn, so the captured
    // wrist leaves the blade standing up at the hit; the arms' line is where a kendōka's sword points
    if (!manual && acting && blade && hand && rightArm && leftArm && acting.name.startsWith('blade') && ow > 0.01) {
      model.updateMatrixWorld(true);
      const sh = rightArm[0].getWorldPosition(_gb).add(leftArm[0].getWorldPosition(_hilt)).multiplyScalar(0.5);
      const want = hand.getWorldPosition(_gd).sub(sh); want.y += 0.12 * want.length();   // the point a little above the arms
      blade.tip.getWorldPosition(_hilt).sub(blade.base.getWorldPosition(sh));
      if (want.lengthSq() > 1e-4 && _hilt.lengthSq() > 1e-6) {
        _gq.setFromUnitVectors(_hilt.normalize(), want.normalize()); _gr.identity().slerp(_gq, ow * 0.85);
        hand.getWorldQuaternion(_gq); hand.parent!.getWorldQuaternion(_iQp);
        hand.quaternion.copy(_iQp.invert().multiply(_gr).multiply(_gq)).normalize();
        procDirty = true;
      }
    }
    if (!manual) { applyHurt(dt); plant(dt); }
    // a katana cut is two-handed, and so is every guard: the left hand onto the hilt below the right (hiltGrip.ts)
    const gripW = Math.max(acting && acting.name.startsWith('blade') ? ow : 0, guardHeld);
    if (blade && leftArm && gripW > 0.01) {
      model.updateMatrixWorld(true);
      reachTwoBone(leftArm[0], leftArm[1], leftArm[2], hiltPoint(blade.base, blade.tip, 0.28, _hilt), gripW);
      procDirty = true;
    }
    // Final finite-pose safeguard before springs/cloth/skinning consume the skeleton
    for (let i = 0; i < procBones.length; i++) {
      const pb = procBones[i];
      if (!validQ(pb.b.quaternion)) pb.b.quaternion.copy(pb.plainQ);
    }
    hair?.update(dt);
    if (face) {
      // the strike's grimace is laid over whatever else the face was asked (only while one runs, and once to let go)
      const strike = acting ? Math.min(1, ow * 1.4) : 0;
      if (strike > 0 || lastStrike > 0) for (const [ch, v] of Object.entries(STRIKE)) face.expression[ch] = v * strike;
      lastStrike = strike;
      face.exertion = Math.min(1, 0.45 * runShare + 0.5 * strike);
      face.update(dt);
    }
    if (forge) { procDirty = true; forge.update(dt); }
    return r;
  };
  return {
    root, mixer, play, setLocomotion, act, cancel, hand, blade, hair, hero, addMove, model, forge, face, footLock, hurt, setGuards, guard,
    get acting() { return acting ? { name: acting.name, t: acting.t, dur: acting.dur } : null; },
  };
}
