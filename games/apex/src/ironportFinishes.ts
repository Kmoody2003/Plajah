import type * as THREE from 'three';
import { getTriplet } from '../../../playkit/parts/photorealArchMaterials';

export function finishMaps(file: string, size: number) {
  const tr = getTriplet('tex-shared-' + file, '/games/apex/tex/bld/', size, size >= 2048 ? 4 : size >= 1024 ? 2 : 1);
  return { map: tr.base, normalMap: tr.nrm, roughnessMap: tr.rgh };
}

// Non-indexed triangles share one projection per face, including bevels.
export function tileFinish(g: THREE.BufferGeometry, metres: number) {
  const { position: p, normal: n, uv } = g.attributes;
  for (let i = 0; i < p.count; i += 3) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    const top = y >= x && y >= z;
    for (let j = i; j < i + 3; j++) {
      const u = !top && x > z ? -p.getZ(j) : p.getX(j);
      uv.setXY(j, u / metres, (top ? -p.getZ(j) : p.getY(j)) / metres);
    }
  }
}
