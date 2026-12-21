/**
 * playerAvatar.ts — the player's Plajah avatar in Apex: the character made in the Character Designer walks the world
 * (wild/onFoot.ts Walker) and sits in the driver's seat of whatever car the player drives.
 *
 * Body: /games/apex/avatar/body.glb — the live body kit (Plajah body contract skeleton, body_* shape blend shapes,
 * 37 ARKit face shapes). Look: the saved AvatarConfig — this device's localStorage (the designer on the same origin),
 * else /games/apex/avatar/player.json (the designer's Save in dev), else the default avatar.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AVATAR_STORAGE_KEY, DEFAULT_AVATAR, applyBodyShape, normaliseAvatar, type AvatarConfig } from '../../../../playkit/avatar/bodyKit';
import { ContractPoser, fitSeatTargets, type SeatTargets, type WalkState } from '../../../../playkit/avatar/avatarPoser';
import { fitSkeleton, type BoneDeltas } from '../../../../playkit/avatar/skeletonFit';
import { AvatarDresser } from '../../../../playkit/avatar/wardrobe/dress';
import { applySkinTexture } from '../../../../playkit/avatar/skinMaterial';
import { applyEyeLook } from '../../../../playkit/avatar/eyeMaterial';
import { FaceDriver } from '../../../../playkit/avatar/faceDriver';
import { refineHead } from '../../../../playkit/avatar/headRefine';
import { LOOK_BY_ID } from '../../../../playkit/avatar/wardrobe/catalog';

const BODY_URL = '/games/apex/avatar/body.glb';
const CONFIG_URL = '/games/apex/avatar/player.json';
const KIT_URL = '/games/apex/avatar/kit.json';

export interface PlayerAvatar {
  root: THREE.Group;
  config: AvatarConfig;
  poser: ContractPoser;
  /** ask the face for an expression (channel → 0…1); it eases there through the face rig's rules */
  setFace: (weights: Record<string, number>) => void;
  /** the face rig's driver: gaze target, performances */
  face: FaceDriver;
  walk: (w: WalkState) => void;
  sit: (t: SeatTargets) => void;
  /** its wardrobe: the clothes, the hair and their simulations (null if it could not be dressed) */
  dresser: AvatarDresser | null;
  /** settles once the skin's picture is on the body (its material and face attributes are then final) */
  skinReady: Promise<void>;
  /** the face's life (blinks, eyes) and the hair and cloth; call once a frame, after posing */
  tick: (dt: number) => void;
}

let template: Promise<{ scene: THREE.Group; config: AvatarConfig; bones: BoneDeltas | null } | null> | null = null;

async function loadConfig(): Promise<AvatarConfig> {
  try {
    const local = typeof localStorage !== 'undefined' ? localStorage.getItem(AVATAR_STORAGE_KEY) : null;
    if (local) return normaliseAvatar(JSON.parse(local));
  } catch { /* fall through */ }
  try {
    const r = await fetch(CONFIG_URL, { cache: 'no-store' });
    if (r.ok) return normaliseAvatar(await r.json());
  } catch { /* fall through */ }
  return DEFAULT_AVATAR;
}

const isEye = (o: THREE.Object3D): boolean => /^Eye/.test(o.name) || /^Eye/.test(o.parent?.name ?? '');
function skinFor(config: AvatarConfig): THREE.MeshPhysicalMaterial {
  const skin = new THREE.MeshPhysicalMaterial({ color: config.skin, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.6, specularIntensity: 0.45 });
  skin.sheenColor.set(config.skin).offsetHSL(0, 0.1, 0.12);
  return skin;
}

function loadTemplate() {
  template ??= (async () => {
    const [config, gltf, kit] = await Promise.all([loadConfig(), new GLTFLoader().loadAsync(BODY_URL),
      fetch(KIT_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    const skin = skinFor(config);
    const eyes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      if (isEye(m)) {
        eyes.push(m);
      } else m.material = skin;
      if (m.morphTargetInfluences) m.morphTargetInfluences.fill(0);
    });
    gltf.scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && (m.geometry.getAttribute('_region') || m.geometry.getAttribute('_REGION'))) refineHead(m, 1); });   // the head one detail level up
    applyEyeLook(eyes, { iris: config.iris, sclera: config.faceLook ? LOOK_BY_ID.get(config.faceLook)?.head?.sclera : null });
    return { scene: gltf.scene as THREE.Group, config, bones: (kit?.bones ?? null) as BoneDeltas | null };
  })().catch((e) => { console.warn('[avatar] could not load the player avatar:', e); return null; });
  return template;
}

/** A fresh, independently posable copy of the player's avatar (null if the body can't be loaded). */
export async function createPlayerAvatar(): Promise<PlayerAvatar | null> {
  const t = await loadTemplate();
  if (!t) return null;
  return build(t.scene, t.config, t.bones, false);
}

/**
 * Any character on the same body kit, from its own AvatarConfig (a cast member, an NPC: the broadcast intro's anchor).
 * It gets its own skin and eye materials, so it never changes how the player's avatar looks.
 */
