// booth-lab.html: a booth in a Blue Lantern room as the game draws it (dev only). ?room=blue-cellar (default: where the band is) &booth=0 &show=1 (the band here whatever the channel says) &game=chess &tvorigin=http://...
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { CLUB_VENUES, type ClubVenueId } from '../../../../services/jazz/club/clubVenues';
import { CLUB_EXPOSURE, ClubInteriors } from './clubInterior';
import { BoothSeat } from './booth';
import { jazzClubAt } from './venues';

const q = new URLSearchParams(location.search), id = (q.get('room') ?? jazzClubAt(Date.now())) as ClubVenueId;
const renderer = new GPU.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = CLUB_EXPOSURE;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 200), rooms = new ClubInteriors(scene);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
const go = async (to: ClubVenueId): Promise<boolean> => { await rooms.prepare(to); rooms.exit(); return !!(await rooms.enter({ clubId: to, name: CLUB_VENUES[to].name, x: 120, z: -40, yaw: 0.7, door: [120, -20] }, false)); };
const booth = new BoothSeat({ rooms, canvas: renderer.domElement, appOrigin: () => q.get('tvorigin') ?? '', banner: (t, s) => console.log('[booth]', t, s ?? ''), go, left: () => console.log('[booth] left') });
addEventListener('keydown', (e) => { if (booth.key(e.code)) e.preventDefault(); });
void (async () => {
  await renderer.init(); if (!(await go(id))) return;
  booth.sit(Number(q.get('booth') ?? 0)); if (q.get('game') !== null) booth.seat.open(q.get('game')!);
  let t0 = performance.now();
  renderer.setAnimationLoop(() => { const t = performance.now(), dt = Math.min(0.05, (t - t0) / 1000); t0 = t; booth.update(dt); if (q.get('show') === '1') { rooms.setLive(true); rooms.update(0, true, booth.heardMs); } if (!booth.active) return; booth.camera(cam, dt); renderer.render(scene, cam); });
  Object.assign(window, { boothLab: { booth, rooms, cam, go } });
})();
