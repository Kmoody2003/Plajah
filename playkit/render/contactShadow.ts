// Screen-space contact shadows (the short sun-ray march UE calls "contact shadows").
//
// The sun's shadow map can't resolve the last few decimetres: the gap under a car's sills, a kerb's lip, the foot of a wall or a bollard.
// For each pixel this walks a short ray toward the sun through the depth buffer. If a nearer surface crosses the ray within `thickness`, the
// pixel is in contact shadow. The result multiplies the lit colour; TRAA resolves the per-pixel jitter.
//
//   const k = contactShadow(depthTex, camera, sunDirWorld, { length: 0.9 });
//   lit = lit.mul(k);
//
// sunDirWorld points TOWARD the sun (unit length; the caller keeps it current). The term fades out with distance, where the shadow map holds.

import * as THREE from 'three/webgpu';
import { Fn, Loop, If, float, vec2, uniform, uv, fract, dot, screenCoordinate, smoothstep, max, clamp, getViewPosition, getScreenPosition } from 'three/tsl';

export interface ContactShadowOptions {
  /** ray length in metres at 30 m from the camera (scaled 0.4x near to 1.5x far) */
  length?: number;
  /** march steps (default 12) */
  steps?: number;
  /** how thick a surface is assumed to be, in metres: hits deeper behind the ray than this are skipped, so thin poles don't throw long shadows */
  thickness?: number;
  /** how dark a full contact gets (0..1, default 0.55): the shadow map already darkens the sun term, this is the residual */
  strength?: number;
  /** fade out between these view distances (metres, default 45 to 110) */
  fadeNear?: number;
  fadeFar?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function contactShadow(depthTex: any, camera: THREE.Camera, sunDirWorld: THREE.Vector3, o: ContactShadowOptions = {}): any {
  const steps = o.steps ?? 12;
  const uProj = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.projectionMatrix);
  const uProjInv = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.projectionMatrixInverse);
  const dirV = new THREE.Vector3();
  const uDir = uniform(new THREE.Vector3()).onRenderUpdate(() => dirV.copy(sunDirWorld).transformDirection(camera.matrixWorldInverse));
  const uLen = uniform(o.length ?? 0.9), uThick = uniform(o.thickness ?? 0.35), uStrength = uniform(o.strength ?? 0.55);
  const fadeNear = float(o.fadeNear ?? 45), fadeFar = float(o.fadeFar ?? 110);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const node = Fn((): any => {
    const st = uv();
    const d = depthTex.sample(st).r;
    const lit = float(1).toVar();
    If(d.lessThan(0.9999), () => {
      const p = getViewPosition(st, d, uProjInv).toVar();
      const dist = p.z.negate();
      const len = uLen.mul(clamp(dist.div(30), 0.4, 1.5));
      // interleaved gradient noise: a different start offset per pixel, so 12 steps read as a smooth edge once TRAA averages them
      const jit = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
      const occ = float(0).toVar();
      Loop(steps, ({ i }) => {
        const t = float(i).add(jit).add(0.5).div(steps);
        const q = p.add(uDir.mul(len.mul(t)));
        const s = getScreenPosition(q, uProj);
        const inside = s.x.greaterThan(0).and(s.x.lessThan(1)).and(s.y.greaterThan(0)).and(s.y.lessThan(1));
        const sp = getViewPosition(s, depthTex.sample(s).r, uProjInv);
        const delta = sp.z.sub(q.z);                   // > 0: the scene surface there is nearer the camera than the ray point
        If(inside.and(delta.greaterThan(len.mul(0.02).add(0.01))).and(delta.lessThan(uThick)), () => {
          occ.assign(max(occ, float(1).sub(t.mul(0.5))));   // nearer hits are darker: a soft falloff away from the contact
        });
      });
      const fade = float(1).sub(smoothstep(fadeNear, fadeFar, dist));
      lit.assign(float(1).sub(occ.mul(uStrength).mul(fade)));
    });
    return lit;
  })();
  return node;
}