export async function createAvatarFrom(config: AvatarConfig): Promise<PlayerAvatar | null> {
  const t = await loadTemplate();
  if (!t) return null;
  return build(t.scene, config, t.bones, true);
}

function build(template: THREE.Group, config: AvatarConfig, bones: BoneDeltas | null, own: boolean): PlayerAvatar {
  const scene = cloneSkinned(template) as THREE.Group;
  const meshes: THREE.Mesh[] = [];
  const skin = own ? skinFor(config) : null;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (own && m.isMesh) m.material = isEye(m) ? new THREE.MeshPhysicalMaterial() : skin!;   // not the template's: applySkinTexture / applyEyeLook write into them
    if (m.isMesh && m.morphTargetDictionary) {
      m.morphTargetInfluences = new Array(Object.keys(m.morphTargetDictionary).length).fill(0);
      meshes.push(m);
    }
  });
  const look = config.faceLook ? LOOK_BY_ID.get(config.faceLook) : undefined;
  applyBodyShape(meshes, config.sliders, config.sculpt);
  // the skeleton follows BOTH body sliders and body sculpt morphs, then the outfit is built for this exact body
  fitSkeleton(scene, config.sliders, bones, config.sculpt);
  let dresser: AvatarDresser | null = null;
  let skinReady: Promise<void> = Promise.resolve();
  try {
    dresser = new AvatarDresser(scene);
    dresser.setLikeness(config.faceShape ?? look?.likeness);
    dresser.hairShape = look?.hairShape ?? null;
    const activeHead = config.head ?? look?.head ?? null;
    dresser.paintedHair = (look?.head && look.head.paintedScalp !== false) ? look.outfit.hair : null;
    dresser.apply(config.outfit, config.skin, config.sliders, config.sculpt);
    if (dresser.map) skinReady = applySkinTexture(dresser.map, config.sliders, config.skin, undefined, look?.faceTint, activeHead).then(() => undefined, (e) => console.warn('[avatar] skin texture:', e));
    for (const m of dresser.morphMeshes()) if (!meshes.includes(m)) meshes.push(m);
    // Apply body sliders & sculpt morphs to freshly built garments, folded lapels, and piping too
    applyBodyShape(meshes, config.sliders, config.sculpt);
  } catch (e) { console.warn('[avatar] could not dress the avatar:', e); }
  // a photo-placed eyeball is worn at a real eye's size: the eye picture is laid on again to match (and an own copy gets its first one)
  { const eyes: THREE.Mesh[] = []; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && isEye(o)) eyes.push(o as THREE.Mesh); });
    applyEyeLook(eyes, { iris: config.iris, sclera: config.head?.sclera ?? look?.head?.sclera }); }
  const root = new THREE.Group();
  root.name = own ? `avatar:${config.name}` : 'playerAvatar';
  root.add(scene);
  const poser = new ContractPoser(scene);
  poser.setBodyPosture(config.sliders, config.sculpt);
  const face = new FaceDriver(scene, () => meshes);
  const setFace = (w: Record<string, number>) => { face.expression = w; };
  return {
    root, config, poser, setFace, face, dresser, skinReady,
    walk: (w) => poser.walk(w),
    sit: (s) => { const p = new THREE.Vector3(); poser.sit(s, p); scene.position.copy(p); },
    tick: (dt) => {
      face.update(dt);                         // blinks, eyes, the asked expression (after the pose)
      dresser?.update(dt);                     // spring-bone hair, cloth skirts (after the pose)
    },
  };
}

// ── the driver ────────────────────────────────────────────────────────────────────────────────────────────────────
// Seat geometry of scancar.ts buildDriver (driver group frame: +X = the car's left, +Z forward): pelvis on the seat,
// hands at ten and two, feet on the pedals. The body's bones stay at the neutral kit body while the blend shapes
// reshape the mesh, so the pelvis target sits a little low to keep a taller character's head under the roof.
const SEAT: SeatTargets = {
  pelvis: new THREE.Vector3(0.4, 0.53, -0.22),
  handL: new THREE.Vector3(0.4 + 0.15, 0.9, 0.3),
  handR: new THREE.Vector3(0.4 - 0.15, 0.9, 0.3),
  footL: new THREE.Vector3(0.5, 0.3, 0.46),
  footR: new THREE.Vector3(0.3, 0.3, 0.46),
  recline: 0.3,
};
const WHEEL_R = 0.175;                                  // carKit cockpit rim radius
const _g = new THREE.Vector3();

interface Seated { av: PlayerAvatar; sx: number }
const seated = new WeakMap<THREE.Object3D, Seated>();

