// Height fog + aerial perspective as a post node (WebGPU).
//
// Distance haze that thins with height: optical depth along the view ray through an exponential height fog
// (density at y=0 falling off as exp(-falloff * y)). Extinction is stronger for blue than for red (Rayleigh),
// so distant hills turn soft atmospheric blue-grey rather than flat white, and inscatter brightens toward the sun.
//
// Step 2 (physicalSky.ts): when `physicalMix > 0` and `skyLut` is supplied, aerial extinction uses the real
// Rayleigh + Mie RGB ratios and inscatter reads the exact same Hillaire Sky-View LUT along the view ray, so
// distant mountains and skyline dissolve seamlessly into the physical sky dome at every azimuth and sun angle.
//
//   const ap = aerialPerspective(depthTex, camera);
//   c = ap.apply(c);           // linear HDR colour, before bloom and grade
//   ap.set({ density, falloff, color, sunColor, sunDir, ... });   // every frame, from the weather / PhysicalSky
//
// Sky pixels (nothing written to the depth, so it is still 1) are left alone: the sky already carries its atmosphere. Land past maxDist keeps the haze of
// maxDist: it used to get none at all, and far hills stood bright and sharp behind a hazy city with a hard line between (2026-12-27).

import * as THREE from 'three/webgpu';
import { Fn, If, float, vec3, vec4, uniform, uv, exp, max, min, pow, dot, normalize, clamp, abs, mix, sqrt, luminance, texture as tslTexture, getViewPosition } from 'three/tsl';
import { samplePhysicalSkyTsl } from './physicalSkyTsl';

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
  /** 0 = legacy colour+lobe haze, 1 = physical Rayleigh+Mie extinction & Sky-View LUT directional inscatter */
  physicalMix?: number;
  /** Relative RGB extinction weights (e.g. from PhysicalSky betaExtinction normalized to luminance = 1) */
  extRgb?: THREE.Vector3;
  /** Henyey-Greenstein Mie asymmetry g (default 0.78) */
  mieG?: number;
  /** PhysicalSky 64x32 Sky-View LUT texture so horizon haze matches the sky dome at every azimuth */
  skyLut?: THREE.Texture | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function aerialPerspective(depthTex: any, camera: THREE.Camera, o: { maxDist?: number; mie?: number } = {}) {
  const uProjInv = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.projectionMatrixInverse);
  const uCamWorld = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.matrixWorld);
  const camPos = new THREE.Vector3();
  const uCamPos = uniform(new THREE.Vector3()).onRenderUpdate(() => camPos.setFromMatrixPosition(camera.matrixWorld));
  const uDensity = uniform(0.00016), uFalloff = uniform(1 / 410), uBaseY = uniform(0);
  const uColor = uniform(new THREE.Color(0.62, 0.74, 0.88)), uSunCol = uniform(new THREE.Color(1, 0.95, 0.85)), uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  const uPhysMix = uniform(0);
  const uExtRgb = uniform(new THREE.Vector3(0.82, 0.95, 1.22));
  const uMieG = uniform(0.78);
  const blankLut = new THREE.DataTexture(
    new Uint16Array([
      THREE.DataUtils.toHalfFloat(0.62),
      THREE.DataUtils.toHalfFloat(0.74),
      THREE.DataUtils.toHalfFloat(0.88),
      THREE.DataUtils.toHalfFloat(1.0),
    ]),
    1,
    1,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  blankLut.minFilter = THREE.LinearFilter;
  blankLut.magFilter = THREE.LinearFilter;
  blankLut.needsUpdate = true;
  const skyLutNode = tslTexture(blankLut);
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
    // Legacy weights vs physically derived Rayleigh+Mie RGB extinction weights (clamped for 0.2-8 km boundary-layer Mie balance)
    const physExt = mix(vec3(1.0), uExtRgb, float(0.45));
    const extW = mix(vec3(0.82, 0.95, 1.22), physExt, uPhysMix);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const trans: any = exp((extW as any).mul(od).negate());                                  // blue goes first: aerial blue-grey, not milk

    // Legacy inscatter: flat ambient + dual-power forward lobe
    const cosS = clamp(dot(dir, uSunDir), 0, 1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lobe: any = pow(cosS, float(8)).mul(mieK).add(pow(cosS, float(48)).mul(mieK));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const legacyInscatter: any = (uColor as any).add(uSunCol.mul(lobe));

    // Physical inscatter: sample the exact same Sky-View LUT slightly above horizon along the view ray so
    // distant skyline/mountains match the sky dome at every azimuth, balanced for boundary-layer Mie neutrality + HG forward glow!
    const hzDir = normalize(vec3(dir.x, max(dir.y, float(0.05)), dir.z));
    const rawSkyIn = samplePhysicalSkyTsl(skyLutNode, hzDir, uSunDir);
    const skyInLum = luminance(rawSkyIn);
    const skyInscatter = min(mix(vec3(skyInLum), rawSkyIn, float(0.68)), vec3(1.15));
    const g = uMieG;
    const g2 = g.mul(g);
    const cosRaw = dot(dir, uSunDir);
    const hgDenom = max(float(0.04), float(1).add(g2).sub(g.mul(2).mul(cosRaw)));
    // Normalize HG so forward-scatter lobe stays subtle & physically balanced against the already-scattered Sky-View LUT
    const hg = float(1).sub(g2).div(hgDenom.mul(sqrt(hgDenom)).mul(float(12.56637)));
    const physInscatter = mix(skyInscatter, uColor, float(0.24)).add(uSunCol.mul(min(hg.mul(0.09), float(0.50))));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inscatter: any = mix(legacyInscatter, physInscatter, uPhysMix);
    return color.mul(trans).add(inscatter.mul(vec3(1).sub(trans)));
  })();

  const set = (p: AerialPerspectiveParams) => {
    uDensity.value = p.density; uFalloff.value = p.falloff; uBaseY.value = p.baseY ?? 0;
    (uColor.value as THREE.Color).copy(p.color); (uSunCol.value as THREE.Color).copy(p.sunColor); (uSunDir.value as THREE.Vector3).copy(p.sunDir);
    uPhysMix.value = p.physicalMix ?? 0;
    if (p.extRgb) (uExtRgb.value as THREE.Vector3).copy(p.extRgb);
    if (p.mieG !== undefined) uMieG.value = p.mieG;
    if (p.skyLut && skyLutNode.value !== p.skyLut) skyLutNode.value = p.skyLut;
  };
  return { apply, set };
}
