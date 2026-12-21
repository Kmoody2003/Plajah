// Real motion capture for the fights. Each strike is cut out of a CMU take (scripts/eraclash3d/fetchMocap.mjs) at
// the moment its hand or foot moves fastest, with its wind-up before and follow-through after, then retargeted
// onto the warrior's own skeleton (in place: the forward travel is replaced by the game's lunge).
// Data from mocap.cs.cmu.edu (funded by NSF EIA-0196217).
//
// Each fighter's set follows their Combat Atlas art (data/combatAtlasData.ts):
//   Haru, kenjutsu → kendo: katana cuts from the swordplay takes; karate's lunge punch and kicks for the empty hand.
//   Chen, Shaolin kung fu: fast boxing combinations, the karate kicks, and the Heian kata for his whirlwind.
//   Roland, Armizare (Fiore): the longsword cuts, heavier and slower; the knife-hand block for his guard.
//   Raiders: brawler's swings and the punch-and-kick takes.
import * as THREE from 'three/webgpu';
import { retarget, CMU_TO_CONTRACT } from './core/character';

export const MOCAP = '/games/era-clash/3d/assets/mocap/';
type Effector = 'rHand' | 'lHand' | 'rFoot' | 'lFoot';
export interface MoveDef {
  take: string;
  /** Which limbs to look for the blow on (the fastest of them wins). */
  eff: Effector[];
  /** Which blow in the take (0 = the fastest), after spacing peaks apart. */
  pick: number;
  /** Seconds kept before the blow lands (wind-up) and after it (follow-through). */
  pre: number; post: number;
  /** A one-camera capture of footwork that stays on the floor (sword cuts, stances): pin the lower foot to it (groundClip). */
  ground?: boolean;
  /** The second in the take where the blow lands, when the peak finder would pick the wrong moment (long takes);
   *  the cut is also turned to face ahead at that moment. */
  at?: number;
}
export interface CutMove { clip: THREE.AnimationClip; hitAt: number }

const fbxCache = new Map<string, Promise<THREE.Group>>();
/** A take from the CMU shelf (`13_17` → 13_17.fbx) or a Plajah camera capture (`captures/foo.bvh`, written by the
 *  Motion Capture room with the same CMU joint names, so everything below treats both alike). */
export function loadTake(id: string) {
  if (!fbxCache.has(id)) fbxCache.set(id, id.endsWith('.bvh')
    ? import('three/addons/loaders/BVHLoader.js').then(async ({ BVHLoader }) => {
      const res = await new BVHLoader().loadAsync(`${MOCAP}${id}`);
      const g = new THREE.Group(); g.add(res.skeleton.bones[0]); g.animations = [res.clip];
      return g;
    })
    : import('three/addons/loaders/FBXLoader.js').then(({ FBXLoader }) => new FBXLoader().loadAsync(`${MOCAP}${id}.fbx`) as unknown as Promise<THREE.Group>));
  return fbxCache.get(id)!;
}

/** One camera can't tell "he came closer" from "he rose": a solve that saw no foot planted lets the whole body drift up
 *  (Haru's cut floated 40 cm off the floor, hips at 1.24 m). For footwork that never leaves the floor, each frame's
 *  hips go down (or up) by however far its lower foot sits from the floor, the lowest 5% of the take, eased over
 *  ±3 keys so a foot's step isn't a jolt. The stance's depth and the swing are the performer's; only the drift goes. */
/** groundClip on the fighter's own skeleton (after retarget): his lower foot held to the clip's floor, measured in the
 *  world, the hips lowered along world-down whichever local axis the armature calls up. */
