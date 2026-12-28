import * as THREE from 'three/webgpu';

// Bake static sky visibility and a warm diffuse ground return into the merged
// buildings. No extra render pass, shadow map, or per-frame ray queries.
// Only the town's world-space batches qualify. Props and animated parts move.
export function bakeArchitectureLight(groups: THREE.Group[], surfaces: THREE.Material[]) { for (const _ of bakeSteps(groups, surfaces)); }
/** the same bake a piece at a time, `rest` awaited once 12 ms are spent: the whole town at once held the opening for 1.2 s */
export async function bakeArchitectureLightPaced(groups: THREE.Group[], surfaces: THREE.Material[], rest: () => Promise<void>): Promise<void> {
  let from = performance.now(); for (const _ of bakeSteps(groups, surfaces)) if (performance.now() - from > 12) { await rest(); from = performance.now(); }
}
function* bakeSteps(groups: THREE.Group[], surfaces: THREE.Material[]): Generator<void, void> {
  const allowed = new Set(surfaces);
  const meshes: THREE.Mesh[] = [];
  const bounds = new THREE.Box3();
  for (const group of groups) for (const o of group.children) {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m instanceof THREE.InstancedMesh || Array.isArray(m.material)
      || !allowed.has(m.material) || m.geometry.hasAttribute('color')) continue;
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    bounds.union(g.boundingBox!);
    meshes.push(m); yield;
  }
  if (!meshes.length) return;
  const scale = 2, x0 = bounds.min.x - 4, z0 = bounds.min.z - 4;
  const width = Math.ceil((bounds.max.x - x0 + 4) * scale);
  const depth = Math.ceil((bounds.max.z - z0 + 4) * scale);
  if (!(width * depth < 4000000)) return;
  const top = new Float32Array(width * depth).fill(-Infinity);
  for (const {geometry: g} of meshes) {
    const p = g.attributes.position, idx = g.index;
    for (let i = 0, n = idx?.count ?? p.count; i < n; i += 3) {
      if (i % 6000 === 5997) yield;
      const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i+1) : i+1, c = idx ? idx.getX(i+2) : i+2;
      const x = (p.getX(a)-x0)*scale, z = (p.getZ(a)-z0)*scale;
      const u = (p.getX(b)-p.getX(a))*scale, v = (p.getZ(b)-p.getZ(a))*scale;
      const s = (p.getX(c)-p.getX(a))*scale, t = (p.getZ(c)-p.getZ(a))*scale;
      const det = u*t-v*s;
      if (Math.abs(det) < .08) continue;
      const right = x+Math.max(0,u,s), end = z+Math.max(0,v,t);
      for (let j = Math.ceil(z+Math.min(0,v,t)); j <= end; j++) {
        for (let k = Math.ceil(x+Math.min(0,u,s)); k <= right; k++) {
          const f = ((k-x)*t-(j-z)*s)/det, h = ((j-z)*u-(k-x)*v)/det;
          if (f < 0 || h < 0 || f+h > 1) continue;
          const offset = j*width+k;
          top[offset] = Math.max(top[offset], p.getY(a)*(1-f-h)+p.getY(b)*f+p.getY(c)*h);
        }
      }
    }
  }
  for (const {geometry: g, material} of meshes) {
    const p = g.attributes.position, n = g.attributes.normal;
    // WebGPU supports unorm8x4, not three packed bytes per vertex.
    const rgb = new Uint8Array(p.count * 4).fill(255);
    for (let i = 0; i < p.count; i++) {
      if (i % 4000 === 3999) yield;
      const x = (p.getX(i)-x0)*scale, z = (p.getZ(i)-z0)*scale;
      const nx = n.getX(i), nz = n.getZ(i), ny = n.getY(i);
      let cover = 0;
      for (let r = 1; r <= 4; r *= 2) {
        const ix = x + nx*r, iz = z + nz*r;
        for (let d = -1; d <= 1; d++) {
          const k = Math.round(ix - nz*d*r*.65) + width*Math.round(iz + nx*d*r*.65);
          cover += Math.min(1, Math.max(0, (top[k]-p.getY(i)-.12)/(r*.55)));
        }
      }
      const ground = (1-ny)*.5, occlusion = cover/9;
      const sky = 1 - .46*occlusion - .19*ground;
      const bounce = ground * (.06 + .14*occlusion);
      rgb[i*4] = Math.min(255, Math.round(255*(sky+bounce)));
      rgb[i*4+1] = Math.round(255*(sky+bounce*.73));
      rgb[i*4+2] = Math.round(255*(sky+bounce*.51));
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 4, true));
    (material as THREE.Material).vertexColors = true;
  }
}
