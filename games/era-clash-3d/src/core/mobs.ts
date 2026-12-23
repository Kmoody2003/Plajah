// Monsters and Pumpkin Patch cast.
//  • The cast (assets/characters/*.glb) is built locally from the concept sheets — Hunyuan3D-2mini shape,
//    painted from the sheet views, rigged onto Muse's contract skeleton + clips (scripts/ravencrest/
//    buildCast.py, autoRig.py); the troll and Dracula bases are Muse's. Muse's blockouts stay in muse/.
//  • Meta Muse's monsters (assets/characters/muse/*.glb — zombie, werewolf, vampire, wolf, the
//    Unknown) ship to the drop-in contract with baked clips: idle, walk, run, chase,
//    attack_1..3, hit, death. They play as-is.
//  • The ghost and the cast use the 17-joint rigs (monsters_enemy_rigs.glb,
//    pumpkin_patch_cast_rigs.glb), whose own clips only key a few finger bones, so their motion
//    is retargeted from the grindhouse rig's matching character.
import * as THREE from 'three/webgpu';
import { strikeCutsByExtension } from '../moves';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { loadGLB, retarget, GRIND_TO_RIG17, GRINDHOUSE_URL, CMU_TO_CONTRACT, type RigSpec } from './character';
import { textureTier } from './materials';
import { CAST_RIG } from './castRig';
import type { CollisionWorld } from './collision';

const MUSE = '/games/ravencrest/assets/characters/muse/';
const CHARS = '/games/era-clash/3d/assets/characters/';
const MOCAP = '/games/era-clash/3d/assets/mocap/';

/** New Game+: each time Dracula falls, the next playthrough's monsters are tougher (more life,
 *  harder blows). Stored per browser; `level` 0 is a first run. */
export const Difficulty = {
  level: (() => { try { return Math.min(5, Number(localStorage.getItem('eraclash3d.ngplus')) || 0); } catch { return 0; } })(),
  get mul() { return 1 + 0.35 * this.level; },
  won() { try { localStorage.setItem('eraclash3d.ngplus', String(this.level + 1)); } catch { /* private mode */ } },
};
/**
 * CMU takes start and stop (and wander): find one clean stride cycle in the steady middle — the span
 * whose end pose best matches its start (both thighs) — so the walk loops without a hitch.
 */
/** Cut the three hardest blows out of a punch-sequence capture: hand-speed peaks (alternating
 *  hands where it can), each from its wind-up to its follow-through. */
