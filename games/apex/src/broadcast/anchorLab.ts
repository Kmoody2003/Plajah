// Race-day anchor lab (anchor-lab.html): Rhea at her media spot on a stand-in pit lane (pit wall, track, a few cars), framed the way
// the broadcast intro frames her, with the wind on and her recorded lines playing. Light enough to run without the 9 GB world.
import * as THREE from 'three/webgpu';
import { skinLightAmount } from '../../../../playkit/character/skinLight';
import { eyeOpticsAmount } from '../../../../playkit/character/eyeOptics';
import { hairLightAmount } from '../../../../playkit/character/hairLight';
import { ANCHOR_CLIPS, AnchorVoice, RaceDayAnchor, type AnchorClipId } from './anchor';

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fbad4);
scene.fog = new THREE.Fog(0xb8c8d8, 60, 420);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.0);
sun.position.set(-8, 14, 10); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
scene.add(sun, sun.target, new THREE.HemisphereLight(0xcfe3ff, 0x5a5046, 1.1));
const mat = (c: number, r = 0.9): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat(0x5e7a48));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
// the pit lane (concrete) runs along x; the anchor stands on it facing +z (the garages); behind her (-z): pit wall, track, grid
const lane = new THREE.Mesh(new THREE.PlaneGeometry(300, 14), mat(0x9a9894)); lane.rotation.x = -Math.PI / 2; lane.position.set(0, 0.01, 2); lane.receiveShadow = true;
const track = new THREE.Mesh(new THREE.PlaneGeometry(300, 16), mat(0x3a3b3e)); track.rotation.x = -Math.PI / 2; track.position.set(0, 0.012, -13); track.receiveShadow = true;
const wall = new THREE.Mesh(new THREE.BoxGeometry(300, 1.1, 0.5), mat(0xe8e6e0)); wall.position.set(0, 0.55, -4.2); wall.castShadow = true; wall.receiveShadow = true;
const fence = new THREE.Mesh(new THREE.BoxGeometry(300, 2.4, 0.05), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.6, transparent: true, opacity: 0.35 })); fence.position.set(0, 2.3, -4.2);
const garages = new THREE.Mesh(new THREE.BoxGeometry(300, 6.2, 14), mat(0xd8d6d2)); garages.position.set(0, 3.1, 16);
scene.add(lane, track, wall, fence, garages);
for (let i = 0; i < 10; i++) {                                              // the grid: two columns of car-sized boxes
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.75, 1.9), new THREE.MeshStandardMaterial({ color: [0xc8102e, 0x1d4ed8, 0xf5f5f5, 0x111111, 0xf59e0b][i % 5], roughness: 0.3, metalness: 0.5 }));
  body.position.y = 0.55; const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 0.5, 1.6), mat(0x223040, 0.2)); cab.position.set(-0.3, 1.15, 0);
  car.add(body, cab); car.position.set(-30 + i * 9, 0, -10 - (i % 2) * 6); car.traverse((o) => { o.castShadow = true; });
  scene.add(car);
}
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 2000);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

RaceDayAnchor.nodeSkin = !new URLSearchParams(location.search).has('plainskin');   // the lab renders on WebGPU (?plainskin: the WebGL-style skin)
const anchor = new RaceDayAnchor(scene, new THREE.Vector3(0, 0, 0), 0);
anchor.windDir.set(1, 0, 0.35).normalize();
let ctx: AudioContext | null = null;
const voice = new AnchorVoice(() => { ctx ??= new AudioContext(); return { ctx, dest: ctx.destination }; });
const ids = Object.keys(ANCHOR_CLIPS) as AnchorClipId[];
void voice.load(ids);
let shot = 'open', t = 0, k = 0;
const stat = document.getElementById('stat')!;
function setShot(s: string): void { shot = s; document.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.s === s)); }
document.querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) => b.addEventListener('click', () => setShot(b.dataset.s!)));
function speak(id?: AnchorClipId): boolean { const c = id ?? ids[k++ % ids.length]; return voice.play(c); }
document.getElementById('say')!.addEventListener('click', () => speak());

function frame(): void {
  const dt = 1 / 60;                                                       // fixed: headless frames come slowly
  t += dt;
  const head = anchor.head(new THREE.Vector3()), f = anchor.facing(new THREE.Vector3());
  const [dist, ang, drop, fov] = shot === 'face' ? [0.95, 0.25, 0.075, 18] : shot === 'hair' ? [1.1, 1.9, 0.06, 24] : shot === 'cheek' ? [0.8, 0.95, 0.075, 18] : shot === 'eyes' ? [0.42, 0.12, 0.085, 14] : shot === 'eyeside' ? [0.42, 0.8, 0.085, 14] : shot === 'filler' ? [2.75, -0.3, 0.3, 30] : shot === 'pit' ? [1.6, 0.14, 0.13, 30] : shot === 'wide' ? [6, 0.4, 0.7, 34] : shot === 'side' ? [2.2, 1.45, 0.25, 30] : shot === 'face' ? [0.9, 0, 0.02, 24] : [1.85, 0.26, 0.15, 30];   // face: a straight-on close-up for likeness scoring
  const c = Math.cos(ang), s = Math.sin(ang), dx = f.x * c + f.z * s, dz = f.z * c - f.x * s;
  const hx = 0.011 * Math.sin(t * 1.27) + 0.006 * Math.sin(t * 2.93 + 1.1), hy = 0.009 * Math.sin(t * 1.07 + 2) + 0.005 * Math.sin(t * 3.71);
  camera.position.set(head.x + dx * dist + dz * hx, head.y - 0.05 + hy, head.z + dz * dist - dx * hx);
  camera.lookAt(head.x, head.y - drop, head.z);
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  anchor.update(dt, voice.level(), camera.position);
  stat.textContent = `${anchor.ready ? 'ready' : anchor.failed ? 'FAILED' : 'building…'} · ${voice.current ?? 'quiet'} · level ${voice.level(0).toFixed(2)}`;
  void renderer.renderAsync(scene, camera).then(() => requestAnimationFrame(frame));
}
/** a plain sky to reflect: without one every dark, shiny thing (hair, eyes) is judged against nothing */
async function sky(): Promise<void> {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 32, 16), p = g.getAttribute('position'), c = new Float32Array(p.count * 3), low = new THREE.Color(0x6a6258), mid = new THREE.Color(0xdfe8f0), top = new THREE.Color(0x5d8fc9), k = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; if (y < 0) k.copy(mid).lerp(low, Math.min(1, -y * 8)); else k.copy(mid).lerp(top, Math.min(1, y * 1.6)); c.set([k.r, k.g, k.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(s, 0.02).texture;
}
void renderer.init().then(sky).then(() => requestAnimationFrame(frame));
/** the sun from `side` (radians round her, 0 = in her face), `up` 0..1, and how much sky; `real` 0 shows three's own skin light and painted eyes */
function light(side: number, up: number, sky = 1.1): void { scene.environmentIntensity = sky * 0.7; sun.position.set(Math.sin(side) * 12, 14 * up + 0.8, Math.cos(side) * 12); (scene.children.find((o) => (o as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight).intensity = sky * 0.3; }
function real(k: number): void { skinLightAmount.value = k; eyeOpticsAmount.value = k; hairLightAmount.value = k; }
(window as unknown as { anchorLab: unknown }).anchorLab = { light, real, anchor, voice, setShot, speak, get t() { return t; } };
