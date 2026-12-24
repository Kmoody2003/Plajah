// club-lab.html: a Blue Lantern room as the game draws it (dev only). ?room=blue-cellar&live=1&yaw=0.7&at=x,z&look=deg
// Arrow keys / WASD walk, with the room's own walls; L switches the show on and off.
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { CLUB_VENUES, type ClubVenueId } from '../../../../services/jazz/club/clubVenues';
import { CLUB_EXPOSURE, ClubInteriors } from './clubInterior';

const q = new URLSearchParams(location.search), id = (q.get('room') ?? 'blue-cellar') as ClubVenueId, yaw = Number(q.get('yaw') ?? 0.7);
let live = q.get('live') !== '0';
const renderer = new GPU.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = CLUB_EXPOSURE;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
const cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 200);
const rooms = new ClubInteriors(scene), info = document.getElementById('info')!;
const keys = new Set<string>(); addEventListener('keydown', (e) => { keys.add(e.code); if (e.code === 'KeyL') { live = !live; rooms.setLive(live); } }); addEventListener('keyup', (e) => keys.delete(e.code));
void (async () => {
  await renderer.init();
  const sp = await rooms.enter({ clubId: id, name: CLUB_VENUES[id].name, x: 120, z: -40, yaw, door: [120, -20] }, live);
  if (!sp) { info.textContent = 'the room did not build'; return; }
  const pos = new THREE.Vector3(sp.x, sp.y, sp.z); let look = sp.yaw + Number(q.get('look') ?? 0) * Math.PI / 180;
  const at = q.get('at')?.split(',').map(Number); if (at?.length === 2) { const w = rooms.toWorld(at[0], at[1]); pos.x = w.x; pos.z = w.z; }
  let t0 = performance.now(), frames = 0, fps = 0, tf = t0;
  renderer.setAnimationLoop(() => {
    const t = performance.now(), dt = Math.min(0.05, (t - t0) / 1000); t0 = t;
    rooms.update(dt, true);
    look += ((keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0) - (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0)) * dt * 1.8;
    const f = ((keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0)) * dt * 3;
    pos.x += Math.sin(look) * f; pos.z += Math.cos(look) * f;
    const h = rooms.wall(pos.x, pos.y, pos.z); if (h.d > 0) { pos.x -= h.ux * h.d; pos.z -= h.uz * h.d; }
    cam.position.set(pos.x, pos.y + 1.6, pos.z); cam.lookAt(pos.x + Math.sin(look), pos.y + 1.5, pos.z + Math.cos(look));
    renderer.render(scene, cam);
    if (++frames >= 30) { fps = Math.round(30000 / (t - tf)); tf = t; frames = 0; const l = rooms.toLocal(pos.x, pos.z); info.textContent = `${CLUB_VENUES[id].name} · ${live ? 'live' : 'dark'} · ${fps} fps · ${l.x.toFixed(1)}, ${l.z.toFixed(1)} · ${rooms.line(pos, live, 'Bebop · 1945–1955', '9:00 PM')}`; }
  });
  Object.assign(window, { clubLab: { rooms, cam, pos, band: () => import('./clubBand').then((m) => m.BAND_DEBUG), set: (x: number, z: number, deg: number) => { const w = rooms.toWorld(x, z); pos.x = w.x; pos.z = w.z; look = yaw + Math.PI + deg * Math.PI / 180; } } });
})();
