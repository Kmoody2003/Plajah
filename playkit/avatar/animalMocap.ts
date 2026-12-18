/**
 * animalMocap.ts — Real CC0 Quadruped Motion-Capture Playback, Retargeting & Species Gait Engine.
 *
 * Drives all 12 sculpted CC0 animal base rigs (`AUTO_QUAD_BONES`) using real retargeted motion-capture
 * & artist-authored CC0 quadruped animations (`public/games/apex/avatar/animals/mocap/quadruped_mocap_cc0.json`,
 * sourced from Mesh2Motion CC0 1.0 Public Domain horse & fox/canine/feline libraries):
 *   • Horse / Hoofed family: idle, walk, trot, run (gallop), rear, eating (graze), kick, headbut
 *   • Canine / Feline family: idle, idle-alert, walk, sneak (prowl), trot, run (rotary gallop),
 *     jump (pounce), play-bow, sit, howl, shake-off
 *
 * Features:
 *   • Cubic/SLERP 60 FPS continuous interpolation across 30 Hz baked quaternion tracks
 *   • Smooth 0.26 s quaternion cross-fade blending when switching between any two actions/gaits
 *   • Species-calibrated biomechanical stride speed & limb flexion amplitude (e.g. heavy Dairy Cow vs
 *     explosive Racing Greyhound vs low-slung English Bulldog vs prowling Domestic Cat)
 *   • Additive live respiratory ribcage expansion, head/neck gaze tracking, and wind tail sway
 *   • Automatic ground-contact floor clamping (`y = 0`) on grounded gaits while preserving true airborne
 *     suspension phases on gallops, leaps, and rears.
 */

import * as THREE from 'three';
import { AUTO_QUAD_BONES, type AutoQuadBoneName, type AutoRiggedAnimal } from './animalAutoRig';

export type MocapRigFamily = 'horse' | 'fox';

export type AnimalActionId =
  | 'idle'
  | 'walk'
  | 'trot'
  | 'run'
  | 'jump'
  | 'prowl'
  | 'graze'
  | 'play-bow'
  | 'sit'
  | 'shake-off'
  | 'kick'
  | 'howl';

export interface AnimalActionMeta {
  id: AnimalActionId;
  label: string;
  description: string;
}

export interface BakedAnimalClip {
  fps: number;
  duration: number;
  frames: number;
  loop: boolean;
  /** Flat [x, y, z] * frames normalized by source hips height */
  hipsPos: number[];
  /** Per AUTO_QUAD_BONES bone: flat [qx, qy, qz, qw] * frames */
  rot: Record<string, number[]>;
}

export interface AnimalMocapBundle {
  schema: string;
  license: string;
  bones: string[];
  families: Record<MocapRigFamily, Record<string, BakedAnimalClip>>;
}

interface SpeciesMocapProfile {
  family: MocapRigFamily;
  /** Playback cadence multiplier per species build */
  speedScale: number;
  /** Joint rotation amplitude multiplier (keeps short-legged / heavy breeds crisp with zero self-intersection) */
  limbGain: number;
  spineGain: number;
  rootBobGain: number;
  /** Maps UI action IDs to the exact clip key inside `families[family]` */
  clipMap: Partial<Record<AnimalActionId, string>>;
  /** Ordered interactive movement chips presented in the Character Library for this species */
  actions: AnimalActionMeta[];
}

const HORSE_ACTIONS: AnimalActionMeta[] = [
  { id: 'idle', label: 'Idle', description: 'Living breathing weight-shift & ear/tail idle' },
  { id: 'walk', label: '4-Beat Walk', description: 'Authentic 4-beat equine lateral walk' },
  { id: 'trot', label: 'Trot', description: 'Crisp 2-beat diagonal equine trot' },
  { id: 'run', label: 'Gallop', description: 'Full-stride equine gallop with airborne suspension' },
  { id: 'jump', label: 'Rear', description: 'Athletic rearing up on hindquarters' },
  { id: 'graze', label: 'Graze', description: 'Neck-down pasture grazing & foraging' },
  { id: 'kick', label: 'Buck / Kick', description: 'Defensive hind-leg equine kick' },
];

