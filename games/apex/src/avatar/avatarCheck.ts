// Player avatar check (avatar-check.html): the real Walker wearing the player's avatar, walking and running in circles,
// beside the kestrel with the avatar seated at the wheel. Light enough to run without the 9 GB world.
import * as THREE from 'three';
import * as THREE_GPU from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { loadScanCarById } from '../scancar';
import { Walker } from '../wild/onFoot';
import { updatePlayerDriver } from './playerAvatar';
import type { CarKit } from '../carKit';

// the game's renderer: on any other the player has neither the living skin nor the lit hair (?gl=1: what an older browser gets)
const renderer = new THREE_GPU.WebGPURenderer({ antialias: true, forceWebGL: new URLSearchParams(location.search).has('gl') });
await renderer.init();
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c8);
scene.environment = new THREE_GPU.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;
const sun = new THREE.DirectionalLight(0xfff2e0, 2.6);
sun.position.set(6, 10, 4); sun.castShadow = true; sun.shadow.normalBias = 0.03; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
scene.add(sun, new THREE.HemisphereLight(0xcfe3ff, 0x4a4036, 0.6));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 300);
camera.position.set(5.5, 2.2, 7);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const stat = document.getElementById('stat')!;
const walker = new Walker(undefined, { dq: true });
scene.add(walker.mesh);
walker.ensureAvatarLoaded();
walker.exit(0, 0, 0, 0, () => 0);
walker.pos.set(3, 0, 0);
const world = { ground: () => 0, water: () => null };

let car: THREE.Group | null = null;
void loadScanCarById('kestrel').then((r) => {
  car = r.group;
  car.position.set(-2.5, 0, 0);
  scene.add(car);
  const driver = car.getObjectByName('driver');
  stat.textContent = driver ? 'car loaded · avatar seating…' : 'car has no driver group';
});

let view = 'walk', t = 0;
const glass: THREE.Mesh[] = [];
function setView(v: string) {
  view = v;
  document.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.v === v));
  // cutaway: hide the body shell panels above the belt so the seated driver shows
  if (car) car.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.name === 'playerAvatar') return;
    let inDriver = false; for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === 'driver') inDriver = true;
    if (inDriver) return;
    let shell = false; for (let p: THREE.Object3D | null = o; p; p = p.parent) if (/body|shell|glass/i.test(p.name)) shell = true;
    if (!shell) return;
    if (v === 'cut') { if (m.visible) { glass.push(m); m.visible = false; } } else if (glass.includes(m)) m.visible = true;
  });
  if (v !== 'cut') glass.length = 0;
  if (v === 'car' || v === 'cut') { camera.position.set(-2.5 + 2.6, 1.7, 2.8); controls.target.set(-2.5 + 0.4, 0.9, 0); }
  if (v === 'walk') { camera.position.set(5.5, 2.2, 7); controls.target.set(0, 0.9, 0); }
}
document.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.v!)));

/** the same moment every time, for pictures that can be compared: `seconds` of walking or running round the circle from its start, then held still */
let held = false;
function pose(seconds: number, run: boolean, camera_: { turn: number; far: number; high: number; look: number }): void {
  held = true; view = 'held'; walker.pos.set(3, 0, 0); walker.yaw = 0;
  for (let k = 0; k < Math.round(seconds * 60); k++) walker.step(1 / 60, { fwd: 1, back: 0, turn: 0.32, run, jump: false }, world);
  const w = walker.pos, a = walker.yaw + camera_.turn; camera.position.set(w.x + Math.sin(a) * camera_.far, camera_.high, w.z + Math.cos(a) * camera_.far); controls.target.set(w.x, camera_.look, w.z); controls.update();
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  t += dt;
  // walk a circle, run every other lap, a hop now and then
  const run = Math.floor(t / 9) % 2 === 1;
  if (!held) walker.step(dt, { fwd: 1, back: 0, turn: 0.32, run, jump: Math.floor(t * 10) % 70 === 0 }, world);
  if (car) {
    const kit = car.userData.kit as CarKit | undefined, driver = car.getObjectByName('driver');
    car.traverse((o) => { if (o.userData.cabinLiner) o.visible = view !== 'pov'; });      // as the game does: in the Driver view the cockpit kit is the cabin, with the wheel that turns
    if (kit?.cockpit) {
      kit.cockpit.group.visible = view === 'pov' || view === 'cut';
      kit.cockpit.update({ steer: Math.sin(t * 0.8) * 0.12, rpm: 3000, speedMps: 20, gear: 3 });   // the wheel swings so the hands follow it
    }
    if (driver) driver.visible = updatePlayerDriver(driver, view === 'pov', kit?.cockpit?.steeringWheel, dt);
    if (driver?.userData.avatar === 'seated') stat.textContent = 'avatar seated';
  }
  if (view === 'pov' && car) {
    const p = new THREE.Vector3(0.4, 1.1, -0.36).applyMatrix4(car.matrixWorld), q = new THREE.Vector3(0.4, 1.0, 3).applyMatrix4(car.matrixWorld);
    camera.position.copy(p); camera.lookAt(q);
    if (camera.fov !== 78) { camera.fov = 78; camera.updateProjectionMatrix(); }   // the game's Driver view lens
  } else {
    if (view === 'walk') {                               // follow the walker around its circle
      const w = walker.pos;
      controls.target.lerp(new THREE.Vector3(w.x, 0.95, w.z), Math.min(1, dt * 4));
      const back = new THREE.Vector3(Math.sin(walker.yaw + 2.2), 0, Math.cos(walker.yaw + 2.2)).multiplyScalar(4.2);
      camera.position.lerp(new THREE.Vector3(w.x + back.x, 1.9, w.z + back.z), Math.min(1, dt * 3));
    }
    controls.update();
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { avatarCheck: unknown }).avatarCheck = { setView, pose, walker, camera, controls, get car() { return car; } };
