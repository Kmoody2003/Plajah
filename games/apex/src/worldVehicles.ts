import * as THREE from 'three';
import type { CarSpec } from './manufacturers';
import { stockSpec, type CarDef } from './garage/catalog';
import { designDyn } from './vehicleDynamics';
import { loadVehicleModel } from './vehicleModels';

// The world's other vehicle types, beside the garage cars: a motorbike (a rally / motocross 690 single) and a monster truck. Each has a physics spec built
// on the catalog's archetypes and then given its own numbers, and a procedural body: the bike leans into its turns with its rider, the truck's huge tyres
// ride its long-travel suspension. Both use the same rig interface as the cars (update(speed, steer, dt, lights, brake, wetNight, wheelComp)).

export type VehicleKind = 'car' | 'moto' | 'street' | 'monster';
export const VEHICLE_LABEL: Record<VehicleKind, string> = { car: 'Garage car', moto: 'Motorbike', street: 'Street motorcycle', monster: 'Monster truck' };

const MOTO_DEF: CarDef = {
  id: 'world_moto', make: 'Ridgeback', name: 'RX 690 Rally', pi: 640, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '690 cc single',
  hp: 78, kg: 238, archetype: 'buggy', price: 0, unlock: { kind: 'start' }, body: 'procedural', summary: 'A 690 single on long-travel suspension: motocross, sand and mountain trails.', sheetUrl: '',
};
const STREET_DEF: CarDef = {
  id: 'world_street', make: 'Ridgeback', name: 'Heritage 1200', pi: 560, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '1200 cc parallel twin',
  hp: 79, kg: 236, archetype: 'buggy', price: 0, unlock: { kind: 'start' }, body: 'procedural', summary: 'A classic parallel-twin roadster: spoked wheels, a long saddle and torque everywhere.', sheetUrl: '',
};
const MONSTER_DEF: CarDef = {
  id: 'world_monster', make: 'Ironhide', name: 'Mauler', pi: 600, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Supercharged', engineText: '9.4L supercharged V8 (methanol)',
  hp: 1500, kg: 5400, archetype: 'truck', price: 0, unlock: { kind: 'start' }, body: 'procedural', summary: '66-inch tyres, 30 inches of travel and 1,500 hp: jumps, crushes and pulls.', sheetUrl: '',
};

