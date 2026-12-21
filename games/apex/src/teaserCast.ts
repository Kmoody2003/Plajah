/**
 * teaserCast.ts — people for the teaser's living-world shots, on the real avatar rig (the same body kit, wardrobe,
 * fitted heads, living skin, face driver and CMU captures as the player's avatar). Not part of the game's own loop:
 * the teaser capture (scripts/apex-teaser60.mjs) imports it into the running region page (`import('/src/teaserCast.ts')`)
 * and places the cast with it. Each actor ticks itself from requestAnimationFrame, so it follows the capture's stepped clock.
 */
import * as THREE from 'three';
import { createAvatarFrom, type PlayerAvatar } from './avatar/playerAvatar';
import { bakeCmu } from './avatar/roster';
import { LOOK_BY_ID } from '../../../playkit/avatar/wardrobe/catalog';
import { DEFAULT_AVATAR, type AvatarConfig } from '../../../playkit/avatar/bodyKit';
import { livingEyesOnRoot, livingHairOnRoot, livingSkinOnBody } from '../../../playkit/character/livingSkin';

const MOCAP = (id: string) => `/games/apex/mocap/${id}.fbx`;
const RAVEN = new Set(['02_01', '02_03', '137_41']);
const clipUrl = (id: string) => (RAVEN.has(id) ? `/games/ravencrest/assets/mocap/${id}.fbx` : MOCAP(id));

/** a look from the wardrobe catalog as a full avatar config (as the broadcast anchor builds Rhea) */
export function lookConfig(id: string, name = id): AvatarConfig {
  const look = LOOK_BY_ID.get(id);
  if (!look) return { ...DEFAULT_AVATAR, name };
  return {
    version: 1, name, look: look.id, faceLook: look.id,
    sliders: { ...DEFAULT_AVATAR.sliders, ...look.body },
    skin: look.skin, iris: look.iris ?? '#2e1c12', outfit: look.outfit,
    sculpt: { ...(look.sculpt ?? {}) },
  } as AvatarConfig;
}

export interface PlayOpts {
  /** seconds into the capture to start at and (optionally) to stop at */
  from?: number; to?: number;
  loop?: boolean; speed?: number; fade?: number;
  /** drop the capture's travel over the ground (a loop that stays on its spot) */
  inPlace?: boolean;
}

export class Actor {
  readonly root = new THREE.Group();
  readonly mixer: THREE.AnimationMixer;
  private model: THREE.Object3D;
  private baked = new Map<string, Promise<THREE.AnimationClip>>();
  private action: THREE.AnimationAction | null = null;
  constructor(readonly av: PlayerAvatar, readonly look: string) {
    this.model = av.root.children[0] ?? av.root;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.root.name = `teaser-cast:${look}`;
    this.root.add(av.root);
  }
  /** a CMU capture baked onto this body (each body bakes its own: the bone lengths follow its sliders) */
  clip(id: string): Promise<THREE.AnimationClip> {
    let p = this.baked.get(id);
    if (!p) { p = bakeCmu(this.model, clipUrl(id), id).then((b) => b.clip); this.baked.set(id, p); }
    return p;
  }
  async play(id: string, o: PlayOpts = {}): Promise<THREE.AnimationAction> {
    let clip = await this.clip(id);
    const fps = 30;
    if (o.from !== undefined || o.to !== undefined) clip = THREE.AnimationUtils.subclip(clip, `${id}:${o.from ?? 0}`, Math.round((o.from ?? 0) * fps), Math.round((o.to ?? clip.duration) * fps), fps);
    if (o.inPlace) {
      clip = clip.clone();
      const hp = clip.tracks.find((t) => t.name === 'hips.position');
      if (hp) { const x0 = hp.values[0], z0 = hp.values[2]; for (let i = 0; i < hp.values.length; i += 3) { hp.values[i] = x0; hp.values[i + 2] = z0; } }
    }
    const next = this.mixer.clipAction(clip);
    next.reset(); next.setLoop(o.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = true; next.timeScale = o.speed ?? 1;
    next.play();
    if (this.action && this.action !== next) this.action.crossFadeTo(next, o.fade ?? 0.3, false);
    this.action = next;
    return next;
  }
  /** an expression (ARKit channel → 0…1), eased in by the face rig */
  face(w: Record<string, number>): void { this.av.setFace(w); }
  /** the look's own solved expression clip (its fitted head's performance) */
  async perform(loop = true): Promise<boolean> {
    const file = LOOK_BY_ID.get(this.look)?.performance ?? `${this.look}.json`;
    try {
      const r = await fetch(`/games/apex/avatar/performances/${file}`);
      if (!r.ok) return false;
      this.av.face.play(await r.json(), loop);
      return true;
    } catch { return false; }
  }
  /** where the eyes look (world point; null: straight ahead) */
  gaze(p: THREE.Vector3 | null): void { this.av.face.lookAt = p; }
  place(x: number, y: number, z: number, yaw: number): void { this.root.position.set(x, y, z); this.root.rotation.y = yaw; this.root.updateMatrixWorld(true); }
  update(dt: number): void { this.mixer.update(dt); this.av.tick(dt); }
  dispose(): void { this.root.removeFromParent(); this.mixer.stopAllAction(); }
}

const actors = new Set<Actor>();
let last = -1;
function loop(t: number): void {
  const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, (t - last) / 1000));
  last = t;
  for (const a of actors) a.update(dt);
  requestAnimationFrame(loop);
}
let looping = false;

/** a person from the look catalog, standing at (x, y, z) facing yaw, with the living skin, wet eyes and hair the anchor gets */
export async function spawn(scene: THREE.Scene, look: string, at: { x: number; y: number; z: number; yaw?: number }, o: { living?: boolean } = {}): Promise<Actor | null> {
  const av = await createAvatarFrom(lookConfig(look));
  if (!av) return null;
  av.root.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  if (o.living !== false && av.dresser) {
    try {
      await av.skinReady;
      livingSkinOnBody(av.dresser.body as unknown as THREE.Mesh);
      livingEyesOnRoot(av.root);
      livingHairOnRoot(av.root);
    } catch (e) { console.warn('[teaser cast] living materials', e); }
  }
  const a = new Actor(av, look);
  a.place(at.x, at.y, at.z, at.yaw ?? 0);
  scene.add(a.root);
  av.dresser?.springs?.reset();
  actors.add(a);
  if (!looping) { looping = true; requestAnimationFrame(loop); }
  return a;
}

export function clear(): void { for (const a of actors) a.dispose(); actors.clear(); }
export function all(): Actor[] { return [...actors]; }

/** the looks with a fitted, photographed head (the ones that hold up in a close shot) */
export const REAL_HEADS = ['biker', 'city-woman', 'counsel', 'elder-gent', 'grandmother', 'maker', 'outdoorsman', 'suit', 'trainer', 'weekend-dad', 'rhea'];
