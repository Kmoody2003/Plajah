import * as THREE from 'three';
import { loadVehicleModel } from './vehicleModels';

// The vehicle review page (vehicle-review.html): each sheet-built vehicle from the side, the front and three-quarter; window.vehicleShots() for scripts.
const ids = (new URLSearchParams(location.search).get('ids') ?? 'monster,derby03').split(',');
const W = 1500, H = 420 * ids.length;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8d9aa6);
scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x5a5048, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(5, 9, 6); scene.add(sun);
renderer.setScissorTest(true);
(async () => {
  for (const [row, id] of ids.entries()) {
    const m = await loadVehicleModel(id); if (!m) continue;
    const obj = m.lod(); scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const R = Math.max(s.x, s.y, s.z);
    for (const [k, dir] of [[0, [1, 0.12, 0]], [1, [0, 0.12, 1]], [2, [0.85, 0.5, 0.95]]] as [number, number[]][]) {
      const cam = new THREE.PerspectiveCamera(24, (W / 3) / 420, 0.1, 200);
      cam.position.copy(c).add(new THREE.Vector3(...dir).normalize().multiplyScalar(R * 2.6)); cam.lookAt(c);
      const x = k * W / 3, y = H - (row + 1) * 420;
      renderer.setViewport(x, y, W / 3, 420); renderer.setScissor(x, y, W / 3, 420);
      for (const l of obj.levels) l.object.visible = l === obj.levels[0];
      renderer.render(scene, cam);
    }
    scene.remove(obj);
  }
  (window as unknown as { vehicleShots: () => string }).vehicleShots = () => renderer.domElement.toDataURL('image/png');
})();