function seat(driverGroup: THREE.Object3D): Seated | null {
  const ud = driverGroup.userData as { avatar?: 'loading' | 'seated' | 'failed' };
  if (ud.avatar === 'seated') return seated.get(driverGroup) ?? null;
  if (ud.avatar) return null;
  ud.avatar = 'loading';
  void createPlayerAvatar().then((av) => {
    if (!av) { ud.avatar = 'failed'; return; }
    for (const c of [...driverGroup.children]) c.visible = false;     // the stand-in figure
    // the lean cabin is squashed narrower on narrow cars: undo that on the avatar, and squash only the seat offsets
    const ws = new THREE.Vector3(); driverGroup.getWorldScale(ws);
    const sx = ws.y > 0 ? ws.x / ws.y : 1;
    av.root.scale.x = 1 / sx;
    av.setFace({ mouthPressLeft: 0.25, mouthPressRight: 0.25, browDownLeft: 0.15, browDownRight: 0.15 });  // race face
    driverGroup.add(av.root);
    // three's renderer depth-sorts by the geometry's bounding sphere and computes it on first draw by walking every morph target: 1.2 s for the
    // body alone in the countdown, 1.43 s with suit, gloves and lashes (2026-12-21). The driver is always in view in the player's car and sorting
    // only needs a centre, so morphing meshes get a fixed person-sized sphere (local space, feet at the origin) and no culling.
    av.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      if (m.geometry.boundingSphere === null && m.geometry.morphAttributes.position) m.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.1);
    });
    seated.set(driverGroup, { av, sx });
    ud.avatar = 'seated';
    pose(driverGroup, seated.get(driverGroup)!, null, false);
  });
  return null;
}

function pose(driverGroup: THREE.Object3D, st: Seated, wheel: THREE.Object3D | null | undefined, firstPerson: boolean): void {
  const fittedSeat = fitSeatTargets(SEAT, st.av.config.sliders, st.av.config.sculpt);
  const sq = (p: THREE.Vector3) => new THREE.Vector3(fittedSeat.pelvis.x + (p.x - fittedSeat.pelvis.x) * st.sx, p.y, p.z);
  let handL = fittedSeat.handL, handR = fittedSeat.handR, gripL: THREE.Vector3 | undefined, gripR: THREE.Vector3 | undefined;
  if (wheel) {
    // grip the real rim at ten and two (it turns with the wheel); the wrist sits a hand's length back toward the driver
    wheel.updateWorldMatrix(true, false);
    driverGroup.updateWorldMatrix(true, false);
    const rim = (side: number) => driverGroup.worldToLocal(wheel.localToWorld(_g.set(side * WHEEL_R * 0.866, WHEEL_R * 0.5, 0))).clone();
    gripL = rim(1); gripR = rim(-1);
    handL = gripL.clone().add(new THREE.Vector3(0.02, -0.03, -0.075));
    handR = gripR.clone().add(new THREE.Vector3(-0.02, -0.03, -0.075));
  }
  st.av.sit({ ...fittedSeat, handL: sq(handL), handR: sq(handR), footL: sq(fittedSeat.footL), footR: sq(fittedSeat.footR),
    gripL: gripL && sq(gripL), gripR: gripR && sq(gripR) });
  // first person: fold the head away so the camera (at the driver's eyes) sees arms, hands and legs, not the inside of a skull
  // (the neck folds too, so the stub sinks to the shoulders, under the camera)
  for (const name of ['neck', 'head']) st.av.poser.bones.get(name)?.scale.setScalar(firstPerson ? 0.001 : 1);
}

/**
 * Put the player's avatar in a car's driver group (scancar's 'driver'), in place of the helmeted stand-in, and pose it
 * every frame: hands on the cockpit's wheel when one is given, head folded away in the first-person Driver view.
 * Returns whether the driver group should be shown (always, once the avatar sits there; the stand-in only outside the
 * Driver view).
 */
export function updatePlayerDriver(driverGroup: THREE.Object3D, firstPerson: boolean, wheel?: THREE.Object3D | null, dt = 1 / 60): boolean {
  const st = seat(driverGroup);
  if (!st) return !firstPerson;
  pose(driverGroup, st, wheel, firstPerson);
  st.av.tick(dt);
  return true;
}

/** Seat the avatar without per-frame posing (one-off scenes). */
export function seatPlayerAvatar(driverGroup: THREE.Object3D): void { seat(driverGroup); }

const raceFace = { mouthPressLeft: 0.25, mouthPressRight: 0.25, browDownLeft: 0.15, browDownRight: 0.15 };
const gridGrin = { mouthSmileLeft: 0.92, mouthSmileRight: 0.73, cheekSquintLeft: 0.38,
  cheekSquintRight: 0.30, jawOpen: 0.09, browOuterUpLeft: 0.18 };
const faceRight = new THREE.Vector3();
export function gridDriverFace(group: THREE.Object3D, grin: boolean, out: THREE.Vector3): boolean {
  const st = seated.get(group);
  if (!st) return false;
  if (grin) st.av.setFace(gridGrin);
  else if (st.av.face.expression === gridGrin) st.av.setFace(raceFace);
  if (!grin) return false;
  const bones = st.av.poser.bones, left = bones.get('leftEye'), right = bones.get('rightEye');
  if (left && right) {
    left.getWorldPosition(out).lerp(right.getWorldPosition(faceRight), 0.5);
    out.y -= 0.042;
    return true;
  }
  const head = bones.get('head');
  if (!head) return false;
  head.localToWorld(out.set(0, 0.05, 0.076));
  return true;
}
