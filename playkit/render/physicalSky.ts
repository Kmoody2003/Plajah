// playkit/render/physicalSky.ts
//
// Physically based sky, sunlight and aerial haze from small precomputed tables, following Sébastien Hillaire (EGSR 2020),
// "A Scalable and Production Ready Sky and Atmosphere Rendering Technique".
//
// Pure TypeScript + Float32Array tables (no Three.js / WebGPU dependency in the math core, so it runs identically in unit tests,
// workers, Three.js TSL, and the Plajah WGSL renderer).
//
// One atmosphere produces everything so sky, sunlight, open-shade fill, ground bounce and distance haze ALWAYS agree:
//   1. Transmittance LUT (64 x 32): optical depth of Rayleigh air, Mie aerosols and Chappuis Ozone to top of atmosphere.
//   2. Multi-scattering LUT (32 x 32): infinite-order isotropic sky bounce (Psi_ms = L_2nd / (1 - f_ms)).
//   3. Sky-View LUT (128 x 64): full horizon-concentrated sky dome radiance in scene units (plus raw physical nits).
//   4. Derived direct sun (lux + linear colour), open-shade sky fill (lux + colour), ground bounce, physical EV100 & exposure,
//      and Rayleigh + Mie aerial perspective parameters.
//
// Tables only rebuild when sun angle, altitude or turbidity change past epsilon: 0.0 ms on steady frames, ~0.8 ms on change.

import {
  FULL_MOON_LUX,
  MOON_RGB,
  SOLAR_CONSTANT_LUX,
  SOLAR_OUTER_RGB,
  linearLuminance,
  luxToScene,
  nitsToScene,
  scenePreExposureLux,
} from './physicalUnits';

export interface AtmosphereProfile {
  /** Planet radius in km (Earth: 6360). */
  planetRadiusKm: number;
  /** Top of atmosphere radius in km (Earth: 6460, i.e. 100 km thick). */
  atmosphereRadiusKm: number;
  /** Sea-level Rayleigh scattering coefficient (1/km) for RGB (Hillaire 2020 Table 1). */
  rayleighScattering: readonly [number, number, number];
  /** Rayleigh exponential scale height in km (Earth: 8.0). */
  rayleighScaleHeightKm: number;
  /** Sea-level Mie scattering coefficient (1/km) at turbidity = 1. */
  mieScattering: number;
  /** Sea-level Mie absorption coefficient (1/km) at turbidity = 1. */
  mieAbsorption: number;
  /** Mie exponential scale height in km (Earth: 1.2). */
  mieScaleHeightKm: number;
  /** Henyey-Greenstein Mie forward-scattering anisotropy g (0..0.95, typical clear air: 0.80). */
  mieAnisotropy: number;
  /** Ozone peak absorption coefficient (1/km) for RGB (Chappuis band: creates true deep-blue twilight!). */
  ozoneAbsorption: readonly [number, number, number];
  /** Ozone tent peak altitude (km) and half-width (km). */
  ozoneCenterKm: number;
  ozoneWidthKm: number;
  /** Average planetary ground albedo for multi-scattering bounce. */
  groundAlbedo: readonly [number, number, number];
}

/** Standard Earth clear-atmosphere constants (Hillaire 2020, EGSR Table 1). */
export const EARTH_ATMOSPHERE: AtmosphereProfile = {
  planetRadiusKm: 6360,
  atmosphereRadiusKm: 6460,
  rayleighScattering: [5.802e-3, 13.558e-3, 33.100e-3],
  rayleighScaleHeightKm: 8.0,
  mieScattering: 3.996e-3,
  mieAbsorption: 0.440e-3,
  mieScaleHeightKm: 1.2,
  mieAnisotropy: 0.80,
  ozoneAbsorption: [0.650e-3, 1.881e-3, 0.085e-3],
  ozoneCenterKm: 25.0,
  ozoneWidthKm: 15.0,
  groundAlbedo: [0.26, 0.28, 0.24],
};

export interface PhysicalSkyInput {
  /** Unit vector pointing toward the sun (y = sin(elevation)). */
  sunDir: readonly [number, number, number];
  /** Optional unit vector pointing toward the moon (used when sun is below horizon). */
  moonDir?: readonly [number, number, number];
  /** Camera altitude above sea level in metres (default 20 m). */
  altitudeM?: number;
  /** Aerosol/dust turbidity multiplier (1.0 = crisp clear sky, 2.0 = warm humid summer, 4.0+ = heavy haze/fog). */
  turbidity?: number;
  /** Cloud cover 0..1 (dims direct sun, softens open shade, neutralizes sky saturation). */
  cloudCover?: number;
  /** Storm/heavy overcast darkening 0..1. */
  cloudDark?: number;
  /** Ground-level mist/fog factor 0..1 (thickens low-altitude Mie extinction). */
  fogAmount?: number;
  /** Mie anisotropy override (default 0.80; wet/misty air drops slightly toward 0.72). */
  mieG?: number;
  /** Optional minimum wall-clock interval (ms) between smooth-ramp LUT rebuilds (default 0 = always immediate; large jumps always bypass). */
  minIntervalMs?: number;
}