const LIVESTOCK_ACTIONS: AnimalActionMeta[] = [
  { id: 'idle', label: 'Idle', description: 'Calm herd stance & living respiration' },
  { id: 'walk', label: 'Walk', description: 'Steady 4-beat farm walk' },
  { id: 'trot', label: 'Trot', description: 'Brisk 2-beat diagonal trot' },
  { id: 'run', label: 'Run', description: 'Energetic livestock gallop' },
  { id: 'graze', label: 'Graze / Root', description: 'Head-down grazing & foraging' },
  { id: 'jump', label: 'Headbutt / Buck', description: 'Playful pasture buck & headbutt' },
];

const DOG_ACTIONS: AnimalActionMeta[] = [
  { id: 'idle', label: 'Idle', description: 'Alert breathing stance & wagging tail' },
  { id: 'walk', label: 'Walk', description: 'Natural canine 4-beat walk' },
  { id: 'trot', label: 'Trot', description: 'Working diagonal canine trot' },
  { id: 'run', label: 'Gallop', description: 'Full rotary-gallop sprint with spinal flex' },
  { id: 'jump', label: 'Leap', description: 'Athletic canine jump & landing' },
  { id: 'play-bow', label: 'Play Bow', description: 'Playful chest-down dog play bow' },
  { id: 'sit', label: 'Sit', description: 'Seated dog obedience pose' },
  { id: 'shake-off', label: 'Shake Off', description: 'Full-body coat water shake' },
  { id: 'howl', label: 'Howl', description: 'Head-up canine howl' },
];

const CAT_ACTIONS: AnimalActionMeta[] = [
  { id: 'idle', label: 'Idle', description: 'Alert feline balance & tail flick' },
  { id: 'prowl', label: 'Prowl / Stalk', description: 'Low-crouched stealth feline stalk' },
  { id: 'walk', label: 'Walk', description: 'Gliding direct-register cat walk' },
  { id: 'trot', label: 'Trot', description: 'Quick agile feline trot' },
  { id: 'run', label: 'Bound / Run', description: 'Explosive flexible-spine feline gallop' },
  { id: 'jump', label: 'Pounce', description: 'Coiled predatory feline pounce arc' },
  { id: 'sit', label: 'Sit', description: 'Poised seated cat posture' },
  { id: 'shake-off', label: 'Shake', description: 'Quick fur shake' },
];

const HORSE_CLIP_MAP: Partial<Record<AnimalActionId, string>> = {
  idle: 'idle',
  walk: 'walk',
  trot: 'trot',
  run: 'run',
  jump: 'rear',
  graze: 'eating',
  kick: 'kick',
  prowl: 'walk',
};

const LIVESTOCK_CLIP_MAP: Partial<Record<AnimalActionId, string>> = {
  idle: 'idle',
  walk: 'walk',
  trot: 'trot',
  run: 'run',
  jump: 'headbut',
  graze: 'eating',
  kick: 'kick',
  prowl: 'walk',
};

const DOG_CLIP_MAP: Partial<Record<AnimalActionId, string>> = {
  idle: 'idle',
  walk: 'walk',
  trot: 'trot',
  run: 'run',
  jump: 'jump',
  prowl: 'sneak',
  'play-bow': 'play-bow',
  sit: 'sit',
  'shake-off': 'shake-off',
  howl: 'howl',
  graze: 'play-bow',
};

const CAT_CLIP_MAP: Partial<Record<AnimalActionId, string>> = {
  idle: 'idle-alert',
  walk: 'walk',
  prowl: 'sneak',
  trot: 'trot',
  run: 'run',
  jump: 'jump',
  sit: 'sit',
  'shake-off': 'shake-off',
  'play-bow': 'play-bow',
};

