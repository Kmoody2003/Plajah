// The avatars a player can be in Apex: their own Plajah avatar (Character Designer), the kaiju (Chora, Reello, Tutto),
// and characters from the other Plajah games (Void Stalker from Vesselbound, Jack Thorne and Elise Carter from
// Ravencrest, the Scribe from Lexicon). Every one loads to the same shape: a root at human height, feet on y = 0,
// facing +Z, and update(dt, speed, air) that blends idle → walk → run from the ground speed.
//
// Motion comes from what each game already has: Elise's own clips; Jack takes the Soldier rig's mocap through
// Ravencrest's bone map; the Character Forge bodies (Void Stalker, the Scribe) take the CMU walk and run as Lexicon
// does; the kaiju hop (their own clips). The Plajah avatar (12-13 on-foot pass) takes the same CMU captures baked onto
// its own humanoid skeleton: a walk, a jog, a standing wait and a mid-air pose from a jump, each walk / run cut to its
// cleanest loop, its stride measured so the blend plays it at the speed the feet really cover (no sliding), feet
// planted by playkit/character/footPlant.ts, dual-quaternion skinned on the WebGPU renderer (Character Forge standard).
// The procedural poser stays as its fallback (a capture that fails to load) and for the seat.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createAvatarFrom, createPlayerAvatar } from './playerAvatar';
import { FOOT, footLocomotion, type FootGait } from '../../../../playkit/character/footMotor';
import { unlocks, onUnlocks, unlocksReady } from './unlocks';
import { FootPlant, bestLoop, restSole } from '../../../../playkit/character/footPlant';
export { unlocksReady };

export type AvatarId = 'plajah' | 'chora' | 'reello' | 'tutto' | 'void_stalker' | 'jack' | 'elise' | 'scribe';
export type Ability = 'glide';

export interface RosterEntry {
  id: AvatarId;
  name: string;
  /** where the character comes from, shown on its card */
  from: string;
  accent: string;
  /** standing height in metres once loaded */
  height: number;
  abilities: Ability[];
  /** null: the model is not in the project yet */
  url: string | null;
  /** on-foot walk / run speeds (m/s); default the shared foot motor's (Ravencrest 2.0 / 5.6) */
  gait?: FootGait;
  /** played any of these games (catalog ids, data/plajahGamesCatalog.ts) to wear this character; absent: always yours */
  unlock?: { games: readonly string[]; hint: string };
}

const KITH_GAMES = ['kith-circuit', 'kith-tennis', 'kith-kombat', 'kith-crystals', 'kith-rhythm', 'kith-quest'] as const;
const PLAY = (games: readonly string[], game: string) => ({ games, hint: `PLAY ${game} TO UNLOCK` });

export const ROSTER: RosterEntry[] = [
  { id: 'plajah', name: 'Your avatar', from: 'Character Designer', accent: '#b18cff', height: 0, abilities: [], url: '/games/apex/avatar/body.glb' },
  { id: 'void_stalker', name: 'Void Stalker', from: 'Vesselbound', accent: '#8a5cff', height: 1.86, abilities: ['glide'], url: '/games/rift-realm/assets/characters/void_stalker.glb', gait: { walk: 2.2, run: 7.4 }, unlock: PLAY(['rift-realm'], 'VESSELBOUND') },
  { id: 'jack', name: 'Jack Thorne', from: 'Ravencrest', accent: '#e0a040', height: 1.82, abilities: [], url: '/games/ravencrest/assets/characters/jack_thorne.glb', unlock: PLAY(['ravencrest'], 'RAVENCREST') },
  { id: 'elise', name: 'Elise Carter', from: 'Ravencrest', accent: '#d94a6a', height: 1.68, abilities: [], url: '/games/ravencrest/assets/characters/elise.glb', unlock: PLAY(['ravencrest'], 'RAVENCREST') },
  { id: 'scribe', name: 'The Scribe', from: 'Lexicon', accent: '#e8c35a', height: 1.8, abilities: [], url: '/games/lexicon/assets/characters/scribe.glb', unlock: PLAY(['lexicon'], 'LEXICON') },
  { id: 'chora', name: 'Chora', from: 'Kith', accent: '#ff2d9a', height: 1.55, abilities: [], url: '/models/mascots/v2/chora.glb', gait: { walk: 1.6, run: 4.4 }, unlock: PLAY(KITH_GAMES, 'ANY KITH GAME') },
  { id: 'reello', name: 'Reello', from: 'Kith', accent: '#ff8c00', height: 1.55, abilities: [], url: '/models/mascots/v2/reello.glb', gait: { walk: 1.6, run: 4.4 }, unlock: PLAY(KITH_GAMES, 'ANY KITH GAME') },
  { id: 'tutto', name: 'Tutto', from: 'Kith', accent: '#00daf3', height: 1.55, abilities: [], url: null, gait: { walk: 1.6, run: 4.4 }, unlock: PLAY(KITH_GAMES, 'ANY KITH GAME') },
];
export const ROSTER_BY_ID = new Map(ROSTER.map((r) => [r.id, r]));

