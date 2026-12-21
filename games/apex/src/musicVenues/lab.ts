// venue-lab.html: every music venue building, front three-quarter, day or night, live or dark (dev only).
import * as THREE from 'three';
import { buildVenue } from './buildings';
import { MUSIC_VENUES, venueStatus } from './venues';

const W = 760, H = 460;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
let night = 1, live = true;
const items = MUSIC_VENUES.map((v) => {
  const scene = new THREE.Scene();
  const b = buildVenue(v); scene.add(b.group);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x4a4f46, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x30281e, 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4); sun.position.set(-60, 80, 90); scene.add(sun);
  const R = Math.max(v.w, v.d, v.kind === 'opera' ? 10 : 0);
  const cam = new THREE.PerspectiveCamera(40, W / H, 0.5, 2000);
  cam.position.set(R * 0.9, R * 0.45 + 4, R * 1.35 + 12); cam.lookAt(0, Math.min(R * 0.18, 9), b.door[1] * 0.3);
  const fig = document.createElement('figure'), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cap = document.createElement('figcaption');
  fig.append(cv, cap); document.getElementById('grid')!.appendChild(fig);
  return { v, b, scene, hemi, sun, cam, cv, cap };
});
function draw(): void {
  const st = venueStatus;
  for (const it of items) {
    const s = st(it.v, Date.now());
    it.b.setState(live, night, (live ? `LIVE NOW · ${s.what}` : 'NEXT SHOW 9:00 PM').toUpperCase());
    it.scene.background = new THREE.Color(night ? 0x0a0d1a : 0x9fb8d2);
    it.hemi.intensity = night ? 0.12 : 1; it.sun.intensity = night ? 0.05 : 2.4;
    renderer.render(it.scene, it.cam);
    it.cv.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
    it.cap.textContent = `${it.v.name} · ${it.v.district} · ${it.v.channel}${s.live ? ' · on air now' : ''}`;
  }
  document.getElementById('info')!.textContent = `${items.length} venues`;
}
const btn = (id: string, f: () => void): void => { document.getElementById(id)!.onclick = () => { f(); for (const [a, b] of [['night', night === 1], ['day', night === 0], ['live', live], ['dark', !live]] as const) document.getElementById(a)!.classList.toggle('on', b); draw(); }; };
btn('night', () => { night = 1; }); btn('day', () => { night = 0; }); btn('live', () => { live = true; }); btn('dark', () => { live = false; });
setTimeout(draw, 200);
(window as unknown as { venueLab: unknown }).venueLab = { draw, set: (n: number, l: boolean) => { night = n; live = l; draw(); } };