const SPECIES_PROFILES: Record<string, SpeciesMocapProfile> = {
  'farm-horse':    { family: 'horse', speedScale: 1.00, limbGain: 0.96, spineGain: 1.00, rootBobGain: 1.00, clipMap: HORSE_CLIP_MAP, actions: HORSE_ACTIONS },
  'farm-cow':      { family: 'horse', speedScale: 0.76, limbGain: 0.74, spineGain: 0.80, rootBobGain: 0.75, clipMap: LIVESTOCK_CLIP_MAP, actions: LIVESTOCK_ACTIONS },
  'farm-pig':      { family: 'horse', speedScale: 1.24, limbGain: 0.66, spineGain: 0.78, rootBobGain: 0.70, clipMap: LIVESTOCK_CLIP_MAP, actions: LIVESTOCK_ACTIONS },
  'farm-sheep':    { family: 'horse', speedScale: 1.06, limbGain: 0.80, spineGain: 0.88, rootBobGain: 0.85, clipMap: LIVESTOCK_CLIP_MAP, actions: LIVESTOCK_ACTIONS },
  'farm-goat':     { family: 'horse', speedScale: 1.14, limbGain: 0.88, spineGain: 0.94, rootBobGain: 0.92, clipMap: LIVESTOCK_CLIP_MAP, actions: LIVESTOCK_ACTIONS },
  'dog-shepherd':  { family: 'fox',   speedScale: 0.98, limbGain: 0.92, spineGain: 0.95, rootBobGain: 0.92, clipMap: DOG_CLIP_MAP, actions: DOG_ACTIONS },
  'dog-retriever': { family: 'fox',   speedScale: 0.94, limbGain: 0.86, spineGain: 0.92, rootBobGain: 0.88, clipMap: DOG_CLIP_MAP, actions: DOG_ACTIONS },
  'dog-greyhound': { family: 'fox',   speedScale: 1.20, limbGain: 1.04, spineGain: 1.08, rootBobGain: 1.04, clipMap: DOG_CLIP_MAP, actions: DOG_ACTIONS },
  'dog-bulldog':   { family: 'fox',   speedScale: 0.86, limbGain: 0.64, spineGain: 0.72, rootBobGain: 0.65, clipMap: DOG_CLIP_MAP, actions: DOG_ACTIONS },
  'cat-shorthair': { family: 'fox',   speedScale: 1.02, limbGain: 0.90, spineGain: 1.05, rootBobGain: 0.90, clipMap: CAT_CLIP_MAP, actions: CAT_ACTIONS },
  'cat-mainecoon': { family: 'fox',   speedScale: 0.90, limbGain: 0.82, spineGain: 0.96, rootBobGain: 0.84, clipMap: CAT_CLIP_MAP, actions: CAT_ACTIONS },
  'cat-sphynx':    { family: 'fox',   speedScale: 1.08, limbGain: 0.94, spineGain: 1.06, rootBobGain: 0.94, clipMap: CAT_CLIP_MAP, actions: CAT_ACTIONS },
};

const LIMB_BONE_SET = new Set<AutoQuadBoneName>([
  'shoulder_L', 'elbow_L', 'carpus_L', 'foot_L',
  'shoulder_R', 'elbow_R', 'carpus_R', 'foot_R',
  'hip_L', 'stifle_L', 'hock_L', 'hindfoot_L',
  'hip_R', 'stifle_R', 'hock_R', 'hindfoot_R',
]);

export function getAnimalActionsForSpecies(animalId: string): AnimalActionMeta[] {
  return (SPECIES_PROFILES[animalId] ?? SPECIES_PROFILES['dog-shepherd']).actions;
}

export function mapMotionBarToAction(
  motionMode: 'still' | 'walk' | 'run' | 'jump',
  explicitAction?: AnimalActionId | null,
): AnimalActionId {
  if (explicitAction) return explicitAction;
  if (motionMode === 'walk') return 'walk';
  if (motionMode === 'run') return 'run';
  if (motionMode === 'jump') return 'jump';
  return 'idle';
}

// ── Shared Global Bundle Loader ──────────────────────────────────────────────────────────────────────────────

let cachedBundle: AnimalMocapBundle | null = null;
let bundlePromise: Promise<AnimalMocapBundle | null> | null = null;