export function groundOnModel(model: THREE.Object3D, clip: THREE.AnimationClip): THREE.AnimationClip {
  const bone = (n: string) => { let b: THREE.Object3D | undefined; model.traverse((o) => { if (!b && (o as THREE.Bone).isBone && o.name.replace(/^mixamorig:?/, '').replace(/_\d+$/, '') === n) b = o; }); return b; };
  const hips = bone('Hips'), lf = bone('LeftFoot'), rf = bone('RightFoot');
  const pt = hips && clip.tracks.find((k) => k.name === `${hips.name}.position`) as THREE.VectorKeyframeTrack | undefined;
  if (!hips?.parent || !lf || !rf || !pt) return clip;
  const saved = new Map<THREE.Object3D, [THREE.Vector3, THREE.Quaternion]>();
  model.traverse((o) => { if ((o as THREE.Bone).isBone) saved.set(o, [o.position.clone(), o.quaternion.clone()]); });
  const w = new THREE.Vector3(), low: number[] = [];
  model.updateMatrixWorld(true);
  const stand = Math.min(lf.getWorldPosition(w).y, rf.getWorldPosition(w).y);   // his ankle over the floor, standing
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip); act.play();
  for (const t of pt.times) { mixer.setTime(t); model.updateMatrixWorld(true); low.push(Math.min(lf.getWorldPosition(w).y, rf.getWorldPosition(w).y)); }
  act.stop(); mixer.uncacheRoot(model);
  for (const [o, [p, q]] of saved) { o.position.copy(p); o.quaternion.copy(q); }
  model.updateMatrixWorld(true);
  // one world metre down, in the hips' parent space
  const o0 = hips.parent.worldToLocal(new THREE.Vector3()), down = hips.parent.worldToLocal(new THREE.Vector3(0, -1, 0)).sub(o0);
  // the floor is his own: the lower foot at his standing ankle height (the capture's hips may sit too high for his legs)
  const v = pt.values.slice();
  for (let i = 0; i < low.length; i++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(low.length - 1, i + 3); j++) { sum += low[j] - stand; n++; }
    const k = sum / n; v[i * 3] += down.x * k; v[i * 3 + 1] += down.y * k; v[i * 3 + 2] += down.z * k;
  }
  return new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.map((t) => (t === pt ? new THREE.VectorKeyframeTrack(pt.name, Array.from(pt.times), Array.from(v)) : t)));
}

export function groundClip(root: THREE.Object3D, clip: THREE.AnimationClip): THREE.AnimationClip {
  const pt = clip.tracks.find((k) => k.name === 'hip.position') as THREE.VectorKeyframeTrack | undefined;
  const lf = root.getObjectByName('lFoot'), rf = root.getObjectByName('rFoot');
  if (!pt || !lf || !rf) return clip;
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip);
  act.play();
  const w = new THREE.Vector3(), low: number[] = [];
  for (const t of pt.times) { mixer.setTime(t); root.updateMatrixWorld(true); low.push(Math.min(lf.getWorldPosition(w).y, rf.getWorldPosition(w).y)); }
  act.stop(); mixer.uncacheRoot(root);
  const floor = [...low].sort((a, b) => a - b)[Math.floor(low.length * 0.05)];
  const v = pt.values.slice();
  for (let i = 0; i < low.length; i++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(low.length - 1, i + 3); j++) { sum += low[j] - floor; n++; }
    v[i * 3 + 1] -= sum / n;
  }
  const tracks = clip.tracks.map((k) => (k === pt ? new THREE.VectorKeyframeTrack(pt.name, Array.from(pt.times), Array.from(v)) : k));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** A move the capture room already cut (frame range + the frame the blow lands). */
export interface CapturedMove { name: string; start: number; end: number; hit?: number; effector?: Effector; score?: number; level?: 'high' | 'mid' | 'low' }

/** A capture's hips can face anywhere (the performer turned during the kata); turn the whole move about the
 *  vertical so the hips face +Z (the rest facing, which the retargeter maps onto the warrior) at contact time `t`.
 *  The BVH root sits directly under the loader's group, so a world yaw on its rotation and position is exact. */
/** A one-camera solve lets the hips wander across the room: keep `keep` of their travel on the floor (from the first
 *  frame), so a cut steps in rather than slides; the height is left alone. */
function stayPut(clip: THREE.AnimationClip, keep: number): THREE.AnimationClip {
  const pt = clip.tracks.find((k) => /^hip\.position$|Hips\.position$/.test(k.name)) as THREE.VectorKeyframeTrack | undefined;
  if (!pt) return clip;
  const p = Array.from(pt.values), x0 = p[0], z0 = p[2];
  for (let k = 0; k < p.length; k += 3) { p[k] = x0 + (p[k] - x0) * keep * 0.5; p[k + 2] = z0 + (p[k + 2] - z0) * keep; }   // sideways halved again
  return new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.map((k) => (k === pt ? new THREE.VectorKeyframeTrack(k.name, Array.from(k.times), p) : k)));
}

