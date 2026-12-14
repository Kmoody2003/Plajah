// On-foot lab (foot-lab.html): the real Walker, the real pad layout (inputs.ts) and the real camera rig, in a small yard —
// gentle hills, a flight of stairs up to a deck, a long wall, a block of a building, the parked Kestrel — so the feel of
// getting out and running about can be tried, measured and filmed without the 9 GB world. Same wiring as region.ts
// (stepWalker's on-foot block, the foot camera, CamBlend), on three's WebGPURenderer (?gl=1: its WebGL2 backend).
// ?before=1 runs the Walker and avatar as they were before the 12-13 feel pass, if their copies are present
// (onFoot.before.ts / roster.before.ts, made from git for the comparison; not shipped).
// window.footLab: the hooks scripts/apex-foot-capture.mjs drives (state, samples, scripted keys).
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { loadScanCarById } from '../scancar';
import { Walker as WalkerNow, type WalkInput } from '../wild/onFoot';
import { DriveInput } from '../inputs';

const qs = new URLSearchParams(location.search);
const BEFORE = qs.has('before');
const befores = import.meta.glob('../wild/onFoot.before.ts');
const Walker = (BEFORE && befores['../wild/onFoot.before.ts']
  ? ((await befores['../wild/onFoot.before.ts']()) as { Walker: typeof WalkerNow }).Walker
  : WalkerNow);

const renderer = new THREE_GPU.WebGPURenderer({ antialias: true, forceWebGL: qs.has('gl') });
await renderer.init();
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c8);
scene.fog = new THREE.Fog(0x9fb4c8, 40, 120);
const sun = new THREE.DirectionalLight(0xfff2e0, 2.8);
sun.position.set(8, 14, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, far: 60 });
scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe3ff, 0x4a4036, 1.1));

