// Derby destruction lab (derby-lab.html): the physics derby on its own, light enough for any machine. A bowl with its barrier ring, eight of
// Kenne's derby03 cars (the player's car parked in the ring like a target the AI go for, kept in so they fight it out), the same DerbyGame,
// crush, panels and shrapnel code the game runs. ?seed=N picks the derby; ?t=S fast-forwards S seconds first; ?cam=x,y,z,tx,ty,tz frames a shot.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadVehicleModel } from '../vehicleModels';
import { DerbyGame, type DerbyArena } from '../venues/derbyGame';
import { buildCrushableRival, type Crushable, ShrapnelView, poseFromBody } from './derbyFx';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const Q = new URLSearchParams(location.search);
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa6bf);
scene.fog = new THREE.Fog(0x8fa6bf, 120, 320);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 600);
camera.position.set(0, 38, 62);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
new THREE.TextureLoader().load('/games/apex/tex/sky_golden.jpg', (t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; scene.environment = t; scene.background = t; });
const sun = new THREE.DirectionalLight(0xfff0dc, 2.4); sun.position.set(30, 50, 20); scene.add(sun);
scene.add(new THREE.HemisphereLight(0xaabbd8, 0x3a2a1c, 0.7));

const A: DerbyArena = { cx: 0, cz: 0, rot: 0, hw: 52, hd: 33, r: 14 };
// the mud floor and the jersey-barrier ring on the arena's rounded rectangle
const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 100), new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
{
  const barrier = new THREE.MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.85 });
  const geo = new THREE.BoxGeometry(3.0, 1.3, 0.6); geo.translate(0, 0.65, 0.3);
  const pts: [number, number, number][] = [];
  const ax = A.hw - A.r, az = A.hd - A.r;
  const perim = 4 * (ax + az) + 2 * Math.PI * A.r, n = Math.round(perim / 3.05);
  for (let i = 0; i < n; i++) {
    let s = (i / n) * perim;
    const seg = (L: number, f: (u: number) => [number, number, number]): boolean => { if (s <= L) { pts.push(f(s)); return true; } s -= L; return false; };
    const q = Math.PI / 2 * A.r;
    void (seg(2 * ax, (u) => [-ax + u, A.hd, 0]) || seg(q, (u) => { const a = u / A.r; return [ax + Math.sin(a) * A.r, az + Math.cos(a) * A.r, -a]; })
      || seg(2 * az, (u) => [A.hw, az - u, -Math.PI / 2]) || seg(q, (u) => { const a = u / A.r; return [ax + Math.cos(a) * A.r, -az - Math.sin(a) * A.r, -Math.PI / 2 - a]; })
      || seg(2 * ax, (u) => [ax - u, -A.hd, Math.PI]) || seg(q, (u) => { const a = u / A.r; return [-ax - Math.sin(a) * A.r, -az - Math.cos(a) * A.r, Math.PI - a]; })
      || seg(2 * az, (u) => [-A.hw, -az + u, Math.PI / 2]) || seg(q, (u) => { const a = u / A.r; return [-ax - Math.cos(a) * A.r, az + Math.sin(a) * A.r, Math.PI / 2 - a]; }));
  }
  const im = new THREE.InstancedMesh(geo, barrier, pts.length);
  const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  pts.forEach(([x, z], i) => {
    const [nx, nz] = pts[(i + 1) % pts.length], yaw = Math.atan2(-(nz - z), nx - x);           // along the ring to the next block
    im.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), qq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), one));
  });
  scene.add(im);
}

let game: DerbyGame | null = null, crush: Crushable[] = [], meshes: THREE.Group[] = [], shards: ShrapnelView | null = null;
let model: Awaited<ReturnType<typeof loadVehicleModel>> = null;
let hits = 0, hard = 0, torn = 0, paused = false, camMode = 'follow';
const P = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0 };
const level = Q.get('tier') === 'low' ? 2 : 1;

function applyEvents(now: number): void {
  const G = game!.phys!;
  for (const ev of G.drain()) {
    const c = crush[ev.car]; if (!c) continue;
    c.crush(ev, now);
    c.bend(G.ledgers[ev.car].parts.map((p) => p.bend));
    for (const p of ev.torn) { const i = G.ledgers[ev.car].parts.indexOf(p); const mm = c.detach(i, shards!.group); if (mm) { shards!.adopt(ev.car * 16 + i, mm); torn++; } }
  }
}

