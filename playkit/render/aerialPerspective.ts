// Height fog + aerial perspective as a post node (WebGPU).
//
// Distance haze that thins with height: optical depth along the view ray through an exponential height fog
// (density at y=0 falling off as exp(-falloff * y)). Extinction is a little stronger for blue than for red, so distant hills turn the soft
// blue-grey of aerial perspective rather than a flat white, and the inscatter brightens toward the sun (a cheap forward-scatter lobe).
//
//   const ap = aerialPerspective(depthTex, camera);
//   c = ap.apply(c);           // linear HDR colour, before bloom and grade
//   ap.set({ density, falloff, color, sunColor, sunDir });   // every frame, from the weather
//
// Sky pixels (nothing written to the depth, so it is still 1) are left alone: the sky already carries its atmosphere. Land past maxDist keeps the haze of
// maxDist: it used to get none at all, and far hills stood bright and sharp behind a hazy city with a hard line between (2026-12-27).

import * as THREE from 'three/webgpu';
import { Fn, If, float, vec3, vec4, uniform, uv, exp, max, min, pow, dot, normalize, clamp, abs, getViewPosition } from 'three/tsl';

export interface AerialPerspectiveParams {
  /** extinction per metre at y = 0 (0.00016 is a clear day's light haze) */
  density: number;
  /** 1 / scale height in metres (1/410: haze mostly below ~1 km) */
  falloff: number;
  /** inscatter colour away from the sun (linear) */
  color: THREE.Color;
  /** sun colour x intensity for the forward-scatter lobe (linear) */
  sunColor: THREE.Color;
  /** toward the sun, unit */
  sunDir: THREE.Vector3;
  /** sea level of the fog in world y (default 0) */
  baseY?: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function aerialPerspective(depthTex: any, camera: THREE.Camera, o: { maxDist?: number; mie?: number } = {}) {
  const uProjInv = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.projectionMatrixInverse);
  const uCamWorld = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.matrixWorld);
  const camPos = new THREE.Vector3();
  const uCamPos = uniform(new THREE.Vector3()).onRenderUpdate(() => camPos.setFromMatrixPosition(camera.matrixWorld));
  const uDensity = uniform(0.00016), uFalloff = uniform(1 / 410), uBaseY = uniform(0);
  const uColor = uniform(new THREE.Color(0.62, 0.74, 0.88)), uSunCol = uniform(new THREE.Color(1, 0.95, 0.85)), uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  const maxDist = float(o.maxDist ?? 12000), mieK = float(o.mie ?? 0.55);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apply = (color: any): any => Fn(() => {
    const st = uv();
    const d = depthTex.sample(st).r;
    const vp = getViewPosition(st, d, uProjInv);
    const wp = uCamWorld.mul(vec4(vp, 1)).xyz;
    const ray = wp.sub(uCamPos);
    const rawDist = ray.length();
    const dist = min(rawDist, maxDist).toVar();
    // the sky dome carries its own atmosphere: hazing it again washed out the frame's blue (-15 tone points at the hero spot)
    If(d.greaterThanEqual(0.9999999), () => { dist.assign(0); });
    const dir = normalize(ray);
    // optical depth through exp(-falloff * (y - base)) from the camera along dir for `dist` metres (analytic; the |dy| guard keeps level rays finite)
    const h0 = max(uCamPos.y.sub(uBaseY), float(0));
    const dy = dir.y.mul(dist).mul(uFalloff);
    const along = abs(dy).greaterThan(1e-3).select(float(1).sub(exp(dy.negate())).div(dy), float(1).sub(dy.mul(0.5)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const od: any = uDensity.mul(exp(h0.mul(uFalloff).negate())).mul(dist).mul(along);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const trans: any = exp((vec3(0.82, 0.95, 1.22) as any).mul(od).negate());               // blue goes first: aerial blue-grey, not milk
    const cosS = clamp(dot(dir, uSunDir), 0, 1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lobe: any = pow(cosS, float(8)).mul(mieK).add(pow(cosS, float(48)).mul(mieK));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inscatter: any = (uColor as any).add(uSunCol.mul(lobe));
    return color.mul(trans).add(inscatter.mul(vec3(1).sub(trans)));
  })();

  const set = (p: AerialPerspectiveParams) => {
    uDensity.value = p.density; uFalloff.value = p.falloff; uBaseY.value = p.baseY ?? 0;
    (uColor.value as THREE.Color).copy(p.color); (uSunCol.value as THREE.Color).copy(p.sunColor); (uSunDir.value as THREE.Vector3).copy(p.sunDir);
  };
  return { apply, set };
}
