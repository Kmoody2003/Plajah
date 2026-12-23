// A bench for the building kit: the castle (and any kit building) on plain ground in a late-afternoon sun, loading in
// seconds. arch-lab.html?eye=x,y,z&look=x,y,z (castle-local metres) · &rain=1 · &surf=stone (one surface) · &part=keep
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { rainAmount, setReflectEnabled, setSurfaceDetail, sheetMaterial, uvMaterial } from './core/materials';
import { sengokuSurfaces, weatherBuilding } from './buildingWeather';
import { builtMaterial, WOODS } from './builtSurfaces';
import { buildCastle, CASTLE_HILL, KEEP_FACE, rimDistance } from './castle';

const q = new URLSearchParams(location.search), vec = (k: string, d: number[]) => new THREE.Vector3(...((q.get(k)?.split(',').map(Number) ?? d) as [number, number, number]));
setReflectEnabled(false); setSurfaceDetail(q.get('detail') !== '0'); rainAmount.value = Number(q.get('rain') ?? 0);
const R = new THREE.WebGPURenderer({ antialias: true }); await R.init();
R.setSize(innerWidth, innerHeight); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.95; document.body.append(R.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xa9b9c9); scene.fog = new THREE.Fog(0xa9b9c9, 200, 900);
scene.add(new THREE.HemisphereLight(0xa8b8d0, 0x9a6a40, 0.55));   // the game's golden hour (look.ts), its photographed sky in every surface
{ const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js'), sky = await new HDRLoader().loadAsync('/games/era-clash/3d/assets/hdri/qwantani_sunset-2k.hdr'); sky.mapping = THREE.EquirectangularReflectionMapping; scene.environment = sky; scene.environmentIntensity = 0.9; }
const sun = new THREE.DirectionalLight(0xffe2ba, 4.2); const dir = new THREE.Vector3(-0.62, 0.62, 0.62).applyAxisAngle(new THREE.Vector3(0, 1, 0), Number(q.get('sun') ?? 0));
sun.position.copy(dir).multiplyScalar(160); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.06; sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, far: 400 }); scene.add(sun);

const plaster = weatherBuilding(builtMaterial('shikkui'), 'plaster', { stain: 0.6, flake: 0.42 });
const surf = sengokuSurfaces({ plaster }), t0 = performance.now();
const c = buildCastle(surf);
const root = new THREE.Group(); root.add(c.keep, c.bailey); root.position.set(-CASTLE_HILL.x, -CASTLE_HILL.top, -CASTLE_HILL.z);
const turn = new THREE.Group(); turn.add(root); turn.rotation.y = -KEEP_FACE; scene.add(turn);
const part = q.get('part'), only = q.get('surf'); if (part) { c.keep.visible = part === 'keep'; c.bailey.visible = part !== 'keep'; }
let tris = 0, near = 0; root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const n = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; if (m.name.startsWith('near')) near += n; else tris += n; if (only && !m.name.endsWith(only)) m.visible = false; });
if (q.get('set') === 'works') {   // the smaller structures in a row: bridge, storehouse, lantern, gate, camp, shrine
  turn.visible = false;
  const W2 = await import('./archLabWorks'); scene.add(W2.works(surf));
}
const gnd = new THREE.PlaneGeometry(400, 400, 400, 400).rotateX(-Math.PI / 2), gp = gnd.attributes.position;
{ const v = new THREE.Vector3(), a = new THREE.Vector3(0, 1, 0); for (let i = 0; i < gp.count; i++) { v.set(gp.getX(i), 0, gp.getZ(i)).applyAxisAngle(a, KEEP_FACE); const d = rimDistance(v.x + CASTLE_HILL.x, v.z + CASTLE_HILL.z); gp.setY(i, d < -1.6 ? 0 : d < 0.4 ? -10 * (d + 1.6) / 2 : -10 - Math.min(12, d * 0.12)); } gnd.computeVertexNormals(); }
{ const uv = gnd.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, gp.getX(i) / 3, gp.getZ(i) / 3); }
const g = new THREE.Mesh(gnd, uvMaterial('forrest_ground_01', [1, 1])); g.receiveShadow = true; scene.add(g);
const cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 42), innerWidth / innerHeight, 0.1, 2000); cam.position.copy(vec('eye', [-62, 22, 96]));
const ctl = new OrbitControls(cam, R.domElement); ctl.target.copy(vec('look', [0, 14, 0])); ctl.update();
addEventListener('resize', () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
const W = window as unknown as Record<string, unknown>;
W.view = (e: number[], l: number[], fov = 42) => { cam.position.set(e[0], e[1], e[2]); ctl.target.set(l[0], l[1], l[2]); cam.fov = fov; cam.updateProjectionMatrix(); ctl.update(); };
Object.assign(W, { R, scene, cam, castle: c, THREE });
let frames = 0; R.setAnimationLoop(() => { ctl.update(); R.render(scene, cam); W.lab = { frames: ++frames, tris, near, buildMs: Math.round(built), calls: R.info.render.drawCalls }; });
const built = performance.now() - t0;