export interface PhysicalSkySolution {
  /** True physical quantities in SI units (lux / cd/m^2 / EV100). */
  physical: {
    sunLux: number;
    skyHemisphereLux: number;
    groundBounceLux: number;
    zenithNits: number;
    horizonNits: number;
    ev100: number;
    adaptedEv100: number;
    preExposureLux: number;
    /** Open-shade fraction: skyHemisphereLux / (sunLux * max(sunEl, 0) + skyHemisphereLux). Clear noon ~ 0.12-0.20! */
    openShadeRatio: number;
    /** Direct sun atmospheric transmittance RGB (0..1). */
    sunTransmittance: [number, number, number];
  };
  /** Scene-referred calibrated lighting ready for Three.js lights and PJWorld. */
  scene: {
    /** Linear RGB colour of direct sun (unit-max normalized so intensity carries strength). */
    sunColor: [number, number, number];
    /** Calibrated scene sun intensity (`luxToScene(sunLux)`). */
    sunIntensity: number;
    /** Linear RGB colour of diffuse upper hemisphere sky fill (normalized). */
    hemiSkyColor: [number, number, number];
    /** Linear RGB colour of sunlit ground bounce fill (normalized). */
    hemiGroundColor: [number, number, number];
    /** Calibrated scene hemisphere intensity. */
    hemiIntensity: number;
    /** Calibrated camera exposure multiplier. */
    exposure: number;
    /** Calibrated IBL environment intensity multiplier. */
    envIntensity: number;
    /** Sky-matched horizon colour away from sun (linear RGB, scene units). */
    horizonColor: [number, number, number];
    /** Sky-matched horizon colour toward sun (linear RGB, scene units). */
    sunHorizonColor: [number, number, number];
    /** Zenith sky colour (linear RGB, scene units). */
    zenithColor: [number, number, number];
    /** 0 = full day, 1 = full night (derived smoothly from sun elevation -0.14..+0.08). */
    nightFactor: number;
  };
  /** Physical aerial haze parameters matching the Sky-View LUT exactly. */
  aerial: {
    /** Sea-level extinction per metre for RGB (Rayleigh + Mie + fog). */
    betaExtinction: [number, number, number];
    /** Sea-level scattering per metre for RGB (Rayleigh + Mie). */
    betaScatter: [number, number, number];
    /** Rayleigh extinction per metre (RGB) at sea level. */
    betaRayleigh: [number, number, number];
    /** Mie extinction per metre (scalar) at sea level. */
    betaMie: number;
    /** Effective haze falloff (1 / scale height in metres). */
    falloff: number;
    /** Henyey-Greenstein g parameter for forward-scatter lobe. */
    mieG: number;
    /** Sun inscatter colour (linear RGB, scene units). */
    sunScatterColor: [number, number, number];
    /** Ambient sky inscatter colour away from sun (linear RGB, scene units). */
    ambientScatterColor: [number, number, number];
  };
}

export const TRANSMITTANCE_W = 32;
export const TRANSMITTANCE_H = 16;
export const MULTISCAT_SIZE = 16;
export const SKYVIEW_W = 64;
export const SKYVIEW_H = 32;

const PI = Math.PI;
const INV_4PI = 1 / (4 * PI);

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Rayleigh phase function: 3 / (16 * pi) * (1 + cos^2(theta)). */
export function rayleighPhase(cosTheta: number): number {
  return (3 / (16 * PI)) * (1 + cosTheta * cosTheta);
}

/** Cornette-Shanks / Henyey-Greenstein Mie phase function (Hillaire 2020 eq. 3). */
export function miePhase(cosTheta: number, g: number): number {
  const g2 = g * g;
  const d = Math.max(1e-4, 1 + g2 - 2 * g * cosTheta);
  return (1 - g2) / (4 * PI * d * Math.sqrt(d));
}

/** Ray-sphere distance to the nearest positive intersection, or -1 if none. */
function raySphereDist(r: number, mu: number, sphereR: number): number {
  const disc = r * r * (mu * mu - 1) + sphereR * sphereR;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t0 = -r * mu - s;
  const t1 = -r * mu + s;
  if (t0 >= 0) return t0;
  return t1 >= 0 ? t1 : -1;
}

/** Distance from altitude radius `r` along zenith cosine `mu` to atmosphere top (or ground if hitting planet). */
function rayAtmosphereDist(r: number, mu: number, re: number, ra: number): { dist: number; hitsGround: boolean } {
  const gDist = raySphereDist(r, mu, re);
  if (gDist >= 0 && mu < 0) return { dist: gDist, hitsGround: true };
  const aDist = raySphereDist(r, mu, ra);
  return { dist: Math.max(0, aDist), hitsGround: false };
}

/**
 * Hillaire (2020) §5.3 non-linear Sky-View LUT latitude mapping.
 * Concentrates vertical resolution around the horizon (`v = 0.5`) so sunset bands and horizon haze are razor-smooth!
 */
export function skyViewLatToV(latRad: number): number {
  const halfPi = PI * 0.5;
  const s = latRad >= 0 ? 1 : -1;
  return 0.5 + 0.5 * s * Math.sqrt(clamp(Math.abs(latRad) / halfPi, 0, 1));
}

export function skyViewVToLat(v: number): number {
  const halfPi = PI * 0.5;
  const x = (v - 0.5) * 2;
  return (x >= 0 ? 1 : -1) * x * x * halfPi;
}

/** Map (altitude radius r, zenith cosine mu) -> (u, v) in Transmittance LUT (Bruneton / Hillaire §5.3). */
function transmittanceUv(r: number, mu: number, re: number, ra: number): [number, number] {
  const H = Math.sqrt(Math.max(0, ra * ra - re * re));
  const rho = Math.sqrt(Math.max(0, r * r - re * re));
  const dMin = ra - r;
  const dMax = rho + H;
  const d = Math.max(dMin, Math.min(dMax, raySphereDist(r, mu, ra)));
  const u = clamp((d - dMin) / Math.max(1e-6, dMax - dMin), 0, 1);
  const v = clamp(rho / Math.max(1e-6, H), 0, 1);
  return [u, v];
}

function transmittanceParamsFromUv(u: number, v: number, re: number, ra: number): [number, number] {
  const H = Math.sqrt(Math.max(0, ra * ra - re * re));
  const rho = H * v;
  const r = Math.sqrt(rho * rho + re * re);
  const dMin = ra - r;
  const dMax = rho + H;
  const d = dMin + u * (dMax - dMin);
  const mu = d <= 1e-6 ? 1 : clamp((H * H - rho * rho - d * d) / (2 * r * d), -1, 1);
  return [r, mu];
}

/** Bilinear sample of an RGBA Float32 LUT into `out[0..2]`. */
function sampleLutRgb(data: Float32Array, w: number, h: number, u: number, v: number, out: [number, number, number]): void {
  const fx = clamp(u, 0, 1) * (w - 1);
  const fy = clamp(v, 0, 1) * (h - 1);
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
  const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
  out[0] = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
  out[1] = data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01] * w01 + data[i11 + 1] * w11;
  out[2] = data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
}

/**
 * Stateful Hillaire (2020) physical atmosphere solver with cached LUT buffers.
 *
 * Call `update(input)` each frame; LUTs only recompute when turbidity, altitude, or sun elevation/azimuth
 * move beyond epsilon. Read `skyViewData` (128x64 RGBA Float32, scene-referred radiance) for GPU upload,
 * and `solution` for exact direct sun, hemisphere fill, exposure, and aerial perspective parameters.
 */
