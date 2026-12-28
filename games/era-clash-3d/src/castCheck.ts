// Every figure of the rig cast under one low sun, one at a time, held still: for judging skin, eyes and hair as the game draws them.
//   http://127.0.0.1:4340/cast-check.html          then castCheck.show('knight', { dist, yaw, at: 'head' | 'body' })
import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB } from './core/character';
import { tickCastRigs, castRigOf } from './core/castRig';
import { initKTX2 } from './core/ktx2';
import { seeRigShadows } from './core/mergeRig';

const r = new THREE.WebGPURenderer({ antialias: true }); await r.init(); initKTX2(r);
r.setPixelRatio(1); r.setSize(innerWidth, innerHeight); r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.1; r.shadowMap.enabled = true; document.body.appendChild(r.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8fa6bd); scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight(0xc8d8ee, 0x6a5a48, 0.9));
const sun = new THREE.DirectionalLight(0xffe0bc, 3.4); sun.position.set(-2.4, 4, 4); seeRigShadows(sun); sun.castShadow = true; sun.shadow.mapSize.setScalar(2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.012;
Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 2.4, bottom: -1, far: 12 }); scene.add(sun, sun.target);
const cam = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.05, 50);
let fig: THREE.Object3D | null = null, last = '';
async function show(id: string, o: { dist?: number; yaw?: number; up?: number; at?: 'head' | 'body'; face?: Record<string, number> } = {}): Promise<number> {
  if (id !== last) {
    fig?.removeFromParent(); const f = await loadGLB(`/games/era-clash/3d/assets/characters/${id}-rig.glb`); fig = cloneSkinned(f.scene); last = id;
    fig.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.frustumCulled = false; m.castShadow = m.receiveShadow = true; } }); scene.add(fig); fig.updateMatrixWorld(true);
  }
  let t = 5000; for (let i = 0; i < 6; i++) tickCastRigs(scene, 1 / 60, t += 400);
  const rt = castRigOf(fig!); if (rt?.face) { rt.face.expression = o.face ?? {}; for (let i = 0; i < 40; i++) rt.update(1 / 60); }
  const p = new THREE.Vector3(0, 0.95, 0); if (o.at !== 'body') { fig!.getObjectByName('LeftEye')!.getWorldPosition(p); const q = fig!.getObjectByName('RightEye')!.getWorldPosition(new THREE.Vector3()); p.add(q).multiplyScalar(0.5); p.y -= 0.02; }
  const d = o.dist ?? (o.at === 'body' ? 5 : 0.95), y = o.yaw ?? 0; cam.position.set(p.x + Math.sin(y) * d, p.y + (o.up ?? 0) * d, p.z + Math.cos(y) * d); cam.lookAt(p); sun.target.position.set(0, p.y - 0.2, 0); sun.position.set(-2.4, p.y + 2.6, 4);
  let calls = 0; for (let i = 0; i < 3; i++) { r.render(scene, cam); calls = r.info.render.drawCalls; await new Promise((ok) => requestAnimationFrame(ok)); }
  return calls;
}
(window as unknown as { castCheck: unknown }).castCheck = { show, figure: () => fig, renderer: r, scene };
