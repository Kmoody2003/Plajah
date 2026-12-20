/** DEVELOPMENT: the Character Designer's dressed avatar as a GLB the Forge scorer reads (forgeFidelity.ts). */
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
const SIDE = (s: string) => (s === 'left' ? 'Left' : 'Right');
const FING: Record<string, string> = { Thumb: 'Thumb', Index: 'Index', Middle: 'Middle', Ring: 'Ring', Little: 'Pinky' };
const SEG: Record<string, string> = { Metacarpal: '1', Proximal: '1', Intermediate: '2', Distal: '3' };
function mixamo(n: string): string {
  const fixed: Record<string, string> = { hips: 'Hips', spine: 'Spine', chest: 'Spine1', upperChest: 'Spine2', neck: 'Neck', head: 'Head', jaw: 'HeadJaw' };
  if (fixed[n]) return fixed[n];
  let m = n.match(/^(left|right)(Thumb|Index|Middle|Ring|Little)(Metacarpal|Proximal|Intermediate|Distal)$/);
  // the thumb has no intermediate: metacarpal, proximal, distal are Mixamo's Thumb1, 2, 3 (Proximal → '1' made two
  // Thumb1 bones, which glTF renamed Thumb1_1, leaving no Thumb2 for clips to key)
  if (m && m[2] === 'Thumb') return `${SIDE(m[1])}HandThumb${({ Metacarpal: '1', Proximal: '2', Distal: '3' } as Record<string, string>)[m[3]]}`;
  if (m) return `${SIDE(m[1])}Hand${FING[m[2]]}${SEG[m[3]]}${m[3] === 'Metacarpal' ? 'm' : ''}`;
  m = n.match(/^(left|right)(Shoulder|UpperArm|LowerArm|Hand|UpperLeg|LowerLeg|Foot|Toes|Eye)(Twist\w*)?$/);
  if (m) {
    const part: Record<string, string> = { Shoulder: 'Shoulder', UpperArm: 'Arm', LowerArm: 'ForeArm', Hand: 'Hand', UpperLeg: 'UpLeg', LowerLeg: 'Leg', Foot: 'Foot', Toes: 'ToeBase', Eye: 'Eye' };
    return `${SIDE(m[1])}${part[m[2]]}${m[3] ? 'Twist' : ''}`;
  }
  return n;
}
function bake(mesh: THREE.Mesh) {
  const g = mesh.geometry, morphs = g.morphAttributes.position;
  if (!morphs?.length) return;
  const base = g.getAttribute('position') as THREE.BufferAttribute, out = new Float32Array(base.count * 3);
  for (let i = 0; i < base.count; i++) { out[i * 3] = base.getX(i); out[i * 3 + 1] = base.getY(i); out[i * 3 + 2] = base.getZ(i); }
  const inf = mesh.morphTargetInfluences ?? [];
  morphs.forEach((m, k) => { const w = inf[k]; if (!w) return; for (let i = 0; i < base.count; i++) { out[i * 3] += m.getX(i) * w; out[i * 3 + 1] += m.getY(i) * w; out[i * 3 + 2] += m.getZ(i) * w; } });
  const ng = g.clone(); ng.morphAttributes = {}; ng.setAttribute('position', new THREE.BufferAttribute(out, 3));
  mesh.geometry = ng; mesh.morphTargetInfluences = undefined as any; mesh.morphTargetDictionary = undefined as any;
}
/** part names the scorer keys on (forgeFidelity partOf): the skirt column is its 'hakama', the obi 'obi', tabi 'tabi' */
function partMaterial(o: THREE.Mesh) {
  const name = `${o.name} ${(o.parent?.name ?? '')}`;
  const tag = /skirt:/.test(o.name) ? 'hakama' : /gear:obi|obi/.test(name) ? 'obi' : /garment:tabi/.test(o.name) ? 'tabi'
    : /hair|brow|lash/i.test(name) ? 'hairCards' : null;
  if (!tag) return;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  const renamed = mats.map((m) => { const c = (m as THREE.Material).clone(); c.name = tag; return c; });
  o.material = Array.isArray(o.material) ? renamed : renamed[0];
}
/** which scorer part a bone moves (forgeFidelity partOf's samurai parts) */
function partOfBone(n: string): 'head' | 'arms' | 'feet' | 'shins' | 'do' {
  if (/^(head|jaw|neck)|eye|hair|tail|pony|brow|lash/i.test(n) && !/neck/i.test(n)) return 'head';
  if (/^head|jaw|Eye/.test(n)) return 'head';
  if (/^Sode/.test(n)) return 'arms'; // the shoulder guards paint and shade with the arm armour, not the dō
  if (/(Shoulder)/.test(n)) return 'do';
  if (/(UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(n)) return 'arms';
  if (/(Foot|Toes)/.test(n)) return 'feet';
  if (/LowerLeg/.test(n)) return 'shins';
  return 'do';
}
/** The dressed avatar as it stands now (pose, shape, cloth), baked to static meshes in world space by three's own
 *  skinning, one mesh per scorer part: the GLB rig and three's bind conventions never have to agree. */
export async function exportAvatar(scene: THREE.Scene): Promise<string> {
  let body: THREE.Object3D | null = null;
  scene.traverse((o) => { if (!body && (o as THREE.SkinnedMesh).isSkinnedMesh) body = o; });
  if (!body) throw new Error('no skinned avatar in the scene');
  let root: THREE.Object3D = body;
  while (root.parent && root.parent !== scene) root = root.parent;
  const hs = (globalThis as unknown as { SAYO_HEAD?: number }).SAYO_HEAD ?? 1;
  // the rest pose first (the rig's bind pose, the head at its look size), in the avatar root's frame: every vertex carries
  // it (_BIND) with its joints and weights on the body skeleton (_JOINTS/_WEIGHTS), through the painter, so the painted
  // figure can be skinned again for the game (rebuildSkinned)
  const rest = restFrame(root, hs);

  if (hs !== 1) { let hb: THREE.Object3D | null = null; root.traverse((o) => { if (!hb && (o as THREE.Bone).isBone && /^head$/i.test(o.name)) hb = o; }); if (hb) (hb as THREE.Object3D).scale.setScalar(hs); else console.warn('no head bone'); }
  // trial: head carriage (SAYO_NECK degrees, + tips the head back) at the neck
  const nk = (globalThis as unknown as { SAYO_NECK?: number }).SAYO_NECK ?? 0;
  if (nk) root.traverse((o) => { if ((o as THREE.Bone).isBone && /^neck/i.test(o.name)) o.rotateX(-nk * Math.PI / 180 / 2); });
  root.updateMatrixWorld(true);
  const out = new THREE.Group(); out.name = 'sayo_rig';
  const v = new THREE.Vector3();
  const visible = (o: THREE.Object3D) => { for (let a: THREE.Object3D | null = o; a; a = a.parent) if (!a.visible) return false; return true; };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !visible(m)) return;
    const g = m.geometry, P = g.getAttribute('position'); if (!P) return;
    const sk = (m as THREE.SkinnedMesh).isSkinnedMesh ? m as THREE.SkinnedMesh : null;
    const pos = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight');
    const R = rest.of.get(m);
    const part = (i: number): string => {
      const tag = /skirt:/.test(m.name) ? 'hakama' : /obi/.test(m.name + (m.parent?.name ?? '')) ? 'obi' : /garment:tabi|shoe:|sole:/.test(m.name) ? 'tabi' : /^hair|brow|lash|tearline/i.test(m.name) ? 'head' : null;
      if (tag) return tag;
      if (!sk || !SI || !SW) return 'do';
      let bk = 0; for (let k = 1; k < 4; k++) if (SW.getComponent(i, k) > SW.getComponent(i, bk)) bk = k;
      const p = partOfBone(sk.skeleton.bones[SI.getComponent(i, bk)]?.name ?? '');
      return p === 'feet' ? 'tabi' : p === 'shins' ? 'kyahan' : p;
    };
    const idx = g.index ? Array.from(g.index.array as ArrayLike<number>) : Array.from({ length: P.count }, (_, i) => i);
    const byPart = new Map<string, number[]>();
    for (let t = 0; t < idx.length; t += 3) { const k = part(idx[t]); (byPart.get(k) ?? byPart.set(k, []).get(k)!).push(idx[t], idx[t + 1], idx[t + 2]); }
    for (const [k, tris] of byPart) {
      const ng = new THREE.BufferGeometry();
      ng.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      for (const a of ['uv', 'color'] as const) { const at = g.getAttribute(a); if (at) ng.setAttribute(a, at); }
      if (R) { ng.setAttribute('_BIND', new THREE.BufferAttribute(R.bind, 3)); ng.setAttribute('_JOINTS', new THREE.BufferAttribute(R.joints, 4)); ng.setAttribute('_WEIGHTS', new THREE.BufferAttribute(R.weights, 4)); }
      ng.setIndex(tris); ng.computeVertexNormals();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const mat = (mats[0] as THREE.Material).clone(); mat.name = k === 'head' ? (/hair|brow|lash/i.test(m.name) ? 'hairCards' : 'skin') : k === 'arms' && /^Body/.test(m.name) ? 'skinarms' : k;
      const mesh = new THREE.Mesh(ng, mat);
      mesh.name = `${m.name.replace(/[^\w]/g, '_')}${k === 'head' ? '_head' : `__${k}_cloth`}`;
      out.add(mesh);
    }
  });
  const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: 2048 }) as ArrayBuffer;
  let s = ''; const b = new Uint8Array(glb);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

