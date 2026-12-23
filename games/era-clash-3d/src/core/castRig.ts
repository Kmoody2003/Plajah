// The Era Clash cast, built on the Plajah avatar rig from Kenne's Flow sheets (scripts/avatar/.shotEra.tmp.ts, scored by
// scripts/eraclash3d/forgeFidelity.ts), skinned under the contract's (Mixamo) names as <name>-rig.glb, carrying the
// designer rig's face, soft tissue, muscles and cloth wind (below). The default; ?cast=old brings back the old contract
// models. Roland and Chen are the Flow designs (knight-rig, monk-rig). Sayo has her own ?sayo=rig, Haru keeps samurai_v3.
import * as THREE from 'three/webgpu';
import { loadGLB, retarget, CMU_TO_CONTRACT, type RigSpec } from './character';

export const CAST_RIG = new URLSearchParams(globalThis.location?.search ?? '').get('cast') !== 'old';
const CHARS = '/games/era-clash/3d/assets/characters/';
/** Old contract model → its rig build, where one model stands for one person. */
export const RIG_CAST: Record<string, string> = {
  knight: 'knight-rig', roland: 'knight-rig', monk: 'monk-rig', chen: 'monk-rig', chieftain: 'chieftain-rig',
  raider: 'raider-rig', fisherman: 'fisherman-rig', carpenter: 'tf-carpenter-rig', peasant: 'tf-woman-rig',
};
/** The quest people by role (the old figures stood in for several): rig build and the old model it borrows clips from. */
export const ROLE: Record<string, { rig: string; from: string }> = {
  magistrate: { rig: 'magistrate-rig', from: 'carpenter' },
  abbot: { rig: 'tf-acolyte-rig', from: 'monk' },
  broker: { rig: 'fisherman-rig', from: 'fisherman' },
  labourer: { rig: 'tf-labourer-rig', from: 'fisherman' },
  townswoman: { rig: 'tf-woman-rig', from: 'peasant' },
  child: { rig: 'tf-boy-rig', from: 'peasant' },
  watchman: { rig: 'tf-ashigaru-rig', from: 'carpenter' },
};
/** Named foes in their own rig model (the rig cast) (campaign spawnFoe). */
export const NAMED: Record<string, string> = {
  'The Southern Captain': `${CHARS}captain-rig.glb`,
};
/** The town crowd's figures in the rig cast (model, height in metres, clip lender). */
export const CROWD: { url: string; h: number; from: string }[] = [
  { url: `${CHARS}fisherman-rig.glb`, h: 1.62, from: `${CHARS}fisherman.glb` },
  { url: `${CHARS}tf-carpenter-rig.glb`, h: 1.58, from: `${CHARS}carpenter.glb` },
  { url: `${CHARS}tf-woman-rig.glb`, h: 1.5, from: `${CHARS}peasant.glb` },
  { url: `${CHARS}tf-labourer-rig.glb`, h: 1.65, from: `${CHARS}fisherman.glb` },
  { url: `${CHARS}tf-acolyte-rig.glb`, h: 1.68, from: `${CHARS}carpenter.glb` },
  { url: `${CHARS}tf-ashigaru-rig.glb`, h: 1.64, from: `${CHARS}carpenter.glb` },
];
/** The rig build's url in place of `url` in the rig cast, when one exists, else `url`. */
export function castUrl(url: string): string {
  if (!CAST_RIG) return url;
  const name = url.slice(url.lastIndexOf('/') + 1).replace(/\.glb$/, '');
  return RIG_CAST[name] ? `${CHARS}${RIG_CAST[name]}.glb` : url;
}
/** A quest role's model url (the old figure's under ?cast=old). */
export function roleUrl(role: keyof typeof ROLE, old: string): string {
  return CAST_RIG ? `${CHARS}${ROLE[role].rig}.glb` : old;
}
const SAME: RigSpec = { ...CMU_TO_CONTRACT, map: Object.fromEntries(Object.keys(CMU_TO_CONTRACT.map).map((n) => [n, n])), srcLegs: CMU_TO_CONTRACT.dstLegs, leafFollowsParent: true };
/** A rig build carries no clips: borrow the old model's idle, joint for joint (as mobs.ts and opening.ts do). */
export async function borrowIdle(dst: THREE.Object3D, from: string): Promise<THREE.AnimationClip | undefined> {
  try {
    const lend = await loadGLB(from); const c = lend.animations.find((a) => a.name === 'idle');
    return c && retarget(dst, lend.scene, c, 'idle', SAME);
  } catch { return undefined; }
}
const lent = new Map<string, Promise<Awaited<ReturnType<typeof loadGLB>>>>();
/** loadGLB for the cast: in the rig cast a rig build comes back carrying every clip of the model it replaces, retargeted
 *  joint for joint, so callers that read `file.animations` work unchanged. `from` names the lender when `url` is a rig. */