function strikeCuts(root: THREE.Object3D, clip: THREE.AnimationClip): THREE.AnimationClip[] {
  const fps = 30, dur = clip.duration;
  const hands = ['rHand', 'lHand'].map((n) => root.getObjectByName(n)).filter(Boolean) as THREE.Object3D[];
  if (hands.length < 2) return [];
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const pos: THREE.Vector3[][] = [];
  for (let f = 0; f <= Math.floor(dur * fps); f++) {
    mixer.setTime(f / fps);
    root.updateMatrixWorld(true);
    pos.push(hands.map((h) => h.getWorldPosition(new THREE.Vector3())));
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  const peaks: { f: number; v: number; hand: number }[] = [];
  for (let f = 2; f < pos.length - 2; f++) for (let h = 0; h < 2; h++) {
    const v = pos[f + 1][h].distanceTo(pos[f - 1][h]);
    const vp = pos[f][h].distanceTo(pos[f - 2][h]), vn = pos[f + 2][h].distanceTo(pos[f][h]);
    if (v >= vp && v >= vn) peaks.push({ f, v, hand: h });
  }
  peaks.sort((a, b) => b.v - a.v);
  const picked: typeof peaks = [];
  for (const pk of peaks) {
    if (picked.length >= 3) break;
    if (pk.f < 12 || pk.f > pos.length - 12) continue;
    if (picked.some((q) => Math.abs(q.f - pk.f) < 18)) continue;
    if (picked.length === 1 && pk.hand === picked[0].hand && peaks.some((q) => q.hand !== pk.hand && q.v > pk.v * 0.7 && !picked.some((r) => Math.abs(r.f - q.f) < 18))) continue;
    picked.push(pk);
  }
  // Wind-up 0.36 s before the blow lands, follow-through 0.4 s after (the hit registers at ~45%).
  return picked.map((pk, i) => THREE.AnimationUtils.subclip(clip, `strike_${i}`, pk.f - 11, pk.f + 12, fps));
}

function strideCycle(root: THREE.Object3D, clip: THREE.AnimationClip, bones = ['lThigh', 'rThigh'], minS = 0.7, maxS = 2.6): THREE.AnimationClip {
  const fps = 30, dur = clip.duration;
  if (dur < 1.6) return clip;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const thighs = bones.map((n) => root.getObjectByName(n)).filter(Boolean) as THREE.Object3D[];
  if (thighs.length < 2) return clip;
  const poses: THREE.Quaternion[][] = [];
  for (let f = 0; f <= Math.floor(dur * fps); f++) {
    mixer.setTime(f / fps);
    poses.push(thighs.map((t) => t.quaternion.clone()));
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  const dist = (a: number, b: number) => poses[a].reduce((sum, q, i) => sum + (1 - Math.abs(q.dot(poses[b][i]))), 0);
  const start = Math.floor(poses.length * 0.3);
  let best = -1, bestD = Infinity;
  for (let f = start + Math.round(minS * fps); f < Math.min(poses.length - 2, start + Math.round(maxS * fps)); f++) {
    const d = dist(start, f);
    if (d < bestD) { bestD = d; best = f; }
  }
  if (best < 0) return clip;
  return THREE.AnimationUtils.subclip(clip, `${clip.name}_cycle`, start, best, fps);
}
const fbxCache = new Map<string, Promise<THREE.Group>>();
const loadFBX = (url: string) => {
  if (!fbxCache.has(url)) fbxCache.set(url, new FBXLoader().loadAsync(url));
  return fbxCache.get(url)!;
};

export type MobKind = 'samurai' | 'monk' | 'knight' | 'viking' | 'gladiator' | 'raider' | 'chieftain';
export type Team = 'enemy' | 'ally' | 'npc';

interface KindSpec {
  url: string; rig: string; src: string; label: string;
  /** Contract GLB with baked clips (play them; no retarget). */
  baked?: boolean;
  /** Skeleton family for dismemberment. */
  skel?: 'rig17' | 'mixamo' | 'quad';
  hp: number; walk: number; run: number; dmg: number; reach: number; xp: number; aggro: number;
  height: number; ghostly?: boolean;
  /** How it dies: falls apart, beheaded, ectoplasm dissolve, or a plain sink. */
  death?: 'apart' | 'behead' | 'ecto' | 'ash' | 'sink';
  /** Gore/particle tint for its defeat. */
  fx?: number;
  /** Motion-capture locomotion (CMU, assets/mocap/*.fbx) retargeted over the baked walk/run. */
  mocap?: { walk?: string; run?: string; idle?: string };
  /** Mocap strikes: a punch-sequence capture cut into its fastest hand blows (attack / attack2 / attack3). */
  strikes?: string;
  /** Defence while on guard (not mid-swing, not reeling from a hit): chance to deflect / evade a blow. */
  guard?: { deflect: number; evade: number };
  /** Painted-from-sheet look: drop the baked gloss for a flat roughness, and tint the paint (leather and wool, not bronze). */
  matte?: { rough: number; tint: number };
  /** How it fights as a foe (Era Clash): wind-up seconds before a blow commits (the readable coil), and the odds of a
   *  feint (the coil pulled back), a heavy blow (can't be blocked, only rolled), taking up a guard while it waits its
   *  turn, and turning a blow on that guard into a parry. */
  fight?: { wind: number; feint: number; heavy: number; guard: number; parry: number };
  /** Character Forge looks (scripts/eraclash3d/forge.ts): each mob wears one, picked at spawn. A look with no clips of
   *  its own borrows the kind's `url` contract clips (idle, hit, death…) retargeted by joint name onto its skeleton;
   *  `url` itself may be listed as one look. `crowd`: a .crowd.glb twin (scripts/games/crowdGlb.mjs) worn past LOD_FAR. */
  looks?: { url: string; crowd?: boolean }[];
}
/** Forge looks swap to their crowd twin past this distance (metres; nearer on the 1k texture tier). */
const LOD_FAR = () => (textureTier() === '1k' ? 7 : 11);
/** The contract skeleton onto itself: a Forge look borrows a contract model's baked clips, joint for joint. */
const CONTRACT_SAME: RigSpec = { ...CMU_TO_CONTRACT, map: Object.fromEntries(Object.keys(CMU_TO_CONTRACT.map).map((n) => [n, n])), srcLegs: CMU_TO_CONTRACT.dstLegs };
const RAIDER_FIGHT = { wind: 0.34, feint: 0.2, heavy: 0.14, guard: 0.35, parry: 0.3 };
export const KINDS: Record<MobKind, KindSpec> = {
  // Era Clash's warriors, built from their paintings (scripts/eraclash3d/buildWarriors.py) onto the contract
  // skeleton; CMU motion capture walks, runs and fists (the same captures Ravencrest's cast uses).
  samurai:   { url: `${CHARS}samurai.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Samurai', death: 'sink', fx: 0x8a1a14, hp: 120, walk: 1.4, run: 4.6, dmg: 13, reach: 1.9, xp: 30, aggro: 18, height: 1.74, guard: { deflect: 0.25, evade: 0.15 }, mocap: { walk: '02_01', run: '02_03' }, strikes: '02_07', matte: { rough: 0.82, tint: 0xd8d0c8 } },
  monk:      { url: `${CHARS}monk.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Monk', death: 'sink', fx: 0xd97a26, hp: 110, walk: 1.4, run: 4.9, dmg: 11, reach: 1.8, xp: 25, aggro: 18, height: 1.72, guard: { deflect: 0.2, evade: 0.3 }, mocap: { walk: '02_01', run: '02_03' }, strikes: '14_01', matte: { rough: 0.82, tint: 0xd8d0c8 } },
  knight:    { url: `${CHARS}knight.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Knight', death: 'sink', fx: 0x9aa0a8, hp: 150, walk: 1.2, run: 4.0, dmg: 15, reach: 2.0, xp: 35, aggro: 16, height: 1.82, guard: { deflect: 0.35, evade: 0.05 }, mocap: { walk: '02_01', run: '02_03' }, strikes: '02_08', matte: { rough: 0.82, tint: 0xd8d0c8 } },
  viking:    { url: `${CHARS}viking.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Raider', death: 'sink', fx: 0x7a3a1a, hp: 130, walk: 1.3, run: 4.4, dmg: 14, reach: 1.9, xp: 30, aggro: 22, height: 1.86, guard: { deflect: 0.12, evade: 0.1 }, mocap: { walk: '104_41', run: '02_03' }, strikes: '144_20', matte: { rough: 0.82, tint: 0xd8d0c8 }, fight: RAIDER_FIGHT },
  // The wakō from the reference pack's turnaround sheet (scripts/eraclash3d/buildSheetCast.py): real front and back.
  raider:    { url: `${CHARS}raider.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Raider', death: 'sink', fx: 0x7a3a1a, hp: 130, walk: 1.3, run: 4.4, dmg: 14, reach: 1.9, xp: 30, aggro: 22, height: 1.86, guard: { deflect: 0.12, evade: 0.1 }, mocap: { walk: '104_41', run: '02_03' }, strikes: '144_20', matte: { rough: 0.9, tint: 0xc4b8b0 }, fight: RAIDER_FIGHT },
  chieftain: { url: `${CHARS}chieftain.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Chieftain', death: 'sink', fx: 0x7a3a1a, hp: 190, walk: 1.2, run: 4.2, dmg: 18, reach: 2.0, xp: 60, aggro: 24, height: 1.94, guard: { deflect: 0.3, evade: 0.05 }, mocap: { walk: '104_41', run: '02_03' }, strikes: '144_20', matte: { rough: 0.9, tint: 0xc4b8b0 }, fight: { wind: 0.42, feint: 0.3, heavy: 0.3, guard: 0.5, parry: 0.45 } },
  gladiator: { url: `${CHARS}gladiator.glb`, rig: '', src: '', baked: true, skel: 'mixamo', label: 'Gladiator', death: 'sink', fx: 0xa87f2e, hp: 140, walk: 1.3, run: 4.4, dmg: 15, reach: 1.9, xp: 35, aggro: 18, height: 1.8, guard: { deflect: 0.2, evade: 0.15 }, mocap: { walk: '02_01', run: '02_03' }, strikes: '141_14' },
};
// Character Forge looks (scripts/eraclash3d/characters/<id>/forge.json): Chen and Roland built from their
// turnarounds; the wakō crews wear four historical looks, the Norse-looking raider kept as a fifth.
// ?looks=0 brings back the old contract models alone.
const forgeLook = (name: string) => ({ url: `${CHARS}${name}.glb`, crowd: true });
if (new URLSearchParams(globalThis.location?.search ?? '').get('looks') !== '0') {
  KINDS.monk.looks = [forgeLook('chen')];
  KINDS.knight.looks = [forgeLook('roland')];
  // the chieftain keeps chieftain.glb until his Forge head is right (no face measured on his war-painted art)
  KINDS.raider.looks = [{ url: KINDS.raider.url }, ...['wako_ronin', 'wako_fujian', 'wako_veteran', 'wako_deckhand'].map(forgeLook)];
}
// the rig cast (default; ?cast=old for the Forge looks above): Roland and Chen in their Flow designs, the chieftain and
// the raider on the avatar rig (core/castRig.ts), the wakō crews kept
if (CAST_RIG) {
  KINDS.monk.looks = [{ url: `${CHARS}monk-rig.glb` }];
  KINDS.knight.looks = [{ url: `${CHARS}knight-rig.glb` }];
  KINDS.chieftain.looks = [{ url: `${CHARS}chieftain-rig.glb` }];
  KINDS.raider.looks = [{ url: `${CHARS}raider-rig.glb` }, ...['wako_ronin', 'wako_fujian', 'wako_veteran', 'wako_deckhand'].map(forgeLook)];
}

type ClipName = 'idle' | 'walk' | 'run' | 'chase' | 'attack' | 'attack2' | 'attack3' | 'hit' | 'death' | 'guard' | 'fall';
/** A blow's clip, as fractions: the coil ends (the blow commits) and the contact frame. */
const COMMIT = 0.2, CONTACT = 0.45;
interface Prototype { node: THREE.Object3D; clips: Partial<Record<ClipName, THREE.AnimationClip>>; scale: number; forge?: boolean }
const protos = new Map<string, Promise<Prototype>>();

/**
 * One stand-in Mob per look of each kind (crowd twins included), for shader warm-up: resolves once every body is on
 * (they are not added to any scene). A first crew drawn cold built ~50 shaders on the spot: 40+ s frozen mid-mission.
 */
export async function warmStandIns(kinds: MobKind[], at: THREE.Vector3): Promise<Mob[]> {
  const out: Mob[] = [];
  for (const kind of new Set(kinds)) {
    const looks = KINDS[kind].looks?.length ? KINDS[kind].looks! : [{ url: KINDS[kind].url }];
    for (const look of looks) out.push(new Mob(kind, 'enemy', at, 'warm', 0, { url: look.url, crowd: look.crowd }));
  }
  for (let k = 0; k < 600 && out.some((m) => !m.ready); k++) await new Promise((r) => setTimeout(r, 50));
  return out;
}

function prototype(kind: MobKind, url = KINDS[kind].url): Promise<Prototype> {
  const key = `${kind}|${url}`;
  if (!protos.has(key)) protos.set(key, (async () => {
    const k = KINDS[kind];
    if (k.baked) {
      // Start every capture downloading alongside the model (each awaited in turn below).
      for (const f of [...Object.values(k.mocap ?? {}), k.strikes]) if (f) loadFBX(`${MOCAP}${f}.fbx`).catch(() => {});
      const file = await loadGLB(url);
      // a Forge look carries no clips: it borrows the kind's contract model's, retargeted joint for joint
      const lend = !file.animations.length && url !== k.url ? await loadGLB(k.url) : null;
      const by = (n: string) => {
        if (!lend) return file.animations.find((a) => a.name === n);
        const c = lend.animations.find((a) => a.name === n);
        return c && retarget(file.scene, lend.scene, c, n, CONTRACT_SAME);
      };
      const clips: Partial<Record<ClipName, THREE.AnimationClip>> = {
        idle: by('idle'), walk: by('walk'), run: by('run'), chase: by('chase'),
        attack: by('attack_1'), attack2: by('attack_2'), attack3: by('attack_3'), hit: by('hit'), death: by('death'),
      };
      const box = new THREE.Box3().setFromObject(file.scene);
      // Mocap locomotion: real captured walks/runs in place of the baked ones (falls back silently).
      if (k.mocap) {
        for (const [clip, f] of Object.entries(k.mocap) as [keyof NonNullable<KindSpec['mocap']>, string][]) {
          try {
            const fbx = await loadFBX(`${MOCAP}${f}.fbx`);
            const cyc = clip === 'idle' ? strideCycle(fbx, fbx.animations[0], ['abdomen', 'chest', 'lShldr', 'rShldr', 'lThigh', 'rThigh'], 2.5, 7) : strideCycle(fbx, fbx.animations[0]);
            const c = retarget(file.scene, fbx, cyc, clip, CMU_TO_CONTRACT);
            clips[clip] = c;
            if (clip === 'run') clips.chase = c;
          } catch (e) { console.warn(`[ravencrest] mocap ${f} → ${kind}`, e); }
        }
      }
      if (k.strikes) {
        try {
          const fbx = await loadFBX(`${MOCAP}${k.strikes}.fbx`);
          strikeCutsByExtension(fbx, fbx.animations[0]).forEach((cut, i) => {
            clips[(['attack', 'attack2', 'attack3'] as const)[i]] = retarget(file.scene, fbx, cut, `attack_${i + 1}`, CMU_TO_CONTRACT);
          });
        } catch (e) { console.warn(`[ravencrest] strikes ${k.strikes} → ${kind}`, e); }
      }
      // nothing drives a mob's face shapes or pose correctives (Haru's forgeRig does): drop them, every vertex would
      // still pay for each zero-weight target
      if (lend) file.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.morphTargetInfluences) return;
        m.geometry.morphAttributes = {}; m.morphTargetInfluences = undefined; m.morphTargetDictionary = undefined;
      });
      // the Forge builds at the character's own height (its spec), sword and all: no rescale
      return { node: file.scene, clips, scale: lend ? 1 : k.height / Math.max(0.3, box.max.y - box.min.y), forge: !!lend };
    }
    const [file, grind] = await Promise.all([loadGLB(k.url), loadGLB(GRINDHOUSE_URL)]);
    const node = file.scene.getObjectByName(k.rig)!;
    const src = grind.scene.getObjectByName(k.src)!;
    const g = (suffix: string) => grind.animations.find((a) => a.name === `${k.src}_${suffix}`)!;
    const clips: Partial<Record<ClipName, THREE.AnimationClip>> = {
      idle: retarget(node, src, g('Idle_Ready'), 'idle', GRIND_TO_RIG17),
      walk: retarget(node, src, g('Walk_Prowl'), 'walk', GRIND_TO_RIG17),
      run: retarget(node, src, g('Run_Sprint'), 'run', GRIND_TO_RIG17),
      attack: retarget(node, src, g('Bushido_Mid_Combo'), 'attack', GRIND_TO_RIG17),
      attack2: retarget(node, src, g('Bushido_High_Cleave'), 'attack2', GRIND_TO_RIG17),
    };
    const box = new THREE.Box3().setFromObject(node);
    return { node, clips, scale: k.height / Math.max(0.5, box.max.y - box.min.y) };
  })());
  return protos.get(key)!;
}
const crowdUrl = (url: string) => url.replace(/\.glb$/, '.crowd.glb');

/** Warm the shared files + retargets (every look, and each look's crowd twin) so the first spawn doesn't hitch. */
export const preloadMobs = (kinds: MobKind[]) => Promise.all(kinds.flatMap((kind) => (KINDS[kind].looks ?? [{ url: KINDS[kind].url }])
  .flatMap((l) => [prototype(kind, l.url).catch(() => {
    // a look not shipped yet: dropped from the kind's list (nobody spawns in it), the kind's own model warmed instead
    const ls = KINDS[kind].looks; if (ls) { const i = ls.indexOf(l); if (i >= 0) ls.splice(i, 1); if (!ls.length) KINDS[kind].looks = undefined; }
    return prototype(kind).catch(() => null);
  }), ...(l.crowd ? [loadGLB(crowdUrl(l.url)).catch(() => null)] : [])])));

type State = 'idle' | 'wander' | 'chase' | 'attack' | 'hurt' | 'dead' | 'follow' | 'block' | 'down';

const allMobMats = new Set<THREE.MeshStandardMaterial>();
/**
 * Warm-up aid: a foe fading out after death turns his materials transparent (another shader). Run `warm` once
 * with every foe material transparent so the first kill doesn't build them mid-fight; then put them back.
 */
export async function warmMobFades(warm: () => Promise<unknown>) {
  const flipped: THREE.MeshStandardMaterial[] = [];
  for (const m of allMobMats) if (!m.transparent) { m.transparent = true; m.needsUpdate = true; flipped.push(m); }
  if (!flipped.length) return 0;
  try { await warm(); } finally { for (const m of flipped) { m.transparent = false; m.needsUpdate = true; } }
  return flipped.length;
}
export class Mob {
  /** Ground the raiders won't step onto (deep water: waterways.ts). */
  static blocked: ((x: number, z: number) => boolean) | null = null;
  readonly object = new THREE.Group();
  hp: number;
  maxHp: number;
  state: State = 'idle';
  yaw = 0;
  level: string;
  /** Seconds the mob has been in its current state. */
  private st = 0;
  private mixer!: THREE.AnimationMixer;
  private actions!: Partial<Record<ClipName, THREE.AnimationAction>>;
  private current: ClipName = 'idle';
  private mats: THREE.MeshStandardMaterial[] = [];
  private hitThisSwing = false;
  private cooldown = 0;
  private flash = 0;
  /** Every blow shows on the body: the spine and neck snap away from the hit and spring back (a damped spring, a
   *  little overshoot). The 'hit' clip still plays when poise allows; this answers the blows in between. */
  private flinch = { a: 0, v: 0, axis: new THREE.Vector3(1, 0, 0) };
  private spine: THREE.Object3D[] | null = null;
  private flinchBase: THREE.Quaternion[] | null = null;
  private wanderTarget = new THREE.Vector3();
  vel = new THREE.Vector3();
  private respawnIn = 0;
  private bodyY = 0;
  private baseScale = 1;
  readonly home: THREE.Vector3;
  ready = false;
  /** Allies: seconds left before they leave. */
  ttl = Infinity;
  bar: HTMLDivElement | null = null;

  /** Untouchable (Dracula's mist form). */
  shield = false;
  /** Aggro range multiplier (a horde has smelled you from far off). */
  aggroMul = 1;
  /** Part of a horde wave (the tank flattens these). */
  horde = false;
  /** Driven from outside (a cutscene owns the transform): only the animation advances. */
  scripted = false;
  /** Scripted actors: a pose laid over the clip each frame after the mixer (naval.ts seats the allies to paddle). */
  postPose: ((dt: number) => void) | null = null;
  /** Boss escalation (bridgeBattle/nightmare tiers): damage and speed multipliers. */
  power = 1;
  haste = 1;
  /** Seconds since it was last hit — on guard again after a short while (combos still flow). */
  sinceHit = 99;
  /** Hide: fraction of a frontal blade blow it shrugs off (the troll). Behind it, or while it's
   *  `exposed` (stunned), the blade bites in full — and harder. */
  armor = 0;
  exposed = 0;
  /** Seconds it ignores the director's turn-taking after being struck: it hits back. */
  provoked = 0;
  /** Swings left in the current combo (werewolves and the Unknown chain blows). */
  private comboLeft = 0;
  /** Blows taken in the current flurry (resets after 1.5 s without a hit). */
  chain = 0;
  /** Seconds until it can be staggered again (poise). */
  private poise = 0;
  /** Where to wait while another monster has the attack token (unit vector around the foe; set by the director). */
  flank: THREE.Vector3 | null = null;
  /** On guard: not swinging, not reeling, and either rested (1.1 s since a hit) or reading a
   *  flurry — after two blows in a row it's ready for the third (combo breaker). */
  get guarding() { return this.alive && this.state !== 'attack' && !this.scripted && (this.sinceHit > 1.1 || this.chain >= 2); }
  /** Evade: a quick hop sideways and back from `from` (a blade swinging in). */
  dodge(from: THREE.Vector3) {
    const away = this.object.position.clone().sub(from).setY(0).normalize();
    const side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
    this.vel.copy(side.multiplyScalar(6.5).addScaledVector(away, 4));
    this.cooldown = Math.min(this.cooldown, 0.25);
    this.go('chase');
  }
  /** Deflect: brace and turn the blow aside, then answer at once. */
  deflect(from: THREE.Vector3) {
    const to = from.clone().sub(this.object.position);
    this.yaw = Math.atan2(to.x, to.z);
    this.cooldown = 0;
    this.go('chase');
  }

  // ── Era Clash's foes: telegraphs, feints, a guard, staggers and falls ─────────────────────────────────────────
  /** The director runs this one: `mayAttack` is the whole rule (being struck no longer jumps the queue). */
  directed = false;
  /** Wind-up stretch (the director lengthens a blow coming from off screen so it can still be read). */
  tellMul = 1;
  /** A blow commits: the glint. `heavy` can't be blocked, only rolled. */
  static onCommit: ((m: Mob, heavy: boolean) => void) | null = null;
  /** A wind-up pulled back (a feint). */
  static onFeint: ((m: Mob) => void) | null = null;
  private atk = { phase: 'go' as 'wind' | 'go' | 'after', wind: 0, feint: false, heavy: false, len: 0.8, rate: 1 };
  /** The blow in flight can't be blocked (main reads it on contact). */
  get heavyBlow() { return this.state === 'attack' && this.atk.heavy; }
  /** Winding up (not yet committed): a feint or a blow still to come. */
  get winding() { return this.state === 'attack' && this.atk.phase === 'wind'; }
  private age = 0;
  private feintedAt = -99;
  private guardCd = 1 + Math.random() * 2;
  private blockAge = 0;
  private blockFor = 0;
  /** Blows taken on the current guard (the third breaks it). */
  guardHits = 0;
  private hurtFor = 0.35;
  private downAge = 0;
  private downHold = 0.9;
  /** Guard up (the raised-weapon pose): blows are blocked, and one may be parried. */
  get blocking() { return this.state === 'block'; }
  /** Guard up long enough to be set for a parry. */
  get parryReady() { return this.state === 'block' && this.blockAge > 0.25; }
  /** On the ground or reeling: can't swing, can't guard. */
  get reeling() { return this.state === 'hurt' || this.state === 'down'; }
  /** Take up a guard while waiting a turn (the director asks; the kind's odds decide). */
  takeGuard(sec = 1.2 + Math.random()) {
    const f = this.fightSpec();
    if (!f || !this.ready || this.guardCd > 0 || this.state !== 'chase') return false;
    this.guardCd = 2.5 + Math.random() * 2;
    if (Math.random() > f.guard) return false;
    this.go('block'); this.blockAge = 0; this.blockFor = sec; this.guardHits = 0;
    this.pose('guard');
    return true;
  }
  /** A blow taken on the guard (no damage beyond the chip main deals): it holds until the third. */
  blockHit(from: THREE.Vector3) {
    this.guardHits++; this.blockFor = Math.max(this.blockFor, this.blockAge + 0.5);
    const away = this.object.position.clone().sub(from).setY(0);
    if (away.lengthSq() > 1e-4) { this.vel.addScaledVector(away.normalize(), 1.6); this.flinch.axis.set(0, 1, 0).cross(away); this.flinch.v += 5; }
  }
  /** Reel: the hit clip, the body thrown back off the blow, no swing until it recovers. */
  stagger(sec: number, from: THREE.Vector3) {
    if (!this.alive || this.state === 'down') return;
    this.go('hurt'); this.hurtFor = sec; this.exposed = sec; this.poise = sec + 0.4;
    this.cooldown = Math.max(this.cooldown, 0.25);
    this.anim('hit', 0.05, sec > 0.6 ? 0.8 : 1);
    const away = this.object.position.clone().sub(from).setY(0);
    if (away.lengthSq() > 1e-4) { this.flinch.axis.set(0, 1, 0).cross(away.normalize()); this.flinch.v += 6 + sec * 8; }
  }
  /** Off the feet: thrown along `dir`, down on the ground a moment, then back up. */
  knockdown(dir: THREE.Vector3, speed: number) {
    if (!this.alive) return;
    this.go('down'); this.downAge = 0; this.downHold = 0.7 + Math.random() * 0.4;
    this.exposed = 1.6; this.poise = 2.4; this.cooldown = Math.max(this.cooldown, 0.6);
    this.vel.copy(dir).setY(0).normalize().multiplyScalar(speed);
    const to = dir.clone().negate(); this.yaw = Math.atan2(to.x, to.z);   // falls away from the blow, facing it
    this.anim(this.actions?.fall ? 'fall' : 'hit', 0.08, 1.5);
  }
  private fightSpec() { return this.team === 'enemy' ? this.spec.fight : undefined; }
  /** Seconds a riposte is owed (a parry): he swings at once, short coil, no feint, whoever holds the turn. */
  private riposteT = 0;
  riposte() { if (!this.alive) return; this.go('chase'); this.anim('idle', 0.1); this.cooldown = 0; this.riposteT = 1.2; }

  constructor(readonly kind: MobKind, public team: Team, home: THREE.Vector3, level: string, yaw = 0, lookUrl?: string | { url: string; crowd?: boolean }) {
    const k = KINDS[kind];
    this.hp = this.maxHp = Math.round(k.hp * (k.xp > 0 ? Difficulty.mul : 1));
    this.home = home.clone();
    this.level = level;
    this.yaw = yaw;
    this.object.position.copy(home);
    this.object.name = `mob:${kind}`;
    this.object.userData.dynamic = true;
    // `lookUrl`: a named foe in his own model (core/castRig.ts NAMED), else a look picked at random
    let look = typeof lookUrl === 'string' ? { url: lookUrl, crowd: false } : lookUrl ?? k.looks?.[Math.floor(Math.random() * k.looks.length)];
    // a look that won't load (a file not shipped yet) falls back to the kind's own model
    prototype(kind, look?.url).catch((e) => { console.warn(`[eraclash3d] look ${look?.url} → ${kind}`, e); look = undefined; return prototype(kind); }).then(async (p) => {
      const body = cloneSkinned(p.node);
      // the crowd twin: its meshes bound to this body's own bones, shown past LOD_FAR in place of the full look
      const crowd = look?.crowd ? await loadGLB(crowdUrl(look.url)).then((g) => g.scene, () => null) : null;
      if (crowd) {
        const bones = new Map<string, THREE.Bone>();
        body.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone); });
        const far: THREE.Object3D[] = [];
        crowd.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) far.push(o); });
        this.lodNear = []; this.lodFar = [];
        // the twin carries the skinned body only: rigid props (a sword in its socket) stay up at every distance
        body.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) this.lodNear!.push(o); });
        for (const src of far as THREE.SkinnedMesh[]) {
          const sk = src.skeleton, mine = sk.bones.map((b) => bones.get(b.name));
          if (mine.some((b) => !b)) continue;
          const m = new THREE.SkinnedMesh(src.geometry, src.material);
          m.name = src.name; m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
          body.add(m);
          m.bind(new THREE.Skeleton(mine as THREE.Bone[], sk.boneInverses), src.bindMatrix);
          m.visible = false;
          m.userData.warmShow = true;   // shader warm-up builds the far twin too (fastCompile shows it for the projection)
          this.lodFar.push(m);
        }
        this.lod.addLevel(new THREE.Object3D(), 0).addLevel(new THREE.Object3D(), LOD_FAR());
        this.object.add(this.lod);
      }
      body.position.set(0, 0, 0);
      body.scale.setScalar(p.scale);
      this.baseScale = p.scale;
      body.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isMesh) return;
        m.frustumCulled = false;
        m.castShadow = true;
        // Own materials so hit flashes and death fades stay per-mob.
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        if (k.matte && !p.forge) { mat.roughnessMap = null; mat.roughness = k.matte.rough; mat.color.setHex(k.matte.tint); }
        // close-ups: the paint stays crisp at the fight camera's glancing angles
        for (const t of [mat.map, mat.normalMap]) if (t && t.anisotropy < 8) { t.anisotropy = 8; t.needsUpdate = true; }
        if (k.ghostly) { mat.transparent = true; mat.opacity = 0.72; mat.depthWrite = false; mat.emissive = new THREE.Color(0x4a7a8a); mat.emissiveIntensity = 0.6; }
        // never exactly 0: three keys a shader on zero/non-zero numbers, so the first hit flash (0 → 0.14) built a
        // second shader for every piece of every foe, mid-fight. 1e-4 of emissive is invisible.
        if (!mat.emissiveIntensity) mat.emissiveIntensity = 1e-4;
        m.material = mat;
        this.mats.push(mat); allMobMats.add(mat);
      });
      // Feet on the ground.
      const b = new THREE.Box3().setFromObject(body);
      body.position.y = this.bodyY = -b.min.y;
      this.object.add(body);
      this.mixer = new THREE.AnimationMixer(body);
      this.actions = Object.fromEntries(Object.entries(p.clips).filter(([, c]) => !!c).map(([n, c]) => {
        const a = this.mixer.clipAction(c!);
        if (n.startsWith('attack') || n === 'hit' || n === 'death') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        return [n, a];
      })) as Partial<Record<ClipName, THREE.AnimationAction>>;
      // the guard: a blow's clip held at its coil (weapon up); the knockdown: the death clip's fall, its own action
      const gc = p.clips.attack2 ?? p.clips.attack;
      if (gc) { const c = gc.clone(); c.name = 'guard'; const a = this.mixer.clipAction(c); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; this.actions.guard = a; }
      if (p.clips.death) { const c = p.clips.death.clone(); c.name = 'fall'; const a = this.mixer.clipAction(c); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; this.actions.fall = a; }
      this.actions.idle!.play();
      this.mixer.setTime(Math.random() * 2);
      this.ready = true;
    });
  }

  get alive() { return this.state !== 'dead'; }
  /** Dead but still sinking/fading out. */
  get fading() { return this.state === 'dead' && this.st < 1.6 && !this.bodyGone; }
  /** The body was handed to gore.ts (dismembered): hide the original. */
  bodyGone = false;
  get body() { return this.object.children[0] ?? null; }
  /** Granted by the director: only token holders may swing (others circle). */
  mayAttack = true;
  /** Side this mob circles on while waiting for a token (+1/−1). */
  private orbit = Math.random() < 0.5 ? 1 : -1;
  /** External push (separation from other bodies), applied next update. */
  readonly push = new THREE.Vector3();
  /** Unaware crew on clandestine approaches: casually idle/wander on deck without aggroing through the fog. */
  unaware = false;
  /** Optional ship-deck boundary clamp (keeps ship crew strictly on deck — never jumping off or walking on air!). */
  deckClamp: ((p: THREE.Vector3) => boolean) | null = null;
  private vy = 0;
  private faceTo: THREE.Vector3 | null = null;
  get spec() { return KINDS[this.kind]; }

  private go(s: State) { if (this.state !== s) { this.state = s; this.st = 0; } }
  private anim(want: ClipName, fade = 0.2, speed = 1) {
    if (!this.ready) return;
    // Rigs without a clip fall back: chase → run, attack3 → attack; no hit/death clip → skip.
    const name: ClipName | null = this.actions[want] ? want : want === 'chase' ? 'run' : want === 'attack3' ? 'attack' : null;
    if (!name) return;
    const a = this.actions[name]!;
    a.setEffectiveTimeScale(speed);
    const oneShot = name.startsWith('attack') || name === 'hit' || name === 'fall';
    if (this.current === name && !oneShot) return;
    const prev = this.actions[this.current];
    a.reset().play();
    if (prev && prev !== a) prev.crossFadeTo(a, fade, false);
    this.current = name;
  }
  /** Scripted pose (cutscene actors driven from outside). */
  pose(name: ClipName) {
    if (name !== 'guard') { this.anim(name, 0.15); return; }
    this.anim('guard', 0.12, 0);
    const a = this.actions.guard; if (a) a.time = a.getClip().duration * COMMIT * 0.9;
  }
  /** Turn a scripted actor into a fighter. */
  makeEnemy(foe: THREE.Vector3) { this.team = 'enemy'; this.home.copy(foe); this.go('chase'); }
  /** Swing now (teleport strikes): straight into an attack, cooldown cleared. */
  strikeNow() { if (!this.alive) return; this.cooldown = 0; this.go('chase'); }
  /** Has a baked clip for this (Muse contract models). */
  has(name: ClipName) { return !!this.actions?.[name]; }

  /** Take damage; returns true if this blow killed it. */
  damage(n: number, from: THREE.Vector3): boolean {
    if (!this.alive || this.team === 'npc' || this.shield) return false;
    this.chain = this.sinceHit < 1.5 ? this.chain + 1 : 1;
    // Struck: it answers. Savage kinds swing back almost at once.
    this.provoked = 2.5;
    const savage = (this.kind as string) === 'werewolf' || (this.kind as string) === 'vampire' || (this.kind as string) === 'unknown' || (this.kind as string) === 'wolf';
    this.cooldown = Math.min(this.cooldown, savage ? 0.12 : 0.35);
    this.sinceHit = 0;
    this.hp -= n;
    // a short warm flash, not a glowing silhouette: the body and its flinch stay readable (12-10 filmstrips)
    this.flash = 0.08;
    {
      const away = this.object.position.clone().sub(from).setY(0);
      if (away.lengthSq() > 1e-4) {
        this.flinch.axis.set(0, 1, 0).cross(away.normalize());   // tips the chest away from the blow
        this.flinch.v += THREE.MathUtils.clamp(7 + n * 0.22, 7, 15);
      }
    }
    // Knockback away from the hit.
    const push = this.object.position.clone().sub(from).setY(0);
    if (push.lengthSq() > 1e-4) this.vel.add(push.normalize().multiplyScalar((this.kind as string) === 'troll' ? 0.35 : (this.kind as string) === 'werewolf' || (this.kind as string) === 'stitch' ? 1.2 : 2.2));
    if (this.hp <= 0) { this.hp = 0; this.go('dead'); this.respawnIn = this.team === 'enemy' ? 35 : Infinity; return true; }
    // Poise: the big ones shrug off ordinary blows; the rest flinch at most once a second, so a
    // flurry can't stun-lock them — they swing back through it.
    const heavy = (this.kind as string) === 'werewolf' || (this.kind as string) === 'unknown' || (this.kind as string) === 'stitch' || (this.kind as string) === 'troll' || (this.kind as string) === 'dracula';
    if (this.state === 'down') return false;
    if (this.state === 'block' && this.guardHits < 3) this.go('chase');   // a blow through the guard drops it
    if (this.state !== 'attack' && this.poise <= 0 && (!heavy || n >= 30)) { this.go('hurt'); this.hurtFor = 0.35; this.anim('hit', 0.05); this.poise = heavy ? 2.2 : 1.0; }
    return false;
  }

  /**
   * Per-frame AI. `foe` is the target this mob cares about (the player for enemies, the
   * nearest enemy for allies). Calls `strike` on the swing's hit frame.
   */
  update(dt: number, world: CollisionWorld | null, foe: { pos: THREE.Vector3; alive: boolean } | null, leader: THREE.Vector3 | null, strike: (m: Mob) => void) {
    if (!this.ready) return;
    if (this.scripted) { this.mixer.update(dt); this.postPose?.(dt); return; }
    this.sinceHit += dt; this.poise -= dt; this.provoked -= dt; this.exposed -= dt; this.age += dt; this.guardCd -= dt; this.riposteT -= dt;
    this.st += dt;
    this.cooldown -= dt;
    this.ttl -= dt;
    const k = this.spec;
    const p = this.object.position;
    let want = new THREE.Vector3();
    let speed = 0;

    if (this.state === 'dead') {
      // Sink and fade, then respawn at home (enemies only, once the player has moved off).
      const t = Math.min(1, this.st / 1.4);
      const body = this.object.children[0];
      if (k.death === 'ecto') {
        // Ectoplasm dissolve: the ghost twists into a narrowing column and boils away upward.
        const e = Math.min(1, this.st / 1.6);
        body.rotation.y += dt * (4 + 18 * e);
        body.scale.set(this.baseScale * (1 - 0.85 * e), this.baseScale * (1 + 0.8 * e), this.baseScale * (1 - 0.85 * e));
        body.position.y = this.bodyY + e * 0.8;
        for (const m of this.mats) { m.opacity = 0.72 * (1 - e); m.emissiveIntensity = 1.5 + 3 * e; }
      } else if (!this.bodyGone) {
        // Baked death clip first (falls, crumples), then sink and fade; 'ash' crumbles faster.
        const clip = this.has('death') ? Math.min(1.4, this.actions.death!.getClip().duration) : 0;
        if (this.st < 0.05 && clip) this.anim('death', 0.1);
        const ash = k.death === 'ash';
        const f = Math.max(0, Math.min(1, (this.st - (ash ? clip * 0.45 : clip)) / (ash ? 0.5 : 1.2)));
        body.position.y = this.bodyY - f * (ash ? 0.2 : 0.5);
        if (ash) body.scale.set(this.baseScale * (1 + 0.15 * f), this.baseScale * (1 - 0.9 * f), this.baseScale * (1 + 0.15 * f));
        for (const m of this.mats) { m.transparent = f > 0; m.opacity = 1 - f; }
        if (this.mixer) this.mixer.update(dt);
        this.respawnIn -= dt;
        if (this.respawnIn <= 0 && (!foe || foe.pos.distanceTo(this.home) > 22)) this.respawn();
        return;
      }
      this.anim('idle', 0.3, 0.3);
      this.respawnIn -= dt;
      if (this.respawnIn <= 0 && (!foe || foe.pos.distanceTo(this.home) > 22)) this.respawn();
      this.animate(dt);
      return;
    }

    const toFoe = !this.unaware && foe && foe.alive ? foe.pos.clone().sub(p).setY(0) : null;
    const dFoe = toFoe ? toFoe.length() : Infinity;
    switch (this.state) {
      case 'idle':
      case 'wander':
        if (!this.unaware && dFoe < k.aggro * this.aggroMul && this.team !== 'npc') { this.go('chase'); break; }
        if (this.team === 'ally' && leader) { this.go('follow'); break; }
        const hunter = (this.kind as string) === 'werewolf' || (this.kind as string) === 'wolf' || (this.kind as string) === 'vampire';
        if (this.state === 'idle' && this.st > (hunter ? 0.8 + Math.random() * 1.2 : 3 + Math.random() * 3) && this.team === 'enemy') {
          const rad = this.unaware ? 2.4 : 8;
          this.wanderTarget.copy(this.home).add(new THREE.Vector3((Math.random() - 0.5) * rad, 0, (Math.random() - 0.5) * rad));
          this.go('wander');
        }
        if (this.state === 'wander') {
          want = this.wanderTarget.clone().sub(p).setY(0);
          if (want.length() < 0.5 || this.st > 6) this.go('idle');
          speed = this.unaware ? k.walk * 0.55 : k.walk;
        }
        break;
      case 'follow': {
        if (dFoe < 12) { this.go('chase'); break; }
        if (!leader) { this.go('idle'); break; }
        want = leader.clone().sub(p).setY(0);
        const d = want.length();
        speed = d > 6 ? k.run : d > 2.5 ? k.walk * 1.4 : 0;
        break;
      }
      case 'chase':
        if (!toFoe || dFoe > k.aggro * this.aggroMul * 1.8 || (this.team === 'enemy' && !this.horde && p.distanceTo(this.home) > 40)) { this.go(this.team === 'ally' ? 'follow' : 'wander'); this.wanderTarget.copy(this.home); break; }
        want = toFoe.clone();
        speed = (dFoe > 5 ? k.run : k.walk * 1.6) * this.haste;
        // Inside its reach, waiting out the swing cooldown: circle-strafe around Jack (never stand
        // still, never shove into him), drifting back to just inside striking range.
        if (dFoe < k.reach * 0.95 && this.cooldown > 0) {
          const side = new THREE.Vector3(-toFoe.z, 0, toFoe.x).normalize().multiplyScalar(this.orbit);
          const radial = toFoe.clone().normalize().multiplyScalar(dFoe - k.reach * 0.75);
          want = side.add(radial.multiplyScalar(0.9));
          speed = k.walk * 1.15 * this.haste;
          // face the foe, turned a little into the step (a sidestep, not a crab-slide on a forward walk)
          this.faceTo = toFoe.clone().normalize().addScaledVector(want.clone().normalize(), 0.45);
          if (Math.random() < dt * 0.5) this.orbit *= -1;
        }
        // Fast hunters close the last few metres in one leap when their swing is ready.
        const quick = (this.kind as string) === 'werewolf' || (this.kind as string) === 'wolf' || (this.kind as string) === 'vampire' || (this.kind as string) === 'dracula';
        if (quick && (this.mayAttack || this.provoked > 0) && this.cooldown <= 0 && dFoe > k.reach * 1.2 && dFoe < 6 && Math.random() < dt * 1.5) {
          this.vel.copy(toFoe.clone().normalize().multiplyScalar((this.kind as string) === 'wolf' ? 10 : 8.5));
        }
        if (!this.mayAttack && this.riposteT <= 0 && (this.directed || this.provoked <= 0) && dFoe < 6) {
          // No attack token: take up a post around the foe (the director spreads them behind and
          // to the sides), ~3 m off, and keep circling, waiting for an opening.
          const post = this.flank ? foe!.pos.clone().addScaledVector(this.flank, 3.2).sub(p).setY(0) : null;
          const side = new THREE.Vector3(-toFoe.z, 0, toFoe.x).normalize().multiplyScalar(this.orbit);
          const radial = toFoe.clone().normalize().multiplyScalar(dFoe - 3.2);
          want = post && post.length() > 0.8 ? post.add(side.multiplyScalar(0.3)) : side.add(radial.multiplyScalar(0.8));
          speed = (post && post.length() > 2 ? k.run * 0.8 : k.walk * 1.2) * this.haste;
          if (Math.random() < dt * 0.3) this.orbit *= -1;
          // Keep facing the foe while strafing (turned a little into the step).
          this.faceTo = toFoe.clone().normalize().addScaledVector(want.clone().normalize(), 0.35);
          if (want.lengthSq() < 0.04) this.faceTo = toFoe.clone();
        } else if (dFoe < k.reach && this.cooldown <= 0) {
          // square up first: a blow thrown while still turning lands on air
          const off = Math.abs(Math.atan2(Math.sin(Math.atan2(toFoe.x, toFoe.z) - this.yaw), Math.cos(Math.atan2(toFoe.x, toFoe.z) - this.yaw)));
          if (off < 0.55) this.startAttack(dFoe);
          else { want = toFoe.clone().multiplyScalar(0.001); speed = 0; }
        }
        break;
      case 'block': {
        // guard up: square to the foe, shuffle, hold it a while (or until it breaks)
        this.blockAge += dt;
        if (toFoe) { want = toFoe.clone().multiplyScalar(0.001); this.faceTo = toFoe.clone(); }
        if (this.blockAge > this.blockFor || !toFoe || dFoe > 6) { this.go('chase'); this.anim('idle', 0.2); }
        break;
      }
      case 'down': {
        // thrown down: the fall plays to the ground, holds, then runs backwards to stand him up again
        this.downAge += dt;
        const a = this.actions.fall;
        if (a) {
          const len = a.getClip().duration, low = len * 0.62;
          if (this.downAge < this.downHold) { if (a.time >= low) { a.time = low; a.setEffectiveTimeScale(0); } }
          else if (a.getEffectiveTimeScale() >= 0) a.setEffectiveTimeScale(-1.6);
          if (this.downAge > this.downHold + low / 1.6 + 0.05) { this.go('chase'); this.anim('idle', 0.25); this.cooldown = Math.max(this.cooldown, 0.4); }
        } else if (this.downAge > this.downHold + 0.3) this.go('chase');
        break;
      }
      case 'attack': {
        if (toFoe) want = toFoe.clone().multiplyScalar(0.001); // keep facing the foe
        const cur = this.actions[this.current];
        const len = this.atk.len, frac = cur ? cur.time / Math.max(0.05, len) : this.st / 0.8;
        if (this.atk.phase === 'wind' && (frac >= COMMIT || this.st > this.atk.wind + 0.15)) {
          if (this.atk.feint) {
            // the feint: the coil is pulled back and he skips off; the real blow comes quicker next time
            this.anim('idle', 0.16);
            if (toFoe) this.vel.addScaledVector(toFoe.clone().normalize(), -3.2);
            this.cooldown = 0.35 + Math.random() * 0.35; this.feintedAt = this.age;
            Mob.onFeint?.(this);
            this.go('chase');
            break;
          }
          // committed: the glint, then the blow in a fixed beat a player can learn (a heavy one a beat longer)
          this.atk.phase = 'go';
          const react = this.atk.heavy ? 0.42 : 0.3;
          cur?.setEffectiveTimeScale(((CONTACT - COMMIT) * len) / react);
          if (toFoe && dFoe > k.reach * 0.6) this.vel.addScaledVector(toFoe.clone().normalize(), Math.min(3.5, (dFoe - k.reach * 0.5) / react));
          Mob.onCommit?.(this, this.atk.heavy);
        }
        if (!this.hitThisSwing && this.atk.phase === 'go' && frac >= CONTACT) {
          this.hitThisSwing = true; this.atk.phase = 'after';
          cur?.setEffectiveTimeScale(this.atk.rate);   // the follow-through at the blow's own pace
          strike(this);
        }
        if (frac >= 0.985 || this.st > 3 || (cur && !cur.isRunning() && this.st > 0.25)) {
          if (!this.hitThisSwing) { this.hitThisSwing = true; if (this.atk.phase !== 'wind') strike(this); }
          this.cooldown = ((this.kind as string) === 'zombie' ? 1.1 : (this.kind as string) === 'troll' ? 0.55 : (this.kind as string) === 'werewolf' ? 0.45 : 0.7) * (0.6 + Math.random() * 0.7);
          // Mid-combo: straight into the next blow.
          if (this.comboLeft > 0 && toFoe && toFoe.length() < k.reach * 1.3) this.cooldown = 0.04;
          // Quick ones hop back out of reach after a swing (then come again).
          if (k.guard && k.guard.evade > 0 && Math.random() < 0.35 && toFoe) this.vel.addScaledVector(toFoe.clone().normalize(), -4.5);
          this.go('chase');
        }
        break;
      }
      case 'hurt':
        if (this.st > this.hurtFor) { this.go(dFoe < k.aggro ? 'chase' : 'idle'); this.hurtFor = 0.35; }
        break;
    }

    // Steering + collision.
    const look = this.faceTo ?? want;
    this.faceTo = null;
    if (look.lengthSq() > 1e-6 && this.state !== 'down') {
      const target = Math.atan2(look.x, look.z);
      const diff = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
      this.yaw += THREE.MathUtils.clamp(diff, -6 * dt, 6 * dt);
    }
    const still = this.state === 'attack' || this.state === 'hurt' || this.state === 'down' || this.state === 'block';
    const desired = want.lengthSq() > 1e-6 && !still ? want.clone().setY(0).normalize().multiplyScalar(speed) : new THREE.Vector3();
    // a thrown body skids to a stop over the ground (slower than a man stopping on his feet)
    this.vel.lerp(desired, 1 - Math.exp(-dt * (this.state === 'down' ? 3.2 : 6)));
    const next = p.clone().addScaledVector(this.vel, dt).add(this.push);
    this.push.set(0, 0, 0);
    if (this.deckClamp) {
      // Ship-bound fighters stay strictly inside the ship's lofted deck (never clipping rails or walking on air!)
      this.deckClamp(next);
      this.vy = 0;
    } else if (world) {
      const r = world.resolve(next.clone().setY(p.y + 0.05), 0.35, 1.7);
      next.x = r.pos.x; next.z = r.pos.z;
      if (Mob.blocked?.(next.x, next.z) && !Mob.blocked(p.x, p.z)) { next.x = p.x; next.z = p.z; this.vel.set(0, 0, 0); }
      let g = world.groundAt(next.x, next.z, p.y + 0.8, 3);
      // The search only looks 0.8 m up, so a monster knocked into a ditch used to walk on at that depth
      // under the road (invisible, still attacking). A floor overhead within 6 m pulls it back up.
      // (Only probed when it's below its spawn height or lost the ground: one cast, not 30 a frame.)
      if (g === null || p.y < this.home.y - 0.8) {
        const over = world.groundAt(next.x, next.z, p.y + 6, 6.2);
        if (over !== null && over > (g ?? -Infinity) + 0.3) g = over;
      }
      if (g !== null) {
        next.y = k.ghostly ? g + 0.25 + Math.sin(this.st * 2) * 0.08 : g;
        this.vy = 0;
      } else {
        // Real gravity if ever knocked off a pier/edge over open sea (never walk in thin air!)
        this.vy = Math.max(-24, this.vy - 24 * dt);
        next.y = p.y + this.vy * dt;
      }
    }
    p.copy(next);
    this.object.rotation.y = this.yaw;

    if (this.state !== 'attack' && this.state !== 'hurt' && this.state !== 'down' && this.state !== 'block') {
      // the clip follows the feet: forward runs and walks at the ground speed, a backward step walks the clip in
      // reverse (a backpedal), and a fast hop sideways or back (a dodge, a skip off a feint) keeps the stance
      const v = Math.hypot(this.vel.x, this.vel.z);
      const fwd = v > 1e-3 ? (this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw)) / v : 1;
      if (v > 2.6 && fwd > 0.55) this.anim(this.state === 'chase' ? 'chase' : 'run', 0.2, THREE.MathUtils.clamp(v / 4.4, 0.7, 1.3));
      else if (v > 2.6) this.anim('idle', 0.12);
      else if (v > 0.25) this.anim('walk', 0.22, THREE.MathUtils.clamp(v / 1.2, 0.6, 1.6) * (fwd < -0.35 ? -0.85 : 1));
      else this.anim('idle', 0.3);
    }
    // Hit flash.
    this.flash = Math.max(0, this.flash - dt);
    for (const m of this.mats) m.emissiveIntensity = this.flash > 0 ? 0.14 * (this.flash / 0.08) : k.ghostly ? 0.6 : 1e-4;
    if (this.flash > 0) for (const m of this.mats) m.emissive?.setRGB(1, 0.62, 0.42);
    else if (k.ghostly) for (const m of this.mats) m.emissive?.setHex(0x4a7a8a);
    this.animate(dt);
  }

  /** Off screen (game.ts culls by frustum), poses are only advanced 4× a second: nobody sees them,
   *  and 30 retargeted mocap mixers every frame is real CPU on the iGPU baseline. */
  private animLag = 0;
  /** Forge looks with a crowd twin: the renderer's LOD pass picks near (0) or far (1); the meshes follow it here. */
  private readonly lod = new THREE.LOD();
  private lodNear: THREE.Object3D[] | null = null;
  private lodFar: THREE.Object3D[] | null = null;
  private lodLevel = 0;
  private animate(dt: number) {
    if (this.lodFar && this.lod.getCurrentLevel() !== this.lodLevel) {
      this.lodLevel = this.lod.getCurrentLevel();
      for (const o of this.lodNear!) o.visible = this.lodLevel === 0;
      for (const o of this.lodFar) o.visible = this.lodLevel === 1;
    }
    this.animLag += dt;
    if (!this.object.visible && this.animLag < 0.25) return;
    const step = this.animLag;
    // undo last frame's flinch first, so a spine bone no clip drives can't keep it and compound it
    if (this.flinchBase && this.spine) { for (let i = 0; i < this.spine.length; i++) this.spine[i].quaternion.copy(this.flinchBase[i]); this.flinchBase = null; }
    this.mixer.update(step);
    this.animLag = 0;
    this.applyFlinch(step);
  }
  private static readonly FLINCH_W = [0.3, 0.3, 0.25, 0.15];
  private applyFlinch(dt: number) {
    const f = this.flinch;
    if (Math.abs(f.a) < 1e-3 && Math.abs(f.v) < 1e-2) { f.a = 0; f.v = 0; return; }
    // damped spring: back to rest in ~0.3 s with a small overshoot
    const h = Math.min(dt, 1 / 30);
    for (let t = 0; t < dt; t += h) { f.v += (-190 * f.a - 15 * f.v) * Math.min(h, dt - t); f.a += f.v * Math.min(h, dt - t); }
    f.a = THREE.MathUtils.clamp(f.a, -0.6, 0.6);
    if (!this.spine) {
      this.spine = [];
      for (const n of ['Spine', 'Spine1', 'Spine2', 'Neck']) { const b = this.object.getObjectByName(n) ?? this.object.getObjectByName('mixamorig' + n); if (b) this.spine.push(b); }
    }
    const pw = Mob._pw, d = Mob._d;
    this.flinchBase = this.spine.map((b) => b.quaternion.clone());
    for (let i = 0; i < this.spine.length; i++) {
      const b = this.spine[i], p = b.parent; if (!p) continue;
      p.getWorldQuaternion(pw);
      d.setFromAxisAngle(f.axis, f.a * Mob.FLINCH_W[i]);
      // world-space turn about the bone's own joint, in its parent's frame
      b.quaternion.premultiply(pw.clone().invert().multiply(d).multiply(pw));
    }
  }
  private static _pw = new THREE.Quaternion();
  private static _d = new THREE.Quaternion();

  /** Into a blow: the clip, its wind-up (slowed so the coil reads), whether it's a feint or a heavy. */
  private startAttack(dFoe: number) {
    this.go('attack');
    this.hitThisSwing = false;
    if (this.comboLeft <= 0) this.comboLeft = (this.kind as string) === 'werewolf' ? 2 + (Math.random() < 0.5 ? 1 : 0) : (this.kind as string) === 'unknown' || (this.kind as string) === 'vampire' ? 1 + (Math.random() < 0.5 ? 1 : 0) : 1;
    this.comboLeft--;
    const r = Math.random(), clip: ClipName = r < 0.45 ? 'attack' : r < 0.8 ? 'attack2' : 'attack3';
    const rate = ((this.kind as string) === 'werewolf' || (this.kind as string) === 'wolf' ? 1.2 : 1) * this.haste;
    const f = this.fightSpec();
    const afterFeint = this.age - this.feintedAt < 1.8 || this.riposteT > 0;
    this.riposteT = 0;
    this.atk.feint = !!f && !afterFeint && Math.random() < f.feint;
    this.atk.heavy = !!f && !this.atk.feint && Math.random() < f.heavy;
    this.atk.wind = f ? (f.wind * this.tellMul * (afterFeint ? 0.6 : 1) * (this.atk.heavy ? 1.3 : 1)) / this.haste : 0;
    this.atk.rate = rate;
    this.anim(clip, 0.12, rate);
    const a = this.actions[this.current];
    this.atk.len = a ? a.getClip().duration : 0.8;
    if (this.atk.wind > 0 && a) { this.atk.phase = 'wind'; a.setEffectiveTimeScale((COMMIT * this.atk.len) / this.atk.wind); }
    else {
      this.atk.phase = 'go';
      // allies have no tell; they step in on the blow so it doesn't land on air
      if (this.team !== 'enemy' && dFoe > this.spec.reach * 0.55) this.vel.addScaledVector(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 2.4);
    }
  }

  respawn() {
    this.hp = this.maxHp;
    this.object.position.copy(this.home);
    this.vel.set(0, 0, 0);
    const body = this.object.children[0];
    // A dismembered death hid the body (game.ts); it comes back whole and visible.
    if (body) { body.position.y = this.bodyY; body.scale.setScalar(this.baseScale); body.rotation.set(0, 0, 0); body.visible = true; }
    this.bodyGone = false;
    for (const m of this.mats) { m.opacity = this.spec.ghostly ? 0.72 : 1; m.transparent = !!this.spec.ghostly; }
    this.go('idle');
  }
}