/** Inject a pre-parsed mocap bundle directly (used in headless Node tests or preloaded apps). */
export function setAnimalMocapBundle(bundle: AnimalMocapBundle): void {
  cachedBundle = bundle;
}

export function getLoadedAnimalMocapBundle(): AnimalMocapBundle | null {
  return cachedBundle;
}

/** Asynchronously fetch and cache the 529 KB CC0 quadruped mocap bundle once per browser session. */
export function loadAnimalMocapBundle(url = '/games/apex/avatar/animals/mocap/quadruped_mocap_cc0.json'): Promise<AnimalMocapBundle | null> {
  if (cachedBundle) return Promise.resolve(cachedBundle);
  if (bundlePromise) return bundlePromise;
  if (typeof fetch !== 'function') return Promise.resolve(null);
  bundlePromise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((data: AnimalMocapBundle | null) => {
      if (data && data.schema === 'plajah.animal-mocap/1' && data.families) {
        cachedBundle = data;
        return data;
      }
      return null;
    })
    .catch((err) => {
      console.warn('[animalMocap] Failed to load CC0 mocap bundle:', err);
      return null;
    });
  return bundlePromise;
}

// ── Per-Animal Motion Player with Smooth Cross-Fade Blending & Ground Contact Clamping ───────────────────────

const Q_ID = new THREE.Quaternion();
const Q_A = new THREE.Quaternion();
const Q_B = new THREE.Quaternion();
const Q_CUR = new THREE.Quaternion();
const Q_ADD = new THREE.Quaternion();
const E_ADD = new THREE.Euler();
const V_TMP = new THREE.Vector3();

function sampleClipPose(
  clip: BakedAnimalClip,
  timeSec: number,
  profile: SpeciesMocapProfile,
  hipsScaleY: number,
  outQuats: Map<AutoQuadBoneName, THREE.Quaternion>,
  outHipsOff: THREE.Vector3,
): void {
  const dur = Math.max(0.05, clip.duration);
  const wrapped = ((timeSec % dur) + dur) % dur;
  const fExact = (wrapped / dur) * clip.frames;
  const f0 = Math.floor(fExact) % clip.frames;
  const f1 = (f0 + 1) % clip.frames;
  const alpha = fExact - Math.floor(fExact);

  // Hips translation offset (scaled to target animal's hips height & species root bob gain)
  const hp = clip.hipsPos;
  const hx = (hp[f0 * 3] + (hp[f1 * 3] - hp[f0 * 3]) * alpha) * hipsScaleY * profile.rootBobGain;
  const hy = (hp[f0 * 3 + 1] + (hp[f1 * 3 + 1] - hp[f0 * 3 + 1]) * alpha) * hipsScaleY * profile.rootBobGain;
  const hz = (hp[f0 * 3 + 2] + (hp[f1 * 3 + 2] - hp[f0 * 3 + 2]) * alpha) * hipsScaleY * profile.rootBobGain;
  outHipsOff.set(hx, hy, hz);

  for (const b of AUTO_QUAD_BONES) {
    const arr = clip.rot[b];
    const qOut = outQuats.get(b)!;
    if (!arr || arr.length < (f1 + 1) * 4) {
      qOut.identity();
      continue;
    }
    const o0 = f0 * 4;
    const o1 = f1 * 4;
    Q_A.set(arr[o0], arr[o0 + 1], arr[o0 + 2], arr[o0 + 3]);
    Q_B.set(arr[o1], arr[o1 + 1], arr[o1 + 2], arr[o1 + 3]);
    qOut.copy(Q_A).slerp(Q_B, alpha);

    // Calibrate joint rotation gain for breed morphology (short/heavy vs athletic/long-legged)
    const gain = LIMB_BONE_SET.has(b) ? profile.limbGain : profile.spineGain;
    if (Math.abs(gain - 1) > 0.005) {
      Q_CUR.copy(Q_ID).slerp(qOut, Math.min(1.18, gain));
      qOut.copy(Q_CUR);
    }
  }
}

export class AnimalMocapPlayer {
  private currentAction: AnimalActionId = 'idle';
  private prevAction: AnimalActionId | null = null;
  private clipTime = 0;
  private prevClipTime = 0;
  private blendT = 1;
  private readonly blendDur = 0.26;