/** this player may wear it: admins all; otherwise its game has been played (their own avatar always) */
export function isUnlocked(id: AvatarId): boolean {
  const e = ROSTER_BY_ID.get(id);
  if (!e?.url) return false;
  const u = unlocks();
  return !e.unlock || u.admin || e.unlock.games.some((g) => u.played.has(g));
}

const PICK_KEY = 'apex.avatar.pick';
/** the pick, if it is unlocked (a locked pick, e.g. saved on a shared device, falls back to the Plajah avatar) */
export function pickedAvatar(): AvatarId {
  try { const v = localStorage.getItem(PICK_KEY) as AvatarId | null; if (v && isUnlocked(v)) return v; } catch { /* storage blocked */ }
  return 'plajah';
}
const listeners = new Set<(id: AvatarId) => void>();
// the unlocks arrived (or changed): whoever wears the pick reloads if what may be worn changed
let lastWorn: AvatarId | null = null;
onUnlocks(() => { const id = pickedAvatar(); const was = lastWorn; lastWorn = id; if (was !== null && id !== was) for (const f of listeners) f(id); });   // the first answer: the wearers load after unlocksReady
export function setPickedAvatar(id: AvatarId): void {
  if (!isUnlocked(id)) return;
  lastWorn = id;
  try { localStorage.setItem(PICK_KEY, id); } catch { /* storage blocked */ }
  for (const f of listeners) f(id);
}
/** the player has picked an avatar on this device (until then a game shows their account photo: feedback rule, menuAvatar.ts) */
export function hasPickedAvatar(): boolean { try { return localStorage.getItem(PICK_KEY) !== null; } catch { return false; } }
export function onPickedAvatar(f: (id: AvatarId) => void): () => void { listeners.add(f); return () => listeners.delete(f); }

export interface RosterAvatar {
  id: AvatarId;
  root: THREE.Group;
  height: number;
  /** speed: ground speed in m/s; air: airborne (jumping, falling, gliding); turn: the body's turn rate (rad/s), for
   *  stepping round on the spot */
  update(dt: number, speed: number, air?: boolean, turn?: number): void;
  /** clip-driven bodies: the foot plant / ground fit to run after update (the walker gives it the floor) */
  feet?: FootPlant | null;
  /** walk / run speeds for this body (the foot motor's gait) */
  gait: FootGait;
  /** the head bone, for the first-person camera (null: use the height) */
  head: THREE.Object3D | null;
  /** the Plajah avatar's procedural poser, for extra turns after update (the menu's idle) */
  poser?: import('../../../../playkit/avatar/avatarPoser').ContractPoser;
  /** the Void Stalker's bat wings (Vesselbound's, rigged from his cloak): set target.open / sweep, then update(dt) */
  wings?: import('../../../../playkit/character/batWings').BatWings | null;
  /** free the clothes and hair made for this copy (another player's figure leaving) */
  dispose?(): void;
}

