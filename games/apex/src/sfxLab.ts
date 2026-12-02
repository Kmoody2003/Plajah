// Surface FX lab (sfx-lab.html): surfaceFx.ts on its own, so it can be looked at without the whole region (and without the region's reloads).
// Four ground zones (gravel, grass, asphalt, derby mud); a stand-in car drives a figure-eight across them with a chase camera behind it,
// a rival car circles in the mud. ?zone=gravel|grass|asphalt|mud keeps the car in one zone; ?tier=low|mid|high.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { DustFx } from './spray';
import { DebrisFx, TyreMarks, LensDirt, BodyMud, WheelTrack, pavedWheel, looseWheel, LENS_DIRT_GLSL, type FxTier, type LooseSurface } from './surfaceFx';

const q = new URLSearchParams(location.search);
const tier = (q.get('tier') ?? 'low') as FxTier;
const zoneLock = q.get('zone');
type Surf = 'gravel' | 'grass' | 'asphalt' | 'mud';
const ZONES: Record<Surf, [number, number]> = { gravel: [-60, -60], grass: [60, -60], asphalt: [-60, 60], mud: [60, 60] };
const surfAt = (x: number, z: number): Surf => (x < 0 ? (z < 0 ? 'gravel' : 'asphalt') : (z < 0 ? 'grass' : 'mud'));
const ground = (x: number, z: number): number => 0.25 * Math.sin(x * 0.11) * Math.cos(z * 0.09);

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb8cf); scene.fog = new THREE.Fog(0x9fb8cf, 80, 320);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 800);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6); sun.position.set(40, 60, 25); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, far: 200 });
scene.add(sun, sun.target, new THREE.HemisphereLight(0xbcd6ff, 0x5a4a36, 0.9));

// the ground, coloured per zone, with the same gentle undulation the debris lands on
const COLS: Record<Surf, number> = { gravel: 0x9b8a72, grass: 0x4d6b2c, asphalt: 0x3a3b3d, mud: 0x4a3524 };
for (const [s, [cx, cz]] of Object.entries(ZONES) as [Surf, [number, number]][]) {
  const g = new THREE.PlaneGeometry(120, 120, 60, 60); g.rotateX(-Math.PI / 2); g.translate(cx, 0, cz);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: COLS[s], roughness: s === 'mud' ? 0.45 : 0.95 }));
  m.receiveShadow = true; scene.add(m);
}

function makeCar(color: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 4.3), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 }));
  body.position.y = 0.65; body.castShadow = true; g.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 2.0), new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.2, metalness: 0.6 }));
  cab.position.set(0, 1.25, -0.3); cab.castShadow = true; g.add(cab);
  for (const [x, z] of [[0.85, 1.45], [-0.85, 1.45], [0.85, -1.45], [-0.85, -1.45]]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }));
    w.rotation.z = Math.PI / 2; w.position.set(x, 0.36, z); g.add(w);
  }
  scene.add(g); return g;
}
const car = makeCar(0x2a5aa8), rival = makeCar(0xd7262e);

