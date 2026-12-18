import * as THREE from 'three';
import { type AirportLayout, type AirportSim, type RunwayL, toWorld } from './sim/airport';
import type { GaTraffic } from './sim/gaTraffic';
import { distToPoly, pointInPoly, type P2 } from './sim/geom';
import { piece } from './library/modelled';
import { mergeStaticScenery } from './carBatch';
import { airportKeepOut } from './sim/airfieldClear';
import { AIRLINER } from './airportModels';
import { buildAirportLife } from './airportLife';
import { CAMERA, CONCOURSE_A, DEPARTURES_DECK, EAST_TERMINAL, HEADHOUSE, HELIPADS, KERBS, KIPT, LIVE_RADIUS, RAIL_STATION, distToAirport, landsideSites, type BuildingDef } from './sim/halcyon';

/**
 * The airfield in the world: runways with their markings, taxiways, aprons with stands, the terminals with jet bridges, the control tower,
 * hangars, approach and edge lights, a windsock, the perimeter fence; at Halcyon also the departures deck, cargo sheds, the GA ramp's
 * T-hangars, FBO and helipads. The aircraft, crews, crowds, landside traffic and parked cars are the populated layer (airportLife.ts).
 * Static geometry is merged per 600 m cell; everything is hidden beyond LIVE_RADIUS of the field.
 */
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const rng = (seed: number): (() => number) => { let s = seed | 0 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };

export interface AirportScenes {
  group: THREE.Group;
  update: (now: number, dt: number, cam?: THREE.Vector3) => void;
  /** within `pad` metres of runway, taxiway or apron paving */
  paved: (x: number, z: number, pad: number) => boolean;
  /** anywhere on the airfield, including the grass strip and buildings, with a margin */
  inside: (x: number, z: number, margin: number) => boolean;
  /** meshes the car can drive on */
  surfaces: THREE.Mesh[];
  shots: { name: string; cam: [number, number, number]; at: [number, number, number] }[];
  /** counts of what the populated layer drew last frame (for tests and the dev console) */
  stats: () => Record<string, number>;
}

