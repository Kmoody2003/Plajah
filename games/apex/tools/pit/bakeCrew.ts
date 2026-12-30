// The pit crew, made from our own body model: people in race overalls, gloves, boots and closed helmets, in the working poses of a stop, each as a light still shape with
// a second pose a breath away (the game slides between the two). Run when the body or a pose changes:
//   npx tsx games/apex/tools/pit/bakeCrew.ts        -> public/games/apex/pit/crew.bin
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { ContractPoser } from '../../../../playkit/avatar/avatarPoser';

(globalThis as unknown as { self: unknown }).self = globalThis;
const raw = fs.readFileSync('public/games/apex/avatar/body.glb'), n = raw.readUInt32LE(12), j = JSON.parse(raw.subarray(20, 20 + n).toString());
for (const k of ['images', 'textures', 'samplers']) delete j[k]; j.materials = (j.materials ?? []).map(() => ({}));                                    // (only its shape is wanted)
let head = Buffer.from(JSON.stringify(j)); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]); const rest = raw.subarray(20 + n), out = Buffer.alloc(20); raw.copy(out, 0, 0, 20); out.writeUInt32LE(20 + head.length + rest.length, 8); out.writeUInt32LE(head.length, 12);
const file = Buffer.concat([out, head, rest]), gltf = await new Promise<{ scene: THREE.Group }>((ok, no) => new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, '', ok as never, no));
const root = gltf.scene, skins: THREE.SkinnedMesh[] = []; root.updateMatrixWorld(true); root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh); });
const body = skins.reduce((a, b) => (b.geometry.getAttribute('position').count > a.geometry.getAttribute('position').count ? b : a)), poser = new ContractPoser(root), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------- poses ----------
interface Pose { hips: number; lean: number; twist: number; nod: number; look: number; L: THREE.Vector3; R: THREE.Vector3; Le?: THREE.Vector3; Re?: THREE.Vector3; fl: THREE.Vector3; fr: THREE.Vector3; kl?: THREE.Vector3; kr?: THREE.Vector3; grip: number; toe?: number }
const P0 = (n: string): THREE.Vector3 => poser.pos(n, V(0, 0, 0)).clone(), hipsRest = P0('hips'), footY = P0('leftFoot').y; const hipBone = poser.bones.get('hips')!, hipLocal = hipBone.position.clone();
const F = Math.sign(P0('leftToes').z - P0('leftFoot').z) || 1, S = Math.sign(P0('leftHand').x) || 1;                                                             // which way it faces, and which side its left hand is on
/** two bones reaching for a point, the joint between them pushed towards `pole` */
function reach(a: string, b: string, c: string, to: THREE.Vector3, pole: THREE.Vector3): void {
  const A = P0(a), l1 = A.distanceTo(P0(b)), l2 = P0(b).distanceTo(P0(c)), d = to.clone().sub(A), L = Math.min(d.length(), (l1 + l2) * 0.998); d.normalize(); const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = pole.clone().sub(d.clone().multiplyScalar(pole.dot(d))).normalize();
  const mid = A.clone().addScaledVector(d, x).addScaledVector(p, h); poser.aim(a, b, mid); poser.aim(b, c, A.clone().addScaledVector(d, L));
}
const X = V(1, 0, 0), Y = V(0, 1, 0);
function strike(p: Pose): void {
  poser.begin(); hipBone.position.copy(hipLocal); root.updateMatrixWorld(true);
  const w = hipBone.getWorldPosition(V(0, 0, 0)); w.y += p.hips - hipsRest.y; hipBone.position.copy(hipBone.parent!.worldToLocal(w)); root.updateMatrixWorld(true);
  for (const b of ['spine', 'chest', 'upperChest']) { poser.turn(b, X, (p.lean * F) / 3); poser.turn(b, Y, p.twist / 3); }
  poser.turn('neck', X, ((p.nod - p.lean * 0.4) * F) / 2); poser.turn('head', X, ((p.nod - p.lean * 0.4) * F) / 2); poser.turn('head', Y, p.look);
  const side = (v: THREE.Vector3, s: number): THREE.Vector3 => V(v.x * s * S, v.y, v.z * F);
  reach('leftUpperLeg', 'leftLowerLeg', 'leftFoot', side(p.fl, 1), side(p.kl ?? V(0.12, 0, 1), 1)); reach('rightUpperLeg', 'rightLowerLeg', 'rightFoot', side(p.fr, -1), side(p.kr ?? V(0.12, 0, 1), -1));
  reach('leftUpperArm', 'leftLowerArm', 'leftHand', side(p.L, 1), side(p.Le ?? V(0.6, -0.7, -0.5), 1)); reach('rightUpperArm', 'rightLowerArm', 'rightHand', side(p.R, -1), side(p.Re ?? V(0.6, -0.7, -0.5), -1));
  for (const s of ['left', 'right']) {                                                                    // fingers closed round what they hold; the feet flat, or up on the toes under a raised knee
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) for (const q of ['Proximal', 'Intermediate', 'Distal']) { const b = poser.bones.get(`${s}${f}${q}`); if (b) { b.rotateX(p.grip * 0.9); } }
    const foot = P0(`${s}Foot`), up = s === 'right' && p.toe ? p.toe : 0; poser.aim(`${s}Foot`, `${s}Toes`, foot.clone().add(V((s === 'left' ? 1 : -1) * S * 0.02, up ? -0.12 : -0.055, F * (up ? 0.08 : 0.13))));
  }
  root.updateMatrixWorld(true);
}
const stand = { hips: hipsRest.y - 0.015, fl: V(0.13, footY, 0.02), fr: V(0.13, footY, -0.05) };
const base = (o: Partial<Pose>): Pose => ({ lean: 0, twist: 0, nod: 0, look: 0, L: V(0.3, 0.85, 0.05), R: V(0.3, 0.85, 0.05), grip: 0.5, ...stand, ...o });
const y = (k: number): number => hipsRest.y * k;                                                         // heights as a share of the hips' height
const POSES: [string, Pose, Partial<Pose>][] = [
  // down on one knee, the wheel gun in both hands
  ['gun', base({ hips: y(0.56), lean: 0.42, nod: -0.05, fl: V(0.16, footY, 0.34), fr: V(0.14, footY + 0.05, -0.38), toe: 1, kl: V(0.1, 0.5, 1), kr: V(0.05, -0.3, 1), L: V(-0.02, y(0.5), 0.62), R: V(0.06, y(0.56), 0.4), grip: 0.95 }), { lean: 0.45, look: 0.12, L: V(-0.02, y(0.49), 0.64), R: V(0.06, y(0.55), 0.42) }],
  // a wheel held at the waist
  ['wheel', base({ lean: -0.04, L: V(0.2, y(1.02), 0.42), R: V(0.2, y(1.02), 0.42), Le: V(0.7, -0.5, -0.3), Re: V(0.7, -0.5, -0.3), grip: 0.55, fl: V(0.17, footY, 0.08), fr: V(0.17, footY, -0.1) }), { lean: -0.01, look: -0.22, L: V(0.2, y(1.045), 0.42), R: V(0.2, y(1.045), 0.42) }],
  // hands on hips, watching the lane
  ['watch', base({ twist: 0.12, look: 0.25, L: V(0.2, y(1.08), 0.02), R: V(0.2, y(1.08), 0.02), Le: V(1, 0.1, -0.35), Re: V(1, 0.1, -0.35), grip: 0.8, fl: V(0.2, footY, 0.06), fr: V(0.2, footY, -0.04) }), { twist: 0.02, look: -0.2, lean: 0.03 }],
  // the engineer: a tablet in one hand, the other on its screen
  ['tablet', base({ nod: 0.42, L: V(0.05, y(1.2), 0.32), R: V(0.0, y(1.24), 0.34), grip: 0.35 }), { nod: 0.36, look: 0.1, R: V(0.05, y(1.22), 0.33) }],
  // the stop board's pole in both hands
  ['board', base({ lean: 0.05, L: V(-0.02, y(1.3), 0.34), R: V(0.05, y(1.02), 0.32), grip: 1, fl: V(0.15, footY, 0.2), fr: V(0.17, footY, -0.18) }), { lean: 0.09, look: 0.18, L: V(-0.02, y(1.29), 0.36), R: V(0.05, y(1.01), 0.34) }],
];

