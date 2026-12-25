import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { foldOpponent, type WheelNodes } from '../src/carFold';
import { createDamage, type CarKit } from '../src/carKit';
import { wheel, type CarRig } from '../src/car';

const mats = () => Object.fromEntries(['paint', 'trim', 'lining', 'glass'].map((n) => [n, Object.assign(new THREE.MeshPhysicalMaterial({ transparent: n === 'glass' }), { name: `x-${n}` })])) as Record<string, THREE.Material>;
/** a car as scancar.ts builds it: a body LOD, hinged panels with their own LODs (geometry relative to the hinge), a door card, four wheels */
function rig() {
  const car = new THREE.Group(), M = mats(), body: THREE.Mesh[] = [];
  const level = (seg: number, w: number, h: number, l: number, at: THREE.Vector3): THREE.Group => {
    const g = new THREE.Group();
    for (const k of ['paint', 'trim', 'glass']) {
      const geo = new THREE.BoxGeometry(w, h, l, seg, seg, seg).translate(at.x, at.y + (k === 'glass' ? h : 0), at.z), m = new THREE.Mesh(geo, M[k]);
      m.castShadow = k !== 'glass'; g.add(m); if (k !== 'glass') body.push(m);
      if (k !== 'glass') { const ln = new THREE.Mesh(geo, M.lining); ln.userData.lining = ln.userData.cabinLiner = true; g.add(ln); }
    }
    return g;
  };
  const lod = (name: string, w: number, h: number, l: number, at: THREE.Vector3): THREE.LOD => { const o = new THREE.LOD(); o.name = `x-${name}`; o.addLevel(level(6, w, h, l, at), 0); o.addLevel(level(2, w, h, l, at), 40); return o; };
  car.add(lod('body', 1.8, 0.6, 4.4, new THREE.Vector3(0, 0.6, 0)));
  for (const [name, x, z] of [['doorL', 0.92, 0.5], ['doorR', -0.92, 0.5], ['hood', 0, 1.2], ['trunk', 0, -1.6]] as const) {
    const pv = new THREE.Group(); pv.name = `pivot-${name}`; pv.position.set(x, 0.8, z);
    pv.add(lod(name, 0.1, 0.5, 1, new THREE.Vector3(0, 0, -0.5)));
    if (name.startsWith('door')) pv.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.8), new THREE.MeshStandardMaterial({ color: 0x222222 })));
    car.add(pv);
  }
  const wheels: WheelNodes[] = [];
  for (const [f, l, x, z] of [[true, true, 0.8, 1.4], [true, false, -0.8, 1.4], [false, true, 0.8, -1.4], [false, false, -0.8, -1.4]] as const) {
    const w = wheel(f, l, 'forged-dark', false); w.root.position.set(x, 0.35, z); w.root.scale.setScalar(0.97); car.add(w.root); wheels.push(w);
  }
  car.updateMatrixWorld(true);
  car.userData.kit = { bodyMeshes: body, damage: createDamage(car, body, { halfW: 1, halfL: 2.2, height: 1 }) } as unknown as CarKit;
  // panels as the rig drives them (scancar.ts update)
  const P: Record<string, { pv: THREE.Object3D; axis: THREE.Vector3; t: number; target: number }> = {};
  for (const n of ['doorL', 'doorR', 'hood', 'trunk']) P[n] = { pv: car.children.find((c) => c.name === `pivot-${n}`)!, axis: new THREE.Vector3(n.startsWith('door') ? 0 : 1, n.startsWith('door') ? 1 : 0, 0), t: 0, target: 0 };
  const rigOut: CarRig = {
    group: car, wheelNodes: wheels as CarRig['wheelNodes'],
    panels: { names: Object.keys(P), set: (k, v) => { P[k].target = v; }, toggle: (k) => { P[k].target = P[k].target > 0.5 ? 0 : 1; } },
    update: (_s, _st, dt) => { for (const p of Object.values(P)) { p.t += (p.target - p.t) * Math.min(1, dt * 5); p.pv.quaternion.setFromAxisAngle(p.axis, 1.1 * p.t); } },
  };
  return { car, M, wheels, rig: rigOut, run: (sec: number) => { for (let i = 0; i < sec * 60; i++) rigOut.update(0, 0, 1 / 60); } };
}
const draws = (o: THREE.Object3D): number => { let n = 0; o.traverseVisible((x) => { if ((x as THREE.Mesh).isMesh && !((x as THREE.Mesh).material as THREE.MeshBasicMaterial).isMeshBasicMaterial) n++; }); return n; };   // (basic: drilled holes, only without a DOM)
/** every visible triangle in car space with its winding, tagged by `tag`, at one LOD level */
function triangles(car: THREE.Object3D, level: number, tag: (m: THREE.Mesh, v: number) => string): string[] {
  car.updateMatrixWorld(true);
  const out: string[] = [], p = new THREE.Vector3();
  const walk = (o: THREE.Object3D): void => {
    if ((o as THREE.LOD).isLOD) { walk((o as THREE.LOD).levels[level].object); return; }
    const m = o as THREE.Mesh;
    if (m.isMesh && m.visible) {
      const g = m.geometry, pos = g.getAttribute('position'), n = g.index ? g.index.count : pos.count;
      for (let i = 0; i < n; i += 3) {
        const c = [0, 1, 2].map((k) => { const v = g.index ? g.index.getX(i + k) : i + k; p.fromBufferAttribute(pos, v).applyMatrix4(m.matrixWorld); return `${p.toArray().map((q) => (Math.round(q * 2000) || 0)).join()}`; });
        const s = [0, 1, 2].map((k) => [c[k], c[(k + 1) % 3], c[(k + 2) % 3]].join(' ')).sort()[0];
        out.push(`${tag(m, g.index ? g.index.getX(i) : i)} ${s}`);
      }
    }
    for (const c of o.children) walk(c);
  };
  walk(car);
  return out.sort();
}
const byName = (m: THREE.Mesh): string => (m.material as THREE.Material).name.startsWith('x-') ? (m.material as THREE.Material).name : 'other';
const finish = (m: THREE.Mesh, v: number): string => {
  const g = m.geometry, s = g.getAttribute('surf'), c = g.getAttribute('color'), q = m.material as THREE.MeshPhysicalMaterial;
  return (s ? [c.getX(v), c.getY(v), c.getZ(v), s.getX(v), s.getY(v), s.getZ(v), s.getW(v)] : [...q.color.toArray(), q.roughness, q.metalness, q.clearcoat, q.clearcoatRoughness]).map((x) => (x ?? 0).toFixed(3)).join();
};