export function loadCast(url: string, from?: string): ReturnType<typeof loadGLB> {
  const rig = from ? url : castUrl(url), lender = from ?? url;
  if (rig === lender) return loadGLB(url);
  const key = `${rig}|${lender}`;
  if (!lent.has(key)) lent.set(key, (async () => {
    const file = await loadGLB(rig);
    if (!file.animations.length) {
      try {
        const lend = await loadGLB(lender);
        for (const c of lend.animations) file.animations.push(retarget(file.scene, lend.scene, c, c.name, SAME));
      } catch (e) { console.warn('[eraclash3d] cast clips', rig, e); }
    }
    return file;
  })());
  return lent.get(key)!;
}

// ---- the designer rig, alive in the game (playkit/avatar/rigRuntime.ts) ---------------------------------------------
// A rig build carries the Character Designer's face (ARKit shapes), soft-tissue springs, pose-space muscles and garment
// wind (extras.plajahRig). tickCastRigs finds every such figure in the scene (a clone keeps its userData), gives it a
// runtime once, and runs them after the mixers: blinks and gaze, jiggle from the clips' own motion, muscles from the
// joints' bends, and the cloth in one world wind.
import { attachRigRuntime, type RigRuntime, type RigWindInstaller } from '../../../../playkit/avatar/rigRuntime';
import { asNodeMaterial } from '../../../../playkit/character/dqSkinning';
import { forgeRig, findForgeExtras, type ForgeRig } from '../../../../playkit/character/forgeRig';
import { attribute, uniform, positionLocal, normalLocal, sin, dot, clamp, max, float, time } from 'three/tsl';
import { wind as worldWind } from './wind';
import { settleRigShadows } from './mergeRig';