const MOCAP = (id: string) => `/games/ravencrest/assets/mocap/${id}.fbx`;
const SOLDIER_URL = '/models/halloween/base_rigs/Soldier.glb';
const gltfCache = new Map<string, Promise<THREE.Group & { animations: THREE.AnimationClip[] }>>();
let gltfLoader: GLTFLoader | null = null;
function loadGltf(url: string) {
  let p = gltfCache.get(url);
  if (!p) {
    // the kaiju GLBs are Draco-compressed; the decoder is served from /draco/ (public/draco)
    gltfLoader ??= new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/'));
    p = gltfLoader.loadAsync(url).then((g) => { const s = g.scene as THREE.Group & { animations: THREE.AnimationClip[] }; s.animations = g.animations; return s; });
    p.catch(() => gltfCache.delete(url));                                  // a failed load can be tried again
    gltfCache.set(url, p);
  }
  return p;
}
let cmu: Promise<{ walk: THREE.Group; run: THREE.Group }> | null = null;
const loadCmu = () => (cmu ??= Promise.all([new FBXLoader().loadAsync(MOCAP('02_01')), new FBXLoader().loadAsync(MOCAP('02_03'))]).then(([walk, run]) => ({ walk, run })));

/** stand the model on y = 0 at `height` metres, centred, inside a new root */
function standUp(model: THREE.Object3D, height: number): { root: THREE.Group; scale: number } {
  model.updateMatrixWorld(true);                                   // skinned clones measure wrong without this (the 6x Jack bug)
  const box = new THREE.Box3().setFromObject(model, true);
  const h = Math.max(1e-3, box.max.y - box.min.y), k = height / h;
  model.scale.multiplyScalar(k);
  model.updateMatrixWorld(true);
  box.setFromObject(model, true);
  const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
  const root = new THREE.Group();
  root.add(model);
  model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
  return { root, scale: k };
}

/** idle / walk / run weighted as Ravencrest and Era Clash weigh them (playkit footLocomotion), with an air clip faded over them */
function locomotion(mixer: THREE.AnimationMixer, clips: { idle: THREE.AnimationClip; walk: THREE.AnimationClip; run: THREE.AnimationClip; air?: THREE.AnimationClip }, gait: FootGait, natural?: { walk: number; run: number }, maxRun?: number) {
  const act = {
    idle: mixer.clipAction(clips.idle), walk: mixer.clipAction(clips.walk), run: mixer.clipAction(clips.run),
    air: clips.air ? mixer.clipAction(clips.air) : null,
  };
  for (const a of Object.values(act)) if (a) { a.play(); a.setEffectiveWeight(0); }
  act.idle.setEffectiveWeight(1);
  const blend = footLocomotion(act, natural, maxRun);
  let airW = 0, turnW = 0;
  return (dt: number, speed: number, air = false, turn = 0): void => {
    // turning on the spot steps round: a slow walk under the stand, as the body turns (no gliding pivot on planted feet)
    const s = Math.abs(speed), tw = s < 0.6 && !air ? THREE.MathUtils.smoothstep(Math.abs(turn), 0.8, 3.5) : 0;
    turnW += (tw - turnW) * (1 - Math.exp(-dt * 8));
    const w = blend(dt, Math.max(s, turnW * gait.walk * 0.45), gait);
    airW += ((air && act.air ? 1 : 0) - airW) * (1 - Math.exp(-dt * 10));
    act.idle.setEffectiveWeight(w.idle * (1 - airW));
    if (act.walk === act.run) act.walk.setEffectiveWeight((w.walk + w.run) * (1 - airW));
    else { act.walk.setEffectiveWeight(w.walk * (1 - airW)); act.run.setEffectiveWeight(w.run * (1 - airW)); }
    if (act.air) act.air.setEffectiveWeight(airW);
    mixer.update(dt);
  };
}

const headOf = (o: THREE.Object3D): THREE.Object3D | null => {
  let found: THREE.Object3D | null = null;
  o.traverse((b) => { if (!found && (b as THREE.Bone).isBone && /^(mixamorig:)?head$/i.test(b.name)) found = b; });
  return found;
};