const specCache = new Map<VehicleKind, CarSpec>();
/** the physics spec of a world vehicle (never the garage car: that comes from the garage) */
export function worldVehicleSpec(kind: Exclude<VehicleKind, 'car'>): CarSpec {
  const hit = specCache.get(kind);
  if (hit) return structuredClone(hit);
  let s: CarSpec;
  if (kind === 'moto') {
    s = stockSpec(MOTO_DEF);
    // one track, but the 4-corner physics needs a footprint: a narrow one with a low centre of gravity keeps the load transfer a bike's, not a car's
    Object.assign(s, { length: 2.2, width: 0.86, height: 1.25, wheelbase: 1.5, trackWidth: 0.92, wheelRadius: 0.36, cgHeightM: 0.55, corneringGrip: 1.1, aeroDownforce: 0.25, steerMaxRad: 0.62, topSpeedMps: 52, offroadGrip: 0.12 });
    s.gearRatios = [2.9, 2.05, 1.6, 1.3, 1.1, 0.95];
    s.finalDrive = 3.9;
    s.engine = { ...s.engine, idleRpm: 1500, redlineRpm: 9200, torqueCurve: [0.62, 0.8, 0.95, 1.0, 0.95, 0.82], pitchBaseHz: 62 };
    s.suspension = { ...s.suspension, springRateNm: 11000, damperNsM: 1400, antiRollFactor: 0.2, travelM: 0.3, rideHeightM: 0.3, architecture: 'Long-travel WP forks' };
    s.brakes = { ...s.brakes, maxTorqueNm: 1100, systemName: 'Dual-piston disc' };
    s.dyn = designDyn(s, { tyre: 'allTerrain', frontWeight: 0.47, ratios: s.gearRatios, steerMax: 0.62, lsd: 0, widthF: 130, widthR: 150, keepFinal: true });
  } else if (kind === 'street') {
    // the classic roadster: the motorbike's single-track footprint, on road tyres, lower and heavier, softer travel
    s = stockSpec(STREET_DEF);
    Object.assign(s, { length: 2.2, width: 0.86, height: 1.15, wheelbase: 1.45, trackWidth: 0.9, wheelRadius: 0.33, cgHeightM: 0.58, corneringGrip: 1.15, aeroDownforce: 0.2, steerMaxRad: 0.55, topSpeedMps: 60, offroadGrip: 0.05 });
    s.gearRatios = [2.6, 1.85, 1.45, 1.2, 1.03, 0.9];
    s.finalDrive = 3.3;
    s.engine = { ...s.engine, idleRpm: 1100, redlineRpm: 7500, torqueCurve: [0.82, 0.95, 1.0, 0.97, 0.9, 0.78], pitchBaseHz: 48 };
    s.suspension = { ...s.suspension, springRateNm: 16000, damperNsM: 1600, antiRollFactor: 0.2, travelM: 0.12, rideHeightM: 0.16, architecture: 'Telescopic forks, twin shocks' };
    s.brakes = { ...s.brakes, maxTorqueNm: 1300, systemName: 'Twin-piston disc' };
    s.dyn = designDyn(s, { tyre: 'sport', frontWeight: 0.48, ratios: s.gearRatios, steerMax: 0.55, lsd: 0, widthF: 100, widthR: 150, keepFinal: true });
  } else {
    s = stockSpec(MONSTER_DEF);
    Object.assign(s, { length: 5.6, width: 3.7, height: 3.4, wheelbase: 3.5, trackWidth: 3.0, wheelRadius: 0.84, cgHeightM: 1.5, corneringGrip: 0.98, aeroDownforce: 0.2, steerMaxRad: 0.55, topSpeedMps: 40, offroadGrip: 0.18 });
    s.gearRatios = [2.5, 1.55, 1.0];
    s.finalDrive = 5.6;
    s.engine = { ...s.engine, idleRpm: 1100, redlineRpm: 7000, torqueCurve: [0.72, 0.9, 1.0, 0.98, 0.92, 0.8], pitchBaseHz: 34 };
    s.suspension = { ...s.suspension, springRateNm: 120000, damperNsM: 15500, antiRollFactor: 0.35, travelM: 0.62, rideHeightM: 0.85, architecture: 'Nitrogen coil-over, 4-link' };
    s.brakes = { ...s.brakes, maxTorqueNm: 16000, systemName: 'Four-wheel disc' };
    s.dyn = designDyn(s, { tyre: 'allTerrain', frontWeight: 0.48, ratios: s.gearRatios, steerMax: 0.55, lsd: 0.6, widthF: 760, widthR: 760, keepFinal: true });
  }
  specCache.set(kind, s);
  return structuredClone(s);
}

type RigUpdate = (sp: number, st: number, dt: number, lights?: boolean, brake?: number, wetNight?: number, wheelComp?: readonly [number, number, number, number]) => void;
export interface WorldRig { group: THREE.Group; update: RigUpdate }

const std = (color: number, rough = 0.6, metal = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent?.add(o); return o;
}
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
  const d = b.clone().sub(a), L = d.length();
  const o = mesh(new THREE.CylinderGeometry(r, r * 0.9, L, 8), m, 0, 0, 0, parent);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return o;
}
/** a tyre with a knobbly tread (a torus would be smooth): a cylinder tread ring plus blocks */
function wheel(radius: number, width: number, rim: number, rimColor: number, knobs: number): THREE.Group {
  const g = new THREE.Group();
  const rubber = std(0x161616, 0.92), rimM = std(rimColor, 0.35, 0.7);
  const tyre = mesh(new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, width, 28, 1, true), rubber, 0, 0, 0, g); tyre.rotation.z = Math.PI / 2;
  for (const sx of [-1, 1]) { const wall = mesh(new THREE.RingGeometry(rim, radius * 0.94, 28), rubber, sx * width / 2, 0, 0, g); wall.rotation.y = sx * Math.PI / 2; (wall.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; }
  const hub = mesh(new THREE.CylinderGeometry(rim, rim, width * 0.9, 20), rimM, 0, 0, 0, g); hub.rotation.z = Math.PI / 2;
  const knob = new THREE.BoxGeometry(width * 0.42, radius * 0.1, radius * 0.16);
  const kn = new THREE.InstancedMesh(knob, rubber, knobs * 2); kn.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < knobs * 2; i++) {
    const a = (i / (knobs * 2)) * Math.PI * 2 + (i % 2) * 0.05, side = i % 2 ? -1 : 1;
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
    m4.compose(new THREE.Vector3(side * width * 0.24, Math.cos(a) * radius * 0.97, Math.sin(a) * radius * 0.97), q, new THREE.Vector3(1, 1, 1));
    kn.setMatrixAt(i, m4);
  }
  g.add(kn);
  return g;
}

