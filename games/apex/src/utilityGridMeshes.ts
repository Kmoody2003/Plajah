import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { asGroundPaint, layOnGround } from '../../../playkit/render/groundPaint';
import { Kit, PAL, mat } from './library/kit';
import type { UtilityGrid } from './utilityGrid';

/**
 * What the utility plan (utilityGrid.ts) looks like on the ground. Small street pieces (manhole lids, kerb inlets, hydrants, valve boxes, wooden
 * poles and their wires) are instanced per 400 m cell with a view distance, so thousands of them cost a few draws near the car and nothing far off.
 * The works (water treatment, wastewater treatment, elevated tanks, lift stations, outfalls, wind turbines) are kit pieces the caller merges.
 * The transmission towers and substations are drawn by utilities.ts from the plan.
 */

export interface GridMeshOpts {
  /** the terrain */
  ground: (x: number, z: number) => number;
  /** the road / footway surface (what a car or a person stands on) */
  surface: (x: number, z: number) => number;
}

const CELL = 400;
type Inst = { x: number; y: number; z: number; rot: number };

/** one InstancedMesh per occupied cell, each with its own bounds and a view distance the spatial culler honours */
function* cells(name: string, geo: THREE.BufferGeometry, m: THREE.Material, items: Inst[], maxDist: number, shadow = false, flush?: { w: number; l: number; surface: GridMeshOpts['surface'] }): Generator<void, THREE.Group> {
  const g = new THREE.Group(); g.name = name;
  const by = new Map<string, Inst[]>();
  for (const it of items) { const k = Math.floor(it.x / CELL) + ',' + Math.floor(it.z / CELL); let l = by.get(k); if (!l) { l = []; by.set(k, l); } l.push(it); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (const [, l] of by) {
    const im = new THREE.InstancedMesh(geo, m, l.length);
    if (flush) { l.forEach((t, i) => im.setMatrixAt(i, layOnGround(flush.surface, t.x, t.z, t.rot, flush.w, flush.l, 0.03, m4))); asGroundPaint(im); }   // flat in the road, tilted with it
    else l.forEach((t, i) => { q.setFromAxisAngle(up, t.rot); p.set(t.x, t.y, t.z); im.setMatrixAt(i, m4.compose(p, q, one)); });
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox();
    im.castShadow = shadow; im.receiveShadow = true;
    im.userData.maxDist = maxDist;
    g.add(im);
    yield;
  }
  return g;
}
/** a lid flush in the road: drawn over the asphalt without fighting it */
function lidMat(color: number, rough: number, metal: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  return m;
}
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  g.computeVertexNormals();
  return g;
}

