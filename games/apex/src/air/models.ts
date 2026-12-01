import * as THREE from 'three';

// Code-built aircraft (local +z forward, +y up, wheels on y = 0): the Skylark high-wing four-seater, the Swift low-wing aerobatic two-seater, the Heron
// light helicopter, and the skydiver with a canopy. Each returns its group and an update for the moving parts (propeller, rotors, control surfaces).

const mat = (color: number, rough = 0.45, metal = 0.1): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
}
/** a fuselage: a lathe of radii along z (front to back) */
function fuselage(stations: [number, number, number][], m: THREE.Material): THREE.Mesh {
  // stations: [z, half width, half height]; an elliptical section at each, joined
  const seg = 14, pos: number[] = [], idx: number[] = [];
  stations.forEach(([z, w, h], i) => {
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; pos.push(Math.cos(a) * w, Math.sin(a) * h, z); }
    if (i > 0) for (let k = 0; k < seg; k++) { const a = (i - 1) * seg + k, b = (i - 1) * seg + (k + 1) % seg, c = i * seg + k, d = i * seg + (k + 1) % seg; idx.push(a, c, b, b, c, d); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const o = new THREE.Mesh(g, m); o.castShadow = true; m.side = THREE.DoubleSide; return o;
}
export interface AircraftRig { group: THREE.Group; update: (dt: number, throttle: number, controls?: { pitch: number; roll: number; yaw: number }) => void }

export function makePlaneRig(kind: 'skylark' | 'swift', paint = kind === 'skylark' ? 0xf4f4f2 : 0xd7262e, trim = kind === 'skylark' ? 0x2457a6 : 0xf2f2f2): AircraftRig {
  const g = new THREE.Group(); g.name = 'plane-' + kind;
  const P = mat(paint, 0.3, 0.15), T = mat(trim, 0.35, 0.1), glass = mat(0x1a2430, 0.05, 0.6), dark = mat(0x1b1d22, 0.6, 0.4), tyre = mat(0x111111, 0.9);
  const high = kind === 'skylark';
  const body = new THREE.Group(); body.position.y = high ? 1.25 : 1.05; g.add(body);
  body.add(fuselage(high
    ? [[2.6, 0.02, 0.02], [2.35, 0.45, 0.45], [1.6, 0.55, 0.62], [0.2, 0.6, 0.7], [-1.2, 0.45, 0.55], [-3.2, 0.2, 0.3], [-4.4, 0.08, 0.2]]
    : [[2.5, 0.02, 0.02], [2.25, 0.38, 0.38], [1.3, 0.48, 0.48], [0.0, 0.5, 0.52], [-1.4, 0.34, 0.4], [-3.4, 0.12, 0.2], [-4.0, 0.06, 0.12]], P));
  add(body, new THREE.SphereGeometry(0.55, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, high ? 0.45 : 0.42, high ? 0.6 : 0.1, 0, 0, 0).scale.set(1.05, high ? 0.55 : 0.7, high ? 1.6 : 2.0);
  // wings: a high wing on struts, or a low wing; ailerons as separate parts
  const span = high ? 11 : 8, chord = high ? 1.5 : 1.45, wy = high ? 0.78 : -0.35;
  const wing = add(body, new THREE.BoxGeometry(span, 0.14, chord), P, 0, wy, 0.15);
  add(wing, new THREE.BoxGeometry(span, 0.02, 0.25), T, 0, 0.08, 0.2);
  const ail = [-1, 1].map((sx) => { const a = new THREE.Group(); a.position.set(sx * span * 0.36, wy, 0.15 - chord / 2); body.add(a); add(a, new THREE.BoxGeometry(span * 0.22, 0.08, 0.32), T, 0, 0, -0.16); return a; });
  if (high) for (const sx of [-1, 1]) add(body, new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), dark, sx * 1.55, 0.05, 0.25, 0, 0, sx * 0.95);
  // the tail: fin, rudder, stabiliser, elevator
  add(body, new THREE.BoxGeometry(0.08, 1.2, 1.0), P, 0, 0.75, -3.9, 0.25, 0, 0);
  const rud = new THREE.Group(); rud.position.set(0, 0.75, -4.42); body.add(rud); add(rud, new THREE.BoxGeometry(0.06, 1.1, 0.4), T, 0, 0, -0.2);
  add(body, new THREE.BoxGeometry(3.4, 0.08, 0.8), P, 0, 0.12, -3.85);
  const elev = new THREE.Group(); elev.position.set(0, 0.12, -4.25); body.add(elev); add(elev, new THREE.BoxGeometry(3.3, 0.06, 0.35), T, 0, 0, -0.17);
  // the propeller and spinner
  const prop = new THREE.Group(); prop.position.set(0, 0, 2.65); body.add(prop);
  add(prop, new THREE.ConeGeometry(0.16, 0.35, 12), mat(trim, 0.3, 0.4), 0, 0, 0.12, Math.PI / 2, 0, 0);
  for (const r of [0, Math.PI]) add(prop, new THREE.BoxGeometry(0.12, 0.95, 0.03), dark, Math.sin(r) * 0, Math.cos(r) * 0.5, 0, 0, 0, r);
  const disc = add(prop, new THREE.CircleGeometry(0.98, 24), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), 0, 0, -0.02);
  // tricycle gear
  for (const [x, z, r] of [[0, 1.9, 0.2], [-1.15, -0.2, 0.26], [1.15, -0.2, 0.26]] as [number, number, number][]) {
    add(g, new THREE.CylinderGeometry(0.03, 0.03, body.position.y - r, 6), dark, x, (body.position.y + r) / 2 - 0.2, z);
    add(g, new THREE.CylinderGeometry(r, r, 0.14, 14), tyre, x, r, z, 0, 0, Math.PI / 2);
  }
  // registration on the flank
  add(body, new THREE.BoxGeometry(0.01, 0.16, 1.6), T, 0.56, 0.05, -1.2); add(body, new THREE.BoxGeometry(0.01, 0.16, 1.6), T, -0.56, 0.05, -1.2);
  let spin = 0;
  return {
    group: g,
    update: (dt, throttle, c) => {
      spin += dt * (8 + throttle * 160); prop.rotation.z = spin;
      (disc.material as THREE.MeshBasicMaterial).opacity = Math.min(0.35, throttle * 0.5);
      if (c) { ail[0].rotation.x = c.roll * 0.35; ail[1].rotation.x = -c.roll * 0.35; elev.rotation.x = -c.pitch * 0.4; rud.rotation.y = c.yaw * 0.4; }
    },
  };
}

export function makeHeliRig(paint = 0x1f3a5f, trim = 0xf2c200): AircraftRig {
  const g = new THREE.Group(); g.name = 'heli';
  const P = mat(paint, 0.28, 0.2), T = mat(trim, 0.35, 0.1), glass = mat(0x1a2430, 0.05, 0.6), dark = mat(0x22252b, 0.55, 0.5);
  const body = new THREE.Group(); body.position.y = 0.55; g.add(body);
  body.add(fuselage([[2.0, 0.05, 0.1], [1.7, 0.7, 0.75], [0.6, 0.85, 0.9], [-0.6, 0.8, 0.85], [-1.4, 0.35, 0.45], [-2.2, 0.14, 0.2], [-5.0, 0.1, 0.14]], P));
  add(body, new THREE.SphereGeometry(0.85, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass, 0, 0.15, 1.15, -1.25, 0, 0).scale.set(0.95, 0.95, 1.0);
  add(body, new THREE.BoxGeometry(1.72, 0.08, 0.5), T, 0, -0.2, 0.2);
  add(body, new THREE.BoxGeometry(0.08, 1.0, 0.7), P, 0, 0.45, -4.8, 0.3, 0, 0);
  add(body, new THREE.BoxGeometry(1.4, 0.06, 0.4), P, 0, 0.08, -3.6);
  for (const sx of [-1, 1]) { add(g, new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), dark, sx * 0.95, 0.05, 0.1, Math.PI / 2, 0, 0); for (const z of [-0.6, 0.9]) add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), dark, sx * 0.85, 0.32, z, 0, 0, sx * 0.3); }
  add(body, new THREE.CylinderGeometry(0.12, 0.16, 0.45, 10), dark, 0, 1.05, 0.0);
  const main = new THREE.Group(); main.position.set(0, 1.32, 0); body.add(main);
  for (let k = 0; k < 2; k++) add(main, new THREE.BoxGeometry(0.22, 0.04, 9.4), dark, 0, 0, 0, 0, (k * Math.PI) / 2, 0);
  const mdisc = add(main, new THREE.CircleGeometry(4.7, 32), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), 0, 0.01, 0, -Math.PI / 2, 0, 0);
  const tail = new THREE.Group(); tail.position.set(0.14, 0.55, -4.9); body.add(tail);
  for (const r of [0, Math.PI / 2]) add(tail, new THREE.BoxGeometry(0.03, 1.3, 0.12), dark, 0, 0, 0, r, 0, 0);
  let spin = 0, rpm = 0;
  return {
    group: g,
    update: (dt, throttle) => {
      rpm += ((throttle > 0.01 ? 1 : 0) - rpm) * Math.min(1, dt * 0.4);
      spin += dt * rpm * 38; main.rotation.y = spin; tail.rotation.x = spin * 4;
      (mdisc.material as THREE.MeshBasicMaterial).opacity = rpm * 0.28;
    },
  };
}