export function buildAirportScenes(o: { L: AirportLayout; sim: AirportSim | null; ga?: GaTraffic | null; ground: (x: number, z: number) => number }): AirportScenes {
  const { L } = o, group = new THREE.Group(); group.name = 'airport';
  const Y = L.elevation;                      // the field is graded flat at this height
  const surfaces: THREE.Mesh[] = [];
  const statics = new THREE.Group(); statics.name = 'airport-static'; group.add(statics);
  const asphaltTex = (draw?: (g: CanvasRenderingContext2D) => void, w = 256, h = 256, rep?: [number, number]): THREE.CanvasTexture => canvasTex(w, h, (g) => {
    const r = rng(5); g.fillStyle = '#3d3f42'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w * h / 12; i++) { const v = 45 + r() * 38; g.fillStyle = `rgba(${v},${v},${v + 2},0.55)`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    draw?.(g);
  }, rep);
  const mat = (map: THREE.Texture, polyOffset = -2): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: polyOffset, polygonOffsetUnits: polyOffset });
  const quad = (a: P2, b: P2, halfW: number, y: number, m: THREE.Material, vlen: number, drive = true, parent: THREE.Object3D = statics): THREE.Mesh => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * halfW, nz = dx / l * halfW;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([a[0] + nx, y, a[1] + nz, a[0] - nx, y, a[1] - nz, b[0] + nx, y, b[1] + nz, b[0] - nx, y, b[1] - nz], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, l / vlen, 1, l / vlen], 2)); g.setIndex([0, 2, 1, 1, 2, 3]); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; if (drive) surfaces.push(mesh); parent.add(mesh); return mesh;
  };

  // ---- runways: markings painted on one long texture each ----
  const shoulder = 7.5;
  const drawRunway = (R: RunwayL, labels: [string, string]): void => {
    const RW = R.width, RL = R.len, tw = 256, th = 2048, k = th / RL;
    const rwTex = asphaltTex((g) => {
      g.fillStyle = '#f2f2ee';
      const px = tw / (RW + shoulder * 2), x0 = shoulder * px;
      g.fillRect(x0 + 1.2 * px, 0, 0.4 * px, th); g.fillRect(tw - x0 - 1.6 * px, 0, 0.4 * px, th);                            // edge lines
      for (let s = 40; s < RL - 40; s += 50) g.fillRect(tw / 2 - 0.45 * px, th - (s + 30) * k, 0.9 * px, 30 * k);              // centre dashes
      const nb = Math.max(4, Math.round(RW / 6)), bars = (u0: number, dir: number): void => { for (let i = 0; i < nb; i++) { const cx = x0 + (RW / (nb + 1)) * (i + 1) * px; g.fillRect(cx - 0.9 * px, th - (dir > 0 ? u0 + 36 : u0 - 6) * k, 1.8 * px, 30 * k); } };
      bars(0, 1); bars(RL, -1);
      if (R.use === 'airline') {
        for (const u of [300, 450, 600, 750, 900]) { const w = u === 300 ? 8 : 5, d = u === 300 ? 45 : 22; for (const sd of [-1, 1]) g.fillRect(tw / 2 + sd * 9 * px - (sd > 0 ? 0 : w * px), th - (u + d) * k, w * px, d * k); }
        for (const u of [RL - 300, RL - 450, RL - 600]) for (const sd of [-1, 1]) g.fillRect(tw / 2 + sd * 9 * px - (sd > 0 ? 0 : 5 * px), th - (u + 22) * k, 5 * px, 22 * k);
      }
      g.save(); g.fillStyle = '#f2f2ee'; g.font = `700 ${Math.round(Math.min(26, RW * 0.5) * px)}px Arial, sans-serif`; g.textAlign = 'center';
      g.translate(tw / 2, th - 90 * k); g.fillText(labels[0], 0, 0); g.restore();
      g.save(); g.fillStyle = '#f2f2ee'; g.font = `700 ${Math.round(Math.min(26, RW * 0.5) * px)}px Arial, sans-serif`; g.textAlign = 'center'; g.translate(tw / 2, 90 * k); g.rotate(Math.PI); g.fillText(labels[1], 0, 0); g.restore();
    }, tw, th);
    rwTex.wrapS = rwTex.wrapT = THREE.ClampToEdgeWrapping;
    const q = quad(R.a, R.b, RW / 2 + shoulder, Y + 0.05, mat(rwTex, -3), RL); q.name = 'runway-' + R.id;
    (q.geometry.attributes.uv as THREE.BufferAttribute).array.set([0, 0, 1, 0, 0, 1, 1, 1]); q.geometry.attributes.uv.needsUpdate = true;
  };
  for (const R of L.runways) {
    const [n1, n2] = R.designator.split('/');
    const lr = L.halcyon && R.use === 'airline' ? (R.id === '09R' ? ['R', 'L'] : ['L', 'R']) : ['', ''];
    drawRunway(R, [n1 + lr[0], n2 + lr[1]]);
  }
  // ---- taxiways with a yellow centre line ----
  const taxiMat = mat(asphaltTex((g) => { g.fillStyle = '#e8c52a'; g.fillRect(124, 0, 8, 120); }, 256, 256), -3);
  L.taxiways.forEach((t, ti) => { const half = L.halcyon && ti === 11 ? 9 : 13; for (let i = 0; i < t.length - 1; i++) quad(t[i], t[i + 1], half, Y + 0.04, taxiMat, 60); });
  // ---- aprons: concrete polygons ----
  const concreteTex = canvasTex(256, 256, (g) => { const r = rng(2); g.fillStyle = '#9b9a95'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 2500; i++) { const v = 130 + r() * 50; g.fillStyle = `rgba(${v},${v},${v - 4},0.4)`; g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3); } g.strokeStyle = 'rgba(70,70,70,.5)'; g.lineWidth = 2; g.strokeRect(1, 1, 254, 254); }, [1, 1]);
  const polyMesh = (poly: P2[], y: number, m: THREE.Material, uvScale: number): THREE.Mesh | null => {
    if (poly.length < 3) return null;
    const tri = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(poly.flatMap((p) => [p[0], y, p[1]]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(poly.flatMap((p) => [p[0] / uvScale, p[1] / uvScale]), 2));
    g.setIndex(tri.flat().map((i) => i)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; statics.add(mesh); return mesh;
  };
  {
    const t = concreteTex; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const am = mat(t, -2), dbl = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const poly of [L.apron, ...L.aprons]) { const m = polyMesh(poly, Y + 0.04, am, 28); if (m) { surfaces.push(m); if ((m.geometry.attributes.normal.array as Float32Array)[1] < 0) m.material = dbl; } }
  }
  // stand lead-in lines and stop bars
  {
    const line = new THREE.MeshBasicMaterial({ color: 0xe8c52a, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    for (const s of L.stands) {
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), back: P2 = L.halcyon ? s.push : [s.x - fx * 44, s.z - fz * 44], nose: P2 = [s.x + fx * 26, s.z + fz * 26];
      quad(back, nose, 0.2, Y + 0.07, line, 10, false);
      const c: P2 = [s.x + fx * 14, s.z + fz * 14]; quad([c[0] - fz * 6, c[1] + fx * 6], [c[0] + fz * 6, c[1] - fx * 6], 0.25, Y + 0.07, line, 10, false);
    }
  }

  // ---- buildings ----
  const glassTex = canvasTex(256, 128, (g) => { g.fillStyle = '#6a8aa3'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#2b3f50'; for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 2, 128); g.fillStyle = '#243645'; for (let y = 16; y < 128; y += 32) g.fillRect(0, y, 256, 3); }, [6, 1]);
  const glass = new THREE.MeshStandardMaterial({ map: glassTex, color: 0xcfe2f0, roughness: 0.3, metalness: 0.15, emissive: 0x1d3446, emissiveIntensity: 0.35 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9d8d2, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.7, metalness: 0.3 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xa9b0b6, roughness: 0.5, metalness: 0.6 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = statics, ry = 0): THREE.Mesh => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(x, y, z); mesh.rotation.y = ry; mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
  const signMat = (text: string, bg = '#0d2f55', fg = '#ffffff', w = 1024, h = 128): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: canvasTex(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `800 ${Math.round(h * 0.5)}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h * 0.54, w * 0.96); }) });
  const sign = (text: string, w: number, h: number, x: number, y: number, z: number, ry: number, bg?: string): void => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat(text, bg)); m.position.set(x, y, z); m.rotation.y = ry; statics.add(m); };
  const tower = (x: number, z: number): void => {
    const tw = piece('control_tower', () => {
      const fb = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 48, 16), wallMat); shaft.position.y = 24; shaft.castShadow = true; fb.add(shaft);
      const cab = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 5.5, 7, 16), new THREE.MeshStandardMaterial({ color: 0x3b5d78, emissive: 0x4ca8d8, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.6 })); cab.position.y = 51.5; fb.add(cab);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 1.2, 16), roofMat); cap.position.y = 55.5; fb.add(cap);
      return fb;
    });
    tw.traverse((c) => { c.userData.keep = true; });
    tw.position.set(x, Y, z); group.add(tw);
  };
  const arched = (b: { x0: number; z0: number; x1: number; z1: number }, doorNorth: boolean): void => {
    const W = b.x1 - b.x0, D = b.z1 - b.z0, r = W / 2, wall = 6;
    const shape = new THREE.Shape(); shape.moveTo(-r, 0); shape.lineTo(-r, wall); shape.absarc(0, wall, r, Math.PI, 0, true); shape.lineTo(r, 0); shape.closePath();
    const hole = new THREE.Path(); const ri = r - 0.6; hole.moveTo(-ri, 0.01); hole.lineTo(-ri, wall); hole.absarc(0, wall, ri, Math.PI, 0, true); hole.lineTo(ri, 0.01); hole.closePath(); shape.holes.push(hole);
    const shell = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.55, metalness: 0.55, side: THREE.DoubleSide }));
    shell.position.set((b.x0 + b.x1) / 2, Y, b.z0); shell.castShadow = shell.receiveShadow = true; statics.add(shell);
    // the back wall (the door side is open)
    const back = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.7, side: THREE.DoubleSide }));
    back.position.set((b.x0 + b.x1) / 2, Y, doorNorth ? b.z1 : b.z0); statics.add(back);
    box(W * 0.98, 0.3, D * 0.98, new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.9 }), (b.x0 + b.x1) / 2, Y + 0.12, (b.z0 + b.z1) / 2);
  };

  if (L.halcyon) {
    const A = CONCOURSE_A, H = HEADHOUSE, E = EAST_TERMINAL;
    // Concourse A: 1.3 km of glass with a roof and the tram guideway along its spine
    box(A.x1 - A.x0, A.h, A.z1 - A.z0, glass, (A.x0 + A.x1) / 2, Y + A.h / 2, (A.z0 + A.z1) / 2);
    box(A.x1 - A.x0 + 4, 1.4, A.z1 - A.z0 + 6, roofMat, (A.x0 + A.x1) / 2, Y + A.h + 0.7, (A.z0 + A.z1) / 2);
    for (const dz of [-2.2, 2.2]) box(A.x1 - A.x0 - 20, 0.6, 1.2, metalMat, (A.x0 + A.x1) / 2, Y + A.h + 1.7, (A.z0 + A.z1) / 2 + dz);
    for (let x = A.x0 + 40; x <= A.x1 - 40; x += (A.x1 - A.x0 - 80) / 2) { box(18, 5, 12, glass, x, Y + A.h + 3.9, (A.z0 + A.z1) / 2); box(19, 0.6, 13, roofMat, x, Y + A.h + 6.6, (A.z0 + A.z1) / 2); }   // tram stations
    sign('CONCOURSE A', 60, 7, (A.x0 + A.x1) / 2, Y + A.h - 4, A.z1 + 0.2, 0);
    sign('CONCOURSE A', 60, 7, (A.x0 + A.x1) / 2, Y + A.h - 4, A.z0 - 0.2, Math.PI);
    // the headhouse: a tall glass hall under a vaulted roof, the departures hall on the upper level
    box(H.x1 - H.x0, H.h, H.z1 - H.z0, glass, (H.x0 + H.x1) / 2, Y + H.h / 2, (H.z0 + H.z1) / 2);
    {
      // a half cylinder along the hall (x), flattened into a low vault
      const r = (H.z1 - H.z0) / 2 + 4, vg = new THREE.CylinderGeometry(r, r, H.x1 - H.x0 + 10, 24, 1, false, 0, Math.PI); vg.rotateZ(Math.PI / 2);
      const vault = new THREE.Mesh(vg, roofMat); vault.scale.set(1, 0.22, 1); vault.position.set((H.x0 + H.x1) / 2, Y + H.h, (H.z0 + H.z1) / 2); vault.castShadow = true; statics.add(vault);
    }
    sign(KIPT.name.toUpperCase(), 140, 10, H.x0 - 0.3, Y + H.h - 6, (H.z0 + H.z1) / 2, -Math.PI / 2);
    // the departures deck (upper level road) with its columns, and canopies over both kerbs
    {
      const ys = [0, 4, 7.5, 7.5, 4, 0], deckMat = new THREE.MeshStandardMaterial({ color: 0x46484c, roughness: 0.9 });
      const pts = DEPARTURES_DECK.xz;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ya = Y + ys[i], yb = Y + ys[i + 1];
        const m = box(l, 0.9, DEPARTURES_DECK.half * 2 + 2, deckMat, (a[0] + b[0]) / 2, (ya + yb) / 2 - 0.45, (a[1] + b[1]) / 2, statics, -Math.atan2(b[1] - a[1], b[0] - a[0]));
        m.rotation.z = Math.atan2(yb - ya, l); m.rotation.order = 'YZX';
        if (ys[i] > 3 && ys[i + 1] > 3) for (let t = 0; t <= l; t += 18) box(1.4, ys[i] - 0.9, 1.4, wallMat, a[0] + (b[0] - a[0]) * t / l, Y + (ys[i] - 0.9) / 2, a[1] + (b[1] - a[1]) * t / l);
      }
      for (const kb of KERBS) {
        const cx = (kb.a[0] + kb.b[0]) / 2, cz = (kb.a[1] + kb.b[1]) / 2, len = Math.hypot(kb.b[0] - kb.a[0], kb.b[1] - kb.a[1]), alongX = Math.abs(kb.b[0] - kb.a[0]) > Math.abs(kb.b[1] - kb.a[1]);
        box(alongX ? len : 9, 0.4, alongX ? 9 : len, new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.4, metalness: 0.3 }), cx + (alongX ? 0 : 2), Y + kb.y + 5.2, cz + (alongX ? -2 : 0));
        box(alongX ? len : 4, 0.25, alongX ? 4 : len, wallMat, cx + (alongX ? 0 : 4), Y + kb.y + 0.12, cz + (alongX ? -3 : 0));   // the kerb walk
        sign(kb.level === 'departures' ? 'DEPARTURES · TICKETING' : kb.terminal === 'East Terminal' ? 'EAST TERMINAL · ARRIVALS' : 'ARRIVALS · BAGGAGE CLAIM', 30, 3, cx + (alongX ? 0 : 6), Y + kb.y + 7, cz + (alongX ? -6 : 0), alongX ? 0 : -Math.PI / 2, kb.level === 'departures' ? '#0d2f55' : '#1f5a2a');
      }
      // the covered walkway from the rail station to the headhouse
      const [[sx, sz], [hx, hz]] = RAIL_STATION.walk, l = Math.hypot(hx - sx, hz - sz);
      box(l, 3.4, 5, glass, (sx + hx) / 2, Y + 6.7, (sz + hz) / 2, statics, -Math.atan2(hz - sz, hx - sx));
      for (let t = 0; t <= 1; t += 0.25) box(1, 5, 1, wallMat, sx + (hx - sx) * t, Y + 2.5, sz + (hz - sz) * t);
    }
    // the East Terminal
    box(E.x1 - E.x0, E.h, E.z1 - E.z0, glass, (E.x0 + E.x1) / 2, Y + E.h / 2, (E.z0 + E.z1) / 2);
    box(E.x1 - E.x0 + 8, 1.6, E.z1 - E.z0 + 14, roofMat, (E.x0 + E.x1) / 2, Y + E.h + 0.8, (E.z0 + E.z1) / 2 + 3);
    sign('EAST TERMINAL', 50, 6, (E.x0 + E.x1) / 2, Y + E.h - 4, E.z1 + 0.2, 0);
    // jet bridges: Concourse A and the East Terminal's narrow and wide stands (the regional stands board by stairs)
    for (const s of L.stands) {
      if (s.size === 'regional' || s.size === 'cargo' || s.size === 'any') continue;
      const S = AIRLINER[s.size === 'wide' ? 'wide' : 'narrow'], fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), lx = fz, lz = -fx;   // left of the nose
      const face = s.terminal === 'East Terminal' ? (fz > 0 ? E.z0 : E.z1) : (fz > 0 ? A.z0 : A.z1);
      const door: P2 = [s.x + fx * (S.len / 2 - 7) + lx * (S.dia / 2 + 1.6), s.z + fz * (S.len / 2 - 7) + lz * (S.dia / 2 + 1.6)];
      const anchor: P2 = [s.x + lx * 14, face];
      const dy = S.gearH + S.dia * 0.62, l = Math.hypot(door[0] - anchor[0], door[1] - anchor[1]);
      box(5, 5, 5, wallMat, anchor[0], Y + 5.5, anchor[1] - fz * 2.5);
      const t = box(l, 3, 3.2, wallMat, (anchor[0] + door[0]) / 2, Y + (5.5 + dy) / 2 + 0.6, (anchor[1] + door[1]) / 2, statics, -Math.atan2(door[1] - anchor[1], door[0] - anchor[0]));
      t.rotation.order = 'YZX'; t.rotation.z = Math.atan2(dy - 5.5, l);
      box(3.6, 3.4, 3.6, wallMat, door[0] - fx * 1.5, Y + dy + 0.6, door[1] - fz * 1.5);
      box(0.6, dy - 1, 0.6, metalMat, door[0] - fx * 4, Y + (dy - 1) / 2, door[1] - fz * 4);
    }
    // the other buildings
    for (const b of L.buildings) {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = b.x1 - b.x0, d = b.z1 - b.z0;
      switch (b.kind) {
        case 'tower': tower(cx, cz); break;
        case 'cargo': box(w, b.h, d, new THREE.MeshStandardMaterial({ color: 0xc8c4b8, roughness: 0.7, metalness: 0.3 }), cx, Y + b.h / 2, cz); box(w + 2, 0.8, d + 2, roofMat, cx, Y + b.h + 0.4, cz); for (let x = b.x0 + 12; x < b.x1 - 8; x += 18) box(12, 9, 0.4, metalMat, x, Y + 4.5, b.z1 + 0.2); sign(b.name.toUpperCase(), Math.min(w * 0.8, 70), 5, cx, Y + b.h - 3, b.z0 - 0.3, Math.PI); break;
        case 'hangar': arched(b, true); break;
        case 'thangar': box(w, b.h, d, new THREE.MeshStandardMaterial({ color: 0xd2d0c8, roughness: 0.6, metalness: 0.4 }), cx, Y + b.h / 2, cz); for (let x = b.x0 + 8; x < b.x1; x += 16) box(13, b.h - 0.8, 0.2, new THREE.MeshStandardMaterial({ color: 0x5a7a9a, roughness: 0.5, metalness: 0.5 }), x, Y + (b.h - 0.8) / 2, b.z0 - 0.15); break;
        case 'fbo': box(w, b.h, d, glass, cx, Y + b.h / 2, cz); box(w + 6, 0.6, d + 8, roofMat, cx, Y + b.h + 0.3, cz - 2); sign('HALCYON AVIATION · FBO', 40, 3.5, cx, Y + b.h - 2, b.z0 - 0.3, Math.PI, '#5a1f1f'); break;
        case 'arff': box(w, b.h, d, wallMat, cx, Y + b.h / 2, cz); for (let x = b.x0 + 10; x < b.x1; x += 15) box(11, 6, 0.3, new THREE.MeshStandardMaterial({ color: 0xb02020, roughness: 0.5 }), x, Y + 3, b.z0 - 0.2); sign('ARFF 1', 20, 3, cx, Y + b.h - 1.5, b.z0 - 0.4, Math.PI, '#b02020'); break;
        default: break;                                                         // terminals above; the rental centre is a garage (airportLife)
      }
    }
    // helipads
    const hTex = canvasTex(256, 256, (g) => { g.fillStyle = '#3a3c3f'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#f2f2ee'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 110, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#f2f2ee'; g.font = '900 150px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 128, 136); });
    const hMat = new THREE.MeshStandardMaterial({ map: hTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    for (const hp of HELIPADS) { const m = new THREE.Mesh(new THREE.CircleGeometry(13, 32), hMat); m.rotation.x = -Math.PI / 2; m.position.set(hp.x, Y + 0.09, hp.z); m.receiveShadow = true; statics.add(m); }
  } else if (L.terminal.length >= 3) {
    // a drawn airport: the old one-terminal look
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of L.terminal) { const u = (p[0] - L.a[0]) * L.ux + (p[1] - L.a[1]) * L.uz, v = (p[0] - L.a[0]) * L.vx + (p[1] - L.a[1]) * L.vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const c = toWorld(L, (u0 + u1) / 2, (v0 + v1) / 2), tg = new THREE.Group(); tg.position.set(c[0], Y, c[1]); tg.rotation.y = Math.atan2(L.ux, L.uz) - Math.PI / 2; statics.add(tg);
    box(u1 - u0, 16, v1 - v0, glass, 0, 8, 0, tg); box(u1 - u0 + 2, 1.4, v1 - v0 + 4, roofMat, 0, 16.7, 0, tg);
    tower(toWorld(L, u0 - 30, v1)[0], toWorld(L, u0 - 30, v1)[1]);
  }
  // Collapse the static boxes into per-cell draws (the drivable surfaces and the tower GLB stay as they are)
  mergeStaticScenery(statics, 600, new Set<THREE.Object3D>(surfaces));

  // ---- lights: approach, runway edge, thresholds, taxiway edge, PAPI ----
  const cap = 9000;
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.4, 0.7), new THREE.MeshBasicMaterial({ color: 0xffffff }), cap);
  lights.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const col = new THREE.Color(), tp = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  let li = 0; const approach: number[] = [];
  const lamp = (p: P2, y: number, c: number, appr = false): void => { if (li >= cap) return; lights.setMatrixAt(li, m4.compose(tp.set(p[0], y, p[1]), q, one)); lights.setColorAt(li, col.setHex(c)); if (appr) approach.push(li); li++; };
  for (const R of L.runways) {
    const RW = R.width, RL = R.len;
    if (R.use === 'airline') for (let u = 30; u <= 900; u += 30) { lamp(toWorld(R, -u, 0), Y + 0.6, 0xfff4d8, true); if (u % 150 === 0) for (let w = -15; w <= 15; w += 3) if (w) lamp(toWorld(R, -u, w), Y + 0.6, 0xfff4d8); }
    for (let u = 0; u <= RL; u += 60) for (const sd of [-1, 1]) lamp(toWorld(R, u, sd * (RW / 2 + 1.5)), Y + 0.3, 0xfff7e0);
    for (let w = -RW / 2; w <= RW / 2; w += 5) { lamp(toWorld(R, -1, w), Y + 0.3, 0x2ee86a); lamp(toWorld(R, RL + 1, w), Y + 0.3, 0xff2a2a); }
    for (let k = 0; k < 4; k++) lamp(toWorld(R, 330, -(RW / 2 + 18 + k * 3)), Y + 0.5, k < 2 ? 0xff3030 : 0xffffff);
  }
  for (const t of L.taxiways) for (let i = 0; i < t.length - 1; i++) {
    const dx = t[i + 1][0] - t[i][0], dz = t[i + 1][1] - t[i][1], l = Math.hypot(dx, dz);
    for (let s = 0; s < l; s += 50) for (const sd of [-1, 1]) lamp([t[i][0] + dx / l * s - dz / l * 14 * sd, t[i][1] + dz / l * s + dx / l * 14 * sd], Y + 0.25, 0x3f6bff);
  }
  lights.count = li; lights.instanceMatrix.needsUpdate = true; if (lights.instanceColor) lights.instanceColor.needsUpdate = true; lights.computeBoundingSphere(); group.add(lights);
  // windsocks by each airline runway's touchdown zone
  for (const R of L.runways) {
    const w = toWorld(R, 700, -(R.width / 2 + 70));
    box(0.35, 9, 0.35, new THREE.MeshStandardMaterial({ color: 0xeeeeee }), w[0], Y + 4.5, w[1], group);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0xff7a1a, side: THREE.DoubleSide, roughness: 0.7 })); sock.rotation.z = Math.PI / 2; sock.position.set(w[0] + 2, Y + 8.5, w[1]); group.add(sock);
  }

  // ---- perimeter security fence: 2.4 m chain link on posts with three strands of barbed wire round the airside; the terminals are the way through ----
  const K = airportKeepOut(L);
  {
    const ring = K.ring(0, 3);
    const gaps: { x0: number; z0: number; x1: number; z1: number }[] = L.halcyon
      ? L.buildings.filter((b: BuildingDef) => b.kind === 'headhouse' || b.kind === 'terminal' || b.kind === 'cargo' || b.kind === 'fbo' || b.kind === 'arff').map((b) => ({ x0: b.x0 - 8, z0: b.z0 - 8, x1: b.x1 + 8, z1: b.z1 + 8 }))
      : [];
    const tuv = L.terminal.map((p) => [(p[0] - L.a[0]) * L.ux + (p[1] - L.a[1]) * L.uz, (p[0] - L.a[0]) * L.vx + (p[1] - L.a[1]) * L.vz]);
    const atGap = (x: number, z: number): boolean => {
      if (gaps.some((g) => x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1)) return true;
      if (L.halcyon || tuv.length < 3) return false;
      const u = (x - L.a[0]) * L.ux + (z - L.a[1]) * L.uz, v = (x - L.a[0]) * L.vx + (z - L.a[1]) * L.vz;
      return u > Math.min(...tuv.map((q) => q[0])) - 2 && u < Math.max(...tuv.map((q) => q[0])) + 2 && v > Math.min(...tuv.map((q) => q[1])) - 6 && v < Math.max(...tuv.map((q) => q[1])) + 2;
    };
    const FH = 2.4;
    const linkTex = canvasTex(64, 64, (g) => {
      g.clearRect(0, 0, 64, 64); g.strokeStyle = 'rgba(205,210,212,0.95)'; g.lineWidth = 2.2;
      for (let k = -64; k < 128; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); }
    });
    linkTex.wrapS = linkTex.wrapT = THREE.RepeatWrapping;
    // blended chain link: alpha-tested, the 2 px wire aliased into moire and blinked out where the mips fell under the cut
    const linkMat = new THREE.MeshStandardMaterial({ map: linkTex, alphaTest: 0.02, transparent: true, depthWrite: false, forceSinglePass: true, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.7 });
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], wire: number[] = [], posts: number[][] = [];
    let run = 0, s0 = 0, prev: number[] | null = null, prevY = 0;
    const flush = (): void => { run = 0; prev = null; };
    for (let i = 0; i <= ring.length; i++) {
      const p = ring[i % ring.length];
      if (atGap(p[0], p[1])) { flush(); continue; }
      const y = Math.max(o.ground(p[0], p[1]), Y - 0.3);
      if (prev) {
        const l = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        if (l > 12) { flush(); }
        else {
          const b = pos.length / 3;
          pos.push(prev[0], prevY, prev[1], prev[0], prevY + FH, prev[1], p[0], y, p[1], p[0], y + FH, p[1]);
          uv.push(s0 / 1.6, 0, s0 / 1.6, FH / 1.6, (s0 + l) / 1.6, 0, (s0 + l) / 1.6, FH / 1.6);
          idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          for (const h of [FH + 0.12, FH + 0.3, FH + 0.48]) wire.push(prev[0], prevY + h, prev[1], p[0], y + h, p[1]);
          s0 += l; run += l;
        }
      }
      if (!prev || run >= 3) { posts.push([p[0], y, p[1]]); run = 0; }
      prev = p; prevY = y;
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const fence = new THREE.Mesh(g, linkMat); fence.name = 'airport-fence'; fence.userData.noCull = true; group.add(fence);
      const wl = new THREE.BufferGeometry(); wl.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
      const wires = new THREE.LineSegments(wl, new THREE.LineBasicMaterial({ color: 0x5a5e60 })); wires.name = 'airport-fence-wire'; wires.userData.noCull = true; group.add(wires);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x9a9fa3, roughness: 0.45, metalness: 0.8 });
      const pim = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, FH + 0.55, 6), postMat, posts.length);
      const pm = new THREE.Matrix4();
      posts.forEach((q2, k) => pim.setMatrixAt(k, pm.makeTranslation(q2[0], q2[1] + (FH + 0.55) / 2, q2[2])));
      pim.count = posts.length; pim.instanceMatrix.needsUpdate = true; pim.name = 'airport-fence-posts'; pim.userData.noCull = true; group.add(pim);
    }
  }

  // ---- the populated layer: aircraft, crews, travellers, landside traffic, parked cars, GA ----
  const life = buildAirportLife({ L, sim: o.sim, ga: o.ga ?? null, Y });
  group.add(life.group);
  const mid = toWorld(L, L.len / 2, 0);
  const far = (x: number, z: number): number => (L.halcyon ? distToAirport(x, z) : Math.hypot(mid[0] - x, mid[1] - z));
  const update = (now: number, dt: number, cam?: THREE.Vector3): void => {
    // the whole airfield is hidden beyond LIVE_RADIUS (2.4 km) while driving elsewhere in the region
    if (cam) { const nearAirfield = far(cam.x, cam.z) <= LIVE_RADIUS; group.visible = nearAirfield; if (!nearAirfield) return; } else group.visible = true;
    // approach lights: a chasing flash toward the runway
    if (approach.length && lights.instanceColor) {
      const head = Math.floor(now * 8) % 30;
      approach.forEach((idx, k) => { const lit = (approach.length - 1 - k) % 30 === head; lights.setColorAt(idx, col.setHex(lit ? 0xffffff : 0x8a826a)); });
      lights.instanceColor.needsUpdate = true;
    }
    life.update(now, dt, cam);
  };

  // ---- queries ----
  const sites = L.halcyon ? landsideSites() : [];
  const paved = (x: number, z: number, pad: number): boolean => {
    for (const R of L.runways) { const u = (x - R.a[0]) * R.ux + (z - R.a[1]) * R.uz, v = (x - R.a[0]) * R.vx + (z - R.a[1]) * R.vz; if (u > -pad && u < R.len + pad && Math.abs(v) < R.width / 2 + shoulder + pad) return true; }
    for (const t of L.taxiways) for (let i = 0; i < t.length - 1; i++) {
      const a = t[i], b = t[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      if (Math.hypot(a[0] + dx * k - x, a[1] + dz * k - z) < 13 + pad) return true;
    }
    for (const poly of [L.apron, ...L.aprons]) if (poly.length >= 3 && distToPoly(poly, x, z) <= pad) return true;
    return false;
  };
  const inside = (x: number, z: number, margin: number): boolean => {
    if (L.halcyon) return K.sd(x, z) < margin || sites.some((s) => x > s.x0 - margin && x < s.x1 + margin && z > s.z0 - margin && z < s.z1 + margin);
    const u = (x - L.a[0]) * L.ux + (z - L.a[1]) * L.uz, v = (x - L.a[0]) * L.vx + (z - L.a[1]) * L.vz;
    if (u > -260 - margin && u < L.len + 260 + margin && Math.abs(v) < 110 + margin) return true;
    if (paved(x, z, margin + 25)) return true;
    for (const poly of [L.terminal, ...L.hangars]) if (poly.length >= 3 && (pointInPoly(poly, x, z) || distToPoly(poly, x, z) < margin + 20)) return true;
    return false;
  };
  const side = toWorld(L, L.len * 0.4, L.taxiV + 220);
  const shots: AirportScenes['shots'] = L.halcyon
    ? [
      { name: 'Airport: the whole field', cam: CAMERA.overview.cam, at: CAMERA.overview.at },
      { name: 'Airport: Halcyon Terminal and Concourse A', cam: CAMERA.terminals.cam, at: CAMERA.terminals.at },
      { name: 'Airport: garage, rental centre and kerbs', cam: CAMERA.landside.cam, at: CAMERA.landside.at },
      { name: 'Airport: the GA ramp', cam: CAMERA.ga.cam, at: CAMERA.ga.at },
    ].map((s) => ({ ...s, cam: [s.cam[0], Y + s.cam[1], s.cam[2]] as [number, number, number], at: [s.at[0], Y + s.at[1], s.at[2]] as [number, number, number] }))
    : [
      { name: 'Airport: runway from the lake end', cam: [toWorld(L, -120, 0)[0], Y + 28, toWorld(L, -120, 0)[1]], at: [mid[0], Y + 20, mid[1]] },
      { name: 'Airport: terminal and apron', cam: [side[0], Y + 45, side[1]], at: [L.gates[0] ? L.gates[0].x : mid[0], Y + 4, L.gates[0] ? L.gates[0].z : mid[1]] },
    ];
  return { group, update, paved, inside, surfaces, shots, stats: life.stats };
}
