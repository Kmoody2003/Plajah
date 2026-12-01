// Thumbnails for code-built parts: one shared small WebGL renderer, a three-quarter view framed on the part's
// bounds, transparent background. Browser-only. Used at save time (the cover image) and by the shelf for parts
// saved before covers existed. WebGL on purpose: thumbnails must render on every device, fast, without waiting
// for a WebGPU adapter.
import * as THREE from 'three';
import type { BuiltPart } from './build';
import { partObject } from './three';

let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;

function setup(size: number) {
  if (!shared) {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x221a2a, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(2, 3, 2.5); scene.add(key);
    const rim = new THREE.DirectionalLight(0xc4b5fd, 1.2); rim.position.set(-2, 1, -2); scene.add(rim);
    shared = { renderer, scene, camera: new THREE.PerspectiveCamera(30, 1, 0.01, 100) };
  }
  shared.renderer.setPixelRatio(1);
  shared.renderer.setSize(size, size, false);
  return shared;
}

/** Render a part to a square PNG (transparent background). Weapons lie diagonally so long blades fill the frame. */
export async function renderThumb(part: BuiltPart, size = 256): Promise<Blob> {
  const { renderer, scene, camera } = setup(size);
  const obj = partObject(part, THREE, { castShadow: false });
  if (part.family.category === 'weapon') obj.rotation.set(0, Math.PI / 2, -Math.PI / 4);
  else obj.rotation.y = -0.6;
  scene.add(obj);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(0.03, box.getSize(new THREE.Vector3()).length() / 2);
  const d = (r / Math.sin((camera.fov * Math.PI) / 360)) * 0.92;
  camera.position.copy(c).add(new THREE.Vector3(0.25, 0.3, 1).normalize().multiplyScalar(d));
  camera.near = d / 50; camera.far = d * 10; camera.lookAt(c); camera.updateProjectionMatrix();
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, camera);
  scene.remove(obj);
  obj.traverse((o: THREE.Object3D) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
  return new Promise((ok, bad) => renderer.domElement.toBlob(b => (b ? ok(b) : bad(new Error('Thumbnail failed.'))), 'image/png'));
}
