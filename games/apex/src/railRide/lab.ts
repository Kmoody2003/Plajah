// ride-lab.html (dev only): the observation car on a real line from the map with plain hills outside, so the coach, the seat and the games on its table can be
// looked at without loading Apex. ?line=gen-rail-scenic&night=1&rain=1&tunnel=1&game=chess&tvorigin=http://127.0.0.1:3266
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { TrainSim, layoutRail } from '../sim/rail';
import { featuresToSim } from '../sim/data';
import { buildRoadGraph } from '../sim/network';
import { profileModeAt } from '../sim/railProfile';
import { RailRide } from './ride';
import { coachAt } from './rideMath';
const q = new URLSearchParams(location.search), night = Number(q.get('night') ?? 0), renderer = new GPU.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = night ? 1.25 : 0.95; document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 9000), sky = new THREE.Color(night ? 0x0a1428 : 0x9cc4ea); scene.background = sky; scene.fog = new THREE.Fog(sky, 400, 5200);
const sun = new THREE.DirectionalLight(0xffe2b8, night ? 0.08 : 3), hemi = new THREE.HemisphereLight(0xbcd8ff, 0x5a5238, night ? 0.12 : 1.1); sun.position.set(-3, 4, 2); scene.add(sun, hemi);
const hill = (x: number, z: number): number => 22 + Math.sin(x * 0.0031) * 26 + Math.cos(z * 0.0027 + x * 0.0009) * 30 + Math.sin(x * 0.012 + z * 0.009) * 5;
void (async () => {
  await renderer.init();
  const map = await (await fetch('/games/apex/region/user_map.json')).json(), data = featuresToSim(map, { roads: [] } as never), net = layoutRail(data.rails, data.stations, hill, buildRoadGraph([]), null), sim = new TrainSim(net, 1, 9.3 * 3600);
  const line = net.lines.find((l) => l.id === (q.get('line') ?? 'gen-rail-scenic')) ?? net.lines[0], t = sim.trains.find((x) => x.line === line.index && x.kind === 'passenger') ?? sim.trains.find((x) => x.kind === 'passenger' && !net.lines[x.line].city)!;
  const place = { x: 0, z: 0, yaw: 0, y: 0 }; sim.place(t, 60, place);
  const g = new THREE.PlaneGeometry(9000, 9000, 300, 300).rotateX(-Math.PI / 2), P = g.attributes.position, L = net.lines[t.line].profile;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i) + place.x, z = P.getZ(i) + place.z; let d = 1e9, y = 0; for (let k = 0; k < L.pts.length; k += 2) { const e = Math.hypot(L.pts[k][0] - x, L.pts[k][1] - z); if (e < d) { d = e; y = L.y[k]; } } const m = Math.max(0, 1 - Math.max(0, d - 45) / 130); P.setXYZ(i, x, hill(x, z) * (1 - m) + (y - 1.4) * m, z); }
  g.computeVertexNormals(); scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x5f7a3a, roughness: 1 })));
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(3, 12, 7), new THREE.MeshStandardMaterial({ color: 0x24452a, roughness: 1 }), 3000), m4 = new THREE.Matrix4(); let n = 0;
  for (let i = 0; i < 30000 && n < 3000; i++) { const k = Math.floor(Math.random() * L.pts.length), a = Math.random() * 6.28, r = 22 + Math.random() ** 2 * 260, x = L.pts[k][0] + Math.cos(a) * r, z = L.pts[k][1] + Math.sin(a) * r; if (Math.hypot(x - place.x, z - place.z) > 4300) continue; trees.setMatrixAt(n++, m4.makeTranslation(x, L.y[k] + 4.6, z)); } trees.count = n; trees.frustumCulled = false; scene.add(trees);
  const ride = new RailRide({ scene, sim, rail: { riding: null } as never, canvas: renderer.domElement, appOrigin: () => q.get('tvorigin') ?? '', banner: () => { /* none here */ }, left: () => { document.title = 'left'; } });
  if (q.get('tunnel')) { let b = [0, 0]; for (let s = 0, a = -1; s <= L.len; s += 10) { if (profileModeAt(L, s) === 'tunnel') { if (a < 0) a = s; if (s - a > b[1] - b[0]) b = [a, s]; } else a = -1; } console.info('longest tunnel', b); t.s = (t.dir > 0 ? b[0] : b[1]) + t.dir * (60 + Number(q.get('tunnel'))); t.v = 0; }
  await ride.board(t); if (q.get('game') !== null) ride.seat.open(q.get('game')!);
  let last = performance.now(); const ms: number[] = [];
  renderer.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); ms.push(now - last); if (ms.length > 1200) ms.shift(); last = now; sim.step(dt); ride.update(dt, { night, exposure: renderer.toneMappingExposure, sun: sun.color, sky: hemi.color, clear: q.get('rain') ? 0.3 : 1, rain: Number(q.get('rain') ?? 0) }); ride.camera(cam, dt); renderer.render(scene, cam); });
  addEventListener('keydown', (e) => ride.key(e.code)); addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
  Object.assign(window, { rideLab: { ride, sim, ms, renderer, at: () => coachAt(t) } });
})();