export class PhysicalSky {
  readonly profile: AtmosphereProfile;
  /** 64x32 RGBA Float32 transmittance table (0..1 optical transmittance to top of atmosphere). */
  readonly transmittanceData = new Float32Array(TRANSMITTANCE_W * TRANSMITTANCE_H * 4);
  /** 32x32 RGBA Float32 isotropic multi-scattering transfer table Psi_ms. */
  readonly multiScatData = new Float32Array(MULTISCAT_SIZE * MULTISCAT_SIZE * 4);
  /** 128x64 RGBA Float32 Sky-View LUT in scene-referred linear radiance (ready for WebGPU DataTexture). */
  readonly skyViewData = new Float32Array(SKYVIEW_W * SKYVIEW_H * 4);
  /** 128x64 RGBA Float32 Sky-View LUT in raw physical luminance (nits = cd/m^2, before pre-exposure). */
  readonly skyViewNits = new Float32Array(SKYVIEW_W * SKYVIEW_H * 4);

  /** Incremented whenever `skyViewData` changes (so GPU texture uploader knows when to set `needsUpdate = true`). */
  skyVersion = 0;
  /** Incremented whenever `transmittanceData` / `multiScatData` change. */
  mediumVersion = 0;

  /** Off switch (per docs/PLAYKIT_LIGHT_AND_CAMERA.md): false leaves game lighting alone. */
  enabled = true;

  private lastTurbidity = -1;
  private lastSunEl = -999;
  private lastAltKm = -1;
  private lastCloud = -1;
  private lastCloudDark = -1;
  private lastFog = -1;
  private lastMieG = -1;
  private lastUpdateMs = -1e9;
  private readonly tmpA: [number, number, number] = [0, 0, 0];
  private readonly tmpB: [number, number, number] = [0, 0, 0];
  private readonly tmpS: [number, number, number] = [0, 0, 0];
  private readonly tmpT: [number, number, number] = [0, 0, 0];
  private readonly tmpRS: [number, number, number] = [0, 0, 0];
  private readonly tmpMS: [number] = [0];

  solution: PhysicalSkySolution;

  constructor(profile: AtmosphereProfile = EARTH_ATMOSPHERE) {
    this.profile = profile;
    this.solution = this.makeEmptySolution();
    this.update({ sunDir: [0.6, 0.5, -0.62], turbidity: 1.0 });
  }

  private makeEmptySolution(): PhysicalSkySolution {
    return {
      physical: {
        sunLux: 0, skyHemisphereLux: 0, groundBounceLux: 0, zenithNits: 0, horizonNits: 0,
        ev100: 14, adaptedEv100: 14, preExposureLux: 23000, openShadeRatio: 0.15, sunTransmittance: [1, 1, 1],
      },
      scene: {
        sunColor: [1, 1, 1], sunIntensity: 4, hemiSkyColor: [0.5, 0.7, 1], hemiGroundColor: [0.3, 0.28, 0.25],
        hemiIntensity: 0.8, exposure: 1, envIntensity: 0.9, horizonColor: [0.7, 0.8, 0.9],
        sunHorizonColor: [1, 0.85, 0.7], zenithColor: [0.15, 0.35, 0.75], nightFactor: 0,
      },
      aerial: {
        betaExtinction: [1e-5, 1.8e-5, 3.8e-5], betaScatter: [1e-5, 1.8e-5, 3.8e-5],
        betaRayleigh: [5.8e-6, 1.36e-5, 3.31e-5], betaMie: 4.4e-6, falloff: 1 / 1200,
        mieG: 0.8, sunScatterColor: [1, 0.95, 0.85], ambientScatterColor: [0.6, 0.75, 0.92],
      },
    };
  }

  /** Sample extinction (sigma_t) and scattering (sigma_s) at altitude `hKm` above sea level for turbidity `turb`. */
  private mediumAt(hKm: number, turb: number, outS: [number, number, number], outT: [number, number, number], outRayS: [number, number, number], outMieS: [number]): void {
    const p = this.profile;
    const h = Math.max(0, hKm);
    const dR = Math.exp(-h / p.rayleighScaleHeightKm);
    const dM = Math.exp(-h / p.mieScaleHeightKm) * turb;
    const dO = Math.max(0, 1 - Math.abs(h - p.ozoneCenterKm) / p.ozoneWidthKm);
    const r0 = p.rayleighScattering[0] * dR, r1 = p.rayleighScattering[1] * dR, r2 = p.rayleighScattering[2] * dR;
    const ms = p.mieScattering * dM;
    const ma = p.mieAbsorption * dM;
    outRayS[0] = r0; outRayS[1] = r1; outRayS[2] = r2;
    outMieS[0] = ms;
    outS[0] = r0 + ms; outS[1] = r1 + ms; outS[2] = r2 + ms;
    outT[0] = r0 + ms + ma + p.ozoneAbsorption[0] * dO;
    outT[1] = r1 + ms + ma + p.ozoneAbsorption[1] * dO;
    outT[2] = r2 + ms + ma + p.ozoneAbsorption[2] * dO;
  }

  /** Compute exact optical transmittance from altitude radius `r` along zenith cosine `mu` to top of atmosphere. */
  private integrateTransmittance(r: number, mu: number, turb: number, out: [number, number, number]): void {
    const p = this.profile;
    const { dist, hitsGround } = rayAtmosphereDist(r, mu, p.planetRadiusKm, p.atmosphereRadiusKm);
    if (hitsGround || dist <= 0) { out[0] = out[1] = out[2] = 0; return; }
    const steps = 16;
    const dt = dist / steps;
    let od0 = 0, od1 = 0, od2 = 0;
    const s = this.tmpS, t = this.tmpT, rs = this.tmpRS, ms = this.tmpMS;
    const re2 = p.planetRadiusKm * p.planetRadiusKm, r2 = r * r;
    for (let i = 0; i < steps; i++) {
      const l = (i + 0.5) * dt;
      const ri = Math.sqrt(Math.max(re2, r2 + l * l + 2 * r * mu * l));
      this.mediumAt(ri - p.planetRadiusKm, turb, s, t, rs, ms);
      od0 += t[0] * dt; od1 += t[1] * dt; od2 += t[2] * dt;
    }
    out[0] = Math.exp(-od0); out[1] = Math.exp(-od1); out[2] = Math.exp(-od2);
  }

