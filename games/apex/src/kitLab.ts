// Car kit lab (kit.html): the Sovereign on the driving path (lean shell), with the moving-parts kit driven by sliders:
// suspension travel / roll / steer, dents from four sides, and the cockpit seen from the game's Dash and Driver cameras.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadScanCarById } from './scancar';
import { createDebris, type CarKit } from './carKit';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101218);
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 300);
camera.position.set(4.4, 1.6, 5.4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.6, 0);
const pmrem = new THREE.PMREMGenerator(renderer);
new THREE.TextureLoader().load('/games/apex/tex/sky_golden.jpg', (t) => {
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  scene.environment = pmrem.fromEquirectangular(t).texture; scene.environmentIntensity = 0.9;
  scene.background = t;
});
const key = new THREE.DirectionalLight(0xfff0dc, 2.2); key.position.set(4, 6, 5); scene.add(key);
scene.add(new THREE.HemisphereLight(0xaabbd8, 0x20232a, 0.6));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.8 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
const grid = new THREE.GridHelper(60, 60, 0x55505f, 0x2a2830); grid.position.y = 0.002; scene.add(grid);

const debris = createDebris();
scene.add(debris.group);
let kit: CarKit | null = null;
let update: ((sp: number, st: number, dt: number, l?: boolean, b?: number, w?: number, comp?: readonly [number, number, number, number]) => void) | null = null;
let carGroup: THREE.Group | null = null;
const stat = $('stat');

void loadScanCarById('kestrel').then((r) => {
  scene.add(r.group);
  carGroup = r.group;
  kit = r.group.userData.kit as CarKit;
  update = r.update as typeof update;
  kit.cockpit?.configure({ redlineRpm: 7600 });
  (window as unknown as { apexKit: CarKit }).apexKit = kit;
  stat.textContent = 'loaded';
});

// cameras: the same car-frame spots region.ts uses for Dash and Driver
const INSIDE: Record<string, { p: [number, number, number]; fov: number }> = { dash: { p: [0.4, 1.03, 0.14], fov: 74 }, driver: { p: [0.4, 1.1, -0.36], fov: 78 } };
let viewMode = 'orbit';
document.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => b.addEventListener('click', () => {
  viewMode = b.dataset.v!;
  document.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('on', x === b));
  controls.enabled = viewMode === 'orbit' || viewMode === 'arch';
  if (viewMode === 'arch') { camera.fov = 30; camera.position.set(2.6, 0.45, 2.3); controls.target.set(0.55, 0.42, 1.4); }
  if (viewMode === 'orbit') { camera.fov = 32; camera.position.set(4.4, 1.6, 5.4); controls.target.set(0, 0.6, 0); }
  camera.updateProjectionMatrix();
}));
const num = (id: string): number => Number(($(id) as HTMLInputElement).value);
let wave = -1;
$('wave').addEventListener('click', () => { wave = 0; });
const hit = (dx: number, dz: number): void => {
  if (!kit || !carGroup) return;
  const r = kit.damage.hit(dx, dz, 16);
  if (r) debris.spawn(carGroup.localToWorld(r.point.clone()), new THREE.Vector3(-dx * 3, 0, -dz * 3), 14, 0xb9531a);
};
$('hitF').addEventListener('click', () => hit(0, 1));
$('hitB').addEventListener('click', () => hit(0, -1));
$('hitL').addEventListener('click', () => hit(1, 0.15));
$('hitR').addEventListener('click', () => hit(-1, -0.2));
$('repair').addEventListener('click', () => kit?.damage.repair());
$('body').addEventListener('click', (e) => {
  if (!carGroup) return;
  const btn = e.currentTarget as HTMLButtonElement;
  const hide = !btn.classList.contains('on'); btn.classList.toggle('on', hide);
  carGroup.traverse((o) => { if (o instanceof THREE.LOD) o.visible = !hide; });
});

const clock = new THREE.Clock();
let t = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta()); t += dt;
  const heave = num('heave'), roll = num('roll'), steer = num('steer');
  const comp: [number, number, number, number] = [heave + roll, heave - roll, heave + roll, heave - roll];
  if (wave >= 0) {                                                // a bump running front to rear down the left side
    wave += dt;
    const bump = (c: number): number => Math.max(0, Math.sin(Math.min(Math.PI, (wave - c) * 6))) * 0.12 * (wave > c ? 1 : 0);
    comp[0] += bump(0); comp[2] += bump(0.25); comp[1] += bump(0.5) * 0.5; comp[3] += bump(0.75) * 0.5;
    if (wave > 1.5) wave = -1;
  }
  const mps = num('mph') / 2.23694;
  update?.(mps, steer, dt, false, 0, 0, comp);
  if (kit?.cockpit) {
    const inside = viewMode === 'driver';                        // as in the game: the Dash camera stays clear
    kit.cockpit.group.visible = inside;
    kit.cockpit.update({ steer, rpm: num('rpm'), speedMps: mps, gear: Math.max(1, Math.min(7, Math.round(num('mph') / 30) + 1)) });
  }
  if (carGroup && (viewMode === 'dash' || viewMode === 'driver')) {
    const L = INSIDE[viewMode];
    carGroup.updateMatrixWorld(true);
    camera.position.copy(carGroup.localToWorld(new THREE.Vector3(...L.p)));
    camera.quaternion.copy(carGroup.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.04, 0, 0)));
    if (camera.fov !== L.fov) { camera.fov = L.fov; camera.updateProjectionMatrix(); }
    camera.near = 0.14; camera.updateProjectionMatrix();
  } else {
    if (camera.near !== 0.05) { camera.near = 0.05; camera.updateProjectionMatrix(); }
    controls.update();
  }
  debris.update(dt, () => 0);
  if (kit) {
    const L = kit.damage.levels;
    stat.textContent = `damage  front ${(L.front * 100).toFixed(0)}%  rear ${(L.rear * 100).toFixed(0)}%  left ${(L.left * 100).toFixed(0)}%  right ${(L.right * 100).toFixed(0)}%\ncalls ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k`;
  }
  renderer.render(scene, camera);
});
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
