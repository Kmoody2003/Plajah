// The avatars a player can be in Apex: their own Plajah avatar (Character Designer), the kaiju (Chora, Reello, Tutto),
// and characters from the other Plajah games (Void Stalker from Vesselbound, Jack Thorne and Elise Carter from
// Ravencrest, the Scribe from Lexicon). Every one loads to the same shape: a root at human height, feet on y = 0,
// facing +Z, and update(dt, speed, air) that blends idle → walk → run from the ground speed.
//
// Motion comes from what each game already has: Elise's own clips; Jack takes the Soldier rig's mocap through
// Ravencrest's bone map; the Character Forge bodies (Void Stalker, the Scribe) take the CMU walk and run as Lexicon
// does; the kaiju hop (their own clips); the Plajah avatar keeps its procedural poser.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createPlayerAvatar } from './playerAvatar';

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
}

export const ROSTER: RosterEntry[] = [
  { id: 'plajah', name: 'Your avatar', from: 'Character Designer', accent: '#b18cff', height: 0, abilities: [], url: '/games/apex/avatar/body.glb' },
  { id: 'void_stalker', name: 'Void Stalker', from: 'Vesselbound', accent: '#8a5cff', height: 1.86, abilities: ['glide'], url: '/games/rift-realm/assets/characters/void_stalker.glb' },
  { id: 'jack', name: 'Jack Thorne', from: 'Ravencrest', accent: '#e0a040', height: 1.82, abilities: [], url: '/games/ravencrest/assets/characters/jack_thorne.glb' },
  { id: 'elise', name: 'Elise Carter', from: 'Ravencrest', accent: '#d94a6a', height: 1.68, abilities: [], url: '/games/ravencrest/assets/characters/elise.glb' },
  { id: 'scribe', name: 'The Scribe', from: 'Lexicon', accent: '#e8c35a', height: 1.8, abilities: [], url: '/games/lexicon/assets/characters/scribe.glb' },
  { id: 'chora', name: 'Chora', from: 'Plajah kaiju', accent: '#ff2d9a', height: 1.55, abilities: [], url: '/models/mascots/v2/chora.glb' },
  { id: 'reello', name: 'Reello', from: 'Plajah kaiju', accent: '#ff8c00', height: 1.55, abilities: [], url: '/models/mascots/v2/reello.glb' },
  { id: 'tutto', name: 'Tutto', from: 'Plajah kaiju', accent: '#00daf3', height: 1.55, abilities: [], url: null },
];
export const ROSTER_BY_ID = new Map(ROSTER.map((r) => [r.id, r]));

const PICK_KEY = 'apex.avatar.pick';
export function pickedAvatar(): AvatarId {
  try { const v = localStorage.getItem(PICK_KEY) as AvatarId | null; if (v && ROSTER_BY_ID.get(v)?.url) return v; } catch { /* storage blocked */ }
  return 'plajah';
}
const listeners = new Set<(id: AvatarId) => void>();
export function setPickedAvatar(id: AvatarId): void {
  if (!ROSTER_BY_ID.get(id)?.url) return;
  try { localStorage.setItem(PICK_KEY, id); } catch { /* storage blocked */ }
  for (const f of listeners) f(id);
}
export function onPickedAvatar(f: (id: AvatarId) => void): () => void { listeners.add(f); return () => listeners.delete(f); }