function faceForwardAt(clip: THREE.AnimationClip, t: number): THREE.AnimationClip {
  const qt = clip.tracks.find((k) => k.name === 'hip.quaternion') as THREE.QuaternionKeyframeTrack | undefined;
  const pt = clip.tracks.find((k) => k.name === 'hip.position') as THREE.VectorKeyframeTrack | undefined;
  if (!qt) return clip;
  const i = Math.max(0, Math.min(qt.times.length - 1, Math.round(t * (qt.times.length - 1) / Math.max(1e-6, clip.duration))));
  const q = new THREE.Quaternion().fromArray(qt.values, i * 4);
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const fix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(f.x, f.z));
  const v = qt.values.slice();
  for (let k = 0; k < v.length; k += 4) fix.clone().multiply(new THREE.Quaternion().fromArray(v, k)).toArray(v, k);
  const tracks = clip.tracks.map((k) => (k === qt ? new THREE.QuaternionKeyframeTrack(k.name, Array.from(k.times), Array.from(v)) : k));
  if (pt) {
    const p = pt.values.slice(), c = new THREE.Vector3().fromArray(p, i * 3);
    for (let k = 0; k < p.length; k += 3) {
      const x = new THREE.Vector3().fromArray(p, k), y = x.y;
      x.sub(c).setY(0).applyQuaternion(fix).add(c); x.y = y; x.toArray(p, k);
    }
    tracks[tracks.indexOf(pt)] = new THREE.VectorKeyframeTrack(pt.name, Array.from(pt.times), Array.from(p));
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** A held guard: one moment of a capture as local bone rotations on `model` (by bone name), plus the hips' local position. */
export interface GuardPose { q: Record<string, [number, number, number, number]>; hip: [number, number, number] | null }
/** The guard at `sec` of a capture (captures/<name>.bvh): a second around it is floor-pinned (groundClip), turned to
 *  face +Z at that moment, retargeted onto `model` like the strikes, and sampled there. */
export async function guardPose(model: THREE.Object3D, take: string, sec: number): Promise<GuardPose> {
  const fbx = await loadTake(take);
  const src = fbx.animations[0];
  const t0 = src.tracks[0].times, fps = Math.round(1 / Math.max(1e-4, t0[1] - t0[0]));   // the Seki takes are 24 fps
  const a = Math.max(0, Math.round((sec - 0.5) * fps)), b = Math.min(Math.floor(src.duration * fps), Math.round((sec + 0.5) * fps));
  const at = sec - a / fps;
  let sub = THREE.AnimationUtils.subclip(src, 'guard_src', a, b, fps);
  sub = faceForwardAt(groundClip(fbx, sub), at);
  const clip = retarget(model, fbx, sub, 'guard', CMU_TO_CONTRACT, fps);
  const out: GuardPose = { q: {}, hip: null };
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.'), bone = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const v = tr.createInterpolant().evaluate(Math.min(at, clip.duration));
    if (prop === 'quaternion') out.q[bone] = [v[0], v[1], v[2], v[3]];
    else if (prop === 'position') out.hip = [v[0], v[1], v[2]];
  }
  return out;
}

/** Haru's slots filled from a camera capture: its clearest hand strikes become punch_0…, its kicks kick_0…. */
export async function captureMoves(model: THREE.Object3D, name: string): Promise<Map<string, CutMove>> {
  const meta = await fetch(`${MOCAP}captures/${name}.json`).then((r) => { if (!r.ok) throw new Error(`no capture ${name}`); return r.json() as Promise<{ fps: number; moves: CapturedMove[] }>; });
  const fbx = await loadTake(`captures/${name}.bvh`);
  const src = fbx.animations[0];
  const fps = meta.fps || 30;
  const out = new Map<string, CutMove>();
  const n = { punch: 0, kick: 0 };
  // Clearest blows first (a kata's blocks also straighten the arm; they score lower than its punches).
  // Punch slots take chest-height blows first (high/low hand blows are mostly a kata's blocks).
  const mid = (m: CapturedMove) => (m.level === 'high' || m.level === 'low' ? 0 : 1);
  const ranked = [...meta.moves].sort((a, b) => mid(b) - mid(a) || (b.score ?? 0) - (a.score ?? 0));
  for (const m of ranked) {
    const kind = m.effector?.endsWith('Foot') ? 'kick' : 'punch';
    const slot = `${kind}_${n[kind]}`;
    if (n[kind] >= (kind === 'kick' ? 3 : 4)) continue;
    n[kind]++;
    const sub = faceForwardAt(THREE.AnimationUtils.subclip(src, `${slot}_src`, m.start, m.end, fps), ((m.hit ?? (m.start + m.end) / 2) - m.start) / fps);
    out.set(slot, { clip: retarget(model, fbx, sub, slot, CMU_TO_CONTRACT), hitAt: ((m.hit ?? (m.start + m.end) / 2) - m.start) / Math.max(1, m.end - m.start) });
  }
  return out;
}

