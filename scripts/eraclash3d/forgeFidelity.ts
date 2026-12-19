/**
 * forgeFidelity.ts — scores a Forge character against its reference art from every view the art gives, so a pass is
 * judged by measurement, not by eye (Kenne, 2026-11-12: keep correcting until it is 95% of the art).
 *
 *   npx tsx scripts/eraclash3d/forgeFidelity.ts [glb] [--out dir] [--json]
 *
 * - Poses the model like the art (arm hang, elbow, leg stance: fitted to the front view's silhouette), so the score
 *   is about shape, not the rest pose's A.
 * - Renders it in software in the turnaround's own frame (sole and chin agree, each view centred on its figure):
 *   front, side (faces left, as the art), back. Albedo with a soft key light, like the painted art.
 * - Scores per view and per region (head, torso, legs):
 *   - shape: silhouette IoU, and the mean distance between the two outlines (mm);
 *   - colour: CIE Lab difference of 1.2 cm blocks where both have the figure;
 *   - overall: the mean of shape and colour, weighted toward the head.
 * - Writes each view's art | model | overlay to <out>/fidelity_<view>.png and the numbers to fidelity.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PNG } from 'pngjs';
import { HARU_SHEET, HEAD_WARP_FILE, loadHeadWarp, type HeadWarp } from './forgeFaceFit';
import { spec, WORK_DIR } from './forgeSpec';
import { kitPieces } from '../../services/argilla/creature/wardrobe';
import * as THREE from 'three/webgpu';
import { SpringBones } from '../../playkit/character/springBones';

type M4 = Float64Array;
const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith('.glb')) ?? spec.out.character;
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(WORK_DIR, 'fidelity');
fs.mkdirSync(outDir, { recursive: true });

// ---- small maths ----------------------------------------------------------------------------------------------------
const ident = (): M4 => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
const mul = (a: M4, b: M4): M4 => {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
};
const trs = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): M4 => {
  const [x, y, z, w] = q, m = new Float64Array(16);
  m[0] = (1 - 2 * (y * y + z * z)) * s[0]; m[1] = 2 * (x * y + z * w) * s[0]; m[2] = 2 * (x * z - y * w) * s[0];
  m[4] = 2 * (x * y - z * w) * s[1]; m[5] = (1 - 2 * (x * x + z * z)) * s[1]; m[6] = 2 * (y * z + x * w) * s[1];
  m[8] = 2 * (x * z + y * w) * s[2]; m[9] = 2 * (y * z - x * w) * s[2]; m[10] = (1 - 2 * (x * x + y * y)) * s[2];
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1; return m;
};
const qmul = (a: number[], b: number[]) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qaxis = (ax: number[], ang: number) => { const l = Math.hypot(ax[0], ax[1], ax[2]); const s = Math.sin(ang / 2) / l; return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; };

// ---- the GLB ----------------------------------------------------------------------------------------------------------
const buf = fs.readFileSync(file);
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const bin = buf.subarray(20 + jsonLen + 8);
const view = (i: number) => { const v = gltf.bufferViews[i]; return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength); };
const acc = (i: number): Float32Array | Uint32Array | Uint16Array | Uint8Array => {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView];
  const n = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[a.type];
  const T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : a.componentType === 5123 ? Uint16Array : Uint8Array;
  let out: InstanceType<typeof T>;
  if (!v) out = new T(n); // no buffer view: zeros underneath (glTF allows it; a sparse accessor fills it in below)
  else { const off = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); out = new T(bin.buffer.slice(off, off + n * T.BYTES_PER_ELEMENT)); }
  // sparse values (gltfWriter stores morph targets so: only the vertices a shape moves). Read as plain zeros before
  // 2026-12-12, which erased every face shape when paint rewrote the file.
  if (a.sparse) {
    const k = n / a.count, sp = a.sparse;
    const iv = gltf.bufferViews[sp.indices.bufferView], vv = gltf.bufferViews[sp.values.bufferView];
    const IT = sp.indices.componentType === 5125 ? Uint32Array : sp.indices.componentType === 5123 ? Uint16Array : Uint8Array;
    const io = bin.byteOffset + (iv.byteOffset ?? 0) + (sp.indices.byteOffset ?? 0), vo = bin.byteOffset + (vv.byteOffset ?? 0) + (sp.values.byteOffset ?? 0);
    const idx = new IT(bin.buffer.slice(io, io + sp.count * IT.BYTES_PER_ELEMENT)), val = new T(bin.buffer.slice(vo, vo + sp.count * k * T.BYTES_PER_ELEMENT));
    for (let e = 0; e < sp.count; e++) for (let j = 0; j < k; j++) out[idx[e] * k + j] = val[e * k + j];
  }
  return out;
};
const images = await Promise.all((gltf.images ?? []).map(async (im: { bufferView: number }) => {
  const r = await sharp(view(im.bufferView)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: r.info.width, h: r.info.height, d: r.data };
}));
const matColour = (mi: number | undefined) => {
  const m = mi === undefined ? null : gltf.materials[mi];
  const f = m?.pbrMetallicRoughness?.baseColorFactor ?? [0.8, 0.8, 0.8, 1];
  const ti = m?.pbrMetallicRoughness?.baseColorTexture?.index;
  return { f, img: ti === undefined ? null : images[gltf.textures[ti].source], name: m?.name ?? '', index: mi ?? -1, texCoord: m?.pbrMetallicRoughness?.baseColorTexture?.texCoord ?? 0 };
};

const N = gltf.nodes.length;
const parent = new Int32Array(N).fill(-1);
gltf.nodes.forEach((n: { children?: number[] }, i: number) => n.children?.forEach((c) => { parent[c] = i; }));
const byName = new Map<string, number>(gltf.nodes.map((n: { name?: string }, i: number) => [n.name ?? `n${i}`, i]));

/**
 * World matrices in the art's pose with the spring chains (tassets, shoulder guards, ponytail) settled under gravity
 * against the body's capsules, as the game shows them standing: the playkit's own SpringBones, run for two seconds.
 */
const forge = gltf.nodes.find((n: { extras?: { forge?: unknown } }) => n.extras?.forge)?.extras.forge;
/**
 * Bend an elbow by `bend` rad about its hinge: the axis across the upper arm and the body's forward (+z), so the forearm
 * folds forward and up whatever the arm's swing. Lexicon's scribe.ts holds its staff arm the same way.
 */
