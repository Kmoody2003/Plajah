import * as THREE from 'three';
import { DetailBatch } from './detailBatch';

interface HarborDetailPlan { quays: { pts: number[][] }[] }

/** Quay hardware along the plan's quay walls: D-fenders and ladders every 12 m. */
export function harborDetail(plan: HarborDetailPlan, ground: (x: number, z: number) => number): THREE.Group {
  const kit = new DetailBatch('Ironport harbor hardware');
  const dark = 0x303a40, zinc = 0x9da6aa, rust = 0x795b42;
  const frame = (x: number, y: number, z: number, heading: number): void => kit.frame(new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(-heading)));
  for (const quay of plan.quays) {
    let carry = 0;
    for (let i = 1; i < quay.pts.length; i++) {
      const a = quay.pts[i - 1], b = quay.pts[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 0.001) continue;
      const ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length;
      for (let t = carry; t < length; t += 12) {
        const x = a[0] + ux * t, z = a[1] + uz * t;
        const y = Math.max(ground(x, z), 1.6) + 0.5;
        frame(x, y, z, Math.atan2(uz, ux));
        // Rubber D-fender on each face: shoreline contour winding need not be known.
        for (const side of [-1, 1]) {
          kit.box(0, -1.25, side * 0.22, 0.55, 1.8, 0.45, 0x202624);
          kit.box(0, -0.5, side * 0.48, 0.75, 0.14, 0.08, dark, 1);
          for (const dx of [-0.22, 0.22]) kit.box(dx, -0.5, side * 0.54, 0.05, 0.07, 0.04, zinc, 1);
        }
        // Quay ladder drops below water level, handgrips continue above coping.
        for (const sx of [-0.3, 0.3]) kit.beam([sx, -y - 1, 0], [sx, 0.85, 0], 0.055, rust);
        for (let step = -y - 0.8; step < 0.3; step += 0.3) kit.beam([-0.3, step, 0], [0.3, step, 0], 0.04, zinc);
      }
      carry = ((carry - length) % 12 + 12) % 12;
    }
  }
  // sheds, tanks, cranes, rail track and bollards are library pieces now (region.ts buildHarbor): this adds only the quay hardware they don't carry
  return kit.build();
}