/** Blows in a take, best first: frames where a limb reaches full extension *in front of the body* (punches,
 *  cuts, kicks), not merely where it moves fastest: in sparring takes the fastest hand is often a slip or a
 *  step. Each candidate is scored by extension (limb length fraction) × forwardness × the speed it arrived with,
 *  all measured relative to the hips so footwork doesn't count. */
export function peaks(root: THREE.Object3D, clip: THREE.AnimationClip, eff: Effector[], fps = 30, gap = 18) {
  const g = (n: string) => root.getObjectByName(n) as THREE.Object3D | undefined;
  const chain: Record<Effector, [string, string, string]> = { rHand: ['rShldr', 'rForeArm', 'rHand'], lHand: ['lShldr', 'lForeArm', 'lHand'], rFoot: ['rThigh', 'rShin', 'rFoot'], lFoot: ['lThigh', 'lShin', 'lFoot'] };
  const limbs = eff.map((e) => ({ e, j: chain[e].map(g) })).filter((l) => l.j.every(Boolean)) as { e: Effector; j: THREE.Object3D[] }[];
  const hip = g('hip'), lT = g('lThigh'), rT = g('rThigh'), chest = g('chest') ?? g('abdomen');
  if (!limbs.length || !hip || !lT || !rT || !chest) return [];
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const n = Math.floor(clip.duration * fps);
  // per frame, per limb: extension fraction, forward reach (limb root → end along the body's facing), end pos rel. hips
  const ext: number[][] = [], fwd: number[][] = [], rel: THREE.Vector3[][] = [], lift: number[][] = [];
  const len = limbs.map(() => 0);
  for (let f = 0; f <= n; f++) {
    mixer.setTime(f / fps); root.updateMatrixWorld(true);
    const hp = W(hip), face = W(lT).sub(W(rT)).setY(0).normalize().cross(new THREE.Vector3(0, 1, 0)).normalize();
    ext.push([]); fwd.push([]); rel.push([]); lift.push([]);
    limbs.forEach((l, i) => {
      const [a, m, e] = l.j.map(W);
      const L = a.distanceTo(m) + m.distanceTo(e);
      len[i] = Math.max(len[i], L);
      ext[f].push(a.distanceTo(e) / L);
      fwd[f].push(e.clone().sub(l.e.endsWith('Hand') ? W(chest) : a).setY(0).dot(face) / L);
      rel[f].push(e.clone().sub(hp));
      lift[f].push((e.y - hp.y) / L);
    });
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  const cands: { f: number; v: number }[] = [];
  for (let f = 3; f < n - 3; f++) limbs.forEach((l, i) => {
    const e = ext[f][i];
    if (!(e >= ext[f - 1][i] && e >= ext[f + 1][i])) return;          // a local maximum of extension
    const hand = l.e.endsWith('Hand');
    if (e < (hand ? 0.86 : 0.8)) return;                                 // arm / leg nearly straight
    const side = Math.abs(rel[f][i].clone().setY(0).cross(new THREE.Vector3(0, 1, 0)).length()) / len[i];
    if (fwd[f][i] < (hand ? 0.45 : 0.25) && !(!hand && side > 0.6)) return;   // out in front; kicks may go to the side (yoko-geri)
    if (!hand && lift[f][i] < -0.55) return;                             // a kick: the foot well off the floor
    const speed = rel[f][i].distanceTo(rel[f - 3][i]) / len[i];          // how fast it arrived, relative to the hips
    cands.push({ f, v: e * (0.5 + fwd[f][i]) * speed * (hand ? 1 : 1 + Math.max(0, lift[f][i] + 0.55)) });
  });
  cands.sort((a, b) => b.v - a.v);
  const out: typeof cands = [];
  for (const c of cands) {
    if (c.f < 14 || c.f > n - 16) continue;
    if (out.some((q) => Math.abs(q.f - c.f) < gap)) continue;
    out.push(c);
  }
  return out;
}

/** Cut one move out of its take and retarget it onto `model` (a contract-skeleton warrior). */
export async function cutMove(model: THREE.Object3D, name: string, d: MoveDef): Promise<CutMove | null> {
  const fbx = await loadTake(d.take);
  const src = fbx.animations[0]; if (!src) return null;
  const fps = 30;
  const pk = d.at !== undefined ? { f: Math.round(d.at * fps) } : peaks(fbx, src, d.eff, fps)[d.pick];
  if (!pk) return null;
  const a = Math.max(0, pk.f - Math.round(d.pre * fps)), b = Math.min(Math.floor(src.duration * fps), pk.f + Math.round(d.post * fps));
  let sub = THREE.AnimationUtils.subclip(src, `${name}_src`, a, b, fps);
  if (d.ground) sub = groundClip(fbx, sub);
  if (d.at !== undefined) sub = stayPut(faceForwardAt(sub, (pk.f - a) / fps), 0.35);
  let clip = retarget(model, fbx, sub, name, CMU_TO_CONTRACT);
  if (d.ground) clip = groundOnModel(model, clip);   // the capture's legs fold differently on his: once more on his own
  return { clip, hitAt: (pk.f - a) / Math.max(1, b - a) };
}

const H: Effector[] = ['rHand', 'lHand'], RH: Effector[] = ['rHand'], F: Effector[] = ['rFoot', 'lFoot'], RF: Effector[] = ['rFoot'];
/** The hero's strings (keys match main.ts STRINGS slots). */
export const HARU_MOVES: Record<string, MoveDef> = {
  // empty hand: oi-zuki lunge punch and the boxing jab/cross
  punch_0: { take: '13_17', eff: H, pick: 0, pre: 0.3, post: 0.32 },
  punch_1: { take: '13_17', eff: H, pick: 1, pre: 0.3, post: 0.32 },
  punch_2: { take: '135_09', eff: H, pick: 0, pre: 0.4, post: 0.36 },
  punch_3: { take: '13_18', eff: H, pick: 0, pre: 0.32, post: 0.4 },
  // karate kicks: front kick, mawashi-geri, yoko-geri
  kick_0: { take: '135_04', eff: RF, pick: 0, pre: 0.42, post: 0.46 },
  kick_1: { take: '135_07', eff: F, pick: 0, pre: 0.46, post: 0.5 },
  kick_2: { take: '135_11', eff: F, pick: 0, pre: 0.5, post: 0.55 },
  // katana: three cuts from the swordplay takes
  // the first two katana blows: iaidō cuts from a kendō/iaidō lesson (MONONOFU TV vol. 13), captured from one camera
  // in the Motion Capture room: a straight shōmen cut from both hands overhead, and a kesa cut down from the right
  // shoulder; floor-pinned, the hilt held two-handed (hiltGrip.ts), each starting from the guard he holds
  blade_0: { take: 'captures/mononofu_249.bvh', eff: RH, pick: 0, at: 3.72, pre: 0.65, post: 0.3, ground: true },
  blade_1: { take: 'captures/mononofu_654.bvh', eff: RH, pick: 0, at: 10.97, pre: 0.55, post: 0.3, ground: true },
  // the finisher: an armoured swordsman's stepping cut into a deep lunge (Katchū battō-jutsu, Kobudō demonstration,
  // captured from one camera in the Motion Capture room; the floor pinned by groundClip, the hilt held two-handed)
  blade_2: { take: 'captures/katchu_115.bvh', eff: RH, pick: 0, pre: 0.7, post: 0.8, ground: true },
};

/** Up to `n` real blows from a take (hands, then feet), as source subclips: what the mob AI plays as its attacks. */
export function strikeCutsByExtension(root: THREE.Object3D, clip: THREE.AnimationClip, n = 3): THREE.AnimationClip[] {
  const fps = 30;
  const hands = peaks(root, clip, ['rHand', 'lHand'], fps), feet = peaks(root, clip, ['rFoot', 'lFoot'], fps);
  const picks = [...hands.slice(0, n), ...feet.slice(0, 1)].slice(0, n);
  return picks.map((p, i) => THREE.AnimationUtils.subclip(clip, `strike_${i}`, Math.max(0, p.f - 11), p.f + 12, fps));
}

// ── Parkour: climb, hang, pull-up, leap and vault, found in the CMU parkour takes by what the body does ──────────
// (the strike finder above looks for a straight limb; these look for the hips rising, the hands held overhead
// while the hips stay still, both feet off the floor). Root motion is taken out: traverse.ts moves the body.
type ParkourFind = 'rise' | 'hang' | 'air';
export const PARKOUR_MOVES: Record<string, { take: string; find: ParkourFind; len: number }> = {
  climb: { take: '01_02', find: 'rise', len: 1.1 },
  pullup: { take: '01_12', find: 'rise', len: 1.3 },
  hang: { take: '01_03', find: 'hang', len: 1.0 },
  leap: { take: '141_04', find: 'air', len: 0.8 },
  vault: { take: '141_07', find: 'rise', len: 0.9 },
};
/** The best `len`-second window of a take for `find`, as [startFrame, endFrame]. */
export function parkourWindow(root: THREE.Object3D, clip: THREE.AnimationClip, find: ParkourFind, len: number, fps = 30): [number, number] | null {
  const g = (n: string) => root.getObjectByName(n) as THREE.Object3D | undefined;
  const hip = g('hip'), head = g('head') ?? g('neck'), lh = g('lHand'), rh = g('rHand'), lf = g('lFoot'), rf = g('rFoot');
  if (!hip || !head || !lh || !rh || !lf || !rf) return null;
  const W = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clip).play();
  const n = Math.floor(clip.duration * fps), L = Math.max(4, Math.round(len * fps));
  if (n <= L + 2) { mixer.uncacheRoot(root); return [0, n]; }
  const hy: number[] = [], hands: number[] = [], feet: number[] = [];
  let floor = Infinity;
  for (let f = 0; f <= n; f++) {
    mixer.setTime(f / fps); root.updateMatrixWorld(true);
    const hp = W(hip), hd = W(head), a = W(lh), b = W(rh), c = W(lf), d = W(rf);
    hy.push(hp.y); hands.push(Math.min(a.y, b.y) - hd.y); feet.push(Math.min(c.y, d.y));
    floor = Math.min(floor, c.y, d.y);
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root);
  const scale = Math.max(1e-3, Math.max(...hy) - floor);   // the take's units (CMU FBX: cm or inches)
  let best = -Infinity, at = 0;
  for (let s = 0; s + L <= n; s++) {
    let v = 0;
    if (find === 'rise') v = (hy[s + L] - hy[s]) / scale;
    else if (find === 'hang') {
      let up = 0, still = 0;
      for (let f = s; f < s + L; f++) { up += Math.min(hands[f], scale * 0.4); if (f > s) still += Math.abs(hy[f] - hy[f - 1]); }
      v = up / L / scale - still / scale * 2;
    } else {
      let air = 0;
      for (let f = s; f < s + L; f++) air += Math.min(feet[f] - floor, scale * 0.5);
      v = air / L / scale;
    }
    if (v > best) { best = v; at = s; }
  }
  return [at, at + L];
}
/** Cut a parkour move and retarget it onto `model`; the hips' rise and travel are taken out (in place). */
export async function cutParkour(model: THREE.Object3D, name: string): Promise<THREE.AnimationClip | null> {
  const d = PARKOUR_MOVES[name]; if (!d) return null;
  const fbx = await loadTake(d.take);
  const src = fbx.animations[0]; if (!src) return null;
  const w = parkourWindow(fbx, src, d.find, d.len); if (!w) return null;
  const sub = THREE.AnimationUtils.subclip(src, `${name}_src`, w[0], w[1], 30);
  const clip = retarget(model, fbx, sub, name, CMU_TO_CONTRACT);
  // in place: the hips keep their first frame's height (the body's climb is traverse.ts's to make)
  for (const t of clip.tracks) {
    if (!(t instanceof THREE.VectorKeyframeTrack) || !t.name.endsWith('.position')) continue;
    const v = t.values, y0 = v[1];
    for (let k = 0; k < v.length; k += 3) v[k + 1] = y0 + (v[k + 1] - y0) * 0.15;
  }
  return clip;
}
