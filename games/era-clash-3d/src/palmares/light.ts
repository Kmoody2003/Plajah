// The air over Palmares: the photographed sky and sun of look.ts, with this place's own haze (long, warm toward the sun)
// and the mist that lies in the river valley at dawn. Four hours of the day, and the raid.
import * as THREE from 'three/webgpu';
import { positionWorld, cameraPosition, vec3, vec4, float, uniform, mix, max, dot, exp, pow, normalize, length, clamp, smoothstep, output, sin, time, abs, select, positionWorldDirection, texture, vec2, floor, fract, step } from 'three/tsl';
import { goldenHour } from '../look';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export type Hour = 'dawn' | 'day' | 'dusk' | 'night';
export const HOURS: Hour[] = ['dawn', 'day', 'dusk', 'night'];

/** What plants and water read: where the sun is, its colour and how strong it is (0 at night). */
export const sunU = { dir: uniform(new THREE.Vector3(0, 0.2, 1)), col: uniform(new THREE.Color(1, 0.8, 0.5)), amt: uniform(1), sky: uniform(new THREE.Color(0.6, 0.7, 0.85)), low: uniform(new THREE.Color(0.95, 0.75, 0.5)) };

interface Air { elev: number; az: number; warm: number; cool: number; glow: number; reach: number; mist: number; mistCol: number; mistSun: number; exposure: number; cloud: number; sky: number }
const AIR: Record<Hour, Air> = {
  dawn: { elev: 9.5, az: 58, warm: 0xf0bf8a, cool: 0x8fa3ba, glow: 0xffd29a, reach: 980, mist: 0.017, mistCol: 0xaebccb, mistSun: 0xffcf98, exposure: 1.42, cloud: 0, sky: 0xa9bfd6 },
  day: { elev: 52, az: 86, warm: 0xd5dde0, cool: 0xa3b9d0, glow: 0xfff0d2, reach: 2300, mist: 0.0012, mistCol: 0xc8d6e0, mistSun: 0xfff2dc, exposure: 1.05, cloud: 0, sky: 0x9cc0ea },
  dusk: { elev: 5.5, az: -62, warm: 0xec9a62, cool: 0x7f86a6, glow: 0xffb070, reach: 900, mist: 0.007, mistCol: 0x9c98ac, mistSun: 0xffa86c, exposure: 1.22, cloud: 0.1, sky: 0x9a9cc0 },
  night: { elev: -16, az: 40, warm: 0x26324a, cool: 0x18203a, glow: 0x3a4a70, reach: 520, mist: 0.016, mistCol: 0x2a3650, mistSun: 0x46587e, exposure: 1.5, cloud: 0, sky: 0x26365c },
};

