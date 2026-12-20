/**
 * DEVELOPMENT: the Forge's code-built armour and period clothes (services/argilla/creature/wardrobe.ts buildKit) fitted
 * onto the avatar rig's own dressed body in the Character Designer, skinned to the rig's skeleton.
 *
 * The kit is built where the figure stands now (the sheet's A-pose, as the scorer and the art have it): the anatomy is
 * the rig's posed joints, the field is the posed body plus whatever the look already wears (so plates sit over cloth).
 * Each kit vertex takes the skin weights of the nearest worn vertex (rigid plates: their own joint at full weight) and
 * is carried back to the body's bind space through those bones, so it then moves with the rig like any garment.
 */
import * as THREE from 'three';
import { buildKit, trunkSection, reach, type Field, type MeshBuilder } from '../../services/argilla/creature/wardrobe';

type V3 = [number, number, number];
const FORGE_OF: Record<string, string> = {
  hips: 'Hips', spine: 'Spine', chest: 'Spine1', upperChest: 'Spine2', neck: 'Neck', head: 'Head', leftEye: 'LeftEye', rightEye: 'RightEye',
};
for (const [s, S] of [['left', 'Left'], ['right', 'Right']] as const) {
  Object.assign(FORGE_OF, {
    [`${s}Shoulder`]: `${S}Shoulder`, [`${s}UpperArm`]: `${S}Arm`, [`${s}LowerArm`]: `${S}ForeArm`, [`${s}Hand`]: `${S}Hand`,
    [`${s}UpperLeg`]: `${S}UpLeg`, [`${s}LowerLeg`]: `${S}Leg`, [`${s}Foot`]: `${S}Foot`, [`${s}Toes`]: `${S}ToeBase`,
    [`${s}ThumbMetacarpal`]: `${S}HandThumb1`, [`${s}ThumbProximal`]: `${S}HandThumb2`, [`${s}ThumbDistal`]: `${S}HandThumb3`,
  });
  for (const [f, F] of [['Index', 'Index'], ['Middle', 'Middle'], ['Ring', 'Ring'], ['Little', 'Pinky']]) {
    Object.assign(FORGE_OF, { [`${s}${f}Proximal`]: `${S}Hand${F}1`, [`${s}${f}Intermediate`]: `${S}Hand${F}2`, [`${s}${f}Distal`]: `${S}Hand${F}3` });
  }
}

export interface EraKitOpts { pieces: string[]; fit?: Record<string, number>; colors?: Record<string, string>; exclude?: RegExp; log?: (s: string) => void }

