import * as THREE from 'three';
import { makeHeliRig, makePlaneRig, type AircraftRig } from './models';

// The aircraft review page (aircraft-review.html): each code-built aircraft rendered in its sheet's views with an orthographic camera, in colour and as a
// black silhouette. window.aircraftViews() returns the images for scripts/apex-aircraft-score.py.

type View = 'side' | 'top' | 'front' | 'three';
interface Spec { id: string; make: () => AircraftRig; sideFrom: 1 | -1 }       // sideFrom: which flank the sheet's side view shows (+1 = left, nose to the left)
const SPECS: Spec[] = [
  { id: 'skylark', make: () => makePlaneRig('skylark'), sideFrom: 1 },
  { id: 'pelican', make: () => makePlaneRig('pelican'), sideFrom: -1 },
  { id: 'swift', make: () => makePlaneRig('swift'), sideFrom: 1 },
  { id: 'heron', make: () => makeHeliRig(), sideFrom: 1 },
];

const W = 900, H = 520;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(3, 8, 5); scene.add(sun);
const silM = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });

function shot(obj: THREE.Object3D, view: View, side: 1 | -1, sil: boolean): string {
  const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  let cam: THREE.Camera;
  if (view === 'three') {
    const p = new THREE.PerspectiveCamera(30, W / H, 0.1, 200); p.position.set(c.x + side * s.z * 0.9, c.y + s.y * 1.6 + 2, c.z + s.z * 1.1); p.lookAt(c); cam = p;
  } else {
    const [w, h] = view === 'side' ? [s.z, s.y] : view === 'top' ? [s.x, s.z] : [s.x, s.y];
    const k = Math.max(w / W, h / H) * 1.04, o = new THREE.OrthographicCamera(-W * k / 2, W * k / 2, H * k / 2, -H * k / 2, 0.1, 200);
    if (view === 'side') { o.position.set(c.x + side * 60, c.y, c.z); o.up.set(0, 1, 0); }
    else if (view === 'top') { o.position.set(c.x, c.y + 60, c.z); o.up.set(0, 0, 1); }
    else { o.position.set(c.x, c.y, c.z + 60); o.up.set(0, 1, 0); }
    o.lookAt(c); cam = o;
  }
  scene.background = new THREE.Color(sil ? 0xffffff : 0xf2f0ea);
  const hidden: THREE.Object3D[] = [];
  obj.traverse((o) => {                                                                   // blur discs and decals are not part of the shape
    const m = (o as THREE.Mesh).material as THREE.Material & { opacity?: number; transparent?: boolean };
    if (m && m.transparent && (m.opacity === 0 || sil)) { if (o.visible) { hidden.push(o); o.visible = false; } }
  });
  scene.overrideMaterial = sil ? silM : null;
  scene.add(obj); renderer.render(scene, cam); scene.remove(obj);
  scene.overrideMaterial = null; hidden.forEach((o) => { o.visible = true; });
  return renderer.domElement.toDataURL('image/png');
}

const out: Record<string, Record<string, string>> = {};
const rows = document.getElementById('rows')!;
const rigs = SPECS.map((sp) => sp.make());
await new Promise((r) => setTimeout(r, 5000));                                            // the sheet-built models load (models.ts swaps them in)
for (const [si, sp] of SPECS.entries()) {
  const rig = rigs[si]; rig.update(0, 0, undefined, true);
  const rotor = rig.group.userData.rotor as THREE.Object3D | undefined;
  const r: Record<string, string> = {};
  for (const v of ['side', 'top', 'front', 'three'] as View[]) {
    if (rotor) rotor.rotation.y = v === 'front' ? 0 : Math.PI / 4;                       // as the sheet draws the blades: side-on from the front, an X from above, foreshortened from the side
    r[v] = shot(rig.group, v, sp.sideFrom, false); r[v + '_sil'] = shot(rig.group, v, sp.sideFrom, true);
  }
  out[sp.id] = r;
  const d = document.createElement('div'); d.className = 'row';
  d.innerHTML = `<h2>${sp.id}</h2><div class="views">${['side', 'top', 'front', 'three'].map((v) => `<img src="${r[v]}" title="${v}">`).join('')}</div>`;
  rows.appendChild(d);
}
(window as unknown as { aircraftViews: () => typeof out }).aircraftViews = () => out;