/** the skydiver: arms out in freefall; the canopy opens above them */
export function makeSkydiverRig(suit = 0xff6a00, canopyColor = 0x2a5aa8): { group: THREE.Group; canopy: THREE.Group; update: (open: number) => void } {
  const g = new THREE.Group(); g.name = 'skydiver';
  const S = mat(suit, 0.7), skin = mat(0xc89a7a, 0.6), dark = mat(0x1b1d22, 0.7);
  const body = new THREE.Group(); g.add(body);
  add(body, new THREE.CapsuleGeometry(0.18, 0.55, 4, 10), S, 0, 0, 0, Math.PI / 2, 0, 0);
  add(body, new THREE.SphereGeometry(0.13, 12, 10), dark, 0, 0.05, 0.5);
  for (const sx of [-1, 1]) { add(body, new THREE.CapsuleGeometry(0.05, 0.55, 4, 8), S, sx * 0.42, 0.02, 0.28, 0, 0, Math.PI / 2); add(body, new THREE.CapsuleGeometry(0.07, 0.7, 4, 8), S, sx * 0.16, 0.0, -0.62, Math.PI / 2, 0, sx * 0.15); }
  add(body, new THREE.BoxGeometry(0.32, 0.14, 0.4), dark, 0, 0.18, -0.05);
  void skin;
  const canopy = new THREE.Group(); canopy.position.y = 5; g.add(canopy);
  const cells = 7, w = 8.5;
  for (let k = 0; k < cells; k++) { const x = -w / 2 + (k + 0.5) * (w / cells), arch = 0.6 * (1 - (2 * k / (cells - 1) - 1) ** 2); add(canopy, new THREE.BoxGeometry(w / cells - 0.05, 0.35, 2.8), mat(k % 2 ? canopyColor : 0xf2f2f2, 0.6), x, arch, 0); }
  for (const sx of [-1, 1]) for (const z of [-1.1, 1.1]) add(canopy, new THREE.CylinderGeometry(0.008, 0.008, 5.2, 4), dark, sx * 2.0, -2.6, z * 0.5, z * 0.08, 0, sx * 0.38);
  canopy.visible = false;
  return { group: g, canopy, update: (open) => {
    canopy.visible = open > 0; canopy.scale.setScalar(Math.max(0.05, open));
    body.rotation.x = open > 0 ? -Math.PI / 2 * Math.min(1, open * 1.3) : 0;           // flat and stable in freefall, upright under the canopy
  } };
}