export function buildLight(scene: THREE.Scene, renderer: THREE.WebGPURenderer, hdr: THREE.DataTexture) {
  const sun = new THREE.DirectionalLight(0xffb978, 4), sunDir = new THREE.Vector3(0, 0.2, 1);
  const hemi = new THREE.HemisphereLight(0xa8b8d0, 0x5a4a30, 0.6), amb = new THREE.AmbientLight(0x8a96b0, 0.12);
  scene.add(sun, sun.target, hemi, amb);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr; scene.environment = hdr;
  const look = goldenHour({ scene, hdr, sun, sunDir, hemi, amb });
  const c3 = (h: number) => uniform(new THREE.Color(h));
  const warm = c3(AIR.dawn.warm), cool = c3(AIR.dawn.cool), glow = c3(AIR.dawn.glow), mistCol = c3(AIR.dawn.mistCol), mistSun = c3(AIR.dawn.mistSun);
  const reach = uniform(600), mist = uniform(0.03), smokeU = uniform(0);
  const sunDirU = uniform(new THREE.Vector3(0, 0.2, 1)), zen = c3(0x4f7fb8), mid = c3(0x9fb8cc), cloudLit = c3(0xffe0b8), cloudDark = c3(0x8c8ea6), discU = uniform(1), nightU = uniform(0);
  const hazeAt = (v: N): N => { const s: N = max(dot(v, sunDirU), 0); return mix(cool, warm, pow(s, 2.2).mul(0.85).add(0.12)).add(glow.mul(pow(s, 18).mul(0.3))); };
  // ── the sky: a clean dome in place of the photograph (whose own trees and sun stood behind our hills), high thin cloud ──
  {
    const v: N = normalize(positionWorldDirection), s: N = max(dot(v, sunDirU), 0), y: N = max(v.y, 0);
    const tx = cloudTexture(), q: N = v.xz.div(v.y.max(0.0).add(0.16)), w: N = vec2(time.mul(0.0011), time.mul(0.0006));
    const n1: N = texture(tx, q.mul(vec2(0.052, 0.085)).add(w)).r, n2: N = texture(tx, q.mul(vec2(0.19, 0.27)).add(w.mul(1.7)).add(vec2(0.37, 0.11))).r;
    const cl: N = smoothstep(0.5, 0.86, n1.mul(0.72).add(n2.mul(0.36))).mul(smoothstep(0.03, 0.2, y)).mul(0.85);
    const dome: N = mix(mix(hazeAt(v), mid, smoothstep(0.0, 0.2, y)), zen, smoothstep(0.1, 0.75, y));
    const warmth: N = pow(s, 5).mul(float(1).sub(smoothstep(0.0, 0.7, y)));
    let c: N = mix(dome, warm, warmth.mul(0.5));
    c = mix(c, mix(cloudDark, cloudLit, pow(s, 1.6).mul(0.75).add(n2.mul(0.35)).clamp(0, 1)), cl);
    c = c.add(glow.mul(pow(s, 260).mul(0.9).add(pow(s, 28).mul(0.28))).mul(discU)).add(vec3(1, 0.93, 0.8).mul(smoothstep(0.99985, 0.99994, s)).mul(6).mul(discU).mul(float(1).sub(cl.mul(0.7))));
    const cell: N = floor(v.mul(300)), h: N = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)), star: N = step(0.9982, h).mul(smoothstep(0.03, 0.3, y)).mul(float(1).sub(cl)).mul(sin(time.mul(2).add(h.mul(6e3))).mul(0.25).add(0.75));
    const moonD: N = max(dot(v, normalize(vec3(0.42, 0.62, 0.66))), 0);
    c = c.add(vec3(0.75, 0.85, 1).mul(star).mul(nightU)).add(vec3(0.95, 0.97, 1).mul(smoothstep(0.99955, 0.9997, moonD).mul(1.6).add(pow(moonD, 90).mul(0.12))).mul(nightU));
    scene.backgroundNode = mix(c, hazeAt(v), smoothstep(0.012, -0.03, v.y));
  }
  {
    const toP: N = positionWorld.sub(cameraPosition), d: N = length(toP), v: N = normalize(toP);
    const s: N = max(dot(v, sunDirU), 0), hazeC: N = hazeAt(v);
    const far: N = float(1).sub(exp(pow(d.div(reach), 1.3).negate())).mul(0.93);
    // the valley's mist: densest at the water, thinning upward; the exact integral along the ray, drifting in banks
    const K = 0.085, base = 9;
    const a: N = exp(clamp(cameraPosition.y.sub(base), -6, 90).mul(-K)), b: N = exp(clamp(positionWorld.y.sub(base), -6, 90).mul(-K));
    const dy: N = positionWorld.y.sub(cameraPosition.y).mul(K);
    const mean: N = select(abs(dy).lessThan(0.02), a.add(b).mul(0.5), a.sub(b).div(select(abs(dy).lessThan(0.02), float(1), dy)));
    const drift: N = sin(positionWorld.x.mul(0.021).add(time.mul(0.05))).mul(sin(positionWorld.z.mul(0.027).sub(time.mul(0.04)))).mul(0.35).add(0.9);
    const tau: N = d.mul(mean).mul(mist).mul(drift).mul(smoothstep(2, 34, d));
    const fm: N = float(1).sub(exp(tau.negate())).min(0.94);
    const mC: N = mix(mistCol, mistSun, pow(s, 3).mul(0.9)).add(glow.mul(pow(s, 14).mul(0.35)));
    const smoke: N = float(1).sub(exp(d.mul(smokeU).negate())).mul(0.8);
    let c: N = mix(output.rgb, hazeC, far);
    c = mix(c, mC, fm);
    c = mix(c, vec3(0.2, 0.165, 0.15).add(glow.mul(pow(s, 6).mul(0.25))), smoke);
    (scene as unknown as { fogNode: N }).fogNode = vec4(c, output.a);
  }
  const SKY: Record<Hour, [number, number, number, number, number]> = { dawn: [0x3f6ea6, 0xa9bfca, 0xffd2a0, 0x8e8aa2, 1], day: [0x1f57ab, 0x7fb0dc, 0xffffff, 0xb4c0cc, 1], dusk: [0x3a4a80, 0xb48a94, 0xff9a62, 0x6a5a7c, 1], night: [0x04070f, 0x101a30, 0x2c3a58, 0x141c2e, 0] };
  let hour: Hour = 'dawn', raid = 0;
  const apply = () => {
    const a = AIR[hour];
    look.setClimate({ elevDeg: a.elev, azDeg: a.az, cloud: Math.max(a.cloud, raid * 0.25), precip: 0 }); look.setRaid(raid * 0.55);
    warm.value.set(a.warm); cool.value.set(a.cool); glow.value.set(a.glow); mistCol.value.set(a.mistCol); mistSun.value.set(a.mistSun);
    if (raid) { warm.value.lerp(new THREE.Color(0xb06a48), raid * 0.6); cool.value.lerp(new THREE.Color(0x5a5c68), raid * 0.6); mistCol.value.lerp(new THREE.Color(0x6c6664), raid * 0.6); }
    const k = SKY[hour]; zen.value.set(k[0]); mid.value.set(k[1]); cloudLit.value.set(k[2]); cloudDark.value.set(k[3]); discU.value = k[4] * (1 - raid * 0.45); nightU.value = hour === 'night' ? 1 : 0; sunDirU.value.copy(sunDir);
    if (raid) { zen.value.lerp(new THREE.Color(0x2c3038), 0.6); mid.value.lerp(new THREE.Color(0x6a5f5e), 0.6); cloudLit.value.lerp(new THREE.Color(0x9a5a3c), 0.6); cloudDark.value.lerp(new THREE.Color(0x2e2c30), 0.7); }
    reach.value = a.reach * (1 - raid * 0.3); mist.value = a.mist; smokeU.value = raid * 0.0011;
    renderer.toneMappingExposure = a.exposure;
    sun.position.copy(sunDir).multiplyScalar(200);
    sunU.dir.value.copy(sunDir); sunU.col.value.copy(sun.color); sunU.amt.value = hour === 'night' ? 0.06 : 1 - raid * 0.35; sunU.sky.value.set(a.sky); sunU.low.value.copy(warm.value);
    // forest shade is filled by green light off the leaves and red light off the earth
    hemi.groundColor.lerp(new THREE.Color(0x6a5a2c), 0.6); hemi.intensity *= hour === 'night' ? 1.3 : 1.75;
  };
  apply();
  return {
    sun, sunDir, hemi, amb,
    get hour() { return hour; }, get raid() { return raid; }, get night() { return hour === 'night' ? 1 : 0; },
    setHour(h: Hour) { hour = h; apply(); }, setRaid(k: number) { raid = k; apply(); },
    /** Keep the shadow light over whoever the camera follows. */
    follow(at: THREE.Vector3) { sun.target.position.copy(at); sun.position.copy(at).addScaledVector(sunDir, 200); sun.target.updateMatrixWorld(); },
  };
}

