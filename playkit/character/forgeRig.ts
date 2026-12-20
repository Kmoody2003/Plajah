/**
 * forgeRig.ts — brings a Character Forge GLB to life in any playkit game (Era Clash, Ravencrest).
 *
 * The GLB carries what glTF has no word for in `extras.forge` on its root node: spring chains and the body capsules
 * they collide with, corrective-shape drivers, twist drivers, hand grips and the blade's markers. This reads them and
 * runs, once per frame after the animation mixer: twist and grip, the correctives, the springs, then the cloth.
 */
import * as THREE from 'three/webgpu';
import { SpringBones, type CapsuleSpec, type SpringChainSpec } from './springBones';
import { MorphDrivers, type MorphDriverSpec, type TwistDriverSpec } from './morphDrivers';
import { enableDualQuaternionSkinning } from './dqSkinning';
import { ClothSim, type ClothSimSpec } from './clothSim';
import { findContractAwareBone } from '../avatar/rigMaps';
import { HandLife, type HandPose } from './handLife';

export interface ForgeExtras {
  version: number;
  /** Standing height of the authored figure in metres (crown to sole, hair included). */
  height: number;
  springs: SpringChainSpec[];
  /** Garments simulated as cloth (clothSim.ts). */
  cloth?: ClothSimSpec[];
  capsules: CapsuleSpec[];
  drivers: MorphDriverSpec[];
  twists: TwistDriverSpec[];
  /** Hand poses: bone → local rotation [x, y, z, w]. */
  grips: Record<string, Record<string, [number, number, number, number]>>;
  /** Which grip each hand holds by default. */
  hold: Record<string, string>;
  /** Pieces the game may hide (e.g. the kabuto) and whether they start shown. */
  optional?: Record<string, boolean>;
  /** How the character carries themself (the Forge's context stage, from the archetype): degrees, + is extension. */
  bearing?: { label: string; chest: number; chin: number; shoulders: number; stanceWidth: number; knees: number };
}

export interface ForgeRig {
  extras: ForgeExtras;
  springs: SpringBones;
  /** The garments' cloth, when the figure has any. */
  cloth: ClothSim | null;
  drivers: MorphDrivers;
  /** Living fingers for figures whose clips carry none (null when the figure ships its own grips). */
  hands: HandLife | null;
  /** Set a hand's grip by name ('katana', 'fist', 'relaxed'). */
  grip(hand: 'Left' | 'Right', pose: string): void;
  update(dt: number): void;
  /** Spring + driver cost of the last frame, ms. */
  readonly costMs: number;
}

export function findForgeExtras(root: THREE.Object3D): ForgeExtras | null {
  let found: ForgeExtras | null = null;
  root.traverse((o) => { if (!found && o.userData?.forge?.springs) found = o.userData.forge as ForgeExtras; });
  return found;
}

export function forgeRig(model: THREE.Object3D, opts: { dqs?: boolean } = {}): ForgeRig | null {
  const extras = findForgeExtras(model);
  if (!extras) return null;
  // Dual-quaternion skinning is the default: the Forge bakes its corrective shapes against it (humanFinish.ts,
  // bakeCorrective), so on linear skinning they corrected the wrong deformation. It was held back on 2026-11-11 for
  // misplacing the skinned meshes once the root travelled from the origin; re-tested 2026-12-12 at 0/90/180° headings,
  // 400 m down the road and walking, all 21 of Haru's skinned meshes in place. ?dqs=0 puts linear skinning back.
  const dqsOn = opts.dqs ?? !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('dqs') === '0');
  if (dqsOn) model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) enableDualQuaternionSkinning(o as THREE.SkinnedMesh); });
  const springs = new SpringBones(model, extras.springs, extras.capsules);
  const drivers = new MorphDrivers(model, extras.drivers, extras.twists);
  const cloth = extras.cloth?.length ? new ClothSim(model, extras.cloth, extras.capsules) : null;
  const bones = new Map<string, THREE.Object3D>();
  model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(o.name, o); });
  const held: Record<string, string> = { ...extras.hold };
  // no baked grips (Era Clash rig cast): the fingers live procedurally instead of sitting in the bind pose; ?hands=0 off
  const handsOn = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('hands') === '0');
  const hands = handsOn && !Object.keys(extras.grips ?? {}).length ? new HandLife(model, (n) => findContractAwareBone(bones, n)) : null;
  for (const [name, on] of Object.entries(extras.optional ?? {})) { const o = model.getObjectByName(name); if (o) o.visible = on; }
  // cords, rims and stitches are too fine to read in a shadow map: they only receive
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    const name = (m.material as THREE.Material | undefined)?.name ?? '';
    if (m.isMesh && /^(gold|silk|silkRed)$/.test(name)) m.castShadow = false;
  });
  let cost = 0;
  const applyGrips = () => {
    for (const pose of Object.values(held)) {
      const g = extras.grips[pose];
      if (!g) continue;
      for (const [bone, q] of Object.entries(g)) findContractAwareBone(bones, bone)?.quaternion.set(q[0], q[1], q[2], q[3]);
    }
  };
  // the bearing: laid over whatever the animation does, about the figure's own left-right axis (a warrior's chest
  // open, the neck taking most of it back so the gaze stays level); ?bearing=0 turns it off
  const bearingOn = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('bearing') === '0');
  const bear = bearingOn && extras.bearing ? extras.bearing : null;
  const _ax = new THREE.Vector3(), _wq = new THREE.Quaternion();
  const leant = new Map<string, { delta: THREE.Quaternion; after: THREE.Quaternion }>();
  const lean = (name: string, deg: number) => {
    const b = findContractAwareBone(bones, name); if (!b || !deg || !b.parent) return;
    // the axis in the bone's parent frame: rotating the bone about it turns it about the figure's left-right axis
    model.getWorldQuaternion(_wq); _ax.set(1, 0, 0).applyQuaternion(_wq);
    b.parent.getWorldQuaternion(_wq); _ax.applyQuaternion(_wq.invert());
    if (_ax.lengthSq() < 1e-6 || !Number.isFinite(_ax.x + _ax.y + _ax.z)) return;
    _ax.normalize();
    // a bone no clip animates keeps last frame's lean: take that off first, or it would add up frame by frame
    const last = leant.get(name);
    if (last && b.quaternion.angleTo(last.after) < 1e-4) b.quaternion.premultiply(_wq.copy(last.delta).invert()).normalize();
    const delta = new THREE.Quaternion().setFromAxisAngle(_ax, (-deg * Math.PI) / 180);
    b.quaternion.premultiply(delta).normalize();
    leant.set(name, { delta, after: b.quaternion.clone() });
  };
  const applyBearing = () => {
    if (!bear) return;
    model.updateMatrixWorld(true);
    lean('Spine1', bear.chest * 0.4); lean('Spine2', bear.chest * 0.6);
    lean('Neck', -bear.chest * 0.75 + bear.chin);
  };
  let first = true;
  return {
    extras, springs, cloth, drivers, hands,
    grip(hand, pose) { held[hand] = `${hand}:${pose}`; hands?.setPose(hand, (['relaxed', 'fist', 'katana', 'open'].includes(pose) ? pose : 'relaxed') as HandPose); },
    update(dt) {
      const t0 = performance.now();
      applyGrips();
      hands?.update(dt);
      applyBearing();
      drivers.updateTwists();
      model.updateMatrixWorld(true);
      drivers.update();
      if (first) { springs.reset(); cloth?.reset(); first = false; }
      springs.update(dt);
      cloth?.update(dt);
      cost = performance.now() - t0;
    },
    get costMs() { return cost; },
  };
}