// ── the yard ──
const STAIRS = { x0: -3, x1: 3, z0: 18, steps: 20, tread: 0.3, rise: 0.17 };
const DECK = { z1: STAIRS.z0 + STAIRS.steps * STAIRS.tread + 6 };
const WALL = { x0: -16, x1: 16, z: -14, h: 3 };
const BLOCK = { x: 14, z: 4, w: 8, d: 8, h: 10 };
const hills = (x: number, z: number) => 0.35 * Math.sin(x * 0.09) * Math.cos(z * 0.07) * THREE.MathUtils.smoothstep(Math.hypot(x, z), 4, 12);
function ground(x: number, z: number): number {
  const g = hills(x, z);
  if (x > STAIRS.x0 && x < STAIRS.x1 && z > STAIRS.z0) {
    const top = STAIRS.steps * STAIRS.rise;
    if (z >= STAIRS.z0 + STAIRS.steps * STAIRS.tread) return z < DECK.z1 ? top : g;
    return Math.max(g, (Math.floor((z - STAIRS.z0) / STAIRS.tread) + 1) * STAIRS.rise);
  }
  return g;
}
{
  const geo = new THREE.PlaneGeometry(90, 90, 180, 180); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, hills(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const tex = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#5d6259'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#545950'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32); return c; })());
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(45, 45); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })); m.receiveShadow = true; scene.add(m);
  const stone = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.85 });
  for (let i = 0; i < STAIRS.steps; i++) {
    const h = (i + 1) * STAIRS.rise, s = new THREE.Mesh(new THREE.BoxGeometry(STAIRS.x1 - STAIRS.x0, h, STAIRS.tread), stone);
    s.position.set(0, h / 2, STAIRS.z0 + (i + 0.5) * STAIRS.tread); s.castShadow = s.receiveShadow = true; scene.add(s);
  }
  const top = STAIRS.steps * STAIRS.rise, deckLen = DECK.z1 - (STAIRS.z0 + STAIRS.steps * STAIRS.tread);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(STAIRS.x1 - STAIRS.x0, top, deckLen), stone);
  deck.position.set(0, top / 2, DECK.z1 - deckLen / 2); deck.castShadow = deck.receiveShadow = true; scene.add(deck);
  const brick = new THREE.MeshStandardMaterial({ color: 0x8a5a48, roughness: 0.9 });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(WALL.x1 - WALL.x0, WALL.h, 0.4), brick);
  wall.position.set(0, WALL.h / 2, WALL.z - 0.2); wall.castShadow = wall.receiveShadow = true; scene.add(wall);
  const block = new THREE.Mesh(new THREE.BoxGeometry(BLOCK.w, BLOCK.h, BLOCK.d), new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.8 }));
  block.position.set(BLOCK.x, BLOCK.h / 2, BLOCK.z); block.castShadow = block.receiveShadow = true; scene.add(block);
}
const CAR = { x: 0, z: 0, yaw: 0 };
let car: THREE.Object3D | null = null, carBox: THREE.Box3 | null = null;
void loadScanCarById('kestrel').then((r) => {
  car = r.group; car.position.set(CAR.x, ground(CAR.x, CAR.z), CAR.z); car.rotation.y = CAR.yaw; scene.add(car);
  car.updateMatrixWorld(true); carBox = new THREE.Box3().setFromObject(car, true).translate(new THREE.Vector3(-CAR.x, -car.position.y, -CAR.z));
  const d = car.getObjectByName('driver'); if (d) d.visible = false;
}).catch((e) => console.warn('[lab] car:', e));
function solid(x: number, y: number, z: number): boolean {
  if (z < WALL.z && z > WALL.z - 0.4 && x > WALL.x0 && x < WALL.x1 && y < WALL.h) return true;
  if (Math.abs(x - BLOCK.x) < BLOCK.w / 2 && Math.abs(z - BLOCK.z) < BLOCK.d / 2 && y < BLOCK.h) return true;
  if (carBox) { const b = carBox; if (x > b.min.x - 0.1 && x < b.max.x + 0.1 && z > b.min.z - 0.1 && z < b.max.z + 0.1 && y < b.max.y + 0.1) return true; }
  return false;
}
const world = {
  ground, water: () => null, solid,
  wall: (x: number, _y: number, z: number) => {
    if (z < WALL.z + 0.3 && z > WALL.z - 1 && x > WALL.x0 && x < WALL.x1) return { d: WALL.z + 0.3 - z, ux: 0, uz: -1 };
    const dx = x - BLOCK.x, dz = z - BLOCK.z, ex = BLOCK.w / 2 + 0.3 - Math.abs(dx), ez = BLOCK.d / 2 + 0.3 - Math.abs(dz);
    if (ex > 0 && ez > 0) return ex < ez ? { d: ex, ux: -Math.sign(dx), uz: 0 } : { d: ez, ux: 0, uz: -Math.sign(dz) };
    return { d: 0, ux: 0, uz: 0 };
  },
};

// ── the player ──
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 400);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const walker = new Walker(undefined, { dq: !BEFORE });
scene.add(walker.mesh);
const W = walker as unknown as WalkerNow & { beginExit?: (c: unknown) => void; beginEnter?: (p: THREE.Vector3, d: () => void) => void; blend?: { apply(c: THREE.PerspectiveCamera, dt: number): void; start(d?: number): void }; padLook?: (x: number, y: number, dt: number) => void; recenter?: () => void; zoom?: (n: number) => void; busy?: boolean };
const input = new DriveInput();
input.drivingOn = () => true; input.footOn = () => !BEFORE && walker.active;              // before: the pad kept the car's layout on foot
const keys = new Set<string>();
let jumpHeld = false;
const otherCam = new THREE.Vector3();
let wasFoot = false;
function toggle(): void {
  if (!walker.active) {
    walker.exit(CAR.x, ground(CAR.x, CAR.z), CAR.z, CAR.yaw, ground);
    W.beginExit?.({ x: CAR.x, z: CAR.z, yaw: CAR.yaw });
    if (document.pointerLockElement !== renderer.domElement) (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => { /* drag-look */ });
  } else if (walker.pos.distanceTo(new THREE.Vector3(CAR.x, walker.pos.y, CAR.z)) < 4.5) {
    const door = new THREE.Vector3(CAR.x + Math.cos(CAR.yaw) * 1.15, 0, CAR.z - Math.sin(CAR.yaw) * 1.15);
    if (W.beginEnter) W.beginEnter(door, () => walker.leave()); else walker.leave();
  }
}
addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' || e.code === 'KeyG') { e.preventDefault(); if (!e.repeat) toggle(); return; }
  if (e.code === 'KeyV' && walker.active && !e.repeat) { walker.toggleView(); return; }
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
renderer.domElement.addEventListener('click', () => { if (walker.active && document.pointerLockElement !== renderer.domElement) (renderer.domElement.requestPointerLock?.() as Promise<void> | undefined)?.catch?.(() => { /* */ }); });
renderer.domElement.addEventListener('pointermove', (e) => { if (walker.active && (document.pointerLockElement === renderer.domElement || (e.buttons & 3))) walker.look(-e.movementX * 0.0017, e.movementY * 0.0017); });
renderer.domElement.addEventListener('wheel', (e) => { if (walker.active) { W.zoom?.(e.deltaY > 0 ? 1 : -1); e.preventDefault(); } }, { passive: false });