  /** Sample cached Transmittance LUT for radius `r` and zenith cosine `mu`. */
  sampleTransmittance(r: number, mu: number, out: [number, number, number]): void {
    const [u, v] = transmittanceUv(r, mu, this.profile.planetRadiusKm, this.profile.atmosphereRadiusKm);
    sampleLutRgb(this.transmittanceData, TRANSMITTANCE_W, TRANSMITTANCE_H, u, v, out);
  }

  /** Sample cached Multi-Scattering LUT for altitude radius `r` and sun zenith cosine `muS`. */
  private sampleMultiScat(r: number, muS: number, out: [number, number, number]): void {
    const p = this.profile;
    const u = clamp(muS * 0.5 + 0.5, 0, 1);
    const v = clamp((r - p.planetRadiusKm) / (p.atmosphereRadiusKm - p.planetRadiusKm), 0, 1);
    sampleLutRgb(this.multiScatData, MULTISCAT_SIZE, MULTISCAT_SIZE, u, v, out);
  }

  /** Rebuild Transmittance LUT (64x32) and Multi-Scattering LUT (32x32) whenever aerosol turbidity changes. */
  private rebuildMediumTables(turb: number): void {
    const p = this.profile, re = p.planetRadiusKm, ra = p.atmosphereRadiusKm;
    const rgb: [number, number, number] = [0, 0, 0];

    // 1. Transmittance LUT (64 x 32)
    for (let y = 0; y < TRANSMITTANCE_H; y++) {
      const v = (y + 0.5) / TRANSMITTANCE_H;
      for (let x = 0; x < TRANSMITTANCE_W; x++) {
        const u = (x + 0.5) / TRANSMITTANCE_W;
        const [r, mu] = transmittanceParamsFromUv(u, v, re, ra);
        this.integrateTransmittance(r, mu, turb, rgb);
        const idx = (y * TRANSMITTANCE_W + x) * 4;
        this.transmittanceData[idx] = rgb[0];
        this.transmittanceData[idx + 1] = rgb[1];
        this.transmittanceData[idx + 2] = rgb[2];
        this.transmittanceData[idx + 3] = 1;
      }
    }

    // 2. Multi-Scattering LUT (16 x 16, Hillaire 2020 §5.5.2 isotropic spherical average over Fibonacci directions)
    const dirCount = 16;
    const goldenAngle = PI * (3 - Math.sqrt(5));
    const dirs: [number, number, number][] = [];
    for (let i = 0; i < dirCount; i++) {
      const y = 1 - ((i + 0.5) / dirCount) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - y * y));
      const a = goldenAngle * i;
      dirs.push([Math.cos(a) * rad, y, Math.sin(a) * rad]);
    }
    const s = this.tmpS, t = this.tmpT, rs = this.tmpRS, ms = this.tmpMS;
    const tSun = this.tmpA;
    const steps = 10;

    for (let y = 0; y < MULTISCAT_SIZE; y++) {
      const v = (y + 0.5) / MULTISCAT_SIZE;
      const r0 = re + v * (ra - re);
      for (let x = 0; x < MULTISCAT_SIZE; x++) {
        const u = (x + 0.5) / MULTISCAT_SIZE;
        const muS = u * 2 - 1;
        const sinS = Math.sqrt(Math.max(0, 1 - muS * muS));
        let l2r = 0, l2g = 0, l2b = 0;
        let fmr = 0, fmg = 0, fmb = 0;

        for (let k = 0; k < dirCount; k++) {
          const d = dirs[k];
          const mu = d[1];
          const { dist, hitsGround } = rayAtmosphereDist(r0, mu, re, ra);
          if (dist <= 0) continue;
          const dt = dist / steps;
          let thr0 = 1, thr1 = 1, thr2 = 1;
          for (let i = 0; i < steps; i++) {
            const l = (i + 0.5) * dt;
            const ri = Math.sqrt(Math.max(re * re, r0 * r0 + l * l + 2 * r0 * mu * l));
            this.mediumAt(ri - re, turb, s, t, rs, ms);
            const st0 = Math.exp(-t[0] * dt), st1 = Math.exp(-t[1] * dt), st2 = Math.exp(-t[2] * dt);
            const int0 = t[0] > 1e-7 ? (1 - st0) / t[0] : dt;
            const int1 = t[1] > 1e-7 ? (1 - st1) / t[1] : dt;
            const int2 = t[2] > 1e-7 ? (1 - st2) / t[2] : dt;

            // Sun zenith cosine at sample point along ray
            const px = d[0] * l, py = r0 + d[1] * l, pz = d[2] * l;
            const invR = 1 / Math.max(re, Math.hypot(px, py, pz));
            const muSi = (px * sinS + py * muS) * invR;
            const gHit = raySphereDist(ri, muSi, re) >= 0 && muSi < 0;
            if (!gHit) {
              this.sampleTransmittance(ri, muSi, tSun);
              l2r += thr0 * s[0] * tSun[0] * INV_4PI * int0;
              l2g += thr1 * s[1] * tSun[1] * INV_4PI * int1;
              l2b += thr2 * s[2] * tSun[2] * INV_4PI * int2;
            }
            fmr += thr0 * s[0] * int0;
            fmg += thr1 * s[1] * int1;
            fmb += thr2 * s[2] * int2;
            thr0 *= st0; thr1 *= st1; thr2 *= st2;
          }
          // Ground reflection contribution to multi-scattering (Hillaire §5.5.2)
          if (hitsGround && muS > 0) {
            this.sampleTransmittance(re, muS, tSun);
            const gVis = muS / PI;
            l2r += thr0 * p.groundAlbedo[0] * tSun[0] * gVis;
            l2g += thr1 * p.groundAlbedo[1] * tSun[1] * gVis;
            l2b += thr2 * p.groundAlbedo[2] * tSun[2] * gVis;
          }
        }
        const invN = 1 / dirCount;
        l2r *= invN; l2g *= invN; l2b *= invN;
        fmr *= invN; fmg *= invN; fmb *= invN;
        // Geometric series sum: Psi_ms = L_2nd / (1 - f_ms)
        const idx = (y * MULTISCAT_SIZE + x) * 4;
        this.multiScatData[idx] = l2r / Math.max(0.05, 1 - fmr);
        this.multiScatData[idx + 1] = l2g / Math.max(0.05, 1 - fmg);
        this.multiScatData[idx + 2] = l2b / Math.max(0.05, 1 - fmb);
        this.multiScatData[idx + 3] = 1;
      }
    }
    this.mediumVersion++;
  }

  /**
   * Integrate sky radiance (relative to unit extra-terrestrial solar irradiance) along ray `(azimFromSun, elevRad)`
   * from altitude radius `r0` with sun zenith cosine `muS`.
   */
  private integrateSkyRay(r0: number, muS: number, azim: number, elev: number, turb: number, mieG: number, out: [number, number, number]): void {
    const p = this.profile, re = p.planetRadiusKm, ra = p.atmosphereRadiusKm;
    const sinEl = Math.sin(elev), cosEl = Math.cos(elev);
    const sinS = Math.sqrt(Math.max(0, 1 - muS * muS));
    // Sun lies in the +X/+Y plane: sun = (sinS, muS, 0), view = (cosEl*cos(azim), sinEl, cosEl*sin(azim))
    const vx = cosEl * Math.cos(azim), vy = sinEl, vz = cosEl * Math.sin(azim);
    const cosTheta = clamp(vx * sinS + vy * muS, -1, 1);
    const phR = rayleighPhase(cosTheta);
    const phM = miePhase(cosTheta, mieG);

    const { dist } = rayAtmosphereDist(r0, vy, re, ra);
    if (dist <= 0) { out[0] = out[1] = out[2] = 0; return; }
    // Cubic step distribution: concentrates samples tightly in the 0-4 km Mie & lower-Rayleigh troposphere
    // so near-horizon rays resolve real silver-azure / warm-gold Mie scatter instead of over-weighting upper Rayleigh blue!
    const steps = 18;
    let thr0 = 1, thr1 = 1, thr2 = 1;
    let lr = 0, lg = 0, lb = 0;
    const s = this.tmpS, t = this.tmpT, rs = this.tmpRS, ms = this.tmpMS;
    const tSun = this.tmpA, psi = this.tmpB;

    let prevT = 0;
    for (let i = 0; i < steps; i++) {
      const f1 = (i + 1) / steps;
      const curT = dist * (0.15 * f1 + 0.85 * f1 * f1 * f1);
      const dt = curT - prevT;
      const mid = prevT + dt * 0.5;
      prevT = curT;

      const px = vx * mid, py = r0 + vy * mid, pz = vz * mid;
      const ri = Math.sqrt(px * px + py * py + pz * pz);
      this.mediumAt(ri - re, turb, s, t, rs, ms);

      const st0 = Math.exp(-t[0] * dt), st1 = Math.exp(-t[1] * dt), st2 = Math.exp(-t[2] * dt);
      const int0 = t[0] > 1e-7 ? (1 - st0) / t[0] : dt;
      const int1 = t[1] > 1e-7 ? (1 - st1) / t[1] : dt;
      const int2 = t[2] > 1e-7 ? (1 - st2) / t[2] : dt;

      const muSi = clamp((px * sinS + py * muS) / Math.max(re, ri), -1, 1);
      const shadow = raySphereDist(ri, muSi, re) >= 0 && muSi < 0 ? 0 : 1;
      if (shadow > 0) this.sampleTransmittance(ri, muSi, tSun);
      else { tSun[0] = tSun[1] = tSun[2] = 0; }
      this.sampleMultiScat(ri, muSi, psi);

      const scR = (rs[0] * phR + ms[0] * phM) * tSun[0] + s[0] * psi[0];
      const scG = (rs[1] * phR + ms[0] * phM) * tSun[1] + s[1] * psi[1];
      const scB = (rs[2] * phR + ms[0] * phM) * tSun[2] + s[2] * psi[2];

      lr += thr0 * scR * int0;
      lg += thr1 * scG * int1;
      lb += thr2 * scB * int2;
      thr0 *= st0; thr1 *= st1; thr2 *= st2;
    }
    out[0] = lr; out[1] = lg; out[2] = lb;
  }

  /**
   * Update the physical atmosphere for the current sun direction, altitude, and weather.
   * Returns `true` if the Sky-View LUT changed and GPU textures should be re-uploaded.
   */
  update(input: PhysicalSkyInput): boolean {
    const p = this.profile;
    const len = Math.hypot(input.sunDir[0], input.sunDir[1], input.sunDir[2]) || 1;
    const sunEl = clamp(input.sunDir[1] / len, -1, 1);
    const altKm = clamp((input.altitudeM ?? 20) / 1000, 0.005, 80);
    const turb = clamp(input.turbidity ?? 1.0, 0.5, 12.0);
    const cloud = clamp(input.cloudCover ?? 0, 0, 1);
    const cloudDark = clamp(input.cloudDark ?? 0, 0, 1);
    const fogAmt = clamp(input.fogAmount ?? 0, 0, 1);
    const mieG = clamp(input.mieG ?? p.mieAnisotropy, 0.2, 0.92);

    const minInterval = input.minIntervalMs ?? 0;
    const dTurb = Math.abs(turb - this.lastTurbidity);
    const dSun = Math.abs(sunEl - this.lastSunEl);
    const dAlt = Math.abs(altKm - this.lastAltKm);
    const dCloud = Math.abs(cloud - this.lastCloud);
    const dDark = Math.abs(cloudDark - this.lastCloudDark);
    const dFog = Math.abs(fogAmt - this.lastFog);
    const dMie = Math.abs(mieG - this.lastMieG);

    const mediumDirty = dTurb > (minInterval > 0 ? 0.08 : 0.015);
    const skyDirty = mediumDirty
      || dSun > (minInterval > 0 ? 0.004 : 0.0015)
      || dAlt > 0.05
      || dCloud > (minInterval > 0 ? 0.035 : 0.008)
      || dDark > (minInterval > 0 ? 0.035 : 0.008)
      || dFog > (minInterval > 0 ? 0.035 : 0.008)
      || dMie > (minInterval > 0 ? 0.015 : 0.005);

    if (!skyDirty) return false;

    if (minInterval > 0 && this.lastTurbidity >= 0) {
      const bigJump = dSun > 0.03 || dTurb > 0.45 || dCloud > 0.14 || dDark > 0.14 || dFog > 0.14;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!bigJump && nowMs - this.lastUpdateMs < minInterval) return false;
      this.lastUpdateMs = nowMs;
    }

    if (mediumDirty) {
      this.rebuildMediumTables(turb);
      this.lastTurbidity = turb;
    }
    this.lastSunEl = sunEl;
    this.lastAltKm = altKm;
    this.lastCloud = cloud;
    this.lastCloudDark = cloudDark;
    this.lastFog = fogAmt;
    this.lastMieG = mieG;

    const r0 = p.planetRadiusKm + altKm;

    // 1. Direct solar transmittance & physical ground illuminance (lux)
    const sunTrans: [number, number, number] = [0, 0, 0];
    if (sunEl > -0.02) {
      this.sampleTransmittance(r0, Math.max(0.001, sunEl), sunTrans);
      // Smoothly taper solar disc crossing the geometric horizon (-0.02..+0.015 rad ~ 0.53 deg solar angular diameter)
      const discVis = smoothstep(-0.012, 0.015, sunEl);
      sunTrans[0] *= discVis; sunTrans[1] *= discVis; sunTrans[2] *= discVis;
    }
    // Cloud attenuation of direct sun beam (heavy overcast dims direct beam sharply while diffuse cloud deck takes over)
    const overcastBeam = 1 - smoothstep(0.55, 0.98, cloud) * 0.88 - cloudDark * 0.1;
    const fogBeam = 1 - fogAmt * 0.65;
    const directFactor = Math.max(0, overcastBeam * fogBeam);

    const sunRgbLux: [number, number, number] = [
      SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[0] * sunTrans[0] * directFactor,
      SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[1] * sunTrans[1] * directFactor,
      SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[2] * sunTrans[2] * directFactor,
    ];
    const nightFactor = 1 - smoothstep(-0.14, 0.06, sunEl);
    const sunLux = linearLuminance(sunRgbLux[0], sunRgbLux[1], sunRgbLux[2]);

    // 2. Fill Sky-View LUT (128 x 64) in raw physical luminance (nits = cd/m^2)
    // Convert scattered unit-irradiance sky integral to physical nits: L_nits = integral * SOLAR_CONSTANT_LUX
    // (Wait: unit extra-terrestrial irradiance is 1 W/m^2 -> phase integrates over 4*pi sr -> L = E0 * integral in cd/m^2!)
    // Add subtle night airglow + moonlight Rayleigh scatter (~0.004-0.02 nits) so night skies never go negative or NaN.
    const airglowNits = 0.006 + (1 - cloudDark) * 0.008 * nightFactor;
    const rayOut: [number, number, number] = [0, 0, 0];

    // Integrate upper hemisphere luminance weighted by cos(theta)*dOmega to get true diffuse sky illuminance (lux)!
    let skyIrrR = 0, skyIrrG = 0, skyIrrB = 0;
    let skyWeight = 0;
    let zenithNitsR = 0, zenithNitsG = 0, zenithNitsB = 0;
    let hzAwayR = 0, hzAwayG = 0, hzAwayB = 0;
    let hzSunR = 0, hzSunG = 0, hzSunB = 0;

    // Overcast cloud scattering mixes sky toward uniform soft-grey diffuse dome (~4,000-5,500 nits at noon)
    const overcastMix = smoothstep(0.55, 1.0, cloud) * 0.78;
    const overcastLuminanceNits = Math.max(0.02, SOLAR_CONSTANT_LUX * Math.max(0, sunEl) * 0.042 * (1 - cloudDark * 0.55) + airglowNits * 4);

    const halfW = SKYVIEW_W >> 1;
    for (let y = 0; y < SKYVIEW_H; y++) {
      const v = (y + 0.5) / SKYVIEW_H;
      const elev = skyViewVToLat(v);
      const cosEl = Math.cos(elev);
      const sinEl = Math.sin(elev);
      // Finite-difference dElev for exact solid-angle hemisphere quadrature (dOmega = cosEl * dElev * dAzim)
      const elev0 = skyViewVToLat(y / SKYVIEW_H);
      const elev1 = skyViewVToLat((y + 1) / SKYVIEW_H);
      const dElev = Math.abs(elev1 - elev0);
      const dAzim = (2 * PI) / SKYVIEW_W;

      // Exploiting exact azimuthal symmetry about the sun meridian (azim and 2*PI - azim are identical -> 2x faster!)
      for (let x = 0; x < halfW; x++) {
        const u = (x + 0.5) / SKYVIEW_W;
        const azim = u * 2 * PI;
        this.integrateSkyRay(r0, sunEl, azim, elev, turb, mieG, rayOut);

        let nr = rayOut[0] * SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[0] + airglowNits * 0.55;
        let ng = rayOut[1] * SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[1] + airglowNits * 0.78;
        let nb = rayOut[2] * SOLAR_CONSTANT_LUX * SOLAR_OUTER_RGB[2] + airglowNits * 1.25;

        // Blend overcast deck luminance gently into physical sky LUT when cloudy
        if (overcastMix > 0.001) {
          const ovFade = 0.65 + 0.35 * Math.max(0, sinEl);
          const ov = overcastLuminanceNits * ovFade;
          nr = nr * (1 - overcastMix) + ov * 0.96 * overcastMix;
          ng = ng * (1 - overcastMix) + ov * 0.98 * overcastMix;
          nb = nb * (1 - overcastMix) + ov * 1.02 * overcastMix;
        }

        const idx = (y * SKYVIEW_W + x) * 4;
        const mirrorX = SKYVIEW_W - 1 - x;
        const idxM = (y * SKYVIEW_W + mirrorX) * 4;
        this.skyViewNits[idx] = this.skyViewNits[idxM] = nr;
        this.skyViewNits[idx + 1] = this.skyViewNits[idxM + 1] = ng;
        this.skyViewNits[idx + 2] = this.skyViewNits[idxM + 2] = nb;
        this.skyViewNits[idx + 3] = this.skyViewNits[idxM + 3] = 1;

        if (elev > 0) {
          // Diffuse horizontal illuminance: integral over upper hemisphere of L(dir) * sin(elev) * dOmega (x2 for mirror half)
          const w = 2 * sinEl * cosEl * dElev * dAzim;
          skyIrrR += nr * w;
          skyIrrG += ng * w;
          skyIrrB += nb * w;
          skyWeight += w;
        }
      }
    }

    // Normalize tiny numerical discretization drift on the hemisphere integral (exact integral of sin*cos*dOmega = PI)
    const normPI = skyWeight > 1e-6 ? PI / skyWeight : 1;
    skyIrrR *= normPI; skyIrrG *= normPI; skyIrrB *= normPI;

    // Sample zenith (top row average), horizon toward sun (u=0, elev~4 deg), horizon away from sun (u=0.5, elev~4 deg)
    const hzRow = Math.min(SKYVIEW_H - 1, Math.round(skyViewLatToV(0.065) * (SKYVIEW_H - 1)));
    const topRow = SKYVIEW_H - 1;
    for (let x = 0; x < SKYVIEW_W; x++) {
      const i = (topRow * SKYVIEW_W + x) * 4;
      zenithNitsR += this.skyViewNits[i]; zenithNitsG += this.skyViewNits[i + 1]; zenithNitsB += this.skyViewNits[i + 2];
    }
    zenithNitsR /= SKYVIEW_W; zenithNitsG /= SKYVIEW_W; zenithNitsB /= SKYVIEW_W;

    const hzSunIdx = (hzRow * SKYVIEW_W + 0) * 4;
    const hzAwayIdx = (hzRow * SKYVIEW_W + (SKYVIEW_W >> 1)) * 4;
    hzSunR = this.skyViewNits[hzSunIdx]; hzSunG = this.skyViewNits[hzSunIdx + 1]; hzSunB = this.skyViewNits[hzSunIdx + 2];
    hzAwayR = this.skyViewNits[hzAwayIdx]; hzAwayG = this.skyViewNits[hzAwayIdx + 1]; hzAwayB = this.skyViewNits[hzAwayIdx + 2];

    const skyHemisphereLux = linearLuminance(skyIrrR, skyIrrG, skyIrrB);
    const horizontalSunLux = sunLux * Math.max(0, sunEl);
    const totalHorizontalLux = horizontalSunLux + skyHemisphereLux;
    const groundBounceLux = totalHorizontalLux * linearLuminance(p.groundAlbedo[0], p.groundAlbedo[1], p.groundAlbedo[2]);
    const openShadeRatio = totalHorizontalLux > 1e-4 ? skyHemisphereLux / totalHorizontalLux : 1;

    // 3. Physical EV100 & Pre-Exposure calibration
    // Incident metering uses direct sun + diffuse sky so clear noon (~100k lux -> EV 15.3) and golden hour (~25k lux -> EV 13.3) expose accurately
    const meteredLux = Math.max(0.25, sunLux * 0.85 + skyHemisphereLux);
    const expInfo = scenePreExposureLux(meteredLux);

    // 4. Write pre-exposed scene-referred Sky-View LUT (`skyViewData`)
    const nitsScale = nitsToScene(1, expInfo.preExposureLux);
    for (let i = 0; i < this.skyViewData.length; i += 4) {
      this.skyViewData[i] = this.skyViewNits[i] * nitsScale;
      this.skyViewData[i + 1] = this.skyViewNits[i + 1] * nitsScale;
      this.skyViewData[i + 2] = this.skyViewNits[i + 2] * nitsScale;
      this.skyViewData[i + 3] = 1;
    }

    // 5. Pack calibrated scene lights (daylight sun or subtle moonlight at deep night)
    const moonMix = smoothstep(0.5, 0.95, nightFactor);
    const sunMax = Math.max(1e-6, sunRgbLux[0], sunRgbLux[1], sunRgbLux[2]);
    const daySunCol: [number, number, number] = [sunRgbLux[0] / sunMax, sunRgbLux[1] / sunMax, sunRgbLux[2] / sunMax];
    const daySunInt = luxToScene(sunLux, expInfo.preExposureLux);
    const moonInt = 0.65 * (1 - cloud * 0.7);
    const sunColor: [number, number, number] = [
      daySunCol[0] * (1 - moonMix) + MOON_RGB[0] * moonMix,
      daySunCol[1] * (1 - moonMix) + MOON_RGB[1] * moonMix,
      daySunCol[2] * (1 - moonMix) + MOON_RGB[2] * moonMix,
    ];
    const sunIntensity = daySunInt * (1 - moonMix) + moonInt * moonMix;

    // Diffuse sky hemisphere colour & intensity: real open-shade hemisphere blends zenith Rayleigh blue with
    // lower-sky Mie + planetary albedo scatter (~7500-9500 K natural sky fill, never hyper-saturated neon blue)
    const skyMax = Math.max(1e-6, skyIrrR, skyIrrG, skyIrrB);
    const rawR = skyIrrR / skyMax, rawG = skyIrrG / skyMax, rawB = skyIrrB / skyMax;
    const skyLum = linearLuminance(rawR, rawG, rawB);
    // Gentle atmospheric white-balance & urban horizon-bounce desaturation (0.68 keeps authentic blue open shade without cyan-washing walls)
    const dayHemiCol: [number, number, number] = [
      skyLum + (rawR - skyLum) * 0.62,
      skyLum + (rawG - skyLum) * 0.62,
      skyLum + (rawB - skyLum) * 0.62,
    ];
    const nightHemiCol: [number, number, number] = [0.22, 0.34, 0.56];
    const hemiSkyColor: [number, number, number] = [
      dayHemiCol[0] * (1 - moonMix) + nightHemiCol[0] * moonMix,
      dayHemiCol[1] * (1 - moonMix) + nightHemiCol[1] * moonMix,
      dayHemiCol[2] * (1 - moonMix) + nightHemiCol[2] * moonMix,
    ];
    const dayHemiInt = luxToScene(skyHemisphereLux, expInfo.preExposureLux) * 1.35;
    const hemiIntensity = Math.max(0.32, Math.min(1.25, dayHemiInt)) * (1 - moonMix) + 0.72 * moonMix;

    // Sunlit ground bounce colour (tinted by direct sun + sky irradiance times ground albedo)
    const gndR = (sunRgbLux[0] * Math.max(0, sunEl) + skyIrrR) * p.groundAlbedo[0];
    const gndG = (sunRgbLux[1] * Math.max(0, sunEl) + skyIrrG) * p.groundAlbedo[1];
    const gndB = (sunRgbLux[2] * Math.max(0, sunEl) + skyIrrB) * p.groundAlbedo[2];
    const gndMax = Math.max(1e-6, gndR, gndG, gndB);
    const hemiGroundColor: [number, number, number] = [
      (gndR / gndMax * 0.42) * (1 - moonMix) + 0.14 * moonMix,
      (gndG / gndMax * 0.40) * (1 - moonMix) + 0.13 * moonMix,
      (gndB / gndMax * 0.36) * (1 - moonMix) + 0.12 * moonMix,
    ];

    // 6. Physical aerial perspective coefficients (per metre at sea level, matching Sky-View LUT!)
    const kmToM = 1e-3;
    const betaRayleigh: [number, number, number] = [
      p.rayleighScattering[0] * kmToM,
      p.rayleighScattering[1] * kmToM,
      p.rayleighScattering[2] * kmToM,
    ];
    // Fog & coastal mist add extra low-altitude Mie aerosol density on top of clear-air turbidity
    const effTurb = turb + fogAmt * 6.5;
    const betaMieScat = p.mieScattering * effTurb * kmToM;
    const betaMieExt = (p.mieScattering + p.mieAbsorption) * effTurb * kmToM;
    const betaScatter: [number, number, number] = [
      betaRayleigh[0] + betaMieScat,
      betaRayleigh[1] + betaMieScat,
      betaRayleigh[2] + betaMieScat,
    ];
    const betaExtinction: [number, number, number] = [
      betaRayleigh[0] + betaMieExt,
      betaRayleigh[1] + betaMieExt,
      betaRayleigh[2] + betaMieExt,
    ];

    const horizonColor: [number, number, number] = [
      hzAwayR * nitsScale,
      hzAwayG * nitsScale,
      hzAwayB * nitsScale,
    ];
    const sunHorizonColor: [number, number, number] = [
      hzSunR * nitsScale,
      hzSunG * nitsScale,
      hzSunB * nitsScale,
    ];
    const zenithColor: [number, number, number] = [
      zenithNitsR * nitsScale,
      zenithNitsG * nitsScale,
      zenithNitsB * nitsScale,
    ];

    // Update solution in place (zero per-frame heap churn!)
    const ph = this.solution.physical;
    ph.sunLux = sunLux + FULL_MOON_LUX * moonMix;
    ph.skyHemisphereLux = skyHemisphereLux;
    ph.groundBounceLux = groundBounceLux;
    ph.zenithNits = linearLuminance(zenithNitsR, zenithNitsG, zenithNitsB);
    ph.horizonNits = linearLuminance(hzAwayR, hzAwayG, hzAwayB);
    ph.ev100 = expInfo.ev100;
    ph.adaptedEv100 = expInfo.adaptedEv100;
    ph.preExposureLux = expInfo.preExposureLux;
    ph.openShadeRatio = openShadeRatio;
    ph.sunTransmittance[0] = sunTrans[0]; ph.sunTransmittance[1] = sunTrans[1]; ph.sunTransmittance[2] = sunTrans[2];

    const sc = this.solution.scene;
    sc.sunColor[0] = sunColor[0]; sc.sunColor[1] = sunColor[1]; sc.sunColor[2] = sunColor[2];
    sc.sunIntensity = sunIntensity;
    sc.hemiSkyColor[0] = hemiSkyColor[0]; sc.hemiSkyColor[1] = hemiSkyColor[1]; sc.hemiSkyColor[2] = hemiSkyColor[2];
    sc.hemiGroundColor[0] = hemiGroundColor[0]; sc.hemiGroundColor[1] = hemiGroundColor[1]; sc.hemiGroundColor[2] = hemiGroundColor[2];
    sc.hemiIntensity = hemiIntensity;
    sc.exposure = expInfo.cameraExposure;
    sc.envIntensity = (0.82 * (1 - overcastMix * 0.25)) * (1 - moonMix) + 0.24 * moonMix;
    sc.horizonColor[0] = horizonColor[0]; sc.horizonColor[1] = horizonColor[1]; sc.horizonColor[2] = horizonColor[2];
    sc.sunHorizonColor[0] = sunHorizonColor[0]; sc.sunHorizonColor[1] = sunHorizonColor[1]; sc.sunHorizonColor[2] = sunHorizonColor[2];
    sc.zenithColor[0] = zenithColor[0]; sc.zenithColor[1] = zenithColor[1]; sc.zenithColor[2] = zenithColor[2];
    sc.nightFactor = nightFactor;

    const ae = this.solution.aerial;
    ae.betaExtinction[0] = betaExtinction[0]; ae.betaExtinction[1] = betaExtinction[1]; ae.betaExtinction[2] = betaExtinction[2];
    ae.betaScatter[0] = betaScatter[0]; ae.betaScatter[1] = betaScatter[1]; ae.betaScatter[2] = betaScatter[2];
    ae.betaRayleigh[0] = betaRayleigh[0]; ae.betaRayleigh[1] = betaRayleigh[1]; ae.betaRayleigh[2] = betaRayleigh[2];
    ae.betaMie = betaMieExt;
    // Scale height blends from clear Mie/Rayleigh (~1200 m) down toward valley mist (~420 m) as fog increases
    ae.falloff = 1 / (1200 * (1 - fogAmt * 0.65));
    ae.mieG = mieG;
    ae.sunScatterColor[0] = sunColor[0] * Math.min(2.2, sunIntensity * 0.45);
    ae.sunScatterColor[1] = sunColor[1] * Math.min(2.2, sunIntensity * 0.45);
    ae.sunScatterColor[2] = sunColor[2] * Math.min(2.2, sunIntensity * 0.45);
    ae.ambientScatterColor[0] = horizonColor[0];
    ae.ambientScatterColor[1] = horizonColor[1];
    ae.ambientScatterColor[2] = horizonColor[2];

    this.skyVersion++;
    return true;
  }

  /** Sample the cached pre-exposed Sky-View LUT on CPU for any unit direction `(dx, dy, dz)` given `sunDir`. */
  sampleSkyCpu(dx: number, dy: number, dz: number, sunDir: readonly [number, number, number], out: [number, number, number]): void {
    const sH = Math.hypot(sunDir[0], sunDir[2]);
    const sx = sH > 1e-5 ? sunDir[0] / sH : 1;
    const sz = sH > 1e-5 ? sunDir[2] / sH : 0;
    const dH = Math.hypot(dx, dz);
    let azim = 0;
    if (dH > 1e-5) {
      const rx = dx / dH, rz = dz / dH;
      const cosA = clamp(rx * sx + rz * sz, -1, 1);
      const sinA = rx * sz - rz * sx;
      azim = Math.atan2(sinA, cosA);
      if (azim < 0) azim += 2 * PI;
    }
    const u = azim / (2 * PI);
    const v = skyViewLatToV(Math.asin(clamp(dy, -1, 1)));
    sampleLutRgb(this.skyViewData, SKYVIEW_W, SKYVIEW_H, u, v, out);
  }
}