const windDir = uniform(new THREE.Vector3(1, 0.06, 0.3).normalize()), windSpeed = uniform(0), windGust = uniform(0);
/** the world's wind on the rig cast's cloth (m/s, 0…1 gusts) */
export function setCastWind(dir: THREE.Vector3, speedMs: number, gust: number) { windDir.value.copy(dir).normalize(); windSpeed.value = speedMs; windGust.value = gust; }
const nodeMats = new WeakMap<THREE.Material, THREE.Material>();
// ONE wind graph for every rig figure: three keys a built shader on its nodes' ids, so a graph made per material
// gave every spawned foe (each clones its materials) a full shader build of its own: a 5-man crew froze the game ~10 s
let windNode: ReturnType<typeof buildWindNode> | null = null;
function castWindNode() { return (windNode ??= buildWindNode()); }
function buildWindNode() {
  const sp = windSpeed, wNorm = clamp(sp.div(14), 0, 1.45), aF = attribute('aFlutter', 'float') as unknown as typeof wNorm;
  const phase = dot(positionLocal, windDir).mul(14).add(positionLocal.y.mul(9.5)).sub(time.mul(sp.mul(0.85).add(5)));
  const gust = sin(phase).add(sin(phase.mul(1.93).add(positionLocal.x.mul(16)).sub(time.mul(3.1))).mul(0.45)).mul(windGust.mul(0.75).add(0.55));
  const lee = max(0, dot(normalLocal, windDir));
  const on = (clamp(sp.sub(0.05).mul(1000), 0, 1) as unknown as typeof wNorm).mul(aF).mul(wNorm);
  const push = float(0.0038).add(max(0, gust.add(0.35)).mul(0.0062)).mul(on);
  const drift = windDir.mul(lee.mul(0.55).add(0.45).mul(0.0055).add(gust.mul(0.0042))).mul(on);
  return positionLocal.add(normalLocal.mul(push)).add(drift);
}
/** garmentWind.ts's flutter as TSL (WebGPU ignores onBeforeCompile): positionNode runs on the skinned position */
const tslWind: RigWindInstaller = (mesh) => {
  const conv = (m: THREE.Material) => {
    let n = nodeMats.get(m);
    if (!n) {
      const nm = asNodeMaterial(m as never) as unknown as THREE.MeshStandardNodeMaterial;
      nm.positionNode = castWindNode();
      n = nm; nodeMats.set(m, n);
    }
    return n;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(conv) : conv(mesh.material);
};
const live = new Map<THREE.Object3D, RigRuntime>();
const armour = new Map<THREE.Object3D, ForgeRig>();
let scanAt = 0;
const RIG_LIFE = 30;
/** once a frame, after the mixers: new rig figures get their runtime (a scan a second), gone ones are dropped */
export function tickCastRigs(scene: THREE.Object3D, dt: number, now = performance.now(), eye?: THREE.Vector3) {
  // the cloth moves in the world's own wind (core/wind.ts: the gusts the grass and trees sway in); 0.55 ≈ a sea breeze
  const wd = worldWind.dir.value as THREE.Vector2;
  setCastWind(new THREE.Vector3(wd.x, 0.06, wd.y), (worldWind.strength.value as number) * 14, worldWind.gust.value as number);
  if (now >= scanAt) {
    scanAt = now + 1000;
    scanCastRigs(scene);
  }
  // springs, muscles and blinks are centimetres at most: past RIG_LIFE metres from the eye (and on a hidden figure) they rest
  const near = (o: THREE.Object3D) => {
    if (!eye) return true;
    for (let a: THREE.Object3D | null = o; a; a = a.parent) if (!a.visible) return false;
    const e = o.matrixWorld.elements; return (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2 < RIG_LIFE * RIG_LIFE;
  };
  for (const [o, fr] of armour) if (near(o)) fr.update(dt);
  for (const [o, rt] of live) if (near(o)) rt.update(dt);
}
/** Give every rig figure under `root` its runtime now (and its wind material), e.g. before a shader warm-up. */
export function scanCastRigs(root: THREE.Object3D) {
  {
    root.traverse((o) => {
      if (!o.userData?.plajahRig || live.has(o)) return;
      settleRigShadows(o);
      const rt = attachRigRuntime(o, { wind: tslWind }); if (rt) live.set(o, rt);
      // the armour's sode and kusazuri on spring chains (extras.forge), unless a loader already runs this figure's Forge rig
      if (findForgeExtras(o) && !o.userData.forgeRigOwned) { const fr = forgeRig(o, { dqs: false }); if (fr) { armour.set(o, fr); o.userData.forgeRigOwned = true; Object.defineProperty(o.userData, 'forgeRig', { value: fr, enumerable: false, configurable: true }); } }
    });
    // gone ones: no longer under any scene
    for (const o of live.keys()) { let a: THREE.Object3D = o; while (a.parent) a = a.parent; if (!(a as THREE.Scene).isScene) { live.delete(o); armour.delete(o); } }
  }
}
/** the runtime of a rig figure (its face for expressions, softness, muscle strength), once tickCastRigs has seen it */
export function castRigOf(o: THREE.Object3D): RigRuntime | undefined {
  for (let a: THREE.Object3D | null = o; a; a = a.parent) { const r = live.get(a); if (r) return r; }
  let hit: RigRuntime | undefined; o.traverse((c) => { hit ??= live.get(c); }); return hit;
}
/** dev: the live rig figures and what they carry (console: (await import('/src/core/castRig.ts')).castRigStats()) */
export function castRigStats() {
  return [...live.entries()].map(([o, rt]) => {
    let shapes = 0, moving = 0;
    o.traverse((c) => { const m = c as THREE.Mesh; if (m.morphTargetInfluences) { shapes += m.morphTargetInfluences.length; moving += m.morphTargetInfluences.filter((w) => Math.abs(w) > 1e-4).length; } });
    return { name: o.name, face: !!rt.face, shapes, moving };
  });
}