// the CMU captures on the Plajah body's humanoid skeleton (leftUpperLeg… / spine, chest, upperChest): the contract map
// of Era Clash's retarget with the Plajah names (its 'Hips' key is the bone it reads the bob from: see bakeCmu)
const CMU_TO_PLAJAH = {
  map: {
    Hips: 'hip', spine: 'abdomen', upperChest: 'chest', neck: 'neck', head: 'head',
    leftShoulder: 'lCollar', leftUpperArm: 'lShldr', leftLowerArm: 'lForeArm', leftHand: 'lHand',
    rightShoulder: 'rCollar', rightUpperArm: 'rShldr', rightLowerArm: 'rForeArm', rightHand: 'rHand',
    leftUpperLeg: 'lThigh', leftLowerLeg: 'lShin', leftFoot: 'lFoot',
    rightUpperLeg: 'rThigh', rightLowerLeg: 'rShin', rightFoot: 'rFoot',
  },
  dirChild: {
    spine: 'upperChest', upperChest: 'neck', neck: 'head',
    leftShoulder: 'leftUpperArm', leftUpperArm: 'leftLowerArm', leftLowerArm: 'leftHand',
    rightShoulder: 'rightUpperArm', rightUpperArm: 'rightLowerArm', rightLowerArm: 'rightHand',
    leftUpperLeg: 'leftLowerLeg', leftLowerLeg: 'leftFoot', rightUpperLeg: 'rightLowerLeg', rightLowerLeg: 'rightFoot',
  },
  dstLegs: ['leftUpperLeg', 'rightUpperLeg'] as [string, string], srcLegs: ['lThigh', 'rThigh'] as [string, string],
};
const fbxCache = new Map<string, Promise<THREE.Group>>();
const loadFbx = (url: string) => { let p = fbxCache.get(url); if (!p) { p = new FBXLoader().loadAsync(url); p.catch(() => fbxCache.delete(url)); fbxCache.set(url, p); } return p; };

/** A CMU capture baked onto the Plajah body, and the metres a second its feet cover over [t0, t1] at this body's size. */
export async function bakeCmu(model: THREE.Object3D, url: string, name: string): Promise<{ clip: THREE.AnimationClip; stride: (t0: number, t1: number) => number }> {
  const [{ retarget }, fbx] = await Promise.all([import('../../../era-clash-3d/src/core/character'), loadFbx(url)]);
  // the retarget reads the hips as 'Hips': name the Plajah hips so for the bake, and the clip's track back after
  let hips: THREE.Object3D | null = null;
  model.traverse((o) => { if (!hips && (o as THREE.Bone).isBone && o.name === 'hips') hips = o; });
  if (!hips) throw new Error('no hips bone');
  const h = hips as THREE.Object3D;
  h.name = 'Hips';
  let clip: THREE.AnimationClip;
  try { clip = retarget(model, fbx, fbx.animations[0], name, CMU_TO_PLAJAH as never); }
  finally { h.name = 'hips'; }
  for (const t of clip.tracks) if (t.name.startsWith('Hips.')) t.name = 'hips' + t.name.slice(4);
  // the stride: the capture's hips travel over the span, scaled by leg length (hip height over the lowest bone)
  const bonesY = (r: THREE.Object3D) => { let lo = Infinity, hip = 0; r.updateMatrixWorld(true); r.traverse((o) => { if ((o as THREE.Bone).isBone) { const y = o.getWorldPosition(_w).y; lo = Math.min(lo, y); if (o.name === 'hips' || o.name === 'hip') hip = y; } }); return hip - lo; };
  const srcHip = (() => { let b: THREE.Object3D | null = null; fbx.traverse((o) => { if (!b && o.name === 'hip') b = o; }); return b as THREE.Object3D | null; })();
  const mixer = new THREE.AnimationMixer(fbx), act = mixer.clipAction(fbx.animations[0]); act.play();
  mixer.setTime(0); const k = bonesY(model) / Math.max(1e-4, bonesY(fbx));
  const stride = (t0: number, t1: number) => {
    if (!srcHip || t1 <= t0) return 0;
    mixer.setTime(t0); fbx.updateMatrixWorld(true); const a = srcHip.getWorldPosition(new THREE.Vector3());
    mixer.setTime(t1); fbx.updateMatrixWorld(true); const b = srcHip.getWorldPosition(new THREE.Vector3());
    return (Math.hypot(b.x - a.x, b.z - a.z) / (t1 - t0)) * k;
  };
  return { clip, stride };
}
const _w = new THREE.Vector3();
const ERA_MOCAP = (id: string) => `/games/era-clash/3d/assets/mocap/${id}.fbx`;