// ---------- the dressed figure ----------
const g = body.geometry, src = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), names = body.skeleton.bones.map((b) => b.name), at = V(0, 0, 0);
const dom = new Array<string>(src.count); for (let i = 0; i < src.count; i++) { let best = 0, w = -1; for (let k = 0; k < 4; k++) { const q = sw.getComponent(i, k); if (q > w) { w = q; best = si.getComponent(i, k); } } dom[i] = names[best]; }
const isHead = (b: string): boolean => /^(head|jaw|leftEye|rightEye)$/.test(b), isHand = (b: string): boolean => /Hand|Index|Middle|Little|Ring|Thumb/.test(b), isFoot = (b: string): boolean => /Foot|Toes/.test(b);
/** the body in this pose, moved out to where its overalls hang; indexed like the body, seams joined */
const joined = new Map<string, number>(), rep = new Uint32Array(src.count), first: number[] = []; for (let i = 0; i < src.count; i++) { const k = [src.getX(i), src.getY(i), src.getZ(i)].map((v) => Math.round(v * 2e4)).join(); let r = joined.get(k); if (r == null) { r = first.length; first.push(i); joined.set(k, r); } rep[i] = r; }
const tri: number[] = []; for (let i = 0; i < g.index!.count; i += 3) { const a = [0, 1, 2].map((k) => g.index!.getX(i + k)); if (a.some((q) => isHead(dom[q]))) continue; const r = a.map((q) => rep[q]); if (r[0] !== r[1] && r[1] !== r[2] && r[0] !== r[2]) tri.push(...r); }
const kind = first.map((i) => (isHand(dom[i]) ? 1 : isFoot(dom[i]) ? 2 : 0));
const boots = new Map<number, number[]>(); for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) { const v = tri[i + k]; if (kind[v] !== 2) continue; const a = boots.get(v) ?? []; a.push(tri[i + ((k + 1) % 3)], tri[i + ((k + 2) % 3)]); boots.set(v, a); }
function figure(p: Pose): { pos: Float32Array; head: THREE.Matrix4; hands: [THREE.Vector3, THREE.Vector3] } {
  strike(p); const pos = new Float32Array(first.length * 3); first.forEach((i, r) => { at.fromBufferAttribute(src, i); body.applyBoneTransform(i, at); at.applyMatrix4(body.matrixWorld); at.toArray(pos, r * 3); });
  const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.BufferAttribute(pos, 3)); t.setIndex(tri); t.computeVertexNormals(); const nr = t.getAttribute('normal');
  for (let r = 0; r < first.length; r++) {                                                              // overalls stand off the body and break into folds; gloves and boots are thicker than what is in them
    const b = dom[first[r]], x = src.getX(first[r]), yy = src.getY(first[r]), z = src.getZ(first[r]), leg = /Leg/.test(b), arm = /Arm/.test(b), fold = Math.sin(yy * 74 + Math.sin(x * 38 + z * 51) * 1.7) * Math.sin(z * 46 + x * 57 + yy * 21), o = kind[r] === 1 ? 0.005 : kind[r] === 2 ? 0.012 : (leg ? 0.021 : arm ? 0.017 : 0.017) + fold * (leg ? 0.0062 : arm ? 0.0058 : 0.0038);
    pos[r * 3] += nr.getX(r) * o; pos[r * 3 + 1] += nr.getY(r) * o; pos[r * 3 + 2] += nr.getZ(r) * o;
  }
  for (let k = 0; k < 26; k++) for (const [v, near] of boots) { let a = 0, b = 0, c = 0; for (const q of near) { a += pos[q * 3]; b += pos[q * 3 + 1]; c += pos[q * 3 + 2]; } const m = near.length; pos[v * 3] += (a / m - pos[v * 3]) * 0.6; pos[v * 3 + 1] += (b / m - pos[v * 3 + 1]) * 0.6; pos[v * 3 + 2] += (c / m - pos[v * 3 + 2]) * 0.6; }      // a boot has no toes
  { const u = new THREE.BufferGeometry(); u.setAttribute('position', new THREE.BufferAttribute(pos, 3)); u.setIndex(tri); u.computeVertexNormals(); const m = u.getAttribute('normal'); for (const [v] of boots) for (let q = 0; q < 3; q++) pos[v * 3 + q] += m.getComponent(v, q) * 0.012; }
  const hb = poser.bones.get('head')!, hm = hb.matrixWorld.clone(), q = new THREE.Quaternion(), c = V(0, 0, 0), s = V(1, 1, 1); hm.decompose(c, q, s); const rq = headRest.clone().invert(); q.multiply(rq);
  return { pos, head: new THREE.Matrix4().compose(c, q, V(1, 1, 1)), hands: [P0('leftHand'), P0('rightHand')] };
}
poser.begin(); root.updateMatrixWorld(true); const headRest = poser.bones.get('head')!.getWorldQuaternion(new THREE.Quaternion()), headAt = P0('head');
let top = 0, lo = 9, front = 0, back = 0; for (let i = 0; i < src.count; i++) if (isHead(dom[i])) { at.fromBufferAttribute(src, i); body.applyBoneTransform(i, at); at.applyMatrix4(body.matrixWorld); top = Math.max(top, at.y); lo = Math.min(lo, at.y); front = Math.max(front, (at.z - headAt.z) * F); back = Math.min(back, (at.z - headAt.z) * F); }
const hc = V(0, (top + lo) / 2 - headAt.y + 0.012, ((front + back) / 2) * F);

