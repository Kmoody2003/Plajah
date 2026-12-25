// X-ray view: the player's car as a ghosted shell (a fresnel rim only) over its working mechanicals, every part driven by the sim state
// (live) or by the replay's recording (rpm, gear, throttle, brake, steer, each wheel's speed, the backfire flag):
//  - chassis per class: a bonded tub (gt / track / ev), a ladder frame (muscle / truck) or a tube cage (rally / buggy, plus the track car's
//    roll cage), with front and rear subframes where the kit's arms (carKit.ts) pick up
//  - engine from the spec (engineKindOf): inline 4/5/6, V6/V8/V10/V12, flat 4/6, rotary or electric; the block is see-through so the pistons
//    run on the crank; crank pulley, cam sprockets and belt; it rocks on its mounts with torque (a spring-damper on the reaction) and the
//    headers glow with load, the tailpipes flash on a backfire
//  - powertrain from spec.drivetrain: flywheel and clutch (the clutch opens on a shift), gearbox with the selector moving through the H gate,
//    propshaft, differentials and a half-shaft to each driven wheel turning at that wheel's own speed (a locked wheel's shaft stops)
//  - steering: the rack slides, the tie rods (the kit's) follow it, the column and the wheel turn with the steering
//  - brake lines light with pedal pressure; the kit's springs are tinted by load (blue droop .. steel .. orange bump)
// Nothing is built or updated until the view is first switched on; while it is off it costs nothing.
// Shaft speeds are drawn at 1/25 of the real rate: real crank and propshaft speeds (up to ~900 rad/s) strobe at 60 fps and read as random.
import { panelFoldOf } from './carFold';
import * as THREE from 'three';
import * as TG from 'three/webgpu';
import { abs, dot, float, normalView, positionViewDirection, vec3, vec4 } from 'three/tsl';
import { linkMatrix, type CarKit, type KitWheels } from './carKit';
import type { CarSpec } from './manufacturers';
import { buildDetailedEngine, type EngineArch } from './engineModels';
import { stockEngineBay } from './engineAudio';

export type EngineKind = 'i4' | 'i5' | 'i6' | 'v6' | 'v8' | 'v10' | 'v12' | 'flat4' | 'flat6' | 'rotary' | 'ev';
export type EnginePlace = 'front' | 'mid' | 'rear';

/** the engine's architecture from the spec's own words (name, code, sound bank, layout), else from the displacement */
export function engineKindOf(spec: CarSpec): EngineKind {
  const e = spec.engine;
  if (e.aspiration === 'Electric' || spec.vehicleClass === 'ev') return 'ev';
  const pick = (t: string): EngineKind | null => {
    if (/rotary|wankel/.test(t)) return 'rotary';
    if (/flat[- ]?6|flat[- ]?six|boxer[- ]?6|\bh6\b/.test(t)) return 'flat6';
    if (/flat[- ]?4|flat[- ]?four|boxer/.test(t)) return 'flat4';
    if (/v12/.test(t)) return 'v12';
    if (/v10/.test(t)) return 'v10';
    if (/v8/.test(t)) return 'v8';
    if (/v6/.test(t)) return 'v6';
    if (/\bi6\b|inline[- ]?6|straight[- ]?6|straight[- ]?six|_i6/.test(t)) return 'i6';
    if (/\bi5\b|inline[- ]?5|_i5|five/.test(t)) return 'i5';
    if (/\bi4\b|inline[- ]?4|_i4|_20t|four/.test(t)) return 'i4';
    return null;
  };
  const L = e.displacementL;
  return pick(`${e.name} ${e.code} ${e.soundBank ?? ''}`.toLowerCase()) ?? pick(e.layout.toLowerCase()) ?? (L <= 2.6 ? 'i4' : L <= 3.9 ? 'v6' : 'v8');
}
/** where the engine sits: "Front-Mid" is a front engine behind the axle */
export function enginePlaceOf(spec: CarSpec): EnginePlace {
  const t = spec.engine.layout.toLowerCase();
  return /front/.test(t) ? 'front' : /mid/.test(t) ? 'mid' : /rear/.test(t) ? 'rear' : 'front';
}

export interface XrayInput {
  dt: number;
  rpm: number; gear: number; throttle: number; brake: number;
  /** road-wheel steering angle, rad (+ = left) */
  steer: number;
  /** each tyre's rolling speed, m/s, FL FR RL RR (else the car's speed) */
  wheelSpeed?: readonly number[];
  speed: number;
  /** >0 while the gearbox is mid-shift (sim); the replay leaves it out and the view sees the gear change */
  shiftTimer?: number;
  backfire: boolean;
  /** wheel travel (m), FL FR RL RR, for the spring tint */
  comp?: readonly number[];
}

export interface XrayView {
  readonly on: boolean;
  setOn(on: boolean): void;
  update(x: XrayInput): void;
  dispose(): void;
}

const VIS = 1 / 25;
const HIDE_LAYER = 31;

function mat(color: number, rough: number, metal: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
}
/** unit cylinder along +y (base 0, top 1, radius 1), for linkMatrix */
function unitCyl(seg = 12): THREE.BufferGeometry { const g = new THREE.CylinderGeometry(1, 1, 1, seg, 1); g.translate(0, 0.5, 0); return g; }
/** a unit shaft with a painted stripe along it, so its turning reads */
function stripedShaft(m: THREE.Material, stripe: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(unitCyl(12), m));
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5), stripe); s.position.set(0.8, 0.5, 0); g.add(s);
  g.matrixAutoUpdate = false;
  return g;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _h = new THREE.Vector3(), _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _c = new THREE.Color();