function elbowBend(arm: THREE.Object3D, fore: THREE.Object3D, bend: number) {
  const a = new THREE.Vector3(), f = new THREE.Vector3();
  arm.getWorldPosition(a); fore.getWorldPosition(f);
  const down = f.sub(a).normalize();
  const axis = new THREE.Vector3().crossVectors(down, new THREE.Vector3(0, 0, 1));
  if (axis.lengthSq() < 1e-6) return;
  axis.normalize();
  // into the forearm's parent (the upper arm) frame: the bend is applied before the forearm's own rest rotation
  const pq = new THREE.Quaternion(); arm.getWorldQuaternion(pq);
  axis.applyQuaternion(pq.invert());
  fore.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, bend));
}
function worlds(pose: Record<string, number[]>): M4[] {
  const joints = new Set<number>(gltf.skins?.[0]?.joints ?? []);
  const objs: THREE.Object3D[] = gltf.nodes.map((n: { name?: string; translation?: number[]; rotation?: number[]; scale?: number[] }, i: number) => {
    const o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = n.name ?? `n${i}`;
    if (n.translation) o.position.fromArray(n.translation);
    const q = pose[o.name] ? qmul(pose[o.name], n.rotation ?? [0, 0, 0, 1]) : n.rotation;
    if (q) o.quaternion.fromArray(q);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  const root = new THREE.Group();
  gltf.nodes.forEach((n: { children?: number[] }, i: number) => n.children?.forEach((c) => objs[i].add(objs[c])));
  for (let i = 0; i < N; i++) if (parent[i] < 0) root.add(objs[i]);
  root.updateMatrixWorld(true);
  for (const side of ['Left', 'Right']) {
    const bend = pose[`__elbow:${side}`]?.[0];
    const arm = objs.find((o) => o.name === `${side}Arm`), fore = objs.find((o) => o.name === `${side}ForeArm`);
    if (bend === undefined || !arm || !fore) continue;
    elbowBend(arm, fore, bend);
    root.updateMatrixWorld(true);
  }
  if (forge?.springs?.length && !args.includes('--no-springs')) {
    const springs = new SpringBones(root, forge.springs, forge.capsules);
    springs.reset();
    for (let k = 0; k < 120; k++) { springs.update(1 / 60); root.updateMatrixWorld(true); }
  }
  // a staff is held upright at the hand whatever the hand's angle (Lexicon's scribe.ts holds it so in the game, and the
  // art draws it so): its world rotation is cleared after posing
  for (const o of objs) if (o.name === 'quill_staff' && o.parent) {
    const pq = new THREE.Quaternion(), hp = new THREE.Vector3();
    o.parent.getWorldQuaternion(pq); o.parent.getWorldPosition(hp);
    holdY = hp.y;
    o.quaternion.copy(pq.clone().invert());
    // its foot on the ground (the soles are at y = 0) under the hand
    o.position.copy(o.parent.worldToLocal(new THREE.Vector3(hp.x, 0, hp.z)));
    o.updateMatrixWorld(true);
  }
  return objs.map((o) => Float64Array.from(o.matrixWorld.elements));
}

// every triangle of the figure, posed: positions, normals, colour per vertex (texture sampled at the vertex is too
// coarse for the face: the UVs are kept and sampled per pixel)
interface Tri { p: number[]; n: number[]; uv: number[] | null; mat: ReturnType<typeof matColour>; tail?: boolean; part: number; tint?: number[] }

/** The parts the art is scored by, one by one (forgeFidelity --parts): by the kit the character wears. */
const SAMURAI_PARTS = ['head', 'do', 'kusazuri', 'sode', 'arms', 'obi', 'hakama', 'shins', 'feet', 'sword'];
const SCHOLAR_PARTS = ['head', 'jerkin', 'skirt', 'cloak', 'arms', 'belt', 'legs', 'boots', 'pack', 'staff'];
const SCHOLAR = kitPieces(spec.kit).includes('jerkin');
export const PARTS: readonly string[] = SCHOLAR ? SCHOLAR_PARTS : SAMURAI_PARTS;
/** Which part a triangle is: from its mesh, its material and the bone it mostly moves with. */
function partOf(node: string, mat: string, joint: string): number {
  const P = (n: string) => PARTS.indexOf(n);
  const m = mat.replace(/_painted$/, '');
  if (SCHOLAR) {
    if (/quill_staff/.test(node) || /^(staffWood|quill|quillGlow)$/.test(m)) return P('staff');
    if (/_head$/.test(node) || /^(Head|LeftEye|RightEye)/.test(joint) || m === 'hair' || m === 'hairCards') return P('head');
    if (m === 'cloak') return P('cloak');
    if (m === 'pack' || m === 'belt' || m === 'brass') { if (/Spine2/.test(joint)) return P('pack'); return P('belt'); }
    if (m === 'sash' || m === 'glass') return P('belt');
    if (m === 'boots' || /(Foot|ToeBase)$/.test(joint)) return P('boots');
    if (m === 'jerkin') return /UpLeg$/.test(joint) ? P('skirt') : /(Arm|ArmTwist|ForeArm|ForeArmTwist)$/.test(joint) ? P('arms') : P('jerkin');
    if (m === 'trousers' || /(UpLeg|Leg)$/.test(joint)) return P('legs');
    if (/(Arm|ArmTwist|ForeArm|ForeArmTwist|Hand)$|Hand(Thumb|Index|Middle|Ring|Pinky)/.test(joint)) return P('arms');
    return P('jerkin');
  }
  if (/saya|wakizashi|sheathed/.test(node) || /^(Sageo|Saya)/.test(joint) || m === 'sageo') return P('sword');
  // a model baked to static meshes (the avatar rig's export, scripts/avatar): its parts named on the material
  if (m === 'skinarms') return P('arms');
  if (m === 'arms' || m === 'do' || m === 'kyahan' && !joint) return P(m === 'kyahan' ? 'shins' : m);
  if (/_head$/.test(node) || /^(Head|Tail_|HairLock|LeftEye|RightEye)/.test(joint) || m === 'hairCards') return P('head');
  if (/^Kusazuri/.test(joint)) return P('kusazuri');
  if (/^Sode/.test(joint)) return P('sode');
  if (m === 'hakama') return P('hakama');
  if (m === 'obi') return P('obi');
  if (m === 'tabi' || /(Foot|ToeBase)$/.test(joint)) return P('feet');
  if (m === 'kyahan' || /(Left|Right)Leg$/.test(joint)) return P('shins');
  if (/(Arm|ArmTwist|ForeArm|ForeArmTwist|Hand)$|Hand(Thumb|Index|Middle|Ring|Pinky)/.test(joint)) return P('arms');
  if (/UpLeg$/.test(joint)) return P('hakama');
  return P('do');
}
const SKIP = new Set(['kabuto', 'katana']); // hidden by default / the drawn sword is a gameplay prop the art does not hold
/** Each primitive's posed vertices from the last posedTris (`node:primitive`), for painting. */
export const posedVerts = new Map<string, { pp: Float32Array; nn: Float32Array }>();
/** Each instanced node's instances, posed: centre and the way each faces (its local +z), by node index, for painting. */
export const posedInstances = new Map<number, { centres: Float32Array; normals: Float32Array }>();
function posedTris(pose: Record<string, number[]>): Tri[] {
  posedVerts.clear(); posedInstances.clear();
  const W = worlds(pose);
  const skinMats = (gltf.skins ?? []).map((s: { joints: number[]; inverseBindMatrices: number }) => {
    const ibm = acc(s.inverseBindMatrices) as Float32Array;
    return s.joints.map((j, k) => mul(W[j], Float64Array.from(ibm.subarray(k * 16, k * 16 + 16))));
  });
  const tris: Tri[] = [];
  gltf.nodes.forEach((node: { name: string; mesh?: number; skin?: number; extensions?: Record<string, { attributes: Record<string, number> }> }, ni: number) => {
    if (node.mesh === undefined) return;
    let skipped = false; for (let a = ni; a >= 0; a = parent[a]) if (SKIP.has(gltf.nodes[a].name)) skipped = true;
    if (skipped) return;
    const inst = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    const instM: M4[] = [];
    if (inst) {
      const T = acc(inst.TRANSLATION) as Float32Array, R = acc(inst.ROTATION) as Float32Array, S = acc(inst.SCALE) as Float32Array;
      for (let k = 0; k < T.length / 3; k++) instM.push(mul(W[ni], trs([...T.subarray(k * 3, k * 3 + 3)], [...R.subarray(k * 4, k * 4 + 4)], [...S.subarray(k * 3, k * 3 + 3)])));
      const centres = new Float32Array(instM.length * 3), normals = new Float32Array(instM.length * 3);
      instM.forEach((m, k) => {
        centres.set([m[12], m[13], m[14]], k * 3);
        const l = Math.hypot(m[8], m[9], m[10]) || 1; normals.set([m[8] / l, m[9] / l, m[10] / l], k * 3);
      });
      posedInstances.set(ni, { centres, normals });
    } else instM.push(W[ni]);
    // instance colours (painted from the art: EXT_mesh_gpu_instancing _COLOR_0, linear), multiplying the material's
    const instCol = inst?._COLOR_0 !== undefined ? acc(inst._COLOR_0) as Float32Array : null;
    for (const [pi, pr] of (gltf.meshes[node.mesh].primitives as { attributes: Record<string, number>; indices?: number; material?: number }[]).entries()) {
      const P = acc(pr.attributes.POSITION) as Float32Array, Nn = acc(pr.attributes.NORMAL) as Float32Array;
      const mat = matColour(pr.material);
      const uvAttr = pr.attributes[`TEXCOORD_${mat.texCoord}`];
      const UV = uvAttr !== undefined ? acc(uvAttr) as Float32Array : null;
      const idx = pr.indices !== undefined ? acc(pr.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      const nv = P.length / 3;
      // vertex colours multiply the base colour (glTF COLOR_0): the avatar rig carries its skin tone so
      const vc = pr.attributes.COLOR_0 !== undefined ? acc(pr.attributes.COLOR_0) as Float32Array : null;
      const vck = vc ? vc.length / nv : 0;
      // the ponytail's own triangles (skinned to its tail chain), so the skull's outline can be measured without it
      const jointNames: string[] = node.skin !== undefined ? gltf.skins[node.skin].joints.map((j: number) => gltf.nodes[j].name) : [];
      let onTail: Uint8Array | null = null;
      const vPart = new Int8Array(nv).fill(partOf(node.name, mat.name, parent[ni] >= 0 ? gltf.nodes[parent[ni]].name : ''));
      if (node.skin !== undefined && pr.attributes.JOINTS_0 !== undefined) {
        const J = acc(pr.attributes.JOINTS_0), Wt = acc(pr.attributes.WEIGHTS_0) as Float32Array;
        onTail = new Uint8Array(nv);
        for (let v = 0; v < nv; v++) {
          let bk = 0; for (let k = 1; k < 4; k++) if (Wt[v * 4 + k] > Wt[v * 4 + bk]) bk = k;
          vPart[v] = partOf(node.name, mat.name, jointNames[J[v * 4 + bk]]);
          for (let k = 0; k < 4; k++) if (Wt[v * 4 + k] > 0.3 && /^Tail_/.test(jointNames[J[v * 4 + k]])) onTail[v] = 1;
        }
      } else {
        // a rigid piece: the part of the bone it hangs from (the odoshi cords hang from the spine: the dō)
        let a = ni; while (a >= 0 && !(gltf.skins?.[0]?.joints ?? []).includes(a)) a = parent[a];
        vPart.fill(partOf(node.name, mat.name, a >= 0 ? gltf.nodes[a].name : ''));
      }
      for (const [ik, base] of instM.entries()) {
        const tint0 = instCol ? [instCol[ik * 3], instCol[ik * 3 + 1], instCol[ik * 3 + 2]] : undefined;
        const pp = new Float32Array(nv * 3), nn = new Float32Array(nv * 3);
        if (node.skin !== undefined) {
          const J = acc(pr.attributes.JOINTS_0), Wt = acc(pr.attributes.WEIGHTS_0) as Float32Array, mats = skinMats[node.skin];
          for (let v = 0; v < nv; v++) {
            let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
            for (let k = 0; k < 4; k++) {
              const w = Wt[v * 4 + k]; if (!w) continue;
              const m = mats[J[v * 4 + k]];
              const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
              x += w * (m[0] * px + m[4] * py + m[8] * pz + m[12]); y += w * (m[1] * px + m[5] * py + m[9] * pz + m[13]); z += w * (m[2] * px + m[6] * py + m[10] * pz + m[14]);
              const qx = Nn[v * 3], qy = Nn[v * 3 + 1], qz = Nn[v * 3 + 2];
              a += w * (m[0] * qx + m[4] * qy + m[8] * qz); b += w * (m[1] * qx + m[5] * qy + m[9] * qz); c += w * (m[2] * qx + m[6] * qy + m[10] * qz);
            }
            pp[v * 3] = x; pp[v * 3 + 1] = y; pp[v * 3 + 2] = z; nn[v * 3] = a; nn[v * 3 + 1] = b; nn[v * 3 + 2] = c;
          }
        } else {
          const m = base;
          for (let v = 0; v < nv; v++) {
            const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
            pp[v * 3] = m[0] * px + m[4] * py + m[8] * pz + m[12]; pp[v * 3 + 1] = m[1] * px + m[5] * py + m[9] * pz + m[13]; pp[v * 3 + 2] = m[2] * px + m[6] * py + m[10] * pz + m[14];
            const qx = Nn[v * 3], qy = Nn[v * 3 + 1], qz = Nn[v * 3 + 2];
            nn[v * 3] = m[0] * qx + m[4] * qy + m[8] * qz; nn[v * 3 + 1] = m[1] * qx + m[5] * qy + m[9] * qz; nn[v * 3 + 2] = m[2] * qx + m[6] * qy + m[10] * qz;
          }
        }
        if (!posedVerts.has(`${ni}:${pi}`)) posedVerts.set(`${ni}:${pi}`, { pp, nn });
        for (let t = 0; t < idx.length; t += 3) {
          const vs = [idx[t], idx[t + 1], idx[t + 2]];
          tris.push({
            p: vs.flatMap((v) => [pp[v * 3], pp[v * 3 + 1], pp[v * 3 + 2]]),
            n: vs.flatMap((v) => [nn[v * 3], nn[v * 3 + 1], nn[v * 3 + 2]]),
            uv: UV && mat.img ? vs.flatMap((v) => [UV[v * 2], UV[v * 2 + 1]]) : null,
            mat, tail: onTail ? vs.some((v) => onTail![v]) : false, part: vPart[vs[0]],
            tint: vc && vck >= 3 && vc instanceof Float32Array ? [0, 1, 2].map((c) => (tint0?.[c] ?? 1) * (vc[vs[0] * vck + c] + vc[vs[1] * vck + c] + vc[vs[2] * vck + c]) / 3) : tint0,
          });
        }
      }
    }
  });
  return tris;
}

// ---- the sheet ------------------------------------------------------------------------------------------------------
const SH = HARU_SHEET;
const sheet = await sharp(SH.path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const SW = sheet.info.width, SHh = sheet.info.height, S = sheet.data;
const bg = [S[(5 * SW + 5) * 4], S[(5 * SW + 5) * 4 + 1], S[(5 * SW + 5) * 4 + 2]];
const artMask = new Uint8Array(SW * SHh);
for (let i = 0; i < SW * SHh; i++) artMask[i] = Math.abs(S[i * 4] - bg[0]) + Math.abs(S[i * 4 + 1] - bg[1]) + Math.abs(S[i * 4 + 2] - bg[2]) > 40 ? 1 : 0;
// keying noise out: specks of figure off the figure, and pinholes in it (white tabi on a light ground key as holes), each
// under 100 px. Every one was an outline of its own, scored against the model's nearest edge (up to 60 px away): on Sayo
// 36 of them. The real gaps (an arm and the body, ~300 px) are kept.
{
  const seen = new Uint8Array(SW * SHh), q = new Int32Array(SW * SHh);
  for (let s0 = 0; s0 < SW * SHh; s0++) {
    if (seen[s0]) continue;
    const v = artMask[s0]; let n = 0, h = 0, edge = false; q[n++] = s0; seen[s0] = 1;
    while (h < n) {
      const i = q[h++], x = i % SW, y = (i / SW) | 0;
      if (x === 0 || y === 0 || x === SW - 1 || y === SHh - 1) edge = true;
      for (const j of [x > 0 ? i - 1 : -1, x < SW - 1 ? i + 1 : -1, y > 0 ? i - SW : -1, y < SHh - 1 ? i + SW : -1]) if (j >= 0 && !seen[j] && artMask[j] === v) { seen[j] = 1; q[n++] = j; }
    }
    if (n < 100 && !edge) for (let k = 0; k < n; k++) artMask[q[k]] = v ? 0 : 1;
  }
}
const centreOf = (x0: number, x1: number) => { const xs: number[] = []; for (let y = 400; y < 1250; y += 4) for (let x = x0; x < x1; x++) if (artMask[y * SW + x]) xs.push(x); xs.sort((a, b) => a - b); return xs[xs.length >> 1]; };
// the model's chin height, read off the model's own face (landmark 152 is the chin), as forgeSilhouette does. It was a fixed
// 1.537 m, Haru's: right at 1.74 m, but on the 1.52 m Sayo (chin 1.34 m) it laid the art 19 cm above her, so the head fit
// stretched her neck towards it and paint put her face on her chest. (Scaling the constant by the spec height measured
// worse on the 1.78 m Scribe, whose built chin is not where that scale puts it: the model's own landmark is.)
// FORGE_CHIN_MODEL overrides it to A/B a value.
let chinModel = NaN;
for (const n of [...gltf.nodes, ...gltf.meshes]) if (n.extras?.face?.landmarks && Number.isNaN(chinModel)) chinModel = n.extras.face.landmarks[152 * 3 + 1];
if (Number.isNaN(chinModel)) chinModel = 1.537 * ((spec.body.height ?? 1.74) / 1.74);
if (process.env.FORGE_CHIN_MODEL) chinModel = Number(process.env.FORGE_CHIN_MODEL);
const ppm = (SH.sole - SH.chin) / chinModel;
type ViewName = 'front' | 'side' | 'back';
const VIEWS: Record<ViewName, { x0: number; x1: number; cx: number; proj: (p: number[]) => [number, number, number] }> = {} as never;
// each view renders a little past the art figure's own columns (up to 80 px, never past half the gap to the next view):
// a model part beyond the art's outline (a staff held too far forward) then counts as a miss instead of being clipped away
const ORDER = ([['front', SH.front], ['side', SH.side], ['back', SH.back]] as const).slice().sort((a, b) => a[1].x0 - b[1].x0);
const MARGIN = new Map<string, [number, number]>();
ORDER.forEach(([name, r], i) => {
  const left = i ? r.x0 - ORDER[i - 1][1].x1 : r.x0, right = i < ORDER.length - 1 ? ORDER[i + 1][1].x0 - r.x1 : SW - r.x1;
  MARGIN.set(name, [Math.max(0, Math.min(80, Math.floor(left / 2))), Math.max(0, Math.min(80, Math.floor(right / 2)))]);
});
for (const [name, r] of [['front', SH.front], ['side', SH.side], ['back', SH.back]] as const) {
  const cx = centreOf(r.x0, r.x1);
  // [screen x, screen y, nearness]
  const proj = name === 'front' ? (p: number[]): [number, number, number] => [cx + p[0] * ppm, SH.sole - p[1] * ppm, p[2]]
    : name === 'side' ? (p: number[]): [number, number, number] => [cx - p[2] * ppm, SH.sole - p[1] * ppm, p[0]]
      : (p: number[]): [number, number, number] => [cx - p[0] * ppm, SH.sole - p[1] * ppm, -p[2]];
  const [ml, mr] = MARGIN.get(name)!;
  VIEWS[name] = { x0: r.x0 - ml, x1: r.x1 + mr, cx, proj };
}
// the margins can reach a neighbour's figure (the front view's cloak flaring into the gap beside the side view): each
// connected piece of the art belongs to the view whose own columns hold most of it, and a view's window keeps only
// its own (the windows never overlap: each margin is at most half the gap)
{
  const panels = [['front', SH.front], ['side', SH.side], ['back', SH.back]] as const;
  const label = new Int32Array(SW * SHh).fill(-1), owner: number[] = [];
  const stack: number[] = [];
  for (let i0 = 0; i0 < SW * SHh; i0++) {
    if (!artMask[i0] || label[i0] >= 0) continue;
    const id = owner.length, count = [0, 0, 0];
    let sx = 0, n = 0;
    label[i0] = id; stack.push(i0);
    while (stack.length) {
      const i = stack.pop()!, x = i % SW;
      sx += x; n++;
      panels.forEach(([, r], k) => { if (x >= r.x0 && x < r.x1) count[k]++; });
      for (const j of [x > 0 ? i - 1 : -1, x < SW - 1 ? i + 1 : -1, i - SW, i + SW]) if (j >= 0 && j < SW * SHh && artMask[j] && label[j] < 0) { label[j] = id; stack.push(j); }
    }
    // an island wholly in a gap (a cloak's flared tip, cut loose by the background key) belongs to the nearest view
    const gapOf = (r: { x0: number; x1: number }) => { const c = sx / n; return c < r.x0 ? r.x0 - c : c > r.x1 ? c - r.x1 : 0; };
    owner.push(count.some((c) => c > 0) ? count.indexOf(Math.max(...count)) : panels.map(([, r]) => gapOf(r)).reduce((bi, d, k, a) => (d < a[bi] ? k : bi), 0));
  }
  let dropped = 0;
  panels.forEach(([name], k) => {
    const { x0, x1 } = VIEWS[name];
    for (let y = 0; y < SHh; y++) for (let x = Math.max(0, x0); x < Math.min(SW, x1); x++) {
      const i = y * SW + x;
      if (artMask[i] && owner[label[i]] !== k) { artMask[i] = 0; dropped++; }
    }
  });
  if (args.includes('--debug-staff')) console.log(`art mask: ${dropped} px of a neighbour's figure left out of the view windows`);
}
// the model's figure is centred like the art's: on its own median column through the body
// (applied after rendering, by the shift that best overlays the two)

// ---- rendering ------------------------------------------------------------------------------------------------------
const LIGHT: Record<ViewName, number[]> = { front: [-0.35, 0.45, 0.82], side: [0.82, 0.45, 0.35], back: [0.35, 0.45, -0.82] };
const YAW_OF: Record<string, number> = (() => { const y = (process.env.FORGE_YAW ?? '').split(',').map(Number); return y.length === 3 && y.every(Number.isFinite) ? { front: y[0], side: y[1], back: y[2] } : {}; })();
function render(tris: Tri[], v: ViewName) {
  const { x0, x1, proj } = VIEWS[v];
  const W = x1 - x0, H = SHh;
  const depth = new Float32Array(W * H).fill(-Infinity), rgb = new Float32Array(W * H * 3), mask = new Uint8Array(W * H);
  const matId = new Int16Array(W * H).fill(-1), shadeOf = new Float32Array(W * H), partId = new Int8Array(W * H).fill(-1);
  const L = LIGHT[v], ll = Math.hypot(L[0], L[1], L[2]);
  // FORGE_YAW "front,side,back" (degrees): each panel's figure turned about its vertical axis before it is projected (+ turns
  // the face toward the viewer's right in the front panel), so a sheet cut from a turntable's in-between angles scores too
  const yw = (YAW_OF[v] ?? 0) * Math.PI / 180, yc = Math.cos(yw), ys = Math.sin(yw);
  const rot = (q: number[]) => (yw ? [yc * q[0] + ys * q[2], q[1], -ys * q[0] + yc * q[2]] : q);
  for (const t of tris) {
    const a = proj(rot(t.p.slice(0, 3))), b = proj(rot(t.p.slice(3, 6))), c = proj(rot(t.p.slice(6, 9)));
    const ax = a[0] - x0, bx = b[0] - x0, cx = c[0] - x0;
    const d = (bx - ax) * (c[1] - a[1]) - (cx - ax) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((bx - px) * (c[1] - py) - (cx - px) * (b[1] - py)) / d, w1 = ((cx - px) * (a[1] - py) - (ax - px) * (c[1] - py)) / d, w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const z = w0 * a[2] + w1 * b[2] + w2 * c[2], i = y * W + x;
      if (z <= depth[i]) continue;
      depth[i] = z; mask[i] = 1;
      let col = t.mat.f.slice(0, 3);
      if (t.tint) col = col.map((f: number, j: number) => f * t.tint![j]);
      if (t.uv && t.mat.img) {
        const u = w0 * t.uv[0] + w1 * t.uv[2] + w2 * t.uv[4], vv = w0 * t.uv[1] + w1 * t.uv[3] + w2 * t.uv[5];
        const im = t.mat.img, tx = Math.min(im.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * im.w))), ty = Math.min(im.h - 1, Math.max(0, Math.floor((vv - Math.floor(vv)) * im.h)));
        const k = (ty * im.w + tx) * 4;
        // texture is sRGB, factor is linear
        col = col.map((f: number, j: number) => f * srgbToLin(im.d[k + j] / 255));
      }
      const nx0 = w0 * t.n[0] + w1 * t.n[3] + w2 * t.n[6], ny = w0 * t.n[1] + w1 * t.n[4] + w2 * t.n[7], nz0 = w0 * t.n[2] + w1 * t.n[5] + w2 * t.n[8];
      const nx = yc * nx0 + ys * nz0, nz = -ys * nx0 + yc * nz0;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const lam = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / (nl * ll));
      // soft, like the painted art's own light (and a painted-from-art texture already carries its shading)
      const shade = 0.78 + 0.32 * lam;
      matId[i] = t.mat.img || t.tint ? -2 : t.mat.index; shadeOf[i] = shade; partId[i] = t.part;
      for (let k = 0; k < 3; k++) rgb[i * 3 + k] = linToSrgb(col[k] * shade) * 255;
    }
  }
  return { W, H, rgb, mask, matId, shadeOf, depth, partId };
}
function srgbToLin(c: number) { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function linToSrgb(c: number) { c = Math.max(0, Math.min(1, c)); return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; }
function lab(r: number, g: number, b: number) {
  const R = srgbToLin(r / 255), G = srgbToLin(g / 255), B = srgbToLin(b / 255);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

// ---- scoring --------------------------------------------------------------------------------------------------------
const REGIONS: [string, number, number][] = [['head', chinModel - 0.04, 2.2], ['torso', 0.95, chinModel - 0.04], ['legs', -0.1, 0.95]];
function shiftBest(mask: Uint8Array, W: number, x0: number) {
  // the horizontal shift (±25 px) that overlays the model on the art best: both are centred on their own figures
  let best = 0, bestI = -1;
  for (let s = -25; s <= 25; s++) {
    let inter = 0;
    for (let y = 300; y < SHh; y += 3) for (let x = 0; x < W; x++) if (mask[y * W + x] && artMask[y * SW + x0 + x + s]) inter++;
    if (inter > bestI) { bestI = inter; best = s; }
  }
  return best;
}
function chamfer(src: Uint8Array, W: number, H: number) { // distance (px) to the nearest edge pixel of src
  const D = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0, m = src[i];
    const edge = m && (x === 0 || y === 0 || x === W - 1 || y === H - 1 || !src[i - 1] || !src[i + 1] || !src[i - W] || !src[i + W]);
    D[i] = edge ? 0 : 1e9;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) D[i] = Math.min(D[i], D[i - 1] + 1); if (y) D[i] = Math.min(D[i], D[i - W] + 1); if (x && y) D[i] = Math.min(D[i], D[i - W - 1] + 1.414); if (y && x < W - 1) D[i] = Math.min(D[i], D[i - W + 1] + 1.414); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < H - 1) D[i] = Math.min(D[i], D[i + W] + 1); if (x < W - 1 && y < H - 1) D[i] = Math.min(D[i], D[i + W + 1] + 1.414); if (y < H - 1 && x) D[i] = Math.min(D[i], D[i + W - 1] + 1.414); }
  return D;
}
interface RegionScore { iou: number; outlineMm: number; deltaE: number; shape: number; colour: number }
function score(r: ReturnType<typeof render>, v: ViewName, save: boolean) {
  const { x0 } = VIEWS[v];
  const s = shiftBest(r.mask, r.W, x0);
  const W = r.W, H = r.H;
  const A = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const ax = x0 + x + s; A[y * W + x] = ax >= 0 && ax < SW ? artMask[y * SW + ax] : 0; }
  const dA = chamfer(A, W, H), dM = chamfer(r.mask, W, H);
  const out: Record<string, RegionScore> = {};
  const B = 8;
  const heat = save ? new Float32Array(W * H).fill(-1) : null; // each block's ΔE, for the heat map
  for (const [name, yLo, yHi] of REGIONS) {
    const r0 = Math.max(0, Math.floor(SH.sole - yHi * ppm)), r1 = Math.min(H, Math.ceil(SH.sole - yLo * ppm));
    let inter = 0, uni = 0, dsum = 0, dn = 0;
    for (let y = r0; y < r1; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, a = A[i], m = r.mask[i];
      if (a && m) inter++; if (a || m) uni++;
      const edgeM = m && (!r.mask[i - 1] || !r.mask[i + 1] || !r.mask[i - W] || !r.mask[i + W]);
      const edgeA = a && (!A[i - 1] || !A[i + 1] || !A[i - W] || !A[i + W]);
      if (edgeM) { dsum += Math.min(60, dA[i]); dn++; }
      if (edgeA) { dsum += Math.min(60, dM[i]); dn++; }
    }
    // colour: blocks where both have the figure
    let de = 0, dc = 0;
    for (let by = r0; by + B <= r1; by += B) for (let bx = 0; bx + B <= W; bx += B) {
      const ma = [0, 0, 0], mm = [0, 0, 0]; let n = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
        const i = y * W + x; if (!A[i] || !r.mask[i]) continue;
        const ai = (y * SW + x0 + x + s) * 4;
        for (let k = 0; k < 3; k++) { ma[k] += S[ai + k]; mm[k] += r.rgb[i * 3 + k]; } n++;
      }
      if (n < B * B * 0.8) continue;
      const la = lab(ma[0] / n, ma[1] / n, ma[2] / n), lm = lab(mm[0] / n, mm[1] / n, mm[2] / n);
      const e = Math.hypot(la[0] - lm[0], la[1] - lm[1], la[2] - lm[2]);
      de += e; dc++;
      if (heat) for (let y = by; y < by + B; y++) heat.fill(e, y * W + bx, y * W + bx + B);
    }
    const iou = uni ? inter / uni : 1, outlineMm = dn ? (dsum / dn / ppm) * 1000 : 0, deltaE = dc ? de / dc : 0;
    // shape: IoU, held back by outline error (5 mm costs about 2%); colour: ΔE 3 is a perfect match, ΔE 30 is none
    const shape = Math.max(0, iou - Math.max(0, outlineMm - 2) * 0.004);
    const colour = Math.max(0, Math.min(1, 1 - (deltaE - 3) / 27));
    out[name] = { iou: +iou.toFixed(3), outlineMm: +outlineMm.toFixed(1), deltaE: +deltaE.toFixed(1), shape: +shape.toFixed(3), colour: +colour.toFixed(3) };
  }
  if (save) {
    const png = new PNG({ width: W * 3, height: H });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, ai = (y * SW + x0 + x + s) * 4;
      const art = [S[ai], S[ai + 1], S[ai + 2]];
      const mod = r.mask[i] ? [r.rgb[i * 3], r.rgb[i * 3 + 1], r.rgb[i * 3 + 2]] : bg;
      const a = A[i], m = r.mask[i];
      const ov = a && m ? [art[0] * 0.5 + mod[0] * 0.5, art[1] * 0.5 + mod[1] * 0.5, art[2] * 0.5 + mod[2] * 0.5] : a ? [230, 60, 50] : m ? [50, 110, 240] : [245, 245, 245];
      for (const [k, c] of [[0, art], [1, mod], [2, ov]] as const) png.data.set([...c.map((q) => Math.max(0, Math.min(255, Math.round(q)))), 255], ((y * W * 3) + k * W + x) * 4);
    }
    fs.writeFileSync(path.join(outDir, `fidelity_${v}.png`), PNG.sync.write(png));
    // where it loses: the art in grey, each scored block tinted by its ΔE (green ≤ 3, yellow 10, red ≥ 20), shape misses in blue/purple
    const hp = new PNG({ width: W, height: H });
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = (i / W) | 0, ai = (y * SW + x0 + x + s) * 4, g = (S[ai] + S[ai + 1] + S[ai + 2]) / 3;
      const e = heat![i], a = A[i], m = r.mask[i];
      let c = [g * 0.5 + 120, g * 0.5 + 120, g * 0.5 + 120];
      if (e >= 0) { const t = Math.max(0, Math.min(1, (e - 3) / 17)); const col = t < 0.4 ? [60 + t / 0.4 * 190, 200, 60] : [250, 200 - (t - 0.4) / 0.6 * 170, 50]; c = [g * 0.35 + col[0] * 0.65, g * 0.35 + col[1] * 0.65, g * 0.35 + col[2] * 0.65]; }
      else if (a && !m) c = [210, 50, 60]; else if (m && !a) c = [60, 90, 230];
      hp.data.set([...c.map((q) => Math.max(0, Math.min(255, Math.round(q)))), 255], i * 4);
    }
    fs.writeFileSync(path.join(outDir, `delta_${v}.png`), PNG.sync.write(hp));
    if (process.env.FORGE_DUMP_MASKS) {   // debugging the outline term: the raw art (red) and model (green) masks as scored
      const mp = new PNG({ width: W, height: H });
      for (let i = 0; i < W * H; i++) mp.data.set([A[i] ? 255 : 0, r.mask[i] ? 255 : 0, 0, 255], i * 4);
      fs.writeFileSync(path.join(outDir, `masks_${v}.png`), PNG.sync.write(mp));
    }
  }
  return { shift: s, regions: out, A, mask: r.mask, W, H };
}