type Rest = { bind: Float32Array; joints: Float32Array; weights: Float32Array };
function bodySkeleton(root: THREE.Object3D): THREE.Skeleton {
  let best: THREE.SkinnedMesh | null = null;
  root.traverse((o) => { const k = o as THREE.SkinnedMesh; if (k.isSkinnedMesh && (!best || k.skeleton.bones.length > best.skeleton.bones.length)) best = k; });
  if (!best) throw new Error('no skeleton');
  return (best as THREE.SkinnedMesh).skeleton;
}
/** Every visible mesh's vertices in the rest pose (root frame) with joints on the body skeleton; bone poses restored after. */
function restFrame(root: THREE.Object3D, headScale: number): { of: Map<THREE.Mesh, Rest> } {
  const sk = bodySkeleton(root), bones = sk.bones;
  const saved = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
  sk.pose();
  const head = bones.find((b) => b.name === 'head'); if (head) head.scale.setScalar(headScale);
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), v = new THREE.Vector3(), of = new Map<THREE.Mesh, Rest>();
  const jointOf = (b: THREE.Object3D | undefined) => { const i = b ? bones.indexOf(b as THREE.Bone) : -1; return i >= 0 ? i : bones.findIndex((x) => x.name === b?.name); };
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const g = m.geometry, P = g.getAttribute('position'); if (!P) return;
    const k = (m as THREE.SkinnedMesh).isSkinnedMesh ? m as THREE.SkinnedMesh : null;
    const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight');
    let rigid = 0; if (!k) { for (let a: THREE.Object3D | null = m.parent; a; a = a.parent) if ((a as THREE.Bone).isBone) { rigid = Math.max(0, jointOf(a)); break; } }
    const bind = new Float32Array(P.count * 3), joints = new Float32Array(P.count * 4), weights = new Float32Array(P.count * 4);
    for (let i = 0; i < P.count; i++) {
      m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(inv); bind[i * 3] = v.x; bind[i * 3 + 1] = v.y; bind[i * 3 + 2] = v.z;
      if (k && SI && SW) for (let c = 0; c < 4; c++) { joints[i * 4 + c] = Math.max(0, jointOf(k.skeleton.bones[SI.getComponent(i, c)])); weights[i * 4 + c] = SW.getComponent(i, c); }
      else { joints[i * 4] = rigid; weights[i * 4] = 1; }
    }
    of.set(m, { bind, joints, weights });
  });
  bones.forEach((b, i) => { b.position.copy(saved[i][0]); b.quaternion.copy(saved[i][1]); b.scale.copy(saved[i][2]); });
  root.updateMatrixWorld(true);
  return { of };
}
/** The painted figure (forgeFidelity --paint, which carries _BIND/_JOINTS/_WEIGHTS through its re-cut) skinned again on
 *  the rig's skeleton in its rest pose, bones under the contract's Mixamo names (the opening lends its idle by name),
 *  soles at y 0, facing +z. */
