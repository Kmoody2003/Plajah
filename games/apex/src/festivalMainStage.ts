// The festival's main stage (the 'main' site in region/festival.json, Halcyon Shores): a touring-scale stage instead of the outposts' gantry.
// A 48 m deck under a truss roof on four towers, a 30 m LED wall that plays the Pulse look (bars and waves in the Plajah gradient), LED side
// columns, flown line arrays, a row of moving heads whose beams sweep the haze, a front-of-house tower and the crowd barrier.
// The wall and the beams animate from performance.now in an onBeforeRender, so they follow whatever clock the page runs on.
import * as THREE from 'three';

const GRAD = ['#A63BE6', '#D40055', '#FF8C00'];

export interface MainStage { group: THREE.Group; setLive: (on: boolean) => void }

/** the wall's picture: a spectrum of bars over a slow gradient wave, PULSE across it; drawn into a canvas each frame */
function wallPainter(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  let lastT = -1;
  const paint = (t: number) => {
    if (Math.abs(t - lastT) < 1 / 60) return;
    lastT = t;
    const bg = g.createLinearGradient(0, 0, w, h);
    const sh = (Math.sin(t * 0.3) + 1) / 2;
    bg.addColorStop(0, '#0a0012'); bg.addColorStop(0.5 + 0.3 * (sh - 0.5), '#24003a'); bg.addColorStop(1, '#0a0012');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // the wave
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = h * (0.55 + 0.18 * Math.sin(x / w * Math.PI * (2 + k) + t * (1.4 + k * 0.7)) * Math.sin(t * 0.9 + k));
        if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.strokeStyle = GRAD[k]; g.lineWidth = 6; g.globalAlpha = 0.85; g.stroke(); g.globalAlpha = 1;
    }
    // the bars, beating at 128 bpm
    const beat = Math.pow(1 - ((t * 128 / 60) % 1), 3);
    const n = 48, bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = 0.25 + 0.55 * Math.abs(Math.sin(i * 0.37 + t * 2.1) * Math.cos(i * 0.11 - t * 1.3)) + 0.2 * beat;
      const bh = v * h * 0.5;
      const gr = g.createLinearGradient(0, h, 0, h - bh); gr.addColorStop(0, GRAD[0]); gr.addColorStop(0.5, GRAD[1]); gr.addColorStop(1, GRAD[2]);
      g.fillStyle = gr; g.fillRect(i * bw + 2, h - bh, bw - 4, bh);
    }
    g.fillStyle = `rgba(255,255,255,${0.86 + 0.14 * beat})`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${Math.round(h * 0.34)}px Outfit, Inter, sans-serif`;
    g.fillText('PULSE', w / 2, h * 0.36);
    g.font = `600 ${Math.round(h * 0.07)}px Outfit, Inter, sans-serif`;
    g.fillStyle = '#ffb36b'; g.fillText('MAIN STAGE  ·  HALCYON SHORES', w / 2, h * 0.6);
    tex.needsUpdate = true;
  };
  return { tex, paint };
}

/** a beam: an open cone, bright at the fixture and fading to nothing, drawn additively (it lights the haze, not the scene) */
function beamGeometry(len: number, r: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(r, 0.12, len, 20, 8, true);
  geo.translate(0, -len / 2, 0);                                     // the fixture at the origin, the beam hanging down its -Y
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const k = Math.pow(1 + pos.getY(i) / len, 1.6); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.max(0, 1 - k); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function buildMainStage(): MainStage {
  const g = new THREE.Group(); g.name = 'festival-main-stage';
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f48, metalness: 0.85, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.7 });
  const deck = new THREE.MeshStandardMaterial({ color: 0x18181c, roughness: 0.55, metalness: 0.1 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = g) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; p.add(b); return b;
  };
  // the deck and its skirt; the stage faces +Z (the crowd)
  box(48, 2.2, 22, deck, 0, 1.1, 0);
  box(48.4, 2.2, 0.3, dark, 0, 1.1, 11.1);
  // four truss towers: a square lattice (corner chords and cross members)
  const tower = (x: number, z: number, h: number) => {
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) box(0.12, h, 0.12, steel, x + dx, h / 2 + 2.2, z + dz);
    for (let y = 2.2; y < h + 2.2; y += 1.2) { box(1.2, 0.06, 0.06, steel, x, y, z - 0.6); box(1.2, 0.06, 0.06, steel, x, y, z + 0.6); box(0.06, 0.06, 1.2, steel, x - 0.6, y, z); box(0.06, 0.06, 1.2, steel, x + 0.6, y, z); }
  };
  const H = 19;
  for (const x of [-23, 23]) for (const z of [-9, 8]) tower(x, z, H);
  // the roof grid
  for (const z of [-9, -3, 3, 8]) box(47.2, 0.9, 0.9, steel, 0, H + 2.6, z);
  for (const x of [-23, -11.5, 0, 11.5, 23]) box(0.9, 0.9, 18, steel, x, H + 2.6, -0.5);
  box(48, 0.2, 19, dark, 0, H + 3.2, -0.5);
  // the LED wall and two side columns
  const wallPaint = wallPainter(2048, 760);
  const wallMat = new THREE.MeshBasicMaterial({ map: wallPaint.tex, toneMapped: false });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 11.1), wallMat); wall.position.set(0, 9.6, -8.2); g.add(wall);
  box(30.8, 11.9, 0.4, dark, 0, 9.6, -8.5);
  const colMat = new THREE.MeshBasicMaterial({ map: wallPaint.tex, toneMapped: false });
  for (const x of [-19.5, 19.5]) { const c = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 14), colMat); c.position.set(x, 10.5, -6.5); g.add(c); box(4.8, 14.4, 0.3, dark, x, 10.5, -6.8); }
  // flown line arrays, each a curve of twelve boxes
  for (const x of [-26.5, 26.5]) for (let k = 0; k < 12; k++) { const b = box(1.4, 0.55, 1.1, dark, x, H - 0.4 - k * 0.6, 8 + k * 0.04); b.rotation.x = -k * 0.035; }
  // subs on the ground in front of the deck
  for (let k = -5; k <= 5; k++) if (Math.abs(k) > 1) box(1.3, 1.1, 1.1, dark, k * 3.4, 0.55, 12.4);
  // the crowd barrier
  for (let k = -12; k <= 12; k++) { box(1.9, 1.15, 0.08, steel, k * 2, 0.58, 15.5); box(0.06, 1.15, 0.9, steel, k * 2 - 0.95, 0.58, 15.9); }
  // front of house: a scaffold tower out in the field
  tower(0, 46, 7); box(6, 0.25, 4, deck, 0, 9.4, 46); box(6, 0.1, 4, dark, 0, 12.6, 46);
  // the moving heads: a row along the downstage truss and two upstage clusters; their beams sweep in the haze
  const beams: { fix: THREE.Object3D; beam: THREE.Mesh; ph: number; mat: THREE.MeshBasicMaterial; col: THREE.Color }[] = [];
  const fixGeo = new THREE.CylinderGeometry(0.25, 0.32, 0.5, 14);
  const lens = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const bGeo = beamGeometry(70, 3.2);
  const addBeam = (x: number, y: number, z: number, i: number) => {
    const fix = new THREE.Group(); fix.position.set(x, y, z); g.add(fix);
    const body = new THREE.Mesh(fixGeo, dark); fix.add(body);
    const lensM = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), lens); lensM.rotation.x = Math.PI / 2; lensM.position.y = -0.26; fix.add(lensM);
    const col = new THREE.Color(GRAD[i % 3]);
    const mat = new THREE.MeshBasicMaterial({ color: col, vertexColors: true, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
    const beam = new THREE.Mesh(bGeo, mat); beam.frustumCulled = false; beam.renderOrder = 5; fix.add(beam);
    beams.push({ fix, beam, ph: i * 0.61, mat, col });
  };
  let i = 0;
  for (let x = -21; x <= 21; x += 3.5) addBeam(x, H + 1.9, 8.6, i++);
  for (const x of [-15, -9, 9, 15]) for (const dz of [-0.6, 0.6]) addBeam(x, H + 1.9, -6 + dz, i++);
  let live = true;
  // the animation: the wall's picture and the beams' sweep, from the page clock, once per frame (the wall is drawn every frame it is in view)
  wall.onBeforeRender = () => {
    const t = performance.now() / 1000;
    wallPaint.paint(t);
    const beat = Math.pow(1 - ((t * 128 / 60) % 1), 2);
    for (const b of beams) {
      const sweep = Math.sin(t * 0.55 + b.ph) * 0.62, tilt = 0.32 + 0.28 * Math.sin(t * 0.37 + b.ph * 1.7);
      b.fix.rotation.set(Math.PI + tilt * -1 + 0.0, 0, sweep);          // the beam hangs down -Y: flipped up and leaned out over the crowd
      b.mat.opacity = live ? 0.12 + 0.16 * beat : 0;
      b.beam.visible = live;
    }
  };
  // the beams aim up into the sky and out over the field
  for (const b of beams) b.fix.rotation.set(Math.PI - 0.4, 0, 0);
  return { group: g, setLive: (on: boolean) => { live = on; } };
}