interface Part { pos: number[]; nor: number[]; col: number[]; idx: number[]; dpos: number[] }
/** colours: r g b, and how much of it is the team's own (the game mixes its colour in by that) */
const nrm = g.getAttribute('normal');
const paint = (r: number): [number, number, number, number] => { const i = first[r], b = dom[i], yy = src.getY(i), x = Math.abs(src.getX(i)); if (kind[r] === 1) return [20, 21, 24, 0]; if (kind[r] === 2) return [24, 25, 29, 0];
  if (/hips|spine|UpperLeg/.test(b) && Math.abs(yy - hipsRest.y - 0.05) < 0.026) return [22, 23, 27, 0]; if (/Shoulder|upperChest|chest/.test(b) && x > 0.085 && x < 0.125 && yy > hipsRest.y * 1.36) return [235, 236, 238, 0];
  const nx = Math.abs(nrm.getX(i)); if (/Leg/.test(b) && nx > 0.88 && x > 0.11) return [40, 43, 50, 0]; return [255, 255, 255, 255]; };
function solid(pt: Part, geo: THREE.BufferGeometry, ma: THREE.Matrix4, mb: THREE.Matrix4, c: (x: number, y: number, z: number) => [number, number, number, number]): void {
  const q = geo.getAttribute('position'), nn = geo.getAttribute('normal'), b0 = pt.pos.length / 3, nm = new THREE.Matrix3().getNormalMatrix(ma), a = V(0, 0, 0), b = V(0, 0, 0);
  for (let i = 0; i < q.count; i++) { a.fromBufferAttribute(q, i); pt.col.push(...c(a.x, a.y, a.z)); b.copy(a).applyMatrix4(mb); a.applyMatrix4(ma); pt.pos.push(a.x, a.y, a.z); pt.dpos.push(b.x - a.x, b.y - a.y, b.z - a.z); a.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize(); pt.nor.push(a.x, a.y, a.z); }
  const ix = geo.index; for (let i = 0; i < (ix ? ix.count : q.count); i++) pt.idx.push(b0 + (ix ? ix.getX(i) : i));
}
/** a closed helmet round the head: shell, chin bar, dark visor, and a headset cup each side */
function helmet(pt: Part, a: THREE.Matrix4, b: THREE.Matrix4, far: boolean): void {
  const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4, c: (x: number, y: number, z: number) => [number, number, number, number]): void => solid(pt, geo, a.clone().multiply(m), b.clone().multiply(m), c), M = (p: THREE.Vector3): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
  const shell = new THREE.SphereGeometry(1, far ? 14 : 30, far ? 9 : 20), q = shell.getAttribute('position');
  for (let i = 0; i < q.count; i++) { let [x, yy, z] = [q.getX(i), q.getY(i), q.getZ(i) * F]; if (yy < 0) { z += 0.16 * -yy * Math.max(0, z + 0.3); x *= 1 - 0.1 * -yy; } yy = Math.max(yy, -0.86); q.setXYZ(i, x * 0.128, yy * 0.156, z * 0.152 * F); }
  shell.computeVertexNormals();
  put(shell, M(hc), (x, yy, z) => (Math.abs(x) < 0.017 && (yy > 0.03 || z * F < 0) ? [240, 240, 242, 0] : yy < -0.11 ? [24, 25, 29, 0] : [255, 255, 255, 235]));
  const visor = new THREE.SphereGeometry(1, far ? 10 : 24, far ? 4 : 8, 0, Math.PI, Math.PI * 0.36, Math.PI * 0.23), v = visor.getAttribute('position'); for (let i = 0; i < v.count; i++) v.setXYZ(i, v.getX(i) * 0.1315, v.getY(i) * 0.158, v.getZ(i) * 0.158 * F); if (F < 0) { const ix = visor.index!; for (let i = 0; i < ix.count; i += 3) { const k = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, k); } } visor.computeVertexNormals();
  put(visor, M(hc), () => [10, 12, 17, 0]);
  if (!far) for (const s of [-1, 1]) { const cup = new THREE.CylinderGeometry(0.034, 0.038, 0.022, 16); cup.rotateZ(Math.PI / 2); put(cup, M(hc.clone().add(V(s * 0.131, -0.02, 0))), () => [28, 30, 35, 0]); }
}
/** what the hands hold */
function held(pt: Part, name: string, h: [THREE.Vector3, THREE.Vector3], k: [THREE.Vector3, THREE.Vector3], far: boolean): void {
  const mid = h[0].clone().add(h[1]).multiplyScalar(0.5), mk = k[0].clone().add(k[1]).multiplyScalar(0.5), T = (p: THREE.Vector3, r = new THREE.Euler()): THREE.Matrix4 => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(r), V(1, 1, 1));
  const add = (geo: THREE.BufferGeometry, o: THREE.Vector3, r: THREE.Euler, c: [number, number, number, number]): void => { solid(pt, geo, T(mid.clone().add(o), r), T(mk.clone().add(o), r), () => c); }, E = (a = 0, b = 0, c = 0): THREE.Euler => new THREE.Euler(a, b, c), sg = far ? 12 : 26;
  if (name === 'wheel') { const prof = [[0.235, -0.13], [0.27, -0.148], [0.315, -0.15], [0.338, -0.128], [0.345, -0.09], [0.345, 0.09], [0.338, 0.128], [0.315, 0.15], [0.27, 0.148], [0.235, 0.13]].map(([r, q]) => new THREE.Vector2(r, q)); const o = V(0, -0.02, 0.1 * F); add(new THREE.LatheGeometry(prof, sg), o, E(Math.PI / 2), [23, 24, 27, 0]); add(new THREE.CylinderGeometry(0.238, 0.238, 0.16, sg), o, E(Math.PI / 2), [92, 96, 104, 0]); add(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 12), o, E(Math.PI / 2), [232, 180, 28, 0]); for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.036, 0.42, 0.18), o, E(0, 0, (i / 5) * Math.PI), [150, 154, 160, 0]); }
  if (name === 'gun') { add(new THREE.CylinderGeometry(0.046, 0.05, 0.27, 14), V(0, 0.03, 0.06 * F), E(Math.PI / 2), [170, 174, 180, 0]); add(new THREE.CylinderGeometry(0.03, 0.036, 0.1, 12), V(0, 0.03, 0.23 * F), E(Math.PI / 2), [60, 63, 70, 0]); add(new THREE.BoxGeometry(0.036, 0.15, 0.05), V(0, -0.05, -0.02 * F), E(0.2 * F), [30, 32, 36, 0]); add(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), V(0, -0.28, -0.12 * F), E(0.35 * F), [226, 97, 26, 0]); }
  if (name === 'tablet') { add(new THREE.BoxGeometry(0.27, 0.012, 0.19), V(0, 0.05, 0.06 * F), E(0.75 * F), [18, 20, 24, 0]); add(new THREE.BoxGeometry(0.245, 0.004, 0.165), V(0, 0.057, 0.0545 * F), E(0.75 * F), [120, 190, 235, 0]); }
  if (name === 'board') { add(new THREE.CylinderGeometry(0.015, 0.015, 2.1, 8), V(0, 0.22, 0.05 * F), E(0.12 * F), [185, 189, 195, 0]); add(new THREE.CylinderGeometry(0.25, 0.25, 0.02, sg), V(0, 1.3, 0.18 * F), E(Math.PI / 2 + 0.12 * F), [255, 255, 255, 255]); add(new THREE.CylinderGeometry(0.17, 0.17, 0.027, sg), V(0, 1.3, 0.18 * F), E(Math.PI / 2 + 0.12 * F), [240, 240, 242, 0]); }
}
await MeshoptSimplifier.ready;
const chunks: Buffer[] = [], list: object[] = []; let at0 = 0; const put = (b: ArrayBufferView): number => { const o = at0, buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength), pad = Buffer.alloc((4 - (buf.length % 4)) % 4); chunks.push(buf, pad); at0 += buf.length + pad.length; return o; };
for (const [name, pa, change] of POSES) {
  const A = figure(pa), B = figure({ ...pa, ...change });
  for (const far of [false, true]) {
    const attrs = new Float32Array(first.length * 4); for (let r = 0; r < first.length; r++) paint(r).forEach((v, k) => { attrs[r * 4 + k] = v / 255; });
    const [ix, err] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(tri), A.pos, 3, attrs, 4, [0.35, 0.35, 0.35, 0.35], null, (far ? 1300 : 6200) * 3, far ? 0.05 : 0.02, []);
    const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.BufferAttribute(A.pos, 3)); t.setIndex([...ix]); t.computeVertexNormals(); const nr = t.getAttribute('normal'), map = new Map<number, number>(), pt: Part = { pos: [], nor: [], col: [], idx: [], dpos: [] };
    for (const r of ix) { let k = map.get(r); if (k == null) { k = map.size; map.set(r, k); for (let q = 0; q < 3; q++) { pt.pos.push(A.pos[r * 3 + q]); pt.dpos.push(B.pos[r * 3 + q] - A.pos[r * 3 + q]); } pt.nor.push(nr.getX(r), nr.getY(r), nr.getZ(r)); pt.col.push(...paint(r)); } pt.idx.push(k); }
    helmet(pt, A.head, B.head, far); held(pt, name, A.hands, B.hands, far);
    // it faces +z and its lowest point is the floor
    let low = Infinity; for (let i = 1; i < pt.pos.length; i += 3) low = Math.min(low, pt.pos[i]); for (let i = 0; i < pt.pos.length; i += 3) { pt.pos[i + 1] -= low; if (F < 0) for (const a of [pt.pos, pt.dpos, pt.nor]) { a[i] *= -1; a[i + 2] *= -1; } }
    const N = pt.pos.length / 3; if (N > 65535) throw new Error('too many points');
    list.push({ name, far, n: N, tris: pt.idx.length / 3, pos: put(Int16Array.from(pt.pos, (v) => Math.round(v * 10000))), dpos: far ? -1 : put(Int16Array.from(pt.dpos, (v) => Math.round(v * 30000))), nor: put(Int8Array.from(pt.nor, (v) => Math.round(v * 127))), col: put(Uint8Array.from(pt.col)), idx: put(Uint16Array.from(pt.idx)) });
    console.log(name, far ? 'far' : 'near', N, 'points', pt.idx.length / 3, 'triangles, error', err.toFixed(4), 'height', Math.max(...pt.pos.filter((_, i) => i % 3 === 1)).toFixed(2));
  }
}
const h2 = Buffer.from(JSON.stringify(list)), h3 = Buffer.concat([h2, Buffer.alloc((4 - (h2.length % 4)) % 4, 32)]), len = Buffer.alloc(4); len.writeUInt32LE(h3.length);
fs.mkdirSync('public/games/apex/pit', { recursive: true }); fs.writeFileSync('public/games/apex/pit/crew.bin', Buffer.concat([len, h3, ...chunks])); console.log('crew.bin', Math.round((4 + h3.length + at0) / 1024), 'KB');
