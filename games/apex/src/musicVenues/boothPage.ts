/**
 * A booth at the Blue Lantern on a page of its own (blue-lantern.html?place=club&game=chess), for the Parlor and board games opened from the Games page: the same rooms, band
 * and booths as Apex's, without the city, so it opens in seconds. ?room=blue-cellar picks a room; otherwise it is the one the band is in.
 */
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import { CLUB_VENUES, type ClubVenueId } from '../../../../services/jazz/club/clubVenues';
import { CLUB_EXPOSURE, ClubInteriors } from './clubInterior';
import { BoothSeat } from './booth';
import { jazzClubAt } from './venues';
import { PLACE_GAME, tellPlace } from '../placeHost';

const q = new URLSearchParams(location.search), asked = q.get('room'), first = (asked && asked in CLUB_VENUES ? asked : jazzClubAt(Date.now())) as ClubVenueId;
const DENSITY = [1.5, 1.25, 1, 0.8, 0.65].filter((v) => v <= Math.max(1, devicePixelRatio)); let step = 0;

void (async () => {
  const renderer = new GPU.WebGPURenderer({ antialias: true }); await renderer.init();
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = CLUB_EXPOSURE; document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 200); scene.background = new THREE.Color(0x000000);
  const size = (): void => { renderer.setPixelRatio(DENSITY[step]); renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; size(); addEventListener('resize', size);
  const rooms = new ClubInteriors(scene, (o) => renderer.compileAsync(o, cam, scene));
  const go = async (to: ClubVenueId): Promise<boolean> => { await rooms.prepare(to); rooms.exit(); return !!(await rooms.enter({ clubId: to, name: CLUB_VENUES[to].name, x: 0, z: 0, yaw: 0, door: [0, 20] }, false)); };
  const booth = new BoothSeat({ rooms, canvas: renderer.domElement, appOrigin: () => (q.get('tvorigin') ?? '').replace(/\/$/, ''), banner: () => { /* the table's own label says where the band is */ }, go, left: () => { booth.hush(); tellPlace('leave'); } });
  addEventListener('keydown', (e) => { if (booth.key(e.code)) e.preventDefault(); });
  booth.warm(); if (!(await go(first)) || !booth.sit(0)) throw new Error('the room did not open');
  booth.seat.open(PLACE_GAME);
  let last = performance.now(), told = false, since = last, slow = 0, n = 0; const from = last;
  renderer.setAnimationLoop(() => {
    const t = performance.now(), ms = t - last, dt = Math.min(0.05, ms / 1000); last = t; if (!booth.active) return;
    booth.update(dt); booth.camera(cam, dt); renderer.render(scene, cam);
    if (!told && ((booth.seat.laid && rooms.readyMs > 400 && (rooms.bandUp || rooms.readyMs > 9000)) || t - from > 45_000)) { told = true; since = t + 6000; tellPlace('ready'); }
    // sharp where the machine can carry it: a second of slow frames takes the picture down a size
    if (told && t > since && !document.hidden && ms < 400) { n++; if (ms > 22) slow++; if (n >= 90) { if (slow > 45 && step < DENSITY.length - 1) { step++; size(); since = t + 1500; } n = slow = 0; } }
  });
  if (import.meta.env.DEV) Object.assign(window, { boothPage: { booth, rooms, cam, renderer, density: () => DENSITY[step] } });
})().catch((e) => { console.warn('[blue lantern] did not open', e); tellPlace('failed'); });