export async function attachKit(scene: THREE.Scene, o: EraKitOpts): Promise<string> {
  const log = o.log ?? ((s: string) => console.log(`[eraKit] ${s}`));
  let body: THREE.SkinnedMesh | null = null;
  scene.traverse((x) => { const k = x as THREE.SkinnedMesh; if (k.isSkinnedMesh && (!body || k.skeleton.bones.length > body.skeleton.bones.length || (k.skeleton.bones.length === body.skeleton.bones.length && k.geometry.getAttribute('position').count > body.geometry.getAttribute('position').count))) body = k; });
  if (!body) throw new Error('no skinned avatar');
  const B = body as THREE.SkinnedMesh;
  let root: THREE.Object3D = B; while (root.parent && root.parent !== scene) root = root.parent;
  // old kit from an earlier call goes
  const old: THREE.Object3D[] = []; root.traverse((x) => { if (/^kit:/.test(x.name)) old.push(x); }); old.forEach((x) => x.removeFromParent());
  root.updateMatrixWorld(true);
  const sk = B.skeleton, bones = sk.bones, boneIdx = new Map(bones.map((b, i) => [b, i] as const));
  const byNameIdx = new Map(bones.map((b, i) => [b.name, i] as const));
  const visible = (x: THREE.Object3D) => { for (let a: THREE.Object3D | null = x; a; a = a.parent) if (!a.visible) return false; return true; };

  // ---- the worn surface, posed, in world space (with each vertex's weights on the body skeleton) --------------------
  const pts: number[] = [], nrm: number[] = [], wJ: number[] = [], wW: number[] = [];
  const v = new THREE.Vector3();
  let srcCount = 0; const names: string[] = []; const starts: number[] = [];
  const srcOf = (i: number) => { let k = 0; while (k + 1 < starts.length && starts[k + 1] <= i) k++; return names[k]; };
  root.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh || !visible(m) || /^kit:/.test(m.name)) return;
    const nm = `${m.name} ${m.parent?.name ?? ''}`;
    if (/hair|brow|lash|tear|eye|teeth|tongue|card|beard/i.test(nm) || (o.exclude && o.exclude.test(nm))) return;
    const g = m.geometry, P = g.getAttribute('position'); if (!P || P.count < 30) return;
    const s = (m as THREE.SkinnedMesh).isSkinnedMesh ? m as THREE.SkinnedMesh : null;
    const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight');
    let rigid = -1; if (!s) for (let a: THREE.Object3D | null = m.parent; a; a = a.parent) { const i = boneIdx.get(a as THREE.Bone); if (i !== undefined) { rigid = i; break; } }
    const pos = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); if (g.index) tg.setIndex(g.index); tg.computeVertexNormals();
    const N = tg.getAttribute('normal');
    // some garments are wound inside out: their normals must point away from the body (the vertical axis through the
    // root) for the field's sign, or the kit snaps its cloth inside them
    let out = 0; const c0 = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
    for (let i = 0; i < P.count; i++) out += Math.sign(N.getX(i) * (pos[i * 3] - c0.x) + N.getZ(i) * (pos[i * 3 + 2] - c0.z));
    const flip = out < 0 ? -1 : 1;
    if (flip < 0) log(`flipped normals of ${m.name}`);
    starts.push(pts.length / 3);
    // only vertices a visible draw group uses (the body carries unreferenced and hidden-group vertices inside it)
    const used = new Uint8Array(P.count);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : P.count, materialIndex: 0 }];
    for (const gr of groups) {
      const mt = mats[gr.materialIndex ?? 0] as THREE.Material | undefined; if (mt && (!mt.visible || mt.opacity === 0)) continue;
      for (let k = gr.start; k < gr.start + gr.count; k++) used[g.index ? g.index.getX(k) : k] = 1;
    }
    for (let i = 0; i < P.count; i++) {
      if (!used[i] || Math.hypot(N.getX(i), N.getY(i), N.getZ(i)) < 0.5) continue;
      pts.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); nrm.push(N.getX(i) * flip, N.getY(i) * flip, N.getZ(i) * flip);
      for (let c = 0; c < 4; c++) {
        let j = 0, w = 0;
        if (s && SI && SW) { const bn = s.skeleton.bones[SI.getComponent(i, c)]; j = bn ? (boneIdx.get(bn) ?? byNameIdx.get(bn.name) ?? 0) : 0; w = SW.getComponent(i, c); }
        else if (c === 0) { j = Math.max(0, rigid); w = 1; }
        wJ.push(j); wW.push(w);
      }
    }
    srcCount++; names.push(`${m.name || m.parent?.name}(${P.count})`);
  });
  const NV = pts.length / 3;
  // the kit's frame: soles at y 0, the root's column at x = z = 0 (the root itself is not turned or scaled: checked below)
  let minY = Infinity; for (let i = 0; i < NV; i++) minY = Math.min(minY, pts[i * 3 + 1]);
  const rp = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  const rs = new THREE.Vector3().setFromMatrixScale(root.matrixWorld);
  const O: V3 = [rp.x, minY, rp.z];
  log(`worn surface: ${names.join(' ')}`);
  log(`worn surface: ${NV} verts from ${srcCount} meshes; root scale ${rs.toArray().map((q) => q.toFixed(3))}, soles ${minY.toFixed(3)}`);
  const P3 = new Float32Array(NV * 3); for (let i = 0; i < NV; i++) { P3[i * 3] = pts[i * 3] - O[0]; P3[i * 3 + 1] = pts[i * 3 + 1] - O[1]; P3[i * 3 + 2] = pts[i * 3 + 2] - O[2]; }

  // ---- spatial hash and the field ------------------------------------------------------------------------------------
  const CELL = 0.02, hash = new Map<number, number[]>();
  const key = (ix: number, iy: number, iz: number) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
  for (let i = 0; i < NV; i++) { const k = key(Math.floor(P3[i * 3] / CELL), Math.floor(P3[i * 3 + 1] / CELL), Math.floor(P3[i * 3 + 2] / CELL)); (hash.get(k) ?? hash.set(k, []).get(k)!).push(i); }
  const nearest = (x: number, y: number, z: number): [number, number] => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    let best = -1, bd = Infinity;
    for (let r = 1; r <= 30; r++) {
      for (let ix = cx - r; ix <= cx + r; ix++) for (let iy = cy - r; iy <= cy + r; iy++) for (let iz = cz - r; iz <= cz + r; iz++) {
        if (r > 1 && Math.max(Math.abs(ix - cx), Math.abs(iy - cy), Math.abs(iz - cz)) < r) continue;
        const l = hash.get(key(ix, iy, iz)); if (!l) continue;
        for (const i of l) { const dx = P3[i * 3] - x, dy = P3[i * 3 + 1] - y, dz = P3[i * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = i; } }
      }
      if (best >= 0 && Math.sqrt(bd) < (r - 1) * CELL) break;
    }
    return [best, Math.sqrt(bd)];
  };
  const field: Field = {
    d: (x, y, z) => {
      const [i, d] = nearest(x, y, z); if (i < 0) return 1;
      const dx = x - P3[i * 3], dy = y - P3[i * 3 + 1], dz = z - P3[i * 3 + 2];
      const along = dx * nrm[i * 3] + dy * nrm[i * 3 + 1] + dz * nrm[i * 3 + 2];
      // near the surface the plane through the nearest vertex (no vertex-spacing bumps); further out the true distance, signed
      return d < 0.025 ? along : Math.sign(along || 1) * d;
    },
    grad: (x, y, z) => {
      const h = 0.004, f = field.d;
      const g: V3 = [f(x + h, y, z) - f(x - h, y, z), f(x, y + h, z) - f(x, y - h, z), f(x, y, z + h) - f(x, y, z - h)];
      const l = Math.hypot(g[0], g[1], g[2]) || 1; return [g[0] / l, g[1] / l, g[2] / l];
    },
  };

  // ---- the anatomy, from the posed rig ---------------------------------------------------------------------------------
  const at = (b: THREE.Object3D): V3 => { const p = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld); return [p.x - O[0], p.y - O[1], p.z - O[2]]; };
  const boneOf = new Map<string, THREE.Bone>();
  for (const b of bones) { const f = FORGE_OF[b.name]; if (f && !boneOf.has(f)) boneOf.set(f, b); }
  const need = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  const miss = need.filter((n) => !boneOf.has(n)); if (miss.length) throw new Error(`rig lacks ${miss.join(', ')} (bones: ${bones.map((b) => b.name).join(' ')})`);
  const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const J = (n: string): V3 => at(boneOf.get(n)!);
  const height = (() => { let m = 0; for (let i = 0; i < NV; i++) m = Math.max(m, P3[i * 3 + 1]); return m; })();
  const kH = height / 1.74;
  const byName: Record<string, { name: string; parent: string | null; at: V3; tip: V3; radius: number }> = {};
  const tipOf: Record<string, string> = { Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head' };
  for (const S of ['Left', 'Right']) Object.assign(tipOf, { [`${S}Shoulder`]: `${S}Arm`, [`${S}Arm`]: `${S}ForeArm`, [`${S}ForeArm`]: `${S}Hand`, [`${S}UpLeg`]: `${S}Leg`, [`${S}Leg`]: `${S}Foot`, [`${S}Foot`]: `${S}ToeBase` });
  const put = (name: string, a: V3, tip: V3, parent: string | null, radius = 0.05) => { byName[name] = { name, parent, at: a, tip, radius }; };
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck']) put(n, J(n), J(tipOf[n]), null, 0.12 * kH);
  const head = J('Head');
  put('Head', head, [head[0], head[1] + 0.2 * kH, head[2]], 'Neck', 0.09 * kH);
  for (const S of ['Left', 'Right'] as const) {
    const sx = S === 'Left' ? 1 : -1;
    put(`${S}Eye`, boneOf.has(`${S}Eye`) ? J(`${S}Eye`) : [head[0] + sx * 0.032 * kH, head[1] + 0.075 * kH, head[2] + 0.075 * kH], [0, 0, 0], 'Head', 0.012);
    for (const n of ['Shoulder', 'Arm', 'ForeArm', 'UpLeg', 'Leg']) put(`${S}${n}`, J(`${S}${n}`), J(tipOf[`${S}${n}`]), null, (/Leg/.test(n) ? 0.07 : 0.045) * kH);
    put(`${S}ArmTwist`, lerp(J(`${S}Arm`), J(`${S}ForeArm`), 0.5), J(`${S}ForeArm`), `${S}Arm`, 0.045 * kH);
    put(`${S}ForeArmTwist`, lerp(J(`${S}ForeArm`), J(`${S}Hand`), 0.5), J(`${S}Hand`), `${S}ForeArm`, 0.035 * kH);
    const hand = J(`${S}Hand`), along = (() => { const d = [hand[0] - J(`${S}ForeArm`)[0], hand[1] - J(`${S}ForeArm`)[1], hand[2] - J(`${S}ForeArm`)[2]]; const l = Math.hypot(d[0], d[1], d[2]); return d.map((q) => q / l) as V3; })();
    const mid = boneOf.has(`${S}HandMiddle1`) ? J(`${S}HandMiddle1`) : [hand[0] + along[0] * 0.09 * kH, hand[1] + along[1] * 0.09 * kH, hand[2] + along[2] * 0.09 * kH] as V3;
    put(`${S}Hand`, hand, [mid[0] + along[0] * 0.09 * kH, mid[1] + along[1] * 0.09 * kH, mid[2] + along[2] * 0.09 * kH], `${S}ForeArm`, 0.03 * kH);
    for (const F of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (const k of [1, 2, 3]) {
      const n = `${S}Hand${F}${k}`, a = boneOf.has(n) ? J(n) : lerp(hand, mid, 0.5 + k * 0.3);
      const t = boneOf.has(`${S}Hand${F}${k + 1}`) ? J(`${S}Hand${F}${k + 1}`) : [a[0] + along[0] * 0.025 * kH, a[1] + along[1] * 0.025 * kH, a[2] + along[2] * 0.025 * kH] as V3;
      put(n, a, t, `${S}Hand`, 0.009);
    }
    const foot = J(`${S}Foot`), toe = boneOf.has(`${S}ToeBase`) ? J(`${S}ToeBase`) : [foot[0], 0.02, foot[2] + 0.14 * kH] as V3;
    put(`${S}Foot`, foot, toe, `${S}Leg`, 0.04 * kH);
    put(`${S}ToeBase`, toe, [toe[0], toe[1], toe[2] + 0.06 * kH], `${S}Foot`, 0.03 * kH);
  }
  // the face landmarks the kit reads (9: between the brows, 10: the top of the forehead, 152: chin, 234/454: the cheeks' sides)
  const face: V3[] = Array.from({ length: 478 }, () => [head[0], head[1] + 0.08 * kH, head[2] + 0.05 * kH] as V3);
  const frontAt = (y: number, x = 0): number => { let z = -Infinity; for (let i = 0; i < NV; i++) if (Math.abs(P3[i * 3 + 1] - y) < 0.006 && Math.abs(P3[i * 3] - x) < 0.012 && P3[i * 3 + 2] > head[2] - 0.05) z = Math.max(z, P3[i * 3 + 2]); return Number.isFinite(z) ? z : head[2] + 0.09 * kH; };
  const browY = head[1] + 0.085 * kH, topY = head[1] + 0.135 * kH, chinY = head[1] - 0.02 * kH;
  face[9] = [head[0], browY, frontAt(browY)]; face[10] = [head[0], topY, frontAt(topY) - 0.005]; face[152] = [head[0], chinY, frontAt(chinY)];
  const sideX = (y: number, sx: number) => { let x = 0; for (let i = 0; i < NV; i++) if (Math.abs(P3[i * 3 + 1] - y) < 0.008 && Math.abs(P3[i * 3 + 2] - head[2]) < 0.06) x = sx > 0 ? Math.max(x, P3[i * 3]) : Math.min(x, P3[i * 3]); return x; };
  face[454] = [sideX(browY - 0.02, 1), browY - 0.02, head[2] + 0.04]; face[234] = [sideX(browY - 0.02, -1), browY - 0.02, head[2] + 0.04];
  const grip = Object.fromEntries((['Left', 'Right'] as const).map((S) => {
    const h = byName[`${S}Hand`], a = h.at, t = h.tip, sx = S === 'Left' ? 1 : -1;
    return [S, { at: lerp(a, t, 0.45), axis: [0, 0, 1] as V3, palm: [-sx, 0, 0] as V3 }];
  }));
  const anatomy = { tune: { height } as never, bones: Object.values(byName), byName, muscles: [], parts: [], capsules: [], face, headXf: (p: V3) => p, faceShell: { points: [], indices: [], thickness: 0 }, grip } as never;
  log(`joints: ${['Hips','Spine2','Neck','Head','LeftArm','LeftHand','LeftUpLeg','LeftLeg','LeftFoot'].map((n) => `${n} ${byName[n].at.map((q) => q.toFixed(2)).join(',')}`).join(' | ')}`);
  { const hy: number[] = []; for (let i = 0; i < NV; i++) hy.push(P3[i * 3 + 1]); hy.sort((a, b) => a - b); log(`surface y p50 ${hy[NV >> 1].toFixed(3)} p99 ${hy[Math.floor(NV * 0.99)].toFixed(3)} p999 ${hy[Math.floor(NV * 0.999)].toFixed(3)}`); }
  log(`anatomy: height ${height.toFixed(3)} m, ${Object.keys(byName).length} joints, brow ${face[9].map((q) => q.toFixed(3))}`);

  { const [i, d] = nearest(0, 1.2 * kH, 0); log(`centre nearest #${i} at ${[P3[i*3],P3[i*3+1],P3[i*3+2]].map((q)=>q.toFixed(3))} n ${[nrm[i*3],nrm[i*3+1],nrm[i*3+2]].map((q)=>q.toFixed(2))} dist ${d.toFixed(3)} src ${srcOf(i)}`); }
  for (const yy of [1.0, 1.15, 1.3]) { const y = yy * kH; const sc = trunkSection(field, y); log(`section y ${y.toFixed(2)}: cz ${sc.cz.toFixed(3)} r(0) ${sc.radius(0).toFixed(3)} r(90) ${sc.radius(Math.PI / 2).toFixed(3)} r(270) ${sc.radius(Math.PI * 1.5).toFixed(3)}; d(0,y,0) ${field.d(0, y, 0).toFixed(3)} d(0,y,0.3) ${field.d(0, y, 0.3).toFixed(3)} reachF ${reach(field, [0, y, 0], [0, 0, 1]).toFixed(3)}`); }
  // ---- the kit ------------------------------------------------------------------------------------------------------
  const t0 = performance.now();
  const kit = buildKit(anatomy, field, o.pieces, o.fit ?? {});
  log(`kit ${o.pieces.join(',')} built in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${kit.pieces.map((p) => p.id).join(', ')}`);
  const parentOf = new Map(kit.bones.map((b) => [b.name, b.parent] as const));
  const jointIdx = (n: string): number => {
    for (let k = n, i = 0; k && i < 20; k = parentOf.get(k) ?? '', i++) {
      const b = [...boneOf.entries()].find(([f]) => f === k)?.[1]; if (b) return boneIdx.get(b)!;
      const tw = k.replace(/Twist$/, ''); if (tw !== k && boneOf.has(tw)) return boneIdx.get(boneOf.get(tw)!)!;
      if (/^(Left|Right)Eye$/.test(k)) return boneIdx.get(boneOf.get('Head')!)!;
    }
    return -1;
  };
  // ---- to the rig: bind space through each vertex's bones -----------------------------------------------------------
  const boneMat = bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[i]));
  const bindInv = B.bindMatrixInverse.clone();
  // ---- the kit's spring chains (sode, kusazuri) as real bones under the rig bone they hang from -----------------------
  // Folded into that rig bone (as before 12-20) every lame rode rigid on the shoulder or hips: no swing, no flex. Each
  // spring bone is bound so that at rest it moves exactly as its rig anchor (boneMat equal), and the game's SpringBones
  // (forgeRig, from extras.forge the export writes) swings it from there.
  // Each kusazuri/sode is one rigid panel (bound to its chain's first bone, below), so its chain is cut to two bones: the
  // pivot at the lacing and a tip at the panel's foot, its child. The pivot's segment is then the whole plate (~25 cm), a
  // pendulum the thigh capsule can push; with every lame a bone the pivot's segment was 5 cm and the leg never met it.
  const pend = (c: { bones: string[] }) => (c.bones.length > 2 ? [c.bones[0], c.bones[c.bones.length - 1]] : c.bones);
  const springNames = new Set(kit.springs.flatMap((c) => pend(c)));
  const tipParent = new Map(kit.springs.filter((c) => c.bones.length > 2).map((c) => [c.bones[c.bones.length - 1], c.bones[0]] as const));
  const kitBone = new Map<string, THREE.Bone>(), kitAnchor = new Map<string, number>();
  for (const kb0 of kit.bones) {
    if (!springNames.has(kb0.name)) continue;
    const kb = tipParent.has(kb0.name) ? { ...kb0, parent: tipParent.get(kb0.name)! } : kb0;
    const pk = kitBone.get(kb.parent), anchor = pk ? kitAnchor.get(kb.parent)! : jointIdx(kb.parent);
    if (anchor < 0) continue;
    const parent = pk ?? bones[anchor];
    parent.updateMatrixWorld(true);
    const nb = new THREE.Bone(); nb.name = kb.name;
    nb.position.copy(parent.worldToLocal(new THREE.Vector3(kb.at[0] + O[0], kb.at[1] + O[1], kb.at[2] + O[2])));
    parent.add(nb); nb.updateMatrixWorld(true);
    kitBone.set(kb.name, nb); kitAnchor.set(kb.name, anchor);
  }
  const kitList = [...kitBone.values()];
  const kitInv = kitList.map((nb) => new THREE.Matrix4().copy(nb.matrixWorld).invert().multiply(boneMat[kitAnchor.get(nb.name)!]));
  const kitSkel = new THREE.Skeleton([...bones, ...kitList], [...sk.boneInverses, ...kitInv]);
  const boneMatAll = [...boneMat, ...kitList.map((nb) => boneMat[kitAnchor.get(nb.name)!])];
  const kitJoint = new Map(kitList.map((nb, i) => [nb.name, bones.length + i] as const));
  const group = new THREE.Group(); group.name = 'kit:root';
  // the chains that made it, for the game export (scripts/avatar/.sayoExport.tmp.ts rebuildSkinned → extras.forge)
  group.userData.kitSprings = kit.springs.map((c) => ({ ...c, bones: pend(c) })).filter((c) => c.bones.every((n) => kitBone.has(n)));
  B.parent!.add(group); group.position.copy(B.position); group.quaternion.copy(B.quaternion); group.scale.copy(B.scale);
  const COLORS = o.colors ?? {};
  let made = 0, rigidV = 0, clothV = 0;
  const addMesh = (mat: string, mb: MeshBuilder, rigid: boolean, kind: string) => {
    if (!mb.count || !mb.idx.length) return;
    const n = mb.count, posB = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const M = new THREE.Matrix4(), tmp = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const x = mb.pos[i * 3], y = mb.pos[i * 3 + 1], z = mb.pos[i * 3 + 2];
      // a tasset or a sode is its lames laced tight into one stiff panel that swings from the cords at its top: every lame
      // rides the chain's first bone (bending lame by lame rippled them like cloth)
      const panel = mb.bone[i]?.replace(/^((?:Kusazuri\d+|Sode[LR]))_\d+$/, '$1_0');
      const j = rigid ? (kitJoint.get(panel) ?? jointIdx(mb.bone[i])) : -1;
      if (j >= 0) { si[i * 4] = j; sw[i * 4] = 1; rigidV++; }
      else {
        const [q] = nearest(x, y, z);
        let tot = 0; for (let c = 0; c < 4; c++) { si[i * 4 + c] = wJ[q * 4 + c]; sw[i * 4 + c] = wW[q * 4 + c]; tot += sw[i * 4 + c]; }
        if (tot > 0) for (let c = 0; c < 4; c++) sw[i * 4 + c] /= tot; else { si[i * 4] = boneIdx.get(boneOf.get('Hips')!)!; sw[i * 4] = 1; }
        clothV++;
      }
      // posed world = Σ w (bone · inverse) · bindMatrix · v  →  v = bindMatrix⁻¹ · (Σ w …)⁻¹ · world
      M.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let c = 0; c < 4; c++) { const w = sw[i * 4 + c]; if (!w) continue; tmp.copy(boneMatAll[si[i * 4 + c]]); for (let e = 0; e < 16; e++) M.elements[e] += tmp.elements[e] * w; }
      p.set(x + O[0], y + O[1], z + O[2]).applyMatrix4(M.invert()).applyMatrix4(bindInv);
      posB[i * 3] = p.x; posB[i * 3 + 1] = p.y; posB[i * 3 + 2] = p.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(posB, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(mb.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(mb.idx); g.computeVertexNormals();
    const col = COLORS[mat] ?? COLORS[kind] ?? (rigid ? '#5a5650' : '#6a5a48');
    const m = new THREE.MeshStandardMaterial({ color: col, roughness: rigid ? 0.55 : 0.85, metalness: rigid && /steel|iron|mail|plate|helm|kabuto|boss|rim/i.test(mat) ? 0.6 : 0, side: THREE.DoubleSide });
    m.name = mat;
    const sm = new THREE.SkinnedMesh(g, m); sm.name = `kit:${kind}:${mat}`;
    sm.bind(kitSkel, B.bindMatrix); sm.frustumCulled = false; sm.castShadow = true;
    group.add(sm); made++;
  };
  for (const [mat, mb] of kit.armour) addMesh(mat, mb, true, 'armour');
  for (const [mat, mb] of kit.kabuto) addMesh(mat, mb, true, 'kabuto');
  for (const [mat, mb] of kit.cloth) addMesh(mat, mb, false, 'cloth');
  // under a kabuto the hair is bound up inside the bowl (a topknot stood up through its crown): only the scalp tint stays
  let hid = 0;
  if (o.pieces.includes('kabuto')) root.traverse((x) => { if ((x as THREE.Mesh).isMesh && /^hair[:_](?!scalp)/i.test(x.name)) { x.visible = false; hid++; } });
  if (hid) log(`kabuto: ${hid} hair meshes hidden under the bowl`);
  root.updateMatrixWorld(true);
  const msg = `kit on the rig: ${made} meshes (${rigidV} rigid verts, ${clothV} cloth verts), ${kitList.length} spring bones in ${group.userData.kitSprings.length} chains`;
  log(msg);
  return msg;
}