/**
 * The head's outline against the art's, row by row (metres): on each row, the run of figure pixels through the head's
 * middle column, so a shoulder guard or a ponytail apart from the head never counts. Side: how far the front and the
 * back must move forward. Front: how much wider each half must be, and how much higher the crown.
 */
function headProfile(side: ReturnType<typeof score>, front: ReturnType<typeof score>, headZ: number, sideSkull: Uint8Array) {
  const rowOf = (y: number) => Math.round(SH.sole - y * ppm);
  const run = (m: Uint8Array, W: number, row: number, c: number): [number, number] | null => {
    if (!m[row * W + c]) { // the middle column may miss (between hair strands): look a little either side
      let k = 1; while (k < 12 && !m[row * W + c + k] && !m[row * W + c - k]) k++;
      if (k >= 12) return null; c = m[row * W + c + k] ? c + k : c - k;
    }
    let a = c, b = c; while (a > 0 && m[row * W + a - 1]) a--; while (b < W - 1 && m[row * W + b + 1]) b++;
    return [a, b];
  };
  const rows: { y: number; front: number; back: number; half: number }[] = [];
  const cSide = Math.round(VIEWS.side.cx - headZ * ppm - VIEWS.side.x0), cFront = Math.round(VIEWS.front.cx - VIEWS.front.x0);
  for (let y = 1.4; y <= 1.9001; y += 0.01) {
    const row = rowOf(y);
    let fr = 0, bk = 0, hf = 0;
    if (y >= 1.5) {
      const ra = run(side.A, side.W, row, cSide), rm = run(side.mask, side.W, row, cSide), rs = run(sideSkull, side.W, row, cSide);
      // (from the jaw up: below it the art's goatee and collar stand in front of the throat)
      if (ra && rm && y >= 1.56) fr = (rm[0] - ra[0]) / ppm;
      // the back: the model's skull without its ponytail against the art's; a row where the art's ponytail joins the
      // head (its edge far past the skull) says nothing about the skull and is left alone
      if (ra && rs && y >= 1.62) { const d = (rs[1] - ra[1]) / ppm; if (d > -0.035) bk = d; }
      const fa = run(front.A, front.W, row, cFront), fm = run(front.mask, front.W, row, cFront);
      // (from the jaw up: lower, the art's collar and shoulder straps join the neck's row)
      // (and not across the ears: they are their own mesh, and the art's are drawn smaller and closer; measured, they
      // pinched the skull into a ridge)
      if (fa && fm && y >= 1.56 && (y < 1.61 || y > 1.72)) hf = ((fa[1] - fa[0]) - (fm[1] - fm[0])) / 2 / ppm;
    }
    rows.push({ y: +y.toFixed(3), front: fr, back: bk, half: hf });
  }
  // the crown: in profile, over the front of the skull (6-9 cm ahead of the head's middle), where the hair lies flat:
  // beside the topknot (front view) or at the tie (behind) the art's top is the bun, not the head
  const topAt = (m: Uint8Array, W: number, c: number) => { for (let r = 0; r < SH.sole; r++) if (m[r * W + c]) return r; return SH.sole; };
  const cols = [0.06, 0.075, 0.09].map((dz) => cSide - Math.round(dz * ppm));
  const top = cols.reduce((acc, c) => acc + topAt(sideSkull, side.W, c) - topAt(side.A, side.W, c), 0) / cols.length / ppm;
  // a 5-row median against stray strands, then clamped: no row moves more than 2 cm a pass
  const med = (k: 'front' | 'back' | 'half') => rows.map((_, i) => { const a = rows.slice(Math.max(0, i - 2), i + 3).map((r) => r[k]).sort((p, q) => p - q); return a[a.length >> 1]; });
  const F = med('front'), B = med('back'), Hh = med('half');
  const cl = (v: number) => Math.max(-0.02, Math.min(0.02, v));
  return { rows: rows.map((r, i) => ({ y: r.y, front: cl(F[i]), back: cl(B[i]), half: cl(Hh[i]) })), top: cl(top) };
}

