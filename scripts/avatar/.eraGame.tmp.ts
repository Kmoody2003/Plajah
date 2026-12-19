/** DEVELOPMENT: the game GLB with the Character Designer's live rig features carried over (Era Clash rig cast).
 *  rebuildSkinned (.sayoExport.tmp.ts) re-skins the painted figure but builds its geometry fresh, so the live figure's
 *  blend shapes were lost. This takes that GLB and, vertex by vertex (rest pose, nearest live vertex), copies back:
 *    · the 37 ARKit face shapes (faceDriver.ts runs them),
 *    · the soft-tissue spring shapes soft_<region>_<x|y|z> and the pose-space muscle shapes muscle_<group>,
 *    · the garment wind weight (aFlutter → _FLUTTER),
 *  and writes extras.plajahRig (soft regions: bone, anchor, spring; wind) for playkit/avatar/rigRuntime.ts. */
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const KEEP = /^(eye|brow|jaw|mouth|cheek|nose|tongue)[A-Z]|^soft_|^muscle_/;
const SIDE = (s: string) => (s === 'left' ? 'Left' : 'Right');
/** body contract → the Mixamo names rebuildSkinned gives the bones (same table as .sayoExport.tmp.ts mixamo) */
function mixamo(n: string): string {
  const fixed: Record<string, string> = { hips: 'Hips', spine: 'Spine', chest: 'Spine1', upperChest: 'Spine2', neck: 'Neck', head: 'Head', jaw: 'HeadJaw' };
  if (fixed[n]) return fixed[n];
  const m = n.match(/^(left|right)(Shoulder|UpperArm|LowerArm|Hand|UpperLeg|LowerLeg|Foot|Toes|Eye)(Twist\w*)?$/);
  if (m) {
    const part: Record<string, string> = { Shoulder: 'Shoulder', UpperArm: 'Arm', LowerArm: 'ForeArm', Hand: 'Hand', UpperLeg: 'UpLeg', LowerLeg: 'Leg', Foot: 'Foot', Toes: 'ToeBase', Eye: 'Eye' };
    return `${SIDE(m[1])}${part[m[2]]}${m[3] ? 'Twist' : ''}`;
  }
  return n;
}
function avatarRoot(scene: THREE.Scene) {
  let body: THREE.SkinnedMesh | null = null;
  scene.traverse((o) => { const k = o as THREE.SkinnedMesh; if (k.isSkinnedMesh && (!body || k.skeleton.bones.length > body.skeleton.bones.length)) body = k; });
  if (!body) throw new Error('no skinned avatar');
  let root: THREE.Object3D = body; while (root.parent && root.parent !== scene) root = root.parent;
  return { root, sk: (body as THREE.SkinnedMesh).skeleton };
}
/** live meshes in the rest pose (head at its look scale), root frame: positions, and per kept shape its rest-space delta */
function liveRest(scene: THREE.Scene, headScale: number) {
  const { root, sk } = avatarRoot(scene);
  const saved = sk.bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
  sk.pose(); const head = sk.bones.find((b) => b.name === 'head'); if (head) head.scale.setScalar(headScale);
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), v = new THREE.Vector3(), w = new THREE.Vector3();
  const out: { name: string; pos: Float32Array; shapes: Map<string, Float32Array>; flutter: Float32Array | null }[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const g = m.geometry, P = g.getAttribute('position'); if (!P) return;
    const pos = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(inv); pos.set([v.x, v.y, v.z], i * 3); }
    const shapes = new Map<string, Float32Array>();
    const dict = m.morphTargetDictionary ?? {}, inf = m.morphTargetInfluences;
    if (inf) for (const [name, k] of Object.entries(dict)) {
      if (!KEEP.test(name)) continue;
      const was = inf[k]; inf[k] = was + 1;
      const d = new Float32Array(P.count * 3); let any = false;
      const dp = g.morphAttributes.position?.[k];
      for (let i = 0; i < P.count; i++) {
        if (dp && !dp.getX(i) && !dp.getY(i) && !dp.getZ(i)) continue;
        m.getVertexPosition(i, w); w.applyMatrix4(m.matrixWorld).applyMatrix4(inv);
        const dx = w.x - pos[i * 3], dy = w.y - pos[i * 3 + 1], dz = w.z - pos[i * 3 + 2];
        if (dx || dy || dz) { d[i * 3] = dx; d[i * 3 + 1] = dy; d[i * 3 + 2] = dz; any = true; }
      }
      inf[k] = was;
      if (any) shapes.set(name, d);
    }
    const F = g.getAttribute('aFlutter');
    out.push({ name: m.name, pos, shapes, flutter: F ? new Float32Array(F.array as ArrayLike<number>) : null });
  });
  sk.bones.forEach((b, i) => { b.position.copy(saved[i][0]); b.quaternion.copy(saved[i][1]); b.scale.copy(saved[i][2]); });
  root.updateMatrixWorld(true);
  return out;
}
/** nearest live vertex (in one live mesh) for each point; a 4 mm grid */
function nearest(live: Float32Array, pts: Float32Array, maxD = 0.006): Int32Array {
  const C = 0.004, grid = new Map<string, number[]>();
  for (let i = 0; i < live.length / 3; i++) { const k = `${Math.floor(live[i * 3] / C)},${Math.floor(live[i * 3 + 1] / C)},${Math.floor(live[i * 3 + 2] / C)}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(i); }
  const res = new Int32Array(pts.length / 3).fill(-1);
  for (let j = 0; j < res.length; j++) {
    const x = pts[j * 3], y = pts[j * 3 + 1], z = pts[j * 3 + 2], gx = Math.floor(x / C), gy = Math.floor(y / C), gz = Math.floor(z / C);
    let best = maxD * maxD, bi = -1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const i of grid.get(`${gx + a},${gy + b},${gz + c}`) ?? []) {
      const d = (live[i * 3] - x) ** 2 + (live[i * 3 + 1] - y) ** 2 + (live[i * 3 + 2] - z) ** 2; if (d < best) { best = d; bi = i; }
    }
    res[j] = bi;
  }
  return res;
}
const key = (n: string) => n.replace(/__.*$/, '').replace(/_(head|body|cloth|armour)$/, '').replace(/[:_]/g, '').toLowerCase();

export async function withRigFeatures(scene: THREE.Scene, gameB64: string, headScale: number): Promise<{ b64: string; log: string }> {
  const live = liveRest(scene, headScale);
  const bin = Uint8Array.from(atob(gameB64), (c) => c.charCodeAt(0));
  const gl = await new GLTFLoader().parseAsync(bin.buffer, '');
  const log: string[] = [];
  gl.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
    const P = m.geometry.getAttribute('position');
    // the rebuilt geometry is the painted figure's _BIND: the live rest frame already (rebuildSkinned lifts the group, not the vertices)
    const pts = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) pts.set([P.getX(i), P.getY(i), P.getZ(i)], i * 3);
    const k = key(m.name);
    const src = live.filter((l) => key(l.name) === k);
    const cands = src.length ? src : live;
    // per vertex: the candidate mesh and vertex nearest it
    const pick = new Int32Array(P.count).fill(-1), from = new Int32Array(P.count).fill(-1);
    const dist = new Float32Array(P.count).fill(Infinity);
    cands.forEach((l, li) => {
      const nn = nearest(l.pos, pts);
      for (let j = 0; j < P.count; j++) { const i = nn[j]; if (i < 0) continue; const d = (l.pos[i * 3] - pts[j * 3]) ** 2 + (l.pos[i * 3 + 1] - pts[j * 3 + 1]) ** 2 + (l.pos[i * 3 + 2] - pts[j * 3 + 2]) ** 2; if (d < dist[j]) { dist[j] = d; pick[j] = li; from[j] = i; } }
    });
    let hit = 0; for (let j = 0; j < P.count; j++) if (pick[j] >= 0) hit++;
    const names = new Set<string>(); for (const l of cands) for (const n of l.shapes.keys()) names.add(n);
    const g = m.geometry; g.morphAttributes.position = []; g.morphTargetsRelative = true;
    const dict: Record<string, number> = {};
    for (const n of names) {
      const arr = new Float32Array(P.count * 3); let any = false;
      for (let j = 0; j < P.count; j++) { if (pick[j] < 0) continue; const d = cands[pick[j]].shapes.get(n); if (!d) continue; const i = from[j]; arr[j * 3] = d[i * 3]; arr[j * 3 + 1] = d[i * 3 + 1]; arr[j * 3 + 2] = d[i * 3 + 2]; if (arr[j * 3] || arr[j * 3 + 1] || arr[j * 3 + 2]) any = true; }
      if (!any) continue;
      dict[n] = g.morphAttributes.position.length; g.morphAttributes.position.push(new THREE.BufferAttribute(arr, 3));
    }
    if (!Object.keys(dict).length) { g.morphAttributes = {}; } else { m.morphTargetDictionary = dict; m.morphTargetInfluences = new Array(Object.keys(dict).length).fill(0); m.updateMorphTargets?.(); m.morphTargetDictionary = dict; }
    // wind weight: a custom glTF attribute (underscore) the runtime reads back as aFlutter
    if (cands.some((l) => l.flutter)) {
      const f = new Float32Array(P.count); let any = false;
      for (let j = 0; j < P.count; j++) { const l = pick[j] >= 0 ? cands[pick[j]] : null; if (l?.flutter) { f[j] = l.flutter[from[j]]; if (f[j]) any = true; } }
      if (any) g.setAttribute('_flutter', new THREE.BufferAttribute(f, 1));
    }
    log.push(`${m.name}: ${hit}/${P.count} matched, ${Object.keys(dict).length} shapes${g.getAttribute('_flutter') ? ' +wind' : ''}`);
  });
  // the springs' setup, from the designer's live SoftBody (dress.ts), in the game's bone names
  const d = (window as unknown as { designer: { dresser: { soft?: { regions?: Array<{ def: { name: string; bone: string }; hz: number; zeta: number; max: number; anchorLocal: THREE.Vector3 }> } } } }).designer.dresser;
  const soft = (d?.soft?.regions ?? []).map((r) => ({ name: r.def.name, bone: mixamo(r.def.bone), hz: r.hz, zeta: r.zeta, max: r.max, anchor: r.anchorLocal.toArray() }));
  gl.scene.userData.plajahRig = { v: 1, soft, muscles: true, wind: true, face: 'arkit', bones: 'mixamo' };
  log.push(`soft regions ${soft.length}`);
  const glb = await new GLTFExporter().parseAsync(gl.scene, { binary: true, maxTextureSize: 2048 }) as ArrayBuffer;
  let s = ''; const b = new Uint8Array(glb);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { b64: btoa(s), log: log.join('\n') };
}