test('the same triangles, facing the same way, with the same materials, in far fewer draws', () => {
  const r = rig(), before = [0, 1].map((l) => triangles(r.car, l, byName)), wheels = r.wheels.map((w) => triangles(w.steer, 0, finish)), n = draws(r.car);
  foldOpponent(r.rig, () => new THREE.MeshPhysicalMaterial());
  for (const l of [0, 1]) assert.deepEqual(triangles(r.car, l, byName), before[l], `level ${l}`);
  r.wheels.forEach((w, i) => assert.deepEqual(triangles(w.steer, 0, finish), wheels[i], `wheel ${i}: every part keeps its colour and finish`));
  const now = draws(r.car);
  assert.ok(now <= 26 && now < n / 3, `${n} -> ${now}`);
});

test('wheels still spin and steer, and only the disc keeps the heat glow', () => {
  const r = rig(); foldOpponent(r.rig, () => new THREE.MeshPhysicalMaterial());
  for (const w of r.wheels) {
    const metal = (o: THREE.Object3D) => o.children.filter((c) => c.name === 'wheel-metal').length;
    assert.equal(metal(w.spin), 1); assert.equal(metal(w.steer), 1);
    assert.equal(w.spin.children.filter((c) => (c as THREE.Mesh).material === w.discMat).length, 1);
  }
});

test('doors, hood and trunk open and close as before, and the car is one shell again once shut', () => {
  const r = rig(), plain = rig(); foldOpponent(r.rig, () => new THREE.MeshPhysicalMaterial());
  const shut = draws(r.car), same = (when: string): void => { for (const l of [0, 1]) assert.deepEqual(triangles(r.car, l, byName), triangles(plain.car, l, byName), `${when}, level ${l}`); };
  for (const k of ['doorL', 'doorR', 'hood', 'trunk']) {
    for (const c of [r, plain]) c.rig.panels!.set(k, 1);
    assert.ok(draws(r.car) > shut, `${k}: the real panels are back before the first moving frame`); same(`${k} told to open`);
    for (const c of [r, plain]) c.run(0.2); same(`${k} opening`);
    for (const c of [r, plain]) c.run(2); same(`${k} open`);
    for (const c of [r, plain]) c.rig.panels!.set(k, 0);
    for (const c of [r, plain]) c.run(0.2); same(`${k} closing`); assert.ok(draws(r.car) > shut);
    r.run(4); assert.equal(draws(r.car), shut, `${k} shut: joined again`);
    plain.run(60); r.run(60);
  }
  r.rig.panels!.toggle('hood'); r.run(2); assert.ok(draws(r.car) > shut); r.rig.panels!.toggle('hood'); r.run(4); assert.equal(draws(r.car), shut, 'toggle too');
  r.rig.panels!.set('doorL', 1); r.rig.panels!.set('trunk', 1); r.run(2); r.rig.panels!.set('trunk', 0); r.run(4); assert.ok(draws(r.car) > shut, 'one still open keeps the real panels');
});