// ---- the art's own parts (cut by SAM in a --parts run, then reused) ------------------------------------------------
const artParts = new Map<string, Uint8Array>(); // `${view}:${part}` -> mask in the view's frame
for (const v of ['front', 'side', 'back'] as ViewName[]) for (const name of PARTS) {
  const f = path.join(outDir, 'parts', `${v}_${name}_art.png`);
  // (a cut the part scorer doubted is left out: it would steer the fit toward SAM's mistake)
  if (!fs.existsSync(f) || fs.existsSync(f.replace(/\.png$/, '.unreliable'))) continue;
  const png = PNG.sync.read(fs.readFileSync(f)), m = new Uint8Array(png.width * png.height);
  for (let i = 0; i < m.length; i++) m[i] = png.data[i * 4] > 127 ? 1 : 0;
  artParts.set(`${v}:${name}`, m);
}
/** How far (px, sideways) one model part stands from the art's, in a rendered view: a held staff that misses the art's
 * entirely has an IoU of 0 at every nearby pose, so the fit needs this to find its way; null when the art's part isn't cut. */
function partOffset(r: ReturnType<typeof render>, v: ViewName, name: string, shift: number): number | null {
  const A = artParts.get(`${v}:${name}`); if (!A) return null;
  const p = PARTS.indexOf(name);
  let ax = 0, an = 0, mx = 0, mn = 0;
  for (let y = 0; y < r.H; y++) for (let x = 0; x < r.W; x++) {
    const i = y * r.W + x;
    if (A[i]) { ax += x; an++; }
    if (r.partId[i] === p) { mx += x + shift; mn++; }
  }
  return an && mn ? Math.abs(ax / an - mx / mn) : null;
}
/** How well one model part overlaps the art's (IoU), in a rendered view; null when the art's part isn't cut yet. */
function partIoU(r: ReturnType<typeof render>, v: ViewName, name: string, shift: number): number | null {
  const A = artParts.get(`${v}:${name}`); if (!A) return null;
  const p = PARTS.indexOf(name);
  let inter = 0, uni = 0;
  for (let y = 0; y < r.H; y++) for (let x = 0; x < r.W; x++) {
    const i = y * r.W + x, mx = x - shift;
    const m = mx >= 0 && mx < r.W && r.partId[y * r.W + mx] === p ? 1 : 0;
    if (m && A[i]) inter++; if (m || A[i]) uni++;
  }
  return uni ? inter / uni : 0;
}