export interface RosterAvatar {
  id: AvatarId;
  root: THREE.Group;
  height: number;
  /** speed: ground speed in m/s; air: airborne (jumping, falling, gliding) */
  update(dt: number, speed: number, air?: boolean): void;
  /** the head bone, for the first-person camera (null: use the height) */
  head: THREE.Object3D | null;
  /** the Plajah avatar's procedural poser, for extra turns after update (the menu's idle) */
  poser?: import('../../../../playkit/avatar/avatarPoser').ContractPoser;
  /** the Void Stalker's bat wings (Vesselbound's, rigged from his cloak): set target.open / sweep, then update(dt) */
  wings?: import('../../../../playkit/character/batWings').BatWings | null;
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

/** idle / walk / run actions weighted by speed; walk and run play at a rate matched to the speed */
function locomotion(mixer: THREE.AnimationMixer, clips: { idle: THREE.AnimationClip; walk: THREE.AnimationClip; run: THREE.AnimationClip; air?: THREE.AnimationClip }, gait: { walk: number; run: number }) {
  const act = {
    idle: mixer.clipAction(clips.idle), walk: mixer.clipAction(clips.walk), run: mixer.clipAction(clips.run),
    air: clips.air ? mixer.clipAction(clips.air) : null,
  };
  for (const a of Object.values(act)) if (a) { a.play(); a.setEffectiveWeight(0); }
  act.idle.setEffectiveWeight(1);
  let airW = 0;
  return (dt: number, speed: number, air = false): void => {
    const s = Math.abs(speed);
    const w = THREE.MathUtils.clamp(s / gait.walk, 0, 1), r = THREE.MathUtils.clamp((s - gait.walk) / (gait.run - gait.walk), 0, 1);
    airW = THREE.MathUtils.damp(airW, air && act.air ? 1 : 0, 10, dt);
    act.idle.setEffectiveWeight((1 - w) * (1 - airW));
    act.walk.setEffectiveWeight(w * (1 - r) * (1 - airW));
    act.run.setEffectiveWeight(w * r * (1 - airW));
    if (act.air) act.air.setEffectiveWeight(airW);
    act.walk.timeScale = THREE.MathUtils.clamp(s / gait.walk, 0.5, 1.6);
    act.run.timeScale = THREE.MathUtils.clamp(s / gait.run, 0.7, 1.5);
    mixer.update(dt);
  };
}

const headOf = (o: THREE.Object3D): THREE.Object3D | null => {
  let found: THREE.Object3D | null = null;
  o.traverse((b) => { if (!found && (b as THREE.Bone).isBone && /^(mixamorig:)?head$/i.test(b.name)) found = b; });
  return found;
};

/** Load one roster avatar (null if its model can't be loaded). Each call makes an independent copy. */
export async function loadRosterAvatar(id: AvatarId): Promise<RosterAvatar | null> {
  const entry = ROSTER_BY_ID.get(id);
  if (!entry?.url) return null;
  try {
    if (id === 'plajah') {
      const av = await createPlayerAvatar();
      if (!av) return null;
      let phase = 0, t = 0;
      return {
        id, root: av.root, height: 1.75, head: headOf(av.root), poser: av.poser,
        update: (dt, speed, air = false) => {
          t += dt;
          const s = Math.abs(speed), run = s > 4;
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

    if (id === 'elise') {
      const get = (n: string) => src.animations.find((c) => c.name === n)!;
      step = locomotion(mixer, { idle: get('idle'), walk: get('walk'), run: get('run') }, { walk: 1.5, run: 4.5 });
    } else if (id === 'jack') {
      const { retarget, SOLDIER_TO_JACK } = await import('../../../era-clash-3d/src/core/character');
      const soldier = await loadGltf(SOLDIER_URL);
      const clip = (n: string) => retarget(model, soldier, soldier.animations.find((c) => c.name === n)!, n.toLowerCase(), SOLDIER_TO_JACK);
      step = locomotion(mixer, { idle: clip('Idle'), walk: clip('Walk'), run: clip('Run') }, { walk: 1.5, run: 4.5 });
    } else if (id === 'void_stalker' || id === 'scribe') {
      const [{ retarget, CMU_TO_CONTRACT }, mo] = await Promise.all([import('../../../era-clash-3d/src/core/character'), loadCmu()]);
      const walk = retarget(model, mo.walk, mo.walk.animations[0], 'walk', CMU_TO_CONTRACT);
      const run = retarget(model, mo.run, mo.run.animations[0], 'run', CMU_TO_CONTRACT);
      const idle = THREE.AnimationUtils.subclip(walk, 'idle', 0, 8, 30);            // the capture's standing start, as Lexicon does
      step = locomotion(mixer, { idle, walk, run }, { walk: 1.5, run: 4.5 });
    } else {
      // the kaiju: they hop to get about (their own hop clip, quicker as they speed up)
      const get = (n: string) => src.animations.find((c) => c.name === n);
      const idle = get('idle') ?? src.animations[0], hop = get('hop') ?? idle;
      step = locomotion(mixer, { idle, walk: hop, run: hop, air: hop }, { walk: 1.2, run: 3.8 });
    }
    return { id, root, height: entry.height, head: headOf(model), update: step, wings };
  } catch (e) {
    console.warn('[avatar] could not load', id, e);
    return null;
  }
}