/** one frame of region.ts's on-foot block, as written there */
function stepFoot(dt: number): void {
  const pad = input.axes, jump = keys.has('Space');
  if (W.padLook) { W.padLook(pad.lookX, pad.lookY, dt); if (pad.recenterCam) W.recenter?.(); }
  else if (Math.abs(pad.lookX) > 0.08 || Math.abs(pad.lookY) > 0.08) walker.look(-pad.lookX * dt * 2.6, pad.lookY * dt * 1.8);   // as it was
  const kx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), kz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  let inp: WalkInput;
  if (BEFORE) {                                                                       // the old wiring: triggers walk, the stick strafes, A runs (and jumps)
    inp = { vessel: true, fwd: Math.max(kz > 0 ? 1 : 0, pad.throttle), back: Math.max(kz < 0 ? 1 : 0, pad.brake), strafe: Math.abs(pad.steer) > 0.08 ? -pad.steer : kx, turn: 0, run: keys.has('ShiftLeft') || pad.handbrake, jump: jump && !jumpHeld, jumpHeld: jump };
  } else {
    const stick = !kx && !kz && Math.hypot(pad.moveX, pad.moveY) > 0.08;
    inp = { vessel: true, fwd: stick ? Math.max(0, pad.moveY) : Math.max(0, kz), back: stick ? Math.max(0, -pad.moveY) : Math.max(0, -kz), strafe: stick ? pad.moveX : kx, turn: 0, run: keys.has('ShiftLeft') || keys.has('ShiftRight') || pad.sprint, jump: jump && !jumpHeld, jumpHeld: jump };
  }
  walker.step(dt, inp, world);
  jumpHeld = jump;
}

// ── measures (the same for before and after: read off the bones, not the Walker's own numbers) ──
const feetBones: THREE.Object3D[] = [];
const footHist: { y: number[]; last: THREE.Vector3 | null }[] = [{ y: [], last: null }, { y: [], last: null }];
function footSlide(): number {
  if (!feetBones.length) walker.mesh.traverse((o) => { if (/^(left|right)Foot$|^(Left|Right)Foot$/.test(o.name) && (o as THREE.Bone).isBone && feetBones.length < 2) feetBones.push(o); });
  if (feetBones.length < 2 || !walker.grounded) { for (const h of footHist) h.last = null; return 0; }
  let worst = 0;
  feetBones.forEach((b, i) => {
    const p = b.getWorldPosition(new THREE.Vector3()), h = footHist[i];
    h.y.push(p.y - walker.pos.y); if (h.y.length > 90) h.y.shift();
    const lo = Math.min(...h.y), stance = p.y - walker.pos.y < lo + 0.025;
    if (stance && h.last) worst = Math.max(worst, Math.hypot(p.x - h.last.x, p.z - h.last.z) * 100);
    h.last = stance ? p : null;
  });
  return worst;
}
interface Sample { t: number; dt: number; foot: boolean; speed: number; px: number; py: number; pz: number; yaw: number; cx: number; cy: number; cz: number; cyaw: number; cpitch: number; slide: number; own: number; vx: number; vz: number; inSolid: boolean }
const samples: Sample[] = [];
let recording = false;