// where the staff hand was in the last posing (world y, m), and where a staff is gripped: forgeBuild's STAFF.grip
// (1.2 m up from its foot, standing on the ground). The art grips it there; a fit that only matched the staff's outline
// let the hand drop to the waist (the staff, stood under the hand, still lands on the art's), so the fit holds the hand
// to the grip too
let holdY = NaN;
const STAFF_GRIP = 1.2;

// ---- the art's pose, fitted ---------------------------------------------------------------------------------------
// arms hang from the A (rotate about the body's forward axis), elbows bend a little, legs stand apart. A figure that
// holds a staff (a quill_staff node) gets its own right arm: forward and bent at the elbow, as a staff is held.
type Pose = { arm: number; armFwd: number; elbow: number; leg: number; stagger?: number; legFwd?: number; rArm?: number; rArmFwd?: number; rElbow?: number };
function poseOf(p: Pose) {
  const o: Record<string, number[]> = {};
  for (const sx of [1, -1]) {
    const s = sx > 0 ? 'Left' : 'Right';
    const R = sx < 0 && p.rArm !== undefined;
    const arm = R ? p.rArm! : p.arm, fwd = R ? p.rArmFwd ?? p.armFwd : p.armFwd, elbow = R ? p.rElbow ?? p.elbow : p.elbow;
    o[`${s}Arm`] = qmul(qaxis([1, 0, 0], -fwd), qaxis([0, 0, 1], -sx * arm));
    // the elbow bends about its real hinge (found in worlds(): across the upper arm and the body's forward), so the
    // forearm folds forward and up; the forearm bone's own x axis lies sideways on this rig and swung it out flat
    o[`__elbow:${s}`] = [elbow];
    // stagger: the near (left) leg forward and the far one back, as a turnaround's profile often stands
    // legFwd: both legs forward of the torso together (the figure's weight a little back), feet kept flat
    const st = sx * (p.stagger ?? 0) + (p.legFwd ?? 0);
    o[`${s}UpLeg`] = qmul(qaxis([1, 0, 0], -st), qaxis([0, 0, 1], sx * p.leg));
    o[`${s}Foot`] = qmul(qaxis([0, 0, 1], -sx * p.leg), qaxis([1, 0, 0], st));
  }
  return o;
}
const HOLDS_STAFF = gltf.nodes.some((n: { name?: string }) => n.name === 'quill_staff');
function fitPose(): Pose {
  let p: Pose = { arm: 0.66, armFwd: 0.0, elbow: 0.15, leg: 0.06, stagger: 0, legFwd: 0 };
  // a staff is held in front of the body, the elbow bent near a right angle: start there and let the search settle it
  if (HOLDS_STAFF) p = { ...p, rArm: 0.55, rArmFwd: 0.35, rElbow: 1.2 };
  const iouOf = (q: Pose) => {
    const tris = posedTris(poseOf(q));
    let s = 0;
    // the whole figure, and the arms against the art's own arms (they decide the pose; a figure IoU barely feels them);
    // a held staff too: where the hand is decides where it stands
    for (const v of ['front', 'side'] as ViewName[]) {
      const r = render(tris, v); const sc = score(r, v, false);
      s += sc.regions.torso.iou + sc.regions.legs.iou + 2 * (partIoU(r, v, 'arms', sc.shift) ?? 0);
      if (HOLDS_STAFF) {
        s += 2 * (partIoU(r, v, 'staff', sc.shift) ?? 0);
        // and nearer is better, before it overlaps at all (0 px off: +0.5; 150 px or more: 0)
        const off = partOffset(r, v, 'staff', sc.shift);
        if (off !== null) s += 0.5 * Math.max(0, 1 - off / 150);
      }
    }
    // the hand at the staff's grip: 10 cm off costs about as much as a part's IoU falling 0.4
    if (HOLDS_STAFF && Number.isFinite(holdY)) s -= 4 * Math.abs(holdY - STAFF_GRIP);
    return s;
  };
  let best = iouOf(p);
  // the staff arm can fold two ways that both put the fist at the staff from the front (upper arm forward and the
  // elbow open, or upper arm down and the elbow shut): a step-by-step search keeps whichever it starts in, so first
  // try a coarse grid of the two and start from the best
  if (HOLDS_STAFF) {
    for (const fwd of [0, 0.2, 0.4, 0.6, 0.8]) for (const el of [0.8, 1.1, 1.4, 1.7, 2.0, 2.3]) {
      const q = { ...p, rArmFwd: fwd, rElbow: el }, sc = iouOf(q);
      if (sc > best) { best = sc; p = q; }
    }
  }
  const steps: [keyof Pose, number][] = [['arm', 0.08], ['leg', 0.03], ['stagger', 0.05], ['legFwd', 0.04], ['armFwd', 0.1], ['elbow', 0.12]];
  if (HOLDS_STAFF) steps.push(['rArm', 0.08], ['rArmFwd', 0.12], ['rElbow', 0.15]);
  for (let round = 0; round < 2; round++) for (const [k, d] of steps) for (const dir of [1, -1]) {
    for (let tries = 0; tries < 3; tries++) {
      const q = { ...p, [k]: (p[k] as number) + dir * d / (round + 1) };
      const s = iouOf(q);
      if (s > best) { best = s; p = q; } else break;
    }
  }
  return p;
}

