// street-cars-lab.html: every street car model side by side, the textured one in front of its light twin. ?back=1 from behind
import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DETAIL_CARS, loadDetailCar } from './streetCars';
import { loadCarLibraryModels, type LibraryVehicleRole } from './carLibraryInstancer';
import { farCarMaterial } from './tsl/libraryCarTsl';

const COLORS = [0xd9d9d6, 0x1f1f22, 0x9b1d20, 0x1f3e73, 0x3a5a40, 0xc9a24a, 0x8a8e93, 0x6b4a2f], q = new URLSearchParams(location.search), back = q.has('back') ? -1 : 1;
const r = new THREE.WebGPURenderer({ antialias: true }); r.setSize(innerWidth, innerHeight); r.toneMapping = THREE.ACESFilmicToneMapping; document.body.append(r.domElement); await r.init();
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb4c8); scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment()).texture; scene.environmentIntensity = 0.7;
const sun = new THREE.DirectionalLight(0xfff2dd, 3); sun.position.set(6, 12, 9 * back); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.95 })); scene.add(floor);
const light = await loadCarLibraryModels(), info: Record<string, unknown> = {}, m4 = new THREE.Matrix4(), yaw = 0.6 + (back < 0 ? Math.PI : 0);
await Promise.all((Object.keys(DETAIL_CARS) as LibraryVehicleRole[]).map(async (role, i) => {
  const car = await loadDetailCar(DETAIL_CARS[role]!), x = (i % 8) * 4.6 - 16.1, z = i < 8 ? 0 : 15, put = (g: THREE.BufferGeometry, m: THREE.Material, dz: number, c = COLORS[i % COLORS.length]): void => {
    const im = new THREE.InstancedMesh(g, m, 1); im.setMatrixAt(0, m4.makeRotationY(yaw).setPosition(x, 0, z + dz)); im.setColorAt(0, new THREE.Color(c)); im.frustumCulled = false; scene.add(im); };
  const l = light.get(role);
  if (l) put(l.geometry, farCarMaterial({ glassMinY: l.size.y * 0.62, glassMaxY: l.size.y * 0.93, glassZ0: -l.size.z * 0.3, glassZ1: l.size.z * 0.24, halfWid: l.size.x / 2, halfLen: l.size.z / 2, wheelY: 0.36, wheelR: 0.4 }, false), -6.5, DETAIL_CARS[role]!.own);
  if (car) { put(car.geometry, car.parked, 0); info[role] = { tris: car.geometry.getAttribute('position').count / 3, len: +car.length.toFixed(2), light: +(l?.size.z ?? 0).toFixed(2) }; } else info[role] = 'FAILED';
}));
const cam = new THREE.PerspectiveCamera(q.has('near') ? 17 : 38, innerWidth / innerHeight, 0.1, 300); cam.position.set(0, 15, 43); if (q.has('near')) cam.lookAt(+q.get('near')!, 0, 9); else cam.lookAt(0, 0, 4);
let n = 0; r.setAnimationLoop(() => { r.render(scene, cam); if (++n === 30) (window as unknown as { lab: unknown }).lab = info; });