test('a crash dents the car exactly as it dents the full build, joined or with a door open, and repair undoes it', () => {
  const a = rig(), b = rig(); foldOpponent(b.rig, () => new THREE.MeshPhysicalMaterial());
  const clean = triangles(b.car, 0, byName), hit = (c: typeof a, x: number, z: number): void => { (c.car.userData.kit as CarKit).damage.hit(x, z, 14); c.run(1 / 60); };
  const same = (when: string): void => assert.deepEqual(triangles(b.car, 0, byName), triangles(a.car, 0, byName), when);
  hit(a, 1, 0); hit(b, 1, 0); same('joined'); assert.notDeepEqual(triangles(b.car, 0, byName), clean, 'it dents');
  for (const c of [a, b]) { c.rig.panels!.set('doorL', 1); c.run(2); hit(c, 0, 1); }
  same('door open');
  for (const c of [a, b]) { c.rig.panels!.set('doorL', 0); c.run(60); }
  same('shut again');
  for (const c of [a, b]) (c.car.userData.kit as CarKit).damage.repair();
  b.run(1 / 60);
  assert.deepEqual(triangles(b.car, 0, byName), clean, 'repaired');
});

test('the simulation crush, which writes the panels directly, shows on the joined car', () => {
  const a = rig(), b = rig(); foldOpponent(b.rig, () => new THREE.MeshPhysicalMaterial());
  const clean = triangles(b.car, 0, byName);
  for (const c of [a, b]) for (const m of (c.car.userData.kit as CarKit).bodyMeshes) {
    const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * 0.9);
    p.needsUpdate = true;
  }
  a.run(1 / 60); b.run(1 / 60);
  assert.deepEqual(triangles(b.car, 0, byName), triangles(a.car, 0, byName)); assert.notDeepEqual(triangles(b.car, 0, byName), clean);
});

test('in-car views hide the linings and the x-ray keeps the real panels, joined or not', () => {
  const r = rig(), fold = foldOpponent(r.rig, () => new THREE.MeshPhysicalMaterial())!;
  const lin = (): number => { let n = 0; r.car.traverseVisible((o) => { if (o.userData.cabinLiner) n++; }); return n; };
  assert.ok(lin() > 0); fold.setInside(true); assert.equal(lin(), 0);
  r.rig.panels!.set('doorL', 1); assert.equal(lin(), 0, 'door open, still inside'); fold.setInside(false); assert.ok(lin() > 0);
  r.rig.panels!.set('doorL', 0); r.run(4); const n = draws(r.car); fold.hold(true); r.run(1); assert.ok(draws(r.car) > n); fold.hold(false); r.run(1); assert.equal(draws(r.car), n);
});

test('every LOD a replay swaps is still there, and folding twice changes nothing', () => {
  const r = rig(); foldOpponent(r.rig, () => new THREE.MeshPhysicalMaterial());
  const lods: THREE.LOD[] = [], n = draws(r.car); r.car.traverse((o) => { if ((o as THREE.LOD).isLOD) lods.push(o as THREE.LOD); });
  assert.equal(lods.length, 5);
  // ShotDetail: every LOD's best level out for the full build, then back
  const full = rig(), theirs: THREE.LOD[] = []; full.car.traverse((o) => { if ((o as THREE.LOD).isLOD) theirs.push(o as THREE.LOD); });
  const before = triangles(r.car, 0, byName), base = lods.map((l) => l.levels[0].object);
  lods.forEach((l, i) => { l.remove(base[i]); l.levels[0].object = theirs[i].levels[0].object; l.add(l.levels[0].object); });
  const shell = (x: string): boolean => !x.startsWith('other');
  assert.deepEqual(triangles(r.car, 0, byName).filter(shell), before.filter(shell), 'the full build, whole');
  lods.forEach((l, i) => { l.remove(l.levels[0].object); l.levels[0].object = base[i]; l.add(base[i]); });
  assert.equal(foldOpponent(r.rig, null), null); assert.equal(draws(r.car), n); assert.deepEqual(triangles(r.car, 0, byName), before);
});