export async function rebuildSkinned(scene: THREE.Scene, paintedUrl: string): Promise<string> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const gl = await new GLTFLoader().loadAsync(paintedUrl);
  let body: THREE.Object3D | null = null;
  scene.traverse((o) => { if (!body && (o as THREE.SkinnedMesh).isSkinnedMesh) body = o; });
  let root = body as unknown as THREE.Object3D; while (root.parent && root.parent !== scene) root = root.parent;
  const sk = bodySkeleton(root);
  const saved = sk.bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
  sk.pose(); root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  // the skeleton copied in the rest pose, in the root's frame
  const copy = new Map<THREE.Bone, THREE.Bone>(), outRoot = new THREE.Group(); outRoot.name = 'sayo';
  const fig = new THREE.Group(); outRoot.add(fig);
  for (const b of sk.bones) { const n = new THREE.Bone(); n.name = mixamo(b.name); copy.set(b, n); }
  for (const b of sk.bones) {
    const n = copy.get(b)!, par = b.parent as THREE.Bone;
    const world = inv.clone().multiply(b.matrixWorld);
    const parentWorld = copy.has(par) ? inv.clone().multiply(par.matrixWorld) : new THREE.Matrix4();
    parentWorld.invert().multiply(world).decompose(n.position, n.quaternion, n.scale);
    (copy.get(par) ?? fig).add(n);
  }
  sk.bones.forEach((b, i) => { b.position.copy(saved[i][0]); b.quaternion.copy(saved[i][1]); b.scale.copy(saved[i][2]); });
  root.updateMatrixWorld(true);
  const bones = sk.bones.map((b) => copy.get(b)!);
  const skel = new THREE.Skeleton(bones);
  let minY = Infinity;
  const meshes: THREE.SkinnedMesh[] = [];
  gl.scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const g = m.geometry, B = g.getAttribute('_bind'), J = g.getAttribute('_joints'), W = g.getAttribute('_weights');
    if (!B || !J || !W) { console.warn('no rest data on', m.name); return; }
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.array as ArrayLike<number>), 3));
    for (const [from, to] of [['uv', 'uv'], ['uv1', 'uv1'], ['color', 'color']] as const) { const a = g.getAttribute(from); if (a) ng.setAttribute(to, a); }
    ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from(J.array as ArrayLike<number>, (x) => Math.round(x)), 4));
    ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from(W.array as ArrayLike<number>), 4));
    if (g.index) ng.setIndex(g.index);
    ng.computeVertexNormals();
    for (let i = 0; i < B.count; i++) minY = Math.min(minY, B.getY(i));
    // the painting carries the sheet's own light: a cloth's velvet sheen and clearcoat on top of it washed the indigo to lavender
    const mt = m.material as THREE.MeshPhysicalMaterial;
    if (/_painted$/.test(mt.name) && !/^skin/.test(mt.name)) { mt.sheen = 0; mt.clearcoat = 0; mt.specularIntensity = Math.min(mt.specularIntensity ?? 1, 0.35); mt.roughness = Math.max(mt.roughness ?? 0.8, 0.85); }
    const sm = new THREE.SkinnedMesh(ng, mt); sm.name = m.name; meshes.push(sm);
  });
  fig.position.y = -minY;
  for (const sm of meshes) fig.add(sm);
  outRoot.updateMatrixWorld(true);
  skel.calculateInverses();
  for (const sm of meshes) sm.bind(skel, sm.matrixWorld);
  // the armour's spring chains (.eraKit.tmp.ts kept them as bones) and the body capsules they swing against, as the
  // Character Forge writes them (playkit/character/forgeRig.ts): the game swings the sode and kusazuri
  let kitSprings: { bones: string[]; stiffness: number; drag: number; gravity: number; radius: number; maxAngle?: number }[] = [];
  scene.traverse((o) => { if (o.userData?.kitSprings?.length) kitSprings = o.userData.kitSprings; });
  if (kitSprings.length) {
    const byName = new Map(bones.map((b) => [b.name, b] as const));
    const cap = (bone: string, to: string, r: number, a: [number, number, number] = [0, 0, 0]) => {
      const b = byName.get(bone), t = byName.get(to); if (!b || !t) return null;
      return { bone, a, b: t.position.toArray() as [number, number, number], r };
    };
    const capsules = [
      cap('LeftUpLeg', 'LeftLeg', 0.085), cap('RightUpLeg', 'RightLeg', 0.085),
      cap('LeftLeg', 'LeftFoot', 0.06), cap('RightLeg', 'RightFoot', 0.06),
      cap('LeftArm', 'LeftForeArm', 0.04), cap('RightArm', 'RightForeArm', 0.04),
      cap('Hips', 'Spine', 0.13), cap('Spine', 'Spine1', 0.13), cap('Spine1', 'Spine2', 0.14),
    ].filter(Boolean);
    let top = -Infinity; for (const sm of meshes) { sm.geometry.computeBoundingBox(); top = Math.max(top, sm.geometry.boundingBox!.max.y); }
    outRoot.userData.forge = { version: 1, height: top - minY, springs: kitSprings.map((c) => {
      // real armour: the sode lie on the upper arm and are pushed out only by the arm itself; the kusazuri are heavy lames on
      // a hand's breadth of loose lacing, a slow damped swing the lifting thigh pushes forward (thin collision radius: at
      // rest they already hang on the hakama, a thick one shoved them out like a skirt)
      const sode = /^Sode/.test(c.bones[0]);
      return { ...c, bones: c.bones.map(mixamo), radius: sode ? 0.02 : 0.03, stiffness: sode ? 10 : 3, drag: sode ? 0.15 : 0.09, gravity: sode ? 3 : 9.8, maxAngle: sode ? 12 : 24 };
      // (tuned live on Haru's run 12-20: sode are tied to the arm at their foot, so they follow it and lag ≤ ~10°; a tasset
      // swings ≤ ~24° and settles on the thigh. Looser, the sode hung like flags and a side tasset kicked up to the hip.)
      // a laced plate is a pendulum (~25 cm, ω ≈ 8 rad/s): gravity hangs it, a light pull holds its flare, the lacing damps
      // it over a few swings. The solver's pull is stiffness·(1/120 s) of the gap per step, so 24 (12-20 first cut) was a
      // 0.12 s spring and drag 0.34 a third of the speed lost every step: the plates never swung (≈1° in a walk).
    }), capsules, drivers: [], twists: [], grips: {}, hold: {} };
    console.log(`[eraKit] game springs: ${kitSprings.length} chains, ${capsules.length} capsules`);
  }
  const glb = await new GLTFExporter().parseAsync(outRoot, { binary: true, maxTextureSize: 2048 }) as ArrayBuffer;
  let s = ''; const b = new Uint8Array(glb);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
