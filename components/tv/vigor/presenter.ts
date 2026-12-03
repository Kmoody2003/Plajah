// Channel 8.8 Vigor — an on-screen host: a Plajah avatar wearing one of the Character Designer's looks.
// Same load order as games/apex/src/avatar/playerAvatar.ts, taking a look id instead of the player's saved avatar.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { applyBodyShape, normaliseAvatar } from '../../../playkit/avatar/bodyKit';
import { ContractPoser } from '../../../playkit/avatar/avatarPoser';
import { fitSkeleton, type BoneDeltas } from '../../../playkit/avatar/skeletonFit';
import { AvatarDresser } from '../../../playkit/avatar/wardrobe/dress';
import { applySkinTexture } from '../../../playkit/avatar/skinMaterial';
import { applyEyeLook } from '../../../playkit/avatar/eyeMaterial';
import { refineHead } from '../../../playkit/avatar/headRefine';
import { LOOK_BY_ID } from '../../../playkit/avatar/wardrobe/catalog';
import { ExerciseMotion } from './motion';

const BODY_URL = '/games/apex/avatar/body.glb';
const KIT_URL = '/games/apex/avatar/kit.json';

export interface Presenter {
  /** place and turn this; the motion moves the body inside it */
  group: THREE.Group;
  motion: ExerciseMotion;
  /** call after posing: blinks, mouth, hair and cloth */
  tick: (dt: number, talking: boolean) => void;
  dispose: () => void;
}

let source: Promise<{ scene: THREE.Group; bones: BoneDeltas | null }> | null = null;

function loadSource() {
  source ??= Promise.all([
    new GLTFLoader().loadAsync(BODY_URL),
    fetch(KIT_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([gltf, kit]) => ({ scene: gltf.scene as THREE.Group, bones: (kit?.bones ?? null) as BoneDeltas | null }));
  source.catch(() => { source = null; });
  return source;
}

export async function loadPresenter(lookId: string, wear: Record<string, string> = {}): Promise<Presenter> {
  const { scene: template, bones } = await loadSource();
  const look = LOOK_BY_ID.get(lookId);
  if (!look) throw new Error(`no avatar look "${lookId}"`);
  const config = normaliseAvatar({
    name: look.name, look: look.id, faceLook: look.id, sliders: look.body, skin: look.skin,
    iris: look.iris, outfit: { ...look.outfit, ...wear }, sculpt: look.sculpt,
  });

  const scene = cloneSkinned(template) as THREE.Group;
  const skin = new THREE.MeshPhysicalMaterial({ color: config.skin, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.6, specularIntensity: 0.45 });
  skin.sheenColor.set(config.skin).offsetHSL(0, 0.1, 0.12);
  const eyes: THREE.Mesh[] = [];
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    if (/^Eye/.test(m.name) || /^Eye/.test(m.parent?.name ?? '')) { m.material = (m.material as THREE.Material).clone(); eyes.push(m); }
    else m.material = skin;
    if (m.morphTargetDictionary) {
      m.morphTargetInfluences = new Array(Object.keys(m.morphTargetDictionary).length).fill(0);
      meshes.push(m);
    }
  });
  scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && (m.geometry.getAttribute('_region') || m.geometry.getAttribute('_REGION'))) refineHead(m, 1); });
  applyEyeLook(eyes, { iris: config.iris, sclera: look.head?.sclera });
  applyBodyShape(meshes, config.sliders, config.sculpt);
  fitSkeleton(scene, config.sliders, bones);

  let dresser: AvatarDresser | null = null;
  try {
    dresser = new AvatarDresser(scene);
    dresser.setLikeness(look.likeness);
    dresser.hairShape = look.hairShape ?? null;
    dresser.paintedHair = look.head ? look.outfit.hair : null;
    dresser.apply(config.outfit, config.skin, config.sliders);
    if (dresser.map) void applySkinTexture(dresser.map, config.sliders, config.skin, undefined, look.faceTint ?? null, look.head ?? null).catch((e) => console.warn('[vigor] skin texture:', e));
    for (const m of dresser.morphMeshes()) if (!meshes.includes(m)) meshes.push(m);
  } catch (e) { console.warn('[vigor] could not dress', lookId, e); }

  const group = new THREE.Group();
  group.add(scene);
  const motion = new ExerciseMotion(scene, new ContractPoser(scene));

  const face = (name: string, value: number) => {
    for (const m of meshes) {
      const i = m.morphTargetDictionary?.[name];
      if (i !== undefined) m.morphTargetInfluences![i] = value;
    }
  };
  let clock = Math.random() * 3, mouth = 0;
  return {
    group, motion,
    tick: (dt, talking) => {
      clock += dt;
      const blink = clock % 3.7 < 0.16 ? Math.sin(((clock % 3.7) / 0.16) * Math.PI) : 0;
      face('eyeBlinkLeft', blink); face('eyeBlinkRight', blink);
      // mouth shapes from the clock while a line is being spoken (not matched to the sounds)
      const open = talking ? Math.max(0, Math.sin(clock * 11) * 0.6 + Math.sin(clock * 17.3) * 0.4) : 0;
      mouth += (open - mouth) * Math.min(1, dt * 18);
      face('jawOpen', mouth * 0.38);
      face('mouthPucker', mouth * Math.max(0, Math.sin(clock * 5.3)) * 0.35);
      face('mouthSmileLeft', 0.22); face('mouthSmileRight', 0.22);
      dresser?.update(dt);
    },
    dispose: () => {
      group.removeFromParent();
      skin.dispose();
    },
  };
}
