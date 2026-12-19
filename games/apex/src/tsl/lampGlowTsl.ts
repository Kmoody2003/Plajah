/**
 * The car's own lamps lit (WebGPU): small fitted emissive cards over each lens, one additive draw per car, so every car (procedural lamps, textured
 * series cars, lean traffic) reads lit from the front, three-quarter and in the mirror. A card is a soft hot spot over the glass: off it adds nothing
 * (the dark lens and its reflector sheen show), on it is HDR so the bloom picks it up. One shared material; each car's state comes from its mesh's
 * userData: lampHead (0..1 headlamps), lampTail (0..1 running tail glow), lampBrake (0..1), lampRev (0..1 reversing).
 * Kinds: 0 headlamp core, 1 tail lamp (running + brake), 2 centre / third brake lamp, 3 reverse lamp, 4 daytime running light (always on).
 */
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { abs, attribute, dot, exp, float, min, normalView, positionViewDirection, step, userData, uv, vec3 } from 'three/tsl';

export type LampAnchor = { p: THREE.Vector3; yaw: number; w: number; h: number; kind: 0 | 1 | 2 | 3 | 4 };

let mat: THREE.Material | null = null;

function lampMaterial(): THREE.Material {
  if (mat) return mat;
  const m = new THREE_GPU.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  m.blending = THREE.AdditiveBlending;
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const k: any = attribute('lampK', 'float');
  const q = uv().mul(2).sub(1);
  const d2 = q.x.mul(q.x).add(q.y.mul(q.y));
  const glow = exp(d2.mul(-4.2)).add(exp(d2.mul(-16)).mul(1.4));                     // soft halo + hot core, nothing at the card's edge
  const isK = (n: number) => step(float(n - 0.5), k).mul(float(1).sub(step(float(n + 0.5), k)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ud = (n: string): any => userData(n, 'float');
  const head = ud('lampHead'), tail = ud('lampTail'), brake = ud('lampBrake'), rev = ud('lampRev'), redGain = ud('lampRedGain');
  const white = vec3(1.0, 0.96, 0.88), red = vec3(1.0, 0.018, 0.01), cool = vec3(0.85, 0.92, 1.0);
  const col = white.mul(head.mul(7.5)).mul(isK(0))
    .add(red.mul(tail.mul(1.5).add(brake.mul(7))).mul(redGain).mul(isK(1)))
    .add(red.mul(brake.mul(7)).mul(redGain).mul(isK(2)))
    .add(vec3(1, 1, 1).mul(rev.mul(5)).mul(isK(3)))
    .add(cool.mul(float(1.4).add(head.mul(1.2))).mul(isK(4)));
  const facing = abs(dot(normalView, positionViewDirection));
  const graze = min(float(2.2), float(1).div(facing.mul(0.7).add(0.3)));              // keep the read at three-quarter angles as the card foreshortens
  m.colorNode = col.mul(glow).mul(graze);
  mat = m as unknown as THREE.Material;
  return mat;
}

/** one car's lamp cards, in the frame the anchors were given in. Null off WebGPU. */
export function createLampGlowMesh(anchors: LampAnchor[]): THREE.Mesh | null {
  if (!anchors.length) return null;
  const pos: number[] = [], uvs: number[] = [], kind: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3();
  for (const a of anchors) {
    const b = pos.length / 3, c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    for (const [ux, uy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const lx = (ux - 0.5) * a.w, ly = (uy - 0.5) * a.h;
      v.set(a.p.x + lx * c, a.p.y + ly, a.p.z - lx * s);                                  // local +z (the card's face) turned by yaw
      pos.push(v.x, v.y, v.z); uvs.push(ux, uy); kind.push(a.kind);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('lampK', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, lampMaterial());
  mesh.name = 'lamp-glow';
  mesh.renderOrder = 7;
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.userData.keep = true;
  Object.assign(mesh.userData, { lampHead: 0, lampTail: 0, lampBrake: 0, lampRev: 0, lampRedGain: 1 });   // lampRedGain: a car whose own lamp material already glows takes less
  return mesh;
}

/** the car's lamp state this frame (eases like a real lamp: LED brake ~1/20 s, halogen-ish head ~1/8 s) */
export function setLampState(mesh: THREE.Object3D | null | undefined, dt: number, lights: boolean, brake: number, speed: number): void {
  if (!mesh) return;
  const u = mesh.userData;
  const ease = (cur: number, want: number, rate: number): number => cur + (want - cur) * Math.min(1, dt * rate);
  u.lampHead = ease(u.lampHead ?? 0, lights ? 1 : 0, 8);
  u.lampTail = ease(u.lampTail ?? 0, lights ? 1 : 0, 8);
  u.lampBrake = ease(u.lampBrake ?? 0, brake > 0.05 ? Math.min(1, 0.55 + brake * 0.6) : 0, 22);
  u.lampRev = ease(u.lampRev ?? 0, speed < -0.3 ? 1 : 0, 14);
}

/**
 * lamp anchors for a body with no separable lamp meshes: from its bounds, each lens placed on the body surface by a ray cast (car frame: +z forward,
 * wheels on y = 0). `head`/`tail` override the spots where the spec knows them.
 */
export function fitLampAnchors(meshes: THREE.Mesh[], head?: { x: number; y: number; w?: number }, tail?: { x: number; y: number; len?: number }): LampAnchor[] {
  const box = new THREE.Box3();
  for (const m of meshes) { m.updateWorldMatrix(true, false); box.expandByObject(m); }
  if (box.isEmpty()) return [];
  const hw = (box.max.x - box.min.x) / 2, ht = box.max.y - Math.max(0, box.min.y);
  const rc = new THREE.Raycaster();
  const surf = (x: number, y: number, dir: 1 | -1, fallback: number): number => {
    rc.set(new THREE.Vector3(x, y, dir > 0 ? box.max.z + 2 : box.min.z - 2), new THREE.Vector3(0, 0, -dir));
    rc.far = (box.max.z - box.min.z) / 2 + 2;
    const hit = rc.intersectObjects(meshes, false)[0];
    return hit ? hit.point.z : fallback;
  };
  const out: LampAnchor[] = [];
  const hx = head?.x ?? hw * 0.66, hy = head?.y ?? ht * 0.5, hwid = Math.min(0.26, (head?.w ?? 0.3) * 0.8);
  const tx = tail?.x ?? hw * 0.7, ty = tail?.y ?? ht * 0.62, tlen = Math.min(0.36, (tail?.len ?? 0.3) * 1.05);
  for (const sx of [-1, 1]) {
    const zh = surf(sx * hx, hy, 1, box.max.z - 0.05) + 0.03;
    out.push({ p: new THREE.Vector3(sx * hx, hy, zh), yaw: sx * 0.28, w: hwid, h: 0.1, kind: 0 });
    out.push({ p: new THREE.Vector3(sx * hx, hy + 0.06, zh - 0.01), yaw: sx * 0.28, w: hwid * 1.1, h: 0.035, kind: 4 });
    const zt = surf(sx * tx, ty, -1, box.min.z + 0.05) - 0.03;
    out.push({ p: new THREE.Vector3(sx * tx, ty, zt), yaw: Math.PI, w: tlen, h: 0.08, kind: 1 });
    out.push({ p: new THREE.Vector3(sx * (tx - tlen * 0.35), ty - 0.06, zt), yaw: Math.PI, w: 0.08, h: 0.04, kind: 3 });
  }
  return out;
}
