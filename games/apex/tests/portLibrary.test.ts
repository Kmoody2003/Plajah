import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// the library's materials load textures and paint canvases: a small DOM stand-in lets the pieces build under node
{
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => k === 'getImageData' || k === 'createImageData' ? (w = 1, h = 1) => ({ data: new Uint8ClampedArray(4 * Math.max(1, w) * Math.max(1, h)), width: w, height: h })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => undefined })
      : k === 'measureText' ? () => ({ width: 10 }) : () => undefined,
    set: () => true,
  });
  const el = (): Record<string, unknown> => ({ style: {}, width: 1, height: 1, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined, getContext: () => ctx });
  (globalThis as Record<string, unknown>).document ??= { createElement: el, createElementNS: (_ns: string, _n: string) => el() };
}
const port = await import('../src/library/port');
const industrial = await import('../src/library/industrial');

const bounds = (g: THREE.Object3D): THREE.Box3 => { g.updateMatrixWorld(true); return new THREE.Box3().setFromObject(g); };
const instances = (g: THREE.Object3D): number => { let n = 0; g.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) n += (o as THREE.InstancedMesh).count; }); return n; };

test('the hull is wall-sided amidships, narrows to the stem and keeps a transom aft', () => {
  const h: import('../src/library/port').HullLines = { len: 200, beam: 32, draft: 10, freeboard: 9, bow: 0.74, stern: 0.8, blunt: 0.1 };
  assert.equal(port.hullHalfWidth(h, 0.5, 1), 16);
  assert.ok(port.hullHalfWidth(h, 1, 1) < 0.01, 'closes at the stem');
  assert.ok(port.hullHalfWidth(h, 0, 1) > 16 * 0.75, 'transom at deck');
  assert.ok(port.hullHalfWidth(h, 0.9, 0.2) < port.hullHalfWidth(h, 0.9, 1), 'the bow flares toward the deck');
});

test('a container ship floats on its waterline, is as long and wide as asked and carries containers', () => {
  const g = port.cargoShip(3, 210, 30, 'container');
  const b = bounds(g);
  assert.ok(b.min.y < -5 && b.max.y > 20, `keel ${b.min.y.toFixed(1)}, house ${b.max.y.toFixed(1)}`);
  assert.ok(Math.abs(b.max.z - b.min.z - 210) < 8, `length ${(b.max.z - b.min.z).toFixed(1)}`);
  assert.ok(b.max.x - b.min.x < 30 + 4, `beam ${(b.max.x - b.min.x).toFixed(1)}`);
  assert.ok(instances(g) > 150, `containers ${instances(g)}`);
  assert.equal(g.name, 'lib:cargo-ship-container');
  const bulk = port.cargoShip(4, 185, 28, 'bulk');
  assert.equal(instances(bulk), 0, 'a bulker has holds, not boxes');
});

test('tug, barge and yard machines are their sheet sizes and stand on y = 0 (vessels float)', () => {
  const tug = bounds(port.tugboat(1));
  assert.ok(tug.max.z - tug.min.z > 27 && tug.max.z - tug.min.z < 31, 'tug ~28 m');
  assert.ok(tug.min.y < -3 && tug.min.y > -4, 'tug draft');
  const barge = bounds(port.cargoBarge(1, 62, 14));
  assert.ok(Math.abs(barge.max.z - barge.min.z - 62) < 1.5 && barge.min.y < -2, 'barge 62 m, afloat');
  const rtg = bounds(port.rtgCrane(1, 23.5));
  assert.ok(rtg.max.x - rtg.min.x > 23.5 && rtg.max.y > 18 && Math.abs(rtg.min.y) < 0.05, 'rtg spans its rows, 18 m lift, on the ground');
  const rs = bounds(port.reachStacker(1));
  assert.ok(rs.max.y > 8 && rs.max.z > 6 && Math.abs(rs.min.y) < 0.05, 'reach stacker boom up and forward');
  const sc = bounds(port.straddleCarrier(1));
  assert.ok(sc.max.y > 14 && sc.max.x - sc.min.x > 4.8, 'straddle carrier clears a container');
  assert.ok(bounds(port.floodMast(30)).max.y > 30, 'flood mast height');
  assert.ok(Math.abs(bounds(port.mooringBollard()).max.y - 0.92) < 0.05, 'bollard ~0.9 m');
  const pier = bounds(port.concretePier(200, 30));
  assert.ok(Math.abs(pier.max.y - 0.92) < 0.05 && pier.min.y < -13 && Math.abs(pier.max.z - pier.min.z - 200) < 2, 'pier deck at 0 (bollards on top), piles down');
});

test('fuseInstances folds the yard\'s container blocks into one instanced draw per cell, keeping every box where it was', () => {
  const root = new THREE.Group();
  const places: [number, number][] = [[0, 0], [150, 0], [0, 40], [700, 0]];
  for (const [x, z] of places) { const b = industrial.containerBlock(x + z + 1, 4, 6, 3); b.position.set(x, 2, z); b.rotation.y = 0.4; root.add(b); }
  const before = instances(root), sample = new THREE.Vector3();
  const first = root.children[1].children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
  root.updateMatrixWorld(true);
  const m = new THREE.Matrix4(); first.getMatrixAt(0, m); sample.setFromMatrixPosition(m.premultiply(first.matrixWorld));
  const fused = port.fuseInstances(root, 500);
  assert.equal(fused, 2, 'three blocks in the first cell become one; the block 700 m off stays');
  assert.equal(instances(root), before, 'no container lost');
  const all: THREE.Vector3[] = [];
  root.traverse((o) => { const im = o as THREE.InstancedMesh; if (!im.isInstancedMesh) return; for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); all.push(new THREE.Vector3().setFromMatrixPosition(m.premultiply(im.matrixWorld))); } });
  assert.ok(all.some((p) => p.distanceTo(sample) < 1e-3), 'a box keeps its world position');
});

test('street equipment is separate from public bridge protection', async () => {
  (globalThis as Record<string, unknown>).location ??= { search: '?scans=0&barrierproof=0' };
  const {buildIndustrialCircuit} = await import('../src/industrialCircuit');
  const path = Array.from({length: 96}, (_, i) => ({x: 120*Math.cos(i*Math.PI/48), z: 120*Math.sin(i*Math.PI/48)}));
  const c = buildIndustrialCircuit({path,ground:()=>0,ys:path.map(p=>Math.max(0,p.x/10))});
  assert.equal(c.event.visible,false);
  assert.ok(c.event.children.length >= 24);
  assert.equal(c.publicRails.visible,true);
  assert.ok(c.publicRails.children.length);
  assert.equal(c.railMask[0],3);
  assert.equal(c.railMask[48],0);
});

test('Ironworks sidings stop at blocked parcels and carry solid wagons', async () => {
  const { buildIronworksDistrict } = await import('../src/ironworksDistrict');
  const district = buildIronworksDistrict({
    route: [[-400,-400],[400,-400],[400,400],[-400,400]], sectors: {},
    ground: () => 5, water: () => false, blocked: (_, z) => Math.abs(z) > 95,
    rail: {x:0,z:0,dx:0,dz:1}
  });
  assert.equal(district.counts.track, 36);
  assert.ok(district.counts.rollingStock >= 6);
  assert.equal(district.solids.length, district.counts.rollingStock);
  assert.ok(district.solids.every(b => Math.abs(b.z) + b.hd <= 95));
});