/** A seamless cloud field: tiling value noise, six octaves. */
let cloudTex: THREE.DataTexture | null = null;
export function cloudTexture() {
  if (cloudTex) return cloudTex;
  const S = 512, d = new Uint8Array(S * S * 4), h = (x: number, y: number, p: number, o: number) => { const a = Math.imul(((x % p) + p) % p, 374761393) ^ Math.imul(((y % p) + p) % p, 668265263) ^ Math.imul(o + 1, 1442695041), b = Math.imul(a ^ (a >>> 13), 1274126177); return ((b ^ (b >>> 16)) >>> 0) / 4294967296; };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let v = 0, k = 0.5; for (let o = 0, p = 5; o < 6; o++, p *= 2, k *= 0.5) { const x = (i / S) * p, y = (j / S) * p, a = Math.floor(x), b = Math.floor(y), u = (x - a) ** 2 * (3 - 2 * (x - a)), w = (y - b) ** 2 * (3 - 2 * (y - b)); v += k * ((h(a, b, p, o) * (1 - u) + h(a + 1, b, p, o) * u) * (1 - w) + (h(a, b + 1, p, o) * (1 - u) + h(a + 1, b + 1, p, o) * u) * w); }
    const c = Math.min(255, Math.max(0, ((v - 0.5) * 1.5 + 0.5) * 255)); d.set([c, c, c, 255], (j * S + i) * 4);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return (cloudTex = t);
}