/**
 * Each untextured material's base colour as the art paints it: wherever the material shows in a view and the art has
 * the figure at the same pixel, the art's colour divided by this render's shading, the median over every view.
 */
function calibrate(tris: Tri[]) {
  const samples = new Map<number, number[][]>();
  for (const v of ['front', 'side', 'back'] as ViewName[]) {
    const r = render(tris, v), { x0 } = VIEWS[v], s = shiftBest(r.mask, r.W, x0);
    for (let y = 0; y < r.H; y += 2) for (let x = 0; x < r.W; x += 2) {
      const i = y * r.W + x, m = r.matId[i];
      if (m < 0) continue;
      // inside both figures, away from either outline (a pixel off the edge is the other part or the background)
      let inside = true;
      for (const [ox, oy] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) { const j = (y + oy) * r.W + x + ox; const ax = x0 + x + ox + s; if (!r.mask[j] || r.matId[j] !== m || !artMask[(y + oy) * SW + ax]) inside = false; }
      if (!inside) continue;
      const ai = (y * SW + x0 + x + s) * 4;
      const lin = [0, 1, 2].map((k) => srgbToLin(S[ai + k] / 255) / r.shadeOf[i]);
      if (!samples.has(m)) samples.set(m, []);
      samples.get(m)!.push(lin);
    }
  }
  const out: Record<string, { color: number[]; samples: number }> = {};
  for (const [m, list] of samples) {
    if (list.length < 150) continue;
    const med = [0, 1, 2].map((k) => { const a = list.map((c) => c[k]).sort((p, q) => p - q); return +a[a.length >> 1].toFixed(4); });
    out[gltf.materials[m].name] = { color: med, samples: list.length };
  }
  return out;
}