export interface AvatarLoadOpts {
  /** the renderer is three's WebGPURenderer (either backend): skin with dual quaternions */
  dq?: boolean;
  /** another player's look for the 'plajah' avatar (default: this player's own) */
  config?: import('../../../../playkit/avatar/bodyKit').AvatarConfig;
}

/** Load one roster avatar (null if its model can't be loaded). Each call makes an independent copy. */
export async function loadRosterAvatar(id: AvatarId, opts: AvatarLoadOpts = {}): Promise<RosterAvatar | null> {
  const entry = ROSTER_BY_ID.get(id);
  if (!entry?.url) return null;
  try {
    if (id === 'plajah') {
      const av = opts.config ? await createAvatarFrom(opts.config) : await createPlayerAvatar();
      if (!av) return null;
      let gait = entry.gait ?? { walk: FOOT.walk, run: FOOT.run };
      const model = av.root.children[0] ?? av.root;
      if (opts.dq && av.dresser) {
        try {                                                                                 // on foot the camera comes close: the living skin, clear eyes and lit hair the host has
          const { livingEyesOnRoot, livingHairOnRoot, livingSkinOnBody } = await import('../../../../playkit/character/livingSkin');
          await av.skinReady; livingSkinOnBody(av.dresser.body as unknown as THREE.Mesh); livingEyesOnRoot(av.root); livingHairOnRoot(av.root);
        } catch (e) { console.warn('[avatar] living skin:', e); }
      }
      if (opts.dq) {
        try {
          const { enableDualQuaternionSkinning } = await import('../../../../playkit/character/dqSkinning');
          model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) enableDualQuaternionSkinning(o as THREE.SkinnedMesh); });
        } catch (e) { console.warn('[avatar] dual-quaternion skinning:', e); }
      }
      // the captures: walk 02_01, jog 02_03, the strong man's wait 137_41 (standing), the jump 141_04 (its top: mid-air)
      try {
        const [walkB, runB, idleB, jumpB] = await Promise.all([
          bakeCmu(model, MOCAP('02_01'), 'walk'), bakeCmu(model, MOCAP('02_03'), 'run'),
          bakeCmu(model, MOCAP('137_41'), 'idle').catch(() => null), bakeCmu(model, ERA_MOCAP('141_04'), 'air').catch(() => null),
        ]);
        const walkL = bestLoop(walkB.clip), runL = bestLoop(runB.clip, 30, 0.5, 1.2);
        const natural = { walk: walkB.stride(walkL.t0, walkL.t1) || 1.45, run: runB.stride(runL.t0, runL.t1) || 4.3 };
        const idle = idleB ? bestLoop(idleB.clip, 30, 2.0, 4.5).clip : THREE.AnimationUtils.subclip(walkB.clip, 'idle', 0, 8, 30);
        let air: THREE.AnimationClip | undefined;
        if (jumpB) {
          // the top of the leap: the hips' highest frame, held a short breath either side
          const hipT = jumpB.clip.tracks.find((t) => t.name === 'hips.position');
          if (hipT) {
            let top = 0; for (let f = 1; f < hipT.times.length; f++) if (hipT.values[f * 3 + 1] > hipT.values[top * 3 + 1]) top = f;
            air = THREE.AnimationUtils.subclip(jumpB.clip, 'air', Math.max(0, top - 4), Math.min(hipT.times.length - 1, top + 4), 30);
          }
        }
        // the jog capture sprints by stepping quicker (to 1.7x: a sprinter's ~4.7 steps a second) and the top speed is
        // what that cadence covers, so the feet never out-run the ground: about 5.2 m/s for this body
        const MAX_RUN = 1.7;
        gait = { walk: gait.walk, run: Math.min(gait.run, natural.run * MAX_RUN) };
        const mixer = new THREE.AnimationMixer(model);
        const step = locomotion(mixer, { idle, walk: walkL.clip, run: runL.clip, air }, gait, natural, MAX_RUN);
        const feet = new FootPlant(model, { sole: restSole(model) });
        console.info('[avatar] plajah captures', JSON.stringify({ natural: { walk: +natural.walk.toFixed(2), run: +natural.run.toFixed(2) }, walk: +walkL.clip.duration.toFixed(2), run: +runL.clip.duration.toFixed(2), air: !!air, feet: feet.ok }));
        return {
          id, root: av.root, height: 1.75, head: headOf(av.root), poser: av.poser, gait, feet: feet.ok ? feet : null, dispose: () => av.dresser?.clear(),
          update: (dt, speed, isAir = false, turn = 0) => { feet.restore(); step(dt, speed, isAir, turn); av.tick(dt); },
        };
      } catch (e) {
        console.warn('[avatar] the captures did not load, the procedural walk stands in:', e);
      }
      let phase = 0, t = 0;
      return {
        id, root: av.root, height: 1.75, head: headOf(av.root), poser: av.poser, gait,
        update: (dt, speed, air = false) => {
          t += dt;
          const s = Math.abs(speed), run = s > (FOOT.walk + FOOT.run) / 2;
          phase += dt * (run ? 2.6 : 1.9) * Math.min(1.6, s / (run ? 4 : 1.4)) * Math.PI;
          av.walk({ phase, amp: Math.min(1, s / 1.4) * (run ? 0.75 : 0.45), run, air: air ? 1 : 0, speed: s, t });
          av.tick(dt);
        },
      };
    }

    const src = await loadGltf(entry.url);
    const model = cloneSkinned(src) as THREE.Group;
    // Void Stalker's wings are rigged from his cloak at load, as Vesselbound does (the GLB is untouched)
    let wings: RosterAvatar['wings'] = null;
    if (entry.abilities.includes('glide')) {
      try { const { BatWings } = await import('../../../../playkit/character/batWings'); wings = BatWings.create(model); }
      catch (e) { console.warn('[avatar] wings:', e); }
    }
    const mixer = new THREE.AnimationMixer(model);
    const { root } = standUp(model, entry.height);
    let step: (dt: number, speed: number, air?: boolean) => void;
    const gait = entry.gait ?? { walk: FOOT.walk, run: FOOT.run };

    if (id === 'elise') {
      const get = (n: string) => src.animations.find((c) => c.name === n)!;
      step = locomotion(mixer, { idle: get('idle'), walk: get('walk'), run: get('run') }, gait);
    } else if (id === 'jack') {
      const { retarget, SOLDIER_TO_JACK } = await import('../../../era-clash-3d/src/core/character');
      const soldier = await loadGltf(SOLDIER_URL);
      const clip = (n: string) => retarget(model, soldier, soldier.animations.find((c) => c.name === n)!, n.toLowerCase(), SOLDIER_TO_JACK);
      step = locomotion(mixer, { idle: clip('Idle'), walk: clip('Walk'), run: clip('Run') }, gait);
    } else if (id === 'void_stalker' || id === 'scribe') {
      const [{ retarget, CMU_TO_CONTRACT }, mo] = await Promise.all([import('../../../era-clash-3d/src/core/character'), loadCmu()]);
      const walk = retarget(model, mo.walk, mo.walk.animations[0], 'walk', CMU_TO_CONTRACT);
      const run = retarget(model, mo.run, mo.run.animations[0], 'run', CMU_TO_CONTRACT);
      const idle = THREE.AnimationUtils.subclip(walk, 'idle', 0, 8, 30);            // the capture's standing start, as Lexicon does
      step = locomotion(mixer, { idle, walk, run }, gait);
    } else {
      // the kaiju: they hop to get about (their own hop clip, quicker as they speed up)
      const get = (n: string) => src.animations.find((c) => c.name === n);
      const idle = get('idle') ?? src.animations[0], hop = get('hop') ?? idle;
      step = locomotion(mixer, { idle, walk: hop, run: hop, air: hop }, gait, { walk: 1.2, run: 3.2 });
    }
    return { id, root, height: entry.height, head: headOf(model), update: step, wings, gait };
  } catch (e) {
    console.warn('[avatar] could not load', id, e);
    return null;
  }
}