/** one frame of the derby: the parked player car drifts with what hits it, the game steps */
function stepGame(dt: number, now: number): void {
  const g = game!;
  const k = Math.exp(-dt * 1.6); P.vx *= k; P.vz *= k; P.w *= Math.exp(-dt * 2.5);
  P.x += P.vx * dt; P.z += P.vz * dt; P.yaw += P.w * dt;
  for (const h of g.step(dt, { x: P.x, z: P.z, yaw: P.yaw, v: P.vx * Math.sin(P.yaw) + P.vz * Math.cos(P.yaw), vx: P.vx, vz: P.vz, w: P.w })) { hits++; if (h.severity > 6) hard++; }
  if (g.playerOut) Object.assign(P, { x: g.playerOut.x, z: g.playerOut.z, yaw: g.playerOut.yaw, vx: g.playerOut.vx, vz: g.playerOut.vz, w: g.playerOut.w });
  g.player.hp = 100;
  applyEvents(now);
}

function start(): void {
  if (!model) return;
  for (const m of meshes) m.removeFromParent();
  shards?.dispose();
  const seed = Number(Q.get('seed') ?? 7);
  game = new DerbyGame(A, 7, seed, 600, { shards: level === 2 ? 140 : 240 });
  const me = game.player; Object.assign(P, { x: me.x, z: me.z, yaw: me.yaw, vx: 0, vz: 0, w: 0 });
  crush = []; meshes = []; hits = 0; hard = 0; torn = 0;
  game.cars.forEach((c) => { const r = buildCrushableRival(model!, c.paint, level); scene.add(r.group); meshes.push(r.group); crush.push(r.crush); });
  shards = new ShrapnelView(game.phys!.shrapnel); scene.add(shards.group);
  const ff = Number(Q.get('t') ?? 0);
  for (let t = 0; t < ff; t += 1 / 30) stepGame(1 / 30, t);
  for (const c of crush) c.flush(1e9, true);
}

void loadVehicleModel('derby03', { lods: [[0, 'lod0'], [22, 'lod1'], [60, 'lod2']] }).then((m) => { model = m; if (!m) { $('stat').textContent = 'derby03 failed to load'; return; } start(); });

document.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => { camMode = b.dataset.c!; document.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); }));
$('pause').onclick = () => { paused = !paused; $('pause').classList.toggle('on', paused); };
$('restart').onclick = () => start();
const camQ = Q.get('cam')?.split(',').map(Number);
if (camQ?.length === 6) camMode = 'fixed';

const focus = new THREE.Vector3(), camGoal = new THREE.Vector3();
let last = performance.now(), fps = 0, frames = 0, fpsT = 0;
let physMs = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  frames++; fpsT += dt; if (fpsT > 0.5) { fps = frames / fpsT; frames = 0; fpsT = 0; }
  if (game && !paused) {
    const t0 = performance.now();
    stepGame(dt, now / 1000);
    physMs = physMs * 0.9 + (performance.now() - t0) * 0.1;
    for (const c of crush) c.flush(now / 1000);
  }
  if (game) {
    game.cars.forEach((c, j) => poseFromBody(meshes[j], game!.phys!.bodies[j], 0));
    shards?.update();
    // follow: the latest hard hit's pair, else the middle of the running cars
    if (camMode === 'follow') {
      let best = -1, bd = 1e9;
      for (let i = 1; i < game.cars.length; i++) for (let j = i + 1; j < game.cars.length; j++) {
        const a = game.cars[i], b = game.cars[j]; if (!a.alive && !b.alive) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = i * 16 + j; }
      }
      if (best >= 0) { const a = game.cars[best >> 4], b = game.cars[best & 15]; focus.lerp(new THREE.Vector3((a.x + b.x) / 2, 0.8, (a.z + b.z) / 2), 1 - Math.exp(-dt * 2)); }
      const nr = Number(Q.get('near') ?? 1); camGoal.set(focus.x + 13 * nr, 1.2 + 6.3 * nr, focus.z + 15 * nr);
      camera.position.lerp(camGoal, 1 - Math.exp(-dt * 1.5)); controls.target.copy(focus);
    } else if (camMode === 'fixed' && camQ) { camera.position.set(camQ[0], camQ[1], camQ[2]); controls.target.set(camQ[3], camQ[4], camQ[5]); }
    controls.update();
    const G = game.phys!;
    const cr = G.ledgers.map((L, i) => `${i}: F${L.crush.front.toFixed(2)} R${L.crush.rear.toFixed(2)} L${L.crush.left.toFixed(2)} R${L.crush.right.toFixed(2)} ${game!.cars[i].alive ? Math.round(game!.cars[i].hp) + 'hp' : 'OUT'}`).join('\n');
    $('stat').textContent = `${fps.toFixed(0)} fps · physics ${physMs.toFixed(2)} ms/frame\nt ${game.time.toFixed(1)} s · running ${game.alive}/8 · hits ${hits} (hard ${hard})\nshards ${G.shrapnel.n} (moving ${G.shrapnel.awake()}) · panels off ${torn}\ncrush (m) per car:\n${cr}`;
  }
  renderer.render(scene, camera);
});
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
(window as unknown as { derbyLab: unknown }).derbyLab = { game: () => game, start };