/** in steps: the caller goes on with the next when its frame has time for it */
export function* buildUtilityGridMeshes(plan: UtilityGrid, o: GridMeshOpts): Generator<void, { street: THREE.Group; works: THREE.Group; turbines: THREE.Group; update: (dt: number) => void }> {
  const street = new THREE.Group(); street.name = 'utility-street';
  const works = new THREE.Group(); works.name = 'utility-works';
  const turbines = new THREE.Group(); turbines.name = 'wind-farm';   // kept apart: their rotors turn, so they are never merged

  // ── lids in the road: sanitary and storm manholes, water valve boxes, electric vaults ──
  // Unit-size flat shapes scaled by the matrix. They were 5 cm thick level plates: on a grade half of each sank and the rest stood out of the road as black scraps.
  const disc = new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2), plate = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const rim = new THREE.RingGeometry(0.4125, 0.5, 16).rotateX(-Math.PI / 2);
  const flush = (w: number, l = w) => ({ w, l, surface: o.surface });
  const lidAt = (c: { x: number; z: number; rot: number }): Inst => ({ x: c.x, y: o.surface(c.x, c.z) + 0.004, z: c.z, rot: c.rot });
  const byKind = (k: string): Inst[] => plan.covers.filter((c) => c.kind === k).map(lidAt);
  const sewer = byKind('sewer'), storm = byKind('storm');
  street.add(yield* cells('manholes-sewer', disc, lidMat(0x2f2c29, 0.55, 0.65), sewer, 260, false, flush(0.66)));
  street.add(yield* cells('manholes-storm', disc, lidMat(0x3b3a35, 0.6, 0.55), storm, 260, false, flush(0.66)));
  street.add(yield* cells('manhole-rims', rim, lidMat(0x55534f, 0.8, 0.2), [...sewer, ...storm], 160, false, flush(0.8)));
  street.add(yield* cells('water-valves', disc, lidMat(0x34322f, 0.6, 0.6), byKind('water'), 160, false, flush(0.24)));
  street.add(yield* cells('electric-vaults', plate, lidMat(0x55575a, 0.5, 0.7), byKind('electric'), 220, false, flush(0.85, 1.25)));

  // ── kerb inlets: the grate in the gutter and the dark mouth in the kerb face ──
  const mouth = new THREE.BoxGeometry(0.1, 0.13, 1.05);
  const gr: Inst[] = [], mo: Inst[] = [];
  let at = 0;
  for (const n of plan.inlets) {
    if ((++at & 127) === 0) yield;
    const y = o.surface(n.x, n.z);
    gr.push({ x: n.x, y: y + 0.004, z: n.z, rot: n.rot });
    // the mouth is a hole in a kerb face: only where there is a kerb behind it (a driveway or a corner without one left a black bar lying on the ground)
    const rise = Math.max(o.surface(n.x + n.nx * 0.6, n.z + n.nz * 0.6), o.surface(n.x + n.nx * 0.9, n.z + n.nz * 0.9)) - y;
    if (rise > 0.1 && rise < 0.4) mo.push({ x: n.x + n.nx * 0.33, y: y + 0.07, z: n.z + n.nz * 0.33, rot: n.rot });
  }
  street.add(yield* cells('storm-inlets', plate, lidMat(0x1d1e1f, 0.5, 0.7), gr, 200, false, flush(0.5, 0.95)));
  street.add(yield* cells('storm-inlet-mouths', mouth, new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 1 }), mo, 140));

  // ── fire hydrants on the footway ──
  {
    const parts: THREE.BufferGeometry[] = [];
    const cyl = (r: number, h: number, y: number, rt = r): void => { const c = new THREE.CylinderGeometry(rt, r, h, 10); c.translate(0, y + h / 2, 0); parts.push(c); };
    cyl(0.15, 0.07, 0); cyl(0.105, 0.5, 0.07); cyl(0.13, 0.06, 0.57); cyl(0.12, 0.09, 0.63, 0.07); cyl(0.03, 0.05, 0.72);
    for (const s of [-1, 1]) { const n = new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8); n.rotateZ(Math.PI / 2); n.translate(s * 0.15, 0.42, 0); parts.push(n); }
    const steamer = new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8); steamer.rotateX(Math.PI / 2); steamer.translate(0, 0.38, 0.14); parts.push(steamer);
    const items = plan.water.hydrants.map((h) => ({ x: h.x, y: Math.max(o.ground(h.x, h.z), o.surface(h.x, h.z)), z: h.z, rot: (h.x * 7.1 + h.z * 3.3) % 6.28 }));
    street.add(yield* cells('hydrants', merged(parts), new THREE.MeshStandardMaterial({ color: 0xb0281d, roughness: 0.55, metalness: 0.25 }), items, 190, true));
  }

  // ── wooden distribution poles, crossarms, insulators, pole-top transformers and the three conductors ──
  const POLE_H = 11.2, ARM_Y = 10.5;
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5b4634, roughness: 0.9 });
    const pole = new THREE.CylinderGeometry(0.11, 0.15, POLE_H, 8); pole.translate(0, POLE_H / 2, 0);
    const arm = new THREE.BoxGeometry(2.4, 0.11, 0.11); arm.translate(0, ARM_Y, 0);
    const brace = new THREE.BoxGeometry(0.05, 0.9, 0.05); brace.rotateZ(0.9); brace.translate(0.45, ARM_Y - 0.4, 0);
    const brace2 = brace.clone(); brace2.rotateY(Math.PI);
    const ins: THREE.BufferGeometry[] = [];
    for (const lx of [-1.05, 0, 1.05]) { const c = new THREE.CylinderGeometry(0.05, 0.07, 0.22, 8); c.translate(lx, ARM_Y + 0.16, 0); ins.push(c); }
    const can = new THREE.CylinderGeometry(0.3, 0.3, 0.95, 12); can.translate(0, 8.4, 0.38);
    const poles = plan.power.poles.map((p) => ({ x: p.x, y: o.ground(p.x, p.z) - 0.4, z: p.z, rot: p.rot }));
    street.add(yield* cells('dist-poles', merged([pole, arm, brace, brace2]), wood, poles, 700, true));
    street.add(yield* cells('dist-insulators', merged(ins), new THREE.MeshStandardMaterial({ color: 0x8a9a8c, roughness: 0.35 }), poles, 320));
    street.add(yield* cells('dist-transformers', can, new THREE.MeshStandardMaterial({ color: 0x8e9396, roughness: 0.5, metalness: 0.5 }), plan.power.poles.flatMap((p, i) => (p.tx ? [poles[i]] : [])), 420, true));
    // the conductors: three per span, sagging, one line mesh per cell
    const by = new Map<string, number[]>();
    for (const [a, b] of plan.power.wires) {
      const A = poles[a], B = poles[b], pa = plan.power.poles[a], pb = plan.power.poles[b];
      const k = Math.floor(A.x / CELL) + ',' + Math.floor(A.z / CELL); let arr = by.get(k); if (!arr) { arr = []; by.set(k, arr); }
      const L = Math.hypot(B.x - A.x, B.z - A.z), sag = Math.min(0.9, L * 0.012);
      for (const lx of [-1.05, 0, 1.05]) {
        const ax = A.x + Math.cos(pa.rot) * lx, az = A.z - Math.sin(pa.rot) * lx, bx = B.x + Math.cos(pb.rot) * lx, bz = B.z - Math.sin(pb.rot) * lx;
        const ay = A.y + ARM_Y + 0.27, by2 = B.y + ARM_Y + 0.27;
        let px = ax, py = ay, pz = az;
        for (let i = 1; i <= 5; i++) { const t = i / 5, qx = ax + (bx - ax) * t, qz = az + (bz - az) * t, qy = ay + (by2 - ay) * t - Math.sin(Math.PI * t) * sag; arr.push(px, py, pz, qx, qy, qz); px = qx; py = qy; pz = qz; }
      }
    }
    const wm = new THREE.LineBasicMaterial({ color: 0x1b1c1e });
    for (const [, arr] of by) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeBoundingSphere(); const l = new THREE.LineSegments(g, wm); l.name = 'dist-wires'; l.userData.maxDist = 520; street.add(l); }
  }

  // ── the works ──
  const conc = mat(PAL.concrete, 0.88), darkConc = mat(PAL.darkConcrete, 0.92), brick = mat(PAL.brick, 0.9), roof = mat(PAL.roofDark, 0.6, 0.4);
  const galv = mat(PAL.galvanized, 0.5, 0.5), white = mat(PAL.white, 0.6, 0.3), clad = mat(0x6f7c86, 0.65, 0.35), glass = mat(PAL.glass, 0.2, 0.3);
  const clean = mat(0x2f5868, 0.12, 0.05), settling = mat(0x4f6a63, 0.2, 0), aeration = mat(0x8c8a6c, 0.55, 0), tank = mat(0xd9dcd8, 0.45, 0.3);
  /** a works on a level concrete pad at the highest ground under it (its foundations take up the slope) */
  const place = (k: Kit, x: number, z: number, rot: number, w: number, d: number, scale = 1): void => {
    let top = -Infinity, low = Infinity;
    k.g.scale.setScalar(scale);
    for (const dx of [-w * scale / 2, 0, w * scale / 2]) for (const dz of [-d * scale / 2, 0, d * scale / 2]) { const c = Math.cos(rot), s = Math.sin(rot), gx = x + dx * c + dz * s, gz = z - dx * s + dz * c, g = o.ground(gx, gz); top = Math.max(top, g); low = Math.min(low, g); }
    const ph = (top - low + 1.2) / scale, pad = new THREE.Mesh(new THREE.BoxGeometry(w, ph, d), darkConc); pad.position.set(0, -ph / 2 + 0.15, 0); pad.receiveShadow = true; k.g.add(pad);
    k.g.position.set(x, top, z); k.g.rotation.y = rot; works.add(k.g);
  };
  const basin = (k: Kit, x: number, z: number, w: number, d: number, water: THREE.Material): void => {
    k.slab(x, 0, z - d / 2, w + 0.8, 1.5, 0.4, conc); k.slab(x, 0, z + d / 2, w + 0.8, 1.5, 0.4, conc);
    k.slab(x - w / 2, 0, z, 0.4, 1.5, d, conc); k.slab(x + w / 2, 0, z, 0.4, 1.5, d, conc);
    k.slab(x, 0, z, w, 1.15, d, water);
  };
  const clarifier = (k: Kit, x: number, z: number, r: number, water: THREE.Material): void => {
    k.cyl(x, 0, z, r + 0.4, 1.6, conc, 32); k.cyl(x, 1.6, z, r - 0.1, 0.02, water, 32);
    k.cyl(x, 0, z, 1.2, 2.6, galv, 10);   // the centre drive
    k.slab(x + r / 2, 1.8, z, r, 0.5, 1.6, galv);   // the bridge to it
  };
  const building = (k: Kit, x: number, z: number, w: number, d: number, h: number, wall: THREE.Material): void => {
    k.slab(x, 0, z, w, h, d, wall); k.slab(x, h, z, w + 0.6, 0.5, d + 0.6, roof);
    for (let i = -w / 2 + 3; i < w / 2 - 2; i += 4) k.slab(x + i, h * 0.45, z + d / 2 + 0.02, 2, h * 0.32, 0.1, glass);
  };
  const fence = (k: Kit, w: number, d: number): void => {
    for (let x = -w / 2; x <= w / 2; x += 4) for (const s of [-1, 1]) k.slab(x, 0, s * d / 2, 0.1, 2.4, 0.1, galv);
    for (let z = -d / 2; z <= d / 2; z += 4) for (const s of [-1, 1]) k.slab(s * w / 2, 0, z, 0.1, 2.4, 0.1, galv);
    for (const s of [-1, 1]) { k.slab(0, 2.3, s * d / 2, w, 0.06, 0.06, galv); k.slab(s * w / 2, 2.3, 0, 0.06, 0.06, d, galv); }
  };
  if (plan.water.plant) {
    // water treatment: rapid mix and flocculation, two settling basins, the filter house, the clearwell, chemicals, the office
    const k = new Kit('works:water-treatment'), W = 130, D = 100;
    basin(k, -38, -28, 26, 16, settling); basin(k, -38, 0, 40, 14, settling); basin(k, -38, 22, 40, 14, settling);
    building(k, 18, -22, 40, 22, 8, brick);
    k.cyl(28, 0, 26, 16, 6, conc, 36); k.dome(28, 6, 26, 16, 2.2, conc);
    building(k, -2, 40, 18, 12, 6, clad); building(k, 48, -40, 22, 12, 7, brick);
    k.cyl(50, 0, 6, 3.5, 9, tank, 16); k.cyl(50, 0, -6, 3.5, 9, tank, 16);
    fence(k, W, D);
    place(k, plan.water.plant.x, plan.water.plant.z, plan.water.plant.rot, W, D);
    if (plan.water.intake) {
      const [ix, iz] = plan.water.intake, ki = new Kit('works:water-intake');
      ki.cyl(0, -6, 0, 3.2, 10, conc, 16); ki.slab(0, 4, 0, 5, 3, 5, brick); ki.slab(0, 7, 0, 5.6, 0.4, 5.6, roof);
      ki.g.position.set(ix, Math.max(0, o.ground(ix, iz)), iz); works.add(ki.g);
    }
  }
  for (const site of plan.sewer.plants) {
    // wastewater treatment: headworks, primary clarifiers, aeration basins, secondary clarifiers, digesters, the sludge house, the office
    // (a smaller town's works is the same plant at a smaller scale)
    const k = new Kit('works:wastewater-treatment'), W = 160, D = 120;
    building(k, -62, -40, 20, 14, 7, brick);
    clarifier(k, -50, 2, 13, settling); clarifier(k, -50, 34, 13, settling);
    basin(k, -2, -18, 52, 26, aeration); basin(k, -2, 16, 52, 26, aeration);
    clarifier(k, 46, -24, 15, clean); clarifier(k, 46, 16, 15, clean);
    for (const [x, z] of [[62, 46], [36, 48]] as [number, number][]) { k.cyl(x, 0, z, 9, 11, tank, 28); k.dome(x, 11, z, 9, 2.6, galv); }
    building(k, 8, 48, 22, 14, 8, clad); building(k, -58, 50, 22, 12, 6, brick);
    fence(k, W, D);
    place(k, site.x, site.z, site.rot, W, D, site.size);
  }
  for (const t of plan.water.towers) {
    // a municipal elevated tank: fluted column, flared base, spheroid bowl
    const k = new Kit('works:water-tower'), H = 34;
    k.cyl(0, 0, 0, 4, 1, conc, 16); k.cyl(0, 1, 0, 2.2, H - 6, tank, 16, 1.6); k.cyl(0, H - 5, 0, 1.6, 4, tank, 16, 5);
    const bowl = k.sphere(0, H + 3.5, 0, 9, tank, 22); bowl.scale.set(1, 0.62, 1);
    k.cyl(0, H + 8.5, 0, 0.6, 1.4, galv, 8);
    k.g.position.set(t.x, o.ground(t.x, t.z), t.z); works.add(k.g);
  }
  for (const l of plan.sewer.lifts) {
    const k = new Kit('works:lift-station');
    k.slab(0, 0, 0, 4.4, 3, 3.6, brick); k.slab(0, 3, 0, 4.8, 0.3, 4, roof); k.slab(3.2, 0, 0.6, 0.8, 1.6, 1.2, galv); k.cyl(-3, 0, 0, 1, 0.3, conc, 12);
    k.g.position.set(l.x, o.ground(l.x, l.z), l.z); works.add(k.g);
  }
  for (const of of plan.sewer.outfalls) {
    const k = new Kit('works:outfall');
    k.slab(0, -1.5, 0, 0.8, 3.2, 5, conc); k.cylX(0.45, 0, 0, 0.7, 0.2, mat(0x0d0d0d, 1), 14);
    k.g.position.set(of.x, o.ground(of.x, of.z), of.z); k.g.rotation.y = -of.rot; works.add(k.g);
  }
  // ── wind turbines: rotors turn ──
  const rotors: THREE.Object3D[] = [];
  for (const t of plan.power.turbines) {
    const g = new THREE.Group(); g.name = 'wind-turbine';
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.3, 82, 16), white); tw.position.y = 41; tw.castShadow = true; g.add(tw);
    const nac = new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 9), white); nac.position.set(0, 83, -1.5); nac.castShadow = true; g.add(nac);
    const rotor = new THREE.Group(); rotor.position.set(0, 83, 3.4); g.add(rotor);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 8), white); hub.scale.set(1, 1, 1.4); rotor.add(hub);
    for (let b = 0; b < 3; b++) {
      const shape = new THREE.Shape(); shape.moveTo(-0.9, 0); shape.lineTo(0.9, 0); shape.lineTo(0.35, 40); shape.lineTo(-0.15, 40); shape.closePath();
      const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false }); bg.translate(0, 1.2, -0.12);
      const bl = new THREE.Mesh(bg, white); bl.rotation.z = b * Math.PI * 2 / 3; bl.castShadow = true; rotor.add(bl);
    }
    rotor.rotation.z = t.x * 0.37;
    rotors.push(rotor);
    g.position.set(t.x, o.ground(t.x, t.z), t.z); g.rotation.y = t.rot;
    turbines.add(g);
  }
  // the culler indexes by world bounds when the layer is added: the turbines are placed by their groups, so their world matrices must be current now
  turbines.updateMatrixWorld(true); works.updateMatrixWorld(true);
  turbines.traverse((m) => { m.userData.maxDist = 6000; });
  return { street, works, turbines, update: (dt: number) => { for (const r of rotors) r.rotation.z += dt * 1.5; } };
}