/** the motorbike with its rider; local +z forward, ground at y = 0 */
export function makeMotoRig(paint = 0xff6a00, riderColor = 0x1d2a44, model: 'dirtbike' | 'classic' = 'dirtbike'): WorldRig {
  const root = new THREE.Group(); root.name = 'world-moto';
  const lean = new THREE.Group(); root.add(lean);                                  // rolls about the contact line
  const P = std(paint, 0.35, 0.15), dark = std(0x1a1b1e, 0.55, 0.4), alu = std(0xb8bcc2, 0.3, 0.85), seat = std(0x111111, 0.8), rider = std(riderColor, 0.7), white = std(0xf2f2f2, 0.5);
  const R = 0.36, wb = 1.5;
  const front = new THREE.Group(); front.position.set(0, R, wb / 2); lean.add(front);  // steers
  const fw = wheel(R, 0.11, 0.2, 0xb8bcc2, 18); front.add(fw);
  const rw = wheel(R, 0.15, 0.2, 0xb8bcc2, 18); rw.position.set(0, R, -wb / 2); lean.add(rw);
  for (const sx of [-0.09, 0.09]) limb(new THREE.Vector3(sx, 0, 0), new THREE.Vector3(sx, 0.78, -0.28), 0.03, alu, front);           // forks
  limb(new THREE.Vector3(-0.38, 0.84, -0.34), new THREE.Vector3(0.38, 0.84, -0.34), 0.014, dark, front);                             // handlebar
  mesh(new THREE.BoxGeometry(0.22, 0.06, 0.34), P, 0, 0.42, 0.02, front);                                                              // front fender
  mesh(new THREE.BoxGeometry(0.26, 0.2, 0.06), white, 0, 0.7, 0.0, front).rotation.x = -0.4;                                           // number board
  const frame = new THREE.Group(); lean.add(frame);
  limb(new THREE.Vector3(0, 1.08, 0.52), new THREE.Vector3(0, 0.46, -0.1), 0.035, dark, frame);
  limb(new THREE.Vector3(0, 1.08, 0.52), new THREE.Vector3(0, 0.98, -0.45), 0.03, dark, frame);
  limb(new THREE.Vector3(0, 0.46, -0.1), new THREE.Vector3(0, R, -wb / 2), 0.03, alu, frame);                                        // swingarm
  mesh(new THREE.BoxGeometry(0.3, 0.34, 0.5), dark, 0, 0.62, 0.12, frame);                                                             // engine
  mesh(new THREE.BoxGeometry(0.34, 0.22, 0.5), P, 0, 1.04, 0.24, frame);                                                               // tank / shrouds
  mesh(new THREE.BoxGeometry(0.22, 0.08, 0.78), seat, 0, 1.0, -0.3, frame);                                                            // seat
  mesh(new THREE.BoxGeometry(0.2, 0.06, 0.5), P, 0, 1.0, -0.82, frame).rotation.x = 0.2;                                               // rear fender
  limb(new THREE.Vector3(0.14, 0.6, 0.0), new THREE.Vector3(0.18, 0.86, -0.72), 0.045, alu, frame);                                    // exhaust
  // the rider: standing a little on the pegs, elbows up
  const body = new THREE.Group(); body.position.set(0, 0, -0.18); lean.add(body);
  const hip = new THREE.Vector3(0, 1.16, -0.2), sh = new THREE.Vector3(0, 1.62, 0.12);
  limb(hip, sh, 0.16, rider, body);
  mesh(new THREE.SphereGeometry(0.15, 16, 12), P, 0, 1.86, 0.2, body);                                                                  // helmet
  mesh(new THREE.BoxGeometry(0.2, 0.08, 0.12), dark, 0, 1.84, 0.34, body);                                                              // goggles
  for (const sx of [-1, 1]) {
    const knee = new THREE.Vector3(sx * 0.2, 0.9, 0.16), foot = new THREE.Vector3(sx * 0.2, 0.5, -0.02), elbow = new THREE.Vector3(sx * 0.34, 1.42, 0.22), hand = new THREE.Vector3(sx * 0.33, 1.12, 0.46);
    limb(hip.clone().add(new THREE.Vector3(sx * 0.12, 0, 0)), knee, 0.075, rider, body); limb(knee, foot, 0.06, dark, body);
    limb(sh.clone().add(new THREE.Vector3(sx * 0.18, 0, 0)), elbow, 0.055, rider, body); limb(elbow, hand, 0.045, rider, body);
  }
  // the bike built from Kenne's sheet (games/apex/vehicles: the blue '#2' dirt bike or the classic roadster, the car pipeline's high-quality path):
  // it replaces the code frame and front end; the rider and the spinning wheels stay, the wheels sized and moved onto the model's axles
  void loadVehicleModel(model).then((m) => {
    if (!m) return;
    frame.visible = false; for (const c of front.children) if (c !== fw) c.visible = false;
    const lod = m.lod(); lean.add(lod);
    if (m.wheels) {
      const f = m.wheels.front, r = m.wheels.rear;
      front.position.set(0, f.r, f.z); fw.scale.setScalar(f.r / R); rw.position.set(0, r.r, r.z); rw.scale.setScalar(r.r / R);
    }
    if (model === 'classic') { body.position.y = -0.12; body.position.z = -0.32; }                         // seated lower and further back on the roadster
  });
  let leanNow = 0, spin = 0;
  const update: RigUpdate = (sp, st, dt) => {
    spin += (sp / R) * dt;
    fw.rotation.x = spin; rw.rotation.x = spin;
    front.rotation.y = st * 0.8;
    // lean so gravity and the turn balance: tan(lean) = v^2 * curvature / g, curvature = tan(steer) / wheelbase; positive steer turns left, toward +x
    const want = THREE.MathUtils.clamp(Math.atan((sp * sp * Math.tan(st)) / (wb * 9.81)), -0.85, 0.85) * (sp > 1 ? 1 : sp);
    leanNow += (want - leanNow) * Math.min(1, dt * 7);
    lean.rotation.z = -leanNow;
    body.rotation.z = -leanNow * 0.25;
  };
  return { group: root, update };
}

