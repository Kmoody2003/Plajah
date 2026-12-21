/**
 * teaserDew.ts — morning dew on the game's own roadside grass, for the teaser's opening macro. The drops sit on the
 * real blades around a point: the grass field's instances near it are read back (instance matrix × blade vertices)
 * and a bead is put on the upper half of each chosen blade, along its face normal. Imported into the running region
 * page by the teaser capture; nothing in the game calls it.
 */
import * as THREE from 'three';

export interface DewOpts { radius?: number; max?: number; seed?: number; minR?: number; maxR?: number }

/** the grass meshes: instanced blade clusters (the strand grass carries an aBlade attribute) */
function grassMeshes(scene: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh && m.count > 0 && (m.geometry.getAttribute('aBlade') || /grass/i.test(m.name) || /grass/i.test(m.parent?.name ?? ''))) out.push(m);
  });
  return out;
}

/** dew beads on the real blades within `radius` m of `at`; returns the bead mesh (added to the scene) and how many it holds */
export function dewAround(scene: THREE.Scene, at: THREE.Vector3, o: DewOpts = {}): { mesh: THREE.InstancedMesh; count: number; sources: number } {
  const radius = o.radius ?? 1.2, max = o.max ?? 160, minR = o.minR ?? 0.0012, maxR = o.maxR ?? 0.0032;
  let seed = o.seed ?? 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const beads: { p: THREE.Vector3; r: number }[] = [];
  const meshes = grassMeshes(scene);
  const im = new THREE.Matrix4(), wm = new THREE.Matrix4(), nm = new THREE.Matrix3(), root = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (const m of meshes) {
    m.updateMatrixWorld(true);
    const pos = m.geometry.getAttribute('position'), nor = m.geometry.getAttribute('normal'), uv = m.geometry.getAttribute('uv');
    if (!pos || !nor || !uv) continue;
    // the blade vertices a bead may sit on: the upper half of a blade, not its very tip
    const cand: number[] = [];
    for (let i = 0; i < pos.count; i++) { const t = uv.getY(i); if (t > 0.42 && t < 0.86) cand.push(i); }
    if (!cand.length) continue;
    for (let k = 0; k < m.count && beads.length < max; k++) {
      m.getMatrixAt(k, im);
      wm.multiplyMatrices(m.matrixWorld, im);
      root.setFromMatrixPosition(wm);
      if (root.distanceToSquared(at) > radius * radius) continue;
      nm.getNormalMatrix(wm);
      const per = 1 + Math.floor(rnd() * 3);
      for (let j = 0; j < per && beads.length < max; j++) {
        const i = cand[Math.floor(rnd() * cand.length)];
        const r = minR + (maxR - minR) * rnd() ** 1.6;
        v.fromBufferAttribute(pos, i).applyMatrix4(wm);
        n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        if (rnd() < 0.5) n.negate();                                   // either face of the blade
        beads.push({ p: v.clone().addScaledVector(n, r * 0.7), r });
      }
    }
  }
  const geo = new THREE.SphereGeometry(1, 20, 14);
  geo.scale(1, 0.86, 1);                                               // a bead sags a little on its blade
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transmission: 1, thickness: 0.004, ior: 1.33, transparent: true, specularIntensity: 1, envMapIntensity: 1.4 });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, beads.length));
  mesh.name = 'teaser-dew';
  mesh.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  beads.forEach((b, i) => mesh.setMatrixAt(i, m4.makeScale(b.r, b.r, b.r).setPosition(b.p)));
  mesh.count = beads.length;
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return { mesh, count: beads.length, sources: meshes.length };
}