/** Held and worn props (kite/round shield on the left forearm, scabbard at the left hip, staff/spear in the right hand),
 *  built where the figure stands now and bound rigidly to one bone each. */
export interface EraProp { type: 'kiteShield' | 'roundShield' | 'backShield' | 'helmet' | 'jingasa' | 'basket' | 'bucket' | 'box' | 'mallet' | 'scabbard' | 'staff' | 'spear' | 'axe'; side?: 'Left' | 'Right'; size?: number; length?: number; tilt?: number; out?: number; down?: number; fwd?: number; yaw?: number; color?: string; name?: string }
export function attachProps(scene: THREE.Scene, props: EraProp[]): string {
  let body: THREE.SkinnedMesh | null = null;
  scene.traverse((x) => { const k = x as THREE.SkinnedMesh; if (k.isSkinnedMesh && !/^kit:/.test(k.name) && (!body || k.skeleton.bones.length > body.skeleton.bones.length || (k.skeleton.bones.length === body.skeleton.bones.length && k.geometry.getAttribute('position').count > body.geometry.getAttribute('position').count))) body = k; });
  const B = body as unknown as THREE.SkinnedMesh; const sk = B.skeleton;
  let root: THREE.Object3D = B; while (root.parent && root.parent !== scene) root = root.parent;
  const old: THREE.Object3D[] = []; root.traverse((x) => { if (/^prop:/.test(x.name)) old.push(x); }); old.forEach((x) => x.removeFromParent());
  root.updateMatrixWorld(true);
  const bone = (n: string) => sk.bones.find((b) => b.name === n)!;
  const P = (n: string) => new THREE.Vector3().setFromMatrixPosition(bone(n).matrixWorld);
  const group = new THREE.Group(); group.name = 'prop:root';
  B.parent!.add(group); group.position.copy(B.position); group.quaternion.copy(B.quaternion); group.scale.copy(B.scale);
  const done: string[] = [];
  for (const p of props) {
    const sd = p.side ?? (['staff', 'spear', 'axe', 'bucket', 'box', 'mallet'].includes(p.type) ? 'Right' : 'Left'), s = sd.toLowerCase(), sx = sd === 'Left' ? 1 : -1;
    let g: THREE.BufferGeometry, bn: string;
    const M = new THREE.Matrix4();
    if (p.type === 'kiteShield' || p.type === 'roundShield') {
      const el = P(`${s}LowerArm`), wr = P(`${s}Hand`), along = wr.clone().sub(el).normalize();
      const L = p.size ?? (p.type === 'kiteShield' ? 0.86 : 0.84), W = p.type === 'kiteShield' ? L * 0.62 : L;
      const shape = new THREE.Shape();
      if (p.type === 'kiteShield') { shape.moveTo(-W / 2, L * 0.38); shape.quadraticCurveTo(0, L * 0.46, W / 2, L * 0.38); shape.quadraticCurveTo(W * 0.5, -L * 0.1, 0, -L * 0.62); shape.quadraticCurveTo(-W * 0.5, -L * 0.1, -W / 2, L * 0.38); }
      else shape.absarc(0, 0, L / 2, 0, Math.PI * 2, false);
      g = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.01, bevelSegments: 1, curveSegments: 24 });
      g.translate(0, 0, -0.012);
      // the shield's face looks outward (+x on the left arm), its long axis along the forearm, the top a little forward
      const yAxis = along.clone().negate().lerp(new THREE.Vector3(0, 1, 0), p.tilt ?? 0.6).normalize(), zAxis = new THREE.Vector3(sx, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), sx * (p.yaw ?? 0.35));
      zAxis.sub(yAxis.clone().multiplyScalar(zAxis.dot(yAxis))).normalize();
      const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis);
      const c = el.clone().lerp(wr, 0.55).add(zAxis.clone().multiplyScalar(p.out ?? 0.07)).add(yAxis.clone().multiplyScalar(-(p.down ?? 0.05)));
      M.makeBasis(xAxis, yAxis, new THREE.Vector3().crossVectors(xAxis, yAxis)).setPosition(c);
      bn = `${s}LowerArm`;
    } else if (p.type === 'backShield') {
      // a round shield slung on the back, its face looking behind, a little under the shoulders
      const ch = P('upperChest'), L = p.size ?? 0.84;
      const shape = new THREE.Shape(); shape.absarc(0, 0, L / 2, 0, Math.PI * 2, false);
      g = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.01, bevelSegments: 1, curveSegments: 28 });
      g.translate(0, 0, -0.012);
      M.compose(ch.clone().add(new THREE.Vector3(0, -(p.down ?? 0.12), -(p.out ?? 0.2))), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.tilt ?? 0.12)), new THREE.Vector3(1, 1, 1));
      bn = 'upperChest';
    } else if (p.type === 'helmet') {
      // a nasal helm: a slightly tall dome over the crown, a brow band and a nose guard
      const hd = P('head'), r = p.size ?? 0.125;
      const dome = new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55); dome.scale(1, 1.12, 1.08);
      const band = new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.035, 24, 1, true); band.scale(1, 1, 1.08); band.translate(0, -0.005, 0);
      const nose = new THREE.BoxGeometry(0.022, 0.07, 0.012); nose.translate(0, -0.045, r * 1.08 + 0.004);
      g = mergeGeo([dome, band, nose]);
      M.compose(hd.clone().add(new THREE.Vector3(0, p.down ?? 0.075, p.fwd ?? 0.01)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      bn = 'head';
    } else if (p.type === 'jingasa') {
      // the foot soldier's conical iron hat, its brim wide over the shoulders' line
      const hd = P('head'), r = p.size ?? 0.25;
      const cone = new THREE.ConeGeometry(r, 0.13, 28, 1, true); cone.translate(0, 0.065, 0);
      g = mergeGeo([cone, new THREE.ConeGeometry(r, 0.13, 28, 1, true).rotateX(0).translate(0, 0.062, 0)]);
      M.compose(hd.clone().add(new THREE.Vector3(0, p.down ?? 0.15, p.fwd ?? 0.01)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      bn = 'head';
    } else if (p.type === 'basket' || p.type === 'bucket' || p.type === 'box') {
      // carried things hang below the fist by a handle (the basket rides the forearm)
      const hand = P(`${s}Hand`), el = P(`${s}LowerArm`), sz = p.size ?? (p.type === 'basket' ? 0.34 : p.type === 'bucket' ? 0.24 : 0.3);
      let body: THREE.BufferGeometry, h: number;
      if (p.type === 'box') { h = sz * 0.6; body = new THREE.BoxGeometry(sz, h, sz * 0.55); }
      else { h = p.type === 'basket' ? sz * 0.6 : sz * 1.15; body = new THREE.CylinderGeometry(sz / 2, sz * (p.type === 'basket' ? 0.36 : 0.46), h, 20, 1, p.type === 'basket'); }
      const handle = new THREE.TorusGeometry(sz * 0.32, 0.008, 4, 16, Math.PI); handle.rotateY(Math.PI / 2); handle.translate(0, h / 2, 0);
      g = mergeGeo([body, handle]);
      const at = p.type === 'basket' ? el.clone().lerp(hand, 0.45) : hand;
      M.compose(at.clone().add(new THREE.Vector3(sx * (p.out ?? 0.04), -(h / 2 + sz * 0.32) + (p.down ?? 0.02), p.fwd ?? 0.04)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      bn = p.type === 'basket' ? `${s}LowerArm` : `${s}Hand`;
    } else if (p.type === 'mallet') {
      const hand = P(`${s}Hand`), len = p.length ?? 0.32;
      const shaft = new THREE.CylinderGeometry(0.014, 0.016, len, 8); const head = new THREE.CylinderGeometry(0.04, 0.04, 0.13, 12); head.rotateZ(Math.PI / 2); head.translate(0, len / 2, 0);
      g = mergeGeo([shaft, head]);
      M.compose(hand.clone().add(new THREE.Vector3(0, len * 0.25, p.fwd ?? 0.05)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.tilt ?? 0.5), new THREE.Vector3(1, 1, 1));
      bn = `${s}Hand`;
    } else if (p.type === 'scabbard') {
      const hip = P(`${s}UpperLeg`), len = p.length ?? 0.98;
      g = new THREE.BoxGeometry(0.05, len, 0.03); g.translate(0, -len / 2, 0);
      const hilt = new THREE.CylinderGeometry(0.016, 0.016, 0.24, 8); hilt.translate(0, 0.12, 0);
      const guard = new THREE.BoxGeometry(0.2, 0.025, 0.03);
      g = mergeGeo([g, hilt, guard]);
      const dir = new THREE.Vector3(sx * (p.out ?? 0.32), -1, -(p.fwd ?? 0.35)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      M.compose(hip.clone().add(new THREE.Vector3(sx * 0.12, 0.08, 0.06)), q, new THREE.Vector3(1, 1, 1));
      bn = 'hips';
    } else {
      const hand = P(`${s}Hand`), len = p.length ?? 1.9;
      const parts = [new THREE.CylinderGeometry(0.018, 0.02, len, 10)];
      if (p.type === 'spear') { const b = new THREE.ConeGeometry(0.035, 0.32, 4); b.translate(0, len / 2 + 0.16, 0); parts.push(b); }
      if (p.type === 'axe') { const b = new THREE.BoxGeometry(0.02, 0.22, 0.2); b.translate(0, len / 2 - 0.12, 0.1); parts.push(b); }
      g = mergeGeo(parts);
      // a staff or spear stands on the ground beside the foot, through the fist; an axe hangs from the fist by its haft end
      const ground = Math.min(P('leftFoot').y, P('rightFoot').y) - 0.09 + (p.down ?? 0);
      const cy = p.type === 'axe' ? hand.y - len / 2 + 0.1 : ground + len / 2;
      M.compose(new THREE.Vector3(hand.x + sx * 0.02 * 0 + (p.out ?? 0) * -sx, cy, hand.z + (p.fwd ?? 0.03)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (p.tilt ?? 0) * -sx), new THREE.Vector3(1, 1, 1));
      bn = `${s}Hand`;
    }
    g.applyMatrix4(M);
    // to the bone's bind space: world = bone · inverse · bindMatrix · v
    const bi = sk.bones.indexOf(bone(bn));
    const toBind = new THREE.Matrix4().multiplyMatrices(bone(bn).matrixWorld, sk.boneInverses[bi]).invert().premultiply(B.bindMatrixInverse.clone());
    g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(toBind); g.computeVertexNormals();
    const n = g.getAttribute('position').count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? bi : 0)), 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    const mt = new THREE.MeshStandardMaterial({ color: p.color ?? '#7a4a30', roughness: 0.7, side: THREE.DoubleSide }); mt.name = p.name ?? p.type;
    const sm = new THREE.SkinnedMesh(g, mt); sm.name = `prop:${p.type}`; sm.bind(sk, B.bindMatrix); sm.frustumCulled = false;
    group.add(sm); done.push(`${p.type}@${bn}`);
  }
  root.updateMatrixWorld(true);
  return `props: ${done.join(', ')}`;
}
function mergeGeo(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  for (const g0 of gs) { const g = g0.index ? g0.toNonIndexed() : g0; const P = g.getAttribute('position'), U = g.getAttribute('uv'); for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0); } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return o;
}