/** the monster truck; local +z forward, ground at y = 0 */
export function makeMonsterRig(paint = 0x2a8f3a, accent = 0xf2c200): WorldRig {
  const root = new THREE.Group(); root.name = 'world-monster';
  const P = std(paint, 0.3, 0.2), A = std(accent, 0.35, 0.1), dark = std(0x1a1b1e, 0.55, 0.5), chrome = std(0xd6dadf, 0.18, 1), glass = std(0x0b1016, 0.1, 0.4);
  const R = 0.84, half = 1.5, wb = 3.5;
  const wheels: THREE.Group[] = [], hubs: THREE.Group[] = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const hub = new THREE.Group(); hub.position.set(sx * half, R, sz * wb / 2); root.add(hub); hubs.push(hub);
    const w = wheel(R, 0.76, 0.36, 0xd6dadf, 22); hub.add(w); wheels.push(w);
  }
  // chassis: tube frame and axles (fixed to the body), shocks to each hub
  const body = new THREE.Group(); body.position.y = 1.55; root.add(body);
  for (const sx of [-0.5, 0.5]) limb(new THREE.Vector3(sx, 0, 2.2), new THREE.Vector3(sx, 0, -2.2), 0.07, dark, body);
  for (const z of [-1.6, -0.4, 0.8, 1.9]) limb(new THREE.Vector3(-0.55, 0, z), new THREE.Vector3(0.55, 0, z), 0.06, dark, body);
  mesh(new THREE.BoxGeometry(0.9, 0.7, 1.3), chrome, 0, 0.45, 1.3, body);                                                              // the blower V8
  mesh(new THREE.BoxGeometry(0.5, 0.35, 0.6), dark, 0, 0.95, 1.4, body);
  // the fibreglass pickup body, lifted high over the frame
  const shell = new THREE.Group(); shell.position.y = 0.55; body.add(shell);
  mesh(new THREE.BoxGeometry(2.4, 0.8, 5.0), P, 0, 0.6, 0, shell);                                                                     // lower body
  mesh(new THREE.BoxGeometry(2.3, 0.75, 1.8), P, 0, 1.35, -0.25, shell);                                                               // cab
  mesh(new THREE.BoxGeometry(2.26, 0.5, 0.04), glass, 0, 1.38, 0.66, shell).rotation.x = -0.25;                                        // windscreen
  for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.04, 0.42, 1.2), glass, sx * 1.16, 1.42, -0.25, shell);
  mesh(new THREE.BoxGeometry(2.42, 0.12, 5.02), A, 0, 0.78, 0, shell);                                                                 // a stripe
  for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.06, 0.5, 2.6), A, sx * 1.22, 0.55, 1.0, shell).rotation.x = 0.12;            // flame flash
  mesh(new THREE.BoxGeometry(2.3, 0.3, 0.12), chrome, 0, 0.45, 2.55, shell);                                                           // grille bar
  for (const sx of [-0.8, 0.8]) mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 16), std(0xfff4d6, 0.3), sx, 0.78, 2.52, shell).rotation.x = Math.PI / 2;
  const shocks: { a: THREE.Vector3; mesh: THREE.Mesh; hub: THREE.Group }[] = [];
  hubs.forEach((h, i) => {
    const sx = Math.sign(h.position.x), sz = Math.sign(h.position.z);
    const a = new THREE.Vector3(sx * 0.6, body.position.y + 0.1, sz * (wb / 2 - 0.25));
    const m = mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 10), std(i % 2 ? 0xd7262e : 0xd7262e, 0.4, 0.6), 0, 0, 0, root);
    shocks.push({ a, mesh: m, hub: h });
  });
  // the body built from Kenne's heavy monster truck sheet (games/apex/vehicles, the car pipeline's high-quality path): it replaces the code body,
  // frame and shocks (the model has its own chassis and springs); the wheels stay ours, moved onto the axles measured on the model
  void loadVehicleModel('monster').then((m) => {
    if (!m) return;
    body.visible = false; for (const s of shocks) s.mesh.visible = false;
    root.add(m.lod());
    if (m.wheels) hubs.forEach((h) => { const w = h.position.z > 0 ? m.wheels!.front : m.wheels!.rear; h.position.x = Math.sign(h.position.x) * w.x; h.position.z = w.z; });
  });
  let spin = 0;
  const up = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3();
  const update: RigUpdate = (sp, st, dt, _l, _b, _w, comp) => {
    spin += (sp / R) * dt;
    hubs.forEach((h, i) => {
      const c = comp ? comp[i] : 0;
      h.position.y = R + Math.max(-0.2, Math.min(0.5, c * 0.9));                    // the wheel rises into the arch as the spring compresses
      if (i < 2) h.rotation.y = st * 0.9;
      wheels[i].rotation.x = spin;
    });
    for (const s of shocks) {
      tmp.set(s.hub.position.x * 0.62, s.hub.position.y, s.hub.position.z);
      const d = tmp.clone().sub(s.a), L = d.length();
      s.mesh.position.copy(s.a).add(tmp).multiplyScalar(0.5);
      s.mesh.scale.set(1, L, 1);
      s.mesh.quaternion.setFromUnitVectors(up, d.normalize());
    }
  };
  update(0, 0, 0);
  return { group: root, update };
}

/** a rig for a world vehicle */
export function makeWorldRig(kind: Exclude<VehicleKind, 'car'>, paint?: number): WorldRig {
  return kind === 'moto' ? makeMotoRig(paint) : kind === 'street' ? makeMotoRig(paint, 0x2a2018, 'classic') : makeMonsterRig(paint);
}