// ── the loop ──
const stat = document.getElementById('stat')!;
let last = performance.now(), t = 0, fpsAcc = 0, fpsN = 0, fps = 0;
const chase = new THREE.Vector3(CAR.x - Math.sin(CAR.yaw) * 6.2, 2.2, CAR.z - Math.cos(CAR.yaw) * 6.2);
let fixedDt = 0, paused = false;
let onFrame: ((t: number) => void) | null = null;
function frame(): void {
  const now = performance.now();
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (fixedDt) dt = fixedDt;
  if (paused) { renderer.render(scene, camera); return; }                              // held for a still (the capture)
  onFrame?.(t);
  t += dt; fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  input.tick();
  if (walker.active) stepFoot(dt);
  // the camera: the car's chase camera while seated, the walker's on foot, the blend over the change (region.ts order)
  if (walker.active) {
    if (!wasFoot) otherCam.copy(camera.position);
    const at = (walker.camera as unknown as (...a: unknown[]) => THREE.Vector3)(dt, otherCam, ground, 0, 0, world);
    camera.position.copy(otherCam); camera.lookAt(at);
  } else {
    camera.position.copy(chase); camera.lookAt(CAR.x + Math.sin(CAR.yaw) * 15, 1.4, CAR.z + Math.cos(CAR.yaw) * 15);
  }
  wasFoot = walker.active;
  W.blend?.apply(camera, dt);
  const slide = walker.active ? footSlide() : 0;
  if (recording) {
    const f = new THREE.Vector3(); camera.getWorldDirection(f);
    const mv = (walker as unknown as { motor: { vel: THREE.Vector3 } }).motor.vel;
    samples.push({ t, dt, foot: walker.active, speed: walker.speed, px: walker.pos.x, py: walker.pos.y, pz: walker.pos.z, yaw: walker.yaw, cx: camera.position.x, cy: camera.position.y, cz: camera.position.z, cyaw: Math.atan2(f.x, f.z), cpitch: Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)), slide, vx: mv.x, vz: mv.z, own: (walker as unknown as { footSlideCm?: number }).footSlideCm ?? 0, inSolid: solid(camera.position.x, camera.position.y, camera.position.z) || camera.position.y < ground(camera.position.x, camera.position.z) + 0.05 });
  }
  stat.textContent = `${BEFORE ? 'BEFORE (as shipped)' : 'AFTER (12-13 feel pass)'} · ${fps.toFixed(0)} fps · ${(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2'}\n${walker.active ? `on foot · ${walker.speed.toFixed(2)} m/s · foot slide ${slide.toFixed(1)} cm` : 'in the car · F to get out'}`;
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

(window as unknown as { footLab: unknown }).footLab = {
  walker, keys, samples, before: BEFORE,
  ready: () => !!(walker as unknown as { avatar: unknown }).avatar && !!car,
  record: (on: boolean) => { recording = on; if (on) samples.length = 0; },
  /** fixed frame time for repeatable captures (0: real time) */
  fixed: (dt: number) => { fixedDt = dt; },
  toggle,
  /** a scripted run: called at the start of every frame with the lab's clock */
  set onFrame(f: ((t: number) => void) | null) { onFrame = f; },
  get t() { return t; },
  set paused(v: boolean) { paused = v; },
  get paused() { return paused; },
  /** stand him somewhere, facing yaw, the camera behind */
  place: (x: number, z: number, yaw: number) => {
    for (const h of footHist) { h.last = null; h.y.length = 0; }
    walker.pos.set(x, ground(x, z), z); walker.yaw = yaw; walker.camYaw = yaw; walker.camPitch = 0.18; walker.speed = 0;
    (walker as unknown as { motor: { reset(y: number): void } }).motor.reset(yaw);
  },
};