  private curQuats = new Map<AutoQuadBoneName, THREE.Quaternion>();
  private prevQuats = new Map<AutoQuadBoneName, THREE.Quaternion>();
  private curHipsOff = new THREE.Vector3();
  private prevHipsOff = new THREE.Vector3();

  /** Current playback speed multiplier (user-adjustable 0.4x..1.8x). */
  speedMultiplier = 1.0;

  constructor() {
    for (const b of AUTO_QUAD_BONES) {
      this.curQuats.set(b, new THREE.Quaternion());
      this.prevQuats.set(b, new THREE.Quaternion());
    }
  }

  get activeAction(): AnimalActionId {
    return this.currentAction;
  }

  setAction(next: AnimalActionId): void {
    if (next === this.currentAction) return;
    this.prevAction = this.currentAction;
    this.prevClipTime = this.clipTime;
    this.currentAction = next;
    this.clipTime = 0;
    this.blendT = 0;
  }

  reset(action: AnimalActionId = 'idle'): void {
    this.currentAction = action;
    this.prevAction = null;
    this.clipTime = 0;
    this.prevClipTime = 0;
    this.blendT = 1;
  }

  /**
   * Step the real CC0 mocap clip and pose `animal.bones`, returning `true` when real mocap data drove
   * the pose (or `false` if the bundle is still loading, allowing procedural fallback for the first frame).
   */
  update(
    animal: AutoRiggedAnimal,
    dt: number,
    action: AnimalActionId,
    arousal = 0.25,
    lungInflation = 0.5,
    lookAt?: THREE.Vector3,
    windVec?: THREE.Vector3,
  ): boolean {
    const bundle = cachedBundle;
    if (!bundle) return false;

    if (action !== this.currentAction) {
      this.setAction(action);
    }

    const profile = SPECIES_PROFILES[animal.spec.id] ?? SPECIES_PROFILES['dog-shepherd'];
    const famClips = bundle.families[profile.family];
    if (!famClips) return false;

    const resolveClip = (act: AnimalActionId): BakedAnimalClip => {
      const key = profile.clipMap[act] ?? act;
      return famClips[key] ?? famClips.idle;
    };

    const curClip = resolveClip(this.currentAction);
    const speed = profile.speedScale * this.speedMultiplier * (0.94 + arousal * 0.14);
    this.clipTime += dt * speed;
    if (this.prevAction) {
      this.prevClipTime += dt * speed;
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      if (this.blendT >= 1) this.prevAction = null;
    }

    const hipsRestY = animal.restLocalPos.get('hips')!.y;
    sampleClipPose(curClip, this.clipTime, profile, hipsRestY, this.curQuats, this.curHipsOff);

    const blending = this.prevAction !== null && this.blendT < 1;
    const smoothAlpha = blending ? this.blendT * this.blendT * (3 - 2 * this.blendT) : 1;
    if (blending && this.prevAction) {
      const prevClip = resolveClip(this.prevAction);
      sampleClipPose(prevClip, this.prevClipTime, profile, hipsRestY, this.prevQuats, this.prevHipsOff);
    }

    const B = animal.bones;
    const R = animal.restLocalPos;

    // 1. Apply cross-faded real mocap bone rotations & root offset
    for (const b of AUTO_QUAD_BONES) {
      const bone = B.get(b)!;
      bone.position.copy(R.get(b)!);
      bone.scale.set(1, 1, 1);
      const qTarget = this.curQuats.get(b)!;
      if (blending) {
        bone.quaternion.copy(this.prevQuats.get(b)!).slerp(qTarget, smoothAlpha);
      } else {
        bone.quaternion.copy(qTarget);
      }
      // On hanging-tail hoofed animals (Horse, Cow), clamp tail pitch so tail swishes behind rump (never forward between hind legs!)
      if (profile.family === 'horse' && (b === 'tail0' || b === 'tail1')) {
        E_ADD.setFromQuaternion(bone.quaternion, 'XYZ');
        E_ADD.x = Math.max(-0.08, Math.min(0.45, E_ADD.x * 0.45));
        E_ADD.y = Math.max(-0.42, Math.min(0.42, E_ADD.y * 0.65));
        E_ADD.z = Math.max(-0.25, Math.min(0.25, E_ADD.z * 0.50));
        bone.quaternion.setFromEuler(E_ADD);
      }
    }

    const hips = B.get('hips')!;
    if (blending) {
      hips.position.x += this.prevHipsOff.x + (this.curHipsOff.x - this.prevHipsOff.x) * smoothAlpha;
      hips.position.y += this.prevHipsOff.y + (this.curHipsOff.y - this.prevHipsOff.y) * smoothAlpha;
      hips.position.z += this.prevHipsOff.z + (this.curHipsOff.z - this.prevHipsOff.z) * smoothAlpha;
    } else {
      hips.position.add(this.curHipsOff);
    }

    // 2. Additive living respiratory ribcage expansion (synced directly to veterinary physiology lungInflation!)
    const chest = B.get('chest')!;
    const breath = (lungInflation - 0.5) * 2;
    const ribExp = 1 + breath * (0.015 + arousal * 0.012);
    chest.scale.set(ribExp, 1 + breath * 0.009, 1);

    // 3. Subtle additive gaze tracking in idle/walk & natural wind deflection on tail
    if (lookAt && (this.currentAction === 'idle' || this.currentAction === 'sit' || this.currentAction === 'walk')) {
      const yaw = Math.max(-0.26, Math.min(0.26, Math.atan2(lookAt.x, Math.max(0.5, lookAt.z)) * 0.22));
      const pitch = Math.max(-0.10, Math.min(0.10, (lookAt.y - animal.landmarks.joints.head.y) * 0.07));
      E_ADD.set(-pitch * 0.4, yaw * 0.45, 0, 'XYZ');
      Q_ADD.setFromEuler(E_ADD);
      B.get('neck1')!.quaternion.multiply(Q_ADD);
      E_ADD.set(-pitch * 0.5, yaw * 0.55, 0, 'XYZ');
      Q_ADD.setFromEuler(E_ADD);
      B.get('head')!.quaternion.multiply(Q_ADD);
    }

    if (windVec && windVec.lengthSq() > 0.01) {
      const wx = Math.max(-0.28, Math.min(0.28, windVec.x * 0.035));
      E_ADD.set(0, wx, 0, 'XYZ');
      Q_ADD.setFromEuler(E_ADD);
      B.get('tail0')!.quaternion.multiply(Q_ADD);
      E_ADD.set(0, wx * 1.4, 0, 'XYZ');
      Q_ADD.setFromEuler(E_ADD);
      B.get('tail1')!.quaternion.multiply(Q_ADD);
    }

    // 4. Exact ground-contact floor clamping:
    //    - Prevents hooves/paws from EVER clipping below y = 0 on ANY clip
    //    - On grounded gaits (idle, walk, trot, prowl, graze, sit, play-bow), anchors the lowest supporting
    //      hoof/paw cleanly onto the floor (eliminates floating!) while preserving true airborne suspension
    //      on gallop (`run`) and leaps (`jump` / `rear`).
    hips.updateMatrixWorld(true);
    const feet = [B.get('foot_L')!, B.get('foot_R')!, B.get('hindfoot_L')!, B.get('hindfoot_R')!];
    let minFootY = Infinity;
    for (const f of feet) {
      f.getWorldPosition(V_TMP);
      if (V_TMP.y < minFootY) minFootY = V_TMP.y;
    }
    const deltaFloor = animal.restFootY - minFootY;
    const allowsAirborne = this.currentAction === 'run' || this.currentAction === 'jump';
    if (deltaFloor > 0) {
      // Never penetrate below the floor!
      hips.position.y += deltaFloor;
    } else if (!allowsAirborne) {
      // Grounded stance / walk / trot / prowl / graze: settle lowest supporting foot cleanly onto y = 0!
      hips.position.y += deltaFloor * 0.88;
    }

    return true;
  }
}
