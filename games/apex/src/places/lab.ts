// shops-lab.html: Labrosse Street's storefronts alone, on a plain road. ?view=0..4 picks a camera, ?night=1 the evening.
import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { setGlassSky } from '../../../../playkit/parts/architecture';
import { matchSlots, type CityLot } from './slots';
import { buildShopStreet } from './street';

const q = new URLSearchParams(location.search), night = q.get('night') === '1', info = document.getElementById('info')!;
const renderer = new THREE.WebGPURenderer({ antialias: true });
await renderer.init();
renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = night ? 0.8 : 1.1;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(night ? 0x10141f : 0xa9c1d6);
scene.environment = await new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment() as unknown as THREE.Scene, 0.04).texture; scene.environmentIntensity = night ? 0.08 : 0.5;
const O = new THREE.Vector3(6899, 0, -226), along = new THREE.Vector3(-0.377, 0, 0.926), out = new THREE.Vector3(-0.926, 0, -0.377);     // the row's middle, the street's way, and toward the road
const sun = new THREE.DirectionalLight(0xfff1dd, night ? 0.05 : 3.2); sun.position.copy(O).addScaledVector(out, 60).addScaledVector(along, -50).add(new THREE.Vector3(0, 70, 0)); sun.target.position.copy(O);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 60, bottom: -60, far: 260 }); sun.shadow.bias = -0.0006; scene.add(sun, sun.target);
const slab = (w: number, off: number, y: number, c: number): void => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 420), new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.95 }));
  m.rotation.set(-Math.PI / 2, 0, Math.atan2(along.x, along.z)); m.position.copy(O).addScaledVector(out, off).setY(y); m.receiveShadow = true; scene.add(m);
};
slab(200, 0, -0.06, 0x596650); slab(16, 6, -0.03, 0x9a968e); slab(10, 14, 0, 0x37383a);
const { items } = await (await fetch('/games/apex/region/city.json')).json() as { items: CityLot[] };
const street = await buildShopStreet({ lots: matchSlots(items), groundAt: () => 0 });
scene.add(street.group); setGlassSky(night ? 0.05 : 0.6);
const views: [number, number, number, number, number][] = [[-70, 16, 3.2, -30, 1.8], [40, 12, 1.7, 14, 2.4], [0, 14, 2.2, -14, 2.6], [90, 40, 30, 0, 0], [-66, 9, 1.7, -73, 2.6]];
const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 3000);
const look = (i: number): void => { const [a, o, y, la, ly] = views[i]; cam.position.copy(O).addScaledVector(along, a).addScaledVector(out, o).setY(y); cam.lookAt(O.clone().addScaledVector(along, la).setY(ly)); };
look(Number(q.get('view') ?? 0));
info.textContent = `${street.stats.shops} shops, ${street.stats.draws} draws, ${street.stats.triangles.toLocaleString()} triangles, built in ${street.stats.ms} ms`;
(window as unknown as { shopsLab?: unknown }).shopsLab = { street, look, stats: street.stats };
renderer.setAnimationLoop(() => { street.update(cam.position, night ? 1 : 0); renderer.render(scene, cam); });