const dust = new DustFx(scene); dust.clods = false; dust.rate = tier === 'low' ? 0.6 : tier === 'mid' ? 0.8 : 1;
dust.setTint(new THREE.Color(0.62, 0.48, 0.32));
const debris = new DebrisFx(scene, tier, ground);
debris.onCrumble = (x, y, z) => dust.puff(x, y, z, 0, 0, 0.35 + Math.random() * 0.3, 0.12);
const marks = new TyreMarks(scene, tier);
const lens = new LensDirt(tier);
const mud = new BodyMud(); mud.track('player', car); mud.track('rival', rival);
const wheels = new Map<string, WheelTrack[]>();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const lensPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tLensDirt: { value: lens.texture }, uLensDirtOn: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; ${LENS_DIRT_GLSL}
    void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; gl_FragColor = vec4(lensDirtApply(vUv, c), 1.0); }`,
});
composer.addPass(lensPass); composer.addPass(new OutputPass());

let exposure = 0;
function wheel(dt: number, id: string, wi: number, x: number, z: number, vx: number, vz: number, spd: number, scrub: number, spin: number, big: number, rateMul = 1): number {
  let ws = wheels.get(id); if (!ws) { ws = [0, 1, 2, 3].map(() => new WheelTrack()); wheels.set(id, ws); }
  const w = ws[wi], s = surfAt(x, z), y = ground(x, z);
  if (s === 'asphalt') {
    const carry = Math.max(w.dirt, w.mud), shed = pavedWheel(marks, w, x, y, z, scrub, spd * dt);
    if (shed > 0 && spd > 3 && w.dirt > w.mud && Math.random() < shed * 45 * rateMul) dust.puff(x, y, z, vx * 0.25, vz * 0.25, 0.45 + Math.random() * 0.5, 0.035 + carry * 0.09);
    return 0;
  }
  const ls: LooseSurface = s;
  looseWheel(w, ls, 0, dt);
  debris.wheel(dt, ls, x, y, z, vx, vz, spd, scrub, spin, 0, big, id, rateMul);
  if (ls !== 'mud') dust.wheel(dt, x, y, z, vx, vz, spd, ls === 'gravel' ? 1 : ls === 'grass' ? 0.35 : 0.6, scrub, big + 0.4);
  const kind = ls === 'mud' ? 0.15 : ls === 'grass' ? 0.4 : 1;
  return Math.min(1, Math.max(0, (spd - 3) / 22) * (0.55 + scrub) + spin * 0.5) * kind;
}

// the drive: a figure-eight through all four zones (or a circle inside one), sliding in the turns
let t = 0, yawPrev = 0;
const P = new THREE.Vector3(), Pn = new THREE.Vector3(), camPos = new THREE.Vector3(0, 3, -8);
function path(tt: number, out: THREE.Vector3): THREE.Vector3 {
  if (zoneLock === 'edge') { const a = tt * 0.42; return out.set(-60 + Math.cos(a) * 30, 0, Math.sin(a) * 30); }   // a circle half on gravel, half on asphalt
  if (zoneLock && zoneLock in ZONES) { const [cx, cz] = ZONES[zoneLock as Surf]; return out.set(cx + Math.sin(tt * 0.32) * 34, 0, cz + Math.sin(tt * 0.64) * 22); }
  return out.set(Math.sin(tt * 0.16) * 80, 0, Math.sin(tt * 0.32) * 60);
}
const stat = document.getElementById('stat')!;
let last = performance.now();
function frame(): void {
  const now = performance.now(), real = Math.min(0.6, (now - last) / 1000); last = now;
  // the browser pane on an iGPU runs at a frame or two a second: step the simulation in 50 ms pieces so its time keeps up with the clock
  const steps = Math.max(1, Math.ceil(real / 0.05));
  for (let k = 0; k < steps; k++) step(real / steps, k === steps - 1);
  requestAnimationFrame(frame);
}
let spd = 0, camReady = false;
function step(dt: number, draw: boolean): void {
  t += dt;
  path(t, P); path(t + 0.05, Pn);
  const vx = (Pn.x - P.x) / 0.05, vz = (Pn.z - P.z) / 0.05; spd = Math.hypot(vx, vz);
  const yaw = Math.atan2(vx, vz), yawRate = (yaw - yawPrev) / Math.max(dt, 1e-3); yawPrev = yaw;
  const slide = Math.min(1.2, Math.abs(yawRate) * 0.9);
  car.position.set(P.x, ground(P.x, P.z), P.z); car.rotation.y = yaw + Math.sign(yawRate) * slide * 0.25;   // a drift angle in the turns
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  let exp = 0;
  [[0.85, 1.45], [-0.85, 1.45], [0.85, -1.45], [-0.85, -1.45]].forEach(([ox, oz], wi) => {
    const x = P.x + cy * ox + sy * oz, z = P.z - sy * ox + cy * oz;
    exp += wheel(dt, 'player', wi, x, z, vx, vz, spd, slide + (wi >= 2 ? 0.25 : 0), 0, wi >= 2 ? 0.7 : 0.3) * 0.25;
    if (surfAt(x, z) === 'mud' && Math.random() < dt * (0.6 + slide * 2 + spd / 14)) mud.selfSplat('player', ox, oz, 0.02 + Math.random() * 0.03);
  });
  // the rival circles in the mud bowl
  const ra = t * 0.45, rx = 60 + Math.cos(ra) * 18, rz = 60 + Math.sin(ra) * 18, ryaw = -ra;
  rival.position.set(rx, ground(rx, rz), rz); rival.rotation.y = ryaw;
  const rvx = Math.sin(ryaw) * 8.1, rvz = Math.cos(ryaw) * 8.1;
  [[0.85, 1.45], [-0.85, 1.45], [0.85, -1.45], [-0.85, -1.45]].forEach(([ox, oz], wi) => {
    const x = rx + Math.cos(ryaw) * ox + Math.sin(ryaw) * oz, z = rz - Math.sin(ryaw) * ox + Math.cos(ryaw) * oz;
    wheel(dt, 'rival', wi, x, z, rvx, rvz, 8.1, 0.5, 0.3, 0.6, 0.6);
  });
  debris.bodies = [
    { id: 'player', x: car.position.x, y: car.position.y, z: car.position.z, yaw: car.rotation.y, hw: 0.95, hl: 2.2, h: 1.5 },
    { id: 'rival', x: rx, y: rival.position.y, z: rz, yaw: ryaw, hw: 0.95, hl: 2.2, h: 1.5 },
  ];
  debris.bodiesTtl = 0.3;
  // chase camera
  const want = new THREE.Vector3(P.x - sy * 5.8, ground(P.x, P.z) + 1.9, P.z - cy * 5.8);
  if (!camReady) { camPos.copy(want); camReady = true; } else camPos.lerp(want, 1 - Math.exp(-dt * 6));
  camera.position.copy(camPos); camera.lookAt(P.x + sy * 2, ground(P.x, P.z) + 0.9, P.z + cy * 2);
  sun.position.set(P.x + 40, 60, P.z + 25); sun.target.position.copy(car.position);
  dust.update(dt);
  debris.update(dt, camera);
  for (const h of debris.lensHits) lens.hit(h); debris.lensHits.length = 0;
  for (const h of debris.bodyHits) mud.splat(h.id, h.x, h.y, h.z, h.size); debris.bodyHits.length = 0;
  marks.update(dt); mud.update();
  exposure += (exp - exposure) * Math.min(1, dt * (exp > exposure ? 3 : 0.8));
  const paved = surfAt(P.x, P.z) === 'asphalt';
  lens.update(dt, exposure, exposure < 0.05 && (paved || exposure < 0.01), spd, 0, true);
  lensPass.uniforms.uLensDirtOn.value = lens.amount > 0 ? 1 : 0;
  if (!draw) return;
  composer.render();
  stat.textContent = `surface ${surfAt(P.x, P.z)}  ${(spd * 3.6).toFixed(0)} km/h  slide ${slide.toFixed(2)}\ndebris ${debris.live}  lens ${lens.amount.toFixed(2)}  exposure ${exposure.toFixed(2)}\nmud on car ${mud.count('player')} (pts ${mud.samples('player')})  rival ${mud.count('rival')}`;
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
(window as unknown as { sfxLab: unknown }).sfxLab = { debris, lens, marks, mud, setTime: (v: number) => { t = v; } };
// ?warm=N: simulate N seconds before the first frame (?at=T starts the path at time T)
t = Number(q.get('at') ?? 0);
for (let k = 0, n = Math.min(1200, Number(q.get('warm') ?? 0) * 20); k < n; k++) step(0.05, false);
requestAnimationFrame(frame);