const t0 = Date.now();
// --fast: the last fitted pose, shape only, no images (the armour fit runs this many times)
const FAST = args.includes('--fast');
const lastPose = (() => { try { return JSON.parse(fs.readFileSync(path.join(outDir, 'fidelity.json'), 'utf8')).pose; } catch { return null; } })();
// painting, cutting the parts and --reuse-pose take the pose the last full score fitted (the search takes minutes)
const REUSE = FAST || args.includes('--paint') || args.includes('--parts') || args.includes('--reuse-pose');
const pose = REUSE && lastPose && !args.includes('--refit-pose') ? lastPose : fitPose();
if (FAST) {
  const tr = posedTris(poseOf(pose));
  const out: Record<string, Record<string, unknown>> = {};
  for (const v of ['front', 'side', 'back'] as ViewName[]) {
    const rr = render(tr, v), r = score(rr, v, false);
    out[v] = Object.fromEntries(Object.entries(r.regions).map(([k, x]) => [k, { shape: x.shape, iou: x.iou, outlineMm: x.outlineMm }]));
    const parts: Record<string, number> = {};
    for (const name of PARTS) { const q = partIoU(rr, v, name, r.shift); if (q !== null) parts[name] = +q.toFixed(3); }
    (out[v] as Record<string, unknown>).parts = parts;
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}
if (args.includes('--parts')) {
  const { scoreParts } = await import('./forgeParts');
  const posedT = posedTris(poseOf(pose));
  const views = (['front', 'side', 'back'] as ViewName[]).map((v) => { const r = render(posedT, v); return { name: v, r, shift: shiftBest(r.mask, r.W, VIEWS[v].x0), x0: VIEWS[v].x0, x1: VIEWS[v].x1 }; });
  const res = scoreParts(views, { W: SW, H: SHh, data: S, mask: artMask }, PARTS, ppm, outDir);
  fs.writeFileSync(path.join(outDir, 'parts.json'), JSON.stringify(res, null, 2));
  // per part across the views: IoU (weighted by how much of it each view shows), outline, colour
  const table = PARTS.map((name) => {
    const rows = Object.values(res).map((v) => (v as Record<string, { iou: number; outlineMm: number; deltaE: number; area: number; reliable: boolean }>)[name]).filter((r) => r && r.reliable);
    const w = rows.reduce((a, r) => a + r.area, 0) || 1;
    const avg = (k: 'iou' | 'outlineMm' | 'deltaE') => rows.reduce((a, r) => a + r[k] * r.area, 0) / w;
    return { name, views: rows.length, iou: avg('iou'), outlineMm: avg('outlineMm'), deltaE: avg('deltaE') };
  }).filter((r) => r.views);
  console.log('part        IoU    outline   ΔE    (front / side / back IoU; ? = SAM cut doubted, left out)');
  for (const r of table) console.log(`${r.name.padEnd(10)} ${(r.iou * 100).toFixed(1).padStart(5)}%  ${r.outlineMm.toFixed(1).padStart(6)} mm  ${r.deltaE.toFixed(1).padStart(5)}   ${['front', 'side', 'back'].map((v) => { const x = res[v]?.[r.name]; return !x ? '-' : x.reliable ? (x.iou * 100).toFixed(0) : '?'; }).join(' / ')}`);
  for (const [v, rows] of Object.entries(res)) for (const [name, x] of Object.entries(rows)) if (!x.reliable) console.log(`  ? ${v} ${name}: ${x.why}`);
  console.log(`images: ${outDir}/parts_<view>.png`);
  process.exit(0);
}
if (args.includes('--paint')) {
  const { paintFromSheet } = await import('./forgePaint');
  const posedT = posedTris(poseOf(pose));
  const views = (['front', 'side', 'back'] as ViewName[]).map((v) => { const r = render(posedT, v); return { name: v, r, shift: shiftBest(r.mask, r.W, VIEWS[v].x0), ...VIEWS[v] }; });
  const out = args[args.indexOf('--paint') + 1] ?? file;
  await paintFromSheet({ gltf, bin, acc, file, out, posedVerts, posedInstances, views, sheet: { W: SW, H: SHh, data: S, mask: artMask }, work: outDir });
  console.log(`painted from the turnaround -> ${out}`);
  process.exit(0);
}
const tris = posedTris(poseOf(pose));
if (args.includes('--debug-staff')) {
  const st = tris.filter((t) => PARTS[t.part] === 'staff');
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const t of st) for (let k = 0; k < 9; k++) { lo[k % 3] = Math.min(lo[k % 3], t.p[k]); hi[k % 3] = Math.max(hi[k % 3], t.p[k]); }
  console.log('staff tris', st.length, 'world lo', lo.map((x) => x.toFixed(3)), 'hi', hi.map((x) => x.toFixed(3)));
  for (const v of ['front', 'side'] as ViewName[]) {
    const V = VIEWS[v], a = V.proj(lo), b = V.proj(hi);
    const r = render(st, v); let n = 0; for (const m of r.mask) n += m;
    console.log(v, 'panel', V.x0, V.x1, 'cx', V.cx.toFixed(0), 'staff x', a[0].toFixed(0), b[0].toFixed(0), 'y', a[1].toFixed(0), b[1].toFixed(0), 'rendered px', n);
  }
  process.exit(0);
}
if (args.includes('--calibrate')) {
  const cal = calibrate(tris);
  fs.writeFileSync(path.join(outDir, 'materials.json'), JSON.stringify(cal, null, 2));
  console.log('materials from the art:', Object.entries(cal).map(([k, v]) => `${k} ${v.color.map((c) => c.toFixed(3)).join(',')} (${v.samples})`).join('; '));
}
const report: Record<string, ReturnType<typeof score>> = {};
// FORGE_YAW_FIT=<deg>: a turntable's frames are only roughly at their angles (it eases): each panel's yaw searched ±deg
if (process.env.FORGE_YAW_FIT && Object.keys(YAW_OF).length) {
  const R = Number(process.env.FORGE_YAW_FIT);
  for (const v of ['front', 'side', 'back'] as ViewName[]) {
    const base = YAW_OF[v]; let best = base, bestS = -1;
    for (let d = -R; d <= R; d += 5) { YAW_OF[v] = base + d; const r = score(render(tris, v), v, false).regions; const sh = Object.values(r).reduce((a, q) => a + q.shape, 0); if (sh > bestS) { bestS = sh; best = base + d; } }
    YAW_OF[v] = best;
  }
  console.log(`yaw fitted: ${JSON.stringify(YAW_OF)}`);
}
for (const v of ['front', 'side', 'back'] as ViewName[]) report[v] = score(render(tris, v), v, true);
{
  const headZ = (() => { const W0 = worlds({}); const h = byName.get('Head'); return h === undefined ? 0.02 : W0[h][14]; })();
  const skullOnly = render(tris.filter((t) => !t.tail), 'side');
  const sh = report.side.shift;
  const skull = new Uint8Array(skullOnly.W * skullOnly.H); // in the same frame as report.side (the shift is the art's)
  skull.set(skullOnly.mask); void sh;
  const prof = headProfile(report.side, report.front, headZ, skull);
  fs.writeFileSync(path.join(outDir, 'profile.json'), JSON.stringify(prof, null, 2));
  if (args.includes('--update-warp')) {
    // damped: each pass takes 80% of what it measured, so the loop settles instead of ringing
    const old: HeadWarp = loadHeadWarp() ?? { step: 0.01, rows: prof.rows.map((r) => ({ y: r.y, front: 0, back: 0, half: 0 })), top: 0, passes: 0 };
    const next: HeadWarp = {
      step: 0.01, passes: old.passes + 1, top: +(old.top + 0.8 * prof.top).toFixed(4),
      rows: old.rows.map((r, i) => ({ y: r.y, front: +(r.front + 0.8 * prof.rows[i].front).toFixed(4), back: +(r.back + 0.8 * prof.rows[i].back).toFixed(4), half: +(r.half + 0.8 * prof.rows[i].half).toFixed(4) })),
    };
    fs.writeFileSync(HEAD_WARP_FILE, JSON.stringify(next, null, 2));
    console.log(`head warp pass ${next.passes}: crown ${(prof.top * 1000).toFixed(0)} mm, front ${(Math.max(...prof.rows.map((r) => Math.abs(r.front))) * 1000).toFixed(0)} mm, back ${(Math.max(...prof.rows.map((r) => Math.abs(r.back))) * 1000).toFixed(0)} mm, half ${(Math.max(...prof.rows.map((r) => Math.abs(r.half))) * 1000).toFixed(0)} mm (largest)`);
  }
}
// overall: shape and colour averaged, the head counting double (it is what people look at)
const WEIGHT: Record<string, number> = { head: 2, torso: 1, legs: 1 };
let sum = 0, wsum = 0;
const axes: Record<string, { shape: number; colour: number }> = {};
for (const [v, r] of Object.entries(report)) {
  let vs = 0, vc = 0, vw = 0;
  for (const [name, s] of Object.entries(r.regions)) { vs += s.shape * WEIGHT[name]; vc += s.colour * WEIGHT[name]; vw += WEIGHT[name]; }
  axes[v] = { shape: +(vs / vw).toFixed(3), colour: +(vc / vw).toFixed(3) };
  sum += vs + vc; wsum += 2 * vw;
}
const overall = +(sum / wsum).toFixed(3);
const views = Object.fromEntries(Object.entries(report).map(([v, r]) => [v, { shift: r.shift, regions: r.regions }]));
const result = { file, pose: Object.fromEntries(Object.entries(pose).map(([k, v]) => [k, +(v as number).toFixed(3)])), overall, axes, views, ms: Date.now() - t0 };
fs.writeFileSync(path.join(outDir, 'fidelity.json'), JSON.stringify(result, null, 2));
if (args.includes('--json')) console.log(JSON.stringify(result));
else {
  console.log(`fidelity ${(overall * 100).toFixed(1)}%  (pose ${JSON.stringify(result.pose)}, ${result.ms} ms)`);
  for (const [v, r] of Object.entries(report)) {
    console.log(`  ${v.padEnd(5)} shape ${(axes[v].shape * 100).toFixed(1)}%  colour ${(axes[v].colour * 100).toFixed(1)}%`);
    for (const [name, s] of Object.entries(r.regions)) console.log(`    ${name.padEnd(5)} IoU ${s.iou}  outline ${s.outlineMm} mm  ΔE ${s.deltaE}`);
  }
  console.log(`  images: ${outDir}`);
}