/** heat colour like a blackbody: dull red to orange (t 0..1) */
function heatColor(t: number, out: THREE.Color): THREE.Color { return out.setRGB(0.55 + 0.45 * t, 0.03 + 0.22 * t * t, 0.005 * t, THREE.LinearSRGBColorSpace); }

/**
 * The X-ray for one car. `root` is the car's group (the meshes to ghost or hide live under it), `kit` its moving-parts kit (frame and arms),
 * `nodes` true under the WebGPU renderer (the ghost is a node material there; WebGL gets a plain additive tint).
 */
export function createXray(root: THREE.Object3D, kit: CarKit, spec: CarSpec, nodes: boolean, carId = ''): XrayView {
  let on = false, built = false;
  const W: KitWheels = kit.wheels;
  const frame = kit.suspension.group.parent ?? root;               // the kit's own frame (the car frame its wheels and arms are in)
  const group = new THREE.Group(); group.name = 'xray-mechanicals'; group.visible = false;
  const kind = engineKindOf(spec), place = enginePlaceOf(spec), drive = spec.drivetrain;
  const transverse = place === 'front' && kind !== 'ev' && (drive === 'FWD' || (drive === 'AWD' && spec.engine.displacementL <= 3.6 && /i4|i5|v6/.test(kind)));
  // ---------------------------------------------------------------- state
  let crank = 0, prop = 0, frontDiff = 0, rearDiff = 0, rock = 0, rockV = 0, load = 0, pop = 0, lastGear = 0, shiftT = 0, lever = new THREE.Vector2();
  const wheelAng = [0, 0, 0, 0];
  // ---------------------------------------------------------------- ghost
  const restore: { m: THREE.Mesh; mat: THREE.Material | THREE.Material[]; ro: number }[] = [];
  const hidden: { o: THREE.Object3D; mask: number }[] = [];
  const prepass: THREE.Mesh[] = [];
  let ghost: THREE.Material | null = null, ghostDepth: THREE.Material | null = null;
  const makeGhost = (): void => {
    if (nodes) {
      const g = new TG.MeshBasicNodeMaterial();
      const rim = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.2);
      g.colorNode = vec4(vec3(0.42, 0.72, 1.0).mul(rim.mul(0.7)), 1);            // the rim only: no fill over the parts
      ghost = g;
    } else ghost = new THREE.MeshBasicMaterial({ color: 0x2a4a66 });
    Object.assign(ghost, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, toneMapped: false });
    // the depth pre-pass: only the body's front-most layer draws its rim (no stacked panels, no z-fight between the shell and its trims)
    ghostDepth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
  };
  const keep = new Set<THREE.Object3D>();
  const wheelish = (o: THREE.Object3D): boolean => {
    // the wheels, tyres, discs and calipers stay: anything whose centre is within a wheel's reach of a wheel position, low in the car
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) return false;
    const c = box.getCenter(_a);
    frame.worldToLocal(c);
    for (const [x, z] of [[W.frontX, W.frontZ], [-W.frontX, W.frontZ], [W.rearX, W.rearZ], [-W.rearX, W.rearZ]]) {
      if (Math.hypot(c.x - x, c.z - z) < 0.42 && c.y < W.centreY + 0.4) return true;
    }
    return false;
  };
  const ghostOn = (): void => {
    if (!ghost) makeGhost();
    const body = new Set<THREE.Object3D>(kit.bodyMeshes);
    const bodyMeshes: THREE.Mesh[] = kit.bodyMeshes;
    keep.clear(); keep.add(kit.suspension.group); keep.add(group);
    root.updateMatrixWorld(true);
    // the cabin, its driver and the wheel-well liners go as whole subtrees (their meshes do not carry the name, their groups do)
    const SKIP = /driver|cabin|interior|liner|seat|cockpit|avatar/i;
    const walk = (o: THREE.Object3D, force = false): void => {
      if (keep.has(o)) return;
      force = force || SKIP.test(o.name) || !!o.userData.xrayHide || !!o.userData.cabinLiner;
      const m = o as THREE.Mesh;
      if (m.isMesh && !body.has(m) && force) { hidden.push({ o, mask: o.layers.mask }); o.layers.set(HIDE_LAYER); }
      else if (m.isMesh && !body.has(m)) {
        // wheel-well liners, the cabin and its driver are always hidden (other modules flag theirs with userData.xrayHide)
        if (o.userData.__xrayWheel === undefined) o.userData.__xrayWheel = !o.userData.xrayHide && !o.userData.cabinLiner && !/liner|well|arch|interior|driver|seat/i.test(o.name) && wheelish(o);
        if (!o.userData.__xrayWheel) { hidden.push({ o, mask: o.layers.mask }); o.layers.set(HIDE_LAYER); }
      }
      for (const ch of o.children) walk(ch, force);
    };
    walk(root);
    for (const m of bodyMeshes) {
      if (!m.parent) continue;
      restore.push({ m, mat: m.material, ro: m.renderOrder });
      m.material = ghost!; m.renderOrder = 22;
      const pre = new THREE.Mesh(m.geometry, ghostDepth!); pre.renderOrder = 21; pre.name = 'xray-depth'; m.add(pre); prepass.push(pre);
    }
  };
  const ghostOff = (): void => {
    for (const r of restore) { r.m.material = r.mat; r.m.renderOrder = r.ro; }
    for (const p of prepass) p.removeFromParent();
    for (const h of hidden) h.o.layers.mask = h.mask;
    restore.length = 0; prepass.length = 0; hidden.length = 0;
  };
  // ---------------------------------------------------------------- parts (built on first use)
  const M = {
    frame: mat(0x7a96b8, 0.35, 0.75), alu: mat(0xb9bfc7, 0.3, 0.9), iron: mat(0x34373c, 0.55, 0.7), red: mat(0xa01c1c, 0.35, 0.3),
    shaft: mat(0x9aa0a8, 0.25, 1), stripe: mat(0xe0b040, 0.5, 0.2), rubber: mat(0x161616, 0.8, 0), bronze: mat(0x8a6a3c, 0.4, 0.8),
    clutch: mat(0xc9a57a, 0.8, 0.1), batt: mat(0x2c3a52, 0.5, 0.4), motor: mat(0x5c6470, 0.35, 0.85),
    block: mat(0xc0c6cd, 0.3, 0.8, { transparent: true, opacity: 0.42, depthWrite: false }),
    piston: mat(0xd7dbe0, 0.25, 1),
    header: mat(0x6b5a4e, 0.45, 0.85, { emissive: 0x000000 }), pipe: mat(0x75706a, 0.4, 0.85, { emissive: 0x000000 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    line: mat(0x8a7a5a, 0.5, 0.6, { emissive: 0xff7a10, emissiveIntensity: 0 }),
  };
  const ucyl = unitCyl(10);
  let engine: THREE.Group, pistons: THREE.InstancedMesh | null = null, crankPulley: THREE.Object3D | null = null;
  const cams: THREE.Object3D[] = [];
  let flywheel: THREE.Object3D | null = null, clutchDisc: THREE.Object3D | null = null, leverPivot: THREE.Object3D | null = null;
  let gearLabel: { sprite: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; shown: number } | null = null;
  let propShaft: THREE.Group | null = null, frontProp: THREE.Group | null = null;
  const propA = new THREE.Vector3(), propB = new THREE.Vector3(), fpropA = new THREE.Vector3(), fpropB = new THREE.Vector3();
  const halfShafts: { g: THREE.Group; wheel: number; diff: THREE.Vector3 }[] = [];
  const diffs: { crown: THREE.Object3D; front: boolean }[] = [];
  const motors: { rotor: THREE.Object3D; front: boolean }[] = [];
  const flames: THREE.Mesh[] = [];
  let rackBar: THREE.Object3D | null = null, column: THREE.Group | null = null, wheelRim: THREE.Object3D | null = null, lines: THREE.InstancedMesh | null = null;
  const colA = new THREE.Vector3(), colB = new THREE.Vector3();
  let rackZ = 0;
  const pistonInfo: { bank: number; z: number; phase: number }[] = [];
  const bankAngles: number[] = [];

  const build = (): void => {
    built = true;
    const fx = W.frontX, rx = W.rearX, fz = W.frontZ, rz = W.rearZ, cy = W.centreY;
    const cls = spec.vehicleClass ?? 'gt', H = Math.max(1.0, spec.height - 0.1);
    // ---- chassis: one instanced draw of tubes
    const seg: [THREE.Vector3, THREE.Vector3, number][] = [];
    const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    const tube = (a: THREE.Vector3, b: THREE.Vector3, r = 0.022): void => { seg.push([a, b, r]); };
    const lx = Math.min(fx, rx) - 0.3, ladder = cls === 'muscle' || cls === 'truck', cage = cls === 'rally' || cls === 'buggy' || cls === 'track';
    const y0 = ladder ? 0.3 : 0.2, rr = ladder ? 0.045 : 0.026;
    const zF = fz + 0.45, zR = rz - 0.45;
    for (const s of [1, -1]) {
      tube(V(s * lx, y0, zF), V(s * lx, y0, zR), rr);                                         // longerons / frame rails
      for (const [z, wx] of [[fz, fx], [rz, rx]] as const) {                                   // subframes: the arms' pickups tied to the rails
        const inX = s * Math.max(0.26, wx - 0.5);
        tube(V(inX, 0.22, z + 0.22), V(inX, 0.22, z - 0.22), 0.02);
        tube(V(inX, 0.22, z + 0.22), V(inX + s * 0.06, 0.53, z + 0.15), 0.018);
        tube(V(inX, 0.22, z - 0.22), V(inX + s * 0.06, 0.53, z - 0.13), 0.018);
        tube(V(inX + s * 0.06, 0.53, z + 0.15), V(inX + s * 0.06, 0.53, z - 0.13), 0.018);
        tube(V(inX, 0.22, z), V(s * lx, y0, z), 0.02);
      }
    }
    const xm = (z: number, y = y0, r = rr): void => tube(V(lx, y, z), V(-lx, y, z), r);
    if (ladder) { for (let z = zR; z <= zF + 1e-6; z += (zF - zR) / 6) xm(z); }
    else {
      for (const z of [zF, fz, fz - 0.65, (fz + rz) / 2, rz + 0.6, rz, zR]) xm(z);
      tube(V(lx, y0, fz - 0.65), V(-lx, y0, rz + 0.6), 0.018); tube(V(-lx, y0, fz - 0.65), V(lx, y0, rz + 0.6), 0.018);   // floor X
      for (const s of [1, -1]) tube(V(s * lx, y0, fz - 0.65), V(s * (lx + 0.05), 0.55, fz - 0.65), 0.024);              // bulkhead posts
    }
    if (cage) {
      const zA = fz - 1.0, zB = (fz + rz) / 2 - 0.3, wB = lx + 0.08;
      for (const s of [1, -1]) {
        tube(V(s * wB, 0.55, zA), V(s * (wB - 0.12), H, zB), 0.022);                           // A-pillar bar
        tube(V(s * wB, 0.25, zB), V(s * (wB - 0.12), H, zB), 0.024);                           // main hoop leg
        tube(V(s * (wB - 0.12), H, zB), V(s * lx, y0 + 0.15, rz), 0.02);                       // back stay
        tube(V(s * wB, 0.25, zA), V(s * wB, 0.55, zA), 0.022);
        tube(V(s * wB, 0.5, zA), V(s * wB, 0.5, zB), 0.02);                                    // door bar
      }
      tube(V(wB - 0.12, H, zB), V(-(wB - 0.12), H, zB), 0.024); tube(V(wB - 0.12, H, zB), V(-(wB - 0.12), 0.25, zB), 0.02);
    }
    const fr = new THREE.InstancedMesh(ucyl, M.frame, seg.length);
    seg.forEach(([a, b, r], i) => fr.setMatrixAt(i, linkMatrix(a, b, r, _m)));
    fr.name = 'xray-chassis'; group.add(fr);
    // ---- engine (or motors)
    engine = new THREE.Group(); engine.name = 'xray-engine'; group.add(engine);
    const engY = cy + 0.1;
    const engZ = place === 'front' ? fz - (transverse ? 0.05 : 0.62) : place === 'mid' ? rz + 0.95 : rz - 0.35;
    // Layer sculpted video-referenced engine-bay dress hardware (supercharger / turbos / intake / radiator / patina from the 24 real engine-stand clips)
    const archMap: Record<EngineKind, EngineArch> = {
      i4: 'i4-turbo', i5: 'i5-turbo', i6: 'i6-turbo', v6: 'suv-v6', v8: 'sc-v8',
      v10: 'na-v10', v12: 'v12', flat4: 'i4-turbo', flat6: 'i6-turbo', rotary: 'rotary', ev: 'ev',
    };
    const bayCfg = stockEngineBay(carId || spec.id || '', {
      arch: archMap[kind],
      texUrl: spec.engine.soundBank ? `/games/apex/tex/engines/${spec.engine.soundBank}.jpg` : undefined,
    });
    if (kind !== 'ev' && bayCfg.arch !== 'ev') {
      try {
        const dress = buildDetailedEngine({
          z: 0,
          arch: bayCfg.arch,
          layout: place === 'front' ? 'front-v8' : 'mid-v8',
          texUrl: bayCfg.texUrl,
        });
        dress.name = 'xray-engine-video-ref-dress';
        dress.scale.set(0.68, 0.68, 0.68);
        dress.position.set(0, -0.34, 0.04);
        // Keep dress housing translucent so the live animated pistons, cams, belt & glowing headers remain crystal clear inside!
        dress.traverse((o) => {
          const me = o as THREE.Mesh;
          if (!me.isMesh || !me.material) return;
          const m2 = (Array.isArray(me.material) ? me.material[0] : me.material).clone();
          m2.transparent = true;
          m2.opacity = 0.42;
          m2.depthWrite = false;
          me.material = m2;
        });
        engine.add(dress);
      } catch { /* fallback to pure animated pistons */ }
    }
    if (kind === 'ev') {
      // battery slab between the rails, a motor + reduction on each driven axle
      const batt = new THREE.Mesh(new THREE.BoxGeometry(lx * 2 - 0.08, 0.12, (fz - 0.6) - (rz + 0.6)), M.batt);
      batt.position.set(0, 0.15, (fz + rz) / 2); group.add(batt);
      for (const front of [true, false]) {
        if (front ? drive === 'RWD' : drive === 'FWD') continue;
        const z = front ? fz : rz;
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 20), M.motor); can.rotation.z = Math.PI / 2; can.position.set(0.12, 0.3, z + (front ? -0.2 : 0.2)); group.add(can);
        const rotor = new THREE.Group(); rotor.position.copy(can.position); group.add(rotor);
        const face = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.32, 16), M.shaft); face.rotation.z = Math.PI / 2; rotor.add(face);
        const mk = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.03, 0.02), M.stripe); mk.position.y = 0.085; rotor.add(mk);
        motors.push({ rotor, front });
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.22), M.alu); box.position.set(-0.08, 0.3, z + (front ? -0.2 : 0.2)); group.add(box);
      }
    } else {
      engine.position.set(0, engY, engZ);
      if (transverse) engine.rotation.y = Math.PI / 2;
      const n = kind === 'i4' || kind === 'flat4' ? 4 : kind === 'i5' ? 5 : kind === 'i6' || kind === 'v6' || kind === 'flat6' ? 6 : kind === 'v8' ? 8 : kind === 'v10' ? 10 : kind === 'v12' ? 12 : 2;
      const inline = kind === 'i4' || kind === 'i5' || kind === 'i6' || kind === 'rotary';
      const vang = kind === 'v6' || kind === 'v12' ? Math.PI / 3 : kind === 'v10' ? 0.4 * Math.PI : kind === 'v8' ? Math.PI / 2 : Math.PI;   // flat: 180
      if (inline) bankAngles.push(kind === 'rotary' ? 0 : 0.26); else bankAngles.push(vang / 2, -vang / 2);
      const perBank = inline ? n : n / 2;
      const pitch = Math.max(0.08, Math.min(0.115, 0.07 + 0.05 * (spec.engine.displacementL / n)));
      const Lb = perBank * pitch + 0.08;
      const sump = new THREE.Mesh(new THREE.BoxGeometry(inline ? 0.22 : 0.32, 0.16, Lb + 0.04), M.iron); sump.position.y = -0.12; engine.add(sump);
      const crankcase = new THREE.Mesh(new THREE.BoxGeometry(inline ? 0.2 : 0.3, 0.12, Lb), M.block); crankcase.position.y = 0.0; engine.add(crankcase);
      bankAngles.forEach((ang, bi) => {
        const bank = new THREE.Group(); bank.rotation.z = ang; engine.add(bank);
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.24, Lb), M.block); blk.position.y = 0.2; bank.add(blk);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.09, Lb), M.alu); head.position.y = 0.365; bank.add(head);
        const cover = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.045, Lb - 0.03), M.red); cover.position.y = 0.43; bank.add(cover);
        // cam sprocket at the front of the head, turning at half the crank
        const cam = new THREE.Group(); cam.position.set(0, 0.36, Lb / 2 + 0.03); bank.add(cam);
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20), M.alu); sp.rotation.x = Math.PI / 2; cam.add(sp);
        const mk = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.024), M.stripe); cam.add(mk);
        cams.push(cam);
        // the belt from the crank pulley up to this sprocket (two runs)
        for (const s of [1, -1]) {
          const a = new THREE.Vector3(s * 0.075, 0, Lb / 2 + 0.03), b = new THREE.Vector3(s * 0.055, 0.36, Lb / 2 + 0.03);
          const belt = new THREE.Mesh(ucyl, M.rubber); belt.matrixAutoUpdate = false; belt.matrix.copy(linkMatrix(a, b, 0.008, new THREE.Matrix4())); bank.add(belt);
        }
        for (let i = 0; i < perBank; i++) {
          const z = Lb / 2 - 0.04 - pitch / 2 - i * pitch;
          pistonInfo.push({ bank: bi, z, phase: 0 });
          // the headers: from each port on the bank's outer side down to a collector below and behind
          const side = inline ? -1 : Math.sign(ang) || 1;
          const port = new THREE.Vector3(side * 0.11, 0.3, z).applyAxisAngle(new THREE.Vector3(0, 0, 1), ang);
          const coll = new THREE.Vector3(side * (inline ? 0.22 : 0.3) * (inline ? 1 : 1), -0.12, -Lb / 2 - 0.08);
          if (kind !== 'rotary') { const h = new THREE.Mesh(ucyl, M.header); h.matrixAutoUpdate = false; h.matrix.copy(linkMatrix(port, coll, 0.019, new THREE.Matrix4())); engine.add(h); }
        }
      });
      // firing phases: cylinders spread evenly over the 720-degree cycle
      pistonInfo.forEach((p, i) => { p.phase = (i * 4 * Math.PI) / pistonInfo.length; });
      pistons = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 14), M.piston, pistonInfo.length); engine.add(pistons);
      // crank pulley + flywheel + clutch + gearbox behind (along -z of the engine)
      crankPulley = new THREE.Group(); crankPulley.position.z = Lb / 2 + 0.03; engine.add(crankPulley);
      const pul = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 24), M.alu); pul.rotation.x = Math.PI / 2; crankPulley.add(pul);
      const pm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.014, 0.034), M.stripe); crankPulley.add(pm);
      const back = -Lb / 2 - 0.03;
      flywheel = new THREE.Group(); flywheel.position.z = back; engine.add(flywheel);
      const fw = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 28), M.iron); fw.rotation.x = Math.PI / 2; flywheel.add(fw);
      const fm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.03), M.stripe); flywheel.add(fm);
      clutchDisc = new THREE.Group(); clutchDisc.position.z = back - 0.03; engine.add(clutchDisc);
      const cd = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 24), M.clutch); cd.rotation.x = Math.PI / 2; clutchDisc.add(cd);
      const cm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.016, 0.016), M.iron); clutchDisc.add(cm);
      // bellhousing, cut away on the viewer's side so the flywheel and clutch show
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.16, 28, 1, true, Math.PI * 0.35, Math.PI * 1.3), mat(0x8e949b, 0.4, 0.85, { side: THREE.DoubleSide }));
      bell.rotation.x = -Math.PI / 2; bell.position.z = back - 0.07; engine.add(bell);
      const gbL = 0.5;
      const gb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, gbL), M.alu); gb.position.set(0, -0.02, back - 0.15 - gbL / 2); engine.add(gb);
      // selector: a lever on the box's top, swung through the H gate; the gear shown above it
      leverPivot = new THREE.Group(); leverPivot.position.set(0, 0.09, back - 0.15 - gbL * 0.35); engine.add(leverPivot);
      const lv = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8), M.shaft); lv.position.y = 0.08; leverPivot.add(lv);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), M.rubber); knob.position.y = 0.16; leverPivot.add(knob);
      if (typeof document !== 'undefined') {
        const cv = document.createElement('canvas'); cv.width = cv.height = 64;
        const ctx = cv.getContext('2d')!;
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        sprite.scale.set(0.16, 0.16, 1); sprite.position.set(0, 0.32, back - 0.15 - gbL * 0.35); sprite.renderOrder = 30; engine.add(sprite);
        gearLabel = { sprite, ctx, tex, shown: -99 };
      }
      // engine mounts: rubber blocks between the sump and the frame (they stay put while the engine rocks on them)
      for (const s of [1, -1]) {
        const mnt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 12), M.rubber);
        const p = new THREE.Vector3(s * 0.2, -0.08, 0).applyEuler(engine.rotation).add(engine.position);
        mnt.position.copy(p); group.add(mnt);
      }
      // exhaust: collectors down the tunnel to the silencers and the tips under the tail; tip flames for backfires
      const tail = rz - 0.95;
      for (const s of (inline ? [-1] : [1, -1])) {
        const c0 = new THREE.Vector3(s * (inline ? 0.22 : 0.3), -0.12, -Lb / 2 - 0.08).applyEuler(engine.rotation).add(engine.position);
        const pts = [c0, new THREE.Vector3(s * 0.22, 0.17, Math.min(c0.z - 0.3, fz - 1.2)), new THREE.Vector3(s * 0.3, 0.2, rz + 0.5), new THREE.Vector3(s * 0.38, 0.27, rz - 0.55)];
        if (place !== 'front') pts.splice(1, 2);
        for (let i = 0; i + 1 < pts.length; i++) { const p = new THREE.Mesh(ucyl, M.pipe); p.matrixAutoUpdate = false; p.matrix.copy(linkMatrix(pts[i], pts[i + 1], 0.03, new THREE.Matrix4())); group.add(p); }
        const can = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.42), M.pipe); can.position.set(s * 0.4, 0.27, rz - 0.6); group.add(can);
        for (const t of (inline ? [0.06, -0.06] : [0])) {
          const tipA = new THREE.Vector3(s * 0.4 + t, 0.27, rz - 0.8), tipB = new THREE.Vector3(s * 0.42 + t, 0.28, tail);
          const tp = new THREE.Mesh(ucyl, M.alu); tp.matrixAutoUpdate = false; tp.matrix.copy(linkMatrix(tipA, tipB, 0.04, new THREE.Matrix4())); group.add(tp);
          const fl = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 12), M.flame); fl.rotation.x = -Math.PI / 2; fl.position.set(tipB.x, tipB.y, tail - 0.15); fl.visible = false; group.add(fl); flames.push(fl);
        }
      }
      // propshaft (front engine, rear or all-wheel drive) from the gearbox tail to the rear diff; AWD adds a front shaft
      if (!transverse && place === 'front' && drive !== 'FWD') {
        propA.set(0, -0.02, back - 0.15 - gbL).applyEuler(engine.rotation).add(engine.position);
        propB.set(0, 0.3, rz + 0.17);
        propShaft = stripedShaft(M.shaft, M.stripe); group.add(propShaft);
      }
      if (drive === 'AWD' && place !== 'front') { fpropA.set(0.12, 0.2, engZ - 0.5); fpropB.set(0.12, 0.3, fz - 0.17); frontProp = stripedShaft(M.shaft, M.stripe); group.add(frontProp); }
      if (drive === 'AWD' && place === 'front' && !transverse) { fpropA.set(0.14, 0.1, engZ - 0.3); fpropB.set(0.14, 0.3, fz - 0.17); frontProp = stripedShaft(M.shaft, M.stripe); group.add(frontProp); }
    }
    // ---- differentials and half-shafts (each at its own wheel's speed)
    for (const front of [true, false]) {
      const driven = front ? drive !== 'RWD' : drive !== 'FWD';
      if (!driven) continue;
      const z = front ? fz : rz;
      const c = new THREE.Vector3(0, 0.3, z);
      const housing = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), M.bronze); housing.scale.set(1, 0.85, 0.8); housing.position.copy(c); group.add(housing);
      const crown = new THREE.Group(); crown.position.copy(c).add(new THREE.Vector3(0, 0, front ? -0.11 : 0.11)); group.add(crown);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 24), M.shaft); disc.rotation.x = Math.PI / 2; crown.add(disc);
      const mk = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.014, 0.026), M.stripe); crown.add(mk);
      diffs.push({ crown, front });
      for (const s of [1, -1]) {
        const g = stripedShaft(M.shaft, M.stripe); group.add(g);
        halfShafts.push({ g, wheel: (front ? 0 : 2) + (s > 0 ? 0 : 1), diff: new THREE.Vector3(s * 0.13, 0.3, z) });
      }
    }
    // ---- steering: rack housing, the sliding rack, the column and the wheel
    rackZ = fz - 0.12;
    const housing = new THREE.Mesh(ucyl, M.alu); housing.matrixAutoUpdate = false; housing.matrix.copy(linkMatrix(new THREE.Vector3(0.24, 0.3, rackZ), new THREE.Vector3(-0.24, 0.3, rackZ), 0.026, new THREE.Matrix4())); group.add(housing);
    rackBar = new THREE.Mesh(ucyl, M.shaft); rackBar.matrixAutoUpdate = false; group.add(rackBar);
    const wheelZ = Math.max(rz + 0.9, fz - 1.45);
    colA.set(0.3, 0.32, rackZ); colB.set(0.38, 0.86, wheelZ);
    column = stripedShaft(M.shaft, M.stripe); group.add(column);
    wheelRim = new THREE.Group(); wheelRim.position.copy(colB); wheelRim.lookAt(_a.copy(colA)); group.add(wheelRim);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.016, 10, 36), M.rubber); wheelRim.add(rim);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.012), M.alu); wheelRim.add(spoke);
    const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.012), M.alu); spoke2.position.y = -0.085; wheelRim.add(spoke2);
    // ---- brake lines: master cylinder at the bulkhead, a line to each caliper (two runs each), lit by the pedal
    const mc = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12), M.alu); mc.rotation.x = Math.PI / 2; mc.position.set(0.42, 0.7, fz - 0.75); group.add(mc);
    lines = new THREE.InstancedMesh(ucyl, M.line, 8); lines.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(lines);
    group.traverse((o) => { o.frustumCulled = false; (o as THREE.Mesh).castShadow = false; });
    frame.add(group);
  };

  const springs = (): THREE.InstancedMesh | null => kit.suspension.group.getObjectByName('kit-springs') as THREE.InstancedMesh | null;
  const tintSprings = (comp: readonly number[] | undefined, reset: boolean): void => {
    const sp = springs(); if (!sp) return;
    for (let i = 0; i < 4; i++) {
      if (reset) _c.setRGB(1, 1, 1);
      else {
        const t = Math.max(0, Math.min(1, ((comp?.[i] ?? 0) + 0.15) / 0.31));
        if (t < 0.5) _c.setRGB(0.35 + 0.9 * t, 0.55 + 0.6 * t, 1.6 - 0.9 * t); else _c.setRGB(1.0 + 1.2 * (t - 0.5), 0.85 - 0.9 * (t - 0.5), 0.9 - 1.6 * (t - 0.5));
      }
      sp.setColorAt(i, _c);
    }
    if (sp.instanceColor) sp.instanceColor.needsUpdate = true;
  };

  const placeShaft = (g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, ang: number): void => {
    g.matrix.copy(linkMatrix(a, b, r, _m)).multiply(_r.makeRotationY(ang));
    g.matrixWorldNeedsUpdate = true;
  };
  const drawGear = (gear: number): void => {
    if (!gearLabel || gearLabel.shown === gear) return;
    const { ctx, tex } = gearLabel;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(10,14,20,0.72)'; ctx.beginPath(); ctx.arc(32, 32, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd27a'; ctx.font = 'bold 38px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 32, 34);
    tex.needsUpdate = true; gearLabel.shown = gear;
  };

  return {
    get on() { return on; },
    setOn(v: boolean): void {
      if (v === on) return;
      on = v;
      panelFoldOf(root)?.hold(v);                                   // it ghosts the real panels, not the shell they are joined into
      if (on) { if (!built) build(); group.visible = true; ghostOn(); }
      else { group.visible = false; ghostOff(); tintSprings(undefined, true); }
    },
    update(x: XrayInput): void {
      if (!on || !built) return;
      const dt = Math.min(0.1, Math.max(0, x.dt));
      const R = W.tyreR ?? 0.355;
      const ws = (i: number): number => x.wheelSpeed && Number.isFinite(x.wheelSpeed[i]) ? x.wheelSpeed[i] : x.speed;
      for (let i = 0; i < 4; i++) wheelAng[i] += (ws(i) / R) * VIS * dt;
      const fd = spec.finalDrive * (spec.dyn?.finalScale ?? 1);
      const frontW = (ws(0) + ws(1)) / 2 / R, rearW = (ws(2) + ws(3)) / 2 / R;
      frontDiff += frontW * VIS * dt; rearDiff += rearW * VIS * dt;
      prop += (drive === 'FWD' ? frontW : rearW) * fd * VIS * dt;
      // gear changes: the sim's shift timer, or (replay) the recorded gear stepping
      if (x.gear !== lastGear) { shiftT = Math.max(shiftT, 0.22); lastGear = x.gear; }
      shiftT = Math.max(0, shiftT - dt);
      const shifting = (x.shiftTimer ?? 0) > 0 || shiftT > 0;
      const crankW = (x.rpm / 60) * Math.PI * 2;
      crank += crankW * VIS * dt;
      const ems = motors.length > 0;
      // the engine rocks on its mounts against the torque it makes (a 6 Hz mount, lightly damped; a shift unloads it and it swings back)
      const rf = Math.max(0, Math.min(1, (x.rpm - spec.engine.idleRpm) / Math.max(1, spec.engine.redlineRpm - spec.engine.idleRpm)));
      const torque = shifting || x.gear === 0 ? 0 : x.throttle * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, rf * 1.1)));
      const w0 = 2 * Math.PI * 6, target = -0.045 * torque;
      rockV += (w0 * w0 * (target - rock) - 2 * 0.22 * w0 * rockV) * dt; rock += rockV * dt;
      if (!ems && engine) {
        engine.rotation.z = rock;
        const throw_ = 0.045, rod = 0.14;
        if (pistons) {
          pistonInfo.forEach((p, i) => {
            const th = crank + p.phase, ang = bankAngles[p.bank];
            const y = 0.04 + throw_ * Math.cos(th) + Math.sqrt(rod * rod - (throw_ * Math.sin(th)) ** 2);
            _a.set(0, y + 0.06, p.z).applyAxisAngle(_b.set(0, 0, 1), ang);
            _m.makeRotationZ(ang).scale(_b.set(0.036, 0.05, 0.036)).setPosition(_a);
            pistons!.setMatrixAt(i, _m);
          });
          pistons.instanceMatrix.needsUpdate = true;
        }
        if (crankPulley) crankPulley.rotation.z = crank;
        for (const c of cams) c.rotation.z = crank / 2;
        if (flywheel) flywheel.rotation.z = crank;
        if (clutchDisc) { clutchDisc.position.z += ((shifting ? -0.045 : -0.03) + (flywheel?.position.z ?? 0) - clutchDisc.position.z) * Math.min(1, dt * 30); clutchDisc.rotation.z = shifting ? prop : crank; }
        // selector through the gate: to neutral on a shift, across to the gear's plane, then in
        const g = x.gear, col = g < 0 ? -2 : g === 0 ? 0 : Math.floor((g - 1) / 2) - 1, fwd = g === 0 ? 0 : g < 0 ? 1 : (g % 2 === 1 ? 1 : -1);
        const tx = Math.max(-1.5, Math.min(1.5, col)), ty = shifting && shiftT > 0.11 ? 0 : fwd;
        lever.x += (tx - lever.x) * Math.min(1, dt * (Math.abs(lever.y) < 0.2 ? 24 : 4)); lever.y += (ty - lever.y) * Math.min(1, dt * 20);
        if (leverPivot) { leverPivot.rotation.z = -lever.x * 0.22; leverPivot.rotation.x = -lever.y * 0.3; }
        drawGear(g);
        // headers heat with load (warm over seconds), the tips flash on a backfire
        const want = x.throttle * (0.3 + 0.7 * rf);
        load += (want - load) * Math.min(1, dt * (want > load ? 0.5 : 0.2));
        const hot = Math.max(0, (load - 0.35) / 0.65);
        heatColor(hot, M.header.emissive); M.header.emissiveIntensity = hot * hot * 2.2;
        heatColor(hot * 0.6, M.pipe.emissive); M.pipe.emissiveIntensity = hot * hot * 0.5;
        if (x.backfire) pop = 1;
        pop = Math.max(0, pop - dt * 9);
        for (const f of flames) { f.visible = pop > 0.02; f.scale.set(0.6 + pop, 0.5 + pop * 1.6, 0.6 + pop); }
      }
      for (const m of motors) m.rotor.rotation.x = (m.front ? frontDiff : rearDiff) * 9;      // ~9:1 reduction
      engine?.updateMatrixWorld(true);
      if (propShaft) placeShaft(propShaft, propA, propB, 0.032, prop);
      if (frontProp) placeShaft(frontProp, fpropA, fpropB, 0.026, frontDiff * fd);
      for (const d of diffs) d.crown.rotation.z = d.front ? frontDiff : rearDiff;
      const C = kit.suspension.corners;
      for (const h of halfShafts) placeShaft(h.g, h.diff, C[h.wheel].hub, 0.024, wheelAng[h.wheel]);
      // steering: the rack slides with the arms (carKit poseCorner rod[0]); the column and wheel turn ~14:1
      const shift = Math.sin(x.steer) * -0.12;
      if (rackBar) { rackBar.matrix.copy(linkMatrix(_a.set(0.33 + shift, 0.3, rackZ), _b.set(-0.33 + shift, 0.3, rackZ), 0.013, _m)); rackBar.matrixWorldNeedsUpdate = true; }
      const wheelTurn = x.steer * 14;
      if (column) placeShaft(column, colA, colB, 0.016, wheelTurn);
      if (wheelRim) { wheelRim.lookAt(frame.localToWorld(_a.copy(colA))); wheelRim.rotateZ(-wheelTurn); }
      // brake lines: bulkhead -> along the axle -> the caliper on each hub; lit with the pedal
      if (lines) {
        const mc = _a.set(0.42, 0.7, W.frontZ - 0.75);
        for (let i = 0; i < 4; i++) {
          const hub = C[i].hub, sx = hub.x > 0 ? 1 : -1;
          const mid = _b.set(sx * 0.45, 0.36, hub.z);
          lines.setMatrixAt(i * 2, linkMatrix(mc, mid, 0.006, _m));
          lines.setMatrixAt(i * 2 + 1, linkMatrix(mid, _h.set(hub.x, hub.y + 0.12, hub.z), 0.006, _m));
        }
        lines.instanceMatrix.needsUpdate = true;
        M.line.emissiveIntensity = Math.min(1, x.brake) * 2.4;
      }
      tintSprings(x.comp, false);
    },
    dispose(): void {
      if (on) { ghostOff(); tintSprings(undefined, true); }
      group.removeFromParent();
      group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh || (o as THREE.Sprite).isSprite) m.geometry?.dispose(); });
      for (const m of Object.values(M)) m.dispose();
      ghost?.dispose(); ghostDepth?.dispose(); gearLabel?.tex.dispose();
    },
  };
}
